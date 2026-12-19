import { describe, expect, it } from 'vitest';
import {
  buildHighwayProfilePointsFromPrordr,
  computeHighwayCrossingMetrics,
  computeHighwayPrordrSightRow,
  createDefaultHighwayProfilePoints,
  createDefaultHighwayPrordrRows,
  generateHighwayOccupationPdfBlob,
  resolveRecordTransversalProfiles,
} from '../engineeringProfiles';
import { generateCrossingDossierPdfBlob } from '../exporters/crossingDossierPdfExporter';
import type { ExportBundle } from '../exporters/types';
import type { HighwayOccupationRecord, Project, SurveyPoint } from '../../types/models';

const PROJECT: Project = {
  id: 'p-der',
  name: 'Teste Faixa DER/DNIT',
  municipality: 'Betim - MG',
  concessionaire: 'CEMIG',
  centerLat: -19.96,
  centerLng: -44.19,
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  createdAt: '2026-12-19T10:00:00Z',
  updatedAt: '2026-12-19T10:00:00Z',
};

const POINTS: SurveyPoint[] = [
  {
    id: 'pt-1',
    projectId: PROJECT.id,
    code: 'PT-001',
    sequenceNumber: 1,
    lat: -19.96,
    lng: -44.19,
    easting: 584000,
    northing: 7792000,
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
    createdAt: '2026-12-19T10:00:00Z',
    updatedAt: '2026-12-19T10:00:00Z',
  },
  {
    id: 'pt-2',
    projectId: PROJECT.id,
    code: 'PT-002',
    sequenceNumber: 2,
    lat: -19.9603,
    lng: -44.19,
    easting: 584035,
    northing: 7792000,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 851,
    elevationSource: 'RTK',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'IMPLANTAR',
    poleType: 'DUPLO_T',
    poleHeightM: 12,
    poleLoadDaN: 600,
    notes: '',
    createdAt: '2026-12-19T10:00:00Z',
    updatedAt: '2026-12-19T10:00:00Z',
  },
];

