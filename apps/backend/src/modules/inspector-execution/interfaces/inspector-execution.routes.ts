import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  inspectorScheduleMonthQuerySchema,
  inspectorScheduleQuerySchema,
  startInspectionSchema,
  finishInspectionSchema,
  reopenExecutionSchema,
  cantDoRequestSchema,
  cantDoResponseSchema,
  lateNoticeRequestSchema,
  lateNoticeResponseSchema,
  inspectorScheduleResponseSchema,
  inspectorScheduleMonthItemSchema,
  inspectorScheduleMonthResponseSchema,
  finishInspectionResponseSchema,
  startInspectionResponseSchema,
  inspectorAppointmentDetailResponseSchema,
  successResponseSchema,
  listMarketplaceOffersQuerySchema,
  marketplaceOfferResponseSchema,
  paginatedResponseSchema,
  reportSyncMarkerResponseSchema,
  inspectorReportSyncPendingResponseSchema,
} from '@properfy/shared';
import { createAuthMiddleware } from '../../../shared/interfaces/auth-middleware';
import { ValidationError } from '../../../shared/domain/errors';
import { IdempotencyKeyMissingError } from '../domain/inspection-execution.errors';
import { success, paginated } from '../../../shared/interfaces/response';
import type { GetInspectorScheduleUseCase } from '../application/use-cases/get-inspector-schedule.use-case';
import type { GetAppointmentDetailUseCase } from '../application/use-cases/get-appointment-detail.use-case';
import type { StartInspectionUseCase } from '../application/use-cases/start-inspection.use-case';
import type { FinishInspectionUseCase } from '../application/use-cases/finish-inspection.use-case';
import type { ReopenExecutionUseCase } from '../application/use-cases/reopen-execution.use-case';
import type { ReportCantDoUseCase } from '../application/use-cases/report-cant-do.use-case';
import type { ReportLateNoticeUseCase } from '../application/use-cases/report-late-notice.use-case';
import type { DeclareReportSyncPendingUseCase } from '../application/use-cases/declare-report-sync-pending.use-case';
import type { ClearReportSyncPendingUseCase } from '../application/use-cases/clear-report-sync-pending.use-case';
import type { ListInspectorReportSyncPendingUseCase } from '../application/use-cases/list-inspector-report-sync-pending.use-case';
import type { GetMarketplaceOffersUseCase } from '../../service-group/application/use-cases/get-marketplace-offers.use-case';
import type { GetAvailablePeriodsUseCase } from '../../billing/application/use-cases/get-available-periods.use-case';
import type { GetInspectorEarningsSummaryUseCase } from '../../billing/application/use-cases/get-inspector-earnings-summary.use-case';
import type { PreviewInvoiceUseCase } from '../../billing/application/use-cases/preview-invoice.use-case';
import type { RequestInvoiceUseCase } from '../../billing/application/use-cases/request-invoice.use-case';
import type { JwtService } from '../../auth/application/services/jwt.service';
import {
  availablePeriodsQuerySchema,
  previewInvoiceQuerySchema,
  requestInvoiceSchema,
  availablePeriodsResponseSchema,
  invoicePreviewResponseSchema,
  requestInvoiceResponseSchema,
  inspectorEarningsSummaryQuerySchema,
  inspectorEarningsSummaryResponseSchema,
} from '@properfy/shared';

export interface InspectorExecutionRouteContainer {
  getInspectorScheduleUseCase: GetInspectorScheduleUseCase;
  getAppointmentDetailUseCase: GetAppointmentDetailUseCase;
  startInspectionUseCase: StartInspectionUseCase;
  finishInspectionUseCase: FinishInspectionUseCase;
  reopenExecutionUseCase: ReopenExecutionUseCase;
  reportCantDoUseCase: ReportCantDoUseCase;
  reportLateNoticeUseCase: ReportLateNoticeUseCase;
  declareReportSyncPendingUseCase: DeclareReportSyncPendingUseCase;
  clearReportSyncPendingUseCase: ClearReportSyncPendingUseCase;
  listInspectorReportSyncPendingUseCase: ListInspectorReportSyncPendingUseCase;
  getMarketplaceOffersUseCase: GetMarketplaceOffersUseCase;
  getAvailablePeriodsUseCase: GetAvailablePeriodsUseCase;
  getInspectorEarningsSummaryUseCase: GetInspectorEarningsSummaryUseCase;
  previewInvoiceUseCase: PreviewInvoiceUseCase;
  requestInvoiceUseCase: RequestInvoiceUseCase;
  jwtService: JwtService;
  tenantRepo: { findById(id: string): Promise<{ isActive(): boolean } | null> };
}

