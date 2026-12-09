import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useAutoOpenNoticesOnUnread } from '../useAutoOpenNoticesOnUnread';

const unread = vi.fn();
const inspectorMe = vi.fn();
vi.mock('../useUnreadNoticeCount', () => ({ useUnreadNoticeCount: () => unread() }));
vi.mock('@/features/profile/hooks/useInspectorMe', () => ({ useInspectorMe: () => inspectorMe() }));

const ONBOARDED = { data: { data: { onboardingCompletedAt: '2026-01-01T00:00:00Z' } } };
const NOT_ONBOARDED = { data: { data: { onboardingCompletedAt: null } } };

describe('useAutoOpenNoticesOnUnread', () => {
  beforeEach(() => {
    unread.mockReset();
    inspectorMe.mockReset();
  });

  it('opens once when the count query succeeds with unread and onboarding is complete', () => {
    unread.mockReturnValue({ count: 2, isSuccess: true });
    inspectorMe.mockReturnValue(ONBOARDED);
    const open = vi.fn();
    const { rerender } = renderHook(() => useAutoOpenNoticesOnUnread(open));
    expect(open).toHaveBeenCalledTimes(1);
    // Never re-opens on a re-render (once per launch).
    rerender();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('does not open while the count query has not succeeded yet', () => {
    unread.mockReturnValue({ count: 2, isSuccess: false });
    inspectorMe.mockReturnValue(ONBOARDED);
    const open = vi.fn();
    renderHook(() => useAutoOpenNoticesOnUnread(open));
    expect(open).not.toHaveBeenCalled();
  });

  it('does not open when there are no unread notices', () => {
    unread.mockReturnValue({ count: 0, isSuccess: true });
    inspectorMe.mockReturnValue(ONBOARDED);
    const open = vi.fn();
    renderHook(() => useAutoOpenNoticesOnUnread(open));
    expect(open).not.toHaveBeenCalled();
  });

  it('does not open during onboarding (tour owns the screen)', () => {
    unread.mockReturnValue({ count: 5, isSuccess: true });
    inspectorMe.mockReturnValue(NOT_ONBOARDED);
    const open = vi.fn();
    renderHook(() => useAutoOpenNoticesOnUnread(open));
    expect(open).not.toHaveBeenCalled();
  });

  it('does not open while the inspector record is still loading', () => {
    unread.mockReturnValue({ count: 5, isSuccess: true });
    inspectorMe.mockReturnValue({ data: undefined });
    const open = vi.fn();
    renderHook(() => useAutoOpenNoticesOnUnread(open));
    expect(open).not.toHaveBeenCalled();
  });
});
