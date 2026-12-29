import Fastify from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { registerPlugins } from './plugins';
import { registerRoutes } from './routes';
import { createContainer } from './container';
import { registerErrorHandler } from '../shared/interfaces/error-handler';
import { validateEnv, getEnv } from './env';
import { runWithRequestContext } from '../shared/infrastructure/request-context';
import { requestContextMixin } from '../shared/infrastructure/logger-mixin';
import { checkMandatoryTemplates, syncPlatformTemplates } from '../shared/infrastructure/template-startup-check';
import { startMetricsServer } from '../shared/infrastructure/metrics-server';
import { setDlqProvider } from '../shared/infrastructure/prometheus';
import { resolvePgBossSchema } from '../shared/infrastructure/queue';
import { initTracing, shutdownTracing } from '../shared/infrastructure/otel';

const SHUTDOWN_TIMEOUT_MS = 30_000;

interface ShutdownLogger {
  info(obj: Record<string, unknown>, msg: string): void;
  error(obj: unknown, msg?: string): void;
}

interface ShutdownApp {
  close(): Promise<void>;
}

export function createShutdownHandler(
  app: ShutdownApp,
  logger: ShutdownLogger,
  enableQueue: boolean,
  onBeforeExit?: () => Promise<void>,
) {
  return async (signal: string) => {
    logger.info({ signal }, 'Shutdown signal received, draining...');
    const timer = setTimeout(() => {
      logger.error({ signal }, 'Shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    try {
      await app.close();
      if (enableQueue) {
        const { stopQueue } = await import('../shared/infrastructure/queue.js');
        await stopQueue();
      }
      // Flush any buffered spans before the process exits (no-op when tracing off).
      if (onBeforeExit) await onBeforeExit();
    } catch (err) {
      logger.error(err, 'Error during shutdown');
    } finally {
      clearTimeout(timer);
      process.exit(0);
    }
  };
}

async function createApp() {
  const env = getEnv();
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      base: {
        service: 'properfy-api',
        env: env.NODE_ENV,
      },
      // Stamp request_id (+ tenant_id/user_id) on every log line emitted inside
      // a request's or job's AsyncLocalStorage context — HTTP and workers alike.
      mixin: requestContextMixin,
      serializers: {
        req(request) {
          return {
            method: request.method,
            url: request.url,
            hostname: request.hostname,
            remoteAddress: request.ip,
          };
        },
      },
    },
    requestIdHeader: 'x-request-id',
    genReqId: () => crypto.randomUUID(),
  }).withTypeProvider<ZodTypeProvider>();

  await registerPlugins(app);
  registerErrorHandler(app);

  // Propagate requestId via AsyncLocalStorage for use cases and workers
  app.addHook('onRequest', (request, _reply, done) => {
    const requestId = request.id as string;
    runWithRequestContext({ requestId }, () => {
      done();
    });
  });

  const container = createContainer(app.log);
  await registerRoutes(app, container);

  return { app, container };
}

export async function buildApp() {
  // Ensure env is validated (idempotent if already called)
  validateEnv();
  const { app } = await createApp();
  return app;
}

async function start() {
  // Start the OpenTelemetry SDK BEFORE anything it must instrument — the Prisma
  // client is created inside createApp()/createContainer(), and PrismaInstrumentation
  // taps the engine at init. No-op unless OTEL_EXPORTER_OTLP_ENDPOINT is set.
  initTracing();

  const { app, container } = await createApp();

  const env = getEnv();
  if (env.ENABLE_JOB_QUEUE === 'true') {
    const { registerWorkers } = await import('./workers.js');
    await registerWorkers(
      container.processReportJobUseCase,
      container.notification.sendNotificationUseCase,
      container.notification.pollRetryableNotificationsUseCase,
      container.notification.pollSmsDeliveryUseCase,
      container.notification.dispatchRemindersUseCase,
      container.notification.dispatchEscalationsUseCase,
      container.cleanupSessionsWorker,
      container.keyExpiryCheckWorker,
      container.expireFilesWorker,
      container.geocodeWorker,
      container.geocodeRetryWorker,
      container.appointmentImportCommitWorker,
      container.sweepAbandonedAppointmentImportsWorker,
      container.generateInvoiceFileWorker,
      container.expireTokensWorker,
      container.notifyStuckInspectionsWorker,
      container.auditRetentionWorker,
      container.rejectUnconfirmedWorker,
      container.cancelEmptyGroupsWorker,
      container.expireStaleOffersWorker,
      container.alertStuckReportSyncWorker,
      container.inspectorNotice.deliverInspectorNoticeUseCase,
      container.inspectorNotice.sweepUndeliveredInspectorNoticesUseCase,
      container.inspectorNotice.autoArchiveInspectorNoticesUseCase,
      container.sendCompletionRemindersUseCase,
      container.publishDayPlansUseCase,
      container.tenantEta.sendMorningEtaNoticesUseCase,
      container.tenantEta.evaluateTenantEtaUseCase,
      container.tenantEta.sweepTenantEtaDelaysUseCase,
      container.tenantEta.settingsReader,
      container.propertyFileRetentionWorker,
      container.inspectorDocumentExpiryReminderWorker,
      container.reliability.computeSnapshotsUseCase,
      container.reliability.ensureTodaySnapshotUseCase,
      container.inspectorProgram.runDailyUseCase,
      app.log,
    );
  }

  // Sync platform-default templates with the code catalog (guarded: human
  // edits are never overwritten), then check mandatory coverage (non-blocking).
  await syncPlatformTemplates(app.log);
  await checkMandatoryTemplates(app.log);

  try {
    await app.listen({ port: env.PORT, host: '0.0.0.0' });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }

  // Private Prometheus endpoint (Fly managed Prometheus scrapes it over 6PN).
  // Started only when METRICS_PORT is set; the DLQ gauge reads pg-boss at scrape.
  if (env.METRICS_PORT) {
    // Resolve the schema the SAME way pg-boss does (env override or derived
    // default) — reading env.PGBOSS_SCHEMA raw would query "undefined".job when
    // the var is unset (the documented fallback) and silently zero the gauge.
    const pgbossSchema = resolvePgBossSchema();
    setDlqProvider(async () => {
      try {
        const rows = await container.prisma.$queryRawUnsafe<{ c: number }[]>(
          `SELECT count(*)::int AS c FROM "${pgbossSchema}".job WHERE state = 'failed'`,
        );
        return rows[0]?.c ?? 0;
      } catch {
        return null;
      }
    });
    startMetricsServer({ port: env.METRICS_PORT, logger: app.log });
  }

  const shutdown = createShutdownHandler(
    app,
    app.log,
    env.ENABLE_JOB_QUEUE === 'true',
    shutdownTracing,
  );
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

// Only start server when running directly (not in tests)
if (process.env['NODE_ENV'] !== 'test') {
  validateEnv();
  void start();
}
