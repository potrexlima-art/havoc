import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDegToDm, parseDmToDeg } from './prordrTacheometry';
import { formatWeatherReportSummary } from './weather';
import {
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
} from './remoCemigFormatting';
import {
  drawFittedSingleLineText,
  drawPageFooterLine,
  getLastAutoTableY,
} from './exporters/pdfLayoutHelper';
import type {
  LtParallelismMeasurePoint,
  LtParallelismPointRole,
  LtParallelismPrordrSightRow,
  LtParallelismRecord,
  Project,
  SurveyPoint,
  WeatherSnapshot,
} from '../types/models';

export const LT_PARALLELISM_STRIP_BY_KV: Record<
  LtParallelismRecord['ltVoltageKv'],
  number
> = {
  69: 20,
  138: 30,
  230: 40,
  345: 50,
  500: 60,
};

export const LT_PARALLELISM_DMIN_BY_KV: Record<
  LtParallelismRecord['ltVoltageKv'],
  number
> = {
  69: 10,
  138: 15,
  230: 20,
  345: 25,
  500: 30,
};

export const LT_PARALLELISM_ROLE_LABELS: Record<LtParallelismPointRole, string> = {
  LIMITE_FAIXA: 'Limite da Faixa',
  CABO_LATERAL_1: 'Cabo Lateral 1',
  CABO_LATERAL_2: 'Cabo Lateral 2',
  EIXO_LT: 'Eixo LT',
  CERCA_DIVISA: 'Cerca / Divisa',
  POSTE_REDE: 'Poste da Rede',
  CUSTOM: 'Outro Ponto',
};

export function inferLtParallelismRoleFromLabel(
  label: string,
): LtParallelismPointRole {
  const norm = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (norm.includes('eixo')) return 'EIXO_LT';
  if (norm.includes('limite') || norm.includes('faixa')) return 'LIMITE_FAIXA';
  if (norm.includes('lateral 2') || norm.includes('cabo 2')) return 'CABO_LATERAL_2';
  if (norm.includes('lateral') || norm.includes('cabo')) return 'CABO_LATERAL_1';
  if (norm.includes('cerca') || norm.includes('divisa')) return 'CERCA_DIVISA';
  if (norm.includes('poste')) return 'POSTE_REDE';
  return 'CUSTOM';
}

export function computeLtParallelismPrordrRow(
  row: LtParallelismPrordrSightRow,
  stationElevationM: number,
): LtParallelismPrordrSightRow {
  const parsedZ = parseDmToDeg(row.zenithDms);
  const rawZDeg =
    parsedZ !== null && Number.isFinite(parsedZ) && parsedZ > 0 && parsedZ < 180
      ? parsedZ
      : 90;
  const zDeg = Math.min(179.9, Math.max(0.1, rawZDeg));
  const zRad = (zDeg * Math.PI) / 180;

  let dh = 0;
  if (Number.isFinite(row.horizontalDistM) && row.horizontalDistM > 0) {
    dh = Number(Math.abs(row.horizontalDistM).toFixed(2));
  } else if (
    Number.isFinite(row.signedDistFromStationM) &&
    row.signedDistFromStationM !== 0
  ) {
    dh = Number(Math.abs(row.signedDistFromStationM).toFixed(2));
  } else {
    // Fallback retroativo apenas para projetos antigos salvos com estádia FS/FI
    const g = Math.max(0, (Number(row.fsM) || 0) - (Number(row.fiM) || 0));
    dh = Number((100 * g * Math.sin(zRad) * Math.sin(zRad)).toFixed(2));
  }

  const signedDistFromStationM = Number(
    (row.sightKind === 'RE' ? -dh : dh).toFixed(2),
  );
  const hi = Number(row.instrumentHeightM) || 0;
  const fm = Number(row.fmM) || 0;
  const cotZ = Math.abs(zDeg - 90) < 1e-6 ? 0 : 1 / Math.tan(zRad);
  const deltaZM = Number((Math.abs(dh) * cotZ + hi - fm).toFixed(3));
  const elevationM = Number(((Number(stationElevationM) || 0) + deltaZM).toFixed(2));
  return {
    ...row,
    horizontalDistM: dh,
    signedDistFromStationM,
    deltaZM,
    elevationM,
  };
}

/**
 * Deriva FS/FM/FI a partir da distância assinada digitada diretamente na linha.
 * Distância negativa define automaticamente sightKind = 'RE' e Hz = 00°00'.
 */
