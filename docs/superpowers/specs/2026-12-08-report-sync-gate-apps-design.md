# Report-sync "awaiting sync" gate → the appointment's Apps tab

**Date:** 2026-12-08
**Type:** Small change (bug fix) — #8 report-sync follow-up
**Status:** Approved (Pedro chose Option B)

## Intent & why

The #8 "did you sync the report?" feature shows a `SyncConfirmModal` at check-out
asking the inspector whether they synced the inspection report into the client's
external system, and lets them finish-and-flag ("No — complete & remind me").

The modal never appeared in testing. Root cause (confirmed via systematic
debugging): the gate was wired to an **agency-level** key,
`tenants.settings_json.inspectionAppLink` — a field that has **no UI to set it**,
is not in `tenantSettingsSchema`, and is not seeded (a known gap inherited from
spec 008). So in practice no agency ever had it, and the modal was dead.

Meanwhile the product already has the right signal: the appointment's **"Apps"
tab** (`AppCredential` / `AppointmentAppCredential`, surfaced by
`findEffectiveForAppointment` = appointment-linked apps + agency default apps).
When a job has an app there, that *is* the external system to sync to.

This was a deviation from what the client asked. The fix re-points the gate at
the Apps tab.

## Goals

- The check-out sync question fires **iff** the appointment has ≥ 1 effective app
  in its "Apps" tab — the exact same source `AppsSection` renders, so the modal
  and the tab can never disagree.
- Backend `DeclareReportSyncPendingUseCase` rejects (`REPORT_SYNC_NOT_APPLICABLE`)
  when the job has no effective app, so the API matches the UI gate.

## Non-goals / anti-goals

- **Not** building a UI for the orphaned agency `inspectionAppLink` — it is
  abandoned, not resurrected.
- No change to the report-sync tracked-state lifecycle, the banner, the Today
  line, the ops list, or the stuck-alert sweep (#8 PR 1/2/3) — only the *gate*.
- No contract / `api-types` change (`apps` is already on
  `inspectorAppointmentDetailResponseSchema`).

## Constraints

- Clean Architecture: the gate is a use-case decision; the use case depends on a
  repository port, not on Prisma.
- Multi-tenant: `findEffectiveForAppointment(appointmentId, tenantId, branchId)`
  already scopes by tenant + branch.

## Approaches considered

1. **Any linked `AppointmentAppCredential` only** — ignores agency-default apps,
   so the modal would miss jobs whose only app is an agency default (which the
   Apps tab *does* show). Rejected: modal and tab would diverge.
2. **Effective apps = linked + agency defaults (`findEffectiveForAppointment`).**
   Chosen (Option B). Reuses the exact query the "Apps" tab renders, so the two
   never diverge, and adds no new repository method.

## The change (as decided)

- **Backend** `declare-report-sync-pending.use-case.ts`: swap the `tenantRepo` +
  `hasInspectionAppLink(settingsJson)` gate for
  `appCredentialRepo.findEffectiveForAppointment(appointment.id, tenantId,
  branchId).length > 0`. Container wiring swaps `tenantRepo` → `appCredentialRepo`.
  The now-orphaned `inspection-app-link.ts` helper is deleted.
- **PWA**: rename `CheckOutContext.hasInspectionAppLink` → `hasSyncableApp` and
  derive it from `appointment.apps.length > 0` in both callers (`ExecutionPage`
  from the mapped detail; `AppointmentActionBar` from the fetched detail's
  `apps`). The `SyncConfirmModal` gate in `useExecutionActions` is unchanged
  beyond the rename.

## Left to the builder

Nothing open — the above is the whole change. Verified by the existing backend
use-case unit test (gate now asserts on effective apps), the PWA
`useExecutionActions` + `ExecutionPage` tests, and the `execution-finish` E2E
(now drives the modal via `apps`).
