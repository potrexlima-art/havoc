import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DriveCatalogEntry, DriveExportQueueRecord, DriveSyncMetaRecord } from '../driveSyncTypes';

const mockDbState = vi.hoisted(() => {
  const tables: Record<string, Map<string, any>> = {
    projects: new Map(),
    points: new Map(),
    spans: new Map(),
    fences: new Map(),
    croquiAnnotations: new Map(),
    photos: new Map(),
    tracks: new Map(),
    prunings: new Map(),
    serviceDrops: new Map(),
    clearances: new Map(),
    chatMessages: new Map(),
    manualSketches: new Map(),
    vectorDrawings: new Map(),
    technicalSections: new Map(),
    highwayOccupations: new Map(),
    transmissionCrossings: new Map(),
    cemigBlocks: new Map(),
    driveSyncMeta: new Map(),
    driveExportQueue: new Map(),
  };

  function makeTable(name: string) {
    const map = tables[name];
    return {
      get: vi.fn(async (id: string) => map.get(id)),
      put: vi.fn(async (row: any) => {
        const key = name === 'driveSyncMeta' ? row.projectId : row.id;
        map.set(key, row);
        return key;
      }),
      bulkPut: vi.fn(async (rows: any[]) => {
        for (const r of rows) {
          const key = name === 'driveSyncMeta' ? r.projectId : r.id;
          map.set(key, r);
        }
      }),
      bulkDelete: vi.fn(async (keys: string[]) => {
        for (const k of keys) map.delete(k);
      }),
      delete: vi.fn(async (key: string) => {
        map.delete(key);
      }),
      toArray: vi.fn(async () => Array.from(map.values())),
      where: vi.fn((field: string) => ({
        equals: (val: string) => ({
          toArray: async () =>
            Array.from(map.values()).filter((r) => r?.[field] === val),
          sortBy: async () =>
            Array.from(map.values()).filter((r) => r?.[field] === val),
          delete: async () => {
            for (const [k, v] of Array.from(map.entries())) {
              if (v?.[field] === val) map.delete(k);
            }
          },
        }),
      })),
      orderBy: vi.fn(() => ({
        reverse: () => ({
          toArray: async () => Array.from(map.values()).reverse(),
        }),
      })),
    };
  }

  return {
    tables,
    reset() {
      for (const m of Object.values(tables)) m.clear();
    },
    db: {
      projects: makeTable('projects'),
      points: makeTable('points'),
      spans: makeTable('spans'),
      fences: makeTable('fences'),
      croquiAnnotations: makeTable('croquiAnnotations'),
      photos: makeTable('photos'),
      tracks: makeTable('tracks'),
      prunings: makeTable('prunings'),
      serviceDrops: makeTable('serviceDrops'),
      clearances: makeTable('clearances'),
      chatMessages: makeTable('chatMessages'),
      manualSketches: makeTable('manualSketches'),
      vectorDrawings: makeTable('vectorDrawings'),
      technicalSections: makeTable('technicalSections'),
      highwayOccupations: makeTable('highwayOccupations'),
      transmissionCrossings: makeTable('transmissionCrossings'),
      cemigBlocks: makeTable('cemigBlocks'),
      driveSyncMeta: makeTable('driveSyncMeta'),
      driveExportQueue: makeTable('driveExportQueue'),
      transaction: vi.fn(async (...args: any[]) => {
        const cb = args[args.length - 1];
        return await cb();
      }),
    },
  };
});

const fsState = vi.hoisted(() => ({
  isNative: false,
  files: new Map<string, number>(),
  deletedFiles: [] as string[],
  deletedDirs: [] as string[],
  writtenFiles: [] as string[],
}));

