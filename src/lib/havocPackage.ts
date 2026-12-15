import { db } from '../db/database';
import {
  deleteProjectCascade,
  loadIsolatedProjectData,
  persistIsolatedServiceSnapshot,
  type IsolatedProjectData,
} from '../db/projectService';
import { buildServiceExportFilename } from './exporters/exportFileHelper';
import { getPruningPhotos } from './photoAttachments';
import {
  buildStandardizedPhotoFileName,
  persistPhotoBytesToMediaDir,
  readPhotoDataUrlFromDisk,
} from './nativeCameraService';
import { Capacitor } from '@capacitor/core';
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

export interface HavocProjectPackage {
  format: 'HAVOC_PROJECT_PACKAGE';
  version: 1;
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
  const data = await loadIsolatedProjectData(projectId);
  const fullPkg = buildHavocPackageObject(project, data);
  const lightPkg = stripPhotosFromSyncPackage(fullPkg);
  if (syncHeader) {
    lightPkg.syncHeader = syncHeader;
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
    version: 1,
    serviceId: typeof obj.serviceId === 'string' ? obj.serviceId : obj.project.id,
    syncHeader:
      obj.syncHeader &&
      typeof obj.syncHeader.hostSessionId === 'string' &&
      typeof obj.syncHeader.activeServiceId === 'string'
        ? {
            hostSessionId: obj.syncHeader.hostSessionId,
            activeServiceId: obj.syncHeader.activeServiceId,
            revision: Number(obj.syncHeader.revision ?? 0),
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
  const newProjectId = `proj-${Date.now()}`;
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
): Promise<string> {
  const hostServiceId = pkg.project.id;
  if (!hostServiceId) {
    throw new Error('Pacote do Host sem serviceId válido.');
  }
  const now = new Date().toISOString();
  const hostProject: Project = {
    ...pkg.project,
    id: hostServiceId,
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

  return hostServiceId;
}

/**
 * Mescla um pacote `.havoc` recebido (via Wi-Fi Local ou Quick Share / Bluetooth)
 * no projeto ativo sem duplicar pontos já existentes, resolvendo conflitos por `id` e `updatedAt`.
 */
export async function mergeHavocPackage(
  targetProjectId: string,
  pkg: HavocProjectPackage,
  options?: { strictServiceId?: boolean },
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

  const mergedProject: Project = {
    ...localProject,
    croquiSettings: {
      ...(localProject.croquiSettings ?? {
        basemapMode: 'SATELLITE',
        satOpacity: 0.78,
        showGrid: true,
        showPrunings: true,
        showClearances: true,
      }),
      labelOffsets: mergedLabelOffsets,
    },
    updatedAt: now,
  };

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
