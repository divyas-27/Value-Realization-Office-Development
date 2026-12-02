"""Calculations for the three company-level features.

Feature 01: duplicate benefit detection  (find_overlaps)
Feature 02: decision impact simulator    (estimate, sensitivity)
Feature 03: investment prioritization    (score_projects)

Nothing in this file touches the database, so every rule can be tested on its own.
"""
import json
import re
from difflib import SequenceMatcher

# ---------------------------------------------------------------
# Feature 01: duplicate benefit detection
# ---------------------------------------------------------------
STOP_WORDS = {"the", "a", "an", "of", "in", "on", "for", "and", "to", "per", "by", "with", "from", "at", "is"}
FILLER_WORDS = {
    "monthly", "annual", "yearly", "month", "year", "cost", "saved", "saving",
    "reduced", "reduction", "reduce", "total", "amount", "hour", "hrs", "time",
}


def tokens(text):
    """Meaningful words of a KPI. Falls back to all words when only generic words are left."""
    words = re.findall(r"[a-z]+", (text or "").lower())
    words = [w[:-1] if len(w) > 3 and w.endswith("s") else w for w in words]
    words = [w for w in words if w not in STOP_WORDS]
    meaningful = [w for w in words if w not in FILLER_WORDS]
    return meaningful or words


def kpi_similarity(a, b):
    """0 to 1. How much two KPI descriptions talk about the same thing."""
    sa, sb = set(tokens(a)), set(tokens(b))
    if not sa or not sb:
        return 0.0
    overlap = len(sa & sb) / min(len(sa), len(sb))
    ratio = SequenceMatcher(None, " ".join(sorted(sa)), " ".join(sorted(sb))).ratio()
    return round(max(overlap, ratio), 3)


def closeness(a, b):
    """0 to 1. How close two amounts are (1 means equal)."""
    a, b = float(a or 0), float(b or 0)
    if a <= 0 or b <= 0:
        return 0.0
    return round(min(a, b) / max(a, b), 3)


def find_overlaps(projects, threshold):
    """projects: list of dicts with id, kpi, benefit_type, months (set of 'YYYY-MM') and amount.
    Returns one dict per pair that may claim the same saving."""
    found = []
    ordered = sorted(projects, key=lambda p: p["id"])
    for i, a in enumerate(ordered):
        for b in ordered[i + 1:]:
            if a["benefit_type"] != b["benefit_type"]:
                continue
            common = sorted(set(a["months"]) & set(b["months"]))
            if not common:
                continue
            similarity = kpi_similarity(a["kpi"], b["kpi"])
            if similarity < threshold:
                continue
            close = closeness(a["amount"], b["amount"])
            severity = "High" if similarity >= 0.85 and close >= 0.8 else "Medium"
            found.append(
                {
                    "a": a["id"],
                    "b": b["id"],
                    "similarity": similarity,
                    "months": ", ".join(common),
                    "amount_a": float(a["amount"] or 0),
                    "amount_b": float(b["amount"] or 0),
                    "severity": severity,
                }
            )
    return found


# ---------------------------------------------------------------
# Feature 02: decision impact simulator
# ---------------------------------------------------------------
def validate_simulation(base_annual, base_adoption, scenario_adoption, delay_months, benefit_change_pct, investment):
    if base_annual < 0:
        return "The expected annual benefit cannot be negative"
    if not 0 < base_adoption <= 100:
        return "The base adoption must be between 1 and 100"
    if not 0 <= scenario_adoption <= 100:
        return "The scenario adoption must be between 0 and 100"
    if not 0 <= delay_months <= 24:
        return "The delay must be between 0 and 24 months"
    if not -100 <= benefit_change_pct <= 200:
        return "The benefit change must be between -100 and 200 percent"
    if investment < 0:
        return "The investment cannot be negative"
    return None


def estimate(base_annual, base_adoption, scenario_adoption, delay_months, benefit_change_pct, investment):
    """Simple proportional model: benefit moves in step with adoption.
    A delay removes the months before the benefit starts from the first year."""
    factor = scenario_adoption / base_adoption
    annual = base_annual * factor * (1 + benefit_change_pct / 100)
    first_year = annual * max(0, 12 - delay_months) / 12
    payback = None
    if investment > 0 and annual > 0:
        payback = round(investment / (annual / 12) + delay_months, 1)
    return {
        "annual": round(annual, 2),
        "first_year": round(first_year, 2),
        "payback_months": payback,
    }


def sensitivity(base_annual, base_adoption, benefit_change_pct, delay_months=0, investment=0):
    """The same estimate for adoption levels 10, 20 ... 100, for the chart."""
    return [
        {"adoption": a, "annual": estimate(base_annual, base_adoption, a, delay_months, benefit_change_pct, investment)["annual"]}
        for a in range(10, 101, 10)
    ]


# ---------------------------------------------------------------
# Feature 03: investment prioritization
# ---------------------------------------------------------------
RISK_POINTS = {"Low": 100, "Medium": 60, "High": 25}
DEFAULT_WEIGHTS = {"benefit": 40, "risk": 20, "strategic": 25, "readiness": 15}


def parse_weights(raw):
    """Weights stored by the Admin (JSON text). Falls back to the defaults."""
    try:
        data = json.loads(raw)
        weights = {k: float(data[k]) for k in DEFAULT_WEIGHTS}
        if all(v >= 0 for v in weights.values()) and sum(weights.values()) > 0:
            return weights
    except (TypeError, ValueError, KeyError):
        pass
    return dict(DEFAULT_WEIGHTS)


def validate_weights(budget, weights):
    if budget < 0:
        return "The budget cannot be negative"
    if any(v < 0 for v in weights.values()):
        return "Weights cannot be negative"
    if round(sum(weights.values()), 6) != 100:
        return "The four weights must add up to 100"
    return None


