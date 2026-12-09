import type { InspectorDocumentKind } from '@properfy/shared';

/**
 * One verified (approved) document whose expiry falls in the window the reminder
 * sweep scans. `expiresAt` is a civil date (YYYY-MM-DD). Read from the inspector's
 * verified columns (`insurance_expires_at` / `police_check_expires_at`) — the
 * reminder is driven by the live verified value, not by submission history.
 */
export interface VerifiedDocumentExpiry {
  inspectorId: string;
  inspectorName: string;
  documentType: InspectorDocumentKind;
  expiresAt: string;
}

export interface IInspectorVerifiedExpiryReader {
  /**
   * Active inspectors whose verified insurance/police-check expiry is a civil
   * date in [fromCivil, toCivil] inclusive. Used by the daily reminder + lapse
   * sweep; the caller classifies each row by how its expiry relates to today.
   */
  findVerifiedExpiringBetween(
    fromCivil: string,
    toCivil: string,
  ): Promise<VerifiedDocumentExpiry[]>;
}
