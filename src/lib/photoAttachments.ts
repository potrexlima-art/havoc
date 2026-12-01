import type { AttachedPhoto, FenceRecord, PruningRecord } from '../types/models';

/** Rótulo sequencial padrão: "PT-001 - Foto 1/3". */
export function formatPhotoSequenceLabel(
  code: string,
  index: number,
  total: number,
): string {
  return `${code} - Foto ${index + 1}/${Math.max(total, index + 1)}`;
}

/**
 * Retorna todas as fotos de uma poda, mantendo compatibilidade com registros
 * antigos que tinham apenas `photoDataUrl` (foto única).
 */
export function getPruningPhotos(pd: PruningRecord): AttachedPhoto[] {
  const list = [...(pd.photos ?? [])];
  const legacy = pd.photoDataUrl || pd.photoThumbnailDataUrl;
  if (legacy && !list.some((ph) => ph.dataUrl === pd.photoDataUrl)) {
    list.unshift({
      id: `${pd.id}-legacy`,
      dataUrl: pd.photoDataUrl || legacy,
      thumbnailDataUrl: pd.photoThumbnailDataUrl,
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

/** Normaliza a poda para o formato com array `photos` (migração suave). */
export function normalizePruningPhotos(pd: PruningRecord): PruningRecord {
  const photos = getPruningPhotos(pd);
  return {
    ...pd,
    photos,
    photoDataUrl: photos[0]?.dataUrl,
    photoThumbnailDataUrl: photos[0]?.thumbnailDataUrl ?? photos[0]?.dataUrl,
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
