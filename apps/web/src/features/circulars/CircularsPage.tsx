import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/saf/PageHeader';
import { StatusBadge } from '@/components/saf/StatusBadge';
import { DataTable } from '@/components/data-table/DataTable';
import { RequirePermission } from '@/app/guards';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { useMe } from '@/features/auth/useMe';
import { canAnywhere } from '@/lib/permissions';
import { EMPLOYMENT, TABS, WORK_MODE, useCirculars } from './hooks';

function CircularsContent() {
  const navigate = useNavigate();
  const { data: me } = useMe();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const list = useCirculars({ status: status || undefined, q: q || undefined, page });
  const counts = list.data?.counts ?? {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Hiring' }, { label: 'Circulars' }]}
        title="Circulars"
        subtitle="Job circulars from draft to published."
        showTimezone
        actions={
          canAnywhere(me ?? undefined, 'circular.create') ? (
            <Button asChild>
              <Link to="/app/circulars/new">New circular</Link>
            </Button>
          ) : undefined
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Status">
        {TABS.map((t) => {
          const n = t.value ? (counts[t.value] ?? 0) : total;
          const active = status === t.value;
          return (
            <button
              key={t.label}
              type="button"
              aria-pressed={active}
              onClick={() => {
                setStatus(t.value);
                setPage(1);
              }}
              className={cn(
                'h-8 rounded-full border px-3 text-small',
                active
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-input bg-background hover:bg-muted',
              )}
            >
              {t.label}{' '}
              <span className={cn('ml-1', active ? 'opacity-90' : 'text-muted-foreground')}>
                {n}
              </span>
            </button>
          );
        })}
        <Input
          aria-label="Search"
          placeholder="Search by title"
          className="ml-auto max-w-xs"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
      </div>
      <DataTable
        rows={list.data?.data}
        rowKey={(c) => c.id}
        loading={list.isLoading}
        error={list.isError}
        onRetry={() => list.refetch()}
        meta={list.data?.meta}
        onPage={setPage}
        onRowClick={(c) => navigate(`/app/circulars/${c.id}`)}
        empty={{
          title: 'No circulars here',
          text: status ? 'Try another tab.' : 'Create the first circular to start hiring.',
        }}
        columns={[
          {
            header: 'Position',
            cell: (c) => (
              <span className="leading-tight">
                <span className="block font-medium">{c.title}</span>
                <span className="block text-small text-muted-foreground">
                  {c.code}
                  {c.isTechRole ? ' · Tech role' : ''}
                </span>
              </span>
            ),
          },
          { header: 'Department', cell: (c) => c.department.name },
          {
            header: 'Type',
            cell: (c) => (
              <span className="text-small text-foreground-3">
                {WORK_MODE[c.workMode]} · {EMPLOYMENT[c.employmentType]}
              </span>
            ),
          },
          { header: 'Applications', className: 'text-right', cell: (c) => c.applicationsCount },
          { header: 'Apply by', cell: (c) => formatDate(c.deadline) },
          { header: 'Status', cell: (c) => <StatusBadge kind="circular" code={c.status} /> },
        ]}
      />
    </>
  );
}

export const CircularsPage = () => (
  <RequirePermission anyOf="circular.view">
    <CircularsContent />
  </RequirePermission>
);
