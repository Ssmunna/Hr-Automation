import { Navigate, Outlet, useLocation } from 'react-router';
import { useMe } from '@/features/auth/useMe';
import { LoadingState, NoPermission } from '@/components/feedback/States';
import { can, canAnywhere } from '@/lib/permissions';

export function RequireAuth() {
  const { data: me, isLoading, isError } = useMe();
  const location = useLocation();
  if (isLoading)
    return (
      <div className="p-8">
        <LoadingState rows={3} />
      </div>
    );
  if (isError)
    return (
      <div className="p-8 text-body">
        We couldn’t reach the server. Check your connection and reload.
      </div>
    );
  if (!me)
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/** Page-level guard. The API still enforces; this only avoids showing a page that would fail. */
export function RequirePermission({
  perm,
  anyOf,
  children,
}: {
  perm?: string;
  anyOf?: string | string[];
  children: React.ReactNode;
}) {
  const { data: me } = useMe();
  // `anyOf` also accepts a department-scoped grant: for pages that list data the service filters by department.
  const ok = anyOf
    ? [anyOf].flat().some((k) => canAnywhere(me ?? undefined, k))
    : can(me ?? undefined, perm ?? '');
  return ok ? <>{children}</> : <NoPermission />;
}

/** Hides what the user cannot do: <Can perm="user.manage"><Button/></Can> */
export function Can({
  perm,
  scope,
  children,
  fallback = null,
}: {
  perm: string;
  scope?: { departmentId?: number };
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  const { data: me } = useMe();
  return can(me ?? undefined, perm, scope) ? <>{children}</> : <>{fallback}</>;
}
