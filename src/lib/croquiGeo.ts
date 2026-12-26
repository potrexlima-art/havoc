import { latLngToUtm, utmToLatLng } from './coords';
import {
  buildTileUrl,
  SATELLITE_PROVIDERS,
  tileBoundsMercatorM,
  mercatorMToLatLng,
} from './satelliteProviders';
import type { SatelliteProvider } from '../types/models';

export interface UtmBounds {
  minE: number;
  maxE: number;
  minN: number;
  maxN: number;
}

export interface SatelliteTileSpec {
  z: number;
  x: number;
  y: number;
  url: string;
  nwEasting: number;
  nwNorthing: number;
  seEasting: number;
  seNorthing: number;
  nwMx: number;
  nwMy: number;
  seMx: number;
  seMy: number;
}

export interface CadRoad {
  id: string;
  name: string;
  highway: string;
  widthM: number;
  points: Array<{ easting: number; northing: number }>;
}

export interface CadBuilding {
  id: string;
  points: Array<{ easting: number; northing: number }>;
}

export interface CadBasemapData {
  roads: CadRoad[];
  buildings: CadBuilding[];
  source: 'OVERPASS' | 'OFFLINE_SYNTHETIC';
  fetchedAt: string;
}

// ============================================================================
// 1. Web Mercator <-> SIRGAS 2000 UTM Satellite Tile Alignment
// ============================================================================

export function lngToTileX(lng: number, z: number): number {
  return Math.floor(((lng + 180) / 360) * Math.pow(2, z));
}

export function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
      Math.pow(2, z),
  );
}

export function tileXToLng(x: number, z: number): number {
  return (x / Math.pow(2, z)) * 360 - 180;
}

export function tileYToLat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

export function isUtmBoundsContained(inner: UtmBounds, outer: UtmBounds): boolean {
  return (
    inner.minE >= outer.minE &&
    inner.maxE <= outer.maxE &&
    inner.minN >= outer.minN &&
    inner.maxN <= outer.maxN
  );
}

export function computeSatelliteTileGrid(
  bounds: UtmBounds,
  utmZone: number,
  utmHemisphere: 'S' | 'N',
  viewportWidthPx = 710,
  provider: SatelliteProvider = 'ESRI',
  tilePadding = 0,
): SatelliteTileSpec[] {
  const sw = utmToLatLng(bounds.minE, bounds.minN, utmZone, utmHemisphere);
  const ne = utmToLatLng(bounds.maxE, bounds.maxN, utmZone, utmHemisphere);

  const spec = SATELLITE_PROVIDERS[provider] ?? SATELLITE_PROVIDERS.ESRI;
  const maxNativeZ = provider === 'ESRI' ? 19 : spec.maxNativeZoom;

  const spanE = Math.max(20, bounds.maxE - bounds.minE);
  const metersPerPx = spanE / Math.max(200, viewportWidthPx);
  const cosLat = Math.max(0.2, Math.cos(((sw.lat + ne.lat) / 2) * (Math.PI / 180)));
  // At zoom z, ground resolution is 156543.03392 * cos(lat) / 2^z
  const rawZ = Math.log2((156543.03392 * cosLat) / metersPerPx);
  let z = Math.max(15, Math.min(maxNativeZ, Math.round(rawZ)));

  let xMin = lngToTileX(sw.lng, z);
  let xMax = lngToTileX(ne.lng, z);
  let yMin = latToTileY(ne.lat, z);
  let yMax = latToTileY(sw.lat, z);

  // Guard against excessive tile count on the visible grid when zoomed out far
  while ((xMax - xMin + 1) * (yMax - yMin + 1) > 36 && z > 13) {
    z -= 1;
    xMin = lngToTileX(sw.lng, z);
    xMax = lngToTileX(ne.lng, z);
    yMin = latToTileY(ne.lat, z);
    yMax = latToTileY(sw.lat, z);
  }

  // Expand pre-rendered tile buffer around visible viewport without reducing zoom `z` (full sharpness)
  const pad = Math.max(0, Math.min(3, Math.floor(tilePadding)));
  if (pad > 0) {
    const maxTileIdx = Math.pow(2, z) - 1;
    let bxMin = Math.max(0, xMin - pad);
    let bxMax = Math.min(maxTileIdx, xMax + pad);
    let byMin = Math.max(0, yMin - pad);
    let byMax = Math.min(maxTileIdx, yMax + pad);
    let curPad = pad;
    while (curPad > 0 && (bxMax - bxMin + 1) * (byMax - byMin + 1) > 81) {
      curPad -= 1;
      bxMin = Math.max(0, xMin - curPad);
      bxMax = Math.min(maxTileIdx, xMax + curPad);
      byMin = Math.max(0, yMin - curPad);
      byMax = Math.min(maxTileIdx, yMax + curPad);
    }
    xMin = bxMin;
    xMax = bxMax;
    yMin = byMin;
    yMax = byMax;
  }

  const tiles: SatelliteTileSpec[] = [];
  for (let x = xMin; x <= xMax; x++) {
    for (let y = yMin; y <= yMax; y++) {
      const { nwMx, nwMy, seMx, seMy } = tileBoundsMercatorM(x, y, z);
      const nwLl = mercatorMToLatLng(nwMx, nwMy);
      const seLl = mercatorMToLatLng(seMx, seMy);

      const nwUtm = latLngToUtm(nwLl.lat, nwLl.lng, utmZone);
      const seUtm = latLngToUtm(seLl.lat, seLl.lng, utmZone);

      tiles.push({
        z,
        x,
        y,
        url: buildTileUrl(provider, z, x, y),
        nwEasting: nwUtm.easting,
        nwNorthing: nwUtm.northing,
        seEasting: seUtm.easting,
        seNorthing: seUtm.northing,
        nwMx,
        nwMy,
        seMx,
        seMy,
      });
    }
  }

  return tiles;
}

