import type { Project } from '../types/models';

export interface ReverseGeocodeCityResult {
  city: string;
  stateCode?: string;
  formatted: string;
}

export const BRAZIL_STATE_TO_UF: Record<string, string> = {
  ACRE: 'AC',
  ALAGOAS: 'AL',
  AMAPA: 'AP',
  AMAZONAS: 'AM',
  BAHIA: 'BA',
  CEARA: 'CE',
  'DISTRITO FEDERAL': 'DF',
  'ESPIRITO SANTO': 'ES',
  GOIAS: 'GO',
  MARANHAO: 'MA',
  'MATO GROSSO': 'MT',
  'MATO GROSSO DO SUL': 'MS',
  'MINAS GERAIS': 'MG',
  PARA: 'PA',
  PARAIBA: 'PB',
  PARANA: 'PR',
  PERNAMBUCO: 'PE',
  PIAUI: 'PI',
  'RIO DE JANEIRO': 'RJ',
  'RIO GRANDE DO NORTE': 'RN',
  'RIO GRANDE DO SUL': 'RS',
  RONDONIA: 'RO',
  RORAIMA: 'RR',
  'SANTA CATARINA': 'SC',
  'SAO PAULO': 'SP',
  SERGIPE: 'SE',
  TOCANTINS: 'TO',
};

const REVERSE_GEOCODE_CACHE_KEY = 'havoc_reverse_geocode_city_cache_v1';
const REVERSE_GEOCODE_MAX_CACHE = 60;

const memoryCache = new Map<string, ReverseGeocodeCityResult>();
const inFlightRequests = new Map<string, Promise<ReverseGeocodeCityResult | null>>();

function normalizeLookupText(value: string): string {
  return value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

export function isValidGpsCoord(lat?: number, lng?: number): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return false;
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return false;
  return true;
}

export function isPlaceholderMunicipality(value?: string): boolean {
  if (!value) return true;
  const norm = normalizeLookupText(value);
  return (
    !norm ||
    norm === '-' ||
    norm === '—' ||
    norm === 'MINAS GERAIS' ||
    norm === 'MG' ||
    norm === 'A DEFINIR' ||
    norm === 'NAO INFORMADO' ||
    norm === 'NAO INFORMADA' ||
    norm === 'REGIAO NAO INFORMADA' ||
    norm === 'MUNICIPIO NAO INFORMADO'
  );
}

export function extractCityUfFromNominatim(
  address?: Record<string, unknown>,
): ReverseGeocodeCityResult | null {
  if (!address || typeof address !== 'object') return null;
  const rawCity =
    address.city ??
    address.town ??
    address.municipality ??
    address.village ??
    address.city_district ??
    address.county;
  const city = typeof rawCity === 'string' ? rawCity.trim() : '';
  if (!city) return null;

  let stateCode: string | undefined;
  const rawStateCode = address.state_code;
  if (typeof rawStateCode === 'string' && /^[A-Za-z]{2}$/.test(rawStateCode.trim())) {
    stateCode = rawStateCode.trim().toUpperCase();
  }
  if (!stateCode) {
    const isoLvl4 = address['ISO3166-2-lvl4'];
    if (typeof isoLvl4 === 'string') {
      const cleaned = isoLvl4.trim().toUpperCase().replace(/^BR-/, '');
      if (/^[A-Z]{2}$/.test(cleaned)) {
        stateCode = cleaned;
      }
    }
  }
  if (!stateCode && typeof address.state === 'string') {
    const normState = normalizeLookupText(address.state);
    if (/^[A-Z]{2}$/.test(normState)) {
      stateCode = normState;
    } else if (BRAZIL_STATE_TO_UF[normState]) {
      stateCode = BRAZIL_STATE_TO_UF[normState];
    }
  }

  return {
    city,
    stateCode,
    formatted: stateCode ? `${city} - ${stateCode}` : city,
  };
}

function buildCoordCacheKey(lat: number, lng: number): string {
  return `${lat.toFixed(2)},${lng.toFixed(2)}`;
}

function readLocalCache(): Record<string, ReverseGeocodeCityResult> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(REVERSE_GEOCODE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalCache(key: string, value: ReverseGeocodeCityResult): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const prev = readLocalCache();
    const keys = Object.keys(prev);
    if (!prev[key] && keys.length >= REVERSE_GEOCODE_MAX_CACHE) {
      delete prev[keys[0]];
    }
    prev[key] = value;
    localStorage.setItem(REVERSE_GEOCODE_CACHE_KEY, JSON.stringify(prev));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function getCachedReverseGeocodeCity(
  lat: number,
  lng: number,
): ReverseGeocodeCityResult | null {
  if (!isValidGpsCoord(lat, lng)) return null;
  const key = buildCoordCacheKey(lat, lng);
  const memHit = memoryCache.get(key);
  if (memHit) return memHit;
  const disk = readLocalCache();
  const diskHit = disk[key];
  if (diskHit && typeof diskHit.formatted === 'string' && diskHit.formatted.trim()) {
    memoryCache.set(key, diskHit);
    return diskHit;
  }
  return null;
}

export function clearReverseGeocodeCache(): void {
  memoryCache.clear();
  inFlightRequests.clear();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(REVERSE_GEOCODE_CACHE_KEY);
    }
  } catch {
    // Ignore
  }
}

export async function reverseGeocodeCity(
  lat: number,
  lng: number,
  opts?: {
    timeoutMs?: number;
    forceRefresh?: boolean;
    fetchImpl?: typeof fetch;
  },
): Promise<ReverseGeocodeCityResult | null> {
  if (!isValidGpsCoord(lat, lng)) return null;
  const key = buildCoordCacheKey(lat, lng);

  if (!opts?.forceRefresh) {
    const cached = getCachedReverseGeocodeCity(lat, lng);
    if (cached) return cached;
    const pending = inFlightRequests.get(key);
    if (pending) return pending;
  }

  const fetchFn = opts?.fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!fetchFn) return null;

  const promise = (async (): Promise<ReverseGeocodeCityResult | null> => {
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    const timeoutMs = opts?.timeoutMs ?? 4000;
    const timer =
      controller !== undefined
        ? setTimeout(() => controller.abort(), timeoutMs)
        : undefined;
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        lat.toFixed(6),
      )}&lon=${encodeURIComponent(
        lng.toFixed(6),
      )}&accept-language=pt-BR&addressdetails=1`;
      const resp = await fetchFn(url, {
        headers: { Accept: 'application/json' },
        signal: controller?.signal,
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as { address?: Record<string, unknown> };
      const extracted = extractCityUfFromNominatim(data?.address);
      if (!extracted) return null;
      memoryCache.set(key, extracted);
      writeLocalCache(key, extracted);
      return extracted;
    } catch {
      return null;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      inFlightRequests.delete(key);
    }
  })();

  if (!opts?.forceRefresh) {
    inFlightRequests.set(key, promise);
  }
  return promise;
}

export function resolveProjectMunicipality(
  project?: Pick<Project, 'municipality' | 'autoDetectedCity' | 'weatherReport'>,
): string {
  if (!project) return '';
  if (project.municipality?.trim() && !isPlaceholderMunicipality(project.municipality)) {
    return project.municipality.trim();
  }
  if (project.autoDetectedCity?.trim() && !isPlaceholderMunicipality(project.autoDetectedCity)) {
    return project.autoDetectedCity.trim();
  }
  if (
    project.weatherReport?.regionLabel?.trim() &&
    !isPlaceholderMunicipality(project.weatherReport.regionLabel)
  ) {
    return project.weatherReport.regionLabel.trim();
  }
  return project.municipality?.trim() || '';
}
