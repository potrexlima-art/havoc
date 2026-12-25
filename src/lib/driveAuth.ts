import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  DRIVE_OAUTH_SCOPE,
  DRIVE_TEST_ACCOUNT_HINT,
  type DriveAuthState,
  type DriveDeviceKind,
} from './driveSyncTypes';

interface NativeAuthResponse {
  signedIn: boolean;
  tokenExpired?: boolean;
  email?: string;
  displayName?: string;
  accessToken?: string;
  expiresAtMs?: number;
}

interface HavocGoogleDriveAuthPlugin {
  signIn(): Promise<NativeAuthResponse>;
  restoreSession(): Promise<NativeAuthResponse>;
  refreshToken(opts?: { oldToken?: string }): Promise<NativeAuthResponse>;
  signOut(opts?: { oldToken?: string }): Promise<{ ok: boolean }>;
}

const NativeDriveAuth = registerPlugin<HavocGoogleDriveAuthPlugin>(
  'HavocGoogleDriveAuth',
);

const AUTH_STORAGE_KEY = 'havoc_drive_auth_meta_v1';
const WEB_CLIENT_ID_STORAGE_KEY = 'havoc_drive_web_client_id_v1';

const isNativeAndroid = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

interface PersistedAuthMeta {
  email: string;
  displayName: string;
  wasConnected: boolean;
}

function readPersistedAuthMeta(): PersistedAuthMeta | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PersistedAuthMeta;
  } catch {
    return null;
  }
}

function writePersistedAuthMeta(meta: PersistedAuthMeta | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!meta) {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      return;
    }
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSavedDriveWebClientId(): string {
  try {
    const envVal = (import.meta as unknown as { env?: Record<string, string> }).env
      ?.VITE_GOOGLE_WEB_CLIENT_ID;
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(WEB_CLIENT_ID_STORAGE_KEY)?.trim();
      if (saved) return saved;
    }
    return envVal?.trim() ?? '';
  } catch {
    return '';
  }
}

export function setSavedDriveWebClientId(clientId: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const clean = clientId.trim();
    if (!clean) localStorage.removeItem(WEB_CLIENT_ID_STORAGE_KEY);
    else localStorage.setItem(WEB_CLIENT_ID_STORAGE_KEY, clean);
  } catch {
    // Ignore
  }
}

export function detectDriveDeviceKind(): DriveDeviceKind {
  if (typeof window === 'undefined') return 'Tablet';
  const shortestSide = Math.min(window.innerWidth, window.innerHeight);
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isTabletUa = /iPad|Tablet|Nexus 7|Nexus 10|SM-T/i.test(ua);
  return isTabletUa || shortestSide >= 600 ? 'Tablet' : 'Celular';
}

export function getLocalDeviceDisplayName(): string {
  const kind = detectDriveDeviceKind();
  if (typeof navigator === 'undefined') return kind;
  const ua = navigator.userAgent || '';
  const androidMatch = ua.match(/Android [^;]+;\s*([^;)]+)/i);
  if (androidMatch && androidMatch[1]) {
    const model = androidMatch[1].replace(/\s*Build\/.*$/i, '').trim();
    if (model && model !== 'K' && model.length >= 2) {
      return `${kind} (${model})`;
    }
    return kind;
  }
  if (!/Android|iPhone|iPad|iPod|Mobile/i.test(ua) && /Windows|Macintosh|Linux/i.test(ua)) {
    return 'Desktop (PC)';
  }
  return kind;
}

const persistedInit = readPersistedAuthMeta();

let state: DriveAuthState = {
  signedIn: Boolean(persistedInit?.wasConnected),
  tokenExpired: Boolean(persistedInit?.wasConnected),
  email: persistedInit?.email ?? '',
  displayName: persistedInit?.displayName ?? '',
  accessToken: '',
  expiresAtMs: 0,
  lastError: '',
  isBusy: false,
  mode: isNativeAndroid() ? 'NATIVE_ANDROID' : 'WEB_GIS',
};

const listeners = new Set<(next: DriveAuthState) => void>();

function emitState(patch: Partial<DriveAuthState>): DriveAuthState {
  state = { ...state, ...patch };
  for (const cb of listeners) {
    try {
      cb(state);
    } catch {
      // Ignore listener error
    }
  }
  return state;
}