const tileDataUrlCache = new Map<string, string>();

export function getTileCacheCount(): number {
  return tileDataUrlCache.size;
}

export async function fetchTileAsDataUrl(
  url: string,
  maxCacheEntries = 200,
): Promise<string | null> {
  const cached = tileDataUrlCache.get(url);
  if (cached) return cached;

  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        typeof reader.result === 'string'
          ? resolve(reader.result)
          : reject(new Error('Falha ao ler tile'));
      reader.onerror = () => reject(new Error('Erro FileReader'));
      reader.readAsDataURL(blob);
    });
    const cap = Math.max(12, maxCacheEntries);
    while (tileDataUrlCache.size >= cap) {
      const oldestKey = tileDataUrlCache.keys().next().value;
      if (oldestKey === undefined) break;
      tileDataUrlCache.delete(oldestKey);
    }
    tileDataUrlCache.set(url, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

// ============================================================================
// 2. Overpass / OpenStreetMap CAD Streets & Blocks Vectorizer
// ============================================================================

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  geometry?: Array<{ lat: number; lon: number }>;
  tags?: Record<string, string>;
}

export interface OverpassResponse {
  elements?: OverpassElement[];
}

function highwayWidthM(highway: string): number {
  switch (highway) {
    case 'motorway':
    case 'trunk':
    case 'primary':
      return 12;
    case 'secondary':
      return 10;
    case 'tertiary':
      return 8.5;
    case 'residential':
    case 'unclassified':
      return 7;
    case 'service':
    case 'footway':
    case 'path':
      return 4;
    default:
      return 6.5;
  }
}

