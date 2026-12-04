import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { userCreateSchema } from '@saf/schemas';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { PageHeader } from '@/components/saf/PageHeader';
import { Field } from '@/components/saf/Field';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { DataTable } from '@/components/data-table/DataTable';
import { RequirePermission } from '@/app/guards';
import { cn } from '@/lib/cn';
import { formatDateTime, initials } from '@/lib/format';
import { ApiError } from '@/lib/api';
import { post, useAction, useDepartments, useRoles, useUsers } from './hooks';

const inviteSchema = userCreateSchema.extend({ phone: z.string().trim().optional() });
type InviteForm = z.input<typeof inviteSchema>;

function InviteDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const roles = useRoles();
  const departments = useDepartments();
  const [picked, setPicked] = useState<number[]>([]);
  const [departmentId, setDepartmentId] = useState<number>();
  const form = useForm<InviteForm>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { name: '', email: '', phone: '' },
  });
  const invite = useAction(
    async (v: InviteForm) => {
      const user = await post<{ id: string }>('/users', { ...v, phone: v.phone || undefined });
      for (const roleId of picked) {
        const role = roles.data?.roles.find((r) => r.id === roleId);
        await post(`/users/${user.id}/roles`, {
          roleId,
          departmentId: role?.scope === 'DEPARTMENT' ? (departmentId ?? null) : null,
        });
      }
    },
    { success: 'Invite sent.', invalidate: [['users']] },
  );
  const needsDepartment = picked.some(
    (id) => roles.data?.roles.find((r) => r.id === id)?.scope === 'DEPARTMENT',
  );

  const submit = form.handleSubmit(async (v) => {
    if (needsDepartment && !departmentId)
      return toast.error('Choose a department for the department roles');
    try {
      await invite.mutateAsync(v);
      form.reset();
      setPicked([]);
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VALIDATION_FAILED')
        for (const [path, message] of Object.entries(e.fieldErrors()))
          form.setError(path as 'email', { message });
      else if (e instanceof ApiError && e.code === 'CONFLICT')
        form.setError('email', { message: e.message });
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Invite user</DialogTitle>
        <DialogDescription>They get an email with a link to set their password.</DialogDescription>
        <form onSubmit={submit} className="mt-4 flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Full name" error={form.formState.errors.name?.message}>
              <Input {...form.register('name')} />
            </Field>
            <Field label="Phone" error={form.formState.errors.phone?.message}>
              <Input placeholder="+8801712345678" {...form.register('phone')} />
            </Field>
          </div>
          <Field label="Email" error={form.formState.errors.email?.message}>
            <Input type="email" {...form.register('email')} />
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-small font-medium">Roles</legend>
            <div className="flex flex-wrap gap-2">
              {roles.data?.roles.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={picked.includes(r.id)}
                  onClick={() =>
                    setPicked((p) =>
                      p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p, r.id],
                    )
                  }
                  className={cn(
                    'h-8 rounded-full border px-3 text-small',
                    picked.includes(r.id)
                      ? 'border-primary bg-accent text-accent-foreground'
                      : 'border-input bg-background hover:bg-muted',
                  )}
                >
                  {r.name}
                </button>
              ))}
            </div>
          </fieldset>
          {needsDepartment && (
            <Field label="Department scope">
              <Select
                value={departmentId ?? ''}
                onChange={(e) =>
                  setDepartmentId(e.target.value ? Number(e.target.value) : undefined)
                }
              >
                <option value="">Choose…</option>
                {departments.data?.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={invite.isPending}>
              Send invite
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UsersPageContent() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [inviting, setInviting] = useState(false);
  const users = useUsers({ q: q || undefined, status: status || undefined, page });
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Admin' }, { label: 'Users' }]}
        title="Users"
        subtitle={
          users.data
            ? `${users.data.meta.total} people. Roles decide what each person sees.`
            : undefined
        }
        showTimezone
        actions={<Button onClick={() => setInviting(true)}>Invite user</Button>}
      />
      <div className="mb-3 flex gap-3">
        <Input
          aria-label="Search"
          placeholder="Search by name or email"
          className="max-w-xs"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <Select
          aria-label="Status"
          className="w-44"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="INVITED">Invited</option>
          <option value="DISABLED">Disabled</option>
        </Select>
      </div>
      <DataTable
        rows={users.data?.data}
        rowKey={(u) => u.id}
        loading={users.isLoading}
        error={users.isError}
        onRetry={() => users.refetch()}
        meta={users.data?.meta}
        onPage={setPage}
        onRowClick={(u) => navigate(`/app/admin/users/${u.id}`)}
        empty={{ title: 'No users match', text: 'Try another search or invite someone.' }}
        columns={[
          {
            header: 'Name',
            cell: (u) => (
              <span className="flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-full bg-accent text-caption font-semibold text-accent-foreground">
                  {initials(u.name)}
                </span>
                <span className="leading-tight">
                  <span className="block font-medium">{u.name}</span>
                  <span className="block text-small text-muted-foreground">{u.email}</span>
                </span>
              </span>
            ),
          },
          {
            header: 'Roles',
            cell: (u) => (
              <span className="text-small text-foreground-3">
                {u.roles.map((r) => r.roleKey.replace(/_/g, ' ').toLowerCase()).join(', ') || '—'}
              </span>
            ),
          },
          { header: 'Status', cell: (u) => <StatusBadge kind="user" code={u.status} /> },
          {
            header: 'Last login',
            cell: (u) => (u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never'),
          },
        ]}
      />
      <InviteDialog open={inviting} onOpenChange={setInviting} />
    </>
  );
}

/** The guard wraps the page so no data request is sent without permission. */
export const UsersPage = () => (
  <RequirePermission perm="user.manage">
    <UsersPageContent />
  </RequirePermission>
);
