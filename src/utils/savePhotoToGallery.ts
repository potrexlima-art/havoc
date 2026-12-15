import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { readPhotoDataUrlFromDisk } from '../lib/nativeCameraService';
import { savePhotoToGalleryNative } from '../lib/localWifiSync';

export interface SavePhotoToGalleryInput {
  id: string;
  fileName?: string;
  dataUrl?: string;
  thumbnailDataUrl?: string;
  relativePath?: string;
  localFileUri?: string;
  projectId?: string;
  fallbackBaseName?: string;
}

export interface SavePhotoToGalleryResult {
  ok: boolean;
  via: 'GALLERY' | 'SHARE' | 'WEB_DOWNLOAD';
  message: string;
}

function sanitizeImageFileName(raw?: string, fallbackBase = 'Havoc_Foto'): string {
  const base = (raw || `${fallbackBase}_${Date.now()}.jpg`)
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  if (/\.(jpe?g|png)$/i.test(base)) {
    return base;
  }
  return `${base}.jpg`;
}

function extractPureBase64(dataUrlOrB64: string): string {
  const idx = dataUrlOrB64.indexOf(',');
  return idx >= 0 ? dataUrlOrB64.slice(idx + 1) : dataUrlOrB64;
}

function base64ToJpegBlob(cleanBase64: string): Blob {
  const binary = atob(cleanBase64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: 'image/jpeg' });
}

/**
 * Salva uma foto em resolução original diretamente na Galeria do aparelho
 * (`Pictures/Havoc/<nomeArquivo>`), lendo do `Directory.Data` sem recomprimir,
 * com fallback para `Share.share` caso o sistema restrinja escrita pública direta.
 */
export async function savePhotoToGallery(
  input: SavePhotoToGalleryInput,
): Promise<SavePhotoToGalleryResult> {
  const safeName = sanitizeImageFileName(
    input.fileName,
    input.fallbackBaseName || 'Havoc_Foto',
  );

  let resolvedDataUrl = await readPhotoDataUrlFromDisk({
    id: input.id,
    dataUrl: input.dataUrl,
    relativePath: input.relativePath,
    localFileUri: input.localFileUri,
    fileName: safeName,
    projectId: input.projectId,
  });

  if (!resolvedDataUrl && input.thumbnailDataUrl?.startsWith('data:image/')) {
    resolvedDataUrl = input.thumbnailDataUrl;
  }

  const pureBase64 = resolvedDataUrl ? extractPureBase64(resolvedDataUrl) : '';

  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.requestPermissions().catch(() => {});
    } catch {
      // Android 10+ MediaStore não depende de READ_EXTERNAL_STORAGE
    }

    if (input.relativePath || pureBase64) {
      try {
        const nativeRes = await savePhotoToGalleryNative({
          fileName: safeName,
          relativePath: input.relativePath,
          base64: pureBase64 || undefined,
        });
        if (nativeRes?.saved) {
          return {
            ok: true,
            via: 'GALLERY',
            message: 'Foto salva na Galeria (Pictures/Havoc)',
          };
        }
      } catch {
        // Tenta escrita direta em ExternalStorage ou Share.share abaixo
      }
    }

    if (!pureBase64) {
      throw new Error('Arquivo da foto não encontrado no armazenamento interno.');
    }

    try {
      await Filesystem.writeFile({
        path: `Pictures/Havoc/${safeName}`,
        data: pureBase64,
        directory: Directory.ExternalStorage,
        recursive: true,
      });
      return {
        ok: true,
        via: 'GALLERY',
        message: 'Foto salva na Galeria (Pictures/Havoc)',
      };
    } catch {
      // Fallback via Directory.Cache + Share.share (Android 15 scoped storage)
      try {
        const cacheName = `gallery_${Date.now()}_${safeName}`;
        await Filesystem.writeFile({
          path: cacheName,
          data: pureBase64,
          directory: Directory.Cache,
          recursive: true,
        });
        const uriRes = await Filesystem.getUri({
          path: cacheName,
          directory: Directory.Cache,
        });
        await Share.share({
          title: safeName,
          url: uriRes.uri,
          dialogTitle: 'Salvar na Galeria',
        });
        return {
          ok: true,
          via: 'SHARE',
          message: 'Menu de salvamento aberto para a foto.',
        };
      } catch (shareErr) {
        return {
          ok: false,
          via: 'SHARE',
          message:
            shareErr instanceof Error
              ? `Não foi possível salvar a foto: ${shareErr.message}`
              : 'Salvamento cancelado ou bloqueado pelo sistema.',
        };
      }
    }
  }

  if (!pureBase64) {
    throw new Error('Imagem indisponível para salvar.');
  }
  const blob = base64ToJpegBlob(pureBase64);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return {
    ok: true,
    via: 'WEB_DOWNLOAD',
    message: `Foto ${safeName} baixada com sucesso.`,
  };
}
