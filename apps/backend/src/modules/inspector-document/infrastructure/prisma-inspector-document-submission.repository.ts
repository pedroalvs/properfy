import type { PrismaClient } from '@prisma/client';
import type { InspectorDocumentKind } from '@properfy/shared';
import { civilDateToDbDate } from '../application/mappers';
import type {
  CreatePendingSubmissionInput,
  IInspectorDocumentSubmissionRepository,
  InspectorDocumentReviewRecord,
  InspectorDocumentSubmissionRecord,
  InspectorDocumentTx,
  ReviewQueueFilters,
  ReviewQueuePage,
} from '../domain/inspector-document-submission.repository';

type Db = Pick<PrismaClient, 'inspectorDocumentSubmission'>;

interface SubmissionRow {
  id: string;
  inspector_id: string;
  document_type: InspectorDocumentKind;
  file_key: string;
  file_name: string | null;
  size_bytes: bigint | null;
  declared_expires_at: Date;
  status: 'IN_REVIEW' | 'APPROVED' | 'REJECTED';
  rejected_reason: string | null;
  submitted_at: Date;
  reviewed_by_user_id: string | null;
  reviewed_at: Date | null;
  confirmed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

function toCivil(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toRecord(row: SubmissionRow): InspectorDocumentSubmissionRecord {
  return {
    id: row.id,
    inspectorId: row.inspector_id,
    documentType: row.document_type,
    fileKey: row.file_key,
    fileName: row.file_name,
    sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
    declaredExpiresAt: toCivil(row.declared_expires_at),
    status: row.status,
    rejectedReason: row.rejected_reason,
    submittedAt: row.submitted_at,
    reviewedByUserId: row.reviewed_by_user_id,
    reviewedAt: row.reviewed_at,
    confirmedAt: row.confirmed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class PrismaInspectorDocumentSubmissionRepository
  implements IInspectorDocumentSubmissionRepository
{
  constructor(private readonly prisma: PrismaClient) {}

  private db(tx?: InspectorDocumentTx): Db {
    return (tx as PrismaClient | undefined) ?? this.prisma;
  }

  async createPending(
    input: CreatePendingSubmissionInput,
  ): Promise<InspectorDocumentSubmissionRecord> {
    const row = (await this.prisma.inspectorDocumentSubmission.create({
      data: {
        id: input.id,
        inspector_id: input.inspectorId,
        document_type: input.documentType,
        file_key: input.fileKey,
        file_name: input.fileName,
        declared_expires_at: civilDateToDbDate(input.declaredExpiresAt),
        status: 'IN_REVIEW',
      },
    })) as unknown as SubmissionRow;
    return toRecord(row);
  }

  async findById(id: string): Promise<InspectorDocumentSubmissionRecord | null> {
    const row = (await this.prisma.inspectorDocumentSubmission.findUnique({
      where: { id },
    })) as unknown as SubmissionRow | null;
    return row ? toRecord(row) : null;
  }

  async findReviewById(id: string): Promise<InspectorDocumentReviewRecord | null> {
    const row = (await this.prisma.inspectorDocumentSubmission.findUnique({
      where: { id },
      include: { inspector: { select: { name: true, full_name: true } } },
    })) as unknown as (SubmissionRow & {
      inspector: { name: string; full_name: string | null } | null;
    }) | null;
    if (!row) return null;
    return {
      ...toRecord(row),
      inspectorName: row.inspector?.full_name ?? row.inspector?.name ?? 'Unknown',
    };
  }

  async findConfirmedInReview(
    inspectorId: string,
    documentType: InspectorDocumentKind,
    excludeSubmissionId: string,
    tx?: InspectorDocumentTx,
  ): Promise<InspectorDocumentSubmissionRecord | null> {
    const row = (await this.db(tx).inspectorDocumentSubmission.findFirst({
      where: {
        inspector_id: inspectorId,
        document_type: documentType,
        status: 'IN_REVIEW',
        confirmed_at: { not: null },
        id: { not: excludeSubmissionId },
      },
    })) as unknown as SubmissionRow | null;
    return row ? toRecord(row) : null;
  }

  async hasConfirmedInReview(
    inspectorId: string,
    documentType: InspectorDocumentKind,
  ): Promise<boolean> {
    const count = await this.prisma.inspectorDocumentSubmission.count({
      where: {
        inspector_id: inspectorId,
        document_type: documentType,
        status: 'IN_REVIEW',
        confirmed_at: { not: null },
      },
    });
    return count > 0;
  }

  async markConfirmed(
    id: string,
    data: { sizeBytes: number; confirmedAt: Date },
    tx?: InspectorDocumentTx,
  ): Promise<InspectorDocumentSubmissionRecord> {
    const row = (await this.db(tx).inspectorDocumentSubmission.update({
      where: { id },
      data: { size_bytes: BigInt(data.sizeBytes), confirmed_at: data.confirmedAt },
    })) as unknown as SubmissionRow;
    return toRecord(row);
  }

  async deleteById(id: string, tx?: InspectorDocumentTx): Promise<void> {
    await this.db(tx).inspectorDocumentSubmission.deleteMany({ where: { id } });
  }

  async listByInspector(inspectorId: string): Promise<InspectorDocumentSubmissionRecord[]> {
    const rows = (await this.prisma.inspectorDocumentSubmission.findMany({
      where: { inspector_id: inspectorId },
      orderBy: { submitted_at: 'desc' },
    })) as unknown as SubmissionRow[];
    return rows.map(toRecord);
  }

  async findReviewQueue(
    filters: ReviewQueueFilters,
    page: ReviewQueuePage,
  ): Promise<{ items: InspectorDocumentReviewRecord[]; total: number }> {
    const where = {
      confirmed_at: { not: null },
      status: filters.status,
      document_type: filters.documentType,
      inspector_id: filters.inspectorId,
      // A deactivated (soft-deleted) inspector drops out of the active queue.
      inspector: { deleted_at: null },
    };
    const [rows, total] = await Promise.all([
      this.prisma.inspectorDocumentSubmission.findMany({
        where,
        include: { inspector: { select: { name: true, full_name: true } } },
        orderBy: { submitted_at: page.sortOrder },
        skip: (page.page - 1) * page.pageSize,
        take: page.pageSize,
      }),
      this.prisma.inspectorDocumentSubmission.count({ where }),
    ]);
    const items = (rows as unknown as (SubmissionRow & {
      inspector: { name: string; full_name: string | null } | null;
    })[]).map((row) => ({
      ...toRecord(row),
      inspectorName: row.inspector?.full_name ?? row.inspector?.name ?? 'Unknown',
    }));
    return { items, total };
  }

  async markReviewedIfInReview(
    id: string,
    data: {
      status: 'APPROVED' | 'REJECTED';
      reviewedByUserId: string;
      reviewedAt: Date;
      rejectedReason: string | null;
    },
    tx?: InspectorDocumentTx,
  ): Promise<boolean> {
    const { count } = await this.db(tx).inspectorDocumentSubmission.updateMany({
      where: { id, status: 'IN_REVIEW', confirmed_at: { not: null } },
      data: {
        status: data.status,
        reviewed_by_user_id: data.reviewedByUserId,
        reviewed_at: data.reviewedAt,
        rejected_reason: data.rejectedReason,
      },
    });
    return count === 1;
  }

  async findUnconfirmedOlderThan(
    cutoff: Date,
    limit: number,
  ): Promise<InspectorDocumentSubmissionRecord[]> {
    const rows = (await this.prisma.inspectorDocumentSubmission.findMany({
      where: { confirmed_at: null, created_at: { lt: cutoff } },
      orderBy: { created_at: 'asc' },
      take: limit,
    })) as unknown as SubmissionRow[];
    return rows.map(toRecord);
  }
}
