import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { db } from '../db/database';
import {
  deleteProjectCascade,
  duplicateProjectWithData,
  loadIsolatedProjectData,
  persistIsolatedServiceSnapshot,
  type IsolatedProjectData,
} from '../db/projectService';
import type { AttachedPhoto, FieldPhoto, Project, PruningRecord } from '../types/models';
import {
  detectDriveDeviceKind,
  getDriveAuthState,
} from './driveAuth';
import {
  DRIVE_AUTO_SYNC_DEBOUNCE_MS,
  DRIVE_AUTO_SYNC_FIELD_KEY,
  DRIVE_DATA_FILENAME,
  DRIVE_EXPORTS_SUBFOLDER,
  DRIVE_INDEX_FILENAME,
  DRIVE_MEDIA_SUBFOLDER,
  DRIVE_ROOT_FOLDER_NAME,
  type ClearLocalCacheEligibility,
  type ClearLocalCacheResult,
  type DriveCatalogEntry,
  type DriveCatalogIndex,
  type DriveConflictInfo,
  type DriveExportQueueRecord,
  type DriveExportSubfolder,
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
  ensureFolder,
  ensureSurveyFolderStructure,
  findFileInFolder,
  listFilesInFolder,
  upsertBinaryFile,
  upsertJsonFile,
  type DriveApiOptions,
  type DriveFileMeta,
} from './googleDriveApi';
import {
  persistPhotoBytesToMediaDir,
  readPhotoDataUrlFromDisk,
} from './nativeCameraService';
import { getPruningPhotos, normalizePruningPhotos } from './photoAttachments';
import { mergeDriveSurveyPayloads } from './driveMerge';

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
    driveFileId?: string;
    uploaded?: boolean;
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
  wifiClientDrivePaused: false,
  wifiHostName: '',
  activeConflict: null,
  lastSyncMessage: '',
  lastSyncError: '',
};

let wifiClientDrivePaused = false;
let wifiClientHostName = '';

const overviewListeners = new Set<(state: DriveSyncOverviewState) => void>();
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function getWifiClientBlockedMessage(hostName?: string): string {
  const name = (hostName || wifiClientHostName || 'Host').trim() || 'Host';
  return `Sincronização gerenciada pelo host (${name}) durante a sessão Wi-Fi.`;
}

export function getWifiClientDrivePauseState(): { paused: boolean; hostName: string } {
  return { paused: wifiClientDrivePaused, hostName: wifiClientHostName };
}

