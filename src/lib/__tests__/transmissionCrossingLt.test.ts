import { describe, expect, it } from 'vitest';
import {
  buildLtTrackPointsFromPrordr,
  computeLtPrordrSightRow,
  computeLtThreeTrackMetrics,
  computePoleFreeMountingHeightM,
  createDefaultLtPrordrRows,
  createDefaultLtTrackPoints,
  generateTransmissionCrossingPdfBlob,
  resolveLtLongitudinalPoles,
} from '../engineeringProfiles';
import { generateCrossingDossierPdfBlob } from '../exporters/crossingDossierPdfExporter';
import type { Project, SurveyPoint, TransmissionCrossingRecord } from '../../types/models';

const baseProject: Project = {
  id: 'proj-lt-test',
  name: 'Teste Travessia LT',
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
    id: 'pt-1',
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
    id: 'pt-2',
    projectId: baseProject.id,
    code: 'PT-002',
    sequenceNumber: 2,
    lat: -19.9203,
    lng: -43.94,
    easting: 610900,
    northing: 7797067,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 851,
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
    id: 'pt-lt-15',
    projectId: baseProject.id,
    code: 'PT-015',
    sequenceNumber: 3,
    lat: -19.92015,
    lng: -43.9401,
    easting: 610890,
    northing: 7797083,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850.5,
    elevationSource: 'RTK',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 0,
    poleLoadDaN: 0,
    notes: 'Cabo LT',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'pt-lt-16',
    projectId: baseProject.id,
    code: 'PT-016',
    sequenceNumber: 4,
    lat: -19.92015,
    lng: -43.9399,
    easting: 610910,
    northing: 7797083,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850.4,
    elevationSource: 'RTK',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 0,
    poleLoadDaN: 0,
    notes: 'Cabo LT',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('Bloco 2 — Travessia LT', () => {
  it('suporta 0, 1, 2 e 5 faixas/cabos após exclusão ou inclusão livre', () => {
    const emptyMetrics = computeLtThreeTrackMetrics([], 138, 'MT_13_8');
    expect(emptyMetrics.orderedTracks).toHaveLength(0);
    expect(emptyMetrics.isCompliant).toBe(false);

    const defaults = createDefaultLtTrackPoints({
      ltLowerCableHeightM: 14.5,
      distCableHeightM: 9.8,
      ltStripWidthM: 20,
      centerLat: baseProject.centerLat,
      centerLng: baseProject.centerLng,
      utmZone: 23,
    });
    expect(defaults[0].id).toBeTruthy();

    const oneTrack = computeLtThreeTrackMetrics([defaults[1]], 138, 'MT_13_8');
    expect(oneTrack.orderedTracks).toHaveLength(1);
    expect(oneTrack.minActualClearanceM).toBeCloseTo(4.7, 2);

    const twoTracks = computeLtThreeTrackMetrics(
      [defaults[0], defaults[2]],
      138,
      'MT_13_8',
    );
    expect(twoTracks.orderedTracks).toHaveLength(2);

    const fiveTracks = computeLtThreeTrackMetrics(
      [
        ...defaults,
        { ...defaults[2], id: 'c4', role: 'CUSTOM', order: 4, label: 'Cabo Extra 4', distFromTrack1M: 18 },
        { ...defaults[2], id: 'c5', role: 'CUSTOM', order: 5, label: 'Cabo Extra 5', distFromTrack1M: 24, ltCableHeightM: 12.0 },
      ],
      138,
      'MT_13_8',
    );
    expect(fiveTracks.orderedTracks).toHaveLength(5);
    expect(fiveTracks.minActualClearanceM).toBeCloseTo(2.2, 2);
  });

  it('calcula Estação Total PRORDR com Ré negativa, Vante positiva e sincroniza faixas', () => {
    const rows = createDefaultLtPrordrRows({
      stationCode: 'E0',
      stationElevationM: 850,
      instrumentHeightM: 1.5,
      ltLowerCableHeightM: 14.5,
      distCableHeightM: 9.8,
    });
    expect(rows).toHaveLength(4);
    expect(rows[0].sightKind).toBe('RE');
    expect(rows[0].description).toBe('Ré no poste anterior');
    expect(rows[0].signedDistFromStationM).toBeCloseTo(-8.0, 2);
    expect(rows[1].sightKind).toBe('VANTE');
    expect(rows[1].signedDistFromStationM).toBeCloseTo(7.0, 2);
    expect(rows[2].sightKind).toBe('VANTE');
    expect(rows[2].signedDistFromStationM).toBeCloseTo(8.0, 2);
    expect(rows[3].sightKind).toBe('VANTE');
    expect(rows[3].signedDistFromStationM).toBeCloseTo(9.0, 2);

    // Cálculo direto por DH, Z, HI e FM (sem depender de FS/FI)
    const acliveSight = computeLtPrordrSightRow(
      {
        ...rows[2],
        id: 'sight-aclive',
        zenithDms: "85°00'",
        horizontalDistM: 20,
        signedDistFromStationM: 20,
        instrumentHeightM: 1.5,
        fmM: 1.5,
        fsM: 1.5,
        fiM: 1.5,
      },
      850,
    );
    expect(acliveSight.horizontalDistM).toBeCloseTo(20, 2);
    expect(acliveSight.deltaZM).toBeCloseTo(1.75, 2);
    expect(acliveSight.elevationM).toBeCloseTo(851.75, 2);

    const decliveSight = computeLtPrordrSightRow(
      {
        ...rows[2],
        id: 'sight-declive',
        zenithDms: "95°00'",
        horizontalDistM: 20,
        signedDistFromStationM: 20,
        instrumentHeightM: 1.5,
        fmM: 1.5,
        fsM: 1.5,
        fiM: 1.5,
      },
      850,
    );
    expect(decliveSight.deltaZM).toBeCloseTo(-1.75, 2);
    expect(decliveSight.elevationM).toBeCloseTo(848.25, 2);

    const levelFmSight = computeLtPrordrSightRow(
      {
        ...rows[2],
        id: 'sight-fm',
        zenithDms: "90°00'",
        horizontalDistM: 10,
        signedDistFromStationM: 10,
        instrumentHeightM: 1.5,
        fmM: 1.8,
        fsM: 1.8,
        fiM: 1.8,
      },
      850,
    );
    expect(levelFmSight.deltaZM).toBeCloseTo(-0.3, 3);

    // Fallback retroativo para projetos antigos salvos com FS/FI e DH zerado
    const legacySight = computeLtPrordrSightRow(
      {
        ...rows[2],
        id: 'sight-legacy',
        zenithDms: "85°00'",
        horizontalDistM: 0,
        signedDistFromStationM: 0,
        fsM: 1.6,
        fmM: 1.5,
        fiM: 1.4,
      },
      850,
    );
    expect(legacySight.horizontalDistM).toBeGreaterThan(19);
    expect(legacySight.deltaZM).toBeGreaterThan(1.5);
    expect(legacySight.elevationM).toBeGreaterThan(851.5);

    const builtTracks = buildLtTrackPointsFromPrordr({
      rows,
      stationElevationM: 850,
      centerLat: baseProject.centerLat,
      centerLng: baseProject.centerLng,
      utmZone: 23,
    });
    expect(builtTracks).toHaveLength(3);
    expect(builtTracks[0].captureSource).toBe('TOTAL_STATION_PRORDR');
    expect(builtTracks[0].distFromTrack1M).toBeCloseTo(7.0, 2);
    expect(builtTracks[1].distFromTrack1M).toBeCloseTo(8.0, 2);
    expect(builtTracks[2].distFromTrack1M).toBeCloseTo(9.0, 2);

    const metrics = computeLtThreeTrackMetrics(builtTracks, 138, 'MT_13_8');
    expect(metrics.orderedTracks[0].distFromTrack1M).toBeCloseTo(7.0, 2);
    expect(metrics.orderedTracks[1].distFromTrack1M).toBeCloseTo(8.0, 2);
    expect(metrics.orderedTracks[2].distFromTrack1M).toBeCloseTo(9.0, 2);
  });

  it('gera PDF individual e Dossiê Unificado com múltiplas travessias, vínculo Rede × LT e 0/PRORDR faixas', () => {
    const prordrRows = createDefaultLtPrordrRows({
      stationCode: 'E0',
      stationElevationM: 850,
      instrumentHeightM: 1.5,
      ltLowerCableHeightM: 14.5,
      distCableHeightM: 9.8,
    });
    const prordrTracks = buildLtTrackPointsFromPrordr({
      rows: prordrRows,
      stationElevationM: 850,
      centerLat: baseProject.centerLat,
      centerLng: baseProject.centerLng,
      utmZone: 23,
    });

    const recPrordr: TransmissionCrossingRecord = {
      id: 'lt-1',
      projectId: baseProject.id,
      ltName: 'LT 138 kV Travessia 1',
      ltVoltageKv: 138,
      distNetworkType: 'MT_13_8',
      distOriginPointId: 'pt-1',
      distDestinationPointId: 'pt-2',
      ltPointIds: ['pt-lt-15', 'pt-lt-16'],
      trackInputMode: 'TOTAL_STATION_PRORDR',
      stationCode: 'E0',
      stationElevationM: 850,
      stationInstrumentHeightM: 1.5,
      prordrRows,
      ltTrackPoints: prordrTracks,
      ltLowerCableHeightM: 14.5,
      distCableHeightM: 9.8,
      crossingAngleDeg: 80,
      towerDistLeftM: 90,
      towerDistRightM: 110,
      hasGrounding: true,
      hasGuyWire: true,
      minRequiredClearanceM: 2.2,
      actualClearanceM: 4.7,
      isCompliant: true,
      linkedPointIds: ['pt-1', 'pt-2', 'pt-lt-15', 'pt-lt-16'],
      notes: 'Teste PRORDR',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const recEmpty: TransmissionCrossingRecord = {
      ...recPrordr,
      id: 'lt-2',
      ltName: 'LT 230 kV Travessia 2 (Sem Faixas)',
      ltVoltageKv: 230,
      trackInputMode: 'MANUAL',
      prordrRows: [],
      ltTrackPoints: [],
      isCompliant: false,
    };

    const pdf1 = generateTransmissionCrossingPdfBlob(baseProject, recPrordr, basePoints);
    expect(pdf1.size).toBeGreaterThan(2000);

    const pdf2 = generateTransmissionCrossingPdfBlob(baseProject, recEmpty, basePoints);
    expect(pdf2.size).toBeGreaterThan(2000);

    const dossier = generateCrossingDossierPdfBlob({
      project: baseProject,
      points: basePoints,
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
      transmissionCrossings: [recPrordr, recEmpty],
    });
    expect(dossier.size).toBeGreaterThan(4000);
  });

  it('calcula altura livre da rede pelo poste (L - (L/10 + 0,60)) e resolve sequência de 4 postes', () => {
    expect(computePoleFreeMountingHeightM(11)).toBeCloseTo(9.3, 2);
    expect(computePoleFreeMountingHeightM(12)).toBeCloseTo(10.2, 2);
    expect(computePoleFreeMountingHeightM(10)).toBeCloseTo(8.4, 2);
    expect(computePoleFreeMountingHeightM(0)).toBe(0);

    const fourPoles: SurveyPoint[] = [
      { ...basePoints[0], id: 'p-1', code: 'PT-001', sequenceNumber: 1, poleHeightM: 11, northing: 7797108 },
      { ...basePoints[0], id: 'p-2', code: 'PT-002', sequenceNumber: 2, poleHeightM: 11, northing: 7797100 },
      { ...basePoints[1], id: 'p-3', code: 'PT-003', sequenceNumber: 3, poleHeightM: 11, northing: 7797067, status: 'EXISTENTE' },
      { ...basePoints[1], id: 'p-4', code: 'PT-004', sequenceNumber: 4, poleHeightM: 12, northing: 7797040 },
    ];

    const resolved = resolveLtLongitudinalPoles(
      {
        distOriginPointId: 'p-2',
        distDestinationPointId: 'p-3',
        ltPointIds: ['pt-lt-15', 'pt-lt-16'],
        distCableHeightM: computePoleFreeMountingHeightM(11),
        distHeightCalculatedFromPole: true,
        ltTrackPoints: [],
      },
      [...fourPoles, basePoints[2], basePoints[3]],
    );

    expect(resolved.prev.code).toBe('PT-001');
    expect(resolved.prev.signedDistM).toBeCloseTo(-8.0, 1);
    expect(resolved.origin.code).toBe('PT-002');
    expect(resolved.origin.signedDistM).toBe(0);
    expect(resolved.dest.code).toBe('PT-003');
    expect(resolved.dest.signedDistM).toBeCloseTo(33.0, 1);
    expect(resolved.next.code).toBe('PT-004');
    expect(resolved.next.nominalHeightM).toBe(12);
    expect(resolved.distFreeHeightM).toBeCloseTo(9.3, 2);
    expect(resolved.isPoleCalculated).toBe(true);

    // Fallback limpo quando só existem 2 pontos
    const fallback = resolveLtLongitudinalPoles(
      {
        distOriginPointId: 'pt-1',
        distDestinationPointId: 'pt-2',
        ltPointIds: [],
        distCableHeightM: 0,
        ltTrackPoints: [],
      },
      [basePoints[0], basePoints[1]],
    );
    expect(fallback.prev.code).toBe('PT-001');
    expect(fallback.prev.signedDistM).toBeCloseTo(-8.0, 1);
    expect(fallback.origin.code).toBe('PT-001');
    expect(fallback.dest.code).toBe('PT-002');
    expect(fallback.next.code).toBe('PT-004');
    expect(fallback.distFreeHeightM).toBeCloseTo(9.3, 2);
  });
});
