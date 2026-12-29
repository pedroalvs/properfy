# Backend (Node.js API) – Guidance for Claude Code

This file gives you (Claude Code) concrete backend rules for the Properfy project.

- You are working inside **`apps/backend/`** of a monorepo.
- The root `CLAUDE.md` defines the **business domain, roles, multi-tenant rules, state machine and API contracts**.
- This file focuses on **Fastify, Clean Architecture, Prisma, pg-boss, auth, security and observability**.

You MUST:

- Respect the multi-tenant model and business rules defined in the root `CLAUDE.md`.
- Follow Clean Architecture strictly: domain → application → infrastructure → interfaces.
- Use **Zod** for input validation.
- Follow the project structure, naming and response patterns described here.

---

## 1. Tech stack

- **Runtime:** Node.js 24
- **Framework:** Fastify 4
- **Architecture:** Clean Architecture (monolith)
- **ORM:** Prisma 6
- **Database:** PostgreSQL (Supabase as infrastructure)
- **Connection pool:** PgBouncer
- **Queue:** pg-boss 9 (PostgreSQL-backed — no Redis required)
- **Auth:** Internal JWT (RS256 with `kid` rotation)
- **Validation:** Zod
- **Tests:** Vitest (unit/integration) + Supertest (API) + testcontainers (real PostGIS, `test:integration:db`)
- **Package manager:** pnpm
- **Commits:** Conventional Commits

Never change the core stack unless explicitly requested.

---

## 2. Development commands

```bash
# Install dependencies
pnpm install

# Run development server
pnpm dev

# Run tests
pnpm test

# Run tests in watch mode
pnpm test:watch

# Lint
pnpm lint

# Typecheck
pnpm typecheck

# Generate Prisma client (required before typecheck/tests)
pnpm prisma:generate

# Create/apply a migration (dev)
pnpm prisma:migrate --name <migration_name>

# Validate the schema (CI also replays every migration twice on a fresh PostGIS DB)
pnpm exec prisma validate

# Unit / route-integration tests (default suite; excludes tests/integration/db)
pnpm test            # or test:unit / test:integration

# Real-database integration tests (testcontainers, serial)
pnpm test:integration:db

# Regenerate the OpenAPI spec (then `pnpm --filter shared generate:types`, or `pnpm generate:api` from the root)
pnpm generate:openapi

# Seed database
pnpm prisma:seed

# Build
pnpm build
```

### Load / stress-test scripts (`src/scripts/load-test/`)

A reusable suite for the pre-production load/stress exercise. `shared.ts` is the pure,
deterministic planner (no DB) consumed by all of them + its unit test; scale comes from
`LOADTEST_*` env vars (defaults = "Médio": 20 agencies, 100 inspectors, 500 appts/day ×
30 days). All rows are marked (`LoadTest Agency*` / `@loadtest.local` / `LT-*`) for cleanup.

```bash
npx tsx --env-file .env src/scripts/load-test/seed.ts          # idempotent multi-tenant seed (+ executions for DONE)
npx tsx --env-file .env src/scripts/load-test/mint-tokens.ts   # one RS256 token per simulated user → ../../load-testing/tokens.*
npx tsx --env-file .env src/scripts/load-test/perf-queries.ts  # EXPLAIN ANALYZE of the heaviest reads
npx tsx --env-file .env src/scripts/load-test/cleanup.ts       # remove everything by marker
```

`mint-tokens.ts` signs straight from `JwtService` (no login round-trip / no session row — the
auth middleware verifies only the JWT), reusing the container's `\n` key normalization; it
writes to `load-testing/` (git-ignored tokens). k6 + Postman artifacts and the run guide live
in the repo-root `load-testing/` directory (`load-testing/README.md`).

