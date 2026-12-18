import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  createInspectorSchema,
  updateInspectorSchema,
  listInspectorsQuerySchema,
  createAvailabilitySlotSchema,
  updateAvailabilitySlotSchema,
  listAvailabilitySlotsQuerySchema,
  linkInspectorToUserSchema,
  deactivateSchema,
  resetUserPasswordSchema,
  inspectorResponseSchema,
  availabilitySlotResponseSchema,
  successResponseSchema,
  paginatedResponseSchema,
  inspectorSelfUpdateSchema,
  inspectorAppStateSchema,
  availabilityTemplateSchema,
  inspectorAvailabilityResponseSchema,
  inspectorSurveyItemSchema,
  paginationSchema,
  updateInspectorAlertThresholdsSchema,
  inspectorAlertThresholdsResponseSchema,
  MAIL_BOT_SCOPE,
} from '@properfy/shared';
import { createAuthMiddleware } from '../../../shared/interfaces/auth-middleware';
import { createApiKeyAuthMiddleware } from '../../../shared/interfaces/api-key-auth-middleware';
import { requireScopeIfMachine } from '../../../shared/interfaces/require-scope-if-machine';
import type { IApiKeyRepository } from '../../integration/domain/api-key';
import { ForbiddenError, ValidationError } from '../../../shared/domain/errors';
import { success, paginated } from '../../../shared/interfaces/response';
import type { CreateInspectorUseCase } from '../application/use-cases/create-inspector.use-case';
import type { GetInspectorUseCase } from '../application/use-cases/get-inspector.use-case';
import type { ListInspectorSurveysUseCase } from '../../satisfaction-survey/application/use-cases/list-inspector-surveys.use-case';
import type { ListInspectorsUseCase } from '../application/use-cases/list-inspectors.use-case';
import type { UpdateInspectorUseCase } from '../application/use-cases/update-inspector.use-case';
import type { CreateAvailabilitySlotUseCase } from '../application/use-cases/create-availability-slot.use-case';
import type { ListAvailabilitySlotsUseCase } from '../application/use-cases/list-availability-slots.use-case';
import type { UpdateAvailabilitySlotUseCase } from '../application/use-cases/update-availability-slot.use-case';
import type { LinkInspectorToUserUseCase } from '../application/use-cases/link-inspector-to-user.use-case';
import type { DeactivateInspectorUseCase } from '../application/use-cases/deactivate-inspector.use-case';
import type { ResetInspectorPasswordUseCase } from '../application/use-cases/reset-inspector-password.use-case';
import type { GenerateInspectorPhotoUploadUrlUseCase } from '../application/use-cases/generate-inspector-photo-upload-url.use-case';
import type { ConfirmInspectorPhotoUploadUseCase } from '../application/use-cases/confirm-inspector-photo-upload.use-case';
import type { UpdateInspectorSelfProfileUseCase } from '../application/use-cases/update-inspector-self-profile.use-case';
import type { RecordInspectorAppStateUseCase } from '../application/use-cases/record-inspector-app-state.use-case';
import type { GenerateInspectorDocumentUploadUrlUseCase } from '../application/use-cases/generate-inspector-document-upload-url.use-case';
import type { ConfirmInspectorDocumentUploadUseCase } from '../application/use-cases/confirm-inspector-document-upload.use-case';
import type { GetInspectorDocumentDownloadUrlUseCase } from '../application/use-cases/get-inspector-document-download-url.use-case';
import type { GetInspectorAvailabilityTemplateUseCase } from '../application/use-cases/get-inspector-availability-template.use-case';
import type { UpdateInspectorAvailabilityTemplateUseCase } from '../application/use-cases/update-inspector-availability-template.use-case';
import type { GetInspectorAvailabilityTemplateForOperatorUseCase } from '../application/use-cases/get-inspector-availability-template-for-operator.use-case';
import type { GetInspectorAlertThresholdsUseCase } from '../application/use-cases/get-inspector-alert-thresholds.use-case';
import type { UpdateInspectorAlertThresholdsUseCase } from '../application/use-cases/update-inspector-alert-thresholds.use-case';
import type { JwtService } from '../../auth/application/services/jwt.service';

