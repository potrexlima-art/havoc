import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { db } from '../db/database';
import type { FieldPhoto, PruningRecord } from '../types/models';
import type { PruningSyncPhotoDescriptor } from './havocPackage';
import { readPhotoDataUrlFromDisk } from './nativeCameraService';
import { downloadPhotoToDiskNative } from './localWifiSync';
import {
  hasPhotoInDesktopStorage,
  isElectronDesktop,
  persistPhotoToDesktopStorage,
  readPhotoFromDesktopStorage,
} from '../utils/nativePlatform';

export interface NewPhotoAvailableSignal {
  type: 'NEW_PHOTO_AVAILABLE';
  kind?: 'POINT' | 'PRUNING';
  pointId: string;
  pruningId?: string;
  projectId?: string;
  photoId: string;
  fileName?: string;
  relativePath?: string;
}

interface QueuedDownloadItem {
  kind: 'POINT' | 'PRUNING';
  pointId: string;
  pruningId?: string;
  projectId?: string;
  photoId: string;
  fileName?: string;
  relativePath?: string;
  baseUrl: string;
  roomCode: string;
}

const SYNC_HTTP_TIMEOUT_MS = 20000;

async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = SYNC_HTTP_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Falha ao ler imagem recebida.'));
    reader.onerror = () => reject(new Error('Erro ao converter blob de imagem.'));
    reader.readAsDataURL(blob);
  });
}

function toBase64Body(dataUrlOrBase64: string): string {
  return dataUrlOrBase64.includes(',')
    ? dataUrlOrBase64.split(',')[1] ?? ''
    : dataUrlOrBase64;
}

function toJpegDataUrl(raw: string): string {
  if (!raw) return '';
  return raw.startsWith('data:') ? raw : `data:image/jpeg;base64,${raw}`;
}

function resolvePreviewThumb(dataUrl: string, localFileUri?: string): string {
  if (localFileUri && Capacitor.isNativePlatform()) {
    return Capacitor.convertFileSrc(localFileUri);
  }
  return dataUrl;
}

export type OnPhotoSyncedCallback = (
  photoId: string,
  pointId: string,
  kind?: 'POINT' | 'PRUNING',
  pruningId?: string,
) => void;

/**
 * Sequential background queue for transferring photos one at a time between devices.
 * Sync payloads carry only lightweight metadata (`NEW_PHOTO_AVAILABLE` / `photoIds`),
 * while actual image bytes are cached on disk (`@capacitor/filesystem`) and fetched
 * individually only when missing locally.
 */
export class PhotoSyncQueue {
  private queue: QueuedDownloadItem[] = [];
  private queuedIds = new Set<string>();
  private localCacheIds = new Set<string>();
  private processing = false;
  private onPhotoSynced?: OnPhotoSyncedCallback;

  constructor(onPhotoSynced?: OnPhotoSyncedCallback) {
    this.onPhotoSynced = onPhotoSynced;
  }

  setOnPhotoSynced(cb?: OnPhotoSyncedCallback): void {
    this.onPhotoSynced = cb;
  }

  get pendingCount(): number {
    return this.queue.length + (this.processing ? 1 : 0);
  }

  async hasLocalPhoto(
    photoId: string,
    opts?: { kind?: 'POINT' | 'PRUNING'; relativePath?: string; pruningId?: string },
  ): Promise<boolean> {
    if (this.localCacheIds.has(photoId)) return true;

    if (opts?.kind === 'PRUNING' && opts.pruningId) {
      try {
        const pd = await db.prunings.get(opts.pruningId);
        const match = pd?.photos?.find((x) => x.id === photoId);
        if (match && (match.dataUrl || match.localFileUri)) {
          this.localCacheIds.add(photoId);
          return true;
        }
      } catch {
        // check disk below
      }
    } else {
      const existing = await db.photos.get(photoId);
      if (existing && (existing.dataUrl || existing.localFileUri)) {
        this.localCacheIds.add(photoId);
        return true;
      }
    }

    if (isElectronDesktop()) {
      if (await hasPhotoInDesktopStorage(photoId)) {
        this.localCacheIds.add(photoId);
        return true;
      }
    }

    if (Capacitor.isNativePlatform()) {
      const pathsToCheck = [
        opts?.relativePath,
        `havoc_photos/${photoId}.jpg`,
      ].filter((p): p is string => Boolean(p));
      for (const path of pathsToCheck) {
        try {
          await Filesystem.stat({
            path,
            directory: Directory.Data,
          });
          this.localCacheIds.add(photoId);
          return true;
        } catch {
          // Not on disk at this path
        }
      }
    }

    return false;
  }

