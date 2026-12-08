import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import {
  HAVOC_AUTHORSHIP_FOOTER,
  HAVOC_CEMIG_HEADER_TITLE,
  formatCleanLuminaireBalloon,
  formatRemoPoleSpec,
} from '../remoCemigFormatting';
import { resolveLabelWorldOffset } from '../croquiViewport';
import {
  PAVEMENT_CUT_LABELS,
  POLE_TYPE_LABELS,
  buildQuantitativeSummary,
  computeVertexDeflections,
  resolveEffectiveSpanLengthM,
} from '../deflectionAndSummary';
import { CROSSING_TYPES } from '../cemigNormsCatalog';
import { latLngToUtm } from '../coords';
import { sanitizeFilename } from './downloadHelper';
import { generateDxfString } from './dxfExporter';
import { generateKmlString } from './kmlExporter';
import { generateCsvString } from './spreadsheetExporter';
import { collectAllProjectPhotos } from './photoGalleryExporter';
import {
  drawBuildingClearanceCrossSectionPdf,
  drawBuildingClearanceMiniPlanPdf,
  type BuildingClearanceDrawingData,
} from './buildingClearanceDrawings';
import { dataUrlToUint8Array, type ExportBundle } from './types';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const OBSTACLE_LABELS: Record<string, string> = {
  RESIDENCIAL: 'Residencial (Sacada / Janela / Fachada)',
  COMERCIAL_MARQUISE: 'Comercial / Marquise / Toldo',
  GALPAO_COBERTURA: 'Galpão / Cobertura Metálica',
  MURO_ESTRUTURA: 'Muro / Estrutura Metálica',
};

const VOLTAGE_LABELS: Record<string, string> = {
  BT: 'Baixa Tensão (BT)',
  MT_CONVENCIONAL: 'Média Tensão Convencional (MT)',
  MT_COMPACTA: 'Média Tensão Compacta (Rede Protegida)',
};

const NORMATIVE_LABELS: Record<string, string> = {
  CONFORME: 'Conforme (Afastamento Regulamentar)',
  IRREGULAR_RISCO: 'Irregular / Risco de Contato (Requer Afastamento)',
  CRITICO_EMERGENCIAL: 'Crítico / Emergencial (Intervenção Imediata)',
};

const SOLUTION_LABELS: Record<string, string> = {
  ESTRUTURA_BECO: 'Estrutura de Afastamento / Beco (B1–B4)',
  REDE_COMPACTA: 'Conversão para Rede Compacta',
  DESLOCAMENTO_POSTE: 'Deslocamento de Poste / Travessia',
  ISOLAMENTO_PROVISORIO: 'Isolamento Provisório / Adequação',
};

export interface ConsolidatedPruningEntry {
  podaId: string;
  refId: string;
  sourceKind: 'PRUNING_RECORD' | 'POINT_TAG' | 'SPAN_VEG';
  referenceCode: string;
  pruningKindLabel: string;
  severity: 'LEVE' | 'PESADA';
  easting: number;
  northing: number;
  elevation: number;
  lat: number;
  lng: number;
  lineCoords?: Array<{ lat: number; lng: number; elevation: number }>;
  notes: string;
  photos: string[];
}

export function collectConsolidatedPrunings(
  bundle: ExportBundle,
): ConsolidatedPruningEntry[] {
  const entries: ConsolidatedPruningEntry[] = [];
  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  const photosByPoint = new Map<string, string[]>();
  for (const ph of bundle.photos) {
    const src = ph.dataUrl || ph.thumbnailDataUrl;
    if (!src || !src.startsWith('data:image/')) continue;
    const arr = photosByPoint.get(ph.pointId) ?? [];
    arr.push(src);
    photosByPoint.set(ph.pointId, arr);
  }

  let seq = 1;
  const nextId = () => `PODA-${String(seq++).padStart(2, '0')}`;

  for (const pd of bundle.prunings) {
    const list =
      pd.photos && pd.photos.length > 0
        ? pd.photos
            .map((x) => x.dataUrl || x.thumbnailDataUrl || '')
            .filter((s) => s.startsWith('data:image/'))
        : pd.photoDataUrl && pd.photoDataUrl.startsWith('data:image/')
          ? [pd.photoDataUrl]
          : [];
    entries.push({
      podaId: nextId(),
      refId: (pd.code || pd.id).replace(/[^a-zA-Z0-9_-]+/g, '_'),
      sourceKind: 'PRUNING_RECORD',
      referenceCode: pd.code,
      pruningKindLabel:
        pd.pruningType === 'SUPRESSAO'
          ? 'Supressão / Pesada'
          : pd.networkRisk === 'CONTATO_MT' || pd.networkRisk === 'CONTATO_BT'
            ? 'Contato na Rede (Urgente)'
            : pd.pruningType === 'PESADA'
              ? 'Poda Pesada'
              : 'Poda Leve / Condução',
      severity:
        pd.pruningType === 'SUPRESSAO' ||
        pd.pruningType === 'PESADA' ||
        pd.networkRisk === 'CONTATO_MT' ||
        pd.networkRisk === 'CONTATO_BT'
          ? 'PESADA'
          : 'LEVE',
      easting: pd.easting,
      northing: pd.northing,
      elevation: pd.elevation,
      lat: pd.lat,
      lng: pd.lng,
      notes: `${pd.species ? `${pd.species}. ` : ''}${pd.notes || ''}`.trim() || '-',
      photos: list,
    });
  }

  for (const pt of bundle.points) {
    const hasPruningTag = (pt.inspectionTags ?? []).some(
      (t) =>
        t.toLowerCase().includes('poda') ||
        t.toLowerCase().includes('árvore') ||
        t.toLowerCase().includes('arvore'),
    );
    if (!hasPruningTag) continue;
    entries.push({
      podaId: nextId(),
      refId: (pt.code || pt.id).replace(/[^a-zA-Z0-9_-]+/g, '_'),
      sourceKind: 'POINT_TAG',
      referenceCode: pt.code,
      pruningKindLabel: 'Contato na Rede / Árvore no Ponto',
      severity: 'PESADA',
      easting: pt.easting,
      northing: pt.northing,
      elevation: pt.elevation,
      lat: pt.lat,
      lng: pt.lng,
      notes:
        [...(pt.inspectionTags ?? []), pt.notes].filter(Boolean).join(' • ') || '-',
      photos: photosByPoint.get(pt.id) ?? [],
    });
  }

  for (const sp of bundle.spans) {
    if (
      sp.vegetationInterference !== 'PODA_LEVE' &&
      sp.vegetationInterference !== 'PODA_PESADA_SUPRESSAO'
    ) {
      continue;
    }
    const a = ptMap.get(sp.fromPointId);
    const b = ptMap.get(sp.toPointId);
    if (!a || !b) continue;
    const midLat = (a.lat + b.lat) / 2;
    const midLng = (a.lng + b.lng) / 2;
    const midE = (a.easting + b.easting) / 2;
    const midN = (a.northing + b.northing) / 2;
    const midZ = (a.elevation + b.elevation) / 2;
    const isHeavy = sp.vegetationInterference === 'PODA_PESADA_SUPRESSAO';
    const refLabel = `${a.code}-${b.code}`;
    const spanPhotos = [
      ...(photosByPoint.get(a.id) ?? []),
      ...(photosByPoint.get(b.id) ?? []),
    ];

    entries.push({
      podaId: nextId(),
      refId: refLabel.replace(/[^a-zA-Z0-9_-]+/g, '_'),
      sourceKind: 'SPAN_VEG',
      referenceCode: `Vão ${a.code} -> ${b.code}`,
      pruningKindLabel: isHeavy ? 'Poda Pesada / Supressão' : 'Poda Leve',
      severity: isHeavy ? 'PESADA' : 'LEVE',
      easting: midE,
      northing: midN,
      elevation: midZ,
      lat: midLat,
      lng: midLng,
      lineCoords: [
        { lat: a.lat, lng: a.lng, elevation: a.elevation },
        { lat: b.lat, lng: b.lng, elevation: b.elevation },
      ],
      notes: sp.notes || `Interferência arbórea ao longo do vão (${resolveEffectiveSpanLengthM(sp).toFixed(1)}m)`,
      photos: spanPhotos,
    });
  }

  return entries;
}

