import { formatCivilDate, type AvailableSlot } from '@properfy/shared';
import type { IPortalInspectorNoticePublisher } from '../../domain/portal-inspector-notice.publisher';
import type { IRentalTenantPortalActivityRepository } from '../../domain/rental-tenant-portal-activity.repository';
import type { IRentalTenantPortalTokenRepository } from '../../domain/rental-tenant-portal-token.repository';
import type { IAppointmentRepository } from '../../../appointment/domain/appointment.repository';
import type { AuditService } from '../../../../shared/infrastructure/audit';
import type { DomainEventBus } from '../../../../shared/application/events/domain-event-bus';
import { TENANT_PORTAL_EVENTS } from '../../../../shared/application/events/domain-event-bus';
import { RentalTenantPortalActivityEntity } from '../../domain/rental-tenant-portal-activity.entity';
import { AppointmentRestrictionEntity } from '../../../appointment/domain/appointment-restriction.entity';
import type { AppointmentEntity } from '../../../appointment/domain/appointment.entity';
import type { ConfirmationCycleService } from '../../../appointment/application/services/confirmation-cycle.service';
import type { Logger } from '../../../../shared/infrastructure/logger';
import {
  PortalActionBlockedError,
  PortalAppointmentInactiveError,
  PortalTokenAlreadyUsedError,
} from '../../domain/rental-tenant-portal.errors';

export interface ConfirmAppointmentInput {
  tokenId: string;
  appointmentId: string;
  isReadOnly: boolean;
  isPastConfirmCutoff: boolean;
  isUsed: boolean;
  restrictions?: {
    isHome: boolean;
    unavailableDaysJson: string[] | null;
    unavailableHoursJson: string[] | null;
    availableSlotsJson?: AvailableSlot[] | null;
    notes: string | null;
  };
  rentalTenantNote?: string;
  ipAddress: string | null;
  userAgent: string | null;
}

const INACTIVE_STATUSES = ['CANCELLED', 'DONE', 'REJECTED'] as const;

export class ConfirmAppointmentUseCase {
  constructor(
    private readonly activityRepo: IRentalTenantPortalActivityRepository,
    private readonly appointmentRepo: IAppointmentRepository,
    private readonly auditService: AuditService,
    private readonly onNotificationHandler?: { execute(input: { appointmentId: string; tenantId?: string | null; action: string }): Promise<unknown> },
    private readonly domainEventBus?: DomainEventBus,
    private readonly tokenRepo?: IRentalTenantPortalTokenRepository,
    private readonly cycleService?: ConfirmationCycleService,
    private readonly logger?: Logger,
    /** Optional (C7 #35). When wired, pushes a TENANT_CONFIRMED notice to the assigned inspector. */
    private readonly inspectorNotifier?: IPortalInspectorNoticePublisher,
  ) {}

