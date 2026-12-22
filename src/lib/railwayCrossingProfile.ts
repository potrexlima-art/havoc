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
  const safeStElev = Number(stationElevationM) || 0;
  const parsedZ = parseDmToDeg(row.zenithDms);
  const rawZDeg =
    parsedZ !== null && Number.isFinite(parsedZ) && parsedZ > 0 && parsedZ < 180
      ? parsedZ
      : 90;
  const zDeg = Math.min(179.9, Math.max(0.1, rawZDeg));
  const zRad = (zDeg * Math.PI) / 180;

  const explicitlyZeroStation =
    (row.role === 'POSTE_LADO_1' || row.id === 'rw-prordr-e0-poste1') &&
    (!Number.isFinite(row.horizontalDistM) || row.horizontalDistM === 0) &&
    (!Number.isFinite(row.signedDistFromStationM) || row.signedDistFromStationM === 0);

  let dh = 0;
  if (explicitlyZeroStation) {
    dh = 0;
  } else if (Number.isFinite(row.horizontalDistM) && row.horizontalDistM > 0) {
    dh = Number(Math.abs(row.horizontalDistM).toFixed(2));
  } else if (
    Number.isFinite(row.signedDistFromStationM) &&
    row.signedDistFromStationM !== 0
  ) {
    dh = Number(Math.abs(row.signedDistFromStationM).toFixed(2));
  } else {
    // Fallback retroativo apenas para projetos antigos salvos com estádia FS/FI
    const g = Math.max(0, (Number(row.fsM) || 0) - (Number(row.fiM) || 0));
    dh = Number((100 * g * Math.sin(zRad) * Math.sin(zRad)).toFixed(2));
  }

  const signedDistFromStationM = Number(
    (row.sightKind === 'RE' ? -dh : dh).toFixed(2),
  );
  const hi = Number(row.instrumentHeightM) || 0;
  const fm = Number(row.fmM) || 0;
  const isStationE0 =
    explicitlyZeroStation ||
    (dh < 1e-6 &&
      (row.role === 'POSTE_LADO_1' || row.id === 'rw-prordr-e0-poste1'));
  const cotZ = Math.abs(zDeg - 90) < 1e-6 ? 0 : 1 / Math.tan(zRad);
  const deltaZM = isStationE0
    ? 0
    : Number((Math.abs(dh) * cotZ + hi - fm).toFixed(3));
  const elevationM = Number((safeStElev + deltaZM).toFixed(2));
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
      horizontalDistM: 3.0,
      signedDistFromStationM: -3.0,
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
      horizontalDistM: 9.0,
      signedDistFromStationM: 9.0,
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
      horizontalDistM: 10.6,
      signedDistFromStationM: 10.6,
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
      horizontalDistM: 15.0,
      signedDistFromStationM: 15.0,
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
      horizontalDistM: 24.0,
      signedDistFromStationM: 24.0,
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
      horizontalDistM: 27.0,
      signedDistFromStationM: 27.0,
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
  subtitleLine1: string,
  subtitleLine2: string,
): number {
  const pageW = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 23, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(250, 204, 21);
  drawFittedSingleLineText(doc, title, 12, 8.5, pageW - 24, 11.0, 7.6);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(226, 232, 240);
  drawFittedSingleLineText(doc, subtitleLine1, 12, 14.3, pageW - 24, 7.1, 5.2);
  drawFittedSingleLineText(doc, subtitleLine2, 12, 19.2, pageW - 24, 6.9, 5.0);
  return 26;
}

