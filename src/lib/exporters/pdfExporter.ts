import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getFencePhotos, getPruningPhotos } from '../photoAttachments';
import {
  buildRoadClearanceRows,
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
  formatRemoPoleSpec,
} from '../remoCemigFormatting';
import { formatCableForReport, resolveSpanCables } from '../spanCables';
import { computeFenceGeometryUtm } from '../../components/CroquiSymbols';
import { drawFenceSegmentPdf } from './pdfFenceRenderer';
import { formatWeatherReportSummary } from '../weather';
import {
  createPdfFlow,
  drawFittedSingleLineText,
  drawPageFooterLine,
  drawWrappedTextBlock,
  getLastAutoTableY,
} from './pdfLayoutHelper';
import {
  computeContainRect,
  computeWorldCroquiBoundingBox,
  readImageDataUrlDimensions,
  shouldUseLandscapeForCroqui,
} from './croquiAutoFit';
import { type ExportBundle } from './types';

function drawPdfMainHeader(doc: jsPDF, bundle: ExportBundle): number {
  const w = 210;
  const maxTextW = 182;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const projLine = `Projeto: ${bundle.project.name} | ${formatWeatherReportSummary(bundle.project, bundle.weather)}`;
  const projLines = (doc.splitTextToSize(projLine, maxTextW) as string[]).slice(0, 2);

  doc.setFontSize(8.2);
  const metaLine = `Concessionária: ${bundle.project.concessionaire} | Datum: ${bundle.project.datum} UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere} | Emissão: ${new Date().toLocaleDateString('pt-BR')}`;
  const metaLines = (doc.splitTextToSize(metaLine, maxTextW) as string[]).slice(0, 2);

  const headerH = Math.max(28, 17 + projLines.length * 4.0 + metaLines.length * 3.8);

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, headerH, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFontSize(13.0);
  doc.setFont('helvetica', 'bold');
  drawFittedSingleLineText(
    doc,
    'CROQUI GEORREFERENCIADO — PADRÃO TÉCNICO CEMIG',
    14,
    9.5,
    maxTextW,
    13.0,
    9.0,
  );
  doc.setFontSize(7.8);
  doc.text(
    '(ND-2.1 / ND-2.2 / ND-2.7 / ND-2.9 / ND-3.1 / ND-3.2 / ND-5.1 / ND-5.2)',
    14,
    14.0,
  );

  doc.setTextColor(226, 232, 240);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  let cy = 18.8;
  projLines.forEach((ln) => {
    doc.text(ln, 14, cy);
    cy += 4.0;
  });
  doc.setFontSize(8.2);
  metaLines.forEach((ln) => {
    doc.text(ln, 14, cy);
    cy += 3.8;
  });

  return headerH + 6;
}

function drawPdfCompactHeader(doc: jsPDF, bundle: ExportBundle): number {
  const w = doc.internal.pageSize.getWidth();
  const maxTextW = Math.max(40, w - 28);
  const compactH = 15;
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, compactH, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFont('helvetica', 'bold');
  drawFittedSingleLineText(
    doc,
    `CROQUI GEORREFERENCIADO CEMIG — ${bundle.project.name}`,
    14,
    6.8,
    maxTextW,
    9.5,
    6.8,
  );
  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  drawFittedSingleLineText(
    doc,
    `${formatWeatherReportSummary(bundle.project, bundle.weather)} | UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`,
    14,
    11.8,
    maxTextW,
    7.4,
    5.6,
  );
  return 21;
}

function drawNorthArrowPdf(doc: jsPDF, cx: number, topY: number): void {
  const boxW = 9;
  const boxH = 14;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.25);
  doc.roundedRect(cx - boxW / 2, topY, boxW, boxH, 1, 1, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.4);
  doc.setTextColor(15, 23, 42);
  doc.text('N', cx, topY + 4.0, { align: 'center' });

  const tipY = topY + 5.2;
  const baseY = topY + 11.8;
  // Metade esquerda escura (Norte)
  doc.setFillColor(15, 23, 42);
  doc.triangle(cx, tipY, cx - 2.3, baseY, cx, baseY - 1.6, 'F');
  // Metade direita clara com contorno
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.25);
  doc.triangle(cx, tipY, cx + 2.3, baseY, cx, baseY - 1.6, 'FD');
}

