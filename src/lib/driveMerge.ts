import type { IsolatedProjectData } from '../db/projectService';
import type {
  FieldPhoto,
  LabelOffsetEntry,
  PointPhotoRef,
  Project,
  PruningRecord,
  SurveyPoint,
} from '../types/models';
import { preserveLocalPruningMedia } from './havocPackage';

export const SIMULTANEOUS_CONFLICT_WINDOW_MS = 5000;

export interface DrivePointFieldConflict {
  pointId: string;
  pointCode: string;
  fields: string[];
}

export interface DriveMergeResult {
  mergedProject: Project;
  mergedData: IsolatedProjectData;
  addedPointsFromRemote: number;
  updatedPointsFromRemote: number;
  keptLocalPoints: number;
  mergedCroquiItems: number;
  incompatibleConflicts: DrivePointFieldConflict[];
}

const CRITICAL_POINT_FIELDS: Array<keyof SurveyPoint> = [
  'code',
  'status',
  'poleType',
  'poleHeightM',
  'poleLoadDaN',
  'structureMt',
  'structureMtSecondary',
  'structureBt',
  'structureBtSecondary',
  'transformerKva',
  'transformerNumber',
  'luminaireType',
  'luminaireCode',
  'notes',
];

const COORD_TOLERANCE_DEG = 0.00002; // ~2m

function parseTimestampMs(iso?: string): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isFilledValue(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value);
  return true;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (typeof a === 'string' && typeof b === 'string') {
    return a.trim() === b.trim();
  }
  return a === b;
}

function mergePointPhotoRefs(
  localRefs: PointPhotoRef[] | undefined,
  remoteRefs: PointPhotoRef[] | undefined,
): PointPhotoRef[] | undefined {
  const localList = Array.isArray(localRefs) ? localRefs : [];
  const remoteList = Array.isArray(remoteRefs) ? remoteRefs : [];
  if (localList.length === 0 && remoteList.length === 0) return undefined;

  const byId = new Map<string, PointPhotoRef>();
  for (const r of remoteList) {
    if (r?.id) byId.set(r.id, r);
  }
  for (const l of localList) {
    if (!l?.id) continue;
    const rem = byId.get(l.id);
    if (!rem) {
      byId.set(l.id, l);
    } else {
      byId.set(l.id, {
        ...rem,
        ...l,
        fileName: l.fileName || rem.fileName,
        relativePath: l.relativePath || rem.relativePath,
        uri: l.uri ?? rem.uri,
        displayUrl: l.displayUrl ?? rem.displayUrl,
      });
    }
  }
  return Array.from(byId.values());
}

function mergeGenericCollectionById<
  T extends { id: string; projectId?: string; updatedAt?: string; createdAt?: string },
>(
  localItems: T[] | undefined,
  remoteItems: T[] | undefined,
  targetProjectId: string,
): { merged: T[]; addedFromRemote: number; updatedFromRemote: number } {
  const map = new Map<string, T>();
  for (const item of localItems ?? []) {
    if (!item?.id) continue;
    map.set(item.id, { ...item, projectId: targetProjectId });
  }
  let addedFromRemote = 0;
  let updatedFromRemote = 0;

  for (const inc of remoteItems ?? []) {
    if (!inc?.id) continue;
    const normalized = { ...inc, projectId: targetProjectId };
    const existing = map.get(inc.id);
    if (!existing) {
      map.set(inc.id, normalized);
      addedFromRemote += 1;
      continue;
    }
    const localTs = parseTimestampMs(existing.updatedAt || existing.createdAt);
    const remoteTs = parseTimestampMs(inc.updatedAt || inc.createdAt);
    if (remoteTs > localTs) {
      map.set(inc.id, normalized);
      updatedFromRemote += 1;
    }
  }

  return { merged: Array.from(map.values()), addedFromRemote, updatedFromRemote };
}

