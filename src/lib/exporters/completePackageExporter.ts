import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import type { SatelliteProvider } from '../../types/models';
import {
  HAVOC_AUTHORSHIP_FOOTER,
  HAVOC_CEMIG_HEADER_TITLE,
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
  formatRemoPoleSpec,
} from '../remoCemigFormatting';
import { formatCableForReport, formatSpanFullCableSummary } from '../spanCables';
import { computeFenceGeometryUtm } from '../../components/CroquiSymbols';
import { drawFenceSegmentPdf } from './pdfFenceRenderer';
import { CROSSING_TYPES, formatIpSupportLabel } from '../cemigNormsCatalog';
import {
  PAVEMENT_CUT_LABELS,
  POLE_TYPE_LABELS,
  buildQuantitativeSummary,
  computeVertexDeflections,
  resolveEffectiveSpanLengthM,
} from '../deflectionAndSummary';
import { readPhotoDataUrlFromDisk } from '../nativeCameraService';
import { sanitizeFilename } from './downloadHelper';
import {
  generateCroquiMultipagePdf,
  generateCroquiMultipagePdfSync,
} from './croquiPdfGenerator';
import { generateDxfString } from './dxfExporter';
import { generateKmlString, generateKmzBlob } from './kmlExporter';
import { generateCsvString } from './spreadsheetExporter';
import { collectAllProjectPhotos } from './photoGalleryExporter';
import {
  drawBuildingClearanceCrossSectionPdf,
  drawBuildingClearanceMiniPlanPdf,
  type BuildingClearanceDrawingData,
} from './buildingClearanceDrawings';
import { extractRealClearanceMetrics } from '../clearanceTemplates';
import {
  generateCrossingDossierPdfBlob,
  hasAnyCrossingDossierData,
} from './crossingDossierPdfExporter';
import {
  generatePrordrA3PdfBlob,
  generatePrordrCsvString,
} from './prordrExporter';
import {
  collectPoleRamaisEntries,
  generateRamaisReportPdfBlob,
  hasAnyProjectRamais,
} from './ramaisReportPdfExporter';
import { formatWeatherReportSummary } from '../weather';
import {
  drawFittedSingleLineText,
  drawPageFooterLine,
  drawWrappedTextBlock,
} from './pdfLayoutHelper';
import {
  computeContainRect,
  computeWorldCroquiBoundingBox,
  shouldUseLandscapeForCroqui,
} from './croquiAutoFit';
import { dataUrlToUint8Array, type ExportBundle } from './types';

