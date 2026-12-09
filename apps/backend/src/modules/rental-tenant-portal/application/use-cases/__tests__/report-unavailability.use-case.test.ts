import { describe, it, expect, vi } from 'vitest';
import { ReportUnavailabilityUseCase } from '../report-unavailability.use-case';
import { PortalAppointmentInactiveError } from '../../../domain/rental-tenant-portal.errors';
import {
  ConfirmationCycleAlreadyTerminalError,
} from '../../../../appointment/domain/confirmation-cycle.errors';

function makeUseCase(
  overrides: { status?: string; rentalTenantConfirmationStatus?: string; inspectorId?: string | null } = {},
) {
  const appointment = {
    id: 'appt-1',
    tenantId: 'tenant-1',
    status: overrides.status ?? 'SCHEDULED',
    rentalTenantConfirmationStatus: overrides.rentalTenantConfirmationStatus ?? 'PENDING',
    inspectorId: overrides.inspectorId === undefined ? 'inspector-1' : overrides.inspectorId,
  };
  const activityRepo = { save: vi.fn() };
  const appointmentRepo = {
    findById: vi.fn().mockResolvedValue({ appointment, contact: null, contacts: [], restrictions: [] }),
    update: vi.fn(),
    deleteRestrictionsByAppointmentId: vi.fn(),
    replaceRestrictions: vi.fn(),
    saveRestriction: vi.fn(),
  };
  const auditService = { log: vi.fn() };
  const tokenRepo = {
    tryClaim: vi.fn().mockResolvedValue(true),
    releaseClaim: vi.fn().mockResolvedValue(undefined),
  };
  const statusTransition = { execute: vi.fn().mockResolvedValue({}) };
  const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
  const uc = new ReportUnavailabilityUseCase(
    activityRepo as any,
    appointmentRepo as any,
    auditService as any,
    statusTransition as any,
    undefined,
    undefined,
    undefined,
    tokenRepo as any,
    undefined,
    logger as any,
  );
  return { uc, auditService, appointmentRepo, tokenRepo, statusTransition, logger };
}

const BASE_INPUT = {
  tokenId: 'token-1',
  appointmentId: 'appt-1',
  isReadOnly: false,
  isUsed: false,
  isPastConfirmCutoff: false,
  ipAddress: null,
  userAgent: null,
};

describe('ReportUnavailabilityUseCase — urgentMode derives from the confirm cutoff', () => {
  it('reports urgentMode=true past the confirm cutoff (token still valid)', async () => {
    const { uc, auditService } = makeUseCase();

    const result = await uc.execute({ ...BASE_INPUT, isPastConfirmCutoff: true });

    expect(result.urgentMode).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining({ urgentMode: true }) }),
    );
  });

  it('reports urgentMode=false before the cutoff', async () => {
    const { uc } = makeUseCase();

    const result = await uc.execute(BASE_INPUT);

    expect(result.urgentMode).toBe(false);
  });
});