function mergeFieldPhotos(
  localPhotos: FieldPhoto[] | undefined,
  remotePhotos: FieldPhoto[] | undefined,
  targetProjectId: string,
): FieldPhoto[] {
  const map = new Map<string, FieldPhoto>();
  for (const ph of localPhotos ?? []) {
    if (!ph?.id) continue;
    map.set(ph.id, { ...ph, projectId: targetProjectId });
  }
  for (const rem of remotePhotos ?? []) {
    if (!rem?.id) continue;
    const existing = map.get(rem.id);
    if (!existing) {
      map.set(rem.id, { ...rem, projectId: targetProjectId });
      continue;
    }
    const hasRemoteInline = Boolean(rem.dataUrl && rem.dataUrl.startsWith('data:image/'));
    map.set(rem.id, {
      ...rem,
      ...existing,
      projectId: targetProjectId,
      fileName: existing.fileName || rem.fileName,
      relativePath: existing.relativePath || rem.relativePath,
      localFileUri: existing.localFileUri ?? rem.localFileUri,
      dataUrl: existing.dataUrl || (hasRemoteInline ? rem.dataUrl : ''),
      thumbnailDataUrl: existing.thumbnailDataUrl || rem.thumbnailDataUrl || existing.dataUrl || '',
      caption: existing.caption ?? rem.caption,
      aiAnalysis: existing.aiAnalysis ?? rem.aiAnalysis,
    });
  }
  return Array.from(map.values());
}

function mergePrunings(
  localPrunings: PruningRecord[] | undefined,
  remotePrunings: PruningRecord[] | undefined,
  targetProjectId: string,
): PruningRecord[] {
  const localById = new Map<string, PruningRecord>();
  const map = new Map<string, PruningRecord>();
  for (const pd of localPrunings ?? []) {
    if (!pd?.id) continue;
    const normalized = { ...pd, projectId: targetProjectId };
    localById.set(pd.id, normalized);
    map.set(pd.id, normalized);
  }
  for (const rem of remotePrunings ?? []) {
    if (!rem?.id) continue;
    const normalizedRem = { ...rem, projectId: targetProjectId };
    const existing = localById.get(rem.id);
    if (!existing) {
      map.set(rem.id, preserveLocalPruningMedia(undefined, normalizedRem, targetProjectId));
      continue;
    }
    const localTs = parseTimestampMs(existing.updatedAt || existing.createdAt);
    const remoteTs = parseTimestampMs(rem.updatedAt || rem.createdAt);
    if (remoteTs > localTs) {
      map.set(rem.id, preserveLocalPruningMedia(existing, normalizedRem, targetProjectId));
    } else {
      map.set(rem.id, preserveLocalPruningMedia(existing, existing, targetProjectId));
    }
  }
  return Array.from(map.values());
}

function mergeOptionalById<T extends { id?: string; updatedAt?: string; createdAt?: string }>(
  localItems: T[] | undefined,
  remoteItems: T[] | undefined,
): T[] | undefined {
  const localList = Array.isArray(localItems) ? localItems : [];
  const remoteList = Array.isArray(remoteItems) ? remoteItems : [];
  if (localList.length === 0 && remoteList.length === 0) return undefined;

  const map = new Map<string, T>();
  const extras: T[] = [];
  for (const item of localList) {
    if (item?.id) map.set(item.id, item);
    else extras.push(item);
  }
  for (const inc of remoteList) {
    if (!inc?.id) {
      extras.push(inc);
      continue;
    }
    const existing = map.get(inc.id);
    if (!existing) {
      map.set(inc.id, inc);
      continue;
    }
    const localTs = parseTimestampMs(existing.updatedAt || existing.createdAt);
    const remoteTs = parseTimestampMs(inc.updatedAt || inc.createdAt);
    if (remoteTs > localTs) {
      map.set(inc.id, inc);
    }
  }
  return [...map.values(), ...extras];
}

