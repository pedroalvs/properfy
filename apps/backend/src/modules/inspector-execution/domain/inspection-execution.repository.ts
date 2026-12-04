import type { Prisma } from '@prisma/client';
import type { InspectionExecutionEntity } from './inspection-execution.entity';

export interface IInspectionExecutionRepository {
  findByAppointmentId(appointmentId: string): Promise<InspectionExecutionEntity | null>;
  findByAppointmentIds(appointmentIds: string[]): Promise<InspectionExecutionEntity[]>;
  save(execution: InspectionExecutionEntity): Promise<void>;
  update(
    id: string,
    data: Partial<{
      finishedAt: Date | null;
      resumedAt: Date | null;
      finishLatitude: number;
      finishLongitude: number;
      // F03 finish capture.
      finishAccuracyMeters: number | null;
      finishClientAt: Date | null;
      finishGeolocationDistanceMeters: number | null;
      finishOutOfRadius: boolean;
    }>,
    tx?: Prisma.TransactionClient,
  ): Promise<void>;
  /**
   * Mark an in-progress execution as abandoned (post-check-in "Can't do this
   * job"). The row is kept as a record; all readers then treat it as not started.
   */
  markAbandoned(id: string, abandonedAt: Date, tx?: Prisma.TransactionClient): Promise<void>;
  /**
   * Restart an abandoned execution in place (re-offer, new inspector). Overwrites
   * the start capture and the applied radius, and clears finish/resumed/abandoned
   * so the row reads as a fresh in-progress check-in. Reuses the same row id.
   */
  restart(
    id: string,
    data: {
      inspectorId: string;
      startedAt: Date;
      startLatitude: number;
      startLongitude: number;
      geolocationDistanceMeters: number | null;
      startAccuracyMeters: number | null;
      startClientAt: Date | null;
      outOfRadius: boolean;
      outOfWindow: boolean;
      geofenceRadiusMeters: number;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<void>;
  findStuckExecutions(olderThanHours: number): Promise<InspectionExecutionEntity[]>;

  /**
   * Declare the external report "awaiting sync" (#8) on an appointment's execution.
   * Idempotent: a no-op (returns false) when already awaiting sync. Re-declaring after
   * a prior clear re-opens a fresh episode — it resets cleared_at/_by and alerted_at.
   * Returns true when it set (or re-set) the marker.
   */
  declareReportSyncPending(
    appointmentId: string,
    declaredAt: Date,
    declaredByUserId: string | null,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean>;

  /**
   * Clear the "awaiting sync" marker ("Mark as synced" / ops resolve / auto-clear on
   * reopen-reassign). Idempotent: a no-op (returns false) when not currently awaiting.
   * `clearedByUserId` is null for a SYSTEM auto-clear. Returns true when it cleared.
   */
  clearReportSyncPending(
    appointmentId: string,
    clearedAt: Date,
    clearedByUserId: string | null,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean>;

  /**
   * Mark the QA alert as sent for a currently-awaiting execution so it never re-alerts
   * this episode. Optimistic on `report_sync_alerted_at IS NULL` + still awaiting;
   * returns true when it claimed the alert (so the caller should send exactly one).
   */
  markReportSyncAlerted(
    executionId: string,
    alertedAt: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean>;
}
