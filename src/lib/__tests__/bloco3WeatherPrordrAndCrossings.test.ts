import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type {
  HighwayOccupationRecord,
  Project,
  SurveyPoint,
  TransmissionCrossingRecord,
  WeatherSnapshot,
} from '../../types/models';
import { formatWeatherReportSummary } from '../weather';
import {
  buildPrordrTopographicProfile,
  computePrordrAlignedExtentM,
  computePrordrProfilePlotLayout,
  formatDegToDm,
  formatDegToDms,
  generatePrordrFieldbookFromPoints,
  maskAngleDmInput,
  normalizePrordrRowAnglesToDm,
  parseDmToDeg,
  propagatePrordrElevationsChain,
  recomputePrordrRowFromManualEdit,
} from '../prordrTacheometry';
import {
  generatePrordrA3PdfBlob,
  generatePrordrCsvString,
} from '../exporters/prordrExporter';
import {
  HIGHWAY_PROFILE_POINT_SPECS,
  LT_TRACK_POINT_SPECS,
  computeHighwayCrossingMetrics,
  computeLtThreeTrackMetrics,
  createDefaultHighwayProfilePoints,
  createDefaultLtTrackPoints,
} from '../engineeringProfiles';
import {
  generateCrossingDossierPdfBlob,
  hasAnyCrossingDossierData,
} from '../exporters/crossingDossierPdfExporter';
import { generateCompleteProjectZipBlob } from '../exporters/completePackageExporter';
import type { ExportBundle } from '../exporters/types';

const WEATHER_SAMPLE: WeatherSnapshot = {
  fetchedAt: '2026-12-10T15:00:00Z',
  regionLabel: 'Betim - MG',
  lat: -19.96,
  lng: -44.19,
  temperatureC: 27,
  humidityPct: 58,
  windSpeedKmh: 12,
  windGustKmh: 18,
  precipitationProbPct: 10,
  precipitationMm: 0,
  weatherCode: 1,
  weatherLabel: 'Céu Limpo / Ensolarado',
  lightningRisk: 'BAIXO',
  droneFlightSafe: true,
};

const BASE_PROJECT: Project = {
  id: 'srv-bloco3-01',
  name: 'Projeto Bloco 3 Travessias e PRORDR',
  serviceOrder: 'OS-2026-B3',
  municipality: 'Betim - MG',
  concessionaire: 'CEMIG',
  responsibleEngineer: 'Eng. Brayan Silva',
  crea: 'MG-99887/D',
  weatherReport: WEATHER_SAMPLE,
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -19.96,
  centerLng: -44.19,
  createdAt: '2026-12-10T15:00:00Z',
  updatedAt: '2026-12-10T15:00:00Z',
};

function makePt(
  seq: number,
  easting: number,
  northing: number,
  elevation = 850,
): SurveyPoint {
  return {
    id: `pt-b3-${seq}`,
    projectId: BASE_PROJECT.id,
    code: `PT-${String(seq).padStart(3, '0')}`,
    sequenceNumber: seq,
    lat: -19.96 + seq * 0.0002,
    lng: -44.19 + seq * 0.0002,
    easting,
    northing,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation,
    elevationSource: 'GNSS',
    accuracyM: 0.3,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    structureMt: 'N1',
    structureBt: 'SI-1',
    notes: '',
    createdAt: '2026-12-10T15:00:00Z',
    updatedAt: '2026-12-10T15:00:00Z',
  };
}

