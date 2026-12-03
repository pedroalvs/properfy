/**
 * #2 — inspector schedule-item alert inputs derived against a real PostgreSQL
 * database. The schedule card (AppointmentCard) consumes the SAME presence-only
 * alerts the day-plan stop got in #1459, derived on the shared appointment list
 * read path (`PrismaAppointmentRepository.findAll`, which `findVisibleForInspector`
 * and the schedule-month use case delegate to):
 *   - `hasOpenIssue`    — a NON-DELETED F10 property issue linked to the appointment
 *                         (same scope as the appointment list "With issues" filter);
 *   - `hasRestrictions` — the appointment has ≥1 `appointment_restrictions` row;
 *   - `hasKeyLocation`  — `appointment.key_location` is a non-empty string.
 *
 * These are filtered relation counts in SQL, so a mocked repository proves nothing —
 * only a real database shows that a DELETED issue does not count and that the counts
 * are scoped per appointment.
 *
 * Requires Docker (testcontainers). Run via: `pnpm --filter backend test:integration:db`
 */

import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupDbHarness, teardownDbHarness, type DbHarness } from './harness';
import { PrismaAppointmentRepository } from '../../../src/modules/appointment/infrastructure/prisma-appointment.repository';
import type { AppointmentListItem } from '../../../src/modules/appointment/domain/appointment.repository';

const rnd = () => Math.random().toString(36).slice(2, 10);
const SCHED_DATE = '2026-11-05';

let harness: DbHarness | undefined;
let prisma: PrismaClient;
let repo: PrismaAppointmentRepository;
let inspectorId: string;
let apptWithAlerts: string;
let apptWithout: string;

// The derivation is zone-independent — pin away from Sydney anyway (project rule).
const originalTz = process.env.TZ;

beforeAll(async () => {
  process.env.TZ = 'America/Los_Angeles';
  harness = await setupDbHarness();
  prisma = harness.prisma;
  repo = new PrismaAppointmentRepository(prisma);

  const tenant = await prisma.tenant.create({
    data: { name: `T ${rnd()}`, legal_name: `T ${rnd()}`, status: 'ACTIVE', currency: 'AUD', timezone: 'Australia/Sydney' },
  });
  const branch = await prisma.branch.create({ data: { tenant_id: tenant.id, name: 'B', status: 'ACTIVE' } });
  const user = await prisma.user.create({
    data: { tenant_id: tenant.id, branch_id: branch.id, role: 'OP', name: 'Op', email: `op-${rnd()}@t.local`, password_hash: '$2a$10$fakehashfakehashfakehashfakehashfake', status: 'ACTIVE' },
  });
  const inspector = await prisma.inspector.create({ data: { name: 'Insp', email: `i-${rnd()}@t.local`, status: 'ACTIVE' } });
  inspectorId = inspector.id;
  const property = await prisma.property.create({
    data: { tenant_id: tenant.id, branch_id: branch.id, property_code: `P-${rnd()}`, type: 'HOUSE', street: '1 Test St', suburb: 'Test', postcode: '2000', state: 'NSW', country: 'AU', geocoding_status: 'SUCCESS' },
  });
  const serviceType = await prisma.serviceType.create({
    data: { code: `ST-${rnd()}`, name: 'Routine', flow_type: 'ROUTINE', requires_rental_tenant_confirmation: true, status: 'ACTIVE' },
  });

  const appt = (overrides: Record<string, unknown>) =>
    prisma.appointment.create({
      data: {
        tenant_id: tenant.id,
        branch_id: branch.id,
        property_id: property.id,
        service_type_id: serviceType.id,
        inspector_id: inspector.id,
        status: 'SCHEDULED',
        scheduled_date: new Date(`${SCHED_DATE}T00:00:00.000Z`),
        time_slot_start: '09:00',
        time_slot_end: '12:00',
        price_amount: '100.00',
        payout_amount: '80.00',
        pricing_rule_snapshot_json: {},
        rental_tenant_confirmation_status: 'CONFIRMED',
        created_by_user_id: user.id,
        ...overrides,
      } as never,
    });

  // Appointment WITH alerts: a non-deleted issue, a restriction row, and a key location.
  const a1 = await appt({ key_location: 'Lockbox 42', key_required: true });
  apptWithAlerts = a1.id;
  await prisma.propertyIssue.create({
    data: { tenant_id: tenant.id, property_id: property.id, appointment_id: a1.id, reason: 'Broken tap', source: 'STAFF', created_by_user_id: user.id },
  });
  await prisma.appointmentRestriction.create({
    data: { appointment_id: a1.id, is_home: false, source: 'OPERATOR' },
  });

  // Appointment WITHOUT alerts: only a DELETED issue, no restrictions, no key location.
  const a2 = await appt({ key_location: null, key_required: false });
  apptWithout = a2.id;
  await prisma.propertyIssue.create({
    data: { tenant_id: tenant.id, property_id: property.id, appointment_id: a2.id, reason: 'Resolved long ago', source: 'STAFF', created_by_user_id: user.id, deleted_at: new Date(), deleted_by_user_id: user.id },
  });
}, 180_000);

afterAll(async () => {
  await teardownDbHarness(harness);
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

describe('inspector schedule-item alert inputs (#2)', () => {
  it('derives hasOpenIssue / hasRestrictions / hasKeyLocation per appointment', async () => {
    const rows = await repo.findAll(
      { inspectorId },
      { page: 1, pageSize: 50, sortBy: 'scheduled_date', sortOrder: 'asc' },
    );
    const byId = new Map<string, AppointmentListItem>(rows.map((r) => [r.appointment.id, r]));

    const withAlerts = byId.get(apptWithAlerts)!;
    expect(withAlerts.hasOpenIssue).toBe(true);
    expect(withAlerts.hasRestrictions).toBe(true);
    expect(withAlerts.hasKeyLocation).toBe(true);

    const without = byId.get(apptWithout)!;
    // A deleted issue must NOT count as open; counts are scoped per appointment.
    expect(without.hasOpenIssue).toBe(false);
    expect(without.hasRestrictions).toBe(false);
    expect(without.hasKeyLocation).toBe(false);
  });
});