describe('ReportUnavailabilityUseCase — a decline rejects the appointment', () => {
  it('transitions SCHEDULED → REJECTED as the system actor with TENANT_DECLINED', async () => {
    const { uc, statusTransition } = makeUseCase({ status: 'SCHEDULED' });

    await uc.execute(BASE_INPUT);

    expect(statusTransition.execute).toHaveBeenCalledTimes(1);
    expect(statusTransition.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        appointmentId: 'appt-1',
        targetStatus: 'REJECTED',
        rejectionReasonCode: 'TENANT_DECLINED',
        reason: expect.any(String),
        actor: expect.objectContaining({ role: 'SYS', tenantId: 'tenant-1' }),
      }),
    );
  });

  it('rejects from AWAITING_INSPECTOR too', async () => {
    const { uc, statusTransition } = makeUseCase({ status: 'AWAITING_INSPECTOR' });

    await uc.execute(BASE_INPUT);

    expect(statusTransition.execute).toHaveBeenCalledWith(
      expect.objectContaining({ targetStatus: 'REJECTED' }),
    );
  });

  it('keeps the confirmation status UNAVAILABLE, not NO_RESPONSE', async () => {
    // NO_RESPONSE is the T-1 sweep's label for a tenant who never replied. A
    // tenant who declined *did* reply, and left weekly availability behind.
    const { uc, appointmentRepo } = makeUseCase();

    const result = await uc.execute(BASE_INPUT);

    expect(result.rentalTenantConfirmationStatus).toBe('UNAVAILABLE');
    const written = appointmentRepo.update.mock.calls.map((c) => c[2]);
    expect(written).toContainEqual(
      expect.objectContaining({ rentalTenantConfirmationStatus: 'UNAVAILABLE' }),
    );
    expect(JSON.stringify(written)).not.toContain('NO_RESPONSE');
  });

  it('is idempotent: a replayed decline on an already-rejected appointment does not transition again', async () => {
    const { uc, statusTransition } = makeUseCase({
      status: 'REJECTED',
      rentalTenantConfirmationStatus: 'UNAVAILABLE',
    });

    await uc.execute(BASE_INPUT);

    expect(statusTransition.execute).not.toHaveBeenCalled();
  });

  it('heals a decline whose rejection never landed', async () => {
    // The confirmation-status write commits before the transition. If the
    // transition then failed, the appointment is UNAVAILABLE but still
    // SCHEDULED — and the plain idempotency short-circuit would report the
    // tenant's retry as a success while leaving it on the inspector's run
    // forever. The retry has to re-drive the rejection instead.
    const { uc, statusTransition } = makeUseCase({
      status: 'SCHEDULED',
      rentalTenantConfirmationStatus: 'UNAVAILABLE',
    });

    const result = await uc.execute(BASE_INPUT);

    expect(result.rentalTenantConfirmationStatus).toBe('UNAVAILABLE');
    expect(statusTransition.execute).toHaveBeenCalledWith(
      expect.objectContaining({ targetStatus: 'REJECTED', rejectionReasonCode: 'TENANT_DECLINED' }),
    );
  });

  it('does not re-reject an appointment that moved on to a dead status', async () => {
    const { uc, statusTransition } = makeUseCase({
      status: 'CANCELLED',
      rentalTenantConfirmationStatus: 'UNAVAILABLE',
    });

    await uc.execute(BASE_INPUT);

    expect(statusTransition.execute).not.toHaveBeenCalled();
  });

  it('still persists the weekly availability the tenant submitted', async () => {
    const { uc, appointmentRepo } = makeUseCase();

    await uc.execute({
      ...BASE_INPUT,
      restrictions: {
        isHome: false,
        unavailableDaysJson: null,
        unavailableHoursJson: null,
        availableSlotsJson: [{ dayOfWeek: 'MON', start: '09:00', end: '12:00' }],
        notes: null,
      },
    });

    expect(appointmentRepo.replaceRestrictions).toHaveBeenCalledWith(
      'appt-1',
      expect.objectContaining({
        source: 'RENTAL_TENANT_PORTAL',
        availableSlotsJson: [{ dayOfWeek: 'MON', start: '09:00', end: '12:00' }],
      }),
    );
  });
});

describe('ReportUnavailabilityUseCase — the portal link survives a decline', () => {
  it('releases the token claim so change-time still works afterwards', async () => {
    const { uc, tokenRepo } = makeUseCase();

    await uc.execute(BASE_INPUT);

    expect(tokenRepo.tryClaim).toHaveBeenCalledWith('token-1', 'appt-1');
    expect(tokenRepo.releaseClaim).toHaveBeenCalledWith('token-1', 'appt-1');
  });

  it('does not fail the decline when handing the link back fails', async () => {
    // Everything else is already committed at that point; a thrown error would
    // report a working decline as broken and the retry would short-circuit.
    const { uc, tokenRepo, logger } = makeUseCase();
    tokenRepo.releaseClaim.mockRejectedValue(new Error('db down'));

    await expect(uc.execute(BASE_INPUT)).resolves.toMatchObject({
      rentalTenantConfirmationStatus: 'UNAVAILABLE',
    });
    // Swallowed, but never invisible.
    expect(logger.error).toHaveBeenCalled();
  });

  it('keeps the claim held when the decline itself fails', async () => {
    const { uc, tokenRepo, statusTransition } = makeUseCase();
    statusTransition.execute.mockRejectedValueOnce(new Error('boom'));

    await expect(uc.execute(BASE_INPUT)).rejects.toThrow('boom');

    // Exactly one release — the rollback path, not a second "keep it alive" call.
    expect(tokenRepo.releaseClaim).toHaveBeenCalledTimes(1);
  });
});

