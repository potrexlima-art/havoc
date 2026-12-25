import type L from 'leaflet';
import type { SatelliteProvider } from '../types/models';
import { isAppInteracting } from './interactionGuard';
import { SATELLITE_PROVIDERS } from './satelliteProviders';

export type OfflineTileLayerKind = 'map' | 'sat';
export type OfflineDownloadMode = 'sat' | 'map' | 'both';

export interface OfflineBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface OfflineTileTask {
  layer: OfflineTileLayerKind;
  z: number;
  x: number;
  y: number;
  url: string;
}

export interface OfflineTileCacheStats {
  totalTiles: number;
  totalBytes: number;
  satTiles: number;
  satBytes: number;
  mapTiles: number;
  mapBytes: number;
}

export interface OfflineRegionPlan {
  minZoom: number;
  maxZoom: number;
  cappedTo18: boolean;
  tooLarge: boolean;
  totalTiles: number;
  satTiles: number;
  mapTiles: number;
  estimatedMb: number;
  buildTasks: () => OfflineTileTask[];
}

export interface OfflineDownloadProgress {
  completed: number;
  downloaded: number;
  skipped: number;
  failed: number;
  total: number;
  bytesDownloaded: number;
  cancelled: boolean;
  paused?: boolean;
  failedTasks?: OfflineTileTask[];
}

export interface OfflineCachePackage {
  id: string;
  name: string;
  projectName?: string;
  createdAt: string;
  minZoom: number;
  maxZoom: number;
  mode: OfflineDownloadMode;
  satelliteProvider: SatelliteProvider;
  bounds: OfflineBounds;
  tileKeys: string[];
  tileCount: number;
  estimatedBytes: number;
}

const OFFLINE_PACKAGES_STORAGE_KEY = 'havoc_offline_map_packages_v1';

interface TileRecord {
  key: string;
  blob: Blob;
}

interface TileMetaRecord {
  key: string;
  layer: OfflineTileLayerKind;
  z: number;
  x: number;
  y: number;
  sizeBytes: number;
  updatedAt: number;
}

const DB_NAME = 'havoc_offline_tiles_db';
const DB_VERSION = 1;
const STORE_TILES = 'tiles';
const STORE_META = 'tile_meta';
const INDEX_BY_LAYER = 'by_layer';

const MAX_MERCATOR_LAT = 85.05112878;
const AUTO_CAP_TILE_THRESHOLD = 6000;
const HARD_MAX_TILES = 12000;
const EST_SAT_KB_PER_TILE = 28;
const EST_MAP_KB_PER_TILE = 18;

export const SERVICE_BUFFER_OPTIONS_M = [300, 500, 1000, 2000] as const;
export type ServiceBufferMeters = (typeof SERVICE_BUFFER_OPTIONS_M)[number];

export interface ServiceAreaBoundsResult {
  bounds: OfflineBounds | null;
  source: 'POINTS' | 'GPS' | 'MAP_CENTER' | 'NONE';
  pointsCount: number;
}

