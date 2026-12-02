import os
import re
from datetime import date, datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from database import engine, Base, SessionLocal
import models

# =====================================================
# Settings
# =====================================================
SECRET_KEY = os.getenv("SECRET_KEY", "change-this-secret")
ALGORITHM = "HS256"
ROLES = ["Benefit Owner", "Reviewer", "Finance Manager", "Leadership", "Admin"]
STAGES = ["Idea", "Planning", "Execution", "Delivery", "Approval"]
KINDS = ["planned", "realized"]
EMPTY_TOTALS = {"planned": 0, "realized": 0}

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1):\d+",
    allow_origins=[
        "https://value-realization-office-developmen.vercel.app",
        "https://value-realization-office-development-frontend-o0zgqmahs.vercel.app",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)

security = HTTPBearer()


# =====================================================
# Database setup: tables, structure updates, rules
# =====================================================
Base.metadata.create_all(bind=engine)

MIGRATIONS = [
    # columns added after the first version
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS name VARCHAR",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS role VARCHAR DEFAULT 'Benefit Owner'",
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS department VARCHAR",
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS kpi VARCHAR",
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS baseline_value DOUBLE PRECISION DEFAULT 0",
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS target_date DATE",
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS stage VARCHAR DEFAULT 'Idea'",
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS benefit_type VARCHAR DEFAULT 'Tangible'",
    # the name and role of the person are stored with every record
    "ALTER TABLE project_stage_history ADD COLUMN IF NOT EXISTS changed_by_name VARCHAR",
    "ALTER TABLE project_stage_history ADD COLUMN IF NOT EXISTS changed_by_role VARCHAR",
    "ALTER TABLE value_entries ADD COLUMN IF NOT EXISTS created_by_name VARCHAR",
    "ALTER TABLE value_entries ADD COLUMN IF NOT EXISTS created_by_role VARCHAR",
    "ALTER TABLE approvals ADD COLUMN IF NOT EXISTS decided_by_name VARCHAR",
    "ALTER TABLE approvals ADD COLUMN IF NOT EXISTS decided_by_role VARCHAR",
    # owner and last change are stored on the project itself
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS owner_name VARCHAR",
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS last_changed_by_name VARCHAR",
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS last_changed_by_role VARCHAR",
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS last_changed_at TIMESTAMP",
    # fill the names for rows saved earlier
    "UPDATE project_stage_history h SET changed_by_name = u.name, changed_by_role = u.role "
    "FROM users u WHERE h.changed_by = u.id AND h.changed_by_name IS NULL",
    "UPDATE value_entries e SET created_by_name = u.name, created_by_role = u.role "
    "FROM users u WHERE e.created_by = u.id AND e.created_by_name IS NULL",
    "UPDATE approvals a SET decided_by_name = u.name, decided_by_role = u.role "
    "FROM users u WHERE a.decided_by = u.id AND a.decided_by_name IS NULL",
    "UPDATE initiatives i SET owner_name = u.name FROM users u "
    "WHERE i.owner_id = u.id AND i.owner_name IS NULL",
    "UPDATE initiatives i SET last_changed_by_name = h.changed_by_name, "
    "last_changed_by_role = h.changed_by_role, last_changed_at = h.changed_at "
    "FROM (SELECT DISTINCT ON (initiative_id) initiative_id, changed_by_name, changed_by_role, changed_at "
    "FROM project_stage_history ORDER BY initiative_id, id DESC) h "
    "WHERE i.id = h.initiative_id AND i.last_changed_by_name IS NULL",
    # remove data that was stored twice (it is now worked out from entries and approvals)
    "ALTER TABLE initiatives DROP COLUMN IF EXISTS status",
    "ALTER TABLE initiatives DROP COLUMN IF EXISTS realized_value",
    "ALTER TABLE initiatives DROP COLUMN IF EXISTS approval_status",
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS receipt_code VARCHAR",
    "ALTER TABLE initiatives ADD COLUMN IF NOT EXISTS receipt_issued_at TIMESTAMP",
    "CREATE UNIQUE INDEX IF NOT EXISTS ix_initiatives_receipt_code ON initiatives (receipt_code)",
]

for sql in MIGRATIONS:
    try:
        with engine.begin() as c:
            c.execute(text(sql))
    except Exception as e:
        print(f"Structure update skipped: {e}")


def add_check(table, name, rule):
    """Make the database refuse invalid values (existing rows are not checked)."""
    sql = (
        f"DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '{name}') "
        f"THEN ALTER TABLE {table} ADD CONSTRAINT {name} CHECK ({rule}) NOT VALID; "
        f"END IF; END $$;"
    )
    try:
        with engine.begin() as c:
            c.execute(text(sql))
    except Exception as e:
        print(f"Rule {name} skipped: {e}")


