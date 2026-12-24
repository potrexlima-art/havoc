import { describe, expect, it } from 'vitest';
import {
  computeAutoOrganizedLabelOffsets,
  computeCrosshairRulerTelemetry,
  computeNearestStreetAngleDeg,
  computeParallelPolylineUtm,
  computePoleStreetSnapOffsetM,
  computeSnapPolesToStreetUpdates,
  CroquiHistoryManager,
  findMagneticSnapUtm,
  MAX_CROQUI_HISTORY,
  POLE_STREET_SNAP_EXTRA_CLEARANCE_PX,
  POLE_STREET_SNAP_MIN_OFFSET_M,
  projectPointToNearestStreetUtm,
} from '../croquiCadTools';
import {
  computePoleSymbolLayerOffsets,
  resolveTransformerVisualMode,
} from '../cemigCadGeometry';
import {
  computeDeduplicatedSpanLabelModes,
  formatSpanCroquiLabel,
} from '../spanCables';
import { generateDxfString } from '../exporters/dxfExporter';
import type { ExportBundle } from '../exporters/types';
import type {
  NetworkSpan,
  Project,
  SurveyPoint,
  VectorDrawingStroke,
} from '../../types/models';

const TEST_PROJECT: Project = {
  id: 'proj-cad',
  name: 'Projeto Croqui CAD',
  municipality: 'Belo Horizonte',
  concessionaire: 'CEMIG-D',
  datum: 'SIRGAS 2000',
  utmZone: 23,
  utmHemisphere: 'S',
  centerLat: -19.9191,
  centerLng: -43.9386,
  createdAt: '2026-12-03T10:00:00Z',
  updatedAt: '2026-12-03T10:00:00Z',
};

function makePole(id: string, code: string, e: number, n: number): SurveyPoint {
  return {
    id,
    projectId: TEST_PROJECT.id,
    code,
    sequenceNumber: Number(code.replace(/\D/g, '')) || 1,
    status: 'IMPLANTAR',
    poleType: 'CIRCULAR',
    lat: -19.919,
    lng: -43.938,
    easting: e,
    northing: n,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850,
    elevationSource: 'GNSS',
    accuracyM: 1.5,
    fixQuality: 'GNSS',
    poleHeightM: 11,
    poleLoadDaN: 300,
    structureMt: 'N1',
    structureBt: 'SI',
    notes: '',
    createdAt: '2026-12-03T10:00:00Z',
    updatedAt: '2026-12-03T10:00:00Z',
  };
}

