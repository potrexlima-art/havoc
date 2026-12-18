import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { latLngToUtm, utmDistanceM, utmToLatLng } from './coords';
import { formatWeatherReportSummary } from './weather';
import {
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
} from './remoCemigFormatting';
import {
  drawFittedSingleLineText,
  drawPageFooterLine,
  getLastAutoTableY,
} from './exporters/pdfLayoutHelper';
import type {
  HighwayCrossingProfilePointRole,
  HighwayOccupationRecord,
  HighwayProfilePoint,
  LtTrackPoint,
  LtTrackPointRole,
  Project,
  SurveyPoint,
  TechnicalSectionRecord,
  TransmissionCrossingRecord,
  WeatherSnapshot,
} from '../types/models';

export const HIGHWAY_PROFILE_POINT_SPECS: Array<{
  role: HighwayCrossingProfilePointRole;
  order: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
}> = [
  { role: 'CERCA_LADO_1', order: 1, label: '1. Cerca / Divisa Lado 1 (Atrás do Poste)' },
  { role: 'POSTE_LADO_1', order: 2, label: '2. Poste Lado 1' },
  { role: 'BORDA_PISTA_1', order: 3, label: '3. Borda da Pista 1' },
  { role: 'EIXO_RODOVIA', order: 4, label: '4. Eixo da Rodovia' },
  { role: 'BORDA_PISTA_2', order: 5, label: '5. Borda da Pista 2' },
  { role: 'CERCA_LADO_2', order: 6, label: '6. Cerca / Divisa Lado 2 (Poste / Lado Oposto)' },
];

export const LT_TRACK_POINT_SPECS: Array<{
  role: LtTrackPointRole;
  order: 1 | 2 | 3;
  label: string;
}> = [
  { role: 'FASE_LATERAL_1', order: 1, label: '1. Fase / Cabo Lateral 1' },
  { role: 'EIXO_CENTRAL', order: 2, label: '2. Eixo / Cabo Central' },
  { role: 'FASE_LATERAL_2', order: 3, label: '3. Fase / Cabo Lateral 2' },
];

export function createDefaultHighwayProfilePoints(
  params: {
    roadWidthM: number;
    shoulderWidthM: number;
    domainStripWidthM: number;
    centerLat: number;
    centerLng: number;
    utmZone: number;
    utmHemisphere?: 'S' | 'N';
    baseElevM?: number;
  },
): HighwayProfilePoint[] {
  const halfDomain = Math.max(10, params.domainStripWidthM / 2);
  const halfRoad = Math.max(3, params.roadWidthM / 2);
  const edgeOffset = halfRoad + Math.max(0, params.shoulderWidthM);
  const baseUtm = latLngToUtm(
    params.centerLat,
    params.centerLng,
    params.utmZone,
  );
  const hem = params.utmHemisphere ?? baseUtm.hemisphere;
  const baseZ = Number((params.baseElevM ?? 850).toFixed(2));

  // Offsets relativos ao eixo da rodovia (m)
  const offsetsFromAxis: Record<HighwayCrossingProfilePointRole, number> = {
    CERCA_LADO_1: -halfDomain,
    POSTE_LADO_1: -Math.max(halfRoad + 3.5, halfDomain - 2.0),
    BORDA_PISTA_1: -edgeOffset,
    EIXO_RODOVIA: 0,
    BORDA_PISTA_2: edgeOffset,
    CERCA_LADO_2: halfDomain,
  };
  const startOffset = offsetsFromAxis.CERCA_LADO_1;

  return HIGHWAY_PROFILE_POINT_SPECS.map((spec) => {
    const offAxis = offsetsFromAxis[spec.role];
    const distFromStartM = Number((offAxis - startOffset).toFixed(2));
    const easting = Number((baseUtm.easting + offAxis).toFixed(3));
    const northing = Number(baseUtm.northing.toFixed(3));
    const ll = utmToLatLng(easting, northing, params.utmZone, hem);
    const isPole1 = spec.role === 'POSTE_LADO_1';
    const isPole2 = spec.role === 'CERCA_LADO_2';
    return {
      role: spec.role,
      order: spec.order,
      label: spec.label,
      lat: Number(ll.lat.toFixed(7)),
      lng: Number(ll.lng.toFixed(7)),
      easting,
      northing,
      elevationM: baseZ,
      distFromStartM,
      poleCode: isPole1 ? 'PT-001' : isPole2 ? 'PT-002' : undefined,
      structureCode: isPole1 || isPole2 ? 'N3 / CE3' : undefined,
      lowestCableHeightM: isPole1 || isPole2 ? 9.5 : undefined,
      captureSource: 'MANUAL',
    };
  });
}

