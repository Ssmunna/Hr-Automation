import { createBrowserRouter, createMemoryRouter, Navigate } from 'react-router';
import { AppShell } from '@/app/layouts/AppShell';
import { AuthLayout } from '@/app/layouts/AuthLayout';
import { RequireAuth } from '@/app/guards';
import { ForgotPasswordPage, LoginPage, SetPasswordPage } from '@/features/auth/pages';
import { HomePage } from '@/features/tasks/HomePage';
import { InboxPage } from '@/features/notifications/InboxPage';
import { NotFoundPage } from '@/app/NotFound';
import { PublicLayout } from '@/app/layouts/PublicLayout';
import { UsersPage } from '@/features/admin/UsersPage';
import { UserDetailPage } from '@/features/admin/UserDetailPage';
import { RolesPage } from '@/features/admin/RolesPage';
import { DepartmentsPage } from '@/features/admin/DepartmentsPage';
import { LocationsPage } from '@/features/admin/LocationsPage';
import { SettingsPage } from '@/features/admin/SettingsPage';
import { HolidaysPage } from '@/features/admin/HolidaysPage';
import { AvailabilityPage } from '@/features/interviews/AvailabilityPage';
import { ShortlistPage } from '@/features/shortlists/ShortlistPage';
import { InterviewsPage } from '@/features/interviews/InterviewsPage';
import { InterviewDetailPage } from '@/features/interviews/InterviewDetailPage';
import { FeedbackPage } from '@/features/interviews/FeedbackPage';
import { DecisionsPage } from '@/features/decisions/DecisionsPage';
import { DecisionDetailPage } from '@/features/decisions/DecisionDetailPage';
import { FormsPage } from '@/features/forms/FormsPage';
import { FormEditorPage } from '@/features/forms/FormEditorPage';
import { TemplatesPage } from '@/features/templates/TemplatesPage';
import { TemplateEditorPage } from '@/features/templates/TemplateEditorPage';
import { RulesPage } from '@/features/ops/RulesPage';
import { ScheduledPage } from '@/features/ops/ScheduledPage';
import { DeliveriesPage } from '@/features/ops/DeliveriesPage';
import { IntegrationsPage } from '@/features/integrations/IntegrationsPage';
import { ChannelsPage } from '@/features/channels/ChannelsPage';
import { AuditPage } from '@/features/tasks/AuditPage';
import { CircularsPage } from '@/features/circulars/CircularsPage';
import { CircularFormPage } from '@/features/circulars/CircularFormPage';
import { CircularDetailPage } from '@/features/circulars/CircularDetailPage';
import { ApplicationsPage } from '@/features/applications/ApplicationsPage';
import { ApplicationDetailPage } from '@/features/applications/ApplicationDetailPage';
import { DownloadPage } from '@/features/applications/DownloadPage';
import { SortingPage } from '@/features/sorting/SortingPage';
import { DelegationsPage } from '@/features/admin/DelegationsPage';

/** Route tree (design doc §5). Each delivery card adds its routes here; page files stay in features/<x>/. */
export const routes = [
  {
    element: <AuthLayout />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/forgot', element: <ForgotPasswordPage /> },
      { path: '/set-password/:token', element: <SetPasswordPage mode="invite" /> },
      { path: '/reset-password/:token', element: <SetPasswordPage mode="reset" /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        path: '/app',
        element: <AppShell />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'inbox', element: <InboxPage /> },
          ...adminRoutes(),
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
  {
    // Candidate pages are loaded on demand, so candidates never download the staff app.
    element: <PublicLayout />,
    children: [
      {
        path: '/jobs',
        lazy: async () => ({ Component: (await import('@/features/public/JobsPage')).JobsPage }),
      },
      {
        path: '/apply/:slug',
        lazy: async () => ({ Component: (await import('@/features/public/ApplyPage')).ApplyPage }),
      },
      {
        path: '/apply/:slug/done',
        lazy: async () => ({
          Component: (await import('@/features/public/ApplicationDonePage')).ApplicationDonePage,
        }),
      },
      {
        path: '/status/:token',
        lazy: async () => ({
          Component: (await import('@/features/public/StatusPage')).StatusPage,
        }),
      },
      {
        path: '/status/:token/edit',
        lazy: async () => ({
          Component: (await import('@/features/public/EditApplicationPage')).EditApplicationPage,
        }),
      },
      {
        path: '/book/:token',
        lazy: async () => ({
          Component: (await import('@/features/public/BookingPage')).BookingPage,
        }),
      },
      {
        path: '/book/:token/manage',
        lazy: async () => ({
          Component: (await import('@/features/public/BookingPage')).ManageBookingPage,
        }),
      },
      {
        path: '/jobs/:slug',
        lazy: async () => ({ Component: (await import('@/features/public/JobPage')).JobPage }),
      },
    ],
  },
  { path: '/', element: <Navigate to="/app" replace /> },
  { path: '*', element: <NotFoundPage standalone /> },
];

function adminRoutes() {
  return [
    { path: 'applications', element: <ApplicationsPage /> },
    { path: 'applications/:id', element: <ApplicationDetailPage /> },
    { path: 'downloads/:id', element: <DownloadPage /> },
    { path: 'decisions', element: <DecisionsPage /> },
    { path: 'decisions/:applicationId', element: <DecisionDetailPage /> },
    { path: 'interviews', element: <InterviewsPage /> },
    { path: 'interviews/:id', element: <InterviewDetailPage /> },
    { path: 'interviews/:id/feedback', element: <FeedbackPage /> },
    { path: 'availability', element: <AvailabilityPage /> },
    { path: 'circulars', element: <CircularsPage /> },
    { path: 'circulars/new', element: <CircularFormPage /> },
    { path: 'circulars/:id', element: <CircularDetailPage /> },
    { path: 'circulars/:id/edit', element: <CircularFormPage /> },
    { path: 'circulars/:id/shortlist', element: <ShortlistPage /> },
    { path: 'circulars/:id/sort', element: <SortingPage /> },
    { path: 'admin/users', element: <UsersPage /> },
    { path: 'admin/users/:id', element: <UserDetailPage /> },
    { path: 'admin/roles', element: <RolesPage /> },
    { path: 'admin/departments', element: <DepartmentsPage /> },
    { path: 'admin/locations', element: <LocationsPage /> },
    { path: 'admin/settings', element: <SettingsPage /> },
    { path: 'admin/holidays', element: <HolidaysPage /> },
    { path: 'admin/forms', element: <FormsPage /> },
    { path: 'admin/notifications', element: <RulesPage /> },
    { path: 'admin/integrations', element: <IntegrationsPage /> },
    { path: 'admin/scheduled', element: <ScheduledPage /> },
    { path: 'admin/deliveries', element: <DeliveriesPage /> },
    { path: 'admin/templates', element: <TemplatesPage /> },
    { path: 'admin/templates/:id', element: <TemplateEditorPage /> },
    { path: 'admin/forms/:id', element: <FormEditorPage /> },
    { path: 'me/delegations', element: <DelegationsPage /> },
    { path: 'audit', element: <AuditPage /> },
    { path: 'me/channels', element: <ChannelsPage /> },
  ];
}

export const createRouter = () => createBrowserRouter(routes);
export const createTestRouter = (initial: string) =>
  createMemoryRouter(routes, { initialEntries: [initial] });
