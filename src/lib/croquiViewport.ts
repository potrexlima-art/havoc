import type { CroquiTextAlign, LabelOffsetEntry } from '../types/models';
import { latLngToUtm, utmToLatLng } from './coords';
import { latLngToMercatorM, mercatorMToLatLng } from './satelliteProviders';
import type { SheetArticulationFrame } from './sheetPagination';

export interface UtmBounds {
  minE: number;
  maxE: number;
  minN: number;
  maxN: number;
}

export interface CroquiViewport {
  cx: number;
  cy: number;
  centerMx: number;
  centerMy: number;
  mercScale: number;
  cosLat: number;
  scalePxPerM: number;
  viewCx: number;
  viewCy: number;
  drawW: number;
  drawH: number;
  utmZone: number;
  utmHemisphere: 'S' | 'N';
}

export interface CreateCroquiViewportParams {
  baseExtent: UtmBounds;
  zoom: number;
  panDE: number;
  panDN: number;
  drawW: number;
  drawH: number;
  pad: number;
  utmZone: number;
  utmHemisphere: 'S' | 'N';
  exportSheetOverride?: SheetArticulationFrame | null;
}

/**
 * Pure viewport builder shared across interactive Croqui canvas, DUAL_SPLIT CAD board,
 * 300 DPI multi-sheet exporter, and Technical Report snapshot.
 */
export function createCroquiViewport(
  params: CreateCroquiViewportParams,
): CroquiViewport {
  const {
    baseExtent,
    zoom,
    panDE,
    panDN,
    drawW,
    drawH,
    pad,
    utmZone,
    utmHemisphere,
    exportSheetOverride,
  } = params;

  const cx = exportSheetOverride
    ? exportSheetOverride.centerE
    : (baseExtent.minE + baseExtent.maxE) / 2 + panDE;
  const cy = exportSheetOverride
    ? exportSheetOverride.centerN
    : (baseExtent.minN + baseExtent.maxN) / 2 + panDN;

  const sw = utmToLatLng(baseExtent.minE, baseExtent.minN, utmZone, utmHemisphere);
  const ne = utmToLatLng(baseExtent.maxE, baseExtent.maxN, utmZone, utmHemisphere);
  const centerLl = utmToLatLng(cx, cy, utmZone, utmHemisphere);

  const swM = latLngToMercatorM(sw.lat, sw.lng);
  const neM = latLngToMercatorM(ne.lat, ne.lng);
  const centerM = latLngToMercatorM(centerLl.lat, centerLl.lng);
  const cosLat = Math.max(0.2, Math.cos((centerLl.lat * Math.PI) / 180));

  const spanMx = Math.max(45 / cosLat, Math.abs(neM.mx - swM.mx));
  const spanMy = Math.max(45 / cosLat, Math.abs(neM.my - swM.my));
  const baseMercScale = Math.min(
    (drawW - pad * 2) / spanMx,
    (drawH - pad * 2) / spanMy,
  );
  const mercScale = exportSheetOverride
    ? Math.min(
        drawW / Math.max(10, exportSheetOverride.groundW_m),
        drawH / Math.max(10, exportSheetOverride.groundH_m),
      ) * cosLat
    : baseMercScale * zoom;
  const scalePxPerM = mercScale / cosLat;

  return {
    cx,
    cy,
    centerMx: centerM.mx,
    centerMy: centerM.my,
    mercScale,
    cosLat,
    scalePxPerM,
    viewCx: drawW / 2,
    viewCy: drawH / 2,
    drawW,
    drawH,
    utmZone,
    utmHemisphere,
  };
}

export function mercatorToCanvas(
  mx: number,
  my: number,
  viewport: CroquiViewport,
): { x: number; y: number } {
  return {
    x: viewport.viewCx + (mx - viewport.centerMx) * viewport.mercScale,
    y: viewport.viewCy - (my - viewport.centerMy) * viewport.mercScale,
  };
}

/**
 * Single shared pure projection: maps world UTM coordinates (e.g. worldX + worldOffsetX,
 * worldY + worldOffsetY) directly into canvas/SVG coordinates for any viewport.
 */