export function computeServiceAreaBounds(params: {
  points: Array<{ lat: number; lng: number }>;
  bufferMeters: number;
  gpsCenter?: { lat: number; lng: number } | null;
  mapCenter?: { lat: number; lng: number } | null;
}): ServiceAreaBoundsResult {
  const validPoints = (params.points ?? []).filter(
    (p) =>
      typeof p.lat === 'number' &&
      typeof p.lng === 'number' &&
      Number.isFinite(p.lat) &&
      Number.isFinite(p.lng) &&
      Math.abs(p.lat) <= 90 &&
      Math.abs(p.lng) <= 180 &&
      !(Math.abs(p.lat) < 0.0001 && Math.abs(p.lng) < 0.0001),
  );
  const bufferM = Math.max(50, params.bufferMeters || 500);
  const expandBounds = (minLat: number, maxLat: number, minLng: number, maxLng: number): OfflineBounds => {
    const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
    const dLat = bufferM / 111320;
    const dLng = bufferM / (111320 * Math.max(0.1, Math.cos(midLatRad)));
    return {
      south: Math.max(-MAX_MERCATOR_LAT, minLat - dLat),
      north: Math.min(MAX_MERCATOR_LAT, maxLat + dLat),
      west: Math.max(-180, minLng - dLng),
      east: Math.min(180, maxLng + dLng),
    };
  };

  if (validPoints.length > 0) {
    let minLat = validPoints[0].lat;
    let maxLat = validPoints[0].lat;
    let minLng = validPoints[0].lng;
    let maxLng = validPoints[0].lng;
    for (const p of validPoints) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }
    return {
      bounds: expandBounds(minLat, maxLat, minLng, maxLng),
      source: 'POINTS',
      pointsCount: validPoints.length,
    };
  }

  const isValidCenter = (c?: { lat: number; lng: number } | null): c is { lat: number; lng: number } =>
    Boolean(
      c &&
        Number.isFinite(c.lat) &&
        Number.isFinite(c.lng) &&
        Math.abs(c.lat) <= 90 &&
        Math.abs(c.lng) <= 180 &&
        !(Math.abs(c.lat) < 0.0001 && Math.abs(c.lng) < 0.0001),
    );

  if (isValidCenter(params.gpsCenter)) {
    return {
      bounds: expandBounds(
        params.gpsCenter.lat,
        params.gpsCenter.lat,
        params.gpsCenter.lng,
        params.gpsCenter.lng,
      ),
      source: 'GPS',
      pointsCount: 0,
    };
  }

  if (isValidCenter(params.mapCenter)) {
    return {
      bounds: expandBounds(
        params.mapCenter.lat,
        params.mapCenter.lat,
        params.mapCenter.lng,
        params.mapCenter.lng,
      ),
      source: 'MAP_CENTER',
      pointsCount: 0,
    };
  }

  return { bounds: null, source: 'NONE', pointsCount: 0 };
}

let dbPromise: Promise<IDBDatabase> | null = null;
let knownCachedTileKeys: Set<string> | null = null;
let knownKeysPromise: Promise<Set<string>> | null = null;

const PASSIVE_SAVE_QUEUE_MAX = 120;
const PASSIVE_SAVE_INTERVAL_MS = 300;

interface PassiveTileSaveItem {
  layer: OfflineTileLayerKind;
  z: number;
  x: number;
  y: number;
  blob: Blob;
}

const passiveSaveQueue = new Map<string, PassiveTileSaveItem>();
let passiveFlushTimer: ReturnType<typeof setTimeout> | null = null;
let passiveFlushIdleId: number | null = null;
let passiveFlushRunning = false;

async function getKnownTileKeySet(): Promise<Set<string>> {
  if (knownCachedTileKeys) return knownCachedTileKeys;
  if (knownKeysPromise) return knownKeysPromise;

  knownKeysPromise = (async () => {
    try {
      const db = await openOfflineTilesDb();
      const keys = await new Promise<string[]>((resolve) => {
        const tx = db.transaction(STORE_META, 'readonly');
        const req = tx.objectStore(STORE_META).getAllKeys();
        req.onsuccess = () =>
          resolve((req.result as string[] | undefined) ?? []);
        req.onerror = () => resolve([]);
      });
      knownCachedTileKeys = new Set(keys);
    } catch {
      knownCachedTileKeys = new Set<string>();
    } finally {
      knownKeysPromise = null;
    }
    return knownCachedTileKeys;
  })();

  return knownKeysPromise;
}

async function isTileKnownInCache(
  layer: OfflineTileLayerKind,
  z: number,
  x: number,
  y: number,
): Promise<boolean> {
  const key = buildTileKey(layer, z, x, y);
  if (knownCachedTileKeys) {
    return knownCachedTileKeys.has(key);
  }
  const keySet = await getKnownTileKeySet();
  return keySet.has(key);
}

