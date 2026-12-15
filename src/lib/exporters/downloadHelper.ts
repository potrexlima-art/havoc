import { Capacitor } from '@capacitor/core';
import { exportarArquivoUniversal } from '../../utils/nativeExport';

export function triggerBlobDownload(blob: Blob, filename: string): void {
  if (Capacitor.isNativePlatform()) {
    void exportarArquivoUniversal(
      filename,
      blob,
      blob.type || 'application/octet-stream',
    );
    return;
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.dataset.havocNativeBypass = '1';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    if (anchor.parentNode) {
      anchor.parentNode.removeChild(anchor);
    }
    URL.revokeObjectURL(url);
  }, 1500);
}

export function triggerTextDownload(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8',
): void {
  if (Capacitor.isNativePlatform()) {
    void exportarArquivoUniversal(filename, content, mimeType);
    return;
  }

  const blob = new Blob([content], { type: mimeType });
  triggerBlobDownload(blob, filename);
}

export function sanitizeFilename(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}
