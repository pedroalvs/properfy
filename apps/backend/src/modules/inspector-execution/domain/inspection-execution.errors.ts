import { NotFoundError, ForbiddenError, ConflictError, DomainError } from '../../../shared/domain/errors';

export class ExecutionAppointmentNotFoundError extends NotFoundError {
  constructor() {
    super('APPOINTMENT_NOT_FOUND', 'Appointment not found or not assigned to this inspector');
  }
}

export class ExecutionT1BlockedError extends ForbiddenError {
  constructor() {
    // The message reaches the inspector verbatim (422/403 envelope -> ApiError.message
    // -> snackbar), so it states the blocker rather than the rule's internal name.
    // "T-1" was accurate only for the day-before case; the same error now also covers
    // a job whose date has already passed and was never confirmed.
    super('EXECUTION_T1_BLOCKED', 'The tenant has not confirmed this inspection yet');
  }
}

export class ExecutionAlreadyFinishedError extends ConflictError {
  constructor() {
    super('EXECUTION_ALREADY_FINISHED', 'Inspection execution already completed');
  }
}

export class ExecutionNotFinishedError extends ConflictError {
  constructor() {
    super('EXECUTION_NOT_FINISHED', 'Inspection execution is not finished');
  }
}

export class ExecutionNotStartedError extends NotFoundError {
  constructor() {
    super('EXECUTION_NOT_STARTED', 'No inspection execution found for this appointment');
  }
}

export class IdempotencyKeyMissingError extends DomainError {
  constructor() {
    super('IDEMPOTENCY_KEY_MISSING', 'Idempotency-Key header is required', 400);
  }
}

export class AssetMimeTypeNotAllowedError extends DomainError {
  constructor() {
    super('ASSET_MIME_TYPE_NOT_ALLOWED', 'MIME type not allowed for this asset kind', 422);
  }
}

export class AssetNotFoundError extends NotFoundError {
  constructor() {
    super('ASSET_NOT_FOUND', 'Asset not found or not owned by this inspector');
  }
}

export class ExecutionTimeWindowError extends DomainError {
  constructor(reason: string) {
    super('EXECUTION_TIME_WINDOW_EXCEEDED', reason, 422);
  }
}

/**
 * Check-in refused by the geofence in BLOCK mode (F03, L-F03-08). The message
 * reaches the inspector verbatim and tells them what to do; `details` feed the
 * PWA. `distanceMeters`/`radiusMeters` are whole metres.
 */
export class GeofenceOutOfRadiusError extends DomainError {
  constructor(distanceMeters: number, radiusMeters: number, accuracyMeters: number | null) {
    super(
      'GEOFENCE_OUT_OF_RADIUS',
      `You are ${distanceMeters} m from the property. Check-in is only allowed within ${radiusMeters} m. If you are at the right address, contact operations.`,
      422,
      { distanceMeters, radiusMeters, accuracyMeters },
    );
    this.name = 'GeofenceOutOfRadiusError';
  }
}

/** A new can't-do (different Idempotency-Key) for a job this inspector already reported. */
export class CantDoAlreadyReportedError extends ConflictError {
  constructor() {
    super('CANT_DO_ALREADY_REPORTED', 'You already reported this job. It is no longer on your route.');
  }
}

/** The field-event target is assigned to the inspector but no longer SCHEDULED. */
export class FieldEventAppointmentNotScheduledError extends ConflictError {
  constructor() {
    super('FIELD_EVENT_APPOINTMENT_NOT_SCHEDULED', 'This job is not scheduled for you any more.');
  }
}

/** Running-late notice refused (not today, already checked in, or finished). */
export class LateNoticeNotAllowedError extends DomainError {
  constructor(message: string) {
    super('LATE_NOTICE_NOT_ALLOWED', message, 422);
  }
}

/** Same Idempotency-Key replayed with a different field-event payload. */
export class FieldEventIdempotencyPayloadMismatchError extends ConflictError {
  constructor() {
    super(
      'FIELD_EVENT_IDEMPOTENCY_PAYLOAD_MISMATCH',
      'This Idempotency-Key was already used with a different request',
    );
  }
}

/**
 * Report-sync declare refused because the job is not a finished (DONE/executed) job
 * (#8). The marker only applies after check-out.
 */
export class ReportSyncNotDoneError extends ConflictError {
  constructor() {
    super('REPORT_SYNC_NOT_DONE', 'This job is not finished yet, so it cannot be marked awaiting sync.');
  }
}

/**
 * Report-sync declare refused because the job's agency has no external Inspection App
 * link (#8) — there is nothing to sync.
 */
export class ReportSyncNotApplicableError extends DomainError {
  constructor() {
    super(
      'REPORT_SYNC_NOT_APPLICABLE',
      'This job has no linked external inspection app, so there is no report to sync.',
      422,
    );
  }
}

export class AssetUploadExpiredError extends DomainError {
  constructor() {
    super('ASSET_UPLOAD_EXPIRED', 'Presigned upload URL has expired', 410);
  }
}

export class AssetUploadNotFoundInStorageError extends DomainError {
  constructor() {
    super('ASSET_UPLOAD_NOT_FOUND_IN_STORAGE', 'Upload not found in storage', 422);
  }
}
