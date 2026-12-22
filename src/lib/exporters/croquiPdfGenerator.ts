import { jsPDF } from 'jspdf';
import type {
  CroquiGridStyle,
  CroquiTextAlign,
  FenceRecord,
  IpSupportType,
  PoleStatus,
  PoleType,
  SatelliteProvider,
  SwitchType,
} from '../../types/models';
import {
  CAD_COLORS,
  computeFenceGeometryUtm,
  formatFenceTechnicalLabel,
  resolveCadStatusColor,
  resolveEquipmentSideAngleDeg,
  resolvePoleSymbolColor,
  resolvePoleSymbolKind,
  resolvePrBtAngleDeg,
  type FenceGeometryUtm,
} from '../../components/CroquiSymbols';
import {
  computeIpPetalAngles,
  computeParallelOffsetPolyline,
  computePoleSymbolLayerOffsets,
  computeSubterraneanHashMarks,
  evaluatePolylineMidAndAngle,
  resolveTransformerVisualMode,
  sampleSpanCurvePoints,
} from '../cemigCadGeometry';
import { computeClearanceFootprintUtm } from '../clearanceTemplates';
import { latLngToUtm } from '../coords';
import { resolveSpanEndpoints } from '../fieldReplication';
import { computeSatelliteTileGrid, fetchTileAsDataUrl } from '../croquiGeo';
import { resolveLabelWorldOffset } from '../croquiViewport';
import { resolveEffectiveSpanLengthM } from '../deflectionAndSummary';
import {
  isFlyTapBlockKind,
  resolveFlyTapStatusRgb,
} from '../cemigBlocksCatalog';
import { resolveNetworkCrossingFlyTapMarker } from '../networkCrossingProfile';
import {
  HAVOC_AUTHORSHIP_FOOTER,
  HAVOC_CEMIG_HEADER_TITLE,
  buildCroquiPoleBlockLines,
  formatCemigTransformerLabel,
  formatCounterPoleTieLabel,
  formatCroquiLuminaireTag,
  formatRemoSwitchTag,
  resolvePointGuyingAnchors,
} from '../remoCemigFormatting';
import { drawFenceSegmentPdf } from './pdfFenceRenderer';
import { buildTileUrl } from '../satelliteProviders';
import { resolveProjectMunicipality } from '../reverseGeocode';
import {
  planDynamicA4CorridorSheets,
  type AutoSheetFormatRule,
  type RealEngineeringScale,
  type SheetArticulationFrame,
  type SheetPaginationPlan,
  type SheetTransitionLink,
} from '../sheetPagination';
import {
  formatParallelMtBtTrackLabels,
  formatSpanCroquiLabel,
} from '../spanCables';
import { formatWeatherReportSummary } from '../weather';
import { SHEET_MM } from './croquiA4Exporter';
import type { ExportBundle } from './types';

export type CroquiPdfMode = 'SATELLITE' | 'WHITE_CAD';

export interface CroquiMultipagePdfOptions {
  mode: CroquiPdfMode;
  includeKmlInPdf?: boolean;
  scaleDenom?: RealEngineeringScale;
  sheetFormat?: AutoSheetFormatRule;
  orientation?: 'LANDSCAPE' | 'PORTRAIT';
  marginMm?: number;
  includeCemigStamp?: boolean;
  gridStyle?: CroquiGridStyle;
  satelliteProvider?: SatelliteProvider;
  onProgress?: (current: number, total: number, sheetCode: string) => void;
}

export interface CroquiMultipagePdfResult {
  blob: Blob;
  plan: SheetPaginationPlan;
}

function getSheetPageSizeMm(sheet: SheetArticulationFrame): {
  pageW: number;
  pageH: number;
  isLandscape: boolean;
} {
  const base = SHEET_MM[sheet.format] ?? SHEET_MM.A4;
  const isLandscape = sheet.orientation === 'LANDSCAPE';
  return {
    pageW: isLandscape ? base.w : base.h,
    pageH: isLandscape ? base.h : base.w,
    isLandscape,
  };
}

// ============================================================================
// 1. Cohen-Sutherland 2D Segment Clipping (preserva ângulos exatos nas bordas)
// ============================================================================
const CLIP_INSIDE = 0;
const CLIP_LEFT = 1;
const CLIP_RIGHT = 2;
const CLIP_BOTTOM = 4;
const CLIP_TOP = 8;

function clipSegmentToRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  xmin: number,
  ymin: number,
  xmax: number,
  ymax: number,
): [number, number, number, number] | null {
  const code = (x: number, y: number): number => {
    let c = CLIP_INSIDE;
    if (x < xmin) c |= CLIP_LEFT;
    else if (x > xmax) c |= CLIP_RIGHT;
    if (y < ymin) c |= CLIP_TOP;
    else if (y > ymax) c |= CLIP_BOTTOM;
    return c;
  };

  let ax = x0;
  let ay = y0;
  let bx = x1;
  let by = y1;
  let c0 = code(ax, ay);
  let c1 = code(bx, by);

  for (let iter = 0; iter < 12; iter++) {
    if ((c0 | c1) === 0) return [ax, ay, bx, by];
    if ((c0 & c1) !== 0) return null;

    const cOut = c0 !== 0 ? c0 : c1;
    let nx = 0;
    let ny = 0;
    const dx = bx - ax;
    const dy = by - ay;

    if (cOut & CLIP_TOP) {
      nx = Math.abs(dy) < 1e-9 ? ax : ax + (dx * (ymin - ay)) / dy;
      ny = ymin;
    } else if (cOut & CLIP_BOTTOM) {
      nx = Math.abs(dy) < 1e-9 ? ax : ax + (dx * (ymax - ay)) / dy;
      ny = ymax;
    } else if (cOut & CLIP_RIGHT) {
      ny = Math.abs(dx) < 1e-9 ? ay : ay + (dy * (xmax - ax)) / dx;
      nx = xmax;
    } else if (cOut & CLIP_LEFT) {
      ny = Math.abs(dx) < 1e-9 ? ay : ay + (dy * (xmin - ax)) / dx;
      nx = xmin;
    }

    if (cOut === c0) {
      ax = nx;
      ay = ny;
      c0 = code(ax, ay);
    } else {
      bx = nx;
      by = ny;
      c1 = code(bx, by);
    }
  }
  return null;
}

/** Rotaciona um ponto local (lx, ly) em torno da origem (cx, cy) por angleRad no sistema PDF (+X direita, +Y baixo). */
function rotPt(
  cx: number,
  cy: number,
  lx: number,
  ly: number,
  angleRad: number,
): { x: number; y: number } {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return {
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos,
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b];
    }
  }
  return [37, 99, 235];
}

/**
 * Calcula o ângulo do vão entre (x1, y1) e (x2, y2) em radianos no plano PDF (+Y para baixo),
 * mantendo o texto sempre legível da esquerda para a direita (-pi/2 <= angle <= pi/2).
 */
export function normalizeReadableSpanAngleRad(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  let angle = Math.atan2(y2 - y1, x2 - x1);
  if (angle > Math.PI / 2) angle -= Math.PI;
  else if (angle < -Math.PI / 2) angle += Math.PI;
  return angle;
}

// ============================================================================
// 2. Renderizador Full-Bleed de Tiles de Satélite na Proporção Exata da Folha
// ============================================================================
function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar tile de satélite'));
    img.src = src;
  });
}

async function fetchTileWithFallback(
  url: string,
  z: number,
  x: number,
  y: number,
  provider: SatelliteProvider,
): Promise<string | null> {
  const primary = await fetchTileAsDataUrl(url, 320);
  if (primary) return primary;
  if (provider !== 'ESRI') {
    const esriUrl = buildTileUrl('ESRI', z, x, y);
    return fetchTileAsDataUrl(esriUrl, 320);
  }
  return null;
}

async function renderSheetSatelliteBackdropDataUrl(
  sheet: SheetArticulationFrame,
  drawW: number,
  drawH: number,
  utmZone: number,
  utmHemisphere: 'S' | 'N',
  provider: SatelliteProvider,
): Promise<string | null> {
  if (typeof document === 'undefined' || typeof fetch === 'undefined') {
    return null;
  }

  const aspect = Math.max(0.3, Math.min(3.5, drawW / Math.max(10, drawH)));
  const maxSide = 1800;
  const cw = aspect >= 1 ? maxSide : Math.round(maxSide * aspect);
  const ch = aspect >= 1 ? Math.round(maxSide / aspect) : maxSide;
  const padM = Math.max(8, Math.round((sheet.maxE - sheet.minE) * 0.03));

  const tiles = computeSatelliteTileGrid(
    {
      minE: sheet.minE - padM,
      maxE: sheet.maxE + padM,
      minN: sheet.minN - padM,
      maxN: sheet.maxN + padM,
    },
    utmZone,
    utmHemisphere,
    cw,
    provider,
  );
  if (tiles.length === 0) return null;

  const loaded: Array<{ tile: (typeof tiles)[number]; dataUrl: string }> = [];
  const batchSize = 6;
  for (let i = 0; i < tiles.length; i += batchSize) {
    const batch = tiles.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async (tile) => {
        const dataUrl = await fetchTileWithFallback(
          tile.url,
          tile.z,
          tile.x,
          tile.y,
          provider,
        );
        return dataUrl ? { tile, dataUrl } : null;
      }),
    );
    for (const item of results) {
      if (item) loaded.push(item);
    }
  }

  if (loaded.length === 0) return null;

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }

  try {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, cw, ch);

    const spanE = Math.max(10, sheet.maxE - sheet.minE);
    const spanN = Math.max(10, sheet.maxN - sheet.minN);
    const pxPerME = cw / spanE;
    const pxPerMN = ch / spanN;

    for (const { tile, dataUrl } of loaded) {
      try {
        const img = await loadHtmlImage(dataUrl);
        const x1 = (tile.nwEasting - sheet.minE) * pxPerME;
        const y1 = (sheet.maxN - tile.nwNorthing) * pxPerMN;
        const x2 = (tile.seEasting - sheet.minE) * pxPerME;
        const y2 = (sheet.maxN - tile.seNorthing) * pxPerMN;
        const tw = Math.max(1, x2 - x1);
        const th = Math.max(1, y2 - y1);
        ctx.drawImage(img, x1, y1, tw + 0.9, th + 0.9);
      } catch {
        // ignora tile corrompido isolado
      }
    }

    ctx.fillStyle = 'rgba(15, 23, 42, 0.10)';
    ctx.fillRect(0, 0, cw, ch);

    return canvas.toDataURL('image/jpeg', 0.88);
  } catch {
    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

// ============================================================================
// 3. Opacidade Segura no jsPDF (Grade UTM ultrafina e preenchimentos translúcidos)
// ============================================================================
function setPdfOpacity(doc: jsPDF, opacity: number): boolean {
  try {
    const docAny = doc as unknown as {
      GState?: new (opts: { opacity: number; 'stroke-opacity'?: number }) => unknown;
      setGState?: (gs: unknown) => void;
    };
    if (typeof docAny.setGState === 'function' && typeof docAny.GState === 'function') {
      docAny.setGState(new docAny.GState({ opacity, 'stroke-opacity': opacity }));
      return true;
    }
  } catch {
    // fallback RGB suave
  }
  return false;
}

function drawRoundedBoxFillStrokePdf(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fillRgb: [number, number, number],
  fillOpacity: number,
  strokeRgb: [number, number, number],
  lineWidth: number,
): void {
  const hasAlpha = fillOpacity < 1 ? setPdfOpacity(doc, fillOpacity) : false;
  doc.setFillColor(...fillRgb);
  doc.roundedRect(x, y, w, h, r, r, 'F');
  if (hasAlpha) setPdfOpacity(doc, 1.0);

  doc.setDrawColor(...strokeRgb);
  doc.setLineWidth(lineWidth);
  doc.roundedRect(x, y, w, h, r, r, 'S');
}

function drawRotatedSpanLabelPdf(
  doc: jsPDF,
  cx: number,
  cy: number,
  boxW: number,
  boxH: number,
  text: string,
  fontPt: number,
  angleRad: number,
  fillRgb: [number, number, number],
  fillOpacity: number,
  strokeRgb: [number, number, number],
  withBox = true,
  align: CroquiTextAlign = 'center',
  textColorRgb?: [number, number, number],
): void {
  if (withBox) {
    const hw = boxW / 2;
    const hh = boxH / 2;
    const r = Math.min(0.7, hw * 0.25, hh * 0.35);

    const corners: Array<{ cx: number; cy: number; start: number; end: number }> = [
      { cx: hw - r, cy: -hh + r, start: -Math.PI / 2, end: 0 },
      { cx: hw - r, cy: hh - r, start: 0, end: Math.PI / 2 },
      { cx: -hw + r, cy: hh - r, start: Math.PI / 2, end: Math.PI },
      { cx: -hw + r, cy: -hh + r, start: Math.PI, end: 1.5 * Math.PI },
    ];

    const polyPts: Array<{ x: number; y: number }> = [];
    for (const corner of corners) {
      for (let s = 0; s < 4; s++) {
        const a = corner.start + ((corner.end - corner.start) * s) / 3;
        const lx = corner.cx + Math.cos(a) * r;
        const ly = corner.cy + Math.sin(a) * r;
        polyPts.push(rotPt(cx, cy, lx, ly, angleRad));
      }
    }

    const relDeltas: Array<[number, number]> = [];
    for (let i = 1; i < polyPts.length; i++) {
      relDeltas.push([
        polyPts[i].x - polyPts[i - 1].x,
        polyPts[i].y - polyPts[i - 1].y,
      ]);
    }

    const hasAlpha = fillOpacity < 1 ? setPdfOpacity(doc, fillOpacity) : false;
    doc.setFillColor(...fillRgb);
    doc.lines(relDeltas, polyPts[0].x, polyPts[0].y, [1, 1], 'F', true);
    if (hasAlpha) setPdfOpacity(doc, 1.0);

    doc.setDrawColor(...strokeRgb);
    doc.setLineWidth(0.28);
    doc.lines(relDeltas, polyPts[0].x, polyPts[0].y, [1, 1], 'S', true);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(fontPt);
  const textW = doc.getTextWidth(text);
  const capH = fontPt * 0.352778 * 0.7;
  const padX = 1.4;
  const localX =
    align === 'left'
      ? -boxW / 2 + padX
      : align === 'right'
        ? boxW / 2 - padX - textW
        : -textW / 2;
  const textStart = rotPt(cx, cy, localX, capH / 2, angleRad);
  const pdfAngleDeg = -((angleRad * 180) / Math.PI);

  if (!withBox) {
    // Leve contorno/halo de contraste para leitura sobre satélite sem caixa pesada
    const haloOffsets: Array<[number, number]> = [
      [-0.2, 0],
      [0.2, 0],
      [0, -0.2],
      [0, 0.2],
    ];
    doc.setTextColor(...fillRgb);
    for (const [hx, hy] of haloOffsets) {
      doc.text(text, textStart.x + hx, textStart.y + hy, { angle: pdfAngleDeg });
    }
  }

  doc.setTextColor(...(textColorRgb ?? strokeRgb));
  doc.text(text, textStart.x, textStart.y, { angle: pdfAngleDeg });
}

function drawRotatedMultiLineBoxPdf(
  doc: jsPDF,
  cx: number,
  cy: number,
  boxW: number,
  boxH: number,
  padX: number,
  padY: number,
  lineStep: number,
  lines: Array<{
    text: string;
    fontPt: number;
    bold: boolean;
    colorRgb: [number, number, number];
  }>,
  rotationDeg: number,
  align: CroquiTextAlign,
  fillRgb: [number, number, number],
  fillOpacity: number,
  strokeRgb: [number, number, number],
  strokeWidth = 0.28,
): void {
  const angleRad = (rotationDeg * Math.PI) / 180;
  if (Math.abs(rotationDeg) < 0.05) {
    const x = cx - boxW / 2;
    const y = cy - boxH / 2;
    drawRoundedBoxFillStrokePdf(
      doc,
      x,
      y,
      boxW,
      boxH,
      0.65,
      fillRgb,
      fillOpacity,
      strokeRgb,
      strokeWidth,
    );
    lines.forEach((ln, li) => {
      doc.setFont('helvetica', ln.bold ? 'bold' : 'normal');
      doc.setFontSize(ln.fontPt);
      doc.setTextColor(...ln.colorRgb);
      const tw = doc.getTextWidth(ln.text);
      const tx =
        align === 'center'
          ? x + (boxW - tw) / 2
          : align === 'right'
            ? x + boxW - padX - tw
            : x + padX;
      doc.text(ln.text, tx, y + padY + 1.85 + li * lineStep);
    });
    return;
  }

  const hw = boxW / 2;
  const hh = boxH / 2;
  const r = Math.min(0.65, hw * 0.25, hh * 0.35);
  const corners: Array<{ cx: number; cy: number; start: number; end: number }> = [
    { cx: hw - r, cy: -hh + r, start: -Math.PI / 2, end: 0 },
    { cx: hw - r, cy: hh - r, start: 0, end: Math.PI / 2 },
    { cx: -hw + r, cy: hh - r, start: Math.PI / 2, end: Math.PI },
    { cx: -hw + r, cy: -hh + r, start: Math.PI, end: 1.5 * Math.PI },
  ];
  const polyPts: Array<{ x: number; y: number }> = [];
  for (const corner of corners) {
    for (let s = 0; s < 4; s++) {
      const a = corner.start + ((corner.end - corner.start) * s) / 3;
      polyPts.push(rotPt(cx, cy, corner.cx + Math.cos(a) * r, corner.cy + Math.sin(a) * r, angleRad));
    }
  }
  const relDeltas: Array<[number, number]> = [];
  for (let i = 1; i < polyPts.length; i++) {
    relDeltas.push([polyPts[i].x - polyPts[i - 1].x, polyPts[i].y - polyPts[i - 1].y]);
  }
  const hasAlpha = fillOpacity < 1 ? setPdfOpacity(doc, fillOpacity) : false;
  doc.setFillColor(...fillRgb);
  doc.lines(relDeltas, polyPts[0].x, polyPts[0].y, [1, 1], 'F', true);
  if (hasAlpha) setPdfOpacity(doc, 1.0);
  doc.setDrawColor(...strokeRgb);
  doc.setLineWidth(strokeWidth);
  doc.lines(relDeltas, polyPts[0].x, polyPts[0].y, [1, 1], 'S', true);

  const pdfAngleDeg = -rotationDeg;
  lines.forEach((ln, li) => {
    doc.setFont('helvetica', ln.bold ? 'bold' : 'normal');
    doc.setFontSize(ln.fontPt);
    doc.setTextColor(...ln.colorRgb);
    const tw = doc.getTextWidth(ln.text);
    const localX =
      align === 'center'
        ? -tw / 2
        : align === 'right'
          ? hw - padX - tw
          : -hw + padX;
    const localY = -hh + padY + 1.85 + li * lineStep;
    const p = rotPt(cx, cy, localX, localY, angleRad);
    doc.text(ln.text, p.x, p.y, { angle: pdfAngleDeg });
  });
}

// ============================================================================
// 4. Desenho Vetorial Completo dos Equipamentos Elétricos/Mecânicos no PDF
// ============================================================================
function drawSwitchSymbolPdf(
  doc: jsPDF,
  cx: number,
  cy: number,
  swType: SwitchType,
  angleDeg: number,
  ratingLabel: string,
  rgb: [number, number, number],
  boxFill: [number, number, number],
  radialOffsetMm = 0,
): void {
  const rad = (angleDeg * Math.PI) / 180;
  const pStem0 = rotPt(cx, cy, 1.6, 0, rad);
  const pTerm1 = rotPt(cx, cy, 2.7 + radialOffsetMm, 0, rad);
  const pTerm2 = rotPt(cx, cy, 4.7 + radialOffsetMm, 0, rad);
  const pBladeTip = rotPt(cx, cy, 4.9 + radialOffsetMm, -1.65, rad);
  const pExt = rotPt(cx, cy, 5.5 + radialOffsetMm, 0, rad);

  doc.setDrawColor(...rgb);
  doc.setFillColor(...boxFill);
  doc.setLineWidth(0.32);
  doc.line(pStem0.x, pStem0.y, pTerm1.x, pTerm1.y);
  doc.line(pTerm2.x, pTerm2.y, pExt.x, pExt.y);
  doc.circle(pTerm1.x, pTerm1.y, 0.45, 'FD');
  doc.circle(pTerm2.x, pTerm2.y, 0.45, 'FD');
  doc.setLineWidth(0.38);
  doc.line(pTerm1.x, pTerm1.y, pBladeTip.x, pBladeTip.y);

  if (swType === 'CHAVE_FUSIVEL') {
    const f1 = rotPt(cx, cy, 3.25 + radialOffsetMm, -0.95, rad);
    const f2 = rotPt(cx, cy, 4.35 + radialOffsetMm, -1.75, rad);
    doc.setLineWidth(0.55);
    doc.line(f1.x, f1.y, f2.x, f2.y);
  } else if (swType === 'CHAVE_CAMARA_EXTINCAO') {
    doc.setLineWidth(0.28);
    doc.circle(pBladeTip.x, pBladeTip.y, 0.55, 'FD');
  }

  const pTxt = rotPt(cx, cy, 4.2 + radialOffsetMm, -2.85, rad);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.8);
  doc.setTextColor(...rgb);
  doc.text(ratingLabel, pTxt.x, pTxt.y, { align: 'center' });
}

function drawDeadEndArrowPdf(
  doc: jsPDF,
  cx: number,
  cy: number,
  angleDeg: number,
  rgb: [number, number, number],
): void {
  const rad = (angleDeg * Math.PI) / 180;
  const apex = rotPt(cx, cy, 1.85, 0, rad);
  const w1 = rotPt(cx, cy, 3.35, -0.95, rad);
  const w2 = rotPt(cx, cy, 3.35, 0.95, rad);
  const tail = rotPt(cx, cy, 4.55, 0, rad);

  doc.setFillColor(...rgb);
  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.35);
  doc.triangle(apex.x, apex.y, w1.x, w1.y, w2.x, w2.y, 'F');
  doc.line(apex.x, apex.y, tail.x, tail.y);
}

