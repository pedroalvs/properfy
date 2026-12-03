# Brainstorm & Ratification — Inspector document upload (Onda D · D-#27)

**Companion to** `spec.md` · **Status**: awaiting Pedro's ratification · **Spec only — no code**

This document lays out every sub-decision the spec depends on. Each is marked **PENDING PEDRO'S RATIFICATION** with a **recommended default** and the **tradeoff**. Nothing here is decided — the recommendations are starting points so the morning review is a yes/no/adjust pass, not a blank page. Once ratified, fold the answers into `spec.md`, run `/speckit.plan`, and split into PRs (see §"PR split").

---

## 0. Why this is spec-only

D-#27 is backend-heavy, product-sensitive, and touches a **compliance** surface (insurance / police check). The brief classified it **L** and "candidate to spec — do not build on an overnight guess." The decisions below (document scope, who reviews, expiry/reminder policy, whether the inspector can self-edit ABN) are product calls, not engineering defaults.

## 1. What exists today (ground truth)

- **PWA**: `/profile/documents` → `ProfileDocumentsPage` → `InspectorDetailsCard` is **read-only**: shows Full name, **ABN**, **DOB**, and two document status cards — **Insurance** and **Police Check** — each with an "On file" chip (derived from `insuranceFileKey || insuranceMetaJson`, resp. `policeCheck*`) and an expiry badge (On file / Expires `date` / Expiring soon ≤30d / Expired). It ends with *"Document uploads and updates are managed by your operations team."* There is **no write path**.
- **Backend schema** (`inspectors` table) already has the **verified** values, all nullable/expand-friendly:
  - `abn VARCHAR(20)`, `date_of_birth DATE`
  - `insurance_file_key`, `insurance_expires_at DATE`, `insurance_meta_json JSONB`
  - `police_check_file_key`, `police_check_expires_at DATE`, `police_check_meta_json JSONB`
  - indexes on `insurance_expires_at`, `police_check_expires_at`.
- **F10 pipeline** (`modules/property-file`): presign → PUT → **confirm** with `headObject` + **magic-byte sniff** (`file-type`) + size check + `confirmed_at` marker, 5-min signed download, bucket **`inspection-assets`** (reused, private), daily retention sweep for unconfirmed uploads. This is the pipeline to reuse.
- **CLAUDE.md §8 (pwa)**: "the only photo upload in the PWA is issue photos (F10)… do not build any other upload UI outside this feature." → this feature is the **sanctioned exception** and must update that statement.

---

## Decisions pending ratification

### D1 — Which documents can the inspector upload? **[PENDING PEDRO'S RATIFICATION]**

- **Recommended default**: v1 = **Insurance** + **Police Check** (exactly the two already on the screen, both file + expiry). Model the catalogue so adding types later is config, not a migration.
- **Options**: (A) Insurance + Police Check only *(recommended)*; (B) + a generic "Other document" slot; (C) + ABN as a self-submitted data field (see D2).
- **Tradeoff**: (A) smallest, matches current UI and the existing verified columns 1:1, lowest compliance risk. (B)/(C) widen scope and需要 more review policy up front.

### D2 — Can the inspector self-submit / edit ABN (and other non-file data)? **[PENDING PEDRO'S RATIFICATION]**

- **Recommended default**: **No for v1** — ABN and DOB stay ops-managed; v1 is **files-only** (Insurance, Police Check). Revisit ABN self-edit as a fast follow once the file-review loop is proven.
- **Options**: (A) files-only, ABN stays ops-managed *(recommended)*; (B) ABN editable via the same submit→review→approve loop (a "data submission" with no file); (C) ABN freely editable by the inspector with no review.
- **Tradeoff**: (A) keeps the state machine uniform (every submission is a file) and avoids a "data-only submission" branch. (B) is consistent but adds a no-file submission path + review UI. (C) is simplest to build but removes the verification guarantee from a value used on invoices (ABN appears on inspector invoices) — **not recommended**.

### D3 — Submission state machine **[PENDING PEDRO'S RATIFICATION]**

- **Recommended default** (per document type, one active submission at a time):

  ```
  (no submission) ──submit──▶ IN_REVIEW ──approve──▶ APPROVED ─┐
                                   │                            ├─▶ (verified value updated; submission archived/cleared)
                                   └────reject (reason)──▶ REJECTED
  REJECTED ──submit again──▶ IN_REVIEW        (re-submission allowed)
  ```
  - `APPROVED` is terminal for that submission; it **promotes** the pending file+expiry to the verified columns, then the pending slot is cleared (or archived — see D8).
  - `REJECTED` is terminal for that submission but the inspector may create a **new** submission (→ `IN_REVIEW`).
  - **No explicit `EXPIRED` state on the submission** — expiry is a property of the **verified** value (existing expiry columns + badge logic), not of the pending submission. The reminder job (D6) reads verified expiry.
