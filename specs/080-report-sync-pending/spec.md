# Feature Specification: External report "awaiting sync" tracked state (#8)

**Feature Branch**: `080-report-sync-pending`
**Created**: 2026-12-04
**Status**: Ratified 2026-12-04 — Pedro accepted all 6 recommendations (D1–D6 in `brainstorm.md`). Spec-only (no implementation in this PR); implementation ships as stacked PRs.
**Input**: Onda D item #8 — "Was this synced?" tracked state. Approved by Pedro as the full tracked version.

> **Read `brainstorm.md` first.** It holds 6 open sub-decisions (naming, data model, trigger, QA
> alert, Today line, resolution) with options + a recommendation each. This spec is written against the
> **recommended** defaults; if Pedro picks differently on ratification, the affected requirements change.

---

## Context & problem

Some appointments link to an **external client Inspection App** (the appointment already carries an
`inspectionAppLink`). The inspector does the actual inspection report in that third-party app, which
syncs to the client on its own schedule. Properfy cannot see that external sync — it can only **ask**.

Today, at check-out the PWA shows a confirm — *"Is this inspection synced to the Inspection App?"*
(Yes / No). Answering **No** only blocks completion with a toast ("sync it first, then come back"). There
is **no record** that a job finished with its external report still unsynced, so:

- the inspector has nothing reminding them to go back and sync it later;
- operations have no way to see which finished jobs are still missing their external report;
- nobody is alerted when a report stays unsynced for hours.

This feature records a **self-declared, tracked "awaiting sync"** state so those three gaps close. The
appointment still completes normally (it reaches `DONE` at check-out) — this is an **orthogonal flag**,
never a new appointment status.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Inspector flags "not synced yet" at check-out and clears it later (Priority: P1)

An inspector finishes a job whose external report is not yet synced. At check-out they answer **No** to the
sync question. The job still completes, but it is now marked **"awaiting sync"**. Later, once they sync the
report in the external app, they reopen the appointment in Properfy and tap **"Mark as synced"**, which
clears the flag.

**Why this priority**: This is the core loop — without it there is no tracked state at all. It delivers the
inspector-facing value (a reliable reminder + a way to resolve it) and is the minimum viable slice.

**Independent Test**: Check out a job with a linked inspection app, answer "No", confirm the job is `DONE`
**and** shows "awaiting sync"; later open it and "Mark as synced" and confirm the flag is gone.

**Acceptance Scenarios**:

1. **Given** a `SCHEDULED` job with an `inspectionAppLink`, **When** the inspector checks out and answers
   "No" to the sync question, **Then** the job completes to `DONE` and is recorded as **awaiting sync**
   (with the time it was declared and by whom).
2. **Given** a job that is awaiting sync, **When** the inspector opens its detail and taps "Mark as synced",
   **Then** the awaiting-sync flag is cleared and the change is recorded.
3. **Given** the inspector answers **Yes** at check-out, **Then** the job completes with **no** awaiting-sync
   flag (unchanged from today).
4. **Given** a job with **no** `inspectionAppLink`, **Then** no sync question is asked and no flag can be set
   (unchanged from today).

---

### User Story 2 — Operations see and are alerted about reports stuck unsynced (Priority: P2)

Operations need visibility of jobs that finished but whose external report is still not synced, especially
when it has been a long time. They see a dedicated, additive list of "awaiting sync" jobs, and they receive
an alert when a job has been awaiting sync beyond a configured threshold. An operator can also clear the flag
(e.g. after confirming the sync out-of-band).

**Why this priority**: This is the operational value (quality control). It depends on P1 producing the state,
so it is second — but it is the reason the state is worth tracking at all.

**Independent Test**: With one job awaiting sync for longer than the threshold, confirm it appears in the ops
list and that the QA alert fires to operations; clear it from the ops surface and confirm it leaves the list.

**Acceptance Scenarios**:

1. **Given** one or more jobs awaiting sync, **When** an operator opens the ops "awaiting sync" surface,
   **Then** they see each such job with its agency, inspector, when it was declared, and how long it has been
   awaiting — **without** any inspector GPS coordinates.
2. **Given** a job has been awaiting sync longer than the configured threshold, **When** the periodic check
   runs, **Then** operations are alerted once for that job (not repeatedly every run).
3. **Given** a job awaiting sync, **When** an operator marks it resolved on the ops surface, **Then** the flag
   clears and the change is recorded as operator-initiated.
4. **Given** the QA alert is turned off by configuration, **Then** no alert is sent, but the list and the
   per-job flag still work.

---

### User Story 3 — Inspector sees an "awaiting sync" reminder on Today (Priority: P3)