function schedulePassiveTileFlush(delayMs = PASSIVE_SAVE_INTERVAL_MS): void {
  if (passiveFlushRunning || passiveSaveQueue.size === 0) return;
  if (passiveFlushTimer !== null || passiveFlushIdleId !== null) return;

  const runTick = () => {
    passiveFlushTimer = null;
    passiveFlushIdleId = null;

    if (passiveSaveQueue.size === 0) return;
    if (isAppInteracting()) {
      schedulePassiveTileFlush(PASSIVE_SAVE_INTERVAL_MS);
      return;
    }

    const first = passiveSaveQueue.entries().next();
    if (first.done) return;
    const [key, item] = first.value;
    passiveSaveQueue.delete(key);

    passiveFlushRunning = true;
    void putCachedTile(item.layer, item.z, item.x, item.y, item.blob)
      .catch(() => {})
      .finally(() => {
        passiveFlushRunning = false;
        if (passiveSaveQueue.size > 0) {
          schedulePassiveTileFlush(PASSIVE_SAVE_INTERVAL_MS);
        }
      });
  };

  const win = typeof window !== 'undefined'
    ? (window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      })
    : undefined;

  if (win && typeof win.requestIdleCallback === 'function' && delayMs <= 0 && !isAppInteracting()) {
    passiveFlushIdleId = win.requestIdleCallback(runTick, { timeout: 600 });
  } else {
    passiveFlushTimer = setTimeout(() => {
      passiveFlushTimer = null;
      if (win && typeof win.requestIdleCallback === 'function' && !isAppInteracting()) {
        passiveFlushIdleId = win.requestIdleCallback(runTick, { timeout: 600 });
      } else {
        runTick();
      }
    }, Math.max(0, delayMs));
  }
}

function enqueuePassiveTileSave(
  layer: OfflineTileLayerKind,
  z: number,
  x: number,
  y: number,
  blob: Blob,
): void {
  if (!blob || blob.size <= 0) return;
  const key = buildTileKey(layer, z, x, y);
  if (knownCachedTileKeys?.has(key) || passiveSaveQueue.has(key)) return;
  if (passiveSaveQueue.size >= PASSIVE_SAVE_QUEUE_MAX) return;
  passiveSaveQueue.set(key, { layer, z, x, y, blob });
  schedulePassiveTileFlush(PASSIVE_SAVE_INTERVAL_MS);
}

function openOfflineTilesDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste dispositivo.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_TILES)) {
        db.createObjectStore(STORE_TILES, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        const metaStore = db.createObjectStore(STORE_META, { keyPath: 'key' });
        metaStore.createIndex(INDEX_BY_LAYER, 'layer', { unique: false });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Falha ao abrir IndexedDB de mapas offline.'));
    };
  });

  return dbPromise;
}

export function buildTileKey(
  layer: OfflineTileLayerKind,
  z: number,
  x: number,
  y: number,
): string {
  return `${layer}_${z}_${x}_${y}`;
}

