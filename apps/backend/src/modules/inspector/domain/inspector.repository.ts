import type { Prisma } from '@prisma/client';
import type { PaymentSettings, ServiceTypeEntry, AvailabilityTemplate } from '@properfy/shared';
import type { InspectorEntity } from './inspector.entity';

export interface InspectorFilters {
  status?: string;
  search?: string;
  region?: string;
  serviceTypeId?: string;
  tenantId?: string;
  // F01-1: AM/OP-only filter to inspectors whose base address is not located
  // (base_lat IS NULL). The use case ignores it for CL_* actors.
  missingBaseAddress?: boolean;
}

/**
 * F01-1 app-state heartbeat input (contract 00.10). Applied in a single SQL
 * statement by the repository: last-seen and version always, push derived from
 * the browser permission, install stamped on the first `standalone` only.
 */
export interface RecordAppStateParams {
  id: string;
  now: Date;
  displayMode: 'standalone' | 'browser';
  appVersion: string;
  // F04-2 (00.2, R-F01-02): when true, stamp `onboarding_completed_at` once
  // (COALESCE) within the same single statement; when false, leave it untouched.
  onboardingCompleted: boolean;
}

export interface PaginationParams {
  page: number;
  pageSize: number;
  sortBy?: string;
  sortOrder: 'asc' | 'desc';
}

export interface IInspectorRepository {
  findById(id: string): Promise<InspectorEntity | null>;
  findByEmail(email: string): Promise<InspectorEntity | null>;
  findByUserId(userId: string): Promise<InspectorEntity | null>;
  linkUserId(inspectorId: string, userId: string): Promise<void>;
  findAll(
    filters: InspectorFilters,
    pagination: PaginationParams,
  ): Promise<InspectorEntity[]>;
  count(filters: InspectorFilters): Promise<number>;
  save(inspector: InspectorEntity): Promise<void>;
  update(
    id: string,
    data: Partial<{
      name: string;
      email: string;
      phone: string | null;
      status: string;
      paymentSettingsJson: PaymentSettings;
      serviceTypesJson: ServiceTypeEntry[];
      fullName: string | null;
      address: Record<string, unknown> | null;
      // F01-1: base coordinates are written atomically with the address — both set
      // on a successful geocode, both cleared (with baseGeocodedAt) when it fails.
      baseLat: number | null;
      baseLng: number | null;
      baseGeocodedAt: Date | null;
      deletedAt: Date | null;
      photoStorageKey: string | null;
      // Verified document columns, promoted on an approved document submission (D-#27).
      insuranceFileKey: string | null;
      insuranceExpiresAt: Date | null;
      policeCheckFileKey: string | null;
      policeCheckExpiresAt: Date | null;
      insuranceMetaJson: Record<string, unknown> | null;
      policeCheckMetaJson: Record<string, unknown> | null;
    }>,
    // D-#27: an approved document submission promotes the verified columns inside
    // the same transaction that flips the submission status (atomic promotion).
    tx?: Prisma.TransactionClient,
  ): Promise<void>;
  /**
   * F01-1 heartbeat. Performs the whole update in one SQL statement and returns
   * the number of rows affected (0 ⇒ the inspector is missing or soft-deleted).
   */
  recordAppState(params: RecordAppStateParams): Promise<number>;
  findByRegionId(regionId: string): Promise<InspectorEntity[]>;
  /**
   * F05-1 Live Day alert overrides (`inspectors.alert_overrides_json`, platform-scoped,
   * no `tenant_id`). `getAlertOverrides` returns the raw stored JSON (`null` when unset
   * or the inspector is missing/soft-deleted); `setAlertOverrides` writes it (or clears
   * it with `null`) and returns `false` when no row matched.
   */
  getAlertOverrides(id: string): Promise<unknown>;
  setAlertOverrides(id: string, value: unknown | null): Promise<boolean>;
  getAvailabilityTemplate(inspectorId: string): Promise<AvailabilityTemplate>;
  updateAvailabilityTemplate(
    inspectorId: string,
    template: AvailabilityTemplate,
    tx?: Prisma.TransactionClient,
  ): Promise<void>;
}