describe('croquiCadTools: Parallel Curb, Snap, Street Alignment, Auto-Labels & History', () => {
  it('computes exact parallel curb polyline in UTM SIRGAS 2000 and road width chord', () => {
    const src = [
      { easting: 600000, northing: 7790000, lat: -19.98, lng: -44.04 },
      { easting: 600050, northing: 7790000, lat: -19.98, lng: -44.04 },
      { easting: 600050, northing: 7790040, lat: -19.98, lng: -44.04 },
    ];
    const left9m = computeParallelPolylineUtm(src, 9.0, 'LEFT', 23, 'S');
    expect(left9m).not.toBeNull();
    expect(left9m!.points).toHaveLength(3);
    // Eastward segment left normal is +N (+9m); northward segment left normal is -E (-9m)
    expect(left9m!.points[0].easting).toBeCloseTo(600000, 2);
    expect(left9m!.points[0].northing).toBeCloseTo(7790009, 2);
    expect(left9m!.points[1].easting).toBeCloseTo(600041, 2);
    expect(left9m!.points[1].northing).toBeCloseTo(7790009, 2);
    expect(left9m!.points[2].easting).toBeCloseTo(600041, 2);
    expect(left9m!.points[2].northing).toBeCloseTo(7790040, 2);

    const chordLen = Math.hypot(
      left9m!.dimensionEnd.easting - left9m!.dimensionStart.easting,
      left9m!.dimensionEnd.northing - left9m!.dimensionStart.northing,
    );
    expect(chordLen).toBeCloseTo(9.0, 2);
  });

  it('snaps magnetically to pole centers, endpoints, and curb intersections', () => {
    const poles = [makePole('p1', 'PT-01', 600010, 7790010)];
    const vectors: VectorDrawingStroke[] = [
      {
        id: 'v1',
        projectId: TEST_PROJECT.id,
        tool: 'LINE',
        layer: 'MEIO_FIO_RUA',
        colorHex: '#FFFFFF',
        strokeWidth: 2,
        points: [
          { easting: 600000, northing: 7790000, lat: -19.98, lng: -44.04 },
          { easting: 600020, northing: 7790000, lat: -19.98, lng: -44.04 },
        ],
        createdAt: '2026-12-03T10:00:00Z',
      },
      {
        id: 'v2',
        projectId: TEST_PROJECT.id,
        tool: 'LINE',
        layer: 'MEIO_FIO_RUA',
        colorHex: '#FFFFFF',
        strokeWidth: 2,
        points: [
          { easting: 600010, northing: 7789990, lat: -19.98, lng: -44.04 },
          { easting: 600010, northing: 7790005, lat: -19.98, lng: -44.04 },
        ],
        createdAt: '2026-12-03T10:00:00Z',
      },
    ];

    const poleSnap = findMagneticSnapUtm(600011.2, 7790010.5, 3, poles, vectors);
    expect(poleSnap?.kind).toBe('POLE');
    expect(poleSnap?.easting).toBe(600010);

    const endSnap = findMagneticSnapUtm(600001, 7790000.4, 2, poles, vectors);
    expect(endSnap?.kind).toBe('ENDPOINT');
    expect(endSnap?.easting).toBe(600000);

    const intSnap = findMagneticSnapUtm(600010.3, 7789999.8, 2, poles, vectors);
    expect(intSnap?.kind).toBe('INTERSECTION');
    expect(intSnap?.easting).toBeCloseTo(600010, 2);
    expect(intSnap?.northing).toBeCloseTo(7790000, 2);
  });

  it('aligns block rotation parallel to nearest MEIO_FIO_RUA segment', () => {
    const vectors: VectorDrawingStroke[] = [
      {
        id: 'curb-1',
        projectId: TEST_PROJECT.id,
        tool: 'POLYLINE',
        layer: 'MEIO_FIO_RUA',
        colorHex: '#FFFFFF',
        strokeWidth: 2,
        points: [
          { easting: 600000, northing: 7790000, lat: -19.98, lng: -44.04 },
          { easting: 600000, northing: 7790050, lat: -19.98, lng: -44.04 },
        ],
        createdAt: '2026-12-03T10:00:00Z',
      },
    ];
    // Northward street (dx=0, dy=+50 -> SVG dy=-50 -> atan2(-50, 0) = -90 deg => 270 deg)
    const angle = computeNearestStreetAngleDeg(600005, 7790025, vectors);
    expect(angle).toBe(270);
  });

  it('auto-organizes pole labels radially without stacking on top of each other', () => {
    const p1 = makePole('p1', 'PT-01', 600000, 7790000);
    const p2 = makePole('p2', 'PT-02', 600004, 7790000);
    const spans: NetworkSpan[] = [
      {
        id: 'sp-1',
        projectId: TEST_PROJECT.id,
        fromPointId: p1.id,
        toPointId: p2.id,
        status: 'IMPLANTAR',
        networkType: 'MT',
        spanStyle: 'MT_PROJ',
        cableType: 'MT: 3x1/0 AWG CAA',
        lengthM: 4,
        createdAt: '2026-12-03T10:00:00Z',
      },
    ];
    const offsets = computeAutoOrganizedLabelOffsets([p1, p2], spans, []);
    const l1 = offsets['pole:p1'];
    const l2 = offsets['pole:p2'];
    expect(l1).toBeDefined();
    expect(l2).toBeDefined();
    const labelCenterDist = Math.hypot(
      p1.easting + (l1.worldOffsetX ?? 0) - (p2.easting + (l2.worldOffsetX ?? 0)),
      p1.northing + (l1.worldOffsetY ?? 0) - (p2.northing + (l2.worldOffsetY ?? 0)),
    );
    expect(labelCenterDist).toBeGreaterThan(4);
  });

  it('manages Undo/Redo history capped at 30 actions', () => {
    const mgr = new CroquiHistoryManager();
    for (let i = 0; i < 35; i++) {
      mgr.push({
        type: 'ADD_ANNOTATION',
        annotation: {
          id: `ann-${i}`,
          projectId: TEST_PROJECT.id,
          type: 'TEXT',
          lat: 600000 + i,
          lng: 7790000,
          text: `Nota ${i}`,
          colorHex: '#FFF',
          createdAt: '2026-12-03T10:00:00Z',
        },
      });
    }
    expect(mgr.undoCount).toBe(MAX_CROQUI_HISTORY);
    const undone = mgr.popUndo();
    expect(undone?.type).toBe('ADD_ANNOTATION');
    expect(mgr.canRedo).toBe(true);
    const redone = mgr.popRedo();
    expect(redone?.type).toBe('ADD_ANNOTATION');
  });

  it('exports DXF with DIVISAS_LOTES, EDIFICACOES hatch, TEXTOS_NOTAS, REDE_MT_PROJ, and CEMIG_COTAS', () => {
    const p1 = makePole('p1', 'PT-01', 600000, 7790000);
    const p2 = makePole('p2', 'PT-02', 600040, 7790000);
    const bundle: ExportBundle = {
      project: TEST_PROJECT,
      points: [p1, p2],
      spans: [
        {
          id: 'sp-1',
          projectId: TEST_PROJECT.id,
          fromPointId: p1.id,
          toPointId: p2.id,
          status: 'IMPLANTAR',
          networkType: 'MT',
          spanStyle: 'MT_PROJ',
          cableType: 'MT: 3x1/0 AWG CAA',
          lengthM: 40,
          createdAt: '2026-12-03T10:00:00Z',
        },
      ],
      fences: [],
      annotations: [
        {
          id: 'ann-t1',
          projectId: TEST_PROJECT.id,
          type: 'TEXT',
          lat: 600020,
          lng: 7790015,
          text: 'RUA ASFALTADA',
          colorHex: '#0F172A',
          fontSize: 14,
          createdAt: '2026-12-03T10:00:00Z',
        },
        {
          id: 'ann-d1',
          projectId: TEST_PROJECT.id,
          type: 'DIMENSION',
          lat: 600000,
          lng: 7790000,
          lat2: 600000,
          lng2: 7790009,
          text: 'L=9.0m',
          colorHex: '#38BDF8',
          createdAt: '2026-12-03T10:00:00Z',
        },
      ],
      photos: [],
      prunings: [],
      serviceDrops: [],
      vectorDrawings: [
        {
          id: 'bld-1',
          projectId: TEST_PROJECT.id,
          tool: 'POLYGON',
          layer: 'EDIFICACAO_LOTE',
          colorHex: '#FACC15',
          strokeWidth: 2,
          closed: true,
          points: [
            { easting: 600010, northing: 7790010, lat: -19.98, lng: -44.04 },
            { easting: 600020, northing: 7790010, lat: -19.98, lng: -44.04 },
            { easting: 600020, northing: 7790020, lat: -19.98, lng: -44.04 },
            { easting: 600010, northing: 7790020, lat: -19.98, lng: -44.04 },
          ],
          createdAt: '2026-12-03T10:00:00Z',
        },
        {
          id: 'div-1',
          projectId: TEST_PROJECT.id,
          tool: 'POLYLINE',
          layer: 'CERCA_DIVISA',
          colorHex: '#38BDF8',
          strokeWidth: 2,
          dashStyle: 'DASHED',
          points: [
            { easting: 600000, northing: 7790025, lat: -19.98, lng: -44.04 },
            { easting: 600030, northing: 7790025, lat: -19.98, lng: -44.04 },
          ],
          createdAt: '2026-12-03T10:00:00Z',
        },
      ],
    };

    const dxf = generateDxfString(bundle);
    expect(dxf).toContain('REDE_MT_PROJ');
    expect(dxf).toContain('EDIFICACOES');
    expect(dxf).toContain('DIVISAS_LOTES');
    expect(dxf).toContain('TEXTOS_NOTAS');
    expect(dxf).toContain('RUA ASFALTADA');
    expect(dxf).toContain('CEMIG_COTAS');
    expect(dxf).toContain('L=9.0m');
  });

  it('formats span labels in FULL, LENGTH_ONLY (30m) and VR (VR = 25m) modes and deduplicates consecutive equal spans', () => {
    const p1 = makePole('p1', 'PT-01', 600000, 7790000);
    const p2 = makePole('p2', 'PT-02', 600030, 7790000);
    const p3 = makePole('p3', 'PT-03', 600055, 7790000);
    const p4 = makePole('p4', 'PT-04', 600075, 7790000);

    const sp1: NetworkSpan = {
      id: 'sp-1',
      projectId: TEST_PROJECT.id,
      fromPointId: p1.id,
      toPointId: p2.id,
      status: 'IMPLANTAR',
      networkType: 'BT',
      cableBt: '3x70+54,6 mm² Al Mux',
      cableType: 'BT: 3x70+54,6 mm² Al Mux',
      lengthM: 30,
      createdAt: '2026-12-03T10:00:00Z',
    };
    const sp2: NetworkSpan = { ...sp1, id: 'sp-2', fromPointId: p2.id, toPointId: p3.id, lengthM: 25 };
    const sp3: NetworkSpan = {
      ...sp1,
      id: 'sp-3',
      fromPointId: p3.id,
      toPointId: p4.id,
      cableBt: '3x120+70 mm² Al Mux',
      cableType: 'BT: 3x120+70 mm² Al Mux',
      lengthM: 20,
    };

    expect(formatSpanCroquiLabel({ ...sp1, labelMode: 'LENGTH_ONLY' })).toBe('30m');
    expect(formatSpanCroquiLabel({ ...sp2, labelMode: 'VR' })).toBe('VR = 25m');
    expect(formatSpanCroquiLabel({ ...sp1, labelMode: 'FULL' })).toContain('30.0m | BT:');

    const updates = computeDeduplicatedSpanLabelModes([sp1, sp2, sp3], [p1, p2, p3, p4]);
    expect(updates).toEqual([{ spanId: 'sp-2', labelMode: 'LENGTH_ONLY' }]);
  });

  it('computes OruxMaps crosshair ruler distance and topographic azimuth in UTM SIRGAS 2000', () => {
    const north = computeCrosshairRulerTelemetry(
      { easting: 526400, northing: 7741300 },
      { easting: 526400, northing: 7741330 },
    );
    expect(north).toEqual({ distanceM: 30, azimuthDeg: 0 });

    const east = computeCrosshairRulerTelemetry(
      { easting: 526400, northing: 7741300 },
      { easting: 526440, northing: 7741300 },
    );
    expect(east).toEqual({ distanceM: 40, azimuthDeg: 90 });

    const south = computeCrosshairRulerTelemetry(
      { easting: 526400, northing: 7741300 },
      { easting: 526400, northing: 7741275 },
    );
    expect(south).toEqual({ distanceM: 25, azimuthDeg: 180 });
  });

  it('exports grouped Remo trafo assembly on EQUIPAMENTOS_TRAFO, DETALHE_1_200, and LENGTH_ONLY span text', () => {
    const p1: SurveyPoint = {
      ...makePole('p1', 'PT-01', 600000, 7790000),
      transformerKva: 45,
      transformerPhase: 'TRIFASICO',
      switchType: 'CHAVE_FUSIVEL',
      hasSurgeArrester: true,
      grounding: true,
      blockRotationDeg: 90,
    };
    const p2 = makePole('p2', 'PT-02', 600030, 7790000);
    const dxf = generateDxfString({
      project: {
        ...TEST_PROJECT,
        croquiSettings: {
          basemapMode: 'CAD_CLEAN',
          satOpacity: 0.8,
          showGrid: true,
          showPrunings: true,
          showClearances: true,
          showDetail1200: true,
        },
      },
      points: [p1, p2],
      spans: [
        {
          id: 'sp-1',
          projectId: TEST_PROJECT.id,
          fromPointId: p1.id,
          toPointId: p2.id,
          status: 'IMPLANTAR',
          networkType: 'BT',
          labelMode: 'LENGTH_ONLY',
          cableType: 'BT: 3x70+54,6 mm² Al Mux',
          lengthM: 30,
          createdAt: '2026-12-03T10:00:00Z',
        },
      ],
      fences: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
    });

    expect(dxf).toContain('EQUIPAMENTOS_TRAFO');
    expect(dxf).toContain('DETALHE_1_200');
    expect(dxf).toContain('DETALHE AFASTAMENTO - ESC. 1/200');
    expect(dxf).toContain('\n30m\n');
  });

  it('differentiates Normal vs Exclusivo/Particular vs Chave Deslocada transformer visuals and keeps PR-MT/AT manual', () => {
    expect(resolveTransformerVisualMode({ transformerCategory: 'NORMAL', transformerOwnership: 'CEMIG' })).toEqual({
      isExclusive: false,
      isChaveDeslocada: false,
      isNormal: true,
      isParticular: false,
    });
    expect(resolveTransformerVisualMode({ transformerCategory: 'EXCLUSIVO', transformerOwnership: 'CEMIG' })).toEqual({
      isExclusive: true,
      isChaveDeslocada: false,
      isNormal: false,
      isParticular: false,
    });
    expect(resolveTransformerVisualMode({ transformerCategory: 'NORMAL', transformerOwnership: 'PARTICULAR' })).toEqual({
      isExclusive: true,
      isChaveDeslocada: false,
      isNormal: false,
      isParticular: true,
    });
    expect(resolveTransformerVisualMode({ transformerCategory: 'CHAVE_DESLOCADA', transformerOwnership: 'CEMIG' })).toEqual({
      isExclusive: false,
      isChaveDeslocada: true,
      isNormal: false,
      isParticular: false,
    });

    const baseBundle = (pt: SurveyPoint): ExportBundle => ({
      project: TEST_PROJECT,
      points: [pt],
      spans: [],
      fences: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
    });

    const normalDxf = generateDxfString(
      baseBundle({
        ...makePole('p-n', 'PT-01', 600000, 7790000),
        transformerKva: 75,
        transformerCategory: 'NORMAL',
        transformerOwnership: 'CEMIG',
      }),
    );
    expect(normalDxf).not.toContain('PR-MT');
    expect(normalDxf).not.toContain('AT-MT');
    expect(normalDxf).not.toContain('AT-BT');
    expect(normalDxf).not.toContain('\nSOLID\n8\nEQUIPAMENTOS_TRAFO\n');

    const exclDxf = generateDxfString(
      baseBundle({
        ...makePole('p-e', 'PT-02', 600000, 7790000),
        transformerKva: 75,
        transformerCategory: 'EXCLUSIVO',
        transformerOwnership: 'CEMIG',
        groundingMt: true,
        grounding: true,
        groundingLayout: 'LADO_A_LADO',
      }),
    );
    expect(exclDxf).toContain('\nSOLID\n8\nEQUIPAMENTOS_TRAFO\n');
    expect(exclDxf).toContain('AT-MT');
    expect(exclDxf).toContain('AT-BT');
    expect(exclDxf).not.toContain('PR-MT');

    const cdDxf = generateDxfString(
      baseBundle({
        ...makePole('p-cd', 'PT-03', 600000, 7790000),
        transformerKva: 75,
        transformerCategory: 'CHAVE_DESLOCADA',
        transformerOwnership: 'CEMIG',
      }),
    );
    const cdLineCount = cdDxf.split('\nLINE\n8\nEQUIPAMENTOS_TRAFO\n').length - 1;
    const normalLineCount = normalDxf.split('\nLINE\n8\nEQUIPAMENTOS_TRAFO\n').length - 1;
    expect(cdLineCount).toBeGreaterThan(normalLineCount);
  });

  it('computes automatic radial offsets for multiple simultaneous symbols on the same pole', () => {
    const offsets = computePoleSymbolLayerOffsets({
      deadEndAnglesDeg: [0, 180],
      hasBtSectioning: true,
      btSectionAngleDeg: 0,
      hasFuseSwitch: true,
      fuseAngleDeg: 0,
      hasKnifeSwitch: false,
      hasRecloser: true,
      recloserAngleDeg: 0,
      hasTrafoOrAxial: true,
      trafoAxisDeg: -90,
      stepDeadEnd: 11,
      stepSectioning: 11,
      stepSwitch: 13,
      stepRecloser: 11,
    });
    expect(offsets.btSectionOffset).toBe(11);
    expect(offsets.fuseSwitchOffset).toBe(22);
    expect(offsets.recloserOffset).toBe(35);
    expect(offsets.recloserOffset).toBeGreaterThan(offsets.btSectionOffset);
    expect(offsets.trafoStemExtraOffset).toBe(0);
  });

  it('snaps selected or all poles perpendicularly onto the nearest drawn street line', () => {
    const p1 = makePole('p1', 'PT-01', 600010, 7790004.5);
    const p2 = makePole('p2', 'PT-02', 600030, 7790007.2);
    const street: VectorDrawingStroke[] = [
      {
        id: 'st-1',
        projectId: TEST_PROJECT.id,
        tool: 'LINE',
        layer: 'MEIO_FIO_RUA',
        colorHex: '#FFFFFF',
        strokeWidth: 2,
        points: [
          { easting: 600000, northing: 7790000, lat: -19.98, lng: -44.04 },
          { easting: 600050, northing: 7790000, lat: -19.98, lng: -44.04 },
        ],
        createdAt: '2026-12-03T10:00:00Z',
      },
    ];

    const single = projectPointToNearestStreetUtm(p1.easting, p1.northing, street);
    expect(single).not.toBeNull();
    expect(single!.easting).toBeCloseTo(600010, 2);
    expect(single!.northing).toBeCloseTo(7790000, 2);
    expect(single!.distanceM).toBeCloseTo(4.5, 2);

    const onlyOne = computeSnapPolesToStreetUpdates(
      [p1, p2],
      street,
      [],
      23,
      'S',
      { onlyPointIds: ['p1'] },
    );
    expect(onlyOne).toHaveLength(1);
    expect(onlyOne[0].pointId).toBe('p1');
    expect(onlyOne[0].northing).toBeCloseTo(7790000, 2);

    const singleEdgeNorth = projectPointToNearestStreetUtm(
      p1.easting,
      p1.northing,
      street,
      [],
      { poleRadiusM: 1.5 },
    );
    expect(singleEdgeNorth).not.toBeNull();
    expect(singleEdgeNorth!.easting).toBeCloseTo(600010, 2);
    expect(singleEdgeNorth!.northing).toBeCloseTo(7790001.5, 2);

    const pSouth = makePole('p-s', 'PT-S', 600010, 7789995.5);
    const singleEdgeSouth = projectPointToNearestStreetUtm(
      pSouth.easting,
      pSouth.northing,
      street,
      [],
      { poleRadiusM: 1.5 },
    );
    expect(singleEdgeSouth!.northing).toBeCloseTo(7789998.5, 2);

    // Distance ~ 0: uses consistent default side (+1) without NaN / division by zero
    const onLine = projectPointToNearestStreetUtm(600015, 7790000, street, [], {
      poleRadiusM: 1.5,
    });
    expect(Number.isFinite(onLine!.easting)).toBe(true);
    expect(Number.isFinite(onLine!.northing)).toBe(true);
    expect(onLine!.northing).toBeCloseTo(7790001.5, 2);

    // Idempotent second snap on an already tangent pole
    const resnap = projectPointToNearestStreetUtm(
      singleEdgeNorth!.easting,
      singleEdgeNorth!.northing,
      street,
      [],
      { poleRadiusM: 1.5 },
    );
    expect(resnap!.northing).toBeCloseTo(singleEdgeNorth!.northing, 2);

    const byResolver = computeSnapPolesToStreetUpdates(
      [p1, pSouth],
      street,
      [],
      23,
      'S',
      { resolvePoleRadiusM: (pt) => (pt.id === 'p1' ? 2.0 : 1.0) },
    );
    expect(byResolver).toHaveLength(2);
    expect(byResolver[0].northing).toBeCloseTo(7790002.0, 2);
    expect(byResolver[1].northing).toBeCloseTo(7789999.0, 2);

    const all = computeSnapPolesToStreetUpdates([p1, p2], street, [], 23, 'S');
    expect(all).toHaveLength(2);
    expect(all[1].easting).toBeCloseTo(600030, 2);
    expect(all[1].northing).toBeCloseTo(7790000, 2);

    // Offset visual extra (+6 px) e mínimo em metros (2.0 m) para "Encostar na Rua"
    expect(POLE_STREET_SNAP_EXTRA_CLEARANCE_PX).toBe(6);
    expect(POLE_STREET_SNAP_MIN_OFFSET_M).toBe(2.0);
    expect(computePoleStreetSnapOffsetM(9, 1, 20)).toBe(2.0);
    expect(computePoleStreetSnapOffsetM(9, 1, 5)).toBeCloseTo(3.0, 3);
  });
});
