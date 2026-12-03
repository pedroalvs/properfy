import { addCivilDays, INSPECTOR_DOCUMENT_EXPIRY_REMINDER_DAYS } from '@properfy/shared';
import { civilDateInTimezone, PLATFORM_TIMEZONE } from '../../../../shared/domain/timezone-date';
import type { Clock } from '../../../../shared/domain/clock';
import { SystemClock } from '../../../../shared/domain/clock';
import type { AuditService } from '../../../../shared/infrastructure/audit';
import type { Logger } from '../../../../shared/infrastructure/logger';
import type {
  IInspectorDocumentExpiryReminderRepository,
  IInspectorDocumentSubmissionRepository,
} from '../../domain/inspector-document-submission.repository';
import type { IInspectorVerifiedExpiryReader } from '../../domain/inspector-verified-expiry.reader';
import type { IInspectorDocumentNoticePublisher } from '../../domain/inspector-document-notice.publisher';
import { documentTypeLabel } from '../../application/mappers';

export interface InspectorDocumentExpiryReminderResult {
  remindersSent: number;
  lapsesSignalled: number;
}

/**
 * Daily sweep (D6). Reminds an inspector once, 30 days before a verified
 * document's expiry, through the F02 in-app/push channel — suppressed while a
 * renewal is already in review — and emits a one-shot ops signal the day after a
 * document actually lapses. The marker table makes the reminder idempotent across
 * reruns and channels; everything runs in `PLATFORM_TIMEZONE` civil dates.
 */
export class InspectorDocumentExpiryReminderWorker {
  constructor(
    private readonly expiryReader: IInspectorVerifiedExpiryReader,
    private readonly submissionRepo: IInspectorDocumentSubmissionRepository,
    private readonly reminderRepo: IInspectorDocumentExpiryReminderRepository,
    private readonly audit: AuditService,
    private readonly noticePublisher?: IInspectorDocumentNoticePublisher,
    private readonly clock: Clock = new SystemClock(),
    private readonly logger?: Logger,
  ) {}

  async execute(): Promise<InspectorDocumentExpiryReminderResult> {
    const today = civilDateInTimezone(this.clock.now(), PLATFORM_TIMEZONE);
    const lapsedDay = addCivilDays(today, -1);
    const windowEnd = addCivilDays(today, INSPECTOR_DOCUMENT_EXPIRY_REMINDER_DAYS);

    const rows = await this.expiryReader.findVerifiedExpiringBetween(lapsedDay, windowEnd);
    let remindersSent = 0;
    let lapsesSignalled = 0;

    for (const row of rows) {
      if (row.expiresAt === lapsedDay) {
        this.signalLapse(row.inspectorId, row.documentType, row.expiresAt);
        lapsesSignalled += 1;
        continue;
      }
      if (row.expiresAt < today) continue; // defensive: anything older is not a reminder

      // A renewal already in review means the inspector acted — do not nag.
      const renewing = await this.submissionRepo.hasConfirmedInReview(
        row.inspectorId,
        row.documentType,
      );
      if (renewing) continue;

      // recordReminder is the atomic dedupe: only the first run for this
      // (inspector, type, expiry) inserts the marker and sends.
      const firstTime = await this.reminderRepo.recordReminder(
        row.inspectorId,
        row.documentType,
        row.expiresAt,
      );
      if (!firstTime) continue;

      await this.sendReminder(row.inspectorId, row.documentType, row.expiresAt);
      remindersSent += 1;
    }

    return { remindersSent, lapsesSignalled };
  }

  private signalLapse(
    inspectorId: string,
    documentType: string,
    expiresAt: string,
  ): void {
    // Ops signal (D6): surfaced via audit + a warn log. Not an inspector notice.
    // Log only the inspectorId — the name is PII and consumers can resolve it.
    this.audit.log({
      action: 'inspector_document.lapsed',
      actorType: 'SYSTEM',
      entityType: 'InspectorDocumentSubmission',
      tenantId: null,
      after: { inspectorId, documentType, expiresAt },
    });
    this.logger?.warn(
      { inspectorId, documentType, expiresAt },
      'inspector verified document has lapsed',
    );
  }

  private async sendReminder(
    inspectorId: string,
    documentType: 'INSURANCE' | 'POLICE_CHECK',
    expiresAt: string,
  ): Promise<void> {
    if (!this.noticePublisher) return;
    const label = documentTypeLabel(documentType);
    try {
      await this.noticePublisher.execute({
        type: 'INSPECTOR_DOCUMENT_EXPIRING',
        inspectorIds: [inspectorId],
        title: 'Document expiring soon',
        body: `Your ${label} expires on ${expiresAt}. Please submit a renewal.`,
        dedupeKey: `inspector-document-expiring:${inspectorId}:${documentType}:${expiresAt}`,
      });
    } catch (err) {
      this.logger?.warn({ inspectorId, documentType, err }, 'failed to publish document-expiring notice');
    }
  }
}
