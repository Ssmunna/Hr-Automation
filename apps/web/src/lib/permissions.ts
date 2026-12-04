export interface Access {
  permissions: string[];
  departmentPermissions: Record<string, number[]>;
  delegations?: { delegatorId: string; keys: string[]; startsAt: string; endsAt: string }[];
}

/** Mirrors the API check for hiding UI only. The API stays the single enforcement point. */
export function can(
  access: Access | undefined,
  key: string,
  scope?: { departmentId?: number },
  now = new Date(),
) {
  if (!access) return false;
  if (access.permissions.includes(key)) return true;
  if (
    scope?.departmentId != null &&
    access.departmentPermissions[key]?.includes(scope.departmentId)
  )
    return true;
  return Boolean(
    access.delegations?.some(
      (d) => d.keys.includes(key) && new Date(d.startsAt) <= now && now < new Date(d.endsAt),
    ),
  );
}

/** Any grant at all (global or in some department): for menu entries that list department-scoped data. */
export const canAnywhere = (access: Access | undefined, key: string) =>
  can(access, key) || Boolean(access && (access.departmentPermissions[key]?.length ?? 0) > 0);
