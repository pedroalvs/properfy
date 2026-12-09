import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NotifyReportSyncStuckService,
  REPORT_SYNC_STUCK_ALERT_PAYLOAD_KEYS,
} from './notify-report-sync-stuck.service';

function makeDeps() {
  const userManagementRepo = { findActiveByRoles: vi.fn().mockResolvedValue([]) };
  const createNotificationUseCase = { execute: vi.fn().mockResolvedValue({ id: 'n', created: true }) };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  return { userManagementRepo, createNotificationUseCase, logger };
}

function makeService(deps: ReturnType<typeof makeDeps>) {
  return new NotifyReportSyncStuckService(
    deps.userManagementRepo as never,
    deps.createNotificationUseCase as never,
    deps.logger as never,
  );
}

const INPUT = {
  appointmentCode: 'INS-0042',
  inspectorName: 'Jane Doe',
  agencyName: 'ABC Realty',
  hoursAwaitingSync: 3,
};

describe('NotifyReportSyncStuckService', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('fans one platform-scoped EMAIL alert out to every active OP/AM (never SMS)', async () => {
    const deps = makeDeps();
    deps.userManagementRepo.findActiveByRoles.mockResolvedValue([
      { id: 'u-op', email: 'op@properfy.test' },
      { id: 'u-am', email: 'am@properfy.test' },
    ]);

    await makeService(deps).notify(INPUT);

    expect(deps.userManagementRepo.findActiveByRoles).toHaveBeenCalledWith(['OP', 'AM']);
    expect(deps.createNotificationUseCase.execute).toHaveBeenCalledTimes(2);
    for (const recipient of ['op@properfy.test', 'am@properfy.test']) {
      expect(deps.createNotificationUseCase.execute).toHaveBeenCalledWith({
        tenantId: null,
        recipient,
        channel: 'EMAIL',
        templateCode: 'REPORT_SYNC_STUCK_ALERT',
        payloadJson: {
          appointmentCode: 'INS-0042',
          inspectorName: 'Jane Doe',
          agencyName: 'ABC Realty',
          hoursAwaitingSync: '3',
        },
      });
    }
  });

  it('falls back to a generic inspector label when the name is null', async () => {
    const deps = makeDeps();
    deps.userManagementRepo.findActiveByRoles.mockResolvedValue([{ id: 'u', email: 'op@properfy.test' }]);

    await makeService(deps).notify({ ...INPUT, inspectorName: null });

    expect(deps.createNotificationUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({ payloadJson: expect.objectContaining({ inspectorName: 'An inspector' }) }),
    );
  });

  it('only uses the declared payload keys', () => {
    expect([...REPORT_SYNC_STUCK_ALERT_PAYLOAD_KEYS].sort()).toEqual(
      ['agencyName', 'appointmentCode', 'hoursAwaitingSync', 'inspectorName'],
    );
  });

  it('logs and sends nothing when there is no active OP/AM', async () => {
    const deps = makeDeps();
    deps.userManagementRepo.findActiveByRoles.mockResolvedValue([]);

    await makeService(deps).notify(INPUT);

    expect(deps.createNotificationUseCase.execute).not.toHaveBeenCalled();
    expect(deps.logger.error).toHaveBeenCalled();
  });

  it('logs a failed recipient by userId, never the raw email', async () => {
    const deps = makeDeps();
    deps.userManagementRepo.findActiveByRoles.mockResolvedValue([
      { id: 'u-op', email: 'op@properfy.test' },
      { id: 'u-am', email: 'am@properfy.test' },
    ]);
    deps.createNotificationUseCase.execute
      .mockRejectedValueOnce(new Error('smtp down'))
      .mockResolvedValueOnce({ id: 'n', created: true });

    await makeService(deps).notify(INPUT);

    expect(deps.logger.error).toHaveBeenCalledTimes(1);
    const [logContext] = deps.logger.error.mock.calls[0] as [Record<string, unknown>, string];
    expect(JSON.stringify(logContext)).not.toContain('op@properfy.test');
    expect(logContext).not.toHaveProperty('recipient');
    expect(logContext).toMatchObject({ userId: 'u-op', index: 0, recipientCount: 2 });
  });
});
