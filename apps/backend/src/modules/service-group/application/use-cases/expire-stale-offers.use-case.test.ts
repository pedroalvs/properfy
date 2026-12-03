import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExpireStaleOffersUseCase } from './expire-stale-offers.use-case';
import type { Clock } from '../../../../shared/domain/clock';

// Pin the process clock away from Sydney: "expired" is a platform-timezone
// (Sydney) judgement and must not follow the server zone (#22 — the UTC bug).
const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'America/Los_Angeles';
});
afterAll(() => {
  process.env.TZ = originalTz;
});

const fixedClock = (iso: string): Clock => ({ now: () => new Date(iso) });

function publishedGroup(overrides: Partial<{ status: string; scheduledDate: Date; timeWindow: string; publishedAt: Date | null }> = {}) {
  return {
    status: 'PUBLISHED' as string,
    scheduledDate: new Date('2026-01-01'),
    timeWindow: '08:00-12:00',
    publishedAt: new Date('2025-12-20T00:00:00Z'),
    canUnpublish(this: { status: string }) {
      return this.status === 'PUBLISHED';
    },
    ...overrides,
  };
}

function makeRepo() {
  return {
    findIdsByStatuses: vi.fn<[string[]], Promise<string[]>>().mockResolvedValue([]),
    findById: vi.fn(),
    unpublishOptimistic: vi.fn<[string], Promise<number>>().mockResolvedValue(1),
    // Appointment-mutating methods the sweep must NEVER call (it must not
    // cancel/reject/revert the member appointments — the overdue auto-cancel was
    // deliberately removed). Spied so the test can prove they stay untouched.
    cancelOptimistic: vi.fn(),
    revertScheduledAppointments: vi.fn(),
    unlinkAppointments: vi.fn(),
  };
}

function makeDeps(overrides: { enabled?: boolean } = {}) {
  const repo = makeRepo();
  const settingsReader = {
    get: vi.fn().mockResolvedValue({ enabled: overrides.enabled ?? true }),
  };
  const notifyOffersExpired = { notify: vi.fn().mockResolvedValue(undefined) };
  const auditService = { log: vi.fn() };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  return { repo, settingsReader, notifyOffersExpired, auditService, logger };
}

function makeUseCase(deps: ReturnType<typeof makeDeps>, clock: Clock) {
  return new ExpireStaleOffersUseCase(
    deps.repo as never,
    deps.settingsReader as never,
    deps.notifyOffersExpired as never,
    deps.auditService as never,
    deps.logger as never,
    clock,
  );
}

