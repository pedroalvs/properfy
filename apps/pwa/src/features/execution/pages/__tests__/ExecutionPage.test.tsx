import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ExecutionPage } from '../ExecutionPage';

vi.mock('@/config/env', () => ({
  env: { apiBaseUrl: 'http://localhost:3000' },
}));

// Rendered without an AuthProvider; pin the effective timezone to Sydney.
vi.mock('@/hooks/useEffectiveTimezone', () => ({
  useEffectiveTimezone: () => 'Australia/Sydney',
}));

const mockUseBlocker = vi.fn(() => ({ state: 'unblocked' as const, reset: vi.fn(), proceed: vi.fn() }));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom') as Record<string, unknown>;
  return {
    ...actual,
    useBlocker: (shouldBlock: boolean) => mockUseBlocker(shouldBlock),
  };
});

vi.mock('@/features/schedule/hooks/useInspectorAppointment', () => ({
  useInspectorAppointment: vi.fn(),
}));

// The DONE panel reads the day plan to surface the next stop (B3). Mock the hook so the
// page never hits the network and each test controls whether a next stop exists.
vi.mock('@/features/today/hooks/useCivilToday', () => ({
  useCivilToday: () => '2026-11-05',
}));

vi.mock('@/features/day-plan/hooks/useDayPlan', () => ({
  useDayPlan: vi.fn(),
}));

vi.mock('../../hooks/useLocalExecutionState', () => ({
  useLocalExecutionState: vi.fn(),
}));

vi.mock('../../hooks/useAutoSave', () => ({
  useAutoSave: vi.fn(),
}));

vi.mock('../../hooks/useStartInspection', () => ({
  useStartInspection: vi.fn(),
}));

vi.mock('../../hooks/useFinishInspection', () => ({
  useFinishInspection: vi.fn(),
}));

// The real useExecutionActions runs here; stub the report-sync declare so the
// "No" check-out path doesn't reach the network (#8 Onda D).
const mockDeclareReportSyncMutateAsync = vi.fn();
vi.mock('@/features/report-sync/hooks/useReportSync', () => ({
  useDeclareReportSyncPending: () => ({
    mutateAsync: mockDeclareReportSyncMutateAsync,
    isPending: false,
  }),
}));

vi.mock('../../components/PreStartPanel', () => ({
  PreStartPanel: ({ onStart }: { onStart: (location: { latitude: number; longitude: number; capturedAt: string }) => void }) => (
    <button
      type="button"
      data-testid="mock-start-button"
      onClick={() =>
        onStart({
          latitude: -33.8688,
          longitude: 151.2093,
          capturedAt: '2026-03-24T10:00:00.000Z',
        })
      }
    >
      Start
    </button>
  ),
}));

vi.mock('../../components/FinishingPanel', () => ({
  FinishingPanel: ({ onSubmit }: { onSubmit: (location: { latitude: number; longitude: number; capturedAt: string; accuracy: number }) => void }) => (
    <button
      type="button"
      data-testid="mock-submit-button"
      onClick={() =>
        onSubmit({
          latitude: -33.8688,
          longitude: 151.2093,
          accuracy: 10,
          capturedAt: '2026-03-24T10:30:00.000Z',
        })
      }
    >
      Submit Inspection
    </button>
  ),
}));

vi.mock('@/hooks/useSnackbar', () => ({
  useSnackbar: vi.fn(),
}));

import { useInspectorAppointment } from '@/features/schedule/hooks/useInspectorAppointment';
import { useDayPlan } from '@/features/day-plan/hooks/useDayPlan';
import { buildDayPlan, buildStop } from '@/features/day-plan/__fixtures__/day-plan';
import { useLocalExecutionState } from '../../hooks/useLocalExecutionState';
import { useStartInspection } from '../../hooks/useStartInspection';
import { useFinishInspection } from '../../hooks/useFinishInspection';
import { useSnackbar } from '@/hooks/useSnackbar';

