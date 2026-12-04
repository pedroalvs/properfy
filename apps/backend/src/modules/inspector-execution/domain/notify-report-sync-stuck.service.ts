/**
 * OP/AM alert port for a report stuck "awaiting sync" past the threshold (#8, US2).
 * Non-critical, email-only (never SMS), platform-scoped (the ops office, cross-tenant).
 */
export interface NotifyReportSyncStuckInput {
  appointmentCode: string;
  inspectorName: string | null;
  agencyName: string;
  /** Whole hours the external report has been awaiting sync. */
  hoursAwaitingSync: number;
}

export interface INotifyReportSyncStuckService {
  notify(input: NotifyReportSyncStuckInput): Promise<void>;
}