function drawBtSectioningPdf(
  doc: jsPDF,
  cx: number,
  cy: number,
  angleDeg: number,
  labelText: string | undefined,
  rgb: [number, number, number],
  radialOffsetMm = 0,
): void {
  const rad = (angleDeg * Math.PI) / 180;
  const s0 = rotPt(cx, cy, 1.6, 0, rad);
  const s1 = rotPt(cx, cy, 2.25 + radialOffsetMm, 0, rad);
  const b1a = rotPt(cx, cy, 2.25 + radialOffsetMm, -1.25, rad);
  const b1b = rotPt(cx, cy, 2.25 + radialOffsetMm, 1.25, rad);
  const b2a = rotPt(cx, cy, 2.95 + radialOffsetMm, -1.25, rad);
  const b2b = rotPt(cx, cy, 2.95 + radialOffsetMm, 1.25, rad);
  const s2 = rotPt(cx, cy, 2.95 + radialOffsetMm, 0, rad);
  const s3 = rotPt(cx, cy, 3.85 + radialOffsetMm, 0, rad);

  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.38);
  doc.line(s0.x, s0.y, s1.x, s1.y);
  doc.line(b1a.x, b1a.y, b1b.x, b1b.y);
  doc.line(b2a.x, b2a.y, b2b.x, b2b.y);
  doc.line(s2.x, s2.y, s3.x, s3.y);

  if (labelText && labelText !== 'NONE') {
    const pTxt = rotPt(cx, cy, 4.6 + radialOffsetMm, -1.6, rad);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.8);
    doc.setTextColor(...rgb);
    doc.text(labelText, pTxt.x, pTxt.y, { align: 'center' });
  }
}

function drawGuyWirePdf(
  doc: jsPDF,
  cx: number,
  cy: number,
  guyType: string,
  angleDeg: number,
  lengthScale: number,
  rgb: [number, number, number],
  status?: PoleStatus,
  symbolScale = 1,
  poleEdgeMm?: number,
): void {
  const rad = (angleDeg * Math.PI) / 180;
  const sc = Math.max(0.75, Math.min(1.5, lengthScale)) * Math.max(0.5, Math.min(2.5, symbolScale));
  const rStart = poleEdgeMm ?? 1.95 * Math.max(0.5, Math.min(2.5, symbolScale));
  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.34);

  if (guyType === 'SUBSOLO_PASSEIO') {
    const p0 = rotPt(cx, cy, rStart, 0, rad);
    const p1 = rotPt(cx, cy, 4.2 * sc, 0, rad);
    const u1 = rotPt(cx, cy, 5.2 * sc, -1.1 * sc, rad);
    const u2 = rotPt(cx, cy, 4.2 * sc, -1.1 * sc, rad);
    const u3 = rotPt(cx, cy, 4.2 * sc, 1.1 * sc, rad);
    const u4 = rotPt(cx, cy, 5.2 * sc, 1.1 * sc, rad);
    doc.line(p0.x, p0.y, p1.x, p1.y);
    doc.line(u1.x, u1.y, u2.x, u2.y);
    doc.line(u2.x, u2.y, u3.x, u3.y);
    doc.line(u3.x, u3.y, u4.x, u4.y);
    if (status === 'IMPLANTAR') {
      const cc = rotPt(cx, cy, 4.6 * sc, 0, rad);
      doc.setLineWidth(0.26);
      doc.circle(cc.x, cc.y, 1.25 * sc, 'S');
    } else if (status === 'RETIRAR') {
      const xa = rotPt(cx, cy, 3.6 * sc, -1.0 * sc, rad);
      const xb = rotPt(cx, cy, 5.2 * sc, 1.0 * sc, rad);
      const xc = rotPt(cx, cy, 5.2 * sc, -1.0 * sc, rad);
      const xd = rotPt(cx, cy, 3.6 * sc, 1.0 * sc, rad);
      doc.setDrawColor(34, 197, 94);
      doc.line(xa.x, xa.y, xb.x, xb.y);
      doc.line(xc.x, xc.y, xd.x, xd.y);
    }
    return;
  }

  // Estai de Âncora / Solo: Haste terminando em "Y" padrão CEMIG CAD
  const p0 = rotPt(cx, cy, rStart, 0, rad);
  const pYBase = rotPt(cx, cy, 4.2 * sc, 0, rad);
  const pYTop = rotPt(cx, cy, 5.25 * sc, -1.05 * sc, rad);
  const pYBot = rotPt(cx, cy, 5.25 * sc, 1.05 * sc, rad);
  doc.line(p0.x, p0.y, pYBase.x, pYBase.y);
  doc.line(pYBase.x, pYBase.y, pYTop.x, pYTop.y);
  doc.line(pYBase.x, pYBase.y, pYBot.x, pYBot.y);

  if (status === 'IMPLANTAR') {
    const cc = rotPt(cx, cy, 4.65 * sc, 0, rad);
    doc.setLineWidth(0.26);
    doc.circle(cc.x, cc.y, 1.25 * sc, 'S');
  } else if (status === 'RETIRAR') {
    const xa = rotPt(cx, cy, 3.6 * sc, -1.0 * sc, rad);
    const xb = rotPt(cx, cy, 5.3 * sc, 1.0 * sc, rad);
    const xc = rotPt(cx, cy, 5.3 * sc, -1.0 * sc, rad);
    const xd = rotPt(cx, cy, 3.6 * sc, 1.0 * sc, rad);
    doc.setDrawColor(34, 197, 94);
    doc.line(xa.x, xa.y, xb.x, xb.y);
    doc.line(xc.x, xc.y, xd.x, xd.y);
  }
}

function drawStandaloneGroundingPdf(
  doc: jsPDF,
  cx: number,
  cy: number,
  angleDeg: number,
  rgb: [number, number, number],
  poleEdgeMm: number,
  symbolScale: number,
  status: PoleStatus | undefined,
  label: string,
): void {
  const sc = Math.max(0.5, Math.min(2.5, symbolScale));
  const rad = (angleDeg * Math.PI) / 180;
  const gStart = rotPt(cx, cy, poleEdgeMm, 0, rad);
  const gStemEnd = rotPt(cx, cy, poleEdgeMm + 3.2 * sc, 0, rad);
  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.28);
  doc.line(gStart.x, gStart.y, gStemEnd.x, gStemEnd.y);
  for (const [dx, hw] of [
    [3.2 * sc, 1.05 * sc],
    [3.75 * sc, 0.72 * sc],
    [4.3 * sc, 0.36 * sc],
  ] as const) {
    const ga = rotPt(cx, cy, poleEdgeMm + dx, -hw, rad);
    const gb = rotPt(cx, cy, poleEdgeMm + dx, hw, rad);
    doc.line(ga.x, ga.y, gb.x, gb.y);
  }
  if (status === 'RETIRAR') {
    const x1 = rotPt(cx, cy, poleEdgeMm + 2.8 * sc, -1.0 * sc, rad);
    const x2 = rotPt(cx, cy, poleEdgeMm + 4.6 * sc, 1.0 * sc, rad);
    const x3 = rotPt(cx, cy, poleEdgeMm + 4.6 * sc, -1.0 * sc, rad);
    const x4 = rotPt(cx, cy, poleEdgeMm + 2.8 * sc, 1.0 * sc, rad);
    doc.setDrawColor(34, 197, 94);
    doc.line(x1.x, x1.y, x2.x, x2.y);
    doc.line(x3.x, x3.y, x4.x, x4.y);
  }
  const pLbl = rotPt(cx, cy, poleEdgeMm + 5.7 * sc, 0, rad);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.1);
  doc.setTextColor(...rgb);
  doc.text(label, pLbl.x, pLbl.y + 0.5, { align: 'center' });
}

function drawAxialTrafoGroundingMtPdf(
  doc: jsPDF,
  cx: number,
  cy: number,
  hasTrafo: boolean,
  hasArresterMt: boolean,
  hasGroundingMt: boolean,
  hasGroundingBt: boolean,
  isSolidImplantar: boolean,
  trafoTag: string,
  trafoAxisDeg: number,
  rgb: [number, number, number],
  boxFill: [number, number, number],
  transformerCategory?: 'NORMAL' | 'EXCLUSIVO' | 'CHAVE_DESLOCADA',
  transformerOwnership?: 'CEMIG' | 'PARTICULAR',
  status?: PoleStatus,
  symbolScale = 1,
  poleEdgeMm?: number,
  stemExtraOffsetMm = 0,
): void {
  if (!hasTrafo && !hasArresterMt && !hasGroundingMt && !hasGroundingBt) return;

  const sc = Math.max(0.5, Math.min(2.5, symbolScale));
  const rad = (trafoAxisDeg * Math.PI) / 180;
  const stemStart = poleEdgeMm ?? 1.95 * sc;
  const stemEnd = (hasTrafo ? 7.4 : 4.8) * sc + stemExtraOffsetMm;
  const isImplantar = status ? status === 'IMPLANTAR' : isSolidImplantar;
  const isRetirar = status === 'RETIRAR';
  const visual = resolveTransformerVisualMode({
    transformerCategory,
    transformerOwnership,
  });

  const drawXAt = (lx: number, ly: number, sz: number, deg: number): void => {
    const r = (deg * Math.PI) / 180;
    const p1 = rotPt(cx, cy, lx - sz, ly - sz, r);
    const p2 = rotPt(cx, cy, lx + sz, ly + sz, r);
    const p3 = rotPt(cx, cy, lx + sz, ly - sz, r);
    const p4 = rotPt(cx, cy, lx - sz, ly + sz, r);
    doc.setDrawColor(34, 197, 94);
    doc.setLineWidth(0.28);
    doc.line(p1.x, p1.y, p2.x, p2.y);
    doc.line(p3.x, p3.y, p4.x, p4.y);
    doc.setDrawColor(...rgb);
  };

  const drawCapsuleAround = (lx: number, ly: number, rx: number, ry: number, deg: number): void => {
    const r = (deg * Math.PI) / 180;
    const pts: Array<{ x: number; y: number }> = [];
    const steps = 12;
    for (let i = 0; i < steps; i++) {
      const a = (i * 2 * Math.PI) / steps;
      pts.push(rotPt(cx, cy, lx + Math.cos(a) * rx, ly + Math.sin(a) * ry, r));
    }
    doc.setDrawColor(...rgb);
    doc.setLineWidth(0.24);
    for (let i = 0; i < steps; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % steps];
      doc.line(a.x, a.y, b.x, b.y);
    }
  };

  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.35);

  // Haste Central do Transformador (somente se houver trafo)
  if (hasTrafo) {
    const s0 = rotPt(cx, cy, stemStart, 0, rad);
    const s1 = rotPt(cx, cy, stemEnd, 0, rad);
    doc.line(s0.x, s0.y, s1.x, s1.y);

    const vTip = rotPt(cx, cy, stemEnd, 0, rad);
    const vB1 = rotPt(cx, cy, stemEnd + 3.0 * sc, -1.85 * sc, rad);
    const vB2 = rotPt(cx, cy, stemEnd + 3.0 * sc, 1.85 * sc, rad);
    doc.setDrawColor(...rgb);
    doc.setLineWidth(0.38);

    if (visual.isExclusive) {
      // Exclusivo / Particular: preenchido sólido + contorno interno branco
      doc.setFillColor(...rgb);
      doc.triangle(vTip.x, vTip.y, vB1.x, vB1.y, vB2.x, vB2.y, 'FD');
      const iTip = rotPt(cx, cy, stemEnd + 0.85 * sc, 0, rad);
      const iB1 = rotPt(cx, cy, stemEnd + 2.55 * sc, -1.1 * sc, rad);
      const iB2 = rotPt(cx, cy, stemEnd + 2.55 * sc, 1.1 * sc, rad);
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(0.2);
      doc.triangle(iTip.x, iTip.y, iB1.x, iB1.y, iB2.x, iB2.y, 'S');
      doc.setDrawColor(...rgb);
    } else {
      // Normal: triângulo vazado limpo (sem preenchimento pesado)
      doc.setFillColor(...boxFill);
      doc.triangle(vTip.x, vTip.y, vB1.x, vB1.y, vB2.x, vB2.y, 'S');
    }

    if (visual.isChaveDeslocada) {
      const cd1 = rotPt(cx, cy, stemEnd - 0.3 * sc, 2.55 * sc, rad);
      const cd2 = rotPt(cx, cy, stemEnd + 3.3 * sc, 2.55 * sc, rad);
      const cdTip = rotPt(cx, cy, stemEnd + 3.9 * sc, 1.75 * sc, rad);
      doc.setDrawColor(...rgb);
      doc.setLineWidth(0.32);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([0.7, 0.55], 0);
      }
      doc.line(cd1.x, cd1.y, cd2.x, cd2.y);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }
      doc.line(cd2.x, cd2.y, cdTip.x, cdTip.y);
    }

    if (isRetirar) {
      drawXAt(stemEnd + 1.5 * sc, 0, 1.55 * sc, trafoAxisDeg);
    }

    if (trafoTag) {
      const pTag = rotPt(cx, cy, stemEnd + 5.6 * sc, 0, rad);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.0);
      doc.setTextColor(...rgb);
      if (isImplantar) {
        const tw = Math.max(8, doc.getTextWidth(trafoTag) + 2.4);
        doc.setFillColor(...boxFill);
        doc.setDrawColor(...rgb);
        doc.setLineWidth(0.24);
        doc.roundedRect(pTag.x - tw / 2, pTag.y - 1.55, tw, 3.1, 1.5, 1.5, 'FD');
      }
      doc.text(trafoTag, pTag.x, pTag.y + 0.65, { align: 'center' });
      if (isRetirar) {
        const tw = Math.max(8, doc.getTextWidth(trafoTag) + 1.5);
        doc.setDrawColor(34, 197, 94);
        doc.setLineWidth(0.28);
        doc.line(pTag.x - tw / 2, pTag.y - 1.1, pTag.x + tw / 2, pTag.y + 1.1);
        doc.line(pTag.x + tw / 2, pTag.y - 1.1, pTag.x - tw / 2, pTag.y + 1.1);
      }
    }
  }

  // Para-raios MT (somente quando marcado manualmente)
  if (hasArresterMt) {
    const prDeg = trafoAxisDeg + (hasTrafo ? 22 : 0);
    const rRad = (prDeg * Math.PI) / 180;
    const r0 = rotPt(cx, cy, stemStart, 0, rRad);
    const rEnd = rotPt(cx, cy, 4.8 * sc, 0, rRad);
    doc.setDrawColor(...rgb);
    doc.setLineWidth(0.28);
    doc.line(r0.x, r0.y, rEnd.x, rEnd.y);
    for (const px of [3.5 * sc, 4.15 * sc, 4.8 * sc]) {
      const pa = rotPt(cx, cy, px, -0.85 * sc, rRad);
      const pb = rotPt(cx, cy, px, 0.85 * sc, rRad);
      doc.line(pa.x, pa.y, pb.x, pb.y);
    }
    if (isImplantar) {
      drawCapsuleAround(4.15 * sc, 0, 1.35 * sc, 1.25 * sc, prDeg);
    } else if (isRetirar) {
      drawXAt(4.15 * sc, 0, 1.05 * sc, prDeg);
    }
    const pPrTxt = rotPt(cx, cy, 6.2 * sc, 0, rRad);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.1);
    doc.setTextColor(...rgb);
    doc.text('PR-MT', pPrTxt.x, pPrTxt.y + 0.5, { align: 'center' });
  }

  // Aterramento MT e BT manuais (modo lado a lado)
  const bothHere = hasGroundingMt && hasGroundingBt;
  if (hasGroundingMt) {
    const mtDeg = hasTrafo
      ? hasArresterMt
        ? trafoAxisDeg - 24
        : trafoAxisDeg + 22
      : hasArresterMt
        ? trafoAxisDeg + 24
        : trafoAxisDeg;
    drawStandaloneGroundingPdf(doc, cx, cy, mtDeg, rgb, stemStart, sc, status, 'AT-MT');
  }
  if (hasGroundingBt) {
    const btDeg = bothHere
      ? hasTrafo
        ? hasArresterMt
          ? trafoAxisDeg + 44
          : trafoAxisDeg + 40
        : hasArresterMt
          ? trafoAxisDeg - 24
          : trafoAxisDeg + 22
      : hasTrafo
        ? hasArresterMt
          ? trafoAxisDeg - 24
          : trafoAxisDeg + 22
        : hasArresterMt
          ? trafoAxisDeg + 24
          : trafoAxisDeg;
    drawStandaloneGroundingPdf(doc, cx, cy, btDeg, rgb, stemStart, sc, status, 'AT-BT');
  }
}

function drawPrBtSymbolPdf(
  doc: jsPDF,
  cx: number,
  cy: number,
  angleDeg: number,
  rgb: [number, number, number],
  poleEdgeMm = 1.95,
  symbolScale = 1,
): void {
  const sc = Math.max(0.5, Math.min(2.5, symbolScale));
  const rad = (angleDeg * Math.PI) / 180;
  doc.setDrawColor(...rgb);
  doc.setLineWidth(0.28);
  const p0 = rotPt(cx, cy, poleEdgeMm, 0, rad);
  const p1 = rotPt(cx, cy, poleEdgeMm + 1.1 * sc, 0, rad);
  doc.line(p0.x, p0.y, p1.x, p1.y);
  const zPts = [
    p1,
    rotPt(cx, cy, poleEdgeMm + 1.45 * sc, -0.5 * sc, rad),
    rotPt(cx, cy, poleEdgeMm + 1.85 * sc, 0.5 * sc, rad),
    rotPt(cx, cy, poleEdgeMm + 2.25 * sc, -0.5 * sc, rad),
    rotPt(cx, cy, poleEdgeMm + 2.6 * sc, 0, rad),
    rotPt(cx, cy, poleEdgeMm + 3.1 * sc, 0, rad),
  ];
  for (let i = 0; i < zPts.length - 1; i++) {
    doc.line(zPts[i].x, zPts[i].y, zPts[i + 1].x, zPts[i + 1].y);
  }
  for (const [d, hw] of [
    [poleEdgeMm + 3.1 * sc, 1.05 * sc],
    [poleEdgeMm + 3.6 * sc, 0.68 * sc],
    [poleEdgeMm + 4.1 * sc, 0.34 * sc],
  ] as const) {
    const ba = rotPt(cx, cy, d, -hw, rad);
    const bb = rotPt(cx, cy, d, hw, rad);
    doc.line(ba.x, ba.y, bb.x, bb.y);
  }
  const pLbl = rotPt(cx, cy, poleEdgeMm + 5.5 * sc, 0, rad);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.7);
  doc.setTextColor(...rgb);
  doc.text('PR-BT', pLbl.x, pLbl.y + 0.6, { align: 'center' });
}

function drawTreeSymbolPdf(doc: jsPDF, cx: number, cy: number): void {
  doc.setFillColor(34, 197, 94);
  doc.setDrawColor(21, 128, 61);
  doc.setLineWidth(0.28);
  const lobes = [
    [0, -1.1],
    [1.05, -0.35],
    [0.65, 0.9],
    [-0.65, 0.9],
    [-1.05, -0.35],
  ];
  for (const [dx, dy] of lobes) {
    doc.circle(cx + dx, cy + dy, 1.05, 'FD');
  }
  doc.setFillColor(22, 163, 74);
  doc.circle(cx, cy, 0.55, 'F');
}

function resolveCemigPoleStatusRgb(status: PoleStatus): [number, number, number] {
  switch (status) {
    case 'IMPLANTAR':
      return [239, 68, 68];
    case 'EXISTENTE':
      return [37, 99, 235];
    case 'RETIRAR':
      return [34, 197, 94];
    case 'DESLOCAR':
      return [245, 158, 11];
  }
}

