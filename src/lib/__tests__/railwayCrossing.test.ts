import { describe, expect, it } from 'vitest';
import {
  buildRailwayProfilePointsFromPrordr,
  computeRailwayProfileMetrics,
  computeRailwayPrordrRow,
  createDefaultRailwayProfilePoints,
  createDefaultRailwayPrordrRows,
  generateRailwayCrossingPdfBlob,
} from '../railwayCrossingProfile';
import type { Project, RailwayCrossingRecord, SurveyPoint } from '../../types/models';

const baseProject: Project = {
  id: 'proj-rw',
  name: 'Teste Ferrovia',
  municipality: 'Divinópolis - MG',
  concessionaire: 'CEMIG',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -20.14,
  centerLng: -44.89,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const basePoints: SurveyPoint[] = [
  {
    id: 'p1',
    projectId: baseProject.id,
    code: 'PT-001',
    sequenceNumber: 1,
    lat: -20.14,
    lng: -44.89,
    easting: 511500,
    northing: 7773000,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 720,
    elevationSource: 'RTK',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 12,
    poleLoadDaN: 600,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'p2',
    projectId: baseProject.id,
    code: 'PT-002',
    sequenceNumber: 2,
    lat: -20.1402,
    lng: -44.89,
    easting: 511524,
    northing: 7773000,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 720.4,
    elevationSource: 'RTK',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 12,
    poleLoadDaN: 600,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('Bloco 4 — Travessia de Ferrovia', () => {
  it('cria seção inicial de 7 pontos (3 trilhos) e suporta exclusão/inclusão livre', () => {
    const defaults = createDefaultRailwayProfilePoints({
      centerLat: baseProject.centerLat,
      centerLng: baseProject.centerLng,
      utmZone: 23,
      baseElevM: 720,
    });
    expect(defaults).toHaveLength(7);
    expect(defaults.filter((p) => p.role === 'TRILHO')).toHaveLength(3);

    const m3 = computeRailwayProfileMetrics(defaults, 0.85, 9.0);
    expect(m3.rails).toHaveLength(3);
    expect(m3.isCompliant).toBe(true);

    // Sem pontos
    const m0 = computeRailwayProfileMetrics([], 0.85, 9.0);
    expect(m0.orderedPoints).toHaveLength(0);
    expect(m0.isCompliant).toBe(false);

    // Sem trilhos (todos excluídos, mantendo postes)
    const noRails = defaults.filter((p) => p.role !== 'TRILHO');
    const mNoRails = computeRailwayProfileMetrics(noRails, 0.85, 9.0);
    expect(mNoRails.rails).toHaveLength(0);
    expect(mNoRails.orderedPoints).toHaveLength(4);

    // 5 trilhos
    const fiveRails = [
      ...defaults,
      { ...defaults[4], id: 'r4', label: 'Trilho 4', distFromStartM: 20.0, order: 8 },
      { ...defaults[4], id: 'r5', label: 'Trilho 5', distFromStartM: 21.6, order: 9 },
    ];
    const m5 = computeRailwayProfileMetrics(fiveRails, 0.85, 9.0);
    expect(m5.rails).toHaveLength(5);
    expect(m5.rails[4].railIndex).toBe(5);
  });

  it('calcula fluxo real Estação Total PRORDR (E0 no poste, Ré na cerca atrás, Vantes nos trilhos)', () => {
    const rows = createDefaultRailwayPrordrRows({
      stationCode: 'E0',
      stationElevationM: 720,
      instrumentHeightM: 1.5,
    });
    expect(rows.length).toBe(7);
    expect(rows[0].sightKind).toBe('RE');
    expect(rows[0].signedDistFromStationM).toBeCloseTo(-3.0, 2);
    expect(rows[1].role).toBe('POSTE_LADO_1');
    expect(rows[1].signedDistFromStationM).toBeCloseTo(0.0, 2);
    expect(rows.filter((r) => r.role === 'TRILHO')).toHaveLength(3);

    const builtPts = buildRailwayProfilePointsFromPrordr({
      rows,
      stationElevationM: 720,
      centerLat: baseProject.centerLat,
      centerLng: baseProject.centerLng,
      utmZone: 23,
    });
    expect(builtPts[0].distFromStartM).toBeCloseTo(-3.0, 2);
    expect(builtPts.every((p) => p.captureSource === 'TOTAL_STATION_PRORDR')).toBe(true);

    const metrics = computeRailwayProfileMetrics(builtPts, 0.85, 9.0);
    expect(metrics.rails).toHaveLength(3);
    expect(metrics.orderedPoints[0].distFromStartM).toBeCloseTo(-3.0, 2);
    expect(metrics.isCompliant).toBe(true);
  });

  it('gera PDF de Ferrovia com múltiplos perfis transversais, PRORDR e perfil vazio', () => {
    const prordrRows = createDefaultRailwayPrordrRows({
      stationCode: 'E0',
      stationElevationM: 720,
      instrumentHeightM: 1.5,
    });
    const prordrPts = buildRailwayProfilePointsFromPrordr({
      rows: prordrRows,
      stationElevationM: 720,
      centerLat: baseProject.centerLat,
      centerLng: baseProject.centerLng,
      utmZone: 23,
    });

    const record: RailwayCrossingRecord = {
      id: 'rwc-1',
      projectId: baseProject.id,
      railwayName: 'EF-354 Linha Centro',
      concessionaire: 'FCA',
      kmLocation: 'km 122+400',
      domainStripWidthM: 30,
      crossingAngleDeg: 85,
      profiles: [
        {
          id: 'p1',
          name: 'Perfil 01 — PRORDR',
          polePointIds: ['p1', 'p2'],
          inputMode: 'TOTAL_STATION_PRORDR',
          stationCode: 'E0',
          stationElevationM: 720,
          stationInstrumentHeightM: 1.5,
          cableSagM: 0.85,
          minRequiredRailClearanceM: 9.0,
          points: prordrPts,
          prordrRows,
        },
        {
          id: 'p2',
          name: 'Perfil 02 — Vazio',
          polePointIds: [],
          inputMode: 'MANUAL',
          cableSagM: 0.85,
          minRequiredRailClearanceM: 9.0,
          points: [],
        },
      ],
      notes: 'Teste multi-perfil',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const blob = generateRailwayCrossingPdfBlob(baseProject, record, basePoints);
    expect(blob.size).toBeGreaterThan(3500);
  });

  it('calcula ΔZ e Cota_Ajustada diretamente por DH, Z, HI e FM a partir de E0 (com fallback legado FS/FI)', () => {
    const baseRow = createDefaultRailwayPrordrRows({
      stationCode: 'E0',
      stationElevationM: 720,
      instrumentHeightM: 1.5,
    })[2];

    const aclive = computeRailwayPrordrRow(
      {
        ...baseRow,
        sightKind: 'VANTE',
        zenithDms: "85°00'",
        horizontalDistM: 20,
        signedDistFromStationM: 20,
        instrumentHeightM: 1.5,
        fmM: 1.5,
        fsM: 1.5,
        fiM: 1.5,
      },
      720,
    );
    expect(aclive.horizontalDistM).toBeCloseTo(20, 2);
    expect(aclive.deltaZM).toBeCloseTo(1.75, 2);
    expect(aclive.elevationM).toBeCloseTo(721.75, 2);

    const declive = computeRailwayPrordrRow(
      {
        ...baseRow,
        sightKind: 'VANTE',
        zenithDms: "95°00'",
        horizontalDistM: 20,
        signedDistFromStationM: 20,
        instrumentHeightM: 1.5,
        fmM: 1.5,
        fsM: 1.5,
        fiM: 1.5,
      },
      720,
    );
    expect(declive.deltaZM).toBeCloseTo(-1.75, 2);
    expect(declive.elevationM).toBeCloseTo(718.25, 2);

    const levelFm = computeRailwayPrordrRow(
      {
        ...baseRow,
        sightKind: 'VANTE',
        zenithDms: "90°00'",
        horizontalDistM: 10,
        signedDistFromStationM: 10,
        instrumentHeightM: 1.5,
        fmM: 1.8,
        fsM: 1.8,
        fiM: 1.8,
      },
      720,
    );
    expect(levelFm.deltaZM).toBeCloseTo(-0.3, 3);
    expect(levelFm.elevationM).toBeCloseTo(719.7, 2);

    // Estação E0 sempre mantém ΔZ = 0,000 m
    const e0Row = computeRailwayPrordrRow(
      {
        ...baseRow,
        id: 'rw-prordr-e0-poste1',
        role: 'POSTE_LADO_1',
        horizontalDistM: 0,
        signedDistFromStationM: 0,
        instrumentHeightM: 1.5,
        fmM: 1.8,
      },
      720,
    );
    expect(e0Row.deltaZM).toBe(0);
    expect(e0Row.elevationM).toBe(720);

    // Fallback retroativo para registros antigos com FS/FI e DH zerado
    const legacy = computeRailwayPrordrRow(
      {
        ...baseRow,
        sightKind: 'VANTE',
        zenithDms: "85°00'",
        horizontalDistM: 0,
        signedDistFromStationM: 0,
        instrumentHeightM: 1.5,
        fmM: 1.5,
        fsM: 1.6,
        fiM: 1.4,
      },
      720,
    );
    expect(legacy.horizontalDistM).toBeGreaterThan(19);
    expect(legacy.deltaZM).toBeGreaterThan(1.5);
  });
});
