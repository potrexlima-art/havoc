import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { sanitizeFilename, triggerBlobDownload } from './downloadHelper';
import { readPhotoDataUrlFromDisk } from '../nativeCameraService';
import { dataUrlToUint8Array } from './types';
import {
  isElectronDesktop,
  saveFileNativeDesktop,
} from '../../utils/nativePlatform';

function buildExtensionFilters(filename: string) {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    dxf: 'Desenho AutoCAD (.dxf)',
    pdf: 'Documento PDF (.pdf)',
    zip: 'Pacote ZIP (.zip)',
    havoc: 'Projeto Havoc (.havoc)',
    kml: 'Google Earth KML (.kml)',
    kmz: 'Google Earth KMZ (.kmz)',
    docx: 'Documento Word (.docx)',
    xlsx: 'Planilha Excel (.xlsx)',
    csv: 'Planilha CSV (.csv)',
    png: 'Imagem PNG (.png)',
    jpg: 'Imagem JPEG (.jpg)',
    jpeg: 'Imagem JPEG (.jpeg)',
  };
  if (ext && map[ext]) {
    return [{ name: map[ext], extensions: [ext] }];
  }
  return undefined;
}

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
  mode: 'NATIVE_SHARE' | 'ELECTRON_DIALOG' | 'WEB_DOWNLOAD';
  filename: string;
  uri?: string;
  savedPath?: string;
}

export async function exportFileNativeOrWeb(opts: {
  filename: string;
  blob: Blob;
  mimeType?: string;
  dialogTitle?: string;
}): Promise<NativeExportResult> {
  const { filename, blob, dialogTitle } = opts;

  if (isElectronDesktop()) {
    const base64Data = await blobToBase64(blob);
    const res = await saveFileNativeDesktop({
      filename,
      content: base64Data,
      isBase64: true,
      dialogTitle: dialogTitle ?? `Salvar ${filename}`,
      filters: buildExtensionFilters(filename),
      revealInFolder: true,
    });
    if (res.canceled) {
      throw new Error('Salvamento cancelado pelo usuário.');
    }
    return {
      mode: 'ELECTRON_DIALOG',
      filename,
      savedPath: res.filePath ?? filename,
    };
  }

  if (Capacitor.isNativePlatform()) {
    const safeFileName = filename.replace(/[\\/]+/g, '_');
    const base64Data = await blobToBase64(blob);

    const writeRes = await Filesystem.writeFile({
      path: safeFileName,
      data: base64Data,
      directory: Directory.Cache,
    });
    const uriResult = await Filesystem.getUri({
      path: safeFileName,
      directory: Directory.Cache,
    }).catch(() => ({ uri: writeRes.uri }));

    try {
      await Share.share({
        title: safeFileName,
        url: uriResult.uri,
        dialogTitle: dialogTitle ?? 'Exportar / Salvar arquivo',
      });
    } catch {
      // Usuário cancelou a folha de compartilhamento; arquivo permanece salvo no Cache
    }

    return {
      mode: 'NATIVE_SHARE',
      filename: safeFileName,
      uri: uriResult.uri,
      savedPath: `Cache/${safeFileName}`,
    };
  }

  triggerBlobDownload(blob, filename);
  return {
    mode: 'WEB_DOWNLOAD',
    filename,
    savedPath: filename,
  };
}

