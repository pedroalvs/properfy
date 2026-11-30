import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OfferCard } from '../OfferCard';
import type { MarketplaceOffer } from '../../types';

// Rendered without an AuthProvider; pin the effective timezone to Sydney.
vi.mock('@/hooks/useEffectiveTimezone', () => ({
  useEffectiveTimezone: () => 'Australia/Sydney',
}));

const baseOffer: MarketplaceOffer = {
  groupId: 'group-1',
  groupNumber: 1057,
  code: '1057',
  tenantName: 'Acme Realty',
  serviceTypeName: 'Routine Inspection',
  groupSize: 3,
  scheduledDate: '2026-03-20',
  timeWindow: '09:00-11:00',
  suburbs: ['Brunswick', 'Fitzroy'],
  payoutEstimate: null,
  appointmentCount: 3,
  centroid: null,
  properties: [
    { street: '12 Ocean St', suburb: 'Brunswick VIC', propertyType: 'APARTMENT' },
    { street: '3 Beach Rd', suburb: 'Fitzroy VIC', propertyType: 'HOUSE' },
    { street: '7 Hill St', suburb: 'Fitzroy VIC', propertyType: 'HOUSE' },
  ],
};

describe('OfferCard', () => {
  const onAccept = vi.fn();

  beforeEach(() => {
    onAccept.mockClear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders the feed drill-down as a de-emphasised text link with a 44px touch target (#23)', () => {
    render(
      <OfferCard offer={baseOffer} state="IDLE" onAccept={onAccept} onViewDetail={vi.fn()} />,
    );
    const cta = screen.getByTestId('view-detail-button');
    expect(cta).toHaveTextContent('View details');
    // In the feed, "Accept offer" is the primary action and "View details" is a
    // text link, not a competing outlined button (#23). The 44px DS floor stays.
    expect(cta.className).toContain('min-h-touch');
    expect(cta.className).toContain('text-primary');
    expect(cta.className).not.toContain('border-primary');
    // The sibling Accept button carries the primary fill and takes the dominant width.
    const accept = screen.getByTestId('accept-button');
    expect(accept.className).toContain('bg-primary');
    expect(accept.className).toContain('flex-1');
  });

  it('wires the disclosure toggle to its panel when used as an accordion header', () => {
    render(
      <OfferCard
        offer={baseOffer}
        state="IDLE"
        onAccept={onAccept}
        onViewDetail={vi.fn()}
        showAccept={false}
        expanded
        panelId="offer-detail-x"
      />,
    );
    const cta = screen.getByTestId('view-detail-button');
    expect(cta).toHaveTextContent('Hide details');
    expect(cta).toHaveAttribute('aria-expanded', 'true');
    expect(cta).toHaveAttribute('aria-controls', 'offer-detail-x');
    // Accept CTA is suppressed in accordion-header mode (accept lives in the panel).
    expect(screen.queryByTestId('accept-button')).toBeNull();
  });

  it('keeps the plain "View details" (no disclosure semantics) in the feed', () => {
    render(<OfferCard offer={baseOffer} state="IDLE" onAccept={onAccept} onViewDetail={vi.fn()} />);
    const cta = screen.getByTestId('view-detail-button');
    expect(cta).toHaveTextContent('View details');
    expect(cta).not.toHaveAttribute('aria-controls');
    expect(cta.getAttribute('aria-expanded')).toBeNull();
  });

  it('fires the drill-down navigation when "View details" is clicked', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const onViewDetail = vi.fn();
    render(
      <OfferCard offer={baseOffer} state="IDLE" onAccept={onAccept} onViewDetail={onViewDetail} />,
    );
    await user.click(screen.getByTestId('view-detail-button'));
    expect(onViewDetail).toHaveBeenCalledOnce();
  });

  it('renders the per-inspection "From $X" headline (whole dollars) when payoutFrom is present', () => {
    render(
      <OfferCard offer={{ ...baseOffer, payoutFrom: 15 }} state="IDLE" onAccept={onAccept} />,
    );
    expect(screen.getByTestId('payout-from')).toHaveTextContent('From $15');
    // The per-job price is the headline now — no longer a suffix on the count pill.
    expect(screen.queryByTestId('offer-from-price')).not.toBeInTheDocument();
    expect(screen.getByText('3 inspections')).toBeInTheDocument();
  });

  it('shows the — fallback and no from-price when payoutFrom is null or absent', () => {
    render(<OfferCard offer={{ ...baseOffer, payoutFrom: null }} state="IDLE" onAccept={onAccept} />);
    expect(screen.queryByTestId('payout-from')).not.toBeInTheDocument();
    expect(screen.queryByTestId('offer-from-price')).not.toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('renders offer details', () => {
    render(<OfferCard offer={baseOffer} state="IDLE" onAccept={onAccept} />);
    expect(screen.getByText('Routine Inspection')).toBeInTheDocument();
    expect(screen.getByText(/Brunswick/)).toBeInTheDocument();
    expect(screen.getByText('Acme Realty')).toBeInTheDocument();
    expect(screen.getByText('3 inspections')).toBeInTheDocument();
    expect(screen.getByText('#1057')).toBeInTheDocument();
  });

  // Doc §7.2: the offer card shows a full street address, not just a suburb.
  it('renders the first full street address', () => {
    render(<OfferCard offer={baseOffer} state="IDLE" onAccept={onAccept} />);
    expect(screen.getByTestId('offer-address')).toHaveTextContent('12 Ocean St, Brunswick VIC');
  });

  it('summarises the remaining addresses of a multi-property group', () => {
    render(<OfferCard offer={baseOffer} state="IDLE" onAccept={onAccept} />);
    expect(screen.getByTestId('offer-address-more')).toHaveTextContent('+2 more addresses');
  });

  it('omits the "+N more" line for a single-property group', () => {
    const offer: MarketplaceOffer = {
      ...baseOffer,
      appointmentCount: 1,
      properties: [{ street: '12 Ocean St', suburb: 'Brunswick VIC', propertyType: 'HOUSE' }],
    };
    render(<OfferCard offer={offer} state="IDLE" onAccept={onAccept} />);
    expect(screen.getByTestId('offer-address')).toHaveTextContent('12 Ocean St, Brunswick VIC');
    expect(screen.queryByTestId('offer-address-more')).toBeNull();
  });

  it('uses the singular noun for exactly one remaining address', () => {
    const offer: MarketplaceOffer = {
      ...baseOffer,
      appointmentCount: 2,
      properties: baseOffer.properties.slice(0, 2),
    };
    render(<OfferCard offer={offer} state="IDLE" onAccept={onAccept} />);
    expect(screen.getByTestId('offer-address-more')).toHaveTextContent('+1 more address');
  });

  it('falls back to the suburb list when no property has a street', () => {
    const offer: MarketplaceOffer = {
      ...baseOffer,
      properties: [{ street: '', suburb: '', propertyType: null }],
    };
    render(<OfferCard offer={offer} state="IDLE" onAccept={onAccept} />);
    expect(screen.getByTestId('offer-address')).toHaveTextContent('Brunswick · Fitzroy');
    expect(screen.queryByTestId('offer-address-more')).toBeNull();
  });

  it('renders one property-type icon per distinct type in the group', () => {
    render(<OfferCard offer={baseOffer} state="IDLE" onAccept={onAccept} />);
    const icons = screen.getAllByTestId('property-type-icon');
    expect(icons).toHaveLength(2);
    expect(icons[0]).toHaveAttribute('aria-label', 'Apartment');
    expect(icons[1]).toHaveAttribute('aria-label', 'House');
  });

  it('renders a single icon when every property shares a type', () => {
    const offer: MarketplaceOffer = {
      ...baseOffer,
      properties: baseOffer.properties.slice(1),
    };
    render(<OfferCard offer={offer} state="IDLE" onAccept={onAccept} />);
    const icons = screen.getAllByTestId('property-type-icon');
    expect(icons).toHaveLength(1);
    expect(icons[0]).toHaveAttribute('aria-label', 'House');
  });

  it('renders no type icon when the group carries no property type', () => {
    const offer: MarketplaceOffer = {
      ...baseOffer,
      properties: [{ street: '1 A St', suburb: 'Brunswick VIC', propertyType: null }],
    };
    render(<OfferCard offer={offer} state="IDLE" onAccept={onAccept} />);
    expect(screen.queryByTestId('property-type-icon')).toBeNull();
    // The chip keeps a neutral glyph so it does not collapse to bare text.
    expect(screen.getByTestId('property-type-icon-fallback')).toBeInTheDocument();
  });

  it('shows Accept button for IDLE state', () => {
    render(<OfferCard offer={baseOffer} state="IDLE" onAccept={onAccept} />);
    expect(screen.getByTestId('accept-button')).toBeInTheDocument();
  });

  it('calls onAccept when Accept is clicked', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    render(<OfferCard offer={baseOffer} state="IDLE" onAccept={onAccept} />);
    await user.click(screen.getByTestId('accept-button'));
    expect(onAccept).toHaveBeenCalledOnce();
  });

  it('shows ACCEPTED state label', () => {
    render(<OfferCard offer={baseOffer} state="ACCEPTED" onAccept={onAccept} />);
    expect(screen.getByTestId('offer-state-label')).toHaveTextContent('Accepted');
  });

  it('shows CONFLICT state label', () => {
    render(<OfferCard offer={baseOffer} state="CONFLICT" onAccept={onAccept} />);
    expect(screen.getByTestId('offer-state-label')).toHaveTextContent('Already taken');
  });

  it('shows GONE state label', () => {
    render(<OfferCard offer={baseOffer} state="GONE" onAccept={onAccept} />);
    expect(screen.getByTestId('offer-state-label')).toHaveTextContent('No longer available');
  });

  it('shows Accept button for ERROR state so user can retry immediately', () => {
    render(<OfferCard offer={baseOffer} state="ERROR" onAccept={onAccept} />);
    expect(screen.getByTestId('accept-button')).toBeInTheDocument();
    expect(screen.queryByTestId('offer-state-label')).not.toBeInTheDocument();
  });

  it('shows TODAY badge for the Sydney civil date, frozen at a boundary instant', () => {
    // 2026-07-15T15:00Z = 2026-07-16 01:00 in Sydney — the Sydney day has rolled over.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-15T15:00:00Z'));
    render(<OfferCard offer={{ ...baseOffer, scheduledDate: '2026-07-16' }} state="IDLE" onAccept={onAccept} />);
    expect(screen.getByTestId('day-badge')).toHaveTextContent('TODAY');
    vi.useRealTimers();
  });

  it('shows TOMORROW badge for the next Sydney civil date', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-15T15:00:00Z')); // Sydney today = 2026-07-16
    render(<OfferCard offer={{ ...baseOffer, scheduledDate: '2026-07-17' }} state="IDLE" onAccept={onAccept} />);
    expect(screen.getByTestId('day-badge')).toHaveTextContent('TOMORROW');
    vi.useRealTimers();
  });

  it('shows "1 inspection" singular', () => {
    render(
      <OfferCard offer={{ ...baseOffer, groupSize: 1, appointmentCount: 1 }} state="IDLE" onAccept={onAccept} />,
    );
    expect(screen.getByText('1 inspection')).toBeInTheDocument();
  });

  it('shows the per-inspection "From $X" headline when payoutFrom is provided', () => {
    render(
      <OfferCard offer={{ ...baseOffer, payoutFrom: 220 }} state="IDLE" onAccept={onAccept} />,
    );
    expect(screen.getByTestId('payout-from')).toHaveTextContent('From $220');
  });

  it('has role="alert" on state label', () => {
    render(<OfferCard offer={baseOffer} state="ACCEPTED" onAccept={onAccept} />);
    expect(screen.getByTestId('offer-state-label')).toHaveAttribute('role', 'alert');
  });

  it('fades after 3s when ACCEPTED', () => {
    render(<OfferCard offer={baseOffer} state="ACCEPTED" onAccept={onAccept} />);
    const card = screen.getByTestId(`offer-card-${baseOffer.groupId}`);
    expect(card.className).not.toContain('opacity-40');

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(card.className).toContain('opacity-40');
  });
});
