import type { PrismaClient, Prisma } from '@prisma/client';
import type {
  IReportSyncReader,
  ReportSyncOpsRow,
  InspectorReportSyncRow,
  StuckReportSyncRow,
} from '../domain/report-sync.reader';

function formatAddress(
  property: { street: string; suburb: string; state: string; postcode: string } | null,
): string | null {
  return property
    ? `${property.street}, ${property.suburb} ${property.state} ${property.postcode}`
    : null;
}

function appointmentCode(prefix: string | null | undefined, appointmentNumber: number): string {
  return `${prefix ?? 'INS'}-${String(appointmentNumber).padStart(4, '0')}`;
}

/** The "currently awaiting sync" predicate (pending set, not cleared) — one source. */
const AWAITING_WHERE = {
  report_sync_pending_at: { not: null },
  report_sync_cleared_at: null,
} satisfies Prisma.InspectionExecutionWhereInput;

export class PrismaReportSyncReader implements IReportSyncReader {
  constructor(private readonly prisma: PrismaClient) {}

  async listAwaitingSync(pagination: {
    page: number;
    pageSize: number;
  }): Promise<{ items: ReportSyncOpsRow[]; total: number }> {
    const [rows, total] = await Promise.all([
      this.prisma.inspectionExecution.findMany({
        where: AWAITING_WHERE,
        orderBy: { report_sync_pending_at: 'desc' },
        skip: (pagination.page - 1) * pagination.pageSize,
        take: pagination.pageSize,
        select: {
          appointment_id: true,
          inspector_id: true,
          report_sync_pending_at: true,
          // NOTE: start/finish coordinates are deliberately NOT selected (§7.9).
          inspector: { select: { name: true } },
          appointment: {
            select: {
              appointment_number: true,
              tenant: { select: { name: true, appointment_code_prefix: true } },
              property: { select: { street: true, suburb: true, state: true, postcode: true } },
            },
          },
        },
      }),
      this.prisma.inspectionExecution.count({ where: AWAITING_WHERE }),
    ]);

    const items: ReportSyncOpsRow[] = rows.map((row) => ({
      appointmentId: row.appointment_id,
      appointmentCode: appointmentCode(
        row.appointment?.tenant?.appointment_code_prefix,
        row.appointment?.appointment_number ?? 0,
      ),
      agencyName: row.appointment?.tenant?.name ?? '',
      inspectorId: row.inspector_id,
      inspectorName: row.inspector?.name ?? null,
      propertyAddress: formatAddress(row.appointment?.property ?? null),
      // AWAITING_WHERE guarantees this is non-null.
      declaredAt: row.report_sync_pending_at as Date,
    }));

    return { items, total };
  }

  async listAwaitingSyncForInspector(inspectorId: string): Promise<InspectorReportSyncRow[]> {
    const rows = await this.prisma.inspectionExecution.findMany({
      where: { ...AWAITING_WHERE, inspector_id: inspectorId },
      orderBy: { report_sync_pending_at: 'desc' },
      select: {
        appointment_id: true,
        report_sync_pending_at: true,
        appointment: {
          select: {
            appointment_number: true,
            tenant: { select: { appointment_code_prefix: true } },
            property: { select: { street: true, suburb: true, state: true, postcode: true } },
          },
        },
      },
    });

    return rows.map((row) => ({
      appointmentId: row.appointment_id,
      appointmentCode: appointmentCode(
        row.appointment?.tenant?.appointment_code_prefix,
        row.appointment?.appointment_number ?? 0,
      ),
      propertyAddress: formatAddress(row.appointment?.property ?? null),
      suburb: row.appointment?.property?.suburb ?? null,
      declaredAt: row.report_sync_pending_at as Date,
    }));
  }

  async countAwaitingSyncForInspector(inspectorId: string): Promise<number> {
    return this.prisma.inspectionExecution.count({
      where: { ...AWAITING_WHERE, inspector_id: inspectorId },
    });
  }

  async findStuckAwaitingSync(declaredBefore: Date): Promise<StuckReportSyncRow[]> {
    const rows = await this.prisma.inspectionExecution.findMany({
      where: {
        ...AWAITING_WHERE,
        report_sync_pending_at: { not: null, lt: declaredBefore },
        report_sync_alerted_at: null,
      },
      orderBy: { report_sync_pending_at: 'asc' },
      select: {
        id: true,
        appointment_id: true,
        report_sync_pending_at: true,
        inspector: { select: { name: true } },
        appointment: {
          select: {
            tenant_id: true,
            appointment_number: true,
            tenant: { select: { name: true, appointment_code_prefix: true } },
          },
        },
      },
    });

    return rows.map((row) => ({
      executionId: row.id,
      appointmentId: row.appointment_id,
      tenantId: row.appointment?.tenant_id ?? '',
      appointmentCode: appointmentCode(
        row.appointment?.tenant?.appointment_code_prefix,
        row.appointment?.appointment_number ?? 0,
      ),
      inspectorName: row.inspector?.name ?? null,
      agencyName: row.appointment?.tenant?.name ?? '',
      declaredAt: row.report_sync_pending_at as Date,
    }));
  }
}
