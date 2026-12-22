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
  const safeZen = Math.max(0.1, Math.min(179.9, parsedZen ?? 90));
  const zRad = (safeZen * Math.PI) / 180;
  const sinZ = Math.sin(zRad);
  const fs = Number.isFinite(row.fsM) ? row.fsM : 0;
  const fi = Number.isFinite(row.fiM) ? row.fiM : 0;
  const fm =
    Number.isFinite(row.fmM) && row.fmM >= 0
      ? row.fmM
      : Number(((fs + fi) / 2).toFixed(3));

  let dh = 0;
  if (Number.isFinite(row.horizontalDistM) && row.horizontalDistM > 0) {
    dh = Number(Math.abs(row.horizontalDistM).toFixed(2));
  } else if (
    Number.isFinite(row.signedDistFromStationM) &&
    row.signedDistFromStationM !== 0
  ) {
    dh = Number(Math.abs(row.signedDistFromStationM).toFixed(2));
  } else {
    // Fallback retroativo apenas para projetos antigos salvos com estádia FS/FI
    const stadia = Math.max(0, fs - fi);
    dh = Number((100 * stadia * sinZ * sinZ).toFixed(2));
  }

  const cotZ = Math.abs(safeZen - 90) < 1e-6 ? 0 : 1 / Math.tan(zRad);
  const deltaZM = Number((Math.abs(dh) * cotZ + hi - fm).toFixed(3));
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
  const parsedZ = parseDmToDeg(row.zenithDms);
  const rawZDeg =
    parsedZ !== null && Number.isFinite(parsedZ) && parsedZ > 0 && parsedZ < 180
      ? parsedZ
      : 90;
  const zDeg = Math.min(179.9, Math.max(0.1, rawZDeg));
  const zRad = (zDeg * Math.PI) / 180;

  let dh = 0;
  if (Number.isFinite(row.horizontalDistM) && row.horizontalDistM > 0) {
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
  const cotZ = Math.abs(zDeg - 90) < 1e-6 ? 0 : 1 / Math.tan(zRad);
  const deltaZM = Number((Math.abs(dh) * cotZ + hi - fm).toFixed(3));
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
  prevPoleCode?: string;
  stationElevationM?: number;
  instrumentHeightM?: number;
  ltLowerCableHeightM?: number;
  distCableHeightM?: number;
}): LtPrordrSightRow[] {
  const stCode = params.stationCode?.trim() || 'E0';
  const prevCode = params.prevPoleCode?.trim() || 'PT-001';
  const stElev = Number(params.stationElevationM ?? 850);
  const hi = Number(params.instrumentHeightM ?? 1.5);
  const ltH = Number(params.ltLowerCableHeightM ?? 14.5);
  const distH = Number(params.distCableHeightM ?? 9.8);
  const baseRows: LtPrordrSightRow[] = [
    {
      id: 'lt-prordr-re-1',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: prevCode,
      sightKind: 'RE',
      ltGroup: '',
      description: 'Ré no poste anterior',
      hzDms: formatDegToDm(0),
      zenithDms: formatDegToDm(90),
      fsM: 1.54,
      fmM: 1.5,
      fiM: 1.46,
      horizontalDistM: 8.0,
      signedDistFromStationM: -8.0,
      deltaZM: 0,
      elevationM: stElev,
      ltCableHeightM: 0,
      distCableHeightM: distH,
    },
    {
      id: 'lt-prordr-fase-1',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: '1ª Fase LT-1',
      sightKind: 'VANTE',
      ltGroup: 'LT-1',
      description: '1ª Fase LT-1',
      hzDms: formatDegToDm(180),
      zenithDms: formatDegToDm(90),
      fsM: 1.535,
      fmM: 1.5,
      fiM: 1.465,
      horizontalDistM: 7.0,
      signedDistFromStationM: 7.0,
      deltaZM: 0,
      elevationM: stElev,
      ltCableHeightM: Number((ltH + 0.35).toFixed(2)),
      distCableHeightM: distH,
    },
    {
      id: 'lt-prordr-eixo-2',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: '2ª Fase LT-1 (Eixo)',
      sightKind: 'VANTE',
      ltGroup: 'LT-1',
      description: '2ª Fase / Eixo Central LT-1',
      hzDms: formatDegToDm(180),
      zenithDms: formatDegToDm(90),
      fsM: 1.54,
      fmM: 1.5,
      fiM: 1.46,
      horizontalDistM: 8.0,
      signedDistFromStationM: 8.0,
      deltaZM: 0,
      elevationM: stElev,
      ltCableHeightM: ltH,
      distCableHeightM: distH,
    },
    {
      id: 'lt-prordr-vante-3',
      stationCode: stCode,
      instrumentHeightM: hi,
      targetCode: '3ª Fase LT-1',
      sightKind: 'VANTE',
      ltGroup: 'LT-1',
      description: '3ª Fase LT-1',
      hzDms: formatDegToDm(180),
      zenithDms: formatDegToDm(90),
      fsM: 1.545,
      fmM: 1.5,
      fiM: 1.455,
      horizontalDistM: 9.0,
      signedDistFromStationM: 9.0,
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
    .filter((r) => r.sightKind !== 'RE' && Number(r.ltCableHeightM) > 0)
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
        label: r.targetCode.trim() || `${idx + 1}ª Fase`,
        ltGroup: r.ltGroup || 'LT-1',
        description: r.description ?? r.targetCode,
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

export interface DrawHighwayIllustratedProfilePdfOptions {
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  profile: HighwayTransversalProfile;
  metrics: ReturnType<typeof computeHighwayCrossingMetrics>;
  compact?: boolean;
}

/**
 * Desenha o Perfil Transversal Ilustrado da Faixa DER/DNIT no jsPDF:
 * - Eixo Y com grade horizontal (dZ relativo a E0 = 0,00 m) e exagero vertical automático;
 * - Solo preenchido em tom bege/cinza claro abaixo da linha do terreno;
 * - Pista/asfalto destacada entre Borda 1 e Borda 2 + linha tracejada no Eixo da Rodovia;
 * - Postes com cruzeta simples e cabo aéreo com leve flecha parabólica;
 * - Rótulos técnicos sem sobreposição (dist., dZ/Cota Z e ângulo Z quando PRORDR).
 */
export function drawHighwayIllustratedProfilePdf(
  doc: jsPDF,
  opts: DrawHighwayIllustratedProfilePdfOptions,
): void {
  const { boxX, boxY, boxW, boxH, profile, metrics, compact = false } = opts;
  const pts = metrics.orderedPoints;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.rect(boxX, boxY, boxW, boxH, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  drawFittedSingleLineText(
    doc,
    compact
      ? `PERFIL ILUSTRADO (${pts.length} PT)`
      : `PERFIL TRANSVERSAL ILUSTRADO — ${profile.name} (${pts.length} PONTO${pts.length === 1 ? '' : 'S'})`,
    boxX + 3,
    boxY + 4.4,
    boxW * 0.56,
    compact ? 5.8 : 7.0,
    4.4,
  );
  const badgeCol: [number, number, number] = profile.terrainOnly
    ? [14, 116, 144]
    : metrics.isCompliant
      ? [22, 163, 74]
      : [220, 38, 38];
  doc.setTextColor(...badgeCol);
  drawFittedSingleLineText(
    doc,
    profile.terrainOnly
      ? 'Apenas Perfil do Terreno (Sem Travessia)'
      : `Eixo H=${metrics.axisClearanceM.toFixed(2)}m (Min ${metrics.minRequiredClearanceM.toFixed(2)}m) -> ${metrics.isCompliant ? 'CONFORME' : 'CORRIGIR'}`,
    boxX + boxW - 3,
    boxY + 4.4,
    boxW * 0.42,
    compact ? 5.5 : 6.6,
    4.2,
    'right',
  );

  if (pts.length < 2) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(compact ? 6.5 : 8.0);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Adicione ao menos 2 pontos para desenhar o perfil transversal.',
      boxX + boxW / 2,
      boxY + boxH / 2 + 1,
      { align: 'center' },
    );
    return;
  }

  const ds = pts.map((p) => p.distFromStartM);
  const minD = Math.min(...ds);
  const maxD = Math.max(...ds);
  const spanD = Math.max(1, maxD - minD);

  const stationPt =
    pts.find((p) => p.id === 'hpt-prordr-station') ??
    pts.find((p) => Math.abs(p.distFromStartM) < 0.01) ??
    pts[0];
  const baseElev =
    profile.inputMode === 'TOTAL_STATION_PRORDR'
      ? (profile.stationElevationM ?? stationPt.elevationM)
      : stationPt.elevationM;

  const relZs = pts.map((p) => p.elevationM - baseElev);
  const minRelZ = Math.min(...relZs, 0);
  const maxRelZ = Math.max(...relZs, 0);
  const terrainRange = Math.max(0.01, maxRelZ - minRelZ);
  const terrainExag =
    terrainRange > 0.02 && terrainRange < 2.5
      ? Number(Math.min(3.5, 2.2 / terrainRange).toFixed(1))
      : 1.0;

  const plotLeft = boxX + (compact ? 12 : 17);
  const plotRight = boxX + boxW - (compact ? 7 : 10);
  const plotTop = boxY + (compact ? 8.5 : 10.5);
  const plotBottom = boxY + boxH - (compact ? 9.5 : 12.5);
  const plotH = plotBottom - plotTop;
  const terrainBandBottom = plotBottom - (compact ? 3.5 : 5);
  const terrainBandTop = plotBottom - plotH * 0.42;

  const toX = (d: number) => plotLeft + ((d - minD) / spanD) * (plotRight - plotLeft);
  const exMinZ = minRelZ * terrainExag;
  const exMaxZ = maxRelZ * terrainExag;
  const exSpan = Math.max(0.5, exMaxZ - exMinZ);
  const groundPad = Math.max(0.15, exSpan * 0.15);
  const toGroundY = (elevM: number) => {
    const rel = (elevM - baseElev) * terrainExag;
    const norm = (rel - (exMinZ - groundPad)) / (exSpan + groundPad * 2);
    return terrainBandBottom - norm * (terrainBandBottom - terrainBandTop);
  };

  // Eixo Y e grade horizontal (dZ relativo a E0 = 0,00 m)
  const gridSteps = 3;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  for (let i = 0; i <= gridSteps; i += 1) {
    const t = i / gridSteps;
    const gy = terrainBandBottom - t * (terrainBandBottom - terrainBandTop);
    doc.line(plotLeft, gy, plotRight, gy);
    const valRel = (exMinZ - groundPad + t * (exSpan + groundPad * 2)) / terrainExag;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(compact ? 3.6 : 4.3);
    doc.setTextColor(100, 116, 139);
    const sign = valRel > 0.005 ? '+' : '';
    doc.text(`${sign}${valRel.toFixed(2)}m`, plotLeft - 1.2, gy + 0.9, { align: 'right' });
  }
  if (terrainExag > 1.1) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 3.5 : 4.2);
    doc.setTextColor(14, 116, 144);
    doc.text(`Exag. Vert. ${terrainExag.toFixed(1)}x`, plotRight, plotTop - 0.8, {
      align: 'right',
    });
  }

  // Solo / terreno preenchido (tom bege/cinza claro) usando triângulos seguros no jsPDF
  doc.setFillColor(235, 229, 217);
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const x1 = toX(a.distFromStartM);
    const y1 = toGroundY(a.elevationM);
    const x2 = toX(b.distFromStartM);
    const y2 = toGroundY(b.elevationM);
    doc.triangle(x1, y1, x2, y2, x2, plotBottom, 'F');
    doc.triangle(x1, y1, x2, plotBottom, x1, plotBottom, 'F');
  }

  // Linha do contorno do terreno
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.55);
  for (let i = 0; i < pts.length - 1; i += 1) {
    doc.line(
      toX(pts[i].distFromStartM),
      toGroundY(pts[i].elevationM),
      toX(pts[i + 1].distFromStartM),
      toGroundY(pts[i + 1].elevationM),
    );
  }

  // Pista / Asfalto entre Borda da Pista 1 e Borda da Pista 2
  const edge1 =
    pts.find((p) => p.role === 'BORDA_PISTA_1') ??
    pts.find((p) => p.label.toLowerCase().includes('borda') && p.label.includes('1'));
  const edge2 =
    pts.find((p) => p.role === 'BORDA_PISTA_2') ??
    pts.find((p) => p.label.toLowerCase().includes('borda') && p.label.includes('2'));
  if (edge1 && edge2 && edge1 !== edge2) {
    const ex1 = toX(edge1.distFromStartM);
    const ey1 = toGroundY(edge1.elevationM);
    const ex2 = toX(edge2.distFromStartM);
    const ey2 = toGroundY(edge2.elevationM);
    const roadThick = compact ? 1.8 : 2.6;
    doc.setFillColor(51, 65, 85);
    doc.triangle(ex1, ey1 - 0.3, ex2, ey2 - 0.3, ex2, ey2 + roadThick, 'F');
    doc.triangle(ex1, ey1 - 0.3, ex2, ey2 + roadThick, ex1, ey1 + roadThick, 'F');
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.4);
    doc.line(ex1, ey1 - 0.3, ex2, ey2 - 0.3);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 3.3 : 4.0);
    doc.setTextColor(255, 255, 255);
    doc.text('ASFALTO', (ex1 + ex2) / 2, (ey1 + ey2) / 2 + roadThick * 0.65, {
      align: 'center',
    });
  }

  // Linha tracejada amarela/laranja no Eixo da Rodovia
  const axisPt =
    pts.find((p) => p.role === 'EIXO_RODOVIA') ??
    pts.find((p) => p.label.toLowerCase().includes('eixo')) ??
    pts[Math.floor(pts.length / 2)];
  const axX = toX(axisPt.distFromStartM);
  const axGY = toGroundY(axisPt.elevationM);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([1.4, 1.1], 0);
  }
  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.5);
  doc.line(axX, plotTop + 2, axX, plotBottom);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([], 0);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 3.5 : 4.2);
  doc.setTextColor(180, 83, 9);
  doc.text('EIXO', axX, plotTop + 1.5, { align: 'center' });

  // Postes sobre o terreno com cruzeta simples e cabo aéreo com leve flecha
  const isTerrainOnly = profile.terrainOnly === true;
  const allSupportPts = pts.filter((p) => typeof p.lowestCableHeightM === 'number');
  const supportPts = isTerrainOnly ? allSupportPts.slice(0, 1) : allSupportPts;
  const maxCableH = Math.max(
    9.5,
    ...supportPts.map((p) => p.lowestCableHeightM ?? 0),
  );
  const poleTopY = (p: HighwayProfilePoint) => {
    const gy = toGroundY(p.elevationM);
    const hPx = Math.max(10, Math.min(plotH * 0.48, ((p.lowestCableHeightM ?? 9.5) / maxCableH) * (plotH * 0.44)));
    return Math.max(plotTop + 3.5, gy - hPx);
  };

  supportPts.forEach((sp) => {
    const sx = toX(sp.distFromStartM);
    const gy = toGroundY(sp.elevationM);
    const ty = poleTopY(sp);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(compact ? 0.9 : 1.15);
    doc.line(sx, gy, sx, ty);
    if (!isTerrainOnly) {
      doc.setLineWidth(compact ? 0.5 : 0.65);
      doc.line(sx - (compact ? 2.2 : 3.2), ty + 0.8, sx + (compact ? 2.2 : 3.2), ty + 0.8);
      doc.setFillColor(37, 99, 235);
      doc.circle(sx, ty + 0.8, compact ? 0.75 : 0.95, 'F');
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 3.6 : 4.3);
    doc.setTextColor(15, 23, 42);
    doc.text(sp.poleCode || 'E0', sx, Math.max(plotTop + 2.5, ty - 1.2), {
      align: 'center',
    });
  });

  if (!isTerrainOnly && supportPts.length >= 2) {
    const sup1 = supportPts[0];
    const sup2 = supportPts[supportPts.length - 1];
    const xA = toX(sup1.distFromStartM);
    const yA = poleTopY(sup1) + 0.8;
    const xB = toX(sup2.distFromStartM);
    const yB = poleTopY(sup2) + 0.8;
    const sagPx = compact ? 3.2 : 4.8;
    doc.setDrawColor(220, 38, 38);
    doc.setLineWidth(compact ? 0.55 : 0.75);
    const segs = 16;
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

    // Gabarito vertical no eixo
    const tAx = Math.max(0, Math.min(1, (axX - xA) / Math.max(1, xB - xA)));
    const axCableY = yA + (yB - yA) * tAx + 4 * sagPx * tAx * (1 - tAx);
    doc.setDrawColor(...badgeCol);
    doc.setLineWidth(0.5);
    doc.line(axX, axCableY, axX, axGY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 3.8 : 4.5);
    doc.setTextColor(...badgeCol);
    doc.text(
      `H=${metrics.axisClearanceM.toFixed(2)}m`,
      axX + 1.5,
      (axCableY + axGY) / 2,
      { align: 'left' },
    );
  }

  // Rótulos em cada ponto (dist., dZ/Cota Z e ângulo Z quando PRORDR)
  const prordrMap = new Map<string, HighwayPrordrSightRow>();
  if (profile.prordrRows) {
    profile.prordrRows.forEach((r) => prordrMap.set(r.id, r));
  }

  let lastLblX = -999;
  pts.forEach((p, idx) => {
    const px = toX(p.distFromStartM);
    const py = toGroundY(p.elevationM);
    doc.setFillColor(14, 165, 233);
    doc.circle(px, py, compact ? 0.95 : 1.15, 'F');
    const stagger = Math.abs(px - lastLblX) < (compact ? 11 : 16) ? (idx % 2 === 0 ? 0 : compact ? 2.8 : 3.6) : 0;
    lastLblX = px;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 3.5 : 4.2);
    doc.setTextColor(15, 23, 42);
    doc.text(`${p.distFromStartM.toFixed(1)}m`, px, plotBottom + (compact ? 3.0 : 3.6) + stagger, {
      align: 'center',
    });

    const dzVal = p.elevationM - baseElev;
    const dzStr =
      profile.inputMode === 'TOTAL_STATION_PRORDR'
        ? `${dzVal >= 0 ? '+' : ''}${dzVal.toFixed(2)}m`
        : `${p.elevationM.toFixed(1)}m`;
    const prRow = p.prordrRowId ? prordrMap.get(p.prordrRowId) : undefined;
    const subStr = prRow ? `${dzStr} Z:${prRow.zenithDms}` : dzStr;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(compact ? 3.1 : 3.8);
    doc.setTextColor(71, 85, 105);
    doc.text(subStr, px, plotBottom + (compact ? 5.6 : 6.7) + stagger, {
      align: 'center',
    });
  });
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

  transversalProfiles.forEach((rawProf, pIdx) => {
    const prof: HighwayTransversalProfile =
      rawProf.inputMode === 'TOTAL_STATION_PRORDR' && rawProf.prordrRows?.length
        ? (() => {
            const stElev = rawProf.stationElevationM ?? 850;
            const recomputedRows = rawProf.prordrRows.map((r) =>
              computeHighwayPrordrSightRow(r, stElev),
            );
            return {
              ...rawProf,
              prordrRows: recomputedRows,
              points: buildHighwayProfilePointsFromPrordr(recomputedRows, {
                stationCode: rawProf.stationCode || 'E0 (Poste)',
                stationElevationM: stElev,
                stationCableHeightM: rawProf.stationCableHeightM,
                centerLat: project.centerLat,
                centerLng: project.centerLng,
                utmZone: project.utmZone,
                utmHemisphere: project.utmHemisphere,
              }),
            };
          })()
        : rawProf;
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

    // Gráfico vetorial transversal ilustrado (273mm x 66mm)
    const boxX = 12;
    const boxW = 273;
    const boxH = 66;
    drawHighwayIllustratedProfilePdf(doc, {
      boxX,
      boxY: curY,
      boxW,
      boxH,
      profile: prof,
      metrics,
      compact: false,
    });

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
        head: [['Estação', 'HI (m)', 'Visado', 'Tipo', 'Hz (DM)', 'Z (DM)', 'FM (m)', 'DH / Dist. (m)', 'dZ (m)', 'Cota Z (m)']],
        body: prof.prordrRows.map((r) => [
          r.stationCode,
          r.instrumentHeightM.toFixed(3),
          r.targetCode,
          r.sightKind === 'RE' ? 'Ré' : 'Vante',
          r.hzDms,
          r.zenithDms,
          r.fmM.toFixed(3),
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

export interface LtLongitudinalPoleSlot {
  point?: SurveyPoint;
  code: string;
  roleLabel: string;
  statusLabel?: string;
  nominalHeightM: number;
  signedDistM: number;
  displayLabel: string;
}

export interface LtLongitudinalPolesResult {
  prev: LtLongitudinalPoleSlot;
  origin: LtLongitudinalPoleSlot;
  dest: LtLongitudinalPoleSlot;
  next: LtLongitudinalPoleSlot;
  distFreeHeightM: number;
  isPoleCalculated: boolean;
}

/**
 * Altura útil livre de montagem da rede após engastamento padrão:
 * alturaLivre = L - (L / 10 + 0.60)
 * Ex.: poste 11 m -> 9.30 m; poste 12 m -> 10.20 m.
 */
export function computePoleFreeMountingHeightM(poleHeightM: number): number {
  const L = Number(poleHeightM);
  if (!Number.isFinite(L) || L <= 0) return 0;
  const embedmentM = L / 10 + 0.6;
  return Number(Math.max(0, L - embedmentM).toFixed(2));
}

function fmtPtBrNum(val: number, decimals = 2): string {
  return val.toFixed(decimals).replace('.', ',');
}

/**
 * Resolve a sequência longitudinal de 4 postes sobre o solo para a Travessia LT:
 * PT-001 (Anterior / Ré) -> PT-002 (Origem 0,00 m E0) -> PT-003 (Destino) -> PT-004 (Posterior)
 */
export function resolveLtLongitudinalPoles(
  record: Pick<
    TransmissionCrossingRecord,
    | 'distPrevPointId'
    | 'distOriginPointId'
    | 'distDestinationPointId'
    | 'distNextPointId'
    | 'ltPointIds'
    | 'distCableHeightM'
    | 'distHeightCalculatedFromPole'
    | 'ltTrackPoints'
  >,
  points: SurveyPoint[],
): LtLongitudinalPolesResult {
  const ltIdSet = new Set(record.ltPointIds ?? []);
  const sortedNetPoints = [...points]
    .filter((p) => !ltIdSet.has(p.id))
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber);

  const originPt = points.find((p) => p.id === record.distOriginPointId);
  const destPt = points.find((p) => p.id === record.distDestinationPointId);

  let prevPt = record.distPrevPointId
    ? points.find((p) => p.id === record.distPrevPointId)
    : undefined;
  if (!prevPt && originPt) {
    const originIdx = sortedNetPoints.findIndex((p) => p.id === originPt.id);
    if (originIdx > 0) {
      const candidate = sortedNetPoints[originIdx - 1];
      if (candidate.id !== destPt?.id) prevPt = candidate;
    }
  }

  let nextPt = record.distNextPointId
    ? points.find((p) => p.id === record.distNextPointId)
    : undefined;
  if (!nextPt && destPt) {
    const destIdx = sortedNetPoints.findIndex((p) => p.id === destPt.id);
    if (destIdx >= 0 && destIdx < sortedNetPoints.length - 1) {
      const candidate = sortedNetPoints[destIdx + 1];
      if (candidate.id !== originPt?.id) nextPt = candidate;
    }
  }

  const originRawH = Number(originPt?.poleHeightM ?? 0);
  const destRawH = Number(destPt?.poleHeightM ?? 0);
  const prevRawH = Number(prevPt?.poleHeightM ?? 0);
  const nextRawH = Number(nextPt?.poleHeightM ?? 0);

  const originH = Number.isFinite(originRawH) && originRawH > 0 ? originRawH : 11;
  const destH = Number.isFinite(destRawH) && destRawH > 0 ? destRawH : originH;
  const prevH = Number.isFinite(prevRawH) && prevRawH > 0 ? prevRawH : originH;
  const nextH = Number.isFinite(nextRawH) && nextRawH > 0 ? nextRawH : destH;

  const negTrackDist = (record.ltTrackPoints ?? [])
    .map((t) => t.distFromTrack1M)
    .find((d) => Number.isFinite(d) && d < -0.05);

  const prevSignedDistM =
    prevPt && originPt
      ? -Number(Math.max(1, utmDistanceM(prevPt, originPt)).toFixed(2))
      : typeof negTrackDist === 'number'
        ? Number(negTrackDist.toFixed(2))
        : -8.0;

  const destSignedDistM =
    originPt && destPt
      ? Number(Math.max(1, utmDistanceM(originPt, destPt)).toFixed(2))
      : 25.0;

  const nextSignedDistM =
    destPt && nextPt
      ? Number((destSignedDistM + Math.max(1, utmDistanceM(destPt, nextPt))).toFixed(2))
      : Number((destSignedDistM + 12.0).toFixed(2));

  const prevCode = prevPt?.code ?? 'PT-001';
  const originCode = originPt?.code ?? 'PT-002';
  const destCode = destPt?.code ?? 'PT-003';
  const nextCode = nextPt?.code ?? 'PT-004';
  const destStatusLabel =
    destPt?.status === 'IMPLANTAR'
      ? 'Projetado'
      : destPt?.status === 'RETIRAR'
        ? 'Retirar'
        : destPt?.status === 'DESLOCAR'
          ? 'Deslocar'
          : 'Existente';

  const derivedFromPole =
    record.distHeightCalculatedFromPole ?? Boolean(originRawH > 0 || destRawH > 0);
  const rawFreeH =
    originRawH > 0
      ? computePoleFreeMountingHeightM(originRawH)
      : destRawH > 0
        ? computePoleFreeMountingHeightM(destRawH)
        : 9.3;
  const distFreeHeightM =
    Number.isFinite(record.distCableHeightM) && record.distCableHeightM > 0
      ? Number(record.distCableHeightM.toFixed(2))
      : rawFreeH;

  return {
    prev: {
      point: prevPt,
      code: prevCode,
      roleLabel: 'Poste Anterior / Ré',
      nominalHeightM: prevH,
      signedDistM: prevSignedDistM,
      displayLabel: `${prevCode} (Poste Anterior / Ré — ${prevH} m)*`,
    },
    origin: {
      point: originPt,
      code: originCode,
      roleLabel: 'Poste Origem',
      nominalHeightM: originH,
      signedDistM: 0,
      displayLabel: `${originCode} (Poste Origem — 0,00 m E0)*`,
    },
    dest: {
      point: destPt,
      code: destCode,
      roleLabel: 'Poste Destino',
      statusLabel: destStatusLabel,
      nominalHeightM: destH,
      signedDistM: destSignedDistM,
      displayLabel: `${destCode} (Poste Destino — ${destStatusLabel} ${destH} m)*`,
    },
    next: {
      point: nextPt,
      code: nextCode,
      roleLabel: 'Poste Posterior',
      nominalHeightM: nextH,
      signedDistM: nextSignedDistM,
      displayLabel: `${nextCode} (Poste Posterior — ${nextH} m)*`,
    },
    distFreeHeightM,
    isPoleCalculated: derivedFromPole,
  };
}

export interface DrawLtPerspectiveProfilePdfOptions {
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  record: TransmissionCrossingRecord;
  points: SurveyPoint[];
  metrics: ReturnType<typeof computeLtThreeTrackMetrics>;
  compact?: boolean;
}

/**
 * Desenha o perfil longitudinal em perspectiva da Travessia LT no jsPDF:
 * - Sequência de 4 postes sobre a linha do solo (PT-001 -> PT-002 E0 -> PT-003 -> PT-004);
 * - Cabo contínuo da rede de distribuição com leve flecha parabólica;
 * - Cabos da LT em perspectiva estritamente no meio do vão entre Origem e Destino;
 * - Cotas horizontais acumuladas escalonadas saindo de 0,00 m (E0);
 * - Folga vertical ΔV em destaque com parecer.
 */
export function drawLtLongitudinalPerspectiveProfilePdf(
  doc: jsPDF,
  opts: DrawLtPerspectiveProfilePdfOptions,
): void {
  const { boxX, boxY, boxW, boxH, record, points, metrics, compact = false } = opts;
  const poles = resolveLtLongitudinalPoles(
    {
      ...record,
      ltTrackPoints: metrics.orderedTracks,
    },
    points,
  );

  const minActual =
    metrics.orderedTracks.length > 0
      ? metrics.minActualClearanceM
      : record.actualClearanceM;
  const minReq = metrics.minRequiredClearanceM;
  const compliant =
    metrics.orderedTracks.length > 0
      ? metrics.isCompliant
      : record.isCompliant;

  const sortedTracks = [...metrics.orderedTracks].sort(
    (a, b) => a.distFromTrack1M - b.distFromTrack1M,
  );

  // Fundo e borda
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.rect(boxX, boxY, boxW, boxH, 'FD');

  // Cabeçalho do gráfico
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  const netTitle = `${poles.origin.code} -> ${poles.dest.code}`;
  drawFittedSingleLineText(
    doc,
    compact
      ? `PERFIL LONG. PERSPECTIVA — ${netTitle} x LT ${record.ltVoltageKv} kV`
      : `PERFIL LONGITUDINAL EM PERSPECTIVA — REDE ${netTitle} x LT ${record.ltVoltageKv} kV`,
    boxX + 3,
    boxY + 4.8,
    boxW * 0.62,
    compact ? 6.0 : 7.3,
    4.6,
  );
  doc.setTextColor(compliant ? 22 : 220, compliant ? 163 : 38, compliant ? 74 : 38);
  drawFittedSingleLineText(
    doc,
    `DV=${minActual.toFixed(2)}m* (Exig. ${minReq.toFixed(2)}m) -> ${compliant ? 'CONFORME' : 'NAO CONFORME'}`,
    boxX + boxW - 3,
    boxY + 4.8,
    boxW * 0.36,
    compact ? 5.7 : 7.0,
    4.4,
    'right',
  );

  // Geometria interna
  const trackCount = sortedTracks.length;
  const stepGap = compact
    ? Math.max(2.6, Math.min(3.5, 11 / Math.max(1, trackCount)))
    : Math.max(3.1, Math.min(4.8, 19 / Math.max(1, trackCount)));
  const bottomCotasH = compact
    ? Math.max(15, 10 + trackCount * stepGap)
    : Math.max(24, 14 + trackCount * stepGap);
  const topHeaderH = compact ? 10.5 : 13.5;

  const groundY = boxY + boxH - bottomCotasH;
  const plotLeft = boxX + (compact ? 6 : 12);
  const plotRight = boxX + boxW - (compact ? 6 : 12);
  const plotW = plotRight - plotLeft;

  const xP1 = plotLeft + 0.06 * plotW;
  const xP2 = plotLeft + 0.25 * plotW; // 0,00 m (E0)
  const xP3 = plotLeft + 0.77 * plotW;
  const xP4 = plotLeft + 0.94 * plotW;
  const spanPx = xP3 - xP2;

  const distCableH = poles.distFreeHeightM;
  const maxCableH = Math.max(
    distCableH + 6,
    record.ltLowerCableHeightM + 3,
    ...sortedTracks.map((t) => Math.max(t.ltCableHeightM, t.distCableHeightM) + 2.5),
    18,
  );
  const usablePlotH = Math.max(22, groundY - (boxY + topHeaderH));
  const toY = (hM: number) => groundY - (Math.max(0, hM) / maxCableH) * usablePlotH;

  // Linha do solo
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.5);
  doc.line(plotLeft - 2, groundY, plotRight + 2, groundY);

  // Linha vertical tracejada de referência 0,00 m (E0)
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([1.2, 1.2], 0);
  }
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.25);
  doc.line(xP2, groundY, xP2, boxY + boxH - 2);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([], 0);
  }

  // Cabo contínuo da rede de distribuição com leve flecha parabólica pelos 4 postes
  const yDistTop = toY(distCableH);
  const drawSaggedSpan = (xA: number, xB: number, sagPx: number) => {
    const steps = 16;
    for (let s = 0; s < steps; s += 1) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const xa = xA + (xB - xA) * t0;
      const xb = xA + (xB - xA) * t1;
      const ya = yDistTop + 4 * sagPx * t0 * (1 - t0);
      const yb = yDistTop + 4 * sagPx * t1 * (1 - t1);
      doc.line(xa, ya, xb, yb);
    }
  };

  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(compact ? 0.65 : 0.85);
  drawSaggedSpan(xP1, xP2, compact ? 1.8 : 2.6);
  drawSaggedSpan(xP2, xP3, compact ? 2.8 : 4.2);
  drawSaggedSpan(xP3, xP4, compact ? 1.8 : 2.6);

  // 4 Postes sobre a linha do solo
  const poleSpecs: Array<{ x: number; slot: LtLongitudinalPoleSlot; shortRole: string }> = [
    { x: xP1, slot: poles.prev, shortRole: `${poles.prev.nominalHeightM}m*` },
    { x: xP2, slot: poles.origin, shortRole: `0,00m E0` },
    { x: xP3, slot: poles.dest, shortRole: `${poles.dest.statusLabel ?? 'Exist.'} ${poles.dest.nominalHeightM}m*` },
    { x: xP4, slot: poles.next, shortRole: `${poles.next.nominalHeightM}m*` },
  ];

  poleSpecs.forEach(({ x, slot, shortRole }) => {
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(compact ? 0.9 : 1.15);
    doc.line(x, groundY, x, yDistTop - 0.8);
    // Pequena cruzeta
    doc.setLineWidth(compact ? 0.55 : 0.7);
    doc.line(x - (compact ? 2.2 : 3.2), yDistTop, x + (compact ? 2.2 : 3.2), yDistTop);
    doc.setFillColor(37, 99, 235);
    doc.circle(x, yDistTop, compact ? 0.9 : 1.15, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 4.3 : 5.2);
    doc.setTextColor(15, 23, 42);
    doc.text(slot.code, x, groundY + (compact ? 2.9 : 3.5), { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(compact ? 3.8 : 4.5);
    doc.setTextColor(71, 85, 105);
    doc.text(shortRole, x, groundY + (compact ? 5.2 : 6.4), { align: 'center' });
  });

  // Rótulo da altura da rede de distribuição
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 4.3 : 5.3);
  doc.setTextColor(29, 78, 216);
  doc.text(
    `Altura: ${fmtPtBrNum(distCableH)} m*`,
    xP2 + spanPx * 0.14,
    Math.min(groundY - 2, yDistTop + (compact ? 5.2 : 6.5)),
    { align: 'center' },
  );

  // Cota negativa à esquerda (PT-001 até PT-002)
  const leftDimY = groundY + (compact ? 8.2 : 10.2);
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.3);
  doc.line(xP1, leftDimY, xP2, leftDimY);
  doc.line(xP1, leftDimY - 1.1, xP1, leftDimY + 1.1);
  doc.line(xP2, leftDimY - 1.1, xP2, leftDimY + 1.1);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 3.9 : 4.8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    `${poles.prev.code} (${fmtPtBrNum(poles.prev.signedDistM)} m)`,
    (xP1 + xP2) / 2,
    leftDimY + (compact ? 2.4 : 3.0),
    { align: 'center' },
  );

  // Cabos da LT em perspectiva estritamente no meio do vão entre PT-002 e PT-003
  const corridorLeft = xP2 + 0.22 * spanPx;
  const corridorRight = xP3 - 0.22 * spanPx;
  const corridorCenter = (corridorLeft + corridorRight) / 2;
  const clampMinX = xP2 + 0.13 * spanPx;
  const clampMaxX = xP3 - 0.13 * spanPx;

  // Banner da LT centralizado acima do vão central (suporta múltiplas LTs)
  const ltGroupsList = record.ltGroups && record.ltGroups.length > 0
    ? record.ltGroups
    : [{ id: 'LT-1', name: `LT ${record.ltVoltageKv} kV`, voltageKv: record.ltVoltageKv }];
  const bannerTxt =
    ltGroupsList.length > 1
      ? ltGroupsList.map((g) => `${g.id} ${g.voltageKv} kV`).join('  +  ')
      : `LINHA DE TRANSMISSAO LT ${record.ltVoltageKv} kV`;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 4.4 : 5.5);
  doc.setTextColor(180, 83, 9);
  doc.text(
    bannerTxt,
    corridorCenter,
    boxY + (compact ? 8.4 : 10.2),
    { align: 'center' },
  );

  if (sortedTracks.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(compact ? 5.2 : 7.0);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Nenhum cabo/faixa adicionado ao vão.',
      corridorCenter,
      (yDistTop + boxY + topHeaderH) / 2 + 2,
      { align: 'center' },
    );
    return;
  }

  const innerLeft = corridorLeft + (corridorRight - corridorLeft) * 0.12;
  const innerRight = corridorRight - (corridorRight - corridorLeft) * 0.12;
  const dxPersp = compact ? Math.min(7.5, spanPx * 0.09) : Math.min(13, spanPx * 0.1);
  const dyPersp = compact ? 3.8 : 6.2;

  let minGapEntry: { cx: number; yLt: number; yDistMid: number; dv: number } | null = null;

  sortedTracks.forEach((tr, idx) => {
    const frac = sortedTracks.length === 1 ? 0.5 : idx / (sortedTracks.length - 1);
    const cx = innerLeft + (innerRight - innerLeft) * frac;
    const yLt = toY(tr.ltCableHeightM);
    const spanT = (cx - xP2) / spanPx;
    const sagPx = compact ? 2.8 : 4.2;
    const yDistMid = toY(tr.distCableHeightM) + 4 * sagPx * spanT * (1 - spanT);

    // Garante que o cabo em perspectiva nunca encoste nem passe sobre PT-002 ou PT-003
    const x1 = Math.max(clampMinX, cx - dxPersp);
    const x2 = Math.min(clampMaxX, cx + dxPersp);
    const y1 = Math.max(boxY + topHeaderH - 1.5, yLt - dyPersp);
    const y2 = Math.min(groundY - 4, yLt + dyPersp);

    const grpIdx = Math.max(0, ltGroupsList.findIndex((g) => g.id === (tr.ltGroup || 'LT-1')));
    const grpRgb: [number, number, number] =
      grpIdx % 3 === 1 ? [147, 51, 234] : grpIdx % 3 === 2 ? [14, 116, 144] : [217, 119, 6];
    doc.setDrawColor(...grpRgb);
    doc.setLineWidth(compact ? 0.55 : 0.75);
    doc.line(x1, y1, x2, y2);

    doc.setFillColor(217, 119, 6);
    doc.circle(cx, yLt, compact ? 1.15 : 1.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 3.8 : 4.7);
    doc.setTextColor(120, 53, 15);
    doc.text(`${fmtPtBrNum(tr.ltCableHeightM, 1)}m`, cx, Math.max(boxY + topHeaderH, yLt - (compact ? 2.1 : 2.8)), {
      align: 'center',
    });

    // Linha de chamada vertical pontilhada descendo para a cota escalonada na base
    const dimY = groundY + (compact ? 7.8 : 10.2) + idx * stepGap;
    if (typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([0.9, 1.0], 0);
    }
    doc.setDrawColor(100, 116, 139);
    doc.setLineWidth(0.22);
    doc.line(cx, yLt + 1.2, cx, dimY);
    if (typeof doc.setLineDashPattern === 'function') {
      doc.setLineDashPattern([], 0);
    }

    // Cota horizontal acumulada em escada saindo de 0,00 m (xP2)
    doc.setDrawColor(71, 85, 105);
    doc.setLineWidth(0.28);
    doc.line(xP2, dimY, cx, dimY);
    doc.line(xP2, dimY - 0.9, xP2, dimY + 0.9);
    doc.line(cx, dimY - 0.9, cx, dimY + 0.9);

    const shortLbl = tr.label.length > (compact ? 14 : 22)
      ? `${tr.label.slice(0, compact ? 12 : 20)}...`
      : tr.label;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(compact ? 3.6 : 4.4);
    doc.setTextColor(30, 41, 59);
    doc.text(
      `${fmtPtBrNum(tr.distFromTrack1M)} m (${shortLbl})`,
      cx + 1.4,
      dimY + (compact ? 0.9 : 1.1),
      { align: 'left' },
    );

    if (!minGapEntry || tr.verticalClearanceM < minGapEntry.dv) {
      minGapEntry = { cx, yLt, yDistMid, dv: tr.verticalClearanceM };
    }
  });

  // Cota vertical ΔV em destaque no ponto crítico
  if (minGapEntry) {
    const gap = minGapEntry as { cx: number; yLt: number; yDistMid: number; dv: number };
    const col: [number, number, number] = compliant ? [22, 163, 74] : [220, 38, 38];
    doc.setDrawColor(...col);
    doc.setLineWidth(compact ? 0.55 : 0.75);
    doc.line(gap.cx, gap.yLt + 1.5, gap.cx, gap.yDistMid - 0.5);
    // Pequenas setas verticais
    doc.line(gap.cx - 1.1, gap.yLt + 2.8, gap.cx, gap.yLt + 1.4);
    doc.line(gap.cx + 1.1, gap.yLt + 2.8, gap.cx, gap.yLt + 1.4);
    doc.line(gap.cx - 1.1, gap.yDistMid - 1.8, gap.cx, gap.yDistMid - 0.4);
    doc.line(gap.cx + 1.1, gap.yDistMid - 1.8, gap.cx, gap.yDistMid - 0.4);

    const midY = (gap.yLt + gap.yDistMid) / 2;
    const badgeTxt = `DV = ${gap.dv.toFixed(2)} m* (Exig.: ${minReq.toFixed(2)} m) -> ${compliant ? 'CONFORME' : 'NAO CONFORME'}`;
    const badgeW = compact ? 50 : 66;
    const badgeH = compact ? 4.4 : 5.4;
    const bx = Math.min(boxX + boxW - badgeW - 2, Math.max(boxX + 2, corridorCenter - badgeW / 2));
    const by = Math.min(groundY - badgeH - 1.5, Math.max(boxY + topHeaderH, midY - badgeH / 2));
    doc.setFillColor(compliant ? 240 : 254, compliant ? 253 : 242, compliant ? 244 : 242);
    doc.setDrawColor(...col);
    doc.setLineWidth(0.3);
    doc.rect(bx, by, badgeW, badgeH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...col);
    drawFittedSingleLineText(
      doc,
      badgeTxt,
      bx + badgeW / 2,
      by + (compact ? 3.0 : 3.7),
      badgeW - 2,
      compact ? 4.0 : 4.8,
      3.4,
      'center',
    );
  }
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

  // Gráfico Vetorial do Perfil Longitudinal em Perspectiva (4 postes + cabos LT no meio do vão + cotas acumuladas)
  let curY = getLastAutoTableY(doc, startY + 22) + 4;
  const boxX = 12;
  const boxW = 273;
  const boxH = 82;
  drawLtLongitudinalPerspectiveProfilePdf(doc, {
    boxX,
    boxY: curY,
    boxW,
    boxH,
    record,
    points,
    metrics,
    compact: false,
  });
  curY += boxH + 4;

  // Tabela dinâmica de Cabos / Faixas
  if (metrics.orderedTracks.length > 0) {
    autoTable(doc, {
      startY: curY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [['#', 'Cabo / Faixa', 'Fonte', 'Dist. (m)', 'Cota Z (m)', 'Cabo LT (m)', 'Altura Rede Dist. (m)*', 'Folga ΔV (m)*', 'Status']],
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

  // Tabela PRORDR completa abaixo do perfil no PDF (todas as colunas padrão + LT + Descrição/Observação)
  const prordrSourceRows: LtPrordrSightRow[] =
    record.prordrRows && record.prordrRows.length > 0
      ? record.prordrRows
      : createDefaultLtPrordrRows({
          stationCode: record.stationCode || originPt?.code || 'E0',
          prevPoleCode: points.find((p) => p.id === record.distPrevPointId)?.code || 'PT-001',
          stationElevationM: record.stationElevationM ?? originPt?.elevation ?? 850,
          instrumentHeightM: record.stationInstrumentHeightM ?? 1.5,
          ltLowerCableHeightM: record.ltLowerCableHeightM,
          distCableHeightM: record.distCableHeightM,
        });
  if (prordrSourceRows.length > 0) {
    autoTable(doc, {
      startY: curY,
      margin: { top: startY, bottom: 16, left: 12, right: 12 },
      rowPageBreak: 'avoid',
      head: [
        [
          'Estação',
          'HI (m)',
          'Ponto Visado',
          'Tipo',
          'LT',
          'Hz (DM)',
          'Z (DM)',
          'FM (m)',
          'DH (m)',
          'dZ (m)',
          'Cota Ajust. (m)',
          'Descrição / Observação',
        ],
      ],
      body: prordrSourceRows.map((raw) => {
        const r = computeLtPrordrSightRow(raw, record.stationElevationM ?? 850);
        return [
          r.stationCode,
          r.instrumentHeightM.toFixed(2),
          r.targetCode,
          r.sightKind === 'RE' ? 'Ré (Poste Ant.)' : 'Vante',
          r.ltGroup || (r.sightKind === 'RE' ? '—' : 'LT-1'),
          r.hzDms,
          r.zenithDms,
          r.fmM.toFixed(3),
          r.signedDistFromStationM.toFixed(2),
          `${r.deltaZM >= 0 ? '+' : ''}${r.deltaZM.toFixed(3)}`,
          r.elevationM.toFixed(3),
          r.description || (r.sightKind === 'RE' ? 'Ré no poste anterior' : r.targetCode),
        ];
      }),
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: [250, 204, 21], fontSize: 6.2, overflow: 'linebreak' },
      styles: { fontSize: 6.0, cellPadding: 1.2, overflow: 'linebreak' },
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
      ...(record.distPrevPointId ? [record.distPrevPointId] : []),
      ...(record.distOriginPointId ? [record.distOriginPointId] : []),
      ...(record.distDestinationPointId ? [record.distDestinationPointId] : []),
      ...(record.distNextPointId ? [record.distNextPointId] : []),
      ...(record.extraPolePointIds ?? []),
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
