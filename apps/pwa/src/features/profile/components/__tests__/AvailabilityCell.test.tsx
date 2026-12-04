import { render, screen, fireEvent } from '@testing-library/react';
import { AvailabilityCell } from '../AvailabilityCell';

describe('AvailabilityCell', () => {
  it('renders ON state when template is true and no override', () => {
    render(<AvailabilityCell active={true} override={false} label="AM" />);
    const cell = screen.getByTestId('availability-cell');
    expect(cell).toHaveAttribute('data-state', 'on');
    expect(cell).toHaveTextContent('AM');
  });

  it('renders ON+override state when template is true and override is true', () => {
    render(<AvailabilityCell active={true} override={true} label="AM" />);
    const cell = screen.getByTestId('availability-cell');
    expect(cell).toHaveAttribute('data-state', 'on-override');
  });

  it('renders OFF state when template is false and no override', () => {
    render(<AvailabilityCell active={false} override={false} label="PM" />);
    const cell = screen.getByTestId('availability-cell');
    expect(cell).toHaveAttribute('data-state', 'off');
    expect(cell).toHaveTextContent('PM');
  });

  it('renders OFF+override (externally scheduled) when template is false but override is true', () => {
    render(<AvailabilityCell active={false} override={true} label="PM" />);
    const cell = screen.getByTestId('availability-cell');
    expect(cell).toHaveAttribute('data-state', 'off-override');
  });

  it('renders as a button and fires onToggle when clickable', () => {
    const onToggle = vi.fn();
    render(<AvailabilityCell active={false} override={false} label="AM" onToggle={onToggle} />);
    const cell = screen.getByRole('button', { name: 'AM' });

    expect(cell).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(cell);

    expect(onToggle).toHaveBeenCalledOnce();
  });

  it('reflects the active state via aria-pressed when clickable', () => {
    render(<AvailabilityCell active={true} override={false} label="PM" onToggle={() => {}} />);
    const cell = screen.getByRole('button', { name: 'PM' });
    expect(cell).toHaveAttribute('aria-pressed', 'true');
  });

  it('gives the interactive toggle a 44px touch target', () => {
    render(<AvailabilityCell active={false} override={false} label="AM" onToggle={() => {}} />);
    expect(screen.getByRole('button', { name: 'AM' }).className).toContain('min-h-touch');
  });

  it('keeps the display-only variant compact (no forced touch target)', () => {
    render(<AvailabilityCell active={true} override={false} label="AM" />);
    expect(screen.getByTestId('availability-cell').className).not.toContain('min-h-touch');
  });

  it('marks an active cell with a check icon, and shows none when off (#28)', () => {
    const { rerender } = render(<AvailabilityCell active override={false} label="AM" />);
    expect(screen.getByTestId('availability-check')).toBeInTheDocument();
    // The visible selection must not change the accessible name.
    expect(screen.getByTestId('availability-cell')).toHaveTextContent('AM');
    rerender(<AvailabilityCell active={false} override={false} label="AM" />);
    expect(screen.queryByTestId('availability-check')).not.toBeInTheDocument();
  });

  it('renders an unselected cell as outlined (white + border), not a muted fill (#28)', () => {
    render(<AvailabilityCell active={false} override={false} label="PM" />);
    const cell = screen.getByTestId('availability-cell');
    expect(cell.className).toContain('border');
    expect(cell.className).not.toContain('bg-muted');
  });
});