export function worldToCanvas(
  worldEasting: number,
  worldNorthing: number,
  viewport: CroquiViewport,
): { x: number; y: number } {
  const ll = utmToLatLng(
    worldEasting,
    worldNorthing,
    viewport.utmZone,
    viewport.utmHemisphere,
  );
  const m = latLngToMercatorM(ll.lat, ll.lng);
  return mercatorToCanvas(m.mx, m.my, viewport);
}

export function canvasToWorld(
  svgX: number,
  svgY: number,
  viewport: CroquiViewport,
): { easting: number; northing: number } {
  const mx = viewport.centerMx + (svgX - viewport.viewCx) / viewport.mercScale;
  const my = viewport.centerMy - (svgY - viewport.viewCy) / viewport.mercScale;
  const ll = mercatorMToLatLng(mx, my);
  const u = latLngToUtm(ll.lat, ll.lng, viewport.utmZone);
  return { easting: u.easting, northing: u.northing };
}

export function computeVisibleWorldBounds(viewport: CroquiViewport): UtmBounds {
  const nw = canvasToWorld(0, 0, viewport);
  const se = canvasToWorld(viewport.drawW, viewport.drawH, viewport);
  return {
    minE: Math.min(nw.easting, se.easting),
    maxE: Math.max(nw.easting, se.easting),
    minN: Math.min(nw.northing, se.northing),
    maxN: Math.max(nw.northing, se.northing),
  };
}

/**
 * Expands a UtmBounds box by `marginRatio` (default 15% on each side) for viewport culling.
 */
export function expandBounds(bounds: UtmBounds, marginRatio = 0.15): UtmBounds {
  const spanE = Math.max(1, bounds.maxE - bounds.minE);
  const spanN = Math.max(1, bounds.maxN - bounds.minN);
  const padE = spanE * marginRatio;
  const padN = spanN * marginRatio;
  return {
    minE: bounds.minE - padE,
    maxE: bounds.maxE + padE,
    minN: bounds.minN - padN,
    maxN: bounds.maxN + padN,
  };
}

/** Returns true if a UTM coordinate lies within the given bounds. */
export function isPointInBounds(
  easting: number,
  northing: number,
  bounds: UtmBounds,
): boolean {
  return (
    easting >= bounds.minE &&
    easting <= bounds.maxE &&
    northing >= bounds.minN &&
    northing <= bounds.maxN
  );
}

/** Returns true if a segment's bounding box intersects the given bounds. */
export function isSegmentInBounds(
  e1: number,
  n1: number,
  e2: number,
  n2: number,
  bounds: UtmBounds,
): boolean {
  const segMinE = Math.min(e1, e2);
  const segMaxE = Math.max(e1, e2);
  const segMinN = Math.min(n1, n2);
  const segMaxN = Math.max(n1, n2);
  return (
    segMaxE >= bounds.minE &&
    segMinE <= bounds.maxE &&
    segMaxN >= bounds.minN &&
    segMinN <= bounds.maxN
  );
}

export function canvasDeltaToWorldOffset(
  dxSvg: number,
  dySvg: number,
  viewport: Pick<CroquiViewport, 'scalePxPerM'>,
): { worldOffsetX: number; worldOffsetY: number } {
  const scale = Math.max(1e-4, viewport.scalePxPerM);
  return {
    worldOffsetX: Number((dxSvg / scale).toFixed(4)),
    worldOffsetY: Number((-dySvg / scale).toFixed(4)),
  };
}

export function worldOffsetToCanvasDelta(
  worldOffsetX: number,
  worldOffsetY: number,
  viewport: Pick<CroquiViewport, 'scalePxPerM'>,
): { dx: number; dy: number } {
  return {
    dx: worldOffsetX * viewport.scalePxPerM,
    dy: -worldOffsetY * viewport.scalePxPerM,
  };
}

