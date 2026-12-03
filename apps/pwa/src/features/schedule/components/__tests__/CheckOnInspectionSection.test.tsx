import { render, screen } from '@testing-library/react';
import { CheckOnInspectionSection } from '../CheckOnInspectionSection';

const mockUseIsOnline = vi.fn();
const mockUsePropertyIssues = vi.fn();

vi.mock('@/hooks/useIsOnline', () => ({
  useIsOnline: () => mockUseIsOnline(),
}));

// The maintenance-issue list reuses the F10 property-files read contract. Mock it
// so the block renders without a QueryClient and never touches the network.
vi.mock('@/features/property-files', () => ({
  usePropertyIssues: (appointmentId: string) => mockUsePropertyIssues(appointmentId),
  IssueCard: ({ issue }: { issue: { id: string; reason: string } }) => (
    <div data-testid={`issue-card-${issue.id}`}>{issue.reason}</div>
  ),
}));

function renderSection(props: Partial<Parameters<typeof CheckOnInspectionSection>[0]> = {}) {
  return render(
    <CheckOnInspectionSection
      appointmentId="apt-1"
      keyRequired={false}
      meetingLocation={null}
      restrictions={[]}
      restrictionsSummary={null}
      {...props}
    />,
  );
}

describe('CheckOnInspectionSection', () => {
  beforeEach(() => {
    mockUseIsOnline.mockReset().mockReturnValue(true);
    mockUsePropertyIssues
      .mockReset()
      .mockReturnValue({ issues: [], isLoading: false, isError: false, refetch: vi.fn() });
  });

  it('surfaces maintenance issues, keys and restrictions under one heading', () => {
    mockUsePropertyIssues.mockReturnValue({
      issues: [{ id: 'iss-1', reason: 'Broken tap in kitchen' }],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    renderSection({
      keyRequired: true,
      meetingLocation: 'Front desk, level 2',
      restrictions: [{ isHome: true, unavailableDays: [], unavailableHours: [], notes: null }],
    });

    const section = screen.getByTestId('check-on-inspection');
    expect(section).toBeInTheDocument();
    // D-#2: a stable anchor id so an on-card alert badge can deep-link to the block.
    expect(section).toHaveAttribute('id', 'check-on-inspection');
    expect(screen.getByText('Check on this inspection')).toBeInTheDocument();
    // Maintenance issue surfaced via the reused IssueCard.
    expect(screen.getByTestId('issue-card-iss-1')).toHaveTextContent('Broken tap in kitchen');
    // Keys (key warning + on-site details) composed in.
    expect(screen.getByTestId('key-details-section')).toBeInTheDocument();
    expect(screen.getByText('Key collection required')).toBeInTheDocument();
    expect(screen.getByText('Front desk, level 2')).toBeInTheDocument();
    // Restrictions composed in.
    expect(screen.getByTestId('restrictions-section')).toBeInTheDocument();
    expect(screen.getByText('Tenant will be home')).toBeInTheDocument();
  });

  it('passes the appointmentId to the issues query', () => {
    renderSection({ appointmentId: 'apt-77' });
    expect(mockUsePropertyIssues).toHaveBeenCalledWith('apt-77');
  });

  it('renders nothing when online with no issues, keys or restrictions', () => {
    renderSection();
    expect(screen.queryByTestId('check-on-inspection')).not.toBeInTheDocument();
  });

  it('shows keys without a maintenance line when there are no issues online', () => {
    renderSection({ keyRequired: true });
    expect(screen.getByTestId('check-on-inspection')).toBeInTheDocument();
    expect(screen.getByText('Key collection required')).toBeInTheDocument();
    // No issue cards and no empty-issues noise at the top (the bottom Files tab owns that).
    expect(screen.queryByTestId(/^issue-card-/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('check-issues-empty')).not.toBeInTheDocument();
  });

  it('shows the connect-to-load state offline and does not crash (online-only, no cache)', () => {
    mockUseIsOnline.mockReturnValue(false);
    renderSection();
    expect(screen.getByTestId('check-on-inspection')).toBeInTheDocument();
    expect(screen.getByTestId('check-issues-offline')).toBeInTheDocument();
    // Surface only — this block introduces no check-out / finish gating.
    expect(screen.queryByText(/check out/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/verified/i)).not.toBeInTheDocument();
  });

  it('shows a retry error state when the issues query fails', () => {
    mockUsePropertyIssues.mockReturnValue({
      issues: [],
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    });
    renderSection();
    expect(screen.getByText('Failed to load maintenance issues')).toBeInTheDocument();
  });
});
