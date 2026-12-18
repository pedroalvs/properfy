import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SidebarSubmenu } from './SidebarSubmenu';

vi.mock('@/config/env', () => ({
  env: { apiBaseUrl: 'http://localhost:3000' },
}));

const ITEMS = [
  { icon: 'mdi-cog', label: 'General', to: '/settings/general' },
  { icon: 'mdi-palette', label: 'Appearance', to: '/settings/appearance' },
];

function renderDesktop(label = 'Configuration') {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <SidebarSubmenu icon="mdi-cog-outline" label={label} items={ITEMS} />
    </MemoryRouter>,
  );
}

describe('SidebarSubmenu (desktop)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders trigger button with correct aria attributes when closed', () => {
    renderDesktop();
    const trigger = screen.getByRole('button', { name: /configuration/i });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens submenu portal into document.body on mouseenter', () => {
    renderDesktop();
    const container = screen.getByRole('button', { name: /configuration/i }).closest('div')!;
    fireEvent.mouseEnter(container);
    const menu = document.body.querySelector('[role="menu"]');
    expect(menu).not.toBeNull();
    expect(menu).toHaveTextContent('General');
  });

  it('sets aria-expanded to true when submenu is open', () => {
    renderDesktop();
    const container = screen.getByRole('button', { name: /configuration/i }).closest('div')!;
    fireEvent.mouseEnter(container);
    const trigger = screen.getByRole('button', { name: /configuration/i });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps submenu open when cursor moves from trigger to submenu (hover continuity)', () => {
    renderDesktop();
    const container = screen.getByRole('button', { name: /configuration/i }).closest('div')!;
    fireEvent.mouseEnter(container);
    // Cursor leaves trigger container
    fireEvent.mouseLeave(container);
    // Before 150ms close delay, cursor enters portal
    const menu = document.body.querySelector('[role="menu"]')!;
    fireEvent.mouseEnter(menu);
    // Advance past the close delay
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(document.body.querySelector('[role="menu"]')).not.toBeNull();
  });

  it('closes submenu after cursor leaves both trigger and submenu', () => {
    renderDesktop();
    const container = screen.getByRole('button', { name: /configuration/i }).closest('div')!;
    fireEvent.mouseEnter(container);
    fireEvent.mouseLeave(container);
    // Do NOT enter the portal — let the timer fire
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(document.body.querySelector('[role="menu"]')).toBeNull();
  });

  it('renders the menu container as a programmatically focusable element', () => {
    renderDesktop();
    const container = screen.getByRole('button', { name: /configuration/i }).closest('div')!;
    fireEvent.mouseEnter(container);
    const menu = document.body.querySelector('[role="menu"]')!;
    // Focusable (-1) so the APG menu pattern's Escape/focus handling is valid,
    // but kept out of the tab order — the menuitem links carry it.
    expect(menu).toHaveAttribute('tabindex', '-1');
  });

  it('closes submenu and returns focus to trigger on Escape', () => {
    renderDesktop();
    const container = screen.getByRole('button', { name: /configuration/i }).closest('div')!;
    fireEvent.mouseEnter(container);
    const menu = document.body.querySelector('[role="menu"]')!;
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(document.body.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /configuration/i }));
  });

  it('shifts the flyout up when anchoring at the trigger top would clip it below the viewport', () => {
    // Trigger near the bottom of a short viewport, with a tall menu: anchoring
    // at the trigger top (400) would push the menu's bottom (700) past the
    // viewport bottom (500), so it must move up to innerHeight - height - margin.
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true });
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const isMenu = this.getAttribute('role') === 'menu';
        const rect = isMenu
          ? { top: 0, left: 0, right: 180, bottom: 300, width: 180, height: 300 }
          : { top: 400, left: 0, right: 75, bottom: 440, width: 75, height: 40 };
        return { ...rect, x: rect.left, y: rect.top, toJSON: () => rect } as DOMRect;
      });

    try {
      renderDesktop();
      const container = screen.getByRole('button', { name: /configuration/i }).closest('div')!;
      fireEvent.mouseEnter(container);
      const menu = document.body.querySelector('[role="menu"]') as HTMLElement;
      // maxTop = 500 - 300 - 8 = 192, well above the trigger top of 400.
      expect(menu.style.top).toBe('192px');
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, 'innerHeight', { value: originalInnerHeight, configurable: true });
    }
  });

  it('does not close when scrolling inside the flyout, but closes on an outside scroll', () => {
    renderDesktop();
    const container = screen.getByRole('button', { name: /configuration/i }).closest('div')!;
    fireEvent.mouseEnter(container);
    const menu = document.body.querySelector('[role="menu"]') as HTMLElement;
    // A scroll originating inside the (overflow-scrollable) menu must keep it open,
    // even though the capture-phase window listener receives descendant scrolls.
    fireEvent.scroll(menu);
    expect(document.body.querySelector('[role="menu"]')).not.toBeNull();
    // A scroll elsewhere on the page still closes it.
    fireEvent.scroll(document.body);
    expect(document.body.querySelector('[role="menu"]')).toBeNull();
  });
});
