import type { FastifyInstance } from 'fastify';
import type { AppContainer } from './container';
import { metrics } from '../shared/infrastructure/metrics';
import { registerAuthRoutes } from '../modules/auth/interfaces/auth.routes';
import { registerTenantRoutes } from '../modules/tenant/interfaces/tenant.routes';
import { registerUserRoutes } from '../modules/user/interfaces/user.routes';
import { registerPropertyRoutes } from '../modules/property/interfaces/property.routes';
import { registerServiceTypeRoutes } from '../modules/service-type/interfaces/service-type.routes';
import { registerPricingRuleRoutes } from '../modules/pricing-rule/interfaces/pricing-rule.routes';
import { registerInspectorRoutes } from '../modules/inspector/interfaces/inspector.routes';
import { registerInspectorNoticeRoutes } from '../modules/inspector-notice/interfaces/inspector-notice.routes';
import { registerAppointmentRoutes } from '../modules/appointment/interfaces/appointment.routes';
import { registerServiceGroupRoutes } from '../modules/service-group/interfaces/service-group.routes';
import { registerMarketplaceRoutes } from '../modules/service-group/interfaces/marketplace.routes';
import { registerAuditRoutes } from '../modules/audit/interfaces/audit.routes';
import { registerAuditErasureRoutes } from '../modules/audit/interfaces/audit-erasure.routes';
import { registerAuditRetentionRoutes } from '../modules/audit/interfaces/audit-retention.routes';
import { registerRentalTenantPortalRoutes } from '../modules/rental-tenant-portal/interfaces/rental-tenant-portal.routes';
import { registerInspectorExecutionRoutes } from '../modules/inspector-execution/interfaces/inspector-execution.routes';
import { registerDayPlanRoutes } from '../modules/day-plan/interfaces/day-plan.routes';
import { registerExecutionDensityRoutes } from '../modules/inspector-execution/interfaces/execution-density.routes';
import { registerReportSyncRoutes } from '../modules/inspector-execution/interfaces/report-sync.routes';
import { registerPropertyFileRoutes } from '../modules/property-file/interfaces/property-file.routes';
import { registerInspectorDocumentRoutes } from '../modules/inspector-document/interfaces/inspector-document.routes';
import { registerPropertyIssueRoutes } from '../modules/property-file/interfaces/property-issue.routes';
import { registerLiveDayRoutes } from '../modules/live-day/interfaces/live-day.routes';
import { registerReliabilityRoutes } from '../modules/reliability/interfaces/reliability.routes';
import { registerInspectorProgramRoutes } from '../modules/inspector-program/interfaces/inspector-program.routes';
import { registerPlatformSettingsRoutes } from '../modules/platform-settings/interfaces/platform-settings.routes';
import { registerBillingRoutes } from '../modules/billing/interfaces/billing.routes';
import { registerReportRoutes } from '../modules/report/interfaces/report.routes';
import { registerNotificationRoutes } from '../modules/notification/interfaces/notification.routes';
import { registerDashboardRoutes } from '../modules/dashboard/interfaces/dashboard.routes';
import { registerServiceRegionRoutes } from '../modules/service-region/interfaces/service-region.routes';
import { registerContactRoutes } from '../modules/contact/interfaces/http/contact.routes';
import { registerAppCredentialRoutes } from '../modules/app-credential/interfaces/http/app-credential.routes';
import { registerIntegrationRoutes } from '../modules/integration/interfaces/http/integration.routes';
import { registerFyRoutes } from '../modules/fy/interfaces/fy.routes';

export async function registerRoutes(
  app: FastifyInstance,
  container: AppContainer,
): Promise<void> {
  // Register JWT key expiry gauge for metrics endpoint
  metrics.setJwtGaugeProvider(() => container.auth.jwtService.getPreviousKeyDaysRemaining());

  // Health check with DB connectivity
  app.get('/health', async (_request, reply) => {
    const timestamp = new Date().toISOString();
    try {
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('DB health check timeout')), 2000),
      );
      await Promise.race([
        container.prisma.$queryRaw`SELECT 1`,
        timeoutPromise,
      ]);
      return reply.status(200).send({
        status: 'ok',
        db: 'connected',
        timestamp,
      });
    } catch {
      return reply.status(503).send({
        status: 'degraded',
        db: 'disconnected',
        timestamp,
      });
    }
  });

  // Readiness probe — checks DB + queue readiness
  app.get('/ready', async (_request, reply) => {
    const timestamp = new Date().toISOString();
    const checks: Record<string, string> = {};

    try {
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('DB readiness check timeout')), 2000),
      );
      await Promise.race([
        container.prisma.$queryRaw`SELECT 1`,
        timeoutPromise,
      ]);
      checks.db = 'ready';
    } catch {
      checks.db = 'not_ready';
    }

    const allReady = Object.values(checks).every((v) => v === 'ready');
    return reply.status(allReady ? 200 : 503).send({
      status: allReady ? 'ready' : 'not_ready',
      checks,
      timestamp,
    });
  });
  // Metrics endpoint — no auth, intended for internal scraping
  app.get('/metrics', async (_request, reply) => {
    return reply.status(200).send(metrics.getSnapshot());
  });

  await registerAuthRoutes(app, container.auth);
  await registerTenantRoutes(app, container.tenant);
  await registerUserRoutes(app, container.user);
  await registerPropertyRoutes(app, container.property);
  await registerServiceTypeRoutes(app, container.serviceType);
  await registerPricingRuleRoutes(app, container.pricingRule);
  await registerInspectorRoutes(app, container.inspector);
  await registerInspectorNoticeRoutes(app, container.inspectorNotice);
  await registerAppointmentRoutes(app, container.appointment);
  await registerServiceGroupRoutes(app, container.serviceGroup);
  await registerMarketplaceRoutes(app, container.marketplace);
  await registerAuditRoutes(app, container.audit);
  await registerAuditErasureRoutes(app, container.auditErasure);
  await registerAuditRetentionRoutes(app, container.auditRetention);
  await registerRentalTenantPortalRoutes(app, container.rentalTenantPortal);
  await registerInspectorExecutionRoutes(app, container.inspectorExecution);
  await registerDayPlanRoutes(app, container.dayPlan);
  await registerExecutionDensityRoutes(app, container.executionDensity);
  await registerReportSyncRoutes(app, container.reportSync);
  await registerPropertyFileRoutes(app, container.propertyFile);
  await registerInspectorDocumentRoutes(app, container.inspectorDocument);
  await registerPropertyIssueRoutes(app, container.propertyIssue);
  await registerLiveDayRoutes(app, container.liveDay);
  await registerReliabilityRoutes(app, container.reliability);
  await registerInspectorProgramRoutes(app, container.inspectorProgram);
  await registerPlatformSettingsRoutes(app, container.platformSettings);
  await registerBillingRoutes(app, container.billing);
  await registerReportRoutes(app, container.report);
  await registerNotificationRoutes(app, container.notification);
  await registerDashboardRoutes(app, container.dashboard);
  await registerServiceRegionRoutes(app, container.serviceRegion);
  await registerContactRoutes(app, container.contact);
  await registerAppCredentialRoutes(app, container.appCredential);
  await registerIntegrationRoutes(app, container.integration);
  await registerFyRoutes(app, container.fy);
}
