import { defineConfig } from 'tsup';

export default defineConfig({
  // Object entries pin output names so we keep `dist/server.js` flat at
  // the root (the path expected by the Dockerfile `CMD`). Adding the
  // provision script as a second entry without this map would relocate
  // the server bundle to `dist/src/main/server.js` and crash-loop the
  // Fly.io machines on boot (the failure mode that took staging down on
  // 2026-04-20T22:57Z).
  entry: {
    server: 'src/main/server.ts',
    // Operational script: bundled so it ships inside the production image
    // without pulling tsx into prod deps. Runs via
    //   `node dist/provision-qa-users.js`
    // as part of the Fly.io release_command chain.
    'provision-qa-users': 'prisma/provision-qa-users.ts',
    // One-shot prod seed: upserts platform-default notification templates.
    // Run once after first production deploy via:
    //   fly ssh console -a properfy-prod -C "cd /app && node apps/backend/dist/seed-platform-notification-templates.js"
    'seed-platform-notification-templates': 'src/scripts/seed-platform-notification-templates.ts',
    // One-shot repair for properties the appointment import left without a
    // branch (fixed at the source in #971; this heals the existing rows).
    // Dry run by default — pass --apply to write:
    //   fly ssh console -a properfy-prod -C \
    //     "cd /app/apps/backend && node dist/backfill-property-branch.js"
    'backfill-property-branch': 'src/scripts/backfill-property-branch.ts',
    // One-shot repair for cross-checked DONE appointments whose financial
    // ledger entries never got created (the 'SYSTEM' initiator FK bug). Fixed
    // at the source in the same change; this heals the stuck prod rows.
    // Dry run by default — pass --apply to write:
    //   fly ssh console -a properfy-api -C \
    //     "cd /app/apps/backend && node dist/backfill-financial-entries-on-done.js --apply"
    'backfill-financial-entries-on-done': 'src/scripts/backfill-financial-entries-on-done.ts',
    // Read-only report of what the empty-group cancellation sweep
    // (service-group.cancel-empty) would act on. The sweep is unscoped by tenant,
    // so this is how an operator sizes the backlog before the first run. Bundled so
    // it can be inspected in-container without exporting database credentials to a
    // workstation:
    //   fly ssh console -a properfy-prod -C \
    //     "cd /app/apps/backend && node dist/dry-run-cancel-empty-groups.js"
    'dry-run-cancel-empty-groups': 'src/scripts/dry-run-cancel-empty-groups.ts',
    // Production first-admin one-shot — the only user-creating artifact
    // allowed in prod. Refuses if an AM already exists:
    //   fly ssh console -a properfy-api -C \
    //     "cd /app && node apps/backend/dist/provision-admin.js --email <admin-email>"
    'provision-admin': 'src/scripts/provision-admin.ts',
    // Legacy permanent re-geocoding one-off (TASK-X02-2). Bundled so OPS can run
    // it in-container without exporting DB credentials or pulling tsx into prod.
    // Dry run by default; pass --apply to write. Run via (DEV shown; prod uses
    // -a properfy-api):
    //   fly ssh console -a properfy-api-dev -C "cd /app && node apps/backend/dist/regeocode-permanent.js"
    // The emitted filename MUST stay `regeocode-permanent.js` - the script's
    // isDirectInvocation only runs main() when argv[1] ends with that name.
    // See docs/runbooks/regeocode-permanent.md.
    'regeocode-permanent': 'src/scripts/regeocode-permanent.ts',
    // DEV-only demo seed for the #8 report-sync "awaiting sync" feature:
    // creates/resets two SCHEDULED jobs for insp@pedroalvs.com (today + a linked
    // app -> modal; yesterday + no app -> add an app then retest). Idempotent.
    //   fly ssh console -a properfy-api-dev -C \
    //     "cd /app/apps/backend && node dist/seed-report-sync-test-dev.js"
    'seed-report-sync-test-dev': 'src/scripts/seed-report-sync-test-dev.ts',
  },
  format: ['esm'],
  target: 'node24',
  platform: 'node',
  sourcemap: true,
  clean: true,
  splitting: false,
  // Bundle everything except node_modules externals
  noExternal: [/@properfy\/shared/],
  // Don't bundle node_modules (prisma, fastify, etc.)
  external: [
    /^[^./]/,  // everything not starting with . or /
  ],
  banner: {
    js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);",
  },
});
