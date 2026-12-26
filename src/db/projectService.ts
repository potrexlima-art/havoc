import { db } from './database';
import { getElectronAPI } from '../utils/nativePlatform';
import { getLocalDeviceDisplayName } from '../lib/driveAuth';
import { getPruningPhotos } from '../lib/photoAttachments';
import { isPlaceholderMunicipality } from '../lib/reverseGeocode';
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
  ServiceModality,
  SpecialProjectFlags,
  SurveyPoint,
  SurveyorProfile,
  TechnicalSectionRecord,
  TransmissionCrossingRecord,
  VectorDrawingStroke,
} from '../types/models';

export const SERVICE_STORAGE_PREFIX = 'havoc_service_';

export function generateServiceId(): string {
  try {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.crypto &&
      typeof globalThis.crypto.randomUUID === 'function'
    ) {
      return `svc-${globalThis.crypto.randomUUID()}`;
    }
  } catch {
    // fallback below
  }
  return `svc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getServiceStorageKey(serviceId: string): string {
  return `${SERVICE_STORAGE_PREFIX}${serviceId}`;
}

export function persistIsolatedServiceSnapshot(
  project: Project,
  data?: Partial<IsolatedProjectData>,
): void {
  const serviceId = project.id;
  if (!serviceId) return;

  const lightweightSnapshot = {
    serviceId,
    updatedAt: Date.now(),
    project,
    counts: {
      points: data?.points?.length ?? 0,
      spans: data?.spans?.length ?? 0,
      fences: data?.fences?.length ?? 0,
      annotations: data?.annotations?.length ?? 0,
      vectorDrawings: data?.vectorDrawings?.length ?? 0,
      cemigBlocks: data?.cemigBlocks?.length ?? 0,
      prunings: data?.prunings?.length ?? 0,
      clearances: data?.clearances?.length ?? 0,
      photos: data?.photos?.length ?? 0,
    },
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        getServiceStorageKey(serviceId),
        JSON.stringify(lightweightSnapshot),
      );
    }
  } catch {
    // Ignore storage quota errors cleanly
  }

  const electronApi = getElectronAPI();
  if (electronApi) {
    void electronApi
      .storageWrite({
        relativePath: `services/${getServiceStorageKey(serviceId)}.json`,
        content: JSON.stringify(lightweightSnapshot, null, 2),
        isBase64: false,
      })
      .catch(() => {
        // Non-blocking mirror
      });
  }
}

export function removeIsolatedServiceSnapshot(serviceId: string): void {
  if (!serviceId) return;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(getServiceStorageKey(serviceId));
    }
  } catch {
    // ignore
  }
}

export interface CreateServiceProjectInput {
  name: string;
  serviceOrder?: string;
  serviceModality?: ServiceModality;
  specialProjects?: SpecialProjectFlags;
  municipality: string;
  municipalityManuallyEdited?: boolean;
  autoDetectedCity?: string;
  concessionaire?: string;
  utmZone?: number;
  centerLat?: number;
  centerLng?: number;
  responsibleName?: string;
  surveyor?: SurveyorProfile;
}

export async function createNewProject(
  input: CreateServiceProjectInput,
): Promise<Project> {
  const now = new Date().toISOString();
  const serviceId = generateServiceId();
  const cleanResponsible = input.responsibleName?.trim() || undefined;
  const normalizedSpecialProjects: SpecialProjectFlags | undefined = (() => {
    const sp = input.specialProjects;
    if (!sp) return undefined;
    const out: SpecialProjectFlags = {};
    if (sp.travessiaDerDnit) out.travessiaDerDnit = true;
    if (sp.travessiaLt) out.travessiaLt = true;
    if (sp.ferrovia) out.ferrovia = true;
    if (sp.prordr) out.prordr = true;
    if (sp.padraoOutros) out.padraoOutros = true;
    return Object.keys(out).length > 0 ? out : undefined;
  })();
  const proj: Project = {
    id: serviceId,
    name: input.name.trim(),
    serviceOrder: input.serviceOrder?.trim() || undefined,
    serviceStatus: 'em_andamento',
    serviceModality: input.serviceModality ?? 'DISTRIBUICAO_CEMIG',
    specialProjects: normalizedSpecialProjects,
    originDeviceName: getLocalDeviceDisplayName(),
    isSharedSession: false,
    sharedWithHostName: undefined,
    syncRole: 'solo',
    municipality:
      input.municipality.trim() || input.autoDetectedCity?.trim() || '',
    municipalityManuallyEdited:
      input.municipalityManuallyEdited ??
      (Boolean(input.municipality.trim()) &&
        !isPlaceholderMunicipality(input.municipality)),
    autoDetectedCity: input.autoDetectedCity?.trim() || undefined,
    concessionaire: input.concessionaire?.trim() || 'CEMIG-D',
    utmZone: input.utmZone ?? 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    responsibleEngineer: cleanResponsible,
    surveyor: input.surveyor
      ? {
          ...input.surveyor,
          fullName: cleanResponsible || input.surveyor.fullName,
        }
      : cleanResponsible
        ? {
            fullName: cleanResponsible,
            title: 'Topógrafo / Técnico',
            registryNumber: '',
            artTrtNumber: '',
            company: '',
            fieldTeam: '',
            equipment: 'GNSS RTK / Havoc Mobile',
          }
        : undefined,
    centerLat: input.centerLat ?? -19.9227,
    centerLng: input.centerLng ?? -43.9451,
    createdAt: now,
    updatedAt: now,
  };

  await db.projects.put(proj);
  persistIsolatedServiceSnapshot(proj, {
    points: [],
    spans: [],
    fences: [],
    annotations: [],
    vectorDrawings: [],
    cemigBlocks: [],
    prunings: [],
    clearances: [],
    photos: [],
  });
  return proj;
}

export interface ProjectSummary {
  project: Project;
  pointsCount: number;
  spansCount: number;
  fencesCount: number;
  pruningsCount: number;
  clearancesCount: number;
  photosCount: number;
  estimatedBytes: number;
}

export interface IsolatedProjectData {
  points: SurveyPoint[];
  spans: NetworkSpan[];
  fences: FenceRecord[];
  annotations: CroquiAnnotation[];
  photos: FieldPhoto[];
  tracks: GnssTrack[];
  prunings: PruningRecord[];
  serviceDrops: ServiceDropRecord[];
  clearances: ClearanceRecord[];
  chatMessages: ChatMessage[];
  manualSketches?: ManualSketchRecord[];
  vectorDrawings?: VectorDrawingStroke[];
  technicalSections?: TechnicalSectionRecord[];
  highwayOccupations?: HighwayOccupationRecord[];
  transmissionCrossings?: TransmissionCrossingRecord[];
  cemigBlocks?: PlacedCemigBlock[];
}

export async function loadIsolatedProjectData(
  projectId: string,
): Promise<IsolatedProjectData> {
  const [
    pts,
    sps,
    fns,
    anns,
    phs,
    trks,
    pds,
    sds,
    cls,
    msgs,
    sketches,
    vDrawings,
    tSections,
    hwOccs,
    ltCross,
    cBlocks,
  ] = await Promise.all([
    db.points.where('projectId').equals(projectId).toArray(),
    db.spans.where('projectId').equals(projectId).toArray(),
    db.fences.where('projectId').equals(projectId).toArray(),
    db.croquiAnnotations.where('projectId').equals(projectId).toArray(),
    db.photos.where('projectId').equals(projectId).toArray(),
    db.tracks.where('projectId').equals(projectId).toArray(),
    db.prunings.where('projectId').equals(projectId).toArray(),
    db.serviceDrops.where('projectId').equals(projectId).toArray(),
    db.clearances.where('projectId').equals(projectId).toArray(),
    db.chatMessages.where('projectId').equals(projectId).sortBy('createdAt'),
    db.manualSketches.where('projectId').equals(projectId).toArray(),
    db.vectorDrawings.where('projectId').equals(projectId).toArray(),
    db.technicalSections.where('projectId').equals(projectId).toArray(),
    db.highwayOccupations.where('projectId').equals(projectId).toArray(),
    db.transmissionCrossings.where('projectId').equals(projectId).toArray(),
    db.cemigBlocks.where('projectId').equals(projectId).toArray(),
  ]);

  return {
    points: pts.filter((x) => x.projectId === projectId),
    spans: sps.filter((x) => x.projectId === projectId),
    fences: fns.filter((x) => x.projectId === projectId),
    annotations: anns.filter((x) => x.projectId === projectId),
    photos: phs.filter((x) => x.projectId === projectId),
    tracks: trks.filter((x) => x.projectId === projectId),
    prunings: pds.filter((x) => x.projectId === projectId),
    serviceDrops: sds.filter((x) => x.projectId === projectId),
    clearances: cls.filter((x) => x.projectId === projectId),
    chatMessages: msgs.filter((x) => x.projectId === projectId),
    manualSketches: sketches.filter((x) => x.projectId === projectId),
    vectorDrawings: vDrawings.filter((x) => x.projectId === projectId),
    technicalSections: tSections.filter((x) => x.projectId === projectId),
    highwayOccupations: hwOccs.filter((x) => x.projectId === projectId),
    transmissionCrossings: ltCross.filter((x) => x.projectId === projectId),
    cemigBlocks: cBlocks.filter((x) => x.projectId === projectId),
  };
}

export async function migrateOrphanRecordsToDefaultService(): Promise<void> {
  const allProjects = await db.projects.toArray();
  const validProjectIds = new Set(allProjects.map((p) => p.id));

  const tables = [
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
  ] as const;

  let hasOrphans = false;
  for (const tbl of tables) {
    const rows = await tbl.toArray();
    if (rows.some((r) => !r.projectId || !validProjectIds.has(r.projectId))) {
      hasOrphans = true;
      break;
    }
  }

  if (!hasOrphans) return;

  let fallbackProj =
    allProjects.find((p) => p.name === 'Serviço 01 (Geral)') ??
    allProjects[0];

  if (!fallbackProj) {
    const now = new Date().toISOString();
    fallbackProj = {
      id: 'proj-geral-01',
      name: 'Serviço 01 (Geral)',
      municipality: 'Minas Gerais',
      concessionaire: 'CEMIG-D',
      utmZone: 23,
      utmHemisphere: 'S',
      datum: 'SIRGAS 2000',
      centerLat: -19.9227,
      centerLng: -43.9451,
      createdAt: now,
      updatedAt: now,
    };
    await db.projects.put(fallbackProj);
  }

  const targetId = fallbackProj.id;
  for (const tbl of tables) {
    const genericTbl = tbl as unknown as {
      toArray: () => Promise<Array<{ projectId?: string }>>;
      bulkPut: (items: Array<{ projectId: string }>) => Promise<unknown>;
    };
    const rows = await genericTbl.toArray();
    const orphans = rows.filter(
      (r) => !r.projectId || !validProjectIds.has(r.projectId),
    );
    if (orphans.length > 0) {
      await genericTbl.bulkPut(
        orphans.map((r) => ({ ...r, projectId: targetId })),
      );
    }
  }
}

function estimateInlineDataUrlBytes(url: string | undefined): number {
  if (!url || !url.startsWith('data:image/')) return 0;
  const commaIdx = url.indexOf(',');
  const b64Len = commaIdx >= 0 ? url.length - commaIdx - 1 : url.length;
  return Math.max(0, Math.floor((b64Len * 3) / 4));
}

function estimateJsonSizeSafe(obj: unknown): number {
  try {
    return JSON.stringify(obj).length;
  } catch {
    return 0;
  }
}

export async function getAllProjectSummaries(): Promise<ProjectSummary[]> {
  const [projects, pts, sps, fns, pds, cls, phs] = await Promise.all([
    db.projects.toArray(),
    db.points.toArray(),
    db.spans.toArray(),
    db.fences.toArray(),
    db.prunings.toArray(),
    db.clearances.toArray(),
    db.photos.toArray(),
  ]);

  const DEFAULT_DISK_PHOTO_BYTES = 350 * 1024;

  return projects
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((project) => {
      const pPts = pts.filter((x) => x.projectId === project.id);
      const pSps = sps.filter((x) => x.projectId === project.id);
      const pFns = fns.filter((x) => x.projectId === project.id);
      const pPds = pds.filter((x) => x.projectId === project.id);
      const pCls = cls.filter((x) => x.projectId === project.id);
      const pPhs = phs.filter((x) => x.projectId === project.id);

      let photoBytes = 0;
      for (const ph of pPhs) {
        const inline = estimateInlineDataUrlBytes(ph.dataUrl);
        if (inline > 0) {
          photoBytes += inline;
        } else if (ph.localFileUri || ph.relativePath || ph.fileName) {
          photoBytes += DEFAULT_DISK_PHOTO_BYTES;
        }
      }
      for (const pd of pPds) {
        for (const a of getPruningPhotos(pd)) {
          const inline = estimateInlineDataUrlBytes(a.dataUrl);
          if (inline > 0) {
            photoBytes += inline;
          } else if (a.localFileUri || a.relativePath || a.fileName) {
            photoBytes += DEFAULT_DISK_PHOTO_BYTES;
          }
        }
      }

      const metaBytes =
        estimateJsonSizeSafe(project) +
        estimateJsonSizeSafe(pPts) +
        estimateJsonSizeSafe(pSps) +
        estimateJsonSizeSafe(pFns) +
        estimateJsonSizeSafe(pCls) +
        pPds.length * 600;

      return {
        project,
        pointsCount: pPts.length,
        spansCount: pSps.length,
        fencesCount: pFns.length,
        pruningsCount: pPds.length,
        clearancesCount: pCls.length,
        photosCount: pPhs.length,
        estimatedBytes: metaBytes + photoBytes,
      };
    });
}

export async function duplicateProjectWithData(
  sourceProjectId: string,
): Promise<Project | null> {
  const src = await db.projects.get(sourceProjectId);
  if (!src) return null;

  const data = await loadIsolatedProjectData(sourceProjectId);
  const now = new Date().toISOString();
  const suffix = Date.now().toString(36);
  const newProjectId = generateServiceId();

  const clonedProject: Project = {
    ...src,
    id: newProjectId,
    name: `${src.name} (Cópia)`,
    createdAt: now,
    updatedAt: now,
  };

  const pointIdMap = new Map<string, string>();
  const clonedPoints: SurveyPoint[] = data.points.map((pt, i) => {
    const newId = `pt-${suffix}-${i}`;
    pointIdMap.set(pt.id, newId);
    return { ...pt, id: newId, projectId: newProjectId };
  });

  const clonedSpans: NetworkSpan[] = data.spans.map((sp, i) => ({
    ...sp,
    id: `span-${suffix}-${i}`,
    projectId: newProjectId,
    fromPointId: pointIdMap.get(sp.fromPointId) ?? sp.fromPointId,
    toPointId: pointIdMap.get(sp.toPointId) ?? sp.toPointId,
  }));

  const clonedFences: FenceRecord[] = data.fences.map((fn, i) => ({
    ...fn,
    id: `fence-${suffix}-${i}`,
    projectId: newProjectId,
    fromPointId: pointIdMap.get(fn.fromPointId) ?? fn.fromPointId,
    toPointId: pointIdMap.get(fn.toPointId) ?? fn.toPointId,
  }));

  const clonedAnnotations: CroquiAnnotation[] = data.annotations.map((an, i) => ({
    ...an,
    id: `ann-${suffix}-${i}`,
    projectId: newProjectId,
  }));

  const clonedPhotos: FieldPhoto[] = data.photos.map((ph, i) => ({
    ...ph,
    id: `ph-${suffix}-${i}`,
    projectId: newProjectId,
    pointId: pointIdMap.get(ph.pointId) ?? ph.pointId,
  }));

  const clonedTracks: GnssTrack[] = data.tracks.map((tr, i) => ({
    ...tr,
    id: `trk-${suffix}-${i}`,
    projectId: newProjectId,
  }));

  const clonedPrunings: PruningRecord[] = data.prunings.map((pd, i) => ({
    ...pd,
    id: `pd-${suffix}-${i}`,
    projectId: newProjectId,
    pointId: pd.pointId ? pointIdMap.get(pd.pointId) ?? pd.pointId : undefined,
  }));

  const clonedDrops: ServiceDropRecord[] = data.serviceDrops.map((sd, i) => ({
    ...sd,
    id: `sd-${suffix}-${i}`,
    projectId: newProjectId,
    pointId: pointIdMap.get(sd.pointId) ?? sd.pointId,
  }));

  const clonedClearances: ClearanceRecord[] = data.clearances.map((cl, i) => {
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

  const clonedSketches: ManualSketchRecord[] = (data.manualSketches ?? []).map(
    (sk, i) => ({
      ...sk,
      id: `sk-${suffix}-${i}`,
      projectId: newProjectId,
      linkedPointId: sk.linkedPointId
        ? pointIdMap.get(sk.linkedPointId) ?? sk.linkedPointId
        : undefined,
    }),
  );

  const clonedVectorDrawings: VectorDrawingStroke[] = (
    data.vectorDrawings ?? []
  ).map((vd, i) => ({
    ...vd,
    id: `vd-${suffix}-${i}`,
    projectId: newProjectId,
  }));

  const clonedSections: TechnicalSectionRecord[] = (
    data.technicalSections ?? []
  ).map((sec, i) => ({
    ...sec,
    id: `sec-${suffix}-${i}`,
    projectId: newProjectId,
  }));

  const clonedHighways: HighwayOccupationRecord[] = (
    data.highwayOccupations ?? []
  ).map((hw, i) => ({
    ...hw,
    id: `hw-${suffix}-${i}`,
    projectId: newProjectId,
    linkedPointIds: hw.linkedPointIds.map((pid) => pointIdMap.get(pid) ?? pid),
  }));

  const clonedLtCrossings: TransmissionCrossingRecord[] = (
    data.transmissionCrossings ?? []
  ).map((lt, i) => ({
    ...lt,
    id: `lt-${suffix}-${i}`,
    projectId: newProjectId,
    linkedPointIds: lt.linkedPointIds.map((pid) => pointIdMap.get(pid) ?? pid),
  }));

  const clonedCemigBlocks: PlacedCemigBlock[] = (data.cemigBlocks ?? []).map(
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
      db.manualSketches,
      db.vectorDrawings,
      db.technicalSections,
      db.highwayOccupations,
      db.transmissionCrossings,
      db.cemigBlocks,
    ],
    async () => {
      await db.projects.put(clonedProject);
      if (clonedPoints.length) await db.points.bulkPut(clonedPoints);
      if (clonedSpans.length) await db.spans.bulkPut(clonedSpans);
      if (clonedFences.length) await db.fences.bulkPut(clonedFences);
      if (clonedAnnotations.length)
        await db.croquiAnnotations.bulkPut(clonedAnnotations);
      if (clonedPhotos.length) await db.photos.bulkPut(clonedPhotos);
      if (clonedTracks.length) await db.tracks.bulkPut(clonedTracks);
      if (clonedPrunings.length) await db.prunings.bulkPut(clonedPrunings);
      if (clonedDrops.length) await db.serviceDrops.bulkPut(clonedDrops);
      if (clonedClearances.length)
        await db.clearances.bulkPut(clonedClearances);
      if (clonedSketches.length) await db.manualSketches.bulkPut(clonedSketches);
      if (clonedVectorDrawings.length)
        await db.vectorDrawings.bulkPut(clonedVectorDrawings);
      if (clonedSections.length)
        await db.technicalSections.bulkPut(clonedSections);
      if (clonedHighways.length)
        await db.highwayOccupations.bulkPut(clonedHighways);
      if (clonedLtCrossings.length)
        await db.transmissionCrossings.bulkPut(clonedLtCrossings);
      if (clonedCemigBlocks.length)
        await db.cemigBlocks.bulkPut(clonedCemigBlocks);
    },
  );

  persistIsolatedServiceSnapshot(clonedProject, data);
  return clonedProject;
}

export async function deleteProjectCascade(projectId: string): Promise<void> {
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
        db.points.where('projectId').equals(projectId).delete(),
        db.spans.where('projectId').equals(projectId).delete(),
        db.fences.where('projectId').equals(projectId).delete(),
        db.croquiAnnotations.where('projectId').equals(projectId).delete(),
        db.photos.where('projectId').equals(projectId).delete(),
        db.tracks.where('projectId').equals(projectId).delete(),
        db.prunings.where('projectId').equals(projectId).delete(),
        db.serviceDrops.where('projectId').equals(projectId).delete(),
        db.clearances.where('projectId').equals(projectId).delete(),
        db.chatMessages.where('projectId').equals(projectId).delete(),
        db.manualSketches.where('projectId').equals(projectId).delete(),
        db.vectorDrawings.where('projectId').equals(projectId).delete(),
        db.technicalSections.where('projectId').equals(projectId).delete(),
        db.highwayOccupations.where('projectId').equals(projectId).delete(),
        db.transmissionCrossings.where('projectId').equals(projectId).delete(),
        db.cemigBlocks.where('projectId').equals(projectId).delete(),
        db.projects.delete(projectId),
      ]);
    },
  );
  removeIsolatedServiceSnapshot(projectId);
}
