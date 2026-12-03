import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ApiError, FILE_STORAGE_UNAVAILABLE_MESSAGE } from '@properfy/shared';
import { SubmitDocumentSheet } from '../SubmitDocumentSheet';

const mockSubmit = vi.fn();
const mockShowSuccess = vi.fn();
let online = true;
let isSubmitting = false;

vi.mock('../../hooks/useSubmitInspectorDocument', () => ({
  useSubmitInspectorDocument: () => ({ submit: mockSubmit, isSubmitting }),
}));
vi.mock('@/hooks/useIsOnline', () => ({ useIsOnline: () => online }));
vi.mock('@/hooks/useSnackbar', () => ({
  useSnackbar: () => ({
    showSuccess: mockShowSuccess,
    showError: vi.fn(),
    showInfo: vi.fn(),
    dismiss: vi.fn(),
    messages: [],
  }),
}));

function renderSheet(props: Partial<React.ComponentProps<typeof SubmitDocumentSheet>> = {}) {
  return render(
    <SubmitDocumentSheet open onOpenChange={vi.fn()} documentType="INSURANCE" {...props} />,
  );
}

function pickFile() {
  const input = screen.getByLabelText('Insurance file') as HTMLInputElement;
  const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'insurance.pdf', {
    type: 'application/pdf',
  });
  fireEvent.change(input, { target: { files: [file] } });
  return file;
}

function setExpiry(value = '25/12/2027') {
  fireEvent.change(screen.getByLabelText('Insurance expiry date'), { target: { value } });
}

describe('SubmitDocumentSheet', () => {
  beforeEach(() => {
    mockSubmit.mockReset().mockResolvedValue(undefined);
    mockShowSuccess.mockReset();
    online = true;
    isSubmitting = false;
  });

  it('keeps submit disabled until both an expiry and a file are provided', () => {
    renderSheet();
    const submit = screen.getByTestId('submit-document-submit');
    expect(submit).toBeDisabled();

    setExpiry();
    expect(submit).toBeDisabled();

    pickFile();
    expect(submit).toBeEnabled();
  });

  it('submits the declared expiry and file for the document type (D5)', async () => {
    renderSheet();
    setExpiry();
    const file = pickFile();

    fireEvent.click(screen.getByTestId('submit-document-submit'));

    await waitFor(() =>
      expect(mockSubmit).toHaveBeenCalledWith({
        documentType: 'INSURANCE',
        file,
        declaredExpiresAt: '2027-12-25',
      }),
    );
  });

  it('rejects an unsupported file type with a clear message', () => {
    renderSheet();
    const input = screen.getByLabelText('Insurance file');
    const zip = new File([new Uint8Array([1])], 'x.zip', { type: 'application/zip' });
    fireEvent.change(input, { target: { files: [zip] } });

    expect(screen.getByTestId('submit-document-file-error')).toHaveTextContent(/PDF/);
    expect(screen.getByTestId('submit-document-submit')).toBeDisabled();
  });

  it('shows the replace note and "Replace" title when a submission is already in review (D7)', () => {
    renderSheet({ currentStatus: 'IN_REVIEW' });
    expect(screen.getByTestId('submit-document-replace-note')).toHaveTextContent(/replaces it/i);
    expect(screen.getByRole('heading', { name: /Replace Insurance/ })).toBeInTheDocument();
  });

  it('blocks submit and shows an offline notice when offline', () => {
    online = false;
    renderSheet();
    setExpiry();
    pickFile();
    expect(screen.getByTestId('submit-document-offline')).toBeInTheDocument();
    expect(screen.getByTestId('submit-document-submit')).toBeDisabled();
  });

  it('surfaces the shared storage-unavailable message on a 503', async () => {
    mockSubmit.mockRejectedValue(new ApiError(503, 'nope', 'STORAGE_NOT_CONFIGURED'));
    renderSheet();
    setExpiry();
    pickFile();

    fireEvent.click(screen.getByTestId('submit-document-submit'));

    expect(await screen.findByTestId('submit-document-error')).toHaveTextContent(
      FILE_STORAGE_UNAVAILABLE_MESSAGE,
    );
  });
});
