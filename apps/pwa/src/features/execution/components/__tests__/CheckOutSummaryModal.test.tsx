import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CheckOutSummaryModal } from '../CheckOutSummaryModal';

describe('CheckOutSummaryModal (#15)', () => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();

  const props = {
    appointmentCode: 'SPS-0101',
    propertyAddress: '12 Baker St, Newtown NSW 2042',
    timeSlotStart: '09:00',
    timeSlotEnd: '11:00',
    onConfirm,
    onCancel,
  };

  beforeEach(() => {
    onConfirm.mockClear();
    onCancel.mockClear();
  });

  it('summarises the job being checked out of (code, address, window)', () => {
    render(<CheckOutSummaryModal {...props} />);
    expect(screen.getByText('Check out of SPS-0101?')).toBeInTheDocument();
    expect(screen.getByText('12 Baker St, Newtown NSW 2042')).toBeInTheDocument();
    // Window rendered via the shared wall-time formatter (12h "9:00 am – 11:00 am"),
    // not the raw "HH:mm" strings.
    expect(screen.getByText(/9:00\s*am\s*[–-]\s*11:00\s*am/i)).toBeInTheDocument();
  });

  it('calls onConfirm when Check out is clicked', async () => {
    const user = userEvent.setup();
    render(<CheckOutSummaryModal {...props} />);
    await user.click(screen.getByTestId('checkout-summary-confirm'));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('calls onCancel when Not yet is clicked', async () => {
    const user = userEvent.setup();
    render(<CheckOutSummaryModal {...props} />);
    await user.click(screen.getByTestId('checkout-summary-cancel'));
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('calls onCancel when Escape is pressed (shared Sheet behaviour)', async () => {
    const user = userEvent.setup();
    render(<CheckOutSummaryModal {...props} />);
    await user.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('is an accessible dialog named by its title', () => {
    render(<CheckOutSummaryModal {...props} />);
    expect(screen.getByRole('dialog', { name: 'Check out of SPS-0101?' })).toBeInTheDocument();
    expect(screen.getByTestId('checkout-summary-modal')).toBeInTheDocument();
  });
});
