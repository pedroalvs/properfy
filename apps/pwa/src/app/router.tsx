import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { retryLazyImportOnce } from '@properfy/shared';
import { PwaLayout } from '@/components/shell/PwaLayout';
import { LoadingState } from '@/components/feedback/LoadingState';
import { ProtectedRoute } from './ProtectedRoute';
import { InspectorAuthGuard } from './InspectorAuthGuard';

/**
 * Handles stale chunk hashes after a new deployment: reloads the intended URL
 * once on the first import failure, then lets a repeated failure surface to
 * the error boundary. See retryLazyImportOnce in @properfy/shared.
 */
function lazyRetry<T extends { default: ComponentType<any> }>(importFn: () => Promise<T>) {
  return lazy(() => retryLazyImportOnce(importFn, window.sessionStorage, window.location, console));
}

const LoginPage = lazyRetry(() =>
  import('@/features/auth/pages/LoginPage').then((module) => ({ default: module.LoginPage })),
);
const ForgotPasswordPage = lazyRetry(() =>
  import('@/features/auth/pages/ForgotPasswordPage').then((module) => ({
    default: module.ForgotPasswordPage,
  })),
);
const ResetPasswordPage = lazyRetry(() =>
  import('@/features/auth/pages/ResetPasswordPage').then((module) => ({
    default: module.ResetPasswordPage,
  })),
);
const AccessDeniedPage = lazyRetry(() =>
  import('@/features/auth/pages/AccessDeniedPage').then((module) => ({ default: module.AccessDeniedPage })),
);
const DeactivatedPage = lazyRetry(() =>
  import('@/features/auth/pages/DeactivatedPage').then((module) => ({ default: module.DeactivatedPage })),
);
const TodayLayout = lazyRetry(() =>
  import('@/features/today/pages/TodayLayout').then((module) => ({
    default: module.TodayLayout,
  })),
);
const RoutePage = lazyRetry(() =>
  import('@/features/day-plan/pages/RoutePage').then((module) => ({
    default: module.RoutePage,
  })),
);
const ScheduleLayout = lazyRetry(() =>
  import('@/features/schedule/pages/ScheduleLayout').then((module) => ({
    default: module.ScheduleLayout,
  })),
);
const AppointmentDetailPage = lazyRetry(() =>
  import('@/features/schedule/pages/AppointmentDetailPage').then((module) => ({
    default: module.AppointmentDetailPage,
  })),
);
const ExecutionPage = lazyRetry(() =>
  import('@/features/execution/pages/ExecutionPage').then((module) => ({
    default: module.ExecutionPage,
  })),
);
const MarketplacePage = lazyRetry(() =>
  import('@/features/offers/pages/MarketplacePage').then((module) => ({
    default: module.MarketplacePage,
  })),
);
const ReportSyncPendingPage = lazyRetry(() =>
  import('@/features/report-sync/pages/ReportSyncPendingPage').then((module) => ({
    default: module.ReportSyncPendingPage,
  })),
);
const ProfileLayout = lazyRetry(() =>
  import('@/features/profile/pages/ProfileLayout').then((module) => ({
    default: module.ProfileLayout,
  })),
);
const ProfileAvailabilityPage = lazyRetry(() =>
  import('@/features/profile/pages/ProfileAvailabilityPage').then((module) => ({
    default: module.ProfileAvailabilityPage,
  })),
);
const ProfileDocumentsPage = lazyRetry(() =>
  import('@/features/profile/pages/ProfileDocumentsPage').then((module) => ({
    default: module.ProfileDocumentsPage,
  })),
);
const ProfileAccountPage = lazyRetry(() =>
  import('@/features/profile/pages/ProfileAccountPage').then((module) => ({
    default: module.ProfileAccountPage,
  })),
);
const ProfileSettingsPage = lazyRetry(() =>
  import('@/features/profile/pages/ProfileSettingsPage').then((module) => ({
    default: module.ProfileSettingsPage,
  })),
);
const AnnouncementsTrampoline = lazyRetry(() =>
  import('@/features/announcements/pages/AnnouncementsTrampoline').then((module) => ({
    default: module.AnnouncementsTrampoline,
  })),
);
const EarningsPage = lazyRetry(() =>
  import('@/features/earnings/pages/EarningsPage').then((module) => ({
    default: module.EarningsPage,
  })),
);
const ChallengesPage = lazyRetry(() =>
  import('@/features/challenges/pages/ChallengesPage').then((module) => ({
    default: module.ChallengesPage,
  })),
);
const RequestInvoicePage = lazyRetry(() =>
  import('@/features/earnings/pages/RequestInvoicePage').then((module) => ({
    default: module.RequestInvoicePage,
  })),
);
const InvoicesLayout = lazyRetry(() =>
  import('@/features/earnings/pages/InvoicesLayout').then((module) => ({
    default: module.InvoicesLayout,
  })),
);
const InvoiceDetailPage = lazyRetry(() =>
  import('@/features/earnings/pages/InvoiceDetailPage').then((module) => ({
    default: module.InvoiceDetailPage,
  })),
);

