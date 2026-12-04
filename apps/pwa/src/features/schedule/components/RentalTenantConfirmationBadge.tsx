import type { ComponentType } from 'react';
import { CheckCircle2, Clock, HelpCircle, XCircle, type LucideProps } from 'lucide-react';
import type { RentalTenantConfirmationStatus } from '@properfy/shared';
import { Badge, type BadgeProps } from '@/components/ui/Badge';
import { RENTAL_TENANT_CONFIRMATION_STATUS_MAP } from '@/lib/status-colors';

interface RentalTenantConfirmationBadgeProps {
  status: RentalTenantConfirmationStatus;
}

// The two negative outcomes get distinct tones (#10) so neither is missed and
// they are not confused with each other: NO_RESPONSE (silence past the deadline —
// an unresolved risk to chase) is the strong red pill (was a weak gray before),
// while UNAVAILABLE (tenant answered they can't make it — needs a reschedule) is
// amber. They also differ by icon + label (HelpCircle "No response" vs XCircle
// "Unavailable"), so the four real backend states are never collapsed into three.
const tones: Record<RentalTenantConfirmationStatus, NonNullable<BadgeProps['tone']>> = {
  CONFIRMED: 'green',
  PENDING: 'amber',
  UNAVAILABLE: 'amber',
  NO_RESPONSE: 'red',
};

const icons: Record<RentalTenantConfirmationStatus, ComponentType<LucideProps>> = {
  CONFIRMED: CheckCircle2,
  PENDING: Clock,
  UNAVAILABLE: XCircle,
  NO_RESPONSE: HelpCircle,
};

export function RentalTenantConfirmationBadge({ status }: RentalTenantConfirmationBadgeProps) {
  const label = RENTAL_TENANT_CONFIRMATION_STATUS_MAP[status].label;
  const Icon = icons[status];

  return (
    <Badge tone={tones[status]} className="ml-auto shrink-0" data-testid="confirmation-badge">
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {label}
    </Badge>
  );
}
