import { describe, it, expect, vi, beforeEach } from 'vitest';
import { InspectorDocumentExpiryReminderWorker } from '../inspector-document-expiry-reminder.worker';
import type { VerifiedDocumentExpiry } from '../../../domain/inspector-verified-expiry.reader';

// now = 2026-12-02T10:00:00Z → Australia/Sydney (AEDT, +11) civil date 2026-12-02.
// The worker derives civil dates with an explicit Sydney Intl formatter, so the
// result does not depend on the process TZ (business-rule tz, not local tz).
const NOW = new Date('2026-12-02T10:00:00Z');
const TODAY = '2026-12-02';
const LAPSED_DAY = '2026-12-01';
const WINDOW_END = '2027-01-01'; // today + 30

function makeWorker(rows: VerifiedDocumentExpiry[]) {
  const expiryReader = { findVerifiedExpiringBetween: vi.fn().mockResolvedValue(rows) };
  const submissionRepo = { hasConfirmedInReview: vi.fn().mockResolvedValue(false) };
  const reminderRepo = {
    wasReminded: vi.fn().mockResolvedValue(false),
    recordReminder: vi.fn().mockResolvedValue(true),
  };
  const audit = { log: vi.fn() };
  const notice = { execute: vi.fn().mockResolvedValue({ noticeId: 'n', created: true }) };
  const clock = { now: () => NOW };
  const worker = new InspectorDocumentExpiryReminderWorker(
    expiryReader as never,
    submissionRepo as never,
    reminderRepo as never,
    audit as never,
    notice,
    clock,
  );
  return { worker, expiryReader, submissionRepo, reminderRepo, audit, notice };
}

const expiring: VerifiedDocumentExpiry = {
  inspectorId: 'insp-1',
  inspectorName: 'Jo Tester',
  documentType: 'INSURANCE',
  expiresAt: '2026-12-15',
};

describe('InspectorDocumentExpiryReminderWorker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('scans the [yesterday, today+30] civil window in platform tz', async () => {
    const { worker, expiryReader } = makeWorker([]);
    await worker.execute();
    expect(expiryReader.findVerifiedExpiringBetween).toHaveBeenCalledWith(LAPSED_DAY, WINDOW_END);
    expect(TODAY).toBe('2026-12-02');
  });

  it('sends one reminder for a document expiring within 30 days', async () => {
    const { worker, notice, reminderRepo } = makeWorker([expiring]);
    const result = await worker.execute();
    expect(reminderRepo.recordReminder).toHaveBeenCalledWith('insp-1', 'INSURANCE', '2026-12-15');
    expect(notice.execute).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'INSPECTOR_DOCUMENT_EXPIRING', inspectorIds: ['insp-1'] }),
    );
    expect(result.remindersSent).toBe(1);
  });

  it('does not re-send when the marker already exists (dedupe)', async () => {
    const { worker, notice, reminderRepo } = makeWorker([expiring]);
    reminderRepo.recordReminder.mockResolvedValue(false);
    const result = await worker.execute();
    expect(notice.execute).not.toHaveBeenCalled();
    expect(result.remindersSent).toBe(0);
  });

  it('suppresses the reminder when a renewal is already in review', async () => {
    const { worker, notice, submissionRepo, reminderRepo } = makeWorker([expiring]);
    submissionRepo.hasConfirmedInReview.mockResolvedValue(true);
    const result = await worker.execute();
    expect(reminderRepo.recordReminder).not.toHaveBeenCalled();
    expect(notice.execute).not.toHaveBeenCalled();
    expect(result.remindersSent).toBe(0);
  });

  it('still reminds for a document expiring in exactly 30 days (window end inclusive)', async () => {
    const { worker, notice } = makeWorker([{ ...expiring, expiresAt: WINDOW_END }]);
    const result = await worker.execute();
    expect(notice.execute).toHaveBeenCalled();
    expect(result.remindersSent).toBe(1);
  });

  it('emits a one-shot lapse ops signal the day after expiry (no inspector notice)', async () => {
    const { worker, notice, audit, reminderRepo } = makeWorker([
      { ...expiring, expiresAt: LAPSED_DAY },
    ]);
    const result = await worker.execute();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'inspector_document.lapsed', actorType: 'SYSTEM', tenantId: null }),
    );
    expect(notice.execute).not.toHaveBeenCalled();
    expect(reminderRepo.recordReminder).not.toHaveBeenCalled();
    expect(result.lapsesSignalled).toBe(1);
  });
});
