/**
 * Shared, pure planning logic for the load/stress-test suite.
 *
 * This module has NO Prisma or I/O imports on purpose: the seeder, the token
 * minter and the unit tests all consume the same deterministic plan, so the
 * tokens the minter signs always reference users the seeder actually created.
 *
 * Everything is derived deterministically from a label via `deterministicUuid`,
 * so re-running the seed is idempotent and needs no hard-coded live-DB UUIDs
 * (the flaw in the older `seed-perf-027.ts`). Every created row also carries a
 * recognizable marker (`loadtest` legal-name prefix / `@loadtest.local` email /
 * `LT-` property code) so the cleanup script can find and remove it.
 */

import { createHash } from 'crypto';

/** The subset of user roles the load suite provisions (excludes TNT/SYS). */
export type SeedUserRole = 'AM' | 'OP' | 'CL_ADMIN' | 'CL_USER' | 'INSP';

export const LOADTEST_TENANT_LEGAL_PREFIX = 'LoadTest Agency';
export const LOADTEST_EMAIL_DOMAIN = 'loadtest.local';
export const LOADTEST_PROPERTY_CODE_PREFIX = 'LT';
export const LOADTEST_APPOINTMENT_PREFIX = 'LT';

/**
 * Deterministic, RFC-4122-valid UUID v4 derived from a label. Same label →
 * same UUID, so IDs are stable across seed/mint/cleanup runs and `uuid()`
 * validation on the API accepts them.
 */
export function deterministicUuid(label: string): string {
  const hex = createHash('sha256').update(label).digest('hex').slice(0, 32).split('');
  hex[12] = '4'; // version 4
  const variant = parseInt(hex[16]!, 16);
  hex[16] = ((variant & 0x3) | 0x8).toString(16); // variant 10xx → 8..b
  const s = hex.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}

export interface LoadScaleConfig {
  /** Number of agencies (tenants). */
  agencies: number;
  /** Number of inspectors (each with a linked INSP user). */
  inspectors: number;
  /** Appointments created per civil day. */
  apptsPerDay: number;
  /** Number of civil days spanned (centered on today: past + future). */
  days: number;
  /** Properties created per agency. */
  propertiesPerAgency: number;
  /** CL_USER accounts created per agency (plus one CL_ADMIN). */
  clUsersPerAgency: number;
}

/** "Médio" scale defaults (10–30 agencies, 50–150 inspectors, 200–1000 appts/day). */
export const MEDIUM_SCALE: LoadScaleConfig = {
  agencies: 20,
  inspectors: 100,
  apptsPerDay: 500,
  days: 30,
  propertiesPerAgency: 50,
  clUsersPerAgency: 4,
};

/** Resolve the scale from env vars, falling back to MEDIUM_SCALE. */
export function resolveScaleConfig(env: NodeJS.ProcessEnv = process.env): LoadScaleConfig {
  const num = (key: string, fallback: number): number => {
    const raw = env[key];
    const n = raw ? Number.parseInt(raw, 10) : Number.NaN;
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    agencies: num('LOADTEST_AGENCIES', MEDIUM_SCALE.agencies),
    inspectors: num('LOADTEST_INSPECTORS', MEDIUM_SCALE.inspectors),
    apptsPerDay: num('LOADTEST_APPTS_PER_DAY', MEDIUM_SCALE.apptsPerDay),
    days: num('LOADTEST_DAYS', MEDIUM_SCALE.days),
    propertiesPerAgency: num('LOADTEST_PROPERTIES_PER_AGENCY', MEDIUM_SCALE.propertiesPerAgency),
    clUsersPerAgency: num('LOADTEST_CL_USERS_PER_AGENCY', MEDIUM_SCALE.clUsersPerAgency),
  };
}

export interface PlannedTenant {
  id: string;
  name: string;
  legalName: string;
  prefix: string;
}

export interface PlannedBranch {
  id: string;
  tenantId: string;
  name: string;
}

export interface PlannedUser {
  id: string;
  role: SeedUserRole;
  tenantId: string | null;
  branchId: string | null;
  name: string;
  email: string;
}

export interface PlannedInspector {
  id: string;
  userId: string;
  name: string;
  email: string;
  phone: string;
}

export interface PlannedProperty {
  id: string;
  tenantId: string;
  branchId: string;
  code: string;
  street: string;
  suburb: string;
  state: string;
  postcode: string;
  lat: number;
  lng: number;
}

/** A simulated user the load tools authenticate as (one minted token each). */
export interface TokenSubject {
  /** Stable human label, e.g. `CL_ADMIN:agency-3`. */
  label: string;
  role: SeedUserRole;
  userId: string;
  tenantId: string | null;
  branchId: string | null;
  inspectorId: string | null;
}

export interface LoadPlan {
  config: LoadScaleConfig;
  tenants: PlannedTenant[];
  branches: PlannedBranch[];
  users: PlannedUser[];
  inspectors: PlannedInspector[];
  properties: PlannedProperty[];
  tokenSubjects: TokenSubject[];
}

// Sydney CBD anchor — properties are jittered around it so PostGIS regions,
// the execution-density grid and the map have realistic spread.
const SYDNEY_LAT = -33.8688;
const SYDNEY_LNG = 151.2093;
const SUBURBS = [
  ['Sydney', '2000'],
  ['Surry Hills', '2010'],
  ['Newtown', '2042'],
  ['Bondi', '2026'],
  ['Parramatta', '2150'],
  ['Chatswood', '2067'],
  ['Manly', '2095'],
  ['Glebe', '2037'],
] as const;

