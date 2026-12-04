/**
 * Pure E2E response fixtures — NO `@playwright/test` import (imported by the Vitest
 * validator `src/__tests__/e2e-fixtures.test.ts` and by the specs/helpers alike).
 *
 * Every fixture mirrors the canonical `@properfy/shared` response schema for its
 * route and is strict-parse-validated by that Vitest test, so a mock can never
 * drift from the contract. Ids are valid v4 uuids, civil dates are `YYYY-MM-DD`,
 * instants are ISO strings. See `specs/036-x03-pwa-e2e-recovery/data-model.md`.
 */

/** Deterministic, valid v4 uuid (version nibble 4, variant 8) for fixtures. */
export function fixtureUuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

// A fixed civil date used by the constant month fixtures (the specs that depend on
// "today" rebuild the envelope with the Sydney-computed date — see schedule.spec.ts).
const SAMPLE_DATE = '2026-03-20';

/** `GET /v1/me` — PLAIN (no `data` envelope). meResponseSchema. */
export const INSPECTOR_ME = {
  id: fixtureUuid(1),
  name: 'E2E Inspector',
  email: 'inspector@e2e.test',
  role: 'INSP',
  tenantId: null,
  branchId: null,
  totpEnabled: false,
  phone: null,
  status: 'ACTIVE',
  lastLoginAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  inspectorId: fixtureUuid(2),
  timezone: 'Australia/Sydney',
  personalTimezone: null,
} as const;

/** One `inspectorScheduleMonthItemSchema` item. The schedule spec overrides `scheduledDate`. */
export const SCHEDULE_APPOINTMENT = {
  id: fixtureUuid(30),
  appointmentCode: 'INS-0042',
  // propertyCode is present in the payload to prove the schedule card hides it.
  propertyCode: 'ACM-PROP-0007',
  status: 'SCHEDULED',
  scheduledDate: SAMPLE_DATE,
  timeSlotStart: '09:00',
  timeSlotEnd: '11:00',
  serviceTypeId: fixtureUuid(31),
  propertyId: fixtureUuid(32),
  rentalTenantConfirmationStatus: 'CONFIRMED',
  keyRequired: false,
  meetingLocation: null,
  executionStatus: 'NOT_STARTED',
  // #2 presence-only alert flags carried by the schedule contract.
  alerts: { hasOpenIssue: false, keyRequired: false, hasKeyLocation: false, hasRestrictions: false },
  agencyName: 'Acme Realty',
  propertyAddress: '123 Collins St',
  suburb: 'Melbourne',
  serviceTypeName: 'Routine Inspection',
  flowType: 'ROUTINE',
} as const;

type ScheduleItem = typeof SCHEDULE_APPOINTMENT;

/** Build an `inspectorScheduleMonthResponseSchema` payload anchored on one civil date. */
export function makeScheduleMonth(today: string, appointments: ScheduleItem[] = []) {
  // Derive the day cells from each appointment's own scheduledDate (not a single
  // `today` bucket) so a future-dated appointment yields a future day — the Jobs
  // strip lists future days only (#17).
  const counts = new Map<string, number>();
  for (const a of appointments) counts.set(a.scheduledDate, (counts.get(a.scheduledDate) ?? 0) + 1);
  const days = [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count, hasUrgent: false }));
  return {
    today,
    from: today,
    to: today,
    days,
    appointments,
    overdueAppointments: [],
    // #8 Onda D — count of the inspector's own jobs awaiting external report sync.
    reportSyncPendingCount: 0,
  };
}

/** `GET /v1/inspector/schedule/month` — inside `{ data }`. inspectorScheduleMonthResponseSchema. */
export const SCHEDULE_MONTH_EMPTY = makeScheduleMonth(SAMPLE_DATE);
export const SCHEDULE_MONTH_ONE = makeScheduleMonth(SAMPLE_DATE, [SCHEDULE_APPOINTMENT]);

const AVAILABILITY_OFF = { am: false, pm: false } as const;
/**
 * `GET /v1/inspectors/me/availability-template` — inside `{ data }`.
 * inspectorAvailabilityResponseSchema. Neutral default: every day OFF in both the
 * weekly template and the overrides, so a boot that reads it (the Profile
 * availability grid) shows an empty template and no spec changes behaviour.
 */
