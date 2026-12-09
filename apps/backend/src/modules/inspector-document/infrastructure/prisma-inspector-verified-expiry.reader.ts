import type { PrismaClient } from '@prisma/client';
import { civilDateToDbDate } from '../application/mappers';
import type {
  IInspectorVerifiedExpiryReader,
  VerifiedDocumentExpiry,
} from '../domain/inspector-verified-expiry.reader';

interface ExpiryRow {
  id: string;
  name: string;
  full_name: string | null;
  insurance_expires_at: Date | null;
  police_check_expires_at: Date | null;
}

function formatCivil(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export class PrismaInspectorVerifiedExpiryReader implements IInspectorVerifiedExpiryReader {
  constructor(private readonly prisma: PrismaClient) {}

  async findVerifiedExpiringBetween(
    fromCivil: string,
    toCivil: string,
  ): Promise<VerifiedDocumentExpiry[]> {
    const from = civilDateToDbDate(fromCivil);
    const to = civilDateToDbDate(toCivil);

    const rows = (await this.prisma.inspector.findMany({
      where: {
        deleted_at: null,
        OR: [
          { insurance_expires_at: { gte: from, lte: to } },
          { police_check_expires_at: { gte: from, lte: to } },
        ],
      },
      select: {
        id: true,
        name: true,
        full_name: true,
        insurance_expires_at: true,
        police_check_expires_at: true,
      },
    })) as unknown as ExpiryRow[];

    const result: VerifiedDocumentExpiry[] = [];
    for (const row of rows) {
      const inspectorName = row.full_name ?? row.name;
      if (
        row.insurance_expires_at &&
        row.insurance_expires_at >= from &&
        row.insurance_expires_at <= to
      ) {
        result.push({
          inspectorId: row.id,
          inspectorName,
          documentType: 'INSURANCE',
          expiresAt: formatCivil(row.insurance_expires_at),
        });
      }
      if (
        row.police_check_expires_at &&
        row.police_check_expires_at >= from &&
        row.police_check_expires_at <= to
      ) {
        result.push({
          inspectorId: row.id,
          inspectorName,
          documentType: 'POLICE_CHECK',
          expiresAt: formatCivil(row.police_check_expires_at),
        });
      }
    }
    return result;
  }
}
