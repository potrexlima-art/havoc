import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ClearanceRecord, Project, SurveyPoint } from '../../types/models';
import {
  evaluateClearanceSafety,
  getClearanceSituation,
} from '../clearanceTemplates';
import { formatWeatherReportSummary } from '../weather';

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
  doc.setFontSize(11);
  doc.text(
    `CEMIG DISTRIBUIÇÃO S.A. — MODELO DE LEVANTAMENTO PARA ELIMINAR CONDIÇÃO INSEGURA — SITUAÇÃO ${sitStr}`,
    13,
    16,
  );
  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  doc.text(
    `Projeto: ${project.name} | ${formatWeatherReportSummary(project)} | Lev.: ${record.code}${record.formSide ? ` (${record.formSide})` : ''}${record.flyingTapActive ? ' • FLYING-TAP' : ''}`.slice(0, 145),
    13,
    22,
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
  const linkedRows = spec.poleRoles.map((role) => {
    const ptId = record.linkedPoles[role];
    const pt = points.find((p) => p.id === ptId);
    return [
      `Poste ${role.replace('P', '0')}`,
      pt ? `${pt.code} (${pt.status})` : 'Não vinculado',
    ];
  });

  autoTable(doc, {
    startY: 28,
    margin: { left: 199, right: 12 },
    tableWidth: 86,
    head: [['Cota', 'Medida', 'Valor']],
    body: spec.dimensions.map((d) => [
      d.code,
      d.label.slice(0, 26),
      `${(record.dimensions[d.key] ?? d.defaultVal).toFixed(2)} m`,
    ]),
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], fontSize: 7 },
    styles: { fontSize: 6.7, cellPadding: 1.1 },
  });

  const docAny = doc as unknown as { lastAutoTable?: { finalY?: number } };
  const afterDimY = Math.min(138, (docAny.lastAutoTable?.finalY ?? 100) + 2);
  if (afterDimY < 130) {
    autoTable(doc, {
      startY: afterDimY,
      margin: { left: 199, right: 12 },
      tableWidth: 86,
      head: [['Poste Diagrama', 'Ponto Levantado']],
      body: linkedRows,
      theme: 'striped',
      headStyles: { fillColor: [51, 65, 85], fontSize: 6.8 },
      styles: { fontSize: 6.6, cellPadding: 1.0 },
    });
  }

  // Bottom Left: Normative Status & Notes Box
  doc.setDrawColor(15, 23, 42);
  doc.rect(12, 141, 184, 57);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('NOTAS / OBSERVAÇÕES DE CAMPO:', 15, 147);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  const statusLine = safety.unsafe
    ? `ALERTA: ${safety.alerts.join(' ')}`
    : `CONFORMIDADE: Afastamentos atendem referência mínima (dBT=${safety.btDistanceM.toFixed(2)}m, dMT=${safety.mtDistanceM.toFixed(2)}m).`;
  const warningLine = spec.normativeWarning ? `\n${spec.normativeWarning}` : '';
  const notesWrapped = doc.splitTextToSize(
    `${record.stamp.notas}\n${statusLine}${warningLine}`,
    176,
  );
  doc.text(notesWrapped, 15, 153);

  // Bottom Right: Official CEMIG Stamp (Carimbo)
  const sx = 199;
  const sy = 141;
  const sw = 86;
  const sh = 57;
  doc.rect(sx, sy, sw, sh);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('CEMIG DISTRIBUIÇÃO S.A.', sx + 3, sy + 6);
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
    doc.text(k, sx + 3, ry);
    doc.setFont('helvetica', 'normal');
    doc.text((v || '-').slice(0, 32), sx + 18, ry);
    if (idx < stampRows.length - 1) {
      doc.setDrawColor(203, 213, 225);
      doc.line(sx, ry + 1.5, sx + sw, ry + 1.5);
      doc.setDrawColor(15, 23, 42);
    }
  });
  if (
    project.surveyor?.signatureDataUrl &&
    project.surveyor.signatureDataUrl.startsWith('data:image/')
  ) {
    try {
      doc.addImage(project.surveyor.signatureDataUrl, 'PNG', sx + 54, sy + 1, 30, 8);
    } catch {
      // ignore invalid signature
    }
  }

  // Extra page with attached geo-stamped photos
  if (record.photos.length > 0) {
    doc.addPage('a4', 'landscape');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(
      `ANEXO FOTOGRÁFICO — ${record.code} (SITUAÇÃO ${sitStr}) — ${project.name}`,
      14,
      16,
    );
    let px = 14;
    let py = 24;
    record.photos.forEach((ph, idx) => {
      if (idx > 0 && idx % 2 === 0) {
        px = 14;
        py += 92;
        if (py > 140) {
          doc.addPage('a4', 'landscape');
          py = 20;
        }
      }
      const src = ph.dataUrl || ph.thumbnailDataUrl;
      if (src.startsWith('data:image/')) {
        try {
          doc.addImage(src, 'JPEG', px, py, 130, 82);
        } catch {
          // ignore
        }
      }
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.text(`${ph.caption} (${new Date(ph.capturedAt).toLocaleString('pt-BR')})`, px, py + 86);
      px += 140;
    });
  }

  // Subtle Credit Footer on Every Landscape Page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(7.2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Havoc — Engenharia & Topografia de Redes | Desenvolvido por Brayan Silva e Neudson Miranda | Folha ${p}/${totalPages}`,
      148.5,
      205,
      { align: 'center' },
    );
  }

  return doc.output('blob');
}