export function getDriveAuthState(): DriveAuthState {
  return state;
}

export function subscribeDriveAuth(
  cb: (next: DriveAuthState) => void,
): () => void {
  listeners.add(cb);
  cb(state);
  return () => {
    listeners.delete(cb);
  };
}

export function markDriveTokenExpired(reason?: string): void {
  if (!state.signedIn) return;
  emitState({
    tokenExpired: true,
    accessToken: '',
    expiresAtMs: 0,
    lastError:
      reason ||
      'Sessão expirada no Google Drive. Reconecte para continuar sincronizando (seus dados locais estão seguros).',
  });
}

function loadGisScript(): Promise<void> {
  if (typeof document === 'undefined') {
    return Promise.reject(new Error('Ambiente sem DOM para Google Identity Services.'));
  }
  const win = window as unknown as { google?: { accounts?: { oauth2?: unknown } } };
  if (win.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-havoc-gis="true"]',
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Falha ao carregar Google Identity Services.')),
        { once: true },
      );
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.setAttribute('data-havoc-gis', 'true');
    script.onload = () => resolve();
    script.onerror = () =>
      reject(new Error('Não foi possível carregar login Google (verifique internet).'));
    document.head.appendChild(script);
  });
}

async function signInWithWebGis(): Promise<DriveAuthState> {
  const clientId = getSavedDriveWebClientId();
  if (!clientId) {
    throw new Error(
      'No navegador/desktop, informe o Web Client ID OAuth do Google Cloud nas configurações do Drive.',
    );
  }
  await loadGisScript();
  const win = window as unknown as {
    google: {
      accounts: {
        oauth2: {
          initTokenClient: (cfg: {
            client_id: string;
            scope: string;
            hint?: string;
            callback: (resp: {
              access_token?: string;
              expires_in?: number;
              error?: string;
              error_description?: string;
            }) => void;
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
        };
      };
    };
  };

  const tokenResp = await new Promise<{ accessToken: string; expiresAtMs: number }>(
    (resolve, reject) => {
      const client = win.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: DRIVE_OAUTH_SCOPE,
        hint: state.email || DRIVE_TEST_ACCOUNT_HINT,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(
              new Error(
                resp.error_description ||
                  resp.error ||
                  'Autorização Google cancelada.',
              ),
            );
            return;
          }
          const ttlSec = Math.max(300, Number(resp.expires_in ?? 3500) - 120);
          resolve({
            accessToken: resp.access_token,
            expiresAtMs: Date.now() + ttlSec * 1000,
          });
        },
      });
      client.requestAccessToken({ prompt: state.email ? '' : 'consent' });
    },
  );

  let email = state.email || DRIVE_TEST_ACCOUNT_HINT;
  let displayName = state.displayName || '';
  try {
    const infoRes = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)', {
      headers: { Authorization: `Bearer ${tokenResp.accessToken}` },
    });
    if (infoRes.ok) {
      const info = (await infoRes.json()) as {
        user?: { emailAddress?: string; displayName?: string };
      };
      if (info.user?.emailAddress) email = info.user.emailAddress;
      if (info.user?.displayName) displayName = info.user.displayName;
    }
  } catch {
    // Non-blocking profile fetch
  }

  writePersistedAuthMeta({ email, displayName, wasConnected: true });
  return emitState({
    signedIn: true,
    tokenExpired: false,
    email,
    displayName,
    accessToken: tokenResp.accessToken,
    expiresAtMs: tokenResp.expiresAtMs,
    lastError: '',
    isBusy: false,
    mode: 'WEB_GIS',
  });
}

