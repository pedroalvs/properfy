import { describe, it, expect } from 'vitest';
import { isImageFileName, isPdfFileName } from './preview';

describe('inspector-document preview type', () => {
  it('detects image file names case-insensitively', () => {
    expect(isImageFileName('scan.jpg')).toBe(true);
    expect(isImageFileName('scan.JPEG')).toBe(true);
    expect(isImageFileName('photo.PNG')).toBe(true);
    expect(isImageFileName('cert.pdf')).toBe(false);
  });

  it('detects pdf file names', () => {
    expect(isPdfFileName('cert.pdf')).toBe(true);
    expect(isPdfFileName('cert.PDF')).toBe(true);
    expect(isPdfFileName('scan.jpg')).toBe(false);
  });

  it('treats a missing or extensionless name as neither', () => {
    expect(isImageFileName(null)).toBe(false);
    expect(isPdfFileName(undefined)).toBe(false);
    expect(isImageFileName('document')).toBe(false);
    expect(isPdfFileName('trailingdot.')).toBe(false);
  });
});
