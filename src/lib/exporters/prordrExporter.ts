import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { PrordrTacheometricRow } from '../../types/models';
import { HAVOC_AUTHORSHIP_FOOTER } from '../remoCemigFormatting';
import { formatWeatherReportSummary } from '../weather';
import {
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
    'CADERNETA TAQUEOMÉTRICA PRORDR — PADRÃO REMO ENGENHARIA / CEMIG (A3)',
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

/**
 * Gera a Caderneta Taqueométrica PRORDR formatada em A3 Paisagem (420mm × 297mm)
 * seguindo o padrão REMO Engenharia.
 */
export function generatePrordrA3PdfBlob(
  bundle: ExportBundle,
  rowsOverride?: PrordrTacheometricRow[],
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
  const rows = resolvePrordrRows(bundle, rowsOverride);

  let page = 1;
  let lastHeaderPage = 1;
  let y = addPrordrA3HeaderFooter(doc, bundle, page);

  const uniqueStations = new Set(rows.map((r) => r.stationCode)).size;
  const stationChanges = rows.filter((r) => r.sightKind === 'RE').length;
  const totalDh = rows
    .filter((r) => r.sightKind !== 'RE')
    .reduce((acc, r) => acc + r.horizontalDistM, 0);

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
        'FS (m)',
        'FM (m)',
        'FI (m)',
        'DH (m)',
        'ΔZ (m)',
        'Cota Z (m)',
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
      r.fsM.toFixed(3),
      r.fmM.toFixed(3),
      r.fiM.toFixed(3),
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
      fontSize: 7.4,
      cellPadding: 1.8,
      overflow: 'linebreak',
      valign: 'middle',
    },
    styles: {
      fontSize: 7.2,
      cellPadding: 1.6,
      overflow: 'linebreak',
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 19, fontStyle: 'bold' },
      1: { cellWidth: 15, halign: 'right' },
      2: { cellWidth: 20, fontStyle: 'bold' },
      3: { cellWidth: 22, halign: 'center' },
      4: { cellWidth: 24, halign: 'center' },
      5: { cellWidth: 24, halign: 'center' },
      6: { cellWidth: 16, halign: 'right' },
      7: { cellWidth: 16, halign: 'right' },
      8: { cellWidth: 16, halign: 'right' },
      9: { cellWidth: 18, halign: 'right', fontStyle: 'bold' },
      10: { cellWidth: 18, halign: 'right' },
      11: { cellWidth: 21, halign: 'right', fontStyle: 'bold' },
      12: { cellWidth: 47 },
      13: { cellWidth: 19, halign: 'center' },
      14: { cellWidth: 'auto' },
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
        addPrordrA3HeaderFooter(doc, bundle, page);
      }
    },
  });

  const surv = bundle.project.surveyor;
  const stampTxt = `Responsável: ${surv?.fullName || bundle.project.responsibleEngineer || '-'}   |   CREA/CFT: ${surv?.registryNumber || bundle.project.crea || '-'}   |   ART/TRT: ${surv?.artTrtNumber || '-'}   |   ${formatWeatherReportSummary(bundle.project, bundle.weather)}`;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  const stampLines = doc.splitTextToSize(stampTxt, 392) as string[];
  const stampH = Math.max(16, 8 + stampLines.length * 3.8 + 3);

  let fy = getLastAutoTableY(doc, y + 30) + 6;
  if (fy + stampH > 280) {
    doc.addPage();
    page += 1;
    fy = addPrordrA3HeaderFooter(doc, bundle, page);
  }
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.rect(10, fy, 400, stampH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.0);
  doc.setTextColor(15, 23, 42);
  doc.text('CARIMBO TÉCNICO — CADERNETA PRORDR REMO ENGENHARIA', 14, fy + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  drawWrappedTextBlock(doc, stampTxt, 14, fy + 10.5, 392, 3.8);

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
    `PRORDR REMO - ${bundle.project.name}`,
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
    'FS_m',
    'FM_m',
    'FI_m',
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
    r.fsM.toFixed(3),
    r.fmM.toFixed(3),
    r.fiM.toFixed(3),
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