describe('ReportUnavailabilityUseCase — dead statuses', () => {
  it.each(['DRAFT', 'DONE', 'CANCELLED'])('refuses to act on %s', async (status) => {
    const { uc } = makeUseCase({ status });

    await expect(uc.execute(BASE_INPUT)).rejects.toBeInstanceOf(PortalAppointmentInactiveError);
  });
});

describe('ReportUnavailabilityUseCase — WI-B1: narrow the cycle-service fallback (#484, #495)', () => {
  function makeUseCaseWithCycle(markUnavailableImpl: () => Promise<unknown>) {
    const appointment = { id: 'appt-1', tenantId: 'tenant-1', status: 'SCHEDULED', rentalTenantConfirmationStatus: 'PENDING' };
    const activityRepo = { save: vi.fn() };
    const appointmentRepo = {
      findById: vi.fn().mockResolvedValue({ appointment, contact: null, contacts: [], restrictions: [] }),
      update: vi.fn(),
      replaceRestrictions: vi.fn(),
    };
    const auditService = { log: vi.fn() };
    const tokenRepo = { tryClaim: vi.fn().mockResolvedValue(true), releaseClaim: vi.fn().mockResolvedValue(undefined) };
    const statusTransition = { execute: vi.fn().mockResolvedValue({}) };
    const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
    const cycleService = { markUnavailable: vi.fn().mockImplementation(markUnavailableImpl) };
    const uc = new ReportUnavailabilityUseCase(
      activityRepo as any,
      appointmentRepo as any,
      auditService as any,
      statusTransition as any,
      undefined,
      undefined,
      undefined,
      tokenRepo as any,
      cycleService as any,
      logger as any,
    );
    return { uc, appointmentRepo, tokenRepo, statusTransition };
  }

  it('rethrows a terminal-cycle error and does NOT fall back to a denorm write', async () => {
    const { uc, appointmentRepo, tokenRepo } = makeUseCaseWithCycle(() =>
      Promise.reject(new ConfirmationCycleAlreadyTerminalError()),
    );

    await expect(uc.execute(BASE_INPUT)).rejects.toBeInstanceOf(ConfirmationCycleAlreadyTerminalError);
    expect(appointmentRepo.update).not.toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({ rentalTenantConfirmationStatus: 'UNAVAILABLE' }),
    );
    expect(tokenRepo.releaseClaim).toHaveBeenCalledWith('token-1', 'appt-1');
  });

  it('rethrows a transient DB error and does NOT fall back to a denorm write', async () => {
    const { uc, appointmentRepo } = makeUseCaseWithCycle(() => Promise.reject(new Error('db down')));

    await expect(uc.execute(BASE_INPUT)).rejects.toThrow('db down');
    expect(appointmentRepo.update).not.toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({ rentalTenantConfirmationStatus: 'UNAVAILABLE' }),
    );
  });

  // O-11: markUnavailable now CREATES a cycle when none exists, so the use case no
  // longer catches ConfirmationCycleNotFoundError nor writes the denorm itself — the
  // service owns the UNAVAILABLE write. The old "denorm fallback" path is gone.
  it('lets the cycle service own the UNAVAILABLE write — no denorm fallback (O-11)', async () => {
    const { uc, appointmentRepo, statusTransition } = makeUseCaseWithCycle(() => Promise.resolve());

    await uc.execute(BASE_INPUT);

    expect(appointmentRepo.update).not.toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({ rentalTenantConfirmationStatus: 'UNAVAILABLE' }),
    );
    expect(statusTransition.execute).toHaveBeenCalledWith(
      expect.objectContaining({ targetStatus: 'REJECTED' }),
    );
  });
});

