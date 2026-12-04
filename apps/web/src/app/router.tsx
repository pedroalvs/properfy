import { createBrowserRouter, Navigate, useParams, type RouteObject } from 'react-router-dom';
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react';
import { retryLazyImportOnce } from '@properfy/shared';

/**
 * Every lazily-loaded route page is rendered prop-less (`<LoginPage />`), so the
 * precise domain type is "a component that accepts no props". `ComponentType<P>`
 * is contravariant in `P`, which is why a generic over the page union collapses
 * to `never` — a fixed prop-less type sidesteps that and stays `any`-free.
 */
type PageComponent = ComponentType<Record<string, never>>;

/**
 * Handles stale chunk hashes after a new deployment: reloads the intended URL
 * once on the first import failure, then lets a repeated failure surface to
 * the route error boundary. See retryLazyImportOnce in @properfy/shared.
 */
function lazyRetry(
  importFn: () => Promise<{ default: PageComponent }>,
): LazyExoticComponent<PageComponent> {
  return lazy(() => retryLazyImportOnce(importFn, window.sessionStorage, window.location, console));
}

function Loadable(Component: PageComponent): ComponentType {
  return function LoadableComponent() {
    return (
      <Suspense fallback={<div className="flex h-full w-full items-center justify-center p-8"><i className="mdi mdi-loading mdi-spin text-4xl text-primary" /></div>}>
        <Component />
      </Suspense>
    );
  };
}

