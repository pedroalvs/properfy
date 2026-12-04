import { renderHook, act, waitFor } from '@testing-library/react';
import { ApiError } from '@properfy/shared';
import { useExecutionActions } from '../useExecutionActions';
import type { CapturedLocation, ExecutionState } from '../../types';

const mockStartMutateAsync = vi.fn();
const mockFinishMutateAsync = vi.fn();
const mockDeclareReportSyncMutateAsync = vi.fn();
const mockUpdateState = vi.fn();
const mockClearState = vi.fn();
let mockState: ExecutionState;

vi.mock('../useLocalExecutionState', () => ({
  useLocalExecutionState: () => ({
    state: mockState,
    updateState: mockUpdateState,
    clearState: mockClearState,
    isRestored: true,
  }),
}));
vi.mock('../useStartInspection', () => ({
  useStartInspection: () => ({ mutateAsync: mockStartMutateAsync, isPending: false }),
}));
vi.mock('../useFinishInspection', () => ({
  useFinishInspection: () => ({ mutateAsync: mockFinishMutateAsync, isPending: false }),
}));
vi.mock('@/features/report-sync/hooks/useReportSync', () => ({
  useDeclareReportSyncPending: () => ({ mutateAsync: mockDeclareReportSyncMutateAsync, isPending: false }),
}));

const mockShowSuccess = vi.fn();
const mockShowInfo = vi.fn();
vi.mock('@/hooks/useSnackbar', () => ({
  useSnackbar: () => ({
    showSuccess: mockShowSuccess,
    showInfo: mockShowInfo,
    showError: vi.fn(),
    showWarning: vi.fn(),
  }),
}));
vi.mock('@/hooks/useEffectiveTimezone', () => ({
  useEffectiveTimezone: () => 'Australia/Sydney',
}));

const mockVibrate = vi.fn();

const location: CapturedLocation = {
  latitude: -33.8688,
  longitude: 151.2093,
  accuracy: 10,
  capturedAt: '2026-11-03T09:41:00.000+11:00',
};

function baseState(phase: ExecutionState['phase']): ExecutionState {
  return {
    appointmentId: 'apt-1',
    phase,
    pendingSync: false,
    startLocation: null,
    finishLocation: null,
    startedAt: null,
    errorMessage: null,
    lastSavedAt: null,
  };
}

