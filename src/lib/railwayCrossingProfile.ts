import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { latLngToUtm, utmDistanceM, utmToLatLng } from './coords';
import { formatDegToDm, parseDmToDeg } from './prordrTacheometry';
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
  Project,
  RailwayCrossingRecord,
  RailwayProfilePoint,
  RailwayProfilePointRole,
  RailwayPrordrSightRow,
  SurveyPoint,
  WeatherSnapshot,
} from '../types/models';

export const RAILWAY_ROLE_LABELS: Record<RailwayProfilePointRole, string> = {
  CERCA_LADO_1: 'Cerca Lado 1',
  POSTE_LADO_1: 'Poste Lado 1',
  TRILHO: 'Trilho',
  POSTE_LADO_2: 'Poste Lado 2',
  CERCA_LADO_2: 'Cerca Lado 2',
  CUSTOM: 'Outro Ponto',
};

export function inferRailwayRoleFromLabel(
  label: string,
): RailwayProfilePointRole {
  const norm = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (norm.includes('trilho')) return 'TRILHO';
  if (norm.includes('poste') && norm.includes('2')) return 'POSTE_LADO_2';
  if (norm.includes('poste')) return 'POSTE_LADO_1';
  if ((norm.includes('cerca') || norm.includes('divisa')) && norm.includes('2')) {
    return 'CERCA_LADO_2';
  }
  if (
    norm.includes('cerca') ||
    norm.includes('divisa') ||
    norm.includes('atras')
  ) {
    return 'CERCA_LADO_1';
  }
  return 'CUSTOM';
}

export function createDefaultRailwayProfilePoints(params: {
  centerLat: number;
  centerLng: number;
  utmZone: number;
  utmHemisphere?: 'S' | 'N';
  baseElevM?: number;
}): RailwayProfilePoint[] {
  const baseUtm = latLngToUtm(params.centerLat, params.centerLng, params.utmZone);
  const hem = params.utmHemisphere ?? baseUtm.hemisphere;
  const baseZ = Number((params.baseElevM ?? 850).toFixed(2));

  const specs: Array<{
    role: RailwayProfilePointRole;
    label: string;
    dist: number;
    railNumber?: number;
    cableH?: number;
    elevDelta?: number;
  }> = [
    { role: 'CERCA_LADO_1', label: 'Cerca/Divisa Lado 1', dist: 0 },
    { role: 'POSTE_LADO_1', label: 'Poste Lado 1', dist: 3.0, cableH: 11.5 },
    { role: 'TRILHO', label: 'Trilho 1', dist: 12.0, railNumber: 1, elevDelta: 0.25 },
    { role: 'TRILHO', label: 'Trilho 2', dist: 13.6, railNumber: 2, elevDelta: 0.25 },
    { role: 'TRILHO', label: 'Trilho 3', dist: 18.0, railNumber: 3, elevDelta: 0.25 },
    { role: 'POSTE_LADO_2', label: 'Poste Lado 2', dist: 27.0, cableH: 11.5 },
    { role: 'CERCA_LADO_2', label: 'Cerca/Divisa Lado 2', dist: 30.0 },
  ];

  return specs.map((spec, idx) => {
    const easting = Number((baseUtm.easting + spec.dist).toFixed(3));
    const northing = Number(baseUtm.northing.toFixed(3));
    const ll = utmToLatLng(easting, northing, params.utmZone, hem);
    return {
      id: `rw-pt-${idx + 1}-${spec.role.toLowerCase()}`,
      role: spec.role,
      order: idx + 1,
      label: spec.label,
      railNumber: spec.railNumber,
      lat: Number(ll.lat.toFixed(7)),
      lng: Number(ll.lng.toFixed(7)),
      easting,
      northing,
      elevationM: Number((baseZ + (spec.elevDelta ?? 0)).toFixed(2)),
      distFromStartM: spec.dist,
      lowestCableHeightM: spec.cableH,
      captureSource: 'MANUAL',
    };
  });
}