  async savePhotoToLocalDisk(
    photoId: string,
    jpegDataUrl: string,
    relativePath?: string,
  ): Promise<string | undefined> {
    this.localCacheIds.add(photoId);
    if (isElectronDesktop()) {
      return persistPhotoToDesktopStorage(photoId, jpegDataUrl);
    }
    if (!Capacitor.isNativePlatform()) return undefined;
    try {
      const base64 = toBase64Body(jpegDataUrl);
      if (!base64) return undefined;
      const targetPath = relativePath?.trim() || `havoc_photos/${photoId}.jpg`;
      const parentIdx = targetPath.lastIndexOf('/');
      if (parentIdx > 0) {
        const parentDir = targetPath.slice(0, parentIdx);
        await Filesystem.mkdir({
          path: parentDir,
          directory: Directory.Data,
          recursive: true,
        }).catch(() => {});
      }
      const res = await Filesystem.writeFile({
        path: targetPath,
        data: base64,
        directory: Directory.Data,
        recursive: true,
      });
      const uriRes = await Filesystem.getUri({
        path: targetPath,
        directory: Directory.Data,
      }).catch(() => ({ uri: res.uri }));
      return uriRes.uri || res.uri;
    } catch {
      return undefined;
    }
  }

  async readPhotoFromLocalDisk(
    photoId: string,
    relativePath?: string,
  ): Promise<string | null> {
    if (isElectronDesktop()) {
      const desktopData = await readPhotoFromDesktopStorage(photoId);
      if (desktopData) return desktopData;
    }

    if (Capacitor.isNativePlatform()) {
      if (relativePath) {
        try {
          const res = await Filesystem.readFile({
            path: relativePath,
            directory: Directory.Data,
          });
          if (typeof res.data === 'string' && res.data.length > 0) {
            return toJpegDataUrl(res.data);
          }
        } catch {
          // Try legacy path below
        }
      }
      try {
        const res = await Filesystem.readFile({
          path: `havoc_photos/${photoId}.jpg`,
          directory: Directory.Data,
        });
        if (typeof res.data === 'string' && res.data.length > 0) {
          return toJpegDataUrl(res.data);
        }
      } catch {
        // Fallback to Dexie
      }
    }
    const existing = await db.photos.get(photoId);
    return existing?.dataUrl || null;
  }

  async enqueueSignal(
    signal: NewPhotoAvailableSignal,
    baseUrl: string,
    roomCode: string,
  ): Promise<boolean> {
    if (!signal.photoId) {
      return false;
    }
    const kind = signal.kind ?? (signal.pruningId ? 'PRUNING' : 'POINT');
    if (this.queuedIds.has(signal.photoId)) {
      const queued = this.queue.find((q) => q.photoId === signal.photoId);
      if (queued) {
        if (signal.pruningId) {
          queued.kind = 'PRUNING';
          queued.pruningId = signal.pruningId;
        }
        if (signal.projectId && !queued.projectId) queued.projectId = signal.projectId;
        if (signal.fileName && !queued.fileName) queued.fileName = signal.fileName;
        if (signal.relativePath && !queued.relativePath) queued.relativePath = signal.relativePath;
      }
      return false;
    }
    const alreadyLocal = await this.hasLocalPhoto(signal.photoId, {
      kind,
      relativePath: signal.relativePath,
      pruningId: signal.pruningId,
    });
    if (alreadyLocal) {
      return false;
    }
    this.queuedIds.add(signal.photoId);
    this.queue.push({
      kind,
      pointId: signal.pointId,
      pruningId: signal.pruningId,
      projectId: signal.projectId,
      photoId: signal.photoId,
      fileName: signal.fileName,
      relativePath: signal.relativePath,
      baseUrl,
      roomCode,
    });
    void this.processNext();
    return true;
  }

