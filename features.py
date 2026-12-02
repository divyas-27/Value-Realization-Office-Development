"""Endpoints for the three company-level features.

01 Duplicate benefit detection
02 Decision impact simulator
03 Smart portfolio investment prioritization

The calculations are in vro_logic.py. This file only reads and writes the database.
"""
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

import models
import vro_logic as logic

OVERLAP_VIEW = ["Reviewer", "Finance Manager", "Leadership", "Admin"]
OVERLAP_DECIDE = ["Finance Manager", "Admin"]
SIM_ROLES = ["Benefit Owner", "Finance Manager", "Leadership", "Admin"]
PRIORITY_ROLES = ["Benefit Owner", "Finance Manager", "Leadership", "Admin"]
PRIORITY_EDIT_ANY = ["Finance Manager", "Leadership", "Admin"]
OPEN = "Open"
DECISIONS = ["Duplicate", "Partial overlap", "Separate"]


def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def need_role(user, roles, message="You do not have access to this feature"):
    if user.role not in roles:
        raise HTTPException(status_code=403, detail=message)


def get_setting(db, key, default):
    row = db.get(models.Setting, key)
    return row.value if row is not None and row.value is not None else default


def put_setting(db, key, value):
    row = db.get(models.Setting, key)
    if row is None:
        db.add(models.Setting(key=key, value=str(value)))
    else:
        row.value = str(value)


def number_setting(db, key, default):
    try:
        return float(get_setting(db, key, str(default)))
    except ValueError:
        return float(default)


# ---------------------------------------------------------------
# Data shapes
# ---------------------------------------------------------------
class OverlapDecision(BaseModel):
    decision: str
    overlap_amount: float = 0
    note: str = ""


class OverlapSettings(BaseModel):
    similarity: float


class SimData(BaseModel):
    project_id: int
    base_annual: float
    base_adoption: float = 80
    scenario_adoption: float
    delay_months: int = 0
    benefit_change_pct: float = 0
    investment: float = 0


class ScenarioData(SimData):
    name: str
    note: str = ""


class PriorityInputData(BaseModel):
    investment_requested: float
    expected_annual_benefit: float
    risk_level: str
    strategic_score: int
    readiness_score: int
    fiscal_year: int = 0
    start_quarter: int = 0


class PrioritySettings(BaseModel):
    year: int
    q1: float
    q2: float
    q3: float
    q4: float
    w_benefit: float
    w_risk: float
    w_strategic: float
    w_readiness: float


def current_period():
    today = datetime.now()
    return today.year, (today.month - 1) // 3 + 1


def migrate(engine):
    """Adds the year and quarter columns to the priority inputs table of earlier versions."""
    for sql in (
        "ALTER TABLE priority_inputs ADD COLUMN IF NOT EXISTS fiscal_year INTEGER",
        "ALTER TABLE priority_inputs ADD COLUMN IF NOT EXISTS start_quarter INTEGER",
    ):
        try:
            with engine.begin() as c:
                c.execute(text(sql))
        except Exception as e:
            print(f"Structure update skipped: {e}")


