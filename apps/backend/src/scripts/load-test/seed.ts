/**
 * Load/stress-test seeder — parameterized, idempotent, self-contained.
 *
 * Unlike `seed-perf-027.ts` (hard-coded live-DB UUIDs, single agency, 210 rows),
 * this builds its OWN multi-tenant graph from `planLoad` with deterministic IDs,
 * so it runs against a fresh DB and is safe to re-run (createMany skipDuplicates
 * + upsert). Every row is marked (`LoadTest Agency*` / `@loadtest.local` /
 * `LT-*`) so `cleanup.ts` can remove exactly what this created.
 *
 * Scale comes from env (defaults = "Médio"): LOADTEST_AGENCIES, LOADTEST_INSPECTORS,
 * LOADTEST_APPTS_PER_DAY, LOADTEST_DAYS, LOADTEST_PROPERTIES_PER_AGENCY,
 * LOADTEST_CL_USERS_PER_AGENCY.
 *
 * Run: cd apps/backend && npx tsx --env-file .env src/scripts/load-test/seed.ts
 */

import { PrismaClient, Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import {
  planLoad,
  resolveScaleConfig,
  deterministicUuid,
  type LoadPlan,
  type PlannedProperty,
} from './shared';

const prisma = new PrismaClient({ log: [] });
const BATCH = 1000;

// Our own service types (globally-unique codes), so the seed does not depend on
// the base demo seed having run.
const SERVICE_TYPES = [
  { id: deterministicUuid('loadtest:st:ROUTINE'), code: 'LT_ROUTINE', name: 'LoadTest Routine', flow_type: 'ROUTINE' as const, requires_rental_tenant_confirmation: true, price: 150, payout: 80 },
  { id: deterministicUuid('loadtest:st:INGOING'), code: 'LT_INGOING', name: 'LoadTest Ingoing', flow_type: 'INGOING' as const, requires_rental_tenant_confirmation: false, price: 220, payout: 120 },
  { id: deterministicUuid('loadtest:st:OUTGOING'), code: 'LT_OUTGOING', name: 'LoadTest Outgoing', flow_type: 'OUTGOING' as const, requires_rental_tenant_confirmation: false, price: 180, payout: 100 },
];

/** Deterministic unit value in [0,1) from a label — reproducible "randomness". */
function unit(label: string): number {
  return createHash('sha256').update(label).digest().readUInt32BE(0) / 0x100000000;
}

/** Midnight (local) at a day offset from today. */
function dayAt(offset: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** An instant on a given civil day at HH:00 local. */
function instantAt(offset: number, hour: number): Date {
  const d = dayAt(offset);
  d.setHours(hour, 0, 0, 0);
  return d;
}

interface StatusPlan {
  status: 'DRAFT' | 'AWAITING_INSPECTOR' | 'SCHEDULED' | 'DONE' | 'REJECTED' | 'CANCELLED';
  confirm: 'PENDING' | 'CONFIRMED';
  assignInspector: boolean;
  done: boolean;
}

/** Realistic status mix as a function of how far the day is from today. */
function statusForDay(dayOffset: number, roll: number): StatusPlan {
  if (dayOffset >= 0) {
    // Today + future: mostly scheduled (drives live-day / day-plans / schedule).
    if (dayOffset <= 1) {
      const confirmed = roll < 0.8;
      return { status: 'SCHEDULED', confirm: confirmed ? 'CONFIRMED' : 'PENDING', assignInspector: true, done: false };
    }
    if (roll < 0.55) return { status: 'SCHEDULED', confirm: roll < 0.4 ? 'CONFIRMED' : 'PENDING', assignInspector: true, done: false };
    if (roll < 0.75) return { status: 'AWAITING_INSPECTOR', confirm: 'PENDING', assignInspector: false, done: false };
    if (roll < 0.9) return { status: 'DRAFT', confirm: 'PENDING', assignInspector: false, done: false };
    return { status: 'REJECTED', confirm: 'PENDING', assignInspector: false, done: false };
  }
  // Past: mostly done (drives financials / reports / execution-density / reliability).
  if (roll < 0.65) return { status: 'DONE', confirm: 'CONFIRMED', assignInspector: true, done: true };
  if (roll < 0.85) return { status: 'REJECTED', confirm: 'PENDING', assignInspector: false, done: false };
  if (roll < 0.95) return { status: 'CANCELLED', confirm: 'PENDING', assignInspector: false, done: false };
  return { status: 'SCHEDULED', confirm: 'CONFIRMED', assignInspector: true, done: false }; // overdue
}

async function seedBaseEntities(plan: LoadPlan, passwordHash: string): Promise<void> {
  console.log(`Base entities: ${plan.tenants.length} tenants, ${plan.users.length} users, ${plan.inspectors.length} inspectors, ${plan.properties.length} properties`);

  for (const t of plan.tenants) {
    await prisma.tenant.upsert({
      where: { id: t.id },
      update: {},
      create: { id: t.id, name: t.name, legal_name: t.legalName, status: 'ACTIVE', timezone: 'Australia/Sydney', currency: 'AUD', appointment_code_prefix: t.prefix },
    });
  }
  await prisma.branch.createMany({
    data: plan.branches.map((b) => ({ id: b.id, tenant_id: b.tenantId, name: b.name, contact_email: `${b.id}@${'loadtest.local'}` })),
    skipDuplicates: true,
  });
  for (const u of plan.users) {
    await prisma.user.upsert({
      where: { id: u.id },
      update: { email: u.email },
      create: { id: u.id, tenant_id: u.tenantId, branch_id: u.branchId, role: u.role, name: u.name, email: u.email, status: 'ACTIVE', password_hash: passwordHash, totp_enabled: false, failed_login_count: 0 },
    });
  }
  for (const st of SERVICE_TYPES) {
    await prisma.serviceType.upsert({
      where: { code: st.code },
      update: {},
      create: { id: st.id, code: st.code, name: st.name, flow_type: st.flow_type, requires_rental_tenant_confirmation: st.requires_rental_tenant_confirmation },
    });
  }
  for (const insp of plan.inspectors) {
    await prisma.inspector.upsert({
      where: { id: insp.id },
      update: {},
      create: {
        id: insp.id,
        user_id: insp.userId,
        name: insp.name,
        email: insp.email,
        phone: insp.phone,
        status: 'ACTIVE',
        payment_settings_json: {},
        service_types_json: SERVICE_TYPES.map((s) => ({ serviceTypeId: s.id, certified: true })),
        blocked_clients_json: [],
      },
    });
  }
  // Tenant-wide pricing rules per agency per service type (so API-created
  // appointments during the load run can resolve a price).
  const rules = plan.tenants.flatMap((t) =>
    SERVICE_TYPES.map((st) => ({
      id: deterministicUuid(`loadtest:pricerule:${t.id}:${st.code}`),
      tenant_id: t.id,
      service_type_id: st.id,
      branch_id: null,
      price_amount: new Prisma.Decimal(st.price),
      payout_type: 'FIXED' as const,
      payout_value: new Prisma.Decimal(st.payout),
      currency: 'AUD',
    })),
  );
  await prisma.servicePriceRule.createMany({ data: rules, skipDuplicates: true });

  await prisma.property.createMany({
    data: plan.properties.map((p) => ({
      id: p.id,
      tenant_id: p.tenantId,
      branch_id: p.branchId,
      property_code: p.code,
      type: 'HOUSE' as const,
      street: p.street,
      suburb: p.suburb,
      postcode: p.postcode,
      state: p.state,
      country: 'AU',
      lat: p.lat,
      lng: p.lng,
      geocoding_status: 'SUCCESS' as const,
    })),
    skipDuplicates: true,
  });
  // Sync PostGIS coordinates for the rows we just inserted.
  await prisma.$executeRawUnsafe(`
    UPDATE properties SET coordinates = ST_SetSRID(ST_Point(lng::float, lat::float), 4326)
    WHERE property_code LIKE 'LT-%' AND lat IS NOT NULL AND lng IS NOT NULL AND coordinates IS NULL
  `);
  console.log('  ✓ base entities upserted + PostGIS synced');
}

async function seedAppointments(plan: LoadPlan): Promise<void> {
  const { config } = plan;
  const propsByTenant = new Map<string, PlannedProperty[]>();
  for (const p of plan.properties) {
    (propsByTenant.get(p.tenantId) ?? propsByTenant.set(p.tenantId, []).get(p.tenantId)!).push(p);
  }
  const amId = plan.users.find((u) => u.role === 'AM')!.id;
  const inspectorIds = plan.inspectors.map((i) => i.id);
  const stByIndex = SERVICE_TYPES;

  const appointments: Prisma.AppointmentCreateManyInput[] = [];
  const executions: Prisma.InspectionExecutionCreateManyInput[] = [];

  const startOffset = -Math.floor(config.days / 2);
  let seq = 0;
  for (let d = 0; d < config.days; d++) {
    const dayOffset = startOffset + d;
    for (let n = 0; n < config.apptsPerDay; n++) {
      const label = `loadtest:appt:${dayOffset}:${n}`;
      const prop = plan.properties[seq % plan.properties.length]!;
      const st = stByIndex[seq % stByIndex.length]!;
      const sp = statusForDay(dayOffset, unit(label));
      const inspectorId = sp.assignInspector ? inspectorIds[seq % inspectorIds.length]! : null;
      const apptId = deterministicUuid(label);

      appointments.push({
        id: apptId,
        tenant_id: prop.tenantId,
        branch_id: prop.branchId,
        property_id: prop.id,
        service_type_id: st.id,
        inspector_id: inspectorId,
        status: sp.status,
        scheduled_date: dayAt(dayOffset),
        time_slot_start: '09:00',
        time_slot_end: '12:00',
        key_required: false,
        rental_tenant_confirmation_status: sp.confirm,
        price_amount: new Prisma.Decimal(st.price),
        payout_amount: new Prisma.Decimal(st.payout),
        pricing_rule_snapshot_json: { type: 'FIXED', price_amount: st.price, payout_value: st.payout, service_type: st.flow_type },
        created_by_user_id: amId,
        ...(sp.done ? { done_marked_by_user_id: amId, done_checked_by_user_id: amId, done_checked_at: instantAt(dayOffset, 12) } : {}),
      });

      if (sp.done && inspectorId) {
        // Execution with coordinates near the property — feeds execution-density,
        // reliability and the live-day last-known-point on real volume.
        const latJit = (unit(`${label}:elat`) - 0.5) * 0.002;
        const lngJit = (unit(`${label}:elng`) - 0.5) * 0.002;
        executions.push({
          id: deterministicUuid(`loadtest:exec:${dayOffset}:${n}`),
          appointment_id: apptId,
          inspector_id: inspectorId,
          started_at: instantAt(dayOffset, 9),
          finished_at: instantAt(dayOffset, 10),
          start_latitude: new Prisma.Decimal((prop.lat + latJit).toFixed(7)),
          start_longitude: new Prisma.Decimal((prop.lng + lngJit).toFixed(7)),
          finish_latitude: new Prisma.Decimal((prop.lat + latJit).toFixed(7)),
          finish_longitude: new Prisma.Decimal((prop.lng + lngJit).toFixed(7)),
          out_of_radius: false,
          out_of_window: false,
        });
      }
      seq++;
    }
  }

  console.log(`Appointments: inserting ${appointments.length} (+${executions.length} executions) in batches of ${BATCH}...`);
  let apptInserted = 0;
  for (let i = 0; i < appointments.length; i += BATCH) {
    const res = await prisma.appointment.createMany({ data: appointments.slice(i, i + BATCH), skipDuplicates: true });
    apptInserted += res.count;
  }
  let execInserted = 0;
  for (let i = 0; i < executions.length; i += BATCH) {
    const res = await prisma.inspectionExecution.createMany({ data: executions.slice(i, i + BATCH), skipDuplicates: true });
    execInserted += res.count;
  }
  console.log(`  ✓ appointments: ${apptInserted} new (${appointments.length - apptInserted} existed); executions: ${execInserted} new`);
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== 'true') {
    console.error('Refusing to seed load-test data with NODE_ENV=production. Set ALLOW_PROD_SEED=true to override.');
    process.exit(1);
  }

  const config = resolveScaleConfig();
  console.log('\n=== load-test seed ===');
  console.log(`Scale: ${config.agencies} agencies, ${config.inspectors} inspectors, ${config.apptsPerDay} appts/day × ${config.days} days = ${config.apptsPerDay * config.days} appointments`);

  const plan = planLoad(config);
  // All load-test users share one password so the token minter (and manual
  // login, if ever needed) works; value is irrelevant to minted tokens.
  const bcrypt = (await import('bcryptjs')).default;
  const passwordHash = await bcrypt.hash('LoadTest@1234', 10);

  await seedBaseEntities(plan, passwordHash);
  await seedAppointments(plan);

  const [tenants, appts, execs] = await Promise.all([
    prisma.tenant.count({ where: { legal_name: { startsWith: 'LoadTest Agency' } } }),
    prisma.appointment.count({ where: { tenant: { legal_name: { startsWith: 'LoadTest Agency' } }, deleted_at: null } }),
    prisma.inspectionExecution.count({ where: { appointment: { tenant: { legal_name: { startsWith: 'LoadTest Agency' } } } } }),
  ]);
  console.log(`\nDataset now: ${tenants} load-test agencies, ${appts} appointments, ${execs} executions`);
  console.log('Next: mint tokens →  npx tsx --env-file .env src/scripts/load-test/mint-tokens.ts\n');

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
