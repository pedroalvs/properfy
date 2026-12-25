import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ExecuteStatusTransitionUseCase } from '../../../src/modules/appointment/application/use-cases/execute-status-transition.use-case';
import { AppointmentEntity } from '../../../src/modules/appointment/domain/appointment.entity';
import {
  AppointmentNotFoundError,
  AppointmentAccessDeniedError,
  AppointmentInvalidTransitionError,
  AppointmentTransitionNotPermittedError,
  AppointmentReasonRequiredError,
  AppointmentDoneCheckerInvalidRoleError,
  AppointmentInspectorRequiredError,
  AppointmentTenantConfirmationRequiredError,
  AppointmentServiceGroupRequiredError,
  AppointmentDateInPastError,
} from '../../../src/modules/appointment/domain/appointment.errors';
import { UserEntity } from '../../../src/modules/auth/domain/user.entity';
import type { AppointmentWithRelations } from '../../../src/modules/appointment/domain/appointment.repository';
import type { AuthContext } from '@properfy/shared';
import { todayInTzDateString, PLATFORM_TIMEZONE } from '@properfy/shared';
import { AuthorizationService } from '../../../src/shared/domain/authorization.service';
import { ForbiddenError } from '../../../src/shared/domain/errors';
import { DomainEventBus, APPOINTMENT_EVENTS } from '../../../src/shared/application/events/domain-event-bus';

// --- Date helpers (anchored to "today" in the platform tz, so the re-activation
// date guard reads them deterministically regardless of when the suite runs) ---

const TODAY_CIVIL = todayInTzDateString(PLATFORM_TIMEZONE);
function civilToUtcMidnight(civil: string): Date {
  return new Date(`${civil}T00:00:00.000Z`);
}
function shiftCivilDays(civil: string, days: number): string {
  const d = civilToUtcMidnight(civil);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/** scheduled_date is a civil date stored at UTC midnight. */
const TODAY_SCHEDULED_DATE = civilToUtcMidnight(TODAY_CIVIL);
const FUTURE_SCHEDULED_DATE = civilToUtcMidnight(shiftCivilDays(TODAY_CIVIL, 30));
const PAST_SCHEDULED_DATE = civilToUtcMidnight(shiftCivilDays(TODAY_CIVIL, -10));

// --- Helpers ---

function makeAppointment(overrides: Partial<ConstructorParameters<typeof AppointmentEntity>[0]> = {}): AppointmentEntity {
  return new AppointmentEntity({
    id: 'appt-1',
    tenantId: 'tenant-1',
    branchId: 'branch-1',
    propertyId: 'prop-1',
    serviceTypeId: 'st-1',
    inspectorId: null,
    status: 'DRAFT',
    // Future by default so the re-activation past-date guard (check 6c) does not
    // trip on activation transitions; past-date cases override this explicitly.
    scheduledDate: FUTURE_SCHEDULED_DATE,
    timeSlotStart: '09:00', timeSlotEnd: '12:00',
    keyRequired: false,
    meetingLocation: null,
    keyLocation: null,
    rentalTenantConfirmationStatus: 'PENDING',
    priceAmount: 200,
    payoutAmount: 140,
    pricingRuleSnapshotJson: {},
    notes: null,
    customFieldsJson: null,
    reason: null,
    createdByUserId: 'user-1',
    doneMarkedByUserId: null,
    doneCheckedByUserId: null,
    doneCheckedAt: null,
    serviceGroupId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...overrides,
  });
}

function makeWithRelations(
  overrides: Partial<ConstructorParameters<typeof AppointmentEntity>[0]> = {},
): AppointmentWithRelations {
  return {
    appointment: makeAppointment(overrides),
    contact: null,
    restrictions: [],
  };
}

function makeUserEntity(role: 'AM' | 'OP' | 'CL_ADMIN' | 'CL_USER' | 'INSP'): UserEntity {
  return new UserEntity({
    id: 'checker-1',
    tenantId: null,
    branchId: null,
    role,
    name: 'Test User',
    email: 'test@example.com',
    phone: null,
    status: 'ACTIVE',
    passwordHash: 'hash',
    totpSecret: null,
    totpEnabled: false,
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  });
}

function makeActor(role: AuthContext['role'], overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    userId: 'actor-1',
    tenantId: role === 'AM' || role === 'OP' ? null : 'tenant-1',
    role,
    branchId: null,
    inspectorId: null,
    ...overrides,
  };
}

// --- Mocks ---

const appointmentRepo = {
  findById: vi.fn(),
  findAll: vi.fn(),
  count: vi.fn(),
  save: vi.fn(),
  update: vi.fn(),
  saveContact: vi.fn(),
  updateContact: vi.fn(),
  saveRestriction: vi.fn(),
  deleteRestrictionsByAppointmentId: vi.fn(),
  replaceRestrictions: vi.fn(),
};

const userRepo = {
  findById: vi.fn(),
  findByIdAndTenantId: vi.fn(),
  findByEmail: vi.fn(),
  findByTenantId: vi.fn(),
  countByTenantId: vi.fn(),
  save: vi.fn(),
  update: vi.fn(),
  resetPassword: vi.fn(),
  revokeAllSessions: vi.fn(),
};

const auditService = {
  log: vi.fn(),
};

const onDoneHandler = {
  execute: vi.fn().mockResolvedValue(undefined),
};

const onTransitionHandler = {
  execute: vi.fn().mockResolvedValue(undefined),
};

const serviceGroupRepo = {
  findStatusById: vi.fn().mockResolvedValue('PUBLISHED'),
};

const logger = {
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
};

const inspectorRepo = {
  findById: vi.fn(),
  findByEmail: vi.fn(),
  findByUserId: vi.fn(),
  linkUserId: vi.fn(),
  findAll: vi.fn(),
  count: vi.fn(),
  save: vi.fn(),
  update: vi.fn(),
  findByRegionId: vi.fn(),
};

const idempotencyService = {
  get: vi.fn().mockResolvedValue(null),
  set: vi.fn().mockResolvedValue(undefined),
};

const tenantRepo = {
  findById: vi.fn(),
  findByLegalName: vi.fn(),
  findAll: vi.fn(),
  count: vi.fn(),
  save: vi.fn(),
  update: vi.fn(),
};

const serviceTypeRepo = {
  findById: vi.fn(),
  findByCode: vi.fn(),
  findAll: vi.fn(),
  count: vi.fn(),
  save: vi.fn(),
  update: vi.fn(),
};

function makeUseCase(opts: { withOnDoneHandler?: boolean; withOnTransitionHandler?: boolean; withTenantRepo?: boolean; withAuthorizationService?: boolean; withServiceTypeRepo?: boolean; domainEventBus?: DomainEventBus; withServiceGroupRepo?: boolean } = {}) {
  return new ExecuteStatusTransitionUseCase(
    appointmentRepo as any,
    userRepo as any,
    inspectorRepo as any,
    idempotencyService as any,
    auditService as any,
    new AuthorizationService(auditService as any),
    opts.withOnDoneHandler ? onDoneHandler : undefined,
    opts.withOnTransitionHandler ? onTransitionHandler : undefined,
    opts.withServiceTypeRepo ? (serviceTypeRepo as any) : undefined,
    opts.domainEventBus,
    undefined,
    undefined,
    opts.withServiceGroupRepo ? (serviceGroupRepo as any) : undefined,
    logger as any,
  );
}


beforeEach(() => {
  vi.clearAllMocks();
  appointmentRepo.update.mockResolvedValue(undefined);
  onDoneHandler.execute.mockResolvedValue(undefined);
  onTransitionHandler.execute.mockResolvedValue(undefined);
  serviceGroupRepo.findStatusById.mockResolvedValue('PUBLISHED');
});

// =============================================================================
// Valid transitions
// =============================================================================