describe('ReportUnavailabilityUseCase — C7 #35 inspector notice on tenant cancel', () => {
  function makeUseCaseWithNotifier(
    overrides: { status?: string; inspectorId?: string | null; rentalTenantConfirmationStatus?: string } = {},
  ) {
    const appointment = {
      id: 'appt-1',
      tenantId: 'tenant-1',
      status: overrides.status ?? 'SCHEDULED',
      rentalTenantConfirmationStatus: overrides.rentalTenantConfirmationStatus ?? 'PENDING',
      inspectorId: overrides.inspectorId === undefined ? 'inspector-1' : overrides.inspectorId,
    };
    const activityRepo = { save: vi.fn() };
    const appointmentRepo = {
      findById: vi.fn().mockResolvedValue({ appointment, contact: null, contacts: [], restrictions: [] }),
      update: vi.fn(),
      replaceRestrictions: vi.fn(),
    };
    const auditService = { log: vi.fn() };
    // Mirror the real transition: SCHEDULED/AWAITING_INSPECTOR → REJECTED nulls the
    // assigned inspector. This guards that the notice captures the inspector BEFORE
    // the rejection — reading it afterwards would yield null and the test would fail.
    const statusTransition = {
      execute: vi.fn().mockImplementation(async () => {
        appointment.inspectorId = null;
        return {};
      }),
    };
    const logger = { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() };
    const inspectorNotifier = {
      execute: vi.fn().mockResolvedValue({ noticeId: 'notice-1', created: true }),
    };
    const uc = new ReportUnavailabilityUseCase(
      activityRepo as any,
      appointmentRepo as any,
      auditService as any,
      statusTransition as any,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      logger as any,
      inspectorNotifier as any,
    );
    return { uc, inspectorNotifier, statusTransition };
  }

  it('emits a non-critical TENANT_CANCELLED notice to the inspector assigned before the rejection', async () => {
    const { uc, inspectorNotifier, statusTransition } = makeUseCaseWithNotifier({ inspectorId: 'inspector-1' });

    const result = await uc.execute(BASE_INPUT);

    expect(result.rentalTenantConfirmationStatus).toBe('UNAVAILABLE');
    expect(statusTransition.execute).toHaveBeenCalledWith(
      expect.objectContaining({ targetStatus: 'REJECTED' }),
    );
    expect(inspectorNotifier.execute).toHaveBeenCalledTimes(1);
    const arg = inspectorNotifier.execute.mock.calls[0][0];
    expect(arg).toMatchObject({
      type: 'TENANT_CANCELLED',
      inspectorIds: ['inspector-1'],
      dedupeKey: 'portal-cancelled:appt-1:token-1',
    });
    // The job is now REJECTED and unassigned, so it must NOT deep-link to /schedule/:id;
    // the notice falls back to the inspector's Announcements inbox (default target).
    expect(arg.targetPath).toBeUndefined();
    expect(typeof arg.title).toBe('string');
    expect(arg.title.length).toBeGreaterThan(0);
    expect(typeof arg.body).toBe('string');
    expect(arg.body.length).toBeGreaterThan(0);
    expect(arg.critical).toBeUndefined();
  });

  it('does not emit when the appointment has no assigned inspector (AWAITING_INSPECTOR)', async () => {
    const { uc, inspectorNotifier } = makeUseCaseWithNotifier({ status: 'AWAITING_INSPECTOR', inspectorId: null });

    await uc.execute(BASE_INPUT);

    expect(inspectorNotifier.execute).not.toHaveBeenCalled();
  });

  it('does not emit on the idempotent already-UNAVAILABLE healing path (no new cancel event)', async () => {
    const { uc, inspectorNotifier } = makeUseCaseWithNotifier({
      inspectorId: 'inspector-1',
      rentalTenantConfirmationStatus: 'UNAVAILABLE',
    });

    await uc.execute(BASE_INPUT);

    expect(inspectorNotifier.execute).not.toHaveBeenCalled();
  });

  it('never fails the decline when the notice emit throws (best-effort side effect)', async () => {
    const { uc, inspectorNotifier } = makeUseCaseWithNotifier({ inspectorId: 'inspector-1' });
    inspectorNotifier.execute.mockRejectedValueOnce(new Error('notice bus down'));

    const result = await uc.execute(BASE_INPUT);

    expect(result.rentalTenantConfirmationStatus).toBe('UNAVAILABLE');
  });
});
