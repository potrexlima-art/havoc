import { Capacitor } from '@capacitor/core';
import { db } from '../db/database';
import {
  deleteProjectCascade,
  duplicateProjectWithData,
  loadIsolatedProjectData,
  type IsolatedProjectData,
} from '../db/projectService';
import type { FieldPhoto, Project } from '../types/models';
import {
  detectDriveDeviceKind,
  getDriveAuthState,
} from './driveAuth';
import {
  DRIVE_AUTO_SYNC_DEBOUNCE_MS,
  DRIVE_AUTO_SYNC_FIELD_KEY,
  DRIVE_DATA_FILENAME,
  DRIVE_INDEX_FILENAME,
  DRIVE_ROOT_FOLDER_NAME,
  type DriveCatalogEntry,
  type DriveCatalogIndex,
  type DriveConflictInfo,
  type DriveExportQueueRecord,
  type DriveOfflineQueueCounts,
  type DriveProjectSyncStatus,
  type DriveSyncMetaRecord,
  type DriveSyncOverviewState,
} from './driveSyncTypes';
import {
  buildSurveyDriveFolderName,
  downloadBinaryFile,
  downloadJsonFile,
  ensureDriveWorkspaceStructure,
  ensureSurveyFolderStructure,
  findFileInFolder,
  listFilesInFolder,
  upsertBinaryFile,
  upsertJsonFile,
  type DriveApiOptions,
} from './googleDriveApi';
import {
  persistPhotoBytesToMediaDir,
  readPhotoDataUrlFromDisk,
} from './nativeCameraService';
import { getPruningPhotos } from './photoAttachments';

const CATALOG_CACHE_KEY = 'havoc_drive_catalog_cache_v1';

interface RemoteSurveyDataPayload {
  schemaVersion: 1;
  project: Project;
  data: IsolatedProjectData;
  mediaManifest: Array<{
    photoId: string;
    fileName: string;
    kind: 'POINT' | 'PRUNING';
    ownerId: string;
  }>;
  exportedAt: string;
}

