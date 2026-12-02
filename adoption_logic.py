"""Calculations for feature 04: employee adoption intelligence.

The app only works with department-level numbers (counts and averages).
It never stores or shows individual employees.
"""
import json
import re

DEFAULT_THRESHOLDS = {"adoption": 60.0, "training": 70.0, "feedback": 3.0, "frequency": 2.0}
ACTION_TYPES = ["Training", "Process guidance", "Extra support", "Fix usability issue", "Other"]
ACTION_STATUSES = ["Open", "In progress", "Done"]

LOW = "Low adoption"
ATTENTION = "Needs attention"
ON_TRACK = "On track"
NO_DATA = "No data yet"


def percent(part, whole):
    return round(part / whole * 100, 1) if whole and whole > 0 else 0.0


# ---------------------------------------------------------------
# Settings (agreed by the company, changed only by the Admin)
# ---------------------------------------------------------------
def parse_thresholds(raw):
    try:
        data = json.loads(raw)
        thresholds = {k: float(data[k]) for k in DEFAULT_THRESHOLDS}
        if validate_thresholds(thresholds) is None:
            return thresholds
    except (TypeError, ValueError, KeyError):
        pass
    return dict(DEFAULT_THRESHOLDS)


def validate_thresholds(t):
    if not 1 <= t["adoption"] <= 100:
        return "The adoption threshold must be between 1 and 100"
    if not 1 <= t["training"] <= 100:
        return "The training threshold must be between 1 and 100"
    if not 1 <= t["feedback"] <= 5:
        return "The feedback threshold must be between 1 and 5"
    if t["frequency"] < 0:
        return "The usage frequency threshold cannot be negative"
    return None


# ---------------------------------------------------------------
# Validation of what people enter
# ---------------------------------------------------------------
def validate_group(department, eligible):
    if not department.strip():
        return "Choose a department"
    if eligible < 1:
        return "The number of eligible users must be at least 1"
    return None


def validate_reading(period, eligible, active, trained, uses, score, responses):
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", period):
        return "The month must look like 2026-11"
    if eligible < 1:
        return "The number of eligible users must be at least 1"
    if not 0 <= active <= eligible:
        return "Active users must be between 0 and the number of eligible users"
    if not 0 <= trained <= eligible:
        return "Trained users must be between 0 and the number of eligible users"
    if uses < 0:
        return "Uses per week cannot be negative"
    if responses < 0:
        return "Feedback responses cannot be negative"
    if score is not None:
        if not 1 <= score <= 5:
            return "The feedback score must be between 1 and 5"
        if responses < 1:
            return "Enter how many people gave the feedback"
    return None


# ---------------------------------------------------------------
# Analysis
# ---------------------------------------------------------------
SUGGESTIONS = {
    "adoption": ("Process guidance", "Run short awareness sessions and process guidance with this team"),
    "training": ("Training", "Schedule a training session for the people who are not trained yet"),
    "frequency": ("Process guidance", "Check how the tool fits the daily work and agree when it should be used"),
    "feedback": ("Fix usability issue", "Collect what blocks the team (usability, missing features) and fix the top issues"),
}


def analyse_group(department, readings, thresholds):
    """readings: list of dicts for one department, any order. Uses the latest month."""
    readings = sorted(readings, key=lambda r: r["period"])
    out = {
        "department": department,
        "has_data": bool(readings),
        "period": "",
        "eligible": 0,
        "active": 0,
        "adoption": 0.0,
        "trained": 0,
        "training": 0.0,
        "frequency": 0.0,
        "feedback": None,
        "responses": 0,
        "trend": "New",
        "change": None,
        "falling": False,
        "status": NO_DATA,
        "weak": [],
        "reasons": [],
        "suggestions": [],
        "history": [],
    }
    if not readings:
        return out

    history = [{"period": r["period"], "adoption": percent(r["active_users"], r["eligible_users"])} for r in readings]
    latest = readings[-1]
    out.update(
        {
            "period": latest["period"],
            "eligible": latest["eligible_users"],
            "active": latest["active_users"],
            "adoption": history[-1]["adoption"],
            "trained": latest["trained_users"],
            "training": percent(latest["trained_users"], latest["eligible_users"]),
            "frequency": latest["avg_weekly_uses"],
            "feedback": latest["feedback_score"],
            "responses": latest["feedback_responses"],
            "history": history,
        }
    )

    if len(history) >= 2:
        change = round(history[-1]["adoption"] - history[-2]["adoption"], 1)
        out["change"] = change
        out["trend"] = "Up" if change > 0 else "Down" if change < 0 else "Flat"
    if len(history) >= 3:
        a, b, c = (h["adoption"] for h in history[-3:])
        out["falling"] = a > b > c

    weak, reasons = [], []
    if out["adoption"] < thresholds["adoption"]:
        weak.append("adoption")
        reasons.append(f"only {out['adoption']}% of eligible users are active (threshold {thresholds['adoption']:g}%)")
    if out["training"] < thresholds["training"]:
        weak.append("training")
        reasons.append(f"training completion is {out['training']}% (threshold {thresholds['training']:g}%)")
    if out["frequency"] < thresholds["frequency"]:
        weak.append("frequency")
        reasons.append(
            f"active users use it {out['frequency']:g} times a week on average (threshold {thresholds['frequency']:g})"
        )
    if out["feedback"] is not None and out["responses"] > 0 and out["feedback"] < thresholds["feedback"]:
        weak.append("feedback")
        reasons.append(
            f"feedback score is {out['feedback']:g}/5 from {out['responses']} responses (threshold {thresholds['feedback']:g})"
        )

    out["weak"] = weak
    out["reasons"] = reasons
    seen = set()
    for key in weak:
        kind, text = SUGGESTIONS[key]
        if kind not in seen:
            seen.add(kind)
            out["suggestions"].append({"type": kind, "text": text})
    if "adoption" in weak:
        out["status"] = LOW
    elif weak:
        out["status"] = ATTENTION
    else:
        out["status"] = ON_TRACK
    return out


def overall(analyses):
    """Adoption across all departments that have a reading (latest month of each)."""
    with_data = [a for a in analyses if a["has_data"]]
    active = sum(a["active"] for a in with_data)
    eligible = sum(a["eligible"] for a in with_data)
    return {
        "active": active,
        "eligible": eligible,
        "adoption": percent(active, eligible) if eligible else None,
        "departments": len(analyses),
        "with_data": len(with_data),
        "needing_support": len([a for a in with_data if a["status"] in (LOW, ATTENTION)]),
        "low": len([a for a in with_data if a["status"] == LOW]),
    }