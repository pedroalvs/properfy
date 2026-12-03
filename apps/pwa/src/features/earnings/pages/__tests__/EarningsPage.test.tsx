import { screen, waitFor, fireEvent, within } from '@testing-library/react';
import { renderWithProviders } from '@/test-utils';
import { EarningsPage } from '../EarningsPage';
import { api } from '@/services/api';

const mockUseAuth = vi.fn();

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => mockUseAuth(),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/services/api', () => ({
  api: { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() },
}));

const mockGet = api.GET as ReturnType<typeof vi.fn>;

const summaryResponse = {
  currency: 'AUD',
  totalApproved: 150,
  nextPayment: 90,
  weekApproved: 40,
  weekPending: 15,
  monthly: [
    { month: '2026-02', total: 0 },
    { month: '2026-03', total: 150 },
  ],
};

function payoutsPage(page: number, totalPages: number, entries: unknown[]) {
  return {
    data: entries,
    pagination: { page, pageSize: 20, total: totalPages * 20, totalPages },
  };
}

const marchEntries = [
  { id: 'e1', entryType: 'INSPECTOR_PAYOUT', amount: 150, currency: 'AUD', status: 'APPROVED', effectiveAt: '2026-03-10T10:00:00Z' },
  { id: 'e2', entryType: 'INSPECTOR_PAYOUT', amount: 90, currency: 'AUD', status: 'PENDING', effectiveAt: '2026-03-20T10:00:00Z' },
];

