import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  HighwayOccupationRecord,
  HighwayTransversalProfile,
  TransmissionCrossingRecord,
} from '../../types/models';
import {
  computeHighwayCrossingMetrics,
  computeLtThreeTrackMetrics,
  createDefaultLtTrackPoints,
  resolveRecordTransversalProfiles,
} from '../engineeringProfiles';
import {
  HAVOC_AUTHORSHIP_FOOTER,
  formatCombinedPoleStructures,
} from '../remoCemigFormatting';
import { formatWeatherReportSummary } from '../weather';
import {
  drawFittedSingleLineText,
  drawPageFooterLine,
  drawWrappedTextBlock,
  getLastAutoTableY,
} from './pdfLayoutHelper';
import type { ExportBundle } from './types';

export function hasAnyCrossingDossierData(bundle: ExportBundle): boolean {
  return (
    (bundle.highwayOccupations?.length ?? 0) > 0 ||
    (bundle.transmissionCrossings?.length ?? 0) > 0
  );
}

function addDossierHeaderFooter(
  doc: jsPDF,
  bundle: ExportBundle,
  subtitle: string,
  pageNumber: number,
): number {
  const w = doc.internal.pageSize.getWidth(); // 297mm A4 landscape
  const surv = bundle.project.surveyor;
  const respName =
    surv?.fullName || bundle.project.responsibleEngineer || 'Topógrafo';
  const weatherLine = formatWeatherReportSummary(bundle.project, bundle.weather);
  const maxTextW = w - 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.0);
  const titleLines = (
    doc.splitTextToSize(`${bundle.project.name}  |  ${subtitle}`, maxTextW) as string[]
  ).slice(0, 2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  const metaTxt = `${weatherLine}  |  OS: ${bundle.project.serviceOrder || '-'}  |  Resp.: ${respName}  |  SIRGAS 2000 UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`;
  const metaLines = (doc.splitTextToSize(metaTxt, maxTextW) as string[]).slice(0, 2);

  const headerH = Math.max(
    22,
    10 + titleLines.length * 4.2 + metaLines.length * 3.4,
  );

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, headerH, 'F');
  doc.setTextColor(250, 204, 21);
  doc.setFont('helvetica', 'bold');
  drawFittedSingleLineText(
    doc,
    'DOSSIÊ TÉCNICO DE TRAVESSIAS E OCUPAÇÃO DE FAIXA — RODOVIA & LINHA DE TRANSMISSÃO (LT)',
    10,
    6.8,
    maxTextW,
    8.6,
    6.0,
  );
  doc.setTextColor(248, 250, 252);
  doc.setFontSize(10.0);
  titleLines.forEach((ln, idx) => {
    doc.text(ln, 10, 12.2 + idx * 4.2);
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(148, 163, 184);
  const metaY = 12.2 + titleLines.length * 4.2 + 0.3;
  metaLines.forEach((ln, idx) => {
    doc.text(ln, 10, metaY + idx * 3.4);
  });

  drawPageFooterLine(
    doc,
    HAVOC_AUTHORSHIP_FOOTER,
    `11_Relatorio_Travessia_Ocupacao_Faixa • Página ${pageNumber} • ${new Date().toLocaleDateString('pt-BR')}`,
    { left: 10, right: 10 },
    10,
    7.0,
  );

  return headerH + 5;
}

function drawHighwayPlanAndProfile(
  doc: jsPDF,
  rec: HighwayOccupationRecord,
  bundle: ExportBundle,
  y: number,
  profileOverride?: HighwayTransversalProfile,
): number {
  const activeProfile =
    profileOverride ??
    resolveRecordTransversalProfiles(rec, {
      centerLat: bundle.project.centerLat,
      centerLng: bundle.project.centerLng,
      utmZone: bundle.project.utmZone,
      utmHemisphere: bundle.project.utmHemisphere,
      baseElevM: bundle.points[0]?.elevation ?? 850,
    })[0];

  const metrics = computeHighwayCrossingMetrics(
    activeProfile.points,
    activeProfile.cableSagM ?? rec.cableSagM ?? 0.85,
    activeProfile.minRequiredRoadClearanceM ?? rec.minRequiredRoadClearanceM ?? 7.0,
  );
  const ptCount = metrics.orderedPoints.length;

  // Esquerda: Planta Baixa do Cruzamento Rodoviário (125mm x 58mm)
  const planX = 10;
  const planW = 125;
  const boxH = 58;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.rect(planX, y, planW, boxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLineText(
    doc,
    `PLANTA BAIXA — ${rec.highwayName} (${rec.authority}${rec.concessionaire ? ` / ${rec.concessionaire}` : ''})`,
    planX + 3,
    y + 5,
    planW - 6,
    7.2,
    5.0,
  );

  const cx = planX + planW / 2;
  const cy = y + 31;
  const roadStripW = Math.max(14, Math.min(34, (rec.roadWidthM / Math.max(20, rec.domainStripWidthM)) * (planW - 24)));
  const domStripW = Math.min(planW - 18, Math.max(roadStripW + 16, 76));

  // Faixa de domínio
  doc.setFillColor(254, 249, 195);
  doc.rect(cx - domStripW / 2, y + 8, domStripW, boxH - 14, 'F');
  doc.setDrawColor(239, 68, 68);
  doc.setLineWidth(0.35);
  if (typeof doc.setLineDashPattern === 'function') doc.setLineDashPattern([2, 1.5], 0);
  doc.line(cx - domStripW / 2, y + 8, cx - domStripW / 2, y + boxH - 6);
  doc.line(cx + domStripW / 2, y + 8, cx + domStripW / 2, y + boxH - 6);
  if (typeof doc.setLineDashPattern === 'function') doc.setLineDashPattern([], 0);

  // Pista
  doc.setFillColor(203, 213, 225);
  doc.rect(cx - roadStripW / 2, y + 8, roadStripW, boxH - 14, 'F');
  doc.setDrawColor(71, 85, 105);
  doc.line(cx - roadStripW / 2, y + 8, cx - roadStripW / 2, y + boxH - 6);
  doc.line(cx + roadStripW / 2, y + 8, cx + roadStripW / 2, y + boxH - 6);

  // Eixo da rodovia
  doc.setDrawColor(234, 179, 8);
  if (typeof doc.setLineDashPattern === 'function') doc.setLineDashPattern([2, 1.5], 0);
  doc.line(cx, y + 8, cx, y + boxH - 6);
  if (typeof doc.setLineDashPattern === 'function') doc.setLineDashPattern([], 0);

  // Rede cruzando e os 6 pontos numerados
  const minD = metrics.orderedPoints[0]?.distFromStartM ?? 0;
  const maxD = metrics.orderedPoints[metrics.orderedPoints.length - 1]?.distFromStartM ?? 40;
  const spanD = Math.max(1, maxD - minD);
  const toPlanX = (d: number) => planX + 8 + ((d - minD) / spanD) * (planW - 16);

  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.7);
  doc.line(planX + 6, cy, planX + planW - 6, cy);

  metrics.orderedPoints.forEach((p, idx) => {
    const px = toPlanX(p.distFromStartM);
    const isPole = p.role === 'POSTE_LADO_1' || p.role === 'CERCA_LADO_2';
    doc.setFillColor(isPole ? 239 : 14, isPole ? 68 : 165, isPole ? 68 : 233);
    doc.circle(px, cy, isPole ? 1.8 : 1.3, 'F');
    doc.setFontSize(5.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${idx + 1}`, px, cy - 2.6, { align: 'center' });
  });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  drawFittedSingleLineText(
    doc,
    `Faixa Domínio: ${rec.domainStripWidthM}m | Pista: ${rec.roadWidthM}m | km ${rec.kmStart}→${rec.kmEnd}`,
    planX + 3,
    y + boxH - 2,
    planW - 6,
    5.6,
    4.5,
  );

  // Direita: Perfil Transversal Cotado (6 Pontos Obrigatórios) (147mm x 58mm)
  const profX = 140;
  const profW = 147;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(148, 163, 184);
  doc.rect(profX, y, profW, boxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLineText(
    doc,
    `PERFIL TRANSVERSAL (${ptCount} PONTO${ptCount === 1 ? '' : 'S'})`,
    profX + 3,
    y + 5,
    68,
    7.0,
    5.0,
  );

  const badgeCol: [number, number, number] = metrics.isCompliant
    ? [22, 163, 74]
    : [220, 38, 38];
  doc.setTextColor(...badgeCol);
  drawFittedSingleLineText(
    doc,
    `Eixo ΔH = ${metrics.axisClearanceM.toFixed(2)}m (Mín ${metrics.minRequiredClearanceM.toFixed(2)}m) • ${metrics.isCompliant ? 'CONFORME' : 'CORRIGIR'}`,
    profX + profW - 3,
    y + 5,
    70,
    6.8,
    4.8,
    'right',
  );

  if (ptCount >= 2) {
    const zVals = metrics.orderedPoints.map((p) => p.elevationM);
    const cablePts = metrics.orderedPoints.filter(
      (p) => typeof p.lowestCableHeightM === 'number',
    );
    const pole1 =
      metrics.orderedPoints.find((p) => p.role === 'POSTE_LADO_1') ??
      cablePts[0] ??
      metrics.orderedPoints[0];
    const pole2 =
      [...metrics.orderedPoints].reverse().find((p) => p !== pole1 && p.role === 'CERCA_LADO_2') ??
      [...cablePts].reverse().find((p) => p !== pole1) ??
      metrics.orderedPoints[ptCount - 1];
    const axisPt =
      metrics.orderedPoints.find((p) => p.role === 'EIXO_RODOVIA') ??
      metrics.orderedPoints.find((p) => p.label.toLowerCase().includes('eixo')) ??
      metrics.orderedPoints[Math.floor(ptCount / 2)];

    const minZ = Math.min(...zVals) - 1;
    const maxZ = Math.max(
      ...zVals,
      pole1.elevationM + (pole1.lowestCableHeightM ?? 9.5),
      pole2.elevationM + (pole2.lowestCableHeightM ?? 9.5),
    ) + 1.5;
    const spanZ = Math.max(4, maxZ - minZ);
    const toProfX = (d: number) => profX + 10 + ((d - minD) / spanD) * (profW - 20);
    const toProfY = (z: number) => y + boxH - 10 - ((z - minZ) / spanZ) * (boxH - 22);

    // Linha do terreno entre os pontos mantidos
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.5);
    for (let i = 0; i < ptCount - 1; i++) {
      const a = metrics.orderedPoints[i];
      const b = metrics.orderedPoints[i + 1];
      doc.line(
        toProfX(a.distFromStartM),
        toProfY(a.elevationM),
        toProfX(b.distFromStartM),
        toProfY(b.elevationM),
      );
    }

    // Postes nos apoios
    const p1X = toProfX(pole1.distFromStartM);
    const p1TopY = toProfY(pole1.elevationM + (pole1.lowestCableHeightM ?? 9.5));
    const p2X = toProfX(pole2.distFromStartM);
    const p2TopY = toProfY(pole2.elevationM + (pole2.lowestCableHeightM ?? 9.5));
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.8);
    doc.line(p1X, toProfY(pole1.elevationM), p1X, p1TopY);
    if (pole2 !== pole1) {
      doc.line(p2X, toProfY(pole2.elevationM), p2X, p2TopY);
    }

    // Catenária aproximada por segmentos com ponto central no eixo
    const axX = toProfX(axisPt.distFromStartM);
    const axCableY = toProfY(metrics.cableElevAtAxisM);
    doc.setDrawColor(239, 68, 68);
    doc.setLineWidth(0.6);
    doc.line(p1X, p1TopY, axX, axCableY);
    doc.line(axX, axCableY, p2X, p2TopY);

    // Cota vertical livre sobre o eixo
    const axGroundY = toProfY(axisPt.elevationM);
    doc.setDrawColor(...badgeCol);
    doc.setLineWidth(0.5);
    doc.line(axX, axCableY, axX, axGroundY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor(...badgeCol);
    doc.text(
      `H=${metrics.axisClearanceM.toFixed(2)}m`,
      axX + 2,
      (axCableY + axGroundY) / 2,
    );

    metrics.orderedPoints.forEach((p, idx) => {
      const px = toProfX(p.distFromStartM);
      const py = toProfY(p.elevationM);
      doc.setFillColor(14, 165, 233);
      doc.circle(px, py, 1.0, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.2);
      doc.setTextColor(51, 65, 85);
      doc.text(`${idx + 1}`, px, py + 3.5, { align: 'center' });
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Mínimo de 2 pontos para traçar o perfil.', profX + profW / 2, y + boxH / 2, {
      align: 'center',
    });
  }

  const afterDiagY = y + boxH + 3;

  autoTable(doc, {
    startY: afterDiagY,
    margin: { left: 10, right: 10, top: Math.max(27, y), bottom: 16 },
    rowPageBreak: 'avoid',
    head: [
      [
        '#',
        'Ponto / Seção (Rodovia)',
        'Fonte',
        'Dist. (m)',
        'UTM Este (E)',
        'UTM Norte (N)',
        'Cota Z (m)',
        'Poste / Estrutura',
        'Cabo Inf. (m)',
      ],
    ],
    body: metrics.orderedPoints.map((p, idx) => [
      String(idx + 1),
      p.label.replace(/^\d+\.\s*/, ''),
      p.captureSource === 'TOTAL_STATION_PRORDR'
        ? 'Est. Total'
        : p.captureSource === 'GPS_RTK'
          ? 'GPS/RTK'
          : 'Manual',
      p.distFromStartM.toFixed(2),
      p.easting.toFixed(3),
      p.northing.toFixed(3),
      p.elevationM.toFixed(2),
      [p.poleCode, p.structureCode].filter(Boolean).join(' • ') || '-',
      typeof p.lowestCableHeightM === 'number'
        ? p.lowestCableHeightM.toFixed(2)
        : '-',
    ]),
    theme: 'grid',
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [250, 204, 21],
      fontSize: 6.8,
      overflow: 'linebreak',
    },
    styles: { fontSize: 6.6, cellPadding: 1.4, overflow: 'linebreak' },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 66 },
      2: { cellWidth: 20, halign: 'center' },
      3: { cellWidth: 22, halign: 'right' },
      4: { cellWidth: 34, halign: 'right' },
      5: { cellWidth: 34, halign: 'right' },
      6: { cellWidth: 24, halign: 'right' },
      7: { cellWidth: 42 },
      8: { cellWidth: 25, halign: 'right' },
    },
  });

  return getLastAutoTableY(doc, afterDiagY + 35) + 6;
}

function drawLtPlanAndProfile(
  doc: jsPDF,
  rec: TransmissionCrossingRecord,
  bundle: ExportBundle,
  y: number,
): number {
  const tracks =
    rec.ltTrackPoints && rec.ltTrackPoints.length > 0
      ? rec.ltTrackPoints
      : createDefaultLtTrackPoints({
          ltLowerCableHeightM: rec.ltLowerCableHeightM,
          distCableHeightM: rec.distCableHeightM,
          ltStripWidthM: rec.ltStripWidthM ?? 20,
          centerLat: bundle.project.centerLat,
          centerLng: bundle.project.centerLng,
          utmZone: bundle.project.utmZone,
          utmHemisphere: bundle.project.utmHemisphere,
          baseElevM: bundle.points[0]?.elevation ?? 850,
        });

  const metrics = computeLtThreeTrackMetrics(
    tracks,
    rec.ltVoltageKv,
    rec.distNetworkType,
  );

  // Esquerda: Planta Baixa das 3 Faixas LT (125mm x 58mm)
  const planX = 10;
  const planW = 125;
  const boxH = 58;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.rect(planX, y, planW, boxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLineText(
    doc,
    `PLANTA BAIXA — ${rec.ltName} (${rec.ltVoltageKv} kV)`,
    planX + 3,
    y + 5,
    planW - 6,
    7.2,
    5.0,
  );

  const cx = planX + planW / 2;
  const cy = y + 31;
  // Faixa de servidão LT
  doc.setFillColor(255, 251, 235);
  doc.rect(cx - 32, y + 8, 64, boxH - 14, 'F');
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.5);
  [-18, 0, 18].forEach((dx, i) => {
    if (i === 1 && typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([2, 1.5], 0);
    }
    doc.line(cx + dx, y + 8, cx + dx, y + boxH - 6);
    if (typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([], 0);
    }
  });

  // Rede de distribuição cruzando no ângulo informado
  const rad = ((90 - Math.max(15, Math.min(90, rec.crossingAngleDeg))) * Math.PI) / 180;
  const halfLen = 46;
  const dxNet = Math.cos(rad) * halfLen;
  const dyNet = Math.sin(rad) * halfLen * 0.4;
  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.75);
  doc.line(cx - dxNet, cy - dyNet, cx + dxNet, cy + dyNet);
  doc.setFillColor(239, 68, 68);
  doc.circle(cx - dxNet, cy - dyNet, 1.6, 'F');
  doc.circle(cx + dxNet, cy + dyNet, 1.6, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  drawFittedSingleLineText(
    doc,
    `Ângulo: ${rec.crossingAngleDeg}° | Dist. Torres: ${rec.towerDistLeftM}m / ${rec.towerDistRightM}m | Circuito: ${rec.distCircuitStatus ?? 'EXISTENTE'}`,
    planX + 3,
    y + boxH - 2,
    planW - 6,
    5.5,
    4.5,
  );

  // Direita: Perfil Vertical nas 3 Faixas da LT (147mm x 58mm)
  const profX = 140;
  const profW = 147;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(148, 163, 184);
  doc.rect(profX, y, profW, boxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLineText(
    doc,
    'PERFIL VERTICAL — 3 FAIXAS DA LT',
    profX + 3,
    y + 5,
    68,
    7.0,
    5.0,
  );

  const statusCol: [number, number, number] = metrics.isCompliant
    ? [22, 163, 74]
    : [220, 38, 38];
  doc.setTextColor(...statusCol);
  drawFittedSingleLineText(
    doc,
    `Folga Mín.: ${metrics.minActualClearanceM.toFixed(2)}m (Exig. ${metrics.minRequiredClearanceM.toFixed(2)}m) • ${metrics.isCompliant ? 'CONFORME' : 'CORRIGIR'}`,
    profX + profW - 3,
    y + 5,
    70,
    6.8,
    4.8,
    'right',
  );

  const baseG = metrics.orderedTracks[0]?.elevationM ?? 850;
  const maxRelH = Math.max(
    20,
    ...metrics.orderedTracks.map((t) => t.ltCableHeightM + 3),
  );
  const groundY = y + boxH - 9;
  const toH = (hRel: number) => groundY - (hRel / maxRelH) * (boxH - 20);
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.5);
  doc.line(profX + 8, groundY, profX + profW - 8, groundY);

  // Linha da rede de distribuição cruzando as 3 faixas
  const distPtsY = metrics.orderedTracks.map((t, idx) => ({
    x: profX + 26 + idx * 46,
    yLt: toH(t.ltCableHeightM),
    yDist: toH(t.distCableHeightM),
    t,
  }));

  if (distPtsY.length >= 2) {
    doc.setDrawColor(37, 99, 235);
    doc.setLineWidth(0.65);
    doc.line(
      profX + 12,
      distPtsY[0].yDist,
      profX + profW - 12,
      distPtsY[distPtsY.length - 1].yDist,
    );
  }

  distPtsY.forEach(({ x, yLt, yDist, t }) => {
    doc.setFillColor(217, 119, 6);
    doc.circle(x, yLt, 1.5, 'F');
    const col: [number, number, number] =
      t.verticalClearanceM >= metrics.minRequiredClearanceM
        ? [22, 163, 74]
        : [220, 38, 38];
    doc.setDrawColor(...col);
    doc.setLineWidth(0.5);
    doc.line(x, yLt, x, yDist);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.4);
    doc.setTextColor(15, 23, 42);
    doc.text(`LT: ${t.ltCableHeightM.toFixed(1)}m`, x, yLt - 2.2, {
      align: 'center',
    });
    doc.setTextColor(...col);
    doc.text(
      `ΔV=${t.verticalClearanceM.toFixed(2)}m`,
      x,
      (yLt + yDist) / 2,
      { align: 'center' },
    );
  });

  const afterDiagY = y + boxH + 3;

  autoTable(doc, {
    startY: afterDiagY,
    margin: { left: 10, right: 10, top: Math.max(27, y), bottom: 16 },
    rowPageBreak: 'avoid',
    head: [
      [
        'Faixa da LT',
        'Fonte',
        'Dist. Horiz. (m)',
        'UTM Este (E)',
        'UTM Norte (N)',
        'Cota Z (m)',
        'Cabo LT (m)',
        'Rede Dist. (m)',
        'Folga ΔV (m)',
        'Mín. Norm.',
        'Status',
      ],
    ],
    body: metrics.orderedTracks.map((t) => {
      const ok = t.verticalClearanceM >= metrics.minRequiredClearanceM;
      return [
        t.label,
        t.captureSource === 'GPS_RTK' ? 'GPS/RTK' : 'Manual',
        t.distFromTrack1M.toFixed(2),
        t.easting.toFixed(3),
        t.northing.toFixed(3),
        (t.elevationM || baseG).toFixed(2),
        t.ltCableHeightM.toFixed(2),
        t.distCableHeightM.toFixed(2),
        t.verticalClearanceM.toFixed(2),
        metrics.minRequiredClearanceM.toFixed(2),
        ok ? 'CONFORME' : 'CORRIGIR',
      ];
    }),
    theme: 'grid',
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [250, 204, 21],
      fontSize: 6.7,
      overflow: 'linebreak',
    },
    styles: { fontSize: 6.5, cellPadding: 1.4, overflow: 'linebreak' },
    columnStyles: {
      0: { cellWidth: 42 },
      1: { cellWidth: 18, halign: 'center' },
      2: { cellWidth: 22, halign: 'right' },
      3: { cellWidth: 32, halign: 'right' },
      4: { cellWidth: 32, halign: 'right' },
      5: { cellWidth: 22, halign: 'right' },
      6: { cellWidth: 22, halign: 'right' },
      7: { cellWidth: 24, halign: 'right' },
      8: { cellWidth: 21, halign: 'right', fontStyle: 'bold' },
      9: { cellWidth: 20, halign: 'right' },
      10: { cellWidth: 22, halign: 'center' },
    },
  });

  let fy = getLastAutoTableY(doc, afterDiagY + 25) + 3;
  const linked = bundle.points.filter((p) => rec.linkedPointIds.includes(p.id));
  if (linked.length > 0 && fy + 25 < 194) {
    autoTable(doc, {
      startY: fy,
      margin: { left: 10, right: 10, top: Math.max(27, y), bottom: 16 },
      rowPageBreak: 'avoid',
      head: [['Poste Vinculado', 'Estrutura', 'Altura/Esforço', 'UTM Este (E)', 'UTM Norte (N)', 'Cota Z (m)']],
      body: linked.map((pt) => [
        pt.code,
        formatCombinedPoleStructures(pt) || '-',
        `${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'}`,
        pt.easting.toFixed(3),
        pt.northing.toFixed(3),
        pt.elevation.toFixed(2),
      ]),
      theme: 'striped',
      headStyles: { fillColor: [180, 83, 9], fontSize: 6.6, overflow: 'linebreak' },
      styles: { fontSize: 6.5, cellPadding: 1.2, overflow: 'linebreak' },
    });
    fy = getLastAutoTableY(doc, fy + 18) + 4;
  }

  return fy + 4;
}

