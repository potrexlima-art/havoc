import type { FieldPhoto, NetworkSpan, Project, SurveyPoint } from '../types/models';
import type { DriveExportQueueRecord, DriveSyncMetaRecord } from './driveSyncTypes';

export type AuditCategoryId =
  | 'POLES_WITHOUT_PHOTO'
  | 'DISCONNECTED_POINTS'
  | 'DUPLICATE_CODES'
  | 'SYNC_PENDING';

export type AuditNavigationTarget =
  | { kind: 'POINT_EDIT'; pointId: string; pointCode?: string }
  | { kind: 'CROQUI_POINT'; pointId: string; pointCode?: string }
  | { kind: 'DRIVE_SYNC' };

export interface AuditIssueItem {
  id: string;
  category: AuditCategoryId;
  label: string;
  detail: string;
  target: AuditNavigationTarget;
}

export interface AuditCategorySummary {
  id: AuditCategoryId;
  title: string;
  description: string;
  items: AuditIssueItem[];
}

export interface PreClosureAuditReport {
  projectId: string;
  projectName: string;
  auditedAt: string;
  isClean: boolean;
  totalIssues: number;
  categories: AuditCategorySummary[];
}

export interface RunPreClosureAuditInput {
  project: Project;
  points: SurveyPoint[];
  spans: NetworkSpan[];
  photos: FieldPhoto[];
  driveMeta?: DriveSyncMetaRecord;
  driveExportQueue?: DriveExportQueueRecord[];
  hasRemoteEntry?: boolean;
}