export interface InspectorRouteContainer {
  createInspectorUseCase: CreateInspectorUseCase;
  getInspectorUseCase: GetInspectorUseCase;
  listInspectorsUseCase: ListInspectorsUseCase;
  listInspectorSurveysUseCase: ListInspectorSurveysUseCase;
  updateInspectorUseCase: UpdateInspectorUseCase;
  createAvailabilitySlotUseCase: CreateAvailabilitySlotUseCase;
  listAvailabilitySlotsUseCase: ListAvailabilitySlotsUseCase;
  updateAvailabilitySlotUseCase: UpdateAvailabilitySlotUseCase;
  linkInspectorToUserUseCase: LinkInspectorToUserUseCase;
  deactivateInspectorUseCase: DeactivateInspectorUseCase;
  resetInspectorPasswordUseCase: ResetInspectorPasswordUseCase;
  generateInspectorPhotoUploadUrlUseCase: GenerateInspectorPhotoUploadUrlUseCase;
  confirmInspectorPhotoUploadUseCase: ConfirmInspectorPhotoUploadUseCase;
  updateInspectorSelfProfileUseCase: UpdateInspectorSelfProfileUseCase;
  recordInspectorAppStateUseCase: RecordInspectorAppStateUseCase;
  generateInspectorDocumentUploadUrlUseCase: GenerateInspectorDocumentUploadUrlUseCase;
  confirmInspectorDocumentUploadUseCase: ConfirmInspectorDocumentUploadUseCase;
  getInspectorDocumentDownloadUrlUseCase: GetInspectorDocumentDownloadUrlUseCase;
  getInspectorAvailabilityTemplateUseCase: GetInspectorAvailabilityTemplateUseCase;
  updateInspectorAvailabilityTemplateUseCase: UpdateInspectorAvailabilityTemplateUseCase;
  getInspectorAvailabilityTemplateForOperatorUseCase: GetInspectorAvailabilityTemplateForOperatorUseCase;
  getInspectorAlertThresholdsUseCase: Pick<GetInspectorAlertThresholdsUseCase, 'execute'>;
  updateInspectorAlertThresholdsUseCase: Pick<UpdateInspectorAlertThresholdsUseCase, 'execute'>;
  jwtService: JwtService;
  tenantRepo: { findById(id: string): Promise<{ isActive(): boolean } | null> };
  slotRepo: { findByIdAny(id: string): Promise<{ inspectorId: string } | null> };
  /**
   * Enables the read-only machine (X-API-Key) principal on `GET
   * /v1/availability-slots` for the Mail Bot integration. Optional so JWT-only
   * route tests need not wire it; when absent the route stays JWT-only. Only
   * that one flat GET is opted in — every other inspector route stays JWT-only.
   */
  apiKeyRepo?: Pick<IApiKeyRepository, 'findByHash' | 'touchLastUsed'>;
}

const inspectorIdParam = z.object({ inspectorId: z.string().uuid() });
const slotIdParam = z.object({
  inspectorId: z.string().uuid(),
  slotId: z.string().uuid(),
});

function extractRegion(regionJson: Record<string, unknown> | null | undefined): string | null {
  if (!regionJson) return null;
  if (typeof regionJson['name'] === 'string') return regionJson['name'];
  return null;
}

