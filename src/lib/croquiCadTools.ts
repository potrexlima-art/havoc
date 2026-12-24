import type {
  CroquiAnnotation,
  FenceRecord,
  LabelOffsetEntry,
  NetworkSpan,
  SurveyPoint,
  VectorDrawingPoint,
  VectorDrawingStroke,
} from '../types/models';
import { utmToLatLng } from './coords';

export interface ParallelOffsetResult {
  points: VectorDrawingPoint[];
  dimensionStart: { easting: number; northing: number };
  dimensionEnd: { easting: number; northing: number };
  widthM: number;
}

/**
 * Generates an exact parallel polyline in UTM SIRGAS 2000 coordinates at distance `widthM`
 * to the LEFT (+1) or RIGHT (-1) of the source polyline, with mitered corners (clamped to 2.5x).
 * Also returns a midpoint chord for automatic street-width dimensioning.
 */
export function computeParallelPolylineUtm(
  sourcePoints: VectorDrawingPoint[],
  widthM: number,
  side: 'LEFT' | 'RIGHT',
  utmZone: number,
  utmHemisphere: 'S' | 'N',
): ParallelOffsetResult | null {
  if (sourcePoints.length < 2 || !Number.isFinite(widthM) || widthM <= 0) {
    return null;
  }

  const sign = side === 'LEFT' ? 1 : -1;
  const normals: Array<{ nx: number; ny: number }> = [];

  for (let i = 0; i < sourcePoints.length - 1; i++) {
    const a = sourcePoints[i];
    const b = sourcePoints[i + 1];
    const dx = b.easting - a.easting;
    const dy = b.northing - a.northing;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) {
      normals.push(normals[normals.length - 1] ?? { nx: 0, ny: sign });
    } else {
      normals.push({
        nx: (-dy / len) * sign,
        ny: (dx / len) * sign,
      });
    }
  }

  const offsetPoints: VectorDrawingPoint[] = [];
  for (let i = 0; i < sourcePoints.length; i++) {
    const pt = sourcePoints[i];
    let ox = 0;
    let oy = 0;

    if (i === 0) {
      ox = normals[0].nx * widthM;
      oy = normals[0].ny * widthM;
    } else if (i === sourcePoints.length - 1) {
      const lastN = normals[normals.length - 1];
      ox = lastN.nx * widthM;
      oy = lastN.ny * widthM;
    } else {
      const n1 = normals[i - 1];
      const n2 = normals[i];
      const bx = n1.nx + n2.nx;
      const by = n1.ny + n2.ny;
      const bLen = Math.hypot(bx, by);
      if (bLen < 1e-4) {
        ox = n1.nx * widthM;
        oy = n1.ny * widthM;
      } else {
        const ux = bx / bLen;
        const uy = by / bLen;
        const dot = Math.max(0.4, ux * n1.nx + uy * n1.ny);
        const miterLen = Math.min(widthM * 2.5, widthM / dot);
        ox = ux * miterLen;
        oy = uy * miterLen;
      }
    }

    const easting = Number((pt.easting + ox).toFixed(3));
    const northing = Number((pt.northing + oy).toFixed(3));
    const ll = utmToLatLng(easting, northing, utmZone, utmHemisphere);
    offsetPoints.push({
      easting,
      northing,
      lat: Number(ll.lat.toFixed(7)),
      lng: Number(ll.lng.toFixed(7)),
    });
  }

  const midIdx = Math.floor((sourcePoints.length - 1) / 2);
  const sA = sourcePoints[midIdx];
  const sB = sourcePoints[midIdx + 1];
  const midE = (sA.easting + sB.easting) / 2;
  const midN = (sA.northing + sB.northing) / 2;
  const midNorm = normals[midIdx];
  const dimensionStart = {
    easting: Number(midE.toFixed(3)),
    northing: Number(midN.toFixed(3)),
  };
  const dimensionEnd = {
    easting: Number((midE + midNorm.nx * widthM).toFixed(3)),
    northing: Number((midN + midNorm.ny * widthM).toFixed(3)),
  };

  return {
    points: offsetPoints,
    dimensionStart,
    dimensionEnd,
    widthM,
  };
}

export interface MagneticSnapResult {
  easting: number;
  northing: number;
  kind: 'POLE' | 'ENDPOINT' | 'INTERSECTION';
  label: string;
}

