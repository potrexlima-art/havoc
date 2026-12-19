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
  NetworkCrossingLevel,
  NetworkCrossingPhasePoint,
  NetworkCrossingPrordrSightRow,
  NetworkCrossingRecord,
  NetworkCrossingStatus,
  Project,
  SurveyPoint,
  WeatherSnapshot,
} from '../types/models';

export function formatNetworkCrossingStatusLabel(
  status: NetworkCrossingStatus,
): string {
  switch (status) {
    case 'IMPLANTAR':
      return 'Nova / Proposta';
    case 'RETIRAR':
      return 'Retirar';
    default:
      return 'Existente';
  }
}

export function computeMinNetworkCrossingClearanceM(
  upperLevel: NetworkCrossingLevel,
  lowerLevel: NetworkCrossingLevel,
): number {
  if (upperLevel === 'MT' && lowerLevel === 'MT') return 0.8;
  if (upperLevel === 'BT' && lowerLevel === 'BT') return 0.4;
  return 0.6;
}

export function createDefaultNetworkCrossingPhases(params: {
  upperLevel: NetworkCrossingLevel;
  lowerLevel: NetworkCrossingLevel;
  centerLat: number;
  centerLng: number;
  utmZone: number;
  utmHemisphere?: 'S' | 'N';
  baseElevM?: number;
}): NetworkCrossingPhasePoint[] {
  const baseUtm = latLngToUtm(params.centerLat, params.centerLng, params.utmZone);
  const hem = params.utmHemisphere ?? baseUtm.hemisphere;
  const baseZ = Number((params.baseElevM ?? 850).toFixed(2));
  const upperBase = params.upperLevel === 'MT' ? 10.5 : 7.5;
  const lowerBase = params.lowerLevel === 'MT' ? 8.9 : 6.2;

  const specs = [
    { order: 1, label: '1. Fase A / Lateral 1', dist: 0, du: 0.1, dl: 0 },
    { order: 2, label: '2. Fase B / Centro do Vão', dist: 1.2, du: 0, dl: 0 },
    { order: 3, label: '3. Fase C / Lateral 2', dist: 2.4, du: 0.1, dl: 0 },
  ];

  return specs.map((spec) => {
    const easting = Number((baseUtm.easting + spec.dist).toFixed(3));
    const northing = Number(baseUtm.northing.toFixed(3));
    const ll = utmToLatLng(easting, northing, params.utmZone, hem);
    const upperCableHeightM = Number((upperBase + spec.du).toFixed(2));
    const lowerCableHeightM = Number((lowerBase + spec.dl).toFixed(2));
    return {
      id: `nc-phase-${spec.order}`,
      order: spec.order,
      label: spec.label,
      lat: Number(ll.lat.toFixed(7)),
      lng: Number(ll.lng.toFixed(7)),
      easting,
      northing,
      elevationM: baseZ,
      distFromStartM: spec.dist,
      upperCableHeightM,
      lowerCableHeightM,
      verticalClearanceM: Number((upperCableHeightM - lowerCableHeightM).toFixed(2)),
      captureSource: 'MANUAL',
    };
  });
}

