import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  UserRole,
  approveInspectorDocumentSchema,
  confirmInspectorDocumentSchema,
  inspectorDocumentReviewDetailResponseSchema,
  inspectorDocumentReviewQueueResponseSchema,
  inspectorDocumentSubmissionResultResponseSchema,
  listInspectorDocumentReviewQueueQuerySchema,
  listMyInspectorDocumentSubmissionsResponseSchema,
  presignInspectorDocumentResponseSchema,
  presignInspectorDocumentSchema,
  rejectInspectorDocumentSchema,
} from '@properfy/shared';
import { createAuthMiddleware } from '../../../shared/interfaces/auth-middleware';
import { requireRoles } from '../../../shared/interfaces/role-guard';
import { ForbiddenError } from '../../../shared/domain/errors';
import type { JwtService } from '../../auth/application/services/jwt.service';
import type { PresignInspectorDocumentUseCase } from '../application/use-cases/presign-inspector-document.use-case';
import type { ConfirmInspectorDocumentSubmissionUseCase } from '../application/use-cases/confirm-inspector-document-submission.use-case';
import type { ListMyInspectorDocumentSubmissionsUseCase } from '../application/use-cases/list-my-inspector-document-submissions.use-case';
import type { ListInspectorDocumentReviewQueueUseCase } from '../application/use-cases/list-inspector-document-review-queue.use-case';
import type { GetInspectorDocumentSubmissionUseCase } from '../application/use-cases/get-inspector-document-submission.use-case';
import type { ApproveInspectorDocumentSubmissionUseCase } from '../application/use-cases/approve-inspector-document-submission.use-case';
import type { RejectInspectorDocumentSubmissionUseCase } from '../application/use-cases/reject-inspector-document-submission.use-case';

export interface InspectorDocumentRouteContainer {
  presignInspectorDocumentUseCase: PresignInspectorDocumentUseCase;
  confirmInspectorDocumentSubmissionUseCase: ConfirmInspectorDocumentSubmissionUseCase;
  listMyInspectorDocumentSubmissionsUseCase: ListMyInspectorDocumentSubmissionsUseCase;
  listInspectorDocumentReviewQueueUseCase: ListInspectorDocumentReviewQueueUseCase;
  getInspectorDocumentSubmissionUseCase: GetInspectorDocumentSubmissionUseCase;
  approveInspectorDocumentSubmissionUseCase: ApproveInspectorDocumentSubmissionUseCase;
  rejectInspectorDocumentSubmissionUseCase: RejectInspectorDocumentSubmissionUseCase;
  jwtService: JwtService;
  tenantRepo: { findById(id: string): Promise<{ isActive(): boolean } | null> };
}

const submissionIdParam = z.object({ submissionId: z.string().uuid() });

/** INSP-only guard: 403 INSP_ONLY for any non-inspector (or an inspector without a profile id). */
function requireInspectorPrincipal(request: FastifyRequest): void {
  const actor = request.authContext;
  if (!actor || actor.role !== 'INSP' || !actor.inspectorId) {
    throw new ForbiddenError('INSP_ONLY', 'This endpoint is only accessible to inspectors');
  }
}