describe('Bloco 1 — Faixa DER/DNIT (Múltiplos Perfis, Exclusão Livre e Estação Total PRORDR)', () => {
  it('gera fluxo real PRORDR com Estação E0 em 0m, Ré com distância negativa e Vantes positivas', () => {
    const rows = createDefaultHighwayPrordrRows({
      stationCode: 'E0 (PT-001)',
      instrumentHeightM: 1.5,
      stationElevationM: 850,
      roadWidthM: 7.2,
      shoulderWidthM: 2.0,
      domainStripWidthM: 40,
    });
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows[0].sightKind).toBe('RE');
    expect(rows[0].hzDms).toBe("00°00'");
    expect(rows[0].signedDistFromStationM).toBeLessThan(0);

    const vantes = rows.filter((r) => r.sightKind === 'VANTE');
    expect(vantes.length).toBeGreaterThanOrEqual(3);
    for (const v of vantes) {
      expect(v.signedDistFromStationM).toBeGreaterThan(0);
    }

    const profilePts = buildHighwayProfilePointsFromPrordr(rows, {
      stationCode: 'E0 (PT-001)',
      stationElevationM: 850,
      stationCableHeightM: 9.5,
      centerLat: PROJECT.centerLat,
      centerLng: PROJECT.centerLng,
      utmZone: 23,
      utmHemisphere: 'S',
    });
    const stationPt = profilePts.find((p) => p.distFromStartM === 0);
    expect(stationPt).toBeDefined();
    expect(profilePts[0].distFromStartM).toBeLessThan(0);
    expect(profilePts[profilePts.length - 1].distFromStartM).toBeGreaterThan(0);

    const metrics = computeHighwayCrossingMetrics(profilePts, 0.85, 7.0);
    expect(metrics.orderedPoints[0].distFromStartM).toBeLessThan(0);
    expect(metrics.isCompliant).toBe(true);
    expect(Number.isFinite(metrics.axisClearanceM)).toBe(true);
  });

  it('funciona sem erros ao excluir pontos padrão ou manter apenas 2 pontos customizados', () => {
    const customOnly = [
      {
        id: 'c1',
        role: 'CUSTOM' as const,
        order: 1,
        label: 'Apoio Esquerdo Editado',
        lat: -19.96,
        lng: -44.19,
        easting: 584000,
        northing: 7792000,
        elevationM: 850,
        distFromStartM: 0,
        lowestCableHeightM: 9.2,
        captureSource: 'MANUAL' as const,
      },
      {
        id: 'c2',
        role: 'CUSTOM' as const,
        order: 2,
        label: 'Apoio Direito Editado',
        lat: -19.96,
        lng: -44.19,
        easting: 584000,
        northing: 7792000,
        elevationM: 850.5,
        distFromStartM: 28,
        lowestCableHeightM: 9.6,
        captureSource: 'MANUAL' as const,
      },
    ];
    const metrics = computeHighwayCrossingMetrics(customOnly, 0.7, 7.0);
    expect(metrics.orderedPoints).toHaveLength(2);
    expect(metrics.totalSpanWidthM).toBe(28);
    expect(metrics.axisClearanceM).toBeGreaterThan(7.0);
    expect(metrics.isCompliant).toBe(true);

    // 1 ponto apenas não gera NaN
    const single = computeHighwayCrossingMetrics([customOnly[0]], 0.7, 7.0);
    expect(Number.isFinite(single.axisClearanceM)).toBe(true);
    expect(single.orderedPoints).toHaveLength(1);
  });

  it('suporta múltiplos perfis transversais nos PDFs sem quebrar registros legados', () => {
    const defaultPts = createDefaultHighwayProfilePoints({
      roadWidthM: 7.2,
      shoulderWidthM: 2.0,
      domainStripWidthM: 40,
      centerLat: PROJECT.centerLat,
      centerLng: PROJECT.centerLng,
      utmZone: 23,
      utmHemisphere: 'S',
    });
    const prordrRows = createDefaultHighwayPrordrRows({
      stationCode: 'E0',
      instrumentHeightM: 1.5,
      stationElevationM: 850,
      roadWidthM: 7.2,
      shoulderWidthM: 2.0,
      domainStripWidthM: 40,
    });
    const prordrPts = buildHighwayProfilePointsFromPrordr(prordrRows, {
      stationCode: 'E0',
      stationElevationM: 850,
      stationCableHeightM: 9.5,
      centerLat: PROJECT.centerLat,
      centerLng: PROJECT.centerLng,
      utmZone: 23,
      utmHemisphere: 'S',
    });

    const rec: HighwayOccupationRecord = {
      id: 'hwy-multi',
      projectId: PROJECT.id,
      highwayName: 'MG-050',
      authority: 'DER-MG',
      kmStart: '12+400',
      kmEnd: '12+850',
      roadWidthM: 7.2,
      shoulderWidthM: 2.0,
      domainStripWidthM: 40,
      occupationLengthM: 150,
      side: 'AMBOS',
      axisOffsetM: 0,
      linkedPointIds: ['pt-1', 'pt-2'],
      crossingProfilePoints: defaultPts.slice(0, 4), // simulando pontos excluídos
      transversalProfiles: [
        {
          id: 'prof-1',
          name: 'Travessia km 12+450',
          linkedPointIds: ['pt-1'],
          inputMode: 'MANUAL',
          cableSagM: 0.85,
          minRequiredRoadClearanceM: 7.0,
          points: defaultPts.slice(1, 5), // sem cerca 1 nem cerca 2
        },
        {
          id: 'prof-2',
          name: 'Travessia km 12+700 (Estação Total)',
          linkedPointIds: ['pt-2'],
          inputMode: 'TOTAL_STATION_PRORDR',
          cableSagM: 0.85,
          minRequiredRoadClearanceM: 7.0,
          stationCode: 'E0',
          stationElevationM: 850,
          stationInstrumentHeightM: 1.5,
          stationCableHeightM: 9.5,
          points: prordrPts,
          prordrRows,
        },
      ],
      notes: 'Teste múltiplos perfis',
      createdAt: '2026-12-19T10:00:00Z',
      updatedAt: '2026-12-19T10:00:00Z',
    };

    expect(resolveRecordTransversalProfiles(rec)).toHaveLength(2);

    const pdfSingle = generateHighwayOccupationPdfBlob(PROJECT, rec, POINTS);
    expect(pdfSingle.size).toBeGreaterThan(2000);

    const bundle: ExportBundle = {
      project: PROJECT,
      points: POINTS,
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
      highwayOccupations: [rec],
    };
    const dossier = generateCrossingDossierPdfBlob(bundle);
    expect(dossier.size).toBeGreaterThan(3000);
  });

  it('calcula ΔZ e Cota_Ajustada diretamente por DH, Z, HI e FM a partir de E0 (com fallback legado FS/FI)', () => {
    const baseRow = createDefaultHighwayPrordrRows({
      stationCode: 'E0 (PT-001)',
      instrumentHeightM: 1.5,
      stationElevationM: 850,
      roadWidthM: 7.2,
      shoulderWidthM: 2.0,
      domainStripWidthM: 40,
    })[1];

    const aclive = computeHighwayPrordrSightRow(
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
      850,
    );
    expect(aclive.horizontalDistM).toBeCloseTo(20, 2);
    expect(aclive.deltaZM).toBeCloseTo(1.75, 2);
    expect(aclive.elevationM).toBeCloseTo(851.75, 2);

    const declive = computeHighwayPrordrSightRow(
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
      850,
    );
    expect(declive.deltaZM).toBeCloseTo(-1.75, 2);
    expect(declive.elevationM).toBeCloseTo(848.25, 2);

    const levelFm = computeHighwayPrordrSightRow(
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
      850,
    );
    expect(levelFm.deltaZM).toBeCloseTo(-0.3, 3);
    expect(levelFm.elevationM).toBeCloseTo(849.7, 2);

    // Fallback retroativo para registros antigos com FS/FI e DH zerado
    const legacy = computeHighwayPrordrSightRow(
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
      850,
    );
    expect(legacy.horizontalDistM).toBeGreaterThan(19);
    expect(legacy.deltaZM).toBeGreaterThan(1.5);
  });
});
