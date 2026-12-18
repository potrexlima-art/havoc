import type { Project, WeatherSnapshot } from '../types/models';
import { resolveProjectMunicipality } from './reverseGeocode';

export const WEATHER_CONDITION_PRESETS = [
  'Céu Limpo / Ensolarado',
  'Parcialmente Nublado / Nublado',
  'Neblina / Nevoeiro',
  'Chuva Leve a Moderada',
  'Pancadas de Chuva / Instabilidade',
  'Vento Forte',
] as const;

export function resolveEffectiveWeather(
  project?: Pick<Project, 'municipality' | 'weatherReport'>,
  explicitWeather?: WeatherSnapshot,
): WeatherSnapshot | undefined {
  return explicitWeather ?? project?.weatherReport;
}

export function formatWeatherReportSummary(
  project: Pick<Project, 'municipality' | 'autoDetectedCity' | 'weatherReport'>,
  explicitWeather?: WeatherSnapshot,
): string {
  const w = resolveEffectiveWeather(project, explicitWeather);
  const region =
    (w?.regionLabel && w.regionLabel.trim()) ||
    resolveProjectMunicipality(project) ||
    'Região não informada';
  if (!w) {
    return `Município: ${region}`;
  }
  const tempTxt = Number.isFinite(w.temperatureC)
    ? `${w.temperatureC.toFixed(0)}°C`
    : '-';
  const condTxt = w.weatherLabel?.trim() || 'Não informado';
  return `Região: ${region} | Clima: ${tempTxt} (${condTxt})`;
}

function mapWmoWeather(code: number): {
  label: string;
  lightningRisk: 'BAIXO' | 'MODERADO' | 'ALTO';
} {
  if (code >= 95) {
    return { label: 'Tempestade c/ Descargas Elétricas', lightningRisk: 'ALTO' };
  }
  if (code >= 80) {
    return { label: 'Pancadas de Chuva / Instabilidade', lightningRisk: 'MODERADO' };
  }
  if (code >= 51) {
    return { label: 'Chuva Leve a Moderada', lightningRisk: 'MODERADO' };
  }
  if (code >= 45) {
    return { label: 'Neblina / Nevoeiro', lightningRisk: 'BAIXO' };
  }
  if (code >= 2) {
    return { label: 'Parcialmente Nublado / Nublado', lightningRisk: 'BAIXO' };
  }
  return { label: 'Céu Limpo / Ensolarado', lightningRisk: 'BAIXO' };
}

export async function fetchFieldWeather(
  lat: number,
  lng: number,
): Promise<WeatherSnapshot> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m&hourly=precipitation_probability&forecast_days=1&timezone=America%2FSao_Paulo`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Erro HTTP ${res.status} ao consultar previsão do tempo.`);
  }

  const data = (await res.json()) as {
    current?: {
      temperature_2m?: number;
      relative_humidity_2m?: number;
      precipitation?: number;
      weather_code?: number;
      wind_speed_10m?: number;
      wind_gusts_10m?: number;
    };
    hourly?: {
      precipitation_probability?: number[];
    };
  };

  const cur = data.current ?? {};
  const temp = Number(cur.temperature_2m ?? 24);
  const humidity = Number(cur.relative_humidity_2m ?? 60);
  const wind = Number(cur.wind_speed_10m ?? 10);
  const gust = Number(cur.wind_gusts_10m ?? wind * 1.4);
  const precip = Number(cur.precipitation ?? 0);
  const code = Number(cur.weather_code ?? 0);
  const probs = data.hourly?.precipitation_probability ?? [];
  const maxProb = probs.length > 0 ? Math.max(...probs.slice(0, 6)) : 10;

  const { label, lightningRisk } = mapWmoWeather(code);
  const droneFlightSafe =
    lightningRisk !== 'ALTO' && gust < 38 && precip < 0.5;

  let fieldSafetyAlert: string | undefined;
  if (lightningRisk === 'ALTO') {
    fieldSafetyAlert =
      'ALERTA CRÍTICO: Risco de descargas atmosféricas. Suspender atividades em rede aérea, escadas, cestos aéreos e voos de drone.';
  } else if (gust >= 38) {
    fieldSafetyAlert =
      'VENTO FORTE: Rajadas acima de 38 km/h. Evitar decolagem de drone e redobrar atenção em içamento de postes/podas.';
  } else if (maxProb >= 70) {
    fieldSafetyAlert =
      'Alta probabilidade de chuva nas próximas horas. Proteger equipamentos RTK e planejar abrigos.';
  }

  return {
    fetchedAt: new Date().toISOString(),
    lat,
    lng,
    temperatureC: temp,
    humidityPct: humidity,
    windSpeedKmh: wind,
    windGustKmh: gust,
    precipitationProbPct: maxProb,
    precipitationMm: precip,
    weatherCode: code,
    weatherLabel: label,
    lightningRisk,
    droneFlightSafe,
    fieldSafetyAlert,
  };
}
