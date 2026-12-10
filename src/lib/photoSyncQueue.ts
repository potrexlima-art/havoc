import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { db } from '../db/database';
import type { FieldPhoto } from '../types/models';
import {
  hasPhotoInDesktopStorage,
  isElectronDesktop,
  persistPhotoToDesktopStorage,
  readPhotoFromDesktopStorage,
} from '../utils/nativePlatform';

export interface NewPhotoAvailableSignal {
  type: 'NEW_PHOTO_AVAILABLE';
  pointId: string;
  photoId: string;
}

interface QueuedDownloadItem {
  pointId: string;
  photoId: string;
  baseUrl: string;
  roomCode: string;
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

async function createThumb200(dataUrl: string): Promise<string> {
  if (typeof document === 'undefined' || !dataUrl) return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width || 200;
      const h = img.naturalHeight || img.height || 200;
      const scale = Math.min(1, 200 / Math.max(w, h));
      const tw = Math.max(1, Math.round(w * scale));
      const th = Math.max(1, Math.round(h * scale));
      const canvas = document.createElement('canvas');
      canvas.width = tw;
      canvas.height = th;
      let ctx = canvas.getContext('2d');
      try {
        ctx?.drawImage(img, 0, 0, tw, th);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      } catch {
        resolve(dataUrl);
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        ctx = null;
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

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
  private onPhotoSynced?: (photoId: string, pointId: string) => void;

  constructor(onPhotoSynced?: (photoId: string, pointId: string) => void) {
    this.onPhotoSynced = onPhotoSynced;
  }

  setOnPhotoSynced(cb?: (photoId: string, pointId: string) => void): void {
    this.onPhotoSynced = cb;
  }

  get pendingCount(): number {
    return this.queue.length + (this.processing ? 1 : 0);
  }

  async hasLocalPhoto(photoId: string): Promise<boolean> {
    if (this.localCacheIds.has(photoId)) return true;

    const existing = await db.photos.get(photoId);
    if (existing && (existing.dataUrl || existing.localFileUri)) {
      this.localCacheIds.add(photoId);
      return true;
    }

    if (isElectronDesktop()) {
      if (await hasPhotoInDesktopStorage(photoId)) {
        this.localCacheIds.add(photoId);
        return true;
      }
    }

    if (Capacitor.isNativePlatform()) {
      try {
        await Filesystem.stat({
          path: `havoc_photos/${photoId}.jpg`,
          directory: Directory.Data,
        });
        this.localCacheIds.add(photoId);
        return true;
      } catch {
        // Not on disk yet
      }
    }

    return false;
  }

  async savePhotoToLocalDisk(
    photoId: string,
    jpegDataUrl: string,
  ): Promise<string | undefined> {
    this.localCacheIds.add(photoId);
    if (isElectronDesktop()) {
      return persistPhotoToDesktopStorage(photoId, jpegDataUrl);
    }
    if (!Capacitor.isNativePlatform()) return undefined;
    try {
      const base64 = toBase64Body(jpegDataUrl);
      if (!base64) return undefined;
      const res = await Filesystem.writeFile({
        path: `havoc_photos/${photoId}.jpg`,
        data: base64,
        directory: Directory.Data,
        recursive: true,
      });
      return res.uri;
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
    if (!signal.photoId || this.queuedIds.has(signal.photoId)) {
      return false;
    }
    const alreadyLocal = await this.hasLocalPhoto(signal.photoId);
    if (alreadyLocal) {
      return false;
    }
    this.queuedIds.add(signal.photoId);
    this.queue.push({
      pointId: signal.pointId,
      photoId: signal.photoId,
      baseUrl,
      roomCode,
    });
    void this.processNext();
    return true;
  }

  async enqueueMissingFromList(
    items: Array<{ pointId: string; photoId: string }>,
    baseUrl: string,
    roomCode: string,
  ): Promise<number> {
    let added = 0;
    for (const item of items) {
      const enqueued = await this.enqueueSignal(
        {
          type: 'NEW_PHOTO_AVAILABLE',
          pointId: item.pointId,
          photoId: item.photoId,
        },
        baseUrl,
        roomCode,
      );
      if (enqueued) added += 1;
    }
    return added;
  }

  private async processNext(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const item = this.queue.shift()!;
        try {
          if (await this.hasLocalPhoto(item.photoId)) {
            continue;
          }
          const url = `${item.baseUrl}/photo?code=${encodeURIComponent(item.roomCode)}&photoId=${encodeURIComponent(item.photoId)}`;
          const res = await fetch(url);
          if (!res.ok) continue;
          const payload = (await res.json()) as {
            photoId?: string;
            dataUrl?: string;
          };
          if (!payload?.dataUrl) continue;
          const dataUrl = toJpegDataUrl(payload.dataUrl);
          const localFileUri = await this.savePhotoToLocalDisk(
            item.photoId,
            dataUrl,
          );
          const thumbnailDataUrl = await createThumb200(dataUrl);
          const existing = await db.photos.get(item.photoId);
          if (existing) {
            await db.photos.put({
              ...existing,
              dataUrl: Capacitor.isNativePlatform() && localFileUri ? '' : dataUrl,
              thumbnailDataUrl,
              localFileUri: localFileUri ?? existing.localFileUri,
            });
          } else {
            const linkedPoint = item.pointId
              ? await db.points.get(item.pointId)
              : undefined;
            if (linkedPoint) {
              await db.photos.put({
                id: item.photoId,
                projectId: linkedPoint.projectId,
                pointId: item.pointId,
                dataUrl: Capacitor.isNativePlatform() && localFileUri ? '' : dataUrl,
                thumbnailDataUrl,
                localFileUri,
                fileName: `${linkedPoint.code}_${item.photoId.slice(-6)}.jpg`,
                relativePath: localFileUri ? `havoc_photos/${item.photoId}.jpg` : undefined,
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
            }
          }
          this.onPhotoSynced?.(item.photoId, item.pointId);
        } catch {
          // Keep going with the next photo in queue
        } finally {
          this.queuedIds.delete(item.photoId);
        }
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

/**
 * Envia arquivos físicos da fila `pendingMediaSync` via POST `/media/upload`.
 */
export async function flushPendingMediaSync(
  baseUrl: string,
  roomCode: string,
): Promise<number> {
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
      const url = `${baseUrl}/media/upload?code=${encodeURIComponent(roomCode)}&serviceId=${encodeURIComponent(item.serviceId)}&fileName=${encodeURIComponent(item.fileName)}`;
      const res = await fetch(url, {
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
  const res = await fetch(url);
  if (!res.ok) return null;
  const blob = await res.blob();
  const base64DataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('read fail'));
    reader.onerror = () => reject(new Error('read err'));
    reader.readAsDataURL(blob);
  });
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
  const thumb = await createThumb200(base64DataUrl);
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

  await fetch(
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
    pointId: photo.pointId,
    photoId: photo.id,
  };
  await fetch(`${baseUrl}/photo-signal?code=${encodeURIComponent(roomCode)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(signal),
  });
}
