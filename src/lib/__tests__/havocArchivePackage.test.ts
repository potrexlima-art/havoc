import { describe, expect, it, vi, beforeEach } from 'vitest';
import JSZip from 'jszip';

const fsMockState = vi.hoisted(() => ({
  files: new Map<string, string>(),
  writeCalls: [] as Array<{ path: string; directory: unknown; dataLength: number; encoding?: unknown }>,
  appendCalls: [] as Array<{ path: string; directory: unknown; dataLength: number; encoding?: unknown }>,
  deleteCalls: [] as Array<{ path: string; directory: unknown }>,
}));

vi.mock('@capacitor/filesystem', () => ({
  Directory: {
    Cache: 'CACHE',
    Data: 'DATA',
    Documents: 'DOCUMENTS',
  },
  Encoding: {
    UTF8: 'utf8',
  },
  Filesystem: {
    deleteFile: vi.fn(async ({ path, directory }: { path: string; directory: unknown }) => {
      fsMockState.deleteCalls.push({ path, directory });
      fsMockState.files.delete(`${String(directory)}:${path}`);
    }),
    writeFile: vi.fn(
      async ({
        path,
        directory,
        data,
        encoding,
      }: {
        path: string;
        directory: unknown;
        data: string;
        encoding?: unknown;
      }) => {
        fsMockState.writeCalls.push({
          path,
          directory,
          dataLength: data.length,
          encoding,
        });
        fsMockState.files.set(`${String(directory)}:${path}`, data);
        return { uri: `file:///mock/${String(directory)}/${path}` };
      },
    ),
    appendFile: vi.fn(
      async ({
        path,
        directory,
        data,
        encoding,
      }: {
        path: string;
        directory: unknown;
        data: string;
        encoding?: unknown;
      }) => {
        fsMockState.appendCalls.push({
          path,
          directory,
          dataLength: data.length,
          encoding,
        });
        const key = `${String(directory)}:${path}`;
        fsMockState.files.set(key, (fsMockState.files.get(key) ?? '') + data);
      },
    ),
    stat: vi.fn(async ({ path, directory }: { path: string; directory: unknown }) => {
      const val = fsMockState.files.get(`${String(directory)}:${path}`);
      if (val === undefined) throw new Error('File does not exist');
      return { size: Math.floor((val.length * 3) / 4) };
    }),
    getUri: vi.fn(async ({ path, directory }: { path: string; directory: unknown }) => ({
      uri: `file:///mock/${String(directory)}/${path}`,
    })),
    mkdir: vi.fn(async () => ({})),
    readFile: vi.fn(async () => ({ data: '' })),
    copy: vi.fn(async () => ({ uri: '' })),
  },
}));

const dbMockState = vi.hoisted(() => ({
  project: null as Record<string, unknown> | null,
  data: null as Record<string, unknown> | null,
}));

vi.mock('../../db/database', () => ({
  db: {
    projects: {
      get: vi.fn(async (id: string) =>
        dbMockState.project && dbMockState.project.id === id ? dbMockState.project : undefined,
      ),
      put: vi.fn(async () => undefined),
    },
    points: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    spans: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    fences: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    croquiAnnotations: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    photos: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    tracks: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    prunings: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    serviceDrops: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    clearances: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    chatMessages: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    manualSketches: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    vectorDrawings: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    technicalSections: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    highwayOccupations: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    transmissionCrossings: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    cemigBlocks: { bulkPut: vi.fn(async () => undefined), where: vi.fn(() => ({ equals: () => ({ delete: vi.fn(), toArray: async () => [] }) })) },
    transaction: vi.fn(async (_mode: string, _tables: unknown, cb: () => Promise<void>) => cb()),
  },
}));

vi.mock('../../db/projectService', () => ({
  deleteProjectCascade: vi.fn(async () => undefined),
  loadIsolatedProjectData: vi.fn(async () => dbMockState.data),
  persistIsolatedServiceSnapshot: vi.fn(),
}));

import { Directory } from '@capacitor/filesystem';
import {
  HAVOC_BINARY_CHUNK_BYTES,
  buildHavocPackageObject,
  cleanBase64ToUint8Array,
  exportProjectToHavocArchive,
  formatHavocImportSummaryMessage,
  hydratePackageFromZipPhotos,
  inspectHavocArchiveBytes,
  writeUint8ArrayInChunksToFilesystem,
} from '../havocPackage';
import type { Project } from '../../types/models';

const TINY_JPEG_DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAA==';

