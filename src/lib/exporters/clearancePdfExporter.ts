import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ClearanceRecord, Project, SurveyPoint } from '../../types/models';
import {
  evaluateClearanceSafety,
  extractRealClearanceMetrics,
  getClearanceSituation,
} from '../clearanceTemplates';
import { formatWeatherReportSummary } from '../weather';
import {
  drawFittedSingleLineText,
  drawPageFooterLine,
  drawWrappedTextBlock,
  getLastAutoTableY,
} from './pdfLayoutHelper';

export function generateClearancePranchaPdfBlob(
  project: Project,
  record: ClearanceRecord,
  points: SurveyPoint[],
  diagramPngDataUrl?: string,
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const spec = getClearanceSituation(record.situationNumber);
  const safety = evaluateClearanceSafety(record.dimensions);
  const sitStr = String(record.situationNumber).padStart(2, '0');

  // Outer double technical border (297 x 210 mm)
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.7);
  doc.rect(7, 7, 283, 196);
  doc.setLineWidth(0.3);
  doc.rect(9, 9, 279, 192);

  // Official CEMIG Title Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(9, 9, 279, 16, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFont('helvetica', 'bold');
  drawFittedSingleLineText(
    doc,
    `RELATÓRIO TÉCNICO — MODELO DE LEVANTAMENTO PARA ELIMINAR CONDIÇÃO INSEGURA — SITUAÇÃO ${sitStr}`,
    13,
    16,
    271,
    11,
    7.8,
  );
  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  drawFittedSingleLineText(
    doc,
    `Projeto: ${project.name} | ${formatWeatherReportSummary(project)} | Lev.: ${record.code}${record.formSide ? ` (${record.formSide})` : ''}${record.flyingTapActive ? ' • FLYING-TAP' : ''}`,
    13,
    22,
    271,
    7.9,
    5.6,
  );

  // Diagram Area (Left 185mm)
  doc.setDrawColor(100, 116, 139);
  doc.rect(12, 28, 184, 110);
  if (diagramPngDataUrl && diagramPngDataUrl.startsWith('data:image/')) {
    try {
      doc.addImage(diagramPngDataUrl, 'PNG', 13, 29, 182, 108);
    } catch {
      // ignore if diagram failed
    }
  } else {
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(10);
    doc.text(spec.fullTitle, 18, 42);
  }

  // Right Panel: Dimensions Table & Linked Poles
  const realMetrics = extractRealClearanceMetrics(record, points);
  const linkedRows = spec.poleRoles.map((role) => {
    const ptId = record.linkedPoles[role];
    const pt = points.find((p) => p.id === ptId);
    return [
      `Poste ${role.replace('P', '0')}`,
      pt ? `${pt.code} (${pt.status})` : 'Não vinculado',
    ];
  });
  if (realMetrics.linkedSpanMeters !== undefined) {
    linkedRows.push([
      'Vão real UTM',
      `${realMetrics.linkedSpanMeters.toFixed(2).replace('.', ',')} m`,
    ]);
  }

  const STAMP_Y = 141;
  const RIGHT_PANEL_MAX_Y = STAMP_Y - 3; // 138mm (nunca invadir o carimbo CEMIG)
  const manyDims = spec.dimensions.length > 9;

  autoTable(doc, {
    startY: 28,
    margin: { top: 28, left: 199, right: 12, bottom: 72 },
    rowPageBreak: 'avoid',
    tableWidth: 86,
    head: [['Cota', 'Medida', 'Valor']],
    body: spec.dimensions.map((d) => [
      d.code,
      d.label,
      `${(record.dimensions[d.key] ?? d.defaultVal).toFixed(2)} m`,
    ]),
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], fontSize: 6.8, overflow: 'linebreak' },
    styles: {
      fontSize: manyDims ? 6.0 : 6.6,
      cellPadding: manyDims ? 0.8 : 1.0,
      overflow: 'linebreak',
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      1: { cellWidth: 54 },
      2: { cellWidth: 20, halign: 'right' },
    },
  });

  const afterDimY = getLastAutoTableY(doc, 100) + 2;
  const estLinkedH = 8 + linkedRows.length * 5.2;
  let deferredLinkedPolesTable = false;
  if (afterDimY + estLinkedH <= RIGHT_PANEL_MAX_Y) {
    autoTable(doc, {
      startY: afterDimY,
      margin: { top: 28, left: 199, right: 12, bottom: 72 },
      rowPageBreak: 'avoid',
      tableWidth: 86,
      head: [['Poste Diagrama', 'Ponto Levantado']],
      body: linkedRows,
      theme: 'striped',
      headStyles: { fillColor: [51, 65, 85], fontSize: 6.6, overflow: 'linebreak' },
      styles: { fontSize: 6.4, cellPadding: 0.9, overflow: 'linebreak', valign: 'middle' },
    });
  } else {
    deferredLinkedPolesTable = linkedRows.length > 0;
  }

  // Bottom Left: Normative Status & Notes Box
  doc.setDrawColor(15, 23, 42);
  doc.rect(12, 141, 184, 57);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('NOTAS / OBSERVAÇÕES DE CAMPO:', 15, 147);

  doc.setFont('helvetica', 'normal');
  const statusLine = safety.unsafe
    ? `ALERTA: ${safety.alerts.join(' ')}`
    : `CONFORMIDADE: Afastamentos atendem referência mínima (dBT=${safety.btDistanceM.toFixed(2)}m, dMT=${safety.mtDistanceM.toFixed(2)}m).`;
  const warningLine = spec.normativeWarning ? `\n${spec.normativeWarning}` : '';
  const notesBody = `${record.stamp.notas}\n${statusLine}${warningLine}`;
  doc.setFontSize(7.8);
  const testNotes = doc.splitTextToSize(notesBody, 176) as string[];
  const useCompactNotes = testNotes.length * 3.4 > 42;
  const notesFontPt = useCompactNotes ? 6.8 : 7.8;
  const notesPitch = useCompactNotes ? 2.9 : 3.4;
  const maxNoteLines = Math.floor(42 / notesPitch);
  doc.setFontSize(notesFontPt);
  drawWrappedTextBlock(doc, notesBody, 15, 153, 176, notesPitch, {
    maxLines: maxNoteLines,
  });

  // Bottom Right: Official CEMIG Stamp (Carimbo)
  const sx = 199;
  const sy = 141;
  const sw = 86;
  const sh = 57;
  const hasSig = Boolean(
    project.surveyor?.signatureDataUrl &&
      project.surveyor.signatureDataUrl.startsWith('data:image/'),
  );
  doc.rect(sx, sy, sw, sh);
  doc.setFont('helvetica', 'bold');
  drawFittedSingleLineText(
    doc,
    'CARIMBO TÉCNICO — AFASTAMENTO PREDIAL',
    sx + 3,
    sy + 6,
    hasSig ? 49 : 80,
    8.0,
    5.8,
  );
  doc.setFontSize(7);
  doc.line(sx, sy + 9, sx + sw, sy + 9);

  const stampRows: Array<[string, string]> = [
    ['PROJ:', record.stamp.proj],
    ['LEV:', project.surveyor?.fullName || record.stamp.lev],
    ['CREA/CFT:', project.surveyor?.registryNumber || project.crea || '-'],
    ['CONF:', record.stamp.conf],
    ['VISTO:', record.stamp.visto],
    ['APROV:', record.stamp.aprov],
    ['DATA:', record.stamp.data],
    ['FOLHA:', record.stamp.folha],
  ];
  stampRows.forEach(([k, v], idx) => {
    const ry = sy + 13.5 + idx * 5.4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.0);
    doc.text(k, sx + 3, ry);
    doc.setFont('helvetica', 'normal');
    drawFittedSingleLineText(doc, v || '-', sx + 18, ry, sw - 20, 7.0, 5.0);
    if (idx < stampRows.length - 1) {
      doc.setDrawColor(203, 213, 225);
      doc.line(sx, ry + 1.5, sx + sw, ry + 1.5);
      doc.setDrawColor(15, 23, 42);
    }
  });
  if (hasSig && project.surveyor?.signatureDataUrl) {
    try {
      doc.addImage(project.surveyor.signatureDataUrl, 'PNG', sx + 54, sy + 1, 30, 8);
    } catch {
      // ignore invalid signature
    }
  }

  // Extra page with deferred linked poles table and/or attached geo-stamped photos
  if (record.photos.length > 0 || deferredLinkedPolesTable) {
    doc.addPage('a4', 'landscape');
    let py = 16;
    if (deferredLinkedPolesTable) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(
        `POSTES VINCULADOS — ${record.code} (SITUAÇÃO ${sitStr})`,
        14,
        py,
      );
      autoTable(doc, {
        startY: py + 3,
        margin: { top: 18, left: 14, right: 14, bottom: 14 },
        rowPageBreak: 'avoid',
        head: [['Poste Diagrama', 'Ponto Levantado']],
        body: linkedRows,
        theme: 'striped',
        headStyles: { fillColor: [51, 65, 85], fontSize: 7.5 },
        styles: { fontSize: 7.2, overflow: 'linebreak' },
      });
      py = getLastAutoTableY(doc, py + 24) + 8;
    }

    if (record.photos.length > 0) {
      if (py > 100) {
        doc.addPage('a4', 'landscape');
        py = 16;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(
        `ANEXO FOTOGRÁFICO — ${record.code} (SITUAÇÃO ${sitStr}) — ${project.name}`,
        14,
        py,
      );
      py += 6;

      const colW = 130;
      const gapX = 9;
      const imgH = 68;
      const maxPageY = 196;

      for (let i = 0; i < record.photos.length; i += 2) {
        const pair = [record.photos[i], record.photos[i + 1]].filter(
          (x): x is NonNullable<typeof x> => Boolean(x),
        );
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        const maxCapLines = Math.max(
          ...pair.map(
            (ph) =>
              (
                doc.splitTextToSize(
                  `${ph.caption} (${new Date(ph.capturedAt).toLocaleString('pt-BR')})`,
                  colW,
                ) as string[]
              ).slice(0, 2).length,
          ),
        );
        const rowH = imgH + 4 + maxCapLines * 3.5 + 4;
        if (py + rowH > maxPageY) {
          doc.addPage('a4', 'landscape');
          py = 16;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(11);
          doc.setTextColor(15, 23, 42);
          doc.text(
            `ANEXO FOTOGRÁFICO (cont.) — ${record.code} (SITUAÇÃO ${sitStr})`,
            14,
            py,
          );
          py += 6;
        }

        pair.forEach((ph, colIdx) => {
          const px = 14 + colIdx * (colW + gapX);
          const src = ph.dataUrl || ph.thumbnailDataUrl;
          if (src && src.startsWith('data:image/')) {
            try {
              doc.addImage(src, 'JPEG', px, py, colW, imgH);
            } catch {
              // ignore
            }
          }
          doc.setFontSize(7.8);
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(15, 23, 42);
          drawWrappedTextBlock(
            doc,
            `${ph.caption} (${new Date(ph.capturedAt).toLocaleString('pt-BR')})`,
            px,
            py + imgH + 4.5,
            colW,
            3.5,
            { maxLines: 2 },
          );
        });

        py += rowH;
      }
    }
  }

  // Subtle Credit Footer on Every Landscape Page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawPageFooterLine(
      doc,
      'Havoc — Engenharia & Topografia de Redes | Desenvolvido por Brayan Silva e Neudson Miranda',
      `Folha ${p}/${totalPages}`,
      { left: 10, right: 10 },
      10,
      7.0,
    );
  }

  return doc.output('blob');
}