function RouteLoader() {
  return (
    <div className="p-4">
      <LoadingState rows={6} />
    </div>
  );
}

function lazyElement(Component: ComponentType) {
  return (
    <Suspense fallback={<RouteLoader />}>
      <Component />
    </Suspense>
  );
}

export const routes: Parameters<typeof createBrowserRouter>[0] = [
    {
      path: '/login',
      element: lazyElement(LoginPage),
    },
    {
      path: '/forgot-password',
      element: lazyElement(ForgotPasswordPage),
    },
    {
      path: '/reset-password',
      element: lazyElement(ResetPasswordPage),
    },
    {
      path: '/access-denied',
      element: lazyElement(AccessDeniedPage),
    },
    {
      path: '/deactivated',
      element: lazyElement(DeactivatedPage),
    },
    {
      element: <ProtectedRoute />,
      children: [
        {
          element: <InspectorAuthGuard />,
          children: [
            {
              element: <PwaLayout />,
              children: [
                { index: true, element: <Navigate to="/today" replace /> },
                {
                  path: 'today',
                  element: lazyElement(TodayLayout),
                  handle: { wide: true },
                  children: [
                    { index: true, element: null },
                    { path: 'route', element: lazyElement(RoutePage) },
                    { path: 'route/:date', element: lazyElement(RoutePage) },
                  ],
                },
                {
                  path: 'schedule',
                  element: lazyElement(ScheduleLayout),
                  handle: { wide: true },
                  children: [
                    { index: true, element: null },
                    { path: ':appointmentId', element: lazyElement(AppointmentDetailPage) },
                  ],
                },
                { path: 'marketplace', element: lazyElement(MarketplacePage), handle: { wide: true } },
                { path: 'report-sync', element: lazyElement(ReportSyncPendingPage) },
                // The Announcements inbox is a modal (opened by the header bell / More
                // tile). These flat routes are push deep-link trampolines: the service
                // worker still targets /profile/announcements[/:noticeId] (shared allowlist
                // unchanged); they open the modal and redirect to /today. Kept OUT of the
                // ProfileLayout children so the trampoline never flashes the two-pane shell.
                { path: 'profile/announcements', element: lazyElement(AnnouncementsTrampoline) },
                {
                  path: 'profile/announcements/:noticeId',
                  element: lazyElement(AnnouncementsTrampoline),
                },
                { path: 'earnings', element: lazyElement(EarningsPage), handle: { wide: true } },
                { path: 'earnings/request-invoice', element: lazyElement(RequestInvoicePage) },
                {
                  path: 'earnings/invoices',
                  element: lazyElement(InvoicesLayout),
                  handle: { wide: true },
                  children: [
                    { index: true, element: null },
                    { path: ':invoiceId', element: lazyElement(InvoiceDetailPage) },
                  ],
                },
                {
                  path: 'profile',
                  element: lazyElement(ProfileLayout),
                  handle: { wide: true },
                  children: [
                    { index: true, element: null },
                    { path: 'challenges', element: lazyElement(ChallengesPage) },
                    { path: 'availability', element: lazyElement(ProfileAvailabilityPage) },
                    { path: 'documents', element: lazyElement(ProfileDocumentsPage) },
                    { path: 'account', element: lazyElement(ProfileAccountPage) },
                    { path: 'settings', element: lazyElement(ProfileSettingsPage) },
                    { path: 'edit', element: <Navigate to="/profile/account" replace /> },
                  ],
                },
              ],
            },
            { path: 'execution/:appointmentId', element: lazyElement(ExecutionPage) },
          ],
        },
      ],
    },
    {
      path: '*',
      element: <Navigate to="/today" replace />,
    },
];

export const router = createBrowserRouter(routes, {
  future: {
    v7_relativeSplatPath: true,
  },
});