def validate_priority_input(investment, benefit, risk, strategic, readiness):
    if investment <= 0:
        return "The investment requested must be more than 0"
    if benefit < 0:
        return "The expected annual benefit cannot be negative"
    if risk not in RISK_POINTS:
        return "Risk must be Low, Medium or High"
    if not 1 <= strategic <= 5:
        return "Strategic importance must be between 1 and 5"
    if not 1 <= readiness <= 5:
        return "Readiness must be between 1 and 5"
    return None


def reasons_for(ratio, benefit_pts, risk, strategic, readiness):
    out = []
    if benefit_pts >= 70:
        level = "strong"
    elif benefit_pts < 35:
        level = "weak"
    else:
        level = "moderate"
    out.append(f"yearly benefit is {ratio:.1f}x the investment ({level} compared with the others)")
    out.append(f"{risk.lower()} risk")
    if strategic >= 4:
        out.append("high strategic importance")
    elif strategic <= 2:
        out.append("low strategic importance")
    if readiness >= 4:
        out.append("ready to start")
    elif readiness <= 2:
        out.append("not ready yet")
    return out


def score_projects(items, weights, budget):
    """items: dicts with investment, annual_benefit, risk, strategic, readiness (plus any extra keys).
    Returns the items ranked best first, each with a score, reasons and a budget decision."""
    ratios = [i["annual_benefit"] / i["investment"] for i in items if i["investment"] > 0]
    best_ratio = max(ratios, default=0)
    total_weight = sum(weights.values()) or 1

    scored = []
    for i in items:
        ratio = i["annual_benefit"] / i["investment"] if i["investment"] > 0 else 0
        benefit_pts = round(ratio / best_ratio * 100, 1) if best_ratio > 0 else 0
        risk_pts = RISK_POINTS.get(i["risk"], 60)
        strategic_pts = i["strategic"] * 20
        readiness_pts = i["readiness"] * 20
        score = (
            weights["benefit"] * benefit_pts
            + weights["risk"] * risk_pts
            + weights["strategic"] * strategic_pts
            + weights["readiness"] * readiness_pts
        ) / total_weight
        row = dict(i)
        row.update(
            {
                "ratio": round(ratio, 2),
                "score": round(score, 1),
                "points": {
                    "benefit": benefit_pts,
                    "risk": risk_pts,
                    "strategic": strategic_pts,
                    "readiness": readiness_pts,
                },
                "reasons": reasons_for(ratio, benefit_pts, i["risk"], i["strategic"], i["readiness"]),
            }
        )
        scored.append(row)

    scored.sort(key=lambda r: (-r["score"], -r["ratio"], r.get("id", 0)))

    remaining = budget
    for n, r in enumerate(scored, start=1):
        r["rank"] = n
        if budget > 0:
            if r["investment"] <= remaining:
                r["decision"] = "Within budget"
                remaining -= r["investment"]
            else:
                r["decision"] = "Over budget"
        else:
            r["decision"] = ""
    return scored


def summarize(ranked, budget):
    funded = [r for r in ranked if r["decision"] == "Within budget"]
    return {
        "total_requested": sum(r["investment"] for r in ranked),
        "budget": budget,
        "funded_investment": sum(r["investment"] for r in funded),
        "funded_benefit": sum(r["annual_benefit"] for r in funded),
        "remaining": (budget - sum(r["investment"] for r in funded)) if budget > 0 else 0,
        "funded_count": len(funded),
    }
# ---------------------------------------------------------------
# Feature 03 (quarters and years)
# ---------------------------------------------------------------
QUARTERS = [1, 2, 3, 4]


def validate_period(year, quarter):
    if not 2000 <= year <= 2100:
        return "The year must be between 2000 and 2100"
    if quarter not in QUARTERS:
        return "The quarter must be 1, 2, 3 or 4"
    return None


def parse_budgets(raw):
    """Quarterly budgets of one year, stored by the Admin as JSON text like {"1": 2500000, ...}."""
    try:
        data = json.loads(raw)
        return {q: max(0.0, float(data.get(str(q), 0))) for q in QUARTERS}
    except (TypeError, ValueError, AttributeError):
        return {q: 0.0 for q in QUARTERS}


def allocate_by_quarter(ranked, budgets):
    """Walk down the ranked list. A project is within budget when its quarter still has
    enough money left. Money does not move between quarters."""
    remaining = dict(budgets)
    has_budget = sum(budgets.values()) > 0
    for r in ranked:
        if not has_budget:
            r["decision"] = ""
        elif r["investment"] <= remaining.get(r["quarter"], 0):
            r["decision"] = "Within budget"
            remaining[r["quarter"]] -= r["investment"]
        else:
            r["decision"] = "Over budget"
    return ranked


def quarter_summaries(ranked, budgets):
    """One summary per quarter, plus one for the whole year."""

    def build(rows, budget):
        funded = [r for r in rows if r["decision"] == "Within budget"]
        funded_investment = sum(r["investment"] for r in funded)
        return {
            "budget": budget,
            "requested": sum(r["investment"] for r in rows),
            "projects": len(rows),
            "funded_count": len(funded),
            "funded_investment": funded_investment,
            "funded_benefit": sum(r["annual_benefit"] for r in funded),
            "remaining": (budget - funded_investment) if budget > 0 else 0,
        }

    quarters = []
    for q in QUARTERS:
        row = build([r for r in ranked if r["quarter"] == q], budgets.get(q, 0))
        row["quarter"] = q
        quarters.append(row)
    return quarters, build(ranked, sum(budgets.values()))