describe('useExecutionActions', () => {
  beforeEach(() => {
    mockStartMutateAsync.mockReset();
    mockFinishMutateAsync.mockReset();
    mockDeclareReportSyncMutateAsync.mockReset().mockResolvedValue(undefined);
    mockUpdateState.mockReset();
    mockClearState.mockReset();
    mockShowSuccess.mockReset();
    mockShowInfo.mockReset();
    mockVibrate.mockReset();
    (navigator as unknown as { vibrate: unknown }).vibrate = mockVibrate;
    mockState = baseState('PRE_START');
  });

  afterEach(() => {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  });

  it('checkIn starts the inspection, writes IN_PROGRESS and returns the server response', async () => {
    mockStartMutateAsync.mockResolvedValue({
      data: { outOfRadius: true, geofence: { mode: 'FLAG', radiusMeters: 300 }, geolocationDistanceMeters: 640 },
    });

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    let response: unknown;
    await act(async () => {
      response = await result.current.checkIn(location);
    });

    expect(mockStartMutateAsync).toHaveBeenCalledWith({ appointmentId: 'apt-1', location });
    expect(mockUpdateState).toHaveBeenCalledWith({
      phase: 'IN_PROGRESS',
      startLocation: location,
      startedAt: location.capturedAt,
    });
    expect(response).toMatchObject({ outOfRadius: true, geolocationDistanceMeters: 640 });
    // Haptic confirmation on a successful check-in (#34); the toast stays with the caller.
    expect(mockVibrate).toHaveBeenCalledTimes(1);
  });

  it('does not write local state when check-in is rejected (422 geofence) and rethrows', async () => {
    const err = new ApiError(422, 'You are 640 m from the property.', 'GEOFENCE_OUT_OF_RADIUS');
    mockStartMutateAsync.mockRejectedValue(err);

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    await expect(
      act(async () => {
        await result.current.checkIn(location);
      }),
    ).rejects.toBe(err);

    expect(mockUpdateState).not.toHaveBeenCalled();
  });

  it('requestCheckOut with an app link asks for SYNC, then finishes on confirm', async () => {
    mockState = baseState('IN_PROGRESS');
    mockFinishMutateAsync.mockResolvedValue({ queued: false });

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    act(() => {
      result.current.requestCheckOut(location, { hasInspectionAppLink: true, isPastScheduledEnd: false });
    });
    expect(result.current.confirmStep).toBe('SYNC');
    expect(mockFinishMutateAsync).not.toHaveBeenCalled();

    await act(async () => {
      result.current.confirmSync();
    });

    expect(result.current.confirmStep).toBeNull();
    expect(mockFinishMutateAsync).toHaveBeenCalledWith({ appointmentId: 'apt-1', location });
    await waitFor(() =>
      expect(mockUpdateState).toHaveBeenCalledWith({ phase: 'DONE', pendingSync: false, errorMessage: null }),
    );
  });

  it('requestCheckOut past the window (no link) asks for PAST_TIME, then finishes on confirm', async () => {
    mockState = baseState('IN_PROGRESS');
    mockFinishMutateAsync.mockResolvedValue({ queued: true });

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    act(() => {
      result.current.requestCheckOut(location, { hasInspectionAppLink: false, isPastScheduledEnd: true });
    });
    expect(result.current.confirmStep).toBe('PAST_TIME');

    await act(async () => {
      result.current.confirmPastTime();
    });

    expect(mockFinishMutateAsync).toHaveBeenCalledWith({ appointmentId: 'apt-1', location });
    await waitFor(() =>
      expect(mockUpdateState).toHaveBeenCalledWith({ phase: 'DONE', pendingSync: true, errorMessage: null }),
    );
    // Offline/queued check-out: promise a later sync, never claim a server time.
    await waitFor(() =>
      expect(mockShowInfo).toHaveBeenCalledWith("You're offline. Check-out saved and will sync automatically."),
    );
    expect(mockShowSuccess).not.toHaveBeenCalled();
    expect(mockVibrate).toHaveBeenCalled();
  });

  it('requestCheckOut with no link and within the window finishes directly', async () => {
    mockState = baseState('IN_PROGRESS');
    mockFinishMutateAsync.mockResolvedValue({ queued: false });

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    await act(async () => {
      result.current.requestCheckOut(location, { hasInspectionAppLink: false, isPastScheduledEnd: false });
    });

    expect(result.current.confirmStep).toBeNull();
    expect(mockFinishMutateAsync).toHaveBeenCalledWith({ appointmentId: 'apt-1', location });
    await waitFor(() =>
      expect(mockUpdateState).toHaveBeenCalledWith({ phase: 'DONE', pendingSync: false, errorMessage: null }),
    );
    // Online check-out: confirm the time + haptic; never the offline message.
    await waitFor(() => expect(mockShowSuccess).toHaveBeenCalledWith('Checked out at 09:41'));
    expect(mockShowInfo).not.toHaveBeenCalled();
    expect(mockVibrate).toHaveBeenCalled();
  });

  it('moves to ERROR with the message when finish fails', async () => {
    mockState = baseState('IN_PROGRESS');
    mockFinishMutateAsync.mockRejectedValue(new ApiError(500, 'Submission failed', 'INTERNAL'));

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    await act(async () => {
      result.current.requestCheckOut(location, { hasInspectionAppLink: false, isPastScheduledEnd: false });
    });

    await waitFor(() =>
      expect(mockUpdateState).toHaveBeenCalledWith(
        expect.objectContaining({ phase: 'ERROR', errorMessage: 'Submission failed' }),
      ),
    );
  });

  it('declineSync finishes the job (online) AND declares the report awaiting sync (#8)', async () => {
    mockState = baseState('IN_PROGRESS');
    mockFinishMutateAsync.mockResolvedValue({ queued: false });

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    act(() => {
      result.current.requestCheckOut(location, { hasInspectionAppLink: true, isPastScheduledEnd: false });
    });
    expect(result.current.confirmStep).toBe('SYNC');

    await act(async () => {
      result.current.declineSync();
    });

    // The job still completes (no longer blocked) ...
    expect(result.current.confirmStep).toBeNull();
    expect(mockFinishMutateAsync).toHaveBeenCalledWith({ appointmentId: 'apt-1', location });
    await waitFor(() =>
      expect(mockUpdateState).toHaveBeenCalledWith({ phase: 'DONE', pendingSync: false, errorMessage: null }),
    );
    // ... and the report is flagged awaiting sync, with the combined toast.
    await waitFor(() => expect(mockDeclareReportSyncMutateAsync).toHaveBeenCalledWith('apt-1'));
    await waitFor(() =>
      expect(mockShowSuccess).toHaveBeenCalledWith(
        "Checked out at 09:41. We'll remind you to sync the report.",
      ),
    );
  });

  it('declineSync offline (queued finish) skips the declare and only promises a later sync', async () => {
    mockState = baseState('IN_PROGRESS');
    mockFinishMutateAsync.mockResolvedValue({ queued: true });

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    act(() => {
      result.current.requestCheckOut(location, { hasInspectionAppLink: true, isPastScheduledEnd: false });
    });

    await act(async () => {
      result.current.declineSync();
    });

    await waitFor(() =>
      expect(mockUpdateState).toHaveBeenCalledWith({ phase: 'DONE', pendingSync: true, errorMessage: null }),
    );
    // Declare is online-only and requires a DONE-on-server job; a queued finish skips it.
    expect(mockDeclareReportSyncMutateAsync).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(mockShowInfo).toHaveBeenCalledWith("You're offline. Check-out saved and will sync automatically."),
    );
  });

  it('declineSync past the window chains into PAST_TIME, then declares on confirm', async () => {
    mockState = baseState('IN_PROGRESS');
    mockFinishMutateAsync.mockResolvedValue({ queued: false });

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    act(() => {
      result.current.requestCheckOut(location, { hasInspectionAppLink: true, isPastScheduledEnd: true });
    });
    expect(result.current.confirmStep).toBe('SYNC');

    act(() => {
      result.current.declineSync();
    });
    // Still gated by the past-time confirmation; nothing finished yet.
    expect(result.current.confirmStep).toBe('PAST_TIME');
    expect(mockFinishMutateAsync).not.toHaveBeenCalled();

    await act(async () => {
      result.current.confirmPastTime();
    });

    expect(mockFinishMutateAsync).toHaveBeenCalledWith({ appointmentId: 'apt-1', location });
    await waitFor(() => expect(mockDeclareReportSyncMutateAsync).toHaveBeenCalledWith('apt-1'));
  });

  it('declineSync keeps the job DONE when the declare fails (set from the detail later)', async () => {
    mockState = baseState('IN_PROGRESS');
    mockFinishMutateAsync.mockResolvedValue({ queued: false });
    mockDeclareReportSyncMutateAsync.mockRejectedValue(new ApiError(500, 'nope', 'INTERNAL'));

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    act(() => {
      result.current.requestCheckOut(location, { hasInspectionAppLink: true, isPastScheduledEnd: false });
    });

    await act(async () => {
      result.current.declineSync();
    });

    // The finish stands — the job reaches DONE regardless of the declare failing.
    await waitFor(() =>
      expect(mockUpdateState).toHaveBeenCalledWith({ phase: 'DONE', pendingSync: false, errorMessage: null }),
    );
    // No ERROR phase; a graceful info toast tells the inspector to flag it from the detail.
    expect(mockUpdateState).not.toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'ERROR' }),
    );
    await waitFor(() =>
      expect(mockShowInfo).toHaveBeenCalledWith(
        "Checked out at 09:41. Couldn't flag it as awaiting sync — you can do that from the job detail.",
      ),
    );
  });

  it('cancelConfirm clears the pending confirmation without finishing', () => {
    mockState = baseState('IN_PROGRESS');
    const { result } = renderHook(() => useExecutionActions('apt-1'));

    act(() => {
      result.current.requestCheckOut(location, { hasInspectionAppLink: true, isPastScheduledEnd: false });
    });
    expect(result.current.confirmStep).toBe('SYNC');

    act(() => {
      result.current.cancelConfirm();
    });

    expect(result.current.confirmStep).toBeNull();
    expect(mockFinishMutateAsync).not.toHaveBeenCalled();
  });

  // #15 — universal check-out summary confirm, opt-in per caller. The card opts in
  // (a bare check-out would otherwise submit silently); the /execution wizard does
  // NOT (its FinishingPanel already is the confirm screen), so the summary must not
  // be forced into requestCheckOut. Omitting `opts` keeps the pre-#15 behaviour.
  it('requestCheckOut with confirmSummary shows SUMMARY first, then finishes directly on confirm (no link, within window)', async () => {
    mockState = baseState('IN_PROGRESS');
    mockFinishMutateAsync.mockResolvedValue({ queued: false });

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    act(() => {
      result.current.requestCheckOut(
        location,
        { hasInspectionAppLink: false, isPastScheduledEnd: false },
        { confirmSummary: true },
      );
    });
    expect(result.current.confirmStep).toBe('SUMMARY');
    expect(mockFinishMutateAsync).not.toHaveBeenCalled();

    await act(async () => {
      result.current.confirmSummary();
    });

    expect(result.current.confirmStep).toBeNull();
    expect(mockFinishMutateAsync).toHaveBeenCalledWith({ appointmentId: 'apt-1', location });
  });

  it('requestCheckOut with confirmSummary + app link goes SUMMARY → SYNC → finish', async () => {
    mockState = baseState('IN_PROGRESS');
    mockFinishMutateAsync.mockResolvedValue({ queued: false });

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    act(() => {
      result.current.requestCheckOut(
        location,
        { hasInspectionAppLink: true, isPastScheduledEnd: false },
        { confirmSummary: true },
      );
    });
    expect(result.current.confirmStep).toBe('SUMMARY');

    act(() => {
      result.current.confirmSummary();
    });
    expect(result.current.confirmStep).toBe('SYNC');
    expect(mockFinishMutateAsync).not.toHaveBeenCalled();

    await act(async () => {
      result.current.confirmSync();
    });
    expect(mockFinishMutateAsync).toHaveBeenCalledWith({ appointmentId: 'apt-1', location });
  });

  it('requestCheckOut with confirmSummary past the window goes SUMMARY → PAST_TIME → finish', async () => {
    mockState = baseState('IN_PROGRESS');
    mockFinishMutateAsync.mockResolvedValue({ queued: false });

    const { result } = renderHook(() => useExecutionActions('apt-1'));

    act(() => {
      result.current.requestCheckOut(
        location,
        { hasInspectionAppLink: false, isPastScheduledEnd: true },
        { confirmSummary: true },
      );
    });
    expect(result.current.confirmStep).toBe('SUMMARY');

    act(() => {
      result.current.confirmSummary();
    });
    expect(result.current.confirmStep).toBe('PAST_TIME');
    expect(mockFinishMutateAsync).not.toHaveBeenCalled();

    await act(async () => {
      result.current.confirmPastTime();
    });
    expect(mockFinishMutateAsync).toHaveBeenCalledWith({ appointmentId: 'apt-1', location });
  });

  it('cancelConfirm from SUMMARY clears without finishing', () => {
    mockState = baseState('IN_PROGRESS');
    const { result } = renderHook(() => useExecutionActions('apt-1'));

    act(() => {
      result.current.requestCheckOut(
        location,
        { hasInspectionAppLink: false, isPastScheduledEnd: false },
        { confirmSummary: true },
      );
    });
    expect(result.current.confirmStep).toBe('SUMMARY');

    act(() => {
      result.current.cancelConfirm();
    });

    expect(result.current.confirmStep).toBeNull();
    expect(mockFinishMutateAsync).not.toHaveBeenCalled();
  });
});
