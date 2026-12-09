import { describe, it, expect } from 'vitest';
import {
  loginResponseSchema,
  refreshResponseSchema,
  meResponseSchema,
  portalDataResponseSchema,
  dashboardStatsResponseSchema,
  inspectorDayCountSchema,
  agencyFinancialExportResponseSchema,
  inspectorAppointmentDetailResponseSchema,
  inspectorScheduleMonthResponseSchema,
  appointmentResponseSchema,
  inspectorEarningsSummaryResponseSchema,
  marketplaceOfferDetailAppointmentSchema,
  marketplaceOfferResponseSchema,
  inspectorScheduleItemSchema,
  inspectorScheduleMonthItemSchema,
  invoiceResponseSchema,
  invoiceSnapshotLineSchema,
  financialEntryResponseSchema,
  inspectorResponseSchema,
  startInspectionResponseSchema,
  finishInspectionResponseSchema,
  serviceGroupResponseSchema,
} from './responses';

describe('invoiceSnapshotLineSchema — Q12 bonus line (TASK-F08-6)', () => {
  const serviceLine = {
    serviceDate: '2026-11-02',
    appointmentId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee201',
    appointmentCode: 'APT-0001',
    propertyAddress: '1 Test St',
    serviceType: 'Routine Inspection',
    amount: 80,
    agencyId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee202',
    agencyName: 'Agency X',
    branchId: null,
    branchName: null,
  };

  it('defaults a legacy line (no kind) to SERVICE', () => {
    const parsed = invoiceSnapshotLineSchema.parse(serviceLine);
    expect(parsed.kind).toBe('SERVICE');
  });

  it('accepts a BONUS line with null appointment and bonus fields', () => {
    const parsed = invoiceSnapshotLineSchema.parse({
      kind: 'BONUS',
      serviceDate: '2026-11-10',
      appointmentId: null,
      appointmentCode: null,
      propertyAddress: null,
      serviceType: null,
      amount: 30,
      agencyId: null,
      agencyName: null,
      branchId: null,
      branchName: null,
      entryId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee301',
      rewardAwardId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee302',
      description: 'Bonus: Weekly volume · Week of Mon 2 Nov',
    });
    expect(parsed.kind).toBe('BONUS');
    expect(parsed.appointmentId).toBeNull();
    expect(parsed.description).toContain('Bonus');
  });

  it('rejects a SERVICE line missing appointmentId', () => {
    expect(() =>
      invoiceSnapshotLineSchema.parse({ ...serviceLine, appointmentId: null }),
    ).toThrow();
  });
});

describe('financialEntryResponseSchema — nullable tenantId (Q12)', () => {
  const base = {
    id: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee401',
    appointmentId: null,
    inspectorId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee402',
    entryType: 'INSPECTOR_BONUS',
    amount: 30,
    currency: 'AUD',
    status: 'APPROVED',
    description: 'Bonus: Weekly volume · Week of Mon 2 Nov',
    effectiveAt: '2026-11-10T01:00:00.000Z',
    initiatedByUserId: null,
    approvedByUserId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee403',
    approvedAt: '2026-11-10T01:00:00.000Z',
    referenceEntryId: null,
    reason: null,
    createdAt: '2026-11-10T01:00:00.000Z',
  };

  it('accepts a null tenantId (bonus entry)', () => {
    const parsed = financialEntryResponseSchema.parse({ ...base, tenantId: null });
    expect(parsed.tenantId).toBeNull();
  });

  it('still accepts a tenant-scoped entry', () => {
    const parsed = financialEntryResponseSchema.parse({
      ...base,
      tenantId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee404',
      entryType: 'INSPECTOR_PAYOUT',
    });
    expect(parsed.tenantId).toBe('4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee404');
  });
});

describe('serviceGroupResponseSchema — assignedInspectorName', () => {
  const validBase = {
    id: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee201',
    tenantId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee202',
    serviceTypeId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee203',
    status: 'ACCEPTED',
    groupSize: 1,
    offeredCount: 0,
    confirmedCount: 0,
    scheduledDate: '2026-07-10',
    timeWindow: '08:00-12:00',
    assignedInspectorId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee204',
    publishedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
  };

  // Regression: the Fastify Zod serializer strips any undeclared key, so the
  // inspector name must be part of the schema or it never reaches the UI (which
  // then shows "—"). This guards the field against being dropped again.
  it('retains assignedInspectorName when present', () => {
    const result = serviceGroupResponseSchema.safeParse({ ...validBase, assignedInspectorName: 'Alice Smith' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.assignedInspectorName).toBe('Alice Smith');
  });

  it('accepts a null assignedInspectorName', () => {
    const result = serviceGroupResponseSchema.safeParse({ ...validBase, assignedInspectorName: null });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.assignedInspectorName).toBeNull();
  });

  it('accepts omission of assignedInspectorName', () => {
    const result = serviceGroupResponseSchema.safeParse(validBase);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.assignedInspectorName).toBeUndefined();
  });
});