function mergePoints(
  localPoints: SurveyPoint[],
  remotePoints: SurveyPoint[],
  targetProjectId: string,
): {
  mergedPoints: SurveyPoint[];
  addedPointsFromRemote: number;
  updatedPointsFromRemote: number;
  keptLocalPoints: number;
  incompatibleConflicts: DrivePointFieldConflict[];
} {
  const localById = new Map<string, SurveyPoint>();
  for (const pt of localPoints) {
    if (pt?.id) localById.set(pt.id, { ...pt, projectId: targetProjectId });
  }
  const remoteById = new Map<string, SurveyPoint>();
  for (const pt of remotePoints) {
    if (pt?.id) remoteById.set(pt.id, { ...pt, projectId: targetProjectId });
  }

  const allIds = new Set<string>([...localById.keys(), ...remoteById.keys()]);
  const mergedPoints: SurveyPoint[] = [];
  const incompatibleConflicts: DrivePointFieldConflict[] = [];
  let addedPointsFromRemote = 0;
  let updatedPointsFromRemote = 0;
  let keptLocalPoints = 0;

  for (const id of allIds) {
    const localPt = localById.get(id);
    const remotePt = remoteById.get(id);

    if (localPt && !remotePt) {
      mergedPoints.push(localPt);
      keptLocalPoints += 1;
      continue;
    }
    if (!localPt && remotePt) {
      mergedPoints.push(remotePt);
      addedPointsFromRemote += 1;
      continue;
    }
    if (!localPt || !remotePt) continue;

    const mergedPhotos = mergePointPhotoRefs(localPt.photos, remotePt.photos);
    const diffFilledFields: string[] = [];
    let anyCriticalDiff = false;

    for (const field of CRITICAL_POINT_FIELDS) {
      const valL = localPt[field];
      const valR = remotePt[field];
      if (!valuesEqual(valL, valR)) {
        anyCriticalDiff = true;
        if (isFilledValue(valL) && isFilledValue(valR)) {
          diffFilledFields.push(String(field));
        }
      }
    }

    const latDiff = Math.abs((localPt.lat ?? 0) - (remotePt.lat ?? 0));
    const lngDiff = Math.abs((localPt.lng ?? 0) - (remotePt.lng ?? 0));
    if (latDiff > COORD_TOLERANCE_DEG || lngDiff > COORD_TOLERANCE_DEG) {
      anyCriticalDiff = true;
      diffFilledFields.push('coordenadas');
    }

    const tsL = parseTimestampMs(localPt.updatedAt || localPt.createdAt);
    const tsR = parseTimestampMs(remotePt.updatedAt || remotePt.createdAt);

    if (!anyCriticalDiff) {
      const winner = tsR > tsL ? remotePt : localPt;
      if (tsR > tsL) updatedPointsFromRemote += 1;
      else keptLocalPoints += 1;
      mergedPoints.push({
        ...winner,
        projectId: targetProjectId,
        ...(mergedPhotos ? { photos: mergedPhotos } : {}),
      });
      continue;
    }

    const isSimultaneous = Math.abs(tsL - tsR) <= SIMULTANEOUS_CONFLICT_WINDOW_MS;

    if (isSimultaneous) {
      if (diffFilledFields.length > 0) {
        incompatibleConflicts.push({
          pointId: localPt.id,
          pointCode: localPt.code || remotePt.code || localPt.id,
          fields: diffFilledFields,
        });
        // Keep local temporarily in merged array; caller decides whether to abort with CONFLICT
        mergedPoints.push({
          ...localPt,
          projectId: targetProjectId,
          ...(mergedPhotos ? { photos: mergedPhotos } : {}),
        });
        continue;
      }

      // Disjoint fields edited simultaneously: merge non-empty fields from both sides
      const combined: SurveyPoint = { ...localPt, projectId: targetProjectId };
      for (const field of CRITICAL_POINT_FIELDS) {
        if (!isFilledValue(combined[field]) && isFilledValue(remotePt[field])) {
          (combined as unknown as Record<string, unknown>)[field] = remotePt[field];
        }
      }
      if (mergedPhotos) combined.photos = mergedPhotos;
      combined.updatedAt = tsR > tsL ? remotePt.updatedAt : localPt.updatedAt;
      mergedPoints.push(combined);
      updatedPointsFromRemote += 1;
      continue;
    }

    // Non-simultaneous: keep newer updatedAt
    if (tsR > tsL) {
      updatedPointsFromRemote += 1;
      mergedPoints.push({
        ...remotePt,
        projectId: targetProjectId,
        ...(mergedPhotos ? { photos: mergedPhotos } : {}),
      });
    } else {
      keptLocalPoints += 1;
      mergedPoints.push({
        ...localPt,
        projectId: targetProjectId,
        ...(mergedPhotos ? { photos: mergedPhotos } : {}),
      });
    }
  }

  mergedPoints.sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0));

  return {
    mergedPoints,
    addedPointsFromRemote,
    updatedPointsFromRemote,
    keptLocalPoints,
    incompatibleConflicts,
  };
}

