import JSZip from 'jszip';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share, type ShareOptions } from '@capacitor/share';
import { db } from '../db/database';
import {
  deleteProjectCascade,
  loadIsolatedProjectData,
  persistIsolatedServiceSnapshot,
  type IsolatedProjectData,
} from '../db/projectService';
import { buildServiceExportFilename } from './exporters/exportFileHelper';
import { notifyExportedArtifact } from './driveExportBridge';
import { getPruningPhotos } from './photoAttachments';
import {
  buildStandardizedPhotoFileName,
  persistPhotoBytesToMediaDir,
  readPhotoDataUrlFromDisk,
} from './nativeCameraService';
import {
  isElectronDesktop,
  persistPhotoToDesktopStorage,
  saveFileNativeDesktop,
} from '../utils/nativePlatform';
import type {
  ChatMessage,
  ClearanceRecord,
  CroquiAnnotation,
  FenceRecord,
  FieldPhoto,
  GnssTrack,
  HighwayOccupationRecord,
  ManualSketchRecord,
  NetworkSpan,
  PlacedCemigBlock,
  Project,
  PruningRecord,
  ServiceDropRecord,
  SurveyPoint,
  TechnicalSectionRecord,
  TransmissionCrossingRecord,
  VectorDrawingStroke,
} from '../types/models';

export interface SyncPackageHeader {
  hostSessionId: string;
  activeServiceId: string;
  revision: number;
  hostDeviceName?: string;
  driveFolderId?: string;
  driveFolderName?: string;
}

export interface PruningSyncPhotoDescriptor {
  photoId: string;
  pruningId: string;
  projectId: string;
  pruningCode: string;
  fileName: string;
  relativePath: string;
  localFileUri?: string;
  dataUrl?: string;
}

export const HAVOC_BINARY_CHUNK_BYTES = 262144 * 3; // 786.432 bytes (múltiplo exato de 3)

export interface HavocProjectPackage {
  format: 'HAVOC_PROJECT_PACKAGE';
  version: 1 | 2;
  serviceId?: string;
  syncHeader?: SyncPackageHeader;
  exportedAt: string;
  appCredit: string;
  project: Project;
  data: IsolatedProjectData;
  syncState?: {
    lightweight: true;
    serviceId?: string;
    points: Array<{
      id: string;
      code: string;
      timestamp: string;
      utmX: number;
      utmY: number;
      photoIds: string[];
    }>;
    prunings?: Array<{
      id: string;
      code: string;
      timestamp: string;
      utmX: number;
      utmY: number;
      photoIds: string[];
      photos: Array<{
        id: string;
        fileName?: string;
        relativePath?: string;
      }>;
    }>;
  };
}

export interface HavocArchiveManifest {
  format: 'HAVOC_ARCHIVE_ZIP';
  version: 2;
  serviceId: string;
  serviceName: string;
  exportedAt: string;
  counts: {
    points: number;
    spans: number;
    fences: number;
    prunings: number;
    photos: number;
    pointPhotos: number;
    pruningPhotos: number;
  };
  files: {
    data: 'dados.json';
    photosDir: 'fotos/';
    photoEntries: string[];
  };
}

export interface InspectedHavocArchive {
  pkg: HavocProjectPackage;
  manifest?: HavocArchiveManifest;
  zip?: JSZip;
  isZipArchive: boolean;
}

export interface HavocImportSummary {
  project: Project;
  pointsCount: number;
  pruningsCount: number;
  photosSaved: number;
  addedPoints?: number;
  updatedPoints?: number;
  addedPhotos?: number;
  mergedTotalRecords?: number;
}

export function buildHavocPackageObject(
  project: Project,
  data: IsolatedProjectData,
): HavocProjectPackage {
  return {
    format: 'HAVOC_PROJECT_PACKAGE',
    version: 1,
    serviceId: project.id,
    exportedAt: new Date().toISOString(),
    appCredit: 'Havoc — Desenvolvido por Brayan Silva e Neudson Miranda',
    project,
    data,
  };
}