describe('ExecuteStatusTransitionUseCase – valid transitions', () => {
  it('DRAFT → AWAITING_INSPECTOR (OP actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT', serviceGroupId: 'sg-1' }));
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'AWAITING_INSPECTOR',
      actor: makeActor('OP'),
    });
    expect(result.status).toBe('AWAITING_INSPECTOR');
    expect(result.previousStatus).toBe('DRAFT');
    // Trailing `undefined`: no caller transaction, so the write is unwrapped.
    expect(appointmentRepo.update).toHaveBeenCalledWith('appt-1', 'tenant-1', expect.objectContaining({ status: 'AWAITING_INSPECTOR' }), undefined);
  });

  it('DRAFT → REJECTED with reason (AM actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT' }));
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Invalid property',
      actor: makeActor('AM'),
    });
    expect(result.status).toBe('REJECTED');
    expect(result.reason).toBe('Invalid property');
  });

  it('DRAFT → CANCELLED with reason (CL_ADMIN actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT' }));
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      actor: makeActor('CL_ADMIN'),
    });
    expect(result.status).toBe('CANCELLED');
    expect(result.reason).toBe('Client request');
  });

  it('AWAITING_INSPECTOR → SCHEDULED with inspectorId (OP actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });
    expect(result.status).toBe('SCHEDULED');
    expect(result.inspectorId).toBe('insp-1');
  });

  it('AWAITING_INSPECTOR → CANCELLED with reason (CL_USER actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'No longer needed',
      actor: makeActor('CL_USER', { clUserPermissions: ['cancel_appointments'] }),
    });
    expect(result.status).toBe('CANCELLED');
  });

  it('AWAITING_INSPECTOR → REJECTED with reason (AM actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Duplicate',
      actor: makeActor('AM'),
    });
    expect(result.status).toBe('REJECTED');
  });

  it('SCHEDULED → DONE with doneCheckedByUserId (INSP actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('OP'));
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      doneCheckedByUserId: 'checker-1',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });
    expect(result.status).toBe('DONE');
    expect(result.doneCheckedByUserId).toBe('checker-1');
    expect(result.doneCheckedAt).toBeInstanceOf(Date);
  });

  it('SCHEDULED → CANCELLED with reason (AM actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Emergency cancellation',
      actor: makeActor('AM'),
    });
    expect(result.status).toBe('CANCELLED');
  });

  it('SCHEDULED → REJECTED with reason (OP actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Property inaccessible',
      actor: makeActor('OP'),
    });
    expect(result.status).toBe('REJECTED');
  });

  it('REJECTED → DRAFT with reason (AM actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'REJECTED', reason: 'old reason' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DRAFT',
      reason: 'Reopening for review',
      actor: makeActor('AM'),
    });
    expect(result.status).toBe('DRAFT');
    expect(result.previousStatus).toBe('REJECTED');
  });

  it('REJECTED → AWAITING_INSPECTOR with reason (OP actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'REJECTED', serviceGroupId: 'sg-1' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'AWAITING_INSPECTOR',
      reason: 'Reopening for reassignment',
      actor: makeActor('OP'),
    });
    expect(result.status).toBe('AWAITING_INSPECTOR');
  });

  it('REJECTED → CANCELLED with reason (OP actor) — map bulk-cancel from a REJECTED selection', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'REJECTED', reason: 'old reason' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'No longer needed',
      actor: makeActor('OP'),
    });
    expect(result.status).toBe('CANCELLED');
    expect(result.previousStatus).toBe('REJECTED');
  });

  it('CANCELLED → DRAFT with reason (AM actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'CANCELLED', reason: 'cancelled before' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DRAFT',
      reason: 'Restoring appointment',
      actor: makeActor('AM'),
    });
    expect(result.status).toBe('DRAFT');
  });

  it('DONE → DRAFT with reason (AM only)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({
        status: 'DONE',
        doneCheckedByUserId: 'checker-1',
        doneCheckedAt: new Date(),
      }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DRAFT',
      reason: 'Incorrect execution',
      actor: makeActor('AM'),
    });
    expect(result.status).toBe('DRAFT');
    expect(result.doneCheckedByUserId).toBeNull();
    expect(result.doneCheckedAt).toBeNull();
  });

  it('DONE → REJECTED with reason (AM only)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DONE', doneCheckedByUserId: 'checker-1' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Fraud detected',
      actor: makeActor('AM'),
    });
    expect(result.status).toBe('REJECTED');
  });
});

// =============================================================================
// Error cases
// =============================================================================

describe('ExecuteStatusTransitionUseCase – error cases', () => {
  it('throws AppointmentNotFoundError when appointment is not found', async () => {
    appointmentRepo.findById.mockResolvedValue(null);
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'missing',
        targetStatus: 'AWAITING_INSPECTOR',
        actor: makeActor('AM'),
      }),
    ).rejects.toThrow(AppointmentNotFoundError);
  });

  it('throws AppointmentInvalidTransitionError for DRAFT → DONE', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT' }));
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'DONE',
        actor: makeActor('AM'),
      }),
    ).rejects.toThrow(AppointmentInvalidTransitionError);
  });

  it('throws AppointmentTransitionNotPermittedError when CL_USER tries DRAFT → AWAITING_INSPECTOR', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT' }));
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'AWAITING_INSPECTOR',
        actor: makeActor('CL_USER'),
      }),
    ).rejects.toThrow(AppointmentTransitionNotPermittedError);
  });

  it('throws AppointmentServiceGroupRequiredError when DRAFT → AWAITING_INSPECTOR with no serviceGroupId', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT', serviceGroupId: null }));
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'AWAITING_INSPECTOR',
        actor: makeActor('OP'),
      }),
    ).rejects.toThrow(AppointmentServiceGroupRequiredError);
  });

  it('throws AppointmentReasonRequiredError when reason is missing for DRAFT → CANCELLED', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT' }));
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'CANCELLED',
        actor: makeActor('AM'),
      }),
    ).rejects.toThrow(AppointmentReasonRequiredError);
  });

  it('allows SCHEDULED → DONE without doneCheckedByUserId (INSP finishing inspection)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });
    expect(result.status).toBe('DONE');
    expect(result.doneCheckedByUserId).toBeNull();
    expect(result.doneCheckedAt).toBeNull();
  });

  it('throws AppointmentDoneCheckerInvalidRoleError when checker is CL_USER', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('CL_USER'));
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'DONE',
        doneCheckedByUserId: 'checker-1',
        actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
      }),
    ).rejects.toThrow(AppointmentDoneCheckerInvalidRoleError);
  });

  it('throws AppointmentDoneCheckerInvalidRoleError when checker is not found', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    userRepo.findById.mockResolvedValue(null);
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'DONE',
        doneCheckedByUserId: 'nonexistent',
        actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
      }),
    ).rejects.toThrow(AppointmentDoneCheckerInvalidRoleError);
  });

  it('throws AppointmentInspectorRequiredError when inspectorId missing for SCHEDULED transition', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
    );
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'SCHEDULED',
        actor: makeActor('OP'),
      }),
    ).rejects.toThrow(AppointmentInspectorRequiredError);
  });

  it('throws AppointmentAccessDeniedError when INSP is not assigned to the appointment', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'other-insp' }),
    );
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'DONE',
        doneCheckedByUserId: 'checker-1',
        actor: makeActor('INSP', { userId: 'different-insp', tenantId: 'tenant-1', inspectorId: 'different-insp' }),
      }),
    ).rejects.toThrow(AppointmentAccessDeniedError);
  });

  it('throws AppointmentTransitionNotPermittedError when OP tries DONE → DRAFT', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DONE' }),
    );
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'DRAFT',
        reason: 'Some reason',
        actor: makeActor('OP'),
      }),
    ).rejects.toThrow(AppointmentTransitionNotPermittedError);
  });
});

// =============================================================================
// Side effect tests
// =============================================================================

