import type { AuthContext } from '@properfy/shared';
import { PLATFORM_TIMEZONE } from '@properfy/shared';
import { getQueue, resolvePgBossSchema, assertQueueDbConsistency } from '../shared/infrastructure/queue';
import { withJobMetrics } from './with-job-metrics';
import { registerDayPlanPublishWorker } from './day-plan-publish.worker';
import type { PublishDayPlansUseCase } from '../modules/day-plan/application/use-cases/publish-day-plans.use-case';
import type { SendMorningEtaNoticesUseCase } from '../modules/tenant-eta/application/use-cases/send-morning-eta-notices.use-case';
import type { EvaluateTenantEtaUseCase, EvaluateTenantEtaJob } from '../modules/tenant-eta/application/use-cases/evaluate-tenant-eta.use-case';
import type { SweepTenantEtaDelaysUseCase } from '../modules/tenant-eta/application/use-cases/sweep-tenant-eta-delays.use-case';
import type { ComputeReliabilitySnapshotsUseCase } from '../modules/reliability/application/use-cases/compute-reliability-snapshots.use-case';
import type { EnsureTodaySnapshotUseCase } from '../modules/reliability/application/use-cases/ensure-today-snapshot.use-case';
import type { RunInspectorProgramDailyUseCase } from '../modules/inspector-program/application/use-cases/run-inspector-program-daily.use-case';
import type { IPlatformSettingsReader } from '../shared/domain/platform-settings';
import type { DeliverInspectorNoticeUseCase } from '../modules/inspector-notice/application/use-cases/deliver-inspector-notice.use-case';
import type { SweepUndeliveredInspectorNoticesUseCase } from '../modules/inspector-notice/application/use-cases/sweep-undelivered-inspector-notices.use-case';
import type { AutoArchiveInspectorNoticesUseCase } from '../modules/inspector-notice/application/use-cases/auto-archive-inspector-notices.use-case';
import type { ProcessReportJobUseCase } from '../modules/report/application/use-cases/process-report-job.use-case';
import type { SendNotificationUseCase } from '../modules/notification/application/use-cases/send-notification.use-case';
import type { PollRetryableNotificationsUseCase } from '../modules/notification/application/use-cases/poll-retryable-notifications.use-case';
import type { PollSmsDeliveryUseCase } from '../modules/notification/application/use-cases/poll-sms-delivery.use-case';
import type { DispatchRemindersUseCase } from '../modules/notification/application/use-cases/dispatch-reminders.use-case';
import type { DispatchEscalationsUseCase } from '../modules/notification/application/use-cases/dispatch-escalations.use-case';
import type { CleanupSessionsWorker } from '../modules/auth/infrastructure/workers/cleanup-sessions.worker';
import type { KeyExpiryCheckWorker } from '../modules/auth/infrastructure/workers/key-expiry-check.worker';
import type { ExpireFilesWorker } from '../modules/report/infrastructure/workers/expire-files.worker';
import type { PropertyFileRetentionWorker } from '../modules/property-file/infrastructure/workers/property-file-retention.worker';
import type { InspectorDocumentExpiryReminderWorker } from '../modules/inspector-document/infrastructure/workers/inspector-document-expiry-reminder.worker';
import type { GeocodeWorker } from '../modules/property/infrastructure/workers/geocode.worker';
import type { GeocodeRetryWorker } from '../modules/property/infrastructure/workers/geocode-retry.worker';
import type { AppointmentImportCommitWorker } from '../modules/appointment/infrastructure/workers/appointment-import-commit.worker';
import type { SweepAbandonedAppointmentImportsWorker } from '../modules/appointment/infrastructure/workers/sweep-abandoned-appointment-imports.worker';
import type { GenerateInvoiceFileWorker } from '../modules/billing/infrastructure/workers/generate-invoice-file.worker';
import type { ExpireTokensWorker } from '../modules/rental-tenant-portal/infrastructure/workers/expire-tokens.worker';
import type { NotifyStuckInspectionsWorker } from '../modules/inspector-execution/infrastructure/workers/notify-stuck.worker';
import type { SendCompletionRemindersUseCase } from '../modules/inspector-execution/application/use-cases/send-completion-reminders.use-case';
import type { AuditRetentionWorker } from '../modules/audit/infrastructure/workers/audit-retention.worker';
import type { RejectUnconfirmedWorker } from '../modules/appointment/infrastructure/workers/reject-unconfirmed.worker';
import type { CancelEmptyGroupsWorker } from '../modules/service-group/infrastructure/workers/cancel-empty-groups.worker';
import type { ExpireStaleOffersWorker } from '../modules/service-group/infrastructure/workers/expire-stale-offers.worker';
import type { AlertStuckReportSyncWorker } from '../modules/inspector-execution/infrastructure/workers/alert-stuck-report-sync.worker';
import type { Logger } from '../shared/infrastructure/logger';
import { DlqMonitor } from '../shared/infrastructure/dlq-monitor';
import { prisma } from '../shared/infrastructure/prisma';
import { TenantCronTick } from '../shared/application/tenant-cron-tick';
import { PrismaCronJobRunRepository } from '../shared/infrastructure/prisma-cron-job-run.repository';