export async function exportTextFileNativeOrWeb(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8',
  dialogTitle?: string,
): Promise<NativeExportResult> {
  if (isElectronDesktop()) {
    const res = await saveFileNativeDesktop({
      filename,
      content,
      isBase64: false,
      dialogTitle: dialogTitle ?? `Salvar ${filename}`,
      filters: buildExtensionFilters(filename),
      revealInFolder: true,
    });
    if (res.canceled) {
      throw new Error('Salvamento cancelado pelo usuário.');
    }
    return {
      mode: 'ELECTRON_DIALOG',
      filename,
      savedPath: res.filePath ?? filename,
    };
  }

  if (Capacitor.isNativePlatform()) {
    const safeFileName = filename.replace(/[\\/]+/g, '_');
    const cacheRes = await Filesystem.writeFile({
      path: safeFileName,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    const uriResult = await Filesystem.getUri({
      path: safeFileName,
      directory: Directory.Cache,
    }).catch(() => ({ uri: cacheRes.uri }));

    try {
      await Share.share({
        title: safeFileName,
        url: uriResult.uri,
        dialogTitle: dialogTitle ?? 'Exportar / Salvar arquivo',
      });
    } catch {
      // Usuário cancelou a folha de compartilhamento; arquivo permanece salvo no Cache
    }

    return {
      mode: 'NATIVE_SHARE',
      filename: safeFileName,
      uri: uriResult.uri,
      savedPath: `Cache/${safeFileName}`,
    };
  }

  const blob = new Blob([content], { type: mimeType });
  triggerBlobDownload(blob, filename);
  return {
    mode: 'WEB_DOWNLOAD',
    filename,
    savedPath: filename,
  };
}

/**
 * Exporta uma foto `.jpg` individual diretamente do armazenamento físico sem recomprimir,
 * gravando em `Directory.Cache`, obtendo `Filesystem.getUri` e abrindo `Share.share` no Android.
 */
export async function exportRawPhotoNativeOrWeb(opts: {
  filename: string;
  dataUrl?: string;
  relativePath?: string;
  localFileUri?: string;
  photoId?: string;
  projectId?: string;
  dialogTitle?: string;
}): Promise<NativeExportResult> {
  const safeFileName = (opts.filename || 'foto.jpg').replace(/[\\/]+/g, '_');

  if (Capacitor.isNativePlatform()) {
    let copied = false;
    if (opts.relativePath) {
      try {
        await Filesystem.copy({
          from: opts.relativePath,
          directory: Directory.Data,
          to: safeFileName,
          toDirectory: Directory.Cache,
        });
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied && opts.localFileUri) {
      try {
        await Filesystem.copy({
          from: opts.localFileUri,
          to: safeFileName,
          toDirectory: Directory.Cache,
        });
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      const diskDataUrl =
        (opts.dataUrl && opts.dataUrl.startsWith('data:image/')
          ? opts.dataUrl
          : null) ??
        (await readPhotoDataUrlFromDisk({
          id: opts.photoId || safeFileName,
          dataUrl: opts.dataUrl,
          relativePath: opts.relativePath,
          localFileUri: opts.localFileUri,
          fileName: safeFileName,
          projectId: opts.projectId,
        }));
      if (!diskDataUrl) {
        throw new Error('Arquivo físico da foto não encontrado no armazenamento.');
      }
      const base64 = diskDataUrl.includes(',')
        ? diskDataUrl.split(',')[1] ?? ''
        : diskDataUrl;
      await Filesystem.writeFile({
        path: safeFileName,
        data: base64,
        directory: Directory.Cache,
      });
    }

    const uriResult = await Filesystem.getUri({
      path: safeFileName,
      directory: Directory.Cache,
    });

    try {
      await Share.share({
        title: safeFileName,
        url: uriResult.uri,
        dialogTitle: opts.dialogTitle ?? 'Exportar / Salvar arquivo',
      });
    } catch {
      // Usuário cancelou a folha de compartilhamento
    }

    return {
      mode: 'NATIVE_SHARE',
      filename: safeFileName,
      uri: uriResult.uri,
      savedPath: `Cache/${safeFileName}`,
    };
  }

  const rawDataUrl =
    (opts.dataUrl && opts.dataUrl.startsWith('data:image/') ? opts.dataUrl : null) ??
    (await readPhotoDataUrlFromDisk({
      id: opts.photoId || safeFileName,
      dataUrl: opts.dataUrl,
      relativePath: opts.relativePath,
      localFileUri: opts.localFileUri,
      fileName: safeFileName,
      projectId: opts.projectId,
    }));
  if (!rawDataUrl || !rawDataUrl.startsWith('data:image/')) {
    throw new Error('Foto indisponível para exportação.');
  }
  const bytes = dataUrlToUint8Array(rawDataUrl);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'image/jpeg' });
  return exportFileNativeOrWeb({
    filename: safeFileName,
    blob,
    mimeType: 'image/jpeg',
    dialogTitle: opts.dialogTitle ?? `Exportar Foto (${safeFileName})`,
  });
}