export function resolveLabelWorldOffset(
  entry: LabelOffsetEntry | undefined,
  legacyScalePxPerM = 8.333,
): {
  worldOffsetX: number;
  worldOffsetY: number;
  hasCustomOffset: boolean;
  isManuallyPositioned: boolean;
  align: CroquiTextAlign | undefined;
  rotation: number | undefined;
  hasCustomStyle: boolean;
} {
  if (!entry) {
    return {
      worldOffsetX: 0,
      worldOffsetY: 0,
      hasCustomOffset: false,
      isManuallyPositioned: false,
      align: undefined,
      rotation: undefined,
      hasCustomStyle: false,
    };
  }
  const wx =
    typeof entry.manualOffsetUtmX === 'number' && Number.isFinite(entry.manualOffsetUtmX)
      ? entry.manualOffsetUtmX
      : typeof entry.customOffsetUtmX === 'number' && Number.isFinite(entry.customOffsetUtmX)
        ? entry.customOffsetUtmX
        : typeof entry.worldOffsetX === 'number' && Number.isFinite(entry.worldOffsetX)
          ? entry.worldOffsetX
          : typeof entry.dE === 'number' && Number.isFinite(entry.dE)
            ? entry.dE
            : (entry.dx ?? 0) / Math.max(0.05, legacyScalePxPerM);
  const wy =
    typeof entry.manualOffsetUtmY === 'number' && Number.isFinite(entry.manualOffsetUtmY)
      ? entry.manualOffsetUtmY
      : typeof entry.customOffsetUtmY === 'number' && Number.isFinite(entry.customOffsetUtmY)
        ? entry.customOffsetUtmY
        : typeof entry.worldOffsetY === 'number' && Number.isFinite(entry.worldOffsetY)
          ? entry.worldOffsetY
          : typeof entry.dN === 'number' && Number.isFinite(entry.dN)
            ? entry.dN
            : -(entry.dy ?? 0) / Math.max(0.05, legacyScalePxPerM);

  const isManuallyPositioned = Boolean(entry.isManuallyPositioned);
  const hasCustomOffset =
    isManuallyPositioned ||
    Math.hypot(wx, wy) > 0.05 ||
    Math.hypot(entry.dx ?? 0, entry.dy ?? 0) > 1;
  const align: CroquiTextAlign | undefined =
    entry.align === 'left' || entry.align === 'center' || entry.align === 'right'
      ? entry.align
      : undefined;
  const rotation =
    typeof entry.rotation === 'number' && Number.isFinite(entry.rotation)
      ? entry.rotation
      : undefined;
  const hasCustomStyle = Boolean(align || rotation !== undefined);
  return {
    worldOffsetX: wx,
    worldOffsetY: wy,
    hasCustomOffset,
    isManuallyPositioned,
    align,
    rotation,
    hasCustomStyle,
  };
}

/**
 * Resolves a label's exact canvas position using `worldToCanvas(worldX + worldOffsetX, worldY + worldOffsetY, viewport)`
 * whenever a user-adjusted world offset exists (100% zoom & pan invariant), falling back to the default
 * relative canvas offset only before the user moves the label.
 */
export function resolveAnchoredLabelCanvasPos(
  baseWorldX: number,
  baseWorldY: number,
  defaultCanvasDx: number,
  defaultCanvasDy: number,
  entry: LabelOffsetEntry | undefined,
  viewport: CroquiViewport,
): {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  dx: number;
  dy: number;
  hasCustomOffset: boolean;
  worldOffsetX: number;
  worldOffsetY: number;
} {
  const baseCanvas = worldToCanvas(baseWorldX, baseWorldY, viewport);
  const { worldOffsetX, worldOffsetY, hasCustomOffset } = resolveLabelWorldOffset(
    entry,
    viewport.scalePxPerM,
  );
  if (hasCustomOffset) {
    const pos = worldToCanvas(
      baseWorldX + worldOffsetX,
      baseWorldY + worldOffsetY,
      viewport,
    );
    return {
      x: pos.x,
      y: pos.y,
      baseX: baseCanvas.x,
      baseY: baseCanvas.y,
      dx: pos.x - baseCanvas.x,
      dy: pos.y - baseCanvas.y,
      hasCustomOffset: true,
      worldOffsetX,
      worldOffsetY,
    };
  }
  return {
    x: baseCanvas.x + defaultCanvasDx,
    y: baseCanvas.y + defaultCanvasDy,
    baseX: baseCanvas.x,
    baseY: baseCanvas.y,
    dx: defaultCanvasDx,
    dy: defaultCanvasDy,
    hasCustomOffset: false,
    worldOffsetX: 0,
    worldOffsetY: 0,
  };
}
