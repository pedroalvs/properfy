import { describe, it, expect } from 'vitest';
import {
  reportSyncPendingMarkerSchema,
  reportSyncMarkerResponseSchema,
  reportSyncPendingOpsItemSchema,
  listReportSyncPendingQuerySchema,
  inspectorReportSyncPendingItemSchema,
  inspectorReportSyncPendingResponseSchema,
} from './report-sync';

const APPT = '11111111-1111-4111-8111-111111111111';
const INSP = '22222222-2222-4222-8222-222222222222';
const NOW_ISO = '2026-12-03T09:00:00.000Z';

describe('reportSyncPendingMarkerSchema', () => {
  it('accepts a declaredAt instant and serializes a Date to ISO', () => {
    expect(reportSyncPendingMarkerSchema.safeParse({ declaredAt: NOW_ISO }).success).toBe(true);
    const parsed = reportSyncPendingMarkerSchema.parse({ declaredAt: new Date(NOW_ISO) });
    expect(parsed.declaredAt).toBe(NOW_ISO);
  });

  it('requires declaredAt', () => {
    expect(reportSyncPendingMarkerSchema.safeParse({}).success).toBe(false);
  });
});

describe('reportSyncMarkerResponseSchema', () => {
  it('accepts a set marker and a null (cleared) marker', () => {
    expect(
      reportSyncMarkerResponseSchema.safeParse({
        appointmentId: APPT,
        reportSyncPending: { declaredAt: NOW_ISO },
      }).success,
    ).toBe(true);
    expect(
      reportSyncMarkerResponseSchema.safeParse({ appointmentId: APPT, reportSyncPending: null })
        .success,
    ).toBe(true);
  });
});

describe('reportSyncPendingOpsItemSchema', () => {
  it('accepts a full ops row (no GPS fields in the contract)', () => {
    const row = {
      appointmentId: APPT,
      appointmentCode: 'INS-0042',
      agencyName: 'ABC Realty',
      inspectorId: INSP,
      inspectorName: 'Jane Doe',
      propertyAddress: '123 Main St',
      declaredAt: NOW_ISO,
      elapsedMinutes: 125,
    };
    const parsed = reportSyncPendingOpsItemSchema.parse(row);
    expect(parsed.elapsedMinutes).toBe(125);
    // §7.9: the ops contract exposes no coordinate keys.
    expect(Object.keys(parsed)).not.toContain('latitude');
    expect(Object.keys(parsed)).not.toContain('longitude');
  });

  it('rejects a negative elapsedMinutes', () => {
    expect(
      reportSyncPendingOpsItemSchema.safeParse({
        appointmentId: APPT,
        appointmentCode: 'INS-0042',
        agencyName: 'ABC Realty',
        inspectorId: null,
        inspectorName: null,
        propertyAddress: null,
        declaredAt: NOW_ISO,
        elapsedMinutes: -1,
      }).success,
    ).toBe(false);
  });
});

describe('listReportSyncPendingQuerySchema', () => {
  it('coerces pagination params', () => {
    const parsed = listReportSyncPendingQuerySchema.parse({ page: '2', pageSize: '10' });
    expect(parsed.page).toBe(2);
    expect(parsed.pageSize).toBe(10);
  });
});

describe('inspector report-sync-pending list', () => {
  it('accepts an own-scope item (no inspector identity fields)', () => {
    const item = {
      appointmentId: APPT,
      appointmentCode: 'INS-0042',
      propertyAddress: '123 Main St',
      suburb: 'Sydney',
      declaredAt: NOW_ISO,
    };
    expect(inspectorReportSyncPendingItemSchema.safeParse(item).success).toBe(true);
    expect(inspectorReportSyncPendingResponseSchema.safeParse({ items: [item] }).success).toBe(true);
    expect(inspectorReportSyncPendingResponseSchema.safeParse({ items: [] }).success).toBe(true);
  });
});