export function parseOverpassToUtm(
  overpassJson: OverpassResponse,
  utmZone: number,
): CadBasemapData {
  const elements = overpassJson.elements ?? [];
  const nodeMap = new Map<number, { lat: number; lon: number }>();

  for (const el of elements) {
    if (el.type === 'node' && el.lat !== undefined && el.lon !== undefined) {
      nodeMap.set(el.id, { lat: el.lat, lon: el.lon });
    }
  }

  const roads: CadRoad[] = [];
  const buildings: CadBuilding[] = [];

  for (const el of elements) {
    if (el.type !== 'way') continue;
    const rawCoords: Array<{ lat: number; lon: number }> =
      el.geometry && el.geometry.length > 0
        ? el.geometry
        : (el.nodes ?? [])
            .map((nid) => nodeMap.get(nid))
            .filter((n): n is { lat: number; lon: number } => Boolean(n));

    if (rawCoords.length < 2) continue;

    const utmPoints = rawCoords.map((c) => {
      const u = latLngToUtm(c.lat, c.lon, utmZone);
      return { easting: u.easting, northing: u.northing };
    });

    const tags = el.tags ?? {};
    if (tags.highway) {
      roads.push({
        id: `way-${el.id}`,
        name: tags.name || tags.ref || '',
        highway: tags.highway,
        widthM: highwayWidthM(tags.highway),
        points: utmPoints,
      });
    } else if (tags.building || tags.landuse) {
      if (utmPoints.length >= 3) {
        buildings.push({
          id: `bld-${el.id}`,
          points: utmPoints,
        });
      }
    }
  }

  return {
    roads,
    buildings,
    source: 'OVERPASS',
    fetchedAt: new Date().toISOString(),
  };
}

export function createSyntheticCadBasemap(
  centerEasting: number,
  centerNorthing: number,
): CadBasemapData {
  // Fallback clean street/block CAD grid when offline without cache
  const roads: CadRoad[] = [
    {
      id: 'syn-road-1',
      name: 'Via Principal (Base Offline)',
      highway: 'secondary',
      widthM: 9,
      points: [
        { easting: centerEasting - 110, northing: centerNorthing - 60 },
        { easting: centerEasting, northing: centerNorthing - 2 },
        { easting: centerEasting + 95, northing: centerNorthing + 85 },
      ],
    },
    {
      id: 'syn-road-2',
      name: 'Via Transversal',
      highway: 'residential',
      widthM: 7,
      points: [
        { easting: centerEasting - 70, northing: centerNorthing + 55 },
        { easting: centerEasting + 80, northing: centerNorthing - 45 },
      ],
    },
  ];
  const buildings: CadBuilding[] = [
    {
      id: 'syn-blk-1',
      points: [
        { easting: centerEasting - 75, northing: centerNorthing - 12 },
        { easting: centerEasting - 25, northing: centerNorthing - 12 },
        { easting: centerEasting - 25, northing: centerNorthing + 26 },
        { easting: centerEasting - 75, northing: centerNorthing + 26 },
      ],
    },
    {
      id: 'syn-blk-2',
      points: [
        { easting: centerEasting + 18, northing: centerNorthing - 58 },
        { easting: centerEasting + 68, northing: centerNorthing - 58 },
        { easting: centerEasting + 68, northing: centerNorthing - 18 },
        { easting: centerEasting + 18, northing: centerNorthing - 18 },
      ],
    },
  ];
  return {
    roads,
    buildings,
    source: 'OFFLINE_SYNTHETIC',
    fetchedAt: new Date().toISOString(),
  };
}

export async function fetchOverpassCadBasemap(
  bounds: UtmBounds,
  utmZone: number,
  utmHemisphere: 'S' | 'N',
): Promise<CadBasemapData> {
  const sw = utmToLatLng(bounds.minE - 80, bounds.minN - 80, utmZone, utmHemisphere);
  const ne = utmToLatLng(bounds.maxE + 80, bounds.maxN + 80, utmZone, utmHemisphere);

  const cacheKey = `havoc_overpass_${utmZone}_${sw.lat.toFixed(3)}_${sw.lng.toFixed(3)}_${ne.lat.toFixed(3)}_${ne.lng.toFixed(3)}`;
  if (typeof localStorage !== 'undefined') {
    const cachedStr = localStorage.getItem(cacheKey);
    if (cachedStr) {
      try {
        const parsed = JSON.parse(cachedStr) as CadBasemapData;
        if (parsed.roads && parsed.roads.length > 0) return parsed;
      } catch {
        // ignore corrupted cache
      }
    }
  }

  const bbox = `${sw.lat.toFixed(6)},${sw.lng.toFixed(6)},${ne.lat.toFixed(6)},${ne.lng.toFixed(6)}`;
  const query = `[out:json][timeout:12];(way["highway"](${bbox});way["building"](${bbox}););out geom;`;

  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  for (const endpoint of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const json = (await res.json()) as OverpassResponse;
      const cad = parseOverpassToUtm(json, utmZone);
      if (typeof localStorage !== 'undefined' && cad.roads.length > 0) {
        try {
          localStorage.setItem(cacheKey, JSON.stringify(cad));
        } catch {
          // quota exceeded, ignore
        }
      }
      return cad;
    } catch {
      // try next mirror
    }
  }

  return createSyntheticCadBasemap(
    (bounds.minE + bounds.maxE) / 2,
    (bounds.minN + bounds.maxN) / 2,
  );
}

