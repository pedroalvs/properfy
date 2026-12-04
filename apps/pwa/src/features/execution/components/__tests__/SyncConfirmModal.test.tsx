import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SyncConfirmModal } from '../SyncConfirmModal';

describe('SyncConfirmModal', () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();

  beforeEach(() => {
    onConfirm.mockClear();
    onCancel.mockClear();
  });

  it('renders the sync question and guidance', () => {
    render(<SyncConfirmModal onConfirm={onConfirm} onCancel={onCancel} />);
    expect(screen.getByText('Is this inspection synced to the Inspection App?')).toBeInTheDocument();
    // "No" no longer blocks: the copy promises completion + a later reminder (#8).
    expect(screen.getByText(/remind you to sync it later/i)).toBeInTheDocument();
  });

  it('calls onConfirm when Yes is clicked', async () => {
    const user = userEvent.setup();
    render(<SyncConfirmModal onConfirm={onConfirm} onCancel={onCancel} />);
    await user.click(screen.getByTestId('sync-confirm-yes'));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('calls onCancel when No is clicked', async () => {
    const user = userEvent.setup();
    render(<SyncConfirmModal onConfirm={onConfirm} onCancel={onCancel} />);
    await user.click(screen.getByTestId('sync-confirm-no'));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('renders with correct test ids', () => {
    render(<SyncConfirmModal onConfirm={onConfirm} onCancel={onCancel} />);
    expect(screen.getByTestId('sync-confirm-modal')).toBeInTheDocument();
    expect(screen.getByTestId('sync-confirm-yes')).toBeInTheDocument();
    expect(screen.getByTestId('sync-confirm-no')).toBeInTheDocument();
  });

  it('is an accessible modal dialog named by its title', () => {
    render(<SyncConfirmModal onConfirm={onConfirm} onCancel={onCancel} />);
    // A labelled dialog role is the user-observable modal contract (Radix provides the
    // focus trap / scroll lock rather than a hand-set aria-modal attribute).
    expect(
      screen.getByRole('dialog', {
        name: 'Is this inspection synced to the Inspection App?',
      }),
    ).toBeInTheDocument();
  });

  it('moves focus into the dialog on mount', () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();

    render(<SyncConfirmModal onConfirm={onConfirm} onCancel={onCancel} />);
    const dialog = screen.getByRole('dialog', {
      name: 'Is this inspection synced to the Inspection App?',
    });
    expect(dialog.contains(document.activeElement)).toBe(true);
    outside.remove();
  });

  it('calls onCancel when Escape is pressed', async () => {
    const user = userEvent.setup();
    render(<SyncConfirmModal onConfirm={onConfirm} onCancel={onCancel} />);
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
