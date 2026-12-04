import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError, api, get, send } from '@/lib/api';
import { qk } from '@/lib/queryKeys';

export interface Department {
  id: number;
  code: string;
  name: string;
  isActive: boolean;
}
export interface Location {
  id: number;
  name: string;
  address: string;
  mapUrl: string | null;
  isDefault: boolean;
}
export interface UserRow {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  status: 'INVITED' | 'ACTIVE' | 'DISABLED';
  lastLoginAt: string | null;
  roles: { id: string; roleId: number; roleKey: string; departmentId: number | null }[];
}
export interface RoleRow {
  id: number;
  key: string;
  name: string;
  scope: 'GLOBAL' | 'DEPARTMENT';
  isSystem: boolean;
  description: string | null;
  permissionKeys: string[];
}
export interface PermissionRow {
  id: number;
  key: string;
  module: string;
  description: string;
}
export interface DelegationRow {
  id: string;
  delegatorId: string;
  delegateId: string;
  permissionKeys: string[];
  startsAt: string;
  endsAt: string;
  reason: string;
  revokedAt: string | null;
}

export const errorMessage = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Something went wrong. Try again.';

export const useDepartments = () =>
  useQuery({
    queryKey: qk.departments,
    queryFn: () => get<Department[]>('/departments'),
    staleTime: 5 * 60_000,
  });
export const useLocations = () =>
  useQuery({
    queryKey: qk.locations,
    queryFn: () => get<Location[]>('/office-locations'),
    staleTime: 5 * 60_000,
  });
export const useRoles = () =>
  useQuery({
    queryKey: qk.roles,
    queryFn: () => get<{ roles: RoleRow[]; permissions: PermissionRow[] }>('/roles'),
    staleTime: 5 * 60_000,
  });

export function useUsers(params: { q?: string; status?: string; page: number }) {
  const qs = new URLSearchParams({
    page: String(params.page),
    pageSize: '10',
    ...(params.q ? { q: params.q } : {}),
    ...(params.status ? { status: params.status } : {}),
  });
  return useQuery({
    queryKey: qk.users.list(params),
    queryFn: () =>
      api<{ data: UserRow[]; meta: { page: number; pageSize: number; total: number } }>(
        `/users?${qs}`,
      ),
    placeholderData: (p) => p,
  });
}
export const useUser = (id: string) =>
  useQuery({ queryKey: qk.users.one(id), queryFn: () => get<UserRow>(`/users/${id}`) });

/** A mutation that toasts the outcome and refreshes the listed query keys. */
export function useAction<TVars, TOut = unknown>(
  fn: (v: TVars) => Promise<TOut>,
  { success, invalidate = [] }: { success?: string; invalidate?: (readonly unknown[])[] },
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all(invalidate.map((queryKey) => qc.invalidateQueries({ queryKey })));
      if (success) toast.success(success);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

export const post = <T = unknown>(path: string, body?: unknown) => send<T>('POST', path, body);
export const patch = <T = unknown>(path: string, body?: unknown) => send<T>('PATCH', path, body);
export const put = <T = unknown>(path: string, body?: unknown) => send<T>('PUT', path, body);
export const del = (path: string) => api(path, { method: 'DELETE' });

export interface SettingRow {
  key: string;
  group: string;
  label: string;
  type: 'text' | 'number' | 'numbers' | 'time' | 'range' | 'quiet' | 'weekdays' | 'readonly';
  hint?: string;
  value: unknown;
  default: unknown;
  isDefault: boolean;
  screen?: string;
}
export const useSettings = () =>
  useQuery({ queryKey: qk.settings, queryFn: () => get<SettingRow[]>('/settings') });
export interface HolidayRow {
  date: string;
  name: string;
}
export const useHolidays = (year: number) =>
  useQuery({
    queryKey: [...qk.holidays, year],
    queryFn: () => get<HolidayRow[]>(`/holidays?year=${year}`),
  });
