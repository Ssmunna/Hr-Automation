import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { FormSnapshot } from '@/components/dynamic-form/types';

export interface ApplyForm {
  versionId: string;
  snapshot: FormSnapshot;
  uploadToken: string;
  circular: { title: string; department: string };
}
export interface StatusView {
  circularTitle: string;
  company: string;
  step: 'APPLIED' | 'REVIEW' | 'INTERVIEW' | 'FINAL_INTERVIEW' | 'DECISION';
  stepLabel: string;
  canEdit: boolean;
  message: string;
  rejected?: boolean;
  appliedAt?: string;
}
export interface EditView {
  versionId: string;
  snapshot: FormSnapshot;
  answers: Record<string, unknown>;
  revision: number;
  uploadToken: string;
  circularTitle: string;
}

export const useApplyForm = (slug: string) =>
  useQuery({
    queryKey: ['public', 'apply-form', slug],
    queryFn: () =>
      api<{ data: ApplyForm }>(`/public/jobs/${slug}/application-form`).then((r) => r.data),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
export const useStatus = (token: string) =>
  useQuery({
    queryKey: ['public', 'status', token],
    queryFn: () => api<{ data: StatusView }>(`/public/status/${token}`).then((r) => r.data),
    retry: false,
  });
export const useEditView = (token: string) =>
  useQuery({
    queryKey: ['public', 'status-edit', token],
    queryFn: () =>
      api<{ data: EditView }>(`/public/status/${token}/application`).then((r) => r.data),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
