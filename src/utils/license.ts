import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

/**
 * CHAVE SECRETA MESTRA (HMAC-SHA256)
 * TROQUE ESTE VALOR ANTES DE COMPILAR O APK DE RELEASE!
 * IMPORTANTE: Mantenha EXATAMENTE O MESMO VALOR em `admin/keygen.html`.
 */
export const LICENSE_MASTER_SECRET = 'TROCAR_CHAVE_SECRETA_HAVOC_2026_MESTRA_AQUI';

export const LICENSE_KEY_PREFIX = 'HVC1';
export const DEVICE_ID_PREFIX = 'HVC';
export const LICENSE_EXPIRING_SOON_DAYS = 7;

const LOCAL_DEVICE_ID_KEY = 'havoc_device_id_v1';
const LOCAL_LICENSE_KEY = 'havoc_license_key_v1';
const FILESYSTEM_DEVICE_ID_PATH = 'havoc_device_id.txt';
export const LICENSE_CHANGED_EVENT = 'havoc-license-changed';

export type DeviceIdentitySource =
  | 'android_hardware'
  | 'android_prefs'
  | 'filesystem_fallback'
  | 'web_storage';

export interface DeviceIdentity {
  deviceId: string;
  source: DeviceIdentitySource;
  model: string;
}

export type LicenseValidationReason =
  | 'OK'
  | 'MISSING'
  | 'INVALID_FORMAT'
  | 'INVALID_SIGNATURE'
  | 'DEVICE_MISMATCH'
  | 'EXPIRED';

export interface LicenseValidationResult {
  valid: boolean;
  reason: LicenseValidationReason;
  message: string;
  isLifetime: boolean;
  deviceId: string | null;
  expiresAt: string | null;
  expiresAtFormatted: string | null;
  daysRemaining: number | null;
  expiringSoon: boolean;
  rawKey: string;
}

interface HavocDeviceLicensePlugin {
  getDeviceIdentity(): Promise<{
    deviceId: string;
    source: string;
    model?: string;
  }>;
  saveLicenseKey(options: { key: string }): Promise<{ saved: boolean }>;
  loadLicenseKey(): Promise<{ key: string }>;
  clearLicenseKey(): Promise<{ cleared: boolean }>;
}

const HavocDeviceLicense = registerPlugin<HavocDeviceLicensePlugin>('HavocDeviceLicense');

// ---------------------------------------------------------------------------
// SHA-256 (FIPS 180-4) & HMAC-SHA256 (RFC 2104) pure-TS fallback
// ---------------------------------------------------------------------------

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8Encode(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const encoded = unescape(encodeURIComponent(str));
  const out = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i++) {
    out[i] = encoded.charCodeAt(i);
  }
  return out;
}

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function sha256Bytes(data: Uint8Array): Uint8Array {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h[0];
    let b = h[1];
    let c = h[2];
    let d = h[3];
    let e = h[4];
    let f = h[5];
    let g = h[6];
    let hh = h[7];

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) {
    outView.setUint32(i * 4, h[i], false);
  }
  return out;
}

function bytesToHexUpper(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0').toUpperCase();
  }
  return out;
}

/**
 * Pure-TS HMAC-SHA256 fallback (identico a Web Crypto API).
 */
export function hmacSha256HexPure(secret: string, message: string): string {
  const blockSize = 64;
  let keyBytes = utf8Encode(secret);
  if (keyBytes.length > blockSize) {
    keyBytes = sha256Bytes(keyBytes);
  }

  const oKeyPad = new Uint8Array(blockSize);
  const iKeyPad = new Uint8Array(blockSize);
  oKeyPad.fill(0x5c);
  iKeyPad.fill(0x36);

  for (let i = 0; i < keyBytes.length; i++) {
    oKeyPad[i] ^= keyBytes[i];
    iKeyPad[i] ^= keyBytes[i];
  }

  const msgBytes = utf8Encode(message);
  const inner = new Uint8Array(blockSize + msgBytes.length);
  inner.set(iKeyPad);
  inner.set(msgBytes, blockSize);
  const innerHash = sha256Bytes(inner);

  const outer = new Uint8Array(blockSize + innerHash.length);
  outer.set(oKeyPad);
  outer.set(innerHash, blockSize);
  return bytesToHexUpper(sha256Bytes(outer));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      const keyBuffer = new Uint8Array(utf8Encode(secret)).buffer;
      const msgBuffer = new Uint8Array(utf8Encode(message)).buffer;
      const cryptoKey = await subtle.importKey(
        'raw',
        keyBuffer,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      );
      const signatureBuffer = await subtle.sign('HMAC', cryptoKey, msgBuffer);
      return bytesToHexUpper(new Uint8Array(signatureBuffer));
    } catch {
      // Fallback para implementacao pura em JS se crypto.subtle falhar
    }
  }
  return hmacSha256HexPure(secret, message);
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Device ID formatting & resolution
// ---------------------------------------------------------------------------