function addCemigHeaderAndFooter(
  doc: jsPDF,
  bundle: ExportBundle,
  subtitle: string,
  pageNumber: number,
  normHeaderOverride?: string,
) {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  const surv = bundle.project.surveyor;
  const respName =
    surv?.fullName || bundle.project.responsibleEngineer || 'Topógrafo';

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, 20, 'F');
  doc.setTextColor(250, 204, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text(normHeaderOverride ?? HAVOC_CEMIG_HEADER_TITLE, 10, 7.5);
  doc.setTextColor(248, 250, 252);
  doc.setFontSize(10);
  doc.text(`${bundle.project.name}  |  ${subtitle}`, 10, 13.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Município: ${bundle.project.municipality} | OS: ${bundle.project.serviceOrder || '-'} | Resp.: ${respName} | SIRGAS 2000 UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`,
    10,
    18,
  );

  doc.setDrawColor(203, 213, 225);
  doc.line(10, h - 10, w - 10, h - 10);
  doc.setTextColor(71, 85, 105);
  doc.setFontSize(7);
  doc.text(HAVOC_AUTHORSHIP_FOOTER, 10, h - 5.5);
  doc.text(
    `Página ${pageNumber} • ${new Date().toLocaleDateString('pt-BR')}`,
    w - 10,
    h - 5.5,
    { align: 'right' },
  );
}

/**
 * Gera PDF vetorial de croqui A4 Paisagem (Satélite simulado escuro ou Fundo Branco)
 */
export function generateVectorFallbackCroquiPdfBlob(
  bundle: ExportBundle,
  options: { darkSatelliteStyle: boolean; includeKmlInPdf?: boolean },
): Blob {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const w = 297;
  const h = 210;
  const margin = 10;
  const stampH = 22;
  const drawX = margin;
  const drawY = margin;
  const drawW = w - margin * 2;
  const drawH = h - margin * 2 - stampH;

  if (options.darkSatelliteStyle) {
    doc.setFillColor(15, 23, 42);
  } else {
    doc.setFillColor(255, 255, 255);
  }
  doc.rect(0, 0, w, h, 'F');

  doc.setDrawColor(
    options.darkSatelliteStyle ? 100 : 15,
    options.darkSatelliteStyle ? 116 : 23,
    options.darkSatelliteStyle ? 139 : 42,
  );
  doc.setLineWidth(0.5);
  doc.rect(drawX, drawY, drawW, drawH);

  const es: number[] = [];
  const ns: number[] = [];
  for (const pt of bundle.points) {
    es.push(pt.easting);
    ns.push(pt.northing);
  }
  if (options.includeKmlInPdf && bundle.project.kmlOverlay?.visible) {
    for (const kp of bundle.project.kmlOverlay.points) {
      const u = latLngToUtm(kp.lat, kp.lng, bundle.project.utmZone);
      es.push(u.easting);
      ns.push(u.northing);
    }
    for (const kl of [
      ...bundle.project.kmlOverlay.lines,
      ...bundle.project.kmlOverlay.polygons,
    ]) {
      for (const [lat, lng] of kl.coords) {
        const u = latLngToUtm(lat, lng, bundle.project.utmZone);
        es.push(u.easting);
        ns.push(u.northing);
      }
    }
  }
  if (es.length === 0) {
    es.push(583800, 584000);
    ns.push(7791800, 7792000);
  }
  const minE = Math.min(...es) - 15;
  const maxE = Math.max(...es) + 15;
  const minN = Math.min(...ns) - 15;
  const maxN = Math.max(...ns) + 15;
  const spanE = Math.max(10, maxE - minE);
  const spanN = Math.max(10, maxN - minN);
  const scale = Math.min((drawW - 14) / spanE, (drawH - 14) / spanN);
  const offX = drawX + (drawW - spanE * scale) / 2;
  const offY = drawY + (drawH - spanN * scale) / 2;

  const toMm = (e: number, n: number) => ({
    x: offX + (e - minE) * scale,
    y: offY + (maxN - n) * scale,
  });

  if (options.includeKmlInPdf && bundle.project.kmlOverlay?.visible) {
    doc.setDrawColor(245, 158, 11);
    doc.setLineWidth(0.35);
    for (const g of [
      ...bundle.project.kmlOverlay.lines,
      ...bundle.project.kmlOverlay.polygons,
    ]) {
      for (let i = 0; i < g.coords.length - 1; i++) {
        const u1 = latLngToUtm(g.coords[i][0], g.coords[i][1], bundle.project.utmZone);
        const u2 = latLngToUtm(g.coords[i + 1][0], g.coords[i + 1][1], bundle.project.utmZone);
        const p1 = toMm(u1.easting, u1.northing);
        const p2 = toMm(u2.easting, u2.northing);
        doc.line(p1.x, p1.y, p2.x, p2.y);
      }
    }
  }

  const labelOffsets = bundle.project.croquiSettings?.labelOffsets ?? {};
  const labelScale = Math.max(
    0.7,
    Math.min(2.0, bundle.project.croquiSettings?.labelScale ?? 1),
  );
  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  const boxFill: [number, number, number] = options.darkSatelliteStyle
    ? [15, 23, 42]
    : [255, 255, 255];
  const txtMain: [number, number, number] = options.darkSatelliteStyle
    ? [248, 250, 252]
    : [15, 23, 42];

  for (const sp of bundle.spans) {
    const a = ptMap.get(sp.fromPointId);
    const b = ptMap.get(sp.toPointId);
    if (!a || !b) continue;
    const p1 = toMm(a.easting, a.northing);
    const p2 = toMm(b.easting, b.northing);
    const strokeRgb: [number, number, number] =
      sp.installationType === 'SUBTERRANEO'
        ? [245, 158, 11]
        : sp.status === 'IMPLANTAR'
          ? [239, 68, 68]
          : sp.status === 'RETIRAR'
            ? [34, 197, 94]
            : [37, 99, 235];
    doc.setDrawColor(...strokeRgb);
    doc.setLineWidth(0.55);
    doc.line(p1.x, p1.y, p2.x, p2.y);

    const effLen = resolveEffectiveSpanLengthM(sp);
    const spanTxt = `${effLen.toFixed(1)}m${sp.installationType === 'SUBTERRANEO' ? ' SUBT.' : ''}`;
    const midE = (a.easting + b.easting) / 2;
    const midN = (a.northing + b.northing) / 2;
    const spOff = resolveLabelWorldOffset(labelOffsets[`span:${sp.id}`]);
    const baseMm = toMm(midE, midN);
    const lblMm = spOff.hasCustomOffset
      ? toMm(midE + spOff.worldOffsetX, midN + spOff.worldOffsetY)
      : { x: baseMm.x, y: baseMm.y - 2.5 };
    if (spOff.hasCustomOffset) {
      doc.setLineWidth(0.25);
      doc.line(baseMm.x, baseMm.y, lblMm.x, lblMm.y);
    }
    const fontPt = Number((7.8 * labelScale).toFixed(1));
    const boxW = Math.max(12, spanTxt.length * 1.45 * labelScale + 3);
    const boxH = 4.2 * labelScale;
    doc.setFillColor(...boxFill);
    doc.setDrawColor(...strokeRgb);
    doc.setLineWidth(0.32);
    doc.roundedRect(lblMm.x - boxW / 2, lblMm.y - boxH / 2, boxW, boxH, 0.8, 0.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(fontPt);
    doc.setTextColor(...strokeRgb);
    doc.text(spanTxt, lblMm.x, lblMm.y + boxH * 0.22, { align: 'center' });
  }

  for (const pt of bundle.points) {
    const c = toMm(pt.easting, pt.northing);
    const ptRgb: [number, number, number] =
      pt.status === 'IMPLANTAR'
        ? [239, 68, 68]
        : pt.status === 'RETIRAR'
          ? [34, 197, 94]
          : [37, 99, 235];
    if (pt.status === 'IMPLANTAR') {
      doc.setFillColor(...ptRgb);
      doc.setDrawColor(...ptRgb);
      doc.circle(c.x, c.y, 1.4, 'FD');
    } else {
      doc.setDrawColor(...ptRgb);
      doc.circle(c.x, c.y, 1.4, 'D');
    }

    const poleOff = resolveLabelWorldOffset(labelOffsets[`pole:${pt.id}`]);
    const lblPos = poleOff.hasCustomOffset
      ? toMm(pt.easting + poleOff.worldOffsetX, pt.northing + poleOff.worldOffsetY)
      : { x: c.x + 2.5, y: c.y - 5.5 * labelScale };
    const line1 = `${pt.code} • ${formatRemoPoleSpec(pt)}`;
    const line2 =
      pt.status === 'IMPLANTAR'
        ? `X=${pt.easting.toFixed(1)} Y=${pt.northing.toFixed(1)}`
        : `${pt.structureMt ?? '-'} ${pt.structureBt ?? ''}`.trim();
    const boxW = Math.max(22, Math.max(line1.length, line2.length) * 1.45 * labelScale + 4);
    const boxH = 7.4 * labelScale;
    doc.setDrawColor(...ptRgb);
    doc.setLineWidth(0.25);
    doc.line(c.x, c.y, lblPos.x + 2, lblPos.y + boxH / 2);
    doc.setFillColor(...boxFill);
    doc.setLineWidth(0.32);
    doc.roundedRect(lblPos.x, lblPos.y, boxW, boxH, 0.9, 0.9, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Number((8.2 * labelScale).toFixed(1)));
    doc.setTextColor(...ptRgb);
    doc.text(line1, lblPos.x + 1.4, lblPos.y + 3.1 * labelScale);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(Number((6.8 * labelScale).toFixed(1)));
    doc.setTextColor(...txtMain);
    doc.text(line2, lblPos.x + 1.4, lblPos.y + 6.1 * labelScale);

    const lumTag = formatCleanLuminaireBalloon(pt);
    if (lumTag) {
      const ipOff = resolveLabelWorldOffset(labelOffsets[`ip:${pt.id}`]);
      const ipPos = ipOff.hasCustomOffset
        ? toMm(pt.easting + ipOff.worldOffsetX, pt.northing + ipOff.worldOffsetY)
        : { x: c.x - 14 * labelScale, y: c.y - 6.5 * labelScale };
      const ipW = Math.max(12, lumTag.length * 1.55 * labelScale + 3);
      const ipH = 4.2 * labelScale;
      doc.setDrawColor(...ptRgb);
      doc.setLineWidth(0.25);
      doc.line(c.x, c.y, ipPos.x + ipW / 2, ipPos.y + ipH / 2);
      doc.setFillColor(...boxFill);
      doc.setLineWidth(0.32);
      doc.roundedRect(ipPos.x, ipPos.y, ipW, ipH, 0.8, 0.8, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(Number((7.4 * labelScale).toFixed(1)));
      doc.setTextColor(...ptRgb);
      doc.text(lumTag, ipPos.x + ipW / 2, ipPos.y + ipH * 0.7, { align: 'center' });
    }
  }

  for (const pd of bundle.prunings ?? []) {
    const c = toMm(pd.easting, pd.northing);
    doc.setFillColor(34, 197, 94);
    doc.setDrawColor(22, 163, 74);
    doc.circle(c.x, c.y, 1.4, 'FD');
    const pdOff = resolveLabelWorldOffset(labelOffsets[`pruning:${pd.id}`]);
    const pdPos = pdOff.hasCustomOffset
      ? toMm(pd.easting + pdOff.worldOffsetX, pd.northing + pdOff.worldOffsetY)
      : { x: c.x + 2.5, y: c.y - 4.5 * labelScale };
    const pdTxt = `${pd.code} | ${pd.species.split('(')[0].trim().slice(0, 14)}`;
    const pdW = Math.max(20, pdTxt.length * 1.4 * labelScale + 4);
    const pdH = 4.8 * labelScale;
    doc.setDrawColor(22, 163, 74);
    doc.setLineWidth(0.25);
    doc.line(c.x, c.y, pdPos.x + 1.5, pdPos.y + pdH / 2);
    doc.setFillColor(...boxFill);
    doc.setLineWidth(0.32);
    doc.roundedRect(pdPos.x, pdPos.y, pdW, pdH, 0.8, 0.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Number((7.5 * labelScale).toFixed(1)));
    doc.setTextColor(22, 163, 74);
    doc.text(pdTxt, pdPos.x + 1.4, pdPos.y + pdH * 0.68);
  }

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
    const c = annOff.hasCustomOffset
      ? toMm(e + annOff.worldOffsetX, n + annOff.worldOffsetY)
      : toMm(e, n);
    const annW = Math.max(14, ann.text.length * 1.5 * labelScale + 3);
    const annH = 4.6 * labelScale;
    doc.setFillColor(...boxFill);
    doc.setDrawColor(245, 158, 11);
    doc.setLineWidth(0.32);
    doc.roundedRect(c.x - 1, c.y - annH + 1, annW, annH, 0.8, 0.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Number((7.8 * labelScale).toFixed(1)));
    doc.setTextColor(...txtMain);
    doc.text(ann.text, c.x + 0.8, c.y);
  }

  const sy = drawY + drawH;
  doc.setFillColor(248, 250, 252);
  doc.rect(drawX, sy, drawW, stampH, 'F');
  doc.setDrawColor(15, 23, 42);
  doc.rect(drawX, sy, drawW, stampH);
  doc.setFillColor(15, 23, 42);
  doc.rect(drawX, sy, drawW, 6.5, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFontSize(7.5);
  doc.text(
    `${HAVOC_CEMIG_HEADER_TITLE} (A4 277x168mm • ${options.darkSatelliteStyle ? 'Modo Satélite' : 'Fundo Branco'})`,
    drawX + 3,
    sy + 4.4,
  );
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(7.5);
  doc.text(
    `SERVIÇO: ${bundle.project.name} | OS: ${bundle.project.serviceOrder || '-'} | MUNICÍPIO: ${bundle.project.municipality} | POSTES: ${bundle.points.length} | VÃOS: ${bundle.spans.length}`,
    drawX + 3,
    sy + 11.5,
  );
  doc.setFontSize(6.5);
  doc.setTextColor(71, 85, 105);
  doc.text(HAVOC_AUTHORSHIP_FOOTER, drawX + 3, sy + 18.5);

  return doc.output('blob');
}

/**
 * 03_Relatorio_Tecnico_e_Quantitativo.pdf
 */
export function generateTechnicalQuantitativePdfBlob(bundle: ExportBundle): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const summary = buildQuantitativeSummary(bundle);
  const deflections = computeVertexDeflections(bundle.points, bundle.spans);
  const trafosTotal = summary.transformersByKva.reduce((s, t) => s + t.count, 0);

  let page = 1;
  addCemigHeaderAndFooter(
    doc,
    bundle,
    'Relatório Técnico & Quantitativo Completo',
    page,
  );

  let y = 27;
  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 280) {
      doc.addPage();
      page += 1;
      addCemigHeaderAndFooter(
        doc,
        bundle,
        'Relatório Técnico & Quantitativo Completo (cont.)',
        page,
      );
      y = 27;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('1. RESUMO QUANTITATIVO DO SERVIÇO', 10, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const kpiLines = [
    `• Total de Postes / Pontos: ${summary.totalPoles} un`,
    `• Rede Aérea Total: ${summary.totalAerialM.toFixed(2)} m | Rede Subterrânea Total: ${summary.totalSubterraneanM.toFixed(2)} m`,
    `• Luminárias IP: ${summary.ipLuminairesTotal} un | Transformadores: ${trafosTotal} un | Podas: ${summary.totalPruningsCount} un`,
  ];
  for (const ln of kpiLines) {
    doc.text(ln, 12, y);
    y += 4.5;
  }

  for (const item of summary.polesByTypeAndHeight) {
    ensureSpace(5);
    doc.text(`   - ${item.label} (${item.status}): ${item.count} un`, 12, y);
    y += 4;
  }

  for (const [cut, meters] of Object.entries(summary.subterraneanByCutM)) {
    if (meters <= 0) continue;
    ensureSpace(5);
    doc.text(
      `   - Corte Subterrâneo (${PAVEMENT_CUT_LABELS[cut as keyof typeof PAVEMENT_CUT_LABELS] ?? cut}): ${meters.toFixed(2)} m`,
      12,
      y,
    );
    y += 4;
  }

  y += 3;
  ensureSpace(12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('2. RELAÇÃO DE POSTES, ESTRUTURAS E DEFLEXÕES', 10, y);
  y += 5;

  doc.setFontSize(7.5);
  for (const pt of bundle.points) {
    ensureSpace(6);
    const defl = deflections.get(pt.id);
    const specTxt = pt.poleHeightM
      ? pt.poleLoadDaN && pt.poleLoadDaN > 0
        ? `${pt.poleHeightM}m/${pt.poleLoadDaN}daN`
        : `${pt.poleHeightM}m`
      : '-';
    const line = `${pt.code} | ${POLE_TYPE_LABELS[pt.poleType] ?? pt.poleType} (${specTxt}) | ${pt.status} | Est: ${pt.structureMt ?? '-'}/${pt.structureBt ?? '-'} | E:${pt.easting.toFixed(1)} N:${pt.northing.toFixed(1)} Z:${pt.elevation.toFixed(1)}m${defl ? ` | Defl: ${defl.deflectionDeg.toFixed(1)}°` : ''}`;
    doc.setFont('helvetica', 'normal');
    doc.text(line.slice(0, 118), 10, y);
    y += 4.2;
  }

  y += 3;
  ensureSpace(12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('3. RELAÇÃO DE VÃOS (AÉREOS E SUBTERRÂNEOS) E TRAVESSIAS', 10, y);
  y += 5;

  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  doc.setFontSize(7.5);
  for (const sp of bundle.spans) {
    ensureSpace(6);
    const a = ptMap.get(sp.fromPointId)?.code ?? sp.fromPointId;
    const b = ptMap.get(sp.toPointId)?.code ?? sp.toPointId;
    const effLen = resolveEffectiveSpanLengthM(sp);
    const inst = sp.installationType === 'SUBTERRANEO' ? 'SUBT.' : 'AÉREO';
    const cut = sp.pavementCutType
      ? ` Corte ${PAVEMENT_CUT_LABELS[sp.pavementCutType]}`
      : '';
    const crossObj = sp.crossingType
      ? CROSSING_TYPES.find((c) => c.id === sp.crossingType)
      : undefined;
    const crossStr = crossObj
      ? ` | Trav: ${crossObj.label}${sp.lowestCableHeightM ? ` (${sp.lowestCableHeightM}m)` : ''}`
      : '';
    doc.setFont('helvetica', 'normal');
    doc.text(
      `${a} -> ${b} | ${effLen.toFixed(2)}m${sp.manualLengthM ? ' (Campo)' : ''} | ${inst}${cut} | ${sp.networkType} | ${sp.cableType}${crossStr}`.slice(
        0,
        118,
      ),
      10,
      y,
    );
    y += 4.2;
  }

  return doc.output('blob');
}

function buildPhotoBookPdfBlob(
  bundle: ExportBundle,
  title: string,
  items: Array<{ code: string; caption: string; dataUrl: string }>,
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let page = 1;
  addCemigHeaderAndFooter(doc, bundle, title, page);

  if (items.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Nenhuma fotografia registrada neste caderno para este serviço.',
      12,
      36,
    );
    return doc.output('blob');
  }

  items.forEach((item, idx) => {
    const slot = idx % 2;
    if (idx > 0 && slot === 0) {
      doc.addPage();
      page += 1;
      addCemigHeaderAndFooter(doc, bundle, `${title} (cont.)`, page);
    }
    const topY = slot === 0 ? 25 : 153;
    doc.setDrawColor(203, 213, 225);
    doc.rect(10, topY, 190, 122);
    if (item.dataUrl.startsWith('data:image/')) {
      try {
        const fmt = item.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        doc.addImage(item.dataUrl, fmt, 14, topY + 3, 182, 104);
      } catch {
        doc.setFontSize(8);
        doc.text('[Imagem indisponível]', 16, topY + 50);
      }
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${item.code} — ${item.caption}`.slice(0, 105), 14, topY + 114);
  });

  return doc.output('blob');
}