/**
 * Desenha o símbolo técnico do poste em vetor puro respeitando o PoleType
 * (`DUPLO_T`, `MADEIRA`, `CIRCULAR`, `ACO`, `ORNAMENTAL`, `PADRAO_ENTRADA`,
 * `CAIXA_PASSAGEM`) em todos os status CEMIG (`IMPLANTAR`, `EXISTENTE`,
 * `RETIRAR`, `DESLOCAR`), sem sobrepor bolinha vermelha nem selo numérico solto.
 */
export function drawPoleSymbolPdf(
  doc: jsPDF,
  cx: number,
  cy: number,
  poleType: PoleType,
  status: PoleStatus,
  rotRad: number,
  isSatMode: boolean,
  boxFill: [number, number, number],
  options?: {
    isConcreted?: boolean;
    ipSupportType?: IpSupportType;
    symbolScale?: number;
  },
): void {
  const sc = Math.max(0.5, Math.min(2.5, options?.symbolScale ?? 1));
  const statusRgb = resolveCemigPoleStatusRgb(status);
  const contrastRgb: [number, number, number] = isSatMode
    ? [255, 255, 255]
    : [15, 23, 42];

  const drawRetirarCross = (rx = 1.9 * sc, ry = 1.9 * sc, angleRad = 0): void => {
    const p1a = rotPt(cx, cy, -rx, -ry, angleRad);
    const p1b = rotPt(cx, cy, rx, ry, angleRad);
    const p2a = rotPt(cx, cy, rx, -ry, angleRad);
    const p2b = rotPt(cx, cy, -rx, ry, angleRad);
    doc.setDrawColor(...statusRgb);
    doc.setLineWidth(0.38);
    doc.line(p1a.x, p1a.y, p1b.x, p1b.y);
    doc.line(p2a.x, p2a.y, p2b.x, p2b.y);
  };

  const drawHalfFilledCirclePdf = (r: number, fillRgb: [number, number, number]): void => {
    const segs = 14;
    const pts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i <= segs; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / segs;
      pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    const deltas: Array<[number, number]> = [];
    for (let i = 1; i < pts.length; i++) {
      deltas.push([pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y]);
    }
    doc.setFillColor(...fillRgb);
    doc.lines(deltas, pts[0].x, pts[0].y, [1, 1], 'F', true);
  };

  const drawDisplaceArrow = (): void => {
    const ax = Math.cos(rotRad) * 4.4 * sc;
    const ay = Math.sin(rotRad) * 4.4 * sc;
    doc.setDrawColor(...statusRgb);
    doc.setLineWidth(0.48);
    doc.line(cx - ax * 0.35, cy - ay * 0.35, cx + ax, cy + ay);
    const tipX = cx + ax;
    const tipY = cy + ay;
    const backAng1 = rotRad + Math.PI * 0.82;
    const backAng2 = rotRad - Math.PI * 0.82;
    doc.setFillColor(...statusRgb);
    doc.triangle(
      tipX,
      tipY,
      tipX + Math.cos(backAng1) * 1.5 * sc,
      tipY + Math.sin(backAng1) * 1.5 * sc,
      tipX + Math.cos(backAng2) * 1.5 * sc,
      tipY + Math.sin(backAng2) * 1.5 * sc,
      'F',
    );
  };

  if (poleType === 'PONTO_TOPOGRAFICO') {
    const markerRgb: [number, number, number] = isSatMode
      ? [245, 158, 11]
      : [71, 85, 105];
    doc.setDrawColor(...markerRgb);
    doc.setLineWidth(0.32);
    doc.line(cx - 1.4 * sc, cy, cx + 1.4 * sc, cy);
    doc.line(cx, cy - 1.4 * sc, cx, cy + 1.4 * sc);
    const triTop = { x: cx, y: cy - 1.05 * sc };
    const triBl = { x: cx - 0.9 * sc, y: cy + 0.72 * sc };
    const triBr = { x: cx + 0.9 * sc, y: cy + 0.72 * sc };
    doc.setFillColor(...boxFill);
    doc.triangle(triTop.x, triTop.y, triBl.x, triBl.y, triBr.x, triBr.y, 'FD');
    return;
  }

  // Concretagem (anel radial dentado ao redor do poste) e Pétalas IP (`S1`–`S4` / chicotes)
  const drawConcretingAndIpAfterPole = (baseRadiusMm: number): void => {
    let curEdgeR = baseRadiusMm;
    if (options?.isConcreted) {
      const rInC = baseRadiusMm + 0.35 * sc;
      const rOutC = baseRadiusMm + 0.85 * sc;
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.24);
      doc.circle(cx, cy, rOutC, 'S');
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        doc.line(
          cx + Math.cos(a) * rInC,
          cy + Math.sin(a) * rInC,
          cx + Math.cos(a) * rOutC,
          cy + Math.sin(a) * rOutC,
        );
      }
      if (status === 'RETIRAR') {
        drawRetirarCross(rOutC + 0.25, rOutC + 0.25);
      }
      curEdgeR = rOutC + 0.2 * sc;
    }

    const petalAngles = computeIpPetalAngles(options?.ipSupportType);
    if (petalAngles.length > 0) {
      const rNear = curEdgeR + 0.35 * sc;
      const rFar = rNear + 1.35 * sc;
      const rotDeg = (rotRad * 180) / Math.PI;
      doc.setDrawColor(...statusRgb);
      doc.setFillColor(...boxFill);
      doc.setLineWidth(0.28);
      for (const relAng of petalAngles) {
        const aRad = ((rotDeg + relAng) * Math.PI) / 180;
        const n1 = rotPt(cx, cy, rNear, -0.42 * sc, aRad);
        const f1 = rotPt(cx, cy, rFar, -0.78 * sc, aRad);
        const f2 = rotPt(cx, cy, rFar, 0.78 * sc, aRad);
        const n2 = rotPt(cx, cy, rNear, 0.42 * sc, aRad);
        doc.lines(
          [
            [f1.x - n1.x, f1.y - n1.y],
            [f2.x - f1.x, f2.y - f1.y],
            [n2.x - f2.x, n2.y - f2.y],
          ],
          n1.x,
          n1.y,
          [1, 1],
          'FD',
          true,
        );
        doc.line(cx + Math.cos(aRad) * curEdgeR, cy + Math.sin(aRad) * curEdgeR, (n1.x + n2.x) / 2, (n1.y + n2.y) / 2);
        if (status === 'RETIRAR') {
          doc.setDrawColor(34, 197, 94);
          doc.setLineWidth(0.28);
          doc.line(n1.x, n1.y, f2.x, f2.y);
          doc.line(f1.x, f1.y, n2.x, n2.y);
          doc.setDrawColor(...statusRgb);
        }
      }
    }
  };

  if (poleType === 'DUPLO_T') {
    const hw = 1.6 * sc;
    const hh = 0.9 * sc;
    const corners = [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ].map(([px, py]) => rotPt(cx, cy, px, py, rotRad));
    const dtDeltas: Array<[number, number]> = [
      [corners[1].x - corners[0].x, corners[1].y - corners[0].y],
      [corners[2].x - corners[1].x, corners[2].y - corners[1].y],
      [corners[3].x - corners[2].x, corners[3].y - corners[2].y],
    ];

    if (status === 'IMPLANTAR') {
      if (isSatMode) {
        doc.setDrawColor(...contrastRgb);
        doc.setLineWidth(0.62);
        doc.lines(dtDeltas, corners[0].x, corners[0].y, [1, 1], 'S', true);
      }
      // Contorno + metade preenchida sólida padrão CAD CEMIG
      doc.setFillColor(...boxFill);
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.36);
      doc.lines(dtDeltas, corners[0].x, corners[0].y, [1, 1], 'FD', true);
      const halfCorners = [
        [-hw, -hh],
        [0, -hh],
        [0, hh],
        [-hw, hh],
      ].map(([px, py]) => rotPt(cx, cy, px, py, rotRad));
      doc.setFillColor(...statusRgb);
      doc.lines(
        [
          [halfCorners[1].x - halfCorners[0].x, halfCorners[1].y - halfCorners[0].y],
          [halfCorners[2].x - halfCorners[1].x, halfCorners[2].y - halfCorners[1].y],
          [halfCorners[3].x - halfCorners[2].x, halfCorners[3].y - halfCorners[2].y],
        ],
        halfCorners[0].x,
        halfCorners[0].y,
        [1, 1],
        'F',
        true,
      );
    } else if (status === 'RETIRAR') {
      doc.setFillColor(...boxFill);
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.38);
      doc.lines(dtDeltas, corners[0].x, corners[0].y, [1, 1], 'FD', true);
      drawRetirarCross(hw + 0.35 * sc, hh + 0.35 * sc, rotRad);
    } else if (status === 'DESLOCAR') {
      doc.setFillColor(...boxFill);
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.4);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([1.0, 0.7], 0);
      }
      doc.lines(dtDeltas, corners[0].x, corners[0].y, [1, 1], 'FD', true);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }
      drawDisplaceArrow();
    } else {
      doc.setFillColor(...boxFill);
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.4);
      doc.lines(dtDeltas, corners[0].x, corners[0].y, [1, 1], 'FD', true);
    }
    drawConcretingAndIpAfterPole(Math.hypot(hw, hh));
    return;
  }

  if (poleType === 'MADEIRA') {
    const r = 1.55 * sc;
    if (status === 'IMPLANTAR') {
      doc.setDrawColor(...contrastRgb);
      doc.setLineWidth(0.58);
      doc.circle(cx, cy, r, 'S');
      doc.setFillColor(...boxFill);
      doc.circle(cx, cy, r, 'F');
      drawHalfFilledCirclePdf(r, statusRgb);
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.36);
      doc.circle(cx, cy, r, 'S');
    } else if (status === 'RETIRAR') {
      doc.setFillColor(...boxFill);
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.38);
      doc.circle(cx, cy, r, 'FD');
      drawRetirarCross(1.85 * sc, 1.85 * sc);
    } else if (status === 'DESLOCAR') {
      doc.setFillColor(...boxFill);
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.4);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([1.0, 0.7], 0);
      }
      doc.circle(cx, cy, r, 'FD');
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }
      drawDisplaceArrow();
    } else {
      doc.setFillColor(...boxFill);
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.4);
      doc.circle(cx, cy, r, 'FD');
    }
    drawConcretingAndIpAfterPole(r);
    return;
  }

  if (poleType === 'ACO') {
    const typeRgb = statusRgb;
    const r = 1.55 * sc;
    if (status === 'IMPLANTAR') {
      doc.setDrawColor(...contrastRgb);
      doc.setLineWidth(0.58);
      doc.circle(cx, cy, r, 'S');
      doc.setFillColor(...boxFill);
      doc.circle(cx, cy, r, 'F');
      doc.setDrawColor(...typeRgb);
      doc.setLineWidth(0.36);
      doc.circle(cx, cy, r, 'S');
      doc.setFillColor(...typeRgb);
      doc.circle(cx, cy, r * 0.52, 'F');
    } else {
      doc.setFillColor(...boxFill);
      doc.setDrawColor(...typeRgb);
      doc.setLineWidth(0.38);
      if (status === 'DESLOCAR' && typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([1.0, 0.7], 0);
      }
      doc.circle(cx, cy, r, 'FD');
      if (status === 'DESLOCAR' && typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }
      doc.setLineWidth(0.28);
      doc.circle(cx, cy, r * 0.5, 'S');
    }
    if (status === 'RETIRAR') {
      const sq = r * 0.52;
      doc.setDrawColor(...typeRgb);
      doc.rect(cx - sq, cy - sq, sq * 2, sq * 2, 'S');
      drawRetirarCross(1.85 * sc, 1.85 * sc);
    } else if (status === 'DESLOCAR') {
      drawDisplaceArrow();
    }
    drawConcretingAndIpAfterPole(r);
    return;
  }

  if (poleType === 'ORNAMENTAL') {
    const typeRgb = statusRgb;
    const r = 1.6 * sc;
    doc.setFillColor(...boxFill);
    doc.setDrawColor(...typeRgb);
    doc.setLineWidth(0.36);
    if (status === 'DESLOCAR' && typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([1.0, 0.7], 0);
    }
    doc.circle(cx, cy, r, 'FD');
    if (status === 'DESLOCAR' && typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([], 0);
    }
    if (status === 'IMPLANTAR') {
      drawHalfFilledCirclePdf(r, typeRgb);
    }
    doc.setDrawColor(...typeRgb);
    doc.setLineWidth(0.32);
    doc.line(cx, cy - r, cx, cy + r);
    if (status === 'RETIRAR') drawRetirarCross(1.85 * sc, 1.85 * sc);
    else if (status === 'DESLOCAR') drawDisplaceArrow();
    drawConcretingAndIpAfterPole(r);
    return;
  }

  if (poleType === 'PADRAO_ENTRADA') {
    const typeRgb: [number, number, number] =
      status === 'EXISTENTE' ? [245, 158, 11] : statusRgb;
    const hw = 1.4 * sc;
    if (status === 'IMPLANTAR') {
      doc.setDrawColor(...contrastRgb);
      doc.setLineWidth(0.56);
      doc.rect(cx - hw, cy - hw, hw * 2, hw * 2, 'S');
      doc.setFillColor(...boxFill);
      doc.rect(cx - hw, cy - hw, hw * 2, hw * 2, 'F');
      const hasAlpha = setPdfOpacity(doc, 0.24);
      doc.setFillColor(...typeRgb);
      doc.rect(cx - hw, cy - hw, hw * 2, hw * 2, 'F');
      if (hasAlpha) setPdfOpacity(doc, 1.0);
      doc.setDrawColor(...typeRgb);
      doc.setLineWidth(0.36);
      doc.rect(cx - hw, cy - hw, hw * 2, hw * 2, 'S');
    } else {
      doc.setFillColor(...boxFill);
      doc.setDrawColor(...typeRgb);
      doc.setLineWidth(0.36);
      if (status === 'DESLOCAR' && typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([1.0, 0.7], 0);
      }
      doc.rect(cx - hw, cy - hw, hw * 2, hw * 2, 'FD');
      if (status === 'DESLOCAR' && typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.2);
    doc.setTextColor(...typeRgb);
    doc.text('QM', cx, cy + 0.55, { align: 'center' });
    if (status === 'RETIRAR') drawRetirarCross(1.75 * sc, 1.75 * sc);
    else if (status === 'DESLOCAR') drawDisplaceArrow();
    return;
  }

  if (poleType === 'CAIXA_PASSAGEM') {
    // Padrão CAD CEMIG: Existente Azul vazado | A Instalar Vermelho diagonal metade preenchida | A Retirar Verde com X
    const hw = 1.45 * sc;
    if (status === 'IMPLANTAR') {
      doc.setDrawColor(...contrastRgb);
      doc.setLineWidth(0.56);
      doc.rect(cx - hw, cy - hw, hw * 2, hw * 2, 'S');
      doc.setFillColor(...boxFill);
      doc.rect(cx - hw, cy - hw, hw * 2, hw * 2, 'F');
      doc.setFillColor(...statusRgb);
      doc.triangle(cx - hw, cy - hw, cx + hw, cy - hw, cx + hw, cy + hw, 'F');
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.36);
      doc.rect(cx - hw, cy - hw, hw * 2, hw * 2, 'S');
      doc.line(cx - hw, cy - hw, cx + hw, cy + hw);
    } else if (status === 'RETIRAR') {
      doc.setFillColor(...boxFill);
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.36);
      doc.rect(cx - hw, cy - hw, hw * 2, hw * 2, 'FD');
      drawRetirarCross(hw + 0.2 * sc, hw + 0.2 * sc);
    } else {
      doc.setFillColor(...boxFill);
      doc.setDrawColor(...statusRgb);
      doc.setLineWidth(0.36);
      if (status === 'DESLOCAR' && typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([1.0, 0.7], 0);
      }
      doc.rect(cx - hw, cy - hw, hw * 2, hw * 2, 'FD');
      if (status === 'DESLOCAR' && typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }
      if (status === 'DESLOCAR') drawDisplaceArrow();
    }
    return;
  }

  // CIRCULAR e demais tipos (METALICO, FIBRA)
  const rOut = 1.65 * sc;
  const rIn = 0.85 * sc;
  if (status === 'IMPLANTAR') {
    doc.setDrawColor(...contrastRgb);
    doc.setLineWidth(0.58);
    doc.circle(cx, cy, rOut, 'S');
    doc.setFillColor(...boxFill);
    doc.circle(cx, cy, rOut, 'F');
    drawHalfFilledCirclePdf(rOut, statusRgb);
    doc.setDrawColor(...statusRgb);
    doc.setLineWidth(0.38);
    doc.circle(cx, cy, rOut, 'S');
    doc.setFillColor(...boxFill);
    doc.circle(cx, cy, rIn, 'FD');
  } else if (status === 'RETIRAR') {
    doc.setFillColor(...boxFill);
    doc.setDrawColor(...statusRgb);
    doc.setLineWidth(0.36);
    doc.circle(cx, cy, rOut, 'FD');
    doc.setLineWidth(0.26);
    doc.circle(cx, cy, rIn, 'S');
    drawRetirarCross(1.9 * sc, 1.9 * sc);
  } else if (status === 'DESLOCAR') {
    doc.setFillColor(...boxFill);
    doc.setDrawColor(...statusRgb);
    doc.setLineWidth(0.38);
    if (typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([1.0, 0.7], 0);
    }
    doc.circle(cx, cy, rOut, 'FD');
    if (typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([], 0);
    }
    doc.setLineWidth(0.26);
    doc.circle(cx, cy, rIn, 'S');
    drawDisplaceArrow();
  } else {
    doc.setFillColor(...boxFill);
    doc.setDrawColor(...statusRgb);
    doc.setLineWidth(0.38);
    doc.circle(cx, cy, rOut, 'FD');
    doc.setLineWidth(0.26);
    doc.circle(cx, cy, rIn, 'S');
  }
  drawConcretingAndIpAfterPole(rOut);
}

// ============================================================================
// 5. Match Lines Deslocadas para Fora dos Postes + Linha de Chamada Tracejada
// ============================================================================
function drawVectorArrowHead(
  doc: jsPDF,
  x: number,
  y: number,
  direction: 'RIGHT' | 'LEFT',
  color: [number, number, number],
): void {
  doc.setFillColor(...color);
  if (direction === 'RIGHT') {
    doc.triangle(x + 2.0, y, x - 0.6, y - 1.2, x - 0.6, y + 1.2, 'F');
  } else {
    doc.triangle(x - 2.0, y, x + 0.6, y - 1.2, x + 0.6, y + 1.2, 'F');
  }
}

interface OccupiedBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesOverlap(a: OccupiedBox, b: OccupiedBox, gap = 0.8): boolean {
  return !(
    a.x2 + gap < b.x1 ||
    a.x1 > b.x2 + gap ||
    a.y2 + gap < b.y1 ||
    a.y1 > b.y2 + gap
  );
}