export const AVAILABILITY_TEMPLATE_EMPTY = {
  template: {
    mon: AVAILABILITY_OFF,
    tue: AVAILABILITY_OFF,
    wed: AVAILABILITY_OFF,
    thu: AVAILABILITY_OFF,
    fri: AVAILABILITY_OFF,
    sat: AVAILABILITY_OFF,
    sun: AVAILABILITY_OFF,
  },
  overrides: {
    mon: AVAILABILITY_OFF,
    tue: AVAILABILITY_OFF,
    wed: AVAILABILITY_OFF,
    thu: AVAILABILITY_OFF,
    fri: AVAILABILITY_OFF,
    sat: AVAILABILITY_OFF,
    sun: AVAILABILITY_OFF,
  },
} as const;

/**
 * `GET /v1/auth/sessions` payload — inside `{ data }`, a `Session[]`. The shared
 * package exports no sessions Zod schema (the shape lives in the generated
 * api-types path), so it is mirrored and strict-parse-pinned in
 * `src/__tests__/e2e-fixtures.test.ts`. Neutral default = no active sessions, so
 * the Profile account sessions list shows empty and no spec changes behaviour.
 */
export const AUTH_SESSIONS_EMPTY: ReadonlyArray<{
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  lastActiveAt: string;
  createdAt: string;
  isCurrent: boolean;
}> = [];

/** Item of `GET /v1/marketplace/offers` (`{ data, pagination }`). marketplaceOfferResponseSchema. */
export const OFFER = {
  groupId: fixtureUuid(50),
  groupNumber: 1057,
  code: '1057',
  tenantName: 'Acme Realty',
  serviceTypeName: 'Routine Inspection',
  groupSize: 3,
  scheduledDate: SAMPLE_DATE,
  timeWindow: '09:00-11:00',
  suburbs: ['Brunswick', 'Fitzroy'],
  payoutEstimate: 240,
  // Minimum per-inspection payout (backend always sends it); drives the card's
  // "From $X each" headline. Matches the lowest OFFER_DETAIL.appointments payout.
  payoutFrom: 80,
  appointmentCount: 3,
  centroid: null,
  properties: [
    { street: '12 Ocean St', suburb: 'Brunswick VIC', propertyType: 'APARTMENT' },
    { street: '3 Beach Rd', suburb: 'Fitzroy VIC', propertyType: 'HOUSE' },
    { street: '7 Hill St', suburb: 'Fitzroy VIC', propertyType: 'HOUSE' },
  ],
} as const;

/** `GET /v1/marketplace/offers/:groupId` (`{ data }`). marketplaceOfferDetailResponseSchema. */
export const OFFER_DETAIL = {
  ...OFFER,
  addresses: ['12 Ocean St, Brunswick VIC', '3 Beach Rd, Fitzroy VIC'],
  keyRequired: false,
  notes: null,
  appointments: [
    {
      id: fixtureUuid(51),
      appointmentCode: 'INS-1001',
      appointmentNumber: 1001,
      suburb: 'Brunswick VIC',
      keyRequired: false,
      notes: null,
      payoutAmount: 80,
      tenantName: 'Acme Realty',
      timeSlotStart: '09:00',
      timeSlotEnd: '10:00',
      street: '12 Ocean St',
      coordinates: null,
      propertyType: 'APARTMENT',
    },
    {
      id: fixtureUuid(52),
      appointmentCode: 'INS-1002',
      appointmentNumber: 1002,
      suburb: 'Fitzroy VIC',
      keyRequired: false,
      notes: null,
      payoutAmount: 160,
      tenantName: 'Acme Realty',
      timeSlotStart: '10:30',
      timeSlotEnd: '11:30',
      street: '3 Beach Rd',
      coordinates: null,
      propertyType: 'HOUSE',
    },
  ],
} as const;

/** Appointment id used by the execution-finish flow (must be a uuid — schema `id` is uuid). */
export const APPOINTMENT_ID = fixtureUuid(10);

/** `GET /v1/inspector/appointments/:id` (`{ data }`). inspectorAppointmentDetailResponseSchema. */
export const APPOINTMENT_DETAIL = {
  id: APPOINTMENT_ID,
  status: 'SCHEDULED',
  scheduledDate: SAMPLE_DATE,
  timeSlotStart: '09:00',
  timeSlotEnd: '11:00',
  serviceTypeId: fixtureUuid(11),
  serviceTypeName: 'Routine Inspection',
  flowType: 'ROUTINE',
  propertyId: fixtureUuid(12),
  propertyAddress: '123 E2E St, Sydney',
  suburb: 'Sydney',
  propertyLatitude: -33.8688,
  propertyLongitude: 151.2093,
  rentalTenantConfirmationStatus: 'CONFIRMED',
  rentalTenantConfirmation: 'CONFIRMED',
  keyRequired: false,
  meetingLocation: null,
  keyLocation: null,
  rentalTenantName: 'Jane Tenant',
  rentalTenantPhone: null,
  rentalTenantEmail: null,
  notes: null,
  rentalTenantNote: null,
  observation: null,
  restrictionsSummary: null,
  contact: null,
  restrictions: [],
  execution: null,
  apps: [],
  jobDetails: {
    agency: { id: fixtureUuid(13), name: 'E2E Agency' },
    tenantContacts: [],
    keys: { keyRequired: false, keyLocation: null },
    propertyManager: null,
    payment: { payoutAmount: 100, currency: 'AUD' },
  },
} as const;