  async enqueueMissingFromList(
    items: Array<{
      pointId: string;
      photoId: string;
      kind?: 'POINT' | 'PRUNING';
      pruningId?: string;
      projectId?: string;
      fileName?: string;
      relativePath?: string;
    }>,
    baseUrl: string,
    roomCode: string,
  ): Promise<number> {
    let added = 0;
    for (const item of items) {
      const enqueued = await this.enqueueSignal(
        {
          type: 'NEW_PHOTO_AVAILABLE',
          kind: item.kind,
          pointId: item.pointId,
          pruningId: item.pruningId,
          projectId: item.projectId,
          photoId: item.photoId,
          fileName: item.fileName,
          relativePath: item.relativePath,
        },
        baseUrl,
        roomCode,
      );
      if (enqueued) added += 1;
    }
    return added;
  }

  private buildCandidateDownloadUrls(item: QueuedDownloadItem): string[] {
    const relQuery = item.relativePath
      ? `&relativePath=${encodeURIComponent(item.relativePath)}`
      : '';
    const urls = [
      `${item.baseUrl}/photo/${encodeURIComponent(item.photoId)}?code=${encodeURIComponent(item.roomCode)}${relQuery}`,
      `${item.baseUrl}/photo?code=${encodeURIComponent(item.roomCode)}&photoId=${encodeURIComponent(item.photoId)}${relQuery}`,
    ];
    if (item.projectId && item.fileName) {
      const safeService = item.projectId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeFile = item.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const subParam = item.kind === 'PRUNING' ? '&sub=podas' : '';
      urls.push(
        `${item.baseUrl}/media/download/${encodeURIComponent(safeService)}/${encodeURIComponent(safeFile)}?code=${encodeURIComponent(item.roomCode)}${subParam}`,
      );
    }
    return urls;
  }

  private async tryNativeStreamDownload(
    item: QueuedDownloadItem,
    relativePath: string,
  ): Promise<string | undefined> {
    if (!Capacitor.isNativePlatform()) return undefined;
    const urls = this.buildCandidateDownloadUrls(item);
    for (const url of urls) {
      try {
        const res = await downloadPhotoToDiskNative({ url, relativePath });
        if (res?.saved && res.uri) {
          this.localCacheIds.add(item.photoId);
          return res.uri;
        }
      } catch {
        // Tenta próxima URL candidata
      }
    }
    return undefined;
  }

  private async fetchSingleItemDataUrl(item: QueuedDownloadItem): Promise<string | null> {
    const relQuery = item.relativePath
      ? `&relativePath=${encodeURIComponent(item.relativePath)}`
      : '';
    const candidateUrls = [
      `${item.baseUrl}/photo/${encodeURIComponent(item.photoId)}?code=${encodeURIComponent(item.roomCode)}${relQuery}`,
      `${item.baseUrl}/photo?code=${encodeURIComponent(item.roomCode)}&photoId=${encodeURIComponent(item.photoId)}${relQuery}`,
    ];
    for (const candidateUrl of candidateUrls) {
      try {
        const res = await fetchWithTimeout(candidateUrl);
        if (!res.ok) continue;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.startsWith('image/')) {
          const blob = await res.blob();
          return await blobToDataUrl(blob);
        }
        const payload = (await res.json()) as {
          photoId?: string;
          dataUrl?: string;
        };
        if (payload?.dataUrl) {
          return toJpegDataUrl(payload.dataUrl);
        }
      } catch {
        // Try next candidate
      }
    }