describe('appointmentResponseSchema — appointmentCode / code', () => {
  const validBase = {
    id: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee111',
    tenantId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee112',
    branchId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee113',
    propertyId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee114',
    serviceTypeId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee115',
    inspectorId: null,
    status: 'SCHEDULED',
    scheduledDate: '2026-07-10',
    timeSlotStart: '09:00',
    timeSlotEnd: '12:00',
    rentalTenantConfirmationStatus: 'PENDING',
    priceAmount: 100,
    payoutAmount: 80,
    notes: null,
    createdByUserId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee116',
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  };

  it('accepts appointmentCode when present (detail endpoint)', () => {
    const result = appointmentResponseSchema.safeParse({ ...validBase, appointmentCode: 'INS-0058' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.appointmentCode).toBe('INS-0058');
  });

  it('accepts code when present (list endpoint alias)', () => {
    const result = appointmentResponseSchema.safeParse({ ...validBase, code: 'INS-0058' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.code).toBe('INS-0058');
  });

  it('accepts omission of both optional fields', () => {
    const result = appointmentResponseSchema.safeParse(validBase);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.appointmentCode).toBeUndefined();
      expect(result.data.code).toBeUndefined();
    }
  });

  it('rejects non-string appointmentCode / code', () => {
    expect(appointmentResponseSchema.safeParse({ ...validBase, appointmentCode: 58 }).success).toBe(false);
    expect(appointmentResponseSchema.safeParse({ ...validBase, code: 58 }).success).toBe(false);
  });

  // Regression: this schema IS the Fastify response schema for GET /v1/appointments
  // and /v1/appointments/:id, and fastify-type-provider-zod serialises
  // `schema.safeParse(data).data`. A plain z.object strips unknown keys, so a field
  // the use case computes but the schema does not declare is silently dropped on the
  // way out — which is exactly what happened to `isOverdue`: the backend computed it,
  // the browser never received it, and the web badge/banner/board icon were dead code.
  // Every web test passed throughout, because the fixtures hardcode the flag.
  it('carries isOverdue across the wire instead of stripping it', () => {
    const result = appointmentResponseSchema.safeParse({ ...validBase, isOverdue: true });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.isOverdue).toBe(true);
  });

  it('leaves isOverdue optional so other producers of this shape still validate', () => {
    const result = appointmentResponseSchema.safeParse(validBase);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.isOverdue).toBeUndefined();
  });

  it('rejects a non-boolean isOverdue', () => {
    expect(
      appointmentResponseSchema.safeParse({ ...validBase, isOverdue: 'true' }).success,
    ).toBe(false);
  });

  // Same failure mode as isOverdue above, one field later: the map's Confirm
  // column reads the rental tenant's weekly availability off the LIST payload.
  // Undeclared here, the list use case would compute it and the serializer
  // would drop it with no error anywhere.
  it('carries rentalTenantAvailableSlots across the wire instead of stripping it', () => {
    const slots = [{ dayOfWeek: 'MON', start: '09:00', end: '12:00' }];
    const result = appointmentResponseSchema.safeParse({
      ...validBase,
      rentalTenantAvailableSlots: slots,
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.rentalTenantAvailableSlots).toEqual(slots);
  });

  it('accepts a null rentalTenantAvailableSlots for appointments with no availability', () => {
    const result = appointmentResponseSchema.safeParse({
      ...validBase,
      rentalTenantAvailableSlots: null,
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.rentalTenantAvailableSlots).toBeNull();
  });

  it('keeps legacy slots readable even when their clock was accepted only by the old contract', () => {
    const legacySlots = [{ dayOfWeek: 'MON', start: '24:00', end: '25:00' }];
    const result = appointmentResponseSchema.safeParse({
      ...validBase,
      rentalTenantAvailableSlots: legacySlots,
    });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.rentalTenantAvailableSlots).toEqual(legacySlots);
  });

  it('leaves rentalTenantAvailableSlots optional for appointment responses that do not include it', () => {
    const result = appointmentResponseSchema.safeParse(validBase);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.rentalTenantAvailableSlots).toBeUndefined();
  });

  it('rejects a malformed slot rather than passing junk to the UI', () => {
    expect(
      appointmentResponseSchema.safeParse({
        ...validBase,
        rentalTenantAvailableSlots: [{ dayOfWeek: 'FUNDAY', start: '09:00', end: '12:00' }],
      }).success,
    ).toBe(false);
    // start must precede end — the shared refine, not a new rule.
    expect(
      appointmentResponseSchema.safeParse({
        ...validBase,
        rentalTenantAvailableSlots: [{ dayOfWeek: 'MON', start: '17:00', end: '09:00' }],
      }).success,
    ).toBe(false);
  });
});

describe('agencyFinancialExportResponseSchema (031)', () => {
  it('accepts a base64 XLSX payload', () => {
    const result = agencyFinancialExportResponseSchema.safeParse({
      filename: 'financial-statement.xlsx',
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      contentBase64: 'WExTWA==',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a payload missing contentBase64', () => {
    const result = agencyFinancialExportResponseSchema.safeParse({
      filename: 'x.xlsx',
      contentType: 'application/octet-stream',
    });
    expect(result.success).toBe(false);
  });
});

describe('loginResponseSchema', () => {
  const validLogin = {
    accessToken: 'access-token-value',
    refreshToken: 'refresh-token-value',
    user: {
      id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      name: 'Test User',
      email: 'test@example.com',
      role: 'CL_ADMIN',
      tenantId: 'b1ffcd00-0a1c-4ef9-cc7e-7cc0ce491b22',
    },
  };

  it('should accept valid login response', () => {
    const result = loginResponseSchema.safeParse(validLogin);
    expect(result.success).toBe(true);
  });

  it('should accept null tenantId', () => {
    const result = loginResponseSchema.safeParse({
      ...validLogin,
      user: { ...validLogin.user, tenantId: null },
    });
    expect(result.success).toBe(true);
  });

  it('should not require expiresIn', () => {
    const result = loginResponseSchema.safeParse(validLogin);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).not.toHaveProperty('expiresIn');
    }
  });
});

describe('inspectorScheduleMonthResponseSchema', () => {
  const appointment = {
    id: '00000000-0000-0000-0000-000000000001',
    appointmentCode: 'INS-0001',
    status: 'SCHEDULED',
    scheduledDate: '2026-03-21',
    timeSlotStart: '09:00',
    timeSlotEnd: '11:00',
    serviceTypeId: '00000000-0000-0000-0000-000000000002',
    propertyId: '00000000-0000-0000-0000-000000000003',
    propertyAddress: '1 Test St, Sydney NSW 2000',
    suburb: 'Sydney',
    serviceTypeName: 'Routine Inspection',
    flowType: 'ROUTINE',
    rentalTenantConfirmationStatus: 'CONFIRMED',
    keyRequired: false,
    meetingLocation: null,
    executionStatus: 'NOT_STARTED',
    agencyName: 'Test Agency',
    alerts: { hasOpenIssue: false, keyRequired: false, hasKeyLocation: false, hasRestrictions: false },
  };

  it('accepts the monthly schedule payload used by the PWA schedule screen', () => {
    const result = inspectorScheduleMonthResponseSchema.safeParse({
      today: '2026-03-21',
      from: '2026-03-21',
      to: '2026-04-20',
      days: [{ date: '2026-03-21', count: 1, hasUrgent: false }],
      appointments: [appointment],
      overdueAppointments: [{ ...appointment, scheduledDate: '2026-03-20', isOverdue: true }],
    });

    expect(result.success).toBe(true);
  });

  it('rejects appointments without card summary fields', () => {
    const result = inspectorScheduleMonthResponseSchema.safeParse({
      today: '2026-03-21',
      from: '2026-03-21',
      to: '2026-04-20',
      days: [{ date: '2026-03-21', count: 1, hasUrgent: false }],
      appointments: [{ ...appointment, propertyAddress: undefined }],
      overdueAppointments: [],
    });

    expect(result.success).toBe(false);
  });
});

describe('refreshResponseSchema', () => {
  const validRefresh = {
    accessToken: 'new-access-token',
    refreshToken: 'new-refresh-token',
  };

  it('should accept valid refresh response', () => {
    const result = refreshResponseSchema.safeParse(validRefresh);
    expect(result.success).toBe(true);
  });

  it('should not require expiresIn', () => {
    const result = refreshResponseSchema.safeParse(validRefresh);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).not.toHaveProperty('expiresIn');
    }
  });
});

