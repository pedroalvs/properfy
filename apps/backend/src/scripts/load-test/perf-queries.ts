/**
 * Server-side query timing for the heaviest read paths, via EXPLAIN ANALYZE,
 * scoped to the load-test dataset. Generalizes `perf-dashboard-027.ts`: it
 * measures DB execution time (no network/app noise) and flags sequential scans,
 * so the readiness report can separate "slow query" from "slow network/app".
 *
 * Run (after seed): cd apps/backend && npx tsx --env-file .env src/scripts/load-test/perf-queries.ts
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient({ log: [] });

type ExplainRow = { 'QUERY PLAN': string };

function parsePlan(rows: ExplainRow[]): { execMs: number; seqScan: boolean } {
  const plan = rows.map((r) => r['QUERY PLAN']).join('\n');
  const m = /Execution Time:\s*([\d.]+)\s*ms/.exec(plan);
  return { execMs: m ? Number.parseFloat(m[1]!) : -1, seqScan: /Seq Scan/.test(plan) };
}

async function measure(label: string, sql: ReturnType<PrismaClient['$queryRaw']>): Promise<void> {
  try {
    const rows = (await sql) as ExplainRow[];
    const { execMs, seqScan } = parsePlan(rows);
    const flag = execMs < 0 ? '?' : execMs > 100 ? '🔴' : execMs > 50 ? '🟠' : '🟢';
    console.log(`  ${flag} ${label.padEnd(34)} ${execMs.toFixed(2)}ms${seqScan ? '  [Seq Scan]' : ''}`);
  } catch (e) {
    console.log(`  ✗ ${label}: ${(e as Error).message}`);
  }
}

async function main(): Promise<void> {
  const tenant = await prisma.tenant.findFirst({
    where: { legal_name: { startsWith: 'LoadTest Agency' } },
    select: { id: true },
  });
  if (!tenant) {
    console.error('No load-test data found. Run the seeder first.');
    process.exit(1);
  }
  const tenantId = tenant.id;

  const now = new Date();
  const dow = (now.getDay() + 6) % 7;
  const weekFrom = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow);
  const weekTo = new Date(weekFrom.getFullYear(), weekFrom.getMonth(), weekFrom.getDate() + 6, 23, 59, 59, 999);
  const monthAgo = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());

  const [appts, execs] = await Promise.all([
    prisma.appointment.count({ where: { deleted_at: null } }),
    prisma.inspectionExecution.count(),
  ]);

  console.log('\n=== perf-queries (EXPLAIN ANALYZE, server-side) ===');
  console.log(`Dataset: ${appts} appointments, ${execs} executions | sample tenant ${tenantId}`);
  console.log('Legend: 🟢 <50ms  🟠 50-100ms  🔴 >100ms\n');

  // Appointments list (the shared findAll hot path): tenant + status + date order + page.
  await measure(
    'appointments list (tenant+order)',
    prisma.$queryRaw`EXPLAIN (ANALYZE, FORMAT TEXT, TIMING TRUE)
      SELECT * FROM appointments
      WHERE deleted_at IS NULL AND tenant_id = ${tenantId}::uuid
      ORDER BY scheduled_date DESC, created_at DESC
      LIMIT 25 OFFSET 0`,
  );

  // Cross-tenant appointments list (OP path, no tenant filter).
  await measure(
    'appointments list (cross-tenant)',
    prisma.$queryRaw`EXPLAIN (ANALYZE, FORMAT TEXT, TIMING TRUE)
      SELECT * FROM appointments
      WHERE deleted_at IS NULL
      ORDER BY scheduled_date DESC, created_at DESC
      LIMIT 25 OFFSET 0`,
  );

  // Execution-density grid (the F09 PostGIS-free integer-scaled aggregation).
  await measure(
    'execution-density grid (90d)',
    prisma.$queryRaw`EXPLAIN (ANALYZE, FORMAT TEXT, TIMING TRUE)
      SELECT FLOOR(e.start_latitude * 1000)::int AS lat_idx,
             FLOOR(e.start_longitude * 1000)::int AS lng_idx,
             COUNT(*)::int AS c
      FROM inspection_executions e
      JOIN appointments a ON a.id = e.appointment_id
      WHERE e.abandoned_at IS NULL
        AND e.started_at >= ${monthAgo}
      GROUP BY lat_idx, lng_idx
      HAVING COUNT(*) >= 1`,
  );

  // Reliability-style scan: executions joined to appointments over a window.
  await measure(
    'reliability window (executions join)',
    prisma.$queryRaw`EXPLAIN (ANALYZE, FORMAT TEXT, TIMING TRUE)
      SELECT e.inspector_id, COUNT(*)::int, AVG(EXTRACT(EPOCH FROM (e.finished_at - e.started_at)))
      FROM inspection_executions e
      JOIN appointments a ON a.id = e.appointment_id
      WHERE e.finished_at IS NOT NULL AND e.finished_at >= ${monthAgo}
      GROUP BY e.inspector_id`,
  );

  // Dashboard scalar counts (the F027 shapes).
  await measure(
    'dashboard doneThisWeek',
    prisma.$queryRaw`EXPLAIN (ANALYZE, FORMAT TEXT, TIMING TRUE)
      SELECT COUNT(*) FROM appointments
      WHERE deleted_at IS NULL AND status = 'DONE'
        AND updated_at >= ${weekFrom} AND updated_at <= ${weekTo}`,
  );
  await measure(
    'dashboard tomorrowByInspector',
    prisma.$queryRaw`EXPLAIN (ANALYZE, FORMAT TEXT, TIMING TRUE)
      SELECT inspector_id, COUNT(*) FROM appointments
      WHERE deleted_at IS NULL AND status = 'SCHEDULED'
        AND rental_tenant_confirmation_status = 'CONFIRMED' AND inspector_id IS NOT NULL
      GROUP BY inspector_id`,
  );

  console.log('\nTip: a 🔴 or [Seq Scan] on a hot path is an index candidate for the report.\n');
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
