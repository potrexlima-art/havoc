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
 * Converte texto UTF-8 (CSV, KML, DXF, TXT, JSON) para Base64 limpo em chunks
 * para evitar overflow de pilha em arquivos grandes.
 */
export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(''));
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

/**
 * Padroniza a exportação de qualquer arquivo/foto no Android 15 e na Web:
 * - No Android nativo: grava em `Directory.Cache`, obtém a URI real via `Filesystem.getUri`
 *   e abre imediatamente a folha nativa via `Share.share`.
 * - Na Web (fallback): cria um `<a download>` temporário com ObjectURL e revoga em seguida.
 */
export async function exportNativeFile(
  fileName: string,
  base64Data: string,
  mimeType: string,
  dialogTitle = 'Salvar ou Compartilhar Arquivo',
): Promise<NativeFileExportResult> {
  const cleanBase64 = stripBase64Prefix(base64Data);
  const safeFileName = (fileName || 'arquivo').replace(/[\\/]+/g, '_');

  if (Capacitor.isNativePlatform()) {
    const writeRes = await Filesystem.writeFile({
      path: safeFileName,
      data: cleanBase64,
      directory: Directory.Cache,
    });
    const { uri } = await Filesystem.getUri({
      path: safeFileName,
      directory: Directory.Cache,
    }).catch(() => ({ uri: writeRes.uri }));

    try {
      await Share.share({
        title: safeFileName,
        url: uri,
        dialogTitle,
      });
    } catch {
      // Usuário fechou a folha de compartilhamento; o arquivo permanece em Cache
    }

    return {
      mode: 'NATIVE_SHARE',
      fileName: safeFileName,
      uri,
      savedPath: `Cache/${safeFileName}`,
    };
  }

  const bytes = base64ToUint8Array(cleanBase64);
  const blob = new Blob([bytes], {
    type: mimeType || 'application/octet-stream',
  });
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
