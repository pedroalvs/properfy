import type { DayPlanStop } from '@properfy/shared';

export type CallContact = NonNullable<DayPlanStop['primaryContact']>;
type ContactRole = CallContact['role'];

/** Human label for a contact role (L-F04-08). `OTHER` has no parenthetical. */
const ROLE_LABELS: Record<ContactRole, string | null> = {
  RENTAL_TENANT: 'tenant',
  RENTAL_TENANT_REPRESENTATIVE: "tenant's representative",
  HOUSEKEEPER: 'housekeeper',
  PROPERTY_MANAGER: 'property manager',
  BROKER: 'broker',
  OTHER: null,
};

/**
 * "Call {name} ({role})" (no parenthetical for `OTHER`). Shared so the day-plan
 * card and the execution action-bar menu label the call the same way. The call
 * action itself lives in the action-bar ⋮ menu (`AppointmentActionBar`); this
 * module keeps only the shared label helper and the `CallContact` type.
 */
export function formatCallLabel(contact: CallContact): string {
  const label = ROLE_LABELS[contact.role];
  return label ? `Call ${contact.name} (${label})` : `Call ${contact.name}`;
}
