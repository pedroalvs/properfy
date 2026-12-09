import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MoreVertical } from 'lucide-react';
import { Button } from '@/components/ui/Button';

interface MoreActionsMenuProps {
  /**
   * Human-friendly appointment code used in the a11y labels ("More actions for
   * {label}" / "Actions for {label}"). Never a raw id.
   */
  label: string;
  /** `data-testid` for the kebab trigger button (e.g. `card-more-actions`). */
  triggerTestId: string;
  /** Optional `data-tour` anchor for the trigger (e.g. `today-more-actions`). */
  triggerTourId?: string;
  /**
   * The menu items, as a render function receiving `close` so an item can
   * collapse the menu after acting (the F03-3 sheets open on click).
   */
  children: (close: () => void) => ReactNode;
}

/**
 * The shared "More actions" kebab menu: a trigger button plus an upward-opening
 * dropdown that closes on Escape or an outside pointer-down. Extracted from
 * `AppointmentActionBar` so the appointment-detail bottom bar reuses the exact
 * same menu behaviour (C2 #7) instead of a second bespoke dropdown. Opens upward
 * (`bottom-full`) because every host places the kebab in a bottom action row.
 */
export function MoreActionsMenu({ label, triggerTestId, triggerTourId, children }: MoreActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div className="relative" ref={menuRef}>
      <Button
        variant="outlined"
        className="min-h-touch min-w-touch px-3"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`More actions for ${label}`}
        onClick={() => setOpen((value) => !value)}
        data-testid={triggerTestId}
        data-tour={triggerTourId}
      >
        <MoreVertical className="h-5 w-5" aria-hidden="true" />
      </Button>

      {open && (
        <div
          role="menu"
          aria-label={`Actions for ${label}`}
          // Opens upward (bottom-full) so the menu stays above the action row and
          // is not clipped by a card's overflow-hidden nor hidden under the fixed
          // bottom bar on the appointment detail.
          className="absolute bottom-full right-0 z-50 mb-1 w-56 overflow-hidden rounded-card border border-border bg-card shadow-lg"
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}
