import { clock } from '../../lib/time.js';

/**
 * Pure permission checks over a loaded access object:
 * { global: string[], byDept: { [key]: number[] }, delegations: [{ id, delegatorId, keys, startsAt, endsAt }] }
 * Resolution order (02-roles-permissions.md §5): global role → department role (matching department) → active delegation.
 */
const activeDelegation = (access, key, now) =>
  access.delegations.find(
    (d) => d.keys.includes(key) && new Date(d.startsAt) <= now && now < new Date(d.endsAt),
  );

export function check(access, key, { departmentId } = {}, now = clock.now()) {
  if (access.global.includes(key)) return { allowed: true };
  if (departmentId != null && (access.byDept[key] ?? []).includes(departmentId))
    return { allowed: true };
  const d = activeDelegation(access, key, now);
  if (d) return { allowed: true, onBehalfOfUserId: d.delegatorId };
  return { allowed: false };
}

export const can = (access, key, scope, now) => check(access, key, scope, now).allowed;

/** For list filters: 'ALL' when a global grant (or delegation) applies, else the department ids the user may see. */
export function departmentScope(access, key, now = clock.now()) {
  if (access.global.includes(key) || activeDelegation(access, key, now)) return 'ALL';
  return access.byDept[key] ?? [];
}

/** Prisma `where` fragment for a department column. */
export function departmentFilter(access, key, column = 'departmentId') {
  const scope = departmentScope(access, key);
  return scope === 'ALL' ? {} : { [column]: { in: scope } };
}

/** Holds the key globally, by delegation, or in at least one department: for rules about the user's own rows. */
export function hasAnywhere(access, key, now = clock.now()) {
  const scope = departmentScope(access, key, now);
  return scope === 'ALL' || scope.length > 0;
}
