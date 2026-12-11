import { inflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { jsPDF } from 'jspdf';
import {
  ALL_CEMIG_CAD_BLOCKS,
  CEMIG_BLOCK_CATALOG,
  CEMIG_EXTENDED_CAD_BLOCKS,
  findCemigBlockDefinition,
} from '../cemigBlocksCatalog';
import {
  CALIBRATED_ATTACHMENT_CLEARANCE_PX,
  CALIBRATED_POLE_OUTER_RADIUS_PX,
  buildPolylineSvgD,
  buildSmoothSvgPath,
  computeIpPetalAngles,
  computeParallelOffsetPolyline,
  computeSubterraneanHashMarks,
  evaluatePolylineMidAndAngle,
  sampleSpanCurvePoints,
  smoothFreehandPoints,
} from '../cemigCadGeometry';
import {
  drawPoleSymbolPdf,
  generateCroquiMultipagePdfSync,
} from '../exporters/croquiPdfGenerator';
import { formatParallelMtBtTrackLabels } from '../spanCables';
import type { ExportBundle } from '../exporters/types';
import type {
  NetworkSpan,
  PlacedCemigBlock,
  Project,
  SurveyPoint,
  VectorDrawingStroke,
} from '../../types/models';

const PROJECT_B4: Project = {
  id: 'proj-bloco4',
  name: 'OS 9099 — Simbologia CAD CEMIG Bloco 4',
  municipality: 'Belo Horizonte - MG',
  concessionaire: 'CEMIG-D',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -19.92,
  centerLng: -43.94,
  createdAt: '2026-12-10T12:00:00Z',
  updatedAt: '2026-12-10T12:00:00Z',
  croquiSettings: {
    basemapMode: 'SATELLITE',
    satOpacity: 0.8,
    showGrid: true,
    showPrunings: true,
    showClearances: true,
    symbolScale: 1.4,
    labelScale: 1.1,
  },
};

function makePoint(overrides: Partial<SurveyPoint>): SurveyPoint {
  const seq = overrides.sequenceNumber ?? 1;
  return {
    id: overrides.id ?? `pt-${seq}`,
    projectId: PROJECT_B4.id,
    code: overrides.code ?? `PT-${String(seq).padStart(3, '0')}`,
    sequenceNumber: seq,
    lat: -19.92,
    lng: -43.94,
    easting: 610900 + seq * 35,
    northing: 7797100,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 860,
    elevationSource: 'MDE',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    notes: '',
    createdAt: '2026-12-10T12:00:00Z',
    updatedAt: '2026-12-10T12:00:00Z',
    ...overrides,
  };
}

describe('Bloco 4 — Simbologia CAD CEMIG, Traçado Duplo/Curvo e Caneta Livre', () => {
  it('preserva os 22 blocos legados e adiciona os 12 novos blocos CAD CEMIG', () => {
    expect(CEMIG_BLOCK_CATALOG).toHaveLength(22);
    expect(CEMIG_EXTENDED_CAD_BLOCKS).toHaveLength(12);
    expect(ALL_CEMIG_CAD_BLOCKS).toHaveLength(34);

    const newKinds = [
      'TORRE_LT',
      'CAIXA_PASSAGEM_CAD',
      'CONCRETAGEM',
      'ATERRAMENTO_TEMPORARIO',
      'ANCORA',
      'SECCIONADOR',
      'ESTAI_DUPLO',
      'ESTAI_CRUZ',
      'FIM_REDE_R',
      'FIM_REDE_R1',
      'FIM_REDE_R2',
      'FIM_REDE_S2',
    ] as const;

    for (const k of newKinds) {
      const def = findCemigBlockDefinition(k);
      expect(def.kind).toBe(k);
      expect(def.dxfBlockName.length).toBeGreaterThan(0);
    }
  });

  it('calcula exatamente os ângulos de pétalas de IP (S1..S4 e chicotes) fora da borda do poste', () => {
    expect(CALIBRATED_POLE_OUTER_RADIUS_PX).toBeGreaterThanOrEqual(8);
    expect(CALIBRATED_ATTACHMENT_CLEARANCE_PX).toBeGreaterThan(2);

    expect(computeIpPetalAngles('S1')).toHaveLength(1);
    expect(computeIpPetalAngles('CHICOTE_SIMPLES')).toHaveLength(1);
    expect(computeIpPetalAngles('S2')).toEqual([0, 180]);
    expect(computeIpPetalAngles('CHICOTE_DUPLO')).toEqual([0, 180]);
    expect(computeIpPetalAngles('S3')).toEqual([0, 120, 240]);
    expect(computeIpPetalAngles('S4')).toEqual([0, 90, 180, 270]);
    expect(computeIpPetalAngles(undefined)).toEqual([]);
  });

  it('gera curvas Bézier suaves, linhas paralelas MT/BT e traços transversais (+) subterrâneos', () => {
    const p1 = { x: 0, y: 0 };
    const p2 = { x: 100, y: 0 };
    const ctrl = { x: 50, y: -40 };

    const curved = sampleSpanCurvePoints(p1, p2, ctrl, undefined, 16);
    expect(curved).toHaveLength(17);
    expect(curved[8].y).toBeCloseTo(-20, 1);

    const topParallel = computeParallelOffsetPolyline(curved, -4);
    const botParallel = computeParallelOffsetPolyline(curved, 4);
    expect(topParallel).toHaveLength(17);
    expect(botParallel).toHaveLength(17);
    expect(topParallel[8].y).toBeLessThan(curved[8].y);
    expect(botParallel[8].y).toBeGreaterThan(curved[8].y);

    const hashes = computeSubterraneanHashMarks(curved, 12, 5);
    expect(hashes.length).toBeGreaterThan(5);
    for (const h of hashes) {
      expect(Math.hypot(h.x2 - h.x1, h.y2 - h.y1)).toBeCloseTo(10, 2);
    }

    const mid = evaluatePolylineMidAndAngle(curved);
    expect(mid.mid.x).toBeCloseTo(50, 0);
    expect(buildPolylineSvgD(curved)).toMatch(/^M 0\.0 0\.0/);
  });

  it('suaviza traços da Caneta Livre em caminho quadrático/Bézier válido', () => {
    const raw = [
      { x: 0, y: 0 },
      { x: 1, y: 0.2 }, // ponto muito próximo que deve ser filtrado
      { x: 10, y: 8 },
      { x: 25, y: 20 },
      { x: 42, y: 12 },
    ];
    const filtered = smoothFreehandPoints(raw, 2.5);
    expect(filtered.length).toBe(4);
    const d = buildSmoothSvgPath(filtered, false);
    expect(d).toContain(' Q ');
    const dClosed = buildSmoothSvgPath(filtered, true);
    expect(dClosed.endsWith(' Z')).toBe(true);
  });

  it('gera PDFs do Croqui (Satélite e Fundo Branco CAD) com simbologia completa do Bloco 4', async () => {
    const ptExistTrafo = makePoint({
      sequenceNumber: 1,
      poleType: 'DUPLO_T',
      status: 'EXISTENTE',
      rotationDeg: 25,
      isConcreted: true,
      ipSupportType: 'S4',
      luminaireType: 'LED 150W',
      luminairePowerW: 150,
      transformerKva: 45,
      transformerPhase: 'TRIFASICO',
      transformerNumber: '04829-3-45',
      hasSurgeArrester: true,
      hasSurgeArresterBt: true,
      grounding: true,
      switchType: 'CHAVE_FUSIVEL',
      switchRating: '100A-10kA',
      assemblyLocked: true,
    });

    const ptImplCircular = makePoint({
      sequenceNumber: 2,
      poleType: 'CIRCULAR',
      status: 'IMPLANTAR',
      ipSupportType: 'S2',
      luminaireType: 'LED 100W',
      luminairePowerW: 100,
      luminaireStatus: 'IMPLANTAR',
      transformerKva: 15,
      transformerPhase: 'MONOFASICO',
      hasSurgeArrester: true,
      grounding: true,
      guyWireType: 'ANCORA_SOLO',
      guyWireAzimuthDeg: 135,
    });

    const ptRetirarMadeira = makePoint({
      sequenceNumber: 3,
      poleType: 'MADEIRA',
      status: 'RETIRAR',
      transformerKva: 30,
      transformerPhase: 'TRIFASICO',
      hasSurgeArrester: true,
      grounding: true,
    });

    const cpSubt = makePoint({
      sequenceNumber: 4,
      poleType: 'CAIXA_PASSAGEM',
      status: 'IMPLANTAR',
      northing: 7797135,
    });

    const spans: NetworkSpan[] = [
      {
        id: 'sp-mtbt-1',
        projectId: PROJECT_B4.id,
        fromPointId: ptExistTrafo.id,
        toPointId: ptImplCircular.id,
        status: 'IMPLANTAR',
        networkType: 'MT_BT',
        cableMt: '3x1/0 AWG CAA',
        cableBt: '3x70+54,6 Mux Al',
        cableType: 'MT: 3x1/0 | BT: 3x70+54,6',
        neutralHeightM: 6.8,
        invertParallelOrder: true,
        deadEndStart: 'MT',
        deadEndEnd: 'BOTH',
        lengthM: 35,
        createdAt: '2026-12-10T12:00:00Z',
      },
      {
        id: 'sp-subt-curve',
        projectId: PROJECT_B4.id,
        fromPointId: ptImplCircular.id,
        toPointId: cpSubt.id,
        status: 'IMPLANTAR',
        networkType: 'BT',
        installationType: 'SUBTERRANEO',
        cableBt: '3x1x50mm² XLPE 0,6/1kV',
        cableType: '3x1x50mm² XLPE Subt.',
        curveControlUtm: { easting: 611020, northing: 7797125 },
        lengthM: 48.2,
        createdAt: '2026-12-10T12:00:00Z',
      },
    ];

    const cemigBlocks: PlacedCemigBlock[] = [
      {
        id: 'blk-torre-lt',
        projectId: PROJECT_B4.id,
        kind: 'TORRE_LT',
        status: 'IMPLANTAR',
        lat: -19.92,
        lng: -43.94,
        easting: 610955,
        northing: 7797150,
        rotationDeg: 15,
        scale: 1.2,
        label: 'TORRE LT 138kV',
        createdAt: '2026-12-10T12:00:00Z',
        updatedAt: '2026-12-10T12:00:00Z',
      },
      {
        id: 'blk-sec-1',
        projectId: PROJECT_B4.id,
        kind: 'SECCIONADOR',
        status: 'IMPLANTAR',
        lat: -19.92,
        lng: -43.94,
        easting: 610985,
        northing: 7797110,
        rotationDeg: 90,
        scale: 1,
        createdAt: '2026-12-10T12:00:00Z',
        updatedAt: '2026-12-10T12:00:00Z',
      },
    ];

    const vectorDrawings: VectorDrawingStroke[] = [
      {
        id: 'vd-pen-1',
        projectId: PROJECT_B4.id,
        layer: 'ANOTACAO',
        tool: 'FREEHAND',
        colorHex: '#2563EB',
        strokeWidth: 3,
        dashStyle: 'DASHED',
        closed: false,
        points: [
          { easting: 610920, northing: 7797080, lat: -19.92, lng: -43.94 },
          { easting: 610950, northing: 7797085, lat: -19.92, lng: -43.94 },
          { easting: 610980, northing: 7797078, lat: -19.92, lng: -43.94 },
        ],
        createdAt: '2026-12-10T12:00:00Z',
      },
    ];

    const bundle: ExportBundle = {
      project: PROJECT_B4,
      points: [ptExistTrafo, ptImplCircular, ptRetirarMadeira, cpSubt],
      spans,
      fences: [],
      annotations: [],
      prunings: [],
      clearances: [],
      vectorDrawings,
      technicalSections: [],
      cemigBlocks,
      photos: [],
      serviceDrops: [],
    };

    const sat = generateCroquiMultipagePdfSync(bundle, { mode: 'SATELLITE' });
    const white = generateCroquiMultipagePdfSync(bundle, { mode: 'WHITE_CAD' });

    expect(sat.blob.size).toBeGreaterThan(2000);
    expect(white.blob.size).toBeGreaterThan(2000);
    expect(white.plan.sheets.length).toBeGreaterThanOrEqual(1);

    // Extrai fluxos FlateDecode reais do PDF gerado para validar textos vetoriais
    const extractPdfTextStreams = async (blob: Blob): Promise<string> => {
      const buf = Buffer.from(await blob.arrayBuffer());
      const rawStr = buf.toString('latin1');
      const parts: string[] = [rawStr];
      let searchFrom = 0;
      while (true) {
        const sIdx = buf.indexOf(Buffer.from('stream\n'), searchFrom);
        if (sIdx === -1) break;
        const start = sIdx + 7;
        const eIdx = buf.indexOf(Buffer.from('\nendstream'), start);
        if (eIdx === -1) break;
        const chunk = buf.subarray(start, eIdx);
        try {
          parts.push(inflateSync(chunk).toString('latin1'));
        } catch {
          // Non-deflate or image stream
        }
        searchFrom = eIdx + 10;
      }
      return parts.join('\n');
    };

    const decodedWhite = await extractPdfTextStreams(white.blob);
    expect(decodedWhite).toContain('H\\(N\\):6.8m');
    expect(decodedWhite).toContain('TORRE LT 138kV');

    // Valida desenho direto de Concretagem + Pétalas IP S4 com symbolScale
    const probeDoc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const circleSpy = vi.spyOn(probeDoc, 'circle');
    const linesSpy = vi.spyOn(probeDoc, 'lines');
    drawPoleSymbolPdf(probeDoc, 60, 60, 'CIRCULAR', 'IMPLANTAR', 0, false, [255, 255, 255], {
      isConcreted: true,
      ipSupportType: 'S4',
      symbolScale: 1.5,
    });
    expect(circleSpy.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(linesSpy.mock.calls.length).toBeGreaterThanOrEqual(4); // 4 pétalas S4 + meias-luas

    const trackLabels = formatParallelMtBtTrackLabels(spans[0]);
    expect(trackLabels.mtLabel).toContain('35.0m | MT:');
    expect(trackLabels.btLabel).toContain('BT:');
    expect(trackLabels.btLabel).toContain('H(N):6.8m');

    // Contorno de esquina multi-vértice (curveVerticesUtm) com traços transversais tangenciais (+)
    const multiVertexPts = sampleSpanCurvePoints(
      { x: 0, y: 0 },
      { x: 100, y: 80 },
      null,
      [
        { x: 55, y: 5 },
        { x: 90, y: 35 },
      ],
      16,
    );
    expect(multiVertexPts.length).toBeGreaterThanOrEqual(4);
    const multiHashes = computeSubterraneanHashMarks(multiVertexPts, 14, 5);
    expect(multiHashes.length).toBeGreaterThanOrEqual(6);

    const multiVertexSpan: NetworkSpan = {
      ...spans[1],
      id: 'sp-subt-multivert',
      curveControlUtm: undefined,
      curveVerticesUtm: [
        { easting: 611005, northing: 7797102 },
        { easting: 611035, northing: 7797128 },
      ],
    };
    const mvPdf = generateCroquiMultipagePdfSync(
      { ...bundle, spans: [spans[0], multiVertexSpan] },
      { mode: 'WHITE_CAD' },
    );
    expect(mvPdf.blob.size).toBeGreaterThan(2000);
  });
});
