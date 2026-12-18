import { useRef, useState, useCallback, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { NavLink, useLocation } from 'react-router-dom';
import { cn } from '@properfy/frontend-standards';

interface SubmenuItem {
  icon: string;
  label: string;
  to: string;
}

interface SidebarSubmenuProps {
  icon: string;
  label: string;
  items: SubmenuItem[];
  mobile?: boolean;
  onNavigate?: () => void;
}

export function SidebarSubmenu({
  icon,
  label,
  items,
  mobile = false,
  onNavigate,
}: SidebarSubmenuProps) {
  const location = useLocation();
  const isActive = items.some((item) => location.pathname.startsWith(item.to));

  // Desktop-only hover state
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  // Clamped top of the flyout: null until measured, then shifted up so the menu
  // never overflows the viewport bottom (e.g. the Configuration gear near the
  // bottom of the rail whose submenu would otherwise be clipped).
  const [menuTop, setMenuTop] = useState<number | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const close = (event: Event) => {
      // A scroll inside the (possibly overflow-scrollable) flyout must not close
      // it: the capture-phase window listener still receives descendant scroll
      // events even though scroll itself does not bubble. Page/other scrolls and
      // resizes still close it.
      if (event.type === 'scroll' && menuRef.current?.contains(event.target as Node)) return;
      setIsOpen(false);
    };
    window.addEventListener('scroll', close, { capture: true });
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, { capture: true });
      window.removeEventListener('resize', close);
    };
  }, [isOpen]);

  // After the flyout renders, measure it and clamp its top so it stays inside
  // the viewport: when anchoring at the trigger top would push the menu's
  // bottom off-screen, move it up (bounded above by an 8px margin). Runs before
  // paint (useLayoutEffect), so the correction is flicker-free.
  useLayoutEffect(() => {
    if (!isOpen || !anchorRect || !menuRef.current) {
      setMenuTop(null);
      return;
    }
    const margin = 8;
    const height = menuRef.current.getBoundingClientRect().height;
    const maxTop = window.innerHeight - height - margin;
    setMenuTop(Math.max(margin, Math.min(anchorRect.top, maxTop)));
  }, [isOpen, anchorRect]);

  const openSubmenu = useCallback(() => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    if (containerRef.current) {
      setAnchorRect(containerRef.current.getBoundingClientRect());
      setIsOpen(true);
    }
  }, []);

  const scheduleClose = useCallback(() => {
    closeTimerRef.current = setTimeout(() => setIsOpen(false), 150);
  }, []);

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
  }, []);

  if (mobile) {
    return (
      <div className="rounded-lg border border-border-subtle bg-white/60" aria-label={label}>
        <div
          className={cn(
            'flex items-center gap-3 px-4 py-3 text-sm font-semibold',
            isActive ? 'text-real-estate' : 'text-text-primary',
          )}
        >
          <i className={cn('mdi', icon, 'text-xl')} />
          <span>{label}</span>
        </div>
        <div className="border-t border-border-subtle px-2 py-2">
          {items.map((item) => {
            const linkActive = location.pathname.startsWith(item.to);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => onNavigate?.()}
                className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors',
                  linkActive
                    ? 'bg-real-estate/10 font-medium text-real-estate'
                    : 'text-text-primary hover:bg-black/5',
                )}
              >
                <i className={cn('mdi', item.icon, 'text-lg')} />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative w-sidebar px-1 py-2 text-center"
      onMouseEnter={openSubmenu}
      onMouseLeave={scheduleClose}
    >
      <span
        className={cn(
          'absolute left-0 top-[-4px] h-[calc(100%+8px)] w-1 rounded-r transition-colors',
          isActive ? 'bg-realty' : 'bg-transparent',
        )}
      />
      <span className="pointer-events-none absolute right-[15px] top-1/2 -translate-y-1/2 border-l-[5px] border-y-[5px] border-y-transparent border-l-black/20" />
      <button
        ref={triggerRef}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className="block w-full focus:outline-none"
        onKeyDown={(e) => {
          if (e.key === 'Escape') setIsOpen(false);
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openSubmenu();
          }
        }}
      >
        <i
          className={cn(
            'mdi',
            icon,
            'text-2xl transition-opacity',
            isActive || isOpen ? 'text-realty opacity-100' : 'opacity-65 hover:opacity-100 hover:text-realty',
          )}
        />
      </button>

      {isOpen && anchorRect &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            // ARIA APG menu pattern: the menu is a programmatically focusable
            // container (-1, so not a tab stop — the menuitem links carry the
            // tab order). It anchors the Escape handler below, which bubbles
            // from the focused link to close the flyout and restore trigger focus.
            tabIndex={-1}
            style={{
              position: 'fixed',
              top: menuTop ?? anchorRect.top,
              left: anchorRect.right,
              maxHeight: 'calc(100dvh - 16px)',
              overflowY: 'auto',
            }}
            className="z-[60] min-w-[180px] rounded-submenu border border-black/10 bg-white/65 px-5 py-5 text-left shadow-[rgba(0,0,0,0.2)_-2px_6px_12px_0] backdrop-blur-[10px]"
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleClose}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setIsOpen(false);
                triggerRef.current?.focus();
              }
            }}
          >
            <div className="mb-2 text-sm font-semibold text-text-primary">{label}</div>
            {items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                role="menuitem"
                className={({ isActive: linkActive }) =>
                  `relative block py-2.5 text-sm no-underline transition-colors ${
                    linkActive ? 'font-semibold text-realty' : 'text-text-muted hover:text-realty'
                  }`
                }
              >
                {({ isActive: linkActive }) => (
                  <>
                    {linkActive && (
                      <span className="absolute -left-5 top-[5px] h-[30px] w-1 rounded-r bg-realty" />
                    )}
                    <i className={cn('mdi', item.icon, 'mr-2 text-base')} />
                    {item.label}
                  </>
                )}
              </NavLink>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