export function generatePolesPhotoBookPdfBlob(
  bundle: ExportBundle,
  _opts?: { includeWatermark?: boolean },
): Blob {
  const items = collectAllProjectPhotos(bundle)
    .filter((ph) => ph.category === 'POSTE')
    .map((ph) => ({
      code: ph.elementCode,
      caption: ph.caption,
      dataUrl: ph.dataUrl || ph.thumbnailDataUrl || '',
    }))
    .filter((x) => Boolean(x.dataUrl));

  return buildPhotoBookPdfBlob(bundle, 'Relatório Fotográfico de Postes', items);
}

/**
 * 05_Relatorio_Tecnico_e_Fotografico_Podas.pdf
 */
export function generatePruningsReportAndPhotoPdfBlob(
  bundle: ExportBundle,
  _opts?: { includeWatermark?: boolean },
): Blob {
  const entries = collectConsolidatedPrunings(bundle);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let page = 1;
  addCemigHeaderAndFooter(
    doc,
    bundle,
    'Relatório Técnico e Fotográfico de Podas',
    page,
  );

  let y = 27;
  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 280) {
      doc.addPage();
      page += 1;
      addCemigHeaderAndFooter(
        doc,
        bundle,
        'Relatório Técnico e Fotográfico de Podas (cont.)',
        page,
      );
      y = 27;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `1. TABELA RESUMO DE MANEJO ARBÓREO / PODAS (${entries.length} ocorrências)`,
    10,
    y,
  );
  y += 5;

  if (entries.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(
      'Nenhuma ocorrência de poda registrada neste serviço.',
      12,
      y + 2,
    );
    return doc.output('blob');
  }

  for (const item of entries) {
    ensureSpace(11);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(item.severity === 'PESADA' ? 185 : 21, item.severity === 'PESADA' ? 28 : 128, item.severity === 'PESADA' ? 28 : 61);
    doc.text(
      `${item.podaId} | Ref: ${item.referenceCode} | ${item.pruningKindLabel}`,
      10,
      y,
    );
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      `UTM E: ${item.easting.toFixed(2)} | N: ${item.northing.toFixed(2)} | Z: ${item.elevation.toFixed(2)}m | Obs: ${item.notes}`.slice(
        0,
        118,
      ),
      12,
      y,
    );
    y += 5;
  }

  // Grade fotográfica das podas (2 por página)
  const photoEntries = entries.flatMap((en) =>
    en.photos.map((src, idx) => ({
      code: `${en.podaId} (${en.referenceCode}) - Foto ${idx + 1}`,
      caption: `${en.pruningKindLabel} • E:${en.easting.toFixed(1)} N:${en.northing.toFixed(1)} Z:${en.elevation.toFixed(1)}m`,
      dataUrl: src,
    })),
  );

  if (photoEntries.length > 0) {
    doc.addPage();
    page += 1;
    addCemigHeaderAndFooter(
      doc,
      bundle,
      'Relatório Técnico e Fotográfico de Podas — Fotos Georreferenciadas',
      page,
    );
    photoEntries.forEach((ph, idx) => {
      const slot = idx % 2;
      if (idx > 0 && slot === 0) {
        doc.addPage();
        page += 1;
        addCemigHeaderAndFooter(
          doc,
          bundle,
          'Relatório Técnico e Fotográfico de Podas — Fotos',
          page,
        );
      }
      const topY = slot === 0 ? 25 : 153;
      doc.setDrawColor(203, 213, 225);
      doc.rect(10, topY, 190, 122);
      try {
        const fmt = ph.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        doc.addImage(ph.dataUrl, fmt, 14, topY + 3, 182, 104);
      } catch {
        doc.setFontSize(8);
        doc.text('[Foto indisponível]', 16, topY + 50);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(15, 23, 42);
      doc.text(`${ph.code} | ${ph.caption}`.slice(0, 105), 14, topY + 114);
    });
  }

  return doc.output('blob');
}