export function deriveLtParallelismStadiaPatchFromDist(
  row: LtParallelismPrordrSightRow,
  signedDistM: number,
): Partial<LtParallelismPrordrSightRow> {
  const safeSigned = Number.isFinite(signedDistM) ? signedDistM : 0;
  const absDist = Math.abs(safeSigned);
  const sightKind: 'RE' | 'VANTE' = safeSigned < 0 ? 'RE' : 'VANTE';
  const parsedZ = parseDmToDeg(row.zenithDms);
  const zDeg =
    parsedZ !== null && Number.isFinite(parsedZ) && parsedZ > 0 && parsedZ < 180
      ? parsedZ
      : 90;
  const zRad = (zDeg * Math.PI) / 180;
  const sin2 = Math.max(0.01, Math.sin(zRad) * Math.sin(zRad));
  const g = absDist / (100 * sin2);
  const fm = Number.isFinite(Number(row.fmM)) ? Number(row.fmM) : 1.5;
  const fiM = Number((fm - g / 2).toFixed(3));
  const fsM = Number((fiM + g).toFixed(3));
  return {
    sightKind,
    hzDms: sightKind === 'RE' ? formatDegToDm(0) : row.hzDms,
    fmM: Number(((fsM + fiM) / 2).toFixed(3)),
    fsM,
    fiM,
  };
}

export function createDefaultLtParallelismPrordrRows(params: {
  stationCode?: string;
  stationElevationM?: number;
  instrumentHeightM?: number;
  stripWidthM?: number;
}): LtParallelismPrordrSightRow[] {
  const stCode = params.stationCode?.trim() || 'E0';
  const stElev = Number(params.stationElevationM ?? 850);
  const hi = Number(params.instrumentHeightM ?? 1.5);
  const stripW = Number(params.stripWidthM ?? 30);
  const half = stripW / 2;

  const limitDist = 6.0;
  const cable1Dist = Number((limitDist + Math.max(4, half - 6)).toFixed(2));
  const axisDist = Number((limitDist + half).toFixed(2));
  const cable2Dist = Number((axisDist + Math.max(4, half - 6)).toFixed(2));

  const specs: Array<{
    id: string;
    targetCode: string;
    role: LtParallelismPointRole;
    sightKind: 'RE' | 'VANTE';
    distM: number;
    hzDeg: number;
  }> = [
    {
      id: 'ltp-prordr-re-cerca',
      targetCode: 'Cerca / Divisa (Ré)',
      role: 'CERCA_DIVISA',
      sightKind: 'RE',
      distM: 4.0,
      hzDeg: 0,
    },
    {
      id: 'ltp-prordr-limite',
      targetCode: 'Limite da Faixa',
      role: 'LIMITE_FAIXA',
      sightKind: 'VANTE',
      distM: limitDist,
      hzDeg: 180,
    },
    {
      id: 'ltp-prordr-cabo1',
      targetCode: 'Cabo Lateral 1',
      role: 'CABO_LATERAL_1',
      sightKind: 'VANTE',
      distM: cable1Dist,
      hzDeg: 180,
    },
    {
      id: 'ltp-prordr-eixo',
      targetCode: 'Eixo LT',
      role: 'EIXO_LT',
      sightKind: 'VANTE',
      distM: axisDist,
      hzDeg: 180,
    },
    {
      id: 'ltp-prordr-cabo2',
      targetCode: 'Cabo Lateral 2',
      role: 'CABO_LATERAL_2',
      sightKind: 'VANTE',
      distM: cable2Dist,
      hzDeg: 180,
    },
  ];

  return specs.map((s) => {
    const g = s.distM / 100;
    const baseRow: LtParallelismPrordrSightRow = {
      id: s.id,
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: s.targetCode,
      role: s.role,
      sightKind: s.sightKind,
      hzDms: formatDegToDm(s.hzDeg),
      zenithDms: formatDegToDm(90),
      fsM: Number((1.5 + g / 2).toFixed(3)),
      fmM: 1.5,
      fiM: Number((1.5 - g / 2).toFixed(3)),
      horizontalDistM: s.distM,
      signedDistFromStationM: s.sightKind === 'RE' ? -s.distM : s.distM,
      deltaZM: 0,
      elevationM: stElev,
    };
    return computeLtParallelismPrordrRow(baseRow, stElev);
  });
}

