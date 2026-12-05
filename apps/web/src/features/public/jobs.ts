import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { Company } from '@/app/layouts/PublicLayout';

export interface JobCard {
  slug: string;
  title: string;
  department: { id: number; name: string };
  workMode: string;
  employmentType: string;
  deadline: string;
}
export interface JobPage {
  slug: string;
  title: string;
  department: { id: number; name: string };
  company: Company;
  isOpen: boolean;
  workMode?: string;
  employmentType?: string;
  vacancies?: number;
  deadline?: string;
  officeName?: string | null;
  salary?: { min: string | null; max: string | null } | null;
  /** Safe HTML (sanitised by the API). */
  qualifications?: string;
  responsibilities?: string;
  benefits?: string;
  experienceYears?: number | null;
  aboutTeam?: string | null;
}

export const useJobs = (q: string) =>
  useQuery({
    queryKey: ['public', 'jobs', q],
    queryFn: () =>
      api<{ data: { company: Company; jobs: JobCard[] } }>(
        `/public/jobs${q ? `?q=${encodeURIComponent(q)}` : ''}`,
      ).then((r) => r.data),
    placeholderData: (p) => p,
  });
export const useJob = (slug: string) =>
  useQuery({
    queryKey: ['public', 'job', slug],
    queryFn: () => api<{ data: JobPage }>(`/public/jobs/${slug}`).then((r) => r.data),
    retry: false,
  });
