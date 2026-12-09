import { z } from 'zod';
import { HHMM_REGEX } from './appointment';
import { propertyRulesSchema, PROPERTY_TYPE_VALUES } from './property';
import { bonusRuleSchema } from './pricing-rule';
import { appointmentAppSchema } from './app-credential';
import { availableSlotSchema, storedAvailableSlotSchema } from './available-slot';
// One-way edge: rental-tenant-portal.ts does not import this file (verified — a
// cycle here typechecks fine and only explodes at runtime).
import { portalSurveySchema } from './rental-tenant-portal';
import { inspectorIssueSchema, inspectorLastFieldIssueSchema } from './field-events';
// One-way edge: report-sync.ts defines its own instant helper and does NOT import
// this file, so importing the marker here forms no cycle (#8).
import { reportSyncPendingMarkerSchema } from './report-sync';
// One-way edge: property-files.ts defines its own wire helpers and does NOT
// import this file, so importing fileCountsSchema here forms no cycle (F10).
import { fileCountsSchema } from './property-files';
import { AppointmentStatus, ServiceTypeFlowType, GeofenceMode } from '../enums';

// Geofence fallback reasons surfaced to the PWA (F03). Shared by the start
// response and the inspector appointment detail.
const geofenceFallbackReasonSchema = z
  .enum(['NO_PROPERTY_COORDINATES', 'NO_ACCURACY', 'POOR_ACCURACY'])
  .nullable();

/**
 * Two kinds of temporal value cross the wire, and they are NOT interchangeable.
 *
 * A single permissive `dateStr()` used to serve both, which meant a `@db.Date`
 * calendar day was stamped with UTC by `toISOString()` and arrived
 * byte-indistinguishable from a real timestamp. Consumers then had to guess
 * which kind they held, and guessed wrong for any instant falling after ~14:00Z
 * (the previous Sydney day). Keep these two separate.
 */

const CIVIL_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}/;

/**
 * A **calendar day** (`@db.Date`: `scheduled_date`, `period_start`,
 * `date_of_birth`, …). Timezone-free — the 28th is the 28th in every agency's
 * timezone — so it always crosses the wire as bare `YYYY-MM-DD`, never as a
 * timestamp.
 *
 * Prisma anchors `@db.Date` at UTC midnight, so reading UTC components recovers
 * the stored day exactly. (The same `toISOString().slice(0, 10)` applied to a
 * genuine instant WOULD be a bug — which is precisely why the two are split.)
 *
 * Modelled as `preprocess -> string` rather than a `union([string, date])` so
 * the generated OpenAPI advertises a plain `string`. A union reflects its INPUT
 * members, which would republish the very `anyOf: [string, date-time]` ambiguity
 * this split exists to remove — the contract consumers read must state one shape.
 */
export const civilDateStr = () =>
  z.preprocess(
    (value) => {
      if (value instanceof Date) return value.toISOString().slice(0, 10);
      if (typeof value === 'string' && CIVIL_DATE_PREFIX.test(value)) return value.slice(0, 10);
      return value;
    },
    z.string(),
  );

/**
 * A **point in time** (`DateTime`: `created_at`, `effective_at`, …). Meaningless
 * without a timezone, so it always crosses the wire as a full ISO-8601 timestamp
 * with offset, and is rendered via `formatInstantDate` / `formatInstantDateTime`.
 */
export const instantStr = () => z.union([z.string(), z.date().transform(d => d.toISOString())]);

export const civilDateStrNullable = () => civilDateStr().nullable();
export const instantStrNullable = () => instantStr().nullable();

// ─── Common ────────────────────────────────────────────────────────────────

export const paginationMetaSchema = z.object({
  page: z.number(),
  pageSize: z.number(),
  total: z.number(),
  totalPages: z.number(),
});

export function paginatedResponseSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    data: z.array(itemSchema),
    pagination: paginationMetaSchema,
  });
}

export function successResponseSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    data: dataSchema,
  });
}

export const messageResponseSchema = z.object({
  message: z.string(),
});

// ─── Auth ──────────────────────────────────────────────────────────────────

export const loginResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  totpSetupRequired: z.boolean().optional(),
  user: z.object({
    id: z.string().uuid(),
    name: z.string(),
    email: z.string(),
    role: z.string(),
    tenantId: z.string().uuid().nullable(),
  }),
});

export const refreshResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
});

export const meResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  role: z.string(),
  tenantId: z.string().uuid().nullable(),
  branchId: z.string().uuid().nullable(),
  totpEnabled: z.boolean(),
  phone: z.string().nullable(),
  status: z.string(),
  lastLoginAt: instantStrNullable(),
  createdAt: instantStr(),
  inspectorId: z.string().uuid().nullable().optional(),
  inspectorPhotoUrl: z.string().nullable().optional(),
  // Effective timezone for this user: agency timezone for CL_* roles, personal
  // (users.timezone) or platform default for AM/OP/INSP.
  timezone: z.string(),
  // Raw users.timezone. Null when unset or for CL_* roles (which always inherit).
  personalTimezone: z.string().nullable(),
  // 031 — CL_USER granular permission flags (tenant-cohort), so the web can
  // mirror server-side gating (e.g. `view_financials`) for nav visibility.
  clUserPermissions: z.array(z.string()).optional(),
});

// ─── Tenant ────────────────────────────────────────────────────────────────

export const tenantResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  legalName: z.string(),
  status: z.string(),
  timezone: z.string(),
  currency: z.string(),
  // Dedicated column (nullable for legacy rows pending backfill). Always present
  // in the response (every tenant read maps it), so nullable — not optional.
  appointmentCodePrefix: z.string().nullable(),
  settingsJson: z.unknown(),
  branchCount: z.number().optional(),
  createdAt: instantStr(),
  updatedAt: instantStr(),
});

export const branchResponseSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  name: z.string(),
  addressJson: z.unknown().nullable(),
  contactEmail: z.string().nullable(),
  status: z.string(),
  createdAt: instantStr(),
  updatedAt: instantStr(),
});

// ─── User ──────────────────────────────────────────────────────────────────

export const userResponseSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid().nullable(),
  branchId: z.string().uuid().nullable(),
  // Joined from the user's branch relation for display (list/detail); absent
  // for internal users and when no branch is assigned.
  branchName: z.string().nullable().optional(),
  role: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  status: z.string(),
  // Personal timezone (users.timezone). Null = platform default; always null
  // for CL_* roles, which inherit the agency timezone.
  timezone: z.string().nullable().optional(),
  totpEnabled: z.boolean().optional(),
  lastLoginAt: instantStrNullable().optional(),
  createdAt: instantStr(),
  updatedAt: instantStr().optional(),
});

// ─── Property ──────────────────────────────────────────────────────────────