export {
  generateCrossingDossierPdfBlob,
  generatePrordrA3PdfBlob,
  generatePrordrCsvString,
  generateRamaisReportPdfBlob,
  hasAnyCrossingDossierData,
  hasAnyProjectRamais,
};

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
): number {
  const w = doc.internal.pageSize.getWidth();
  const surv = bundle.project.surveyor;
  const respName =
    surv?.fullName || bundle.project.responsibleEngineer || 'Topógrafo';
  const maxTextW = w - 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const titleLines = (
    doc.splitTextToSize(`${bundle.project.name}  |  ${subtitle}`, maxTextW) as string[]
  ).slice(0, 2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  const weatherSummary = formatWeatherReportSummary(bundle.project, bundle.weather);
  const metaText = `${weatherSummary} | OS: ${bundle.project.serviceOrder || '-'} | Resp.: ${respName} | SIRGAS 2000 UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`;
  const metaLines = (doc.splitTextToSize(metaText, maxTextW) as string[]).slice(0, 2);

  const headerH = Math.max(
    21,
    10 + titleLines.length * 4.0 + metaLines.length * 3.3,
  );

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, headerH, 'F');
  doc.setTextColor(250, 204, 21);
  doc.setFont('helvetica', 'bold');
  drawFittedSingleLineText(
    doc,
    normHeaderOverride ?? HAVOC_CEMIG_HEADER_TITLE,
    10,
    6.8,
    maxTextW,
    8.2,
    5.6,
  );

  doc.setTextColor(248, 250, 252);
  doc.setFontSize(9.5);
  titleLines.forEach((ln, idx) => {
    doc.text(ln, 10, 11.8 + idx * 4.0);
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  doc.setTextColor(148, 163, 184);
  const metaStartY = 11.8 + titleLines.length * 4.0 + 0.4;
  metaLines.forEach((ln, idx) => {
    doc.text(ln, 10, metaStartY + idx * 3.3);
  });

  drawPageFooterLine(
    doc,
    HAVOC_AUTHORSHIP_FOOTER,
    `Página ${pageNumber} • ${new Date().toLocaleDateString('pt-BR')}`,
    { left: 10, right: 10 },
    10.5,
    6.8,
  );

  return headerH + 5;
}

/**
 * Gera PDF vetorial multipágina de croqui A4 Paisagem full-bleed (277mm × 165mm, escala real 1:1.000/1:500)
 * delegando ao motor unificado croquiPdfGenerator.ts (síncrono, sem fetch de tiles).
 */
export function generateVectorFallbackCroquiPdfBlob(
  bundle: ExportBundle,
  options: { darkSatelliteStyle: boolean; includeKmlInPdf?: boolean; scaleDenom?: 500 | 1000 | 2000 },
): Blob {
  return generateCroquiMultipagePdfSync(bundle, {
    mode: options.darkSatelliteStyle ? 'SATELLITE' : 'WHITE_CAD',
    includeKmlInPdf: options.includeKmlInPdf,
    scaleDenom: options.scaleDenom,
  }).blob;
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
  let y = addCemigHeaderAndFooter(
    doc,
    bundle,
    'Relatório Técnico & Quantitativo Completo',
    page,
  );
  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 281) {
      doc.addPage();
      page += 1;
      y = addCemigHeaderAndFooter(
        doc,
        bundle,
        'Relatório Técnico & Quantitativo Completo (cont.)',
        page,
      );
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
    const out = drawWrappedTextBlock(doc, ln, 12, y, 186, 4.2);
    y = out.nextY + 0.4;
  }

  for (const item of summary.polesByTypeAndHeight) {
    const txt = `   - ${item.label} (${item.status}): ${item.count} un`;
    const wrapped = doc.splitTextToSize(txt, 186) as string[];
    ensureSpace(wrapped.length * 4.0 + 1);
    const out = drawWrappedTextBlock(doc, txt, 12, y, 186, 4.0);
    y = out.nextY;
  }

  for (const [cut, meters] of Object.entries(summary.subterraneanByCutM)) {
    if (meters <= 0) continue;
    const txt = `   - Corte Subterrâneo (${PAVEMENT_CUT_LABELS[cut as keyof typeof PAVEMENT_CUT_LABELS] ?? cut}): ${meters.toFixed(2)} m`;
    const wrapped = doc.splitTextToSize(txt, 186) as string[];
    ensureSpace(wrapped.length * 4.0 + 1);
    const out = drawWrappedTextBlock(doc, txt, 12, y, 186, 4.0);
    y = out.nextY;
  }

  y += 3;
  const worldBox = computeWorldCroquiBoundingBox(bundle, {
    paddingRatio: 0.10,
    minSpanM: 20,
  });
  const useLandscapeCroqui = Boolean(
    worldBox && shouldUseLandscapeForCroqui(worldBox.widthM, worldBox.heightM),
  );

  const renderVectorCroquiBox = (
    bx: number,
    by: number,
    bw: number,
    bh: number,
  ) => {
    const ovPtMap = new Map(bundle.points.map((p) => [p.id, p]));
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.35);
    doc.rect(bx, by, bw, bh, 'FD');

    if (
      !worldBox ||
      (bundle.points.length === 0 &&
        (bundle.prunings?.length ?? 0) === 0 &&
        (bundle.fences?.length ?? 0) === 0 &&
        (bundle.vectorDrawings?.length ?? 0) === 0)
    ) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        'Sem pontos georreferenciados para croqui.',
        bx + bw / 2,
        by + bh / 2,
        { align: 'center' },
      );
      return;
    }

    const fit = computeContainRect(
      worldBox.widthM,
      worldBox.heightM,
      bx + 4,
      by + 4,
      Math.max(10, bw - 8),
      Math.max(10, bh - 13),
    );
    const toOv = (e: number, n: number) => ({
      x: fit.x + (e - worldBox.minE) * fit.scale,
      y: fit.y + (worldBox.maxN - n) * fit.scale,
    });

    for (const vd of bundle.vectorDrawings ?? []) {
      if (!vd.points || vd.points.length < 2) continue;
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.28);
      for (let i = 0; i < vd.points.length - 1; i++) {
        const p1 = toOv(vd.points[i].easting, vd.points[i].northing);
        const p2 = toOv(vd.points[i + 1].easting, vd.points[i + 1].northing);
        doc.line(p1.x, p1.y, p2.x, p2.y);
      }
    }

    for (const fn of bundle.fences ?? []) {
      const geom = computeFenceGeometryUtm(fn, ovPtMap);
      if (!geom || geom.vertices.length < 2) continue;
      let bestLen = -1;
      let bestMidX = 0;
      let bestMidY = 0;
      let bestNx = 0;
      let bestNy = -1;
      for (let i = 0; i < geom.vertices.length - 1; i++) {
        const pa = toOv(geom.vertices[i].easting, geom.vertices[i].northing);
        const pb = toOv(geom.vertices[i + 1].easting, geom.vertices[i + 1].northing);
        drawFenceSegmentPdf(
          doc,
          pa.x,
          pa.y,
          pb.x,
          pb.y,
          fn.fenceType,
          [180, 83, 9],
          { lineWidth: 0.28, spacingMm: 6.0, xHalfArmMm: 0.65, endTicks: false },
        );
        const segLen = Math.hypot(pb.x - pa.x, pb.y - pa.y);
        if (segLen > bestLen) {
          bestLen = segLen;
          bestMidX = (pa.x + pb.x) / 2;
          bestMidY = (pa.y + pb.y) / 2;
          if (segLen > 0.2) {
            const rx = -(pb.y - pa.y) / segLen;
            const ry = (pb.x - pa.x) / segLen;
            bestNx = ry <= 0 ? rx : -rx;
            bestNy = ry <= 0 ? ry : -ry;
          }
        }
      }
      const fLabel = `${fn.wireCount}${fn.fenceType} (${geom.totalLengthM.toFixed(1)}m)`;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.8);
      const fw = doc.getTextWidth(fLabel);
      const pillW = fw + 2.0;
      const pillH = 2.8;
      const rawCx = bestMidX + bestNx * 2.4;
      const rawCy = bestMidY + bestNy * 2.4;
      const fx = Math.max(bx + 1.5, Math.min(bx + bw - pillW - 1.5, rawCx - pillW / 2));
      const fy = Math.max(by + 1.5, Math.min(by + bh - pillH - 1.5, rawCy - pillH / 2));
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(180, 83, 9);
      doc.setLineWidth(0.18);
      doc.roundedRect(fx, fy, pillW, pillH, 0.5, 0.5, 'FD');
      doc.setTextColor(146, 64, 14);
      doc.text(fLabel, fx + pillW / 2, fy + 2.0, { align: 'center' });
    }

    for (const sp of bundle.spans) {
      const a = ovPtMap.get(sp.fromPointId) ?? sp.startCoord;
      const b = ovPtMap.get(sp.toPointId) ?? sp.endCoord;
      if (!a || !b) continue;
      const pts = [a, ...(sp.curveVerticesUtm ?? []), b];
      const col: [number, number, number] =
        sp.status === 'IMPLANTAR'
          ? [239, 68, 68]
          : sp.status === 'RETIRAR'
            ? [22, 163, 74]
            : sp.status === 'DESLOCAR'
              ? [245, 158, 11]
              : [37, 99, 235];
      doc.setDrawColor(...col);
      doc.setLineWidth(sp.networkType === 'MT' ? 0.5 : 0.32);
      for (let i = 0; i < pts.length - 1; i++) {
        const pa = toOv(pts[i].easting, pts[i].northing);
        const pb = toOv(pts[i + 1].easting, pts[i + 1].northing);
        doc.line(pa.x, pa.y, pb.x, pb.y);
      }
    }

    if (bundle.project.croquiSettings?.showPrunings !== false) {
      for (const pd of bundle.prunings ?? []) {
        const c = toOv(pd.easting, pd.northing);
        doc.setFillColor(34, 197, 94);
        doc.circle(c.x, c.y, 1.0, 'F');
      }
    }

    for (const pt of bundle.points) {
      const c = toOv(pt.easting, pt.northing);
      const col: [number, number, number] =
        pt.status === 'IMPLANTAR'
          ? [239, 68, 68]
          : pt.status === 'RETIRAR'
            ? [22, 163, 74]
            : pt.status === 'DESLOCAR'
              ? [245, 158, 11]
              : [37, 99, 235];
      doc.setDrawColor(...col);
      doc.setFillColor(...col);
      doc.circle(c.x, c.y, 1.25, pt.status === 'IMPLANTAR' ? 'FD' : 'D');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.5);
      doc.setTextColor(15, 23, 42);
      const tw = doc.getTextWidth(pt.code);
      const tx = Math.max(bx + 2, Math.min(bx + bw - tw - 2, c.x + 1.6));
      const ty = Math.max(by + 4, Math.min(by + bh - 6, c.y - 0.8));
      doc.text(pt.code, tx, ty);
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Vista Geral Completa (Auto-Fit +10%) • ${bundle.points.length} poste(s) • ${bundle.spans.length} vão(s)`,
      bx + 3,
      by + bh - 2,
    );
  };

  if (useLandscapeCroqui) {
    doc.addPage('a4', 'landscape');
    page += 1;
    const landY = addCemigHeaderAndFooter(
      doc,
      bundle,
      'Croqui Esquemático da Rede — Enquadramento Automático',
      page,
    );
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('2. CROQUI ESQUEMÁTICO DA REDE (ENQUADRAMENTO AUTOMÁTICO)', 10, landY);
    const availH = 210 - (landY + 4) - 16;
    renderVectorCroquiBox(10, landY + 4, 277, Math.max(60, availH));

    doc.addPage('a4', 'portrait');
    page += 1;
    y = addCemigHeaderAndFooter(
      doc,
      bundle,
      'Relatório Técnico & Quantitativo Completo (cont.)',
      page,
    );
  } else {
    ensureSpace(88);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('2. CROQUI ESQUEMÁTICO DA REDE (ENQUADRAMENTO AUTOMÁTICO)', 10, y);
    y += 4;
    renderVectorCroquiBox(10, y, 190, 78);
    y += 83;
  }

  ensureSpace(12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('3. RELAÇÃO DE POSTES, ESTRUTURAS, DEFLEXÕES E OBSERVAÇÕES', 10, y);
  y += 5;

  doc.setFontSize(7.2);
  const ramaisByPointId = new Map(
    collectPoleRamaisEntries(bundle).map((e) => [e.point.id, e]),
  );

  for (const pt of bundle.points) {
    const obsParts: string[] = [];
    if (pt.status === 'DESLOCAR') {
      obsParts.push(
        `DESLOCAR${pt.displacementTargetCode ? ` -> ${pt.displacementTargetCode}` : ''}${pt.displacementDistanceM ? ` (${pt.displacementDistanceM.toFixed(1)}m)` : ''}${pt.displacementReason ? ` [${pt.displacementReason}]` : ''}`,
      );
    }
    const ramalEntry = ramaisByPointId.get(pt.id);
    if (ramalEntry) {
      const sideSummaries = ramalEntry.rows.map(
        (r) =>
          `${r.patternLabel} | ${r.sideLabel}${r.distanceLabel !== 'N/I' && r.distanceLabel !== '-' ? ` ${r.distanceLabel}` : ''} (${r.conditionLabel})`,
      );
      if (ramalEntry.hasCaixaRamal) {
        sideSummaries.push(`Cx. Ramal (${ramalEntry.caixaRamalQtd ?? 1})`);
      }
      obsParts.push(`Ramais: ${sideSummaries.join(' ; ')}`);
    }
    if (pt.ipSupportType) {
      obsParts.push(`Suporte IP: ${formatIpSupportLabel(pt.ipSupportType)}`);
    }
    if (pt.plannedCable) {
      obsParts.push(`Cabo: ${formatCableForReport(pt.plannedCable)}`);
    }
    if (pt.notes?.trim()) {
      obsParts.push(`Obs: ${pt.notes.trim()}`);
    }
    const defl = deflections.get(pt.id);
    const specTxt = pt.poleHeightM
      ? pt.poleLoadDaN && pt.poleLoadDaN > 0
        ? `${pt.poleHeightM}m/${pt.poleLoadDaN}daN`
        : `${pt.poleHeightM}m`
      : '-';
    const structCombined = [
      formatPointMtStructureLabel(pt),
      formatPointBtStructureLabel(pt),
    ]
      .filter(Boolean)
      .join('/');
    const line = `${pt.code} | ${POLE_TYPE_LABELS[pt.poleType] ?? pt.poleType} (${specTxt}) | ${pt.status}${structCombined ? ` | Est: ${structCombined}` : ''} | E:${pt.easting.toFixed(1)} N:${pt.northing.toFixed(1)} Z:${pt.elevation.toFixed(1)}m${defl ? ` | Defl: ${defl.deflectionDeg.toFixed(1)}°` : ''}`;
    doc.setFont('helvetica', 'normal');
    const lineWrapped = doc.splitTextToSize(line, 188) as string[];
    const obsTxt = obsParts.length > 0 ? `   ↳ ${obsParts.join(' | ')}` : '';
    const obsWrapped = obsTxt ? (doc.splitTextToSize(obsTxt, 188) as string[]) : [];
    const blockH = lineWrapped.length * 3.7 + obsWrapped.length * 3.5 + 1.5;
    ensureSpace(blockH);
    doc.setTextColor(15, 23, 42);
    const lineOut = drawWrappedTextBlock(doc, line, 10, y, 188, 3.7);
    y = lineOut.nextY;
    if (obsTxt) {
      doc.setTextColor(71, 85, 105);
      const obsOut = drawWrappedTextBlock(doc, obsTxt, 10, y, 188, 3.5);
      y = obsOut.nextY;
    }
    y += 1.0;
  }

  y += 3;
  ensureSpace(12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('4. RELAÇÃO DE VÃOS (AÉREOS E SUBTERRÂNEOS) E TRAVESSIAS', 10, y);
  y += 5;

  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  doc.setFontSize(7.5);
  for (const sp of bundle.spans) {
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
    const spanTxt = `${a} -> ${b} | ${effLen.toFixed(2)}m${sp.manualLengthM ? ' (Campo)' : ''} | ${inst}${cut} | ${sp.networkType} | ${formatSpanFullCableSummary(sp)}${crossStr}`;
    doc.setFont('helvetica', 'normal');
    const spanLines = doc.splitTextToSize(spanTxt, 188) as string[];
    ensureSpace(spanLines.length * 3.8 + 1.2);
    const spanOut = drawWrappedTextBlock(doc, spanTxt, 10, y, 188, 3.8);
    y = spanOut.nextY + 0.8;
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
  let startY = addCemigHeaderAndFooter(doc, bundle, title, page);

  if (items.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Nenhuma fotografia registrada neste caderno para este serviço.',
      12,
      startY + 8,
    );
    return doc.output('blob');
  }

  const gapY = 5;
  items.forEach((item, idx) => {
    const slot = idx % 2;
    if (idx > 0 && slot === 0) {
      doc.addPage();
      page += 1;
      startY = addCemigHeaderAndFooter(doc, bundle, `${title} (cont.)`, page);
    }
    const usableH = 297 - 15 - startY;
    const slotH = Math.floor((usableH - gapY) / 2);
    const topY = startY + slot * (slotH + gapY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    const capLines = (
      doc.splitTextToSize(`${item.code} — ${item.caption}`, 182) as string[]
    ).slice(0, 3);
    const captionAreaH = Math.max(10, capLines.length * 3.6 + 4);
    const imgH = Math.max(40, slotH - captionAreaH - 5);

    doc.setDrawColor(203, 213, 225);
    doc.rect(10, topY, 190, slotH);
    if (item.dataUrl.startsWith('data:image/')) {
      try {
        const fmt = item.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        doc.addImage(item.dataUrl, fmt, 14, topY + 2.5, 182, imgH);
      } catch {
        doc.setFontSize(8);
        doc.text('[Imagem indisponível]', 16, topY + imgH * 0.5);
      }
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    drawWrappedTextBlock(
      doc,
      `${item.code} — ${item.caption}`,
      14,
      topY + 2.5 + imgH + 4.5,
      182,
      3.6,
      { maxLines: 3 },
    );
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
  let y = addCemigHeaderAndFooter(
    doc,
    bundle,
    'Relatório Técnico e Fotográfico de Podas',
    page,
  );

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 281) {
      doc.addPage();
      page += 1;
      y = addCemigHeaderAndFooter(
        doc,
        bundle,
        'Relatório Técnico e Fotográfico de Podas (cont.)',
        page,
      );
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
    const titleTxt = `${item.podaId} | Ref: ${item.referenceCode} | ${item.pruningKindLabel}`;
    const metaTxt = `UTM E: ${item.easting.toFixed(2)} | N: ${item.northing.toFixed(2)} | Z: ${item.elevation.toFixed(2)}m | Obs: ${item.notes}`;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    const titleWrapped = doc.splitTextToSize(titleTxt, 190) as string[];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    const metaWrapped = doc.splitTextToSize(metaTxt, 188) as string[];
    const needed = titleWrapped.length * 3.8 + metaWrapped.length * 3.5 + 2.5;
    ensureSpace(needed);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(
      item.severity === 'PESADA' ? 185 : 21,
      item.severity === 'PESADA' ? 28 : 128,
      item.severity === 'PESADA' ? 28 : 61,
    );
    const titleOut = drawWrappedTextBlock(doc, titleTxt, 10, y, 190, 3.8);
    y = titleOut.nextY;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    const metaOut = drawWrappedTextBlock(doc, metaTxt, 12, y, 188, 3.5);
    y = metaOut.nextY + 2.0;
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
    let photoStartY = addCemigHeaderAndFooter(
      doc,
      bundle,
      'Relatório Técnico e Fotográfico de Podas — Fotos Georreferenciadas',
      page,
    );
    const gapY = 5;
    photoEntries.forEach((ph, idx) => {
      const slot = idx % 2;
      if (idx > 0 && slot === 0) {
        doc.addPage();
        page += 1;
        photoStartY = addCemigHeaderAndFooter(
          doc,
          bundle,
          'Relatório Técnico e Fotográfico de Podas — Fotos',
          page,
        );
      }
      const usableH = 297 - 15 - photoStartY;
      const slotH = Math.floor((usableH - gapY) / 2);
      const topY = photoStartY + slot * (slotH + gapY);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.0);
      const capLines = (
        doc.splitTextToSize(`${ph.code} | ${ph.caption}`, 182) as string[]
      ).slice(0, 3);
      const captionAreaH = Math.max(10, capLines.length * 3.6 + 4);
      const imgH = Math.max(40, slotH - captionAreaH - 5);

      doc.setDrawColor(203, 213, 225);
      doc.rect(10, topY, 190, slotH);
      try {
        const fmt = ph.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        doc.addImage(ph.dataUrl, fmt, 14, topY + 2.5, 182, imgH);
      } catch {
        doc.setFontSize(8);
        doc.text('[Foto indisponível]', 16, topY + imgH * 0.5);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.0);
      doc.setTextColor(15, 23, 42);
      drawWrappedTextBlock(
        doc,
        `${ph.code} | ${ph.caption}`,
        14,
        topY + 2.5 + imgH + 4.5,
        182,
        3.6,
        { maxLines: 3 },
      );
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
    const metrics = extractRealClearanceMetrics(cl, bundle.points);
    const p1 = metrics.fromPointId ? ptMap.get(metrics.fromPointId) : undefined;
    const p2 = metrics.toPointId ? ptMap.get(metrics.toPointId) : undefined;
    const refPt = p1 ?? (metrics.pointId ? ptMap.get(metrics.pointId) : undefined);
    const hasCustomAnchor =
      typeof cl.anchorEasting === 'number' &&
      cl.anchorEasting !== 0 &&
      typeof cl.anchorNorthing === 'number' &&
      cl.anchorNorthing !== 0;
    const easting =
      hasCustomAnchor
        ? cl.anchorEasting
        : p1 && p2
          ? (p1.easting + p2.easting) / 2
          : refPt?.easting ?? 0;
    const northing =
      hasCustomAnchor
        ? cl.anchorNorthing
        : p1 && p2
          ? (p1.northing + p2.northing) / 2
          : refPt?.northing ?? 0;
    const elevation =
      hasCustomAnchor && cl.anchorElevation
        ? cl.anchorElevation
        : p1 && p2
          ? (p1.elevation + p2.elevation) / 2
          : refPt?.elevation ?? 0;
    const statusLabel =
      metrics.status === 'CONFORME'
        ? `Situação ${cl.situationNumber} — Conforme (Afastamento Regulamentar)`
        : `Situação ${cl.situationNumber} — Irregular / Risco de Contato`;
    const refLabel =
      p1 && p2
        ? `${cl.code} (Vão ${p1.code} -> ${p2.code})`
        : `${cl.code}${refPt ? ` (${refPt.code})` : ''}`;
    const baseNotes = cl.stamp?.notas || cl.title || '-';
    const fullNotes = metrics.dimsSummary
      ? `${baseNotes} | Cotas: ${metrics.dimsSummary}`
      : baseNotes;

    cards.push({
      refId: refLabel,
      poleCode: refPt?.code || cl.code,
      poleSpecLabel: refPt ? formatRemoPoleSpec(refPt) : '11m',
      poleHeightM: refPt?.poleHeightM ?? 11,
      pointId: metrics.pointId,
      fromPointId: metrics.fromPointId,
      toPointId: metrics.toPointId,
      clearanceCode: cl.code,
      clearanceRecord: cl,
      easting,
      northing,
      elevation,
      buildingType: 'RESIDENCIAL',
      buildingTypeLabel: cl.title || `Situação ${cl.situationNumber}`,
      horizontalDistM: metrics.criticalHorizontalM,
      verticalDistM: metrics.verticalDistM,
      cableHeightM: metrics.cableHeightM,
      sidewalkWidthM: metrics.sidewalkWidthM,
      buildingSide: cl.ladoEdificacao ?? 'DIREITO',
      voltageLevel: 'MT_CONVENCIONAL',
      voltageLabel: `Situação CEMIG ${cl.situationNumber}`,
      status: metrics.status,
      statusLabel,
      solutionLabel:
        metrics.status === 'CONFORME'
          ? 'Atende referência normativa CEMIG ND-2.1/2.7'
          : 'Adequação / Afastamento Predial CEMIG ND-2.1/2.7',
      notes: fullNotes,
      photoDataUrl:
        cl.photos?.[0]?.dataUrl ||
        (refPt ? photosByPoint.get(refPt.id) : undefined) ||
        (p2 ? photosByPoint.get(p2.id) : undefined),
    });
  }

  let page = 1;
  let y = addCemigHeaderAndFooter(
    doc,
    bundle,
    'Relatório Técnico — Situação de Afastamento de Rede Predial',
    page,
    'Havoc — Engenharia & Topografia de Redes | Padrão CEMIG (ND-2.1 / ND-2.7 / ND-3.1)',
  );

  const conformCount = cards.filter((c) => c.status === 'CONFORME').length;
  const irregularCount = cards.length - conformCount;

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

  for (let cardIdx = 0; cardIdx < cards.length; cardIdx += 1) {
    const card = cards[cardIdx];
    const drawingBlockH = 68;
    const metaMaxW = 184;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    const utmTxt = `UTM E:${card.easting.toFixed(2)} | N:${card.northing.toFixed(2)} | Z:${card.elevation.toFixed(2)}m | Lado Edificação: ${card.buildingSide}`;
    const edifTxt = `Edificação: ${card.buildingTypeLabel} | Tensão: ${card.voltageLabel}`;
    const dimTxt = `dH: ${card.horizontalDistM !== undefined ? `${card.horizontalDistM.toFixed(2).replace('.', ',')} m` : 'N/I'} | dV: ${card.verticalDistM !== undefined ? `${card.verticalDistM.toFixed(2).replace('.', ',')} m` : 'N/I'} | Altura Cabo (H): ${card.cableHeightM !== undefined ? `${card.cableHeightM.toFixed(2).replace('.', ',')} m` : 'N/I'}${card.sidewalkWidthM !== undefined ? ` | Calçada: ${card.sidewalkWidthM.toFixed(2).replace('.', ',')} m` : ''}`;
    const solTxt = `Solução: ${card.solutionLabel}`;
    const utmLines = doc.splitTextToSize(utmTxt, metaMaxW) as string[];
    const edifLines = doc.splitTextToSize(edifTxt, metaMaxW) as string[];
    const dimLines = doc.splitTextToSize(dimTxt, metaMaxW) as string[];
    doc.setFont('helvetica', 'bold');
    const solLines = doc.splitTextToSize(solTxt, metaMaxW) as string[];
    doc.setFont('helvetica', 'normal');
    const obsLines = (
      doc.splitTextToSize(`Obs: ${card.notes}`, metaMaxW) as string[]
    ).slice(0, 3);

    const headerAndMetaH =
      9.5 +
      (utmLines.length +
        edifLines.length +
        dimLines.length +
        solLines.length +
        obsLines.length) *
        3.6 +
      2.5;

    doc.setFontSize(7.0);
    const phSideMaxW = 84;
    const phSideLines = card.photoDataUrl
      ? [
          ...(doc.splitTextToSize(`Ponto / Vão: ${card.refId}`, phSideMaxW) as string[]),
          ...(doc.splitTextToSize(
            `Coordenadas: E:${card.easting.toFixed(2)} N:${card.northing.toFixed(2)}`,
            phSideMaxW,
          ) as string[]),
          ...(doc.splitTextToSize(`Situação: ${card.statusLabel}`, phSideMaxW) as string[]),
          ...(doc.splitTextToSize(`Solução: ${card.solutionLabel}`, phSideMaxW) as string[]),
        ]
      : [];
    const photoBlockH = card.photoDataUrl
      ? Math.max(54, 11 + phSideLines.length * 3.5 + 4)
      : 0;
    const cardTotalH = headerAndMetaH + drawingBlockH + photoBlockH + 4;

    if (cardIdx > 0 || y + cardTotalH > 281) {
      doc.addPage();
      page += 1;
      y = addCemigHeaderAndFooter(
        doc,
        bundle,
        `Relatório Técnico — Afastamento Predial (${card.refId})`,
        page,
        'Havoc — Engenharia & Topografia de Redes | Padrão CEMIG (ND-2.1 / ND-2.7 / ND-3.1)',
      );
    }

    const isAlert = card.status !== 'CONFORME';
    doc.setDrawColor(isAlert ? 220 : 148, isAlert ? 38 : 163, isAlert ? 38 : 184);
    doc.setLineWidth(isAlert ? 0.55 : 0.32);
    doc.rect(10, y, 190, cardTotalH - 2);

    doc.setFillColor(isAlert ? 254 : 248, isAlert ? 226 : 250, isAlert ? 226 : 252);
    doc.rect(10, y, 190, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(isAlert ? 185 : 15, isAlert ? 28 : 23, isAlert ? 28 : 42);
    drawFittedSingleLineText(
      doc,
      `${card.refId}  •  ${card.statusLabel}`,
      13,
      y + 4.8,
      184,
      8.5,
      6.0,
    );

    let mty = y + 10.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(30, 41, 59);
    mty = drawWrappedTextBlock(doc, utmTxt, 13, mty, metaMaxW, 3.6).nextY;
    mty = drawWrappedTextBlock(doc, edifTxt, 13, mty, metaMaxW, 3.6).nextY;
    mty = drawWrappedTextBlock(doc, dimTxt, 13, mty, metaMaxW, 3.6).nextY;
    doc.setFont('helvetica', 'bold');
    mty = drawWrappedTextBlock(doc, solTxt, 13, mty, metaMaxW, 3.6).nextY;
    doc.setFont('helvetica', 'normal');
    drawWrappedTextBlock(doc, `Obs: ${card.notes}`, 13, mty, metaMaxW, 3.6, {
      maxLines: 3,
    });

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
        doc.text('REGISTRO FOTOGRÁFICO DE CAMPO', 108, photoTopY + 6.5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.0);
        doc.setTextColor(51, 65, 85);
        let pty = photoTopY + 11.5;
        pty = drawWrappedTextBlock(doc, `Ponto / Vão: ${card.refId}`, 108, pty, phSideMaxW, 3.5).nextY + 0.6;
        pty = drawWrappedTextBlock(
          doc,
          `Coordenadas: E:${card.easting.toFixed(2)} N:${card.northing.toFixed(2)}`,
          108,
          pty,
          phSideMaxW,
          3.5,
        ).nextY + 0.6;
        pty = drawWrappedTextBlock(doc, `Situação: ${card.statusLabel}`, 108, pty, phSideMaxW, 3.5).nextY + 0.6;
        drawWrappedTextBlock(doc, `Solução: ${card.solutionLabel}`, 108, pty, phSideMaxW, 3.5);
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
          .map((c) => `${c.lng.toFixed(7)},${c.lat.toFixed(7)},0`)
          .join(' ');
        return `
    <Placemark>
      <name>${escapeXml(`${en.podaId} - ${en.pruningKindLabel} (${en.referenceCode})`)}</name>
      <styleUrl>${styleId}</styleUrl>
      <description>${desc}</description>
      <LineString>
        <tessellate>1</tessellate>
        <altitudeMode>clampToGround</altitudeMode>
        <gx:altitudeMode>clampToGround</gx:altitudeMode>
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
        <altitudeMode>clampToGround</altitudeMode>
        <gx:altitudeMode>clampToGround</gx:altitudeMode>
        <coordinates>${en.lng.toFixed(7)},${en.lat.toFixed(7)},0</coordinates>
      </Point>
    </Placemark>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
  <Document>
    <name>Podas - ${escapeXml(bundle.project.name)} (Havoc CEMIG)</name>
    <Style id="style_poda_leve">
      <IconStyle>
        <color>ff00ff00</color>
        <scale>1.1</scale>
        <hotSpot x="0.5" y="0.5" xunits="fraction" yunits="fraction"/>
      </IconStyle>
      <LineStyle><color>ff00ff00</color><width>4</width></LineStyle>
    </Style>
    <Style id="style_poda_pesada">
      <IconStyle>
        <color>ff0088ff</color>
        <scale>1.25</scale>
        <hotSpot x="0.5" y="0.5" xunits="fraction" yunits="fraction"/>
      </IconStyle>
      <LineStyle><color>ff0088ff</color><width>5</width></LineStyle>
    </Style>
    <Folder>
      <name>Manejo Arbóreo e Podas (${entries.length})</name>
      ${placemarks}
    </Folder>
  </Document>
