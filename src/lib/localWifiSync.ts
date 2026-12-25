import { Capacitor, registerPlugin } from '@capacitor/core';
import { getElectronAPI } from '../utils/nativePlatform';
import {
  collectPruningSyncPhotoDescriptors,
  exportLightweightSyncPackage,
  mergeHavocPackage,
  parseHavocPackageText,
  upsertServiceFromHostPackage,
  type MergeHavocPackageResult,
  type PruningSyncPhotoDescriptor,
  type SyncPackageHeader,
} from './havocPackage';
import { getPruningPhotos } from './photoAttachments';
import {
  globalPhotoSyncQueue,
  uploadSinglePhotoAndSignal,
  uploadSinglePruningPhotoAndSignal,
  type NewPhotoAvailableSignal,
} from './photoSyncQueue';
import type { FieldPhoto } from '../types/models';

export type SyncEnvelopeHeader = SyncPackageHeader;

export type SyncDeltaType =
  | 'HOST_ACTIVE_SERVICE_CHANGED'
  | 'FORCE_LOAD_HOST_SERVICE'
  | 'POINT_UPSERT'
  | 'POINT_DELETE'
  | 'CANVAS_UPDATE';

export type CanvasUpdateEntity =
  | 'span'
  | 'vectorDrawing'
  | 'fence'
  | 'annotation'
  | 'cemigBlock'
  | 'pruning';

export interface CanvasUpdatePayload {
  entity: CanvasUpdateEntity;
  op: 'upsert' | 'delete';
  item?: unknown;
  id?: string;
  updatedAt: number;
}

export interface SyncDeltaEvent {
  seq?: number;
  senderId: string;
  header: SyncEnvelopeHeader;
  type: SyncDeltaType;
  timestampMs: number;
  payload: unknown;
}

export interface SyncHeaderValidationResult {
  accept: boolean;
  reason?: string;
  switchService?: boolean;
}