export const propertyResponseSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  branchId: z.string().uuid().nullable(),
  branchName: z.string().nullable().optional(),
  tenantName: z.string().nullable().optional(),
  propertyCode: z.string(),
  type: z.string(),
  apartmentNumber: z.string().nullable().optional(),
  street: z.string(),
  addressLine2: z.string().nullable(),
  suburb: z.string(),
  postcode: z.string(),
  state: z.string(),
  country: z.string(),
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  geocodingStatus: z.string(),
  privateAreaM2: z.number().nullable().optional(),
  totalAreaM2: z.number().nullable().optional(),
  furnished: z.boolean().nullable().optional(),
  linenProvided: z.boolean().nullable().optional(),
  rentAmount: z.number().nullable().optional(),
  notes: z.string().nullable(),
  rulesJson: propertyRulesSchema.optional(),
  createdAt: instantStr(),
  updatedAt: instantStr(),
  // F10: list rows carry `hasUnseenIssues` (any unseen, non-deleted issue of the
  // property — with or without an appointment, D26), populated only for
  // AM/OP/CL_ADMIN (false/absent for CL_USER). The detail endpoint carries
  // `fileCounts` (non-deleted READY files per type, C.9). Both optional: the list
  // and detail use cases populate only their own field; Fastify strips the other.
  hasUnseenIssues: z.boolean().optional(),
  fileCounts: fileCountsSchema.optional(),
});

// ─── Service Type ──────────────────────────────────────────────────────────

export const serviceTypeResponseSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  flowType: z.string(),
  requiresRentalTenantConfirmation: z.boolean(),
  status: z.string(),
  defaultDurationMinutes: z.number().int(),
  createdAt: instantStr(),
  updatedAt: instantStr(),
});

// ─── Pricing Rule ──────────────────────────────────────────────────────────

export const pricingRuleResponseSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  currency: z.string().length(3),
  serviceTypeId: z.string().uuid(),
  branchId: z.string().uuid().nullable(),
  priceAmount: z.number(),
  payoutType: z.string(),
  payoutValue: z.number(),
  bonusRuleJson: bonusRuleSchema.nullable(),
  status: z.string(),
  createdAt: instantStr(),
  updatedAt: instantStr(),
});

/**
 * List rows carry the server-resolved display names so the client never has to
 * stitch tenant/service-type lookups (which capped at pageSize 100 and rendered
 * raw UUIDs beyond that) or fall back to a raw id (#389). Required — the list
 * use case always populates them. Built by spreading `.shape` (a fresh object,
 * so the base schema and its create/update siblings are untouched).
 */
export const pricingRuleListItemSchema = z.object({
  ...pricingRuleResponseSchema.shape,
  tenantName: z.string(),
  serviceTypeName: z.string(),
});

// ─── Inspector ─────────────────────────────────────────────────────────────

export const inspectorResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  status: z.string(),
  paymentSettingsJson: z.unknown(),
  regionIds: z.array(z.string()).optional(),
  serviceTypesJson: z.unknown(),
  // Profile + denylist fields (Feedback Round item 1, item 6).
  blockedClients: z.array(z.string()).optional(),
  fullName: z.string().nullable().optional(),
  // address stays z.unknown(): new writes are a validated AU base address, but a
  // legacy row may hold another shape. Visible to AM/OP and the inspector only
  // (F01-1 privacy); CL_* responses have it stripped by the field-visibility helper.
  address: z.unknown().optional(),
  // F01-1 base-address geocoding (permanent mode). Null coordinates = not located.
  baseLat: z.number().nullable().optional(),
  baseLng: z.number().nullable().optional(),
  baseGeocodedAt: instantStrNullable().optional(),
  // Present only on write responses (create/update) to tell the client the save
  // succeeded but geocoding did not.
  baseGeocodeFailed: z.boolean().optional(),
  // F01-1 app-state adoption (contract 00.10). AM/OP only.
  appInstalledAt: instantStrNullable().optional(),
  appLastSeenAt: instantStrNullable().optional(),
  pushEnabled: z.boolean().nullable().optional(),
  appVersion: z.string().nullable().optional(),
  // F04-2 (00.2): when the inspector finished the in-app tour (null = not yet).
  // Visible to AM/OP and the inspector itself; stripped for CL by the
  // field-visibility helper.
  onboardingCompletedAt: instantStrNullable().optional(),
  abn: z.string().nullable().optional(),
  dateOfBirth: civilDateStrNullable().optional(),
  insuranceFileKey: z.string().nullable().optional(),
  insuranceExpiresAt: civilDateStrNullable().optional(),
  policeCheckFileKey: z.string().nullable().optional(),
  policeCheckExpiresAt: civilDateStrNullable().optional(),
  photoStorageKey: z.string().nullable().optional(),
  insuranceMetaJson: z.unknown().optional(),
  policeCheckMetaJson: z.unknown().optional(),
  /**
   * Aggregate reputation. Optional so payloads from a deployment predating the
   * satisfaction survey still parse.
   *
   * `average` is null — never 0 — when there are no responses: a zero would read
   * as a terrible score and would sort above real ratings.
   */
  rating: z
    .object({
      average: z.number().nullable(),
      responseCount: z.number().int(),
      doneServicesCount: z.number().int(),
    })
    .optional(),
  createdAt: instantStr(),
  updatedAt: instantStr(),
});

export const availabilitySlotResponseSchema = z.object({
  id: z.string().uuid(),
  inspectorId: z.string().uuid(),
  inspectorName: z.string().nullable().optional(),
  date: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  region: z.string().nullable().optional(),
  regionJson: z.unknown().nullable().optional(),
  capacity: z.number(),
  bookedCount: z.number().optional(),
  status: z.string(),
  /** True when the slot was created/managed by an operator (immutable to inspectors). */
  isOperatorOverride: z.boolean().optional(),
  createdAt: instantStr(),
  updatedAt: instantStr(),
});

// ─── Appointment ───────────────────────────────────────────────────────────

