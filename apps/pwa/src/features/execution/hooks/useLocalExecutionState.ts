import { useState, useEffect, useCallback, useRef } from 'react';
import { saveExecutionState, getExecutionState, clearExecutionState } from '../lib/indexeddb';
import { subscribeExecutionStateChange } from '../lib/execution-state-events';
import type { ExecutionState } from '../types';

const DEFAULT_STATE: Omit<ExecutionState, 'appointmentId'> = {
  phase: 'PRE_START',
  pendingSync: false,
  startLocation: null,
  finishLocation: null,
  startedAt: null,
  errorMessage: null,
  lastSavedAt: null,
};

export function useLocalExecutionState(appointmentId: string) {
  const [state, setState] = useState<ExecutionState>({
    ...DEFAULT_STATE,
    appointmentId,
  });
  const [isRestored, setIsRestored] = useState(false);
  // Only a genuine updateState() should persist. Restore and clearState also
  // commit new `state`, and persisting those from the effect would (a) resurrect
  // a row clearState just deleted and (b) write a DEFAULT row on fresh mount.
  const shouldPersistRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    // Clearing isRestored first means a consumer never reads the previous
    // appointment's state as if it were this one's while the row loads.
    setIsRestored(false);
    getExecutionState(appointmentId)
      .then((saved) => {
        if (cancelled) return;
        // Always commit the restored (or default) state, keyed by appointmentId:
        // when the id changes to one with no saved row — the Today screen reuses
        // the single Next card in place as the route advances to the next stop —
        // the state must reset to the default, not keep the previous stop's row.
        // A restore must never be written back out by the persist effect.
        shouldPersistRef.current = false;
        setState(saved ?? { ...DEFAULT_STATE, appointmentId });
        setIsRestored(true);
      })
      .catch(() => {
        // IndexedDB may be unavailable (private mode, blocked storage, or a
        // non-PWA test/runtime). Degrade to the default state rather than leaving
        // an unhandled rejection; the inspector can still start fresh.
        if (cancelled) return;
        shouldPersistRef.current = false;
        setState({ ...DEFAULT_STATE, appointmentId });
        setIsRestored(true);
      });
    return () => {
      cancelled = true;
    };
  }, [appointmentId]);

  // Re-read when an *external* mutator changes this appointment's row (e.g. the
  // offline queue clearing a permanently-failed check-in, or a "Can't do" purge).
  // Without this a mounted card keeps a stale IN_PROGRESS in memory and stays on
  // "Check out". A re-read that finds no row resets to the default (→ "Check in").
  // This never fights the hook's own writes: those don't emit.
  useEffect(() => {
    return subscribeExecutionStateChange(appointmentId, () => {
      getExecutionState(appointmentId)
        .then((saved) => {
          shouldPersistRef.current = false;
          setState(saved ?? { ...DEFAULT_STATE, appointmentId });
        })
        .catch(() => {
          shouldPersistRef.current = false;
          setState({ ...DEFAULT_STATE, appointmentId });
        });
    });
  }, [appointmentId]);

  // Persist from an effect keyed on the committed `state`, not from inside the
  // `setState` updater — React (StrictMode in particular) can invoke an updater
  // function more than once per commit, which would double-write to IndexedDB.
  // The ref gate ensures we persist exactly the state changes updateState made,
  // never a restore or a clear.
  useEffect(() => {
    if (!isRestored || !shouldPersistRef.current) return;
    shouldPersistRef.current = false;
    // Stamp the save time on write. This hook is the single persister of the
    // execution state (the old `useAutoSave` interval was removed), so it also
    // owns `lastSavedAt` now.
    saveExecutionState(appointmentId, { ...state, lastSavedAt: new Date().toISOString() });
  }, [appointmentId, isRestored, state]);

  const updateState = useCallback(
    (updater: Partial<ExecutionState> | ((prev: ExecutionState) => ExecutionState)) => {
      shouldPersistRef.current = true;
      setState((prev) => (typeof updater === 'function' ? updater(prev) : { ...prev, ...updater }));
    },
    [],
  );

  const clearState = useCallback(() => {
    // Ensure the DEFAULT commit below is not persisted back by the effect.
    shouldPersistRef.current = false;
    clearExecutionState(appointmentId);
    setState({ ...DEFAULT_STATE, appointmentId });
  }, [appointmentId]);

  return { state, updateState, clearState, isRestored };
}
