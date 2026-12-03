import { describe, it, expect } from 'vitest';
import {
  INSPECTOR_DOCUMENT_STORAGE_BUCKET,
  INSPECTOR_DOCUMENT_EXPIRY_REMINDER_DAYS,
  buildInspectorDocumentStorageKey,
  parseInspectorDocumentStorageKey,
} from './inspector-documents';

const INSPECTOR_ID = '11111111-1111-4111-8111-111111111111';
const SUBMISSION_ID = '22222222-2222-4222-8222-222222222222';

describe('inspector document storage keys', () => {
  it('reuses the shared inspection-assets bucket (not a new bucket)', () => {
    expect(INSPECTOR_DOCUMENT_STORAGE_BUCKET).toBe('inspection-assets');
  });

  it('reminds 30 days before expiry (D6)', () => {
    expect(INSPECTOR_DOCUMENT_EXPIRY_REMINDER_DAYS).toBe(30);
  });

  it('builds a key under the inspector-documents/ prefix with the type segment', () => {
    const key = buildInspectorDocumentStorageKey({
      inspectorId: INSPECTOR_ID,
      documentType: 'POLICE_CHECK',
      submissionId: SUBMISSION_ID,
      ext: 'pdf',
    });
    expect(key).toBe(`inspector-documents/${INSPECTOR_ID}/police_check/${SUBMISSION_ID}.pdf`);
  });

  it('round-trips build → parse for both document types', () => {
    for (const documentType of ['INSURANCE', 'POLICE_CHECK'] as const) {
      const key = buildInspectorDocumentStorageKey({
        inspectorId: INSPECTOR_ID,
        documentType,
        submissionId: SUBMISSION_ID,
        ext: 'jpg',
      });
      expect(parseInspectorDocumentStorageKey(key)).toEqual({
        inspectorId: INSPECTOR_ID,
        documentType,
        submissionId: SUBMISSION_ID,
        ext: 'jpg',
      });
    }
  });

  it('rejects keys from other grammars or with an unknown type segment', () => {
    expect(parseInspectorDocumentStorageKey(`files/${INSPECTOR_ID}/x/${SUBMISSION_ID}.pdf`)).toBeNull();
    expect(
      parseInspectorDocumentStorageKey(
        `inspector-documents/${INSPECTOR_ID}/passport/${SUBMISSION_ID}.pdf`,
      ),
    ).toBeNull();
    expect(parseInspectorDocumentStorageKey('not-a-key')).toBeNull();
  });
});
