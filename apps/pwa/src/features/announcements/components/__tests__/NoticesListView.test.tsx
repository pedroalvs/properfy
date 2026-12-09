import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test-utils';
import { NoticesListView } from '../NoticesListView';

const useMyNoticesMock = vi.fn();
const markAllMutate = vi.fn();
const useMarkAllNoticesReadMock = vi.fn(() => ({ mutate: markAllMutate, isPending: false }));
vi.mock('../../hooks/useMyNotices', () => ({ useMyNotices: () => useMyNoticesMock() }));
vi.mock('../../hooks/useMarkAllNoticesRead', () => ({
  useMarkAllNoticesRead: () => useMarkAllNoticesReadMock(),
}));
vi.mock('@/hooks/useEffectiveTimezone', () => ({ useEffectiveTimezone: () => 'Australia/Sydney' }));

const NOTICES = [
  {
    id: 'a1',
    title: 'Road closure',
    body: 'Pacific Hwy closed northbound until Friday.',
    critical: true,
    publishedAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
    readAt: null,
  },
  {
    id: 'a2',
    title: 'New payout schedule',
    body: 'Payouts now run weekly.',
    critical: false,
    publishedAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
    readAt: '2026-11-01T00:00:00Z',
  },
];

function base(partial: Record<string, unknown>) {
  return {
    data: undefined,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    hasNextPage: false,
    fetchNextPage: vi.fn(),
    isFetchingNextPage: false,
    ...partial,
  };
}

const ALL_READ = NOTICES.map((n) => ({ ...n, readAt: '2026-11-01T00:00:00Z' }));

describe('NoticesListView', () => {
  beforeEach(() => {
    useMyNoticesMock.mockReset();
    markAllMutate.mockReset();
    useMarkAllNoticesReadMock.mockReturnValue({ mutate: markAllMutate, isPending: false });
  });

  it('renders the notices in a list with unread marking and a critical chip', () => {
    useMyNoticesMock.mockReturnValue(base({ data: { pages: [{ data: NOTICES }] } }));
    renderWithProviders(<NoticesListView onSelect={vi.fn()} />);
    expect(screen.getByRole('list')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Road closure, unread' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New payout schedule' })).toBeInTheDocument();
    expect(screen.getByText('Critical')).toBeInTheDocument();
  });

  it('calls onSelect with the notice id when a row is tapped (opens the detail view)', async () => {
    const onSelect = vi.fn();
    useMyNoticesMock.mockReturnValue(base({ data: { pages: [{ data: NOTICES }] } }));
    renderWithProviders(<NoticesListView onSelect={onSelect} />);
    await userEvent.click(screen.getByRole('button', { name: 'Road closure, unread' }));
    expect(onSelect).toHaveBeenCalledWith('a1');
  });

  it('shows the empty state when there are no notices', () => {
    useMyNoticesMock.mockReturnValue(base({ data: { pages: [{ data: [] }] } }));
    renderWithProviders(<NoticesListView onSelect={vi.fn()} />);
    expect(screen.getByText('No announcements yet')).toBeInTheDocument();
    expect(screen.getByText('Messages from the Properfy team will show up here.')).toBeInTheDocument();
  });

  it('shows the error state with a Retry action', async () => {
    const refetch = vi.fn();
    useMyNoticesMock.mockReturnValue(base({ isError: true, refetch }));
    renderWithProviders(<NoticesListView onSelect={vi.fn()} />);
    expect(screen.getByText("Couldn't load announcements.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('shows skeletons while loading', () => {
    useMyNoticesMock.mockReturnValue(base({ isLoading: true }));
    renderWithProviders(<NoticesListView onSelect={vi.fn()} />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('shows "Mark all read" when there are unread notices and marks all read on click', async () => {
    useMyNoticesMock.mockReturnValue(base({ data: { pages: [{ data: NOTICES }] } }));
    renderWithProviders(<NoticesListView onSelect={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Mark all read' });
    await userEvent.click(button);
    expect(markAllMutate).toHaveBeenCalledTimes(1);
  });

  it('hides "Mark all read" when every notice is already read', () => {
    useMyNoticesMock.mockReturnValue(base({ data: { pages: [{ data: ALL_READ }] } }));
    renderWithProviders(<NoticesListView onSelect={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Mark all read' })).not.toBeInTheDocument();
  });

  it('disables "Mark all read" while the mutation is pending', () => {
    useMarkAllNoticesReadMock.mockReturnValue({ mutate: markAllMutate, isPending: true });
    useMyNoticesMock.mockReturnValue(base({ data: { pages: [{ data: NOTICES }] } }));
    renderWithProviders(<NoticesListView onSelect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Mark all read' })).toBeDisabled();
  });

  it('loads more pages when there is a next page', async () => {
    const fetchNextPage = vi.fn();
    useMyNoticesMock.mockReturnValue(
      base({ data: { pages: [{ data: NOTICES }] }, hasNextPage: true, fetchNextPage }),
    );
    renderWithProviders(<NoticesListView onSelect={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(fetchNextPage).toHaveBeenCalled();
  });
});
