export const MODULES = ["registrations", "verification", "staff", "offers", "videos", "audit", "exports"] as const;
export const ACTIONS = ["view", "create", "edit", "approve", "export", "publish"] as const;

export const ROLE_LABEL: Record<string, string> = {
  super_admin: "Super Admin",
  manager: "Manager",
  supervisor: "Supervisor",
  clerk: "Clerk",
};

// Which role the current user is allowed to create (mirrors the API rule).
export const CREATES: Record<string, string | null> = {
  super_admin: "manager",
  manager: "supervisor",
  supervisor: "clerk",
  clerk: null,
};
