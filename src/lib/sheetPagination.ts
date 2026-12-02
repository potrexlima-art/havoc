import type {
  ClearanceRecord,
  FenceRecord,
  PlacedCemigBlock,
  Project,
  PruningRecord,
  SurveyPoint,
  VectorDrawingStroke,
} from '../types/models';
import { latLngToUtm } from './coords';
import { SHEET_MM, type CroquiSheetFormat } from './exporters/croquiA4Exporter';

export type RealEngineeringScale = 500 | 1000 | 2000;
export type SheetEdge = 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM';
export type AutoSheetFormatRule = 'AUTO' | CroquiSheetFormat;

export interface SheetTransitionLink {
  index: number;
  edge: SheetEdge;
  label: string;
}

export interface SheetArticulationFrame {
  index: number; // 1-based
  totalSheets: number;
  sheetCode: string; // e.g. "01/08"
  format: CroquiSheetFormat;
  orientation: 'LANDSCAPE' | 'PORTRAIT';
  scaleDenom: RealEngineeringScale;
  minE: number;
  maxE: number;
  minN: number;
  maxN: number;
  centerE: number;
  centerN: number;
  usableW_mm: number;
  usableH_mm: number;
  groundW_m: number;
  groundH_m: number;
  overlapM_x: number;
  overlapM_y: number;
  prevSheet?: SheetTransitionLink;
  nextSheet?: SheetTransitionLink;
}

export interface SheetPaginationPlan {
  format: CroquiSheetFormat;
  orientation: 'LANDSCAPE' | 'PORTRAIT';
  scaleDenom: RealEngineeringScale;
  scaleLabel: string;
  overlapPct: number;
  projectBounds: {
    minE: number;
    maxE: number;
    minN: number;
    maxN: number;
    deltaE: number;
    deltaN: number;
  };
  autoSelectedSingleSheet: boolean;
  sheets: SheetArticulationFrame[];
}

export interface PlanRealScaleSheetsInput {
  project: Pick<Project, 'centerLat' | 'centerLng' | 'utmZone'>;
  points: SurveyPoint[];
  vectorDrawings?: VectorDrawingStroke[];
  fences?: FenceRecord[];
  prunings?: PruningRecord[];
  clearances?: ClearanceRecord[];
  cemigBlocks?: PlacedCemigBlock[];
  scaleDenom?: RealEngineeringScale;
  formatRule?: AutoSheetFormatRule;
  preferredOrientation?: 'LANDSCAPE' | 'PORTRAIT' | 'AUTO';
  marginMm?: number;
  includeCemigStamp?: boolean;
}

const SHEET_ASCENDING_ORDER: CroquiSheetFormat[] = ['A4', 'A3', 'A2', 'A1'];

function pad2(n: number): string {
  return String(Math.max(1, Math.round(n))).padStart(2, '0');
}

export function formatEngineeringScaleLabel(scaleDenom: RealEngineeringScale): string {
  if (scaleDenom === 1000) return '1:1.000';
  if (scaleDenom === 2000) return '1:2.000';
  return '1:500';
}

export function computeUsableSheetMm(
  format: CroquiSheetFormat,
  orientation: 'LANDSCAPE' | 'PORTRAIT',
  marginMm = 10,
  includeCemigStamp = true,
): { usableW_mm: number; usableH_mm: number } {
  const base = SHEET_MM[format] ?? SHEET_MM.A4;
  const sheetW = orientation === 'LANDSCAPE' ? base.w : base.h;
  const sheetH = orientation === 'LANDSCAPE' ? base.h : base.w;
  const m = Math.max(4, marginMm);
  const stampH = includeCemigStamp ? 30 : 0;
  return {
    usableW_mm: Math.max(40, sheetW - m * 2 - 8),
    usableH_mm: Math.max(40, sheetH - m * 2 - 8 - stampH),
  };
}

export function computeGroundCoverageM(
  format: CroquiSheetFormat,
  orientation: 'LANDSCAPE' | 'PORTRAIT',
  scaleDenom: RealEngineeringScale,
  marginMm = 10,
  includeCemigStamp = true,
): {
  usableW_mm: number;
  usableH_mm: number;
  groundW_m: number;
  groundH_m: number;
} {
  const { usableW_mm, usableH_mm } = computeUsableSheetMm(
    format,
    orientation,
    marginMm,
    includeCemigStamp,
  );
  // Real engineering scale: X mm on paper * scaleDenom / 1000 = ground meters
  return {
    usableW_mm,
    usableH_mm,
    groundW_m: usableW_mm * (scaleDenom / 1000),
    groundH_m: usableH_mm * (scaleDenom / 1000),
  };
}