  async execute(input: ConfirmAppointmentInput) {
    // 1. Block if token is read-only (expired)
    if (input.isReadOnly) {
      throw new PortalActionBlockedError();
    }

    // 1b. Block if token has already been used for a mutation
    if (input.isUsed) {
      throw new PortalTokenAlreadyUsedError();
    }

    // 2. Load appointment
    const result = await this.appointmentRepo.findById(input.appointmentId, null);
    if (!result) {
      throw new PortalAppointmentInactiveError();
    }

    const { appointment } = result;
    // The read applyConfirmation runs against. Replaced by the post-claim re-read
    // below so the side effects use the freshest state, not the pre-claim one.
    let confirmSource = result;

    // 3. Block for inactive appointment statuses FIRST — a cancelled appointment must
    // never confirm, not even through the idempotent path below (residual CONFIRMED).
    if (INACTIVE_STATUSES.includes(appointment.status as (typeof INACTIVE_STATUSES)[number])) {
      throw new PortalAppointmentInactiveError();
    }

    // 4. Idempotent: already confirmed — return success without recording activity
    if (appointment.rentalTenantConfirmationStatus === 'CONFIRMED') {
      return {
        rentalTenantConfirmationStatus: 'CONFIRMED' as const,
        confirmedAt: new Date().toISOString(),
      };
    }

    // 4b. Confirmation window closed (T-1 cutoff). The token itself is still valid —
    // unavailability/reschedule/group-change remain available past the cutoff.
    if (input.isPastConfirmCutoff) {
      throw new PortalActionBlockedError();
    }

    // 4c. Atomically claim the token before the first side effect. The
    // conditional write is the real replay guard — the isUsed fast-path above
    // is stale under concurrency, so two racing requests must resolve here.
    if (this.tokenRepo) {
      const claimed = await this.tokenRepo.tryClaim(input.tokenId, input.appointmentId);
      if (!claimed) {
        throw new PortalTokenAlreadyUsedError();
      }

      // Re-read under the claim. The guards above ran against a read taken before
      // it, and — now that confirm hands the claim back on success — a concurrent
      // confirm can complete and release the token in between. Without this,
      // both requests would apply the confirmation and emit duplicate activity,
      // audit, notification and CONFIRMED events. Mirrors join-group's post-claim
      // re-read. Only reachable with a tokenRepo, which is what serialises.
      //
      // Wrapped so that a failure of the re-read itself hands the claim back:
      // the claim is already held here, so a transient read error must not strand
      // the token exactly as the pre-fix bug did.
      try {
        const fresh = await this.appointmentRepo.findById(input.appointmentId, null);
        if (!fresh || INACTIVE_STATUSES.includes(fresh.appointment.status as (typeof INACTIVE_STATUSES)[number])) {
          throw new PortalAppointmentInactiveError();
        }
        if (fresh.appointment.rentalTenantConfirmationStatus === 'CONFIRMED') {
          await this.releaseClaimQuietly(input);
          return {
            rentalTenantConfirmationStatus: 'CONFIRMED' as const,
            confirmedAt: new Date().toISOString(),
          };
        }
        confirmSource = fresh;
      } catch (error) {
        await this.releaseClaimQuietly(input);
        throw error;
      }
    }

    try {
      await this.applyConfirmation(input, confirmSource.appointment, confirmSource.restrictions);
    } catch (error) {
      // Best-effort release so the tenant can retry with the same link;
      // never mask the original failure.
      await this.releaseClaimQuietly(input);
      throw error;
    }

    // Hand the link back. Confirming is not the tenant's last possible action:
    // the appointment stays non-terminal and the change-time picker revives it,
    // so consuming the token here would strand them on "contact our team". The
    // replay guard for a re-confirm is the "already CONFIRMED" short-circuit
    // above, not the claim — exactly as decline relies on "already UNAVAILABLE".
    //
    // Not allowed to fail the request: the confirmation is already committed, so
    // throwing here would show an error for a confirmation that worked. Logged
    // instead, because the outcome — token consumed, change-time broken for this
    // link — still needs to be visible.
    if (this.tokenRepo) {
      try {
        await this.tokenRepo.releaseClaim(input.tokenId, input.appointmentId);
      } catch (err) {
        this.logger?.error(
          { err, appointmentId: input.appointmentId, tokenId: input.tokenId },
          'Failed to release the portal token after a confirmation; the tenant cannot change time with this link',
        );
      }
    }

    return {
      rentalTenantConfirmationStatus: 'CONFIRMED' as const,
      confirmedAt: new Date().toISOString(),
    };
  }

  /** Best-effort, silent release of the token claim (fail-closed on error). */
  private async releaseClaimQuietly(input: ConfirmAppointmentInput): Promise<void> {
    if (!this.tokenRepo) return;
    try {
      await this.tokenRepo.releaseClaim(input.tokenId, input.appointmentId);
    } catch {
      // release failure leaves the token consumed — fail-closed
    }
  }

