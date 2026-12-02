from sqlalchemy import Column, Integer, String, Float, Date, DateTime, ForeignKey
from sqlalchemy.sql import func
from database import Base


class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    name = Column(String)
    email = Column(String, unique=True, nullable=False)
    password_hash = Column(String, nullable=False)
    role = Column(String, default="Benefit Owner")
    created_at = Column(DateTime, server_default=func.now())


class Initiative(Base):
    """One project (called an initiative in the database)."""
    __tablename__ = "initiatives"
    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    department = Column(String)
    kpi = Column(String)
    benefit_type = Column(String, default="Tangible")
    baseline_value = Column(Float, default=0)
    target_value = Column(Float, default=0)
    target_date = Column(Date)
    stage = Column(String, default="Idea")
    owner_id = Column(Integer, ForeignKey("users.id"))
    owner_name = Column(String)
    last_changed_by_name = Column(String)
    last_changed_by_role = Column(String)
    last_changed_at = Column(DateTime)
    receipt_code = Column(String, unique=True)
    receipt_issued_at = Column(DateTime)
    created_at = Column(DateTime, server_default=func.now())


class ValueEntry(Base):
    """A planned or realized amount for one month of a project."""
    __tablename__ = "value_entries"
    id = Column(Integer, primary_key=True)
    initiative_id = Column(Integer, ForeignKey("initiatives.id"), nullable=False, index=True)
    kind = Column(String, nullable=False)
    month = Column(String, nullable=False)
    amount = Column(Float, nullable=False)
    note = Column(String)
    created_by = Column(Integer, ForeignKey("users.id"))
    created_by_name = Column(String)
    created_by_role = Column(String)
    created_at = Column(DateTime, server_default=func.now())


class Approval(Base):
    """One approval step of one submission round."""
    __tablename__ = "approvals"
    id = Column(Integer, primary_key=True)
    initiative_id = Column(Integer, ForeignKey("initiatives.id"), nullable=False, index=True)
    round = Column(Integer, default=1)
    step = Column(String, nullable=False)
    status = Column(String, default="Pending")
    comment = Column(String)
    decided_by = Column(Integer, ForeignKey("users.id"))
    decided_by_name = Column(String)
    decided_by_role = Column(String)
    decided_at = Column(DateTime)


class StageHistory(Base):
    """Audit trail: who moved a project from one stage to another, and when."""
    __tablename__ = "project_stage_history"
    id = Column(Integer, primary_key=True)
    initiative_id = Column(Integer, ForeignKey("initiatives.id"), nullable=False, index=True)
    from_stage = Column(String)
    to_stage = Column(String, nullable=False)
    changed_by = Column(Integer, ForeignKey("users.id"))
    changed_by_name = Column(String)
    changed_by_role = Column(String)
    changed_at = Column(DateTime, server_default=func.now())


class Setting(Base):
    """Admin settings, for example the Leadership approval limit."""
    __tablename__ = "settings"
    key = Column(String, primary_key=True)
    value = Column(String)

class BenefitOverlap(Base):
    """Feature 01: two projects that may claim the same saving (flagged for Finance)."""
    __tablename__ = "benefit_overlaps"
    id = Column(Integer, primary_key=True)
    project_a_id = Column(Integer, ForeignKey("initiatives.id"), nullable=False, index=True)
    project_b_id = Column(Integer, ForeignKey("initiatives.id"), nullable=False, index=True)
    similarity = Column(Float, default=0)
    overlap_months = Column(String)
    amount_a = Column(Float, default=0)
    amount_b = Column(Float, default=0)
    severity = Column(String, default="Medium")
    status = Column(String, default="Open")
    overlap_amount = Column(Float, default=0)
    finance_note = Column(String)
    reviewed_by_name = Column(String)
    reviewed_by_role = Column(String)
    reviewed_at = Column(DateTime)
    created_at = Column(DateTime, server_default=func.now())


class Scenario(Base):
    """Feature 02: a saved what-if scenario. It never changes the real project values."""
    __tablename__ = "scenarios"
    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("initiatives.id"), nullable=False, index=True)
    name = Column(String, nullable=False)
    note = Column(String)
    base_annual = Column(Float, default=0)
    base_adoption = Column(Float, default=80)
    scenario_adoption = Column(Float, default=0)
    delay_months = Column(Integer, default=0)
    benefit_change_pct = Column(Float, default=0)
    investment = Column(Float, default=0)
    annual_estimate = Column(Float, default=0)
    first_year_estimate = Column(Float, default=0)
    payback_months = Column(Float)
    created_by = Column(Integer, ForeignKey("users.id"))
    created_by_name = Column(String)
    created_by_role = Column(String)
    created_at = Column(DateTime, server_default=func.now())


class PriorityInput(Base):
    """Feature 03: the inputs used to rank a project for investment."""
    __tablename__ = "priority_inputs"
    id = Column(Integer, primary_key=True)
    initiative_id = Column(Integer, ForeignKey("initiatives.id"), nullable=False, unique=True, index=True)
    investment_requested = Column(Float, default=0)
    expected_annual_benefit = Column(Float, default=0)
    risk_level = Column(String, default="Medium")
    strategic_score = Column(Integer, default=3)
    readiness_score = Column(Integer, default=3)
    fiscal_year = Column(Integer)
    start_quarter = Column(Integer)
    updated_by_name = Column(String)
    updated_by_role = Column(String)
    updated_at = Column(DateTime)

class AdoptionGroup(Base):
    """Feature 04: a department that should use a project's new system, with its eligible users."""
    __tablename__ = "adoption_groups"
    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("initiatives.id"), nullable=False, index=True)
    department = Column(String, nullable=False)
    eligible_users = Column(Integer, default=0)
    created_by_name = Column(String)
    created_at = Column(DateTime, server_default=func.now())


class AdoptionReading(Base):
    """One monthly set of department-level numbers. No individual employee is stored."""
    __tablename__ = "adoption_readings"
    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("initiatives.id"), nullable=False, index=True)
    department = Column(String, nullable=False)
    period = Column(String, nullable=False)
    eligible_users = Column(Integer, default=0)
    active_users = Column(Integer, default=0)
    trained_users = Column(Integer, default=0)
    avg_weekly_uses = Column(Float, default=0)
    feedback_score = Column(Float)
    feedback_responses = Column(Integer, default=0)
    entered_by_name = Column(String)
    entered_by_role = Column(String)
    created_at = Column(DateTime, server_default=func.now())


class AdoptionAction(Base):
    """A support action (training, guidance...) planned for a department."""
    __tablename__ = "adoption_actions"
    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("initiatives.id"), nullable=False, index=True)
    department = Column(String, nullable=False)
    action_type = Column(String, nullable=False)
    description = Column(String, nullable=False)
    assigned_to = Column(String)
    due_date = Column(Date)
    status = Column(String, default="Open")
    note = Column(String)
    created_by_name = Column(String)
    created_by_role = Column(String)
    created_at = Column(DateTime, server_default=func.now())
    closed_at = Column(DateTime)