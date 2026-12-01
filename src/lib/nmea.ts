import type { GnssFixQuality } from '../types/models';

export interface NmeaParsedState {
  lat?: number;
  lng?: number;
  altitudeM?: number;
  fixQuality?: GnssFixQuality;
  satellites?: number;
  hdop?: number;
  accuracyM?: number;
  speedKmh?: number;
  headingDeg?: number;
  sentenceType: string;
  validChecksum: boolean;
}

export function verifyNmeaChecksum(sentence: string): boolean {
  const trimmed = sentence.trim();
  if (!trimmed.startsWith('$')) return false;
  const starIdx = trimmed.indexOf('*');
  if (starIdx === -1) return true; // Some receivers omit checksum in test logs
  const body = trimmed.slice(1, starIdx);
  const expectedHex = trimmed.slice(starIdx + 1, starIdx + 3).toUpperCase();
  let xor = 0;
  for (let i = 0; i < body.length; i++) {
    xor ^= body.charCodeAt(i);
  }
  const actualHex = xor.toString(16).toUpperCase().padStart(2, '0');
  return actualHex === expectedHex;
}

export function parseNmeaLatLng(
  coordStr: string,
  hemi: string,
): number | undefined {
  if (!coordStr || !hemi) return undefined;
  const dotIdx = coordStr.indexOf('.');
  if (dotIdx < 2) return undefined;
  const degDigits = dotIdx - 2;
  const degrees = Number(coordStr.slice(0, degDigits));
  const minutes = Number(coordStr.slice(degDigits));
  if (Number.isNaN(degrees) || Number.isNaN(minutes)) return undefined;
  let decimal = degrees + minutes / 60;
  if (hemi === 'S' || hemi === 'W') decimal = -decimal;
  return Number(decimal.toFixed(7));
}

function mapGgaFixQuality(code: number): GnssFixQuality {
  switch (code) {
    case 1:
      return 'GNSS';
    case 2:
      return 'DGPS';
    case 4:
      return 'RTK_FIXED';
    case 5:
      return 'RTK_FLOAT';
    default:
      return 'NONE';
  }
}

function estimateAccuracyFromFix(
  fix: GnssFixQuality,
  hdop = 1.2,
): number {
  switch (fix) {
    case 'RTK_FIXED':
      return Number((0.015 * Math.max(0.8, hdop)).toFixed(3));
    case 'RTK_FLOAT':
      return Number((0.28 * Math.max(0.8, hdop)).toFixed(2));
    case 'DGPS':
      return Number((0.8 * Math.max(0.8, hdop)).toFixed(2));
    case 'GNSS':
      return Number((2.5 * Math.max(0.8, hdop)).toFixed(2));
    default:
      return 25;
  }
}

export function parseNmeaSentence(sentence: string): NmeaParsedState | null {
  const trimmed = sentence.trim();
  if (!trimmed.startsWith('$')) return null;

  const validChecksum = verifyNmeaChecksum(trimmed);
  if (!validChecksum) {
    return { sentenceType: 'INVALID', validChecksum: false };
  }

  const starIdx = trimmed.indexOf('*');
  const clean = starIdx !== -1 ? trimmed.slice(0, starIdx) : trimmed;
  const parts = clean.split(',');
  const header = parts[0].slice(1); // e.g. GNGGA, GPGGA, GNRMC, GNGST
  const sentenceType = header.slice(-3);

  if (sentenceType === 'GGA') {
    const lat = parseNmeaLatLng(parts[2], parts[3]);
    const lng = parseNmeaLatLng(parts[4], parts[5]);
    const fixCode = Number(parts[6] || '0');
    const fixQuality = mapGgaFixQuality(fixCode);
    const satellites = Number(parts[7] || '0');
    const hdop = Number(parts[8] || '1.2');
    const altitudeM = parts[9] ? Number(parts[9]) : undefined;
    const accuracyM = estimateAccuracyFromFix(fixQuality, hdop);
    return {
      sentenceType: header,
      validChecksum,
      lat,
      lng,
      altitudeM,
      fixQuality,
      satellites,
      hdop,
      accuracyM,
    };
  }

  if (sentenceType === 'RMC') {
    const status = parts[2];
    if (status !== 'A') {
      return { sentenceType: header, validChecksum, fixQuality: 'NONE' };
    }
    const lat = parseNmeaLatLng(parts[3], parts[4]);
    const lng = parseNmeaLatLng(parts[5], parts[6]);
    const speedKnots = Number(parts[7] || '0');
    const headingDeg = parts[8] ? Number(parts[8]) : undefined;
    return {
      sentenceType: header,
      validChecksum,
      lat,
      lng,
      speedKmh: Number((speedKnots * 1.852).toFixed(2)),
      headingDeg,
    };
  }

  if (sentenceType === 'GST') {
    const latErr = Number(parts[6] || '0');
    const lngErr = Number(parts[7] || '0');
    const hrms = Math.hypot(latErr, lngErr);
    return {
      sentenceType: header,
      validChecksum,
      accuracyM: hrms > 0 ? Number(hrms.toFixed(3)) : undefined,
    };
  }

  return { sentenceType: header, validChecksum };
}