// All cron schedules fire on Sydney wall-clock time (DST-aware). Note: auth.cleanup-sessions
// at 02:00 lands on the skipped hour once a year on DST start; pg-boss fires at the next valid
// tick, which is acceptable for cleanup.
const SYDNEY_TZ = { tz: PLATFORM_TIMEZONE };

export async function registerWorkers(
  processReportJobUseCase: ProcessReportJobUseCase,
  sendNotificationUseCase: SendNotificationUseCase,
  pollRetryableNotificationsUseCase: PollRetryableNotificationsUseCase,
  pollSmsDeliveryUseCase: PollSmsDeliveryUseCase,
  dispatchRemindersUseCase: DispatchRemindersUseCase,
  dispatchEscalationsUseCase: DispatchEscalationsUseCase,
  cleanupSessionsWorker: CleanupSessionsWorker,
  keyExpiryCheckWorker: KeyExpiryCheckWorker,
  expireFilesWorker: ExpireFilesWorker,
  geocodeWorker: GeocodeWorker,
  geocodeRetryWorker: GeocodeRetryWorker,
  appointmentImportCommitWorker: AppointmentImportCommitWorker,
  sweepAbandonedAppointmentImportsWorker: SweepAbandonedAppointmentImportsWorker,
  generateInvoiceFileWorker: GenerateInvoiceFileWorker,
  expireTokensWorker: ExpireTokensWorker,
  notifyStuckInspectionsWorker: NotifyStuckInspectionsWorker,
  auditRetentionWorker: AuditRetentionWorker,
  rejectUnconfirmedWorker: RejectUnconfirmedWorker,
  cancelEmptyGroupsWorker: CancelEmptyGroupsWorker,
  expireStaleOffersWorker: ExpireStaleOffersWorker,
  alertStuckReportSyncWorker: AlertStuckReportSyncWorker,
  deliverInspectorNoticeUseCase: DeliverInspectorNoticeUseCase,
  sweepUndeliveredInspectorNoticesUseCase: SweepUndeliveredInspectorNoticesUseCase,
  autoArchiveInspectorNoticesUseCase: AutoArchiveInspectorNoticesUseCase,
  sendCompletionRemindersUseCase: SendCompletionRemindersUseCase,
  publishDayPlansUseCase: PublishDayPlansUseCase,
  sendMorningEtaNoticesUseCase: SendMorningEtaNoticesUseCase,
  evaluateTenantEtaUseCase: EvaluateTenantEtaUseCase,
  sweepTenantEtaDelaysUseCase: SweepTenantEtaDelaysUseCase,
  tenantEtaSettingsReader: IPlatformSettingsReader,
  propertyFileRetentionWorker: PropertyFileRetentionWorker,
  inspectorDocumentExpiryReminderWorker: InspectorDocumentExpiryReminderWorker,
  computeReliabilitySnapshotsUseCase: ComputeReliabilitySnapshotsUseCase,
  ensureTodaySnapshotUseCase: EnsureTodaySnapshotUseCase,
  runInspectorProgramDailyUseCase: RunInspectorProgramDailyUseCase,
  logger: Logger,
): Promise<void> {
  // Guard against the misconfiguration where this process consumes jobs from one
  // database but reads/writes entities in another (silent no-op jobs).
  assertQueueDbConsistency(logger);

  const boss = await getQueue();

  // One-time cleanup: the 45-day overdue auto-cancel feature was removed. Its pg-boss
  // schedule row is upserted by name and persists per-environment, so removing the
  // schedule() call alone would leave the stale cron queuing a worker-less job.
  // Unschedule it on boot — a no-op once the row is gone.
  await boss.unschedule('appointment.cancel-overdue');

  await boss.work('report.generate', withJobMetrics('report.generate', async (job) => {
    const { reportId } = job.data as { reportId: string };
    logger.info({ reportId, jobId: job.id }, 'Processing report.generate job');
    await processReportJobUseCase.execute(reportId);
  }));

  await boss.work('notification.send', withJobMetrics('notification.send', async (job) => {
    const { notificationId } = job.data as { notificationId: string };
    logger.info({ notificationId, jobId: job.id }, 'Processing notification.send job');
    await sendNotificationUseCase.execute({ notificationId });
  }));
  logger.info({}, 'worker.notification_send.registered');

  // notification.retry-poll is the SOLE retry motor for failed/pending notifications.
  // SendNotificationUseCase sets notification.nextRetryAt in the DB on transient failure;
  // this cron (every 5 min) polls for due rows and re-enqueues them as notification.send jobs.
  // There is NO competing self-reschedule mechanism — this cron is authoritative.
  await boss.schedule('notification.retry-poll', '*/5 * * * *', {}, SYDNEY_TZ);
  await boss.work('notification.retry-poll', withJobMetrics('notification.retry-poll', async (job) => {
    logger.info({ jobId: job.id }, 'Processing notification.retry-poll job');
    const result = await pollRetryableNotificationsUseCase.execute();
    logger.info(
      {
        jobId: job.id,
        enqueuedCount: result.enqueuedCount,
        stuckReenqueuedCount: result.stuckReenqueuedCount,
        stuckFailedCount: result.stuckFailedCount,
      },
      'Retry poll completed',
    );
  }));

  // Delivery-receipt reconciliation: the MobileMessage webhook is best-effort, so
  // this cron sweeps SENT SMS rows (10min–72h old) and polls the provider for the
  // authoritative status (GET /v1/messages).
  await boss.schedule('notification.sms-delivery-poll', '*/10 * * * *', {}, SYDNEY_TZ);
  await boss.work('notification.sms-delivery-poll', withJobMetrics('notification.sms-delivery-poll', async (job) => {
    logger.info({ jobId: job.id }, 'Processing notification.sms-delivery-poll job');
    const result = await pollSmsDeliveryUseCase.execute(new Date());
    logger.info(
      { jobId: job.id, delivered: result.delivered, failed: result.failed, unchanged: result.unchanged, errors: result.errors },
      'SMS delivery poll completed',
    );
  }));

  // Per-agency civil-day jobs run as HOURLY ticks: each tick claims the
  // agencies whose local wall-clock has reached the target hour (exactly once
  // per agency-local day via the cron_job_runs PK; `>=` gives same-day
  // catch-up after missed ticks and DST-skipped hours) and fans the use case
  // out per timezone group. `boss.schedule` upserts by name, so redeploys
  // replace the old daily Sydney cron under the same queue name.
  const cronJobRunRepo = new PrismaCronJobRunRepository(prisma);
  const tenantCronTick = new TenantCronTick(
    () =>
      prisma.tenant.findMany({
        where: { status: 'ACTIVE', deleted_at: null },
        select: { id: true, timezone: true },
      }),
    cronJobRunRepo,
  );

  await boss.schedule('notification.dispatch-reminders', '0 * * * *', {}, SYDNEY_TZ);
  await boss.work('notification.dispatch-reminders', withJobMetrics('notification.dispatch-reminders', async (job) => {
    // 18:00 agency-local. runDue releases a failed group's claims and rethrows
    // so the pg-boss retry re-claims exactly the unserved groups.
    let dispatched = 0;
    let skipped = 0;
    const groups = await tenantCronTick.runDue('notification.dispatch-reminders', 18, async (group) => {
      const result = await dispatchRemindersUseCase.execute(new Date(), {
        timezone: group.timezone,
        todayCivil: group.todayCivil,
        tenantIds: group.tenantIds,
      });
      dispatched += result.dispatched;
      skipped += result.skipped;
    });
    if (groups.length > 0) {
      logger.info({ jobId: job.id, groups: groups.length, dispatched, skipped }, 'Dispatch reminders completed');
    }
  }));

  await boss.schedule('notification.dispatch-escalations', '0 * * * *', {}, SYDNEY_TZ);
  await boss.work('notification.dispatch-escalations', withJobMetrics('notification.dispatch-escalations', async (job) => {
    // 18:00 agency-local.
    let pmEscalations = 0;
    let smsAlerts = 0;
    let skipped = 0;
    const groups = await tenantCronTick.runDue('notification.dispatch-escalations', 18, async (group) => {
      const result = await dispatchEscalationsUseCase.execute(new Date(), {
        timezone: group.timezone,
        todayCivil: group.todayCivil,
        tenantIds: group.tenantIds,
      });
      pmEscalations += result.pmEscalations;
      smsAlerts += result.smsAlerts;
      skipped += result.skipped;
    });
    if (groups.length > 0) {
      logger.info({ jobId: job.id, groups: groups.length, pmEscalations, smsAlerts, skipped }, 'Dispatch escalations completed');
    }
  }));

  await boss.schedule('auth.cleanup-sessions', '0 2 * * *', {}, SYDNEY_TZ);
  await boss.work('auth.cleanup-sessions', withJobMetrics('auth.cleanup-sessions', async (job) => {
    logger.info({ jobId: job.id }, 'Processing auth.cleanup-sessions job');
    const result = await cleanupSessionsWorker.execute();
    logger.info({ jobId: job.id, deletedCount: result.deletedCount }, 'Session cleanup completed');
  }));

  await boss.schedule('auth.check-key-expiry', '0 3 * * *', {}, SYDNEY_TZ);
  await boss.work('auth.check-key-expiry', withJobMetrics('auth.check-key-expiry', async (job) => {
    logger.info({ jobId: job.id }, 'Processing auth.check-key-expiry job');
    const result = keyExpiryCheckWorker.execute();
    logger.info({ jobId: job.id, daysRemaining: result.daysRemaining, level: result.level }, 'Key expiry check completed');
  }));

  await boss.schedule('report.expire-files', '0 3 * * *', {}, SYDNEY_TZ);
  await boss.work('report.expire-files', withJobMetrics('report.expire-files', async (job) => {
    logger.info({ jobId: job.id }, 'Processing report.expire-files job');
    const result = await expireFilesWorker.execute();
    logger.info({ jobId: job.id, expiredCount: result.expiredCount }, 'Report file expiry completed');
  }));

  // F10 daily retention sweep: purge soft-deleted / over-retention / orphaned
  // PENDING property-file objects from storage. 04:00 Sydney (after audit.retention).
  await boss.schedule('property-file.retention', '0 4 * * *', {}, SYDNEY_TZ);
  await boss.work('property-file.retention', withJobMetrics('property-file.retention', async (job) => {
    logger.info({ jobId: job.id }, 'Processing property-file.retention job');
    const result = await propertyFileRetentionWorker.execute();
    logger.info({ jobId: job.id, ...result }, 'Property file retention completed');
  }));

  // D-#27: daily inspector-document expiry reminder (30 days before) + lapse ops signal.
  await boss.schedule('inspector-document.expiry-reminder', '10 4 * * *', {}, SYDNEY_TZ);
  await boss.work('inspector-document.expiry-reminder', withJobMetrics('inspector-document.expiry-reminder', async (job) => {
    logger.info({ jobId: job.id }, 'Processing inspector-document.expiry-reminder job');
    const result = await inspectorDocumentExpiryReminderWorker.execute();
    logger.info({ jobId: job.id, ...result }, 'Inspector document expiry reminder completed');
  }));

  await boss.work('property.geocode', withJobMetrics('property.geocode', async (job) => {
    const { propertyId } = job.data as { propertyId: string };
    logger.info({ propertyId, jobId: job.id }, 'Processing property.geocode job');
    await geocodeWorker.execute({ propertyId });
  }));

  // Every 15 min: re-enqueues FAILED (24h cool-off) AND self-heals stale PENDING properties
  // whose enqueue was lost. The frequent cadence keeps a lost-enqueue property's wait bounded.
  await boss.schedule('property.geocode-retry', '*/15 * * * *', {}, SYDNEY_TZ);
  await boss.work('property.geocode-retry', withJobMetrics('property.geocode-retry', async (job) => {
    logger.info({ jobId: job.id }, 'Processing property.geocode-retry job');
    const result = await geocodeRetryWorker.execute();
    logger.info({ jobId: job.id, reenqueuedCount: result.reenqueuedCount, pendingReenqueuedCount: result.pendingReenqueuedCount, failedGeocodingCount: result.failedGeocodingCount }, 'Geocode retry sweep completed');
  }));

  await boss.work('appointment.import.commit', withJobMetrics('appointment.import.commit', async (job) => {
    const { importId, actor } = job.data as {
      importId: string; actor: AuthContext;
    };
    logger.info({ importId, jobId: job.id }, 'Processing appointment.import.commit job');
    await appointmentImportCommitWorker.execute({ importId, actor });
  }));

  // Sweep abandoned appointment-import previews (never committed) — hourly
  await boss.schedule('appointment.import.sweep-abandoned', '0 * * * *', {}, SYDNEY_TZ);
  await boss.work('appointment.import.sweep-abandoned', withJobMetrics('appointment.import.sweep-abandoned', async (job) => {
    logger.info({ jobId: job.id }, 'Processing appointment.import.sweep-abandoned job');
    const result = await sweepAbandonedAppointmentImportsWorker.execute();
    logger.info({ jobId: job.id, sweptCount: result.sweptCount }, 'Abandoned appointment-import sweep completed');
  }));

  await boss.work('billing.generate-invoice-file', withJobMetrics('billing.generate-invoice-file', async (job) => {
    const { invoiceId } = job.data as { invoiceId: string };
    logger.info({ invoiceId, jobId: job.id }, 'Processing billing.generate-invoice-file job');
    await generateInvoiceFileWorker.execute({ invoiceId });
  }));

  await boss.schedule('rental-tenant-portal.expire-tokens', '*/15 * * * *', {}, SYDNEY_TZ);
  await boss.work('rental-tenant-portal.expire-tokens', withJobMetrics('rental-tenant-portal.expire-tokens', async (job) => {
    logger.info({ jobId: job.id }, 'Processing rental-tenant-portal.expire-tokens job');
    const result = await expireTokensWorker.execute();
    logger.info({ jobId: job.id, expiredCount: result.expiredCount }, 'Token expiry completed');
  }));

  await boss.schedule('inspection-execution.notify-not-started', '0 * * * *', {}, SYDNEY_TZ);
  await boss.work('inspection-execution.notify-not-started', withJobMetrics('inspection-execution.notify-not-started', async (job) => {
    logger.info({ jobId: job.id }, 'Processing inspection-execution.notify-not-started job');
    const result = await notifyStuckInspectionsWorker.execute();
    logger.info({ jobId: job.id, notifiedCount: result.notifiedCount }, 'Stuck inspection alerts completed');
  }));

  // F03 03.16: nudge inspectors whose job window closed today without a check-out.
  await boss.schedule('inspection-execution.completion-reminder', '*/15 * * * *', {}, SYDNEY_TZ);
  await boss.work('inspection-execution.completion-reminder', withJobMetrics('inspection-execution.completion-reminder', async (job) => {
    logger.info({ jobId: job.id }, 'Processing inspection-execution.completion-reminder job');
    const result = await sendCompletionRemindersUseCase.execute();
    logger.info({ jobId: job.id, ...result }, 'Completion reminders completed');
  }));

  // Audit log retention — daily at 03:30 Sydney (off-peak)
  await boss.schedule('audit.retention', '30 3 * * *', {}, SYDNEY_TZ);
  await boss.work('audit.retention', withJobMetrics('audit.retention', async (job) => {
    logger.info({ jobId: job.id }, 'Processing audit.retention job');
    // Piggyback: prune claimed cron_job_runs rows past any conceivable rerun
    // window (the per-tenant tick dedupe only needs the current local date).
    await prisma.$executeRaw`DELETE FROM "cron_job_runs" WHERE "created_at" < now() - interval '60 days'`;
    const result = await auditRetentionWorker.execute();
    logger.info(
      {
        jobId: job.id,
        movedCount: result.movedCount,
        preservedCount: result.preservedCount,
        hardDeletedCount: result.hardDeletedCount,
        skippedInProgressCount: result.skippedInProgressCount,
        rentalTenantPortalMovedCount: result.rentalTenantPortalMovedCount,
        erroredCount: result.erroredCount,
      },
      'Audit retention sweep completed',
    );
  }));

  // Reject unconfirmed appointments — 19:00 agency-local via the hourly tick.
  await boss.schedule('appointment.reject-unconfirmed', '0 * * * *', {}, SYDNEY_TZ);
  await boss.work('appointment.reject-unconfirmed', withJobMetrics('appointment.reject-unconfirmed', async (job) => {
    let rejectedCount = 0;
    let groupsClosedCount = 0;
    let groupsUpdatedCount = 0;
    const groups = await tenantCronTick.runDue('appointment.reject-unconfirmed', 19, async (group) => {
      const result = await rejectUnconfirmedWorker.execute({
        timezone: group.timezone,
        todayCivil: group.todayCivil,
        tenantIds: group.tenantIds,
      });
      rejectedCount += result.rejectedCount;
      groupsClosedCount += result.groupsClosedCount;
      groupsUpdatedCount += result.groupsUpdatedCount;
    });
    if (groups.length > 0) {
      logger.info(
        { jobId: job.id, groups: groups.length, rejectedCount, groupsClosedCount, groupsUpdatedCount },
        'Unconfirmed appointment rejection completed',
      );
    }
  }));

  // Backstop sweep for released groups left with nothing to execute. Runs after the
  // overdue sweep, though order is not load-bearing: cancellations made above already
  // reach the empty-group subscriber synchronously.
  await boss.schedule('service-group.cancel-empty', '20 0 * * *', {}, SYDNEY_TZ);
  await boss.work('service-group.cancel-empty', withJobMetrics('service-group.cancel-empty', async (job) => {
    logger.info({ jobId: job.id }, 'Processing service-group.cancel-empty job');
    const result = await cancelEmptyGroupsWorker.execute();
    logger.info(
      {
        jobId: job.id,
        checkedCount: result.checkedCount,
        cancelledCount: result.cancelledCount,
        failedCount: result.failedCount,
      },
      'Empty service group sweep completed',
    );
  }));

  // Opt-in stale-offer cleanup (C8 #22/#25). Hides PUBLISHED marketplace offers whose
  // Sydney date/window has elapsed unaccepted and emails the operational team. Gated by
  // the `offerExpiry` platform setting (default off) — a NO-OP until an AM/OP enables it.
  // Runs after the empty-group sweep; never touches the member appointments.
  await boss.schedule('service-group.expire-offers', '35 0 * * *', {}, SYDNEY_TZ);
  await boss.work('service-group.expire-offers', withJobMetrics('service-group.expire-offers', async (job) => {
    logger.info({ jobId: job.id }, 'Processing service-group.expire-offers job');
    const result = await expireStaleOffersWorker.execute();
    logger.info(
      {
        jobId: job.id,
        enabled: result.enabled,
        checkedCount: result.checkedCount,
        hiddenCount: result.hiddenCount,
        failedCount: result.failedCount,
      },
      'Stale-offer sweep completed',
    );
  }));

  // Report-sync QA sweep (#8). Every 20 min: alerts the ops team once per DONE job whose
  // external report has been awaiting sync past `reportSync.alertThresholdHours`. Gated by
  // `reportSync.alertEnabled` (on by default). Never touches an appointment's status.
  await boss.schedule('report-sync.alert-stuck', '*/20 * * * *', {}, SYDNEY_TZ);
  await boss.work('report-sync.alert-stuck', withJobMetrics('report-sync.alert-stuck', async (job) => {
    logger.info({ jobId: job.id }, 'Processing report-sync.alert-stuck job');
    const result = await alertStuckReportSyncWorker.execute();
    logger.info(
      {
        jobId: job.id,
        enabled: result.enabled,
        checkedCount: result.checkedCount,
        alertedCount: result.alertedCount,
        failedCount: result.failedCount,
      },
      'Report-sync QA sweep completed',
    );
  }));

  // Inspector notices (F02-1): deliver (enqueued on publish + by the sweep), the 5-min
  // safety sweep, and the daily retention/auto-archive job.
  await boss.work('inspector-notice.deliver', withJobMetrics('inspector-notice.deliver', async (job) => {
    const { noticeId } = job.data as { noticeId: string };
    logger.info({ noticeId, jobId: job.id }, 'Processing inspector-notice.deliver job');
    await deliverInspectorNoticeUseCase.execute({ noticeId });
  }));

  await boss.schedule('inspector-notice.delivery-sweep', '*/5 * * * *', {}, SYDNEY_TZ);
  await boss.work('inspector-notice.delivery-sweep', withJobMetrics('inspector-notice.delivery-sweep', async (job) => {
    logger.info({ jobId: job.id }, 'Processing inspector-notice.delivery-sweep job');
    await sweepUndeliveredInspectorNoticesUseCase.execute();
  }));

  // After audit.retention (03:30) to spread the nightly load.
  await boss.schedule('inspector-notice.auto-archive', '45 3 * * *', {}, SYDNEY_TZ);
  await boss.work('inspector-notice.auto-archive', withJobMetrics('inspector-notice.auto-archive', async (job) => {
    logger.info({ jobId: job.id }, 'Processing inspector-notice.auto-archive job');
    await autoArchiveInspectorNoticesUseCase.execute();
  }));

  // Day-plan auto-publish at 19:30 local (contract 00.A2): singleton, T-1-gated,
  // sequential within a budget, with continuation. Kill switch DAY_PLAN_PUBLISH_ENABLED.
  await registerDayPlanPublishWorker(boss, {
    tenantCronTick,
    cronJobRunRepo,
    publishDayPlans: publishDayPlansUseCase,
    logger,
  });

  // F06-2 tenant arrival notices. Morning tick 07:00 local (cutoff 09:00 handled
  // in the use case); on-demand evaluate (check-out / can't-do / late-notice);
  // 30-min delay sweep (singleton). enabled-gated so a disabled feature spends no
  // claim and lists no plans.
  await boss.schedule('tenant-eta.morning', '0 * * * *', {}, SYDNEY_TZ);
  await boss.work('tenant-eta.morning', withJobMetrics('tenant-eta.morning', async (job) => {
    const settings = await tenantEtaSettingsReader.get('tenantEtaNotices');
    if (!settings.enabled) return;
    const groups = await tenantCronTick.runDue('tenant-eta.morning', settings.morningHour, async (group) => {
      await sendMorningEtaNoticesUseCase.execute(group);
    });
    if (groups.length > 0) {
      logger.info({ jobId: job.id, groups: groups.length }, 'Tenant ETA morning completed');
    }
  }));

  await boss.work('tenant-eta.evaluate', withJobMetrics('tenant-eta.evaluate', async (job) => {
    await evaluateTenantEtaUseCase.execute(job.data as unknown as EvaluateTenantEtaJob);
  }));

  await boss.schedule('tenant-eta.sweep-delays', '*/30 * * * *', {}, SYDNEY_TZ);
  await boss.work(
    'tenant-eta.sweep-delays',
    { teamSize: 1, teamConcurrency: 1 },
    withJobMetrics('tenant-eta.sweep-delays', async () => {
      const settings = await tenantEtaSettingsReader.get('tenantEtaNotices');
      if (!settings.enabled) return;
      await sweepTenantEtaDelaysUseCase.execute();
    }),
  );

  // DLQ monitor — alert on accumulated failed jobs
  const dlqMonitor = new DlqMonitor(prisma, logger, { threshold: 10, schema: resolvePgBossSchema() });
  await boss.schedule('system.dlq-monitor', '*/5 * * * *', {}, SYDNEY_TZ);
  await boss.work('system.dlq-monitor', withJobMetrics('system.dlq-monitor', async (job) => {
    logger.info({ jobId: job.id }, 'Processing system.dlq-monitor job');
    const result = await dlqMonitor.execute();
    logger.info({ jobId: job.id, alertedQueues: result.alertedQueues }, 'DLQ monitor completed');
  }));

  // Reliability snapshot (F07-2): daily compute at 04:15 Sydney — after audit.retention
  // (03:30), and outside the DST 02:00–03:00 skip. One
  // machine runs it (teamSize/teamConcurrency 1); a transaction advisory lock serializes
  // it against any settings-triggered recompute.
  await boss.schedule('reliability.compute-snapshots', '15 4 * * *', {}, SYDNEY_TZ);
  await boss.work(
    'reliability.compute-snapshots',
    { teamSize: 1, teamConcurrency: 1 },
    withJobMetrics('reliability.compute-snapshots', async (job) => {
      const trigger = (job.data as { trigger?: 'SCHEDULED' | 'SETTINGS_CHANGED' | 'BACKFILL' }).trigger ?? 'SCHEDULED';
      // The use case logs reliability.snapshots_failed and rethrows (pg-boss retries);
      // pass the attempt so the alert carries the retry count (L-F07-02).
      const retryCount = (job as { retryCount?: number }).retryCount ?? 0;
      await computeReliabilitySnapshotsUseCase.execute({ trigger, attempt: retryCount + 1 });
    }),
  );

  // Hourly reinforcement 05:00–12:00 Sydney: re-enqueues a missed/failed 04:15 run and an
  // overdue weight recompute (L-F07-02 / L-F07-10). No singletonKey — the lock and the
  // compute's idempotency make a duplicate harmless.
  await boss.schedule('reliability.ensure-today', '0 5-12 * * *', {}, SYDNEY_TZ);
  await boss.work(
    'reliability.ensure-today',
    withJobMetrics('reliability.ensure-today', async () => {
      await ensureTodaySnapshotUseCase.execute();
    }),
  );

  // Inspector program daily job (F08-1): one schedule at 04:45 Sydney that closes
  // ended goal periods, creates rewards, and enqueues the 08:00 message run on the
  // same queue (L-F08-01). The trigger distinguishes compute vs. messages; the kill
  // switch leaves the queue unscheduled for rollback.
  if (process.env.INSPECTOR_PROGRAM_JOBS_ENABLED !== 'false') {
    await boss.schedule('inspector-program.daily', '45 4 * * *', {}, SYDNEY_TZ);
    await boss.work(
      'inspector-program.daily',
      withJobMetrics('inspector-program.daily', async (job) => {
        const trigger = (job.data as { trigger?: 'SCHEDULED' | 'STARTUP' | 'MESSAGES' }).trigger ?? 'SCHEDULED';
        await runInspectorProgramDailyUseCase.execute({ trigger, now: new Date() });
      }),
    );
  } else {
    await boss.unschedule('inspector-program.daily');
  }

  logger.info('pg-boss workers registered: report.generate, report.expire-files, notification.send, notification.retry-poll, notification.sms-delivery-poll, notification.dispatch-reminders, notification.dispatch-escalations, auth.cleanup-sessions, auth.check-key-expiry, property.geocode, property.geocode-retry, appointment.import.commit, appointment.import.sweep-abandoned, billing.generate-invoice-file, rental-tenant-portal.expire-tokens, inspection-execution.notify-not-started, inspection-execution.completion-reminder, audit.retention, appointment.reject-unconfirmed, service-group.cancel-empty, service-group.expire-offers, report-sync.alert-stuck, inspector-notice.deliver, inspector-notice.delivery-sweep, inspector-notice.auto-archive, day-plan.publish, tenant-eta.morning, tenant-eta.evaluate, tenant-eta.sweep-delays, system.dlq-monitor, reliability.compute-snapshots, reliability.ensure-today, inspector-program.daily');

  // On startup: backfill today's reliability snapshot if it is missing (F07-2).
  try {
    const outcome = await ensureTodaySnapshotUseCase.execute();
    logger.info({ outcome }, 'reliability.ensure-today backfill checked on startup');
  } catch (err) {
    logger.error({ err }, 'reliability.ensure-today backfill failed on startup');
  }

  // On startup: catch up any overdue goal-period closures (F08-1). The singletonKey
  // coalesces with the scheduled run, and the use case no-ops when nothing is pending.
  if (process.env.INSPECTOR_PROGRAM_JOBS_ENABLED !== 'false') {
    try {
      await boss.send('inspector-program.daily', { trigger: 'STARTUP' }, { singletonKey: 'inspector-program.daily' });
    } catch (err) {
      logger.error({ err }, 'inspector-program.daily startup enqueue failed');
    }
  }

  // On startup: re-enqueue geocoding for all PENDING/FAILED properties that have no coordinates
  const pendingProperties = await prisma.property.findMany({
    where: {
      geocoding_status: { in: ['PENDING', 'FAILED'] },
      lat: null,
      deleted_at: null,
    },
    select: { id: true },
  });
  if (pendingProperties.length > 0) {
    let enqueued = 0;
    for (const p of pendingProperties) {
      try {
        await boss.send('property.geocode', { propertyId: p.id }, { retryLimit: 3, retryBackoff: true });
        enqueued++;
      } catch {
        // Skip if already enqueued
      }
    }
    logger.info({ total: pendingProperties.length, enqueued }, 'Re-enqueued geocoding for properties with pending/failed status');
  }
}
