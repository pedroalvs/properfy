import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertStuckReportSyncUseCase } from './alert-stuck-report-sync.use-case';

const NOW = new Date('2026-12-03T12:00:00.000Z');
const clock = { now: () => NOW };

function stuckRow(overrides: Record<string, unknown> = {}) {
  return {
    executionId: 'exec-1',
    appointmentId: 'appt-1',
    tenantId: 'tenant-1',
    appointmentCode: 'INS-0042',
    inspectorName: 'Jane Doe',
    agencyName: 'ABC Realty',
    declaredAt: new Date('2026-12-03T09:00:00.000Z'), // 3h before NOW
    ...overrides,
  };
}

function build(overrides: {
  setting?: { alertEnabled: boolean; alertThresholdHours: number };
  rows?: unknown[];
  markResults?: boolean[];
} = {}) {
  const reader = { findStuckAwaitingSync: vi.fn().mockResolvedValue(overrides.rows ?? [stuckRow()]) };
  const executionRepo = { markReportSyncAlerted: vi.fn() };
  (overrides.markResults ?? [true]).forEach((r) => executionRepo.markReportSyncAlerted.mockResolvedValueOnce(r));
  executionRepo.markReportSyncAlerted.mockResolvedValue(true);
  const settingsReader = {
    get: vi.fn().mockResolvedValue(overrides.setting ?? { alertEnabled: true, alertThresholdHours: 2 }),
  };
  const notifyService = { notify: vi.fn().mockResolvedValue(undefined) };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const useCase = new AlertStuckReportSyncUseCase(
    reader as never,
    executionRepo as never,
    settingsReader as never,
    notifyService as never,
    logger as never,
    clock as never,
  );
  return { useCase, reader, executionRepo, settingsReader, notifyService, logger };
}

describe('AlertStuckReportSyncUseCase', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('is a no-op when the QA alert is disabled', async () => {
    const t = build({ setting: { alertEnabled: false, alertThresholdHours: 2 } });
    const out = await t.useCase.execute();

    expect(out).toEqual({ enabled: false, checkedCount: 0, alertedCount: 0, failedCount: 0 });
    expect(t.reader.findStuckAwaitingSync).not.toHaveBeenCalled();
    expect(t.notifyService.notify).not.toHaveBeenCalled();
  });

  it('queries with a cutoff of now minus the configured threshold hours', async () => {
    const t = build({ setting: { alertEnabled: true, alertThresholdHours: 2 } });
    await t.useCase.execute();

    const expectedCutoff = new Date(NOW.getTime() - 2 * 60 * 60 * 1000);
    expect(t.reader.findStuckAwaitingSync).toHaveBeenCalledWith(expectedCutoff);
  });

  it('alerts the ops team once per claimed job with the elapsed hours', async () => {
    const t = build();
    const out = await t.useCase.execute();

    expect(t.executionRepo.markReportSyncAlerted).toHaveBeenCalledWith('exec-1', NOW);
    expect(t.notifyService.notify).toHaveBeenCalledWith({
      appointmentCode: 'INS-0042',
      inspectorName: 'Jane Doe',
      agencyName: 'ABC Realty',
      hoursAwaitingSync: 3,
    });
    expect(out).toEqual({ enabled: true, checkedCount: 1, alertedCount: 1, failedCount: 0 });
  });

  it('does not alert a job it lost the claim race for (already alerted)', async () => {
    const t = build({ rows: [stuckRow()], markResults: [false] });
    const out = await t.useCase.execute();

    expect(t.notifyService.notify).not.toHaveBeenCalled();
    expect(out).toEqual({ enabled: true, checkedCount: 1, alertedCount: 0, failedCount: 0 });
  });

  it('counts a failed send without aborting the sweep', async () => {
    const t = build({ rows: [stuckRow({ executionId: 'e1', appointmentId: 'a1' }), stuckRow({ executionId: 'e2', appointmentId: 'a2' })] });
    t.notifyService.notify.mockRejectedValueOnce(new Error('smtp')).mockResolvedValueOnce(undefined);

    const out = await t.useCase.execute();

    expect(t.executionRepo.markReportSyncAlerted).toHaveBeenCalledTimes(2);
    expect(out.failedCount).toBe(1);
    expect(out.checkedCount).toBe(2);
    expect(t.logger.error).toHaveBeenCalled();
  });
});