describe('ExecuteStatusTransitionUseCase – side effects', () => {
  it('stores reason when transition requires it', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT' }));
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Agency request',
      actor: makeActor('AM'),
    });
    expect(appointmentRepo.update).toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({ reason: 'Agency request' }),
      undefined,
    );
  });

  it('clears reason when reopening to DRAFT (REJECTED → DRAFT requires reason but update sets it; CANCELLED → DRAFT sets reason)', async () => {
    // CANCELLED → DRAFT: requiresReason = true, so reason is set (not cleared)
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'CANCELLED', reason: 'old reason' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DRAFT',
      reason: 'Restoring',
      actor: makeActor('AM'),
    });
    expect(result.reason).toBe('Restoring');
  });

  it('clears reason when AWAITING_INSPECTOR → SCHEDULED (no requiresReason, no DRAFT)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });
    // No reason was set, fallback to appointment.reason which is null
    expect(result.reason).toBeNull();
  });

  it('sets reason on REJECTED → AWAITING_INSPECTOR (requiresReason is true)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'REJECTED', reason: 'previous reason', inspectorId: 'insp-1', serviceGroupId: 'sg-1' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'AWAITING_INSPECTOR',
      reason: 'Reopening for reassignment',
      actor: makeActor('OP'),
    });
    expect(result.reason).toBe('Reopening for reassignment');
  });

  it('clears reason on DRAFT → AWAITING_INSPECTOR (no requiresReason, targetStatus is not DRAFT)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DRAFT', reason: null, serviceGroupId: 'sg-1' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'AWAITING_INSPECTOR',
      actor: makeActor('OP'),
    });
    expect(result.reason).toBeNull();
  });

  it('sets inspectorId on SCHEDULED transition', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-99',
      actor: makeActor('OP'),
    });
    expect(result.inspectorId).toBe('insp-99');
    expect(appointmentRepo.update).toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({ inspectorId: 'insp-99' }),
      undefined,
    );
  });

  it('sets doneCheckedByUserId and doneCheckedAt on DONE transition', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('AM'));
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      doneCheckedByUserId: 'checker-1',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });
    expect(result.doneCheckedByUserId).toBe('checker-1');
    expect(result.doneCheckedAt).toBeInstanceOf(Date);
    expect(appointmentRepo.update).toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({
        doneCheckedByUserId: 'checker-1',
        doneCheckedAt: expect.any(Date),
      }),
      undefined,
    );
  });

  it('clears doneCheckedByUserId and doneCheckedAt on DONE → DRAFT reopen', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({
        status: 'DONE',
        doneCheckedByUserId: 'checker-1',
        doneCheckedAt: new Date('2026-01-01'),
      }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DRAFT',
      reason: 'Reopening',
      actor: makeActor('AM'),
    });
    expect(result.doneCheckedByUserId).toBeNull();
    expect(result.doneCheckedAt).toBeNull();
    expect(appointmentRepo.update).toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({
        doneMarkedByUserId: null,
        doneCheckedByUserId: null,
        doneCheckedAt: null,
      }),
      undefined,
    );
  });

  it('calls audit log with correct from/to status', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT', serviceGroupId: 'sg-1' }));
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'AWAITING_INSPECTOR',
      actor: makeActor('OP', { userId: 'user-op' }),
    });
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'appointment.status_transition',
        actorType: 'USER',
        actorId: 'user-op',
        entityType: 'Appointment',
        entityId: 'appt-1',
        tenantId: 'tenant-1',
        before: { status: 'DRAFT' },
        after: { status: 'AWAITING_INSPECTOR' },
      }),
    );
  });

  it('does not require inspectorId when appointment already has an inspector', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: 'existing-insp' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      actor: makeActor('OP'),
    });
    expect(result.status).toBe('SCHEDULED');
    expect(result.inspectorId).toBe('existing-insp');
  });
});

// =============================================================================
// DONE side effects (onDoneHandler)
// =============================================================================

describe('ExecuteStatusTransitionUseCase – DONE side effects', () => {
  it('calls onDoneHandler.execute when transitioning to DONE with cross-check', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('OP'));
    const uc = makeUseCase({ withOnDoneHandler: true });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      doneCheckedByUserId: 'checker-1',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    expect(onDoneHandler.execute).toHaveBeenCalledOnce();
    expect(onDoneHandler.execute).toHaveBeenCalledWith({ appointmentId: 'appt-1' });
  });

  it('does NOT call onDoneHandler when INSP marks DONE without cross-check', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    const uc = makeUseCase({ withOnDoneHandler: true });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    expect(onDoneHandler.execute).not.toHaveBeenCalled();
  });

  it('succeeds without onDoneHandler (backward compatibility)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    expect(result.status).toBe('DONE');
    expect(onDoneHandler.execute).not.toHaveBeenCalled();
  });

  it('transition still succeeds if onDoneHandler throws', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('OP'));
    onDoneHandler.execute.mockRejectedValueOnce(new Error('Financial entry creation failed'));

    const uc = makeUseCase({ withOnDoneHandler: true });
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      doneCheckedByUserId: 'checker-1',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    expect(result.status).toBe('DONE');
    expect(onDoneHandler.execute).toHaveBeenCalledOnce();
    // The failure must be logged, not silently swallowed — an unlogged failure
    // here is exactly what left production ledgers empty.
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ appointmentId: 'appt-1', targetStatus: 'DONE' }),
      expect.stringContaining('financial entries'),
    );
  });

  it('does NOT call onDoneHandler for non-DONE transitions', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
    );
    const uc = makeUseCase({ withOnDoneHandler: true });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });

    expect(onDoneHandler.execute).not.toHaveBeenCalled();
  });

  it('does NOT call onDoneHandler when reopening FROM DONE to DRAFT', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({
        status: 'DONE',
        doneCheckedByUserId: 'checker-1',
        doneCheckedAt: new Date(),
      }),
    );
    const uc = makeUseCase({ withOnDoneHandler: true });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DRAFT',
      reason: 'Reopening',
      actor: makeActor('AM'),
    });

    expect(onDoneHandler.execute).not.toHaveBeenCalled();
  });
});

// =============================================================================
// doneMarkedByUserId tracking (GAP-009)
// =============================================================================

describe('ExecuteStatusTransitionUseCase – doneMarkedByUserId', () => {
  it('sets doneMarkedByUserId to the actor when transitioning to DONE', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      actor: makeActor('INSP', { userId: 'insp-user-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    expect(appointmentRepo.update).toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({
        doneMarkedByUserId: 'insp-user-1',
      }),
      undefined,
    );
  });

  it('sets doneMarkedByUserId when OP marks DONE with cross-check', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('OP'));
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      doneCheckedByUserId: 'checker-1',
      actor: makeActor('OP', { userId: 'op-user-1' }),
    });

    expect(appointmentRepo.update).toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({
        doneMarkedByUserId: 'op-user-1',
        doneCheckedByUserId: 'checker-1',
      }),
      undefined,
    );
  });

  it('clears doneMarkedByUserId on DONE → DRAFT reopen', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({
        status: 'DONE',
        doneMarkedByUserId: 'insp-user-1',
        doneCheckedByUserId: 'checker-1',
        doneCheckedAt: new Date('2026-01-01'),
      }),
    );
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DRAFT',
      reason: 'Reopening',
      actor: makeActor('AM'),
    });

    expect(appointmentRepo.update).toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({
        doneMarkedByUserId: null,
        doneCheckedByUserId: null,
        doneCheckedAt: null,
      }),
      undefined,
    );
  });

  it('does not set doneMarkedByUserId for non-DONE transitions', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
    );
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });

    expect(appointmentRepo.update).toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.not.objectContaining({
        doneMarkedByUserId: expect.anything(),
      }),
      undefined,
    );
  });
});

// =============================================================================
// Transition side effects (onTransitionHandler)
// =============================================================================

describe('ExecuteStatusTransitionUseCase – onTransitionHandler', () => {
  it('calls onTransitionHandler with correct args when transitioning to SCHEDULED', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
    );
    const uc = makeUseCase({ withOnTransitionHandler: true });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });

    expect(onTransitionHandler.execute).toHaveBeenCalledOnce();
    expect(onTransitionHandler.execute).toHaveBeenCalledWith({
      appointmentId: 'appt-1',
      tenantId: 'tenant-1',
      previousStatus: 'AWAITING_INSPECTOR',
      targetStatus: 'SCHEDULED',
    });
  });

  // The catch around this handler used to be `catch {}` — it did not even bind
  // the error, so a dispatch failure left nothing behind but the handler's own
  // log line while the transition itself was audited as perfectly healthy.
  describe('when the notification dispatch fails', () => {
    it('still completes the transition', async () => {
      appointmentRepo.findById.mockResolvedValue(
        makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
      );
      onTransitionHandler.execute.mockRejectedValueOnce(new Error('sms provider exploded'));
      const uc = makeUseCase({ withOnTransitionHandler: true });

      await expect(
        uc.execute({
          appointmentId: 'appt-1',
          targetStatus: 'SCHEDULED',
          inspectorId: 'insp-1',
          actor: makeActor('OP'),
        }),
      ).resolves.toBeDefined();
      expect(appointmentRepo.update).toHaveBeenCalled();
    });

    it('records the failure against the appointment so it lands on the timeline', async () => {
      appointmentRepo.findById.mockResolvedValue(
        makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
      );
      onTransitionHandler.execute.mockRejectedValueOnce(new Error('sms provider exploded'));
      const uc = makeUseCase({ withOnTransitionHandler: true });

      await uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'SCHEDULED',
        inspectorId: 'insp-1',
        actor: makeActor('OP'),
      });

      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'notification.dispatch_failed',
          entityType: 'Appointment',
          entityId: 'appt-1',
          tenantId: 'tenant-1',
          after: expect.objectContaining({
            targetStatus: 'SCHEDULED',
            // Class only — a provider message can name the recipient.
            error: 'Error',
          }),
        }),
      );
    });

    it('writes no dispatch-failure audit when the handler succeeds', async () => {
      appointmentRepo.findById.mockResolvedValue(
        makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
      );
      const uc = makeUseCase({ withOnTransitionHandler: true });

      await uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'SCHEDULED',
        inspectorId: 'insp-1',
        actor: makeActor('OP'),
      });

      expect(auditService.log).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: 'notification.dispatch_failed' }),
      );
    });
  });

  it('calls onTransitionHandler with correct args when transitioning to CANCELLED', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase({ withOnTransitionHandler: true });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      actor: makeActor('AM'),
    });

    expect(onTransitionHandler.execute).toHaveBeenCalledOnce();
    expect(onTransitionHandler.execute).toHaveBeenCalledWith({
      appointmentId: 'appt-1',
      tenantId: 'tenant-1',
      previousStatus: 'SCHEDULED',
      targetStatus: 'CANCELLED',
    });
  });

  it('transition succeeds if onTransitionHandler throws', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
    );
    onTransitionHandler.execute.mockRejectedValueOnce(new Error('Notification failure'));

    const uc = makeUseCase({ withOnTransitionHandler: true });
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });

    expect(result.status).toBe('SCHEDULED');
    expect(onTransitionHandler.execute).toHaveBeenCalledOnce();
  });

  it('does not call onTransitionHandler when not provided', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
    );
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });

    expect(onTransitionHandler.execute).not.toHaveBeenCalled();
  });

  it('still invokes the handler for a system EXPIRED cancellation, so the agency is told', async () => {
    // The sweep used to suppress notifications wholesale. It no longer does: the
    // agency leg must fire, and the tenant leg is held back by the absent flag.
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase({ withOnTransitionHandler: true });
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Appointment date passed',
      cancellationReasonCode: 'EXPIRED',
      actor: makeActor('SYS'),
    });

    expect(result.status).toBe('CANCELLED');
    expect(onTransitionHandler.execute).toHaveBeenCalledWith(
      expect.objectContaining({ notifyRentalTenant: undefined }),
    );
  });

  it('forwards notifyRentalTenant to the handler', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase({ withOnTransitionHandler: true });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      notifyRentalTenant: true,
      actor: makeActor('AM'),
    });

    expect(onTransitionHandler.execute).toHaveBeenCalledWith(
      expect.objectContaining({ targetStatus: 'CANCELLED', notifyRentalTenant: true }),
    );
  });
});