function oppositeEdge(edge: SheetEdge): SheetEdge {
  if (edge === 'RIGHT') return 'LEFT';
  if (edge === 'LEFT') return 'RIGHT';
  if (edge === 'TOP') return 'BOTTOM';
  return 'TOP';
}

function resolveTransitionEdge(dE: number, dN: number): SheetEdge {
  if (Math.abs(dE) >= Math.abs(dN)) {
    return dE >= 0 ? 'RIGHT' : 'LEFT';
  }
  return dN >= 0 ? 'TOP' : 'BOTTOM';
}

interface CoordItem {
  easting: number;
  northing: number;
}

function resolveValidUtm(
  easting: number | undefined,
  northing: number | undefined,
  lat: number | undefined,
  lng: number | undefined,
  utmZone: number,
): CoordItem | null {
  if (
    typeof easting === 'number' &&
    Number.isFinite(easting) &&
    easting > 1000 &&
    typeof northing === 'number' &&
    Number.isFinite(northing) &&
    northing > 1000
  ) {
    return { easting, northing };
  }
  if (
    typeof lat === 'number' &&
    Number.isFinite(lat) &&
    typeof lng === 'number' &&
    Number.isFinite(lng) &&
    (lat !== 0 || lng !== 0)
  ) {
    const u = latLngToUtm(lat, lng, utmZone || 23);
    return { easting: u.easting, northing: u.northing };
  }
  return null;
}