export async function getCachedTileBlob(
  layer: OfflineTileLayerKind,
  z: number,
  x: number,
  y: number,
): Promise<Blob | null> {
  try {
    const db = await openOfflineTilesDb();
    const key = buildTileKey(layer, z, x, y);
    return await new Promise<Blob | null>((resolve) => {
      const tx = db.transaction(STORE_TILES, 'readonly');
      const req = tx.objectStore(STORE_TILES).get(key);
      req.onsuccess = () => {
        const rec = req.result as TileRecord | undefined;
        resolve(rec?.blob ?? null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function hasCachedTile(
  layer: OfflineTileLayerKind,
  z: number,
  x: number,
  y: number,
): Promise<boolean> {
  try {
    const db = await openOfflineTilesDb();
    const key = buildTileKey(layer, z, x, y);
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).getKey(key);
      req.onsuccess = () => resolve(req.result !== undefined);
      req.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function putCachedTile(
  layer: OfflineTileLayerKind,
  z: number,
  x: number,
  y: number,
  blob: Blob,
): Promise<void> {
  if (!blob || blob.size <= 0) return;

  const db = await openOfflineTilesDb();
  const key = buildTileKey(layer, z, x, y);

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_TILES, STORE_META], 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Erro ao salvar tile offline.'));
    tx.onabort = () => reject(tx.error ?? new Error('Transação abortada.'));

    const tileRecord: TileRecord = { key, blob };
    const metaRecord: TileMetaRecord = {
      key,
      layer,
      z,
      x,
      y,
      sizeBytes: blob.size,
      updatedAt: Date.now(),
    };

    tx.objectStore(STORE_TILES).put(tileRecord);
    tx.objectStore(STORE_META).put(metaRecord);
  });
  knownCachedTileKeys?.add(key);
}

export async function getOfflineTileCacheStats(): Promise<OfflineTileCacheStats> {
  try {
    const db = await openOfflineTilesDb();
    return await new Promise<OfflineTileCacheStats>((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).getAll();
      req.onsuccess = () => {
        const items = (req.result as TileMetaRecord[] | undefined) ?? [];
        let satTiles = 0;
        let satBytes = 0;
        let mapTiles = 0;
        let mapBytes = 0;
        for (const item of items) {
          if (item.layer === 'sat') {
            satTiles += 1;
            satBytes += item.sizeBytes || 0;
          } else {
            mapTiles += 1;
            mapBytes += item.sizeBytes || 0;
          }
        }
        resolve({
          totalTiles: satTiles + mapTiles,
          totalBytes: satBytes + mapBytes,
          satTiles,
          satBytes,
          mapTiles,
          mapBytes,
        });
      };
      req.onerror = () =>
        resolve({
          totalTiles: 0,
          totalBytes: 0,
          satTiles: 0,
          satBytes: 0,
          mapTiles: 0,
          mapBytes: 0,
        });
    });
  } catch {
    return {
      totalTiles: 0,
      totalBytes: 0,
      satTiles: 0,
      satBytes: 0,
      mapTiles: 0,
      mapBytes: 0,
    };
  }
}

export async function clearOfflineTileCache(
  layer?: OfflineTileLayerKind,
): Promise<void> {
  const db = await openOfflineTilesDb();
  if (!layer) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_TILES, STORE_META], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Erro ao limpar cache offline.'));
      tx.objectStore(STORE_TILES).clear();
      tx.objectStore(STORE_META).clear();
    });
    knownCachedTileKeys?.clear();
    passiveSaveQueue.clear();
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(OFFLINE_PACKAGES_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
    return;
  }

  const keysToDelete = await new Promise<string[]>((resolve, reject) => {
    const tx = db.transaction(STORE_META, 'readonly');
    const index = tx.objectStore(STORE_META).index(INDEX_BY_LAYER);
    const req = index.getAllKeys(IDBKeyRange.only(layer));
    req.onsuccess = () => resolve((req.result as string[] | undefined) ?? []);
    req.onerror = () => reject(req.error ?? new Error('Erro ao listar tiles do cache.'));
  });

  if (keysToDelete.length === 0) return;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_TILES, STORE_META], 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Erro ao remover camada offline.'));
    const tileStore = tx.objectStore(STORE_TILES);
    const metaStore = tx.objectStore(STORE_META);
    for (const key of keysToDelete) {
      tileStore.delete(key);
      metaStore.delete(key);
      knownCachedTileKeys?.delete(key);
      passiveSaveQueue.delete(key);
    }
  });
}

export async function getOldOfflineTilesStats(
  maxAgeDays = 7,
): Promise<{ oldTiles: number; oldBytes: number }> {
  try {
    const db = await openOfflineTilesDb();
    const cutoff = Date.now() - Math.max(1, maxAgeDays) * 86_400_000;
    return await new Promise<{ oldTiles: number; oldBytes: number }>((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).getAll();
      req.onsuccess = () => {
        const items = (req.result as TileMetaRecord[] | undefined) ?? [];
        let oldTiles = 0;
        let oldBytes = 0;
        for (const item of items) {
          if ((item.updatedAt || 0) < cutoff) {
            oldTiles += 1;
            oldBytes += item.sizeBytes || 0;
          }
        }
        resolve({ oldTiles, oldBytes });
      };
      req.onerror = () => resolve({ oldTiles: 0, oldBytes: 0 });
    });
  } catch {
    return { oldTiles: 0, oldBytes: 0 };
  }
}