// =============================================================================
// Terminal service-group links
// =============================================================================

/**
 * The empty-group cleanup cancels a group while leaving its terminal members
 * linked (deliberately, to keep the history). That makes a CANCELLED group with
 * members reachable for the first time — and reopening one of those members would
 * otherwise revive a live appointment attached to a dead group: invisible to the
 * marketplace (which only offers PUBLISHED groups) and un-regroupable, because
 * `canAddToGroup` rejects any non-null link.
 */
describe('ExecuteStatusTransitionUseCase – terminal service-group links', () => {
  it('drops the link when reopening an appointment whose group is CANCELLED', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'CANCELLED', serviceGroupId: 'sg-dead' }),
    );
    serviceGroupRepo.findStatusById.mockResolvedValue('CANCELLED');

    await makeUseCase({ withServiceGroupRepo: true }).execute({
      appointmentId: 'appt-1',
      targetStatus: 'DRAFT',
      reason: 'That cancellation was wrong',
      actor: makeActor('OP'),
    });

    const [, , updateData] = appointmentRepo.update.mock.calls[0]!;
    expect(updateData.serviceGroupId).toBeNull();
  });

  it('drops the link when the group is REJECTED', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'CANCELLED', serviceGroupId: 'sg-dead' }),
    );
    serviceGroupRepo.findStatusById.mockResolvedValue('REJECTED');

    await makeUseCase({ withServiceGroupRepo: true }).execute({
      appointmentId: 'appt-1',
      targetStatus: 'DRAFT',
      reason: 'Reopen',
      actor: makeActor('OP'),
    });

    expect(appointmentRepo.update.mock.calls[0]![2].serviceGroupId).toBeNull();
  });

  it('drops the link when the linked group no longer exists', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'CANCELLED', serviceGroupId: 'sg-gone' }),
    );
    serviceGroupRepo.findStatusById.mockResolvedValue(null);

    await makeUseCase({ withServiceGroupRepo: true }).execute({
      appointmentId: 'appt-1',
      targetStatus: 'DRAFT',
      reason: 'Reopen',
      actor: makeActor('OP'),
    });

    expect(appointmentRepo.update.mock.calls[0]![2].serviceGroupId).toBeNull();
  });

  it('keeps the link when the group is still live', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'CANCELLED', serviceGroupId: 'sg-live' }),
    );
    serviceGroupRepo.findStatusById.mockResolvedValue('PUBLISHED');

    await makeUseCase({ withServiceGroupRepo: true }).execute({
      appointmentId: 'appt-1',
      targetStatus: 'DRAFT',
      reason: 'Reopen',
      actor: makeActor('OP'),
    });

    expect(appointmentRepo.update.mock.calls[0]![2]).not.toHaveProperty('serviceGroupId');
  });

  it('refuses to release into a CANCELLED group', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DRAFT', serviceGroupId: 'sg-dead' }),
    );
    serviceGroupRepo.findStatusById.mockResolvedValue('CANCELLED');

    await expect(
      makeUseCase({ withServiceGroupRepo: true }).execute({
        appointmentId: 'appt-1',
        targetStatus: 'AWAITING_INSPECTOR',
        actor: makeActor('OP'),
      }),
    ).rejects.toThrow(AppointmentServiceGroupRequiredError);

    expect(appointmentRepo.update).not.toHaveBeenCalled();
  });

  it('refuses to release when the linked group no longer exists', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DRAFT', serviceGroupId: 'sg-gone' }),
    );
    serviceGroupRepo.findStatusById.mockResolvedValue(null);

    await expect(
      makeUseCase({ withServiceGroupRepo: true }).execute({
        appointmentId: 'appt-1',
        targetStatus: 'AWAITING_INSPECTOR',
        actor: makeActor('OP'),
      }),
    ).rejects.toThrow(AppointmentServiceGroupRequiredError);
  });

  it('still allows release into a live group', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DRAFT', serviceGroupId: 'sg-live' }),
    );
    serviceGroupRepo.findStatusById.mockResolvedValue('DRAFT');

    const result = await makeUseCase({ withServiceGroupRepo: true }).execute({
      appointmentId: 'appt-1',
      targetStatus: 'AWAITING_INSPECTOR',
      actor: makeActor('OP'),
    });

    expect(result.status).toBe('AWAITING_INSPECTOR');
  });
});

// =============================================================================
// Reject / cancel: unlink from service group + release inspector
// =============================================================================

/**
 * Rejecting or cancelling a grouped appointment must remove it from its service
 * group and release its inspector, so the dead member stops consuming group
 * capacity, no longer blocks offer acceptance, and can be re-grouped later.
 *
 * Unlike the → DRAFT reopen (which only drops *dead* links, guarded by a group
 * status read), reject/cancel always happen from a live state, so the link is
 * dropped unconditionally and no service-group repo lookup is needed — hence these
 * use `makeUseCase()` with no `withServiceGroupRepo`.
 */