export async function registerInspectorRoutes(
  app: FastifyInstance,
  container: InspectorRouteContainer,
): Promise<void> {
  const authenticate = createAuthMiddleware(
    (token) => container.jwtService.verify(token),
    async (tenantId) => {
      const tenant = await container.tenantRepo.findById(tenantId);
      return tenant?.isActive() ?? false;
    },
  );

  // The flat `GET /v1/availability-slots` read also accepts a scoped machine
  // (X-API-Key) principal (the Mail Bot integration); humans keep their JWT +
  // RBAC (the scope gate is a no-op for human principals). Confined to this one
  // route — every other inspector route stays JWT-only by construction.
  const machineReadAuth = container.apiKeyRepo
    ? [createApiKeyAuthMiddleware(container.apiKeyRepo, authenticate), requireScopeIfMachine(MAIL_BOT_SCOPE)]
    : authenticate;

  // POST /v1/inspectors
  app.post(
    '/v1/inspectors',
    { preHandler: authenticate, schema: { body: createInspectorSchema, response: { 201: successResponseSchema(inspectorResponseSchema) } } },
    async (request, reply) => {
      const parsed = createInspectorSchema.safeParse(request.body);
      if (!parsed.success)
        throw new ValidationError(
          'Request payload is invalid',
          parsed.error.errors,
        );
      const result = await container.createInspectorUseCase.execute({
        ...parsed.data,
        paymentSettings: parsed.data.paymentSettings,
        regions: parsed.data.regions,
        regionIds: parsed.data.regionIds,
        serviceTypes: parsed.data.serviceTypes,
        actor: request.authContext!,
      });
      return reply.status(201).send(success(result));
    },
  );

  // GET /v1/inspectors
  app.get(
    '/v1/inspectors',
    { preHandler: authenticate, schema: { querystring: listInspectorsQuerySchema, response: { 200: paginatedResponseSchema(inspectorResponseSchema) } } },
    async (request, reply) => {
      const parsed = listInspectorsQuerySchema.safeParse(request.query);
      if (!parsed.success)
        throw new ValidationError(
          'Invalid query parameters',
          parsed.error.errors,
        );
      const { page, pageSize, sortBy, sortOrder, ...filters } = parsed.data;
      const result = await container.listInspectorsUseCase.execute({
        filters,
        pagination: { page, pageSize, sortBy, sortOrder },
        actor: request.authContext!,
      });
      return reply
        .status(200)
        .send(paginated(result.data, result.total, page, pageSize));
    },
  );

  // GET /v1/inspectors/:inspectorId
  app.get(
    '/v1/inspectors/:inspectorId',
    { preHandler: authenticate, schema: { params: z.object({ inspectorId: z.string().uuid() }), response: { 200: successResponseSchema(inspectorResponseSchema) } } },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success)
        throw new ValidationError(
          'Invalid inspector ID',
          params.error.errors,
        );
      const result = await container.getInspectorUseCase.execute({
        inspectorId: params.data.inspectorId,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // GET /v1/inspectors/:inspectorId/surveys
  //
  // The guarded half of the rating feature: AM/OP see every response, an agency
  // sees only its own, and an inspector is refused outright — including for its
  // own id, so a rating can never be traced back to who gave it.
  app.get(
    '/v1/inspectors/:inspectorId/surveys',
    {
      preHandler: authenticate,
      schema: {
        params: z.object({ inspectorId: z.string().uuid() }),
        querystring: paginationSchema,
        response: { 200: paginatedResponseSchema(inspectorSurveyItemSchema) },
      },
    },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success) {
        throw new ValidationError('Invalid inspector ID', params.error.errors);
      }
      const query = paginationSchema.safeParse(request.query);
      if (!query.success) {
        throw new ValidationError('Invalid pagination parameters', query.error.errors);
      }

      const result = await container.listInspectorSurveysUseCase.execute({
        inspectorId: params.data.inspectorId,
        pagination: { page: query.data.page, pageSize: query.data.pageSize },
        actor: request.authContext!,
      });
      // paginated(), not success(): every other list route in this file uses the
      // { data, pagination } envelope, and usePaginatedQuery on the web side
      // reads exactly that shape.
      return reply
        .status(200)
        .send(paginated(result.data, result.total, result.page, result.pageSize));
    },
  );

  // PATCH /v1/inspectors/:inspectorId
  app.patch(
    '/v1/inspectors/:inspectorId',
    { preHandler: authenticate, schema: { params: z.object({ inspectorId: z.string().uuid() }), body: updateInspectorSchema, response: { 200: successResponseSchema(inspectorResponseSchema) } } },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success)
        throw new ValidationError(
          'Invalid inspector ID',
          params.error.errors,
        );
      const parsed = updateInspectorSchema.safeParse(request.body);
      if (!parsed.success)
        throw new ValidationError(
          'Request payload is invalid',
          parsed.error.errors,
        );
      const result = await container.updateInspectorUseCase.execute({
        inspectorId: params.data.inspectorId,
        data: {
          ...parsed.data,
          paymentSettings: parsed.data.paymentSettings,
          regions: parsed.data.regions,
          regionIds: parsed.data.regionIds,
          serviceTypes: parsed.data.serviceTypes,
        },
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // GET /v1/availability-slots — flat route (inspectorId optional query param)
  app.get(
    '/v1/availability-slots',
    {
      preHandler: machineReadAuth,
      schema: {
        querystring: listAvailabilitySlotsQuerySchema.extend({
          inspectorId: z.string().uuid().optional(),
        }),
        response: { 200: paginatedResponseSchema(availabilitySlotResponseSchema) },
      },
    },
    async (request, reply) => {
      const parsed = listAvailabilitySlotsQuerySchema.extend({
        inspectorId: z.string().uuid().optional(),
      }).safeParse(request.query);
      if (!parsed.success) {
        throw new ValidationError('Invalid query parameters', parsed.error.errors);
      }
      const { page, pageSize, sortBy, sortOrder, inspectorId: queryInspectorId, ...filters } = parsed.data;
      const actor = request.authContext!;

      // Inspectors are not tenant-scoped, so slot listing is internal-only:
      // AM/OP may query any inspector, INSP only themselves. Client-tenant
      // roles (CL_ADMIN/CL_USER) must not enumerate inspector schedules.
      let resolvedInspectorId: string | undefined;
      if (actor.role === 'INSP') {
        resolvedInspectorId = actor.inspectorId ?? undefined;
      } else if (actor.role === 'AM' || actor.role === 'OP') {
        resolvedInspectorId = queryInspectorId; // undefined = list all
      } else {
        throw new ForbiddenError('AUTH_FORBIDDEN', 'Insufficient permissions');
      }

      const result = await container.listAvailabilitySlotsUseCase.execute({
        inspectorId: resolvedInspectorId,
        filters,
        pagination: { page, pageSize, sortBy, sortOrder },
        actor,
      });
      const mapped = result.data.map((s) => ({
        id: s.id,
        inspectorId: s.inspectorId,
        inspectorName: s.inspectorName ?? null,
        date: s.date instanceof Date ? s.date.toISOString().slice(0, 10) : String(s.date),
        startTime: s.startTime,
        endTime: s.endTime,
        region: extractRegion(s.regionJson),
        regionJson: s.regionJson,
        capacity: s.capacity,
        bookedCount: 0,
        status: s.status,
        isOperatorOverride: s.isOperatorOverride,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
      }));
      return reply.status(200).send(paginated(mapped, result.total, page, pageSize));
    },
  );

  // POST /v1/availability-slots — flat route (inspectorId in body)
  app.post(
    '/v1/availability-slots',
    {
      preHandler: authenticate,
      schema: {
        body: createAvailabilitySlotSchema,
        response: { 201: successResponseSchema(availabilitySlotResponseSchema) },
      },
    },
    async (request, reply) => {
      const parsed = createAvailabilitySlotSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Request payload is invalid', parsed.error.errors);
      }
      const actor = request.authContext!;
      const { inspectorId: bodyInspectorId, date, startTime, endTime, region, regionJson, capacity } = parsed.data;

      let resolvedInspectorId: string;
      if (actor.role === 'INSP') {
        if (!actor.inspectorId) {
          throw new ValidationError('Inspector profile not linked to user account', []);
        }
        resolvedInspectorId = actor.inspectorId;
      } else {
        if (!bodyInspectorId) {
          throw new ValidationError('inspectorId is required', [{ path: ['inspectorId'], message: 'Required' }]);
        }
        resolvedInspectorId = bodyInspectorId;
      }

      // Derive regionJson from region string if provided
      const resolvedRegionJson = regionJson ?? (region ? { name: region } : undefined);

      const result = await container.createAvailabilitySlotUseCase.execute({
        inspectorId: resolvedInspectorId,
        date: new Date(date),
        startTime,
        endTime,
        regionJson: resolvedRegionJson,
        capacity,
        actor,
      });

      return reply.status(201).send(success({
        id: result.id,
        inspectorId: result.inspectorId,
        inspectorName: null,
        date: result.date instanceof Date ? result.date.toISOString().slice(0, 10) : String(result.date),
        startTime: result.startTime,
        endTime: result.endTime,
        region: extractRegion(result.regionJson),
        regionJson: result.regionJson,
        capacity: result.capacity,
        bookedCount: 0,
        status: result.status,
        isOperatorOverride: result.isOperatorOverride,
        createdAt: result.createdAt,
        updatedAt: result.createdAt,
      }));
    },
  );

  // PATCH /v1/availability-slots/:id — flat route (no inspectorId in path)
  app.patch(
    '/v1/availability-slots/:id',
    {
      preHandler: authenticate,
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: updateAvailabilitySlotSchema,
        response: { 200: successResponseSchema(availabilitySlotResponseSchema) },
      },
    },
    async (request, reply) => {
      const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
      if (!params.success) {
        throw new ValidationError('Invalid slot ID', params.error.errors);
      }
      const parsed = updateAvailabilitySlotSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Request payload is invalid', parsed.error.errors);
      }
      const actor = request.authContext!;
      const { id } = params.data;

      const slot = await container.slotRepo.findByIdAny(id);
      if (!slot) {
        const { NotFoundError } = await import('../../../shared/domain/errors');
        throw new NotFoundError('SLOT_NOT_FOUND', 'Availability slot not found');
      }

      const { date, startTime, endTime, region, regionJson, capacity, status } = parsed.data;
      const resolvedRegionJson = regionJson !== undefined
        ? regionJson
        : region !== undefined
          ? { name: region }
          : undefined;

      const updateData: Record<string, unknown> = {};
      if (date !== undefined) updateData.date = new Date(date);
      if (startTime !== undefined) updateData.startTime = startTime;
      if (endTime !== undefined) updateData.endTime = endTime;
      if (resolvedRegionJson !== undefined) updateData.regionJson = resolvedRegionJson;
      if (capacity !== undefined) updateData.capacity = capacity;
      if (status !== undefined) updateData.status = status;

      const result = await container.updateAvailabilitySlotUseCase.execute({
        inspectorId: slot.inspectorId,
        slotId: id,
        data: updateData as Parameters<typeof container.updateAvailabilitySlotUseCase.execute>[0]['data'],
        actor,
      });

      return reply.status(200).send(success({
        id: result.id,
        inspectorId: result.inspectorId,
        inspectorName: null,
        date: result.date instanceof Date ? result.date.toISOString().slice(0, 10) : String(result.date),
        startTime: result.startTime,
        endTime: result.endTime,
        region: extractRegion(result.regionJson),
        regionJson: result.regionJson,
        capacity: result.capacity,
        bookedCount: 0,
        status: result.status,
        isOperatorOverride: result.isOperatorOverride,
        createdAt: result.createdAt,
        updatedAt: result.updatedAt,
      }));
    },
  );

  // POST /v1/inspectors/:inspectorId/availability-slots
  app.post(
    '/v1/inspectors/:inspectorId/availability-slots',
    { preHandler: authenticate, schema: { params: z.object({ inspectorId: z.string().uuid() }), body: createAvailabilitySlotSchema, response: { 201: successResponseSchema(availabilitySlotResponseSchema) } } },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success)
        throw new ValidationError(
          'Invalid inspector ID',
          params.error.errors,
        );
      const parsed = createAvailabilitySlotSchema.safeParse(request.body);
      if (!parsed.success)
        throw new ValidationError(
          'Request payload is invalid',
          parsed.error.errors,
        );
      const result = await container.createAvailabilitySlotUseCase.execute({
        inspectorId: params.data.inspectorId,
        date: new Date(parsed.data.date),
        startTime: parsed.data.startTime,
        endTime: parsed.data.endTime,
        regionJson: parsed.data.regionJson,
        capacity: parsed.data.capacity,
        actor: request.authContext!,
      });
      return reply.status(201).send(success({
        id: result.id,
        inspectorId: result.inspectorId,
        inspectorName: null,
        date: result.date instanceof Date ? result.date.toISOString().slice(0, 10) : String(result.date),
        startTime: result.startTime,
        endTime: result.endTime,
        region: extractRegion(result.regionJson),
        regionJson: result.regionJson,
        capacity: result.capacity,
        bookedCount: 0,
        status: result.status,
        isOperatorOverride: result.isOperatorOverride,
        createdAt: result.createdAt,
        updatedAt: result.createdAt,
      }));
    },
  );

  // GET /v1/inspectors/:inspectorId/availability-slots
  app.get(
    '/v1/inspectors/:inspectorId/availability-slots',
    { preHandler: authenticate, schema: { params: z.object({ inspectorId: z.string().uuid() }), querystring: listAvailabilitySlotsQuerySchema, response: { 200: paginatedResponseSchema(availabilitySlotResponseSchema) } } },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success)
        throw new ValidationError(
          'Invalid inspector ID',
          params.error.errors,
        );
      const parsed = listAvailabilitySlotsQuerySchema.safeParse(
        request.query,
      );
      if (!parsed.success)
        throw new ValidationError(
          'Invalid query parameters',
          parsed.error.errors,
        );
      const { page, pageSize, sortBy, sortOrder, ...filters } = parsed.data;
      const result = await container.listAvailabilitySlotsUseCase.execute({
        inspectorId: params.data.inspectorId,
        filters,
        pagination: { page, pageSize, sortBy, sortOrder },
        actor: request.authContext!,
      });
      return reply
        .status(200)
        .send(paginated(result.data, result.total, page, pageSize));
    },
  );

  // PATCH /v1/inspectors/:inspectorId/availability-slots/:slotId
  app.patch(
    '/v1/inspectors/:inspectorId/availability-slots/:slotId',
    { preHandler: authenticate, schema: { params: z.object({ inspectorId: z.string().uuid(), slotId: z.string().uuid() }), body: updateAvailabilitySlotSchema, response: { 200: successResponseSchema(availabilitySlotResponseSchema) } } },
    async (request, reply) => {
      const params = slotIdParam.safeParse(request.params);
      if (!params.success)
        throw new ValidationError(
          'Invalid parameters',
          params.error.errors,
        );
      const parsed = updateAvailabilitySlotSchema.safeParse(request.body);
      if (!parsed.success)
        throw new ValidationError(
          'Request payload is invalid',
          parsed.error.errors,
        );
      const updateData: Record<string, unknown> = { ...parsed.data };
      if (parsed.data.date) {
        updateData.date = new Date(parsed.data.date);
      }
      const result = await container.updateAvailabilitySlotUseCase.execute({
        inspectorId: params.data.inspectorId,
        slotId: params.data.slotId,
        data: updateData as Parameters<
          typeof container.updateAvailabilitySlotUseCase.execute
        >[0]['data'],
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // POST /v1/inspectors/:inspectorId/link-user
  app.post(
    '/v1/inspectors/:inspectorId/link-user',
    { preHandler: authenticate, schema: { params: z.object({ inspectorId: z.string().uuid() }), body: linkInspectorToUserSchema } },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success)
        throw new ValidationError(
          'Invalid inspector ID',
          params.error.errors,
        );
      const parsed = linkInspectorToUserSchema.safeParse(request.body);
      if (!parsed.success)
        throw new ValidationError(
          'Request payload is invalid',
          parsed.error.errors,
        );
      await container.linkInspectorToUserUseCase.execute({
        inspectorId: params.data.inspectorId,
        userId: parsed.data.userId,
        actor: request.authContext!,
      });
      return reply.status(204).send();
    },
  );

  // POST /v1/inspectors/:inspectorId/deactivate
  app.post(
    '/v1/inspectors/:inspectorId/deactivate',
    { preHandler: authenticate, schema: { params: z.object({ inspectorId: z.string().uuid() }), body: deactivateSchema } },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success)
        throw new ValidationError(
          'Invalid inspector ID',
          params.error.errors,
        );
      const parsed = deactivateSchema.safeParse(request.body);
      if (!parsed.success)
        throw new ValidationError(
          'Request payload is invalid',
          parsed.error.errors,
        );
      const result = await container.deactivateInspectorUseCase.execute({
        inspectorId: params.data.inspectorId,
        reason: parsed.data.reason,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // POST /v1/inspectors/:inspectorId/reset-password — AM/OP set an inspector's password.
  // Inspector-scoped rather than reusing /v1/users/:userId/reset-password because
  // GET /v1/inspectors/:id is readable by CL_ADMIN/CL_USER, so exposing the linked
  // userId there would leak internal auth ids to tenant users.
  app.post(
    '/v1/inspectors/:inspectorId/reset-password',
    {
      preHandler: authenticate,
      schema: {
        params: z.object({ inspectorId: z.string().uuid() }),
        body: resetUserPasswordSchema,
        response: { 204: z.null() },
      },
    },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success)
        throw new ValidationError(
          'Invalid inspector ID',
          params.error.errors,
        );
      const parsed = resetUserPasswordSchema.safeParse(request.body);
      if (!parsed.success)
        throw new ValidationError(
          'Request payload is invalid',
          parsed.error.errors,
        );
      await container.resetInspectorPasswordUseCase.execute({
        inspectorId: params.data.inspectorId,
        newPassword: parsed.data.newPassword,
        actor: request.authContext!,
      });
      return reply.status(204).send();
    },
  );

  // Per-user rate limit for the AM/OP alert-thresholds config (D-R4). The key generator
  // runs before auth, so it verifies the JWT signature and keys on the authenticated
  // `userId` (IP fallback for a missing/invalid token) — keying on an unverified header
  // would let an attacker vary it to mint fresh buckets. Global per-IP limit still applies.
  const alertThresholdsRateLimit = {
    max: 30,
    timeWindow: '1 minute',
    keyGenerator: async (request: { headers: Record<string, unknown>; ip: string }) => {
      const header = request.headers.authorization;
      const value = Array.isArray(header) ? (header[0] as string) : (header as string | undefined);
      const token = value?.startsWith('Bearer ') ? value.slice(7).trim() : undefined;
      if (!token) return request.ip;
      try {
        const ctx = await container.jwtService.verify(token);
        return `u:${ctx.userId}`;
      } catch {
        return request.ip;
      }
    },
  };

  // GET /v1/inspectors/:inspectorId/alert-thresholds — AM/OP (F05-1, platform-scoped)
  app.get(
    '/v1/inspectors/:inspectorId/alert-thresholds',
    {
      preHandler: authenticate,
      config: { rateLimit: alertThresholdsRateLimit },
      schema: {
        params: z.object({ inspectorId: z.string().uuid() }),
        response: { 200: successResponseSchema(inspectorAlertThresholdsResponseSchema) },
      },
    },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success) throw new ValidationError('Invalid inspector ID', params.error.errors);
      const result = await container.getInspectorAlertThresholdsUseCase.execute({
        inspectorId: params.data.inspectorId,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // PUT /v1/inspectors/:inspectorId/alert-thresholds — AM/OP set/clear the override
  app.put(
    '/v1/inspectors/:inspectorId/alert-thresholds',
    {
      preHandler: authenticate,
      config: { rateLimit: alertThresholdsRateLimit },
      schema: {
        params: z.object({ inspectorId: z.string().uuid() }),
        body: updateInspectorAlertThresholdsSchema,
        response: { 200: successResponseSchema(inspectorAlertThresholdsResponseSchema) },
      },
    },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success) throw new ValidationError('Invalid inspector ID', params.error.errors);
      const parsed = updateInspectorAlertThresholdsSchema.safeParse(request.body);
      if (!parsed.success) throw new ValidationError('Request payload is invalid', parsed.error.errors);
      const result = await container.updateInspectorAlertThresholdsUseCase.execute({
        inspectorId: params.data.inspectorId,
        actor: request.authContext!,
        input: parsed.data,
      });
      return reply.status(200).send(success(result));
    },
  );

  // GET /v1/inspectors/me — INSP self-fetch
  app.get(
    '/v1/inspectors/me',
    { preHandler: authenticate },
    async (request, reply) => {
      const actor = request.authContext!;
      if (actor.role !== 'INSP' || !actor.inspectorId) {
        throw new ForbiddenError('INSP_ONLY', 'This endpoint is only accessible to inspectors');
      }
      const result = await container.getInspectorUseCase.execute({
        inspectorId: actor.inspectorId,
        actor,
      });
      return reply.status(200).send(success(result));
    },
  );

  // Per-user rate limit (L-F01-06). The global limiter is per IP, and several
  // inspectors can share an office IP. `hook: 'preHandler'` appends the limiter
  // after `authenticate` (also a preHandler), so the key sees `authContext`;
  // without it the key silently falls back to the IP. 10/min per user.
  const perUserRateLimit = {
    max: 10,
    timeWindow: '1 minute',
    hook: 'preHandler' as const,
    keyGenerator: (request: { authContext?: { userId?: string }; ip: string }) =>
      request.authContext?.userId ?? request.ip,
  };

  // PATCH /v1/inspectors/me — INSP self-update
  app.patch(
    '/v1/inspectors/me',
    {
      preHandler: authenticate,
      schema: { body: inspectorSelfUpdateSchema },
      config: { rateLimit: perUserRateLimit },
    },
    async (request, reply) => {
      const actor = request.authContext!;
      if (actor.role !== 'INSP' || !actor.inspectorId) {
        throw new ForbiddenError('INSP_ONLY', 'This endpoint is only accessible to inspectors');
      }
      const parsed = inspectorSelfUpdateSchema.safeParse(request.body);
      if (!parsed.success) throw new ValidationError('Request payload is invalid', parsed.error.errors);
      const result = await container.updateInspectorSelfProfileUseCase.execute({
        inspectorId: actor.inspectorId,
        data: parsed.data as Parameters<typeof container.updateInspectorSelfProfileUseCase.execute>[0]['data'],
        actor,
      });
      return reply.status(200).send(success(result));
    },
  );

  // POST /v1/inspectors/me/app-state — INSP app-state heartbeat (contract 00.10).
  // Static path: find-my-way gives it precedence over `/:inspectorId/...`.
  app.post(
    '/v1/inspectors/me/app-state',
    {
      preHandler: authenticate,
      schema: { body: inspectorAppStateSchema },
      config: { rateLimit: perUserRateLimit },
    },
    async (request, reply) => {
      const parsed = inspectorAppStateSchema.safeParse(request.body);
      if (!parsed.success) throw new ValidationError('Request payload is invalid', parsed.error.errors);
      await container.recordInspectorAppStateUseCase.execute({
        actor: request.authContext!,
        input: parsed.data,
        requestId: request.id,
      });
      return reply.status(204).send();
    },
  );

  // POST /v1/inspectors/:inspectorId/photo/presign
  app.post(
    '/v1/inspectors/:inspectorId/photo/presign',
    {
      preHandler: authenticate,
      schema: {
        params: inspectorIdParam,
        body: z.object({ mimeType: z.string().min(1) }),
        // Declared so the generated OpenAPI client types this 200 (PWA WI-15/#276);
        // must match exactly what the handler sends via success().
        response: {
          200: successResponseSchema(
            z.object({ uploadUrl: z.string(), storageKey: z.string(), expiresAt: z.string() }),
          ),
        },
      },
    },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success) throw new ValidationError('Invalid inspector ID', params.error.errors);
      const parsed = z.object({ mimeType: z.string().min(1) }).safeParse(request.body);
      if (!parsed.success) throw new ValidationError('Request payload is invalid', parsed.error.errors);
      const result = await container.generateInspectorPhotoUploadUrlUseCase.execute({
        inspectorId: params.data.inspectorId,
        mimeType: parsed.data.mimeType,
        actor: request.authContext!,
      });
      // UX-baseline cleanup: wrap in `success()` so the wire shape carries
      // the canonical `{ data }` envelope every other route uses.
      return reply.status(200).send(success(result));
    },
  );

  // POST /v1/inspectors/:inspectorId/photo/confirm
  app.post(
    '/v1/inspectors/:inspectorId/photo/confirm',
    {
      preHandler: authenticate,
      schema: {
        params: inspectorIdParam,
        body: z.object({ storageKey: z.string().min(1) }),
        // Declared so the generated OpenAPI client types this 200 (PWA WI-15/#276);
        // must match exactly what the handler sends via success().
        response: {
          200: successResponseSchema(z.object({ inspectorId: z.string() })),
        },
      },
    },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success) throw new ValidationError('Invalid inspector ID', params.error.errors);
      const parsed = z.object({ storageKey: z.string().min(1) }).safeParse(request.body);
      if (!parsed.success) throw new ValidationError('Request payload is invalid', parsed.error.errors);
      const result = await container.confirmInspectorPhotoUploadUseCase.execute({
        inspectorId: params.data.inspectorId,
        storageKey: parsed.data.storageKey,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // POST /v1/inspectors/:inspectorId/documents/presign
  app.post(
    '/v1/inspectors/:inspectorId/documents/presign',
    {
      preHandler: authenticate,
      schema: {
        params: inspectorIdParam,
        body: z.object({
          kind: z.enum(['INSURANCE', 'POLICE_CHECK']),
          mimeType: z.string().min(1),
          fileName: z.string().min(1).max(255),
        }),
      },
    },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success) throw new ValidationError('Invalid inspector ID', params.error.errors);
      const bodySchema = z.object({
        kind: z.enum(['INSURANCE', 'POLICE_CHECK']),
        mimeType: z.string().min(1),
        fileName: z.string().min(1).max(255),
      });
      const parsed = bodySchema.safeParse(request.body);
      if (!parsed.success) throw new ValidationError('Request payload is invalid', parsed.error.errors);
      const result = await container.generateInspectorDocumentUploadUrlUseCase.execute({
        inspectorId: params.data.inspectorId,
        kind: parsed.data.kind,
        mimeType: parsed.data.mimeType,
        fileName: parsed.data.fileName,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // POST /v1/inspectors/:inspectorId/documents/confirm
  app.post(
    '/v1/inspectors/:inspectorId/documents/confirm',
    {
      preHandler: authenticate,
      schema: {
        params: inspectorIdParam,
        body: z.object({
          kind: z.enum(['INSURANCE', 'POLICE_CHECK']),
          storageKey: z.string().min(1),
          fileName: z.string().min(1).max(255),
        }),
      },
    },
    async (request, reply) => {
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success) throw new ValidationError('Invalid inspector ID', params.error.errors);
      const bodySchema = z.object({
        kind: z.enum(['INSURANCE', 'POLICE_CHECK']),
        storageKey: z.string().min(1),
        fileName: z.string().min(1).max(255),
      });
      const parsed = bodySchema.safeParse(request.body);
      if (!parsed.success) throw new ValidationError('Request payload is invalid', parsed.error.errors);
      const result = await container.confirmInspectorDocumentUploadUseCase.execute({
        inspectorId: params.data.inspectorId,
        kind: parsed.data.kind,
        storageKey: parsed.data.storageKey,
        fileName: parsed.data.fileName,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // GET /v1/inspectors/:inspectorId/documents/:kind/download
  app.get(
    '/v1/inspectors/:inspectorId/documents/:kind/download',
    {
      preHandler: authenticate,
      schema: {
        params: z.object({
          inspectorId: z.string().uuid(),
          kind: z.enum(['INSURANCE', 'POLICE_CHECK']),
        }),
        response: {
          // UX-baseline cleanup: wrap in successResponseSchema so the
          // wire envelope matches every other route. `fastify-type-
          // provider-zod` strips fields outside the schema, so the
          // wrapper schema must encode the inner shape exactly.
          200: successResponseSchema(
            z.object({
              downloadUrl: z.string().url(),
              fileName: z.string().nullable(),
            }),
          ),
        },
      },
    },
    async (request, reply) => {
      const paramsSchema = z.object({
        inspectorId: z.string().uuid(),
        kind: z.enum(['INSURANCE', 'POLICE_CHECK']),
      });
      const params = paramsSchema.safeParse(request.params);
      if (!params.success) throw new ValidationError('Invalid params', params.error.errors);
      const result = await container.getInspectorDocumentDownloadUrlUseCase.execute({
        inspectorId: params.data.inspectorId,
        kind: params.data.kind,
        actor: request.authContext!,
      });
      return reply.status(200).send(success(result));
    },
  );

  // GET /v1/inspectors/me/availability-template
  app.get(
    '/v1/inspectors/me/availability-template',
    {
      preHandler: authenticate,
      schema: { response: { 200: successResponseSchema(inspectorAvailabilityResponseSchema) } },
    },
    async (request, reply) => {
      const ctx = request.authContext!;
      if (ctx.role !== 'INSP' || !ctx.inspectorId) {
        throw new ForbiddenError('FORBIDDEN', 'Only inspectors can access their availability template');
      }
      const result = await container.getInspectorAvailabilityTemplateUseCase.execute({
        inspectorId: ctx.inspectorId,
      });
      return reply.status(200).send(success(result));
    },
  );

  // PUT /v1/inspectors/me/availability-template
  app.put(
    '/v1/inspectors/me/availability-template',
    {
      preHandler: authenticate,
      schema: {
        body: z.object({ template: availabilityTemplateSchema }),
        response: { 200: successResponseSchema(inspectorAvailabilityResponseSchema) },
      },
    },
    async (request, reply) => {
      const ctx = request.authContext!;
      if (ctx.role !== 'INSP' || !ctx.inspectorId) {
        throw new ForbiddenError('FORBIDDEN', 'Only inspectors can update their availability template');
      }
      const body = request.body as { template: unknown };
      const result = await container.updateInspectorAvailabilityTemplateUseCase.execute({
        inspectorId: ctx.inspectorId,
        template: body.template,
        actorId: ctx.userId,
      });
      return reply.status(200).send(success(result));
    },
  );

  // GET /v1/inspectors/:inspectorId/availability-template — AM/OP only
  app.get(
    '/v1/inspectors/:inspectorId/availability-template',
    {
      preHandler: authenticate,
      schema: {
        params: inspectorIdParam,
        response: { 200: successResponseSchema(inspectorAvailabilityResponseSchema) },
      },
    },
    async (request, reply) => {
      const ctx = request.authContext!;
      const params = inspectorIdParam.safeParse(request.params);
      if (!params.success) throw new ValidationError('Invalid inspector ID', params.error.errors);
      const result = await container.getInspectorAvailabilityTemplateForOperatorUseCase.execute({
        inspectorId: params.data.inspectorId,
        actor: ctx,
      });
      return reply.status(200).send(success(result));
    },
  );
}
