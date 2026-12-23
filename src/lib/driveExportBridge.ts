import type { DriveExportArtifact } from './driveSyncTypes';

const AUTO_UPLOAD_EXPORTS_KEY = 'havoc_drive_auto_upload_exports_v1';

let activeContext: { projectId: string; projectName: string } = {
  projectId: '',
  projectName: '',
};

const listeners = new Set<(artifact: DriveExportArtifact) => void>();

export function setDriveActiveProjectContext(
  projectId: string,
  projectName: string,
): void {
  activeContext = { projectId, projectName };
}

export function getDriveActiveProjectContext(): {
  projectId: string;
  projectName: string;
} {
  return activeContext;
}

export function getAutoUploadExportsEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(AUTO_UPLOAD_EXPORTS_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAutoUploadExportsEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(AUTO_UPLOAD_EXPORTS_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore
  }
}

export function notifyExportedArtifact(partial: {
  filename: string;
  blob: Blob;
  mimeType: string;
  projectId?: string;
  projectName?: string;
}): void {
  const projectId = partial.projectId || activeContext.projectId;
  const projectName = partial.projectName || activeContext.projectName;
  if (!projectId) return;

  const artifact: DriveExportArtifact = {
    projectId,
    projectName,
    filename: partial.filename,
    blob: partial.blob,
    mimeType: partial.mimeType || partial.blob.type || 'application/octet-stream',
    sizeBytes: partial.blob.size,
    exportedAt: new Date().toISOString(),
  };

  for (const cb of listeners) {
    try {
      cb(artifact);
    } catch {
      // Never break local export flow
    }
  }
}

export function subscribeExportedArtifact(
  cb: (artifact: DriveExportArtifact) => void,
): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
