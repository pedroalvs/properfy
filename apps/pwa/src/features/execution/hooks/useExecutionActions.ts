import { useCallback, useRef, useState } from 'react';
import type { StartInspectionResponse } from '@properfy/shared';
import { useEffectiveTimezone } from '@/hooks/useEffectiveTimezone';
import { useSnackbar } from '@/hooks/useSnackbar';
import { vibrateTap } from '@/lib/haptics';
import { useLocalExecutionState } from './useLocalExecutionState';
import { useStartInspection } from './useStartInspection';
import { useFinishInspection } from './useFinishInspection';
import { useDeclareReportSyncPending } from '@/features/report-sync/hooks/useReportSync';
import type { CapturedLocation } from '../types';

export type FinishConfirmStep = 'SUMMARY' | 'SYNC' | 'PAST_TIME' | null;

const OFFLINE_CHECKOUT_MESSAGE =
  "You're offline. Check-out saved and will sync automatically.";

interface SubmitOptions {
  /**
   * The inspector answered "No" to the sync question (#8 Onda D): finish the job
   * AND declare its external report "awaiting sync". Only attempted on an online
   * finish — a queued (offline) finish skips it (the flag is set from the detail
   * later), and a declare failure never undoes the completed job.
   */
  declareReportSyncPending?: boolean;
}

/** 24h HH:mm in the given timezone — matches the "Checked in at …" toast. */
function formatCheckoutTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-AU', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).format(new Date(iso));
}

export interface CheckOutContext {
  /**
   * The job has at least one app in its "Apps" tab (an effective app credential)
   * the inspector may need to sync first (#8).
   */
  hasSyncableApp: boolean;
  /** The scheduled window has already ended (needs a past-time confirmation). */
  isPastScheduledEnd: boolean;
}

/**
 * The execution flow (check-in → check-out → finish) extracted from `ExecutionPage`
 * so the schedule card can drive the exact same IndexedDB `ExecutionState`. Two
 * independent writers of that state would drift; this hook is the single owner.
 *
 * `ExecutionPage` keeps its visible behaviour: PreStart → IN_PROGRESS → (proceed)
 * FINISHING → confirm steps → SUBMITTING → DONE/ERROR. The card uses `checkIn`
 * and `requestCheckOut` directly (two taps, D5) and renders the confirm modals
 * from `confirmStep`.
 */
