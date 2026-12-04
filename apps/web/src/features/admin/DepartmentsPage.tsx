import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { departmentCreateSchema } from '@saf/schemas';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/saf/PageHeader';
import { Field } from '@/components/saf/Field';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { DataTable } from '@/components/data-table/DataTable';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { RequirePermission } from '@/app/guards';
import { ApiError } from '@/lib/api';
import { qk } from '@/lib/queryKeys';
import { del, patch, post, useAction, useDepartments, type Department } from './hooks';

type Form = z.input<typeof departmentCreateSchema>;

function DepartmentDialog({
  dept,
  onClose,
}: {
  dept: Department | 'new' | null;
  onClose: () => void;
}) {
  const editing = dept && dept !== 'new' ? dept : null;
  const form = useForm<Form>({
    resolver: zodResolver(departmentCreateSchema),
    values: { code: editing?.code ?? '', name: editing?.name ?? '' },
  });
  const save = useAction(
    (v: Form) => (editing ? patch(`/departments/${editing.id}`, v) : post('/departments', v)),
    {
      success: editing ? 'Department updated.' : 'Department added.',
      invalidate: [qk.departments],
    },
  );
  const submit = form.handleSubmit(async (v) => {
    try {
      await save.mutateAsync(v);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CONFLICT')
        form.setError('code', { message: e.message });
    }
  });
  return (
    <Dialog open={dept !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle>{editing ? 'Edit department' : 'Add department'}</DialogTitle>
        <form onSubmit={submit} className="mt-4 flex flex-col gap-4" noValidate>
          <Field label="Name" error={form.formState.errors.name?.message}>
            <Input {...form.register('name')} />
          </Field>
          <Field
            label="Code"
            hint="Short and permanent, e.g. ENG"
            error={form.formState.errors.code?.message}
          >
            <Input {...form.register('code')} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DepartmentsPageContent() {
  const list = useDepartments();
  const [editing, setEditing] = useState<Department | 'new' | null>(null);
  const [removing, setRemoving] = useState<Department | null>(null);
  const remove = useAction((id: number) => del(`/departments/${id}`), {
    success: 'Department removed.',
    invalidate: [qk.departments],
  });
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Admin' }, { label: 'Departments' }]}
        title="Departments"
        subtitle="Roles, circulars and employees belong to a department."
        actions={<Button onClick={() => setEditing('new')}>Add department</Button>}
      />
      <DataTable
        rows={list.data}
        rowKey={(d) => String(d.id)}
        loading={list.isLoading}
        error={list.isError}
        onRetry={() => list.refetch()}
        empty={{
          title: 'No departments yet',
          action: <Button onClick={() => setEditing('new')}>Add department</Button>,
        }}
        columns={[
          { header: 'Name', cell: (d) => <span className="font-medium">{d.name}</span> },
          { header: 'Code', cell: (d) => <code className="text-small">{d.code}</code> },
          {
            header: 'Status',
            cell: (d) => (
              <StatusBadge
                label={d.isActive ? 'Active' : 'Inactive'}
                tone={d.isActive ? 'green' : 'grey'}
              />
            ),
          },
          {
            header: '',
            className: 'text-right',
            cell: (d) => (
              <span className="flex justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(d)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive-text"
                  onClick={() => setRemoving(d)}
                >
                  Remove
                </Button>
              </span>
            ),
          },
        ]}
      />
      <DepartmentDialog dept={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        danger
        title={`Remove ${removing?.name}?`}
        description="You cannot remove a department while people hold roles in it."
        confirmLabel="Remove"
        onConfirm={() => remove.mutateAsync(removing!.id)}
      />
    </>
  );
}

/** The guard wraps the page so no data request is sent without permission. */
export const DepartmentsPage = () => (
  <RequirePermission perm="department.manage">
    <DepartmentsPageContent />
  </RequirePermission>
);
