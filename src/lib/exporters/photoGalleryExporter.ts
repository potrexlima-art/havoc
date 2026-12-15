import JSZip from 'jszip';
import { getFencePhotos, getPruningPhotos } from '../photoAttachments';
import { readPhotoDataUrlFromDisk } from '../nativeCameraService';
import { sanitizeFilename } from './downloadHelper';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
  exportRawPhotoNativeOrWeb,
} from './exportFileHelper';
import { dataUrlToUint8Array, type ExportBundle } from './types';

export interface UnifiedGalleryPhotoItem {
  id: string;
  photoId?: string;
  projectId?: string;
  relativePath?: string;
  localFileUri?: string;
  category: 'POSTE' | 'PODA' | 'AFASTAMENTO' | 'CERCA' | 'CROQUI_MANUAL';
  elementCode: string;
  folderName: string;
  filename: string;
  dataUrl: string;
  thumbnailDataUrl: string;
  caption: string;
  timestamp: string;
  easting?: number;
  northing?: number;
  elevation?: number;
  utmZone: number;
  utmHemisphere: 'S' | 'N';
}

export async function resolveUnifiedPhotoDataUrl(
  item: UnifiedGalleryPhotoItem,
): Promise<string | null> {
  if (item.dataUrl && item.dataUrl.startsWith('data:image/')) {
    return item.dataUrl;
  }
  const diskData = await readPhotoDataUrlFromDisk({
    id: item.photoId || item.id,
    dataUrl: item.dataUrl,
    relativePath: item.relativePath,
    localFileUri: item.localFileUri,
    fileName: item.filename,
    projectId: item.projectId,
  });
  if (diskData) return diskData;
  return item.thumbnailDataUrl?.startsWith('data:image/')
    ? item.thumbnailDataUrl
    : null;
}