export const appointmentResponseSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid(),
  branchId: z.string().uuid(),
  propertyId: z.string().uuid(),
  serviceTypeId: z.string().uuid(),
  inspectorId: z.string().uuid().nullable(),
  serviceGroupId: z.string().uuid().nullable().optional(),
  /** Human-friendly service group code (String(group_number)); null/absent when ungrouped. */
  serviceGroupCode: z.string().nullable().optional(),
  status: z.string(),
  scheduledDate: civilDateStr(),
  timeSlotStart: z.string(),
  timeSlotEnd: z.string(),
  keyRequired: z.boolean().optional(),
  meetingLocation: z.string().nullable().optional(),
  keyLocation: z.string().nullable().optional(),
  rentalTenantConfirmationStatus: z.string(),
  priceAmount: z.number(),
  payoutAmount: z.number(),
  pricingRuleSnapshotJson: z.unknown().optional(),
  notes: z.string().nullable(),
  rentalTenantNote: z.string().nullable().optional(),
  observation: z.string().nullable().optional(),
  hasRentalTenantNote: z.boolean().optional(),
  /**
   * Weekly availability the rental tenant offered when declining in the portal,
   * flattened onto list and detail payloads so consumers do not need to inspect
   * `restrictions[].availableSlotsJson`.
   */
  rentalTenantAvailableSlots: z.array(storedAvailableSlotSchema).nullable().optional(),
  hasActivePortalToken: z.boolean().default(false),
  customFieldsJson: z.unknown().nullable().optional(),
  reason: z.string().nullable().optional(),
  cancellationReasonCode: z.string().nullable().optional(),
  rejectionReasonCode: z.string().nullable().optional(),
  /**
   * Latest "Can't do this job" of the appointment, flattened onto list and
   * detail (F03). Null when there is none. Must stay declared here — this is the
   * Fastify response schema and an undeclared field is stripped on serialization.
   */
  inspectorIssue: inspectorIssueSchema.nullable().optional(),
  /**
   * External report "awaiting sync" marker (#8). Set only on a DONE job whose
   * inspector declared the external Inspection App report not yet synced; null
   * otherwise. An orthogonal flag — never an appointment status. Must stay declared
   * here (undeclared fields are stripped on serialization).
   */
  reportSyncPending: reportSyncPendingMarkerSchema.nullable().optional(),
  createdByUserId: z.string().uuid(),
  doneCheckedByUserId: z.string().uuid().nullable().optional(),
  doneCheckedAt: instantStrNullable().optional(),
  createdAt: instantStr(),
  updatedAt: instantStr(),
  /**
   * Server-computed overdue flag: active status and created more than
   * OVERDUE_AGE_DAYS ago. Must stay declared here — this schema is the Fastify
   * response schema, and an undeclared field is silently stripped on serialization.
   */
  isOverdue: z.boolean().optional(),
  appointmentNumber: z.number().optional(),
  // Flat enriched fields for list and detail views
  /** Formatted appointment code (tenant prefix + padded number, e.g. "INS-0042"). Populated by the detail endpoint. */
  appointmentCode: z.string().optional(),
  /** List endpoint alias for the formatted appointment code. */
  code: z.string().optional(),
  propertyAddress: z.string().optional(),
  /**
   * The property's own code (e.g. "ACME-PROP-0007") — distinct from `code`, which
   * is the appointment code. Returned by both the list and detail endpoints.
   * Must stay declared here — this schema is the Fastify response schema, and an
   * undeclared field is silently stripped on serialization.
   */
  propertyCode: z.string().nullable().optional(),
  contactName: z.string().optional(),
  contactPhone: z.string().nullable().optional(),
  contactEmail: z.string().nullable().optional(),
  inspectorName: z.string().nullable().optional(),
  branchName: z.string().nullable().optional(),
  serviceTypeName: z.string().nullable().optional(),
  /**
   * Service type flow (ROUTINE | INGOING | OUTGOING). INGOING/OUTGOING have no
   * rental tenant at all, so the UI uses this to disable occupant-facing actions
   * with a reason rather than letting the operator discover the refusal.
   * Must stay declared here — this schema is the Fastify response schema, and an
   * undeclared field is silently stripped on serialization.
   *
   * `z.string()` rather than a native enum, matching
   * `inspectorAppointmentDetailResponseSchema`: a value added to the DB enum
   * before this schema is redeployed would otherwise throw in the serializer,
   * turning a read into a 500 after the write already committed.
   */
  flowType: z.string().nullable().optional(),
  /** Tenant (agency) display name surfaced as "CLIENT" in the map detail panel (025 §FR-451). */
  clientName: z.string().optional(),
  /**
   * Owning agency's `rentalTenantNotificationsEnabled` setting, denormalized onto the
   * detail response so the UI can disable "Send Portal Link" with a reason instead of
   * letting the operator discover the refusal through a 409. Detail endpoint only.
   * Must stay declared here — this schema is the Fastify response schema, and an
   * undeclared field is silently stripped on serialization.
   */
  rentalTenantNotificationsEnabled: z.boolean().optional(),
  cancellationReason: z.string().nullable().optional(),
  // Geographic coordinates propagated from the appointment's property (for map views)
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  // Property detail attributes (nullable — legacy properties have no values).
  // Detail endpoint only, except `propertyTotalAreaM2`, which the list endpoint also
  // returns so the appointments board card can render square metres.
  propertyType: z.enum(PROPERTY_TYPE_VALUES).nullable().optional(),
  propertyAddressLine2: z.string().nullable().optional(),
  propertyPrivateAreaM2: z.number().nullable().optional(),
  propertyTotalAreaM2: z.number().nullable().optional(),
  propertyFurnished: z.boolean().nullable().optional(),
  propertyLinenProvided: z.boolean().nullable().optional(),
  propertyRentAmount: z.number().nullable().optional(),
  contact: z.unknown().nullable().optional(),
  contacts: z.array(z.unknown()).optional(),
  /** App credentials linked to this appointment (live reference). */
  apps: z.array(appointmentAppSchema).optional(),
  restrictions: z.array(z.unknown()).optional(),
  property: z.unknown().optional(),
  serviceType: z.unknown().optional(),
  inspector: z.unknown().nullable().optional(),
  branch: z.unknown().optional(),
  // F10: list rows carry `hasUnseenIssues` (an unseen, non-deleted issue linked
  // to this appointment, D26), populated only for AM/OP/CL_ADMIN (false/absent
  // for CL_USER/INSP). The detail endpoint carries `fileCounts` (non-deleted
  // READY files per type, C.9). Both optional — see propertyResponseSchema.
  hasUnseenIssues: z.boolean().optional(),
  fileCounts: fileCountsSchema.optional(),
});

/**
 * Distinct suburbs across the appointments the actor may see, feeding the
 * appointments-list Suburb filter. Sourced from properties that actually have a
 * live appointment, so every option the operator can pick returns rows.
 */
export const appointmentSuburbsResponseSchema = z.object({
  suburbs: z.array(z.string()),
});
export type AppointmentSuburbsResponse = z.infer<typeof appointmentSuburbsResponseSchema>;

/**
 * Synchronous XLSX export of the current appointments-list filter set. Base64 in
 * the standard JSON envelope for the same reason as the agency financial export:
 * it keeps the typed OpenAPI client and skips a storage round-trip for a bounded,
 * on-demand file. Unbounded history belongs in the async report module instead.
 */
export const appointmentExportResponseSchema = z.object({
  filename: z.string(),
  contentType: z.string(),
  contentBase64: z.string(),
});
export type AppointmentExportResponse = z.infer<typeof appointmentExportResponseSchema>;

export const forceManualConfirmationResponseSchema = z.object({
  id: z.string().uuid(),
  rentalTenantConfirmationStatus: z.string(),
});

/** Echo of the availability an operator recorded on the tenant's behalf. */
export const setRentalTenantAvailabilityResponseSchema = z.object({
  id: z.string().uuid(),
  availableSlots: z.array(availableSlotSchema),
  rentalTenantConfirmationStatus: z.string(),
});

/** Additional channel on an inspector-detail contact (live-registry data). */
export const inspectorContactChannelSchema = z.object({
  channel: z.string(),
  value: z.string(),
  label: z.string().nullable().optional(),
});
export type InspectorContactChannel = z.infer<typeof inspectorContactChannelSchema>;

/** Contact entry under jobDetails.tenantContacts (snapshot + registry enrichment). */
export const inspectorTenantContactSchema = z.object({
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  role: z.string(),
  isPrimary: z.boolean(),
  // Live-registry enrichment (021 contacts). Optional: inline contacts
  // (no contactId) and legacy payloads carry none of these. Kept
  // permissive (plain strings) so registry data never trips the
  // fastify serializer.
  type: z.string().nullable().optional(),
  company: z.string().nullable().optional(),
  additionalChannels: z.array(inspectorContactChannelSchema).optional(),
});
export type InspectorTenantContact = z.infer<typeof inspectorTenantContactSchema>;