describe('Pacote .havoc Completo em ZIP (manifest.json + dados.json + fotos/)', () => {
  beforeEach(() => {
    fsMockState.files.clear();
    fsMockState.writeCalls.length = 0;
    fsMockState.appendCalls.length = 0;
    fsMockState.deleteCalls.length = 0;
  });

  it('exporta ZIP válido contendo manifest.json, dados.json (com croqui/IP/cercas) e fotos sem recomprimir', async () => {
    const project: Project = {
      id: 'srv-zip-1',
      name: 'Obra Zona Rural 01',
      centerLat: -19.9,
      centerLng: -43.9,
      utmZone: 23,
      utmHemisphere: 'S',
      municipality: 'Belo Horizonte',
      concessionaire: 'CEMIG',
      datum: 'SIRGAS 2000',
      createdAt: '2026-01-01T10:00:00.000Z',
      updatedAt: '2026-01-01T12:00:00.000Z',
      croquiSettings: {
        basemapMode: 'SATELLITE',
        satOpacity: 0.78,
        showGrid: true,
        showPrunings: true,
        showClearances: true,
        labelOffsets: {
          'pt-1': { manualOffsetUtmX: 3.5, manualOffsetUtmY: -2.25, isManuallyPositioned: true },
        },
      },
    };

    dbMockState.project = project as unknown as Record<string, unknown>;
    dbMockState.data = {
      points: [
        {
          id: 'pt-1',
          projectId: project.id,
          code: 'PT-001',
          type: 'POSTE',
          lat: -19.9,
          lng: -43.9,
          easting: 615000,
          northing: 7799000,
          utmZone: 23,
          hemisphere: 'S',
          ip: { hasIp: true, armType: 'M', bracketType: 'Suporte S2', lampType: 'LED 150W' },
          createdAt: '2026-01-01T10:00:00.000Z',
          updatedAt: '2026-01-01T10:00:00.000Z',
        },
      ],
      spans: [
        {
          id: 'sp-1',
          projectId: project.id,
          fromPointId: 'pt-1',
          toPointId: 'pt-1',
          lengthMeters: 35,
          createdAt: '2026-01-01T10:00:00.000Z',
          updatedAt: '2026-01-01T10:00:00.000Z',
        },
      ],
      fences: [
        {
          id: 'fn-1',
          projectId: project.id,
          code: 'C-01',
          fromPointId: 'pt-1',
          toPointId: 'pt-1',
          fenceType: 'ARAME_LISO',
          lengthMeters: 42.5,
          createdAt: '2026-01-01T10:00:00.000Z',
          updatedAt: '2026-01-01T10:00:00.000Z',
        },
      ],
      annotations: [],
      photos: [
        {
          id: 'ph-pt-1',
          projectId: project.id,
          pointId: 'pt-1',
          fileName: 'PT-001_Geral.jpg',
          dataUrl: TINY_JPEG_DATA_URL,
          thumbnailDataUrl: TINY_JPEG_DATA_URL,
          timestamp: '2026-01-01T10:05:00.000Z',
          utm: { easting: 615000, northing: 7799000, zone: 23, hemisphere: 'S' },
        },
      ],
      tracks: [],
      prunings: [
        {
          id: 'pd-1',
          projectId: project.id,
          code: 'PODA-001',
          lat: -19.9001,
          lng: -43.9001,
          easting: 615010,
          northing: 7799010,
          utmZone: 23,
          hemisphere: 'S',
          species: 'Eucalipto',
          severity: 'MEDIA',
          createdAt: '2026-01-01T10:10:00.000Z',
          updatedAt: '2026-01-01T10:10:00.000Z',
          photos: [
            {
              id: 'ph-pd-1',
              projectId: project.id,
              fileName: 'PODA-001_Arvore.jpg',
              dataUrl: TINY_JPEG_DATA_URL,
              timestamp: '2026-01-01T10:10:00.000Z',
              utm: { easting: 615010, northing: 7799010, zone: 23, hemisphere: 'S' },
            },
          ],
        },
      ],
      serviceDrops: [],
      clearances: [],
      chatMessages: [],
      manualSketches: [],
      vectorDrawings: [],
      technicalSections: [],
      highwayOccupations: [],
      transmissionCrossings: [],
      cemigBlocks: [],
    };

    const exported = await exportProjectToHavocArchive(project.id);
    expect(exported.filename.endsWith('.havoc')).toBe(true);
    expect(exported.bytes[0]).toBe(0x50);
    expect(exported.bytes[1]).toBe(0x4b);
    expect(exported.manifest.counts.points).toBe(1);
    expect(exported.manifest.counts.prunings).toBe(1);
    expect(exported.manifest.counts.photos).toBe(2);

    const zip = await JSZip.loadAsync(exported.bytes);
    expect(zip.file('manifest.json')).not.toBeNull();
    expect(zip.file('dados.json')).not.toBeNull();
    expect(zip.file('fotos/PT-001_Geral.jpg')).not.toBeNull();
    expect(zip.file('fotos/poda_PODA-001_Arvore.jpg')).not.toBeNull();

    const dadosRaw = await zip.file('dados.json')!.async('string');
    expect(dadosRaw).not.toContain(TINY_JPEG_DATA_URL);

    // Round-trip de leitura e hidratação
    const inspected = await inspectHavocArchiveBytes(exported.bytes);
    expect(inspected.isZipArchive).toBe(true);
    expect(inspected.pkg.project.croquiSettings?.labelOffsets?.['pt-1']).toEqual({
      manualOffsetUtmX: 3.5,
      manualOffsetUtmY: -2.25,
      isManuallyPositioned: true,
    });

    const hydrated = await hydratePackageFromZipPhotos(inspected, project.id);
    expect(hydrated.photosSaved).toBe(2);
    expect(hydrated.pkg.data.photos[0].dataUrl).toBe(TINY_JPEG_DATA_URL);
    expect(hydrated.pkg.data.prunings[0].photos?.[0].dataUrl).toBe(TINY_JPEG_DATA_URL);
    expect(
      formatHavocImportSummaryMessage({
        pointsCount: hydrated.pkg.data.points.length,
        pruningsCount: hydrated.pkg.data.prunings.length,
        photosSaved: hydrated.photosSaved,
      }),
    ).toBe('Pacote importado: 1 pontos, 1 podas e 2 fotos salvas');
  });

  it('grava binário em chunks múltiplos exatos de 3 bytes sem Encoding.UTF8 e limpa cache prévio', async () => {
    expect(HAVOC_BINARY_CHUNK_BYTES % 3).toBe(0);
    expect(HAVOC_BINARY_CHUNK_BYTES).toBe(262144 * 3);

    const totalLen = HAVOC_BINARY_CHUNK_BYTES + 1025;
    const payload = new Uint8Array(totalLen);
    for (let i = 0; i < totalLen; i++) {
      payload[i] = (i * 31) & 0xff;
    }

    await writeUint8ArrayInChunksToFilesystem('teste.havoc', Directory.Cache, payload, {
      cleanBeforeWrite: true,
    });

    expect(fsMockState.deleteCalls).toHaveLength(1);
    expect(fsMockState.writeCalls).toHaveLength(1);
    expect(fsMockState.appendCalls).toHaveLength(1);
    expect(fsMockState.writeCalls[0].encoding).toBeUndefined();
    expect(fsMockState.appendCalls[0].encoding).toBeUndefined();

    const combinedBase64 = fsMockState.files.get('CACHE:teste.havoc') ?? '';
    const decoded = cleanBase64ToUint8Array(combinedBase64);
    expect(decoded.byteLength).toBe(payload.byteLength);
    expect(Array.from(decoded.slice(0, 64))).toEqual(Array.from(payload.slice(0, 64)));
    expect(Array.from(decoded.slice(-64))).toEqual(Array.from(payload.slice(-64)));
  });

  it('mantém compatibilidade retroativa ao ler .havoc legado em JSON puro', async () => {
    const project: Project = {
      id: 'srv-legacy',
      name: 'Legado',
      centerLat: -19.9,
      centerLng: -43.9,
      utmZone: 23,
      utmHemisphere: 'S',
      municipality: 'Belo Horizonte',
      concessionaire: 'CEMIG',
      datum: 'SIRGAS 2000',
      createdAt: '2026-01-01T10:00:00.000Z',
      updatedAt: '2026-01-01T10:00:00.000Z',
    };
    const pkg = buildHavocPackageObject(project, {
      points: [],
      spans: [],
      fences: [],
      annotations: [],
      photos: [],
      tracks: [],
      prunings: [],
      serviceDrops: [],
      clearances: [],
      chatMessages: [],
    });
    const bytes = new TextEncoder().encode(JSON.stringify(pkg));
    const inspected = await inspectHavocArchiveBytes(bytes);
    expect(inspected.isZipArchive).toBe(false);
    expect(inspected.pkg.project.id).toBe('srv-legacy');
  });
});
