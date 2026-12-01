import type { SatelliteProvider } from '../types/models';

export interface SatelliteProviderSpec {
  id: SatelliteProvider;
  label: string;
  shortLabel: string;
  urlTemplate: string;
  attribution: string;
  maxNativeZoom: number;
  maxZoom: number;
}

export const SATELLITE_PROVIDERS: Record<SatelliteProvider, SatelliteProviderSpec> = {
  GOOGLE_HYBRID: {
    id: 'GOOGLE_HYBRID',
    label: 'Google Híbrido (Satélite + Ruas)',
    shortLabel: 'Google Híbrido',
    urlTemplate: 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    attribution: '© Google Maps Hybrid',
    maxNativeZoom: 20,
    maxZoom: 23,
  },
  GOOGLE_SAT: {
    id: 'GOOGLE_SAT',
    label: 'Google Satélite Puro',
    shortLabel: 'Google Puro',
    urlTemplate: 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
    attribution: '© Google Satellite',
    maxNativeZoom: 20,
    maxZoom: 23,
  },
  ESRI: {
    id: 'ESRI',
    label: 'Esri World Imagery',
    shortLabel: 'Esri',
    urlTemplate:
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '© Esri World Imagery',
    maxNativeZoom: 18,
    maxZoom: 23,
  },
};

export function buildTileUrl(
  provider: SatelliteProvider,
  z: number,
  x: number,
  y: number,
): string {
  const spec = SATELLITE_PROVIDERS[provider] ?? SATELLITE_PROVIDERS.GOOGLE_HYBRID;
  return spec.urlTemplate
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
}

// Web Mercator (EPSG:3857) exact spherical math matching Leaflet & Google/Esri tiles
const MERCATOR_R = 6378137;
const MERCATOR_ORIGIN = Math.PI * MERCATOR_R;
const MAX_MERC_LAT = 85.05112878;

export function latLngToMercatorM(
  lat: number,
  lng: number,
): { mx: number; my: number } {
  const clampedLat = Math.max(-MAX_MERC_LAT, Math.min(MAX_MERC_LAT, lat));
  const mx = ((lng * Math.PI) / 180) * MERCATOR_R;
  const latRad = (clampedLat * Math.PI) / 180;
  const my = Math.log(Math.tan(Math.PI / 4 + latRad / 2)) * MERCATOR_R;
  return { mx, my };
}

export function mercatorMToLatLng(
  mx: number,
  my: number,
): { lat: number; lng: number } {
  const lng = (mx / MERCATOR_R) * (180 / Math.PI);
  const lat =
    (2 * Math.atan(Math.exp(my / MERCATOR_R)) - Math.PI / 2) * (180 / Math.PI);
  return {
    lat: Number(lat.toFixed(7)),
    lng: Number(lng.toFixed(7)),
  };
}

export function tileBoundsMercatorM(
  x: number,
  y: number,
  z: number,
): { nwMx: number; nwMy: number; seMx: number; seMy: number } {
  const n = Math.pow(2, z);
  const worldSpan = MERCATOR_ORIGIN * 2;
  const tileSizeM = worldSpan / n;
  const nwMx = -MERCATOR_ORIGIN + x * tileSizeM;
  const seMx = -MERCATOR_ORIGIN + (x + 1) * tileSizeM;
  const nwMy = MERCATOR_ORIGIN - y * tileSizeM;
  const seMy = MERCATOR_ORIGIN - (y + 1) * tileSizeM;
  return { nwMx, nwMy, seMx, seMy };
}