An inspector who left jobs awaiting sync sees a compact reminder on their Today screen ("N reports awaiting
sync") that links to those jobs, so they remember to go back and sync them.

**Why this priority**: A convenience reminder that improves resolution rate. It depends on P1's state and is
purely additive to the Today screen, so it is lowest priority.

**Independent Test**: With two jobs awaiting sync, open Today and confirm a single compact line shows the
count and links to the awaiting-sync jobs; with zero, confirm the line is absent.

**Acceptance Scenarios**:

1. **Given** the inspector has ≥1 job awaiting sync, **When** they open Today, **Then** a compact line shows
   the count and links to those jobs.
2. **Given** the inspector has zero jobs awaiting sync, **Then** the line does not appear.

---

### Edge Cases

- **Offline check-out**: the write that sets "awaiting sync" is **online-only**. If the inspector is offline
  at check-out, the job finishes via the existing offline queue and the awaiting-sync flag is recorded when
  connectivity returns / from the detail; it is never queued through the offline machinery. (See Assumptions.)
- **Job reopened/reassigned**: if a `DONE` job that is awaiting sync is later reopened or reassigned by ops,
  the awaiting-sync flag is cleared (the execution it referred to no longer stands). No ghost flag remains.
- **No external app link**: a job without `inspectionAppLink` can never be awaiting sync.
- **Double-declare / double-clear**: setting "awaiting sync" when already set, or clearing when already clear,
  is idempotent (no error, no duplicate alert).
- **Alert exactly at threshold**: a job is alerted once when it first crosses the threshold; it is not
  re-alerted on every subsequent run while still pending.
- **Cleared before the alert fires**: a job synced before crossing the threshold never alerts.

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST let an inspector declare, at check-out of a job with a linked external
  inspection app, that the external report is **not yet synced**, without blocking the job from completing
  (the job still reaches `DONE`).
- **FR-002**: The system MUST record, for an awaiting-sync job, **when** it was declared and **who** declared
  it, as an orthogonal flag that does not change the appointment's status.
- **FR-003**: The system MUST let the inspector **clear** the awaiting-sync flag ("Mark as synced") from the
  appointment detail, and MUST record when and by whom it was cleared.
- **FR-004**: The system MUST let an AM/OP operator clear the awaiting-sync flag from an additive ops surface,
  recorded as operator-initiated.
- **FR-005**: The system MUST expose to AM/OP an **additive** list of awaiting-sync jobs (agency, inspector,
  declared-at, elapsed time) **without** modifying any existing web/admin dashboard.
- **FR-006**: The system MUST **never** expose inspector GPS coordinates on any awaiting-sync surface to
  `CL_ADMIN`/`CL_USER` (root rule §7.9).
- **FR-007**: The system MUST alert operations once when a job has been awaiting sync longer than a configured
  threshold, and MUST NOT re-alert the same job on subsequent checks while it stays pending.
- **FR-008**: The QA alert MUST be governed by a platform configuration (enable/disable + threshold); when
  disabled, the per-job flag and the ops list still function.
- **FR-009**: The system MUST surface to the inspector, on their Today screen, a compact count of their own
  awaiting-sync jobs with a link to them, shown only when the count is ≥ 1.
- **FR-010**: Setting or clearing the flag MUST be **idempotent** and MUST NOT reintroduce any automatic
  cancellation of appointments (the removed overdue auto-cancel stays removed).
- **FR-011**: The write that sets/clears the flag MUST be **online-only** (never routed through the PWA
  offline queue); a job completed offline records the flag when back online or from the detail.
- **FR-012**: When a `DONE` job that is awaiting sync is reopened or reassigned, the system MUST clear its
  awaiting-sync flag so no stale flag survives the change.

### Key Entities *(include if feature involves data)*

- **Awaiting-sync marker**: an orthogonal, self-declared state on an inspection execution — not an
  appointment status. Attributes: the execution/appointment it belongs to, declared-at timestamp, declared-by
  actor, cleared-at timestamp, cleared-by actor. Exactly one "currently awaiting sync" state per execution.
- **QA-alert configuration**: platform-wide settings — whether the stuck-report alert is enabled, and the
  elapsed-time threshold after which a still-pending job is alerted.

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An inspector can flag a finished job as "not synced yet" at check-out in a single tap, and the
  job still completes (no extra blocking screen beyond the existing sync question).
- **SC-002**: 100% of jobs flagged awaiting sync appear in the operations awaiting-sync list within one
  minute of being flagged.
- **SC-003**: Operations are alerted for a stuck report exactly once per job (no duplicate alerts) when it
  passes the threshold.
- **SC-004**: An inspector or operator can clear the flag in one action, and it disappears from every surface
  (Today line, ops list) within one minute.
- **SC-005**: No awaiting-sync surface ever displays an inspector's GPS coordinates to an agency role
  (verified by an access test).
- **SC-006**: Turning the QA alert off stops all alerts while leaving the flag and list fully functional.

---

## Assumptions

- The existing check-out sync question (shown when the appointment has an `inspectionAppLink`) is the entry
  point; this feature replaces the current "No → block" behaviour with "No → complete + flag awaiting sync".
- The awaiting-sync write is **online-only** (consistent with the F10 upload surfaces); offline check-out
  still completes via the existing queue, and the flag is recorded on reconnect or from the detail.
- The QA alert is delivered through the **existing** inspector-notice / operations-alert infrastructure (the
  same mechanism used for other operations alerts), targeting operations — **not** a new notification channel.
- The ops "awaiting sync" surface is a **new, additive** read-only list plus a clear action; it does not
  touch any existing dashboard.
- The marker lives on the **inspection execution** (the natural owner of check-out facts), recorded so the
  threshold check can find still-pending jobs cheaply. (Final data-model choice: `brainstorm.md` decision 2.)
- "Operations" for the alert and the ops surface means AM/OP roles, platform-wide (cross-tenant), consistent
  with other operations alerts.
- This spec produces **no implementation**. The exact field name, storage shape, alert threshold default,
  recipient surface, and resolution permissions are the 6 open decisions in `brainstorm.md`, to be ratified
  before `/speckit.plan`.

## Out of scope

- Any integration that reads the external app's real sync status (the state stays **self-declared** — the
  external app never notifies Properfy).
- Changing the appointment state machine or the financial/`DONE` flow.
- Photo/evidence attachment to the awaiting-sync record (may be considered later; `brainstorm.md` notes it as
  explicitly deferred unless Pedro opts in).
- Any change to existing web/admin dashboards.