export function createHostSessionId(): string {
  try {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.crypto &&
      typeof globalThis.crypto.randomUUID === 'function'
    ) {
      return `host-${globalThis.crypto.randomUUID()}`;
    }
  } catch {
    // fallback
  }
  return `host-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

let cachedSenderId: string | null = null;
export function getLocalDeviceSenderId(): string {
  if (cachedSenderId) return cachedSenderId;
  try {
    if (typeof sessionStorage !== 'undefined') {
      const existing = sessionStorage.getItem('havoc_sync_sender_id');
      if (existing) {
        cachedSenderId = existing;
        return existing;
      }
      const next = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      sessionStorage.setItem('havoc_sync_sender_id', next);
      cachedSenderId = next;
      return next;
    }
  } catch {
    // fallback
  }
  cachedSenderId = `dev-${Math.random().toString(36).slice(2, 10)}`;
  return cachedSenderId;
}

export function validateIncomingSyncHeader(
  incoming: SyncEnvelopeHeader | undefined | null,
  current: {
    role: 'HOST' | 'CLIENT';
    hostSessionId: string;
    activeServiceId: string;
    revision: number;
  },
  eventType: SyncDeltaType | 'FULL_PACKAGE_PUSH',
): SyncHeaderValidationResult {
  if (!incoming || !incoming.hostSessionId || !incoming.activeServiceId) {
    return { accept: false, reason: 'MISSING_SYNC_HEADER' };
  }
  if (
    current.hostSessionId &&
    incoming.hostSessionId !== current.hostSessionId
  ) {
    return { accept: false, reason: 'HOST_SESSION_MISMATCH' };
  }
  if (
    eventType === 'HOST_ACTIVE_SERVICE_CHANGED' ||
    eventType === 'FORCE_LOAD_HOST_SERVICE'
  ) {
    if (current.role !== 'CLIENT') {
      return { accept: false, reason: 'ONLY_CLIENT_SWITCHES_BY_HOST' };
    }
    if (incoming.revision < current.revision) {
      return { accept: false, reason: 'STALE_HOST_REVISION' };
    }
    return { accept: true, switchService: true };
  }
  if (incoming.activeServiceId !== current.activeServiceId) {
    return { accept: false, reason: 'CROSS_SERVICE_REJECTED' };
  }
  return { accept: true };
}

export function mergeEntityUpsertByTimestamp<
  T extends { id: string; updatedAt?: string; createdAt?: string },
>(prev: T[], incoming: T): { next: T[]; applied: boolean } {
  const idx = prev.findIndex((item) => item.id === incoming.id);
  if (idx === -1) {
    return { next: [...prev, incoming], applied: true };
  }
  const existing = prev[idx];
  const existingTs = Date.parse(existing.updatedAt || existing.createdAt || '') || 0;
  const incomingTs = Date.parse(incoming.updatedAt || incoming.createdAt || '') || 0;
  if (incomingTs < existingTs) {
    return { next: prev, applied: false };
  }
  const next = prev.slice();
  next[idx] = incoming;
  return { next, applied: true };
}

export function removeEntityById<T extends { id: string }>(
  prev: T[],
  id: string,
): T[] {
  return prev.filter((item) => item.id !== id);
}

interface HavocLocalSyncPlugin {
  getLocalIp(): Promise<{ ip: string }>;
  startHost(opts: {
    port: number;
    roomCode: string;
    payloadJson: string;
  }): Promise<{ ip: string; port: number; roomCode: string }>;
  updateHostPayload(opts: { payloadJson: string }): Promise<void>;
  publishHostDelta?: (opts: { deltaJson: string }) => Promise<{ seq?: number }>;
  stopHost(): Promise<void>;
  savePhotoToGallery?: (opts: {
    fileName: string;
    base64?: string;
    relativePath?: string;
  }) => Promise<{ saved: boolean; path: string; uri?: string }>;
  downloadPhotoToDisk?: (opts: {
    url: string;
    relativePath: string;
  }) => Promise<{ saved: boolean; uri: string; relativePath: string }>;
  addListener(
    eventName: 'syncPayloadReceived',
    cb: (data: { json: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'syncDeltaReceived',
    cb: (data: { json: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'photoSignalReceived',
    cb: (data: { signal?: string; photoId?: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'mediaFileReceived',
    cb: (data: { serviceId?: string; fileName?: string; relativePath?: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const HavocLocalSync = registerPlugin<HavocLocalSyncPlugin>('HavocLocalSync');

export async function savePhotoToGalleryNative(opts: {
  fileName: string;
  base64?: string;
  relativePath?: string;
}): Promise<{ saved: boolean; path: string; uri?: string } | null> {
  if (!Capacitor.isNativePlatform() || typeof HavocLocalSync.savePhotoToGallery !== 'function') {
    return null;
  }
  return HavocLocalSync.savePhotoToGallery(opts);
}

export async function downloadPhotoToDiskNative(opts: {
  url: string;
  relativePath: string;
}): Promise<{ saved: boolean; uri: string; relativePath: string } | null> {
  if (!Capacitor.isNativePlatform() || typeof HavocLocalSync.downloadPhotoToDisk !== 'function') {
    return null;
  }
  return HavocLocalSync.downloadPhotoToDisk(opts);
}

const SYNC_HTTP_TIMEOUT_MS = 15000;

async function fetchSyncWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = SYNC_HTTP_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export interface LocalSyncHostSession {
  mode: 'NATIVE_ANDROID' | 'ELECTRON_LAN' | 'VITE_LAN';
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

const stagedHostPhotoIds = new Set<string>();
let hostStagingInFlight = false;
let pendingHostStagingRequest: {
  baseUrl: string;
  roomCode: string;
  photos: FieldPhoto[];
  pruningPhotos: PruningSyncPhotoDescriptor[];
} | null = null;

async function stageLocalPhotosOnHost(
  baseUrl: string,
  roomCode: string,
  photos: FieldPhoto[],
  pruningPhotos: PruningSyncPhotoDescriptor[] = [],
): Promise<void> {
  // No Android nativo, o LocalSyncPlugin serve fotos já gravadas em filesDir
  // diretamente via streaming de 16 KB em GET /photo/:id, evitando alocação de Base64 na RAM.
  if (Capacitor.isNativePlatform()) {
    const memOnlyPoints = photos.filter(
      (ph) => Boolean(ph.dataUrl) && !ph.localFileUri && !ph.relativePath,
    );
    const memOnlyPrunings = pruningPhotos.filter(
      (pdPh) => Boolean(pdPh.dataUrl) && !pdPh.localFileUri && !pdPh.relativePath,
    );
    if (memOnlyPoints.length === 0 && memOnlyPrunings.length === 0) {
      return;
    }
    photos = memOnlyPoints;
    pruningPhotos = memOnlyPrunings;
  }

  pendingHostStagingRequest = { baseUrl, roomCode, photos, pruningPhotos };
  if (hostStagingInFlight) return;
  hostStagingInFlight = true;
  try {
    while (pendingHostStagingRequest) {
      const req = pendingHostStagingRequest;
      pendingHostStagingRequest = null;

      for (const ph of req.photos) {
        if (stagedHostPhotoIds.has(ph.id)) continue;
        if (!ph.dataUrl && !ph.localFileUri && !ph.relativePath) continue;
        try {
          await uploadSinglePhotoAndSignal(req.baseUrl, req.roomCode, ph);
          stagedHostPhotoIds.add(ph.id);
        } catch {
          // retry on next sync cycle
        }
        await new Promise<void>((r) => setTimeout(r, 50));
      }

      for (const pdPh of req.pruningPhotos) {
        if (stagedHostPhotoIds.has(pdPh.photoId)) continue;
        if (!pdPh.dataUrl && !pdPh.localFileUri && !pdPh.relativePath) continue;
        try {
          await uploadSinglePruningPhotoAndSignal(req.baseUrl, req.roomCode, pdPh);
          stagedHostPhotoIds.add(pdPh.photoId);
        } catch {
          // retry on next sync cycle
        }
        await new Promise<void>((r) => setTimeout(r, 50));
      }
    }
  } catch {
    // non-fatal background staging guard
  } finally {
    hostStagingInFlight = false;
  }
}

export async function startLocalSyncHost(
  projectId: string,
  roomCode: string,
  port = 8765,
  syncHeader?: SyncEnvelopeHeader,
): Promise<LocalSyncHostSession> {
  stagedHostPhotoIds.clear();
  const { json, fullPhotos, pruningPhotos } = await exportLightweightSyncPackage(
    projectId,
    syncHeader,
  );

  if (Capacitor.isNativePlatform()) {
    const res = await HavocLocalSync.startHost({
      port,
      roomCode,
      payloadJson: json,
    });
    const baseUrl = `http://${res.ip}:${res.port}`;
    void stageLocalPhotosOnHost(baseUrl, res.roomCode, fullPhotos, pruningPhotos);
    return {
      mode: 'NATIVE_ANDROID',
      ip: res.ip,
      port: res.port,
      roomCode: res.roomCode,
      baseUrl,
      qrPayload: buildSyncQrPayload(baseUrl, res.roomCode),
    };
  }

  const electronApi = getElectronAPI();
  if (electronApi) {
    const res = await electronApi.syncStartHost({
      port,
      roomCode,
      payloadJson: json,
    });
    const baseUrl = `http://${res.ip}:${res.port}`;
    void stageLocalPhotosOnHost(baseUrl, res.roomCode, fullPhotos, pruningPhotos);
    return {
      mode: 'ELECTRON_LAN',
      ip: res.ip,
      port: res.port,
      roomCode: res.roomCode,
      baseUrl,
      qrPayload: buildSyncQrPayload(baseUrl, res.roomCode),
    };
  }

  // Desktop Vite middleware fallback
  const pingRes = await fetchSyncWithTimeout('/api/havoc-sync/ping');
  let lanIp = window.location.hostname;
  if (pingRes.ok) {
    const info = (await pingRes.json()) as { ip?: string };
    if (info.ip) lanIp = info.ip;
  }
  await fetchSyncWithTimeout(`/api/havoc-sync/push?code=${encodeURIComponent(roomCode)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: json,
  });
  const locPort = Number(window.location.port || 5173);
  const baseUrl = `http://${lanIp}:${locPort}/api/havoc-sync`;
  void stageLocalPhotosOnHost('/api/havoc-sync', roomCode, fullPhotos, pruningPhotos);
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
  syncHeader?: SyncEnvelopeHeader,
): Promise<void> {
  const { json, fullPhotos, pruningPhotos } = await exportLightweightSyncPackage(
    projectId,
    syncHeader,
  );
  if (session.mode === 'NATIVE_ANDROID') {
    await HavocLocalSync.updateHostPayload({ payloadJson: json });
    void stageLocalPhotosOnHost(session.baseUrl, session.roomCode, fullPhotos, pruningPhotos);
  } else if (session.mode === 'ELECTRON_LAN') {
    const electronApi = getElectronAPI();
    if (electronApi) {
      await electronApi.syncUpdateHost({ payloadJson: json });
      void stageLocalPhotosOnHost(session.baseUrl, session.roomCode, fullPhotos, pruningPhotos);
    }
  } else {
    await fetchSyncWithTimeout(
      `/api/havoc-sync/push?code=${encodeURIComponent(session.roomCode)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: json,
      },
    );
    void stageLocalPhotosOnHost('/api/havoc-sync', session.roomCode, fullPhotos, pruningPhotos);
  }
}

export async function publishHostDelta(
  session: LocalSyncHostSession,
  delta: SyncDeltaEvent,
): Promise<void> {
  const deltaJson = JSON.stringify(delta);
  if (session.mode === 'NATIVE_ANDROID') {
    if (typeof HavocLocalSync.publishHostDelta === 'function') {
      await HavocLocalSync.publishHostDelta({ deltaJson });
    }
    return;
  }
  if (session.mode === 'ELECTRON_LAN') {
    const electronApi = getElectronAPI();
    if (electronApi?.syncPublishDelta) {
      await electronApi.syncPublishDelta({ deltaJson });
    }
    return;
  }
  await fetch(
    `/api/havoc-sync/delta?code=${encodeURIComponent(session.roomCode)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: deltaJson,
    },
  );
}

export async function pushSyncDeltaToHost(
  rawBaseUrl: string,
  roomCode: string,
  delta: SyncDeltaEvent,
): Promise<number> {
  const baseUrl = normalizeSyncBaseUrl(rawBaseUrl);
  if (!baseUrl) {
    throw new Error('URL do Host não informada para delta.');
  }
  const res = await fetchSyncWithTimeout(
    `${baseUrl}/delta?code=${encodeURIComponent(roomCode.trim())}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(delta),
    },
  );
  if (!res.ok) {
    throw new Error(`Erro ao enviar delta (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as { seq?: number };
  return Number(data?.seq ?? 0);
}

export async function fetchSyncDeltasFromHost(
  rawBaseUrl: string,
  roomCode: string,
  sinceSeq: number,
): Promise<{ latestSeq: number; deltas: SyncDeltaEvent[]; reachable: boolean }> {
  const baseUrl = normalizeSyncBaseUrl(rawBaseUrl);
  if (!baseUrl) {
    return { latestSeq: sinceSeq, deltas: [], reachable: false };
  }
  const res = await fetchSyncWithTimeout(
    `${baseUrl}/delta?code=${encodeURIComponent(roomCode.trim())}&since=${sinceSeq}`,
    undefined,
    10000,
  );
  if (!res.ok) {
    return { latestSeq: sinceSeq, deltas: [], reachable: false };
  }
  const data = (await res.json()) as {
    latestSeq?: number;
    deltas?: SyncDeltaEvent[];
  };
  return {
    latestSeq: Number(data?.latestSeq ?? sinceSeq),
    deltas: Array.isArray(data?.deltas) ? data.deltas : [],
    reachable: true,
  };
}

export function subscribeHostIncomingDelta(
  session: LocalSyncHostSession | null,
  onDelta: (delta: SyncDeltaEvent) => void,
): Promise<{ remove: () => Promise<void> }> | null {
  const parseAndDispatch = (json: string) => {
    try {
      const parsed = JSON.parse(json) as SyncDeltaEvent;
      if (parsed && parsed.type && parsed.header) {
        onDelta(parsed);
      }
    } catch {
      // ignore malformed delta
    }
  };

  const electronApi = getElectronAPI();
  if (electronApi?.onSyncDeltaReceived) {
    const unsub = electronApi.onSyncDeltaReceived((ev) => {
      if (ev?.json) parseAndDispatch(ev.json);
    });
    return Promise.resolve({
      remove: async () => {
        unsub();
      },
    });
  }
  if (Capacitor.isNativePlatform()) {
    return HavocLocalSync.addListener('syncDeltaReceived', (ev) => {
      if (ev?.json) parseAndDispatch(ev.json);
    });
  }
  if (session?.mode === 'VITE_LAN') {
    let lastSeq = 0;
    let inFlight = false;
    const timer = setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetchSyncDeltasFromHost(
          '/api/havoc-sync',
          session.roomCode,
          lastSeq,
        );
        if (res.latestSeq > lastSeq) {
          lastSeq = res.latestSeq;
        }
        for (const d of res.deltas) {
          onDelta(d);
        }
      } catch {
        // retry on next tick
      } finally {
        inFlight = false;
      }
    }, 300);
    return Promise.resolve({
      remove: async () => {
        clearInterval(timer);
      },
    });
  }
  return null;
}