export const inspectorAppointmentDetailResponseSchema = z.object({
  id: z.string().uuid(),
  status: z.string(),
  scheduledDate: z.string(),
  // Bare HH:mm (the PWA reconstructs gating Date locally from scheduledDate + start).
  timeSlotStart: z.string().regex(HHMM_REGEX),
  timeSlotEnd: z.string().regex(HHMM_REGEX),
  serviceTypeId: z.string().uuid(),
  serviceTypeName: z.string().nullable(),
  flowType: z.string(),
  propertyId: z.string().uuid(),
  // Property (realty) code — PREFIX-PROP-0001. Optional: legacy rows may predate it.
  propertyCode: z.string().optional(),
  propertyAddress: z.string(),
  suburb: z.string(),
  propertyLatitude: z.number().nullable(),
  propertyLongitude: z.number().nullable(),
  // Property detail attributes useful in the field (rent amount intentionally
  // NOT exposed to inspectors — commercial information)
  propertyAddressLine2: z.string().nullable().optional(),
  propertyType: z.enum(PROPERTY_TYPE_VALUES).nullable().optional(),
  propertyPrivateAreaM2: z.number().nullable().optional(),
  propertyTotalAreaM2: z.number().nullable().optional(),
  propertyFurnished: z.boolean().nullable().optional(),
  propertyLinenProvided: z.boolean().nullable().optional(),
  rentalTenantConfirmationStatus: z.string(),
  rentalTenantConfirmation: z.string(),
  keyRequired: z.boolean(),
  meetingLocation: z.string().nullable(),
  keyLocation: z.string().nullable(),
  rentalTenantName: z.string(),
  rentalTenantPhone: z.string().nullable(),
  rentalTenantEmail: z.string().nullable(),
  notes: z.string().nullable(),
  // Note left by the rental tenant via the portal (distinct from the internal
  // operational `notes` and the operator `observation`).
  rentalTenantNote: z.string().nullable(),
  observation: z.string().nullable(),
  restrictionsSummary: z.string().nullable(),
  /**
   * Operator-defined custom fields, read-only for the inspector. Kept permissive
   * (no length/required) on the response so legacy/edge data never trips the
   * fastify serializer; the use case normalizes shape and count.
   */
  customFields: z.array(z.object({ label: z.string(), value: z.string() })).optional(),
  contact: z.object({
    rentalTenantName: z.string(),
    primaryEmail: z.string().nullable(),
    primaryPhone: z.string().nullable(),
  }).nullable(),
  restrictions: z.array(z.object({
    isHome: z.boolean(),
    unavailableDaysJson: z.unknown(),
    unavailableHoursJson: z.unknown(),
    notes: z.string().nullable(),
  })),
  execution: z.object({
    id: z.string().uuid(),
    startedAt: z.string(),
    finishedAt: z.string().nullable(),
    startLatitude: z.number(),
    startLongitude: z.number(),
    finishLatitude: z.number().nullable(),
    finishLongitude: z.number().nullable(),
    geolocationDistanceMeters: z.number().nullable(),
    status: z.enum(['IN_PROGRESS', 'FINISHED']),
    // F03 capture fields (optional so pre-F03 executions still serialize).
    startAccuracyMeters: z.number().nullable().optional(),
    finishAccuracyMeters: z.number().nullable().optional(),
    finishGeolocationDistanceMeters: z.number().nullable().optional(),
    outOfRadius: z.boolean().optional(),
    outOfWindow: z.boolean().optional(),
    finishOutOfRadius: z.boolean().optional(),
  }).nullable(),
  // F03: the geofence radius + mode in force, served so the PWA shows the right
  // warning copy. Optional so older clients / cached responses stay valid.
  geofence: z
    .object({
      radiusMeters: z.number(),
      mode: z.nativeEnum(GeofenceMode),
    })
    .optional(),
  /**
   * The requesting inspector's own last "Can't do this job" on this appointment
   * (F03, L-F03-09). Present only when the latest CANT_DO was made by this
   * inspector (e.g. a job they reported and later re-accepted); null otherwise.
   * Optional so older clients / cached responses stay valid.
   */
  lastFieldIssue: inspectorLastFieldIssueSchema.nullable().optional(),
  /**
   * External report "awaiting sync" marker for this appointment (#8). Set only on a
   * DONE job the inspector flagged as not-yet-synced to the external app; null
   * otherwise. Drives the detail "Mark as synced" control (PWA).
   */
  reportSyncPending: reportSyncPendingMarkerSchema.nullable().optional(),
  /** App credentials linked to this appointment (live reference). */
  apps: z.array(appointmentAppSchema).default([]),
  agencyName: z.string().nullable().optional(),
  payoutAmount: z.number().nullable().optional(),
  inspectionAppLink: z.string().nullable().optional(),
  appointmentCode: z.string().optional(),
  jobDetails: z.object({
    agency: z.object({
      id: z.string(),
      name: z.string(),
      branchName: z.string().nullable().optional(),
    }),
    tenantContacts: z.array(inspectorTenantContactSchema),
    keys: z.object({
      keyRequired: z.boolean(),
      keyLocation: z.string().nullable(),
    }),
    keyLocation: z.object({
      address: z.string(),
      mapLinkUrl: z.string(),
    }).optional(),
    propertyManager: z.object({
      name: z.string(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      company: z.string().nullable(),
    }).nullable(),
    payment: z.object({
      payoutAmount: z.number(),
      currency: z.string(),
    }),
    inspectionAppLink: z.object({
      url: z.string(),
      label: z.string(),
    }).optional(),
  }).nullable().optional(),
});

// ─── Service Group ─────────────────────────────────────────────────────────

// Single source of truth for the agency reference shape (cross-agency groups
// derive their agencies from the linked appointments' tenants).
export const agencyRefSchema = z.object({ id: z.string().uuid(), name: z.string() });
export type Agency = z.infer<typeof agencyRefSchema>;

export const serviceGroupResponseSchema = z.object({
  id: z.string().uuid(),
  // Sequential human-friendly code (pure numeric, cross-tenant global sequence).
  // Kept optional: the publish/update use cases return the group without these
  // fields — read paths (create/get/list) always populate them.
  groupNumber: z.number().optional(),
  code: z.string().optional(),
  // Null when the group spans multiple agencies (cross-agency group).
  tenantId: z.string().uuid().nullable(),
  // Distinct agencies of the group's appointments (one entry for single-agency groups).
  agencies: z.array(agencyRefSchema).optional(),
  serviceTypeId: z.string().uuid(),
  status: z.string(),
  groupSize: z.number(),
  offeredCount: z.number(),
  confirmedCount: z.number(),
  scheduledDate: civilDateStr(),
  timeWindow: z.string(),
  regionName: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  assignedInspectorId: z.string().uuid().nullable(),
  // Resolved name of the assigned inspector. The repository/use-case already
  // produce it; without this field the Zod response serializer strips it off
  // the wire (and it is absent from the generated contract), so the UI shows
  // "—" even for assigned groups. Optional — write paths omit it.
  assignedInspectorName: z.string().nullable().optional(),
  serviceRegionId: z.string().uuid().nullable().optional(),
  publishedAt: instantStrNullable(),
  assignedAt: instantStrNullable().optional(),
  createdByUserId: z.string().uuid().optional(),
  createdAt: instantStr(),
  updatedAt: instantStr().optional(),
  appointmentsCount: z.number().optional(),
  appointments: z.array(z.unknown()).optional(),
  assignedInspector: z.unknown().nullable().optional(),
});

// ─── Marketplace Offer ─────────────────────────────────────────────────────

const centroidSchema = z.object({ lat: z.number(), lng: z.number() }).nullable();

/**
 * One property behind an offer, carried on the LIST payload so the offer card can
 * render a full street address and a property-type icon without a drill-down
 * request. `street` is '' and `propertyType` null when the property is missing or
 * soft-deleted — the same blanking rule the offer-detail mapper applies.
 */
const marketplaceOfferPropertySchema = z.object({
  street: z.string(),
  suburb: z.string(),
  propertyType: z.enum(PROPERTY_TYPE_VALUES).nullable(),
});

export const marketplaceOfferResponseSchema = z.object({
  groupId: z.string().uuid(),
  // Sequential human-friendly group code (pure numeric). Always present — both
  // marketplace producers (list offers + offer detail) populate it.
  groupNumber: z.number(),
  code: z.string(),
  tenantName: z.string(),
  serviceTypeName: z.string(),
  groupSize: z.number(),
  scheduledDate: civilDateStr(),
  timeWindow: z.string(),
  // Deduped "<suburb> <state>" labels. Kept alongside `properties` — the map view
  // reads it, and it is the fallback when every street is blank.
  suburbs: z.array(z.string()),
  payoutEstimate: z.number().nullable(),
  // The "from" price: the MINIMUM per-appointment inspector payout in the group
  // (the v3 card renders "N inspections · from $X each"). Optional on the wire so
  // this additive field does not widen the detail schema's required shape for
  // existing consumers (apps/web); the backend always sends it.
  payoutFrom: z.number().nullable().optional(),
  appointmentCount: z.number(),
  centroid: centroidSchema,
  properties: z.array(marketplaceOfferPropertySchema),
});

export type MarketplaceOfferProperty = z.infer<typeof marketplaceOfferPropertySchema>;
export type MarketplaceOffer = z.infer<typeof marketplaceOfferResponseSchema>;

export const marketplaceOfferDetailAppointmentSchema = z.object({
  id: z.string().uuid(),
  appointmentCode: z.string(),
  appointmentNumber: z.number(),
  suburb: z.string(),
  keyRequired: z.boolean(),
  notes: z.string().nullable(),
  payoutAmount: z.number().nullable(),
  // Agency (tenant) name of this appointment — shown per-job (groups may be cross-agency).
  tenantName: z.string(),
  // Appointment's own slot (bare HH:mm) — preferred over the group timeWindow in the UI.
  timeSlotStart: z.string().regex(HHMM_REGEX),
  timeSlotEnd: z.string().regex(HHMM_REGEX),
  // Property street line (rua/avenida); '' when the property is missing.
  street: z.string(),
  // Property lat/lng for the PWA map group drill-down; null while geocoding is
  // pending/failed (the map skips those pins).
  coordinates: centroidSchema,
  // Drives the per-job type icon in the group detail sheet; null when the property
  // is missing or soft-deleted.
  propertyType: z.enum(PROPERTY_TYPE_VALUES).nullable(),
});

export const marketplaceOfferDetailResponseSchema = marketplaceOfferResponseSchema.extend({
  addresses: z.array(z.string()),
  keyRequired: z.boolean(),
  notes: z.string().nullable(),
  appointments: z.array(marketplaceOfferDetailAppointmentSchema),
});

export type MarketplaceOfferDetailAppointment = z.infer<typeof marketplaceOfferDetailAppointmentSchema>;
export type MarketplaceOfferDetail = z.infer<typeof marketplaceOfferDetailResponseSchema>;

export const marketplaceOfferAcceptResponseSchema = z.object({
  groupId: z.string().uuid(),
  status: z.string(),
  assignedInspectorId: z.string().uuid(),
  appointmentsScheduled: z.number(),
  acceptedAt: instantStr(),
});

// ─── Audit Log ─────────────────────────────────────────────────────────────

export const auditLogResponseSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid().nullable(),
  tenantName: z.string().nullable().optional(),
  actorType: z.string(),
  actorId: z.string().nullable(),
  actorName: z.string().nullable(),
  entityType: z.string(),
  entityId: z.string().nullable(),
  // W1 #409: human-readable label for the entity the entry refers to (e.g. an
  // appointment number, property code, user/inspector/tenant name). Null when
  // the entity type has no resolvable label. Keeps raw UUIDs out of the UI.
  entityName: z.string().nullable().optional(),
  action: z.string(),
  reason: z.string().nullable(),
  beforeJson: z.unknown().nullable(),
  afterJson: z.unknown().nullable(),
  requestId: z.string().nullable(),
  ipAddress: z.string().nullable(),
  metadataJson: z.unknown().nullable(),
  createdAt: instantStr(),
  // Feature 020: retention + redaction + cold-storage lifecycle markers
  retentionCategory: z
    .enum(['FINANCIAL', 'OPERATIONAL_CRITICAL', 'OPERATIONAL_GENERAL'])
    .nullable()
    .optional(),
  redactionStatus: z.enum(['NONE', 'PARTIAL', 'FULL', 'IN_PROGRESS']).optional(),
  isArchived: z.boolean().optional(),
});