export interface HighwayCrossingMetrics {
  orderedPoints: HighwayProfilePoint[];
  totalSpanWidthM: number;
  axisDistM: number;
  cableElevAtAxisM: number;
  terrainElevAtAxisM: number;
  axisClearanceM: number;
  minRequiredClearanceM: number;
  isCompliant: boolean;
}

export function computeHighwayCrossingMetrics(
  profilePoints: HighwayProfilePoint[],
  cableSagM = 0.85,
  minRequiredClearanceM = 7.0,
): HighwayCrossingMetrics {
  const orderedRaw = [...profilePoints].sort((a, b) => a.order - b.order);
  if (orderedRaw.length === 0) {
    return {
      orderedPoints: [],
      totalSpanWidthM: 0,
      axisDistM: 0,
      cableElevAtAxisM: 0,
      terrainElevAtAxisM: 0,
      axisClearanceM: 0,
      minRequiredClearanceM,
      isCompliant: false,
    };
  }

  // Se todos têm coordenadas UTM distintas, calcula distância progressiva UTM; caso contrário mantém distFromStartM
  const hasRealUtmSpread =
    orderedRaw.length >= 2 &&
    utmDistanceM(orderedRaw[0], orderedRaw[orderedRaw.length - 1]) > 0.5;
  let accum = 0;
  const orderedPoints = orderedRaw.map((p, idx) => {
    if (idx > 0 && hasRealUtmSpread) {
      accum += utmDistanceM(orderedRaw[idx - 1], p);
    }
    return {
      ...p,
      distFromStartM: hasRealUtmSpread
        ? Number(accum.toFixed(2))
        : Number((p.distFromStartM ?? 0).toFixed(2)),
    };
  });

  const p1 =
    orderedPoints.find((p) => p.role === 'POSTE_LADO_1') ?? orderedPoints[1] ?? orderedPoints[0];
  const pAxis =
    orderedPoints.find((p) => p.role === 'EIXO_RODOVIA') ??
    orderedPoints[Math.floor(orderedPoints.length / 2)];
  const p2 =
    orderedPoints.find((p) => p.role === 'CERCA_LADO_2') ??
    orderedPoints[orderedPoints.length - 1];

  const h1 = p1.lowestCableHeightM ?? 9.5;
  const h2 = p2.lowestCableHeightM ?? h1;
  const cableZ1 = p1.elevationM + h1;
  const cableZ2 = p2.elevationM + h2;

  const spanSupportDist = Math.max(0.1, Math.abs(p2.distFromStartM - p1.distFromStartM));
  const tRaw = (pAxis.distFromStartM - p1.distFromStartM) / spanSupportDist;
  const t = Math.max(0, Math.min(1, tRaw));
  const linearCableZ = cableZ1 + t * (cableZ2 - cableZ1);
  // Flecha parabólica máxima no meio do vão: 4*sag*t*(1-t)
  const sagAtAxis = Math.max(0, cableSagM) * (4 * t * (1 - t));
  const cableElevAtAxisM = Number((linearCableZ - sagAtAxis).toFixed(2));
  const terrainElevAtAxisM = Number(pAxis.elevationM.toFixed(2));
  const axisClearanceM = Number((cableElevAtAxisM - terrainElevAtAxisM).toFixed(2));

  return {
    orderedPoints,
    totalSpanWidthM: Number(
      (
        orderedPoints[orderedPoints.length - 1].distFromStartM -
        orderedPoints[0].distFromStartM
      ).toFixed(2),
    ),
    axisDistM: pAxis.distFromStartM,
    cableElevAtAxisM,
    terrainElevAtAxisM,
    axisClearanceM,
    minRequiredClearanceM,
    isCompliant: axisClearanceM >= minRequiredClearanceM,
  };
}

