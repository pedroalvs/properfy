import { type AuthContext, type AppointmentApp, type AppointmentCustomField, type AvailableSlot, type PropertyType, type InspectorIssue, type FileCounts, isAppointmentOverdue } from '@properfy/shared';
import { ForbiddenError } from '../../../../shared/domain/errors';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';
import type { IAppointmentRepository, AppointmentWithRelations } from '../../domain/appointment.repository';
import type { IInspectorFieldEventRepository } from '../../../inspector-execution/domain/inspector-field-event.repository';
import type { IInspectionExecutionRepository } from '../../../inspector-execution/domain/inspection-execution.repository';
import type { IPropertyFileCountReader } from '../../../property-file/domain/property-file.repository';
import type { LatestCantDo } from '../../../inspector-execution/domain/inspector-field-event.entity';
import type { IAppCredentialRepository } from '../../../app-credential/domain/app-credential.repository';
import { toAppointmentApp } from '../../../app-credential/application/appointment-app.mapper';
import {
  AppointmentNotFoundError,
  AppointmentAccessDeniedError,
} from '../../domain/appointment.errors';

export interface GetAppointmentInput {
  appointmentId: string;
  actor: AuthContext;
}

export interface GetAppointmentOutput {
  id: string;
  appointmentNumber: number;
  tenantId: string;
  branchId: string;
  propertyId: string;
  serviceTypeId: string;
  inspectorId: string | null;
  status: string;
  scheduledDate: Date;
  timeSlotStart: string;
  timeSlotEnd: string;
  keyRequired: boolean;
  meetingLocation: string | null;
  keyLocation: string | null;
  rentalTenantConfirmationStatus: string;
  priceAmount: number;
  payoutAmount: number;
  pricingRuleSnapshotJson: Record<string, unknown>;
  notes: string | null;
  rentalTenantNote: string | null;
  observation: string | null;
  customFieldsJson: AppointmentCustomField[] | null;
  reason: string | null;
  rejectionReasonCode: string | null;
  createdByUserId: string;
  doneCheckedByUserId: string | null;
  doneCheckedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  // Enriched flat fields
  /** Formatted appointment code (e.g. "INS-0042"). */
  appointmentCode: string;
  propertyAddress: string;
  contactName: string;
  contactPhone: string | null;
  contactEmail: string | null;
  inspectorName: string | null;
  branchName: string;
  serviceTypeName: string;
  flowType: string | null;
  /** Tenant (agency) display name — labelled "CLIENT" in the map detail panel (025 §FR-451). */
  clientName: string;
  /**
   * Owning agency's occupant-contact switch, so the UI can disable "Send Portal Link"
   * with a reason rather than letting the operator find out via a 409.
   */
  rentalTenantNotificationsEnabled: boolean;
  serviceGroupId: string | null;
  /** Service group code = String(group_number); null when ungrouped. */
  serviceGroupCode: string | null;
  isOverdue: boolean;
  cancellationReason: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Property detail attributes (nullable — legacy properties have no values). */
  propertyType: PropertyType | null;
  propertyAddressLine2: string | null;
  propertyPrivateAreaM2: number | null;
  propertyTotalAreaM2: number | null;
  propertyFurnished: boolean | null;
  propertyLinenProvided: boolean | null;
  propertyRentAmount: number | null;
  /** @deprecated Use contacts[] array. Kept for backward compat — returns the primary contact. */
  contact: {
    id: string;
    rentalTenantName: string;
    primaryEmail: string | null;
    primaryPhone: string | null;
  } | null;
  /** Enriched contacts array (feature 021 junction + snapshot). Primary first, then insertion order. */
  contacts: Array<{
    id: string;
    contactId: string | null;
    role: string;
    isPrimary: boolean;
    snapshotName: string;
    snapshotEmail: string | null;
    snapshotPhone: string | null;
  }>;
  restrictions: Array<{
    id: string;
    isHome: boolean;
    unavailableDaysJson: string[] | null;
    unavailableHoursJson: string[] | null;
    /** Weekly availability the rental tenant offered when declining in the portal. */
    availableSlotsJson: AvailableSlot[] | null;
    notes: string | null;
    source: string;
  }>;
  /** Weekly availability the rental tenant offered, flattened for detail consumers. */
  rentalTenantAvailableSlots: AvailableSlot[] | null;
  /** True when an active (non-superseded) confirmation cycle exists — enables "Copy Portal Link" button. */
  hasActivePortalToken: boolean;
  /** App credentials linked to this appointment (live reference). */
  apps: AppointmentApp[];
  /** Latest "Can't do this job" report, flattened onto the detail; null when none (F03). */
  inspectorIssue: InspectorIssue | null;
  /** Per-type counts of non-deleted READY property files on this appointment (F10 C.9). */
  fileCounts: FileCounts;
  /**
   * External report "awaiting sync" marker (#8). Set only on a DONE job an inspector
   * flagged as not-yet-synced to the external app; null otherwise.
   */
  reportSyncPending: { declaredAt: string } | null;
}

