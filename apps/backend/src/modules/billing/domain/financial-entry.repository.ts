import type { FinancialEntryEntity } from './financial-entry.entity';
import type { FinancialEntryType, FinancialEntryStatus, InvoiceSnapshotLine } from '@properfy/shared';

export interface FinancialEntryFilters {
  tenantId?: string;
  appointmentId?: string;
  inspectorId?: string;
  entryType?: FinancialEntryType;
  /**
   * Restrict to a set of entry types (WHERE entry_type IN (...)). Used to scope
   * Agency (CL) reads to their visible types, excluding INSPECTOR_PAYOUT. A
   * specific `entryType` takes precedence over `entryTypeIn`.
   */
  entryTypeIn?: FinancialEntryType[];
  /**
   * Restrict to entries with no inspector (WHERE inspector_id IS NULL). Pairs with
   * `entryTypeIn` for agency reads: an inspector-scoped MANUAL_ADJUSTMENT passes the
   * entry-type allowlist yet still belongs to the platform↔inspector leg.
   */
  excludeInspectorScoped?: boolean;
  /**
   * Q12 (F08-6/DQ10): for an OP scoped to a tenant, also surface the platform bonus
   * (`tenant_id IS NULL AND entry_type = 'INSPECTOR_BONUS'`) alongside the tenant's entries, so
   * the role that reconciles rewards can see them in the ledger. Only honoured with `tenantId` set.
   */
  includePlatformBonus?: boolean;
  status?: FinancialEntryStatus;
  fromDate?: string;
  toDate?: string;
}

export interface FinancialEntryPagination {
  page: number;
  pageSize: number;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
}

export interface FinancialEntrySummary {
  totalDebits: number;
  totalPayouts: number;
  totalAdjustments: number;
  totalRefunds: number;
  /** Q12 (F08-6): approved inspector goal bonuses (incl. negative reversals). AM/OP only. */
  totalBonuses: number;
  pendingCount: number;
  currency: string | null;
}

/**
 * Aggregates for the inspector's own earnings view (PWA): all-time approved
 * total, pending ("next payment") total, and per-month approved totals from
 * `monthlyFrom` onwards. `monthly` contains only months with data — the use
 * case zero-fills the window.
 */
export interface InspectorEarningsSummary {
  totalApproved: number;
  nextPayment: number;
  /** Approved payout total for the current Monday–Sunday week (Sydney). */
  weekApproved: number;
  /** Pending payout total for the current Monday–Sunday week (Sydney). */
  weekPending: number;
  currency: string | null;
  monthly: { month: string; total: number }[];
}

export interface FinancialEntryEnriched {
  entity: FinancialEntryEntity;
  appointmentCode: string | null;
  relatedEntityName: string | null;
  approvedByName: string | null;
}

