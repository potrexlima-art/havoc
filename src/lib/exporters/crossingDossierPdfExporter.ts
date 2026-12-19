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
  const tracks = Array.isArray(rec.ltTrackPoints)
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

  const originPt = bundle.points.find((p) => p.id === rec.distOriginPointId);
  const destPt = bundle.points.find((p) => p.id === rec.distDestinationPointId);
  const ltPointIdSet = new Set(rec.ltPointIds ?? []);
  const ltPts = bundle.points.filter((p) => ltPointIdSet.has(p.id));
  const netLinkText = `${originPt?.code ?? '-'} → ${destPt?.code ?? '-'}`;
  const ltCodesText = ltPts.map((p) => p.code).join(', ') || '-';

  // Esquerda: Planta Baixa das Faixas LT (125mm x 58mm)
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
  const ltLineCount = Math.max(1, metrics.orderedTracks.length);
  for (let i = 0; i < ltLineCount; i += 1) {
    const dx =
      ltLineCount === 1
        ? 0
        : -24 + (i / (ltLineCount - 1)) * 48;
    const isCenter = metrics.orderedTracks[i]?.role === 'EIXO_CENTRAL';
    if (isCenter && typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([2, 1.5], 0);
    }
    doc.line(cx + dx, y + 8, cx + dx, y + boxH - 6);
    if (typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([], 0);
    }
  }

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
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.2);
  doc.setTextColor(37, 99, 235);
  doc.text(originPt?.code || 'Origem', cx - dxNet, cy - dyNet - 2.4, { align: 'center' });
  doc.text(destPt?.code || 'Destino', cx + dxNet, cy + dyNet - 2.4, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  drawFittedSingleLineText(
    doc,
    `Rede: ${netLinkText} | LT: ${ltCodesText} | Âng.: ${rec.crossingAngleDeg}°`,
    planX + 3,
    y + boxH - 2,
    planW - 6,
    5.4,
    4.3,
  );

  // Direita: Perfil Vertical Dinâmico das Faixas / Cabos da LT (147mm x 58mm)
  const profX = 140;
  const profW = 147;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(148, 163, 184);
  doc.rect(profX, y, profW, boxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLineText(
    doc,
    `PERFIL VERTICAL — ${metrics.orderedTracks.length} FAIXA(S) / CABO(S) LT`,
    profX + 3,
    y + 5,
    72,
    6.8,
    4.8,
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
    68,
    6.6,
    4.6,
    'right',
  );

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  drawFittedSingleLineText(
    doc,
    `Rede: ${netLinkText} | Pontos LT: ${ltCodesText}`,
    profX + 3,
    y + 9.2,
    profW - 6,
    5.2,
    4.2,
  );

  const baseG = metrics.orderedTracks[0]?.elevationM ?? 850;
  const maxRelH = Math.max(
    20,
    ...metrics.orderedTracks.map((t) => Math.max(t.ltCableHeightM, t.distCableHeightM) + 3),
  );
  const groundY = y + boxH - 9;
  const toH = (hRel: number) => groundY - (hRel / maxRelH) * (boxH - 23);
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.5);
  doc.line(profX + 8, groundY, profX + profW - 8, groundY);

  if (metrics.orderedTracks.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text('Nenhum cabo/faixa mantido neste perfil.', profX + profW / 2, y + boxH / 2 + 2, {
      align: 'center',
    });
  } else {
    const sortedTracks = [...metrics.orderedTracks].sort(
      (a, b) => a.distFromTrack1M - b.distFromTrack1M,
    );
    const minD = sortedTracks[0].distFromTrack1M;
    const maxD = sortedTracks[sortedTracks.length - 1].distFromTrack1M;
    const spanD = Math.max(0.1, maxD - minD);
    const plotLeft = profX + 16;
    const plotRight = profX + profW - 16;
    const toProfX = (d: number) =>
      sortedTracks.length === 1 || Math.abs(maxD - minD) < 0.01
        ? profX + profW / 2
        : plotLeft + ((d - minD) / spanD) * (plotRight - plotLeft);

    const distPtsY = sortedTracks.map((t) => ({
      x: toProfX(t.distFromTrack1M),
      yLt: toH(t.ltCableHeightM),
      yDist: toH(t.distCableHeightM),
      t,
    }));

    doc.setDrawColor(37, 99, 235);
    doc.setLineWidth(0.65);
    if (distPtsY.length === 1) {
      doc.line(profX + 10, distPtsY[0].yDist, profX + profW - 10, distPtsY[0].yDist);
    } else {
      doc.line(profX + 10, distPtsY[0].yDist, distPtsY[0].x, distPtsY[0].yDist);
      for (let i = 1; i < distPtsY.length; i += 1) {
        doc.line(distPtsY[i - 1].x, distPtsY[i - 1].yDist, distPtsY[i].x, distPtsY[i].yDist);
      }
      doc.line(
        distPtsY[distPtsY.length - 1].x,
        distPtsY[distPtsY.length - 1].yDist,
        profX + profW - 10,
        distPtsY[distPtsY.length - 1].yDist,
      );
    }

    distPtsY.forEach(({ x, yLt, yDist, t }) => {
      doc.setFillColor(217, 119, 6);
      doc.circle(x, yLt, 1.4, 'F');
      const col: [number, number, number] =
        t.verticalClearanceM >= metrics.minRequiredClearanceM
          ? [22, 163, 74]
          : [220, 38, 38];
      doc.setDrawColor(...col);
      doc.setLineWidth(0.45);
      doc.line(x, yLt, x, yDist);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.9);
      doc.setTextColor(15, 23, 42);
      doc.text(`LT:${t.ltCableHeightM.toFixed(1)}m`, x, Math.max(y + 12.5, yLt - 1.8), {
        align: 'center',
      });
      doc.setTextColor(...col);
      doc.text(`ΔV=${t.verticalClearanceM.toFixed(2)}`, x, (yLt + yDist) / 2, {
        align: 'center',
      });
      doc.setTextColor(71, 85, 105);
      const lbl = t.label.length > 13 ? `${t.label.slice(0, 11)}…` : t.label;
      doc.text(lbl, x, groundY + 3.4, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(4.5);
      doc.text(`${t.distFromTrack1M.toFixed(1)}m`, x, groundY + 6.4, { align: 'center' });
    });
  }

  const afterDiagY = y + boxH + 3;

  autoTable(doc, {
    startY: afterDiagY,
    margin: { left: 10, right: 10, top: Math.max(27, y), bottom: 16 },
    rowPageBreak: 'avoid',
    head: [
      [
        'Faixa / Cabo LT',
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
        t.captureSource === 'TOTAL_STATION_PRORDR'
          ? 'Est. Total'
          : t.captureSource === 'GPS_RTK'
            ? 'GPS/RTK'
            : 'Manual',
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

  if (rec.trackInputMode === 'TOTAL_STATION_PRORDR' && rec.prordrRows && rec.prordrRows.length > 0) {
    if (fy + 28 > 194) {
      doc.addPage();
      fy = addDossierHeaderFooter(doc, bundle, `Travessia LT ${rec.ltName} — Folha PRORDR`, doc.getNumberOfPages());
    }
    autoTable(doc, {
      startY: fy,
      margin: { left: 10, right: 10, top: Math.max(27, y), bottom: 16 },
      rowPageBreak: 'avoid',
      head: [['Estação', 'HI (m)', 'Visado', 'Tipo', 'Hz (DM)', 'Z (DM)', 'FS (m)', 'FM (m)', 'FI (m)', 'Dist. (m)', 'ΔZ (m)', 'Cota Z (m)']],
      body: rec.prordrRows.map((r) => [
        r.stationCode,
        r.instrumentHeightM.toFixed(3),
        r.targetCode,
        r.sightKind === 'RE' ? 'Ré' : 'Vante',
        r.hzDms,
        r.zenithDms,
        r.fsM.toFixed(3),
        r.fmM.toFixed(3),
        r.fiM.toFixed(3),
        r.signedDistFromStationM.toFixed(2),
        r.deltaZM.toFixed(3),
        r.elevationM.toFixed(2),
      ]),
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: [250, 204, 21], fontSize: 6.3 },
      styles: { fontSize: 6.1, cellPadding: 1.1 },
    });
    fy = getLastAutoTableY(doc, fy + 18) + 3;
  }

  const allLinkedIds = Array.from(
    new Set([
      ...(rec.distOriginPointId ? [rec.distOriginPointId] : []),
      ...(rec.distDestinationPointId ? [rec.distDestinationPointId] : []),
      ...(rec.ltPointIds ?? []),
      ...(rec.linkedPointIds ?? []),
    ]),
  );
  const linked = bundle.points.filter((p) => allLinkedIds.includes(p.id));
  if (linked.length > 0 && fy + 25 < 194) {
    autoTable(doc, {
      startY: fy,
      margin: { left: 10, right: 10, top: Math.max(27, y), bottom: 16 },
      rowPageBreak: 'avoid',
      head: [['Ponto', 'Papel no Vínculo', 'Estrutura', 'Altura/Esforço', 'UTM Este (E)', 'UTM Norte (N)', 'Cota Z (m)']],
      body: linked.map((pt) => {
        const roles: string[] = [];
        if (pt.id === rec.distOriginPointId) roles.push('Poste Origem (Rede)');
        if (pt.id === rec.distDestinationPointId) roles.push('Poste Destino (Rede)');
        if (ltPointIdSet.has(pt.id)) roles.push('Linha de Transmissão (LT)');
        if (roles.length === 0) roles.push('Vinculado');
        return [
          pt.code,
          roles.join(' / '),
          formatCombinedPoleStructures(pt) || '-',
          `${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'}`,
          pt.easting.toFixed(3),
          pt.northing.toFixed(3),
          pt.elevation.toFixed(2),
        ];
      }),
      theme: 'striped',
      headStyles: { fillColor: [180, 83, 9], fontSize: 6.6, overflow: 'linebreak' },
      styles: { fontSize: 6.4, cellPadding: 1.2, overflow: 'linebreak' },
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
      const tracks = Array.isArray(lt.ltTrackPoints)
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
      const originPt = bundle.points.find((p) => p.id === lt.distOriginPointId);
      const destPt = bundle.points.find((p) => p.id === lt.distDestinationPointId);
      const ltPts = bundle.points.filter((p) => (lt.ltPointIds ?? []).includes(p.id));
      const linkExtra = [
        originPt || destPt ? `Rede: ${originPt?.code ?? '-'}→${destPt?.code ?? '-'}` : '',
        ltPts.length > 0 ? `LT: ${ltPts.map((p) => p.code).join(',')}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      return [
        `Linha de Transmissão (${m.orderedTracks.length} faixa${m.orderedTracks.length === 1 ? '' : 's'})`,
        `${lt.ltName} (${lt.ltVoltageKv} kV)`,
        lt.concessionaire || bundle.project.concessionaire,
        `Ângulo ${lt.crossingAngleDeg}° | Dist. ${lt.distNetworkType}${linkExtra ? ` | ${linkExtra}` : ''}`,
        `${m.minActualClearanceM.toFixed(2)} m (Mín.)`,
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
