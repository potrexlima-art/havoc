import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { utmDistanceM } from './coords';
import type {
  HighwayOccupationRecord,
  Project,
  SurveyPoint,
  TechnicalSectionRecord,
  TransmissionCrossingRecord,
} from '../types/models';

export interface ProfileElevationPoint {
  code: string;
  distM: number;
  elevationM: number;
}

/**
 * Calcula distância vertical mínima exigida entre a linha de transmissão (LT)
 * e a rede de distribuição secundária/primária CEMIG conforme tensão da LT.
 */
export function computeMinLtClearanceM(
  ltVoltageKv: TransmissionCrossingRecord['ltVoltageKv'],
  distNetworkType: TransmissionCrossingRecord['distNetworkType'],
): number {
  const baseByVoltage: Record<TransmissionCrossingRecord['ltVoltageKv'], number> = {
    69: 2.2,
    138: 2.6,
    230: 3.2,
    345: 4.0,
    500: 5.2,
  };
  const base = baseByVoltage[ltVoltageKv] ?? 2.6;
  const distAdder = distNetworkType === 'MT_24_2' ? 0.4 : distNetworkType === 'MT_13_8' ? 0.2 : 0;
  return Number((base + distAdder).toFixed(2));
}

/**
 * Constrói o perfil longitudinal altimétrico automático a partir dos pontos levantados
 * em campo (ordenados por sequência numérica).
 */
export function buildLongitudinalProfileFromPoints(
  points: SurveyPoint[],
): ProfileElevationPoint[] {
  const sorted = [...points].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const out: ProfileElevationPoint[] = [];
  let accum = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0) {
      accum += utmDistanceM(sorted[i - 1], sorted[i]);
    }
    out.push({
      code: sorted[i].code,
      distM: Number(accum.toFixed(2)),
      elevationM: Number(sorted[i].elevation.toFixed(2)),
    });
  }
  return out;
}

export function generateTechnicalSectionPdfBlob(
  project: Project,
  section: TechnicalSectionRecord,
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 297, 22, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(
    `CORTE TÉCNICO / PERFIL TRANSVERSAL (${section.label}) — ${project.name}`,
    12,
    11,
  );
  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Município: ${project.municipality} | Extensão do Corte: ${section.lengthM.toFixed(2)} m | Faixa de Ocupação: ${section.corridorWidthM.toFixed(1)} m | Datum: ${project.datum} UTM ${project.utmZone}${project.utmHemisphere}`,
    12,
    18,
  );

  // Draw elevation profile chart inside PDF
  const x0 = 18;
  const y0 = 34;
  const w = 260;
  const h = 85;
  doc.setDrawColor(100, 116, 139);
  doc.setFillColor(248, 250, 252);
  doc.rect(x0, y0, w, h, 'FD');

  const samples = section.samples;
  if (samples.length >= 2) {
    const minZ = Math.min(...samples.map((s) => s.elevationM)) - 1;
    const maxZ = Math.max(...samples.map((s) => s.elevationM)) + 1;
    const spanZ = Math.max(2, maxZ - minZ);
    const maxD = Math.max(1, samples[samples.length - 1].distM);

    doc.setDrawColor(14, 165, 233);
    doc.setLineWidth(0.9);
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      const px1 = x0 + (a.distM / maxD) * w;
      const py1 = y0 + h - ((a.elevationM - minZ) / spanZ) * (h - 10) - 5;
      const px2 = x0 + (b.distM / maxD) * w;
      const py2 = y0 + h - ((b.elevationM - minZ) / spanZ) * (h - 10) - 5;
      doc.line(px1, py1, px2, py2);
    }

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(7.5);
    doc.text(`Z máx: ${maxZ.toFixed(2)}m`, x0 + 2, y0 + 5);
    doc.text(`Z mín: ${minZ.toFixed(2)}m`, x0 + 2, y0 + h - 2);
  }

  autoTable(doc, {
    startY: y0 + h + 8,
    head: [['Estaca / Distância (m)', 'Cota Z (m)', 'Referência']],
    body: samples.slice(0, 12).map((s) => [
      `${s.distM.toFixed(2)} m`,
      `${s.elevationM.toFixed(2)} m`,
      s.label || '-',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], fontSize: 7.5 },
    styles: { fontSize: 7.2 },
  });

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Havoc — Engenharia & Topografia de Redes | Desenvolvido por Brayan Silva e Neudson Miranda',
    148.5,
    203,
    { align: 'center' },
  );

  return doc.output('blob');
}

export function generateHighwayOccupationPdfBlob(
  project: Project,
  record: HighwayOccupationRecord,
  points: SurveyPoint[],
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 297, 22, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(
    `PROJETO DE OCUPAÇÃO DE FAIXA DE DOMÍNIO (${record.authority}) — ${record.highwayName}`,
    12,
    11,
  );
  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Serviço: ${project.name} | Trecho: km ${record.kmStart} ao km ${record.kmEnd} | Lado: ${record.side} | Faixa de Domínio: ${record.domainStripWidthM}m`,
    12,
    18,
  );

  autoTable(doc, {
    startY: 28,
    head: [
      [
        'Rodovia / Órgão',
        'Trecho km',
        'Pista + Acost.',
        'Faixa Domínio',
        'Extensão Ocupada',
        'Afast. Eixo → Poste',
      ],
    ],
    body: [
      [
        `${record.highwayName} (${record.authority})`,
        `${record.kmStart} → ${record.kmEnd}`,
        `${record.roadWidthM.toFixed(1)}m + ${record.shoulderWidthM.toFixed(1)}m`,
        `${record.domainStripWidthM.toFixed(1)} m`,
        `${record.occupationLengthM.toFixed(1)} m`,
        `${record.axisOffsetM.toFixed(1)} m (${record.side})`,
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], fontSize: 8 },
    styles: { fontSize: 8 },
  });

  const profile = buildLongitudinalProfileFromPoints(points);
  if (profile.length > 0) {
    autoTable(doc, {
      startY: 54,
      head: [['Ponto', 'Estaca Acumulada (m)', 'Cota Z Levantada (m)']],
      body: profile.map((p) => [
        p.code,
        `${p.distM.toFixed(2)} m`,
        `${p.elevationM.toFixed(2)} m`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [14, 116, 144], fontSize: 7.5 },
      styles: { fontSize: 7.3 },
    });
  }

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Havoc — Engenharia & Topografia de Redes | Desenvolvido por Brayan Silva e Neudson Miranda',
    148.5,
    203,
    { align: 'center' },
  );

  return doc.output('blob');
}

