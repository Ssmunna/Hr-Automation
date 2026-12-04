import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import './styles/globals.css';
import { createRouter } from '@/app/router';
import { qk } from '@/lib/queryKeys';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
});
const router = createRouter();

/** Any 401 from the API clears the cache; the route guard then sends the user to sign in. */
function SessionWatcher() {
  useEffect(() => {
    const onExpired = () => {
      queryClient.clear();
      queryClient.setQueryData(qk.me, null);
    };
    window.addEventListener('saf:unauthenticated', onExpired);
    return () => window.removeEventListener('saf:unauthenticated', onExpired);
  }, []);
  return null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <SessionWatcher />
      <RouterProvider router={router} />
      <Toaster
        position="top-right"
        richColors={false}
        toastOptions={{ classNames: { toast: 'border border-border bg-popover text-foreground' } }}
      />
    </QueryClientProvider>
  </StrictMode>,
);
