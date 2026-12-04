import type { InspectorDocumentKind, InspectorDocumentSubmissionStatus } from '@properfy/shared';

/**
 * A row of `inspector_document_submissions`. `declaredExpiresAt` is a civil date
 * (YYYY-MM-DD) — the DATE column mapped to a wall-clock day, never an instant.
 */
export interface InspectorDocumentSubmissionRecord {
  id: string;
  inspectorId: string;
  documentType: InspectorDocumentKind;
  fileKey: string;
  fileName: string | null;
  sizeBytes: number | null;
  declaredExpiresAt: string;
  status: InspectorDocumentSubmissionStatus;
  rejectedReason: string | null;
  submittedAt: Date;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  confirmedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A review-queue row joined with the inspector's display name. */
export interface InspectorDocumentReviewRecord extends InspectorDocumentSubmissionRecord {
  inspectorName: string;
}

export interface CreatePendingSubmissionInput {
  id: string;
  inspectorId: string;
  documentType: InspectorDocumentKind;
  fileKey: string;
  fileName: string;
  declaredExpiresAt: string;
}

export interface ReviewQueueFilters {
  status?: InspectorDocumentSubmissionStatus;
  documentType?: InspectorDocumentKind;
  inspectorId?: string;
}

export interface ReviewQueuePage {
  page: number;
  pageSize: number;
  sortOrder: 'asc' | 'desc';
}

/** A minimal transaction handle (Prisma.TransactionClient), passed opaquely. */
export type InspectorDocumentTx = unknown;

export interface IInspectorDocumentSubmissionRepository {
  /** Insert a presigned, not-yet-confirmed submission (confirmed_at NULL). */
  createPending(input: CreatePendingSubmissionInput): Promise<InspectorDocumentSubmissionRecord>;

  findById(id: string): Promise<InspectorDocumentSubmissionRecord | null>;

  /** The review-queue item joined with the inspector name (null if absent). */
  findReviewById(id: string): Promise<InspectorDocumentReviewRecord | null>;

  /**
   * The single CONFIRMED, IN_REVIEW submission for (inspector, type), if any —
   * the one a new confirmation replaces (D7). Excludes the given submissionId.
   */
  findConfirmedInReview(
    inspectorId: string,
    documentType: InspectorDocumentKind,
    excludeSubmissionId: string,
    tx?: InspectorDocumentTx,
  ): Promise<InspectorDocumentSubmissionRecord | null>;

  /** True when a confirmed IN_REVIEW submission exists for (inspector, type). */
  hasConfirmedInReview(
    inspectorId: string,
    documentType: InspectorDocumentKind,
  ): Promise<boolean>;

  /** Stamp confirmed_at + size on a pending row (the submission becomes visible to review). */
  markConfirmed(
    id: string,
    data: { sizeBytes: number; confirmedAt: Date },
    tx?: InspectorDocumentTx,
  ): Promise<InspectorDocumentSubmissionRecord>;

  /** Hard-delete a row (superseded-pending replacement, or orphan sweep). */
  deleteById(id: string, tx?: InspectorDocumentTx): Promise<void>;

  listByInspector(inspectorId: string): Promise<InspectorDocumentSubmissionRecord[]>;

  findReviewQueue(
    filters: ReviewQueueFilters,
    page: ReviewQueuePage,
  ): Promise<{ items: InspectorDocumentReviewRecord[]; total: number }>;

  /**
   * CAS transition out of IN_REVIEW (FR-006). Updates ONLY when the row is still
   * IN_REVIEW and confirmed; returns true iff exactly one row changed. A false
   * means another reviewer already decided it (no double promotion).
   */
  markReviewedIfInReview(
    id: string,
    data: {
      status: Extract<InspectorDocumentSubmissionStatus, 'APPROVED' | 'REJECTED'>;
      reviewedByUserId: string;
      reviewedAt: Date;
      rejectedReason: string | null;
    },
    tx?: InspectorDocumentTx,
  ): Promise<boolean>;

  /** Orphaned presigns: confirmed_at IS NULL older than the cutoff (for cleanup). */
  findUnconfirmedOlderThan(
    cutoff: Date,
    limit: number,
  ): Promise<InspectorDocumentSubmissionRecord[]>;
}

/** The marker that makes the expiry reminder one-per-cycle (D6), across channels. */
export interface IInspectorDocumentExpiryReminderRepository {
  /** True iff a reminder was already recorded for (inspector, type, expiresAt). */
  wasReminded(
    inspectorId: string,
    documentType: InspectorDocumentKind,
    expiresAt: string,
  ): Promise<boolean>;

  /**
   * Record the reminder marker. Returns true iff it was newly inserted (false on
   * a unique-constraint race) so only the first caller sends the notice.
   */
  recordReminder(
    inspectorId: string,
    documentType: InspectorDocumentKind,
    expiresAt: string,
  ): Promise<boolean>;
}
