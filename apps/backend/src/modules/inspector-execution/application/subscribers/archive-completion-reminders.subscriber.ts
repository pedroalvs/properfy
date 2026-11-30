import type { AppointmentTransitionEvent } from '@properfy/shared';
import { buildCompletionReminderAppointmentPrefix } from '@properfy/shared';
import type {
  DomainEvent,
  DomainEventBus,
} from '../../../../shared/application/events/domain-event-bus';
import {
  APPOINTMENT_EVENTS,
  SERVICE_GROUP_EVENTS,
} from '../../../../shared/application/events/domain-event-bus';
import type { Clock } from '../../../../shared/domain/clock';
import type { Logger } from '../../../../shared/infrastructure/logger';
import type { IInspectorNoticeRepository } from '../../../inspector-notice/domain/inspector-notice.repository';
import type { IServiceGroupRepository } from '../../../service-group/domain/service-group.repository';

/**
 * Archives a job's open completion reminders (F03 03.16) the moment it can no longer
 * need one, so an inspector never keeps a "Finish your inspection" ghost pointing at a
 * job they no longer hold (#25). A completion reminder only ever exists for a SCHEDULED
 * job, so the work is cheap and infrequent.
 *
 *  - **Leaving SCHEDULED** (`SCHEDULED → DONE/REJECTED/CANCELLED/DRAFT`): the reminder is
 *    resolved (DONE) or the job is gone. The re-offer path
 *    (`SCHEDULED → REJECTED → AWAITING_INSPECTOR → SCHEDULED`) is covered at the REJECTED
 *    step, so the new inspector gets a fresh reminder (own `inspectorId` key) and the old
 *    inspector's ghost is cleared.
 *  - **Group inspector reassignment** (`service_group.inspector_changed.v1`): the operator
 *    swaps the group's inspector via a bulk member write that emits NO status transition,
 *    so nothing else clears the outgoing inspector's reminders. Archiving every member's
 *    reminders is self-healing — the 15-min job re-publishes for the current inspector.
 *
 * Both legs are best-effort: the appointment transition / reassignment is already
 * committed and must stand, so a cleanup failure is logged, never thrown.
 */
export class ArchiveCompletionRemindersSubscriber {
  constructor(
    private readonly noticeRepo: IInspectorNoticeRepository,
    private readonly serviceGroupRepo: IServiceGroupRepository,
    private readonly clock: Clock,
    private readonly logger?: Logger,
  ) {}

  register(eventBus: DomainEventBus): void {
    eventBus.subscribe(APPOINTMENT_EVENTS.STATUS_TRANSITION, (event) => this.onTransition(event));
    eventBus.subscribe(SERVICE_GROUP_EVENTS.INSPECTOR_CHANGED, (event) =>
      this.onInspectorChanged(event),
    );
  }

  private async onTransition(event: DomainEvent): Promise<void> {
    const { appointmentId, fromStatus, toStatus } =
      event.payload as unknown as AppointmentTransitionEvent;
    // Guard early and cheaply: this fires on every transition. A reminder exists only
    // for a SCHEDULED job, so act only when the job actually leaves SCHEDULED.
    if (fromStatus !== 'SCHEDULED' || toStatus === 'SCHEDULED') return;
    await this.archiveForAppointment(appointmentId, toStatus);
  }

  private async onInspectorChanged(event: DomainEvent): Promise<void> {
    const { groupId, inspectorId, previousInspectorId } = event.payload as {
      groupId: string;
      inspectorId: string | null;
      previousInspectorId: string | null;
    };
    // Only a genuine reassignment leaves ghosts for the outgoing inspector.
    if (!previousInspectorId || previousInspectorId === inspectorId) return;

    try {
      const result = await this.serviceGroupRepo.findById(groupId, null);
      if (!result) return;
      for (const appt of result.appointments) {
        await this.archiveForAppointment(appt.id, 'REASSIGNED');
      }
    } catch (err) {
      this.logger?.warn(
        { err, groupId },
        'Completion-reminder cleanup failed after group reassignment',
      );
    }
  }

  private async archiveForAppointment(appointmentId: string, reason: string): Promise<void> {
    try {
      const prefix = buildCompletionReminderAppointmentPrefix(appointmentId);
      const count = await this.noticeRepo.archiveActiveSystemByDedupeKeyPrefix(
        prefix,
        this.clock.now(),
      );
      if (count > 0) {
        this.logger?.info(
          { appointmentId, archived: count, reason },
          'inspection.completion_reminders_archived',
        );
      }
    } catch (err) {
      this.logger?.warn({ err, appointmentId, reason }, 'Completion-reminder cleanup failed');
    }
  }
}