export function createDefaultLtParallelismPoints(params: {
  baseElevM?: number;
  stripWidthM?: number;
}): LtParallelismMeasurePoint[] {
  const baseZ = Number((params.baseElevM ?? 850).toFixed(2));
  const half = Number(params.stripWidthM ?? 30) / 2;
  const limitDist = 6.0;
  const cable1Dist = Number((limitDist + Math.max(4, half - 6)).toFixed(2));
  const axisDist = Number((limitDist + half).toFixed(2));
  const cable2Dist = Number((axisDist + Math.max(4, half - 6)).toFixed(2));

  return [
    {
      id: 'ltp-pt-cerca',
      role: 'CERCA_DIVISA',
      order: 1,
      label: 'Cerca / Divisa (Ré)',
      distFromOriginM: -4.0,
      elevationM: baseZ,
      captureSource: 'MANUAL',
    },
    {
      id: 'ltp-pt-limite',
      role: 'LIMITE_FAIXA',
      order: 2,
      label: 'Limite da Faixa',
      distFromOriginM: limitDist,
      elevationM: baseZ,
      captureSource: 'MANUAL',
    },
    {
      id: 'ltp-pt-cabo1',
      role: 'CABO_LATERAL_1',
      order: 3,
      label: 'Cabo Lateral 1',
      distFromOriginM: cable1Dist,
      elevationM: baseZ,
      captureSource: 'MANUAL',
    },
    {
      id: 'ltp-pt-eixo',
      role: 'EIXO_LT',
      order: 4,
      label: 'Eixo LT',
      distFromOriginM: axisDist,
      elevationM: baseZ,
      captureSource: 'MANUAL',
    },
    {
      id: 'ltp-pt-cabo2',
      role: 'CABO_LATERAL_2',
      order: 5,
      label: 'Cabo Lateral 2',
      distFromOriginM: cable2Dist,
      elevationM: baseZ,
      captureSource: 'MANUAL',
    },
  ];
}

export function buildLtParallelismPointsFromPrordr(
  rows: LtParallelismPrordrSightRow[],
  stationElevationM: number,
): LtParallelismMeasurePoint[] {
  return rows.map((raw, idx) => {
    const r = computeLtParallelismPrordrRow(raw, stationElevationM);
    const role = r.role ?? inferLtParallelismRoleFromLabel(r.targetCode);
    return {
      id: `ltp-pr-${r.id}`,
      role,
      order: idx + 1,
      label: r.targetCode,
      distFromOriginM: r.signedDistFromStationM,
      elevationM: r.elevationM,
      captureSource: 'TOTAL_STATION_PRORDR',
      prordrRowId: r.id,
    };
  });
}

export interface LtParallelismMetrics {
  orderedPoints: LtParallelismMeasurePoint[];
  halfStripM: number;
  dhAxisM: number;
  nearestLateralCableDistM: number | null;
  limitPointDistM: number | null;
  distToStripLimitM: number;
  isOutsideStrip: boolean;
  stripStatusLabel: 'FORA DA FAIXA' | 'DENTRO DA FAIXA';
  poleFallMarginM: number;
  poleFallCompliant: boolean;
  isCompliant: boolean;
  complianceLabel: 'CONFORME' | 'NÃO CONFORME';
}

export function computeLtParallelismMetrics(params: {
  points: LtParallelismMeasurePoint[];
  stripWidthM: number;
  minRequiredDistM: number;
  poleNominalHeightM: number;
}): LtParallelismMetrics {
  const halfStripM = Number(Math.max(0, Number(params.stripWidthM) / 2).toFixed(2));
  const minReq = Math.max(0, Number(params.minRequiredDistM) || 0);
  const poleH = Math.max(0, Number(params.poleNominalHeightM) || 0);

  const orderedPoints = [...params.points].sort(
    (a, b) => a.distFromOriginM - b.distFromOriginM,
  );

  const axisPt =
    orderedPoints.find((p) => p.role === 'EIXO_LT') ??
    orderedPoints.find((p) =>
      p.label.toLowerCase().includes('eixo'),
    );

  const positiveDists = orderedPoints
    .map((p) => p.distFromOriginM)
    .filter((d) => Number.isFinite(d) && d > 0);
  const dhAxisM = axisPt
    ? Number(Math.abs(axisPt.distFromOriginM).toFixed(2))
    : positiveDists.length > 0
      ? Number(Math.max(...positiveDists).toFixed(2))
      : 0;

  const lateralDists = orderedPoints
    .filter(
      (p) =>
        p.role === 'CABO_LATERAL_1' ||
        p.role === 'CABO_LATERAL_2' ||
        p.label.toLowerCase().includes('cabo'),
    )
    .map((p) => Math.abs(p.distFromOriginM))
    .filter((d) => Number.isFinite(d) && d > 0);

  const nearestLateralCableDistM =
    lateralDists.length > 0 ? Number(Math.min(...lateralDists).toFixed(2)) : null;

  const limitPt =
    orderedPoints.find((p) => p.role === 'LIMITE_FAIXA') ??
    orderedPoints.find((p) =>
      p.label.toLowerCase().includes('limite') || p.label.toLowerCase().includes('faixa'),
    );
  const limitPointDistM = limitPt ? Number(limitPt.distFromOriginM.toFixed(2)) : null;

  const distToStripLimitM = Number((dhAxisM - halfStripM).toFixed(2));
  const isOutsideStrip = orderedPoints.length > 0 && distToStripLimitM >= 0;
  const stripStatusLabel: 'FORA DA FAIXA' | 'DENTRO DA FAIXA' = isOutsideStrip
    ? 'FORA DA FAIXA'
    : 'DENTRO DA FAIXA';

  const fallRefDist = nearestLateralCableDistM ?? dhAxisM;
  const poleFallMarginM = Number((fallRefDist - poleH).toFixed(2));
  const poleFallCompliant = orderedPoints.length > 0 && poleFallMarginM >= 0;

  const isCompliant =
    orderedPoints.length > 0 && isOutsideStrip && dhAxisM >= minReq;
  const complianceLabel: 'CONFORME' | 'NÃO CONFORME' = isCompliant
    ? 'CONFORME'
    : 'NÃO CONFORME';

  return {
    orderedPoints,
    halfStripM,
    dhAxisM,
    nearestLateralCableDistM,
    limitPointDistM,
    distToStripLimitM,
    isOutsideStrip,
    stripStatusLabel,
    poleFallMarginM,
    poleFallCompliant,
    isCompliant,
    complianceLabel,
  };
}