const LoginPage = Loadable(lazyRetry(() => import('@/features/auth/pages/LoginPage').then(m => ({ default: m.LoginPage }))));
const ForgotPasswordPage = Loadable(lazyRetry(() => import('@/features/auth/pages/ForgotPasswordPage').then(m => ({ default: m.ForgotPasswordPage }))));
const ResetPasswordPage = Loadable(lazyRetry(() => import('@/features/auth/pages/ResetPasswordPage').then(m => ({ default: m.ResetPasswordPage }))));
const TwoFactorSetupPage = Loadable(lazyRetry(() => import('@/features/auth/pages/TwoFactorSetupPage').then(m => ({ default: m.TwoFactorSetupPage }))));
const AnalyticsPage = Loadable(lazyRetry(() => import('@/features/analytics/pages/AnalyticsPage').then(m => ({ default: m.AnalyticsPage }))));
const InspectorWorkloadPage = Loadable(lazyRetry(() => import('@/features/inspector-workload/pages/InspectorWorkloadPage').then(m => ({ default: m.InspectorWorkloadPage }))));
const InspectorPerformancePage = Loadable(lazyRetry(() => import('@/features/inspector-performance/pages/InspectorPerformancePage').then(m => ({ default: m.InspectorPerformancePage }))));
const GoalsRewardsPage = Loadable(lazyRetry(() => import('@/features/inspector-program/pages/GoalsRewardsPage').then(m => ({ default: m.GoalsRewardsPage }))));
const GoalFormPage = Loadable(lazyRetry(() => import('@/features/inspector-program/pages/GoalFormPage').then(m => ({ default: m.GoalFormPage }))));
const InspectorNoticeListPage = Loadable(lazyRetry(() => import('@/features/inspector-notices/pages/InspectorNoticeListPage').then(m => ({ default: m.InspectorNoticeListPage }))));
const InspectorNoticeDetailPage = Loadable(lazyRetry(() => import('@/features/inspector-notices/pages/InspectorNoticeDetailPage').then(m => ({ default: m.InspectorNoticeDetailPage }))));
const InspectorDocumentReviewListPage = Loadable(lazyRetry(() => import('@/features/inspector-documents/pages/InspectorDocumentReviewListPage').then(m => ({ default: m.InspectorDocumentReviewListPage }))));
const InspectorDocumentDetailPage = Loadable(lazyRetry(() => import('@/features/inspector-documents/pages/InspectorDocumentDetailPage').then(m => ({ default: m.InspectorDocumentDetailPage }))));
const ReportSyncPendingListPage = Loadable(lazyRetry(() => import('@/features/report-sync/pages/ReportSyncPendingListPage').then(m => ({ default: m.ReportSyncPendingListPage }))));
const AppointmentListPage = Loadable(lazyRetry(() => import('@/features/appointments/pages/AppointmentListPage').then(m => ({ default: m.AppointmentListPage }))));
const AppointmentDetailPage = Loadable(lazyRetry(() => import('@/features/appointments/pages/AppointmentDetailPage').then(m => ({ default: m.AppointmentDetailPage }))));
const AppointmentBoardPage = Loadable(lazyRetry(() => import('@/features/appointments/pages/AppointmentBoardPage').then(m => ({ default: m.AppointmentBoardPage }))));
const AppointmentImportPage = Loadable(lazyRetry(() => import('@/features/appointments/pages/AppointmentImportPage').then(m => ({ default: m.AppointmentImportPage }))));
const PropertyListPage = Loadable(lazyRetry(() => import('@/features/properties/pages/PropertyListPage').then(m => ({ default: m.PropertyListPage }))));
const PropertyCreatePage = Loadable(lazyRetry(() => import('@/features/properties/pages/PropertyCreatePage').then(m => ({ default: m.PropertyCreatePage }))));
const PropertyDetailPage = Loadable(lazyRetry(() => import('@/features/properties/pages/PropertyDetailPage').then(m => ({ default: m.PropertyDetailPage }))));
const ContactListPage = Loadable(lazyRetry(() => import('@/features/contacts/pages/ContactListPage').then(m => ({ default: m.ContactListPage }))));
const ContactDetailPage = Loadable(lazyRetry(() => import('@/features/contacts/pages/ContactDetailPage').then(m => ({ default: m.ContactDetailPage }))));
const AppListPage = Loadable(lazyRetry(() => import('@/features/apps/pages/AppListPage').then(m => ({ default: m.AppListPage }))));
const InspectorListPage = Loadable(lazyRetry(() => import('@/features/inspectors/pages/InspectorListPage').then(m => ({ default: m.InspectorListPage }))));
const ServiceGroupListPage = Loadable(lazyRetry(() => import('@/features/service-groups/pages/ServiceGroupListPage').then(m => ({ default: m.ServiceGroupListPage }))));
const ServiceGroupCreatePage = Loadable(lazyRetry(() => import('@/features/service-groups/pages/ServiceGroupCreatePage').then(m => ({ default: m.ServiceGroupCreatePage }))));
const ServiceGroupDetailPage = Loadable(lazyRetry(() => import('@/features/service-groups/pages/ServiceGroupDetailPage').then(m => ({ default: m.ServiceGroupDetailPage }))));
const UserListPage = Loadable(lazyRetry(() => import('@/features/users/pages/UserListPage').then(m => ({ default: m.UserListPage }))));
const FinancialEntriesPage = Loadable(lazyRetry(() => import('@/features/financial/pages/FinancialEntriesPage').then(m => ({ default: m.FinancialEntriesPage }))));
const InvoicesPage = Loadable(lazyRetry(() => import('@/features/financial/pages/InvoicesPage').then(m => ({ default: m.InvoicesPage }))));
const AgencyFinancialPage = Loadable(lazyRetry(() => import('@/features/financial/pages/AgencyFinancialPage').then(m => ({ default: m.AgencyFinancialPage }))));
const TenantListPage = Loadable(lazyRetry(() => import('@/features/tenants/pages/TenantListPage').then(m => ({ default: m.TenantListPage }))));
const TenantDetailPage = Loadable(lazyRetry(() => import('@/features/tenants/pages/TenantDetailPage').then(m => ({ default: m.TenantDetailPage }))));
const ReportListPage = Loadable(lazyRetry(() => import('@/features/reports/pages/ReportListPage').then(m => ({ default: m.ReportListPage }))));
const DashboardPage = Loadable(lazyRetry(() => import('@/features/dashboard/pages/DashboardPage').then(m => ({ default: m.DashboardPage }))));
const PortalPage = Loadable(lazyRetry(() => import('@/features/rental-tenant-portal/pages/PortalPage').then(m => ({ default: m.PortalPage }))));
const ServiceTypeListPage = Loadable(lazyRetry(() => import('@/features/service-types/pages/ServiceTypeListPage').then(m => ({ default: m.ServiceTypeListPage }))));
const IntegrationsPage = Loadable(lazyRetry(() => import('@/features/integrations/pages/IntegrationsPage').then(m => ({ default: m.IntegrationsPage }))));
const IntegrationDetailPage = Loadable(lazyRetry(() => import('@/features/integrations/pages/IntegrationDetailPage').then(m => ({ default: m.IntegrationDetailPage }))));
const FyIntegrationPage = Loadable(lazyRetry(() => import('@/features/integrations/pages/FyIntegrationPage').then(m => ({ default: m.FyIntegrationPage }))));
const MailBotIntegrationPage = Loadable(lazyRetry(() => import('@/features/integrations/pages/MailBotIntegrationPage').then(m => ({ default: m.MailBotIntegrationPage }))));
const PricingRuleListPage = Loadable(lazyRetry(() => import('@/features/pricing-rules/pages/PricingRuleListPage').then(m => ({ default: m.PricingRuleListPage }))));
const AccountSettingsPage = Loadable(lazyRetry(() => import('@/features/settings/pages/AccountSettingsPage').then(m => ({ default: m.AccountSettingsPage }))));
const SecuritySettingsPage = Loadable(lazyRetry(() => import('@/features/settings/pages/SecuritySettingsPage').then(m => ({ default: m.SecuritySettingsPage }))));
const AuditLogListPage = Loadable(lazyRetry(() => import('@/features/audit-logs/pages/AuditLogListPage').then(m => ({ default: m.AuditLogListPage }))));
const AvailabilitySlotListPage = Loadable(lazyRetry(() => import('@/features/availability-slots/pages/AvailabilitySlotListPage').then(m => ({ default: m.AvailabilitySlotListPage }))));
const NotificationTemplateListPage = Loadable(lazyRetry(() => import('@/features/notification-templates/pages/NotificationTemplateListPage').then(m => ({ default: m.NotificationTemplateListPage }))));
const ServiceRegionListPage = Loadable(lazyRetry(() => import('@/features/service-regions/pages/ServiceRegionListPage').then(m => ({ default: m.ServiceRegionListPage }))));
const PlatformSettingsPage = Loadable(lazyRetry(() => import('@/features/platform-settings/pages/PlatformSettingsPage').then(m => ({ default: m.PlatformSettingsPage }))));
const AppointmentMapPage = Loadable(lazyRetry(() => import('@/features/appointments/pages/AppointmentMapPage').then(m => ({ default: m.AppointmentMapPage }))));
const LiveDayPage = Loadable(lazyRetry(() => import('@/features/live-day/pages/LiveDayPage').then(m => ({ default: m.LiveDayPage }))));