export function createDefaultLtTrackPoints(params: {
  ltLowerCableHeightM: number;
  distCableHeightM: number;
  ltStripWidthM?: number;
  centerLat: number;
  centerLng: number;
  utmZone: number;
  utmHemisphere?: 'S' | 'N';
  baseElevM?: number;
}): LtTrackPoint[] {
  const halfPhaseSpread = Math.max(3, (params.ltStripWidthM ?? 20) / 3);
  const baseUtm = latLngToUtm(params.centerLat, params.centerLng, params.utmZone);
  const hem = params.utmHemisphere ?? baseUtm.hemisphere;
  const baseZ = Number((params.baseElevM ?? 850).toFixed(2));

  const offsets: Record<LtTrackPointRole, number> = {
    FASE_LATERAL_1: -halfPhaseSpread,
    EIXO_CENTRAL: 0,
    FASE_LATERAL_2: halfPhaseSpread,
  };
  return LT_TRACK_POINT_SPECS.map((spec) => {
    const off = offsets[spec.role];
    const easting = Number((baseUtm.easting + off).toFixed(3));
    const northing = Number(baseUtm.northing.toFixed(3));
    const ll = utmToLatLng(easting, northing, params.utmZone, hem);
    // Eixo central normalmente possui maior flecha no cabo LT (levemente mais baixo)
    const ltH =
      spec.role === 'EIXO_CENTRAL'
        ? params.ltLowerCableHeightM
        : Number((params.ltLowerCableHeightM + 0.35).toFixed(2));
    const distH = params.distCableHeightM;
    return {
      role: spec.role,
      order: spec.order,
      label: spec.label,
      lat: Number(ll.lat.toFixed(7)),
      lng: Number(ll.lng.toFixed(7)),
      easting,
      northing,
      elevationM: baseZ,
      distFromTrack1M: Number((off + halfPhaseSpread).toFixed(2)),
      ltCableHeightM: ltH,
      distCableHeightM: distH,
      verticalClearanceM: Number((ltH - distH).toFixed(2)),
      captureSource: 'MANUAL',
    };
  });
}

export interface LtThreeTrackMetrics {
  orderedTracks: LtTrackPoint[];
  minActualClearanceM: number;
  criticalTrackRole: LtTrackPointRole;
  minRequiredClearanceM: number;
  isCompliant: boolean;
}

export function computeLtThreeTrackMetrics(
  trackPoints: LtTrackPoint[],
  ltVoltageKv: TransmissionCrossingRecord['ltVoltageKv'],
  distNetworkType: TransmissionCrossingRecord['distNetworkType'],
): LtThreeTrackMetrics {
  const minRequiredClearanceM = computeMinLtClearanceM(
    ltVoltageKv,
    distNetworkType,
  );
  const orderedRaw = [...trackPoints].sort((a, b) => a.order - b.order);
  if (orderedRaw.length === 0) {
    return {
      orderedTracks: [],
      minActualClearanceM: 0,
      criticalTrackRole: 'EIXO_CENTRAL',
      minRequiredClearanceM,
      isCompliant: false,
    };
  }

  const hasUtmSpread =
    orderedRaw.length >= 2 &&
    utmDistanceM(orderedRaw[0], orderedRaw[orderedRaw.length - 1]) > 0.3;
  let accum = 0;
  const orderedTracks = orderedRaw.map((pt, idx) => {
    if (idx > 0 && hasUtmSpread) {
      accum += utmDistanceM(orderedRaw[idx - 1], pt);
    }
    const clearance = Number((pt.ltCableHeightM - pt.distCableHeightM).toFixed(2));
    return {
      ...pt,
      distFromTrack1M: hasUtmSpread
        ? Number(accum.toFixed(2))
        : Number((pt.distFromTrack1M ?? 0).toFixed(2)),
      verticalClearanceM: clearance,
    };
  });

  let critical = orderedTracks[0];
  for (const t of orderedTracks) {
    if (t.verticalClearanceM < critical.verticalClearanceM) {
      critical = t;
    }
  }
  const minActualClearanceM = critical.verticalClearanceM;

  return {
    orderedTracks,
    minActualClearanceM,
    criticalTrackRole: critical.role,
    minRequiredClearanceM,
    isCompliant: minActualClearanceM >= minRequiredClearanceM,
  };
}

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

function drawProfileHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
): number {
  const w = doc.internal.pageSize.getWidth(); // 297mm A4 landscape
  const maxW = w - 24;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.2);
  const titleLines = (doc.splitTextToSize(title, maxW) as string[]).slice(0, 2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.0);
  const subLines = (doc.splitTextToSize(subtitle, maxW) as string[]).slice(0, 2);

  const headerH = Math.max(
    22,
    8 + titleLines.length * 4.8 + subLines.length * 3.8 + 2,
  );

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, headerH, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.2);
  titleLines.forEach((ln, idx) => {
    doc.text(ln, 12, 9.5 + idx * 4.8);
  });
  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.0);
  const subY = 9.5 + titleLines.length * 4.8 + 0.5;
  subLines.forEach((ln, idx) => {
    doc.text(ln, 12, subY + idx * 3.8);
  });

  return headerH + 6;
}

function drawProfileFootersAllPages(doc: jsPDF): void {
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawPageFooterLine(
      doc,
      'Havoc — Engenharia & Topografia de Redes | Desenvolvido por Brayan Silva e Neudson Miranda',
      `Página ${p}/${totalPages}`,
      { left: 12, right: 12 },
      11,
      7.2,
    );
  }
}

export function generateTechnicalSectionPdfBlob(
  project: Project,
  section: TechnicalSectionRecord,
  weather?: WeatherSnapshot,
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  const title = `CORTE TÉCNICO / PERFIL TRANSVERSAL (${section.label}) — ${project.name}`;
  const subtitle = `${formatWeatherReportSummary(project, weather)} | Extensão do Corte: ${section.lengthM.toFixed(2)} m | Faixa: ${section.corridorWidthM.toFixed(1)} m | Datum: ${project.datum} UTM ${project.utmZone}${project.utmHemisphere}`;
  const startY = drawProfileHeader(doc, title, subtitle);

  // Draw elevation profile chart inside PDF
  const x0 = 18;
  const y0 = startY + 2;
  const w = 260;
  const h = 80;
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

  let lastHeaderPage = 1;
  autoTable(doc, {
    startY: y0 + h + 6,
    margin: { top: startY, bottom: 16, left: 12, right: 12 },
    rowPageBreak: 'avoid',
    head: [['Estaca / Distância (m)', 'Cota Z (m)', 'Referência']],
    body: samples.slice(0, 12).map((s) => [
      `${s.distM.toFixed(2)} m`,
      `${s.elevationM.toFixed(2)} m`,
      s.label || '-',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], fontSize: 7.5, overflow: 'linebreak' },
    styles: { fontSize: 7.2, overflow: 'linebreak' },
    didDrawPage: (data) => {
      if (data.pageNumber > lastHeaderPage) {
        lastHeaderPage = data.pageNumber;
        drawProfileHeader(doc, title, subtitle);
      }
    },
  });

  drawProfileFootersAllPages(doc);

  return doc.output('blob');
}

