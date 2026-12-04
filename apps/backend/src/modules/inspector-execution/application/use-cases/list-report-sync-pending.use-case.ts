import type { AuthContext, ReportSyncPendingOpsItem } from '@properfy/shared';
import type { IReportSyncReader } from '../../domain/report-sync.reader';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';

export interface ListReportSyncPendingInput {
  page: number;
  pageSize: number;
  actor: AuthContext;
}

export interface ListReportSyncPendingOutput {
  items: ReportSyncPendingOpsItem[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * AM/OP "awaiting sync" ops list (#8, US2). Cross-tenant, platform-wide (like other
 * operations alerts). NEVER carries inspector GPS (root §7.9) — the reader does not
 * select coordinates, and the item shape has none. `elapsedMinutes` is computed here
 * so every row shows how long the report has been awaiting sync.
 */
export class ListReportSyncPendingUseCase {
  constructor(
    private readonly reader: IReportSyncReader,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async execute(input: ListReportSyncPendingInput): Promise<ListReportSyncPendingOutput> {
    const { actor, page, pageSize } = input;

    this.authorizationService.assertRoles(actor, ['AM', 'OP'], {
      action: 'report_sync.view',
      entityType: 'InspectionExecution',
    });

    const now = Date.now();
    const { items, total } = await this.reader.listAwaitingSync({ page, pageSize });

    return {
      items: items.map((row) => ({
        appointmentId: row.appointmentId,
        appointmentCode: row.appointmentCode,
        agencyName: row.agencyName,
        inspectorId: row.inspectorId,
        inspectorName: row.inspectorName,
        propertyAddress: row.propertyAddress,
        declaredAt: row.declaredAt.toISOString(),
        elapsedMinutes: Math.max(0, Math.floor((now - row.declaredAt.getTime()) / 60_000)),
      })),
      total,
      page,
      pageSize,
    };
  }
}