/** `POST …/finish` (`{ data }`). finishInspectionResponseSchema. */
export const FINISH_RESULT = {
  executionId: fixtureUuid(20),
  appointmentId: APPOINTMENT_ID,
  startedAt: '2026-07-20T09:05:00.000Z',
  finishedAt: '2026-07-20T09:30:00.000Z',
  appointmentStatus: 'DONE',
} as const;

// ---- Property files & issues (F10-3) ----
// All inner bodies; the stubs wrap list/create responses in `{ data }`.

export const PROPERTY_ID = fixtureUuid(12); // matches APPOINTMENT_DETAIL.propertyId
export const PROPERTY_FILE_ID = fixtureUuid(40);
export const PROPERTY_ISSUE_ID = fixtureUuid(41);
export const CANT_DO_EVENT_ID = fixtureUuid(42);
/** A non-/v1 same-origin URL for the signed PUT (stubbed explicitly in the spec). */
export const PROPERTY_ISSUE_UPLOAD_URL = 'http://localhost:3000/e2e-signed-upload/photo-1';

/** `GET /v1/property-files` inner body (listPropertyFilesResponseSchema). */
export const PROPERTY_FILES_EMPTY = {
  files: [],
  counts: { total: 0, issues: 0, documents: 0, reports: 0, other: 0 },
} as const;

/** A READY issue photo (propertyFileResponseSchema). */
export const PROPERTY_ISSUE_PHOTO = {
  id: PROPERTY_FILE_ID,
  propertyId: PROPERTY_ID,
  appointmentId: APPOINTMENT_ID,
  issueId: PROPERTY_ISSUE_ID,
  type: 'ISSUE',
  versionGroupId: fixtureUuid(43),
  version: 1,
  fileName: 'photo.jpg',
  mime: 'image/jpeg',
  sizeBytes: 1024,
  status: 'READY',
  uploadedByUserId: null,
  createdAt: '2026-07-20T09:10:00.000Z',
} as const;

/** The PENDING file returned by `POST /v1/property-files/confirm` before the issue links it. */
export const PROPERTY_FILE_CONFIRM_PENDING = {
  ...PROPERTY_ISSUE_PHOTO,
  issueId: null,
  status: 'PENDING',
} as const;

/** `POST /v1/property-files/presign` inner body (presignPropertyFileUploadResponseSchema). */
export const PRESIGN_RESULT = {
  fileId: PROPERTY_FILE_ID,
  uploadUrl: PROPERTY_ISSUE_UPLOAD_URL,
  storageKey: `files/${fixtureUuid(13)}/${PROPERTY_ID}/${PROPERTY_FILE_ID}.jpg`,
  expiresAt: '2026-07-20T09:20:00.000Z',
} as const;

/** An INSPECTOR issue with one photo (propertyIssueResponseSchema). */
export const PROPERTY_ISSUE_WITH_PHOTO = {
  id: PROPERTY_ISSUE_ID,
  propertyId: PROPERTY_ID,
  appointmentId: APPOINTMENT_ID,
  reason: 'Broken window',
  source: 'INSPECTOR',
  createdByUserId: null,
  cantDoEventId: null,
  seenAt: null,
  seenByUserId: null,
  createdAt: '2026-07-20T09:11:00.000Z',
  photos: [PROPERTY_ISSUE_PHOTO],
} as const;

/** `GET /v1/property-issues` inner bodies (listPropertyIssuesResponseSchema). */
export const PROPERTY_ISSUES_EMPTY = { issues: [] } as const;
export const PROPERTY_ISSUES_WITH_ONE = { issues: [PROPERTY_ISSUE_WITH_PHOTO] } as const;

/** `POST …/cant-do` inner body (cantDoResponseSchema). */
export const CANT_DO_RESULT = {
  eventId: CANT_DO_EVENT_ID,
  appointmentId: APPOINTMENT_ID,
  appointmentStatus: 'REJECTED',
  occurredAt: '2026-07-20T09:12:00.000Z',
  executionAbandoned: false,
} as const;