export async function clearOldOfflineTiles(
  maxAgeDays = 7,
): Promise<{ deletedTiles: number; freedBytes: number }> {
  try {
    const db = await openOfflineTilesDb();
    const cutoff = Date.now() - Math.max(1, maxAgeDays) * 86_400_000;
    const expired = await new Promise<TileMetaRecord[]>((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).getAll();
      req.onsuccess = () => {
        const items = (req.result as TileMetaRecord[] | undefined) ?? [];
        resolve(items.filter((it) => (it.updatedAt || 0) < cutoff));
      };
      req.onerror = () => resolve([]);
    });

    if (expired.length > 0) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_TILES, STORE_META], 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Erro ao limpar tiles antigos.'));
        const tileStore = tx.objectStore(STORE_TILES);
        const metaStore = tx.objectStore(STORE_META);
        for (const rec of expired) {
          tileStore.delete(rec.key);
          metaStore.delete(rec.key);
          knownCachedTileKeys?.delete(rec.key);
          passiveSaveQueue.delete(rec.key);
        }
      });
    }

    const existingPackages = listOfflinePackages();
    if (existingPackages.length > 0) {
      const remaining = existingPackages.filter((pkg) => {
        const ts = Date.parse(pkg.createdAt || '');
        return !Number.isFinite(ts) || ts >= cutoff;
      });
      if (remaining.length !== existingPackages.length) {
        writeOfflinePackages(remaining);
      }
    }

    const freedBytes = expired.reduce((acc, rec) => acc + (rec.sizeBytes || 0), 0);
    return { deletedTiles: expired.length, freedBytes };
  } catch {
    return { deletedTiles: 0, freedBytes: 0 };
  }
}

export async function deleteOfflineTileKeys(keys: string[]): Promise<number> {
  if (keys.length === 0) return 0;
  try {
    const db = await openOfflineTilesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_TILES, STORE_META], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Erro ao remover blocos offline.'));
      const tileStore = tx.objectStore(STORE_TILES);
      const metaStore = tx.objectStore(STORE_META);
      for (const key of keys) {
        tileStore.delete(key);
        metaStore.delete(key);
        knownCachedTileKeys?.delete(key);
        passiveSaveQueue.delete(key);
      }
    });
    return keys.length;
  } catch {
    return 0;
  }
}

export function listOfflinePackages(): OfflineCachePackage[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(OFFLINE_PACKAGES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as OfflineCachePackage[];
  } catch {
    return [];
  }
}

function writeOfflinePackages(pkgs: OfflineCachePackage[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(OFFLINE_PACKAGES_STORAGE_KEY, JSON.stringify(pkgs));
  } catch {
    // ignore quota errors
  }
}

export function saveOfflinePackage(pkg: OfflineCachePackage): OfflineCachePackage[] {
  const existing = listOfflinePackages().filter((p) => p.id !== pkg.id);
  const next = [pkg, ...existing];
  writeOfflinePackages(next);
  return next;
}

export async function deleteOfflinePackage(packageId: string): Promise<{
  deletedTiles: number;
  remainingPackages: OfflineCachePackage[];
}> {
  const all = listOfflinePackages();
  const target = all.find((p) => p.id === packageId);
  const remainingPackages = all.filter((p) => p.id !== packageId);
  if (!target) {
    return { deletedTiles: 0, remainingPackages: all };
  }

  const stillReferenced = new Set<string>();
  for (const pkg of remainingPackages) {
    for (const k of pkg.tileKeys) {
      stillReferenced.add(k);
    }
  }
  const exclusiveKeys = target.tileKeys.filter((k) => !stillReferenced.has(k));
  const deletedTiles = await deleteOfflineTileKeys(exclusiveKeys);
  writeOfflinePackages(remainingPackages);
  return { deletedTiles, remainingPackages };
}

export function computeBoundsDimensionsKm(bounds: OfflineBounds): {
  widthKm: number;
  heightKm: number;
  areaKm2: number;
} {
  const avgLatRad = (((bounds.north + bounds.south) / 2) * Math.PI) / 180;
  const latDegKm = 111.32;
  const lngDegKm = 111.32 * Math.max(0.05, Math.cos(avgLatRad));
  const heightKm = Math.max(0, Math.abs(bounds.north - bounds.south) * latDegKm);
  const widthKm = Math.max(0, Math.abs(bounds.east - bounds.west) * lngDegKm);
  return {
    widthKm: Number(widthKm.toFixed(2)),
    heightKm: Number(heightKm.toFixed(2)),
    areaKm2: Number((widthKm * heightKm).toFixed(2)),
  };
}

