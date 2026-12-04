import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, get } from '@/lib/api';
import { qk } from '@/lib/queryKeys';
import type { Access } from '@/lib/permissions';

export interface Me extends Access {
  user: { id: string; email: string; name: string };
  roles: { key: string; departmentId: number | null }[];
  delegations: {
    id: string;
    delegatorId: string;
    keys: string[];
    startsAt: string;
    endsAt: string;
  }[];
}

/** The signed-in user with roles, permissions and delegations. A 401 means "not signed in", not an error. */
export function useMe() {
  return useQuery<Me | null>({
    queryKey: qk.me,
    queryFn: async () => {
      try {
        return await get<Me>('/auth/me');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

export const useClearSession = () => {
  const qc = useQueryClient();
  return () => {
    qc.clear();
    qc.setQueryData(qk.me, null);
  };
};