export function classifyLtParallelismPointStrip(
  pt: LtParallelismMeasurePoint,
  dhAxisM: number,
  halfStripM: number,
): { distToAxisM: number; insideStrip: boolean; statusText: string } {
  const distToAxisM = Number(Math.abs(dhAxisM - pt.distFromOriginM).toFixed(2));
  const insideStrip = distToAxisM < halfStripM - 0.001;
  return {
    distToAxisM,
    insideStrip,
    statusText: insideStrip ? 'DENTRO DA FAIXA' : 'FORA DA FAIXA',
  };
}

function fmtPtBr(val: number, decimals = 2): string {
  return val.toFixed(decimals).replace('.', ',');
}

function formatNetTypeLabel(t: LtParallelismRecord['networkType']): string {
  if (t === 'MT_BT') return 'MT + BT';
  return t;
}

function drawParallelismHeader(
  doc: jsPDF,
  title: string,
  subtitleLine1: string,
  subtitleLine2: string,
): number {
  const pageW = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 23, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(250, 204, 21);
  drawFittedSingleLineText(doc, title, 12, 8.5, pageW - 24, 11.2, 7.6);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(226, 232, 240);
  drawFittedSingleLineText(doc, subtitleLine1, 12, 14.3, pageW - 24, 7.1, 5.2);
  drawFittedSingleLineText(doc, subtitleLine2, 12, 19.2, pageW - 24, 7.0, 5.0);
  return 26;
}

function drawSummaryCards(
  doc: jsPDF,
  startY: number,
  record: LtParallelismRecord,
  metrics: LtParallelismMetrics,
): number {
  const cardGap = 2.5;
  const totalW = 273;
  const cardW = (totalW - cardGap * 5) / 6;
  const cardH = 13;
  const startX = 12;

  const cards: Array<{
    label: string;
    value: string;
    sub: string;
    accent?: [number, number, number];
    bg?: [number, number, number];
  }> = [
    {
      label: 'TENSAO DA LT',
      value: `${record.ltVoltageKv} kV`,
      sub: record.concessionaire || 'Transmissora',
    },
    {
      label: 'FAIXA SERVIDAO',
      value: `${fmtPtBr(record.stripWidthM, 1)} m`,
      sub: `Semi-faixa: ${fmtPtBr(metrics.halfStripM, 1)} m`,
    },
    {
      label: 'AFASTAMENTO Dh',
      value: `${fmtPtBr(metrics.dhAxisM)} m`,
      sub:
        metrics.nearestLateralCableDistM !== null
          ? `Cabo prox.: ${fmtPtBr(metrics.nearestLateralCableDistM)} m`
          : 'Sem cabo lateral',
    },
    {
      label: 'MIN. EXIGIDO Dmin',
      value: `${fmtPtBr(record.minRequiredDistM)} m`,
      sub: `Folga faixa: ${fmtPtBr(metrics.distToStripLimitM)} m`,
    },
    {
      label: 'EXTENSAO (L)',
      value: `${fmtPtBr(record.parallelLengthM, 1)} m`,
      sub: `Poste: ${fmtPtBr(record.poleNominalHeightM, 1)} m (${formatNetTypeLabel(record.networkType)})`,
    },
    {
      label: 'PARECER TECNICO',
      value: metrics.isCompliant ? 'CONFORME' : 'NAO CONFORME',
      sub: metrics.stripStatusLabel,
      accent: metrics.isCompliant ? [22, 163, 74] : [220, 38, 38],
      bg: metrics.isCompliant ? [240, 253, 244] : [254, 242, 242],
    },
  ];

  cards.forEach((c, idx) => {
    const cx = startX + idx * (cardW + cardGap);
    doc.setFillColor(...(c.bg ?? [248, 250, 252]));
    doc.setDrawColor(...(c.accent ?? [203, 213, 225]));
    doc.setLineWidth(c.accent ? 0.55 : 0.3);
    doc.rect(cx, startY, cardW, cardH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.0);
    doc.setTextColor(71, 85, 105);
    doc.text(c.label, cx + cardW / 2, startY + 3.4, { align: 'center' });

    doc.setTextColor(...(c.accent ?? [15, 23, 42]));
    drawFittedSingleLineText(
      doc,
      c.value,
      cx + cardW / 2,
      startY + 8.1,
      cardW - 3,
      8.0,
      5.8,
      'center',
    );

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    drawFittedSingleLineText(
      doc,
      c.sub,
      cx + cardW / 2,
      startY + 11.4,
      cardW - 2.5,
      5.0,
      4.1,
      'center',
    );
  });

  return startY + cardH + 3;
}

