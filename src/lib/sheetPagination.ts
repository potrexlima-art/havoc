import type {
  ClearanceRecord,
  FenceRecord,
  NetworkSpan,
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
  refPoleCode?: string;
  isBranch?: boolean;
  cutWorldE?: number;
  cutWorldN?: number;
  spanAngleRad?: number;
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
  branchLinks?: SheetTransitionLink[];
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
  // Carimbo inferior estruturado de y=177mm a 205mm -> área útil A4 Paisagem exata de 277mm x 165mm
  const stampH = includeCemigStamp ? 25 : 0;
  return {
    usableW_mm: Math.max(40, sheetW - m * 2),
    usableH_mm: Math.max(40, sheetH - m * 2 - stampH),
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

/**
 * Articulação Dinâmica Ilimitada de Pranchas A4 Paisagem (277mm × 165mm, escala real 1:1.000 / 1:500):
 * - Obras curtas (extensão <= 250m): 1 folha única (1:500 se <= 110m, 1:1.000 caso contrário).
 * - Obras extensas (> 250m — 1km, 10km, 50km+ sem limite de folhas): percorre todo o grafo de postes/vãos
 *   incluindo ramificações, em janelas de 230m × 140m úteis (escala real 1:1.000 em 277×165m) com
 *   sobreposição técnica obrigatória de 25m (no mínimo 1 poste de amarração repetido) e match lines exatas.
 */
export function planDynamicA4CorridorSheets(input: {
  project: Pick<Project, 'centerLat' | 'centerLng' | 'utmZone'>;
  points: SurveyPoint[];
  spans?: NetworkSpan[];
  prunings?: PruningRecord[];
  clearances?: ClearanceRecord[];
  preferredScaleDenom?: RealEngineeringScale;
  sheetFormat?: AutoSheetFormatRule;
  orientation?: 'LANDSCAPE' | 'PORTRAIT';
  marginMm?: number;
  includeCemigStamp?: boolean;
}): SheetPaginationPlan {
  const utmZone = input.project.utmZone || 23;
  const resolvedFormat: CroquiSheetFormat =
    input.sheetFormat && input.sheetFormat !== 'AUTO' ? input.sheetFormat : 'A4';
  const resolvedOrientation: 'LANDSCAPE' | 'PORTRAIT' =
    input.orientation ?? 'LANDSCAPE';
  const marginMm = Math.max(4, input.marginMm ?? 10);
  const includeStamp = input.includeCemigStamp ?? true;
  const isExplicitLargeSheet = resolvedFormat !== 'A4';

  const validPoles = input.points
    .map((pt) => {
      const c = resolveValidUtm(pt.easting, pt.northing, pt.lat, pt.lng, utmZone);
      return c ? { pt, easting: c.easting, northing: c.northing } : null;
    })
    .filter((v): v is { pt: SurveyPoint; easting: number; northing: number } => Boolean(v));

  if (validPoles.length === 0) {
    return planRealScaleSheets({
      project: input.project,
      points: [],
      scaleDenom: input.preferredScaleDenom ?? 1000,
      formatRule: resolvedFormat,
      preferredOrientation: resolvedOrientation,
      marginMm,
      includeCemigStamp: includeStamp,
    });
  }

  let minE = Infinity;
  let maxE = -Infinity;
  let minN = Infinity;
  let maxN = -Infinity;
  for (const v of validPoles) {
    if (v.easting < minE) minE = v.easting;
    if (v.easting > maxE) maxE = v.easting;
    if (v.northing < minN) minN = v.northing;
    if (v.northing > maxN) maxN = v.northing;
  }
  const deltaE = Math.max(0, maxE - minE);
  const deltaN = Math.max(0, maxN - minN);
  const maxSpanExtent = Math.max(deltaE, deltaN);
  const totalNetworkLenM = (input.spans ?? []).reduce(
    (acc, s) => acc + (s.manualLengthM ?? s.lengthM),
    0,
  );
  const effectiveExtent = Math.max(maxSpanExtent, totalNetworkLenM);

  const requestedScale: RealEngineeringScale =
    input.preferredScaleDenom ??
    (!isExplicitLargeSheet && effectiveExtent <= 110 && deltaE <= 115 && deltaN <= 70
      ? 500
      : 1000);
  const targetCov = computeGroundCoverageM(
    resolvedFormat,
    resolvedOrientation,
    requestedScale,
    marginMm,
    includeStamp,
  );
  const singleFitW = isExplicitLargeSheet
    ? targetCov.groundW_m * 0.9
    : Math.min(230, targetCov.groundW_m * 0.85);
  const singleFitH = isExplicitLargeSheet
    ? targetCov.groundH_m * 0.9
    : Math.min(140, targetCov.groundH_m * 0.85);

  // Folha única:
  // - Em folhas grandes (A3/A2/A1/A0): se a rede inteira couber em 90% da área útil da folha, gera 01/01!
  // - Em A4: somente para obras curtas (<= 250m, <= 10 postes espalhados e dentro de 230m x 140m).
  const manySpreadPoles = validPoles.length > 10 && maxSpanExtent > 140;
  const fitsSingleSheet = isExplicitLargeSheet
    ? deltaE <= singleFitW && deltaN <= singleFitH
    : !manySpreadPoles && effectiveExtent <= 250 && deltaE <= singleFitW && deltaN <= singleFitH;

  if (fitsSingleSheet) {
    const cE = (minE + maxE) / 2;
    const cN = (minN + maxN) / 2;
    return {
      format: resolvedFormat,
      orientation: resolvedOrientation,
      scaleDenom: requestedScale,
      scaleLabel: formatEngineeringScaleLabel(requestedScale),
      overlapPct: 11,
      projectBounds: {
        minE: Number(minE.toFixed(3)),
        maxE: Number(maxE.toFixed(3)),
        minN: Number(minN.toFixed(3)),
        maxN: Number(maxN.toFixed(3)),
        deltaE: Number(deltaE.toFixed(2)),
        deltaN: Number(deltaN.toFixed(2)),
      },
      autoSelectedSingleSheet: true,
      sheets: [
        {
          index: 1,
          totalSheets: 1,
          sheetCode: '01/01',
          format: resolvedFormat,
          orientation: resolvedOrientation,
          scaleDenom: requestedScale,
          minE: Number((cE - targetCov.groundW_m / 2).toFixed(3)),
          maxE: Number((cE + targetCov.groundW_m / 2).toFixed(3)),
          minN: Number((cN - targetCov.groundH_m / 2).toFixed(3)),
          maxN: Number((cN + targetCov.groundH_m / 2).toFixed(3)),
          centerE: Number(cE.toFixed(3)),
          centerN: Number(cN.toFixed(3)),
          usableW_mm: targetCov.usableW_mm,
          usableH_mm: targetCov.usableH_mm,
          groundW_m: Number(targetCov.groundW_m.toFixed(2)),
          groundH_m: Number(targetCov.groundH_m.toFixed(2)),
          overlapM_x: 25,
          overlapM_y: 25,
        },
      ],
    };
  }

  // Articulação multi-folha no formato e orientação escolhidos (A4 padrão = 1:1.000, 230m × 140m úteis, 25m sobreposição)
  const scaleDenom: RealEngineeringScale = isExplicitLargeSheet
    ? requestedScale
    : input.preferredScaleDenom ?? 1000;
  const cov = computeGroundCoverageM(
    resolvedFormat,
    resolvedOrientation,
    scaleDenom,
    marginMm,
    includeStamp,
  );
  const usefulW =
    resolvedFormat === 'A4' && resolvedOrientation === 'LANDSCAPE' && scaleDenom === 1000
      ? 230
      : Math.max(40, Number((cov.groundW_m * 0.85).toFixed(1)));
  const usefulH =
    resolvedFormat === 'A4' && resolvedOrientation === 'LANDSCAPE' && scaleDenom === 1000
      ? 140
      : Math.max(40, Number((cov.groundH_m * 0.85).toFixed(1)));
  const overlapM = Math.max(25, Math.round(Math.min(usefulW, usefulH) * 0.12));
  const maxStepW = Math.max(20, usefulW - overlapM);
  const maxStepH = Math.max(20, usefulH - overlapM);

  // Travessia do grafo conectado (DFS preservando sequência da rede principal + derivações)
  const byId = new Map(validPoles.map((v) => [v.pt.id, v]));
  const adj = new Map<string, string[]>();
  for (const v of validPoles) adj.set(v.pt.id, []);
  for (const sp of input.spans ?? []) {
    if (byId.has(sp.fromPointId) && byId.has(sp.toPointId)) {
      adj.get(sp.fromPointId)!.push(sp.toPointId);
      adj.get(sp.toPointId)!.push(sp.fromPointId);
    }
  }

  const visited = new Set<string>();
  const orderedNodes: Array<{ pt: SurveyPoint; easting: number; northing: number }> = [];
  const sortedSeeds = [...validPoles].sort(
    (a, b) => a.pt.sequenceNumber - b.pt.sequenceNumber,
  );
  for (const seed of sortedSeeds) {
    if (visited.has(seed.pt.id)) continue;
    const stack = [seed.pt.id];
    while (stack.length > 0) {
      const curId = stack.pop()!;
      if (visited.has(curId)) continue;
      visited.add(curId);
      const node = byId.get(curId);
      if (node) orderedNodes.push(node);
      const neighbors = [...(adj.get(curId) ?? [])].sort((idA, idB) => {
        const na = byId.get(idA);
        const nb = byId.get(idB);
        return (nb?.pt.sequenceNumber ?? 0) - (na?.pt.sequenceNumber ?? 0);
      });
      for (const nId of neighbors) {
        if (!visited.has(nId)) stack.push(nId);
      }
    }
  }

  interface SheetSeed {
    easting: number;
    northing: number;
    anchorNode?: { pt: SurveyPoint; easting: number; northing: number };
    nextNode?: { pt: SurveyPoint; easting: number; northing: number };
  }

  const centers: SheetSeed[] = [];
  const isCoveredBySheet = (
    c: { easting: number; northing: number },
    e: number,
    n: number,
    marginW = usefulW / 2,
    marginH = usefulH / 2,
  ) => Math.abs(e - c.easting) <= marginW && Math.abs(n - c.northing) <= marginH;

  let idx = 0;
  let prevLastNode: { pt: SurveyPoint; easting: number; northing: number } | undefined;

  while (idx < orderedNodes.length) {
    // Pula postes já totalmente dentro da área útil de uma folha anterior
    if (centers.some((c) => isCoveredBySheet(c, orderedNodes[idx].easting, orderedNodes[idx].northing))) {
      prevLastNode = orderedNodes[idx];
      idx++;
      continue;
    }

    const startNode = orderedNodes[idx];
    // Inclui explicitamente o poste de amarração da folha anterior no enquadramento desta folha
    // sempre que ele estiver conectado ou a <= 190m, garantindo >= 1 poste repetido e >= 25m de sobreposição
    let fMinE = startNode.easting;
    let fMaxE = startNode.easting;
    let fMinN = startNode.northing;
    let fMaxN = startNode.northing;

    const anchorCandidate = (() => {
      if (!prevLastNode) return undefined;
      const dE = Math.abs(startNode.easting - prevLastNode.easting);
      const dN = Math.abs(startNode.northing - prevLastNode.northing);
      if (dE <= maxStepW && dN <= maxStepH) return prevLastNode;
      // Verifica se algum vizinho conectado a startNode já está em folha anterior e cabe no enquadramento
      const linkedPrev = (adj.get(startNode.pt.id) ?? [])
        .map((id) => byId.get(id))
        .find(
          (cand) =>
            cand &&
            centers.some((c) => isCoveredBySheet(c, cand.easting, cand.northing, cov.groundW_m / 2 - 8, cov.groundH_m / 2 - 8)) &&
            Math.abs(startNode.easting - cand.easting) <= maxStepW &&
            Math.abs(startNode.northing - cand.northing) <= maxStepH,
        );
      return linkedPrev;
    })();

    if (anchorCandidate) {
      fMinE = Math.min(fMinE, anchorCandidate.easting);
      fMaxE = Math.max(fMaxE, anchorCandidate.easting);
      fMinN = Math.min(fMinN, anchorCandidate.northing);
      fMaxN = Math.max(fMaxN, anchorCandidate.northing);
    }

    let endIdx = idx;
    while (endIdx + 1 < orderedNodes.length) {
      const cand = orderedNodes[endIdx + 1];
      const nMinE = Math.min(fMinE, cand.easting);
      const nMaxE = Math.max(fMaxE, cand.easting);
      const nMinN = Math.min(fMinN, cand.northing);
      const nMaxN = Math.max(fMaxN, cand.northing);
      if (nMaxE - nMinE <= usefulW && nMaxN - nMinN <= usefulH) {
        fMinE = nMinE;
        fMaxE = nMaxE;
        fMinN = nMinN;
        fMaxN = nMaxN;
        endIdx++;
      } else {
        break;
      }
    }

    const lastNode = orderedNodes[endIdx];
    const nextNode = endIdx + 1 < orderedNodes.length ? orderedNodes[endIdx + 1] : undefined;

    centers.push({
      easting: (fMinE + fMaxE) / 2,
      northing: (fMinN + fMaxN) / 2,
      anchorNode: lastNode,
      nextNode,
    });

    // Se o vão entre lastNode e nextNode for maior que a janela útil (ex.: vão rural > 205m),
    // cria pranchas intermediárias com sobreposição >= 25m para nunca perder trecho do vão
    if (nextNode) {
      const stepDistE = Math.abs(nextNode.easting - lastNode.easting);
      const stepDistN = Math.abs(nextNode.northing - lastNode.northing);
      const hops = Math.max(
        1,
        Math.ceil(stepDistE / maxStepW),
        Math.ceil(stepDistN / maxStepH),
      );
      if (hops > 1) {
        for (let h = 1; h < hops; h++) {
          const t = h / hops;
          centers.push({
            easting: lastNode.easting + (nextNode.easting - lastNode.easting) * t,
            northing: lastNode.northing + (nextNode.northing - lastNode.northing) * t,
            anchorNode: lastNode,
            nextNode,
          });
        }
      }
    }

    prevLastNode = lastNode;
    idx = endIdx + 1;
  }

  // Garantia final: nenhum poste de toda a obra fica de fora da cobertura física das folhas
  for (const v of validPoles) {
    const insidePhysical = centers.some((c) =>
      isCoveredBySheet(c, v.easting, v.northing, cov.groundW_m / 2 - 6, cov.groundH_m / 2 - 6),
    );
    if (!insidePhysical) {
      centers.push({
        easting: v.easting,
        northing: v.northing,
        anchorNode: v,
      });
    }
  }

  const totalSheets = Math.max(1, centers.length);
  const sheets: SheetArticulationFrame[] = centers.map((c, i) => ({
    index: i + 1,
    totalSheets,
    sheetCode: `${pad2(i + 1)}/${pad2(totalSheets)}`,
    format: resolvedFormat,
    orientation: resolvedOrientation,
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
    overlapM_x: overlapM,
    overlapM_y: overlapM,
    branchLinks: [],
  }));

  // Calcula match lines e etiquetas de amarração (REF.: PT-XXX) com ponto exato e ângulo real do vão
  const primarySheetForPoint = new Map<string, number>();
  for (const v of validPoles) {
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < sheets.length; i++) {
      const d = Math.hypot(v.easting - sheets[i].centerE, v.northing - sheets[i].centerN);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    primarySheetForPoint.set(v.pt.id, bestIdx);
  }

  for (let i = 0; i < sheets.length - 1; i++) {
    const cur = sheets[i];
    const next = sheets[i + 1];
    const edge = resolveTransitionEdge(next.centerE - cur.centerE, next.centerN - cur.centerN);

    // Procura o vão real que atravessa a transição entre a folha i e a folha i+1
    const crossingSpan = (input.spans ?? []).find((sp) => {
      const sA = primarySheetForPoint.get(sp.fromPointId);
      const sB = primarySheetForPoint.get(sp.toPointId);
      return (sA === i && sB === i + 1) || (sA === i + 1 && sB === i);
    });

    let refCode = centers[i].anchorNode?.pt.code ?? 'PT';
    let cutE = (cur.centerE + next.centerE) / 2;
    let cutN = (cur.centerN + next.centerN) / 2;
    let spanAng = Math.atan2(next.centerN - cur.centerN, next.centerE - cur.centerE);

    if (crossingSpan) {
      const nA = byId.get(crossingSpan.fromPointId);
      const nB = byId.get(crossingSpan.toPointId);
      if (nA && nB) {
        const fromInCur = primarySheetForPoint.get(crossingSpan.fromPointId) === i;
        const pOut = fromInCur ? nA : nB;
        const pIn = fromInCur ? nB : nA;
        refCode = pOut.pt.code;
        // Ponto de corte posicionado sobre o vão (45% entre o poste de amarração e o próximo poste)
        cutE = pOut.easting + (pIn.easting - pOut.easting) * 0.45;
        cutN = pOut.northing + (pIn.northing - pOut.northing) * 0.45;
        spanAng = Math.atan2(pIn.northing - pOut.northing, pIn.easting - pOut.easting);
      }
    } else if (centers[i].anchorNode && centers[i].nextNode) {
      const pOut = centers[i].anchorNode!;
      const pIn = centers[i].nextNode!;
      refCode = pOut.pt.code;
      cutE = (pOut.easting + pIn.easting) / 2;
      cutN = (pOut.northing + pIn.northing) / 2;
      spanAng = Math.atan2(pIn.northing - pOut.northing, pIn.easting - pOut.easting);
    } else {
      let bestDist = Infinity;
      for (const v of validPoles) {
        const d = Math.hypot(v.easting - cutE, v.northing - cutN);
        if (d < bestDist) {
          bestDist = d;
          refCode = v.pt.code;
        }
      }
    }

    cur.nextSheet = {
      index: next.index,
      edge,
      refPoleCode: refCode,
      cutWorldE: Number(cutE.toFixed(3)),
      cutWorldN: Number(cutN.toFixed(3)),
      spanAngleRad: spanAng,
      label: `CORTE TÉCNICO — CONTINUA NA FOLHA ${pad2(next.index)} (REF.: ${refCode})`,
    };
    next.prevSheet = {
      index: cur.index,
      edge: oppositeEdge(edge),
      refPoleCode: refCode,
      cutWorldE: Number(cutE.toFixed(3)),
      cutWorldN: Number(cutN.toFixed(3)),
      spanAngleRad: spanAng,
      label: `CONTINUAÇÃO DA FOLHA ${pad2(cur.index)} (REF.: ${refCode})`,
    };
  }

  // Derivações laterais que atravessam para folhas não adjacentes
  for (const sp of input.spans ?? []) {
    const sA = primarySheetForPoint.get(sp.fromPointId);
    const sB = primarySheetForPoint.get(sp.toPointId);
    if (sA === undefined || sB === undefined || Math.abs(sA - sB) <= 1) continue;
    const nodeA = byId.get(sp.fromPointId)!;
    const nodeB = byId.get(sp.toPointId)!;
    const edgeAB = resolveTransitionEdge(nodeB.easting - nodeA.easting, nodeB.northing - nodeA.northing);
    const angAB = Math.atan2(nodeB.northing - nodeA.northing, nodeB.easting - nodeA.easting);
    sheets[sA].branchLinks?.push({
      index: sheets[sB].index,
      edge: edgeAB,
      refPoleCode: nodeA.pt.code,
      isBranch: true,
      cutWorldE: Number(((nodeA.easting + nodeB.easting) / 2).toFixed(3)),
      cutWorldN: Number(((nodeA.northing + nodeB.northing) / 2).toFixed(3)),
      spanAngleRad: angAB,
      label: `CORTE TÉCNICO — CONTINUA NA FOLHA ${pad2(sheets[sB].index)} (REF.: ${nodeA.pt.code})`,
    });
  }

  return {
    format: resolvedFormat,
    orientation: resolvedOrientation,
    scaleDenom,
    scaleLabel: formatEngineeringScaleLabel(scaleDenom),
    overlapPct: Math.round((overlapM / usefulW) * 100),
    projectBounds: {
      minE: Number(minE.toFixed(3)),
      maxE: Number(maxE.toFixed(3)),
      minN: Number(minN.toFixed(3)),
      maxN: Number(maxN.toFixed(3)),
      deltaE: Number(deltaE.toFixed(2)),
      deltaN: Number(deltaN.toFixed(2)),
    },
    autoSelectedSingleSheet: false,
    sheets,
  };
}
