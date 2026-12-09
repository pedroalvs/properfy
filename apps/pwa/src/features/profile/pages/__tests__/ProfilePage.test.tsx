import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test-utils';
import { ProfilePage } from '../ProfilePage';

const mockUseAuth = vi.fn();
const mockUseInspectorMe = vi.fn();
const mockUseAvailability = vi.fn();

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => mockUseAuth(),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/hooks/useEffectiveTimezone', () => ({
  useEffectiveTimezone: () => 'Australia/Sydney',
}));

vi.mock('../../hooks/useInspectorMe', () => ({
  useInspectorMe: () => mockUseInspectorMe(),
}));

vi.mock('../../hooks/useInspectorAvailabilityTemplate', () => ({
  useInspectorAvailabilityTemplate: () => mockUseAvailability(),
}));

const { unreadRef } = vi.hoisted(() => ({ unreadRef: { value: 0 } }));
vi.mock('@/features/announcements/hooks/useUnreadNoticeCount', () => ({
  useUnreadNoticeCount: () => ({ count: unreadRef.value }),
}));

const mockUseInspectorProgram = vi.fn();
vi.mock('@/features/challenges/hooks/useInspectorProgram', () => ({
  useInspectorProgram: () => mockUseInspectorProgram(),
}));

describe('ProfilePage (tiles)', () => {
  const logout = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    unreadRef.value = 0;
    mockUseAuth.mockReturnValue({
      user: {
        id: 'insp-1',
        name: 'Inspector Jane',
        email: 'jane@test.com',
        role: 'INSP',
        tenantId: null,
        status: 'ACTIVE',
        phone: '+5511999999999',
        totpEnabled: true,
        lastLoginAt: '2026-03-24T10:00:00Z',
      },
      logout,
    });
    mockUseInspectorMe.mockReturnValue({ data: undefined, isLoading: false, isError: false });
    mockUseAvailability.mockReturnValue({ data: undefined, isLoading: false, isError: false });
    mockUseInspectorProgram.mockReturnValue({ data: undefined });
  });

  it('renders the identity header with name and an Active badge', () => {
    renderWithProviders(<ProfilePage />);
    expect(screen.getByRole('heading', { name: 'Inspector Jane' })).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('shows the base-address banner when the base has no coordinates', () => {
    mockUseInspectorMe.mockReturnValue({
      data: { data: { id: 'insp-1', address: null, baseLat: null } },
      isLoading: false,
      isError: false,
    });
    renderWithProviders(<ProfilePage />);
    expect(screen.getByText('Add your base address')).toBeInTheDocument();
  });

  it('hides the base-address banner once the base is located', () => {
    mockUseInspectorMe.mockReturnValue({
      data: { data: { id: 'insp-1', address: { street: 'x' }, baseLat: -33.8 } },
      isLoading: false,
      isError: false,
    });
    renderWithProviders(<ProfilePage />);
    expect(screen.queryByText('Add your base address')).not.toBeInTheDocument();
  });

  it('renders the four tiles pointing at the correct destinations', () => {
    renderWithProviders(<ProfilePage />);
    // The tile's accessible name folds in its status line ("Earnings, Payments & invoices"),
    // so match on the leading label rather than an exact string.
    expect(screen.getByRole('link', { name: /^Earnings/ })).toHaveAttribute('href', '/earnings');
    expect(screen.getByRole('link', { name: /^Availability/ })).toHaveAttribute('href', '/profile/availability');
    expect(screen.getByRole('link', { name: /^Documents/ })).toHaveAttribute('href', '/profile/documents');
    expect(screen.getByRole('link', { name: /^My account/ })).toHaveAttribute('href', '/profile/account');
  });

  it('shows the Challenges tile right after Earnings with the open bonus total (L-F08-09)', () => {
    mockUseInspectorProgram.mockReturnValue({ data: { summary: { openCashTotal: 110, currency: 'AUD' } } });
    renderWithProviders(<ProfilePage />);
    const challenges = screen.getByTestId('profile-tile-challenges');
    expect(challenges).toHaveAttribute('href', '/profile/challenges');
    expect(screen.getByRole('link', { name: 'Challenges, Up to $110 in bonuses' })).toBeInTheDocument();
    const earnings = screen.getByRole('link', { name: /^Earnings/ });
    expect(earnings.compareDocumentPosition(challenges) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('falls back to a neutral Challenges label when there is no open bonus', () => {
    mockUseInspectorProgram.mockReturnValue({ data: undefined });
    renderWithProviders(<ProfilePage />);
    expect(screen.getByRole('link', { name: 'Challenges, Goals and ranking' })).toBeInTheDocument();
  });

  it('exposes the documents status in the tile accessible name', () => {
    mockUseInspectorMe.mockReturnValue({
      data: {
        data: {
          insuranceFileKey: 'ins.pdf',
          insuranceExpiresAt: '2000-01-01',
          policeCheckFileKey: 'pc.pdf',
          policeCheckExpiresAt: '2999-01-01',
        },
      },
      isLoading: false,
      isError: false,
    });
    renderWithProviders(<ProfilePage />);
    expect(screen.getByRole('link', { name: /Documents, Action needed/ })).toBeInTheDocument();
  });

  it('shows a neutral availability label while the template has not loaded', () => {
    // default beforeEach mocks availability data: undefined
    renderWithProviders(<ProfilePage />);
    expect(screen.getByText('Working days')).toBeInTheDocument();
    expect(screen.queryByText('Not set')).not.toBeInTheDocument();
  });

  it('surfaces the App settings row linking to /profile/settings (F04-3 More hub)', () => {
    renderWithProviders(<ProfilePage />);
    const appSettings = screen.getByRole('link', { name: 'App settings' });
    expect(appSettings).toHaveAttribute('href', '/profile/settings');
    // Account details stays off the main screen (reached via My account).
    expect(screen.queryByRole('link', { name: 'Account details' })).not.toBeInTheDocument();
  });

  it('shows the build version footer matching App settings (single-build version)', () => {
    renderWithProviders(<ProfilePage />);
    expect(screen.getByText(`Properfy Inspector v${__APP_VERSION__}`)).toBeInTheDocument();
  });

  it('shows the rating from the inspector record in the header', () => {
    mockUseInspectorMe.mockReturnValue({
      data: { data: { rating: { average: 4.8, responseCount: 12, doneServicesCount: 132 } } },
      isLoading: false,
      isError: false,
    });
    renderWithProviders(<ProfilePage />);
    expect(screen.getByText('4.8')).toBeInTheDocument();
  });

  it('flags documents needing attention with a status label', () => {
    mockUseInspectorMe.mockReturnValue({
      // insurance expired → danger / "Action needed"
      data: {
        data: {
          insuranceFileKey: 'ins.pdf',
          insuranceExpiresAt: '2000-01-01',
          policeCheckFileKey: 'pc.pdf',
          policeCheckExpiresAt: '2999-01-01',
        },
      },
      isLoading: false,
      isError: false,
    });
    renderWithProviders(<ProfilePage />);
    expect(screen.getByText('Action needed')).toBeInTheDocument();
  });

  it('summarises availability on the tile', () => {
    mockUseAvailability.mockReturnValue({
      data: {
        template: {
          mon: { am: true, pm: true },
          tue: { am: true, pm: true },
          wed: { am: true, pm: true },
          thu: { am: true, pm: true },
          fri: { am: true, pm: true },
          sat: { am: false, pm: false },
          sun: { am: false, pm: false },
        },
        overrides: {},
      },
      isLoading: false,
      isError: false,
    });
    renderWithProviders(<ProfilePage />);
    expect(screen.getByText('Mon–Fri')).toBeInTheDocument();
  });

  it('logs out when the Log out row is pressed', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ProfilePage />);
    await user.click(screen.getByRole('button', { name: 'Log out' }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('renders null when there is no user', () => {
    mockUseAuth.mockReturnValue({ user: null, logout });
    const { container } = renderWithProviders(<ProfilePage />);
    expect(container.firstChild).toBeNull();
  });

  it('shows the Announcements tile (a button that opens the modal) with the unread count and a warning dot', () => {
    unreadRef.value = 3;
    renderWithProviders(<ProfilePage />);
    // The inbox is a modal now, so the tile is a button, not a link to a page.
    expect(screen.getByRole('button', { name: 'Announcements, 3 unread' })).toBeInTheDocument();
    expect(screen.getByTestId('profile-tile-announcements-dot')).toBeInTheDocument();
  });

  it('shows the Announcements tile with no new announcements and no dot at zero', () => {
    unreadRef.value = 0;
    renderWithProviders(<ProfilePage />);
    expect(screen.getByRole('button', { name: 'Announcements, No new announcements' })).toBeInTheDocument();
    expect(screen.queryByTestId('profile-tile-announcements-dot')).not.toBeInTheDocument();
  });

  it('places the Announcements tile after My account in the DOM (survives future tiles)', () => {
    unreadRef.value = 1;
    renderWithProviders(<ProfilePage />);
    const account = screen.getByRole('link', { name: /^My account/ });
    const announcements = screen.getByTestId('profile-tile-announcements');
    expect(account.compareDocumentPosition(announcements) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