describe('ExecuteStatusTransitionUseCase – reject/cancel unlinks group and inspector', () => {
  it('SCHEDULED → REJECTED clears serviceGroupId and inspectorId', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1', serviceGroupId: 'sg-live' }),
    );
    const result = await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Impossible to execute',
      actor: makeActor('OP'),
    });
    const [, , updateData] = appointmentRepo.update.mock.calls[0]!;
    expect(updateData.serviceGroupId).toBeNull();
    expect(updateData.inspectorId).toBeNull();
    expect(result.inspectorId).toBeNull();
  });

  it('AWAITING_INSPECTOR → REJECTED clears serviceGroupId', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null, serviceGroupId: 'sg-live' }),
    );
    await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Property invalid',
      actor: makeActor('AM'),
    });
    expect(appointmentRepo.update.mock.calls[0]![2].serviceGroupId).toBeNull();
    expect(appointmentRepo.update.mock.calls[0]![2].inspectorId).toBeNull();
  });

  it('SCHEDULED → CANCELLED clears serviceGroupId and inspectorId', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1', serviceGroupId: 'sg-live' }),
    );
    await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      actor: makeActor('AM'),
    });
    expect(appointmentRepo.update.mock.calls[0]![2].serviceGroupId).toBeNull();
    expect(appointmentRepo.update.mock.calls[0]![2].inspectorId).toBeNull();
  });

  it('DONE → REJECTED clears serviceGroupId and inspectorId and still emits DONE_REJECTED', async () => {
    const eventBus = new DomainEventBus();
    const emitSpy = vi.spyOn(eventBus, 'emit');
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({
        status: 'DONE',
        inspectorId: 'insp-1',
        serviceGroupId: 'sg-live',
        doneCheckedByUserId: 'checker-1',
      }),
    );
    await makeUseCase({ domainEventBus: eventBus }).execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Inspection not actually done',
      actor: makeActor('AM'),
    });
    const [, , updateData] = appointmentRepo.update.mock.calls[0]!;
    expect(updateData.serviceGroupId).toBeNull();
    expect(updateData.inspectorId).toBeNull();
    // Financial compensation is unaffected: the handler reads the INSPECTOR_PAYOUT
    // entry (keyed by appointmentId), not the appointment's inspectorId.
    const eventTypes = emitSpy.mock.calls.map((c) => c[0].type);
    expect(eventTypes).toContain(APPOINTMENT_EVENTS.DONE_REJECTED);
    // The STATUS_TRANSITION event still carries the pre-write group id, so the
    // empty-group cleanup subscriber can still find and cancel an emptied group.
    const statusEvent = emitSpy.mock.calls.find((c) => c[0].type === APPOINTMENT_EVENTS.STATUS_TRANSITION);
    expect((statusEvent![0].payload as { serviceGroupId: string | null }).serviceGroupId).toBe('sg-live');
  });

  it('rejecting a non-grouped appointment leaves no group link and clears the inspector', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1', serviceGroupId: null }),
    );
    await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'No longer needed',
      actor: makeActor('OP'),
    });
    const [, , updateData] = appointmentRepo.update.mock.calls[0]!;
    // No redundant write of an already-null link.
    expect(updateData).not.toHaveProperty('serviceGroupId');
    expect(updateData.inspectorId).toBeNull();
  });

  it('records the released group and inspector ids in the audit log', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1', serviceGroupId: 'sg-live' }),
    );
    await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Impossible to execute',
      actor: makeActor('OP'),
    });
    // The null-out is irreversible, so the audit row is the only durable trace of
    // which group and inspector the appointment was released from. Ids only — no
    // extra repo lookup in the after-commit closure, no names in an immutable row.
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'appointment.status_transition',
        before: expect.objectContaining({ serviceGroupId: 'sg-live', inspectorId: 'insp-1' }),
        after: expect.objectContaining({ serviceGroupId: null, inspectorId: null }),
        metadata: expect.objectContaining({ unlinkedServiceGroupId: 'sg-live', releasedInspectorId: 'insp-1' }),
      }),
    );
    // No inspector-name resolution is attempted during a reject/cancel audit.
    expect(inspectorRepo.findById).not.toHaveBeenCalled();
  });

  it('omits released-field audit keys when the appointment was not grouped or assigned', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DRAFT', inspectorId: null, serviceGroupId: null }),
    );
    await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      actor: makeActor('AM'),
    });
    const auditCall = auditService.log.mock.calls.find(
      (c) => (c[0] as { action: string }).action === 'appointment.status_transition',
    )!;
    const logged = auditCall[0] as { before: Record<string, unknown>; after: Record<string, unknown> };
    expect(logged.before).not.toHaveProperty('serviceGroupId');
    expect(logged.before).not.toHaveProperty('inspectorId');
    expect(logged.after).not.toHaveProperty('serviceGroupId');
    expect(logged.after).not.toHaveProperty('inspectorId');
  });
});

// =============================================================================
// SYS actor attribution
// =============================================================================

describe('ExecuteStatusTransitionUseCase – SYS actor attribution', () => {
  it('audits a SYS transition as SYSTEM with no actor id', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Appointment date passed',
      cancellationReasonCode: 'EXPIRED',
      actor: makeActor('SYS'),
    });

    const transitionCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.status_transition',
    );
    expect(transitionCall).toBeDefined();
    expect(transitionCall[0].actorType).toBe('SYSTEM');
    expect(transitionCall[0].actorId).toBeUndefined();
  });

  // EXPIRED marks "the system cancelled this because its date passed". It is hidden
  // from the web dropdown, but the API accepts any CancellationReasonCode, so without
  // this guard an operator could hand-label a cancellation as auto-expired and
  // corrupt the very distinction the code exists to make.
  it('rejects the EXPIRED reason code from a human actor', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase();

    await expect(uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      cancellationReasonCode: 'EXPIRED',
      actor: makeActor('AM'),
    })).rejects.toThrow(ForbiddenError);

    expect(appointmentRepo.update).not.toHaveBeenCalled();
  });

  it('allows the EXPIRED reason code for the system actor', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase();

    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Appointment date passed',
      cancellationReasonCode: 'EXPIRED',
      actor: makeActor('SYS'),
    });

    expect(result.status).toBe('CANCELLED');
  });

  it('still accepts ordinary reason codes from a human actor', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase();

    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      cancellationReasonCode: 'CLIENT_REQUEST',
      actor: makeActor('AM'),
    });

    expect(result.status).toBe('CANCELLED');
  });

  it('keeps USER attribution for a human actor', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      actor: makeActor('AM'),
    });

    const transitionCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.status_transition',
    );
    expect(transitionCall[0].actorType).toBe('USER');
    expect(transitionCall[0].actorId).toBe('actor-1');
  });

  it('emits the transition event with SYSTEM actorType for a SYS actor', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const bus = new DomainEventBus();
    const received: any[] = [];
    bus.subscribe(APPOINTMENT_EVENTS.STATUS_TRANSITION, async (e) => { received.push(e); });

    const uc = makeUseCase({ domainEventBus: bus });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Appointment date passed',
      actor: makeActor('SYS'),
    });

    expect(received).toHaveLength(1);
    expect(received[0].payload.actorType).toBe('SYSTEM');
  });

  it('carries serviceGroupId on the transition event so group cleanup needs no lookup', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1', serviceGroupId: 'sg-9' }),
    );
    const bus = new DomainEventBus();
    const received: any[] = [];
    bus.subscribe(APPOINTMENT_EVENTS.STATUS_TRANSITION, async (e) => { received.push(e); });

    const uc = makeUseCase({ domainEventBus: bus });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      actor: makeActor('AM'),
    });

    expect(received[0].payload.serviceGroupId).toBe('sg-9');
  });

  it('reports a null serviceGroupId for an ungrouped appointment', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1', serviceGroupId: null }),
    );
    const bus = new DomainEventBus();
    const received: any[] = [];
    bus.subscribe(APPOINTMENT_EVENTS.STATUS_TRANSITION, async (e) => { received.push(e); });

    const uc = makeUseCase({ domainEventBus: bus });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      actor: makeActor('AM'),
    });

    expect(received[0].payload.serviceGroupId).toBeNull();
  });
});

// =============================================================================
// CL_USER permission checks (H5)
// =============================================================================

describe('ExecuteStatusTransitionUseCase – CL_USER cancel permission', () => {
  it('allows CL_USER to cancel when cancel_appointments permission is granted', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR' }),
    );
    const uc = makeUseCase({ withAuthorizationService: true });
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'No longer needed',
      actor: makeActor('CL_USER', { clUserPermissions: ['cancel_appointments'] }),
    });
    expect(result.status).toBe('CANCELLED');
  });

  it('throws ForbiddenError when CL_USER lacks cancel_appointments permission', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR' }),
    );
    const uc = makeUseCase({ withAuthorizationService: true });
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'CANCELLED',
        reason: 'No longer needed',
        actor: makeActor('CL_USER', { clUserPermissions: [] }),
      }),
    ).rejects.toThrow('CL_USER does not have cancel_appointments permission');
  });

  // M1: DONE → REJECTED financial audit
  it('emits audit log with requiresFinancialReview on DONE → REJECTED', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DONE', doneCheckedByUserId: 'checker-1' }),
    );
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Fraud detected',
      actor: makeActor('AM'),
    });
    // Two audit calls: one for status_transition, one for done_rejected
    const donRejectedCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.done_rejected',
    );
    expect(donRejectedCall).toBeDefined();
    expect(donRejectedCall[0].metadata).toEqual({ requiresFinancialReview: true });
  });

  it('allows CL_ADMIN to cancel without permission check', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DRAFT' }),
    );
    const uc = makeUseCase({ withTenantRepo: true });
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      actor: makeActor('CL_ADMIN'),
    });
    expect(result.status).toBe('CANCELLED');
    expect(tenantRepo.findById).not.toHaveBeenCalled();
  });
});

// =============================================================================
// AM restricted transitions (H1)
// =============================================================================