describe('EarningsPage', () => {
  beforeEach(() => {
    mockUseAuth.mockReturnValue({
      user: { id: 'usr-1', name: 'Inspector Jane', email: 'jane@test.com', role: 'INSP', tenantId: null },
    });

    mockGet.mockImplementation(async (path: string, opts?: { params?: { query?: Record<string, string> } }) => {
      if (path === '/v1/inspector/earnings/summary') {
        return { data: summaryResponse };
      }
      if (path === '/v1/financial/entries') {
        const query = opts?.params?.query ?? {};
        if (query.fromDate === '2026-04-01') return { data: payoutsPage(1, 1, []) };
        return { data: payoutsPage(Number(query.page ?? '1'), 1, marchEntries) };
      }
      return { data: undefined };
    });
  });

  it('shows the real weekly figure under a "This week" tab, not the all-time total (#26)', async () => {
    renderWithProviders(<EarningsPage />);
    // The overview tab is now genuinely weekly (weekApproved = 40), never the all-time total (150).
    expect(await screen.findByRole('tab', { name: 'This week' })).toBeInTheDocument();
    const weekCard = await screen.findByTestId('week-approved-card');
    expect(weekCard).toHaveTextContent(/40\.00/);
    expect(weekCard).not.toHaveTextContent(/150\.00/);
    expect(screen.getByTestId('week-pending-card')).toHaveTextContent(/15\.00/);
  });

  it('moves the all-time approved total to the History tab (#26)', async () => {
    renderWithProviders(<EarningsPage />);
    // The all-time figure is not on the weekly overview.
    await screen.findByTestId('week-approved-card');
    expect(screen.queryByTestId('all-time-card')).toBeNull();
    // It is revealed under History: all-time approved (150) and pending/next payment (90).
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    const allTime = await screen.findByTestId('all-time-card');
    expect(allTime).toHaveTextContent(/150\.00/);
    expect(allTime).toHaveTextContent(/90\.00/);
  });

  it('renders a back control so Earnings can return to the More hub (#26)', async () => {
    renderWithProviders(<EarningsPage />);
    expect(await screen.findByTestId('back-button')).toBeInTheDocument();
  });

  it('lays the overview dashboard out as a 2-column grid on tablet', async () => {
    renderWithProviders(<EarningsPage />);
    const dash = await screen.findByTestId('earnings-dashboard');
    expect(dash.className).toContain('md:grid');
    expect(dash.className).toContain('md:grid-cols-[1.4fr_1fr]');
    // Phone keeps the single flex column.
    expect(dash.className).toContain('flex');
    expect(dash.className).toContain('flex-col');
  });

  it('shows a recent-payments overview in the dashboard side column', async () => {
    renderWithProviders(<EarningsPage />);
    const recent = await screen.findByTestId('recent-payments');
    // Latest payouts are previewed with a link to the full History tab.
    expect(recent).toHaveTextContent('Recent payments');
    expect(recent).toHaveTextContent('View all');
    expect(recent.className).toBeDefined();
  });

  it('renders the payment history as a fluid grid on tablet', async () => {
    renderWithProviders(<EarningsPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'History' }));
    const list = await screen.findByTestId('history-list');
    expect(list.className).toContain('grid');
    expect(list.className).toContain('minmax(320px,1fr)');
  });

  it('shows the weekly figures, chart and invoice CTAs on the overview, querying months=6', async () => {
    renderWithProviders(<EarningsPage />);

    await waitFor(() => {
      expect(screen.getByText('Earnings')).toBeInTheDocument();
      // Overview = this week: approved (40) and pending (15), not the all-time total.
      expect(screen.getByTestId('week-approved-card')).toHaveTextContent(/40\.00/);
      expect(screen.getByTestId('week-pending-card')).toHaveTextContent(/15\.00/);
    });
    expect(screen.getByTestId('earnings-chart')).toBeInTheDocument();
    expect(screen.getByTestId('request-invoice-cta')).toBeInTheDocument();
    expect(screen.getByTestId('my-invoices-cta')).toBeInTheDocument();

    expect(mockGet).toHaveBeenCalledWith(
      '/v1/inspector/earnings/summary',
      expect.objectContaining({ params: { query: { months: '6' } } }),
    );
  });

  it('switches to the History segment showing payouts with payment-status chips', async () => {
    renderWithProviders(<EarningsPage />);

    await waitFor(() => expect(screen.getByText('Earnings')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /history/i }));

    await waitFor(() => {
      expect(screen.getByText('Payment history')).toBeInTheDocument();
      expect(screen.getByText('Approved')).toBeInTheDocument();
      expect(screen.getByText('Pending')).toBeInTheDocument();
    });
    // The invoice CTAs belong to the Earnings segment only.
    expect(screen.queryByTestId('request-invoice-cta')).not.toBeInTheDocument();
  });

  it('applies the date filter server-side (fromDate/toDate query params)', async () => {
    renderWithProviders(<EarningsPage />);
    await waitFor(() => expect(screen.getByText('Earnings')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /history/i }));
    await waitFor(() => expect(screen.getByText('Payment history')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-04-01' } });

    await waitFor(() => {
      expect(screen.getByText('No payouts for this period.')).toBeInTheDocument();
    });
    expect(mockGet).toHaveBeenCalledWith(
      '/v1/financial/entries',
      expect.objectContaining({
        params: { query: expect.objectContaining({ fromDate: '2026-04-01', pageSize: '20' }) },
      }),
    );
  });

  it('requests history without a type filter and renders bonus and bonus-reversal rows', async () => {
    mockGet.mockImplementation(async (path: string) => {
      if (path === '/v1/inspector/earnings/summary') return { data: summaryResponse };
      return {
        data: payoutsPage(1, 1, [
          { id: 'b1', entryType: 'INSPECTOR_BONUS', amount: 30, currency: 'AUD', status: 'APPROVED', effectiveAt: '2026-03-10T10:00:00Z', description: 'Weekly ten goal' },
          { id: 'b2', entryType: 'INSPECTOR_BONUS', amount: -30, currency: 'AUD', status: 'APPROVED', effectiveAt: '2026-03-11T10:00:00Z', description: 'Reversal: Weekly ten goal' },
        ]),
      };
    });
    renderWithProviders(<EarningsPage />);
    await waitFor(() => expect(screen.getByText('Earnings')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('tab', { name: /history/i }));
    const list = await screen.findByTestId('history-list');
    expect(list).toHaveTextContent('Bonus reversal');
    expect(list).toHaveTextContent('Weekly ten goal');
    expect(list).toHaveTextContent(/[-\u2212]\$30\.00/);
    const entryCalls = mockGet.mock.calls.filter(([p]) => p === '/v1/financial/entries');
    expect(entryCalls.length).toBeGreaterThan(0);
    for (const [, opts] of entryCalls) {
      expect(opts?.params?.query).not.toHaveProperty('type');
    }
  });

  it('loads the next page via the Load more button when more pages exist', async () => {
    mockGet.mockImplementation(async (path: string, opts?: { params?: { query?: Record<string, string> } }) => {
      if (path === '/v1/inspector/earnings/summary') return { data: summaryResponse };
      const page = Number(opts?.params?.query?.page ?? '1');
      if (page === 1) return { data: payoutsPage(1, 2, marchEntries) };
      return {
        data: payoutsPage(2, 2, [
          { id: 'e3', entryType: 'INSPECTOR_PAYOUT', amount: 55, currency: 'AUD', status: 'APPROVED', effectiveAt: '2026-02-05T10:00:00Z' },
        ]),
      };
    });

    renderWithProviders(<EarningsPage />);
    await waitFor(() => expect(screen.getByText('Earnings')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /history/i }));
    await waitFor(() => expect(screen.getByText('Payment history')).toBeInTheDocument());

    fireEvent.click(screen.getByTestId('history-load-more'));

    await waitFor(() => {
      expect(screen.getByText(/55\.00/)).toBeInTheDocument();
    });
    // Both pages remain rendered (appended, not replaced) — scoped to the list so the
    // all-time card's matching total does not ambiguate the match (#26).
    expect(within(screen.getByTestId('history-list')).getByText(/150\.00/)).toBeInTheDocument();
    expect(screen.queryByTestId('history-load-more')).not.toBeInTheDocument();
  });

  it('auto-loads the next page when the sentinel becomes visible (IntersectionObserver)', async () => {
    let observerCallback: IntersectionObserverCallback | undefined;
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb;
      }
      observe = observe;
      disconnect = disconnect;
      unobserve = vi.fn();
      takeRecords = vi.fn();
      root = null;
      rootMargin = '';
      thresholds = [];
    });

    try {
      mockGet.mockImplementation(async (path: string, opts?: { params?: { query?: Record<string, string> } }) => {
        if (path === '/v1/inspector/earnings/summary') return { data: summaryResponse };
        const page = Number(opts?.params?.query?.page ?? '1');
        if (page === 1) return { data: payoutsPage(1, 2, marchEntries) };
        return {
          data: payoutsPage(2, 2, [
            { id: 'e3', entryType: 'INSPECTOR_PAYOUT', amount: 55, currency: 'AUD', status: 'APPROVED', effectiveAt: '2026-02-05T10:00:00Z' },
          ]),
        };
      });

      renderWithProviders(<EarningsPage />);
      await waitFor(() => expect(screen.getByText('Earnings')).toBeInTheDocument());

      fireEvent.click(screen.getByRole('tab', { name: /history/i }));
      await waitFor(() => expect(screen.getByText('Payment history')).toBeInTheDocument());
      expect(observe).toHaveBeenCalled();

      // Simulate the sentinel entering the viewport.
      observerCallback!([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);

      await waitFor(() => {
        expect(screen.getByText(/55\.00/)).toBeInTheDocument();
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows an inline retry when loading the next page fails, keeping the list visible', async () => {
    let failNextPage = true;
    mockGet.mockImplementation(async (path: string, opts?: { params?: { query?: Record<string, string> } }) => {
      if (path === '/v1/inspector/earnings/summary') return { data: summaryResponse };
      const page = Number(opts?.params?.query?.page ?? '1');
      if (page === 1) return { data: payoutsPage(1, 2, marchEntries) };
      if (failNextPage) return { error: { error: { code: 'INTERNAL_ERROR', message: 'boom' } } };
      return {
        data: payoutsPage(2, 2, [
          { id: 'e3', entryType: 'INSPECTOR_PAYOUT', amount: 55, currency: 'AUD', status: 'APPROVED', effectiveAt: '2026-02-05T10:00:00Z' },
        ]),
      };
    });

    renderWithProviders(<EarningsPage />);
    await waitFor(() => expect(screen.getByText('Earnings')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /history/i }));
    await waitFor(() => expect(screen.getByText('Payment history')).toBeInTheDocument());

    fireEvent.click(screen.getByTestId('history-load-more'));

    await waitFor(() => {
      expect(screen.getByTestId('history-load-more-error')).toBeInTheDocument();
    });
    // Page-1 entries stay rendered despite the failed next page — scoped to the list
    // so the all-time card's matching total does not ambiguate the match (#26).
    expect(within(screen.getByTestId('history-list')).getByText(/150\.00/)).toBeInTheDocument();

    // Retry succeeds and appends page 2.
    failNextPage = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText(/55\.00/)).toBeInTheDocument();
    });
  });


  it('is safe when showPicker is undefined (older browsers)', async () => {
    renderWithProviders(<EarningsPage />);
    await waitFor(() => expect(screen.getByText('Earnings')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /history/i }));
    await waitFor(() => expect(screen.getByText('Payment history')).toBeInTheDocument());

    // showPicker is undefined by default in jsdom — should not throw
    expect(() => fireEvent.click(screen.getByLabelText('From date'))).not.toThrow();
    expect(() => fireEvent.click(screen.getByLabelText('To date'))).not.toThrow();
  });
});
