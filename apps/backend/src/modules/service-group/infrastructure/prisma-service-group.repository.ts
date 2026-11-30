import { Prisma } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import type { ServiceGroupStatus as PrismaServiceGroupStatus } from '@prisma/client';
import type { AppointmentStatus as PrismaAppointmentStatus } from '@prisma/client';
import { ServiceGroupEntity } from '../domain/service-group.entity';
import type {
  IServiceGroupRepository,
  ServiceGroupFilters,
  ServiceGroupListItem,
  PaginationParams,
  ServiceGroupWithAppointments,
  ServiceGroupMapAppointment,
  GroupAppointmentConfirmationRow,
  MarketplaceOffer,
  MarketplaceOfferProperty,
  MarketplaceOfferDetail,
  PortalEligibleGroupMember,
  PortalWindowReservation,
} from '../domain/service-group.repository';
import type { PropertyType, ServiceGroupStatus } from '@properfy/shared';
import type { EarlyAccessParams, EarlyAccessGroupState } from '../domain/early-access';
import {
  computeCentroid,
  isRentalTenantNotificationsEnabled,
  TERMINAL_APPOINTMENT_STATUSES,
} from '@properfy/shared';
import { phoneColumnSearchClauses } from '../../../shared/infrastructure/phone-search-clause';
import { ADDABLE_GROUP_STATUSES, LINKABLE_GROUP_STATUSES, TERMINAL_GROUP_STATUSES } from '../domain/service-group.validator';
import { computeWindowAvailability } from '../domain/portal-slot-capacity';
import { formatDate, startOfPlatformToday } from '../../../shared/domain/timezone-date';
import { platformNowTimeHHmm, platformTodayDateStr } from '../domain/offer-availability';

/** Same idiom as prisma-confirmation-cycle.repository.ts — the tx client is a narrowed PrismaClient. */
type DbClient = PrismaClient | Prisma.TransactionClient;

/**
 * A service group is tenant-agnostic — its tenant set is derived from the
 * linked appointments. `primaryTenantId` is the single agency when the group
 * is single-agency, else null (mixed/cross-agency group).
 */
function deriveTenants(tenantIds: Array<string | null | undefined>): {
  tenantIds: string[];
  primaryTenantId: string | null;
} {
  const distinct = [...new Set(tenantIds.filter((t): t is string => !!t))];
  return { tenantIds: distinct, primaryTenantId: distinct.length === 1 ? distinct[0]! : null };
}

/** Distinct agencies (id + name) from a group's appointments, in first-seen order. */
function deriveAgencies(
  appointments: Array<{ tenant_id?: string | null; tenant?: { name?: string | null } | null }>,
): Array<{ id: string; name: string }> {
  const byId = new Map<string, string>();
  for (const a of appointments) {
    if (a.tenant_id && !byId.has(a.tenant_id)) byId.set(a.tenant_id, a.tenant?.name ?? '');
  }
  return [...byId].map(([id, name]) => ({ id, name }));
}

/**
 * Marketplace offer tenant label, derived from the group's appointments:
 * a single agency → its id + name; multiple → null id + "Multiple agencies".
 */
function deriveOfferTenant(
  appointments: Array<{ tenant_id?: string | null; tenant?: { name?: string | null } | null }>,
): { tenantId: string | null; tenantName: string } {
  const { primaryTenantId } = deriveTenants(appointments.map((a) => a.tenant_id));
  if (primaryTenantId) {
    const name = appointments.find((a) => a.tenant_id === primaryTenantId)?.tenant?.name ?? '';
    return { tenantId: primaryTenantId, tenantName: name };
  }
  return { tenantId: null, tenantName: 'Multiple agencies' };
}

/**
 * The map pin for a marketplace offer: the mean of its properties' own
 * coordinates, or null when none of them is geocoded.
 *
 * This used to be looked up by suburb name in a bundled 110-entry table, which
 * failed two ways at once. A suburb missing from the table produced a null
 * centroid and the offer vanished from the inspector's map without a trace;
 * worse, two groups naming different suburbs could both fall back to the one
 * suburb they had in common and land on byte-identical coordinates, so one pin
 * silently covered the other. Properties carry real lat/lng, and marketplace
 * eligibility already requires `p.coordinates IS NOT NULL`, so the accurate
 * answer was available the whole time.
 *
 * Soft-deleted properties are left out for the same reason the detail view
 * refuses to expose their address: a removed property must not tug the pin
 * toward a location the inspector is no longer meant to see.
 */
function deriveOfferCentroid(
  appointments: Array<{ property?: { lat?: unknown; lng?: unknown; deleted_at?: Date | null } | null }>,
): { lat: number; lng: number } | null {
  const points = appointments
    .filter((a) => a.property != null && a.property.deleted_at == null)
    .map((a) => ({
      latitude: a.property!.lat != null ? Number(a.property!.lat) : null,
      longitude: a.property!.lng != null ? Number(a.property!.lng) : null,
    }));

  const centroid = computeCentroid(points);
  return centroid ? { lat: centroid.latitude, lng: centroid.longitude } : null;
}

/**
 * Appointments whose property is still live.
 *
 * The rule for a marketplace offer is that its **group-level aggregates** —
 * suburbs, addresses, the map pin — describe properties that still exist.
 * Mixing that with per-appointment data is what let a removed property put a
 * suburb on the offer card that nothing on the map or in the address list
 * backed up.
 *
 * Two other shapes carry a soft-deleted property rather than dropping it, and
 * each blanks a different amount — do not assume one rule covers all three:
 *  - the DETAIL `appointments[]` mapper keeps `suburb` visible and withholds
 *    `street`/`coordinates` (the older contract);
 *  - `deriveOfferProperties` below blanks `street`, `suburb` AND
 *    `propertyType`, keeping the entry only so the array length still matches
 *    `appointmentCount`.
 */
function liveProperties<T extends { property?: { deleted_at?: Date | null } | null }>(
  appointments: T[],
): T[] {
  return appointments.filter((a) => a.property != null && a.property.deleted_at == null);
}

/**
 * One entry per appointment — including those whose property is missing or
 * soft-deleted, which come back blanked rather than dropped. Keeping the arity
 * equal to `appointmentCount` is what lets the PWA card say "+N more addresses"
 * without a second count; it filters the blanks itself when picking one to show.
 * Suburb is joined with state to match the offer-detail mapper.
 */
function deriveOfferProperties(
  appointments: Array<{
    property?: {
      street?: string | null;
      suburb?: string | null;
      state?: string | null;
      type?: PropertyType | null;
      deleted_at?: Date | null;
    } | null;
  }>,
): MarketplaceOfferProperty[] {
  return appointments.map((a) => {
    const property = a.property;
    const isLive = property != null && property.deleted_at == null;
    if (!isLive) return { street: '', suburb: '', propertyType: null };
    return {
      street: property.street ?? '',
      suburb: [property.suburb, property.state].filter(Boolean).join(' '),
      propertyType: property.type ?? null,
    };
  });
}

/** Distinct suburbs of a group's live properties, in first-seen order. */
function deriveOfferSuburbs(
  appointments: Array<{ property?: { suburb?: string | null; deleted_at?: Date | null } | null }>,
): string[] {
  return [
    ...new Set(liveProperties(appointments).map((a) => a.property!.suburb).filter(Boolean)),
  ] as string[];
}

/**
 * The "from" price for an offer: the MINIMUM per-appointment payout among
 * appointments that carry a POSITIVE payout. Null and non-positive amounts are
 * skipped — mirroring how `payoutEstimate` treats a zero total as "unknown"
 * (→ null) — so an offer with no priced appointment reports `null`, never "$0".
 * Exported for unit testing.
 */
export function deriveOfferPayoutFrom(
  appointments: Array<{ payout_amount?: unknown }>,
): number | null {
  let min: number | null = null;
  for (const a of appointments) {
    if (a.payout_amount == null) continue;
    const val = parseFloat(String(a.payout_amount));
    if (!(val > 0)) continue;
    if (min === null || val < min) min = val;
  }
  return min;
}

/**
 * `groupSize` is passed in rather than read off `row`: there is no stored
 * column for it any more, and each caller derives it differently — `findById`
 * already has the appointment rows in hand, `findAll` asks for a count. Making
 * it a required parameter is what stops a third caller from quietly
 * reintroducing a stale field.
 */
