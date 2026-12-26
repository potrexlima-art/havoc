import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatServiceDataSizeMb } from '../formatSize';
import {
  getWifiClientBlockedMessage,
  getWifiClientDrivePauseState,
  setWifiClientDrivePaused,
  flushPendingDriveSyncNow,
} from '../driveSyncService';
import { mergeDriveSurveyPayloads } from '../driveMerge';
import { runPreClosureAudit } from '../preClosureAudit';
import {
  clearOldOfflineTiles,
  computeRegionTilePlan,
  computeServiceAreaBounds,
} from '../offlineTileCache';
import type { Project, SurveyPoint } from '../../types/models';
import type { IsolatedProjectData } from '../../db/projectService';

function makeBaseProject(overrides: Partial<Project> = {}): Project {
  const now = '2026-12-25T12:00:00.000Z';
  return {
    id: 'svc-test-01',
    name: 'OS 123 - Teste',
    municipality: 'Belo Horizonte - MG',
    concessionaire: 'CEMIG-D',
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    centerLat: -19.92,
    centerLng: -43.94,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makePoint(overrides: Partial<SurveyPoint> & { id: string; code: string }): SurveyPoint {
  const now = '2026-12-25T12:00:00.000Z';
  return {
    projectId: 'svc-test-01',
    sequenceNumber: 1,
    lat: -19.92,
    lng: -43.94,
    easting: 610000,
    northing: 7796000,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850,
    elevationSource: 'GNSS',
    accuracyM: 1,
    fixQuality: 'GNSS',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    notes: '',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeEmptyData(overrides: Partial<IsolatedProjectData> = {}): IsolatedProjectData {
  return {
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
    manualSketches: [],
    vectorDrawings: [],
    technicalSections: [],
    highwayOccupations: [],
    transmissionCrossings: [],
    cemigBlocks: [],
    ...overrides,
  };
}

describe('5 Melhorias Pontuais do Havoc', () => {
  afterEach(() => {
    setWifiClientDrivePaused(false);
    vi.restoreAllMocks();
  });

  describe('1. Formatação de tamanhos em MB', () => {
    it('formata valores abaixo de 100 KB como "< 0,1 MB" e acima em MB com vírgula', () => {
      expect(formatServiceDataSizeMb(0)).toBe('< 0,1 MB');
      expect(formatServiceDataSizeMb(99 * 1024)).toBe('< 0,1 MB');
      expect(formatServiceDataSizeMb(27556 * 1024)).toBe('26,9 MB');
      expect(formatServiceDataSizeMb(3556 * 1024)).toBe('3,5 MB');
      expect(formatServiceDataSizeMb(10240 * 1024)).toBe('10,0 MB');
      expect(formatServiceDataSizeMb(undefined)).toBe('< 0,1 MB');
    });
  });

  describe('2. Proteção Wi-Fi ↔ Google Drive', () => {
    beforeEach(() => {
      setWifiClientDrivePaused(false);
    });

    it('pausa Drive no Cliente Wi-Fi com mensagem do host e restaura sem disparar upload', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      setWifiClientDrivePaused(true, 'Tablet (SM-X210)');
      expect(getWifiClientDrivePauseState()).toEqual({
        paused: true,
        hostName: 'Tablet (SM-X210)',
      });
      expect(getWifiClientBlockedMessage()).toBe(
        'Sincronização gerenciada pelo host (Tablet (SM-X210)) durante a sessão Wi-Fi.',
      );

      const res = await flushPendingDriveSyncNow();
      expect(res.uploadedProjects).toBe(0);
      expect(res.skippedReason).toContain('Tablet (SM-X210)');
      expect(fetchSpy).not.toHaveBeenCalled();

      setWifiClientDrivePaused(false);
      expect(getWifiClientDrivePauseState()).toEqual({ paused: false, hostName: '' });
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('3. Merge por ponto e croqui na sincronização do Drive', () => {
    it('faz união de pontos novos, mantém updatedAt mais recente e preserva croqui independente', () => {
      const localProject = makeBaseProject({
        croquiSettings: {
          basemapMode: 'SATELLITE',
          satOpacity: 0.78,
          showGrid: true,
          showPrunings: true,
          showClearances: true,
          labelOffsets: { 'lbl-local': { manualOffsetUtmX: 1, manualOffsetUtmY: 2 } },
        },
      });
      const remoteProject = makeBaseProject({
        driveFolderId: 'folder-abc',
        croquiSettings: {
          basemapMode: 'SATELLITE',
          satOpacity: 0.78,
          showGrid: true,
          showPrunings: true,
          showClearances: true,
          labelOffsets: { 'lbl-remote': { manualOffsetUtmX: 3, manualOffsetUtmY: 4 } },
        },
      });

      const localData = makeEmptyData({
        points: [
          makePoint({ id: 'pt-1', code: 'PT-001', sequenceNumber: 1, poleHeightM: 11, updatedAt: '2026-12-25T12:00:00.000Z' }),
          makePoint({ id: 'pt-local', code: 'PT-002', sequenceNumber: 2 }),
        ],
        annotations: [
          { id: 'ann-local', projectId: 'svc-test-01', type: 'TEXT', lat: -19.92, lng: -43.94, text: 'Rua A', colorHex: '#fff', createdAt: '2026-12-25T12:00:00.000Z' },
        ],
      });
      const remoteData = makeEmptyData({
        points: [
          makePoint({ id: 'pt-1', code: 'PT-001', sequenceNumber: 1, poleHeightM: 12, updatedAt: '2026-12-25T12:05:00.000Z' }),
          makePoint({ id: 'pt-remote', code: 'PT-003', sequenceNumber: 3 }),
        ],
        annotations: [
          { id: 'ann-remote', projectId: 'svc-test-01', type: 'TEXT', lat: -19.921, lng: -43.941, text: 'Rua B', colorHex: '#fff', createdAt: '2026-12-25T12:05:00.000Z' },
        ],
      });

      const res = mergeDriveSurveyPayloads({
        localProject,
        localData,
        remoteProject,
        remoteData,
      });

      expect(res.incompatibleConflicts).toHaveLength(0);
      expect(res.mergedData.points.map((p) => p.id)).toEqual(['pt-1', 'pt-local', 'pt-remote']);
      expect(res.mergedData.points.find((p) => p.id === 'pt-1')?.poleHeightM).toBe(12);
      expect(res.mergedData.annotations.map((a) => a.id).sort()).toEqual(['ann-local', 'ann-remote']);
      expect(res.mergedProject.driveFolderId).toBe('folder-abc');
      expect(Object.keys(res.mergedProject.croquiSettings?.labelOffsets ?? {}).sort()).toEqual([
        'lbl-local',
        'lbl-remote',
      ]);
    });

    it('sinaliza conflito manual apenas em alteração simultânea incompatível no mesmo campo/ponto', () => {
      const proj = makeBaseProject();
      const localData = makeEmptyData({
        points: [
          makePoint({ id: 'pt-1', code: 'PT-001', status: 'IMPLANTAR', poleHeightM: 11, updatedAt: '2026-12-25T12:00:01.000Z' }),
        ],
      });
      const remoteData = makeEmptyData({
        points: [
          makePoint({ id: 'pt-1', code: 'PT-001', status: 'RETIRAR', poleHeightM: 12, updatedAt: '2026-12-25T12:00:03.000Z' }),
        ],
      });

      const res = mergeDriveSurveyPayloads({
        localProject: proj,
        localData,
        remoteProject: proj,
        remoteData,
      });

      expect(res.incompatibleConflicts).toHaveLength(1);
      expect(res.incompatibleConflicts[0].pointCode).toBe('PT-001');
      expect(res.incompatibleConflicts[0].fields).toContain('status');
      expect(res.incompatibleConflicts[0].fields).toContain('poleHeightM');
    });
  });

  describe('4. Auditor Pré-Fechamento', () => {
    it('detecta postes sem foto, desconectados, duplicados e pendências do Drive', () => {
      const project = makeBaseProject();
      const points = [
        makePoint({ id: 'p1', code: 'PT-001', sequenceNumber: 1 }),
        makePoint({ id: 'p2', code: 'PT-001', sequenceNumber: 2 }),
        makePoint({ id: 'p3', code: 'PT-003', sequenceNumber: 3 }),
      ];
      const spans = [
        {
          id: 'sp-1',
          projectId: project.id,
          fromPointId: 'p1',
          toPointId: 'p2',
          status: 'EXISTENTE' as const,
          networkType: 'BT' as const,
          cableType: 'BT',
          lengthM: 30,
          createdAt: '2026-12-25T12:00:00.000Z',
        },
      ];
      const photos = [
        {
          id: 'ph-1',
          projectId: project.id,
          pointId: 'p1',
          fileName: 'PT-001.jpg',
          dataUrl: '',
          thumbnailDataUrl: '',
          createdAt: '2026-12-25T12:00:00.000Z',
          watermark: {
            projectName: project.name,
            pointCode: 'PT-001',
            status: 'EXISTENTE' as const,
            easting: 610000,
            northing: 7796000,
            utmZone: 23,
            utmHemisphere: 'S' as const,
            elevation: 850,
            elevationSource: 'GNSS' as const,
            lat: -19.92,
            lng: -43.94,
            accuracyM: 1,
            azimuthDeg: 0,
            capturedAt: '2026-12-25T12:00:00.000Z',
            notes: '',
          },
        },
      ];

      const report = runPreClosureAudit({
        project,
        points,
        spans,
        photos,
        hasRemoteEntry: false,
      });

      expect(report.isClean).toBe(false);
      const ids = report.categories.map((c) => c.id);
      expect(ids).toContain('POLES_WITHOUT_PHOTO');
      expect(ids).toContain('DISCONNECTED_POINTS');
      expect(ids).toContain('DUPLICATE_CODES');
      expect(ids).toContain('SYNC_PENDING');
    });

    it('retorna isClean = true quando não há nenhuma pendência', () => {
      const project = makeBaseProject();
      const points = [
        makePoint({ id: 'p1', code: 'PT-001', sequenceNumber: 1, structureBt: 'SI-1', easting: 610000, northing: 7796000, photos: [{ id: 'f1', fileName: 'PT-001.jpg', relativePath: 'p', timestamp: '', lat: -19.92, lng: -43.94 }] }),
        makePoint({ id: 'p2', code: 'PT-002', sequenceNumber: 2, structureBt: 'SI-1', easting: 610030, northing: 7796000, lng: -43.9397, photos: [{ id: 'f2', fileName: 'PT-002.jpg', relativePath: 'p', timestamp: '', lat: -19.92, lng: -43.9397 }] }),
      ];
      const spans = [
        {
          id: 'sp-1',
          projectId: project.id,
          fromPointId: 'p1',
          toPointId: 'p2',
          status: 'EXISTENTE' as const,
          networkType: 'BT' as const,
          cableType: 'BT',
          lengthM: 30,
          createdAt: '2026-12-25T12:00:00.000Z',
        },
      ];

      const report = runPreClosureAudit({
        project,
        points,
        spans,
        photos: [],
        driveMeta: {
          projectId: project.id,
          baseVersion: 1,
          remoteVersion: 1,
          lastSyncStatus: 'SYNCED',
          localDirty: false,
          cachedLocally: true,
          uploadedMediaNames: ['PT-001.jpg', 'PT-002.jpg'],
          pendingMediaNames: [],
          updatedAt: '2026-12-25T12:00:00.000Z',
        },
        hasRemoteEntry: true,
      });

      expect(report.isClean).toBe(true);
      expect(report.totalIssues).toBe(0);
    });
  });

  describe('5. Pré-download de mapa offline por área da OS', () => {
    it('calcula bounding box cobrindo pontos + buffer e faz fallback para GPS ou centro da tela', () => {
      const fromPoints = computeServiceAreaBounds({
        points: [
          { lat: -19.92, lng: -43.94 },
          { lat: -19.925, lng: -43.935 },
        ],
        bufferMeters: 500,
      });
      expect(fromPoints.source).toBe('POINTS');
      expect(fromPoints.bounds!.north).toBeGreaterThan(-19.92);
      expect(fromPoints.bounds!.south).toBeLessThan(-19.925);

      const fromGps = computeServiceAreaBounds({
        points: [],
        bufferMeters: 300,
        gpsCenter: { lat: -19.92, lng: -43.94 },
        mapCenter: { lat: -20.0, lng: -44.0 },
      });
      expect(fromGps.source).toBe('GPS');
      expect(fromGps.bounds).not.toBeNull();

      const fromCenter = computeServiceAreaBounds({
        points: [],
        bufferMeters: 1000,
        gpsCenter: null,
        mapCenter: { lat: -20.0, lng: -44.0 },
      });
      expect(fromCenter.source).toBe('MAP_CENTER');
      expect(fromCenter.bounds).not.toBeNull();
    });

    it('permite teto de zoom até 19 no provedor Google Satélite e limpa antigos sem erro sem IDB', async () => {
      const plan = computeRegionTilePlan({
        bounds: { north: -19.919, south: -19.921, east: -43.939, west: -43.941 },
        mode: 'sat',
        satelliteProvider: 'GOOGLE_HYBRID',
        mapUrlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        minZoom: 16,
        targetMaxZoom: 19,
      });
      expect(plan.maxZoom).toBe(19);
      expect(plan.totalTiles).toBeGreaterThan(0);

      const cleaned = await clearOldOfflineTiles(7);
      expect(cleaned).toEqual({ deletedTiles: 0, freedBytes: 0 });
    });
  });
});