/**
 * Gera o Dossiê Unificado `11_Relatorio_Travessia_Ocupacao_Faixa.pdf` (A4 Paisagem),
 * reunindo travessias de rodovia (perfil 6 pontos) e de Linha de Transmissão (3 faixas).
 */
export function generateCrossingDossierPdfBlob(bundle: ExportBundle): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const highways = bundle.highwayOccupations ?? [];
  const lts = bundle.transmissionCrossings ?? [];

  let page = 1;
  let y = addDossierHeaderFooter(
    doc,
    bundle,
    'Dossiê Unificado de Travessias e Ocupação de Faixa (Rodovia + LT)',
    page,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. RESUMO CONSOLIDADO DAS TRAVESSIAS E OCUPAÇÕES DE FAIXA', 10, y);
  y += 3.5;

  const summaryRows: string[][] = [
    ...highways.flatMap((h) => {
      const profiles = resolveRecordTransversalProfiles(h, {
        centerLat: bundle.project.centerLat,
        centerLng: bundle.project.centerLng,
        utmZone: bundle.project.utmZone,
        utmHemisphere: bundle.project.utmHemisphere,
      });
      return profiles.map((prof) => {
        const m = computeHighwayCrossingMetrics(
          prof.points,
          prof.cableSagM ?? h.cableSagM ?? 0.85,
          prof.minRequiredRoadClearanceM ?? h.minRequiredRoadClearanceM ?? 7.0,
        );
        return [
          `Rodovia (${m.orderedPoints.length} pts)`,
          `${h.highwayName} (${h.authority}) — ${prof.name}`,
          h.concessionaire || h.authority,
          `km ${h.kmStart}→${h.kmEnd} | Faixa ${h.domainStripWidthM}m`,
          `${m.axisClearanceM.toFixed(2)} m (Eixo)`,
          `${m.minRequiredClearanceM.toFixed(2)} m`,
          m.isCompliant ? 'CONFORME' : 'CORRIGIR',
        ];
      });
    }),
    ...lts.map((lt) => {
      const tracks =
        lt.ltTrackPoints && lt.ltTrackPoints.length > 0
          ? lt.ltTrackPoints
          : createDefaultLtTrackPoints({
              ltLowerCableHeightM: lt.ltLowerCableHeightM,
              distCableHeightM: lt.distCableHeightM,
              ltStripWidthM: lt.ltStripWidthM ?? 20,
              centerLat: bundle.project.centerLat,
              centerLng: bundle.project.centerLng,
              utmZone: bundle.project.utmZone,
              utmHemisphere: bundle.project.utmHemisphere,
            });
      const m = computeLtThreeTrackMetrics(
        tracks,
        lt.ltVoltageKv,
        lt.distNetworkType,
      );
      return [
        'Linha de Transmissão (3 Faixas)',
        `${lt.ltName} (${lt.ltVoltageKv} kV)`,
        lt.concessionaire || bundle.project.concessionaire,
        `Ângulo ${lt.crossingAngleDeg}° | Dist. ${lt.distNetworkType}`,
        `${m.minActualClearanceM.toFixed(2)} m (Mín. 3 Faixas)`,
        `${m.minRequiredClearanceM.toFixed(2)} m`,
        m.isCompliant ? 'CONFORME' : 'CORRIGIR',
      ];
    }),
  ];

  if (summaryRows.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Nenhuma travessia de rodovia ou Linha de Transmissão cadastrada neste serviço.',
      12,
      y + 6,
    );
    return doc.output('blob');
  }

  let lastHeaderPage = 1;
  autoTable(doc, {
    startY: y,
    margin: { left: 10, right: 10, top: y, bottom: 16 },
    rowPageBreak: 'avoid',
    head: [
      [
        'Modalidade',
        'Identificação',
        'Concessionária / Órgão',
        'Parâmetros de Cruzamento',
        'Folga / Altura Verificada',
        'Mín. Normativo',
        'Parecer',
      ],
    ],
    body: summaryRows,
    theme: 'grid',
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [250, 204, 21],
      fontSize: 7.4,
      overflow: 'linebreak',
    },
    styles: { fontSize: 7.2, cellPadding: 1.8, overflow: 'linebreak' },
    columnStyles: {
      0: { cellWidth: 42 },
      1: { cellWidth: 48 },
      2: { cellWidth: 38 },
      3: { cellWidth: 64 },
      4: { cellWidth: 34, halign: 'right', fontStyle: 'bold' },
      5: { cellWidth: 27, halign: 'right' },
      6: { cellWidth: 24, halign: 'center', fontStyle: 'bold' },
    },
    didDrawPage: (data) => {
      if (data.pageNumber > lastHeaderPage) {
        page += 1;
        lastHeaderPage = data.pageNumber;
        addDossierHeaderFooter(
          doc,
          bundle,
          'Dossiê Unificado de Travessias e Ocupação de Faixa (cont.)',
          page,
        );
      }
    },
  });

  highways.forEach((h, i) => {
    const profiles = resolveRecordTransversalProfiles(h, {
      centerLat: bundle.project.centerLat,
      centerLng: bundle.project.centerLng,
      utmZone: bundle.project.utmZone,
      utmHemisphere: bundle.project.utmHemisphere,
      baseElevM: bundle.points[0]?.elevation ?? 850,
    });
    profiles.forEach((prof, pIdx) => {
      doc.addPage();
      page += 1;
      lastHeaderPage = doc.getNumberOfPages();
      let curY = addDossierHeaderFooter(
        doc,
        bundle,
        `Rodovia ${i + 1}: ${h.highwayName} — ${prof.name} (${pIdx + 1}/${profiles.length})`,
        page,
      );
      curY = drawHighwayPlanAndProfile(doc, h, bundle, curY, prof);
      y = curY;
    });
  });

  lts.forEach((lt, i) => {
    doc.addPage();
    page += 1;
    lastHeaderPage = doc.getNumberOfPages();
    let curY = addDossierHeaderFooter(
      doc,
      bundle,
      `Travessia de Linha de Transmissão ${i + 1}: ${lt.ltName}`,
      page,
    );
    curY = drawLtPlanAndProfile(doc, lt, bundle, curY);
    y = curY;
  });

  // Carimbo Técnico Final
  const surv = bundle.project.surveyor;
  const stampTxt = `Resp. Técnico: ${surv?.fullName || bundle.project.responsibleEngineer || '-'}   |   CREA/CFT: ${surv?.registryNumber || bundle.project.crea || '-'}   |   ART/TRT: ${surv?.artTrtNumber || '-'}   |   ${formatWeatherReportSummary(bundle.project, bundle.weather)}`;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  const stampLines = doc.splitTextToSize(stampTxt, 269) as string[];
  const stampH = Math.max(17, 8 + stampLines.length * 3.8 + 3);
  if (y + stampH > 194) {
    doc.addPage();
    page += 1;
    y = addDossierHeaderFooter(doc, bundle, 'Carimbo Técnico Final', page);
  }
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.rect(10, y, 277, stampH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(15, 23, 42);
  doc.text('CARIMBO TÉCNICO — TRAVESSIAS DE RODOVIAS & LINHAS DE TRANSMISSÃO', 14, y + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  drawWrappedTextBlock(doc, stampTxt, 14, y + 10.5, 269, 3.8);

  return doc.output('blob');
}