export function normalizeDeviceId(raw: string): string | null {
  if (!raw) return null;
  let cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.startsWith(DEVICE_ID_PREFIX) && cleaned.length === 19) {
    cleaned = cleaned.slice(DEVICE_ID_PREFIX.length);
  }
  if (!/^[0-9A-F]{16}$/.test(cleaned)) {
    return null;
  }
  return `${DEVICE_ID_PREFIX}-${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}-${cleaned.slice(8, 12)}-${cleaned.slice(12, 16)}`;
}

export function extractDeviceHex(deviceId: string): string | null {
  const normalized = normalizeDeviceId(deviceId);
  if (!normalized) return null;
  return normalized.slice(4).replace(/-/g, '');
}

function generateRandomDeviceId(): string {
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = bytesToHexUpper(bytes);
  return `${DEVICE_ID_PREFIX}-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}`;
}

function readLocalStorageSafe(key: string): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key) ?? '';
    }
  } catch {
    // ignore storage errors
  }
  return '';
}

function writeLocalStorageSafe(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage errors
  }
}

function removeLocalStorageSafe(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

export async function getDeviceIdentity(): Promise<DeviceIdentity> {
  if (Capacitor.isNativePlatform()) {
    try {
      const nativeIdentity = await HavocDeviceLicense.getDeviceIdentity();
      const normalized = normalizeDeviceId(nativeIdentity?.deviceId ?? '');
      if (normalized) {
        writeLocalStorageSafe(LOCAL_DEVICE_ID_KEY, normalized);
        const source: DeviceIdentitySource =
          nativeIdentity.source === 'android_hardware'
            ? 'android_hardware'
            : 'android_prefs';
        return {
          deviceId: normalized,
          source,
          model: (nativeIdentity.model ?? '').trim(),
        };
      }
    } catch {
      // Fallback abaixo via Filesystem / localStorage
    }

    try {
      const file = await Filesystem.readFile({
        path: FILESYSTEM_DEVICE_ID_PATH,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
      });
      const content = typeof file.data === 'string' ? file.data : '';
      const normalized = normalizeDeviceId(content);
      if (normalized) {
        writeLocalStorageSafe(LOCAL_DEVICE_ID_KEY, normalized);
        return {
          deviceId: normalized,
          source: 'filesystem_fallback',
          model: '',
        };
      }
    } catch {
      // Ainda nao existe arquivo em Directory.Data
    }

    const fromLocal = normalizeDeviceId(readLocalStorageSafe(LOCAL_DEVICE_ID_KEY));
    const chosen = fromLocal ?? generateRandomDeviceId();
    writeLocalStorageSafe(LOCAL_DEVICE_ID_KEY, chosen);
    try {
      await Filesystem.writeFile({
        path: FILESYSTEM_DEVICE_ID_PATH,
        data: chosen,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
      });
    } catch {
      // ignore filesystem write error
    }
    return {
      deviceId: chosen,
      source: 'filesystem_fallback',
      model: '',
    };
  }

  const existing = normalizeDeviceId(readLocalStorageSafe(LOCAL_DEVICE_ID_KEY));
  if (existing) {
    return {
      deviceId: existing,
      source: 'web_storage',
      model: '',
    };
  }
  const generated = generateRandomDeviceId();
  writeLocalStorageSafe(LOCAL_DEVICE_ID_KEY, generated);
  return {
    deviceId: generated,
    source: 'web_storage',
    model: '',
  };
}

// ---------------------------------------------------------------------------
// Date helpers & License Key generation / validation
// ---------------------------------------------------------------------------

function isValidYmd(ymd: string): boolean {
  if (!/^\d{8}$/.test(ymd)) return false;
  const year = Number(ymd.slice(0, 4));
  const month = Number(ymd.slice(4, 6));
  const day = Number(ymd.slice(6, 8));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function formatYmdBr(ymd: string): string {
  return `${ymd.slice(6, 8)}/${ymd.slice(4, 6)}/${ymd.slice(0, 4)}`;
}

function getLocalYmd(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const fromUtc = Date.UTC(
    Number(fromYmd.slice(0, 4)),
    Number(fromYmd.slice(4, 6)) - 1,
    Number(fromYmd.slice(6, 8)),
  );
  const toUtc = Date.UTC(
    Number(toYmd.slice(0, 4)),
    Number(toYmd.slice(4, 6)) - 1,
    Number(toYmd.slice(6, 8)),
  );
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export async function generateLicenseKey(
  deviceId: string,
  expiry: 'LIFE' | string,
  secret: string = LICENSE_MASTER_SECRET,
): Promise<string> {
  const canonicalDeviceId = normalizeDeviceId(deviceId);
  const deviceHex = canonicalDeviceId ? extractDeviceHex(canonicalDeviceId) : null;
  if (!canonicalDeviceId || !deviceHex) {
    throw new Error('Device ID inválido.');
  }

  const normalizedExpiry = expiry.trim().toUpperCase();
  if (normalizedExpiry !== 'LIFE' && !isValidYmd(normalizedExpiry)) {
    throw new Error('Validade inválida. Use LIFE ou YYYYMMDD.');
  }

  const canonicalMessage = `${LICENSE_KEY_PREFIX}|${canonicalDeviceId}|${normalizedExpiry}`;
  const fullHmac = await hmacSha256Hex(secret, canonicalMessage);
  const signature32 = fullHmac.slice(0, 32);
  return `${LICENSE_KEY_PREFIX}-${deviceHex}-${normalizedExpiry}-${signature32}`;
}

export async function validateLicenseKey(
  rawKey: string,
  currentDeviceId: string,
  now: Date = new Date(),
  secret: string = LICENSE_MASTER_SECRET,
): Promise<LicenseValidationResult> {
  const cleanedKey = (rawKey ?? '').trim().replace(/\s+/g, '').toUpperCase();
  if (!cleanedKey) {
    return {
      valid: false,
      reason: 'MISSING',
      message: 'Nenhuma chave de ativação informada.',
      isLifetime: false,
      deviceId: null,
      expiresAt: null,
      expiresAtFormatted: null,
      daysRemaining: null,
      expiringSoon: false,
      rawKey: '',
    };
  }

  const parts = cleanedKey.split('-');
  if (parts.length !== 4 || parts[0] !== LICENSE_KEY_PREFIX) {
    return {
      valid: false,
      reason: 'INVALID_FORMAT',
      message: 'Formato de chave inválido. Verifique se copiou a chave completa.',
      isLifetime: false,
      deviceId: null,
      expiresAt: null,
      expiresAtFormatted: null,
      daysRemaining: null,
      expiringSoon: false,
      rawKey: cleanedKey,
    };
  }

  const [, deviceHex, expiryToken, signatureToken] = parts;
  const keyDeviceId = normalizeDeviceId(deviceHex);
  const isLifetime = expiryToken === 'LIFE';

  if (
    !keyDeviceId ||
    (!isLifetime && !isValidYmd(expiryToken)) ||
    !/^[0-9A-F]{32}$/.test(signatureToken)
  ) {
    return {
      valid: false,
      reason: 'INVALID_FORMAT',
      message: 'Chave malformada ou data de validade inválida.',
      isLifetime: false,
      deviceId: keyDeviceId,
      expiresAt: null,
      expiresAtFormatted: null,
      daysRemaining: null,
      expiringSoon: false,
      rawKey: cleanedKey,
    };
  }

  const canonicalMessage = `${LICENSE_KEY_PREFIX}|${keyDeviceId}|${expiryToken}`;
  const expectedHmac = await hmacSha256Hex(secret, canonicalMessage);
  const expectedSig32 = expectedHmac.slice(0, 32);

  if (!constantTimeEqual(signatureToken, expectedSig32)) {
    return {
      valid: false,
      reason: 'INVALID_SIGNATURE',
      message: 'Chave de ativação inválida ou adulterada.',
      isLifetime,
      deviceId: keyDeviceId,
      expiresAt: isLifetime ? null : expiryToken,
      expiresAtFormatted: isLifetime ? 'Vitalício' : formatYmdBr(expiryToken),
      daysRemaining: null,
      expiringSoon: false,
      rawKey: cleanedKey,
    };
  }

  const normalizedCurrentDeviceId = normalizeDeviceId(currentDeviceId);
  if (!normalizedCurrentDeviceId || !constantTimeEqual(keyDeviceId, normalizedCurrentDeviceId)) {
    return {
      valid: false,
      reason: 'DEVICE_MISMATCH',
      message: 'Esta chave pertence a outro aparelho e não é válida neste dispositivo.',
      isLifetime,
      deviceId: keyDeviceId,
      expiresAt: isLifetime ? null : expiryToken,
      expiresAtFormatted: isLifetime ? 'Vitalício' : formatYmdBr(expiryToken),
      daysRemaining: null,
      expiringSoon: false,
      rawKey: cleanedKey,
    };
  }

  if (isLifetime) {
    return {
      valid: true,
      reason: 'OK',
      message: 'Licença vitalícia ativa.',
      isLifetime: true,
      deviceId: keyDeviceId,
      expiresAt: null,
      expiresAtFormatted: 'Vitalício',
      daysRemaining: null,
      expiringSoon: false,
      rawKey: cleanedKey,
    };
  }

  const todayYmd = getLocalYmd(now);
  const daysRemaining = diffDaysYmd(todayYmd, expiryToken);
  const expiresAtFormatted = formatYmdBr(expiryToken);

  if (daysRemaining < 0) {
    return {
      valid: false,
      reason: 'EXPIRED',
      message: `Licença expirada em ${expiresAtFormatted}. Solicite uma nova chave ao administrador.`,
      isLifetime: false,
      deviceId: keyDeviceId,
      expiresAt: expiryToken,
      expiresAtFormatted,
      daysRemaining,
      expiringSoon: false,
      rawKey: cleanedKey,
    };
  }

  return {
    valid: true,
    reason: 'OK',
    message:
      daysRemaining === 0
        ? `Licença ativa (vence hoje, ${expiresAtFormatted}).`
        : `Licença ativa até ${expiresAtFormatted}.`,
    isLifetime: false,
    deviceId: keyDeviceId,
    expiresAt: expiryToken,
    expiresAtFormatted,
    daysRemaining,
    expiringSoon: daysRemaining <= LICENSE_EXPIRING_SOON_DAYS,
    rawKey: cleanedKey,
  };
}

// ---------------------------------------------------------------------------
// Local persistence & activation lifecycle
// ---------------------------------------------------------------------------

function dispatchLicenseChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(LICENSE_CHANGED_EVENT));
  }
}

