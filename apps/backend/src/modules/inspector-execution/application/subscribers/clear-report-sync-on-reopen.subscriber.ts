import type { AppointmentTransitionEvent } from '@properfy/shared';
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
import type { IInspectionExecutionRepository } from '../../domain/inspection-execution.repository';
import type { IServiceGroupRepository } from '../../../service-group/domain/service-group.repository';

/**
 * Clears a job's external report "awaiting sync" marker (#8, FR-012) the moment the
 * execution it referred to no longer stands, so no stale flag survives a reopen or
 * reassignment. The marker only ever exists on a DONE job, so the work is cheap and rare.
 *
 *  - **Reopen / re-reject** (`DONE → DRAFT/REJECTED`): the finished execution is no
 *    longer the job's state, so any awaiting-sync marker is cleared.
 *  - **Group inspector reassignment** (`service_group.inspector_changed.v1`): the bulk
 *    member write emits no status transition; clearing every member's marker is
 *    self-healing (a job that is not awaiting sync is a no-op).
 *
 * The clear is a SYSTEM action (`clearedBy = null`). Both legs are best-effort: the
 * transition / reassignment already committed and must stand, so a cleanup failure is
 * logged, never thrown.
 */
export class ClearReportSyncOnReopenSubscriber {
  constructor(
    private readonly executionRepo: IInspectionExecutionRepository,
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
    const { appointmentId, fromStatus } = event.payload as unknown as AppointmentTransitionEvent;
    // Guard cheaply: this fires on every transition. The marker exists only on a DONE
    // job, so act only when the job actually LEAVES DONE (reopen or re-reject).
    if (fromStatus !== 'DONE') return;
    await this.clearForAppointment(appointmentId, 'LEFT_DONE');
  }

  private async onInspectorChanged(event: DomainEvent): Promise<void> {
    const { groupId, inspectorId, previousInspectorId } = event.payload as {
      groupId: string;
      inspectorId: string | null;
      previousInspectorId: string | null;
    };
    if (!previousInspectorId || previousInspectorId === inspectorId) return;

    try {
      const result = await this.serviceGroupRepo.findById(groupId, null);
      if (!result) return;
      for (const appt of result.appointments) {
        await this.clearForAppointment(appt.id, 'REASSIGNED');
      }
    } catch (err) {
      this.logger?.warn(
        { err, groupId },
        'Report-sync cleanup failed after group reassignment',
      );
    }
  }

  private async clearForAppointment(appointmentId: string, reason: string): Promise<void> {
    try {
      const cleared = await this.executionRepo.clearReportSyncPending(
        appointmentId,
        this.clock.now(),
        null,
      );
      if (cleared) {
        this.logger?.info(
          { appointmentId, reason },
          'inspection_execution.report_sync_auto_cleared',
        );
      }
    } catch (err) {
      this.logger?.warn({ err, appointmentId, reason }, 'Report-sync cleanup failed');
    }
  }
}