export function getAutoSyncFieldEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(DRIVE_AUTO_SYNC_FIELD_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setAutoSyncFieldEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(DRIVE_AUTO_SYNC_FIELD_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
}

export function getDriveOfflineQueueCounts(
  state: DriveSyncOverviewState,
  activeProjectId?: string,
): DriveOfflineQueueCounts {
  const metas = Object.values(state.metas);
  const pendingProjectsCount = metas.filter(
    (m) => m.localDirty && m.cachedLocally,
  ).length;
  const pendingPhotosTotal = metas.reduce(
    (sum, m) => sum + (m.cachedLocally ? (m.pendingMediaNames?.length ?? 0) : 0),
    0,
  );
  const activeMeta = activeProjectId ? state.metas[activeProjectId] : undefined;
  const pendingPhotosActive = activeMeta?.cachedLocally
    ? (activeMeta.pendingMediaNames?.length ?? 0)
    : 0;
  const pendingExportsCount = state.exportQueue.filter(
    (q) => q.status === 'PENDING',
  ).length;
  return {
    pendingProjectsCount,
    pendingPhotosTotal,
    pendingPhotosActive,
    pendingExportsCount,
    totalPendingItems:
      pendingProjectsCount + pendingPhotosTotal + pendingExportsCount,
  };
}

function readCachedCatalog(): DriveCatalogEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CATALOG_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DriveCatalogEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCachedCatalog(entries: DriveCatalogEntry[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Falha ao ler bytes da mídia.'));
    };
    reader.onerror = () => reject(new Error('Erro ao converter mídia.'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string, fallbackMime = 'image/jpeg'): Blob {
  const commaIdx = dataUrl.indexOf(',');
  const header = commaIdx >= 0 ? dataUrl.slice(0, commaIdx) : '';
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mime = mimeMatch?.[1] || fallbackMime;
  const b64 = (commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl).replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function stripInlineImagesDeep<T>(value: T): T {
  if (typeof value === 'string') {
    if (value.startsWith('data:image/')) return '' as unknown as T;
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripInlineImagesDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = stripInlineImagesDeep(v);
    }
    return out as T;
  }
  return value;
}

/**
 * Pure status resolver used by UI and unit tests.
 */
export function computeProjectDriveStatus(
  localExists: boolean,
  meta: Pick<DriveSyncMetaRecord, 'baseVersion' | 'localDirty' | 'conflictInfo'> | undefined,
  remoteEntry: Pick<DriveCatalogEntry, 'version'> | undefined,
): DriveProjectSyncStatus {
  if (!localExists) {
    return remoteEntry ? 'CLOUD_ONLY' : 'LOCAL_ONLY';
  }
  const baseVersion = meta?.baseVersion ?? 0;
  const localDirty = Boolean(meta?.localDirty);
  const remoteVersion = remoteEntry?.version ?? 0;

  if (meta?.conflictInfo && remoteVersion > baseVersion) {
    return 'CONFLICT';
  }
  if (remoteEntry && remoteVersion > baseVersion) {
    return localDirty ? 'CONFLICT' : 'UPDATE_AVAILABLE';
  }
  if (localDirty) {
    return 'PENDING';
  }
  if (remoteEntry && baseVersion >= remoteVersion && remoteVersion > 0) {
    return 'SYNCED';
  }
  return 'LOCAL_ONLY';
}

export function checkDriveVersionConflict(
  projectId: string,
  projectName: string,
  localBaseVersion: number,
  remoteEntry: DriveCatalogEntry | undefined,
): DriveConflictInfo | null {
  if (!remoteEntry) return null;
  if (remoteEntry.version > localBaseVersion) {
    return {
      projectId,
      projectName,
      localBaseVersion,
      remoteVersion: remoteEntry.version,
      remoteLastDevice: remoteEntry.lastDevice,
      remoteUpdatedAt: remoteEntry.updatedAt,
      detectedAt: new Date().toISOString(),
    };
  }
  return null;
}

let overview: DriveSyncOverviewState = {
  catalog: readCachedCatalog(),
  metas: {},
  exportQueue: [],
  isRefreshingCatalog: false,
  isSyncing: false,
  activeConflict: null,
  lastSyncMessage: '',
  lastSyncError: '',
};

const overviewListeners = new Set<(state: DriveSyncOverviewState) => void>();
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

function emitOverview(patch: Partial<DriveSyncOverviewState>): void {
  overview = { ...overview, ...patch };
  for (const cb of overviewListeners) {
    try {
      cb(overview);
    } catch {
      // Ignore listener errors
    }
  }
}

export function getDriveSyncOverview(): DriveSyncOverviewState {
  return overview;
}

export function subscribeDriveSyncOverview(
  cb: (state: DriveSyncOverviewState) => void,
): () => void {
  overviewListeners.add(cb);
  cb(overview);
  return () => {
    overviewListeners.delete(cb);
  };
}

export function clearActiveDriveConflict(): void {
  emitOverview({ activeConflict: null });
}

export async function loadDriveLocalState(): Promise<void> {
  const [metaRows, queueRows] = await Promise.all([
    db.driveSyncMeta.toArray(),
    db.driveExportQueue.orderBy('createdAt').reverse().toArray(),
  ]);
  const metas: Record<string, DriveSyncMetaRecord> = {};
  for (const m of metaRows) {
    metas[m.projectId] = m;
  }
  emitOverview({ metas, exportQueue: queueRows });
}

function isOnlineNow(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

function canCallDriveNow(): boolean {
  const auth = getDriveAuthState();
  return isOnlineNow() && auth.signedIn && !auth.tokenExpired;
}

async function loadOrInitRemoteIndex(
  projectsFolderId: string,
  opts?: DriveApiOptions,
): Promise<{ fileId?: string; index: DriveCatalogIndex }> {
  const existingFile = await findFileInFolder(
    DRIVE_INDEX_FILENAME,
    projectsFolderId,
    opts,
  );
  if (existingFile?.id) {
    const parsed = await downloadJsonFile<DriveCatalogIndex>(existingFile.id, opts);
    if (parsed && Array.isArray(parsed.projects)) {
      return { fileId: existingFile.id, index: parsed };
    }
  }
  const emptyIndex: DriveCatalogIndex = {
    schemaVersion: 1,
    rootFolder: DRIVE_ROOT_FOLDER_NAME,
    updatedAt: new Date().toISOString(),
    projects: [],
  };
  const created = await upsertJsonFile(
    DRIVE_INDEX_FILENAME,
    projectsFolderId,
    emptyIndex,
    existingFile?.id,
    opts,
  );
  return { fileId: created.id, index: emptyIndex };
}

export async function refreshDriveCatalog(
  opts?: DriveApiOptions & { throwOnError?: boolean },
): Promise<DriveCatalogEntry[]> {
  if (!opts?.fetchImpl && !canCallDriveNow()) {
    return overview.catalog;
  }
  emitOverview({ isRefreshingCatalog: true, lastSyncMessage: '', lastSyncError: '' });
  try {
    const { projectsFolderId } = await ensureDriveWorkspaceStructure(opts);
    const { index } = await loadOrInitRemoteIndex(projectsFolderId, opts);
    const entries = index.projects ?? [];
    writeCachedCatalog(entries);

    const localProjects = await db.projects.toArray();
    const localIds = new Set(localProjects.map((p) => p.id));
    const metaRows = await db.driveSyncMeta.toArray();
    const metaMap = new Map(metaRows.map((m) => [m.projectId, m]));

    const updates: DriveSyncMetaRecord[] = [];
    let firstConflict: DriveConflictInfo | null = null;
    for (const remote of entries) {
      const prev = metaMap.get(remote.id);
      const localExists = localIds.has(remote.id);
      const nextStatus = computeProjectDriveStatus(localExists, prev, remote);
      const conflictInfo =
        nextStatus === 'CONFLICT'
          ? checkDriveVersionConflict(
              remote.id,
              remote.nome,
              prev?.baseVersion ?? 0,
              remote,
            ) ?? prev?.conflictInfo
          : undefined;
      if (conflictInfo && !firstConflict) {
        firstConflict = conflictInfo;
      }
      const nextMeta: DriveSyncMetaRecord = {
        projectId: remote.id,
        baseVersion: prev?.baseVersion ?? 0,
        remoteVersion: remote.version,
        lastSyncedAt: prev?.lastSyncedAt,
        lastRemoteUpdatedAt: remote.updatedAt,
        lastRemoteDevice: remote.lastDevice,
        lastSyncStatus: nextStatus,
        localDirty: Boolean(prev?.localDirty),
        cachedLocally: localExists,
        driveFolderId: remote.driveFolderId ?? prev?.driveFolderId,
        driveDataFileId: prev?.driveDataFileId,
        driveMidiasFolderId: prev?.driveMidiasFolderId,
        driveExportacoesFolderId: prev?.driveExportacoesFolderId,
        driveFolderName: remote.folderName || prev?.driveFolderName,
        conflictInfo,
        lastError: prev?.lastError,
        uploadedMediaNames: prev?.uploadedMediaNames,
        pendingMediaNames: prev?.pendingMediaNames,
        updatedAt: new Date().toISOString(),
      };
      updates.push(nextMeta);
      metaMap.set(remote.id, nextMeta);
    }

    if (updates.length > 0) {
      await db.driveSyncMeta.bulkPut(updates);
    }
    const metasObj: Record<string, DriveSyncMetaRecord> = {};
    for (const [k, v] of metaMap.entries()) metasObj[k] = v;

    emitOverview({
      catalog: entries,
      metas: metasObj,
      isRefreshingCatalog: false,
      lastCatalogRefreshAt: new Date().toISOString(),
      lastSyncError: '',
      ...(firstConflict ? { activeConflict: firstConflict } : {}),
    });
    return entries;
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : 'Erro ao atualizar lista do Drive.';
    emitOverview({
      isRefreshingCatalog: false,
      lastSyncMessage: `Catálogo: ${errMsg}`,
      lastSyncError: `Catálogo: ${errMsg}`,
    });
    if (opts?.throwOnError) throw err;
    return overview.catalog;
  } finally {
    emitOverview({ isRefreshingCatalog: false });
  }
}

export async function markProjectLocalEdit(
  projectId: string,
  options?: { skipDebounce?: boolean },
): Promise<void> {
  if (!projectId) return;
  const existing = await db.driveSyncMeta.get(projectId);
  const nextMeta: DriveSyncMetaRecord = {
    projectId,
    baseVersion: existing?.baseVersion ?? 0,
    remoteVersion: existing?.remoteVersion,
    lastSyncedAt: existing?.lastSyncedAt,
    lastRemoteUpdatedAt: existing?.lastRemoteUpdatedAt,
    lastRemoteDevice: existing?.lastRemoteDevice,
    lastSyncStatus: existing?.conflictInfo ? 'CONFLICT' : 'PENDING',
    localDirty: true,
    cachedLocally: true,
    driveFolderId: existing?.driveFolderId,
    driveDataFileId: existing?.driveDataFileId,
    driveMidiasFolderId: existing?.driveMidiasFolderId,
    driveExportacoesFolderId: existing?.driveExportacoesFolderId,
    driveFolderName: existing?.driveFolderName,
    conflictInfo: existing?.conflictInfo,
    lastError: existing?.lastError,
    uploadedMediaNames: existing?.uploadedMediaNames,
    pendingMediaNames: existing?.pendingMediaNames,
    updatedAt: new Date().toISOString(),
  };
  await db.driveSyncMeta.put(nextMeta);
  emitOverview({
    metas: { ...overview.metas, [projectId]: nextMeta },
  });

  if (options?.skipDebounce) return;

  const prevTimer = debounceTimers.get(projectId);
  if (prevTimer) clearTimeout(prevTimer);

  if (!getAutoSyncFieldEnabled()) {
    debounceTimers.delete(projectId);
    return;
  }

  const timer = setTimeout(() => {
    debounceTimers.delete(projectId);
    if (canCallDriveNow() && getAutoSyncFieldEnabled()) {
      void uploadProjectToDrive(projectId).catch(() => {
        // Error captured inside meta/overview
      });
    }
  }, DRIVE_AUTO_SYNC_DEBOUNCE_MS);
  debounceTimers.set(projectId, timer);
}

export async function markProjectPhotoAdded(
  projectId: string,
  fileNames: string | string[],
  options?: { skipDebounce?: boolean },
): Promise<void> {
  if (!projectId) return;
  const list = Array.isArray(fileNames) ? fileNames : [fileNames];
  const normalized = list
    .map((n) => (n || '').trim().replace(/[\\/]+/g, '_'))
    .filter(Boolean);
  if (normalized.length === 0) return;

  const existing = await db.driveSyncMeta.get(projectId);
  const uploadedSet = new Set(
    (existing?.uploadedMediaNames ?? []).map((n) => n.toLowerCase()),
  );
  const pendingMap = new Map(
    (existing?.pendingMediaNames ?? []).map((n) => [n.toLowerCase(), n]),
  );

  for (const name of normalized) {
    const key = name.toLowerCase();
    if (!uploadedSet.has(key)) {
      pendingMap.set(key, name);
    }
  }

  const nextMeta: DriveSyncMetaRecord = {
    projectId,
    baseVersion: existing?.baseVersion ?? 0,
    remoteVersion: existing?.remoteVersion,
    lastSyncedAt: existing?.lastSyncedAt,
    lastRemoteUpdatedAt: existing?.lastRemoteUpdatedAt,
    lastRemoteDevice: existing?.lastRemoteDevice,
    lastSyncStatus: existing?.conflictInfo ? 'CONFLICT' : 'PENDING',
    localDirty: true,
    cachedLocally: true,
    driveFolderId: existing?.driveFolderId,
    driveDataFileId: existing?.driveDataFileId,
    driveMidiasFolderId: existing?.driveMidiasFolderId,
    driveExportacoesFolderId: existing?.driveExportacoesFolderId,
    driveFolderName: existing?.driveFolderName,
    conflictInfo: existing?.conflictInfo,
    lastError: existing?.lastError,
    uploadedMediaNames: existing?.uploadedMediaNames ?? [],
    pendingMediaNames: Array.from(pendingMap.values()),
    updatedAt: new Date().toISOString(),
  };
  await db.driveSyncMeta.put(nextMeta);
  emitOverview({
    metas: { ...overview.metas, [projectId]: nextMeta },
  });

  await markProjectLocalEdit(projectId, options);
}

export interface UploadProjectResult {
  status: 'SYNCED' | 'CONFLICT' | 'QUEUED_OFFLINE' | 'ERROR';
  version?: number;
  conflict?: DriveConflictInfo;
  error?: string;
}

export async function uploadProjectToDrive(
  projectId: string,
  opts?: {
    forceOverwrite?: boolean;
    api?: DriveApiOptions;
    manageSyncingFlag?: boolean;
  },
): Promise<UploadProjectResult> {
  const api = opts?.api;
  const manageSyncingFlag = opts?.manageSyncingFlag !== false;
  if (!api?.fetchImpl && !canCallDriveNow()) {
    await markProjectLocalEdit(projectId, { skipDebounce: true });
    return { status: 'QUEUED_OFFLINE' };
  }

  const project = await db.projects.get(projectId);
  if (!project) {
    return { status: 'ERROR', error: 'Projeto local não encontrado.' };
  }
  const existingMeta = await db.driveSyncMeta.get(projectId);
  const localBaseVersion = existingMeta?.baseVersion ?? 0;

  if (manageSyncingFlag) {
    emitOverview({
      isSyncing: true,
      lastSyncMessage: `Sincronizando "${project.name}"...`,
      lastSyncError: '',
    });
  } else {
    emitOverview({ lastSyncMessage: `Sincronizando "${project.name}"...` });
  }

  try {
    const { projectsFolderId, surveysFolderId } =
      await ensureDriveWorkspaceStructure(api);
    const { fileId: indexFileId, index } = await loadOrInitRemoteIndex(
      projectsFolderId,
      api,
    );
    const remoteEntry = index.projects.find((e) => e.id === projectId);

    if (!opts?.forceOverwrite) {
      const conflict = checkDriveVersionConflict(
        projectId,
        project.name,
        localBaseVersion,
        remoteEntry,
      );
      if (conflict) {
        const conflictMeta: DriveSyncMetaRecord = {
          projectId,
          baseVersion: localBaseVersion,
          remoteVersion: remoteEntry!.version,
          lastSyncedAt: existingMeta?.lastSyncedAt,
          lastRemoteUpdatedAt: remoteEntry!.updatedAt,
          lastRemoteDevice: remoteEntry!.lastDevice,
          lastSyncStatus: 'CONFLICT',
          localDirty: true,
          cachedLocally: true,
          driveFolderId: remoteEntry!.driveFolderId ?? existingMeta?.driveFolderId,
          driveDataFileId: existingMeta?.driveDataFileId,
          driveMidiasFolderId: existingMeta?.driveMidiasFolderId,
          driveExportacoesFolderId: existingMeta?.driveExportacoesFolderId,
          driveFolderName: remoteEntry!.folderName || existingMeta?.driveFolderName,
          conflictInfo: conflict,
          uploadedMediaNames: existingMeta?.uploadedMediaNames,
          pendingMediaNames: existingMeta?.pendingMediaNames,
          updatedAt: new Date().toISOString(),
        };
        await db.driveSyncMeta.put(conflictMeta);
        emitOverview({
          ...(manageSyncingFlag ? { isSyncing: false } : {}),
          metas: { ...overview.metas, [projectId]: conflictMeta },
          activeConflict: conflict,
          lastSyncMessage: `Conflito detectado em "${project.name}" (versão mais recente no Drive).`,
        });
        return { status: 'CONFLICT', conflict };
      }
    }

    const folderName =
      remoteEntry?.folderName ||
      existingMeta?.driveFolderName ||
      buildSurveyDriveFolderName(project.id, project.name);
    const { folderId, midiasFolderId, exportacoesFolderId } =
      await ensureSurveyFolderStructure(
        folderName,
        surveysFolderId,
        remoteEntry?.driveFolderId ?? existingMeta?.driveFolderId,
        api,
      );

    const data = await loadIsolatedProjectData(projectId);
    const mediaManifest: RemoteSurveyDataPayload['mediaManifest'] = [];

    // Incremental photo upload to midias/
    const existingMediaFiles = await listFilesInFolder(midiasFolderId, api);
    const existingMediaNames = new Set(
      existingMediaFiles.map((f) => f.name.toLowerCase()),
    );
    const confirmedUploadedNames = new Set<string>(
      (existingMeta?.uploadedMediaNames ?? []).map((n) => n.toLowerCase()),
    );

    let totalMediaBytes = 0;
    const uploadPhotoIfMissing = async (
      photo: {
        id: string;
        fileName?: string;
        relativePath?: string;
        localFileUri?: string;
        dataUrl?: string;
      },
      kind: 'POINT' | 'PRUNING',
      ownerId: string,
    ) => {
      const cleanName = (photo.fileName || `${kind}_${photo.id}.jpg`).replace(
        /[\\/]+/g,
        '_',
      );
      const cleanKey = cleanName.toLowerCase();
      mediaManifest.push({
        photoId: photo.id,
        fileName: cleanName,
        kind,
        ownerId,
      });
      if (existingMediaNames.has(cleanKey) || confirmedUploadedNames.has(cleanKey)) {
        const hit = existingMediaFiles.find(
          (f) => f.name.toLowerCase() === cleanKey,
        );
        totalMediaBytes += Number(hit?.size ?? 0);
        confirmedUploadedNames.add(cleanKey);
        return;
      }
      const dataUrl =
        photo.dataUrl && photo.dataUrl.startsWith('data:image/')
          ? photo.dataUrl
          : await readPhotoDataUrlFromDisk({
              id: photo.id,
              dataUrl: photo.dataUrl,
              relativePath: photo.relativePath,
              localFileUri: photo.localFileUri,
              fileName: cleanName,
              projectId,
            }).catch(() => null);
      if (!dataUrl) return;
      const blob = dataUrlToBlob(dataUrl, 'image/jpeg');
      totalMediaBytes += blob.size;
      try {
        await upsertBinaryFile(cleanName, midiasFolderId, blob, blob.type, undefined, api);
      } catch (photoErr) {
        const msg = photoErr instanceof Error ? photoErr.message : String(photoErr);
        throw new Error(`Upload foto midias/${cleanName}: ${msg}`);
      }
      existingMediaNames.add(cleanKey);
      confirmedUploadedNames.add(cleanKey);
    };

    for (const ph of data.photos) {
      await uploadPhotoIfMissing(ph, 'POINT', ph.pointId);
    }
    for (const pd of data.prunings) {
      for (const ph of getPruningPhotos(pd)) {
        await uploadPhotoIfMissing(ph, 'PRUNING', pd.id);
      }
    }

    const sanitizedPayload: RemoteSurveyDataPayload = {
      schemaVersion: 1,
      project,
      data: stripInlineImagesDeep(data),
      mediaManifest,
      exportedAt: new Date().toISOString(),
    };
    const jsonBytes = new TextEncoder().encode(JSON.stringify(sanitizedPayload)).byteLength;
    const uploadedDataMeta = await upsertJsonFile(
      DRIVE_DATA_FILENAME,
      folderId,
      sanitizedPayload,
      existingMeta?.driveDataFileId,
      api,
    );

    const nextVersion = Math.max(remoteEntry?.version ?? 0, localBaseVersion) + 1;
    const nowIso = new Date().toISOString();
    const newEntry: DriveCatalogEntry = {
      id: project.id,
      nome: project.name,
      version: nextVersion,
      updatedAt: nowIso,
      lastDevice: detectDriveDeviceKind(),
      tamanhoBytes: jsonBytes + totalMediaBytes,
      possuiMidia: mediaManifest.length > 0,
      quantidadePontos: data.points.length,
      status: project.serviceStatus ?? 'em_andamento',
      folderName,
      driveFolderId: folderId,
    };

    const nextProjects = index.projects.filter((e) => e.id !== project.id);
    nextProjects.push(newEntry);
    nextProjects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const nextIndex: DriveCatalogIndex = {
      schemaVersion: 1,
      rootFolder: DRIVE_ROOT_FOLDER_NAME,
      updatedAt: nowIso,
      projects: nextProjects,
    };
    await upsertJsonFile(DRIVE_INDEX_FILENAME, projectsFolderId, nextIndex, indexFileId, api);
    writeCachedCatalog(nextProjects);

    const remainingPendingMedia = (existingMeta?.pendingMediaNames ?? []).filter(
      (n) => !confirmedUploadedNames.has(n.toLowerCase()),
    );

    const syncedMeta: DriveSyncMetaRecord = {
      projectId,
      baseVersion: nextVersion,
      remoteVersion: nextVersion,
      lastSyncedAt: nowIso,
      lastRemoteUpdatedAt: nowIso,
      lastRemoteDevice: newEntry.lastDevice,
      lastSyncStatus: 'SYNCED',
      localDirty: false,
      cachedLocally: true,
      driveFolderId: folderId,
      driveDataFileId: uploadedDataMeta.id,
      driveMidiasFolderId: midiasFolderId,
      driveExportacoesFolderId: exportacoesFolderId,
      driveFolderName: folderName,
      conflictInfo: undefined,
      lastError: undefined,
      uploadedMediaNames: Array.from(confirmedUploadedNames),
      pendingMediaNames: remainingPendingMedia,
      updatedAt: nowIso,
    };
    await db.driveSyncMeta.put(syncedMeta);

    emitOverview({
      catalog: nextProjects,
      metas: { ...overview.metas, [projectId]: syncedMeta },
      ...(manageSyncingFlag ? { isSyncing: false } : {}),
      ...(overview.activeConflict?.projectId === projectId
        ? { activeConflict: null }
        : {}),
      lastSyncMessage: `"${project.name}" sincronizado (v${nextVersion})!`,
      lastSyncError: '',
    });
    return { status: 'SYNCED', version: nextVersion };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const failedMeta: DriveSyncMetaRecord = {
      projectId,
      baseVersion: localBaseVersion,
      remoteVersion: existingMeta?.remoteVersion,
      lastSyncedAt: existingMeta?.lastSyncedAt,
      lastRemoteUpdatedAt: existingMeta?.lastRemoteUpdatedAt,
      lastRemoteDevice: existingMeta?.lastRemoteDevice,
      lastSyncStatus: 'PENDING',
      localDirty: true,
      cachedLocally: true,
      driveFolderId: existingMeta?.driveFolderId,
      driveDataFileId: existingMeta?.driveDataFileId,
      driveMidiasFolderId: existingMeta?.driveMidiasFolderId,
      driveExportacoesFolderId: existingMeta?.driveExportacoesFolderId,
      driveFolderName: existingMeta?.driveFolderName,
      lastError: errMsg,
      uploadedMediaNames: existingMeta?.uploadedMediaNames,
      pendingMediaNames: existingMeta?.pendingMediaNames,
      updatedAt: new Date().toISOString(),
    };
    await db.driveSyncMeta.put(failedMeta);
    emitOverview({
      ...(manageSyncingFlag ? { isSyncing: false } : {}),
      metas: { ...overview.metas, [projectId]: failedMeta },
      lastSyncMessage: `Falha ao sincronizar "${project.name}": ${errMsg}`,
      lastSyncError: errMsg,
    });
    return { status: 'ERROR', error: errMsg };
  } finally {
    if (manageSyncingFlag) {
      emitOverview({ isSyncing: false });
    }
  }
}

export async function downloadProjectFromDrive(
  projectId: string,
  api?: DriveApiOptions,
): Promise<Project> {
  const entry = overview.catalog.find((e) => e.id === projectId);
  const existingMeta = await db.driveSyncMeta.get(projectId);
  const folderName = entry?.folderName || existingMeta?.driveFolderName;
  if (!entry && !folderName) {
    throw new Error('Projeto não encontrado no catálogo do Drive.');
  }

  emitOverview({
    isSyncing: true,
    lastSyncMessage: `Baixando "${entry?.nome || projectId}" do Google Drive...`,
  });

  try {
    const { surveysFolderId } = await ensureDriveWorkspaceStructure(api);
    const { folderId, midiasFolderId, exportacoesFolderId } =
      await ensureSurveyFolderStructure(
        folderName || buildSurveyDriveFolderName(projectId, entry?.nome || projectId),
        surveysFolderId,
        entry?.driveFolderId ?? existingMeta?.driveFolderId,
        api,
      );

    const dataFile = await findFileInFolder(DRIVE_DATA_FILENAME, folderId, api);
    if (!dataFile?.id) {
      throw new Error('Arquivo dados.json não encontrado na pasta do projeto no Drive.');
    }

    const payload = await downloadJsonFile<RemoteSurveyDataPayload>(dataFile.id, api);
    const project = payload.project;
    const data = payload.data;

    // Download media files on demand
    const mediaFiles = await listFilesInFolder(midiasFolderId, api);
    const mediaByName = new Map(mediaFiles.map((f) => [f.name.toLowerCase(), f]));
    const restoredPhotos: FieldPhoto[] = [];

    for (const ph of data.photos ?? []) {
      const targetName = (ph.fileName || `POINT_${ph.id}.jpg`).replace(/[\\/]+/g, '_');
      const remoteMedia = mediaByName.get(targetName.toLowerCase());
      if (remoteMedia?.id) {
        try {
          const blob = await downloadBinaryFile(remoteMedia.id, api);
          const dataUrl = await blobToDataUrl(blob);
          if (Capacitor.isNativePlatform()) {
            const saved = await persistPhotoBytesToMediaDir(
              project.id,
              project.name,
              targetName,
              dataUrl,
              ph.id,
            );
            restoredPhotos.push({
              ...ph,
              fileName: saved.fileName,
              relativePath: saved.relativePath,
              localFileUri: saved.localFileUri,
              dataUrl: '',
            });
          } else {
            restoredPhotos.push({ ...ph, dataUrl });
          }
          continue;
        } catch {
          // Keep metadata even if single media fails
        }
      }
      restoredPhotos.push(ph);
    }

    // Replace local isolated project records atomically
    await deleteProjectCascade(project.id).catch(() => {});
    await db.projects.put(project);
    if (data.points?.length) await db.points.bulkPut(data.points);
    if (data.spans?.length) await db.spans.bulkPut(data.spans);
    if (data.fences?.length) await db.fences.bulkPut(data.fences);
    if (data.annotations?.length) await db.croquiAnnotations.bulkPut(data.annotations);
    if (restoredPhotos.length) await db.photos.bulkPut(restoredPhotos);
    if (data.tracks?.length) await db.tracks.bulkPut(data.tracks);
    if (data.prunings?.length) await db.prunings.bulkPut(data.prunings);
    if (data.serviceDrops?.length) await db.serviceDrops.bulkPut(data.serviceDrops);
    if (data.clearances?.length) await db.clearances.bulkPut(data.clearances);
    if (data.chatMessages?.length) await db.chatMessages.bulkPut(data.chatMessages);
    if (data.manualSketches?.length) await db.manualSketches.bulkPut(data.manualSketches);
    if (data.vectorDrawings?.length) await db.vectorDrawings.bulkPut(data.vectorDrawings);
    if (data.technicalSections?.length) await db.technicalSections.bulkPut(data.technicalSections);
    if (data.highwayOccupations?.length) await db.highwayOccupations.bulkPut(data.highwayOccupations);
    if (data.transmissionCrossings?.length) await db.transmissionCrossings.bulkPut(data.transmissionCrossings);
    if (data.cemigBlocks?.length) await db.cemigBlocks.bulkPut(data.cemigBlocks);

    const nowIso = new Date().toISOString();
    const version = entry?.version ?? existingMeta?.remoteVersion ?? 1;
    const syncedMeta: DriveSyncMetaRecord = {
      projectId: project.id,
      baseVersion: version,
      remoteVersion: version,
      lastSyncedAt: nowIso,
      lastRemoteUpdatedAt: entry?.updatedAt ?? nowIso,
      lastRemoteDevice: entry?.lastDevice,
      lastSyncStatus: 'SYNCED',
      localDirty: false,
      cachedLocally: true,
      driveFolderId: folderId,
      driveDataFileId: dataFile.id,
      driveMidiasFolderId: midiasFolderId,
      driveExportacoesFolderId: exportacoesFolderId,
      driveFolderName: folderName || buildSurveyDriveFolderName(project.id, project.name),
      conflictInfo: undefined,
      lastError: undefined,
      uploadedMediaNames: mediaFiles.map((f) => f.name.toLowerCase()),
      pendingMediaNames: [],
      updatedAt: nowIso,
    };
    await db.driveSyncMeta.put(syncedMeta);

    emitOverview({
      isSyncing: false,
      metas: { ...overview.metas, [project.id]: syncedMeta },
      ...(overview.activeConflict?.projectId === project.id
        ? { activeConflict: null }
        : {}),
      lastSyncMessage: `"${project.name}" baixado do Drive (v${version})!`,
    });
    return project;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    emitOverview({
      isSyncing: false,
      lastSyncMessage: `Erro ao baixar do Drive: ${msg}`,
    });
    throw err;
  }
}

export async function resolveConflictSaveAsSeparateCopy(
  projectId: string,
  api?: DriveApiOptions,
): Promise<{ copyProject: Project | null; downloadedProject: Project | null }> {
  const copy = await duplicateProjectWithData(projectId);
  if (copy) {
    const device = detectDriveDeviceKind();
    const stamp = new Date().toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    copy.name = `${copy.name.replace(/\s*\(Cópia\)\s*$/i, '')} (Cópia ${device} ${stamp})`;
    await db.projects.put(copy);
    await markProjectLocalEdit(copy.id, { skipDebounce: true });
    if (canCallDriveNow() || api?.fetchImpl) {
      await uploadProjectToDrive(copy.id, { api });
    }
  }
  let downloaded: Project | null = null;
  if (canCallDriveNow() || api?.fetchImpl) {
    downloaded = await downloadProjectFromDrive(projectId, api).catch(() => null);
  }
  clearActiveDriveConflict();
  return { copyProject: copy, downloadedProject: downloaded };
}

export async function clearLocalProjectCache(projectId: string): Promise<void> {
  const meta = await db.driveSyncMeta.get(projectId);
  await deleteProjectCascade(projectId);
  if (meta) {
    const updatedMeta: DriveSyncMetaRecord = {
      ...meta,
      cachedLocally: false,
      localDirty: false,
      lastSyncStatus: 'CLOUD_ONLY',
      conflictInfo: undefined,
      updatedAt: new Date().toISOString(),
    };
    await db.driveSyncMeta.put(updatedMeta);
    emitOverview({
      metas: { ...overview.metas, [projectId]: updatedMeta },
      lastSyncMessage: 'Cópia local removida. O projeto segue seguro no Google Drive.',
    });
  }
}

export async function enqueueOrUploadExportToDrive(
  params: {
    projectId: string;
    projectName: string;
    filename: string;
    blob: Blob;
    mimeType: string;
  },
  api?: DriveApiOptions,
): Promise<'UPLOADED' | 'QUEUED_PENDING'> {
  const { projectId, projectName, filename, blob, mimeType } = params;
  const safeName = (filename || 'exportacao.bin').replace(/[\\/]+/g, '_');

  let directUploadError = '';
  const tryDirectUpload = api?.fetchImpl || canCallDriveNow();
  if (tryDirectUpload) {
    try {
      const { surveysFolderId } = await ensureDriveWorkspaceStructure(api);
      const meta = await db.driveSyncMeta.get(projectId);
      const remoteEntry = overview.catalog.find((e) => e.id === projectId);
      const folderName =
        remoteEntry?.folderName ||
        meta?.driveFolderName ||
        buildSurveyDriveFolderName(projectId, projectName);
      const { exportacoesFolderId } = await ensureSurveyFolderStructure(
        folderName,
        surveysFolderId,
        remoteEntry?.driveFolderId ?? meta?.driveFolderId,
        api,
      );
      await upsertBinaryFile(
        safeName,
        exportacoesFolderId,
        blob,
        mimeType || blob.type || 'application/octet-stream',
        undefined,
        api,
      );
      const stalePending = await db.driveExportQueue
        .where('projectId')
        .equals(projectId)
        .toArray();
      const staleIds = stalePending
        .filter(
          (r) =>
            r.status === 'PENDING' &&
            r.filename.toLowerCase() === safeName.toLowerCase(),
        )
        .map((r) => r.id);
      if (staleIds.length > 0) {
        await db.driveExportQueue.bulkDelete(staleIds);
      }
      const uploadedRec: DriveExportQueueRecord = {
        id: `dexp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        projectId,
        projectName,
        filename: safeName,
        mimeType: mimeType || blob.type || 'application/octet-stream',
        sizeBytes: blob.size,
        blob: new Blob([]),
        status: 'UPLOADED',
        createdAt: new Date().toISOString(),
        uploadedAt: new Date().toISOString(),
      };
      await db.driveExportQueue.put(uploadedRec);
      await loadDriveLocalState();
      emitOverview({
        lastSyncMessage: `"${safeName}" enviado para exportacoes/ no Google Drive!`,
        lastSyncError: '',
      });
      return 'UPLOADED';
    } catch (err) {
      directUploadError = err instanceof Error ? err.message : String(err);
    }
  }

  const existingProjectQueue = await db.driveExportQueue
    .where('projectId')
    .equals(projectId)
    .toArray();
  const existingPending = existingProjectQueue.find(
    (r) =>
      r.status === 'PENDING' &&
      r.filename.toLowerCase() === safeName.toLowerCase(),
  );

  const nowIso = new Date().toISOString();
  const resolvedMime = mimeType || blob.type || 'application/octet-stream';
  const queuedRec: DriveExportQueueRecord = existingPending
    ? {
        ...existingPending,
        projectName,
        filename: safeName,
        mimeType: resolvedMime,
        sizeBytes: blob.size,
        blob,
        status: 'PENDING',
        errorMessage: directUploadError || undefined,
        createdAt: nowIso,
      }
    : {
        id: `dexp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        projectId,
        projectName,
        filename: safeName,
        mimeType: resolvedMime,
        sizeBytes: blob.size,
        blob,
        status: 'PENDING',
        errorMessage: directUploadError || undefined,
        createdAt: nowIso,
      };
  await db.driveExportQueue.put(queuedRec);
  await loadDriveLocalState();
  emitOverview({
    lastSyncMessage: directUploadError
      ? `Falha ao enviar "${safeName}": ${directUploadError}`
      : `"${safeName}" salvo na fila Pendente de envio para o Drive.`,
    ...(directUploadError ? { lastSyncError: directUploadError } : {}),
  });
  return 'QUEUED_PENDING';
}

export async function flushPendingDriveSyncNow(api?: DriveApiOptions): Promise<{
  uploadedProjects: number;
  conflicts: number;
  uploadedExports: number;
  failedProjects: number;
  failedExports: number;
  errors: string[];
  skippedReason?: string;
}> {
  if (!api?.fetchImpl && !canCallDriveNow()) {
    const auth = getDriveAuthState();
    const skippedReason = !isOnlineNow()
      ? 'Sem internet — itens mantidos na fila offline.'
      : !auth.signedIn
        ? 'Google Drive desconectado — faça login para sincronizar.'
        : 'Sessão Google expirada — toque em Conectar conta Google.';
    emitOverview({
      isSyncing: false,
      lastSyncMessage: skippedReason,
      ...(auth.tokenExpired ? { lastSyncError: skippedReason } : {}),
    });
    return {
      uploadedProjects: 0,
      conflicts: 0,
      uploadedExports: 0,
      failedProjects: 0,
      failedExports: 0,
      errors: [],
      skippedReason,
    };
  }
  emitOverview({
    isSyncing: true,
    lastSyncMessage: 'Sincronizando fila pendente...',
    lastSyncError: '',
  });
  let uploadedProjects = 0;
  let conflicts = 0;
  let uploadedExports = 0;
  let failedProjects = 0;
  let failedExports = 0;
  const errors: string[] = [];

  try {
    try {
      await refreshDriveCatalog({ ...api, throwOnError: true });
    } catch (catErr) {
      const catMsg = catErr instanceof Error ? catErr.message : String(catErr);
      errors.push(`Catálogo: ${catMsg}`);
    }

    const allMetas = await db.driveSyncMeta.toArray();
    for (const m of allMetas) {
      if (!m.localDirty || !m.cachedLocally) continue;
      const res = await uploadProjectToDrive(m.projectId, {
        api,
        manageSyncingFlag: false,
      });
      if (res.status === 'SYNCED') {
        uploadedProjects += 1;
      } else if (res.status === 'CONFLICT') {
        conflicts += 1;
      } else if (res.status === 'ERROR') {
        failedProjects += 1;
        errors.push(res.error || `Erro ao enviar projeto ${m.projectId}.`);
      }
    }

    const pendingExports = await db.driveExportQueue
      .where('status')
      .equals('PENDING')
      .toArray();

    for (const item of pendingExports) {
      try {
        await db.driveExportQueue.update(item.id, { status: 'UPLOADING' });
        const { surveysFolderId } = await ensureDriveWorkspaceStructure(api);
        const meta = await db.driveSyncMeta.get(item.projectId);
        const remoteEntry = overview.catalog.find((e) => e.id === item.projectId);
        const folderName =
          remoteEntry?.folderName ||
          meta?.driveFolderName ||
          buildSurveyDriveFolderName(item.projectId, item.projectName);
        const { exportacoesFolderId } = await ensureSurveyFolderStructure(
          folderName,
          surveysFolderId,
          remoteEntry?.driveFolderId ?? meta?.driveFolderId,
          api,
        );
        await upsertBinaryFile(
          item.filename,
          exportacoesFolderId,
          item.blob,
          item.mimeType,
          undefined,
          api,
        );
        await db.driveExportQueue.update(item.id, {
          status: 'UPLOADED',
          blob: new Blob([]),
          uploadedAt: new Date().toISOString(),
          errorMessage: undefined,
        });
        uploadedExports += 1;
      } catch (err) {
        const expErr = err instanceof Error ? err.message : String(err);
        failedExports += 1;
        errors.push(`Exportação "${item.filename}": ${expErr}`);
        await db.driveExportQueue.update(item.id, {
          status: 'PENDING',
          errorMessage: expErr,
        });
      }
    }

    await loadDriveLocalState();
    emitOverview({
      isSyncing: false,
      lastSyncError: errors.length > 0 ? errors.join(' | ') : '',
      lastSyncMessage:
        errors.length > 0
          ? `Falha ao sincronizar: ${errors[0]}`
          : conflicts > 0
            ? `Sincronização concluída com ${conflicts} conflito(s) aguardando decisão.`
            : uploadedProjects === 0 && uploadedExports === 0
              ? 'Tudo já está sincronizado com o Google Drive.'
              : `Sincronização concluída: ${uploadedProjects} projeto(s), ${uploadedExports} exportação(ões).`,
    });
  } catch (fatalErr) {
    const msg = fatalErr instanceof Error ? fatalErr.message : String(fatalErr);
    errors.push(msg);
    emitOverview({
      isSyncing: false,
      lastSyncError: msg,
      lastSyncMessage: `Falha ao sincronizar: ${msg}`,
    });
  } finally {
    emitOverview({ isSyncing: false });
  }

  return {
    uploadedProjects,
    conflicts,
    uploadedExports,
    failedProjects,
    failedExports,
    errors,
  };
}
