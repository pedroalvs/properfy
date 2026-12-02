import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@properfy/shared';
import { LateNoticeSheet } from '../LateNoticeSheet';

const mockMutateAsync = vi.fn();
const mockUseIsOnline = vi.fn();
const mockShowSuccess = vi.fn();
const mockCaptureLocation = vi.fn();

vi.mock('../../hooks/useReportLateNotice', () => ({
  useReportLateNotice: () => ({ mutateAsync: mockMutateAsync, isPending: false }),
}));
vi.mock('@/hooks/useEffectiveTimezone', () => ({
  useEffectiveTimezone: () => 'Australia/Sydney',
}));
vi.mock('@/hooks/useIsOnline', () => ({
  useIsOnline: () => mockUseIsOnline(),
}));
vi.mock('@/hooks/useSnackbar', () => ({
  useSnackbar: () => ({ showSuccess: mockShowSuccess, showError: vi.fn(), showInfo: vi.fn(), dismiss: vi.fn(), messages: [] }),
}));
vi.mock('../../lib/optional-location', () => ({
  captureOptionalLocation: (...args: unknown[]) => mockCaptureLocation(...args),
}));
vi.mock('@/lib/idempotency', () => ({
  generateIdempotencyKey: () => 'idem-late',
}));

function renderSheet(props: Partial<Parameters<typeof LateNoticeSheet>[0]> = {}) {
  return render(
    <LateNoticeSheet
      open
      onOpenChange={props.onOpenChange ?? vi.fn()}
      appointmentId="apt-1"
      appointmentCode="INS-0001"
      propertyAddress="123 Main St"
      timeSlotStart={props.timeSlotStart ?? '09:00'}
      timeSlotEnd={props.timeSlotEnd ?? '10:00'}
      publishedServiceStartAt={props.publishedServiceStartAt}
      tenantPhone={props.tenantPhone}
      inspectorFirstName={props.inspectorFirstName}
    />,
  );
}

async function reportLate(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByLabelText('Traffic'));
  await user.click(screen.getByLabelText('20 minutes late'));
  await user.click(screen.getByTestId('late-notice-send'));
}