describe('meResponseSchema', () => {
  const validMe = {
    id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    name: 'Test User',
    email: 'test@example.com',
    role: 'AM',
    tenantId: null,
    branchId: null,
    totpEnabled: true,
    phone: '+61412345678',
    status: 'ACTIVE',
    lastLoginAt: '2026-03-17T10:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    timezone: 'Australia/Sydney',
    personalTimezone: null,
  };

  it('should accept valid me response with all fields', () => {
    const result = meResponseSchema.safeParse(validMe);
    expect(result.success).toBe(true);
  });

  it('should accept null phone and lastLoginAt', () => {
    const result = meResponseSchema.safeParse({
      ...validMe,
      phone: null,
      lastLoginAt: null,
    });
    expect(result.success).toBe(true);
  });

  it('should reject missing phone field', () => {
    const { phone: _phone, ...without } = validMe;
    const result = meResponseSchema.safeParse(without);
    expect(result.success).toBe(false);
  });

  it('should reject missing status field', () => {
    const { status: _status, ...without } = validMe;
    const result = meResponseSchema.safeParse(without);
    expect(result.success).toBe(false);
  });

  it('should reject missing createdAt field', () => {
    const { createdAt: _createdAt, ...without } = validMe;
    const result = meResponseSchema.safeParse(without);
    expect(result.success).toBe(false);
  });

  it('should retain clUserPermissions when present (031)', () => {
    const result = meResponseSchema.safeParse({
      ...validMe,
      role: 'CL_USER',
      tenantId: 'b1ffcd00-0a1c-4ef9-cc7e-7cc0ce491b22',
      clUserPermissions: ['view_financials', 'create_appointments'],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.clUserPermissions).toEqual(['view_financials', 'create_appointments']);
    }
  });

  it('should accept a me response without clUserPermissions (optional, 031)', () => {
    const result = meResponseSchema.safeParse(validMe);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.clUserPermissions).toBeUndefined();
    }
  });

  it('should reject clUserPermissions with non-string elements (031)', () => {
    const result = meResponseSchema.safeParse({ ...validMe, clUserPermissions: [123, 'view_financials'] });
    expect(result.success).toBe(false);
  });
});

describe('portalDataResponseSchema', () => {
  it('should accept restrictions as object', () => {
    const result = portalDataResponseSchema.safeParse({
      token: { status: 'ACTIVE', isReadOnly: false, isExpired: false, canRequestNewLink: false, expiresAt: '2026-04-01T00:00:00.000Z' },
      appointment: { id: '123' },
      contact: null,
      restrictions: { isHome: true, notes: 'Ring bell' },
    });
    expect(result.success).toBe(true);
  });

  it('should accept restrictions as null', () => {
    const result = portalDataResponseSchema.safeParse({
      token: { status: 'ACTIVE', isReadOnly: false, isExpired: false, canRequestNewLink: false, expiresAt: '2026-04-01T00:00:00.000Z' },
      appointment: { id: '123' },
      contact: null,
      restrictions: null,
    });
    expect(result.success).toBe(true);
  });

  it('should accept missing restrictions (defaults to undefined)', () => {
    const result = portalDataResponseSchema.safeParse({
      token: { status: 'ACTIVE', isReadOnly: false, isExpired: false, canRequestNewLink: false, expiresAt: '2026-04-01T00:00:00.000Z' },
      appointment: { id: '123' },
      contact: null,
    });
    expect(result.success).toBe(true);
  });

  const validBase = {
    token: { status: 'ACTIVE', isReadOnly: false, isExpired: false, canRequestNewLink: false, expiresAt: '2026-04-01T00:00:00.000Z' },
    appointment: { id: '123' },
    contact: null,
    restrictions: null,
  };

  it('should accept rentalTenantNames and propertyManager', () => {
    const result = portalDataResponseSchema.safeParse({
      ...validBase,
      rentalTenantNames: ['Daniel Anderson', 'Hiranya Koehler'],
      propertyManager: 'Belle Property Randwick',
    });
    expect(result.success).toBe(true);
  });

  it('should accept propertyManager as null and omitted new fields', () => {
    expect(portalDataResponseSchema.safeParse({ ...validBase, propertyManager: null }).success).toBe(true);
    expect(portalDataResponseSchema.safeParse(validBase).success).toBe(true);
  });

  it('should accept an empty rentalTenantNames array', () => {
    expect(portalDataResponseSchema.safeParse({ ...validBase, rentalTenantNames: [] }).success).toBe(true);
  });

  it('should reject rentalTenantNames with non-string members', () => {
    expect(portalDataResponseSchema.safeParse({ ...validBase, rentalTenantNames: [123] }).success).toBe(false);
    expect(portalDataResponseSchema.safeParse({ ...validBase, rentalTenantNames: 'Daniel' }).success).toBe(false);
  });

  it('should reject non-string propertyManager', () => {
    expect(portalDataResponseSchema.safeParse({ ...validBase, propertyManager: 42 }).success).toBe(false);
    expect(portalDataResponseSchema.safeParse({ ...validBase, propertyManager: { name: 'x' } }).success).toBe(false);
  });

  it('should accept expired token with canRequestNewLink flag', () => {
    const result = portalDataResponseSchema.safeParse({
      token: { status: 'EXPIRED', isReadOnly: true, isExpired: true, canRequestNewLink: true, expiresAt: '2026-04-01T00:00:00.000Z' },
      appointment: { id: '123' },
      contact: null,
      restrictions: null,
    });
    expect(result.success).toBe(true);
  });

  it('should reject token missing isExpired flag', () => {
    const result = portalDataResponseSchema.safeParse({
      token: { status: 'ACTIVE', isReadOnly: false, expiresAt: '2026-04-01T00:00:00.000Z' },
      appointment: { id: '123' },
      contact: null,
    });
    expect(result.success).toBe(false);
  });

  it('should reject token missing canRequestNewLink flag', () => {
    const result = portalDataResponseSchema.safeParse({
      token: { status: 'ACTIVE', isReadOnly: false, isExpired: false, expiresAt: '2026-04-01T00:00:00.000Z' },
      appointment: { id: '123' },
      contact: null,
    });
    expect(result.success).toBe(false);
  });

  it('should accept existingResponse metadata when present', () => {
    const result = portalDataResponseSchema.safeParse({
      token: { status: 'ACTIVE', isReadOnly: false, isExpired: false, canRequestNewLink: false, expiresAt: '2026-04-01T00:00:00.000Z' },
      appointment: { id: '123' },
      contact: null,
      restrictions: null,
      existingResponse: {
        type: 'CONFIRMED',
        createdAt: '2026-03-20T10:00:00.000Z',
        summary: 'Tenant confirmed attendance',
      },
    });
    expect(result.success).toBe(true);
  });
});

// ─── T-027-102: dashboardStatsResponseSchema — new fields ─────────────────