export async function registerInspectorDocumentRoutes(
  app: FastifyInstance,
  container: InspectorDocumentRouteContainer,
): Promise<void> {
  const authenticate = createAuthMiddleware(
    (token) => container.jwtService.verify(token),
    async (tenantId) => {
      const tenant = await container.tenantRepo.findById(tenantId);
      return tenant?.isActive() ?? false;
    },
  );
  const adminOnly = [authenticate, requireRoles([UserRole.AM, UserRole.OP])];

  // ── INSP self-service (/v1/inspectors/me/documents) ─────────────────────────

  app.post(
    '/v1/inspectors/me/documents/presign',
    {
      preHandler: authenticate,
      schema: {
        body: presignInspectorDocumentSchema,
        response: { 200: presignInspectorDocumentResponseSchema },
      },
    },
    async (request, reply) => {
      requireInspectorPrincipal(request);
      const result = await container.presignInspectorDocumentUseCase.execute({
        actor: request.authContext!,
        input: request.body as z.infer<typeof presignInspectorDocumentSchema>,
        requestId: request.id,
      });
      return reply.status(200).send(result);
    },
  );

  app.post(
    '/v1/inspectors/me/documents/confirm',
    {
      preHandler: authenticate,
      schema: {
        body: confirmInspectorDocumentSchema,
        response: { 200: inspectorDocumentSubmissionResultResponseSchema },
      },
    },
    async (request, reply) => {
      requireInspectorPrincipal(request);
      const body = request.body as z.infer<typeof confirmInspectorDocumentSchema>;
      const result = await container.confirmInspectorDocumentSubmissionUseCase.execute({
        actor: request.authContext!,
        submissionId: body.submissionId,
        requestId: request.id,
      });
      return reply.status(200).send(result);
    },
  );

  app.get(
    '/v1/inspectors/me/documents',
    {
      preHandler: authenticate,
      schema: { response: { 200: listMyInspectorDocumentSubmissionsResponseSchema } },
    },
    async (request, reply) => {
      requireInspectorPrincipal(request);
      const result = await container.listMyInspectorDocumentSubmissionsUseCase.execute({
        actor: request.authContext!,
      });
      return reply.status(200).send(result);
    },
  );

  // ── AM/OP review (/v1/inspector-documents) ──────────────────────────────────

  app.get(
    '/v1/inspector-documents',
    {
      preHandler: adminOnly,
      schema: {
        querystring: listInspectorDocumentReviewQueueQuerySchema,
        response: { 200: inspectorDocumentReviewQueueResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await container.listInspectorDocumentReviewQueueUseCase.execute({
        actor: request.authContext!,
        query: request.query as z.infer<typeof listInspectorDocumentReviewQueueQuerySchema>,
      });
      return reply.status(200).send(result);
    },
  );

  app.get(
    '/v1/inspector-documents/:submissionId',
    {
      preHandler: adminOnly,
      schema: {
        params: submissionIdParam,
        response: { 200: inspectorDocumentReviewDetailResponseSchema },
      },
    },
    async (request, reply) => {
      const { submissionId } = request.params as z.infer<typeof submissionIdParam>;
      const result = await container.getInspectorDocumentSubmissionUseCase.execute({
        actor: request.authContext!,
        submissionId,
      });
      return reply.status(200).send(result);
    },
  );

  app.post(
    '/v1/inspector-documents/:submissionId/approve',
    {
      preHandler: adminOnly,
      schema: {
        params: submissionIdParam,
        body: approveInspectorDocumentSchema,
        response: { 200: inspectorDocumentSubmissionResultResponseSchema },
      },
    },
    async (request, reply) => {
      const { submissionId } = request.params as z.infer<typeof submissionIdParam>;
      const result = await container.approveInspectorDocumentSubmissionUseCase.execute({
        actor: request.authContext!,
        submissionId,
        input: request.body as z.infer<typeof approveInspectorDocumentSchema>,
        requestId: request.id,
      });
      return reply.status(200).send(result);
    },
  );

  app.post(
    '/v1/inspector-documents/:submissionId/reject',
    {
      preHandler: adminOnly,
      schema: {
        params: submissionIdParam,
        body: rejectInspectorDocumentSchema,
        response: { 200: inspectorDocumentSubmissionResultResponseSchema },
      },
    },
    async (request, reply) => {
      const { submissionId } = request.params as z.infer<typeof submissionIdParam>;
      const result = await container.rejectInspectorDocumentSubmissionUseCase.execute({
        actor: request.authContext!,
        submissionId,
        input: request.body as z.infer<typeof rejectInspectorDocumentSchema>,
        requestId: request.id,
      });
      return reply.status(200).send(result);
    },
  );
}
