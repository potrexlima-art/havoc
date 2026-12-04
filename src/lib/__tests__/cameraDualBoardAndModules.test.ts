import { describe, expect, it } from 'vitest';
import {
  computeSheetCanvasDimensions,
  generateCroquiA4PdfBlob,
} from '../exporters/croquiA4Exporter';
import { generateDxfString } from '../exporters/dxfExporter';
import {
  buildLongitudinalProfileFromPoints,
  computeMinLtClearanceM,
  generateHighwayOccupationPdfBlob,
  generateTechnicalSectionPdfBlob,
  generateTransmissionCrossingPdfBlob,
} from '../engineeringProfiles';
import type { ExportBundle } from '../exporters/types';
import type {
  HighwayOccupationRecord,
  Project,
  SurveyPoint,
  TechnicalSectionRecord,
  TransmissionCrossingRecord,
} from '../../types/models';

const TEST_PROJECT: Project = {
  id: 'proj-test-1',
  name: 'OS 9012 — Extensão Rede & Travessia LT',
  municipality: 'Divinópolis - MG',
  concessionaire: 'CEMIG-D',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -20.1445,
  centerLng: -44.8912,
  createdAt: '2026-12-02T10:00:00Z',
  updatedAt: '2026-12-02T10:00:00Z',
};

const TEST_POINTS: SurveyPoint[] = [
  {
    id: 'pt-1',
    projectId: TEST_PROJECT.id,
    code: 'PT-001',
    sequenceNumber: 1,
    lat: -20.1445,
    lng: -44.8912,
    easting: 511378.4,
    northing: 7772340.2,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 712.4,
    elevationSource: 'MDE',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'IMPLANTAR',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    structureMt: 'N1',
    structureBt: 'SI-1',
    luminaireType: 'LED 150W',
    luminairePowerW: 150,
    luminaireStatus: 'IMPLANTAR',
    notes: 'Com luminária LED 150W',
    createdAt: '2026-12-02T10:01:00Z',
    updatedAt: '2026-12-02T10:01:00Z',
  },
  {
    id: 'pt-2',
    projectId: TEST_PROJECT.id,
    code: 'PT-002',
    sequenceNumber: 2,
    lat: -20.1445,
    lng: -44.8908,
    easting: 511420.2,
    northing: 7772340.2,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 716.8,
    elevationSource: 'MDE',
    accuracyM: 0.03,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'DUPLO_T',
    poleHeightM: 12,
    poleLoadDaN: 600,
    notes: 'Poste DT existente',
    createdAt: '2026-12-02T10:02:00Z',
    updatedAt: '2026-12-02T10:02:00Z',
  },
];

describe('Multi-Format A1-A4 Croqui Exporter & Vector CAD', () => {
  it('computes 300 DPI nominal pixel dimensions for A1, A2, A3 and A4', () => {
    const a4 = computeSheetCanvasDimensions('A4', 'LANDSCAPE', 300);
    expect(a4.widthMm).toBe(297);
    expect(a4.heightMm).toBe(210);
    expect(a4.widthPx).toBe(3508);
    expect(a4.heightPx).toBe(2480);

    const a3 = computeSheetCanvasDimensions('A3', 'LANDSCAPE', 300);
    expect(a3.widthMm).toBe(420);
    expect(a3.heightMm).toBe(297);
    expect(a3.widthPx).toBe(4961);

    const a2 = computeSheetCanvasDimensions('A2', 'PORTRAIT', 300);
    expect(a2.widthMm).toBe(420);
    expect(a2.heightMm).toBe(594);

    const a1 = computeSheetCanvasDimensions('A1', 'LANDSCAPE', 300);
    expect(a1.widthMm).toBe(841);
    expect(a1.heightMm).toBe(594);
    expect(a1.widthPx).toBe(9933);
    expect(a1.renderWidthPx).toBeLessThanOrEqual(7600);
  });

  it('generates multi-format Croqui PDF blobs for A1 and A3', () => {
    const dummyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const pdfA3 = generateCroquiA4PdfBlob(dummyPng, {
      project: TEST_PROJECT,
      sheetFormat: 'A3',
      drawingScalePct: 120,
      orientation: 'LANDSCAPE',
      marginMm: 10,
      includeCemigStamp: true,
      pointsCount: 2,
      spansCount: 1,
      totalSpanM: 41.8,
    });
    expect(pdfA3).toBeInstanceOf(Blob);
    expect(pdfA3.size).toBeGreaterThan(1500);

    const pdfA1 = generateCroquiA4PdfBlob(dummyPng, {
      project: TEST_PROJECT,
      sheetFormat: 'A1',
      drawingScalePct: 90,
      orientation: 'LANDSCAPE',
      marginMm: 12,
      includeCemigStamp: true,
    });
    expect(pdfA1).toBeInstanceOf(Blob);
    expect(pdfA1.size).toBeGreaterThan(1500);
  });

  it('exports CEMIG_IP LED luminaire and vector drawing layers into DXF', () => {
    const bundle: ExportBundle = {
      project: TEST_PROJECT,
      points: TEST_POINTS,
      spans: [],
      fences: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
      clearances: [],
      vectorDrawings: [
        {
          id: 'vd-1',
          projectId: TEST_PROJECT.id,
          tool: 'POLYLINE',
          layer: 'MEIO_FIO_RUA',
          colorHex: '#F8FAFC',
          strokeWidth: 2.5,
          closed: false,
          points: [
            { easting: 511370, northing: 7772345, lat: -20.1444, lng: -44.8913 },
            { easting: 511430, northing: 7772345, lat: -20.1444, lng: -44.8907 },
          ],
          createdAt: '2026-12-02T10:05:00Z',
        },
        {
          id: 'vd-2',
          projectId: TEST_PROJECT.id,
          tool: 'POLYGON',
          layer: 'EDIFICACAO_LOTE',
          colorHex: '#FACC15',
          strokeWidth: 2,
          closed: true,
          points: [
            { easting: 511385, northing: 7772355, lat: -20.1443, lng: -44.8911 },
            { easting: 511400, northing: 7772355, lat: -20.1443, lng: -44.8910 },
            { easting: 511400, northing: 7772370, lat: -20.1442, lng: -44.8910 },
          ],
          createdAt: '2026-12-02T10:06:00Z',
        },
      ],
    };
    const dxf = generateDxfString(bundle);
    expect(dxf).toContain('CEMIG_IP');
    expect(dxf).toContain('150W C');
    expect(dxf).not.toContain('INSERT\n8\nCEMIG_IP');
    expect(dxf).toContain('VIAS_MEIO_FIO');
    expect(dxf).toContain('EDIFICACAO_LOTE');
    expect(dxf).toContain('DIVISAS_DESENHO');
  });
});

