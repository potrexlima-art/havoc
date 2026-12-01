import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { sanitizeFilename, triggerBlobDownload } from './downloadHelper';

export function buildServiceExportFilename(
  projectName: string,
  suffix: string,
  ext: string,
): string {
  const cleanProj = sanitizeFilename(projectName || 'servico') || 'servico';
  const cleanSuffix = suffix ? `_${sanitizeFilename(suffix)}` : '';
  return `Havoc_${cleanProj}${cleanSuffix}.${ext.replace(/^\./, '')}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Falha ao converter arquivo para Base64.'));
        return;
      }
      const comma = reader.result.indexOf(',');
      resolve(comma >= 0 ? reader.result.slice(comma + 1) : reader.result);
    };
    reader.onerror = () => reject(new Error('Erro ao ler conteúdo do arquivo.'));
    reader.readAsDataURL(blob);
  });
}

export interface NativeExportResult {
  mode: 'NATIVE_SHARE' | 'WEB_DOWNLOAD';
  filename: string;
  uri?: string;
}

export async function exportFileNativeOrWeb(opts: {
  filename: string;
  blob: Blob;
  mimeType?: string;
  dialogTitle?: string;
}): Promise<NativeExportResult> {
  const { filename, blob, dialogTitle } = opts;

  if (Capacitor.isNativePlatform()) {
    const base64Data = await blobToBase64(blob);
    const writeRes = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache,
    });

    await Share.share({
      title: filename,
      text: `Arquivo técnico exportado pelo Havoc: ${filename}`,
      url: writeRes.uri,
      dialogTitle: dialogTitle ?? `Compartilhar / Salvar ${filename}`,
    });

    return {
      mode: 'NATIVE_SHARE',
      filename,
      uri: writeRes.uri,
    };
  }

  triggerBlobDownload(blob, filename);
  return {
    mode: 'WEB_DOWNLOAD',
    filename,
  };
}

export async function exportTextFileNativeOrWeb(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8',
  dialogTitle?: string,
): Promise<NativeExportResult> {
  const blob = new Blob([content], { type: mimeType });
  return exportFileNativeOrWeb({ filename, blob, mimeType, dialogTitle });
}
