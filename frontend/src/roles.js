export const ALL = ["Benefit Owner", "Reviewer", "Finance Manager", "Leadership", "Admin"];
export const OWNER_ADMIN = ["Benefit Owner", "Admin"];
export const ADMIN_ONLY = ["Admin"];
export const OVERLAP_VIEW = ["Reviewer", "Finance Manager", "Leadership", "Admin"];
export const FEATURE_ROLES = ["Benefit Owner", "Finance Manager", "Leadership", "Admin"];

export const MENU = [
  { to: "/dashboard", label: "Dashboard", roles: ALL },
  { to: "/projects", label: "Projects", roles: ALL },
  { to: "/new-project", label: "New Project", roles: OWNER_ADMIN },
  { to: "/planned-value", label: "Planned Value", roles: OWNER_ADMIN },
  { to: "/realized-value", label: "Realized Value", roles: OWNER_ADMIN },
  { to: "/approvals", label: "Approvals", roles: ALL },
  { to: "/reports", label: "Reports", roles: ALL },
  { to: "/duplicates", label: "Duplicate Benefits", roles: OVERLAP_VIEW },
  { to: "/simulator", label: "Impact Simulator", roles: FEATURE_ROLES },
  { to: "/priorities", label: "Investment Priority", roles: FEATURE_ROLES },
  { to: "/adoption", label: "Adoption Intelligence", roles: FEATURE_ROLES },
  { to: "/users", label: "Users", roles: ADMIN_ONLY },
];