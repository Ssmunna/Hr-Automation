import { Link, Outlet } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface Company {
  name: string;
  area: string;
  address: string;
  email: string;
}

/** Company details for the header and footer of candidate pages (they arrive with the job data, so no extra request). */
export function usePublicCompany(): Company | undefined {
  const q = useQuery({
    queryKey: ['public', 'company'],
    queryFn: () => api<{ data: Company }>('/public/company').then((r) => r.data),
    staleTime: 10 * 60_000,
  });
  return q.data;
}

/** Candidate pages: no sidebar, white header, muted page, footer with the company address. Narrow (360) or wide (960) content. */
export function PublicLayout() {
  const company = usePublicCompany();
  return (
    <div className="flex min-h-screen flex-col bg-muted">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/jobs" className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-lead font-semibold text-primary-foreground">
              S
            </span>
            <span className="text-lead font-semibold">{company?.name ?? 'Second Source'}</span>
          </Link>
          <Link to="/jobs" className="text-body font-medium text-primary hover:underline">
            All jobs
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <Outlet context={{ company }} />
      </main>
      <footer className="border-t border-border bg-background px-4 py-5 text-center text-small text-muted-foreground">
        {company ? `${company.address} · ${company.email}` : ' '}
      </footer>
    </div>
  );
}
