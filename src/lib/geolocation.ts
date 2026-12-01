import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

export interface GpsFixSample {
  lat: number;
  lng: number;
  altitude: number | null;
  accuracy: number;
  heading: number | null;
  speed: number | null;
}

function toSample(pos: {
  coords: {
    latitude: number;
    longitude: number;
    altitude: number | null;
    accuracy: number;
    heading: number | null;
    speed: number | null;
  };
}): GpsFixSample {
  return {
    lat: pos.coords.latitude,
    lng: pos.coords.longitude,
    altitude: pos.coords.altitude,
    accuracy: pos.coords.accuracy || 5,
    heading: pos.coords.heading,
    speed: pos.coords.speed,
  };
}

function formatGpsErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const low = msg.toLowerCase();
  if (low.includes('denied') || low.includes('permiss')) {
    return 'Permissão de localização negada. Ative o GPS e autorize nas Configurações do Android.';
  }
  if (low.includes('disabled') || low.includes('location services')) {
    return 'GPS do aparelho desligado. Ative a Localização no Android.';
  }
  if (low.includes('timeout')) {
    return 'Tempo esgotado buscando satélites GPS. Vá para área aberta ou aguarde.';
  }
  return 'Não foi possível obter o sinal GPS do aparelho.';
}

async function ensureNativePermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    const status = await Geolocation.checkPermissions();
    if (status.location === 'granted' || status.coarseLocation === 'granted') {
      return true;
    }
    const req = await Geolocation.requestPermissions({
      permissions: ['location', 'coarseLocation'],
    });
    return req.location === 'granted' || req.coarseLocation === 'granted';
  } catch {
    return false;
  }
}

export async function fetchSingleGpsPosition(): Promise<GpsFixSample> {
  if (Capacitor.isNativePlatform()) {
    const granted = await ensureNativePermission();
    if (!granted) {
      throw new Error(
        'Permissão de localização negada. Ative o GPS nas configurações do aplicativo.',
      );
    }
    try {
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 5000,
      });
      return toSample(pos);
    } catch {
      const fallbackPos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 15000,
      });
      return toSample(fallbackPos);
    }
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Geolocalização não suportada neste dispositivo.');
  }

  return new Promise<GpsFixSample>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(toSample(pos)),
      () => {
        navigator.geolocation.getCurrentPosition(
          (fallbackPos) => resolve(toSample(fallbackPos)),
          (err) => reject(new Error(formatGpsErrorMessage(err))),
          { enableHighAccuracy: false, timeout: 10000, maximumAge: 15000 },
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 },
    );
  });
}

export async function startGpsWatch(
  onFix: (sample: GpsFixSample) => void,
  onError: (msg: string) => void,
): Promise<() => void> {
  if (Capacitor.isNativePlatform()) {
    const granted = await ensureNativePermission();
    if (!granted) {
      onError(
        'Permissão de GPS negada. Autorize a Localização para capturar sua posição real.',
      );
      return () => {};
    }

    fetchSingleGpsPosition()
      .then(onFix)
      .catch(() => {});

    let disposed = false;
    const watchId = await Geolocation.watchPosition(
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 2000 },
      (pos, err) => {
        if (disposed) return;
        if (err) {
          onError(formatGpsErrorMessage(err));
          return;
        }
        if (pos) {
          onFix(toSample(pos));
        }
      },
    );

    return () => {
      disposed = true;
      void Geolocation.clearWatch({ id: watchId }).catch(() => {});
    };
  }

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    onError('Geolocalização não disponível neste navegador.');
    return () => {};
  }

  fetchSingleGpsPosition()
    .then(onFix)
    .catch(() => {});

  const watchId = navigator.geolocation.watchPosition(
    (pos) => onFix(toSample(pos)),
    (err) => onError(formatGpsErrorMessage(err)),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 2000 },
  );

  return () => navigator.geolocation.clearWatch(watchId);
}