export function resolveTileUrl(
  urlTemplate: string,
  z: number,
  x: number,
  y: number,
): string {
  const subdomains = ['a', 'b', 'c'];
  const sub = subdomains[Math.abs(x + y) % subdomains.length];
  return urlTemplate
    .replace('{s}', sub)
    .replace('{r}', '')
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
}

export function latLngToTileXY(
  lat: number,
  lng: number,
  z: number,
): { x: number; y: number } {
  const maxIndex = Math.pow(2, z) - 1;
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const normalizedLng = Math.max(-180, Math.min(180, lng));
  const n = Math.pow(2, z);
  const xRaw = Math.floor(((normalizedLng + 180) / 360) * n);
  const latRad = (clampedLat * Math.PI) / 180;
  const yRaw = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );

  return {
    x: Math.max(0, Math.min(maxIndex, xRaw)),
    y: Math.max(0, Math.min(maxIndex, yRaw)),
  };
}

interface ZoomSlice {
  z: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  count: number;
}

function buildZoomSlices(
  bounds: OfflineBounds,
  minZoom: number,
  maxZoom: number,
): ZoomSlice[] {
  const slices: ZoomSlice[] = [];
  for (let z = minZoom; z <= maxZoom; z += 1) {
    const nw = latLngToTileXY(bounds.north, bounds.west, z);
    const se = latLngToTileXY(bounds.south, bounds.east, z);
    const minX = Math.min(nw.x, se.x);
    const maxX = Math.max(nw.x, se.x);
    const minY = Math.min(nw.y, se.y);
    const maxY = Math.max(nw.y, se.y);
    const count = (maxX - minX + 1) * (maxY - minY + 1);
    slices.push({ z, minX, maxX, minY, maxY, count });
  }
  return slices;
}

function sumSliceTiles(slices: ZoomSlice[]): number {
  let total = 0;
  for (const s of slices) total += s.count;
  return total;
}