describe('ExecuteStatusTransitionUseCase – AM restricted from operational transitions', () => {
  it('throws AppointmentTransitionNotPermittedError when AM tries DRAFT → AWAITING_INSPECTOR', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT' }));
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'AWAITING_INSPECTOR',
        actor: makeActor('AM'),
      }),
    ).rejects.toThrow(AppointmentTransitionNotPermittedError);
  });

  it('AWAITING_INSPECTOR → SCHEDULED with inspectorId (AM actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('AM'),
    });
    expect(result.status).toBe('SCHEDULED');
    expect(result.inspectorId).toBe('insp-1');
  });

  it('throws AppointmentTransitionNotPermittedError when AM tries SCHEDULED → DONE', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'DONE',
        doneCheckedByUserId: 'checker-1',
        actor: makeActor('AM'),
      }),
    ).rejects.toThrow(AppointmentTransitionNotPermittedError);
  });

  it('SCHEDULED → REJECTED with reason (AM actor)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Property inaccessible',
      actor: makeActor('AM'),
    });
    expect(result.status).toBe('REJECTED');
  });
});

// =============================================================================
// M1: INSP DONE pending cross-check audit
// =============================================================================

describe('ExecuteStatusTransitionUseCase – INSP DONE pending cross-check', () => {
  it('emits audit log with pendingOperatorCrossCheck when INSP marks DONE without checker', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    const pendingCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.done_pending_crosscheck',
    );
    expect(pendingCall).toBeDefined();
    expect(pendingCall[0].metadata).toEqual({ pendingOperatorCrossCheck: true });
  });

  it('does not emit pending cross-check audit when INSP provides doneCheckedByUserId', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('OP'));
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      doneCheckedByUserId: 'checker-1',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    const pendingCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.done_pending_crosscheck',
    );
    expect(pendingCall).toBeUndefined();
  });

  it('does not emit pending cross-check audit when OP marks DONE', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('OP'));
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      doneCheckedByUserId: 'checker-1',
      actor: makeActor('OP'),
    });

    const pendingCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.done_pending_crosscheck',
    );
    expect(pendingCall).toBeUndefined();
  });
});

// =============================================================================
// M3: Service type confirmation rules
// =============================================================================

describe('ExecuteStatusTransitionUseCase – service type confirmation rules', () => {
  it('throws AppointmentTenantConfirmationRequiredError for ROUTINE inspection without confirmation', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null, rentalTenantConfirmationStatus: 'PENDING' }),
    );
    serviceTypeRepo.findById.mockResolvedValue({
      id: 'st-1',
      code: 'ROUTINE_INSP',
      name: 'Routine Inspection',
      flowType: 'ROUTINE',
      requiresRentalTenantConfirmation: true,
      status: 'ACTIVE',
    });
    const uc = makeUseCase({ withServiceTypeRepo: true });
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'SCHEDULED',
        inspectorId: 'insp-1',
        actor: makeActor('OP'),
      }),
    ).rejects.toThrow(AppointmentTenantConfirmationRequiredError);
  });

  it('AM does not bypass ROUTINE tenant confirmation when assigning inspector', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null, rentalTenantConfirmationStatus: 'PENDING' }),
    );
    serviceTypeRepo.findById.mockResolvedValue({
      id: 'st-1',
      code: 'ROUTINE_INSP',
      name: 'Routine Inspection',
      flowType: 'ROUTINE',
      requiresRentalTenantConfirmation: true,
      status: 'ACTIVE',
    });
    const uc = makeUseCase({ withServiceTypeRepo: true });
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'SCHEDULED',
        inspectorId: 'insp-1',
        actor: makeActor('AM'),
      }),
    ).rejects.toThrow(AppointmentTenantConfirmationRequiredError);
  });

  it('allows ROUTINE inspection to proceed when tenant is confirmed', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null, rentalTenantConfirmationStatus: 'CONFIRMED' }),
    );
    serviceTypeRepo.findById.mockResolvedValue({
      id: 'st-1',
      code: 'ROUTINE_INSP',
      name: 'Routine Inspection',
      flowType: 'ROUTINE',
      requiresRentalTenantConfirmation: true,
      status: 'ACTIVE',
    });
    const uc = makeUseCase({ withServiceTypeRepo: true });
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });
    expect(result.status).toBe('SCHEDULED');
  });

  it('allows INGOING inspection without tenant confirmation', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null, rentalTenantConfirmationStatus: 'PENDING' }),
    );
    serviceTypeRepo.findById.mockResolvedValue({
      id: 'st-2',
      code: 'INGOING_INSP',
      name: 'Ingoing Inspection',
      flowType: 'INGOING',
      requiresRentalTenantConfirmation: false,
      status: 'ACTIVE',
    });
    const uc = makeUseCase({ withServiceTypeRepo: true });
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });
    expect(result.status).toBe('SCHEDULED');
  });

  it('allows OUTGOING inspection without tenant confirmation', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null, rentalTenantConfirmationStatus: 'PENDING' }),
    );
    serviceTypeRepo.findById.mockResolvedValue({
      id: 'st-3',
      code: 'OUTGOING_INSP',
      name: 'Outgoing Inspection',
      flowType: 'OUTGOING',
      requiresRentalTenantConfirmation: false,
      status: 'ACTIVE',
    });
    const uc = makeUseCase({ withServiceTypeRepo: true });
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });
    expect(result.status).toBe('SCHEDULED');
  });

  it('allows scheduling without service type repo (backward compatibility)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null, rentalTenantConfirmationStatus: 'PENDING' }),
    );
    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });
    expect(result.status).toBe('SCHEDULED');
  });
});

// =============================================================================
// GAP-010: Compound DONE + cross-check in one call
// =============================================================================

describe('ExecuteStatusTransitionUseCase – compound DONE + crossCheckByUserId', () => {
  it('DONE + crossCheckByUserId succeeds and sets doneCheckedByUserId atomically', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('OP'));
    const uc = makeUseCase({ withOnDoneHandler: true });
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      crossCheckByUserId: 'checker-1',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    expect(result.status).toBe('DONE');
    expect(result.doneCheckedByUserId).toBe('checker-1');
    expect(result.doneCheckedAt).toBeInstanceOf(Date);
    expect(appointmentRepo.update).toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({
        status: 'DONE',
        doneCheckedByUserId: 'checker-1',
        doneCheckedAt: expect.any(Date),
      }),
      undefined,
    );
    // Financial side effects should be triggered
    expect(onDoneHandler.execute).toHaveBeenCalledWith({ appointmentId: 'appt-1' });
  });

  it('emits both status_transition and done_checked audit logs', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('OP'));
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      crossCheckByUserId: 'checker-1',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    const transitionCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.status_transition',
    );
    expect(transitionCall).toBeDefined();
    expect(transitionCall[0].metadata).toEqual(
      expect.objectContaining({ crossCheckByUserId: 'checker-1', compoundTransition: true }),
    );

    const crossCheckCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.done_checked',
    );
    expect(crossCheckCall).toBeDefined();
    expect(crossCheckCall[0].actorId).toBe('checker-1');
    expect(crossCheckCall[0].metadata).toEqual(
      expect.objectContaining({ doneByUserId: 'actor-1', compoundTransition: true }),
    );
  });

  it('rejects when crossCheckByUserId === actor.userId (self-check)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'DONE',
        crossCheckByUserId: 'actor-1',
        actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('rejects when crossCheckByUserId refers to a non-AM/OP user', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('CL_USER'));
    const uc = makeUseCase();
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'DONE',
        crossCheckByUserId: 'checker-1',
        actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
      }),
    ).rejects.toThrow(AppointmentDoneCheckerInvalidRoleError);
  });

  it('DONE without crossCheckByUserId proceeds normally (no cross-check)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    const uc = makeUseCase({ withOnDoneHandler: true });
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    expect(result.status).toBe('DONE');
    expect(result.doneCheckedByUserId).toBeNull();
    expect(result.doneCheckedAt).toBeNull();
    // Financial side effects should NOT be triggered (no cross-check)
    expect(onDoneHandler.execute).not.toHaveBeenCalled();

    // Pending cross-check audit should be emitted
    const pendingCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.done_pending_crosscheck',
    );
    expect(pendingCall).toBeDefined();
  });

  it('does not emit pending cross-check audit when crossCheckByUserId is provided', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    userRepo.findById.mockResolvedValue(makeUserEntity('OP'));
    const uc = makeUseCase();
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      crossCheckByUserId: 'checker-1',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    const pendingCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.done_pending_crosscheck',
    );
    expect(pendingCall).toBeUndefined();
  });
});

// =============================================================================
// Domain event bus — AppointmentTransitionEvent
// =============================================================================

