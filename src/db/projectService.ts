import { db } from './database';
import type {
  ChatMessage,
  ClearanceRecord,
  CroquiAnnotation,
  FenceRecord,
  FieldPhoto,
  GnssTrack,
  NetworkSpan,
  Project,
  PruningRecord,
  ServiceDropRecord,
  SurveyPoint,
} from '../types/models';

export interface ProjectSummary {
  project: Project;
  pointsCount: number;
  spansCount: number;
  fencesCount: number;
  pruningsCount: number;
  clearancesCount: number;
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
}

export async function loadIsolatedProjectData(
  projectId: string,
): Promise<IsolatedProjectData> {
  const [pts, sps, fns, anns, phs, trks, pds, sds, cls, msgs] = await Promise.all([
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

export async function getAllProjectSummaries(): Promise<ProjectSummary[]> {
  const [projects, pts, sps, fns, pds, cls] = await Promise.all([
    db.projects.toArray(),
    db.points.toArray(),
    db.spans.toArray(),
    db.fences.toArray(),
    db.prunings.toArray(),
    db.clearances.toArray(),
  ]);

  return projects
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((project) => ({
      project,
      pointsCount: pts.filter((x) => x.projectId === project.id).length,
      spansCount: sps.filter((x) => x.projectId === project.id).length,
      fencesCount: fns.filter((x) => x.projectId === project.id).length,
      pruningsCount: pds.filter((x) => x.projectId === project.id).length,
      clearancesCount: cls.filter((x) => x.projectId === project.id).length,
    }));
}

export async function duplicateProjectWithData(
  sourceProjectId: string,
): Promise<Project | null> {
  const src = await db.projects.get(sourceProjectId);
  if (!src) return null;

  const data = await loadIsolatedProjectData(sourceProjectId);
  const now = new Date().toISOString();
  const suffix = Date.now().toString(36);
  const newProjectId = `proj-${Date.now()}`;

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
    },
  );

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
        db.projects.delete(projectId),
      ]);
    },
  );
}
