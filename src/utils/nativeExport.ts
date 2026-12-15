import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export interface NativeFileExportResult {
  mode: 'NATIVE_SHARE' | 'WEB_DOWNLOAD';
  fileName: string;
  uri?: string;
  savedPath: string;
}

/**
 * Tamanho de cada fatia em bytes brutos: múltiplo exato de 3 bytes (786.432 bytes),
 * evitando padding `=` intermediário ao concatenar blocos Base64 via `appendFile`.
 */
const RAW_CHUNK_BYTES = 262144 * 3;
const BASE64_CHUNK_CHARS = 262144 * 4;

/**
 * Remove qualquer prefixo DataURL (`data:...;base64,`) e espaços em branco de uma string Base64.
 */
export function stripBase64Prefix(raw: string): string {
  const trimmed = raw.trim();
  const commaIdx = trimmed.indexOf(',');
  const cleaned =
    commaIdx >= 0 && trimmed.slice(0, commaIdx).includes(';base64')
      ? trimmed.slice(commaIdx + 1)
      : trimmed;
  return cleaned.replace(/\s+/g, '');
}

/**
 * Converte um Blob binário para string Base64 limpa (sem prefixo `data:...;base64,`).
 */
export function blobToCleanBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Falha ao converter arquivo para Base64.'));
        return;
      }
      resolve(stripBase64Prefix(reader.result));
    };
    reader.onerror = () => reject(new Error('Erro ao ler conteúdo do arquivo.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Converte um Uint8Array binário para string Base64 limpa em chunks seguros (sem stack overflow).
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(''));
}

/**
 * Converte texto UTF-8 (CSV, KML, DXF, TXT, JSON) para Base64 limpo em chunks
 * para evitar overflow de pilha em arquivos grandes.
 */
export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return uint8ArrayToBase64(bytes);
}

function base64ToUint8Array(cleanBase64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(cleanBase64);
  const len = binary.length;
  const buffer = new ArrayBuffer(len);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function writeUint8ArrayInChunksToCache(
  safeFileName: string,
  bytes: Uint8Array,
): Promise<string> {
  if (bytes.byteLength === 0) {
    const res = await Filesystem.writeFile({
      path: safeFileName,
      data: '',
      directory: Directory.Cache,
    });
    return res.uri;
  }

  let firstUri = '';
  for (let offset = 0; offset < bytes.byteLength; offset += RAW_CHUNK_BYTES) {
    const end = Math.min(offset + RAW_CHUNK_BYTES, bytes.byteLength);
    const chunkBase64 = uint8ArrayToBase64(bytes.subarray(offset, end));
    if (offset === 0) {
      const res = await Filesystem.writeFile({
        path: safeFileName,
        data: chunkBase64,
        directory: Directory.Cache,
      });
      firstUri = res.uri;
    } else {
      await Filesystem.appendFile({
        path: safeFileName,
        data: chunkBase64,
        directory: Directory.Cache,
      });
    }
  }
  return firstUri;
}

async function writeBlobInChunksToCache(
  safeFileName: string,
  blob: Blob,
): Promise<string> {
  if (blob.size === 0) {
    const res = await Filesystem.writeFile({
      path: safeFileName,
      data: '',
      directory: Directory.Cache,
    });
    return res.uri;
  }

  let firstUri = '';
  for (let offset = 0; offset < blob.size; offset += RAW_CHUNK_BYTES) {
    const end = Math.min(offset + RAW_CHUNK_BYTES, blob.size);
    const slice = blob.slice(offset, end);
    const buf = await slice.arrayBuffer();
    const chunkBase64 = uint8ArrayToBase64(new Uint8Array(buf));
    if (offset === 0) {
      const res = await Filesystem.writeFile({
        path: safeFileName,
        data: chunkBase64,
        directory: Directory.Cache,
      });
      firstUri = res.uri;
    } else {
      await Filesystem.appendFile({
        path: safeFileName,
        data: chunkBase64,
        directory: Directory.Cache,
      });
    }
  }
  return firstUri;
}

async function writeBase64StringInChunksToCache(
  safeFileName: string,
  cleanBase64: string,
): Promise<string> {
  if (!cleanBase64) {
    const res = await Filesystem.writeFile({
      path: safeFileName,
      data: '',
      directory: Directory.Cache,
    });
    return res.uri;
  }

  let firstUri = '';
  for (
    let offset = 0;
    offset < cleanBase64.length;
    offset += BASE64_CHUNK_CHARS
  ) {
    const chunkBase64 = cleanBase64.slice(
      offset,
      Math.min(offset + BASE64_CHUNK_CHARS, cleanBase64.length),
    );
    if (offset === 0) {
      const res = await Filesystem.writeFile({
        path: safeFileName,
        data: chunkBase64,
        directory: Directory.Cache,
      });
      firstUri = res.uri;
    } else {
      await Filesystem.appendFile({
        path: safeFileName,
        data: chunkBase64,
        directory: Directory.Cache,
      });
    }
  }
  return firstUri;
}

async function shareWrittenCacheFile(
  safeFileName: string,
  fallbackUri: string,
  dialogTitle: string,
): Promise<NativeFileExportResult> {
  const { uri } = await Filesystem.getUri({
    path: safeFileName,
    directory: Directory.Cache,
  }).catch(() => ({ uri: fallbackUri }));

  try {
    await Share.share({
      title: safeFileName,
      url: uri,
      dialogTitle,
    });
  } catch {
    // Usuário cancelou ou fechou a folha de compartilhamento; o arquivo permanece no Cache
  }

  return {
    mode: 'NATIVE_SHARE',
    fileName: safeFileName,
    uri,
    savedPath: `Cache/${safeFileName}`,
  };
}

function triggerWebBlobDownload(
  safeFileName: string,
  blob: Blob,
): NativeFileExportResult {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeFileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    if (anchor.parentNode) {
      anchor.parentNode.removeChild(anchor);
    }
    URL.revokeObjectURL(url);
  }, 1500);

  return {
    mode: 'WEB_DOWNLOAD',
    fileName: safeFileName,
    savedPath: safeFileName,
  };
}

