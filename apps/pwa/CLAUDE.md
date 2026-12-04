# PWA Inspector App – Guidance for Claude Code

You are working inside **`apps/pwa/`** of the Properfy monorepo.

The PWA is a **mobile-first Progressive Web App** for property inspectors in the field. It provides the tools for inspectors to manage their schedule, accept marketplace offers, execute inspections with geolocation evidence, and track their earnings.

---

## 1. Tech stack

- **Build tool:** Vite (with `vite-plugin-pwa` + Workbox)
- **Framework:** React
- **Language:** TypeScript
- **Styling:** Tailwind CSS with a shadcn-style design system (see `docs/design-system.md`)
- **Font:** Inter (self-hosted via `@fontsource-variable/inter`)
- **Icons:** `lucide-react`
- **Maps:** Mapbox (`mapbox-gl`) for the offers map and the day-plan route map, via the shared toolkit in `src/lib/map/`
- **Drag & drop:** `@dnd-kit/*` (core/sortable/modifiers/utilities) — only the route reorder list (F04-4)
- **Geolocation:** Browser Geolocation API
- **HTTP client:** OpenAPI-generated client (same contracts as web)
- **State:** React Query + local state
- **Forms:** React Hook Form + Zod, with schemas from `@properfy/shared`
- **Shared standards:** `@properfy/frontend-standards` (`cn()`, CVA, timing/z-index/touch constants)
- **Offline:** Service Worker with Workbox (cache-first for static, network-first for API)
- **Tests:** Vitest (unit/component). Playwright E2E (`tests/e2e`, 4 mobile/tablet projects) is a CI gate (`test-pwa-e2e`) — hermetic (every API call mocked), Chromium + WebKit. See §10.

Do **not** change the stack unless explicitly instructed.

---

## 2. Development commands

```bash
# Install dependencies (from repo root)
pnpm install

# Start dev server
pnpm --filter pwa dev

# Build for production (generates SW)
pnpm --filter pwa build

# Preview production build
pnpm --filter pwa preview

# Run tests
pnpm --filter pwa test

# Lint
pnpm --filter pwa lint

# Typecheck
pnpm --filter pwa typecheck

# Design-system guard (no retired tokens/classes/*Screen/template classNames)
pnpm --filter pwa check:ds

# E2E (Playwright, 4 mobile/tablet projects, hermetic). Requires both workspace
# dist/ built first (globalSetup guards this). Override the strict port per worktree
# with PWA_E2E_PORT if 5175 is taken.
pnpm --filter pwa test:e2e
```

---

## 3. Project structure

```text
apps/pwa/
├── src/
│   ├── app/                    # App shell wiring: router, providers, SW registration, useNoticeOpenedFromPush
│   ├── sw.ts                   # injectManifest service-worker entry (F02-3)
│   ├── sw/                     # SW pure helpers: runtime-caching.ts, push-handlers.ts (unit-tested, WebWorker lib)
│   ├── components/
│   │   ├── shell/              # PwaLayout (app frame + PushControlProvider + EnablePushModal + push resync/SW-message wiring), BottomNavBar (unread badge), TopBar (hosts PushStatusIndicator), TwoPaneLayout + WidePaneContext (wide master-detail)
│   │   ├── ui/                 # Design-system primitives (see docs/design-system.md)
│   │   └── feedback/           # OfflineBanner, EmptyState, LoadingState, ErrorState (snackbar: hooks/useSnackbar)
│   ├── features/
│   │   ├── auth/               # Login, forgot/reset password, access-denied/deactivated
│   │   ├── schedule/           # Daily schedule list + appointment detail (AppointmentDetailPage)
│   │   ├── offers/             # Marketplace offers list, offers map, accept flow
│   │   ├── execution/          # Start/finish inspection (geolocation capture)
│   │   ├── earnings/           # Earnings summary, inspector invoice history, request invoice
│   │   └── profile/            # Inspector profile, security (2FA), sessions, install app
│   ├── services/               # API clients (generated from OpenAPI)
│   ├── hooks/                  # Shared hooks (useAuth, useApiQuery, useIsOnline, useGoBack, useMediaQuery, useSnackbar, useScreenWakeLock, …)
│   ├── lib/                    # Helpers (format-date, status-colors, geo, idempotency, map-bounds, …)
│   ├── styles/                 # tokens.css (CSS custom properties)
│   └── main.tsx
├── public/                     # icons/, images/, _headers, _redirects (the web manifest is generated from vite.config.ts)
├── docs/
│   └── design-system.md        # Tokens, primitives, form pattern, anti-patterns
└── ...
```

The shared map toolkit lives in `src/lib/map/` (`useMapboxInstance`, `useMapCamera` — generic over
`points: {id,lat,lng}[]`, `markers` with `makeNumberedMarkerEl({label,variant,ariaLabel})`, `colors`,
`useGeoJsonLineLayer`, `MapStatusOverlay`, `bounds`); both the offers map (`features/offers/`) and the
day-plan route map (`features/day-plan/components/RouteMapView.tsx`) consume it (F04-4 promoted it out of
`features/offers/`). There is **no** `features/appointments/` feature: appointment detail lives in
`features/schedule/` (`AppointmentDetailPage.tsx`). The app frame is `PwaLayout` (there is no `MobileShell`).

---

## 4. Core features

### 4.1 Marketplace offers (`features/offers`, route `/marketplace`)

- `GET /v1/marketplace/offers` – List available service group offers (`GET /v1/marketplace/offers/:groupId` for one)
- Display grouped inspections by date/region; a Mapbox map (`OffersMapView`) plots the pins
- **Accept flow:** `POST /v1/marketplace/offers/:groupId/accept` with `Idempotency-Key`
- First valid acceptance wins (concurrent accept handled by backend)
- Show offer details: date, time window, region, service count, payout estimate

### 4.2 Daily schedule (`features/schedule`, route `/schedule`)

- `GET /v1/inspector/schedule?date=YYYY-MM-DD` – List day's appointments
- `GET /v1/inspector/schedule/month` – month overview for the calendar
- Display as a list sorted by time slot
- Show: property address, service type, time, tenant confirmation status
- **T-1 rule filtering (server-side `T1VisibilityService`):**
  - `Routine Inspection`: an **accepted** (`SCHEDULED`) job stays visible even while the rental tenant has yet to confirm — it is **no longer hidden** at T-1/T-0 (that was the HML "disappearing schedule" bug). The backend hides only an `UNAVAILABLE` routine job.
  - `Ingoing/Outgoing`: show when `SCHEDULED`
  - Exceptions (always visible): `key_required = true`, manual OP confirmation
