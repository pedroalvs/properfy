import type { AuditService } from '../../../../shared/infrastructure/audit';
import type { Clock } from '../../../../shared/domain/clock';
import { SystemClock } from '../../../../shared/domain/clock';
import type { IPlatformSettingsReader } from '../../../../shared/domain/platform-settings';
import type { Logger } from '../../../../shared/infrastructure/logger';
import { formatDate } from '../../../../shared/domain/timezone-date';
import type { IServiceGroupRepository } from '../../domain/service-group.repository';
import type { INotifyOffersExpiredService } from '../../domain/notify-offers-expired.service';
import {
  classifyOfferExpiry,
  platformTodayDateStr,
  type OfferExpiry,
} from '../../domain/offer-availability';

export interface ExpireStaleOffersOutput {
  /** Whether the opt-in sweep actually ran (false when the platform setting is off). */
  enabled: boolean;
  /** PUBLISHED offers examined. */
  checkedCount: number;
  /** Offers pulled off the marketplace (PUBLISHED → DRAFT). */
  hiddenCount: number;
  /** Offers that threw while being evaluated — logged, never fatal. */
  failedCount: number;
}

const EXPIRY_REASON: Record<Exclude<OfferExpiry, 'OK'>, string> = {
  DATE_PAST: 'Offer date has passed (Sydney) — hidden by the stale-offer cleanup sweep',
  WINDOW_PAST: "Offer's time window has passed today (Sydney) — hidden by the stale-offer cleanup sweep",
};

/**
 * Opt-in daily cleanup for marketplace offers nobody accepted in time (C8 #22/#25).
 *
 * An offer is a PUBLISHED service group. When its scheduled date/window has
 * elapsed in the platform timezone (Sydney) without an inspector accepting, the
 * offer is still visible on the marketplace. This sweep pulls those stale offers
 * off the marketplace (`PUBLISHED → DRAFT`, via the same optimistic unpublish the
 * operator action uses) and emails the operational team a digest of how many it
 * hid, so the office can re-offer the work.
 *
 * Deliberate non-goals, mirroring {@link UnpublishServiceGroupUseCase}:
 *  - **It never touches the member appointments.** They are already
 *    AWAITING_INSPECTOR and stay there; hiding the offer is pure marketplace
 *    visibility. The 45-day overdue auto-cancel was removed on purpose, and this
 *    sweep must not reintroduce any appointment cancellation/rejection — which is
 *    structurally guaranteed here, as the use case has no appointment dependency.
 *  - **It is born off.** Nothing runs until an AM/OP enables the `offerExpiry`
 *    platform setting; a disabled run is a pure NO-OP.
 *
 * Reuses `findIdsByStatuses(['PUBLISHED'])` + `findById` + `unpublishOptimistic`
 * (no new repository method) and classifies with the shared Sydney-aware
 * `classifyOfferExpiry`, so the sweep and the live marketplace query agree on
 * exactly which offers are expired.
 */
export class ExpireStaleOffersUseCase {
  constructor(
    private readonly serviceGroupRepo: IServiceGroupRepository,
    private readonly settingsReader: IPlatformSettingsReader,
    private readonly notifyOffersExpired: INotifyOffersExpiredService,
    private readonly auditService: AuditService,
    private readonly logger: Logger,
    private readonly clock: Clock = new SystemClock(),
  ) {}

  async execute(): Promise<ExpireStaleOffersOutput> {
    const { enabled } = await this.settingsReader.get('offerExpiry');
    if (!enabled) {
      this.logger.info({}, 'Stale-offer sweep is disabled (offerExpiry off) — skipping');
      return { enabled: false, checkedCount: 0, hiddenCount: 0, failedCount: 0 };
    }

    const now = this.clock.now();
    // Only PUBLISHED groups are on the marketplace; a DRAFT/ACCEPTED/terminal one
    // is not an open offer, so it is out of scope by construction.
    const groupIds = await this.serviceGroupRepo.findIdsByStatuses(['PUBLISHED']);

    let hiddenCount = 0;
    let failedCount = 0;

    for (const groupId of groupIds) {
      try {
        // Groups are tenant-agnostic; tenant_id is derived from their members
        // (cross-tenant read, as the daily sweep is a platform job — mirrors
        // CancelEmptyGroupService.cancelIfDead).
        const result = await this.serviceGroupRepo.findById(groupId, null);
        if (!result) continue;

        const { group, primaryTenantId } = result;
        // Re-check it is still an open offer: it may have been accepted or
        // unpublished between the id list and this read.
        if (!group.canUnpublish()) continue;

        const expiry = classifyOfferExpiry(group.scheduledDate, group.timeWindow, now);
        if (expiry === 'OK') continue;

        // Optimistic claim on the PUBLISHED status. Losing this race means an
        // inspector accepted the offer first, and their assignment must stand —
        // so the offer is neither hidden nor counted.
        const updated = await this.serviceGroupRepo.unpublishOptimistic(groupId);
        if (updated === 0) continue;

        hiddenCount++;

        this.auditService.log({
          action: 'service_group.offer_expired',
          actorType: 'SYSTEM',
          entityType: 'ServiceGroup',
          entityId: groupId,
          tenantId: primaryTenantId,
          before: { status: 'PUBLISHED', publishedAt: group.publishedAt },
          after: { status: 'DRAFT', publishedAt: null },
          reason: EXPIRY_REASON[expiry],
          metadata: {
            trigger: 'offer_expiry_cleanup',
            expiry,
            scheduledDate: formatDate(group.scheduledDate),
            timeWindow: group.timeWindow,
          },
        });
      } catch (err) {
        // One locked or malformed group must not abort the sweep.
        failedCount++;
        this.logger.error({ groupId, err }, 'Failed to evaluate service group for offer expiry');
      }
    }

    if (hiddenCount > 0) {
      try {
        await this.notifyOffersExpired.notify({
          expiredCount: hiddenCount,
          sweepDate: platformTodayDateStr(now),
        });
      } catch (err) {
        // The office alert is best-effort: the offers are already hidden, and a
        // notification failure must not fail the sweep or re-publish anything.
        this.logger.error({ err, hiddenCount }, 'Failed to send expired-offers office alert');
      }
    }

    this.logger.info(
      { checkedCount: groupIds.length, hiddenCount, failedCount },
      'Stale-offer sweep completed',
    );

    return { enabled: true, checkedCount: groupIds.length, hiddenCount, failedCount };
  }
}