function segmentIntersectionUtm(
  a1: { easting: number; northing: number },
  a2: { easting: number; northing: number },
  b1: { easting: number; northing: number },
  b2: { easting: number; northing: number },
): { easting: number; northing: number } | null {
  const x1 = a1.easting;
  const y1 = a1.northing;
  const x2 = a2.easting;
  const y2 = a2.northing;
  const x3 = b1.easting;
  const y3 = b1.northing;
  const x4 = b2.easting;
  const y4 = b2.northing;

  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-6) return null;

  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;

  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return {
      easting: Number((x1 + t * (x2 - x1)).toFixed(3)),
      northing: Number((y1 + t * (y2 - y1)).toFixed(3)),
    };
  }
  return null;
}

/**
 * Magnetic snap (Ímã CAD) to pole centers, line/fence endpoints, and curb intersections.
 */
export function findMagneticSnapUtm(
  cursorE: number,
  cursorN: number,
  toleranceM: number,
  points: SurveyPoint[],
  vectorDrawings: VectorDrawingStroke[],
  fences: FenceRecord[] = [],
): MagneticSnapResult | null {
  let best: (MagneticSnapResult & { dist: number }) | null = null;

  const consider = (
    easting: number,
    northing: number,
    kind: MagneticSnapResult['kind'],
    label: string,
    priorityBonus = 0,
  ) => {
    const d = Math.hypot(easting - cursorE, northing - cursorN);
    if (d > toleranceM) return;
    const score = d - priorityBonus;
    if (!best || score < best.dist) {
      best = { easting, northing, kind, label, dist: score };
    }
  };

  for (const pt of points) {
    consider(pt.easting, pt.northing, 'POLE', `Centro ${pt.code}`, toleranceM * 0.15);
  }

  const segments: Array<{
    a: { easting: number; northing: number };
    b: { easting: number; northing: number };
  }> = [];
  for (const stroke of vectorDrawings) {
    for (let i = 0; i < stroke.points.length; i++) {
      const p = stroke.points[i];
      consider(p.easting, p.northing, 'ENDPOINT', 'Vértice / Extremidade');
      if (i < stroke.points.length - 1) {
        segments.push({ a: p, b: stroke.points[i + 1] });
      }
    }
    if (stroke.closed && stroke.points.length >= 3) {
      segments.push({
        a: stroke.points[stroke.points.length - 1],
        b: stroke.points[0],
      });
    }
  }

  for (const fn of fences) {
    for (const v of fn.vertices ?? []) {
      consider(v.easting, v.northing, 'ENDPOINT', `Cerca ${fn.fenceType}`);
    }
  }

  const nearSegs = segments.filter((s) => {
    const minE = Math.min(s.a.easting, s.b.easting) - toleranceM;
    const maxE = Math.max(s.a.easting, s.b.easting) + toleranceM;
    const minN = Math.min(s.a.northing, s.b.northing) - toleranceM;
    const maxN = Math.max(s.a.northing, s.b.northing) + toleranceM;
    return cursorE >= minE && cursorE <= maxE && cursorN >= minN && cursorN <= maxN;
  });

  for (let i = 0; i < nearSegs.length; i++) {
    for (let j = i + 1; j < nearSegs.length; j++) {
      const hit = segmentIntersectionUtm(
        nearSegs[i].a,
        nearSegs[i].b,
        nearSegs[j].a,
        nearSegs[j].b,
      );
      if (hit) {
        consider(
          hit.easting,
          hit.northing,
          'INTERSECTION',
          'Interseção Meio-Fio',
          toleranceM * 0.1,
        );
      }
    }
  }

  if (!best) return null;
  const found: MagneticSnapResult & { dist: number } = best;
  return {
    easting: found.easting,
    northing: found.northing,
    kind: found.kind,
    label: found.label,
  };
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

/**
 * Finds the nearest street/curb segment (`MEIO_FIO_RUA`, or fallback to CAD roads / any vector)
 * and returns the SVG/CAD rotation angle in degrees (0..360) parallel to that street segment.
 */
export function computeNearestStreetAngleDeg(
  easting: number,
  northing: number,
  vectorDrawings: VectorDrawingStroke[],
  cadRoads: Array<{ points: Array<{ easting: number; northing: number }> }> = [],
): number | null {
  const curbStrokes = vectorDrawings.filter((s) => s.layer === 'MEIO_FIO_RUA');
  const candidateLines: Array<Array<{ easting: number; northing: number }>> =
    curbStrokes.length > 0
      ? curbStrokes.map((s) => s.points)
      : [
          ...vectorDrawings.map((s) => s.points),
          ...cadRoads.map((r) => r.points),
        ];

  let bestDistSq = Infinity;
  let bestDx = 0;
  let bestDy = 0;

  for (const pts of candidateLines) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dSq = pointToSegmentDistSq(
        easting,
        northing,
        a.easting,
        a.northing,
        b.easting,
        b.northing,
      );
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestDx = b.easting - a.easting;
        bestDy = b.northing - a.northing;
      }
    }
  }

  if (!Number.isFinite(bestDistSq) || Math.hypot(bestDx, bestDy) < 1e-4) {
    return null;
  }

  const angleDeg = (Math.atan2(-bestDy, bestDx) * 180) / Math.PI;
  return Math.round(((angleDeg % 360) + 360) % 360);
}

