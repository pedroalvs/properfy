import { useIsOnline } from '@/hooks/useIsOnline';
import { useMyInspectorDocuments } from '../hooks/useMyInspectorDocuments';
import { latestSubmissionByType } from '../lib/latest-submission';
import { INSPECTOR_DOCUMENT_TYPES } from '../lib/labels';
import { DocumentTypeCard } from './DocumentTypeCard';

/**
 * Inspector self-service document section on `/profile/documents` (D-#27).
 *
 * Shows a card per document type with its latest submission status and a submit /
 * re-submit action. Online-only (mirrors F10): when offline the submit action is
 * hidden and the read-only details card below is the fallback. When the list read
 * fails (e.g. a cold offline boot), the section renders nothing so the read-only
 * card remains the whole story.
 */
export function InspectorDocumentsSection() {
  const isOnline = useIsOnline();
  const { data, isError } = useMyInspectorDocuments();

  // No data yet / read failed → defer entirely to the read-only details card.
  if (isError || !data) return null;

  const latest = latestSubmissionByType(data.submissions);

  return (
    <section className="flex flex-col gap-3" data-testid="inspector-documents-section">
      <div>
        <h2 className="text-base font-extrabold tracking-tight text-foreground">Submit documents</h2>
        <p className="text-sm text-muted-foreground">
          Upload your insurance and police check for operations to review.
        </p>
      </div>

      {INSPECTOR_DOCUMENT_TYPES.map((documentType) => (
        <DocumentTypeCard
          key={documentType}
          documentType={documentType}
          submission={latest[documentType]}
          canSubmit={isOnline}
        />
      ))}
    </section>
  );
}
