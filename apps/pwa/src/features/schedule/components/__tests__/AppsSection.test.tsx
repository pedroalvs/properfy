import { render, screen, fireEvent, act } from '@testing-library/react';
import type { AppointmentApp } from '@properfy/shared';
import {
  AppsSection,
  CREDENTIAL_MASK,
  REVEAL_DURATION_MS,
  CLIPBOARD_CLEAR_DELAY_MS,
} from '../AppsSection';

function makeApp(overrides: Partial<AppointmentApp> = {}): AppointmentApp {
  return {
    id: 'a1',
    name: 'Airbnb',
    username: 'host@example.com',
    password: 's3cr3t',
    needsAuthCode: false,
    appUrl: null,
    instructionsUrl: null,
    instructionsPassword: null,
    ...overrides,
  };
}

describe('AppsSection', () => {
  it('renders nothing when there are no apps', () => {
    const { container } = render(<AppsSection apps={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders each app name', () => {
    render(<AppsSection apps={[makeApp(), makeApp({ id: 'a2', name: 'Booking' })]} />);
    expect(screen.getByText('Airbnb')).toBeInTheDocument();
    expect(screen.getByText('Booking')).toBeInTheDocument();
  });

  it('masks username and password by default — plaintext is not shown (C3 #14)', () => {
    render(<AppsSection apps={[makeApp()]} />);
    expect(screen.getByTestId('apps-section-username-value')).toHaveTextContent(CREDENTIAL_MASK);
    expect(screen.getByTestId('apps-section-password-value')).toHaveTextContent(CREDENTIAL_MASK);
    expect(screen.queryByText('host@example.com')).toBeNull();
    expect(screen.queryByText('s3cr3t')).toBeNull();
  });

  it('reveals a field on the eye toggle, then auto-hides it after the timeout', () => {
    vi.useFakeTimers();
    try {
      render(<AppsSection apps={[makeApp()]} />);
      expect(screen.getByTestId('apps-section-password-value')).toHaveTextContent(CREDENTIAL_MASK);

      fireEvent.click(screen.getByTestId('apps-section-password-reveal'));
      expect(screen.getByTestId('apps-section-password-value')).toHaveTextContent('s3cr3t');

      act(() => {
        vi.advanceTimersByTime(REVEAL_DURATION_MS);
      });
      expect(screen.getByTestId('apps-section-password-value')).toHaveTextContent(CREDENTIAL_MASK);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hides again when the eye is tapped a second time (before the timeout)', () => {
    vi.useFakeTimers();
    try {
      render(<AppsSection apps={[makeApp()]} />);
      const toggle = screen.getByTestId('apps-section-password-reveal');

      fireEvent.click(toggle);
      expect(screen.getByTestId('apps-section-password-value')).toHaveTextContent('s3cr3t');

      fireEvent.click(toggle);
      expect(screen.getByTestId('apps-section-password-value')).toHaveTextContent(CREDENTIAL_MASK);
    } finally {
      vi.useRealTimers();
    }
  });

  it('copies the field value to the clipboard from the copy button', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    try {
      render(<AppsSection apps={[makeApp({ needsAuthCode: true })]} />);

      fireEvent.click(screen.getByTestId('apps-section-password-copy'));
      expect(writeText).toHaveBeenCalledWith('s3cr3t');

      fireEvent.click(screen.getByTestId('apps-section-username-copy'));
      expect(writeText).toHaveBeenCalledWith('host@example.com');

      // Flush the copy promise so the "copied" state settles inside act().
      await act(async () => {
        await Promise.resolve();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('clears the clipboard best-effort a short time after a copy (C3 #14)', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    try {
      render(<AppsSection apps={[makeApp()]} />);

      fireEvent.click(screen.getByTestId('apps-section-password-copy'));
      expect(writeText).toHaveBeenCalledWith('s3cr3t');
      expect(writeText).not.toHaveBeenCalledWith('');
      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        vi.advanceTimersByTime(CLIPBOARD_CLEAR_DELAY_MS);
      });
      expect(writeText).toHaveBeenCalledWith('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not throw when the clipboard API is unavailable', () => {
    Object.assign(navigator, { clipboard: undefined });
    render(<AppsSection apps={[makeApp()]} />);
    expect(() => fireEvent.click(screen.getByTestId('apps-section-password-copy'))).not.toThrow();
  });

  it('renders one item per app', () => {
    render(<AppsSection apps={[makeApp(), makeApp({ id: 'a2' })]} />);
    expect(screen.getAllByTestId('apps-section-item')).toHaveLength(2);
  });

  it('renders all new rows when the fields are present (instructions password masked)', () => {
    render(
      <AppsSection
        apps={[
          makeApp({
            needsAuthCode: true,
            appUrl: 'https://app.example.com',
            instructionsUrl: 'https://docs.example.com',
            instructionsPassword: 'openme',
          }),
        ]}
      />,
    );
    expect(screen.getByTestId('apps-section-auth-code-required')).toHaveTextContent(
      'Requires authentication code',
    );
    expect(screen.getByTestId('apps-section-instructions-password-value')).toHaveTextContent(
      CREDENTIAL_MASK,
    );
    expect(screen.queryByText('openme')).toBeNull();

    const openApp = screen.getByTestId('apps-section-open-app');
    expect(openApp).toHaveAttribute('href', 'https://app.example.com');
    expect(openApp).toHaveAttribute('target', '_blank');
    expect(openApp).toHaveAttribute('rel', 'noreferrer');

    const instructions = screen.getByTestId('apps-section-instructions');
    expect(instructions).toHaveAttribute('href', 'https://docs.example.com');
  });

  it('hides new rows when the fields are null', () => {
    render(<AppsSection apps={[makeApp()]} />);
    expect(screen.queryByTestId('apps-section-auth-code-required')).not.toBeInTheDocument();
    expect(screen.queryByTestId('apps-section-instructions-password-value')).not.toBeInTheDocument();
    expect(screen.queryByTestId('apps-section-open-app')).not.toBeInTheDocument();
    expect(screen.queryByTestId('apps-section-instructions')).not.toBeInTheDocument();
  });

  it('renders the auth code notice as static text, not a tap-to-copy target', () => {
    render(<AppsSection apps={[makeApp({ needsAuthCode: true })]} />);
    const notice = screen.getByTestId('apps-section-auth-code-required');
    expect(notice.tagName).toBe('P');
    expect(notice.closest('button')).toBeNull();
  });
});
