import { describe, expect, it } from 'vitest';
import {
  buildClearanceSeedFromVertices,
  formatFixQualityLabel,
  recalculatePointMove,
} from '../manualCapture';
import {
  buildDefaultDimensions,
  computeClearanceFootprintUtm,
  defaultClearanceStamp,
} from '../clearanceTemplates';
import { parseVoiceCroquiCommand } from '../voiceParser';
import type {
  ClearanceRecord,
  NetworkSpan,
  SurveyPoint,
} from '../../types/models';

const PT_1: SurveyPoint = {
  id: 'pt1',
  projectId: 'p1',
  code: 'PT-001',
  sequenceNumber: 1,
  lat: -19.9227,
  lng: -43.9451,
  easting: 610382.12,
  northing: 7796512.44,
  utmZone: 23,
  utmHemisphere: 'S',
  elevation: 870.5,
  elevationSource: 'MDE',
  accuracyM: 0.3,
  fixQuality: 'MANUAL_SATELITE',
  status: 'EXISTENTE',
  poleType: 'CIRCULAR',
  poleHeightM: 11,
  poleLoadDaN: 300,
  notes: '',
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-01T12:00:00Z',
};

const PT_2: SurveyPoint = {
  ...PT_1,
  id: 'pt2',
  code: 'PT-002',
  sequenceNumber: 2,
  lat: -19.9224,
  lng: -43.9448,
  easting: 610413.5,
  northing: 7796545.8,
  fixQuality: 'RTK_FIXED',
};

const PT_3: SurveyPoint = {
  ...PT_1,
  id: 'pt3',
  code: 'PT-003',
  sequenceNumber: 3,
  lat: -19.922,
  lng: -43.9445,
  easting: 610445,
  northing: 7796590,
};

const SPANS: NetworkSpan[] = [
  {
    id: 'sp-connected',
    projectId: 'p1',
    fromPointId: 'pt1',
    toPointId: 'pt2',
    status: 'EXISTENTE',
    networkType: 'MT_BT',
    cableType: 'MT: 3x1/0 AWG CAA | BT: 3x70+54,6 mm² Al Mux',
    lengthM: 45.8,
    createdAt: '2026-12-01T12:00:00Z',
  },
  {
    id: 'sp-unconnected',
    projectId: 'p1',
    fromPointId: 'pt2',
    toPointId: 'pt3',
    status: 'IMPLANTAR',
    networkType: 'BT',
    cableType: '3x35+54,6 mm² Al Mux',
    lengthM: 54.3,
    createdAt: '2026-12-01T12:00:00Z',
  },
];

describe('manualCapture (Mira Manual no Mapa / Satélite)', () => {
  it('formats origin fix quality labels properly', () => {
    expect(formatFixQualityLabel('MANUAL_SATELITE')).toBe('Manual (Satélite)');
    expect(formatFixQualityLabel('RTK_FIXED')).toBe('RTK Fixo');
    expect(formatFixQualityLabel('GNSS')).toBe('GPS / GNSS');
  });

  it('recalculates UTM coordinates, DEM elevation and connected span lengths when dragging a pole', () => {
    const movedLat = -19.9226;
    const movedLng = -43.945;
    const { updatedPoint, updatedSpans } = recalculatePointMove(
      PT_1,
      movedLat,
      movedLng,
      872.45,
      23,
      SPANS,
      [PT_1, PT_2, PT_3],
    );

    expect(updatedPoint.lat).toBe(movedLat);
    expect(updatedPoint.lng).toBe(movedLng);
    expect(updatedPoint.elevation).toBe(872.45);
    expect(updatedPoint.elevationSource).toBe('MDE');
    expect(updatedPoint.easting).not.toBe(PT_1.easting);

    // Only sp-connected is recalculated; sp-unconnected is untouched
    expect(updatedSpans).toHaveLength(1);
    expect(updatedSpans[0].id).toBe('sp-connected');
    expect(updatedSpans[0].lengthM).toBeGreaterThan(0);
    expect(updatedSpans[0].lengthM).not.toBe(45.8);
  });

  it('builds clearance seed from 1, 2, or 4 building vertices', () => {
    expect(buildClearanceSeedFromVertices([])).toBeNull();

    const one = buildClearanceSeedFromVertices([
      { easting: 610400, northing: 7796520, elevation: 871 },
    ]);
    expect(one?.anchorAzimuthDeg).toBe(0);
    expect(one?.customBuildingPolyUtm).toBeUndefined();

    const two = buildClearanceSeedFromVertices([
      { easting: 610400, northing: 7796520, elevation: 871 },
      { easting: 610410, northing: 7796520, elevation: 871 },
    ]);
    expect(two?.facadeLengthM).toBe(10);
    expect(two?.anchorAzimuthDeg).toBe(90);
    expect(two?.anchorEasting).toBe(610405);

    const four = buildClearanceSeedFromVertices([
      { easting: 610400, northing: 7796520, elevation: 871 },
      { easting: 610412, northing: 7796520, elevation: 871 },
      { easting: 610412, northing: 7796528, elevation: 871 },
      { easting: 610400, northing: 7796528, elevation: 871 },
    ]);
    expect(four?.customBuildingPolyUtm).toHaveLength(4);
    expect(four?.facadeLengthM).toBe(12);
    expect(four?.anchorEasting).toBe(610406);
    expect(four?.anchorNorthing).toBe(7796524);
  });

  it('projects custom traced building polygon in computeClearanceFootprintUtm', () => {
    const customPoly = [
      { easting: 610400, northing: 7796520 },
      { easting: 610412, northing: 7796520 },
      { easting: 610412, northing: 7796528 },
      { easting: 610400, northing: 7796528 },
    ];
    const rec: ClearanceRecord = {
      id: 'cl-poly',
      projectId: 'p1',
      code: 'AF-002',
      situationNumber: 2,
      title: 'Edificação traçada no satélite',
      northRotationDeg: 0,
      linkedPoles: {},
      customBuildingPolyUtm: customPoly,
      dimensions: { ...buildDefaultDimensions(2), d_avanco: 1.2 },
      stamp: defaultClearanceStamp('Eng. Teste'),
      photos: [],
      anchorEasting: 610406,
      anchorNorthing: 7796524,
      anchorElevation: 871,
      anchorAzimuthDeg: 90,
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
    };

    const fp = computeClearanceFootprintUtm(rec, [PT_1, PT_2]);
    expect(fp.buildingPoly).toEqual(customPoly);
    expect(fp.avancoPoly).toHaveLength(4);
    expect(fp.labelAnchor.easting).toBe(610406);
    expect(fp.labelAnchor.northing).toBe(7796524);
  });

  it('parses Brazilian Portuguese pole voice command for PointCaptureModal', () => {
    const parsed = parseVoiceCroquiCommand(
      'Poste circular 11-300 existente, estrutura N1',
    );
    expect(parsed.matched).toBe(true);
    expect(parsed.action).toBe('CREATE_OR_UPDATE_POINT');
    expect(parsed.status).toBe('EXISTENTE');
    expect(parsed.poleType).toBe('CIRCULAR');
    expect(parsed.poleHeightM).toBe(11);
    expect(parsed.poleLoadDaN).toBe(300);
    expect(parsed.structureMt).toBe('N1');
  });
});