// ─── Tenant Portal ─────────────────────────────────────────────────────────

export const portalDataResponseSchema = z.object({
  token: z.object({
    status: z.string(),
    isReadOnly: z.boolean(),
    // Confirmation window closed (T-1 cutoff) while the token is still valid.
    // Optional for legacy payload fixtures; the API always returns it.
    isPastConfirmCutoff: z.boolean().optional(),
    isExpired: z.boolean(),
    canRequestNewLink: z.boolean(),
    expiresAt: instantStr(),
  }),
  appointment: z.unknown(),
  contact: z.unknown().nullable(),
  restrictions: z.unknown().nullable(),
  existingResponse: z.object({
    type: z.string(),
    createdAt: instantStr(),
    summary: z.string().optional(),
  }).optional(),
  agencyPhone: z.string().optional(),
  deadline: instantStr().optional(),
  // All RENTAL_TENANT contact names (primary first) — portal Details section.
  rentalTenantNames: z.array(z.string()).optional(),
  // Display name of the PROPERTY_MANAGER contact, when one is linked.
  propertyManager: z.string().nullable().optional(),
  tenant: z.object({ name: z.string().nullable(), timezone: z.string() }).optional(),
  // Post-execution satisfaction survey. Emitted only when the inspection is DONE,
  // so a missing block means "nothing to rate" — the portal must keep its existing
  // terminal view for that case and for payloads from older deployments.
  survey: portalSurveySchema.optional(),
});

