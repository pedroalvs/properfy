/**
 * Inspector document submission (D-#27) against a real PostgreSQL database:
 * the migration applies (harness runs `prisma migrate deploy`), the D7 partial
 * unique index enforces one confirmed pending per (inspector, type), approve
 * promotes the verified columns atomically with a CAS that prevents double
 * promotion, and the review queue / own-list are scoped correctly (soft-deleted
 * inspectors excluded; an inspector sees only their own).
 *
 * Requires Docker (testcontainers). Run via: `pnpm --filter backend test:integration:db`
 */

import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@properfy/shared';
import { setupDbHarness, teardownDbHarness, type DbHarness } from './harness';
import { PrismaInspectorDocumentSubmissionRepository } from '../../../src/modules/inspector-document/infrastructure/prisma-inspector-document-submission.repository';
import { PrismaInspectorRepository } from '../../../src/modules/inspector/infrastructure/prisma-inspector.repository';
import { ApproveInspectorDocumentSubmissionUseCase } from '../../../src/modules/inspector-document/application/use-cases/approve-inspector-document-submission.use-case';
import { AuthorizationService } from '../../../src/shared/domain/authorization.service';

let harness: DbHarness | undefined;
let prisma: PrismaClient;
let repo: PrismaInspectorDocumentSubmissionRepository;
let inspectorRepo: PrismaInspectorRepository;
let approve: ApproveInspectorDocumentSubmissionUseCase;
let reviewer: AuthContext;

const rnd = (): string => Math.random().toString(36).slice(2, 10);
const silentAudit = { log: vi.fn() } as never;

async function createInspector(opts: { deleted?: boolean } = {}): Promise<string> {
  const insp = await prisma.inspector.create({
    data: {
      name: `Insp ${rnd()}`,
      email: `insp-${rnd()}@test.local`,
      status: 'ACTIVE',
      deleted_at: opts.deleted ? new Date() : null,
    },
  });
  return insp.id;
}

async function createConfirmedSubmission(
  inspectorId: string,
  documentType: 'INSURANCE' | 'POLICE_CHECK',
  declaredExpiresAt = '2027-01-01',
): Promise<string> {
  const id = randomUUID();
  await repo.createPending({
    id,
    inspectorId,
    documentType,
    fileKey: `inspector-documents/${inspectorId}/${documentType.toLowerCase()}/${id}.pdf`,
    fileName: 'cert.pdf',
    declaredExpiresAt,
  });
  await repo.markConfirmed(id, { sizeBytes: 2048, confirmedAt: new Date() });
  return id;
}

beforeAll(async () => {
  harness = await setupDbHarness();
  prisma = harness.prisma;
  repo = new PrismaInspectorDocumentSubmissionRepository(prisma);
  inspectorRepo = new PrismaInspectorRepository(prisma);
  approve = new ApproveInspectorDocumentSubmissionUseCase(
    prisma,
    repo,
    inspectorRepo,
    new AuthorizationService(silentAudit),
    silentAudit,
  );

  const tenant = await prisma.tenant.create({ data: { name: `Agency ${rnd()}`, legal_name: `Agency ${rnd()} Pty`, status: 'ACTIVE' } });
  const user = await prisma.user.create({
    data: {
      tenant_id: tenant.id, role: 'OP', name: 'Reviewer',
      email: `rev-${rnd()}@test.local`, password_hash: '$2a$10$fakehashfakehashfakehashfakehashfake', status: 'ACTIVE',
    },
  });
  reviewer = { userId: user.id, tenantId: tenant.id, role: 'OP', branchId: null, inspectorId: null };
}, 120_000);

afterAll(async () => {
  await teardownDbHarness(harness);
});

describe('inspector document submission (real DB)', () => {
  it('approve promotes the verified columns atomically and a second approve is a CAS no-op (no double promotion)', async () => {
    const inspectorId = await createInspector();
    const submissionId = await createConfirmedSubmission(inspectorId, 'INSURANCE', '2027-03-15');

    const result = await approve.execute({ actor: reviewer, submissionId, input: {} });
    expect(result.submission.status).toBe('APPROVED');

    const inspector = await prisma.inspector.findUnique({ where: { id: inspectorId } });
    expect(inspector?.insurance_file_key).toBe(
      `inspector-documents/${inspectorId}/insurance/${submissionId}.pdf`,
    );
    expect(inspector?.insurance_expires_at?.toISOString().slice(0, 10)).toBe('2027-03-15');

    // CAS: the submission is APPROVED now — the conditional update matches 0 rows.
    const secondCas = await repo.markReviewedIfInReview(
      submissionId,
      { status: 'APPROVED', reviewedByUserId: reviewer.userId, reviewedAt: new Date(), rejectedReason: null },
    );
    expect(secondCas).toBe(false);
  });

  it('honours a reviewer-corrected expiry (D5)', async () => {
    const inspectorId = await createInspector();
    const submissionId = await createConfirmedSubmission(inspectorId, 'POLICE_CHECK', '2027-01-01');

    await approve.execute({ actor: reviewer, submissionId, input: { correctedExpiresAt: '2028-02-29' } });

    const inspector = await prisma.inspector.findUnique({ where: { id: inspectorId } });
    expect(inspector?.police_check_expires_at?.toISOString().slice(0, 10)).toBe('2028-02-29');
    expect(inspector?.police_check_file_key).toContain(`/police_check/${submissionId}.pdf`);
  });

  it('D7: the partial unique index rejects a second confirmed pending of the same type', async () => {
    const inspectorId = await createInspector();
    await createConfirmedSubmission(inspectorId, 'INSURANCE');

    // A second confirmed IN_REVIEW row for the same (inspector, INSURANCE) violates
    // inspector_document_submissions_one_pending_per_type.
    const secondId = randomUUID();
    await repo.createPending({
      id: secondId,
      inspectorId,
      documentType: 'INSURANCE',
      fileKey: `inspector-documents/${inspectorId}/insurance/${secondId}.pdf`,
      fileName: 'second.pdf',
      declaredExpiresAt: '2027-05-05',
    });
    await expect(
      repo.markConfirmed(secondId, { sizeBytes: 1, confirmedAt: new Date() }),
    ).rejects.toThrow();
  });

  it('review queue excludes soft-deleted inspectors; own-list is scoped to one inspector', async () => {
    const activeInspector = await createInspector();
    const deletedInspector = await createInspector({ deleted: true });
    const activeSub = await createConfirmedSubmission(activeInspector, 'INSURANCE');
    await createConfirmedSubmission(deletedInspector, 'INSURANCE');

    const queue = await repo.findReviewQueue(
      { status: 'IN_REVIEW' },
      { page: 1, pageSize: 100, sortOrder: 'desc' },
    );
    const queuedInspectorIds = queue.items.map((i) => i.inspectorId);
    expect(queuedInspectorIds).toContain(activeInspector);
    expect(queuedInspectorIds).not.toContain(deletedInspector);

    const own = await repo.listByInspector(activeInspector);
    expect(own.every((s) => s.inspectorId === activeInspector)).toBe(true);
    expect(own.map((s) => s.id)).toContain(activeSub);
  });
});
