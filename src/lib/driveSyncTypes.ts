export const DRIVE_ROOT_FOLDER_NAME = 'Havoc';
export const DRIVE_PROJECTS_SUBFOLDER = 'Havoc_Projetos';
export const DRIVE_SURVEYS_SUBFOLDER = 'Havoc_Levantamentos';
export const DRIVE_INDEX_FILENAME = 'index.json';
export const DRIVE_DATA_FILENAME = 'dados.json';
export const DRIVE_MEDIA_SUBFOLDER = 'midias';
export const DRIVE_EXPORTS_SUBFOLDER = 'exportacoes';
export const DRIVE_AUTO_SYNC_DEBOUNCE_MS = 4000;
export const DRIVE_AUTO_SYNC_FIELD_KEY = 'havoc_drive_auto_sync_field_v1';
export const DRIVE_OAUTH_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_TEST_ACCOUNT_HINT = 'potrexlima@gmail.com';

export type DriveDeviceKind = 'Celular' | 'Tablet';

export type DriveProjectSyncStatus =
  | 'SYNCED'
  | 'PENDING'
  | 'UPDATE_AVAILABLE'
  | 'CONFLICT'
  | 'LOCAL_ONLY'
  | 'CLOUD_ONLY';

export interface DriveCatalogEntry {
  id: string;
  nome: string;
  version: number;
  updatedAt: string;
  lastDevice: DriveDeviceKind;
  tamanhoBytes: number;
  possuiMidia: boolean;
  quantidadePontos: number;
  status: 'em_andamento' | 'concluido';
  folderName: string;
  driveFolderId?: string;
}

export interface DriveCatalogIndex {
  schemaVersion: 1;
  rootFolder: string;
  updatedAt: string;
  projects: DriveCatalogEntry[];
}

export interface DriveConflictInfo {
  projectId: string;
  projectName: string;
  localBaseVersion: number;
  remoteVersion: number;
  remoteLastDevice: DriveDeviceKind;
  remoteUpdatedAt: string;
  detectedAt: string;
  conflictSummary?: string;
  conflictingPoints?: Array<{ pointId: string; pointCode: string; fields: string[] }>;
}

export interface DriveSyncMetaRecord {
  projectId: string;
  baseVersion: number;
  remoteVersion?: number;
  lastSyncedAt?: string;
  lastRemoteUpdatedAt?: string;
  lastRemoteDevice?: DriveDeviceKind;
  lastSyncStatus: DriveProjectSyncStatus;
  localDirty: boolean;
  cachedLocally: boolean;
  driveFolderId?: string;
  driveDataFileId?: string;
  driveMidiasFolderId?: string;
  driveExportacoesFolderId?: string;
  driveFolderName?: string;
  conflictInfo?: DriveConflictInfo;
  lastError?: string;
  uploadedMediaNames?: string[];
  uploadedMediaFileIds?: Record<string, string>;
  pendingMediaNames?: string[];
  updatedAt: string;
}

export interface DriveOfflineQueueCounts {
  pendingProjectsCount: number;
  pendingPhotosTotal: number;
  pendingPhotosActive: number;
  pendingExportsCount: number;
  totalPendingItems: number;
}

export type DriveExportSubfolder = 'Croqui' | 'Relatorios' | 'KMZ' | 'Fotos';
export const DRIVE_EXPORT_SUBFOLDERS: readonly DriveExportSubfolder[] = [
  'Croqui',
  'Relatorios',
  'KMZ',
  'Fotos',
] as const;

export interface DriveExportQueueRecord {
  id: string;
  projectId: string;
  projectName: string;
  filename: string;
  subfolder?: DriveExportSubfolder;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  status: 'PENDING' | 'UPLOADING' | 'UPLOADED' | 'FAILED';
  errorMessage?: string;
  createdAt: string;
  uploadedAt?: string;
}

export interface DriveAuthState {
  signedIn: boolean;
  tokenExpired: boolean;
  email: string;
  displayName: string;
  accessToken: string;
  expiresAtMs: number;
  lastError: string;
  isBusy: boolean;
  mode: 'NATIVE_ANDROID' | 'WEB_GIS' | 'NONE';
}

export interface DriveExportArtifact {
  projectId: string;
  projectName: string;
  filename: string;
  subfolder?: DriveExportSubfolder;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  exportedAt: string;
}

export interface ClearLocalCacheEligibility {
  canClear: boolean;
  reason?: string;
  pendingPhotos: number;
  pendingExports: number;
  hasDirtyData: boolean;
}

export interface ClearLocalCacheResult {
  projectId: string;
  freedBytes: number;
  freedFilesCount: number;
  removedPhotosCount: number;
  removedExportsCount: number;
}

export interface DriveSyncOverviewState {
  catalog: DriveCatalogEntry[];
  metas: Record<string, DriveSyncMetaRecord>;
  exportQueue: DriveExportQueueRecord[];
  isRefreshingCatalog: boolean;
  isSyncing: boolean;
  wifiClientDrivePaused?: boolean;
  wifiHostName?: string;
  lastCatalogRefreshAt?: string;
  activeConflict?: DriveConflictInfo | null;
  lastSyncMessage?: string;
  lastSyncError?: string;
}
