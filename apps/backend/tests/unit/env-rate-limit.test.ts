import { describe, expect, it } from 'vitest';
import { validateEnv } from '../../src/main/env';

/**
 * RATE_LIMIT_GLOBAL_MAX is the env knob that lets a single-IP load generator
 * measure app capacity instead of the anti-abuse guard. Production never sets
 * it, so the default MUST stay 200.
 */
const BASE = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_PRIVATE_KEY: 'x',
  JWT_PUBLIC_KEY: 'x',
  NODE_ENV: 'development',
} as const;

describe('RATE_LIMIT_GLOBAL_MAX', () => {
  it('defaults to 200 when unset (production ceiling)', () => {
    expect(validateEnv({ ...BASE }).RATE_LIMIT_GLOBAL_MAX).toBe(200);
  });

  it('is overridable for load runs', () => {
    expect(validateEnv({ ...BASE, RATE_LIMIT_GLOBAL_MAX: '1000000' }).RATE_LIMIT_GLOBAL_MAX).toBe(1_000_000);
  });

  it('rejects a non-positive value', () => {
    expect(() => validateEnv({ ...BASE, RATE_LIMIT_GLOBAL_MAX: '0' })).toThrow();
  });
});
