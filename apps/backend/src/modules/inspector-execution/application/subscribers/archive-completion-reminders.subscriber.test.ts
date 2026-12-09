import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ArchiveCompletionRemindersSubscriber } from './archive-completion-reminders.subscriber';
import {
  APPOINTMENT_EVENTS,
  SERVICE_GROUP_EVENTS,
  type DomainEvent,
  type DomainEventBus,
} from '../../../../shared/application/events/domain-event-bus';

const NOW = new Date('2026-11-04T00:31:00.000Z');

function build(groupAppointments: Array<{ id: string }> = []) {
  const noticeRepo = { archiveActiveSystemByDedupeKeyPrefix: vi.fn().mockResolvedValue(1) };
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

  const subscriber = new ArchiveCompletionRemindersSubscriber(
    noticeRepo as never,
    serviceGroupRepo as never,
    clock as never,
    logger as never,
  );
  subscriber.register(bus);

  const fire = (type: string, payload: Record<string, unknown>) => handlers.get(type)!({ payload } as unknown as DomainEvent);
  return { noticeRepo, serviceGroupRepo, logger, fire };
}

describe('ArchiveCompletionRemindersSubscriber', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('archives the appointment\'s reminders when a SCHEDULED job is rejected (ghost prevention)', async () => {
    const ctx = build();
    await ctx.fire(APPOINTMENT_EVENTS.STATUS_TRANSITION, {
      appointmentId: 'apt-1',
      fromStatus: 'SCHEDULED',
      toStatus: 'REJECTED',
    });
    expect(ctx.noticeRepo.archiveActiveSystemByDedupeKeyPrefix).toHaveBeenCalledWith(
      'completion-reminder:apt-1:',
      NOW,
    );
  });

  it('archives on SCHEDULED -> DONE (the reminder is resolved)', async () => {
    const ctx = build();
    await ctx.fire(APPOINTMENT_EVENTS.STATUS_TRANSITION, {
      appointmentId: 'apt-9',
      fromStatus: 'SCHEDULED',
      toStatus: 'DONE',
    });
    expect(ctx.noticeRepo.archiveActiveSystemByDedupeKeyPrefix).toHaveBeenCalledWith(
      'completion-reminder:apt-9:',
      NOW,
    );
  });

  it('does nothing when the job did not come FROM SCHEDULED (no reminder could exist)', async () => {
    const ctx = build();
    await ctx.fire(APPOINTMENT_EVENTS.STATUS_TRANSITION, {
      appointmentId: 'apt-1',
      fromStatus: 'AWAITING_INSPECTOR',
      toStatus: 'SCHEDULED',
    });
    expect(ctx.noticeRepo.archiveActiveSystemByDedupeKeyPrefix).not.toHaveBeenCalled();
  });

  it('does nothing when the transition stays SCHEDULED', async () => {
    const ctx = build();
    await ctx.fire(APPOINTMENT_EVENTS.STATUS_TRANSITION, {
      appointmentId: 'apt-1',
      fromStatus: 'SCHEDULED',
      toStatus: 'SCHEDULED',
    });
    expect(ctx.noticeRepo.archiveActiveSystemByDedupeKeyPrefix).not.toHaveBeenCalled();
  });

  it('archives every group member on a genuine inspector reassignment', async () => {
    const ctx = build([{ id: 'apt-1' }, { id: 'apt-2' }]);
    await ctx.fire(SERVICE_GROUP_EVENTS.INSPECTOR_CHANGED, {
      groupId: 'g1',
      inspectorId: 'insp-new',
      previousInspectorId: 'insp-old',
    });
    expect(ctx.serviceGroupRepo.findById).toHaveBeenCalledWith('g1', null);
    expect(ctx.noticeRepo.archiveActiveSystemByDedupeKeyPrefix).toHaveBeenCalledWith('completion-reminder:apt-1:', NOW);
    expect(ctx.noticeRepo.archiveActiveSystemByDedupeKeyPrefix).toHaveBeenCalledWith('completion-reminder:apt-2:', NOW);
  });

  it('does nothing on a first assignment (no previous inspector to clear)', async () => {
    const ctx = build([{ id: 'apt-1' }]);
    await ctx.fire(SERVICE_GROUP_EVENTS.INSPECTOR_CHANGED, {
      groupId: 'g1',
      inspectorId: 'insp-new',
      previousInspectorId: null,
    });
    expect(ctx.serviceGroupRepo.findById).not.toHaveBeenCalled();
    expect(ctx.noticeRepo.archiveActiveSystemByDedupeKeyPrefix).not.toHaveBeenCalled();
  });

  it('never throws out of a handler — a cleanup failure is swallowed (the transition must stand)', async () => {
    const ctx = build();
    ctx.noticeRepo.archiveActiveSystemByDedupeKeyPrefix.mockRejectedValueOnce(new Error('db down'));
    await expect(
      ctx.fire(APPOINTMENT_EVENTS.STATUS_TRANSITION, {
        appointmentId: 'apt-1',
        fromStatus: 'SCHEDULED',
        toStatus: 'CANCELLED',
      }),
    ).resolves.toBeUndefined();
    expect(ctx.logger.warn).toHaveBeenCalled();
  });
});
