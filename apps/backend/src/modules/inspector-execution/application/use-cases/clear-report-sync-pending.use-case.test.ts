import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClearReportSyncPendingUseCase } from './clear-report-sync-pending.use-case';
import { AuthorizationService } from '../../../../shared/domain/authorization.service';
import { ForbiddenError } from '../../../../shared/domain/errors';
import { ExecutionAppointmentNotFoundError } from '../../domain/inspection-execution.errors';

const INSP = { userId: 'user-1', tenantId: null, branchId: null, role: 'INSP' as const, inspectorId: 'insp-1' };
const OP = { userId: 'op-1', tenantId: null, branchId: null, role: 'OP' as const, inspectorId: null };
const CL = { userId: 'cl-1', tenantId: 'tenant-1', branchId: null, role: 'CL_ADMIN' as const, inspectorId: null };

function build(overrides: { appointment?: Record<string, unknown>; execution?: unknown; clearResult?: boolean } = {}) {
  const executionRepo = {
    findByAppointmentId: vi.fn().mockResolvedValue(overrides.execution ?? { id: 'exec-1' }),
    clearReportSyncPending: vi.fn().mockResolvedValue(overrides.clearResult ?? true),
  };
  const appointmentRepo = {
    findById: vi.fn().mockResolvedValue({
      appointment: { id: 'appt-1', tenantId: 'tenant-1', status: 'DONE', inspectorId: 'insp-1', ...overrides.appointment },
    }),
  };
  const auditService = { log: vi.fn() };
  const useCase = new ClearReportSyncPendingUseCase(
    executionRepo as never,
    appointmentRepo as never,
    new AuthorizationService(auditService as never),
    auditService as never,
  );
  return { useCase, executionRepo, appointmentRepo, auditService };
}

describe('ClearReportSyncPendingUseCase', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('lets the inspector clear their own job and records the actor', async () => {
    const t = build();
    const result = await t.useCase.execute({ appointmentId: 'appt-1', actor: INSP });

    expect(t.executionRepo.clearReportSyncPending).toHaveBeenCalledWith('appt-1', expect.any(Date), 'user-1');
    expect(t.auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'inspection_execution.report_sync_cleared', metadata: expect.objectContaining({ byOps: false }) }),
    );
    expect(result).toEqual({ appointmentId: 'appt-1', reportSyncPending: null });
  });

  it('lets AM/OP clear any job cross-tenant (byOps metadata)', async () => {
    const t = build();
    await t.useCase.execute({ appointmentId: 'appt-1', actor: OP });

    expect(t.appointmentRepo.findById).toHaveBeenCalledWith('appt-1', null);
    expect(t.auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining({ byOps: true }) }),
    );
  });

  it('is idempotent: clearing an already-clear job returns null without an audit', async () => {
    const t = build({ clearResult: false });
    const result = await t.useCase.execute({ appointmentId: 'appt-1', actor: OP });

    expect(t.auditService.log).not.toHaveBeenCalled();
    expect(result.reportSyncPending).toBeNull();
  });

  it('refuses an inspector clearing another inspector job (404)', async () => {
    const t = build({ appointment: { inspectorId: 'other' } });
    await expect(t.useCase.execute({ appointmentId: 'appt-1', actor: INSP })).rejects.toBeInstanceOf(
      ExecutionAppointmentNotFoundError,
    );
    expect(t.executionRepo.clearReportSyncPending).not.toHaveBeenCalled();
  });

  it('forbids an agency role entirely', async () => {
    const t = build();
    await expect(t.useCase.execute({ appointmentId: 'appt-1', actor: CL as never })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});