export function planRealScaleSheets(
  input: PlanRealScaleSheetsInput,
): SheetPaginationPlan {
  const scaleDenom: RealEngineeringScale = input.scaleDenom ?? 1000;
  const formatRule: AutoSheetFormatRule = input.formatRule ?? 'AUTO';
  const marginMm = input.marginMm ?? 10;
  const includeCemigStamp = input.includeCemigStamp ?? true;
  const utmZone = input.project.utmZone || 23;

  const sortedPoles: CoordItem[] = [...input.points]
    .sort((a, b) => a.sequenceNumber - b.sequenceNumber)
    .map((pt) => resolveValidUtm(pt.easting, pt.northing, pt.lat, pt.lng, utmZone))
    .filter((c): c is CoordItem => Boolean(c));

  const allCoords: CoordItem[] = [...sortedPoles];

  for (const stroke of input.vectorDrawings ?? []) {
    for (const v of stroke.points ?? []) {
      const c = resolveValidUtm(v.easting, v.northing, undefined, undefined, utmZone);
      if (c) allCoords.push(c);
    }
  }
  for (const fn of input.fences ?? []) {
    for (const v of fn.vertices ?? []) {
      const c = resolveValidUtm(v.easting, v.northing, undefined, undefined, utmZone);
      if (c) allCoords.push(c);
    }
  }
  for (const pd of input.prunings ?? []) {
    const c = resolveValidUtm(pd.easting, pd.northing, pd.lat, pd.lng, utmZone);
    if (c) allCoords.push(c);
  }
  for (const cl of input.clearances ?? []) {
    const c = resolveValidUtm(
      cl.anchorEasting,
      cl.anchorNorthing,
      undefined,
      undefined,
      utmZone,
    );
    if (c) allCoords.push(c);
  }
  for (const blk of input.cemigBlocks ?? []) {
    const c = resolveValidUtm(blk.easting, blk.northing, blk.lat, blk.lng, utmZone);
    if (c) allCoords.push(c);
  }

  if (allCoords.length === 0) {
    const fallback = latLngToUtm(
      input.project.centerLat || -19.92,
      input.project.centerLng || -43.94,
      utmZone,
    );
    allCoords.push({ easting: fallback.easting, northing: fallback.northing });
  }

  let minE = Infinity;
  let maxE = -Infinity;
  let minN = Infinity;
  let maxN = -Infinity;
  for (const c of allCoords) {
    if (c.easting < minE) minE = c.easting;
    if (c.easting > maxE) maxE = c.easting;
    if (c.northing < minN) minN = c.northing;
    if (c.northing > maxN) maxN = c.northing;
  }

  const deltaE = Math.max(0, maxE - minE);
  const deltaN = Math.max(0, maxN - minN);
  const padM = Math.max(8, Math.min(20, 0.04 * Math.max(deltaE, deltaN)));
  const reqW = deltaE + padM * 2;
  const reqH = deltaN + padM * 2;

  const autoOrient: 'LANDSCAPE' | 'PORTRAIT' =
    deltaE >= deltaN ? 'LANDSCAPE' : 'PORTRAIT';
  const orientationOrder: Array<'LANDSCAPE' | 'PORTRAIT'> =
    input.preferredOrientation && input.preferredOrientation !== 'AUTO'
      ? [
          input.preferredOrientation,
          input.preferredOrientation === 'LANDSCAPE' ? 'PORTRAIT' : 'LANDSCAPE',
        ]
      : [autoOrient, autoOrient === 'LANDSCAPE' ? 'PORTRAIT' : 'LANDSCAPE'];

  let chosenFormat: CroquiSheetFormat =
    formatRule === 'AUTO' ? 'A4' : formatRule;
  let chosenOrient: 'LANDSCAPE' | 'PORTRAIT' = orientationOrder[0];
  let singleSheetFit = false;

  if (formatRule === 'AUTO') {
    outer: for (const fmt of SHEET_ASCENDING_ORDER) {
      for (const ori of orientationOrder) {
        const cov = computeGroundCoverageM(
          fmt,
          ori,
          scaleDenom,
          marginMm,
          includeCemigStamp,
        );
        if (reqW <= cov.groundW_m && reqH <= cov.groundH_m) {
          chosenFormat = fmt;
          chosenOrient = ori;
          singleSheetFit = true;
          break outer;
        }
      }
    }
    if (!singleSheetFit) {
      // Exceeds A1 at real scale -> slice sequentially into clean A3/A4 sheets (prefer A3 Landscape or A4/user orientation)
      chosenFormat = 'A3';
      chosenOrient = orientationOrder[0];
    }
  } else {
    chosenFormat = formatRule;
    for (const ori of orientationOrder) {
      const cov = computeGroundCoverageM(
        chosenFormat,
        ori,
        scaleDenom,
        marginMm,
        includeCemigStamp,
      );
      if (reqW <= cov.groundW_m && reqH <= cov.groundH_m) {
        chosenOrient = ori;
        singleSheetFit = true;
        break;
      }
    }
  }

  const cov = computeGroundCoverageM(
    chosenFormat,
    chosenOrient,
    scaleDenom,
    marginMm,
    includeCemigStamp,
  );
  const overlapM_x = Number((cov.groundW_m * 0.1).toFixed(2));
  const overlapM_y = Number((cov.groundH_m * 0.1).toFixed(2));

  const rawCenters: CoordItem[] = [];

  if (singleSheetFit) {
    rawCenters.push({
      easting: (minE + maxE) / 2,
      northing: (minN + maxN) / 2,
    });
  } else {
    // Sequential corridor walker with 10% overlap along network direction
    const orderedRoute: CoordItem[] =
      sortedPoles.length >= 2
        ? sortedPoles
        : [...allCoords].sort((a, b) =>
            deltaE >= deltaN ? a.easting - b.easting : a.northing - b.northing,
          );

    const safeFitW = cov.groundW_m * 0.88;
    const safeFitH = cov.groundH_m * 0.88;
    const stepW = cov.groundW_m * 0.9;
    const stepH = cov.groundH_m * 0.9;

    const addFrameCenter = (cE: number, cN: number) => {
      rawCenters.push({ easting: cE, northing: cN });
    };

    const isCovered = (pt: CoordItem): boolean =>
      rawCenters.some(
        (c) =>
          Math.abs(pt.easting - c.easting) <= cov.groundW_m * 0.48 &&
          Math.abs(pt.northing - c.northing) <= cov.groundH_m * 0.48,
      );

    let cursor = 0;
    while (cursor < orderedRoute.length) {
      const startIdx = cursor;
      let fMinE = orderedRoute[cursor].easting;
      let fMaxE = fMinE;
      let fMinN = orderedRoute[cursor].northing;
      let fMaxN = fMinN;

      let endIdx = cursor;
      while (endIdx + 1 < orderedRoute.length) {
        const cand = orderedRoute[endIdx + 1];
        const nextMinE = Math.min(fMinE, cand.easting);
        const nextMaxE = Math.max(fMaxE, cand.easting);
        const nextMinN = Math.min(fMinN, cand.northing);
        const nextMaxN = Math.max(fMaxN, cand.northing);
        if (nextMaxE - nextMinE <= safeFitW && nextMaxN - nextMinN <= safeFitH) {
          fMinE = nextMinE;
          fMaxE = nextMaxE;
          fMinN = nextMinN;
          fMaxN = nextMaxN;
          endIdx++;
        } else {
          break;
        }
      }

      if (endIdx > startIdx) {
        addFrameCenter((fMinE + fMaxE) / 2, (fMinN + fMaxN) / 2);
        // Step forward along segment with 10% overlap: ensure at least endIdx advances
        cursor = endIdx + 1;
        // If gap between endIdx and next pole exceeds a single sheet (long rural span), interpolate frames with 10% overlap
        if (cursor < orderedRoute.length) {
          const pA = orderedRoute[endIdx];
          const pB = orderedRoute[cursor];
          const spanDE = pB.easting - pA.easting;
          const spanDN = pB.northing - pA.northing;
          const hops = Math.max(
            Math.ceil(Math.abs(spanDE) / stepW),
            Math.ceil(Math.abs(spanDN) / stepH),
          );
          if (hops > 1) {
            for (let h = 1; h < hops; h++) {
              const t = h / hops;
              addFrameCenter(pA.easting + spanDE * t, pA.northing + spanDN * t);
            }
          }
        }
      } else {
        // Two consecutive poles are farther apart than one sheet -> slice segment with 10% overlap
        const pA = orderedRoute[startIdx];
        const nextPt = orderedRoute[startIdx + 1];
        if (nextPt) {
          const spanDE = nextPt.easting - pA.easting;
          const spanDN = nextPt.northing - pA.northing;
          const hops = Math.max(
            1,
            Math.ceil(Math.abs(spanDE) / stepW),
            Math.ceil(Math.abs(spanDN) / stepH),
          );
          for (let h = 0; h < hops; h++) {
            const t = (h + 0.5) / hops;
            addFrameCenter(pA.easting + spanDE * t, pA.northing + spanDN * t);
          }
        } else {
          addFrameCenter(pA.easting, pA.northing);
        }
        cursor = startIdx + 1;
      }
    }

    // Guarantee 100% coverage for any remaining lateral vertices (branches, fences, drawings, prunings)
    for (const pt of allCoords) {
      if (!isCovered(pt)) {
        // Snap new frame cleanly adjacent with 10% overlap from nearest frame when possible
        const nearest = rawCenters[rawCenters.length - 1];
        if (nearest) {
          const dE = pt.easting - nearest.easting;
          const dN = pt.northing - nearest.northing;
          const clampedE =
            Math.abs(dE) > cov.groundW_m * 0.45
              ? nearest.easting + Math.sign(dE) * stepW * Math.ceil(Math.abs(dE) / stepW - 0.1)
              : nearest.easting;
          const clampedN =
            Math.abs(dN) > cov.groundH_m * 0.45
              ? nearest.northing + Math.sign(dN) * stepH * Math.ceil(Math.abs(dN) / stepH - 0.1)
              : nearest.northing;
          addFrameCenter(
            Math.abs(pt.easting - clampedE) <= cov.groundW_m * 0.46 ? clampedE : pt.easting,
            Math.abs(pt.northing - clampedN) <= cov.groundH_m * 0.46 ? clampedN : pt.northing,
          );
        } else {
          addFrameCenter(pt.easting, pt.northing);
        }
      }
    }
  }

  const totalSheets = Math.max(1, rawCenters.length);
  const sheets: SheetArticulationFrame[] = rawCenters.map((c, i) => ({
    index: i + 1,
    totalSheets,
    sheetCode: `${pad2(i + 1)}/${pad2(totalSheets)}`,
    format: chosenFormat,
    orientation: chosenOrient,
    scaleDenom,
    minE: Number((c.easting - cov.groundW_m / 2).toFixed(3)),
    maxE: Number((c.easting + cov.groundW_m / 2).toFixed(3)),
    minN: Number((c.northing - cov.groundH_m / 2).toFixed(3)),
    maxN: Number((c.northing + cov.groundH_m / 2).toFixed(3)),
    centerE: Number(c.easting.toFixed(3)),
    centerN: Number(c.northing.toFixed(3)),
    usableW_mm: cov.usableW_mm,
    usableH_mm: cov.usableH_mm,
    groundW_m: Number(cov.groundW_m.toFixed(2)),
    groundH_m: Number(cov.groundH_m.toFixed(2)),
    overlapM_x,
    overlapM_y,
  }));

  for (let i = 0; i < sheets.length - 1; i++) {
    const cur = sheets[i];
    const next = sheets[i + 1];
    const edge = resolveTransitionEdge(
      next.centerE - cur.centerE,
      next.centerN - cur.centerN,
    );
    cur.nextSheet = {
      index: next.index,
      edge,
      label: `CONTINUA NA FOLHA ${pad2(next.index)}`,
    };
    next.prevSheet = {
      index: cur.index,
      edge: oppositeEdge(edge),
      label: `CONTINUAÇÃO DA FOLHA ${pad2(cur.index)}`,
    };
  }

  return {
    format: chosenFormat,
    orientation: chosenOrient,
    scaleDenom,
    scaleLabel: formatEngineeringScaleLabel(scaleDenom),
    overlapPct: 10,
    projectBounds: {
      minE: Number(minE.toFixed(3)),
      maxE: Number(maxE.toFixed(3)),
      minN: Number(minN.toFixed(3)),
      maxN: Number(maxN.toFixed(3)),
      deltaE: Number(deltaE.toFixed(2)),
      deltaN: Number(deltaN.toFixed(2)),
    },
    autoSelectedSingleSheet: singleSheetFit,
    sheets,
  };
}