export function buildSimulatedGgaSentence(
  lat: number,
  lng: number,
  altitudeM: number,
  rtkFixed = true,
): string {
  const formatLat = (val: number) => {
    const abs = Math.abs(val);
    const d = Math.floor(abs);
    const m = ((abs - d) * 60).toFixed(5).padStart(8, '0');
    return `${String(d).padStart(2, '0')}${m},${val < 0 ? 'S' : 'N'}`;
  };
  const formatLng = (val: number) => {
    const abs = Math.abs(val);
    const d = Math.floor(abs);
    const m = ((abs - d) * 60).toFixed(5).padStart(8, '0');
    return `${String(d).padStart(3, '0')}${m},${val < 0 ? 'W' : 'E'}`;
  };

  const now = new Date();
  const utc =
    String(now.getUTCHours()).padStart(2, '0') +
    String(now.getUTCMinutes()).padStart(2, '0') +
    String(now.getUTCSeconds()).padStart(2, '0') +
    '.00';

  const fixCode = rtkFixed ? '4' : '5';
  const hdop = rtkFixed ? '0.7' : '1.4';
  const body = `GNGGA,${utc},${formatLat(lat)},${formatLng(lng)},${fixCode},18,${hdop},${altitudeM.toFixed(2)},M,-5.4,M,1.0,0000`;
  let xor = 0;
  for (let i = 0; i < body.length; i++) xor ^= body.charCodeAt(i);
  const cs = xor.toString(16).toUpperCase().padStart(2, '0');
  return `$${body}*${cs}`;
}

export interface BleNmeaConnection {
  disconnect: () => void;
  deviceName: string;
}

const BLE_UART_SERVICES = [
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / Serial BLE
];

export async function connectBluetoothNmeaReceiver(
  onSentence: (sentence: string) => void,
  onError: (msg: string) => void,
): Promise<BleNmeaConnection | null> {
  const nav = navigator as unknown as {
    bluetooth?: {
      requestDevice: (opts: unknown) => Promise<{
        name?: string;
        gatt?: {
          connect: () => Promise<{
            getPrimaryServices: () => Promise<
              Array<{
                getCharacteristics: () => Promise<
                  Array<{
                    properties: { notify: boolean };
                    startNotifications: () => Promise<void>;
                    addEventListener: (
                      ev: string,
                      cb: (e: { target: { value: DataView } }) => void,
                    ) => void;
                  }>
                >;
              }>
            >;
          }>;
          disconnect: () => void;
          connected: boolean;
        };
      }>;
    };
  };

  if (!nav.bluetooth) {
    onError(
      'Web Bluetooth não está disponível neste navegador. Use Chrome/Android ou ative o Simulador RTK para testes.',
    );
    return null;
  }

  try {
    const device = await nav.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_UART_SERVICES,
    });
    const server = await device.gatt?.connect();
    if (!server) throw new Error('Falha ao conectar ao servidor GATT BLE.');
    const services = await server.getPrimaryServices();
    let buffer = '';
    const decoder = new TextDecoder();

    for (const svc of services) {
      const chars = await svc.getCharacteristics();
      for (const ch of chars) {
        if (ch.properties.notify) {
          await ch.startNotifications();
          ch.addEventListener('characteristicvaluechanged', (ev) => {
            buffer += decoder.decode(ev.target.value, { stream: true });
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() ?? '';
            for (const line of lines) {
              if (line.trim().startsWith('$')) onSentence(line.trim());
            }
          });
        }
      }
    }

    return {
      deviceName: device.name || 'Receptor RTK BLE',
      disconnect: () => {
        if (device.gatt?.connected) device.gatt.disconnect();
      },
    };
  } catch (err) {
    onError(err instanceof Error ? err.message : 'Conexão Bluetooth cancelada.');
    return null;
  }
}
