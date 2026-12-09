import type { AuthContext, AppointmentApp, AppointmentCustomField, PropertyType, GeofenceMode, InspectorLastFieldIssue } from '@properfy/shared';
import { normalizeCustomFields } from '@properfy/shared';
import type { IPlatformSettingsReader } from '../../../../shared/domain/platform-settings';
import type { IAppointmentRepository, AppointmentWithRelations } from '../../../appointment/domain/appointment.repository';
import type { IAppCredentialRepository } from '../../../app-credential/domain/app-credential.repository';
import { toAppointmentApp } from '../../../app-credential/application/appointment-app.mapper';
import type { ITenantRepository } from '../../../tenant/domain/tenant.repository';
import type { IInspectionExecutionRepository } from '../../domain/inspection-execution.repository';
import type { IInspectorFieldEventRepository } from '../../domain/inspector-field-event.repository';
import type { IServiceTypeReader } from '../../domain/service-type-reader';
import type { IContactReader, ContactRegistryInfo, ContactRegistryChannel } from '../../domain/contact-reader';
import { T1VisibilityService } from '../../domain/t1-visibility.service';
import { ForbiddenError } from '../../../../shared/domain/errors';
import { civilDateInTimezone, PLATFORM_TIMEZONE } from '../../../../shared/domain/timezone-date';
import type { ITenantTimezoneLookup } from '../../../../shared/application/tenant-timezone';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';
import type { Logger } from '../../../../shared/infrastructure/logger';
import {
  ExecutionAppointmentNotFoundError,
  ExecutionT1BlockedError,
} from '../../domain/inspection-execution.errors';

export interface GetAppointmentDetailInput {
  appointmentId: string;
  actor: AuthContext;
}

export interface JobDetailsAgency {
  id: string;
  name: string;
  branchName?: string | null;
}

export interface JobDetailsTenantContact {
  name: string;
  email: string | null;
  phone: string | null;
  role: string;
  isPrimary: boolean;
  // Live-registry enrichment (021). Absent when no contact reader is wired;
  // null/empty for inline contacts (no contactId) or missing registry rows.
  type?: string | null;
  company?: string | null;
  additionalChannels?: ContactRegistryChannel[];
}

export interface JobDetailsKeys {
  keyRequired: boolean;
  keyLocation: string | null;
}

export interface JobDetailsKeyLocation {
  address: string;
  mapLinkUrl: string;
}

export interface JobDetailsPropertyManager {
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
}

export interface JobDetailsPayment {
  payoutAmount: number;
  currency: string;
}

export interface JobDetailsInspectionAppLink {
  url: string;
  label: string;
}

export interface JobDetails {
  agency: JobDetailsAgency;
  tenantContacts: JobDetailsTenantContact[];
  keys: JobDetailsKeys;
  keyLocation?: JobDetailsKeyLocation;
  propertyManager: JobDetailsPropertyManager | null;
  payment: JobDetailsPayment;
  inspectionAppLink?: JobDetailsInspectionAppLink;
}

