import { useQuery } from '@tanstack/react-query';
import { api, get } from '@/lib/api';
import { qk } from '@/lib/queryKeys';
import type { FormSnapshot } from '@/components/dynamic-form/types';

export type CircularStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'RETURNED' | 'PUBLISHED' | 'CLOSED';
export type Action =
  | 'edit'
  | 'submit'
  | 'delete'
  | 'approve'
  | 'return'
  | 'close'
  | 'reopen'
  | 'share'
  | 'assign'
  | 'sort';

export interface CircularRow {
  id: string;
  code: string;
  slug: string;
  title: string;
  department: { id: number; name: string };
  isTechRole: boolean;
  workMode: string;
  employmentType: string;
  vacancies: number;
  deadline: string;
  status: CircularStatus;
  applicationsCount: number;
}
export interface CircularDetail {
  id: string;
  code: string;
  slug: string;
  title: string;
  departmentId: number;
  department: { id: number; name: string; code: string };
  officeLocationId: number | null;
  applicationFormId: number | null;
  isTechRole: boolean;
  workMode: string;
  employmentType: string;
  vacancies: number;
  salaryMin: string | null;
  salaryMax: string | null;
  showSalary: boolean;
  deadline: string;
  status: CircularStatus;
  returnComment: string | null;
  shortlistAutoApproveHours: number | null;
  createdById: string;
  version: number;
  publishedAt: string | null;
  answers: Record<string, unknown>;
  formVersionId: string | null;
  snapshot: FormSnapshot | null;
  counts: Record<string, number>;
  allowedActions: Action[];
}

export const WORK_MODE: Record<string, string> = {
  ON_SITE: 'On-site',
  REMOTE: 'Remote',
  HYBRID: 'Hybrid',
};
export const EMPLOYMENT: Record<string, string> = {
  FULL_TIME: 'Full-time',
  PART_TIME: 'Part-time',
  CONTRACTUAL: 'Contractual',
  INTERNSHIP: 'Internship',
};
export const TABS: { value: '' | CircularStatus; label: string }[] = [
  { value: '', label: 'All' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'PENDING_APPROVAL', label: 'Pending HR approval' },
  { value: 'RETURNED', label: 'Returned' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'CLOSED', label: 'Closed' },
];

export function useCirculars(params: { status?: string; q?: string; page: number }) {
  const qs = new URLSearchParams({
    page: String(params.page),
    pageSize: '10',
    ...(params.status ? { status: params.status } : {}),
    ...(params.q ? { q: params.q } : {}),
  });
  return useQuery({
    queryKey: qk.circulars.list(params),
    queryFn: () =>
      api<{
        data: CircularRow[];
        meta: { page: number; pageSize: number; total: number };
        counts: Record<string, number>;
      }>(`/circulars?${qs}`),
    placeholderData: (p) => p,
  });
}
export const useCircular = (id: string) =>
  useQuery({
    queryKey: qk.circulars.one(id),
    queryFn: () => get<CircularDetail>(`/circulars/${id}`),
  });
export const useCircularForm = () =>
  useQuery({
    queryKey: qk.circulars.form,
    queryFn: () => get<{ versionId: string; snapshot: FormSnapshot }>('/circulars/form'),
    staleTime: 5 * 60_000,
  });

export type AssignmentRole = 'CV_SORTER' | 'INTERVIEWER' | 'TECH_REVIEWER';
export interface AssignmentsView {
  circular: { id: string; title: string; isTechRole: boolean };
  canAssign: boolean;
  assignments: {
    id: string;
    role: AssignmentRole;
    user: { id: string; name: string; email: string };
    createdAt: string;
  }[];
  eligible: Record<AssignmentRole, { id: string; name: string; email: string }[]>;
}
export const useAssignments = (id: string) =>
  useQuery({
    queryKey: ['circulars', id, 'assignments'],
    queryFn: () => get<AssignmentsView>(`/circulars/${id}/assignments`),
  });