  private async applyConfirmation(
    input: ConfirmAppointmentInput,
    appointment: AppointmentEntity,
    restrictions: AppointmentRestrictionEntity[],
  ): Promise<void> {
    // 5. Snapshot previous values
    const previousValues = {
      rentalTenantConfirmationStatus: appointment.rentalTenantConfirmationStatus,
    };

    // 6. Update appointment confirmation status via cycle service (if wired)
    if (this.cycleService) {
      // O-11: `confirm` now CREATES a CONFIRMED cycle when none exists, so the
      // "no cycle → denorm-only" fallback is gone. Terminal-cycle and DB errors
      // propagate (they never were a fallback case).
      await this.cycleService.confirm(input.appointmentId, appointment.tenantId, 'RENTAL_TENANT_PORTAL', input.tokenId ?? null);
      if (input.rentalTenantNote !== undefined) {
        await this.appointmentRepo.update(input.appointmentId, appointment.tenantId, {
          rentalTenantNote: input.rentalTenantNote,
        });
      }
    } else {
      const payload: Record<string, unknown> = { rentalTenantConfirmationStatus: 'CONFIRMED' };
      if (input.rentalTenantNote !== undefined) payload.rentalTenantNote = input.rentalTenantNote;
      await this.appointmentRepo.update(input.appointmentId, appointment.tenantId, payload);
    }

    // 7. Confirming makes the alternative availability offered in an earlier decline moot,
    // so the portal's own restriction is reset. The operator's access restriction is NOT
    // the portal's to delete, though — it is dropped only when the tenant submits one of
    // their own, which replaces it as before.
    if (input.restrictions) {
      await this.appointmentRepo.replaceRestrictions(
        input.appointmentId,
        new AppointmentRestrictionEntity({
          id: crypto.randomUUID(),
          appointmentId: input.appointmentId,
          isHome: input.restrictions.isHome,
          unavailableDaysJson: input.restrictions.unavailableDaysJson,
          unavailableHoursJson: input.restrictions.unavailableHoursJson,
          availableSlotsJson: input.restrictions.availableSlotsJson ?? null,
          notes: input.restrictions.notes,
          source: 'RENTAL_TENANT_PORTAL',
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      );
    } else {
      const operatorRestriction = restrictions.find((r) => r.source !== 'RENTAL_TENANT_PORTAL');
      await this.appointmentRepo.replaceRestrictions(
        input.appointmentId,
        operatorRestriction
          ? new AppointmentRestrictionEntity({
              ...operatorRestriction,
              // Their availability is moot now that they are attending.
              availableSlotsJson: null,
              updatedAt: new Date(),
            })
          : null,
      );
    }

    // 8. Record CONFIRM activity
    const activity = new RentalTenantPortalActivityEntity({
      id: crypto.randomUUID(),
      appointmentId: input.appointmentId,
      rentalTenantPortalTokenId: input.tokenId,
      action: 'CONFIRM',
      previousValuesJson: previousValues,
      newValuesJson: { rentalTenantConfirmationStatus: 'CONFIRMED' },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      createdAt: new Date(),
    });
    await this.activityRepo.save(activity);

    // 9. Audit log
    this.auditService.log({
      action: 'rental_tenant_portal.appointment_confirmed',
      actorType: 'ANONYMOUS',
      entityType: 'Appointment',
      entityId: input.appointmentId,
      tenantId: appointment.tenantId,
      before: previousValues,
      after: { rentalTenantConfirmationStatus: 'CONFIRMED' },
      ipAddress: input.ipAddress ?? undefined,
    });

    // 10. Side effect: notification on confirmation
    if (this.onNotificationHandler) {
      try {
        await this.onNotificationHandler.execute({ appointmentId: input.appointmentId, tenantId: appointment.tenantId, action: 'CONFIRM' });
      } catch {
        // fire-and-forget — notification failure must not affect the confirmation
      }
    }

    // 11. Emit domain event
    if (this.domainEventBus) {
      await this.domainEventBus.emit({
        type: TENANT_PORTAL_EVENTS.CONFIRMED,
        payload: {
          appointmentId: input.appointmentId,
          tenantId: appointment.tenantId,
          tokenId: input.tokenId,
        },
        occurredAt: new Date(),
      });
    }

    // 12. C7 #35 — push notice to the assigned inspector that the rental tenant
    // confirmed, so the job's confirmation reaches them (in-app Announcement + Web
    // Push; non-critical, never SMS). Only when a job is assigned — an
    // AWAITING_INSPECTOR appointment has no inspector to notify yet. The job stays
    // SCHEDULED, so the notice deep-links to the service on the inspector's schedule.
    // Best-effort and idempotent by dedupeKey: a notice failure must never fail the
    // confirmation (already committed above). Lock-screen-safe body (no tenant PII).
    if (this.inspectorNotifier && appointment.inspectorId) {
      try {
        const dateLabel = formatCivilDate(appointment.scheduledDate);
        await this.inspectorNotifier.execute({
          type: 'TENANT_CONFIRMED',
          inspectorIds: [appointment.inspectorId],
          title: 'Tenant confirmed an inspection',
          body: dateLabel
            ? `The rental tenant confirmed an inspection scheduled for ${dateLabel}. Tap to view the job.`
            : `The rental tenant confirmed an inspection on your schedule. Tap to view the job.`,
          dedupeKey: `portal-confirmed:${input.appointmentId}:${input.tokenId}`,
          targetPath: `/schedule/${input.appointmentId}`,
        });
      } catch (err) {
        this.logger?.error(
          { err, appointmentId: input.appointmentId },
          'Failed to notify inspector of a rental-tenant confirmation',
        );
      }
    }
  }
}