export interface AppointmentDetailOutput {
  id: string;
  /** Formatted appointment code (e.g. "INS-0042"). */
  appointmentCode: string;
  status: string;
  scheduledDate: string;
  /** Bare HH:mm (PWA reconstructs the gating Date from scheduledDate + start). */
  timeSlotStart: string;
  timeSlotEnd: string;
  serviceTypeId: string;
  serviceTypeName: string | null;
  flowType: string;
  propertyId: string;
  /** Property (realty) code — PREFIX-PROP-0001; doc §7.4 shows it on the detail page. */
  propertyCode?: string;
  propertyAddress: string;
  suburb: string;
  propertyLatitude: number | null;
  propertyLongitude: number | null;
  propertyAddressLine2: string | null;
  propertyType: PropertyType | null;
  propertyPrivateAreaM2: number | null;
  propertyTotalAreaM2: number | null;
  propertyFurnished: boolean | null;
  propertyLinenProvided: boolean | null;
  // Rent amount intentionally omitted from the property block above — commercial
  // information not for inspectors.
  rentalTenantConfirmationStatus: string;
  rentalTenantConfirmation: string;
  keyRequired: boolean;
  meetingLocation: string | null;
  keyLocation: string | null;
  rentalTenantName: string;
  rentalTenantPhone: string | null;
  rentalTenantEmail: string | null;
  notes: string | null;
  /** Note left by the rental tenant via the portal (distinct from `notes`/`observation`). */
  rentalTenantNote: string | null;
  observation: string | null;
  restrictionsSummary: string | null;
  /** Operator-defined custom fields, read-only for the inspector (max 4). */
  customFields: AppointmentCustomField[];
  contact: {
    rentalTenantName: string;
    primaryEmail: string | null;
    primaryPhone: string | null;
  } | null;
  restrictions: Array<{
    isHome: boolean;
    unavailableDaysJson: unknown;
    unavailableHoursJson: unknown;
    notes: string | null;
  }>;
  execution: {
    id: string;
    startedAt: string;
    finishedAt: string | null;
    resumedAt: string | null;
    startLatitude: number;
    startLongitude: number;
    finishLatitude: number | null;
    finishLongitude: number | null;
    geolocationDistanceMeters: number | null;
    status: 'IN_PROGRESS' | 'FINISHED';
    startAccuracyMeters?: number | null;
    finishAccuracyMeters?: number | null;
    finishGeolocationDistanceMeters?: number | null;
    outOfRadius?: boolean;
    outOfWindow?: boolean;
    finishOutOfRadius?: boolean;
  } | null;
  /** The geofence radius + mode in force (F03), served so the PWA shows the right warning copy. */
  geofence?: { radiusMeters: number; mode: GeofenceMode };
  /**
   * The inspector's own last "Can't do this job" on this appointment (F03, D28).
   * Set ONLY when the latest CANT_DO was reported by this same inspector (a
   * re-offered job re-accepted by them); null otherwise — they never see another
   * inspector's report.
   */
  lastFieldIssue?: InspectorLastFieldIssue | null;
  /**
   * External report "awaiting sync" marker (#8). Set only on a DONE job the inspector
   * flagged as not-yet-synced; null otherwise. Drives the detail "Mark as synced" control.
   */
  reportSyncPending?: { declaredAt: string } | null;
  jobDetails: JobDetails | null;
  /** App credentials linked to this appointment (live reference). */
  apps: AppointmentApp[];
}

export class GetAppointmentDetailUseCase {
  private readonly t1Service = new T1VisibilityService();

  constructor(
    private readonly appointmentRepo: IAppointmentRepository,
    private readonly executionRepo: IInspectionExecutionRepository,
    private readonly serviceTypeReader: IServiceTypeReader,
    private readonly authorizationService: AuthorizationService,
    private readonly tenantRepo: ITenantRepository,
    private readonly appCredentialRepo?: IAppCredentialRepository,
    private readonly contactReader?: IContactReader,
    private readonly logger?: Logger,
    /** Cached tenants.timezone lookup — preferred over a full tenant fetch on this hot path. */
    private readonly tenantTimezoneLookup?: ITenantTimezoneLookup,
    /** Platform settings reader (F03) — serves the geofence radius/mode to the PWA. */
    private readonly platformSettings?: IPlatformSettingsReader,
    /** Field-event reader (F03, D28) — serves the inspector's own last can't-do. */
    private readonly fieldEventRepo?: IInspectorFieldEventRepository,
  ) {}

