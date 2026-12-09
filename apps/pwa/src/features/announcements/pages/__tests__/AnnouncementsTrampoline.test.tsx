import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import { AnnouncementsTrampoline } from '../AnnouncementsTrampoline';

const navigate = vi.fn();
const { paramsRef } = vi.hoisted(() => ({ paramsRef: { value: {} as { noticeId?: string } } }));
vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useNavigate: () => navigate, useParams: () => paramsRef.value };
});

const openNotices = vi.fn();
const selectNotice = vi.fn();
vi.mock('../../context/NoticesModalProvider', () => ({
  useNoticesModal: () => ({
    isOpen: false,
    selectedNoticeId: null,
    openNotices,
    closeNotices: vi.fn(),
    selectNotice,
  }),
}));

const { meRef } = vi.hoisted(() => ({
  meRef: { value: { data: undefined, isLoading: false } as { data: unknown; isLoading: boolean } },
}));
vi.mock('@/features/profile/hooks/useInspectorMe', () => ({ useInspectorMe: () => meRef.value }));

const ONBOARDED = { data: { data: { onboardingCompletedAt: '2026-01-01T00:00:00Z' } }, isLoading: false };
const NOT_ONBOARDED = { data: { data: { onboardingCompletedAt: null } }, isLoading: false };

describe('AnnouncementsTrampoline', () => {
  beforeEach(() => {
    navigate.mockReset();
    openNotices.mockReset();
    selectNotice.mockReset();
    paramsRef.value = {};
    meRef.value = { data: undefined, isLoading: false };
  });

  it('selects the deep-linked notice and redirects to /today (onboarded)', () => {
    meRef.value = ONBOARDED;
    paramsRef.value = { noticeId: 'n1' };
    render(<AnnouncementsTrampoline />);
    expect(selectNotice).toHaveBeenCalledWith('n1');
    expect(openNotices).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/today', { replace: true });
  });

  it('opens the list when there is no notice id (onboarded)', () => {
    meRef.value = ONBOARDED;
    render(<AnnouncementsTrampoline />);
    expect(openNotices).toHaveBeenCalledTimes(1);
    expect(selectNotice).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/today', { replace: true });
  });

  it('does not open the modal during onboarding, but still redirects', () => {
    meRef.value = NOT_ONBOARDED;
    paramsRef.value = { noticeId: 'n1' };
    render(<AnnouncementsTrampoline />);
    expect(selectNotice).not.toHaveBeenCalled();
    expect(openNotices).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/today', { replace: true });
  });

  it('waits while the inspector record is loading (no redirect yet)', () => {
    meRef.value = { data: undefined, isLoading: true };
    render(<AnnouncementsTrampoline />);
    expect(navigate).not.toHaveBeenCalled();
    expect(openNotices).not.toHaveBeenCalled();
    expect(selectNotice).not.toHaveBeenCalled();
  });
});
