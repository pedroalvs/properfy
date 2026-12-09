import { describe, it, expect } from 'vitest';
import {
  deterministicUuid,
  resolveScaleConfig,
  planLoad,
  MEDIUM_SCALE,
  LOADTEST_EMAIL_DOMAIN,
  LOADTEST_PROPERTY_CODE_PREFIX,
  type LoadScaleConfig,
} from './shared';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('deterministicUuid', () => {
  it('produces an RFC-4122 v4 UUID', () => {
    expect(deterministicUuid('loadtest:tenant:0')).toMatch(UUID_RE);
  });

  it('is stable for the same label and distinct for different labels', () => {
    expect(deterministicUuid('a')).toBe(deterministicUuid('a'));
    expect(deterministicUuid('a')).not.toBe(deterministicUuid('b'));
  });
});

describe('resolveScaleConfig', () => {
  it('defaults to MEDIUM_SCALE when env is empty', () => {
    expect(resolveScaleConfig({})).toEqual(MEDIUM_SCALE);
  });

  it('overrides from env and ignores non-positive/garbage values', () => {
    const cfg = resolveScaleConfig({
      LOADTEST_AGENCIES: '5',
      LOADTEST_INSPECTORS: '0', // ignored (not positive)
      LOADTEST_APPTS_PER_DAY: 'abc', // ignored (NaN)
    });
    expect(cfg.agencies).toBe(5);
    expect(cfg.inspectors).toBe(MEDIUM_SCALE.inspectors);
    expect(cfg.apptsPerDay).toBe(MEDIUM_SCALE.apptsPerDay);
  });
});

describe('planLoad', () => {
  const small: LoadScaleConfig = {
    agencies: 3,
    inspectors: 7,
    apptsPerDay: 10,
    days: 4,
    propertiesPerAgency: 6,
    clUsersPerAgency: 2,
  };
  const plan = planLoad(small);

  it('creates the expected entity counts', () => {
    expect(plan.tenants).toHaveLength(3);
    expect(plan.branches).toHaveLength(3 * 2);
    expect(plan.properties).toHaveLength(3 * 6);
    expect(plan.inspectors).toHaveLength(7);
    // users = AM + OP + per agency (1 CL_ADMIN + 2 CL_USER) + 7 INSP
    expect(plan.users).toHaveLength(2 + 3 * (1 + 2) + 7);
  });

  it('emits one token subject per non-user-less principal referencing a real user', () => {
    // AM + OP + per agency (1 admin + 2 users) + 7 inspectors
    expect(plan.tokenSubjects).toHaveLength(2 + 3 * 3 + 7);
    const userIds = new Set(plan.users.map((u) => u.id));
    for (const s of plan.tokenSubjects) {
      expect(userIds.has(s.userId)).toBe(true);
    }
  });

  it('links every INSP token subject to a planned inspector id', () => {
    const inspectorIds = new Set(plan.inspectors.map((i) => i.id));
    for (const s of plan.tokenSubjects.filter((t) => t.role === 'INSP')) {
      expect(s.inspectorId).not.toBeNull();
      expect(inspectorIds.has(s.inspectorId!)).toBe(true);
    }
  });

  it('marks every row so cleanup can find it', () => {
    expect(plan.tenants.every((t) => t.legalName.startsWith('LoadTest Agency'))).toBe(true);
    expect(plan.users.every((u) => u.email.endsWith(`@${LOADTEST_EMAIL_DOMAIN}`))).toBe(true);
    expect(plan.properties.every((p) => p.code.startsWith(`${LOADTEST_PROPERTY_CODE_PREFIX}-`))).toBe(true);
  });

  it('is deterministic across calls', () => {
    const again = planLoad(small);
    expect(again.tenants.map((t) => t.id)).toEqual(plan.tenants.map((t) => t.id));
    expect(again.tokenSubjects.map((t) => t.userId)).toEqual(plan.tokenSubjects.map((t) => t.userId));
  });

  it('keeps CL_USER accounts tenant-pinned (required for checkTenantActive)', () => {
    for (const u of plan.users.filter((x) => x.role === 'CL_USER' || x.role === 'CL_ADMIN')) {
      expect(u.tenantId).not.toBeNull();
      expect(u.branchId).not.toBeNull();
    }
    for (const u of plan.users.filter((x) => x.role === 'AM' || x.role === 'OP' || x.role === 'INSP')) {
      expect(u.tenantId).toBeNull();
    }
  });
});
