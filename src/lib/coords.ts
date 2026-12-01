import proj4 from 'proj4';

export interface UtmCoordinate {
  easting: number;
  northing: number;
  zone: number;
  hemisphere: 'S' | 'N';
  epsg: string;
}

export interface LatLngCoordinate {
  lat: number;
  lng: number;
}

// Register SIRGAS 2000 UTM zones covering Brazil / Minas Gerais (21S - 25S)
const SIRGAS_UTM_DEFS: Record<number, string> = {
  21: '+proj=utm +zone=21 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs',
  22: '+proj=utm +zone=22 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs',
  23: '+proj=utm +zone=23 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs',
  24: '+proj=utm +zone=24 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs',
  25: '+proj=utm +zone=25 +south +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs',
};

for (const [zoneStr, def] of Object.entries(SIRGAS_UTM_DEFS)) {
  const zone = Number(zoneStr);
  proj4.defs(`EPSG:${31960 + zone}`, def);
}

function getUtmProjString(zone: number, hemisphere: 'S' | 'N'): string {
  if (hemisphere === 'S' && SIRGAS_UTM_DEFS[zone]) {
    return `EPSG:${31960 + zone}`;
  }
  const southFlag = hemisphere === 'S' ? ' +south' : '';
  return `+proj=utm +zone=${zone}${southFlag} +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs`;
}

export function detectUtmZone(lng: number): number {
  return Math.floor((lng + 180) / 6) + 1;
}

export function latLngToUtm(
  lat: number,
  lng: number,
  forcedZone?: number,
): UtmCoordinate {
  const zone = forcedZone ?? detectUtmZone(lng);
  const hemisphere: 'S' | 'N' = lat < 0 ? 'S' : 'N';
  const targetProj = getUtmProjString(zone, hemisphere);
  const [easting, northing] = proj4('EPSG:4326', targetProj, [lng, lat]);
  const epsg =
    hemisphere === 'S' && zone >= 18 && zone <= 25
      ? `EPSG:${31960 + zone}`
      : `UTM-${zone}${hemisphere}`;
  return {
    easting: Number(easting.toFixed(3)),
    northing: Number(northing.toFixed(3)),
    zone,
    hemisphere,
    epsg,
  };
}

export function utmToLatLng(
  easting: number,
  northing: number,
  zone = 23,
  hemisphere: 'S' | 'N' = 'S',
): LatLngCoordinate {
  const sourceProj = getUtmProjString(zone, hemisphere);
  const [lng, lat] = proj4(sourceProj, 'EPSG:4326', [easting, northing]);
  return {
    lat: Number(lat.toFixed(7)),
    lng: Number(lng.toFixed(7)),
  };
}

export function formatUtm(utm: {
  easting: number;
  northing: number;
  zone: number;
  hemisphere: 'S' | 'N';
}): string {
  return `${utm.zone}${utm.hemisphere} E:${utm.easting.toFixed(2)} N:${utm.northing.toFixed(2)}`;
}

export function formatLatLng(lat: number, lng: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(6)}°${latDir}, ${Math.abs(lng).toFixed(6)}°${lngDir}`;
}

export function haversineDistanceM(
  a: LatLngCoordinate,
  b: LatLngCoordinate,
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function utmDistanceM(
  a: { easting: number; northing: number },
  b: { easting: number; northing: number },
): number {
  return Math.hypot(b.easting - a.easting, b.northing - a.northing);
}
