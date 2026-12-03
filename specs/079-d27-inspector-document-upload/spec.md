# Feature Specification: Inspector document upload

**Feature Branch**: `079-d27-inspector-document-upload`
**Created**: 2026-12-02
**Status**: Draft — SPEC ONLY, pending ratification (see `brainstorm.md`)
**Input**: User description: "Inspector document upload (PWA Inspector, Onda D · D-#27). Today `/profile/documents` is read-only (ABN, DOB, Insurance + Police Check status with on-file + expiry badges) ending with 'managed by your operations team'; the only PWA upload is F10 issue photos. This feature lets an inspector SUBMIT their own documents (reusing the F10 presign→PUT→confirm pipeline, bucket `inspection-assets`, magic-byte sniff), with a submission state machine (submitted → in review → approved/rejected), pending-submission fields kept separate so the verified value is never overwritten until an AM/OP approves, a NEW additive ops web review surface (do not touch existing dashboards), per-document validity/expiry, and a '30 days before expiry' reminder job. Upload is online-only like F10; the current read-only copy remains the offline/unavailable fallback."

> **This is a spec-only deliverable.** No feature code, schema, migration, or `api-types` change ships with this document. Every product decision that is not self-evident is captured as an **open question with a recommended default** in the companion `brainstorm.md`, to be ratified before `/speckit.plan`. Inline `[NEEDS CLARIFICATION]` markers below are limited to the three most scope-defining ones; the full ratification list lives in `brainstorm.md`.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Inspector submits or renews a document (Priority: P1)

An inspector opens **Documents** in the app, picks a document type that is missing or expiring (e.g. Insurance), chooses the expiry date, attaches a file (PDF or image), and submits it. The document immediately shows **In review**. The value operations currently relies on (the previously verified document, if any) is **unchanged** and still used everywhere until a reviewer approves the new submission.

**Why this priority**: This is the core of the feature — it removes the manual "email ops your insurance" loop that the current read-only screen forces. Without it there is no feature.

**Independent Test**: With a logged-in inspector online, submit a file for one document type and confirm (a) the submission is stored, (b) the status reads "In review", and (c) the previously verified value/expiry is not changed.

**Acceptance Scenarios**:

1. **Given** an inspector online with no insurance on file, **When** they attach a valid PDF, set an expiry date, and submit, **Then** the insurance shows "In review" and no verified insurance value is set yet.
2. **Given** an inspector whose insurance is verified and expiring, **When** they submit a renewed file, **Then** the submission goes to "In review" and the existing verified insurance (file + expiry) remains the active value until approval.
3. **Given** an inspector offline, **When** they open Documents, **Then** they see the current read-only status and a clear "you're offline — connect to upload" message, and no upload control that would queue or fail silently.
4. **Given** a submitted file whose bytes do not match an allowed type (magic-byte mismatch) or exceed the size limit, **When** the inspector submits, **Then** the submission is rejected at upload time with a clear message and nothing enters review.

---

### User Story 2 — Operations reviews a submission (Priority: P1)

An operations user (AM/OP) sees that an inspector has a pending document, opens a **new** review surface in the web portal, views the submitted file and metadata (type, declared expiry, who/when), and either **approves** (the pending value becomes the verified value) or **rejects with a reason** (the pending value is discarded; the inspector is told why and can re-submit).

**Why this priority**: A submission with no reviewer is a dead end; promotion of pending→verified is what makes the inspector-side value real. P1 alongside US1.

**Independent Test**: As an AM/OP, open the review surface, approve a pending submission, and confirm the verified document value/expiry now reflects the submission and the pending slot is cleared; then reject another and confirm the verified value is untouched and a reason is recorded.

**Acceptance Scenarios**:

1. **Given** a pending insurance submission, **When** an AM/OP approves it, **Then** the verified insurance file + expiry become the submitted ones, the submission state becomes "approved", and the pending slot is cleared.
2. **Given** a pending submission, **When** an AM/OP rejects it with a reason, **Then** the verified value is unchanged, the state becomes "rejected", and the reason is visible to the inspector.
3. **Given** a reviewer without AM/OP permission (e.g. a client role), **When** they attempt to reach the review surface or endpoint, **Then** access is denied.
4. **Given** two reviewers open the same pending submission, **When** both approve/reject, **Then** the second action is safely rejected or no-ops (no double promotion).

---

### User Story 3 — Inspector sees status and re-submits (Priority: P2)

The Documents screen shows, per document type: **On file / In review / Rejected (with reason) / Expired / Expiring soon**. After a rejection, or before expiry, the inspector can submit a new file for that type.