    if (item.projectId && item.fileName) {
      try {
        const safeService = item.projectId.replace(/[^a-zA-Z0-9_-]/g, '_');
        const safeFile = item.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        const subParam = item.kind === 'PRUNING' ? '&sub=podas' : '';
        const mediaUrl = `${item.baseUrl}/media/download/${encodeURIComponent(safeService)}/${encodeURIComponent(safeFile)}?code=${encodeURIComponent(item.roomCode)}${subParam}`;
        const mRes = await fetchWithTimeout(mediaUrl);
        if (mRes.ok) {
          const blob = await mRes.blob();
          return await blobToDataUrl(blob);
        }
      } catch {
        // Ignore individual download error
      }
    }
    return null;
  }

  private async applyDownloadedPruningPhoto(
    item: QueuedDownloadItem,
    dataUrl: string,
    localFileUri: string | undefined,
    resolvedRelPath: string,
  ): Promise<void> {
    if (!item.pruningId) return;
    const pd = await db.prunings.get(item.pruningId);
    if (!pd) return;

    const isNativeDisk = Boolean(localFileUri) && Capacitor.isNativePlatform();
    const previewUrl = resolvePreviewThumb(dataUrl, localFileUri);
    const prevList = Array.isArray(pd.photos) ? pd.photos : [];
    const foundIdx = prevList.findIndex((p) => p.id === item.photoId);

    const updatedItem = {
      ...(foundIdx >= 0
        ? prevList[foundIdx]
        : {
            id: item.photoId,
            projectId: pd.projectId,
            timestamp: pd.createdAt,
            utm: {
              easting: pd.easting,
              northing: pd.northing,
              zone: 23,
              hemisphere: 'S' as const,
            },
            caption: 'Foto da poda',
          }),
      projectId: pd.projectId,
      dataUrl: isNativeDisk ? '' : dataUrl,
      thumbnailDataUrl: isNativeDisk ? previewUrl : dataUrl,
      localFileUri,
      fileName: item.fileName || prevList[foundIdx]?.fileName || `${pd.code}_${item.photoId.slice(-6)}.jpg`,
      relativePath: resolvedRelPath,
      displayUrl: previewUrl,
    };

    const nextPhotos =
      foundIdx >= 0
        ? prevList.map((p, idx) => (idx === foundIdx ? updatedItem : p))
        : [...prevList, updatedItem];

    const first = nextPhotos[0];
    const updatedPruning: PruningRecord = {
      ...pd,
      photos: nextPhotos,
      photoFileName: first?.fileName ?? pd.photoFileName,
      photoRelativePath: first?.relativePath ?? pd.photoRelativePath,
      photoLocalFileUri: first?.localFileUri ?? pd.photoLocalFileUri,
      photoDataUrl: isNativeDisk ? undefined : first?.dataUrl || pd.photoDataUrl,
      photoThumbnailDataUrl: isNativeDisk
        ? undefined
        : first?.thumbnailDataUrl ?? pd.photoThumbnailDataUrl,
    };
    await db.prunings.put(updatedPruning);
  }

  private async processNext(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const item = this.queue.shift()!;
        let base64Data: string | null = null;
        try {
          if (
            await this.hasLocalPhoto(item.photoId, {
              kind: item.kind,
              relativePath: item.relativePath,
              pruningId: item.pruningId,
            })
          ) {
            continue;
          }

          const safeService = (item.projectId || 'srv').replace(/[^a-zA-Z0-9_-]/g, '_');
          const defaultRelPath =
            item.relativePath ||
            (item.kind === 'PRUNING' && item.fileName
              ? `havoc_media/${safeService}/podas/${item.fileName}`
              : item.fileName
                ? `havoc_media/${safeService}/${item.fileName}`
                : `havoc_photos/${item.photoId}.jpg`);

          // No Android nativo, baixa em streaming direto para Directory.Data (zero Base64 na WebView)
          let localFileUri = await this.tryNativeStreamDownload(
            item,
            defaultRelPath,
          );

          if (!localFileUri) {
            base64Data = await this.fetchSingleItemDataUrl(item);
            if (!base64Data) continue;
            localFileUri = await this.savePhotoToLocalDisk(
              item.photoId,
              base64Data,
              defaultRelPath,
            );
          }

          const persistedDataUrl = base64Data ?? '';
          // Libera explicitamente referência Base64 da memória JS após gravar em disco
          base64Data = null;

          if (item.kind === 'PRUNING') {
            await this.applyDownloadedPruningPhoto(
              item,
              persistedDataUrl,
              localFileUri,
              defaultRelPath,
            );
            this.onPhotoSynced?.(item.photoId, '', 'PRUNING', item.pruningId);
          } else {
            const isNativeDisk = Boolean(localFileUri) && Capacitor.isNativePlatform();
            const thumbnailDataUrl = resolvePreviewThumb(
              persistedDataUrl,
              localFileUri,
            );
            const existing = await db.photos.get(item.photoId);
            if (existing) {
              await db.photos.put({
                ...existing,
                dataUrl: isNativeDisk ? '' : persistedDataUrl,
                thumbnailDataUrl,
                localFileUri: localFileUri ?? existing.localFileUri,
                relativePath: existing.relativePath || defaultRelPath,
                fileName: existing.fileName || item.fileName,
              });
            } else {
              const linkedPoint = item.pointId
                ? await db.points.get(item.pointId)
                : undefined;
              if (linkedPoint) {
                const fileName =
                  item.fileName || `${linkedPoint.code}_${item.photoId.slice(-6)}.jpg`;
                await db.photos.put({
                  id: item.photoId,
                  projectId: linkedPoint.projectId,
                  pointId: item.pointId,
                  dataUrl: isNativeDisk ? '' : persistedDataUrl,
                  thumbnailDataUrl,
                  localFileUri,
                  fileName,
                  relativePath: localFileUri ? defaultRelPath : undefined,
                  watermark: {
                    projectName: '',
                    pointCode: linkedPoint.code,
                    status: linkedPoint.status,
                    easting: linkedPoint.easting,
                    northing: linkedPoint.northing,
                    utmZone: linkedPoint.utmZone,
                    utmHemisphere: linkedPoint.utmHemisphere,
                    elevation: linkedPoint.elevation,
                    elevationSource: linkedPoint.elevationSource,
                    lat: linkedPoint.lat,
                    lng: linkedPoint.lng,
                    accuracyM: linkedPoint.accuracyM,
                    azimuthDeg: linkedPoint.azimuthDeg ?? 0,
                    capturedAt: new Date().toISOString(),
                    notes: '',
                  },
                  createdAt: new Date().toISOString(),
                });
                if (Array.isArray(linkedPoint.photos) && localFileUri) {
                  const updatedRefs = linkedPoint.photos.map((r) =>
                    r.id === item.photoId
                      ? {
                          ...r,
                          uri: localFileUri,
                          displayUrl: thumbnailDataUrl,
                          relativePath: r.relativePath || defaultRelPath,
                          fileName: r.fileName || fileName,
                        }
                      : r,
                  );
                  await db.points.put({ ...linkedPoint, photos: updatedRefs });
                }
              }
            }
            this.onPhotoSynced?.(item.photoId, item.pointId, 'POINT');
          }
        } catch {
          // Keep going with the next photo in queue
        } finally {
          base64Data = null;
          this.queuedIds.delete(item.photoId);
        }
        await new Promise<void>((r) => setTimeout(r, 50));
      }
    } finally {
      this.processing = false;
    }
  }
}

