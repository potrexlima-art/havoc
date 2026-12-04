import { Capacitor } from '@capacitor/core';

export type HavocRuntimePlatform = 'ELECTRON' | 'CAPACITOR_ANDROID' | 'WEB';

export interface ElectronFileFilter {
  name: string;
  extensions: string[];
}

export interface ElectronSaveResult {
  canceled: boolean;
  filePath?: string;
}

export interface ElectronOpenResult {
  canceled: boolean;
  filePath?: string;
  name?: string;
  content?: string;
  isBase64?: boolean;
}

export type ElectronMenuAction =
  | 'NEW_PROJECT'
  | 'OPEN_HAVOC'
  | 'EXPORT_DXF'
  | 'EXPORT_PDF';

export interface ElectronAPI {
  platform: string;
  isElectron: boolean;
  saveFile: (opts: {
    filename: string;
    content: string;
    isBase64?: boolean;
    dialogTitle?: string;
    filters?: ElectronFileFilter[];
    revealInFolder?: boolean;
  }) => Promise<ElectronSaveResult>;
  openFile: (opts: {
    dialogTitle?: string;
    filters?: ElectronFileFilter[];
    readAsBase64?: boolean;
  }) => Promise<ElectronOpenResult>;
  showInFolder: (filePath: string) => Promise<void>;
  storageWrite: (opts: {
    relativePath: string;
    content: string;
    isBase64?: boolean;
  }) => Promise<{ uri: string }>;
  storageRead: (opts: {
    relativePath: string;
    readAsBase64?: boolean;
  }) => Promise<string | null>;
  storageExists: (opts: { relativePath: string }) => Promise<boolean>;
  getStorageDir: () => Promise<string>;
  syncGetLocalIp: () => Promise<{ ip: string }>;
  syncStartHost: (opts: {
    port: number;
    roomCode: string;
    payloadJson: string;
  }) => Promise<{ ip: string; port: number; roomCode: string }>;
  syncUpdateHost: (opts: { payloadJson: string }) => Promise<void>;
  syncPublishDelta?: (opts: { deltaJson: string }) => Promise<{ seq: number }>;
  syncStopHost: () => Promise<void>;
  onSyncPayloadReceived: (
    cb: (data: { json: string }) => void,
  ) => () => void;
  onSyncDeltaReceived?: (
    cb: (data: { json: string }) => void,
  ) => () => void;
  onPhotoSignalReceived: (
    cb: (data: { signal?: string; photoId?: string }) => void,
  ) => () => void;
  onMenuAction: (cb: (action: ElectronMenuAction) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export function getElectronAPI(): ElectronAPI | null {
  if (typeof window !== 'undefined' && window.electronAPI?.isElectron) {
    return window.electronAPI;
  }
  return null;
}

export function isElectronDesktop(): boolean {
  return getElectronAPI() !== null;
}

export function isCapacitorNative(): boolean {
  return Capacitor.isNativePlatform();
}

export function detectPlatform(): HavocRuntimePlatform {
  if (isElectronDesktop()) return 'ELECTRON';
  if (isCapacitorNative()) return 'CAPACITOR_ANDROID';
  return 'WEB';
}

export async function saveFileNativeDesktop(opts: {
  filename: string;
  content: string;
  isBase64?: boolean;
  dialogTitle?: string;
  filters?: ElectronFileFilter[];
  revealInFolder?: boolean;
}): Promise<ElectronSaveResult> {
  const api = getElectronAPI();
  if (!api) {
    throw new Error('API nativa desktop indisponível.');
  }
  return api.saveFile(opts);
}

export async function openFileNativeDesktop(opts: {
  dialogTitle?: string;
  filters?: ElectronFileFilter[];
  readAsBase64?: boolean;
}): Promise<ElectronOpenResult> {
  const api = getElectronAPI();
  if (!api) {
    throw new Error('API nativa desktop indisponível.');
  }
  return api.openFile(opts);
}

export async function persistPhotoToDesktopStorage(
  photoId: string,
  jpegDataUrl: string,
): Promise<string | undefined> {
  const api = getElectronAPI();
  if (!api) return undefined;
  try {
    const base64 = jpegDataUrl.includes(',')
      ? jpegDataUrl.split(',')[1] ?? ''
      : jpegDataUrl;
    if (!base64) return undefined;
    const res = await api.storageWrite({
      relativePath: `photos/${photoId}.jpg`,
      content: base64,
      isBase64: true,
    });
    return res.uri;
  } catch {
    return undefined;
  }
}

export async function readPhotoFromDesktopStorage(
  photoId: string,
): Promise<string | null> {
  const api = getElectronAPI();
  if (!api) return null;
  try {
    const base64 = await api.storageRead({
      relativePath: `photos/${photoId}.jpg`,
      readAsBase64: true,
    });
    if (!base64) return null;
    return base64.startsWith('data:')
      ? base64
      : `data:image/jpeg;base64,${base64}`;
  } catch {
    return null;
  }
}

export async function hasPhotoInDesktopStorage(photoId: string): Promise<boolean> {
  const api = getElectronAPI();
  if (!api) return false;
  try {
    return await api.storageExists({
      relativePath: `photos/${photoId}.jpg`,
    });
  } catch {
    return false;
  }
}
