interface RoleEntry {
  id: number;
  name: string;
  clientId?: number;
}

export function isAdminRole(roles?: RoleEntry[]): boolean {
  if (!roles?.length) return false;
  return roles.some(
    (r) =>
      r.name === "Admin" ||
      r.name === "Client Administrator"
  );
}