function drawFullExtentOverviewPdf(
  doc: jsPDF,
  bundle: ExportBundle,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  const worldBox = computeWorldCroquiBoundingBox(bundle, {
    paddingRatio: 0.10,
    minSpanM: 20,
  });

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.rect(x, y, w, h, 'FD');

  if (!worldBox || bundle.points.length === 0 && (bundle.prunings?.length ?? 0) === 0 && (bundle.fences?.length ?? 0) === 0 && (bundle.vectorDrawings?.length ?? 0) === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Sem pontos georreferenciados para croqui geral.', x + w / 2, y + h / 2, {
      align: 'center',
    });
    return;
  }

  const innerPad = 6;
  const availX = x + innerPad;
  const availY = y + innerPad;
  const availW = Math.max(10, w - innerPad * 2 - 11);
  const availH = Math.max(10, h - innerPad * 2 - 7);
  const fit = computeContainRect(
    worldBox.widthM,
    worldBox.heightM,
    availX,
    availY,
    availW,
    availH,
  );

  const toPt = (e: number, n: number) => ({
    px: fit.x + (e - worldBox.minE) * fit.scale,
    py: fit.y + (worldBox.maxN - n) * fit.scale,
  });

  const statusColor = (status: string): [number, number, number] => {
    if (status === 'IMPLANTAR') return [239, 68, 68];
    if (status === 'RETIRAR') return [22, 163, 74];
    if (status === 'DESLOCAR') return [245, 158, 11];
    return [37, 99, 235];
  };

  for (const vd of bundle.vectorDrawings ?? []) {
    if (!vd.points || vd.points.length < 2) continue;
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.28);
    for (let i = 0; i < vd.points.length - 1; i++) {
      const p1 = toPt(vd.points[i].easting, vd.points[i].northing);
      const p2 = toPt(vd.points[i + 1].easting, vd.points[i + 1].northing);
      doc.line(p1.px, p1.py, p2.px, p2.py);
    }
  }

  for (const fn of bundle.fences ?? []) {
    const geom = computeFenceGeometryUtm(fn, ptMap);
    if (!geom || geom.vertices.length < 2) continue;
    let bestLen = -1;
    let bestMidX = 0;
    let bestMidY = 0;
    let bestNx = 0;
    let bestNy = -1;
    for (let i = 0; i < geom.vertices.length - 1; i++) {
      const pa = toPt(geom.vertices[i].easting, geom.vertices[i].northing);
      const pb = toPt(geom.vertices[i + 1].easting, geom.vertices[i + 1].northing);
      drawFenceSegmentPdf(
        doc,
        pa.px,
        pa.py,
        pb.px,
        pb.py,
        fn.fenceType,
        [180, 83, 9],
        { lineWidth: 0.28, spacingMm: 6.0, xHalfArmMm: 0.65, endTicks: false },
      );
      const segLen = Math.hypot(pb.px - pa.px, pb.py - pa.py);
      if (segLen > bestLen) {
        bestLen = segLen;
        bestMidX = (pa.px + pb.px) / 2;
        bestMidY = (pa.py + pb.py) / 2;
        if (segLen > 0.2) {
          const rx = -(pb.py - pa.py) / segLen;
          const ry = (pb.px - pa.px) / segLen;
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
    const fx = Math.max(x + 1.5, Math.min(x + w - pillW - 1.5, rawCx - pillW / 2));
    const fy = Math.max(y + 1.5, Math.min(y + h - pillH - 1.5, rawCy - pillH / 2));
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(180, 83, 9);
    doc.setLineWidth(0.18);
    doc.roundedRect(fx, fy, pillW, pillH, 0.5, 0.5, 'FD');
    doc.setTextColor(146, 64, 14);
    doc.text(fLabel, fx + pillW / 2, fy + 2.0, { align: 'center' });
  }

  for (const sp of bundle.spans) {
    const a = ptMap.get(sp.fromPointId) ?? sp.startCoord;
    const b = ptMap.get(sp.toPointId) ?? sp.endCoord;
    if (!a || !b) continue;
    const pts = [a, ...(sp.curveVerticesUtm ?? []), b];
    const col = statusColor(sp.status);
    doc.setDrawColor(...col);
    doc.setLineWidth(sp.networkType === 'MT' ? 0.55 : 0.35);
    for (let i = 0; i < pts.length - 1; i++) {
      const pa = toPt(pts[i].easting, pts[i].northing);
      const pb = toPt(pts[i + 1].easting, pts[i + 1].northing);
      doc.line(pa.px, pa.py, pb.px, pb.py);
    }
  }

  if (bundle.project.croquiSettings?.showPrunings !== false) {
    for (const pd of bundle.prunings ?? []) {
      const c = toPt(pd.easting, pd.northing);
      doc.setFillColor(34, 197, 94);
      doc.circle(c.px, c.py, 1.1, 'F');
    }
  }

  for (const pt of bundle.points) {
    const c = toPt(pt.easting, pt.northing);
    const col = statusColor(pt.status);
    doc.setDrawColor(...col);
    doc.setFillColor(...col);
    doc.circle(c.px, c.py, 1.35, pt.status === 'IMPLANTAR' ? 'FD' : 'D');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor(15, 23, 42);
    const tw = doc.getTextWidth(pt.code);
    const tx = Math.max(x + 2, Math.min(x + w - tw - 2, c.px + 1.8));
    const ty = Math.max(y + 4, Math.min(y + h - 6, c.py - 1.0));
    doc.text(pt.code, tx, ty);
  }

  for (const ann of bundle.annotations ?? []) {
    if (typeof ann.utmE !== 'number' || typeof ann.utmN !== 'number') continue;
    const c = toPt(ann.utmE, ann.utmN);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.2);
    doc.setTextColor(51, 65, 85);
    const aw = doc.getTextWidth(ann.text);
    const ax = Math.max(x + 2, Math.min(x + w - aw - 2, c.px + 1.2));
    const ay = Math.max(y + 4, Math.min(y + h - 6, c.py + 1.5));
    doc.text(ann.text, ax, ay);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(71, 85, 105);
  drawFittedSingleLineText(
    doc,
    `Auto-Enquadramento (Padding 10%): ${bundle.points.length} poste(s) - ${bundle.spans.length} vão(s) - SIRGAS 2000 UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`,
    x + 4,
    y + h - 2.4,
    w - 8,
    6.0,
    4.6,
  );

  // Seta de Norte vetorial em área reservada no canto superior direito
  drawNorthArrowPdf(doc, x + w - 7.5, y + 3.0);
}

export function generatePdfBlob(
  bundle: ExportBundle,
  croquiDataUrl?: string,
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pointMap = new Map(bundle.points.map((p) => [p.id, p]));
  const marginLeft = 14;
  const marginRight = 14;
  const marginBottom = 20;
  const compactTopY = 21;
  const tableMargin = {
    top: compactTopY,
    bottom: marginBottom,
    left: marginLeft,
    right: marginRight,
  };

  const initialY = drawPdfMainHeader(doc, bundle);
  const flow = createPdfFlow(
    doc,
    { top: compactTopY, bottom: marginBottom, left: marginLeft, right: marginRight },
    () => drawPdfCompactHeader(doc, bundle),
  );
  flow.setY(initialY);

  let lastHeaderPage = 1;
  const syncHeaderOnAutoTablePage = (pageNum: number) => {
    if (pageNum > lastHeaderPage) {
      lastHeaderPage = pageNum;
      flow.setPageNumber(pageNum);
      drawPdfCompactHeader(doc, bundle);
    }
  };
  const ensureSpace = (neededMm: number) => {
    if (flow.ensureSpace(neededMm)) {
      lastHeaderPage = doc.getNumberOfPages();
    }
  };

  // Responsible Surveyor Header Block (Topógrafo Responsável)
  const surv = bundle.project.surveyor;
  const respName = surv?.fullName || bundle.project.responsibleEngineer || '';
  const respCre = surv?.registryNumber || bundle.project.crea || '';
  if (respName || respCre || surv?.equipment || surv?.signatureDataUrl) {
    const hasSig = Boolean(
      surv?.signatureDataUrl && surv.signatureDataUrl.startsWith('data:image/'),
    );
    const textW = hasSig ? 138 : 176;
    doc.setFontSize(8.2);
    doc.setFont('helvetica', 'bold');
    const l1 = doc.splitTextToSize(
      `Responsável Técnico: ${respName || '-'} (${surv?.title || 'Topógrafo'})`,
      textW,
    ) as string[];
    doc.setFont('helvetica', 'normal');
    const l2 = doc.splitTextToSize(
      `CREA/CFT: ${respCre || '-'}  |  ART/TRT: ${surv?.artTrtNumber || '-'}  |  OS: ${bundle.project.serviceOrder || '-'}`,
      textW,
    ) as string[];
    const l3 = doc.splitTextToSize(
      `Empresa: ${surv?.company || '-'}  |  Equipe: ${surv?.fieldTeam || '-'}  |  Equip.: ${surv?.equipment || '-'}`,
      textW,
    ) as string[];

    const totalLines = l1.length + l2.length + l3.length;
    const boxH = Math.max(20, 4 + totalLines * 4.2 + 2.5);
    ensureSpace(boxH + 4);
    const y = flow.getY();

    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(marginLeft, y - 2, 182, boxH, 2, 2, 'FD');
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.2);
    let ty = y + 2.8;
    doc.setFont('helvetica', 'bold');
    l1.forEach((ln) => {
      doc.text(ln, 17, ty);
      ty += 4.2;
    });
    doc.setFont('helvetica', 'normal');
    l2.forEach((ln) => {
      doc.text(ln, 17, ty);
      ty += 4.2;
    });
    l3.forEach((ln) => {
      doc.text(ln, 17, ty);
      ty += 4.2;
    });

    if (hasSig && surv?.signatureDataUrl) {
      try {
        doc.addImage(surv.signatureDataUrl, 'PNG', 158, y + 0.5, 34, 15);
      } catch {
        // ignore invalid signature
      }
    }
    flow.setY(y + boxH + 3);
  }

  // Executive KPIs
  ensureSpace(38);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Resumo Executivo do Levantamento', marginLeft, flow.getY());
  flow.advance(3);

  const impCount = bundle.points.filter((p) => p.status === 'IMPLANTAR').length;
  const exCount = bundle.points.filter((p) => p.status === 'EXISTENTE').length;
  const retCount = bundle.points.filter((p) => p.status === 'RETIRAR').length;

  autoTable(doc, {
    startY: flow.getY(),
    margin: tableMargin,
    rowPageBreak: 'avoid',
    tableWidth: 182,
    head: [['Indicador', 'Quantidade', 'Detalhe Normativo CEMIG']],
    body: [
      ['Pontos / Postes Levantados', String(bundle.points.length), `Vermelho (Implantar): ${impCount} | Azul (Existente): ${exCount} | Verde (Retirar): ${retCount}`],
      ['Vãos de Rede Projetados/Cadastrados', String(bundle.spans.length), `Extensão total: ${bundle.spans.reduce((acc, s) => acc + s.lengthM, 0).toFixed(1)} m`],
      ['Interferências Arbóreas (Podas)', String(bundle.prunings.length), `Leve/Pesada/Supressão geolocalizadas`],
      ['Ramais de Clientes (ND 5.1/5.2)', String(bundle.serviceDrops.length), `Total de ligações levantadas: ${bundle.serviceDrops.reduce((a, r) => a + r.quantity, 0)}`],
      ['Registros Fotográficos Carimbados', String(bundle.photos.length), 'Padrão técnico Conota (UTM + Z + Azimute)'],
    ],
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], fontSize: 8.5, overflow: 'linebreak' },
    styles: { fontSize: 8, overflow: 'linebreak', valign: 'middle' },
    columnStyles: {
      0: { cellWidth: 62 },
      1: { cellWidth: 26, halign: 'center' },
      2: { cellWidth: 'auto' },
    },
    didDrawPage: (data) => syncHeaderOnAutoTablePage(data.pageNumber),
  });

  flow.setY(getLastAutoTableY(doc, flow.getY() + 35) + 8);

  // Croqui geral da rede (auto-fit + escala proporcional contain + página paisagem quando largo)
  const hasSnapshot = Boolean(croquiDataUrl && croquiDataUrl.startsWith('data:image/'));
  const imgDims = hasSnapshot && croquiDataUrl ? readImageDataUrlDimensions(croquiDataUrl) : null;
  const worldBox = computeWorldCroquiBoundingBox(bundle, {
    paddingRatio: 0.10,
    minSpanM: 20,
  });
  const cropW = imgDims?.width ?? worldBox?.widthM ?? 0;
  const cropH = imgDims?.height ?? worldBox?.heightM ?? 0;
  const useDedicatedLandscape =
    cropW > 0 && cropH > 0 && shouldUseLandscapeForCroqui(cropW, cropH);

  const hasAnyPhotoCardSeed =
    bundle.photos.some((ph) => {
      const s = ph.dataUrl || ph.thumbnailDataUrl;
      return Boolean(s && s.startsWith('data:image/'));
    }) ||
    bundle.prunings.some((pd) =>
      getPruningPhotos(pd).some((ph) =>
        Boolean((ph.dataUrl || ph.thumbnailDataUrl || '').startsWith('data:image/')),
      ),
    ) ||
    (bundle.fences ?? []).some((fn) =>
      getFencePhotos(fn).some((ph) =>
        Boolean((ph.dataUrl || ph.thumbnailDataUrl || '').startsWith('data:image/')),
      ),
    ) ||
    (bundle.manualSketches ?? []).some((sk) =>
      Boolean((sk.dataUrl || sk.thumbnailDataUrl || '').startsWith('data:image/')),
    );

  const hasPostCroquiContent =
    bundle.points.length > 0 ||
    bundle.spans.length > 0 ||
    bundle.prunings.length > 0 ||
    bundle.serviceDrops.length > 0 ||
    hasAnyPhotoCardSeed;

  if (useDedicatedLandscape) {
    doc.addPage('a4', 'landscape');
    const landTopY = drawPdfCompactHeader(doc, bundle);
    lastHeaderPage = doc.getNumberOfPages();
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(
      '2. Croqui Esquemático da Rede (Cores CEMIG — Enquadramento Automático)',
      marginLeft,
      landTopY + 1,
    );
    const availX = marginLeft;
    const availY = landTopY + 5;
    const availW = 297 - marginLeft - marginRight;
    const availH = 210 - availY - marginBottom;

    if (hasSnapshot && croquiDataUrl && imgDims) {
      const fit = computeContainRect(
        imgDims.width,
        imgDims.height,
        availX,
        availY,
        availW,
        availH,
      );
      try {
        const fmt = croquiDataUrl.includes('image/jpeg') ? 'JPEG' : 'PNG';
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.35);
        doc.rect(fit.x, fit.y, fit.w, fit.h, 'S');
        doc.addImage(croquiDataUrl, fmt, fit.x, fit.y, fit.w, fit.h);
      } catch {
        drawFullExtentOverviewPdf(doc, bundle, availX, availY, availW, availH);
      }
    } else {
      drawFullExtentOverviewPdf(doc, bundle, availX, availY, availW, availH);
    }

    if (hasPostCroquiContent) {
      doc.addPage('a4', 'portrait');
      const portTopY = drawPdfCompactHeader(doc, bundle);
      lastHeaderPage = doc.getNumberOfPages();
      flow.setY(portTopY);
    }
  } else {
    ensureSpace(118);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(
      '2. Croqui Esquemático da Rede (Cores CEMIG — Enquadramento Automático)',
      marginLeft,
      flow.getY(),
    );
    flow.advance(4);
    const boxTopY = flow.getY();
    const availW = 182;
    const availH = 104;

    if (hasSnapshot && croquiDataUrl) {
      const refW = imgDims?.width ?? availW;
      const refH = imgDims?.height ?? availH;
      const fit = computeContainRect(refW, refH, marginLeft, boxTopY, availW, availH);
      try {
        const fmt = croquiDataUrl.includes('image/jpeg') ? 'JPEG' : 'PNG';
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.35);
        doc.rect(fit.x, fit.y, fit.w, fit.h, 'S');
        doc.addImage(croquiDataUrl, fmt, fit.x, fit.y, fit.w, fit.h);
        flow.setY(boxTopY + Math.max(40, fit.h) + 8);
      } catch {
        drawFullExtentOverviewPdf(doc, bundle, marginLeft, boxTopY, availW, availH);
        flow.setY(boxTopY + availH + 6);
      }
    } else {
      drawFullExtentOverviewPdf(doc, bundle, marginLeft, boxTopY, availW, availH);
      flow.setY(boxTopY + availH + 6);
    }
  }

  // Coordinates Table
  if (bundle.points.length > 0) {
    ensureSpace(38);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('3. Tabela de Coordenadas (SIRGAS 2000) e Estruturas', marginLeft, flow.getY());

    autoTable(doc, {
      startY: flow.getY() + 3,
      margin: tableMargin,
      rowPageBreak: 'avoid',
      tableWidth: 182,
      head: [
        [
          'ID',
          'Situação',
          'Poste',
          'MT / BT',
          'IP / Trafo',
          'Este (E)',
          'Norte (N)',
          'Cota Z',
          'Observações / Deslocamento',
        ],
      ],
      body: bundle.points.map((pt) => {
        const obsParts: string[] = [];
        if (pt.status === 'DESLOCAR') {
          obsParts.push(
            `DESLOCAR${pt.displacementTargetCode ? ` -> ${pt.displacementTargetCode}` : ''}${pt.displacementDistanceM ? ` (${pt.displacementDistanceM.toFixed(1)}m)` : ''}${pt.displacementReason ? ` — ${pt.displacementReason}` : ''}`,
          );
        }
        if (pt.serviceDrop) {
          const ladoLbl =
            pt.serviceDrop.ladoRamal === 'LADO_OPOSTO_TRAVESSIA'
              ? 'Travessia'
              : 'Mesmo lado';
          const condLbl =
            pt.serviceDrop.condicaoDeslocamento === 'REQUER_SUBSTITUICAO'
              ? 'Substituir ramal'
              : 'Alcançável';
          obsParts.push(
            `Ramal: ${ladoLbl}${pt.serviceDrop.distanciaMeters ? ` ${pt.serviceDrop.distanciaMeters}m` : ''} (${condLbl})`,
          );
        }
        if (pt.plannedCable) {
          obsParts.push(`Cabo: ${formatCableForReport(pt.plannedCable)}`);
        }
        if (pt.notes?.trim()) {
          obsParts.push(pt.notes.trim());
        }
        return [
          pt.code,
          pt.status,
          `${pt.poleType === 'DUPLO_T' ? 'DT' : 'CIRC'} ${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'}`,
          [formatPointMtStructureLabel(pt), formatPointBtStructureLabel(pt)]
            .filter(Boolean)
            .join(' / ') || '-',
          `${pt.luminaireType ?? '-'}${pt.transformerKva ? ` | ${pt.transformerKva}kVA` : ''}`,
          pt.easting.toFixed(2),
          pt.northing.toFixed(2),
          `${pt.elevation.toFixed(2)}m`,
          obsParts.join(' | ') || '-',
        ];
      }),
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], fontSize: 6.8, overflow: 'linebreak' },
      styles: { fontSize: 6.6, cellPadding: 1.3, overflow: 'linebreak', valign: 'middle' },
      columnStyles: {
        0: { cellWidth: 14 },
        1: { cellWidth: 18 },
        2: { cellWidth: 18 },
        3: { cellWidth: 20 },
        4: { cellWidth: 22 },
        5: { cellWidth: 20, halign: 'right' },
        6: { cellWidth: 22, halign: 'right' },
        7: { cellWidth: 15, halign: 'right' },
        8: { cellWidth: 'auto' },
      },
      didDrawPage: (data) => syncHeaderOnAutoTablePage(data.pageNumber),
    });

    flow.setY(getLastAutoTableY(doc, flow.getY() + 30) + 8);
  }

  // 3.0.1 Structural Integrity, Pathologies & Curb Alignment Memorial
  const inspectedPoints = bundle.points.filter(
    (pt) =>
      (pt.physicalCondition && pt.physicalCondition !== 'BOM_ESTADO') ||
      pt.crossarmCondition === 'DETERIORADA' ||
      pt.curbAlignment === 'FORA_ALINHAMENTO' ||
      (pt.pathologies && pt.pathologies.length > 0) ||
      (pt.specialEquipment && pt.specialEquipment.length > 0) ||
      pt.hasBtSectioning ||
      pt.heightLoadLegible === false,
  );
  if (inspectedPoints.length > 0) {
    ensureSpace(38);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(
      '3.0. Memorial de Integridade Estrutural, Patologias e Alinhamento Viário',
      marginLeft,
      flow.getY(),
    );
    autoTable(doc, {
      startY: flow.getY() + 3,
      margin: tableMargin,
      rowPageBreak: 'avoid',
      tableWidth: 182,
      head: [
        [
          'Poste',
          'Porte / Config',
          'Condição Física',
          'Cruzeta',
          'Alinhamento Meio-Fio',
          'Equip. Especiais / Secc. BT',
        ],
      ],
      body: inspectedPoints.map((pt) => [
        pt.code,
        `${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'} (${pt.heightLoadLegible === false ? 'Ilegível' : 'Legível'})${pt.structureConfig ? ` • ${pt.structureConfig}` : ''}`,
        `${pt.physicalCondition ?? 'BOM_ESTADO'}${pt.pathologies?.length ? ` [${pt.pathologies.join(', ')}]` : ''}`,
        pt.crossarmCondition ?? 'BOA',
        pt.curbAlignment === 'FORA_ALINHAMENTO'
          ? `FORA (${pt.curbOffsetM ? `${pt.curbOffsetM}m` : 'corrigir'}${pt.curbCorrectionDirection ? ` — ${pt.curbCorrectionDirection}` : ''})`
          : 'Alinhado',
        [
          pt.transformerKva
            ? `Trafo ${pt.transformerKva}kVA (${pt.transformerCategory ?? 'NORMAL'})`
            : '',
          ...(pt.specialEquipment ?? []),
          pt.hasSurgeArresterBt ? 'PR-BT' : '',
          pt.hasBtSectioning ? 'Secc. BT' : '',
        ]
          .filter(Boolean)
          .join(', ') || '-',
      ]),
      theme: 'grid',
      headStyles: { fillColor: [185, 28, 28], fontSize: 7.4, overflow: 'linebreak' },
      styles: { fontSize: 7.0, cellPadding: 1.5, overflow: 'linebreak', valign: 'middle' },
      didDrawPage: (data) => syncHeaderOnAutoTablePage(data.pageNumber),
    });
    flow.setY(getLastAutoTableY(doc, flow.getY() + 25) + 8);
  }

  // Spans & MT/BT Cables Table
  if (bundle.spans.length > 0) {
    ensureSpace(36);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('3.1. Vãos de Rede e Condutores BT / MT', marginLeft, flow.getY());
    autoTable(doc, {
      startY: flow.getY() + 3,
      margin: tableMargin,
      rowPageBreak: 'avoid',
      tableWidth: 182,
      head: [['Trecho', 'Situação', 'Cat.', 'Ext. (m)', 'Cabo MT', 'Cabo BT']],
      body: bundle.spans.map((sp) => {
        const { mt, bt } = resolveSpanCables(sp);
        return [
          `${pointMap.get(sp.fromPointId)?.code ?? sp.fromPointId} -> ${pointMap.get(sp.toPointId)?.code ?? sp.toPointId}`,
          sp.status,
          sp.networkType,
          sp.lengthM.toFixed(2),
          mt || 'Sem MT',
          bt || 'Sem BT',
        ];
      }),
      theme: 'grid',
      headStyles: { fillColor: [30, 41, 59], fontSize: 7.8, overflow: 'linebreak' },
      styles: { fontSize: 7.4, overflow: 'linebreak', valign: 'middle' },
      didDrawPage: (data) => syncHeaderOnAutoTablePage(data.pageNumber),
    });
    flow.setY(getLastAutoTableY(doc, flow.getY() + 25) + 8);
  }

  // 3.2 Dedicated Road Clearance & Curb Characterization Section (Replicating every collected pole)
  if (bundle.points.length > 0) {
    const rp = bundle.project.roadProfile;
    const curbLabel =
      rp?.curbCondition === 'SEM_MEIO_FIO'
        ? 'Local SEM meio-fio definido'
        : rp?.curbCondition === 'MISTO'
          ? 'Trecho misto (com/sem meio-fio)'
          : 'Local COM meio-fio definido';
    const telecomLabel = rp?.telecomImplication
      ? `Sim${rp.telecomNotes ? ` (${rp.telecomNotes})` : ' — Uso mútuo / Remanejamento'}`
      : 'Não / Sem compartilhamento crítico';

    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    const curbLines = doc.splitTextToSize(`Enquadramento Viário: ${curbLabel}`, 176) as string[];
    doc.setFont('helvetica', 'normal');
    const telecomLines = doc.splitTextToSize(
      `Implicação Telecomunicações: ${telecomLabel}   |   Datum: ${bundle.project.datum} • Fuso UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`,
      176,
    ) as string[];
    const roadBoxH = Math.max(13, 3.5 + (curbLines.length + telecomLines.length) * 4.2 + 2.5);

    ensureSpace(roadBoxH + 34);

    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(
      '3.2. Afastamento e Caracterização Viária (Padrão Técnico CEMIG ND-3.1 / ND-3.2)',
      marginLeft,
      flow.getY(),
    );
    flow.advance(3);

    const rbY = flow.getY();
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(marginLeft, rbY, 182, roadBoxH, 2, 2, 'FD');
    doc.setFontSize(8);
    let rty = rbY + 4.8;
    doc.setFont('helvetica', 'bold');
    curbLines.forEach((ln) => {
      doc.text(ln, 17, rty);
      rty += 4.2;
    });
    doc.setFont('helvetica', 'normal');
    telecomLines.forEach((ln) => {
      doc.text(ln, 17, rty);
      rty += 4.2;
    });
    flow.setY(rbY + roadBoxH + 3);

    const roadRows = buildRoadClearanceRows(
      bundle.project,
      bundle.points,
      bundle.spans,
    );
    autoTable(doc, {
      startY: flow.getY(),
      margin: tableMargin,
      rowPageBreak: 'avoid',
      tableWidth: 182,
      head: [
        [
          'ID / Status',
          'UTM (X / Y)',
          'Porte / Estrut.',
          'Afast. / Alinhamento',
          'Rede e Vão (m)',
          'Equip., IP e Obs.',
        ],
      ],
      body: roadRows.map((r) => [
        r.idAndStatus,
        r.utmCoords,
        r.poleAndStructure,
        r.curbOffsetAndAlignment,
        r.networkAndSpans,
        r.equipmentIpAndNotes,
      ]),
      theme: 'grid',
      headStyles: { fillColor: [180, 83, 9], fontSize: 7.2, overflow: 'linebreak' },
      styles: { fontSize: 6.7, cellPadding: 1.4, overflow: 'linebreak', valign: 'middle' },
      didDrawPage: (data) => syncHeaderOnAutoTablePage(data.pageNumber),
    });
    flow.setY(getLastAutoTableY(doc, flow.getY() + 28) + 6);

    // Schematic vector cross-section clearance profile diagram
    ensureSpace(46);
    const diagY = flow.getY();
    const refPt = bundle.points[0];
    const refOffset = refPt.roadAxisOffsetM ?? refPt.curbOffsetM ?? 0.45;
    doc.setDrawColor(100, 116, 139);
    doc.setFillColor(248, 250, 252);
    doc.rect(marginLeft, diagY, 182, 38, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    drawFittedSingleLineText(
      doc,
      `Diagrama Esquemático de Perfil / Seção Viária — Ref.: ${refPt.code} (${formatRemoPoleSpec(refPt)})`,
      marginLeft + 4,
      diagY + 5.2,
      174,
      7.8,
      5.8,
    );
    // Roadway, Curb, Sidewalk, Pole (alinhados simetricamente dentro da moldura [18, 192])
    const roadLeft = marginLeft + 4; // 18
    const curbX = marginLeft + 81; // 95
    const sidewalkRight = marginLeft + 178; // 192
    const poleX = marginLeft + 100; // 114
    doc.setFillColor(203, 213, 225);
    doc.rect(roadLeft, diagY + 28, curbX - roadLeft, 4, 'F'); // Pista
    doc.setFillColor(226, 232, 240);
    doc.rect(curbX, diagY + 26, sidewalkRight - curbX, 6, 'F'); // Passeio
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.3);
    doc.line(curbX, diagY + 26, curbX, diagY + 32); // Borda do meio-fio
    doc.setDrawColor(37, 99, 235);
    doc.setLineWidth(1.2);
    doc.line(poleX, diagY + 9, poleX, diagY + 26); // Poste
    doc.line(poleX - 6, diagY + 11, poleX + 6, diagY + 11); // Cruzeta
    // Cota de afastamento meio-fio com setas vetoriais simétricas
    const dimY = diagY + 22.2;
    doc.setLineWidth(0.32);
    doc.setDrawColor(239, 68, 68);
    doc.line(curbX, dimY, poleX, dimY);
    doc.line(curbX, dimY, curbX + 1.5, dimY - 0.9);
    doc.line(curbX, dimY, curbX + 1.5, dimY + 0.9);
    doc.line(poleX, dimY, poleX - 1.5, dimY - 0.9);
    doc.line(poleX, dimY, poleX - 1.5, dimY + 0.9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(15, 23, 42);
    doc.text('LEITO CARROÇÁVEL', (roadLeft + curbX) / 2, diagY + 31, { align: 'center' });
    doc.text('MEIO-FIO', curbX - 2, diagY + 25.0, { align: 'right' });
    doc.text('PASSEIO', (poleX + sidewalkRight) / 2, diagY + 31, { align: 'center' });
    doc.setTextColor(185, 28, 28);
    doc.setFont('helvetica', 'bold');
    doc.text(`Afast.: ${refOffset.toFixed(2)}m`, (curbX + poleX) / 2, dimY - 2.0, { align: 'center' });
    flow.setY(diagY + 44);
  }

  // Prunings & Service Drops
  if (bundle.prunings.length > 0) {
    ensureSpace(36);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('4. Cadastro de Podas e Interferência Arbórea', marginLeft, flow.getY());
    autoTable(doc, {
      startY: flow.getY() + 3,
      margin: tableMargin,
      rowPageBreak: 'avoid',
      tableWidth: 182,
      head: [['Cód', 'Espécie', 'Porte / H', 'Poda', 'Dist. MT/BT', 'Observações']],
      body: bundle.prunings.map((pd) => [
        pd.code,
        pd.species,
        `${pd.treeSize}${pd.estimatedHeightM ? ` (${pd.estimatedHeightM}m)` : ''}`,
        pd.pruningType,
        `${pd.distanceMtM}m / ${pd.distanceBtM}m`,
        pd.notes,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [22, 163, 74], fontSize: 8, overflow: 'linebreak' },
      styles: { fontSize: 7.4, overflow: 'linebreak', valign: 'middle' },
      didDrawPage: (data) => syncHeaderOnAutoTablePage(data.pageNumber),
    });
    flow.setY(getLastAutoTableY(doc, flow.getY() + 25) + 8);
  }

  if (bundle.serviceDrops.length > 0) {
    ensureSpace(36);
    const y = flow.getY();
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('5. Levantamento de Ramais de Clientes (ND 5.1 / 5.2)', 14, y);
    autoTable(doc, {
      startY: y + 3,
      margin: tableMargin,
      rowPageBreak: 'avoid',
      tableWidth: 182,
      head: [['Poste', 'Qtd', 'Ligação', 'Bitola', 'Medidor / Inst.', 'Conforme?']],
      body: bundle.serviceDrops.map((sd) => [
        pointMap.get(sd.pointId)?.code ?? sd.pointId,
        String(sd.quantity),
        `${sd.phase} (${sd.patternType})`,
        sd.cableGauge,
        `${sd.meterNumber} / ${sd.installationNumber}`,
        sd.compliant ? 'SIM' : `NÃO: ${sd.nonConformityReason ?? ''}`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [37, 99, 235], fontSize: 8, overflow: 'linebreak' },
      styles: { fontSize: 7.4, overflow: 'linebreak', valign: 'middle' },
      didDrawPage: (data) => syncHeaderOnAutoTablePage(data.pageNumber),
    });
    flow.setY(getLastAutoTableY(doc, flow.getY() + 25) + 8);
  }

  // Photographic Sheets — 2 photos per row grid with captions & georeferenced stamps
  interface PdfPhotoCard {
    src: string;
    title: string;
    caption: string;
    metaLine: string;
  }

  const photoCards: PdfPhotoCard[] = [];

  // Group point photos by pointId to show "PT-001 - Foto 1/3"
  const photosByPoint = new Map<string, typeof bundle.photos>();
  for (const ph of bundle.photos) {
    const arr = photosByPoint.get(ph.pointId) ?? [];
    arr.push(ph);
    photosByPoint.set(ph.pointId, arr);
  }
  for (const [pointId, ptPhotos] of photosByPoint.entries()) {
    const pt = pointMap.get(pointId);
    ptPhotos.forEach((ph, idx) => {
      const src = ph.dataUrl || ph.thumbnailDataUrl;
      if (!src || !src.startsWith('data:image/')) return;
      const code = ph.watermark.pointCode || pt?.code || pointId;
      photoCards.push({
        src,
        title: `${code} - Foto ${idx + 1}/${ptPhotos.length} (${ph.watermark.status})`,
        caption: ph.caption || ph.watermark.caption || ph.watermark.notes || pt?.notes || 'Registro fotográfico de campo',
        metaLine: `UTM E:${ph.watermark.easting.toFixed(1)} N:${ph.watermark.northing.toFixed(1)} Z:${ph.watermark.elevation.toFixed(1)}m | ${new Date(ph.watermark.capturedAt).toLocaleString('pt-BR')}`,
      });
    });
  }

  for (const pd of bundle.prunings) {
    const pdPhotos = getPruningPhotos(pd);
    pdPhotos.forEach((ph, idx) => {
      const src = ph.dataUrl || ph.thumbnailDataUrl || '';
      if (!src.startsWith('data:image/')) return;
      photoCards.push({
        src,
        title: `${pd.code} - Foto ${idx + 1}/${pdPhotos.length} (Poda ${pd.pruningType})`,
        caption: ph.caption || `${pd.species} (${pd.treeSize}) — ${pd.notes || 'Interferência arbórea'}`,
        metaLine: `UTM E:${pd.easting.toFixed(1)} N:${pd.northing.toFixed(1)} Z:${pd.elevation.toFixed(1)}m | MT:${pd.distanceMtM}m BT:${pd.distanceBtM}m`,
      });
    });
  }

  for (const fn of bundle.fences ?? []) {
    const fnPhotos = getFencePhotos(fn);
    const a = pointMap.get(fn.fromPointId);
    const b = pointMap.get(fn.toPointId);
    const label = `${fn.wireCount}${fn.fenceType} (${a?.code ?? ''} <-> ${b?.code ?? ''})`;
    fnPhotos.forEach((ph, idx) => {
      const src = ph.dataUrl || ph.thumbnailDataUrl || '';
      if (!src.startsWith('data:image/')) return;
      photoCards.push({
        src,
        title: `Cerca ${label} - Foto ${idx + 1}/${fnPhotos.length}`,
        caption: ph.caption || fn.notes || 'Registro de cerca em campo',
        metaLine: `${fn.lengthM.toFixed(1)}m | ${new Date(ph.timestamp).toLocaleString('pt-BR')}`,
      });
    });
  }

  for (const sk of bundle.manualSketches ?? []) {
    const src = sk.dataUrl || sk.thumbnailDataUrl || '';
    if (!src.startsWith('data:image/')) continue;
    const ptCode = sk.linkedPointId ? pointMap.get(sk.linkedPointId)?.code : '';
    photoCards.push({
      src,
      title: `Croqui Manual — ${sk.title}${ptCode ? ` (${ptCode})` : ''}`,
      caption: sk.notes || 'Esboço manual de campo vinculado ao croqui digital',
      metaLine: `UTM E:${sk.anchorEasting.toFixed(1)} N:${sk.anchorNorthing.toFixed(1)} | ${new Date(sk.createdAt).toLocaleString('pt-BR')}`,
    });
  }

  if (photoCards.length > 0) {
    if (flow.getY() > compactTopY + 4) {
      doc.addPage();
      drawPdfCompactHeader(doc, bundle);
      lastHeaderPage = doc.getNumberOfPages();
    }
    doc.setFontSize(11.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(
      `6. Relatório Fotográfico Georreferenciado (${photoCards.length} fotos)`,
      marginLeft,
      compactTopY + 2,
    );

    const colW = 88;
    const imgH = 54;
    const gapX = 6;
    const textMaxW = colW - 5;
    flow.setY(compactTopY + 7);

    const measureCard = (card: PdfPhotoCard) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      const titleLines = (doc.splitTextToSize(card.title, textMaxW) as string[]).slice(0, 2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      const capLines = (doc.splitTextToSize(card.caption, textMaxW) as string[]).slice(0, 3);
      doc.setFontSize(6.1);
      const metaLines = (doc.splitTextToSize(card.metaLine, textMaxW) as string[]).slice(0, 2);
      const cardH =
        2 +
        imgH +
        3.5 +
        titleLines.length * 3.4 +
        1.0 +
        capLines.length * 3.1 +
        1.0 +
        metaLines.length * 2.8 +
        2.5;
      return { card, titleLines, capLines, metaLines, cardH };
    };

    for (let i = 0; i < photoCards.length; i += 2) {
      const leftMeasured = measureCard(photoCards[i]);
      const rightMeasured =
        i + 1 < photoCards.length ? measureCard(photoCards[i + 1]) : null;
      const rowH = Math.max(
        leftMeasured.cardH,
        rightMeasured ? rightMeasured.cardH : 0,
      );

      ensureSpace(rowH + 5);
      const rowY = flow.getY();

      [leftMeasured, rightMeasured].forEach((m, colIdx) => {
        if (!m) return;
        const x = marginLeft + colIdx * (colW + gapX);
        doc.setDrawColor(203, 213, 225);
        doc.setFillColor(248, 250, 252);
        doc.roundedRect(x, rowY, colW, rowH, 2, 2, 'FD');

        try {
          doc.addImage(m.card.src, 'JPEG', x + 2, rowY + 2, colW - 4, imgH);
        } catch {
          // ignore invalid image
        }

        let ty = rowY + 2 + imgH + 3.5;
        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.6);
        const titleOut = drawWrappedTextBlock(doc, m.card.title, x + 2.5, ty, textMaxW, 3.4, {
          maxLines: 2,
        });
        ty = titleOut.nextY + 1.0;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        const capOut = drawWrappedTextBlock(doc, m.card.caption, x + 2.5, ty, textMaxW, 3.1, {
          maxLines: 3,
        });
        ty = capOut.nextY + 1.0;

        doc.setTextColor(100, 116, 139);
        doc.setFontSize(6.1);
        drawWrappedTextBlock(doc, m.card.metaLine, x + 2.5, ty, textMaxW, 2.8, {
          maxLines: 2,
        });
      });

      flow.setY(rowY + rowH + 5);
    }
  }

  // Subtle Institutional Credit Footer on Every Page (reserved below marginBottom = 18 -> maxY = 279mm)
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawPageFooterLine(
      doc,
      'Havoc — Engenharia & Topografia de Redes | Desenvolvido por Brayan Silva e Neudson Miranda',
      `Página ${p}/${totalPages}`,
      { left: marginLeft, right: marginRight },
      13,
      7.2,
    );
  }

  return doc.output('blob');
}
