import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { PageHeader } from '@/components/saf/PageHeader';
import { Panel, KeyValueGrid } from '@/components/saf/Panel';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { ErrorState, LoadingState } from '@/components/feedback/States';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { RequirePermission } from '@/app/guards';
import { qk } from '@/lib/queryKeys';
import { formatDateTime } from '@/lib/format';
import { del, post, useAction, useDepartments, useRoles, useUser } from './hooks';

function UserDetailPageContent() {
  const { id = '' } = useParams();
  const user = useUser(id);
  const roles = useRoles();
  const departments = useDepartments();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState<'disable' | 'delete' | null>(null);
  const [roleId, setRoleId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const invalidate = [qk.users.one(id), ['users']];
  const disable = useAction((reason: string) => post(`/users/${id}/disable`, { reason }), {
    success: 'User disabled. Their sessions were closed.',
    invalidate,
  });
  const remove = useAction(() => post(`/users/${id}/delete`, { confirm: 'delete' }), {
    success: 'User deleted.',
    invalidate: [['users']],
  });
  const enable = useAction(() => post(`/users/${id}/enable`), {
    success: 'User enabled.',
    invalidate,
  });
  const resend = useAction(() => post(`/users/${id}/resend-invite`), {
    success: 'A new invite is on its way.',
    invalidate,
  });
  const grant = useAction(
    (v: { roleId: number; departmentId: number | null }) => post(`/users/${id}/roles`, v),
    { success: 'Role added.', invalidate },
  );
  const revoke = useAction((userRoleId: string) => del(`/users/${id}/roles/${userRoleId}`), {
    success: 'Role removed.',
    invalidate,
  });

  if (user.isLoading) return <LoadingState rows={4} />;
  if (user.isError || !user.data)
    return <ErrorState what="this user" onRetry={() => user.refetch()} />;
  const u = user.data;
  const picked = roles.data?.roles.find((r) => r.id === Number(roleId));
  const deptName = (d: number | null) =>
    d == null
      ? 'All departments'
      : (departments.data?.find((x) => x.id === d)?.name ?? `Department ${d}`);

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Admin' }, { label: 'Users', to: '/app/admin/users' }, { label: u.name }]}
        title={u.name}
        subtitle={u.email}
        actions={
          <>
            {u.status === 'INVITED' && (
              <Button variant="outline" onClick={() => resend.mutate(undefined)}>
                Resend invite
              </Button>
            )}
            <Button
              variant="outline"
              className="text-destructive-text"
              onClick={() => setConfirm('delete')}
            >
              Delete
            </Button>
            {u.status === 'DISABLED' ? (
              <Button onClick={() => enable.mutate(undefined)}>Enable</Button>
            ) : (
              <Button
                variant="outline"
                className="text-destructive-text"
                onClick={() => setConfirm('disable')}
              >
                Disable
              </Button>
            )}
          </>
        }
      />
      <div className="flex flex-col gap-4">
        <Panel title="Profile">
          <KeyValueGrid
            items={[
              { label: 'Status', value: <StatusBadge kind="user" code={u.status} /> },
              { label: 'Phone', value: u.phone },
              {
                label: 'Last login',
                value: u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never',
              },
            ]}
          />
        </Panel>
        <Panel title="Roles">
          <ul className="mb-4 divide-y divide-border">
            {u.roles.length === 0 && (
              <li className="py-2 text-body text-muted-foreground">
                No roles yet. Without a role this person can sign in but sees nothing.
              </li>
            )}
            {u.roles.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2">
                <span>
                  <span className="font-medium">
                    {roles.data?.roles.find((x) => x.id === r.roleId)?.name ?? r.roleKey}
                  </span>{' '}
                  <span className="text-small text-muted-foreground">
                    · {deptName(r.departmentId)}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive-text"
                  onClick={() => revoke.mutate(r.id)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <Select
              aria-label="Role"
              className="w-48"
              value={roleId}
              onChange={(e) => setRoleId(e.target.value)}
            >
              <option value="">Add a role…</option>
              {roles.data?.roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
            {picked?.scope === 'DEPARTMENT' && (
              <Select
                aria-label="Department"
                className="w-48"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
              >
                <option value="">Choose department…</option>
                {departments.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            )}
            <Button
              disabled={!picked || (picked.scope === 'DEPARTMENT' && !departmentId)}
              onClick={() => {
                grant.mutate({
                  roleId: Number(roleId),
                  departmentId: picked?.scope === 'DEPARTMENT' ? Number(departmentId) : null,
                });
                setRoleId('');
                setDepartmentId('');
              }}
            >
              Add role
            </Button>
          </div>
        </Panel>
      </div>
      <ConfirmDialog
        open={confirm === 'delete'}
        onOpenChange={(o) => !o && setConfirm(null)}
        danger
        requireText="delete"
        title={`Delete ${u.name}?`}
        description={`${u.email} is removed for good and cannot be brought back. Someone who already has history in SAF (circulars, interviews, approvals) cannot be deleted: disable them instead.`}
        confirmLabel="Delete user"
        onConfirm={async () => {
          await remove.mutateAsync(undefined);
          navigate('/app/admin/users');
        }}
      />
      <ConfirmDialog
        open={confirm === 'disable'}
        onOpenChange={(o) => !o && setConfirm(null)}
        danger
        requireReason
        title={`Disable ${u.name}?`}
        description="They are signed out everywhere and cannot sign in until you enable them again."
        confirmLabel="Disable user"
        onConfirm={(reason) => disable.mutateAsync(reason)}
      />
    </>
  );
}

/** The guard wraps the page so no data request is sent without permission. */
export const UserDetailPage = () => (
  <RequirePermission perm="user.manage">
    <UserDetailPageContent />
  </RequirePermission>
);
