import type {
  INotifyOffersExpiredService,
  NotifyOffersExpiredInput,
} from '../../domain/notify-offers-expired.service';
import type { CreateNotificationUseCase } from '../../../notification/application/use-cases/create-notification.use-case';
import type { IUserManagementRepository } from '../../../user/domain/user-management.repository';
import type { Logger } from '../../../../shared/infrastructure/logger';

/**
 * Payload contract for the OFFERS_EXPIRED_ALERT template. The platform seed
 * template may only use these variables (asserted by
 * platform-notification-templates.test.ts); the payload literal below is typed
 * against this list so adding/removing a key here is a compile-time error.
 */
export const OFFERS_EXPIRED_ALERT_PAYLOAD_KEYS = ['expiredOfferCount', 'sweepDate'] as const;

type OffersExpiredAlertPayload = Record<(typeof OFFERS_EXPIRED_ALERT_PAYLOAD_KEYS)[number], string>;

/**
 * Operational-team digest for the stale-offer cleanup sweep (C8 #22/#25). Fans a
 * single OFFERS_EXPIRED_ALERT email out to every active OP/AM, with the count of
 * offers the sweep hid. Platform-scoped (`tenantId: null`): the sweep is cross-tenant,
 * so the alert belongs to the office, not to any one agency.
 *
 * Called only when the sweep hid at least one offer, after the offers are already
 * hidden, so a failure here is logged and swallowed — it must never fail the sweep
 * or re-publish anything.
 */
export class NotifyOffersExpiredService implements INotifyOffersExpiredService {
  constructor(
    private readonly userManagementRepo: IUserManagementRepository,
    private readonly createNotificationUseCase: CreateNotificationUseCase,
    private readonly logger: Logger,
  ) {}

  async notify(input: NotifyOffersExpiredInput): Promise<void> {
    const recipients = await this.userManagementRepo.findActiveByRoles(['OP', 'AM']);
    if (recipients.length === 0) {
      this.logger.error(
        { expiredCount: input.expiredCount },
        'No active OP/AM users to receive the expired-offers cleanup alert',
      );
      return;
    }

    const payloadJson: OffersExpiredAlertPayload = {
      expiredOfferCount: String(input.expiredCount),
      sweepDate: input.sweepDate,
    };

    const results = await Promise.allSettled(
      recipients.map((recipient) =>
        this.createNotificationUseCase.execute({
          tenantId: null,
          recipient: recipient.email,
          channel: 'EMAIL',
          templateCode: 'OFFERS_EXPIRED_ALERT',
          payloadJson,
        }),
      ),
    );
    for (const [index, recipient] of recipients.entries()) {
      const settled = results[index];
      if (settled?.status === 'rejected') {
        // Never log the raw recipient email (PII that the per-subject erasure
        // workflow cannot reach once it is buried in log text). The userId plus
        // the index/count is enough to diagnose which send failed.
        this.logger.error(
          {
            userId: recipient.id,
            index,
            recipientCount: recipients.length,
            error: settled.reason,
          },
          'Failed to create expired-offers cleanup alert for recipient',
        );
      }
    }
  }
}
