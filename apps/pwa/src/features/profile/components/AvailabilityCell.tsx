import { Check } from 'lucide-react';
import { cn } from '@properfy/frontend-standards';

interface AvailabilityCellProps {
  active: boolean;
  override: boolean;
  label: string;
  onToggle?: () => void;
}

// Selected cells read as a filled/tinted chip; unselected ones are outlined
// (white + grey border) so the chosen slots are unambiguous at a glance (#28).
const STATE_CLASSES: Record<string, string> = {
  'on-override': 'bg-primary/20 text-primary border border-primary/40',
  'on': 'bg-primary text-primary-foreground',
  'off-override': 'bg-warning/10 text-warning border border-warning/30',
  'off': 'bg-card text-muted-foreground border border-border',
};

const BASE = 'flex items-center justify-center gap-1 rounded text-xs font-medium py-1';

export function AvailabilityCell({ active, override, label, onToggle }: AvailabilityCellProps) {
  const state = active
    ? override ? 'on-override' : 'on'
    : override ? 'off-override' : 'off';

  const content = (
    <>
      {/* A check mark makes the selection legible beyond colour alone (a11y). */}
      {active && (
        <Check size={12} aria-hidden="true" data-testid="availability-check" className="shrink-0" />
      )}
      {label}
    </>
  );

  if (onToggle) {
    return (
      <button
        type="button"
        role="button"
        data-testid="availability-cell"
        data-state={state}
        aria-pressed={active}
        onClick={onToggle}
        // Interactive toggle gets the 44px a11y tap target; the display-only
        // variant below stays compact since it is not a touch affordance.
        className={cn(BASE, STATE_CLASSES[state], 'min-h-touch')}
      >
        {content}
      </button>
    );
  }

  return (
    <div data-testid="availability-cell" data-state={state} className={cn(BASE, STATE_CLASSES[state])}>
      {content}
    </div>
  );
}
