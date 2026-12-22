import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { PrordrTacheometricRow } from '../../types/models';
import { HAVOC_AUTHORSHIP_FOOTER } from '../remoCemigFormatting';
import { formatWeatherReportSummary } from '../weather';
import {
  buildPrordrTopographicProfile,
  computePrordrAlignedExtentM,
  computePrordrProfilePlotLayout,
  generatePrordrFieldbookFromPoints,
  normalizePrordrRowAnglesToDm,
} from '../prordrTacheometry';
import {
  drawFittedSingleLineText,
  drawPageFooterLine,
  drawWrappedTextBlock,
  getLastAutoTableY,
} from './pdfLayoutHelper';
import type { ExportBundle } from './types';

function resolvePrordrRows(
  bundle: ExportBundle,
  rowsOverride?: PrordrTacheometricRow[],
): PrordrTacheometricRow[] {
  if (rowsOverride && rowsOverride.length > 0) {
    return rowsOverride.map(normalizePrordrRowAnglesToDm);
  }
  if (bundle.prordrEntries && bundle.prordrEntries.length > 0) {
    return bundle.prordrEntries.map(normalizePrordrRowAnglesToDm);
  }
  return generatePrordrFieldbookFromPoints(bundle.points);
}

function addPrordrA3HeaderFooter(
  doc: jsPDF,
  bundle: ExportBundle,
  pageNumber: number,
  fieldbookName?: string,
): number {
  const w = doc.internal.pageSize.getWidth(); // 420mm (A3 landscape)
  const surv = bundle.project.surveyor;
  const respName =
    surv?.fullName || bundle.project.responsibleEngineer || 'Topógrafo';
  const weatherTxt = formatWeatherReportSummary(bundle.project, bundle.weather);
  const maxTextW = w - 20;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, 24, 'F');
  doc.setTextColor(250, 204, 21);
  doc.setFont('helvetica', 'bold');
  drawFittedSingleLineText(
    doc,
    `CADERNETA TAQUEOMÉTRICA PRORDR — LEVANTAMENTO TOPOGRÁFICO (A3)${fieldbookName ? ` • ${fieldbookName}` : ''}`,
    10,
    7.5,
    maxTextW,
    10,
    7.2,
  );
  doc.setTextColor(248, 250, 252);
  drawFittedSingleLineText(
    doc,
    `${bundle.project.name}  |  OS: ${bundle.project.serviceOrder || '-'}  |  ${weatherTxt}`,
    10,
    14.0,
    maxTextW,
    11,
    7.4,
  );
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(148, 163, 184);
  drawFittedSingleLineText(
    doc,
    `Resp. Técnico: ${respName} (${surv?.registryNumber || bundle.project.crea || '-'})  |  Datum: ${bundle.project.datum} UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}  |  Regra de Curva: Mudança de Estação p/ Deflexão > 3° c/ Ré 00°00'`,
    10,
    20.2,
    maxTextW,
    8.2,
    5.8,
  );

  drawPageFooterLine(
    doc,
    HAVOC_AUTHORSHIP_FOOTER,
    `PRORDR A3 • Página ${pageNumber} • ${new Date().toLocaleDateString('pt-BR')}`,
    { left: 10, right: 10 },
    11,
    7.8,
  );

  return 29;
}