**Why this priority**: Clear status + a re-submit path is what makes the loop usable day to day, but the MVP value is delivered by US1+US2; this refines it.

**Independent Test**: Reject a submission and confirm the inspector sees "Rejected" + reason and can submit again; verify the re-submission returns to "In review".

**Acceptance Scenarios**:

1. **Given** a rejected submission, **When** the inspector reopens Documents, **Then** they see "Rejected" with the reason and a "Submit again" action.
2. **Given** a verified document within 30 days of expiry, **When** the inspector opens Documents, **Then** it is flagged "Expiring soon" with the date and a submit action.
3. **Given** a document already "In review", **When** the inspector opens Documents, **Then** the type shows "In review" and does not offer a second concurrent submission for the same type (one pending submission per type).

---

### User Story 4 — Expiry reminder (Priority: P2)

Ahead of a verified document's expiry (default: 30 days before), the system reminds the inspector (and/or operations — see open question) so the document is renewed before it lapses.

**Why this priority**: Prevents inspectors working with lapsed insurance/police checks; valuable but depends on US1–US3 existing first.

**Independent Test**: With a verified document expiring in 30 days and no current pending submission, run the reminder job and confirm exactly one reminder is produced for that document, and that it is not produced again the next day (no daily spam) and not produced when a renewal is already in review.

**Acceptance Scenarios**:

1. **Given** a verified document expiring in exactly 30 days with no pending renewal, **When** the daily reminder job runs, **Then** one reminder is sent.
2. **Given** the same document the next day, **When** the job runs again, **Then** no duplicate reminder is sent.
3. **Given** a document already "In review", **When** the job runs, **Then** no reminder is sent (renewal already in progress).

---

### Edge Cases

- **Verified value protection**: a new submission must never overwrite the verified file/expiry until approval — approval is the only promotion path.
- **One pending per type**: submitting again while a submission is "In review" either replaces the pending submission or is blocked (open question D7) — never creates two pending rows for one type.
- **Rejected then expired**: a document may be both "Rejected" (last submission) and "Expired" (verified value lapsed); status copy must convey both without contradiction.
- **Orphaned uploads**: a presigned upload that is never confirmed (inspector abandons) must not appear as a submission and must be swept by the existing retention mechanism.
- **Unsupported file**: magic-byte mismatch, zero-byte, or oversize files are refused at confirm time with a specific message.
- **Storage unavailable**: when object storage is not configured/unreachable, the upload surface shows the same "file storage unavailable" fallback F10 uses, and the read-only status still renders.
- **Expiry on a document with no file** (e.g. ABN as a data field, if in scope): handled as data, not a file submission.
- **Inspector deactivated** mid-review: a pending submission for a deactivated inspector is excluded from the active review queue.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST let an authenticated inspector submit a file for a supported document type, online only, via the existing secure upload pipeline (request an upload target → upload the bytes → confirm), with server-side validation of file type (content sniff, not just extension) and size.
- **FR-002**: On confirmed submission, the system MUST record the submission in a **pending** state ("In review") **separately** from the inspector's verified document value, so the verified value and its expiry are never modified by the act of submitting.
- **FR-003**: The inspector MUST provide (or the system MUST capture) the document's **expiry/validity date** at submission for document types that expire.
- **FR-004**: The system MUST support a submission lifecycle of **submitted → in review → approved** or **→ rejected**, with re-submission allowed after rejection and before/at expiry.
- **FR-005**: Only **AM or OP** users MUST be able to review (approve/reject) submissions; all other roles MUST be denied. On **approve**, the pending file + expiry MUST become the verified value and the pending slot MUST be cleared; on **reject**, the verified value MUST be unchanged and a **rejection reason** MUST be recorded and shown to the inspector.
- **FR-006**: Review actions MUST be safe against concurrent/duplicate processing (no double promotion), and MUST be recorded in the audit trail (who, when, which document, decision, reason).
- **FR-007**: The system MUST present, per document type, a status the inspector can understand: On file, In review, Rejected (+reason), Expired, Expiring soon (with the date).
- **FR-008**: The system MUST allow at most **one pending submission per document type per inspector** at a time.
- **FR-009**: The system MUST run a scheduled reminder that, for each verified document expiring within the reminder window (default **30 days**), produces exactly one reminder per document per expiry cycle, suppressed when a renewal is already in review, and not repeated daily.
- **FR-010**: The inspector Documents screen MUST remain usable offline/when storage is unavailable, showing the current read-only status and the existing "managed by your operations team" fallback, with **no** offline upload queue and **no** cached files.
- **FR-011**: The ops review surface MUST be **additive** — a new screen/section — and MUST NOT modify or sit inside the existing web/admin dashboards.
- **FR-012**: The system MUST expose, to AM/OP, a list of inspectors with pending submissions (a review queue) and the detail needed to decide (type, file, declared expiry, submitter, timestamps).
- **FR-013**: Document files MUST be stored privately and retrievable by AM/OP (and by the submitting inspector for their own files) via short-lived signed access only; raw object keys MUST NOT be exposed to clients.
- **FR-014**: `[NEEDS CLARIFICATION: exact set of inspector-uploadable document types for v1 — Insurance + Police Check only (match today's screen), or also ABN/other? See brainstorm D1]`.
- **FR-015**: `[NEEDS CLARIFICATION: whether the inspector may self-submit/edit ABN and other non-file data fields through this flow, or whether v1 is files-only and ABN stays ops-managed. See brainstorm D2]`.
- **FR-016**: `[NEEDS CLARIFICATION: who receives the 30-day expiry reminder and through which channel — inspector only, ops only, or both; email/SMS/push/in-app. See brainstorm D6]`.

