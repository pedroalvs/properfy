import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ClearReportSyncOnReopenSubscriber } from './clear-report-sync-on-reopen.subscriber';
import {
  APPOINTMENT_EVENTS,
  SERVICE_GROUP_EVENTS,
  type DomainEvent,
  type DomainEventBus,
} from '../../../../shared/application/events/domain-event-bus';

const NOW = new Date('2026-12-03T12:00:00.000Z');

function build(groupAppointments: Array<{ id: string }> = []) {
  const executionRepo = { clearReportSyncPending: vi.fn().mockResolvedValue(true) };
  const serviceGroupRepo = {
    findById: vi.fn().mockResolvedValue(groupAppointments.length ? { appointments: groupAppointments } : null),
  };
  const clock = { now: () => NOW };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

  const handlers = new Map<string, (event: DomainEvent) => Promise<void> | void>();
  const bus: DomainEventBus = {
    subscribe: (type: string, handler: (event: DomainEvent) => Promise<void> | void) => {
      handlers.set(type, handler);
    },
  } as unknown as DomainEventBus;

  new ClearReportSyncOnReopenSubscriber(
    executionRepo as never,
    serviceGroupRepo as never,
    clock as never,
    logger as never,
  ).register(bus);

  const fire = (type: string, payload: Record<string, unknown>) =>
    handlers.get(type)!({ payload } as unknown as DomainEvent);
  return { executionRepo, serviceGroupRepo, logger, fire };
}

describe('ClearReportSyncOnReopenSubscriber (#8 FR-012)', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it.each(['DRAFT', 'REJECTED'])('clears the marker as SYSTEM when a DONE job goes to %s', async (toStatus) => {
    const ctx = build();
    await ctx.fire(APPOINTMENT_EVENTS.STATUS_TRANSITION, {
      appointmentId: 'apt-1',
      fromStatus: 'DONE',
      toStatus,
    });
    expect(ctx.executionRepo.clearReportSyncPending).toHaveBeenCalledWith('apt-1', NOW, null);
  });

  it('does nothing when the job did not come FROM DONE (no marker could exist)', async () => {
    const ctx = build();
    await ctx.fire(APPOINTMENT_EVENTS.STATUS_TRANSITION, {
      appointmentId: 'apt-1',
      fromStatus: 'SCHEDULED',
      toStatus: 'DONE',
    });
    expect(ctx.executionRepo.clearReportSyncPending).not.toHaveBeenCalled();
  });

  it('clears every group member on a genuine inspector reassignment', async () => {
    const ctx = build([{ id: 'apt-1' }, { id: 'apt-2' }]);
    await ctx.fire(SERVICE_GROUP_EVENTS.INSPECTOR_CHANGED, {
      groupId: 'g1',
      inspectorId: 'insp-new',
      previousInspectorId: 'insp-old',
    });
    expect(ctx.serviceGroupRepo.findById).toHaveBeenCalledWith('g1', null);
    expect(ctx.executionRepo.clearReportSyncPending).toHaveBeenCalledWith('apt-1', NOW, null);
    expect(ctx.executionRepo.clearReportSyncPending).toHaveBeenCalledWith('apt-2', NOW, null);
  });

  it('does nothing on a first assignment (no previous inspector)', async () => {
    const ctx = build([{ id: 'apt-1' }]);
    await ctx.fire(SERVICE_GROUP_EVENTS.INSPECTOR_CHANGED, {
      groupId: 'g1',
      inspectorId: 'insp-new',
      previousInspectorId: null,
    });
    expect(ctx.serviceGroupRepo.findById).not.toHaveBeenCalled();
    expect(ctx.executionRepo.clearReportSyncPending).not.toHaveBeenCalled();
  });

  it('never throws out of a handler — a cleanup failure is swallowed (the transition must stand)', async () => {
    const ctx = build();
    ctx.executionRepo.clearReportSyncPending.mockRejectedValueOnce(new Error('db down'));
    await expect(
      ctx.fire(APPOINTMENT_EVENTS.STATUS_TRANSITION, { appointmentId: 'apt-1', fromStatus: 'DONE', toStatus: 'DRAFT' }),
    ).resolves.toBeUndefined();
    expect(ctx.logger.warn).toHaveBeenCalled();
  });
});
