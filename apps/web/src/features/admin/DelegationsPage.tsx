import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input, Select, Textarea } from '@/components/ui/input';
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
import { Banner } from '@/components/saf/Banner';
import { DataTable } from '@/components/data-table/DataTable';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { cn } from '@/lib/cn';
import { get } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { qk } from '@/lib/queryKeys';
import { useMe } from '@/features/auth/useMe';
import { post, useAction, type DelegationRow } from './hooks';

/** Approvals the CEO can hand to someone else for a period (Q44). Only ones the CEO holds are offered. */
const DELEGABLE = [
  ['payroll.approve', 'Approve payroll'],
  ['bank_sheet.release', 'Release the bank sheet'],
  ['payroll.line.edit', 'Edit payroll lines'],
  ['payroll.ceo_adjust', 'Add Others additions and deductions'],
  ['selection.decide', 'Take CEO hiring decisions'],
  ['offer.create', 'Fill in offers'],
] as const;

const stateOf = (d: DelegationRow, now = new Date()) =>
  d.revokedAt
    ? 'REVOKED'
    : now < new Date(d.startsAt)
      ? 'UPCOMING'
      : now < new Date(d.endsAt)
        ? 'ACTIVE'
        : 'ENDED';

/** `datetime-local` has no zone; SAF always means Dhaka time. */
const dhakaInstant = (local: string) => new Date(`${local}:00+06:00`).toISOString();

function NewDelegation({
  open,
  onOpenChange,
  mine,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  mine: string[];
}) {
  const people = useQuery({
    queryKey: ['directory'],
    queryFn: () => get<{ id: string; name: string; email: string }[]>('/directory/users'),
    enabled: open,
  });
  const [delegateId, setDelegateId] = useState('');
  const [keys, setKeys] = useState<string[]>([]);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [reason, setReason] = useState('');
  const create = useAction(
    () =>
      post('/delegations', {
        delegateId,
        permissionKeys: keys,
        startsAt: dhakaInstant(startsAt),
        endsAt: dhakaInstant(endsAt),
        reason,
      }),
    { success: 'Delegation saved. They have been told.', invalidate: [qk.delegations, qk.me] },
  );
  const valid =
    delegateId &&
    keys.length > 0 &&
    startsAt &&
    endsAt &&
    endsAt > startsAt &&
    reason.trim().length >= 3;
  const options = DELEGABLE.filter(([k]) => mine.includes(k));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px]">
        <DialogTitle>New delegation</DialogTitle>
        <DialogDescription>
          Choose who acts for you, what they may do and for how long. Everything they do is recorded
          as done on your behalf.
        </DialogDescription>
        <form
          className="mt-4 flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            await create.mutateAsync(undefined);
            onOpenChange(false);
          }}
        >
          <Field label="Delegate">
            <Select value={delegateId} onChange={(e) => setDelegateId(e.target.value)}>
              <option value="">Choose a person…</option>
              {people.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.email})
                </option>
              ))}
            </Select>
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-small font-medium">What they may do</legend>
            <div className="flex flex-col gap-1.5">
              {options.map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 text-body">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={keys.includes(k)}
                    onChange={(e) =>
                      setKeys((c) => (e.target.checked ? [...c, k] : c.filter((x) => x !== k)))
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From (Dhaka time)">
              <Input
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
              />
            </Field>
            <Field
              label="Until (Dhaka time)"
              error={
                endsAt && startsAt && endsAt <= startsAt ? 'Must be after the start' : undefined
              }
            >
              <Input
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Reason">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || create.isPending}>
              Save delegation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DelegationsPage() {
  const { data: me } = useMe();
  const list = useQuery({
    queryKey: qk.delegations,
    queryFn: () => get<DelegationRow[]>('/delegations'),
  });
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<DelegationRow | null>(null);
  const revoke = useAction((id: string) => post(`/delegations/${id}/revoke`), {
    success: 'Delegation revoked.',
    invalidate: [qk.delegations, qk.me],
  });
  const canDelegate = DELEGABLE.some(([k]) => me?.permissions.includes(k));
  const label = (k: string) => DELEGABLE.find(([key]) => key === k)?.[1] ?? k;
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Account' }, { label: 'Delegations' }]}
        title="Delegations"
        subtitle="Let someone approve for you while you are away."
        showTimezone
        actions={
          canDelegate ? (
            <Button onClick={() => setCreating(true)}>New delegation</Button>
          ) : undefined
        }
      />
      {!canDelegate && (
        <Banner kind="teal" className="mb-4">
          You can see delegations you received here. Only people who hold approvals can delegate
          them.
        </Banner>
      )}
      <DataTable
        rows={list.data}
        rowKey={(d) => d.id}
        loading={list.isLoading}
        error={list.isError}
        onRetry={() => list.refetch()}
        empty={{ title: 'No delegations', text: 'Delegations you give or receive appear here.' }}
        columns={[
          {
            header: 'Direction',
            cell: (d) => (d.delegatorId === me?.user.id ? 'Given by you' : 'Given to you'),
          },
          {
            header: 'Permissions',
            cell: (d) => (
              <span className="text-small">{d.permissionKeys.map(label).join(', ')}</span>
            ),
          },
          {
            header: 'Period',
            cell: (d) => (
              <span className="text-small">
                {formatDateTime(d.startsAt)} → {formatDateTime(d.endsAt)}
              </span>
            ),
          },
          { header: 'Status', cell: (d) => <StatusBadge kind="delegation" code={stateOf(d)} /> },
          {
            header: '',
            className: 'text-right',
            cell: (d) =>
              d.delegatorId === me?.user.id && ['ACTIVE', 'UPCOMING'].includes(stateOf(d)) ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className={cn('text-destructive-text')}
                  onClick={() => setRevoking(d)}
                >
                  Revoke
                </Button>
              ) : null,
          },
        ]}
      />
      <NewDelegation open={creating} onOpenChange={setCreating} mine={me?.permissions ?? []} />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        danger
        title="Revoke this delegation?"
        description="They lose these permissions straight away."
        confirmLabel="Revoke"
        onConfirm={() => revoke.mutateAsync(revoking!.id)}
      />
    </>
  );
}