export function collectAllProjectPhotos(
  bundle: ExportBundle,
): UnifiedGalleryPhotoItem[] {
  const items: UnifiedGalleryPhotoItem[] = [];
  const pointMap = new Map(bundle.points.map((p) => [p.id, p]));

  // 1. Point / Pole photos grouped by pointId
  const photosByPoint = new Map<string, typeof bundle.photos>();
  for (const ph of bundle.photos) {
    const arr = photosByPoint.get(ph.pointId) ?? [];
    arr.push(ph);
    photosByPoint.set(ph.pointId, arr);
  }
  for (const [pointId, ptPhotos] of photosByPoint.entries()) {
    const pt = pointMap.get(pointId);
    const code = pt?.code || ptPhotos[0]?.watermark.pointCode || pointId;
    const safeCode = sanitizeFilename(code).toUpperCase() || 'PONTO';
    ptPhotos.forEach((ph, idx) => {
      const hasDiskOrData = Boolean(
        ph.dataUrl || ph.thumbnailDataUrl || ph.localFileUri || ph.relativePath,
      );
      if (!hasDiskOrData) return;
      const standardizedName =
        ph.fileName && ph.fileName.trim()
          ? ph.fileName.trim()
          : `${safeCode}_Foto_${idx + 1}_de_${ptPhotos.length}.jpg`;
      items.push({
        id: ph.id,
        photoId: ph.id,
        projectId: ph.projectId || bundle.project.id,
        relativePath: ph.relativePath,
        localFileUri: ph.localFileUri,
        category: 'POSTE',
        elementCode: code,
        folderName: safeCode,
        filename: standardizedName,
        dataUrl: ph.dataUrl || ph.thumbnailDataUrl,
        thumbnailDataUrl: ph.thumbnailDataUrl || ph.dataUrl,
        caption:
          ph.caption ||
          ph.watermark.caption ||
          ph.watermark.notes ||
          pt?.notes ||
          '',
        timestamp: ph.watermark.capturedAt || ph.createdAt,
        easting: ph.watermark.easting,
        northing: ph.watermark.northing,
        elevation: ph.watermark.elevation,
        utmZone: ph.watermark.utmZone || bundle.project.utmZone,
        utmHemisphere: ph.watermark.utmHemisphere || bundle.project.utmHemisphere,
      });
    });
  }

  // 2. Pruning photos
  for (const pd of bundle.prunings) {
    const pdPhotos = getPruningPhotos(pd);
    const safeCode = sanitizeFilename(pd.code).toUpperCase() || 'PODA';
    pdPhotos.forEach((ph, idx) => {
      const hasDiskOrData = Boolean(
        ph.dataUrl ||
          ph.thumbnailDataUrl ||
          ph.localFileUri ||
          ph.relativePath ||
          ph.displayUrl,
      );
      if (!hasDiskOrData) return;
      const fileName =
        ph.fileName && ph.fileName.trim()
          ? ph.fileName.trim()
          : `${safeCode}_Foto_${idx + 1}_de_${pdPhotos.length}.jpg`;
      items.push({
        id: `${pd.id}-${ph.id}`,
        photoId: ph.id,
        projectId: ph.projectId || pd.projectId || bundle.project.id,
        relativePath: ph.relativePath,
        localFileUri: ph.localFileUri,
        category: 'PODA',
        elementCode: pd.code,
        folderName: `Podas/${safeCode}`,
        filename: fileName,
        dataUrl: ph.dataUrl || ph.thumbnailDataUrl || '',
        thumbnailDataUrl:
          ph.displayUrl || ph.thumbnailDataUrl || ph.dataUrl || '',
        caption: ph.caption || `${pd.species} (${pd.pruningType})`,
        timestamp: ph.timestamp || pd.createdAt,
        easting: pd.easting,
        northing: pd.northing,
        elevation: pd.elevation,
        utmZone: bundle.project.utmZone,
        utmHemisphere: bundle.project.utmHemisphere,
      });
    });
  }

  // 3. Clearance photos
  for (const cl of bundle.clearances ?? []) {
    const safeCode = sanitizeFilename(cl.code).toUpperCase() || 'AF';
    cl.photos.forEach((ph, idx) => {
      if (!ph.dataUrl && !ph.thumbnailDataUrl) return;
      items.push({
        id: `${cl.id}-${ph.id}`,
        category: 'AFASTAMENTO',
        elementCode: cl.code,
        folderName: `Afastamentos/${safeCode}`,
        filename: `${safeCode}_Sit${String(cl.situationNumber).padStart(2, '0')}_Foto_${idx + 1}.jpg`,
        dataUrl: ph.dataUrl || ph.thumbnailDataUrl,
        thumbnailDataUrl: ph.thumbnailDataUrl || ph.dataUrl,
        caption: ph.caption || cl.title,
        timestamp: ph.capturedAt || cl.updatedAt,
        easting: cl.anchorEasting,
        northing: cl.anchorNorthing,
        elevation: cl.anchorElevation,
        utmZone: bundle.project.utmZone,
        utmHemisphere: bundle.project.utmHemisphere,
      });
    });
  }

  // 4. Fence photos
  for (const fn of bundle.fences ?? []) {
    const fnPhotos = getFencePhotos(fn);
    const label = `${fn.wireCount}${fn.fenceType}`;
    fnPhotos.forEach((ph, idx) => {
      if (!ph.dataUrl && !ph.thumbnailDataUrl) return;
      items.push({
        id: `${fn.id}-${ph.id}`,
        category: 'CERCA',
        elementCode: label,
        folderName: `Cercas/${sanitizeFilename(label).toUpperCase()}`,
        filename: `Cerca_${label}_Foto_${idx + 1}.jpg`,
        dataUrl: ph.dataUrl || ph.thumbnailDataUrl || '',
        thumbnailDataUrl: ph.thumbnailDataUrl || ph.dataUrl || '',
        caption: ph.caption || fn.notes || `Cerca ${label} (${fn.lengthM.toFixed(1)}m)`,
        timestamp: ph.timestamp || fn.createdAt,
        easting: ph.utm?.easting,
        northing: ph.utm?.northing,
        utmZone: bundle.project.utmZone,
        utmHemisphere: bundle.project.utmHemisphere,
      });
    });
  }

  // 5. Manual sketches
  for (const sk of bundle.manualSketches ?? []) {
    if (!sk.dataUrl) continue;
    const safeTitle = sanitizeFilename(sk.title) || 'croqui_manual';
    items.push({
      id: sk.id,
      category: 'CROQUI_MANUAL',
      elementCode: sk.title,
      folderName: 'Croquis_Manuais',
      filename: `${safeTitle}.jpg`,
      dataUrl: sk.dataUrl,
      thumbnailDataUrl: sk.thumbnailDataUrl || sk.dataUrl,
      caption: sk.notes || `Croqui manual: ${sk.title}`,
      timestamp: sk.createdAt,
      easting: sk.anchorEasting,
      northing: sk.anchorNorthing,
      utmZone: bundle.project.utmZone,
      utmHemisphere: bundle.project.utmHemisphere,
    });
  }

  return items;
}