</kml>`;
}

/**
 * Gera Dossiê exclusivo de Podas (.ZIP)
 */
export async function generatePruningsDossierZipBlob(
  bundle: ExportBundle,
  opts?: {
    includeWatermark?: boolean;
    onProgress?: (current: number, total: number, fileName: string) => void;
  },
): Promise<Blob> {
  const hydratedBundle = await hydrateBundlePhotosFromDisk(bundle);
  const zip = new JSZip();
  const safeName = sanitizeFilename(hydratedBundle.project.name) || 'Servico';
  zip.file(
    '05_Relatorio_Tecnico_e_Fotografico_Podas.pdf',
    generatePruningsReportAndPhotoPdfBlob(hydratedBundle, opts),
  );
  zip.file(
    `06_Podas_${safeName}.kml`,
    generatePruningsOnlyKmlString(hydratedBundle),
  );
  const pruningsFolder = zip.folder('fotos/Podas');
  const entries = collectConsolidatedPrunings(hydratedBundle);
  const totalPhotos = entries.reduce((sum, en) => sum + en.photos.length, 0);
  let processed = 0;
  for (const en of entries) {
    for (let idx = 0; idx < en.photos.length; idx++) {
      const src = en.photos[idx];
      processed += 1;
      const fname = `PODA_${en.refId}_Foto_${idx + 1}.jpg`;
      opts?.onProgress?.(processed, totalPhotos, fname);
      if (src.startsWith('data:image/')) {
        pruningsFolder?.file(fname, dataUrlToUint8Array(src), {
          compression: 'STORE',
        });
      }
    }
  }
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}

async function hydrateBundlePhotosFromDisk(
  bundle: ExportBundle,
): Promise<ExportBundle> {
  let photosChanged = false;
  const hydratedPhotos = [];
  for (const ph of bundle.photos ?? []) {
    if (ph.dataUrl && ph.dataUrl.startsWith('data:image/')) {
      hydratedPhotos.push(ph);
      continue;
    }
    const diskDataUrl = await readPhotoDataUrlFromDisk(ph);
    if (diskDataUrl && diskDataUrl.startsWith('data:image/')) {
      photosChanged = true;
      hydratedPhotos.push({
        ...ph,
        dataUrl: diskDataUrl,
        thumbnailDataUrl: ph.thumbnailDataUrl || diskDataUrl,
      });
    } else {
      hydratedPhotos.push(ph);
    }
  }

  let pruningsChanged = false;
  const hydratedPrunings = [];
  for (const pd of bundle.prunings ?? []) {
    const existingList = pd.photos ?? [];
    if (existingList.length === 0) {
      if (
        !pd.photoDataUrl &&
        (pd.photoLocalFileUri || pd.photoRelativePath || pd.photoFileName)
      ) {
        const diskUrl = await readPhotoDataUrlFromDisk({
          id: `${pd.id}-legacy`,
          relativePath: pd.photoRelativePath,
          localFileUri: pd.photoLocalFileUri,
          fileName: pd.photoFileName,
          projectId: pd.projectId || bundle.project.id,
        });
        if (diskUrl && diskUrl.startsWith('data:image/')) {
          pruningsChanged = true;
          hydratedPrunings.push({
            ...pd,
            photoDataUrl: diskUrl,
            photoThumbnailDataUrl: pd.photoThumbnailDataUrl || diskUrl,
          });
          continue;
        }
      }
      hydratedPrunings.push(pd);
      continue;
    }

    let listChanged = false;
    const nextList = [];
    for (const ph of existingList) {
      if (ph.dataUrl && ph.dataUrl.startsWith('data:image/')) {
        nextList.push(ph);
        continue;
      }
      const diskUrl = await readPhotoDataUrlFromDisk({
        id: ph.id,
        dataUrl: ph.dataUrl,
        relativePath: ph.relativePath,
        localFileUri: ph.localFileUri,
        fileName: ph.fileName,
        projectId: ph.projectId || pd.projectId || bundle.project.id,
      });
      if (diskUrl && diskUrl.startsWith('data:image/')) {
        listChanged = true;
        pruningsChanged = true;
        nextList.push({
          ...ph,
          dataUrl: diskUrl,
          thumbnailDataUrl: ph.thumbnailDataUrl || diskUrl,
        });
      } else {
        nextList.push(ph);
      }
    }

    if (listChanged) {
      hydratedPrunings.push({
        ...pd,
        photos: nextList,
        photoDataUrl: nextList[0]?.dataUrl || pd.photoDataUrl,
        photoThumbnailDataUrl:
          nextList[0]?.thumbnailDataUrl ||
          nextList[0]?.dataUrl ||
          pd.photoThumbnailDataUrl,
      });
    } else {
      hydratedPrunings.push(pd);
    }
  }

  if (!photosChanged && !pruningsChanged) return bundle;
  return {
    ...bundle,
    photos: photosChanged ? hydratedPhotos : bundle.photos,
    prunings: pruningsChanged ? hydratedPrunings : bundle.prunings,
  };
}

/**
 * Gera .ZIP exclusivo com pastas Fotos/, fotos/Postes/ e fotos/Podas/,
 * lendo e empacotando cada foto sequencialmente (uma por vez) para evitar picos de RAM.
 */
export async function generatePhotosOnlyZipBlob(
  bundle: ExportBundle,
  opts?: {
    includeWatermark?: boolean;
    onProgress?: (current: number, total: number, fileName: string) => void;
  },
): Promise<Blob> {
  const zip = new JSZip();
  const rootFotosFolder = zip.folder('Fotos');
  const polesFolder = zip.folder('fotos/Postes');
  const pruningsFolder = zip.folder('fotos/Podas');
  const usedRootNames = new Set<string>();

  const poleItems = collectAllProjectPhotos(bundle).filter(
    (ph) => ph.category === 'POSTE',
  );
  let totalPhotos = poleItems.length;
  for (const pd of bundle.prunings ?? []) {
    const listLen = pd.photos?.length ?? 0;
    if (listLen > 0) totalPhotos += listLen;
    else if (
      pd.photoDataUrl ||
      pd.photoLocalFileUri ||
      pd.photoRelativePath ||
      pd.photoFileName ||
      pd.photoThumbnailDataUrl
    ) {
      totalPhotos += 1;
    }
  }
  let processed = 0;

  for (const ph of poleItems) {
    processed += 1;
    opts?.onProgress?.(processed, totalPhotos, ph.filename);
    const src =
      (ph.dataUrl && ph.dataUrl.startsWith('data:image/') ? ph.dataUrl : null) ??
      (await readPhotoDataUrlFromDisk({
        id: ph.photoId || ph.id,
        dataUrl: ph.dataUrl,
        relativePath: ph.relativePath,
        localFileUri: ph.localFileUri,
        fileName: ph.filename,
        projectId: ph.projectId || bundle.project.id,
      })) ??
      ph.thumbnailDataUrl;

    if (src && src.startsWith('data:image/')) {
      const bytes = dataUrlToUint8Array(src);
      polesFolder?.file(ph.filename, bytes, { compression: 'STORE' });
      let uniqueName = ph.filename;
      if (usedRootNames.has(uniqueName.toLowerCase())) {
        uniqueName = `${ph.folderName}_${ph.filename}`;
      }
      usedRootNames.add(uniqueName.toLowerCase());
      rootFotosFolder?.file(uniqueName, bytes, { compression: 'STORE' });
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }

  for (const pd of bundle.prunings ?? []) {
    const refId =
      pd.code || pd.species.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 14) || pd.id;
    const list = pd.photos ?? [];
    if (list.length > 0) {
      for (let idx = 0; idx < list.length; idx++) {
        const ph = list[idx];
        const fname = `PODA_${refId}_Foto_${idx + 1}.jpg`;
        processed += 1;
        opts?.onProgress?.(processed, totalPhotos, fname);
        const src =
          (ph.dataUrl && ph.dataUrl.startsWith('data:image/') ? ph.dataUrl : null) ??
          (await readPhotoDataUrlFromDisk({
            id: ph.id,
            dataUrl: ph.dataUrl,
            relativePath: ph.relativePath,
            localFileUri: ph.localFileUri,
            fileName: ph.fileName,
            projectId: ph.projectId || pd.projectId || bundle.project.id,
          })) ??
          ph.thumbnailDataUrl;
        if (src && src.startsWith('data:image/')) {
          pruningsFolder?.file(fname, dataUrlToUint8Array(src), {
            compression: 'STORE',
          });
          await new Promise<void>((r) => setTimeout(r, 0));
        }
      }
    } else if (
      pd.photoDataUrl ||
      pd.photoLocalFileUri ||
      pd.photoRelativePath ||
      pd.photoFileName ||
      pd.photoThumbnailDataUrl
    ) {
      const fname = `PODA_${refId}_Foto_1.jpg`;
      processed += 1;
      opts?.onProgress?.(processed, totalPhotos, fname);
      const src =
        (pd.photoDataUrl && pd.photoDataUrl.startsWith('data:image/')
          ? pd.photoDataUrl
          : null) ??
        (pd.photoLocalFileUri || pd.photoRelativePath || pd.photoFileName
          ? await readPhotoDataUrlFromDisk({
              id: `${pd.id}-legacy`,
              relativePath: pd.photoRelativePath,
              localFileUri: pd.photoLocalFileUri,
              fileName: pd.photoFileName,
              projectId: pd.projectId || bundle.project.id,
            })
          : null) ??
        pd.photoThumbnailDataUrl;
      if (src && src.startsWith('data:image/')) {
        pruningsFolder?.file(fname, dataUrlToUint8Array(src), {
          compression: 'STORE',
        });
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    }
  }

  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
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
    satelliteProvider?: SatelliteProvider;
    satCroquiPdfBlob?: Blob;
    whiteCroquiPdfBlob?: Blob;
    onProgress?: (current: number, total: number, fileName: string) => void;
  },
): Promise<Blob> {
  const hydratedBundle = await hydrateBundlePhotosFromDisk(bundle);
  const zip = new JSZip();
  const includeKml = opts?.includeKmlInPdf ?? true;
  const safeName = sanitizeFilename(hydratedBundle.project.name) || 'Servico';
  const scaleDenom = opts?.scaleDenom ?? 1000;
  const preferredScale =
    scaleDenom === 500 || scaleDenom === 1000 || scaleDenom === 2000
      ? scaleDenom
      : undefined;

  const sheetFormatRule =
    hydratedBundle.project.croquiSettings?.exportFormatRule ?? 'AUTO';
  const gridStylePref =
    hydratedBundle.project.croquiSettings?.gridStyle ??
    (hydratedBundle.project.croquiSettings?.showGrid === false ? 'OFF' : 'SUBTLE');

  const satPdf =
    opts?.satCroquiPdfBlob ??
    (
      await generateCroquiMultipagePdf(hydratedBundle, {
        mode: 'SATELLITE',
        includeKmlInPdf: includeKml,
        scaleDenom: preferredScale,
        sheetFormat: sheetFormatRule,
        gridStyle: gridStylePref,
        satelliteProvider: opts?.satelliteProvider ?? 'GOOGLE_HYBRID',
      })
    ).blob;
  const whitePdf =
    opts?.whiteCroquiPdfBlob ??
    (
      await generateCroquiMultipagePdf(hydratedBundle, {
        mode: 'WHITE_CAD',
        includeKmlInPdf: includeKml,
        scaleDenom: preferredScale,
        sheetFormat: sheetFormatRule,
        gridStyle: gridStylePref,
      })
    ).blob;

  zip.file(`01_Croqui_Satelite_1_${scaleDenom}.pdf`, satPdf);
  zip.file(`02_Croqui_Fundo_Branco_1_${scaleDenom}.pdf`, whitePdf);
  zip.file(
    '03_Relatorio_Tecnico_e_Quantitativo.pdf',
    generateTechnicalQuantitativePdfBlob(hydratedBundle),
  );
  zip.file(
    '04_Relatorio_Fotografico_Postes.pdf',
    generatePolesPhotoBookPdfBlob(hydratedBundle, opts),
  );
  zip.file(
    '05_Relatorio_Tecnico_e_Fotografico_Podas.pdf',
    generatePruningsReportAndPhotoPdfBlob(hydratedBundle, opts),
  );
  zip.file(
    '06_Relatorio_e_Croquis_Afastamento_Predial.pdf',
    generateBuildingClearancePdfBlob(hydratedBundle),
  );
  if (hasAnyProjectRamais(hydratedBundle)) {
    zip.file(
      '09_Relatorio_e_Croquis_Ramais.pdf',
      generateRamaisReportPdfBlob(hydratedBundle),
    );
  }
  if (hasAnyCrossingDossierData(hydratedBundle)) {
    zip.file(
      '11_Relatorio_Travessia_Ocupacao_Faixa.pdf',
      generateCrossingDossierPdfBlob(hydratedBundle),
    );
  }
  if (
    (hydratedBundle.prordrEntries?.length ?? 0) > 0 ||
    hydratedBundle.points.length >= 2
  ) {
    zip.file(
      '12_Caderneta_PRORDR_REMO_A3.pdf',
      generatePrordrA3PdfBlob(hydratedBundle),
    );
    zip.file(
      '12_Caderneta_PRORDR_REMO.csv',
      generatePrordrCsvString(hydratedBundle),
    );
  }
  zip.file(
    `07_Levantamento_Completo_${safeName}.kml`,
    generateKmlString(hydratedBundle),
  );
  zip.file(
    `07_Levantamento_Completo_${safeName}.kmz`,
    await generateKmzBlob(hydratedBundle),
  );
  zip.file(
    `08_Podas_${safeName}.kml`,
    generatePruningsOnlyKmlString(hydratedBundle),
  );
  zip.file(
    `09_Levantamento_${safeName}_UTM23S.dxf`,
    generateDxfString(hydratedBundle),
  );
  zip.file(
    `10_Coordenadas_Altimetria_${safeName}.csv`,
    generateCsvString(hydratedBundle),
  );
  zip.file(
    `11_Backup_Projeto_${safeName}.json`,
    JSON.stringify(hydratedBundle, null, 2),
  );

  const rootFotosFolder = zip.folder('Fotos');
  const polesFolder = zip.folder('fotos/Postes');
  const pruningsFolder = zip.folder('fotos/Podas');
  const usedRootNames = new Set<string>();
  const polePhotos = collectAllProjectPhotos(hydratedBundle).filter(
    (ph) => ph.category === 'POSTE',
  );
  const pruningEntries = collectConsolidatedPrunings(hydratedBundle);
  const totalZipPhotos =
    polePhotos.length +
    pruningEntries.reduce((sum, en) => sum + en.photos.length, 0);
  let processedZipPhotos = 0;

  for (const ph of polePhotos) {
    processedZipPhotos += 1;
    opts?.onProgress?.(processedZipPhotos, totalZipPhotos, ph.filename);
    const src = ph.dataUrl || ph.thumbnailDataUrl;
    if (src && src.startsWith('data:image/')) {
      const bytes = dataUrlToUint8Array(src);
      polesFolder?.file(ph.filename, bytes, { compression: 'STORE' });
      let uniqueName = ph.filename;
      if (usedRootNames.has(uniqueName.toLowerCase())) {
        uniqueName = `${ph.folderName}_${ph.filename}`;
      }
      usedRootNames.add(uniqueName.toLowerCase());
      rootFotosFolder?.file(uniqueName, bytes, { compression: 'STORE' });
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }
  for (const en of pruningEntries) {
    for (let idx = 0; idx < en.photos.length; idx++) {
      const src = en.photos[idx];
      const fname = `PODA_${en.refId}_Foto_${idx + 1}.jpg`;
      processedZipPhotos += 1;
      opts?.onProgress?.(processedZipPhotos, totalZipPhotos, fname);
      if (src.startsWith('data:image/')) {
        pruningsFolder?.file(fname, dataUrlToUint8Array(src), {
          compression: 'STORE',
        });
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    }
  }

  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}