export const globalPhotoSyncQueue = new PhotoSyncQueue();

export interface PendingMediaSyncItem {
  serviceId: string;
  pointId: string;
  photoId: string;
  fileName: string;
  relativePath: string;
  createdAt?: number;
}

const PENDING_MEDIA_SYNC_KEY = 'havoc_pending_media_sync';

export function loadPendingMediaSync(): PendingMediaSyncItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(PENDING_MEDIA_SYNC_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingMediaSyncItem[]) : [];
  } catch {
    return [];
  }
}

function savePendingMediaSync(items: PendingMediaSyncItem[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        PENDING_MEDIA_SYNC_KEY,
        JSON.stringify(items.slice(-300)),
      );
    }
  } catch {
    // ignore quota errors
  }
}

export function enqueueMediaSync(item: PendingMediaSyncItem): void {
  const existing = loadPendingMediaSync();
  if (existing.some((x) => x.relativePath === item.relativePath)) return;
  existing.push({ ...item, createdAt: item.createdAt ?? Date.now() });
  savePendingMediaSync(existing);
}

async function readLocalMediaBase64(relativePath: string, photoId: string): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await Filesystem.readFile({
        path: relativePath,
        directory: Directory.Data,
      });
      if (typeof res.data === 'string' && res.data.length > 0) {
        return res.data;
      }
    } catch {
      // fallback below
    }
  }
  const existing = await db.photos.get(photoId);
  if (existing?.dataUrl) {
    return toBase64Body(existing.dataUrl);
  }
  return null;
}