function drawMatchLineOnSheet(
  doc: jsPDF,
  link: SheetTransitionLink,
  direction: 'OUT' | 'IN',
  toMm: (e: number, n: number) => { x: number; y: number },
  mmPerM: number,
  drawX: number,
  drawY: number,
  drawW: number,
  drawH: number,
  occupiedBoxes: OccupiedBox[],
  poleCentersMm: Array<{ x: number; y: number }>,
): void {
  const isBranch = Boolean(link.isBranch);
  const col: [number, number, number] = isBranch ? [245, 158, 11] : [239, 68, 68];

  let cx: number;
  let cy: number;
  let spanAnglePdfRad: number;

  if (
    link.cutWorldE !== undefined &&
    link.cutWorldN !== undefined &&
    link.spanAngleRad !== undefined
  ) {
    const projected = toMm(link.cutWorldE, link.cutWorldN);
    cx = Math.max(drawX + 6, Math.min(drawX + drawW - 6, projected.x));
    cy = Math.max(drawY + 6, Math.min(drawY + drawH - 6, projected.y));
    spanAnglePdfRad = -link.spanAngleRad;
  } else if (link.edge === 'RIGHT') {
    cx = drawX + drawW - 4;
    cy = drawY + drawH / 2;
    spanAnglePdfRad = 0;
  } else if (link.edge === 'LEFT') {
    cx = drawX + 4;
    cy = drawY + drawH / 2;
    spanAnglePdfRad = Math.PI;
  } else if (link.edge === 'TOP') {
    cx = drawX + drawW / 2;
    cy = drawY + 5;
    spanAnglePdfRad = -Math.PI / 2;
  } else {
    cx = drawX + drawW / 2;
    cy = drawY + drawH - 5;
    spanAnglePdfRad = Math.PI / 2;
  }

  const perpAngle = spanAnglePdfRad + Math.PI / 2;
  const halfCutLen = 20;
  const lx1 = cx - Math.cos(perpAngle) * halfCutLen;
  const ly1 = cy - Math.sin(perpAngle) * halfCutLen;
  const lx2 = cx + Math.cos(perpAngle) * halfCutLen;
  const ly2 = cy + Math.sin(perpAngle) * halfCutLen;

  const clipped = clipSegmentToRect(
    lx1,
    ly1,
    lx2,
    ly2,
    drawX + 0.8,
    drawY + 0.8,
    drawX + drawW - 0.8,
    drawY + drawH - 0.8,
  );

  doc.setDrawColor(...col);
  doc.setLineWidth(0.6);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([3.6, 1.5, 0.8, 1.5], 0);
  }
  if (clipped) {
    doc.line(clipped[0], clipped[1], clipped[2], clipped[3]);
  }
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([], 0);
  }

  const cleanLabel = link.label.replace(/[➔→←⬅]/g, '').trim();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.0);
  const textW = doc.getTextWidth(cleanLabel);
  const pillW = Math.min(94, textW + 9.5);
  const pillH = 5.4;

  const offsetMm = Math.max(15, Math.min(26, 17 * mmPerM));
  const outDirRad = direction === 'OUT' ? spanAnglePdfRad : spanAnglePdfRad + Math.PI;
  const candidateAngles = [
    outDirRad + Math.PI * 0.28,
    outDirRad - Math.PI * 0.28,
    perpAngle,
    perpAngle + Math.PI,
    outDirRad,
    outDirRad + Math.PI * 0.65,
    outDirRad - Math.PI * 0.65,
  ];

  let bestPx = Math.max(drawX + 2, Math.min(drawX + drawW - pillW - 2, cx - pillW / 2));
  let bestPy = Math.max(drawY + 2, Math.min(drawY + drawH - pillH - 2, cy - pillH - offsetMm));
  let bestScore = -Infinity;

  for (const distMult of [1.0, 1.35, 1.75]) {
    for (const ang of candidateAngles) {
      const centerX = cx + Math.cos(ang) * offsetMm * distMult;
      const centerY = cy + Math.sin(ang) * offsetMm * distMult;
      const candPx = Math.max(drawX + 2, Math.min(drawX + drawW - pillW - 2, centerX - pillW / 2));
      const candPy = Math.max(drawY + 2, Math.min(drawY + drawH - pillH - 2, centerY - pillH / 2));
      const candBox: OccupiedBox = {
        x1: candPx,
        y1: candPy,
        x2: candPx + pillW,
        y2: candPy + pillH,
      };
      const overlapsBox = occupiedBoxes.some((b) => boxesOverlap(candBox, b, 1.2));
      let minPoleDist = Infinity;
      for (const p of poleCentersMm) {
        const nearestX = Math.max(candBox.x1, Math.min(candBox.x2, p.x));
        const nearestY = Math.max(candBox.y1, Math.min(candBox.y2, p.y));
        const d = Math.hypot(p.x - nearestX, p.y - nearestY);
        if (d < minPoleDist) minPoleDist = d;
      }
      const score = (overlapsBox ? -1000 : 0) + Math.min(25, minPoleDist) - distMult * 2;
      if (score > bestScore) {
        bestScore = score;
        bestPx = candPx;
        bestPy = candPy;
      }
      if (!overlapsBox && minPoleDist >= 6.0) {
        break;
      }
    }
    if (bestScore >= 4.0) break;
  }

  const targetX = Math.max(bestPx, Math.min(bestPx + pillW, cx));
  const targetY = Math.max(bestPy, Math.min(bestPy + pillH, cy));
  doc.setDrawColor(...col);
  doc.setLineWidth(0.32);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([1.6, 1.2], 0);
  }
  doc.line(cx, cy, targetX, targetY);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([], 0);
  }
  doc.setFillColor(...col);
  doc.circle(cx, cy, 0.85, 'F');

  doc.setFillColor(15, 23, 42);
  doc.setDrawColor(...col);
  doc.setLineWidth(0.35);
  doc.roundedRect(bestPx, bestPy, pillW, pillH, 0.8, 0.8, 'FD');
  doc.setTextColor(255, 255, 255);

  if (direction === 'OUT') {
    doc.text(cleanLabel, bestPx + 2.4, bestPy + 3.6);
    drawVectorArrowHead(doc, bestPx + pillW - 3.6, bestPy + pillH / 2, 'RIGHT', col);
  } else {
    drawVectorArrowHead(doc, bestPx + 3.6, bestPy + pillH / 2, 'LEFT', col);
    doc.text(cleanLabel, bestPx + 7.0, bestPy + 3.6);
  }

  occupiedBoxes.push({
    x1: bestPx,
    y1: bestPy,
    x2: bestPx + pillW,
    y2: bestPy + pillH,
  });
}

const PDF_STAMP_HEIGHT_MM = 23;
const PDF_STAMP_GAP_MM = 2;

function drawFittedCellText(
  doc: jsPDF,
  rawText: string,
  x: number,
  baselineY: number,
  maxW: number,
  initialPt: number,
  minPt = 4.3,
  align: 'left' | 'right' | 'center' = 'left',
): void {
  if (maxW <= 1) return;
  let pt = initialPt;
  doc.setFontSize(pt);
  while (doc.getTextWidth(rawText) > maxW && pt > minPt) {
    pt = Number(Math.max(minPt, pt - 0.3).toFixed(1));
    doc.setFontSize(pt);
  }
  let text = rawText;
  if (doc.getTextWidth(text) > maxW) {
    while (text.length > 3 && doc.getTextWidth(`${text}...`) > maxW) {
      text = text.slice(0, -1);
    }
    text = text.length > 3 ? `${text}...` : text;
  }
  doc.text(text, x, baselineY, align === 'left' ? undefined : { align });
}

