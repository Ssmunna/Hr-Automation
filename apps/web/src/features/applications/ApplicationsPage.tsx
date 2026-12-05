import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Filter, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/dropdown';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { Field } from '@/components/saf/Field';
import { DataTable } from '@/components/data-table/DataTable';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { cn } from '@/lib/cn';
import { api, send } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { canAnywhere, can } from '@/lib/permissions';
import { statusInfo } from '@/lib/status';
import { qk } from '@/lib/queryKeys';
import { useMe } from '@/features/auth/useMe';
import { useAction, post } from '@/features/admin/hooks';
import { RequirePermission } from '@/app/guards';
import {
  useApplications,
  useFilterFields,
  useSavedViews,
  useTree,
  type FilterField,
  type SavedView,
} from './hooks';

const CHIPS = [
  'APPLIED',
  'SHORTLIST_PENDING',
  'ON_HOLD',
  'INTERVIEW_INVITED',
  'INTERVIEW_BOOKED',
  'INTERVIEWED',
  'CEO_CHOICE_PENDING',
  'FINAL_INVITED',
  'FINAL_BOOKED',
  'CEO_DECISION_PENDING',
  'SELECTED',
  'REJECTED',
  'WITHDRAWN',
];
const FILTER_KEYS = ['circularId', 'status', 'q', 'source', 'sorterId', 'sort'];
const isFilterKey = (k: string) => FILTER_KEYS.includes(k) || k.startsWith('a.');

/** Human text for an active "More filters" pill: "Can you join within 30 days? = Yes". */
function pillText(key: string, value: string, fields: FilterField[] | undefined) {
  const m = /^a\.([a-z0-9_]+)(?:\.(gte|lte))?$/.exec(key);
  const f = fields?.find((x) => x.key === m?.[1]);
  const label = (f?.label ?? m?.[1] ?? key).replace(/\?$/, '');
  const shown =
    f?.options?.find((o) => o.value === value)?.label ??
    (value === 'true'
      ? 'Yes'
      : value === 'false'
        ? 'No'
        : value === 'yes'
          ? 'Yes'
          : value === 'no'
            ? 'No'
            : value);
  return m?.[2] ? `${label} ${m[2] === 'gte' ? '≥' : '≤'} ${shown}` : `${label} = ${shown}`;
}