export function computeRailwayPrordrRow(
  row: RailwayPrordrSightRow,
  stationElevationM: number,
): RailwayPrordrSightRow {
  const g = Math.max(0, (Number(row.fsM) || 0) - (Number(row.fiM) || 0));
  const parsedZ = parseDmToDeg(row.zenithDms);
  const zDeg =
    parsedZ !== null && Number.isFinite(parsedZ) && parsedZ > 0 && parsedZ < 180
      ? parsedZ
      : 90;
  const zRad = (zDeg * Math.PI) / 180;
  const dh = Number((100 * g * Math.sin(zRad) * Math.sin(zRad)).toFixed(2));
  const signedDistFromStationM = Number(
    (row.sightKind === 'RE' ? -dh : dh).toFixed(2),
  );
  const hi = Number(row.instrumentHeightM) || 0;
  const fm = Number(row.fmM) || 0;
  const deltaZM = Number((50 * g * Math.sin(2 * zRad) + hi - fm).toFixed(3));
  const elevationM = Number(((Number(stationElevationM) || 0) + deltaZM).toFixed(2));
  return {
    ...row,
    horizontalDistM: dh,
    signedDistFromStationM,
    deltaZM,
    elevationM,
  };
}

export function createDefaultRailwayPrordrRows(params: {
  stationCode?: string;
  stationElevationM?: number;
  instrumentHeightM?: number;
}): RailwayPrordrSightRow[] {
  const stCode = params.stationCode?.trim() || 'E0';
  const stElev = Number(params.stationElevationM ?? 850);
  const hi = Number(params.instrumentHeightM ?? 1.5);
  const baseRows: RailwayPrordrSightRow[] = [
    {
      id: 'rw-prordr-re-cerca1',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Cerca/Divisa Lado 1 (Ré)',
      role: 'CERCA_LADO_1',
      sightKind: 'RE',
      hzDms: formatDegToDm(0),
      zenithDms: formatDegToDm(90),
      fsM: 1.515,
      fmM: 1.5,
      fiM: 1.485,
      horizontalDistM: 0,
      signedDistFromStationM: 0,
      deltaZM: 0,
      elevationM: stElev,
    },
    {
      id: 'rw-prordr-e0-poste1',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Poste Lado 1 (Estação E0)',
      role: 'POSTE_LADO_1',
      sightKind: 'VANTE',
      hzDms: formatDegToDm(180),
      zenithDms: formatDegToDm(90),
      fsM: 1.5,
      fmM: 1.5,
      fiM: 1.5,
      horizontalDistM: 0,
      signedDistFromStationM: 0,
      deltaZM: 0,
      elevationM: stElev,
      lowestCableHeightM: 11.5,
    },
    {
      id: 'rw-prordr-trilho-1',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Trilho 1',
      role: 'TRILHO',
      sightKind: 'VANTE',
      hzDms: formatDegToDm(180),
      zenithDms: formatDegToDm(90),
      fsM: 1.545,
      fmM: 1.5,
      fiM: 1.455,
      horizontalDistM: 0,
      signedDistFromStationM: 0,
      deltaZM: 0,
      elevationM: stElev,
    },
    {
      id: 'rw-prordr-trilho-2',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Trilho 2',
      role: 'TRILHO',
      sightKind: 'VANTE',
      hzDms: formatDegToDm(180),
      zenithDms: formatDegToDm(90),
      fsM: 1.553,
      fmM: 1.5,
      fiM: 1.447,
      horizontalDistM: 0,
      signedDistFromStationM: 0,
      deltaZM: 0,
      elevationM: stElev,
    },
    {
      id: 'rw-prordr-trilho-3',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Trilho 3',
      role: 'TRILHO',
      sightKind: 'VANTE',
      hzDms: formatDegToDm(180),
      zenithDms: formatDegToDm(90),
      fsM: 1.575,
      fmM: 1.5,
      fiM: 1.425,
      horizontalDistM: 0,
      signedDistFromStationM: 0,
      deltaZM: 0,
      elevationM: stElev,
    },
    {
      id: 'rw-prordr-poste-2',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Poste Lado 2',
      role: 'POSTE_LADO_2',
      sightKind: 'VANTE',
      hzDms: formatDegToDm(180),
      zenithDms: formatDegToDm(90),
      fsM: 1.62,
      fmM: 1.5,
      fiM: 1.38,
      horizontalDistM: 0,
      signedDistFromStationM: 0,
      deltaZM: 0,
      elevationM: stElev,
      lowestCableHeightM: 11.5,
    },
    {
      id: 'rw-prordr-cerca-2',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Cerca/Divisa Lado 2',
      role: 'CERCA_LADO_2',
      sightKind: 'VANTE',
      hzDms: formatDegToDm(180),
      zenithDms: formatDegToDm(90),
      fsM: 1.635,
      fmM: 1.5,
      fiM: 1.365,
      horizontalDistM: 0,
      signedDistFromStationM: 0,
      deltaZM: 0,
      elevationM: stElev,
    },
  ];
  return baseRows.map((r) => computeRailwayPrordrRow(r, stElev));
}