export function generatePruningsPhotoBookPdfBlob(
  bundle: ExportBundle,
  opts?: { includeWatermark?: boolean },
): Blob {
  return generatePruningsReportAndPhotoPdfBlob(bundle, opts);
}

/**
 * 06_Relatorio_Afastamento_Rede_Predial.pdf
 */
export function generateBuildingClearancePdfBlob(bundle: ExportBundle): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  const photosByPoint = new Map<string, string>();
  for (const ph of bundle.photos) {
    if (photosByPoint.has(ph.pointId)) continue;
    const src = ph.dataUrl || ph.thumbnailDataUrl;
    if (src && src.startsWith('data:image/')) {
      photosByPoint.set(ph.pointId, src);
    }
  }

  interface AssessmentCard extends BuildingClearanceDrawingData {
    notes: string;
    photoDataUrl?: string;
  }

  const cards: AssessmentCard[] = [];

  for (const pt of bundle.points) {
    const bc = pt.buildingClearance;
    if (!bc || !bc.enabled) continue;
    cards.push({
      refId: pt.code,
      poleCode: pt.code,
      poleSpecLabel: formatRemoPoleSpec(pt),
      poleHeightM: pt.poleHeightM,
      pointId: pt.id,
      easting: pt.easting,
      northing: pt.northing,
      elevation: pt.elevation,
      buildingType: bc.buildingType,
      buildingTypeLabel: OBSTACLE_LABELS[bc.buildingType] ?? bc.buildingType,
      horizontalDistM: bc.horizontalDistM,
      verticalDistM: bc.verticalDistM,
      cableHeightM: bc.cableHeightM,
      sidewalkWidthM: bc.sidewalkWidthM,
      buildingSide: bc.buildingSide ?? 'DIREITO',
      voltageLevel: bc.voltageLevel,
      voltageLabel: VOLTAGE_LABELS[bc.voltageLevel] ?? bc.voltageLevel,
      status: bc.normativeStatus,
      statusLabel: NORMATIVE_LABELS[bc.normativeStatus] ?? bc.normativeStatus,
      solutionLabel:
        SOLUTION_LABELS[bc.recommendedSolution] ?? bc.recommendedSolution,
      notes: bc.notes || pt.notes || '-',
      photoDataUrl: photosByPoint.get(pt.id),
    });
  }

  for (const sp of bundle.spans) {
    const bc = sp.buildingClearance;
    if (!bc || !bc.enabled) continue;
    const a = ptMap.get(sp.fromPointId);
    const b = ptMap.get(sp.toPointId);
    if (!a || !b) continue;
    cards.push({
      refId: `Vão ${a.code} -> ${b.code}`,
      poleCode: a.code,
      poleSpecLabel: formatRemoPoleSpec(a),
      poleHeightM: a.poleHeightM,
      fromPointId: a.id,
      toPointId: b.id,
      easting: (a.easting + b.easting) / 2,
      northing: (a.northing + b.northing) / 2,
      elevation: (a.elevation + b.elevation) / 2,
      buildingType: bc.buildingType,
      buildingTypeLabel: OBSTACLE_LABELS[bc.buildingType] ?? bc.buildingType,
      horizontalDistM: bc.horizontalDistM,
      verticalDistM: bc.verticalDistM,
      cableHeightM: bc.cableHeightM ?? sp.lowestCableHeightM,
      sidewalkWidthM: bc.sidewalkWidthM,
      buildingSide: bc.buildingSide ?? 'DIREITO',
      voltageLevel: bc.voltageLevel,
      voltageLabel: VOLTAGE_LABELS[bc.voltageLevel] ?? bc.voltageLevel,
      status: bc.normativeStatus,
      statusLabel: NORMATIVE_LABELS[bc.normativeStatus] ?? bc.normativeStatus,
      solutionLabel:
        SOLUTION_LABELS[bc.recommendedSolution] ?? bc.recommendedSolution,
      notes: bc.notes || sp.notes || '-',
      photoDataUrl: photosByPoint.get(a.id) ?? photosByPoint.get(b.id),
    });
  }

  for (const cl of bundle.clearances ?? []) {
    const linkedIds = Object.values(cl.linkedPoles ?? {});
    const pt = linkedIds.length > 0 ? ptMap.get(linkedIds[0]) : undefined;
    const hDist =
      cl.dimensions?.horizontalM ??
      cl.dimensions?.hM ??
      cl.dimensions?.afastamentoH;
    const vDist =
      cl.dimensions?.verticalM ??
      cl.dimensions?.vM ??
      cl.dimensions?.afastamentoV;
    const cHeight =
      cl.dimensions?.alturaCaboM ??
      cl.dimensions?.cableHeightM ??
      cl.dimensions?.hSoloM;
    cards.push({
      refId: `${cl.code}${pt ? ` (${pt.code})` : ''}`,
      poleCode: pt?.code || cl.code,
      poleSpecLabel: pt ? formatRemoPoleSpec(pt) : '11m',
      poleHeightM: pt?.poleHeightM ?? 11,
      pointId: pt?.id,
      clearanceCode: cl.code,
      clearanceRecord: cl,
      easting: cl.anchorEasting || pt?.easting || 0,
      northing: cl.anchorNorthing || pt?.northing || 0,
      elevation: cl.anchorElevation || pt?.elevation || 0,
      buildingType: 'RESIDENCIAL',
      buildingTypeLabel: cl.title || `Situação ${cl.situationNumber}`,
      horizontalDistM: typeof hDist === 'number' ? hDist : undefined,
      verticalDistM: typeof vDist === 'number' ? vDist : undefined,
      cableHeightM: typeof cHeight === 'number' ? cHeight : undefined,
      sidewalkWidthM: undefined,
      buildingSide: 'DIREITO',
      voltageLevel: 'MT_CONVENCIONAL',
      voltageLabel: `Situação CEMIG ${cl.situationNumber}`,
      status: 'IRREGULAR_RISCO',
      statusLabel: `Situação ${cl.situationNumber} — Avaliar Afastamento`,
      solutionLabel: 'Adequação / Afastamento Predial CEMIG ND-2.1/2.7',
      notes: cl.stamp?.notas || cl.title || '-',
      photoDataUrl:
        cl.photos?.[0]?.dataUrl || (pt ? photosByPoint.get(pt.id) : undefined),
    });
  }

  let page = 1;
  addCemigHeaderAndFooter(
    doc,
    bundle,
    'Relatório Técnico — Situação de Afastamento de Rede Predial',
    page,
    'Havoc — Engenharia & Topografia de Redes | Padrão CEMIG (ND-2.1 / ND-2.7 / ND-3.1)',
  );

  const conformCount = cards.filter((c) => c.status === 'CONFORME').length;
  const irregularCount = cards.length - conformCount;

  let y = 27;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('1. QUADRO RESUMO DE AFASTAMENTO PREDIAL', 10, y);
  y += 5.5;

  doc.setFillColor(241, 245, 249);
  doc.rect(10, y, 190, 12, 'F');
  doc.setFontSize(8.5);
  doc.text(`Total Avaliado: ${cards.length} ocorrência(s)`, 14, y + 7.5);
  doc.setTextColor(21, 128, 61);
  doc.text(`Conformes: ${conformCount}`, 80, y + 7.5);
  doc.setTextColor(irregularCount > 0 ? 185 : 51, irregularCount > 0 ? 28 : 65, irregularCount > 0 ? 28 : 85);
  doc.text(`Irregulares / Críticos: ${irregularCount}`, 130, y + 7.5);
  y += 18;

  if (cards.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Nenhuma ocorrência de Afastamento de Rede Predial cadastrada neste serviço.',
      12,
      y,
    );
    return doc.output('blob');
  }

  for (const card of cards) {
    const drawingBlockH = 68;
    const photoBlockH = card.photoDataUrl ? 56 : 0;
    const headerAndMetaH = 35;
    const cardTotalH = headerAndMetaH + drawingBlockH + photoBlockH + 4;
    if (y + cardTotalH > 282) {
      doc.addPage();
      page += 1;
      addCemigHeaderAndFooter(
        doc,
        bundle,
        'Relatório Técnico — Afastamento Predial (cont.)',
        page,
        'Havoc — Engenharia & Topografia de Redes | Padrão CEMIG (ND-2.1 / ND-2.7 / ND-3.1)',
      );
      y = 27;
    }

    const isAlert = card.status !== 'CONFORME';
    doc.setDrawColor(isAlert ? 220 : 148, isAlert ? 38 : 163, isAlert ? 38 : 184);
    doc.setLineWidth(isAlert ? 0.55 : 0.32);
    doc.rect(10, y, 190, cardTotalH - 2);

    doc.setFillColor(isAlert ? 254 : 248, isAlert ? 226 : 250, isAlert ? 226 : 252);
    doc.rect(10, y, 190, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(isAlert ? 185 : 15, isAlert ? 28 : 23, isAlert ? 28 : 42);
    doc.text(`${card.refId}  •  ${card.statusLabel}`, 13, y + 4.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(30, 41, 59);
    doc.text(
      `UTM E:${card.easting.toFixed(2)} | N:${card.northing.toFixed(2)} | Z:${card.elevation.toFixed(2)}m | Lado Edificação: ${card.buildingSide}`.slice(0, 112),
      13,
      y + 11.8,
    );
    doc.text(
      `Edificação: ${card.buildingTypeLabel} | Tensão: ${card.voltageLabel}`.slice(0, 112),
      13,
      y + 16.0,
    );
    doc.text(
      `dH: ${card.horizontalDistM !== undefined ? `${card.horizontalDistM.toFixed(2).replace('.', ',')} m` : 'N/I'} | dV: ${card.verticalDistM !== undefined ? `${card.verticalDistM.toFixed(2).replace('.', ',')} m` : 'N/I'} | Altura Cabo (H): ${card.cableHeightM !== undefined ? `${card.cableHeightM.toFixed(2).replace('.', ',')} m` : 'N/I'}${card.sidewalkWidthM !== undefined ? ` | Calçada: ${card.sidewalkWidthM.toFixed(2).replace('.', ',')} m` : ''}`,
      13,
      y + 20.2,
    );
    doc.setFont('helvetica', 'bold');
    doc.text(`Solução: ${card.solutionLabel}`.slice(0, 112), 13, y + 24.4);
    doc.setFont('helvetica', 'normal');
    const obsLines = doc.splitTextToSize(`Obs: ${card.notes}`, 184);
    doc.text(obsLines.slice(0, 2), 13, y + 28.4);

    // Dois desenhos técnicos vetoriais cotados lado a lado:
    // Esquerda (112mm): Corte Transversal Cotado | Direita (70mm): Mini-Planta Georreferenciada
    const drawTopY = y + headerAndMetaH;
    drawBuildingClearanceCrossSectionPdf(doc, 13, drawTopY, 112, drawingBlockH, card);
    drawBuildingClearanceMiniPlanPdf(doc, 127, drawTopY, 70, drawingBlockH, card, bundle);

    if (card.photoDataUrl) {
      const photoTopY = drawTopY + drawingBlockH + 2.5;
      try {
        const fmt = card.photoDataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.25);
        doc.rect(13, photoTopY, 184, photoBlockH - 3.5);
        doc.addImage(card.photoDataUrl, fmt, 14, photoTopY + 1, 90, photoBlockH - 5.5);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(15, 23, 42);
        doc.text('REGISTRO FOTOGRÁFICO DE CAMPO', 108, photoTopY + 7);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.0);
        doc.setTextColor(51, 65, 85);
        doc.text(`Ponto / Vão: ${card.refId}`, 108, photoTopY + 13);
        doc.text(`Coordenadas: E:${card.easting.toFixed(2)} N:${card.northing.toFixed(2)}`, 108, photoTopY + 18);
        doc.text(`Situação: ${card.statusLabel}`.slice(0, 52), 108, photoTopY + 23);
        doc.text(`Solução: ${card.solutionLabel}`.slice(0, 52), 108, photoTopY + 28);
      } catch {
        // skip broken preview
      }
    }

    y += cardTotalH + 2;
  }

  return doc.output('blob');
}

