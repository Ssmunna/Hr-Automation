import { useQuery } from '@tanstack/react-query';
import { api, get } from '@/lib/api';
import { qk } from '@/lib/queryKeys';

export type AppStatus = string;
export interface ApplicationRow {
  id: string;
  candidate: { id: string; name: string; email: string; phone: string | null };
  circular: { id: string; title: string; code: string };
  source: 'WEB_FORM' | 'EMAIL';
  appliedAt: string;
  expectedSalary: string | null;
  status: AppStatus;
  statusChangedAt: string;
  subline: string | null;
}
export interface ListResult {
  data: ApplicationRow[];
  meta: { page: number; pageSize: number; total: number };
  counts: Record<string, number>;
}
export interface Tree {
  total: number;
  departments: {
    id: number;
    name: string;
    count: number;
    circulars: { id: string; title: string; code: string; count: number }[];
  }[];
}
export interface FilterField {
  key: string;
  label: string;
  type: string;
  options: { value: string; label: string }[] | null;
  range: boolean;
}
export interface SavedView {
  id: string;
  pageKey: string;
  name: string;
  filters: Record<string, string>;
  isDefault: boolean;
}

export interface ApplicationDetail {
  id: string;
  status: AppStatus;
  source: string;
  appliedAt: string;
  holdReason: string | null;
  expectedSalary: string | null;
  candidate: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    fatherName: string | null;
    address: string | null;
    nid: string | null;
    whatsappConsent: boolean;
  };
  circular: { id: string; title: string; code: string; department: { id: number; name: string } };
  form: { name: string; version: number; revision: number };
  answers: { key: string; label: string; type: string; sensitive: boolean; value: unknown }[];
  cv: { name: string; mimeType: string; sizeBytes: number; url: string } | null;
  flags: { type: string; candidateName: string; applications: string[] }[];
  allowedActions: (
    'hold' | 'release_hold' | 'withdraw' | 'reveal_nid' | 'reinvite' | 'reject_after_interview'
  )[];
}
export type HistoryItem = {
  at: string;
  kind: 'STATUS' | 'AUDIT';
  actor: string;
  from?: string;
  to?: string;
  action?: string;
  reason?: string | null;
};
export type MessageRow = {
  id: string;
  eventKey: string;
  channel: string;
  status: string;
  lastError: string | null;
  scheduledFor: string;
  sentAt: string | null;
  createdAt: string;
  subject: string | null;
};

/** The list is driven by the URL search params, so it can be shared and bookmarked. */
export const useApplications = (params: URLSearchParams) =>
  useQuery({
    queryKey: qk.applications.list(params.toString()),
    queryFn: () => api<ListResult>(`/applications?${params}`),
    placeholderData: (p) => p,
  });
export const useTree = () =>
  useQuery({ queryKey: qk.applications.tree, queryFn: () => get<Tree>('/applications/tree') });
export const useFilterFields = (circularId: string | null) =>
  useQuery({
    queryKey: qk.applications.filters(circularId ?? ''),
    queryFn: () => get<FilterField[]>(`/applications/filters?circularId=${circularId}`),
    enabled: Boolean(circularId),
    staleTime: 5 * 60_000,
  });
export const useSavedViews = () =>
  useQuery({
    queryKey: qk.applications.savedViews,
    queryFn: () => get<SavedView[]>('/saved-views?page=applications'),
  });
export const useApplication = (id: string) =>
  useQuery({
    queryKey: qk.applications.one(id),
    queryFn: () => get<ApplicationDetail>(`/applications/${id}`),
  });
export const useHistory = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: [...qk.applications.one(id), 'history'],
    queryFn: () => get<HistoryItem[]>(`/applications/${id}/history`),
    enabled,
  });
export const useMessages = (id: string, enabled: boolean) =>
  useQuery({
    queryKey: [...qk.applications.one(id), 'messages'],
    queryFn: () => get<MessageRow[]>(`/applications/${id}/messages`),
    enabled,
    retry: false,
  });