export interface StreetSnapProjection {
  easting: number;
  northing: number;
  distanceM: number;
  streetAngleDeg: number;
}

/**
 * Projeta perpendicularmente um ponto UTM sobre o segmento de rua / meio-fio
 * (`MEIO_FIO_RUA`, ou fallback para ruas OSM carregadas) mais próximo.
 */
export function projectPointToNearestStreetUtm(
  easting: number,
  northing: number,
  vectorDrawings: VectorDrawingStroke[],
  cadRoads: Array<{ points: Array<{ easting: number; northing: number }> }> = [],
  options?: { poleRadiusM?: number },
): StreetSnapProjection | null {
  const curbStrokes = vectorDrawings.filter(
    (s) => s.layer === 'MEIO_FIO_RUA' && s.points.length >= 2,
  );
  const candidateLines: Array<Array<{ easting: number; northing: number }>> =
    curbStrokes.length > 0
      ? curbStrokes.map((s) => s.points)
      : cadRoads.map((r) => r.points).filter((pts) => pts.length >= 2);

  let bestDistSq = Infinity;
  let bestE = easting;
  let bestN = northing;
  let bestDx = 0;
  let bestDy = 0;

  for (const pts of candidateLines) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.easting - a.easting;
      const dy = b.northing - a.northing;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-8) continue;
      const t = Math.max(
        0,
        Math.min(1, ((easting - a.easting) * dx + (northing - a.northing) * dy) / lenSq),
      );
      const qE = a.easting + t * dx;
      const qN = a.northing + t * dy;
      const dSq = (easting - qE) ** 2 + (northing - qN) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestE = qE;
        bestN = qN;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }

  if (!Number.isFinite(bestDistSq) || Math.hypot(bestDx, bestDy) < 1e-4) {
    return null;
  }

  const segLen = Math.hypot(bestDx, bestDy);
  const baseNx = -bestDy / segLen;
  const baseNy = bestDx / segLen;
  const sideDot = (easting - bestE) * baseNx + (northing - bestN) * baseNy;
  // Lado padrão consistente (+1) quando o poste já está exatamente em cima da linha (distância ~ 0)
  const sideSign = sideDot < -1e-4 ? -1 : 1;
  const offsetM =
    Number.isFinite(options?.poleRadiusM) && (options?.poleRadiusM ?? 0) > 0
      ? (options!.poleRadiusM as number)
      : 0;
  const targetE = bestE + baseNx * sideSign * offsetM;
  const targetN = bestN + baseNy * sideSign * offsetM;

  const rawDeg = (Math.atan2(-bestDy, bestDx) * 180) / Math.PI;
  return {
    easting: Number(targetE.toFixed(3)),
    northing: Number(targetN.toFixed(3)),
    distanceM: Number(Math.sqrt(bestDistSq).toFixed(3)),
    streetAngleDeg: Math.round(((rawDeg % 360) + 360) % 360),
  };
}

export interface SnapPoleToStreetUpdate {
  pointId: string;
  code: string;
  easting: number;
  northing: number;
  lat: number;
  lng: number;
  distanceM: number;
  streetAngleDeg: number;
}

/** Folga visual extra (px) além do raio externo do poste ao encostar na borda da rua. */
export const POLE_STREET_SNAP_EXTRA_CLEARANCE_PX = 6;
/** Afastamento perpendicular mínimo em metros (UTM) da linha da rua/meio-fio ao centro do poste. */
export const POLE_STREET_SNAP_MIN_OFFSET_M = 2.0;

export function computePoleStreetSnapOffsetM(
  baseRadiusPx: number,
  effectiveSymbolScale: number,
  safeScalePxPerM: number,
): number {
  const drawnOffsetM =
    ((baseRadiusPx + POLE_STREET_SNAP_EXTRA_CLEARANCE_PX) *
      effectiveSymbolScale) /
    Math.max(0.05, safeScalePxPerM);
  return Number(
    Math.max(POLE_STREET_SNAP_MIN_OFFSET_M, drawnOffsetM).toFixed(3),
  );
}