/**
 * 06_Podas_${nomeServico}.kml / 08_Podas_${nomeServico}.kml (Exclusivo Podas)
 */
export function generatePruningsOnlyKmlString(bundle: ExportBundle): string {
  const entries = collectConsolidatedPrunings(bundle);

  const placemarks = entries
    .map((en) => {
      const styleId = en.severity === 'PESADA' ? '#style_poda_pesada' : '#style_poda_leve';
      const desc = escapeXml(
        `ID: ${en.podaId} | Ref: ${en.referenceCode} | Tipo: ${en.pruningKindLabel} | UTM E:${en.easting.toFixed(2)} N:${en.northing.toFixed(2)} Z:${en.elevation.toFixed(2)}m | Obs: ${en.notes}`,
      );
      if (en.lineCoords && en.lineCoords.length >= 2) {
        const coordsStr = en.lineCoords
          .map((c) => `${c.lng},${c.lat},${c.elevation.toFixed(2)}`)
          .join(' ');
        return `
    <Placemark>
      <name>${escapeXml(`${en.podaId} - ${en.pruningKindLabel} (${en.referenceCode})`)}</name>
      <styleUrl>${styleId}</styleUrl>
      <description>${desc}</description>
      <LineString>
        <tessellate>1</tessellate>
        <coordinates>${coordsStr}</coordinates>
      </LineString>
    </Placemark>`;
      }
      return `
    <Placemark>
      <name>${escapeXml(`${en.podaId} - ${en.pruningKindLabel} (${en.referenceCode})`)}</name>
      <styleUrl>${styleId}</styleUrl>
      <description>${desc}</description>
      <Point>
        <coordinates>${en.lng},${en.lat},${en.elevation.toFixed(2)}</coordinates>
      </Point>
    </Placemark>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Podas - ${escapeXml(bundle.project.name)} (Havoc CEMIG)</name>
    <Style id="style_poda_leve">
      <IconStyle><color>ff00ff00</color><scale>1.1</scale></IconStyle>
      <LineStyle><color>ff00ff00</color><width>4</width></LineStyle>
    </Style>
    <Style id="style_poda_pesada">
      <IconStyle><color>ff0088ff</color><scale>1.25</scale></IconStyle>
      <LineStyle><color>ff0088ff</color><width>5</width></LineStyle>
    </Style>
    <Folder>
      <name>Manejo Arbóreo e Podas (${entries.length})</name>
      ${placemarks}
    </Folder>
  </Document>
</kml>`;
}

function appendPruningPhotosToFolder(
  folder: JSZip | null,
  bundle: ExportBundle,
): void {
  if (!folder) return;
  const entries = collectConsolidatedPrunings(bundle);
  for (const en of entries) {
    en.photos.forEach((src, idx) => {
      if (src.startsWith('data:image/')) {
        folder.file(
          `PODA_${en.refId}_Foto_${idx + 1}.jpg`,
          dataUrlToUint8Array(src),
        );
      }
    });
  }
}

/**
 * Gera Dossiê exclusivo de Podas (.ZIP)
 */
export async function generatePruningsDossierZipBlob(
  bundle: ExportBundle,
  opts?: { includeWatermark?: boolean },
): Promise<Blob> {
  const zip = new JSZip();
  const safeName = sanitizeFilename(bundle.project.name) || 'Servico';
  zip.file(
    '05_Relatorio_Tecnico_e_Fotografico_Podas.pdf',
    generatePruningsReportAndPhotoPdfBlob(bundle, opts),
  );
  zip.file(`06_Podas_${safeName}.kml`, generatePruningsOnlyKmlString(bundle));
  appendPruningPhotosToFolder(zip.folder('fotos/Podas'), bundle);
  return zip.generateAsync({ type: 'blob' });
}

/**
 * Gera .ZIP exclusivo com pastas fotos/Postes/ e fotos/Podas/.
 */
export async function generatePhotosOnlyZipBlob(
  bundle: ExportBundle,
  _opts?: { includeWatermark?: boolean },
): Promise<Blob> {
  const zip = new JSZip();
  const polesFolder = zip.folder('fotos/Postes');
  const pruningsFolder = zip.folder('fotos/Podas');

  for (const ph of collectAllProjectPhotos(bundle)) {
    if (ph.category !== 'POSTE') continue;
    const src = ph.dataUrl || ph.thumbnailDataUrl;
    if (src && src.startsWith('data:image/')) {
      polesFolder?.file(ph.filename, dataUrlToUint8Array(src));
    }
  }
  appendPruningPhotosToFolder(pruningsFolder, bundle);

  return zip.generateAsync({ type: 'blob' });
}

/**
 * Gera o Pacote Completo de Engenharia (.ZIP) contendo todos os 12 itens:
 * 01_Croqui_Satelite_1_${escala}.pdf
 * 02_Croqui_Fundo_Branco_1_${escala}.pdf
 * 03_Relatorio_Tecnico_e_Quantitativo.pdf
 * 04_Relatorio_Fotografico_Postes.pdf
 * 05_Relatorio_Tecnico_e_Fotografico_Podas.pdf
 * 06_Relatorio_Afastamento_Rede_Predial.pdf
 * 07_Levantamento_Completo_${nomeServico}.kml
 * 08_Podas_${nomeServico}.kml
 * 09_Levantamento_${nomeServico}_UTM23S.dxf
 * 10_Coordenadas_Altimetria_${nomeServico}.csv
 * 11_Backup_Projeto_${nomeServico}.json
 * Pastas fotos/Postes/ e fotos/Podas/
 */
export async function generateCompleteProjectZipBlob(
  bundle: ExportBundle,
  opts?: {
    includeWatermark?: boolean;
    includeKmlInPdf?: boolean;
    scaleDenom?: number;
    satCroquiPdfBlob?: Blob;
    whiteCroquiPdfBlob?: Blob;
  },
): Promise<Blob> {
  const zip = new JSZip();
  const includeKml = opts?.includeKmlInPdf ?? true;
  const safeName = sanitizeFilename(bundle.project.name) || 'Servico';
  const scaleDenom = opts?.scaleDenom ?? 1000;

  const satPdf =
    opts?.satCroquiPdfBlob ??
    generateVectorFallbackCroquiPdfBlob(bundle, {
      darkSatelliteStyle: true,
      includeKmlInPdf: includeKml,
    });
  const whitePdf =
    opts?.whiteCroquiPdfBlob ??
    generateVectorFallbackCroquiPdfBlob(bundle, {
      darkSatelliteStyle: false,
      includeKmlInPdf: includeKml,
    });

  zip.file(`01_Croqui_Satelite_1_${scaleDenom}.pdf`, satPdf);
  zip.file(`02_Croqui_Fundo_Branco_1_${scaleDenom}.pdf`, whitePdf);
  zip.file(
    '03_Relatorio_Tecnico_e_Quantitativo.pdf',
    generateTechnicalQuantitativePdfBlob(bundle),
  );
  zip.file(
    '04_Relatorio_Fotografico_Postes.pdf',
    generatePolesPhotoBookPdfBlob(bundle, opts),
  );
  zip.file(
    '05_Relatorio_Tecnico_e_Fotografico_Podas.pdf',
    generatePruningsReportAndPhotoPdfBlob(bundle, opts),
  );
  zip.file(
    '06_Relatorio_Afastamento_Rede_Predial.pdf',
    generateBuildingClearancePdfBlob(bundle),
  );
  zip.file(
    `07_Levantamento_Completo_${safeName}.kml`,
    generateKmlString(bundle),
  );
  zip.file(`08_Podas_${safeName}.kml`, generatePruningsOnlyKmlString(bundle));
  zip.file(`09_Levantamento_${safeName}_UTM23S.dxf`, generateDxfString(bundle));
  zip.file(
    `10_Coordenadas_Altimetria_${safeName}.csv`,
    generateCsvString(bundle),
  );
  zip.file(
    `11_Backup_Projeto_${safeName}.json`,
    JSON.stringify(bundle, null, 2),
  );

  const polesFolder = zip.folder('fotos/Postes');
  const pruningsFolder = zip.folder('fotos/Podas');
  for (const ph of collectAllProjectPhotos(bundle)) {
    if (ph.category !== 'POSTE') continue;
    const src = ph.dataUrl || ph.thumbnailDataUrl;
    if (src && src.startsWith('data:image/')) {
      polesFolder?.file(ph.filename, dataUrlToUint8Array(src));
    }
  }
  appendPruningPhotosToFolder(pruningsFolder, bundle);

  return zip.generateAsync({ type: 'blob' });
}