export function setWifiClientDrivePaused(paused: boolean, hostName?: string): void {
  for (const timer of debounceTimers.values()) {
    clearTimeout(timer);
  }
  debounceTimers.clear();
  if (paused) {
    wifiClientDrivePaused = true;
    wifiClientHostName = (hostName || 'Host').trim() || 'Host';
    emitOverview({
      wifiClientDrivePaused: true,
      wifiHostName: wifiClientHostName,
      lastSyncMessage: getWifiClientBlockedMessage(wifiClientHostName),
    });
  } else {
    wifiClientDrivePaused = false;
    wifiClientHostName = '';
    emitOverview({
      wifiClientDrivePaused: false,
      wifiHostName: '',
    });
  }
}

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
        nextStatus === 'CONFLICT' && prev?.conflictInfo?.conflictingPoints?.length
          ? prev.conflictInfo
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
        uploadedMediaFileIds: prev?.uploadedMediaFileIds,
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
  if (wifiClientDrivePaused) {
    const prevTimer = debounceTimers.get(projectId);
    if (prevTimer) {
      clearTimeout(prevTimer);
      debounceTimers.delete(projectId);
    }
    return;
  }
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
    uploadedMediaFileIds: existing?.uploadedMediaFileIds,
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
  if (wifiClientDrivePaused) return;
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
    uploadedMediaFileIds: existing?.uploadedMediaFileIds,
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
  status: 'SYNCED' | 'CONFLICT' | 'QUEUED_OFFLINE' | 'PAUSED_WIFI_CLIENT' | 'ERROR';
  version?: number;
  conflict?: DriveConflictInfo;
  mergedFromRemote?: boolean;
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
  if (!api?.fetchImpl && wifiClientDrivePaused) {
    const msg = getWifiClientBlockedMessage();
    emitOverview({ lastSyncMessage: msg });
    return { status: 'PAUSED_WIFI_CLIENT', error: msg };
  }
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

    let projectToUpload: Project = project;
    let dataToUpload: IsolatedProjectData = await loadIsolatedProjectData(projectId);
    let mergedFromRemote = false;

    if (!opts?.forceOverwrite) {
      const versionConflict = checkDriveVersionConflict(
        projectId,
        project.name,
        localBaseVersion,
        remoteEntry,
      );
      if (versionConflict && remoteEntry) {
        let remotePayload: RemoteSurveyDataPayload | null = null;
        try {
          const resolved = await resolveRemoteSurveyFolderForDownload(
            projectId,
            remoteEntry,
            existingMeta,
            surveysFolderId,
            api,
          );
          remotePayload = await downloadJsonFile<RemoteSurveyDataPayload>(
            resolved.dataFile.id,
            api,
          );
        } catch {
          remotePayload = null;
        }

        if (!remotePayload || !remotePayload.project || !remotePayload.data) {
          const conflictMeta: DriveSyncMetaRecord = {
            projectId,
            baseVersion: localBaseVersion,
            remoteVersion: remoteEntry.version,
            lastSyncedAt: existingMeta?.lastSyncedAt,
            lastRemoteUpdatedAt: remoteEntry.updatedAt,
            lastRemoteDevice: remoteEntry.lastDevice,
            lastSyncStatus: 'CONFLICT',
            localDirty: true,
            cachedLocally: true,
            driveFolderId: remoteEntry.driveFolderId ?? existingMeta?.driveFolderId,
            driveDataFileId: existingMeta?.driveDataFileId,
            driveMidiasFolderId: existingMeta?.driveMidiasFolderId,
            driveExportacoesFolderId: existingMeta?.driveExportacoesFolderId,
            driveFolderName: remoteEntry.folderName || existingMeta?.driveFolderName,
            conflictInfo: versionConflict,
            uploadedMediaNames: existingMeta?.uploadedMediaNames,
            uploadedMediaFileIds: existingMeta?.uploadedMediaFileIds,
            pendingMediaNames: existingMeta?.pendingMediaNames,
            updatedAt: new Date().toISOString(),
          };
          await db.driveSyncMeta.put(conflictMeta);
          emitOverview({
            ...(manageSyncingFlag ? { isSyncing: false } : {}),
            metas: { ...overview.metas, [projectId]: conflictMeta },
            activeConflict: versionConflict,
            lastSyncMessage: `Conflito detectado em "${project.name}" (versão mais recente no Drive).`,
          });
          return { status: 'CONFLICT', conflict: versionConflict };
        }

        const mergeResult = mergeDriveSurveyPayloads({
          localProject: project,
          localData: dataToUpload,
          remoteProject: remotePayload.project,
          remoteData: remotePayload.data,
          lastSyncedAt: existingMeta?.lastSyncedAt,
        });

        if (mergeResult.incompatibleConflicts.length > 0) {
          const summary = mergeResult.incompatibleConflicts
            .slice(0, 5)
            .map((c) => `${c.pointCode} (${c.fields.join(', ')})`)
            .join('; ');
          const detailedConflict: DriveConflictInfo = {
            ...versionConflict,
            conflictSummary: `Alteração simultânea incompatível: ${summary}`,
            conflictingPoints: mergeResult.incompatibleConflicts,
          };
          const conflictMeta: DriveSyncMetaRecord = {
            projectId,
            baseVersion: localBaseVersion,
            remoteVersion: remoteEntry.version,
            lastSyncedAt: existingMeta?.lastSyncedAt,
            lastRemoteUpdatedAt: remoteEntry.updatedAt,
            lastRemoteDevice: remoteEntry.lastDevice,
            lastSyncStatus: 'CONFLICT',
            localDirty: true,
            cachedLocally: true,
            driveFolderId: remoteEntry.driveFolderId ?? existingMeta?.driveFolderId,
            driveDataFileId: existingMeta?.driveDataFileId,
            driveMidiasFolderId: existingMeta?.driveMidiasFolderId,
            driveExportacoesFolderId: existingMeta?.driveExportacoesFolderId,
            driveFolderName: remoteEntry.folderName || existingMeta?.driveFolderName,
            conflictInfo: detailedConflict,
            uploadedMediaNames: existingMeta?.uploadedMediaNames,
            uploadedMediaFileIds: existingMeta?.uploadedMediaFileIds,
            pendingMediaNames: existingMeta?.pendingMediaNames,
            updatedAt: new Date().toISOString(),
          };
          await db.driveSyncMeta.put(conflictMeta);
          emitOverview({
            ...(manageSyncingFlag ? { isSyncing: false } : {}),
            metas: { ...overview.metas, [projectId]: conflictMeta },
            activeConflict: detailedConflict,
            lastSyncMessage: `Conflito simultâneo em "${project.name}": ${summary}`,
          });
          return { status: 'CONFLICT', conflict: detailedConflict };
        }

        // Persist merged result locally so both devices converge without losing points or croqui work
        projectToUpload = mergeResult.mergedProject;
        dataToUpload = mergeResult.mergedData;
        mergedFromRemote = true;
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
            await db.projects.put(projectToUpload);
            if (dataToUpload.points.length) await db.points.bulkPut(dataToUpload.points);
            if (dataToUpload.spans.length) await db.spans.bulkPut(dataToUpload.spans);
            if (dataToUpload.fences.length) await db.fences.bulkPut(dataToUpload.fences);
            if (dataToUpload.annotations.length) {
              await db.croquiAnnotations.bulkPut(dataToUpload.annotations);
            }
            if (dataToUpload.photos.length) await db.photos.bulkPut(dataToUpload.photos);
            if (dataToUpload.tracks.length) await db.tracks.bulkPut(dataToUpload.tracks);
            if (dataToUpload.prunings.length) await db.prunings.bulkPut(dataToUpload.prunings);
            if (dataToUpload.serviceDrops.length) {
              await db.serviceDrops.bulkPut(dataToUpload.serviceDrops);
            }
            if (dataToUpload.clearances.length) {
              await db.clearances.bulkPut(dataToUpload.clearances);
            }
            if (dataToUpload.chatMessages.length) {
              await db.chatMessages.bulkPut(dataToUpload.chatMessages);
            }
            if (dataToUpload.manualSketches?.length) {
              await db.manualSketches.bulkPut(dataToUpload.manualSketches);
            }
            if (dataToUpload.vectorDrawings?.length) {
              await db.vectorDrawings.bulkPut(dataToUpload.vectorDrawings);
            }
            if (dataToUpload.technicalSections?.length) {
              await db.technicalSections.bulkPut(dataToUpload.technicalSections);
            }
            if (dataToUpload.highwayOccupations?.length) {
              await db.highwayOccupations.bulkPut(dataToUpload.highwayOccupations);
            }
            if (dataToUpload.transmissionCrossings?.length) {
              await db.transmissionCrossings.bulkPut(dataToUpload.transmissionCrossings);
            }
            if (dataToUpload.cemigBlocks?.length) {
              await db.cemigBlocks.bulkPut(dataToUpload.cemigBlocks);
            }
          },
        );
        persistIsolatedServiceSnapshot(projectToUpload, dataToUpload);
      }
    }

    const folderName =
      remoteEntry?.folderName ||
      existingMeta?.driveFolderName ||
      buildSurveyDriveFolderName(projectToUpload.id, projectToUpload.name);
    const { folderId, exportacoesFolderId } =
      await ensureSurveyFolderStructure(
        folderName,
        surveysFolderId,
        remoteEntry?.driveFolderId ?? existingMeta?.driveFolderId ?? projectToUpload.driveFolderId,
        api,
      );
    // Pasta única de destino das fotos individuais no Google Drive: exportacoes/Fotos/
    const fotosFolderId = await ensureFolder('Fotos', exportacoesFolderId, api);

    const data = dataToUpload;
    const mediaManifest: RemoteSurveyDataPayload['mediaManifest'] = [];

    // Incremental photo upload ONCE to exportacoes/Fotos/ (never duplicate in midias/)
    const existingMediaFiles = await listFilesInFolder(fotosFolderId, api);
    const existingMediaByName = new Map(
      existingMediaFiles.map((f) => [f.name.toLowerCase(), f]),
    );
    const uploadedFileIds: Record<string, string> = {
      ...(existingMeta?.uploadedMediaFileIds ?? {}),
    };
    const confirmedUploadedNames = new Set<string>([
      ...(existingMeta?.uploadedMediaNames ?? []).map((n) => n.toLowerCase()),
      ...Object.keys(uploadedFileIds).map((k) => k.toLowerCase()),
    ]);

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
      const remoteHit = existingMediaByName.get(cleanKey);
      const knownFileId = remoteHit?.id || uploadedFileIds[cleanKey];

      if (remoteHit || knownFileId || confirmedUploadedNames.has(cleanKey)) {
        if (knownFileId) uploadedFileIds[cleanKey] = knownFileId;
        confirmedUploadedNames.add(cleanKey);
        totalMediaBytes += Number(remoteHit?.size ?? 0);
        mediaManifest.push({
          photoId: photo.id,
          fileName: cleanName,
          kind,
          ownerId,
          ...(knownFileId ? { driveFileId: knownFileId } : {}),
          uploaded: true,
        });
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
      if (!dataUrl) {
        mediaManifest.push({
          photoId: photo.id,
          fileName: cleanName,
          kind,
          ownerId,
          uploaded: false,
        });
        return;
      }
      const blob = dataUrlToBlob(dataUrl, 'image/jpeg');
      totalMediaBytes += blob.size;
      let uploadedMeta: DriveFileMeta;
      try {
        uploadedMeta = await upsertBinaryFile(
          cleanName,
          fotosFolderId,
          blob,
          blob.type,
          undefined,
          api,
        );
      } catch (photoErr) {
        const msg = photoErr instanceof Error ? photoErr.message : String(photoErr);
        throw new Error(`Upload foto exportacoes/Fotos/${cleanName}: ${msg}`);
      }
      existingMediaByName.set(cleanKey, uploadedMeta);
      uploadedFileIds[cleanKey] = uploadedMeta.id;
      confirmedUploadedNames.add(cleanKey);
      mediaManifest.push({
        photoId: photo.id,
        fileName: cleanName,
        kind,
        ownerId,
        driveFileId: uploadedMeta.id,
        uploaded: true,
      });
    };

    for (const ph of data.photos) {
      await uploadPhotoIfMissing(ph, 'POINT', ph.pointId);
    }
    for (const pd of data.prunings) {
      for (const ph of getPruningPhotos(pd)) {
        await uploadPhotoIfMissing(ph, 'PRUNING', pd.id);
      }
    }

    const projectWithFolder: Project =
      projectToUpload.driveFolderId === folderId
        ? projectToUpload
        : { ...projectToUpload, driveFolderId: folderId };
    if (projectToUpload.driveFolderId !== folderId) {
      await db.projects.put(projectWithFolder).catch(() => {});
    }

    const sanitizedPayload: RemoteSurveyDataPayload = {
      schemaVersion: 1,
      project: projectWithFolder,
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
      driveMidiasFolderId: fotosFolderId,
      driveExportacoesFolderId: exportacoesFolderId,
      driveFolderName: folderName,
      conflictInfo: undefined,
      lastError: undefined,
      uploadedMediaNames: Array.from(confirmedUploadedNames),
      uploadedMediaFileIds: uploadedFileIds,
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
      lastSyncMessage: mergedFromRemote
        ? `"${project.name}" mesclado por ponto e sincronizado (v${nextVersion})!`
        : `"${project.name}" sincronizado (v${nextVersion})!`,
      lastSyncError: '',
    });
    return { status: 'SYNCED', version: nextVersion, mergedFromRemote };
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
      uploadedMediaFileIds: existingMeta?.uploadedMediaFileIds,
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