import { ProtectedRoute } from './ProtectedRoute';
import { AuthGuard } from './AuthGuard';
import { AppShell } from '@/components/shell/AppShell';
import { UserRole } from '@properfy/shared';
import { NotFoundPage } from './NotFoundPage';
import { AppErrorBoundary } from '@/components/feedback/AppErrorBoundary';

/**
 * Sends the two older, longer portal prefixes to the canonical `/portal/:token`.
 * The rental tenant receives this link by SMS, so the short path is the one that
 * must survive in the address bar — redirecting the other way would undo the
 * shortening on every click. Exported for router.test.tsx.
 */
export function PortalRedirect() {
  const { token } = useParams();
  return <Navigate to={`/portal/${token}`} replace />;
}

/**
 * `errorElement: <AppErrorBoundary />` on every top-level route entry
 * promotes our boundary instead of React Router's dev-only "Hey
 * developer 👋" placeholder. React Router resolves the closest
 * ancestor with `errorElement`, so attaching it at the layout level
 * inside `ProtectedRoute` is enough for every protected screen; the
 * public routes (login, portal) each take their own attachment.
 */
export const routes: RouteObject[] = [
  {
    path: '/login',
    element: <LoginPage />,
    errorElement: <AppErrorBoundary />,
  },
  {
    path: '/forgot-password',
    element: <ForgotPasswordPage />,
    errorElement: <AppErrorBoundary />,
  },
  {
    path: '/reset-password',
    element: <ResetPasswordPage />,
    errorElement: <AppErrorBoundary />,
  },
  {
    // First-time 2FA enrolment after login. Public (outside ProtectedRoute): the
    // mandatory AM case has no full session yet, only an in-memory setup-stage
    // token. The page derives its own mode and guard-redirects when there is
    // nothing to enrol.
    path: '/2fa-setup',
    element: <TwoFactorSetupPage />,
    errorElement: <AppErrorBoundary />,
  },
  {
    path: '/portal/:token',
    element: <PortalPage />,
    errorElement: <AppErrorBoundary />,
  },
  {
    // Legacy aliases: magic links already sent point here → redirect to canonical.
    path: '/rental-tenant-portal/:token',
    element: <PortalRedirect />,
    errorElement: <AppErrorBoundary />,
  },
  {
    path: '/tenant-portal/:token',
    element: <PortalRedirect />,
    errorElement: <AppErrorBoundary />,
  },
  {
    element: <ProtectedRoute />,
    errorElement: <AppErrorBoundary />,
    children: [
      {
        element: <AppShell />,
        errorElement: <AppErrorBoundary />,
        children: [
          { index: true, element: <Navigate to="/dashboard" replace /> },
          { path: 'dashboard', element: <DashboardPage /> },
          // Access matches the dashboard's four business roles; the chart bundle
          // is behind this route's lazy chunk so the dashboard never pays for it.
          {
            path: 'analytics',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN, UserRole.CL_USER]}>
                <AnalyticsPage />
              </AuthGuard>
            ),
          },
          // AM/OP only, unlike Analytics above: inspectors are cross-tenant, so
          // an agency-scoped workload would show only that agency's slice of an
          // inspector's week and the capacity thresholds could not be read
          // against it. The use case enforces the same set server-side.
          {
            path: 'inspector-workload',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <InspectorWorkloadPage />
              </AuthGuard>
            ),
          },
          // Inspector performance (F07) — AM/OP only. The reliability index is a
          // platform-scoped view (inspectors are cross-tenant); agencies never see
          // scores or rankings (D4). Listed in the Dashboard group after Workload.
          {
            path: 'inspector-performance',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <InspectorPerformancePage />
              </AuthGuard>
            ),
          },
          // Goals & rewards (F08) — platform-scoped inspector program, AM/OP only
          // (inspectors are cross-tenant; agencies never see it, Q18/D12). Listed in
          // the Dashboard group as the last child. The two sub-pages have Back buttons.
          {
            path: 'goals-rewards',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <GoalsRewardsPage />
              </AuthGuard>
            ),
          },
          {
            path: 'goals-rewards/goals/new',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <GoalFormPage />
              </AuthGuard>
            ),
          },
          {
            path: 'goals-rewards/goals/:goalId',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <GoalFormPage />
              </AuthGuard>
            ),
          },
          // Live Day (F05) — fullscreen map, AM/OP only (inspectors are cross-tenant,
          // like Workload; the server enforces the same set). Listed in the Dashboard
          // group right after Overview.
          {
            path: 'live-day',
            handle: { fullHeight: true },
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <LiveDayPage />
              </AuthGuard>
            ),
          },
          // Inspector notices (F02) — platform-scoped, AM/OP only (inspectors are
          // cross-tenant); the Dashboard group lists it between Overview and Analytics.
          {
            path: 'inspector-notices',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <InspectorNoticeListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'inspector-notices/:noticeId',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <InspectorNoticeDetailPage />
              </AuthGuard>
            ),
          },
          // Inspector documents (D-#27) — platform-scoped review queue, AM/OP only
          // (reviewers per the shared `inspector_document.review` action). Listed in
          // the Users group under Inspectors.
          {
            path: 'inspector-documents',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <InspectorDocumentReviewListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'inspector-documents/:submissionId',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <InspectorDocumentDetailPage />
              </AuthGuard>
            ),
          },
          // External report "awaiting sync" ops surface (#8) — platform-wide QA
          // worklist, AM/OP only (shared `report_sync.view`/`report_sync.resolve`).
          // Rows link to the appointment detail; the inspector declares/clears the
          // marker in the PWA. No detail route — the list + per-row resolve is it.
          {
            path: 'report-sync-pending',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <ReportSyncPendingListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'appointments',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN, UserRole.CL_USER]}>
                <AppointmentListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'map',
            // Fullscreen map — AppShell clamps to the viewport and drops the
            // page padding so the map does not overflow into a page scroll.
            handle: { fullHeight: true },
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN, UserRole.CL_USER]}>
                <AppointmentMapPage />
              </AuthGuard>
            ),
          },
          {
            // Back-compat: the list moved from /appointments/list to /appointments.
            path: 'appointments/list',
            element: <Navigate to="/appointments" replace />,
          },
          {
            // Creating an appointment happens in the list's drawer — the single
            // implementation of the form. This deep link only opens it.
            path: 'appointments/new',
            element: <Navigate to="/appointments?new=1" replace />,
          },
          {
            path: 'appointments/import',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN]}>
                <AppointmentImportPage />
              </AuthGuard>
            ),
          },
          {
            // Back-compat: the map moved from /appointments to /map.
            path: 'appointments/map',
            element: <Navigate to="/map" replace />,
          },
          {
            // "Service Dashboard" board (client scope §4.3). Admin-only per the
            // approved backlog. Full-height so the five columns scroll
            // independently inside the viewport instead of the page scrolling.
            path: 'appointments/board',
            handle: { fullHeight: true },
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <AppointmentBoardPage />
              </AuthGuard>
            ),
          },
          {
            path: 'appointments/:id',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN, UserRole.CL_USER]}>
                <AppointmentDetailPage />
              </AuthGuard>
            ),
          },
          {
            path: 'properties',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN, UserRole.CL_USER]}>
                <PropertyListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'properties/new',
            element: (
              // CL_USER is permitted by the canonical RBAC matrix (property.create, gated by the
              // create_properties flag enforced server-side), matching /properties and
              // /properties/:id. The backend rejects a flag-less CL_USER on submit.
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN, UserRole.CL_USER]}>
                <PropertyCreatePage />
              </AuthGuard>
            ),
          },
          {
            // Legacy bookmark: the property map was removed; without this the
            // URL would fall through to properties/:id with id="map".
            path: 'properties/map',
            element: <Navigate to="/properties" replace />,
          },
          {
            // Legacy bookmark: the standalone property import was removed;
            // without this the URL would fall through to properties/:id
            // with id="import".
            path: 'properties/import',
            element: <Navigate to="/properties" replace />,
          },
          {
            path: 'properties/:id',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN, UserRole.CL_USER]}>
                <PropertyDetailPage />
              </AuthGuard>
            ),
          },
          {
            path: 'contacts',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN, UserRole.CL_USER]}>
                <ContactListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'contacts/:id',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN, UserRole.CL_USER]}>
                <ContactDetailPage />
              </AuthGuard>
            ),
          },
          {
            path: 'apps',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <AppListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'service-groups',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <ServiceGroupListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'service-groups/new',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <ServiceGroupCreatePage />
              </AuthGuard>
            ),
          },
          {
            path: 'service-groups/:id',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <ServiceGroupDetailPage />
              </AuthGuard>
            ),
          },
          {
            // Back-compat: the broken standalone service-groups map was removed.
            // The unified map's groups mode replaces it.
            path: 'service-groups/map',
            element: <Navigate to="/map?mode=groups" replace />,
          },
          {
            path: 'availability-slots',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <AvailabilitySlotListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'financial',
            element: <AuthGuard roles={[UserRole.AM, UserRole.OP]} />,
            children: [
              { index: true, element: <Navigate to="/financial/entries" replace /> },
              { path: 'entries', element: <FinancialEntriesPage /> },
              { path: 'invoices', element: <InvoicesPage /> },
            ],
          },
          {
            // 031 — Agency financial surface (read-only). CL_USER is admitted at the
            // route level and gated in-page by the `view_financials` flag (backend
            // also enforces it); mirrors the /properties/new precedent.
            path: 'my-financial',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN, UserRole.CL_USER]}>
                <AgencyFinancialPage />
              </AuthGuard>
            ),
          },
          {
            path: 'inspectors',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <InspectorListPage />
              </AuthGuard>
            ),
          },
          {
            // Tenant LIST is platform-wide — backend `tenant.list` rejects
            // anything other than AM/OP. Letting CL_ADMIN through here would
            // render the page shell, fire the API call, and only then redirect
            // (the "brief flicker" the QA caught on 2026-04-20). Lock the
            // route to match the backend contract.
            path: 'tenants',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <TenantListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'tenants/:tenantId',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN]}>
                <TenantDetailPage />
              </AuthGuard>
            ),
          },
          {
            path: 'users',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <UserListPage />
              </AuthGuard>
            ),
          },
          {
            // Agency-visible surface: AM/OP run cross-agency, CL_ADMIN is scoped to
            // its own agency server-side. CL_USER is admitted at the route level and
            // gated in-page by the `view_financials` flag, mirroring /my-financial.
            path: 'reports',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN, UserRole.CL_USER]}>
                <ReportListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'service-types',
            element: (
              <AuthGuard roles={[UserRole.AM]}>
                <ServiceTypeListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'integrations',
            element: (
              <AuthGuard roles={[UserRole.AM]}>
                <IntegrationsPage />
              </AuthGuard>
            ),
          },
          {
            // Literal route declared before ':provider' so it is not captured as a slug.
            path: 'integrations/fy-api',
            element: (
              <AuthGuard roles={[UserRole.AM]}>
                <FyIntegrationPage />
              </AuthGuard>
            ),
          },
          {
            // Literal route declared before ':provider' so it is not captured as a slug.
            path: 'integrations/mail-bot',
            element: (
              <AuthGuard roles={[UserRole.AM]}>
                <MailBotIntegrationPage />
              </AuthGuard>
            ),
          },
          {
            path: 'integrations/:provider',
            element: (
              <AuthGuard roles={[UserRole.AM]}>
                <IntegrationDetailPage />
              </AuthGuard>
            ),
          },
          {
            path: 'pricing-rules',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <PricingRuleListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'service-regions',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <ServiceRegionListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'notification-templates',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <NotificationTemplateListPage />
              </AuthGuard>
            ),
          },
          {
            path: 'platform-settings',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP]}>
                <PlatformSettingsPage />
              </AuthGuard>
            ),
          },
          { path: 'settings', element: <Navigate to="/settings/account" replace /> },
          { path: 'settings/account', element: <AccountSettingsPage /> },
          { path: 'settings/security', element: <SecuritySettingsPage /> },
          {
            // CL_ADMIN audit read access shipped with feature 020 (closes
            // 011#GAP-002). Backend `ListAuditLogsUseCase` already serves
            // CL_ADMIN with tenant-scoped + PII-masked rows; the frontend
            // was lagging behind, hiding the page entirely for CL_ADMIN.
            // CL_USER stays out (backend returns 403).
            path: 'audit-logs',
            element: (
              <AuthGuard roles={[UserRole.AM, UserRole.OP, UserRole.CL_ADMIN]}>
                <AuditLogListPage />
              </AuthGuard>
            ),
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
  {
    path: '*',
    element: <NotFoundPage />,
    errorElement: <AppErrorBoundary />,
  },
];

export const router = createBrowserRouter(routes, {
  future: {
    v7_relativeSplatPath: true,
  },
});
