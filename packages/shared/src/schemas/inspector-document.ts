import { z } from 'zod';
import { civilDateSchema } from './civil-date';
import { inspectorDocumentKindEnum } from './inspector';
import { paginationSchema } from './pagination';
import { paginatedResponseSchema } from './responses';

/**
 * Inspector document upload (D-#27) request/response contracts.
 *
 * An inspector presigns + confirms a file for a document type; the confirmed
 * submission sits IN_REVIEW until an AM/OP approves (promotes it to the verified
 * columns) or rejects it with a reason. Document type reuses the existing
 * `inspectorDocumentKindEnum` (INSURANCE / POLICE_CHECK); expiry is a civil DATE.
 */

export const inspectorDocumentSubmissionStatusEnum = z.enum([
  'IN_REVIEW',
  'APPROVED',
  'REJECTED',
]);
export type InspectorDocumentSubmissionStatus = z.infer<
  typeof inspectorDocumentSubmissionStatusEnum
>;

// ─── INSP: presign ───────────────────────────────────────────────────────────

export const presignInspectorDocumentSchema = z.object({
  documentType: inspectorDocumentKindEnum,
  mimeType: z.string().min(1),
  fileName: z.string().min(1).max(255),
  /** Inspector-declared expiry (D5); the reviewer may correct it on approve. */
  declaredExpiresAt: civilDateSchema,
});
export type PresignInspectorDocumentInput = z.infer<typeof presignInspectorDocumentSchema>;

export const presignInspectorDocumentResponseSchema = z.object({
  submissionId: z.string().uuid(),
  uploadUrl: z.string(),
  storageKey: z.string(),
  expiresAt: z.string(),
});
export type PresignInspectorDocumentResponse = z.infer<
  typeof presignInspectorDocumentResponseSchema
>;

// --- INSP: confirm ---

export const confirmInspectorDocumentSchema = z.object({
  submissionId: z.string().uuid(),
});
export type ConfirmInspectorDocumentInput = z.infer<typeof confirmInspectorDocumentSchema>;

// ─── Submission summary (own list, confirm/approve/reject result) ─────────────

export const inspectorDocumentSubmissionSchema = z.object({
  id: z.string().uuid(),
  inspectorId: z.string().uuid(),
  documentType: inspectorDocumentKindEnum,
  status: inspectorDocumentSubmissionStatusEnum,
  fileName: z.string().nullable(),
  declaredExpiresAt: civilDateSchema,
  rejectedReason: z.string().nullable(),
  submittedAt: z.string(),
  reviewedAt: z.string().nullable(),
});
export type InspectorDocumentSubmissionSummary = z.infer<
  typeof inspectorDocumentSubmissionSchema
>;

export const listMyInspectorDocumentSubmissionsResponseSchema = z.object({
  submissions: z.array(inspectorDocumentSubmissionSchema),
});
export type ListMyInspectorDocumentSubmissionsResponse = z.infer<
  typeof listMyInspectorDocumentSubmissionsResponseSchema
>;

export const inspectorDocumentSubmissionResultResponseSchema = z.object({
  submission: inspectorDocumentSubmissionSchema,
});
export type InspectorDocumentSubmissionResultResponse = z.infer<
  typeof inspectorDocumentSubmissionResultResponseSchema
>;

// --- AM/OP: review queue ---

export const listInspectorDocumentReviewQueueQuerySchema = paginationSchema.extend({
  status: inspectorDocumentSubmissionStatusEnum.optional(),
  documentType: inspectorDocumentKindEnum.optional(),
  inspectorId: z.string().uuid().optional(),
});
export type ListInspectorDocumentReviewQueueQuery = z.infer<
  typeof listInspectorDocumentReviewQueueQuerySchema
>;

export const inspectorDocumentReviewItemSchema = z.object({
  id: z.string().uuid(),
  inspectorId: z.string().uuid(),
  inspectorName: z.string(),
  documentType: inspectorDocumentKindEnum,
  status: inspectorDocumentSubmissionStatusEnum,
  fileName: z.string().nullable(),
  declaredExpiresAt: civilDateSchema,
  rejectedReason: z.string().nullable(),
  submittedAt: z.string(),
  reviewedAt: z.string().nullable(),
  reviewedByUserId: z.string().uuid().nullable(),
});
export type InspectorDocumentReviewItem = z.infer<typeof inspectorDocumentReviewItemSchema>;

export const inspectorDocumentReviewQueueResponseSchema = paginatedResponseSchema(
  inspectorDocumentReviewItemSchema,
);
export type InspectorDocumentReviewQueueResponse = z.infer<
  typeof inspectorDocumentReviewQueueResponseSchema
>;

// ─── AM/OP: get one (with signed file URL) ─────────────────────────────────────

export const inspectorDocumentReviewDetailResponseSchema = z.object({
  submission: inspectorDocumentReviewItemSchema,
  downloadUrl: z.string(),
});
export type InspectorDocumentReviewDetailResponse = z.infer<
  typeof inspectorDocumentReviewDetailResponseSchema
>;

// ─── AM/OP: approve / reject ───────────────────────────────────────────────────

export const approveInspectorDocumentSchema = z.object({
  /** Optional reviewer correction of the declared expiry (D5). */
  correctedExpiresAt: civilDateSchema.optional(),
});
export type ApproveInspectorDocumentInput = z.infer<typeof approveInspectorDocumentSchema>;

export const rejectInspectorDocumentSchema = z.object({
  reason: z.string().trim().min(1).max(1000),
});
export type RejectInspectorDocumentInput = z.infer<typeof rejectInspectorDocumentSchema>;