describe('ExecuteStatusTransitionUseCase – domain event bus', () => {
  it('emits appointment.status_transition.v1 with correct payload on DRAFT → AWAITING_INSPECTOR', async () => {
    const eventBus = new DomainEventBus();
    const emitSpy = vi.spyOn(eventBus, 'emit');
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT', serviceGroupId: 'sg-1' }));

    const uc = makeUseCase({ domainEventBus: eventBus });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'AWAITING_INSPECTOR',
      actor: makeActor('OP'),
    });

    expect(emitSpy).toHaveBeenCalledTimes(1);
    const emittedEvent = emitSpy.mock.calls[0][0];
    expect(emittedEvent.type).toBe(APPOINTMENT_EVENTS.STATUS_TRANSITION);
    expect(emittedEvent.payload).toMatchObject({
      appointmentId: 'appt-1',
      tenantId: 'tenant-1',
      fromStatus: 'DRAFT',
      toStatus: 'AWAITING_INSPECTOR',
      actorId: 'actor-1',
      actorType: 'USER',
    });
    expect(emittedEvent.occurredAt).toBeInstanceOf(Date);
  });

  it('includes reason in event payload when provided', async () => {
    const eventBus = new DomainEventBus();
    const emitSpy = vi.spyOn(eventBus, 'emit');
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT' }));

    const uc = makeUseCase({ domainEventBus: eventBus });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client requested cancellation',
      actor: makeActor('OP'),
    });

    const emittedEvent = emitSpy.mock.calls[0][0];
    expect(emittedEvent.payload).toMatchObject({
      fromStatus: 'DRAFT',
      toStatus: 'CANCELLED',
      reason: 'Client requested cancellation',
    });
  });

  it('includes metadata in event payload when inspector is assigned on SCHEDULED', async () => {
    const eventBus = new DomainEventBus();
    const emitSpy = vi.spyOn(eventBus, 'emit');
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', serviceGroupId: 'sg-1', rentalTenantConfirmationStatus: 'CONFIRMED' }),
    );
    inspectorRepo.findById.mockResolvedValue({ id: 'insp-1', name: 'John Inspector', userId: null });
    serviceTypeRepo.findById.mockResolvedValue({ flowType: 'ROUTINE', requiresRentalTenantConfirmation: true });

    const uc = makeUseCase({ domainEventBus: eventBus, withServiceTypeRepo: true });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });

    const emittedEvent = emitSpy.mock.calls[0][0];
    expect(emittedEvent.payload).toMatchObject({
      fromStatus: 'AWAITING_INSPECTOR',
      toStatus: 'SCHEDULED',
      metadata: {
        inspectorId: 'insp-1',
        inspectorName: 'John Inspector',
      },
    });
  });

  it('does not emit event when domainEventBus is not provided', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT', serviceGroupId: 'sg-1' }));

    const uc = makeUseCase();
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'AWAITING_INSPECTOR',
      actor: makeActor('OP'),
    });

    // Transition completes successfully without event bus
    expect(result.status).toBe('AWAITING_INSPECTOR');
  });

  it('does not fail transition when event bus emit throws', async () => {
    const eventBus = new DomainEventBus();
    vi.spyOn(eventBus, 'emit').mockRejectedValue(new Error('Event bus failure'));
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DRAFT', serviceGroupId: 'sg-1' }));

    const uc = makeUseCase({ domainEventBus: eventBus });
    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'AWAITING_INSPECTOR',
      actor: makeActor('OP'),
    });

    // Transition succeeds despite event bus failure
    expect(result.status).toBe('AWAITING_INSPECTOR');
    expect(result.previousStatus).toBe('DRAFT');
  });

  it('emits DONE_REJECTED event when DONE → REJECTED', async () => {
    const eventBus = new DomainEventBus();
    const emitSpy = vi.spyOn(eventBus, 'emit');
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'DONE', doneCheckedByUserId: 'checker-1' }));

    const uc = makeUseCase({ domainEventBus: eventBus });
    await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Inspection not actually done',
      actor: makeActor('AM'),
    });

    // Should have both DONE_REJECTED and STATUS_TRANSITION events
    const eventTypes = emitSpy.mock.calls.map((c) => c[0].type);
    expect(eventTypes).toContain(APPOINTMENT_EVENTS.DONE_REJECTED);
    expect(eventTypes).toContain(APPOINTMENT_EVENTS.STATUS_TRANSITION);

    const doneRejectedEvent = emitSpy.mock.calls.find((c) => c[0].type === APPOINTMENT_EVENTS.DONE_REJECTED);
    expect(doneRejectedEvent).toBeDefined();
    expect(doneRejectedEvent![0].payload).toMatchObject({
      appointmentId: 'appt-1',
      tenantId: 'tenant-1',
      rejectedByUserId: 'actor-1',
    });
  });
});

// =============================================================================
// F03-2: system-only rejection guard, auditMetadata and expectedStatus CAS
// =============================================================================

describe('ExecuteStatusTransitionUseCase – F03 system-only rejection guard', () => {
  it('rejects INSPECTOR_UNABLE from a human actor and writes nothing', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase();

    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'REJECTED',
        reason: 'Key failed',
        rejectionReasonCode: 'INSPECTOR_UNABLE',
        actor: makeActor('OP'),
      }),
    ).rejects.toThrow(ForbiddenError);

    expect(appointmentRepo.update).not.toHaveBeenCalled();
  });

  it('allows INSPECTOR_UNABLE for the system actor', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    const uc = makeUseCase();

    const result = await uc.execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: "Key didn't work — Lockbox code wrong",
      rejectionReasonCode: 'INSPECTOR_UNABLE',
      actor: makeActor('SYS'),
    });

    expect(result.status).toBe('REJECTED');
  });
});

describe('ExecuteStatusTransitionUseCase – F03 auditMetadata', () => {
  it('merges auditMetadata into the status_transition audit and event, keeping SYSTEM actor', async () => {
    const eventBus = new DomainEventBus();
    const emitSpy = vi.spyOn(eventBus, 'emit');
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1', serviceGroupId: 'sg-live' }),
    );

    await makeUseCase({ domainEventBus: eventBus }).execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'No answer at the door',
      rejectionReasonCode: 'INSPECTOR_UNABLE',
      auditMetadata: {
        initiatedByUserId: 'u1',
        initiatedByInspectorId: 'i1',
        source: 'INSPECTOR_CANT_DO',
        fieldEventId: 'e1',
      },
      actor: makeActor('SYS'),
    });

    const transitionCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.status_transition',
    );
    expect(transitionCall[0].actorType).toBe('SYSTEM');
    expect(transitionCall[0].actorId).toBeUndefined();
    expect(transitionCall[0].metadata).toMatchObject({
      initiatedByUserId: 'u1',
      initiatedByInspectorId: 'i1',
      source: 'INSPECTOR_CANT_DO',
      fieldEventId: 'e1',
      unlinkedServiceGroupId: 'sg-live',
      releasedInspectorId: 'insp-1',
    });

    const statusEvent = emitSpy.mock.calls.find((c) => c[0].type === APPOINTMENT_EVENTS.STATUS_TRANSITION);
    expect((statusEvent![0].payload as { metadata?: Record<string, unknown> }).metadata).toMatchObject({
      source: 'INSPECTOR_CANT_DO',
      fieldEventId: 'e1',
    });
  });

  it('without auditMetadata the status_transition audit carries no source (regression)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Impossible to execute',
      actor: makeActor('OP'),
    });
    const transitionCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.status_transition',
    );
    const metadata = (transitionCall[0].metadata ?? {}) as Record<string, unknown>;
    expect(metadata).not.toHaveProperty('source');
    expect(metadata).not.toHaveProperty('fieldEventId');
  });

  it('accepts auditMetadata from a USER actor on DONE (generic field for the finish source)', async () => {
    const eventBus = new DomainEventBus();
    const emitSpy = vi.spyOn(eventBus, 'emit');
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    await makeUseCase({ withOnDoneHandler: true, domainEventBus: eventBus }).execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      auditMetadata: { source: 'INSPECTOR_FINISH' },
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });

    const transitionCall = (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.status_transition',
    );
    expect(transitionCall[0].metadata).toMatchObject({ source: 'INSPECTOR_FINISH' });
    const statusEvent = emitSpy.mock.calls.find((c) => c[0].type === APPOINTMENT_EVENTS.STATUS_TRANSITION);
    expect((statusEvent![0].payload as { metadata?: Record<string, unknown> }).metadata).toMatchObject({
      source: 'INSPECTOR_FINISH',
    });
  });
});