describe('ExpireStaleOffersUseCase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is a NO-OP when the offerExpiry platform setting is disabled (born off)', async () => {
    const deps = makeDeps({ enabled: false });
    const result = await makeUseCase(deps, fixedClock('2026-06-15T04:00:00Z')).execute();

    expect(deps.settingsReader.get).toHaveBeenCalledWith('offerExpiry');
    expect(deps.repo.findIdsByStatuses).not.toHaveBeenCalled();
    expect(deps.repo.unpublishOptimistic).not.toHaveBeenCalled();
    expect(deps.notifyOffersExpired.notify).not.toHaveBeenCalled();
    expect(deps.auditService.log).not.toHaveBeenCalled();
    expect(result).toEqual({ enabled: false, checkedCount: 0, hiddenCount: 0, failedCount: 0 });
  });

  it('hides expired PUBLISHED offers, leaves open ones, and notifies the office once', async () => {
    // Sydney "now" = 2026-03-20 15:00 (AEDT). 04:00Z is the same civil day in Sydney.
    const now = '2026-03-20T04:00:00Z';
    const deps = makeDeps({ enabled: true });
    deps.repo.findIdsByStatuses.mockResolvedValue(['past', 'window', 'open']);
    deps.repo.findById.mockImplementation(async (id: string) => {
      if (id === 'past')
        return { group: publishedGroup({ scheduledDate: new Date('2026-03-19') }), primaryTenantId: 't-past', appointments: [] };
      if (id === 'window')
        return { group: publishedGroup({ scheduledDate: new Date('2026-03-20'), timeWindow: '08:00-12:00' }), primaryTenantId: 't-win', appointments: [] };
      // Still open today — window ends 18:00, now 15:00.
      return { group: publishedGroup({ scheduledDate: new Date('2026-03-20'), timeWindow: '16:00-18:00' }), primaryTenantId: 't-open', appointments: [] };
    });

    const result = await makeUseCase(deps, fixedClock(now)).execute();

    expect(deps.repo.findIdsByStatuses).toHaveBeenCalledWith(['PUBLISHED']);
    expect(deps.repo.unpublishOptimistic).toHaveBeenCalledTimes(2);
    expect(deps.repo.unpublishOptimistic).toHaveBeenCalledWith('past');
    expect(deps.repo.unpublishOptimistic).toHaveBeenCalledWith('window');
    expect(deps.repo.unpublishOptimistic).not.toHaveBeenCalledWith('open');

    // One office digest with the hidden count — not one email per offer.
    expect(deps.notifyOffersExpired.notify).toHaveBeenCalledTimes(1);
    expect(deps.notifyOffersExpired.notify).toHaveBeenCalledWith({ expiredCount: 2, sweepDate: '2026-03-20' });

    // SYSTEM audit per hidden offer, scoped to the group's owning tenant.
    expect(deps.auditService.log).toHaveBeenCalledTimes(2);
    expect(deps.auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'service_group.offer_expired',
        actorType: 'SYSTEM',
        entityType: 'ServiceGroup',
        entityId: 'past',
        tenantId: 't-past',
        before: expect.objectContaining({ status: 'PUBLISHED' }),
        after: expect.objectContaining({ status: 'DRAFT', publishedAt: null }),
      }),
    );

    expect(result).toEqual({ enabled: true, checkedCount: 3, hiddenCount: 2, failedCount: 0 });
  });

  it('never cancels, rejects or reverts the member appointments', async () => {
    const deps = makeDeps({ enabled: true });
    deps.repo.findIdsByStatuses.mockResolvedValue(['past']);
    deps.repo.findById.mockResolvedValue({
      group: publishedGroup({ scheduledDate: new Date('2026-03-19') }),
      primaryTenantId: 't1',
      appointments: [{ id: 'a1', status: 'AWAITING_INSPECTOR' }],
    });

    await makeUseCase(deps, fixedClock('2026-03-20T04:00:00Z')).execute();

    // Hid the offer (group PUBLISHED→DRAFT) but touched nothing on the appointment.
    expect(deps.repo.unpublishOptimistic).toHaveBeenCalledWith('past');
    expect(deps.repo.cancelOptimistic).not.toHaveBeenCalled();
    expect(deps.repo.revertScheduledAppointments).not.toHaveBeenCalled();
    expect(deps.repo.unlinkAppointments).not.toHaveBeenCalled();
  });

  it('skips the offer and does not count it when an inspector won the accept race (CAS returns 0)', async () => {
    const deps = makeDeps({ enabled: true });
    deps.repo.findIdsByStatuses.mockResolvedValue(['raced']);
    deps.repo.findById.mockResolvedValue({
      group: publishedGroup({ scheduledDate: new Date('2026-03-19') }),
      primaryTenantId: 't1',
      appointments: [],
    });
    deps.repo.unpublishOptimistic.mockResolvedValue(0);

    const result = await makeUseCase(deps, fixedClock('2026-03-20T04:00:00Z')).execute();

    expect(deps.auditService.log).not.toHaveBeenCalled();
    expect(deps.notifyOffersExpired.notify).not.toHaveBeenCalled();
    expect(result).toEqual({ enabled: true, checkedCount: 1, hiddenCount: 0, failedCount: 0 });
  });

  it('does not email the office when nothing expired', async () => {
    const deps = makeDeps({ enabled: true });
    deps.repo.findIdsByStatuses.mockResolvedValue(['open']);
    deps.repo.findById.mockResolvedValue({
      group: publishedGroup({ scheduledDate: new Date('2026-12-31') }),
      primaryTenantId: 't1',
      appointments: [],
    });

    const result = await makeUseCase(deps, fixedClock('2026-03-20T04:00:00Z')).execute();

    expect(deps.repo.unpublishOptimistic).not.toHaveBeenCalled();
    expect(deps.notifyOffersExpired.notify).not.toHaveBeenCalled();
    expect(result).toEqual({ enabled: true, checkedCount: 1, hiddenCount: 0, failedCount: 0 });
  });

  it('ignores a group that is no longer PUBLISHED by the time it is re-read', async () => {
    const deps = makeDeps({ enabled: true });
    deps.repo.findIdsByStatuses.mockResolvedValue(['gone']);
    deps.repo.findById.mockResolvedValue({
      group: publishedGroup({ status: 'ACCEPTED', scheduledDate: new Date('2026-03-19') }),
      primaryTenantId: 't1',
      appointments: [],
    });

    const result = await makeUseCase(deps, fixedClock('2026-03-20T04:00:00Z')).execute();

    expect(deps.repo.unpublishOptimistic).not.toHaveBeenCalled();
    expect(result.hiddenCount).toBe(0);
  });

  it('counts a failing offer and keeps sweeping the rest', async () => {
    const deps = makeDeps({ enabled: true });
    deps.repo.findIdsByStatuses.mockResolvedValue(['boom', 'ok']);
    deps.repo.findById.mockImplementation(async (id: string) => {
      if (id === 'boom') throw new Error('db down');
      return { group: publishedGroup({ scheduledDate: new Date('2026-03-19') }), primaryTenantId: 't1', appointments: [] };
    });

    const result = await makeUseCase(deps, fixedClock('2026-03-20T04:00:00Z')).execute();

    expect(deps.logger.error).toHaveBeenCalled();
    expect(deps.repo.unpublishOptimistic).toHaveBeenCalledWith('ok');
    expect(result).toEqual({ enabled: true, checkedCount: 2, hiddenCount: 1, failedCount: 1 });
  });

  it('judges expiry in Sydney, not the server zone (UTC still yesterday)', async () => {
    // 20:00Z = 2026-03-21 07:00 Sydney (Sydney has rolled over, UTC/LA have not).
    const now = '2026-03-20T20:00:00Z';
    const deps = makeDeps({ enabled: true });
    deps.repo.findIdsByStatuses.mockResolvedValue(['sydneyYesterday', 'sydneyToday']);
    deps.repo.findById.mockImplementation(async (id: string) => {
      if (id === 'sydneyYesterday')
        // 2026-03-20 is a past civil date in Sydney though it is still "today" in UTC.
        return { group: publishedGroup({ scheduledDate: new Date('2026-03-20'), timeWindow: '08:00-12:00' }), primaryTenantId: 't1', appointments: [] };
      // 2026-03-21 is today in Sydney, morning window not yet past.
      return { group: publishedGroup({ scheduledDate: new Date('2026-03-21'), timeWindow: '08:00-12:00' }), primaryTenantId: 't2', appointments: [] };
    });

    const result = await makeUseCase(deps, fixedClock(now)).execute();

    expect(deps.repo.unpublishOptimistic).toHaveBeenCalledTimes(1);
    expect(deps.repo.unpublishOptimistic).toHaveBeenCalledWith('sydneyYesterday');
    expect(result.hiddenCount).toBe(1);
  });
});
