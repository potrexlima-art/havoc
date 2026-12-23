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
  setAutoSyncFieldEnabled,
} from '../driveSyncService';
import {
  buildSurveyDriveFolderName,
  clearDriveFolderCache,
  ensureDriveWorkspaceStructure,
  ensureSurveyFolderStructure,
} from '../googleDriveApi';

describe('Google Drive Sync (Havoc Teste)', () => {
  beforeEach(() => {
    clearDriveFolderCache();
  });

  it('uses isolated Havoc_Teste root folder constant', () => {
    expect(DRIVE_ROOT_FOLDER_NAME).toBe('Havoc_Teste');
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
    expect(created[0].name).toBe('Havoc_Teste');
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
});
