import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { InspectorDocumentSubmissionSummary } from '@properfy/shared';
import { SnackbarProvider } from '@/hooks/useSnackbar';
import { InspectorDocumentsSection } from '../InspectorDocumentsSection';

let online = true;
let queryResult: { data?: { submissions: InspectorDocumentSubmissionSummary[] }; isError: boolean };

vi.mock('@/hooks/useIsOnline', () => ({ useIsOnline: () => online }));
vi.mock('../../hooks/useMyInspectorDocuments', () => ({
  MY_INSPECTOR_DOCUMENTS_KEY: ['inspector-documents', 'me'],
  useMyInspectorDocuments: () => queryResult,
}));

function sub(over: Partial<InspectorDocumentSubmissionSummary>): InspectorDocumentSubmissionSummary {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    inspectorId: '22222222-2222-4222-8222-222222222222',
    documentType: 'INSURANCE',
    status: 'IN_REVIEW',
    fileName: 'insurance.pdf',
    declaredExpiresAt: '2027-03-01',
    rejectedReason: null,
    submittedAt: '2026-12-01T10:00:00.000Z',
    reviewedAt: null,
    ...over,
  };
}

function renderSection() {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <SnackbarProvider>
        <InspectorDocumentsSection />
      </SnackbarProvider>
    </QueryClientProvider>,
  );
}

describe('InspectorDocumentsSection', () => {
  beforeEach(() => {
    online = true;
    queryResult = { data: { submissions: [] }, isError: false };
  });

  it('renders a card per document type with human labels, never raw enums', () => {
    renderSection();
    expect(screen.getByText('Insurance')).toBeInTheDocument();
    expect(screen.getByText('Police check')).toBeInTheDocument();
    expect(screen.queryByText('POLICE_CHECK')).not.toBeInTheDocument();
  });

  it('shows "In review" and the declared expiry for a pending submission', () => {
    queryResult = { data: { submissions: [sub({ status: 'IN_REVIEW' })] }, isError: false };
    renderSection();
    const card = screen.getByTestId('document-card-INSURANCE');
    expect(within(card).getByText('In review')).toBeInTheDocument();
    expect(within(card).getByText(/01\/03\/2027/)).toBeInTheDocument();
  });

  it('shows the rejection reason for a rejected submission', () => {
    queryResult = {
      data: { submissions: [sub({ status: 'REJECTED', rejectedReason: 'Certificate expired' })] },
      isError: false,
    };
    renderSection();
    expect(screen.getByTestId('document-rejected-INSURANCE')).toHaveTextContent('Certificate expired');
    // Rejected → the inspector can re-submit.
    expect(screen.getByTestId('document-submit-INSURANCE')).toHaveTextContent('Re-submit');
  });

  it('offers "Submit" when there is no submission yet', () => {
    renderSection();
    expect(screen.getByTestId('document-submit-POLICE_CHECK')).toHaveTextContent('Submit');
  });

  it('hides the submit action when offline (read-only card is the fallback)', () => {
    online = false;
    renderSection();
    expect(screen.queryByTestId('document-submit-INSURANCE')).not.toBeInTheDocument();
  });

  it('renders nothing when the list read fails (defers to the read-only card)', () => {
    queryResult = { data: undefined, isError: true };
    const { container } = renderSection();
    expect(container).toBeEmptyDOMElement();
  });
});