vi.mock('../../db/database', () => ({
  db: mockDbState.db,
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => fsState.isNative,
    convertFileSrc: (uri: string) => `capacitor://localhost/${uri}`,
  },
  registerPlugin: vi.fn(() => ({})),
}));

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA', Documents: 'DOCUMENTS' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    mkdir: vi.fn(async () => {}),
    writeFile: vi.fn(async ({ path }: { path: string }) => {
      fsState.writtenFiles.push(path);
      return { uri: `file:///data/${path}` };
    }),
    readdir: vi.fn(async ({ path }: { path: string }) => {
      const prefix = path.endsWith('/') ? path : `${path}/`;
      const children = new Map<string, { name: string; type: 'file' | 'directory'; size?: number }>();
      for (const [k, size] of fsState.files.entries()) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        const slashIdx = rest.indexOf('/');
        if (slashIdx >= 0) {
          const dirName = rest.slice(0, slashIdx);
          children.set(dirName, { name: dirName, type: 'directory' });
        } else {
          children.set(rest, { name: rest, type: 'file', size });
        }
      }
      return { files: Array.from(children.values()) };
    }),
    stat: vi.fn(async ({ path }: { path: string }) => {
      const size = fsState.files.get(path);
      if (size === undefined) throw new Error('File not found');
      return { size, type: 'file', uri: `file:///data/${path}` };
    }),
    deleteFile: vi.fn(async ({ path }: { path: string }) => {
      fsState.files.delete(path);
      fsState.deletedFiles.push(path);
    }),
    rmdir: vi.fn(async ({ path }: { path: string }) => {
      const prefix = path.endsWith('/') ? path : `${path}/`;
      for (const k of Array.from(fsState.files.keys())) {
        if (k === path || k.startsWith(prefix)) {
          fsState.files.delete(k);
        }
      }
      fsState.deletedDirs.push(path);
    }),
  },
}));

import {
  clearLocalProjectCache,
  downloadProjectFromDrive,
  formatClearLocalCacheSummary,
  getClearLocalCacheEligibility,
  getDriveSyncOverview,
  loadDriveLocalState,
  refreshDriveCatalog,
  uploadProjectToDrive,
} from '../driveSyncService';
import { clearDriveFolderCache } from '../googleDriveApi';