add_check("users", "ck_users_role", "role IN ('Benefit Owner','Reviewer','Finance Manager','Leadership','Admin')")
add_check("initiatives", "ck_initiatives_stage", "stage IN ('Idea','Planning','Execution','Delivery','Approval')")
add_check("initiatives", "ck_initiatives_benefit", "benefit_type IN ('Tangible','Intangible')")
add_check("initiatives", "ck_initiatives_values", "target_value >= 0 AND baseline_value >= 0")
add_check("value_entries", "ck_entries_kind", "kind IN ('planned','realized')")
add_check("value_entries", "ck_entries_amount", "amount > 0")
add_check("value_entries", "ck_entries_month", "month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'")
add_check("approvals", "ck_approvals_step", "step IN ('Reviewer','Finance Manager','Leadership')")
add_check("approvals", "ck_approvals_status", "status IN ('Pending','Approved','Rejected')")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# =====================================================
# Data shapes
# =====================================================
class RegisterData(BaseModel):
    name: str
    email: str
    password: str
    role: str = "Benefit Owner"


class LoginData(BaseModel):
    email: str
    password: str


class ProjectData(BaseModel):
    title: str
    department: str
    kpi: str
    baseline_value: float = 0
    target_value: float
    target_date: date
    benefit_type: str = "Tangible"


class EntryData(BaseModel):
    month: str
    amount: float
    note: str = ""


class ThresholdData(BaseModel):
    threshold: float


class DecisionData(BaseModel):
    decision: str
    comment: str = ""


# =====================================================
# Helpers (values worked out, not stored twice)
# =====================================================
def value_totals(db: Session):
    """Planned and realized totals of every project."""
    totals = {}
    for e in db.query(models.ValueEntry).all():
        row = totals.setdefault(e.initiative_id, {"planned": 0, "realized": 0})
        row[e.kind] += e.amount
    return totals


def realized_total(db: Session, project_id: int) -> float:
    rows = (
        db.query(models.ValueEntry)
        .filter(models.ValueEntry.initiative_id == project_id, models.ValueEntry.kind == "realized")
        .all()
    )
    return sum(r.amount for r in rows)


def status_from(statuses):
    """Approval status worked out from the steps of the latest round."""
    if not statuses:
        return "Not submitted"
    if "Rejected" in statuses:
        return "Rejected"
    if all(s == "Approved" for s in statuses):
        return "Approved"
    return "In review"


def approval_states(db: Session):
    """Approval status of every project."""
    rounds = {}
    for a in db.query(models.Approval).order_by(models.Approval.id).all():
        rounds.setdefault(a.initiative_id, {}).setdefault(a.round, []).append(a.status)
    return {pid: status_from(r[max(r)]) for pid, r in rounds.items()}


def current_round_rows(p, db: Session):
    rows = (
        db.query(models.Approval)
        .filter(models.Approval.initiative_id == p.id)
        .order_by(models.Approval.id)
        .all()
    )
    latest = max([r.round for r in rows], default=0)
    return [r for r in rows if r.round == latest], latest


def approval_state(db: Session, p) -> str:
    rows, _ = current_round_rows(p, db)
    return status_from([r.status for r in rows])


def log_stage_change(db: Session, project_id: int, old_stage, new_stage, user):
    db.add(
        models.StageHistory(
            initiative_id=project_id,
            from_stage=old_stage,
            to_stage=new_stage,
            changed_by=user.id,
            changed_by_name=user.name,
            changed_by_role=user.role,
        )
    )


def touch_project(p, user):
    """Record who changed this project last, and when."""
    p.last_changed_by_name = user.name
    p.last_changed_by_role = user.role
    p.last_changed_at = datetime.now(timezone.utc).replace(tzinfo=None)


def get_threshold(db: Session) -> float:
    row = db.get(models.Setting, "leadership_threshold")
    try:
        return float(row.value) if row else 0.0
    except ValueError:
        return 0.0