/** Map the latest CANT_DO projection to the `inspectorIssue` wire shape (F03). */
export function toInspectorIssue(latest: LatestCantDo | null): InspectorIssue | null {
  if (!latest) return null;
  return {
    reason: latest.reasonCode,
    note: latest.note,
    inspectorId: latest.inspectorId,
    inspectorName: latest.inspectorName,
    occurredAt: latest.occurredAt.toISOString(),
  };
}

function mapToOutput(
  found: AppointmentWithRelations,
  apps: AppointmentApp[],
  inspectorIssue: InspectorIssue | null,
  fileCounts: FileCounts,
  reportSyncPending: { declaredAt: string } | null,
): GetAppointmentOutput {
  const { appointment, contact, restrictions } = found;
  const prefix = found.tenantAppointmentCodePrefix ?? 'INS';
  const padded = String(appointment.appointmentNumber).padStart(4, '0');
  const appointmentCode = `${prefix}-${padded}`;
  return {
    id: appointment.id,
    appointmentNumber: appointment.appointmentNumber,
    tenantId: appointment.tenantId,
    branchId: appointment.branchId,
    propertyId: appointment.propertyId,
    serviceTypeId: appointment.serviceTypeId,
    inspectorId: appointment.inspectorId,
    status: appointment.status,
    scheduledDate: appointment.scheduledDate,
    timeSlotStart: appointment.timeSlotStart,
    timeSlotEnd: appointment.timeSlotEnd,
    keyRequired: appointment.keyRequired,
    meetingLocation: appointment.meetingLocation,
    keyLocation: appointment.keyLocation,
    rentalTenantConfirmationStatus: appointment.rentalTenantConfirmationStatus,
    priceAmount: appointment.priceAmount,
    payoutAmount: appointment.payoutAmount,
    pricingRuleSnapshotJson: appointment.pricingRuleSnapshotJson,
    notes: appointment.notes,
    rentalTenantNote: appointment.rentalTenantNote,
    observation: appointment.observation,
    customFieldsJson: appointment.customFieldsJson,
    reason: appointment.reason,
    rejectionReasonCode: appointment.rejectionReasonCode ?? null,
    createdByUserId: appointment.createdByUserId,
    doneCheckedByUserId: appointment.doneCheckedByUserId,
    doneCheckedAt: appointment.doneCheckedAt,
    createdAt: appointment.createdAt,
    updatedAt: appointment.updatedAt,
    // Enriched fields from joins
    appointmentCode,
    propertyAddress: found.propertyAddress ?? '',
    contactName: contact?.effectiveName ?? '',
    contactPhone: contact?.effectivePhone ?? null,
    contactEmail: contact?.effectiveEmail ?? null,
    inspectorName: found.inspectorName ?? null,
    branchName: found.branchName ?? '',
    serviceTypeName: found.serviceTypeName ?? '',
    flowType: found.serviceTypeFlowType ?? null,
    clientName: found.tenantName ?? '',
    // Undefined (older fixtures) means enabled, matching the schema default.
    rentalTenantNotificationsEnabled: found.tenantRentalTenantNotificationsEnabled !== false,
    serviceGroupId: appointment.serviceGroupId ?? null,
    serviceGroupCode: found.serviceGroupNumber != null ? String(found.serviceGroupNumber) : null,
    isOverdue: isAppointmentOverdue({
      status: appointment.status,
      createdAt: appointment.createdAt,
    }),
    cancellationReason: appointment.reason,
    latitude: found.propertyLatitude ?? null,
    longitude: found.propertyLongitude ?? null,
    propertyType: found.propertyType ?? null,
    propertyAddressLine2: found.propertyAddressLine2 ?? null,
    propertyPrivateAreaM2: found.propertyPrivateAreaM2 ?? null,
    propertyTotalAreaM2: found.propertyTotalAreaM2 ?? null,
    propertyFurnished: found.propertyFurnished ?? null,
    propertyLinenProvided: found.propertyLinenProvided ?? null,
    propertyRentAmount: found.propertyRentAmount ?? null,
    contact: contact
      ? {
          id: contact.id,
          rentalTenantName: contact.effectiveName,
          primaryEmail: contact.effectiveEmail,
          primaryPhone: contact.effectivePhone,
        }
      : null,
    contacts: (found.contacts ?? (contact ? [contact] : [])).map((c) => ({
      id: c.id,
      contactId: c.contactId,
      role: c.role,
      isPrimary: c.isPrimary,
      snapshotName: c.effectiveName,
      snapshotEmail: c.effectiveEmail,
      snapshotPhone: c.effectivePhone,
    })),
    restrictions: restrictions.map((r) => ({
      id: r.id,
      isHome: r.isHome,
      unavailableDaysJson: r.unavailableDaysJson,
      unavailableHoursJson: r.unavailableHoursJson,
      availableSlotsJson: r.availableSlotsJson,
      notes: r.notes,
      source: r.source,
    })),
    rentalTenantAvailableSlots:
      restrictions
        .map((restriction) => restriction.availableSlotsJson)
        .find((slots) => slots?.length) ?? null,
    hasActivePortalToken: found.hasActivePortalToken,
    apps,
    inspectorIssue,
    fileCounts,
    reportSyncPending,
  };
}