describe('Bloco 3 — Clima nos Relatórios, PRORDR REMO e Travessias Rodovia/LT', () => {
  it('1. formata Região/Cidade e Condição Climática para cabeçalho dos relatórios e PDFs', () => {
    const txt = formatWeatherReportSummary(BASE_PROJECT, WEATHER_SAMPLE);
    expect(txt).toContain('Betim - MG');
    expect(txt).toContain('27°C');
    expect(txt).toContain('Céu Limpo / Ensolarado');
  });

  it('2. gera Caderneta Taqueométrica PRORDR com cálculo reverso coerente e mudança automática de estação em curvas > 3° com Ré zerada 00°00\'', () => {
    // Alinhamento reto PT-001 -> PT-002 -> PT-003 (0° de deflexão) e curva acentuada 90° em PT-003 -> PT-004
    const p1 = makePt(1, 584000, 7792000, 850.0);
    const p2 = makePt(2, 584040, 7792000, 851.5); // 40m Leste (Az 90°), ΔZ +1.5m
    const p3 = makePt(3, 584080, 7792000, 853.0); // 40m Leste (Az 90°, deflexão 0°)
    const p4 = makePt(4, 584080, 7792045, 855.0); // 45m Norte (Az 0°, deflexão 90° > 3°)

    const rows = generatePrordrFieldbookFromPoints([p1, p2, p3, p4], {
      instrumentHeightM: 1.5,
      defaultFmM: 1.5,
      stationChangeThresholdDeg: 3,
    });

    // Esperado:
    // 1) Est PT-001 -> PT-002 (VANTE_IRRADIACAO, 40m)
    // 2) Est PT-001 -> PT-003 (VANTE_ESTACAO, 80m - marcada mudança de estação pela curva 90° em PT-003)
    // 3) Est PT-003 -> PT-001 (RE zerada 00°00')
    // 4) Est PT-003 -> PT-004 (VANTE_IRRADIACAO, 45m)
    expect(rows.length).toBe(4);
    expect(rows[0].stationCode).toBe('PT-001');
    expect(rows[0].horizontalDistM).toBeCloseTo(40, 0);
    expect(rows[0].targetElevationM).toBeCloseTo(851.5, 1);

    expect(rows[1].sightKind).toBe('VANTE_ESTACAO');
    expect(rows[1].isStationChange).toBe(true);
    expect(rows[1].deflectionDeg).toBeCloseTo(90, 1);

    const backsightRow = rows[2];
    expect(backsightRow.stationCode).toBe('PT-003');
    expect(backsightRow.targetCode).toBe('PT-001');
    expect(backsightRow.sightKind).toBe('RE');
    expect(backsightRow.hzDeg).toBe(0);
    expect(backsightRow.hzDms).toBe(formatDegToDm(0)); // "00°00'"
    expect(backsightRow.hzDms).toBe("00°00'");
    expect(formatDegToDms(0)).toBe("00°00'");

    expect(rows[3].stationCode).toBe('PT-003');
    expect(rows[3].targetCode).toBe('PT-004');
    expect(rows[3].horizontalDistM).toBeCloseTo(45, 0);
    expect(rows[3].targetElevationM).toBeCloseTo(855.0, 1);

    // Máscara DM, parse `DDD°MM'` e normalização de valores legados com segundos
    expect(maskAngleDmInput('28704')).toBe("287°04'");
    expect(maskAngleDmInput('8536')).toBe("85°36'");
    expect(maskAngleDmInput('287°04\'18"')).toBe("287°04'");
    expect(maskAngleDmInput('85°36', "85°36'")).toBe('853');
    expect(parseDmToDeg("287°04'")).toBeCloseTo(287 + 4 / 60, 6);
    expect(parseDmToDeg("85°36'")).toBeCloseTo(85 + 36 / 60, 6);
    expect(parseDmToDeg('287°04\'18"')).toBeCloseTo(287 + 4 / 60, 6);
    const normalizedLegacy = normalizePrordrRowAnglesToDm({
      ...rows[0],
      hzDms: '287°04\'18"',
      zenithDms: '85°36\'42"',
    });
    expect(normalizedLegacy.hzDms).toBe("287°04'");
    expect(normalizedLegacy.zenithDms).toBe("85°36'");
    expect(normalizedLegacy.hzDeg).toBeCloseTo(287 + 4 / 60, 6);
    expect(normalizedLegacy.zenithDeg).toBeCloseTo(85 + 36 / 60, 6);

    // Edição manual direta por DH (m) + FM (m) + Z (DM)
    const edited = recomputePrordrRowFromManualEdit({
      ...rows[0],
      horizontalDistM: 50,
      zenithDeg: 90,
      fmM: 1.5,
      instrumentHeightM: 1.5,
      fsM: 1.5,
      fiM: 1.5,
    });
    expect(edited.horizontalDistM).toBeCloseTo(50, 1);
    expect(edited.zenithDms).toBe("90°00'");
    expect(edited.deltaZM).toBeCloseTo(0, 3);

    // Fallback retroativo quando horizontalDistM === 0 e FS/FI preenchidos
    const legacyEdited = recomputePrordrRowFromManualEdit({
      ...rows[0],
      horizontalDistM: 0,
      fsM: 1.75,
      fiM: 1.25,
      zenithDeg: 90,
      fmM: 1.5,
      instrumentHeightM: 1.5,
    });
    expect(legacyEdited.horizontalDistM).toBeCloseTo(50, 1);

    // Propagação contínua de cotas em cadeia (E0 -> Vante/E1 -> Estação E1 -> Vante P4)
    const chainInput = [
      {
        ...rows[0],
        id: 'ch-1',
        stationCode: 'E0',
        targetCode: 'E1',
        sightKind: 'VANTE_ESTACAO' as const,
        horizontalDistM: 20,
        zenithDeg: 85,
        zenithDms: "85°00'",
        instrumentHeightM: 1.5,
        fmM: 1.5,
        stationElevationM: 800,
      },
      {
        ...rows[0],
        id: 'ch-2',
        stationCode: 'E1',
        targetCode: 'P4',
        sightKind: 'VANTE_IRRADIACAO' as const,
        horizontalDistM: 20,
        zenithDeg: 95,
        zenithDms: "95°00'",
        instrumentHeightM: 1.5,
        fmM: 1.5,
        stationElevationM: 999, // deve herdar a cota calculada de E1
      },
      {
        ...rows[0],
        id: 'ch-3',
        stationCode: 'E2',
        targetCode: 'E1',
        sightKind: 'RE' as const,
        horizontalDistM: 10,
        zenithDeg: 90,
        zenithDms: "90°00'",
        instrumentHeightM: 1.5,
        fmM: 1.2, // deltaZM = +0.300 => Cota_E2 = Cota_E1 - 0.300
        stationElevationM: 0,
      },
    ];
    const propagated = propagatePrordrElevationsChain(chainInput, {
      enabled: true,
      initialStationElevationM: 800,
      referencePointElevations: { E1: 802.0 },
    });
    expect(propagated.rows[0].targetElevationM).toBeCloseTo(801.75, 2);
    expect(propagated.rows[1].stationElevationM).toBeCloseTo(801.75, 2);
    expect(propagated.rows[1].targetElevationM).toBeCloseTo(800.0, 2);
    expect(propagated.rows[2].deltaZM).toBeCloseTo(0.3, 3);
    expect(propagated.rows[2].stationElevationM).toBeCloseTo(801.45, 2);
    expect(propagated.diffsByRowId['ch-1']).toBeCloseTo(-0.25, 2);

    // Perfil topográfico simples (apenas terreno e nós coletados, incluindo estação E2 com RÉ em E1)
    const nodes = buildPrordrTopographicProfile(propagated.rows);
    expect(nodes).toHaveLength(4);
    expect(nodes[0].isOriginStation).toBe(true);
    expect(nodes[0].cumDistM).toBe(0);
    expect(nodes[1].cumDistM).toBeCloseTo(20, 2);
    expect(nodes[2].cumDistM).toBeCloseTo(30, 2);
    expect(nodes[3].cumDistM).toBeCloseTo(40, 2);

    const bundle: ExportBundle = {
      project: BASE_PROJECT,
      points: [p1, p2, p3, p4],
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
      weather: WEATHER_SAMPLE,
      prordrEntries: rows,
    };
    const pdfBlob = generatePrordrA3PdfBlob(bundle, rows);
    expect(pdfBlob.size).toBeGreaterThan(2500);
    const csv = generatePrordrCsvString(bundle, rows);
    expect(csv).toContain("00°00'");
    expect(csv).not.toContain('FS_m');
    expect(csv).not.toContain('FI_m');
    expect(csv).toContain('Hz_DM');
    expect(csv).toContain('Z_DM');
    expect(csv).not.toContain('00°00\'00"');
    expect(csv).toContain('Betim - MG');
  });

  it('3. valida os 6 pontos obrigatórios do Perfil Transversal de Travessia de Rodovia e altura livre sobre o eixo', () => {
    expect(HIGHWAY_PROFILE_POINT_SPECS.map((s) => s.role)).toEqual([
      'CERCA_LADO_1',
      'POSTE_LADO_1',
      'BORDA_PISTA_1',
      'EIXO_RODOVIA',
      'BORDA_PISTA_2',
      'CERCA_LADO_2',
    ]);

    const pts = createDefaultHighwayProfilePoints({
      roadWidthM: 7.2,
      shoulderWidthM: 2.0,
      domainStripWidthM: 40,
      centerLat: BASE_PROJECT.centerLat,
      centerLng: BASE_PROJECT.centerLng,
      utmZone: 23,
      utmHemisphere: 'S',
      baseElevM: 850,
    });
    expect(pts).toHaveLength(6);

    const metricsOk = computeHighwayCrossingMetrics(pts, 0.85, 7.0);
    expect(metricsOk.axisClearanceM).toBeCloseTo(8.65, 1);
    expect(metricsOk.isCompliant).toBe(true);

    // Abaixa cabo no poste lado 1 -> não conforme
    const lowPts = pts.map((p) =>
      p.role === 'POSTE_LADO_1' || p.role === 'CERCA_LADO_2'
        ? { ...p, lowestCableHeightM: 6.5 }
        : p,
    );
    const metricsFail = computeHighwayCrossingMetrics(lowPts, 0.85, 7.0);
    expect(metricsFail.isCompliant).toBe(false);
    expect(metricsFail.axisClearanceM).toBeLessThan(7.0);
  });

  it('4. valida coleta nas 3 faixas da LT e folga vertical mínima de segurança', () => {
    expect(LT_TRACK_POINT_SPECS.map((t) => t.role)).toEqual([
      'FASE_LATERAL_1',
      'EIXO_CENTRAL',
      'FASE_LATERAL_2',
    ]);

    const tracks = createDefaultLtTrackPoints({
      ltLowerCableHeightM: 14.5,
      distCableHeightM: 9.8,
      ltStripWidthM: 20,
      centerLat: BASE_PROJECT.centerLat,
      centerLng: BASE_PROJECT.centerLng,
      utmZone: 23,
      utmHemisphere: 'S',
      baseElevM: 850,
    });
    expect(tracks).toHaveLength(3);

    const ltMetrics = computeLtThreeTrackMetrics(tracks, 138, 'MT_13_8');
    expect(ltMetrics.criticalTrackRole).toBe('EIXO_CENTRAL');
    expect(ltMetrics.minActualClearanceM).toBeCloseTo(4.7, 2);
    expect(ltMetrics.minRequiredClearanceM).toBe(2.8);
    expect(ltMetrics.isCompliant).toBe(true);
  });

  it('5. gera 11_Relatorio_Travessia_Ocupacao_Faixa.pdf unificado e inclui no Pacote Completo (.ZIP) junto com PRORDR A3/CSV', async () => {
    const hwyPts = createDefaultHighwayProfilePoints({
      roadWidthM: 7.2,
      shoulderWidthM: 2.0,
      domainStripWidthM: 40,
      centerLat: BASE_PROJECT.centerLat,
      centerLng: BASE_PROJECT.centerLng,
      utmZone: 23,
      utmHemisphere: 'S',
    });
    const highwayRec: HighwayOccupationRecord = {
      id: 'hwy-1',
      projectId: BASE_PROJECT.id,
      highwayName: 'BR-262',
      authority: 'DNIT',
      concessionaire: 'Triunfo Concebra',
      kmStart: '355+100',
      kmEnd: '355+300',
      roadWidthM: 7.2,
      shoulderWidthM: 2.0,
      domainStripWidthM: 40,
      occupationLengthM: 120,
      side: 'AMBOS',
      axisOffsetM: 0,
      crossingProfilePoints: hwyPts,
      cableSagM: 0.85,
      minRequiredRoadClearanceM: 7.0,
      linkedPointIds: [],
      notes: 'Travessia aérea MT 13,8 kV',
      createdAt: '2026-12-10T15:00:00Z',
      updatedAt: '2026-12-10T15:00:00Z',
    };

    const ltTracks = createDefaultLtTrackPoints({
      ltLowerCableHeightM: 15.2,
      distCableHeightM: 9.5,
      ltStripWidthM: 24,
      centerLat: BASE_PROJECT.centerLat,
      centerLng: BASE_PROJECT.centerLng,
      utmZone: 23,
      utmHemisphere: 'S',
    });
    const ltRec: TransmissionCrossingRecord = {
      id: 'lt-1',
      projectId: BASE_PROJECT.id,
      ltName: 'LT 230 kV CEMIG Betim-Sete Lagoas',
      concessionaire: 'CEMIG GT',
      ltVoltageKv: 230,
      distNetworkType: 'MT_13_8',
      distCircuitStatus: 'PROJETADA',
      ltStripWidthM: 24,
      ltTrackPoints: ltTracks,
      ltLowerCableHeightM: 15.2,
      distCableHeightM: 9.5,
      crossingAngleDeg: 82,
      towerDistLeftM: 120,
      towerDistRightM: 140,
      hasGrounding: true,
      hasGuyWire: true,
      minRequiredClearanceM: 3.4,
      actualClearanceM: 5.7,
      isCompliant: true,
      linkedPointIds: [],
      notes: 'Cruzamento sob vão central da LT',
      createdAt: '2026-12-10T15:00:00Z',
      updatedAt: '2026-12-10T15:00:00Z',
    };

    const p1 = makePt(1, 584000, 7792000);
    const p2 = makePt(2, 584040, 7792000);
    const p3 = makePt(3, 584040, 7792035);

    const bundle: ExportBundle = {
      project: BASE_PROJECT,
      points: [p1, p2, p3],
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
      highwayOccupations: [highwayRec],
      transmissionCrossings: [ltRec],
      weather: WEATHER_SAMPLE,
    };

    expect(hasAnyCrossingDossierData(bundle)).toBe(true);
    const dossierPdf = generateCrossingDossierPdfBlob(bundle);
    expect(dossierPdf.size).toBeGreaterThan(4000);

    const fullZip = await generateCompleteProjectZipBlob(bundle);
    const loadedZip = await JSZip.loadAsync(fullZip);
    expect(
      loadedZip.file('11_Relatorio_Travessia_Ocupacao_Faixa.pdf'),
    ).not.toBeNull();
    expect(loadedZip.file('12_Caderneta_PRORDR_REMO_A3.pdf')).not.toBeNull();
    expect(loadedZip.file('12_Caderneta_PRORDR_REMO.csv')).not.toBeNull();
  });

  it('6. posiciona icone da estacao apenas em PT-003 (nao na RE PT-002) e plota todos os 7 pontos (PT-002..PT-008) sem corte', () => {
    const baseRow = generatePrordrFieldbookFromPoints([
      makePt(1, 584000, 7792000, 850),
      makePt(2, 584044.79, 7792000, 850),
    ])[0];

    const rows = [
      {
        ...baseRow,
        id: 'pr-7-1',
        stationCode: 'PT-003',
        targetCode: 'PT-002',
        sightKind: 'RE' as const,
        horizontalDistM: 44.79,
        stationElevationM: 851.2,
        targetElevationM: 850.0,
        hzDeg: 0,
        hzDms: "00°00'",
        zenithDeg: 91,
        zenithDms: "91°00'",
      },
      {
        ...baseRow,
        id: 'pr-7-2',
        stationCode: 'PT-003',
        targetCode: 'PT-004',
        sightKind: 'VANTE_IRRADIACAO' as const,
        horizontalDistM: 32.5,
        stationElevationM: 851.2,
        targetElevationM: 852.1,
      },
      {
        ...baseRow,
        id: 'pr-7-3',
        stationCode: 'PT-003',
        targetCode: 'PT-005',
        sightKind: 'VANTE_IRRADIACAO' as const,
        horizontalDistM: 64.1,
        stationElevationM: 851.2,
        targetElevationM: 853.0,
      },
      {
        ...baseRow,
        id: 'pr-7-4',
        stationCode: 'PT-003',
        targetCode: 'PT-006',
        sightKind: 'VANTE_IRRADIACAO' as const,
        horizontalDistM: 96.4,
        stationElevationM: 851.2,
        targetElevationM: 852.4,
      },
      {
        ...baseRow,
        id: 'pr-7-5',
        stationCode: 'PT-003',
        targetCode: 'PT-007',
        sightKind: 'VANTE_IRRADIACAO' as const,
        horizontalDistM: 129.8,
        stationElevationM: 851.2,
        targetElevationM: 854.0,
      },
      {
        ...baseRow,
        id: 'pr-7-6',
        stationCode: 'PT-003',
        targetCode: 'PT-008',
        sightKind: 'VANTE_IRRADIACAO' as const,
        horizontalDistM: 162.35,
        stationElevationM: 851.2,
        targetElevationM: 855.1,
      },
    ];

    const nodes = buildPrordrTopographicProfile(rows);
    expect(nodes.map((n) => n.label)).toEqual([
      'PT-002',
      'PT-003',
      'PT-004',
      'PT-005',
      'PT-006',
      'PT-007',
      'PT-008',
    ]);
    expect(nodes[0].cumDistM).toBe(0);
    expect(nodes[0].isOccupiedStation).toBe(false);
    expect(nodes[0].isOriginStation).toBe(false);
    expect(nodes[1].cumDistM).toBeCloseTo(44.79, 2);
    expect(nodes[1].isOccupiedStation).toBe(true);
    expect(nodes[1].isOriginStation).toBe(true);

    const expectedMaxDist = 44.79 + 162.35;
    expect(computePrordrAlignedExtentM(rows)).toBeCloseTo(expectedMaxDist, 2);

    const svgLayout = computePrordrProfilePlotLayout(nodes, {
      boxLeft: 0,
      boxRight: 760,
      boxTop: 0,
      plotLeft: 74,
      plotRight: 696,
      plotTop: 36,
      plotBottom: 196,
      edgeSafeMargin: 8,
      minGapX: 6,
      bottomLaneStepY: 24,
      topLaneStepY: 12,
      maxBottomLanes: 3,
      maxTopLanes: 2,
      stationTripodClearanceY: 26,
      normalTopOffsetY: 9,
      topMinY: 14,
      measureTopLabelWidth: (n) => `${n.index}. ${n.label}`.length * 5.2 + 6,
      measureBottomLabelWidth: (n) =>
        Math.max(
          `${n.cumDistM.toFixed(2)}m`.length * 4.8,
          `${n.elevationM.toFixed(2)}m | Z:${n.zenithDms}`.length * 4.2,
        ) + 6,
    });
    expect(svgLayout.stationItems.map((it) => it.node.label)).toEqual(['PT-003']);
    expect(svgLayout.maxDistM).toBeCloseTo(expectedMaxDist, 2);
    svgLayout.items.forEach((it) => {
      expect(it.x).toBeGreaterThanOrEqual(74);
      expect(it.x).toBeLessThanOrEqual(696);
      expect(it.topLeftBound).toBeGreaterThanOrEqual(0);
      expect(it.topRightBound).toBeLessThanOrEqual(760);
      expect(it.bottomLeftBound).toBeGreaterThanOrEqual(0);
      expect(it.bottomRightBound).toBeLessThanOrEqual(760);
    });

    const pdfLayout = computePrordrProfilePlotLayout(nodes, {
      boxLeft: 10,
      boxRight: 410,
      boxTop: 100,
      plotLeft: 36,
      plotRight: 388,
      plotTop: 114,
      plotBottom: 152,
      edgeSafeMargin: 3,
      minGapX: 2.0,
      bottomLaneStepY: 6.8,
      topLaneStepY: 3.6,
      maxBottomLanes: 3,
      maxTopLanes: 2,
      stationTripodClearanceY: 9.5,
      normalTopOffsetY: 3.2,
      topMinY: 109.2,
      measureTopLabelWidth: (n) => `${n.index}. ${n.label}`.length * 1.1 + 1.5,
      measureBottomLabelWidth: (n) => `${n.elevationM.toFixed(2)}m | Z:${n.zenithDms}`.length * 0.95 + 1.5,
    });
    expect(pdfLayout.stationItems.map((it) => it.node.label)).toEqual(['PT-003']);
    expect(pdfLayout.maxDistM).toBeCloseTo(expectedMaxDist, 2);
    pdfLayout.items.forEach((it) => {
      expect(it.x).toBeGreaterThanOrEqual(36);
      expect(it.x).toBeLessThanOrEqual(388);
      expect(it.bottomLeftBound).toBeGreaterThanOrEqual(10);
      expect(it.bottomRightBound).toBeLessThanOrEqual(410);
    });

    const byLane = new Map<number, typeof pdfLayout.items>();
    pdfLayout.items.forEach((it) => {
      const list = byLane.get(it.bottomLane) ?? [];
      list.push(it);
      byLane.set(it.bottomLane, list);
    });
    byLane.forEach((laneItems) => {
      const ordered = [...laneItems].sort((a, b) => a.bottomLeftBound - b.bottomLeftBound);
      for (let i = 1; i < ordered.length; i += 1) {
        expect(ordered[i].bottomLeftBound).toBeGreaterThanOrEqual(ordered[i - 1].bottomRightBound);
      }
    });

    const bundle: ExportBundle = {
      project: BASE_PROJECT,
      points: [makePt(2, 584000, 7792000), makePt(3, 584044.79, 7792000)],
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
      weather: WEATHER_SAMPLE,
      prordrEntries: rows,
    };
    const pdfBlob = generatePrordrA3PdfBlob(bundle, rows);
    expect(pdfBlob.size).toBeGreaterThan(2500);
  });
});
