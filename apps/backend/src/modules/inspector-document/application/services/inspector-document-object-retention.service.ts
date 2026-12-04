import type { Logger } from '../../../../shared/infrastructure/logger';
import { INSPECTOR_DOCUMENT_STORAGE_BUCKET } from '@properfy/shared';
import type { IStorageService } from '../../../inspector-execution/domain/storage.service';
import type { IInspectorDocumentSubmissionRepository } from '../../domain/inspector-document-submission.repository';

const ORPHAN_TTL_HOURS = 24;
const BATCH_LIMIT = 200;

export interface InspectorDocumentRetentionResult {
  orphansPurged: number;
}

/**
 * Reused by the F10 `property-file.retention` worker (no second cron). Purges
 * abandoned presigns — rows whose upload was never confirmed (`confirmed_at IS
 * NULL`) older than 24 h — and their storage objects.
 *
 * APPROVED/REJECTED and any confirmed submission are out of reach by
 * construction: the query matches only `confirmed_at IS NULL`, which a verified
 * (D8-retained) document never is. There is no code path here that can delete a
 * verified file.
 */
export class InspectorDocumentObjectRetentionService {
  constructor(
    private readonly repo: IInspectorDocumentSubmissionRepository,
    private readonly storage: IStorageService,
    private readonly logger?: Logger,
  ) {}

  async purgeObsolete(now: Date): Promise<InspectorDocumentRetentionResult> {
    const cutoff = new Date(now.getTime() - ORPHAN_TTL_HOURS * 60 * 60 * 1000);
    const orphans = await this.repo.findUnconfirmedOlderThan(cutoff, BATCH_LIMIT);

    let orphansPurged = 0;
    for (const orphan of orphans) {
      try {
        await this.storage.deleteObject(INSPECTOR_DOCUMENT_STORAGE_BUCKET, orphan.fileKey);
      } catch (err) {
        // Keep the row so the next run retries the object deletion.
        this.logger?.warn(
          { submissionId: orphan.id, err },
          'failed to delete orphaned inspector document object',
        );
        continue;
      }
      await this.repo.deleteById(orphan.id);
      orphansPurged += 1;
    }

    return { orphansPurged };
  }
}