/** Deterministic pseudo-jitter in [-span, span] from a label. */
function jitter(label: string, span: number): number {
  const h = createHash('sha256').update(label).digest();
  const unit = h.readUInt32BE(0) / 0xffffffff; // [0,1)
  return (unit * 2 - 1) * span;
}

/**
 * Build the full deterministic entity plan from a scale config. Pure: no DB,
 * no randomness, no clock. Called by the seeder (to create rows), the token
 * minter (to sign one token per `tokenSubject`) and the tests.
 */
export function planLoad(config: LoadScaleConfig): LoadPlan {
  const tenants: PlannedTenant[] = [];
  const branches: PlannedBranch[] = [];
  const users: PlannedUser[] = [];
  const inspectors: PlannedInspector[] = [];
  const properties: PlannedProperty[] = [];
  const tokenSubjects: TokenSubject[] = [];

  // Platform roles (cross-tenant, no tenant_id).
  const amId = deterministicUuid('loadtest:user:AM');
  const opId = deterministicUuid('loadtest:user:OP');
  users.push({ id: amId, role: 'AM', tenantId: null, branchId: null, name: 'LoadTest Admin Master', email: `am@${LOADTEST_EMAIL_DOMAIN}` });
  users.push({ id: opId, role: 'OP', tenantId: null, branchId: null, name: 'LoadTest Operator', email: `op@${LOADTEST_EMAIL_DOMAIN}` });
  tokenSubjects.push({ label: 'AM', role: 'AM', userId: amId, tenantId: null, branchId: null, inspectorId: null });
  tokenSubjects.push({ label: 'OP', role: 'OP', userId: opId, tenantId: null, branchId: null, inspectorId: null });

  for (let a = 0; a < config.agencies; a++) {
    const tenantId = deterministicUuid(`loadtest:tenant:${a}`);
    tenants.push({
      id: tenantId,
      name: `${LOADTEST_TENANT_LEGAL_PREFIX} ${a + 1}`,
      legalName: `${LOADTEST_TENANT_LEGAL_PREFIX} ${a + 1} Pty Ltd`,
      prefix: `${LOADTEST_APPOINTMENT_PREFIX}${a + 1}`,
    });

    // Two branches per agency.
    const branchIds: string[] = [];
    for (let b = 0; b < 2; b++) {
      const branchId = deterministicUuid(`loadtest:branch:${a}:${b}`);
      branchIds.push(branchId);
      branches.push({ id: branchId, tenantId, name: `Agency ${a + 1} Branch ${b + 1}` });
    }

    // One CL_ADMIN + N CL_USER per agency.
    const adminId = deterministicUuid(`loadtest:user:CL_ADMIN:${a}`);
    users.push({ id: adminId, role: 'CL_ADMIN', tenantId, branchId: branchIds[0]!, name: `Agency ${a + 1} Admin`, email: `cladmin${a}@${LOADTEST_EMAIL_DOMAIN}` });
    tokenSubjects.push({ label: `CL_ADMIN:agency-${a}`, role: 'CL_ADMIN', userId: adminId, tenantId, branchId: branchIds[0]!, inspectorId: null });

    for (let u = 0; u < config.clUsersPerAgency; u++) {
      const userId = deterministicUuid(`loadtest:user:CL_USER:${a}:${u}`);
      const branchId = branchIds[u % branchIds.length]!;
      users.push({ id: userId, role: 'CL_USER', tenantId, branchId, name: `Agency ${a + 1} User ${u + 1}`, email: `cluser${a}_${u}@${LOADTEST_EMAIL_DOMAIN}` });
      tokenSubjects.push({ label: `CL_USER:agency-${a}:${u}`, role: 'CL_USER', userId, tenantId, branchId, inspectorId: null });
    }

    // Properties per agency, jittered around Sydney.
    for (let p = 0; p < config.propertiesPerAgency; p++) {
      const label = `loadtest:property:${a}:${p}`;
      const [suburb, postcode] = SUBURBS[p % SUBURBS.length]!;
      properties.push({
        id: deterministicUuid(label),
        tenantId,
        branchId: branchIds[p % branchIds.length]!,
        code: `${LOADTEST_PROPERTY_CODE_PREFIX}-${a + 1}-${String(p + 1).padStart(4, '0')}`,
        street: `${p + 1} Test St`,
        suburb,
        state: 'NSW',
        postcode,
        lat: Number((SYDNEY_LAT + jitter(`${label}:lat`, 0.18)).toFixed(7)),
        lng: Number((SYDNEY_LNG + jitter(`${label}:lng`, 0.18)).toFixed(7)),
      });
    }
  }

  // Inspectors (platform-scoped) each with a linked INSP user.
  for (let i = 0; i < config.inspectors; i++) {
    const inspectorId = deterministicUuid(`loadtest:inspector:${i}`);
    const userId = deterministicUuid(`loadtest:user:INSP:${i}`);
    const email = `insp${i}@${LOADTEST_EMAIL_DOMAIN}`;
    users.push({ id: userId, role: 'INSP', tenantId: null, branchId: null, name: `LoadTest Inspector ${i + 1}`, email });
    inspectors.push({ id: inspectorId, userId, name: `LoadTest Inspector ${i + 1}`, email, phone: `+6140${String(1000000 + i).slice(-7)}` });
    tokenSubjects.push({ label: `INSP:${i}`, role: 'INSP', userId, tenantId: null, branchId: null, inspectorId });
  }

  return { config, tenants, branches, users, inspectors, properties, tokenSubjects };
}
