/**
 * #26 — "this week" inspector earnings against a real PostgreSQL database.
 *
 * `getInspectorEarningsSummary` now returns `weekApproved`/`weekPending`: the
 * approved and pending INSPECTOR_PAYOUT totals whose `effective_at` falls in the
 * current Monday–Sunday Sydney week, passed in as a half-open UTC range
 * `[weekFrom, weekTo)`. A mocked repository returns its stub regardless of the
 * WHERE clause, so only a real database proves:
 *
 *   1. the lower bound is inclusive and the upper bound is EXCLUSIVE (an entry at
 *      exactly `weekTo` — Monday 00:00 Sydney of the NEXT week — is not "this week");
 *   2. a Sunday-night-Sydney instant (23:30, i.e. 13:30Z) is still in the week;
 *   3. approved and pending are summed separately;
 *   4. another inspector's rows never leak into these totals.
 *
 * Requires Docker (testcontainers). Run via: `pnpm --filter backend test:integration:db`
 */

import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupDbHarness, teardownDbHarness, type DbHarness } from './harness';
import { PrismaFinancialEntryRepository } from '../../../src/modules/billing/infrastructure/prisma-financial-entry.repository';

const rnd = () => Math.random().toString(36).slice(2, 10);

// The week under test: Mon 2026-07-13 00:00 .. Mon 2026-07-20 00:00 Sydney (AEST, UTC+10).
const WEEK_FROM = new Date('2026-07-12T14:00:00.000Z');
const WEEK_TO = new Date('2026-07-19T14:00:00.000Z');
// Monthly window wide enough to include every fixture instant (not asserted here).
const MONTHLY_FROM = new Date('2026-01-01T00:00:00.000Z');

let harness: DbHarness | undefined;
let prisma: PrismaClient;
let repo: PrismaFinancialEntryRepository;
let inspectorId: string;

// Pin the process clock away from Sydney: the window is supplied explicitly as UTC
// instants, so correctness must not depend on the server zone (#26).
const originalTz = process.env.TZ;

beforeAll(async () => {
  process.env.TZ = 'America/Los_Angeles';
  harness = await setupDbHarness();
  prisma = harness.prisma;
  repo = new PrismaFinancialEntryRepository(prisma);

  const tenant = await prisma.tenant.create({
    data: { name: `T ${rnd()}`, legal_name: `T ${rnd()}`, status: 'ACTIVE', currency: 'AUD' },
  });
  const branch = await prisma.branch.create({ data: { tenant_id: tenant.id, name: 'B', status: 'ACTIVE' } });
  const user = await prisma.user.create({
    data: { tenant_id: tenant.id, branch_id: branch.id, role: 'OP', name: 'Op', email: `op-${rnd()}@t.local`, password_hash: '$2a$10$fakehashfakehashfakehashfakehashfake', status: 'ACTIVE' },
  });
  const inspector = await prisma.inspector.create({ data: { name: 'Insp', email: `i-${rnd()}@t.local`, status: 'ACTIVE' } });
  inspectorId = inspector.id;
  const otherInspector = await prisma.inspector.create({ data: { name: 'Other', email: `o-${rnd()}@t.local`, status: 'ACTIVE' } });

  const payout = (data: Record<string, unknown>) =>
    prisma.financialEntry.create({
      data: {
        tenant_id: tenant.id,
        entry_type: 'INSPECTOR_PAYOUT',
        currency: 'AUD',
        status: 'APPROVED',
        description: 'fixture',
        initiated_by_user_id: user.id,
        inspector_id: inspector.id,
        ...data,
      } as never,
    });

  // --- This week, this inspector ---
  await payout({ amount: '100.00', effective_at: new Date('2026-07-15T00:00:00.000Z') }); // Wed, approved
  await payout({ amount: '50.00', effective_at: new Date('2026-07-14T00:00:00.000Z') }); // Tue, approved
  // Sunday 23:30 Sydney (= 13:30Z) — last approved moment inside the week.
  await payout({ amount: '7.00', effective_at: new Date('2026-07-19T13:30:00.000Z') });
  await payout({ amount: '60.00', status: 'PENDING', effective_at: new Date('2026-07-16T00:00:00.000Z') }); // Thu, pending

  // --- Excluded by the window ---
  await payout({ amount: '999.00', effective_at: new Date('2026-07-10T00:00:00.000Z') }); // last week, approved
  // Exactly weekTo = Mon 2026-07-20 00:00 Sydney — the half-open upper bound excludes it.
  await payout({ amount: '888.00', effective_at: WEEK_TO });
  await payout({ amount: '777.00', status: 'PENDING', effective_at: new Date('2026-07-21T00:00:00.000Z') }); // next week, pending

  // --- Excluded by inspector ---
  await payout({ amount: '500.00', inspector_id: otherInspector.id, effective_at: new Date('2026-07-15T00:00:00.000Z') });
}, 180_000);

afterAll(async () => {
  await teardownDbHarness(harness);
  process.env.TZ = originalTz;
});

describe('getInspectorEarningsSummary week window (#26)', () => {
  it('sums only this inspector\'s this-week payouts, approved and pending separately', async () => {
    const summary = await repo.getInspectorEarningsSummary(inspectorId, MONTHLY_FROM, WEEK_FROM, WEEK_TO);

    // 100 + 50 + 7 (Sunday 23:30) — the weekTo-exact 888, last-week 999 and the
    // other inspector's 500 are all excluded.
    expect(summary.weekApproved).toBe(157);
    // 60 only — next week's 777 pending is excluded.
    expect(summary.weekPending).toBe(60);
  });

  it('keeps the week figures a strict subset of the all-time totals', async () => {
    const summary = await repo.getInspectorEarningsSummary(inspectorId, MONTHLY_FROM, WEEK_FROM, WEEK_TO);

    // All-time approved for this inspector: 100 + 50 + 7 + 999 + 888 = 2044.
    expect(summary.totalApproved).toBe(2044);
    // All-time pending for this inspector: 60 + 777 = 837.
    expect(summary.nextPayment).toBe(837);
  });
});
