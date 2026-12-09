/**
 * Mint one RS256 access token per simulated user, straight from the JwtService —
 * no login round-trip (bypasses the 30/min login rate limit and AM 2FA), and one
 * distinct token per user so the per-token rate-limit buckets on live-day /
 * locked-time / alert-thresholds don't collapse onto a single bucket.
 *
 * The auth middleware verifies only the JWT (no session-row lookup), so a
 * synthetic `sid` is fine; for CL_* it checks the tenant is ACTIVE, which the
 * seeder guarantees.
 *
 * Writes `load-testing/tokens.json` (k6) and `load-testing/tokens.csv`
 * (Postman dataset). Token TTL defaults to 12h (LOADTEST_TOKEN_TTL_MIN).
 *
 * Run (after seed): cd apps/backend && npx tsx --env-file .env src/scripts/load-test/mint-tokens.ts
 */

import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
import { JwtService } from '../../modules/auth/application/services/jwt.service';
import { planLoad, resolveScaleConfig, deterministicUuid, type TokenSubject } from './shared';

function requireEnv(key: string): string {
  const v = process.env[key];
  if (!v) {
    console.error(`Missing ${key}. Run with --env-file .env from apps/backend.`);
    process.exit(1);
  }
  return v;
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== 'true') {
    console.error('Refusing to mint load-test tokens with NODE_ENV=production. Set ALLOW_PROD_SEED=true to override.');
    process.exit(1);
  }

  const ttlMinutes = Number.parseInt(process.env.LOADTEST_TOKEN_TTL_MIN ?? '720', 10);
  const jwt = new JwtService({
    // Same \n normalization the composition root applies (container.ts).
    privateKeyPem: requireEnv('JWT_PRIVATE_KEY').replace(/\\n/g, '\n'),
    publicKeyPem: requireEnv('JWT_PUBLIC_KEY').replace(/\\n/g, '\n'),
    keyId: process.env.JWT_KEY_ID ?? 'properfy-key-v1',
    accessTokenTtlMinutes: ttlMinutes,
  });

  const config = resolveScaleConfig();
  const { tokenSubjects } = planLoad(config);

  const minted = await Promise.all(
    tokenSubjects.map(async (s: TokenSubject) => ({
      label: s.label,
      role: s.role,
      userId: s.userId,
      tenantId: s.tenantId,
      inspectorId: s.inspectorId,
      token: await jwt.signAccessToken({
        sub: s.userId,
        tenant_id: s.tenantId,
        role: s.role,
        branch_id: s.branchId,
        inspector_id: s.inspectorId,
        sid: deterministicUuid(`loadtest:sid:${s.label}`),
      }),
    })),
  );

  const outDir = process.env.LOADTEST_OUT ?? path.resolve(process.cwd(), '..', '..', 'load-testing');
  // Token files are credentials: owner-only dir + files (0700 / 0600).
  mkdirSync(outDir, { recursive: true, mode: 0o700 });

  const json = {
    generatedAt: new Date().toISOString(),
    ttlMinutes,
    baseUrl: process.env.LOADTEST_BASE_URL ?? 'http://localhost:3000',
    counts: minted.reduce<Record<string, number>>((acc, m) => ({ ...acc, [m.role]: (acc[m.role] ?? 0) + 1 }), {}),
    subjects: minted,
  };
  writeFileSync(path.join(outDir, 'tokens.json'), JSON.stringify(json, null, 2), { mode: 0o600 });

  const csv = ['label,role,token', ...minted.map((m) => `${m.label},${m.role},${m.token}`)].join('\n');
  writeFileSync(path.join(outDir, 'tokens.csv'), csv, { mode: 0o600 });

  // Filled Postman environment (one representative token per role) next to the
  // committed template, so the collection is importable and runnable at once.
  const first = (role: string): string => minted.find((m) => m.role === role)?.token ?? '';
  const env = {
    id: 'properfy-load-env-local',
    name: 'Properfy Load (local)',
    values: [
      { key: 'baseUrl', value: json.baseUrl, enabled: true },
      { key: 'amToken', value: first('AM'), enabled: true },
      { key: 'opToken', value: first('OP'), enabled: true },
      { key: 'clAdminToken', value: first('CL_ADMIN'), enabled: true },
      { key: 'clUserToken', value: first('CL_USER'), enabled: true },
      { key: 'inspToken', value: first('INSP'), enabled: true },
    ],
    _postman_variable_scope: 'environment',
  };
  const postmanDir = path.join(outDir, 'postman');
  mkdirSync(postmanDir, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(postmanDir, 'properfy.local.postman_environment.json'), JSON.stringify(env, null, 2), { mode: 0o600 });

  console.log(`\n=== mint-tokens ===`);
  console.log(`Minted ${minted.length} tokens (TTL ${ttlMinutes} min) by role:`, json.counts);
  console.log(`Wrote ${path.join(outDir, 'tokens.json')}, tokens.csv and postman/properfy.local.postman_environment.json`);
  console.log(`baseUrl = ${json.baseUrl} (override with LOADTEST_BASE_URL)\n`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
