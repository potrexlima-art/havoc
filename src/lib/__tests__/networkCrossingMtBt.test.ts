import { describe, expect, it } from 'vitest';
import {
  buildNetworkCrossingPhasesFromPrordr,
  computeMinNetworkCrossingClearanceM,
  computeNetworkCrossingMetrics,
  computeNetworkCrossingPrordrRow,
  createDefaultNetworkCrossingPhases,
  createDefaultNetworkCrossingPrordrRows,
  formatNetworkCrossingStatusLabel,
  generateNetworkCrossingPdfBlob,
  resolveNormalizedCrossingTitle,
} from '../networkCrossingProfile';
import { derivePrordrStadiaPatchFromDist } from '../engineeringProfiles';
import type { NetworkCrossingRecord, Project, SurveyPoint } from '../../types/models';

const baseProject: Project = {
  id: 'proj-nxc',
  name: 'Teste Travessia MT/BT',
  municipality: 'Contagem - MG',
  concessionaire: 'CEMIG',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -19.93,
  centerLng: -44.05,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const basePoints: SurveyPoint[] = [
  {
    id: 'p1',
    projectId: baseProject.id,
    code: 'PT-001',
    sequenceNumber: 1,
    lat: -19.93,
    lng: -44.05,
    easting: 599000,
    northing: 7796000,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850,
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
  {
    id: 'p2',
    projectId: baseProject.id,
    code: 'PT-002',
    sequenceNumber: 2,
    lat: -19.9303,
    lng: -44.05,
    easting: 599030,
    northing: 7796000,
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
  {
    id: 'p3',
    projectId: baseProject.id,
    code: 'PT-010',
    sequenceNumber: 3,
    lat: -19.93015,
    lng: -44.0502,
    easting: 599015,
    northing: 7795985,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850.2,
    elevationSource: 'RTK',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 10.5,
    poleLoadDaN: 200,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'p4',
    projectId: baseProject.id,
    code: 'PT-011',
    sequenceNumber: 4,
    lat: -19.93015,
    lng: -44.0498,
    easting: 599015,
    northing: 7796015,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850.1,
    elevationSource: 'RTK',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 10.5,
    poleLoadDaN: 200,
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('Bloco 3 — Travessia MT × MT / BT', () => {
  it('aplica mínimos normativos corretos para MT×MT, MT×BT e BT×BT', () => {
    expect(computeMinNetworkCrossingClearanceM('MT', 'MT')).toBe(0.8);
    expect(computeMinNetworkCrossingClearanceM('MT', 'BT')).toBe(0.6);
    expect(computeMinNetworkCrossingClearanceM('BT', 'MT')).toBe(0.6);
    expect(computeMinNetworkCrossingClearanceM('BT', 'BT')).toBe(0.4);
  });

  it('suporta 0, 1, 2 e 5 fases com cálculo automático de ΔV', () => {
    const empty = computeNetworkCrossingMetrics([], 'MT', 'MT');
    expect(empty.orderedPhases).toHaveLength(0);
    expect(empty.isCompliant).toBe(false);

    const defaults = createDefaultNetworkCrossingPhases({
      upperLevel: 'MT',
      lowerLevel: 'BT',
      centerLat: baseProject.centerLat,
      centerLng: baseProject.centerLng,
      utmZone: 23,
    });
    expect(defaults).toHaveLength(3);

    const one = computeNetworkCrossingMetrics([defaults[1]], 'MT', 'BT');
    expect(one.minActualClearanceM).toBeCloseTo(4.3, 2);
    expect(one.isCompliant).toBe(true);

    const two = computeNetworkCrossingMetrics([defaults[0], defaults[2]], 'MT', 'BT');
    expect(two.orderedPhases).toHaveLength(2);

    const five = computeNetworkCrossingMetrics(
      [
        ...defaults,
        { ...defaults[2], id: 'f4', order: 4, label: 'Fase Extra 4', distFromStartM: 3.6, upperCableHeightM: 6.7, lowerCableHeightM: 6.2 },
        { ...defaults[2], id: 'f5', order: 5, label: 'Fase Extra 5', distFromStartM: 4.8 },
      ],
      'MT',
      'BT',
    );
    expect(five.orderedPhases).toHaveLength(5);
    expect(five.minActualClearanceM).toBeCloseTo(0.5, 2);
    expect(five.isCompliant).toBe(false);
  });

  it('calcula PRORDR completo com Ré negativa, Vante positiva e gera fases sincronizadas', () => {
    const rows = createDefaultNetworkCrossingPrordrRows({
      stationCode: 'E0',
      stationElevationM: 850,
      instrumentHeightM: 1.5,
      upperLevel: 'MT',
      lowerLevel: 'MT',
    });
    expect(rows).toHaveLength(3);
    expect(rows[0].sightKind).toBe('RE');
    expect(rows[0].signedDistFromStationM).toBeCloseTo(-4.0, 2);
    expect(rows[1].signedDistFromStationM).toBeCloseTo(0.0, 2);
    expect(rows[2].sightKind).toBe('VANTE');
    expect(rows[2].signedDistFromStationM).toBeCloseTo(4.0, 2);

    const inclined = computeNetworkCrossingPrordrRow(
      {
        ...rows[2],
        id: 'inc',
        zenithDms: '86°00\'',
        fsM: 1.58,
        fmM: 1.5,
        fiM: 1.42,
      },
      850,
    );
    expect(inclined.horizontalDistM).toBeGreaterThan(15);
    expect(inclined.deltaZM).toBeGreaterThan(1.0);

    const built = buildNetworkCrossingPhasesFromPrordr({
      rows,
      stationElevationM: 850,
      centerLat: baseProject.centerLat,
      centerLng: baseProject.centerLng,
      utmZone: 23,
    });
    expect(built).toHaveLength(3);
    expect(built[0].distFromStartM).toBeCloseTo(-4.0, 2);
    expect(built[0].captureSource).toBe('TOTAL_STATION_PRORDR');
  });

  it('gera PDFs completos Com Fly-Tap, Sem Fly-Tap, PRORDR e 0 fases', () => {
    const prordrRows = createDefaultNetworkCrossingPrordrRows({
      stationCode: 'E0',
      stationElevationM: 850,
      instrumentHeightM: 1.5,
      upperLevel: 'MT',
      lowerLevel: 'MT',
    });
    const phases = buildNetworkCrossingPhasesFromPrordr({
      rows: prordrRows,
      stationElevationM: 850,
      centerLat: baseProject.centerLat,
      centerLng: baseProject.centerLng,
      utmZone: 23,
    });

    const recFlyTap: NetworkCrossingRecord = {
      id: 'nxc-1',
      projectId: baseProject.id,
      title: 'Cruzamento Alimentador × Derivação',
      upperNetworkLevel: 'MT',
      upperNetworkStatus: 'IMPLANTAR',
      upperOriginPointId: 'p1',
      upperDestinationPointId: 'p2',
      lowerNetworkLevel: 'MT',
      lowerNetworkStatus: 'EXISTENTE',
      lowerOriginPointId: 'p3',
      lowerDestinationPointId: 'p4',
      hasFlyTap: true,
      crossingAngleDeg: 88,
      inputMode: 'TOTAL_STATION_PRORDR',
      stationCode: 'E0',
      stationElevationM: 850,
      stationInstrumentHeightM: 1.5,
      prordrRows,
      phases,
      minRequiredClearanceM: 0.8,
      actualClearanceM: 1.6,
      isCompliant: true,
      notes: 'Derivação com Fly-Tap aprovada',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const recNoFlyTapEmpty: NetworkCrossingRecord = {
      ...recFlyTap,
      id: 'nxc-2',
      lowerNetworkLevel: 'BT',
      lowerNetworkStatus: 'RETIRAR',
      hasFlyTap: false,
      inputMode: 'MANUAL',
      prordrRows: [],
      phases: [],
      isCompliant: false,
    };

    const pdf1 = generateNetworkCrossingPdfBlob(baseProject, recFlyTap, basePoints);
    expect(pdf1.size).toBeGreaterThan(2500);

    const pdf2 = generateNetworkCrossingPdfBlob(baseProject, recNoFlyTapEmpty, basePoints);
    expect(pdf2.size).toBeGreaterThan(2000);

    // Título dinâmico reflete nível real (BT × BT em vez de fixar MT × MT)
    expect(
      resolveNormalizedCrossingTitle({
        title: 'Travessia MT × MT 01',
        upperNetworkLevel: 'BT',
        lowerNetworkLevel: 'BT',
      }),
    ).toBe('Travessia BT × BT 01');
    expect(formatNetworkCrossingStatusLabel('IMPLANTAR')).toBe('Nova / Proposta');

    // derivePrordrStadiaPatchFromDist suporta Ré negativa e Vante positiva
    const rePatch = derivePrordrStadiaPatchFromDist(
      { sightKind: 'VANTE', zenithDms: "90°00'", fmM: 1.5, hzDms: "180°00'" },
      -6.5,
    );
    expect(rePatch.sightKind).toBe('RE');
    expect(rePatch.signedDistFromStationM).toBeCloseTo(-6.5, 2);
    expect(rePatch.hzDms).toBe("00°00'");
    expect((rePatch.fsM - rePatch.fiM) * 100).toBeCloseTo(6.5, 1);
  });
});
