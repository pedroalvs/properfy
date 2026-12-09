/**
 * DEV-only demo seed for the #8 report-sync "awaiting sync" feature.
 *
 * Creates (or resets) two SCHEDULED jobs for inspector `insp@pedroalvs.com` so
 * the check-out "did you sync the report?" modal (`SyncConfirmModal`) can be
 * exercised end-to-end:
 *
 *   - TODAY     + a linked app  -> the modal WILL appear (clean sync-only path;
 *                                   the window ends at 23:59 so it never chains
 *                                   the past-time confirmation on the same day).
 *   - YESTERDAY + no app         -> the modal will NOT appear. Add an app to this
 *                                   job from the "Apps" tab, then check out again
 *                                   -> the modal appears (and, being past, it also
 *                                   chains the past-time confirmation first).
 *
 * The gate is the appointment's effective apps — `findEffectiveForAppointment`
 * (explicit appointment-linked credentials + agency defaults), the exact source
 * the "Apps" tab renders (the #8 fix this seed is meant to test). The script
 * prints the effective-app count for each job so you can confirm which one shows
 * the modal without opening the app.
 *
 * Idempotent: re-running finds the two jobs by a marker in `notes`, resets them
 * back to SCHEDULED + tenant CONFIRMED on today/yesterday, deletes any execution
 * left from a prior test (so DONE jobs become re-testable), and re-clears the
 * yesterday job's app links (so it is reliably "no app" again). The linked app
 * credential (`[SEED] Report Sync Test App`, NOT an agency default) is created
 * once and reused.
 *
 * Robustness: it clones an existing non-deleted appointment as a template, so it
 * reuses a real geocoded property, a service type with a duration, and a valid
 * pricing snapshot. It prefers a template whose agency has NO active default app
 * credential, so the "no app" job is genuinely app-less.
 *
 * DEV ONLY. This writes demo data and reopens DONE jobs directly (no audited
 * transition) — do not run it against staging or production.
 *
 * Build (tsup emits it flat at dist/):
 *   pnpm --filter backend build
 * Run on the DEV machine (ships in the image once this is on `develop`):
 *   fly ssh console -a properfy-api-dev -C \
 *     "cd /app/apps/backend && node dist/seed-report-sync-test-dev.js"
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient, AppointmentStatus, RentalTenantConfirmationStatus, type Prisma } from '@prisma/client';
import pino from 'pino';
import { Aes256GcmService } from '../shared/infrastructure/crypto/aes-256-gcm.service';
import { PrismaAppCredentialRepository } from '../modules/app-credential/infrastructure/prisma-app-credential.repository';
import { AppCredentialEntity } from '../modules/app-credential/domain/app-credential.entity';

const INSPECTOR_EMAIL = 'insp@pedroalvs.com';
const TODAY_MARKER = '[SEED report-sync TODAY]';
const YESTERDAY_MARKER = '[SEED report-sync YESTERDAY]';
const APP_NAME = '[SEED] Report Sync Test App';

/** Civil date (YYYY-MM-DD) in the platform (Sydney) timezone, `offsetDays` away. */
function sydneyCivilDate(offsetDays: number): string {
  const instant = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** A `@db.Date` value fixed to the given civil date (midnight UTC keeps the day). */
function civilDateToDbDate(civil: string): Date {
  return new Date(`${civil}T00:00:00.000Z`);
}

interface Template {
  tenant_id: string;
  branch_id: string;
  property_id: string;
  service_type_id: string;
  price_amount: Prisma.Decimal;
  payout_amount: Prisma.Decimal;
  pricing_rule_snapshot_json: Prisma.JsonValue;
  created_by_user_id: string;
}

async function pickTemplate(prisma: PrismaClient, logger: pino.Logger): Promise<Template> {
  const candidates = await prisma.appointment.findMany({
    where: { deleted_at: null },
    orderBy: { created_at: 'desc' },
    take: 50,
    select: {
      tenant_id: true,
      branch_id: true,
      property_id: true,
      service_type_id: true,
      price_amount: true,
      payout_amount: true,
      pricing_rule_snapshot_json: true,
      created_by_user_id: true,
    },
  });
  const [fallback] = candidates;
  if (!fallback) {
    throw new Error('No existing appointment found to clone as a template. Seed base data first.');
  }
  for (const candidate of candidates) {
    const defaults = await prisma.appCredential.count({
      where: { tenant_id: candidate.tenant_id, is_default: true, is_active: true },
    });
    if (defaults === 0) return candidate;
  }
  logger.warn(
    'Every candidate agency has an active DEFAULT app credential; the "no app" job may still show the modal.',
  );
  return fallback;
}

async function upsertJob(
  prisma: PrismaClient,
  template: Template,
  inspectorId: string,
  marker: string,
  civilDate: string,
  timeSlotStart: string,
  timeSlotEnd: string,
): Promise<string> {
  const data = {
    tenant_id: template.tenant_id,
    branch_id: template.branch_id,
    property_id: template.property_id,
    service_type_id: template.service_type_id,
    inspector_id: inspectorId,
    service_group_id: null,
    status: AppointmentStatus.SCHEDULED,
    scheduled_date: civilDateToDbDate(civilDate),
    time_slot_start: timeSlotStart,
    time_slot_end: timeSlotEnd,
    rental_tenant_confirmation_status: RentalTenantConfirmationStatus.CONFIRMED,
    active_confirmation_cycle_id: null,
    price_amount: template.price_amount,
    payout_amount: template.payout_amount,
    pricing_rule_snapshot_json: template.pricing_rule_snapshot_json as Prisma.InputJsonValue,
    notes: marker,
    created_by_user_id: template.created_by_user_id,
  };

  const existing = await prisma.appointment.findFirst({
    where: { inspector_id: inspectorId, notes: { contains: marker }, deleted_at: null },
    select: { id: true },
  });

  if (existing) {
    // Reset to a re-testable state: drop any execution from a prior check-out
    // (this also clears the report_sync_* columns, which live on the execution).
    await prisma.inspectionExecution.deleteMany({ where: { appointment_id: existing.id } });
    await prisma.appointment.update({ where: { id: existing.id }, data });
    return existing.id;
  }
  const created = await prisma.appointment.create({ data, select: { id: true } });
  return created.id;
}

async function ensureSeedAppCredential(
  prisma: PrismaClient,
  repo: PrismaAppCredentialRepository,
  tenantId: string,
): Promise<string> {
  const existing = await prisma.appCredential.findFirst({
    where: { tenant_id: tenantId, name: APP_NAME },
    select: { id: true },
  });
  if (existing) return existing.id;

  const now = new Date();
  const entity = new AppCredentialEntity({
    id: randomUUID(),
    tenantId,
    branchId: null,
    name: APP_NAME,
    username: 'inspector.demo',
    password: 'Demo-Sync-123',
    needsAuthCode: false,
    appUrl: 'https://inspection.example.com',
    instructionsUrl: null,
    instructionsPassword: null,
    isActive: true,
    // NOT a default: it must affect only the job it is explicitly linked to, so
    // the "no app" job stays app-less.
    isDefault: false,
    createdAt: now,
    updatedAt: now,
  });
  await repo.save(entity);
  return entity.id;
}

async function main(): Promise<void> {
  const logger = pino({ level: 'info' });
  const prisma = new PrismaClient();
  const encryptionKey =
    process.env.APP_CREDENTIAL_ENC_KEY ??
    '0000000000000000000000000000000000000000000000000000000000000000';
  const appCredentialRepo = new PrismaAppCredentialRepository(prisma, new Aes256GcmService(encryptionKey));

  try {
    const inspector = await prisma.inspector.findUnique({
      where: { email: INSPECTOR_EMAIL },
      select: { id: true, name: true, status: true },
    });
    if (!inspector) {
      throw new Error(`Inspector ${INSPECTOR_EMAIL} not found. Run the demo seed first.`);
    }
    if (inspector.status !== 'ACTIVE') {
      logger.warn(`Inspector ${INSPECTOR_EMAIL} is ${inspector.status} (not ACTIVE); jobs may not be actionable.`);
    }

    const template = await pickTemplate(prisma, logger);
    const todayCivil = sydneyCivilDate(0);
    const yesterdayCivil = sydneyCivilDate(-1);

    // TODAY + linked app: window ends 23:59 so it never chains the past-time modal today.
    const todayId = await upsertJob(prisma, template, inspector.id, TODAY_MARKER, todayCivil, '08:00', '23:59');
    // YESTERDAY + no app.
    const yesterdayId = await upsertJob(
      prisma,
      template,
      inspector.id,
      YESTERDAY_MARKER,
      yesterdayCivil,
      '09:00',
      '11:00',
    );

    // Link the seed app to TODAY only; guarantee YESTERDAY is app-less on every run.
    const appCredentialId = await ensureSeedAppCredential(prisma, appCredentialRepo, template.tenant_id);
    await prisma.appointmentAppCredential.upsert({
      where: { appointment_id_app_credential_id: { appointment_id: todayId, app_credential_id: appCredentialId } },
      create: { appointment_id: todayId, app_credential_id: appCredentialId },
      update: {},
    });
    await prisma.appointmentAppCredential.deleteMany({ where: { appointment_id: yesterdayId } });

    // Verify via the exact gate the feature uses, and report it.
    const todayEff = await appCredentialRepo.findEffectiveForAppointment(todayId, template.tenant_id, template.branch_id);
    const yesterdayEff = await appCredentialRepo.findEffectiveForAppointment(
      yesterdayId,
      template.tenant_id,
      template.branch_id,
    );

    logger.info({ inspector: inspector.name, tenantId: template.tenant_id }, 'Seeded report-sync test jobs');
    logger.info(
      { appointmentId: todayId, scheduledDate: todayCivil, effectiveApps: todayEff.length },
      `TODAY job -> sync modal ${todayEff.length > 0 ? 'WILL appear ✅' : 'will NOT appear ⚠️ (expected an app)'}`,
    );
    logger.info(
      { appointmentId: yesterdayId, scheduledDate: yesterdayCivil, effectiveApps: yesterdayEff.length },
      `YESTERDAY job -> sync modal ${
        yesterdayEff.length === 0 ? 'will NOT appear (add an app, then retest) ✅' : 'WILL appear ⚠️ (agency has a default app)'
      }`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
