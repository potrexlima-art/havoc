import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { sanitizeFilename, triggerBlobDownload } from './downloadHelper';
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
    png: 'Imagem PNG (.png)',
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
    const base64Data = await blobToBase64(blob);
    let savedPath = `Cache/${filename}`;
    let savedUri: string | undefined;
    try {
      const docRes = await Filesystem.writeFile({
        path: `Havoc/${filename}`,
        data: base64Data,
        directory: Directory.Documents,
        recursive: true,
      });
      savedPath = `Documents/Havoc/${filename}`;
      savedUri = docRes.uri;
    } catch {
      // Fallback to Cache if Documents write is restricted on older Android builds
    }

    const writeRes = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache,
    });
    const uriRes = await Filesystem.getUri({
      path: filename,
      directory: Directory.Cache,
    }).catch(() => ({ uri: writeRes.uri }));

    try {
      await Share.share({
        title: filename,
        files: [uriRes.uri],
        dialogTitle: dialogTitle ?? `Compartilhar / Salvar ${filename}`,
      });
    } catch {
      // User canceled Share dialog; file remains safely saved on device
    }

    return {
      mode: 'NATIVE_SHARE',
      filename,
      uri: savedUri ?? uriRes.uri,
      savedPath,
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
    let savedPath = `Cache/${filename}`;
    let savedUri: string | undefined;
    try {
      const docRes = await Filesystem.writeFile({
        path: `Havoc/${filename}`,
        data: content,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      savedPath = `Documents/Havoc/${filename}`;
      savedUri = docRes.uri;
    } catch {
      // Fallback to Cache if Documents is unavailable
    }

    const cacheRes = await Filesystem.writeFile({
      path: filename,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    const uriRes = await Filesystem.getUri({
      path: filename,
      directory: Directory.Cache,
    }).catch(() => ({ uri: cacheRes.uri }));

    try {
      await Share.share({
        title: filename,
        files: [uriRes.uri],
        dialogTitle: dialogTitle ?? `Salvar / Compartilhar ${filename}`,
      });
    } catch {
      // Share dismissal should not abort export after persisting to storage
    }

    return {
      mode: 'NATIVE_SHARE',
      filename,
      uri: savedUri ?? uriRes.uri,
      savedPath,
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
