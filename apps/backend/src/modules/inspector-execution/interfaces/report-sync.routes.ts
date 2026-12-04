import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  listReportSyncPendingQuerySchema,
  reportSyncPendingOpsItemSchema,
  reportSyncMarkerResponseSchema,
  successResponseSchema,
  paginatedResponseSchema,
} from '@properfy/shared';
import { createAuthMiddleware } from '../../../shared/interfaces/auth-middleware';
import { ValidationError } from '../../../shared/domain/errors';
import { success, paginated } from '../../../shared/interfaces/response';
import type { JwtService } from '../../auth/application/services/jwt.service';
import type { ListReportSyncPendingUseCase } from '../application/use-cases/list-report-sync-pending.use-case';
import type { ClearReportSyncPendingUseCase } from '../application/use-cases/clear-report-sync-pending.use-case';

export interface ReportSyncRouteContainer {
  listReportSyncPendingUseCase: Pick<ListReportSyncPendingUseCase, 'execute'>;
  clearReportSyncPendingUseCase: Pick<ClearReportSyncPendingUseCase, 'execute'>;
  jwtService: JwtService;
  tenantRepo: { findById(id: string): Promise<{ isActive(): boolean } | null> };
}

const appointmentIdParam = z.object({ appointmentId: z.string().uuid() });

/**
 * AM/OP ops surface for the external report "awaiting sync" state (#8, US2).
 *
 * - `GET /v1/report-sync-pending` — the additive, cross-tenant list of jobs awaiting
 *   sync (NEVER any inspector GPS, §7.9).
 * - `DELETE /v1/report-sync-pending/:appointmentId` — ops resolve (clear the marker).
 *
 * Both are platform-wide (AM/OP). The RBAC (`report_sync.view` / `report_sync.resolve`)
 * lives in the use cases; CL roles never reach these routes (the matrix excludes them,
 * and `assertRoles` 403s them).
 */
export async function registerReportSyncRoutes(
  app: FastifyInstance,
  container: ReportSyncRouteContainer,
): Promise<void> {
  const authenticate = createAuthMiddleware(
    (token) => container.jwtService.verify(token),
    async (tenantId) => {
      const tenant = await container.tenantRepo.findById(tenantId);
      return tenant?.isActive() ?? false;
    },
  );

  // GET /v1/report-sync-pending — paginated 200
  app.get(
    '/v1/report-sync-pending',
    {
      preHandler: authenticate,
      schema: {
        querystring: listReportSyncPendingQuerySchema,
        response: { 200: paginatedResponseSchema(reportSyncPendingOpsItemSchema) },
      },
    },
    async (request, reply) => {
      const parsed = listReportSyncPendingQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new ValidationError('Query parameters are invalid', parsed.error.errors);
      }
      const { page, pageSize } = parsed.data;
      const result = await container.listReportSyncPendingUseCase.execute({
        page,
        pageSize,
        actor: request.authContext!,
      });
      return reply.status(200).send(paginated(result.items, result.total, result.page, result.pageSize));
    },
  );

  // DELETE /v1/report-sync-pending/:appointmentId — ops resolve, 200
  app.delete(
    '/v1/report-sync-pending/:appointmentId',
    {
      preHandler: authenticate,
      schema: {
        params: appointmentIdParam,
        response: { 200: successResponseSchema(reportSyncMarkerResponseSchema) },
      },
    },
    async (request, reply) => {
      const params = appointmentIdParam.safeParse(request.params);
      if (!params.success) {
        throw new ValidationError('Invalid appointment ID', params.error.errors);
      }
      const result = await container.clearReportSyncPendingUseCase.execute({
        appointmentId: params.data.appointmentId,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );
}