const FOLDER_MIME = 'application/vnd.google-apps.folder';

function sanitizeMediaSegment(raw: string, fallback = 'srv'): string {
  const clean = (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return clean || fallback;
}

function estimateStringBytes(str: string | undefined): number {
  if (!str) return 0;
  try {
    return new TextEncoder().encode(str).byteLength;
  } catch {
    return str.length;
  }
}

function sumInlineImagesBytes(value: unknown): number {
  if (typeof value === 'string') {
    if (value.startsWith('data:image/')) {
      const commaIdx = value.indexOf(',');
      const b64Len = commaIdx >= 0 ? value.length - commaIdx - 1 : value.length;
      return Math.max(0, Math.floor((b64Len * 3) / 4));
    }
    return 0;
  }
  if (Array.isArray(value)) {
    let total = 0;
    for (const item of value) total += sumInlineImagesBytes(item);
    return total;
  }
  if (value && typeof value === 'object') {
    let total = 0;
    for (const v of Object.values(value as Record<string, unknown>)) {
      total += sumInlineImagesBytes(v);
    }
    return total;
  }
  return 0;
}

async function resolveRemoteSurveyFolderForDownload(
  projectId: string,
  entry: DriveCatalogEntry | undefined,
  existingMeta: DriveSyncMetaRecord | undefined,
  surveysFolderId: string,
  api?: DriveApiOptions,
): Promise<{
  folderId: string;
  folderName: string;
  dataFile: DriveFileMeta;
  midiasFolderId?: string;
  legacyMidiasFolderId?: string;
  exportacoesFolderId?: string;
  fotosFolderId?: string;
}> {
  const candidateIds = Array.from(
    new Set(
      [entry?.driveFolderId, existingMeta?.driveFolderId].filter(
        (v): v is string => Boolean(v && v.trim()),
      ),
    ),
  );

  let foundFolderId = '';
  let foundFolderName =
    entry?.folderName ||
    existingMeta?.driveFolderName ||
    buildSurveyDriveFolderName(projectId, entry?.nome || projectId);
  let dataFile: DriveFileMeta | null = null;

  for (const candId of candidateIds) {
    try {
      const hit = await findFileInFolder(DRIVE_DATA_FILENAME, candId, api);
      if (hit?.id) {
        foundFolderId = candId;
        dataFile = hit;
        break;
      }
    } catch {
      // Try next candidate folder
    }
  }

  if (!dataFile) {
    const candidateNames = Array.from(
      new Set(
        [
          entry?.folderName,
          existingMeta?.driveFolderName,
          buildSurveyDriveFolderName(projectId, entry?.nome || projectId),
          projectId,
          entry?.nome,
        ].filter((v): v is string => Boolean(v && v.trim())),
      ),
    );

    for (const candName of candidateNames) {
      const folderMeta = await findFileInFolder(candName, surveysFolderId, {
        ...api,
        mimeType: FOLDER_MIME,
      });
      if (!folderMeta?.id) continue;
      const hit = await findFileInFolder(DRIVE_DATA_FILENAME, folderMeta.id, api);
      if (hit?.id) {
        foundFolderId = folderMeta.id;
        foundFolderName = folderMeta.name || candName;
        dataFile = hit;
        break;
      }
    }
  }

  if (!dataFile) {
    const subfolders = await listFilesInFolder(surveysFolderId, api);
    const idLower = projectId.toLowerCase();
    const safeIdLower = sanitizeMediaSegment(projectId, '').toLowerCase();
    const safeNameLower = sanitizeMediaSegment(entry?.nome || '', '').toLowerCase();
    const matchedFolders = subfolders.filter((f) => {
      if (f.mimeType !== FOLDER_MIME) return false;
      const n = (f.name || '').toLowerCase();
      return (
        n === idLower ||
        (safeIdLower.length > 0 && n.endsWith(`__${safeIdLower}`)) ||
        n.endsWith(`__${idLower}`) ||
        (safeNameLower.length > 0 && n === safeNameLower) ||
        (safeNameLower.length > 0 && n.startsWith(`${safeNameLower}__`))
      );
    });
    for (const folderMeta of matchedFolders) {
      const hit = await findFileInFolder(DRIVE_DATA_FILENAME, folderMeta.id, api);
      if (hit?.id) {
        foundFolderId = folderMeta.id;
        foundFolderName = folderMeta.name || foundFolderName;
        dataFile = hit;
        break;
      }
    }
  }

  if (!dataFile || !foundFolderId) {
    throw new Error(
      `Arquivo dados.json não encontrado no Google Drive para "${entry?.nome || projectId}".`,
    );
  }

  const [midiasMeta, exportacoesMeta] = await Promise.all([
    findFileInFolder(DRIVE_MEDIA_SUBFOLDER, foundFolderId, {
      ...api,
      mimeType: FOLDER_MIME,
    }).catch(() => null),
    findFileInFolder(DRIVE_EXPORTS_SUBFOLDER, foundFolderId, {
      ...api,
      mimeType: FOLDER_MIME,
    }).catch(() => null),
  ]);
  const fotosMeta = exportacoesMeta?.id
    ? await findFileInFolder('Fotos', exportacoesMeta.id, {
        ...api,
        mimeType: FOLDER_MIME,
      }).catch(() => null)
    : null;

  return {
    folderId: foundFolderId,
    folderName: foundFolderName,
    dataFile,
    midiasFolderId: fotosMeta?.id ?? midiasMeta?.id,
    legacyMidiasFolderId: midiasMeta?.id,
    exportacoesFolderId: exportacoesMeta?.id,
    fotosFolderId: fotosMeta?.id,
  };
}

export async function downloadProjectFromDrive(
  projectId: string,
  api?: DriveApiOptions,
): Promise<Project> {
  const entry = overview.catalog.find((e) => e.id === projectId);
  const existingMeta = await db.driveSyncMeta.get(projectId);
  const folderNameHint = entry?.folderName || existingMeta?.driveFolderName;
  if (!entry && !folderNameHint) {
    throw new Error('Projeto não encontrado no catálogo do Drive.');
  }

  emitOverview({
    isSyncing: true,
    lastSyncMessage: 'Baixando dados do serviço...',
    lastSyncError: '',
  });

  try {
    const { surveysFolderId } = await ensureDriveWorkspaceStructure(api);
    const {
      folderId,
      folderName,
      dataFile,
      midiasFolderId,
      legacyMidiasFolderId,
      exportacoesFolderId,
      fotosFolderId,
    } = await resolveRemoteSurveyFolderForDownload(
      projectId,
      entry,
      existingMeta,
      surveysFolderId,
      api,
    );

    let payload: RemoteSurveyDataPayload;
    try {
      payload = await downloadJsonFile<RemoteSurveyDataPayload>(dataFile.id, api);
    } catch (jsonErr) {
      const jsonMsg = jsonErr instanceof Error ? jsonErr.message : String(jsonErr);
      if (/JSON|Unexpected end|empty|syntax/i.test(jsonMsg)) {
        throw new Error(
          'Arquivo dados.json está vazio ou corrompido no Google Drive.',
        );
      }
      throw jsonErr;
    }

    if (
      !payload ||
      typeof payload !== 'object' ||
      !payload.project ||
      typeof payload.project !== 'object' ||
      !payload.data ||
      typeof payload.data !== 'object'
    ) {
      throw new Error(
        'Arquivo dados.json está vazio ou incompleto no Google Drive.',
      );
    }

    const rawProject = payload.project;
    const rawData = payload.data;
    const resolvedProjectId = rawProject.id || projectId;
    const normalizedProject: Project = { ...rawProject, id: resolvedProjectId };

    const withProjectId = <T extends { projectId?: string }>(
      items: T[] | undefined,
    ): T[] =>
      Array.isArray(items)
        ? items.map((item) => ({ ...item, projectId: resolvedProjectId }))
        : [];

    const rawAnnotations =
      rawData.annotations ??
      (rawData as unknown as { croquiAnnotations?: typeof rawData.annotations })
        .croquiAnnotations ??
      [];

    const normalizedPoints = withProjectId(rawData.points);
    const normalizedSpans = withProjectId(rawData.spans);
    const normalizedFences = withProjectId(rawData.fences);
    const normalizedAnnotations = withProjectId(rawAnnotations);
    const normalizedTracks = withProjectId(rawData.tracks);
    const normalizedServiceDrops = withProjectId(rawData.serviceDrops);
    const normalizedClearances = withProjectId(rawData.clearances);
    const normalizedChatMessages = withProjectId(rawData.chatMessages);
    const normalizedManualSketches = withProjectId(rawData.manualSketches);
    const normalizedVectorDrawings = withProjectId(rawData.vectorDrawings);
    const normalizedTechnicalSections = withProjectId(rawData.technicalSections);
    const normalizedHighwayOccupations = withProjectId(rawData.highwayOccupations);
    const normalizedTransmissionCrossings = withProjectId(
      rawData.transmissionCrossings,
    );
    const normalizedCemigBlocks = withProjectId(rawData.cemigBlocks);

    // Download media files on demand (prioriza exportacoes/Fotos/, com fallback para midias/ legado)
    const [fotosFiles, legacyMediaFiles] = await Promise.all([
      fotosFolderId
        ? listFilesInFolder(fotosFolderId, api).catch(() => [])
        : Promise.resolve([]),
      legacyMidiasFolderId && legacyMidiasFolderId !== fotosFolderId
        ? listFilesInFolder(legacyMidiasFolderId, api).catch(() => [])
        : Promise.resolve([]),
    ]);
    const mediaByName = new Map<string, DriveFileMeta>();
    for (const f of legacyMediaFiles) {
      mediaByName.set(f.name.toLowerCase(), f);
    }
    for (const f of fotosFiles) {
      mediaByName.set(f.name.toLowerCase(), f);
    }
    const manifestByPhotoId = new Map<string, string>();
    const manifestFileIdByPhotoId = new Map<string, string>();
    const syncedFileIds: Record<string, string> = {};
    for (const [k, v] of mediaByName.entries()) {
      if (v.id) syncedFileIds[k] = v.id;
    }
    for (const m of payload.mediaManifest ?? []) {
      if (m?.photoId && m?.fileName) {
        manifestByPhotoId.set(m.photoId, m.fileName);
        if (m.driveFileId) {
          manifestFileIdByPhotoId.set(m.photoId, m.driveFileId);
          syncedFileIds[m.fileName.toLowerCase()] = m.driveFileId;
        }
      }
    }

    const restoredPhotoRefById = new Map<
      string,
      { fileName: string; relativePath?: string; localFileUri?: string; displayUrl?: string }
    >();
    const restoredPhotos: FieldPhoto[] = [];

    for (const ph of withProjectId(rawData.photos)) {
      const targetName = (
        ph.fileName ||
        manifestByPhotoId.get(ph.id) ||
        `POINT_${ph.id}.jpg`
      ).replace(/[\\/]+/g, '_');
      const remoteMediaId =
        mediaByName.get(targetName.toLowerCase())?.id ??
        manifestFileIdByPhotoId.get(ph.id);
      if (remoteMediaId) {
        try {
          const blob = await downloadBinaryFile(remoteMediaId, api);
          const dataUrl = await blobToDataUrl(blob);
          if (Capacitor.isNativePlatform()) {
            const saved = await persistPhotoBytesToMediaDir(
              resolvedProjectId,
              normalizedProject.name,
              targetName,
              dataUrl,
              ph.id,
            );
            const displayUrl = saved.localFileUri
              ? Capacitor.convertFileSrc(saved.localFileUri)
              : '';
            restoredPhotos.push({
              ...ph,
              projectId: resolvedProjectId,
              fileName: saved.fileName,
              relativePath: saved.relativePath,
              localFileUri: saved.localFileUri,
              dataUrl: '',
              thumbnailDataUrl: displayUrl,
            });
            restoredPhotoRefById.set(ph.id, {
              fileName: saved.fileName,
              relativePath: saved.relativePath,
              localFileUri: saved.localFileUri,
              displayUrl: displayUrl || undefined,
            });
          } else {
            restoredPhotos.push({
              ...ph,
              projectId: resolvedProjectId,
              fileName: targetName,
              dataUrl,
              thumbnailDataUrl: dataUrl,
              localFileUri: undefined,
            });
            restoredPhotoRefById.set(ph.id, {
              fileName: targetName,
              relativePath: ph.relativePath,
              displayUrl: dataUrl,
            });
          }
          continue;
        } catch {
          // Keep metadata even if single media fails
        }
      }
      restoredPhotos.push({
        ...ph,
        projectId: resolvedProjectId,
        fileName: ph.fileName || targetName,
        ...(Capacitor.isNativePlatform() ? { localFileUri: undefined } : {}),
      });
    }

    // Update PointPhotoRef entries inside restored points with hydrated local paths/URLs
    const hydratedPoints = normalizedPoints.map((pt) => {
      if (!Array.isArray(pt.photos) || pt.photos.length === 0) return pt;
      const updatedRefs = pt.photos.map((ref) => {
        const restored = restoredPhotoRefById.get(ref.id);
        if (!restored) return ref;
        return {
          ...ref,
          fileName: restored.fileName || ref.fileName,
          relativePath: restored.relativePath || ref.relativePath,
          uri: restored.localFileUri ?? ref.uri,
          displayUrl: restored.displayUrl ?? ref.displayUrl,
        };
      });
      return { ...pt, photos: updatedRefs };
    });

    // Restore pruning photos from midias/
    const restoredPrunings: PruningRecord[] = [];
    for (const pd of withProjectId(rawData.prunings)) {
      const pPhotos = getPruningPhotos(pd);
      if (pPhotos.length === 0) {
        restoredPrunings.push(pd);
        continue;
      }
      const nextPruningPhotos: AttachedPhoto[] = [];
      for (const ph of pPhotos) {
        const targetName = (
          ph.fileName ||
          manifestByPhotoId.get(ph.id) ||
          `PRUNING_${ph.id}.jpg`
        ).replace(/[\\/]+/g, '_');
        const remoteMediaId =
          mediaByName.get(targetName.toLowerCase())?.id ??
          manifestFileIdByPhotoId.get(ph.id);
        if (remoteMediaId) {
          try {
            const blob = await downloadBinaryFile(remoteMediaId, api);
            const dataUrl = await blobToDataUrl(blob);
            if (Capacitor.isNativePlatform()) {
              const saved = await persistPhotoBytesToMediaDir(
                resolvedProjectId,
                normalizedProject.name,
                targetName,
                dataUrl,
                ph.id,
              );
              const displayUrl = saved.localFileUri
                ? Capacitor.convertFileSrc(saved.localFileUri)
                : '';
              nextPruningPhotos.push({
                ...ph,
                projectId: resolvedProjectId,
                fileName: saved.fileName,
                relativePath: saved.relativePath,
                localFileUri: saved.localFileUri,
                dataUrl: '',
                thumbnailDataUrl: displayUrl || undefined,
                displayUrl: displayUrl || undefined,
              });
            } else {
              nextPruningPhotos.push({
                ...ph,
                projectId: resolvedProjectId,
                fileName: targetName,
                dataUrl,
                thumbnailDataUrl: dataUrl,
                displayUrl: dataUrl,
                localFileUri: undefined,
              });
            }
            continue;
          } catch {
            // Keep metadata even if single media fails
          }
        }
        nextPruningPhotos.push({
          ...ph,
          projectId: resolvedProjectId,
          fileName: ph.fileName || targetName,
          ...(Capacitor.isNativePlatform() ? { localFileUri: undefined } : {}),
        });
      }
      restoredPrunings.push(
        normalizePruningPhotos({
          ...pd,
          projectId: resolvedProjectId,
          photos: nextPruningPhotos,
        }),
      );
    }

    const normalizedData: IsolatedProjectData = {
      points: hydratedPoints,
      spans: normalizedSpans,
      fences: normalizedFences,
      annotations: normalizedAnnotations,
      photos: restoredPhotos,
      tracks: normalizedTracks,
      prunings: restoredPrunings,
      serviceDrops: normalizedServiceDrops,
      clearances: normalizedClearances,
      chatMessages: normalizedChatMessages,
      manualSketches: normalizedManualSketches,
      vectorDrawings: normalizedVectorDrawings,
      technicalSections: normalizedTechnicalSections,
      highwayOccupations: normalizedHighwayOccupations,
      transmissionCrossings: normalizedTransmissionCrossings,
      cemigBlocks: normalizedCemigBlocks,
    };

    // Replace local isolated project records atomically
    await deleteProjectCascade(resolvedProjectId).catch(() => {});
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
        await db.projects.put(normalizedProject);
        if (hydratedPoints.length) await db.points.bulkPut(hydratedPoints);
        if (normalizedSpans.length) await db.spans.bulkPut(normalizedSpans);
        if (normalizedFences.length) await db.fences.bulkPut(normalizedFences);
        if (normalizedAnnotations.length) {
          await db.croquiAnnotations.bulkPut(normalizedAnnotations);
        }
        if (restoredPhotos.length) await db.photos.bulkPut(restoredPhotos);
        if (normalizedTracks.length) await db.tracks.bulkPut(normalizedTracks);
        if (restoredPrunings.length) await db.prunings.bulkPut(restoredPrunings);
        if (normalizedServiceDrops.length) {
          await db.serviceDrops.bulkPut(normalizedServiceDrops);
        }
        if (normalizedClearances.length) {
          await db.clearances.bulkPut(normalizedClearances);
        }
        if (normalizedChatMessages.length) {
          await db.chatMessages.bulkPut(normalizedChatMessages);
        }
        if (normalizedManualSketches.length) {
          await db.manualSketches.bulkPut(normalizedManualSketches);
        }
        if (normalizedVectorDrawings.length) {
          await db.vectorDrawings.bulkPut(normalizedVectorDrawings);
        }
        if (normalizedTechnicalSections.length) {
          await db.technicalSections.bulkPut(normalizedTechnicalSections);
        }
        if (normalizedHighwayOccupations.length) {
          await db.highwayOccupations.bulkPut(normalizedHighwayOccupations);
        }
        if (normalizedTransmissionCrossings.length) {
          await db.transmissionCrossings.bulkPut(normalizedTransmissionCrossings);
        }
        if (normalizedCemigBlocks.length) {
          await db.cemigBlocks.bulkPut(normalizedCemigBlocks);
        }
      },
    );

    persistIsolatedServiceSnapshot(normalizedProject, normalizedData);

    const nowIso = new Date().toISOString();
    const version = entry?.version ?? existingMeta?.remoteVersion ?? 1;
    const syncedMeta: DriveSyncMetaRecord = {
      projectId: resolvedProjectId,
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
      driveMidiasFolderId: midiasFolderId ?? existingMeta?.driveMidiasFolderId,
      driveExportacoesFolderId:
        exportacoesFolderId ?? existingMeta?.driveExportacoesFolderId,
      driveFolderName: folderName,
      conflictInfo: undefined,
      lastError: undefined,
      uploadedMediaNames: Array.from(
        new Set([
          ...Array.from(mediaByName.keys()),
          ...Object.keys(syncedFileIds),
        ]),
      ),
      uploadedMediaFileIds: syncedFileIds,
      pendingMediaNames: [],
      updatedAt: nowIso,
    };
    await db.driveSyncMeta.put(syncedMeta);

    emitOverview({
      isSyncing: false,
      metas: { ...overview.metas, [resolvedProjectId]: syncedMeta },
      ...(overview.activeConflict?.projectId === resolvedProjectId
        ? { activeConflict: null }
        : {}),
      lastSyncMessage: `"${normalizedProject.name}" baixado do Drive (${hydratedPoints.length} ponto(s), v${version})!`,
      lastSyncError: '',
    });
    return normalizedProject;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    emitOverview({
      isSyncing: false,
      lastSyncError: msg,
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

export function getClearLocalCacheEligibility(
  state: Pick<DriveSyncOverviewState, 'catalog' | 'metas' | 'exportQueue' | 'isSyncing'>,
  projectId: string,
  localExists = true,
): ClearLocalCacheEligibility {
  const meta = state.metas[projectId];
  const remoteEntry = state.catalog.find((c) => c.id === projectId);
  const status = computeProjectDriveStatus(localExists, meta, remoteEntry);
  const pendingPhotos = meta?.pendingMediaNames?.length ?? 0;
  const pendingExports = state.exportQueue.filter(
    (q) =>
      q.projectId === projectId &&
      (q.status === 'PENDING' || q.status === 'UPLOADING' || q.status === 'FAILED'),
  ).length;
  const hasDirtyData = Boolean(meta?.localDirty) || status !== 'SYNCED';

  if (state.isSyncing) {
    return {
      canClear: false,
      reason: 'Aguarde a sincronização atual terminar antes de limpar o cache local.',
      pendingPhotos,
      pendingExports,
      hasDirtyData,
    };
  }
  if (!localExists) {
    return {
      canClear: false,
      reason: 'Este serviço já está apenas na nuvem.',
      pendingPhotos,
      pendingExports,
      hasDirtyData: false,
    };
  }
  if (!remoteEntry || status === 'LOCAL_ONLY') {
    return {
      canClear: false,
      reason: 'Envie o serviço para o Google Drive antes de limpar o cache local.',
      pendingPhotos,
      pendingExports,
      hasDirtyData,
    };
  }
  if (status === 'CONFLICT') {
    return {
      canClear: false,
      reason: 'Resolva o conflito de versão com o Google Drive antes de limpar o cache local.',
      pendingPhotos,
      pendingExports,
      hasDirtyData,
    };
  }
  if (status === 'UPDATE_AVAILABLE') {
    return {
      canClear: false,
      reason: 'Existe uma versão mais recente no Drive. Sincronize antes de limpar o cache local.',
      pendingPhotos,
      pendingExports,
      hasDirtyData,
    };
  }
  if (
    status === 'PENDING' ||
    meta?.localDirty ||
    pendingPhotos > 0 ||
    pendingExports > 0
  ) {
    const items: string[] = [];
    if (status === 'PENDING' || meta?.localDirty) items.push('dados.json');
    if (pendingPhotos > 0) items.push(`${pendingPhotos} foto(s)`);
    if (pendingExports > 0) items.push(`${pendingExports} exportação(ões)`);
    return {
      canClear: false,
      reason: `Existem pendências não sincronizadas (${items.join(', ')}). Sincronize antes de limpar o cache local.`,
      pendingPhotos,
      pendingExports,
      hasDirtyData,
    };
  }

  return {
    canClear: true,
    pendingPhotos: 0,
    pendingExports: 0,
    hasDirtyData: false,
  };
}

export function formatClearLocalCacheSummary(res: ClearLocalCacheResult): string {
  let sizeLabel = '';
  if (res.freedBytes >= 1024 * 1024) {
    sizeLabel = `${(res.freedBytes / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
  } else if (res.freedBytes >= 1024) {
    sizeLabel = `${(res.freedBytes / 1024).toFixed(0)} KB`;
  } else if (res.freedBytes > 0) {
    sizeLabel = `${res.freedBytes} B`;
  }

  const fileText = `${res.freedFilesCount} arquivo(s)`;
  if (sizeLabel) {
    return `Cache local limpo: ${sizeLabel} liberados (${fileText}). O serviço permanece seguro no Google Drive.`;
  }
  return `Cache local limpo (${fileText} removido(s)). O serviço permanece seguro no Google Drive.`;
}

async function measureDirectoryRecursive(
  dirPath: string,
): Promise<{ bytes: number; files: number }> {
  let bytes = 0;
  let files = 0;
  const entryList = await Filesystem.readdir({
    path: dirPath,
    directory: Directory.Data,
  });
  for (const item of entryList.files) {
    const name = typeof item === 'string' ? item : item.name;
    const itemType = typeof item === 'string' ? 'file' : item.type;
    const childPath = `${dirPath}/${name}`;
    if (itemType === 'directory') {
      const sub = await measureDirectoryRecursive(childPath).catch(() => ({
        bytes: 0,
        files: 0,
      }));
      bytes += sub.bytes;
      files += sub.files;
    } else {
      files += 1;
      const itemSize =
        typeof item === 'object' && typeof item.size === 'number'
          ? item.size
          : 0;
      if (itemSize > 0) {
        bytes += itemSize;
      } else {
        const st = await Filesystem.stat({
          path: childPath,
          directory: Directory.Data,
        }).catch(() => null);
        if (st && typeof st.size === 'number') bytes += st.size;
      }
    }
  }
  return { bytes, files };
}

/**
 * Remove APENAS arquivos locais pesados deste serviço (IndexedDB, fotos em disco,
 * miniaturas/dataURLs, backups locais e cópias de exportações já enviadas).
 * NUNCA apaga nada no Google Drive e mantém o projeto no catálogo/index.json.
 */
export async function clearLocalProjectCache(
  projectId: string,
): Promise<ClearLocalCacheResult> {
  const [meta, projectExports, localProject] = await Promise.all([
    db.driveSyncMeta.get(projectId),
    db.driveExportQueue.where('projectId').equals(projectId).toArray(),
    db.projects.get(projectId),
  ]);

  const eligibility = getClearLocalCacheEligibility(
    {
      catalog: overview.catalog,
      metas: meta ? { [projectId]: meta } : overview.metas,
      exportQueue: projectExports,
      isSyncing: overview.isSyncing,
    },
    projectId,
    Boolean(localProject),
  );
  if (!eligibility.canClear) {
    throw new Error(
      eligibility.reason || 'Há pendências de sincronização para este serviço.',
    );
  }

  const data = await loadIsolatedProjectData(projectId);
  const removedPhotosCount =
    data.photos.length +
    data.prunings.reduce((acc, pd) => acc + getPruningPhotos(pd).length, 0);

  let freedBytes = sumInlineImagesBytes(data);
  try {
    freedBytes += estimateStringBytes(
      JSON.stringify({ project: localProject, data: stripInlineImagesDeep(data) }),
    );
  } catch {
    // ignore estimate failure
  }
  let freedFilesCount = removedPhotosCount;

  // Uploaded export queue records (temporary local copies)
  const uploadedExports = projectExports.filter((q) => q.status === 'UPLOADED');
  const removedExportsCount = uploadedExports.length;
  for (const exp of uploadedExports) {
    freedBytes += Number(exp.blob?.size ?? 0);
    freedFilesCount += 1;
  }

  // LocalStorage service/backup keys
  try {
    if (typeof localStorage !== 'undefined') {
      for (const key of [
        `havoc_service_${projectId}`,
        `havoc_backup_${projectId}`,
      ]) {
        const val = localStorage.getItem(key);
        if (val) {
          freedBytes += estimateStringBytes(val);
          localStorage.removeItem(key);
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  // Native Capacitor local files under Directory.Data ONLY
  if (Capacitor.isNativePlatform()) {
    const safeServiceId = sanitizeMediaSegment(projectId, 'srv');
    const serviceMediaDir = `havoc_media/${safeServiceId}`;
    try {
      const measured = await measureDirectoryRecursive(serviceMediaDir);
      freedBytes += measured.bytes;
      freedFilesCount += measured.files;
      await Filesystem.rmdir({
        path: serviceMediaDir,
        directory: Directory.Data,
        recursive: true,
      });
    } catch {
      // Directory may not exist on device
    }

    const extraPaths = new Set<string>([
      `servicos/service_${projectId}.json`,
      `backups/backup_${projectId}.json`,
      `backups/backup_${projectId}.json.bak`,
    ]);
    for (const ph of data.photos) {
      extraPaths.add(`havoc_photos/${ph.id}.jpg`);
      if (ph.relativePath && !ph.relativePath.startsWith(`${serviceMediaDir}/`)) {
        extraPaths.add(ph.relativePath);
      }
    }
    for (const pd of data.prunings) {
      for (const ph of getPruningPhotos(pd)) {
        extraPaths.add(`havoc_photos/${ph.id}.jpg`);
        if (ph.relativePath && !ph.relativePath.startsWith(`${serviceMediaDir}/`)) {
          extraPaths.add(ph.relativePath);
        }
      }
    }

    for (const filePath of extraPaths) {
      try {
        const st = await Filesystem.stat({
          path: filePath,
          directory: Directory.Data,
        });
        freedBytes += Number(st.size ?? 0);
        freedFilesCount += 1;
        await Filesystem.deleteFile({
          path: filePath,
          directory: Directory.Data,
        });
      } catch {
        // File absent locally
      }
    }
  }

  await deleteProjectCascade(projectId);

  if (uploadedExports.length > 0) {
    await db.driveExportQueue.bulkDelete(uploadedExports.map((q) => q.id));
  }

  const nowIso = new Date().toISOString();
  const updatedMeta: DriveSyncMetaRecord | undefined = meta
    ? {
        ...meta,
        cachedLocally: false,
        localDirty: false,
        lastSyncStatus: 'CLOUD_ONLY',
        conflictInfo: undefined,
        pendingMediaNames: [],
        updatedAt: nowIso,
      }
    : undefined;
  if (updatedMeta) {
    await db.driveSyncMeta.put(updatedMeta);
  }

  const remainingQueue = await db.driveExportQueue
    .orderBy('createdAt')
    .reverse()
    .toArray()
    .catch(() => overview.exportQueue.filter((q) => !uploadedExports.some((u) => u.id === q.id)));

  const result: ClearLocalCacheResult = {
    projectId,
    freedBytes,
    freedFilesCount,
    removedPhotosCount,
    removedExportsCount,
  };

  emitOverview({
    metas: updatedMeta
      ? { ...overview.metas, [projectId]: updatedMeta }
      : overview.metas,
    exportQueue: remainingQueue,
    lastSyncMessage: formatClearLocalCacheSummary(result),
    lastSyncError: '',
  });

  return result;
}

export function resolveDriveExportSubfolder(
  filename: string,
  explicitSubfolder?: DriveExportSubfolder,
): DriveExportSubfolder {
  if (explicitSubfolder) return explicitSubfolder;
  const f = (filename || '').toLowerCase();
  if (/\.(kmz|kml|dxf)$/i.test(f)) return 'KMZ';
  if (/\.(jpe?g|png|webp)$/i.test(f) || /^(22_)?fotos_/i.test(f)) return 'Fotos';
  if (/\.(csv|xlsx|docx|havoc)$/i.test(f)) return 'Relatorios';
  if (
    /\.pdf$/i.test(f) &&
    /(croqui|ramais|ramal|afastamento|prordr|ferrovia|der_dnit|der-dnit|travessia|paralelismo|fly_tap|fly-tap|corte_tecnico|corte-tecnico|dossie_travessias)/i.test(
      f,
    )
  ) {
    return 'Croqui';
  }
  return 'Relatorios';
}

export async function enqueueOrUploadExportToDrive(
  params: {
    projectId: string;
    projectName: string;
    filename: string;
    blob: Blob;
    mimeType: string;
    subfolder?: DriveExportSubfolder;
  },
  api?: DriveApiOptions,
): Promise<'UPLOADED' | 'QUEUED_PENDING'> {
  const { projectId, projectName, filename, blob, mimeType } = params;
  const safeName = (filename || 'exportacao.bin').replace(/[\\/]+/g, '_');
  const targetSubfolder = resolveDriveExportSubfolder(safeName, params.subfolder);

  let directUploadError = '';
  if (!api?.fetchImpl && wifiClientDrivePaused) {
    emitOverview({
      lastSyncMessage: getWifiClientBlockedMessage(),
    });
    return 'QUEUED_PENDING';
  }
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
      const targetFolderId = await ensureFolder(
        targetSubfolder,
        exportacoesFolderId,
        api,
      );
      await upsertBinaryFile(
        safeName,
        targetFolderId,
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
        subfolder: targetSubfolder,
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
        lastSyncMessage: `"${safeName}" enviado para exportacoes/${targetSubfolder}/ no Google Drive!`,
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
        subfolder: targetSubfolder,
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
        subfolder: targetSubfolder,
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
  if (!api?.fetchImpl && wifiClientDrivePaused) {
    const skippedReason = getWifiClientBlockedMessage();
    emitOverview({
      isSyncing: false,
      lastSyncMessage: skippedReason,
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
        const targetSubfolder = resolveDriveExportSubfolder(
          item.filename,
          item.subfolder,
        );
        const targetFolderId = await ensureFolder(
          targetSubfolder,
          exportacoesFolderId,
          api,
        );
        await upsertBinaryFile(
          item.filename,
          targetFolderId,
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
