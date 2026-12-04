import type { AuthContext, InspectorReportSyncPendingItem } from '@properfy/shared';
import type { IReportSyncReader } from '../../domain/report-sync.reader';
import { ForbiddenError } from '../../../../shared/domain/errors';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';

export interface ListInspectorReportSyncPendingInput {
  actor: AuthContext;
}

export interface ListInspectorReportSyncPendingOutput {
  items: InspectorReportSyncPendingItem[];
}

/**
 * The inspector's own "awaiting sync" jobs (#8, US3) — the Today line links here.
 * Own-scope: the reader is filtered by `actor.inspectorId`, never cross-inspector.
 */
export class ListInspectorReportSyncPendingUseCase {
  constructor(
    private readonly reader: IReportSyncReader,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async execute(
    input: ListInspectorReportSyncPendingInput,
  ): Promise<ListInspectorReportSyncPendingOutput> {
    const { actor } = input;

    this.authorizationService.assertRoles(actor, ['INSP'], {
      action: 'inspector.view_own',
      entityType: 'InspectionExecution',
    });
    if (!actor.inspectorId) {
      throw new ForbiddenError('INSPECTOR_NOT_LINKED', 'Inspector profile not linked to user account');
    }

    const rows = await this.reader.listAwaitingSyncForInspector(actor.inspectorId);

    return {
      items: rows.map((row) => ({
        appointmentId: row.appointmentId,
        appointmentCode: row.appointmentCode,
        propertyAddress: row.propertyAddress,
        suburb: row.suburb,
        declaredAt: row.declaredAt.toISOString(),
      })),
    };
  }
}
