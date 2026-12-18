import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type {
  FieldPhoto,
  PointPhotoRef,
  Project,
  SurveyPoint,
  WatermarkMeta,
} from '../types/models';
import {
  buildStandardizedPhotoFileName,
  enqueuePhotoProcessing,
  persistPhotoBytesToMediaDir,
  readPhotoDataUrlFromDisk,
} from './nativeCameraService';
import { formatPhotoSequenceLabel } from './photoAttachments';
import { resolveProjectMunicipality } from './reverseGeocode';
import { DEFAULT_JPEG_QUALITY, renderWatermarkedPhoto } from './watermark';

/**
 * Extrai a tag da foto (Geral, Placa, Topo, Base, Detalhe, etc.) a partir do fileName anterior.
 * Ex.: `PT-015_Placa.jpg` -> `Placa`, `PT-015_Base_02.jpg` -> `Base`.
 */
function extractTagFromPhotoFileName(fileName?: string): string {
  if (!fileName) return 'Geral';
  const withoutExt = fileName.replace(/\.[^.]+$/, '');
  const parts = withoutExt.split('_').filter(Boolean);
  if (parts.length < 2) return 'Geral';

  // Remove o prefixo do código do ponto (ex.: PT-015 ou PT + 015)
  const rest =
    parts[0].toUpperCase() === 'PT' && /^\d+$/.test(parts[1] ?? '')
      ? parts.slice(2)
      : parts.slice(1);

  if (rest.length === 0) return 'Geral';

  // Remove sufixo numérico de colisão (_02, _03...)
  if (rest.length > 1 && /^\d{2,}$/.test(rest[rest.length - 1])) {
    rest.pop();
  }
  return rest.join('_') || 'Geral';
}

/**
 * Regera a marca d'água das fotos vinculadas a um ponto renumerado/editado,
 * preservando a resolução e qualidade originais e atualizando os arquivos em disco.
 */
export async function syncPointPhotosWatermark(params: {
  point: SurveyPoint;
  project: Project;
  photos: FieldPhoto[];
  technicianName?: string;
}): Promise<{
  photos: FieldPhoto[];
  photoRefs: PointPhotoRef[];
  restampedCount: number;
}> {
  const { point, project, photos, technicianName } = params;
  const isNative = Capacitor.isNativePlatform();
  const usedFileNames: string[] = [];
  const updatedPhotos: FieldPhoto[] = [];
  const photoRefs: PointPhotoRef[] = [];
  let restampedCount = 0;

  for (let idx = 0; idx < photos.length; idx++) {
    const ph = photos[idx];
    const prevMeta = ph.watermark;
    const updatedMeta: WatermarkMeta = {
      projectName: project.name || prevMeta?.projectName || 'Havoc',
      pointCode: point.code,
      status: point.status,
      easting: point.easting,
      northing: point.northing,
      utmZone: point.utmZone,
      utmHemisphere: point.utmHemisphere,
      elevation: point.elevation,
      elevationSource: point.elevationSource,
      lat: point.lat,
      lng: point.lng,
      accuracyM: point.accuracyM,
      azimuthDeg: point.azimuthDeg ?? prevMeta?.azimuthDeg ?? 0,
      capturedAt: prevMeta?.capturedAt || ph.createdAt,
      notes: point.notes ?? prevMeta?.notes ?? '',
      municipality:
        resolveProjectMunicipality(project) || prevMeta?.municipality || undefined,
      technicianName: technicianName ?? prevMeta?.technicianName,
      photoLabel: formatPhotoSequenceLabel(point.code, idx, photos.length),
      caption: ph.caption ?? prevMeta?.caption,
    };

    try {
      const imageSource =
        (await readPhotoDataUrlFromDisk(ph)) ||
        ph.thumbnailDataUrl ||
        ph.dataUrl ||
        '';

      if (!imageSource) {
        const fallbackPhoto: FieldPhoto = {
          ...ph,
          watermark: updatedMeta,
        };
        updatedPhotos.push(fallbackPhoto);
        if (fallbackPhoto.fileName && fallbackPhoto.relativePath) {
          photoRefs.push({
            id: fallbackPhoto.id,
            fileName: fallbackPhoto.fileName,
            relativePath: fallbackPhoto.relativePath,
            uri: fallbackPhoto.localFileUri,
            displayUrl:
              isNative && fallbackPhoto.localFileUri
                ? Capacitor.convertFileSrc(fallbackPhoto.localFileUri)
                : undefined,
            timestamp: fallbackPhoto.createdAt,
            lat: updatedMeta.lat,
            lng: updatedMeta.lng,
          });
        }
        continue;
      }

      const stamped = await enqueuePhotoProcessing(() =>
        renderWatermarkedPhoto(imageSource, updatedMeta, {
          maxDimension: 0,
          jpegQuality: DEFAULT_JPEG_QUALITY,
          opaqueFooter: true,
        }),
      );

      const tag = extractTagFromPhotoFileName(ph.fileName);
      const nextFileName = buildStandardizedPhotoFileName(
        point.code,
        tag,
        usedFileNames,
      );
      usedFileNames.push(nextFileName);

      const persisted = await persistPhotoBytesToMediaDir(
        point.projectId,
        project.name,
        nextFileName,
        stamped.dataUrl,
        ph.id,
      );

      if (
        isNative &&
        ph.relativePath &&
        persisted.relativePath &&
        ph.relativePath !== persisted.relativePath
      ) {
        try {
          await Filesystem.deleteFile({
            path: ph.relativePath,
            directory: Directory.Data,
          });
        } catch {
          // Remoção do arquivo antigo é não-bloqueante
        }
      }

      const nextLocalUri = persisted.localFileUri ?? ph.localFileUri;
      const nextPreviewUrl =
        isNative && nextLocalUri
          ? Capacitor.convertFileSrc(nextLocalUri)
          : stamped.thumbnailDataUrl;

      const updatedPhoto: FieldPhoto = {
        ...ph,
        dataUrl: isNative && persisted.localFileUri ? '' : stamped.dataUrl,
        thumbnailDataUrl: nextPreviewUrl,
        localFileUri: nextLocalUri,
        fileName: persisted.fileName,
        relativePath: persisted.relativePath,
        watermark: updatedMeta,
      };
      updatedPhotos.push(updatedPhoto);
      restampedCount += 1;

      photoRefs.push({
        id: updatedPhoto.id,
        fileName: persisted.fileName,
        relativePath: persisted.relativePath,
        uri: nextLocalUri,
        displayUrl:
          isNative && nextLocalUri ? Capacitor.convertFileSrc(nextLocalUri) : undefined,
        timestamp: updatedPhoto.createdAt,
        lat: updatedMeta.lat,
        lng: updatedMeta.lng,
      });
    } catch {
      const fallbackPhoto: FieldPhoto = {
        ...ph,
        watermark: updatedMeta,
      };
      updatedPhotos.push(fallbackPhoto);
      if (fallbackPhoto.fileName && fallbackPhoto.relativePath) {
        photoRefs.push({
          id: fallbackPhoto.id,
          fileName: fallbackPhoto.fileName,
          relativePath: fallbackPhoto.relativePath,
          uri: fallbackPhoto.localFileUri,
          displayUrl:
            isNative && fallbackPhoto.localFileUri
              ? Capacitor.convertFileSrc(fallbackPhoto.localFileUri)
              : undefined,
          timestamp: fallbackPhoto.createdAt,
          lat: updatedMeta.lat,
          lng: updatedMeta.lng,
        });
      }
    }
  }

  return {
    photos: updatedPhotos,
    photoRefs,
    restampedCount,
  };
}