const appointmentIdParam = z.object({ appointmentId: z.string().uuid() });

export async function registerInspectorExecutionRoutes(
  app: FastifyInstance,
  container: InspectorExecutionRouteContainer,
): Promise<void> {
  const authenticate = createAuthMiddleware(
    (token) => container.jwtService.verify(token),
    async (tenantId) => {
      const tenant = await container.tenantRepo.findById(tenantId);
      return tenant?.isActive() ?? false;
    },
  );

  // GET /v1/inspector/schedule/month
  app.get(
    '/v1/inspector/schedule/month',
    {
      preHandler: authenticate,
      schema: {
        querystring: inspectorScheduleMonthQuerySchema,
        response: {
          200: successResponseSchema(inspectorScheduleMonthResponseSchema),
        },
      },
    },
    async (request, reply) => {
      const parsed = inspectorScheduleMonthQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new ValidationError('Invalid query parameters', parsed.error.errors);
      }
      const result = await container.getInspectorScheduleUseCase.executeMonth({
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // GET /v1/inspector/schedule
  app.get(
    '/v1/inspector/schedule',
    {
      preHandler: authenticate,
      schema: {
        querystring: inspectorScheduleQuerySchema,
        response: {
          200: z.union([
            successResponseSchema(inspectorScheduleResponseSchema),
            paginatedResponseSchema(inspectorScheduleMonthItemSchema),
          ]),
        },
      },
    },
    async (request, reply) => {
      const parsed = inspectorScheduleQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new ValidationError('Invalid query parameters', parsed.error.errors);
      }
      const result = await container.getInspectorScheduleUseCase.execute({
        ...parsed.data,
        actor: request.authContext!,
      });
      // Range mode returns { data, total, page, pageSize }; single-day returns { date, appointments }
      if ('total' in result) {
        return reply.status(200).send(paginated(result.data, result.total, result.page, result.pageSize));
      }
      return reply.status(200).send(success(result));
    },
  );

  // GET /v1/inspector/appointments/:appointmentId
  app.get(
    '/v1/inspector/appointments/:appointmentId',
    { preHandler: authenticate, schema: { params: z.object({ appointmentId: z.string().uuid() }), response: { 200: successResponseSchema(inspectorAppointmentDetailResponseSchema) } } },
    async (request, reply) => {
      const params = appointmentIdParam.safeParse(request.params);
      if (!params.success) {
        throw new ValidationError('Invalid appointment ID', params.error.errors);
      }
      const result = await container.getAppointmentDetailUseCase.execute({
        appointmentId: params.data.appointmentId,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // POST /v1/inspector/appointments/:appointmentId/start
  app.post(
    '/v1/inspector/appointments/:appointmentId/start',
    { preHandler: authenticate, schema: { params: z.object({ appointmentId: z.string().uuid() }), body: startInspectionSchema, response: { 201: successResponseSchema(startInspectionResponseSchema) } } },
    async (request, reply) => {
      const params = appointmentIdParam.safeParse(request.params);
      if (!params.success) {
        throw new ValidationError('Invalid appointment ID', params.error.errors);
      }
      const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
      if (!idempotencyKey) throw new IdempotencyKeyMissingError();

      const parsed = startInspectionSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Request payload is invalid', parsed.error.errors);
      }
      const result = await container.startInspectionUseCase.execute({
        appointmentId: params.data.appointmentId,
        ...parsed.data,
        idempotencyKey,
        actor: request.authContext!,
      });
      return reply.status(201).send(success(result));
    },
  );

  // POST /v1/inspector/appointments/:appointmentId/finish
  app.post(
    '/v1/inspector/appointments/:appointmentId/finish',
    { preHandler: authenticate, schema: { params: z.object({ appointmentId: z.string().uuid() }), body: finishInspectionSchema, response: { 200: successResponseSchema(finishInspectionResponseSchema) } } },
    async (request, reply) => {
      const params = appointmentIdParam.safeParse(request.params);
      if (!params.success) {
        throw new ValidationError('Invalid appointment ID', params.error.errors);
      }
      const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
      if (!idempotencyKey) throw new IdempotencyKeyMissingError();

      const parsed = finishInspectionSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Request payload is invalid', parsed.error.errors);
      }
      const result = await container.finishInspectionUseCase.execute({
        appointmentId: params.data.appointmentId,
        ...parsed.data,
        idempotencyKey,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // POST /v1/inspector/appointments/:appointmentId/cant-do
  app.post(
    '/v1/inspector/appointments/:appointmentId/cant-do',
    { preHandler: authenticate, schema: { params: z.object({ appointmentId: z.string().uuid() }), body: cantDoRequestSchema, response: { 200: successResponseSchema(cantDoResponseSchema) } } },
    async (request, reply) => {
      const params = appointmentIdParam.safeParse(request.params);
      if (!params.success) {
        throw new ValidationError('Invalid appointment ID', params.error.errors);
      }
      const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
      if (!idempotencyKey) throw new IdempotencyKeyMissingError();

      const parsed = cantDoRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Request payload is invalid', parsed.error.errors);
      }
      const result = await container.reportCantDoUseCase.execute({
        appointmentId: params.data.appointmentId,
        ...parsed.data,
        idempotencyKey,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // POST /v1/inspector/appointments/:appointmentId/late-notice
  app.post(
    '/v1/inspector/appointments/:appointmentId/late-notice',
    { preHandler: authenticate, schema: { params: z.object({ appointmentId: z.string().uuid() }), body: lateNoticeRequestSchema, response: { 201: successResponseSchema(lateNoticeResponseSchema) } } },
    async (request, reply) => {
      const params = appointmentIdParam.safeParse(request.params);
      if (!params.success) {
        throw new ValidationError('Invalid appointment ID', params.error.errors);
      }
      const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
      if (!idempotencyKey) throw new IdempotencyKeyMissingError();

      const parsed = lateNoticeRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Request payload is invalid', parsed.error.errors);
      }
      const result = await container.reportLateNoticeUseCase.execute({
        appointmentId: params.data.appointmentId,
        ...parsed.data,
        idempotencyKey,
        actor: request.authContext!,
      });
      return reply.status(201).send(success(result));
    },
  );

  // GET /v1/inspector/report-sync-pending — the inspector's own awaiting-sync jobs (#8).
  // Own-scope (actor.inspectorId). The Today "N reports awaiting sync" line links here.
  app.get(
    '/v1/inspector/report-sync-pending',
    {
      preHandler: authenticate,
      schema: { response: { 200: successResponseSchema(inspectorReportSyncPendingResponseSchema) } },
    },
    async (request, reply) => {
      const result = await container.listInspectorReportSyncPendingUseCase.execute({
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // POST /v1/inspector/appointments/:appointmentId/report-sync-pending — declare the
  // external report "not synced yet" (#8). Online-only, idempotent. Keeps the job DONE.
  app.post(
    '/v1/inspector/appointments/:appointmentId/report-sync-pending',
    {
      preHandler: authenticate,
      schema: {
        params: z.object({ appointmentId: z.string().uuid() }),
        response: { 200: successResponseSchema(reportSyncMarkerResponseSchema) },
      },
    },
    async (request, reply) => {
      const params = appointmentIdParam.safeParse(request.params);
      if (!params.success) {
        throw new ValidationError('Invalid appointment ID', params.error.errors);
      }
      const result = await container.declareReportSyncPendingUseCase.execute({
        appointmentId: params.data.appointmentId,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // DELETE /v1/inspector/appointments/:appointmentId/report-sync-pending — "Mark as
  // synced" (#8). Own-scope, online-only, idempotent.
  app.delete(
    '/v1/inspector/appointments/:appointmentId/report-sync-pending',
    {
      preHandler: authenticate,
      schema: {
        params: z.object({ appointmentId: z.string().uuid() }),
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

  // POST /v1/inspector/appointments/:appointmentId/execution/reopen
  app.post(
    '/v1/inspector/appointments/:appointmentId/execution/reopen',
    { preHandler: authenticate, schema: { params: z.object({ appointmentId: z.string().uuid() }), body: reopenExecutionSchema } },
    async (request, reply) => {
      const params = appointmentIdParam.safeParse(request.params);
      if (!params.success) {
        throw new ValidationError('Invalid appointment ID', params.error.errors);
      }
      const parsed = reopenExecutionSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Request payload is invalid', parsed.error.errors);
      }
      const result = await container.reopenExecutionUseCase.execute({
        appointmentId: params.data.appointmentId,
        reason: parsed.data.reason,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // GET /v1/inspector/offers — paginated 200
  app.get(
    '/v1/inspector/offers',
    {
      preHandler: authenticate,
      schema: {
        querystring: listMarketplaceOffersQuerySchema,
        response: { 200: paginatedResponseSchema(marketplaceOfferResponseSchema) },
      },
    },
    async (request, reply) => {
      const parsed = listMarketplaceOffersQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        throw new ValidationError('Invalid query parameters', parsed.error.errors);
      }
      const { page, pageSize, sortBy, sortOrder } = parsed.data;
      const result = await container.getMarketplaceOffersUseCase.execute({
        inspectorId: request.authContext!.inspectorId!,
        pagination: { page, pageSize, sortBy, sortOrder },
        actor: request.authContext!,
      });
      return reply.status(200).send(paginated(result.data, result.total, page, pageSize));
    },
  );

  // ─── Inspector Property Invoice request flow (spec 032) — INSP own-only ───
  // (The legacy free-form /v1/inspector/invoices/draft route was removed in favour of the
  // closed-period request flow below.)

  /**
   * Guards an INSP-only, must-be-linked route: sends the matching error response and returns null
   * when the actor is not a linked inspector, otherwise returns the inspector id. Keeps the three
   * invoice routes below thin and their authorization identical.
   */
  const requireLinkedInspector = (
    auth: { role: string; inspectorId: string | null },
    reply: FastifyReply,
    action: string,
  ): string | null => {
    if (auth.role !== 'INSP') {
      reply.status(403).send({ error: { code: 'FORBIDDEN', message: `Only inspectors can ${action}` } });
      return null;
    }
    if (!auth.inspectorId) {
      reply.status(400).send({ error: { code: 'INSPECTOR_NOT_LINKED', message: 'Inspector not linked to user account' } });
      return null;
    }
    return auth.inspectorId;
  };

  // GET /v1/inspector/invoices/available-periods — selectable closed periods for the inspector cycle
  app.get(
    '/v1/inspector/invoices/available-periods',
    { preHandler: authenticate, schema: { response: { 200: availablePeriodsResponseSchema } } },
    async (request, reply) => {
      const auth = request.authContext!;
      const inspectorId = requireLinkedInspector(auth, reply, 'list invoice periods');
      if (inspectorId === null) return reply;
      const parsed = availablePeriodsQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid query', details: parsed.error.errors } });
      }
      const result = await container.getAvailablePeriodsUseCase.execute({
        inspectorId,
        count: parsed.data.count,
      });
      return reply.status(200).send(result);
    },
  );

  // GET /v1/inspector/invoices/preview — live preview (count/total/currency) for a chosen period
  app.get(
    '/v1/inspector/invoices/preview',
    { preHandler: authenticate, schema: { response: { 200: invoicePreviewResponseSchema } } },
    async (request, reply) => {
      const auth = request.authContext!;
      const inspectorId = requireLinkedInspector(auth, reply, 'preview invoices');
      if (inspectorId === null) return reply;
      const parsed = previewInvoiceQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid query', details: parsed.error.errors } });
      }
      const result = await container.previewInvoiceUseCase.execute({
        inspectorId,
        periodStart: parsed.data.periodStart,
        periodEnd: parsed.data.periodEnd,
      });
      return reply.status(200).send(result);
    },
  );

  // POST /v1/inspector/invoices/request — confirm a request for a chosen closed period
  app.post(
    '/v1/inspector/invoices/request',
    { preHandler: authenticate, schema: { response: { 201: requestInvoiceResponseSchema } } },
    async (request, reply) => {
      const auth = request.authContext!;
      const inspectorId = requireLinkedInspector(auth, reply, 'request invoices');
      if (inspectorId === null) return reply;
      const parsed = requestInvoiceSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid request invoice payload', details: parsed.error.errors } });
      }
      const result = await container.requestInvoiceUseCase.execute({
        inspectorId,
        periodStart: parsed.data.periodStart,
        periodEnd: parsed.data.periodEnd,
      });
      return reply.status(201).send(result);
    },
  );

  // GET /v1/inspector/earnings/summary — own earnings totals + monthly series for the PWA
  app.get(
    '/v1/inspector/earnings/summary',
    { preHandler: authenticate, schema: { response: { 200: inspectorEarningsSummaryResponseSchema } } },
    async (request, reply) => {
      const auth = request.authContext!;
      const inspectorId = requireLinkedInspector(auth, reply, 'view earnings');
      if (inspectorId === null) return reply;
      const parsed = inspectorEarningsSummaryQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Invalid query', details: parsed.error.errors } });
      }
      const result = await container.getInspectorEarningsSummaryUseCase.execute({
        inspectorId,
        months: parsed.data.months,
      });
      return reply.status(200).send(result);
    },
  );
}