- **Awaiting-confirmation legibility (`AppointmentCard`).** Every card shows the `RentalTenantConfirmationBadge`; an unconfirmed routine job the inspector accepted also gets the urgent amber "Unconfirmed" flag (`data-testid="t1-warning"`, `isScheduleRisk` in `lib/time-slot.ts`) on the inspection day **and the day before** (T-0/T-1) — exactly the jobs the daily sweep auto-rejects if still unconfirmed. Starting such a job is still blocked server-side; the inspector sees it with the badge rather than finding it gone.
- **Sync visibility (#31).** The `TopBar` queue chip (`data-testid="queue-badge"`, driven by `useQueuedActionCount`) reads **"Syncing…"** with a spinning icon while online (the queue auto-flushes on reconnect/foreground) and **"{n} pending"** while offline (actions just waiting) — derived purely from `queuedCount > 0` + `useIsOnline`, no service-worker/queue change. The **History** tab (`ScheduleHistoryList`, `lastUpdatedAt` = the query's `dataUpdatedAt`) shows a "Last updated {n}m ago" line, mirroring the Offers feed. Offers stay **NetworkOnly** — nothing new is cached.
- **Overdue jobs collapsed (`OverdueJobsAccordion`, #16).** The "incomplete from previous days" (overdue) jobs on the Upcoming tab render in a **collapsed-by-default** native `<details>` (`data-testid="overdue-accordion"`), amber header with the count, so they no longer push today's work down the screen. `SchedulePage` passes `stuckAppointments` (today-only `overdueAppointments`); the component renders nothing when the list is empty.
- **Tenant-confirmation colours & wording (#10).** The badge (`RentalTenantConfirmationBadge`, labels from `RENTAL_TENANT_CONFIRMATION_STATUS_MAP`) and the detail banner (`RentalTenantConfirmationBanner`) use the **same tone + icon** across the four **real** backend states (never collapsed to three): CONFIRMED → green `CheckCircle2`, PENDING → amber `Clock`, UNAVAILABLE → **amber** `XCircle`, NO_RESPONSE → **red** `HelpCircle`. Wording matches on three states ("Tenant confirmed", "Awaiting tenant", "No response"); only UNAVAILABLE differs — the compact badge reads "Unavailable", the more verbose banner "Tenant unavailable". The two negatives use **distinct** tones so neither is missed nor confused: NO_RESPONSE (silence past the deadline, an unresolved risk) is the strong red pill/destructive banner (was a weak gray before), while UNAVAILABLE (tenant answered they can't make it, needs a reschedule) is amber; UNAVAILABLE shares amber with PENDING but stays distinct through icon + label (no 6th colour token). These are the **inspector** surfaces only — the web/admin tenant chips are a separate code path and are untouched.
- **Card actions (F03-3, contract 00.A3).** `AppointmentCard` is an `<article>` (not a `<button>` — never nest a button) with a nav target (`data-testid="appointment-card-{id}"`) plus, for `SCHEDULED` jobs, `AppointmentCardActions`: a primary "Check in"/"Check out" button (phase from `useLocalExecutionState`, **not** a server field — the day payload has none; "Check in" disabled only **before** the inspection day (future dates) with "Available on inspection day", using `useEffectiveTimezone` — a **past-due** SCHEDULED job stays actionable so it can still be checked in/out, since the backend accepts a start/finish after the scheduled day, #13) and a "More actions" menu (the shared `MoreActionsMenu`, `aria-haspopup="menu"`) opening "Running late" (today + not in progress) and "Can't do this job". Check-in uses `captureRequiredLocation` (`features/execution/lib/geolocation.ts`) then `useExecutionActions().checkIn`; an `outOfRadius` FLAG success shows the **persistent** warning snackbar (`useSnackbar().showWarning` — amber, `toast.warning` with `duration: Infinity`, stays until the inspector closes it; O-16 option 1, since a 3 s neutral toast was missed), a BLOCK 422 keeps the card on "Check in". Check-out `queryClient.fetchQuery`'s the detail (for `inspectionAppLink`), falling back to `/execution/:id` when offline-uncached, then renders the Sync/Past-time modals from the card.
- **On-card alert badges (D-#2).** `AlertBadges` (`components/ui/AlertBadges.tsx`) renders presence-only badges from the shared `alerts` contract (`{ hasOpenIssue, keyRequired, hasKeyLocation, hasRestrictions }`): maintenance issue, key required, key location, access restrictions. Each is distinguishable by **icon + shape + colour + a visible text label** (WCAG 1.4.1 — never colour alone): the severity "Maintenance issue" is a filled red pill (`Wrench`); the informational three are bordered squares (`KeyRound`/`MapPin`/`CalendarClock`), icons `aria-hidden` with the label as accessible name. **Presence-only** — the restriction/key text is never rendered. Renders nothing when no flag is set. Mounted on the day-plan `StopCard` (`next` variant `Chips`, from `stop.alerts`) and the schedule `AppointmentCard` (from `appointment.alerts`, which the `mapInspectorScheduleMonthItem` adapter now carries; absent on a detail-mapped appointment ⇒ no badges). `keyRequired` lives inside `AlertBadges` now (it mirrors the top-level flag), so it is no longer a separate chip. The detail's top `CheckOnInspectionSection` carries the anchor `id="check-on-inspection"` (+ `scroll-mt-16`) — the block already surfaces issues/keys/restrictions on arrival (D-#9), so a card tap lands on them without scrolling. Consumes the extended schedule contract (full-stack D-#2).

### 4.3 Inspection execution (`features/execution`)

**Start inspection:**

- `POST /v1/inspector/appointments/:appointmentId/start`
- Capture: `latitude`, `longitude` (Geolocation API)
- Validate geolocation is within acceptable radius of property

**Finish inspection:**

- `POST /v1/inspector/appointments/:appointmentId/finish`
- Capture: `latitude`, `longitude` (Geolocation API)
- Finish is geolocation + timestamp only (scope 7.5). There is no inspector checklist or finish-notes capture.

**Execution flow:** `SCHEDULED → start (capture geo) → finish (capture geo) → DONE`

- **Check-in / check-out wording (#6).** The inspector sees only "Check in" and "Check out", consistent with the card's `AppointmentActionBar`. Detail CTA (`StartInspectionButton`): "Check in" when not started, "Resume check-out" while in progress (#6 — resuming reopens the running inspection to finish checking out; it is not itself the check-out action, so it is not labelled a bare "Check out"). The `/execution` wizard commits spell out the step to avoid a label appearing twice across its screens: `PreStartPanel` button "Confirm check-in", `InProgressPanel` button "Check out" (the single check-out action), `FinishingPanel` heading "Check out" + button "Confirm check-out". "Start/Submit/Finish Inspection" copy is gone. Button `data-testid`s (`start-inspection-button`, `start-button`, `proceed-to-finish-button`, `submit-button`) are unchanged.
- **Action feedback (#34).** `useExecutionActions` fires a short haptic (`lib/haptics.ts` `vibrateTap`, feature-detected — Android/Chromium only, no-op on iOS Safari) on a successful **check-in** and **check-out**, and shows the **check-out** toast there (the single owner, so both the card and `/execution` get it): online → `showSuccess("Checked out at HH:mm")` (24h, `useEffectiveTimezone`, from the capture time); offline/queued (`FinishResult.queued`) → `showInfo("You're offline. Check-out saved and will sync automatically.")` — **never** a server time offline. The **check-in** toast stays in `AppointmentActionBar` (it also owns the out-of-radius warning). Because the hook now uses `useSnackbar`/`useEffectiveTimezone`, a `renderHook` test of it must mock both.

- **`useExecutionActions(appointmentId)` (F03-3)** is the single owner of the IndexedDB `ExecutionState` (check-in, check-out request with SYNC/PAST_TIME steps, submit, retry). `ExecutionPage` and `AppointmentCard` both drive it so they never write that state independently. `useStartInspection`/`useFinishInspection` bodies carry `accuracy` + `clientOccurredAt` (online and queued; old `{latitude,longitude}` items still sync). **`useLocalExecutionState` resets to the default state when its `appointmentId` prop changes** (PR-02): the Today **Next inspection** card is reused in place as the route advances to the next stop, so without the reset the just-finished stop's `DONE` row would leak onto the next stop and hide its "Check in" button. Keep `getExecutionState(id)` committing `saved ?? default` keyed by `appointmentId`, never `if (saved) setState(saved)`.
- **Geofence (F03-3, contract 03.A2).** `GeoLocationCapture` takes `radiusMeters` from the detail `geofence` (default `PLATFORM_SETTINGS_REGISTRY.fieldEvents.defaults.geofenceRadiusMeters` = 300); it only **warns** ("You are {d} m from the property (limit {r} m)…") and never disables Start/Check-in. BLOCK is server-enforced: the app shows the 422 message, no client pre-check.
- **Permanent queued-START cleanup (F03-3, D21/L-F03-02).** `useOfflineQueue` classifies a START sync failure with `isPermanentQueueError` (4xx except 401/408/429; a `422 GEOFENCE_OUT_OF_RADIUS` is permanent on the first response, no retry): it marks the item FAILED, removes the chained FINISH, `clearExecutionState` + `emitExecutionStateChange` (so a mounted card reverts to "Check in"), `refreshQueueSnapshot`, invalidates `['inspector','schedule']` and `showError`s. A cross-instance notifier (`features/execution/lib/execution-state-events.ts`) lets `useLocalExecutionState` re-read after such external clears. 5xx/network stay PENDING+retry; 401 clears nothing.
- **Screen Wake Lock (C5 #35).** `useScreenWakeLock(active)` (`hooks/useScreenWakeLock.ts`, front-only) holds a `navigator.wakeLock.request('screen')` while `active` is true so the screen does not sleep mid-job. `ExecutionPage` passes `isInProgress` (`IN_PROGRESS || FINISHING || SUBMITTING`), i.e. the lock is held **between check-in and check-out**. It releases on check-out, on `visibilitychange`→hidden and on unmount, and re-acquires on →visible while still active (the platform auto-releases when the tab is backgrounded). Feature-detected: a graceful no-op where `navigator.wakeLock` is absent (iOS < 16.4, etc.), never throwing. The hook takes a plain boolean so the caller owns the domain predicate. (The push-coverage half of #35 — new `/marketplace` notices + allowlist — is backend+shared and out of this front-only task.)
- **Per-card sync chip (C5 #32(2)).** `SyncStatusChip` (`features/execution/components/SyncStatusChip.tsx`) shows a small per-card chip reflecting EXISTING state only — no new offline machinery, no SW/queue-engine change: **"Pending sync"** (amber, clock) when the appointment has a queued action that has **not** `FAILED` in the shared offline-queue snapshot (`getQueueSnapshot`, same source as the aggregate badge) — a freshly enqueued action has **no** `status` (the enqueue paths never set it; it only becomes `PENDING` on a transient retry), so an absent status counts as pending (otherwise the offline check-in/out flow is chip-less), while terminal `FAILED` actions are excluded and stay on the banner; **"Synced"** (green, check) when the local execution state is `DONE` and not `pendingSync`; hidden otherwise, pending taking precedence over synced. The synced state is read from `useLocalExecutionState` (not the queue) **by necessity** — a synced action is removed from the queue, so the queue cannot express "done"; the chip therefore reads queue-`PENDING` **plus** local exec state, slightly broader than a strict queue-snapshot-only reading, but adds no machinery. Failures are **not** shown per card — they stay on the aggregate `FailedSyncBanner`. Mounted on `AppointmentCard` (schedule/history) and the `StopCard` `next` (Today hero) card. To keep this resilient everywhere, `useLocalExecutionState`'s `getExecutionState` reads now `.catch` to the default state (jsdom/private-mode/blocked storage) instead of leaving an unhandled rejection.
- **Completion continuation (B3).** The `DonePanel` surfaces the **next stop** of today's route so the inspector flows straight into the next job: `ExecutionPage` reads `useDayPlan(useCivilToday())` (**enabled only in the DONE phase**; no write, no new cache) and derives it with the pure selectors `nextStopAfter(plan, appointmentId)` / `isLastActiveStop(plan, appointmentId)` (`features/day-plan/lib/day-plan-view.ts`), memoized. `DonePanel` takes `nextStop?` + `allDone?`: with a next stop it renders a `StopCard variant="next"` (open-detail `<Link>` + `NavigateButton`) and demotes "Back to Schedule" to `secondary`; with no next stop and `allDone` (the completed job was the last active stop) it shows a subtle "All done for today" note; otherwise it keeps the plain "Back to Schedule". `nextStopAfter` resolves by position (excludes the just-completed stop), so a not-yet-synced offline finish still points at the right next job; an appointment absent from the plan (or no published plan) falls back to today's behavior. No backend/schema/`api-types` change.
- **External report "awaiting sync" at check-out (#8 Onda D, `features/report-sync/`).** For jobs with an `inspectionAppLink` the check-out sync question (`SyncConfirmModal`) **no longer blocks on "No"**: "Yes, it's synced" finishes normally; **"No — complete & remind me" finishes the job (→ DONE) AND declares `reportSyncPending`**. `useExecutionActions` (the single owner, so the card bar and the wizard share it) exposes `declineSync` wired to the modal's `onCancel`; order is **finish first, then declare** (the declare route requires a DONE-on-server job). A **queued/offline** finish (`FinishResult.queued`) **skips** the declare — the inspector sets the flag from the detail later; a declare **failure never undoes** the completed job (a graceful info toast points them to the detail). The declare write is **online-only** (`useDeclareReportSyncPending`, never the offline queue). A past-time job still chains into the past-time confirmation first, carrying the declare intent. Consumes the TASK PR-1 contract (`POST /v1/inspector/appointments/:id/report-sync-pending`); no backend/schema/`api-types` change in this slice.

### 4.4 Appointment detail (`features/schedule`, route `/schedule/:appointmentId`)

- `GET /v1/inspector/appointments/:appointmentId`
- Show: property info, contact details, restrictions, meeting location, key info
- **Contact tenant directly (`ContactsSection`).** Each contact's number is a `tel:` link (tap to call); a per-contact **Message** button (`data-testid="contact-sms-button-{i}"`, shown only when the contact has a phone) opens `SmsTemplateSheet` — a bottom sheet of 5 pre-written, situational templates (On my way / Running late / Waiting outside / Couldn't reach you / Can't get access). Tapping a template opens the native messaging app via a platform-aware `sms:` deep link (`features/schedule/lib/sms-url.ts`, reusing day-plan `isApplePlatform`: iOS `…&body=`, others `…?body=`). Bodies are signed with the inspector's first name (`useAuth().user.name`, same derivation as the Today greeting; falls back to "your property inspector") and kept GSM-7 safe (no em dash/curly quotes). Templates live in `features/schedule/lib/sms-templates.ts`. Client-only: no new API, no backend/schema/`api-types` change. It complements the opt-in F06 ETA automation (off by default, plan-gated, prev-stop-checkout driven), which never covers the first stop / no-plan / automation-off cases.
- **App credentials masked (C3 #14).** `AppsSection` renders each app's `username` / `password` / `instructionsPassword` **masked** (`CREDENTIAL_MASK`, fixed dots — not value-length) by default; an eye toggle (`data-testid="apps-section-{field}-reveal"`, `aria-pressed`) reveals the value for `REVEAL_DURATION_MS` (10 s) then auto-hides (timer cleared on unmount). Copy stays (`apps-section-{field}-copy`), and a successful copy schedules a **best-effort clipboard clear** after `CLIPBOARD_CLEAR_DELAY_MS` (20 s) via one shared module-level timer (any new copy resets it, so only the last-copied value is cleared; feature-detected, silently skipped when `navigator.clipboard` is unavailable). **⚠️ This is VISUAL protection ONLY — not access control.** The plaintext credentials are still returned by `GET /v1/inspector/appointments/:id` and persist in `api-appointment-cache` (§5); the mask only hides them in the UI and gives no real protection. Genuine protection would need backend payload scoping (designated inspector near the day, agency tz) — Pedro **explicitly refused** that for this item, so do not add it and do not mistake this mask for scoping. Front-only: no backend/schema/`api-types` change.
- **Field-event actions (F03-3; moved into the ⋮ menu by C2 #7).** For `SCHEDULED` jobs "Running late" / "Can't do this job" live in the ⋮ overflow menu of the bottom action bar (see "Bottom action bar" below), no longer as loose buttons under the CTA; `InProgressPanel` adds a "Can't complete this job" link (rejection after check-in) that clears the local draft and releases the navigation blocker before redirecting to `/schedule`. When the detail carries `lastFieldIssue` (the inspector's own last `CANT_DO` on a re-offered job, L-F03-09) an info alert shows "You reported '{label}' on {dd/MM/yyyy}. This job was offered again." The detail type (`features/schedule/types`) + `mapInspectorAppointmentDetail` adapter surface `geofence`, `lastFieldIssue`, `propertyId` (F10-3) and (defensive, F04) `publishedServiceStartAt`.
- **Bottom action bar (C2 #7).** The primary CTA (`StartInspectionButton`) and the ⋮ overflow menu sit in one bar (`data-testid="detail-action-bar"`), rendered whenever the CTA shows (`SCHEDULED` or a resumable local execution). On **phone** it is `fixed inset-x-0 bottom-nav-clear z-40` — pinned just above the `fixed` `BottomNavBar`, the existing `nav-clear` spacing token carrying `env(safe-area-inset-bottom)` (no new token) — and the page root reserves `pb-28 md:pb-0` so content is never covered. On **tablet** it reverts to `md:sticky md:bottom-0 md:-mx-page-x` within the detail pane (which owns its own scroll under `TwoPaneLayout fillHeight`); the inner row is centered at `max-w-screen-sm` on phone and `md:max-w-none` in the pane. The ⋮ menu (`detail-more-actions`, shown only while `SCHEDULED`) holds "Running late" (`detail-running-late`) and "Can't do this job" (`detail-cant-do`), opening the same `LateNoticeSheet`/`CantDoSheet` the page already owns. It **reuses `MoreActionsMenu`** (`features/execution/components/`), extracted from the card's `AppointmentActionBar` so both the card bar and this detail bar share one kebab/dropdown (open state, Escape, outside-pointer-down, upward `bottom-full`, `role="menu"` a11y); `ExecutionActionTarget` is unchanged. Front-only — no backend/schema/`api-types` change.
- **Running-late tenant SMS (C6 #12, MANUAL channel).** After the inspector files a late notice, `LateNoticeSheet` offers a **pre-filled** SMS to the tenant: it stays open on a second step (`late-notice-reported` + `late-notice-sms`/`late-notice-done`) showing the computed ETA and a "Text the tenant" native `sms:` compose link (reuses `features/schedule/lib/sms-url.ts`). The body is window-aware (`buildRunningLateSms` in `features/schedule/lib/sms-templates.ts`): a reassuring "still by {end}" variant when the new ETA is still inside the booked window, else an apologetic "now around {eta}" variant — chosen by `isEtaWithinWindow` (`features/field-events/lib/late-eta-window.ts`, compares the ETA wall-clock in the effective tz against the new `timeSlotEnd` prop). The SMS is a compose link the inspector **chooses** to send — it is **NOT** an automated send and must **NOT** be confused with the F06 `TENANT_ETA_DELAY` automation (off by default, plan-gated); there is no double-notify. The step shows **only** when a tenant phone is supplied: the detail page passes the rental-tenant phone (from `jobDetails.tenantContacts`, else the flat legacy field) + `inspectorFirstName` (from `useAuth`); `AppointmentActionBar` passes `callContact?.phone` (first name omitted → generic signature). On the detail it is reached via the ⋮ overflow menu "Running late" item (C2 #7). With no phone, the sheet closes with the operations-notified toast exactly as before. Front-only: no backend/shared/`api-types` change.
- **"Check on this inspection" top block (D-#9).** `CheckOnInspectionSection` (`features/schedule/components/`) sits near the top of the appointment detail (directly under the header card) and surfaces, under one heading: the property's **maintenance issues** (reusing the F10 `usePropertyIssues` + `IssueCard` read contract via the `@/features/property-files` barrel), the **keys / on-site details** (`KeyDetailsSection`) and the **scheduling restrictions** (`RestrictionsSection`). It is **reorder / surface only** — there is no "verified" concept and no check-out gating (the heavy per-issue verification lock was rejected); it reads and shows, it never blocks finishing a job. Keys and restrictions now live here and are **no longer rendered mid-page** (no double-render of keys/restrictions). Maintenance issues are **online-only** (the same no-SW-cache query): offline shows a "connect to load" line; while loading a spinner; on error a retry; and online with **no** issues, keys or restrictions the whole block renders **nothing** (no orphan heading). Issues still **also** appear in the bottom **Files ▸ Issues** section (the management surface that owns "Report issue") — both share the `['inspector','property-issues',id]` query key and the `issue-card-{id}` testid, so page-wide issue-card assertions (e.g. in `property-files.spec`) are scoped to a section. Front-only: no backend/schema/`api-types` change.
- **Inspector document upload (D-#27).** `/profile/documents` mounts `<InspectorDocumentsSection>` (`features/inspector-documents/`) above the read-only `InspectorDetailsCard`: a card per document type (Insurance, Police check — the only two, D1) showing the latest submission status (`In review` / `Approved` / `Rejected` + reason — human labels, never raw enums) and a **Submit / Re-submit** sheet. The sheet collects a declared expiry (`DateField`, civil DATE, D5) + a PDF/image file and runs presign → PUT → confirm (`useSubmitInspectorDocument`, §8), minting an `Idempotency-Key` on confirm; a submit while `IN_REVIEW` replaces the pending submission (D7). Reads the inspector's own submissions via `useMyInspectorDocuments` (`GET /v1/inspectors/me/documents`, **un-enveloped** `{ submissions }`). **Online-only:** when offline the submit action is hidden and when the list read fails the section renders nothing, so the read-only card is the whole fallback (FR-010). 503/`STORAGE_NOT_CONFIGURED` → shared `FILE_STORAGE_UNAVAILABLE_MESSAGE`. Consumes the merged backend contract only — **no backend/schema/`api-types` change**. The AM/OP review surface is the web side (D-#27 PR 2), not here. E2E: `tests/e2e/inspector-documents.spec.ts` (+ a `GET /v1/inspectors/me/documents` baseline stub).
- **Property files & issues (F10-3).** The detail mounts `<PropertyFilesSection>` (`features/property-files/`) after Job Details: a read-only **Files** section with `Segmented` subtabs (Issues first → Documents → Reports → Other) + per-type counts (C.9), issue cards (reason / origin badge / date — the author is masked server-side for the inspector, no seen-status), and per-file open/download via a 5-min signed URL (`useFileDownload`; image/PDF open in a new tab, HEIC downloads, D13). **Online-only:** `usePropertyFiles`/`usePropertyIssues` are plain React Query reads with **no service-worker cache** and no `INSPECTOR_API_CACHES` entry — offline shows "connect to load", never stale files. **Report issue** (`ReportIssueSheet`) and the F03-3 **Can't-do** sheet both create a `PropertyIssue` via presign→PUT→confirm→create (§8); both are status-independent for Report-issue (FR-022) and the Can't-do photo path only runs where `propertyId` is available (the detail — `CantDoSheet.propertyId` is optional, absent on the schedule-card/execution quick-action). `useReportCantDo` now **returns** the `CantDoResponse` (`eventId`) so the sheet can link the issue via `cantDoEventId` after the decline (D18 — a failed issue-create never reverts the decline). This slice consumes the F10-1 contract only — **no backend/schema/`api-types` change** (D19).
- **External report "awaiting sync" banner (#8 Onda D, `features/report-sync/`).** When the detail payload carries `reportSyncPending` (a job finished with its Inspection-App report not yet synced), `AppointmentDetailPage` renders `ReportSyncPendingBanner` (warning tone, near the top under the header) showing the declared-at time and a **"Mark as synced"** action calling `DELETE /v1/inspector/appointments/:id/report-sync-pending` (`useClearReportSyncPending`). **Online-only:** the action is disabled with a hint when offline. On success the hook invalidates `['inspector','appointment',id]` + `['inspector','schedule']` + the awaiting-sync list, so the detail refetches and the banner disappears. `InspectorAppointment`/`InspectorAppointmentDetailResponse` + `mapInspectorAppointmentDetail` carry `reportSyncPending` ({ declaredAt } | null). Consumes the TASK PR-1 contract; no backend/schema/`api-types` change.

### 4.5 Earnings (`features/earnings`, route `/earnings`)

- **"This week" (#26).** `EarningsPage` segment control is **This week | History**. The "This week" tab shows the real weekly figures from the summary endpoint — `week-approved-card` (`summary.weekApproved`) + `week-pending-card` (`summary.weekPending`), Monday–Sunday Sydney — plus the monthly chart + recent-payments/invoice side column; the **all-time** totals (`totalApproved`/`nextPayment`) moved to an `all-time-card` at the top of the **History** tab. TopBar `showBack backTo="/profile"` (added in Onda A, not duplicated). Consumes the #26 `weekApproved`/`weekPending` summary contract — no local type.
- Financial summary (current period)
- Inspector invoice history (`InvoiceListPage`, `InvoiceDetailPage`) and request flow (`RequestInvoicePage`)
- Per-appointment payout details
- **Goal bonuses (F08-6 / Q12).** `useInspectorEarnings` (the history query, also feeding the "Recent payments" tile) sends **no `type`** param, so it returns the inspector's payouts **and** bonuses; an `INSPECTOR_BONUS` row renders "Bonus" + the entry `description`, a reversal renders "Bonus reversal" with a negative amount (`-$30.00`). `InvoiceDetailPage` renders a `kind:'BONUS'` snapshot line with no address and the description (list key `entryId ?? appointmentCode`); `RequestInvoicePage` reads "{n} approved items". No backend/schema/`api-types` change (consumes the F08-6 contract).
- **Challenges (F08-4).** `features/challenges/` — `/profile/challenges` (a `/profile` child in `router.tsx`) with **Active / My results / Ranking** tabs (`Segmented` `role="tablist"`, `?tab=results|ranking` via `replace`, TopBar back to `/profile`) over `useInspectorProgram` (`GET /v1/inspector/program`, `staleTime 60_000`, returned directly — no `{ data }` envelope). The **ranking is anonymous (03.A3)**: the client renders only position/score/level and the highlighted "You" row, **never a name/id** (the backend already strips them); the cohort-too-small (< 5) and not-ranked states are handled, and an offline-with-cache banner shows when `navigator.onLine` is false. Reward chips use DL14 copy (`Approved – on your next invoice`); a voided reward shows the inspector note or a neutral fallback, never the internal reason. The reliability-index hint (`StandingCards`) and the not-ranked copy (`RankingTab`) render the configured minimum from `standing.index.minimumVolume` via `jobsLabel()` in `lib/challenge-copy.ts` ("1 job" / "{n} jobs"), never a hardcoded number (PR-04); `ChallengesPage` passes `standing.index.minimumVolume` into `RankingTab`. A trophy `ProfileTile` sits **immediately after Earnings** on the More hub (`ProfilePage`), its value reading `summary.openCashTotal` ("Up to $110 in bonuses" / "Goals and ranking" — shortened in #36 so the tile value does not truncate). Tour step 8 (`tour-steps.ts`) mentions challenges. Civil dates render from the server's Sydney values via `formatShortDayLabel` (never the device timezone, `lib/challenge-copy.ts`).

### 4.6 Profile (`features/profile`, route `/profile`)

- Tile grid with sub-routes: `/profile/account`, `/profile/availability`, `/profile/documents`, `/profile/settings` (security, 2FA, sessions, install app). `/profile/edit` redirects to `/profile/account`.
  - `/profile/documents` renders the self-service **`InspectorDocumentsSection`** (D-#27, submit/re-submit per type, online-only) above the read-only **`InspectorDetailsCard`**, which stays as the verified-status + offline/unavailable fallback (FR-010). The "Documents" hub tile and route are unchanged.
- **Base address (F01-3, contract 00.4).** `/profile/account` has an inline "Base address" card (`id="base-address"`) that edits the inspector's base via `PATCH /v1/inspectors/me {address}` (geocoded server-side in permanent mode). It validates with the shared `inspectorBaseAddressSchema` + `AU_STATES` and sends `city = suburb`, `country = 'AU'`, no client coordinates; a saved address that does not parse is legacy-incompatible (fields stay empty with a re-entry prompt, never normalised). `BaseAddressBanner` (`components/feedback/` — shared so the schedule home can mount it without a cross-feature import) is a fixed, non-dismissable prompt shown on `/schedule` and `/profile` while `useInspectorMe().data.baseLat == null` (variant 1 "Add your base address" / variant 2 "We couldn't locate…"); it disappears once a save with coordinates invalidates `['inspector']`. `/v1/inspectors/me` has no response schema, so `useInspectorMe`/`useUpdateInspectorSelf` type the base fields manually; never read the base from `/v1/me` (its schema strips it). **On-save validation (V-3):** `useUpdateInspectorSelf` surfaces a `422 ADDRESS_NOT_VERIFIED` via `UpdateInspectorSelfError.addressNotVerifiedReason`, and the card shows a per-reason error block (`role="alert"`, shared `ADDRESS_NOT_VERIFIED_MESSAGES`) instead of saving; editing any field clears it (`form.watch`). The old `geocode-failed` "Saved, but we couldn't locate this address" copy is **gone for an invalid address** — the server now rejects those — so `baseGeocodeFailed` means only "the provider couldn't check it right now" (V4) and shows "Saved. We couldn't check this address right now." Saving needs the server + Mapbox, so the card **refuses to save offline** (`useIsOnline`): `handleSave` no-ops, the Save button is disabled, and it shows `ADDRESS_CHECK_OFFLINE_MESSAGE` ("You're offline. Connect to save this address."). Fields stay free (D11, no autocomplete). The backend only **rejects (422) a changed** base (V10); an unchanged base is never 422'd (an unchanged coord-less legacy base is re-geocoded only as a non-blocking **recovery** attempt — success fills the coordinate, failure saves without one + `baseGeocodeFailed`), so the card never blocks editing a legacy inspector. No backend/`api-types` change; E2E in `tests/e2e/profile-base-address.spec.ts` (Chromium + WebKit).
- **Announcements inbox (`features/announcements`, route `/profile/announcements`, F02-3).** Own, non-archived notices (`useMyNotices`, "Load more" paginates); opening a notice marks it read (`useMarkNoticeRead`); `useUnreadNoticeCount` drives the More-tab badge. A **"Mark all read"** action (B2) sits above the list, shown only while at least one notice is unread: `useMarkAllNoticesRead` POSTs `/v1/inspectors/me/notices/read-all` (bulk, scoped server-side to the caller) and invalidates the `['inspector-notices']` tree so the list and badge both clear. It is **online-only** (plain React Query mutation, not the offline queue); consumes the F02-3/B2 contract only — no schema change beyond the regenerated `api-types` for the new route.
- **App settings (`/profile/settings`).** Content order is a reserved `[data-testid="push-preference-slot"]` holding `PushPreferenceCard` (D8) → `InstallAppCard` → a "Show app tour" `MenuRow` (F04-3b, `navigate('/today', { state: { replayTour: true } })`) → a version footer `Properfy Inspector v{__APP_VERSION__}`. The card reads the shared `usePushControl` context (see "Push control" below) so its toggle stays in sync with the top-bar indicator and the enable modal. The `ProfilePage` menu has an "App settings" `MenuRow` → `/profile/settings` above "Log out" (F04-3, since the More tab is the design-v3 home for it).
- **Push control (default-on, `features/push`).** Push is **wanted by default (R1)**. A single `PushControlProvider` (`features/push/context/`, mounted in `PwaLayout`) wraps `useBrowserPushDeps()` + `usePushSubscription()` so every surface (the settings card, the top-bar indicator, the enable modal, the tour step) reads **one** subscription state via `usePushControl`. That single `usePushSubscription` instance **owns the from-scratch auto-subscribe**: when it probes no local subscription and the OS permission is already granted and the device has not opted out, it subscribes (no gesture needed) and resolves to `'on'` **on the same load**, so the indicator/toggle reflect it immediately rather than after a reload. `usePushSubscriptionSync` (still mounted in `PwaLayout`) therefore **never** subscribes from scratch — it only re-POSTs an **existing** subscription on load and handles a VAPID rotation. Where permission is not granted or the device opted out, the inspector is prompted (tour / indicator) instead. `optedOut` on the context is **derived live** from the store each render (not cached), so it never drifts from `localStorage`. The only persisted silencer is a per-device **opt-out** in `localStorage` key `properfy.pwa.pushOptOut` (`features/push/lib/push-preference.ts` — `getPushOptOut`/`setPushOptOut`, try/catch-safe, absent = wants push): `enable()` clears it, `disable()` and the modal's "Not now" set it (R2), and `clearTokens` clears it on logout. **`PushStatusIndicator`** (a `BellOff` icon button in `TopBar`'s top-right slot) is visible only when push is off/blocked/iOS-needs-install (including after opt-out — the persistent affordance) and opens **`EnablePushModal`** (centered `Dialog`, mounted app-wide in `PwaLayout`): a colored "Turn on" → `requestEnable` (clears opt-out + requests permission on the gesture), "Not now" → persisted opt-out, and a device-settings / add-to-Home-Screen guidance variant for `blocked`/`ios-needs-install` with no "Turn on" that would silently fail. Per-state copy is shared via `features/push/lib/push-copy.ts` (`PUSH_STATE_DESCRIPTIONS`). The indicator reads the context **tolerantly** (hidden when no provider), so page tests that render a `TopBar` without the provider are unaffected.
- **App version.** `__APP_VERSION__` is a Vite `define` (`vite.config.ts`, applies to Vitest too) = `buildAppVersion(pkg.version, process.env.APP_BUILD_SHA)` from `apps/pwa/src/lib/app-version.ts` → ``${version}+${sha7}`` (`+dev` locally). CI sets `APP_BUILD_SHA` on the three PWA build steps (`frontend-deploy.yml`); it is read in Node, never `VITE_`-prefixed. **Both** the App settings footer (`ProfileSettingsPage`) and the More hub footer (`ProfilePage`) render the same `Properfy Inspector v{__APP_VERSION__}` string — never a hardcoded version — so the two surfaces always agree on the running build.
- **App-state heartbeat (F01-3, contract 00.10).** `useAppStateHeartbeat()` (`src/app/`) is called from `PwaLayout`; it POSTs `/v1/inspectors/me/app-state {displayMode, pushPermission, appVersion}` on mount and on `visibilitychange`→visible, throttled to once per 6 h per device via the `localStorage` key `properfy.pwa.appStateHeartbeat` (written only on 204/429). It takes injected `storage`/`send`/`now` for tests; errors are silent. `getIsStandalone()` is exported from `useInstallPrompt.tsx` for it. Logout clears the throttle key in `lib/auth-storage.ts` (`clearTokens`).

### 4.7 Today & Route (`features/today` + `features/day-plan`, routes `/today`, `/today/route[/:date]`)

- The app **home** (F04-3). `/today` (`TodayLayout` → `TwoPaneLayout fillHeight`, master `TodayPage`, detail `<Outlet/>`) shows the greeting, progress (`{done} of {total} done · finish ~hh:mm`), the **Next inspection** card, **Coming up** list and a **tomorrow** card. (The unread-announcements card was removed from Today in #5 — announcements already surface via push/F02 and the More badge; `useUnreadNoticeCount` still feeds `BottomNavBar`/`ProfilePage`.) The `TomorrowRouteCard` `NOT_PUBLISHED` "ready at 7:30 pm" teaser is gated to **≥ ~17:00 inspector-tz** (`useEffectiveTimezone`, not the device) so it doesn't compete with today earlier on; a published tomorrow plan still shows whenever it has stops. `/today/route[/:date]` (`RoutePage`, detail pane on tablet) is the list view: summary, `OriginRow` (per-day base), ordered stops with `RouteLegRow` legs, and a PDF/XLSX `RouteSheetMenu`. Consumes the F04-2 contract read-only (`GET/PUT/DELETE /v1/inspector/day-plans/:date[/origin]`, `…/sheet`); `:date` comes from `useCivilToday()` (inspector tz, never device). The map tab and reorder controls are added by **F04-4** (see §4.7 "Map & reorder").
- **Overdue jobs line (#1).** `OverdueJobsLine` (`features/today/components/`) surfaces a **compact single line/banner** (amber, `data-testid="today-overdue-line"`, link to `/schedule`) when the server reports overdue ("past date, not DONE") jobs. It reads the count from `useScheduleMonth().overdueAppointments.length` (same source as `SchedulePage`), renders nothing when the count is 0, and is purely additive — the day plan (`/today`) already excludes these jobs by construction. Front-only, no backend/`api-types` change. Mounted in `TodayPage` after `RouteWarnings`.
- **Report sync awaiting line (#8 Onda D).** `ReportSyncPendingLine` (`features/report-sync/`) mirrors `OverdueJobsLine`: a compact amber line (`data-testid="today-report-sync-line"`) shown only when `useScheduleMonth().reportSyncPendingCount ≥ 1`, reading the new `reportSyncPendingCount` field `useScheduleMonth` now surfaces from the month payload. It links to **`/report-sync`** (`ReportSyncPendingPage`, a top-level route in `PwaLayout`, TopBar back to `/today`) — a minimal online-only list of the inspector's own awaiting-sync jobs (`useInspectorReportSyncPending` → `GET /v1/inspector/report-sync-pending`, **not** a boot call so no baseline stub), each item linking to its appointment detail where "Mark as synced" lives. Mounted in `TodayPage` right after `OverdueJobsLine`. Consumes the TASK PR-1 contract; no backend/`api-types` change.
- **Data layer:** `useDayPlan` (states `OK/STALE/NOT_PUBLISHED/NOT_FOUND/ERROR` + `isOffline`; one STALE refetch per version), `useDayPlanOrigin` (PUT/DELETE → `setQueryData`), `useRouteSheetDownload` (blob), `dayPlanKeys` (`['inspector','day-plan', date]`); pure libs `day-plan-view`, `format-route`, `navigation-url`. Check-in/out, cant-do, offline-queue sync and the SW `inspector-notice:received` message all invalidate `['inspector','day-plan']`. **OriginSheet address validation (V-4):** a `422 DAY_PLAN_ORIGIN_NOT_FOUND` now carries the geocoding rule-A `reason` in `details[0]`; `toOriginError` maps it to the shared `ADDRESS_NOT_VERIFIED_MESSAGES` (headline + support), so the sheet shows the same per-reason copy as the web address screens (other errors still show the server message; the form stays open; online-only unchanged). **O-12:** the rejection message clears as soon as the user edits ANY field (a `form.watch` subscription resets `serverError`), so a stale error never lingers while they fix the address.
- **Reuse:** `AppointmentActionBar` is extracted from the schedule card (`features/execution/components/`, `ExecutionActionTarget` + `stopToActionTarget`) and drives both; `BaseAddressFields` is extracted from `ProfileAccountPage` (`features/profile/components/`, shared schema/`toInspectorBaseAddress`) and feeds both the profile card and the `OriginSheet`. `NavigateButton`/`buildNavigationUrl` (Apple on iOS/iPadOS, Google elsewhere) is reused by `PropertyAddressSection`.
- **Lean card — Call in the menu (#3).** The `next` `StopCard` no longer renders a standalone "Call tenant" row; `AppointmentActionBar` takes an optional `callContact` prop and, when it has a phone, shows a "Call {name} ({role})" `tel:` **menuitem** at the top of the More-actions menu. `NextInspectionCard` passes `stop.primaryContact`; the schedule card passes none, so its menu is unchanged. The role-aware label is the shared `formatCallLabel` exported from `features/day-plan/components/CallContactLink` (which now holds only that helper and the `CallContact` type — the call action lives solely in the action-bar menu). `callContact` is deliberately **not** part of `ExecutionActionTarget` (which stays execution-only).
- **Contact privacy:** the plan carries tenant `primaryContact` name/phone, so `api-day-plan-cache` is in `INSPECTOR_API_CACHES` (logout-cleared) and caches 200s only.
- **Tenant note on the stop card.** `StopCard` renders `stop.rentalTenantNote` (the rental tenant's portal observation, e.g. "call 30 minutes before") when present — a "Tenant note:" line in the `next` hero card and a truncated line in the `row` variant; absent when null. Consumes the shared `dayPlanStopSchema.rentalTenantNote` contract (also surfaced on the backend route sheet's Notes column); no backend/`api-types` change in the PWA layer. The `row` variant lets the property address wrap to **two lines** (`line-clamp-2`, #4/#20) rather than truncating, keeping the suburb · window line below it.
- **Map & reorder (F04-4).** `/today/route` adds a `Segmented` List/Map tab (state in `?view=map`, replace; Map is `React.lazy`). `RouteMapView` (lazy) draws numbered pins in the current order, an origin marker (omitted for `NONE`/`LAST_STOP`, L-F04-07) and the real Directions line (solid + dashed-approximate, from `plan.geometry`), via `src/lib/map/`; a dirty reorder draft renumbers pins and hides the line ("Save to update the route line"). Reorder (`ReorderableStopList` with `@dnd-kit` drag + up/down arrows) evaluates the order **on the server** (F04 Plan B PR-B, Mapbox ToS): it no longer reads `plan.routingInput` or runs the optimizer on the client. `useReorderPreview` previews the draft order via `POST /v1/inspector/day-plans/:date/order/preview` (`usePreviewDayPlanOrder`, debounced 400 ms, `keepPreviousData`, cached per `plan.version`/order) and the aligned suggested order (cached, skipped when the draft equals it) to derive "+N min vs. suggested"; the server returns `etaSource 'MATRIX'` so ETAs render with "~". `reorder-preview.ts` holds the pure mappers (`buildReorderPreviewView`, `classifyPreviewReason`, `formatDelta`/`formatDrivingTotal`/`formatLocalEta`, `toViolationMessages`, `previewUnavailableMessage`); `reorder-draft.ts` keeps only the order/set helpers (`getReorderableSets`, `moveItem`/`moveUp`/`moveDown`, `alignOrder`, `canReorder` = ≥ 2 not-started stops, **no `routingInput` dependency**). Window warnings never block Save (DB3). A 200 `approximate` preview (the server degraded to the straight-line stub on a Mapbox rate-limit/provider error) still shows the numbers but flags them "Approximate route: travel times are estimates", like the GET banner — never as authoritative MATRIX times. When the preview can't run — offline, 429, or provider error — the list stays usable, no numbers are shown as final, and Save follows its normal rules. (Since F04 Plan B PR-C the preview also serves a started day — not-started tail from the last stop, matching `PUT /order` — so it no longer returns 422 `DAY_PLAN_ALREADY_STARTED`; the PWA keeps a defensive handler but the case no longer occurs.) The move a11y announcement is two-step: position immediately, finish/delta once the preview resolves. The draft is owned by `RoutePage` (shared across both tabs); `useReorderDraft` derives the reorderable set live (only `executionStatus 'NOT_STARTED'`, incl. this-device check-ins via the F03 execution state), freezes a dirty draft on a newer version (Review to adopt), discards it when the reorderable set changes, and blocks Save while STALE/offline. (The map still reads `plan.geometry`, unchanged.) `ReorderSaveBar` saves via `PUT …/order` (`{appointmentIds, basedOnVersion}`, no `Idempotency-Key`) and maps 409 `DAY_PLAN_VERSION_CONFLICT`/`DAY_PLAN_STALE`, 422 `DAY_PLAN_ORDER_MISMATCH`/`DAY_PLAN_DATE_IN_PAST`, 429 and network to reload/retry messages; "Reset to suggested order" is local when dirty, else confirms and calls `POST …/recalculate` (`useResetDayPlanOrder`). Consumes the F04-1/2/3 contracts only — no backend/schema/api-types change. `routingInput` is fully removed from the shared contract (F04 Plan B PR-C); the PWA fixtures no longer set it, and `POST …/order/preview` now also serves a started day (not-started tail from the last stop), matching `PUT /order`.

### 4.8 App tour (`features/tour`, F04-3b, contract 00.2 / 00.A1)

- A self-contained coach-mark tour, mounted app-wide by `AppTourHost` in `PwaLayout` (portal on `document.body`, outside the inert `#root`). No tour library, **no new dependency**.
- **Opens once** on the inspector's first visit to `/today` after login, when `useInspectorMe().data.data.onboardingCompletedAt == null`, no local pending record for the user, and the day plan has settled. A module-level guard opens it at most once per load. Completing or skipping POSTs `/v1/inspectors/me/app-state { …heartbeat fields, onboardingCompleted: true }` once (bypassing the 6h heartbeat throttle) and invalidates `['inspector','me']`; a failed POST writes `localStorage` `properfy.pwa.tourCompletedPending = <userId>` (cleared on logout in `lib/auth-storage.ts`, retried on next mount / `online`). Consumes TASK-F04-2's contract read-only — **no backend/schema/api-types change**.
- **Replay:** More → App settings → "Show app tour" opens on `/today` via `navigate('/today', { state: { replayTour: true } })` and sends **no** completion POST.
- **Steps (frozen, L-F04-12 + push-default):** 8 target steps + 1 **notifications** step + 1 install step → **10 in a browser, 9 in standalone** (install omitted). The notifications step (`kind: 'notifications'`, spliced before install in `resolveTourSteps`, always present) renders `NotificationStepBody`, which offers a "Turn on notifications" button wired to `usePushControl().requestEnable` so the OS prompt fires on that gesture (R4); it shows guidance (no button) when enabling is impossible (on/blocked/iOS/unsupported/unavailable) and the inspector can always advance without enabling. The install step shows only outside standalone, platform-adaptive via `useInstallPrompt`. Target steps whose anchor is absent (e.g. no stops today) are skipped and the counter recomputes; the install/notifications steps are never skipped.
- **`data-tour` anchor convention:** the tour resolves `[data-tour="<key>"]` for each target step. The frozen keys are `nav-today` / `nav-schedule` / `nav-offers` / `nav-more` (`BottomNavBar` tabs — the key is a stable `item.key` on each nav item, **decoupled** from the display label, so the label text can change freely without touching the anchors/testids: #36 renamed the Schedule tab's label to "Jobs" and kept it at 11px, the `nav-schedule` key unchanged), `today-next` + `today-next-actions` (`NextInspectionCard`), `today-more-actions` (`AppointmentActionBar`'s `MoreActionsMenu` trigger, shared with the schedule card — inert there), and `today-route-link` (`TodayHeader` "Route" link). A new tour target adds a `data-tour` to the real element and a step to `features/tour/lib/tour-steps.ts`.
- **Pure engine (unit-tested, Prisma-free):** `lib/tour-geometry.ts` (spotlight + balloon placement), `lib/tour-steps.ts` (`resolveTourSteps`), `lib/focus-trap.ts`, `lib/tour-pending-storage.ts`; hooks `useTargetRect` (MutationObserver + rAF), `usePrefersReducedMotion`, `useAppTourController` (open/record/replay, injectable storage/API). The overlay uses a `box-shadow` spotlight (not `clip-path`), `inert` + `aria-hidden` on `#root` (always restored), a custom focus trap, Escape = Skip, and reduced-motion support. 00.A1 is proven by `tests/e2e/app-tour.spec.ts` (E1–E7, phone projects only; E7 covers the notifications step). The push-default indicator + enable modal are proven by `tests/e2e/push-default.spec.ts` (all projects; it forces the push capabilities + a denied permission before boot since real subscription is impossible in E2E).

---

## 5. PWA configuration

### Service Worker

- Strategy: **`injectManifest`** with a custom `src/sw.ts` (F02-3) — it precaches (`precacheAndRoute(self.__WB_MANIFEST)`), keeps the SPA navigation fallback (`NavigationRoute → index.html`), registers the runtime caches (`src/sw/runtime-caching.ts`, 6 routes — F04-3 added `api-day-plan-cache`) and adds `push`, `notificationclick` and `pushsubscriptionchange` handlers (pure helpers in `src/sw/push-handlers.ts`, unit-tested). `src/sw.ts`/`src/sw/**` typecheck under `tsconfig.sw.json` (WebWorker lib) and are excluded from the main tsconfig. The push target allowlist is the shared `isAllowedInspectorNoticeTargetPath` (no local normalization). Output stays `dist/sw.js`, so a rollback to `generateSW` swaps the same file.
- Register type: **`autoUpdate`** — new versions activate automatically on next load (`skipWaiting` + `clientsClaim`, no update prompt)

### Caching

- **Static assets:** precached at build (JS, CSS, HTML, images, fonts); Google Fonts CacheFirst
- **API requests** (`vite.config.ts` `runtimeCaching`):
  - `/v1/inspector/schedule*` → NetworkFirst, `api-schedule-cache` (24 h, 50 entries, 10 s network timeout, `cacheableResponse: [200]`)
  - `/v1/inspector/appointments/*` → NetworkFirst, `api-appointment-cache` (5 min, 100 entries, `cacheableResponse: [200]`)
  - `/v1/inspector/day-plans/{YYYY-MM-DD}` (dated GET only; **not** `/sheet`, writes, `…/origin`, `…/recalculate`, or AM/OP `/v1/day-plans/*`) → NetworkFirst, `api-day-plan-cache` (12 h, 3 entries, 10 s network timeout, `cacheableResponse: [200]`) — F04-3
  - `/v1/marketplace/offers` → NetworkOnly (offers are never served stale)
- **In memory:** TanStack Query `networkMode: 'offlineFirst'`, `gcTime` 24 h (`QueryProvider.tsx`)
- **Logout wipes inspector data:** every API cache name is listed in `INSPECTOR_API_CACHES` (`hooks/useAuth.tsx`) and deleted on logout together with the offline queue, so a shared device never shows the previous inspector's data. A new inspector cache MUST be added to that list.
- **Today's work must stay readable offline.** Any inspector read endpoint that the day depends on (today's schedule, appointment detail and the day plan `GET /v1/inspector/day-plans/:date` in `api-day-plan-cache`) uses NetworkFirst with a 10 s network timeout, like the existing caches. **Required for every new inspector cache** (the two existing caches now set `cacheableResponse: [200]` too, in `src/sw/runtime-caching.ts`): `cacheableResponse: { statuses: [200] }` (an error such as "not published" is never cached as data), `maxAgeSeconds` ≤ 12 h and `maxEntries` ≤ 10 unless the task says otherwise, its cache name added to `INSPECTOR_API_CACHES` (exported from `hooks/useAuth.tsx`), and the fixed offline copy in the UI: "Offline · showing your last saved <thing>" with cache, "You're offline. Connect to load <thing>." + Retry without. Write actions keep using the offline queue; new write actions require a connection unless their task says otherwise. Downloads (e.g. the route sheet) and AM/OP routes are never cached.

### Manifest

- Display: `standalone`
- Orientation: `portrait`
- Theme color: aligned with Properfy brand

---

## 6. Mobile-first design rules

### Navigation

- **Bottom navigation bar** (`BottomNavBar`) with exactly four tabs (F04-3):
  - **Today** → `/today` (the home; active across `/today/*`)
  - **Jobs** → `/schedule` (labelled "Jobs" since #36; the route, the page title and the `nav-schedule` testid/tour-anchor key are unchanged — only the display label and the TopBar title changed from "Schedule")
  - **Offers** → `/marketplace`
  - **More** → `/profile` (the existing profile hub, URLs unchanged; active across `/profile/*` and `/earnings/*` — Earnings lives inside More). The unread-announcements badge is on More.
- **Tab-aware shared detail (C4 #19, light).** The appointment detail route is **shared** (`/schedule/:appointmentId`), opened from Today (`StopCard`), Schedule (`AppointmentCard`) and the route map chip. The opener passes its origin tab in React Router nav **state** via `detailNavState(origin)` (`src/lib/detail-nav.ts`, origins `today`/`schedule`/`offers`/`more`). On that detail route `BottomNavBar` lights the **origin** tab from the state (`readDetailOrigin`), so opening a job from Today no longer lights Schedule; with no state (deep link / cold load) it falls back to the URL match. `AppointmentDetailPage` likewise derives its `TopBar backTo` from the origin (`originToPath`, default `/schedule`), so `useGoBack`'s cold-load fallback returns to the right tab (a normal in-app back still just pops history). No new per-tab routes; only the nav state + those two reads. Front-only.
- **Top bar** (`TopBar`) with contextual title/actions and connection status
- No sidebar (mobile-first)
- Login and the index/`*` fallback land on `/today`.

### Layout

- Full-width cards
- Large touch targets (min 44px — `TOUCH_TARGET_PX` from `@properfy/frontend-standards`)
- Pull-to-refresh on list views (`PullToRefresh` primitive)
- Respect the iOS safe-area insets (`safe-b*` / `nav-clear` spacing tokens)

### Visual tokens

The design system is documented in `docs/design-system.md`. In short:

- **shadcn HSL tokens** (`--primary`, `--background`, `--foreground`, `--muted`, `--destructive`,
  `--success`, `--warning`, …) consumed via Tailwind classes with native `/opacity` — these are
  the primary palette.
- **`pill-*` tokens** (green/amber/blue/red/gray bg+fg pairs) for status pills.
- A small set of **legacy domain tokens** (`status-*`, `sg-*`, `confirmation-*`, `flow-*` and
  `text-primary`) remain as function colours and are consumed via inline `style` in
  `src/lib/status-colors.ts`. Do not convert these without reworking `status-colors.ts`.
- Font is **Inter**; `secondary`/`accent` intentionally keep legacy brand values (some
  not-yet-restyled headings depend on them — see `docs/design-system.md`).

### Offline behavior

- Show connection status indicator (online/offline)
- Allow viewing cached schedule when offline
- Show clear feedback when offline

---

## 7. Geolocation

- Use Browser Geolocation API (`navigator.geolocation`)
- Request permission on first use with explanation
- Handle permission denied gracefully
- Capture coordinates at inspection start and finish
- Proximity: the app warns above 200 m (`GeoLocationCapture.tsx`), the backend audits above 500 m. The two thresholds differ today; F03 replaces both with the `PlatformSetting` geofence radius served to the app.

---

## 8. Evidence & photo upload

Inspection **finish** is still geolocation + timestamp only — there is **no inspection-evidence upload** (§4.3). There are **two sanctioned upload surfaces**, both online-only (plain `fetch` to the signed URL, never the offline queue, no SW cache); do not build any other upload UI:

1. **Issue photos** (F10-3, `features/property-files/`): the "Report issue" and "Can't do this job" flows upload photos one at a time via presign → PUT → confirm, then create a `PropertyIssue` that links them. The per-photo state machine lives in `useIssuePhotoUpload` and the shared picker in `PhotoPicker`.
2. **Inspector documents** (D-#27, `features/inspector-documents/`): the inspector submits their own Insurance / Police check on `/profile/documents` via presign → PUT → confirm (`useSubmitInspectorDocument`), declaring the expiry (D5, civil DATE via `DateField`). A submit while one is `IN_REVIEW` **replaces** the pending submission (D7, one pending per type). The submission sits `IN_REVIEW` and never changes the verified value until an AM/OP approves. Consumes the merged backend contract only — **no backend/schema/`api-types` change**.

---

## 9. Global states

Every screen must handle:

1. **Loading:** Skeleton placeholders (not spinner alone)
2. **Error:** Friendly message with retry
3. **Empty:** "No appointments for today" / "No offers available"
4. **Offline:** Cached data with offline indicator
5. **Permission denied:** geolocation permission explanation

---

## 10. Testing

- **Unit/component tests** (Vitest): hooks, helpers, business logic, components. Mock geolocation/camera APIs; test offline scenarios.

### E2E (Playwright, `tests/e2e`) — restored by X03, a CI gate

- **Projects:** 4 — `Mobile Safari` (iPhone 13, WebKit), `Mobile Chrome` (Pixel 5), `Tablet (iPad portrait)` (iPad gen 7, WebKit, wide 2-column layout), `Foldable open` (Pixel 5 @ 840×1080, wide). The `app-tour` spec (F04-3b) runs on the 2 phone projects only (`skipOnWide`); the others run on all 4.
- **Prerequisite — build both workspace packages first:** `pnpm --filter @properfy/shared build && pnpm --filter @properfy/frontend-standards build`. `vite dev` resolves both only through `dist/`; without them `App.tsx`'s top-level import 500s and the shell never mounts (this was the original 56/56 failure). The Playwright `globalSetup` fails fast with a build message if a `dist/` is missing (rebuild both after a pull).
- **Server:** the suite starts its own `vite` on strict port **5175** (`PWA_E2E_PORT` to override per worktree), `reuseExistingServer: false` — it never reuses another worktree's / the web dev server. Context is pinned: `timezoneId: 'Australia/Sydney'`, `locale: 'en-AU'`, `serviceWorkers: 'block'`, and `webServer.env` fixes `VITE_API_BASE_URL=http://localhost:3000` + empty `VITE_MAPBOX_TOKEN` (map never initializes → no external request).
- **All API mocked via `tests/e2e/support/api.ts`.** Rules: `blockUnmockedApi(page)` registered **first** (last `page.route` wins); any unstubbed `/v1/**` returns `501 E2E_UNMOCKED` with a `console.warn` (a 501 never fails a test by itself — only a dependent assertion does); the catch-all is scoped to the API origin, **never** the `**/v1/**` glob (it would also catch Mapbox tiles); `/v1/me` is **plain** (no `data` envelope); no `window.fetch` monkey-patch (openapi-fetch captures `fetch` at client creation).
- **Baseline-stub rule:** `loginAsInspector` (tokens via `addInitScript`, never `goto+evaluate`) registers `BASELINE_STUBS` (`tests/e2e/support/auth.ts`): `GET /v1/me`, `POST /v1/inspectors/me/app-state` → 204 (the F01-3 heartbeat), `GET /v1/inspectors/me` (F01-3 base-address banner), the F02-3 unread-count/push-config reads, (F04-3b) a **prefix** stub for `GET /v1/inspector/day-plans/<date>` → a published plan (the Today screen reads it on load; the civil-date segment changes daily, so it uses `stubJsonPrefix`, not a flat exact-path entry), and (F10-3) empty-default `GET /v1/property-files` + `GET /v1/property-issues` (the appointment detail's Files section fetches both on render; `stubJson` matches the pathname only, so the presign/confirm/`:id/download` sub-paths are not shadowed), and (F08-4) `GET /v1/inspector/program` → an empty program (the More-hub Challenges tile fetches it on every Profile load; returned **directly**, no `{ data }` envelope), and `GET /v1/inspectors/me/availability-template` → an empty template (`AVAILABILITY_TEMPLATE_EMPTY`, every day OFF in template + overrides) read by the Profile availability grid on boot, and `GET /v1/auth/sessions` → an empty list (`AUTH_SESSIONS_EMPTY`) read by the Profile account sessions list (`useSessions`) on boot (pathname-only match, so the `/{sessionId}` DELETE sub-path is not shadowed), and (C1) `GET /v1/inspector/schedule/month` → an empty month (`SCHEDULE_MONTH_EMPTY`, zero `overdueAppointments`, zero `reportSyncPendingCount` — #8) for the Today overdue-jobs + report-sync lines (`OverdueJobsLine`/`ReportSyncPendingLine` → `useScheduleMonth`, read on every `/today` boot). A spec overrides any of these after login (last route wins). **Every feature that adds a new authenticated-boot API call adds its default stub to `BASELINE_STUBS` in the same PR.** For standalone-only behaviour, `tests/e2e/support/standalone.ts` (`emulateStandalone`) forces the display-mode + `navigator.standalone` signals before boot.
- **Per-project restriction only via `tests/e2e/support/projects.ts`** (`skipOnWide`/`skipOnPhone` with a mandatory reason, `isWideProject`, `isWebKitProject`). All 4 projects set `isMobile: true`, so never branch on `isMobile`/`viewport.width`/`project.name` in a spec. Project names are a contract.
- **IndexedDB** is seeded only via `seedExecutionState` (`tests/e2e/support/idb.ts`, awaited `openDB` on a public route), **never** in `addInitScript` (races the app's `openDB`). Call it before `loginAsInspector` so the seeding `/login` load stays unauthenticated.
- **Fixtures** (`tests/e2e/support/fixtures.ts`, pure) mirror the `@properfy/shared` response schemas and are strict-parse-validated in `src/__tests__/e2e-fixtures.test.ts`.
- **Trace:** `pnpm --filter pwa exec playwright test <spec> --project="Mobile Chrome" --trace on` then `playwright show-trace test-results/<folder>/trace.zip` (Console + Network tabs).
- **CI gate (`test-pwa-e2e`):** runs all 4 projects (Chromium + WebKit) on every PR/push. It is a **deploy gate**, not a merge check — no branch has required status checks, but the deploy workflows require the whole CI run green, so a red `test-pwa-e2e` blocks DEV/STAGING/PROD deploys from the first merge. In CI `retries: 2`, `workers: 1`, and `failOnFlakyTests` is on (a test that only passes on retry turns the run red; evidence in the `test-results/e2e.json` artifact).
  - **Kill switch runbook:** systematic WebKit flake on `develop` → an admin sets repository variable `PWA_E2E_ADVISORY=true` (Variables, no PR) → the job shows green and only the step is red → open an issue, fix the cause, remove the variable. No acceptance criterion may be verified with the variable set.
- **WebKit-only residual rule:** a failure that remains only on WebKit → `test.fixme(isWebKitProject(testInfo), '<issue>')` with an open, deadline-bound issue; the fix is its own task. Never a silent `test.skip`, never `waitForTimeout`, never remove the WebKit project from CI. (Currently the `execution-finish` specs are `test.fixme` on WebKit — a cold deep-link-to-`/execution` session-restore race, tracked; fully covered on Chromium.)

---

## 11. Conventions for Claude Code

When you (Claude Code) implement or modify PWA code:

1. **Mobile-first always** – design for phone screen first, then adapt up.
2. **Use the design system** – compose classes with `cn()` and reuse `components/ui` primitives; never hand-build a template-literal `className`, never hard-code a hex colour. See `docs/design-system.md`. `pnpm check:ds` guards this.
3. **Respect the execution flow** – `SCHEDULED → start (capture geo) → finish (capture geo) → DONE`.
4. **Geolocation is critical** – always handle permission, errors and fallbacks.
5. **Offline support** – cached schedule, queued actions, clear feedback.
6. **Share types/schemas from `packages/shared`** for enums, IDs, DTOs and form validation.
7. **Language: English** for all user-facing text. Mock/seed data may retain Portuguese names.
8. **Performance matters** – compress images, lazy load routes, minimize bundle.
9. **Touch-friendly** – large targets (44px), no hover-dependent interactions.
10. **Business rules** (state machine, T-1) live in the root `CLAUDE.md` §5 and in `apps/backend/src/modules/appointment/domain/appointment-state-machine.ts`.
11. **Data hooks must return referentially stable values.** Any object/array derived from a query payload (spread, `.map()`, adapter mapping) MUST be wrapped in `useMemo` keyed on the raw query data. An unmemoized derived return caused a production freeze on web — an infinite render loop via a consumer's `useEffect(..., [entity])` effect that starved React Router updates (PR #961). Add future payload transforms inside the existing memo, never outside it.

Key documentation:

- `docs/design-system.md` – tokens, primitives, form pattern, anti-patterns, `check:ds`