/**
 * Calcula as novas posições UTM e Lat/Lng para alinhar (encostar perpendicularmente)
 * postes selecionados (ou todos os postes do croqui) à linha de rua/meio-fio mais próxima.
 */
export function computeSnapPolesToStreetUpdates(
  points: SurveyPoint[],
  vectorDrawings: VectorDrawingStroke[],
  cadRoads: Array<{ points: Array<{ easting: number; northing: number }> }> = [],
  utmZone: number,
  utmHemisphere: 'S' | 'N',
  options?: {
    onlyPointIds?: string[];
    poleRadiusM?: number;
    resolvePoleRadiusM?: (pt: SurveyPoint) => number;
  },
): SnapPoleToStreetUpdate[] {
  const filterSet =
    options?.onlyPointIds && options.onlyPointIds.length > 0
      ? new Set(options.onlyPointIds)
      : null;

  const updates: SnapPoleToStreetUpdate[] = [];
  for (const pt of points) {
    if (filterSet) {
      if (!filterSet.has(pt.id)) continue;
    } else if (pt.poleType === 'PONTO_TOPOGRAFICO') {
      continue;
    }
    const radiusM = options?.resolvePoleRadiusM
      ? options.resolvePoleRadiusM(pt)
      : options?.poleRadiusM ?? 0;
    const proj = projectPointToNearestStreetUtm(
      pt.easting,
      pt.northing,
      vectorDrawings,
      cadRoads,
      { poleRadiusM: radiusM },
    );
    if (!proj) continue;
    const ll = utmToLatLng(proj.easting, proj.northing, utmZone, utmHemisphere);
    updates.push({
      pointId: pt.id,
      code: pt.code,
      easting: proj.easting,
      northing: proj.northing,
      lat: Number(ll.lat.toFixed(7)),
      lng: Number(ll.lng.toFixed(7)),
      distanceM: proj.distanceM,
      streetAngleDeg: proj.streetAngleDeg,
    });
  }
  return updates;
}

/**
 * Radially distributes pole & span labels in UTM world offsets so no label overlaps
 * another pole, span, curb line, or already-placed label. Returns `labelOffsets`
 * map ready for `croquiSettings.labelOffsets` (connected via leader lines).
 */
export function computeAutoOrganizedLabelOffsets(
  points: SurveyPoint[],
  spans: NetworkSpan[],
  vectorDrawings: VectorDrawingStroke[],
  baseRadiusM = 6.5,
  existingOffsets?: Record<string, import('../types/models').LabelOffsetEntry>,
): Record<string, LabelOffsetEntry> {
  const offsets: Record<string, LabelOffsetEntry> = {};
  const lockedKeys = new Set<string>();
  const lockedPointIds = new Set(
    points.filter((p) => p.isManuallyPositioned).map((p) => p.id),
  );
  if (existingOffsets) {
    for (const [key, entry] of Object.entries(existingOffsets)) {
      const targetPtId = key.includes(':') ? key.split(':')[1] : '';
      if (entry.isManuallyPositioned || lockedPointIds.has(targetPtId)) {
        offsets[key] = entry;
        lockedKeys.add(key);
      }
    }
  }
  const placedBoxes: Array<{ e: number; n: number; r: number }> = [];
  const pointMap = new Map(points.map((p) => [p.id, p]));

  for (const pt of points) {
    placedBoxes.push({ e: pt.easting, n: pt.northing, r: 2.2 });
  }

  const obstacleSegs: Array<{
    ax: number;
    ay: number;
    bx: number;
    by: number;
  }> = [];
  for (const sp of spans) {
    const a = pointMap.get(sp.fromPointId);
    const b = pointMap.get(sp.toPointId);
    if (a && b) {
      obstacleSegs.push({
        ax: a.easting,
        ay: a.northing,
        bx: b.easting,
        by: b.northing,
      });
    }
  }
  for (const st of vectorDrawings) {
    if (st.layer !== 'MEIO_FIO_RUA') continue;
    for (let i = 0; i < st.points.length - 1; i++) {
      obstacleSegs.push({
        ax: st.points[i].easting,
        ay: st.points[i].northing,
        bx: st.points[i + 1].easting,
        by: st.points[i + 1].northing,
      });
    }
  }

  const candidateAngles = [
    45, 135, 315, 225, 0, 90, 180, 270, 22, 67, 112, 157, 202, 247, 292, 337,
  ];

  for (const pt of points) {
    if (lockedKeys.has(`pole:${pt.id}`)) {
      const locked = offsets[`pole:${pt.id}`];
      const lwx =
        locked?.manualOffsetUtmX ??
        locked?.customOffsetUtmX ??
        locked?.worldOffsetX ??
        locked?.dE ??
        0;
      const lwy =
        locked?.manualOffsetUtmY ??
        locked?.customOffsetUtmY ??
        locked?.worldOffsetY ??
        locked?.dN ??
        0;
      placedBoxes.push({ e: pt.easting + lwx, n: pt.northing + lwy, r: 4.5 });
      continue;
    }
    let bestScore = -Infinity;
    let bestOffset = { wx: baseRadiusM, wy: baseRadiusM };

    for (const radiusMult of [1, 1.5, 2.1]) {
      const r = baseRadiusM * radiusMult;
      for (const deg of candidateAngles) {
        const rad = (deg * Math.PI) / 180;
        const wx = Math.cos(rad) * r;
        const wy = Math.sin(rad) * r;
        const ce = pt.easting + wx;
        const cn = pt.northing + wy;

        let minBoxClearance = Infinity;
        for (const box of placedBoxes) {
          const d = Math.hypot(ce - box.e, cn - box.n) - box.r;
          if (d < minBoxClearance) minBoxClearance = d;
        }

        let minSegClearance = Infinity;
        for (const seg of obstacleSegs) {
          const d = Math.sqrt(
            pointToSegmentDistSq(ce, cn, seg.ax, seg.ay, seg.bx, seg.by),
          );
          if (d < minSegClearance) minSegClearance = d;
        }

        const score =
          Math.min(minBoxClearance, 12) * 2 +
          Math.min(minSegClearance, 10) -
          (radiusMult - 1) * 3;
        if (score > bestScore) {
          bestScore = score;
          bestOffset = { wx, wy };
        }
      }
      if (bestScore > 5) break;
    }

    const wx = Number(bestOffset.wx.toFixed(3));
    const wy = Number(bestOffset.wy.toFixed(3));
    offsets[`pole:${pt.id}`] = {
      worldOffsetX: wx,
      worldOffsetY: wy,
      dE: wx,
      dN: wy,
    };
    placedBoxes.push({ e: pt.easting + wx, n: pt.northing + wy, r: 4.5 });
  }

  return offsets;
}

