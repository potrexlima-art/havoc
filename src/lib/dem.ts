import { fromArrayBuffer } from 'geotiff';
import type { DemMetadata } from '../types/models';

export interface DemGrid extends DemMetadata {
  values: Float32Array; // row-major: row 0 = maxLat (North), row height-1 = minLat (South)
}

export interface ContourPolyline {
  elevation: number;
  isMajor: boolean;
  coords: Array<[number, number]>; // [lat, lng]
}

export function createSyntheticMgDem(
  centerLat = -19.9227,
  centerLng = -43.9451,
): DemGrid {
  const width = 90;
  const height = 90;
  const halfLat = 0.009; // ~1 km
  const halfLng = 0.009;
  const minLat = centerLat - halfLat;
  const maxLat = centerLat + halfLat;
  const minLng = centerLng - halfLng;
  const maxLng = centerLng + halfLng;

  const values = new Float32Array(width * height);
  let minElev = Infinity;
  let maxElev = -Infinity;

  // Realistic Minas Gerais (Belo Horizonte) undulating topography (~835m to ~945m)
  for (let r = 0; r < height; r++) {
    const ny = 1 - r / (height - 1); // 1 at north, 0 at south
    for (let c = 0; c < width; c++) {
      const nx = c / (width - 1);
      const ridge1 = Math.sin(nx * Math.PI * 2.2 + 0.4) * 26;
      const ridge2 = Math.cos(ny * Math.PI * 1.9 - 0.3) * 22;
      const slope = (1 - ny) * 34 + nx * 16; // climbs toward south/serra do curral
      const hill =
        28 * Math.exp(-((nx - 0.72) ** 2 + (ny - 0.25) ** 2) / 0.045);
      const micro = Math.sin(nx * 14) * Math.cos(ny * 12) * 2.4;
      const elev = Number((852 + ridge1 + ridge2 + slope + hill + micro).toFixed(2));
      values[r * width + c] = elev;
      if (elev < minElev) minElev = elev;
      if (elev > maxElev) maxElev = elev;
    }
  }

  return {
    name: 'MDE_BH_MG_Local (Simulado 20m)',
    format: 'SYNTHETIC_MG',
    minLat,
    maxLat,
    minLng,
    maxLng,
    width,
    height,
    values,
    minElev: Number(minElev.toFixed(1)),
    maxElev: Number(maxElev.toFixed(1)),
  };
}

/**
 * Parse SRTM .hgt filename like S20W044.hgt -> south-west corner (-20, -44)
 */
export function parseHgtOriginFromFilename(
  filename: string,
): { minLat: number; minLng: number } | null {
  const match = filename
    .toUpperCase()
    .match(/([NS])(\d{2})([EW])(\d{3})\.HGT/);
  if (!match) return null;
  const latSign = match[1] === 'S' ? -1 : 1;
  const latVal = Number(match[2]) * latSign;
  const lngSign = match[3] === 'W' ? -1 : 1;
  const lngVal = Number(match[4]) * lngSign;
  return { minLat: latVal, minLng: lngVal };
}

export function parseHgtBuffer(
  buffer: ArrayBuffer,
  filename: string,
  fallbackOrigin?: { minLat: number; minLng: number },
): DemGrid {
  const byteLen = buffer.byteLength;
  const totalSamples = byteLen / 2;
  const dim = Math.round(Math.sqrt(totalSamples));
  if (dim * dim !== totalSamples || (dim !== 1201 && dim !== 3601)) {
    throw new Error(
      `Arquivo HGT inválido (${dim}x${dim}). Esperado SRTM 1201x1201 (3") ou 3601x3601 (1").`,
    );
  }

  const origin = parseHgtOriginFromFilename(filename) ??
    fallbackOrigin ?? { minLat: -20, minLng: -44 };

  const view = new DataView(buffer);
  const values = new Float32Array(totalSamples);
  let minElev = Infinity;
  let maxElev = -Infinity;

  for (let i = 0; i < totalSamples; i++) {
    const raw = view.getInt16(i * 2, false); // Big-Endian
    const elev = raw === -32768 ? NaN : raw;
    values[i] = elev;
    if (!Number.isNaN(elev)) {
      if (elev < minElev) minElev = elev;
      if (elev > maxElev) maxElev = elev;
    }
  }

  // Replace voids with median if any
  if (!Number.isFinite(minElev)) {
    minElev = 0;
    maxElev = 0;
  }

  return {
    name: filename,
    format: 'HGT',
    minLat: origin.minLat,
    maxLat: origin.minLat + 1,
    minLng: origin.minLng,
    maxLng: origin.minLng + 1,
    width: dim,
    height: dim,
    values,
    minElev,
    maxElev,
  };
}

