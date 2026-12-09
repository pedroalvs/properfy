import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NotifyOffersExpiredService,
  OFFERS_EXPIRED_ALERT_PAYLOAD_KEYS,
} from './notify-offers-expired.service';

function makeDeps() {
  const userManagementRepo = { findActiveByRoles: vi.fn().mockResolvedValue([]) };
  const createNotificationUseCase = { execute: vi.fn().mockResolvedValue({ id: 'n', created: true }) };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  return { userManagementRepo, createNotificationUseCase, logger };
}

function makeService(deps: ReturnType<typeof makeDeps>) {
  return new NotifyOffersExpiredService(
    deps.userManagementRepo as never,
    deps.createNotificationUseCase as never,
    deps.logger as never,
  );
}

describe('NotifyOffersExpiredService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fans one platform-scoped EMAIL digest out to every active OP/AM', async () => {
    const deps = makeDeps();
    deps.userManagementRepo.findActiveByRoles.mockResolvedValue([
      { email: 'op@properfy.test' },
      { email: 'am@properfy.test' },
    ]);

    await makeService(deps).notify({ expiredCount: 3, sweepDate: '2026-04-15' });

    expect(deps.userManagementRepo.findActiveByRoles).toHaveBeenCalledWith(['OP', 'AM']);
    expect(deps.createNotificationUseCase.execute).toHaveBeenCalledTimes(2);
    for (const recipient of ['op@properfy.test', 'am@properfy.test']) {
      expect(deps.createNotificationUseCase.execute).toHaveBeenCalledWith({
        tenantId: null,
        recipient,
        channel: 'EMAIL',
        templateCode: 'OFFERS_EXPIRED_ALERT',
        payloadJson: { expiredOfferCount: '3', sweepDate: '2026-04-15' },
      });
    }
  });

  it('only uses variables declared as the alert payload keys', () => {
    expect([...OFFERS_EXPIRED_ALERT_PAYLOAD_KEYS].sort()).toEqual(['expiredOfferCount', 'sweepDate']);
  });

  it('logs and returns without sending when there is no active OP/AM', async () => {
    const deps = makeDeps();
    deps.userManagementRepo.findActiveByRoles.mockResolvedValue([]);

    await makeService(deps).notify({ expiredCount: 1, sweepDate: '2026-04-15' });

    expect(deps.createNotificationUseCase.execute).not.toHaveBeenCalled();
    expect(deps.logger.error).toHaveBeenCalled();
  });

  it('logs a failed recipient but still attempts the others', async () => {
    const deps = makeDeps();
    deps.userManagementRepo.findActiveByRoles.mockResolvedValue([
      { id: 'user-op', email: 'op@properfy.test' },
      { id: 'user-am', email: 'am@properfy.test' },
    ]);
    deps.createNotificationUseCase.execute
      .mockRejectedValueOnce(new Error('smtp down'))
      .mockResolvedValueOnce({ id: 'n', created: true });

    await makeService(deps).notify({ expiredCount: 2, sweepDate: '2026-04-15' });

    expect(deps.createNotificationUseCase.execute).toHaveBeenCalledTimes(2);
    expect(deps.logger.error).toHaveBeenCalled();
  });

  it('logs the failed recipient by userId, never the raw email address', async () => {
    const deps = makeDeps();
    deps.userManagementRepo.findActiveByRoles.mockResolvedValue([
      { id: 'user-op', email: 'op@properfy.test' },
      { id: 'user-am', email: 'am@properfy.test' },
    ]);
    deps.createNotificationUseCase.execute
      .mockRejectedValueOnce(new Error('smtp down'))
      .mockResolvedValueOnce({ id: 'n', created: true });

    await makeService(deps).notify({ expiredCount: 2, sweepDate: '2026-04-15' });

    expect(deps.logger.error).toHaveBeenCalledTimes(1);
    const [logContext] = deps.logger.error.mock.calls[0] as [Record<string, unknown>, string];

    // The structured error context must not leak the recipient's email (PII).
    expect(JSON.stringify(logContext)).not.toContain('op@properfy.test');
    expect(logContext).not.toHaveProperty('recipient');

    // ...but it must still carry a usable identifier to diagnose which send failed.
    expect(logContext).toMatchObject({ userId: 'user-op', index: 0, recipientCount: 2 });
  });
});