function MoreFilters({
  fields,
  params,
  onApply,
}: {
  fields: FilterField[];
  params: URLSearchParams;
  onApply: (next: Record<string, string>) => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open)
      setDraft(Object.fromEntries([...params.entries()].filter(([k]) => k.startsWith('a.'))));
  }, [open, params]);
  const set = (k: string, v: string) => setDraft((d) => ({ ...d, [k]: v }));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <Filter className="size-4" aria-hidden />
          More filters
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[420px] p-4" align="start">
        {fields.length === 0 ? (
          <p className="text-body text-muted-foreground">
            This form has no questions that can be used as filters.
          </p>
        ) : (
          <div className="flex max-h-96 flex-col gap-3 overflow-y-auto">
            {fields.map((f) => (
              <Field key={f.key} label={f.label.replace(/\?$/, '')}>
                {f.range ? (
                  <div className="flex items-center gap-2">
                    <Input
                      aria-label={`${f.label} from`}
                      type={f.type === 'DATE' ? 'date' : 'number'}
                      placeholder="From"
                      value={draft[`a.${f.key}.gte`] ?? ''}
                      onChange={(e) => set(`a.${f.key}.gte`, e.target.value)}
                    />
                    <Input
                      aria-label={`${f.label} to`}
                      type={f.type === 'DATE' ? 'date' : 'number'}
                      placeholder="To"
                      value={draft[`a.${f.key}.lte`] ?? ''}
                      onChange={(e) => set(`a.${f.key}.lte`, e.target.value)}
                    />
                  </div>
                ) : (
                  <Select
                    value={draft[`a.${f.key}`] ?? ''}
                    onChange={(e) => set(`a.${f.key}`, e.target.value)}
                  >
                    <option value="">Any</option>
                    {f.type === 'CHECKBOX' ? (
                      <>
                        <option value="true">Yes</option>
                        <option value="false">No</option>
                      </>
                    ) : (
                      f.options?.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))
                    )}
                  </Select>
                )}
              </Field>
            ))}
          </div>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => {
              onApply({});
              setOpen(false);
            }}
          >
            Clear
          </Button>
          <Button
            onClick={() => {
              onApply(draft);
              setOpen(false);
            }}
          >
            Apply filters
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function SaveViewDialog({
  open,
  onOpenChange,
  params,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  params: URLSearchParams;
}) {
  const [name, setName] = useState('');
  const [isDefault, setDefault] = useState(false);
  const save = useAction(
    () =>
      post('/saved-views', {
        pageKey: 'applications',
        name: name.trim(),
        isDefault,
        filters: Object.fromEntries([...params.entries()].filter(([k]) => isFilterKey(k))),
      }),
    { success: 'View saved.', invalidate: [qk.applications.savedViews] },
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Save this view</DialogTitle>
        <div className="mt-4 flex flex-col gap-4">
          <Field label="Name">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My sorting queue"
            />
          </Field>
          <label className="flex items-center gap-2 text-body">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={isDefault}
              onChange={(e) => setDefault(e.target.checked)}
            />
            Open this view by default
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!name.trim() || save.isPending}
            onClick={async () => {
              await save.mutateAsync(undefined);
              setName('');
              onOpenChange(false);
            }}
          >
            Save view
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ApplicationsContent() {
  const navigate = useNavigate();
  const { data: me } = useMe();
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [holding, setHolding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState(params.get('q') ?? '');
  const circularId = params.get('circularId');
  const statuses = params.get('status')?.split(',').filter(Boolean) ?? [];

  const query = useMemo(() => {
    const p = new URLSearchParams(params);
    if (!p.get('pageSize')) p.set('pageSize', '10');
    return p;
  }, [params]);
  const list = useApplications(query);
  const tree = useTree();
  const fields = useFilterFields(circularId);
  const views = useSavedViews();
  const counts = list.data?.counts ?? {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  const patch = (changes: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    if (resetPage) next.delete('page');
    setParams(next, { replace: true });
    setSelected(new Set());
  };

  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('q') ?? '') !== q.trim() && (q.trim().length === 0 || q.trim().length >= 2))
        patch({ q: q.trim() || null });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const hold = useAction(
    async (reason: string) => {
      const res = await send<{ updated: string[]; skipped: { id: string; reason: string }[] }>(
        'POST',
        '/applications/hold',
        { ids: [...selected], reason },
      );
      toast[res.skipped.length ? 'warning' : 'success'](
        `${res.updated.length} moved to on hold${res.skipped.length ? `, ${res.skipped.length} skipped: ${res.skipped[0]!.reason}` : ''}.`,
      );
      setSelected(new Set());
    },
    { invalidate: [['applications']] },
  );
  const exportCsv = useAction(
    async () => {
      const body: Record<string, unknown> = {};
      for (const [k, v] of params.entries()) if (isFilterKey(k)) body[k] = v;
      await api('/applications/export', { method: 'POST', body });
    },
    { success: 'Export started. It will arrive in your inbox in a moment.' },
  );

  const rows = list.data?.data ?? [];
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const circularTitle = tree.data?.departments
    .flatMap((d) => d.circulars)
    .find((c) => c.id === circularId)?.title;
  const activePills = [...params.entries()].filter(([k]) => k.startsWith('a.'));
  const applyView = (v: SavedView) =>
    setParams(new URLSearchParams(v.filters as Record<string, string>), { replace: true });
  const canExport = can(me ?? undefined, 'application.view');
  const seesEverything = canExport;
  // The sorting page is per circular: the one chosen on the left, or the only one this person can see.
  const canSort = canAnywhere(me ?? undefined, 'application.sort');
  const treeCirculars = tree.data?.departments.flatMap((d) => d.circulars) ?? [];
  const sortTarget = circularId ?? (treeCirculars.length === 1 ? treeCirculars[0].id : null);
  const noFilters = ![...params.keys()].some((k) => !['page', 'pageSize', 'sort'].includes(k));
  const canHold = canAnywhere(me ?? undefined, 'application.hold');

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Hiring' }, { label: 'Applications' }]}
        title="Applications"
        subtitle={`${circularTitle ? `${circularTitle} · ` : ''}${list.data?.meta.total ?? 0} application${list.data?.meta.total === 1 ? '' : 's'}`}
        showTimezone
        actions={
          canSort &&
          (sortTarget ? (
            <Button asChild>
              <Link to={`/app/circulars/${sortTarget}/sort`}>Sort CVs</Link>
            </Button>
          ) : (
            <Button disabled title="Choose a circular on the left first">
              Sort CVs
            </Button>
          ))
        }
      />
      <div className="grid grid-cols-[260px_1fr] items-start gap-5">
        <nav
          aria-label="Circulars"
          className="rounded-lg border border-border bg-card p-2 text-body"
        >
          <button
            type="button"
            aria-current={!circularId}
            onClick={() => patch({ circularId: null })}
            className={cn(
              'flex w-full items-center justify-between rounded-md px-3 py-2 text-left font-medium',
              !circularId && 'bg-accent text-accent-foreground',
            )}
          >
            All circulars{' '}
            <span className="text-small text-muted-foreground">{tree.data?.total ?? 0}</span>
          </button>
          {tree.data?.departments.map((d) => (
            <div key={d.id}>
              <p className="flex items-center justify-between px-3 py-2 font-medium">
                {d.name}
                <span className="text-small text-muted-foreground">{d.count}</span>
              </p>
              {d.circulars.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-current={c.id === circularId}
                  onClick={() => patch({ circularId: c.id })}
                  className={cn(
                    'flex w-full items-center justify-between rounded-md py-2 pl-6 pr-3 text-left text-foreground-2 hover:bg-muted',
                    c.id === circularId && 'bg-accent font-medium text-accent-foreground',
                  )}
                >
                  <span className="truncate">{c.title}</span>
                  <span className="ml-2 text-small text-muted-foreground">{c.count}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Status">
            <button
              type="button"
              aria-pressed={statuses.length === 0}
              onClick={() => patch({ status: null })}
              className={cn(
                'h-8 rounded-full border px-3 text-small',
                statuses.length === 0
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-input bg-background hover:bg-muted',
              )}
            >
              All <span className="ml-1 opacity-80">{total}</span>
            </button>
            {CHIPS.filter((s) => counts[s]).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={statuses.includes(s)}
                onClick={() => patch({ status: statuses.includes(s) ? null : s })}
                className={cn(
                  'h-8 rounded-full border px-3 text-small',
                  statuses.includes(s)
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-input bg-background hover:bg-muted',
                )}
              >
                {statusInfo('application', s).label}{' '}
                <span className="ml-1 opacity-80">{counts[s]}</span>
              </button>
            ))}
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Input
              aria-label="Search"
              placeholder="Search name, email or phone"
              className="w-72"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {circularId && fields.data ? (
              <MoreFilters
                fields={fields.data}
                params={params}
                onApply={(next) => {
                  const p = new URLSearchParams(params);
                  for (const k of [...p.keys()]) if (k.startsWith('a.')) p.delete(k);
                  for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
                  p.delete('page');
                  setParams(p, { replace: true });
                }}
              />
            ) : (
              <Button
                variant="outline"
                disabled
                title="Choose a circular to filter by its form answers"
              >
                <Filter className="size-4" aria-hidden />
                More filters
              </Button>
            )}
            {activePills.map(([k, v]) => (
              <span
                key={k}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3 text-small text-accent-foreground"
              >
                {pillText(k, v, fields.data)}
                <button
                  type="button"
                  aria-label={`Remove filter ${pillText(k, v, fields.data)}`}
                  onClick={() => patch({ [k]: null })}
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
            <div className="ml-auto flex items-center gap-2">
              <Select
                aria-label="Saved view"
                className="w-56"
                value=""
                onChange={(e) => {
                  const v = views.data?.find((x) => x.id === e.target.value);
                  if (v) applyView(v);
                }}
              >
                <option value="">Saved views{views.data?.length ? '' : ' (none yet)'}</option>
                {views.data?.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                    {v.isDefault ? ' ★' : ''}
                  </option>
                ))}
              </Select>
              <Button variant="outline" onClick={() => setSaving(true)}>
                Save view
              </Button>
            </div>
          </div>

          {selected.size > 0 && (
            <div
              className="mb-3 flex items-center justify-between rounded-lg bg-accent px-4 py-2.5"
              role="region"
              aria-label="Bulk actions"
            >
              <span className="font-medium text-accent-foreground">{selected.size} selected</span>
              <span className="flex gap-2">
                {canHold && (
                  <Button variant="outline" onClick={() => setHolding(true)}>
                    Move to on hold
                  </Button>
                )}
                {canExport && (
                  <Button
                    variant="outline"
                    onClick={() => exportCsv.mutate(undefined)}
                    disabled={exportCsv.isPending}
                  >
                    Export CSV
                  </Button>
                )}
              </span>
            </div>
          )}

          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            loading={list.isLoading}
            error={list.isError}
            onRetry={() => list.refetch()}
            meta={list.data?.meta}
            onPage={(page) => patch({ page: String(page) }, false)}
            onRowClick={(r) => navigate(`/app/applications/${r.id}`)}
            empty={
              noFilters && !seesEverything
                ? {
                    // A CV sorter sees only the circulars they are assigned to: say so instead of showing nothing.
                    title: 'No applications to show yet',
                    text: 'You see applications for the circulars you are assigned to. If you expected some, ask HR to add you as a CV sorter in the circular’s Assignments tab.',
                  }
                : {
                    title: 'No applications match',
                    text: 'Try clearing a filter or choosing another circular.',
                  }
            }
            columns={[
              {
                header: '',
                className: 'w-10',
                cell: (r) => (
                  <input
                    type="checkbox"
                    aria-label={`Select ${r.candidate.name}`}
                    className="size-4 accent-primary"
                    checked={selected.has(r.id)}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      setSelected((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(r.id);
                        else n.delete(r.id);
                        return n;
                      })
                    }
                  />
                ),
              },
              {
                header: 'Candidate',
                cell: (r) => (
                  <span className="leading-tight">
                    <span className="block font-medium">{r.candidate.name}</span>
                    <span className="block text-small text-muted-foreground">
                      {r.candidate.email}
                      {r.candidate.phone ? ` · ${r.candidate.phone}` : ''}
                    </span>
                  </span>
                ),
              },
              { header: 'Source', cell: (r) => (r.source === 'EMAIL' ? 'Email' : 'Web form') },
              { header: 'Applied', cell: (r) => formatDate(r.appliedAt) },
              {
                header: 'Expected salary',
                className: 'text-right',
                cell: (r) =>
                  r.expectedSalary
                    ? `BDT ${Number(r.expectedSalary).toLocaleString('en-IN')}`
                    : '—',
              },
              {
                header: 'Status',
                cell: (r) => (
                  <StatusBadge
                    kind="application"
                    code={r.status}
                    subline={r.subline ?? undefined}
                  />
                ),
              },
            ]}
          />
          {rows.length > 0 && (
            <div className="mt-2 flex items-center gap-4 text-small text-muted-foreground">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={allOnPage}
                  onChange={(e) =>
                    setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())
                  }
                />
                Select all on this page
              </label>
              <label className="ml-auto flex items-center gap-2">
                Rows{' '}
                <Select
                  aria-label="Rows per page"
                  className="h-8 w-20"
                  value={params.get('pageSize') ?? '10'}
                  onChange={(e) => patch({ pageSize: e.target.value })}
                >
                  {[10, 25, 50].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </Select>
              </label>
            </div>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={holding}
        onOpenChange={setHolding}
        requireReason
        title={`Move ${selected.size} to on hold?`}
        description="They stay out of the sorting queue until someone releases the hold."
        confirmLabel="Move to on hold"
        onConfirm={(reason) => hold.mutateAsync(reason)}
      />
      <SaveViewDialog open={saving} onOpenChange={setSaving} params={params} />
    </>
  );
}

export const ApplicationsPage = () => (
  <RequirePermission anyOf={['application.view', 'application.sort']}>
    <ApplicationsContent />
  </RequirePermission>
);