  async execute(input: GetAppointmentDetailInput): Promise<AppointmentDetailOutput> {
    const { appointmentId, actor } = input;

    this.authorizationService.assertRoles(actor, ['INSP'], {
      action: 'inspector.view_own',
      entityType: 'Appointment',
    });

    if (!actor.inspectorId) {
      throw new ForbiddenError('INSPECTOR_NOT_LINKED', 'Inspector profile not linked to user account');
    }

    // Load appointment with cross-tenant access (inspectors are cross-tenant)
    const result = await this.appointmentRepo.findById(appointmentId, null);
    if (!result) {
      throw new ExecutionAppointmentNotFoundError();
    }

    const { appointment, contact, contacts, restrictions } = result;

    // Verify inspector assignment
    if (appointment.inspectorId !== actor.inspectorId) {
      throw new ExecutionAppointmentNotFoundError();
    }

    // Only SCHEDULED or DONE appointments are accessible
    if (appointment.status !== 'SCHEDULED' && appointment.status !== 'DONE') {
      throw new ExecutionAppointmentNotFoundError();
    }

    // Apply T-1 rule for SCHEDULED appointments only
    if (appointment.status === 'SCHEDULED') {
      const st = await this.serviceTypeReader.findById(appointment.serviceTypeId);
      const flowType = st?.flowType ?? 'ROUTINE';
      // T-1 visibility is a rule of the appointment: use its AGENCY timezone
      // (via the shared cached lookup — this is a hot PWA path).
      const agencyTz = this.tenantTimezoneLookup
        ? await this.tenantTimezoneLookup.getTenantTimezone(appointment.tenantId)
        : (await this.tenantRepo.findById(appointment.tenantId))?.timezone;
      const todayCivil = civilDateInTimezone(new Date(), agencyTz ?? PLATFORM_TIMEZONE);
      const isVisible = this.t1Service.isVisibleForInspector(
        flowType,
        appointment.rentalTenantConfirmationStatus,
        appointment.keyRequired,
        appointment.scheduledDate,
        todayCivil,
      );
      if (!isVisible) {
        throw new ExecutionT1BlockedError();
      }
    }

    // Load execution. An abandoned check-in (post-check-in can't-do) reads as "not
    // started" for the inspector — the re-offered job shows Check in again.
    const loadedExecution = await this.executionRepo.findByAppointmentId(appointmentId);
    const execution = loadedExecution && !loadedExecution.isAbandoned() ? loadedExecution : null;

    const scheduledDate =
      appointment.scheduledDate instanceof Date
        ? appointment.scheduledDate.toISOString().split('T')[0]!
        : String(appointment.scheduledDate);
    const serviceType = await this.serviceTypeReader.findById(appointment.serviceTypeId);
    const restrictionsSummary = restrictions
      .map((restriction) => restriction.notes?.trim())
      .filter((note): note is string => Boolean(note))
      .join(' | ') || null;

    // Build jobDetails payload
    const jobDetails = await this.buildJobDetails(appointment, contacts, result.branchName);

    // App credentials surfaced on this appointment: explicit links plus the
    // agency's defaults (live reference — current values).
    const apps: AppointmentApp[] = this.appCredentialRepo
      ? (
          await this.appCredentialRepo.findEffectiveForAppointment(
            appointment.id,
            appointment.tenantId,
            appointment.branchId,
          )
        ).map(toAppointmentApp)
      : [];

    const codePrefix = result.tenantAppointmentCodePrefix ?? 'INS';
    const codePadded = String(appointment.appointmentNumber).padStart(4, '0');
    const appointmentCode = `${codePrefix}-${codePadded}`;

    const geofenceSettings = this.platformSettings
      ? await this.platformSettings.get('fieldEvents')
      : null;

    // The inspector's own last can't-do (D28): surfaced only when the latest
    // CANT_DO of this appointment was reported by this same inspector.
    const latestCantDo = this.fieldEventRepo
      ? await this.fieldEventRepo.findLatestCantDoByAppointmentId(appointmentId)
      : null;
    const lastFieldIssue: InspectorLastFieldIssue | null =
      latestCantDo && latestCantDo.inspectorId === actor.inspectorId
        ? {
            reason: latestCantDo.reasonCode,
            note: latestCantDo.note,
            occurredAt: latestCantDo.occurredAt.toISOString(),
          }
        : null;

    return {
      id: appointment.id,
      appointmentCode,
      status: appointment.status,
      scheduledDate,
      timeSlotStart: appointment.timeSlotStart,
      timeSlotEnd: appointment.timeSlotEnd,
      serviceTypeId: appointment.serviceTypeId,
      serviceTypeName: result.serviceTypeName ?? serviceType?.name ?? null,
      flowType: serviceType?.flowType ?? 'ROUTINE',
      propertyId: appointment.propertyId,
      propertyCode: result.propertyCode,
      propertyAddress: result.propertyAddress ?? '',
      suburb: result.propertySuburb ?? '',
      propertyLatitude: result.propertyLatitude ?? null,
      propertyLongitude: result.propertyLongitude ?? null,
      propertyAddressLine2: result.propertyAddressLine2 ?? null,
      propertyType: result.propertyType ?? null,
      propertyPrivateAreaM2: result.propertyPrivateAreaM2 ?? null,
      propertyTotalAreaM2: result.propertyTotalAreaM2 ?? null,
      propertyFurnished: result.propertyFurnished ?? null,
      propertyLinenProvided: result.propertyLinenProvided ?? null,
      rentalTenantConfirmationStatus: appointment.rentalTenantConfirmationStatus,
      rentalTenantConfirmation: appointment.rentalTenantConfirmationStatus,
      keyRequired: appointment.keyRequired,
      meetingLocation: appointment.meetingLocation,
      keyLocation: appointment.keyLocation,
      rentalTenantName: contact?.effectiveName ?? '',
      rentalTenantPhone: contact?.effectivePhone ?? null,
      rentalTenantEmail: contact?.effectiveEmail ?? null,
      notes: appointment.notes,
      rentalTenantNote: appointment.rentalTenantNote,
      observation: appointment.observation,
      restrictionsSummary,
      customFields: normalizeCustomFields(appointment.customFieldsJson),
      contact: contact
        ? {
            rentalTenantName: contact.effectiveName,
            primaryEmail: contact.effectiveEmail,
            primaryPhone: contact.effectivePhone,
          }
        : null,
      restrictions: restrictions.map((r) => ({
        isHome: r.isHome,
        unavailableDaysJson: r.unavailableDaysJson,
        unavailableHoursJson: r.unavailableHoursJson,
        notes: r.notes,
      })),
      execution: execution
        ? {
            id: execution.id,
            startedAt: execution.startedAt.toISOString(),
            finishedAt: execution.finishedAt?.toISOString() ?? null,
            resumedAt: execution.resumedAt?.toISOString() ?? null,
            startLatitude: execution.startLatitude,
            startLongitude: execution.startLongitude,
            finishLatitude: execution.finishLatitude,
            finishLongitude: execution.finishLongitude,
            geolocationDistanceMeters: execution.geolocationDistanceMeters,
            status: execution.getStatus() as 'IN_PROGRESS' | 'FINISHED',
            startAccuracyMeters: execution.startAccuracyMeters,
            finishAccuracyMeters: execution.finishAccuracyMeters,
            finishGeolocationDistanceMeters: execution.finishGeolocationDistanceMeters,
            outOfRadius: execution.outOfRadius,
            outOfWindow: execution.outOfWindow,
            finishOutOfRadius: execution.finishOutOfRadius,
          }
        : null,
      geofence: geofenceSettings
        ? { radiusMeters: geofenceSettings.geofenceRadiusMeters, mode: geofenceSettings.geofenceMode }
        : undefined,
      lastFieldIssue,
      // #8: the awaiting-sync marker rides the (finished) execution. `execution` is
      // null for an abandoned check-in, which never carries a marker, so this is safe.
      reportSyncPending:
        execution?.isReportSyncPending() && execution.reportSyncPendingAt
          ? { declaredAt: execution.reportSyncPendingAt.toISOString() }
          : null,
      jobDetails,
      apps,
    };
  }