function stripDataImageStringsDeep<T>(value: T): T {
  if (typeof value === 'string') {
    if (value.startsWith('data:image/')) {
      return '' as unknown as T;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripDataImageStringsDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripDataImageStringsDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Removes all Base64/DataUrl image strings from a HavocProjectPackage so network
 * sync payloads (`syncState`) remain 100% lightweight, keeping only metadata
 * (`photoIds`, `timestamp`, `utmX`, `utmY`).
 */
export function stripPhotosFromSyncPackage(
  pkg: HavocProjectPackage,
): HavocProjectPackage {
  const photosByPoint = new Map<string, string[]>();
  const lightPhotos: FieldPhoto[] = pkg.data.photos.map((ph) => {
    const arr = photosByPoint.get(ph.pointId) ?? [];
    arr.push(ph.id);
    photosByPoint.set(ph.pointId, arr);
    return {
      ...ph,
      dataUrl: '',
      thumbnailDataUrl: '',
      localFileUri: undefined,
    };
  });

  const lightPoints: SurveyPoint[] = pkg.data.points.map((pt) =>
    pt.photos && pt.photos.length > 0
      ? {
          ...pt,
          photos: pt.photos.map((ref) => ({
            ...ref,
            uri: undefined,
            displayUrl: ref.displayUrl?.startsWith('data:') ? undefined : undefined,
          })),
        }
      : pt,
  );

  const stripAttached = (list?: PruningRecord['photos']) =>
    (list ?? []).map((a) => ({
      ...a,
      dataUrl: '',
      thumbnailDataUrl: undefined,
      localFileUri: undefined,
      displayUrl: undefined,
    }));

  const lightPrunings: PruningRecord[] = pkg.data.prunings.map((pd) => {
    const normalizedAttached = stripAttached(getPruningPhotos(pd));
    return {
      ...pd,
      photoDataUrl: undefined,
      photoThumbnailDataUrl: undefined,
      photoLocalFileUri: undefined,
      photos: normalizedAttached,
    };
  });

  const lightFences: FenceRecord[] = (pkg.data.fences ?? []).map((fn) => ({
    ...fn,
    photos: stripAttached(fn.photos),
  }));

  const lightSketches: ManualSketchRecord[] = (pkg.data.manualSketches ?? []).map(
    (sk) => ({
      ...sk,
      dataUrl: '',
      thumbnailDataUrl: '',
    }),
  );

  const lightClearances: ClearanceRecord[] = (pkg.data.clearances ?? []).map(
    (cl) => ({
      ...cl,
      photos: (cl.photos ?? []).map((cp) => ({
        ...cp,
        dataUrl: '',
        thumbnailDataUrl: '',
      })),
    }),
  );

  return stripDataImageStringsDeep({
    ...pkg,
    data: {
      ...pkg.data,
      points: lightPoints,
      photos: lightPhotos,
      prunings: lightPrunings,
      fences: lightFences,
      clearances: lightClearances,
      manualSketches: lightSketches,
    },
    syncState: {
      lightweight: true,
      serviceId: pkg.project.id,
      points: lightPoints.map((pt) => ({
        id: pt.id,
        code: pt.code,
        timestamp: pt.updatedAt || pt.createdAt,
        utmX: pt.easting,
        utmY: pt.northing,
        photoIds: photosByPoint.get(pt.id) ?? [],
      })),
      prunings: lightPrunings.map((pd) => ({
        id: pd.id,
        code: pd.code,
        timestamp: pd.updatedAt || pd.createdAt,
        utmX: pd.easting,
        utmY: pd.northing,
        photoIds: (pd.photos ?? []).map((p) => p.id),
        photos: (pd.photos ?? []).map((p) => ({
          id: p.id,
          fileName: p.fileName,
          relativePath: p.relativePath,
        })),
      })),
    },
  });
}

export function collectPruningSyncPhotoDescriptors(
  projectId: string,
  prunings: PruningRecord[],
): PruningSyncPhotoDescriptor[] {
  const out: PruningSyncPhotoDescriptor[] = [];
  for (const pd of prunings) {
    const safeService = (pd.projectId || projectId || 'srv').replace(/[^a-zA-Z0-9_-]/g, '_');
    const list = getPruningPhotos(pd);
    list.forEach((ph, idx) => {
      const hasMedia = Boolean(
        ph.dataUrl || ph.localFileUri || ph.relativePath || ph.fileName,
      );
      if (!hasMedia) return;
      const fileName =
        ph.fileName?.trim() ||
        buildStandardizedPhotoFileName(pd.code || 'PODA', `Poda_${idx + 1}`);
      const relativePath =
        ph.relativePath?.trim() || `havoc_media/${safeService}/podas/${fileName}`;
      out.push({
        photoId: ph.id,
        pruningId: pd.id,
        projectId: pd.projectId || projectId,
        pruningCode: pd.code,
        fileName,
        relativePath,
        localFileUri: ph.localFileUri,
        dataUrl: ph.dataUrl || undefined,
      });
    });
  }
  return out;
}

export async function exportLightweightSyncPackage(
  projectId: string,
  syncHeader?: SyncPackageHeader,
): Promise<{
  json: string;
  pkg: HavocProjectPackage;
  fullPhotos: FieldPhoto[];
  pruningPhotos: PruningSyncPhotoDescriptor[];
}> {
  const project = await db.projects.get(projectId);
  if (!project) {
    throw new Error('Serviço não encontrado para sincronização.');
  }
  const driveMeta = await db.driveSyncMeta?.get(projectId).catch(() => undefined);
  const resolvedDriveFolderId = project.driveFolderId ?? driveMeta?.driveFolderId;
  const resolvedDriveFolderName = driveMeta?.driveFolderName;
  const enrichedProject: Project = resolvedDriveFolderId
    ? { ...project, driveFolderId: resolvedDriveFolderId }
    : project;

  const data = await loadIsolatedProjectData(projectId);
  const fullPkg = buildHavocPackageObject(enrichedProject, data);
  const lightPkg = stripPhotosFromSyncPackage(fullPkg);
  if (syncHeader) {
    lightPkg.syncHeader = {
      ...syncHeader,
      ...(resolvedDriveFolderId ? { driveFolderId: syncHeader.driveFolderId ?? resolvedDriveFolderId } : {}),
      ...(resolvedDriveFolderName ? { driveFolderName: syncHeader.driveFolderName ?? resolvedDriveFolderName } : {}),
    };
  }
  const pruningPhotos = collectPruningSyncPhotoDescriptors(projectId, data.prunings);
  return {
    json: JSON.stringify(lightPkg),
    pkg: lightPkg,
    fullPhotos: data.photos,
    pruningPhotos,
  };
}

export async function exportProjectToHavocPackage(
  projectId: string,
): Promise<{ filename: string; json: string; pkg: HavocProjectPackage }> {
  const project = await db.projects.get(projectId);
  if (!project) {
    throw new Error('Serviço não encontrado para exportação.');
  }
  const data = await loadIsolatedProjectData(projectId);
  const hydratedPhotos: FieldPhoto[] = [];
  for (const ph of data.photos) {
    if (ph.dataUrl && ph.dataUrl.startsWith('data:image/')) {
      hydratedPhotos.push(ph);
      continue;
    }
    const diskUrl = await readPhotoDataUrlFromDisk(ph);
    if (diskUrl && diskUrl.startsWith('data:image/')) {
      hydratedPhotos.push({
        ...ph,
        dataUrl: diskUrl,
        thumbnailDataUrl: ph.thumbnailDataUrl || diskUrl,
      });
    } else {
      hydratedPhotos.push(ph);
    }
  }

  const hydratedPrunings: PruningRecord[] = [];
  for (const pd of data.prunings) {
    const nextList = [];
    for (const ph of pd.photos ?? []) {
      if (ph.dataUrl && ph.dataUrl.startsWith('data:image/')) {
        nextList.push(ph);
        continue;
      }
      const diskUrl = await readPhotoDataUrlFromDisk({
        id: ph.id,
        dataUrl: ph.dataUrl,
        relativePath: ph.relativePath,
        localFileUri: ph.localFileUri,
        fileName: ph.fileName,
        projectId: ph.projectId || pd.projectId || projectId,
      });
      if (diskUrl && diskUrl.startsWith('data:image/')) {
        nextList.push({
          ...ph,
          dataUrl: diskUrl,
          thumbnailDataUrl: ph.thumbnailDataUrl || diskUrl,
        });
      } else {
        nextList.push(ph);
      }
    }
    hydratedPrunings.push({
      ...pd,
      photos: nextList.length > 0 ? nextList : pd.photos,
      photoDataUrl: nextList[0]?.dataUrl || pd.photoDataUrl,
      photoThumbnailDataUrl:
        nextList[0]?.thumbnailDataUrl ||
        nextList[0]?.dataUrl ||
        pd.photoThumbnailDataUrl,
    });
  }

  const pkg = buildHavocPackageObject(project, {
    ...data,
    photos: hydratedPhotos,
    prunings: hydratedPrunings,
  });
  const filename = buildServiceExportFilename(project.name, '', 'havoc');
  return {
    filename,
    json: JSON.stringify(pkg, null, 2),
    pkg,
  };
}

export function parseHavocPackageText(rawText: string): HavocProjectPackage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Arquivo .havoc inválido (JSON corrompido).');
  }

  const obj = parsed as Partial<HavocProjectPackage> | null;
  if (
    !obj ||
    obj.format !== 'HAVOC_PROJECT_PACKAGE' ||
    !obj.project ||
    typeof obj.project.id !== 'string' ||
    typeof obj.project.name !== 'string' ||
    !obj.data
  ) {
    throw new Error(
      'Este arquivo não é um pacote válido do Havoc (.havoc).',
    );
  }

  return {
    format: 'HAVOC_PROJECT_PACKAGE',
    version: obj.version === 2 ? 2 : 1,
    serviceId: typeof obj.serviceId === 'string' ? obj.serviceId : obj.project.id,
    syncHeader:
      obj.syncHeader &&
      typeof obj.syncHeader.hostSessionId === 'string' &&
      typeof obj.syncHeader.activeServiceId === 'string'
        ? {
            hostSessionId: obj.syncHeader.hostSessionId,
            activeServiceId: obj.syncHeader.activeServiceId,
            revision: Number(obj.syncHeader.revision ?? 0),
            ...(typeof obj.syncHeader.hostDeviceName === 'string' && obj.syncHeader.hostDeviceName
              ? { hostDeviceName: obj.syncHeader.hostDeviceName }
              : {}),
            ...(typeof obj.syncHeader.driveFolderId === 'string' && obj.syncHeader.driveFolderId
              ? { driveFolderId: obj.syncHeader.driveFolderId }
              : {}),
            ...(typeof obj.syncHeader.driveFolderName === 'string' && obj.syncHeader.driveFolderName
              ? { driveFolderName: obj.syncHeader.driveFolderName }
              : {}),
          }
        : undefined,
    exportedAt: obj.exportedAt ?? new Date().toISOString(),
    appCredit: obj.appCredit ?? 'Havoc',
    project: obj.project,
    data: {
      points: Array.isArray(obj.data.points) ? obj.data.points : [],
      spans: Array.isArray(obj.data.spans) ? obj.data.spans : [],
      fences: Array.isArray(obj.data.fences) ? obj.data.fences : [],
      annotations: Array.isArray(obj.data.annotations) ? obj.data.annotations : [],
      photos: Array.isArray(obj.data.photos) ? obj.data.photos : [],
      tracks: Array.isArray(obj.data.tracks) ? obj.data.tracks : [],
      prunings: Array.isArray(obj.data.prunings) ? obj.data.prunings : [],
      serviceDrops: Array.isArray(obj.data.serviceDrops)
        ? obj.data.serviceDrops
        : [],
      clearances: Array.isArray(obj.data.clearances) ? obj.data.clearances : [],
      chatMessages: Array.isArray(obj.data.chatMessages)
        ? obj.data.chatMessages
        : [],
      manualSketches: Array.isArray(obj.data.manualSketches)
        ? obj.data.manualSketches
        : [],
      vectorDrawings: Array.isArray(obj.data.vectorDrawings)
        ? obj.data.vectorDrawings
        : [],
      technicalSections: Array.isArray(obj.data.technicalSections)
        ? obj.data.technicalSections
        : [],
      highwayOccupations: Array.isArray(obj.data.highwayOccupations)
        ? obj.data.highwayOccupations
        : [],
      transmissionCrossings: Array.isArray(obj.data.transmissionCrossings)
        ? obj.data.transmissionCrossings
        : [],
      cemigBlocks: Array.isArray(obj.data.cemigBlocks)
        ? obj.data.cemigBlocks
        : [],
    },
  };
}

export async function findConflictingProject(
  pkg: HavocProjectPackage,
): Promise<Project | undefined> {
  return db.projects.get(pkg.project.id);
}

async function persistImportedPhotosLocally(
  targetProjectId: string,
  projectName: string,
  incomingPhotos: FieldPhoto[],
): Promise<FieldPhoto[]> {
  const result: FieldPhoto[] = [];
  for (const ph of incomingPhotos) {
    const fileName =
      ph.fileName && ph.fileName.trim()
        ? ph.fileName.trim()
        : buildStandardizedPhotoFileName(ph.watermark?.pointCode || ph.pointId, 'Geral');
    if (ph.dataUrl && ph.dataUrl.startsWith('data:image/')) {
      const stored = await persistPhotoBytesToMediaDir(
        targetProjectId,
        projectName,
        fileName,
        ph.dataUrl,
        ph.id,
      );
      const isNative = Capacitor.isNativePlatform();
      const previewThumb =
        ph.thumbnailDataUrl ||
        (stored.localFileUri && isNative
          ? Capacitor.convertFileSrc(stored.localFileUri)
          : ph.dataUrl);
      result.push({
        ...ph,
        projectId: targetProjectId,
        fileName: stored.fileName,
        relativePath: stored.relativePath,
        localFileUri: stored.localFileUri,
        dataUrl: isNative && stored.localFileUri ? '' : ph.dataUrl,
        thumbnailDataUrl: previewThumb,
      });
    } else {
      result.push({
        ...ph,
        projectId: targetProjectId,
        fileName,
      });
    }
  }
  return result;
}

export async function importHavocPackage(
  pkg: HavocProjectPackage,
  strategy: 'REPLACE' | 'NEW_COPY' = 'NEW_COPY',
  preAllocatedProjectId?: string,
): Promise<Project> {
  const now = new Date().toISOString();

  if (strategy === 'REPLACE') {
    const targetId = pkg.project.id;
    await deleteProjectCascade(targetId);

    const restoredProject: Project = {
      ...pkg.project,
      updatedAt: now,
    };

    const points = pkg.data.points.map((x) => ({ ...x, projectId: targetId }));
    const spans = pkg.data.spans.map((x) => ({ ...x, projectId: targetId }));
    const fences = pkg.data.fences.map((x) => ({ ...x, projectId: targetId }));
    const annotations = pkg.data.annotations.map((x) => ({
      ...x,
      projectId: targetId,
    }));
    const photos = await persistImportedPhotosLocally(
      targetId,
      restoredProject.name,
      pkg.data.photos.map((x) => ({ ...x, projectId: targetId })),
    );
    const tracks = pkg.data.tracks.map((x) => ({ ...x, projectId: targetId }));
    const prunings = pkg.data.prunings.map((x) => ({
      ...x,
      projectId: targetId,
    }));
    const serviceDrops = pkg.data.serviceDrops.map((x) => ({
      ...x,
      projectId: targetId,
    }));
    const clearances = pkg.data.clearances.map((x) => ({
      ...x,
      projectId: targetId,
    }));
    const chatMessages = pkg.data.chatMessages.map((x) => ({
      ...x,
      projectId: targetId,
    }));
    const manualSketches = (pkg.data.manualSketches ?? []).map((x) => ({
      ...x,
      projectId: targetId,
    }));
    const vectorDrawings = (pkg.data.vectorDrawings ?? []).map((x) => ({
      ...x,
      projectId: targetId,
    }));
    const technicalSections = (pkg.data.technicalSections ?? []).map((x) => ({
      ...x,
      projectId: targetId,
    }));
    const highwayOccupations = (pkg.data.highwayOccupations ?? []).map((x) => ({
      ...x,
      projectId: targetId,
    }));
    const transmissionCrossings = (pkg.data.transmissionCrossings ?? []).map(
      (x) => ({
        ...x,
        projectId: targetId,
      }),
    );
    const cemigBlocks = (pkg.data.cemigBlocks ?? []).map((x) => ({
      ...x,
      projectId: targetId,
    }));

    await db.transaction(
      'rw',
      [
        db.projects,
        db.points,
        db.spans,
        db.fences,
        db.croquiAnnotations,
        db.photos,
        db.tracks,
        db.prunings,
        db.serviceDrops,
        db.clearances,
        db.chatMessages,
        db.manualSketches,
        db.vectorDrawings,
        db.technicalSections,
        db.highwayOccupations,
        db.transmissionCrossings,
        db.cemigBlocks,
      ],
      async () => {
        await db.projects.put(restoredProject);
        if (points.length) await db.points.bulkPut(points);
        if (spans.length) await db.spans.bulkPut(spans);
        if (fences.length) await db.fences.bulkPut(fences);
        if (annotations.length) await db.croquiAnnotations.bulkPut(annotations);
        if (photos.length) await db.photos.bulkPut(photos);
        if (tracks.length) await db.tracks.bulkPut(tracks);
        if (prunings.length) await db.prunings.bulkPut(prunings);
        if (serviceDrops.length) await db.serviceDrops.bulkPut(serviceDrops);
        if (clearances.length) await db.clearances.bulkPut(clearances);
        if (chatMessages.length) await db.chatMessages.bulkPut(chatMessages);
        if (manualSketches.length) await db.manualSketches.bulkPut(manualSketches);
        if (vectorDrawings.length) await db.vectorDrawings.bulkPut(vectorDrawings);
        if (technicalSections.length)
          await db.technicalSections.bulkPut(technicalSections);
        if (highwayOccupations.length)
          await db.highwayOccupations.bulkPut(highwayOccupations);
        if (transmissionCrossings.length)
          await db.transmissionCrossings.bulkPut(transmissionCrossings);
        if (cemigBlocks.length) await db.cemigBlocks.bulkPut(cemigBlocks);
      },
    );

    return restoredProject;
  }

  // NEW_COPY: generate fresh projectId and remap all internal references
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const newProjectId = preAllocatedProjectId || `proj-${Date.now()}`;
  const existingSameId = await db.projects.get(pkg.project.id);

  const importedProject: Project = {
    ...pkg.project,
    id: newProjectId,
    name: existingSameId ? `${pkg.project.name} (Importado)` : pkg.project.name,
    createdAt: pkg.project.createdAt || now,
    updatedAt: now,
  };

  const pointIdMap = new Map<string, string>();
  const rawPoints: SurveyPoint[] = pkg.data.points.map((pt, i) => {
    const nextId = `pt-${suffix}-${i}`;
    pointIdMap.set(pt.id, nextId);
    return { ...pt, id: nextId, projectId: newProjectId };
  });

  const spans: NetworkSpan[] = pkg.data.spans.map((sp, i) => ({
    ...sp,
    id: `span-${suffix}-${i}`,
    projectId: newProjectId,
    fromPointId: pointIdMap.get(sp.fromPointId) ?? sp.fromPointId,
    toPointId: pointIdMap.get(sp.toPointId) ?? sp.toPointId,
  }));

  const fences: FenceRecord[] = pkg.data.fences.map((fn, i) => ({
    ...fn,
    id: `fence-${suffix}-${i}`,
    projectId: newProjectId,
    fromPointId: pointIdMap.get(fn.fromPointId) ?? fn.fromPointId,
    toPointId: pointIdMap.get(fn.toPointId) ?? fn.toPointId,
  }));

  const annotations: CroquiAnnotation[] = pkg.data.annotations.map((an, i) => ({
    ...an,
    id: `ann-${suffix}-${i}`,
    projectId: newProjectId,
  }));

  const photoIdMap = new Map<string, string>();
  const remappedPhotos: FieldPhoto[] = pkg.data.photos.map((ph, i) => {
    const nextPhotoId = `ph-${suffix}-${i}`;
    photoIdMap.set(ph.id, nextPhotoId);
    return {
      ...ph,
      id: nextPhotoId,
      projectId: newProjectId,
      pointId: pointIdMap.get(ph.pointId) ?? ph.pointId,
    };
  });
  const photos = await persistImportedPhotosLocally(
    newProjectId,
    importedProject.name,
    remappedPhotos,
  );
  const photoById = new Map(photos.map((p) => [p.id, p]));
  const points: SurveyPoint[] = rawPoints.map((pt) =>
    pt.photos && pt.photos.length > 0
      ? {
          ...pt,
          photos: pt.photos.map((ref) => {
            const mappedId = photoIdMap.get(ref.id) ?? ref.id;
            const materialized = photoById.get(mappedId);
            return {
              ...ref,
              id: mappedId,
              fileName: materialized?.fileName ?? ref.fileName,
              relativePath: materialized?.relativePath ?? ref.relativePath,
              uri: materialized?.localFileUri ?? ref.uri,
              displayUrl: materialized?.thumbnailDataUrl ?? ref.displayUrl,
            };
          }),
        }
      : pt,
  );

  const tracks: GnssTrack[] = pkg.data.tracks.map((tr, i) => ({
    ...tr,
    id: `trk-${suffix}-${i}`,
    projectId: newProjectId,
  }));

  const prunings: PruningRecord[] = pkg.data.prunings.map((pd, i) => ({
    ...pd,
    id: `pd-${suffix}-${i}`,
    projectId: newProjectId,
    pointId: pd.pointId ? pointIdMap.get(pd.pointId) ?? pd.pointId : undefined,
  }));

  const serviceDrops: ServiceDropRecord[] = pkg.data.serviceDrops.map((sd, i) => ({
    ...sd,
    id: `sd-${suffix}-${i}`,
    projectId: newProjectId,
    pointId: pointIdMap.get(sd.pointId) ?? sd.pointId,
  }));

  const clearances: ClearanceRecord[] = pkg.data.clearances.map((cl, i) => {
    const remappedPoles: Record<string, string> = {};
    for (const [role, pid] of Object.entries(cl.linkedPoles)) {
      remappedPoles[role] = pointIdMap.get(pid) ?? pid;
    }
    return {
      ...cl,
      id: `cl-${suffix}-${i}`,
      projectId: newProjectId,
      linkedPoles: remappedPoles,
    };
  });

  const chatMessages: ChatMessage[] = pkg.data.chatMessages.map((m, i) => ({
    ...m,
    id: `msg-${suffix}-${i}`,
    projectId: newProjectId,
  }));

  const manualSketches: ManualSketchRecord[] = (
    pkg.data.manualSketches ?? []
  ).map((sk, i) => ({
    ...sk,
    id: `sk-${suffix}-${i}`,
    projectId: newProjectId,
    linkedPointId: sk.linkedPointId
      ? pointIdMap.get(sk.linkedPointId) ?? sk.linkedPointId
      : undefined,
  }));

  const vectorDrawings: VectorDrawingStroke[] = (
    pkg.data.vectorDrawings ?? []
  ).map((vd, i) => ({
    ...vd,
    id: `vd-${suffix}-${i}`,
    projectId: newProjectId,
  }));

  const technicalSections: TechnicalSectionRecord[] = (
    pkg.data.technicalSections ?? []
  ).map((sec, i) => ({
    ...sec,
    id: `sec-${suffix}-${i}`,
    projectId: newProjectId,
  }));

  const highwayOccupations: HighwayOccupationRecord[] = (
    pkg.data.highwayOccupations ?? []
  ).map((hw, i) => ({
    ...hw,
    id: `hw-${suffix}-${i}`,
    projectId: newProjectId,
    linkedPointIds: hw.linkedPointIds.map((pid) => pointIdMap.get(pid) ?? pid),
  }));

  const transmissionCrossings: TransmissionCrossingRecord[] = (
    pkg.data.transmissionCrossings ?? []
  ).map((lt, i) => ({
    ...lt,
    id: `lt-${suffix}-${i}`,
    projectId: newProjectId,
    linkedPointIds: lt.linkedPointIds.map((pid) => pointIdMap.get(pid) ?? pid),
  }));

  const cemigBlocks: PlacedCemigBlock[] = (pkg.data.cemigBlocks ?? []).map(
    (blk, i) => ({
      ...blk,
      id: `blk-${suffix}-${i}`,
      projectId: newProjectId,
    }),
  );

  await db.transaction(
    'rw',
    [
      db.projects,
      db.points,
      db.spans,
      db.fences,
      db.croquiAnnotations,
      db.photos,
      db.tracks,
      db.prunings,
      db.serviceDrops,
      db.clearances,
      db.chatMessages,
      db.manualSketches,
      db.vectorDrawings,
      db.technicalSections,
      db.highwayOccupations,
      db.transmissionCrossings,
      db.cemigBlocks,
    ],
    async () => {
      await db.projects.put(importedProject);
      if (points.length) await db.points.bulkPut(points);
      if (spans.length) await db.spans.bulkPut(spans);
      if (fences.length) await db.fences.bulkPut(fences);
      if (annotations.length) await db.croquiAnnotations.bulkPut(annotations);
      if (photos.length) await db.photos.bulkPut(photos);
      if (tracks.length) await db.tracks.bulkPut(tracks);
      if (prunings.length) await db.prunings.bulkPut(prunings);
      if (serviceDrops.length) await db.serviceDrops.bulkPut(serviceDrops);
      if (clearances.length) await db.clearances.bulkPut(clearances);
      if (chatMessages.length) await db.chatMessages.bulkPut(chatMessages);
      if (manualSketches.length) await db.manualSketches.bulkPut(manualSketches);
      if (vectorDrawings.length) await db.vectorDrawings.bulkPut(vectorDrawings);
      if (technicalSections.length)
        await db.technicalSections.bulkPut(technicalSections);
      if (highwayOccupations.length)
        await db.highwayOccupations.bulkPut(highwayOccupations);
      if (transmissionCrossings.length)
        await db.transmissionCrossings.bulkPut(transmissionCrossings);
      if (cemigBlocks.length) await db.cemigBlocks.bulkPut(cemigBlocks);
    },
  );

  return importedProject;
}

export interface MergeHavocPackageResult {
  project: Project;
  addedPoints: number;
  updatedPoints: number;
  addedPhotos: number;
  mergedTotalRecords: number;
}

export function mergeCollectionsById<
  T extends { id: string; projectId: string; updatedAt?: string; createdAt?: string },
>(
  localItems: T[],
  incomingItems: T[],
  targetProjectId: string,
): { merged: T[]; added: number; updated: number } {
  const map = new Map<string, T>();
  for (const item of localItems) {
    map.set(item.id, { ...item, projectId: targetProjectId });
  }
  let added = 0;
  let updated = 0;
  for (const inc of incomingItems) {
    const normalized = { ...inc, projectId: targetProjectId };
    const existing = map.get(inc.id);
    if (!existing) {
      map.set(inc.id, normalized);
      added++;
      continue;
    }
    const existingTs = Date.parse(existing.updatedAt || existing.createdAt || '') || 0;
    const incomingTs = Date.parse(inc.updatedAt || inc.createdAt || '') || 0;
    if (incomingTs > existingTs) {
      map.set(inc.id, normalized);
      updated++;
    }
  }
  return { merged: Array.from(map.values()), added, updated };
}

/**
 * Mescla e preserva caminhos locais/URIs de fotos de podas já baixadas no dispositivo
 * quando recebe atualização leve (sem Base64) via Wi-Fi Sync.
 */
export function preserveLocalPruningMedia(
  localPruning: PruningRecord | undefined,
  incomingPruning: PruningRecord,
  targetProjectId: string,
): PruningRecord {
  const localPhotos = localPruning ? getPruningPhotos(localPruning) : [];
  const incomingPhotos = getPruningPhotos(incomingPruning);
  const localById = new Map(localPhotos.map((p) => [p.id, p]));
  const localByRel = new Map(
    localPhotos
      .filter((p) => Boolean(p.relativePath))
      .map((p) => [p.relativePath!, p]),
  );

  const mergedById = new Map<string, NonNullable<PruningRecord['photos']>[number]>();
  for (const ph of localPhotos) {
    mergedById.set(ph.id, { ...ph, projectId: ph.projectId || targetProjectId });
  }
  for (const ph of incomingPhotos) {
    const localMatch =
      localById.get(ph.id) ||
      (ph.relativePath ? localByRel.get(ph.relativePath) : undefined);
    const hasIncomingBytes = Boolean(ph.dataUrl || ph.localFileUri);
    const localFileUri = ph.localFileUri ?? localMatch?.localFileUri;
    const relativePath = ph.relativePath ?? localMatch?.relativePath;
    const fileName = ph.fileName ?? localMatch?.fileName;
    const displayUrl =
      ph.displayUrl ||
      localMatch?.displayUrl ||
      (localFileUri && Capacitor.isNativePlatform()
        ? Capacitor.convertFileSrc(localFileUri)
        : undefined);
    mergedById.set(ph.id, {
      ...ph,
      projectId: ph.projectId || targetProjectId,
      dataUrl: hasIncomingBytes ? ph.dataUrl : localMatch?.dataUrl || '',
      thumbnailDataUrl:
        ph.thumbnailDataUrl ||
        localMatch?.thumbnailDataUrl ||
        (localFileUri && Capacitor.isNativePlatform() ? displayUrl : undefined),
      localFileUri,
      relativePath,
      fileName,
      displayUrl,
    });
  }

  const mergedPhotos = Array.from(mergedById.values());
  const first = mergedPhotos[0];
  return {
    ...incomingPruning,
    projectId: targetProjectId,
    photos: mergedPhotos.length > 0 ? mergedPhotos : incomingPruning.photos,
    photoFileName: first?.fileName ?? incomingPruning.photoFileName ?? localPruning?.photoFileName,
    photoRelativePath:
      first?.relativePath ?? incomingPruning.photoRelativePath ?? localPruning?.photoRelativePath,
    photoLocalFileUri:
      first?.localFileUri ?? incomingPruning.photoLocalFileUri ?? localPruning?.photoLocalFileUri,
    photoDataUrl:
      first?.dataUrl || incomingPruning.photoDataUrl || localPruning?.photoDataUrl,
    photoThumbnailDataUrl:
      first?.thumbnailDataUrl ||
      incomingPruning.photoThumbnailDataUrl ||
      localPruning?.photoThumbnailDataUrl,
  };
}

/**
 * Grava/substitui um serviço completo enviado pelo Host sob seu `serviceId` (`pkg.project.id`),
 * mantendo total isolamento (nunca mesclando com arrays de outro serviço) e preservando
 * mídias já baixadas localmente para o mesmo `photo.id`.
 */
export async function upsertServiceFromHostPackage(
  pkg: HavocProjectPackage,
  options?: { hostDeviceName?: string },
): Promise<string> {
  const hostServiceId = pkg.project.id;
  if (!hostServiceId) {
    throw new Error('Pacote do Host sem serviceId válido.');
  }
  const now = new Date().toISOString();
  const resolvedDriveFolderId =
    pkg.syncHeader?.driveFolderId || pkg.project.driveFolderId;
  const resolvedDriveFolderName = pkg.syncHeader?.driveFolderName;
  const resolvedHostName =
    options?.hostDeviceName ||
    pkg.syncHeader?.hostDeviceName ||
    pkg.project.sharedWithHostName ||
    pkg.project.originDeviceName ||
    'Host';

  const hostProject: Project = {
    ...pkg.project,
    id: hostServiceId,
    driveFolderId: resolvedDriveFolderId ?? pkg.project.driveFolderId,
    originDeviceName: pkg.project.originDeviceName || resolvedHostName,
    isSharedSession: true,
    sharedWithHostName: resolvedHostName,
    syncRole: 'client',
    updatedAt: pkg.project.updatedAt || now,
  };

  const existingPhotos = await db.photos
    .where('projectId')
    .equals(hostServiceId)
    .toArray();
  const existingPhotosById = new Map(existingPhotos.map((p) => [p.id, p]));

  const existingPrunings = await db.prunings
    .where('projectId')
    .equals(hostServiceId)
    .toArray();
  const existingPruningsById = new Map(existingPrunings.map((pd) => [pd.id, pd]));

  const points = (pkg.data.points ?? []).map((x) => ({ ...x, projectId: hostServiceId }));
  const spans = (pkg.data.spans ?? []).map((x) => ({ ...x, projectId: hostServiceId }));
  const fences = (pkg.data.fences ?? []).map((x) => ({ ...x, projectId: hostServiceId }));
  const annotations = (pkg.data.annotations ?? []).map((x) => ({
    ...x,
    projectId: hostServiceId,
  }));
  const photosPrepped: FieldPhoto[] = (pkg.data.photos ?? []).map((ph) => {
    const localPh = existingPhotosById.get(ph.id);
    if (!ph.dataUrl && localPh) {
      return {
        ...ph,
        projectId: hostServiceId,
        dataUrl: localPh.dataUrl,
        thumbnailDataUrl: localPh.thumbnailDataUrl || localPh.dataUrl,
        localFileUri: localPh.localFileUri,
        relativePath: ph.relativePath ?? localPh.relativePath,
        fileName: ph.fileName ?? localPh.fileName,
      };
    }
    return { ...ph, projectId: hostServiceId };
  });
  const photos = await persistImportedPhotosLocally(
    hostServiceId,
    hostProject.name,
    photosPrepped,
  );
  const tracks = (pkg.data.tracks ?? []).map((x) => ({ ...x, projectId: hostServiceId }));
  const prunings = (pkg.data.prunings ?? []).map((pd) =>
    preserveLocalPruningMedia(
      existingPruningsById.get(pd.id),
      { ...pd, projectId: hostServiceId },
      hostServiceId,
    ),
  );
  const serviceDrops = (pkg.data.serviceDrops ?? []).map((x) => ({
    ...x,
    projectId: hostServiceId,
  }));
  const clearances = (pkg.data.clearances ?? []).map((x) => ({
    ...x,
    projectId: hostServiceId,
  }));
  const chatMessages = (pkg.data.chatMessages ?? []).map((x) => ({
    ...x,
    projectId: hostServiceId,
  }));
  const manualSketches = (pkg.data.manualSketches ?? []).map((x) => ({
    ...x,
    projectId: hostServiceId,
  }));
  const vectorDrawings = (pkg.data.vectorDrawings ?? []).map((x) => ({
    ...x,
    projectId: hostServiceId,
  }));
  const technicalSections = (pkg.data.technicalSections ?? []).map((x) => ({
    ...x,
    projectId: hostServiceId,
  }));
  const highwayOccupations = (pkg.data.highwayOccupations ?? []).map((x) => ({
    ...x,
    projectId: hostServiceId,
  }));
  const transmissionCrossings = (pkg.data.transmissionCrossings ?? []).map((x) => ({
    ...x,
    projectId: hostServiceId,
  }));
  const cemigBlocks = (pkg.data.cemigBlocks ?? []).map((x) => ({
    ...x,
    projectId: hostServiceId,
  }));

  await db.transaction(
    'rw',
    [
      db.projects,
      db.points,
      db.spans,
      db.fences,
      db.croquiAnnotations,
      db.photos,
      db.tracks,
      db.prunings,
      db.serviceDrops,
      db.clearances,
      db.chatMessages,
      db.manualSketches,
      db.vectorDrawings,
      db.technicalSections,
      db.highwayOccupations,
      db.transmissionCrossings,
      db.cemigBlocks,
    ],
    async () => {
      await Promise.all([
        db.points.where('projectId').equals(hostServiceId).delete(),
        db.spans.where('projectId').equals(hostServiceId).delete(),
        db.fences.where('projectId').equals(hostServiceId).delete(),
        db.croquiAnnotations.where('projectId').equals(hostServiceId).delete(),
        db.photos.where('projectId').equals(hostServiceId).delete(),
        db.tracks.where('projectId').equals(hostServiceId).delete(),
        db.prunings.where('projectId').equals(hostServiceId).delete(),
        db.serviceDrops.where('projectId').equals(hostServiceId).delete(),
        db.clearances.where('projectId').equals(hostServiceId).delete(),
        db.chatMessages.where('projectId').equals(hostServiceId).delete(),
        db.manualSketches.where('projectId').equals(hostServiceId).delete(),
        db.vectorDrawings.where('projectId').equals(hostServiceId).delete(),
        db.technicalSections.where('projectId').equals(hostServiceId).delete(),
        db.highwayOccupations.where('projectId').equals(hostServiceId).delete(),
        db.transmissionCrossings.where('projectId').equals(hostServiceId).delete(),
        db.cemigBlocks.where('projectId').equals(hostServiceId).delete(),
      ]);
      await db.projects.put(hostProject);
      if (points.length) await db.points.bulkPut(points);
      if (spans.length) await db.spans.bulkPut(spans);
      if (fences.length) await db.fences.bulkPut(fences);
      if (annotations.length) await db.croquiAnnotations.bulkPut(annotations);
      if (photos.length) await db.photos.bulkPut(photos);
      if (tracks.length) await db.tracks.bulkPut(tracks);
      if (prunings.length) await db.prunings.bulkPut(prunings);
      if (serviceDrops.length) await db.serviceDrops.bulkPut(serviceDrops);
      if (clearances.length) await db.clearances.bulkPut(clearances);
      if (chatMessages.length) await db.chatMessages.bulkPut(chatMessages);
      if (manualSketches.length) await db.manualSketches.bulkPut(manualSketches);
      if (vectorDrawings.length) await db.vectorDrawings.bulkPut(vectorDrawings);
      if (technicalSections.length)
        await db.technicalSections.bulkPut(technicalSections);
      if (highwayOccupations.length)
        await db.highwayOccupations.bulkPut(highwayOccupations);
      if (transmissionCrossings.length)
        await db.transmissionCrossings.bulkPut(transmissionCrossings);
      if (cemigBlocks.length) await db.cemigBlocks.bulkPut(cemigBlocks);
    },
  );

  persistIsolatedServiceSnapshot(hostProject, {
    points,
    spans,
    fences,
    annotations,
    photos,
    tracks,
    prunings,
    serviceDrops,
    clearances,
    chatMessages,
    manualSketches,
    vectorDrawings,
    technicalSections,
    highwayOccupations,
    transmissionCrossings,
    cemigBlocks,
  });

  if (resolvedDriveFolderId || resolvedDriveFolderName) {
    try {
      const existingMeta = await db.driveSyncMeta.get(hostServiceId);
      await db.driveSyncMeta.put({
        projectId: hostServiceId,
        baseVersion: existingMeta?.baseVersion ?? 0,
        remoteVersion: existingMeta?.remoteVersion,
        lastSyncedAt: existingMeta?.lastSyncedAt,
        lastRemoteUpdatedAt: existingMeta?.lastRemoteUpdatedAt,
        lastRemoteDevice: existingMeta?.lastRemoteDevice,
        lastSyncStatus: existingMeta?.lastSyncStatus ?? 'LOCAL_ONLY',
        localDirty: false,
        cachedLocally: true,
        driveFolderId: resolvedDriveFolderId ?? existingMeta?.driveFolderId,
        driveDataFileId: existingMeta?.driveDataFileId,
        driveMidiasFolderId: existingMeta?.driveMidiasFolderId,
        driveExportacoesFolderId: existingMeta?.driveExportacoesFolderId,
        driveFolderName: resolvedDriveFolderName ?? existingMeta?.driveFolderName,
        uploadedMediaNames: existingMeta?.uploadedMediaNames,
        uploadedMediaFileIds: existingMeta?.uploadedMediaFileIds,
        pendingMediaNames: existingMeta?.pendingMediaNames,
        updatedAt: now,
      });
    } catch {
      // Non-fatal metadata link preservation
    }
  }

  return hostServiceId;
}

/**
 * Mescla um pacote `.havoc` recebido (via Wi-Fi Local ou Quick Share / Bluetooth)
 * no projeto ativo sem duplicar pontos já existentes, resolvendo conflitos por `id` e `updatedAt`.
 */
export async function mergeHavocPackage(
  targetProjectId: string,
  pkg: HavocProjectPackage,
  options?: { strictServiceId?: boolean; preserveClientRole?: boolean; hostDeviceName?: string },
): Promise<MergeHavocPackageResult> {
  if (options?.strictServiceId && pkg.project.id !== targetProjectId) {
    throw new Error(
      `CROSS_SERVICE_REJECTED: serviço recebido (${pkg.project.id}) difere do serviço ativo (${targetProjectId}).`,
    );
  }
  const localProject = await db.projects.get(targetProjectId);
  if (!localProject) {
    throw new Error('Projeto ativo não encontrado para mesclagem.');
  }
  const localData = await loadIsolatedProjectData(targetProjectId);
  const now = new Date().toISOString();

  const ptsRes = mergeCollectionsById(localData.points, pkg.data.points, targetProjectId);
  const spansRes = mergeCollectionsById(localData.spans, pkg.data.spans, targetProjectId);
  const fencesRes = mergeCollectionsById(
    localData.fences ?? [],
    pkg.data.fences ?? [],
    targetProjectId,
  );
  const annRes = mergeCollectionsById(
    localData.annotations,
    pkg.data.annotations,
    targetProjectId,
  );
  const localPhotosById = new Map(localData.photos.map((p) => [p.id, p]));
  const incomingWithData = await persistImportedPhotosLocally(
    targetProjectId,
    localProject.name,
    pkg.data.photos.map((ph) => ({ ...ph, projectId: targetProjectId })),
  );
  const incomingPhotosPreserved: FieldPhoto[] = incomingWithData.map((ph) => {
    const existing = localPhotosById.get(ph.id);
    if (!ph.dataUrl && !ph.localFileUri && existing) {
      return {
        ...ph,
        dataUrl: existing.dataUrl,
        thumbnailDataUrl: existing.thumbnailDataUrl || existing.dataUrl,
        localFileUri: existing.localFileUri,
        relativePath: ph.relativePath ?? existing.relativePath,
        fileName: ph.fileName ?? existing.fileName,
      };
    }
    return ph;
  });
  const photosRes = mergeCollectionsById(
    localData.photos,
    incomingPhotosPreserved,
    targetProjectId,
  );
  const tracksRes = mergeCollectionsById(localData.tracks, pkg.data.tracks, targetProjectId);
  const localPruningsById = new Map(localData.prunings.map((p) => [p.id, p]));
  const incomingPruningsPreserved = (pkg.data.prunings ?? []).map((pd) =>
    preserveLocalPruningMedia(
      localPruningsById.get(pd.id),
      { ...pd, projectId: targetProjectId },
      targetProjectId,
    ),
  );
  const prunResRaw = mergeCollectionsById(
    localData.prunings,
    incomingPruningsPreserved,
    targetProjectId,
  );
  const prunRes = {
    ...prunResRaw,
    merged: prunResRaw.merged.map((pd) =>
      preserveLocalPruningMedia(localPruningsById.get(pd.id), pd, targetProjectId),
    ),
  };
  const sdRes = mergeCollectionsById(
    localData.serviceDrops,
    pkg.data.serviceDrops,
    targetProjectId,
  );
  const clRes = mergeCollectionsById(
    localData.clearances,
    pkg.data.clearances,
    targetProjectId,
  );
  const chatRes = mergeCollectionsById(
    localData.chatMessages,
    pkg.data.chatMessages,
    targetProjectId,
  );
  const sketchRes = mergeCollectionsById(
    localData.manualSketches ?? [],
    pkg.data.manualSketches ?? [],
    targetProjectId,
  );
  const drawRes = mergeCollectionsById(
    localData.vectorDrawings ?? [],
    pkg.data.vectorDrawings ?? [],
    targetProjectId,
  );
  const secRes = mergeCollectionsById(
    localData.technicalSections ?? [],
    pkg.data.technicalSections ?? [],
    targetProjectId,
  );
  const hwRes = mergeCollectionsById(
    localData.highwayOccupations ?? [],
    pkg.data.highwayOccupations ?? [],
    targetProjectId,
  );
  const ltRes = mergeCollectionsById(
    localData.transmissionCrossings ?? [],
    pkg.data.transmissionCrossings ?? [],
    targetProjectId,
  );
  const blkRes = mergeCollectionsById(
    localData.cemigBlocks ?? [],
    pkg.data.cemigBlocks ?? [],
    targetProjectId,
  );

  const mergedLabelOffsets = {
    ...(localProject.croquiSettings?.labelOffsets ?? {}),
    ...(pkg.project.croquiSettings?.labelOffsets ?? {}),
  };

  const mergedCroquiSettings = {
    basemapMode: 'SATELLITE' as const,
    satOpacity: 0.78,
    showGrid: true,
    showPrunings: true,
    showClearances: true,
    ...(localProject.croquiSettings ?? {}),
    ...(pkg.project.croquiSettings ?? {}),
    labelOffsets: mergedLabelOffsets,
  };

  const resolvedDriveFolderId =
    pkg.syncHeader?.driveFolderId || pkg.project.driveFolderId || localProject.driveFolderId;
  const resolvedDriveFolderName = pkg.syncHeader?.driveFolderName;
  const resolvedHostName =
    options?.hostDeviceName ||
    pkg.syncHeader?.hostDeviceName ||
    pkg.project.sharedWithHostName ||
    localProject.sharedWithHostName ||
    pkg.project.originDeviceName ||
    'Host';

  const mergedProject: Project = {
    ...localProject,
    driveFolderId: resolvedDriveFolderId,
    ...(options?.preserveClientRole
      ? {
          originDeviceName:
            localProject.originDeviceName || pkg.project.originDeviceName || resolvedHostName,
          isSharedSession: true,
          sharedWithHostName: resolvedHostName,
          syncRole: 'client' as const,
        }
      : {}),
    croquiSettings: mergedCroquiSettings,
    updatedAt: now,
  };

  if (options?.preserveClientRole && (resolvedDriveFolderId || resolvedDriveFolderName)) {
    try {
      const existingMeta = await db.driveSyncMeta.get(targetProjectId);
      await db.driveSyncMeta.put({
        projectId: targetProjectId,
        baseVersion: existingMeta?.baseVersion ?? 0,
        remoteVersion: existingMeta?.remoteVersion,
        lastSyncedAt: existingMeta?.lastSyncedAt,
        lastRemoteUpdatedAt: existingMeta?.lastRemoteUpdatedAt,
        lastRemoteDevice: existingMeta?.lastRemoteDevice,
        lastSyncStatus: existingMeta?.lastSyncStatus ?? 'LOCAL_ONLY',
        localDirty: false,
        cachedLocally: true,
        driveFolderId: resolvedDriveFolderId ?? existingMeta?.driveFolderId,
        driveDataFileId: existingMeta?.driveDataFileId,
        driveMidiasFolderId: existingMeta?.driveMidiasFolderId,
        driveExportacoesFolderId: existingMeta?.driveExportacoesFolderId,
        driveFolderName: resolvedDriveFolderName ?? existingMeta?.driveFolderName,
        uploadedMediaNames: existingMeta?.uploadedMediaNames,
        uploadedMediaFileIds: existingMeta?.uploadedMediaFileIds,
        pendingMediaNames: existingMeta?.pendingMediaNames,
        updatedAt: now,
      });
    } catch {
      // Non-fatal metadata link preservation
    }
  }

  await db.transaction(
    'rw',
    [
      db.projects,
      db.points,
      db.spans,
      db.fences,
      db.croquiAnnotations,
      db.photos,
      db.tracks,
      db.prunings,
      db.serviceDrops,
      db.clearances,
      db.chatMessages,
      db.manualSketches,
      db.vectorDrawings,
      db.technicalSections,
      db.highwayOccupations,
      db.transmissionCrossings,
      db.cemigBlocks,
    ],
    async () => {
      await db.projects.put(mergedProject);
      if (ptsRes.merged.length) await db.points.bulkPut(ptsRes.merged);
      if (spansRes.merged.length) await db.spans.bulkPut(spansRes.merged);
      if (fencesRes.merged.length) await db.fences.bulkPut(fencesRes.merged);
      if (annRes.merged.length) await db.croquiAnnotations.bulkPut(annRes.merged);
      if (photosRes.merged.length) await db.photos.bulkPut(photosRes.merged);
      if (tracksRes.merged.length) await db.tracks.bulkPut(tracksRes.merged);
      if (prunRes.merged.length) await db.prunings.bulkPut(prunRes.merged);
      if (sdRes.merged.length) await db.serviceDrops.bulkPut(sdRes.merged);
      if (clRes.merged.length) await db.clearances.bulkPut(clRes.merged);
      if (chatRes.merged.length) await db.chatMessages.bulkPut(chatRes.merged);
      if (sketchRes.merged.length) await db.manualSketches.bulkPut(sketchRes.merged);
      if (drawRes.merged.length) await db.vectorDrawings.bulkPut(drawRes.merged);
      if (secRes.merged.length) await db.technicalSections.bulkPut(secRes.merged);
      if (hwRes.merged.length) await db.highwayOccupations.bulkPut(hwRes.merged);
      if (ltRes.merged.length) await db.transmissionCrossings.bulkPut(ltRes.merged);
      if (blkRes.merged.length) await db.cemigBlocks.bulkPut(blkRes.merged);
    },
  );

  const mergedTotalRecords =
    ptsRes.merged.length +
    spansRes.merged.length +
    fencesRes.merged.length +
    photosRes.merged.length +
    drawRes.merged.length +
    blkRes.merged.length;

  return {
    project: mergedProject,
    addedPoints: ptsRes.added,
    updatedPoints: ptsRes.updated,
    addedPhotos: photosRes.added,
    mergedTotalRecords,
  };
}

// ============================================================================
// Pacote .havoc Completo em ZIP (manifest.json + dados.json + fotos/*)
// ============================================================================

function uint8ArrayToCleanBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(''));
}