export type CroquiHistoryAction =
  | { type: 'ADD_VECTOR'; stroke: VectorDrawingStroke }
  | { type: 'DELETE_VECTOR'; stroke: VectorDrawingStroke }
  | { type: 'ADD_ANNOTATION'; annotation: CroquiAnnotation }
  | { type: 'DELETE_ANNOTATION'; annotation: CroquiAnnotation }
  | { type: 'ADD_SPAN'; span: NetworkSpan }
  | { type: 'DELETE_SPAN'; span: NetworkSpan }
  | { type: 'ADD_FENCE'; fence: FenceRecord }
  | { type: 'DELETE_FENCE'; fence: FenceRecord }
  | {
      type: 'UPDATE_LABELS';
      prevOffsets: Record<string, LabelOffsetEntry>;
      nextOffsets: Record<string, LabelOffsetEntry>;
    };

export const MAX_CROQUI_HISTORY = 30;

export class CroquiHistoryManager {
  private undoStack: CroquiHistoryAction[] = [];
  private redoStack: CroquiHistoryAction[] = [];

  push(action: CroquiHistoryAction): void {
    this.undoStack.push(action);
    if (this.undoStack.length > MAX_CROQUI_HISTORY) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  popUndo(): CroquiHistoryAction | null {
    const act = this.undoStack.pop() ?? null;
    if (act) this.redoStack.push(act);
    return act;
  }

  popRedo(): CroquiHistoryAction | null {
    const act = this.redoStack.pop() ?? null;
    if (act) this.undoStack.push(act);
    return act;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}

/**
 * Computes exact horizontal distance (meters UTM) and clockwise topographic azimuth
 * (degrees from North: 0=N, 90=E, 180=S, 270=W) from a reference UTM coordinate
 * to the crosshair target UTM coordinate.
 */
export function computeCrosshairRulerTelemetry(
  refUtm: { easting: number; northing: number },
  targetUtm: { easting: number; northing: number },
): { distanceM: number; azimuthDeg: number } {
  const dx = targetUtm.easting - refUtm.easting;
  const dy = targetUtm.northing - refUtm.northing;
  const distanceM = Number(Math.hypot(dx, dy).toFixed(2));
  const azimuthDeg =
    distanceM < 1e-4
      ? 0
      : Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360);
  return { distanceM, azimuthDeg };
}
