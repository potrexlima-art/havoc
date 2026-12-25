import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { db } from '../db/database';
import {
  loadIsolatedProjectData,
  persistIsolatedServiceSnapshot,
  type IsolatedProjectData,
} from '../db/projectService';
import type { Project } from '../types/models';
import { getElectronAPI } from '../utils/nativePlatform';
import { buildHavocPackageObject, stripPhotosFromSyncPackage } from './havocPackage';
import { pushSyncDeltaToHost, type SyncDeltaEvent } from './localWifiSync';

const SYNC_SESSION_CONFIG_KEY = 'havoc_sync_session_config';
const SYNC_OUTBOX_KEY = 'havoc_sync_outbox';
const BACKUP_STORAGE_PREFIX = 'havoc_backup_';

export interface PersistedSyncSessionConfig {
  role: 'host' | 'client' | 'none';
  lastHostIp: string;
  lastHostPort: number;
  lastRoomCode: string;
  hostSessionId: string;
  hostDeviceName?: string;
  updatedAt: number;
}

export function loadSyncSessionConfig(): PersistedSyncSessionConfig | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SYNC_SESSION_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSyncSessionConfig>;
    if (!parsed || !parsed.role || parsed.role === 'none') return null;
    return {
      role: parsed.role,
      lastHostIp: String(parsed.lastHostIp || ''),
      lastHostPort: Number(parsed.lastHostPort || 8765),
      lastRoomCode: String(parsed.lastRoomCode || ''),
      hostSessionId: String(parsed.hostSessionId || ''),
      hostDeviceName:
        typeof parsed.hostDeviceName === 'string' && parsed.hostDeviceName
          ? parsed.hostDeviceName
          : undefined,
      updatedAt: Number(parsed.updatedAt || Date.now()),
    };
  } catch {
    return null;
  }
}

export function saveSyncSessionConfig(cfg: PersistedSyncSessionConfig): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SYNC_SESSION_CONFIG_KEY, JSON.stringify(cfg));
    }
  } catch {
    // ignore quota errors
  }
}

export function clearSyncSessionConfig(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(SYNC_SESSION_CONFIG_KEY);
    }
  } catch {
    // ignore
  }
}

export interface OutboxEntry {
  id: string;
  delta: SyncDeltaEvent;
  createdAt: number;
}

export function loadOutboxEntries(): OutboxEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(SYNC_OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OutboxEntry[]) : [];
  } catch {
    return [];
  }
}

function saveOutboxEntries(entries: OutboxEntry[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        SYNC_OUTBOX_KEY,
        JSON.stringify(entries.slice(-300)),
      );
    }
  } catch {
    // ignore quota errors
  }
}

export function enqueueOutboxDelta(delta: SyncDeltaEvent): void {
  const entries = loadOutboxEntries();
  entries.push({
    id: `ob-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    delta,
    createdAt: Date.now(),
  });
  saveOutboxEntries(entries);
}

export async function flushOutboxDeltasToHost(
  baseUrl: string,
  roomCode: string,
  activeServiceId: string,
): Promise<number> {
  const entries = loadOutboxEntries();
  if (entries.length === 0) return 0;

  let flushedCount = 0;
  const remaining: OutboxEntry[] = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    // Descarta itens antigos de outros serviços que não pertencem ao serviço ativo do Host
    if (entry.delta.header.activeServiceId !== activeServiceId) {
      continue;
    }
    try {
      await pushSyncDeltaToHost(baseUrl, roomCode, entry.delta);
      flushedCount += 1;
    } catch {
      // Mantém não enviados a partir deste ponto para tentar na próxima reconexão
      remaining.push(...entries.slice(i));
      break;
    }
  }

  saveOutboxEntries(remaining);
  return flushedCount;
}

/**
 * Grava cópia redundante imediata em disco (`Directory.Data/servicos/service_<id>.json`
 * e `Directory.Data/backups/backup_<id>.json` + `.bak`) para proteção anti-crash.
 */
export async function writeServiceBackupToDisk(
  project: Project,
  data: IsolatedProjectData,
): Promise<void> {
  if (!project?.id) return;
  persistIsolatedServiceSnapshot(project, data);

  const fullPkg = buildHavocPackageObject(project, data);
  const lightPkg = stripPhotosFromSyncPackage(fullPkg);
  const servicePayloadJson = JSON.stringify({
    ...lightPkg,
    serviceStatus: project.serviceStatus ?? 'em_andamento',
    backupSavedAt: new Date().toISOString(),
  });

  try {
    if (
      typeof localStorage !== 'undefined' &&
      servicePayloadJson.length <= 512_000 &&
      !servicePayloadJson.includes('data:image/')
    ) {
      localStorage.setItem(
        `${BACKUP_STORAGE_PREFIX}${project.id}`,
        servicePayloadJson,
      );
    }
  } catch {
    // ignore quota errors
  }

  const electronApi = getElectronAPI();
  if (electronApi) {
    try {
      const prevExists = await electronApi.storageExists({
        relativePath: `backups/backup_${project.id}.json`,
      });
      if (prevExists) {
        const prevContent = await electronApi.storageRead({
          relativePath: `backups/backup_${project.id}.json`,
          readAsBase64: false,
        });
        if (prevContent) {
          await electronApi.storageWrite({
            relativePath: `backups/backup_${project.id}.json.bak`,
            content: prevContent,
            isBase64: false,
          });
        }
      }
      await Promise.all([
        electronApi.storageWrite({
          relativePath: `servicos/service_${project.id}.json`,
          content: servicePayloadJson,
          isBase64: false,
        }),
        electronApi.storageWrite({
          relativePath: `backups/backup_${project.id}.json`,
          content: servicePayloadJson,
          isBase64: false,
        }),
      ]);
    } catch {
      // Non-blocking fallback
    }
    return;
  }

  if (Capacitor.isNativePlatform()) {
    const servicePath = `servicos/service_${project.id}.json`;
    const backupPath = `backups/backup_${project.id}.json`;
    const bakPath = `backups/backup_${project.id}.json.bak`;

    try {
      const existing = await Filesystem.readFile({
        path: backupPath,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
      });
      if (typeof existing.data === 'string' && existing.data.length > 0) {
        await Filesystem.writeFile({
          path: bakPath,
          data: existing.data,
          directory: Directory.Data,
          encoding: Encoding.UTF8,
          recursive: true,
        });
      }
    } catch {
      // Primeira gravação ainda sem backup anterior
    }

    try {
      await Filesystem.writeFile({
        path: servicePath,
        data: servicePayloadJson,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      await Filesystem.writeFile({
        path: backupPath,
        data: servicePayloadJson,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        recursive: true,
      });
    } catch {
      // Não interrompe operação de campo
    }
  }
}

export async function saveFullServiceSnapshotToDisk(
  projectId: string,
): Promise<void> {
  if (!projectId) return;
  const proj = await db.projects.get(projectId);
  if (!proj) return;
  const data = await loadIsolatedProjectData(projectId);
  await writeServiceBackupToDisk(proj, data);
}
