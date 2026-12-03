import type { PrismaClient } from '@prisma/client';
import type { InspectorDocumentKind } from '@properfy/shared';
import { civilDateToDbDate } from '../application/mappers';
import type { IInspectorDocumentExpiryReminderRepository } from '../domain/inspector-document-submission.repository';

export class PrismaInspectorDocumentExpiryReminderRepository
  implements IInspectorDocumentExpiryReminderRepository
{
  constructor(private readonly prisma: PrismaClient) {}

  async wasReminded(
    inspectorId: string,
    documentType: InspectorDocumentKind,
    expiresAt: string,
  ): Promise<boolean> {
    const count = await this.prisma.inspectorDocumentExpiryReminder.count({
      where: {
        inspector_id: inspectorId,
        document_type: documentType,
        expires_at: civilDateToDbDate(expiresAt),
      },
    });
    return count > 0;
  }

  async recordReminder(
    inspectorId: string,
    documentType: InspectorDocumentKind,
    expiresAt: string,
  ): Promise<boolean> {
    try {
      await this.prisma.inspectorDocumentExpiryReminder.create({
        data: {
          inspector_id: inspectorId,
          document_type: documentType,
          expires_at: civilDateToDbDate(expiresAt),
        },
      });
      return true;
    } catch (err) {
      // Unique (inspector, type, expiry) race — another run already sent it.
      if ((err as { code?: string }).code === 'P2002') return false;
      throw err;
    }
  }
}