  private async buildJobDetails(
    appointment: AppointmentWithRelations['appointment'],
    contacts: AppointmentWithRelations['contacts'],
    branchName?: string,
  ): Promise<JobDetails | null> {
    const tenant = await this.tenantRepo.findById(appointment.tenantId);
    if (!tenant) {
      return null;
    }

    // 1. Agency — branch name is carried from the appointment relations; the
    // repository maps a missing branch to '', which we normalise back to null.
    const agency: JobDetailsAgency = {
      id: tenant.id,
      name: tenant.name,
      branchName: branchName || null,
    };

    // Live-registry enrichment (021): batch-load registry rows for linked
    // contacts. Snapshot stays authoritative for name/email/phone; the
    // registry only contributes type/company/additionalChannels.
    let registryById: Map<string, ContactRegistryInfo> | null = null;
    if (this.contactReader) {
      const linkedIds = [...new Set(
        contacts
          .filter((c) => c.role !== 'BROKER') // BROKER never surfaces to the inspector
          .map((c) => c.contactId)
          .filter((id): id is string => id != null),
      )];
      try {
        const rows = linkedIds.length > 0 ? await this.contactReader.findByIds(linkedIds) : [];
        registryById = new Map(rows.map((row) => [row.id, row]));
      } catch (error) {
        // Best-effort enrichment: a registry-lookup failure must never break
        // the detail response — fall back to snapshot-only (legacy shape).
        this.logger?.warn(
          { err: error, appointmentId: appointment.id },
          'Contact registry lookup failed; serving snapshot-only contacts',
        );
        registryById = null;
      }
    }

    const enrichment = (contactId: string | null): Pick<JobDetailsTenantContact, 'type' | 'company' | 'additionalChannels'> | null => {
      if (!registryById) return null;
      const row = contactId ? registryById.get(contactId) : undefined;
      return {
        type: row?.type ?? null,
        company: row?.company ?? null,
        additionalChannels: row?.additionalChannels ?? [],
      };
    };

    // 2. Tenant contacts — exclude PROPERTY_MANAGER and BROKER roles, primary first
    const tenantContacts: JobDetailsTenantContact[] = contacts
      .filter((c) => c.role !== 'PROPERTY_MANAGER' && c.role !== 'BROKER')
      .map((c) => ({
        name: c.effectiveName,
        email: c.effectiveEmail,
        phone: c.effectivePhone,
        role: c.role,
        isPrimary: c.isPrimary,
        ...(enrichment(c.contactId) ?? {}),
      }));

    // 3. Keys
    const keys: JobDetailsKeys = {
      keyRequired: appointment.keyRequired,
      keyLocation: appointment.keyLocation,
    };

    // 4. Key location — only included when keyLocation is non-null
    const keyLocation: JobDetailsKeyLocation | undefined =
      appointment.keyLocation != null
        ? {
            address: appointment.keyLocation,
            mapLinkUrl: `https://maps.google.com/?q=${encodeURIComponent(appointment.keyLocation)}`,
          }
        : undefined;

    // 5. Property manager — snapshot fields, with company from the live registry.
    const pmContact = contacts.find((c) => c.role === 'PROPERTY_MANAGER');
    const propertyManager: JobDetailsPropertyManager | null = pmContact
      ? {
          name: pmContact.effectiveName,
          email: pmContact.effectiveEmail,
          phone: pmContact.effectivePhone,
          company: (pmContact.contactId ? registryById?.get(pmContact.contactId)?.company : null) ?? null,
        }
      : null;

    // 6. Payment
    const payment: JobDetailsPayment = {
      payoutAmount: Number(appointment.payoutAmount),
      currency: tenant.currency ?? 'AUD',
    };

    // 7. Inspection app link — read from tenant settings (defensive, no Zod)
    let inspectionAppLink: JobDetailsInspectionAppLink | undefined;
    const settings = tenant.settingsJson;
    if (
      settings &&
      typeof settings === 'object' &&
      'inspectionAppLink' in settings &&
      settings.inspectionAppLink &&
      typeof settings.inspectionAppLink === 'object'
    ) {
      const link = settings.inspectionAppLink as Record<string, unknown>;
      if (typeof link.url === 'string' && typeof link.label === 'string') {
        inspectionAppLink = { url: link.url, label: link.label };
      }
    }

    const result: JobDetails = {
      agency,
      tenantContacts,
      keys,
      propertyManager,
      payment,
    };

    if (keyLocation) {
      result.keyLocation = keyLocation;
    }

    if (inspectionAppLink) {
      result.inspectionAppLink = inspectionAppLink;
    }

    return result;
  }
}