describe('ExecuteStatusTransitionUseCase – F03 expectedStatus CAS', () => {
  it('forwards expectedStatus to the repository write', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'actor-1' }),
    );
    await makeUseCase({ withOnDoneHandler: true }).execute({
      appointmentId: 'appt-1',
      targetStatus: 'DONE',
      expectedStatus: 'SCHEDULED',
      actor: makeActor('INSP', { userId: 'actor-1', tenantId: 'tenant-1', inspectorId: 'actor-1' }),
    });
    expect(appointmentRepo.update).toHaveBeenCalledWith(
      'appt-1',
      'tenant-1',
      expect.objectContaining({ status: 'DONE' }),
      undefined,
      'SCHEDULED',
    );
  });

  it('omits the expectedStatus argument when not provided (behaviour unchanged)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'No longer needed',
      actor: makeActor('OP'),
    });
    const call = appointmentRepo.update.mock.calls[0]!;
    expect(call).toHaveLength(4);
  });
});

// =============================================================================
// F07-1 accountability rejection codes (INSPECTOR_NO_SHOW / NOT_EXECUTED)
// =============================================================================

describe('ExecuteStatusTransitionUseCase – F07-1 rejection codes', () => {
  const transitionAudit = () =>
    (auditService.log as any).mock.calls.find(
      (c: any[]) => c[0].action === 'appointment.status_transition',
    );

  it('accepts INSPECTOR_NO_SHOW from SCHEDULED (OP) and records the released inspector + code', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: "Inspector didn't show up",
      rejectionReasonCode: 'INSPECTOR_NO_SHOW',
      actor: makeActor('OP'),
    });
    const call = transitionAudit();
    expect(call[0].metadata).toMatchObject({
      releasedInspectorId: 'insp-1',
      rejectionReasonCode: 'INSPECTOR_NO_SHOW',
    });
  });

  it('omits metadata.rejectionReasonCode when a rejection carries no code', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Property inaccessible',
      actor: makeActor('OP'),
    });
    expect(transitionAudit()[0].metadata).not.toHaveProperty('rejectionReasonCode');
  });

  it('rejects INSPECTOR_NO_SHOW from a non-SCHEDULED status (422)', async () => {
    appointmentRepo.findById.mockResolvedValue(makeWithRelations({ status: 'AWAITING_INSPECTOR' }));
    await expect(
      makeUseCase().execute({
        appointmentId: 'appt-1',
        targetStatus: 'REJECTED',
        reason: 'x',
        rejectionReasonCode: 'INSPECTOR_NO_SHOW',
        actor: makeActor('OP'),
      }),
    ).rejects.toMatchObject({ code: 'REJECTION_CODE_NOT_ALLOWED', statusCode: 422 });
  });

  it('refuses INSPECTOR_NO_SHOW for a CL actor via the RBAC matrix (403) and for SYS (422)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    await expect(
      makeUseCase({ withAuthorizationService: true }).execute({
        appointmentId: 'appt-1',
        targetStatus: 'REJECTED',
        reason: 'x',
        rejectionReasonCode: 'INSPECTOR_NO_SHOW',
        actor: makeActor('CL_ADMIN'),
      }),
    ).rejects.toMatchObject({ code: 'APPOINTMENT_TRANSITION_NOT_PERMITTED' });

    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    await expect(
      makeUseCase().execute({
        appointmentId: 'appt-1',
        targetStatus: 'REJECTED',
        reason: 'x',
        rejectionReasonCode: 'INSPECTOR_NO_SHOW',
        actor: makeActor('SYS'),
      }),
    ).rejects.toMatchObject({ code: 'REJECTION_CODE_NOT_ALLOWED', statusCode: 422 });
  });

  it('accepts NOT_EXECUTED from DONE (AM)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DONE', doneCheckedByUserId: 'checker-1', inspectorId: 'insp-1' }),
    );
    await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Not actually carried out',
      rejectionReasonCode: 'NOT_EXECUTED',
      actor: makeActor('AM'),
    });
    expect(transitionAudit()[0].metadata).toMatchObject({ rejectionReasonCode: 'NOT_EXECUTED' });
  });

  it('rejects NOT_EXECUTED from a non-DONE status (422)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'SCHEDULED', inspectorId: 'insp-1' }),
    );
    await expect(
      makeUseCase().execute({
        appointmentId: 'appt-1',
        targetStatus: 'REJECTED',
        reason: 'x',
        rejectionReasonCode: 'NOT_EXECUTED',
        actor: makeActor('OP'),
      }),
    ).rejects.toMatchObject({ code: 'REJECTION_CODE_NOT_ALLOWED', statusCode: 422 });
  });
});

// =============================================================================
// Re-activation past-date guard
//
// When an appointment "comes back to use" (DRAFT/REJECTED → AWAITING_INSPECTOR),
// its scheduled_date must not already be in the past (agency tz). This stops a
// stale-dated job from re-entering the active set and being swept/executed on a
// date that has passed. Date-only: today is allowed; the time-of-day is ignored.
// =============================================================================

describe('ExecuteStatusTransitionUseCase – re-activation past-date guard', () => {
  it('throws AppointmentDateInPastError when DRAFT → AWAITING_INSPECTOR with a past date', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DRAFT', serviceGroupId: 'sg-1', scheduledDate: PAST_SCHEDULED_DATE }),
    );
    const uc = makeUseCase({ withServiceGroupRepo: true });
    await expect(
      uc.execute({ appointmentId: 'appt-1', targetStatus: 'AWAITING_INSPECTOR', actor: makeActor('OP') }),
    ).rejects.toThrow(AppointmentDateInPastError);
    expect(appointmentRepo.update).not.toHaveBeenCalled();
  });

  it('throws AppointmentDateInPastError when REJECTED → AWAITING_INSPECTOR with a past date', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'REJECTED', serviceGroupId: 'sg-1', scheduledDate: PAST_SCHEDULED_DATE }),
    );
    const uc = makeUseCase({ withServiceGroupRepo: true });
    await expect(
      uc.execute({
        appointmentId: 'appt-1',
        targetStatus: 'AWAITING_INSPECTOR',
        reason: 'Reopening for reassignment',
        actor: makeActor('OP'),
      }),
    ).rejects.toMatchObject({ code: 'APPOINTMENT_DATE_IN_PAST', statusCode: 422 });
    expect(appointmentRepo.update).not.toHaveBeenCalled();
  });

  it('allows DRAFT → AWAITING_INSPECTOR when the date is today (date-only; time-of-day ignored)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DRAFT', serviceGroupId: 'sg-1', scheduledDate: TODAY_SCHEDULED_DATE }),
    );
    const uc = makeUseCase({ withServiceGroupRepo: true });
    const result = await uc.execute({ appointmentId: 'appt-1', targetStatus: 'AWAITING_INSPECTOR', actor: makeActor('OP') });
    expect(result.status).toBe('AWAITING_INSPECTOR');
  });

  it('allows DRAFT → AWAITING_INSPECTOR when the date is in the future', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DRAFT', serviceGroupId: 'sg-1', scheduledDate: FUTURE_SCHEDULED_DATE }),
    );
    const uc = makeUseCase({ withServiceGroupRepo: true });
    const result = await uc.execute({ appointmentId: 'appt-1', targetStatus: 'AWAITING_INSPECTOR', actor: makeActor('OP') });
    expect(result.status).toBe('AWAITING_INSPECTOR');
  });

  it('does NOT block a non-activation transition with a past date (DRAFT → CANCELLED)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DRAFT', scheduledDate: PAST_SCHEDULED_DATE }),
    );
    const result = await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'CANCELLED',
      reason: 'Client request',
      actor: makeActor('CL_ADMIN'),
    });
    expect(result.status).toBe('CANCELLED');
  });

  it('does NOT block a non-activation transition with a past date (DONE → REJECTED)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'DONE', doneCheckedByUserId: 'checker-1', scheduledDate: PAST_SCHEDULED_DATE }),
    );
    const result = await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'REJECTED',
      reason: 'Fraud detected',
      actor: makeActor('AM'),
    });
    expect(result.status).toBe('REJECTED');
  });

  it('does NOT block AWAITING_INSPECTOR → SCHEDULED with a past date (already-active accept step is out of scope)', async () => {
    appointmentRepo.findById.mockResolvedValue(
      makeWithRelations({ status: 'AWAITING_INSPECTOR', inspectorId: null, scheduledDate: PAST_SCHEDULED_DATE }),
    );
    const result = await makeUseCase().execute({
      appointmentId: 'appt-1',
      targetStatus: 'SCHEDULED',
      inspectorId: 'insp-1',
      actor: makeActor('OP'),
    });
    expect(result.status).toBe('SCHEDULED');
  });
});