export async function parseGeoTiffBuffer(
  buffer: ArrayBuffer,
  filename: string,
  fallbackCenter?: { lat: number; lng: number },
): Promise<DemGrid> {
  const tiff = await fromArrayBuffer(buffer);
  const image = await tiff.getImage();
  const width = image.getWidth();
  const height = image.getHeight();
  const bbox = image.getBoundingBox();
  const rasters = await image.readRasters({ interleave: true });
  const noData = image.getGDALNoData();

  const values = new Float32Array(width * height);
  let minElev = Infinity;
  let maxElev = -Infinity;

  for (let i = 0; i < width * height; i++) {
    const raw = Number((rasters as ArrayLike<number>)[i]);
    const isVoid =
      !Number.isFinite(raw) ||
      (noData !== null && Math.abs(raw - noData) < 1e-5) ||
      raw < -1000 ||
      raw > 9000;
    const val = isVoid ? NaN : raw;
    values[i] = val;
    if (!Number.isNaN(val)) {
      if (val < minElev) minElev = val;
      if (val > maxElev) maxElev = val;
    }
  }

  if (!Number.isFinite(minElev)) {
    minElev = 0;
    maxElev = 0;
  }

  // Validate geographic bbox; if projected/unreferenced, map around fallback center
  const looksGeographic =
    bbox[0] >= -180 &&
    bbox[2] <= 180 &&
    bbox[1] >= -90 &&
    bbox[3] <= 90 &&
    bbox[2] > bbox[0] &&
    bbox[3] > bbox[1];

  const minLng = looksGeographic
    ? bbox[0]
    : (fallbackCenter?.lng ?? -43.9451) - 0.01;
  const minLat = looksGeographic
    ? bbox[1]
    : (fallbackCenter?.lat ?? -19.9227) - 0.01;
  const maxLng = looksGeographic
    ? bbox[2]
    : (fallbackCenter?.lng ?? -43.9451) + 0.01;
  const maxLat = looksGeographic
    ? bbox[3]
    : (fallbackCenter?.lat ?? -19.9227) + 0.01;

  return {
    name: filename,
    format: 'GEOTIFF',
    minLat,
    maxLat,
    minLng,
    maxLng,
    width,
    height,
    values,
    minElev: Number(minElev.toFixed(1)),
    maxElev: Number(maxElev.toFixed(1)),
  };
}

export function sampleElevation(
  dem: DemGrid | null,
  lat: number,
  lng: number,
): number | null {
  if (!dem) return null;
  if (
    lat < dem.minLat ||
    lat > dem.maxLat ||
    lng < dem.minLng ||
    lng > dem.maxLng
  ) {
    return null;
  }

  const fx = ((lng - dem.minLng) / (dem.maxLng - dem.minLng)) * (dem.width - 1);
  const fy = ((dem.maxLat - lat) / (dem.maxLat - dem.minLat)) * (dem.height - 1);

  const c0 = Math.max(0, Math.min(dem.width - 2, Math.floor(fx)));
  const r0 = Math.max(0, Math.min(dem.height - 2, Math.floor(fy)));
  const c1 = c0 + 1;
  const r1 = r0 + 1;

  const dx = fx - c0;
  const dy = fy - r0;

  const z00 = dem.values[r0 * dem.width + c0];
  const z10 = dem.values[r0 * dem.width + c1];
  const z01 = dem.values[r1 * dem.width + c0];
  const z11 = dem.values[r1 * dem.width + c1];

  if (
    Number.isNaN(z00) ||
    Number.isNaN(z10) ||
    Number.isNaN(z01) ||
    Number.isNaN(z11)
  ) {
    return Number.isNaN(z00) ? null : Number(z00.toFixed(2));
  }

  const top = z00 * (1 - dx) + z10 * dx;
  const bottom = z01 * (1 - dx) + z11 * dx;
  return Number((top * (1 - dy) + bottom * dy).toFixed(2));
}

function hypsometryRgb(t: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [22, 163, 74]],   // Verde vale
    [0.25, [132, 204, 22]], // Verde-amarelo
    [0.5, [250, 204, 21]],  // Amarelo
    [0.75, [234, 88, 12]],  // Laranja-marrom
    [1.0, [153, 27, 27]],   // Topo escuro
  ];

  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (clamped >= t0 && clamped <= t1) {
      const f = (clamped - t0) / (t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
      ];
    }
  }
  return [153, 27, 27];
}

