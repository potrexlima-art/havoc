import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeBoundsDimensionsKm,
  computeRegionTilePlan,
  deleteOfflinePackage,
  downloadTilesBatch,
  listOfflinePackages,
  saveOfflinePackage,
  type OfflineCachePackage,
  type OfflineTileTask,
} from '../offlineTileCache';

function createMemoryLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('Offline Map Download & Cache Manager', () => {
  const originalLocalStorage = globalThis.localStorage;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryLocalStorage(),
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
    });
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('calcula faixa de zoom selecionada (14..18), tiles e dimensões em km', () => {
    const bounds = {
      north: -19.915,
      south: -19.925,
      east: -43.935,
      west: -43.945,
    };
    const dims = computeBoundsDimensionsKm(bounds);
    expect(dims.widthKm).toBeGreaterThan(0.9);
    expect(dims.heightKm).toBeGreaterThan(1.0);
    expect(dims.areaKm2).toBeGreaterThan(0.9);

    const plan = computeRegionTilePlan({
      bounds,
      mode: 'both',
      satelliteProvider: 'GOOGLE_HYBRID',
      mapUrlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      minZoom: 14,
      targetMaxZoom: 16,
    });
    expect(plan.minZoom).toBe(14);
    expect(plan.maxZoom).toBe(16);
    expect(plan.totalTiles).toBe(plan.satTiles + plan.mapTiles);
    expect(plan.estimatedMb).toBeGreaterThan(0);
    const tasks = plan.buildTasks();
    expect(tasks.length).toBe(plan.totalTiles);
    expect(tasks.every((t) => t.z >= 14 && t.z <= 16)).toBe(true);
  });

  it('salva, lista e exclui pacotes preservando tiles compartilhados', async () => {
    const pkg1: OfflineCachePackage = {
      id: 'pkg-1',
      name: 'Pacote Centro',
      createdAt: '2026-12-19T10:00:00.000Z',
      minZoom: 14,
      maxZoom: 16,
      mode: 'sat',
      satelliteProvider: 'GOOGLE_HYBRID',
      bounds: { north: -19.91, south: -19.92, east: -43.93, west: -43.94 },
      tileKeys: ['sat_14_1_1', 'sat_14_1_2'],
      tileCount: 2,
      estimatedBytes: 40960,
    };
    const pkg2: OfflineCachePackage = {
      ...pkg1,
      id: 'pkg-2',
      name: 'Pacote Vizinho',
      tileKeys: ['sat_14_1_2', 'sat_14_1_3'],
    };

    saveOfflinePackage(pkg1);
    saveOfflinePackage(pkg2);
    expect(listOfflinePackages().map((p) => p.id)).toEqual(['pkg-2', 'pkg-1']);

    const res = await deleteOfflinePackage('pkg-1');
    expect(res.remainingPackages.map((p) => p.id)).toEqual(['pkg-2']);
    expect(listOfflinePackages().map((p) => p.id)).toEqual(['pkg-2']);
  });

  it('coleta failedTasks quando rede falha e permite cancelamento imediato', async () => {
    const tasks: OfflineTileTask[] = [
      { layer: 'map', z: 14, x: 1, y: 1, url: 'https://example.invalid/1.png' },
      { layer: 'map', z: 14, x: 1, y: 2, url: 'https://example.invalid/2.png' },
    ];
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('network down')) as typeof fetch;

    const res = await downloadTilesBatch(tasks, { concurrency: 2, delayMs: 0 });
    expect(res.failed).toBe(2);
    expect(res.failedTasks).toHaveLength(2);
    expect(res.cancelled).toBe(false);

    const ac = new AbortController();
    ac.abort();
    const cancelledRes = await downloadTilesBatch(tasks, {
      concurrency: 2,
      delayMs: 0,
      signal: ac.signal,
    });
    expect(cancelledRes.cancelled).toBe(true);
    expect(cancelledRes.completed).toBe(0);
  });
});
