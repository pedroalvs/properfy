import type {
  INotifyReportSyncStuckService,
  NotifyReportSyncStuckInput,
} from '../../domain/notify-report-sync-stuck.service';
import type { CreateNotificationUseCase } from '../../../notification/application/use-cases/create-notification.use-case';
import type { IUserManagementRepository } from '../../../user/domain/user-management.repository';
import type { Logger } from '../../../../shared/infrastructure/logger';

/**
 * Payload contract for the REPORT_SYNC_STUCK_ALERT template. The platform seed
 * template may only use these variables (asserted by
 * platform-notification-templates.test.ts); the payload literal below is typed
 * against this list so adding/removing a key here is a compile-time error.
 *
 * Deliberately NO inspector coordinates: an ops QA alert never carries the
 * inspector's raw lat/lng (§7.9).
 */
export const REPORT_SYNC_STUCK_ALERT_PAYLOAD_KEYS = [
  'appointmentCode',
  'inspectorName',
  'agencyName',
  'hoursAwaitingSync',
] as const;

type ReportSyncStuckAlertPayload = Record<
  (typeof REPORT_SYNC_STUCK_ALERT_PAYLOAD_KEYS)[number],
  string
>;

/**
 * Per-job QA alert when a DONE job's external report stays unsynced past the threshold
 * (#8, US2). Fans one REPORT_SYNC_STUCK_ALERT email out to every active OP/AM.
 * Platform-scoped (`tenantId: null`): the sweep is cross-tenant, so the alert belongs
 * to the office, not to any one agency. Called once per job — the execution's
 * `report_sync_alerted_at` marker prevents re-alerting. Never SMS.
 *
 * A failure here is logged and swallowed by the caller (the sweep already marked the
 * job alerted), so one bad recipient never aborts the sweep.
 */
export class NotifyReportSyncStuckService implements INotifyReportSyncStuckService {
  constructor(
    private readonly userManagementRepo: IUserManagementRepository,
    private readonly createNotificationUseCase: CreateNotificationUseCase,
    private readonly logger: Logger,
  ) {}

  async notify(input: NotifyReportSyncStuckInput): Promise<void> {
    const recipients = await this.userManagementRepo.findActiveByRoles(['OP', 'AM']);
    if (recipients.length === 0) {
      this.logger.error(
        { appointmentCode: input.appointmentCode },
        'No active OP/AM users to receive report-sync stuck alerts',
      );
      return;
    }

    const payloadJson: ReportSyncStuckAlertPayload = {
      appointmentCode: input.appointmentCode,
      inspectorName: input.inspectorName ?? 'An inspector',
      agencyName: input.agencyName,
      hoursAwaitingSync: String(input.hoursAwaitingSync),
    };

    const results = await Promise.allSettled(
      recipients.map((recipient) =>
        this.createNotificationUseCase.execute({
          tenantId: null,
          recipient: recipient.email,
          channel: 'EMAIL',
          templateCode: 'REPORT_SYNC_STUCK_ALERT',
          payloadJson,
        }),
      ),
    );
    for (const [index, recipient] of recipients.entries()) {
      const settled = results[index];
      if (settled?.status === 'rejected') {
        // Never log the raw recipient email (PII the erasure workflow cannot reach once
        // in log text). userId + index/count is enough to diagnose which send failed.
        this.logger.error(
          {
            appointmentCode: input.appointmentCode,
            userId: recipient.id,
            index,
            recipientCount: recipients.length,
            error: settled.reason,
          },
          'Failed to create report-sync stuck alert for recipient',
        );
      }
    }
  }
}