export function generateHighwayOccupationPdfBlob(
  project: Project,
  record: HighwayOccupationRecord,
  points: SurveyPoint[],
  weather?: WeatherSnapshot,
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  const title = `PROJETO DE OCUPAÇÃO DE FAIXA DE DOMÍNIO (${record.authority}) — ${record.highwayName}`;
  const subtitle = `Serviço: ${project.name} | ${formatWeatherReportSummary(project, weather)} | Trecho: km ${record.kmStart}→${record.kmEnd} | Faixa: ${record.domainStripWidthM}m`;
  const startY = drawProfileHeader(doc, title, subtitle);
  let lastHeaderPage = 1;

  autoTable(doc, {
    startY,
    margin: { top: startY, bottom: 16, left: 12, right: 12 },
    rowPageBreak: 'avoid',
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
    headStyles: { fillColor: [30, 41, 59], fontSize: 8, overflow: 'linebreak' },
    styles: { fontSize: 8, overflow: 'linebreak' },
    didDrawPage: (data) => {
      if (data.pageNumber > lastHeaderPage) {
        lastHeaderPage = data.pageNumber;
        drawProfileHeader(doc, title, subtitle);
      }
    },
  });

  const profile = buildLongitudinalProfileFromPoints(points);
  if (profile.length > 0) {
    const nextStartY = getLastAutoTableY(doc, startY + 22) + 8;
    autoTable(doc, {
      startY: nextStartY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [['Ponto', 'Estaca Acumulada (m)', 'Cota Z Levantada (m)']],
      body: profile.map((p) => [
        p.code,
        `${p.distM.toFixed(2)} m`,
        `${p.elevationM.toFixed(2)} m`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [14, 116, 144], fontSize: 7.5, overflow: 'linebreak' },
      styles: { fontSize: 7.3, overflow: 'linebreak' },
      didDrawPage: (data) => {
        if (data.pageNumber > lastHeaderPage) {
          lastHeaderPage = data.pageNumber;
          drawProfileHeader(doc, title, subtitle);
        }
      },
    });
  }

  drawProfileFootersAllPages(doc);

  return doc.output('blob');
}

export function generateTransmissionCrossingPdfBlob(
  project: Project,
  record: TransmissionCrossingRecord,
  points: SurveyPoint[],
  weather?: WeatherSnapshot,
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  const title = `DETALHAMENTO DE TRAVESSIA SOB LINHA DE TRANSMISSÃO (JANELA LT) — ${record.ltName}`;
  const subtitle = `Serviço: ${project.name} | ${formatWeatherReportSummary(project, weather)} | LT ${record.ltVoltageKv} kV | Dist.: ${record.distNetworkType} | Ângulo: ${record.crossingAngleDeg}°`;
  const startY = drawProfileHeader(doc, title, subtitle);
  let lastHeaderPage = 1;

  autoTable(doc, {
    startY,
    margin: { top: startY, bottom: 16, left: 12, right: 12 },
    rowPageBreak: 'avoid',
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
    headStyles: { fillColor: [30, 41, 59], fontSize: 8, overflow: 'linebreak' },
    styles: { fontSize: 8, overflow: 'linebreak' },
    didDrawPage: (data) => {
      if (data.pageNumber > lastHeaderPage) {
        lastHeaderPage = data.pageNumber;
        drawProfileHeader(doc, title, subtitle);
      }
    },
  });

  const linked = points.filter((p) => record.linkedPointIds.includes(p.id));
  if (linked.length > 0) {
    const nextStartY = getLastAutoTableY(doc, startY + 22) + 8;
    autoTable(doc, {
      startY: nextStartY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [['Poste Adjacente', 'Estrutura', 'Altura/Esforço', 'Este (E)', 'Norte (N)', 'Cota Z']],
      body: linked.map((pt) => [
        pt.code,
        [formatPointMtStructureLabel(pt), formatPointBtStructureLabel(pt)].filter(Boolean).join(' / ') || '—',
        `${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'}`,
        pt.easting.toFixed(2),
        pt.northing.toFixed(2),
        `${pt.elevation.toFixed(2)} m`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [180, 83, 9], fontSize: 7.5, overflow: 'linebreak' },
      styles: { fontSize: 7.3, overflow: 'linebreak' },
      didDrawPage: (data) => {
        if (data.pageNumber > lastHeaderPage) {
          lastHeaderPage = data.pageNumber;
          drawProfileHeader(doc, title, subtitle);
        }
      },
    });
  }

  drawProfileFootersAllPages(doc);

  return doc.output('blob');
}
