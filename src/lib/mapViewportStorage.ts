export interface SavedMapViewport {
  lat: number;
  lng: number;
  zoom: number;
  updatedAt: number;
}

const STORAGE_PREFIX = 'havoc_map_viewport_';
const memoryViewports = new Map<string, SavedMapViewport>();

function buildStorageKey(projectId: string): string {
  return `${STORAGE_PREFIX}${projectId || 'default'}`;
}

function isValidViewport(
  v: unknown,
): v is { lat: number; lng: number; zoom: number } {
  if (!v || typeof v !== 'object') return false;
  const obj = v as Record<string, unknown>;
  return (
    typeof obj.lat === 'number' &&
    Number.isFinite(obj.lat) &&
    typeof obj.lng === 'number' &&
    Number.isFinite(obj.lng) &&
    typeof obj.zoom === 'number' &&
    Number.isFinite(obj.zoom) &&
    obj.lat >= -90 &&
    obj.lat <= 90 &&
    obj.lng >= -180 &&
    obj.lng <= 180 &&
    obj.zoom >= 1 &&
    obj.zoom <= 24
  );
}

/**
 * Salva a posição (centro lat/lng) e o zoom do mapa em memória, sessionStorage e localStorage
 * por projeto para preservar o enquadramento exato ao alternar abas ou editar postes.
 */
export function saveMapViewport(
  projectId: string,
  viewport: { lat: number; lng: number; zoom: number },
): void {
  if (!isValidViewport(viewport)) return;

  const key = buildStorageKey(projectId);
  const record: SavedMapViewport = {
    lat: Number(viewport.lat.toFixed(7)),
    lng: Number(viewport.lng.toFixed(7)),
    zoom: Number(viewport.zoom.toFixed(2)),
    updatedAt: Date.now(),
  };

  memoryViewports.set(key, record);
  const serialized = JSON.stringify(record);

  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(key, serialized);
    }
  } catch {
    // ignore storage quota errors
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, serialized);
    }
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Carrega a última posição e zoom salvos para o projeto atual (memória → sessionStorage → localStorage).
 */
export function loadMapViewport(projectId: string): SavedMapViewport | null {
  const key = buildStorageKey(projectId);

  const mem = memoryViewports.get(key);
  if (mem && isValidViewport(mem)) {
    return mem;
  }

  const readFromStorage = (storage: Storage | undefined): SavedMapViewport | null => {
    if (!storage) return null;
    try {
      const raw = storage.getItem(key);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      if (!isValidViewport(parsed)) return null;
      const obj = parsed as SavedMapViewport;
      const normalized: SavedMapViewport = {
        lat: obj.lat,
        lng: obj.lng,
        zoom: obj.zoom,
        updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
      };
      memoryViewports.set(key, normalized);
      return normalized;
    } catch {
      return null;
    }
  };

  const fromSession = readFromStorage(
    typeof sessionStorage !== 'undefined' ? sessionStorage : undefined,
  );
  if (fromSession) return fromSession;

  return readFromStorage(
    typeof localStorage !== 'undefined' ? localStorage : undefined,
  );
}