export function buildRailwayProfilePointsFromPrordr(params: {
  rows: RailwayPrordrSightRow[];
  stationElevationM: number;
  centerLat: number;
  centerLng: number;
  utmZone: number;
  utmHemisphere?: 'S' | 'N';
}): RailwayProfilePoint[] {
  const baseUtm = latLngToUtm(params.centerLat, params.centerLng, params.utmZone);
  const hem = params.utmHemisphere ?? baseUtm.hemisphere;
  let railSeq = 0;

  return params.rows
    .map((r) => computeRailwayPrordrRow(r, params.stationElevationM))
    .sort((a, b) => a.signedDistFromStationM - b.signedDistFromStationM)
    .map((r, idx) => {
      const easting = Number((baseUtm.easting + r.signedDistFromStationM).toFixed(3));
      const northing = Number(baseUtm.northing.toFixed(3));
      const ll = utmToLatLng(easting, northing, params.utmZone, hem);
      const role = r.role ?? inferRailwayRoleFromLabel(r.targetCode);
      const railNumber = role === 'TRILHO' ? (railSeq += 1) : undefined;
      return {
        id: `rw-prordr-pt-${r.id}`,
        role,
        order: idx + 1,
        label: r.targetCode.trim() || `Visada ${idx + 1}`,
        railNumber,
        lat: Number(ll.lat.toFixed(7)),
        lng: Number(ll.lng.toFixed(7)),
        easting,
        northing,
        elevationM: r.elevationM,
        distFromStartM: r.signedDistFromStationM,
        lowestCableHeightM: r.lowestCableHeightM,
        captureSource: 'TOTAL_STATION_PRORDR',
        prordrRowId: r.id,
      };
    });
}

export interface RailwayRailEvaluation {
  point: RailwayProfilePoint;
  railIndex: number;
  cableElevM: number;
  clearanceM: number;
  isCompliant: boolean;
}

export interface RailwayProfileMetrics {
  orderedPoints: RailwayProfilePoint[];
  rails: RailwayRailEvaluation[];
  supportStart: RailwayProfilePoint | null;
  supportEnd: RailwayProfilePoint | null;
  totalSpanWidthM: number;
  minRailClearanceM: number;
  criticalRailLabel: string;
  minRequiredRailClearanceM: number;
  isCompliant: boolean;
  cableElevAtDist: (distM: number) => number;
}

