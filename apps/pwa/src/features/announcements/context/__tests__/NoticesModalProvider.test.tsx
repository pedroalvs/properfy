import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NoticesModalProvider, useNoticesModal } from '../NoticesModalProvider';

// The auto-open hook pulls network-backed hooks; this suite covers the state machine
// only, so stub it to a no-op. (Its own behaviour is tested in useAutoOpenNoticesOnUnread.)
vi.mock('../../hooks/useAutoOpenNoticesOnUnread', () => ({
  useAutoOpenNoticesOnUnread: () => {},
}));

function Probe() {
  const { isOpen, selectedNoticeId, openNotices, closeNotices, selectNotice } = useNoticesModal();
  return (
    <div>
      <span data-testid="state">{`${isOpen ? 'open' : 'closed'}:${selectedNoticeId ?? 'none'}`}</span>
      <button onClick={openNotices}>open</button>
      <button onClick={closeNotices}>close</button>
      <button onClick={() => selectNotice('n1')}>select</button>
      <button onClick={() => selectNotice(null)}>back</button>
    </div>
  );
}

function renderProvider() {
  render(
    <NoticesModalProvider>
      <Probe />
    </NoticesModalProvider>,
  );
  return () => screen.getByTestId('state').textContent;
}

describe('NoticesModalProvider', () => {
  it('starts closed with no selection', () => {
    const state = renderProvider();
    expect(state()).toBe('closed:none');
  });

  it('opens on the list (clearing any selection)', async () => {
    const state = renderProvider();
    await userEvent.click(screen.getByText('select'));
    expect(state()).toBe('open:n1');
    await userEvent.click(screen.getByText('open'));
    expect(state()).toBe('open:none');
  });

  it('selecting a notice opens the modal on its detail', async () => {
    const state = renderProvider();
    await userEvent.click(screen.getByText('select'));
    expect(state()).toBe('open:n1');
  });

  it('going back (null) returns to the list without closing', async () => {
    const state = renderProvider();
    await userEvent.click(screen.getByText('select'));
    await userEvent.click(screen.getByText('back'));
    expect(state()).toBe('open:none');
  });

  it('closing keeps the selection so the exit animation does not flash the list', async () => {
    const state = renderProvider();
    await userEvent.click(screen.getByText('select'));
    await userEvent.click(screen.getByText('close'));
    expect(state()).toBe('closed:n1');
  });

  it('throws when the hook is used outside the provider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow(/NoticesModalProvider/);
    spy.mockRestore();
  });
});