A one-command **production-shaped Docker stack** lives in `load-testing/docker/`
(`docker-compose.loadtest.yml` + `nginx.conf`): two identical API machines capped
**1 vCPU / 1 GB** each (mirroring `fly.production.toml`'s `shared-cpu-1x`/1gb ×2) behind an
nginx round-robin LB, plus PostgreSQL/PostGIS + the migrator. It boots in strict
`NODE_ENV=production` with externals stubbed. The env knob **`RATE_LIMIT_GLOBAL_MAX`**
(`env.ts`, default **200** — unchanged in production) is set high only in the load stack so a
single-IP generator measures app capacity rather than the per-IP anti-abuse guard; the
per-token heavy-endpoint buckets stay in force. Last Phase-A result: the 2×1-vCPU tier served
the Médio dataset (15 k appointments) with **zero 5xx/timeouts up to 150 VUs**, SLA-safe at
~10–15 users / ~34–45 req/s, saturating ~99 req/s; the wall is app CPU, not the DB (heaviest
query 8.5 ms) — see `load-testing/readiness-report.md`.

---

## 3. Project layout

The backend follows Clean Architecture organized by domain modules:

```text
apps/backend/
├── src/
│   ├── modules/
│   │   ├── auth/
│   │   │   ├── domain/           # Entities, value objects, interfaces
│   │   │   ├── application/      # Use cases, DTOs, validators
│   │   │   ├── infrastructure/   # Prisma repos, external services
│   │   │   └── interfaces/       # Fastify routes, controllers
│   │   ├── app-credential/
│   │   ├── appointment/
│   │   ├── audit/
│   │   ├── billing/
│   │   ├── contact/
│   │   ├── dashboard/
│   │   ├── fy/                     # Fy agent integration (inbound API keys, bot:fy scope)
│   │   ├── inspector/
│   │   ├── inspector-notice/        # F02-1: notices + Web Push + SMS fallback (platform-scoped)
│   │   ├── inspector-execution/
│   │   ├── integration/            # Integrations Hub (provider config, dynamic providers)
│   │   ├── notification/
│   │   ├── pricing-rule/
│   │   ├── property/
│   │   ├── rental-tenant-portal/
│   │   ├── report/
│   │   ├── satisfaction-survey/
│   │   ├── service-group/          # includes the marketplace routes (marketplace.routes.ts)
│   │   ├── service-region/
│   │   ├── service-type/
│   │   ├── tenant/
│   │   └── user/
│   ├── shared/
│   │   ├── domain/               # Errors, AuditService (audit.ts), requireTenantScope, idempotency, clock
│   │   ├── application/          # Unit of work (runInTransaction), domain event bus, tenant cron tick
│   │   ├── infrastructure/       # Prisma client, logger, pg-boss queue, metrics, circuit breaker, rate limiter
│   │   └── interfaces/           # Error handler, auth/api-key middleware, role guard, response helpers
│   └── main/
│       ├── server.ts             # Fastify server setup
│       ├── env.ts                # Zod-validated environment
│       ├── routes.ts             # Route registration
│       ├── plugins.ts            # Plugin registration
│       ├── container.ts          # Dependency injection setup
│       └── workers.ts            # pg-boss worker registration
├── prisma/
│   ├── schema.prisma
│   ├── migrations/             # squashed to `20260806000000_v1_baseline`; new ones `YYYYMMDDhhmmss_name` (`prisma migrate dev`)
│   └── seed.ts
├── tests/
│   ├── unit/
│   ├── integration/              # route-level tests (Supertest, in-memory/stubbed deps)
│   │   └── db/                   # real PostGIS via testcontainers — excluded from `pnpm test`, run with `pnpm test:integration:db`
│   ├── fixtures/
│   └── helpers/
└── ...
```

`tests/` is outside the backend `tsconfig` include, so `pnpm typecheck` does not type-check tests; a broken test wiring shows up only when the test runs.

**Convention per module (e.g., `appointment/`):**

- `domain/` – Entities, value objects, repository interfaces, domain events. **No external dependencies.**
- `application/` – Use cases (one class per use case), DTOs, Zod validators. Depends only on domain.
- `infrastructure/` – Prisma repositories, external service adapters. Implements domain interfaces.
- `interfaces/` – Fastify route handlers, request/response mapping. Calls use cases.

**Dependency rule:**

```text
interfaces → application → domain
infrastructure → domain (implements ports/interfaces)
```

When you add a new module, follow this same structure.

---

## 4. Clean Architecture rules

### Domain layer

- Pure business logic, no framework imports.
- Entities with behavior methods.
- Repository interfaces (ports).
- Domain events defined here.
- Value objects for complex types.

### Application layer

- One use case = one class with an `execute()` method.
- DTOs and Zod schemas for input/output.
- Orchestrates domain logic and infrastructure via interfaces.
- No direct Prisma, Fastify or pg-boss imports.

### Infrastructure layer

- Implements repository interfaces from domain.
- Prisma repositories, queue producers, storage adapters, notification adapters.
- External service clients (SMS, email, maps).

### Interfaces layer

- Fastify route definitions and handlers.
- Request parsing and validation (call Zod schemas from application).
- Response mapping.
- No business logic – just parse, validate, call use case, map response.

---

## 5. Authentication & authorization

### JWT model

- **Access token:** RS256 with `kid`, TTL `JWT_ACCESS_TOKEN_TTL_MINUTES` (default and all environments: 60 minutes).
- **Refresh token:** rotative, 10-day validity, stored in sessions table.
- Claims: `sub` (user id), `tenant_id` (null for AM, OP and INSP), `role`, `branch_id`, `inspector_id`, `sid` (session id). Mapped to `AuthContext` (`userId`, `tenantId`, `role`, …).

### Roles

| Role | Code | Scope |
|---|---|---|
| Admin Master | `AM` | Platform-wide |
| Operator | `OP` | Operational, cross-tenant |
| Client Admin | `CL_ADMIN` | Own tenant |
| Client User | `CL_USER` | Own tenant, configurable permissions |
| Inspector | `INSP` | Own schedule |
| Rental tenant | `TNT` | Portal token only |
| System | `SYS` | Jobs and automatic transitions (cross-tenant) |

### Rules

- 2FA mandatory for `AM` from first version.
- Password policy: min 8 chars + uppercase + lowercase + number + special + blacklist.
- Audit: login, failure, lock, revoke, refresh, password change.
- Rate limiting on auth endpoints: per-route `rateLimit` config in `auth/interfaces/auth.routes.ts` (see `docs/runbooks/auth-and-sessions.md`).

### Inbound API keys & scopes

Inbound machine access uses the `api_keys` table + the `X-API-Key` header (`createApiKeyAuthMiddleware`, `shared/interfaces/`), which builds a machine `AuthContext` (`userId: 'api-key:<id>'`, cross-tenant `role` AM/OP, `tenantId: null`, `scopes`). Scopes are the shared `apiKeyScopeSchema` enum (`packages/shared/src/schemas/api-key.ts`): `bot:fy` (Fy agent) and `bot:mail` (Mail Bot - AutoLabs). `POST /v1/api-keys` (AM-only) passes `scopes` straight through — no per-route restriction.

Two scope-gate styles:
- **`requireScope(scope)`** — unconditional, so the route is **machine-only** (JWT principals never carry scopes). Used by the Fy routes (`/v1/integrations/fy/*`).
- **`requireScopeIfMachine(scope)`** (`shared/interfaces/require-scope-if-machine.ts`) — enforces the scope **only for machine principals**, so a human JWT keeps its normal RBAC. Used to let the **Mail Bot** key read the existing human routes **`GET /v1/appointments`**, **`GET /v1/contacts`**, **`GET /v1/contacts/:contactId`**, **`GET /v1/availability-slots`**, **`GET /v1/service-regions`** and **`POST /v1/service-regions/resolve`** (all read-only — resolve writes nothing). Those routes compose `createApiKeyAuthMiddleware(apiKeyRepo, authenticate)` + `requireScopeIfMachine(MAIL_BOT_SCOPE)` only when `apiKeyRepo` is wired into the route container (optional field, so JWT-only route tests need not provide it). The machine principal is OP/AM cross-tenant, so it clears those routes' AM/OP RBAC (CL/INSP are unaffected; `GET /v1/availability-slots` still 403s CL roles in-handler). Opting a human route in only adds a preHandler, so there is **no** OpenAPI/`api-types` change. The Mail Bot key is confined to those GETs (plus the read-only resolve POST) by construction — every other route is plain-JWT and 401s an `X-API-Key`-only request.

### Multi-tenant enforcement

1. Extract `tenantId` from JWT in middleware.
2. For tenant routes: **never** trust `tenantId` from request body/query – use JWT context.
3. Every repository method must scope by `tenantId`.
4. Cross-tenant roles (`AM`, `OP`, `SYS`) may read without a tenant predicate or target a tenant explicitly; resolve this with `requireTenantScope(actor, action)`, which throws for pinned roles without a tenant and for `INSP`/`TNT` on tenant-dispatching paths.
5. Never return or modify data of another tenant in tenant context.
6. Platform-scoped entities (no `tenant_id`; list in the root `CLAUDE.md` §7.1) are guarded by role and `inspectorId`, never by an absent tenant filter. Add the scoping integration test in the same PR as the entity.
7. Never return the inspector's raw latitude/longitude to `CL_*` roles, and **never write it to the audit log for anyone** (root `CLAUDE.md` §7.9): expose distance, accuracy and flags only. The check-in/out audit entries (`inspection.started`, `inspection.finished`, START/FINISH `inspection.geolocation_mismatch`, and the `inspection_execution.started`/`.finished` `after` snapshots) carry **no** inspector GPS — only `distanceMeters`/`accuracyMeters`/`outOfRadius`/`outOfWindow` (the START mismatch keeps the non-sensitive `propertyLatitude`/`propertyLongitude`). The raw coordinates live only on `inspection_executions` (AM/OP ops detail). Legacy audit rows that still hold coordinates stay masked on read for `CL_*` via `maskCoordinateKeys` (`modules/audit/domain/mask-coordinate-keys.ts`).

---

## 6. API conventions

- Style: REST, prefix `/v1`
- Success: direct response for single items; paginated with metadata for lists
- Pagination: `page`, `pageSize`, `sortBy`, `sortOrder` query params
- Error envelope:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human readable message",
    "details": [{ "field": "email", "message": "Invalid email" }]
  }
}
```

- Error codes are domain-specific strings (e.g. `AUTH_FORBIDDEN`, `TENANT_SCOPE_REQUIRED`); the HTTP status comes from the error class in `shared/domain/errors.ts`: `ValidationError` 400, `UnauthorizedError` 401, `ForbiddenError` 403, `NotFoundError` 404, `ConflictError` 409, 422 (unprocessable), 429 (rate limit, with `retryAfter`), 503 (storage not configured), 500 otherwise.
- `request_id` mandatory on every request and job (via middleware)

### Status transition endpoint

```text
POST /v1/appointments/:appointmentId/status-transitions
Body: { targetStatus, reason? }
```

All state transitions go through this single endpoint.

**Re-activation past-date guard (`execute-status-transition.use-case.ts`, check 6c).** Releasing an appointment back onto the board — `DRAFT`/`REJECTED` → `AWAITING_INSPECTOR` (the only two re-activation edges in `TRANSITION_RULES`) — is refused with `AppointmentDateInPastError` (422 `APPOINTMENT_DATE_IN_PAST`) when its `scheduled_date` is already before today in the **agency** timezone (`ITenantTimezoneLookup` → `PLATFORM_TIMEZONE` fallback; the optional lookup is the last ctor arg, wired in `container.ts`). **Date-only** (reuses the shared `validateNewSchedule`, acts only on `DATE_IN_PAST`): today is allowed and the slot time-of-day is ignored. Placed *after* the structural guards (3c service group, 6/6b inspector + tenant confirmation) so those errors still win; the accept step `AWAITING_INSPECTOR → SCHEDULED` is not a re-activation and is not guarded (its date was validated at release). Callers that drive a re-activation through this use case: the manual status-transition endpoint, bulk transition, **and the rental-tenant portal `join-group` flow** (`REJECTED → AWAITING_INSPECTOR`) — the portal path is safe because `reservePortalWindow` rewrites `scheduled_date` to the strictly-future group window *in the same transaction before* the guarded read, so it never trips the guard (do not reorder it to re-activate before the date is refreshed). Group add/accept re-activate via direct `appointmentRepo.update` (not this use case) and already sync the group's future date; the T-1 sweep writes directly.

### Group date-change force-confirm (PR2)

`POST /v1/service-groups/:groupId/schedule` accepts `confirmationStrategy: 'FORCE_CONFIRM'` (alongside `RESEND`/`NOTIFY_ONLY`) — the **atomic** "confirm on the tenants' behalf & move". `ChangeGroupScheduleUseCase` force-confirms every unconfirmed member **before** the move (then moves with `NOTIFY_ONLY` semantics), so a confirm failure aborts the move and **no "moved but still unconfirmed" state can persist** (the limbo the 19:00 sweep would auto-cancel). There is **no separate force-confirm route** — it is one request.

The force-confirm itself is `ForceConfirmGroupUseCase` (`service-group/application/use-cases/`, an **internal collaborator**, no HTTP route): it moves every unconfirmed, non-terminal member to `CONFIRMED` via `ConfirmationCycleService.confirm(..., 'OPERATOR_FORCED', null)` (O-11: `confirm` now **creates** the cycle when none exists; one `appointment.force_manual_confirmation` audit per member as the per-appointment `POST /v1/appointments/:id/force-confirmation`). Same RBAC gate (`AM`/`OP`/`CL_ADMIN`, or `CL_USER` with `force_confirmation`), tenant-pinned `CL_*` confirm **only their own agency's** members (groups are cross-tenant); idempotent (already-`CONFIRMED`/terminal skipped). In practice `…/schedule` is AM/OP-only, so only AM/OP reach `FORCE_CONFIRM`.

**Confirmation cycles & portal links (O-11 — generating a link never silently resets a confirmation).** `ConfirmationCycleService` (`appointment/application/services/confirmation-cycle.service.ts`) is the single owner of the `rental_tenant_confirmation_status` denorm + `active_confirmation_cycle_id`. A "CONFIRMED without an active cycle" is the **normal** state (the SCHEDULED-transition hook of spec 028 §4.2 was never built): the automatic email confirm, a forced confirm, and a group join all previously wrote only the denorm. Three rules now keep a confirmation durable:
- **(B) every confirmation opens its own cycle.** `confirm()` / `markUnavailable()`, when there is **no active cycle**, CREATE one (already `CONFIRMED` / `UNAVAILABLE`, pinned to the appointment's current `scheduled_date` + `${time_slot_start}-${time_slot_end}`) instead of throwing `ConfirmationCycleNotFoundError`. The old "write only the denorm field" fallbacks in the four callers (`force-manual-confirmation`, rental-tenant-portal `confirm-appointment`, service-group `join-group`, `report-unavailability`) are gone, and force-confirm's empty `catch {}` no longer swallows DB errors. A concurrent `@@unique([appointment_id, cycle_number])` race is replayed with `retryOnUniqueConflict(['cycle_number'], …)` for self-owned calls (a caller-owned tx rethrows for its owner to replay).
- **(A) legacy adopt + reopen.** `createInitial` (the link path) reads the appointment's status in-tx and preserves decision 2 whether or not a cycle already exists:
  - **No active cycle:** a **CONFIRMED** appointment is adopted into a CONFIRMED cycle (`confirmationSource` null, no contract/api-types change) — the link no longer resets it; any other status opens a fresh PENDING cycle (`NO_RESPONSE` never carries a cycle — `invalidateOnReject` supersedes + clears it — so it reopens here with the reset audit).
  - **Active cycle** (option B made confirmation/"can't attend" durable as a cycle): a CONFIRMED or matched-PENDING active cycle is left intact (token linked, no reset); an **UNAVAILABLE** active cycle is **re-opened to PENDING** via supersede-and-new (mirroring `rotateOnDateChange` / group rule 3, so the UNAVAILABLE cycle is preserved as history) plus the option-C reset audit — a new link for someone who said "can't" reopens the confirmation (decision 2) and reminders/escalations resume. **Without this branch, option B left the link merely attaching a token to the UNAVAILABLE cycle (the O-11 reopen regression fixed here).**
  "Same address/schedule" is unchanged; the group eligibility rule 3 (`portal-link-eligibility.ts`) is **untouched** — a CONFIRMED member of the current date is `SKIP_ALREADY_CONFIRMED`, an UNAVAILABLE/not-confirmed member is `SEND` and reopens through this same `createInitial` path; a stale CONFIRMED of another date still resets via `rotateOnDateChange` (RESEND preserved).
- **(C) appointment-level reset audit.** When a link operation actually changes the status, `ConfirmationCycleService` writes `appointment.rental_tenant_confirmation_reset` (`CONFIRMATION_RESET_AUDIT_ACTION`) with `entityType:'Appointment'`, `entityId`=appointment, `before`/`after`, the operator (`actorId`) and `metadata.cause` (`PORTAL_LINK_GENERATED` for the single `GeneratePortalTokenUseCase.createInitial` path / `GROUP_PORTAL_LINK_RESEND` for the group `rotateOnDateChange`), so the web `AuditTimeline` shows it (the old cycle audit used `entityId`=cycle and never appeared). The cause is threaded via the optional `ConfirmationResetAuditContext` last arg on `createInitial`/`rotateOnDateChange`. No migration, no contract/api-types change. Backfill of existing CONFIRMED-without-cycle rows (option E) is a deferred ops task, not in this PR.

**Group portal links are cross-tenant for OP (O-19 Fatia 1, D1/D2/D4).** The group "Send portal link" plan (`get-group-portal-link-plan.use-case.ts`), the send (`send-group-portal-links.use-case.ts`) and the `SEND_AFTER_RESET` tenant lock in `generate-portal-token.use-case.ts` scope the member set through `requireTenantScope(actor, …)`, **never** `role === 'AM'`: cross-tenant roles (AM **and** OP — OP always has `tenantId: null`) act on every agency in the (tenant-agnostic) group, while tenant-pinned `CL_*` stay confined to their own agency. The old `rows.filter(r => r.tenantId === actor.tenantId)` matched nothing for the null-tenant OP, so the dialog showed 0 and the send fanned out nothing. The eligibility guard (`portal-link-eligibility.ts` rule 2 — agency with rental-tenant notifications off), the per-day idempotency and the audit under the appointment's agency are unchanged.

### Move appointments between groups

Two AM/OP-only routes (`service-group/`) relink appointments that are **already in a
live group** to a different active group (no effect on ungrouped appointments — those
use add-to-group):

```text
POST /v1/service-groups/find-move-targets-for-appointments   read-only destination picker
POST /v1/service-groups/:groupId/move-appointments           (Idempotency-Key honoured) move into :groupId
```

- **Destination eligibility (`domain/group-move-eligibility.ts`):** active groups
  (`ADDABLE_GROUP_STATUSES` = DRAFT/PUBLISHED/ACCEPTED, same service type, spare
  capacity) scheduled **today or later**, with today's groups dropped **after the
  18:50 Sydney cutoff** (`GROUP_MOVE_SAME_DAY_CUTOFF_LOCAL_TIME`, shared; minute-granular via
  `zonedWallTimeToUtc`, modelled on the day-plan publication window). The lower-bound
  date (`moveTargetLowerBoundDate`) is computed by the use case and passed to
  `findMoveTargetsForAppointments`, which also excludes the appointments' own current
  groups. Each returned group carries a server-authoritative `isCurrentDay` flag.
- **`ServiceGroupValidator.canMoveToGroup`** mirrors `canAddToGroup` but **requires a
  live, non-terminal source** (`NOT_GROUPED` / `SOURCE_GROUP_NOT_ACTIVE`) and rejects
  `ALREADY_IN_TARGET`. `canAddToGroup` is untouched.
- **The move itself is atomic** — `PrismaServiceGroupRepository.moveAppointmentBetweenGroups`
  locks BOTH group rows `FOR UPDATE` (sorted-id order to avoid deadlocks, mirroring
  `commitAppointmentToAcceptedGroup`), relinks, reconciles status (DRAFT/PUBLISHED
  target → AWAITING_INSPECTOR + inspector cleared; ACCEPTED target → SCHEDULED under
  the committed inspector + target `confirmed_count++`) and decrements the source
  `confirmed_count` when the member was SCHEDULED in an ACCEPTED source. Guarded on the
  appointment still living in the source and the target still addable/committed →
  `GROUP_CHANGED`/`APPOINTMENT_CONFLICT` (retryable).
- **Current-day destination ⇒ tenant force-confirmed (D3):** when the target is
  scheduled for today (Sydney), `MoveAppointmentsToGroupUseCase` calls
  `ConfirmationCycleService.confirm(..., 'OPERATOR_FORCED', null)` **before** the move
  (same ordering guarantee as `ChangeGroupScheduleUseCase`'s FORCE_CONFIRM — a confirm
  failure aborts that item's move, so no moved-but-unconfirmed job the 19:00 sweep would
  auto-cancel). Audited `appointment.force_manual_confirmation` (`trigger:'group_move_current_day'`).
- Per-item mixed-result envelope; `appointment.moved_between_groups` audit + a single
  legal status-transition audit when the status changed. After the batch, each emptied
  source group runs `CancelEmptyGroupService.cancelIfDead`, and members newly SCHEDULED
  under the target's inspector emit `SERVICE_GROUP_EVENTS.MEMBERS_ADDED` (reuses the
  add-to-group notification path). Idempotent via `IIdempotencyService` (scope
  `group-move`, 2 h). New role-matrix key `appointment.move_to_group` (AM/OP). Groups are
  tenant-agnostic, so both AM and OP resolve the group cross-tenant. **No schema change,
  no migration.**

### Inspector field events (F03-2)

Two inspector actions from the PWA, both `Idempotency-Key`-required and INSP-only:

```text
POST /v1/inspector/appointments/:appointmentId/cant-do    → 200  "Can't do this job"
POST /v1/inspector/appointments/:appointmentId/late-notice → 201  "Running late"
```

- **cant-do** records an `InspectorFieldEvent` (`CANT_DO`) and, in the same transaction, runs `SCHEDULED → REJECTED` as **SYS** with reason code `INSPECTOR_UNABLE` (`ReportCantDoUseCase`); the existing reject side effects (unlink group, release inspector, `INSPECTION_REJECTED_AGENCY` email) run on commit. After commit it also audits (`inspector_field_event.cant_do`), alerts every active OP/AM by email (`INSPECTOR_UNABLE_ALERT` via `NotifyInspectorUnableService` — a per-recipient send failure is logged by `userId`, never the raw email; see the OP/AM fan-out PII-log convention under "Office digest") and emits `inspector_field_event.recorded.v1`. A check-in open at the time is marked `abandoned_at` (all execution readers then treat it as not started; a later `start` restarts the same row). `INSPECTOR_UNABLE` is **system-assigned only** — `SYSTEM_ONLY_REJECTION_CODES`, enforced in `execute-status-transition.use-case.ts`.
- **late-notice** records a `LATE_NOTICE` event and returns a server-computed `estimatedArrivalAt = max(reference, effectiveNoticeAt) + minutesLate` (`ReportLateNoticeUseCase` + `domain/late-notice.ts`). `reference` is the published-plan stop start when one exists, else the booked window start, read through the `IPublishedStopStartReader` port — F03 registers `NullPublishedStopStartReader` (always window start); TASK-F04-2 wires the real adapter. Allowed only on the job's civil day (agency tz) and only before check-in. No transition, no notification.

Field activity is read back through the appointment module:

```text
GET /v1/appointments/:appointmentId/field-activity  → 200  execution + field events
```

Same tenant scope as `GET /v1/appointments/:appointmentId`, but **INSP has no access (403)**. Agency roles (`CL_ADMIN`/`CL_USER`) never receive the inspector's raw lat/lng — `GetAppointmentFieldActivityUseCase` omits the coordinate keys for them (only distances/accuracy/flags remain). The appointment list/detail flatten the latest `CANT_DO` onto `inspectorIssue` (one batched `DISTINCT ON` query per page, no N+1) for AM/OP/CL only — `GetAppointmentUseCase` returns it as `null` for an INSP actor, since it carries another inspector's name/id (the list use case already excludes INSP from its roles). The inspector's own appointment detail (PWA) carries `lastFieldIssue` only when the latest `CANT_DO` is the actor's own (D28). The rental-tenant portal refuses "change time" for a `REJECTED` + `INSPECTOR_UNABLE` appointment (`isPortalChangeTimeBlocked`, `rental-tenant-portal/domain/portal-statuses.ts`) — only operations re-offer it.

### Execution density map (F09-1)

```text
GET /v1/map/execution-density?fromDate&toDate[&tenantId][&inspectorId]  → 200  check-in density grid
```

Inspector **check-in** (`inspection_executions.start_latitude/longitude`) density aggregated into a fixed ~100 m grid (`EXECUTION_DENSITY_GRID_SCALE = 1000` cells/degree), in module `inspector-execution/` (route `execution-density.routes.ts`, container key `executionDensity`). **Tenant-scoped** — unlike the platform-scoped inspector entities — through the `appointments.tenant_id` join (`inspection_executions` has no `tenant_id`). AM/OP read platform-wide and may filter by `tenantId`/`inspectorId`; `CL_ADMIN`/`CL_USER` are pinned to their JWT tenant, have `tenantId` ignored and `inspectorId` rejected (403), and may only request the **7/30/90-day presets ending today-Sydney** (`isExecutionDensityPreset`; a non-preset is 400 `PERIOD_NOT_A_PRESET`). RBAC key `map.execution_density`; the role gate runs **before** `requireTenantScope` (which throws a 500-shaped error for INSP/TNT).

Privacy rules (do not regress):

- **Density never returns an individual coordinate.** Aggregation happens **in the SQL** (`PrismaExecutionDensityReader`); the port `ExecutionDensityReader` has no method returning raw rows/coordinates — do not add one or fetch-then-aggregate in memory. Each cell is the fixed **center** (`cellCenter`), never the mean. The response schema strips any undeclared cell key (second barrier).
- **Cell index by integer scaling:** `FLOOR(start_latitude * ${scale}::int)::int` in `numeric`, never `/ 0.001` (a JS float binds `float8` and misplaces grid-line points). The TS mirror `toCellIndex` (decimal-string integer math) must stay exact against the SQL (tests G5a/D16).
- **k-anonymity for CL:** cells with `< MIN_CELL_COUNT_CL (3)` check-ins are hidden (AM/OP use `MIN_CELL_COUNT_GLOBAL = 1`); the floor is chosen by **scope type** (pinned tenant → 3), applied in SQL `HAVING` and re-filtered in the use case. CL is restricted to the fixed presets because a per-query `HAVING` does not survive a window-difference attack; the residual risk (differencing the 7/30/90 presets reveals day-band aggregates, never a single day) is accepted and documented.
- **The layer measures check-ins recorded, not services completed:** a `DONE → REJECTED` (`DONE_REJECTED`) appointment and a reopened one both **count** (a reopened one counts once, at the original `started_at` cell). Abandoned (`abandoned_at` set) and soft-deleted appointments are excluded; `(0,0)`/out-of-range coordinates count only in `excludedWithoutCoordinates`.

No schema change, no migration (reads `abandoned_at` from F03-2). The web consumer is TASK-F09-2.

### Live Day operations dashboard (F05-1, module `live-day/`)

```text
GET /v1/dashboard/live-day?date&includeGeometry&inspectorId   → 200  per-inspector operational read
GET /v1/dashboard/locked-time?from&to                         → 200  01.13 confirmation rate
GET|PUT /v1/inspectors/:inspectorId/alert-thresholds          → 200  per-inspector alert override (inspector.routes.ts)
```

The read model for the operations "Live Day" screen. **Cross-tenant AM/OP read (D14)** — no `tenant_id` predicate (precedent `PrismaInspectorWorkloadRepository`); documented exception to §5.6 / root §7.1, justified by "inspector is cross-tenant, AM/OP only" and proven by the scoping integration tests. Container key `liveDay`; routes `live-day/interfaces/live-day.routes.ts` (live-day + locked-time) and the two alert-threshold routes in `inspector/interfaces/inspector.routes.ts`. Per-user rate limit on all three (`keyGenerator` = sha256 of the `Authorization` header, IP fallback — `@fastify/rate-limit` runs it at `onRequest`, before auth; live-day 120/min, locked-time 30/min, alert-thresholds 30/min); the global per-IP limit still applies.

- **One aggregated `$queryRaw` per endpoint, ZERO Mapbox (D13).** `PrismaLiveDayReadRepository.getDay` (Algorithm §1) and `getLockedTime` (§7) each run exactly one statement with no external call, in any mode. All derivation is pure and in memory: `filterT1Visible` (reuses the F04 `T1VisibilityService`), `derive-inspector-state`/`-stop-progress`, `resolve-last-known-point`, `compute-accumulated-delay`, `plan-freshness` (STALE via the F04 `computeDayPlanFingerprint`, D17 — the fingerprint input mirrors `loadCandidates`/`configuredOriginFor` exactly or every plan would read false-STALE), `to-eta-inputs` → the shared F06 `projectStopEta`, `derive-alerts` (7 types, §5), `resolve-effective-thresholds`, `build-route-geometry`. `$queryRaw` hazards handled: instants rendered as ISO-UTC text in SQL (`to_char … "Z"`), coords `::float8`, counts `::int`, `json_agg` snake_case camelised in the repo.
- **Geometry is NEVER read from the DB (F04 Plan B).** PRs #072/#073/#074 dropped `day_plans.route_geometry`, so the Live Day route is ALWAYS an in-memory straight line (origin → coordinate-bearing stops), `routeApproximate` always true, built only when `includeGeometry=selected|all` requests it; the SQL is identical in all three modes (SC-003). `includeGeometry=all` over 60 inspectors → 400 `LIVE_DAY_TOO_MANY_ROUTES`; `selected` without `inspectorId` → 400 `LIVE_DAY_INSPECTOR_REQUIRED`; `date` after tomorrow → 400 `LIVE_DAY_DATE_TOO_FAR`.
- **Plan infeasibility is an indicator, not an 8th alert** (`routeFeasible`/`routeViolations` from `day_plans.feasible`/`day_plan_stops.late_s`, L-F04-05). Roster (D19): an inspector with no T-1-visible live stop and no active `CANT_DO` is excluded. `live_day.read`/`locked_time.read` info logs carry `durationMs`/`bodyBytes`/`rows` and NEVER inspector coordinates or tokens, including on error paths.
- **`inspectors.alert_overrides_json`** (`Json?`, platform-scoped, no `tenant_id`) holds the per-inspector `{ delayMinutes, notStartedMinutes }` override (each int 5–240 or null). Read/written through `IInspectorRepository.getAlertOverrides`/`setAlertOverrides`; the PUT last-write-wins, clears with both-null (DB NULL), is a no-op (no audit) when unchanged, and audits `inspector.alert_thresholds_updated` with `tenantId: null`. Platform default is the `liveDayAlerts` `PlatformSetting` key; OUT_OF_WINDOW reads the `fieldEvents.checkInWindowToleranceMinutes` tolerance (both via the F03 30 s cache). `GET /v1/dashboard/locked-time` denominator per D21 (tenant-driven `REJECTED` counted as not locked).
- **The not-started alert and the accumulated / per-stop delay prefer the routed ETA when it is still inside the stop's CURRENT booking window (D-12).** `baselineInstant` (`domain/stop-view.ts`) returns the plan's routed per-stop ETA (`service_start_at`) **only while that instant falls inside the current window** — `scheduled_date` + `time_slot_start`/`time_slot_end` in the agency tz, built from the LIVE appointment columns via `zonedWallTimeToUtc` (NOT the `windowStartInstant`/`windowEndInstant` helpers, which prefer the frozen stored `day_plan_stops.window_*` columns and would reintroduce staleness) — otherwise it falls back to the current window start. A reschedule moves the live window but does NOT rewrite the frozen stop columns (marking the plan STALE only bumps the plan status), so after a reschedule the frozen ETA lands outside the new window and is rejected (reschedule-safe); for a window WIDER than the service with no reschedule the ETA is still in-window and is used, so a cohort sharing one wide window is each measured from its own routed arrival rather than all from the window start. It **never** returns `published_service_start_at`. Consumed by `derive-alerts` (NOT_STARTED), `compute-accumulated-delay` and the per-stop `delayMinutes` in `get-live-day.use-case.ts`. The **Route ETA-accuracy** metric is unaffected: it lives in the day-plan module (`get-route-eta-accuracy.use-case.ts`), never reads `baselineInstant`, and stays on the **frozen** `published_service_start_at` (L-F04-15).

### Reliability index metrics (F07-1, module `reliability/`)

The pure compute engine for the inspector reliability index (03.4b / 03.5). **No HTTP route in F07-1** — the daily snapshot, recompute and AM/OP ranking API are TASK-F07-2; this task exposes only `container.reliability.metricsService` (`ReliabilityMetricsService`), consumed by the snapshot job and by F08. `computeMetric(metric, inspectorId, from, to)` and `computeAll(from, to, inspectorIds?)` work for **any** civil period (F07 uses the 30-day window; F08 reuses them per goal).

- **Eight metrics, pure `domain/` evaluators** (one file each): `PUNCTUALITY` (`punctuality.ts`), `GEOFENCE` (`geofence-compliance.ts`), `NO_STUCK` (`no-stuck.ts`, `finished−started > 6 h` via the moved `STUCK_THRESHOLD_HOURS` in `inspector-execution/domain/stuck-execution.ts`), `SATISFACTION` (survey rating, `< minimumRatings` → `null`), `LATE_NOTICE` (`late-notice.ts`, advance-notice vs published ETA), `CANT_ATTEND` (attendance), `VOLUME` (`volume-reference.ts` median + `volume-prorata.ts`), `DONE_REJECTED` (`NOT_EXECUTED` only). Weight per service = `durationMinutes + 1 × plannedTravelMinutes` (`service-weight.ts`, `RELIABILITY_TRAVEL_FACTOR = 1`); score + renormalisation in `metrics.ts`/`score.ts`; failure details (≤ 80 chars, no address/coordinate) in `metric-failures.ts`.
- **`inspector_id` is NULL after REJECTED/CANCELLED** (block 7c nulls it on every such transition), so a rejected/no-show service is **never** attributed from `appointments.inspector_id`. The reader attributes from, in order of case: a finished own `inspection_executions` row (EXECUTED), `appointments.inspector_id` for a current DONE without own execution (`DONE_WITHOUT_EXECUTION`), `inspector_field_events.inspector_id` (`CANT_ATTEND`), or `metadata_json->>'releasedInspectorId'` of the paired `appointment.status_transition` audit (later-rejected DONE and OP no-show). A DONE → REJECTED fact's code is read from `metadata_json->>'rejectionReasonCode'` of **its own paired transition** (nearest by `created_at`), never from `appointments.rejection_reason_code` (which a later re-rejection may overwrite); a legacy row without the key counts as "other code" (no fact).
- **Platform-scoped, NO `tenant_id` (D9, documented exception to §5.6 / root §7.1):** the inspector is cross-tenant (precedents `Inspector`, global `ServiceRegion`, `DayPlan`, `PlatformSetting`). Isolation is by RBAC — `CL_ADMIN`/`CL_USER`/`INSP`/`TNT` get 403 before any read (enforced on the TASK-F07-2 API). `inspection_executions` carries no `tenant_id`; the reader joins `appointments.tenant_id` only to resolve the agency timezone, never to scope.
- **Two new rejection codes (shared, L-F07-01/04), guarded in `execute-status-transition.use-case.ts`:** `INSPECTOR_NO_SHOW` (OP/AM, **only** `SCHEDULED → REJECTED`; not SYS, not CL) marks a `NO_SHOW_REJECTED` service that penalises **punctuality (NO_SHOW) and CANT_ATTEND (attendance)**; `NOT_EXECUTED` (AM, **only** `DONE → REJECTED`) is the **only** DONE → REJECTED code that penalises the inspector — it drives metric 8 (`DONE_REJECTED`); any other DONE → REJECTED code removes that DONE from the universe. `rejectionReasonCode ∉ allowedRejectionCodesFrom(status)` (or `INSPECTOR_NO_SHOW` with a SYS actor) → `RejectionCodeNotAllowedError` (422 `REJECTION_CODE_NOT_ALLOWED`). The guard also writes `metadata.rejectionReasonCode` on the transition audit; the 5 RBAC sources are unchanged.
- **One fixed pass, privacy by construction.** `PrismaReliabilityFactsReader` loads the whole period in **7 `$queryRaw` statements regardless of inspector count** (`load` = 3 + 3; `loadCompletedCounts` = 1 for the median), and **never selects a lat/lng column** (D12) — distances/accuracies/radius come back as `float8`/`int`. New index `inspection_executions_finished_at_idx` (`@@index([finished_at])`, migration `20261109000000`, expand-only) backs the execution branch; no new `audit_logs` index (`(action)` and `(entity_type, entity_id)` suffice). Real-DB coverage: `tests/integration/db/reliability-facts.reader.db.test.ts`.

### Reliability index snapshot & API (F07-2, module `reliability/`)

The daily snapshot, AM/OP read API and recompute built on the F07-1 engine. New table **`inspector_reliability_snapshots`** (one row per inspector per civil day, **no `tenant_id`** — D9 exception to §5.6 / root §7.1; migration `20261110000000`, expand-only, ordered after F07-1; FK to `inspectors` no-cascade; `@@unique([inspector_id, snapshot_date])`, `@@index([snapshot_date, score DESC])`, two CHECK constraints on `score`/`status`). Stores `metrics_json` (F07-1 `ReliabilityMetricResult[8]`) + `settings_json` (`weights`, `minimumVolume`, `minimumRatings`, `toleranceMinutes`, `volumeReference`). Retained 400 days (`RELIABILITY_SNAPSHOT_RETENTION_DAYS`).

- **Routes (AM/OP only, action `reliability.view`):** `GET /v1/dashboard/inspector-performance` (ranking) and `GET /v1/dashboard/inspector-performance/:inspectorId` (detail). The use cases `assertRoles` **before any read** (CL_ADMIN/CL_USER/INSP → 403 `FORBIDDEN` + `authorization.denied`, no repo access; TNT/no token → 401). Agencies never see the index (D4); INSP's own index is F08. `position` is the **platform-wide** competition ranking (R2). The response schema strips any undeclared key (no coordinate/email/phone reaches the client); failures are capped at 20 with location-free `detail`. `isStale = snapshotDate < today-Sydney`; `settingsUpdatedAt` = `platform_settings.updated_at` of `reliabilityIndex`.
- **Jobs (`workers.ts`, Sydney tz):** `reliability.compute-snapshots` (`15 4 * * *`, `teamSize/teamConcurrency 1`) — one pass for all non-deleted inspectors inside one `$transaction` serialized by `pg_advisory_xact_lock(hashtext('reliability.compute-snapshots'))` (04:15 is after `audit.retention`/`day-plan` purge and outside the DST skip); `deleteMany`+`createMany` per day (idempotent); only a `SCHEDULED` run purges rows older than 400 days and all rows of soft-deleted inspectors. `reliability.ensure-today` (`0 5-12 * * *`, no `singletonKey`) + a boot backfill re-enqueue a missing/failed day and an overdue recompute. Both run through `registerWorkers` (two new positional args before `logger`; both worker test sites + `EXPECTED_SCHEDULES` updated).
- **Recompute on save (03.A1):** a subscriber to the F03 `platform_setting.updated.v1` event enqueues `{ trigger: 'SETTINGS_CHANGED' }` only for key `reliabilityIndex`, with `startAfter = occurredAt + SETTINGS_RECOMPUTE_DELAY_SECONDS (35)` (covers the F03 30 s settings cache), `retryLimit 3`, **no `singletonKey`** (a dropped save would miss the recompute). This task never edits `update-platform-setting.use-case.ts` nor declares the event (R1). Settings are read **after** the lock.
- **Alert logs (`error`):** `reliability.snapshots_failed { snapshotDate, trigger, reason, attempt }` (any failure; `reason 'TIMEOUT'` for a tx timeout) and `reliability.recompute_overdue { settingsUpdatedAt, computedAt }` (weights saved > 15 min with no recompute). `reliability.snapshots_computed` / `reliability.snapshots_purged` are info. The `dlq-monitor` threshold is unchanged (a single failed job is below it, so the log is the signal). **Exported for F08:** `container.reliability.indexReader` (`ReliabilityIndexReader.getCurrentIndexes`, platform-wide position; `snapshotDate` may be earlier than today). Real-DB coverage: `tests/integration/db/reliability-snapshots.db.test.ts`.

---

### Inspector program — goals & rewards (F08-1, module `inspector-program/`)

Backend + shared foundation for inspector goals and cash rewards (contract 03.6–03.9, 03.13; criteria 03.A4/03.A5). Consumed by TASK-F08-2/3/4/5/6.

- **Platform-scoped, NO `tenant_id` (D12, documented exception to §5.6 / root §7.1):** `inspector_goals`, `reward_awards`, `goal_period_closures` (migration `20261111000000`, expand-only, after the F07 migrations; enums `GoalMetric`/`GoalComparator`/`RewardAwardStatus`; CHECK constraints live only in the migration SQL — scope-per-metric, comparator-per-metric, dates, positive values, `active = (deactivated_at IS NULL)`, `next_terms`, and `reward_awards_status_fields_chk` where a `VOID` may keep `paid_at` for the F08-6 void-after-paid). The inspector is cross-tenant (precedents `Inspector`, global `ServiceRegion`, `PlatformSetting`, `InspectorReliabilitySnapshot`). Isolation is by RBAC (AM/OP admin; INSP own data; CL_*/TNT → 403) and by `inspectorId`; no row stores an agency name, address or coordinate. Real-DB coverage: `tests/integration/db/inspector-program.repository.db.test.ts`.
- **One daily job `inspector-program.daily` (`45 4 * * *` Sydney, `workers.ts`, kill switch `INSPECTOR_PROGRAM_JOBS_ENABLED !== 'false'`).** `RunInspectorProgramDailyUseCase` runs COMPUTE steps for `SCHEDULED`/`STARTUP` (`CloseGoalPeriodsUseCase` → then `ScheduleMessagesRunStep`) and MESSAGE steps for `MESSAGES` (registered by TASK-F08-4). The 04:45 run never sends messages; it **enqueues** the 08:00 run on the SAME queue via `IJobQueue.enqueue(..., { startAfter: messagesRunAt(now), singletonKey: 'inspector-program.messages:<today>' })` — never a second `boss.schedule` (pg-boss 9 keeps one schedule per name, L-F08-01). Boot enqueues a `STARTUP` catch-up (singletonKey `inspector-program.daily`).
- **Closure (Algorithm B) is idempotent and definitive:** per `(goal, period)` one transaction inserts the `GoalPeriodClosure` (`createMany skipDuplicates`; `count 0` ⇒ already closed, skip), then one `PENDING` `RewardAward` per achiever with an **immutable goal snapshot** (`goal_title`/`metric`/`comparator`/`target`/`amount`/`scope_label` + `achieved_value`/`achieved_on`/`index_score_at_close`/`level_at_close`). One `computeAll` per `(periodStart, periodEnd, scopeKey)` group (never per inspector). `goalTermsForPeriod` supplies the terms in force; `next_*` terms are promoted (audit `inspector_goal.terms_applied`) once `today ≥ next_effective_from` and the goal is not mid-catch-up (L-F08-02). **DR2:** the closure uses the latest F07 snapshot ≤ today (`getCurrentIndexes`), stores it in `index_snapshot_date`, logs `warn inspector_program.index_snapshot_stale` when `< today`, and proceeds (null snapshot ⇒ null index/level/date); a late snapshot never re-closes a period. **DR4:** a later `NOT_EXECUTED` rejection never reopens a closed period.
- **F07 engine extension (owned here, behaviour-preserving):** `ReliabilityMetricsService.computeMetric`/`computeAll` gain an optional `{ regionId?, serviceTypeId? }` scope and `InspectorReliabilityComputation.completedServiceDates`. The scope adds `$6`/`$7` casts to the facts reader's Q1/Q2/Q3 (region = PostGIS `ST_Intersects`, any region status; NULL params ⇒ F07's exact result + query count). The volume-reference median (`loadCompletedCounts`) is **never** scoped.
- **Reward review (03.13).** A reward is a **system award (no human author)** so any AM/OP approves it, including whoever created the goal (DV2) — `approve` uses a `PENDING → APPROVED` CAS (`updateMany WHERE status='PENDING'`, 0 rows ⇒ re-read ⇒ 409), `void` a CAS. Both invoke `IRewardAwardApprovalHook` inside the transaction — the Q12 integration seam, now the real `BonusLedgerHook` (F08-6). There is **no manual reward payment** (`mark-paid`/`paidOn`); `PAID` is driven by the inspector invoice (F08-6, below).
- **Inspector surface + performance messages (F08-4).** `GET /v1/inspector/program` (INSP only, local `requireLinkedInspector` with the inspector-execution codes/messages; AM/OP/CL_*/TNT → 403, unlinked INSP → 400; returned **directly**, no `{ data }` envelope) — `GetInspectorProgramUseCase` composes the standing, active-goal progress (`description` server-rendered via `describeGoal`, `openCashTotal` = current-period goals only), the recent awards (`IRecentRewardAwardReader`, latest 50; never exposes `void_reason`) and the **anonymous ranking**. It also reads the `reliabilityIndex` platform setting (via the injected `IPlatformSettingsReader`) to expose `standing.index.minimumVolume` (the configured "Minimum services to be ranked"), which drives the PWA Challenges "N jobs for a score" / "appear once you have N jobs" copy (PR-04). The ranking (`domain/ranking-anonymiser.ts`, 03.A3) reads `ReliabilityIndexReader.getCurrentIndexes()` (whole-platform cohort, L-F08-07), orders by position then `sha256(snapshotDate:inspectorId)`, **drops the id before serialisation**, and empties `entries` below `RANKING_MINIMUM_COHORT = 5`. Three MESSAGE-phase steps (`application/steps/`) run **only** in the 08:00 `MESSAGES` run (never the 04:45 compute run): goal-reached (non-void awards from a 48 h scan — not `ctx.createdAwardIds` — grouped by `(inspector, periodEnd)` into one aggregated notice, dedupe `program-goals-reached:<id>:<periodEnd>`, copy via `domain/program-message-copy.ts`), level-change (reads only `findLatestSnapshotDate`/`findRowsByDate` for latest and latest-1, DR4; skips when `computeWeightsVersion` differs between the two days; 7-day guard via `IRecentProgramNoticeReader` over F02's `HasRecentSystemInspectorNoticeUseCase`, min-7-day spacing so exactly-7-days may send), and streak-risk. All publish `PERFORMANCE_MESSAGE` through F02 with `targetPath '/profile/challenges'`; each step swallows its own errors so one failure never stops the others. No new table/queue/schedule/worker.

### Financial read scope — list & summary (O-19 D8)

`ListFinancialEntriesUseCase` and `GetFinancialSummaryUseCase` resolve the tenant predicate by the **canonical classification** (`isCrossTenantRole`, `shared/domain/require-tenant-scope.ts`), never `role === 'AM'`. AM **and OP** are cross-tenant (DEC-003) and behave **identically**: both **honor an explicit `tenantId`** (the chosen agency → only that agency's rows) and, with none, read every agency. The earlier code pinned OP to its own (null) JWT tenant, so the picked agency was silently ignored and every agency appeared under its name (O-19 D8); OP now scopes to the chosen agency exactly like AM. A cross-tenant list by AM or OP (an explicit `tenantId`) writes a `financial_entry.cross_tenant_list` audit. **OP does not set `includePlatformBonus`** (O-19 D8): ORing the tenantless `INSPECTOR_BONUS` into a chosen agency's list would surface rows that are not that agency's, which AM never does — OP sees the platform bonus only on an **unscoped** read, via the bonus's own tenantless row. `CL_ADMIN`/`CL_USER` stay pinned to their own tenant and `INSP` to its `inspectorId`. (The `includePlatformBonus` filter flag remains in the repository with no setter after this fatia — kept for its OR predicate, pending a decision to remove it.)

### Inspector goal bonus in the ledger & invoice (F08-6 — Q12)

`INSPECTOR_BONUS` is the **only** `financial_entries` type with a **null `tenant_id`** (platform↔inspector leg; a biconditional CHECK `(entry_type='INSPECTOR_BONUS') = (tenant_id IS NULL)` keeps every other type tenant-scoped). The original entry is 1:1 with the reward (`reward_award_id UNIQUE`, `amount > 0`); a reversal carries `reference_entry_id` (→ original, `amount < 0`), never both — a partial unique index on `reference_entry_id` (WHERE `INSPECTOR_BONUS`) makes one reversal per original (raw `23505` → `BonusReversalAlreadyExistsError` 409). `reward_awards.inspector_invoice_id` (FK, set at invoice close) means "invoiced"; a CHECK requires it for `PAID`.

- **Only the inspector-program creates/voids a bonus.** The reward approval mints the entry inside the CAS transaction via `BonusLedgerHook` → `IBonusEntryWriter` (inspector-program `domain/` port, implemented by `PrismaFinancialEntryRepository`; `initiated_by_user_id` null — PR #1229). Voiding a **not-yet-invoiced** reward voids the entry; an **invoiced/`PAID`** reward is **AM-only** (`inspector_program.awards.void_invoiced`; OP → 403 "Only an Admin Master can void an invoiced reward") and creates the negative reversal. The void use case re-reads the invoice link **inside its transaction** so a concurrent close takes the reversal branch (race-safe). Generic billing actions (`void`/`update`/`approve`/`cancel`/`refund`) on a bonus entry → 409 `BONUS_ENTRY_MANAGED_BY_REWARD`.
- **Invoice sync** runs through `IRewardAwardInvoiceSync` (billing `domain/` port, implemented by `PrismaRewardAwardRepository`, injected as the last optional ctor arg): `assignNumberAndFreeze` links the period's approved rewards inside the freeze transaction (link-count ≠ frozen BONUS lines → rollback + 409 `INVOICE_LINES_CHANGED`); `markPaidInTransaction`/`reversePaymentInTransaction` (new CAS methods) set the rewards `PAID`/`APPROVED` atomically with the invoice write. `RequestInvoiceUseCase` rejects a period net total ≤ 0 with 422 `INVOICE_NON_POSITIVE_TOTAL`. The three invoice readers + `getInspectorEarningsSummary` include `INSPECTOR_BONUS`; `findApprovedPayoutLinesForSnapshot` reads bonus lines in a second query and interleaves by `effective_at`; `getSummary` reports `totalBonuses` (AM/OP). The PDF renders a BONUS line as Appointment "Bonus" + the description.
- **"This week" earnings (#26).** `GET /v1/inspector/earnings/summary` returns `weekApproved`/`weekPending` alongside the all-time `totalApproved`/`nextPayment`: the approved and pending INSPECTOR_PAYOUT(+BONUS) totals whose `effective_at` falls in the current Monday–Sunday **Sydney** week. `GetInspectorEarningsSummaryUseCase` derives the window with `platformWeekBoundaries(now)` (`shared/domain/timezone-date.ts` — composes `mondayOf`/`addCivilDays`/`parseDateInTimezone`, DST-correct, never the server tz) and passes it as a half-open UTC range `[weekFrom, weekTo)` to `getInspectorEarningsSummary(inspectorId, monthlyFrom, weekFrom, weekTo)`; the Prisma repo adds one `groupBy status` over `effective_at >= weekFrom AND < weekTo`. Inspector-only route; `api-types` regenerated. Real-DB coverage: `tests/integration/db/inspector-earnings-week.db.test.ts` (half-open boundary, status split, inspector isolation).
- **Agency isolation (never regress):** agencies see no bonus on any surface — the `tenant_id`/`AGENCY_VISIBLE_ENTRY_TYPES` filters drop the tenantless rows; `GET /v1/financial/entries/:id` 404s a bonus for CL; the agency summary's `totalBonuses` is always 0; the agency-scoped FINANCIAL report excludes it. OP sees the platform bonus on an **unscoped** list (the tenantless row), exactly like AM — **not** when scoped to a chosen agency (O-19 D8); INSP sees its own payouts + bonuses. Proven by `tests/integration/db/financial-entries-bonus-isolation.db.test.ts` and `financial-entries-bonus.db.test.ts`.
- **Standing (Algorithms D/E/F), `InspectorProgramStandingService`:** derives level (`resolveInspectorLevel`, no table), streak (`computeStreak`, smallest participated cycle), and on-demand partial progress (one `computeAll` per group; `countsSince`; `UPCOMING` within `UPCOMING_GOAL_LOOKAHEAD_DAYS = 7` without `computeAll`); `hasEarlyAccess` for TASK-F08-2.
- **Routes** (all `preHandler: authenticate`, AM/OP only; CL_*/INSP/TNT → 403): `GET/POST /v1/inspector-program/goals`, `GET/PATCH /v1/inspector-program/goals/:goalId`, `GET /v1/inspector-program/periods` (`direction=upcoming|past`), `GET /v1/inspector-program/awards`, `GET /v1/inspector-program/summary`, `POST /v1/inspector-program/awards/:awardId/approve|void` (`Idempotency-Key`). Region delete (`DELETE /v1/service-regions/:id`) gains `409 SERVICE_REGION_HAS_ACTIVE_GOALS` via the `IRegionGoalUsageChecker` port (`IGoalRepository.countActiveByScopeRegionId`).
- **Timezone (DR5):** periods, `starts_at`/`ends_at`/`next_effective_from`, `index_snapshot_date`, the job clock and the messages run are civil dates/times in `PLATFORM_TIMEZONE` (platform program); a service's count date is the agency-tz F07 P2 date (DR1); instants (`approved_at`/`voided_at`/`closed_at`) are UTC.

### Marketplace early offer access (F08-2, in `service-group/`)

Honours the `inspectorProgram.earlyAccess` platform setting (`enabled`/`hours` H/`minLevel` X/`enabledAt`) across the four inspector-facing offer paths. **No migration, no schema change**; reads `service_groups.published_at`, the F07 reliability snapshots, `inspector_regions`/`service_regions` and the inspectors. Consumes TASK-F08-1 (`InspectorProgramStandingService.hasEarlyAccess`, `minScoreForLevel`) and TASK-F07-2 (snapshots).

- **One window, four paths.** `service-group/domain/early-access.ts` is the pure truth: `resolveEarlyAccessParams` → `EarlyAccessParams | null`, `isGroupInEarlyAccess(state, params)`, `offerOpensAt`, `formatOpensAt` (Sydney day+time via the ICU-stable shared `formatShortDayLabel`/`formatInstantTime`). The port `IOfferEarlyAccessPolicy` (service-group `domain/`) is implemented by `OfferEarlyAccessPolicy` (inspector-program `application/`) — same cross-module-port pattern as F08-1's `IRegionGoalUsageChecker`. The repo threads `earlyAccess: EarlyAccessParams | null` (last param) through `findPublishedForInspector`/`countPublishedForInspector`/`findPublishedOfferDetail` via a `Prisma.Sql` `earlyAccessExclusionSql` sibling to `inspectorEligibilitySql` (in the `WHERE`, so it applies before `LIMIT/OFFSET` and list/count/detail cannot diverge), plus `findEarlyAccessStateForGroup` for accept. Use cases resolve the policy **once** per request; `AcceptOfferUseCase` checks after `isGroupEligibleForInspector` and before `acceptOptimistic`, throwing `OfferEarlyAccessOnlyError` (403 `OFFER_EARLY_ACCESS_ONLY`, `details.opensAt`, Sydney message; not declared in OpenAPI — no route here declares 4xx) and logging `info marketplace.early_access_denied`.
- **Start-safe (DV3):** off by default; the window applies to a group only when at least one **qualified-eligible** inspector exists for it (scored ≥ X in the latest snapshot AND region/type/denylist-eligible); never for groups scheduled today or D+1 (`protectedFrom = todaySydney + 2`); `published_at` reopens the window on each (re)publish; with no snapshot the policy returns null (nobody qualifies).
- **(L-F08-08) server-owned `enabledAt`:** the window applies only to groups with `published_at ≥ enabledAt`. `enabledAt` is stamped by the backend when `earlyAccess.enabled` flips `false → true`, kept while on, cleared to null when off, via `prepareInspectorProgramSettingForSave` registered into `PLATFORM_SETTING_SAVE_HOOKS` **at the composition root** (`container.ts`; platform-settings never imports inspector-program; `UpdatePlatformSettingUseCase` untouched). A client-sent `enabledAt` is ignored; `enabled true`+`enabledAt null` → no window + `warn marketplace.early_access_missing_enabled_at`. Switching on never hides already-published offers; **increasing H is retroactive** (change it outside business hours). Setting changes are audited by F03 (03.A5); timezone per DR5 (instants UTC, `protectedFrom`/today-D+1 civil in `PLATFORM_TIMEZONE`). The dead per-agency `priorityOfferHours`/`inspectorOfferRadiusKm` keys were removed from `tenantSettingsSchema` (PR-17); rows still carrying them parse inertly via `.passthrough()`.

### Opt-in stale-offer cleanup sweep (C8 #22/#25, in `service-group/`)

Daily sweep that pulls expired marketplace offers off the board and tells the office — closes #22/#25's "expiry/cleanup routine". **No migration, no schema change, no new repository method, no route, no `api-types` change.**

- **Gated, born off.** `ExpireStaleOffersUseCase` reads the `offerExpiry` platform setting (`{ enabled: boolean }`, default `false`) through `IPlatformSettingsReader`. Disabled ⇒ pure NO-OP (it does not even list groups). Nothing runs until an AM/OP enables it.
- **What "expired" means.** An offer is a PUBLISHED service group. The sweep reuses `findIdsByStatuses(['PUBLISHED'])` + `findById(id, null)` + the shared Sydney-aware `classifyOfferExpiry` (`DATE_PAST`/`WINDOW_PAST`), so it agrees exactly with the live marketplace query (#22 Onda-A fix). The pure classifier takes the clock instant, so the use case takes a `Clock` and tests pin `TZ` away from Sydney.
- **Hide, don't cancel.** Each expired offer is pulled with `unpublishOptimistic` (PUBLISHED → DRAFT CAS; a lost race = an inspector accepted first, offer left alone), audited `service_group.offer_expired` (`actorType: 'SYSTEM'`, `tenantId` = the group's `primaryTenantId`, metadata `trigger: 'offer_expiry_cleanup'`). **The member appointments are never touched** — they stay AWAITING_INSPECTOR, mirroring `UnpublishServiceGroupUseCase`; this is structurally guaranteed (the use case has no appointment dependency). The 45-day overdue auto-cancel stays removed; this sweep must never reintroduce appointment cancellation.
- **Office digest.** When ≥ 1 offer is hidden, `NotifyOffersExpiredService` fans one `OFFERS_EXPIRED_ALERT` email (platform-scoped `tenantId: null`, PLATFORM_OPS target, TRANSACTIONAL) to every active OP/AM (`findActiveByRoles(['OP','AM'])`), payload `OFFERS_EXPIRED_ALERT_PAYLOAD_KEYS` = `{ expiredOfferCount, sweepDate }`. Best-effort: a send failure is logged, never fails the sweep. The per-recipient failure log identifies the recipient by `userId` (plus `index`/`recipientCount`), **never the raw email** — recipient addresses are PII the per-subject erasure workflow cannot reach once buried in log text (same rule behind `maskRecipient` and the F06 SMS log's `no recipient`). **This is the convention for every OP/AM alert fan-out** — the stuck-inspection worker (`NotifyStuckInspectionsWorker`) and the inspector-unable alert (`NotifyInspectorUnableService`) log their per-recipient send failures the same way (`userId`/`index`/`recipientCount`, never the email); any new fan-out must too. No per-offer email, no agency-facing notice.
- **Job.** `service-group.expire-offers` pg-boss cron, `35 0 * * *` Sydney (`SYDNEY_TZ`), after `service-group.cancel-empty`. Registered in `workers.ts` (and the three `registerWorkers` test sites). The `offerExpiry` key is defined in `packages/shared` (`PLATFORM_SETTINGS_REGISTRY`); `OFFERS_EXPIRED_ALERT` is a platform-only editable template registered across the shared catalogue + seeded in `platform-notification-templates.ts`.

### External report "awaiting sync" tracked state (#8 Onda D, in `inspector-execution/`)

A self-declared, **orthogonal** flag on `inspection_executions` recording that a DONE job's external Inspection App report is not yet synced to the client. The appointment stays `DONE` — **never a new appointment status**, and **no auto-cancel is reintroduced**. One expand-only migration (`20261203000000_report_sync_pending`): nullable `report_sync_pending_at/_by`, `report_sync_cleared_at/_by`, `report_sync_alerted_at` + a plain index on `report_sync_pending_at`. **No `tenant_id`** — the marker rides the execution, scoped via the appointment.

- **State invariant.** "Currently awaiting sync" = `report_sync_pending_at IS NOT NULL AND report_sync_cleared_at IS NULL` (`InspectionExecutionEntity.isReportSyncPending()`). declare/clear are **CAS `updateMany`** (count-gated) on `PrismaInspectionExecutionRepository`: `declareReportSyncPending` (only when NOT awaiting; a re-declare after a prior clear re-opens the episode, resetting cleared_* **and** alerted_at), `clearReportSyncPending` (only when awaiting; `clearedBy = null` for a SYSTEM auto-clear), `markReportSyncAlerted` (optimistic claim, still-awaiting + not-yet-alerted). All idempotent (a no-op returns `false`).
- **INSP routes (own-scope, online-only — never the offline queue).** `POST`/`DELETE /v1/inspector/appointments/:id/report-sync-pending` (declare / "Mark as synced", `Declare`/`ClearReportSyncPendingUseCase`) and `GET /v1/inspector/report-sync-pending` (the inspector's own awaiting jobs; the Today "N reports awaiting sync" line links here). Declare is valid only on the inspector's **own DONE job that has ≥ 1 effective app in its "Apps" tab** (`appCredentialRepo.findEffectiveForAppointment(appointmentId, tenantId, branchId)` — explicit appointment-linked credentials + agency defaults, the same source the "Apps" tab shows) → else `REPORT_SYNC_NOT_DONE` / `REPORT_SYNC_NOT_APPLICABLE`. INSP own-scope is `actor.inspectorId`, **not** a role-matrix key.
- **AM/OP ops surface (cross-tenant, platform-wide).** `GET /v1/report-sync-pending` (`ListReportSyncPendingUseCase`, `report_sync.view`) — paginated awaiting-sync list (appointment code, agency, inspector name, declaredAt, server-computed `elapsedMinutes`), **never any inspector GPS** (§7.9: `PrismaReportSyncReader` does not select coordinates and the item shape has none). `DELETE /v1/report-sync-pending/:id` — ops resolve (`ClearReportSyncPendingUseCase`, `report_sync.resolve`). CL roles are excluded by the matrix (403). Routes in `interfaces/report-sync.routes.ts`, registered in `routes.ts` as `container.reportSync`.
- **QA alert sweep.** `report-sync.alert-stuck` pg-boss cron, `*/20 * * * *` Sydney, after `service-group.expire-offers`. `AlertStuckReportSyncUseCase` reads the `reportSync` platform setting (`{ alertEnabled, alertThresholdHours }`, default `{ true, 2 }`); disabled ⇒ pure NO-OP (the marker + ops list still work). It finds executions awaiting sync older than the threshold and not yet alerted (`findStuckAwaitingSync`), claims each once (`markReportSyncAlerted`) and fans one `REPORT_SYNC_STUCK_ALERT` email per job to every active OP/AM via `NotifyReportSyncStuckService` (platform-scoped `tenantId: null`, PLATFORM_OPS, TRANSACTIONAL, **never SMS**; payload `REPORT_SYNC_STUCK_ALERT_PAYLOAD_KEYS` = `{ appointmentCode, inspectorName, agencyName, hoursAwaitingSync }`). Per-recipient send failures log by `userId`/`index`/`recipientCount`, never the email (the OP/AM fan-out PII-log convention above). Registered in `workers.ts` and the three `registerWorkers` test sites.
- **Auto-clear (FR-012).** `ClearReportSyncOnReopenSubscriber` (`application/subscribers/`, wired in `container.ts`) clears the marker as SYSTEM when a **DONE job leaves DONE** (`STATUS_TRANSITION` with `fromStatus==='DONE'` → reopen/re-reject) or its group inspector is **reassigned** (`service_group.inspector_changed.v1`). Best-effort (logged, never thrown).
- **Contract.** Detail payloads carry `reportSyncPending` (`{ declaredAt } | null`) — `appointmentResponseSchema` (AM/OP detail, read via the execution repo for a DONE job) and `inspectorAppointmentDetailResponseSchema` (PWA). `inspectorScheduleMonthResponseSchema` gains `reportSyncPendingCount`. Shared schemas in `packages/shared` (`schemas/report-sync.ts`, `platform-settings.ts` `reportSync` key, `role-matrix.ts` `report_sync.view/resolve`, `notification-templates.ts` `REPORT_SYNC_STUCK_ALERT`); `api-types` regenerated.

---

### Reports — adding a `ReportType` (F08-5)

The report generator (`report/`) runs the same request → pg-boss `report.generate` → XLSX → signed-download flow for every `ReportType`. **Adding a report type touches 12 places** — three are `Record<ReportType, …>` maps the compiler forces, the rest are easy to miss:

| # | Place | File |
|---|---|---|
| 1 | Prisma enum + migration | `prisma/schema.prisma` `enum ReportType` + `…_report_type_<name>` (`ALTER TYPE … ADD VALUE`) |
| 2 | Shared enum | `packages/shared/src/enums/misc.ts` |
| 3 | Max period | `report/domain/report.constants.ts` `MAX_DATE_RANGE_MONTHS` (compiler-forced) |
| 4 | Columns | `report.constants.ts` `REPORT_COLUMNS` + a `<NAME>_COLUMNS` list (compiler-forced) |
| 5 | Agency allowlist | `report/application/report-access.ts` `AGENCY_REPORT_TYPES` — include only if agencies may run it |
| 6 | Job switch | `report/application/use-cases/process-report-job.use-case.ts` `switch` |
| 7 | Reader port | `report/domain/report-data-reader.ts` `IReportDataReader` |
| 8 | Reader impl | `report/infrastructure/prisma-report-data-reader.ts` (Prisma only, no `$queryRaw`) |
| 9 | Web chip map | `apps/web/src/lib/status-colors.ts` `REPORT_TYPE_MAP` (compiler-forced) |
| 10 | Web token + api-types | `apps/web/src/styles/tokens.css` + `pnpm generate:api` (OpenAPI + `api-types.ts`) |
| +1 | Request plumbing | `request-report.use-case.ts` (`dateAxisField`, any tenant forcing) |
| +2 | Web dialog | `apps/web/src/features/reports/components/GenerateReportDialog.tsx` (offer/hide fields) |

**`INSPECTOR_PROGRAM` (F08-5, 03.14):** operator-only (AM/OP; **not** in `AGENCY_REPORT_TYPES` → CL_* 403), platform-scoped — the request use case forces `tenant_id = NULL`/`agency_scoped = false` and `dateAxisField = 'period_end'` (ignoring any operator `filters.tenantId`), and the file lands under `reports/platform/INSPECTOR_PROGRAM/<id>.xlsx`. `getInspectorProgramRows` ranges on `goal_period_closures.period_end`, emits one row per reward (P9 order, reusing the inspector-program `compareAwardsForRanking`) plus a no-achievers row per empty closure (per-winner from `goalTermsForPeriod`) and a "Skipped (goal inactive)" row per `SKIPPED_INACTIVE` closure; it joins the bonus `financial_entry` (Ledger status), the `inspector_invoice` (Invoice, `formatInvoiceNumber`), and — for a void-after-paid reward — the reversal invoice via the `line_items_snapshot` `array_contains` filter (GIN-indexed). Instants render in the requester tz (DR5); civil dates in the suite's `dd/mm/yyyy`; no agency/coordinate/raw-id cell. Reader coverage lives in `tests/integration/report/prisma-report-data-reader.integration.test.ts` (real-DB harness, runs in the default `pnpm test`).

### Property files & issues (F10-1, module `property-file/`)

Backend + shared foundation for the property-centred file repository + issue log (contract C.1–C.9 + the "Issues" additive). One cohesive module owns both `PropertyFile` and `PropertyIssue` (issue photos *are* property files; the create-issue transaction spans both tables). Consumed by TASK-F10-2/3/4.

```text
POST   /v1/property-files/presign              AM/OP/CL_ADMIN (+ INSP for ISSUE photos on own T-1 appt)
POST   /v1/property-files/confirm              (Idempotency-Key) headObject + file-type sniff + size
GET    /v1/property-files?propertyId&appointmentId&type   list READY files + per-type counts
GET    /v1/property-files/:id/download         5-min signed URL
POST   /v1/property-files/:id/versions         AM/OP/CL_ADMIN — new version (23505 retry)
DELETE /v1/property-files/:id                  AM/OP — soft delete
POST   /v1/property-issues                     (Idempotency-Key) AM/OP/CL_ADMIN (STAFF) / INSP (INSPECTOR)
GET    /v1/property-issues?propertyId&appointmentId       list issues + photos
GET    /v1/property-issues/unseen-count        AM/OP/CL_ADMIN → { appointmentsWithUnseenIssues, propertiesWithUnseenIssues }
POST   /v1/property-issues/:id/seen            AM/OP/CL_ADMIN — CAS mark-as-seen
DELETE /v1/property-issues/:id                 AM/OP — soft delete issue + photos
```

- **Tenant-scoped** (NOT platform-scoped): `property_files`/`property_issues` carry `tenant_id` (D5). Cross-tenant access → **404**, never 403 (C.A2) via `requireTenantScope`/`assertTenantScope`. **OP is cross-tenant** (v1.3.0) — use `requireTenantScope`; do **not** copy the `get-property.use-case.ts` OP-pinning bug (left untouched, out of scope). `source` is server-derived from the role (R11); CL_USER is read-only.
- **List routes 404 a cross-tenant target too** (C.A2, matching the detail route — not a silent empty `200`). `PropertyScopeService.resolveReadListScope` takes an optional tenant resolver; for a tenant-pinned actor (CL_*) a `propertyId`/`appointmentId` owned by another agency — or a missing one — throws `PropertyFileNotFoundError` (404). AM/OP stay cross-tenant and INSP stays on the T-1 visibility predicate (neither consults the resolver). The `ListPropertyFiles`/`ListPropertyIssues` use cases pass the resolver, built from `IPropertyFileRepository.findPropertyTenantId`/`findAppointmentTenantId`.
- **Presign → confirm (D9).** Presign validates the declared MIME (`allowedMimes`/`issueImageMimes`), builds the key via the shared grammar (`inspection-assets` bucket, D10 — no new bucket), stores a `PENDING` row. Confirm (requires `Idempotency-Key`, D24) does `headObject` + a **magic-byte sniff** — a new `IStorageService.getObjectBytes(bucket,key,maxBytes)` range-reads a prefix, `file-type` + `isDetectedMimeCompatible` (OOXML sniffs as `application/zip`) — + size ≤ `maxFileSizeMb`, sets `confirmed_at`, and flips to `READY` (C.A5). A **new ISSUE photo stays PENDING** until its issue is created (D20).
- **D20 issue creation** runs one transaction: insert the issue + `linkPendingIssuePhotos` (`UPDATE … WHERE id = ANY(:ids) AND status='PENDING' AND type='ISSUE' AND issue_id IS NULL AND confirmed_at IS NOT NULL AND property_id=:p AND tenant_id=:t`). Every referenced photo must link or it is 409 + rollback (only **confirmed** photos link — C.A5). `cantDoEventId` (INSP, D18) is ownership-checked (own CANT_DO for the appointment).
- **Mark-as-seen is a CAS** (D23): `UPDATE … WHERE seen_at IS NULL AND deleted_at IS NULL`; 0 rows ⇒ `{ alreadySeen: true }`, audited only when it flips. **INSP identity masking** (D28): the file/issue **list** reads null `createdByUserId`/`seenByUserId`/`cantDoEventId`/`uploadedByUserId` for INSP (content kept). INSP read access reuses the existing T-1 appointment-visibility predicate (`InspectorAppointmentVisibilityAdapter`).
- **Audit:** `property_file.uploaded/.version_added/.deleted/.purged`, `property_issue.created/.seen/.deleted` (author, date, version — C.A4). Idempotency hash is **actor-bound**.
- **Retention job** `property-file.retention` (daily 04:00 Sydney, `main/workers.ts`): (1) soft-deleted READY past `deletedRetentionDays`, (2) active past `retentionDays` (if set; purged issue photo leaves the issue, D27), (3) `PENDING` orphans > 24 h → `deleteObject` + `purged_at` + audit, per-row try/catch.
- **Payload enrichment:** `GET /v1/appointments`/`/v1/properties` list rows gain `hasUnseenIssues` (D26; AM/OP/CL_ADMIN only, false for CL_USER/INSP) + a `withIssues` filter; `/:id` details gain `fileCounts`. Config is the `propertyFiles` PlatformSetting key; role-matrix gains `property_file.*`/`property_issue.*`.

**Portal issue reporting (F10-4, module `rental-tenant-portal/`).** The rental tenant reports a property problem before confirming, through four **token-authenticated** routes (no JWT, no RBAC role — the `TNT` runtime actor), registered in `rental-tenant-portal.routes.ts`:

```text
POST /v1/rental-tenant-portal/:token/property-issues/presign        issue photo (12/token/hour, D21)
POST /v1/rental-tenant-portal/:token/property-issues/confirm-upload  (Idempotency-Key) headObject + size + magic bytes + D25 key↔row
POST /v1/rental-tenant-portal/:token/property-issues                 (Idempotency-Key) source=RENTAL_TENANT_PORTAL, createdByUserId=null
GET  /v1/rental-tenant-portal/:token/property-issues                 own appointment's RENTAL_TENANT_PORTAL issues (read-only allowed)
```

- **New portal use cases** (`application/use-cases/presign|confirm|create|list-portal-issue*.use-case.ts`) reuse the F10-1 repository ports (`IPropertyFileRepository`/`IPropertyIssueRepository`), `IStorageService`, `IPlatformSettingsReader`, `IIdempotencyService`, the `isDetectedMimeCompatible` domain helper, `runInTransaction` and the shared storage-key grammar — the F10-1 use cases require a JWT `AuthContext` the token flow lacks, so this does **not** touch merged F10-1 code.
- **Scope is the token's appointment only.** `IPropertyIssueRepository.findAppointmentScope(appointmentId)` → `{propertyId, tenantId}`; every write/read uses that, never client input. Cross-token/cross-tenant file or issue → **404** (C.A2); confirm also re-parses `storageKey` with `parsePortalIssueStorageKey` and asserts the embedded tenant/appointment match (D25). An appointment with no property → 422 `PORTAL_ISSUE_NO_PROPERTY`. Read-only (expired/superseded) token → writes refused (`PortalActionBlockedError`), list still served.
- **Photo link is portal-scoped.** Create uses `IPropertyFileRepository.linkPendingPortalIssuePhotos` (not the shared `linkPendingIssuePhotos`), whose atomic `updateMany` WHERE additionally pins `appointment_id = <token appointment>` and `uploaded_by_user_id IS NULL` — so a token can never link another appointment's photo, nor a staff member's in-flight issue photo, on the same property+tenant (defense-in-depth beyond the `tenant_id`/`property_id` scope). The shared method keeps linking property-level (null-appointment) photos for the authenticated F10-1 flow, untouched.
- **Rate limit (D21):** presign uses a per-route `config.rateLimit` of `{ max: 12, timeWindow: '1 hour', keyGenerator }` where `keyGenerator` = `tokenService.hashToken(params.token)` with IP fallback (precedent `inspector.routes.ts`/`inspector-notice.routes.ts`); confirm/create/list keep the generic `{ max: 30, timeWindow: '1 minute' }` per IP.
- **Audit** `property_issue.created` with `actorType: 'ANONYMOUS'` (no actor id), resolved `tenantId`. **Privacy-reduced DTOs** (`application/portal-issue-mappers.ts`): the portal never returns reviewer identity / seen status / source / storage key; the presign response omits `storageKey`. **No schema change, no migration, no role-matrix change**; `openapi.json`/`api-types` regenerated for the four routes.

### Inspector document submission (D-#27, module `inspector-document/`)

Lets an **inspector submit their own** Insurance / Police-Check documents for review, instead of AM/OP uploading on their behalf (the legacy AM/OP-direct `modules/inspector` doc use cases stay untouched). **Platform-scoped** (no `tenant_id`, D12-style) — two new tables, one expand-only migration (`20261119000000_inspector_document_upload`), ratified decisions D1–D10 with **D8 = RETAIN** prior verified files for compliance.

- **Tables.** `inspector_document_submissions` (the submission state machine `IN_REVIEW → APPROVED|REJECTED`, `confirmed_at` marker, `declared_expires_at` DATE, `reviewed_by_user_id`) + `inspector_document_expiry_reminders` (the one-reminder-per-cycle marker, `UNIQUE(inspector_id, document_type, expires_at)`). A hand-written **partial unique index** `inspector_document_submissions_one_pending_per_type` (`WHERE status='IN_REVIEW' AND confirmed_at IS NOT NULL`) enforces one confirmed pending per (inspector, type) — D7. Enums `InspectorDocumentType` / `InspectorDocumentSubmissionStatus`.
- **INSP routes** (`/v1/inspectors/me/documents/*`, role `inspector_document.submit`, self-scoped by `actor.inspectorId`): `POST …/presign` (MIME allow-list, builds the `inspector-documents/<inspectorId>/<type>/<submissionId>.<ext>` key, reuses `IStorageService.createSignedUploadUrl` on the shared `inspection-assets` bucket), `POST …/confirm` (`headObject` + size cap `INSPECTOR_DOCUMENT_MAX_FILE_SIZE_MB` + `file-type` magic-byte sniff against `INSPECTOR_DOCUMENT_ALLOWED_MIMES`, stamps `confirmed_at`, D7-replaces a prior confirmed pending — deletes its object after commit), `GET …/documents` (own confirmed submissions). Another inspector's submission is **404** (self-scope). A concurrent confirm of two freshly-presigned submissions of the same type loses the D7 partial-unique index as a Prisma `P2002`, translated to a clean **409 `INSPECTOR_DOCUMENT_PENDING_CONFLICT`** (not a raw 500); the transaction rolls back so the deferred object delete never runs.
- **AM/OP routes** (`/v1/inspector-documents*`, role `inspector_document.review`, cross-inspector, no tenant predicate): `GET` review queue (paginated, default `IN_REVIEW`, soft-deleted inspectors excluded), `GET /:id` (5-min signed download URL), `POST /:id/approve` (optional `correctedExpiresAt`, D5), `POST /:id/reject` (reason required). **Approve** flips `IN_REVIEW → APPROVED` via a **CAS `updateMany` guard** (`markReviewedIfInReview`, FR-006 — no double promotion) and promotes the verified columns (`insurance_file_key`/`insurance_expires_at`/`insurance_meta_json` or the police-check trio) **in the same transaction** (`IInspectorRepository.update` gained an optional `tx`). **D8:** the prior verified file is never deleted — its object stays referenced by the prior APPROVED row (retained history); only the live verified pointer moves.
- **Notices (F02).** Approve/reject and the expiry reminder raise in-app + push inspector notices through `PublishSystemInspectorNoticeUseCase` (duck-typed `IInspectorDocumentNoticePublisher` seam), using three new **non-critical** system types `INSPECTOR_DOCUMENT_APPROVED` / `INSPECTOR_DOCUMENT_REJECTED` / `INSPECTOR_DOCUMENT_EXPIRING` (no `targetPath`, so no allowlist change). Best-effort — a notice failure never fails the decision/reminder. **Email fallback is NOT implemented in this PR** (the F02 in-app/push channel is the delivered channel); flagged as a follow-up.
- **Reminder job** `inspector-document.expiry-reminder` (daily **04:10 Sydney**, `main/workers.ts`, new scheduled worker + both worker test sites updated): scans verified-expiry civil dates in `PLATFORM_TIMEZONE` for the `[today-1, today+30]` window via `IInspectorVerifiedExpiryReader`; reminds once 30 days out (dedupe via the marker's atomic insert; suppressed when a renewal is already `IN_REVIEW`), and emits a one-shot **ops signal** (`audit inspector_document.lapsed` + warn log) the day after a document lapses. No email ops signal (flagged).
- **Retention.** No second cron — the F10 `property-file.retention` worker gained an injected structural `InspectorDocumentObjectSweeper`; `InspectorDocumentObjectRetentionService.purgeObsolete` purges only **`confirmed_at IS NULL`** presigns older than 24 h (object + row). APPROVED/confirmed files are unreachable by construction (the query never matches them) — D8-safe. Superseded-REJECTED object cleanup is **not** swept yet (rejected objects are retained; flagged follow-up). The `inspectorDocumentRetention` platform setting (default `keepApprovedForever`) records the D8 policy but is not yet enforced in code (keep-forever is the only behaviour).
- **Audit** `inspector_document.{presigned,submitted,approved,rejected,lapsed}`, all `tenantId: null` (platform-scoped). **Scoping test:** a `CL_*`/`INSP` actor cannot read another subject's submissions (cross-inspector review is AM/OP-only; INSP sees only its own). `api-types` regenerated for the new routes.

## 7. Data model

See `prisma/schema.prisma` for complete entity definitions.

**Key conventions:**

- Database: `snake_case`
- Application: `camelCase`
- All business entities: `id`, `created_at`, `updated_at`
- Multi-tenant entities: `tenant_id` mandatory
- Soft delete: `deleted_at` for operational/cadastral entities
- Audit and financial entries are immutable

**Core entities** (authoritative list: `prisma/schema.prisma`):

- Tenancy and access: `Tenant`, `Branch`, `User`, `Session`, `ApiKey`, `IntegrationSetting`
- Inspectors: `Inspector`, `InspectorAvailabilitySlot`, `ServiceRegion`, `InspectorRegion`
- Catalog: `ServiceType`, `ServicePriceRule`, `Property`, `Contact`, `AppCredential`
- Appointments: `Appointment` (state machine), `AppointmentContact`, `AppointmentRestriction`, `AppointmentConfirmationCycle`, `AppointmentImport`, `ServiceGroup`
- Execution: `InspectionExecution` (start/finish with geolocation; `abandoned_at` for a post-check-in can't-do), `InspectorFieldEvent` (`CANT_DO` / `LATE_NOTICE`; has `tenant_id` of the appointment)
- Rental tenant portal: `RentalTenantPortalToken`, `RentalTenantPortalActivity`, `SatisfactionSurvey`
- Notifications: `Notification`, `NotificationAttempt`, `NotificationTemplate`, `NotificationConsent`
- Finance: `FinancialEntry`, `InspectorInvoice`
- Audit and compliance: `AuditLog` (+ archive, retention, legal hold), `DataSubjectErasureRequest`, `IdempotencyKey`, `Report`

**Key enums:**

- `appointment_status`: `DRAFT`, `AWAITING_INSPECTOR`, `SCHEDULED`, `REJECTED`, `CANCELLED`, `DONE`
- `rental_tenant_confirmation_status`: `PENDING`, `CONFIRMED`, `UNAVAILABLE`, `NO_RESPONSE`
- `notification_channel`: `EMAIL`, `SMS`
- `notification_status`: `PENDING`, `SENT`, `DELIVERED`, `FAILED`, `SKIPPED`, `SKIPPED_OPT_OUT`
- `financial_entry_type`: `TENANT_DEBIT`, `INSPECTOR_PAYOUT`, `REFUND`, `MANUAL_ADJUSTMENT`, `INSPECTOR_BONUS` (Q12/F08-6 — the only type with a null `tenant_id`)
- `InspectorFieldEventType`: `CANT_DO`, `LATE_NOTICE` (reason/late enums + labels in `packages/shared/src/enums/field-events.ts`)
- `RejectionReasonCode` includes `INSPECTOR_UNABLE` (system-assigned only; `SYSTEM_ONLY_REJECTION_CODES`)

### Inspector notices (F02-1, module `inspector-notice/`)

`InspectorNotice`, `InspectorNoticeRecipient`, `InspectorPushSubscription` are **platform-scoped — no `tenant_id`** (the subject is the cross-tenant inspector; documented exception to §5.6 / root `CLAUDE.md` §7.1, with the scoping test in `tests/integration/db/inspector-notice.integration.test.ts`). Scope is by role (AM/OP publish/read across inspectors) and by JWT `inspectorId` (INSP box queries filter `inspector_id`).

- **Routes:** AM/OP `POST|GET /v1/inspector-notices`, `GET /v1/inspector-notices/:id`, `POST /v1/inspector-notices/:id/archive`; INSP `GET /v1/inspectors/me/notices(+/unread-count,/:id,/:id/read)`, `POST /v1/inspectors/me/notices/read-all` (bulk mark-all-read: one `updateMany` scoped to the caller's own `inspector_id` over unread, non-archived rows → `{ count }`; idempotent, no audit — reads are telemetry), `GET /v1/inspectors/me/push-config`, `POST /v1/inspectors/me/push-subscriptions(+/unsubscribe)` (10/min rate-limited). No edit/delete of a published notice (archive only).
- **Publish idempotency:** manual publish requires an `Idempotency-Key`, serialized with `pg_advisory_xact_lock` inside the tx (`repo.acquirePublishLock`) + `getWithHash`/`set(..., tx)`; audit + delivery enqueue run post-commit via `defer`.
- **Delivery (`inspector-notice.deliver`):** Web Push via `IPushSender` (`WebPushSender` when VAPID set, else `DisabledPushSender`); critical-only SMS fallback through `CreateNotificationUseCase` with platform template `INSPECTOR_NOTICE_SMS` (TRANSACTIONAL, `tenantId=null`, deterministic id so retries don't duplicate). `inspectors.push_enabled` = "has an active subscription" (recomputed on every subscription write; the F01 heartbeat no longer writes it). Deactivating an inspector revokes its subscriptions.
- **Internal contracts (no HTTP route):** `container.inspectorNotice.publishSystemInspectorNoticeUseCase` (F03/F04/F08 + the T-1 auto-reject sweep's `APPOINTMENT_AUTO_REJECTED` + the C7 #35 rental-tenant portal's `TENANT_CONFIRMED`/`TENANT_CANCELLED`; `critical` from the type, idempotent by `dedupeKey`, `targetPath` allowlisted by `INSPECTOR_NOTICE_TARGET_PATTERNS`) and `hasRecentSystemNoticeUseCase` (F08 7-day guard).
- **Jobs & env:** `inspector-notice.deliver`; cron `inspector-notice.delivery-sweep` (`*/5 * * * *`, pauses 22:00–06:00 Sydney); cron `inspector-notice.auto-archive` (`45 3 * * *`). Env: `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT` (optional; absent ⇒ SMS fallback only), `INSPECTOR_NOTICE_SMS_DAILY_CAP` (default 500, `none`=unlimited), `INSPECTOR_NOTICE_SYSTEM_RETENTION_DAYS` (default 30).

### Configuration: platform vs. agency

- **Platform-wide settings** (thresholds, radii, weights, onboarding values that apply to every agency or to inspectors) go into **`PlatformSetting`**: one row per key, value validated by the typed registry in `packages/shared` (`PLATFORM_SETTINGS_REGISTRY`), read through the `IPlatformSettingsReader` port with a short cache, written only by AM/OP via `/v1/platform-settings/:key` with an audit entry (`platform_setting.updated`, `tenantId: null`). Reused by F04–F10; a feature adds configuration by appending one new key to the registry, never by repurposing an existing one. A setting write emits `platform_setting.updated.v1` (subscribe to react) and runs any key hook registered in `PLATFORM_SETTING_SAVE_HOOKS` (register to derive a field on save); neither requires editing `UpdatePlatformSettingUseCase`. Never add an env var or a hard-coded constant for a value the operation must tune.
- **Per-agency settings** stay in `tenants.settings_json`, validated by `tenantSettingsSchema` (`packages/shared/src/schemas/tenant.ts`); add new fields as optional so existing rows keep parsing. Example: `mapWindowDays` (1–90, default `MAP_WINDOW_DAYS_DEFAULT = 14`) — the default map period window.
- **`PATCH /v1/tenants/:id` RBAC & the `mapWindowDays` exception** (`update-tenant.use-case.ts`): AM edits any field; a tenant-pinned `CL_ADMIN` edits only its own tenant; **`OP` is cross-tenant but may write only `settings.mapWindowDays`** — the use case keeps an `OP_EXTRA_SETTINGS_KEYS` allowlist and rejects any top-level field or non-allowlisted settings key from OP with `Forbidden` (the RBAC matrix stays coarse: `tenant.update` with the per-key scope enforced here, not in the matrix). `mapWindowDays` is re-validated against the shared schema shape before the write. **Empty-PATCH guard:** after `findById` (so a missing tenant still 404s), if permission filtering leaves nothing to change the use case returns the current tenant unchanged — no update, no audit entry, no event.
- A per-inspector override, when a feature needs one, lives on the inspector record and falls back to the platform value.

---

## 8. State machine implementation

See `src/modules/appointment/domain/appointment-state-machine.ts` (`TRANSITION_RULES`) for the full transition table.

**Implementation rules:**

1. State machine logic lives in the `appointment` module's domain layer.
2. Use a transition validator that checks: current status → target status → actor permission → required reason.
3. Every transition MUST: validate tenant scope, check actor permissions, register audit log.
4. Side effects (notifications, financial entries, marketplace updates) are triggered via domain events in the application layer.

### Composing a transition into your own transaction

`ExecuteStatusTransitionUseCase` has two entry points:

- **`execute(input)`** — the default. Writes, then runs the side effects. Use it
  unless you have a transaction of your own.
- **`executeInTransaction(input, tx?)`** — the write phase only. Returns the
  output plus a `runAfterCommit()` handle. Use it when the transition has to
  commit or roll back together with your own writes; `runInTransaction`
  (`shared/application/unit-of-work.ts`) collects the handles via `defer` and
  flushes them once the outermost transaction commits.

Two rules that are easy to get wrong and fail silently:

1. **Pass `tx` to every read.** The transition's guards read `serviceGroupId`,
   `inspectorId` and `rentalTenantConfirmationStatus`. If your transaction wrote
   any of them and the read lands on the global client, it sees pre-write values
   and the transition fails with a misleading error. This is why
   `IAppointmentRepository.findById` takes a `tx`.
2. **Never pull the side effects into the transaction.** They mint and *revoke*
   portal tokens, enqueue pg-boss jobs over a different connection, and wake a
   `STATUS_TRANSITION` subscriber that writes to `service_groups` — the row a
   portal join holds `FOR UPDATE`. Awaiting them inside the transaction
   deadlocks until Prisma's 5s timeout; rolling back after them leaves effects
   that cannot be recalled.

Repositories follow the `type DbClient = PrismaClient | Prisma.TransactionClient`
+ `private db(tx?)` idiom (see `prisma-confirmation-cycle.repository.ts`). `tx` is
always the **last, optional** parameter so no existing call site shifts — which
also means a missed call site shows up as a failing test, never a type error,
because `tests/` is outside the backend `tsconfig` include.

**Service type confirmation rules:**

- `Routine Inspection`: requires tenant confirmation. T-1 rule applies.
- `Ingoing Inspection`: no tenant confirmation needed. `SCHEDULED` = operationally confirmed.
- `Outgoing Inspection`: no tenant confirmation needed. `SCHEDULED` = operationally confirmed.

**T-1 exceptions:** `key_required = true`, manual OP confirmation, Ingoing/Outgoing in `SCHEDULED`.

**Inspector visibility of accepted jobs (`T1VisibilityService`, `inspector-execution/domain/`).** An accepted (`SCHEDULED`) routine job is **not** hidden from the inspector while the rental tenant has yet to confirm — hiding it was the HML "disappearing schedule" bug (PO sign-off 2026-11). `isVisibleForInspector` now returns true for CONFIRMED/PENDING/NO_RESPONSE and hides only `UNAVAILABLE` (the tenant actively reported unavailable, which drives its own rejection). The date (`scheduledDate`/`todayCivil`) no longer affects the result — the two params are kept in the signature so the five call sites (schedule `findVisibleForInspector`, appointment detail, day-plan input reader, Live Day `filterT1Visible`, property-file visibility adapter) are unchanged. **Starting** an unconfirmed routine job is still blocked, independently, by `start-inspection.use-case.ts` step 4b (`needsConfirmation && rentalTenantConfirmationStatus !== 'CONFIRMED' → ExecutionT1BlockedError`) — never weaken that. The PWA flags the pending state as an "awaiting confirmation" badge.

**Auto-reject sweep notifications (`reject-unconfirmed-appointments.use-case.ts`).** The daily T-1 sweep (`appointment.reject-unconfirmed`, 19:00 agency-local) that rejects tomorrow's still-unconfirmed, **released** (`AWAITING_INSPECTOR`/`SCHEDULED`) routine non-key jobs (reason `TENANT_NO_RESPONSE`; `findUnconfirmedForDate` selects only those two statuses via a positive `status: { in: [...] }`, so a **`DRAFT` is never swept** — it was never released for tenant confirmation, nor are terminal rows) now **notifies both the agency and the assigned inspector** after each rejection — it writes the rejection directly (bypassing `ExecuteStatusTransitionUseCase`), so it previously only audited. Two optional constructor deps (wired in `container.ts`): the agency leg calls `NotifyOnStatusTransitionHandler` (sends the existing `INSPECTION_REJECTED_AGENCY` email — no new template), the inspector leg calls `PublishSystemInspectorNoticeUseCase` with the new non-critical system type `APPOINTMENT_AUTO_REJECTED` (in-app Announcement + push, no SMS blast; dedupe `appointment-auto-rejected:<appointmentId>`), only when the rejected job had an assigned inspector. Both legs are best-effort (logged, never abort or roll back the sweep) and idempotent.

**Rental-tenant portal → assigned-inspector push (C7 #35, `confirm-appointment.use-case.ts` / `report-unavailability.use-case.ts`).** When a rental tenant **confirms** or **cancels/declines** in the portal, the use case pushes an inspector notice to the appointment's assigned inspector via the optional `IPortalInspectorNoticePublisher` seam (`rental-tenant-portal/domain/portal-inspector-notice.publisher.ts`), satisfied by `PublishSystemInspectorNoticeUseCase` and wired in `container.ts`. Two new non-critical system types (`TENANT_CONFIRMED`/`TENANT_CANCELLED`, in-app Announcement + Web Push, **never SMS** — the deliberate notification-volume call). Only when the appointment has an assigned `inspectorId` (an `AWAITING_INSPECTOR` job has no one to notify). **Confirm** keeps the job `SCHEDULED`, so its notice deep-links to `/schedule/:id`; **cancel** rejects the job (`TENANT_DECLINED`) which nulls `inspectorId`, so the assigned id is captured **before** `rejectDeclined` and the notice uses the default Announcements deep link (no `/schedule/:id`, mirroring the auto-reject sweep). Idempotent by `dedupeKey` (`portal-confirmed:<appointmentId>:<tokenId>` / `portal-cancelled:<appointmentId>:<tokenId>`); best-effort (logged, never fails the tenant's confirm/cancel). Lock-screen-safe body (date label via `formatCivilDate`, no tenant PII). **Only** these two portal events emit — not new offers, not other events. Reuses the already-allowlisted `/schedule/:id` target, so the only contract change is the two enum values (`api-types` regenerated); no new route, no migration.

---

## 9. Queue and jobs (pg-boss)

- Technology: **pg-boss** (PostgreSQL-backed job queue — no Redis, no extra infra)
- Uses the same PostgreSQL database (Supabase). pg-boss manages its own `pgboss.*` schema tables.
- **Job-poll interval (Supabase egress):** pg-boss polls every registered queue every `newJobCheckIntervalSeconds` (default 2s); with ~30 queues this constant 24/7 polling is the dominant Supabase egress source on low-traffic non-prod environments. `queue.ts` reads `PGBOSS_NEW_JOB_CHECK_INTERVAL_SECONDS` (`resolveJobPollIntervalSeconds`, validated in `env.ts`) and passes it to the `PgBoss` constructor as the default for all workers; unset ⇒ pg-boss keeps 2s. DEV and STAGING set it to `15` (`fly.dev.toml`/`fly.staging.toml`); production is left unset (2s). DEV keeps `min_machines_running = 1` for now — idle-shutdown (`min_machines_running = 0`, which would also stop the polling) is deferred until after 2026-11-30 so scheduled jobs keep running through the retest window.
- Job naming convention: `domain.action` (e.g., `notification.send`, `import.process`, `finance.close`)
- Internal events: versioned (e.g., `appointment.created.v1`)
- Workers: all `boss.work(...)` registrations live in `src/main/workers.ts` (one worker process per app instance), wrapped with `withJobMetrics`. Recurring jobs that run per agency use `shared/application/tenant-cron-tick.ts`. Adding a worker means a new positional arg to `registerWorkers` — update its call site in `server.ts` AND the mock list in `src/main/__tests__/workers.test.ts` (plus its `EXPECTED_SCHEDULES`).
- F03 03.16 completion reminder: cron `inspection-execution.completion-reminder` (`*/15 * * * *`, Sydney) → `SendCompletionRemindersUseCase`. For each SCHEDULED job whose window closed today (agency tz) more than `fieldEvents.completionReminderMinutesAfterWindowEnd` ago without a check-out, it publishes a critical `COMPLETION_REMINDER` inspector notice through F02's `PublishSystemInspectorNoticeUseCase` (idempotent by `buildCompletionReminderDedupeKey`). Suppressed when the inspector is mid-job elsewhere; audited (`inspection.completion_reminder_sent`) only when F02 reports `created`. Body is locked-screen-safe (service code + address only). **Verb flip (#25):** the dedupe key now carries the execution `variant` (`NOT_STARTED`/`IN_PROGRESS`), so the "Check in" and "Check out" reminders are distinct notices; on each run the job archives the **opposite** variant's exact key (via `inspectorNoticeRepo.archiveActiveSystemByDedupeKeyPrefix`) before publishing the current one, so after a check-in the reminder flips to "Check out" instead of being deduped-stuck on "Check in". **Ghost cleanup (#25, `ArchiveCompletionRemindersSubscriber`, `inspector-execution/application/subscribers/`, wired in `container.ts`):** archives a job's open completion reminders (by the `buildCompletionReminderAppointmentPrefix` dedupe prefix) when it **leaves SCHEDULED** (`STATUS_TRANSITION` with `fromStatus==='SCHEDULED' && toStatus!=='SCHEDULED'` — DONE resolves it, REJECTED/CANCELLED/re-offer clear the old inspector's ghost) and when its group inspector is **reassigned** (`service_group.inspector_changed.v1`, the bulk swap that emits no transition). Both legs are best-effort (logged, never thrown). Known edge: a same-civil-day re-offer to the **same** inspector won't re-send (the archived key still dedupes, since `findByDedupeKey` matches archived rows) — rare and documented.

**pg-boss usage pattern:**
```typescript
// Send a job
await boss.send('notification.send', { notificationId }, { retryLimit: 6, retryBackoff: true })

