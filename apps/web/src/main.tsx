import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { Toaster } from 'sonner';
import './styles/globals.css';
import { createRouter } from '@/app/router';
import { SessionWatcher } from '@/app/SessionWatcher';

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
});
const router = createRouter();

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
