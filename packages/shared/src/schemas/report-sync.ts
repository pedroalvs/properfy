import { z } from 'zod';
import { paginationSchema } from './pagination';

/**
 * External report "awaiting sync" tracked state (#8 Onda D).
 *
 * Some appointments link to an external client Inspection App (the agency carries an
 * `inspectionAppLink` in its settings). The inspector writes the actual report in
 * that third-party app, which syncs to the client on its own schedule — Properfy
 * cannot observe that sync, it can only ASK. At check-out the inspector answers "Is
 * this synced?"; a "No" records a self-declared, orthogonal "awaiting sync" marker on
 * the inspection execution. The appointment still reaches `DONE` — this is never an
 * appointment status (D2).
 *
 * Wire name: `reportSyncPending`. "Currently awaiting sync" means the marker is set
 * and not yet cleared; the backend serves the current state only.
 *
 * These are also Fastify response schemas, so every field a consumer must see is
 * declared here (undeclared fields are stripped on serialization). This file defines
 * its own instant helper so `responses.ts` can import the marker without a cycle
 * (one-way edge: responses → report-sync).
 */

/** Local instant helper (kept private so this file does not import from responses.ts). */
const instantStr = () =>
  z.union([z.string(), z.date().transform((d) => d.toISOString())]);

/**
 * The current "awaiting sync" marker, flattened onto appointment detail payloads.
 * `null`/absent when the job is not awaiting sync. `declaredAt` is the UTC instant the
 * inspector (or the check-out "No") declared it.
 */
export const reportSyncPendingMarkerSchema = z.object({
  declaredAt: instantStr(),
});
export type ReportSyncPendingMarker = z.infer<typeof reportSyncPendingMarkerSchema>;

/**
 * Response of the INSP declare/clear endpoints: the appointment's current marker
 * after the write. `null` = not awaiting sync (cleared or never declared).
 */
export const reportSyncMarkerResponseSchema = z.object({
  appointmentId: z.string().uuid(),
  reportSyncPending: reportSyncPendingMarkerSchema.nullable(),
});
export type ReportSyncMarkerResponse = z.infer<typeof reportSyncMarkerResponseSchema>;

/**
 * One row of the AM/OP "awaiting sync" ops list. NEVER carries inspector GPS
 * (root §7.9) — only the agency, the inspector's display name, when it was declared
 * and how long it has been awaiting.
 */
export const reportSyncPendingOpsItemSchema = z.object({
  appointmentId: z.string().uuid(),
  appointmentCode: z.string(),
  agencyName: z.string(),
  inspectorId: z.string().uuid().nullable(),
  inspectorName: z.string().nullable(),
  propertyAddress: z.string().nullable(),
  declaredAt: instantStr(),
  /** Whole minutes elapsed since `declaredAt` (server-computed at read time). */
  elapsedMinutes: z.number().int().min(0),
});
export type ReportSyncPendingOpsItem = z.infer<typeof reportSyncPendingOpsItemSchema>;

/** Query for the AM/OP ops list — standard pagination. */
export const listReportSyncPendingQuerySchema = paginationSchema;
export type ListReportSyncPendingQuery = z.infer<typeof listReportSyncPendingQuerySchema>;

/**
 * One row of the inspector's own "awaiting sync" list (the Today line links here).
 * Own-scope, so no inspector identity fields.
 */
export const inspectorReportSyncPendingItemSchema = z.object({
  appointmentId: z.string().uuid(),
  appointmentCode: z.string(),
  propertyAddress: z.string().nullable(),
  suburb: z.string().nullable(),
  declaredAt: instantStr(),
});
export type InspectorReportSyncPendingItem = z.infer<typeof inspectorReportSyncPendingItemSchema>;

export const inspectorReportSyncPendingResponseSchema = z.object({
  items: z.array(inspectorReportSyncPendingItemSchema),
});
export type InspectorReportSyncPendingResponse = z.infer<
  typeof inspectorReportSyncPendingResponseSchema
>;