export function cleanBase64ToUint8Array(raw: string): Uint8Array {
  const trimmed = raw.trim();
  const commaIdx = trimmed.indexOf(',');
  const cleaned = (
    commaIdx >= 0 && trimmed.slice(0, commaIdx).includes(';base64')
      ? trimmed.slice(commaIdx + 1)
      : trimmed
  ).replace(/\s+/g, '');
  const binary = atob(cleaned);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Grava `Uint8Array` no Filesystem do Capacitor em fatias múltiplas exatas de 3 bytes
 * (786.432 bytes), sem `Encoding.UTF8`, aguardando cada `appendFile` em sequência.
 */
export async function writeUint8ArrayInChunksToFilesystem(
  path: string,
  directory: Directory,
  bytes: Uint8Array,
  options?: { cleanBeforeWrite?: boolean; recursive?: boolean },
): Promise<string> {
  if (options?.cleanBeforeWrite) {
    await Filesystem.deleteFile({ path, directory }).catch(() => {});
  }
  if (bytes.byteLength === 0) {
    const res = await Filesystem.writeFile({
      path,
      data: '',
      directory,
      recursive: options?.recursive,
    });
    return res.uri;
  }

  let firstUri = '';
  for (let offset = 0; offset < bytes.byteLength; offset += HAVOC_BINARY_CHUNK_BYTES) {
    const end = Math.min(offset + HAVOC_BINARY_CHUNK_BYTES, bytes.byteLength);
    const chunkBase64 = uint8ArrayToCleanBase64(bytes.subarray(offset, end));
    if (offset === 0) {
      const res = await Filesystem.writeFile({
        path,
        data: chunkBase64,
        directory,
        recursive: options?.recursive,
      });
      firstUri = res.uri;
    } else {
      await Filesystem.appendFile({
        path,
        data: chunkBase64,
        directory,
      });
    }
  }
  return firstUri;
}

async function readPhotoBytesOneByOne(photo: {
  id: string;
  dataUrl?: string;
  relativePath?: string;
  localFileUri?: string;
  fileName?: string;
  projectId?: string;
}): Promise<Uint8Array | null> {
  if (photo.dataUrl && photo.dataUrl.startsWith('data:image/')) {
    try {
      return cleanBase64ToUint8Array(photo.dataUrl);
    } catch {
      return null;
    }
  }
  const diskUrl = await readPhotoDataUrlFromDisk(photo);
  if (!diskUrl) return null;
  try {
    return cleanBase64ToUint8Array(diskUrl);
  } catch {
    return null;
  }
}

function sanitizeArchivePhotoFileName(raw: string, fallbackId: string): string {
  const base = (raw || '').split(/[\\/]/).pop() || '';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  if (cleaned) {
    return /\.(jpe?g|png|webp)$/i.test(cleaned) ? cleaned : `${cleaned}.jpg`;
  }
  const safeId = (fallbackId || 'foto').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safeId}.jpg`;
}

export async function exportProjectToHavocArchive(projectId: string): Promise<{
  filename: string;
  bytes: Uint8Array;
  manifest: HavocArchiveManifest;
  pkg: HavocProjectPackage;
}> {
  const project = await db.projects.get(projectId);
  if (!project) {
    throw new Error('Serviço não encontrado para exportação.');
  }
  const data = await loadIsolatedProjectData(projectId);
  const zip = new JSZip();
  const usedNames = new Set<string>();
  const photoEntries: string[] = [];

  const allocateArchivePhotoPath = (
    preferredName: string,
    fallbackId: string,
    prefix = '',
  ): string => {
    const baseName = sanitizeArchivePhotoFileName(preferredName, fallbackId);
    const prefixed = prefix && !baseName.toLowerCase().startsWith(prefix.toLowerCase())
      ? `${prefix}${baseName}`
      : baseName;
    let candidate = prefixed;
    let counter = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      const dotIdx = prefixed.lastIndexOf('.');
      if (dotIdx > 0) {
        candidate = `${prefixed.slice(0, dotIdx)}_${counter}${prefixed.slice(dotIdx)}`;
      } else {
        candidate = `${prefixed}_${counter}.jpg`;
      }
      counter++;
    }
    usedNames.add(candidate.toLowerCase());
    return `fotos/${candidate}`;
  };

  let pointPhotosCount = 0;
  const archivedPointPhotoIds = new Set<string>();
  const cleanPhotos: FieldPhoto[] = [];

  for (const ph of data.photos) {
    const bytes = await readPhotoBytesOneByOne(ph);
    if (bytes && bytes.byteLength > 0) {
      const archivePath = allocateArchivePhotoPath(
        ph.fileName || '',
        ph.id,
      );
      zip.file(archivePath, bytes, { compression: 'STORE' });
      photoEntries.push(archivePath);
      pointPhotosCount++;
      archivedPointPhotoIds.add(ph.id);
      const archivedPh: FieldPhoto & { archivePath?: string } = {
        ...ph,
        dataUrl: '',
        thumbnailDataUrl: '',
        localFileUri: undefined,
        archivePath,
      };
      cleanPhotos.push(archivedPh);
    } else {
      cleanPhotos.push(ph);
    }
  }

  const cleanPoints: SurveyPoint[] = data.points.map((pt) =>
    pt.photos && pt.photos.length > 0
      ? {
          ...pt,
          photos: pt.photos.map((ref) =>
            archivedPointPhotoIds.has(ref.id)
              ? {
                  ...ref,
                  uri: undefined,
                  displayUrl: undefined,
                }
              : ref,
          ),
        }
      : pt,
  );

  let pruningPhotosCount = 0;
  const cleanPrunings: PruningRecord[] = [];
  for (const pd of data.prunings) {
    const rawList = getPruningPhotos(pd);
    const nextList: NonNullable<PruningRecord['photos']> = [];
    let anyArchived = false;
    for (const ph of rawList) {
      const bytes = await readPhotoBytesOneByOne({
        id: ph.id,
        dataUrl: ph.dataUrl,
        relativePath: ph.relativePath,
        localFileUri: ph.localFileUri,
        fileName: ph.fileName,
        projectId: ph.projectId || pd.projectId || projectId,
      });
      if (bytes && bytes.byteLength > 0) {
        const archivePath = allocateArchivePhotoPath(
          ph.fileName || `${pd.code || 'PODA'}_${ph.id}.jpg`,
          ph.id,
          'poda_',
        );
        zip.file(archivePath, bytes, { compression: 'STORE' });
        photoEntries.push(archivePath);
        pruningPhotosCount++;
        anyArchived = true;
        const lightItem = {
          ...ph,
          dataUrl: '',
          thumbnailDataUrl: undefined,
          localFileUri: undefined,
          displayUrl: undefined,
          archivePath,
        };
        nextList.push(lightItem);
      } else {
        nextList.push(ph);
      }
    }

    cleanPrunings.push({
      ...pd,
      photos: nextList.length > 0 ? nextList : pd.photos,
      photoDataUrl: anyArchived ? undefined : pd.photoDataUrl,
      photoThumbnailDataUrl: anyArchived ? undefined : pd.photoThumbnailDataUrl,
      photoLocalFileUri: anyArchived ? undefined : pd.photoLocalFileUri,
    });
  }

  const dadosPkg: HavocProjectPackage = {
    ...buildHavocPackageObject(project, {
      ...data,
      points: cleanPoints,
      photos: cleanPhotos,
      prunings: cleanPrunings,
    }),
    version: 2,
  };

  const manifest: HavocArchiveManifest = {
    format: 'HAVOC_ARCHIVE_ZIP',
    version: 2,
    serviceId: project.id,
    serviceName: project.name,
    exportedAt: dadosPkg.exportedAt,
    counts: {
      points: cleanPoints.length,
      spans: data.spans.length,
      fences: (data.fences ?? []).length,
      prunings: cleanPrunings.length,
      photos: pointPhotosCount + pruningPhotosCount,
      pointPhotos: pointPhotosCount,
      pruningPhotos: pruningPhotosCount,
    },
    files: {
      data: 'dados.json',
      photosDir: 'fotos/',
      photoEntries,
    },
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2), {
    compression: 'DEFLATE',
  });
  zip.file('dados.json', JSON.stringify(dadosPkg), {
    compression: 'DEFLATE',
  });

  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'STORE',
  });
  const filename = buildServiceExportFilename(project.name, '', 'havoc');
  return { filename, bytes, manifest, pkg: dadosPkg };
}

export async function exportAndShareHavocArchive(projectId: string): Promise<{
  filename: string;
  manifest: HavocArchiveManifest;
  savedPath: string;
}> {
  const { filename, bytes, manifest } = await exportProjectToHavocArchive(projectId);
  const safeFileName = (filename || 'servico.havoc').replace(/[\\/]+/g, '_');

  const notifyArchiveExported = () => {
    const copyForDrive = new Uint8Array(bytes.byteLength);
    copyForDrive.set(bytes);
    notifyExportedArtifact({
      projectId,
      projectName: manifest.serviceName,
      filename: safeFileName,
      blob: new Blob([copyForDrive], { type: 'application/octet-stream' }),
      mimeType: 'application/octet-stream',
    });
  };

  if (Capacitor.isNativePlatform()) {
    await Filesystem.deleteFile({
      path: safeFileName,
      directory: Directory.Cache,
    }).catch(() => {});

    const fallbackUri = await writeUint8ArrayInChunksToFilesystem(
      safeFileName,
      Directory.Cache,
      bytes,
      { cleanBeforeWrite: false },
    );

    const stat = await Filesystem.stat({
      path: safeFileName,
      directory: Directory.Cache,
    });
    if (!stat || typeof stat.size !== 'number' || stat.size <= 0) {
      throw new Error(
        `Falha ao validar pacote ${safeFileName} no cache (tamanho 0).`,
      );
    }

    const { uri } = await Filesystem.getUri({
      path: safeFileName,
      directory: Directory.Cache,
    }).catch(() => ({ uri: fallbackUri }));

    try {
      await Share.share({
        title: safeFileName,
        url: uri,
        files: [uri],
        dialogTitle: `Compartilhar Pacote Havoc (${safeFileName})`,
        mimeType: 'application/octet-stream',
      } as ShareOptions & { mimeType?: string });
    } catch {
      // Usuário cancelou ou fechou a folha de compartilhamento; arquivo já validado no Cache
    }

    notifyArchiveExported();
    return {
      filename: safeFileName,
      manifest,
      savedPath: `Cache/${safeFileName}`,
    };
  }

  if (isElectronDesktop()) {
    const res = await saveFileNativeDesktop({
      filename: safeFileName,
      content: uint8ArrayToCleanBase64(bytes),
      isBase64: true,
      dialogTitle: `Exportar Pacote Havoc (${safeFileName})`,
      filters: [{ name: 'Pacote Havoc (.havoc)', extensions: ['havoc'] }],
      revealInFolder: true,
    });
    notifyArchiveExported();
    return {
      filename: safeFileName,
      manifest,
      savedPath: res.filePath || safeFileName,
    };
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'application/octet-stream' });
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
    filename: safeFileName,
    manifest,
    savedPath: safeFileName,
  };
}

export async function inspectHavocArchiveBytes(
  bytes: Uint8Array,
): Promise<InspectedHavocArchive> {
  const isZipMagic =
    bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;

  if (isZipMagic) {
    const zip = await JSZip.loadAsync(bytes);
    const dataFile = zip.file('dados.json');
    if (!dataFile) {
      throw new Error(
        'Arquivo .havoc inválido: dados.json ausente no pacote.',
      );
    }
    const dadosText = await dataFile.async('string');
    const pkg = parseHavocPackageText(dadosText);

    let manifest: HavocArchiveManifest | undefined;
    const manifestFile = zip.file('manifest.json');
    if (manifestFile) {
      try {
        manifest = JSON.parse(
          await manifestFile.async('string'),
        ) as HavocArchiveManifest;
      } catch {
        manifest = undefined;
      }
    }
    return { pkg, manifest, zip, isZipArchive: true };
  }

  const text = new TextDecoder().decode(bytes);
  const pkg = parseHavocPackageText(text);
  return { pkg, isZipArchive: false };
}

export async function inspectHavocFile(
  file: File,
): Promise<InspectedHavocArchive> {
  const buffer = await file.arrayBuffer();
  return inspectHavocArchiveBytes(new Uint8Array(buffer));
}

async function extractSingleZipPhotoToDataDir(
  zip: JSZip,
  archivePath: string,
  targetRelativePath: string,
  photoIdForDesktop: string,
): Promise<{
  localFileUri?: string;
  relativePath: string;
  dataUrl?: string;
  displayUrl?: string;
  savedCounted: boolean;
  skippedExisting: boolean;
} | null> {
  const entry = zip.file(archivePath);
  if (!entry) return null;

  if (Capacitor.isNativePlatform()) {
    try {
      const existing = await Filesystem.stat({
        path: targetRelativePath,
        directory: Directory.Data,
      });
      if (existing && typeof existing.size === 'number' && existing.size > 0) {
        const { uri } = await Filesystem.getUri({
          path: targetRelativePath,
          directory: Directory.Data,
        });
        return {
          localFileUri: uri,
          relativePath: targetRelativePath,
          displayUrl: Capacitor.convertFileSrc(uri),
          savedCounted: true,
          skippedExisting: true,
        };
      }
    } catch {
      // Ainda não existe; prosseguir com escrita
    }

    let photoBytes: Uint8Array | null = await entry.async('uint8array');
    const parentIdx = targetRelativePath.lastIndexOf('/');
    if (parentIdx > 0) {
      await Filesystem.mkdir({
        path: targetRelativePath.slice(0, parentIdx),
        directory: Directory.Data,
        recursive: true,
      }).catch(() => {});
    }
    const writtenUri = await writeUint8ArrayInChunksToFilesystem(
      targetRelativePath,
      Directory.Data,
      photoBytes,
      { cleanBeforeWrite: false, recursive: true },
    );
    photoBytes = null;
    return {
      localFileUri: writtenUri,
      relativePath: targetRelativePath,
      displayUrl: Capacitor.convertFileSrc(writtenUri),
      savedCounted: true,
      skippedExisting: false,
    };
  }

  let photoBytes: Uint8Array | null = await entry.async('uint8array');
  const dataUrl = `data:image/jpeg;base64,${uint8ArrayToCleanBase64(photoBytes)}`;
  photoBytes = null;

  if (isElectronDesktop()) {
    const uri = await persistPhotoToDesktopStorage(photoIdForDesktop, dataUrl);
    return {
      localFileUri: uri,
      relativePath: targetRelativePath,
      dataUrl,
      displayUrl: dataUrl,
      savedCounted: true,
      skippedExisting: false,
    };
  }

  return {
    relativePath: targetRelativePath,
    dataUrl,
    displayUrl: dataUrl,
    savedCounted: true,
    skippedExisting: false,
  };
}

export async function hydratePackageFromZipPhotos(
  inspected: InspectedHavocArchive,
  targetProjectId: string,
): Promise<{ pkg: HavocProjectPackage; photosSaved: number }> {
  if (!inspected.zip) {
    const legacyPointPhotos = inspected.pkg.data.photos.filter(
      (p) => Boolean(p.dataUrl || p.localFileUri),
    ).length;
    const legacyPruningPhotos = inspected.pkg.data.prunings.reduce(
      (acc, pd) =>
        acc +
        getPruningPhotos(pd).filter((p) => Boolean(p.dataUrl || p.localFileUri))
          .length,
      0,
    );
    return {
      pkg: inspected.pkg,
      photosSaved: legacyPointPhotos + legacyPruningPhotos,
    };
  }

  const safeServiceId = (targetProjectId || 'srv').replace(/[^a-zA-Z0-9_-]/g, '_');
  let photosSaved = 0;

  const hydratedPhotos: FieldPhoto[] = [];
  for (const ph of inspected.pkg.data.photos) {
    const phWithArchive = ph as FieldPhoto & { archivePath?: string };
    const candidatePaths = [
      phWithArchive.archivePath,
      ph.fileName ? `fotos/${ph.fileName}` : undefined,
      `fotos/${ph.id}.jpg`,
    ].filter((v): v is string => Boolean(v));

    let extracted: Awaited<ReturnType<typeof extractSingleZipPhotoToDataDir>> = null;
    let resolvedFileName = sanitizeArchivePhotoFileName(ph.fileName || '', ph.id);
    for (const candidate of candidatePaths) {
      resolvedFileName = sanitizeArchivePhotoFileName(
        ph.fileName || candidate.split('/').pop() || '',
        ph.id,
      );
      const targetRelativePath = `havoc_media/${safeServiceId}/${resolvedFileName}`;
      extracted = await extractSingleZipPhotoToDataDir(
        inspected.zip,
        candidate,
        targetRelativePath,
        ph.id,
      );
      if (extracted) break;
    }

    const cleanPh: FieldPhoto & { archivePath?: string } = { ...phWithArchive };
    delete cleanPh.archivePath;
    if (extracted) {
      photosSaved++;
      hydratedPhotos.push({
        ...cleanPh,
        projectId: targetProjectId,
        fileName: resolvedFileName,
        relativePath: extracted.relativePath,
        localFileUri: extracted.localFileUri ?? cleanPh.localFileUri,
        dataUrl: extracted.dataUrl ?? '',
        thumbnailDataUrl:
          extracted.displayUrl ?? cleanPh.thumbnailDataUrl ?? '',
      });
    } else {
      hydratedPhotos.push({ ...cleanPh, projectId: targetProjectId });
    }
  }

  const photoById = new Map(hydratedPhotos.map((p) => [p.id, p]));
  const hydratedPoints: SurveyPoint[] = inspected.pkg.data.points.map((pt) =>
    pt.photos && pt.photos.length > 0
      ? {
          ...pt,
          photos: pt.photos.map((ref) => {
            const mat = photoById.get(ref.id);
            if (!mat) return ref;
            return {
              ...ref,
              fileName: mat.fileName ?? ref.fileName,
              relativePath: mat.relativePath ?? ref.relativePath,
              uri: mat.localFileUri ?? ref.uri,
              displayUrl: mat.thumbnailDataUrl || mat.dataUrl || ref.displayUrl,
            };
          }),
        }
      : pt,
  );

  const hydratedPrunings: PruningRecord[] = [];
  for (const pd of inspected.pkg.data.prunings) {
    const rawList = getPruningPhotos(pd);
    const nextList: NonNullable<PruningRecord['photos']> = [];
    for (const ph of rawList) {
      const phWithArchive = ph as (typeof rawList)[number] & {
        archivePath?: string;
      };
      const candidatePaths = [
        phWithArchive.archivePath,
        ph.fileName ? `fotos/poda_${ph.fileName}` : undefined,
        ph.fileName ? `fotos/${ph.fileName}` : undefined,
        `fotos/poda_${ph.id}.jpg`,
        `fotos/${ph.id}.jpg`,
      ].filter((v): v is string => Boolean(v));

      let extracted: Awaited<ReturnType<typeof extractSingleZipPhotoToDataDir>> = null;
      let resolvedFileName = sanitizeArchivePhotoFileName(
        ph.fileName || '',
        ph.id,
      );
      for (const candidate of candidatePaths) {
        resolvedFileName = sanitizeArchivePhotoFileName(
          ph.fileName || candidate.split('/').pop() || '',
          ph.id,
        );
        const targetRelativePath = `havoc_media/${safeServiceId}/podas/${resolvedFileName}`;
        extracted = await extractSingleZipPhotoToDataDir(
          inspected.zip,
          candidate,
          targetRelativePath,
          ph.id,
        );
        if (extracted) break;
      }

      const cleanItem: (typeof rawList)[number] & { archivePath?: string } = {
        ...phWithArchive,
      };
      delete cleanItem.archivePath;
      if (extracted) {
        photosSaved++;
        nextList.push({
          ...cleanItem,
          projectId: targetProjectId,
          fileName: resolvedFileName,
          relativePath: extracted.relativePath,
          localFileUri: extracted.localFileUri ?? cleanItem.localFileUri,
          dataUrl: extracted.dataUrl ?? '',
          displayUrl: extracted.displayUrl ?? cleanItem.displayUrl,
          thumbnailDataUrl:
            extracted.displayUrl ?? cleanItem.thumbnailDataUrl,
        });
      } else {
        nextList.push({ ...cleanItem, projectId: targetProjectId });
      }
    }

    const first = nextList[0];
    hydratedPrunings.push({
      ...pd,
      projectId: targetProjectId,
      photos: nextList.length > 0 ? nextList : pd.photos,
      photoFileName: first?.fileName ?? pd.photoFileName,
      photoRelativePath: first?.relativePath ?? pd.photoRelativePath,
      photoLocalFileUri: first?.localFileUri ?? pd.photoLocalFileUri,
      photoDataUrl: first?.dataUrl || pd.photoDataUrl,
      photoThumbnailDataUrl:
        first?.thumbnailDataUrl || first?.displayUrl || pd.photoThumbnailDataUrl,
    });
  }

  return {
    pkg: {
      ...inspected.pkg,
      data: {
        ...inspected.pkg.data,
        points: hydratedPoints,
        photos: hydratedPhotos,
        prunings: hydratedPrunings,
      },
    },
    photosSaved,
  };
}

export async function mergeHavocArchiveFile(
  targetProjectId: string,
  file: File,
): Promise<HavocImportSummary> {
  const inspected = await inspectHavocFile(file);
  const hydrated = await hydratePackageFromZipPhotos(inspected, targetProjectId);
  const res = await mergeHavocPackage(targetProjectId, hydrated.pkg);
  return {
    project: res.project,
    pointsCount: hydrated.pkg.data.points.length,
    pruningsCount: hydrated.pkg.data.prunings.length,
    photosSaved: hydrated.photosSaved,
    addedPoints: res.addedPoints,
    updatedPoints: res.updatedPoints,
    addedPhotos: res.addedPhotos,
    mergedTotalRecords: res.mergedTotalRecords,
  };
}

export async function importInspectedHavocArchive(
  inspected: InspectedHavocArchive,
  strategy: 'REPLACE' | 'NEW_COPY',
): Promise<HavocImportSummary> {
  const targetProjectId =
    strategy === 'NEW_COPY' ? `proj-${Date.now()}` : inspected.pkg.project.id;
  const hydrated = await hydratePackageFromZipPhotos(inspected, targetProjectId);
  const imported = await importHavocPackage(
    hydrated.pkg,
    strategy,
    strategy === 'NEW_COPY' ? targetProjectId : undefined,
  );
  return {
    project: imported,
    pointsCount: hydrated.pkg.data.points.length,
    pruningsCount: hydrated.pkg.data.prunings.length,
    photosSaved: hydrated.photosSaved,
  };
}

export function formatHavocImportSummaryMessage(
  summary: Pick<HavocImportSummary, 'pointsCount' | 'pruningsCount' | 'photosSaved'>,
): string {
  return `Pacote importado: ${summary.pointsCount} pontos, ${summary.pruningsCount} podas e ${summary.photosSaved} fotos salvas`;
}
