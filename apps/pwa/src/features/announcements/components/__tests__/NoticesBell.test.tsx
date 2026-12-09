import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NoticesBell } from '../NoticesBell';
import { NoticesModalContext, type NoticesModalValue } from '../../context/NoticesModalProvider';

const { countRef } = vi.hoisted(() => ({ countRef: { value: 0 } }));
vi.mock('../../hooks/useUnreadNoticeCount', () => ({
  useUnreadNoticeCount: () => ({ count: countRef.value }),
}));

function renderWithModal(value: Partial<NoticesModalValue> = {}) {
  const ctx: NoticesModalValue = {
    isOpen: false,
    selectedNoticeId: null,
    openNotices: vi.fn(),
    closeNotices: vi.fn(),
    selectNotice: vi.fn(),
    ...value,
  };
  render(
    <NoticesModalContext.Provider value={ctx}>
      <NoticesBell />
    </NoticesModalContext.Provider>,
  );
  return ctx;
}

describe('NoticesBell', () => {
  beforeEach(() => {
    countRef.value = 0;
  });

  it('renders a plain Notifications bell with no badge at zero', () => {
    renderWithModal();
    const bell = screen.getByTestId('notices-bell');
    expect(bell).toHaveAccessibleName('Notifications');
    expect(bell.querySelector('span[aria-hidden="true"]')).toBeNull();
  });

  it('shows the unread count in the badge and accessible name', () => {
    countRef.value = 3;
    renderWithModal();
    const bell = screen.getByTestId('notices-bell');
    expect(bell).toHaveAccessibleName('Notifications, 3 unread');
    expect(bell.querySelector('span[aria-hidden="true"]')?.textContent).toBe('3');
  });

  it('caps the badge at "9+" above nine unread', () => {
    countRef.value = 12;
    renderWithModal();
    const bell = screen.getByTestId('notices-bell');
    expect(bell).toHaveAccessibleName('Notifications, 12 unread');
    expect(bell.textContent).toContain('9+');
  });

  it('opens the notices modal on click', async () => {
    const ctx = renderWithModal();
    await userEvent.click(screen.getByTestId('notices-bell'));
    expect(ctx.openNotices).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when there is no provider (e.g. the execution screen)', () => {
    const { container } = render(<NoticesBell />);
    // A dead, badged bell would be worse than no bell — it hides instead.
    expect(screen.queryByTestId('notices-bell')).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });
});
