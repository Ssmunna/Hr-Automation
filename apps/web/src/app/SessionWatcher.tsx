import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { qk } from '@/lib/queryKeys';

/** Any 401 from the API (except "who am I") clears the cache; the route guard then sends the user to sign in. */
export function SessionWatcher() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const onExpired = () => {
      queryClient.clear();
      queryClient.setQueryData(qk.me, null);
    };
    window.addEventListener('saf:unauthenticated', onExpired);
    return () => window.removeEventListener('saf:unauthenticated', onExpired);
  }, [queryClient]);
  return null;
}