// Register a worker
await boss.work('notification.send', async (job) => { ... })

// Schedule a recurring job
await boss.schedule('notification.reminder', '0 8 * * *', {})
```

**Retry baseline:**

1. Immediate first attempt
2. Backoff: exponential (`retryBackoff: true`), approx sequence: `15s`, `45s`, `2min`, `5min`, `15min`
3. Max attempts: 6 (`retryLimit: 6`)
4. After limit: job state becomes `failed` in `pgboss.job` table → operational alert

**DLQ equivalent (pg-boss):**

- Failed jobs (state=`failed`) persist in `pgboss.job` per domain queue
- Alert on accumulation above configured limit (query `pgboss.job WHERE state='failed'`)
- Reprocessing: call `boss.resume(jobId)` only with idempotency active
- Retention: `deleteAfterDays: 30` (configurable per queue)

**Idempotency:**

- Required for: mass import/creation, offer acceptance, start/finish inspection, notifications, financial entries
- HTTP: `Idempotency-Key` header
- Jobs: unique `event_id` + operation type
- Same key + same payload → same result; same key + different payload → `409 Conflict`
- Persistence: idempotency table with `key`, `scope`, `status`, `result_ref`, `expires_at`

---

## 10. Integrations

### SMS/Email

- Providers: MobileMessage (SMS), Resend (email)
- Implement via adapter pattern (easy to swap providers)
- Circuit breaker on external calls
- Fallback: keep in `pending_retry` → DLQ on exhaustion
- **SMS cost observability (F06-1):** every dispatched SMS logs `notification.sms_dispatched { notificationId, tenantId, templateCode, parts, encoding, length, truncated }` (no recipient, measured on the prepared body) and feeds `MetricsCollector.addSmsParts(templateCode, parts)` → `/metrics` `notification.smsPartsByTemplate` (L-F06-11). Email and provider-failure paths do neither.
- **New rental-tenant template codes (F06-1):** a customizable tenant-facing code is **one code with two channel rows** (EMAIL + SMS) like `TENANT_PORTAL_LINK` — **never an `_SMS` twin** (the `templateFamily()` fold in `notify-on-status-transition.handler.ts` would cross-suppress). The `TENANT_ETA_{MORNING,ON_THE_WAY,DELAY}` seeds live in `platform-notification-templates.ts`; SMS bodies are GSM-7 only (no en dash / apostrophe).
- **`UpsertNotificationTemplateUseCase` required-var guard (F06-1, L-F06-09):** a template whose code has `required` vars in the shared `TEMPLATE_VARIABLES` is rejected (`ValidationError` 400 `Missing required variables: …`, `field 'bodyHtml'`) when `subject + bodyHtml` omits one — the same `findTemplateVariableIssues` the web editor uses (only `missing` applied). So "never a notice without a time" holds for API-saved templates too.
- **`TENANT_ETA_*` are pinned OPERATIONAL (F06-1 D2/Q21, D4):** the upsert forces these codes to `OPERATIONAL` and rejects any other `notificationClass` (`ValidationError`, `field 'notificationClass'`). A `TRANSACTIONAL` class is exempt from the daily sending cap and always sent, so without this pin an operator — including a `CL_ADMIN` editing its own override — could reclassify an arrival-notice template and exempt it from the cap.
- **`CreateNotificationOutput.created` (F06-1):** `{ notificationId, created }` — `created: false` means the deterministic id already existed (no job enqueued), the dedupe signal F06-2's triggers rely on. No existing caller reads it.

### Tenant arrival-notice prediction (F06-1, module `tenant-eta/`)

- **No sends, no migration** — this task only builds what TASK-F06-2 (triggers) and F05 consume. `domain/`: `computeEtaBand`/`formatEtaBand`/`wallTimeHHmm` (±30-min band, agency tz, GSM-7); `getTenantEtaNotificationId` (UUID v5, fixed namespace, dedupe by kind+appointment+date+channel); `ITenantEtaPlanReader` + `infrastructure/prisma-tenant-eta-plan.reader.ts` (`loadPlan`/`findPlanByInspectorDate`/`listSweepCandidates`, builds the shared `EtaPlanInput`/`EtaRealEvents` + a `stopMeta` confirmation map). Exposed as `container.tenantEta.planReader`.
- **Cross-tenant read exception (D9, §5.6 / root §7.1):** the reader deliberately reads a whole inspector plan (stops of several agencies) with no `tenant_id` filter, only to compute times; **no HTTP route returns the plan**, and F06-2 creates each notification with the appointment's own `tenant_id`. The scoping proof is `tests/integration/db/tenant-eta-plan.reader.integration.test.ts` (two agencies coexist; reassigned/deleted stops drop out).
- **`IInspectorFieldEventRepository.findLatestLateNoticeByAppointmentIds(ids, since)`** (DISTINCT ON, `type='LATE_NOTICE'`) feeds the predictor's D18 floor.
- **Compliance stance (F06):** arrival-time notices are factual-service `OPERATIONAL` messages with **no "reply STOP" footer**. There is **no per-person stop mechanism** (decision 45, 25/11): the consent opt-out feature — the recipient link-unsubscribe (removed Jun 2026), the standalone manual opt-out use case (removed PR-14), the operator consent lookup/override UI + routes (removed PR-1) and the send-time consent read + the consent entity/port/repository (removed PR-2) — is retired entirely. The send pipeline no longer reads consent; `OPERATIONAL`/`TRANSACTIONAL` are always sent and `MARKETING` is `SKIPPED` (`MARKETING_NOT_SENT`). Only the agency-level `tenantEtaNoticesEnabled` / rental-tenant switch gate arrival notices. Supersedes the F06 Q21 "respeitar o consentimento" and L-F06-03. (The `notification_consents` table + the `ConsentChangeSource` Prisma enum are dropped in PR-3.)

### Tenant arrival-notice triggers (F06-2, module `tenant-eta/application/`)

- **No migration, no HTTP route, no `api-types` change.** Three trigger families funnel into one `TenantEtaNotifier` (`container.tenantEta.*`): the morning job, the on-demand `tenant-eta.evaluate` job (fed by domain-event subscribers), and the delay sweep. The notifier applies guards in a fixed order — `enabled` → before-morning-hour (D13) → agency `tenantEtaNoticesEnabled` (L-F06-06) → agency rental-tenant switch (D10) → flow type → tenant confirmation (L-F06-02) → ON_THE_WAY ≤ 60-min lead (L-F06-01) → recipients (D1/channelMode) → SMS budget reserve (D15) — then creates one row per channel via `CreateNotificationUseCase` with the F06-1 deterministic id, so a stop/day/channel is sent **at most once** (01.A7) even under a three-trigger race. SMS recipients are `toE164Au`-normalized to a canonical number. `payloadJson` carries `etaBandFromAt`/`serviceStartAt`/`planVersion`/`approximate` (not template vars; survive the scrub).
- **Jobs (`main/workers.ts`, inline, Sydney tz):** `tenant-eta.morning` (`'0 * * * *'`) → enabled-gate → `tenantCronTick.runDue('tenant-eta.morning', morningHour, …)` → `SendMorningEtaNoticesUseCase` (per agency 07:00; cutoff 09:00 in the use case re-checked before each create — the mandatory hour-limit for a `>=`-claiming tick, since a late claim must not send); `tenant-eta.evaluate` (on-demand `boss.work`) → `EvaluateTenantEtaUseCase` (FINISH/CANT_DO next-stop ON_THE_WAY-or-DELAY + tail delays/early-change; LATE_NOTICE re-checks all pending; STALE re-enqueues ≤ 3 attempts then gives up); `tenant-eta.sweep-delays` (`'*/30 * * * *'`, `{teamSize:1,teamConcurrency:1}`) → `SweepTenantEtaDelaysUseCase` (`listSweepCandidates` → delays + early-changes + daily-volume warn). All three bump BOTH worker test sites (`tests/unit/workers.test.ts` counts + `src/main/__tests__/workers.test.ts` `EXPECTED_SCHEDULES`).
- **Subscribers only enqueue a durable job, never rethrow** (`application/subscribers/`): on `STATUS_TRANSITION → DONE` with `metadata.source === 'INSPECTOR_FINISH'` (set by `FinishInspectionUseCase`; a manual OP/AM DONE has no source → `enqueue_skipped { MANUAL_DONE }`, L-F06-04), on `→ REJECTED` with `metadata.source === 'INSPECTOR_CANT_DO'` (D16), and on `INSPECTOR_FIELD_EVENTS.RECORDED` `LATE_NOTICE`. `occurredAt` comes from the event envelope.
- **Dedupe is by exact code + appointment + agency-local day + channel** (never a `_SMS` family, D11); `alreadyNotified` counts since the stop's agency-local midnight (a `SKIPPED_OPT_OUT`/`FAILED` row counts). The SMS budget reserve (D15) stops arrival SMS at `floor(cap × smsBudgetSharePercent/100)` using the pipeline's UTC-day counter (emails keep going). Metric `MetricsCollector.tenantEtaNoticeCounts['{kind}|{channel}']`; warn `tenant_eta.daily_volume_high` above `TENANT_ETA_DAILY_SMS_WARN_THRESHOLD` (500). Nothing is sent until an AM/OP enables `tenantEtaNotices` (born off).

### Maps/Geocoding

- Provider: Mapbox
- Fallback: `GeocodingStatus` `PENDING` → `SUCCESS`/`FAILED` via the `property.geocode` and `property.geocode-retry` jobs; `MANUAL` when the user types lat/lng.
- **On-save address validation (V-1, `ADDRESS_NOT_VERIFIED`).** `CreatePropertyUseCase` and `UpdatePropertyUseCase` geocode the address **synchronously** (rule A) and **reject on save** when it fails — `422 ADDRESS_NOT_VERIFIED` with `details[0].reason` = `NOT_FOUND` (null result) / `COARSE_RESULT` / `LOW_RELEVANCE` (`PropertyAddressNotVerifiedError`); **nothing is written**. Create: an accepted result stores `SUCCESS`; a timeout/transient error keeps `PENDING` + async job (V4 provider-down). **Update (V10):** `addressChanged` is whether the effective address **differs from the stored one** via the shared `isSameGeocodingAddress` (street, addressLine2, suburb, state, postcode, country) — **not** "an address field is present in the body". The property form always re-sends the pre-filled address, so the old field-present definition re-geocoded (and could 422) an unchanged address and rewrote coordinates on every screen edit. Now: an address that actually **changed** geocodes synchronously (accepted → `SUCCESS` direct, no job; rejected/null → 422; timeout/transient/no-geocoder → `PENDING` + job); an **unchanged** address that is already located (`SUCCESS`/`MANUAL`) calls **no** geocoder and keeps its coordinates + marker; an **unchanged** address re-sent on an **unlocated** row (`FAILED`/`PENDING`) never 422s and re-enqueues the async `property.geocode` worker as the pre-V-1 recovery (only when address fields are in the body — a notes-only edit of a `FAILED` row still does nothing). The `properties_normalized_address_active_unique` pre-check is gated on the same `addressChanged`; this is behaviour-preserving (an identical re-send only ever matched the row itself). A **manual coordinate pair** wins on both create and update → `MANUAL`, no text validation (the V2 rural escape). The property embedded in `POST /v1/appointments` goes through `CreatePropertyUseCase`, so it gets the same 422 (V9). **R3:** the earlier "an address edit → `PENDING` + job" expectation is superseded — a wired geocoder now resolves the edit synchronously. `UpdatePropertyUseCase` takes the `geocodingService` (+ optional sync timeout) in the container.
- `MAPBOX_ACCESS_TOKEN` is called server-to-server: it must have **no browser URL restriction**. It is a distinct credential from the frontend's `VITE_MAPBOX_TOKEN` (which is legitimately URL-restricted). A URL-restricted token used here fails every call with 403, since Mapbox's restriction checks the `Referer` header, which server-side requests never send.
- **Every coordinate written to the database comes from permanent geocoding** (`permanent=true`, Mapbox terms). Temporary geocoding (the default mode, and the address autocomplete in `mapbox-address-lookup.service.ts`) is for display only and must never be persisted. Clients never send autocomplete coordinates (the web branch/property forms do not post them); the backend geocodes the address in permanent mode. **`createPropertySchema` now accepts an optional `latitude`/`longitude` pair (V-1 / V2):** a complete pair is a manual pin that wins — stored `MANUAL` without validating the address text. A latitude/longitude in an **update** body is user input: stored as `MANUAL` only when it differs from the stored pair at 7 decimal places, otherwise the current status is kept (null/null on a non-`MANUAL` property, and incomplete pairs, are ignored — never `MANUAL` without a coordinate). A stored coordinate is permanent iff `geocoded_permanently_at` is set. If the account rejects permanent mode (`MAPBOX_PERMANENT_GEOCODING_UNAVAILABLE`), store no coordinate, set `FAILED` with `geocoding_failure_code`, and do not re-enqueue (the retry sweep skips coded failures). The port `IGeocodingService.geocode(address, { mode })` defaults to `permanent`; `temporary` is display-only (autocomplete, connection test) and never persisted. **Result-quality gate (rule A, O-14):** the port result carries `relevance` (0–1), `placeType` (Mapbox `place_type[0]`) and the feature `context` read **SEPARATELY** (no longer collapsed) into `suburb` (the `locality.*` — the field is still named `suburb` but now holds ONLY the locality), `place` (the `place.*`) and `postcode` (the `postcode.*`). `classifyGeocodingResult(result, expectedSuburb, expectedPostcode)` (`property/domain/geocoding.service.ts`) is applied wherever a non-null result is consumed — `GeocodeWorker`, `PropertyEntity.applyGeocodingResult`, `geocodeInspectorBase`, the import preview (`ImportGeocodeVerifier`), branch create/update, `day-plan-origin`, and `regeocode-permanent.ts` — and **every one threads the informed suburb AND postcode** (both mandatory params). **Only a confident address in the informed suburb succeeds:** `address` with `relevance >= 0.8` **AND** (`normEqualSuburb(result.suburb /* locality */, expectedSuburb)` **OR** (`normEqualSuburb(result.place, expectedSuburb)` **AND** the returned postcode equals the informed postcode)) → `SUCCESS`. The **place+postcode branch** is the CBD case (O-14): Mapbox returns a finer locality like `The Rocks` while the address is registered at the place level `Sydney`, so `place` + `postcode` confirm it (e.g. `100 George St, Sydney 2000` accepts; `30 Bridge St, Sydney 2000` → `Rydalmere 2116 @0.99` rejects). `address` with `relevance < 0.8` → `FAILED` `LOW_RELEVANCE`; `address` matching neither branch → `FAILED` **reusing `LOW_RELEVANCE`** (no new reason code, no api-types change); **any other place type** (`locality`/`place`/`postcode`/`district`/`region`/`country`/…) → `FAILED` `COARSE_RESULT`. **No house-number requirement.** The gate **fails CLOSED**: `normalizeSuburb`/`normEqualSuburb` (`src/shared/domain/geocoding-address.ts`) compare EXACTLY after lowercasing + stripping accents/hyphens/apostrophes + collapsing whitespace (`Brighton-le-sands` == `Brighton Le Sands`) and are false when either side is empty, and the place branch additionally needs a non-empty **postcode** match (exact, **trim-only** normalization), so an empty informed suburb **and** postcode rejects. `COARSE_RESULT`/`LOW_RELEVANCE` are failure-code strings, not enum values (no migration). A result **without** a `placeType` (stub/legacy source or test double — real Mapbox always sets it) is accepted. **Line-2 dedup (query only):** `dropDuplicateLine2(street, line2)` (same file) drops a Line 2 that STARTS WITH the street (bad-import shape) from the geocoding query; it is the single source consumed by ALL three query builders (`formatGeocodingQuery`, `propertyFullAddress`/`PropertyEntity.fullAddress`, the import `apply-geocode-verification` fullAddress) so the A≡B lock holds. An EMPTY street never drops L2. The stored `address_line_2` and the per-tenant dedup key `buildNormalizedAddressKey` are untouched (two distinct units on one street stay distinct). An import-preview `found` verification carries `mode: 'permanent'`; a `found` without a mode (a pre-deploy preview) is committed as PENDING and re-geocoded. **(PR-18b)** `ImportGeocodeVerifier` applies rule A before mapping: a coarse/low-relevance result is returned as `not_found` (so the commit worker persists `FAILED`, exactly as the async worker would), never as a `found` SUCCESS coordinate. Branches geocode their address on save via the same port and store coordinates in `address_json` with a `branches.geocoded_permanently_at` marker; **(V-2, supersedes the PR-18b branch clause)** a rule-A failure now **rejects the save** — `create-branch`/`update-branch` throw `BranchAddressNotVerifiedError` (`tenant/domain/tenant.errors.ts`, `422 ADDRESS_NOT_VERIFIED`, `details[0] = {field:'address', reason}` with `NOT_FOUND` for a null result / `COARSE_RESULT` / `LOW_RELEVANCE`) and **nothing is written**. Only a timeout / transient error / `MAPBOX_PERMANENT_GEOCODING_UNAVAILABLE` saves the address WITHOUT coordinates (null marker, V4 provider-down); an EMPTY address and an edit that does not change the address (same-address short-circuit) never call the geocoder. **Branches have no manual-pin escape** (branch coordinates are unused by the product) — the only escape from a rejection is correcting the address text. Shared helpers `formatGeocodingQuery`/`isSameGeocodingAddress` (`src/shared/domain/geocoding-address.ts`) and `geocodeWithTimeout`/`GEOCODE_SYNC_TIMEOUT_MS` (`src/modules/property/application/services/geocode-with-timeout.ts`) are the geocoding query/timeout contract reused by F01. **O-9 + country canonicalization:** `isSameGeocodingAddress` treats a **missing/empty `country` as the platform default `'AU'`** (O-9, #1405) and **canonicalizes `'Australia'` ≡ `'AU'` case-insensitively** on both sides before comparing — so an imported property stored with `country: 'Australia'`, re-sent as `'Australia'` (or normalized by a form to `'AU'`), compares EQUAL and a legacy/import country difference never reads as a change (no false 422 / needless re-geocode), while the no-coordinate recovery attempt is preserved (safe: AU-only platform). It does NOT change the Mapbox query (`formatGeocodingQuery` keeps whatever country text; Mapbox accepts both). **Legacy backfill (X02-2):** `src/scripts/regeocode-permanent.ts` re-geocodes legacy properties and branches in permanent mode, detects/restores false-`MANUAL` rows from the `property.updated` audit (two proofs: address unchanged in the transition + current pin within tolerance of a fresh permanent geocode), strips temporary coordinates from committed import `preview_json`, and bulk-resumes account-blocked rows (`--retry-failed-permanent`). It is **dry-run by default** and its execution is a gated OPS step (run only after X02-1 is deployed — see `docs/runbooks/regeocode-permanent.md`), never a recurring job. Its DB methods live on the script-scoped port `ILegacyRegeocodeRepository` (`modules/property/domain/legacy-regeocode.repository.ts`) implemented by `PrismaPropertyRepository` (reusing its `syncCoordinates`, so PostGIS stays consistent); every coordinate write is a compare-and-set on `updated_at`, and a `null` legacy result sets `geocoding_status = FAILED` + `geocoding_failure_code = 'LEGACY_PERMANENT_NO_RESULT'` while keeping the coordinate (an accepted residual). **(PR-18b)** a coarse/low-relevance result is rule-A-rejected in the shared `geocodeWithRetry` funnel (one gate for all three phases — properties, branches, false-manual — logged `regeocode.result_rejected_coarse`) and treated EXACTLY like a no-result for the coordinate write: the legacy coordinate is kept, never overwritten with a coarse pin marked SUCCESS, so running the script in prod no longer reintroduces the PR-18 defect en masse. The **report separates rejections by reason** so a dry/apply run measures the 0.8 rule's impact: `report.properties`/`report.branches` each carry `rejectedCoarse` and `rejectedLowRelevance` arrays (`{ id, propertyCode|name, tenantId, placeType, relevance, returnedSuburb }`) distinct from `noResult` (genuine null), and a rejected false-MANUAL row is `ambiguous` with `reason: 'coarse_result' | 'low_relevance'`. **Final-rule counters** `report.lineTwoOmitted` (queries that dropped a street-repeating Line 2) and `report.rejectedSuburbMismatch` (address rejections caused by the returned suburb, logged with informed vs returned) measure the address-rule's reach. The reported `returnedSuburb` is the returned locality, falling back to the returned place (O-14) when no locality is present. A re-reject keeps the legacy coordinate: the `GeocodeWorker` reject path updates only status + code, never nulling `lat`/`lng`. The property audit for a rejection stays `property.geocode_permanent_no_result` with `metadata.code` set to `COARSE_RESULT`/`LOW_RELEVANCE` (+ placeType/relevance). The gate runs only on `--apply` (dry-run makes no Mapbox call), so the rejection buckets populate during `--apply`. **F01-1 inspector base address:** `geocodeInspectorBase(geocoder, address, logger, clock)` (`modules/inspector/application/services/geocode-inspector-base.ts`) wraps that contract in permanent mode and never throws (`{lat,lng,geocodedAt}` or `{failed: 'no_results'|'error'|'timeout'|'permanent_unavailable'|'coarse_result'|'low_relevance'}` — the last two are the PR-18 rule-A rejections); the inspector create/OP-update/self-update use cases geocode the base **before** any write. **On-save validation (V-3 + V10, mirrors `update-branch.use-case`):** validation runs only when the base **changed**. "Same address" is compared via the X02 `isSameGeocodingAddress` helper on the RAW stored address (parse-tolerant — `formatGeocodingQuery` reads only known fields, so a legacy/non-AU-schema shape that normalizes the same counts as unchanged), NOT the AU schema. Cases: (1) unchanged **with** a coordinate → skip (no Mapbox, keep the pair); (2) unchanged **without** a coordinate (legacy row / prior outage / backfill not run) → still geocoded as a **recovery** attempt — accepted fills the coordinate, a rejection there **never 422s** (saved without a coordinate + `baseGeocodeFailed`, so other fields stay editable; Pedro's rule — never remove a real recovery path); (3) a **changed** base failing rule A → `422 ADDRESS_NOT_VERIFIED` (`InspectorBaseAddressNotVerifiedError`, `details[0].reason` = `NOT_FOUND`/`COARSE_RESULT`/`LOW_RELEVANCE`), nothing written (on create, neither the User nor the Inspector row). Create always has a new base, so it always validates. The throw is gated `if (reason && !sameAsStored)`. `baseGeocodeFailed` now means only "could not be located right now" (V4/recovery), never "invalid address". The pure classifier `inspectorBaseRejectionReason(failure)` maps a failure to its `AddressNotVerifiedReason` or `null`; `geocodeInspectorBase` itself still only RETURNS `{failed}` and never throws, so `scripts/backfill-inspector-base-coords.ts` keeps recording rule-A rejections as non-fatal `failed` rows. The geocoding port stays in `property/domain` (imported cross-module; not moved). The one-off `scripts/backfill-inspector-base-coords.ts` backfills existing addresses (dry-run offline; `--apply` CAS-writes, aborts if Mapbox unconfigured; `container.geocodingService` is exposed for it).

### Routing

- Provider: **Mapbox**, behind a routing port (`IRoutingService`) with a haversine stub for tests, wired through the Integrations Hub `mapbox` config like geocoding.
- **Routing engine (F04-1, module `day-plan/`).** `IRoutingService` (`domain/routing.service.ts`) + `MapboxRoutingService`/`StubRoutingService` (`infrastructure/routing/`) + `DynamicRoutingService` (in `integration/infrastructure/dynamic-providers.ts`, resolves the `mapbox` token per call). A shared Postgres token bucket `routing_rate_limit_buckets` (**no `tenant_id`** — platform infra like `cron_job_runs`; one bucket per profile, atomic `UPDATE … RETURNING` with `clock_timestamp()` serializes the two Fly machines, `PostgresRoutingRateLimiter`) caps the per-token/per-environment Mapbox rate (D16/D17). Kill switch env `DAY_PLAN_ROUTING_PROVIDER=mapbox|stub` (default `mapbox`, validated at boot) forces the stub without stopping the publication job; `metrics.recordRoutingProviderCall` adds `routingProviderFailuresByCode` to `/metrics` (L-F04-09). `PlanRouteService.compute` (`application/services/`, `container.dayPlan.planRouteService`) orchestrates matrix → pure optimizer (`@properfy/shared` `route-planning`) → final per-leg Directions pass (`depart_at` ≥ now+60 s; <10 m legs skip Directions) → geometry; interactive mode falls back to the stub with `approximate`, strict (job) mode throws `RoutingDeferredError`. TASK-F04-2 persists the plan (minus routing results since Plan B) and consumes this service. **Plan B (072/074): `compute` results are never persisted** — the read path recomputes **geometry only** on demand via `recomputeRoutingForRecord` (`application/recompute-routing.ts`, PRESERVE_ORDER, interactive+non-strict) / `ComputeDayPlanUseCase.routingFor`. **Directions-only GET (PR-C 074):** `resolveMatrix`'s `needsProviderMatrix` is `OPTIMIZE || forceProviderMatrix`, so PRESERVE_ORDER (the GET geometry recompute) no longer calls the Mapbox Matrix (stub-seeded timeline, overwritten by the per-leg Directions pass). `PlanRouteService.previewOrder` passes `forceProviderMatrix: true` and evaluates a candidate order on a fresh matrix (0 Directions, `etaSource 'MATRIX'`) for the preview endpoint.
- **19:30 publish job (F04-2, `day-plan/`).** `day-plan.publish` (`'30 * * * *'`, Sydney, singleton `teamSize/teamConcurrency 1` + `singletonKey`, `expireInMinutes 30`) is registered by `registerDayPlanPublishWorker` (`src/main/day-plan-publish.worker.ts`), not inline in `workers.ts`. The handler runs `tenantCronTick.runDue('day-plan.publish', 19, gate)` — the gate releases the `day-plan.publish` claim of any tenant whose T-1 (`appointment.reject-unconfirmed`) has not run yet via the read-only `ICronJobRunRepository.hasClaim` (TenantCronTick itself is unchanged) — then `PublishDayPlansUseCase.execute({ attempt, budgetMs: 25*60_000 })`. The due set is `repo.loadPublishDue()` (claims → `plan_date = local_date + 1`, pure `deriveDueInspectors`: every active agency claimed, not already published+notified). Processing is sequential: compute+`SCHEDULED_PUBLISH` publish, freeze published ETAs, send one critical `ROUTE_PUBLISHED` notice (F02, dedupe `route-published:{inspectorId}:{date}`). The notice fires **only for the genuine next-day plan** (`entry.date === todayCivil + 1` in the plan timezone) **and only once the plan status is `PUBLISHED`** (D-13/PR-06, decision #2 option 1): a `DRAFT` (the inspector's publication window is still closed) or a same-day plan that a lingering publish claim pulled into the due set is **never** notified and its `notifiedAt` stays null, so it is not falsely marked as announced. The fixed title stays "Your route for tomorrow is ready" (no date-checking text). Attempts 1–2 defer on `RoutingDeferredError` (stop the batch, `continuation` → `boss.send({attempt+1}, startAfter 120)`); attempt 3 publishes approximate with an explicit reason. Kill switch env `DAY_PLAN_PUBLISH_ENABLED` (default `true`; `'false'` unschedules). `publish_completed` logs at `error` when approximate≠NO_PROVIDER or a deferral on attempt 3; `metrics.incrementDayPlansApproximate` adds `routing.dayPlansApproximateTotal` to `/metrics` (L-F04-09). `withJobMetrics` now lives in `src/main/with-job-metrics.ts` (shared by `workers.ts` and this worker).
- **Route sheet, metric & purge (F04-2, `day-plan/`).** The route sheet (`GET /v1/inspector/day-plans/:date/sheet` INSP 20/min; `?format=pdf|xlsx`, `csv`→400) recomputes through the same read use case as the inspector GET (so INSP gets the L-F04-01 no-routing STALE clear), then `DayPlanSheetRenderer` (`infrastructure/day-plan-sheet.renderer.ts`) renders XLSX (shared `ExcelJsXlsxGenerator.generate(cols, rows, { sheetName, preamble })`, worksheet "Route") or PDF (`PdfKitDayPlanSheetGenerator`, built-in Helvetica → no font assets). Both formats share `buildDayPlanSheetRows` so they never drift. The columns are `#`, `Window`, `ETA`, `Address`, `Service`, `Agency` (`stop.agencyName`), `Contact`, `Key`, `Notes` (`stop.rentalTenantNote` — the rental tenant's portal observation, em-dash when null); the day-plan stop now carries `rentalTenantNote` (read straight off the appointment scalar in `prisma-day-plan-input.reader.ts`, no query change, threaded through `DayPlanCandidate` → `day-plan-response.builder.ts`). INSP downloads are limited to the last 30 days (`DAY_PLAN_SHEET_TOO_OLD`); each delivered sheet writes a `day_plan.exported` audit with **no** personal data (`{ format, date, stops, actorRole }`); times carry a short tz suffix (`08:00 AWST`) only when agencies differ; the filename slug transliterates the inspector name (NFKD) with an `inspector` fallback (L-F04-10). The "Route ETA accuracy" metric (`GET /v1/day-plans/eta-accuracy?days=7..90` AM/OP 60/min, `GetRouteEtaAccuracyUseCase`) is the mean absolute error between each stop's **frozen published** start and the actual check-in over a `days`-long window ending today (Sydney), dropping outliers >180 min and classifying `INSUFFICIENT_DATA`/`OK`/`ABOVE_THRESHOLD` against a 10-min threshold / 30-sample floor; the repo query (`getEtaAccuracySamples`) owns the published-vs-latest / approximate / abandoned / status-join exclusions (L-F04-15, FR-014). `/v1/day-plans/eta-accuracy` and `/v1/day-plans/preview` are the only AM/OP `/v1/day-plans/*` routes — the parametric operator routes (`GET /:inspectorId/:date`, `.../recalculate`, `.../sheet`) were removed (PR-13, C-2 decision 3: only the inspector sheet is in scope), so there is no parametric route left to disambiguate. **Plan B (072) removed the `day-plan.purge-route-data` job**; **PR-C (074) dropped the four dead columns** (`route_geometry`, `routing_matrix_json`, `leg_travel_json`, `geometry_purged_at`; migration `20261107000000_drop_day_plan_route_columns`) and removed the transitional PR-A cleanup (`ClearStoredRouteDataUseCase`, `repo.clearStoredRouteData()`, the worker invocation and the one-time `boss.unschedule('day-plan.purge-route-data')`). `published_*` are untouched (the metric still reads them).
- **Stop alert flags (#2, `day-plan/`).** `dayPlanStopSchema.alerts` (`{ hasOpenIssue, keyRequired, hasKeyLocation, hasRestrictions }`) is derived on the read path from existing data — **no new "maintenance" field/table/migration**. `prisma-day-plan-input.reader.ts` adds a filtered relation `_count` on the appointment: `property_issues` where `deleted_at IS NULL` (an open F10 issue **linked to the appointment** — same scope as the appointment-list `withIssues` filter) and `restrictions`, plus the `key_location` scalar; these thread onto `DayPlanCandidate` as optional `hasOpenIssue`/`hasRestrictions`/`keyLocation` (optional so existing fixtures need no change; the reader always sets them). `day-plan-response.builder.ts` maps `alerts` for every stop (`hasKeyLocation` = `key_location` trimmed-non-empty; `keyRequired` mirrors the top-level flag; absent candidate ⇒ all false). The front badges (icon+shape+colour a11y) are a **separate stacked PR**. Real-DB proof: `tests/integration/db/day-plan-stop-alerts.db.test.ts` (a deleted issue does not count; per-appointment scoping).
- **Schedule-item alert flags (#2, `inspector-execution/` + `appointment/`).** The inspector schedule/month card (`AppointmentCard`) consumes the SAME presence-only alerts (`inspectorScheduleItemSchema.alerts`), derived on the shared appointment list read path. `prisma-appointment.repository.ts` `findAll` adds the filtered relation `_count: { property_issues: { where: { deleted_at: null } } }` (restrictions rows + `key_location` were already selected/mapped) and maps `hasOpenIssue`/`hasKeyLocation`/`hasRestrictions` onto `AppointmentListItem` (optional, default false; `findVisibleForInspector` delegates to `findAll`). `get-inspector-schedule.use-case.ts` `toScheduleItem` builds `alerts` (`keyRequired` mirrors the top-level flag); `toMonthItem` inherits it. No new field/table/migration — same reuse as the day-plan stop. Real-DB proof: `tests/integration/db/schedule-item-alerts.db.test.ts` (deleted issue does not count; per-appointment scoping).
- **Plan B — no routing result persisted (072/073/074, `day-plan/`).** Routing results (geometry, matrix, per-leg durations) are **never written** to `day_plans`; **PR-C (074) dropped** the four dead columns and removed `routingInput` from the contract. `GET` responses recompute **geometry only** on demand via `recomputeRoutingForRecord` / `ComputeDayPlanUseCase.routingFor` (PRESERVE_ORDER, interactive+non-strict), **Directions-only** (no provider Matrix — `resolveMatrix` only calls Matrix for `OPTIMIZE` or when `forceProviderMatrix`); a degraded recompute (rate-limited/provider error) ORs `approximate`/`approximateReason` so the client never treats a stub line as real. Past-day GETs skip the recompute (geometry null). `POST /v1/inspector/day-plans/:date/order/preview` (INSP, own `inspectorId`, 30/min, `PreviewDayPlanOrderUseCase` → `PlanRouteService.previewOrder` with `forceProviderMatrix: true`, `etaSource 'MATRIX'`, 0 Directions, persists nothing; 404 / 409 version-or-nothing-to-reorder / 400 `DAY_PLAN_ORDER_MISMATCH`) — **it serves a started day too**, reordering the not-started tail from the last executed stop (effective `LAST_STOP` origin), matching `PUT /order` (D18; F04-tarefas.md line 725/726). `PUT /order`/`recalculate`/`origin` recompute on demand. `routingInput`/`dayPlanRoutingInputSchema`/`toOptimizerInput`/`buildLegOverrides` are **removed** (PR-C); `DAY_PLAN_ALREADY_STARTED` now applies only to the **origin** endpoints (L-F04-07), not reorder/preview. **Day origin geocoding rule A (V-4):** `SetDayPlanOriginUseCase` geocodes the address in permanent mode and applies the shared `classifyGeocodingResult` — a rejected result (null / postcode- or city-level / below-relevance) → `422 DAY_PLAN_ORIGIN_NOT_FOUND` carrying the machine `reason` (`NOT_FOUND`/`COARSE_RESULT`/`LOW_RELEVANCE`) in `details[0]` and the matching `ADDRESS_NOT_VERIFIED_MESSAGES` headline as its message (the code is unchanged; nothing is saved); a good result recomputes the route as before, and re-saving the same address on a fresh plan still skips geocoding. The response `origin.label` now includes street + number when the base/override address carries them (O-1), not just suburb/state/postcode. **Suggested-order baseline (D-06 / 01.A2):** on a manual reorder (`PUT /order` → `REORDER`/`FIXED_ORDER`) `ComputeDayPlanUseCase` keeps the stored `suggestedOrder` pointing at the prior optimizer recommendation rather than overwriting it with the saved order (the save validates the id set is unchanged, so it stays valid), so the app's "+N min vs. suggested" delta survives a save instead of collapsing to "Same finish time as suggested"; `OPTIMIZE` (recalculate/publish) sets a fresh `optimizedOrder`. `PRESERVE_ORDER` (auto-recompute: `ON_OPEN` / `ORIGIN_CHANGE`) recomputes the optimizer suggestion into `optimizedOrder` **only when the input fingerprint changed** (origin or stop-set change) — gated by `fingerprintChanged` in `ComputeDayPlanUseCase`, which threads `forceProviderMatrix` to `PlanRouteService.compute` so the recomputed suggestion is provider-quality (+1 Matrix, 0 extra Directions) — and keeps the stored suggestion untouched on a no-change reopen (0 Matrix). This stops an `ORIGIN_CHANGE` from collapsing "suggested" onto the manual order (D-06, PR-03). A provider-quality suggestion makes a negative "+N min vs. suggested" delta rare but **not impossible** — above 8 stops the optimizer is heuristic and minimizes the weighted `routeWeights` objective, not finish time, so a suggested order can still finish after the manual one; the PWA renders that honestly as "−N min vs. suggested" (`reorder-preview.ts` `formatDelta`, pinned by `reorder-preview.test.ts`).
- **Route-weights preview (F04-2b, `day-plan/`).** `POST /v1/day-plans/preview` (AM/OP, 10/min, `PreviewRouteWeightsUseCase`) is an AM/OP what-if on the platform `routeWeights`: it computes two variants — `current` (saved `routeWeights` via `IPlatformSettingsReader`) and `proposed` (request weights) — for one inspector on one upcoming day over a **single shared travel matrix** (`PlanRouteService.previewWeights`: **1 Matrix call, 0 Directions**, matrix-only ETAs with forward slack, `etaSource 'MATRIX'`), persisting nothing. RBAC is in the use case (`assertRoles(['AM','OP'])`, action `day_plan.preview_weights` — a freeform audit label, not a role-matrix key). Guard order role→date-range→inspector: `date` outside today..today+14 **in the actor's effective tz** (`AuthContext.timezone ?? PLATFORM_TIMEZONE`) → `422 DAY_PLAN_PREVIEW_DATE_OUT_OF_RANGE` before any routing; unknown inspector → `404 INSPECTOR_NOT_FOUND`. Origin = the inspector's geocoded base (→ none), never a saved override or `LAST_STOP`; executed stops excluded via `classifyStops`. Consumes the F04-2 shared contract (`previewRouteWeightsRequestSchema`/`routeWeightsPreviewResponseSchema`); no schema/migration. A static AM/OP `/v1/day-plans/*` route (L-F04-14).
- **Inspector onboarding slice (F04-2, 00.2).** `inspectors.onboarding_completed_at` (`DateTime?`, no `tenant_id`) is stamped once by the heartbeat: `inspectorAppStateSchema.onboardingCompleted` (`z.literal(true).optional()`) flows through `RecordInspectorAppStateUseCase` into the single `$executeRaw` of `recordAppState()` as `CASE WHEN $onboardingCompleted THEN COALESCE(onboarding_completed_at, $now) ELSE onboarding_completed_at END` (R-F01-02, never a separate write). `GET /v1/inspectors/me` and the AM/OP detail return `onboardingCompletedAt`; `applyInspectorFieldVisibility` strips it for CL_* (visible to AM/OP and the inspector itself, like the base-address group).
- **Matrix** (`driving-traffic` up to 10 coordinates, `driving` above) is used **only to choose the stop order**. **Directions** (GA) computes the final ETAs and the geometry, **one call per leg with `depart_at`** = that leg's planned departure.
- **No beta APIs:** no Matrix `depart_at`, no Optimization API v2.
- **Server-side token only**, resolved per call from the Integrations Hub `mapbox` config (`IntegrationConfigResolver.getConfig('mapbox')`, stub when unset); `MAPBOX_ACCESS_TOKEN` is only the bootstrap default for that config, never read directly by adapters. Never expose it to the PWA — geometry reaches clients as GeoJSON from the backend.
- **Google is a measured exit, not an option.** Google Route Optimization's terms forbid using its output with a non-Google map, so switching means replacing the routing adapter **and** both route maps (PWA route and web Live Day) with Google Maps. It happens only if the measured ETA error (planned stop time vs. actual start) averages above 10 minutes over 30 days. Do not mix providers.

### Storage

- Provider: Supabase Storage (S3-compatible)
- Upload via signed URLs
- Validate MIME type and size on backend
- Fallback: mark `upload_failed`, allow retry

---

## 11. Observability

### Logging

- Structured JSON logs with fields: `timestamp`, `level`, `service`, `env`, `request_id`, `trace_id`, `tenant_id`, `user_id`, `route`, `method`, `status_code`, `duration_ms`
- Dev/staging: full logs to terminal
- Prod: errors and essential logs only to terminal
- **Never log secrets, passwords, tokens or credentials in clear text**

### Metrics

Two views of the same signals, both fed by the single `MetricsCollector` (`shared/infrastructure/metrics.ts`):

- **JSON** `GET /metrics` (public route, no auth) — `MetricsCollector.getSnapshot()`, for humans/debug. Unchanged; tests in `tests/unit/metrics.test.ts` assert its exact shape.
- **Prometheus** text exposition — `shared/infrastructure/prometheus.ts` (prom-client, own `Registry`, all metrics prefixed `properfy_`). `MetricsCollector` mirrors every signal into prom-client alongside the in-memory maps: HTTP and job latency are **Histograms** (`properfy_http_request_duration_seconds`, `properfy_job_duration_seconds` → real p50/p95/p99 via `histogram_quantile`), the rest Counters/Gauges (routing calls/failures, SMS parts, tenant-ETA notices, notification errors, geocoding failures, JWT key days, DLQ depth). `collectDefaultMetrics` adds process/runtime metrics. Counters are **monotonic** — `reset()` is never called in prod; when it is (one unit test) it also calls `resetPromMetrics()`.
- **Served privately, never publicly.** The exposition is on a **dedicated port `METRICS_PORT` (9091)** via a standalone `http` server (`shared/infrastructure/metrics-server.ts`, path `/metrics/prometheus`), NOT a Fastify route — because anything on the public `internal_port` 3000 is edge-routable. The port is absent from `[http_service]`, so Fly's managed Prometheus reaches it over the private 6PN network while the public edge never routes to it. Started only when `METRICS_PORT` is set (all three `fly.*.toml`); unset locally/in tests, so nothing extra listens. Grafana is Fly's hosted `fly-metrics.net` (no infra to deploy). The DLQ gauge (`properfy_pgboss_failed_jobs`) and JWT gauge are pull-based (`setDlqProvider`/`setJwtGaugeProvider`, wired in `server.ts`/`routes.ts`, read at scrape time).
- Adding a signal: add the counter/gauge/histogram to `prometheus.ts`, increment it in the matching `MetricsCollector` method (one call site), done.
- **Label cardinality is bounded by construction.** The HTTP `route` label is ALWAYS the matched Fastify route template (`request.routeOptions.url`, e.g. `/v1/appointments/:appointmentId`); an unmatched request (404s, scanners) collapses to the constant `UNMATCHED_ROUTE_LABEL` (`__unmatched__`) via `resolveMetricRoute` — the raw URL is **never** a label (it is attacker-controlled → unbounded time-series + path/token leakage into telemetry). Never add a label whose value comes from untrusted/unbounded input (raw URL, id, email, token).

### Tracing

OpenTelemetry request + DB tracing, **plugin-based and ESM-safe** — no `import-in-the-middle` loader hook, no `--import` preload, no Dockerfile change. `shared/infrastructure/otel.ts` owns the SDK:

- **One on/off switch:** `isTracingEnabled()` = `Boolean(OTEL_EXPORTER_OTLP_ENDPOINT)`. Unset (local, tests, any env without the secret) ⇒ the SDK never starts, `@fastify/otel` is never registered (dynamic import, so it stays out of the module graph), and the trace fields are simply absent from logs. Nothing to configure to keep tracing off.
- **`initTracing()`** (first line of `start()` in `server.ts`, **before** `createApp()`/the Prisma client, since `@prisma/instrumentation` taps the engine at init) starts a `NodeSDK` with an `OTLPTraceExporter` (OTLP/HTTP; reads `OTEL_EXPORTER_OTLP_ENDPOINT` + `OTEL_EXPORTER_OTLP_HEADERS` itself), a resource of `service.name` (`properfy-api`, override via `OTEL_SERVICE_NAME`) + `service.version` + `deployment.environment.name`, and `PrismaInstrumentation` for DB spans. It is idempotent and returns `false` on a no-op. **`shutdownTracing()`** flushes buffered spans on SIGTERM/SIGINT (wired as `createShutdownHandler`'s optional `onBeforeExit`).
- **Request spans** come from `@fastify/otel` (`FastifyOtelInstrumentation.plugin()`), registered **first** in `registerPlugins` (so the server span is the outermost wrapper and precedes route registration) and only when `isTracingEnabled()`.
- **Log↔trace correlation** is free via the pino `mixin` (`logger-mixin.ts`): `requestContextMixin` stamps `trace_id`/`span_id` from the ambient `trace.getActiveSpan()?.spanContext()` (guarded by `isSpanContextValid`, so a non-recording/all-zero context never leaks a meaningless id), alongside the existing `request_id`/`tenant_id`/`user_id`. No handler passes a span around.
- **No raw URL is ever exported** (same leak class as the Prometheus route label). `@fastify/otel` seeds `url.path` with the raw `request.url` — which carries the rental-tenant portal `:token` in the path and bearer tokens (e.g. the MobileMessage webhook `?token=`) in the query string. Two guards: the plugin `requestHook` overwrites `url.path` with the bounded route template via `resolveMetricRoute` (`__unmatched__` for a 404), and `otel.ts`'s exporter wrapper (`installSpanSanitizer`, applied to every span batch) replaces every URL-bearing attribute (`url.path`/`url.full`/`http.url`/`http.target`) with the `http.route` template or `__unmatched__` and drops `url.query`. Keep both; never add a span attribute whose value comes from an untrusted/unbounded URL.
- **No free-text diagnostics are exported either.** The same exporter wrapper runs `redactSpanDiagnostics` on every span: it drops recorded-exception `exception.message`/`exception.stacktrace` (keeping `exception.type` for triage) and clears `status.message`, because those are free text from arbitrary code paths and can embed a token or Prisma query params. It runs at the exporter boundary so it covers every instrumentation (Fastify, Prisma, any future one), not just one `recordExceptions` flag.
- **The endpoint and its auth header are Fly secrets** (`fly secrets set OTEL_EXPORTER_OTLP_ENDPOINT=… OTEL_EXPORTER_OTLP_HEADERS=…`), **never** in `fly.*.toml`. Recommended backend: Grafana Cloud Tempo (free tier), queryable from the same `fly-metrics.net` Grafana as the Prometheus metrics. Outbound HTTP-client spans are deferred.

### Alerts

- 5xx increase
- Latency above threshold
- Queue stopped/accumulated
- Continuous failure in external provider

These, plus two hygiene warnings (geocoding backlog, JWT previous-key expiry), ship as PromQL rules in **`docs/observability/`**, alongside the Grafana dashboard JSON and a setup/README. They are applied by hand in `fly-metrics.net` (import the dashboard, recreate the rules as Grafana-managed alerts) — not deployed from the repo. When you add a `properfy_*` metric, update the dashboard + the metric reference in that README. **Multi-machine rule:** the shared-state gauges (`properfy_pgboss_failed_jobs`, `properfy_geocoding_failed_properties`, `properfy_jwt_previous_key_days_remaining`) are aggregated with `max`/`min by (app)`, never `sum`.

---

## 12. Database & migrations

- ORM: Prisma
- Migrations: `prisma/migrations/`
- Strategy: expand/contract (never breaking changes directly)
- Migrations run in each Fly app's `release_command` (`prisma migrate deploy`): DEV (from `develop`) first, then STAGING, then PROD. CI proves a fresh replay plus idempotence (`prisma-migrate-check`).

**Rules:**

- Do not change existing applied migrations.
- For schema changes, create new migrations.
- Respect multi-tenant model (tenant_id, foreign keys, unique constraints).
- Seed: minimal for `dev` and `staging`; none in `prod`.
- **Production notification templates**: after the first deploy to a new prod environment, run the one-shot seed script to create platform-default templates (`tenant_id = NULL`):
  ```bash
  fly ssh console -a properfy-api -C "cd /app && node apps/backend/dist/seed-platform-notification-templates.js"
  ```
  The script is idempotent (upserts by `template_code + channel`) and lives at `src/scripts/seed-platform-notification-templates.ts`. Production access only on explicit request.
- Critical indexes: `tenant_id`, `status`, `scheduled_date`, `service_type_id`, `inspector_id`, `branch_id`

---

## 13. Testing strategy (TDD)

- **Red-green-refactor mandatory per PR.**
- Unit tests: domain logic and use cases (Vitest)
- Integration tests: repositories, auth, queue, integrations (Vitest + Prisma test DB)
- API E2E: critical flows (Supertest)
- Mock external providers (SMS, email, maps) in tests. Never make real external calls.
- Coverage target (not enforced by CI today): 70% global, 80%+ for `auth`, `appointments`, `finance`

**Critical E2E flows:**

1. Service creation
2. Grouping/offer/acceptance
3. Tenant confirmation
4. Execution/finalization
5. Financial entry and notification

---

## 14. Security

- Application is **stateless** (no in-memory sessions).
- Secrets via `process.env` (managed by provider, no `.env` in staging/prod).
- Secret rotation: every 6 months for critical keys.
- Signed URLs for upload/download.
- Rate limit: hybrid policy (edge + application rules per endpoint).
- SAST and dependency scanning are **not wired into CI today** (no such job in `.github/workflows`). PRs get an automated review from CodeRabbit (`.coderabbit.yaml`). Do not claim a scan ran.

---

## 15. Conventions for Claude Code

When you (Claude Code) implement or refactor backend code:

1. **Respect Clean Architecture layers** – business logic in domain/application, never in interfaces.
2. **One use case per file** – keep use cases focused and testable.
3. **Use Zod for all validation** – define schemas in the application layer.
4. **Maintain multi-tenant safety** – always scope by `tenantId`.
5. **Write tests first** – TDD is mandatory.
6. **Use domain events** for cross-module side effects.
7. **Keep handlers thin** – parse, validate, call use case, map response.
8. **Don't introduce new patterns** without justification – reuse the existing module structure.
9. **Idempotency on critical operations** – always check before implementing financial, notification or acceptance logic.
10. **Audit critical actions** – status changes, financial operations, permission changes.

For complete business rules, entity definitions and API contracts, see the root `CLAUDE.md`, `prisma/schema.prisma` and `packages/shared/openapi.json`.