export function computeNetworkCrossingPrordrRow(
  row: NetworkCrossingPrordrSightRow,
  stationElevationM: number,
): NetworkCrossingPrordrSightRow {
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

export function createDefaultNetworkCrossingPrordrRows(params: {
  stationCode?: string;
  stationElevationM?: number;
  instrumentHeightM?: number;
  upperLevel?: NetworkCrossingLevel;
  lowerLevel?: NetworkCrossingLevel;
}): NetworkCrossingPrordrSightRow[] {
  const stCode = params.stationCode?.trim() || 'E0';
  const stElev = Number(params.stationElevationM ?? 850);
  const hi = Number(params.instrumentHeightM ?? 1.5);
  const upperH = params.upperLevel === 'BT' ? 7.5 : 10.5;
  const lowerH = params.lowerLevel === 'BT' ? 6.2 : 8.9;
  const baseRows: NetworkCrossingPrordrSightRow[] = [
    {
      id: 'nc-prordr-re-1',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Fase A / Lateral 1 (Ré)',
      sightKind: 'RE',
      hzDms: formatDegToDm(0),
      zenithDms: formatDegToDm(90),
      fsM: 1.52,
      fmM: 1.5,
      fiM: 1.48,
      horizontalDistM: 0,
      signedDistFromStationM: 0,
      deltaZM: 0,
      elevationM: stElev,
      upperCableHeightM: Number((upperH + 0.1).toFixed(2)),
      lowerCableHeightM: lowerH,
    },
    {
      id: 'nc-prordr-centro-2',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Fase B / Centro do Vão',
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
      upperCableHeightM: upperH,
      lowerCableHeightM: lowerH,
    },
    {
      id: 'nc-prordr-vante-3',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Fase C / Lateral 2',
      sightKind: 'VANTE',
      hzDms: formatDegToDm(180),
      zenithDms: formatDegToDm(90),
      fsM: 1.52,
      fmM: 1.5,
      fiM: 1.48,
      horizontalDistM: 0,
      signedDistFromStationM: 0,
      deltaZM: 0,
      elevationM: stElev,
      upperCableHeightM: Number((upperH + 0.1).toFixed(2)),
      lowerCableHeightM: lowerH,
    },
  ];
  return baseRows.map((row) => computeNetworkCrossingPrordrRow(row, stElev));
}

export function buildNetworkCrossingPhasesFromPrordr(params: {
  rows: NetworkCrossingPrordrSightRow[];
  stationElevationM: number;
  centerLat: number;
  centerLng: number;
  utmZone: number;
  utmHemisphere?: 'S' | 'N';
}): NetworkCrossingPhasePoint[] {
  const baseUtm = latLngToUtm(params.centerLat, params.centerLng, params.utmZone);
  const hem = params.utmHemisphere ?? baseUtm.hemisphere;
  return params.rows
    .map((r) => computeNetworkCrossingPrordrRow(r, params.stationElevationM))
    .sort((a, b) => a.signedDistFromStationM - b.signedDistFromStationM)
    .map((r, idx) => {
      const easting = Number((baseUtm.easting + r.signedDistFromStationM).toFixed(3));
      const northing = Number(baseUtm.northing.toFixed(3));
      const ll = utmToLatLng(easting, northing, params.utmZone, hem);
      const upperH = Number(r.upperCableHeightM) || 0;
      const lowerH = Number(r.lowerCableHeightM) || 0;
      return {
        id: `nc-prordr-phase-${r.id}`,
        order: idx + 1,
        label: r.targetCode.trim() || `Visada ${idx + 1}`,
        lat: Number(ll.lat.toFixed(7)),
        lng: Number(ll.lng.toFixed(7)),
        easting,
        northing,
        elevationM: r.elevationM,
        distFromStartM: r.signedDistFromStationM,
        upperCableHeightM: upperH,
        lowerCableHeightM: lowerH,
        verticalClearanceM: Number((upperH - lowerH).toFixed(2)),
        captureSource: 'TOTAL_STATION_PRORDR',
        prordrRowId: r.id,
      };
    });
}

export interface NetworkCrossingMetrics {
  orderedPhases: NetworkCrossingPhasePoint[];
  minActualClearanceM: number;
  criticalPhaseLabel: string;
  minRequiredClearanceM: number;
  isCompliant: boolean;
}

export function computeNetworkCrossingMetrics(
  phases: NetworkCrossingPhasePoint[],
  upperLevel: NetworkCrossingLevel,
  lowerLevel: NetworkCrossingLevel,
): NetworkCrossingMetrics {
  const minRequiredClearanceM = computeMinNetworkCrossingClearanceM(
    upperLevel,
    lowerLevel,
  );
  const orderedRaw = [...phases].sort((a, b) => a.order - b.order);
  if (orderedRaw.length === 0) {
    return {
      orderedPhases: [],
      minActualClearanceM: 0,
      criticalPhaseLabel: '-',
      minRequiredClearanceM,
      isCompliant: false,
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
  const orderedPhases = orderedRaw.map((pt, idx) => {
    if (idx > 0 && useUtmAccum) {
      accum += utmDistanceM(orderedRaw[idx - 1], pt);
    }
    const upper = Number(pt.upperCableHeightM) || 0;
    const lower = Number(pt.lowerCableHeightM) || 0;
    return {
      ...pt,
      distFromStartM: useUtmAccum
        ? Number(accum.toFixed(2))
        : Number((Number(pt.distFromStartM) || 0).toFixed(2)),
      verticalClearanceM: Number((upper - lower).toFixed(2)),
    };
  });

  let critical = orderedPhases[0];
  for (const ph of orderedPhases) {
    if (ph.verticalClearanceM < critical.verticalClearanceM) {
      critical = ph;
    }
  }

  return {
    orderedPhases,
    minActualClearanceM: critical.verticalClearanceM,
    criticalPhaseLabel: critical.label,
    minRequiredClearanceM,
    isCompliant: critical.verticalClearanceM >= minRequiredClearanceM,
  };
}

export interface NetworkCrossingFlyTapMarker {
  recordId: string;
  easting: number;
  northing: number;
  levelLabel: 'MT' | 'BT' | 'MT × BT';
  status: NetworkCrossingStatus;
  statusLabel: string;
  defaultLabel: string;
}

function segmentIntersection2D(
  a1: { easting: number; northing: number },
  a2: { easting: number; northing: number },
  b1: { easting: number; northing: number },
  b2: { easting: number; northing: number },
): { easting: number; northing: number } | null {
  const dx1 = a2.easting - a1.easting;
  const dy1 = a2.northing - a1.northing;
  const dx2 = b2.easting - b1.easting;
  const dy2 = b2.northing - b1.northing;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b1.easting - a1.easting) * dy2 - (b1.northing - a1.northing) * dx2) / denom;
  const u = ((b1.easting - a1.easting) * dy1 - (b1.northing - a1.northing) * dx1) / denom;
  if (t >= -0.05 && t <= 1.05 && u >= -0.05 && u <= 1.05) {
    return {
      easting: Number((a1.easting + t * dx1).toFixed(3)),
      northing: Number((a1.northing + t * dy1).toFixed(3)),
    };
  }
  return null;
}

export function resolveNetworkCrossingFlyTapMarker(
  record: NetworkCrossingRecord,
  points: SurveyPoint[],
): NetworkCrossingFlyTapMarker | null {
  if (!record.hasFlyTap) return null;
  const uO = points.find((p) => p.id === record.upperOriginPointId);
  const uD = points.find((p) => p.id === record.upperDestinationPointId);
  const lO = points.find((p) => p.id === record.lowerOriginPointId);
  const lD = points.find((p) => p.id === record.lowerDestinationPointId);

  let pos: { easting: number; northing: number } | null = null;
  if (uO && uD && lO && lD) {
    pos = segmentIntersection2D(uO, uD, lO, lD);
    if (!pos) {
      pos = {
        easting: Number(((uO.easting + uD.easting + lO.easting + lD.easting) / 4).toFixed(3)),
        northing: Number(((uO.northing + uD.northing + lO.northing + lD.northing) / 4).toFixed(3)),
      };
    }
  } else if (uO && uD) {
    pos = {
      easting: Number(((uO.easting + uD.easting) / 2).toFixed(3)),
      northing: Number(((uO.northing + uD.northing) / 2).toFixed(3)),
    };
  } else if (lO && lD) {
    pos = {
      easting: Number(((lO.easting + lD.easting) / 2).toFixed(3)),
      northing: Number(((lO.northing + lD.northing) / 2).toFixed(3)),
    };
  } else if (record.phases.length > 0) {
    const mid = record.phases[Math.floor(record.phases.length / 2)];
    if (mid.easting || mid.northing) {
      pos = { easting: mid.easting, northing: mid.northing };
    }
  }
  if (!pos) return null;

  const levelLabel: 'MT' | 'BT' | 'MT × BT' =
    record.upperNetworkLevel === record.lowerNetworkLevel
      ? record.upperNetworkLevel
      : 'MT × BT';
  const status: NetworkCrossingStatus =
    record.upperNetworkStatus === 'IMPLANTAR' || record.lowerNetworkStatus === 'IMPLANTAR'
      ? 'IMPLANTAR'
      : record.upperNetworkStatus === 'RETIRAR' || record.lowerNetworkStatus === 'RETIRAR'
        ? 'RETIRAR'
        : 'EXISTENTE';
  const statusLabel = formatNetworkCrossingStatusLabel(status);
  const shortStatus =
    status === 'IMPLANTAR' ? 'Nova' : status === 'RETIRAR' ? 'Ret.' : 'Exist.';

  return {
    recordId: record.id,
    easting: pos.easting,
    northing: pos.northing,
    levelLabel,
    status,
    statusLabel,
    defaultLabel: `FT ${levelLabel} ${shortStatus}`,
  };
}

export function resolveNormalizedCrossingTitle(
  record: Pick<NetworkCrossingRecord, 'title' | 'upperNetworkLevel' | 'lowerNetworkLevel'>,
): string {
  const realPair = `${record.upperNetworkLevel} × ${record.lowerNetworkLevel}`;
  const raw = (record.title || '').trim();
  if (!raw) return `Travessia ${realPair}`;
  return raw.replace(
    /Travessia\s+(MT|BT)\s*[×xX]\s*(MT|BT)/i,
    `Travessia ${realPair}`,
  );
}

function drawCrossingHeader(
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

export function generateNetworkCrossingPdfBlob(
  project: Project,
  record: NetworkCrossingRecord,
  points: SurveyPoint[],
  weather?: WeatherSnapshot,
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const upperOrigin = points.find((p) => p.id === record.upperOriginPointId);
  const upperDest = points.find((p) => p.id === record.upperDestinationPointId);
  const lowerOrigin = points.find((p) => p.id === record.lowerOriginPointId);
  const lowerDest = points.find((p) => p.id === record.lowerDestinationPointId);

  const upperSpanText = `${upperOrigin?.code ?? '-'} → ${upperDest?.code ?? '-'}`;
  const lowerSpanText = `${lowerOrigin?.code ?? '-'} → ${lowerDest?.code ?? '-'}`;
  const flyTapLabel = record.hasFlyTap
    ? 'COM FLY-TAP (DERIVAÇÃO NO VÃO)'
    : 'SEM FLY-TAP (APENAS CRUZAMENTO)';

  const metrics = computeNetworkCrossingMetrics(
    record.phases ?? [],
    record.upperNetworkLevel,
    record.lowerNetworkLevel,
  );
  const minActual =
    metrics.orderedPhases.length > 0
      ? metrics.minActualClearanceM
      : record.actualClearanceM;
  const compliant =
    metrics.orderedPhases.length > 0 ? metrics.isCompliant : record.isCompliant;

  const realPair = `${record.upperNetworkLevel} × ${record.lowerNetworkLevel}`;
  const displayTitle = resolveNormalizedCrossingTitle(record);
  const netBothLabel =
    record.upperNetworkLevel === record.lowerNetworkLevel
      ? `${record.upperNetworkLevel} (${realPair})`
      : 'MT × BT (Ambos)';
  const combinedStatusLabel =
    record.upperNetworkStatus === record.lowerNetworkStatus
      ? formatNetworkCrossingStatusLabel(record.upperNetworkStatus)
      : `Sup: ${formatNetworkCrossingStatusLabel(record.upperNetworkStatus)} | Inf: ${formatNetworkCrossingStatusLabel(record.lowerNetworkStatus)}`;

  const title = `RELATÓRIO TÉCNICO DE TRAVESSIA ${realPair} — ${displayTitle}`;
  const subtitle = `Serviço: ${project.name} | Rede: ${netBothLabel} | ${flyTapLabel} | Status: ${combinedStatusLabel} | Ângulo: ${record.crossingAngleDeg}° | ${formatWeatherReportSummary(project, weather)}`;
  const startY = drawCrossingHeader(doc, title, subtitle);
  let lastHeaderPage = 1;

  // Faixa destacada de identificação (Fly-Tap • MT/BT/Ambos • Status)
  const ftRgb: [number, number, number] =
    record.upperNetworkStatus === 'IMPLANTAR' || record.lowerNetworkStatus === 'IMPLANTAR'
      ? [239, 68, 68]
      : record.upperNetworkStatus === 'RETIRAR' || record.lowerNetworkStatus === 'RETIRAR'
        ? [22, 163, 74]
        : [15, 23, 42];
  doc.setFillColor(record.hasFlyTap ? 245 : 241, record.hasFlyTap ? 243 : 245, record.hasFlyTap ? 255 : 249);
  doc.setDrawColor(record.hasFlyTap ? 124 : 148, record.hasFlyTap ? 58 : 163, record.hasFlyTap ? 237 : 184);
  doc.setLineWidth(0.35);
  doc.roundedRect(12, startY - 2, 273, 7.2, 1.0, 1.0, 'FD');
  if (record.hasFlyTap) {
    doc.setFillColor(...ftRgb);
    doc.circle(16.2, startY + 1.6, 1.4, 'F');
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `MODO: ${flyTapLabel}   •   REDE: ${netBothLabel}   •   STATUS: ${combinedStatusLabel}`,
    record.hasFlyTap ? 19.5 : 15.5,
    startY + 2.7,
  );

  autoTable(doc, {
    startY: startY + 7.2,
    margin: { top: startY, bottom: 16, left: 12, right: 12 },
    rowPageBreak: 'avoid',
    head: [
      [
        'Rede',
        'Nível',
        'Status',
        'Poste Origem → Destino',
        'Vão (m)',
        'Fly-Tap',
        'Folga Mín. ΔV',
        'Mín. Norm.',
        'Parecer',
      ],
    ],
    body: [
      [
        'Rede Superior',
        record.upperNetworkLevel,
        formatNetworkCrossingStatusLabel(record.upperNetworkStatus),
        upperSpanText,
        upperOrigin && upperDest
          ? utmDistanceM(upperOrigin, upperDest).toFixed(2)
          : '-',
        record.hasFlyTap ? 'Sim' : 'Não',
        `${minActual.toFixed(2)} m`,
        `${metrics.minRequiredClearanceM.toFixed(2)} m`,
        compliant ? 'CONFORME' : 'CORRIGIR',
      ],
      [
        'Rede Inferior',
        record.lowerNetworkLevel,
        formatNetworkCrossingStatusLabel(record.lowerNetworkStatus),
        lowerSpanText,
        lowerOrigin && lowerDest
          ? utmDistanceM(lowerOrigin, lowerDest).toFixed(2)
          : '-',
        record.hasFlyTap ? 'Derivação no vão' : 'Apenas cruzamento',
        `${minActual.toFixed(2)} m`,
        `${metrics.minRequiredClearanceM.toFixed(2)} m`,
        compliant ? 'CONFORME' : 'CORRIGIR',
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], fontSize: 7.4, overflow: 'linebreak' },
    styles: { fontSize: 7.2, overflow: 'linebreak' },
    didDrawPage: (data) => {
      if (data.pageNumber > lastHeaderPage) {
        lastHeaderPage = data.pageNumber;
        drawCrossingHeader(doc, title, subtitle);
      }
    },
  });

  // Painel gráfico duplo: Mini-Croqui de Localização (esquerda) + Perfil com Postes & ΔV (direita)
  let curY = getLastAutoTableY(doc, startY + 32) + 4;
  const boxH = 62;

  // --- Esquerda: Mini-Croqui / Esquema de Localização (106mm x 62mm) ---
  const mapX = 12;
  const mapW = 106;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.rect(mapX, curY, mapW, boxH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLineText(
    doc,
    `MINI-CROQUI — ${record.hasFlyTap ? 'FLY-TAP' : 'CRUZAMENTO'} (${realPair})`,
    mapX + 3,
    curY + 5,
    mapW - 6,
    6.8,
    4.8,
  );

  const mCx = mapX + mapW / 2;
  const mCy = curY + 32;
  const crossRad =
    ((90 - Math.max(15, Math.min(90, Number(record.crossingAngleDeg) || 90))) * Math.PI) /
    180;
  const halfSpan = 36;
  const supCol: [number, number, number] =
    record.upperNetworkStatus === 'IMPLANTAR'
      ? [239, 68, 68]
      : record.upperNetworkStatus === 'RETIRAR'
        ? [22, 163, 74]
        : [15, 23, 42];
  const infCol: [number, number, number] =
    record.lowerNetworkStatus === 'IMPLANTAR'
      ? [239, 68, 68]
      : record.lowerNetworkStatus === 'RETIRAR'
        ? [22, 163, 74]
        : [37, 99, 235];

  // Vão Superior horizontal
  doc.setDrawColor(...supCol);
  doc.setLineWidth(0.85);
  doc.line(mCx - halfSpan, mCy, mCx + halfSpan, mCy);
  doc.setFillColor(255, 255, 255);
  doc.circle(mCx - halfSpan, mCy, 1.8, 'FD');
  doc.circle(mCx + halfSpan, mCy, 1.8, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.9);
  doc.setTextColor(...supCol);
  doc.text(upperOrigin?.code || 'Orig. Sup.', mCx - halfSpan, mCy - 3, { align: 'center' });
  doc.text(upperDest?.code || 'Dest. Sup.', mCx + halfSpan, mCy - 3, { align: 'center' });

  // Vão Inferior cruzando no ângulo informado
  const dxInf = Math.sin(crossRad) * 20;
  const dyInf = Math.cos(crossRad) * 20;
  doc.setDrawColor(...infCol);
  doc.setLineWidth(0.85);
  doc.line(mCx - dxInf, mCy - dyInf, mCx + dxInf, mCy + dyInf);
  doc.setFillColor(255, 255, 255);
  doc.circle(mCx - dxInf, mCy - dyInf, 1.8, 'FD');
  doc.circle(mCx + dxInf, mCy + dyInf, 1.8, 'FD');
  doc.setTextColor(...infCol);
  doc.text(lowerOrigin?.code || 'Orig. Inf.', mCx - dxInf + 3.5, mCy - dyInf + 0.8, { align: 'left' });
  doc.text(lowerDest?.code || 'Dest. Inf.', mCx + dxInf + 3.5, mCy + dyInf + 0.8, { align: 'left' });

  // Ponto central: bolinha preenchida para Fly-Tap ou × para apenas cruzamento
  if (record.hasFlyTap) {
    doc.setFillColor(255, 255, 255);
    doc.circle(mCx, mCy, 2.7, 'F');
    doc.setFillColor(...ftRgb);
    doc.circle(mCx, mCy, 2.1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.0);
    doc.setTextColor(...ftRgb);
    doc.text(`FLY-TAP (${netBothLabel})`, mCx, mCy + 6.5, { align: 'center' });
  } else {
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.6);
    doc.line(mCx - 2, mCy - 2, mCx + 2, mCy + 2);
    doc.line(mCx + 2, mCy - 2, mCx - 2, mCy + 2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.7);
    doc.setTextColor(71, 85, 105);
    doc.text('CRUZAMENTO', mCx, mCy + 6.5, { align: 'center' });
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(4.7);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Âng.: ${record.crossingAngleDeg}° | Sup.: ${formatNetworkCrossingStatusLabel(record.upperNetworkStatus)} | Inf.: ${formatNetworkCrossingStatusLabel(record.lowerNetworkStatus)}`,
    mapX + mapW / 2,
    curY + boxH - 2.6,
    { align: 'center' },
  );

  // --- Direita: Perfil Vertical com Postes Origem/Destino, Alturas e ΔV (163mm x 62mm) ---
  const boxX = 122;
  const boxW = 163;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.rect(boxX, curY, boxW, boxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLineText(
    doc,
    `PERFIL COM POSTES — ${realPair} (${upperSpanText})`,
    boxX + 3.5,
    curY + 5,
    98,
    6.7,
    4.6,
  );
  doc.setTextColor(compliant ? 22 : 220, compliant ? 163 : 38, compliant ? 74 : 38);
  drawFittedSingleLineText(
    doc,
    `ΔV Mín.: ${minActual.toFixed(2)}m • ${compliant ? 'CONFORME' : 'CORRIGIR'}`,
    boxX + boxW - 3.5,
    curY + 5,
    58,
    6.5,
    4.5,
    'right',
  );

  const groundY = curY + boxH - 11;
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.5);
  doc.line(boxX + 8, groundY, boxX + boxW - 8, groundY);

  if (metrics.orderedPhases.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Nenhum cabo/fase mantido neste cruzamento.',
      boxX + boxW / 2,
      curY + boxH / 2 + 2,
      { align: 'center' },
    );
  } else {
    const sorted = [...metrics.orderedPhases].sort(
      (a, b) => a.distFromStartM - b.distFromStartM,
    );
    const minD = sorted[0].distFromStartM;
    const maxD = sorted[sorted.length - 1].distFromStartM;
    const spanD = Math.max(0.1, maxD - minD);
    const plotLeft = boxX + 26;
    const plotRight = boxX + boxW - 26;
    const toX = (d: number) =>
      sorted.length === 1 || Math.abs(maxD - minD) < 0.01
        ? boxX + boxW / 2
        : plotLeft + ((d - minD) / spanD) * (plotRight - plotLeft);
    const maxRelH = Math.max(
      14,
      ...sorted.map((p) => Math.max(p.upperCableHeightM, p.lowerCableHeightM) + 2.5),
    );
    const toH = (h: number) => groundY - (h / maxRelH) * (boxH - 25);

    const firstYUp = toH(sorted[0].upperCableHeightM);
    const lastYUp = toH(sorted[sorted.length - 1].upperCableHeightM);
    const firstYLo = toH(sorted[0].lowerCableHeightM);
    const lastYLo = toH(sorted[sorted.length - 1].lowerCableHeightM);

    // Postes Origem e Destino desenhados nas extremidades do perfil
    const pLeftX = boxX + 12;
    const pRightX = boxX + boxW - 12;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(1.0);
    doc.line(pLeftX, groundY, pLeftX, Math.min(firstYUp, firstYLo) - 1.5);
    doc.line(pRightX, groundY, pRightX, Math.min(lastYUp, lastYLo) - 1.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.6);
    doc.setTextColor(15, 23, 42);
    doc.text(upperOrigin?.code || 'Orig.', pLeftX, groundY + 3.8, { align: 'center' });
    doc.text(upperDest?.code || 'Dest.', pRightX, groundY + 3.8, { align: 'center' });

    // Rede Superior
    doc.setDrawColor(...supCol);
    doc.setLineWidth(0.75);
    if (sorted.length === 1) {
      doc.line(pLeftX, firstYUp, pRightX, firstYUp);
    } else {
      doc.line(pLeftX, firstYUp, toX(sorted[0].distFromStartM), firstYUp);
      for (let i = 1; i < sorted.length; i += 1) {
        doc.line(
          toX(sorted[i - 1].distFromStartM),
          toH(sorted[i - 1].upperCableHeightM),
          toX(sorted[i].distFromStartM),
          toH(sorted[i].upperCableHeightM),
        );
      }
      doc.line(toX(sorted[sorted.length - 1].distFromStartM), lastYUp, pRightX, lastYUp);
    }

    // Rede Inferior
    doc.setDrawColor(...infCol);
    doc.setLineWidth(0.75);
    if (sorted.length === 1) {
      doc.line(pLeftX, firstYLo, pRightX, firstYLo);
    } else {
      doc.line(pLeftX, firstYLo, toX(sorted[0].distFromStartM), firstYLo);
      for (let i = 1; i < sorted.length; i += 1) {
        doc.line(
          toX(sorted[i - 1].distFromStartM),
          toH(sorted[i - 1].lowerCableHeightM),
          toX(sorted[i].distFromStartM),
          toH(sorted[i].lowerCableHeightM),
        );
      }
      doc.line(toX(sorted[sorted.length - 1].distFromStartM), lastYLo, pRightX, lastYLo);
    }

    sorted.forEach((p, idx) => {
      const px = toX(p.distFromStartM);
      const yUp = toH(p.upperCableHeightM);
      const yLo = toH(p.lowerCableHeightM);
      const ok = p.verticalClearanceM >= metrics.minRequiredClearanceM;

      doc.setDrawColor(ok ? 22 : 220, ok ? 163 : 38, ok ? 74 : 38);
      doc.setLineWidth(0.5);
      doc.line(px, yUp, px, yLo);

      if (record.hasFlyTap && idx === Math.floor(sorted.length / 2)) {
        doc.setFillColor(...ftRgb);
        doc.circle(px, yUp, 1.7, 'F');
        doc.circle(px, yLo, 1.7, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(4.4);
        doc.setTextColor(...ftRgb);
        doc.text('FT', px + 2.4, (yUp + yLo) / 2 - 2.2, { align: 'left' });
      } else {
        doc.setFillColor(...supCol);
        doc.circle(px, yUp, 1.2, 'F');
        doc.setFillColor(...infCol);
        doc.circle(px, yLo, 1.2, 'F');
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.7);
      doc.setTextColor(...supCol);
      doc.text(`${p.upperCableHeightM.toFixed(2)}m`, px, Math.max(curY + 10, yUp - 2.0), { align: 'center' });
      doc.setTextColor(ok ? 22 : 220, ok ? 163 : 38, ok ? 74 : 38);
      doc.text(`ΔV=${p.verticalClearanceM.toFixed(2)}`, px, (yUp + yLo) / 2 + 0.9, { align: 'center' });
      doc.setTextColor(...infCol);
      doc.text(`${p.lowerCableHeightM.toFixed(2)}m`, px, Math.min(groundY - 1.5, yLo + 3.4), { align: 'center' });

      doc.setTextColor(51, 65, 85);
      const shortLbl = p.label.length > 13 ? `${p.label.slice(0, 11)}…` : p.label;
      doc.text(shortLbl, px, groundY + 4, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(4.4);
      doc.text(`${p.distFromStartM.toFixed(2)}m`, px, groundY + 7.5, { align: 'center' });
    });
  }
  curY += boxH + 4;

  // Tabela Dinâmica de Cabos / Fases
  if (metrics.orderedPhases.length > 0) {
    autoTable(doc, {
      startY: curY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [
        [
          '#',
          'Cabo / Fase',
          'Fonte',
          'Dist. Horiz. (m)',
          'Cota Z (m)',
          'Cabo Sup. (m)',
          'Cabo Inf. (m)',
          'Vão Vertical ΔV (m)',
          'Status',
        ],
      ],
      body: metrics.orderedPhases.map((p, idx) => {
        const ok = p.verticalClearanceM >= metrics.minRequiredClearanceM;
        return [
          String(idx + 1),
          p.label,
          p.captureSource === 'TOTAL_STATION_PRORDR'
            ? 'Est. Total'
            : p.captureSource === 'GPS_RTK'
              ? 'GPS/RTK'
              : 'Manual',
          p.distFromStartM.toFixed(2),
          p.elevationM.toFixed(2),
          p.upperCableHeightM.toFixed(2),
          p.lowerCableHeightM.toFixed(2),
          p.verticalClearanceM.toFixed(2),
          ok ? 'CONFORME' : 'CORRIGIR',
        ];
      }),
      theme: 'striped',
      headStyles: { fillColor: [14, 116, 144], fontSize: 7.0, overflow: 'linebreak' },
      styles: { fontSize: 6.9, overflow: 'linebreak' },
      didDrawPage: (data) => {
        if (data.pageNumber > lastHeaderPage) {
          lastHeaderPage = data.pageNumber;
          drawCrossingHeader(doc, title, subtitle);
        }
      },
    });
    curY = getLastAutoTableY(doc, curY + 20) + 4;
  }

  // Tabela PRORDR completa quando ativo
  if (
    record.inputMode === 'TOTAL_STATION_PRORDR' &&
    record.prordrRows &&
    record.prordrRows.length > 0
  ) {
    autoTable(doc, {
      startY: curY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [
        [
          'Estação',
          'HI (m)',
          'Visado',
          'Tipo',
          'Hz (DM)',
          'Z (DM)',
          'FS (m)',
          'FM (m)',
          'FI (m)',
          'Dist. (m)',
          'ΔZ (m)',
          'Cota Z (m)',
        ],
      ],
      body: record.prordrRows.map((r) => [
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
      styles: { fontSize: 6.2, cellPadding: 1.2 },
      didDrawPage: (data) => {
        if (data.pageNumber > lastHeaderPage) {
          lastHeaderPage = data.pageNumber;
          drawCrossingHeader(doc, title, subtitle);
        }
      },
    });
    curY = getLastAutoTableY(doc, curY + 20) + 4;
  }

  // Postes Vinculados das 2 Redes
  const allIds = Array.from(
    new Set(
      [
        record.upperOriginPointId,
        record.upperDestinationPointId,
        record.lowerOriginPointId,
        record.lowerDestinationPointId,
      ].filter((id): id is string => Boolean(id)),
    ),
  );
  const linkedPts = points.filter((p) => allIds.includes(p.id));
  if (linkedPts.length > 0) {
    autoTable(doc, {
      startY: curY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [['Poste', 'Papel na Travessia', 'Estrutura', 'Altura/Esforço', 'Este (E)', 'Norte (N)', 'Cota Z']],
      body: linkedPts.map((pt) => {
        const roles: string[] = [];
        if (pt.id === record.upperOriginPointId) roles.push(`Sup. Origem (${record.upperNetworkLevel})`);
        if (pt.id === record.upperDestinationPointId) roles.push(`Sup. Destino (${record.upperNetworkLevel})`);
        if (pt.id === record.lowerOriginPointId) roles.push(`Inf. Origem (${record.lowerNetworkLevel})`);
        if (pt.id === record.lowerDestinationPointId) roles.push(`Inf. Destino (${record.lowerNetworkLevel})`);
        return [
          pt.code,
          roles.join(' / '),
          [formatPointMtStructureLabel(pt), formatPointBtStructureLabel(pt)].filter(Boolean).join(' / ') || '—',
          `${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'}`,
          pt.easting.toFixed(2),
          pt.northing.toFixed(2),
          `${pt.elevation.toFixed(2)} m`,
        ];
      }),
      theme: 'striped',
      headStyles: { fillColor: [180, 83, 9], fontSize: 7.2, overflow: 'linebreak' },
      styles: { fontSize: 7.0, overflow: 'linebreak' },
      didDrawPage: (data) => {
        if (data.pageNumber > lastHeaderPage) {
          lastHeaderPage = data.pageNumber;
          drawCrossingHeader(doc, title, subtitle);
        }
      },
    });
    curY = getLastAutoTableY(doc, curY + 20) + 4;
  }

  if (record.notes?.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Observações Técnicas:', 12, curY + 4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.0);
    doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(record.notes.trim(), 273) as string[];
    doc.text(lines, 12, curY + 8);
  }

  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    drawPageFooterLine(
      doc,
      `Havoc Topografia • Travessia ${record.upperNetworkLevel} × ${record.lowerNetworkLevel} (${project.name})`,
      `Pág. ${i}/${totalPages}`,
      { left: 12, right: 12 },
    );
  }

  return doc.output('blob');
}
