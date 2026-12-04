import type {
  AlertStuckReportSyncUseCase,
  AlertStuckReportSyncOutput,
} from '../../application/use-cases/alert-stuck-report-sync.use-case';

export class AlertStuckReportSyncWorker {
  constructor(private readonly useCase: AlertStuckReportSyncUseCase) {}

  async execute(): Promise<AlertStuckReportSyncOutput> {
    return this.useCase.execute();
  }
}