let flushingMediaPromise: Promise<number> | null = null;

/**
 * Envia arquivos físicos da fila `pendingMediaSync` estritamente um por vez via POST `/media/upload`.
 */
export async function flushPendingMediaSync(
  baseUrl: string,
  roomCode: string,
): Promise<number> {
  if (flushingMediaPromise) {
    return flushingMediaPromise;
  }
  flushingMediaPromise = (async () => {
    const items = loadPendingMediaSync();
    if (items.length === 0) return 0;
    let uploaded = 0;
    const remaining: PendingMediaSyncItem[] = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      try {
        const base64 = await readLocalMediaBase64(item.relativePath, item.photoId);
        if (!base64) {
          continue;
        }
        const subParam = item.relativePath.includes('/podas/') ? '&sub=podas' : '';
        const url = `${baseUrl}/media/upload?code=${encodeURIComponent(roomCode)}&serviceId=${encodeURIComponent(item.serviceId)}&fileName=${encodeURIComponent(item.fileName)}${subParam}`;
        const res = await fetchWithTimeout(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            photoId: item.photoId,
            pointId: item.pointId,
            base64,
          }),
        });
        if (!res.ok) {
          remaining.push(item);
          continue;
        }
        uploaded += 1;
      } catch {
        remaining.push(...items.slice(i));
        break;
      }
    }

    savePendingMediaSync(remaining);
    return uploaded;
  })();

  try {
    return await flushingMediaPromise;
  } finally {
    flushingMediaPromise = null;
  }
}

/**
 * Baixa uma foto física do outro aparelho pareado via GET `/media/download/:serviceId/:fileName`
 * e salva em `Directory.Data/havoc_media/${serviceId}/${fileName}`.
 */
export async function downloadMediaFromPeer(
  baseUrl: string,
  roomCode: string,
  serviceId: string,
  fileName: string,
  pointId: string,
  photoId: string,
): Promise<{ localFileUri?: string; relativePath: string } | null> {
  const safeService = serviceId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeFile = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const relativePath = `havoc_media/${safeService}/${safeFile}`;

  if (Capacitor.isNativePlatform()) {
    try {
      const stat = await Filesystem.stat({
        path: relativePath,
        directory: Directory.Data,
      });
      if (stat.uri) {
        return { localFileUri: stat.uri, relativePath };
      }
    } catch {
      // Precisa baixar
    }
  }

  const url = `${baseUrl}/media/download/${encodeURIComponent(safeService)}/${encodeURIComponent(safeFile)}?code=${encodeURIComponent(roomCode)}`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return null;
  const blob = await res.blob();
  const base64DataUrl = await blobToDataUrl(blob);
  const base64Body = toBase64Body(base64DataUrl);
  let localFileUri: string | undefined;

  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.mkdir({
        path: `havoc_media/${safeService}`,
        directory: Directory.Data,
        recursive: true,
      });
    } catch {
      // já existe
    }
    const writeRes = await Filesystem.writeFile({
      path: relativePath,
      data: base64Body,
      directory: Directory.Data,
      recursive: true,
    });
    localFileUri = writeRes.uri;
  }

  const existing = await db.photos.get(photoId);
  const thumb = resolvePreviewThumb(base64DataUrl, localFileUri);
  if (!existing) {
    await db.photos.put({
      id: photoId,
      projectId: serviceId,
      pointId,
      dataUrl: Capacitor.isNativePlatform() ? '' : base64DataUrl,
      thumbnailDataUrl: thumb,
      localFileUri,
      fileName: safeFile,
      relativePath,
      watermark: {
        projectName: '',
        pointCode: pointId,
        status: 'EXISTENTE',
        easting: 0,
        northing: 0,
        utmZone: 23,
        utmHemisphere: 'S',
        elevation: 0,
        elevationSource: 'GNSS',
        lat: 0,
        lng: 0,
        accuracyM: 0,
        azimuthDeg: 0,
        capturedAt: new Date().toISOString(),
        notes: '',
      },
      createdAt: new Date().toISOString(),
    });
  } else if (!existing.localFileUri || !existing.dataUrl) {
    await db.photos.put({
      ...existing,
      dataUrl: Capacitor.isNativePlatform() ? existing.dataUrl : existing.dataUrl || base64DataUrl,
      thumbnailDataUrl: existing.thumbnailDataUrl || thumb,
      localFileUri: localFileUri ?? existing.localFileUri,
      fileName: existing.fileName || safeFile,
      relativePath: existing.relativePath || relativePath,
    });
  }

  return { localFileUri, relativePath };
}

