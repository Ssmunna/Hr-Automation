import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/saf/PageHeader';
import { Panel } from '@/components/saf/Panel';
import { Banner } from '@/components/saf/Banner';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { RequirePermission } from '@/app/guards';
import { cn } from '@/lib/cn';
import { qk } from '@/lib/queryKeys';
import { put, useAction, useRoles, type PermissionRow, type RoleRow } from './hooks';

const MODULE_LABEL: Record<string, string> = {
  admin: 'Administration',
  forms: 'Forms & templates',
  circular: 'Circulars',
  application: 'Applications',
  interview: 'Interviews',
  selection: 'Selection & offers',
  onboarding: 'Onboarding',
  payroll: 'Payroll',
  disbursement: 'Disbursement',
  self: 'Self service',
};

function RolesPageContent() {
  const data = useRoles();
  const [roleId, setRoleId] = useState<number>();
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const role: RoleRow | undefined = data.data?.roles.find(
    (r) => r.id === (roleId ?? data.data?.roles[0]?.id),
  );
  // Reset the checkboxes when another role is chosen or the saved permissions change.
  const savedKey = role ? `${role.id}:${role.permissionKeys.join(',')}` : '';
  useEffect(() => {
    setDraft(new Set(savedKey.split(':')[1]?.split(',').filter(Boolean) ?? []));
  }, [savedKey]);
  const save = useAction(
    () => put(`/roles/${role!.id}/permissions`, { permissionKeys: [...draft] }),
    { success: 'Permissions saved. They apply on the next request.', invalidate: [qk.roles] },
  );
  const grouped = useMemo(() => {
    const m = new Map<string, PermissionRow[]>();
    for (const p of data.data?.permissions ?? []) m.set(p.module, [...(m.get(p.module) ?? []), p]);
    return [...m.entries()];
  }, [data.data]);
  const dirty = role
    ? draft.size !== role.permissionKeys.length || role.permissionKeys.some((k) => !draft.has(k))
    : false;

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Admin' }, { label: 'Roles & permissions' }]}
        title="Roles & permissions"
        subtitle="Permissions belong to roles. People get roles, never single permissions."
        actions={
          <Button disabled={!dirty || save.isPending} onClick={() => save.mutate(undefined)}>
            Save changes
          </Button>
        }
      />
      {data.isLoading && <LoadingState />}
      {data.isError && <ErrorState what="roles" onRetry={() => data.refetch()} />}
      {data.data && role && (
        <div className="grid grid-cols-[240px_1fr] gap-4">
          <nav aria-label="Roles" className="flex flex-col gap-1">
            {data.data.roles.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-current={r.id === role.id}
                onClick={() => setRoleId(r.id)}
                className={cn(
                  'rounded-md px-3 py-2 text-left text-body',
                  r.id === role.id
                    ? 'bg-accent font-medium text-accent-foreground'
                    : 'hover:bg-muted',
                )}
              >
                {r.name}
                <span className="block text-caption font-normal text-muted-foreground">
                  {r.scope === 'DEPARTMENT' ? 'Per department' : 'All departments'}
                </span>
              </button>
            ))}
          </nav>
          <div className="flex flex-col gap-4">
            {role.description && <Banner kind="teal">{role.description}</Banner>}
            {role.key === 'ADMIN' && (
              <Banner kind="amber" title="Admin never gets salary or approvals">
                Admin keeps user and role management so a bad edit can always be repaired.
              </Banner>
            )}
            {grouped.map(([module, perms]) => (
              <Panel key={module} title={MODULE_LABEL[module] ?? module}>
                <ul className="grid grid-cols-2 gap-x-6 gap-y-2">
                  {perms.map((p) => (
                    <li key={p.key}>
                      <label className="flex cursor-pointer items-center gap-2 text-body">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={draft.has(p.key)}
                          onChange={(e) =>
                            setDraft((d) => {
                              const n = new Set(d);
                              if (e.target.checked) n.add(p.key);
                              else n.delete(p.key);
                              return n;
                            })
                          }
                        />
                        <code className="text-small">{p.key}</code>
                      </label>
                    </li>
                  ))}
                </ul>
              </Panel>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** The guard wraps the page so no data request is sent without permission. */
export const RolesPage = () => (
  <RequirePermission perm="role.manage">
    <RolesPageContent />
  </RequirePermission>
);
