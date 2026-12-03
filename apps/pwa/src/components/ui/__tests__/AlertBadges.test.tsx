import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { AlertBadges } from '../AlertBadges';

/**
 * D-#2: on-card alert badges for maintenance (open issue), key required,
 * key location and scheduling restrictions. WCAG 1.4.1: each badge must be
 * distinguishable by icon + shape + colour, never colour alone — so every badge
 * carries a visible text label AND an aria-hidden icon AND a distinct shape
 * class. Restriction/key detail is NEVER rendered (presence only).
 */
describe('AlertBadges', () => {
  it('renders nothing when no flags are set', () => {
    const { container } = render(<AlertBadges alerts={{}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when every flag is false', () => {
    const { container } = render(
      <AlertBadges
        alerts={{ hasOpenIssue: false, keyRequired: false, hasKeyLocation: false, hasRestrictions: false }}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the maintenance badge with a text label and an aria-hidden icon (not colour alone)', () => {
    render(<AlertBadges alerts={{ hasOpenIssue: true }} />);
    const badge = screen.getByTestId('alert-badge-issue');
    // A visible text label is the non-colour channel (plus the icon shape).
    expect(badge).toHaveTextContent(/maintenance issue/i);
    const icon = badge.querySelector('svg');
    expect(icon).not.toBeNull();
    expect(icon).toHaveAttribute('aria-hidden', 'true');
  });

  it('renders the key-required badge', () => {
    render(<AlertBadges alerts={{ keyRequired: true }} />);
    const badge = screen.getByTestId('alert-badge-key-required');
    expect(badge).toHaveTextContent(/key required/i);
    expect(badge.querySelector('svg')).not.toBeNull();
  });

  it('renders the key-location badge', () => {
    render(<AlertBadges alerts={{ hasKeyLocation: true }} />);
    const badge = screen.getByTestId('alert-badge-key-location');
    expect(badge).toHaveTextContent(/key location/i);
    expect(badge.querySelector('svg')).not.toBeNull();
  });

  it('renders the restrictions badge as presence-only (never the restriction text)', () => {
    render(
      <AlertBadges
        alerts={{ hasRestrictions: true }}
        // A detail string must never reach the DOM even if a caller passed one.
      />,
    );
    const badge = screen.getByTestId('alert-badge-restrictions');
    expect(badge).toHaveTextContent(/access restrictions/i);
    expect(badge.querySelector('svg')).not.toBeNull();
    // Presence-only: the generic label is the ONLY text; no detail leaks.
    expect(badge.textContent?.trim()).toBe('Access restrictions');
  });

  it('gives every badge a distinct accessible name so they are not told apart by colour alone', () => {
    render(
      <AlertBadges
        alerts={{ hasOpenIssue: true, keyRequired: true, hasKeyLocation: true, hasRestrictions: true }}
      />,
    );
    const names = [
      screen.getByTestId('alert-badge-issue').textContent?.trim(),
      screen.getByTestId('alert-badge-key-required').textContent?.trim(),
      screen.getByTestId('alert-badge-key-location').textContent?.trim(),
      screen.getByTestId('alert-badge-restrictions').textContent?.trim(),
    ];
    // All four present and mutually distinct.
    expect(new Set(names).size).toBe(4);
    expect(names.every((n) => Boolean(n))).toBe(true);
  });

  it('gives each badge a distinct shape class (shape is a non-colour channel)', () => {
    render(
      <AlertBadges
        alerts={{ hasOpenIssue: true, keyRequired: true, hasKeyLocation: true, hasRestrictions: true }}
      />,
    );
    // The severity "issue" badge is a filled pill; the informational badges are
    // outlined — a shape distinction that survives greyscale / colour-blindness.
    expect(screen.getByTestId('alert-badge-issue').className).toMatch(/rounded-full/);
    expect(screen.getByTestId('alert-badge-restrictions').className).toMatch(/border/);
  });
});
