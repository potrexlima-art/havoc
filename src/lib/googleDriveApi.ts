import {
  DRIVE_EXPORTS_SUBFOLDER,
  DRIVE_MEDIA_SUBFOLDER,
  DRIVE_PROJECTS_SUBFOLDER,
  DRIVE_ROOT_FOLDER_NAME,
  DRIVE_SURVEYS_SUBFOLDER,
} from './driveSyncTypes';
import { getValidDriveAccessToken, markDriveTokenExpired } from './driveAuth';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
}

export interface DriveApiOptions {
  fetchImpl?: typeof fetch;
  getToken?: (opts?: { forceRefresh?: boolean }) => Promise<string>;
}

const folderIdCache = new Map<string, string>();

export function clearDriveFolderCache(): void {
  folderIdCache.clear();
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function buildSurveyDriveFolderName(
  projectId: string,
  projectName: string,
): string {
  const safeName = (projectName || 'servico')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
  const safeId = (projectId || 'id')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 28);
  return `${safeName || 'servico'}__${safeId}`;
}

const DRIVE_METADATA_TIMEOUT_MS = 30_000;
const DRIVE_TRANSFER_TIMEOUT_MS = 90_000;

function resolveDriveFetch(opts?: DriveApiOptions): typeof fetch {
  if (opts?.fetchImpl) return opts.fetchImpl;
  if (typeof window !== 'undefined') {
    const webFetch = (
      window as unknown as { CapacitorWebFetch?: typeof fetch }
    ).CapacitorWebFetch;
    if (typeof webFetch === 'function') {
      // Bypass CapacitorHttp proxy on Android so multipart/related Blob uploads work reliably.
      return webFetch.bind(window);
    }
  }
  return fetch;
}

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (
      (err instanceof DOMException && err.name === 'AbortError') ||
      (err instanceof Error && err.name === 'AbortError')
    ) {
      throw new Error(
        `Tempo esgotado (${Math.round(timeoutMs / 1000)}s) na comunicação com o Google Drive.`,
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function driveFetch(
  url: string,
  init: RequestInit,
  opts?: DriveApiOptions,
  allowRetry = true,
): Promise<Response> {
  const fetchFn = resolveDriveFetch(opts);
  const tokenFn = opts?.getToken ?? getValidDriveAccessToken;
  const timeoutMs =
    url.startsWith(DRIVE_UPLOAD_BASE) || url.includes('alt=media')
      ? DRIVE_TRANSFER_TIMEOUT_MS
      : DRIVE_METADATA_TIMEOUT_MS;
  const token = await tokenFn({ forceRefresh: false });

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const res = await fetchWithTimeout(fetchFn, url, { ...init, headers }, timeoutMs);
  if (res.status === 401 && allowRetry) {
    try {
      const refreshed = await tokenFn({ forceRefresh: true });
      const retryHeaders = new Headers(init.headers);
      retryHeaders.set('Authorization', `Bearer ${refreshed}`);
      const retryRes = await fetchWithTimeout(
        fetchFn,
        url,
        { ...init, headers: retryHeaders },
        timeoutMs,
      );
      if (retryRes.status === 401) {
        markDriveTokenExpired('Token Google expirado (HTTP 401). Reconecte sua conta.');
      }
      return retryRes;
    } catch {
      markDriveTokenExpired('Token Google expirado (HTTP 401). Reconecte sua conta.');
      return res;
    }
  }
  return res;
}

async function throwDriveError(res: Response, action: string): Promise<never> {
  let detail = '';
  try {
    const txt = await res.text();
    if (txt) {
      try {
        const parsed = JSON.parse(txt) as {
          error?: { message?: string; status?: string };
        };
        const apiMsg = parsed?.error?.message;
        const apiStatus = parsed?.error?.status;
        if (apiMsg) {
          detail = ` — ${apiStatus ? `${apiStatus}: ` : ''}${apiMsg}`;
        } else {
          detail = ` — ${txt.slice(0, 260)}`;
        }
      } catch {
        detail = ` — ${txt.slice(0, 260)}`;
      }
    }
  } catch {
    detail = '';
  }
  throw new Error(`Google Drive (${action}) falhou [HTTP ${res.status}]${detail}`);
}

export async function findFileInFolder(
  name: string,
  parentId?: string,
  opts?: DriveApiOptions & { mimeType?: string },
): Promise<DriveFileMeta | null> {
  const clauses = [
    `name = '${escapeDriveQueryValue(name)}'`,
    'trashed = false',
  ];
  if (parentId) {
    clauses.push(`'${escapeDriveQueryValue(parentId)}' in parents`);
  }
  if (opts?.mimeType) {
    clauses.push(`mimeType = '${escapeDriveQueryValue(opts.mimeType)}'`);
  }
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id,name,mimeType,size,modifiedTime)',
    pageSize: '10',
    spaces: 'drive',
  });
  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
    method: 'GET',
  }, opts);
  if (!res.ok) await throwDriveError(res, `buscar ${name}`);
  const data = (await res.json()) as { files?: DriveFileMeta[] };
  return data.files?.[0] ?? null;
}

export async function listFilesInFolder(
  parentId: string,
  opts?: DriveApiOptions,
): Promise<DriveFileMeta[]> {
  const files: DriveFileMeta[] = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({
      q: `'${escapeDriveQueryValue(parentId)}' in parents and trashed = false`,
      fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime)',
      pageSize: '200',
      spaces: 'drive',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
      method: 'GET',
    }, opts);
    if (!res.ok) await throwDriveError(res, 'listar pasta');
    const data = (await res.json()) as {
      files?: DriveFileMeta[];
      nextPageToken?: string;
    };
    if (data.files?.length) files.push(...data.files);
    pageToken = data.nextPageToken ?? '';
  } while (pageToken);
  return files;
}