def make_router(get_db, get_current_user):
    router = APIRouter()

    # ===========================================================
    # 01  Duplicate benefit detection
    # ===========================================================
    def project_facts(db):
        projects = db.query(models.Initiative).all()
        entries = db.query(models.ValueEntry).all()
        months, planned, realized = {}, {}, {}
        for e in entries:
            months.setdefault(e.initiative_id, set()).add(e.month)
            bucket = realized if e.kind == "realized" else planned
            bucket[e.initiative_id] = bucket.get(e.initiative_id, 0) + e.amount
        facts = []
        for p in projects:
            period = set(months.get(p.id, set()))
            if not period and p.target_date:
                period = {p.target_date.strftime("%Y-%m")}
            facts.append(
                {
                    "id": p.id,
                    "kpi": p.kpi or "",
                    "benefit_type": p.benefit_type or "Tangible",
                    "months": period,
                    "amount": realized.get(p.id, 0) or planned.get(p.id, 0),
                }
            )
        return facts

    def run_scan(db):
        threshold = number_setting(db, "overlap_similarity", 70) / 100
        found = logic.find_overlaps(project_facts(db), threshold)
        existing = {(o.project_a_id, o.project_b_id): o for o in db.query(models.BenefitOverlap).all()}
        keys = set()
        for f in found:
            key = (f["a"], f["b"])
            keys.add(key)
            row = existing.get(key)
            if row is None:
                row = models.BenefitOverlap(project_a_id=f["a"], project_b_id=f["b"], status=OPEN)
                db.add(row)
            if row.status == OPEN:
                row.similarity = f["similarity"]
                row.overlap_months = f["months"]
                row.amount_a = f["amount_a"]
                row.amount_b = f["amount_b"]
                row.severity = f["severity"]
        for key, row in existing.items():
            if key not in keys and row.status == OPEN:
                db.delete(row)
        db.commit()

    def overlap_side(p, amount, owners):
        return {
            "id": p.id,
            "title": p.title,
            "department": p.department or "",
            "owner": p.owner_name or owners.get(p.owner_id, ""),
            "stage": p.stage,
            "kpi": p.kpi or "",
            "amount": amount or 0,
        }

    @router.get("/overlaps")
    def list_overlaps(
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, OVERLAP_VIEW)
        run_scan(db)
        projects = {p.id: p for p in db.query(models.Initiative).all()}
        owners = {u.id: u.name for u in db.query(models.User).all()}
        rows = db.query(models.BenefitOverlap).all()

        items = []
        summary = {"open": 0, "reviewed": 0, "money_double_counted": 0, "hours_double_counted": 0}
        for r in rows:
            a = projects.get(r.project_a_id)
            b = projects.get(r.project_b_id)
            if a is None or b is None:
                continue
            btype = a.benefit_type or "Tangible"
            if r.status == OPEN:
                summary["open"] += 1
            else:
                summary["reviewed"] += 1
            if r.status in ("Duplicate", "Partial overlap"):
                key = "hours_double_counted" if btype == "Intangible" else "money_double_counted"
                summary[key] += r.overlap_amount or 0
            items.append(
                {
                    "id": r.id,
                    "benefit_type": btype,
                    "a": overlap_side(a, r.amount_a, owners),
                    "b": overlap_side(b, r.amount_b, owners),
                    "similarity": round((r.similarity or 0) * 100),
                    "months": r.overlap_months or "",
                    "severity": r.severity or "Medium",
                    "status": r.status,
                    "overlap_amount": r.overlap_amount or 0,
                    "note": r.finance_note or "",
                    "reviewed_by": r.reviewed_by_name or "",
                    "reviewed_role": r.reviewed_by_role or "",
                    "reviewed_at": r.reviewed_at.strftime("%d %b %Y, %H:%M") if r.reviewed_at else "",
                }
            )
        items.sort(key=lambda i: (i["status"] != OPEN, -i["id"]))
        return {
            "items": items,
            "similarity": number_setting(db, "overlap_similarity", 70),
            "can_decide": user.role in OVERLAP_DECIDE,
            "is_admin": user.role == "Admin",
            "summary": summary,
        }

    @router.post("/overlaps/{overlap_id}/decide")
    def decide_overlap(
        overlap_id: int,
        data: OverlapDecision,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, OVERLAP_DECIDE, "Only Finance or an Admin can decide this")
        row = db.get(models.BenefitOverlap, overlap_id)
        if row is None:
            raise HTTPException(status_code=404, detail="Flag not found")
        if row.status != OPEN:
            raise HTTPException(status_code=400, detail="This flag has already been decided")
        if data.decision not in DECISIONS:
            raise HTTPException(status_code=400, detail="Choose Duplicate, Partial overlap or Separate")
        note = data.note.strip()
        if not note:
            raise HTTPException(status_code=400, detail="Add a note with the evidence you checked")

        smaller = min(row.amount_a or 0, row.amount_b or 0)
        if data.decision == "Duplicate":
            amount = smaller
        elif data.decision == "Partial overlap":
            amount = data.overlap_amount
            if amount <= 0 or amount > smaller:
                raise HTTPException(
                    status_code=400,
                    detail="The overlapping amount must be more than 0 and not more than the smaller claim",
                )
        else:
            amount = 0

        row.status = data.decision
        row.overlap_amount = amount
        row.finance_note = note
        row.reviewed_by_name = user.name
        row.reviewed_by_role = user.role
        row.reviewed_at = now()
        db.commit()
        return {"message": "Saved"}

    @router.post("/overlaps/settings")
    def overlap_settings(
        data: OverlapSettings,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, ["Admin"], "Only an Admin can change this setting")
        if not 30 <= data.similarity <= 100:
            raise HTTPException(status_code=400, detail="The similarity must be between 30 and 100")
        put_setting(db, "overlap_similarity", data.similarity)
        db.commit()
        return {"similarity": data.similarity}

    # ===========================================================
    # 02  Decision impact simulator
    # ===========================================================
    def simulation(data):
        error = logic.validate_simulation(
            data.base_annual,
            data.base_adoption,
            data.scenario_adoption,
            data.delay_months,
            data.benefit_change_pct,
            data.investment,
        )
        if error:
            raise HTTPException(status_code=400, detail=error)
        result = logic.estimate(
            data.base_annual,
            data.base_adoption,
            data.scenario_adoption,
            data.delay_months,
            data.benefit_change_pct,
            data.investment,
        )
        result["sensitivity"] = logic.sensitivity(
            data.base_annual,
            data.base_adoption,
            data.benefit_change_pct,
            data.delay_months,
            data.investment,
        )
        return result

    @router.get("/simulator/projects")
    def simulator_projects(
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, SIM_ROLES)
        rows = db.query(models.Initiative).order_by(models.Initiative.id.desc()).all()
        return [
            {
                "id": p.id,
                "title": p.title,
                "stage": p.stage,
                "benefit_type": p.benefit_type or "Tangible",
                "target_value": p.target_value or 0,
            }
            for p in rows
        ]

    @router.post("/simulator/estimate")
    def simulator_estimate(
        data: SimData,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, SIM_ROLES)
        return simulation(data)

    @router.post("/simulator/scenarios")
    def save_scenario(
        data: ScenarioData,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, SIM_ROLES)
        if db.get(models.Initiative, data.project_id) is None:
            raise HTTPException(status_code=404, detail="Project not found")
        if not data.name.strip():
            raise HTTPException(status_code=400, detail="Give the scenario a name")
        result = simulation(data)
        row = models.Scenario(
            project_id=data.project_id,
            name=data.name.strip(),
            note=data.note.strip(),
            base_annual=data.base_annual,
            base_adoption=data.base_adoption,
            scenario_adoption=data.scenario_adoption,
            delay_months=data.delay_months,
            benefit_change_pct=data.benefit_change_pct,
            investment=data.investment,
            annual_estimate=result["annual"],
            first_year_estimate=result["first_year"],
            payback_months=result["payback_months"],
            created_by=user.id,
            created_by_name=user.name,
            created_by_role=user.role,
        )
        db.add(row)
        db.commit()
        return {"id": row.id, "message": "Scenario saved"}

    @router.get("/simulator/scenarios/{project_id}")
    def list_scenarios(
        project_id: int,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, SIM_ROLES)
        rows = (
            db.query(models.Scenario)
            .filter(models.Scenario.project_id == project_id)
            .order_by(models.Scenario.id.desc())
            .all()
        )
        return [
            {
                "id": s.id,
                "name": s.name,
                "note": s.note or "",
                "base_annual": s.base_annual,
                "base_adoption": s.base_adoption,
                "scenario_adoption": s.scenario_adoption,
                "delay_months": s.delay_months,
                "benefit_change_pct": s.benefit_change_pct,
                "investment": s.investment,
                "annual_estimate": s.annual_estimate,
                "first_year_estimate": s.first_year_estimate,
                "payback_months": s.payback_months,
                "saved_by": s.created_by_name or "",
                "saved_at": s.created_at.strftime("%d %b %Y, %H:%M") if s.created_at else "",
                "can_delete": user.role == "Admin" or s.created_by == user.id,
            }
            for s in rows
        ]

    @router.delete("/simulator/scenario/{scenario_id}")
    def delete_scenario(
        scenario_id: int,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, SIM_ROLES)
        row = db.get(models.Scenario, scenario_id)
        if row is None:
            raise HTTPException(status_code=404, detail="Scenario not found")
        if not (user.role == "Admin" or row.created_by == user.id):
            raise HTTPException(status_code=403, detail="Only the person who saved it or an Admin can delete it")
        db.delete(row)
        db.commit()
        return {"message": "Deleted"}

    # ===========================================================
    # 03  Smart portfolio investment prioritization (by year and quarter)
    # ===========================================================
    @router.get("/priorities")
    def priorities(
        scope: str = "all",
        year: int = 0,
        quarter: int = 0,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, PRIORITY_ROLES)
        this_year, this_quarter = current_period()
        year = year or this_year
        weights = logic.parse_weights(get_setting(db, "priority_weights", ""))
        budgets = logic.parse_budgets(get_setting(db, f"budget_{year}", ""))

        projects = db.query(models.Initiative).order_by(models.Initiative.id).all()
        if scope == "candidates":
            projects = [p for p in projects if p.stage in ("Idea", "Planning")]
        inputs = {i.initiative_id: i for i in db.query(models.PriorityInput).all()}

        years = {this_year, this_year + 1, year}
        items, missing = [], []
        for p in projects:
            base = {
                "id": p.id,
                "title": p.title,
                "department": p.department or "",
                "stage": p.stage,
                "owner": p.owner_name or "",
                "can_edit": user.role in PRIORITY_EDIT_ANY or p.owner_id == user.id,
            }
            i = inputs.get(p.id)
            if i is None:
                missing.append(base)
                continue
            i_year = i.fiscal_year or this_year
            years.add(i_year)
            if i_year != year:
                continue
            base.update(
                {
                    "investment": i.investment_requested or 0,
                    "annual_benefit": i.expected_annual_benefit or 0,
                    "risk": i.risk_level or "Medium",
                    "strategic": i.strategic_score or 3,
                    "readiness": i.readiness_score or 3,
                    "year": i_year,
                    "quarter": i.start_quarter or this_quarter,
                    "updated_by": i.updated_by_name or "",
                }
            )
            items.append(base)

        ranked = logic.score_projects(items, weights, 0)
        logic.allocate_by_quarter(ranked, budgets)
        quarters, summary = logic.quarter_summaries(ranked, budgets)
        shown = [r for r in ranked if quarter == 0 or r["quarter"] == quarter]
        return {
            "ranked": shown,
            "missing": missing,
            "quarters": quarters,
            "summary": summary,
            "weights": weights,
            "budgets": {str(q): budgets[q] for q in logic.QUARTERS},
            "year": year,
            "quarter": quarter,
            "years": sorted(years),
            "is_admin": user.role == "Admin",
        }

    @router.post("/priorities/settings")
    def priority_settings(
        data: PrioritySettings,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, ["Admin"], "Only an Admin can change the budget and weights")
        error = logic.validate_period(data.year, 1)
        if error:
            raise HTTPException(status_code=400, detail=error)
        weights = {
            "benefit": data.w_benefit,
            "risk": data.w_risk,
            "strategic": data.w_strategic,
            "readiness": data.w_readiness,
        }
        error = logic.validate_weights(min(data.q1, data.q2, data.q3, data.q4), weights)
        if error:
            raise HTTPException(status_code=400, detail=error)
        budgets = {"1": data.q1, "2": data.q2, "3": data.q3, "4": data.q4}
        put_setting(db, "priority_weights", json.dumps(weights))
        put_setting(db, f"budget_{data.year}", json.dumps(budgets))
        db.commit()
        return {"message": "Saved"}

    @router.post("/priorities/{project_id}/inputs")
    def save_priority_inputs(
        project_id: int,
        data: PriorityInputData,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, PRIORITY_ROLES)
        p = db.get(models.Initiative, project_id)
        if p is None:
            raise HTTPException(status_code=404, detail="Project not found")
        if not (user.role in PRIORITY_EDIT_ANY or p.owner_id == user.id):
            raise HTTPException(status_code=403, detail="You can edit the inputs only for your own projects")
        error = logic.validate_priority_input(
            data.investment_requested,
            data.expected_annual_benefit,
            data.risk_level,
            data.strategic_score,
            data.readiness_score,
        )
        if error:
            raise HTTPException(status_code=400, detail=error)
        this_year, this_quarter = current_period()
        fiscal_year = data.fiscal_year or this_year
        start_quarter = data.start_quarter or this_quarter
        error = logic.validate_period(fiscal_year, start_quarter)
        if error:
            raise HTTPException(status_code=400, detail=error)

        row = db.query(models.PriorityInput).filter(models.PriorityInput.initiative_id == project_id).first()
        if row is None:
            row = models.PriorityInput(initiative_id=project_id)
            db.add(row)
        row.investment_requested = data.investment_requested
        row.expected_annual_benefit = data.expected_annual_benefit
        row.risk_level = data.risk_level
        row.strategic_score = data.strategic_score
        row.readiness_score = data.readiness_score
        row.fiscal_year = fiscal_year
        row.start_quarter = start_quarter
        row.updated_by_name = user.name
        row.updated_by_role = user.role
        row.updated_at = now()
        db.commit()
        return {"message": "Saved"}

    return router