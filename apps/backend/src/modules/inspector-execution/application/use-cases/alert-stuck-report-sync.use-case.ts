import type { Clock } from '../../../../shared/domain/clock';
import { SystemClock } from '../../../../shared/domain/clock';
import type { IPlatformSettingsReader } from '../../../../shared/domain/platform-settings';
import type { Logger } from '../../../../shared/infrastructure/logger';
import type { IInspectionExecutionRepository } from '../../domain/inspection-execution.repository';
import type { IReportSyncReader } from '../../domain/report-sync.reader';
import type { INotifyReportSyncStuckService } from '../../domain/notify-report-sync-stuck.service';

export interface AlertStuckReportSyncOutput {
  /** Whether the QA alert ran (false when `reportSync.alertEnabled` is off). */
  enabled: boolean;
  /** Awaiting-sync jobs past the threshold that were examined. */
  checkedCount: number;
  /** Jobs this run alerted the ops team about (claimed the alert marker). */
  alertedCount: number;
  /** Jobs that threw while being alerted — logged, never fatal. */
  failedCount: number;
}

/**
 * QA sweep for external reports stuck "awaiting sync" (#8, US2 / D4). Finds every
 * execution still awaiting sync whose marker is older than `reportSync.alertThresholdHours`
 * and not yet alerted, claims the alert (optimistic `report_sync_alerted_at`), and emails
 * the ops team ONCE per job. Gated by `reportSync.alertEnabled`; a disabled run is a pure
 * NO-OP, while the per-job marker and the ops list keep working.
 *
 * Mirrors {@link ExpireStaleOffersUseCase}: per-row, best-effort, never cancels or rejects
 * any appointment (the overdue auto-cancel stays removed — this sweep has no appointment
 * write at all).
 */
export class AlertStuckReportSyncUseCase {
  constructor(
    private readonly reader: IReportSyncReader,
    private readonly executionRepo: IInspectionExecutionRepository,
    private readonly settingsReader: IPlatformSettingsReader,
    private readonly notifyService: INotifyReportSyncStuckService,
    private readonly logger: Logger,
    private readonly clock: Clock = new SystemClock(),
  ) {}

  async execute(): Promise<AlertStuckReportSyncOutput> {
    const { alertEnabled, alertThresholdHours } = await this.settingsReader.get('reportSync');
    if (!alertEnabled) {
      this.logger.info({}, 'Report-sync QA alert is disabled (reportSync.alertEnabled off) — skipping');
      return { enabled: false, checkedCount: 0, alertedCount: 0, failedCount: 0 };
    }

    const now = this.clock.now();
    const cutoff = new Date(now.getTime() - alertThresholdHours * 60 * 60 * 1000);
    const candidates = await this.reader.findStuckAwaitingSync(cutoff);

    let alertedCount = 0;
    let failedCount = 0;

    for (const candidate of candidates) {
      try {
        // Optimistic claim: alert at most once per awaiting episode. Losing the race
        // (concurrent sweep or a clear) means the job is neither alerted nor counted.
        const claimed = await this.executionRepo.markReportSyncAlerted(candidate.executionId, now);
        if (!claimed) continue;

        alertedCount++;

        const hoursAwaitingSync = Math.max(
          1,
          Math.floor((now.getTime() - candidate.declaredAt.getTime()) / (60 * 60 * 1000)),
        );
        await this.notifyService.notify({
          appointmentCode: candidate.appointmentCode,
          inspectorName: candidate.inspectorName,
          agencyName: candidate.agencyName,
          hoursAwaitingSync,
        });
      } catch (err) {
        // One bad row (locked, send failure) must not abort the sweep. The alert marker
        // may already be set — a one-off missed email is acceptable; a storm is not.
        failedCount++;
        this.logger.error(
          { appointmentId: candidate.appointmentId, err },
          'Failed to alert ops of a report stuck awaiting sync',
        );
      }
    }

    this.logger.info(
      { checkedCount: candidates.length, alertedCount, failedCount, alertThresholdHours },
      'Report-sync QA sweep completed',
    );

    return { enabled: true, checkedCount: candidates.length, alertedCount, failedCount };
  }
}