function drawPrordrTopographicProfilePdf(
  doc: jsPDF,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  rows: PrordrTacheometricRow[],
): void {
  const nodes = buildPrordrTopographicProfile(rows);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.rect(boxX, boxY, boxW, boxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLineText(
    doc,
    `PERFIL TOPOGRAFICO (PRORDR) — TERRENO E PONTOS COLETADOS (${nodes.length} PONTO${nodes.length === 1 ? '' : 'S'})`,
    boxX + 4,
    boxY + 5.2,
    boxW * 0.72,
    8.2,
    5.6,
  );
  if (nodes.length > 0) {
    const totalD = Math.max(...nodes.map((n) => n.cumDistM));
    doc.setTextColor(37, 99, 235);
    drawFittedSingleLineText(
      doc,
      `Extensao Acumulada: ${totalD.toFixed(2)} m`,
      boxX + boxW - 4,
      boxY + 5.2,
      boxW * 0.25,
      7.4,
      5.2,
      'right',
    );
  }

  if (nodes.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Sem pontos suficientes para tracar o perfil topografico.', boxX + boxW / 2, boxY + boxH / 2 + 2, {
      align: 'center',
    });
    return;
  }

  const plotLeft = boxX + 26;
  const plotRight = boxX + boxW - 22;
  const plotTop = boxY + 14;
  const plotBottom = boxY + boxH - 22;

  const layout = computePrordrProfilePlotLayout(nodes, {
    boxLeft: boxX,
    boxRight: boxX + boxW,
    boxTop: boxY,
    plotLeft,
    plotRight,
    plotTop,
    plotBottom,
    edgeSafeMargin: 3,
    minGapX: 2.0,
    bottomLaneStepY: 6.8,
    topLaneStepY: 3.6,
    maxBottomLanes: 3,
    maxTopLanes: 2,
    stationTripodClearanceY: 9.5,
    normalTopOffsetY: 3.2,
    topMinY: boxY + 9.2,
    measureTopLabelWidth: (n) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.7);
      return doc.getTextWidth(`${n.index}. ${n.label}`) + 1.5;
    },
    measureBottomLabelWidth: (n) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(4.3);
      const line1W = doc.getTextWidth(`${n.elevationM.toFixed(2)}m | Z:${n.zenithDms}`);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.5);
      const line2W = doc.getTextWidth(`${n.cumDistM.toFixed(2)}m`);
      return Math.max(line1W, line2W) + 1.5;
    },
  });
  const { minZ, spanZ, items, stationItems } = layout;

  // Eixo Y com grade horizontal e escala vertical automática
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.22);
  for (let i = 0; i <= 4; i += 1) {
    const t = i / 4;
    const gy = plotBottom - t * (plotBottom - plotTop);
    const gz = minZ + t * spanZ;
    doc.line(plotLeft, gy, plotRight, gy);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.0);
    doc.setTextColor(100, 116, 139);
    doc.text(`${gz.toFixed(2)} m`, plotLeft - 2, gy + 1.1, { align: 'right' });
  }
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.35);
  doc.line(plotLeft, plotTop, plotLeft, plotBottom);
  doc.line(plotLeft, plotBottom, plotRight, plotBottom);

  // Solo limpo (tom bege/terra suave) abaixo da linha do terreno
  doc.setFillColor(235, 229, 217);
  for (let i = 0; i < items.length - 1; i += 1) {
    const x1 = items[i].x;
    const y1 = items[i].y;
    const x2 = items[i + 1].x;
    const y2 = items[i + 1].y;
    doc.triangle(x1, y1, x2, y2, x2, plotBottom, 'F');
    doc.triangle(x1, y1, x2, plotBottom, x1, plotBottom, 'F');
  }

  // Linha superior azul do terreno
  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.8);
  for (let i = 0; i < items.length - 1; i += 1) {
    doc.line(items[i].x, items[i].y, items[i + 1].x, items[i + 1].y);
  }

  // Ícone de Estação Total sobre tripé exclusivamente nos pontos da coluna Estação
  stationItems.forEach((st) => {
    const ox = st.x;
    const oy = st.y;
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.42);
    doc.line(ox - 2.6, oy, ox, oy - 5.2);
    doc.line(ox + 2.6, oy, ox, oy - 5.2);
    doc.line(ox, oy, ox, oy - 5.2);
    doc.setFillColor(250, 204, 21);
    doc.setDrawColor(15, 23, 42);
    doc.rect(ox - 1.5, oy - 7.3, 3.0, 2.2, 'FD');
  });

  // Pontos numerados com linhas tracejadas verticais até o eixo X e rótulos sem sobreposição
  items.forEach((it) => {
    const { node: n, x: px, y: py } = it;

    if (typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([1.2, 1.1], 0);
    }
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.25);
    doc.line(px, py, px, plotBottom);
    if (typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([], 0);
    }

    doc.setFillColor(
      n.isOccupiedStation ? 217 : 37,
      n.isOccupiedStation ? 119 : 99,
      n.isOccupiedStation ? 6 : 235,
    );
    doc.circle(px, py, 1.35, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.7);
    doc.setTextColor(15, 23, 42);
    doc.text(`${n.index}. ${n.label}`, it.topLabelX, it.topLabelY, { align: it.topAlign });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(4.3);
    doc.setTextColor(71, 85, 105);
    doc.text(`${n.elevationM.toFixed(2)}m | Z:${n.zenithDms}`, it.bottomLabelX, plotBottom + 3.4 + it.bottomStaggerY, {
      align: it.bottomAlign,
    });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.5);
    doc.text(`${n.cumDistM.toFixed(2)}m`, it.bottomLabelX, plotBottom + 6.4 + it.bottomStaggerY, {
      align: it.bottomAlign,
    });
  });
}