/**
 * Response shape of `POST /v1/appointments/:appointmentId/portal-token`.
 *
 * 023 §FR-221 / BUG-023-001 — when the appointment has no primary contact,
 * the use case still mints the token (auditable as a privileged action) but
 * skips the notification dispatch and returns `dispatched: false` plus
 * `reason: 'NO_PRIMARY_CONTACT'`. Without these fields in the schema,
 * Fastify's whitelist serialiser silently strips them and API consumers
 * cannot distinguish SUCCESS from a primary-less skip.
 *
 * `DISPATCH_FAILED` — the token was minted but every attempted notification
 * (EMAIL/SMS) failed to be created/enqueued; the UI must not claim the email
 * was sent.
 *
 * `NOTIFY_DISABLED` — the caller requested generate-only (`notify: false`);
 * the token was minted and nothing was sent, by design.
 */
export const portalTokenResponseSchema = z.object({
  token: z.string(),
  expiresAt: instantStr(),
  dispatched: z.boolean().optional(),
  reason: z.enum(['NO_PRIMARY_CONTACT', 'NO_DISPATCH_CHANNEL', 'DISPATCH_FAILED', 'NOTIFY_DISABLED']).optional(),
});

/**
 * Request body of `POST /v1/appointments/:appointmentId/portal-token`.
 * Nullish: a bodyless POST reaches Fastify as `null` and must stay valid —
 * body validation runs before auth, so a strict schema would turn 401s into 400s.
 */
export const generatePortalTokenBodySchema = z
  .object({
    notify: z.boolean().optional(),
  })
  .nullish();

export const portalActivityItemSchema = z.object({
  id: z.string().uuid(),
  appointmentId: z.string().uuid(),
  rentalTenantPortalTokenId: z.string().uuid(),
  action: z.string(),
  previousValuesJson: z.unknown().nullable(),
  newValuesJson: z.unknown().nullable(),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: instantStr(),
});