/**
 * Empacota todas as fotos selecionadas em resolução original em um .ZIP organizado
 * por ID do ponto/elemento + manifesto CSV e JSON com metadados UTM, data/hora e legenda.
 */
export async function generatePhotosZipBlob(
  projectName: string,
  items: UnifiedGalleryPhotoItem[],
  onProgress?: (current: number, total: number, fileName: string) => void,
): Promise<Blob> {
  const zip = new JSZip();

  const csvRows = [
    'Pasta;Arquivo;Categoria;Elemento;Legenda;DataHora;UTM_E;UTM_N;Cota_Z;Fuso',
  ];
  const jsonMeta: Array<Record<string, unknown>> = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    onProgress?.(i + 1, items.length, item.filename);
    const resolvedSrc = await resolveUnifiedPhotoDataUrl(item);
    if (resolvedSrc && resolvedSrc.startsWith('data:image/')) {
      const bytes = dataUrlToUint8Array(resolvedSrc);
      zip.file(`${item.folderName}/${item.filename}`, bytes, {
        compression: 'STORE',
      });
      if (item.category === 'POSTE') {
        zip.file(`Fotos/${item.filename}`, bytes, { compression: 'STORE' });
      }
      await new Promise<void>((r) => setTimeout(r, 0));
    }

    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    csvRows.push(
      [
        esc(item.folderName),
        esc(item.filename),
        esc(item.category),
        esc(item.elementCode),
        esc(item.caption),
        esc(item.timestamp),
        item.easting != null ? item.easting.toFixed(3) : '',
        item.northing != null ? item.northing.toFixed(3) : '',
        item.elevation != null ? item.elevation.toFixed(2) : '',
        `${item.utmZone}${item.utmHemisphere}`,
      ].join(';'),
    );

    jsonMeta.push({
      folder: item.folderName,
      filename: item.filename,
      category: item.category,
      elementCode: item.elementCode,
      caption: item.caption,
      timestamp: item.timestamp,
      utm: {
        easting: item.easting ?? null,
        northing: item.northing ?? null,
        elevation: item.elevation ?? null,
        zone: item.utmZone,
        hemisphere: item.utmHemisphere,
        datum: 'SIRGAS 2000',
      },
    });
  }

  zip.file('manifesto_fotos_utm.csv', '\uFEFF' + csvRows.join('\r\n'));
  zip.file(
    'metadados_fotos.json',
    JSON.stringify(
      {
        projectName,
        exportedAt: new Date().toISOString(),
        totalPhotos: items.length,
        photos: jsonMeta,
      },
      null,
      2,
    ),
  );

  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}

/**
 * Exporta uma única foto diretamente do arquivo `.jpg` salvo (sem recomprimir)
 * abrindo a folha nativa do Android (`Directory.Cache` -> `Filesystem.getUri` -> `Share.share`).
 */
export async function exportSinglePhotoNativeOrWeb(
  item: UnifiedGalleryPhotoItem,
) {
  return exportRawPhotoNativeOrWeb({
    filename: item.filename,
    dataUrl: item.dataUrl,
    relativePath: item.relativePath,
    localFileUri: item.localFileUri,
    photoId: item.photoId || item.id,
    projectId: item.projectId,
    dialogTitle: `Exportar / Salvar ${item.filename}`,
  });
}

/**
 * Exporta foto individual (sem recomprimir) ou pacote `.zip` sequencial com várias fotos
 * via helper padronizado (`Directory.Cache` + `Share.share` no Android / download na Web).
 */
export async function savePhotosToDeviceGallery(
  projectName: string,
  items: UnifiedGalleryPhotoItem[],
  onProgress?: (current: number, total: number, fileName: string) => void,
): Promise<{ savedCount: number; locationLabel: string }> {
  if (items.length === 0) {
    return { savedCount: 0, locationLabel: 'Nenhuma foto selecionada' };
  }

  if (items.length === 1) {
    const res = await exportSinglePhotoNativeOrWeb(items[0]);
    return {
      savedCount: 1,
      locationLabel: res.savedPath || items[0].filename,
    };
  }

  const zipBlob = await generatePhotosZipBlob(projectName, items, onProgress);
  const zipFilename = buildServiceExportFilename(
    projectName,
    'fotos_selecionadas',
    'zip',
  );
  const res = await exportFileNativeOrWeb({
    filename: zipFilename,
    blob: zipBlob,
    mimeType: 'application/zip',
    dialogTitle: `Exportar / Salvar ${zipFilename}`,
  });
  return {
    savedCount: items.length,
    locationLabel: res.savedPath || zipFilename,
  };
}
