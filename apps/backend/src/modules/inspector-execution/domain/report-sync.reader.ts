/**
 * Read model for the external report "awaiting sync" surfaces (#8).
 *
 * "Currently awaiting sync" = an inspection execution with
 * `report_sync_pending_at` set and `report_sync_cleared_at` null. These projections
 * join the execution to its appointment/agency/property/inspector so the ops list,
 * the inspector's own list, the Today count and the QA sweep each have what they need.
 *
 * Privacy (root §7.9): NO method returns an inspector's raw latitude/longitude.
 */

/** One row of the AM/OP ops "awaiting sync" list (cross-tenant). */
export interface ReportSyncOpsRow {
  appointmentId: string;
  appointmentCode: string;
  agencyName: string;
  inspectorId: string | null;
  inspectorName: string | null;
  propertyAddress: string | null;
  declaredAt: Date;
}

/** One row of the inspector's own "awaiting sync" list. */
export interface InspectorReportSyncRow {
  appointmentId: string;
  appointmentCode: string;
  propertyAddress: string | null;
  suburb: string | null;
  declaredAt: Date;
}

/** A still-awaiting execution past the alert threshold, not yet alerted (QA sweep). */
export interface StuckReportSyncRow {
  executionId: string;
  appointmentId: string;
  tenantId: string;
  appointmentCode: string;
  inspectorName: string | null;
  agencyName: string;
  declaredAt: Date;
}

export interface IReportSyncReader {
  /** AM/OP ops list, newest-declared first, paginated. Cross-tenant. */
  listAwaitingSync(pagination: {
    page: number;
    pageSize: number;
  }): Promise<{ items: ReportSyncOpsRow[]; total: number }>;

  /** The inspector's own awaiting-sync jobs, newest-declared first. */
  listAwaitingSyncForInspector(inspectorId: string): Promise<InspectorReportSyncRow[]>;

  /** Count of the inspector's own awaiting-sync jobs (the Today line). */
  countAwaitingSyncForInspector(inspectorId: string): Promise<number>;

  /**
   * Executions still awaiting sync whose marker is older than `declaredBefore` and that
   * have not been alerted yet — the QA sweep's candidate set. Cross-tenant.
   */
  findStuckAwaitingSync(declaredBefore: Date): Promise<StuckReportSyncRow[]>;
}