export function computeRailwayProfileMetrics(
  points: RailwayProfilePoint[],
  cableSagM: number,
  minRequiredRailClearanceM: number,
): RailwayProfileMetrics {
  const orderedRaw = [...points].sort((a, b) => a.order - b.order);
  if (orderedRaw.length === 0) {
    return {
      orderedPoints: [],
      rails: [],
      supportStart: null,
      supportEnd: null,
      totalSpanWidthM: 0,
      minRailClearanceM: 0,
      criticalRailLabel: '-',
      minRequiredRailClearanceM,
      isCompliant: false,
      cableElevAtDist: () => 0,
    };
  }

  const hasUtmSpread =
    orderedRaw.length >= 2 &&
    utmDistanceM(orderedRaw[0], orderedRaw[orderedRaw.length - 1]) > 0.3;
  const allGps = orderedRaw.every((p) => p.captureSource === 'GPS_RTK');
  const allDistZero = orderedRaw.every(
    (p) => Math.abs(Number(p.distFromStartM) || 0) < 0.001,
  );
  const useUtmAccum = hasUtmSpread && (allGps || allDistZero);

  let accum = 0;
  let railSeq = 0;
  const orderedPoints = orderedRaw
    .map((pt, idx) => {
      if (idx > 0 && useUtmAccum) {
        accum += utmDistanceM(orderedRaw[idx - 1], pt);
      }
      return {
        ...pt,
        distFromStartM: useUtmAccum
          ? Number(accum.toFixed(2))
          : Number((Number(pt.distFromStartM) || 0).toFixed(2)),
      };
    })
    .sort((a, b) => a.distFromStartM - b.distFromStartM)
    .map((pt, idx) => ({
      ...pt,
      order: idx + 1,
      railNumber: pt.role === 'TRILHO' ? (railSeq += 1) : undefined,
    }));

  const poleCandidates = orderedPoints.filter(
    (p) =>
      p.role === 'POSTE_LADO_1' ||
      p.role === 'POSTE_LADO_2' ||
      typeof p.lowestCableHeightM === 'number',
  );
  const supportStart = poleCandidates[0] ?? orderedPoints[0];
  const supportEnd =
    poleCandidates.length >= 2
      ? poleCandidates[poleCandidates.length - 1]
      : orderedPoints[orderedPoints.length - 1];

  const h1 =
    typeof supportStart.lowestCableHeightM === 'number'
      ? supportStart.lowestCableHeightM
      : 11.5;
  const h2 =
    typeof supportEnd.lowestCableHeightM === 'number'
      ? supportEnd.lowestCableHeightM
      : h1;
  const z1 = supportStart.elevationM + h1;
  const z2 = supportEnd.elevationM + h2;
  const sag = Math.max(0, Number(cableSagM) || 0);

  const cableElevAtDist = (distM: number): number => {
    if (supportStart.id === supportEnd.id) {
      return Number((z1 - sag).toFixed(2));
    }
    const spanD = Math.max(0.1, supportEnd.distFromStartM - supportStart.distFromStartM);
    const tRaw = (distM - supportStart.distFromStartM) / spanD;
    const t = Math.max(0, Math.min(1, tRaw));
    const linZ = z1 + t * (z2 - z1);
    const sagAtT = sag * (4 * t * (1 - t));
    return Number((linZ - sagAtT).toFixed(2));
  };

  const railPts = orderedPoints.filter((p) => p.role === 'TRILHO');
  const rails: RailwayRailEvaluation[] = railPts.map((pt, idx) => {
    const cableElevM = cableElevAtDist(pt.distFromStartM);
    const clearanceM = Number((cableElevM - pt.elevationM).toFixed(2));
    return {
      point: pt,
      railIndex: idx + 1,
      cableElevM,
      clearanceM,
      isCompliant: clearanceM >= minRequiredRailClearanceM,
    };
  });

  let minRailClearanceM = 0;
  let criticalRailLabel = '-';
  let isCompliant = false;

  if (rails.length > 0) {
    let critical = rails[0];
    for (const r of rails) {
      if (r.clearanceM < critical.clearanceM) critical = r;
    }
    minRailClearanceM = critical.clearanceM;
    criticalRailLabel = critical.point.label;
    isCompliant = critical.isCompliant;
  } else {
    const midPt = orderedPoints[Math.floor(orderedPoints.length / 2)];
    minRailClearanceM = Number(
      (cableElevAtDist(midPt.distFromStartM) - midPt.elevationM).toFixed(2),
    );
    criticalRailLabel = midPt.label;
    isCompliant = minRailClearanceM >= minRequiredRailClearanceM;
  }

  const totalSpanWidthM = Number(
    (
      orderedPoints[orderedPoints.length - 1].distFromStartM -
      orderedPoints[0].distFromStartM
    ).toFixed(2),
  );

  return {
    orderedPoints,
    rails,
    supportStart,
    supportEnd,
    totalSpanWidthM,
    minRailClearanceM,
    criticalRailLabel,
    minRequiredRailClearanceM,
    isCompliant,
    cableElevAtDist,
  };
}

function drawRailwayHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
): number {
  const pageW = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 22, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(250, 204, 21);
  drawFittedSingleLineText(doc, title, 12, 9.5, pageW - 24, 11.5, 8.0);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(226, 232, 240);
  drawFittedSingleLineText(doc, subtitle, 12, 16.5, pageW - 24, 7.6, 5.8);
  return 27;
}

