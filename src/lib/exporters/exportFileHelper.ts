import { Capacitor } from '@capacitor/core';
import { sanitizeFilename } from './downloadHelper';
import { notifyExportedArtifact } from '../driveExportBridge';
import { readPhotoDataUrlFromDisk } from '../nativeCameraService';
import {
  blobToCleanBase64,
  exportarArquivoUniversal,
  stripBase64Prefix,
} from '../../utils/nativeExport';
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
    txt: 'Arquivo Texto (.txt)',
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
  const { filename, blob, mimeType, dialogTitle } = opts;

  const resolvedMime = mimeType || blob.type || 'application/octet-stream';
  if (isElectronDesktop()) {
    const base64Data = await blobToCleanBase64(blob);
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
    notifyExportedArtifact({ filename, blob, mimeType: resolvedMime });
    return {
      mode: 'ELECTRON_DIALOG',
      filename,
      savedPath: res.filePath ?? filename,
    };
  }

  const res = await exportarArquivoUniversal(
    filename,
    blob,
    resolvedMime,
    dialogTitle ?? 'Exportar / Salvar Arquivo',
  );
  notifyExportedArtifact({ filename: res.fileName, blob, mimeType: resolvedMime });
  return {
    mode: res.mode,
    filename: res.fileName,
    uri: res.uri,
    savedPath: res.savedPath,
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
    notifyExportedArtifact({
      filename,
      blob: new Blob([content], { type: mimeType }),
      mimeType,
    });
    return {
      mode: 'ELECTRON_DIALOG',
      filename,
      savedPath: res.filePath ?? filename,
    };
  }

  const res = await exportarArquivoUniversal(
    filename,
    content,
    mimeType,
    dialogTitle ?? 'Exportar / Salvar Arquivo',
  );
  notifyExportedArtifact({
    filename: res.fileName,
    blob: new Blob([content], { type: mimeType }),
    mimeType,
  });
  return {
    mode: res.mode,
    filename: res.fileName,
    uri: res.uri,
    savedPath: res.savedPath,
  };
}

/**
 * Exporta uma foto `.jpg` individual diretamente do arquivo salvo (sem recomprimir)
 * utilizando `exportarArquivoUniversal` (`Directory.Cache` + `Share.share` no Android).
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

  const rawDataUrl =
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

  if (!rawDataUrl) {
    throw new Error('Arquivo físico da foto não encontrado no armazenamento.');
  }

  const cleanBase64 = stripBase64Prefix(rawDataUrl);
  if (!cleanBase64) {
    throw new Error('Conteúdo JPEG inválido para exportação.');
  }

  if (isElectronDesktop()) {
    const res = await saveFileNativeDesktop({
      filename: safeFileName,
      content: cleanBase64,
      isBase64: true,
      dialogTitle: opts.dialogTitle ?? `Salvar Foto (${safeFileName})`,
      filters: buildExtensionFilters(safeFileName),
      revealInFolder: true,
    });
    if (res.canceled) {
      throw new Error('Salvamento cancelado pelo usuário.');
    }
    return {
      mode: 'ELECTRON_DIALOG',
      filename: safeFileName,
      savedPath: res.filePath ?? safeFileName,
    };
  }

  const dataUrlPayload = `data:image/jpeg;base64,${cleanBase64}`;
  const res = await exportarArquivoUniversal(
    safeFileName,
    dataUrlPayload,
    'image/jpeg',
    opts.dialogTitle ?? 'Exportar / Salvar Arquivo',
  );
  return {
    mode: res.mode,
    filename: res.fileName,
    uri: res.uri,
    savedPath: res.savedPath,
  };
}

export { Capacitor };