export function computeRegionTilePlan(params: {
  bounds: OfflineBounds;
  mode: OfflineDownloadMode;
  satelliteProvider: SatelliteProvider;
  mapUrlTemplate: string;
  minZoom?: number;
  targetMaxZoom?: number;
}): OfflineRegionPlan {
  const rawMinZoom = params.minZoom ?? 14;
  const minZoom = Math.max(10, Math.min(18, Math.round(rawMinZoom)));
  const rawMaxZoom = params.targetMaxZoom ?? 18;
  const targetMaxZoom = Math.max(minZoom, Math.min(19, Math.round(rawMaxZoom)));

  const satSpec =
    SATELLITE_PROVIDERS[params.satelliteProvider] ??
    SATELLITE_PROVIDERS.GOOGLE_HYBRID;

  const includeSat = params.mode === 'sat' || params.mode === 'both';
  const includeMap = params.mode === 'map' || params.mode === 'both';

  let satMaxZoom = includeSat
    ? Math.max(minZoom, Math.min(targetMaxZoom, satSpec.maxNativeZoom))
    : minZoom;
  let mapMaxZoom = includeMap
    ? Math.max(minZoom, Math.min(targetMaxZoom, 18))
    : minZoom;

  let effectiveMaxZoom = Math.max(
    minZoom,
    Math.max(includeSat ? satMaxZoom : minZoom, includeMap ? mapMaxZoom : minZoom),
  );

  let satSlices = includeSat ? buildZoomSlices(params.bounds, minZoom, satMaxZoom) : [];
  let mapSlices = includeMap ? buildZoomSlices(params.bounds, minZoom, mapMaxZoom) : [];

  let satTiles = sumSliceTiles(satSlices);
  let mapTiles = sumSliceTiles(mapSlices);
  let totalTiles = satTiles + mapTiles;
  let cappedTo18 = false;

  if (totalTiles > AUTO_CAP_TILE_THRESHOLD && effectiveMaxZoom > 18) {
    cappedTo18 = true;
    effectiveMaxZoom = 18;
    if (includeSat) {
      satMaxZoom = Math.min(satMaxZoom, 18);
      satSlices = buildZoomSlices(params.bounds, minZoom, satMaxZoom);
      satTiles = sumSliceTiles(satSlices);
    }
    if (includeMap) {
      mapMaxZoom = Math.min(mapMaxZoom, 18);
      mapSlices = buildZoomSlices(params.bounds, minZoom, mapMaxZoom);
      mapTiles = sumSliceTiles(mapSlices);
    }
    totalTiles = satTiles + mapTiles;
  }

  const estimatedMb =
    (satTiles * EST_SAT_KB_PER_TILE + mapTiles * EST_MAP_KB_PER_TILE) / 1024;
  const tooLarge = totalTiles > HARD_MAX_TILES;

  const buildTasks = (): OfflineTileTask[] => {
    const tasks: OfflineTileTask[] = [];
    if (includeSat) {
      for (const s of satSlices) {
        for (let x = s.minX; x <= s.maxX; x += 1) {
          for (let y = s.minY; y <= s.maxY; y += 1) {
            tasks.push({
              layer: 'sat',
              z: s.z,
              x,
              y,
              url: resolveTileUrl(satSpec.urlTemplate, s.z, x, y),
            });
          }
        }
      }
    }
    if (includeMap) {
      for (const s of mapSlices) {
        for (let x = s.minX; x <= s.maxX; x += 1) {
          for (let y = s.minY; y <= s.maxY; y += 1) {
            tasks.push({
              layer: 'map',
              z: s.z,
              x,
              y,
              url: resolveTileUrl(params.mapUrlTemplate, s.z, x, y),
            });
          }
        }
      }
    }
    return tasks;
  };

  return {
    minZoom,
    maxZoom: effectiveMaxZoom,
    cappedTo18,
    tooLarge,
    totalTiles,
    satTiles,
    mapTiles,
    estimatedMb,
    buildTasks,
  };
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isValidTileBlob(blob: Blob): boolean {
  if (!blob || blob.size <= 0) return false;
  if (!blob.type) return true;
  if (blob.type.startsWith('image/')) return true;
  if (blob.type === 'application/octet-stream') return true;
  return false;
}

export async function downloadTilesBatch(
  tasks: OfflineTileTask[],
  options: {
    concurrency?: number;
    delayMs?: number;
    signal?: AbortSignal;
    isPaused?: () => boolean;
    onProgress?: (progress: OfflineDownloadProgress) => void;
  } = {},
): Promise<OfflineDownloadProgress> {
  const concurrency = Math.max(1, Math.min(8, options.concurrency ?? 4));
  const delayMs = options.delayMs ?? 50;
  const signal = options.signal;
  const failedTasks: OfflineTileTask[] = [];

  const progress: OfflineDownloadProgress = {
    completed: 0,
    downloaded: 0,
    skipped: 0,
    failed: 0,
    total: tasks.length,
    bytesDownloaded: 0,
    cancelled: false,
    paused: false,
    failedTasks,
  };

  if (tasks.length === 0) {
    options.onProgress?.({ ...progress, failedTasks: [...failedTasks] });
    return progress;
  }

  let cursor = 0;
  let lastEmitAt = 0;

  const emitProgress = (force = false) => {
    if (!options.onProgress) return;
    const now = performance.now();
    if (force || now - lastEmitAt >= 90) {
      lastEmitAt = now;
      options.onProgress({ ...progress, failedTasks: [...failedTasks] });
    }
  };

  emitProgress(true);

  const worker = async () => {
    while (true) {
      if (signal?.aborted) {
        progress.cancelled = true;
        progress.paused = false;
        return;
      }
      while (options.isPaused?.() && !signal?.aborted) {
        if (!progress.paused) {
          progress.paused = true;
          emitProgress(true);
        }
        await sleepWithAbort(150, signal);
      }
      if (signal?.aborted) {
        progress.cancelled = true;
        progress.paused = false;
        return;
      }
      if (progress.paused) {
        progress.paused = false;
        emitProgress(true);
      }

      const index = cursor;
      cursor += 1;
      if (index >= tasks.length) return;

      const task = tasks[index];
      try {
        const alreadyCached = await hasCachedTile(task.layer, task.z, task.x, task.y);
        if (alreadyCached) {
          progress.skipped += 1;
          progress.completed += 1;
          emitProgress();
          continue;
        }

        const res = await fetch(task.url, { mode: 'cors', signal });
        if (!res.ok) {
          failedTasks.push(task);
          progress.failed += 1;
          progress.completed += 1;
          emitProgress();
          await sleepWithAbort(delayMs, signal);
          continue;
        }

        const blob = await res.blob();
        if (!isValidTileBlob(blob)) {
          failedTasks.push(task);
          progress.failed += 1;
          progress.completed += 1;
          emitProgress();
          await sleepWithAbort(delayMs, signal);
          continue;
        }

        await putCachedTile(task.layer, task.z, task.x, task.y, blob);
        progress.downloaded += 1;
        progress.bytesDownloaded += blob.size;
        progress.completed += 1;
        emitProgress();
        await sleepWithAbort(delayMs, signal);
      } catch {
        if (signal?.aborted) {
          progress.cancelled = true;
          progress.paused = false;
          return;
        }
        failedTasks.push(task);
        progress.failed += 1;
        progress.completed += 1;
        emitProgress();
        await sleepWithAbort(delayMs, signal);
      }
    }
  };

  const workerCount = Math.min(concurrency, tasks.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (signal?.aborted) {
    progress.cancelled = true;
  }
  progress.paused = false;
  progress.failedTasks = [...failedTasks];
  emitProgress(true);
  return progress;
}

export function createOfflineAwareTileLayer(
  LModule: typeof L,
  opts: {
    layer: OfflineTileLayerKind;
    urlTemplate: string;
    attribution: string;
    maxNativeZoom: number;
    maxZoom?: number;
  },
): L.TileLayer {
  class OfflineAwareTileLayer extends LModule.TileLayer {
    createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
      const tile = document.createElement('img');
      tile.alt = '';
      tile.setAttribute('role', 'presentation');
      tile.decoding = 'async';

      const loadBlobIntoImg = (blob: Blob) => {
        const objUrl = URL.createObjectURL(blob);
        let settled = false;
        const cleanup = () => {
          if (settled) return;
          settled = true;
          URL.revokeObjectURL(objUrl);
        };
        tile.onload = () => {
          cleanup();
          done(undefined, tile);
        };
        tile.onerror = () => {
          cleanup();
          done(new Error('Erro ao decodificar tile em cache'), tile);
        };
        tile.src = objUrl;
      };

      const loadDirectFallback = (tileUrl: string) => {
        tile.onload = () => done(undefined, tile);
        tile.onerror = () => done(new Error('Erro ao carregar tile online'), tile);
        tile.src = tileUrl;
      };

      void (async () => {
        const existsInCache = await isTileKnownInCache(
          opts.layer,
          coords.z,
          coords.x,
          coords.y,
        );
        if (existsInCache) {
          const cachedBlob = await getCachedTileBlob(
            opts.layer,
            coords.z,
            coords.x,
            coords.y,
          );
          if (cachedBlob) {
            loadBlobIntoImg(cachedBlob);
            return;
          }
        }

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          tile.style.opacity = '0';
          done(new Error('offline'), tile);
          return;
        }

        const tileUrl = this.getTileUrl(coords);
        try {
          const res = await fetch(tileUrl, { mode: 'cors' });
          if (!res.ok) {
            loadDirectFallback(tileUrl);
            return;
          }
          const blob = await res.blob();
          if (!isValidTileBlob(blob)) {
            loadDirectFallback(tileUrl);
            return;
          }
          loadBlobIntoImg(blob);
          enqueuePassiveTileSave(opts.layer, coords.z, coords.x, coords.y, blob);
        } catch {
          loadDirectFallback(tileUrl);
        }
      })();

      return tile;
    }
  }

  return new OfflineAwareTileLayer(opts.urlTemplate, {
    attribution: opts.attribution,
    maxZoom: opts.maxZoom ?? 23,
    maxNativeZoom: opts.maxNativeZoom,
    subdomains: ['a', 'b', 'c'],
    updateWhenIdle: true,
    updateWhenZooming: false,
    keepBuffer: 2,
    detectRetina: false,
  });
}
