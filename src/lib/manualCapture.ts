import type {
  ElevationSource,
  GnssFixQuality,
  NetworkSpan,
  SurveyPoint,
} from '../types/models';
import { latLngToUtm, utmDistanceM } from './coords';

export type CaptureMode = 'GPS_RTK' | 'MANUAL_CROSSHAIR';

export type ManualTargetKind = 'POLE' | 'PRUNING' | 'CLEARANCE';

export interface CapturedCoordTarget {
  lat: number;
  lng: number;
  easting: number;
  northing: number;
  utmZone: number;
  utmHemisphere: 'S' | 'N';
  elevation: number;
  elevationSource: ElevationSource;
  fixQuality: GnssFixQuality;
  accuracyM: number;
}

export interface ClearanceDraftSeed {
  anchorEasting: number;
  anchorNorthing: number;
  anchorElevation: number;
  anchorAzimuthDeg: number;
  facadeLengthM?: number;
  customBuildingPolyUtm?: Array<{ easting: number; northing: number }>;
}

const FIX_QUALITY_LABELS: Record<GnssFixQuality, string> = {
  MANUAL_SATELITE: 'Manual (Satélite)',
  RTK_FIXED: 'RTK Fixo',
  RTK_FLOAT: 'RTK Float',
  DGPS: 'DGPS',
  GNSS: 'GPS / GNSS',
  SIMULATED: 'Simulado',
  NONE: 'Sem Fix',
};

export function formatFixQualityLabel(fq: GnssFixQuality): string {
  return FIX_QUALITY_LABELS[fq] ?? fq;
}

export function recalculatePointMove(
  point: SurveyPoint,
  nextLat: number,
  nextLng: number,
  nextElevation: number | null,
  utmZone: number,
  spans: NetworkSpan[],
  allPoints: SurveyPoint[],
): { updatedPoint: SurveyPoint; updatedSpans: NetworkSpan[] } {
  const utm = latLngToUtm(nextLat, nextLng, utmZone);
  const updatedPoint: SurveyPoint = {
    ...point,
    lat: nextLat,
    lng: nextLng,
    easting: utm.easting,
    northing: utm.northing,
    utmZone: utm.zone,
    utmHemisphere: utm.hemisphere,
    elevation:
      nextElevation !== null
        ? Number(nextElevation.toFixed(2))
        : point.elevation,
    elevationSource: nextElevation !== null ? 'MDE' : point.elevationSource,
    updatedAt: new Date().toISOString(),
  };

  const pointMap = new Map(allPoints.map((p) => [p.id, p]));
  pointMap.set(updatedPoint.id, updatedPoint);

  const updatedSpans: NetworkSpan[] = [];
  for (const sp of spans) {
    if (sp.fromPointId !== point.id && sp.toPointId !== point.id) continue;
    const fromPt = pointMap.get(sp.fromPointId);
    const toPt = pointMap.get(sp.toPointId);
    if (!fromPt || !toPt) continue;
    updatedSpans.push({
      ...sp,
      lengthM: Number(utmDistanceM(fromPt, toPt).toFixed(2)),
    });
  }

  return { updatedPoint, updatedSpans };
}

export function buildClearanceSeedFromVertices(
  vertices: Array<{ easting: number; northing: number; elevation: number }>,
): ClearanceDraftSeed | null {
  if (vertices.length === 0) return null;

  if (vertices.length === 1) {
    const v = vertices[0];
    return {
      anchorEasting: v.easting,
      anchorNorthing: v.northing,
      anchorElevation: v.elevation,
      anchorAzimuthDeg: 0,
    };
  }

  const v0 = vertices[0];
  const v1 = vertices[1];
  const dE = v1.easting - v0.easting;
  const dN = v1.northing - v0.northing;
  const edgeLen = Number(Math.hypot(dE, dN).toFixed(2));
  const az = Number(
    (((Math.atan2(dE, dN) * 180) / Math.PI + 360) % 360).toFixed(1),
  );

  if (vertices.length === 2) {
    return {
      anchorEasting: Number(((v0.easting + v1.easting) / 2).toFixed(3)),
      anchorNorthing: Number(((v0.northing + v1.northing) / 2).toFixed(3)),
      anchorElevation: Number(((v0.elevation + v1.elevation) / 2).toFixed(2)),
      anchorAzimuthDeg: az,
      facadeLengthM: edgeLen,
    };
  }

  const sumE = vertices.reduce((acc, v) => acc + v.easting, 0);
  const sumN = vertices.reduce((acc, v) => acc + v.northing, 0);
  const sumZ = vertices.reduce((acc, v) => acc + v.elevation, 0);
  const n = vertices.length;

  return {
    anchorEasting: Number((sumE / n).toFixed(3)),
    anchorNorthing: Number((sumN / n).toFixed(3)),
    anchorElevation: Number((sumZ / n).toFixed(2)),
    anchorAzimuthDeg: az,
    facadeLengthM: edgeLen,
    customBuildingPolyUtm: vertices.map((v) => ({
      easting: v.easting,
      northing: v.northing,
    })),
  };
}