const EMPTY_FILE_COUNTS: FileCounts = {
  total: 0,
  issues: 0,
  documents: 0,
  reports: 0,
  other: 0,
};

export class GetAppointmentUseCase {
  constructor(
    private readonly appointmentRepo: IAppointmentRepository,
    private readonly authorizationService: AuthorizationService,
    private readonly appCredentialRepo?: IAppCredentialRepository,
    private readonly fieldEventRepo?: IInspectorFieldEventRepository,
    private readonly fileCountReader?: IPropertyFileCountReader,
    /** #8: serves the external report "awaiting sync" marker on a DONE appointment. */
    private readonly executionRepo?: IInspectionExecutionRepository,
  ) {}

  async execute(input: GetAppointmentInput): Promise<GetAppointmentOutput> {
    const { appointmentId, actor } = input;

    this.authorizationService.assertRoles(actor, ['AM', 'OP', 'CL_ADMIN', 'CL_USER', 'INSP'], { action: 'appointment.view', entityType: 'Appointment' });

    // AM/OP/INSP: platform-wide / cross-tenant access (no tenant_id filter
    // at the repo layer). OP is cross-tenant per CLAUDE.md §6 and
    // `specs/DECISIONS.md` DEC-003 — aligning with the `list-appointments`
    // contract so OP get-by-id and list behaviour stay consistent. INSP
    // is further narrowed after the lookup by `inspectorId` equality.
    // CL_ADMIN/CL_USER: scoped by tenantId from JWT and verified again
    // after the lookup.
    const tenantId =
      actor.role === 'AM' || actor.role === 'OP' || actor.role === 'INSP'
        ? null
        : actor.tenantId;

    const found = await this.appointmentRepo.findById(appointmentId, tenantId);
    if (!found || found.appointment.isDeleted()) {
      throw new AppointmentNotFoundError();
    }

    // CL_ADMIN/CL_USER: verify tenant scope
    if (actor.role === 'CL_ADMIN' || actor.role === 'CL_USER') {
      if (found.appointment.tenantId !== actor.tenantId) {
        throw new AppointmentNotFoundError();
      }
    }

    // INSP: can only see their assigned appointments
    if (actor.role === 'INSP') {
      if (!actor.inspectorId) {
        throw new ForbiddenError('INSPECTOR_NOT_LINKED', 'Inspector profile not linked to user account');
      }
      if (found.appointment.inspectorId !== actor.inspectorId) {
        throw new AppointmentAccessDeniedError();
      }
    }

    const apps: AppointmentApp[] = this.appCredentialRepo
      ? (
          await this.appCredentialRepo.findEffectiveForAppointment(
            found.appointment.id,
            found.appointment.tenantId,
            found.appointment.branchId,
          )
        ).map(toAppointmentApp)
      : [];

    // `inspectorIssue` carries another person's name/id, so it is for the
    // operation and the agency only. An inspector must never learn a peer
    // inspector's identity through their own appointment view — they see only
    // their OWN last report, via `lastFieldIssue` on the inspector detail (D28).
    const latestCantDo =
      this.fieldEventRepo && actor.role !== 'INSP'
        ? await this.fieldEventRepo.findLatestCantDoByAppointmentId(found.appointment.id)
        : null;

    const fileCounts = this.fileCountReader
      ? await this.fileCountReader.countsByAppointment(
          found.appointment.id,
          found.appointment.tenantId,
        )
      : EMPTY_FILE_COUNTS;

    // #8: the awaiting-sync marker is only ever set on a DONE job, so read it only then.
    let reportSyncPending: { declaredAt: string } | null = null;
    if (this.executionRepo && found.appointment.status === 'DONE') {
      const execution = await this.executionRepo.findByAppointmentId(found.appointment.id);
      if (execution?.isReportSyncPending() && execution.reportSyncPendingAt) {
        reportSyncPending = { declaredAt: execution.reportSyncPendingAt.toISOString() };
      }
    }

    return mapToOutput(found, apps, toInspectorIssue(latestCantDo), fileCounts, reportSyncPending);
  }
}
