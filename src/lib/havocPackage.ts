import { db } from '../db/database';
import {
  deleteProjectCascade,
  loadIsolatedProjectData,
  type IsolatedProjectData,
} from '../db/projectService';
import { buildServiceExportFilename } from './exporters/exportFileHelper';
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

export interface HavocProjectPackage {
  format: 'HAVOC_PROJECT_PACKAGE';
  version: 1;
  exportedAt: string;
  appCredit: string;
  project: Project;
  data: IsolatedProjectData;
}

export function buildHavocPackageObject(
  project: Project,
  data: IsolatedProjectData,
): HavocProjectPackage {
  return {
    format: 'HAVOC_PROJECT_PACKAGE',
    version: 1,
    exportedAt: new Date().toISOString(),
    appCredit: 'Havoc — Desenvolvido por Brayan Lima Silva',
    project,
    data,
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
  const pkg = buildHavocPackageObject(project, data);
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
    const photos = pkg.data.photos.map((x) => ({ ...x, projectId: targetId }));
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
  const points: SurveyPoint[] = pkg.data.points.map((pt, i) => {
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

  const photos: FieldPhoto[] = pkg.data.photos.map((ph, i) => ({
    ...ph,
    id: `ph-${suffix}-${i}`,
    projectId: newProjectId,
    pointId: pointIdMap.get(ph.pointId) ?? ph.pointId,
  }));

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
 * Mescla um pacote `.havoc` recebido (via Wi-Fi Local ou Quick Share / Bluetooth)
 * no projeto ativo sem duplicar pontos já existentes, resolvendo conflitos por `id` e `updatedAt`.
 */
export async function mergeHavocPackage(
  targetProjectId: string,
  pkg: HavocProjectPackage,
): Promise<MergeHavocPackageResult> {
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
  const photosRes = mergeCollectionsById(localData.photos, pkg.data.photos, targetProjectId);
  const tracksRes = mergeCollectionsById(localData.tracks, pkg.data.tracks, targetProjectId);
  const prunRes = mergeCollectionsById(localData.prunings, pkg.data.prunings, targetProjectId);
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
