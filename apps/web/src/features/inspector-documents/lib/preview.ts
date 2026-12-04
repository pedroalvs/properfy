/**
 * The review item carries only a `fileName` (no MIME), so the detail preview
 * decides image-vs-PDF from the extension — mirroring F10-2's inline image /
 * open-in-new-tab PDF split without needing a MIME field.
 */

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png'];

function extensionOf(fileName: string | null | undefined): string | null {
  if (!fileName) return null;
  const dot = fileName.lastIndexOf('.');
  if (dot < 0 || dot === fileName.length - 1) return null;
  return fileName.slice(dot + 1).toLowerCase();
}

export function isImageFileName(fileName: string | null | undefined): boolean {
  const ext = extensionOf(fileName);
  return ext !== null && IMAGE_EXTENSIONS.includes(ext);
}

export function isPdfFileName(fileName: string | null | undefined): boolean {
  return extensionOf(fileName) === 'pdf';
}