- **Options**: (A) the 3-state machine above *(recommended)*; (B) add `SUBMITTED` distinct from `IN_REVIEW` (a queue vs. actively-being-reviewed distinction) — only worth it if reviewers "claim" items; (C) add an `EXPIRED` submission state — redundant with verified-expiry.
- **Tradeoff**: (A) is the minimum that satisfies the brief ("submitted → in review → approved/rejected"); treat "submitted" and "in review" as the same entry state unless D4 wants a claim step.

### D4 — Who reviews, and where does the review surface live? **[PENDING PEDRO'S RATIFICATION]**

- **Recommended default**: **AM and OP** can review (matches §6 "elevated actions" and the cross-tenant nature of inspectors — inspectors are platform-scoped, no `tenant_id`). The surface is a **new additive** web screen, e.g. **`/inspector-documents`** (AM/OP guard), reachable from the existing **Inspectors** area as a new "Document reviews" entry **and** from an inspector's detail page ("Pending documents"). **No existing dashboard is modified** (hard guard-rail).
- **Options**: (A) new top-level `/inspector-documents` review queue + link from inspector detail *(recommended)*; (B) only a section inside the existing inspector **detail** page (no global queue); (C) a global queue only.
- **Tradeoff**: (A) gives ops both a "what's waiting" queue and in-context review; most usable. (B) is smallest but ops can't see the backlog at a glance. Reviewer role could be narrowed to AM-only if police-check handling is considered AM-sensitive — **flag for Pedro**.

### D5 — Expiry: who sets it, which docs require it? **[PENDING PEDRO'S RATIFICATION]**

- **Recommended default**: the **inspector declares** the expiry at submission; the **reviewer may correct it** at approval (approval payload can carry a corrected expiry + metadata). Both Insurance and Police Check **require** an expiry. Store expiry as a **calendar `DATE`** (not an instant) and compare as civil days in the platform/agency tz — matching the existing badge logic (`todayInTzDateString`, the DOB/expiry `@db.Date` convention) to avoid the "expired mid-morning" bug the current card already guards against.
- **Options**: (A) inspector declares, reviewer can correct *(recommended)*; (B) inspector declares, reviewer cannot change (reject if wrong); (C) reviewer sets it entirely at approval.
- **Tradeoff**: (A) fewest rejection round-trips. (B) is stricter/cleaner audit but more rejections. (C) shifts data entry to ops (more work, defeats self-service).

### D6 — Expiry reminder: audience, channel, window, cadence **[PENDING PEDRO'S RATIFICATION]**

- **Recommended default**: **inspector** is the primary recipient; **window = 30 days** before expiry; channel = **in-app + the inspector's existing notice/push channel (F02)**, with **email** as a reliable fallback. **One** reminder per document per expiry cycle (dedupe by document + expiry date), **suppressed** when a renewal is already `IN_REVIEW`, not repeated daily. Optionally also notify ops when a document actually **lapses** (expired, still not renewed) — recommend **yes**, a separate "expired" ops signal.
- **Options**: (A) inspector-only @30d, in-app/push + email *(recommended)*; (B) inspector + ops @30d; (C) multi-stage (30/14/7 days) like the appointment reminders.
- **Tradeoff**: (A) least noise, matches the single "30 days" ask in the brief. (C) is more protective for compliance but more notification machinery + templates. Channel choice interacts with F02 (inspector notices/push) — reusing it avoids a new template family; confirm template codes with Pedro.

### D7 — Re-submission while one is already in review **[PENDING PEDRO'S RATIFICATION]**

- **Recommended default**: **one pending submission per type**; submitting again while `IN_REVIEW` **replaces** the pending file (the newer upload supersedes; the older pending object is swept by retention). No two pending rows for one type.
- **Options**: (A) replace-in-place *(recommended)*; (B) block with "you already have a submission in review"; (C) allow a queue of submissions.
- **Tradeoff**: (A) friendliest (inspector fixed a typo/file). (B) is simplest server logic. (C) is over-engineered for this volume.

### D8 — History / retention of superseded files **[PENDING PEDRO'S RATIFICATION]**

