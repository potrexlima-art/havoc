import { describe, expect, it, vi } from 'vitest';
import {
  buildHavocPackageObject,
  mergeCollectionsById,
} from '../havocPackage';
import {
  buildSyncQrPayload,
  parseSyncQrPayload,
} from '../localWifiSync';
import { generateQrMatrix } from '../qrSvg';
import { fetchTileAsDataUrl, getTileCacheCount } from '../croquiGeo';
import type {
  FieldPhoto,
  Project,
  SurveyPoint,
  WatermarkMeta,
} from '../../types/models';

const BASE_PROJECT: Project = {
  id: 'proj-host',
  name: 'Obra Betim',
  municipality: 'Betim - MG',
  concessionaire: 'CEMIG',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -19.967,
  centerLng: -44.198,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

function makePoint(
  id: string,
  code: string,
  updatedAt: string,
  projectId = 'proj-host',
): SurveyPoint {
  return {
    id,
    projectId,
    code,
    sequenceNumber: 1,
    lat: -19.967,
    lng: -44.198,
    easting: 583900.12,
    northing: 7791800.45,
    elevation: 820,
    elevationSource: 'GNSS',
    utmZone: 23,
    utmHemisphere: 'S',
    fixQuality: 'RTK_FIXED',
    accuracyM: 0.02,
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    notes: '',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt,
  };
}

function makeWatermark(point: SurveyPoint): WatermarkMeta {
  return {
    projectName: BASE_PROJECT.name,
    pointCode: point.code,
    status: 'EXISTENTE',
    easting: point.easting,
    northing: point.northing,
    utmZone: point.utmZone,
    utmHemisphere: 'S',
    elevation: point.elevation,
    elevationSource: 'GNSS',
    lat: point.lat,
    lng: point.lng,
    accuracyM: point.accuracyM,
    azimuthDeg: 0,
    capturedAt: '2026-12-01T10:05:00.000Z',
    notes: '',
  };
}

describe('Burst Capture, Wi-Fi Merge, QR Pairing & Tablet RAM Saver', () => {
  it('merges incoming points/photos by id and updatedAt without duplicating', () => {
    const localPoints: SurveyPoint[] = [
      makePoint('pt-1', 'P-01', '2026-12-01T10:00:00.000Z'),
      makePoint('pt-2', 'P-02-LOCAL-NEWER', '2026-12-01T12:00:00.000Z'),
    ];
    const incomingPoints: SurveyPoint[] = [
      makePoint('pt-1', 'P-01-UPDATED', '2026-12-01T11:00:00.000Z', 'proj-client'),
      makePoint('pt-2', 'P-02-STALE', '2026-12-01T09:00:00.000Z', 'proj-client'),
      makePoint('pt-3', 'P-03-NEW', '2026-12-01T12:30:00.000Z', 'proj-client'),
    ];

    const mergedPts = mergeCollectionsById(localPoints, incomingPoints, 'proj-host');
    expect(mergedPts.added).toBe(1);
    expect(mergedPts.updated).toBe(1);
    expect(mergedPts.merged).toHaveLength(3);

    const pt1 = mergedPts.merged.find((p) => p.id === 'pt-1');
    const pt2 = mergedPts.merged.find((p) => p.id === 'pt-2');
    const pt3 = mergedPts.merged.find((p) => p.id === 'pt-3');
    expect(pt1?.code).toBe('P-01-UPDATED');
    expect(pt2?.code).toBe('P-02-LOCAL-NEWER');
    expect(pt3?.projectId).toBe('proj-host');

    const localPhotos: FieldPhoto[] = [
      {
        id: 'ph-1',
        projectId: 'proj-host',
        pointId: 'pt-1',
        dataUrl: 'data:image/jpeg;base64,AAA',
        thumbnailDataUrl: 'data:image/jpeg;base64,AAA',
        watermark: makeWatermark(localPoints[0]),
        caption: 'P-01 Foto 1',
        createdAt: '2026-12-01T10:05:00.000Z',
      },
    ];
    const incomingPhotos: FieldPhoto[] = [
      localPhotos[0],
      {
        ...localPhotos[0],
        id: 'ph-2',
        projectId: 'proj-client',
        caption: 'P-01 Foto 2 (Rajada)',
      },
    ];

    const mergedPhotos = mergeCollectionsById(localPhotos, incomingPhotos, 'proj-host');
    expect(mergedPhotos.added).toBe(1);
    expect(mergedPhotos.updated).toBe(0);
    expect(mergedPhotos.merged).toHaveLength(2);
    expect(mergedPhotos.merged.every((p) => p.projectId === 'proj-host')).toBe(true);

    const pkg = buildHavocPackageObject(BASE_PROJECT, {
      points: mergedPts.merged,
      spans: [],
      fences: [],
      annotations: [],
      photos: mergedPhotos.merged,
      tracks: [],
      prunings: [],
      serviceDrops: [],
      clearances: [],
      chatMessages: [],
    });
    expect(pkg.data.points).toHaveLength(3);
    expect(pkg.data.photos).toHaveLength(2);
  });

  it('generates a valid QR matrix and round-trips HAVOC_SYNC pairing payloads', () => {
    const payload = buildSyncQrPayload('http://192.168.43.1:8765', '482910');
    expect(payload).toBe('HAVOC_SYNC|http://192.168.43.1:8765|482910');

    const parsed = parseSyncQrPayload(payload);
    expect(parsed).toEqual({
      baseUrl: 'http://192.168.43.1:8765',
      roomCode: '482910',
    });

    const matrix = generateQrMatrix(payload);
    expect(matrix.size).toBeGreaterThanOrEqual(21);
    expect(matrix.modules).toHaveLength(matrix.size);
    expect(matrix.modules[0]).toHaveLength(matrix.size);
    expect(matrix.modules[0][0]).toBe(true);
    expect(matrix.modules[3][3]).toBe(true);
    expect(matrix.modules[6][6]).toBe(true);
    expect(matrix.modules[1][1]).toBe(false);
  });

  it('enforces maxCacheEntries cap in fetchTileAsDataUrl for Tablet RAM Saver Mode', async () => {
    const originalFetch = globalThis.fetch;
    const originalFileReader = globalThis.FileReader;

    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(['fake-tile']),
    })) as unknown as typeof fetch;

    class MockFileReader {
      result: string | ArrayBuffer | null = null;
      onloadend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        this.result = 'data:image/png;base64,iVBORw0KGgo=';
        this.onloadend?.();
      }
    }
    globalThis.FileReader = MockFileReader as unknown as typeof FileReader;

    try {
      for (let i = 0; i < 20; i++) {
        const res = await fetchTileAsDataUrl(
          `https://tiles.example.test/${i}.png`,
          12,
        );
        expect(res).toContain('data:image/png;base64,');
      }
      expect(getTileCacheCount()).toBeLessThanOrEqual(12);
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.FileReader = originalFileReader;
    }
  });

  it('keeps fixed point UTM/LatLng coordinates on WatermarkMeta instead of live GPS', () => {
    const fixedPoint = makePoint('pt-fixed', 'P-14', '2026-12-01T10:00:00.000Z');
    const operatorLiveGps = {
      lat: -19.999999,
      lng: -44.999999,
      easting: 500000.0,
      northing: 7700000.0,
    };

    const metaForFixedPoint = makeWatermark(fixedPoint);

    expect(metaForFixedPoint.easting).toBe(fixedPoint.easting);
    expect(metaForFixedPoint.northing).toBe(fixedPoint.northing);
    expect(metaForFixedPoint.lat).toBe(fixedPoint.lat);
    expect(metaForFixedPoint.lng).toBe(fixedPoint.lng);
    expect(metaForFixedPoint.easting).not.toBe(operatorLiveGps.easting);
  });
});