export async function saveStoredLicenseKey(key: string): Promise<void> {
  const cleaned = key.trim().replace(/\s+/g, '').toUpperCase();
  writeLocalStorageSafe(LOCAL_LICENSE_KEY, cleaned);
  if (Capacitor.isNativePlatform()) {
    try {
      await HavocDeviceLicense.saveLicenseKey({ key: cleaned });
    } catch {
      // localStorage ja persistiu como fallback
    }
  }
  dispatchLicenseChanged();
}

export async function loadStoredLicenseKey(): Promise<string> {
  let nativeKey = '';
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await HavocDeviceLicense.loadLicenseKey();
      nativeKey = (res?.key ?? '').trim().toUpperCase();
    } catch {
      nativeKey = '';
    }
  }

  const localKey = readLocalStorageSafe(LOCAL_LICENSE_KEY).trim().toUpperCase();

  if (nativeKey) {
    if (!localKey) {
      writeLocalStorageSafe(LOCAL_LICENSE_KEY, nativeKey);
    }
    return nativeKey;
  }

  if (localKey && Capacitor.isNativePlatform()) {
    try {
      await HavocDeviceLicense.saveLicenseKey({ key: localKey });
    } catch {
      // ignore
    }
  }

  return localKey;
}

export async function clearStoredLicenseKey(): Promise<void> {
  removeLocalStorageSafe(LOCAL_LICENSE_KEY);
  if (Capacitor.isNativePlatform()) {
    try {
      await HavocDeviceLicense.clearLicenseKey();
    } catch {
      // ignore
    }
  }
  dispatchLicenseChanged();
}

export async function checkCurrentDeviceLicense(now: Date = new Date()): Promise<{
  identity: DeviceIdentity;
  validation: LicenseValidationResult;
}> {
  const identity = await getDeviceIdentity();
  const storedKey = await loadStoredLicenseKey();
  const validation = await validateLicenseKey(storedKey, identity.deviceId, now);
  return { identity, validation };
}

export async function activateDeviceLicense(
  rawKey: string,
  now: Date = new Date(),
): Promise<{
  identity: DeviceIdentity;
  validation: LicenseValidationResult;
}> {
  const identity = await getDeviceIdentity();
  const validation = await validateLicenseKey(rawKey, identity.deviceId, now);
  if (validation.valid) {
    await saveStoredLicenseKey(validation.rawKey);
  }
  return { identity, validation };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Tenta fallback execCommand abaixo
  }
  try {
    if (typeof document !== 'undefined' && document.body) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    }
  } catch {
    // ignore
  }
  return false;
}
