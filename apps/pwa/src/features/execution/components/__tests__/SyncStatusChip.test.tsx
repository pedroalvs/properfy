import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { QueuedAction } from '../../lib/indexeddb';
import type { ExecutionState } from '../../types';

// The chip reads two existing sources: the shared offline-queue snapshot (for the
// "pending" state) and the local execution state (for the "synced" state, because
// a synced action is removed from the queue and so cannot be read back from it).
let snapshot: QueuedAction[] = [];
vi.mock('../../hooks/useOfflineQueue', () => ({
  subscribeQueue: (listener: () => void) => {
    void listener;
    return () => {};
  },
  getQueueSnapshot: () => snapshot,
}));

let execState: ExecutionState;
vi.mock('../../hooks/useLocalExecutionState', () => ({
  useLocalExecutionState: () => ({
    state: execState,
    updateState: vi.fn(),
    clearState: vi.fn(),
    isRestored: true,
  }),
}));

import { SyncStatusChip } from '../SyncStatusChip';

const APT = 'apt-1';

// Mirrors the REAL enqueue shape: `useStartInspection`/`useFinishInspection`
// call `enqueueAction` WITHOUT a `status`, so a freshly queued action has
// `status === undefined`. The helper must not fabricate `status: 'PENDING'`,
// or it would mask the production behavior (status is set only on a transient
// retry; a successful sync removes the action).
function queued(overrides: Partial<QueuedAction>): QueuedAction {
  return {
    id: `q-${Math.random()}`,
    appointmentId: APT,
    type: 'START',
    payload: {},
    idempotencyKey: 'k',
    retryCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as QueuedAction;
}

function execution(overrides: Partial<ExecutionState>): ExecutionState {
  return {
    appointmentId: APT,
    phase: 'PRE_START',
    pendingSync: false,
    startLocation: null,
    finishLocation: null,
    startedAt: null,
    errorMessage: null,
    lastSavedAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  snapshot = [];
  execState = execution({});
});

describe('SyncStatusChip', () => {
  it('renders nothing when the appointment has no queued action and is not a synced done', () => {
    const { container } = render(<SyncStatusChip appointmentId={APT} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the Pending-sync chip for a freshly queued action with no status (the real enqueue shape)', () => {
    // `enqueueAction` is called without `status`, so a just-queued offline
    // check-in/out has `status === undefined`. It must still read as pending.
    snapshot = [queued({ appointmentId: APT })];
    render(<SyncStatusChip appointmentId={APT} />);
    const chip = screen.getByTestId(`sync-chip-${APT}`);
    expect(chip).toHaveAttribute('data-sync-status', 'pending');
    expect(chip).toHaveTextContent(/pending sync/i);
  });

  it('shows the Pending-sync chip when the appointment has an explicit PENDING queued action', () => {
    snapshot = [queued({ appointmentId: APT, status: 'PENDING' })];
    render(<SyncStatusChip appointmentId={APT} />);
    const chip = screen.getByTestId(`sync-chip-${APT}`);
    expect(chip).toHaveAttribute('data-sync-status', 'pending');
    expect(chip).toHaveTextContent(/pending sync/i);
  });

  it('shows the Synced chip when the inspection is DONE and not pending sync', () => {
    execState = execution({ phase: 'DONE', pendingSync: false });
    render(<SyncStatusChip appointmentId={APT} />);
    const chip = screen.getByTestId(`sync-chip-${APT}`);
    expect(chip).toHaveAttribute('data-sync-status', 'synced');
    expect(chip).toHaveTextContent(/synced/i);
  });

  it('prefers Pending over Synced when both a PENDING action and a DONE state exist', () => {
    snapshot = [queued({ appointmentId: APT, type: 'FINISH', status: 'PENDING' })];
    execState = execution({ phase: 'DONE', pendingSync: true });
    render(<SyncStatusChip appointmentId={APT} />);
    expect(screen.getByTestId(`sync-chip-${APT}`)).toHaveAttribute('data-sync-status', 'pending');
  });

  it('ignores queued actions for a different appointment', () => {
    snapshot = [queued({ appointmentId: 'other-apt', status: 'PENDING' })];
    const { container } = render(<SyncStatusChip appointmentId={APT} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('does not show a chip for a FAILED-only action (failures stay on the aggregate banner)', () => {
    snapshot = [queued({ appointmentId: APT, status: 'FAILED' })];
    const { container } = render(<SyncStatusChip appointmentId={APT} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('does not show Synced while a DONE state is still pending sync', () => {
    execState = execution({ phase: 'DONE', pendingSync: true });
    const { container } = render(<SyncStatusChip appointmentId={APT} />);
    expect(container).toBeEmptyDOMElement();
  });
});
