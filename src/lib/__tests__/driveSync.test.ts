import { beforeEach, describe, expect, it } from 'vitest';
import {
  DRIVE_EXPORTS_SUBFOLDER,
  DRIVE_MEDIA_SUBFOLDER,
  DRIVE_PROJECTS_SUBFOLDER,
  DRIVE_ROOT_FOLDER_NAME,
  DRIVE_SURVEYS_SUBFOLDER,
} from '../driveSyncTypes';
import {
  checkDriveVersionConflict,
  computeProjectDriveStatus,
  getAutoSyncFieldEnabled,
  getDriveOfflineQueueCounts,
  resolveDriveExportSubfolder,
  setAutoSyncFieldEnabled,
} from '../driveSyncService';
import {
  buildSurveyDriveFolderName,
  clearDriveFolderCache,
  ensureDriveWorkspaceStructure,
  ensureSurveyFolderStructure,
} from '../googleDriveApi';
import { planCompletionExportTasks } from '../driveCompletionExporter';
import type { ExportBundle } from '../exporters/types';

describe('Google Drive Sync (Havoc Teste)', () => {
  beforeEach(() => {
    clearDriveFolderCache();
  });

  it('uses official Havoc root folder constant', () => {
    expect(DRIVE_ROOT_FOLDER_NAME).toBe('Havoc');
    expect(DRIVE_PROJECTS_SUBFOLDER).toBe('Havoc_Projetos');
    expect(DRIVE_SURVEYS_SUBFOLDER).toBe('Havoc_Levantamentos');
    expect(DRIVE_MEDIA_SUBFOLDER).toBe('midias');
    expect(DRIVE_EXPORTS_SUBFOLDER).toBe('exportacoes');
  });

  it('computes all project sync statuses correctly', () => {
    expect(computeProjectDriveStatus(false, undefined, { version: 2 })).toBe(
      'CLOUD_ONLY',
    );
    expect(computeProjectDriveStatus(true, undefined, undefined)).toBe(
      'LOCAL_ONLY',
    );
    expect(
      computeProjectDriveStatus(
        true,
        { baseVersion: 3, localDirty: false },
        { version: 3 },
      ),
    ).toBe('SYNCED');
    expect(
      computeProjectDriveStatus(
        true,
        { baseVersion: 3, localDirty: true },
        { version: 3 },
      ),
    ).toBe('PENDING');
    expect(
      computeProjectDriveStatus(
        true,
        { baseVersion: 2, localDirty: false },
        { version: 4 },
      ),
    ).toBe('UPDATE_AVAILABLE');
    expect(
      computeProjectDriveStatus(
        true,
        { baseVersion: 2, localDirty: true },
        { version: 4 },
      ),
    ).toBe('CONFLICT');
  });

  it('blocks overwrite by detecting conflict when remote.version > local.baseVersion', () => {
    const conflict = checkDriveVersionConflict(
      'proj-1',
      'Rede Centro',
      2,
      {
        id: 'proj-1',
        nome: 'Rede Centro',
        version: 3,
        updatedAt: '2026-12-23T18:00:00.000Z',
        lastDevice: 'Tablet',
        tamanhoBytes: 4200,
        possuiMidia: true,
        quantidadePontos: 12,
        status: 'em_andamento',
        folderName: 'Rede_Centro__proj-1',
      },
    );
    expect(conflict).not.toBeNull();
    expect(conflict?.remoteVersion).toBe(3);
    expect(conflict?.localBaseVersion).toBe(2);
    expect(conflict?.remoteLastDevice).toBe('Tablet');

    const noConflict = checkDriveVersionConflict(
      'proj-1',
      'Rede Centro',
      3,
      {
        id: 'proj-1',
        nome: 'Rede Centro',
        version: 3,
        updatedAt: '2026-12-23T18:00:00.000Z',
        lastDevice: 'Celular',
        tamanhoBytes: 4200,
        possuiMidia: false,
        quantidadePontos: 12,
        status: 'em_andamento',
        folderName: 'Rede_Centro__proj-1',
      },
    );
    expect(noConflict).toBeNull();
  });

  it('creates isolated Drive folder tree Havoc_Teste/{Havoc_Projetos,Havoc_Levantamentos/<svc>/{midias,exportacoes}}', async () => {
    const created: Array<{ name: string; parents?: string[] }> = [];
    let seq = 1;
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (init?.method === 'GET' && url.includes('/files?')) {
        return new Response(JSON.stringify({ files: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (init?.method === 'POST' && url.includes('/files?fields=id,name')) {
        const body = JSON.parse(String(init.body)) as {
          name: string;
          parents?: string[];
        };
        created.push(body);
        const id = `folder-${seq++}`;
        return new Response(JSON.stringify({ id, name: body.name }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected request: ${init?.method} ${url}`);
    };

    const api = {
      fetchImpl: fakeFetch,
      getToken: async () => 'fake-token',
    };

    const ws = await ensureDriveWorkspaceStructure(api);
    expect(ws.rootId).toBe('folder-1');
    expect(created[0].name).toBe('Havoc');
    expect(created.find((c) => c.name === 'Havoc_Projetos')?.parents).toEqual([
      ws.rootId,
    ]);
    expect(
      created.find((c) => c.name === 'Havoc_Levantamentos')?.parents,
    ).toEqual([ws.rootId]);

    const folderName = buildSurveyDriveFolderName('svc-01', 'Rua Bahia');
    const svc = await ensureSurveyFolderStructure(
      folderName,
      ws.surveysFolderId,
      undefined,
      api,
    );
    expect(created.find((c) => c.name === folderName)?.parents).toEqual([
      ws.surveysFolderId,
    ]);
    expect(created.find((c) => c.name === 'midias')?.parents).toEqual([
      svc.folderId,
    ]);
    expect(created.find((c) => c.name === 'exportacoes')?.parents).toEqual([
      svc.folderId,
    ]);
  });

  it('defaults autoSyncFieldEnabled to true and persists toggle changes', () => {
    const store = new Map<string, string>();
    const prevLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });
    try {
      expect(getAutoSyncFieldEnabled()).toBe(true);
      setAutoSyncFieldEnabled(false);
      expect(getAutoSyncFieldEnabled()).toBe(false);
      setAutoSyncFieldEnabled(true);
      expect(getAutoSyncFieldEnabled()).toBe(true);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevLocalStorage,
      });
    }
  });

  it('counts pending projects, photos (active + total), and exports accurately', () => {
    const now = '2026-12-23T20:00:00.000Z';
    const counts = getDriveOfflineQueueCounts(
      {
        catalog: [],
        metas: {
          p1: {
            projectId: 'p1',
            baseVersion: 1,
            lastSyncStatus: 'PENDING',
            localDirty: true,
            cachedLocally: true,
            uploadedMediaNames: ['foto_confirmada.jpg'],
            pendingMediaNames: ['foto_nova_1.jpg', 'foto_nova_2.jpg'],
            updatedAt: now,
          },
          p2: {
            projectId: 'p2',
            baseVersion: 2,
            lastSyncStatus: 'PENDING',
            localDirty: true,
            cachedLocally: true,
            pendingMediaNames: ['foto_p2.jpg'],
            updatedAt: now,
          },
          p3: {
            projectId: 'p3',
            baseVersion: 2,
            lastSyncStatus: 'CLOUD_ONLY',
            localDirty: true,
            cachedLocally: false,
            pendingMediaNames: ['ignored.jpg'],
            updatedAt: now,
          },
        },
        exportQueue: [
          {
            id: 'e1',
            projectId: 'p1',
            projectName: 'P1',
            filename: 'relatorio.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 100,
            blob: new Blob([]),
            status: 'PENDING',
            createdAt: now,
          },
          {
            id: 'e2',
            projectId: 'p1',
            projectName: 'P1',
            filename: 'antigo.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 100,
            blob: new Blob([]),
            status: 'UPLOADED',
            createdAt: now,
          },
        ],
        isRefreshingCatalog: false,
        isSyncing: false,
      },
      'p1',
    );
    expect(counts.pendingProjectsCount).toBe(2);
    expect(counts.pendingPhotosActive).toBe(2);
    expect(counts.pendingPhotosTotal).toBe(3);
    expect(counts.pendingExportsCount).toBe(1);
    expect(counts.totalPendingItems).toBe(6);
  });

  it('plans zero completion export tasks for an empty survey', () => {
    const emptyBundle: ExportBundle = {
      project: {
        id: 'empty-1',
        name: 'Vazio',
        municipality: 'BH',
        concessionaire: 'CEMIG-D',
        datum: 'SIRGAS 2000',
        utmZone: 23,
        utmHemisphere: 'S',
        centerLat: -19.9,
        centerLng: -43.9,
        createdAt: '2026-12-23T00:00:00.000Z',
        updatedAt: '2026-12-23T00:00:00.000Z',
      },
      points: [],
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
    };
    const tasks = planCompletionExportTasks(emptyBundle, { projectId: 'empty-1' });
    expect(tasks).toEqual([]);
  });

  it('plans deterministic completion export tasks only for populated modules', () => {
    const now = '2026-12-23T00:00:00.000Z';
    const populated: ExportBundle = {
      project: {
        id: 'proj-full',
        name: 'Rede Teste',
        municipality: 'BH',
        concessionaire: 'CEMIG-D',
        datum: 'SIRGAS 2000',
        utmZone: 23,
        utmHemisphere: 'S',
        centerLat: -19.9,
        centerLng: -43.9,
        createdAt: now,
        updatedAt: now,
        prordrRows: [
          {
            id: 'r1',
            stationCode: 'PT-001',
            hiM: 1.5,
            targetCode: 'PT-002',
            sightKind: 'VANTE',
            hzDeg: 0,
            hzMin: 0,
            zenithDeg: 90,
            zenithMin: 0,
            fmM: 1.5,
            dhM: 25,
            deltaZM: 0,
            azimuthDeg: 0,
            stationElevationM: 850,
            targetElevationM: 850,
          },
        ],
        ltParallelisms: [
          {
            id: 'ltp-1',
            ltName: 'LT 138kV Norte',
            stripWidthM: 20,
            minRequiredDistM: 5,
            poleNominalHeightM: 11,
            inputMode: 'MANUAL_GPS',
            points: [],
            createdAt: now,
            updatedAt: now,
          },
        ],
        networkCrossings: [
          {
            id: 'nc-1',
            title: 'Cruzamento Centro',
            upperNetworkLevel: 'MT',
            lowerNetworkLevel: 'BT',
            hasFlyTap: false,
            phases: [],
            createdAt: now,
            updatedAt: now,
          },
        ],
        railwayCrossings: [
          {
            id: 'rw-1',
            railwayName: 'MRS Logistica',
            concessionaire: 'MRS',
            kmLocation: '12+300',
            domainStripWidthM: 30,
            profiles: [],
            createdAt: now,
            updatedAt: now,
          },
        ],
      } as unknown as ExportBundle['project'],
      points: [
        {
          id: 'pt-1',
          projectId: 'proj-full',
          sequenceNumber: 1,
          code: 'PT-001',
          kind: 'POSTE',
          status: 'IMPLANTAR',
          poleMaterial: 'DT',
          poleType: 'DT_11_300',
          poleHeightM: 11,
          poleEffortDan: 300,
          lat: -19.9,
          lng: -43.9,
          easting: 610000,
          northing: 7800000,
          utmZone: 23,
          utmHemisphere: 'S',
          elevation: 850,
          elevationSource: 'GNSS',
          fixQuality: 'GNSS',
          accuracyM: 0.5,
          notes: '',
          createdAt: now,
          updatedAt: now,
        } as unknown as ExportBundle['points'][number],
      ],
      spans: [],
      annotations: [],
      photos: [
        {
          id: 'ph-1',
          projectId: 'proj-full',
          pointId: 'pt-1',
          fileName: 'PT-001_01.jpg',
          dataUrl: 'data:image/jpeg;base64,/9j/',
          createdAt: now,
          watermark: {
            projectName: 'Rede Teste',
            pointCode: 'PT-001',
            lat: -19.9,
            lng: -43.9,
            easting: 610000,
            northing: 7800000,
            utmZone: 23,
            utmHemisphere: 'S',
            elevation: 850,
            capturedAt: now,
          },
        } as ExportBundle['photos'][number],
      ],
      prunings: [
        {
          id: 'pd-1',
          projectId: 'proj-full',
          code: 'PODA-01',
          species: 'Ficus',
          treeSize: 'MEDIO',
          pruningType: 'LEVE',
          distanceMtM: 1.5,
          distanceBtM: 0.8,
          lat: -19.9,
          lng: -43.9,
          easting: 610005,
          northing: 7800005,
          elevation: 850,
          createdAt: now,
          updatedAt: now,
        } as ExportBundle['prunings'][number],
      ],
      serviceDrops: [],
      clearances: [
        {
          id: 'cl-1',
          projectId: 'proj-full',
          code: 'AF-01',
          situationNumber: 1,
          title: 'Sacada',
          dimensions: {},
          photos: [],
          createdAt: now,
          updatedAt: now,
        } as unknown as NonNullable<ExportBundle['clearances']>[number],
      ],
      highwayOccupations: [
        {
          id: 'hw-1',
          projectId: 'proj-full',
          highwayName: 'BR-040',
          authority: 'DNIT',
          kmStart: '10',
          kmEnd: '11',
          domainStripWidthM: 40,
          createdAt: now,
          updatedAt: now,
        } as unknown as NonNullable<ExportBundle['highwayOccupations']>[number],
      ],
      transmissionCrossings: [
        {
          id: 'lt-1',
          projectId: 'proj-full',
          ltName: 'LT 230kV Sul',
          ltVoltageKv: 230,
          distNetworkType: 'MT',
          crossingAngleDeg: 90,
          createdAt: now,
          updatedAt: now,
        } as unknown as NonNullable<ExportBundle['transmissionCrossings']>[number],
      ],
      technicalSections: [],
    };

    const tasks = planCompletionExportTasks(populated, { projectId: 'proj-full' });
    const ids = tasks.map((t) => t.id);
    const byId = new Map(tasks.map((t) => [t.id, t]));

    expect(ids).toContain('croqui-white-1000');
    expect(ids).toContain('croqui-sat-1000');
    expect(ids).toContain('croqui-white-500');
    expect(ids).toContain('croqui-sat-500');
    expect(byId.get('croqui-white-1000')?.filename).toBe('Croqui_Fundo_Branco_1-1000.pdf');
    expect(byId.get('croqui-sat-1000')?.filename).toBe('Croqui_Satelite_1-1000.pdf');
    expect(byId.get('croqui-white-500')?.filename).toBe('Croqui_Fundo_Branco_1-500.pdf');
    expect(byId.get('croqui-sat-500')?.filename).toBe('Croqui_Satelite_1-500.pdf');
    expect(byId.get('croqui-white-1000')?.subfolder).toBe('Croqui');
    expect(byId.get('croqui-sat-1000')?.subfolder).toBe('Croqui');
    expect(byId.get('croqui-white-500')?.subfolder).toBe('Croqui');
    expect(byId.get('croqui-sat-500')?.subfolder).toBe('Croqui');

    expect(byId.get('relatorio-quantitativo')?.subfolder).toBe('Relatorios');
    expect(byId.get('relatorio-geral')?.subfolder).toBe('Relatorios');
    expect(byId.get('planilha-csv')?.subfolder).toBe('Relatorios');
    expect(byId.get('planilha-xlsx')?.subfolder).toBe('Relatorios');
    expect(byId.get('memorial-docx')?.subfolder).toBe('Relatorios');
    expect(byId.get('cad-dxf')?.subfolder).toBe('KMZ');
    expect(byId.get('mapa-kml')?.subfolder).toBe('KMZ');
    expect(byId.get('mapa-kmz')?.subfolder).toBe('KMZ');
    expect(byId.get('prordr-pdf')?.subfolder).toBe('Croqui');
    expect(byId.get('prordr-csv')?.subfolder).toBe('Relatorios');
    expect(byId.get('travessia-lt-1')?.subfolder).toBe('Croqui');
    expect(byId.get('paralelismo-lt-1')?.subfolder).toBe('Croqui');
    expect(byId.get('travessia-mtbt-1')?.subfolder).toBe('Croqui');
    expect(byId.get('faixa-der-dnit-1')?.subfolder).toBe('Croqui');
    expect(byId.get('dossie-travessias')?.subfolder).toBe('Croqui');
    expect(byId.get('ferrovia-1')?.subfolder).toBe('Croqui');
    expect(byId.get('afastamento-predial-pdf')?.subfolder).toBe('Croqui');
    expect(byId.get('afastamento-prancha-1')?.subfolder).toBe('Croqui');
    expect(byId.get('podas-pdf')?.subfolder).toBe('Relatorios');
    expect(byId.get('podas-kml')?.subfolder).toBe('KMZ');
    expect(byId.get('podas-zip')?.subfolder).toBe('Relatorios');
    expect(byId.get('caderno-postes-pdf')?.subfolder).toBe('Relatorios');
    expect(byId.get('fotos-zip')?.subfolder).toBe('Fotos');
    // Fotos individuais NÃO devem ser reenviadas durante o fechamento (já sobem em campo para exportacoes/Fotos/)
    expect(ids.some((id) => id.startsWith('foto-midia-'))).toBe(false);
    expect(byId.get('pacote-completo-zip')?.subfolder).toBe('Relatorios');
    expect(byId.get('backup-havoc')?.subfolder).toBe('Relatorios');

    expect(resolveDriveExportSubfolder('Croqui_Satelite_1-500.pdf')).toBe('Croqui');
    expect(resolveDriveExportSubfolder('21_Relatorio_Ramais_Obra.pdf')).toBe('Croqui');
    expect(resolveDriveExportSubfolder('14_Travessia_MT_BT_1_FlyTap.pdf')).toBe('Croqui');
    expect(resolveDriveExportSubfolder('06_Planilha_Levantamento_Obra.xlsx')).toBe('Relatorios');
    expect(resolveDriveExportSubfolder('07_Memorial_Descritivo_Obra.docx')).toBe('Relatorios');
    expect(resolveDriveExportSubfolder('08_Levantamento_Obra_UTM23S.dxf')).toBe('KMZ');
    expect(resolveDriveExportSubfolder('10_Levantamento_Obra.kmz')).toBe('KMZ');
    expect(resolveDriveExportSubfolder('09_Levantamento_Obra.kml')).toBe('KMZ');
    expect(resolveDriveExportSubfolder('PT-001_Geral.jpg')).toBe('Fotos');
    expect(resolveDriveExportSubfolder('22_Fotos_Obra.zip')).toBe('Fotos');

    // Empty optional modules must NOT be scheduled
    expect(ids).not.toContain('corte-tecnico-1');
    expect(ids).not.toContain('ramais-pdf');

    // Filenames must be deterministic (same across repeated calls)
    const tasksAgain = planCompletionExportTasks(populated, {
      projectId: 'proj-full',
    });
    expect(tasksAgain.map((t) => t.filename)).toEqual(
      tasks.map((t) => t.filename),
    );
  });

  it('prefers window.CapacitorWebFetch and surfaces structured Drive API HTTP errors', async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    let usedCapacitorWebFetch = false;
    (globalThis as { window?: unknown }).window = {
      CapacitorWebFetch: async () => {
        usedCapacitorWebFetch = true;
        return new Response(
          JSON.stringify({
            error: { status: 'PERMISSION_DENIED', message: 'Google Drive API disabled' },
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        );
      },
    };
    try {
      await expect(
        ensureDriveWorkspaceStructure({
          getToken: async () => 'fake-token',
        }),
      ).rejects.toThrow(/HTTP 403.*PERMISSION_DENIED.*Google Drive API disabled/);
      expect(usedCapacitorWebFetch).toBe(true);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
