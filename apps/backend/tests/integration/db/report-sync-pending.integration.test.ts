/**
 * External report "awaiting sync" tracked state (#8), proven against a real Postgres
 * database. Covers the invariants a unit test with a mocked repo cannot:
 *
 *  - declare/clear are idempotent via CAS `updateMany` (count-gated), and a re-declare
 *    re-opens a fresh episode (resets cleared_* and alerted_at);
 *  - the QA sweep marks a job alerted exactly once (optimistic claim);
 *  - subject isolation (§7/§7.9): `listAwaitingSyncForInspector` returns ONLY that
 *    inspector's rows — one inspector never reads another subject's awaiting jobs — and
 *    the ops/inspector reader rows carry no inspector coordinate field;
 *  - `findStuckAwaitingSync` returns only rows past the cutoff and not yet alerted.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { setupDbHarness, teardownDbHarness, type DbHarness } from './harness';
import { PrismaInspectionExecutionRepository } from '../../../src/modules/inspector-execution/infrastructure/prisma-inspection-execution.repository';
import { PrismaReportSyncReader } from '../../../src/modules/inspector-execution/infrastructure/prisma-report-sync.reader';

interface Agency {
  tenantId: string;
  branchId: string;
  userId: string;
  propertyId: string;
  serviceTypeId: string;
  inspectorId: string;
}

async function seedAgency(prisma: PrismaClient, label: string): Promise<Agency> {
  const suffix = `${label}-${Math.random().toString(36).slice(2, 8)}`;
  const tenant = await prisma.tenant.create({
    data: {
      name: `Agency ${suffix}`,
      legal_name: `Agency LLC ${suffix}`,
      status: 'ACTIVE',
      appointment_code_prefix: label.slice(0, 3).toUpperCase(),
    },
  });
  const branch = await prisma.branch.create({
    data: { tenant_id: tenant.id, name: `Branch ${suffix}`, status: 'ACTIVE' },
  });
  const user = await prisma.user.create({
    data: {
      tenant_id: tenant.id,
      branch_id: branch.id,
      role: 'OP',
      name: `Actor ${suffix}`,
      email: `rs-${suffix}@test.local`,
      password_hash: '$2a$10$fakehashfakehashfakehashfakehashfake',
      status: 'ACTIVE',
    },
  });
  const property = await prisma.property.create({
    data: {
      tenant_id: tenant.id,
      branch_id: branch.id,
      property_code: `RS-${suffix}`,
      type: 'HOUSE',
      street: '1 Sync St',
      suburb: 'Testville',
      postcode: '2000',
      state: 'NSW',
      country: 'AU',
      geocoding_status: 'SUCCESS',
    },
  });
  const serviceType = await prisma.serviceType.create({
    data: {
      code: `RS-ST-${suffix}`,
      name: `Routine ${suffix}`,
      flow_type: 'ROUTINE',
      requires_rental_tenant_confirmation: true,
      status: 'ACTIVE',
    },
  });
  const inspector = await prisma.inspector.create({
    data: { name: `Inspector ${suffix}`, email: `rs-insp-${suffix}@test.local`, status: 'ACTIVE' },
  });
  return {
    tenantId: tenant.id,
    branchId: branch.id,
    userId: user.id,
    propertyId: property.id,
    serviceTypeId: serviceType.id,
    inspectorId: inspector.id,
  };
}

describe('report-sync "awaiting sync" tracked state (real DB, #8)', () => {
  let harness: DbHarness | undefined;
  let prisma: PrismaClient;
  let repo: PrismaInspectionExecutionRepository;
  let reader: PrismaReportSyncReader;
  let agencyA: Agency;
  let agencyB: Agency;

  beforeAll(async () => {
    harness = await setupDbHarness();
    prisma = harness.prisma;
    repo = new PrismaInspectionExecutionRepository(prisma);
    reader = new PrismaReportSyncReader(prisma);
    agencyA = await seedAgency(prisma, 'alpha');
    agencyB = await seedAgency(prisma, 'bravo');
  }, 120_000);

  afterAll(async () => {
    if (harness) await teardownDbHarness(harness);
  });

  async function createDoneWithExecution(agency: Agency): Promise<string> {
    const appt = await prisma.appointment.create({
      data: {
        tenant_id: agency.tenantId,
        branch_id: agency.branchId,
        property_id: agency.propertyId,
        service_type_id: agency.serviceTypeId,
        inspector_id: agency.inspectorId,
        status: 'DONE',
        scheduled_date: new Date('2026-12-01T00:00:00.000Z'),
        time_slot_start: '09:00',
        time_slot_end: '11:00',
        price_amount: '100.00',
        payout_amount: '80.00',
        pricing_rule_snapshot_json: {},
        rental_tenant_confirmation_status: 'CONFIRMED',
        created_by_user_id: agency.userId,
      },
    });
    await prisma.inspectionExecution.create({
      data: {
        appointment_id: appt.id,
        inspector_id: agency.inspectorId,
        started_at: new Date('2026-12-01T00:30:00.000Z'),
        finished_at: new Date('2026-12-01T01:30:00.000Z'),
        start_latitude: '-33.8688',
        start_longitude: '151.2093',
        finish_latitude: '-33.8688',
        finish_longitude: '151.2093',
      },
    });
    return appt.id;
  }

  it('declare/clear are idempotent and re-declare re-opens a fresh episode', async () => {
    const appointmentId = await createDoneWithExecution(agencyA);
    const t0 = new Date('2026-12-01T02:00:00.000Z');

    // Declare sets the marker; a second declare is a no-op.
    expect(await repo.declareReportSyncPending(appointmentId, t0, agencyA.userId)).toBe(true);
    expect(await repo.declareReportSyncPending(appointmentId, t0, agencyA.userId)).toBe(false);

    let exec = await repo.findByAppointmentId(appointmentId);
    expect(exec?.isReportSyncPending()).toBe(true);
    expect(exec?.reportSyncPendingAt?.toISOString()).toBe(t0.toISOString());

    // Clear sets cleared_at; a second clear is a no-op.
    expect(await repo.clearReportSyncPending(appointmentId, new Date(), agencyA.userId)).toBe(true);
    expect(await repo.clearReportSyncPending(appointmentId, new Date(), agencyA.userId)).toBe(false);
    exec = await repo.findByAppointmentId(appointmentId);
    expect(exec?.isReportSyncPending()).toBe(false);

    // Re-declare after a clear re-opens the episode (cleared_* and alerted_at reset).
    const t1 = new Date('2026-12-01T05:00:00.000Z');
    expect(await repo.declareReportSyncPending(appointmentId, t1, agencyA.userId)).toBe(true);
    const raw = await prisma.inspectionExecution.findUnique({ where: { appointment_id: appointmentId } });
    expect(raw?.report_sync_cleared_at).toBeNull();
    expect(raw?.report_sync_alerted_at).toBeNull();
    expect(raw?.report_sync_pending_at?.toISOString()).toBe(t1.toISOString());

    // Clean up so later tests start from a known empty set for agency A.
    await repo.clearReportSyncPending(appointmentId, new Date(), null);
  });

  it('isolates one inspector from another subject\'s awaiting jobs (§7)', async () => {
    const apptA = await createDoneWithExecution(agencyA);
    const apptB = await createDoneWithExecution(agencyB);
    await repo.declareReportSyncPending(apptA, new Date('2026-12-02T00:00:00.000Z'), agencyA.userId);
    await repo.declareReportSyncPending(apptB, new Date('2026-12-02T00:00:00.000Z'), agencyB.userId);

    const forA = await reader.listAwaitingSyncForInspector(agencyA.inspectorId);
    const forB = await reader.listAwaitingSyncForInspector(agencyB.inspectorId);

    expect(forA.map((r) => r.appointmentId)).toContain(apptA);
    expect(forA.map((r) => r.appointmentId)).not.toContain(apptB);
    expect(forB.map((r) => r.appointmentId)).toContain(apptB);
    expect(forB.map((r) => r.appointmentId)).not.toContain(apptA);

    expect(await reader.countAwaitingSyncForInspector(agencyA.inspectorId)).toBe(forA.length);

    // The inspector list row carries no coordinate field (§7.9).
    const row = forA.find((r) => r.appointmentId === apptA)!;
    expect(Object.keys(row)).not.toContain('latitude');
    expect(Object.keys(row)).not.toContain('longitude');
  });

  it('ops list is cross-tenant and carries agency/code but no coordinates', async () => {
    const result = await reader.listAwaitingSync({ page: 1, pageSize: 50 });
    const appointmentIds = result.items.map((r) => r.appointmentId);
    // Both agencies' awaiting jobs (from the previous test) are visible to ops.
    expect(result.total).toBeGreaterThanOrEqual(2);
    expect(new Set(result.items.map((r) => r.agencyName)).size).toBeGreaterThanOrEqual(2);
    expect(appointmentIds.length).toBeGreaterThanOrEqual(2);
    for (const item of result.items) {
      expect(item.appointmentCode).toMatch(/-\d{4}$/);
      expect(Object.keys(item)).not.toContain('latitude');
      expect(Object.keys(item)).not.toContain('longitude');
    }
  });

  it('the QA sweep claims each stuck job exactly once and respects the cutoff', async () => {
    const appt = await createDoneWithExecution(agencyA);
    const declaredAt = new Date('2026-12-02T06:00:00.000Z');
    await repo.declareReportSyncPending(appt, declaredAt, agencyA.userId);

    // A cutoff BEFORE the declare time must not surface the row (not stuck yet).
    const earlyCutoff = new Date('2026-12-02T05:00:00.000Z');
    const notYet = await reader.findStuckAwaitingSync(earlyCutoff);
    expect(notYet.map((r) => r.appointmentId)).not.toContain(appt);

    // A cutoff AFTER the declare time surfaces it.
    const lateCutoff = new Date('2026-12-02T09:00:00.000Z');
    const stuck = await reader.findStuckAwaitingSync(lateCutoff);
    const mine = stuck.find((r) => r.appointmentId === appt);
    expect(mine).toBeDefined();
    expect(mine!.agencyName).toContain('Agency');

    // Claim the alert once — the second claim loses.
    const executionId = mine!.executionId;
    const now = new Date('2026-12-02T09:30:00.000Z');
    expect(await repo.markReportSyncAlerted(executionId, now)).toBe(true);
    expect(await repo.markReportSyncAlerted(executionId, now)).toBe(false);

    // Once alerted, the sweep no longer returns it.
    const afterAlert = await reader.findStuckAwaitingSync(lateCutoff);
    expect(afterAlert.map((r) => r.appointmentId)).not.toContain(appt);
  });
});