/**
 * `GET /v1/inspectors/me` inner body (the stub wraps it in `{ data }`).
 * inspectorResponseSchema. `onboardingCompletedAt: null` = tour not yet done.
 */
export function makeInspectorProfile(onboardingCompletedAt: string | null) {
  return {
    id: INSPECTOR_ME.inspectorId,
    name: INSPECTOR_ME.name,
    email: INSPECTOR_ME.email,
    phone: null,
    status: 'ACTIVE',
    paymentSettingsJson: null,
    serviceTypesJson: null,
    onboardingCompletedAt,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as const;
}

/** First-access: the tour must auto-open. */
export const INSPECTOR_PROFILE_TOUR_PENDING = makeInspectorProfile(null);
/** Already onboarded: the tour must not auto-open. */
export const INSPECTOR_PROFILE_TOUR_DONE = makeInspectorProfile('2026-10-30T00:00:00.000Z');

/**
 * `GET /v1/inspector/day-plans/:date` inner body (the stub wraps it in `{ data }`).
 * dayPlanResponseSchema. A published plan with one SCHEDULED stop so the Today
 * screen renders the Next-inspection card, its action bar and the route link
 * (the tour's phone-layout anchors).
 */
const TOUR_STOP_ID = '11111111-1111-4111-8111-111111111111';
export const DAY_PLAN_TODAY = {
  id: '44444444-4444-4444-8444-444444444444',
  inspectorId: INSPECTOR_ME.inspectorId,
  inspectorName: INSPECTOR_ME.name,
  date: '2026-11-05',
  timezone: 'Australia/Sydney',
  status: 'PUBLISHED',
  version: 1,
  publishedAt: '2026-11-04T08:30:00.000Z',
  computedAt: '2026-11-04T08:30:00.000Z',
  lastTrigger: 'SCHEDULED_PUBLISH',
  approximate: false,
  approximateReason: null,
  routingProvider: 'MAPBOX',
  matrixProfile: 'driving-traffic',
  optimizerMethod: 'EXACT',
  origin: { source: 'BASE', label: 'Surry Hills NSW', lat: -33.88, lng: 151.21 },
  originWarning: null,
  originOverride: null,
  departureAt: '2026-11-04T20:50:00.000Z',
  finishEta: '2026-11-04T21:45:00.000Z',
  totals: { driveS: 600, waitS: 0, serviceS: 2700, lateS: 0, distanceM: 4700 },
  feasible: true,
  violations: [],
  manualOrder: false,
  suggestedOrder: [TOUR_STOP_ID],
  stops: [
    {
      appointmentId: TOUR_STOP_ID,
      sequence: 1,
      appointmentCode: 'INS-0042',
      agencyName: 'Ray White Surry Hills',
      appointmentStatus: 'SCHEDULED',
      executionStatus: 'NOT_STARTED',
      eta: '2026-11-04T21:00:00.000Z',
      serviceStartAt: '2026-11-04T21:00:00.000Z',
      serviceEndAt: '2026-11-04T21:45:00.000Z',
      travelS: 600,
      distanceM: 4700,
      waitS: 0,
      lateS: 0,
      windowStart: '08:00',
      windowEnd: '17:00',
      windowStartAt: '2026-11-04T21:00:00.000Z',
      windowEndAt: '2026-11-05T06:00:00.000Z',
      timezone: 'Australia/Sydney',
      durationMinutes: 45,
      manual: false,
      executed: false,
      approximate: false,
      missingCoordinates: false,
      lat: -33.8836,
      lng: 151.2108,
      propertyAddress: '12 King St, Surry Hills NSW 2010',
      suburb: 'Surry Hills',
      serviceTypeName: 'Routine',
      keyRequired: false,
      meetingLocation: null,
      alerts: { hasOpenIssue: false, keyRequired: false, hasKeyLocation: false, hasRestrictions: false },
      rentalTenantConfirmationStatus: 'CONFIRMED',
      rentalTenantNote: null,
      primaryContact: { name: 'Sam Lee', phone: '+61412345678', role: 'RENTAL_TENANT' },
    },
  ],
  geometry: null,
} as const;

/** `POST /v1/auth/login` → 401 error envelope (`{ error: { code, message, details? } }`). */
export const LOGIN_401 = {
  error: {
    code: 'AUTH_INVALID_CREDENTIALS',
    message: 'Invalid email or password.',
  },
} as const;