export const portalActivitiesResponseSchema = z.object({
  data: z.array(portalActivityItemSchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

// ─── Inspector Execution ───────────────────────────────────────────────────

export const inspectorScheduleItemSchema = z.object({
  id: z.string(),
  appointmentCode: z.string().optional(),
  // Property (realty) code — PREFIX-PROP-0001. Optional: legacy rows may predate it.
  propertyCode: z.string().optional(),
  status: z.string(),
  scheduledDate: civilDateStr(),
  timeSlotStart: z.string().regex(HHMM_REGEX),
  timeSlotEnd: z.string().regex(HHMM_REGEX),
  serviceTypeId: z.string().uuid(),
  propertyId: z.string().uuid(),
  rentalTenantConfirmationStatus: z.string(),
  keyRequired: z.boolean(),
  meetingLocation: z.string().nullable(),
  executionStatus: z.enum(['NOT_STARTED', 'IN_PROGRESS', 'FINISHED']),
  agencyName: z.string().nullable().optional(),
  /**
   * Derived badge flags for the schedule card (#2) — the same presence-only alerts
   * the day-plan stop carries (see `dayPlanStopSchema.alerts`). All reuse existing
   * data (F10 issues, `key_required`, `key_location`, scheduling restrictions); the
   * card never needs the restriction/key text. `alerts.keyRequired` mirrors the
   * top-level `keyRequired`, exactly like the day-plan stop.
   */
  alerts: z.object({
    /** A non-deleted F10 property issue is linked to this appointment. */
    hasOpenIssue: z.boolean(),
    /** The job needs keys (`appointment.key_required`). Mirrors the top-level `keyRequired`. */
    keyRequired: z.boolean(),
    /** A key-location note is present (`appointment.key_location`). */
    hasKeyLocation: z.boolean(),
    /** The appointment has scheduling restrictions (presence only, not the text). */
    hasRestrictions: z.boolean(),
  }),
});

export const inspectorScheduleResponseSchema = z.object({
  date: civilDateStr(),
  appointments: z.array(inspectorScheduleItemSchema),
});

export const inspectorScheduleMonthItemSchema = inspectorScheduleItemSchema.extend({
  appointmentCode: z.string(),
  status: z.nativeEnum(AppointmentStatus),
  propertyAddress: z.string(),
  suburb: z.string(),
  serviceTypeName: z.string(),
  flowType: z.nativeEnum(ServiceTypeFlowType),
  /**
   * NOTE: a different notion from `appointmentResponseSchema.isOverdue`. Here it means
   * "the scheduled date has passed and the inspection is still not done" — what an
   * inspector needs in the field — computed by get-inspector-schedule's own 30-day
   * lookback, not by the shared `isAppointmentOverdue` age rule. The PWA labels it
   * "Past date" to keep "Overdue" meaning the age rule everywhere else. Do not unify
   * the two without changing what the inspector sees.
   */
  isOverdue: z.boolean().optional(),
});

export const inspectorScheduleMonthDaySchema = z.object({
  date: civilDateStr(),
  count: z.number().int().min(0),
  hasUrgent: z.boolean(),
});

export const inspectorScheduleMonthResponseSchema = z.object({
  today: civilDateStr(),
  from: civilDateStr(),
  to: civilDateStr(),
  days: z.array(inspectorScheduleMonthDaySchema),
  appointments: z.array(inspectorScheduleMonthItemSchema),
  overdueAppointments: z.array(inspectorScheduleMonthItemSchema),
  /**
   * Count of the inspector's OWN jobs currently awaiting external-report sync (#8).
   * Drives the compact "N reports awaiting sync" Today line, which is shown only when
   * this is ≥ 1. The jobs themselves come from `GET /v1/inspector/report-sync-pending`.
   */
  reportSyncPendingCount: z.number().int().min(0).default(0),
});

// Mirrors FinishInspectionUseCase's actual output. The finish route validates its
// response against this schema (fastify-type-provider-zod parses on serialize and
// throws on a mismatch), so it must match the use case's return shape exactly —
// geolocation + timestamps live on the execution record, the response only reports
// the finish result and the resulting appointment status.
export const finishInspectionResponseSchema = z.object({
  executionId: z.string().uuid(),
  appointmentId: z.string().uuid(),
  startedAt: instantStr(),
  finishedAt: instantStr(),
  appointmentStatus: z.nativeEnum(AppointmentStatus),
  // F03 (optional so idempotency-cached pre-F03 responses still validate).
  finishAccuracyMeters: z.number().nullable().optional(),
  finishGeolocationDistanceMeters: z.number().nullable().optional(),
  finishOutOfRadius: z.boolean().optional(),
});

export const startInspectionResponseSchema = z.object({
  executionId: z.string().uuid(),
  appointmentId: z.string().uuid(),
  startedAt: instantStr(),
  startLatitude: z.number(),
  startLongitude: z.number(),
  geolocationDistanceMeters: z.number().nullable(),
  status: z.literal('IN_PROGRESS'),
  // F03 (all optional so idempotency-cached pre-F03 responses still validate).
  startAccuracyMeters: z.number().nullable().optional(),
  outOfRadius: z.boolean().optional(),
  outOfWindow: z.boolean().optional(),
  geofence: z
    .object({
      mode: z.nativeEnum(GeofenceMode),
      effectiveMode: z.nativeEnum(GeofenceMode),
      radiusMeters: z.number(),
      fallbackReason: geofenceFallbackReasonSchema,
    })
    .optional(),
});

// ─── Financial Entry ───────────────────────────────────────────────────────

export const financialEntryResponseSchema = z.object({
  id: z.string().uuid(),
  // Null only for an INSPECTOR_BONUS entry (Q12 — platform↔inspector leg, no agency).
  tenantId: z.string().uuid().nullable(),
  appointmentId: z.string().uuid().nullable(),
  inspectorId: z.string().uuid().nullable(),
  entryType: z.string(),
  amount: z.number(),
  currency: z.string(),
  status: z.string(),
  description: z.string(),
  effectiveAt: instantStr(),
  initiatedByUserId: z.string().uuid().nullable(),
  approvedByUserId: z.string().uuid().nullable(),
  approvedAt: instantStrNullable(),
  referenceEntryId: z.string().uuid().nullable(),
  reason: z.string().nullable(),
  createdAt: instantStr(),
  updatedAt: instantStr().optional(),
  // Enriched fields (name-resolved for UI display)
  appointmentCode: z.string().nullable().optional(),
  relatedEntityName: z.string().nullable().optional(),
  approvedByName: z.string().nullable().optional(),
});

// ─── Invoice ───────────────────────────────────────────────────────────────

// One frozen payout line inside an inspector Property Invoice snapshot. Agency and
// branch are line-level attributes only (never invoice ownership). Join-derived display
// fields are nullable so the response serializer never throws if a relation is absent.
export const invoiceSnapshotLineSchema = z
  .object({
    // Q12 (TASK-F08-6): SERVICE = a payout line (an appointment); BONUS = an
    // inspector goal bonus or its reversal (no appointment). A legacy line without
    // `kind` parses as SERVICE, so existing snapshots keep validating.
    kind: z.enum(['SERVICE', 'BONUS']).default('SERVICE'),
    serviceDate: civilDateStr(),
    appointmentId: z.string().uuid().nullable(),
    appointmentCode: z.string().nullable(),
    propertyAddress: z.string().nullable(),
    serviceType: z.string().nullable(),
    amount: z.number(),
    agencyId: z.string().uuid().nullable(),
    agencyName: z.string().nullable(),
    branchId: z.string().uuid().nullable(),
    branchName: z.string().nullable(),
    // BONUS-only (Q12): the ledger entry id and the reward it pays (the reversal
    // carries the original reward's id, resolved via reference_entry_id).
    entryId: z.string().uuid().optional(),
    rewardAwardId: z.string().uuid().nullable().optional(),
    description: z.string().nullable().optional(),
  })
  .refine(
    (line) => line.kind !== 'SERVICE' || (line.appointmentId !== null && line.appointmentCode !== null),
    { message: 'A SERVICE invoice line requires appointmentId and appointmentCode', path: ['appointmentId'] },
  );
export type InvoiceSnapshotLine = z.infer<typeof invoiceSnapshotLineSchema>;

export const invoiceResponseSchema = z.object({
  id: z.string().uuid(),
  // Sequential number assigned only at approval (null while PENDING_REVIEW / VOID).
  invoiceNumber: z.number().int().nullable().optional(),
  invoiceNumberDisplay: z.string().nullable().optional(),
  inspectorId: z.string().uuid(),
  inspectorName: z.string().nullable().optional(),
  periodStart: civilDateStr(),
  periodEnd: civilDateStr(),
  periodType: z.string(),
  status: z.string(),
  totalAmount: z.number(),
  currency: z.string(),
  // Frozen at approval; null until then.
  lineItemsSnapshot: z.array(invoiceSnapshotLineSchema).nullable().optional(),
  fileKey: z.string().nullable().optional(),
  generatedByUserId: z.string().uuid().nullable().optional(),
  issuedAt: instantStrNullable(),
  paidAt: instantStrNullable(),
  // Payment reconciliation fields (feature 017) — populated when invoice transitions to PAID
  paidByUserId: z.string().uuid().nullable().optional(),
  paymentReference: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  createdAt: instantStr(),
  updatedAt: instantStr().optional(),
});

export const invoiceDownloadResponseSchema = z.object({
  downloadUrl: z.string(),
  expiresAt: instantStr(),
});

// ─── Inspector Property Invoice request flow (spec 032) ───────────────────

export const availablePeriodResponseSchema = z.object({
  periodType: z.string(),
  periodStart: z.string(), // YYYY-MM-DD
  periodEnd: z.string(), // YYYY-MM-DD
});

export const availablePeriodsResponseSchema = z.object({
  billingCycle: z.string(),
  periods: z.array(availablePeriodResponseSchema),
});

export const invoicePreviewResponseSchema = z.object({
  periodType: z.string(),
  periodStart: z.string(),
  periodEnd: z.string(),
  payoutCount: z.number().int(),
  totalAmount: z.number(),
  currency: z.string().nullable(),
});

export const requestInvoiceResponseSchema = z.object({
  invoiceId: z.string().uuid(),
  inspectorId: z.string().uuid(),
  periodType: z.string(),
  periodStart: z.string(),
  periodEnd: z.string(),
  status: z.string(),
  totalAmount: z.number(),
  currency: z.string(),
  payoutCount: z.number().int(),
});

// ─── Inspector earnings summary ────────────────────────────────────────────
// Server-side aggregation for the PWA Earnings screen: all-time approved total,
// pending ("next payment") total and a last-N-months approved series for the
// chart — replaces the client fetching every payout row to derive these.
export const inspectorEarningsSummaryResponseSchema = z.object({
  currency: z.string().nullable(),
  totalApproved: z.number(),
  nextPayment: z.number(),
  // "This week" figures (#26): approved + pending payout totals for the current
  // Monday–Sunday week in the platform timezone (Sydney).
  weekApproved: z.number(),
  weekPending: z.number(),
  monthly: z.array(z.object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Must be YYYY-MM'),
    total: z.number(),
  })),
});
export type InspectorEarningsSummaryResponse = z.infer<typeof inspectorEarningsSummaryResponseSchema>;

// ─── Agency financial export (031) ───────────────────────────────────────────
// Synchronous own-tenant XLSX statement. The file is returned base64-encoded so
// it flows through the standard JSON envelope + typed OpenAPI client (no signed
// URL / storage round-trip for a bounded, on-demand agency statement).
export const agencyFinancialExportResponseSchema = z.object({
  filename: z.string(),
  contentType: z.string(),
  contentBase64: z.string(),
});

// ─── Notification ──────────────────────────────────────────────────────────

export const notificationResponseSchema = z.object({
  id: z.string().uuid(),
  /** null = platform-scoped notification (recipient belongs to no agency). */
  tenantId: z.string().uuid().nullable(),
  appointmentId: z.string().uuid().nullable(),
  recipient: z.string(),
  channel: z.string(),
  templateCode: z.string(),
  status: z.string(),
  // Feature 018: classification propagated from template at create time
  notificationClass: z.enum(['TRANSACTIONAL', 'OPERATIONAL', 'MARKETING']).nullable().optional(),
  providerName: z.string().nullable(),
  providerMessageId: z.string().nullable().optional(),
  sentAt: instantStrNullable(),
  deliveredAt: instantStrNullable(),
  failedAt: instantStrNullable(),
  failureReason: z.string().nullable(),
  retryCount: z.number(),
  nextRetryAt: instantStrNullable().optional(),
  createdAt: instantStr(),
  updatedAt: instantStr().optional(),
});

export const notificationTemplateResponseSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid().nullable(),
  // Present on list responses (owning agency name, null for platform defaults);
  // omitted by the single-template upsert response, which does not join the tenant.
  tenantName: z.string().nullable().optional(),
  templateCode: z.string(),
  channel: z.string(),
  subject: z.string().nullable(),
  bodyHtml: z.string(),
  bodyText: z.string(),
  variablesJson: z.unknown().optional(),
  variables: z.unknown().optional(),
  isActive: z.boolean(),
  notificationClass: z.enum(['TRANSACTIONAL', 'OPERATIONAL', 'MARKETING']).optional(),
  createdAt: instantStr(),
  updatedAt: instantStr(),
});

