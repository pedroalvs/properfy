import { describe, it, expect } from 'vitest';
import { INSPECTOR_DOCUMENT_MAX_FILE_SIZE_MB } from '@properfy/shared';
import {
  DOCUMENT_FILE_ACCEPT,
  checkDocumentFile,
  documentFileRejectionMessage,
} from '../document-file-validation';

const MB = 1024 * 1024;

describe('document-file-validation', () => {
  it('accepts PDF and images in the accept attribute', () => {
    expect(DOCUMENT_FILE_ACCEPT).toContain('application/pdf');
    expect(DOCUMENT_FILE_ACCEPT).toContain('image/jpeg');
    expect(DOCUMENT_FILE_ACCEPT).toContain('image/png');
  });

  it('passes a valid PDF under the size cap', () => {
    expect(checkDocumentFile({ type: 'application/pdf', size: 1 * MB })).toBeNull();
  });

  it('rejects an unsupported type', () => {
    expect(checkDocumentFile({ type: 'application/zip', size: 1 * MB })).toBe('type');
  });

  it('allows an empty MIME through (picker could not classify it)', () => {
    expect(checkDocumentFile({ type: '', size: 1 * MB })).toBeNull();
  });

  it('rejects a file over the size cap', () => {
    expect(checkDocumentFile({ type: 'application/pdf', size: (INSPECTOR_DOCUMENT_MAX_FILE_SIZE_MB + 1) * MB })).toBe(
      'size',
    );
  });

  it('messages read clearly', () => {
    expect(documentFileRejectionMessage('type')).toMatch(/PDF/);
    expect(documentFileRejectionMessage('size')).toContain(String(INSPECTOR_DOCUMENT_MAX_FILE_SIZE_MB));
  });
});
