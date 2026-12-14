import { Capacitor } from '@capacitor/core';
import type { AttachedPhoto, FenceRecord, PruningRecord } from '../types/models';

/** Rótulo sequencial padrão: "PT-001 - Foto 1/3". */
export function formatPhotoSequenceLabel(
  code: string,
  index: number,
  total: number,
): string {
  return `${code} - Foto ${index + 1}/${Math.max(total, index + 1)}`;
}

/** Resolve URL segura para `<img>` usando Capacitor.convertFileSrc no nativo sem Base64 em RAM. */
export function resolveAttachedPhotoPreviewSrc(ph: AttachedPhoto): string {
  if (ph.localFileUri && Capacitor.isNativePlatform()) {
    return Capacitor.convertFileSrc(ph.localFileUri);
  }
  return ph.displayUrl || ph.thumbnailDataUrl || ph.dataUrl || ph.localFileUri || '';
}

/**
 * Retorna todas as fotos de uma poda, mantendo compatibilidade com registros
 * antigos (`photoDataUrl`) e novos registros leves salvos em disco (`localFileUri`/`relativePath`).
 */
export function getPruningPhotos(pd: PruningRecord): AttachedPhoto[] {
  const list = [...(pd.photos ?? [])];
  const hasLegacyDisk = Boolean(pd.photoLocalFileUri || pd.photoRelativePath);
  const legacyData = pd.photoDataUrl || pd.photoThumbnailDataUrl;
  const alreadyPresent = list.some(
    (ph) =>
      (pd.photoDataUrl && ph.dataUrl === pd.photoDataUrl) ||
      (pd.photoLocalFileUri && ph.localFileUri === pd.photoLocalFileUri) ||
      (pd.photoRelativePath && ph.relativePath === pd.photoRelativePath),
  );
  if ((legacyData || hasLegacyDisk) && !alreadyPresent) {
    list.unshift({
      id: `${pd.id}-legacy`,
      projectId: pd.projectId,
      dataUrl: pd.photoDataUrl || '',
      thumbnailDataUrl: pd.photoThumbnailDataUrl,
      fileName: pd.photoFileName,
      relativePath: pd.photoRelativePath,
      localFileUri: pd.photoLocalFileUri,
      displayUrl:
        pd.photoLocalFileUri && Capacitor.isNativePlatform()
          ? Capacitor.convertFileSrc(pd.photoLocalFileUri)
          : undefined,
      timestamp: pd.createdAt,
      utm: {
        easting: pd.easting,
        northing: pd.northing,
        zone: 0,
        hemisphere: 'S',
      },
      caption: 'Foto principal da árvore',
    });
  }
  return list;
}

/** Normaliza a poda para o formato com array `photos` sem manter Base64 quando salvo em disco. */
export function normalizePruningPhotos(pd: PruningRecord): PruningRecord {
  const photos = getPruningPhotos(pd);
  const first = photos[0];
  const isDiskOnly = Boolean(first?.localFileUri || first?.relativePath) && !first?.dataUrl;
  return {
    ...pd,
    photos,
    photoDataUrl: isDiskOnly ? undefined : first?.dataUrl || undefined,
    photoThumbnailDataUrl: isDiskOnly
      ? undefined
      : first?.thumbnailDataUrl ?? (first?.dataUrl || undefined),
    photoFileName: first?.fileName,
    photoRelativePath: first?.relativePath,
    photoLocalFileUri: first?.localFileUri,
  };
}

export function getFencePhotos(fn: FenceRecord): AttachedPhoto[] {
  return fn.photos ?? [];
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Falha ao ler imagem.'));
    reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
    reader.readAsDataURL(file);
  });
}