// ============================================================================
// 6. Renderização Completa das Folhas (Vãos, Equipamentos, Ramais, Podas, Afastamentos)
// ============================================================================
function renderCroquiPdfPages(
  bundle: ExportBundle,
  plan: SheetPaginationPlan,
  options: CroquiMultipagePdfOptions,
  satelliteBackdrops: Array<string | null>,
): Blob {
  const firstSheet = plan.sheets[0];
  const firstSize = getSheetPageSizeMm(firstSheet);

  const doc = new jsPDF({
    orientation: firstSize.isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [firstSize.pageW, firstSize.pageH],
    compress: true,
  });

  const isSatMode = options.mode === 'SATELLITE';
  const marginMm = Math.max(6, options.marginMm ?? 10);
  const includeStamp = options.includeCemigStamp ?? true;
  const resolvedGridStyle: CroquiGridStyle =
    options.gridStyle ??
    bundle.project.croquiSettings?.gridStyle ??
    (bundle.project.croquiSettings?.showGrid === false ? 'OFF' : 'SUBTLE');

  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  const totalSpanM = bundle.spans.reduce(
    (acc, s) => acc + resolveEffectiveSpanLengthM(s, ptMap),
    0,
  );
  const labelOffsets = bundle.project.croquiSettings?.labelOffsets ?? {};
  const labelScale = Math.max(
    0.7,
    Math.min(2.0, bundle.project.croquiSettings?.labelScale ?? 1),
  );
  const symbolScale = Math.max(
    0.5,
    Math.min(2.5, bundle.project.croquiSettings?.symbolScale ?? 1),
  );

  const surv = bundle.project.surveyor;
  const respName = surv?.fullName || bundle.project.responsibleEngineer || '-';
  const respCrea = surv?.registryNumber || bundle.project.crea || '-';
  const respArt = surv?.artTrtNumber || '-';
  const todayStr = new Date().toLocaleDateString('pt-BR');

  const dirs8: Array<[number, number]> = [
    [0, -1],
    [0.75, -0.75],
    [1, 0],
    [0.75, 0.75],
    [0, 1],
    [-0.75, 0.75],
    [-1, 0],
    [-0.75, -0.75],
  ];

  // Pré-calcula TODOS os ângulos de vãos conectados a cada poste (idêntico ao poleSpanAnglesMap do CroquiCanvas)
  const poleSpanAnglesPdf = new Map<
    string,
    { angles: number[]; deadEndAngles: number[]; btAngle?: number }
  >();
  for (const pt of bundle.points) {
    const angles: number[] = [];
    const deadEndAngles: number[] = [];
    let btAngle: number | undefined;
    for (const sp of bundle.spans) {
      if (sp.fromPointId !== pt.id && sp.toPointId !== pt.id) continue;
      const isStart = sp.fromPointId === pt.id;
      const otherCoord = isStart
        ? ptMap.get(sp.toPointId) ?? sp.endCoord
        : ptMap.get(sp.fromPointId) ?? sp.startCoord;
      if (!otherCoord) continue;
      const degPdf =
        (Math.atan2(-(otherCoord.northing - pt.northing), otherCoord.easting - pt.easting) * 180) /
        Math.PI;
      angles.push(degPdf);
      const endMode = isStart ? sp.deadEndStart : sp.deadEndEnd;
      if ((endMode && endMode !== 'NONE') || pt.hasDeadEndArrows === true) {
        deadEndAngles.push(degPdf);
      }
      if (pt.btSectioningSpanId && pt.btSectioningSpanId === sp.id) {
        btAngle = degPdf;
      }
    }
    poleSpanAnglesPdf.set(pt.id, { angles, deadEndAngles, btAngle });
  }

  // Pré-calcula os polígonos UTM de todos os Afastamentos Prediais (AF-001, AF-002...)
  const clearanceFootprints = (bundle.clearances ?? []).map((record) => ({
    record,
    footprint: computeClearanceFootprintUtm(record, bundle.points),
  }));

  plan.sheets.forEach((sheet, sheetIdx) => {
    const { pageW, pageH, isLandscape } = getSheetPageSizeMm(sheet);
    if (sheetIdx > 0) {
      doc.addPage([pageW, pageH], isLandscape ? 'landscape' : 'portrait');
    }

    const stampHeight = includeStamp ? PDF_STAMP_HEIGHT_MM : 0;
    const stampGap = includeStamp ? PDF_STAMP_GAP_MM : 0;
    const drawX = marginMm;
    const drawY = marginMm;
    const drawW = Math.max(40, pageW - marginMm * 2);
    const drawH = Math.max(40, pageH - marginMm * 2 - stampHeight - stampGap);

    const backdrop = isSatMode ? satelliteBackdrops[sheetIdx] : null;
    const boxFill: [number, number, number] = isSatMode
      ? [9, 13, 24]
      : [255, 255, 255];
    const boxFillOpacity = isSatMode ? 0.90 : 0.96;
    const txtMain: [number, number, number] = isSatMode
      ? [248, 250, 252]
      : [15, 23, 42];
    const poleSubTxt: [number, number, number] = isSatMode
      ? [241, 245, 249]
      : [15, 23, 42];
    const poleNoteTxt: [number, number, number] = isSatMode
      ? [203, 213, 225]
      : [51, 65, 85];

    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageW, pageH, 'F');

    if (isSatMode) {
      if (backdrop && backdrop.startsWith('data:image/')) {
        try {
          doc.addImage(backdrop, 'JPEG', drawX, drawY, drawW, drawH, undefined, 'FAST');
        } catch {
          doc.setFillColor(15, 23, 42);
          doc.rect(drawX, drawY, drawW, drawH, 'F');
        }
      } else {
        doc.setFillColor(15, 23, 42);
        doc.rect(drawX, drawY, drawW, drawH, 'F');
      }
    } else {
      doc.setFillColor(255, 255, 255);
      doc.rect(drawX, drawY, drawW, drawH, 'F');
    }

    const mmPerME = drawW / Math.max(10, sheet.maxE - sheet.minE);
    const mmPerMN = drawH / Math.max(10, sheet.maxN - sheet.minN);
    const toMm = (e: number, n: number) => ({
      x: drawX + (e - sheet.minE) * mmPerME,
      y: drawY + (sheet.maxN - n) * mmPerMN,
    });
    const inDraw = (px: number, py: number, pad = 0.5) =>
      px >= drawX - pad &&
      px <= drawX + drawW + pad &&
      py >= drawY - pad &&
      py <= drawY + drawH + pad;

    // Grade UTM SIRGAS 2000 Fuso 23S (Sutil | Cruzetas | Off) + Coordenadas na Moldura Externa
    const groundSpan = Math.max(sheet.maxE - sheet.minE, sheet.maxN - sheet.minN);
    const gridStepM = groundSpan > 800 ? 100 : sheet.scaleDenom <= 500 ? 25 : 50;
    const gridEs: number[] = [];
    const firstE = Math.ceil(sheet.minE / gridStepM) * gridStepM;
    for (let ge = firstE; ge < sheet.maxE; ge += gridStepM) {
      const gx = toMm(ge, sheet.minN).x;
      if (gx > drawX + 6 && gx < drawX + drawW - 6) gridEs.push(ge);
    }
    const gridNs: number[] = [];
    const firstN = Math.ceil(sheet.minN / gridStepM) * gridStepM;
    for (let gn = firstN; gn < sheet.maxN; gn += gridStepM) {
      const gy = toMm(sheet.minE, gn).y;
      if (gy > drawY + 6 && gy < drawY + drawH - 6) gridNs.push(gn);
    }

    if (resolvedGridStyle === 'SUBTLE') {
      const hasAlpha = setPdfOpacity(doc, isSatMode ? 0.18 : 0.25);
      if (isSatMode) {
        doc.setDrawColor(hasAlpha ? 255 : 100, hasAlpha ? 255 : 116, hasAlpha ? 255 : 139);
      } else {
        doc.setDrawColor(hasAlpha ? 148 : 226, hasAlpha ? 163 : 232, hasAlpha ? 184 : 240);
      }
      doc.setLineWidth(0.12);
      for (const ge of gridEs) {
        const gx = toMm(ge, sheet.minN).x;
        doc.line(gx, drawY, gx, drawY + drawH);
      }
      for (const gn of gridNs) {
        const gy = toMm(sheet.minE, gn).y;
        doc.line(drawX, gy, drawX + drawW, gy);
      }
      if (hasAlpha) setPdfOpacity(doc, 1.0);
    } else if (resolvedGridStyle === 'CROSSES') {
      const hasAlpha = setPdfOpacity(doc, isSatMode ? 0.45 : 0.55);
      if (isSatMode) doc.setDrawColor(255, 255, 255);
      else doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.16);
      const arm = 2.0;
      for (const ge of gridEs) {
        const gx = toMm(ge, sheet.minN).x;
        for (const gn of gridNs) {
          const gy = toMm(sheet.minE, gn).y;
          doc.line(gx - arm, gy, gx + arm, gy);
          doc.line(gx, gy - arm, gx, gy + arm);
        }
      }
      if (hasAlpha) setPdfOpacity(doc, 1.0);
    }

    // Coordenadas UTM nítidas na moldura externa
    doc.setDrawColor(71, 85, 105);
    doc.setLineWidth(0.25);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.4);
    doc.setTextColor(30, 41, 59);
    for (const ge of gridEs) {
      const gx = toMm(ge, sheet.minN).x;
      doc.line(gx, drawY - 1.4, gx, drawY);
      doc.line(gx, drawY + drawH, gx, drawY + drawH + 1.4);
      doc.text(`${Math.round(ge)}E`, gx, drawY - 2.0, { align: 'center' });
    }
    for (const gn of gridNs) {
      const gy = toMm(sheet.minE, gn).y;
      doc.line(drawX - 1.4, gy, drawX, gy);
      doc.line(drawX + drawW, gy, drawX + drawW + 1.4, gy);
      doc.text(`${Math.round(gn)}N`, drawX - 1.8, gy + 0.9, { align: 'right' });
    }

    // KML overlay recortado à janela útil
    if (options.includeKmlInPdf && bundle.project.kmlOverlay?.visible) {
      doc.setDrawColor(245, 158, 11);
      doc.setLineWidth(0.32);
      for (const g of [
        ...bundle.project.kmlOverlay.lines,
        ...bundle.project.kmlOverlay.polygons,
      ]) {
        for (let i = 0; i < g.coords.length - 1; i++) {
          const u1 = latLngToUtm(g.coords[i][0], g.coords[i][1], bundle.project.utmZone);
          const u2 = latLngToUtm(g.coords[i + 1][0], g.coords[i + 1][1], bundle.project.utmZone);
          const p1 = toMm(u1.easting, u1.northing);
          const p2 = toMm(u2.easting, u2.northing);
          const seg = clipSegmentToRect(p1.x, p1.y, p2.x, p2.y, drawX, drawY, drawX + drawW, drawY + drawH);
          if (seg) doc.line(seg[0], seg[1], seg[2], seg[3]);
        }
      }
    }

    // Desenhos vetoriais livres (Caneta / meio-fio / edificações)
    for (const stroke of bundle.vectorDrawings ?? []) {
      if (!stroke.points || stroke.points.length < 2) continue;
      const strokeRgb = stroke.colorHex
        ? hexToRgb(stroke.colorHex)
        : ([isSatMode ? 248 : 71, isSatMode ? 250 : 85, isSatMode ? 252 : 105] as [
            number,
            number,
            number,
          ]);
      doc.setDrawColor(...strokeRgb);
      const lineW = Math.max(0.2, Math.min(1.5, (stroke.strokeWidth ?? 1.8) * 0.18));
      doc.setLineWidth(lineW);
      const isStrokeDashed =
        stroke.dashStyle === 'DASHED' ||
        (stroke.layer === 'CERCA_DIVISA' && stroke.dashStyle !== 'SOLID');
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern(isStrokeDashed ? [1.8, 1.1] : [], 0);
      }
      for (let i = 0; i < stroke.points.length - 1; i++) {
        const a = toMm(stroke.points[i].easting, stroke.points[i].northing);
        const b = toMm(stroke.points[i + 1].easting, stroke.points[i + 1].northing);
        const seg = clipSegmentToRect(a.x, a.y, b.x, b.y, drawX, drawY, drawX + drawW, drawY + drawH);
        if (seg) doc.line(seg[0], seg[1], seg[2], seg[3]);
      }
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }
    }

    // Cercas FAF/FAL (georreferenciadas em azul + coleta para etiqueta técnica)
    const visibleFenceLabels: Array<{
      fn: FenceRecord;
      geom: FenceGeometryUtm;
      clipMidX: number;
      clipMidY: number;
      upNx: number;
      upNy: number;
    }> = [];
    for (const fn of bundle.fences ?? []) {
      const geom = computeFenceGeometryUtm(fn, ptMap);
      if (!geom) continue;
      const fenceRgb: [number, number, number] =
        fn.status === 'IMPLANTAR'
          ? [239, 68, 68]
          : fn.status === 'RETIRAR'
            ? [34, 197, 94]
            : fn.status === 'DESLOCAR'
              ? [245, 158, 11]
              : isSatMode
                ? [14, 165, 233]
                : [29, 78, 216];

      let bestSegLen = -1;
      let bestMidX = 0;
      let bestMidY = 0;
      let bestUpNx = 0;
      let bestUpNy = -1;
      for (let i = 0; i < geom.vertices.length - 1; i++) {
        const a = toMm(geom.vertices[i].easting, geom.vertices[i].northing);
        const b = toMm(geom.vertices[i + 1].easting, geom.vertices[i + 1].northing);
        const seg = clipSegmentToRect(
          a.x,
          a.y,
          b.x,
          b.y,
          drawX,
          drawY,
          drawX + drawW,
          drawY + drawH,
        );
        if (!seg) continue;
        drawFenceSegmentPdf(
          doc,
          seg[0],
          seg[1],
          seg[2],
          seg[3],
          fn.fenceType,
          fenceRgb,
          { lineWidth: 0.36, spacingMm: 8.5, xHalfArmMm: 0.95, endTicks: true },
        );
        const segLen = Math.hypot(seg[2] - seg[0], seg[3] - seg[1]);
        if (segLen > bestSegLen) {
          bestSegLen = segLen;
          bestMidX = (seg[0] + seg[2]) / 2;
          bestMidY = (seg[1] + seg[3]) / 2;
          if (segLen > 0.5) {
            const rawNx = -(seg[3] - seg[1]) / segLen;
            const rawNy = (seg[2] - seg[0]) / segLen;
            bestUpNx = rawNy <= 0 ? rawNx : -rawNx;
            bestUpNy = rawNy <= 0 ? rawNy : -rawNy;
          }
        }
      }
      if (bestSegLen >= 0) {
        visibleFenceLabels.push({
          fn,
          geom,
          clipMidX: bestMidX,
          clipMidY: bestMidY,
          upNx: bestUpNx,
          upNy: bestUpNy,
        });
      }
    }

    const occupiedBoxes: OccupiedBox[] = [];
    if (plan.sheets.length > 1) {
      occupiedBoxes.push({
        x1: drawX + 1.5,
        y1: drawY + 1.5,
        x2: drawX + 50.5,
        y2: drawY + 30.5,
      });
    }
    const northX = drawX + drawW - 9;
    const northY = drawY + 8;
    occupiedBoxes.push({
      x1: northX - 7,
      y1: northY - 7,
      x2: northX + 7,
      y2: northY + 7,
    });

    const visiblePoints = bundle.points
      .map((pt) => ({ pt, c: toMm(pt.easting, pt.northing) }))
      .filter(({ c }) => inDraw(c.x, c.y, 0));

    const poleCentersMm = visiblePoints.map(({ c }) => c);
    for (const { c } of visiblePoints) {
      occupiedBoxes.push({
        x1: c.x - 2.4,
        y1: c.y - 2.4,
        x2: c.x + 2.4,
        y2: c.y + 2.4,
      });
    }

    const placeSmartBox = (
      anchorX: number,
      anchorY: number,
      bw: number,
      bh: number,
      preferredPerpRad?: number,
    ): { x: number; y: number } => {
      const fits = (bx: number, by: number): boolean => {
        if (
          bx < drawX + 1.2 ||
          by < drawY + 1.2 ||
          bx + bw > drawX + drawW - 1.2 ||
          by + bh > drawY + drawH - 1.2
        ) {
          return false;
        }
        const cand: OccupiedBox = { x1: bx, y1: by, x2: bx + bw, y2: by + bh };
        return !occupiedBoxes.some((o) => boxesOverlap(cand, o, 0.9));
      };

      if (preferredPerpRad !== undefined) {
        const perpCandidates = [
          preferredPerpRad,
          preferredPerpRad + Math.PI,
          preferredPerpRad + Math.PI * 0.25,
          preferredPerpRad - Math.PI * 0.25,
          preferredPerpRad + Math.PI * 0.75,
          preferredPerpRad - Math.PI * 0.75,
        ];
        for (const dist of [5.5, 10.5, 16.0, 22.5, 29.0]) {
          for (const ang of perpCandidates) {
            const dx = Math.cos(ang);
            const dy = Math.sin(ang);
            const cx = anchorX + dx * dist - (dx < -0.25 ? bw : dx > 0.25 ? 0 : bw / 2);
            const cy = anchorY + dy * dist - (dy < -0.25 ? bh : dy > 0.25 ? 0 : bh / 2);
            if (fits(cx, cy)) {
              occupiedBoxes.push({ x1: cx, y1: cy, x2: cx + bw, y2: cy + bh });
              return { x: cx, y: cy };
            }
          }
        }
      }

      for (const dist of [5.0, 10.0, 15.5, 22.0, 30.0]) {
        for (const [dx, dy] of dirs8) {
          const cx = anchorX + dx * dist - (dx < 0 ? bw : dx === 0 ? bw / 2 : 0);
          const cy = anchorY + dy * dist - (dy < 0 ? bh : dy === 0 ? bh / 2 : 0);
          if (fits(cx, cy)) {
            occupiedBoxes.push({ x1: cx, y1: cy, x2: cx + bw, y2: cy + bh });
            return { x: cx, y: cy };
          }
        }
      }

      const fx = Math.max(drawX + 1.2, Math.min(drawX + drawW - bw - 1.2, anchorX + 3.5));
      const fy = Math.max(drawY + 1.2, Math.min(drawY + drawH - bh - 1.2, anchorY - bh - 2.5));
      occupiedBoxes.push({ x1: fx, y1: fy, x2: fx + bw, y2: fy + bh });
      return { x: fx, y: fy };
    };

    // Pré-reserva de todos os blocos de poste movidos manualmente (manualOffsetUtmX / manualOffsetUtmY)
    const titleFontPt = Number(Math.max(5.2, Math.min(8.0, 6.2 * labelScale)).toFixed(1));
    const subFontPt = Number(Math.max(4.6, Math.min(7.0, 5.4 * labelScale)).toFixed(1));
    const extraFontPt = Number(Math.max(4.4, Math.min(6.6, 5.1 * labelScale)).toFixed(1));
    const padX = 1.6;
    const padY = 1.2;
    const lineStep = Number((2.45 * Math.max(0.85, Math.min(1.25, labelScale))).toFixed(2));

    const preparedPoles = visiblePoints.map(({ pt, c }, idx) => {
      if (pt.poleType === 'PONTO_TOPOGRAFICO') {
        const topoLabel = pt.notes?.trim()
          ? `${pt.code} - ${pt.notes.trim().slice(0, 24)}`
          : pt.code;
        const poleOff = resolveLabelWorldOffset(labelOffsets[`pole:${pt.id}`]);
        let manualBox: { x: number; y: number } | null = null;
        if (poleOff.isManuallyPositioned || poleOff.hasCustomOffset) {
          const mPos = toMm(
            pt.easting + poleOff.worldOffsetX,
            pt.northing + poleOff.worldOffsetY,
          );
          manualBox = {
            x: Math.max(drawX + 1, Math.min(drawX + drawW - 22, mPos.x)),
            y: Math.max(drawY + 2.5, Math.min(drawY + drawH - 1.5, mPos.y)),
          };
        }
        return {
          pt,
          c,
          idx,
          isTopoRef: true as const,
          topoLabel,
          poleColorHex: '#F59E0B',
          ptRgb: [245, 158, 11] as [number, number, number],
          blockLines: [],
          boxW: 0,
          boxH: 0,
          manualBox,
        };
      }

      const symKind = resolvePoleSymbolKind(pt.status, pt.poleType);
      const poleColorHex = resolvePoleSymbolColor(symKind, pt.status);
      const ptRgb = hexToRgb(poleColorHex);
      const blockLines = buildCroquiPoleBlockLines(pt).map((line) => ({
        ...line,
        text: line.text.replace(/→/g, '->'),
      }));

      let maxLineW = 0;
      for (const ln of blockLines) {
        const fs =
          ln.role === 'TITLE'
            ? titleFontPt
            : ln.role === 'SUBTITLE'
              ? subFontPt
              : extraFontPt;
        doc.setFont('helvetica', ln.role === 'NOTE' ? 'normal' : 'bold');
        doc.setFontSize(fs);
        maxLineW = Math.max(maxLineW, doc.getTextWidth(ln.text));
      }
      const boxW = Math.max(18, Math.min(48, maxLineW + padX * 2));
      const boxH = padY * 2 + (blockLines.length - 1) * lineStep + 2.2;
      const poleOff = resolveLabelWorldOffset(labelOffsets[`pole:${pt.id}`]);
      let manualBox: { x: number; y: number } | null = null;
      if (poleOff.isManuallyPositioned || poleOff.hasCustomOffset) {
        const mPos = toMm(
          pt.easting + poleOff.worldOffsetX,
          pt.northing + poleOff.worldOffsetY,
        );
        const mx = Math.max(drawX + 1, Math.min(drawX + drawW - boxW - 1, mPos.x));
        const my = Math.max(drawY + 1, Math.min(drawY + drawH - boxH - 1, mPos.y));
        manualBox = { x: mx, y: my };
        occupiedBoxes.push({ x1: mx, y1: my, x2: mx + boxW, y2: my + boxH });
      }
      return {
        pt,
        c,
        idx,
        isTopoRef: false as const,
        topoLabel: '',
        poleColorHex,
        ptRgb,
        blockLines,
        boxW,
        boxH,
        manualBox,
      };
    });

    // ========================================================================
    // ITEM 1: VÃOS / CABOS — TODOS OS STATUS + ETIQUETAS ALINHADAS AO EIXO DA REDE
    // ========================================================================
    const spansToLabel: Array<{
      sp: (typeof bundle.spans)[number];
      a: { easting: number; northing: number };
      b: { easting: number; northing: number };
      p1: { x: number; y: number };
      p2: { x: number; y: number };
      midMm: { x: number; y: number };
      angleRad: number;
      spanColorRgb: [number, number, number];
    }> = [];

    const drawPolylineClipped = (pts: Array<{ x: number; y: number }>, dash: number[], lineWidth: number): void => {
      if (pts.length < 2) return;
      doc.setLineWidth(lineWidth);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern(dash, 0);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const seg = clipSegmentToRect(
          pts[i].x,
          pts[i].y,
          pts[i + 1].x,
          pts[i + 1].y,
          drawX,
          drawY,
          drawX + drawW,
          drawY + drawH,
        );
        if (seg) doc.line(seg[0], seg[1], seg[2], seg[3]);
      }
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }
    };

    for (const sp of bundle.spans) {
      const endpoints = resolveSpanEndpoints(sp, ptMap);
      if (!endpoints) continue;
      const a = endpoints.start;
      const b = endpoints.end;
      const p1 = toMm(a.easting, a.northing);
      const p2 = toMm(b.easting, b.northing);
      const ctrlMm = sp.curveControlUtm
        ? toMm(sp.curveControlUtm.easting, sp.curveControlUtm.northing)
        : null;
      const vertsMm = (sp.curveVerticesUtm ?? []).map((v) => toMm(v.easting, v.northing));
      const mmPts = sampleSpanCurvePoints(p1, p2, ctrlMm, vertsMm, 22);
      const anyVisible = mmPts.some((pt) => inDraw(pt.x, pt.y, 12));
      if (!anyVisible) continue;

      const isSubt = sp.installationType === 'SUBTERRANEO';
      const spanColorRgb = hexToRgb(resolveCadStatusColor(sp.status));
      doc.setDrawColor(...spanColorRgb);

      if (isSubt) {
        // Rede Subterrânea: linha contínua na cor do status + traços transversais (+) perpendiculares acompanhando a curvatura
        drawPolylineClipped(mmPts, [], 0.56);
        const ticks = computeSubterraneanHashMarks(mmPts, 3.0, 1.1);
        doc.setLineWidth(0.32);
        for (const t of ticks) {
          const seg = clipSegmentToRect(t.x1, t.y1, t.x2, t.y2, drawX, drawY, drawX + drawW, drawY + drawH);
          if (seg) doc.line(seg[0], seg[1], seg[2], seg[3]);
        }
      } else if (sp.networkType === 'MT_BT') {
        // Traçado Duplo Mista (MT Tracejada + BT Contínua paralelas)
        const mtOff = sp.invertParallelOrder ? 0.72 : -0.72;
        const btOff = -mtOff;
        const mtPts = computeParallelOffsetPolyline(mmPts, mtOff);
        const btPts = computeParallelOffsetPolyline(mmPts, btOff);
        drawPolylineClipped(mtPts, [2.4, 1.15], 0.55);
        drawPolylineClipped(btPts, [], 0.44);
      } else {
        const dashPattern =
          sp.status === 'RETIRAR' || sp.spanStyle === 'MT_RETIRAR'
            ? [2.0, 1.3]
            : sp.networkType === 'MT' || sp.spanStyle === 'MT_PROJ' || sp.isOpenEnded
              ? [2.5, 1.15]
              : [];
        drawPolylineClipped(
          mmPts,
          dashPattern,
          sp.networkType === 'MT' ? 0.62 : 0.48,
        );
      }

      // Encabeçamento independente na origem / destino (somente seleção manual no vão)
      const drawEndpointDeadEnd = (
        anchor: { x: number; y: number },
        toward: { x: number; y: number },
        mode?: 'NONE' | 'MT' | 'BT' | 'BOTH',
      ): void => {
        if (!mode || mode === 'NONE' || !inDraw(anchor.x, anchor.y, 0.5)) return;
        const dirDeg = (Math.atan2(toward.y - anchor.y, toward.x - anchor.x) * 180) / Math.PI;
        const rad = (dirDeg * Math.PI) / 180;
        const offsets: number[] = [];
        if (sp.networkType === 'MT_BT') {
          if (mode === 'MT' || mode === 'BOTH') offsets.push(sp.invertParallelOrder ? 0.72 : -0.72);
          if (mode === 'BT' || mode === 'BOTH') offsets.push(sp.invertParallelOrder ? -0.72 : 0.72);
        } else {
          offsets.push(0);
        }
        for (const off of offsets) {
          const ax = anchor.x - Math.sin(rad) * off;
          const ay = anchor.y + Math.cos(rad) * off;
          drawDeadEndArrowPdf(doc, ax, ay, dirDeg, spanColorRgb);
        }
      };
      if (mmPts.length >= 2) {
        drawEndpointDeadEnd(mmPts[0], mmPts[1], sp.deadEndStart);
        drawEndpointDeadEnd(mmPts[mmPts.length - 1], mmPts[mmPts.length - 2], sp.deadEndEnd);
      }

      if (endpoints.isOpenEnd && inDraw(p2.x, p2.y, 0.5)) {
        doc.setFillColor(...boxFill);
        doc.setDrawColor(...spanColorRgb);
        doc.setLineWidth(0.35);
        doc.circle(p2.x, p2.y, 0.9, 'FD');
      }
      if (endpoints.isOpenStart && inDraw(p1.x, p1.y, 0.5)) {
        doc.setFillColor(...boxFill);
        doc.setDrawColor(...spanColorRgb);
        doc.setLineWidth(0.35);
        doc.circle(p1.x, p1.y, 0.9, 'FD');
      }

      if (sp.status === 'RETIRAR' || sp.spanStyle === 'MT_RETIRAR') {
        const segLenMm = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        if (segLenMm > 10 && mmPts.length >= 4) {
          doc.setDrawColor(...spanColorRgb);
          doc.setLineWidth(0.35);
          for (const frac of [0.33, 0.67]) {
            const idx = Math.min(mmPts.length - 1, Math.max(0, Math.round((mmPts.length - 1) * frac)));
            const xm = mmPts[idx];
            if (!inDraw(xm.x, xm.y, 0)) continue;
            doc.line(xm.x - 1.1, xm.y - 1.1, xm.x + 1.1, xm.y + 1.1);
            doc.line(xm.x - 1.1, xm.y + 1.1, xm.x + 1.1, xm.y - 1.1);
          }
        }
      }

      const midInfo = evaluatePolylineMidAndAngle(mmPts);
      const midRad = (midInfo.angleDeg * Math.PI) / 180;
      const angleRad = normalizeReadableSpanAngleRad(
        midInfo.mid.x - Math.cos(midRad),
        midInfo.mid.y - Math.sin(midRad),
        midInfo.mid.x + Math.cos(midRad),
        midInfo.mid.y + Math.sin(midRad),
      );
      spansToLabel.push({
        sp,
        a,
        b,
        p1,
        p2,
        midMm: midInfo.mid,
        angleRad,
        spanColorRgb,
      });
    }

    for (const { sp, a, b, p1, p2, midMm, angleRad, spanColorRgb } of spansToLabel) {
      const baseLbl = formatSpanCroquiLabel(sp);
      const spanTxt =
        sp.neutralHeightM && (sp.networkType === 'MT_BT' || sp.networkType === 'BT')
          ? `${baseLbl} | H(N):${sp.neutralHeightM}m`
          : baseLbl;
      const midE = (a.easting + b.easting) / 2;
      const midN = (a.northing + b.northing) / 2;
      const baseMm = midMm;
      if (!inDraw(baseMm.x, baseMm.y, -1)) continue;

      const upNx = Math.sin(angleRad);
      const upNy = -Math.cos(angleRad);

      const spOff = resolveLabelWorldOffset(labelOffsets[`span:${sp.id}`]);
      const effAngleRad =
        typeof spOff.rotation === 'number'
          ? (spOff.rotation * Math.PI) / 180
          : angleRad;
      const spanAlign: CroquiTextAlign = spOff.align ?? 'center';
      const fontPt = Number(Math.max(5.0, Math.min(6.8, 5.6 * labelScale)).toFixed(1));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontPt);
      const boxW = Math.max(12, doc.getTextWidth(spanTxt) + 3.2);
      const boxH = Math.max(3.6, fontPt * 0.352778 * 1.75);

      const absCos = Math.abs(Math.cos(effAngleRad));
      const absSin = Math.abs(Math.sin(effAngleRad));
      const halfW = (boxW / 2) * absCos + (boxH / 2) * absSin;
      const halfH = (boxW / 2) * absSin + (boxH / 2) * absCos;

      let cx: number;
      let cy: number;
      if (spOff.isManuallyPositioned || spOff.hasCustomOffset) {
        const mPos = toMm(midE + spOff.worldOffsetX, midN + spOff.worldOffsetY);
        cx = Math.max(drawX + halfW + 1, Math.min(drawX + drawW - halfW - 1, mPos.x));
        cy = Math.max(drawY + halfH + 1, Math.min(drawY + drawH - halfH - 1, mPos.y));
        occupiedBoxes.push({ x1: cx - halfW, y1: cy - halfH, x2: cx + halfW, y2: cy + halfH });
        if (Math.hypot(cx - baseMm.x, cy - baseMm.y) > 1.0) {
          doc.setDrawColor(...spanColorRgb);
          doc.setLineWidth(0.22);
          if (typeof doc.setLineDashPattern === 'function') {
            doc.setLineDashPattern([0.8, 0.65], 0);
          }
          doc.line(baseMm.x, baseMm.y, cx, cy);
          if (typeof doc.setLineDashPattern === 'function') {
            doc.setLineDashPattern([], 0);
          }
          doc.setFillColor(...spanColorRgb);
          doc.circle(baseMm.x, baseMm.y, 0.45, 'F');
        }
      } else {
        const candidates: Array<{ t: number; offsetUp: number }> = [
          { t: 0.5, offsetUp: 2.8 },
          { t: 0.5, offsetUp: -2.8 },
          { t: 0.38, offsetUp: 3.0 },
          { t: 0.62, offsetUp: -3.0 },
          { t: 0.5, offsetUp: 5.0 },
          { t: 0.5, offsetUp: -5.0 },
        ];
        const spanDx = p2.x - p1.x;
        const spanDy = p2.y - p1.y;
        let bestScore = Infinity;
        let bestCx = baseMm.x + upNx * 2.8;
        let bestCy = baseMm.y + upNy * 2.8;
        let bestBox: OccupiedBox = {
          x1: bestCx - halfW,
          y1: bestCy - halfH,
          x2: bestCx + halfW,
          y2: bestCy + halfH,
        };

        for (const cand of candidates) {
          const candCx = p1.x + spanDx * cand.t + upNx * cand.offsetUp;
          const candCy = p1.y + spanDy * cand.t + upNy * cand.offsetUp;
          const box: OccupiedBox = {
            x1: candCx - halfW,
            y1: candCy - halfH,
            x2: candCx + halfW,
            y2: candCy + halfH,
          };
          let penalty = Math.abs(cand.offsetUp) * 0.4 + Math.abs(cand.t - 0.5) * 40;
          if (
            box.x1 < drawX + 1.0 ||
            box.x2 > drawX + drawW - 1.0 ||
            box.y1 < drawY + 1.0 ||
            box.y2 > drawY + drawH - 1.0
          ) {
            penalty += 400;
          }
          if (occupiedBoxes.some((o) => boxesOverlap(box, o, 0.7))) {
            penalty += 200;
          }
          if (penalty < bestScore) {
            bestScore = penalty;
            bestCx = candCx;
            bestCy = candCy;
            bestBox = box;
          }
        }
        cx = Math.max(drawX + halfW + 1, Math.min(drawX + drawW - halfW - 1, bestCx));
        cy = Math.max(drawY + halfH + 1, Math.min(drawY + drawH - halfH - 1, bestCy));
        occupiedBoxes.push(bestBox);
      }

      const isParallelDualLabel =
        sp.networkType === 'MT_BT' &&
        sp.installationType !== 'SUBTERRANEO' &&
        (!sp.labelMode || sp.labelMode === 'FULL');

      if (isParallelDualLabel) {
        const { mtLabel, btLabel } = formatParallelMtBtTrackLabels(sp);
        const mtFontPt = Number(Math.max(4.6, Math.min(6.4, 5.2 * labelScale)).toFixed(1));
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(mtFontPt);
        const mtW = Math.max(14, doc.getTextWidth(mtLabel) + 3.0);
        const btW = Math.max(14, doc.getTextWidth(btLabel) + 3.0);
        const trackH = Math.max(3.2, mtFontPt * 0.352778 * 1.65);
        const mtSideSign = sp.invertParallelOrder ? 1 : -1;
        const mtOff = 2.6 * mtSideSign;
        const btOff = -2.6 * mtSideSign;

        drawRotatedSpanLabelPdf(
          doc,
          cx + upNx * mtOff,
          cy + upNy * mtOff,
          mtW,
          trackH,
          mtLabel,
          mtFontPt,
          effAngleRad,
          boxFill,
          boxFillOpacity,
          spanColorRgb,
          sp.status === 'IMPLANTAR',
          spanAlign,
        );
        drawRotatedSpanLabelPdf(
          doc,
          cx + upNx * btOff,
          cy + upNy * btOff,
          btW,
          trackH,
          btLabel,
          mtFontPt,
          effAngleRad,
          boxFill,
          boxFillOpacity,
          spanColorRgb,
          sp.status === 'IMPLANTAR',
          spanAlign,
        );
      } else {
        drawRotatedSpanLabelPdf(
          doc,
          cx,
          cy,
          boxW,
          boxH,
          spanTxt,
          fontPt,
          effAngleRad,
          boxFill,
          boxFillOpacity,
          spanColorRgb,
          sp.status === 'IMPLANTAR',
          spanAlign,
        );
      }
    }

    // Ligações de Contraposte (com escrita movível, alinhamento e rotação)
    for (const pt of bundle.points) {
      if (!pt.isCounterPole || !pt.counterPoleTargetId) continue;
      const mainPt = ptMap.get(pt.counterPoleTargetId);
      if (!mainPt) continue;
      const pA = toMm(pt.easting, pt.northing);
      const pB = toMm(mainPt.easting, mainPt.northing);
      const seg = clipSegmentToRect(pA.x, pA.y, pB.x, pB.y, drawX, drawY, drawX + drawW, drawY + drawH);
      if (!seg) continue;
      const cpRgb: [number, number, number] =
        pt.status === 'IMPLANTAR' ? [239, 68, 68] : [37, 99, 235];
      doc.setDrawColor(...cpRgb);
      doc.setLineWidth(0.32);
      if (typeof doc.setLineDashPattern === 'function') doc.setLineDashPattern([1.5, 1.0], 0);
      doc.line(seg[0], seg[1], seg[2], seg[3]);
      if (typeof doc.setLineDashPattern === 'function') doc.setLineDashPattern([], 0);
      const mx = (seg[0] + seg[2]) / 2;
      const my = (seg[1] + seg[3]) / 2;
      const cpText = `CONTRAPOSTE ${mainPt.code} - ${formatCounterPoleTieLabel(pt.counterPoleTieType)}`;
      const cpOff = resolveLabelWorldOffset(labelOffsets[`counterpole:${pt.id}`]);
      const cpFontPt = Number(Math.max(4.6, Math.min(6.4, 4.8 * labelScale)).toFixed(1));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(cpFontPt);
      const cpW = Math.max(18, doc.getTextWidth(cpText) + 3.0);
      const cpH = 3.2;
      const cpMidE = (pt.easting + mainPt.easting) / 2;
      const cpMidN = (pt.northing + mainPt.northing) / 2;
      let cpCx = mx;
      let cpCy = my - 1.4;
      if (cpOff.isManuallyPositioned || cpOff.hasCustomOffset) {
        const mPos = toMm(cpMidE + cpOff.worldOffsetX, cpMidN + cpOff.worldOffsetY);
        cpCx = Math.max(drawX + cpW / 2 + 1, Math.min(drawX + drawW - cpW / 2 - 1, mPos.x));
        cpCy = Math.max(drawY + cpH / 2 + 1, Math.min(drawY + drawH - cpH / 2 - 1, mPos.y));
        if (Math.hypot(cpCx - mx, cpCy - my) > 2.5) {
          doc.setDrawColor(...cpRgb);
          doc.setLineWidth(0.2);
          if (typeof doc.setLineDashPattern === 'function') doc.setLineDashPattern([0.8, 0.65], 0);
          doc.line(mx, my, cpCx, cpCy);
          if (typeof doc.setLineDashPattern === 'function') doc.setLineDashPattern([], 0);
        }
      }
      const cpRotRad = ((cpOff.rotation ?? 0) * Math.PI) / 180;
      drawRotatedSpanLabelPdf(
        doc,
        cpCx,
        cpCy,
        cpW,
        cpH,
        cpText,
        cpFontPt,
        cpRotRad,
        boxFill,
        boxFillOpacity,
        cpRgb,
        false,
        cpOff.align ?? 'center',
      );
    }

    // ========================================================================
    // ITEM 2: POSTES + EQUIPAMENTOS ELÉTRICOS/MECÂNICOS + ENCABEÇAMENTOS + SECCIONAMENTOS
    // ========================================================================
    const sheetPointsCount = preparedPoles.length;
    for (const item of preparedPoles) {
      const {
        pt,
        c,
        idx,
        isTopoRef,
        topoLabel,
        poleColorHex,
        ptRgb,
        blockLines,
        boxW,
        boxH,
        manualBox,
      } = item;

      const spanAngleInfo = poleSpanAnglesPdf.get(pt.id);
      const spanAngles = spanAngleInfo?.angles ?? [];
      const primarySpanDeg = spanAngles[0] ?? 0;
      const rotDeg =
        pt.rotationDeg !== undefined
          ? pt.rotationDeg
          : pt.blockRotationDeg !== undefined && pt.blockRotationDeg !== 0
            ? pt.blockRotationDeg
            : pt.poleType === 'DUPLO_T'
              ? primarySpanDeg
              : 0;
      const rotRad = (rotDeg * Math.PI) / 180;

      // 2.1. Símbolo Técnico do Poste (respeita PoleType, Concretagem e Pétalas IP em TODOS os status CEMIG)
      drawPoleSymbolPdf(
        doc,
        c.x,
        c.y,
        pt.poleType,
        pt.status,
        rotRad,
        isSatMode,
        boxFill,
        {
          isConcreted: pt.isConcreted,
          ipSupportType: pt.ipSupportType,
          symbolScale,
        },
      );

      // Ponto Topográfico / Interferência: apenas marcador discreto + ID/descrição curta sem caixa pesada
      if (isTopoRef) {
        const tx = manualBox
          ? manualBox.x
          : Math.max(drawX + 1.5, Math.min(drawX + drawW - 24, c.x + 2.0));
        const ty = manualBox
          ? manualBox.y
          : Math.max(drawY + 3.0, Math.min(drawY + drawH - 1.5, c.y + 0.7));
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(subFontPt);
        doc.setTextColor(...boxFill);
        for (const [hx, hy] of [
          [-0.2, 0],
          [0.2, 0],
          [0, -0.2],
          [0, 0.2],
        ] as const) {
          doc.text(topoLabel, tx + hx, ty + hy);
        }
        doc.setTextColor(
          isSatMode ? 253 : 51,
          isSatMode ? 230 : 65,
          isSatMode ? 138 : 85,
        );
        doc.text(topoLabel, tx, ty);
        continue;
      }

      const isAssemblyLocked = pt.assemblyLocked !== false;
      const poleClearanceMm = (pt.isConcreted ? 2.85 : 1.95) * symbolScale;
      const switchTag = formatRemoSwitchTag(pt);
      const hasFuseSwitch =
        pt.switchType === 'CHAVE_FUSIVEL' ||
        pt.switchType === 'CHAVE_CAMARA_EXTINCAO' ||
        Boolean(pt.specialEquipment?.includes('CHAVE_FUSIVEL'));
      const hasKnifeSwitch = pt.switchType === 'CHAVE_FACA';
      const hasRecloser = Boolean(pt.specialEquipment?.includes('RELIGADOR'));
      const hasTrafo = Boolean(pt.transformerKva || pt.transformerCode || pt.transformerNumber);
      const hasArresterMt = Boolean(pt.hasSurgeArrester);
      const isSeparateGrounding = pt.groundingLayout === 'SEPARADO';
      const showSeparateMtGround = Boolean(pt.groundingMt) && (isSeparateGrounding || Boolean(pt.groundingMtSide));
      const showSeparateBtGround = Boolean(pt.grounding) && (isSeparateGrounding || Boolean(pt.groundingBtSide));
      const hasGroundingMtHere = Boolean(pt.groundingMt) && !showSeparateMtGround;
      const hasGroundingBtHere = Boolean(pt.grounding) && !showSeparateBtGround;
      const btSectionDeg = spanAngleInfo?.btAngle ?? primarySpanDeg;
      const fuseDeg = resolveEquipmentSideAngleDeg(
        pt.ladoChaveFusivel,
        isAssemblyLocked ? rotDeg : primarySpanDeg,
        primarySpanDeg,
      );
      const knifeDeg = resolveEquipmentSideAngleDeg(
        pt.ladoChaveFaca,
        isAssemblyLocked ? rotDeg : primarySpanDeg,
        primarySpanDeg,
      );
      const pdfLayerOffsets = computePoleSymbolLayerOffsets({
        deadEndAnglesDeg: spanAngleInfo?.deadEndAngles ?? [],
        hasBtSectioning: Boolean(pt.hasBtSectioning),
        btSectionAngleDeg: btSectionDeg,
        hasFuseSwitch,
        fuseAngleDeg: fuseDeg,
        hasKnifeSwitch,
        knifeAngleDeg: knifeDeg,
        hasRecloser,
        recloserAngleDeg: primarySpanDeg,
        hasTrafoOrAxial: hasTrafo || hasArresterMt || hasGroundingMtHere || hasGroundingBtHere,
        trafoAxisDeg: rotDeg - 90,
        stepDeadEnd: 2.8 * symbolScale,
        stepSectioning: 2.7 * symbolScale,
        stepSwitch: 3.1 * symbolScale,
        stepRecloser: 2.6 * symbolScale,
      });

      // 2.3. Seccionamento BT / MT (—||—) alinhado ao vão com offset automático
      if (pt.hasBtSectioning) {
        drawBtSectioningPdf(
          doc,
          c.x,
          c.y,
          btSectionDeg,
          pt.btSectioningLabel,
          ptRgb,
          pdfLayerOffsets.btSectionOffset,
        );
      }

      // 2.4. Estais (Âncora / Subsolo)
      const guyingAnchors = resolvePointGuyingAnchors(pt);
      for (const anc of guyingAnchors) {
        const guyAng = isAssemblyLocked
          ? anc.id === 'legacy-guy-1' && !pt.guyingAnchors?.length
            ? anc.angleDeg + rotDeg
            : anc.angleDeg
          : anc.angleDeg;
        const lenScale = Math.max(0.75, Math.min(1.5, (anc.lengthM ?? 6) / 6));
        drawGuyWirePdf(
          doc,
          c.x,
          c.y,
          anc.type ?? 'ANCORA_SOLO',
          guyAng,
          lenScale,
          ptRgb,
          pt.status,
          symbolScale,
          poleClearanceMm,
        );
      }

      // 2.5. Conjunto Axial ND-3.1: Transformador + PR-MT/AT-MT/AT-BT SOMENTE se marcados manualmente
      if (hasTrafo || hasArresterMt || hasGroundingMtHere || hasGroundingBtHere) {
        drawAxialTrafoGroundingMtPdf(
          doc,
          c.x,
          c.y,
          hasTrafo,
          hasArresterMt,
          hasGroundingMtHere,
          hasGroundingBtHere,
          pt.status === 'IMPLANTAR',
          formatCemigTransformerLabel(pt) ?? '',
          rotDeg - 90,
          ptRgb,
          boxFill,
          pt.transformerCategory,
          pt.transformerOwnership,
          pt.status,
          symbolScale,
          poleClearanceMm,
          pdfLayerOffsets.trafoStemExtraOffset,
        );
      }

      if (showSeparateMtGround) {
        const mtSepDeg = resolveEquipmentSideAngleDeg(
          pt.groundingMtSide,
          isAssemblyLocked ? rotDeg : 0,
          rotDeg - 90 + 28,
        );
        drawStandaloneGroundingPdf(doc, c.x, c.y, mtSepDeg, ptRgb, poleClearanceMm, symbolScale, pt.status, 'AT-MT');
      }
      if (showSeparateBtGround) {
        const btSepDeg = resolveEquipmentSideAngleDeg(
          pt.groundingBtSide,
          isAssemblyLocked ? rotDeg : 0,
          rotDeg - 90 - 152,
        );
        drawStandaloneGroundingPdf(doc, c.x, c.y, btSepDeg, ptRgb, poleClearanceMm, symbolScale, pt.status, 'AT-BT');
      }

      // 2.6. Chave Fusível / Câmara e Chave Faca com offset automático
      if (hasFuseSwitch) {
        const swKind: SwitchType =
          pt.switchType === 'CHAVE_CAMARA_EXTINCAO' ? 'CHAVE_CAMARA_EXTINCAO' : 'CHAVE_FUSIVEL';
        drawSwitchSymbolPdf(
          doc,
          c.x,
          c.y,
          swKind,
          fuseDeg,
          switchTag || 'CH-FUS',
          ptRgb,
          boxFill,
          pdfLayerOffsets.fuseSwitchOffset,
        );
      }
      if (hasKnifeSwitch) {
        drawSwitchSymbolPdf(
          doc,
          c.x,
          c.y,
          'CHAVE_FACA',
          knifeDeg,
          switchTag || 'CH-FACA',
          ptRgb,
          boxFill,
          pdfLayerOffsets.knifeSwitchOffset,
        );
      }

      // 2.7. Para-raios BT (PR-BT) na geometria do aterramento
      if (pt.hasSurgeArresterBt) {
        const prBtDeg = isAssemblyLocked
          ? resolvePrBtAngleDeg(pt)
          : resolvePrBtAngleDeg({ ...pt, rotationDeg: 0, blockRotationDeg: 0 });
        drawPrBtSymbolPdf(doc, c.x, c.y, prBtDeg, ptRgb, poleClearanceMm, symbolScale);
      }

      // 2.8. Equipamentos especiais (Religador RA ao longo do vão com offset / Medição BIT)
      if (hasRecloser) {
        const raRad = (primarySpanDeg * Math.PI) / 180;
        const raDist = 4.2 * symbolScale + pdfLayerOffsets.recloserOffset;
        const raStart = rotPt(c.x, c.y, poleClearanceMm, 0, raRad);
        const raPos = rotPt(c.x, c.y, raDist, 0, raRad);
        doc.setDrawColor(...ptRgb);
        doc.setLineWidth(0.28);
        doc.line(raStart.x, raStart.y, raPos.x, raPos.y);
        doc.setFillColor(...boxFill);
        doc.setLineWidth(0.32);
        doc.roundedRect(raPos.x - 1.7, raPos.y - 1.5, 3.4, 3.0, 0.4, 0.4, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.6);
        doc.setTextColor(...ptRgb);
        doc.text('RA', raPos.x, raPos.y + 0.55, { align: 'center' });
      }
      if (pt.specialEquipment?.includes('MEDICAO_BIT')) {
        const bitPos = rotPt(c.x, c.y, 4.8 * symbolScale, 0, ((rotDeg + 90) * Math.PI) / 180);
        doc.setFillColor(...boxFill);
        doc.setDrawColor(...ptRgb);
        doc.setLineWidth(0.3);
        doc.circle(bitPos.x, bitPos.y, 1.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.2);
        doc.setTextColor(...ptRgb);
        doc.text('BIT', bitPos.x, bitPos.y + 0.5, { align: 'center' });
      }

      // 2.9. Bloco do poste (100% idêntico ao CroquiCanvas + manualOffsetUtmX/Y)
      let lblX: number;
      let lblY: number;
      if (manualBox) {
        lblX = manualBox.x;
        lblY = manualBox.y;
      } else {
        const sideSign = idx % 2 === 0 ? 1 : -1;
        const preferredPerpRad = ((primarySpanDeg + sideSign * 90) * Math.PI) / 180;
        const placed = placeSmartBox(c.x, c.y, boxW, boxH, preferredPerpRad);
        lblX = placed.x;
        lblY = placed.y;
      }

      doc.setDrawColor(...ptRgb);
      doc.setLineWidth(0.24);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([0.85, 0.7], 0);
      }
      doc.line(c.x, c.y, lblX + 2.4, lblY + 2.0);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }

      const greenRgb = hexToRgb(CAD_COLORS.GREEN);
      const orangeRgb = hexToRgb(CAD_COLORS.ORANGE);
      const poleStyleOff = resolveLabelWorldOffset(labelOffsets[`pole:${pt.id}`]);
      const styledPoleLines = blockLines.map((ln) => {
        const fontPt =
          ln.role === 'TITLE'
            ? titleFontPt
            : ln.role === 'SUBTITLE'
              ? subFontPt
              : extraFontPt;
        const colorRgb: [number, number, number] =
          ln.role === 'TITLE' || ln.role === 'IMPLANTAR_STRUCT'
            ? ptRgb
            : ln.role === 'SUBTITLE'
              ? poleSubTxt
              : ln.role === 'DISPLACE'
                ? orangeRgb
                : ln.role === 'REMOVAL'
                  ? greenRgb
                  : poleNoteTxt;
        return {
          text: ln.text,
          fontPt,
          bold: ln.role !== 'NOTE',
          colorRgb,
        };
      });
      drawRotatedMultiLineBoxPdf(
        doc,
        lblX + boxW / 2,
        lblY + boxH / 2,
        boxW,
        boxH,
        padX,
        padY,
        lineStep,
        styledPoleLines,
        0,
        poleStyleOff.align ?? 'left',
        boxFill,
        boxFillOpacity,
        ptRgb,
        0.28,
      );

      // 2.10. Rótulo da Luminária IP (`IP NOVA:` em destaque vermelho + `IP EX:` limpo em azul discreto)
      const lumInfo = formatCroquiLuminaireTag(pt);
      if (lumInfo) {
        const isNewIp = lumInfo.status === 'IMPLANTAR';
        const lumRgb: [number, number, number] = isNewIp
          ? [239, 68, 68]
          : lumInfo.status === 'EXISTENTE'
            ? isSatMode
              ? [96, 165, 250]
              : [37, 99, 235]
            : hexToRgb(resolveCadStatusColor(lumInfo.status));
        const ipFontPt = Number(Math.max(4.6, Math.min(6.4, (isNewIp ? 5.3 : 4.9) * labelScale)).toFixed(1));
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(ipFontPt);
        const ipW = Math.max(12, doc.getTextWidth(lumInfo.text) + 3.0);
        const ipH = 3.4;
        const ipOff = resolveLabelWorldOffset(labelOffsets[`ip:${pt.id}`]);
        let ipX: number;
        let ipY: number;
        if (ipOff.isManuallyPositioned || ipOff.hasCustomOffset) {
          const mPos = toMm(pt.easting + ipOff.worldOffsetX, pt.northing + ipOff.worldOffsetY);
          ipX = Math.max(drawX + 1, Math.min(drawX + drawW - ipW - 1, mPos.x));
          ipY = Math.max(drawY + 1, Math.min(drawY + drawH - ipH - 1, mPos.y));
          occupiedBoxes.push({ x1: ipX, y1: ipY, x2: ipX + ipW, y2: ipY + ipH });
        } else {
          const cornerCandidates: Array<[number, number]> = [
            [c.x - ipW - 1.6, c.y - ipH - 1.6],
            [c.x - ipW - 1.6, c.y + 1.8],
            [c.x + 1.8, c.y - ipH - 1.6],
            [c.x + 1.8, c.y + 1.8],
          ];
          let chosen: [number, number] | null = null;
          for (const [cxCand, cyCand] of cornerCandidates) {
            if (
              cxCand >= drawX + 1 &&
              cyCand >= drawY + 1 &&
              cxCand + ipW <= drawX + drawW - 1 &&
              cyCand + ipH <= drawY + drawH - 1
            ) {
              const candBox: OccupiedBox = {
                x1: cxCand,
                y1: cyCand,
                x2: cxCand + ipW,
                y2: cyCand + ipH,
              };
              if (!occupiedBoxes.some((o) => boxesOverlap(candBox, o, 0.5))) {
                chosen = [cxCand, cyCand];
                break;
              }
            }
          }
          if (!chosen) {
            chosen = [
              Math.max(drawX + 1, Math.min(drawX + drawW - ipW - 1, c.x - ipW - 1.6)),
              Math.max(drawY + 1, Math.min(drawY + drawH - ipH - 1, c.y - ipH - 1.6)),
            ];
          }
          ipX = chosen[0];
          ipY = chosen[1];
          occupiedBoxes.push({ x1: ipX, y1: ipY, x2: ipX + ipW, y2: ipY + ipH });
        }

        if (isNewIp) {
          doc.setDrawColor(...lumRgb);
          doc.setLineWidth(0.22);
          if (typeof doc.setLineDashPattern === 'function') {
            doc.setLineDashPattern([0.85, 0.7], 0);
          }
          doc.line(c.x, c.y, ipX + ipW / 2, ipY + ipH / 2);
          if (typeof doc.setLineDashPattern === 'function') {
            doc.setLineDashPattern([], 0);
          }

          drawRotatedSpanLabelPdf(
            doc,
            ipX + ipW / 2,
            ipY + ipH / 2,
            ipW,
            ipH,
            lumInfo.text,
            ipFontPt,
            0,
            boxFill,
            isSatMode ? 0.90 : 1.0,
            lumRgb,
            true,
            ipOff.align ?? 'center',
          );
        } else {
          drawRotatedSpanLabelPdf(
            doc,
            ipX + ipW / 2,
            ipY + ipH / 2,
            ipW,
            ipH,
            lumInfo.text,
            ipFontPt,
            0,
            boxFill,
            1.0,
            lumRgb,
            false,
            ipOff.align ?? 'center',
          );
        }
      }
    }

    // Blocos manuais carimbados da biblioteca CEMIG (cemigBlocks)
    for (const blk of bundle.cemigBlocks ?? []) {
      const c = toMm(blk.easting, blk.northing);
      if (!inDraw(c.x, c.y, 0)) continue;
      const bRgb: [number, number, number] =
        blk.status === 'IMPLANTAR'
          ? [239, 68, 68]
          : blk.status === 'RETIRAR'
            ? [34, 197, 94]
            : blk.status === 'DESLOCAR'
              ? [245, 158, 11]
              : [37, 99, 235];
      const bSc = Math.max(0.5, Math.min(2.5, (blk.scale ?? 1) * symbolScale));
      const bRad = ((blk.rotationDeg ?? 0) * Math.PI) / 180;
      const k = blk.kind;

      if (isFlyTapBlockKind(k)) {
        const ftRgb = resolveFlyTapStatusRgb(blk.status);
        const r = (k === 'FLY_TAP_MT' ? 1.4 : 1.1) * bSc;
        // Anel branco suave para contraste nítido sobre satélite e papel branco
        doc.setFillColor(255, 255, 255);
        doc.circle(c.x, c.y, r + 0.32, 'F');
        // Bolinha sólida preenchida na cor do status (Preto/Vermelho/Verde/Laranja)
        doc.setFillColor(...ftRgb);
        doc.circle(c.x, c.y, r, 'F');

        const ftLabel = (blk.label ?? '').trim();
        if (ftLabel.length > 0) {
          const ftEntry = labelOffsets[`flytap:${blk.id}`];
          const offX =
            ftEntry?.manualOffsetUtmX ??
            ftEntry?.worldOffsetX ??
            blk.labelOffsetX ??
            0;
          const offY =
            ftEntry?.manualOffsetUtmY ??
            ftEntry?.worldOffsetY ??
            blk.labelOffsetY ??
            0;
          const hasOff = Math.hypot(offX, offY) > 0.01;
          const lblFontPt = Number(Math.max(4.4, Math.min(6.0, 4.9 * labelScale)).toFixed(1));
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(lblFontPt);
          const tw = doc.getTextWidth(ftLabel);
          const bw = tw + 2.2;
          const bh = 3.0;
          const lx = hasOff
            ? Math.max(drawX + 1.0, Math.min(drawX + drawW - bw - 1.0, toMm(blk.easting + offX, blk.northing + offY).x - bw / 2))
            : Math.max(drawX + 1.0, Math.min(drawX + drawW - bw - 1.0, c.x + 2.0 * bSc));
          const ly = hasOff
            ? Math.max(drawY + 1.0, Math.min(drawY + drawH - bh - 1.0, toMm(blk.easting + offX, blk.northing + offY).y - bh / 2))
            : Math.max(drawY + 1.0, Math.min(drawY + drawH - bh - 1.0, c.y - 3.4 * bSc));
          const cxLbl = lx + bw / 2;
          const cyLbl = ly + bh / 2;
          if (hasOff && Math.hypot(cxLbl - c.x, cyLbl - c.y) > 2.2) {
            doc.setDrawColor(...ftRgb);
            doc.setLineWidth(0.18);
            doc.line(c.x, c.y, cxLbl, cyLbl);
          }
          doc.setFillColor(255, 255, 255);
          doc.setDrawColor(...ftRgb);
          doc.setLineWidth(0.22);
          doc.roundedRect(lx, ly, bw, bh, 0.7, 0.7, 'FD');
          doc.setTextColor(...ftRgb);
          doc.text(ftLabel, cxLbl, cyLbl + lblFontPt * 0.11, { align: 'center' });
        }
        continue;
      }

      doc.setDrawColor(...bRgb);
      doc.setFillColor(...boxFill);
      doc.setLineWidth(0.32);

      if (k === 'TORRE_LT') {
        for (const [idx, hs] of ([2.4 * bSc, 1.8 * bSc, 1.2 * bSc, 0.6 * bSc] as const).entries()) {
          const sq = [
            [-hs, -hs],
            [hs, -hs],
            [hs, hs],
            [-hs, hs],
          ].map(([px, py]) => rotPt(c.x, c.y, px, py, bRad));
          doc.setLineWidth(idx === 0 ? 0.38 : 0.24);
          doc.lines(
            [
              [sq[1].x - sq[0].x, sq[1].y - sq[0].y],
              [sq[2].x - sq[1].x, sq[2].y - sq[1].y],
              [sq[3].x - sq[2].x, sq[3].y - sq[2].y],
            ],
            sq[0].x,
            sq[0].y,
            [1, 1],
            'S',
            true,
          );
        }
        const d1a = rotPt(c.x, c.y, -2.4 * bSc, -2.4 * bSc, bRad);
        const d1b = rotPt(c.x, c.y, 2.4 * bSc, 2.4 * bSc, bRad);
        const d2a = rotPt(c.x, c.y, 2.4 * bSc, -2.4 * bSc, bRad);
        const d2b = rotPt(c.x, c.y, -2.4 * bSc, 2.4 * bSc, bRad);
        doc.setLineWidth(0.24);
        doc.line(d1a.x, d1a.y, d1b.x, d1b.y);
        doc.line(d2a.x, d2a.y, d2b.x, d2b.y);
      } else if (k === 'CAIXA_PASSAGEM_CAD') {
        drawPoleSymbolPdf(doc, c.x, c.y, 'CAIXA_PASSAGEM', blk.status, bRad, isSatMode, boxFill, { symbolScale: bSc });
      } else if (k === 'CONCRETAGEM') {
        drawPoleSymbolPdf(doc, c.x, c.y, 'CIRCULAR', blk.status, bRad, isSatMode, boxFill, { isConcreted: true, symbolScale: bSc });
      } else if (k === 'POSTE_EXISTENTE' || k === 'POSTE_NOVO' || k === 'POSTE_RETIRAR' || k === 'POSTE_DESLOCAR') {
        drawPoleSymbolPdf(doc, c.x, c.y, 'CIRCULAR', blk.status, bRad, isSatMode, boxFill, { symbolScale: bSc });
      } else if (k === 'TRAFO_MONO' || k === 'TRAFO_TRIFASICO' || k === 'TRAFO_EXCLUSIVO') {
        drawAxialTrafoGroundingMtPdf(
          doc,
          c.x,
          c.y,
          true,
          false,
          false,
          false,
          blk.status === 'IMPLANTAR',
          blk.label ?? '',
          blk.rotationDeg ?? 0,
          bRgb,
          boxFill,
          k === 'TRAFO_EXCLUSIVO' ? 'EXCLUSIVO' : 'NORMAL',
          'CEMIG',
          blk.status,
          bSc,
        );
      } else if (k === 'SECCIONADOR') {
        const s1a = rotPt(c.x, c.y, -0.5 * bSc, -1.2 * bSc, bRad);
        const s1b = rotPt(c.x, c.y, -0.5 * bSc, 1.2 * bSc, bRad);
        const s2a = rotPt(c.x, c.y, 0.5 * bSc, -1.2 * bSc, bRad);
        const s2b = rotPt(c.x, c.y, 0.5 * bSc, 1.2 * bSc, bRad);
        doc.line(s1a.x, s1a.y, s1b.x, s1b.y);
        doc.line(s2a.x, s2a.y, s2b.x, s2b.y);
        if (blk.status === 'IMPLANTAR') {
          doc.roundedRect(c.x - 1.35 * bSc, c.y - 1.75 * bSc, 2.7 * bSc, 3.5 * bSc, 1.3 * bSc, 1.3 * bSc, 'S');
        } else if (blk.status === 'RETIRAR') {
          doc.setDrawColor(34, 197, 94);
          doc.line(c.x - 1.1 * bSc, c.y - 1.2 * bSc, c.x + 1.1 * bSc, c.y + 1.2 * bSc);
          doc.line(c.x + 1.1 * bSc, c.y - 1.2 * bSc, c.x - 1.1 * bSc, c.y + 1.2 * bSc);
        }
      } else if (k === 'ANCORA') {
        const t1 = rotPt(c.x, c.y, -1.6 * bSc, 0, bRad);
        const t2 = rotPt(c.x, c.y, 1.4 * bSc, -0.8 * bSc, bRad);
        const t3 = rotPt(c.x, c.y, 1.4 * bSc, 0.8 * bSc, bRad);
        doc.setFillColor(...bRgb);
        doc.triangle(t1.x, t1.y, t2.x, t2.y, t3.x, t3.y, 'F');
      } else if (k === 'ATERRAMENTO_TEMPORARIO') {
        const p0 = rotPt(c.x, c.y, 0, -1.8 * bSc, bRad);
        const p1 = rotPt(c.x, c.y, 0, 0.3 * bSc, bRad);
        const u1 = rotPt(c.x, c.y, -0.95 * bSc, 1.4 * bSc, bRad);
        const u2 = rotPt(c.x, c.y, -0.95 * bSc, 0.3 * bSc, bRad);
        const u3 = rotPt(c.x, c.y, 0.95 * bSc, 0.3 * bSc, bRad);
        const u4 = rotPt(c.x, c.y, 0.95 * bSc, 1.4 * bSc, bRad);
        doc.line(p0.x, p0.y, p1.x, p1.y);
        doc.line(u1.x, u1.y, u2.x, u2.y);
        doc.line(u2.x, u2.y, u3.x, u3.y);
        doc.line(u3.x, u3.y, u4.x, u4.y);
        if (blk.status === 'IMPLANTAR') doc.circle(c.x, c.y + 0.55 * bSc, 1.55 * bSc, 'S');
      } else if (k === 'ESTAI_DUPLO') {
        drawGuyWirePdf(doc, c.x, c.y, 'ANCORA_SOLO', blk.rotationDeg ?? 0, 0.85, bRgb, blk.status, bSc);
        drawGuyWirePdf(doc, c.x, c.y, 'ANCORA_SOLO', (blk.rotationDeg ?? 0) + 180, 0.85, bRgb, blk.status, bSc);
      } else if (k === 'ESTAI_CRUZ') {
        for (const a of [0, 90, 180, 270]) {
          drawGuyWirePdf(doc, c.x, c.y, 'ANCORA_SOLO', (blk.rotationDeg ?? 0) + a, 0.78, bRgb, blk.status, bSc);
        }
      } else if (k === 'ESTAI_ANCORA') {
        drawGuyWirePdf(doc, c.x, c.y, 'ANCORA_SOLO', blk.rotationDeg ?? 0, 0.95, bRgb, blk.status, bSc);
      } else if (k === 'FIM_REDE_R' || k === 'FIM_REDE_R1' || k === 'FIM_REDE_R2' || k === 'FIM_REDE_S2') {
        doc.circle(c.x, c.y, 1.35 * bSc, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.4 * Math.max(0.8, bSc));
        doc.setTextColor(...bRgb);
        doc.text(k.replace('FIM_REDE_', ''), c.x, c.y + 0.55, { align: 'center' });
      } else {
        doc.circle(c.x, c.y, 1.5 * bSc, 'FD');
      }

      const bLbl = blk.label || blk.kind.replace(/_/g, ' ');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.8);
      doc.setTextColor(...bRgb);
      doc.text(bLbl, c.x + 2.2 * bSc, c.y - 1.2 * bSc);
    }

    // Fly-Taps automáticos vindos das Travessias MT/BT (hasFlyTap === true)
    for (const nc of bundle.project.networkCrossings ?? []) {
      const marker = resolveNetworkCrossingFlyTapMarker(nc, bundle.points);
      if (!marker) continue;
      const mc = toMm(marker.easting, marker.northing);
      if (!inDraw(mc.x, mc.y, 0)) continue;
      const ftRgb = resolveFlyTapStatusRgb(marker.status);
      const r = (marker.levelLabel === 'BT' ? 1.1 : 1.4) * symbolScale;
      doc.setFillColor(255, 255, 255);
      doc.circle(mc.x, mc.y, r + 0.32, 'F');
      doc.setFillColor(...ftRgb);
      doc.circle(mc.x, mc.y, r, 'F');

      const ncEntry = labelOffsets[`flytap-nc:${nc.id}`];
      const offX = ncEntry?.manualOffsetUtmX ?? ncEntry?.worldOffsetX ?? 0;
      const offY = ncEntry?.manualOffsetUtmY ?? ncEntry?.worldOffsetY ?? 0;
      const hasOff = Math.hypot(offX, offY) > 0.01;
      const lblFontPt = Number(Math.max(4.4, Math.min(6.0, 4.9 * labelScale)).toFixed(1));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(lblFontPt);
      const tw = doc.getTextWidth(marker.defaultLabel);
      const bw = tw + 2.2;
      const bh = 3.0;
      const lx = hasOff
        ? Math.max(drawX + 1.0, Math.min(drawX + drawW - bw - 1.0, toMm(marker.easting + offX, marker.northing + offY).x - bw / 2))
        : Math.max(drawX + 1.0, Math.min(drawX + drawW - bw - 1.0, mc.x + 2.0 * symbolScale));
      const ly = hasOff
        ? Math.max(drawY + 1.0, Math.min(drawY + drawH - bh - 1.0, toMm(marker.easting + offX, marker.northing + offY).y - bh / 2))
        : Math.max(drawY + 1.0, Math.min(drawY + drawH - bh - 1.0, mc.y - 3.4 * symbolScale));
      const cxLbl = lx + bw / 2;
      const cyLbl = ly + bh / 2;
      if (hasOff && Math.hypot(cxLbl - mc.x, cyLbl - mc.y) > 2.2) {
        doc.setDrawColor(...ftRgb);
        doc.setLineWidth(0.18);
        doc.line(mc.x, mc.y, cxLbl, cyLbl);
      }
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...ftRgb);
      doc.setLineWidth(0.22);
      doc.roundedRect(lx, ly, bw, bh, 0.7, 0.7, 'FD');
      doc.setTextColor(...ftRgb);
      doc.text(marker.defaultLabel, cxLbl, cyLbl + lblFontPt * 0.11, { align: 'center' });
    }

    // ========================================================================
    // ITEM 4: PODAS (PD-001, PD-002...) — SÍMBOLO ÁRVORE VERDE + CAIXA ID/ESPÉCIE/DISTÂNCIA
    // ========================================================================
    for (const pd of bundle.prunings ?? []) {
      const c = toMm(pd.easting, pd.northing);
      if (!inDraw(c.x, c.y, 0)) continue;

      drawTreeSymbolPdf(doc, c.x, c.y);

      const shortSpecies = pd.species.split('(')[0].trim().slice(0, 16);
      const actionLabel =
        pd.pruningType === 'SUPRESSAO'
          ? 'PODAR (Supressao)'
          : pd.pruningType === 'PESADA'
            ? 'PODAR (Pesada)'
            : 'PODAR';
      const pdLine1 = `${pd.code} | ${shortSpecies}`;
      const pdLine2 = `${actionLabel} - MT ${pd.distanceMtM}m`;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.6);
      const w1 = doc.getTextWidth(pdLine1);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.1);
      const w2 = doc.getTextWidth(pdLine2);
      const pdW = Math.max(22, Math.min(44, Math.max(w1, w2) + 4.0));
      const pdH = 6.8;

      const pdOff = resolveLabelWorldOffset(labelOffsets[`pruning:${pd.id}`]);
      const pdPos =
        pdOff.isManuallyPositioned || pdOff.hasCustomOffset
          ? {
              x: Math.max(
                drawX + 1,
                Math.min(
                  drawX + drawW - pdW - 1,
                  toMm(pd.easting + pdOff.worldOffsetX, pd.northing + pdOff.worldOffsetY).x,
                ),
              ),
              y: Math.max(
                drawY + 1,
                Math.min(
                  drawY + drawH - pdH - 1,
                  toMm(pd.easting + pdOff.worldOffsetX, pd.northing + pdOff.worldOffsetY).y,
                ),
              ),
            }
          : placeSmartBox(c.x, c.y, pdW, pdH);

      if (pdOff.isManuallyPositioned || pdOff.hasCustomOffset) {
        occupiedBoxes.push({ x1: pdPos.x, y1: pdPos.y, x2: pdPos.x + pdW, y2: pdPos.y + pdH });
      }

      const pdNearX = Math.max(pdPos.x, Math.min(pdPos.x + pdW, c.x));
      const pdNearY = Math.max(pdPos.y, Math.min(pdPos.y + pdH, c.y));
      doc.setDrawColor(22, 163, 74);
      doc.setLineWidth(0.26);
      doc.line(c.x, c.y, pdNearX, pdNearY);

      drawRotatedMultiLineBoxPdf(
        doc,
        pdPos.x + pdW / 2,
        pdPos.y + pdH / 2,
        pdW,
        pdH,
        1.9,
        0.95,
        2.8,
        [
          { text: pdLine1, fontPt: 5.6, bold: true, colorRgb: [22, 163, 74] },
          { text: pdLine2, fontPt: 5.1, bold: false, colorRgb: txtMain },
        ],
        pdOff.rotation ?? 0,
        pdOff.align ?? 'left',
        boxFill,
        1.0,
        [22, 163, 74],
        0.32,
      );
    }

    // ========================================================================
    // ITEM 5: AFASTAMENTOS PREDIAIS (AF-001, AF-002...) — RETÂNGULO TRACEJADO + ETIQUETA
    // ========================================================================
    for (const { record, footprint } of clearanceFootprints) {
      const polyMm = footprint.buildingPoly.map((pt) => toMm(pt.easting, pt.northing));
      if (polyMm.length < 3) continue;
      const anyInside = polyMm.some((p) => inDraw(p.x, p.y, 8));
      if (!anyInside) continue;

      const afRgb: [number, number, number] = footprint.unsafe
        ? [239, 68, 68]
        : [245, 158, 11];

      const hasAlpha = setPdfOpacity(doc, 0.16);
      if (hasAlpha) {
        doc.setFillColor(...afRgb);
        const relDeltas: Array<[number, number]> = [];
        for (let i = 1; i < polyMm.length; i++) {
          relDeltas.push([polyMm[i].x - polyMm[i - 1].x, polyMm[i].y - polyMm[i - 1].y]);
        }
        doc.lines(relDeltas, polyMm[0].x, polyMm[0].y, [1, 1], 'F', true);
        setPdfOpacity(doc, 1.0);
      }

      doc.setDrawColor(...afRgb);
      doc.setLineWidth(0.42);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([2.0, 1.1], 0);
      }
      for (let i = 0; i < polyMm.length; i++) {
        const a = polyMm[i];
        const b = polyMm[(i + 1) % polyMm.length];
        const seg = clipSegmentToRect(a.x, a.y, b.x, b.y, drawX, drawY, drawX + drawW, drawY + drawH);
        if (seg) doc.line(seg[0], seg[1], seg[2], seg[3]);
      }

      if (footprint.avancoPoly && footprint.avancoPoly.length >= 3) {
        const avMm = footprint.avancoPoly.map((pt) => toMm(pt.easting, pt.northing));
        doc.setDrawColor(249, 115, 22);
        doc.setLineWidth(0.32);
        for (let i = 0; i < avMm.length; i++) {
          const a = avMm[i];
          const b = avMm[(i + 1) % avMm.length];
          const seg = clipSegmentToRect(a.x, a.y, b.x, b.y, drawX, drawY, drawX + drawW, drawY + drawH);
          if (seg) doc.line(seg[0], seg[1], seg[2], seg[3]);
        }
      }
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }

      const anchorMm = toMm(footprint.labelAnchor.easting, footprint.labelAnchor.northing);
      const afTxt =
        footprint.summaryText.length > 52
          ? `${footprint.summaryText.slice(0, 51)}…`
          : footprint.summaryText;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.4);
      const afW = Math.max(24, Math.min(58, doc.getTextWidth(afTxt) + 4.2));
      const afH = 4.2;

      const clOff = resolveLabelWorldOffset(labelOffsets[`clearance:${record.id}`]);
      let afX: number;
      let afY: number;
      if (clOff.isManuallyPositioned || clOff.hasCustomOffset) {
        const mPos = toMm(
          footprint.labelAnchor.easting + clOff.worldOffsetX,
          footprint.labelAnchor.northing + clOff.worldOffsetY,
        );
        afX = Math.max(drawX + 1, Math.min(drawX + drawW - afW - 1, mPos.x - afW / 2));
        afY = Math.max(drawY + 1, Math.min(drawY + drawH - afH - 1, mPos.y - afH / 2));
        occupiedBoxes.push({ x1: afX, y1: afY, x2: afX + afW, y2: afY + afH });
      } else {
        const placed = placeSmartBox(anchorMm.x, anchorMm.y, afW, afH);
        afX = placed.x;
        afY = placed.y;
      }

      const afNearX = Math.max(afX, Math.min(afX + afW, anchorMm.x));
      const afNearY = Math.max(afY, Math.min(afY + afH, anchorMm.y));
      doc.setDrawColor(...afRgb);
      doc.setLineWidth(0.25);
      doc.line(anchorMm.x, anchorMm.y, afNearX, afNearY);

      drawRotatedSpanLabelPdf(
        doc,
        afX + afW / 2,
        afY + afH / 2,
        afW,
        afH,
        afTxt,
        5.4,
        ((clOff.rotation ?? 0) * Math.PI) / 180,
        boxFill,
        1.0,
        afRgb,
        true,
        clOff.align ?? 'center',
      );
    }

    // Textos livres na janela da folha (respeitando manualOffsetUtmX/Y)
    for (const ann of bundle.annotations ?? []) {
      if (!ann.text) continue;
      const e =
        ann.utmE ??
        (Math.abs(ann.lat) > 90
          ? ann.lat
          : latLngToUtm(ann.lat, ann.lng, bundle.project.utmZone).easting);
      const n =
        ann.utmN ??
        (Math.abs(ann.lng) > 180
          ? ann.lng
          : latLngToUtm(ann.lat, ann.lng, bundle.project.utmZone).northing);
      const annOff = resolveLabelWorldOffset(labelOffsets[`ann:${ann.id}`]);
      const c =
        annOff.isManuallyPositioned || annOff.hasCustomOffset
          ? toMm(e + annOff.worldOffsetX, n + annOff.worldOffsetY)
          : toMm(e, n);
      if (!inDraw(c.x, c.y, 0)) continue;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      const annW = Math.max(12, doc.getTextWidth(ann.text) + 3.8);
      const annH = 4.0;
      const ax = Math.max(drawX + 1, Math.min(drawX + drawW - annW - 1, c.x - 1));
      const ay = Math.max(drawY + 1, Math.min(drawY + drawH - annH - 1, c.y - annH + 1));
      drawRotatedSpanLabelPdf(
        doc,
        ax + annW / 2,
        ay + annH / 2,
        annW,
        annH,
        ann.text,
        6.2,
        ((annOff.rotation ?? 0) * Math.PI) / 180,
        boxFill,
        1.0,
        [245, 158, 11],
        true,
        annOff.align ?? 'left',
        txtMain,
      );
    }

    // Etiquetas técnicas das cercas (tipo + extensão calculada em metros) sem cobrir postes
    for (const item of visibleFenceLabels) {
      const { fn, geom, clipMidX, clipMidY, upNx, upNy } = item;
      const labelTxt = formatFenceTechnicalLabel(fn, geom.totalLengthM);
      const fontPt = Number(Math.max(4.6, Math.min(6.2, 5.2 * labelScale)).toFixed(1));
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontPt);
      const textW = doc.getTextWidth(labelTxt);
      const bw = Math.min(drawW - 6, textW + 3.4);
      const bh = 3.7;

      const fenceOff = resolveLabelWorldOffset(labelOffsets[`fence:${fn.id}`]);
      let bx: number;
      let by: number;
      if (fenceOff.isManuallyPositioned || fenceOff.hasCustomOffset) {
        const mPos = toMm(
          geom.anchorEasting + fenceOff.worldOffsetX,
          geom.anchorNorthing + fenceOff.worldOffsetY,
        );
        bx = Math.max(drawX + 1.2, Math.min(drawX + drawW - bw - 1.2, mPos.x - bw / 2));
        by = Math.max(drawY + 1.2, Math.min(drawY + drawH - bh - 1.2, mPos.y - bh / 2));
        const baseAnchorMm = toMm(geom.anchorEasting, geom.anchorNorthing);
        if (
          inDraw(baseAnchorMm.x, baseAnchorMm.y, 0.5) &&
          Math.hypot(mPos.x - baseAnchorMm.x, mPos.y - baseAnchorMm.y) > 2.5
        ) {
          const nearX = Math.max(bx, Math.min(bx + bw, baseAnchorMm.x));
          const nearY = Math.max(by, Math.min(by + bh, baseAnchorMm.y));
          doc.setDrawColor(isSatMode ? 56 : 30, isSatMode ? 189 : 58, isSatMode ? 248 : 138);
          doc.setLineWidth(0.2);
          doc.line(baseAnchorMm.x, baseAnchorMm.y, nearX, nearY);
        }
        occupiedBoxes.push({ x1: bx, y1: by, x2: bx + bw, y2: by + bh });
      } else {
        const preferredRad = Math.atan2(upNy, upNx);
        const placed = placeSmartBox(clipMidX, clipMidY, bw, bh, preferredRad);
        bx = placed.x;
        by = placed.y;
      }

      const fenceTextRgb: [number, number, number] = isSatMode ? [255, 255, 255] : [30, 58, 138];
      const fenceBorderRgb: [number, number, number] = isSatMode ? [56, 189, 248] : [30, 58, 138];
      const fenceFillRgb: [number, number, number] = isSatMode ? [15, 23, 42] : [255, 255, 255];
      drawRotatedSpanLabelPdf(
        doc,
        bx + bw / 2,
        by + bh / 2,
        bw,
        bh,
        labelTxt,
        fontPt,
        ((fenceOff.rotation ?? 0) * Math.PI) / 180,
        fenceFillRgb,
        1.0,
        fenceBorderRgb,
        true,
        fenceOff.align ?? 'center',
        fenceTextRgb,
      );
    }

    // Linhas de Corte Técnico (Match Lines perpendiculares ao vão + etiqueta deslocada fora dos postes)
    if (sheet.prevSheet) {
      drawMatchLineOnSheet(
        doc,
        sheet.prevSheet,
        'IN',
        toMm,
        mmPerME,
        drawX,
        drawY,
        drawW,
        drawH,
        occupiedBoxes,
        poleCentersMm,
      );
    }
    if (sheet.nextSheet) {
      drawMatchLineOnSheet(
        doc,
        sheet.nextSheet,
        'OUT',
        toMm,
        mmPerME,
        drawX,
        drawY,
        drawW,
        drawH,
        occupiedBoxes,
        poleCentersMm,
      );
    }
    for (const br of sheet.branchLinks ?? []) {
      drawMatchLineOnSheet(
        doc,
        br,
        'OUT',
        toMm,
        mmPerME,
        drawX,
        drawY,
        drawW,
        drawH,
        occupiedBoxes,
        poleCentersMm,
      );
    }

    // Mini Planta de Articulação (Key Plan) no canto superior esquerdo interno
    if (plan.sheets.length > 1) {
      const kx = drawX + 3;
      const ky = drawY + 3;
      const kw = 46;
      const kh = 26;
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.35);
      doc.rect(kx, ky, kw, kh, 'FD');
      doc.setFillColor(15, 23, 42);
      doc.rect(kx, ky, kw, 4.0, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.0);
      doc.setTextColor(245, 158, 11);
      doc.text('PLANTA DE ARTICULAÇÃO (KEY PLAN)', kx + kw / 2, ky + 2.8, {
        align: 'center',
      });

      const pb = plan.projectBounds;
      const kSpanE = Math.max(20, pb.maxE - pb.minE + 60);
      const kSpanN = Math.max(20, pb.maxN - pb.minN + 60);
      const kScale = Math.min((kw - 4) / kSpanE, (kh - 6.5) / kSpanN);
      const kOffX = kx + (kw - kSpanE * kScale) / 2;
      const kOffY = ky + 4.8 + (kh - 5.6 - kSpanN * kScale) / 2;
      const toKey = (e: number, n: number) => ({
        x: kOffX + (e - (pb.minE - 30)) * kScale,
        y: kOffY + (pb.maxN + 30 - n) * kScale,
      });

      doc.setDrawColor(37, 99, 235);
      doc.setLineWidth(0.32);
      for (const sp of bundle.spans) {
        const ep = resolveSpanEndpoints(sp, ptMap);
        if (!ep) continue;
        const ka = toKey(ep.start.easting, ep.start.northing);
        const kb = toKey(ep.end.easting, ep.end.northing);
        doc.line(ka.x, ka.y, kb.x, kb.y);
      }

      for (const s of plan.sheets) {
        const tl = toKey(s.minE, s.maxN);
        const br = toKey(s.maxE, s.minN);
        const isCur = s.index === sheet.index;
        const rw = Math.max(2.2, br.x - tl.x);
        const rh = Math.max(1.8, br.y - tl.y);
        if (isCur) {
          doc.setFillColor(254, 243, 199);
          doc.setDrawColor(245, 158, 11);
          doc.setLineWidth(0.6);
          doc.rect(tl.x, tl.y, rw, rh, 'FD');
        } else {
          doc.setDrawColor(100, 116, 139);
          doc.setLineWidth(0.22);
          doc.rect(tl.x, tl.y, rw, rh, 'S');
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.2);
        doc.setTextColor(isCur ? 180 : 71, isCur ? 83 : 85, isCur ? 9 : 105);
        doc.text(
          String(s.index).padStart(2, '0'),
          tl.x + rw / 2,
          tl.y + rh / 2 + 1.1,
          { align: 'center' },
        );
      }
    }

    // Norte Geográfico (N) no canto superior direito interno
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.3);
    doc.circle(northX, northY, 4.0, 'FD');
    doc.setFillColor(239, 68, 68);
    doc.triangle(northX, northY - 3.1, northX - 1.2, northY + 1.2, northX + 1.2, northY + 1.2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(15, 23, 42);
    doc.text('N', northX, northY - 4.4, { align: 'center' });

    // Legenda fixa compacta com as 4 cores reais do Havoc no canto inferior esquerdo interno
    {
      const items: Array<{ label: string; rgb: [number, number, number] }> = [
        { label: 'Existente', rgb: resolveCemigPoleStatusRgb('EXISTENTE') },
        { label: 'Implantar / Nova', rgb: resolveCemigPoleStatusRgb('IMPLANTAR') },
        { label: 'Retirar', rgb: resolveCemigPoleStatusRgb('RETIRAR') },
        { label: 'Deslocar', rgb: resolveCemigPoleStatusRgb('DESLOCAR') },
      ];
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.8);
      const itemWidths = items.map((it) => 3.4 + doc.getTextWidth(it.label) + 3.2);
      const totalItemsW = itemWidths.reduce((acc, w) => acc + w, 0);
      const lgX = drawX + 2.4;
      const lgY = drawY + drawH - 7.6;
      const lgW = totalItemsW + 3.6;
      const lgH = 5.4;
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.28);
      doc.roundedRect(lgX, lgY, lgW, lgH, 0.8, 0.8, 'FD');
      const dotY = lgY + lgH / 2;
      let cursorX = lgX + 2.6;
      items.forEach((it, idx) => {
        doc.setFillColor(...it.rgb);
        doc.circle(cursorX + 1.0, dotY, 1.05, 'F');
        doc.setTextColor(15, 23, 42);
        doc.text(it.label, cursorX + 2.9, dotY + 0.85);
        cursorX += itemWidths[idx];
      });
    }

    // Moldura técnica externa exata da janela útil
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.5);
    doc.rect(drawX, drawY, drawW, drawH, 'S');

    // Carimbo Inferior Limpo (enquadrado estritamente dentro das margens esquerda, direita e inferior)
    if (includeStamp) {
      const stampTop = drawY + drawH + stampGap;
      const padX = 2.0;
      const headerH = 4.4;
      const row1H = 4.9;
      const row2H = 4.9;
      const row3H = 4.8;
      const footerH = stampHeight - headerH - row1H - row2H - row3H;

      const yHeader = stampTop;
      const yRow1 = yHeader + headerH;
      const yRow2 = yRow1 + row1H;
      const yRow3 = yRow2 + row2H;
      const yFooter = yRow3 + row3H;

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.35);
      doc.rect(drawX, stampTop, drawW, stampHeight, 'FD');

      // Faixa superior escura (Título + Modo/Folha/DPI à direita sem sobreposição)
      doc.setFillColor(15, 23, 42);
      doc.rect(drawX, yHeader, drawW, headerH, 'F');
      const modeBadge = `${isSatMode ? 'SATÉLITE' : 'CAD LIMPO'} • ${sheet.format} ${isLandscape ? 'PAISAGEM' : 'RETRATO'} • 300 DPI`;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.4);
      const badgeW = doc.getTextWidth(modeBadge);
      doc.setTextColor(226, 232, 240);
      doc.text(modeBadge, drawX + drawW - padX, yHeader + 3.05, { align: 'right' });

      doc.setTextColor(245, 158, 11);
      drawFittedCellText(
        doc,
        `HAVOC • ${HAVOC_CEMIG_HEADER_TITLE}`,
        drawX + padX,
        yHeader + 3.05,
        Math.max(20, drawW - padX * 2 - badgeW - 4),
        5.9,
        4.1,
      );

      // Linhas divisórias horizontais e verticais
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.22);
      doc.line(drawX, yRow2, drawX + drawW, yRow2);
      doc.line(drawX, yRow3, drawX + drawW, yRow3);
      doc.line(drawX, yFooter, drawX + drawW, yFooter);

      // Linha 1: Obra | OS | Município/Clima
      const r1w1 = drawW * 0.50;
      const r1w2 = drawW * 0.17;
      const r1x2 = drawX + r1w1;
      const r1x3 = r1x2 + r1w2;
      doc.line(r1x2, yRow1, r1x2, yRow2);
      doc.line(r1x3, yRow1, r1x3, yRow2);

      const osDisplay = (bundle.project.serviceOrder || '').trim() || '-';
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      drawFittedCellText(
        doc,
        `SERVIÇO / OBRA: ${bundle.project.name || '-'}`,
        drawX + padX,
        yRow1 + 3.4,
        r1w1 - padX * 2,
        6.3,
        4.4,
      );
      drawFittedCellText(
        doc,
        `OS: ${osDisplay}`,
        r1x2 + padX,
        yRow1 + 3.4,
        r1w2 - padX * 2,
        6.3,
        4.4,
      );
      doc.setFont('helvetica', 'normal');
      drawFittedCellText(
        doc,
        `MUN.: ${resolveProjectMunicipality(bundle.project) || '-'}  |  ${formatWeatherReportSummary(bundle.project, bundle.weather)}`,
        r1x3 + padX,
        yRow1 + 3.4,
        drawX + drawW - r1x3 - padX * 2,
        5.8,
        4.2,
      );

      // Linha 2: Datum | Escala | Postes | Extensão Total (m)
      const r2w1 = drawW * 0.27;
      const r2w2 = drawW * 0.22;
      const r2w3 = drawW * 0.26;
      const r2x2 = drawX + r2w1;
      const r2x3 = r2x2 + r2w2;
      const r2x4 = r2x3 + r2w3;
      doc.line(r2x2, yRow2, r2x2, yRow3);
      doc.line(r2x3, yRow2, r2x3, yRow3);
      doc.line(r2x4, yRow2, r2x4, yRow3);

      const totalSpanDisplay =
        totalSpanM > 0 && totalSpanM < 1
          ? `${totalSpanM.toFixed(1)} m`
          : `${Math.round(totalSpanM)} m`;
      doc.setFont('helvetica', 'normal');
      drawFittedCellText(
        doc,
        `DATUM: ${bundle.project.datum} UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`,
        drawX + padX,
        yRow2 + 3.4,
        r2w1 - padX * 2,
        6.0,
        4.2,
      );
      drawFittedCellText(
        doc,
        `ESCALA: ${plan.scaleLabel} (Escala Real)`,
        r2x2 + padX,
        yRow2 + 3.4,
        r2w2 - padX * 2,
        6.0,
        4.2,
      );
      drawFittedCellText(
        doc,
        `POSTES TRECHO: ${sheetPointsCount} / TOTAL: ${bundle.points.length}`,
        r2x3 + padX,
        yRow2 + 3.4,
        r2w3 - padX * 2,
        6.0,
        4.2,
      );
      doc.setFont('helvetica', 'bold');
      drawFittedCellText(
        doc,
        `EXTENSÃO TOTAL: ${totalSpanDisplay}`,
        r2x4 + padX,
        yRow2 + 3.4,
        drawX + drawW - r2x4 - padX * 2,
        6.1,
        4.2,
      );

      // Linha 3: Responsável Técnico | CREA/CFT | ART/TRT | Data | Folha
      const r3w1 = drawW * 0.34;
      const r3w2 = drawW * 0.20;
      const r3w3 = drawW * 0.18;
      const r3w4 = drawW * 0.14;
      const r3x2 = drawX + r3w1;
      const r3x3 = r3x2 + r3w2;
      const r3x4 = r3x3 + r3w3;
      const r3x5 = r3x4 + r3w4;
      doc.line(r3x2, yRow3, r3x2, yFooter);
      doc.line(r3x3, yRow3, r3x3, yFooter);
      doc.line(r3x4, yRow3, r3x4, yFooter);
      doc.line(r3x5, yRow3, r3x5, yFooter);

      doc.setFont('helvetica', 'normal');
      drawFittedCellText(
        doc,
        `RESP. TÉCNICO: ${respName}`,
        drawX + padX,
        yRow3 + 3.3,
        r3w1 - padX * 2,
        6.0,
        4.2,
      );
      drawFittedCellText(
        doc,
        `CREA/CFT: ${respCrea}`,
        r3x2 + padX,
        yRow3 + 3.3,
        r3w2 - padX * 2,
        6.0,
        4.2,
      );
      drawFittedCellText(
        doc,
        `ART/TRT: ${respArt}`,
        r3x3 + padX,
        yRow3 + 3.3,
        r3w3 - padX * 2,
        6.0,
        4.2,
      );
      drawFittedCellText(
        doc,
        `DATA: ${todayStr}`,
        r3x4 + padX,
        yRow3 + 3.3,
        r3w4 - padX * 2,
        6.0,
        4.2,
      );
      doc.setFont('helvetica', 'bold');
      drawFittedCellText(
        doc,
        `FOLHA: ${sheet.sheetCode}`,
        r3x5 + padX,
        yRow3 + 3.3,
        drawX + drawW - r3x5 - padX * 2,
        6.0,
        4.2,
      );

      // Linha 4: Faixa inferior de autoria
      doc.setFillColor(241, 245, 249);
      doc.rect(drawX, yFooter, drawW, footerH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(71, 85, 105);
      drawFittedCellText(
        doc,
        HAVOC_AUTHORSHIP_FOOTER,
        drawX + padX,
        yFooter + footerH * 0.72,
        drawW - padX * 2,
        5.7,
        4.1,
      );

      // Contorno externo nítido do carimbo
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.35);
      doc.rect(drawX, stampTop, drawW, stampHeight, 'S');
    }
  });

  return doc.output('blob');
}

