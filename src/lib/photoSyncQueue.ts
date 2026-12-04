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

  async readPhotoFromLocalDisk(photoId: string): Promise<string | null> {
    if (isElectronDesktop()) {
      const desktopData = await readPhotoFromDesktopStorage(photoId);
      if (desktopData) return desktopData;
    }

    if (Capacitor.isNativePlatform()) {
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
              dataUrl,
              thumbnailDataUrl,
              localFileUri,
            });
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
    photo.dataUrl || (await globalPhotoSyncQueue.readPhotoFromLocalDisk(photo.id));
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