/**
 * Helper universal centralizado de exportação do Havoc:
 * aceita `Blob`, `Uint8Array`, `ArrayBuffer`, texto puro ou DataURL Base64.
 * - Android nativo: grava em chunks (`writeFile` + `appendFile`) em `Directory.Cache`,
 *   obtém URI nativa via `Filesystem.getUri` e abre `Share.share`.
 * - Web/PWA: fallback com `<a download>`.
 */
export async function exportarArquivoUniversal(
  nomeArquivo: string,
  dados: Blob | Uint8Array | ArrayBuffer | string,
  mimeType = 'application/octet-stream',
  dialogTitle = 'Exportar / Salvar Arquivo',
): Promise<NativeFileExportResult> {
  const safeFileName = (nomeArquivo || 'arquivo').replace(/[\\/]+/g, '_');

  if (Capacitor.isNativePlatform()) {
    let fallbackUri = '';
    if (dados instanceof Blob) {
      fallbackUri = await writeBlobInChunksToCache(safeFileName, dados);
    } else if (dados instanceof Uint8Array) {
      fallbackUri = await writeUint8ArrayInChunksToCache(safeFileName, dados);
    } else if (dados instanceof ArrayBuffer) {
      fallbackUri = await writeUint8ArrayInChunksToCache(
        safeFileName,
        new Uint8Array(dados),
      );
    } else if (typeof dados === 'string') {
      const trimmed = dados.trim();
      const commaIdx = trimmed.indexOf(',');
      if (
        trimmed.startsWith('data:') &&
        commaIdx >= 0 &&
        trimmed.slice(0, commaIdx).includes(';base64')
      ) {
        const cleanBase64 = stripBase64Prefix(trimmed);
        fallbackUri = await writeBase64StringInChunksToCache(
          safeFileName,
          cleanBase64,
        );
      } else {
        const utf8Bytes = new TextEncoder().encode(dados);
        fallbackUri = await writeUint8ArrayInChunksToCache(
          safeFileName,
          utf8Bytes,
        );
      }
    } else {
      throw new Error('Formato de conteúdo não suportado para exportação.');
    }

    return shareWrittenCacheFile(safeFileName, fallbackUri, dialogTitle);
  }

  let webBlob: Blob;
  if (dados instanceof Blob) {
    webBlob = dados;
  } else if (dados instanceof Uint8Array) {
    const copy = new Uint8Array(dados.byteLength);
    copy.set(dados);
    webBlob = new Blob([copy], {
      type: mimeType || 'application/octet-stream',
    });
  } else if (dados instanceof ArrayBuffer) {
    webBlob = new Blob([dados], {
      type: mimeType || 'application/octet-stream',
    });
  } else if (typeof dados === 'string') {
    const trimmed = dados.trim();
    const commaIdx = trimmed.indexOf(',');
    if (
      trimmed.startsWith('data:') &&
      commaIdx >= 0 &&
      trimmed.slice(0, commaIdx).includes(';base64')
    ) {
      const cleanBase64 = stripBase64Prefix(trimmed);
      const headerMime = trimmed.slice(5, commaIdx).split(';')[0];
      webBlob = new Blob([base64ToUint8Array(cleanBase64)], {
        type: mimeType || headerMime || 'application/octet-stream',
      });
    } else {
      webBlob = new Blob([dados], {
        type: mimeType || 'text/plain;charset=utf-8',
      });
    }
  } else {
    throw new Error('Formato de conteúdo não suportado para exportação.');
  }

  return triggerWebBlobDownload(safeFileName, webBlob);
}

/**
 * Compatibilidade direta para chamadas que já passam Base64 limpo ou DataURL.
 */
export async function exportNativeFile(
  fileName: string,
  base64Data: string,
  mimeType: string,
  dialogTitle = 'Exportar / Salvar Arquivo',
): Promise<NativeFileExportResult> {
  const safeFileName = (fileName || 'arquivo').replace(/[\\/]+/g, '_');
  const cleanBase64 = stripBase64Prefix(base64Data);

  if (Capacitor.isNativePlatform()) {
    const fallbackUri = await writeBase64StringInChunksToCache(
      safeFileName,
      cleanBase64,
    );
    return shareWrittenCacheFile(safeFileName, fallbackUri, dialogTitle);
  }

  const blob = new Blob([base64ToUint8Array(cleanBase64)], {
    type: mimeType || 'application/octet-stream',
  });
  return triggerWebBlobDownload(safeFileName, blob);
}