const mockUseInspectorAppointment = vi.mocked(useInspectorAppointment);
const mockUseDayPlan = vi.mocked(useDayPlan);
const mockUseLocalExecutionState = vi.mocked(useLocalExecutionState);
const mockUseStartInspection = vi.mocked(useStartInspection);
const mockUseFinishInspection = vi.mocked(useFinishInspection);
const mockUseSnackbar = vi.mocked(useSnackbar);
const mockStartMutateAsync = vi.fn();
const mockFinishMutateAsync = vi.fn();
const mockShowError = vi.fn();
const mockShowInfo = vi.fn();

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/execution/apt-1']}>
        <Routes>
          <Route path="/execution/:appointmentId" element={<ExecutionPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ExecutionPage', () => {
  beforeEach(() => {
    mockStartMutateAsync.mockReset();
    mockFinishMutateAsync.mockReset();
    mockDeclareReportSyncMutateAsync.mockReset().mockResolvedValue(undefined);
    mockShowError.mockReset();
    mockShowInfo.mockReset();
    mockUseBlocker.mockClear();

    mockUseStartInspection.mockReturnValue({
      mutateAsync: mockStartMutateAsync,
      isPending: false,
    } as ReturnType<typeof useStartInspection>);

    mockUseSnackbar.mockReturnValue({
      messages: [],
      showSuccess: vi.fn(),
      showError: mockShowError,
      showInfo: mockShowInfo,
      dismiss: vi.fn(),
    });

    mockUseFinishInspection.mockReturnValue({
      mutateAsync: mockFinishMutateAsync,
      isPending: false,
    } as ReturnType<typeof useFinishInspection>);

    // Default: no day plan available (no next-stop card). DONE-phase tests override this.
    mockUseDayPlan.mockReturnValue({
      data: undefined,
      state: 'NOT_FOUND',
      isOffline: false,
      isLoading: false,
      refetch: vi.fn(),
    });

    mockUseLocalExecutionState.mockReturnValue({
      state: {
        appointmentId: 'apt-1',
        phase: 'PRE_START',
        pendingSync: false,
        startLocation: null,
        finishLocation: null,
        startedAt: null,
        errorMessage: null,
        lastSavedAt: null,
      },
      updateState: vi.fn(),
      clearState: vi.fn(),
      isRestored: true,
    });
  });

  it('blocks the flow when the appointment cannot be loaded', () => {
    mockUseInspectorAppointment.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    } as ReturnType<typeof useInspectorAppointment>);

    renderPage();

    expect(screen.getByText('Unable to load this appointment')).toBeInTheDocument();
    expect(screen.getByText('Try Again')).toBeInTheDocument();
    expect(screen.queryByTestId('execution-page')).not.toBeInTheDocument();
  });

  it('does not move to IN_PROGRESS when online start fails', async () => {
    const user = userEvent.setup();
    const updateState = vi.fn();
    mockStartMutateAsync.mockRejectedValueOnce(new Error('Blocked by T-1 rule'));

    mockUseLocalExecutionState.mockReturnValue({
      state: {
        appointmentId: 'apt-1',
        phase: 'PRE_START',
        pendingSync: false,
        startLocation: null,
        finishLocation: null,
        startedAt: null,
        errorMessage: null,
        lastSavedAt: null,
      },
      updateState,
      clearState: vi.fn(),
      isRestored: true,
    });

    mockUseInspectorAppointment.mockReturnValue({
      data: {
        data: {
          id: 'apt-1',
          propertyAddress: '123 Main St',
          scheduledDate: '2099-12-31',
          timeSlotStart: '09:00',
          timeSlotEnd: '11:00',
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as ReturnType<typeof useInspectorAppointment>);

    renderPage();

    await user.click(screen.getByTestId('mock-start-button'));

    expect(updateState).not.toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'IN_PROGRESS' }),
    );
    expect(mockShowError).toHaveBeenCalledWith('Blocked by T-1 rule');
  });

  it('keeps DONE locally with pending sync after offline finish instead of clearing state immediately', async () => {
    const user = userEvent.setup();
    const updateState = vi.fn();
    const clearState = vi.fn();
    mockFinishMutateAsync.mockResolvedValueOnce({ queued: true });

    mockUseLocalExecutionState.mockReturnValue({
      state: {
        appointmentId: 'apt-1',
        phase: 'FINISHING',
        pendingSync: false,
        startLocation: { latitude: -33.1, longitude: 151.2, accuracy: 10, capturedAt: '2026-03-24T09:00:00.000Z' },
        finishLocation: null,
        startedAt: '2026-03-24T09:00:00.000Z',
        errorMessage: null,
        lastSavedAt: null,
      },
      updateState,
      clearState,
      isRestored: true,
    });

    mockUseInspectorAppointment.mockReturnValue({
      data: {
        data: {
          id: 'apt-1',
          propertyAddress: '123 Main St',
          scheduledDate: '2099-12-31',
          timeSlotStart: '09:00',
          timeSlotEnd: '11:00',
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as ReturnType<typeof useInspectorAppointment>);

    renderPage();

    await user.click(screen.getByTestId('mock-submit-button'));

    await waitFor(() =>
      expect(updateState).toHaveBeenCalledWith(
        expect.objectContaining({ phase: 'DONE', pendingSync: true }),
      ),
    );
    expect(clearState).not.toHaveBeenCalled();
  });

  it('surfaces the next route stop on the DONE panel', () => {
    mockUseInspectorAppointment.mockReturnValue({
      data: {
        data: {
          id: 'apt-1',
          propertyAddress: '123 Main St',
          scheduledDate: '2099-12-31',
          timeSlotStart: '09:00',
          timeSlotEnd: '11:00',
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as ReturnType<typeof useInspectorAppointment>);

    mockUseLocalExecutionState.mockReturnValue({
      state: {
        appointmentId: 'apt-1',
        phase: 'DONE',
        pendingSync: false,
        startLocation: null,
        finishLocation: null,
        startedAt: null,
        errorMessage: null,
        lastSavedAt: null,
      },
      updateState: vi.fn(),
      clearState: vi.fn(),
      isRestored: true,
    });

    mockUseDayPlan.mockReturnValue({
      data: buildDayPlan({
        stops: [
          buildStop({ appointmentId: 'apt-1', sequence: 1, appointmentStatus: 'DONE', executed: true }),
          buildStop({
            appointmentId: 'apt-2',
            sequence: 2,
            propertyAddress: '2/246 Willoughby Rd, Naremburn NSW 2065',
            suburb: 'Naremburn',
          }),
        ],
      }),
      state: 'OK',
      isOffline: false,
      isLoading: false,
      refetch: vi.fn(),
    });

    renderPage();

    expect(screen.getByTestId('next-inspection')).toBeInTheDocument();
    expect(screen.getByText('2/246 Willoughby Rd, Naremburn NSW 2065')).toBeInTheDocument();
    expect(screen.getByTestId('navigate-button')).toBeInTheDocument();
  });

  it('shows the all-done affordance on the DONE panel for the last stop of the day', () => {
    mockUseInspectorAppointment.mockReturnValue({
      data: {
        data: {
          id: 'apt-1',
          propertyAddress: '123 Main St',
          scheduledDate: '2099-12-31',
          timeSlotStart: '09:00',
          timeSlotEnd: '11:00',
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as ReturnType<typeof useInspectorAppointment>);

    mockUseLocalExecutionState.mockReturnValue({
      state: {
        appointmentId: 'apt-1',
        phase: 'DONE',
        pendingSync: false,
        startLocation: null,
        finishLocation: null,
        startedAt: null,
        errorMessage: null,
        lastSavedAt: null,
      },
      updateState: vi.fn(),
      clearState: vi.fn(),
      isRestored: true,
    });

    mockUseDayPlan.mockReturnValue({
      data: buildDayPlan({
        stops: [buildStop({ appointmentId: 'apt-1', sequence: 1 })],
      }),
      state: 'OK',
      isOffline: false,
      isLoading: false,
      refetch: vi.fn(),
    });

    renderPage();

    expect(screen.getByTestId('all-done-today')).toBeInTheDocument();
    expect(screen.queryByTestId('next-inspection')).not.toBeInTheDocument();
  });

  it('reserves the iOS home-indicator inset', () => {
    // /execution is registered as a sibling of PwaLayout, so it gets neither the bottom
    // nav nor the layout's `pb-nav-clear`. Every interactive phase ends with its primary
    // CTA 16px above the bottom edge, which `viewport-fit=cover` puts under the ~34px
    // home indicator — the Start and Submit taps would compete with the swipe-up gesture.
    // The appointment mock is set here rather than inherited: beforeEach does not reset
    // it, so relying on a previous test's value makes this pass only in file order.
    mockUseInspectorAppointment.mockReturnValue({
      data: {
        data: {
          id: 'apt-1',
          propertyAddress: '123 Main St',
          scheduledDate: '2099-12-31',
          timeSlotStart: '09:00',
          timeSlotEnd: '11:00',
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as ReturnType<typeof useInspectorAppointment>);

    renderPage();
    expect(screen.getByTestId('execution-page').classList.contains('pb-safe-b')).toBe(true);
  });

  it('keeps the navigation blocker active while submission is in flight (SUBMITTING phase)', () => {
    mockUseInspectorAppointment.mockReturnValue({
      data: {
        data: {
          id: 'apt-1',
          propertyAddress: '123 Main St',
          scheduledDate: '2099-12-31',
          timeSlotStart: '09:00',
          timeSlotEnd: '11:00',
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as ReturnType<typeof useInspectorAppointment>);

    mockUseLocalExecutionState.mockReturnValue({
      state: {
        appointmentId: 'apt-1',
        phase: 'SUBMITTING',
        pendingSync: false,
        startLocation: null,
        finishLocation: null,
        startedAt: null,
        errorMessage: null,
        lastSavedAt: null,
      },
      updateState: vi.fn(),
      clearState: vi.fn(),
      isRestored: true,
    });

    renderPage();

    expect(mockUseBlocker).toHaveBeenCalledWith(true);
  });

  describe('finish confirmation modals', () => {
    const finishingState = {
      appointmentId: 'apt-1',
      phase: 'FINISHING' as const,
      pendingSync: false,
      startLocation: {
        latitude: -33.1,
        longitude: 151.2,
        accuracy: 10,
        capturedAt: '2026-03-24T09:00:00.000Z',
      },
      finishLocation: null,
      startedAt: '2026-03-24T09:00:00.000Z',
      errorMessage: null,
      lastSavedAt: null,
    };

    function mockAppointment({
      jobDetails,
      ...overrides
    }: Record<string, unknown> = {}) {
      mockUseInspectorAppointment.mockReturnValue({
        data: {
          data: {
            id: 'apt-1',
            propertyAddress: '123 Main St',
            scheduledDate: '2099-12-31',
            timeSlotStart: '09:00',
            timeSlotEnd: '11:00',
            ...overrides,
          },
        },
        jobDetails,
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      } as ReturnType<typeof useInspectorAppointment>);
    }

    // #8 — the sync modal now gates on the appointment's "Apps" tab (effective app
    // credentials), not the agency-level inspectionAppLink.
    const syncableApps = [{ id: 'app-1', name: 'Inspection App' }];

    beforeEach(() => {
      mockUseLocalExecutionState.mockReturnValue({
        state: finishingState,
        updateState: vi.fn(),
        clearState: vi.fn(),
        isRestored: true,
      });
      mockFinishMutateAsync.mockResolvedValue({ queued: false });
    });

    it('submits immediately without modals when there is no link and the window has not passed', async () => {
      const user = userEvent.setup();
      const updateState = vi.fn();
      mockUseLocalExecutionState.mockReturnValue({
        state: finishingState,
        updateState,
        clearState: vi.fn(),
        isRestored: true,
      });
      mockAppointment();

      renderPage();
      await user.click(screen.getByTestId('mock-submit-button'));

      await waitFor(() => expect(mockFinishMutateAsync).toHaveBeenCalledOnce());
      expect(screen.queryByTestId('sync-confirm-modal')).not.toBeInTheDocument();
      expect(screen.queryByTestId('past-time-confirm-modal')).not.toBeInTheDocument();
      // Online finish ({ queued: false }) must land in DONE without a pending sync.
      await waitFor(() =>
        expect(updateState).toHaveBeenCalledWith(
          expect.objectContaining({ phase: 'DONE', pendingSync: false, errorMessage: null }),
        ),
      );
    });

    it('shows the sync modal before submitting when the appointment has an app in the Apps tab', async () => {
      const user = userEvent.setup();
      mockAppointment({ apps: syncableApps });

      renderPage();
      await user.click(screen.getByTestId('mock-submit-button'));

      expect(screen.getByTestId('sync-confirm-modal')).toBeInTheDocument();
      expect(mockFinishMutateAsync).not.toHaveBeenCalled();

      await user.click(screen.getByTestId('sync-confirm-yes'));

      await waitFor(() => expect(mockFinishMutateAsync).toHaveBeenCalledOnce());
      expect(screen.queryByTestId('past-time-confirm-modal')).not.toBeInTheDocument();
    });

    it('completes the job and flags the report awaiting sync when sync is declined (#8)', async () => {
      const user = userEvent.setup();
      const updateState = vi.fn();
      mockUseLocalExecutionState.mockReturnValue({
        state: finishingState,
        updateState,
        clearState: vi.fn(),
        isRestored: true,
      });
      mockAppointment({ apps: syncableApps });

      renderPage();
      await user.click(screen.getByTestId('mock-submit-button'));
      await user.click(screen.getByTestId('sync-confirm-no'));

      // "No" no longer blocks: the modal closes, the job finishes AND the report is
      // flagged awaiting sync.
      expect(screen.queryByTestId('sync-confirm-modal')).not.toBeInTheDocument();
      await waitFor(() => expect(mockFinishMutateAsync).toHaveBeenCalledOnce());
      await waitFor(() =>
        expect(updateState).toHaveBeenCalledWith(
          expect.objectContaining({ phase: 'DONE', pendingSync: false, errorMessage: null }),
        ),
      );
      await waitFor(() => expect(mockDeclareReportSyncMutateAsync).toHaveBeenCalledWith('apt-1'));
    });

    it('chains sync confirmation into the past-time warning when the window has passed', async () => {
      const user = userEvent.setup();
      mockAppointment({ scheduledDate: '2020-01-01', apps: syncableApps });

      renderPage();
      await user.click(screen.getByTestId('mock-submit-button'));
      await user.click(screen.getByTestId('sync-confirm-yes'));

      expect(screen.getByTestId('past-time-confirm-modal')).toBeInTheDocument();
      expect(mockFinishMutateAsync).not.toHaveBeenCalled();

      await user.click(screen.getByTestId('past-time-confirm'));

      await waitFor(() => expect(mockFinishMutateAsync).toHaveBeenCalledOnce());
    });

    it('does not submit when the past-time warning is cancelled', async () => {
      const user = userEvent.setup();
      mockAppointment({ scheduledDate: '2020-01-01', apps: syncableApps });

      renderPage();
      await user.click(screen.getByTestId('mock-submit-button'));
      await user.click(screen.getByTestId('sync-confirm-yes'));
      await user.click(screen.getByTestId('past-time-cancel'));

      expect(screen.queryByTestId('past-time-confirm-modal')).not.toBeInTheDocument();
      expect(mockFinishMutateAsync).not.toHaveBeenCalled();
      expect(screen.getByTestId('mock-submit-button')).toBeInTheDocument();
    });

    it('shows the past-time warning directly when there is no app in the Apps tab', async () => {
      const user = userEvent.setup();
      mockAppointment({ scheduledDate: '2020-01-01' });

      renderPage();
      await user.click(screen.getByTestId('mock-submit-button'));

      expect(screen.queryByTestId('sync-confirm-modal')).not.toBeInTheDocument();
      expect(screen.getByTestId('past-time-confirm-modal')).toBeInTheDocument();
      expect(mockFinishMutateAsync).not.toHaveBeenCalled();

      await user.click(screen.getByTestId('past-time-confirm'));

      await waitFor(() => expect(mockFinishMutateAsync).toHaveBeenCalledOnce());
    });
  });
});