export async function stopLocalSyncHost(
  session: LocalSyncHostSession | null,
): Promise<void> {
  if (!session) return;
  if (session.mode === 'NATIVE_ANDROID') {
    await HavocLocalSync.stopHost();
  } else if (session.mode === 'ELECTRON_LAN') {
    await getElectronAPI()?.syncStopHost();
  }
}

export function subscribeHostIncomingSync(
  onReceiveJson: (json: string) => void,
): Promise<{ remove: () => Promise<void> }> | null {
  const electronApi = getElectronAPI();
  if (electronApi) {
    const unsub = electronApi.onSyncPayloadReceived((ev) => {
      if (ev?.json) onReceiveJson(ev.json);
    });
    return Promise.resolve({
      remove: async () => {
        unsub();
      },
    });
  }
  if (!Capacitor.isNativePlatform()) return null;
  return HavocLocalSync.addListener('syncPayloadReceived', (ev) => {
    if (ev?.json) onReceiveJson(ev.json);
  });
}

export function subscribeHostPhotoSignals(
  onSignal: (signal: NewPhotoAvailableSignal) => void,
): Promise<{ remove: () => Promise<void> }> | null {
  const parseAndDispatch = (ev: { signal?: string; photoId?: string }) => {
    try {
      if (ev?.signal) {
        const parsed = JSON.parse(ev.signal) as NewPhotoAvailableSignal;
        if (parsed?.photoId) onSignal(parsed);
      } else if (ev?.photoId) {
        onSignal({
          type: 'NEW_PHOTO_AVAILABLE',
          pointId: '',
          photoId: ev.photoId,
        });
      }
    } catch {
      // ignore malformed signal
    }
  };

  const electronApi = getElectronAPI();
  if (electronApi) {
    const unsub = electronApi.onPhotoSignalReceived(parseAndDispatch);
    return Promise.resolve({
      remove: async () => {
        unsub();
      },
    });
  }
  if (!Capacitor.isNativePlatform()) return null;
  return HavocLocalSync.addListener('photoSignalReceived', parseAndDispatch);
}

