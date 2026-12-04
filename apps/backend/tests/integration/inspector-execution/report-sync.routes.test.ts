import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/main/server';
import { createMockContainer } from '../../helpers/mock-container';
import { ForbiddenError } from '../../../src/shared/domain/errors';

const mockListOps = vi.fn();
const mockClearOps = vi.fn();
const mockDeclare = vi.fn();
const mockClearInsp = vi.fn();
const mockListInsp = vi.fn();
const mockJwtVerify = vi.fn();
const mockTenantFindById = vi.fn();

vi.mock('../../../src/main/container', () => ({
  createContainer: () =>
    createMockContainer({
      reportSync: {
        listReportSyncPendingUseCase: { execute: mockListOps },
        clearReportSyncPendingUseCase: { execute: mockClearOps },
        jwtService: { verify: mockJwtVerify },
        tenantRepo: { findById: mockTenantFindById },
      },
      inspectorExecution: {
        declareReportSyncPendingUseCase: { execute: mockDeclare },
        clearReportSyncPendingUseCase: { execute: mockClearInsp },
        listInspectorReportSyncPendingUseCase: { execute: mockListInsp },
        jwtService: { verify: mockJwtVerify },
        tenantRepo: { findById: mockTenantFindById },
      },
    }),
}));

const amContext = { userId: 'am-1', tenantId: null, role: 'AM', branchId: null, inspectorId: null };
const inspContext = { userId: 'insp-1', tenantId: null, role: 'INSP', branchId: null, inspectorId: 'insp-1' };
const clContext = { userId: 'cl-1', tenantId: 'tenant-1', role: 'CL_ADMIN', branchId: null, inspectorId: null };

const APPT = '11111111-1111-4111-8111-111111111111';

const opsItem = {
  appointmentId: APPT,
  appointmentCode: 'INS-0042',
  agencyName: 'ABC Realty',
  inspectorId: '22222222-2222-4222-8222-222222222222',
  inspectorName: 'Jane Doe',
  propertyAddress: '123 Main St, Sydney NSW 2000',
  declaredAt: '2026-12-03T09:00:00.000Z',
  elapsedMinutes: 180,
};

let app: FastifyInstance;

beforeAll(async () => {
  process.env['NODE_ENV'] = 'test';
  process.env['CORS_ORIGIN'] = 'http://localhost:5173';
  app = await buildApp();
  await app.ready();
});
afterAll(async () => {
  await app.close();
});
beforeEach(() => {
  vi.clearAllMocks();
  mockTenantFindById.mockResolvedValue({ isActive: () => true });
});

describe('GET /v1/report-sync-pending (ops list)', () => {
  it('AM gets a 200 paginated envelope with no inspector coordinate key (§7.9)', async () => {
    mockJwtVerify.mockResolvedValueOnce(amContext);
    mockListOps.mockResolvedValueOnce({ items: [opsItem], total: 1, page: 1, pageSize: 20 });

    const res = await supertest(app.server)
      .get('/v1/report-sync-pending')
      .set('Authorization', 'Bearer valid-token');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.pagination.total).toBe(1);
    // No coordinate ever reaches the agency surface.
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toMatch(/latitude|longitude|"lat"|"lng"/i);
  });

  it('is 401 without a token', async () => {
    const res = await supertest(app.server).get('/v1/report-sync-pending');
    expect(res.status).toBe(401);
  });

  it('forbids a CL role (403) — the ops list is AM/OP-only', async () => {
    mockJwtVerify.mockResolvedValueOnce(clContext);
    mockListOps.mockRejectedValueOnce(
      new ForbiddenError('AUTH_FORBIDDEN', 'Not allowed'),
    );
    const res = await supertest(app.server)
      .get('/v1/report-sync-pending')
      .set('Authorization', 'Bearer valid-token');
    expect(res.status).toBe(403);
  });
});

describe('DELETE /v1/report-sync-pending/:appointmentId (ops clear)', () => {
  it('AM clears and gets the marker envelope', async () => {
    mockJwtVerify.mockResolvedValueOnce(amContext);
    mockClearOps.mockResolvedValueOnce({ appointmentId: APPT, reportSyncPending: null });
    const res = await supertest(app.server)
      .delete(`/v1/report-sync-pending/${APPT}`)
      .set('Authorization', 'Bearer valid-token');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ appointmentId: APPT, reportSyncPending: null });
    expect(mockClearOps).toHaveBeenCalledWith({ appointmentId: APPT, actor: amContext });
  });
});

describe('inspector report-sync routes', () => {
  it('POST declare returns the marker envelope', async () => {
    mockJwtVerify.mockResolvedValueOnce(inspContext);
    mockDeclare.mockResolvedValueOnce({ appointmentId: APPT, reportSyncPending: { declaredAt: '2026-12-03T09:00:00.000Z' } });
    const res = await supertest(app.server)
      .post(`/v1/inspector/appointments/${APPT}/report-sync-pending`)
      .set('Authorization', 'Bearer valid-token');
    expect(res.status).toBe(200);
    expect(res.body.data.reportSyncPending).toEqual({ declaredAt: '2026-12-03T09:00:00.000Z' });
  });

  it('DELETE clear returns a null marker', async () => {
    mockJwtVerify.mockResolvedValueOnce(inspContext);
    mockClearInsp.mockResolvedValueOnce({ appointmentId: APPT, reportSyncPending: null });
    const res = await supertest(app.server)
      .delete(`/v1/inspector/appointments/${APPT}/report-sync-pending`)
      .set('Authorization', 'Bearer valid-token');
    expect(res.status).toBe(200);
    expect(res.body.data.reportSyncPending).toBeNull();
  });

  it('GET own list returns items', async () => {
    mockJwtVerify.mockResolvedValueOnce(inspContext);
    mockListInsp.mockResolvedValueOnce({
      items: [{ appointmentId: APPT, appointmentCode: 'INS-0042', propertyAddress: '123 Main St', suburb: 'Sydney', declaredAt: '2026-12-03T09:00:00.000Z' }],
    });
    const res = await supertest(app.server)
      .get('/v1/inspector/report-sync-pending')
      .set('Authorization', 'Bearer valid-token');
    expect(res.status).toBe(200);
    expect(res.body.data.items).toHaveLength(1);
  });
});