export async function ensureFolder(
  name: string,
  parentId?: string,
  opts?: DriveApiOptions,
): Promise<string> {
  const cacheKey = `${parentId ?? 'ROOT'}::${name}`;
  const cached = folderIdCache.get(cacheKey);
  if (cached) return cached;

  const existing = await findFileInFolder(name, parentId, {
    ...opts,
    mimeType: FOLDER_MIME,
  });
  if (existing?.id) {
    folderIdCache.set(cacheKey, existing.id);
    return existing.id;
  }

  const body: { name: string; mimeType: string; parents?: string[] } = {
    name,
    mimeType: FOLDER_MIME,
  };
  if (parentId) body.parents = [parentId];

  const res = await driveFetch(`${DRIVE_API_BASE}/files?fields=id,name`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, opts);
  if (!res.ok) await throwDriveError(res, `criar pasta ${name}`);
  const created = (await res.json()) as { id: string };
  folderIdCache.set(cacheKey, created.id);
  return created.id;
}

export async function ensureDriveWorkspaceStructure(
  opts?: DriveApiOptions,
): Promise<{
  rootId: string;
  projectsFolderId: string;
  surveysFolderId: string;
}> {
  const rootId = await ensureFolder(DRIVE_ROOT_FOLDER_NAME, undefined, opts);
  const [projectsFolderId, surveysFolderId] = await Promise.all([
    ensureFolder(DRIVE_PROJECTS_SUBFOLDER, rootId, opts),
    ensureFolder(DRIVE_SURVEYS_SUBFOLDER, rootId, opts),
  ]);
  return { rootId, projectsFolderId, surveysFolderId };
}

export async function ensureSurveyFolderStructure(
  folderName: string,
  surveysFolderId: string,
  existingFolderId?: string,
  opts?: DriveApiOptions,
): Promise<{
  folderId: string;
  midiasFolderId: string;
  exportacoesFolderId: string;
}> {
  const folderId =
    existingFolderId || (await ensureFolder(folderName, surveysFolderId, opts));
  const [midiasFolderId, exportacoesFolderId] = await Promise.all([
    ensureFolder(DRIVE_MEDIA_SUBFOLDER, folderId, opts),
    ensureFolder(DRIVE_EXPORTS_SUBFOLDER, folderId, opts),
  ]);
  return { folderId, midiasFolderId, exportacoesFolderId };
}

export async function downloadJsonFile<T>(
  fileId: string,
  opts?: DriveApiOptions,
): Promise<T> {
  const res = await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`, {
    method: 'GET',
  }, opts);
  if (!res.ok) await throwDriveError(res, 'baixar JSON');
  return (await res.json()) as T;
}

export async function downloadBinaryFile(
  fileId: string,
  opts?: DriveApiOptions,
): Promise<Blob> {
  const res = await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`, {
    method: 'GET',
  }, opts);
  if (!res.ok) await throwDriveError(res, 'baixar arquivo');
  return await res.blob();
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  content: Blob | string,
  mimeType: string,
): { body: Blob; contentType: string } {
  const boundary = `havoc_drive_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metaPart =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const closing = `\r\n--${boundary}--`;
  const body = new Blob([metaPart, content, closing], {
    type: `multipart/related; boundary=${boundary}`,
  });
  return {
    body,
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

export async function upsertJsonFile(
  name: string,
  parentId: string,
  data: unknown,
  existingFileId?: string,
  opts?: DriveApiOptions,
): Promise<DriveFileMeta> {
  const jsonText = JSON.stringify(data, null, 2);
  let targetId = existingFileId;
  if (!targetId) {
    const found = await findFileInFolder(name, parentId, opts);
    targetId = found?.id;
  }

  if (targetId) {
    const res = await driveFetch(
      `${DRIVE_UPLOAD_BASE}/${encodeURIComponent(targetId)}?uploadType=media&fields=id,name,mimeType,size,modifiedTime`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: jsonText,
      },
      opts,
    );
    if (!res.ok) await throwDriveError(res, `atualizar ${name}`);
    return (await res.json()) as DriveFileMeta;
  }

  const { body, contentType } = buildMultipartBody(
    { name, parents: [parentId], mimeType: 'application/json' },
    jsonText,
    'application/json; charset=UTF-8',
  );
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime`,
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    },
    opts,
  );
  if (!res.ok) await throwDriveError(res, `criar ${name}`);
  return (await res.json()) as DriveFileMeta;
}

export async function upsertBinaryFile(
  name: string,
  parentId: string,
  blob: Blob,
  mimeType: string,
  existingFileId?: string,
  opts?: DriveApiOptions,
): Promise<DriveFileMeta> {
  const resolvedMime = mimeType || blob.type || 'application/octet-stream';
  let targetId = existingFileId;
  if (!targetId) {
    const found = await findFileInFolder(name, parentId, opts);
    targetId = found?.id;
  }

  if (targetId) {
    const res = await driveFetch(
      `${DRIVE_UPLOAD_BASE}/${encodeURIComponent(targetId)}?uploadType=media&fields=id,name,mimeType,size,modifiedTime`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': resolvedMime },
        body: blob,
      },
      opts,
    );
    if (!res.ok) await throwDriveError(res, `atualizar ${name}`);
    return (await res.json()) as DriveFileMeta;
  }

  const { body, contentType } = buildMultipartBody(
    { name, parents: [parentId], mimeType: resolvedMime },
    blob,
    resolvedMime,
  );
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime`,
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    },
    opts,
  );
  if (!res.ok) await throwDriveError(res, `enviar ${name}`);
  return (await res.json()) as DriveFileMeta;
}