describe('LateNoticeSheet', () => {
  beforeEach(() => {
    mockMutateAsync.mockReset().mockResolvedValue({
      estimatedArrivalAt: '2026-11-03T09:20:00.000+11:00',
      minutesLate: 20,
    });
    mockUseIsOnline.mockReset().mockReturnValue(true);
    mockShowSuccess.mockReset();
    mockCaptureLocation.mockReset().mockResolvedValue(null);
  });

  it('offers four reasons, the minutes chips and no note field', () => {
    renderSheet();
    expect(screen.getAllByRole('radio')).toHaveLength(4 + 6); // 4 reason radios + 6 minute chips
    expect(screen.getByLabelText('20 minutes late')).toBeInTheDocument();
    expect(screen.getByLabelText('90 minutes late')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('asks to count from the booked window start when there is no published stop', () => {
    renderSheet({ timeSlotStart: '09:00' });
    expect(screen.getByText('How late will you arrive? (from 09:00)')).toBeInTheDocument();
    expect(screen.getByText('Count from the start of the booked window.')).toBeInTheDocument();
  });

  it('asks to count from the published plan time when a stop is published', () => {
    renderSheet({ publishedServiceStartAt: '2026-11-03T10:15:00.000+11:00' });
    expect(screen.getByText('How late will you arrive? (from 10:15)')).toBeInTheDocument();
    expect(screen.getByText('Count from your planned arrival time.')).toBeInTheDocument();
  });

  it('posts the reason and minutes and confirms with the server ETA; a double tap sends once', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    renderSheet({ onOpenChange });

    await user.click(screen.getByLabelText('Traffic'));
    await user.click(screen.getByLabelText('20 minutes late'));
    const send = screen.getByTestId('late-notice-send');
    fireEvent.click(send);
    fireEvent.click(send);

    await waitFor(() => expect(mockMutateAsync).toHaveBeenCalledTimes(1));
    expect(mockMutateAsync).toHaveBeenCalledWith({
      body: { reason: 'TRAFFIC', minutesLate: 20 },
      idempotencyKey: 'idem-late',
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(mockShowSuccess).toHaveBeenCalledWith(
      "Operations know you'll arrive around 09:20 (about 20 min late).",
    );
  });

  it('shows the server message when the inspector has already checked in (422)', async () => {
    const user = userEvent.setup();
    mockMutateAsync.mockRejectedValue(new ApiError(422, "You've already checked in to this job.", 'LATE_NOTICE_ALREADY_STARTED'));
    renderSheet();

    await user.click(screen.getByLabelText('Traffic'));
    await user.click(screen.getByLabelText('20 minutes late'));
    await user.click(screen.getByTestId('late-notice-send'));

    await waitFor(() =>
      expect(screen.getByTestId('late-notice-error')).toHaveTextContent(
        "You've already checked in to this job.",
      ),
    );
  });

  it('disables the submit and shows the connection alert when offline', () => {
    mockUseIsOnline.mockReturnValue(false);
    renderSheet();
    expect(screen.getByTestId('late-notice-offline')).toBeInTheDocument();
    expect(screen.getByTestId('late-notice-send')).toBeDisabled();
  });

  describe('pre-filled tenant SMS after reporting (C5 #12, manual channel)', () => {
    it('offers a native sms: compose with the inside-window copy when the ETA is still within the window', async () => {
      const user = userEvent.setup();
      const onOpenChange = vi.fn();
      // ETA 09:20 Sydney, window end 10:00 → inside the window.
      mockMutateAsync.mockResolvedValue({
        estimatedArrivalAt: '2026-11-03T09:20:00.000+11:00',
        minutesLate: 20,
      });
      renderSheet({
        onOpenChange,
        timeSlotEnd: '10:00',
        tenantPhone: '+61400000000',
        inspectorFirstName: 'John',
      });

      await reportLate(user);

      // The report fired exactly once and the sheet stayed open to offer the SMS.
      await waitFor(() => expect(screen.getByTestId('late-notice-sms')).toBeInTheDocument());
      expect(mockMutateAsync).toHaveBeenCalledTimes(1);
      expect(onOpenChange).not.toHaveBeenCalled();

      const link = screen.getByTestId('late-notice-sms');
      expect(link.tagName).toBe('A'); // a native compose link, NOT an auto-send button
      const href = link.getAttribute('href') ?? '';
      expect(href.startsWith('sms:')).toBe(true);
      expect(href).toContain('+61400000000');
      const body = decodeURIComponent(href.split('body=')[1] ?? '');
      expect(body).toBe(
        "Hi, it's John, your property inspector. I'm running a bit behind but still expect to be there by 09:20, within your booked window. Thanks for your patience.",
      );

      // Tapping the compose link closes the sheet; nothing else is sent (no F06 / no second mutation).
      await user.click(link);
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(mockMutateAsync).toHaveBeenCalledTimes(1);
    });

    it('uses the outside-window copy when the new ETA is past the window end', async () => {
      const user = userEvent.setup();
      // ETA 10:20 Sydney, window end 10:00 → outside the window.
      mockMutateAsync.mockResolvedValue({
        estimatedArrivalAt: '2026-11-03T10:20:00.000+11:00',
        minutesLate: 45,
      });
      renderSheet({ timeSlotEnd: '10:00', tenantPhone: '+61400000000', inspectorFirstName: 'John' });

      await reportLate(user);

      const link = await screen.findByTestId('late-notice-sms');
      const body = decodeURIComponent((link.getAttribute('href') ?? '').split('body=')[1] ?? '');
      expect(body).toBe(
        "Hi, it's John, your property inspector. I'm running late and now expect to arrive around 10:20. Sorry for the delay - thanks for your patience.",
      );
    });

    it('closes without an SMS step when there is no tenant phone (unchanged behaviour)', async () => {
      const user = userEvent.setup();
      const onOpenChange = vi.fn();
      renderSheet({ onOpenChange }); // no tenantPhone

      await reportLate(user);

      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(screen.queryByTestId('late-notice-sms')).not.toBeInTheDocument();
      expect(mockShowSuccess).toHaveBeenCalledWith(
        "Operations know you'll arrive around 09:20 (about 20 min late).",
      );
    });
  });
});
