import { useSyncExternalStore } from 'react';
import { latLngToUtm } from './coords';
import type { LiveTelemetry } from '../types/models';

const createInitialTelemetry = (): LiveTelemetry => {
  const lat = -19.9227;
  const lng = -43.9451;
  const utm = latLngToUtm(lat, lng, 23);
  return {
    lat,
    lng,
    easting: utm.easting,
    northing: utm.northing,
    utmZone: utm.zone,
    utmHemisphere: utm.hemisphere,
    elevation: 873.5,
    elevationSource: 'MDE',
    accuracyM: 99,
    fixQuality: 'NONE',
    satellites: 0,
    hdop: 99,
    headingDeg: 0,
    speedKmh: 0,
    sourceLabel: 'Buscando GPS...',
    updatedAt: new Date().toISOString(),
  };
};

let currentTelemetry: LiveTelemetry = createInitialTelemetry();
const listeners = new Set<() => void>();

export function getLiveTelemetry(): LiveTelemetry {
  return currentTelemetry;
}

function hasMeaningfulChange(a: LiveTelemetry, b: LiveTelemetry): boolean {
  return (
    a.lat !== b.lat ||
    a.lng !== b.lng ||
    a.elevation !== b.elevation ||
    a.accuracyM !== b.accuracyM ||
    a.fixQuality !== b.fixQuality ||
    a.satellites !== b.satellites ||
    a.headingDeg !== b.headingDeg ||
    a.sourceLabel !== b.sourceLabel ||
    a.elevationSource !== b.elevationSource ||
    a.easting !== b.easting ||
    a.northing !== b.northing
  );
}

export function setLiveTelemetry(
  updater: LiveTelemetry | ((prev: LiveTelemetry) => LiveTelemetry),
): void {
  const next =
    typeof updater === 'function' ? updater(currentTelemetry) : updater;
  if (next === currentTelemetry || !hasMeaningfulChange(currentTelemetry, next)) {
    return;
  }
  currentTelemetry = next;
  listeners.forEach((listener) => listener());
}

export function subscribeTelemetry(
  listener: (t: LiveTelemetry) => void,
): () => void {
  const wrapped = () => listener(currentTelemetry);
  listeners.add(wrapped);
  return () => {
    listeners.delete(wrapped);
  };
}

function subscribeStore(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

export function useLiveTelemetry(): LiveTelemetry {
  return useSyncExternalStore(
    subscribeStore,
    getLiveTelemetry,
    getLiveTelemetry,
  );
}
