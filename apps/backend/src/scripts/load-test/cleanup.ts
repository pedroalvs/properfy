/**
 * Remove everything the load-test seeder created (and the child rows the load run
 * itself produced), scoped by the markers in `shared.ts`:
 *   tenants      legal_name LIKE 'LoadTest Agency%'
 *   users/insp   email LIKE '%@loadtest.local'
 *   service types code LIKE 'LT_%'
 *
 * Children are deleted before appointments because several appointment relations
 * do NOT cascade (inspection_executions, inspector_field_events, portal tokens,
 * financial_entries, notifications). Each step is isolated so one failure is
 * reported but does not abort the rest.
 *
 * Run: cd apps/backend && npx tsx --env-file .env src/scripts/load-test/cleanup.ts
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient({ log: [] });

async function step(label: string, fn: () => Promise<{ count: number }>): Promise<void> {
  try {
    const { count } = await fn();
    console.log(`  ✓ ${label}: ${count}`);
  } catch (e) {
    console.error(`  ✗ ${label}: ${(e as Error).message}`);
  }
}

async function main(): Promise<void> {
  console.log('\n=== load-test cleanup ===');

  const tenants = await prisma.tenant.findMany({
    where: { legal_name: { startsWith: 'LoadTest Agency' } },
    select: { id: true },
  });
  const tenantIds = tenants.map((t) => t.id);
  const inspectors = await prisma.inspector.findMany({
    where: { email: { endsWith: '@loadtest.local' } },
    select: { id: true },
  });
  const inspectorIds = inspectors.map((i) => i.id);

  console.log(`Scope: ${tenantIds.length} agencies, ${inspectorIds.length} inspectors`);
  if (tenantIds.length === 0 && inspectorIds.length === 0) {
    console.log('Nothing to clean.\n');
    await prisma.$disconnect();
    return;
  }

  const inTenant = { tenant_id: { in: tenantIds } };
  const apptOfTenant = { appointment: { tenant_id: { in: tenantIds } } };

  // 1) Appointment children that do NOT cascade.
  await step('inspection_executions', () => prisma.inspectionExecution.deleteMany({ where: { inspector_id: { in: inspectorIds } } }));
  await step('inspector_field_events', () => prisma.inspectorFieldEvent.deleteMany({ where: { inspector_id: { in: inspectorIds } } }));
  await step('rental_tenant_portal_tokens', () => prisma.rentalTenantPortalToken.deleteMany({ where: apptOfTenant }));
  await step('satisfaction_surveys', () => prisma.satisfactionSurvey.deleteMany({ where: apptOfTenant }));
  await step('financial_entries', () => prisma.financialEntry.deleteMany({ where: apptOfTenant }));
  await step('notifications', () => prisma.notification.deleteMany({ where: inTenant }));
  await step('day_plan_stops', () => prisma.dayPlanStop.deleteMany({ where: apptOfTenant }));
  await step('day_plans', () => prisma.dayPlan.deleteMany({ where: { inspector_id: { in: inspectorIds } } }));
  await step('confirmation_cycles', () => prisma.appointmentConfirmationCycle.deleteMany({ where: apptOfTenant }));
  await step('audit_logs', () => prisma.auditLog.deleteMany({ where: inTenant }));

  // 2) Appointments (cascades the remaining children: contacts, restrictions, …).
  await step('appointments', () => prisma.appointment.deleteMany({ where: inTenant }));

  // 3) Base entities.
  await step('inspector_regions', () => prisma.inspectorRegion.deleteMany({ where: { inspector_id: { in: inspectorIds } } }));
  await step('properties', () => prisma.property.deleteMany({ where: inTenant }));
  await step('service_price_rules', () => prisma.servicePriceRule.deleteMany({ where: inTenant }));
  await step('branches', () => prisma.branch.deleteMany({ where: inTenant }));
  await step('inspectors', () => prisma.inspector.deleteMany({ where: { email: { endsWith: '@loadtest.local' } } }));
  await step('users', () => prisma.user.deleteMany({ where: { email: { endsWith: '@loadtest.local' } } }));
  await step('tenants', () => prisma.tenant.deleteMany({ where: { legal_name: { startsWith: 'LoadTest Agency' } } }));
  await step('service_types', () => prisma.serviceType.deleteMany({ where: { code: { startsWith: 'LT_' } } }));

  console.log('Done.\n');
  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