/**
 * Uploads a single photo to the sync Host and emits the lightweight
 * `NEW_PHOTO_AVAILABLE` signal.
 */
export async function uploadSinglePhotoAndSignal(
  baseUrl: string,
  roomCode: string,
  photo: FieldPhoto,
): Promise<void> {
  const dataUrl =
    photo.dataUrl ||
    (await globalPhotoSyncQueue.readPhotoFromLocalDisk(
      photo.id,
      photo.relativePath,
    ));
  if (!dataUrl) return;

  await fetchWithTimeout(
    `${baseUrl}/photo?code=${encodeURIComponent(roomCode)}&photoId=${encodeURIComponent(photo.id)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        photoId: photo.id,
        pointId: photo.pointId,
        dataUrl,
      }),
    },
  );

  const signal: NewPhotoAvailableSignal = {
    type: 'NEW_PHOTO_AVAILABLE',
    kind: 'POINT',
    pointId: photo.pointId,
    photoId: photo.id,
    fileName: photo.fileName,
    relativePath: photo.relativePath,
  };
  await fetchWithTimeout(`${baseUrl}/photo-signal?code=${encodeURIComponent(roomCode)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(signal),
  });
}

/**
 * Envia uma única foto de poda para o Host e emite sinal leve `NEW_PHOTO_AVAILABLE` (`kind: 'PRUNING'`).
 */
export async function uploadSinglePruningPhotoAndSignal(
  baseUrl: string,
  roomCode: string,
  desc: PruningSyncPhotoDescriptor,
): Promise<void> {
  const dataUrl = await readPhotoDataUrlFromDisk({
    id: desc.photoId,
    dataUrl: desc.dataUrl,
    relativePath: desc.relativePath,
    localFileUri: desc.localFileUri,
    fileName: desc.fileName,
    projectId: desc.projectId,
  });
  if (!dataUrl) return;

  await fetchWithTimeout(
    `${baseUrl}/photo?code=${encodeURIComponent(roomCode)}&photoId=${encodeURIComponent(desc.photoId)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        photoId: desc.photoId,
        pruningId: desc.pruningId,
        projectId: desc.projectId,
        fileName: desc.fileName,
        relativePath: desc.relativePath,
        dataUrl,
      }),
    },
  );

  const signal: NewPhotoAvailableSignal = {
    type: 'NEW_PHOTO_AVAILABLE',
    kind: 'PRUNING',
    pointId: '',
    pruningId: desc.pruningId,
    projectId: desc.projectId,
    photoId: desc.photoId,
    fileName: desc.fileName,
    relativePath: desc.relativePath,
  };
  await fetchWithTimeout(`${baseUrl}/photo-signal?code=${encodeURIComponent(roomCode)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(signal),
  });
}