# =====================================================
# Login and users
# =====================================================
def create_token(user_id: int) -> str:
    payload = {
        "sub": str(user_id),
        "exp": datetime.now(timezone.utc) + timedelta(hours=8),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def get_current_user(
    creds: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
):
    try:
        data = jwt.decode(creds.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        user = db.get(models.User, int(data["sub"]))
    except (jwt.PyJWTError, ValueError, KeyError):
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    if user is None:
        raise HTTPException(status_code=401, detail="User not found")
    return user


@app.get("/")
def home():
    return {"message": "VRO backend is running"}


@app.get("/db-check")
def db_check():
    with engine.connect() as c:
        c.execute(text("SELECT 1"))
    return {"database": "connected"}


@app.post("/auth/register")
def register(data: RegisterData, db: Session = Depends(get_db)):
    if db.query(models.User).count() > 0:
        raise HTTPException(status_code=403, detail="Registration is closed. Ask an Admin to create your account")
    email = data.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=400, detail="Enter a valid email")
    if len(data.password) < 6 or len(data.password.encode()) > 72:
        raise HTTPException(status_code=400, detail="Password must be 6 to 72 characters")
    if data.role not in ROLES:
        raise HTTPException(status_code=400, detail="Invalid role")
    if db.query(models.User).filter(models.User.email == email).first():
        raise HTTPException(status_code=400, detail="Email already registered")

    hashed = bcrypt.hashpw(data.password.encode(), bcrypt.gensalt()).decode()
    db.add(models.User(name=data.name.strip(), email=email, password_hash=hashed, role=data.role))
    db.commit()
    return {"message": "User registered"}


@app.post("/auth/login")
def login(data: LoginData, db: Session = Depends(get_db)):
    email = data.email.strip().lower()
    user = db.query(models.User).filter(models.User.email == email).first()
    if user is None or len(data.password.encode()) > 72 or not bcrypt.checkpw(
        data.password.encode(), user.password_hash.encode()
    ):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return {
        "token": create_token(user.id),
        "name": user.name,
        "email": user.email,
        "role": user.role,
    }


@app.get("/auth/me")
def me(user: models.User = Depends(get_current_user)):
    return {"name": user.name, "email": user.email, "role": user.role}


@app.get("/users")
def list_users(
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role != "Admin":
        raise HTTPException(status_code=403, detail="Only an Admin can see users")
    rows = db.query(models.User).order_by(models.User.id).all()
    return [{"id": u.id, "name": u.name, "email": u.email, "role": u.role} for u in rows]


@app.post("/users")
def create_user(
    data: RegisterData,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role != "Admin":
        raise HTTPException(status_code=403, detail="Only an Admin can create users")
    email = data.email.strip().lower()
    if not data.name.strip():
        raise HTTPException(status_code=400, detail="Name is required")
    if "@" not in email:
        raise HTTPException(status_code=400, detail="Enter a valid email")
    if len(data.password) < 6 or len(data.password.encode()) > 72:
        raise HTTPException(status_code=400, detail="Password must be 6 to 72 characters")
    if data.role not in ROLES:
        raise HTTPException(status_code=400, detail="Invalid role")
    if db.query(models.User).filter(models.User.email == email).first():
        raise HTTPException(status_code=400, detail="Email already registered")

    hashed = bcrypt.hashpw(data.password.encode(), bcrypt.gensalt()).decode()
    db.add(models.User(name=data.name.strip(), email=email, password_hash=hashed, role=data.role))
    db.commit()
    return {"message": "User created"}


# =====================================================
# Projects and stages
# =====================================================
@app.post("/projects")
def create_project(
    data: ProjectData,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role not in ["Benefit Owner", "Admin"]:
        raise HTTPException(status_code=403, detail="Only a Benefit Owner or Admin can create projects")
    if not data.title.strip():
        raise HTTPException(status_code=400, detail="Title is required")
    if data.benefit_type not in ("Tangible", "Intangible"):
        raise HTTPException(status_code=400, detail="Benefit type must be Tangible or Intangible")
    if data.target_value < 0 or data.baseline_value < 0:
        raise HTTPException(status_code=400, detail="Values cannot be negative")

    project = models.Initiative(
        title=data.title.strip(),
        department=data.department,
        kpi=data.kpi.strip(),
        benefit_type=data.benefit_type,
        baseline_value=data.baseline_value,
        target_value=data.target_value,
        target_date=data.target_date,
        stage="Idea",
        owner_id=user.id,
        owner_name=user.name,
    )
    touch_project(project, user)
    db.add(project)
    db.commit()
    db.refresh(project)
    log_stage_change(db, project.id, None, "Idea", user)
    db.commit()
    return {"id": project.id, "message": "Project created"}


@app.get("/projects")
def list_projects(
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    totals = value_totals(db)
    rows = (
        db.query(models.Initiative, models.User)
        .outerjoin(models.User, models.Initiative.owner_id == models.User.id)
        .order_by(models.Initiative.id.desc())
        .all()
    )
    return [
        {
            "id": p.id,
            "title": p.title,
            "department": p.department,
            "kpi": p.kpi,
            "benefit_type": p.benefit_type or "Tangible",
            "baseline_value": p.baseline_value,
            "target_value": p.target_value,
            "realized_value": totals.get(p.id, EMPTY_TOTALS)["realized"],
            "target_date": str(p.target_date) if p.target_date else "",
            "stage": p.stage,
            "owner": u.name if u else (p.owner_name or ""),
        }
        for p, u in rows
    ]


def project_details(p, owner, user, realized):
    stage = p.stage if p.stage in STAGES else "Idea"
    return {
        "id": p.id,
        "title": p.title,
        "department": p.department,
        "kpi": p.kpi,
        "benefit_type": p.benefit_type or "Tangible",
        "baseline_value": p.baseline_value,
        "target_value": p.target_value,
        "realized_value": realized,
        "target_date": str(p.target_date) if p.target_date else "",
        "stage": stage,
        "stages": STAGES,
        "owner": owner.name if owner else (p.owner_name or ""),
        "can_edit": user.role == "Admin" or p.owner_id == user.id,
    }


@app.get("/projects/{project_id}")
def get_project(
    project_id: int,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    p = db.get(models.Initiative, project_id)
    if p is None:
        raise HTTPException(status_code=404, detail="Project not found")
    owner = db.get(models.User, p.owner_id) if p.owner_id else None
    return project_details(p, owner, user, realized_total(db, p.id))
    
@app.delete("/projects/{project_id}")
def delete_project(
    project_id: int,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = db.get(models.Initiative, project_id)

    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")

    is_admin = user.role == "Admin"
    is_owner = project.owner_id == user.id

    if not (is_admin or (user.role == "Benefit Owner" and is_owner)):
        raise HTTPException(
            status_code=403,
            detail="Only an Admin or the project owner can delete this project",
        )

    try:
        # Delete duplicate-benefit records
        db.query(models.BenefitOverlap).filter(
            (models.BenefitOverlap.project_a_id == project_id)
            | (models.BenefitOverlap.project_b_id == project_id)
        ).delete(synchronize_session=False)

        # Delete simulator scenarios
        db.query(models.Scenario).filter(
            models.Scenario.project_id == project_id
        ).delete(synchronize_session=False)

        # Delete investment priority inputs
        db.query(models.PriorityInput).filter(
            models.PriorityInput.initiative_id == project_id
        ).delete(synchronize_session=False)

        # Delete employee adoption records
        db.query(models.AdoptionGroup).filter(
            models.AdoptionGroup.project_id == project_id
        ).delete(synchronize_session=False)

        db.query(models.AdoptionReading).filter(
            models.AdoptionReading.project_id == project_id
        ).delete(synchronize_session=False)

        db.query(models.AdoptionAction).filter(
            models.AdoptionAction.project_id == project_id
        ).delete(synchronize_session=False)

        # Delete value records
        db.query(models.ValueEntry).filter(
            models.ValueEntry.initiative_id == project_id
        ).delete(synchronize_session=False)

        # Delete approval records
        db.query(models.Approval).filter(
            models.Approval.initiative_id == project_id
        ).delete(synchronize_session=False)

        # Delete project history
        db.query(models.StageHistory).filter(
            models.StageHistory.initiative_id == project_id
        ).delete(synchronize_session=False)

        # Delete the project
        db.delete(project)

        db.commit()

        return {"message": "Project deleted successfully"}

    except Exception:
        db.rollback()
        raise



@app.post("/projects/{project_id}/advance")
def advance_stage(
    project_id: int,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    p = db.get(models.Initiative, project_id)
    if p is None:
        raise HTTPException(status_code=404, detail="Project not found")
    if not (user.role == "Admin" or p.owner_id == user.id):
        raise HTTPException(status_code=403, detail="Only the project owner or an Admin can change the stage")
    stage = p.stage if p.stage in STAGES else "Idea"
    index = STAGES.index(stage)
    if index == len(STAGES) - 1:
        raise HTTPException(status_code=400, detail="Project is already at the last stage")
    p.stage = STAGES[index + 1]
    log_stage_change(db, p.id, stage, p.stage, user)
    touch_project(p, user)
    db.commit()
    owner = db.get(models.User, p.owner_id) if p.owner_id else None
    return project_details(p, owner, user, realized_total(db, p.id))


@app.get("/projects/{project_id}/history")
def project_history(
    project_id: int,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    p = db.get(models.Initiative, project_id)
    if p is None:
        raise HTTPException(status_code=404, detail="Project not found")
    rows = (
        db.query(models.StageHistory)
        .filter(models.StageHistory.initiative_id == project_id)
        .order_by(models.StageHistory.id)
        .all()
    )
    result = []
    for r in rows:
        u = db.get(models.User, r.changed_by) if r.changed_by else None
        result.append(
            {
                "id": r.id,
                "from_stage": r.from_stage or "",
                "to_stage": r.to_stage,
                "changed_by": r.changed_by_name or (u.name if u else ""),
                "role": r.changed_by_role or (u.role if u else ""),
                "changed_at": r.changed_at.strftime("%d %b %Y, %H:%M") if r.changed_at else "",
            }
        )
    return result


# =====================================================
# Planned and realized values
# =====================================================
def entries_response(p, kind, user, db):
    rows = (
        db.query(models.ValueEntry)
        .filter(models.ValueEntry.initiative_id == p.id, models.ValueEntry.kind == kind)
        .order_by(models.ValueEntry.month, models.ValueEntry.id)
        .all()
    )
    return {
        "entries": [
            {
                "id": r.id,
                "month": r.month,
                "amount": r.amount,
                "note": r.note or "",
                "added_by": r.created_by_name or "",
            }
            for r in rows
        ],
        "total": sum(r.amount for r in rows),
        "can_edit": user.role == "Admin" or p.owner_id == user.id,
    }


@app.get("/projects/{project_id}/entries/{kind}")
def list_entries(
    project_id: int,
    kind: str,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if kind not in KINDS:
        raise HTTPException(status_code=404, detail="Unknown entry type")
    p = db.get(models.Initiative, project_id)
    if p is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return entries_response(p, kind, user, db)


@app.post("/projects/{project_id}/entries/{kind}")
def add_entry(
    project_id: int,
    kind: str,
    data: EntryData,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if kind not in KINDS:
        raise HTTPException(status_code=404, detail="Unknown entry type")
    p = db.get(models.Initiative, project_id)
    if p is None:
        raise HTTPException(status_code=404, detail="Project not found")
    if not (user.role == "Admin" or p.owner_id == user.id):
        raise HTTPException(status_code=403, detail="Only the project owner or an Admin can add values")
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", data.month):
        raise HTTPException(status_code=400, detail="Month must look like 2026-10")
    if data.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")
    if kind == "realized" and (p.stage or "Idea") != "Delivery":
        raise HTTPException(
            status_code=400,
            detail="Realized value can only be entered when the project is in the Delivery stage",
        )

    db.add(
        models.ValueEntry(
            initiative_id=p.id,
            kind=kind,
            month=data.month,
            amount=data.amount,
            note=data.note.strip(),
            created_by=user.id,
            created_by_name=user.name,
            created_by_role=user.role,
        )
    )
    touch_project(p, user)
    db.commit()
    return entries_response(p, kind, user, db)


# =====================================================
# Approvals
# =====================================================
def approval_card(p, user, db: Session, realized, status):
    owner = db.get(models.User, p.owner_id) if p.owner_id else None
    rows, _ = current_round_rows(p, db)

    steps = []
    earlier_ok = True
    for r in rows:
        decider = db.get(models.User, r.decided_by) if r.decided_by else None
        steps.append(
            {
                "id": r.id,
                "step": r.step,
                "status": r.status,
                "comment": r.comment or "",
                "decided_by": r.decided_by_name or (decider.name if decider else ""),
                "can_decide": r.status == "Pending"
                and earlier_ok
                and (user.role == r.step or user.role == "Admin"),
            }
        )
        if r.status != "Approved":
            earlier_ok = False

    blocker = ""
    if p.stage == "Approval" and status in ("Not submitted", "Rejected"):
        if not realized or realized <= 0:
            blocker = "No realized value is recorded for this project, so it cannot be submitted."

    can_submit = (
        p.stage == "Approval"
        and status in ("Not submitted", "Rejected")
        and blocker == ""
        and (user.role == "Admin" or p.owner_id == user.id)
    )

    return {
        "id": p.id,
        "title": p.title,
        "department": p.department,
        "benefit_type": p.benefit_type or "Tangible",
        "owner": owner.name if owner else (p.owner_name or ""),
        "realized_value": realized,
        "stage": p.stage,
        "approval_status": status,
        "steps": steps,
        "blocker": blocker,
        "can_submit": can_submit,
    }


@app.get("/approvals")
def list_approvals(
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    projects = db.query(models.Initiative).order_by(models.Initiative.id.desc()).all()
    states = approval_states(db)
    totals = value_totals(db)
    cards = []
    for p in projects:
        status = states.get(p.id, "Not submitted")
        if p.stage == "Approval" or status != "Not submitted":
            realized = totals.get(p.id, EMPTY_TOTALS)["realized"]
            cards.append(approval_card(p, user, db, realized, status))
    return {
        "projects": cards,
        "threshold": get_threshold(db),
        "is_admin": user.role == "Admin",
    }


@app.post("/settings/threshold")
def set_threshold(
    data: ThresholdData,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role != "Admin":
        raise HTTPException(status_code=403, detail="Only an Admin can change the limit")
    if data.threshold < 0:
        raise HTTPException(status_code=400, detail="Limit cannot be negative")
    row = db.get(models.Setting, "leadership_threshold")
    if row is None:
        db.add(models.Setting(key="leadership_threshold", value=str(data.threshold)))
    else:
        row.value = str(data.threshold)
    db.commit()
    return {"threshold": data.threshold}


@app.post("/projects/{project_id}/submit")
def submit_for_approval(
    project_id: int,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    p = db.get(models.Initiative, project_id)
    if p is None:
        raise HTTPException(status_code=404, detail="Project not found")
    if not (user.role == "Admin" or p.owner_id == user.id):
        raise HTTPException(status_code=403, detail="Only the project owner or an Admin can submit")
    if p.stage != "Approval":
        raise HTTPException(status_code=400, detail="The project must be in the Approval stage")
    realized = realized_total(db, p.id)
    if realized <= 0:
        raise HTTPException(status_code=400, detail="No realized value is recorded for this project")
    if approval_state(db, p) not in ("Not submitted", "Rejected"):
        raise HTTPException(status_code=400, detail="This project is already submitted")

    _, latest = current_round_rows(p, db)
    steps = ["Reviewer", "Finance Manager"]
    limit = get_threshold(db)
    if limit > 0 and (p.benefit_type or "Tangible") == "Tangible" and realized >= limit:
        steps.append("Leadership")
    for s in steps:
        db.add(models.Approval(initiative_id=p.id, round=latest + 1, step=s, status="Pending"))
    touch_project(p, user)
    db.commit()
    return {"message": "Submitted for approval"}


@app.post("/approvals/{approval_id}/decide")
def decide(
    approval_id: int,
    data: DecisionData,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    a = db.get(models.Approval, approval_id)
    if a is None:
        raise HTTPException(status_code=404, detail="Approval step not found")
    if data.decision not in ("Approved", "Rejected"):
        raise HTTPException(status_code=400, detail="Decision must be Approved or Rejected")
    if data.decision == "Rejected" and not data.comment.strip():
        raise HTTPException(status_code=400, detail="A comment is required when rejecting")

    p = db.get(models.Initiative, a.initiative_id)
    current, latest = current_round_rows(p, db)
    if a.round != latest or a.status != "Pending":
        raise HTTPException(status_code=400, detail="This step is not open")
    for r in current:
        if r.id == a.id:
            break
        if r.status != "Approved":
            raise HTTPException(status_code=400, detail="An earlier step is not approved yet")
    if not (user.role == a.step or user.role == "Admin"):
        raise HTTPException(status_code=403, detail=f"Only a {a.step} (or Admin) can decide this step")

    a.status = data.decision
    a.comment = data.comment.strip()
    a.decided_by = user.id
    a.decided_by_name = user.name
    a.decided_by_role = user.role
    a.decided_at = datetime.now(timezone.utc).replace(tzinfo=None)
    touch_project(p, user)
    db.commit()
    return {"message": "Saved"}


# =====================================================
# Dashboard
# =====================================================
@app.get("/dashboard")
def dashboard(
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    projects = db.query(models.Initiative).all()
    entries = db.query(models.ValueEntry).all()
    states = approval_states(db)

    by_stage = {s: 0 for s in STAGES}
    for p in projects:
        stage = p.stage if p.stage in STAGES else "Idea"
        by_stage[stage] += 1

    total_target = sum(p.target_value or 0 for p in projects)
    total_planned = sum(e.amount for e in entries if e.kind == "planned")
    total_realized = sum(e.amount for e in entries if e.kind == "realized")
    achievement = round(total_realized / total_target * 100, 1) if total_target > 0 else 0

    months = {}
    for e in entries:
        row = months.setdefault(e.month, {"month": e.month, "planned": 0, "realized": 0})
        row[e.kind] += e.amount
    monthly = [months[m] for m in sorted(months)]

    approvals = {"Approved": 0, "In review": 0, "Rejected": 0}
    for p in projects:
        status = states.get(p.id, "Not submitted")
        if status in approvals:
            approvals[status] += 1

    warnings = []
    for p in projects:
        per_month = {}
        for e in entries:
            if e.initiative_id == p.id and e.kind == "realized":
                per_month[e.month] = per_month.get(e.month, 0) + e.amount
        ordered = [per_month[m] for m in sorted(per_month)]
        if len(ordered) >= 3 and ordered[-3] > ordered[-2] > ordered[-1]:
            warnings.append({"id": p.id, "title": p.title, "last_three": ordered[-3:]})

    return {
        "total_projects": len(projects),
        "total_target": total_target,
        "total_planned": total_planned,
        "total_realized": total_realized,
        "achievement": achievement,
        "by_stage": by_stage,
        "monthly": monthly,
        "approvals": approvals,
        "warnings": warnings,
    }


@app.get("/dashboard/benefits")
def dashboard_benefits(
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    projects = db.query(models.Initiative).all()
    entries = db.query(models.ValueEntry).all()

    def build(benefit):
        ids = {p.id for p in projects if (p.benefit_type or "Tangible") == benefit}
        target = sum(p.target_value or 0 for p in projects if p.id in ids)
        planned = sum(e.amount for e in entries if e.initiative_id in ids and e.kind == "planned")
        realized = sum(e.amount for e in entries if e.initiative_id in ids and e.kind == "realized")
        months = {}
        for e in entries:
            if e.initiative_id in ids:
                row = months.setdefault(e.month, {"month": e.month, "planned": 0, "realized": 0})
                row[e.kind] += e.amount
        return {
            "projects": len(ids),
            "target": target,
            "planned": planned,
            "realized": realized,
            "achievement": round(realized / target * 100, 1) if target > 0 else 0,
            "monthly": [months[m] for m in sorted(months)],
        }

    return {"money": build("Tangible"), "time": build("Intangible")}


# =====================================================
# Reports
# =====================================================
@app.get("/reports")
def reports(
    stage: str = "",
    department: str = "",
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    projects = db.query(models.Initiative).order_by(models.Initiative.id).all()
    totals = value_totals(db)
    states = approval_states(db)

    rows = []
    for p in projects:
        p_stage = p.stage if p.stage in STAGES else "Idea"
        if stage and p_stage != stage:
            continue
        if department and p.department != department:
            continue
        owner = db.get(models.User, p.owner_id) if p.owner_id else None
        target = p.target_value or 0
        sums = totals.get(p.id, EMPTY_TOTALS)
        realized = sums["realized"]
        rows.append(
            {
                "id": p.id,
                "title": p.title,
                "department": p.department or "",
                "owner": owner.name if owner else (p.owner_name or ""),
                "kpi": p.kpi or "",
                "benefit_type": p.benefit_type or "Tangible",
                "stage": p_stage,
                "baseline_value": p.baseline_value or 0,
                "target_value": target,
                "planned_value": sums["planned"],
                "realized_value": realized,
                "achievement": round(realized / target * 100, 1) if target > 0 else 0,
                "approval_status": states.get(p.id, "Not submitted"),
                "target_date": str(p.target_date) if p.target_date else "",
            }
        )

    def sums_for(benefit):
        chosen = [r for r in rows if r["benefit_type"] == benefit]
        return {
            "target": sum(r["target_value"] for r in chosen),
            "planned": sum(r["planned_value"] for r in chosen),
            "realized": sum(r["realized_value"] for r in chosen),
        }

    return {
        "rows": rows,
        "departments": sorted({p.department for p in projects if p.department}),
        "stages": STAGES,
        "totals": {"money": sums_for("Tangible"), "time": sums_for("Intangible")},
    }
# =====================================================
# Value Receipt (PDF with QR code) and public verification
# =====================================================
import io
import secrets
from fastapi.responses import Response
from reportlab.graphics import renderPDF
from reportlab.graphics.barcode import qr
from reportlab.graphics.shapes import Drawing
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen import canvas

FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")


def amount_text(value, benefit):
    """Amounts for the PDF (the standard PDF font has no rupee sign, so Rs. is used)."""
    value = float(value or 0)
    number = f"{value:,.0f}" if value.is_integer() else f"{value:,.2f}"
    return f"{number} hrs" if benefit == "Intangible" else f"Rs. {number}"


def ensure_receipt_code(db: Session, p) -> str:
    """Give the project a receipt number the first time a receipt is made."""
    if not p.receipt_code:
        p.receipt_code = "VRO-" + secrets.token_hex(5).upper()
        p.receipt_issued_at = datetime.now(timezone.utc).replace(tzinfo=None)
        db.commit()
    return p.receipt_code


def receipt_data(db: Session, p) -> dict:
    owner = db.get(models.User, p.owner_id) if p.owner_id else None
    sums = value_totals(db).get(p.id, EMPTY_TOTALS)
    target = p.target_value or 0
    rows, _ = current_round_rows(p, db)
    return {
        "code": p.receipt_code,
        "issued_at": p.receipt_issued_at.strftime("%d %b %Y, %H:%M") if p.receipt_issued_at else "",
        "title": p.title,
        "department": p.department or "",
        "owner": owner.name if owner else (p.owner_name or ""),
        "kpi": p.kpi or "",
        "benefit_type": p.benefit_type or "Tangible",
        "target_date": str(p.target_date) if p.target_date else "",
        "baseline_value": p.baseline_value or 0,
        "target_value": target,
        "planned_value": sums["planned"],
        "realized_value": sums["realized"],
        "achievement": round(sums["realized"] / target * 100, 1) if target > 0 else 0,
        "steps": [
            {
                "step": r.step,
                "status": r.status,
                "by": r.decided_by_name or "",
                "role": r.decided_by_role or "",
                "at": r.decided_at.strftime("%d %b %Y, %H:%M") if r.decided_at else "",
                "comment": r.comment or "",
            }
            for r in rows
        ],
    }


def build_receipt_pdf(d: dict) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    width, height = A4
    left = 20 * mm
    right = width - 20 * mm
    dark = (0.12, 0.16, 0.22)
    grey = (0.42, 0.45, 0.50)
    blue = (0.31, 0.27, 0.90)
    benefit = d["benefit_type"]

    # header band
    c.setFillColorRGB(*blue)
    c.rect(0, height - 32 * mm, width, 32 * mm, fill=1, stroke=0)
    c.setFillColorRGB(1, 1, 1)
    c.setFont("Helvetica-Bold", 20)
    c.drawString(left, height - 16 * mm, "Value Realization Receipt")
    c.setFont("Helvetica", 10)
    c.drawString(left, height - 24 * mm, "Value Realization Office (VRO)")
    c.setFont("Helvetica-Bold", 11)
    c.drawRightString(right, height - 16 * mm, d["code"])
    c.setFont("Helvetica", 9)
    c.drawRightString(right, height - 24 * mm, "Issued: " + d["issued_at"])

    def heading(title, y):
        c.setFont("Helvetica-Bold", 12)
        c.setFillColorRGB(*blue)
        c.drawString(left, y, title)
        c.setStrokeColorRGB(0.85, 0.87, 0.95)
        c.line(left, y - 2 * mm, right, y - 2 * mm)
        return y - 9 * mm

    def row(label, value, y):
        c.setFont("Helvetica", 10)
        c.setFillColorRGB(*grey)
        c.drawString(left, y, label)
        c.setFont("Helvetica-Bold", 10)
        c.setFillColorRGB(*dark)
        lines = simpleSplit(str(value), "Helvetica-Bold", 10, right - left - 50 * mm) or [""]
        for i, line in enumerate(lines):
            c.drawString(left + 50 * mm, y - i * 5 * mm, line)
        return y - len(lines) * 5 * mm - 2 * mm

    y = height - 46 * mm

    y = heading("Project", y)
    y = row("Title", d["title"], y)
    y = row("Department", d["department"], y)
    y = row("Owner", d["owner"], y)
    y = row("KPI", d["kpi"], y)
    y = row("Benefit type", "Intangible (time saved)" if benefit == "Intangible" else "Tangible (money)", y)
    y = row("Target date", d["target_date"], y)

    y -= 4 * mm
    y = heading("Value", y)
    y = row("Baseline", amount_text(d["baseline_value"], benefit), y)
    y = row("Target", amount_text(d["target_value"], benefit), y)
    y = row("Planned", amount_text(d["planned_value"], benefit), y)
    y = row("Realized", amount_text(d["realized_value"], benefit), y)
    y = row("Achievement", f"{d['achievement']}%", y)

    y -= 4 * mm
    y = heading("Approval trail", y)
    for i, s in enumerate(d["steps"], start=1):
        who = f"{s['by']} ({s['role']})" if s["by"] else "-"
        y = row(f"{i}. {s['step']}", f"{s['status']} by {who}, {s['at']}", y)
        if s["comment"]:
            y = row("    Comment", s["comment"], y)

    # QR code
    url = f"{FRONTEND_URL}/verify/{d['code']}"
    size = 38 * mm
    widget = qr.QrCodeWidget(url)
    x1, y1, x2, y2 = widget.getBounds()
    drawing = Drawing(size, size, transform=[size / (x2 - x1), 0, 0, size / (y2 - y1), 0, 0])
    drawing.add(widget)
    renderPDF.draw(drawing, c, right - size, 24 * mm)

    c.setFillColorRGB(*dark)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(left, 52 * mm, "Scan the QR code to verify this receipt")
    c.setFillColorRGB(*grey)
    c.setFont("Helvetica", 9)
    c.drawString(left, 46 * mm, "Or open this link:")
    c.drawString(left, 41 * mm, url)

    c.setFont("Helvetica-Oblique", 8)
    c.drawString(left, 14 * mm, "Generated from approved records in VRO. It is valid only if the receipt number matches the verification page.")

    c.showPage()
    c.save()
    return buf.getvalue()


@app.get("/projects/{project_id}/receipt/status")
def receipt_status(
    project_id: int,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    p = db.get(models.Initiative, project_id)
    if p is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return {"available": approval_state(db, p) == "Approved"}


@app.get("/projects/{project_id}/receipt")
def download_receipt(
    project_id: int,
    user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    p = db.get(models.Initiative, project_id)
    if p is None:
        raise HTTPException(status_code=404, detail="Project not found")
    if approval_state(db, p) != "Approved":
        raise HTTPException(status_code=400, detail="A receipt can be created only after the project is fully approved")
    ensure_receipt_code(db, p)
    pdf = build_receipt_pdf(receipt_data(db, p))
    return Response(content=pdf, media_type="application/pdf")


@app.get("/verify/{code}")
def verify_receipt(code: str, db: Session = Depends(get_db)):
    """Public: no login needed, so anyone who scans the QR code can check the receipt."""
    p = db.query(models.Initiative).filter(models.Initiative.receipt_code == code).first()
    if p is None or approval_state(db, p) != "Approved":
        raise HTTPException(status_code=404, detail="This receipt is not valid")
    return {"valid": True, **receipt_data(db, p)}
from receipt_pdf import build_receipt_pdf
import features

import features

features.migrate(engine)
app.include_router(features.make_router(get_db, get_current_user))

import adoption

app.include_router(adoption.make_router(get_db, get_current_user))
import dashboard_view

app.include_router(dashboard_view.make_router(get_db, get_current_user))