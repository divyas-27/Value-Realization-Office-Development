"""Endpoint for the Value Realization Dashboard.

The calculations are in dashboard_logic.py. This file only reads the database.
"""
from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

import dashboard_logic as logic
import models


def make_router(get_db, get_current_user):
    router = APIRouter()

    @router.get("/dashboard/overview")
    def dashboard_overview(
        year: int = 0,
        quarter: int = 0,
        department: str = "",
        user: models.User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ):
        if quarter not in (0, 1, 2, 3, 4):
            raise HTTPException(status_code=400, detail="The quarter must be 1, 2, 3 or 4")
        if year and not 2000 <= year <= 2100:
            raise HTTPException(status_code=400, detail="The year must be between 2000 and 2100")

        projects = [
            {
                "id": p.id,
                "title": p.title,
                "department": p.department or "",
                "benefit_type": p.benefit_type or "Tangible",
                "stage": p.stage or "Idea",
                "target_value": p.target_value or 0,
                "target_date": p.target_date,
            }
            for p in db.query(models.Initiative).order_by(models.Initiative.id).all()
        ]
        entries = [
            {"initiative_id": e.initiative_id, "kind": e.kind, "month": e.month, "amount": e.amount}
            for e in db.query(models.ValueEntry).all()
        ]
        approvals = [(a.initiative_id, a.round or 1, a.status) for a in db.query(models.Approval).all()]

        result = logic.build_overview(projects, entries, approvals, year, quarter, department, date.today())
        result["updated_at"] = datetime.now().strftime("%d %b %Y, %I:%M %p")
        return result

    return router