export async function generateCroquiMultipagePdf(
  bundle: ExportBundle,
  options: CroquiMultipagePdfOptions,
): Promise<CroquiMultipagePdfResult> {
  const plan = planDynamicA4CorridorSheets({
    project: bundle.project,
    points: bundle.points,
    spans: bundle.spans,
    prunings: bundle.prunings,
    clearances: bundle.clearances,
    preferredScaleDenom: options.scaleDenom,
    sheetFormat: options.sheetFormat,
    orientation: options.orientation,
    marginMm: options.marginMm,
    includeCemigStamp: options.includeCemigStamp,
  });

  const provider: SatelliteProvider = options.satelliteProvider ?? 'GOOGLE_HYBRID';
  const marginMm = Math.max(6, options.marginMm ?? 10);
  const stampHeight = options.includeCemigStamp === false ? 0 : PDF_STAMP_HEIGHT_MM;
  const stampGap = options.includeCemigStamp === false ? 0 : PDF_STAMP_GAP_MM;
  const satelliteBackdrops: Array<string | null> = [];

  for (let i = 0; i < plan.sheets.length; i++) {
    const sheet = plan.sheets[i];
    const { pageW, pageH } = getSheetPageSizeMm(sheet);
    const drawW = Math.max(40, pageW - marginMm * 2);
    const drawH = Math.max(40, pageH - marginMm * 2 - stampHeight - stampGap);
    options.onProgress?.(i + 1, plan.sheets.length, sheet.sheetCode);
    if (options.mode === 'SATELLITE') {
      const dataUrl = await renderSheetSatelliteBackdropDataUrl(
        sheet,
        drawW,
        drawH,
        bundle.project.utmZone || 23,
        bundle.project.utmHemisphere || 'S',
        provider,
      );
      satelliteBackdrops.push(dataUrl);
    } else {
      satelliteBackdrops.push(null);
    }
  }

  const blob = renderCroquiPdfPages(bundle, plan, options, satelliteBackdrops);
  return { blob, plan };
}

export function generateCroquiMultipagePdfSync(
  bundle: ExportBundle,
  options: CroquiMultipagePdfOptions,
): CroquiMultipagePdfResult {
  const plan = planDynamicA4CorridorSheets({
    project: bundle.project,
    points: bundle.points,
    spans: bundle.spans,
    prunings: bundle.prunings,
    clearances: bundle.clearances,
    preferredScaleDenom: options.scaleDenom,
    sheetFormat: options.sheetFormat,
    orientation: options.orientation,
    marginMm: options.marginMm,
    includeCemigStamp: options.includeCemigStamp,
  });
  const blob = renderCroquiPdfPages(
    bundle,
    plan,
    options,
    plan.sheets.map(() => null),
  );
  return { blob, plan };
}