function drawCrossSectionProfilePdf(
  doc: jsPDF,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  record: LtParallelismRecord,
  metrics: LtParallelismMetrics,
  startPoleCode: string,
): void {
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.rect(boxX, boxY, boxW, boxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLineText(
    doc,
    `SECAO TRANSVERSAL — PARALELISMO ${record.ltName} (${record.ltVoltageKv} kV) x REDE ${formatNetTypeLabel(record.networkType)}`,
    boxX + 3.5,
    boxY + 4.8,
    boxW * 0.65,
    7.0,
    4.8,
  );
  doc.setTextColor(
    metrics.isCompliant ? 22 : 220,
    metrics.isCompliant ? 163 : 38,
    metrics.isCompliant ? 74 : 38,
  );
  drawFittedSingleLineText(
    doc,
    `${metrics.stripStatusLabel} | ${metrics.isCompliant ? 'CONFORME' : 'NAO CONFORME'}`,
    boxX + boxW - 3.5,
    boxY + 4.8,
    boxW * 0.32,
    6.8,
    4.6,
    'right',
  );

  const groundY = boxY + boxH - 16;
  const topPlotY = boxY + 9;
  const xPoste = boxX + 42;
  const xAxis = boxX + boxW - 48;
  const half = Math.max(1, metrics.halfStripM);
  const dh = Math.max(1, metrics.dhAxisM);
  const totalSpanVisual = Math.max(dh, half + 6);
  const pxSpan = xAxis - xPoste;
  const scale = pxSpan / totalSpanVisual;
  const xStripLeft = Math.max(boxX + 12, Math.min(xAxis - 16, xAxis - half * scale));
  const xStripRight = Math.min(boxX + boxW - 6, xAxis + Math.min(34, half * scale * 0.55));

  // Faixa de Servidão sombreada e hachurada em diagonal
  doc.setFillColor(metrics.isOutsideStrip ? 254 : 254, metrics.isOutsideStrip ? 249 : 226, metrics.isOutsideStrip ? 195 : 226);
  doc.rect(xStripLeft, topPlotY, xStripRight - xStripLeft, groundY - topPlotY, 'F');
  doc.setDrawColor(metrics.isOutsideStrip ? 217 : 220, metrics.isOutsideStrip ? 119 : 38, metrics.isOutsideStrip ? 6 : 38);
  doc.setLineWidth(0.18);
  for (let hx = xStripLeft; hx < xStripRight + (groundY - topPlotY); hx += 6) {
    const x1 = Math.max(xStripLeft, hx - (groundY - topPlotY));
    const y1 = Math.min(groundY, topPlotY + (hx - x1));
    const x2 = Math.min(xStripRight, hx);
    const y2 = Math.max(topPlotY, topPlotY + (hx - x2));
    if (x2 > x1) {
      doc.line(x1, y1, x2, y2);
    }
  }

  // Linha do solo
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.6);
  doc.line(boxX + 8, groundY, boxX + boxW - 8, groundY);

  // Linha vertical tracejada do Limite da Faixa / Divisa
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([1.6, 1.3], 0);
  }
  doc.setDrawColor(metrics.isOutsideStrip ? 180 : 220, metrics.isOutsideStrip ? 83 : 38, metrics.isOutsideStrip ? 9 : 38);
  doc.setLineWidth(0.55);
  doc.line(xStripLeft, topPlotY, xStripLeft, groundY + 7);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([], 0);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.4);
  doc.setTextColor(180, 83, 9);
  doc.text('LIMITE DA FAIXA / DIVISA', xStripLeft, topPlotY + 3.0, { align: 'center' });

  // Eixo LT e Torre estilizada
  const towerTopY = topPlotY + 3.5;
  doc.setDrawColor(51, 65, 85);
  doc.setLineWidth(0.6);
  doc.line(xAxis - 7, groundY, xAxis - 2.5, towerTopY);
  doc.line(xAxis + 7, groundY, xAxis + 2.5, towerTopY);
  doc.line(xAxis - 5.5, groundY - 8, xAxis + 5.5, groundY - 8);
  doc.line(xAxis - 4.2, groundY - 16, xAxis + 4.2, groundY - 16);
  doc.line(xAxis - 12, towerTopY + 5, xAxis + 12, towerTopY + 5);
  doc.line(xAxis - 10, towerTopY + 11, xAxis + 10, towerTopY + 11);

  // Cabos laterais da LT
  const cableOffsetPx = Math.min(18, Math.max(8, (xAxis - xStripLeft) * 0.42));
  doc.setFillColor(217, 119, 6);
  doc.circle(xAxis - cableOffsetPx, towerTopY + 11, 1.35, 'F');
  doc.circle(xAxis + cableOffsetPx, towerTopY + 11, 1.35, 'F');
  doc.circle(xAxis, towerTopY + 5, 1.4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.6);
  doc.setTextColor(15, 23, 42);
  doc.text(`EIXO LT (${record.ltVoltageKv} kV)`, xAxis, towerTopY - 0.8, { align: 'center' });
  doc.setFontSize(3.9);
  doc.setTextColor(120, 53, 15);
  doc.text('Cabo Lat. 1', xAxis - cableOffsetPx, towerTopY + 15.2, { align: 'center' });
  doc.text('Cabo Lat. 2', xAxis + cableOffsetPx, towerTopY + 15.2, { align: 'center' });

  // Poste da Rede MT/BT à esquerda (E0 = 0,00 m)
  const poleTopY = groundY - Math.max(15, Math.min(25, (record.poleNominalHeightM / 14) * 23));
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(1.5);
  doc.line(xPoste, groundY, xPoste, poleTopY);
  doc.setLineWidth(0.75);
  doc.line(xPoste - 5.5, poleTopY + 1.5, xPoste + 5.5, poleTopY + 1.5);
  doc.setFillColor(37, 99, 235);
  doc.circle(xPoste - 4, poleTopY + 1.5, 0.9, 'F');
  doc.circle(xPoste, poleTopY + 1.5, 0.9, 'F');
  doc.circle(xPoste + 4, poleTopY + 1.5, 0.9, 'F');

  const statusShort = record.networkStatus === 'EXISTENTE' ? 'Existente' : 'Novo';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.8);
  doc.setTextColor(29, 78, 216);
  doc.text(`${startPoleCode} (${formatNetTypeLabel(record.networkType)})`, xPoste, poleTopY - 3.6, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(4.1);
  doc.setTextColor(51, 65, 85);
  doc.text(`${statusShort} - ${fmtPtBr(record.poleNominalHeightM, 1)} m`, xPoste, poleTopY - 0.8, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.2);
  doc.text('E0 (0,00 m)', xPoste, groundY + 3.2, { align: 'center' });
  doc.text('Eixo LT', xAxis, groundY + 3.2, { align: 'center' });

  // Cotas horizontais escalonadas na base (zero sobreposição)
  const dimY1 = groundY + 7.2;
  const dimY2 = groundY + 12.2;

  // Nível 1A: Poste <-> Limite da Faixa
  doc.setDrawColor(metrics.isOutsideStrip ? 22 : 220, metrics.isOutsideStrip ? 163 : 38, metrics.isOutsideStrip ? 74 : 38);
  doc.setLineWidth(0.38);
  doc.line(xPoste, dimY1, xStripLeft, dimY1);
  doc.line(xPoste, dimY1 - 1.1, xPoste, dimY1 + 1.1);
  doc.line(xStripLeft, dimY1 - 1.1, xStripLeft, dimY1 + 1.1);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.3);
  doc.setTextColor(metrics.isOutsideStrip ? 22 : 220, metrics.isOutsideStrip ? 163 : 38, metrics.isOutsideStrip ? 74 : 38);
  doc.text(
    metrics.isOutsideStrip
      ? `Afast. Livre: ${fmtPtBr(metrics.distToStripLimitM)} m`
      : `INVADE: ${fmtPtBr(Math.abs(metrics.distToStripLimitM))} m`,
    (xPoste + xStripLeft) / 2,
    dimY1 - 1.0,
    { align: 'center' },
  );

  // Nível 1B: Limite da Faixa <-> Eixo LT (Semi-faixa)
  doc.setDrawColor(180, 83, 9);
  doc.setLineWidth(0.38);
  doc.line(xStripLeft, dimY1, xAxis, dimY1);
  doc.line(xAxis, dimY1 - 1.1, xAxis, dimY1 + 1.1);
  doc.setTextColor(180, 83, 9);
  doc.text(`Semi-faixa: ${fmtPtBr(metrics.halfStripM)} m`, (xStripLeft + xAxis) / 2, dimY1 - 1.0, { align: 'center' });

  // Nível 2: Afastamento horizontal total Dh (Poste E0 <-> Eixo LT)
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.line(xPoste, dimY2, xAxis, dimY2);
  doc.line(xPoste, dimY2 - 1.2, xPoste, dimY2 + 1.2);
  doc.line(xAxis, dimY2 - 1.2, xAxis, dimY2 + 1.2);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(4.9);
  doc.text(
    `Dh = ${fmtPtBr(metrics.dhAxisM)} m (Afastamento ao Eixo LT)`,
    (xPoste + xAxis) / 2,
    dimY2 - 1.1,
    { align: 'center' },
  );
}

