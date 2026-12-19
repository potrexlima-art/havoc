import { describe, expect, it } from 'vitest';
import {
  buildLtParallelismPointsFromPrordr,
  classifyLtParallelismPointStrip,
  computeLtParallelismMetrics,
  computeLtParallelismPrordrRow,
  createDefaultLtParallelismPoints,
  createDefaultLtParallelismPrordrRows,
  deriveLtParallelismStadiaPatchFromDist,
  generateLtParallelismPdfBlob,
} from '../ltParallelismProfile';
import type { LtParallelismRecord, Project, SurveyPoint } from '../../types/models';

const baseProject: Project = {
  id: 'proj-ltp-test',
  name: 'Teste Paralelismo LT',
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
    id: 'p-1',
    projectId: baseProject.id,
    code: 'PT-001',
    sequenceNumber: 1,
    lat: -19.93,
    lng: -44.05,
    easting: 599500,
    northing: 7796000,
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
    id: 'p-2',
    projectId: baseProject.id,
    code: 'PT-002',
    sequenceNumber: 2,
    lat: -19.931,
    lng: -44.05,
    easting: 599500,
    northing: 7795890,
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
    id: 'p-lt-1',
    projectId: baseProject.id,
    code: 'LT-01',
    sequenceNumber: 3,
    lat: -19.93,
    lng: -44.0498,
    easting: 599521,
    northing: 7796000,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 852,
    elevationSource: 'RTK',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 0,
    poleLoadDaN: 0,
    notes: 'Eixo LT 138 kV',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('Paralelismo LT com PRORDR', () => {
  it('calcula taqueometria PRORDR (Ré negativa, Vante positiva e ajuste por Dist.)', () => {
    const rows = createDefaultLtParallelismPrordrRows({
      stationCode: 'E0',
      stationElevationM: 850,
      instrumentHeightM: 1.5,
      stripWidthM: 30,
    });
    expect(rows).toHaveLength(5);
    expect(rows[0].sightKind).toBe('RE');
    expect(rows[0].signedDistFromStationM).toBeCloseTo(-4.0, 2);
    expect(rows[1].role).toBe('LIMITE_FAIXA');
    expect(rows[3].role).toBe('EIXO_LT');
    expect(rows[3].signedDistFromStationM).toBeCloseTo(21.0, 2);

    const patchNeg = deriveLtParallelismStadiaPatchFromDist(rows[3], -6.5);
    const updatedNeg = computeLtParallelismPrordrRow(
      { ...rows[3], ...patchNeg, horizontalDistM: 0, signedDistFromStationM: 0 },
      850,
    );
    expect(updatedNeg.sightKind).toBe('RE');
    expect(updatedNeg.signedDistFromStationM).toBeCloseTo(-6.5, 2);

    // Cálculo direto por DH, Z, HI e FM (sem depender de FS/FI)
    const aclive = computeLtParallelismPrordrRow(
      {
        ...rows[3],
        id: 'ltp-aclive',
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

    const declive = computeLtParallelismPrordrRow(
      {
        ...rows[3],
        id: 'ltp-declive',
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

    const levelFm = computeLtParallelismPrordrRow(
      {
        ...rows[3],
        id: 'ltp-level',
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
  });

  it('calcula Dh, cabo lateral mais próximo, faixa de servidão, critério de queda e parecer', () => {
    const rows = createDefaultLtParallelismPrordrRows({
      stationCode: 'E0',
      stationElevationM: 850,
      instrumentHeightM: 1.5,
      stripWidthM: 30,
    });
    const pts = buildLtParallelismPointsFromPrordr(rows, 850);
    const okMetrics = computeLtParallelismMetrics({
      points: pts,
      stripWidthM: 30,
      minRequiredDistM: 15,
      poleNominalHeightM: 11,
    });
    expect(okMetrics.halfStripM).toBe(15);
    expect(okMetrics.dhAxisM).toBeCloseTo(21, 2);
    expect(okMetrics.nearestLateralCableDistM).toBeCloseTo(15, 2);
    expect(okMetrics.distToStripLimitM).toBeCloseTo(6, 2);
    expect(okMetrics.isOutsideStrip).toBe(true);
    expect(okMetrics.stripStatusLabel).toBe('FORA DA FAIXA');
    expect(okMetrics.poleFallCompliant).toBe(true);
    expect(okMetrics.isCompliant).toBe(true);
    expect(okMetrics.complianceLabel).toBe('CONFORME');

    const clsAxis = classifyLtParallelismPointStrip(
      pts.find((p) => p.role === 'EIXO_LT')!,
      okMetrics.dhAxisM,
      okMetrics.halfStripM,
    );
    expect(clsAxis.insideStrip).toBe(true);

    // Caso invadindo a faixa de servidão
    const invMetrics = computeLtParallelismMetrics({
      points: [
        {
          id: 'inv-eixo',
          role: 'EIXO_LT',
          order: 1,
          label: 'Eixo LT',
          distFromOriginM: 10,
          elevationM: 850,
          captureSource: 'MANUAL',
        },
      ],
      stripWidthM: 30,
      minRequiredDistM: 15,
      poleNominalHeightM: 11,
    });
    expect(invMetrics.isOutsideStrip).toBe(false);
    expect(invMetrics.stripStatusLabel).toBe('DENTRO DA FAIXA');
    expect(invMetrics.isCompliant).toBe(false);
    expect(invMetrics.complianceLabel).toBe('NÃO CONFORME');
  });

  it('gera PDF completo com PRORDR, Manual e lista vazia', () => {
    const prordrRows = createDefaultLtParallelismPrordrRows({
      stationCode: 'E0',
      stationElevationM: 850,
      instrumentHeightM: 1.5,
      stripWidthM: 30,
    });
    const recPrordr: LtParallelismRecord = {
      id: 'ltp-1',
      projectId: baseProject.id,
      ltName: 'LT 138 kV Barreiro',
      concessionaire: 'CEMIG',
      ltVoltageKv: 138,
      stripWidthM: 30,
      minRequiredDistM: 15,
      parallelLengthM: 110,
      networkType: 'MT',
      networkStatus: 'EXISTENTE',
      startPolePointId: 'p-1',
      endPolePointId: 'p-2',
      poleNominalHeightM: 11,
      ltPointIds: ['p-lt-1'],
      inputMode: 'TOTAL_STATION_PRORDR',
      stationCode: 'E0',
      stationElevationM: 850,
      stationInstrumentHeightM: 1.5,
      points: buildLtParallelismPointsFromPrordr(prordrRows, 850),
      prordrRows,
      notes: 'Paralelismo em terreno plano.',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const pdfPrordr = generateLtParallelismPdfBlob(
      baseProject,
      recPrordr,
      basePoints,
    );
    expect(pdfPrordr.size).toBeGreaterThan(2500);

    const recManual: LtParallelismRecord = {
      ...recPrordr,
      id: 'ltp-2',
      inputMode: 'MANUAL',
      prordrRows: [],
      points: createDefaultLtParallelismPoints({ baseElevM: 850, stripWidthM: 30 }),
    };
    const pdfManual = generateLtParallelismPdfBlob(
      baseProject,
      recManual,
      basePoints,
    );
    expect(pdfManual.size).toBeGreaterThan(2000);

    const recEmpty: LtParallelismRecord = {
      ...recManual,
      id: 'ltp-3',
      points: [],
    };
    const pdfEmpty = generateLtParallelismPdfBlob(
      baseProject,
      recEmpty,
      basePoints,
    );
    expect(pdfEmpty.size).toBeGreaterThan(1500);
  });
});