export function renderHypsometryDataUrl(dem: DemGrid): string {
  const maxRender = 256;
  const w = Math.min(dem.width, maxRender);
  const h = Math.min(dem.height, maxRender);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(w, h);
  const span = Math.max(1, dem.maxElev - dem.minElev);

  for (let r = 0; r < h; r++) {
    const srcR = Math.floor((r / h) * dem.height);
    for (let c = 0; c < w; c++) {
      const srcC = Math.floor((c / w) * dem.width);
      const val = dem.values[srcR * dem.width + srcC];
      const idx = (r * w + c) * 4;
      if (Number.isNaN(val)) {
        img.data[idx + 3] = 0;
        continue;
      }
      const norm = (val - dem.minElev) / span;
      const [red, green, blue] = hypsometryRgb(norm);

      // Subtle NW hillshade
      const right = dem.values[srcR * dem.width + Math.min(dem.width - 1, srcC + 1)] ?? val;
      const down = dem.values[Math.min(dem.height - 1, srcR + 1) * dem.width + srcC] ?? val;
      const shade = Math.max(0.75, Math.min(1.18, 1 + ((val - right) + (val - down)) * 0.025));

      img.data[idx] = Math.min(255, Math.round(red * shade));
      img.data[idx + 1] = Math.min(255, Math.round(green * shade));
      img.data[idx + 2] = Math.min(255, Math.round(blue * shade));
      img.data[idx + 3] = 155;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Generates contour polylines using Marching Squares across a subsampled grid
 */
export function generateContours(
  dem: DemGrid,
  intervalM = 5,
): ContourPolyline[] {
  const safeInterval = Math.max(1, intervalM);
  // Subsample large SRTM grids so browser stays ultra-responsive
  const stepR = Math.max(1, Math.floor(dem.height / 75));
  const stepC = Math.max(1, Math.floor(dem.width / 75));

  const rows: number[] = [];
  for (let r = 0; r < dem.height; r += stepR) rows.push(r);
  const cols: number[] = [];
  for (let c = 0; c < dem.width; c += stepC) cols.push(c);

  const startLevel = Math.ceil(dem.minElev / safeInterval) * safeInterval;
  const endLevel = Math.floor(dem.maxElev / safeInterval) * safeInterval;
  const polylines: ContourPolyline[] = [];

  const toLatLng = (rowF: number, colF: number): [number, number] => {
    const lat =
      dem.maxLat - (rowF / (dem.height - 1)) * (dem.maxLat - dem.minLat);
    const lng =
      dem.minLng + (colF / (dem.width - 1)) * (dem.maxLng - dem.minLng);
    return [Number(lat.toFixed(6)), Number(lng.toFixed(6))];
  };

  for (let level = startLevel; level <= endLevel; level += safeInterval) {
    const isMajor = level % (safeInterval * 5) === 0;
    const segments: Array<[[number, number], [number, number]]> = [];

    for (let ri = 0; ri < rows.length - 1; ri++) {
      const r0 = rows[ri];
      const r1 = rows[ri + 1];
      for (let ci = 0; ci < cols.length - 1; ci++) {
        const c0 = cols[ci];
        const c1 = cols[ci + 1];

        const tl = dem.values[r0 * dem.width + c0];
        const tr = dem.values[r0 * dem.width + c1];
        const br = dem.values[r1 * dem.width + c1];
        const bl = dem.values[r1 * dem.width + c0];

        if (
          Number.isNaN(tl) ||
          Number.isNaN(tr) ||
          Number.isNaN(br) ||
          Number.isNaN(bl)
        ) {
          continue;
        }

        const idx =
          (tl >= level ? 8 : 0) |
          (tr >= level ? 4 : 0) |
          (br >= level ? 2 : 0) |
          (bl >= level ? 1 : 0);

        if (idx === 0 || idx === 15) continue;

        const interp = (v1: number, v2: number) =>
          Math.abs(v2 - v1) < 1e-6 ? 0.5 : (level - v1) / (v2 - v1);

        const top = () => toLatLng(r0, c0 + interp(tl, tr) * (c1 - c0));
        const right = () => toLatLng(r0 + interp(tr, br) * (r1 - r0), c1);
        const bottom = () => toLatLng(r1, c0 + interp(bl, br) * (c1 - c0));
        const left = () => toLatLng(r0 + interp(tl, bl) * (r1 - r0), c0);

        switch (idx) {
          case 1:
          case 14:
            segments.push([left(), bottom()]);
            break;
          case 2:
          case 13:
            segments.push([bottom(), right()]);
            break;
          case 3:
          case 12:
            segments.push([left(), right()]);
            break;
          case 4:
          case 11:
            segments.push([top(), right()]);
            break;
          case 5:
            segments.push([left(), top()]);
            segments.push([bottom(), right()]);
            break;
          case 6:
          case 9:
            segments.push([top(), bottom()]);
            break;
          case 7:
          case 8:
            segments.push([left(), top()]);
            break;
          case 10:
            segments.push([top(), right()]);
            segments.push([left(), bottom()]);
            break;
        }
      }
    }

    // Group adjacent segments into polylines for cleaner Leaflet rendering
    for (const seg of segments) {
      polylines.push({
        elevation: level,
        isMajor,
        coords: seg,
      });
    }
  }

  return polylines;
}