// ============================================================================
// 3. Anti-Overlap Label Placement for Poles and Spans
// ============================================================================

export interface SvgBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PoleSvgInput {
  id: string;
  x: number;
  y: number;
  labelWidth: number;
  labelHeight: number;
}

export interface SpanSvgInput {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelWidth: number;
  labelHeight: number;
}

export interface PoleLabelLayout {
  pointId: string;
  dx: number;
  dy: number;
  box: SvgBox;
  needsLeader: boolean;
}

export interface SpanLabelLayout {
  spanId: string;
  x: number;
  y: number;
  angleDeg: number;
  box: SvgBox;
}

export function boxesOverlap(a: SvgBox, b: SvgBox, pad = 2): boolean {
  return !(
    a.x2 + pad < b.x1 ||
    b.x2 + pad < a.x1 ||
    a.y2 + pad < b.y1 ||
    b.y2 + pad < a.y1
  );
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function computePoleLabelLayouts(
  poles: PoleSvgInput[],
  spans: SpanSvgInput[],
  drawW: number,
  drawH: number,
): Map<string, PoleLabelLayout> {
  const result = new Map<string, PoleLabelLayout>();
  const placedBoxes: SvgBox[] = poles.map((p) => ({
    x1: p.x - 12,
    y1: p.y - 12,
    x2: p.x + 12,
    y2: p.y + 12,
  }));

  // Candidate offsets around pole (8 directions x 2 radii)
  const candidates: Array<{ dx: number; dy: number; rIdx: number }> = [
    { dx: 14, dy: -16, rIdx: 0 },
    { dx: 14, dy: 6, rIdx: 0 },
    { dx: -14, dy: -16, rIdx: 0 },
    { dx: -14, dy: 6, rIdx: 0 },
    { dx: 0, dy: -26, rIdx: 0 },
    { dx: 0, dy: 16, rIdx: 0 },
    { dx: 26, dy: -28, rIdx: 1 },
    { dx: 26, dy: 18, rIdx: 1 },
    { dx: -26, dy: -28, rIdx: 1 },
    { dx: -26, dy: 18, rIdx: 1 },
    { dx: 0, dy: -42, rIdx: 1 },
    { dx: 0, dy: 32, rIdx: 1 },
  ];

  for (const pole of poles) {
    let bestScore = Infinity;
    let bestLayout: PoleLabelLayout | null = null;

    for (const c of candidates) {
      const boxX1 =
        c.dx < 0
          ? pole.x + c.dx - pole.labelWidth
          : c.dx === 0
            ? pole.x - pole.labelWidth / 2
            : pole.x + c.dx;
      const boxY1 = pole.y + c.dy;
      const box: SvgBox = {
        x1: boxX1,
        y1: boxY1,
        x2: boxX1 + pole.labelWidth,
        y2: boxY1 + pole.labelHeight,
      };

      let penalty = c.rIdx * 18;

      // Penalize out-of-bounds
      if (box.x1 < 6 || box.x2 > drawW - 6 || box.y1 < 6 || box.y2 > drawH - 6) {
        penalty += 500;
      }

      // Penalize overlap with poles & already placed labels
      for (const other of placedBoxes) {
        if (boxesOverlap(box, other, 3)) {
          penalty += 220;
        }
      }

      // Penalize crossing span centerlines
      const cx = (box.x1 + box.x2) / 2;
      const cy = (box.y1 + box.y2) / 2;
      for (const sp of spans) {
        const d = pointToSegmentDist(cx, cy, sp.x1, sp.y1, sp.x2, sp.y2);
        if (d < 13) penalty += 45;
      }

      if (penalty < bestScore) {
        bestScore = penalty;
        bestLayout = {
          pointId: pole.id,
          dx: boxX1 - pole.x,
          dy: boxY1 - pole.y,
          box,
          needsLeader: c.rIdx > 0 || Math.hypot(c.dx, c.dy) > 25,
        };
      }
    }

    if (bestLayout) {
      placedBoxes.push(bestLayout.box);
      result.set(pole.id, bestLayout);
    }
  }

  return result;
}

export function computeSpanLabelLayouts(
  spans: SpanSvgInput[],
  poleLayouts: Map<string, PoleLabelLayout>,
  drawW: number,
  drawH: number,
  poles: PoleSvgInput[] = [],
): Map<string, SpanLabelLayout> {
  const result = new Map<string, SpanLabelLayout>();
  const occupied: SvgBox[] = [
    ...poles.map((p) => ({
      x1: p.x - 13,
      y1: p.y - 13,
      x2: p.x + 13,
      y2: p.y + 13,
    })),
    ...Array.from(poleLayouts.values()).map((l) => l.box),
  ];

  for (const sp of spans) {
    const dx = sp.x2 - sp.x1;
    const dy = sp.y2 - sp.y1;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;
    const rawAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
    const angleDeg = rawAngle > 90 || rawAngle < -90 ? rawAngle + 180 : rawAngle;

    const candidates: Array<{ t: number; offsetN: number }> = [
      { t: 0.5, offsetN: -13 },
      { t: 0.5, offsetN: 15 },
      { t: 0.36, offsetN: -14 },
      { t: 0.64, offsetN: 15 },
      { t: 0.5, offsetN: -26 },
      { t: 0.5, offsetN: 26 },
    ];

    let bestScore = Infinity;
    let best: SpanLabelLayout | null = null;

    for (const cand of candidates) {
      const cx = sp.x1 + dx * cand.t + nx * cand.offsetN;
      const cy = sp.y1 + dy * cand.t + ny * cand.offsetN;
      const box: SvgBox = {
        x1: cx - sp.labelWidth / 2,
        y1: cy - sp.labelHeight / 2,
        x2: cx + sp.labelWidth / 2,
        y2: cy + sp.labelHeight / 2,
      };

      let penalty = Math.abs(cand.offsetN) * 0.4 + Math.abs(cand.t - 0.5) * 40;
      if (box.x1 < 4 || box.x2 > drawW - 4 || box.y1 < 4 || box.y2 > drawH - 4) {
        penalty += 400;
      }
      for (const occ of occupied) {
        if (boxesOverlap(box, occ, 2)) {
          penalty += 200;
        }
      }

      if (penalty < bestScore) {
        bestScore = penalty;
        best = {
          spanId: sp.id,
          x: cx,
          y: cy,
          angleDeg,
          box,
        };
      }
    }

    if (best) {
      occupied.push(best.box);
      result.set(sp.id, best);
    }
  }

  return result;
}

export interface PruningSvgInput {
  id: string;
  x: number;
  y: number;
  linkedPointId?: string;
  labelWidth: number;
  labelHeight: number;
}

export interface PruningAnchorLink {
  pruningId: string;
  targetX: number;
  targetY: number;
  distancePx: number;
}

export function findNearestAffectedAnchor(
  pruning: PruningSvgInput,
  poles: PoleSvgInput[],
  spans: SpanSvgInput[],
  maxDistPx = 180,
): PruningAnchorLink | null {
  let bestDist = Infinity;
  let bestTarget: { x: number; y: number } | null = null;

  // Check orthogonal projection onto every span segment
  for (const sp of spans) {
    const dx = sp.x2 - sp.x1;
    const dy = sp.y2 - sp.y1;
    const lenSq = dx * dx + dy * dy;
    const t =
      lenSq < 1e-6
        ? 0
        : Math.max(
            0,
            Math.min(1, ((pruning.x - sp.x1) * dx + (pruning.y - sp.y1) * dy) / lenSq),
          );
    const tx = sp.x1 + t * dx;
    const ty = sp.y1 + t * dy;
    const d = Math.hypot(pruning.x - tx, pruning.y - ty);
    if (d < bestDist) {
      bestDist = d;
      bestTarget = { x: tx, y: ty };
    }
  }

  // Check distance to each pole (or linkedPointId)
  for (const pole of poles) {
    const d = Math.hypot(pruning.x - pole.x, pruning.y - pole.y);
    const effective = pole.id === pruning.linkedPointId ? d * 0.9 : d;
    if (effective < bestDist) {
      bestDist = d;
      bestTarget = { x: pole.x, y: pole.y };
    }
  }

  if (!bestTarget || bestDist > maxDistPx) return null;
  return {
    pruningId: pruning.id,
    targetX: bestTarget.x,
    targetY: bestTarget.y,
    distancePx: Number(bestDist.toFixed(1)),
  };
}

export function computePruningLabelLayouts(
  prunings: PruningSvgInput[],
  poleLayouts: Map<string, PoleLabelLayout>,
  spanLayouts: Map<string, SpanLabelLayout>,
  poles: PoleSvgInput[],
  drawW: number,
  drawH: number,
): Map<string, PoleLabelLayout> {
  const result = new Map<string, PoleLabelLayout>();
  const occupied: SvgBox[] = [
    ...poles.map((p) => ({
      x1: p.x - 11,
      y1: p.y - 11,
      x2: p.x + 11,
      y2: p.y + 11,
    })),
    ...Array.from(poleLayouts.values()).map((l) => l.box),
    ...Array.from(spanLayouts.values()).map((l) => l.box),
    ...prunings.map((pr) => ({
      x1: pr.x - 10,
      y1: pr.y - 10,
      x2: pr.x + 10,
      y2: pr.y + 10,
    })),
  ];

  const candidates: Array<{ dx: number; dy: number; rIdx: number }> = [
    { dx: 13, dy: -12, rIdx: 0 },
    { dx: 13, dy: 6, rIdx: 0 },
    { dx: -13, dy: -12, rIdx: 0 },
    { dx: -13, dy: 6, rIdx: 0 },
    { dx: 0, dy: -24, rIdx: 0 },
    { dx: 0, dy: 14, rIdx: 0 },
    { dx: 24, dy: -26, rIdx: 1 },
    { dx: -24, dy: 18, rIdx: 1 },
  ];

  for (const pr of prunings) {
    let bestScore = Infinity;
    let best: PoleLabelLayout | null = null;

    for (const c of candidates) {
      const boxX1 =
        c.dx < 0
          ? pr.x + c.dx - pr.labelWidth
          : c.dx === 0
            ? pr.x - pr.labelWidth / 2
            : pr.x + c.dx;
      const boxY1 = pr.y + c.dy;
      const box: SvgBox = {
        x1: boxX1,
        y1: boxY1,
        x2: boxX1 + pr.labelWidth,
        y2: boxY1 + pr.labelHeight,
      };

      let penalty = c.rIdx * 16;
      if (box.x1 < 6 || box.x2 > drawW - 6 || box.y1 < 6 || box.y2 > drawH - 6) {
        penalty += 500;
      }
      for (const occ of occupied) {
        if (boxesOverlap(box, occ, 2)) {
          penalty += 210;
        }
      }

      if (penalty < bestScore) {
        bestScore = penalty;
        best = {
          pointId: pr.id,
          dx: boxX1 - pr.x,
          dy: boxY1 - pr.y,
          box,
          needsLeader: c.rIdx > 0 || Math.hypot(c.dx, c.dy) > 22,
        };
      }
    }

    if (best) {
      occupied.push(best.box);
      result.set(pr.id, best);
    }
  }

  return result;
}