export function generateTransmissionCrossingPdfBlob(
  project: Project,
  record: TransmissionCrossingRecord,
  points: SurveyPoint[],
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 297, 22, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(
    `DETALHAMENTO DE TRAVESSIA SOB LINHA DE TRANSMISSÃO (JANELA LT) — ${record.ltName}`,
    12,
    11,
  );
  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Serviço: ${project.name} | LT ${record.ltVoltageKv} kV | Rede Distribuição: ${record.distNetworkType} | Ângulo: ${record.crossingAngleDeg}°`,
    12,
    18,
  );

  autoTable(doc, {
    startY: 28,
    head: [
      [
        'Linha de Transmissão',
        'Cabo Inferior LT (H)',
        'Rede Dist. (H)',
        'Folga Vertical Real',
        'Mínimo Normativo CEMIG',
        'Parecer Técnico',
      ],
    ],
    body: [
      [
        `${record.ltName} (${record.ltVoltageKv} kV)`,
        `${record.ltLowerCableHeightM.toFixed(2)} m`,
        `${record.distCableHeightM.toFixed(2)} m`,
        `${record.actualClearanceM.toFixed(2)} m`,
        `${record.minRequiredClearanceM.toFixed(2)} m`,
        record.isCompliant ? 'CONFORME (APROVADO)' : 'NÃO CONFORME (CORRIGIR)',
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], fontSize: 8 },
    styles: { fontSize: 8 },
  });

  const linked = points.filter((p) => record.linkedPointIds.includes(p.id));
  if (linked.length > 0) {
    autoTable(doc, {
      startY: 54,
      head: [['Poste Adjacente', 'Estrutura', 'Altura/Esforço', 'Este (E)', 'Norte (N)', 'Cota Z']],
      body: linked.map((pt) => [
        pt.code,
        `${pt.structureMt ?? '-'} / ${pt.structureBt ?? '-'}`,
        `${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'}`,
        pt.easting.toFixed(2),
        pt.northing.toFixed(2),
        `${pt.elevation.toFixed(2)} m`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [180, 83, 9], fontSize: 7.5 },
      styles: { fontSize: 7.3 },
    });
  }

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Havoc — Engenharia & Topografia de Redes | Desenvolvido por Brayan Silva e Neudson Miranda',
    148.5,
    203,
    { align: 'center' },
  );

  return doc.output('blob');
}