export function runPreClosureAudit(input: RunPreClosureAuditInput): PreClosureAuditReport {
  const {
    project,
    points,
    spans,
    photos,
    driveMeta,
    driveExportQueue = [],
    hasRemoteEntry = false,
  } = input;

  const networkPoints = points.filter((pt) => pt.poleType !== 'PONTO_TOPOGRAFICO');

  // 1. Postes sem foto
  const pointIdsWithPhotos = new Set<string>();
  for (const ph of photos) {
    if (ph.pointId) pointIdsWithPhotos.add(ph.pointId);
  }
  const polesWithoutPhoto: AuditIssueItem[] = [];
  for (const pt of networkPoints) {
    const hasPhoto =
      pointIdsWithPhotos.has(pt.id) ||
      (Array.isArray(pt.photos) && pt.photos.length > 0);
    if (!hasPhoto) {
      polesWithoutPhoto.push({
        id: `no-photo-${pt.id}`,
        category: 'POLES_WITHOUT_PHOTO',
        label: pt.code || `#${pt.sequenceNumber}`,
        detail: `${pt.status} • ID: ${pt.id}`,
        target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
      });
    }
  }

  // 2. Pontos desconectados / sem ligação na rede do croqui
  const disconnectedPoints: AuditIssueItem[] = [];
  if (networkPoints.length >= 2) {
    const connectedIds = new Set<string>();
    for (const sp of spans) {
      if (sp.fromPointId) connectedIds.add(sp.fromPointId);
      if (sp.toPointId) connectedIds.add(sp.toPointId);
    }
    for (const pt of networkPoints) {
      if (pt.counterPoleTargetId) {
        connectedIds.add(pt.id);
        connectedIds.add(pt.counterPoleTargetId);
      }
      if (pt.displacementTargetPointId) {
        connectedIds.add(pt.id);
        connectedIds.add(pt.displacementTargetPointId);
      }
    }
    for (const pt of networkPoints) {
      if (!connectedIds.has(pt.id)) {
        disconnectedPoints.push({
          id: `disc-${pt.id}`,
          category: 'DISCONNECTED_POINTS',
          label: pt.code || `#${pt.sequenceNumber}`,
          detail: 'Sem vão/ligação no croqui',
          target: { kind: 'CROQUI_POINT', pointId: pt.id, pointCode: pt.code },
        });
      }
    }
  }

  // 3. Numerações ou rótulos duplicados entre postes/pontos
  const duplicateItems: AuditIssueItem[] = [];
  const flaggedPointIds = new Set<string>();

  const byCode = new Map<string, SurveyPoint[]>();
  for (const pt of points) {
    const norm = (pt.code || '').trim().toUpperCase();
    if (!norm) continue;
    const list = byCode.get(norm) ?? [];
    list.push(pt);
    byCode.set(norm, list);
  }
  for (const [normCode, group] of byCode.entries()) {
    if (group.length > 1) {
      for (const pt of group) {
        flaggedPointIds.add(pt.id);
        duplicateItems.push({
          id: `dup-code-${pt.id}`,
          category: 'DUPLICATE_CODES',
          label: pt.code || normCode,
          detail: `Código repetido (${group.length}x) • ID: ${pt.id}`,
          target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
        });
      }
    }
  }

  const bySeq = new Map<number, SurveyPoint[]>();
  for (const pt of points) {
    if (typeof pt.sequenceNumber !== 'number' || !Number.isFinite(pt.sequenceNumber)) continue;
    const list = bySeq.get(pt.sequenceNumber) ?? [];
    list.push(pt);
    bySeq.set(pt.sequenceNumber, list);
  }
  for (const [seq, group] of bySeq.entries()) {
    if (group.length > 1) {
      for (const pt of group) {
        if (flaggedPointIds.has(pt.id)) continue;
        duplicateItems.push({
          id: `dup-seq-${pt.id}`,
          category: 'DUPLICATE_CODES',
          label: pt.code || `#${seq}`,
          detail: `Numeração #${seq} repetida (${group.length}x) • ID: ${pt.id}`,
          target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
        });
      }
    }
  }

  // 4. Pendências de sincronização (Drive)
  const syncPendingItems: AuditIssueItem[] = [];
  if (driveMeta) {
    if (driveMeta.lastSyncStatus === 'CONFLICT') {
      syncPendingItems.push({
        id: 'sync-conflict',
        category: 'SYNC_PENDING',
        label: 'Conflito de sincronização pendente',
        detail: 'Resolva o conflito no painel do Google Drive',
        target: { kind: 'DRIVE_SYNC' },
      });
    } else if (driveMeta.localDirty || driveMeta.lastSyncStatus === 'PENDING') {
      syncPendingItems.push({
        id: 'sync-dirty',
        category: 'SYNC_PENDING',
        label: 'Alterações locais não enviadas (dados.json)',
        detail: 'Toque para sincronizar com o Google Drive',
        target: { kind: 'DRIVE_SYNC' },
      });
    }

    const uploadedSet = new Set(
      (driveMeta.uploadedMediaNames ?? []).map((n) => n.toLowerCase()),
    );
    const seenPendingNames = new Set<string>();
    for (const pendingName of driveMeta.pendingMediaNames ?? []) {
      const key = pendingName.toLowerCase();
      if (seenPendingNames.has(key)) continue;
      seenPendingNames.add(key);
      syncPendingItems.push({
        id: `sync-media-${key}`,
        category: 'SYNC_PENDING',
        label: pendingName,
        detail: 'Foto pendente de envio ao Drive',
        target: { kind: 'DRIVE_SYNC' },
      });
    }

    if (driveMeta.baseVersion > 0 || hasRemoteEntry) {
      for (const ph of photos) {
        const fname = (ph.fileName || '').trim();
        if (!fname) continue;
        const key = fname.toLowerCase();
        if (!uploadedSet.has(key) && !seenPendingNames.has(key)) {
          seenPendingNames.add(key);
          syncPendingItems.push({
            id: `sync-photo-${ph.id}`,
            category: 'SYNC_PENDING',
            label: fname,
            detail: 'Foto ainda não confirmada no Drive',
            target: { kind: 'DRIVE_SYNC' },
          });
        }
      }
    }
  } else if (!hasRemoteEntry && (points.length > 0 || photos.length > 0)) {
    syncPendingItems.push({
      id: 'sync-never-uploaded',
      category: 'SYNC_PENDING',
      label: 'Serviço ainda não enviado ao Google Drive (dados.json)',
      detail: `${points.length} ponto(s) e ${photos.length} foto(s) apenas neste dispositivo`,
      target: { kind: 'DRIVE_SYNC' },
    });
  }

  for (const exp of driveExportQueue) {
    if (exp.projectId !== project.id) continue;
    if (exp.status === 'PENDING' || exp.status === 'FAILED') {
      syncPendingItems.push({
        id: `sync-exp-${exp.id}`,
        category: 'SYNC_PENDING',
        label: exp.filename,
        detail: exp.status === 'FAILED' ? 'Falha no envio ao Drive' : 'Exportação aguardando envio ao Drive',
        target: { kind: 'DRIVE_SYNC' },
      });
    }
  }

  const allCategories: AuditCategorySummary[] = [
    {
      id: 'POLES_WITHOUT_PHOTO',
      title: 'Postes sem foto',
      description: 'Postes cadastrados sem nenhuma imagem vinculada.',
      items: polesWithoutPhoto,
    },
    {
      id: 'DISCONNECTED_POINTS',
      title: 'Pontos desconectados / sem ligação',
      description: 'Pontos sem vão ou ligação registrada no croqui.',
      items: disconnectedPoints,
    },
    {
      id: 'DUPLICATE_CODES',
      title: 'Numerações ou rótulos duplicados',
      description: 'Postes ou pontos compartilhando o mesmo código ou número.',
      items: duplicateItems,
    },
    {
      id: 'SYNC_PENDING',
      title: 'Pendências de sincronização',
      description: 'Dados, fotos ou arquivos ainda não enviados ao Google Drive.',
      items: syncPendingItems,
    },
  ];
  const categories = allCategories.filter((cat) => cat.items.length > 0);

  const totalIssues = categories.reduce((sum, cat) => sum + cat.items.length, 0);

  return {
    projectId: project.id,
    projectName: project.name,
    auditedAt: new Date().toISOString(),
    isClean: totalIssues === 0,
    totalIssues,
    categories,
  };
}