- **Recommended default**: keep it **lean for v1** — on approve, promote and **clear** the pending slot; keep the **audit record** of the decision (who/when/reason) but **do not** build an inspector-facing version history UI. Superseded/rejected pending objects are removed by the existing retention sweep after a grace period. The previously-verified file is overwritten by the new verified file key (old object eligible for cleanup) — **confirm** whether compliance wants prior insurance files retained (if yes, keep N prior keys; that's a bigger storage/retention policy).
- **Options**: (A) no version history, audit-only *(recommended)*; (B) retain prior verified files for compliance (configurable N / duration).
- **Tradeoff**: (A) minimal storage + UI. (B) is safer for audits/disputes but needs a retention policy and more columns/rows. **This is the most compliance-sensitive call** — flag explicitly.

### D9 — Rejection reason: free text vs coded **[PENDING PEDRO'S RATIFICATION]**

- **Recommended default**: **free-text reason (required)** for v1, shown to the inspector, with a few optional canned suggestions in the UI. Coded reasons can come later if reporting needs them.
- **Tradeoff**: free text is fastest to ship and most expressive; coded reasons enable analytics but need a catalogue + i18n.

### D10 — State-change notifications to the inspector **[PENDING PEDRO'S RATIFICATION]**

- **Recommended default**: notify the inspector on **approved** ("Your insurance is verified") and **rejected** ("Action needed: … — reason") via the same F02 inspector-notice channel; in-app status is the source of truth, the notice is the nudge.
- **Tradeoff**: reuses F02; adds 2 template codes. Could be in-app-only for v1 to cut scope — flag.

---

## Backend shape (expand-only) — for the plan, pending the decisions above

> All of this is **proposed**, contingent on D1–D10. No code is written in this task.

### Data model (one expand-only migration)

Two viable shapes; **recommend Option 1** for symmetry with the existing verified columns:

- **Option 1 — paired "pending" columns on `inspectors`** (mirrors today's verified columns):
  - `insurance_pending_file_key`, `insurance_pending_expires_at DATE`, `insurance_pending_meta_json JSONB`, `insurance_pending_status`, `insurance_pending_submitted_at`, `insurance_pending_rejected_reason`
  - same six for `police_check_pending_*`
  - Pros: trivial "verified vs pending", no join; Cons: repeats per type, doesn't scale to many types (fine for 2).
- **Option 2 — a new `inspector_document_submissions` table** (platform-scoped, **no `tenant_id`** — inspectors are platform-scoped per root §7 rule 1): `id`, `inspector_id`, `document_type` (enum), `file_key`, `declared_expires_at DATE`, `status` (enum IN_REVIEW/APPROVED/REJECTED), `rejected_reason`, `submitted_at`, `reviewed_by_user_id`, `reviewed_at`, `confirmed_at`, timestamps; partial unique index "one non-terminal submission per (inspector, type)"; the daily retention + expiry jobs read it.
  - Pros: scales to any document catalogue (D1), clean history (D8), single review queue query; Cons: a new table + enums.
- **Recommendation**: **Option 2** if D1 might ever add a third document type or D8 wants history; **Option 1** if v1 is permanently the two existing types and we want the smallest change. Default lean to **Option 2** (future-proof, cleaner queue) unless Pedro wants the absolute minimum.
- Either way: **expand-only** (new columns/table + enums; existing verified columns untouched), **platform-scoped (no `tenant_id`)** with the documented scoping test (RBAC: AM/OP across inspectors; INSP only its own `inspectorId`), and the migration ordered after the latest F10 migration.

### Storage

- Reuse **`inspection-assets`** (private), the F10 **presign → PUT → confirm** use cases, `headObject` + **magic-byte sniff** + size, `confirmed_at` marker, and the **existing retention sweep** for unconfirmed/superseded objects.
- Key grammar: a new prefix, e.g. `inspector-documents/<inspectorId>/<type>/<submissionId>.<ext>` (final grammar in the plan). Raw keys never leave the server; access via 5-min signed URLs only.

### Endpoints (all new; shared schemas + `api-types` regen)

- **INSP** (self, platform-scoped by own `inspectorId`): presign, confirm (creates/replaces the pending submission), list own submissions/status, (maybe) cancel a pending submission.
- **AM/OP**: list pending submissions (review queue, paginated), get one (with signed file URL), **approve** (promotes pending→verified, optional corrected expiry/meta), **reject** (reason required). CAS/idempotent to prevent double promotion (FR-006). Audited.
- RBAC: a new role-matrix action set (e.g. `inspector_document.review`), AM/OP only; INSP only its own.

### Jobs & worker wiring

- One scheduled **expiry-reminder** job (default 04:xx Sydney, alongside existing inspector jobs) implementing FR-009 (dedupe, suppress-when-in-review, no daily repeat) via a sent-marker (a `reminded_for_expiry_at`/log row, like the F06 one-per-cycle pattern).
- **Both** worker registration test sites must be updated: `apps/backend/tests/unit/workers.test.ts` **and** `apps/backend/src/main/__tests__/workers.test.ts` (project memory: "registerWorkers 2 call sites").
- Reuse the existing F10 **retention** worker for orphaned/superseded objects (no second sweep).

### Shared + api-types

- New enums (document type, submission status) and request/response schemas in `packages/shared`; **`pnpm generate:api`** → commit `openapi.json` + `api-types.ts` (CI `contract-freshness`). Validate every payload with Zod.

## Web (ops review surface) — additive only

- New feature folder (e.g. `apps/web/src/features/inspector-documents/`): a **review queue** page + a **review drawer/dialog** (view file via signed URL, approve with optional expiry correction, reject with required reason, `Idempotency-Key`). Link from the **Inspectors** area and inspector detail. **No change to any existing dashboard** (hard guard-rail, root §; memory `feedback_no_changes_to_existing_dashboards`). RBAC via the shared role-matrix (AM/OP). Civil dates in platform tz.

## PWA (inspector upload) — online-only

- Extend `/profile/documents`: each document card gains, when **online**, a **Submit / Re-submit** action → a sheet (pick file via the F10 `PhotoPicker`/file input, set expiry date, confirm) using **presign → PUT → confirm** (plain fetch to the signed URL, **never** the offline queue). Card shows **In review / Rejected (+reason) / On file / Expiring / Expired**.
- **Offline / storage-unavailable**: hide the upload action and keep the **current read-only copy** ("managed by your operations team") as the fallback — no SW cache, no queued submission (mirrors F10 online-only). Update **pwa CLAUDE.md §8** (the "only upload is issue photos" statement becomes "issue photos + inspector documents").

## Testing / CI touchpoints (for the plan)

- TDD per PR (red→green). Unit (Vitest) for the state machine, promotion/clearing, concurrency guard, reminder dedupe. Integration (Supertest + testcontainers) for the endpoints incl. RBAC (INSP can't read another inspector's submissions; CL/other roles 403) and the magic-byte reject. Web + PWA component tests; PWA e2e stub for the new me/submission routes (add to `BASELINE_STUBS`). **Pin TZ away from Sydney** for expiry-date tests.
- CI: `contract-freshness`, both `workers.test.ts` sites, expand-only migration applied twice, lint/typecheck across the four workspaces.

## Guard-rails (every PR in this epic)

- Max 150 changed files/PR; **never** touch existing web/admin dashboards; platform-scoped tables carry **no `tenant_id`** + the documented scoping test; inspector GPS rule N/A (no coordinates here); Conventional Commits, **no Claude/Anthropic attribution**; every workspace's CLAUDE.md updated in the same PR.

## PR split (suggested, after ratification)

1. **Backend + shared** — schema/migration (expand-only), submission module (presign/confirm/list + review approve/reject, RBAC, audit, concurrency), reminder job + 2 worker sites, shared enums/schemas, `api-types` regen. (Largest; could split into "submission" then "review+job".)
2. **Web** — additive ops review queue + review drawer.
3. **PWA** — upload/In-review UI on `/profile/documents`, online-only, CLAUDE.md §8 update.

(Backend → web/pwa order; each is one task = one PR = one spec slice per the Fase 2 rule.)

---

## Open-decisions summary (for the morning)

| # | Decision | Recommended default |
|---|----------|---------------------|
| D1 | Which documents in v1 | Insurance + Police Check only |
| D2 | Inspector self-edits ABN/data | No — files-only in v1 |
| D3 | State machine | IN_REVIEW → APPROVED / REJECTED (+resubmit); no EXPIRED submission state |
| D4 | Who reviews / where | AM+OP; new additive `/inspector-documents` queue + inspector-detail link |
| D5 | Expiry ownership | Inspector declares, reviewer may correct; stored as civil DATE |
| D6 | Reminder audience/channel/window | Inspector, in-app/push(F02)+email, 30 days, 1/cycle, suppress-if-in-review |
| D7 | Re-submit while in review | Replace the pending submission (one per type) |
| D8 | History/retention of old files | Audit-only, no version UI (confirm compliance retention) ⚠ most sensitive |
| D9 | Rejection reason | Required free text (+ optional canned suggestions) |
| D10 | State-change notifications | Notify inspector on approve/reject via F02 |
| — | Data shape | New `inspector_document_submissions` table (Option 2) vs paired pending columns (Option 1) |