export function generateRailwayCrossingPdfBlob(
  project: Project,
  record: RailwayCrossingRecord,
  allPoints: SurveyPoint[],
  weather?: WeatherSnapshot,
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const profiles = record.profiles.length > 0 ? record.profiles : [];
  const titleBase = `RELATORIO TECNICO DE TRAVESSIA DE FERROVIA — ${record.railwayName}`;
  const subtitleLine1 = `Servico: ${project.name} | Concessionaria: ${record.concessionaire || '-'} | Km: ${record.kmLocation || '-'} | Faixa: ${record.domainStripWidthM} m`;
  const subtitleLine2 = `Clima: ${formatWeatherReportSummary(project, weather)}`;

  if (profiles.length === 0) {
    const startY = drawRailwayHeader(doc, titleBase, subtitleLine1, subtitleLine2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Nenhum perfil transversal cadastrado neste registro.', 14, startY + 10);
    drawPageFooterLine(
      doc,
      `Havoc Topografia - Ferrovia (${record.railwayName})`,
      'Pag. 1/1',
      { left: 12, right: 12 },
    );
    return doc.output('blob');
  }

  let lastHeaderPage = 1;
  profiles.forEach((rawProf, pIdx) => {
    if (pIdx > 0) {
      doc.addPage();
      lastHeaderPage = doc.getNumberOfPages();
    }
    const prof =
      rawProf.inputMode === 'TOTAL_STATION_PRORDR' && rawProf.prordrRows?.length
        ? (() => {
            const stElev = rawProf.stationElevationM ?? 850;
            const recomputedRows = rawProf.prordrRows.map((r) =>
              computeRailwayPrordrRow(r, stElev),
            );
            return {
              ...rawProf,
              prordrRows: recomputedRows,
              points: buildRailwayProfilePointsFromPrordr({
                rows: recomputedRows,
                stationElevationM: stElev,
                centerLat: project.centerLat,
                centerLng: project.centerLng,
                utmZone: project.utmZone,
                utmHemisphere: project.utmHemisphere,
              }),
            };
          })()
        : rawProf;
    const title = `${titleBase} - ${prof.name} (${pIdx + 1}/${profiles.length})`;
    const startY = drawRailwayHeader(doc, title, subtitleLine1, subtitleLine2);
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
          'Folga Min. s/ Trilho',
          'Min. Normativo',
          'Parecer Tecnico',
        ],
      ],
      body: [
        [
          prof.name,
          poleCodesText,
          String(metrics.rails.length),
          prof.inputMode === 'TOTAL_STATION_PRORDR'
            ? 'Estacao Total (PRORDR)'
            : prof.inputMode === 'GPS_RTK'
              ? 'GPS/RTK'
              : 'Manual',
          prof.terrainOnly ? '—' : `${metrics.minRailClearanceM.toFixed(2)} m`,
          prof.terrainOnly ? '—' : `${metrics.minRequiredRailClearanceM.toFixed(2)} m`,
          prof.terrainOnly ? 'APENAS TERRENO (SEM TRAVESSIA)' : metrics.isCompliant ? 'CONFORME' : 'CORRIGIR',
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [30, 41, 59], fontSize: 7.4, overflow: 'linebreak' },
      styles: { fontSize: 7.2, overflow: 'linebreak' },
      didDrawPage: (data) => {
        if (data.pageNumber > lastHeaderPage) {
          lastHeaderPage = data.pageNumber;
          drawRailwayHeader(doc, title, subtitleLine1, subtitleLine2);
        }
      },
    });

    // Gráfico Vetorial Ilustrado do Perfil Ferroviário (lastro, dormentes, trilhos em aço, eixo, postes e cabo)
    let curY = getLastAutoTableY(doc, startY + 20) + 3.5;
    const boxX = 12;
    const boxW = 273;
    const boxH = 68;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.35);
    doc.rect(boxX, curY, boxW, boxH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    drawFittedSingleLineText(
      doc,
      `PERFIL FERROVIARIO ILUSTRADO — ${prof.name} (${metrics.rails.length} TRILHO(S) | ${metrics.orderedPoints.length} PONTO(S))`,
      boxX + 4,
      curY + 4.8,
      172,
      7.2,
      5.0,
    );
    doc.setTextColor(
      metrics.isCompliant ? 22 : 220,
      metrics.isCompliant ? 163 : 38,
      metrics.isCompliant ? 74 : 38,
    );
    drawFittedSingleLineText(
      doc,
      prof.terrainOnly
        ? 'Apenas Perfil do Terreno (Sem Travessia de Rede)'
        : `dV Min. s/ Trilho: ${metrics.minRailClearanceM.toFixed(2)} m (Exig. ${metrics.minRequiredRailClearanceM.toFixed(2)} m) -> ${metrics.isCompliant ? 'CONFORME' : 'CORRIGIR'}`,
      boxX + boxW - 4,
      curY + 4.8,
      92,
      6.8,
      4.8,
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
      const plotRight = boxX + boxW - 10;
      const plotTop = curY + 11;
      const plotBottom = curY + boxH - 13;
      const plotH = plotBottom - plotTop;
      const terrainBandBottom = plotBottom - 5;
      const terrainBandTop = plotBottom - plotH * 0.44;

      const stationPt =
        pts.find((p) => p.role === 'POSTE_LADO_1') ??
        pts.find((p) => Math.abs(p.distFromStartM) < 0.01) ??
        pts[0];
      const baseElev =
        prof.inputMode === 'TOTAL_STATION_PRORDR'
          ? (prof.stationElevationM ?? stationPt.elevationM)
          : stationPt.elevationM;

      const relZs = pts.map((p) => p.elevationM - baseElev);
      const minRelZ = Math.min(...relZs, 0);
      const maxRelZ = Math.max(...relZs, 0);
      const terrainRange = Math.max(0.01, maxRelZ - minRelZ);
      const terrainExag =
        terrainRange > 0.02 && terrainRange < 2.5
          ? Number(Math.min(3.5, 2.2 / terrainRange).toFixed(1))
          : 1.0;

      const exMinZ = minRelZ * terrainExag;
      const exMaxZ = maxRelZ * terrainExag;
      const exSpan = Math.max(0.5, exMaxZ - exMinZ);
      const groundPad = Math.max(0.15, exSpan * 0.16);

      const toX = (d: number) =>
        pts.length === 1 || Math.abs(maxD - minD) < 0.01
          ? boxX + boxW / 2
          : plotLeft + ((d - minD) / spanD) * (plotRight - plotLeft);
      const toGroundY = (elevM: number) => {
        const rel = (elevM - baseElev) * terrainExag;
        const norm = (rel - (exMinZ - groundPad)) / (exSpan + groundPad * 2);
        return terrainBandBottom - norm * (terrainBandBottom - terrainBandTop);
      };

      // Eixo Y e grade horizontal (dZ relativo a E0 = 0,00 m)
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      for (let g = 0; g <= 3; g += 1) {
        const t = g / 3;
        const gy = terrainBandBottom - t * (terrainBandBottom - terrainBandTop);
        doc.line(plotLeft, gy, plotRight, gy);
        const valRel = (exMinZ - groundPad + t * (exSpan + groundPad * 2)) / terrainExag;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(4.2);
        doc.setTextColor(100, 116, 139);
        doc.text(`${valRel > 0.005 ? '+' : ''}${valRel.toFixed(2)}m`, plotLeft - 1.3, gy + 0.9, {
          align: 'right',
        });
      }
      if (terrainExag > 1.1) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.3);
        doc.setTextColor(14, 116, 144);
        doc.text(`Exag. Vert. ${terrainExag.toFixed(1)}x`, plotRight, plotTop - 1.0, {
          align: 'right',
        });
      }

      // Solo / sub-base preenchido suavemente (bege/cinza claro)
      doc.setFillColor(235, 229, 217);
      for (let i = 0; i < pts.length - 1; i += 1) {
        const x1 = toX(pts[i].distFromStartM);
        const y1 = toGroundY(pts[i].elevationM);
        const x2 = toX(pts[i + 1].distFromStartM);
        const y2 = toGroundY(pts[i + 1].elevationM);
        doc.triangle(x1, y1, x2, y2, x2, plotBottom, 'F');
        doc.triangle(x1, y1, x2, plotBottom, x1, plotBottom, 'F');
      }

      // Linha de terreno
      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.55);
      for (let i = 1; i < pts.length; i += 1) {
        doc.line(
          toX(pts[i - 1].distFromStartM),
          toGroundY(pts[i - 1].elevationM),
          toX(pts[i].distFromStartM),
          toGroundY(pts[i].elevationM),
        );
      }

      // Leito ferroviário ilustrado (lastro de brita + dormentes + eixo)
      const railPts = pts.filter((p) => p.role === 'TRILHO');
      if (railPts.length > 0) {
        const firstRailX = toX(railPts[0].distFromStartM);
        const lastRailX = toX(railPts[railPts.length - 1].distFromStartM);
        const avgRailY =
          railPts.reduce((acc, r) => acc + toGroundY(r.elevationM), 0) / railPts.length;
        const padTop = 6;
        const padBot = 10;
        const ballastTopY = avgRailY + 0.5;
        const ballastBotY = Math.min(plotBottom, avgRailY + 4.4);
        const bTopL = Math.max(plotLeft, firstRailX - padTop);
        const bTopR = Math.min(plotRight, lastRailX + padTop);
        const bBotL = Math.max(plotLeft, firstRailX - padBot);
        const bBotR = Math.min(plotRight, lastRailX + padBot);

        // Trapézio do lastro de brita
        doc.setFillColor(148, 140, 128);
        doc.triangle(bTopL, ballastTopY, bTopR, ballastTopY, bBotR, ballastBotY, 'F');
        doc.triangle(bTopL, ballastTopY, bBotR, ballastBotY, bBotL, ballastBotY, 'F');
        // Pontilhado sutil de brita
        doc.setFillColor(100, 95, 86);
        for (let bx = bTopL + 2; bx < bTopR - 1; bx += 4.2) {
          doc.circle(bx, ballastTopY + 1.6, 0.35, 'F');
          doc.circle(bx + 1.8, Math.min(ballastBotY - 0.6, ballastTopY + 2.9), 0.3, 'F');
        }

        // Eixo da Ferrovia (linha vertical tracejada amarela/laranja)
        const axisRailX = (firstRailX + lastRailX) / 2;
        if (typeof doc.setLineDashPattern === 'function') {
          doc.setLineDashPattern([1.4, 1.1], 0);
        }
        doc.setDrawColor(217, 119, 6);
        doc.setLineWidth(0.5);
        doc.line(axisRailX, plotTop + 2, axisRailX, plotBottom);
        if (typeof doc.setLineDashPattern === 'function') {
          doc.setLineDashPattern([], 0);
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.2);
        doc.setTextColor(180, 83, 9);
        doc.text('EIXO DA FERROVIA', axisRailX, plotTop + 1.5, { align: 'center' });
      }

      // Postes e cabo aéreo com leve flecha parabólica
      const supportPts = pts.filter(
        (p) =>
          p.role === 'POSTE_LADO_1' ||
          p.role === 'POSTE_LADO_2' ||
          typeof p.lowestCableHeightM === 'number',
      );
      const maxCableH = Math.max(
        10,
        ...supportPts.map((p) => p.lowestCableHeightM ?? 11.5),
      );
      const poleTopY = (p: RailwayProfilePoint) => {
        const gy = toGroundY(p.elevationM);
        const hPx = Math.max(
          11,
          Math.min(plotH * 0.5, ((p.lowestCableHeightM ?? 11.5) / maxCableH) * (plotH * 0.45)),
        );
        return Math.max(plotTop + 3.5, gy - hPx);
      };

      const isTerrainOnly = prof.terrainOnly === true;
      const supStart = isTerrainOnly ? undefined : supportPts[0];
      const supEnd = !isTerrainOnly && supportPts.length >= 2 ? supportPts[supportPts.length - 1] : undefined;
      const sagPx = 4.6;
      const cableYAtX = (xVal: number, fallbackP: RailwayProfilePoint) => {
        if (supStart && supEnd && supStart !== supEnd) {
          const xA = toX(supStart.distFromStartM);
          const xB = toX(supEnd.distFromStartM);
          const yA = poleTopY(supStart) + 0.8;
          const yB = poleTopY(supEnd) + 0.8;
          const t = Math.max(0, Math.min(1, (xVal - xA) / Math.max(1, xB - xA)));
          return yA + (yB - yA) * t + 4 * sagPx * t * (1 - t);
        }
        return poleTopY(fallbackP) + 0.8;
      };

      if (supStart && supEnd && supStart !== supEnd) {
        const xA = toX(supStart.distFromStartM);
        const xB = toX(supEnd.distFromStartM);
        const yA = poleTopY(supStart) + 0.8;
        const yB = poleTopY(supEnd) + 0.8;
        doc.setDrawColor(37, 99, 235);
        doc.setLineWidth(0.75);
        const segs = 18;
        for (let s = 0; s < segs; s += 1) {
          const t0 = s / segs;
          const t1 = (s + 1) / segs;
          doc.line(
            xA + (xB - xA) * t0,
            yA + (yB - yA) * t0 + 4 * sagPx * t0 * (1 - t0),
            xA + (xB - xA) * t1,
            yA + (yB - yA) * t1 + 4 * sagPx * t1 * (1 - t1),
          );
        }
      }

      const prordrMap = new Map<string, RailwayPrordrSightRow>();
      if (prof.prordrRows) {
        prof.prordrRows.forEach((r) => prordrMap.set(r.id, r));
      }

      let lastLblX = -999;
      pts.forEach((p, idx) => {
        const px = toX(p.distFromStartM);
        const py = toGroundY(p.elevationM);
        if (
          p.role === 'POSTE_LADO_1' ||
          (!isTerrainOnly && p.role === 'POSTE_LADO_2') ||
          (!isTerrainOnly && typeof p.lowestCableHeightM === 'number')
        ) {
          const topY = poleTopY(p);
          doc.setDrawColor(15, 23, 42);
          doc.setLineWidth(1.1);
          doc.line(px, py, px, topY);
          if (!isTerrainOnly) {
            doc.setLineWidth(0.65);
            doc.line(px - 3, topY + 0.8, px + 3, topY + 0.8);
            doc.setFillColor(37, 99, 235);
            doc.circle(px, topY + 0.8, 0.9, 'F');
          }
        } else if (p.role === 'TRILHO') {
          if (!isTerrainOnly) {
            const topY = cableYAtX(px, p);
            const clr = Number(
              (metrics.cableElevAtDist(p.distFromStartM) - p.elevationM).toFixed(2),
            );
            const ok = clr >= metrics.minRequiredRailClearanceM;
            doc.setDrawColor(ok ? 22 : 220, ok ? 163 : 38, ok ? 74 : 38);
            doc.setLineWidth(0.45);
            doc.line(px, py - 3.0, px, topY);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(4.4);
            doc.setTextColor(ok ? 22 : 220, ok ? 163 : 38, ok ? 74 : 38);
            doc.text(`dV ${clr.toFixed(2)}m`, px, (py - 3.0 + topY) / 2, { align: 'center' });
          }

          // Dormente de madeira/concreto + perfil metálico do trilho em aço (patim/alma/boleto)
          doc.setFillColor(92, 64, 51);
          doc.rect(px - 2.6, py - 0.3, 5.2, 1.3, 'F');
          doc.setFillColor(51, 65, 85);
          doc.rect(px - 1.5, py - 0.9, 3.0, 0.6, 'F'); // patim
          doc.rect(px - 0.45, py - 2.3, 0.9, 1.4, 'F'); // alma
          doc.rect(px - 1.2, py - 3.0, 2.4, 0.75, 'F'); // boleto
        } else {
          doc.setFillColor(71, 85, 105);
          doc.circle(px, py, 1.0, 'F');
        }

        const stagger = Math.abs(px - lastLblX) < 15 ? (idx % 2 === 0 ? 0 : 3.5) : 0;
        lastLblX = px;
        const shortLbl = p.label.length > 12 ? `${p.label.slice(0, 10)}...` : p.label;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.1);
        doc.setTextColor(30, 41, 59);
        doc.text(shortLbl, px, plotBottom + 3.4 + stagger, { align: 'center' });

        const dz = p.elevationM - baseElev;
        const dzStr =
          prof.inputMode === 'TOTAL_STATION_PRORDR'
            ? `${dz >= 0 ? '+' : ''}${dz.toFixed(2)}m`
            : `Z:${p.elevationM.toFixed(1)}`;
        const prRow = p.prordrRowId ? prordrMap.get(p.prordrRowId) : undefined;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(3.7);
        doc.setTextColor(71, 85, 105);
        doc.text(
          `${p.distFromStartM.toFixed(1)}m | ${dzStr}${prRow ? ` Z:${prRow.zenithDms}` : ''}`,
          px,
          plotBottom + 6.3 + stagger,
          { align: 'center' },
        );
      });
    }
    curY += boxH + 4;

    // Tabela dinâmica de Pontos / Trilhos da Seção
    if (metrics.orderedPoints.length > 0) {
      autoTable(doc, {
        startY: curY,
        margin: { top: startY, bottom: 16, left: 12, right: 12 },
        rowPageBreak: 'avoid',
        head: [['#', 'Secao / Ponto', 'Tipo', 'Fonte', 'Dist. (m)', 'Cota Z (m)', 'Cabo Inf. (m)', 'Folga s/ Trilho (m)']],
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
            drawRailwayHeader(doc, title, subtitleLine1, subtitleLine2);
          }
        },
      });
      curY = getLastAutoTableY(doc, curY + 20) + 4;
    }

    // Tabela PRORDR (FM + DH/Dist. direto, ocultando FS/FI)
    if (
      prof.inputMode === 'TOTAL_STATION_PRORDR' &&
      prof.prordrRows &&
      prof.prordrRows.length > 0
    ) {
      autoTable(doc, {
        startY: curY,
        margin: { top: startY, bottom: 16, left: 12, right: 12 },
        rowPageBreak: 'avoid',
        head: [['Estacao', 'HI (m)', 'Visado', 'Tipo', 'Hz (DM)', 'Z (DM)', 'FM (m)', 'DH / Dist. (m)', 'dZ (m)', 'Cota Z (m)']],
        body: prof.prordrRows.map((r) => [
          r.stationCode,
          r.instrumentHeightM.toFixed(3),
          r.targetCode,
          r.sightKind === 'RE' ? 'Re' : 'Vante',
          r.hzDms,
          r.zenithDms,
          r.fmM.toFixed(3),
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
            drawRailwayHeader(doc, title, subtitleLine1, subtitleLine2);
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
        head: [['Poste', 'Estrutura', 'Altura/Esforco', 'Este (E)', 'Norte (N)', 'Cota Z']],
        body: linkedPoles.map((pt) => [
          pt.code,
          [formatPointMtStructureLabel(pt), formatPointBtStructureLabel(pt)].filter(Boolean).join(' / ') || '-',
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
            drawRailwayHeader(doc, title, subtitleLine1, subtitleLine2);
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
      `Havoc Topografia - Travessia de Ferrovia (${record.railwayName})`,
      `Pag. ${i}/${totalPages}`,
      { left: 12, right: 12 },
    );
  }

  return doc.output('blob');
}