export function generateRailwayCrossingPdfBlob(
  project: Project,
  record: RailwayCrossingRecord,
  allPoints: SurveyPoint[],
  weather?: WeatherSnapshot,
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const profiles = record.profiles.length > 0 ? record.profiles : [];
  const titleBase = `RELATÓRIO TÉCNICO DE TRAVESSIA DE FERROVIA — ${record.railwayName}`;
  const subtitle = `Serviço: ${project.name} | Concessionária: ${record.concessionaire || '-'} | Km: ${record.kmLocation || '-'} | Faixa: ${record.domainStripWidthM}m | ${formatWeatherReportSummary(project, weather)}`;

  if (profiles.length === 0) {
    const startY = drawRailwayHeader(doc, titleBase, subtitle);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Nenhum perfil transversal cadastrado neste registro.', 14, startY + 10);
    drawPageFooterLine(
      doc,
      `Havoc Topografia • Ferrovia (${record.railwayName})`,
      'Pág. 1/1',
      { left: 12, right: 12 },
    );
    return doc.output('blob');
  }

  let lastHeaderPage = 1;
  profiles.forEach((prof, pIdx) => {
    if (pIdx > 0) {
      doc.addPage();
      lastHeaderPage = doc.getNumberOfPages();
    }
    const title = `${titleBase} • ${prof.name} (${pIdx + 1}/${profiles.length})`;
    const startY = drawRailwayHeader(doc, title, subtitle);
    const linkedPoles = allPoints.filter((pt) => prof.polePointIds.includes(pt.id));
    const poleCodesText = linkedPoles.map((pt) => pt.code).join(', ') || '-';

    const metrics = computeRailwayProfileMetrics(
      prof.points,
      prof.cableSagM,
      prof.minRequiredRailClearanceM,
    );

    autoTable(doc, {
      startY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [
        [
          'Perfil',
          'Postes Selecionados',
          'Trilhos',
          'Modo de Coleta',
          'Folga Mín. s/ Trilho',
          'Mín. Normativo',
          'Parecer Técnico',
        ],
      ],
      body: [
        [
          prof.name,
          poleCodesText,
          String(metrics.rails.length),
          prof.inputMode === 'TOTAL_STATION_PRORDR'
            ? 'Estação Total (PRORDR)'
            : prof.inputMode === 'GPS_RTK'
              ? 'GPS/RTK'
              : 'Manual',
          `${metrics.minRailClearanceM.toFixed(2)} m`,
          `${metrics.minRequiredRailClearanceM.toFixed(2)} m`,
          metrics.isCompliant ? 'CONFORME' : 'CORRIGIR',
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [30, 41, 59], fontSize: 7.4, overflow: 'linebreak' },
      styles: { fontSize: 7.2, overflow: 'linebreak' },
      didDrawPage: (data) => {
        if (data.pageNumber > lastHeaderPage) {
          lastHeaderPage = data.pageNumber;
          drawRailwayHeader(doc, title, subtitle);
        }
      },
    });

    // Gráfico Vetorial do Perfil Transversal (Terreno, Trilhos 1..N, Postes e Cabo)
    let curY = getLastAutoTableY(doc, startY + 20) + 4;
    const boxX = 12;
    const boxW = 273;
    const boxH = 62;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(148, 163, 184);
    doc.rect(boxX, curY, boxW, boxH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    drawFittedSingleLineText(
      doc,
      `PERFIL TRANSVERSAL — ${prof.name} (${metrics.rails.length} TRILHO(S) • ${metrics.orderedPoints.length} PONTO(S))`,
      boxX + 4,
      curY + 5.5,
      180,
      7.4,
      5.2,
    );
    doc.setTextColor(
      metrics.isCompliant ? 22 : 220,
      metrics.isCompliant ? 163 : 38,
      metrics.isCompliant ? 74 : 38,
    );
    drawFittedSingleLineText(
      doc,
      `ΔV Mín. s/ Trilho: ${metrics.minRailClearanceM.toFixed(2)} m (Exig. ${metrics.minRequiredRailClearanceM.toFixed(2)} m) • ${metrics.isCompliant ? 'CONFORME' : 'CORRIGIR'}`,
      boxX + boxW - 4,
      curY + 5.5,
      86,
      7.0,
      5.0,
      'right',
    );

    if (metrics.orderedPoints.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(100, 116, 139);
      doc.text(
        'Nenhum ponto mantido neste perfil.',
        boxX + boxW / 2,
        curY + boxH / 2 + 2,
        { align: 'center' },
      );
    } else {
      const pts = metrics.orderedPoints;
      const minD = pts[0].distFromStartM;
      const maxD = pts[pts.length - 1].distFromStartM;
      const spanD = Math.max(0.1, maxD - minD);
      const plotLeft = boxX + 18;
      const plotRight = boxX + boxW - 18;
      const plotTop = curY + 13;
      const plotBottom = curY + boxH - 13;

      const allZValues = pts.map((p) => p.elevationM);
      if (metrics.supportStart && metrics.supportEnd) {
        allZValues.push(
          metrics.cableElevAtDist(metrics.supportStart.distFromStartM),
          metrics.cableElevAtDist(metrics.supportEnd.distFromStartM),
          metrics.cableElevAtDist(
            (metrics.supportStart.distFromStartM + metrics.supportEnd.distFromStartM) / 2,
          ),
        );
      }
      const minZ = Math.min(...allZValues) - 1.5;
      const maxZ = Math.max(...allZValues) + 2.0;
      const spanZ = Math.max(1.0, maxZ - minZ);

      const toX = (d: number) =>
        pts.length === 1 || Math.abs(maxD - minD) < 0.01
          ? boxX + boxW / 2
          : plotLeft + ((d - minD) / spanD) * (plotRight - plotLeft);
      const toY = (z: number) =>
        plotBottom - ((z - minZ) / spanZ) * (plotBottom - plotTop);

      // Linha de terreno
      doc.setDrawColor(71, 85, 105);
      doc.setLineWidth(0.75);
      for (let i = 1; i < pts.length; i += 1) {
        doc.line(
          toX(pts[i - 1].distFromStartM),
          toY(pts[i - 1].elevationM),
          toX(pts[i].distFromStartM),
          toY(pts[i].elevationM),
        );
      }

      // Cabo aéreo (catenária parabólica) entre postes suportes
      if (
        metrics.supportStart &&
        metrics.supportEnd &&
        metrics.supportStart.id !== metrics.supportEnd.id
      ) {
        doc.setDrawColor(37, 99, 235);
        doc.setLineWidth(0.75);
        const steps = 20;
        const dA = metrics.supportStart.distFromStartM;
        const dB = metrics.supportEnd.distFromStartM;
        for (let s = 1; s <= steps; s += 1) {
          const d0 = dA + ((s - 1) / steps) * (dB - dA);
          const d1 = dA + (s / steps) * (dB - dA);
          doc.line(
            toX(d0),
            toY(metrics.cableElevAtDist(d0)),
            toX(d1),
            toY(metrics.cableElevAtDist(d1)),
          );
        }
      }

      // Postes verticais e pontos
      pts.forEach((p) => {
        const px = toX(p.distFromStartM);
        const py = toY(p.elevationM);
        if (
          p.role === 'POSTE_LADO_1' ||
          p.role === 'POSTE_LADO_2' ||
          typeof p.lowestCableHeightM === 'number'
        ) {
          const topY = toY(metrics.cableElevAtDist(p.distFromStartM));
          doc.setDrawColor(15, 23, 42);
          doc.setLineWidth(0.95);
          doc.line(px, py, px, topY);
          doc.setFillColor(15, 23, 42);
          doc.circle(px, py, 1.3, 'F');
        } else if (p.role === 'TRILHO') {
          // Desenho destacado do Trilho + seta ΔV até o cabo
          const topY = toY(metrics.cableElevAtDist(p.distFromStartM));
          const clr = Number(
            (metrics.cableElevAtDist(p.distFromStartM) - p.elevationM).toFixed(2),
          );
          const ok = clr >= metrics.minRequiredRailClearanceM;
          doc.setDrawColor(ok ? 22 : 220, ok ? 163 : 38, ok ? 74 : 38);
          doc.setLineWidth(0.5);
          doc.line(px, py, px, topY);

          // Símbolo de Trilho (retângulo + base)
          doc.setFillColor(180, 83, 9);
          doc.rect(px - 1.6, py - 2.6, 3.2, 2.6, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(4.9);
          doc.setTextColor(ok ? 22 : 220, ok ? 163 : 38, ok ? 74 : 38);
          doc.text(`ΔV ${clr.toFixed(2)}m`, px, (py + topY) / 2, { align: 'center' });
        } else {
          doc.setFillColor(100, 116, 139);
          doc.circle(px, py, 1.1, 'F');
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.6);
        doc.setTextColor(51, 65, 85);
        const shortLbl = p.label.length > 13 ? `${p.label.slice(0, 11)}…` : p.label;
        doc.text(shortLbl, px, plotBottom + 4.2, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(4.3);
        doc.text(`${p.distFromStartM.toFixed(1)}m • Z:${p.elevationM.toFixed(1)}`, px, plotBottom + 7.6, {
          align: 'center',
        });
      });
    }
    curY += boxH + 4;

    // Tabela dinâmica de Pontos / Trilhos da Seção
    if (metrics.orderedPoints.length > 0) {
      autoTable(doc, {
        startY: curY,
        margin: { top: startY, bottom: 16, left: 12, right: 12 },
        rowPageBreak: 'avoid',
        head: [['#', 'Seção / Ponto', 'Tipo', 'Fonte', 'Dist. (m)', 'Cota Z (m)', 'Cabo Inf. (m)', 'Folga s/ Trilho (m)']],
        body: metrics.orderedPoints.map((p, idx) => {
          const railEval = metrics.rails.find((r) => r.point.id === p.id);
          return [
            String(idx + 1),
            p.label,
            RAILWAY_ROLE_LABELS[p.role] ?? p.role,
            p.captureSource === 'TOTAL_STATION_PRORDR'
              ? 'Est. Total'
              : p.captureSource === 'GPS_RTK'
                ? 'GPS/RTK'
                : 'Manual',
            p.distFromStartM.toFixed(2),
            p.elevationM.toFixed(2),
            typeof p.lowestCableHeightM === 'number'
              ? p.lowestCableHeightM.toFixed(2)
              : '-',
            railEval ? `${railEval.clearanceM.toFixed(2)} (${railEval.isCompliant ? 'OK' : 'CORRIGIR'})` : '-',
          ];
        }),
        theme: 'striped',
        headStyles: { fillColor: [14, 116, 144], fontSize: 6.9, overflow: 'linebreak' },
        styles: { fontSize: 6.7, overflow: 'linebreak' },
        didDrawPage: (data) => {
          if (data.pageNumber > lastHeaderPage) {
            lastHeaderPage = data.pageNumber;
            drawRailwayHeader(doc, title, subtitle);
          }
        },
      });
      curY = getLastAutoTableY(doc, curY + 20) + 4;
    }

    // Tabela PRORDR completa quando ativo
    if (
      prof.inputMode === 'TOTAL_STATION_PRORDR' &&
      prof.prordrRows &&
      prof.prordrRows.length > 0
    ) {
      autoTable(doc, {
        startY: curY,
        margin: { top: startY, bottom: 16, left: 12, right: 12 },
        rowPageBreak: 'avoid',
        head: [['Estação', 'HI (m)', 'Visado', 'Tipo', 'Hz (DM)', 'Z (DM)', 'FS (m)', 'FM (m)', 'FI (m)', 'Dist. (m)', 'ΔZ (m)', 'Cota Z (m)']],
        body: prof.prordrRows.map((r) => [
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
        headStyles: { fillColor: [15, 23, 42], textColor: [250, 204, 21], fontSize: 6.4 },
        styles: { fontSize: 6.1, cellPadding: 1.1 },
        didDrawPage: (data) => {
          if (data.pageNumber > lastHeaderPage) {
            lastHeaderPage = data.pageNumber;
            drawRailwayHeader(doc, title, subtitle);
          }
        },
      });
      curY = getLastAutoTableY(doc, curY + 20) + 4;
    }

    // Postes vinculados
    if (linkedPoles.length > 0) {
      autoTable(doc, {
        startY: curY,
        margin: { top: startY, bottom: 16, left: 12, right: 12 },
        rowPageBreak: 'avoid',
        head: [['Poste', 'Estrutura', 'Altura/Esforço', 'Este (E)', 'Norte (N)', 'Cota Z']],
        body: linkedPoles.map((pt) => [
          pt.code,
          [formatPointMtStructureLabel(pt), formatPointBtStructureLabel(pt)].filter(Boolean).join(' / ') || '—',
          `${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'}`,
          pt.easting.toFixed(2),
          pt.northing.toFixed(2),
          `${pt.elevation.toFixed(2)} m`,
        ]),
        theme: 'striped',
        headStyles: { fillColor: [180, 83, 9], fontSize: 7.0, overflow: 'linebreak' },
        styles: { fontSize: 6.8, overflow: 'linebreak' },
        didDrawPage: (data) => {
          if (data.pageNumber > lastHeaderPage) {
            lastHeaderPage = data.pageNumber;
            drawRailwayHeader(doc, title, subtitle);
          }
        },
      });
    }
  });

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    drawPageFooterLine(
      doc,
      `Havoc Topografia • Travessia de Ferrovia (${record.railwayName})`,
      `Pág. ${i}/${totalPages}`,
      { left: 12, right: 12 },
    );
  }

  return doc.output('blob');
}
