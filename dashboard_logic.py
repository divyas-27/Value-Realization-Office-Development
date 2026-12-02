"""Calculations for the Value Realization Dashboard.

Money (tangible) and time saved in hours (intangible) are always kept apart.
"""
STAGES = ["Idea", "Planning", "Execution", "Delivery", "Approval"]
ZERO = {"planned": 0, "realized": 0}


def pct(part, whole):
    return round(part / whole * 100, 1) if whole and whole > 0 else 0.0


def quarter_of(month):
    """'2026-11' -> 4"""
    return (int(month[5:7]) - 1) // 3 + 1


def in_period(month, year, quarter):
    """year 0 means all years, quarter 0 means all quarters."""
    if year and int(month[:4]) != year:
        return False
    if quarter and quarter_of(month) != quarter:
        return False
    return True


def approval_status_map(rows):
    """rows: (project id, round, step status). The latest round decides."""
    rounds = {}
    for pid, rnd, status in rows:
        rounds.setdefault(pid, {}).setdefault(rnd, []).append(status)
    out = {}
    for pid, by_round in rounds.items():
        statuses = by_round[max(by_round)]
        if "Rejected" in statuses:
            out[pid] = "Rejected"
        elif all(s == "Approved" for s in statuses):
            out[pid] = "Approved"
        else:
            out[pid] = "In review"
    return out


def is_declining(realized_by_month):
    """Realized value fell two months in a row (three readings, each lower than the last)."""
    values = [realized_by_month[m] for m in sorted(realized_by_month)]
    return len(values) >= 3 and values[-3] > values[-2] > values[-1]


def status_and_risk(stage, approval, target, planned, realized, target_date, declining, today):
    overdue = bool(target_date) and target_date < today and target > 0 and realized < target
    if approval == "Approved":
        status = "Completed"
    elif declining or overdue:
        status = "At Risk"
    elif stage == "Idea":
        status = "Planned"
    else:
        status = "In Progress"

    if approval == "Approved":
        risk = "Low"
    elif declining or overdue:
        risk = "High"
    elif approval == "Rejected" or (stage in ("Delivery", "Approval") and planned > 0 and realized < 0.5 * planned):
        risk = "Medium"
    else:
        risk = "Low"
    return status, risk


def health_message(health):
    if health is None:
        return "Add planned and realized values to see how the portfolio is doing."
    if health < 30:
        return "Focus on completing approvals and improving realization for better value outcomes."
    if health < 70:
        return "Good progress. Keep delivery on track and close the remaining approvals."
    return "Strong realization. Protect the gains and track that they last."


def build_overview(projects, entries, approvals, year, quarter, department, today):
    """projects: dicts (id, title, department, benefit_type, stage, target_value, target_date).
    entries: dicts (initiative_id, kind, month, amount). approvals: (project id, round, status) tuples."""
    scoped = [p for p in projects if not department or (p["department"] or "") == department]
    ids = {p["id"] for p in scoped}
    kinds = {p["id"]: p["benefit_type"] or "Tangible" for p in scoped}

    all_time, in_range, realized_months, money_months = {}, {}, {}, {}
    for e in entries:
        pid = e["initiative_id"]
        if pid not in ids:
            continue
        all_time.setdefault(pid, dict(ZERO))[e["kind"]] += e["amount"]
        if e["kind"] == "realized":
            by_month = realized_months.setdefault(pid, {})
            by_month[e["month"]] = by_month.get(e["month"], 0) + e["amount"]
        if in_period(e["month"], year, quarter):
            in_range.setdefault(pid, dict(ZERO))[e["kind"]] += e["amount"]
            if kinds[pid] == "Tangible":
                row = money_months.setdefault(e["month"], {"month": e["month"], "planned": 0, "realized": 0})
                row[e["kind"]] += e["amount"]

    def totals_for(benefit):
        chosen = [p for p in scoped if (p["benefit_type"] or "Tangible") == benefit]
        target = sum(p["target_value"] or 0 for p in chosen)
        planned = sum(in_range.get(p["id"], ZERO)["planned"] for p in chosen)
        realized = sum(in_range.get(p["id"], ZERO)["realized"] for p in chosen)
        return {
            "projects": len(chosen),
            "target": target,
            "planned": planned,
            "realized": realized,
            "planned_pct": pct(planned, target),
            "realized_pct": pct(realized, target),
            "remaining": max(target - realized, 0),
        }

    money = totals_for("Tangible")
    time = totals_for("Intangible")

    stages = {s: 0 for s in STAGES}
    for p in scoped:
        stages[p["stage"] if p["stage"] in STAGES else "Idea"] += 1

    approval = approval_status_map(approvals)
    rows, declining_titles, pending_titles = [], [], []
    for p in scoped:
        pid = p["id"]
        state = approval.get(pid, "Not submitted")
        declining = is_declining(realized_months.get(pid, {}))
        total = all_time.get(pid, ZERO)
        status, risk = status_and_risk(
            p["stage"], state, p["target_value"] or 0, total["planned"], total["realized"],
            p["target_date"], declining, today,
        )
        if declining:
            declining_titles.append(p["title"])
        if p["stage"] == "Approval" and state != "Approved":
            pending_titles.append(p["title"])
        shown = in_range.get(pid, ZERO)
        rows.append(
            {
                "id": pid,
                "title": p["title"],
                "department": p["department"] or "",
                "benefit_type": p["benefit_type"] or "Tangible",
                "planned": shown["planned"],
                "realized": shown["realized"],
                "status": status,
                "risk": risk,
            }
        )
    rows.sort(key=lambda r: (r["benefit_type"] == "Intangible", -r["planned"], r["id"]))

    insights = []
    if declining_titles:
        first = declining_titles[0]
        more = len(declining_titles) - 1
        text = f"{first} has declined for 3 periods." if not more else f"{first} and {more} more have declined for 3 periods."
        insights.append({"title": "Declining Realization", "text": text, "badge": "Review", "tone": "red"})
    else:
        insights.append(
            {"title": "Realization Trend", "text": "No project shows a falling realized value.", "badge": "Good", "tone": "green"}
        )
    if pending_titles:
        n = len(pending_titles)
        insights.append(
            {
                "title": "Approval Bottleneck",
                "text": f"{n} project{'s are' if n != 1 else ' is'} waiting at the approval stage.",
                "badge": "Action",
                "tone": "amber",
            }
        )
    else:
        insights.append(
            {"title": "Approvals", "text": "No project is waiting at the approval stage.", "badge": "Clear", "tone": "green"}
        )
    if time["projects"] > 0 and time["target"] > 0:
        insights.append(
            {
                "title": "Time-Saving Benefits",
                "text": f"{time['realized']:g} hours realized against {time['target']:g} hours target.",
                "badge": "Track",
                "tone": "green",
            }
        )
    else:
        insights.append(
            {"title": "Time-Saving Benefits", "text": "No time-saving projects yet.", "badge": "Info", "tone": "blue"}
        )

    health = pct(money["realized"], money["planned"]) if money["planned"] > 0 else None
    years = sorted({int(e["month"][:4]) for e in entries} | {today.year})
    return {
        "year": year,
        "quarter": quarter,
        "department": department,
        "years": years,
        "departments": sorted({p["department"] for p in projects if p["department"]}),
        "money": money,
        "time": time,
        "monthly": [money_months[m] for m in sorted(money_months)],
        "stages": stages,
        "total_projects": len(scoped),
        "insights": insights,
        "top_projects": rows,
        "health": {"percent": health, "message": health_message(health)},
    }