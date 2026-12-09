import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeclareReportSyncPendingUseCase } from './declare-report-sync-pending.use-case';
import { AuthorizationService } from '../../../../shared/domain/authorization.service';
import { ForbiddenError } from '../../../../shared/domain/errors';
import {
  ReportSyncNotDoneError,
  ReportSyncNotApplicableError,
  ExecutionAppointmentNotFoundError,
} from '../../domain/inspection-execution.errors';

const INSP = { userId: 'user-1', tenantId: null, branchId: null, role: 'INSP' as const, inspectorId: 'insp-1' };
const DECLARED_AT = new Date('2026-12-03T09:00:00.000Z');

function makeExecution(opts: { finished?: boolean; pending?: boolean; pendingAt?: Date; inspectorId?: string } = {}) {
  const pendingAt = opts.pending ? (opts.pendingAt ?? DECLARED_AT) : null;
  return {
    id: 'exec-1',
    inspectorId: opts.inspectorId ?? 'insp-1',
    reportSyncPendingAt: pendingAt,
    isFinished: () => opts.finished ?? true,
    isReportSyncPending: () => opts.pending ?? false,
  };
}

function build(overrides: {
  appointment?: Record<string, unknown>;
  firstExecution?: unknown;
  afterExecution?: unknown;
  effectiveApps?: unknown[];
  declareResult?: boolean;
} = {}) {
  const executionRepo = {
    findByAppointmentId: vi.fn(),
    declareReportSyncPending: vi.fn().mockResolvedValue(overrides.declareResult ?? true),
  };
  // First call validates; second call re-reads the authoritative marker.
  executionRepo.findByAppointmentId
    .mockResolvedValueOnce(
      'firstExecution' in overrides ? overrides.firstExecution : makeExecution({ finished: true }),
    )
    .mockResolvedValueOnce(
      'afterExecution' in overrides
        ? overrides.afterExecution
        : makeExecution({ finished: true, pending: true }),
    );
  const appointmentRepo = {
    findById: vi.fn().mockResolvedValue({
      appointment: {
        id: 'appt-1',
        tenantId: 'tenant-1',
        branchId: 'branch-1',
        status: 'DONE',
        inspectorId: 'insp-1',
        ...overrides.appointment,
      },
    }),
  };
  const appCredentialRepo = {
    findEffectiveForAppointment: vi
      .fn()
      .mockResolvedValue('effectiveApps' in overrides ? overrides.effectiveApps : [{ id: 'app-1' }]),
  };
  const auditService = { log: vi.fn() };
  const useCase = new DeclareReportSyncPendingUseCase(
    executionRepo as never,
    appointmentRepo as never,
    appCredentialRepo as never,
    new AuthorizationService(auditService as never),
    auditService as never,
  );
  return { useCase, executionRepo, appointmentRepo, appCredentialRepo, auditService };
}

describe('DeclareReportSyncPendingUseCase', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('declares awaiting sync on the inspector own DONE job with a linked app', async () => {
    const t = build();
    const result = await t.useCase.execute({ appointmentId: 'appt-1', actor: INSP });

    expect(t.executionRepo.declareReportSyncPending).toHaveBeenCalledWith('appt-1', expect.any(Date), 'user-1');
    expect(t.auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'inspection_execution.report_sync_declared' }),
    );
    expect(result).toEqual({ appointmentId: 'appt-1', reportSyncPending: { declaredAt: DECLARED_AT.toISOString() } });
  });

  it('is idempotent: a re-declare still returns the current marker without an audit', async () => {
    const t = build({ declareResult: false });
    const result = await t.useCase.execute({ appointmentId: 'appt-1', actor: INSP });

    expect(t.auditService.log).not.toHaveBeenCalled();
    expect(result.reportSyncPending).toEqual({ declaredAt: DECLARED_AT.toISOString() });
  });

  it('rejects a job that is not DONE', async () => {
    const t = build({ appointment: { status: 'SCHEDULED' } });
    await expect(t.useCase.execute({ appointmentId: 'appt-1', actor: INSP })).rejects.toBeInstanceOf(
      ReportSyncNotDoneError,
    );
    expect(t.executionRepo.declareReportSyncPending).not.toHaveBeenCalled();
  });

  it('rejects when the execution is not finished', async () => {
    const t = build({ firstExecution: makeExecution({ finished: false }) });
    await expect(t.useCase.execute({ appointmentId: 'appt-1', actor: INSP })).rejects.toBeInstanceOf(
      ReportSyncNotDoneError,
    );
  });

  it('rejects when the job has no effective app in the Apps tab', async () => {
    const t = build({ effectiveApps: [] });
    await expect(t.useCase.execute({ appointmentId: 'appt-1', actor: INSP })).rejects.toBeInstanceOf(
      ReportSyncNotApplicableError,
    );
    expect(t.appCredentialRepo.findEffectiveForAppointment).toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      'branch-1',
    );
  });

  it('rejects an appointment that is not the inspector own job', async () => {
    const t = build({ appointment: { inspectorId: 'other' } });
    await expect(t.useCase.execute({ appointmentId: 'appt-1', actor: INSP })).rejects.toBeInstanceOf(
      ExecutionAppointmentNotFoundError,
    );
  });

  it('forbids a non-inspector actor', async () => {
    const t = build();
    await expect(
      t.useCase.execute({ appointmentId: 'appt-1', actor: { ...INSP, role: 'OP', inspectorId: null } as never }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});