export function subscribeHostMediaReceived(
  onMedia: (info: { serviceId: string; fileName: string; relativePath: string }) => void,
): Promise<{ remove: () => Promise<void> }> | null {
  if (!Capacitor.isNativePlatform()) return null;
  return HavocLocalSync.addListener('mediaFileReceived', (ev) => {
    if (ev?.serviceId && ev?.fileName) {
      onMedia({
        serviceId: ev.serviceId,
        fileName: ev.fileName,
        relativePath: ev.relativePath || `havoc_media/${ev.serviceId}/${ev.fileName}`,
      });
    }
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

export interface SyncClientResult extends MergeHavocPackageResult {
  switchedToServiceId?: string;
  hostHeader?: SyncEnvelopeHeader;
  latestDeltaSeq: number;
}

let clientSyncInFlight: Promise<SyncClientResult> | null = null;
let clientUploadInFlight = false;

/**
 * Sincronização em 2 etapas Cliente <-> Host com Autoridade do Host:
 * Etapa A: Baixa manifesto JSON leve (postes, vãos, cercas, podas e afastamentos sem Base64)
 *          e atualiza mapa/listas imediatamente.
 * Etapa B: Enfileira/envia fotos (pontos + podas) uma por vez em fila sequencial.
 */
export async function syncClientWithHost(
  rawBaseUrl: string,
  roomCode: string,
  localProjectId: string,
  syncHeader?: SyncEnvelopeHeader,
): Promise<SyncClientResult> {
  if (clientSyncInFlight) {
    return clientSyncInFlight;
  }

  clientSyncInFlight = (async () => {
    const baseUrl = normalizeSyncBaseUrl(rawBaseUrl);
    if (!baseUrl) {
      throw new Error('Informe o IP/endereço do aparelho Host.');
    }
    const cleanCode = roomCode.trim();

    // Etapa A: Manifesto JSON leve + deltas (com timeout seguro)
    const [pkgRes, deltaInfo] = await Promise.all([
      fetchSyncWithTimeout(
        `${baseUrl}/package?code=${encodeURIComponent(cleanCode)}`,
        undefined,
        20000,
      ),
      fetchSyncDeltasFromHost(baseUrl, cleanCode, 0).catch(() => ({
        latestSeq: 0,
        deltas: [],
      })),
    ]);

    if (!pkgRes.ok) {
      throw new Error(`Falha ao conectar ao Host (HTTP ${pkgRes.status}).`);
    }
    const rawText = await pkgRes.text();
    const localLight = await exportLightweightSyncPackage(localProjectId);
    let mergeRes: SyncClientResult = {
      project: localLight.pkg.project,
      addedPoints: 0,
      updatedPoints: 0,
      addedPhotos: 0,
      mergedTotalRecords: 0,
      latestDeltaSeq: deltaInfo.latestSeq,
    };

    let targetServiceId = localProjectId;
    const remotePhotoIds = new Set<string>();
    const remotePruningPhotoIds = new Set<string>();
    if (rawText && rawText.trim() !== '{}' && rawText.trim().length > 10) {
      const incomingPkg = parseHavocPackageText(rawText);
      for (const ph of incomingPkg.data.photos) {
        remotePhotoIds.add(ph.id);
      }
      for (const pd of incomingPkg.data.prunings) {
        for (const pph of getPruningPhotos(pd)) {
          remotePruningPhotoIds.add(pph.id);
        }
      }

      const hostHeader = incomingPkg.syncHeader;
      const hostDeviceName =
        hostHeader?.hostDeviceName ||
        incomingPkg.project.sharedWithHostName ||
        incomingPkg.project.originDeviceName ||
        undefined;
      if (incomingPkg.project.id !== localProjectId) {
        const switchedId = await upsertServiceFromHostPackage(incomingPkg, {
          hostDeviceName,
        });
        targetServiceId = switchedId;
        mergeRes = {
          project: incomingPkg.project,
          addedPoints: incomingPkg.data.points.length,
          updatedPoints: 0,
          addedPhotos: incomingPkg.data.photos.length,
          mergedTotalRecords:
            incomingPkg.data.points.length + incomingPkg.data.spans.length,
          switchedToServiceId: switchedId,
          hostHeader,
          latestDeltaSeq: deltaInfo.latestSeq,
        };
      } else {
        const m = await mergeHavocPackage(localProjectId, incomingPkg, {
          strictServiceId: true,
          preserveClientRole: true,
          hostDeviceName,
        });
        mergeRes = {
          ...m,
          hostHeader,
          latestDeltaSeq: deltaInfo.latestSeq,
        };
      }

      // Etapa B (download): Enfileira fotos de pontos e fotos de podas faltantes (1 por vez)
      const missingPointItems = incomingPkg.data.photos
        .filter((ph) => !ph.dataUrl)
        .map((ph) => ({
          kind: 'POINT' as const,
          pointId: ph.pointId,
          projectId: targetServiceId,
          photoId: ph.id,
          fileName: ph.fileName,
          relativePath: ph.relativePath,
        }));
      const missingPruningItems = collectPruningSyncPhotoDescriptors(
        targetServiceId,
        incomingPkg.data.prunings,
      ).map((pdPh) => ({
        kind: 'PRUNING' as const,
        pointId: '',
        pruningId: pdPh.pruningId,
        projectId: pdPh.projectId,
        photoId: pdPh.photoId,
        fileName: pdPh.fileName,
        relativePath: pdPh.relativePath,
      }));
      const allMissing = [...missingPointItems, ...missingPruningItems];
      if (allMissing.length > 0) {
        void globalPhotoSyncQueue.enqueueMissingFromList(
          allMissing,
          baseUrl,
          cleanCode,
        );
      }
    }

    // Só envia manifesto leve de volta se estivermos no mesmo serviceId que o Host
    if (!mergeRes.switchedToServiceId) {
      const outboundHeader =
        mergeRes.hostHeader ??
        syncHeader ?? {
          hostSessionId: '',
          activeServiceId: targetServiceId,
          revision: 1,
        };
      const { json: updatedJson, fullPhotos, pruningPhotos } =
        await exportLightweightSyncPackage(targetServiceId, outboundHeader);
      await fetchSyncWithTimeout(
        `${baseUrl}/push?code=${encodeURIComponent(cleanCode)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: updatedJson,
        },
        20000,
      );

      // Etapa B (upload): Envia fotos locais de pontos e podas ausentes no Host em fila estrita (1 por vez)
      const toUploadPoints = fullPhotos.filter((ph) => !remotePhotoIds.has(ph.id));
      const toUploadPrunings = pruningPhotos.filter(
        (pdPh) => !remotePruningPhotoIds.has(pdPh.photoId),
      );
      if ((toUploadPoints.length > 0 || toUploadPrunings.length > 0) && !clientUploadInFlight) {
        clientUploadInFlight = true;
        void (async () => {
          try {
            for (const ph of toUploadPoints) {
              try {
                await uploadSinglePhotoAndSignal(baseUrl, cleanCode, ph);
              } catch {
                // ignore individual upload failure; will retry on next sync
              }
              await new Promise<void>((r) => setTimeout(r, 50));
            }
            for (const pdPh of toUploadPrunings) {
              try {
                await uploadSinglePruningPhotoAndSignal(baseUrl, cleanCode, pdPh);
              } catch {
                // ignore individual pruning upload failure
              }
              await new Promise<void>((r) => setTimeout(r, 50));
            }
          } finally {
            clientUploadInFlight = false;
          }
        })();
      }
    }

    return mergeRes;
  })();

  try {
    return await clientSyncInFlight;
  } finally {
    clientSyncInFlight = null;
  }
}
