import { describe, expect, it } from 'vitest';
import {
  ALL_CEMIG_CAD_BLOCKS,
  findCemigBlockDefinition,
  formatDefaultFlyTapLabel,
  isFlyTapBlockKind,
  resolveFlyTapStatusColor,
  resolveFlyTapStatusRgb,
} from '../cemigBlocksCatalog';
import { generateCroquiMultipagePdfSync } from '../exporters/croquiPdfGenerator';
import { resolveNetworkCrossingFlyTapMarker } from '../networkCrossingProfile';
import type { PlacedCemigBlock, Project, SurveyPoint } from '../../types/models';

const baseProject: Project = {
  id: 'proj-ft',
  name: 'Teste Fly-Tap Croqui',
  municipality: 'Belo Horizonte - MG',
  concessionaire: 'CEMIG',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -19.92,
  centerLng: -43.94,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const basePoints: SurveyPoint[] = [
  {
    id: 'p1',
    projectId: baseProject.id,
    code: 'PT-001',
    sequenceNumber: 1,
    lat: -19.92,
    lng: -43.94,
    easting: 610900,
    northing: 7797100,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850,
    elevationSource: 'RTK',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'p2',
    projectId: baseProject.id,
    code: 'PT-002',
    sequenceNumber: 2,
    lat: -19.9203,
    lng: -43.94,
    easting: 610935,
    northing: 7797100,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850.5,
    elevationSource: 'RTK',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'IMPLANTAR',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const flyTapBlocks: PlacedCemigBlock[] = [
  {
    id: 'ft-1',
    projectId: baseProject.id,
    kind: 'FLY_TAP_MT',
    status: 'EXISTENTE',
    label: 'FT MT Exist.',
    labelOffsetX: 3.5,
    labelOffsetY: 2.5,
    easting: 610912,
    northing: 7797100,
    lat: -19.92,
    lng: -43.9399,
    rotationDeg: 0,
    scale: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ft-2',
    projectId: baseProject.id,
    kind: 'FLY_TAP_MT',
    status: 'IMPLANTAR',
    label: 'FT',
    labelOffsetX: -2.0,
    labelOffsetY: 3.0,
    easting: 610920,
    northing: 7797100,
    lat: -19.92,
    lng: -43.9398,
    rotationDeg: 0,
    scale: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'ft-3',
    projectId: baseProject.id,
    kind: 'FLY_TAP_BT',
    status: 'RETIRAR',
    label: 'FT BT Ret.',
    easting: 610928,
    northing: 7797100,
    lat: -19.92,
    lng: -43.9397,
    rotationDeg: 0,
    scale: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('Bloco 5 — Simbologia Fly-Tap no Croqui', () => {
  it('expõe FLY_TAP_MT e FLY_TAP_BT no catálogo com cores e rótulos padrão corretos', () => {
    expect(ALL_CEMIG_CAD_BLOCKS.some((b) => b.kind === 'FLY_TAP_MT')).toBe(true);
    expect(ALL_CEMIG_CAD_BLOCKS.some((b) => b.kind === 'FLY_TAP_BT')).toBe(true);
    expect(findCemigBlockDefinition('FLY_TAP_MT').shortLabel).toBe('Fly-Tap MT');
    expect(findCemigBlockDefinition('FLY_TAP_BT').shortLabel).toBe('Fly-Tap BT');

    expect(isFlyTapBlockKind('FLY_TAP_MT')).toBe(true);
    expect(isFlyTapBlockKind('FLY_TAP_BT')).toBe(true);
    expect(isFlyTapBlockKind('SECCIONADOR')).toBe(false);

    expect(resolveFlyTapStatusColor('EXISTENTE')).toBe('#0F172A');
    expect(resolveFlyTapStatusColor('IMPLANTAR')).toBe('#EF4444');
    expect(resolveFlyTapStatusColor('RETIRAR')).toBe('#16A34A');
    expect(resolveFlyTapStatusRgb('EXISTENTE')).toEqual([15, 23, 42]);
    expect(resolveFlyTapStatusRgb('IMPLANTAR')).toEqual([239, 68, 68]);
    expect(resolveFlyTapStatusRgb('RETIRAR')).toEqual([22, 163, 74]);

    expect(formatDefaultFlyTapLabel('FLY_TAP_MT', 'EXISTENTE')).toBe('FT MT Exist.');
    expect(formatDefaultFlyTapLabel('FLY_TAP_MT', 'IMPLANTAR')).toBe('FT MT Nova');
    expect(formatDefaultFlyTapLabel('FLY_TAP_BT', 'EXISTENTE')).toBe('FT BT Exist.');
    expect(formatDefaultFlyTapLabel('FLY_TAP_BT', 'IMPLANTAR')).toBe('FT BT Nova');
    expect(isFlyTapBlockKind('FLY_TAP_MT_BT')).toBe(true);
    expect(formatDefaultFlyTapLabel('FLY_TAP_MT_BT', 'EXISTENTE')).toBe('FT MT×BT Exist.');
    expect(formatDefaultFlyTapLabel('FLY_TAP_MT_BT', 'IMPLANTAR')).toBe('FT MT×BT Nova');
  });

  it('resolve interseção geométrica do Fly-Tap vindo de Travessia MT × BT', () => {
    const pts: SurveyPoint[] = [
      ...basePoints,
      { ...basePoints[0], id: 'p3', code: 'PT-003', easting: 610917.5, northing: 7797080 },
      { ...basePoints[0], id: 'p4', code: 'PT-004', easting: 610917.5, northing: 7797120 },
    ];
    const marker = resolveNetworkCrossingFlyTapMarker(
      {
        id: 'nc-1',
        projectId: baseProject.id,
        title: 'Travessia MT × BT',
        upperNetworkLevel: 'MT',
        upperNetworkStatus: 'IMPLANTAR',
        upperOriginPointId: 'p1',
        upperDestinationPointId: 'p2',
        lowerNetworkLevel: 'BT',
        lowerNetworkStatus: 'EXISTENTE',
        lowerOriginPointId: 'p3',
        lowerDestinationPointId: 'p4',
        hasFlyTap: true,
        crossingAngleDeg: 90,
        inputMode: 'MANUAL',
        phases: [],
        minRequiredClearanceM: 0.6,
        actualClearanceM: 1.6,
        isCompliant: true,
        notes: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      pts,
    );
    expect(marker).not.toBeNull();
    expect(marker!.easting).toBeCloseTo(610917.5, 1);
    expect(marker!.northing).toBeCloseTo(7797100, 1);
    expect(marker!.levelLabel).toBe('MT × BT');
    expect(marker!.status).toBe('IMPLANTAR');
    expect(marker!.defaultLabel).toBe('FT MT × BT Nova');
  });

  it('exporta PDF do Croqui em CAD_CLEAN e SATELLITE contendo Fly-Taps e rótulos móveis', () => {
    const projectWithOffset: Project = {
      ...baseProject,
      croquiSettings: {
        basemapMode: 'CAD_CLEAN',
        satOpacity: 0.7,
        showGrid: false,
        showPrunings: true,
        showClearances: true,
        labelOffsets: {
          'flytap:ft-1': {
            manualOffsetUtmX: 4.2,
            manualOffsetUtmY: 3.1,
            isManuallyPositioned: true,
          },
        },
      },
    };

    const cadPdf = generateCroquiMultipagePdfSync(
      {
        project: projectWithOffset,
        points: basePoints,
        spans: [],
        annotations: [],
        photos: [],
        prunings: [],
        serviceDrops: [],
        cemigBlocks: flyTapBlocks,
      },
      {
        mode: 'WHITE_CAD',
        sheetFormat: 'A4',
        orientation: 'LANDSCAPE',
        marginMm: 10,
        includeCemigStamp: true,
      },
    );
    expect(cadPdf.blob.size).toBeGreaterThan(2000);

    const satPdf = generateCroquiMultipagePdfSync(
      {
        project: projectWithOffset,
        points: basePoints,
        spans: [],
        annotations: [],
        photos: [],
        prunings: [],
        serviceDrops: [],
        cemigBlocks: flyTapBlocks,
      },
      {
        mode: 'SATELLITE',
        sheetFormat: 'A4',
        orientation: 'LANDSCAPE',
        marginMm: 10,
        includeCemigStamp: true,
      },
    );
    expect(satPdf.blob.size).toBeGreaterThan(2000);
  });
});