export function useExecutionActions(appointmentId: string) {
  const { state, updateState, clearState, isRestored } = useLocalExecutionState(appointmentId);
  const startMutation = useStartInspection();
  const finishMutation = useFinishInspection();
  const declareReportSyncMutation = useDeclareReportSyncPending();
  const timeZone = useEffectiveTimezone();
  const { showSuccess, showInfo } = useSnackbar();
  const [confirmStep, setConfirmStep] = useState<FinishConfirmStep>(null);
  const pendingRef = useRef<{
    location: CapturedLocation;
    ctx: CheckOutContext;
    declareReportSyncPending: boolean;
  } | null>(null);

  // Check-in. Writes IN_PROGRESS only on success — a rejected check-in (e.g. a
  // 422 GEOFENCE_OUT_OF_RADIUS under BLOCK) leaves no local draft and the error
  // propagates so the caller can surface the server message.
  const checkIn = useCallback(
    async (location: CapturedLocation): Promise<StartInspectionResponse> => {
      const result = await startMutation.mutateAsync({ appointmentId, location });
      updateState({ phase: 'IN_PROGRESS', startLocation: location, startedAt: location.capturedAt });
      // Haptic confirmation (#34). The check-in *toast* stays with the caller
      // (AppointmentActionBar) because it also decides the out-of-radius warning.
      vibrateTap();
      return result.data;
    },
    [appointmentId, startMutation, updateState],
  );

  const submit = useCallback(
    async (location: CapturedLocation, options?: SubmitOptions) => {
      const declareReportSyncPending = options?.declareReportSyncPending ?? false;
      updateState({ phase: 'SUBMITTING', finishLocation: location });
      try {
        const result = await finishMutation.mutateAsync({ appointmentId, location });
        updateState({ phase: 'DONE', pendingSync: result.queued, errorMessage: null });
        // Honest feedback (#34): online confirms the time; offline/queued never
        // claims a server time — it only promises a later sync.
        vibrateTap();
        if (result.queued) {
          // The declare write is online-only and requires the job to be DONE on
          // the server; a queued finish isn't yet, so we skip it (#8). The
          // inspector sets "awaiting sync" from the detail once back online.
          showInfo(OFFLINE_CHECKOUT_MESSAGE);
          return;
        }
        const checkedOut = `Checked out at ${formatCheckoutTime(location.capturedAt, timeZone)}`;
        if (!declareReportSyncPending) {
          showSuccess(checkedOut);
          return;
        }
        // "No" at the sync question (#8): the job is already DONE — now flag its
        // external report "awaiting sync". A failure here must NOT undo the
        // completed job; the inspector can still set the flag from the detail.
        try {
          await declareReportSyncMutation.mutateAsync(appointmentId);
          showSuccess(`${checkedOut}. We'll remind you to sync the report.`);
        } catch {
          showInfo(
            `${checkedOut}. Couldn't flag it as awaiting sync — you can do that from the job detail.`,
          );
        }
      } catch (err) {
        updateState({
          phase: 'ERROR',
          pendingSync: false,
          errorMessage: err instanceof Error ? err.message : 'Submission failed',
        });
      }
    },
    [appointmentId, finishMutation, declareReportSyncMutation, updateState, showSuccess, showInfo, timeZone],
  );

  // Advance a pending check-out through the remaining gates: the external-app
  // SYNC question first, then the past-window confirm, else submit the finish.
  // Shared by the direct path (requestCheckOut without a summary) and the #15
  // summary confirm, so the gate order lives in one place.
  const proceedCheckOut = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    if (pending.ctx.hasSyncableApp) {
      setConfirmStep('SYNC');
      return;
    }
    if (pending.ctx.isPastScheduledEnd) {
      setConfirmStep('PAST_TIME');
      return;
    }
    setConfirmStep(null);
    pendingRef.current = null;
    submit(pending.location);
  }, [submit]);

  // Request check-out. Moves IN_PROGRESS → FINISHING (the card comes straight
  // from IN_PROGRESS; ExecutionPage is already FINISHING), records the pending
  // finish, then either shows the #15 summary confirm first (opt-in: the card
  // passes `confirmSummary` so a bare check-out is never a silent submit; the
  // /execution wizard does NOT, since its FinishingPanel is already the confirm
  // screen) or proceeds straight through the SYNC/PAST_TIME gates.
  const requestCheckOut = useCallback(
    (location: CapturedLocation, ctx: CheckOutContext, opts?: { confirmSummary?: boolean }) => {
      updateState((prev) => (prev.phase === 'IN_PROGRESS' ? { ...prev, phase: 'FINISHING' } : prev));
      pendingRef.current = { location, ctx, declareReportSyncPending: false };
      if (opts?.confirmSummary) {
        setConfirmStep('SUMMARY');
        return;
      }
      proceedCheckOut();
    },
    [proceedCheckOut, updateState],
  );

  // Confirming the #15 summary advances through the same remaining gates.
  const confirmSummary = proceedCheckOut;

  // "Yes, it's synced" — finish normally (unchanged). A past-time job still
  // chains into the past-time confirmation first.
  const confirmSync = useCallback(() => {
    const pending = pendingRef.current;
    if (pending?.ctx.isPastScheduledEnd) {
      setConfirmStep('PAST_TIME');
      return;
    }
    setConfirmStep(null);
    pendingRef.current = null;
    if (pending) submit(pending.location, { declareReportSyncPending: false });
  }, [submit]);

  // "No — complete & remind me" (#8 Onda D, FR-001): finish the job AND declare
  // "awaiting sync". No longer blocks completion. A past-time job still chains
  // into the past-time confirmation first, carrying the declare intent.
  const declineSync = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) {
      setConfirmStep(null);
      return;
    }
    pending.declareReportSyncPending = true;
    if (pending.ctx.isPastScheduledEnd) {
      setConfirmStep('PAST_TIME');
      return;
    }
    setConfirmStep(null);
    pendingRef.current = null;
    submit(pending.location, { declareReportSyncPending: true });
  }, [submit]);

  const confirmPastTime = useCallback(() => {
    const pending = pendingRef.current;
    setConfirmStep(null);
    pendingRef.current = null;
    if (pending) {
      submit(pending.location, { declareReportSyncPending: pending.declareReportSyncPending });
    }
  }, [submit]);

  const cancelConfirm = useCallback(() => {
    setConfirmStep(null);
    pendingRef.current = null;
  }, []);

  const proceedToFinish = useCallback(() => {
    updateState({ phase: 'FINISHING' });
  }, [updateState]);

  const retry = useCallback(() => {
    if (state.finishLocation) submit(state.finishLocation);
  }, [state.finishLocation, submit]);

  return {
    state,
    updateState,
    clearState,
    isRestored,
    checkIn,
    proceedToFinish,
    requestCheckOut,
    submit,
    retry,
    confirmStep,
    confirmSummary,
    confirmSync,
    declineSync,
    confirmPastTime,
    cancelConfirm,
    isStarting: startMutation.isPending,
    isSubmitting: finishMutation.isPending,
  };
}
