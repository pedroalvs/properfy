# #8 "awaiting sync" — brainstorm & open decisions (ratify before `/speckit.plan`)

Companion to `spec.md`. Six decisions need Pedro's ratification. Each has options + a **recommendation**;
the spec is written against the recommended column.

> **✅ RATIFIED 2026-12-04 — Pedro: "vai com as recomendações".** All six go with the recommended option
> (D1 `reportSyncPending`/"Awaiting sync" · D2 nullable column on `inspection_executions` · D3 check-out
> "No" + set/clear from detail · D4 `PlatformSetting reportSync {alertEnabled:true, thresholdHours:2}` +
> existing OP-alert infra, alert-once · D5 Today "N reports awaiting sync" line · D6 inspector **and** AM/OP
> clear + auto-clear on reopen/reassign). No photos. Ready for `/speckit.plan`.

> Framing the spec already fixed: the job still reaches `DONE` at check-out (no state-machine change); the
> flag is self-declared (the external app never notifies Properfy); the write is online-only; ops surfaces
> are additive (no dashboard touched); no auto-cancel; GPS never shown to CL.

---

## D1 — Name of the state

`pendingSync` is **already taken**: it means the PWA's *offline finish queue* (the local check-out hasn't
reached Properfy's backend). This new state is the opposite layer — Properfy *has* the check-out, but the
**external client app's report** isn't synced to the client. Reusing "pending sync" would be a landmine.

| Option | Name (field / UI) | Note |
|--------|-------------------|------|
| A **(rec)** | `reportSyncPending` (field) · **"Report not synced"** / "Awaiting sync" (UI) | Clearly the external *report*, not the offline queue. |
| B | `externalReportPending` | Explicit "external", a bit long. |
| C | `clientAppSyncPending` | Ties it to the "client app" wording. |

**Recommendation: A** — `reportSyncPending`, UI "Awaiting sync" (list/Today) / "Report not synced" (badge).

---

## D2 — Data model

Needs to answer two queries cheaply: "is this execution currently awaiting sync?" and "which jobs have been
awaiting sync > threshold?". It must also record declared/cleared who+when for audit.

| Option | Shape | Trade-off |
|--------|-------|-----------|
| A **(rec)** | Nullable columns on `inspection_executions`: `report_sync_pending_at` (timestamptz, set on declare, null when cleared) + `report_sync_cleared_at`/`…_by`; transitions also written to the audit log | Current state = `pending_at IS NOT NULL`. Trivial threshold query. Expand-only migration, no new table. The execution is the natural owner (holds check-out facts, `abandoned_at`, etc.). |
| B | New `inspector_field_event` row (`REPORT_SYNC_PENDING` / `…_CLEARED`) | Reuses F03 event infra, full history for free — but "current state" means reading the latest event per appointment (a `DISTINCT ON`), and the threshold sweep is heavier. |
| C | Both — a column for current state **and** an event per transition | Most complete, most surface area. Overkill for a self-declared flag. |

**Recommendation: A** — one nullable timestamp column (+ cleared-at/by) on `inspection_executions`, audit
log for history. One expand-only migration, cheap sweep. (It is NOT a `tenant_id`-bearing new entity; it
rides the execution, which is scoped via the appointment.)

---

## D3 — Trigger (how it gets set / re-set)

| Option | Behaviour | Note |
|--------|-----------|------|
| A | Only the "No" answer at check-out sets it | Simplest; but an inspector who later realises can't flag a job they already checked out "Yes". |
| B **(rec)** | "No" at check-out sets it **and** the inspector can set/clear it from the appointment detail afterwards | Covers "I synced since", and "I forgot to flag it". Still inspector-driven, online-only. |
| C | B + periodic re-prompt/nudge | Extra nagging; the Today line (US3) already nudges. |

**Recommendation: B** — set on check-out "No"; set/clear from the detail later. No re-prompting beyond the
Today reminder.

---

## D4 — QA alert (threshold, recipient, surface)

The analysis called for an alert when a report stays unsynced "> ~2h".

- **Threshold**: fixed 2h, or configurable? → **Recommend a `PlatformSetting`** `reportSync` =
  `{ alertEnabled, alertThresholdHours }`, defaults **`{ alertEnabled: true, alertThresholdHours: 2 }`**.
  (If you'd rather it be born OFF like the C8 offer-expiry sweep, say so — D4 default OFF.)
- **Recipient**: operations (AM/OP), platform-wide — reusing the **existing operations-alert path** (the same
  mechanism as `INSPECTOR_UNABLE_ALERT`), not a new channel, never SMS.
- **Surface**: the alert links to the **new additive ops list** (D5/FR-005). No existing dashboard touched.
- **Cadence**: a periodic sweep (≈ every 15–30 min) alerts each job **once** when it first crosses the
  threshold (a "alerted_at" marker prevents re-alerting). 

| Option | |
|--------|--|
| A **(rec)** | PlatformSetting (enabled=true, threshold=2h) + reuse OP-alert infra + additive ops list; alert once per job |
| B | Same but **default OFF** (opt-in, C8-style) |
| C | Fixed 2h, no setting | 

**Recommendation: A** (configurable, on by default, 2h, alert-once).

---

## D5 — Today line (inspector)

| Option | |
|--------|--|
| A **(rec)** | A compact single line on Today — "N reports awaiting sync" — shown only when count ≥ 1, linking to those jobs (mirrors the #1 overdue line). New count field in the Today/day payload. |
| B | No Today line (rely on the detail + ops only) |

**Recommendation: A** — cheap, consistent with #1, materially improves resolution rate.

---

## D6 — Resolution (who can clear, and how)

| Option | Who clears | Note |
|--------|-----------|------|
| A | Inspector only, from the detail | Pure self-service; ops can't unstick a stale flag. |
| B **(rec)** | **Inspector** (detail "Mark as synced") **and AM/OP** (from the ops list) | Ops can resolve after confirming out-of-band; every clear is audited with its actor. |
| C | B + auto-clear on reopen/reassign | The reopen/reassign auto-clear is already FR-012 regardless; the *manual* clear is what D6 is about → B. |

**Recommendation: B** — both inspector and AM/OP can clear; reopen/reassign auto-clears (FR-012) on top.

---

## Deferred (not a decision unless you want it)

- **Photo on the awaiting-sync record** (reuse F10 presign pipeline): **out of scope** unless you opt in.
  The analysis didn't require it; it adds upload surface for little QA value here.

---

## One-line default bundle (if you just say "go with recommendations")

`reportSyncPending` column on `inspection_executions` (D1+D2) · set at check-out "No" + set/clear from detail
(D3) · `PlatformSetting reportSync {alertEnabled:true, alertThresholdHours:2}`, OP alert reusing existing
infra, alert-once (D4) · Today "N reports awaiting sync" line (D5) · inspector **and** AM/OP can clear, plus
auto-clear on reopen/reassign (D6) · no photos.