describe('Drive cloud hydration and safe local cache clearing', () => {
  const storageMap = new Map<string, string>();
  const prevLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const prevFileReader = (globalThis as { FileReader?: typeof FileReader }).FileReader;

  beforeEach(() => {
    mockDbState.reset();
    clearDriveFolderCache();
    fsState.isNative = false;
    fsState.files.clear();
    fsState.deletedFiles.length = 0;
    fsState.deletedDirs.length = 0;
    fsState.writtenFiles.length = 0;
    storageMap.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storageMap.set(k, v);
        },
        removeItem: (k: string) => {
          storageMap.delete(k);
        },
      },
    });
    if (!prevFileReader) {
      Object.defineProperty(globalThis, 'FileReader', {
        configurable: true,
        value: class MockFileReader {
          result: string | null = null;
          onloadend: (() => void) | null = null;
          onerror: (() => void) | null = null;
          readAsDataURL(blob: Blob) {
            blob
              .arrayBuffer()
              .then((buf) => {
                const b64 = Buffer.from(buf).toString('base64');
                this.result = `data:${blob.type || 'image/jpeg'};base64,${b64}`;
                this.onloadend?.();
              })
              .catch(() => this.onerror?.());
          }
        },
      });
    }
    return () => {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevLocalStorage,
      });
      if (!prevFileReader) {
        Object.defineProperty(globalThis, 'FileReader', {
          configurable: true,
          value: undefined,
        });
      }
    };
  });

  function buildFakeDriveApi(options: {
    catalog: DriveCatalogEntry[];
    dadosJson?: unknown;
    dadosRawText?: string;
    surveyFolderName?: string;
    includeMidias?: boolean;
    omitCatalogFolderId?: boolean;
  }) {
    const folderName = options.surveyFolderName ?? 'Rua_Teste__svc-cloud-1';
    const mediaBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

    const fakeFetch: typeof fetch = async (input) => {
      const url = decodeURIComponent(String(input).replace(/\+/g, ' '));

      if (url.includes('/files/index-id?alt=media')) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            rootFolder: 'Havoc',
            updatedAt: '2026-12-24T10:00:00.000Z',
            projects: options.catalog.map((c) =>
              options.omitCatalogFolderId ? { ...c, driveFolderId: undefined } : c,
            ),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.includes('/files/dados-id?alt=media')) {
        if (options.dadosRawText !== undefined) {
          return new Response(options.dadosRawText, {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(options.dadosJson), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/files/media-pt1?alt=media')) {
        return new Response(mediaBytes, {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        });
      }

      if (url.includes('/files/media-pd1?alt=media')) {
        return new Response(mediaBytes, {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        });
      }

      if (url.includes('/files?')) {
        if (url.includes("name = 'Havoc'")) {
          return new Response(
            JSON.stringify({ files: [{ id: 'root-id', name: 'Havoc', mimeType: 'application/vnd.google-apps.folder' }] }),
            { status: 200 },
          );
        }
        if (url.includes("name = 'Havoc_Projetos'")) {
          return new Response(
            JSON.stringify({ files: [{ id: 'proj-dir', name: 'Havoc_Projetos', mimeType: 'application/vnd.google-apps.folder' }] }),
            { status: 200 },
          );
        }
        if (url.includes("name = 'Havoc_Levantamentos'")) {
          return new Response(
            JSON.stringify({ files: [{ id: 'surv-dir', name: 'Havoc_Levantamentos', mimeType: 'application/vnd.google-apps.folder' }] }),
            { status: 200 },
          );
        }
        if (url.includes("name = 'index.json'")) {
          return new Response(
            JSON.stringify({ files: [{ id: 'index-id', name: 'index.json', mimeType: 'application/json' }] }),
            { status: 200 },
          );
        }
        if (url.includes(`name = '${folderName}'`)) {
          return new Response(
            JSON.stringify({
              files: [{ id: 'svc-dir-1', name: folderName, mimeType: 'application/vnd.google-apps.folder' }],
            }),
            { status: 200 },
          );
        }
        if (url.includes("'surv-dir' in parents")) {
          return new Response(
            JSON.stringify({
              files: [{ id: 'svc-dir-1', name: folderName, mimeType: 'application/vnd.google-apps.folder' }],
            }),
            { status: 200 },
          );
        }
        if (url.includes("name = 'dados.json'") && url.includes("'svc-dir-1' in parents")) {
          return new Response(
            JSON.stringify({
              files:
                options.dadosJson !== undefined || options.dadosRawText !== undefined
                  ? [{ id: 'dados-id', name: 'dados.json', mimeType: 'application/json' }]
                  : [],
            }),
            { status: 200 },
          );
        }
        if (url.includes("name = 'midias'") && url.includes("'svc-dir-1' in parents")) {
          return new Response(
            JSON.stringify({
              files:
                options.includeMidias === false
                  ? []
                  : [{ id: 'midias-dir', name: 'midias', mimeType: 'application/vnd.google-apps.folder' }],
            }),
            { status: 200 },
          );
        }
        if (url.includes("name = 'exportacoes'") && url.includes("'svc-dir-1' in parents")) {
          return new Response(
            JSON.stringify({
              files: [{ id: 'exp-dir', name: 'exportacoes', mimeType: 'application/vnd.google-apps.folder' }],
            }),
            { status: 200 },
          );
        }
        if (url.includes("'midias-dir' in parents")) {
          return new Response(
            JSON.stringify({
              files: [
                { id: 'media-pt1', name: 'PT-001_Geral.jpg', mimeType: 'image/jpeg', size: '6' },
                { id: 'media-pd1', name: 'PODA-01_Poda.jpg', mimeType: 'image/jpeg', size: '6' },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    return {
      fetchImpl: fakeFetch,
      getToken: async () => 'fake-token',
    };
  }

  it('hydrates project, points, croqui, prunings, and midias/ via fallback folder lookup', async () => {
    const entry: DriveCatalogEntry = {
      id: 'svc-cloud-1',
      nome: 'Rua das Flores',
      version: 3,
      updatedAt: '2026-12-24T10:00:00.000Z',
      lastDevice: 'Tablet',
      tamanhoBytes: 2048,
      possuiMidia: true,
      quantidadePontos: 2,
      status: 'em_andamento',
      folderName: 'Rua_das_Flores__svc-cloud-1',
    };

    const api = buildFakeDriveApi({
      catalog: [entry],
      omitCatalogFolderId: true,
      surveyFolderName: 'Rua_das_Flores__svc-cloud-1',
      dadosJson: {
        schemaVersion: 1,
        project: {
          id: 'svc-cloud-1',
          name: 'Rua das Flores',
          municipality: 'Belo Horizonte - MG',
          concessionaire: 'CEMIG-D',
          datum: 'SIRGAS 2000',
          utmZone: 23,
          utmHemisphere: 'S',
          centerLat: -19.92,
          centerLng: -43.94,
          createdAt: '2026-12-24T09:00:00.000Z',
          updatedAt: '2026-12-24T10:00:00.000Z',
        },
        data: {
          points: [
            {
              id: 'pt-1',
              projectId: 'old-id',
              code: 'PT-001',
              lat: -19.92,
              lng: -43.94,
              photos: [{ id: 'ph-1', fileName: 'PT-001_Geral.jpg', relativePath: '' }],
            },
          ],
          spans: [{ id: 'sp-1', projectId: 'old-id', fromPointId: 'pt-1', toPointId: 'pt-2' }],
          croquiAnnotations: [{ id: 'an-1', projectId: 'old-id', type: 'STREET_LABEL', text: 'Rua das Flores' }],
          vectorDrawings: [{ id: 'vd-1', projectId: 'old-id', layer: 'CROQUI' }],
          cemigBlocks: [{ id: 'cb-1', projectId: 'old-id', kind: 'TRAFO' }],
          photos: [
            {
              id: 'ph-1',
              projectId: 'old-id',
              pointId: 'pt-1',
              fileName: 'PT-001_Geral.jpg',
              dataUrl: '',
              thumbnailDataUrl: '',
              createdAt: '2026-12-24T09:05:00.000Z',
            },
          ],
          prunings: [
            {
              id: 'pd-1',
              projectId: 'old-id',
              code: 'PODA-01',
              photos: [
                {
                  id: 'pph-1',
                  fileName: 'PODA-01_Poda.jpg',
                  dataUrl: '',
                  caption: 'Copa próxima',
                  timestamp: '2026-12-24T09:10:00.000Z',
                },
              ],
              createdAt: '2026-12-24T09:10:00.000Z',
            },
          ],
        },
        mediaManifest: [
          { photoId: 'ph-1', fileName: 'PT-001_Geral.jpg', kind: 'POINT', ownerId: 'pt-1' },
          { photoId: 'pph-1', fileName: 'PODA-01_Poda.jpg', kind: 'PRUNING', ownerId: 'pd-1' },
        ],
        exportedAt: '2026-12-24T10:00:00.000Z',
      },
    });

    await refreshDriveCatalog(api);
    const project = await downloadProjectFromDrive('svc-cloud-1', api);

    expect(project.id).toBe('svc-cloud-1');
    expect(mockDbState.tables.points.get('pt-1')?.projectId).toBe('svc-cloud-1');
    expect(mockDbState.tables.spans.get('sp-1')?.projectId).toBe('svc-cloud-1');
    expect(mockDbState.tables.croquiAnnotations.get('an-1')?.text).toBe('Rua das Flores');
    expect(mockDbState.tables.vectorDrawings.get('vd-1')?.projectId).toBe('svc-cloud-1');
    expect(mockDbState.tables.cemigBlocks.get('cb-1')?.projectId).toBe('svc-cloud-1');

    const hydratedPhoto = mockDbState.tables.photos.get('ph-1');
    expect(hydratedPhoto?.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(hydratedPhoto?.thumbnailDataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(mockDbState.tables.points.get('pt-1')?.photos[0].displayUrl).toBe(
      hydratedPhoto?.dataUrl,
    );

    const hydratedPruning = mockDbState.tables.prunings.get('pd-1');
    expect(hydratedPruning?.photos[0].dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);

    const meta = mockDbState.tables.driveSyncMeta.get('svc-cloud-1');
    expect(meta?.lastSyncStatus).toBe('SYNCED');
    expect(meta?.cachedLocally).toBe(true);
    expect(meta?.localDirty).toBe(false);
    expect(meta?.pendingMediaNames).toEqual([]);
  });

  it('throws clear errors when dados.json is missing or empty/corrupted', async () => {
    const entry: DriveCatalogEntry = {
      id: 'svc-missing',
      nome: 'Serviço Sem Dados',
      version: 1,
      updatedAt: '2026-12-24T10:00:00.000Z',
      lastDevice: 'Celular',
      tamanhoBytes: 0,
      possuiMidia: false,
      quantidadePontos: 0,
      status: 'em_andamento',
      folderName: 'Servico_Sem_Dados__svc-missing',
    };

    const missingApi = buildFakeDriveApi({
      catalog: [entry],
      surveyFolderName: 'Servico_Sem_Dados__svc-missing',
    });
    await refreshDriveCatalog(missingApi);
    await expect(downloadProjectFromDrive('svc-missing', missingApi)).rejects.toThrow(
      /dados\.json não encontrado/i,
    );

    const emptyApi = buildFakeDriveApi({
      catalog: [entry],
      surveyFolderName: 'Servico_Sem_Dados__svc-missing',
      dadosJson: {},
    });
    await refreshDriveCatalog(emptyApi);
    await expect(downloadProjectFromDrive('svc-missing', emptyApi)).rejects.toThrow(
      /vazio ou incompleto/i,
    );

    const corruptApi = buildFakeDriveApi({
      catalog: [entry],
      surveyFolderName: 'Servico_Sem_Dados__svc-missing',
      dadosRawText: '',
    });
    await refreshDriveCatalog(corruptApi);
    await expect(downloadProjectFromDrive('svc-missing', corruptApi)).rejects.toThrow(
      /vazio ou corrompido/i,
    );
  });

  it('blocks Limpar cache local when any data, photo, or export is pending', () => {
    const catalog: DriveCatalogEntry[] = [
      {
        id: 'p1',
        nome: 'Obra 1',
        version: 2,
        updatedAt: '2026-12-24T10:00:00.000Z',
        lastDevice: 'Tablet',
        tamanhoBytes: 1000,
        possuiMidia: true,
        quantidadePontos: 5,
        status: 'concluido',
        folderName: 'Obra_1__p1',
      },
    ];
    const baseMeta: DriveSyncMetaRecord = {
      projectId: 'p1',
      baseVersion: 2,
      remoteVersion: 2,
      lastSyncStatus: 'SYNCED',
      localDirty: false,
      cachedLocally: true,
      pendingMediaNames: [],
      updatedAt: '2026-12-24T10:00:00.000Z',
    };

    // Allowed when completely synced with zero pending exports for p1
    // (even if p2 has a pending export)
    const otherExport: DriveExportQueueRecord = {
      id: 'e-other',
      projectId: 'p2',
      projectName: 'Obra 2',
      filename: 'outro.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 120,
      blob: new Blob(['abc']),
      status: 'PENDING',
      createdAt: '2026-12-24T10:00:00.000Z',
    };
    expect(
      getClearLocalCacheEligibility(
        { catalog, metas: { p1: baseMeta }, exportQueue: [otherExport], isSyncing: false },
        'p1',
        true,
      ).canClear,
    ).toBe(true);

    // Blocked when syncing
    expect(
      getClearLocalCacheEligibility(
        { catalog, metas: { p1: baseMeta }, exportQueue: [], isSyncing: true },
        'p1',
        true,
      ).canClear,
    ).toBe(false);

    // Blocked when pending photo exists
    expect(
      getClearLocalCacheEligibility(
        {
          catalog,
          metas: { p1: { ...baseMeta, pendingMediaNames: ['PT-001.jpg'] } },
          exportQueue: [],
          isSyncing: false,
        },
        'p1',
        true,
      ).reason,
    ).toMatch(/1 foto/i);

    // Blocked when pending export exists for p1
    const p1Export: DriveExportQueueRecord = { ...otherExport, id: 'e-p1', projectId: 'p1' };
    expect(
      getClearLocalCacheEligibility(
        { catalog, metas: { p1: baseMeta }, exportQueue: [p1Export], isSyncing: false },
        'p1',
        true,
      ).reason,
    ).toMatch(/1 exporta/i);

    // Blocked when localDirty
    expect(
      getClearLocalCacheEligibility(
        {
          catalog,
          metas: { p1: { ...baseMeta, localDirty: true, lastSyncStatus: 'PENDING' } },
          exportQueue: [],
          isSyncing: false,
        },
        'p1',
        true,
      ).canClear,
    ).toBe(false);
  });

  it('clears ONLY local files/cache, never calls Drive API, preserves catalog, and reports freed MB', async () => {
    fsState.isNative = true;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('Google Drive API must NEVER be called during clearLocalProjectCache');
    });

    try {
      const entry: DriveCatalogEntry = {
        id: 'svc-clean-1',
        nome: 'Obra Finalizada',
        version: 4,
        updatedAt: '2026-12-24T10:00:00.000Z',
        lastDevice: 'Tablet',
        tamanhoBytes: 5_000_000,
        possuiMidia: true,
        quantidadePontos: 1,
        status: 'concluido',
        folderName: 'Obra_Finalizada__svc-clean-1',
      };
      const api = buildFakeDriveApi({
        catalog: [entry],
        surveyFolderName: 'Obra_Finalizada__svc-clean-1',
        dadosJson: {
          schemaVersion: 1,
          project: {
            id: 'svc-clean-1',
            name: 'Obra Finalizada',
            municipality: 'BH',
            concessionaire: 'CEMIG-D',
            datum: 'SIRGAS 2000',
            utmZone: 23,
            utmHemisphere: 'S',
            centerLat: -19.9,
            centerLng: -43.9,
            createdAt: '2026-12-24T08:00:00.000Z',
            updatedAt: '2026-12-24T10:00:00.000Z',
          },
          data: {
            points: [{ id: 'pt-c1', projectId: 'svc-clean-1', code: 'PT-001', lat: -19.9, lng: -43.9 }],
            photos: [
              {
                id: 'ph-c1',
                projectId: 'svc-clean-1',
                pointId: 'pt-c1',
                fileName: 'PT-001_Geral.jpg',
                relativePath: 'havoc_media/svc-clean-1/PT-001_Geral.jpg',
                dataUrl: '',
                thumbnailDataUrl: '',
                createdAt: '2026-12-24T09:00:00.000Z',
              },
            ],
            prunings: [],
          },
          mediaManifest: [],
          exportedAt: '2026-12-24T10:00:00.000Z',
        },
      });
      await refreshDriveCatalog(api);
      await downloadProjectFromDrive('svc-clean-1', api);

      // Seed heavy local files on disk + uploaded export + localStorage keys
      fsState.files.set('havoc_media/svc-clean-1/PT-001_Geral.jpg', 2 * 1024 * 1024);
      fsState.files.set('havoc_media/svc-clean-1/podas/PODA-01_Poda.jpg', 1024 * 1024);
      fsState.files.set('havoc_photos/ph-c1.jpg', 512 * 1024);
      fsState.files.set('backups/backup_svc-clean-1.json', 4096);
      storageMap.set('havoc_service_svc-clean-1', '{"ok":true}');
      storageMap.set('havoc_backup_svc-clean-1', '{"backup":true}');

      mockDbState.tables.driveExportQueue.set('exp-uploaded', {
        id: 'exp-uploaded',
        projectId: 'svc-clean-1',
        projectName: 'Obra Finalizada',
        filename: 'relatorio.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        blob: new Blob([new Uint8Array(1024)]),
        status: 'UPLOADED',
        createdAt: '2026-12-24T10:01:00.000Z',
      });
      await loadDriveLocalState();

      const result = await clearLocalProjectCache('svc-clean-1');

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result.freedBytes).toBeGreaterThan(3 * 1024 * 1024);
      expect(result.freedFilesCount).toBeGreaterThanOrEqual(4);
      expect(formatClearLocalCacheSummary(result)).toMatch(/MB liberados/i);

      expect(mockDbState.tables.projects.has('svc-clean-1')).toBe(false);
      expect(mockDbState.tables.points.has('pt-c1')).toBe(false);
      expect(mockDbState.tables.photos.has('ph-c1')).toBe(false);
      expect(mockDbState.tables.driveExportQueue.has('exp-uploaded')).toBe(false);
      expect(storageMap.has('havoc_service_svc-clean-1')).toBe(false);
      expect(storageMap.has('havoc_backup_svc-clean-1')).toBe(false);
      expect(fsState.deletedDirs).toContain('havoc_media/svc-clean-1');
      expect(fsState.deletedFiles).toContain('havoc_photos/ph-c1.jpg');
      expect(fsState.deletedFiles).toContain('backups/backup_svc-clean-1.json');

      // Catalog entry remains intact in index.json list for future on-demand re-download
      const overview = getDriveSyncOverview();
      expect(overview.catalog.some((c) => c.id === 'svc-clean-1')).toBe(true);
      expect(overview.metas['svc-clean-1']?.lastSyncStatus).toBe('CLOUD_ONLY');
      expect(overview.metas['svc-clean-1']?.cachedLocally).toBe(false);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('uploads each photo ONCE to exportacoes/Fotos/ and skips already-uploaded photos on re-sync', async () => {
    const uploadedPhotos: Array<{ parentId: string; name: string }> = [];
    const savedDadosPayloads: any[] = [];
    let fileSeq = 1;
    let indexState = {
      schemaVersion: 1,
      rootFolder: 'Havoc',
      updatedAt: '2026-12-24T10:00:00.000Z',
      projects: [] as any[],
    };
    const fotosFiles = new Map<string, { id: string; name: string; mimeType: string; size: string }>();

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = decodeURIComponent(String(input).replace(/\+/g, ' '));
      const method = (init?.method || 'GET').toUpperCase();

      if (method === 'GET' && url.includes('/files?')) {
        if (url.includes("name = 'Havoc'")) {
          return new Response(JSON.stringify({ files: [{ id: 'root-id', name: 'Havoc', mimeType: 'application/vnd.google-apps.folder' }] }), { status: 200 });
        }
        if (url.includes("name = 'Havoc_Projetos'")) {
          return new Response(JSON.stringify({ files: [{ id: 'proj-dir', name: 'Havoc_Projetos', mimeType: 'application/vnd.google-apps.folder' }] }), { status: 200 });
        }
        if (url.includes("name = 'Havoc_Levantamentos'")) {
          return new Response(JSON.stringify({ files: [{ id: 'surv-dir', name: 'Havoc_Levantamentos', mimeType: 'application/vnd.google-apps.folder' }] }), { status: 200 });
        }
        if (url.includes("name = 'index.json'")) {
          return new Response(JSON.stringify({ files: [{ id: 'index-id', name: 'index.json', mimeType: 'application/json' }] }), { status: 200 });
        }
        if (url.includes("name = 'midias'") && url.includes("'svc-dir' in parents")) {
          return new Response(JSON.stringify({ files: [{ id: 'midias-dir', name: 'midias', mimeType: 'application/vnd.google-apps.folder' }] }), { status: 200 });
        }
        if (url.includes("name = 'exportacoes'") && url.includes("'svc-dir' in parents")) {
          return new Response(JSON.stringify({ files: [{ id: 'exp-dir', name: 'exportacoes', mimeType: 'application/vnd.google-apps.folder' }] }), { status: 200 });
        }
        if (url.includes("name = 'Fotos'") && url.includes("'exp-dir' in parents")) {
          return new Response(JSON.stringify({ files: [{ id: 'fotos-dir', name: 'Fotos', mimeType: 'application/vnd.google-apps.folder' }] }), { status: 200 });
        }
        if (url.includes("'surv-dir' in parents")) {
          return new Response(JSON.stringify({ files: [{ id: 'svc-dir', name: 'Obra_Unica__svc-uniq-1', mimeType: 'application/vnd.google-apps.folder' }] }), { status: 200 });
        }
        if (url.includes("'fotos-dir' in parents") && !url.includes("name = '")) {
          return new Response(JSON.stringify({ files: Array.from(fotosFiles.values()) }), { status: 200 });
        }
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }

      if (method === 'GET' && url.includes('/files/index-id?alt=media')) {
        return new Response(JSON.stringify(indexState), { status: 200 });
      }

      if ((method === 'POST' || method === 'PATCH') && url.includes('/upload/drive/v3/files')) {
        const body = init?.body;
        if (typeof body === 'string') {
          const parsed = JSON.parse(body);
          if (url.includes('/dados-id')) savedDadosPayloads.push(parsed);
          else if (url.includes('/index-id')) indexState = parsed;
          return new Response(JSON.stringify({ id: url.includes('/dados-id') ? 'dados-id' : 'index-id', name: 'file.json', mimeType: 'application/json' }), { status: 200 });
        }
        if (body instanceof Blob) {
          const text = await body.text();
          const nameMatch = text.match(/"name":"([^"]+)"/);
          const parentMatch = text.match(/"parents":\["([^"]+)"\]/);
          const name = nameMatch?.[1] || `file-${fileSeq}`;
          const parentId = parentMatch?.[1] || '';
          if (name === 'dados.json') {
            const jsonStart = text.indexOf('{\n  "schemaVersion"');
            const fallbackStart = text.indexOf('{"schemaVersion"');
            const start = jsonStart >= 0 ? jsonStart : fallbackStart;
            const jsonEnd = text.lastIndexOf('\r\n--');
            if (start >= 0 && jsonEnd > start) {
              savedDadosPayloads.push(JSON.parse(text.slice(start, jsonEnd)));
            }
            return new Response(JSON.stringify({ id: 'dados-id', name, mimeType: 'application/json' }), { status: 200 });
          }
          const id = `drive-ph-${fileSeq++}`;
          uploadedPhotos.push({ parentId, name });
          fotosFiles.set(name.toLowerCase(), { id, name, mimeType: 'image/jpeg', size: '4' });
          return new Response(JSON.stringify({ id, name, mimeType: 'image/jpeg', size: '4' }), { status: 200 });
        }
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`);
    };

    const api = { fetchImpl: fakeFetch, getToken: async () => 'fake-token' };

    mockDbState.tables.projects.set('svc-uniq-1', {
      id: 'svc-uniq-1',
      name: 'Obra Unica',
      municipality: 'BH',
      concessionaire: 'CEMIG-D',
      datum: 'SIRGAS 2000',
      utmZone: 23,
      utmHemisphere: 'S',
      centerLat: -19.9,
      centerLng: -43.9,
      createdAt: '2026-12-24T09:00:00.000Z',
      updatedAt: '2026-12-24T09:00:00.000Z',
    });
    mockDbState.tables.photos.set('ph-1', {
      id: 'ph-1',
      projectId: 'svc-uniq-1',
      pointId: 'pt-1',
      fileName: 'PT-001_Geral.jpg',
      dataUrl: 'data:image/jpeg;base64,/9j/',
      thumbnailDataUrl: '',
      createdAt: '2026-12-24T09:05:00.000Z',
    });

    // First sync uploads PT-001_Geral.jpg ONCE to exportacoes/Fotos/ (parentId = fotos-dir)
    const first = await uploadProjectToDrive('svc-uniq-1', { api });
    expect(first.status).toBe('SYNCED');
    expect(uploadedPhotos).toEqual([{ parentId: 'fotos-dir', name: 'PT-001_Geral.jpg' }]);
    expect(mockDbState.tables.driveSyncMeta.get('svc-uniq-1')?.uploadedMediaFileIds?.['pt-001_geral.jpg']).toBe('drive-ph-1');
    expect(savedDadosPayloads[0]?.mediaManifest[0]).toMatchObject({
      photoId: 'ph-1',
      fileName: 'PT-001_Geral.jpg',
      driveFileId: 'drive-ph-1',
      uploaded: true,
    });

    // Second sync with 1 already-uploaded photo + 1 new photo uploads ONLY the new photo
    mockDbState.tables.photos.set('ph-2', {
      id: 'ph-2',
      projectId: 'svc-uniq-1',
      pointId: 'pt-2',
      fileName: 'PT-002_Geral.jpg',
      dataUrl: 'data:image/jpeg;base64,/9j/',
      thumbnailDataUrl: '',
      createdAt: '2026-12-24T09:10:00.000Z',
    });
    const second = await uploadProjectToDrive('svc-uniq-1', { api });
    expect(second.status).toBe('SYNCED');
    expect(uploadedPhotos).toEqual([
      { parentId: 'fotos-dir', name: 'PT-001_Geral.jpg' },
      { parentId: 'fotos-dir', name: 'PT-002_Geral.jpg' },
    ]);
    expect(savedDadosPayloads[1]?.mediaManifest).toHaveLength(2);
    expect(savedDadosPayloads[1]?.mediaManifest[0].uploaded).toBe(true);
    expect(savedDadosPayloads[1]?.mediaManifest[1]).toMatchObject({
      photoId: 'ph-2',
      fileName: 'PT-002_Geral.jpg',
      driveFileId: 'drive-ph-2',
      uploaded: true,
    });
  });
});