const amPayload = {
  appointmentsByStatus: {
    draft: 5,
    awaitingInspector: 8,
    scheduled: 12,
    doneThisMonth: 34,
    doneThisWeek: 7,
    scheduledThisWeek: 10,
    rejectedTotal: 3,
  },
  recentAppointments: [],
  pendingActions: {
    noResponseRentalTenants: 1,
    pendingOperatorCrossChecks: 2,
    pendingFinancialEntries: 3,
    processingReports: 0,
  },
  quickStats: {
    totalProperties: 100,
    activeInspectors: 10,
    activeServiceGroups: 5,
  },
  inspectorBreakdowns: {
    tomorrowByInspector: [
      { inspectorId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', inspectorName: 'Alice', count: 18, alertLevel: 'red' },
      { inspectorId: 'b1ffcd00-0a1c-4ef9-cc7e-7cc0ce491b22', inspectorName: 'Bob', count: 15, alertLevel: 'yellow' },
      { inspectorId: 'c2ccde11-1b2d-4ef0-dd8f-8dd1df502c33', inspectorName: 'Charlie', count: 3, alertLevel: null },
    ],
    scheduledThisWeekByInspector: [
      { inspectorId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', inspectorName: 'Alice', count: 25, alertLevel: null },
    ],
    confirmedThisWeekByInspector: [
      { inspectorId: 'b1ffcd00-0a1c-4ef9-cc7e-7cc0ce491b22', inspectorName: 'Bob', count: 12, alertLevel: null },
    ],
  },
};

const clAdminPayload = {
  ...amPayload,
  inspectorBreakdowns: null,
};

describe('dashboardStatsResponseSchema — 027 new fields', () => {
  it('parses a fully-populated AM-shaped payload', () => {
    const result = dashboardStatsResponseSchema.safeParse(amPayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.appointmentsByStatus.doneThisWeek).toBe(7);
      expect(result.data.appointmentsByStatus.scheduledThisWeek).toBe(10);
      expect(result.data.appointmentsByStatus.rejectedTotal).toBe(3);
      expect(result.data.inspectorBreakdowns?.tomorrowByInspector).toHaveLength(3);
    }
  });

  it('parses a CL_ADMIN-shaped payload with inspectorBreakdowns: null', () => {
    const result = dashboardStatsResponseSchema.safeParse(clAdminPayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.inspectorBreakdowns).toBeNull();
    }
  });

  it('rejects a payload missing inspectorBreakdowns entirely', () => {
    const { inspectorBreakdowns: _omit, ...withoutBreakdowns } = amPayload;
    const result = dashboardStatsResponseSchema.safeParse(withoutBreakdowns);
    expect(result.success).toBe(false);
  });

  it('rejects an alertLevel outside the enum', () => {
    const invalidPayload = {
      ...amPayload,
      inspectorBreakdowns: {
        ...amPayload.inspectorBreakdowns,
        tomorrowByInspector: [
          { inspectorId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', inspectorName: 'Alice', count: 18, alertLevel: 'orange' },
        ],
      },
    };
    const result = dashboardStatsResponseSchema.safeParse(invalidPayload);
    expect(result.success).toBe(false);
  });
});

describe('inspectorDayCountSchema', () => {
  it('accepts a valid row with alertLevel null', () => {
    const result = inspectorDayCountSchema.safeParse({
      inspectorId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      inspectorName: 'Alice',
      count: 5,
      alertLevel: null,
    });
    expect(result.success).toBe(true);
  });

  it('accepts alertLevel yellow', () => {
    const result = inspectorDayCountSchema.safeParse({
      inspectorId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      inspectorName: 'Alice',
      count: 15,
      alertLevel: 'yellow',
    });
    expect(result.success).toBe(true);
  });

  it('accepts alertLevel red', () => {
    const result = inspectorDayCountSchema.safeParse({
      inspectorId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      inspectorName: 'Alice',
      count: 18,
      alertLevel: 'red',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a negative count', () => {
    const result = inspectorDayCountSchema.safeParse({
      inspectorId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      inspectorName: 'Alice',
      count: -1,
      alertLevel: null,
    });
    expect(result.success).toBe(false);
  });

  it('rejects a non-UUID inspectorId', () => {
    const result = inspectorDayCountSchema.safeParse({
      inspectorId: 'not-a-uuid',
      inspectorName: 'Alice',
      count: 5,
      alertLevel: null,
    });
    expect(result.success).toBe(false);
  });
});

describe('inspectorAppointmentDetailResponseSchema — customFields', () => {
  const validBase = {
    id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    status: 'SCHEDULED',
    scheduledDate: '2027-06-15',
    timeSlotStart: '09:00',
    timeSlotEnd: '11:00',
    serviceTypeId: 'b1ffcd00-0a1c-4ef9-cc7e-7cc0ce491b22',
    serviceTypeName: 'Routine Inspection',
    flowType: 'ROUTINE',
    propertyId: 'c2ddfe22-2b3c-4ef9-cc7e-7cc0ce491b33',
    propertyAddress: '123 Main St',
    suburb: 'Brunswick',
    propertyLatitude: null,
    propertyLongitude: null,
    rentalTenantConfirmationStatus: 'PENDING',
    rentalTenantConfirmation: 'PENDING',
    keyRequired: false,
    meetingLocation: null,
    keyLocation: null,
    rentalTenantName: 'John Tenant',
    rentalTenantPhone: null,
    rentalTenantEmail: null,
    notes: null,
    rentalTenantNote: null,
    observation: null,
    restrictionsSummary: null,
    contact: null,
    restrictions: [],
    execution: null,
    assets: [],
    apps: [],
  };

  it('accepts a valid customFields array', () => {
    const result = inspectorAppointmentDetailResponseSchema.safeParse({
      ...validBase,
      customFields: [
        { label: 'Gate code', value: '1234' },
        { label: 'Parking', value: 'Level 2' },
      ],
    });
    expect(result.success).toBe(true);
  });

  it('accepts an empty customFields array and an omitted field', () => {
    expect(inspectorAppointmentDetailResponseSchema.safeParse({ ...validBase, customFields: [] }).success).toBe(true);
    expect(inspectorAppointmentDetailResponseSchema.safeParse(validBase).success).toBe(true);
  });

  it('rejects malformed customFields entries (wrong types)', () => {
    const result = inspectorAppointmentDetailResponseSchema.safeParse({
      ...validBase,
      customFields: [{ label: 123, value: true }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects a non-array customFields', () => {
    const result = inspectorAppointmentDetailResponseSchema.safeParse({
      ...validBase,
      customFields: { label: 'Gate', value: '1' },
    });
    expect(result.success).toBe(false);
  });

  it('retains propertyCode in the API contract (realty code)', () => {
    const result = inspectorAppointmentDetailResponseSchema.safeParse({
      ...validBase,
      propertyCode: 'ACM-PROP-0007',
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.propertyCode).toBe('ACM-PROP-0007');
  });

  it('still parses when propertyCode is absent', () => {
    const result = inspectorAppointmentDetailResponseSchema.safeParse(validBase);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.propertyCode).toBeUndefined();
  });

  it('carries the rental tenant portal note', () => {
    const result = inspectorAppointmentDetailResponseSchema.safeParse({
      ...validBase,
      rentalTenantNote: 'If possible please come at 11am',
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.rentalTenantNote).toBe('If possible please come at 11am');
  });

  it('requires rentalTenantNote to be present (nullable, not optional)', () => {
    const { rentalTenantNote: _omitted, ...withoutNote } = validBase;
    const result = inspectorAppointmentDetailResponseSchema.safeParse(withoutNote);
    expect(result.success).toBe(false);
  });
});

describe('inspectorAppointmentDetailResponseSchema — jobDetails.tenantContacts enrichment', () => {
  const validBase = {
    id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    status: 'SCHEDULED',
    scheduledDate: '2027-06-15',
    timeSlotStart: '09:00',
    timeSlotEnd: '11:00',
    serviceTypeId: 'b1ffcd00-0a1c-4ef9-cc7e-7cc0ce491b22',
    serviceTypeName: 'Routine Inspection',
    flowType: 'ROUTINE',
    propertyId: 'c2ddfe22-2b3c-4ef9-cc7e-7cc0ce491b33',
    propertyAddress: '123 Main St',
    suburb: 'Brunswick',
    propertyLatitude: null,
    propertyLongitude: null,
    rentalTenantConfirmationStatus: 'PENDING',
    rentalTenantConfirmation: 'PENDING',
    keyRequired: false,
    meetingLocation: null,
    keyLocation: null,
    rentalTenantName: 'John Tenant',
    rentalTenantPhone: null,
    rentalTenantEmail: null,
    notes: null,
    rentalTenantNote: null,
    observation: null,
    restrictionsSummary: null,
    contact: null,
    restrictions: [],
    execution: null,
    assets: [],
    apps: [],
  };

  const jobDetailsBase = {
    agency: { id: 't1', name: 'Agency One' },
    keys: { keyRequired: false, keyLocation: null },
    propertyManager: null,
    payment: { payoutAmount: 80, currency: 'AUD' },
  };

  it('accepts legacy tenantContacts entries without the enrichment fields', () => {
    const result = inspectorAppointmentDetailResponseSchema.safeParse({
      ...validBase,
      jobDetails: {
        ...jobDetailsBase,
        tenantContacts: [
          { name: 'John Tenant', email: null, phone: '0400000000', role: 'RENTAL_TENANT', isPrimary: true },
        ],
      },
    });
    expect(result.success).toBe(true);
  });

  it('accepts enriched entries with type, company and additionalChannels', () => {
    const result = inspectorAppointmentDetailResponseSchema.safeParse({
      ...validBase,
      jobDetails: {
        ...jobDetailsBase,
        tenantContacts: [
          {
            name: 'Jane Rep',
            email: 'jane@x.com',
            phone: null,
            role: 'RENTAL_TENANT_REPRESENTATIVE',
            isPrimary: false,
            type: 'INDIVIDUAL',
            company: 'Acme Realty',
            additionalChannels: [
              { channel: 'PHONE', value: '0411111111', label: 'Work' },
              { channel: 'EMAIL', value: 'alt@x.com' },
            ],
          },
        ],
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects malformed additionalChannels entries', () => {
    const result = inspectorAppointmentDetailResponseSchema.safeParse({
      ...validBase,
      jobDetails: {
        ...jobDetailsBase,
        tenantContacts: [
          {
            name: 'Jane', email: null, phone: null, role: 'OTHER', isPrimary: true,
            additionalChannels: [{ channel: 1, value: false }],
          },
        ],
      },
    });
    expect(result.success).toBe(false);
  });

  it('accepts an optional branchName on jobDetails.agency', () => {
    const result = inspectorAppointmentDetailResponseSchema.safeParse({
      ...validBase,
      jobDetails: {
        ...jobDetailsBase,
        agency: { id: 't1', name: 'Agency One', branchName: 'North Shore' },
        tenantContacts: [],
      },
    });
    expect(result.success).toBe(true);
  });

  it('accepts a null branchName and agency without the field (legacy)', () => {
    const withNull = inspectorAppointmentDetailResponseSchema.safeParse({
      ...validBase,
      jobDetails: {
        ...jobDetailsBase,
        agency: { id: 't1', name: 'Agency One', branchName: null },
        tenantContacts: [],
      },
    });
    const withoutField = inspectorAppointmentDetailResponseSchema.safeParse({
      ...validBase,
      jobDetails: { ...jobDetailsBase, tenantContacts: [] },
    });
    expect(withNull.success).toBe(true);
    expect(withoutField.success).toBe(true);
  });
});

describe('inspectorEarningsSummaryResponseSchema', () => {
  const valid = {
    currency: 'AUD',
    totalApproved: 1500.5,
    nextPayment: 250,
    weekApproved: 120,
    weekPending: 45,
    monthly: [
      { month: '2026-06', total: 500 },
      { month: '2026-07', total: 1000.5 },
    ],
  };

  it('accepts a valid payload', () => {
    expect(inspectorEarningsSummaryResponseSchema.safeParse(valid).success).toBe(true);
  });

  it('requires the weekApproved/weekPending "this week" figures (#26)', () => {
    for (const field of ['weekApproved', 'weekPending'] as const) {
      const { [field]: _omit, ...rest } = valid;
      expect(inspectorEarningsSummaryResponseSchema.safeParse(rest).success).toBe(false);
    }
  });

  it('accepts a null currency with an empty monthly array', () => {
    const result = inspectorEarningsSummaryResponseSchema.safeParse({
      currency: null,
      totalApproved: 0,
      nextPayment: 0,
      weekApproved: 0,
      weekPending: 0,
      monthly: [],
    });
    expect(result.success).toBe(true);
  });

  it('rejects a month key that is not YYYY-MM', () => {
    const result = inspectorEarningsSummaryResponseSchema.safeParse({
      ...valid,
      monthly: [{ month: '2026-7', total: 1 }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects an out-of-range month (00 or 13)', () => {
    for (const month of ['2026-00', '2026-13']) {
      const result = inspectorEarningsSummaryResponseSchema.safeParse({
        ...valid,
        monthly: [{ month, total: 1 }],
      });
      expect(result.success).toBe(false);
    }
  });

  it('rejects a missing totalApproved', () => {
    const { totalApproved: _totalApproved, ...rest } = valid;
    expect(inspectorEarningsSummaryResponseSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a non-numeric monthly total', () => {
    const result = inspectorEarningsSummaryResponseSchema.safeParse({
      ...valid,
      monthly: [{ month: '2026-06', total: '500' }],
    });
    expect(result.success).toBe(false);
  });
});

describe('marketplaceOfferDetailAppointmentSchema — coordinates / street', () => {
  const validBase = {
    id: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee201',
    appointmentCode: 'INS-1001',
    appointmentNumber: 1001,
    suburb: 'Bondi NSW',
    keyRequired: false,
    notes: null,
    payoutAmount: 150,
    tenantName: 'Acme Realty',
    timeSlotStart: '08:00',
    timeSlotEnd: '09:00',
    street: '123 Ocean St',
    coordinates: { lat: -33.8908, lng: 151.2743 },
    propertyType: 'HOUSE',
  };

  it('accepts coordinates as {lat,lng} and retains them', () => {
    const result = marketplaceOfferDetailAppointmentSchema.safeParse(validBase);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.coordinates).toEqual({ lat: -33.8908, lng: 151.2743 });
      expect(result.data.street).toBe('123 Ocean St');
    }
  });

  it('accepts coordinates null (geocoding pending/failed)', () => {
    const result = marketplaceOfferDetailAppointmentSchema.safeParse({
      ...validBase,
      coordinates: null,
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.coordinates).toBeNull();
  });

  it('accepts an empty street (property missing)', () => {
    const result = marketplaceOfferDetailAppointmentSchema.safeParse({
      ...validBase,
      street: '',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a missing coordinates field', () => {
    const { coordinates: _coordinates, ...rest } = validBase;
    expect(marketplaceOfferDetailAppointmentSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a missing street field', () => {
    const { street: _street, ...rest } = validBase;
    expect(marketplaceOfferDetailAppointmentSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a missing propertyType field', () => {
    const { propertyType: _propertyType, ...rest } = validBase;
    expect(marketplaceOfferDetailAppointmentSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects non-numeric coordinates', () => {
    const result = marketplaceOfferDetailAppointmentSchema.safeParse({
      ...validBase,
      coordinates: { lat: '-33.89', lng: 151.27 },
    });
    expect(result.success).toBe(false);
  });

  it('retains propertyType so the PWA can render a per-job type icon', () => {
    const result = marketplaceOfferDetailAppointmentSchema.safeParse({
      ...validBase,
      propertyType: 'APARTMENT',
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.propertyType).toBe('APARTMENT');
  });

  it('accepts propertyType null (property missing or soft-deleted)', () => {
    const result = marketplaceOfferDetailAppointmentSchema.safeParse({
      ...validBase,
      propertyType: null,
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.propertyType).toBeNull();
  });

  it('rejects a propertyType outside the PropertyType enum', () => {
    const result = marketplaceOfferDetailAppointmentSchema.safeParse({
      ...validBase,
      propertyType: 'TOWNHOUSE',
    });
    expect(result.success).toBe(false);
  });
});

describe('marketplaceOfferResponseSchema — properties[]', () => {
  const validBase = {
    groupId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee301',
    groupNumber: 42,
    code: '42',
    tenantName: 'Acme Realty',
    serviceTypeName: 'Ingoing - Apartments up to 3 Beds',
    groupSize: 2,
    scheduledDate: '2026-08-10',
    timeWindow: '09:00-12:00',
    suburbs: ['Bondi NSW', 'Coogee NSW'],
    payoutEstimate: 159.88,
    appointmentCount: 2,
    centroid: { lat: -33.8908, lng: 151.2743 },
    properties: [
      { street: '12 Ocean St', suburb: 'Bondi NSW', propertyType: 'APARTMENT' },
      { street: '3 Beach Rd', suburb: 'Coogee NSW', propertyType: 'HOUSE' },
    ],
  };

  /**
   * The offer card renders a full street address and a property-type icon straight
   * from the LIST payload — no drill-down request. These fields must stay declared
   * here: this schema is the Fastify response schema, and an undeclared field is
   * silently stripped on serialization.
   */
  it('retains the per-appointment street, suburb and propertyType', () => {
    const result = marketplaceOfferResponseSchema.safeParse(validBase);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.properties).toEqual([
        { street: '12 Ocean St', suburb: 'Bondi NSW', propertyType: 'APARTMENT' },
        { street: '3 Beach Rd', suburb: 'Coogee NSW', propertyType: 'HOUSE' },
      ]);
    }
  });

  it('accepts a blank street and null propertyType (soft-deleted property)', () => {
    const result = marketplaceOfferResponseSchema.safeParse({
      ...validBase,
      properties: [{ street: '', suburb: 'Bondi NSW', propertyType: null }],
    });
    expect(result.success).toBe(true);
  });

  it('accepts an empty properties array', () => {
    const result = marketplaceOfferResponseSchema.safeParse({ ...validBase, properties: [] });
    expect(result.success).toBe(true);
  });

  it('rejects a missing properties field', () => {
    const { properties: _properties, ...rest } = validBase;
    expect(marketplaceOfferResponseSchema.safeParse(rest).success).toBe(false);
  });

  it('rejects a propertyType outside the PropertyType enum', () => {
    const result = marketplaceOfferResponseSchema.safeParse({
      ...validBase,
      properties: [{ street: '12 Ocean St', suburb: 'Bondi NSW', propertyType: 'TOWNHOUSE' }],
    });
    expect(result.success).toBe(false);
  });

  it('keeps suburbs alongside properties (map view and blank-street fallback)', () => {
    const result = marketplaceOfferResponseSchema.safeParse(validBase);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.suburbs).toEqual(['Bondi NSW', 'Coogee NSW']);
  });

  // payoutFrom ("from $X each"): optional + nullable so the additive field does not
  // widen the detail schema's required shape for apps/web.
  it('accepts a numeric payoutFrom', () => {
    const result = marketplaceOfferResponseSchema.safeParse({ ...validBase, payoutFrom: 15 });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.payoutFrom).toBe(15);
  });

  it('accepts a null payoutFrom (payouts unknown)', () => {
    const result = marketplaceOfferResponseSchema.safeParse({ ...validBase, payoutFrom: null });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.payoutFrom).toBeNull();
  });

  it('accepts an absent payoutFrom (optional field)', () => {
    const result = marketplaceOfferResponseSchema.safeParse(validBase);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.payoutFrom).toBeUndefined();
  });
});

describe('inspector schedule schemas — propertyCode (realty code)', () => {
  const validItemBase = {
    id: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee401',
    appointmentCode: 'INS-1001',
    status: 'SCHEDULED',
    scheduledDate: '2026-08-10',
    timeSlotStart: '09:00',
    timeSlotEnd: '12:00',
    serviceTypeId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee402',
    propertyId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee403',
    rentalTenantConfirmationStatus: 'PENDING',
    keyRequired: false,
    meetingLocation: null,
    executionStatus: 'NOT_STARTED',
    alerts: { hasOpenIssue: false, keyRequired: false, hasKeyLocation: false, hasRestrictions: false },
  };

  it('retains propertyCode on a schedule item', () => {
    const result = inspectorScheduleItemSchema.safeParse({
      ...validItemBase,
      propertyCode: 'ACM-PROP-0007',
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.propertyCode).toBe('ACM-PROP-0007');
  });

  it('still parses a schedule item without propertyCode (legacy property)', () => {
    const result = inspectorScheduleItemSchema.safeParse(validItemBase);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.propertyCode).toBeUndefined();
  });

  it('retains propertyCode on a month item', () => {
    const result = inspectorScheduleMonthItemSchema.safeParse({
      ...validItemBase,
      propertyAddress: '12 Ocean St',
      suburb: 'Bondi NSW',
      serviceTypeName: 'Routine inspection',
      flowType: 'ROUTINE',
      propertyCode: 'ACM-PROP-0007',
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.propertyCode).toBe('ACM-PROP-0007');
  });
});

describe('inspector schedule schemas — alert badges (D-#2)', () => {
  const validItemBase = {
    id: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee401',
    appointmentCode: 'INS-1001',
    status: 'SCHEDULED',
    scheduledDate: '2026-08-10',
    timeSlotStart: '09:00',
    timeSlotEnd: '12:00',
    serviceTypeId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee402',
    propertyId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee403',
    rentalTenantConfirmationStatus: 'PENDING',
    keyRequired: false,
    meetingLocation: null,
    executionStatus: 'NOT_STARTED',
    alerts: { hasOpenIssue: true, keyRequired: false, hasKeyLocation: true, hasRestrictions: false },
  };

  it('carries the four presence-only alert booleans (mirrors the day-plan stop contract)', () => {
    const result = inspectorScheduleItemSchema.safeParse(validItemBase);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.alerts).toEqual({
        hasOpenIssue: true,
        keyRequired: false,
        hasKeyLocation: true,
        hasRestrictions: false,
      });
    }
  });

  it('requires the alerts object (the card always receives it)', () => {
    const { alerts: _omit, ...withoutAlerts } = validItemBase;
    const result = inspectorScheduleItemSchema.safeParse(withoutAlerts);
    expect(result.success).toBe(false);
  });

  it('inherits alerts on the month item', () => {
    const result = inspectorScheduleMonthItemSchema.safeParse({
      ...validItemBase,
      propertyAddress: '12 Ocean St',
      suburb: 'Bondi NSW',
      serviceTypeName: 'Routine inspection',
      flowType: 'ROUTINE',
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.alerts.hasOpenIssue).toBe(true);
  });
});

// ─── Civil date vs instant: the wire contract ─────────────────────────────

/**
 * A `@db.Date` calendar day and a `DateTime` instant are different kinds and
 * must not share a wire shape. When both went through one permissive helper,
 * `toISOString()` stamped every calendar day with UTC, so consumers received two
 * indistinguishable strings and had to guess which they held — guessing wrong
 * for any instant after ~14:00Z, which renders as the previous Sydney day.
 */
describe('response contract — civil dates vs instants', () => {
  const appointmentBase = {
    id: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee111',
    tenantId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee112',
    branchId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee113',
    propertyId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee114',
    serviceTypeId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee115',
    inspectorId: null,
    status: 'SCHEDULED',
    timeSlotStart: '09:00',
    timeSlotEnd: '12:00',
    rentalTenantConfirmationStatus: 'PENDING',
    priceAmount: 100,
    payoutAmount: 80,
    notes: null,
    createdByUserId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee116',
    updatedAt: '2026-07-01T00:00:00.000Z',
  };

  describe('a civil date crosses the wire as bare YYYY-MM-DD', () => {
    it('strips the UTC-midnight stamp Prisma puts on a @db.Date', () => {
      const parsed = appointmentResponseSchema.parse({
        ...appointmentBase,
        scheduledDate: new Date('2026-07-28T00:00:00.000Z'), // what Prisma hands us
        createdAt: new Date('2026-07-28T04:12:33.123Z'),
      });

      expect(parsed.scheduledDate).toBe('2026-07-28');
      expect(parsed.scheduledDate).not.toContain('T');
    });

    it('normalises an already-stringified datetime down to the calendar day', () => {
      // Some use cases pre-serialise; the contract must still emit a bare day.
      const parsed = appointmentResponseSchema.parse({
        ...appointmentBase,
        scheduledDate: '2026-07-28T00:00:00.000Z',
        createdAt: '2026-07-28T04:12:33.123Z',
      });

      expect(parsed.scheduledDate).toBe('2026-07-28');
    });

    it('passes a bare YYYY-MM-DD through untouched', () => {
      const parsed = appointmentResponseSchema.parse({
        ...appointmentBase,
        scheduledDate: '2026-07-28',
        createdAt: '2026-07-28T04:12:33.123Z',
      });

      expect(parsed.scheduledDate).toBe('2026-07-28');
    });

    it('applies to invoice billing periods too', () => {
      const parsed = invoiceResponseSchema.parse({
        id: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee201',
        inspectorId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee202',
        periodStart: new Date('2026-07-01T00:00:00.000Z'),
        periodEnd: new Date('2026-07-15T00:00:00.000Z'),
        periodType: 'FORTNIGHTLY',
        status: 'DRAFT',
        totalAmount: 100,
        currency: 'AUD',
        issuedAt: null,
        paidAt: null,
        createdAt: new Date('2026-07-16T04:12:33.123Z'),
      });

      expect(parsed.periodStart).toBe('2026-07-01');
      expect(parsed.periodEnd).toBe('2026-07-15');
    });
  });

  describe('an instant keeps its full timestamp', () => {
    it('serialises a DateTime as a complete ISO-8601 string', () => {
      const parsed = appointmentResponseSchema.parse({
        ...appointmentBase,
        scheduledDate: new Date('2026-07-28T00:00:00.000Z'),
        createdAt: new Date('2026-07-28T04:12:33.123Z'),
      });

      // The time component is load-bearing: rendering it requires a timezone.
      expect(parsed.createdAt).toBe('2026-07-28T04:12:33.123Z');
    });

    it('preserves an instant that falls on a different day in Sydney', () => {
      // 2026-07-28T20:00Z is 2026-07-29 06:00 in Sydney. Truncating it here
      // would destroy the information needed to render the correct day.
      const parsed = appointmentResponseSchema.parse({
        ...appointmentBase,
        scheduledDate: new Date('2026-07-28T00:00:00.000Z'),
        createdAt: new Date('2026-07-28T20:00:00.000Z'),
      });

      expect(parsed.createdAt).toBe('2026-07-28T20:00:00.000Z');
    });
  });

  describe('nullable and optional civil dates', () => {
    // The riskiest composition: Zod's Nullable/Optional wrappers must
    // short-circuit BEFORE preprocess runs, or a null date-of-birth would reach
    // the coercion and throw.
    const inspectorBase = {
      id: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee301',
      name: 'Ivy Inspector',
      email: 'ivy@example.com',
      phone: null,
      status: 'ACTIVE',
      paymentSettingsJson: {},
      createdAt: '2026-07-01T00:00:00.000Z',
      updatedAt: '2026-07-01T00:00:00.000Z',
    };

    it('accepts null', () => {
      const parsed = inspectorResponseSchema.parse({ ...inspectorBase, dateOfBirth: null });
      expect(parsed.dateOfBirth).toBeNull();
    });

    it('accepts the field being absent', () => {
      const parsed = inspectorResponseSchema.parse(inspectorBase);
      expect(parsed.dateOfBirth).toBeUndefined();
    });

    it('still strips the UTC stamp when a value IS present', () => {
      const parsed = inspectorResponseSchema.parse({
        ...inspectorBase,
        dateOfBirth: new Date('1986-03-18T00:00:00.000Z'),
      });
      expect(parsed.dateOfBirth).toBe('1986-03-18');
    });
  });

  it('emits distinguishable shapes for the two kinds', () => {
    const parsed = appointmentResponseSchema.parse({
      ...appointmentBase,
      scheduledDate: new Date('2026-07-28T00:00:00.000Z'),
      createdAt: new Date('2026-07-28T00:00:00.000Z'),
    });

    // Identical input Date, deliberately different output shapes: a consumer can
    // now tell which kind it holds instead of inferring it.
    expect(parsed.scheduledDate).toBe('2026-07-28');
    expect(parsed.createdAt).toBe('2026-07-28T00:00:00.000Z');
    expect(parsed.scheduledDate).not.toBe(parsed.createdAt);
  });
});

describe('startInspectionResponseSchema', () => {
  const validPayload = {
    executionId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee111',
    appointmentId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee112',
    startedAt: '2026-03-16T10:00:00.000Z',
    startLatitude: -33.8688,
    startLongitude: 151.2093,
    geolocationDistanceMeters: 120,
    status: 'IN_PROGRESS' as const,
  };

  it('accepts a valid start inspection response payload', () => {
    const result = startInspectionResponseSchema.safeParse(validPayload);
    expect(result.success).toBe(true);
  });

  it('accepts geolocationDistanceMeters when null', () => {
    const result = startInspectionResponseSchema.safeParse({
      ...validPayload,
      geolocationDistanceMeters: null,
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.geolocationDistanceMeters).toBeNull();
  });

  it('rejects an invalid executionId or appointmentId UUID', () => {
    expect(startInspectionResponseSchema.safeParse({ ...validPayload, executionId: 'invalid-id' }).success).toBe(false);
    expect(startInspectionResponseSchema.safeParse({ ...validPayload, appointmentId: 'not-a-uuid' }).success).toBe(false);
  });

  it('rejects an invalid status', () => {
    expect(startInspectionResponseSchema.safeParse({ ...validPayload, status: 'DONE' }).success).toBe(false);
  });

  // F03 — the new fields are optional so a response cached under idempotency
  // before the deploy still validates on serialize.
  it('accepts the new F03 start fields (geofence, flags, accuracy)', () => {
    const result = startInspectionResponseSchema.safeParse({
      ...validPayload,
      startAccuracyMeters: 12.4,
      outOfRadius: true,
      outOfWindow: false,
      geofence: { mode: 'BLOCK', effectiveMode: 'FLAG', radiusMeters: 300, fallbackReason: 'POOR_ACCURACY' },
    });
    expect(result.success).toBe(true);
  });

  it('still accepts the pre-F03 start shape (no new fields)', () => {
    expect(startInspectionResponseSchema.safeParse(validPayload).success).toBe(true);
  });
});

describe('finishInspectionResponseSchema — F03 fields', () => {
  const validPayload = {
    executionId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee111',
    appointmentId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee112',
    startedAt: '2026-03-16T10:00:00.000Z',
    finishedAt: '2026-03-16T11:00:00.000Z',
    appointmentStatus: 'DONE' as const,
  };

  it('accepts the pre-F03 shape (no distance/flag)', () => {
    expect(finishInspectionResponseSchema.safeParse(validPayload).success).toBe(true);
  });

  it('accepts the new F03 finish fields', () => {
    expect(
      finishInspectionResponseSchema.safeParse({
        ...validPayload,
        finishAccuracyMeters: 8,
        finishGeolocationDistanceMeters: 80,
        finishOutOfRadius: false,
      }).success,
    ).toBe(true);
  });
});

describe('appointmentResponseSchema — inspectorIssue (F03)', () => {
  const validBase = {
    id: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee111',
    tenantId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee112',
    branchId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee113',
    propertyId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee114',
    serviceTypeId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee115',
    inspectorId: null,
    status: 'REJECTED',
    scheduledDate: '2026-07-10',
    timeSlotStart: '09:00',
    timeSlotEnd: '12:00',
    rentalTenantConfirmationStatus: 'PENDING',
    priceAmount: 100,
    payoutAmount: 80,
    notes: null,
    createdByUserId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee116',
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z',
  };

  it('accepts without inspectorIssue (ungrouped / no field event)', () => {
    expect(appointmentResponseSchema.safeParse(validBase).success).toBe(true);
  });

  it('accepts a null inspectorIssue', () => {
    expect(appointmentResponseSchema.safeParse({ ...validBase, inspectorIssue: null }).success).toBe(true);
  });

  it('accepts a populated inspectorIssue with inspectorId', () => {
    const result = appointmentResponseSchema.safeParse({
      ...validBase,
      inspectorIssue: {
        reason: 'KEY_FAILED',
        note: 'Lockbox code wrong',
        inspectorId: '4f6b0f66-3f43-4b0a-9c67-3a2b1f2ee117',
        inspectorName: 'Jane Doe',
        occurredAt: '2026-07-10T09:41:12.000Z',
      },
    });
    expect(result.success).toBe(true);
  });
});

describe('inspectorAppointmentDetailResponseSchema — lastFieldIssue (F03)', () => {
  const validBase = {
    id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
    status: 'SCHEDULED',
    scheduledDate: '2027-06-15',
    timeSlotStart: '09:00',
    timeSlotEnd: '11:00',
    serviceTypeId: 'b1ffcd00-0a1c-4ef9-cc7e-7cc0ce491b22',
    serviceTypeName: 'Routine Inspection',
    flowType: 'ROUTINE',
    propertyId: 'c2ddfe22-2b3c-4ef9-cc7e-7cc0ce491b33',
    propertyAddress: '123 Main St',
    suburb: 'Brunswick',
    propertyLatitude: null,
    propertyLongitude: null,
    rentalTenantConfirmationStatus: 'PENDING',
    rentalTenantConfirmation: 'PENDING',
    keyRequired: false,
    meetingLocation: null,
    keyLocation: null,
    rentalTenantName: 'John Tenant',
    rentalTenantPhone: null,
    rentalTenantEmail: null,
    notes: null,
    rentalTenantNote: null,
    observation: null,
    restrictionsSummary: null,
    contact: null,
    restrictions: [],
    execution: null,
    assets: [],
    apps: [],
  };

  it('accepts without lastFieldIssue', () => {
    expect(inspectorAppointmentDetailResponseSchema.safeParse(validBase).success).toBe(true);
  });

  it('accepts a null lastFieldIssue', () => {
    expect(
      inspectorAppointmentDetailResponseSchema.safeParse({ ...validBase, lastFieldIssue: null }).success,
    ).toBe(true);
  });

  it('accepts a populated lastFieldIssue', () => {
    expect(
      inspectorAppointmentDetailResponseSchema.safeParse({
        ...validBase,
        lastFieldIssue: { reason: 'KEY_FAILED', note: 'Lockbox code wrong', occurredAt: '2027-06-15T09:41:12.000Z' },
      }).success,
    ).toBe(true);
  });
});
