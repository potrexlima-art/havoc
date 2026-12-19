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
  HighwayCrossingProfilePointRole,
  HighwayOccupationRecord,
  HighwayProfilePoint,
  HighwayPrordrSightRow,
  HighwayTransversalProfile,
  LtPrordrSightRow,
  LtTrackPoint,
  LtTrackPointRole,
  Project,
  SurveyPoint,
  TechnicalSectionRecord,
  TransmissionCrossingRecord,
  WeatherSnapshot,
} from '../types/models';

export const HIGHWAY_PROFILE_POINT_SPECS: Array<{
  role: Exclude<HighwayCrossingProfilePointRole, 'CUSTOM'>;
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
  const offsetsFromAxis: Record<Exclude<HighwayCrossingProfilePointRole, 'CUSTOM'>, number> = {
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
      id: `hpt-${spec.role}-${spec.order}`,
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

/**
 * Recalcula DH, distância com sinal (Ré negativa / Vante positiva), ΔZ e cota Z
 * de uma visada de Estação Total (PRORDR) na Faixa DER/DNIT.
 */
export function derivePrordrStadiaPatchFromDist(
  row: {
    sightKind: 'RE' | 'VANTE';
    zenithDms: string;
    fmM: number;
    hzDms: string;
  },
  rawDistInput: number,
): {
  sightKind: 'RE' | 'VANTE';
  hzDms: string;
  fsM: number;
  fmM: number;
  fiM: number;
  horizontalDistM: number;
  signedDistFromStationM: number;
} {
  const numeric = Number.isFinite(rawDistInput) ? rawDistInput : 0;
  const nextSightKind: 'RE' | 'VANTE' =
    numeric < 0 ? 'RE' : numeric > 0 ? 'VANTE' : row.sightKind;
  const absDist = Math.abs(numeric);
  const parsedZ = parseDmToDeg(row.zenithDms);
  const zDeg =
    parsedZ !== null && Number.isFinite(parsedZ) && parsedZ > 0 && parsedZ < 180
      ? parsedZ
      : 90;
  const sinZ = Math.max(0.05, Math.sin((zDeg * Math.PI) / 180));
  const g = absDist / (100 * sinZ * sinZ);
  const baseFm = Number.isFinite(Number(row.fmM)) && Number(row.fmM) > 0 ? Number(row.fmM) : 1.5;
  const fmM = Number(Math.max(baseFm, g / 2).toFixed(4));
  const fsM = Number((fmM + g / 2).toFixed(4));
  const fiM = Number(Math.max(0, fmM - g / 2).toFixed(4));
  const hzDms =
    nextSightKind !== row.sightKind
      ? nextSightKind === 'RE'
        ? "00°00'"
        : "180°00'"
      : row.hzDms;
  return {
    sightKind: nextSightKind,
    hzDms,
    fsM,
    fmM,
    fiM,
    horizontalDistM: Number(absDist.toFixed(2)),
    signedDistFromStationM: Number(
      (nextSightKind === 'RE' ? -absDist : absDist).toFixed(2),
    ),
  };
}

export function computeHighwayPrordrSightRow(
  row: HighwayPrordrSightRow,
  stationElevationM: number,
): HighwayPrordrSightRow {
  const safeStElev = Number.isFinite(stationElevationM) ? stationElevationM : 0;
  const hi = Number.isFinite(row.instrumentHeightM) ? row.instrumentHeightM : 1.5;
  const parsedZen = parseDmToDeg(row.zenithDms);
  const safeZen = Math.max(1, Math.min(179, parsedZen ?? 90));
  const zRad = (safeZen * Math.PI) / 180;
  const sinZ = Math.sin(zRad);
  const tanZ = Math.tan(zRad);
  const fs = Number.isFinite(row.fsM) ? row.fsM : 0;
  const fi = Number.isFinite(row.fiM) ? row.fiM : 0;
  const fm =
    Number.isFinite(row.fmM) && row.fmM > 0
      ? row.fmM
      : Number(((fs + fi) / 2).toFixed(3));
  const stadia = Math.max(0, fs - fi);
  const dh = Number((100 * stadia * sinZ * sinZ).toFixed(2));
  const deltaZM =
    dh >= 0.01 && Math.abs(90 - safeZen) > 1e-4 && Math.abs(tanZ) > 1e-6
      ? Number((dh / tanZ + hi - fm).toFixed(3))
      : Number((hi - fm).toFixed(3));
  const elevationM = Number((safeStElev + deltaZM).toFixed(2));
  const signedDistFromStationM = Number(
    (row.sightKind === 'RE' ? -dh : dh).toFixed(2),
  );
  return {
    ...row,
    instrumentHeightM: Number(hi.toFixed(3)),
    fsM: Number(fs.toFixed(3)),
    fmM: Number(fm.toFixed(3)),
    fiM: Number(fi.toFixed(3)),
    horizontalDistM: dh,
    signedDistFromStationM,
    deltaZM,
    elevationM,
  };
}

/**
 * Fluxo real de Estação Total (PRORDR) na travessia DER/DNIT:
 * Estação E0 no poste (HI), Ré na cerca atrás (Hz = 00°00', distância negativa)
 * e Vantes à frente (borda, eixo, borda, cerca/poste oposto).
 */
export function createDefaultHighwayPrordrRows(params: {
  stationCode?: string;
  instrumentHeightM?: number;
  stationElevationM?: number;
  roadWidthM: number;
  shoulderWidthM: number;
  domainStripWidthM: number;
}): HighwayPrordrSightRow[] {
  const stationCode = (params.stationCode || 'E0 (Poste)').trim() || 'E0 (Poste)';
  const hi = Number((params.instrumentHeightM ?? 1.5).toFixed(3));
  const stElev = Number((params.stationElevationM ?? 850).toFixed(2));
  const halfDomain = Math.max(10, params.domainStripWidthM / 2);
  const halfRoad = Math.max(3, params.roadWidthM / 2);
  const edgeOffset = halfRoad + Math.max(0, params.shoulderWidthM);
  const poleOffset = -Math.max(halfRoad + 3.5, halfDomain - 2.0);

  const makeRow = (
    id: string,
    targetCode: string,
    sightKind: 'RE' | 'VANTE',
    distM: number,
    hzDeg: number,
    extra?: { lowestCableHeightM?: number; poleCode?: string; structureCode?: string },
  ): HighwayPrordrSightRow => {
    const safeDist = Math.max(0.5, Number(distM.toFixed(2)));
    const stadia = safeDist / 100;
    const fmM = hi;
    const fsM = Number((fmM + stadia / 2).toFixed(3));
    const fiM = Number(Math.max(0, fmM - stadia / 2).toFixed(3));
    return computeHighwayPrordrSightRow(
      {
        id,
        stationCode,
        instrumentHeightM: hi,
        targetCode,
        sightKind,
        hzDms: formatDegToDm(hzDeg),
        zenithDms: formatDegToDm(90),
        fsM,
        fmM,
        fiM,
        horizontalDistM: safeDist,
        signedDistFromStationM: sightKind === 'RE' ? -safeDist : safeDist,
        deltaZM: 0,
        elevationM: stElev,
        ...extra,
      },
      stElev,
    );
  };

  return [
    makeRow('pr-re-1', 'Cerca Atrás (Lado 1)', 'RE', Math.abs(-halfDomain - poleOffset), 0),
    makeRow('pr-v-1', 'Borda da Pista 1', 'VANTE', Math.abs(-edgeOffset - poleOffset), 180),
    makeRow('pr-v-2', 'Eixo da Rodovia', 'VANTE', Math.abs(0 - poleOffset), 180),
    makeRow('pr-v-3', 'Borda da Pista 2', 'VANTE', Math.abs(edgeOffset - poleOffset), 180),
    makeRow(
      'pr-v-4',
      'Cerca / Poste Lado 2',
      'VANTE',
      Math.abs(halfDomain - poleOffset),
      180,
      { lowestCableHeightM: 9.5, poleCode: 'PT-002', structureCode: 'N3 / CE3' },
    ),
  ];
}

function inferRoleFromLabel(
  label: string,
  sightKind: 'RE' | 'VANTE',
): HighwayCrossingProfilePointRole {
  const lower = label.toLowerCase();
  if (lower.includes('eixo')) return 'EIXO_RODOVIA';
  if (lower.includes('borda') && lower.includes('1')) return 'BORDA_PISTA_1';
  if (lower.includes('borda') && lower.includes('2')) return 'BORDA_PISTA_2';
  if (lower.includes('cerca') && (lower.includes('2') || sightKind === 'VANTE')) {
    return 'CERCA_LADO_2';
  }
  if (lower.includes('cerca')) return 'CERCA_LADO_1';
  if (lower.includes('poste')) return sightKind === 'RE' ? 'POSTE_LADO_1' : 'CERCA_LADO_2';
  return 'CUSTOM';
}

export function buildHighwayProfilePointsFromPrordr(
  rows: HighwayPrordrSightRow[],
  params: {
    stationCode: string;
    stationElevationM: number;
    stationCableHeightM?: number;
    centerLat: number;
    centerLng: number;
    utmZone: number;
    utmHemisphere?: 'S' | 'N';
  },
): HighwayProfilePoint[] {
  const baseUtm = latLngToUtm(params.centerLat, params.centerLng, params.utmZone);
  const hem = params.utmHemisphere ?? baseUtm.hemisphere;
  const stElev = Number((params.stationElevationM ?? 850).toFixed(2));
  const stLl = utmToLatLng(baseUtm.easting, baseUtm.northing, params.utmZone, hem);

  const stationPt: HighwayProfilePoint = {
    id: 'hpt-prordr-station',
    role: 'POSTE_LADO_1',
    order: 1,
    label: `${params.stationCode || 'E0 (Poste)'} — Estação`,
    lat: Number(stLl.lat.toFixed(7)),
    lng: Number(stLl.lng.toFixed(7)),
    easting: Number(baseUtm.easting.toFixed(3)),
    northing: Number(baseUtm.northing.toFixed(3)),
    elevationM: stElev,
    distFromStartM: 0,
    poleCode: params.stationCode || 'E0',
    lowestCableHeightM:
      typeof params.stationCableHeightM === 'number' && Number.isFinite(params.stationCableHeightM)
        ? params.stationCableHeightM
        : 9.5,
    captureSource: 'TOTAL_STATION_PRORDR',
  };

  const sightPts: HighwayProfilePoint[] = rows.map((rawRow) => {
    const row = computeHighwayPrordrSightRow(rawRow, stElev);
    const easting = Number((baseUtm.easting + row.signedDistFromStationM).toFixed(3));
    const northing = Number(baseUtm.northing.toFixed(3));
    const ll = utmToLatLng(easting, northing, params.utmZone, hem);
    return {
      id: `hpt-pr-${row.id}`,
      prordrRowId: row.id,
      role: inferRoleFromLabel(row.targetCode, row.sightKind),
      order: 1,
      label: `${row.sightKind === 'RE' ? 'Ré: ' : 'Vante: '}${row.targetCode || 'Ponto'}`,
      lat: Number(ll.lat.toFixed(7)),
      lng: Number(ll.lng.toFixed(7)),
      easting,
      northing,
      elevationM: row.elevationM,
      distFromStartM: row.signedDistFromStationM,
      poleCode: row.poleCode,
      structureCode: row.structureCode,
      lowestCableHeightM: row.lowestCableHeightM,
      captureSource: 'TOTAL_STATION_PRORDR',
    };
  });

  return [...sightPts, stationPt]
    .sort((a, b) => a.distFromStartM - b.distFromStartM)
    .map((pt, idx) => ({ ...pt, order: idx + 1 }));
}

export function resolveRecordTransversalProfiles(
  record: HighwayOccupationRecord,
  fallback?: {
    centerLat: number;
    centerLng: number;
    utmZone: number;
    utmHemisphere?: 'S' | 'N';
    baseElevM?: number;
  },
): HighwayTransversalProfile[] {
  if (record.transversalProfiles && record.transversalProfiles.length > 0) {
    return record.transversalProfiles;
  }

  const pts =
    record.crossingProfilePoints && record.crossingProfilePoints.length > 0
      ? record.crossingProfilePoints
      : fallback
        ? createDefaultHighwayProfilePoints({
            roadWidthM: record.roadWidthM,
            shoulderWidthM: record.shoulderWidthM,
            domainStripWidthM: record.domainStripWidthM,
            centerLat: fallback.centerLat,
            centerLng: fallback.centerLng,
            utmZone: fallback.utmZone,
            utmHemisphere: fallback.utmHemisphere,
            baseElevM: fallback.baseElevM,
          })
        : [];

  return [
    {
      id: `${record.id}-prof-1`,
      name: 'Perfil Transversal 1',
      linkedPointIds: record.linkedPointIds ?? [],
      inputMode: pts[0]?.captureSource ?? 'MANUAL',
      cableSagM: record.cableSagM ?? 0.85,
      minRequiredRoadClearanceM: record.minRequiredRoadClearanceM ?? 7.0,
      points: pts,
    },
  ];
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

  // Só recalcula distâncias progressivas por UTM quando TODOS os pontos vierem de GPS/RTK com espalhamento real.
  // Para Manual e Estação Total (PRORDR), preserva exatamente o distFromStartM (incluindo distâncias negativas de Ré).
  const allGps = orderedRaw.every((p) => p.captureSource === 'GPS_RTK');
  const hasRealUtmSpread =
    allGps &&
    orderedRaw.length >= 2 &&
    utmDistanceM(orderedRaw[0], orderedRaw[orderedRaw.length - 1]) > 0.5;
  let accum = 0;
  const orderedPoints = orderedRaw.map((p, idx) => {
    if (idx > 0 && hasRealUtmSpread) {
      accum += utmDistanceM(orderedRaw[idx - 1], p);
    }
    return {
      ...p,
      order: idx + 1,
      distFromStartM: hasRealUtmSpread
        ? Number(accum.toFixed(2))
        : Number((Number.isFinite(p.distFromStartM) ? p.distFromStartM : 0).toFixed(2)),
    };
  });

  const cablePoints = orderedPoints.filter(
    (p) => typeof p.lowestCableHeightM === 'number' && Number.isFinite(p.lowestCableHeightM),
  );
  const p1 =
    orderedPoints.find((p) => p.role === 'POSTE_LADO_1') ??
    cablePoints[0] ??
    orderedPoints[0];
  const p2 =
    [...orderedPoints].reverse().find((p) => p !== p1 && p.role === 'CERCA_LADO_2') ??
    [...cablePoints].reverse().find((p) => p !== p1) ??
    orderedPoints[orderedPoints.length - 1];
  const pAxis =
    orderedPoints.find((p) => p.role === 'EIXO_RODOVIA') ??
    orderedPoints.find((p) => p.label.toLowerCase().includes('eixo')) ??
    orderedPoints[Math.floor(orderedPoints.length / 2)];

  const h1 = p1.lowestCableHeightM ?? 9.5;
  const h2 = p2.lowestCableHeightM ?? h1;
  const cableZ1 = p1.elevationM + h1;
  const cableZ2 = p2.elevationM + h2;

  let cableElevAtAxisM = Number((cableZ1 - Math.max(0, cableSagM)).toFixed(2));
  if (orderedPoints.length >= 2 && p1 !== p2) {
    const spanSupportDist = Math.max(0.1, Math.abs(p2.distFromStartM - p1.distFromStartM));
    const tRaw = (pAxis.distFromStartM - p1.distFromStartM) / spanSupportDist;
    const t = Math.max(0, Math.min(1, tRaw));
    const linearCableZ = cableZ1 + t * (cableZ2 - cableZ1);
    // Flecha parabólica máxima no meio do vão: 4*sag*t*(1-t)
    const sagAtAxis = Math.max(0, cableSagM) * (4 * t * (1 - t));
    cableElevAtAxisM = Number((linearCableZ - sagAtAxis).toFixed(2));
  }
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

export function inferLtRoleFromLabel(label: string): LtTrackPointRole {
  const norm = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (norm.includes('lateral 1') || norm.includes('fase 1') || norm.includes('re)')) {
    return 'FASE_LATERAL_1';
  }
  if (norm.includes('eixo') || norm.includes('central')) {
    return 'EIXO_CENTRAL';
  }
  if (norm.includes('lateral 2') || norm.includes('fase 2')) {
    return 'FASE_LATERAL_2';
  }
  return 'CUSTOM';
}

export function computeLtPrordrSightRow(
  row: LtPrordrSightRow,
  stationElevationM: number,
): LtPrordrSightRow {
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

export function createDefaultLtPrordrRows(params: {
  stationCode?: string;
  stationElevationM?: number;
  instrumentHeightM?: number;
  ltLowerCableHeightM?: number;
  distCableHeightM?: number;
}): LtPrordrSightRow[] {
  const stCode = params.stationCode?.trim() || 'E0';
  const stElev = Number(params.stationElevationM ?? 850);
  const hi = Number(params.instrumentHeightM ?? 1.5);
  const ltH = Number(params.ltLowerCableHeightM ?? 14.5);
  const distH = Number(params.distCableHeightM ?? 9.8);
  const baseRows: LtPrordrSightRow[] = [
    {
      id: 'lt-prordr-re-1',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Fase Lateral 1 (Ré)',
      sightKind: 'RE',
      hzDms: formatDegToDm(0),
      zenithDms: formatDegToDm(90),
      fsM: 1.54,
      fmM: 1.5,
      fiM: 1.46,
      horizontalDistM: 0,
      signedDistFromStationM: 0,
      deltaZM: 0,
      elevationM: stElev,
      ltCableHeightM: Number((ltH + 0.35).toFixed(2)),
      distCableHeightM: distH,
    },
    {
      id: 'lt-prordr-eixo-2',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Eixo Central LT',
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
      ltCableHeightM: ltH,
      distCableHeightM: distH,
    },
    {
      id: 'lt-prordr-vante-3',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: 'Fase Lateral 2',
      sightKind: 'VANTE',
      hzDms: formatDegToDm(180),
      zenithDms: formatDegToDm(90),
      fsM: 1.54,
      fmM: 1.5,
      fiM: 1.46,
      horizontalDistM: 0,
      signedDistFromStationM: 0,
      deltaZM: 0,
      elevationM: stElev,
      ltCableHeightM: Number((ltH + 0.35).toFixed(2)),
      distCableHeightM: distH,
    },
  ];
  return baseRows.map((row) => computeLtPrordrSightRow(row, stElev));
}

export function buildLtTrackPointsFromPrordr(params: {
  rows: LtPrordrSightRow[];
  stationElevationM: number;
  centerLat: number;
  centerLng: number;
  utmZone: number;
  utmHemisphere?: 'S' | 'N';
}): LtTrackPoint[] {
  const baseUtm = latLngToUtm(params.centerLat, params.centerLng, params.utmZone);
  const hem = params.utmHemisphere ?? baseUtm.hemisphere;
  const computed = params.rows.map((r) =>
    computeLtPrordrSightRow(r, params.stationElevationM),
  );
  return computed
    .sort((a, b) => a.signedDistFromStationM - b.signedDistFromStationM)
    .map((r, idx) => {
      const easting = Number((baseUtm.easting + r.signedDistFromStationM).toFixed(3));
      const northing = Number(baseUtm.northing.toFixed(3));
      const ll = utmToLatLng(easting, northing, params.utmZone, hem);
      const ltH = Number(r.ltCableHeightM) || 0;
      const distH = Number(r.distCableHeightM) || 0;
      return {
        id: `lt-prordr-${r.id}`,
        role: inferLtRoleFromLabel(r.targetCode),
        order: idx + 1,
        label: r.targetCode.trim() || `Visada ${idx + 1}`,
        lat: Number(ll.lat.toFixed(7)),
        lng: Number(ll.lng.toFixed(7)),
        easting,
        northing,
        elevationM: r.elevationM,
        distFromTrack1M: r.signedDistFromStationM,
        ltCableHeightM: ltH,
        distCableHeightM: distH,
        verticalClearanceM: Number((ltH - distH).toFixed(2)),
        captureSource: 'TOTAL_STATION_PRORDR',
        prordrRowId: r.id,
      };
    });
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

  const offsets: Record<'FASE_LATERAL_1' | 'EIXO_CENTRAL' | 'FASE_LATERAL_2', number> = {
    FASE_LATERAL_1: -halfPhaseSpread,
    EIXO_CENTRAL: 0,
    FASE_LATERAL_2: halfPhaseSpread,
  };
  return LT_TRACK_POINT_SPECS.map((spec) => {
    const off = offsets[spec.role as 'FASE_LATERAL_1' | 'EIXO_CENTRAL' | 'FASE_LATERAL_2'];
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
      id: `lt-track-${spec.order}-${spec.role.toLowerCase()}`,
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
      criticalTrackRole: 'CUSTOM',
      minRequiredClearanceM,
      isCompliant: false,
    };
  }

  const hasUtmSpread =
    orderedRaw.length >= 2 &&
    utmDistanceM(orderedRaw[0], orderedRaw[orderedRaw.length - 1]) > 0.3;
  const allGps = orderedRaw.every((p) => p.captureSource === 'GPS_RTK');
  const allDistZero = orderedRaw.every((p) => Math.abs(Number(p.distFromTrack1M) || 0) < 0.001);
  const useUtmAccum = hasUtmSpread && (allGps || allDistZero);

  let accum = 0;
  const orderedTracks = orderedRaw.map((pt, idx) => {
    if (idx > 0 && useUtmAccum) {
      accum += utmDistanceM(orderedRaw[idx - 1], pt);
    }
    const clearance = Number((pt.ltCableHeightM - pt.distCableHeightM).toFixed(2));
    return {
      ...pt,
      distFromTrack1M: useUtmAccum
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

  const transversalProfiles = resolveRecordTransversalProfiles(record, {
    centerLat: project.centerLat,
    centerLng: project.centerLng,
    utmZone: project.utmZone,
    utmHemisphere: project.utmHemisphere,
    baseElevM: points[0]?.elevation ?? 850,
  });

  const pointMap = new Map(points.map((p) => [p.id, p]));
  let curY = getLastAutoTableY(doc, startY + 22) + 7;

  transversalProfiles.forEach((prof, pIdx) => {
    const metrics = computeHighwayCrossingMetrics(
      prof.points,
      prof.cableSagM ?? record.cableSagM ?? 0.85,
      prof.minRequiredRoadClearanceM ?? record.minRequiredRoadClearanceM ?? 7.0,
    );
    const linkedCodes = (prof.linkedPointIds ?? [])
      .map((id) => pointMap.get(id)?.code)
      .filter((c): c is string => Boolean(c));
    const modeLabel =
      prof.inputMode === 'TOTAL_STATION_PRORDR'
        ? 'Estação Total (PRORDR)'
        : prof.inputMode === 'GPS_RTK'
          ? 'GPS/RTK'
          : 'Manual';

    if (pIdx > 0 || curY > 130) {
      doc.addPage();
      lastHeaderPage = doc.getNumberOfPages();
      curY = drawProfileHeader(doc, title, subtitle);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `PERFIL ${pIdx + 1}: ${prof.name} (${metrics.orderedPoints.length} ponto(s) • ${modeLabel})${linkedCodes.length ? ` | Postes: ${linkedCodes.join(', ')}` : ''}`,
      12,
      curY,
    );
    curY += 3;

    // Gráfico vetorial transversal dinâmico (273mm x 52mm)
    const boxX = 12;
    const boxW = 273;
    const boxH = 52;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(148, 163, 184);
    doc.rect(boxX, curY, boxW, boxH, 'FD');

    if (metrics.orderedPoints.length >= 2) {
      const ds = metrics.orderedPoints.map((p) => p.distFromStartM);
      const minD = Math.min(...ds);
      const maxD = Math.max(...ds);
      const spanD = Math.max(1, maxD - minD);
      const zVals = metrics.orderedPoints.map((p) => p.elevationM);
      const cableTops = metrics.orderedPoints
        .filter((p) => typeof p.lowestCableHeightM === 'number')
        .map((p) => p.elevationM + (p.lowestCableHeightM ?? 0));
      const minZ = Math.min(...zVals) - 1;
      const maxZ = Math.max(...zVals, ...cableTops, minZ + 4) + 1.5;
      const spanZ = Math.max(4, maxZ - minZ);
      const toX = (d: number) => boxX + 12 + ((d - minD) / spanD) * (boxW - 24);
      const toY = (z: number) => curY + boxH - 11 - ((z - minZ) / spanZ) * (boxH - 21);

      // Terreno
      doc.setDrawColor(71, 85, 105);
      doc.setLineWidth(0.5);
      for (let i = 0; i < metrics.orderedPoints.length - 1; i++) {
        const a = metrics.orderedPoints[i];
        const b = metrics.orderedPoints[i + 1];
        doc.line(toX(a.distFromStartM), toY(a.elevationM), toX(b.distFromStartM), toY(b.elevationM));
      }

      // Postes e catenária se houver ao menos 2 apoios com altura de cabo
      const supportPts = metrics.orderedPoints.filter(
        (p) => typeof p.lowestCableHeightM === 'number',
      );
      supportPts.forEach((sp) => {
        const sx = toX(sp.distFromStartM);
        doc.setDrawColor(15, 23, 42);
        doc.setLineWidth(0.8);
        doc.line(sx, toY(sp.elevationM), sx, toY(sp.elevationM + (sp.lowestCableHeightM ?? 0)));
      });
      if (supportPts.length >= 2) {
        const firstSup = supportPts[0];
        const lastSup = supportPts[supportPts.length - 1];
        const axisPt =
          metrics.orderedPoints.find((p) => p.role === 'EIXO_RODOVIA') ??
          metrics.orderedPoints.find((p) => p.label.toLowerCase().includes('eixo')) ??
          metrics.orderedPoints[Math.floor(metrics.orderedPoints.length / 2)];
        const axX = toX(axisPt.distFromStartM);
        const axCY = toY(metrics.cableElevAtAxisM);
        doc.setDrawColor(239, 68, 68);
        doc.setLineWidth(0.6);
        doc.line(
          toX(firstSup.distFromStartM),
          toY(firstSup.elevationM + (firstSup.lowestCableHeightM ?? 0)),
          axX,
          axCY,
        );
        doc.line(
          axX,
          axCY,
          toX(lastSup.distFromStartM),
          toY(lastSup.elevationM + (lastSup.lowestCableHeightM ?? 0)),
        );
      }

      metrics.orderedPoints.forEach((p, idx) => {
        const px = toX(p.distFromStartM);
        const py = toY(p.elevationM);
        doc.setFillColor(14, 165, 233);
        doc.circle(px, py, 1.1, 'F');
        doc.setFontSize(5.5);
        doc.setTextColor(15, 23, 42);
        doc.text(`${idx + 1}`, px, py - 2.2, { align: 'center' });
        doc.setFontSize(4.8);
        doc.setTextColor(71, 85, 105);
        doc.text(`${p.distFromStartM.toFixed(1)}m`, px, curY + boxH - 3.2, { align: 'center' });
      });
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text('Adicione ao menos 2 pontos para desenhar o perfil transversal.', boxX + boxW / 2, curY + boxH / 2, { align: 'center' });
    }

    curY += boxH + 3;

    autoTable(doc, {
      startY: curY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [['#', 'Descrição / Seção', 'Fonte', 'Dist. (m)', 'Cota Z (m)', 'Cabo Inf. (m)', 'Poste / Estrutura']],
      body: metrics.orderedPoints.map((p, idx) => [
        String(idx + 1),
        p.label,
        p.captureSource === 'TOTAL_STATION_PRORDR'
          ? 'Est. Total'
          : p.captureSource === 'GPS_RTK'
            ? 'GPS/RTK'
            : 'Manual',
        p.distFromStartM.toFixed(2),
        p.elevationM.toFixed(2),
        typeof p.lowestCableHeightM === 'number' ? p.lowestCableHeightM.toFixed(2) : '-',
        [p.poleCode, p.structureCode].filter(Boolean).join(' • ') || '-',
      ]),
      theme: 'striped',
      headStyles: { fillColor: [14, 116, 144], fontSize: 7.2, overflow: 'linebreak' },
      styles: { fontSize: 7.0, overflow: 'linebreak' },
      didDrawPage: (data) => {
        if (data.pageNumber > lastHeaderPage) {
          lastHeaderPage = data.pageNumber;
          drawProfileHeader(doc, title, subtitle);
        }
      },
    });
    curY = getLastAutoTableY(doc, curY + 20) + 5;

    if (prof.inputMode === 'TOTAL_STATION_PRORDR' && prof.prordrRows && prof.prordrRows.length > 0) {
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
        styles: { fontSize: 6.3, cellPadding: 1.2 },
        didDrawPage: (data) => {
          if (data.pageNumber > lastHeaderPage) {
            lastHeaderPage = data.pageNumber;
            drawProfileHeader(doc, title, subtitle);
          }
        },
      });
      curY = getLastAutoTableY(doc, curY + 20) + 6;
    }
  });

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

  const originPt = points.find((p) => p.id === record.distOriginPointId);
  const destPt = points.find((p) => p.id === record.distDestinationPointId);
  const ltPointIdSet = new Set(record.ltPointIds ?? []);
  const ltPts = points.filter((p) => ltPointIdSet.has(p.id));
  const netLinkText = `${originPt?.code ?? '-'} → ${destPt?.code ?? '-'}`;
  const ltCodesText = ltPts.map((p) => p.code).join(', ') || '-';

  const tracks = Array.isArray(record.ltTrackPoints)
    ? record.ltTrackPoints
    : createDefaultLtTrackPoints({
        ltLowerCableHeightM: record.ltLowerCableHeightM,
        distCableHeightM: record.distCableHeightM,
        ltStripWidthM: record.ltStripWidthM ?? 20,
        centerLat: project.centerLat,
        centerLng: project.centerLng,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
        baseElevM: points[0]?.elevation ?? 850,
      });
  const metrics = computeLtThreeTrackMetrics(
    tracks,
    record.ltVoltageKv,
    record.distNetworkType,
  );
  const minActual =
    metrics.orderedTracks.length > 0
      ? metrics.minActualClearanceM
      : record.actualClearanceM;
  const compliant =
    metrics.orderedTracks.length > 0
      ? metrics.isCompliant
      : record.isCompliant;

  const title = `DETALHAMENTO DE TRAVESSIA SOB LINHA DE TRANSMISSÃO (JANELA LT) — ${record.ltName}`;
  const subtitle = `Serviço: ${project.name} | Rede Dist.: ${netLinkText} | Pontos LT: ${ltCodesText} | LT ${record.ltVoltageKv} kV | ${formatWeatherReportSummary(project, weather)}`;
  const startY = drawProfileHeader(doc, title, subtitle);
  let lastHeaderPage = 1;

  autoTable(doc, {
    startY,
    margin: { top: startY, bottom: 16, left: 12, right: 12 },
    rowPageBreak: 'avoid',
    head: [
      [
        'Linha de Transmissão',
        'Vínculo Rede × LT',
        'Cabo Inf. LT / Dist.',
        'Folga Vertical Mín.',
        'Mín. Normativo',
        'Modo / Faixas',
        'Parecer Técnico',
      ],
    ],
    body: [
      [
        `${record.ltName} (${record.ltVoltageKv} kV)`,
        `Rede: ${netLinkText}\nLT: ${ltCodesText}`,
        `${record.ltLowerCableHeightM.toFixed(2)} m / ${record.distCableHeightM.toFixed(2)} m`,
        `${minActual.toFixed(2)} m`,
        `${metrics.minRequiredClearanceM.toFixed(2)} m`,
        `${record.trackInputMode === 'TOTAL_STATION_PRORDR' ? 'PRORDR' : record.trackInputMode === 'GPS_RTK' ? 'GPS/RTK' : 'Manual'} (${metrics.orderedTracks.length})`,
        compliant ? 'CONFORME (APROVADO)' : 'NÃO CONFORME (CORRIGIR)',
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], fontSize: 7.4, overflow: 'linebreak' },
    styles: { fontSize: 7.3, overflow: 'linebreak' },
    didDrawPage: (data) => {
      if (data.pageNumber > lastHeaderPage) {
        lastHeaderPage = data.pageNumber;
        drawProfileHeader(doc, title, subtitle);
      }
    },
  });

  // Gráfico Vetorial do Perfil Vertical da Janela LT (dinâmico para 0..N faixas)
  let curY = getLastAutoTableY(doc, startY + 22) + 4;
  const boxX = 12;
  const boxW = 273;
  const boxH = 56;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.rect(boxX, curY, boxW, boxH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLineText(
    doc,
    `PERFIL VERTICAL — REDE ${netLinkText} × LT (${ltCodesText}) • ${metrics.orderedTracks.length} FAIXA(S)`,
    boxX + 4,
    curY + 5.5,
    185,
    7.6,
    5.4,
  );
  doc.setTextColor(compliant ? 22 : 220, compliant ? 163 : 38, compliant ? 74 : 38);
  drawFittedSingleLineText(
    doc,
    `Folga Mín.: ${minActual.toFixed(2)} m (Exig. ${metrics.minRequiredClearanceM.toFixed(2)} m) • ${compliant ? 'CONFORME' : 'CORRIGIR'}`,
    boxX + boxW - 4,
    curY + 5.5,
    80,
    7.2,
    5.2,
    'right',
  );

  const groundY = curY + boxH - 11;
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.5);
  doc.line(boxX + 10, groundY, boxX + boxW - 10, groundY);

  if (metrics.orderedTracks.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Nenhum cabo/faixa mantido neste perfil.',
      boxX + boxW / 2,
      curY + boxH / 2 + 2,
      { align: 'center' },
    );
  } else {
    const sortedForPlot = [...metrics.orderedTracks].sort(
      (a, b) => a.distFromTrack1M - b.distFromTrack1M,
    );
    const minD = sortedForPlot[0].distFromTrack1M;
    const maxD = sortedForPlot[sortedForPlot.length - 1].distFromTrack1M;
    const spanD = Math.max(0.1, maxD - minD);
    const maxRelH = Math.max(
      20,
      ...sortedForPlot.map((t) => Math.max(t.ltCableHeightM, t.distCableHeightM) + 3),
    );
    const plotLeft = boxX + 24;
    const plotRight = boxX + boxW - 24;
    const toX = (d: number) =>
      sortedForPlot.length === 1 || Math.abs(maxD - minD) < 0.01
        ? boxX + boxW / 2
        : plotLeft + ((d - minD) / spanD) * (plotRight - plotLeft);
    const toH = (hRel: number) => groundY - (hRel / maxRelH) * (boxH - 24);

    // Linha da Rede de Distribuição (Origem → Destino)
    const firstYDist = toH(sortedForPlot[0].distCableHeightM);
    const lastYDist = toH(sortedForPlot[sortedForPlot.length - 1].distCableHeightM);
    doc.setDrawColor(37, 99, 235);
    doc.setLineWidth(0.75);
    if (sortedForPlot.length === 1) {
      doc.line(boxX + 14, firstYDist, boxX + boxW - 14, firstYDist);
    } else {
      for (let i = 1; i < sortedForPlot.length; i += 1) {
        doc.line(
          toX(sortedForPlot[i - 1].distFromTrack1M),
          toH(sortedForPlot[i - 1].distCableHeightM),
          toX(sortedForPlot[i].distFromTrack1M),
          toH(sortedForPlot[i].distCableHeightM),
        );
      }
      doc.line(boxX + 14, firstYDist, toX(sortedForPlot[0].distFromTrack1M), firstYDist);
      doc.line(toX(sortedForPlot[sortedForPlot.length - 1].distFromTrack1M), lastYDist, boxX + boxW - 14, lastYDist);
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(37, 99, 235);
    doc.text(originPt?.code || 'Origem', boxX + 14, Math.min(groundY - 2, firstYDist + 4), { align: 'left' });
    doc.text(destPt?.code || 'Destino', boxX + boxW - 14, Math.min(groundY - 2, lastYDist + 4), { align: 'right' });

    sortedForPlot.forEach((t) => {
      const px = toX(t.distFromTrack1M);
      const yLt = toH(t.ltCableHeightM);
      const yDist = toH(t.distCableHeightM);
      const ok = t.verticalClearanceM >= metrics.minRequiredClearanceM;
      doc.setFillColor(217, 119, 6);
      doc.circle(px, yLt, 1.7, 'F');
      doc.setDrawColor(ok ? 22 : 220, ok ? 163 : 38, ok ? 74 : 38);
      doc.setLineWidth(0.55);
      doc.line(px, yLt, px, yDist);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`LT ${t.ltCableHeightM.toFixed(1)}m`, px, Math.max(curY + 10, yLt - 2.3), { align: 'center' });
      doc.setTextColor(ok ? 22 : 220, ok ? 163 : 38, ok ? 74 : 38);
      doc.text(`ΔV ${t.verticalClearanceM.toFixed(2)}m`, px, (yLt + yDist) / 2, { align: 'center' });
      doc.setTextColor(51, 65, 85);
      const shortLbl = t.label.length > 18 ? `${t.label.slice(0, 16)}…` : t.label;
      doc.text(shortLbl, px, groundY + 4, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.0);
      doc.text(`${t.distFromTrack1M.toFixed(2)}m`, px, groundY + 7.5, { align: 'center' });
    });
  }
  curY += boxH + 4;

  // Tabela dinâmica de Cabos / Faixas
  if (metrics.orderedTracks.length > 0) {
    autoTable(doc, {
      startY: curY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [['#', 'Cabo / Faixa', 'Fonte', 'Dist. (m)', 'Cota Z (m)', 'Cabo LT (m)', 'Rede Dist. (m)', 'Folga ΔV (m)', 'Status']],
      body: metrics.orderedTracks.map((t, idx) => {
        const ok = t.verticalClearanceM >= metrics.minRequiredClearanceM;
        return [
          String(idx + 1),
          t.label,
          t.captureSource === 'TOTAL_STATION_PRORDR'
            ? 'Est. Total'
            : t.captureSource === 'GPS_RTK'
              ? 'GPS/RTK'
              : 'Manual',
          t.distFromTrack1M.toFixed(2),
          t.elevationM.toFixed(2),
          t.ltCableHeightM.toFixed(2),
          t.distCableHeightM.toFixed(2),
          t.verticalClearanceM.toFixed(2),
          ok ? 'CONFORME' : 'CORRIGIR',
        ];
      }),
      theme: 'striped',
      headStyles: { fillColor: [14, 116, 144], fontSize: 7.0, overflow: 'linebreak' },
      styles: { fontSize: 6.9, overflow: 'linebreak' },
      didDrawPage: (data) => {
        if (data.pageNumber > lastHeaderPage) {
          lastHeaderPage = data.pageNumber;
          drawProfileHeader(doc, title, subtitle);
        }
      },
    });
    curY = getLastAutoTableY(doc, curY + 20) + 4;
  }

  // Tabela PRORDR completa quando ativo
  if (record.trackInputMode === 'TOTAL_STATION_PRORDR' && record.prordrRows && record.prordrRows.length > 0) {
    autoTable(doc, {
      startY: curY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [['Estação', 'HI (m)', 'Visado', 'Tipo', 'Hz (DM)', 'Z (DM)', 'FS (m)', 'FM (m)', 'FI (m)', 'Dist. (m)', 'ΔZ (m)', 'Cota Z (m)']],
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
          drawProfileHeader(doc, title, subtitle);
        }
      },
    });
    curY = getLastAutoTableY(doc, curY + 20) + 4;
  }

  const allLinkedIds = Array.from(
    new Set([
      ...(record.distOriginPointId ? [record.distOriginPointId] : []),
      ...(record.distDestinationPointId ? [record.distDestinationPointId] : []),
      ...(record.ltPointIds ?? []),
      ...(record.linkedPointIds ?? []),
    ]),
  );
  const linked = points.filter((p) => allLinkedIds.includes(p.id));
  if (linked.length > 0) {
    autoTable(doc, {
      startY: curY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [['Ponto', 'Papel no Vínculo', 'Estrutura', 'Altura/Esforço', 'Este (E)', 'Norte (N)', 'Cota Z']],
      body: linked.map((pt) => {
        const roles: string[] = [];
        if (pt.id === record.distOriginPointId) roles.push('Poste Origem (Rede)');
        if (pt.id === record.distDestinationPointId) roles.push('Poste Destino (Rede)');
        if (ltPointIdSet.has(pt.id)) roles.push('Ponto da LT');
        if (roles.length === 0) roles.push('Poste Adjacente');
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
          drawProfileHeader(doc, title, subtitle);
        }
      },
    });
  }

  drawProfileFootersAllPages(doc);

  return doc.output('blob');
}
