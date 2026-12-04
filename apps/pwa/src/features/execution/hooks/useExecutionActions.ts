import { useCallback, useRef, useState } from 'react';
import type { StartInspectionResponse } from '@properfy/shared';
import { useEffectiveTimezone } from '@/hooks/useEffectiveTimezone';
import { useSnackbar } from '@/hooks/useSnackbar';
import { vibrateTap } from '@/lib/haptics';
import { useLocalExecutionState } from './useLocalExecutionState';
import { useStartInspection } from './useStartInspection';
import { useFinishInspection } from './useFinishInspection';
import type { CapturedLocation } from '../types';

export type FinishConfirmStep = 'SUMMARY' | 'SYNC' | 'PAST_TIME' | null;

const OFFLINE_CHECKOUT_MESSAGE =
  "You're offline. Check-out saved and will sync automatically.";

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
  /** The appointment has a linked inspection app the inspector must sync first. */
  hasInspectionAppLink: boolean;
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
  const timeZone = useEffectiveTimezone();
  const { showSuccess, showInfo } = useSnackbar();
  const [confirmStep, setConfirmStep] = useState<FinishConfirmStep>(null);
  const pendingRef = useRef<{ location: CapturedLocation; ctx: CheckOutContext } | null>(null);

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
    async (location: CapturedLocation) => {
      updateState({ phase: 'SUBMITTING', finishLocation: location });
      try {
        const result = await finishMutation.mutateAsync({ appointmentId, location });
        updateState({ phase: 'DONE', pendingSync: result.queued, errorMessage: null });
        // Honest feedback (#34): online confirms the time; offline/queued never
        // claims a server time — it only promises a later sync.
        vibrateTap();
        if (result.queued) {
          showInfo(OFFLINE_CHECKOUT_MESSAGE);
        } else {
          showSuccess(`Checked out at ${formatCheckoutTime(location.capturedAt, timeZone)}`);
        }
      } catch (err) {
        updateState({
          phase: 'ERROR',
          pendingSync: false,
          errorMessage: err instanceof Error ? err.message : 'Submission failed',
        });
      }
    },
    [appointmentId, finishMutation, updateState, showSuccess, showInfo, timeZone],
  );

  // Advance a pending check-out through the remaining gates: the external-app
  // SYNC question first, then the past-window confirm, else submit the finish.
  // Shared by the direct path (requestCheckOut without a summary) and the #15
  // summary confirm, so the gate order lives in one place.
  const proceedCheckOut = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    if (pending.ctx.hasInspectionAppLink) {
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
      pendingRef.current = { location, ctx };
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

  const confirmSync = useCallback(() => {
    const pending = pendingRef.current;
    if (pending?.ctx.isPastScheduledEnd) {
      setConfirmStep('PAST_TIME');
      return;
    }
    setConfirmStep(null);
    pendingRef.current = null;
    if (pending) submit(pending.location);
  }, [submit]);

  const confirmPastTime = useCallback(() => {
    const pending = pendingRef.current;
    setConfirmStep(null);
    pendingRef.current = null;
    if (pending) submit(pending.location);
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
    confirmPastTime,
    cancelConfirm,
    isStarting: startMutation.isPending,
    isSubmitting: finishMutation.isPending,
  };
}