describe('Engineering Profiles: Technical Sections, DER/DNIT Highway & LT Crossings', () => {
  it('computes minimum LT crossing vertical clearance according to voltage and distribution class', () => {
    expect(computeMinLtClearanceM(69, 'BT')).toBe(2.2);
    expect(computeMinLtClearanceM(138, 'MT_13_8')).toBe(2.8);
    expect(computeMinLtClearanceM(230, 'MT_24_2')).toBe(3.6);
    expect(computeMinLtClearanceM(345, 'MT_13_8')).toBe(4.2);
    expect(computeMinLtClearanceM(500, 'MT_24_2')).toBe(5.6);
  });

  it('builds cumulative longitudinal elevation profile sorted by sequenceNumber', () => {
    const profile = buildLongitudinalProfileFromPoints([TEST_POINTS[1], TEST_POINTS[0]]);
    expect(profile).toHaveLength(2);
    expect(profile[0].code).toBe('PT-001');
    expect(profile[0].distM).toBe(0);
    expect(profile[1].code).toBe('PT-002');
    expect(profile[1].distM).toBeCloseTo(41.8, 1);
  });

  it('generates PDF blobs for Technical Section, Highway Occupation and LT Crossing', () => {
    const section: TechnicalSectionRecord = {
      id: 'sec-1',
      projectId: TEST_PROJECT.id,
      label: "Corte A-A'",
      startEasting: 511378.4,
      startNorthing: 7772340.2,
      endEasting: 511420.2,
      endNorthing: 7772340.2,
      lengthM: 41.8,
      corridorWidthM: 20,
      samples: [
        { distM: 0, elevationM: 712.4, label: 'PT-001' },
        { distM: 20.9, elevationM: 714.5 },
        { distM: 41.8, elevationM: 716.8, label: 'PT-002' },
      ],
      createdAt: '2026-12-02T10:10:00Z',
    };
    const secPdf = generateTechnicalSectionPdfBlob(TEST_PROJECT, section);
    expect(secPdf).toBeInstanceOf(Blob);
    expect(secPdf.size).toBeGreaterThan(1000);

    const hwy: HighwayOccupationRecord = {
      id: 'hwy-1',
      projectId: TEST_PROJECT.id,
      highwayName: 'MG-050',
      authority: 'DER-MG',
      kmStart: '125+200',
      kmEnd: '125+450',
      roadWidthM: 7.2,
      shoulderWidthM: 2.0,
      domainStripWidthM: 40,
      occupationLengthM: 250,
      side: 'DIREITO',
      axisOffsetM: 17.5,
      linkedPointIds: ['pt-1', 'pt-2'],
      notes: 'Paralelismo dentro da faixa DER-MG',
      createdAt: '2026-12-02T10:12:00Z',
      updatedAt: '2026-12-02T10:12:00Z',
    };
    const hwyPdf = generateHighwayOccupationPdfBlob(TEST_PROJECT, hwy, TEST_POINTS);
    expect(hwyPdf).toBeInstanceOf(Blob);
    expect(hwyPdf.size).toBeGreaterThan(1000);

    const ltc: TransmissionCrossingRecord = {
      id: 'ltc-1',
      projectId: TEST_PROJECT.id,
      ltName: 'LT 138 kV Furnas/CEMIG',
      ltVoltageKv: 138,
      distNetworkType: 'MT_13_8',
      ltLowerCableHeightM: 14.5,
      distCableHeightM: 9.8,
      crossingAngleDeg: 82,
      towerDistLeftM: 95,
      towerDistRightM: 110,
      hasGrounding: true,
      hasGuyWire: true,
      minRequiredClearanceM: 2.8,
      actualClearanceM: 4.7,
      isCompliant: true,
      linkedPointIds: ['pt-1', 'pt-2'],
      notes: 'Travessia em vão estaiado com aterramento',
      createdAt: '2026-12-02T10:15:00Z',
      updatedAt: '2026-12-02T10:15:00Z',
    };
    const ltcPdf = generateTransmissionCrossingPdfBlob(TEST_PROJECT, ltc, TEST_POINTS);
    expect(ltcPdf).toBeInstanceOf(Blob);
    expect(ltcPdf.size).toBeGreaterThan(1000);
  });
});