export interface IFinancialEntryRepository {
  findById(id: string, tenantId?: string): Promise<FinancialEntryEntity | null>;
  findByIdEnriched(id: string, tenantId?: string): Promise<FinancialEntryEnriched | null>;
  findAllEnriched(filters: FinancialEntryFilters, pagination: FinancialEntryPagination): Promise<FinancialEntryEnriched[]>;
  /**
   * `options.agencyScoped` excludes the platform↔inspector leg from EVERY aggregate
   * (all of them derive from one groupBy), so an agency's totals and pending count
   * are correct rather than patched after the fact.
   */
  getSummary(
    tenantId?: string,
    dateRange?: { effectiveFrom?: string; effectiveTo?: string },
    options?: { agencyScoped?: boolean },
  ): Promise<FinancialEntrySummary>;
  /**
   * Own-payout aggregates for the inspector earnings screen (see InspectorEarningsSummary).
   * `weekFrom`/`weekTo` bound the current Monday–Sunday week (Sydney) as a half-open UTC
   * instant range `[weekFrom, weekTo)` for the `weekApproved`/`weekPending` figures.
   */
  getInspectorEarningsSummary(
    inspectorId: string,
    monthlyFrom: Date,
    weekFrom: Date,
    weekTo: Date,
  ): Promise<InspectorEarningsSummary>;
  findByAppointmentAndType(appointmentId: string, entryType: FinancialEntryType): Promise<FinancialEntryEntity | null>;
  findByReferenceEntryIdAndType(referenceEntryId: string, entryType: FinancialEntryType): Promise<FinancialEntryEntity | null>;
  findAll(filters: FinancialEntryFilters, pagination: FinancialEntryPagination): Promise<FinancialEntryEntity[]>;
  count(filters: FinancialEntryFilters): Promise<number>;
  save(entry: FinancialEntryEntity): Promise<void>;
  updateStatus(id: string, tenantId: string, status: FinancialEntryStatus, approvedByUserId?: string, approvedAt?: Date): Promise<void>;
  /**
   * Atomically updates the editable columns of a PENDING MANUAL_ADJUSTMENT entry.
   * The status + entry_type predicate lives in the WHERE clause so a concurrent
   * approve/void can never be overwritten (no read-then-write race). Returns the
   * number of rows affected: 0 means the guard rejected it — the row is absent in
   * that tenant, or is no longer a pending manual adjustment.
   *
   * `editorUserId` is written to `initiated_by_user_id`: the editor becomes the
   * recorded author of the entry's economic content, so the approval self-approval
   * guard (assertNotSelfApproval on initiatedByUserId) blocks whoever last edited
   * the amount from also approving it — preserving maker≠checker segregation.
   */
  updateManualAdjustmentFields(
    id: string,
    tenantId: string,
    editorUserId: string,
    fields: { amount?: number; description?: string; effectiveAt?: Date; reason?: string },
  ): Promise<number>;
  transitionStatus(id: string, tenantId: string, fromStatus: FinancialEntryStatus, toStatus: FinancialEntryStatus, approvedByUserId?: string, approvedAt?: Date): Promise<void>;
  /**
   * Atomic PENDING→APPROVED compare-and-swap that also enforces maker≠checker in
   * the same WHERE clause: the row is approved only if its `initiated_by_user_id`
   * is NULL (system-minted, never a self-approval) OR differs from `approverUserId`.
   *
   * Folding the self-approval predicate into the CAS — rather than relying only on
   * the use-case's read-then-check — closes the TOCTOU window where a concurrent
   * in-place edit re-binds the maker to the approver AFTER the pre-check but before
   * the commit. The edit keeps status=PENDING, so a status-only guard would miss it.
   *
   * Returns the number of rows affected: 0 means the guard rejected it — the row is
   * absent in that tenant, no longer PENDING, or a self-approval.
   */
  approvePendingEntry(id: string, tenantId: string, approverUserId: string, approvedAt: Date): Promise<number>;
  sumApprovedPayoutsForInspectorInPeriod(inspectorId: string, periodStart: Date, periodEnd: Date): Promise<number>;
  /**
   * Aggregate of approved INSPECTOR_PAYOUT entries in a period: total, count and distinct
   * currencies. Used by the invoice request/preview flow (spec 032) to build previews and to
   * detect empty periods / mixed currencies without a live re-query per line.
   */
  aggregateApprovedPayoutsForInspectorInPeriod(
    inspectorId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<{ totalAmount: number; count: number; currencies: string[] }>;
  /**
   * Builds the frozen snapshot lines for an invoice from a SINGLE read: one line per approved
   * INSPECTOR_PAYOUT entry in the period, joined to appointment → property / branch / service type
   * / tenant (agency), plus the distinct currencies across those entries. Returning currencies here
   * lets the approval validate emptiness/currency against the exact rows being frozen (no TOCTOU
   * window between a separate aggregate check and the snapshot). Agency/branch are line-level only.
   * (spec 032)
   */
  findApprovedPayoutLinesForSnapshot(
    inspectorId: string,
    periodStart: Date,
    periodEnd: Date,
  ): Promise<{ lines: InvoiceSnapshotLine[]; currencies: string[] }>;
  sumRefundsByReferenceEntryId(referenceEntryId: string): Promise<number>;
  sumApprovedEntriesForTenantInPeriod(tenantId: string, periodStart: Date, periodEnd: Date): Promise<{
    totalDebit: number;
    totalRefund: number;
    totalAdjustment: number;
  }>;
  voidEntry(id: string, tenantId: string, voidedByUserId: string, voidedAt: Date, voidReason: string): Promise<void>;
}
