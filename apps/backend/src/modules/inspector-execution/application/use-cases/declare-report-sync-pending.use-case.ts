import type { AuthContext } from '@properfy/shared';
import type { IInspectionExecutionRepository } from '../../domain/inspection-execution.repository';
import type { IAppointmentRepository } from '../../../appointment/domain/appointment.repository';
import type { IAppCredentialRepository } from '../../../app-credential/domain/app-credential.repository';
import { ForbiddenError } from '../../../../shared/domain/errors';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';
import type { AuditService } from '../../../../shared/infrastructure/audit';
import {
  ExecutionAppointmentNotFoundError,
  ReportSyncNotDoneError,
  ReportSyncNotApplicableError,
} from '../../domain/inspection-execution.errors';

export interface DeclareReportSyncPendingInput {
  appointmentId: string;
  actor: AuthContext;
}

export interface ReportSyncMarkerOutput {
  appointmentId: string;
  reportSyncPending: { declaredAt: string } | null;
}

/**
 * Inspector declares the external report "not synced yet" (#8, US1 / D3). Set at
 * check-out "No" and re-settable from the appointment detail later. Online-only (the
 * route never routes through the PWA offline queue). Idempotent: re-declaring a job
 * already awaiting sync returns the same marker without error. The job stays `DONE` —
 * this is an orthogonal flag, never a status change.
 *
 * Valid only on the inspector's OWN finished (DONE) job that has at least one app in
 * its "Apps" tab (an effective app credential — explicitly linked to the appointment
 * or an agency default). Without an app there is nothing to sync.
 */
export class DeclareReportSyncPendingUseCase {
  constructor(
    private readonly executionRepo: IInspectionExecutionRepository,
    private readonly appointmentRepo: IAppointmentRepository,
    private readonly appCredentialRepo: IAppCredentialRepository,
    private readonly authorizationService: AuthorizationService,
    private readonly auditService: AuditService,
  ) {}

  async execute(input: DeclareReportSyncPendingInput): Promise<ReportSyncMarkerOutput> {
    const { appointmentId, actor } = input;

    this.authorizationService.assertRoles(actor, ['INSP'], {
      action: 'appointment.mark_done',
      entityType: 'InspectionExecution',
    });
    if (!actor.inspectorId) {
      throw new ForbiddenError('INSPECTOR_NOT_LINKED', 'Inspector profile not linked to user account');
    }

    // Cross-tenant read; narrowed to the inspector's own appointment below.
    const result = await this.appointmentRepo.findById(appointmentId, null);
    if (!result || result.appointment.inspectorId !== actor.inspectorId) {
      throw new ExecutionAppointmentNotFoundError();
    }
    const { appointment } = result;

    if (appointment.status !== 'DONE') {
      throw new ReportSyncNotDoneError();
    }

    const execution = await this.executionRepo.findByAppointmentId(appointmentId);
    if (!execution || !execution.isFinished()) {
      throw new ReportSyncNotDoneError();
    }
    if (execution.inspectorId !== actor.inspectorId) {
      throw new ExecutionAppointmentNotFoundError();
    }

    // The "awaiting sync" flag only applies when the job has an app to sync to —
    // the same effective apps surfaced in the inspector's "Apps" tab (explicit
    // appointment links + agency defaults).
    const effectiveApps = await this.appCredentialRepo.findEffectiveForAppointment(
      appointment.id,
      appointment.tenantId,
      appointment.branchId,
    );
    if (effectiveApps.length === 0) {
      throw new ReportSyncNotApplicableError();
    }

    const now = new Date();
    const changed = await this.executionRepo.declareReportSyncPending(
      appointmentId,
      now,
      actor.userId,
    );

    if (changed) {
      this.auditService.log({
        action: 'inspection_execution.report_sync_declared',
        actorType: 'USER',
        actorId: actor.userId,
        entityType: 'InspectionExecution',
        entityId: execution.id,
        tenantId: appointment.tenantId,
        metadata: { appointmentId, declaredAt: now.toISOString() },
      });
    }

    // Re-read to return the authoritative marker (idempotent path keeps the original
    // declaredAt). A concurrent clear is reflected too.
    const latest = await this.executionRepo.findByAppointmentId(appointmentId);
    const declaredAt =
      latest?.isReportSyncPending() && latest.reportSyncPendingAt
        ? latest.reportSyncPendingAt.toISOString()
        : null;

    return {
      appointmentId,
      reportSyncPending: declaredAt ? { declaredAt } : null,
    };
  }
}