### Key Entities *(include if feature involves data)*

- **Inspector verified document** (already exists): the current, approved value for a document type — the file reference, the expiry date, and supporting metadata. This is the value operations and the rest of the platform trust. It is read-only to the inspector and only changed by an approved review.
- **Document submission (pending)**: an inspector's proposed new value for one document type — the uploaded file reference, the declared expiry, the submitter, timestamps, lifecycle state (in review / approved / rejected), and (when rejected) the reason. Kept separate from the verified value; cleared on approve.
- **Review decision / audit record**: who reviewed, when, the decision, and the reason, linked to the submission and the inspector; feeds the audit trail.
- **Document type**: the catalogue of what can be submitted (e.g. Insurance, Police Check), each flagged as file-bearing and/or expiry-bearing. (Scope of the catalogue is open question D1.)

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An inspector can submit a document and reach the "In review" state in under 2 minutes, in a single sitting, without contacting operations.
- **SC-002**: In 100% of submissions, the inspector's verified document value and expiry are unchanged until an AM/OP approves — no submission ever silently overwrites a verified value.
- **SC-003**: An AM/OP can locate and decide a pending submission (approve or reject-with-reason) from the review queue in under 1 minute per item.
- **SC-004**: 100% of verified documents expiring within the reminder window generate exactly one timely reminder per expiry cycle, with zero duplicate reminders and zero reminders for documents already being renewed.
- **SC-005**: The Documents screen renders a correct, non-misleading status (On file / In review / Rejected / Expired / Expiring soon) in 100% of states, and remains readable offline.
- **SC-006**: The feature adds zero regressions to and zero UI changes inside the existing web/admin dashboards (the review surface is entirely additive).

## Assumptions

- **Reuse of the F10 upload pipeline**: submissions reuse the existing presign → PUT → confirm flow, the private `inspection-assets` bucket, the magic-byte content check, and the existing retention sweep for unconfirmed/abandoned uploads. No new bucket.
- **Expand-only data model**: the inspector already stores verified document values (insurance/police-check file key, expiry, metadata; ABN; DOB). New pending-submission storage is additive; no destructive migration; verified columns are not repurposed.
- **Online-only upload**: consistent with F10 — no offline queue, no service-worker file cache. The existing read-only copy is the offline/unavailable fallback.
- **AM/OP are the reviewers** and the review surface is a new additive web screen; existing dashboards are untouched.
- **Default reminder window is 30 days** before expiry; the exact channel/audience is an open question (D6).
- **Default document scope mirrors today's screen** (Insurance, Police Check) unless Pedro widens it (D1); ABN self-edit is out of v1 unless ratified (D2).
- **The reminder job runs on the platform schedule** (Sydney), alongside existing inspector jobs, and is registered in both worker test sites.
- **Audit**: review decisions are sensitive operations and are audited like other inspector/financial state changes.

## Dependencies

- Existing inspector profile/`me` read used by the Documents screen.
- Existing F10 property-file storage pipeline (presign/confirm/sign, magic-byte helper, retention worker).
- Existing notification channels (email/SMS/push/in-app) for the reminder — exact one is D6.
- Existing audit trail for sensitive operations.

## Out of scope (v1)

- Any change to existing web/admin dashboards.
- Offline upload / queued submission.
- Document OCR, automatic expiry extraction, or third-party verification integrations.
- Bulk review / bulk approve (single-item review is the MVP; bulk is a later candidate).
- Inspector-visible document history beyond the current status + last rejection reason (full version history is a later candidate — see D8).