/**
 * Gera a Caderneta Taqueométrica PRORDR formatada em A3 Paisagem (420mm × 297mm).
 */
export function generatePrordrA3PdfBlob(
  bundle: ExportBundle,
  rowsOverride?: PrordrTacheometricRow[],
  fieldbookName?: string,
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
  const rows = resolvePrordrRows(bundle, rowsOverride);

  let page = 1;
  let lastHeaderPage = 1;
  let y = addPrordrA3HeaderFooter(doc, bundle, page, fieldbookName);

  const uniqueStations = new Set(rows.map((r) => r.stationCode)).size;
  const stationChanges = rows.filter((r) => r.sightKind === 'RE').length;
  const totalDh = computePrordrAlignedExtentM(rows);

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(148, 163, 184);
  doc.rect(10, y, 400, 10, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `Estações Ocupadas: ${uniqueStations}   |   Mudanças de Estação (> 3°): ${stationChanges}   |   Total de Visadas: ${rows.length}   |   Extensão Vante (DH): ${totalDh.toFixed(2)} m`,
    14,
    y + 6.4,
  );
  y += 14;

  if (rows.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(
      'Cadastre ao menos 2 pontos georreferenciados ou insira linhas manualmente para gerar a caderneta PRORDR.',
      12,
      y + 4,
    );
    return doc.output('blob');
  }

  autoTable(doc, {
    startY: y,
    margin: { left: 10, right: 10, top: 29, bottom: 16 },
    rowPageBreak: 'avoid',
    tableWidth: 400,
    head: [
      [
        'Estação',
        'HI (m)',
        'Ponto Visado',
        'Tipo Visada',
        'Hz (DM)',
        'Z (DM)',
        'FM (m)',
        'DH (m)',
        'dZ (m)',
        'Cota Ajust. (m)',
        'UTM E / N',
        'Deflexão',
        'Observações PRORDR',
      ],
    ],
    body: rows.map((r) => [
      r.stationCode,
      r.instrumentHeightM.toFixed(2),
      r.targetCode,
      r.sightKind === 'RE'
        ? 'RÉ (00°)'
        : r.sightKind === 'VANTE_ESTACAO'
          ? 'VANTE EST.'
          : 'VANTE IRR.',
      r.hzDms,
      r.zenithDms,
      r.fmM.toFixed(3),
      r.horizontalDistM.toFixed(2),
      `${r.deltaZM >= 0 ? '+' : ''}${r.deltaZM.toFixed(3)}`,
      r.targetElevationM.toFixed(3),
      `${r.targetEasting.toFixed(2)} / ${r.targetNorthing.toFixed(2)}`,
      r.deflectionDeg !== undefined ? `${r.deflectionDeg.toFixed(1)}°` : '-',
      r.notes || r.description || '-',
    ]),
    theme: 'grid',
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [250, 204, 21],
      fontSize: 7.6,
      cellPadding: 1.9,
      overflow: 'linebreak',
      valign: 'middle',
    },
    styles: {
      fontSize: 7.4,
      cellPadding: 1.7,
      overflow: 'linebreak',
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 21, fontStyle: 'bold' },
      1: { cellWidth: 16, halign: 'right' },
      2: { cellWidth: 22, fontStyle: 'bold' },
      3: { cellWidth: 24, halign: 'center' },
      4: { cellWidth: 26, halign: 'center' },
      5: { cellWidth: 26, halign: 'center' },
      6: { cellWidth: 20, halign: 'right' },
      7: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
      8: { cellWidth: 22, halign: 'right' },
      9: { cellWidth: 26, halign: 'right', fontStyle: 'bold' },
      10: { cellWidth: 50 },
      11: { cellWidth: 20, halign: 'center' },
      12: { cellWidth: 'auto' },
    },
    didParseCell: (data) => {
      if (data.section === 'body') {
        const rowObj = rows[data.row.index];
        if (rowObj?.sightKind === 'RE') {
          data.cell.styles.fillColor = [254, 243, 199];
          data.cell.styles.textColor = [146, 64, 14];
        } else if (rowObj?.sightKind === 'VANTE_ESTACAO') {
          data.cell.styles.fillColor = [224, 242, 254];
          data.cell.styles.textColor = [12, 74, 110];
        }
      }
    },
    didDrawPage: (data) => {
      if (data.pageNumber > lastHeaderPage) {
        page += 1;
        lastHeaderPage = data.pageNumber;
        addPrordrA3HeaderFooter(doc, bundle, page, fieldbookName);
      }
    },
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const contentW = pageW - 20;
  const maxContentY = pageH - 17;

  const surv = bundle.project.surveyor;
  const stampTxt = `Responsável: ${surv?.fullName || bundle.project.responsibleEngineer || '-'}   |   CREA/CFT: ${surv?.registryNumber || bundle.project.crea || '-'}   |   ART/TRT: ${surv?.artTrtNumber || '-'}   |   ${formatWeatherReportSummary(bundle.project, bundle.weather)}`;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  const stampLines = doc.splitTextToSize(stampTxt, contentW - 8) as string[];
  const stampH = Math.max(16, 8 + stampLines.length * 3.8 + 3);

  const profileBoxH = 74;
  let fy = getLastAutoTableY(doc, y + 30) + 6;
  if (fy + profileBoxH + stampH + 8 > maxContentY) {
    doc.addPage();
    page += 1;
    fy = addPrordrA3HeaderFooter(doc, bundle, page, fieldbookName);
  }
  drawPrordrTopographicProfilePdf(doc, 10, fy, contentW, profileBoxH, rows);
  fy += profileBoxH + 5;

  if (fy + stampH > maxContentY) {
    doc.addPage();
    page += 1;
    fy = addPrordrA3HeaderFooter(doc, bundle, page, fieldbookName);
  }
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.rect(10, fy, contentW, stampH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.0);
  doc.setTextColor(15, 23, 42);
  doc.text('CARIMBO TÉCNICO — CADERNETA TAQUEOMÉTRICA PRORDR', 14, fy + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  drawWrappedTextBlock(doc, stampTxt, 14, fy + 10.5, contentW - 8, 3.8);

  return doc.output('blob');
}

function csvEsc(val: unknown): string {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

/**
 * Exporta a Caderneta Taqueométrica PRORDR em formato CSV (UTF-8 c/ BOM, separador `;`).
 */
export function generatePrordrCsvString(
  bundle: ExportBundle,
  rowsOverride?: PrordrTacheometricRow[],
): string {
  const rows = resolvePrordrRows(bundle, rowsOverride);
  const weatherLine = formatWeatherReportSummary(bundle.project, bundle.weather);
  const metaRow = [
    `PRORDR - ${bundle.project.name}`,
    `OS: ${bundle.project.serviceOrder || '-'}`,
    weatherLine,
    `Datum: ${bundle.project.datum} UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`,
  ];
  const headers = [
    'Estacao',
    'HI_m',
    'Ponto_Visado',
    'Tipo_Visada',
    'Azimute_Deg',
    'Hz_DM',
    'Z_DM',
    'FM_m',
    'DH_m',
    'DeltaZ_m',
    'Cota_Z_Estacao_m',
    'Cota_Z_Ponto_m',
    'UTM_Este_E',
    'UTM_Norte_N',
    'Deflexao_Deg',
    'Descricao',
    'Observacoes',
  ];
  const body = rows.map((r) => [
    r.stationCode,
    r.instrumentHeightM.toFixed(3),
    r.targetCode,
    r.sightKind,
    r.azimuthDeg.toFixed(4),
    r.hzDms,
    r.zenithDms,
    r.fmM.toFixed(3),
    r.horizontalDistM.toFixed(2),
    r.deltaZM.toFixed(3),
    r.stationElevationM.toFixed(3),
    r.targetElevationM.toFixed(3),
    r.targetEasting.toFixed(3),
    r.targetNorthing.toFixed(3),
    r.deflectionDeg !== undefined ? r.deflectionDeg.toFixed(2) : '',
    r.description,
    r.notes,
  ]);
  const lines = [metaRow, headers, ...body].map((cols) =>
    cols.map(csvEsc).join(';'),
  );
  return '\uFEFF' + lines.join('\r\n');
}