export function generateLtParallelismPdfBlob(
  project: Project,
  record: LtParallelismRecord,
  allPoints: SurveyPoint[],
  weather?: WeatherSnapshot,
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const effectivePoints =
    record.inputMode === 'TOTAL_STATION_PRORDR' && record.prordrRows?.length
      ? buildLtParallelismPointsFromPrordr(
          record.prordrRows,
          record.stationElevationM ?? 850,
        )
      : record.points;

  const metrics = computeLtParallelismMetrics({
    points: effectivePoints,
    stripWidthM: record.stripWidthM,
    minRequiredDistM: record.minRequiredDistM,
    poleNominalHeightM: record.poleNominalHeightM,
  });

  const startPole = allPoints.find((p) => p.id === record.startPolePointId);
  const endPole = allPoints.find((p) => p.id === record.endPolePointId);
  const ltIdSet = new Set(record.ltPointIds ?? []);
  const ltPts = allPoints.filter((p) => ltIdSet.has(p.id));
  const startPoleCode = startPole?.code ?? 'PT-001';

  const title = `DETALHAMENTO DE PARALELISMO COM LINHA DE TRANSMISSAO — ${record.ltName}`;
  const subtitleLine1 = `Servico: ${project.name} | Concessionaria: ${record.concessionaire || '-'} | LT ${record.ltVoltageKv} kV | Rede: ${formatNetTypeLabel(record.networkType)} (${record.networkStatus === 'EXISTENTE' ? 'Existente' : 'Nova/Proposta'})`;
  const subtitleLine2 = `Postes: ${startPole?.code ?? '-'} -> ${endPole?.code ?? '-'} | Clima: ${formatWeatherReportSummary(project, weather)}`;

  let curY = drawParallelismHeader(doc, title, subtitleLine1, subtitleLine2);
  let lastHeaderPage = 1;

  curY = drawSummaryCards(doc, curY, record, metrics);

  drawCrossSectionProfilePdf(
    doc,
    12,
    curY,
    273,
    52,
    record,
    metrics,
    startPoleCode,
  );
  curY += 54.5;

  const onDidDrawPage = (data: { pageNumber: number }) => {
    if (data.pageNumber > lastHeaderPage) {
      lastHeaderPage = data.pageNumber;
      drawParallelismHeader(doc, title, subtitleLine1, subtitleLine2);
    }
  };

  // Tabela 1: Medições / Pontos do Paralelismo
  autoTable(doc, {
    startY: curY,
    margin: { top: 26, bottom: 11, left: 12, right: 12 },
    rowPageBreak: 'avoid',
    head: [['Cabo / Referencia', 'Fonte', 'Dist. (m)', 'Cota Z (m)', 'Faixa (m)', 'Status']],
    body:
      metrics.orderedPoints.length > 0
        ? metrics.orderedPoints.map((pt) => {
            const cls = classifyLtParallelismPointStrip(
              pt,
              metrics.dhAxisM,
              metrics.halfStripM,
            );
            return [
              pt.label,
              pt.captureSource === 'TOTAL_STATION_PRORDR' ? 'PRORDR' : 'Manual',
              pt.distFromOriginM.toFixed(2),
              pt.elevationM.toFixed(2),
              cls.distToAxisM.toFixed(2),
              cls.statusText,
            ];
          })
        : [['Nenhum ponto cadastrado', '-', '-', '-', '-', '-']],
    theme: 'striped',
    headStyles: { fillColor: [14, 116, 144], fontSize: 6.2, cellPadding: 0.9 },
    styles: { fontSize: 6.0, cellPadding: 0.85 },
    didDrawPage: onDidDrawPage,
  });
  curY = getLastAutoTableY(doc, curY + 14) + 2.5;

  // Tabela 2: Caderneta Estação Total (PRORDR) completa
  if (record.prordrRows && record.prordrRows.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(15, 23, 42);
    doc.text('Caderneta Estacao Total (PRORDR)', 12, curY + 2.3);
    curY += 3.2;

    autoTable(doc, {
      startY: curY,
      margin: { top: 26, bottom: 11, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [
        [
          'Estacao',
          'HI (m)',
          'Visado',
          'Tipo',
          'Hz (DM)',
          'Z (DM)',
          'FM (m)',
          'DH / Dist. (m)',
          'dZ (m)',
          'Cota Z (m)',
        ],
      ],
      body: record.prordrRows.map((raw) => {
        const r = computeLtParallelismPrordrRow(raw, record.stationElevationM ?? 850);
        return [
          r.stationCode,
          r.instrumentHeightM.toFixed(3),
          r.targetCode,
          r.sightKind === 'RE' ? 'Re' : 'Vante',
          r.hzDms,
          r.zenithDms,
          r.fmM.toFixed(3),
          r.signedDistFromStationM.toFixed(2),
          r.deltaZM.toFixed(3),
          r.elevationM.toFixed(2),
        ];
      }),
      theme: 'grid',
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [250, 204, 21],
        fontSize: 5.9,
        cellPadding: 0.8,
      },
      styles: { fontSize: 5.8, cellPadding: 0.75 },
      didDrawPage: onDidDrawPage,
    });
    curY = getLastAutoTableY(doc, curY + 14) + 2.5;
  }

  // Tabela 3: Pontos Vinculados (Postes e pontos da LT)
  const linkedRows: Array<[string, string, string, string, string, string]> = [];
  if (startPole) {
    linkedRows.push([
      startPole.code,
      'Poste Inicial',
      startPole.easting.toFixed(3),
      startPole.northing.toFixed(3),
      startPole.elevation.toFixed(2),
      [
        startPole.poleHeightM ? `${startPole.poleHeightM} m` : '',
        formatPointMtStructureLabel(startPole),
        formatPointBtStructureLabel(startPole),
      ]
        .filter(Boolean)
        .join(' | ') || '-',
    ]);
  }
  if (endPole && endPole.id !== startPole?.id) {
    linkedRows.push([
      endPole.code,
      'Poste Final',
      endPole.easting.toFixed(3),
      endPole.northing.toFixed(3),
      endPole.elevation.toFixed(2),
      [
        endPole.poleHeightM ? `${endPole.poleHeightM} m` : '',
        formatPointMtStructureLabel(endPole),
        formatPointBtStructureLabel(endPole),
      ]
        .filter(Boolean)
        .join(' | ') || '-',
    ]);
  }
  ltPts.forEach((pt) => {
    linkedRows.push([
      pt.code,
      'Ponto LT',
      pt.easting.toFixed(3),
      pt.northing.toFixed(3),
      pt.elevation.toFixed(2),
      pt.notes || '-',
    ]);
  });

  if (linkedRows.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(15, 23, 42);
    doc.text('Pontos Vinculados (Postes e LT)', 12, curY + 2.3);
    curY += 3.2;

    autoTable(doc, {
      startY: curY,
      margin: { top: 26, bottom: 11, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [['Codigo', 'Papel', 'UTM Este (E)', 'UTM Norte (N)', 'Cota Z (m)', 'Altura / Estrutura']],
      body: linkedRows,
      theme: 'grid',
      headStyles: { fillColor: [30, 41, 59], fontSize: 6.0, cellPadding: 0.8 },
      styles: { fontSize: 5.8, cellPadding: 0.75 },
      didDrawPage: onDidDrawPage,
    });
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    drawPageFooterLine(
      doc,
      `Havoc Topografia - Paralelismo LT (${record.ltName} ${record.ltVoltageKv} kV)`,
      `Pag. ${p}/${totalPages}`,
      { left: 12, right: 12 },
    );
  }

  return doc.output('blob');
}