export async function restoreDriveSession(): Promise<DriveAuthState> {
  if (isNativeAndroid()) {
    try {
      const res = await NativeDriveAuth.restoreSession();
      if (!res.signedIn) {
        writePersistedAuthMeta(null);
        return emitState({
          signedIn: false,
          tokenExpired: false,
          email: '',
          displayName: '',
          accessToken: '',
          expiresAtMs: 0,
          lastError: '',
          mode: 'NATIVE_ANDROID',
        });
      }
      const email = res.email || state.email;
      const displayName = res.displayName || state.displayName;
      writePersistedAuthMeta({ email, displayName, wasConnected: true });
      return emitState({
        signedIn: true,
        tokenExpired: Boolean(res.tokenExpired || !res.accessToken),
        email,
        displayName,
        accessToken: res.accessToken || '',
        expiresAtMs: res.expiresAtMs || 0,
        lastError: res.tokenExpired
          ? 'Sessão expirada. Toque em Reconectar Google Drive.'
          : '',
        mode: 'NATIVE_ANDROID',
      });
    } catch (err) {
      const persisted = readPersistedAuthMeta();
      if (persisted?.wasConnected) {
        return emitState({
          signedIn: true,
          tokenExpired: true,
          email: persisted.email,
          displayName: persisted.displayName,
          accessToken: '',
          expiresAtMs: 0,
          lastError:
            err instanceof Error
              ? err.message
              : 'Offline — reconexão pendente no Google Drive.',
          mode: 'NATIVE_ANDROID',
        });
      }
      return state;
    }
  }
  return state;
}

export async function signInGoogleDrive(): Promise<DriveAuthState> {
  emitState({ isBusy: true, lastError: '' });
  try {
    if (isNativeAndroid()) {
      const res = await NativeDriveAuth.signIn();
      if (!res.signedIn || !res.accessToken) {
        throw new Error('Login Google não retornou token de acesso.');
      }
      const email = res.email || '';
      const displayName = res.displayName || '';
      writePersistedAuthMeta({ email, displayName, wasConnected: true });
      return emitState({
        signedIn: true,
        tokenExpired: false,
        email,
        displayName,
        accessToken: res.accessToken,
        expiresAtMs: res.expiresAtMs ?? Date.now() + 50 * 60 * 1000,
        lastError: '',
        isBusy: false,
        mode: 'NATIVE_ANDROID',
      });
    }
    return await signInWithWebGis();
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : String(err || 'Falha ao conectar ao Google Drive.');
    emitState({ isBusy: false, lastError: msg });
    throw err;
  }
}

export async function signOutGoogleDrive(): Promise<void> {
  emitState({ isBusy: true, lastError: '' });
  try {
    if (isNativeAndroid()) {
      await NativeDriveAuth.signOut({ oldToken: state.accessToken || undefined }).catch(
        () => {},
      );
    }
  } finally {
    writePersistedAuthMeta(null);
    emitState({
      signedIn: false,
      tokenExpired: false,
      email: '',
      displayName: '',
      accessToken: '',
      expiresAtMs: 0,
      lastError: '',
      isBusy: false,
    });
  }
}

export async function getValidDriveAccessToken(opts?: {
  forceRefresh?: boolean;
}): Promise<string> {
  const forceRefresh = Boolean(opts?.forceRefresh);
  if (!state.signedIn) {
    throw new Error('Google Drive desconectado. Faça login para sincronizar.');
  }
  const hasFreshToken =
    !forceRefresh &&
    Boolean(state.accessToken) &&
    state.expiresAtMs > Date.now() + 60_000;
  if (hasFreshToken) {
    return state.accessToken;
  }

  if (isNativeAndroid()) {
    const res = await NativeDriveAuth.refreshToken({
      oldToken: state.accessToken || undefined,
    });
    if (!res.signedIn) {
      writePersistedAuthMeta(null);
      emitState({
        signedIn: false,
        tokenExpired: false,
        accessToken: '',
        expiresAtMs: 0,
      });
      throw new Error('Conta Google desconectada. Faça login novamente.');
    }
    if (res.tokenExpired || !res.accessToken) {
      markDriveTokenExpired();
      throw new Error(
        'Token do Google Drive expirado. Toque em Reconectar para continuar.',
      );
    }
    emitState({
      tokenExpired: false,
      accessToken: res.accessToken,
      expiresAtMs: res.expiresAtMs ?? Date.now() + 50 * 60 * 1000,
      email: res.email || state.email,
      displayName: res.displayName || state.displayName,
      lastError: '',
    });
    return res.accessToken;
  }

  markDriveTokenExpired();
  throw new Error(
    'Token do Google Drive expirado. Toque em Reconectar para renovar o acesso.',
  );
}