/**
 * Realiza merge determinístico por ID de ponto e timestamp (updatedAt),
 * preservando também alterações independentes no croqui (vãos, ruas, rótulos, desenhos).
 * Só sinaliza conflito manual quando há alteração simultânea incompatível no mesmo ponto/campo.
 */
export function mergeDriveSurveyPayloads(params: {
  localProject: Project;
  localData: IsolatedProjectData;
  remoteProject: Project;
  remoteData: IsolatedProjectData;
  lastSyncedAt?: string;
}): DriveMergeResult {
  const { localProject, localData, remoteProject, remoteData } = params;
  const targetProjectId = localProject.id;

  const ptsMerge = mergePoints(localData.points ?? [], remoteData.points ?? [], targetProjectId);
  const spansMerge = mergeGenericCollectionById(localData.spans, remoteData.spans, targetProjectId);
  const fencesMerge = mergeGenericCollectionById(localData.fences, remoteData.fences, targetProjectId);
  const annotationsMerge = mergeGenericCollectionById(
    localData.annotations,
    remoteData.annotations,
    targetProjectId,
  );
  const vectorDrawingsMerge = mergeGenericCollectionById(
    localData.vectorDrawings,
    remoteData.vectorDrawings,
    targetProjectId,
  );
  const cemigBlocksMerge = mergeGenericCollectionById(
    localData.cemigBlocks,
    remoteData.cemigBlocks,
    targetProjectId,
  );
  const tracksMerge = mergeGenericCollectionById(localData.tracks, remoteData.tracks, targetProjectId);
  const serviceDropsMerge = mergeGenericCollectionById(
    localData.serviceDrops,
    remoteData.serviceDrops,
    targetProjectId,
  );
  const clearancesMerge = mergeGenericCollectionById(
    localData.clearances,
    remoteData.clearances,
    targetProjectId,
  );
  const chatMessagesMerge = mergeGenericCollectionById(
    localData.chatMessages,
    remoteData.chatMessages,
    targetProjectId,
  );
  const manualSketchesMerge = mergeGenericCollectionById(
    localData.manualSketches,
    remoteData.manualSketches,
    targetProjectId,
  );
  const technicalSectionsMerge = mergeGenericCollectionById(
    localData.technicalSections,
    remoteData.technicalSections,
    targetProjectId,
  );
  const highwayOccupationsMerge = mergeGenericCollectionById(
    localData.highwayOccupations,
    remoteData.highwayOccupations,
    targetProjectId,
  );
  const transmissionCrossingsMerge = mergeGenericCollectionById(
    localData.transmissionCrossings,
    remoteData.transmissionCrossings,
    targetProjectId,
  );

  const mergedPhotos = mergeFieldPhotos(localData.photos, remoteData.photos, targetProjectId);
  const mergedPrunings = mergePrunings(localData.prunings, remoteData.prunings, targetProjectId);

  const localProjTs = parseTimestampMs(localProject.updatedAt || localProject.createdAt);
  const remoteProjTs = parseTimestampMs(remoteProject.updatedAt || remoteProject.createdAt);
  const baseProj = remoteProjTs > localProjTs ? { ...localProject, ...remoteProject } : { ...remoteProject, ...localProject };

  const localOffsets = localProject.croquiSettings?.labelOffsets ?? {};
  const remoteOffsets = remoteProject.croquiSettings?.labelOffsets ?? {};
  const mergedLabelOffsets: Record<string, LabelOffsetEntry> =
    remoteProjTs > localProjTs
      ? { ...localOffsets, ...remoteOffsets }
      : { ...remoteOffsets, ...localOffsets };

  const mergedCroquiSettings =
    localProject.croquiSettings || remoteProject.croquiSettings
      ? {
          basemapMode: 'SATELLITE' as const,
          satOpacity: 0.78,
          showGrid: true,
          showPrunings: true,
          showClearances: true,
          ...(remoteProjTs > localProjTs ? localProject.croquiSettings : remoteProject.croquiSettings),
          ...(remoteProjTs > localProjTs ? remoteProject.croquiSettings : localProject.croquiSettings),
          labelOffsets: mergedLabelOffsets,
        }
      : undefined;

  const mergedProject: Project = {
    ...baseProj,
    id: targetProjectId,
    driveFolderId: localProject.driveFolderId ?? remoteProject.driveFolderId,
    originDeviceName: localProject.originDeviceName ?? remoteProject.originDeviceName,
    isSharedSession: Boolean(localProject.isSharedSession || remoteProject.isSharedSession),
    sharedWithHostName: localProject.sharedWithHostName ?? remoteProject.sharedWithHostName,
    syncRole: localProject.syncRole ?? remoteProject.syncRole,
    croquiSettings: mergedCroquiSettings,
    prordrRows: mergeOptionalById(localProject.prordrRows, remoteProject.prordrRows),
    prordrFieldbooks: mergeOptionalById(
      localProject.prordrFieldbooks,
      remoteProject.prordrFieldbooks,
    ),
    networkCrossings: mergeOptionalById(
      localProject.networkCrossings,
      remoteProject.networkCrossings,
    ),
    railwayCrossings: mergeOptionalById(
      localProject.railwayCrossings,
      remoteProject.railwayCrossings,
    ),
    ltParallelisms: mergeOptionalById(
      localProject.ltParallelisms,
      remoteProject.ltParallelisms,
    ),
    updatedAt: new Date(Math.max(localProjTs, remoteProjTs, Date.now())).toISOString(),
  };

  const mergedCroquiItems =
    spansMerge.addedFromRemote +
    spansMerge.updatedFromRemote +
    annotationsMerge.addedFromRemote +
    annotationsMerge.updatedFromRemote +
    vectorDrawingsMerge.addedFromRemote +
    vectorDrawingsMerge.updatedFromRemote +
    cemigBlocksMerge.addedFromRemote +
    cemigBlocksMerge.updatedFromRemote +
    fencesMerge.addedFromRemote +
    fencesMerge.updatedFromRemote;

  return {
    mergedProject,
    mergedData: {
      points: ptsMerge.mergedPoints,
      spans: spansMerge.merged,
      fences: fencesMerge.merged,
      annotations: annotationsMerge.merged,
      photos: mergedPhotos,
      tracks: tracksMerge.merged,
      prunings: mergedPrunings,
      serviceDrops: serviceDropsMerge.merged,
      clearances: clearancesMerge.merged,
      chatMessages: chatMessagesMerge.merged,
      manualSketches: manualSketchesMerge.merged,
      vectorDrawings: vectorDrawingsMerge.merged,
      technicalSections: technicalSectionsMerge.merged,
      highwayOccupations: highwayOccupationsMerge.merged,
      transmissionCrossings: transmissionCrossingsMerge.merged,
      cemigBlocks: cemigBlocksMerge.merged,
    },
    addedPointsFromRemote: ptsMerge.addedPointsFromRemote,
    updatedPointsFromRemote: ptsMerge.updatedPointsFromRemote,
    keptLocalPoints: ptsMerge.keptLocalPoints,
    mergedCroquiItems,
    incompatibleConflicts: ptsMerge.incompatibleConflicts,
  };
}
