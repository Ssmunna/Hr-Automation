import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { locationCreateSchema } from '@saf/schemas';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/saf/PageHeader';
import { Field } from '@/components/saf/Field';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { DataTable } from '@/components/data-table/DataTable';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { RequirePermission } from '@/app/guards';
import { qk } from '@/lib/queryKeys';
import { del, patch, post, useAction, useLocations, type Location } from './hooks';

type Form = z.input<typeof locationCreateSchema>;

function LocationDialog({ loc, onClose }: { loc: Location | 'new' | null; onClose: () => void }) {
  const editing = loc && loc !== 'new' ? loc : null;
  const form = useForm<Form>({
    resolver: zodResolver(locationCreateSchema),
    values: {
      name: editing?.name ?? '',
      address: editing?.address ?? '',
      mapUrl: editing?.mapUrl ?? undefined,
      isDefault: editing?.isDefault ?? false,
    },
  });
  const save = useAction(
    (v: Form) => {
      const body = { ...v, mapUrl: v.mapUrl || null };
      return editing
        ? patch(`/office-locations/${editing.id}`, body)
        : post('/office-locations', body);
    },
    { success: 'Location saved.', invalidate: [qk.locations] },
  );
  const submit = form.handleSubmit(async (v) => {
    await save.mutateAsync(v);
    onClose();
  });
  return (
    <Dialog open={loc !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle>{editing ? 'Edit location' : 'Add location'}</DialogTitle>
        <form onSubmit={submit} className="mt-4 flex flex-col gap-4" noValidate>
          <Field label="Name" error={form.formState.errors.name?.message}>
            <Input {...form.register('name')} />
          </Field>
          <Field label="Address" error={form.formState.errors.address?.message}>
            <Textarea {...form.register('address')} />
          </Field>
          <Field
            label="Map link"
            hint="Shown to candidates in their interview email"
            error={form.formState.errors.mapUrl?.message}
          >
            <Input placeholder="https://maps.app.goo.gl/…" {...form.register('mapUrl')} />
          </Field>
          <label className="flex items-center gap-2 text-body">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              {...form.register('isDefault')}
            />{' '}
            Use as the default location
          </label>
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

function LocationsPageContent() {
  const list = useLocations();
  const [editing, setEditing] = useState<Location | 'new' | null>(null);
  const [removing, setRemoving] = useState<Location | null>(null);
  const remove = useAction((id: number) => del(`/office-locations/${id}`), {
    success: 'Location removed.',
    invalidate: [qk.locations],
  });
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Admin' }, { label: 'Office locations' }]}
        title="Office locations"
        subtitle="Addresses and map links used in interview invitations."
        actions={<Button onClick={() => setEditing('new')}>Add location</Button>}
      />
      <DataTable
        rows={list.data}
        rowKey={(l) => String(l.id)}
        loading={list.isLoading}
        error={list.isError}
        onRetry={() => list.refetch()}
        empty={{
          title: 'No locations yet',
          action: <Button onClick={() => setEditing('new')}>Add location</Button>,
        }}
        columns={[
          {
            header: 'Name',
            cell: (l) => (
              <span className="flex items-center gap-2 font-medium">
                {l.name}
                {l.isDefault && <StatusBadge label="Default" tone="blue" />}
              </span>
            ),
          },
          {
            header: 'Address',
            cell: (l) => <span className="text-foreground-3">{l.address}</span>,
          },
          {
            header: '',
            className: 'text-right',
            cell: (l) => (
              <span className="flex justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(l)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive-text"
                  onClick={() => setRemoving(l)}
                >
                  Remove
                </Button>
              </span>
            ),
          },
        ]}
      />
      <LocationDialog loc={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        danger
        title={`Remove ${removing?.name}?`}
        confirmLabel="Remove"
        onConfirm={() => remove.mutateAsync(removing!.id)}
      />
    </>
  );
}

/** The guard wraps the page so no data request is sent without permission. */
export const LocationsPage = () => (
  <RequirePermission perm="department.manage">
    <LocationsPageContent />
  </RequirePermission>
);
