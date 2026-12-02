"""Endpoints for feature 04: employee adoption intelligence.

The calculations are in adoption_logic.py. This file only reads and writes the database.
Only department-level numbers are stored. No individual employee is ever recorded.
"""
import json
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

import adoption_logic as logic
import models
from features import get_setting, need_role, now, put_setting

ADOPTION_ROLES = ["Benefit Owner", "Finance Manager", "Leadership", "Admin"]


class GroupData(BaseModel):
    department: str
    eligible_users: int


class ReadingData(BaseModel):
    department: str
    period: str
    eligible_users: int
    active_users: int
    trained_users: int = 0
    avg_weekly_uses: float = 0
    feedback_score: Optional[float] = None
    feedback_responses: int = 0


class ActionData(BaseModel):
    department: str
    action_type: str
    description: str
    assigned_to: str = ""
    due_date: Optional[date] = None


class ActionStatusData(BaseModel):
    status: str
    note: str = ""


class ThresholdData(BaseModel):
    adoption: float
    training: float
    feedback: float
    frequency: float


def make_router(get_db, get_current_user):
    router = APIRouter()

    # ---------------------------------------------------------------
    # Helpers
    # ---------------------------------------------------------------
    def can_edit(user, p):
        return user.role == "Admin" or p.owner_id == user.id

    def can_act(user, p):
        return can_edit(user, p) or user.role == "Leadership"

    def get_project(db, project_id):
        p = db.get(models.Initiative, project_id)
        if p is None:
            raise HTTPException(status_code=404, detail="Project not found")
        return p

    def thresholds_of(db):
        return logic.parse_thresholds(get_setting(db, "adoption_thresholds", ""))

    def analyse_project(db, p, thresholds):
        groups = (
            db.query(models.AdoptionGroup)
            .filter(models.AdoptionGroup.project_id == p.id)
            .order_by(models.AdoptionGroup.id)
            .all()
        )
        rows = db.query(models.AdoptionReading).filter(models.AdoptionReading.project_id == p.id).all()
        by_department = {}
        for r in rows:
            by_department.setdefault(r.department, []).append(
                {
                    "period": r.period,
                    "eligible_users": r.eligible_users or 0,
                    "active_users": r.active_users or 0,
                    "trained_users": r.trained_users or 0,
                    "avg_weekly_uses": r.avg_weekly_uses or 0,
                    "feedback_score": r.feedback_score,
                    "feedback_responses": r.feedback_responses or 0,
                }
            )
        analyses = []
        for g in groups:
            a = logic.analyse_group(g.department, by_department.get(g.department, []), thresholds)
            a["planned_eligible"] = g.eligible_users or 0
            analyses.append(a)
        return analyses

    def benefit_achievement(db, p):
        rows = (
            db.query(models.ValueEntry)
            .filter(models.ValueEntry.initiative_id == p.id, models.ValueEntry.kind == "realized")
            .all()
        )
        realized = sum(r.amount for r in rows)
        target = p.target_value or 0
        return round(realized / target * 100, 1) if target > 0 else None

    def action_rows(db, project_id):
        rows = (
            db.query(models.AdoptionAction)
            .filter(models.AdoptionAction.project_id == project_id)
            .order_by(models.AdoptionAction.id.desc())
            .all()
        )
        rows.sort(key=lambda a: a.status == "Done")
        return rows

    # ---------------------------------------------------------------
    # Overview of all projects
    # ---------------------------------------------------------------
    @router.get("/adoption/overview")
    def adoption_overview(
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, ADOPTION_ROLES)
        thresholds = thresholds_of(db)
        projects = db.query(models.Initiative).order_by(models.Initiative.id).all()
        items = []
        for p in projects:
            analyses = analyse_project(db, p, thresholds)
            summary = logic.overall(analyses)
            open_actions = len([a for a in action_rows(db, p.id) if a.status != "Done"])
            items.append(
                {
                    "id": p.id,
                    "title": p.title,
                    "stage": p.stage,
                    "owner": p.owner_name or "",
                    "departments": summary["departments"],
                    "with_data": summary["with_data"],
                    "overall": summary["adoption"],
                    "needing_support": summary["needing_support"],
                    "open_actions": open_actions,
                    "benefit_achievement": benefit_achievement(db, p),
                    "can_edit": can_edit(user, p),
                }
            )
        # projects with the lowest adoption first, projects without data last
        items.sort(key=lambda i: (i["overall"] is None, i["overall"] if i["overall"] is not None else 0, i["id"]))
        return {
            "projects": items,
            "thresholds": thresholds,
            "is_admin": user.role == "Admin",
        }

    # ---------------------------------------------------------------
    # One project
    # ---------------------------------------------------------------
    @router.get("/adoption/projects/{project_id}")
    def adoption_project(
        project_id: int,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, ADOPTION_ROLES)
        p = get_project(db, project_id)
        thresholds = thresholds_of(db)
        analyses = analyse_project(db, p, thresholds)
        actions = action_rows(db, p.id)
        return {
            "project": {
                "id": p.id,
                "title": p.title,
                "stage": p.stage,
                "department": p.department or "",
                "owner": p.owner_name or "",
            },
            "thresholds": thresholds,
            "groups": analyses,
            "summary": logic.overall(analyses),
            "benefit_achievement": benefit_achievement(db, p),
            "actions": [
                {
                    "id": a.id,
                    "department": a.department,
                    "action_type": a.action_type,
                    "description": a.description,
                    "assigned_to": a.assigned_to or "",
                    "due_date": str(a.due_date) if a.due_date else "",
                    "status": a.status,
                    "note": a.note or "",
                    "created_by": a.created_by_name or "",
                    "created_at": a.created_at.strftime("%d %b %Y") if a.created_at else "",
                    "closed_at": a.closed_at.strftime("%d %b %Y") if a.closed_at else "",
                }
                for a in actions
            ],
            "can_edit": can_edit(user, p),
            "can_act": can_act(user, p),
            "action_types": logic.ACTION_TYPES,
        }

    @router.post("/adoption/projects/{project_id}/groups")
    def save_group(
        project_id: int,
        data: GroupData,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, ADOPTION_ROLES)
        p = get_project(db, project_id)
        if not can_edit(user, p):
            raise HTTPException(status_code=403, detail="Only the project owner or an Admin can change the plan")
        error = logic.validate_group(data.department, data.eligible_users)
        if error:
            raise HTTPException(status_code=400, detail=error)
        row = (
            db.query(models.AdoptionGroup)
            .filter(models.AdoptionGroup.project_id == p.id, models.AdoptionGroup.department == data.department)
            .first()
        )
        if row is None:
            row = models.AdoptionGroup(
                project_id=p.id,
                department=data.department,
                created_by_name=user.name,
            )
            db.add(row)
        row.eligible_users = data.eligible_users
        db.commit()
        return {"message": "Saved"}

    @router.post("/adoption/projects/{project_id}/readings")
    def save_reading(
        project_id: int,
        data: ReadingData,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, ADOPTION_ROLES)
        p = get_project(db, project_id)
        if not can_edit(user, p):
            raise HTTPException(status_code=403, detail="Only the project owner or an Admin can add readings")
        group = (
            db.query(models.AdoptionGroup)
            .filter(models.AdoptionGroup.project_id == p.id, models.AdoptionGroup.department == data.department)
            .first()
        )
        if group is None:
            raise HTTPException(status_code=400, detail="Add this department to the plan first")
        error = logic.validate_reading(
            data.period,
            data.eligible_users,
            data.active_users,
            data.trained_users,
            data.avg_weekly_uses,
            data.feedback_score,
            data.feedback_responses,
        )
        if error:
            raise HTTPException(status_code=400, detail=error)

        row = (
            db.query(models.AdoptionReading)
            .filter(
                models.AdoptionReading.project_id == p.id,
                models.AdoptionReading.department == data.department,
                models.AdoptionReading.period == data.period,
            )
            .first()
        )
        if row is None:
            row = models.AdoptionReading(project_id=p.id, department=data.department, period=data.period)
            db.add(row)
        row.eligible_users = data.eligible_users
        row.active_users = data.active_users
        row.trained_users = data.trained_users
        row.avg_weekly_uses = data.avg_weekly_uses
        row.feedback_score = data.feedback_score
        row.feedback_responses = data.feedback_responses if data.feedback_score is not None else 0
        row.entered_by_name = user.name
        row.entered_by_role = user.role
        group.eligible_users = data.eligible_users
        db.commit()
        return {"message": "Saved"}

    # ---------------------------------------------------------------
    # Support actions
    # ---------------------------------------------------------------
    @router.post("/adoption/projects/{project_id}/actions")
    def add_action(
        project_id: int,
        data: ActionData,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, ADOPTION_ROLES)
        p = get_project(db, project_id)
        if not can_act(user, p):
            raise HTTPException(status_code=403, detail="Only the project owner, Leadership or an Admin can plan support")
        group = (
            db.query(models.AdoptionGroup)
            .filter(models.AdoptionGroup.project_id == p.id, models.AdoptionGroup.department == data.department)
            .first()
        )
        if group is None:
            raise HTTPException(status_code=400, detail="Choose a department from the plan")
        if data.action_type not in logic.ACTION_TYPES:
            raise HTTPException(status_code=400, detail="Choose a type of support")
        if not data.description.strip():
            raise HTTPException(status_code=400, detail="Describe the support action")
        db.add(
            models.AdoptionAction(
                project_id=p.id,
                department=data.department,
                action_type=data.action_type,
                description=data.description.strip(),
                assigned_to=data.assigned_to.strip(),
                due_date=data.due_date,
                status="Open",
                created_by_name=user.name,
                created_by_role=user.role,
            )
        )
        db.commit()
        return {"message": "Support action added"}

    @router.post("/adoption/actions/{action_id}/status")
    def update_action(
        action_id: int,
        data: ActionStatusData,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, ADOPTION_ROLES)
        row = db.get(models.AdoptionAction, action_id)
        if row is None:
            raise HTTPException(status_code=404, detail="Support action not found")
        p = get_project(db, row.project_id)
        if not can_act(user, p):
            raise HTTPException(status_code=403, detail="Only the project owner, Leadership or an Admin can update it")
        if data.status not in logic.ACTION_STATUSES:
            raise HTTPException(status_code=400, detail="Choose Open, In progress or Done")
        row.status = data.status
        row.note = data.note.strip() or row.note
        row.closed_at = now() if data.status == "Done" else None
        db.commit()
        return {"message": "Saved"}

    # ---------------------------------------------------------------
    # Company thresholds
    # ---------------------------------------------------------------
    @router.post("/adoption/settings")
    def adoption_settings(
        data: ThresholdData,
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        need_role(user, ["Admin"], "Only an Admin can change the thresholds")
        thresholds = {
            "adoption": data.adoption,
            "training": data.training,
            "feedback": data.feedback,
            "frequency": data.frequency,
        }
        error = logic.validate_thresholds(thresholds)
        if error:
            raise HTTPException(status_code=400, detail=error)
        put_setting(db, "adoption_thresholds", json.dumps(thresholds))
        db.commit()
        return {"message": "Saved"}

    return router