function mapToEntity(row: any, groupSize: number): ServiceGroupEntity {
  return new ServiceGroupEntity({
    id: row.id,
    groupNumber: row.group_number,
    serviceTypeId: row.service_type_id,
    status: row.status as ServiceGroupStatus,
    groupSize,
    offeredCount: row.offered_count,
    confirmedCount: row.confirmed_count,
    scheduledDate: row.scheduled_date,
    timeWindow: row.time_window,
    regionName: row.region_name ?? null,
    description: row.description ?? null,
    assignedInspectorId: row.assigned_inspector_id,
    serviceRegionId: row.service_region_id,
    publishedAt: row.published_at,
    assignedAt: row.assigned_at,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export class PrismaServiceGroupRepository implements IServiceGroupRepository {
  constructor(
    private readonly prisma: PrismaClient,
  ) {}

  /** Caller's transaction when supplied, the global client otherwise. */
  private db(tx?: Prisma.TransactionClient): DbClient {
    return tx ?? this.prisma;
  }

  async findIdsByStatuses(statuses: string[]): Promise<string[]> {
    const rows = await this.prisma.serviceGroup.findMany({
      where: { status: { in: statuses as PrismaServiceGroupStatus[] } },
      select: { id: true },
      // Oldest schedule first so a backlog is worked through in a stable order.
      orderBy: { scheduled_date: 'asc' },
    });
    return rows.map((r) => r.id);
  }

  async findById(
    id: string,
    _tenantId: string | null,
  ): Promise<ServiceGroupWithAppointments | null> {
    // Groups are tenant-agnostic; AM/OP are cross-tenant and CL roles have no
    // group access, so the legacy tenant scope is a no-op (kept for the port).
    const row = await this.prisma.serviceGroup.findFirst({
      where: { id },
      include: {
        assigned_inspector: {
          select: { id: true, name: true },
        },
        appointments: {
          // Soft-deleted appointments keep their `service_group_id` —
          // `delete-appointment` sets `deleted_at` without unlinking — so
          // without this filter they stay in the group's membership and get
          // counted, validated and scheduled as if they still existed.
          where: { deleted_at: null },
          select: {
            id: true,
            appointment_number: true,
            status: true,
            scheduled_date: true,
            service_type_id: true,
            tenant_id: true,
            tenant: { select: { name: true } },
            property_id: true,
            service_group_id: true,
            // A member's own slot and confirmation state: the group's schedule
            // cascade clamps the former into a changed window, and decides from
            // the latter whether the rental tenant has to be told.
            time_slot_start: true,
            time_slot_end: true,
            rental_tenant_confirmation_status: true,
            active_confirmation_cycle_id: true,
            property: {
              select: { street: true, suburb: true, property_code: true },
            },
          },
        },
      },
    });

    if (!row) return null;

    const { tenantIds, primaryTenantId } = deriveTenants(
      row.appointments.map((a: any) => a.tenant_id),
    );
    const agencies = deriveAgencies(row.appointments);

    return {
      // Counting the rows we just fetched (rather than issuing a separate
      // `_count`) is what guarantees the size can never contradict the
      // `appointments` array returned beside it in the same payload.
      group: mapToEntity(row, row.appointments.length),
      assignedInspectorName: row.assigned_inspector?.name ?? null,
      tenantIds,
      primaryTenantId,
      agencies,
      appointments: row.appointments.map((a: any) => ({
        id: a.id,
        appointmentNumber: a.appointment_number,
        status: a.status,
        serviceTypeId: a.service_type_id,
        tenantId: a.tenant_id,
        propertyId: a.property_id,
        serviceGroupId: a.service_group_id,
        scheduledDate: a.scheduled_date,
        timeSlotStart: a.time_slot_start,
        timeSlotEnd: a.time_slot_end,
        rentalTenantConfirmationStatus: a.rental_tenant_confirmation_status,
        activeConfirmationCycleId: a.active_confirmation_cycle_id ?? null,
        propertyAddress: a.property ? `${a.property.street}, ${a.property.suburb}` : null,
        propertyCode: a.property?.property_code ?? null,
      })),
    };
  }

  async findAll(
    filters: ServiceGroupFilters,
    pagination: PaginationParams,
  ): Promise<ServiceGroupListItem[]> {
    const where = this.buildWhere(filters);
    const rows = await this.prisma.serviceGroup.findMany({
      where,
      include: {
        assigned_inspector: {
          select: { id: true, name: true },
        },
        // The list does not fetch appointment rows, so the size comes from a
        // filtered relation count — same `deleted_at: null` semantics as the
        // detail read, so list and detail can never report different numbers.
        _count: { select: { appointments: { where: { deleted_at: null } } } },
      },
      skip: (pagination.page - 1) * pagination.pageSize,
      take: pagination.pageSize,
      orderBy: {
        [this.mapSortBy(pagination.sortBy)]: pagination.sortOrder,
      },
    });
    const tenantByGroup = await this.deriveTenantInfoByGroup(rows.map((r: any) => r.id));
    return rows.map((row: any) => {
      const info = tenantByGroup.get(row.id);
      return {
        group: mapToEntity(row, row._count?.appointments ?? 0),
        assignedInspectorName: row.assigned_inspector?.name ?? null,
        primaryTenantId: info?.primaryTenantId ?? null,
        agencies: info?.agencies ?? [],
      };
    });
  }

  /**
   * Batch-derive each group's tenant info from its linked appointments — one
   * query, no N+1: the distinct agencies, and the primary tenant (single agency
   * id, or null when the group spans multiple agencies).
   */
  private async deriveTenantInfoByGroup(
    groupIds: string[],
  ): Promise<Map<string, { primaryTenantId: string | null; agencies: Array<{ id: string; name: string }> }>> {
    const result = new Map<string, { primaryTenantId: string | null; agencies: Array<{ id: string; name: string }> }>();
    if (groupIds.length === 0) return result;
    const rows = await this.prisma.appointment.findMany({
      where: { service_group_id: { in: groupIds }, deleted_at: null },
      select: { service_group_id: true, tenant_id: true, tenant: { select: { name: true } } },
      distinct: ['service_group_id', 'tenant_id'],
    });
    const byGroup = new Map<string, Map<string, string>>();
    for (const r of rows) {
      if (!r.service_group_id) continue;
      const agencyMap = byGroup.get(r.service_group_id) ?? new Map<string, string>();
      if (!agencyMap.has(r.tenant_id)) agencyMap.set(r.tenant_id, r.tenant?.name ?? '');
      byGroup.set(r.service_group_id, agencyMap);
    }
    for (const id of groupIds) {
      const agencyMap = byGroup.get(id) ?? new Map<string, string>();
      const agencies = [...agencyMap].map(([aid, name]) => ({ id: aid, name }));
      result.set(id, {
        primaryTenantId: agencies.length === 1 ? agencies[0]!.id : null,
        agencies,
      });
    }
    return result;
  }

  async findAppointmentsForMapByGroupIds(
    groupIds: string[],
  ): Promise<ServiceGroupMapAppointment[]> {
    if (groupIds.length === 0) return [];
    const rows = await this.prisma.appointment.findMany({
      where: {
        service_group_id: { in: groupIds },
        deleted_at: null,
      },
      select: {
        id: true,
        service_group_id: true,
        status: true,
        scheduled_date: true,
        property: {
          select: { property_code: true, street: true, suburb: true, lat: true, lng: true },
        },
        inspector: {
          select: { name: true },
        },
      },
    });
    return rows.map((row): ServiceGroupMapAppointment => {
      const lat = row.property?.lat != null ? Number(row.property.lat) : null;
      const lng = row.property?.lng != null ? Number(row.property.lng) : null;
      // Un-geocoded appointments are RETURNED (with null coordinates), not
      // dropped: the caller needs the true linked count to explain an empty
      // group pin. Filtering for plottable rows happens in the use case.
      const street = row.property?.street ?? '';
      const suburb = row.property?.suburb ?? '';
      const address = [street, suburb].filter(Boolean).join(', ');
      return {
        id: row.id,
        serviceGroupId: row.service_group_id ?? '',
        code: row.property?.property_code ?? '',
        status: row.status,
        address,
        latitude: lat,
        longitude: lng,
        scheduledDate: row.scheduled_date,
        inspectorName: row.inspector?.name ?? null,
      };
    });
  }

  async findGroupAppointmentsWithConfirmation(
    groupId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<GroupAppointmentConfirmationRow[]> {
    const rows = await this.db(tx).appointment.findMany({
      where: { service_group_id: groupId, deleted_at: null },
      orderBy: { appointment_number: 'asc' },
      select: {
        id: true,
        appointment_number: true,
        tenant_id: true,
        status: true,
        scheduled_date: true,
        time_slot_start: true,
        time_slot_end: true,
        rental_tenant_confirmation_status: true,
        active_confirmation_cycle: {
          select: { scheduled_date: true, time_slot: true, status: true },
        },
        property: {
          select: { property_code: true, street: true, suburb: true },
        },
        // Joined per row rather than looked up once for the group: groups are
        // cross-agency, so the occupant-contact switch varies within one group.
        tenant: { select: { settings_json: true } },
      },
    });
    return rows.map((a): GroupAppointmentConfirmationRow => ({
      id: a.id,
      appointmentNumber: a.appointment_number,
      tenantId: a.tenant_id,
      status: a.status,
      scheduledDate: a.scheduled_date,
      // Appointment-side composite (compared against the group's own `timeWindow`).
      timeSlot: `${a.time_slot_start}-${a.time_slot_end}`,
      rentalTenantConfirmationStatus: a.rental_tenant_confirmation_status,
      activeCycle: a.active_confirmation_cycle
        ? {
            scheduledDate: a.active_confirmation_cycle.scheduled_date,
            timeSlot: a.active_confirmation_cycle.time_slot,
            status: a.active_confirmation_cycle.status,
          }
        : null,
      propertyCode: a.property?.property_code ?? null,
      propertyAddress: a.property ? `${a.property.street}, ${a.property.suburb}` : null,
      rentalTenantNotificationsEnabled: isRentalTenantNotificationsEnabled(
        a.tenant?.settings_json as Record<string, unknown> | null,
      ),
    }));
  }

  async findGroupAppointmentWithConfirmation(
    groupId: string,
    appointmentId: string,
    tenantId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<GroupAppointmentConfirmationRow | null> {
    const appointment = await this.db(tx).appointment.findFirst({
      where: {
        id: appointmentId,
        service_group_id: groupId,
        tenant_id: tenantId,
        deleted_at: null,
      },
      select: {
        id: true,
        appointment_number: true,
        tenant_id: true,
        status: true,
        scheduled_date: true,
        time_slot_start: true,
        time_slot_end: true,
        rental_tenant_confirmation_status: true,
        active_confirmation_cycle: {
          select: { scheduled_date: true, time_slot: true, status: true },
        },
        property: {
          select: { property_code: true, street: true, suburb: true },
        },
        tenant: { select: { settings_json: true } },
      },
    });
    if (!appointment) return null;

    return {
      id: appointment.id,
      appointmentNumber: appointment.appointment_number,
      tenantId: appointment.tenant_id,
      status: appointment.status,
      scheduledDate: appointment.scheduled_date,
      timeSlot: `${appointment.time_slot_start}-${appointment.time_slot_end}`,
      rentalTenantConfirmationStatus: appointment.rental_tenant_confirmation_status,
      activeCycle: appointment.active_confirmation_cycle
        ? {
            scheduledDate: appointment.active_confirmation_cycle.scheduled_date,
            timeSlot: appointment.active_confirmation_cycle.time_slot,
            status: appointment.active_confirmation_cycle.status,
          }
        : null,
      propertyCode: appointment.property?.property_code ?? null,
      propertyAddress: appointment.property ? `${appointment.property.street}, ${appointment.property.suburb}` : null,
      rentalTenantNotificationsEnabled: isRentalTenantNotificationsEnabled(
        appointment.tenant?.settings_json as Record<string, unknown> | null,
      ),
    };
  }

  async count(filters: ServiceGroupFilters): Promise<number> {
    const where = this.buildWhere(filters);
    return this.prisma.serviceGroup.count({ where });
  }

  async save(group: ServiceGroupEntity): Promise<void> {
    const created = await this.prisma.serviceGroup.create({
      data: {
        id: group.id,
        service_type_id: group.serviceTypeId,
        status: group.status as PrismaServiceGroupStatus,
        offered_count: group.offeredCount,
        confirmed_count: group.confirmedCount,
        scheduled_date: group.scheduledDate,
        time_window: group.timeWindow,
        region_name: group.regionName,
        description: group.description,
        assigned_inspector_id: group.assignedInspectorId,
        service_region_id: group.serviceRegionId,
        published_at: group.publishedAt,
        assigned_at: group.assignedAt,
        created_by_user_id: group.createdByUserId,
      },
    });
    // Surface the DB-generated sequential code back onto the entity so callers
    // (e.g. create-service-group) can return it in the response.
    group.groupNumber = created.group_number;
  }

  async update(
    id: string,
    data: Partial<{
      status: string;
      offeredCount: number;
      confirmedCount: number;
      assignedInspectorId: string | null;
      publishedAt: Date | null;
      assignedAt: Date | null;
      regionName: string | null;
      description: string | null;
      serviceRegionId: string | null;
      scheduledDate: Date;
      timeWindow: string;
    }>,
  ): Promise<void> {
    const updateData: Record<string, unknown> = {};
    if (data.status !== undefined) updateData['status'] = data.status;
    if (data.offeredCount !== undefined)
      updateData['offered_count'] = data.offeredCount;
    if (data.confirmedCount !== undefined)
      updateData['confirmed_count'] = data.confirmedCount;
    if (data.assignedInspectorId !== undefined)
      updateData['assigned_inspector_id'] = data.assignedInspectorId;
    if (data.publishedAt !== undefined)
      updateData['published_at'] = data.publishedAt;
    if (data.assignedAt !== undefined)
      updateData['assigned_at'] = data.assignedAt;
    if (data.regionName !== undefined) updateData['region_name'] = data.regionName;
    if (data.description !== undefined) updateData['description'] = data.description;
    if (data.serviceRegionId !== undefined) updateData['service_region_id'] = data.serviceRegionId;
    if (data.scheduledDate !== undefined) updateData['scheduled_date'] = data.scheduledDate;
    if (data.timeWindow !== undefined) updateData['time_window'] = data.timeWindow;

    await this.prisma.serviceGroup.update({
      where: { id },
      data: updateData,
    });
  }

  async acceptOptimistic(
    id: string,
    inspectorId: string,
    assignedAt: Date,
  ): Promise<number> {
    // Optimistic lock: only update if status is still PUBLISHED
    const result = await this.prisma.serviceGroup.updateMany({
      where: { id, status: 'PUBLISHED' },
      data: {
        status: 'ACCEPTED',
        assigned_inspector_id: inspectorId,
        assigned_at: assignedAt,
      },
    });
    return result.count;
  }

  async unpublishOptimistic(id: string): Promise<number> {
    // Same optimistic-lock shape as acceptOptimistic, in the opposite
    // direction: the PUBLISHED precondition lives in the WHERE so an inspector
    // accepting between the caller's read and this write keeps their
    // assignment instead of silently losing it.
    const result = await this.prisma.serviceGroup.updateMany({
      where: { id, status: 'PUBLISHED' },
      data: {
        status: 'DRAFT',
        published_at: null,
      },
    });
    return result.count;
  }

  async cancelOptimistic(id: string, expectedStatus: string): Promise<number> {
    // Both preconditions must be evaluated in the same statement as the write:
    //
    //  - status unchanged, so two concurrent cleanups cannot both claim the group;
    //  - still nothing to execute, so an appointment linked in between the caller's
    //    read and this write is not orphaned onto a CANCELLED group.
    //
    // The NOT EXISTS expresses `isServiceGroupDead` exactly: a group is dead iff no
    // live member and no DONE member, which collapses to "no non-deleted member
    // outside {CANCELLED, REJECTED}". Raw SQL because Prisma's updateMany cannot
    // express NOT EXISTS. Returns the affected row count, like acceptOptimistic.
    return this.prisma.$executeRaw`
      UPDATE service_groups sg
         SET status = 'CANCELLED', updated_at = NOW()
       WHERE sg.id = ${id}
         AND sg.status::text = ${expectedStatus}
         AND NOT EXISTS (
               SELECT 1
                 FROM appointments a
                WHERE a.service_group_id = sg.id
                  AND a.deleted_at IS NULL
                  AND a.status NOT IN ('CANCELLED', 'REJECTED')
             )
    `;
  }

  async findPublishedForInspector(
    inspectorId: string,
    inspectorServiceTypes: string[],
    inspectorBlockedClients: string[],
    pagination: PaginationParams,
    earlyAccess: EarlyAccessParams | null,
  ): Promise<MarketplaceOffer[]> {
    if (inspectorServiceTypes.length === 0) {
      return [];
    }
    // NOTE: empty inspectorBlockedClients is intentionally NOT an early return —
    // an inspector blocked from no one is eligible for all tenants (denylist semantics).

    const offset = (pagination.page - 1) * pagination.pageSize;
    const eligibleIds = await this.findEligibleGroupIds(
      inspectorId,
      inspectorServiceTypes,
      inspectorBlockedClients,
      pagination.pageSize,
      offset,
      earlyAccess,
    );

    if (eligibleIds.length === 0) return [];

    const rows = await this.prisma.serviceGroup.findMany({
      where: { id: { in: eligibleIds } },
      include: {
        service_type: { select: { name: true } },
        appointments: {
          // Matches the offer DETAIL query below. Without it the list counted
          // soft-deleted appointments and summed their payouts, so an offer
          // advertised a bigger job and a bigger payout than the detail view
          // it opened into.
          where: { deleted_at: null },
          // Postgres gives no row order without this, and `properties[]` is
          // positional: the card shows properties[0] as THE address. An
          // unordered relation lets the same offer show a different street on
          // each refresh, and disagree with the detail sheet.
          orderBy: { appointment_number: 'asc' },
          select: {
            payout_amount: true,
            tenant_id: true,
            tenant: { select: { name: true } },
            // lat/lng feed the offer's map pin; without them the centroid had
            // to be guessed from the suburb name. See deriveOfferCentroid.
            // `street`/`type` are what the offer card renders as a full address
            // plus a property-type icon (doc §7.2) — the list used to fetch the
            // suburb alone and the card could only show suburbs.
            property: {
              select: {
                street: true,
                suburb: true,
                state: true,
                type: true,
                lat: true,
                lng: true,
                deleted_at: true,
              },
            },
          },
        },
      },
      orderBy: { scheduled_date: 'asc' },
    });

    return rows.map((row: any) => {
      const appts = row.appointments as any[];
      const { tenantId, tenantName } = deriveOfferTenant(appts);
      const suburbs = deriveOfferSuburbs(appts);
      const payoutTotal = appts.reduce((sum: number, a) => {
        const val = a.payout_amount != null ? parseFloat(a.payout_amount.toString()) : 0;
        return sum + val;
      }, 0);
      const payoutEstimate = payoutTotal > 0 ? payoutTotal : null;
      return {
        groupId: row.id,
        groupNumber: row.group_number,
        code: String(row.group_number),
        tenantId,
        tenantName,
        serviceTypeName: row.service_type?.name ?? '',
        // Same number as `appointmentCount`. The duplication is deliberate:
        // both fields are in the published contract and consumers read either
        // one, so they must agree rather than one of them being dropped.
        groupSize: appts.length,
        scheduledDate: row.scheduled_date,
        timeWindow: row.time_window,
        suburbs,
        payoutEstimate,
        payoutFrom: deriveOfferPayoutFrom(appts),
        appointmentCount: appts.length,
        centroid: deriveOfferCentroid(appts),
        properties: deriveOfferProperties(appts),
      };
    });
  }

  /**
   * "The offer is still open", in the **platform timezone** (Sydney), shared by the
   * marketplace list/count/detail queries. `scheduled_date >= today` compares against
   * Sydney's civil date (`${todayStr}::date`), NOT Postgres `CURRENT_DATE` (UTC) — the
   * UTC compare listed yesterday's offers for the ~10 h each morning Sydney has rolled
   * over but UTC has not (#22). The same-day guard also drops an offer whose time window
   * has already ended (`time_slot_end < now`, Sydney). Both ends are zero-padded
   * `HH:mm`, so a **string** comparison is chronological — no `::time` cast, which a
   * malformed row (passing a loose regex but not a real time, e.g. `25:99`) would make
   * fail query-wide. A `CASE` guarantees the strict-regex guard runs before the compare,
   * and a malformed `time_window` fails **open** (`ELSE false`) so bad data never hides
   * an offer.
   */
  private openOfferWindowSql(todayStr: string, nowTime: string): Prisma.Sql {
    return Prisma.sql`sg.scheduled_date >= ${todayStr}::date
        AND NOT (
          sg.scheduled_date = ${todayStr}::date
          AND CASE
            WHEN sg.time_window ~ '^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-4]):[0-5][0-9]$'
              THEN split_part(sg.time_window, '-', 2) < ${nowTime}
            ELSE false
          END
        )`;
  }

  async countPublishedForInspector(
    inspectorId: string,
    inspectorServiceTypes: string[],
    inspectorBlockedClients: string[],
    earlyAccess: EarlyAccessParams | null,
  ): Promise<number> {
    if (inspectorServiceTypes.length === 0) {
      return 0;
    }

    const todayStr = platformTodayDateStr();
    const nowTime = platformNowTimeHHmm();
    const rows = await this.prisma.$queryRaw<[{ count: bigint }]>`
      SELECT COUNT(*) AS count
      FROM service_groups sg
      WHERE sg.status = 'PUBLISHED'
        AND ${this.openOfferWindowSql(todayStr, nowTime)}
        AND ${this.inspectorEligibilitySql(inspectorId, inspectorServiceTypes, inspectorBlockedClients)}
        ${this.earlyAccessExclusionSql(earlyAccess)}
    `;

    return Number(rows[0]?.count ?? 0);
  }

  async findPublishedOfferDetail(
    groupId: string,
    inspectorId: string,
    inspectorServiceTypes: string[],
    inspectorBlockedClients: string[],
    earlyAccess: EarlyAccessParams | null,
  ): Promise<MarketplaceOfferDetail | null> {
    if (inspectorServiceTypes.length === 0) {
      return null;
    }

    // Verify the inspector is eligible for this specific group
    const todayStr = platformTodayDateStr();
    const nowTime = platformNowTimeHHmm();
    const eligibleRows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT sg.id
      FROM service_groups sg
      WHERE sg.id = ${groupId}
        AND sg.status = 'PUBLISHED'
        AND ${this.openOfferWindowSql(todayStr, nowTime)}
        AND ${this.inspectorEligibilitySql(inspectorId, inspectorServiceTypes, inspectorBlockedClients)}
        ${this.earlyAccessExclusionSql(earlyAccess)}
    `;

    if (eligibleRows.length === 0) return null;

    const row = await this.prisma.serviceGroup.findUnique({
      where: { id: groupId },
      include: {
        service_type: { select: { name: true } },
        appointments: {
          where: { deleted_at: null },
          // Same ordering as the list query, so the detail sheet lists jobs in
          // the order the card's address preview implied.
          orderBy: { appointment_number: 'asc' },
          select: {
            id: true,
            appointment_number: true,
            key_required: true,
            payout_amount: true,
            notes: true,
            time_slot_start: true,
            time_slot_end: true,
            tenant_id: true,
            tenant: { select: { name: true, appointment_code_prefix: true } },
            property: {
              select: {
                deleted_at: true,
                suburb: true,
                state: true,
                street: true,
                type: true,
                lat: true,
                lng: true,
              },
            },
          },
        },
      },
    });

    if (!row) return null;

    const appts = row.appointments as any[];
    const suburbs = deriveOfferSuburbs(appts);
    // Live properties only: this array re-emitted the street of a soft-deleted
    // property, which the per-appointment `street` field a few lines below
    // deliberately blanks — "Never expose location data from a soft-deleted
    // property" was true of one path and not the other.
    const addresses = [
      ...new Set(
        liveProperties(appts)
          .map((a) => {
            const p = a.property!;
            return [p.street, p.suburb].filter(Boolean).join(', ');
          })
          .filter(Boolean),
      ),
    ] as string[];
    const keyRequired = appts.some((a) => a.key_required === true);
    const payoutTotal = appts.reduce((sum: number, a) => {
      const val = a.payout_amount != null ? parseFloat(a.payout_amount.toString()) : 0;
      return sum + val;
    }, 0);
    const payoutEstimate = payoutTotal > 0 ? payoutTotal : null;

    // Collect group-level notes from appointments (first non-null)
    const groupNotes = appts.find((a) => a.notes != null)?.notes ?? null;

    const { tenantId, tenantName } = deriveOfferTenant(appts);

    // Appointment code prefix is per-tenant; a mixed group has appointments from
    // several agencies, so resolve the prefix from each appointment's own tenant.
    const prefixFor = (appt: any): string => {
      return appt.tenant?.appointment_code_prefix || 'INS';
    };

    return {
      groupId: row.id,
      groupNumber: row.group_number,
      code: String(row.group_number),
      tenantId,
      tenantName,
      serviceTypeName: row.service_type?.name ?? '',
      // Same number as `appointmentCount` — see the offers list above.
      groupSize: appts.length,
      scheduledDate: row.scheduled_date,
      timeWindow: row.time_window,
      suburbs,
      payoutEstimate,
      payoutFrom: deriveOfferPayoutFrom(appts),
      appointmentCount: appts.length,
      addresses,
      keyRequired,
      notes: groupNotes,
      centroid: deriveOfferCentroid(appts),
      // Detail inherits the list contract, so it owes the same array. Cheap here
      // (the rows are already loaded) and it keeps a client that hydrates a card
      // from the detail response rendering the same address line.
      properties: deriveOfferProperties(appts),
      appointments: appts.map((a) => {
        const p = a.property;
        const suburb = p ? [p.suburb, p.state].filter(Boolean).join(' ') : '';
        const payoutVal = a.payout_amount != null ? parseFloat(a.payout_amount.toString()) : null;
        const padded = String(a.appointment_number).padStart(4, '0');
        return {
          id: a.id,
          appointmentCode: `${prefixFor(a)}-${padded}`,
          appointmentNumber: a.appointment_number,
          suburb,
          // Never expose location data from a soft-deleted property.
          street: p?.deleted_at == null ? (p?.street ?? '') : '',
          coordinates:
            p?.deleted_at == null && p?.lat != null && p?.lng != null
              ? { lat: Number(p.lat), lng: Number(p.lng) }
              : null,
          keyRequired: a.key_required === true,
          notes: a.notes ?? null,
          payoutAmount: payoutVal,
          tenantName: a.tenant?.name ?? '',
          timeSlotStart: a.time_slot_start,
          timeSlotEnd: a.time_slot_end,
          // Blanked for a soft-deleted property, same rule as `street` above.
          propertyType: p?.deleted_at == null ? (p?.type ?? null) : null,
        };
      }),
    };
  }

  /** One page of open offers the inspector is eligible for (see `inspectorEligibilitySql`). */
  private async findEligibleGroupIds(
    inspectorId: string,
    inspectorServiceTypes: string[],
    inspectorBlockedClients: string[],
    limit: number,
    offset: number,
    earlyAccess: EarlyAccessParams | null,
  ): Promise<string[]> {
    // The id tiebreaker keeps pagination stable. The early-access exclusion is in
    // the WHERE so it is applied BEFORE LIMIT/OFFSET (a hidden group never consumes
    // a page slot and the count stays in step with the list).
    const todayStr = platformTodayDateStr();
    const nowTime = platformNowTimeHHmm();
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT sg.id
      FROM service_groups sg
      WHERE sg.status = 'PUBLISHED'
        AND ${this.openOfferWindowSql(todayStr, nowTime)}
        AND ${this.inspectorEligibilitySql(inspectorId, inspectorServiceTypes, inspectorBlockedClients)}
        ${this.earlyAccessExclusionSql(earlyAccess)}
      ORDER BY sg.scheduled_date ASC, sg.id ASC
      LIMIT ${limit}
      OFFSET ${offset}
    `;

    return rows.map((r) => r.id);
  }

  async isGroupEligibleForInspector(
    groupId: string,
    inspectorId: string,
    inspectorServiceTypes: string[],
    inspectorBlockedClients: string[],
  ): Promise<boolean> {
    if (inspectorServiceTypes.length === 0) return false;

    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT sg.id
      FROM service_groups sg
      WHERE sg.id = ${groupId}
        AND ${this.inspectorEligibilitySql(inspectorId, inspectorServiceTypes, inspectorBlockedClients)}
    `;
    return rows.length > 0;
  }

  /**
   * Single source of truth for "may this inspector take this group": a boolean
   * SQL fragment over a `service_groups sg` alias, shared by the offer list,
   * count, detail and accept paths. It holds only the inspector-specific rules;
   * the offer window (status, date) stays with each caller so this composes with
   * further per-inspector gates.
   *
   *  - region: some live appointment's property lies inside an ACTIVE region the
   *    inspector is linked to. Region ownership (`service_regions.tenant_id`,
   *    NULL for global regions) is NOT a filter — matching is cross-tenant;
   *  - service type: the group's type is one the inspector serves;
   *  - denylist: no live appointment belongs to a client the inspector is
   *    blocked from. This, not region ownership, is the tenant isolation boundary.
   */
  private inspectorEligibilitySql(
    inspectorId: string,
    inspectorServiceTypes: string[],
    inspectorBlockedClients: string[],
  ): Prisma.Sql {
    return Prisma.sql`(
      sg.service_type_id = ANY(${inspectorServiceTypes}::text[])
      AND EXISTS (
        SELECT 1
        FROM appointments a
        JOIN properties p ON p.id = a.property_id
          AND p.deleted_at IS NULL
          AND p.coordinates IS NOT NULL
        JOIN service_regions sr ON sr.status = 'ACTIVE'
          AND sr.geom IS NOT NULL
          AND ST_Intersects(sr.geom, p.coordinates)
        JOIN inspector_regions ir ON ir.region_id = sr.id
          AND ir.inspector_id = ${inspectorId}
        WHERE a.service_group_id = sg.id
          AND a.deleted_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM appointments ga
        WHERE ga.service_group_id = sg.id
          AND ga.deleted_at IS NULL
          AND ga.tenant_id = ANY(${inspectorBlockedClients}::text[])
      )
    )`;
  }

  /**
   * Boolean SQL over a `service_groups sg` alias: whether at least one ACTIVE
   * inspector who scored ≥ `minScore` in the latest snapshot (`latestSnapshotDate`)
   * is **eligible for this group** — same region (`ST_Intersects`) / service type /
   * denylist rules the offer list uses, evaluated for every candidate inspector.
   * This is the "qualified-eligible exists" test (DV3). Shared by the read-path
   * exclusion and the accept-path state query so they cannot diverge.
   */
  private qualifiedEligibleExistsSql(earlyAccess: EarlyAccessParams): Prisma.Sql {
    return Prisma.sql`EXISTS (
      SELECT 1
      FROM inspector_reliability_snapshots rs
      JOIN inspectors qi ON qi.id = rs.inspector_id
        AND qi.status = 'ACTIVE' AND qi.deleted_at IS NULL
      WHERE rs.snapshot_date = ${earlyAccess.latestSnapshotDate}::date
        AND rs.status = 'SCORED'
        AND rs.score >= ${earlyAccess.minScore}::numeric
        AND qi.service_types_json @> jsonb_build_array(jsonb_build_object('serviceTypeId', sg.service_type_id))
        AND EXISTS (
          SELECT 1
          FROM appointments qa
          JOIN properties qp ON qp.id = qa.property_id
            AND qp.deleted_at IS NULL
            AND qp.coordinates IS NOT NULL
          JOIN service_regions qsr ON qsr.status = 'ACTIVE'
            AND qsr.geom IS NOT NULL
            AND ST_Intersects(qsr.geom, qp.coordinates)
          JOIN inspector_regions qir ON qir.region_id = qsr.id AND qir.inspector_id = qi.id
          WHERE qa.service_group_id = sg.id AND qa.deleted_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM appointments qb
          WHERE qb.service_group_id = sg.id AND qb.deleted_at IS NULL
            AND jsonb_exists(qi.blocked_clients_json, qb.tenant_id)
        )
    )`;
  }

  /**
   * The `AND NOT ( … in-window … )` fragment appended to the marketplace
   * eligibility WHERE for the list/count/detail paths. `Prisma.empty` when early
   * access does not apply, so the query is byte-for-byte today's query. A group is
   * excluded (hidden from an under-level inspector) only while it is recently
   * published (after the cutoff and after activation), scheduled for D+2 or later,
   * and has at least one qualified-eligible inspector.
   */
  private earlyAccessExclusionSql(earlyAccess: EarlyAccessParams | null): Prisma.Sql {
    if (!earlyAccess) return Prisma.empty;
    return Prisma.sql`
      AND NOT (
            sg.published_at IS NOT NULL
        AND sg.published_at > ${earlyAccess.cutoffUtc}::timestamp
        AND sg.published_at >= ${earlyAccess.enabledAtUtc}::timestamp
        AND sg.scheduled_date >= ${earlyAccess.protectedFrom}::date
        AND ${this.qualifiedEligibleExistsSql(earlyAccess)}
      )`;
  }

  async findEarlyAccessStateForGroup(
    groupId: string,
    earlyAccess: EarlyAccessParams,
  ): Promise<EarlyAccessGroupState | null> {
    const rows = await this.prisma.$queryRaw<
      { published_at: Date | null; scheduled_date: string; has_qualified_eligible: boolean }[]
    >`
      SELECT
        sg.published_at AS published_at,
        to_char(sg.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
        ${this.qualifiedEligibleExistsSql(earlyAccess)} AS has_qualified_eligible
      FROM service_groups sg
      WHERE sg.id = ${groupId}
    `;
    const row = rows[0];
    if (!row) return null;
    return {
      publishedAt: row.published_at,
      scheduledDate: row.scheduled_date,
      hasQualifiedEligible: row.has_qualified_eligible === true,
    };
  }

  async findStatusById(id: string, tx?: Prisma.TransactionClient): Promise<string | null> {
    const row = await this.db(tx).serviceGroup.findUnique({
      where: { id },
      select: { status: true },
    });
    return row?.status ?? null;
  }

  async findStatusesByIds(ids: string[]): Promise<Record<string, string>> {
    if (ids.length === 0) return {};
    const rows = await this.prisma.serviceGroup.findMany({
      where: { id: { in: ids } },
      select: { id: true, status: true },
    });
    return Object.fromEntries(rows.map((r) => [r.id, r.status as string]));
  }

  async linkAppointments(
    appointmentIds: string[],
    groupId: string,
  ): Promise<number> {
    if (appointmentIds.length === 0) return 0;

    // The addable-status check has to be in the same statement as the write. The
    // caller validates status against a snapshot read earlier, and the empty-group
    // cleanup can cancel the group in between — linking then strands a live
    // appointment on a group the marketplace never offers. This is the mirror of
    // `cancelOptimistic`, which guards the cancel side of the same race.
    return this.prisma.$executeRaw`
      UPDATE appointments a
         SET service_group_id = ${groupId}, updated_at = NOW()
       WHERE a.id IN (${Prisma.join(appointmentIds)})
         AND EXISTS (
               SELECT 1
                 FROM service_groups g
                WHERE g.id = ${groupId}
                  AND g.status::text IN (${Prisma.join([...LINKABLE_GROUP_STATUSES])})
             )
         -- Appointment-side precondition. Without it two concurrent adds both read
         -- the appointment as ungrouped and the later write silently steals it out
         -- of the first one's group. A link to a *terminal* group is not ownership
         -- though — it is the dead weight the cleanup leaves behind — so replacing
         -- one is allowed, and is how a stranded appointment gets rescued.
         AND (
               a.service_group_id IS NULL
            OR a.service_group_id = ${groupId}
            OR EXISTS (
                 SELECT 1
                   FROM service_groups og
                  WHERE og.id = a.service_group_id
                    AND og.status::text IN (${Prisma.join([...TERMINAL_GROUP_STATUSES])})
               )
             )
    `;
  }

  async commitAppointmentToAcceptedGroup(params: {
    appointmentId: string;
    groupId: string;
    expectedInspectorId: string;
  }): Promise<'SCHEDULED' | 'GROUP_CHANGED' | 'APPOINTMENT_CONFLICT'> {
    const { appointmentId, groupId, expectedInspectorId } = params;
    return this.prisma.$transaction(async (tx) => {
      // Lock the group row so a concurrent accept / reject / reassign serializes
      // behind us: the status + inspector we re-read here cannot then change until
      // this commit lands. This is what makes the whole decision atomic.
      const grp = await tx.$queryRaw<Array<{ status: string; assigned_inspector_id: string | null }>>`
        SELECT status::text AS status, assigned_inspector_id
          FROM service_groups
         WHERE id = ${groupId}
           FOR UPDATE
      `;
      const row = grp[0];
      if (!row || row.status !== 'ACCEPTED' || row.assigned_inspector_id !== expectedInspectorId) {
        return 'GROUP_CHANGED';
      }

      // Link + schedule in one statement. Because this write *sets* the status (unlike
      // the link-only `linkAppointments`), it must also re-assert the appointment-side
      // preconditions the snapshot validation checked, or a concurrent cancel / reject /
      // DONE / soft-delete landing between the snapshot and here would be silently
      // resurrected into a billable SCHEDULED job. Guards:
      //  - not soft-deleted;
      //  - still in a groupable status (DRAFT / AWAITING_INSPECTOR / REJECTED);
      //  - ungrouped, already in THIS group, or linked only to a dead terminal group.
      const linked = await tx.$executeRaw`
        UPDATE appointments a
           SET service_group_id = ${groupId},
               status = 'SCHEDULED'::"AppointmentStatus",
               inspector_id = ${expectedInspectorId},
               updated_at = NOW()
         WHERE a.id = ${appointmentId}
           AND a.deleted_at IS NULL
           AND a.status::text IN ('DRAFT', 'AWAITING_INSPECTOR', 'REJECTED')
           AND (
                 a.service_group_id IS NULL
              OR a.service_group_id = ${groupId}
              OR EXISTS (
                   SELECT 1 FROM service_groups og
                    WHERE og.id = a.service_group_id
                      AND og.status::text IN (${Prisma.join([...TERMINAL_GROUP_STATUSES])})
                 )
               )
      `;
      if (linked === 0) {
        return 'APPOINTMENT_CONFLICT';
      }

      await tx.$executeRaw`
        UPDATE service_groups SET confirmed_count = confirmed_count + 1 WHERE id = ${groupId}
      `;
      return 'SCHEDULED';
    });
  }

  async unlinkAppointments(groupId: string): Promise<void> {
    await this.prisma.appointment.updateMany({
      where: { service_group_id: groupId },
      data: { service_group_id: null },
    });
  }

  async unlinkTerminalAppointments(groupId: string): Promise<number> {
    const result = await this.prisma.appointment.updateMany({
      where: {
        service_group_id: groupId,
        status: { in: TERMINAL_APPOINTMENT_STATUSES as unknown as PrismaAppointmentStatus[] },
      },
      data: { service_group_id: null },
    });
    return result.count;
  }

  async revertScheduledAppointments(groupId: string): Promise<number> {
    const result = await this.prisma.appointment.updateMany({
      where: {
        service_group_id: groupId,
        status: 'SCHEDULED',
      },
      data: {
        status: 'AWAITING_INSPECTOR',
        inspector_id: null,
      },
    });
    return result.count;
  }

  async scheduleAppointments(
    groupId: string,
    inspectorId: string,
  ): Promise<number> {
    const result = await this.prisma.appointment.updateMany({
      where: {
        service_group_id: groupId,
        status: 'AWAITING_INSPECTOR',
      },
      data: {
        status: 'SCHEDULED',
        inspector_id: inspectorId,
      },
    });
    return result.count;
  }

  async assignInspectorToGroupAppointments(
    groupId: string,
    inspectorId: string,
  ): Promise<{ reassigned: number; scheduled: number }> {
    // Soft-deleted appointments keep their `service_group_id`, so without the
    // `deleted_at` filter a deleted member would be handed to the new
    // inspector and counted as work they owe.
    const [reassigned, scheduled] = await this.prisma.$transaction([
      this.prisma.appointment.updateMany({
        where: { service_group_id: groupId, status: 'SCHEDULED', deleted_at: null },
        data: { inspector_id: inspectorId },
      }),
      this.prisma.appointment.updateMany({
        where: { service_group_id: groupId, status: 'AWAITING_INSPECTOR', deleted_at: null },
        data: { status: 'SCHEDULED', inspector_id: inspectorId },
      }),
    ]);

    return { reassigned: reassigned.count, scheduled: scheduled.count };
  }

  private buildWhere(filters: ServiceGroupFilters) {
    const where: Record<string, unknown> = {};
    if (filters.status && filters.status.length > 0) where['status'] = { in: filters.status };
    if (filters.serviceTypeId)
      where['service_type_id'] = filters.serviceTypeId;
    if (filters.scheduledDateFrom || filters.scheduledDateTo) {
      const dateFilter: Record<string, unknown> = {};
      if (filters.scheduledDateFrom)
        dateFilter['gte'] = new Date(filters.scheduledDateFrom);
      if (filters.scheduledDateTo)
        dateFilter['lte'] = new Date(filters.scheduledDateTo);
      where['scheduled_date'] = dateFilter;
    }
    if (filters.search) {
      const searchOr: Record<string, unknown>[] = [
        { description: { contains: filters.search, mode: 'insensitive' } },
      ];
      // Group codes are the pure-numeric group_number, so an all-digit search
      // also matches by code (mirrors appointment_number search).
      const trimmed = filters.search.trim();
      // Bounded to the Postgres Int range so an absurdly long digit string can't blow up the query.
      if (/^\d{1,10}$/.test(trimmed) && Number(trimmed) <= 2_147_483_647) {
        searchOr.push({ group_number: Number(trimmed) });
      }
      where['OR'] = searchOr;
    }

    // Tenant/branch/contact all scope by the group's linked appointments. The
    // group itself is tenant-agnostic, so `tenantId` becomes "has an appointment
    // of this tenant". Each predicate must match at least one appointment, so
    // multiple predicates are combined with AND of separate `some` clauses.
    const appointmentPredicates: Record<string, unknown>[] = [];
    if (filters.tenantId) {
      appointmentPredicates.push({ tenant_id: filters.tenantId, deleted_at: null });
    }
    if (filters.branchId) {
      appointmentPredicates.push({ branch_id: filters.branchId, deleted_at: null });
    }
    if (filters.contactSearch) {
      // The contact data on a linked appointment lives entirely in the
      // AppointmentContact snapshot (024). The former `rental_tenant_name` /
      // `primary_email` / `primary_phone` entries referenced columns that do
      // not exist on AppointmentContact (leftover from the RentalTenant rename)
      // and made any real contactSearch query throw — the mocked unit test hid
      // it. Phones are stored canonically as E.164 (+61...), so the typed term
      // is expanded into its matchable forms.
      const contactOrConditions: Record<string, unknown>[] = [
        { snapshot_name: { contains: filters.contactSearch, mode: 'insensitive' } },
        { snapshot_email: { contains: filters.contactSearch, mode: 'insensitive' } },
        ...phoneColumnSearchClauses('snapshot_phone', filters.contactSearch),
      ];
      appointmentPredicates.push({ contacts: { some: { OR: contactOrConditions } }, deleted_at: null });
    }
    if (appointmentPredicates.length === 1) {
      where['appointments'] = { some: appointmentPredicates[0] };
    } else if (appointmentPredicates.length > 1) {
      where['AND'] = appointmentPredicates.map((p) => ({ appointments: { some: p } }));
    }
    return where;
  }

  private mapSortBy(sortBy?: string): string {
    const mapping: Record<string, string> = {
      scheduledDate: 'scheduled_date',
      scheduled_date: 'scheduled_date',
      createdAt: 'created_at',
      created_at: 'created_at',
      status: 'status',
    };
    return mapping[sortBy ?? ''] ?? 'created_at';
  }

  async decrementConfirmedCount(groupId: string, tx?: Prisma.TransactionClient): Promise<void> {
    await this.db(tx).$executeRaw`
      UPDATE service_groups SET confirmed_count = GREATEST(0, confirmed_count - 1) WHERE id = ${groupId}
    `;
  }

  async incrementConfirmedCount(groupId: string, tx?: Prisma.TransactionClient): Promise<void> {
    await this.db(tx).$executeRaw`
      UPDATE service_groups SET confirmed_count = confirmed_count + 1 WHERE id = ${groupId}
    `;
  }

  async findPortalEligibleSlots(params: {
    tenantId: string;
    serviceTypeId: string;
    propertyId: string;
    today: Date;
    excludeGroupId?: string | null;
  }): Promise<PortalEligibleGroupMember[]> {
    const todayStr = params.today.toISOString().slice(0, 10);
    const excludeClause = params.excludeGroupId
      ? Prisma.sql`AND sg.id <> ${params.excludeGroupId}`
      : Prisma.empty;

    type Row = {
      group_id: string;
      scheduled_date: Date;
      time_slot_start: string;
      time_slot_end: string;
      suburb: string;
      inspector_name: string;
      is_own_agency: boolean;
    };

    // Rows are per-member, not per-time-slot: how much a window can still take
    // is an interval-packing question over every sibling window in the group,
    // so aggregating here would discard the inputs the rule needs. The caller
    // feeds these to `buildPortalEligibleSlots`.
    const rows = await this.prisma.$queryRaw<Row[]>`
      WITH eligible_groups AS (
        SELECT DISTINCT sg.id
        FROM service_groups sg
        JOIN appointments a ON a.service_group_id = sg.id AND a.deleted_at IS NULL
        JOIN properties p ON p.id = a.property_id AND p.deleted_at IS NULL
        WHERE a.tenant_id = ${params.tenantId}
          AND sg.service_type_id = ${params.serviceTypeId}
          ${excludeClause}
          AND sg.status = 'ACCEPTED'
          AND sg.scheduled_date::date > ${todayStr}::date
          AND p.coordinates IS NOT NULL
          AND ST_DWithin(
            p.coordinates::geography,
            (SELECT coordinates::geography FROM properties WHERE id = ${params.propertyId} AND deleted_at IS NULL),
            2000
          )
        )
      SELECT
        sg.id AS group_id,
        a.scheduled_date,
        a.time_slot_start,
        a.time_slot_end,
        p.suburb,
        i.name AS inspector_name,
        (a.tenant_id = ${params.tenantId}) AS is_own_agency
      FROM eligible_groups eg
      JOIN service_groups sg ON sg.id = eg.id
      JOIN inspectors i ON i.id = sg.assigned_inspector_id
      JOIN appointments a ON a.service_group_id = sg.id AND a.deleted_at IS NULL
      JOIN properties p ON p.id = a.property_id AND p.deleted_at IS NULL
      WHERE a.scheduled_date::date > ${todayStr}::date
        AND a.status NOT IN ('CANCELLED', 'REJECTED')
        AND a.time_slot_start IS NOT NULL
        AND a.time_slot_end IS NOT NULL
      ORDER BY a.scheduled_date ASC, a.time_slot_start ASC, a.time_slot_end ASC, sg.id ASC
    `;

    return rows.map((row) => ({
      groupId: row.group_id,
      scheduledDate: row.scheduled_date,
      timeSlotStart: row.time_slot_start,
      timeSlotEnd: row.time_slot_end,
      suburb: row.suburb,
      inspectorName: row.inspector_name,
      isOwnAgency: row.is_own_agency,
    }));
  }

  async reservePortalWindow(params: {
    groupId: string;
    appointmentId: string;
    tenantId: string;
    scheduledDate: string;
    timeSlotStart: string;
    timeSlotEnd: string;
    inspectorId: string;
    rentalTenantNote?: string;
  }, tx?: Prisma.TransactionClient): Promise<PortalWindowReservation> {
    // Joining the caller's transaction rather than opening our own is what lets
    // the reservation and the status transition commit or roll back together.
    // Nesting is impossible by construction: `Prisma.TransactionClient` has no
    // `$transaction`, so passing one here could never re-enter this branch.
    if (tx) return this.reservePortalWindowIn(tx, params);
    return this.prisma.$transaction((t) => this.reservePortalWindowIn(t, params));
  }

  private async reservePortalWindowIn(
    tx: Prisma.TransactionClient,
    params: {
      groupId: string;
      appointmentId: string;
      tenantId: string;
      scheduledDate: string;
      timeSlotStart: string;
      timeSlotEnd: string;
      inspectorId: string;
      rentalTenantNote?: string;
    },
  ): Promise<PortalWindowReservation> {
    // Serializes every concurrent join targeting this group: the next
    // transaction only gets the lock once this one has committed, so it
    // recomputes against an appointment list that already includes this join.
    await tx.$queryRaw`SELECT id FROM service_groups WHERE id = ${params.groupId} FOR UPDATE`;

    type MemberRow = { time_slot_start: string; time_slot_end: string };
    const members = await tx.$queryRaw<MemberRow[]>`
      SELECT a.time_slot_start, a.time_slot_end
      FROM appointments a
      WHERE a.service_group_id = ${params.groupId}
        AND a.deleted_at IS NULL
        AND a.id <> ${params.appointmentId}
        AND a.scheduled_date::date = ${params.scheduledDate}::date
        AND a.status NOT IN ('CANCELLED', 'REJECTED')
        AND a.time_slot_start IS NOT NULL
        AND a.time_slot_end IS NOT NULL
    `;

    const availability = computeWindowAvailability(
      members.map((row) => ({
        timeSlotStart: row.time_slot_start,
        timeSlotEnd: row.time_slot_end,
      })),
      { timeSlotStart: params.timeSlotStart, timeSlotEnd: params.timeSlotEnd },
    );
    if (availability.remaining <= 0) return { ok: false, reason: 'WINDOW_FULL' };

    // Re-assert the target's state here rather than trusting the caller's
    // earlier read: an operator can cancel or delete the appointment while the
    // tenant is choosing. Without these predicates the move would land on a
    // cancelled row and still report success.
    //
    // REJECTED is allowed through: a portal decline auto-rejects, and taking a
    // new slot is exactly how the tenant recovers from that. DRAFT is not — a
    // reopened appointment has no live token and no schedule to move.
    const { count } = await tx.appointment.updateMany({
      where: {
        id: params.appointmentId,
        tenant_id: params.tenantId,
        deleted_at: null,
        status: { notIn: ['CANCELLED', 'DONE', 'DRAFT'] },
      },
      data: {
        scheduled_date: new Date(params.scheduledDate),
        time_slot_start: params.timeSlotStart,
        time_slot_end: params.timeSlotEnd,
        inspector_id: params.inspectorId,
        rental_tenant_confirmation_status: 'CONFIRMED',
        service_group_id: params.groupId,
        ...(params.rentalTenantNote !== undefined
          ? { rental_tenant_note: params.rentalTenantNote }
          : {}),
      },
    });

    // `updateMany` reports zero rows rather than throwing, so without this
    // the caller would go on to bump counters, write audit and notify for a
    // move that never happened.
    if (count !== 1) return { ok: false, reason: 'APPOINTMENT_INACTIVE' };

    return { ok: true };
  }

  async hasPortalMemberSlot(params: {
    groupId: string;
    scheduledDate: string;
    timeSlotStart: string;
    timeSlotEnd: string;
    today: Date;
  }): Promise<boolean> {
    const todayStr = params.today.toISOString().slice(0, 10);

    type Row = { exists: boolean };
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT EXISTS (
        SELECT 1
        FROM appointments a
        WHERE a.service_group_id = ${params.groupId}
          AND a.deleted_at IS NULL
          AND a.scheduled_date::date = ${params.scheduledDate}::date
          AND a.scheduled_date::date > ${todayStr}::date
          AND a.time_slot_start = ${params.timeSlotStart}
          AND a.time_slot_end = ${params.timeSlotEnd}
          AND a.time_slot_start IS NOT NULL
          AND a.time_slot_end IS NOT NULL
      ) AS "exists"
    `;

    return rows[0]?.exists === true;
  }

  async findAddableForAppointments(params: {
    serviceTypeId: string;
    batchSize: number;
  }): Promise<Array<{
    id: string;
    groupNumber: number;
    code: string;
    status: string;
    scheduledDate: Date;
    timeWindow: string;
    currentSize: number;
    serviceTypeName: string | null;
  }>> {
    const capacity = 30;

    // Lower bound for "not in the past" anchored to the platform timezone (Sydney),
    // not the DB server clock. `scheduled_date` is a `@db.Date` pinned to UTC midnight
    // of a Sydney civil date, so comparing against Postgres `CURRENT_DATE` (a UTC date)
    // dropped groups scheduled for *today* during the ~10h window each day where Sydney
    // has rolled over but UTC has not. `startOfPlatformToday()` is UTC midnight of today's
    // Sydney civil date; bound as a `::date` string it includes today and excludes yesterday.
    const todayStr = formatDate(startOfPlatformToday());

    // Use $queryRaw to get appointment count and service type name in one round-trip.
    type Row = {
      id: string;
      group_number: number;
      status: string;
      scheduled_date: Date;
      time_window: string;
      appt_count: bigint;
      service_type_name: string | null;
    };

    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT
        sg.id,
        sg.group_number,
        sg.status::text,
        sg.scheduled_date,
        sg.time_window,
        sg.service_type_id,
        COUNT(a.id) AS appt_count,
        st.name AS service_type_name
      FROM service_groups sg
      LEFT JOIN appointments a ON a.service_group_id = sg.id AND a.deleted_at IS NULL
      LEFT JOIN service_types st ON st.id = sg.service_type_id
      WHERE sg.service_type_id = ${params.serviceTypeId}
        AND sg.status IN ('DRAFT', 'PUBLISHED', 'ACCEPTED')
        AND sg.scheduled_date >= ${todayStr}::date
      GROUP BY sg.id, sg.group_number, sg.status, sg.scheduled_date, sg.time_window, sg.service_type_id, st.name
      ORDER BY sg.created_at ASC
    `;

    // Groups of the right service type with spare capacity. The appointment's
    // own date and time window are intentionally not filters — appointments
    // are re-scheduled to the group's date on join — but past-dated groups
    // are excluded so the sync can never move an appointment into the past.
    return rows
      .filter((row) => {
        const currentSize = Number(row.appt_count);
        return currentSize + params.batchSize <= capacity;
      })
      .map((row) => ({
        id: row.id,
        groupNumber: row.group_number,
        code: String(row.group_number),
        status: row.status,
        scheduledDate: row.scheduled_date,
        timeWindow: row.time_window,
        currentSize: Number(row.appt_count),
        serviceTypeName: row.service_type_name,
      }));
  }

  async findMoveTargetsForAppointments(params: {
    serviceTypeId: string;
    batchSize: number;
    lowerBoundDate: string;
    excludeGroupIds: string[];
  }): Promise<Array<{
    id: string;
    groupNumber: number;
    code: string;
    status: string;
    scheduledDate: Date;
    timeWindow: string;
    currentSize: number;
    serviceTypeName: string | null;
  }>> {
    const capacity = 30;

    type Row = {
      id: string;
      group_number: number;
      status: string;
      scheduled_date: Date;
      time_window: string;
      appt_count: bigint;
      service_type_name: string | null;
    };

    // The appointments' current groups are never their own move target.
    const excludeFilter =
      params.excludeGroupIds.length > 0
        ? Prisma.sql`AND sg.id NOT IN (${Prisma.join(params.excludeGroupIds)})`
        : Prisma.empty;

    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT
        sg.id,
        sg.group_number,
        sg.status::text,
        sg.scheduled_date,
        sg.time_window,
        sg.service_type_id,
        COUNT(a.id) AS appt_count,
        st.name AS service_type_name
      FROM service_groups sg
      LEFT JOIN appointments a ON a.service_group_id = sg.id AND a.deleted_at IS NULL
      LEFT JOIN service_types st ON st.id = sg.service_type_id
      WHERE sg.service_type_id = ${params.serviceTypeId}
        AND sg.status IN ('DRAFT', 'PUBLISHED', 'ACCEPTED')
        AND sg.scheduled_date >= ${params.lowerBoundDate}::date
        ${excludeFilter}
      GROUP BY sg.id, sg.group_number, sg.status, sg.scheduled_date, sg.time_window, sg.service_type_id, st.name
      ORDER BY sg.scheduled_date ASC, sg.created_at ASC
    `;

    return rows
      .filter((row) => Number(row.appt_count) + params.batchSize <= capacity)
      .map((row) => ({
        id: row.id,
        groupNumber: row.group_number,
        code: String(row.group_number),
        status: row.status,
        scheduledDate: row.scheduled_date,
        timeWindow: row.time_window,
        currentSize: Number(row.appt_count),
        serviceTypeName: row.service_type_name,
      }));
  }

  async moveAppointmentBetweenGroups(params: {
    appointmentId: string;
    fromGroupId: string;
    toGroupId: string;
    expectedTargetInspectorId: string | null;
  }): Promise<'MOVED_SCHEDULED' | 'MOVED_AWAITING' | 'GROUP_CHANGED' | 'APPOINTMENT_CONFLICT'> {
    const { appointmentId, fromGroupId, toGroupId, expectedTargetInspectorId } = params;
    return this.prisma.$transaction(async (tx) => {
      // Lock BOTH group rows so a concurrent accept / reject / reassign / move
      // serializes behind us. Acquire the locks in a fixed (sorted) id order so two
      // moves touching the same pair in opposite directions cannot deadlock.
      const orderedIds = [fromGroupId, toGroupId].sort();
      const locked: Record<string, { status: string; assignedInspectorId: string | null }> = {};
      for (const id of orderedIds) {
        const rows = await tx.$queryRaw<Array<{ status: string; assigned_inspector_id: string | null }>>`
          SELECT status::text AS status, assigned_inspector_id
            FROM service_groups
           WHERE id = ${id}
             FOR UPDATE
        `;
        const row = rows[0];
        if (!row) return 'GROUP_CHANGED';
        locked[id] = { status: row.status, assignedInspectorId: row.assigned_inspector_id };
      }

      const target = locked[toGroupId]!;
      const source = locked[fromGroupId]!;
      if (!ADDABLE_GROUP_STATUSES.has(target.status as ServiceGroupStatus)) return 'GROUP_CHANGED';

      const targetAccepted = target.status === 'ACCEPTED';
      if (targetAccepted && (!target.assignedInspectorId || target.assignedInspectorId !== expectedTargetInspectorId)) {
        return 'GROUP_CHANGED';
      }

      // Lock the appointment too and re-assert it still lives in the source group and
      // in a movable state (not soft-deleted, not terminal).
      const apptRows = await tx.$queryRaw<Array<{ status: string; service_group_id: string | null }>>`
        SELECT status::text AS status, service_group_id
          FROM appointments
         WHERE id = ${appointmentId} AND deleted_at IS NULL
           FOR UPDATE
      `;
      const appt = apptRows[0];
      if (!appt || appt.service_group_id !== fromGroupId) return 'APPOINTMENT_CONFLICT';
      if (!['DRAFT', 'AWAITING_INSPECTOR', 'SCHEDULED'].includes(appt.status)) return 'APPOINTMENT_CONFLICT';

      const wasScheduled = appt.status === 'SCHEDULED';
      const sourceAccepted = source.status === 'ACCEPTED';

      if (targetAccepted) {
        await tx.$executeRaw`
          UPDATE appointments
             SET service_group_id = ${toGroupId},
                 status = 'SCHEDULED'::"AppointmentStatus",
                 inspector_id = ${expectedTargetInspectorId},
                 updated_at = NOW()
           WHERE id = ${appointmentId}
        `;
        await tx.$executeRaw`UPDATE service_groups SET confirmed_count = confirmed_count + 1 WHERE id = ${toGroupId}`;
      } else {
        await tx.$executeRaw`
          UPDATE appointments
             SET service_group_id = ${toGroupId},
                 status = 'AWAITING_INSPECTOR'::"AppointmentStatus",
                 inspector_id = NULL,
                 updated_at = NOW()
           WHERE id = ${appointmentId}
        `;
      }

      // An ACCEPTED source counted this member in confirmed_count while it was
      // scheduled under the source's inspector; releasing it decrements that.
      if (wasScheduled && sourceAccepted) {
        await tx.$executeRaw`
          UPDATE service_groups SET confirmed_count = GREATEST(confirmed_count - 1, 0) WHERE id = ${fromGroupId}
        `;
      }

      return targetAccepted ? 'MOVED_SCHEDULED' : 'MOVED_AWAITING';
    });
  }
}