// ─── Report ────────────────────────────────────────────────────────────────

export const reportResponseSchema = z.object({
  id: z.string().uuid(),
  tenantId: z.string().uuid().nullable().optional(),
  reportType: z.string(),
  filtersJson: z.unknown().optional(),
  filters: z.unknown().optional(),
  status: z.string(),
  fileKey: z.string().nullable().optional(),
  fileUrl: z.string().nullable().optional(),
  requestedByUserId: z.string().uuid().optional(),
  requestedBy: z.unknown().optional(),
  startedAt: instantStrNullable().optional(),
  completedAt: instantStrNullable(),
  failedAt: instantStrNullable().optional(),
  errorMessage: z.string().nullable().optional(),
  rowCount: z.number().nullable().optional(),
  expiresAt: instantStrNullable().optional(),
  createdAt: instantStr(),
  updatedAt: instantStr().optional(),
});

export const reportDownloadResponseSchema = z.object({
  downloadUrl: z.string(),
  expiresAt: instantStr(),
});

export const reportRequestedResponseSchema = z.object({
  data: z.object({
    reportId: z.string().uuid(),
    status: z.string(),
    reportType: z.string(),
    createdAt: instantStr(),
  }),
  message: z.string(),
});

// ─── Dashboard ────────────────────────────────────────────────────────────

export const inspectorDayCountSchema = z.object({
  inspectorId: z.string().uuid(),
  inspectorName: z.string(),
  count: z.number().int().nonnegative(),
  alertLevel: z.enum(['yellow', 'red']).nullable(),
});

export const inspectorBreakdownsSchema = z.object({
  tomorrowByInspector: z.array(inspectorDayCountSchema),
  scheduledThisWeekByInspector: z.array(inspectorDayCountSchema),
  confirmedThisWeekByInspector: z.array(inspectorDayCountSchema),
});

export const dashboardStatsResponseSchema = z.object({
  appointmentsByStatus: z.object({
    draft: z.number(),
    awaitingInspector: z.number(),
    scheduled: z.number(),
    doneThisMonth: z.number(),
    doneThisWeek: z.number(),
    scheduledThisWeek: z.number(),
    rejectedTotal: z.number(),
  }),
  recentAppointments: z.array(z.object({
    id: z.string().uuid(),
    code: z.string(),
    propertyAddress: z.string(),
    status: z.string(),
    doneMarkedByUserId: z.string().uuid().nullable().optional(),
    doneCheckedByUserId: z.string().uuid().nullable().optional(),
    scheduledDate: civilDateStr(),
  })),
  pendingActions: z.object({
    noResponseRentalTenants: z.number(),
    pendingOperatorCrossChecks: z.number(),
    pendingFinancialEntries: z.number(),
    processingReports: z.number(),
  }),
  quickStats: z.object({
    totalProperties: z.number(),
    activeInspectors: z.number(),
    activeServiceGroups: z.number(),
  }),
  inspectorBreakdowns: inspectorBreakdownsSchema.nullable(),
});

// ─── Webhook ───────────────────────────────────────────────────────────────

export const webhookAckResponseSchema = z.object({
  received: z.literal(true),
});

// ─── Type exports ──────────────────────────────────────────────────────────

export type LoginResponse = z.infer<typeof loginResponseSchema>;
export type RefreshResponse = z.infer<typeof refreshResponseSchema>;
export type MeResponse = z.infer<typeof meResponseSchema>;
export type TenantResponse = z.infer<typeof tenantResponseSchema>;
export type BranchResponse = z.infer<typeof branchResponseSchema>;
export type UserResponse = z.infer<typeof userResponseSchema>;
export type PropertyResponse = z.infer<typeof propertyResponseSchema>;
export type ServiceTypeResponse = z.infer<typeof serviceTypeResponseSchema>;
export type PricingRuleResponse = z.infer<typeof pricingRuleResponseSchema>;
export type PricingRuleListItem = z.infer<typeof pricingRuleListItemSchema>;
/**
 * One satisfaction response, as shown to an operator or the owning agency.
 *
 * Deliberately carries no respondent name, IP, user agent or raw identifier —
 * the type is what keeps the anonymity rule from eroding. The inspection is
 * named by its human code.
 */
export const inspectorSurveyItemSchema = z.object({
  rating: z.number().int(),
  comment: z.string().nullable(),
  submittedAt: instantStr(),
  appointmentCode: z.string(),
});

export const inspectorSurveysResponseSchema = z.object({
  data: z.array(inspectorSurveyItemSchema),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

export const appointmentSurveyResponseSchema = z
  .object({
    rating: z.number().int(),
    comment: z.string().nullable(),
    submittedAt: instantStr(),
  })
  .nullable();

export type InspectorSurveyItem = z.infer<typeof inspectorSurveyItemSchema>;
export type InspectorSurveysResponse = z.infer<typeof inspectorSurveysResponseSchema>;
export type AppointmentSurveyResponse = z.infer<typeof appointmentSurveyResponseSchema>;
export type InspectorResponse = z.infer<typeof inspectorResponseSchema>;
export type AvailabilitySlotResponse = z.infer<typeof availabilitySlotResponseSchema>;
export type AppointmentResponse = z.infer<typeof appointmentResponseSchema>;
export type ServiceGroupResponse = z.infer<typeof serviceGroupResponseSchema>;
export type AuditLogResponse = z.infer<typeof auditLogResponseSchema>;
export type FinancialEntryResponse = z.infer<typeof financialEntryResponseSchema>;
export type AgencyFinancialExportResponse = z.infer<typeof agencyFinancialExportResponseSchema>;
export type InvoiceResponse = z.infer<typeof invoiceResponseSchema>;
export type NotificationResponse = z.infer<typeof notificationResponseSchema>;
export type NotificationTemplateResponse = z.infer<typeof notificationTemplateResponseSchema>;
export type ReportResponse = z.infer<typeof reportResponseSchema>;
export type FinishInspectionResponse = z.infer<typeof finishInspectionResponseSchema>;
export type StartInspectionResponse = z.infer<typeof startInspectionResponseSchema>;
export type DashboardStatsResponse = z.infer<typeof dashboardStatsResponseSchema>;
export type InspectorDayCount = z.infer<typeof inspectorDayCountSchema>;
export type InspectorBreakdowns = z.infer<typeof inspectorBreakdownsSchema>;
