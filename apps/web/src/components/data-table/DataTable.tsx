import { Button } from '@/components/ui/button';
import { Table, TD, TH, THead, TR } from '@/components/ui/table';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback/States';
import { cn } from '@/lib/cn';

export interface Column<T> {
  header: string;
  cell: (row: T) => React.ReactNode;
  className?: string;
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
}

/** Server-paginated table: header row on bg-muted, loading / empty / error states, "1–10 of 23" with Previous / Next. */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  empty,
  meta,
  onPage,
  onRowClick,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  empty?: { title: string; text?: string; action?: React.ReactNode };
  meta?: PageMeta;
  onPage?: (page: number) => void;
  onRowClick?: (row: T) => void;
}) {
  if (loading) return <LoadingState rows={5} />;
  if (error) return <ErrorState what="this list" onRetry={onRetry} />;
  if (!rows?.length)
    return (
      <EmptyState
        title={empty?.title ?? 'Nothing here yet'}
        text={empty?.text}
        action={empty?.action}
      />
    );
  return (
    <div className="flex flex-col gap-3">
      <Table>
        <THead>
          <tr>
            {columns.map((c) => (
              <TH key={c.header} className={c.className}>
                {c.header}
              </TH>
            ))}
          </tr>
        </THead>
        <tbody>
          {rows.map((row) => (
            <TR
              key={rowKey(row)}
              className={cn(onRowClick && 'cursor-pointer')}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {columns.map((c) => (
                <TD key={c.header} className={c.className}>
                  {c.cell(row)}
                </TD>
              ))}
            </TR>
          ))}
        </tbody>
      </Table>
      {meta && onPage && (
        <div className="flex items-center justify-between text-small text-muted-foreground">
          <span>
            {(meta.page - 1) * meta.pageSize + 1}–{Math.min(meta.page * meta.pageSize, meta.total)}{' '}
            of {meta.total}
          </span>
          <span className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={meta.page === 1}
              onClick={() => onPage(meta.page - 1)}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={meta.page * meta.pageSize >= meta.total}
              onClick={() => onPage(meta.page + 1)}
            >
              Next
            </Button>
          </span>
        </div>
      )}
    </div>
  );
}
