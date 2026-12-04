import type { AuthContext } from '@properfy/shared';
import type { IInspectionExecutionRepository } from '../../domain/inspection-execution.repository';
import type { IAppointmentRepository } from '../../../appointment/domain/appointment.repository';
import { ForbiddenError } from '../../../../shared/domain/errors';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';
import type { AuditService } from '../../../../shared/infrastructure/audit';
import { ExecutionAppointmentNotFoundError } from '../../domain/inspection-execution.errors';
import type { ReportSyncMarkerOutput } from './declare-report-sync-pending.use-case';

export interface ClearReportSyncPendingInput {
  appointmentId: string;
  actor: AuthContext;
}

/**
 * Clear the external report "awaiting sync" marker (#8, US1/US2, D6).
 *
 * - **Inspector** ("Mark as synced", own-scope): only their own appointment.
 * - **AM/OP** (ops resolve, `report_sync.resolve`): any appointment, cross-tenant.
 *
 * Idempotent: clearing a job that is not awaiting sync returns a null marker without
 * error. Online-only. Every clear is audited with its actor.
 */
export class ClearReportSyncPendingUseCase {
  constructor(
    private readonly executionRepo: IInspectionExecutionRepository,
    private readonly appointmentRepo: IAppointmentRepository,
    private readonly authorizationService: AuthorizationService,
    private readonly auditService: AuditService,
  ) {}

  async execute(input: ClearReportSyncPendingInput): Promise<ReportSyncMarkerOutput> {
    const { appointmentId, actor } = input;

    // INSP clears via own-scope; AM/OP clear via the ops `report_sync.resolve` action.
    this.authorizationService.assertRoles(actor, ['AM', 'OP', 'INSP'], {
      action: 'report_sync.resolve',
      entityType: 'InspectionExecution',
    });
    const isInspector = actor.role === 'INSP';
    if (isInspector && !actor.inspectorId) {
      throw new ForbiddenError('INSPECTOR_NOT_LINKED', 'Inspector profile not linked to user account');
    }

    // Cross-tenant read (AM/OP are platform-wide; INSP narrowed to its own job below).
    const result = await this.appointmentRepo.findById(appointmentId, null);
    if (!result) {
      throw new ExecutionAppointmentNotFoundError();
    }
    const { appointment } = result;
    if (isInspector && appointment.inspectorId !== actor.inspectorId) {
      throw new ExecutionAppointmentNotFoundError();
    }

    const execution = await this.executionRepo.findByAppointmentId(appointmentId);
    if (!execution) {
      throw new ExecutionAppointmentNotFoundError();
    }

    const now = new Date();
    const changed = await this.executionRepo.clearReportSyncPending(
      appointmentId,
      now,
      actor.userId,
    );

    if (changed) {
      this.auditService.log({
        action: 'inspection_execution.report_sync_cleared',
        actorType: 'USER',
        actorId: actor.userId,
        entityType: 'InspectionExecution',
        entityId: execution.id,
        tenantId: appointment.tenantId,
        metadata: { appointmentId, clearedAt: now.toISOString(), byOps: !isInspector },
      });
    }

    return { appointmentId, reportSyncPending: null };
  }
}
