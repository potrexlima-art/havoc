import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  exportProjectToHavocPackage,
  mergeHavocPackage,
  parseHavocPackageText,
  type MergeHavocPackageResult,
} from './havocPackage';

interface HavocLocalSyncPlugin {
  getLocalIp(): Promise<{ ip: string }>;
  startHost(opts: {
    port: number;
    roomCode: string;
    payloadJson: string;
  }): Promise<{ ip: string; port: number; roomCode: string }>;
  updateHostPayload(opts: { payloadJson: string }): Promise<void>;
  stopHost(): Promise<void>;
  addListener(
    eventName: 'syncPayloadReceived',
    cb: (data: { json: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const HavocLocalSync = registerPlugin<HavocLocalSyncPlugin>('HavocLocalSync');

export interface LocalSyncHostSession {
  mode: 'NATIVE_ANDROID' | 'VITE_LAN';
  ip: string;
  port: number;
  roomCode: string;
  baseUrl: string;
  qrPayload: string;
}

export function generateRoomCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function buildSyncQrPayload(baseUrl: string, roomCode: string): string {
  return `HAVOC_SYNC|${baseUrl}|${roomCode}`;
}

export function parseSyncQrPayload(
  raw: string,
): { baseUrl: string; roomCode: string } | null {
  const clean = raw.trim();
  if (clean.startsWith('HAVOC_SYNC|')) {
    const [, url, code] = clean.split('|');
    if (url && code) return { baseUrl: url, roomCode: code };
  }
  return null;
}

export async function startLocalSyncHost(
  projectId: string,
  roomCode: string,
  port = 8765,
): Promise<LocalSyncHostSession> {
  const { json } = await exportProjectToHavocPackage(projectId);

  if (Capacitor.isNativePlatform()) {
    const res = await HavocLocalSync.startHost({
      port,
      roomCode,
      payloadJson: json,
    });
    const baseUrl = `http://${res.ip}:${res.port}`;
    return {
      mode: 'NATIVE_ANDROID',
      ip: res.ip,
      port: res.port,
      roomCode: res.roomCode,
      baseUrl,
      qrPayload: buildSyncQrPayload(baseUrl, res.roomCode),
    };
  }

  // Desktop Vite middleware fallback
  const pingRes = await fetch('/api/havoc-sync/ping');
  let lanIp = window.location.hostname;
  if (pingRes.ok) {
    const info = (await pingRes.json()) as { ip?: string };
    if (info.ip) lanIp = info.ip;
  }
  await fetch(`/api/havoc-sync/push?code=${encodeURIComponent(roomCode)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: json,
  });
  const locPort = Number(window.location.port || 5173);
  const baseUrl = `http://${lanIp}:${locPort}/api/havoc-sync`;
  return {
    mode: 'VITE_LAN',
    ip: lanIp,
    port: locPort,
    roomCode,
    baseUrl,
    qrPayload: buildSyncQrPayload(baseUrl, roomCode),
  };
}

export async function updateLocalSyncHostPackage(
  session: LocalSyncHostSession,
  projectId: string,
): Promise<void> {
  const { json } = await exportProjectToHavocPackage(projectId);
  if (session.mode === 'NATIVE_ANDROID') {
    await HavocLocalSync.updateHostPayload({ payloadJson: json });
  } else {
    await fetch(
      `/api/havoc-sync/push?code=${encodeURIComponent(session.roomCode)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: json,
      },
    );
  }
}

export async function stopLocalSyncHost(
  session: LocalSyncHostSession | null,
): Promise<void> {
  if (!session) return;
  if (session.mode === 'NATIVE_ANDROID') {
    await HavocLocalSync.stopHost();
  }
}

export function subscribeHostIncomingSync(
  onReceiveJson: (json: string) => void,
): Promise<{ remove: () => Promise<void> }> | null {
  if (!Capacitor.isNativePlatform()) return null;
  return HavocLocalSync.addListener('syncPayloadReceived', (ev) => {
    if (ev?.json) onReceiveJson(ev.json);
  });
}

export function normalizeSyncBaseUrl(rawInput: string): string {
  const trimmed = rawInput.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  if (trimmed.includes(':')) return `http://${trimmed}`;
  return `http://${trimmed}:8765`;
}

/**
 * Sincronização bidirecional Cliente -> Host:
 * 1) Baixa pacote do Host e mescla no projeto local (por pointId e updatedAt)
 * 2) Envia o pacote mesclado de volta ao Host para manter ambos os aparelhos iguais.
 */
export async function syncClientWithHost(
  rawBaseUrl: string,
  roomCode: string,
  localProjectId: string,
): Promise<MergeHavocPackageResult> {
  const baseUrl = normalizeSyncBaseUrl(rawBaseUrl);
  if (!baseUrl) {
    throw new Error('Informe o IP/endereço do aparelho Host.');
  }

  const pkgRes = await fetch(
    `${baseUrl}/package?code=${encodeURIComponent(roomCode.trim())}`,
  );
  if (!pkgRes.ok) {
    throw new Error(`Falha ao conectar ao Host (HTTP ${pkgRes.status}).`);
  }
  const rawText = await pkgRes.text();
  let mergeRes: MergeHavocPackageResult = {
    project: (await exportProjectToHavocPackage(localProjectId)).pkg.project,
    addedPoints: 0,
    updatedPoints: 0,
    addedPhotos: 0,
    mergedTotalRecords: 0,
  };

  if (rawText && rawText.trim() !== '{}' && rawText.trim().length > 10) {
    const incomingPkg = parseHavocPackageText(rawText);
    mergeRes = await mergeHavocPackage(localProjectId, incomingPkg);
  }

  const { json: updatedJson } = await exportProjectToHavocPackage(localProjectId);
  await fetch(`${baseUrl}/push?code=${encodeURIComponent(roomCode.trim())}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: updatedJson,
  });

  return mergeRes;
}
