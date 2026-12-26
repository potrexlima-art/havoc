import type {
  ClearanceRecord,
  FenceRecord,
  FieldPhoto,
  HighwayOccupationRecord,
  NetworkSpan,
  Project,
  PruningRecord,
  ServiceDropRecord,
  SurveyPoint,
  TransmissionCrossingRecord,
} from '../types/models';
import type { DriveExportQueueRecord, DriveSyncMetaRecord } from './driveSyncTypes';
import { getFencePhotos, getPruningPhotos } from './photoAttachments';
import { parseDmToDeg } from './prordrTacheometry';
import { isPlaceholderMunicipality } from './reverseGeocode';

export type AuditSeverity = 'CRITICAL' | 'WARNING';

export type AuditFieldSubTab =
  | 'CLEARANCE'
  | 'HIGHWAY'
  | 'LT_CROSSING'
  | 'LT_PARALLELISM'
  | 'MT_BT_CROSSING'
  | 'RAILWAY'
  | 'PRORDR'
  | 'WEATHER'
  | 'PRUNING'
  | 'DROPS'
  | 'PHOTOS'
  | 'EXPORT'
  | 'RTK_CONFIG';

export type AuditCategoryId =
  | 'POLES_WITHOUT_PHOTO'
  | 'DUPLICATE_CODES'
  | 'OVERLAPPING_POINTS'
  | 'MISSING_POLE_SPECS'
  | 'INCOMPLETE_EQUIPMENT_OR_IP'
  | 'DISCONNECTED_POINTS'
  | 'SERVICE_DROPS_ISSUES'
  | 'PRUNINGS_ISSUES'
  | 'PRORDR_ISSUES'
  | 'CROSSINGS_CLEARANCES_FENCES'
  | 'SPAN_AND_ELEVATION_ISSUES'
  | 'GNSS_ACCURACY_ISSUES'
  | 'PROJECT_METADATA_ISSUES'
  | 'SYNC_PENDING';

export type AuditNavigationTarget =
  | { kind: 'POINT_EDIT'; pointId: string; pointCode?: string }
  | { kind: 'CROQUI_POINT'; pointId?: string; pointCode?: string }
  | { kind: 'FIELD_TAB'; subTab: AuditFieldSubTab; pointId?: string }
  | { kind: 'SERVICE_EDIT'; projectId: string }
  | { kind: 'DRIVE_SYNC' };

export interface AuditIssueItem {
  id: string;
  category: AuditCategoryId;
  severity: AuditSeverity;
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
  criticalCount: number;
  warningCount: number;
  categories: AuditCategorySummary[];
}

export interface RunPreClosureAuditInput {
  project: Project;
  points: SurveyPoint[];
  spans: NetworkSpan[];
  photos: FieldPhoto[];
  prunings?: PruningRecord[];
  serviceDrops?: ServiceDropRecord[];
  fences?: FenceRecord[];
  clearances?: ClearanceRecord[];
  highwayOccupations?: HighwayOccupationRecord[];
  transmissionCrossings?: TransmissionCrossingRecord[];
  driveMeta?: DriveSyncMetaRecord;
  driveExportQueue?: DriveExportQueueRecord[];
  hasRemoteEntry?: boolean;
}

export function shouldAuditPrordr(input: {
  project: Project;
  highwayOccupations?: HighwayOccupationRecord[];
  transmissionCrossings?: TransmissionCrossingRecord[];
}): boolean {
  const { project, highwayOccupations = [], transmissionCrossings = [] } = input;
  const sp = project.specialProjects;
  if (sp?.travessiaDerDnit || sp?.travessiaLt || sp?.ferrovia || sp?.prordr) {
    return true;
  }
  if (highwayOccupations.length > 0) return true;
  if (transmissionCrossings.length > 0) return true;
  if ((project.railwayCrossings?.length ?? 0) > 0) return true;
  return false;
}

function haversineDistanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pointDistanceM(a: SurveyPoint, b: SurveyPoint): number {
  if (
    a.utmZone === b.utmZone &&
    a.utmHemisphere === b.utmHemisphere &&
    Number.isFinite(a.easting) &&
    Number.isFinite(a.northing) &&
    Number.isFinite(b.easting) &&
    Number.isFinite(b.northing)
  ) {
    return Math.hypot(b.easting - a.easting, b.northing - a.northing);
  }
  if (
    Number.isFinite(a.lat) &&
    Number.isFinite(a.lng) &&
    Number.isFinite(b.lat) &&
    Number.isFinite(b.lng)
  ) {
    return haversineDistanceM(a.lat, a.lng, b.lat, b.lng);
  }
  return Infinity;
}

function isReAngleZero(hzDms?: string): boolean {
  if (!hzDms || !hzDms.trim()) return false;
  const deg = parseDmToDeg(hzDms);
  if (deg === null || !Number.isFinite(deg)) return false;
  return deg <= 0.009 || deg >= 359.991;
}

function hasText(v?: string | null): boolean {
  return Boolean(v && v.trim().length > 0);
}

export function runPreClosureAudit(input: RunPreClosureAuditInput): PreClosureAuditReport {
  const {
    project,
    points,
    spans,
    photos,
    prunings = [],
    serviceDrops = [],
    fences = [],
    clearances = [],
    highwayOccupations = [],
    transmissionCrossings = [],
    driveMeta,
    driveExportQueue = [],
    hasRemoteEntry = false,
  } = input;

  const networkPoints = points.filter((pt) => pt.poleType !== 'PONTO_TOPOGRAFICO');
  const pointById = new Map<string, SurveyPoint>();
  for (const pt of points) pointById.set(pt.id, pt);

  const pointIdsWithPhotos = new Set<string>();
  for (const ph of photos) {
    if (ph.pointId) pointIdsWithPhotos.add(ph.pointId);
  }
  const hasPointPhoto = (pt: SurveyPoint): boolean =>
    pointIdsWithPhotos.has(pt.id) || (Array.isArray(pt.photos) && pt.photos.length > 0);

  // =========================================================================
  // 1. Pontos e fotos
  // =========================================================================
  const polesWithoutPhoto: AuditIssueItem[] = [];
  for (const pt of networkPoints) {
    if (!hasPointPhoto(pt)) {
      polesWithoutPhoto.push({
        id: `no-photo-${pt.id}`,
        category: 'POLES_WITHOUT_PHOTO',
        severity: 'CRITICAL',
        label: pt.code || `#${pt.sequenceNumber}`,
        detail: `${pt.status} • Poste sem foto vinculada`,
        target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
      });
    }
  }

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
          severity: 'CRITICAL',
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
          severity: 'CRITICAL',
          label: pt.code || `#${seq}`,
          detail: `Numeração #${seq} repetida (${group.length}x) • ID: ${pt.id}`,
          target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
        });
      }
    }
  }

  const overlappingPoints: AuditIssueItem[] = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const a = points[i];
      const b = points[j];
      const dist = pointDistanceM(a, b);
      if (dist < 0.5) {
        const aLbl = a.code || `#${a.sequenceNumber}`;
        const bLbl = b.code || `#${b.sequenceNumber}`;
        overlappingPoints.push({
          id: `overlap-${a.id}-${b.id}`,
          category: 'OVERLAPPING_POINTS',
          severity: 'CRITICAL',
          label: `${aLbl} ↔ ${bLbl}`,
          detail: `Pontos praticamente sobrepostos (${dist.toFixed(2).replace('.', ',')} m < 0,5 m)`,
          target: { kind: 'CROQUI_POINT', pointId: b.id, pointCode: b.code },
        });
      }
    }
  }

  // =========================================================================
  // 2. Dados técnicos da rede
  // =========================================================================
  const missingPoleSpecs: AuditIssueItem[] = [];
  const incompleteEquipmentOrIp: AuditIssueItem[] = [];
  const isIpService = project.serviceModality === 'ILUMINACAO_PUBLICA';

  for (const pt of networkPoints) {
    const label = pt.code || `#${pt.sequenceNumber}`;
    const isStructuralPole =
      pt.poleType !== 'PADRAO_ENTRADA' && pt.poleType !== 'CAIXA_PASSAGEM';
    const hasAnyIpData = Boolean(
      hasText(pt.luminaireType) ||
        hasText(pt.luminaireCode) ||
        pt.ipSupportType ||
        (pt.luminairePowerW && pt.luminairePowerW > 0) ||
        (pt.ipInterventionType && pt.ipInterventionType !== 'MANTER'),
    );

    if (isStructuralPole) {
      const missingFields: string[] = [];
      const legible = pt.heightLoadLegible !== false;
      if (legible && (!pt.poleHeightM || pt.poleHeightM <= 0)) {
        missingFields.push('altura');
      }
      const loadOptional =
        pt.poleType === 'ACO' ||
        pt.poleType === 'ORNAMENTAL' ||
        pt.poleType === 'NAO_DEFINIDO';
      if (legible && !loadOptional && (pt.poleLoadDaN == null || pt.poleLoadDaN <= 0)) {
        missingFields.push('esforço');
      }
      const isIpOnlyPole =
        pt.poleType === 'ACO' ||
        pt.poleType === 'ORNAMENTAL' ||
        (isIpService && hasAnyIpData);
      if (!isIpOnlyPole && !hasText(pt.structureMt) && !hasText(pt.structureBt)) {
        missingFields.push('estrutura MT/BT');
      }
      if (missingFields.length > 0) {
        missingPoleSpecs.push({
          id: `spec-${pt.id}`,
          category: 'MISSING_POLE_SPECS',
          severity: 'WARNING',
          label,
          detail: `Sem ${missingFields.join(', ')}`,
          target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
        });
      }
    }

    // Transformador
    const hasTransformer = Boolean(
      (pt.transformerKva && pt.transformerKva > 0) ||
        hasText(pt.transformerNumber) ||
        hasText(pt.transformerCode),
    );
    if (hasTransformer) {
      if (!pt.transformerKva || pt.transformerKva <= 0) {
        incompleteEquipmentOrIp.push({
          id: `trafo-kva-${pt.id}`,
          category: 'INCOMPLETE_EQUIPMENT_OR_IP',
          severity: 'CRITICAL',
          label: `${label} • Transformador`,
          detail: 'Transformador sem potência (kVA) informada',
          target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
        });
      }
      if (!hasText(pt.transformerNumber) && !hasText(pt.transformerCode)) {
        incompleteEquipmentOrIp.push({
          id: `trafo-num-${pt.id}`,
          category: 'INCOMPLETE_EQUIPMENT_OR_IP',
          severity: 'WARNING',
          label: `${label} • Transformador`,
          detail: 'Transformador sem número/placa cadastrado',
          target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
        });
      }
      if (!hasPointPhoto(pt)) {
        incompleteEquipmentOrIp.push({
          id: `trafo-photo-${pt.id}`,
          category: 'INCOMPLETE_EQUIPMENT_OR_IP',
          severity: 'CRITICAL',
          label: `${label} • Transformador`,
          detail: 'Transformador sem foto de placa/evidência',
          target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
        });
      }
    }

    // Equipamentos especiais / chaves
    const hasEquip = Boolean(
      (Array.isArray(pt.specialEquipment) && pt.specialEquipment.length > 0) ||
        pt.switchType,
    );
    if (hasEquip && !hasPointPhoto(pt)) {
      incompleteEquipmentOrIp.push({
        id: `equip-photo-${pt.id}`,
        category: 'INCOMPLETE_EQUIPMENT_OR_IP',
        severity: 'CRITICAL',
        label: `${label} • Equipamento`,
        detail: 'Equipamento especial/chave sem foto de placa/evidência',
        target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
      });
    }

    // Iluminação Pública (IP)
    if (hasAnyIpData) {
      if (!hasText(pt.luminaireType) && !(pt.luminairePowerW && pt.luminairePowerW > 0)) {
        incompleteEquipmentOrIp.push({
          id: `ip-data-${pt.id}`,
          category: 'INCOMPLETE_EQUIPMENT_OR_IP',
          severity: 'WARNING',
          label: `${label} • IP`,
          detail: 'IP cadastrada sem tipo/potência da luminária',
          target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
        });
      }
      if (
        (pt.ipInterventionType === 'TROCA_LUMINARIA' ||
          pt.ipInterventionType === 'TROCA_AMBOS') &&
        !hasText(pt.luminaireNewType) &&
        !(pt.luminaireNewPowerW && pt.luminaireNewPowerW > 0)
      ) {
        incompleteEquipmentOrIp.push({
          id: `ip-new-lum-${pt.id}`,
          category: 'INCOMPLETE_EQUIPMENT_OR_IP',
          severity: 'WARNING',
          label: `${label} • IP (troca)`,
          detail: 'Troca de luminária sem dados da nova luminária',
          target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
        });
      }
      if (
        (pt.ipInterventionType === 'TROCA_BRACO' ||
          pt.ipInterventionType === 'TROCA_AMBOS') &&
        !pt.luminaireNewArmSize &&
        !hasText(pt.luminaireNewArm)
      ) {
        incompleteEquipmentOrIp.push({
          id: `ip-new-arm-${pt.id}`,
          category: 'INCOMPLETE_EQUIPMENT_OR_IP',
          severity: 'WARNING',
          label: `${label} • IP (troca)`,
          detail: 'Troca de braço sem novo braço informado',
          target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
        });
      }
      if (!hasPointPhoto(pt)) {
        incompleteEquipmentOrIp.push({
          id: `ip-photo-${pt.id}`,
          category: 'INCOMPLETE_EQUIPMENT_OR_IP',
          severity: 'WARNING',
          label: `${label} • IP`,
          detail: 'IP sem foto de evidência',
          target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
        });
      }
    }
  }

  // Pontos desconectados / sem ligação na rede do croqui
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
          severity: 'CRITICAL',
          label: pt.code || `#${pt.sequenceNumber}`,
          detail: 'Sem vão/ligação no croqui',
          target: { kind: 'CROQUI_POINT', pointId: pt.id, pointCode: pt.code },
        });
      }
    }
  }

  // =========================================================================
  // 3. Ramais e Podas
  // =========================================================================
  const serviceDropsIssues: AuditIssueItem[] = [];
  for (const sd of serviceDrops) {
    const originPt = sd.pointId ? pointById.get(sd.pointId) : undefined;
    if (!originPt) {
      serviceDropsIssues.push({
        id: `drop-origin-${sd.id}`,
        category: 'SERVICE_DROPS_ISSUES',
        severity: 'CRITICAL',
        label: `Ramal ${sd.installationNumber || sd.meterNumber || sd.id}`,
        detail: 'Ramal cadastrado sem ponto de origem válido',
        target: { kind: 'FIELD_TAB', subTab: 'DROPS' },
      });
      continue;
    }
    const missing: string[] = [];
    if (!sd.phase) missing.push('fase');
    if (!hasText(sd.cableGauge)) missing.push('bitola do cabo');
    if (!sd.quantity || sd.quantity <= 0) missing.push('quantidade');
    if (
      !(sd.distanciaMeters && sd.distanciaMeters > 0) &&
      !hasText(sd.meterNumber) &&
      !hasText(sd.installationNumber)
    ) {
      missing.push('distância/medidor');
    }
    if (missing.length > 0) {
      serviceDropsIssues.push({
        id: `drop-data-${sd.id}`,
        category: 'SERVICE_DROPS_ISSUES',
        severity: 'WARNING',
        label: `Ramal • ${originPt.code || `#${originPt.sequenceNumber}`}`,
        detail: `Dados básicos ausentes: ${missing.join(', ')}`,
        target: { kind: 'FIELD_TAB', subTab: 'DROPS', pointId: originPt.id },
      });
    }
    if (!hasPointPhoto(originPt)) {
      serviceDropsIssues.push({
        id: `drop-photo-${sd.id}`,
        category: 'SERVICE_DROPS_ISSUES',
        severity: 'WARNING',
        label: `Ramal • ${originPt.code || `#${originPt.sequenceNumber}`}`,
        detail: 'Ramal sem foto no poste de origem',
        target: { kind: 'POINT_EDIT', pointId: originPt.id, pointCode: originPt.code },
      });
    }
  }

  for (const pt of points) {
    const spec = pt.serviceDrop;
    if (!spec) continue;
    const label = pt.code || `#${pt.sequenceNumber}`;
    if (Array.isArray(spec.items) && spec.items.length > 0) {
      spec.items.forEach((item, idx) => {
        const missing: string[] = [];
        if (!item.lado) missing.push('lado');
        if (!item.phaseType) missing.push('fase');
        if (!(item.distanciaMeters && item.distanciaMeters > 0)) missing.push('distância');
        if (missing.length > 0) {
          serviceDropsIssues.push({
            id: `drop-item-${pt.id}-${item.id || idx}`,
            category: 'SERVICE_DROPS_ISSUES',
            severity: 'WARNING',
            label: `Ramal #${idx + 1} • ${label}`,
            detail: `Sem ${missing.join(', ')}`,
            target: { kind: 'FIELD_TAB', subTab: 'DROPS', pointId: pt.id },
          });
        }
      });
    } else if (
      !spec.ladoRamal ||
      (!(spec.distanciaMeters && spec.distanciaMeters > 0) &&
        !hasText(spec.targetBuildingId) &&
        typeof spec.targetLat !== 'number')
    ) {
      serviceDropsIssues.push({
        id: `drop-spec-${pt.id}`,
        category: 'SERVICE_DROPS_ISSUES',
        severity: 'WARNING',
        label: `Ramal • ${label}`,
        detail: 'Ramal sem destino/distância ou lado definido',
        target: { kind: 'FIELD_TAB', subTab: 'DROPS', pointId: pt.id },
      });
    }
  }

  const pruningsIssues: AuditIssueItem[] = [];
  for (const pd of prunings) {
    const lbl = pd.code || pd.species || pd.id;
    const missingDims =
      !pd.treeSize ||
      (!(pd.estimatedHeightM && pd.estimatedHeightM > 0) &&
        !(pd.distanceMtM && pd.distanceMtM > 0) &&
        !(pd.distanceBtM && pd.distanceBtM > 0));
    if (!pd.pruningType || missingDims) {
      const parts: string[] = [];
      if (!pd.pruningType) parts.push('tipo de poda');
      if (missingDims) parts.push('porte/dimensão');
      pruningsIssues.push({
        id: `pruning-data-${pd.id}`,
        category: 'PRUNINGS_ISSUES',
        severity: 'WARNING',
        label: `Poda • ${lbl}`,
        detail: `Sem ${parts.join(' e ')}`,
        target: { kind: 'FIELD_TAB', subTab: 'PRUNING' },
      });
    }
    if (getPruningPhotos(pd).length === 0) {
      pruningsIssues.push({
        id: `pruning-photo-${pd.id}`,
        category: 'PRUNINGS_ISSUES',
        severity: 'CRITICAL',
        label: `Poda • ${lbl}`,
        detail: 'Poda cadastrada sem foto de evidência',
        target: { kind: 'FIELD_TAB', subTab: 'PRUNING' },
      });
    }
  }

  // =========================================================================
  // 4. PRORDR e Travessias (condicional)
  // =========================================================================
  const prordrIssues: AuditIssueItem[] = [];
  const prordrRequired = shouldAuditPrordr({
    project,
    highwayOccupations,
    transmissionCrossings,
  });

  if (prordrRequired) {
    interface GenericPrordrRow {
      id?: string;
      stationCode?: string;
      targetCode?: string;
      sightKind?: string;
      hzDms?: string;
      zenithDms?: string;
      instrumentHeightM?: number;
      horizontalDistM?: number;
      subTab: AuditFieldSubTab;
      sourceLabel: string;
    }

    const collectedRows: GenericPrordrRow[] = [];
    const fieldbooks = project.prordrFieldbooks ?? [];
    if (fieldbooks.length > 0) {
      for (const fb of fieldbooks) {
        for (const r of fb.rows ?? []) {
          collectedRows.push({
            id: r.id,
            stationCode: r.stationCode,
            targetCode: r.targetCode,
            sightKind: r.sightKind,
            hzDms: r.hzDms,
            zenithDms: r.zenithDms,
            instrumentHeightM: r.instrumentHeightM,
            horizontalDistM: r.horizontalDistM,
            subTab: 'PRORDR',
            sourceLabel: fb.name || 'Caderneta PRORDR',
          });
        }
      }
    } else {
      for (const r of project.prordrRows ?? []) {
        collectedRows.push({
          id: r.id,
          stationCode: r.stationCode,
          targetCode: r.targetCode,
          sightKind: r.sightKind,
          hzDms: r.hzDms,
          zenithDms: r.zenithDms,
          instrumentHeightM: r.instrumentHeightM,
          horizontalDistM: r.horizontalDistM,
          subTab: 'PRORDR',
          sourceLabel: 'Caderneta PRORDR',
        });
      }
    }

    for (const hw of highwayOccupations) {
      for (const prof of hw.transversalProfiles ?? []) {
        for (const r of prof.prordrRows ?? []) {
          collectedRows.push({
            id: r.id,
            stationCode: r.stationCode,
            targetCode: r.targetCode,
            sightKind: r.sightKind,
            hzDms: r.hzDms,
            zenithDms: r.zenithDms,
            instrumentHeightM: r.instrumentHeightM,
            horizontalDistM: r.horizontalDistM,
            subTab: 'HIGHWAY',
            sourceLabel: `DER/DNIT ${hw.highwayName || ''}`.trim(),
          });
        }
      }
    }

    for (const lt of transmissionCrossings) {
      for (const r of lt.prordrRows ?? []) {
        collectedRows.push({
          id: r.id,
          stationCode: r.stationCode,
          targetCode: r.targetCode,
          sightKind: r.sightKind,
          hzDms: r.hzDms,
          zenithDms: r.zenithDms,
          instrumentHeightM: r.instrumentHeightM,
          horizontalDistM: r.horizontalDistM,
          subTab: 'LT_CROSSING',
          sourceLabel: `LT ${lt.ltName || ''}`.trim(),
        });
      }
    }

    for (const rw of project.railwayCrossings ?? []) {
      for (const prof of rw.profiles ?? []) {
        for (const r of prof.prordrRows ?? []) {
          collectedRows.push({
            id: r.id,
            stationCode: r.stationCode,
            targetCode: r.targetCode,
            sightKind: r.sightKind,
            hzDms: r.hzDms,
            zenithDms: r.zenithDms,
            instrumentHeightM: r.instrumentHeightM,
            horizontalDistM: r.horizontalDistM,
            subTab: 'RAILWAY',
            sourceLabel: `Ferrovia ${rw.railwayName || ''}`.trim(),
          });
        }
      }
    }

    if (collectedRows.length === 0) {
      prordrIssues.push({
        id: 'prordr-missing-fieldbook',
        category: 'PRORDR_ISSUES',
        severity: 'CRITICAL',
        label: 'Caderneta PRORDR ausente',
        detail: 'Caderneta PRORDR não preenchida (serviço com travessia/PRORDR)',
        target: { kind: 'FIELD_TAB', subTab: 'PRORDR' },
      });
    } else {
      const stationsByKey = new Map<
        string,
        { stationLabel: string; sourceLabel: string; subTab: AuditFieldSubTab; hasRe: boolean; hasVante: boolean }
      >();
      const stationOrder: string[] = [];

      collectedRows.forEach((r, idx) => {
        const stCode = (r.stationCode || '').trim();
        const stKey = `${r.subTab}::${r.sourceLabel}::${stCode.toUpperCase() || `ROW_${idx}`}`;
        if (!stationsByKey.has(stKey)) {
          stationsByKey.set(stKey, {
            stationLabel: stCode || `Linha #${idx + 1}`,
            sourceLabel: r.sourceLabel,
            subTab: r.subTab,
            hasRe: false,
            hasVante: false,
          });
          stationOrder.push(stKey);
        }
        const entry = stationsByKey.get(stKey)!;
        if (r.sightKind === 'RE') {
          entry.hasRe = true;
          if (!isReAngleZero(r.hzDms)) {
            prordrIssues.push({
              id: `prordr-re-${r.id || idx}`,
              category: 'PRORDR_ISSUES',
              severity: 'CRITICAL',
              label: `${r.sourceLabel} • Est. ${stCode || '?'}`,
              detail: `Visada de RÉ (${r.hzDms || 'vazia'}) diferente de 00°00'`,
              target: { kind: 'FIELD_TAB', subTab: r.subTab },
            });
          }
        } else {
          entry.hasVante = true;
        }

        const rowMissing: string[] = [];
        if (!stCode) rowMissing.push('estação');
        if (!hasText(r.targetCode)) rowMissing.push('ponto visado');
        if (!(r.instrumentHeightM && r.instrumentHeightM > 0)) rowMissing.push('altura do instr.');
        if (!(r.horizontalDistM && r.horizontalDistM > 0)) rowMissing.push('DH');
        if (!hasText(r.zenithDms)) rowMissing.push('ângulo Z');
        if (rowMissing.length > 0) {
          prordrIssues.push({
            id: `prordr-row-${r.id || idx}`,
            category: 'PRORDR_ISSUES',
            severity: 'WARNING',
            label: `${r.sourceLabel} • ${stCode || `Linha #${idx + 1}`}`,
            detail: `Estação PRORDR incompleta (sem ${rowMissing.join(', ')})`,
            target: { kind: 'FIELD_TAB', subTab: r.subTab },
          });
        }
      });

      const seenSourceFirst = new Set<string>();
      for (const stKey of stationOrder) {
        const st = stationsByKey.get(stKey)!;
        const srcKey = `${st.subTab}::${st.sourceLabel}`;
        const isSubsequent = seenSourceFirst.has(srcKey);
        seenSourceFirst.add(srcKey);
        if (st.hasRe && !st.hasVante) {
          prordrIssues.push({
            id: `prordr-st-novante-${stKey}`,
            category: 'PRORDR_ISSUES',
            severity: 'WARNING',
            label: `${st.sourceLabel} • Est. ${st.stationLabel}`,
            detail: 'Estação PRORDR incompleta (RÉ registrada sem visada de VANTE)',
            target: { kind: 'FIELD_TAB', subTab: st.subTab },
          });
        } else if (isSubsequent && !st.hasRe) {
          prordrIssues.push({
            id: `prordr-st-nore-${stKey}`,
            category: 'PRORDR_ISSUES',
            severity: 'WARNING',
            label: `${st.sourceLabel} • Est. ${st.stationLabel}`,
            detail: 'Estação PRORDR incompleta (mudança de estação sem visada de RÉ)',
            target: { kind: 'FIELD_TAB', subTab: st.subTab },
          });
        }
      }
    }
  }

  // Afastamentos, cercas e travessias
  const crossingsClearancesFences: AuditIssueItem[] = [];

  for (const cl of clearances) {
    const lbl = cl.code || cl.title || cl.id;
    const dimVals = Object.values(cl.dimensions ?? {});
    const hasValidDims = dimVals.some((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
    const hasLinkedPoles = Object.keys(cl.linkedPoles ?? {}).length > 0;
    if (!hasValidDims || !hasLinkedPoles) {
      const missing: string[] = [];
      if (!hasValidDims) missing.push('dimensões');
      if (!hasLinkedPoles) missing.push('postes vinculados');
      crossingsClearancesFences.push({
        id: `cl-data-${cl.id}`,
        category: 'CROSSINGS_CLEARANCES_FENCES',
        severity: 'WARNING',
        label: `Afastamento • ${lbl}`,
        detail: `Campos vazios: ${missing.join(', ')}`,
        target: { kind: 'FIELD_TAB', subTab: 'CLEARANCE' },
      });
    }
    if (!Array.isArray(cl.photos) || cl.photos.length === 0) {
      crossingsClearancesFences.push({
        id: `cl-photo-${cl.id}`,
        category: 'CROSSINGS_CLEARANCES_FENCES',
        severity: 'CRITICAL',
        label: `Afastamento • ${lbl}`,
        detail: 'Afastamento sem foto de evidência',
        target: { kind: 'FIELD_TAB', subTab: 'CLEARANCE' },
      });
    }
  }

  for (const fn of fences) {
    const hasVertices = Array.isArray(fn.vertices) && fn.vertices.length >= 2;
    const hasEndpoints = Boolean(fn.fromPointId && fn.toPointId);
    const targetPointId = fn.fromPointId || fn.toPointId || undefined;
    const missing: string[] = [];
    if (!hasVertices && !hasEndpoints) missing.push('extremidades');
    if (!(fn.lengthM && fn.lengthM > 0)) missing.push('comprimento');
    if (!fn.wireCount || fn.wireCount <= 0) missing.push('fios');
    if (missing.length > 0) {
      crossingsClearancesFences.push({
        id: `fence-data-${fn.id}`,
        category: 'CROSSINGS_CLEARANCES_FENCES',
        severity: 'WARNING',
        label: `Cerca ${fn.fenceType || ''}`.trim(),
        detail: `Sem ${missing.join(', ')}`,
        target: { kind: 'CROQUI_POINT', pointId: targetPointId },
      });
    }
    if (getFencePhotos(fn).length === 0) {
      crossingsClearancesFences.push({
        id: `fence-photo-${fn.id}`,
        category: 'CROSSINGS_CLEARANCES_FENCES',
        severity: 'WARNING',
        label: `Cerca ${fn.fenceType || ''}`.trim(),
        detail: 'Cerca sem foto de evidência',
        target: { kind: 'CROQUI_POINT', pointId: targetPointId },
      });
    }
  }

  if (project.specialProjects?.travessiaDerDnit && highwayOccupations.length === 0) {
    crossingsClearancesFences.push({
      id: 'hw-flag-missing',
      category: 'CROSSINGS_CLEARANCES_FENCES',
      severity: 'CRITICAL',
      label: 'Travessia DER/DNIT',
      detail: 'Marcada em Projetos Especiais, mas nenhuma travessia DER/DNIT foi cadastrada',
      target: { kind: 'FIELD_TAB', subTab: 'HIGHWAY' },
    });
  }
  for (const hw of highwayOccupations) {
    const lbl = hw.highwayName || hw.id;
    const hasProfilePts =
      (hw.crossingProfilePoints?.length ?? 0) > 0 ||
      (hw.transversalProfiles ?? []).some((p) => (p.points?.length ?? 0) > 0);
    const missing: string[] = [];
    if (!hasText(hw.highwayName)) missing.push('nome da rodovia');
    if (!hasText(hw.kmStart)) missing.push('km inicial');
    if (!(hw.roadWidthM && hw.roadWidthM > 0)) missing.push('largura da pista');
    if (!hasProfilePts) missing.push('pontos do perfil');
    if (missing.length > 0) {
      crossingsClearancesFences.push({
        id: `hw-data-${hw.id}`,
        category: 'CROSSINGS_CLEARANCES_FENCES',
        severity: !hasText(hw.highwayName) || !hasProfilePts ? 'CRITICAL' : 'WARNING',
        label: `DER/DNIT • ${lbl}`,
        detail: `Campos obrigatórios vazios: ${missing.join(', ')}`,
        target: { kind: 'FIELD_TAB', subTab: 'HIGHWAY' },
      });
    }
    if (
      Array.isArray(hw.linkedPointIds) &&
      hw.linkedPointIds.length > 0 &&
      !hw.linkedPointIds.some((pid) => {
        const pt = pointById.get(pid);
        return pt ? hasPointPhoto(pt) : false;
      })
    ) {
      crossingsClearancesFences.push({
        id: `hw-photo-${hw.id}`,
        category: 'CROSSINGS_CLEARANCES_FENCES',
        severity: 'WARNING',
        label: `DER/DNIT • ${lbl}`,
        detail: 'Sem foto nos postes vinculados à travessia DER/DNIT',
        target: { kind: 'FIELD_TAB', subTab: 'HIGHWAY' },
      });
    }
  }

  if (project.specialProjects?.travessiaLt && transmissionCrossings.length === 0) {
    crossingsClearancesFences.push({
      id: 'lt-flag-missing',
      category: 'CROSSINGS_CLEARANCES_FENCES',
      severity: 'CRITICAL',
      label: 'Travessia LT',
      detail: 'Marcada em Projetos Especiais, mas nenhuma travessia de LT foi cadastrada',
      target: { kind: 'FIELD_TAB', subTab: 'LT_CROSSING' },
    });
  }
  for (const lt of transmissionCrossings) {
    const lbl = lt.ltName || lt.id;
    const missing: string[] = [];
    if (!hasText(lt.ltName)) missing.push('nome da LT');
    if (!(lt.ltLowerCableHeightM && lt.ltLowerCableHeightM > 0)) missing.push('altura cabo LT');
    if (!(lt.distCableHeightM && lt.distCableHeightM > 0)) missing.push('altura cabo distribuição');
    if (missing.length > 0) {
      crossingsClearancesFences.push({
        id: `lt-data-${lt.id}`,
        category: 'CROSSINGS_CLEARANCES_FENCES',
        severity: !hasText(lt.ltName) ? 'CRITICAL' : 'WARNING',
        label: `Travessia LT • ${lbl}`,
        detail: `Campos obrigatórios vazios: ${missing.join(', ')}`,
        target: { kind: 'FIELD_TAB', subTab: 'LT_CROSSING' },
      });
    }
    if (
      Array.isArray(lt.linkedPointIds) &&
      lt.linkedPointIds.length > 0 &&
      !lt.linkedPointIds.some((pid) => {
        const pt = pointById.get(pid);
        return pt ? hasPointPhoto(pt) : false;
      })
    ) {
      crossingsClearancesFences.push({
        id: `lt-photo-${lt.id}`,
        category: 'CROSSINGS_CLEARANCES_FENCES',
        severity: 'WARNING',
        label: `Travessia LT • ${lbl}`,
        detail: 'Sem foto nos postes vinculados à travessia LT',
        target: { kind: 'FIELD_TAB', subTab: 'LT_CROSSING' },
      });
    }
  }

  const railwayCrossings = project.railwayCrossings ?? [];
  if (project.specialProjects?.ferrovia && railwayCrossings.length === 0) {
    crossingsClearancesFences.push({
      id: 'rw-flag-missing',
      category: 'CROSSINGS_CLEARANCES_FENCES',
      severity: 'CRITICAL',
      label: 'Travessia Ferroviária',
      detail: 'Marcada em Projetos Especiais, mas nenhuma ferrovia foi cadastrada',
      target: { kind: 'FIELD_TAB', subTab: 'RAILWAY' },
    });
  }
  for (const rw of railwayCrossings) {
    const lbl = rw.railwayName || rw.id;
    const hasProfilePts = (rw.profiles ?? []).some((p) => (p.points?.length ?? 0) > 0);
    const missing: string[] = [];
    if (!hasText(rw.railwayName)) missing.push('nome da ferrovia');
    if (!hasText(rw.concessionaire)) missing.push('concessionária');
    if (!hasText(rw.kmLocation)) missing.push('km');
    if (!hasProfilePts) missing.push('perfil transversal');
    if (missing.length > 0) {
      crossingsClearancesFences.push({
        id: `rw-data-${rw.id}`,
        category: 'CROSSINGS_CLEARANCES_FENCES',
        severity: !hasText(rw.railwayName) || !hasProfilePts ? 'CRITICAL' : 'WARNING',
        label: `Ferrovia • ${lbl}`,
        detail: `Campos obrigatórios vazios: ${missing.join(', ')}`,
        target: { kind: 'FIELD_TAB', subTab: 'RAILWAY' },
      });
    }
  }

  // =========================================================================
  // 5. Vãos, precisão e sincronização
  // =========================================================================
  const spanAndElevationIssues: AuditIssueItem[] = [];
  for (const sp of spans) {
    const pFrom = sp.fromPointId ? pointById.get(sp.fromPointId) : undefined;
    const pTo = sp.toPointId ? pointById.get(sp.toPointId) : undefined;
    const fromLbl = pFrom?.code || sp.fromPointId || '?';
    const toLbl = pTo?.code || sp.toPointId || '?';
    const effLen = sp.manualLengthM ?? sp.lengthM;
    if (typeof effLen === 'number' && Number.isFinite(effLen) && (effLen < 3 || effLen > 150)) {
      spanAndElevationIssues.push({
        id: `span-len-${sp.id}`,
        category: 'SPAN_AND_ELEVATION_ISSUES',
        severity: 'WARNING',
        label: `Vão ${fromLbl} → ${toLbl}`,
        detail: `Comprimento de vão anormal (${effLen.toFixed(1).replace('.', ',')} m)`,
        target: { kind: 'CROQUI_POINT', pointId: pFrom?.id ?? pTo?.id },
      });
    }
    if (
      pFrom &&
      pTo &&
      Number.isFinite(pFrom.elevation) &&
      Number.isFinite(pTo.elevation) &&
      pFrom.elevation !== 0 &&
      pTo.elevation !== 0
    ) {
      const dz = Math.abs(pTo.elevation - pFrom.elevation);
      const horiz = pointDistanceM(pFrom, pTo);
      if (dz > 25 || (horiz < 30 && dz > 15)) {
        spanAndElevationIssues.push({
          id: `span-dz-${sp.id}`,
          category: 'SPAN_AND_ELEVATION_ISSUES',
          severity: 'WARNING',
          label: `Cota Z • ${fromLbl} → ${toLbl}`,
          detail: `Salto brusco de cota (ΔZ = ${dz.toFixed(1).replace('.', ',')} m em ${Number.isFinite(horiz) ? horiz.toFixed(1).replace('.', ',') : '?'} m)`,
          target: { kind: 'POINT_EDIT', pointId: pTo.id, pointCode: pTo.code },
        });
      }
    }
  }

  const gnssAccuracyIssues: AuditIssueItem[] = [];
  for (const pt of points) {
    if (pt.fixQuality === 'MANUAL_SATELITE') continue;
    if (typeof pt.accuracyM === 'number' && Number.isFinite(pt.accuracyM) && pt.accuracyM > 10) {
      gnssAccuracyIssues.push({
        id: `gnss-acc-${pt.id}`,
        category: 'GNSS_ACCURACY_ISSUES',
        severity: 'WARNING',
        label: pt.code || `#${pt.sequenceNumber}`,
        detail: `Precisão GPS/RTK baixa (±${pt.accuracyM.toFixed(1).replace('.', ',')} m)`,
        target: { kind: 'POINT_EDIT', pointId: pt.id, pointCode: pt.code },
      });
    }
  }

  const projectMetadataIssues: AuditIssueItem[] = [];
  if (!hasText(project.name)) {
    projectMetadataIssues.push({
      id: 'proj-no-name',
      category: 'PROJECT_METADATA_ISSUES',
      severity: 'CRITICAL',
      label: 'Nome do serviço ausente',
      detail: 'Defina o nome do serviço/OS no cabeçalho',
      target: { kind: 'SERVICE_EDIT', projectId: project.id },
    });
  }
  if (!hasText(project.municipality) || isPlaceholderMunicipality(project.municipality)) {
    projectMetadataIssues.push({
      id: 'proj-no-city',
      category: 'PROJECT_METADATA_ISSUES',
      severity: 'WARNING',
      label: 'Município não definido',
      detail: 'Informe ou detecte pelo GPS o município do serviço',
      target: { kind: 'SERVICE_EDIT', projectId: project.id },
    });
  }

  // Pendências de sincronização (Drive)
  const syncPendingItems: AuditIssueItem[] = [];
  if (driveMeta) {
    if (driveMeta.lastSyncStatus === 'CONFLICT') {
      syncPendingItems.push({
        id: 'sync-conflict',
        category: 'SYNC_PENDING',
        severity: 'CRITICAL',
        label: 'Conflito de sincronização pendente',
        detail: 'Resolva o conflito no painel do Google Drive',
        target: { kind: 'DRIVE_SYNC' },
      });
    } else if (driveMeta.localDirty || driveMeta.lastSyncStatus === 'PENDING') {
      syncPendingItems.push({
        id: 'sync-dirty',
        category: 'SYNC_PENDING',
        severity: 'WARNING',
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
        severity: 'WARNING',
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
            severity: 'WARNING',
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
      severity: 'WARNING',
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
        severity: exp.status === 'FAILED' ? 'CRITICAL' : 'WARNING',
        label: exp.filename,
        detail:
          exp.status === 'FAILED'
            ? 'Falha no envio ao Drive'
            : 'Exportação aguardando envio ao Drive',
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
      id: 'DUPLICATE_CODES',
      title: 'Numerações ou rótulos duplicados',
      description: 'Postes ou pontos compartilhando o mesmo código ou número.',
      items: duplicateItems,
    },
    {
      id: 'OVERLAPPING_POINTS',
      title: 'Pontos sobrepostos (< 0,5 m)',
      description: 'Pares de pontos com distância inferior a 0,5 metro.',
      items: overlappingPoints,
    },
    {
      id: 'MISSING_POLE_SPECS',
      title: 'Postes sem dados técnicos',
      description: 'Postes sem estrutura, altura ou esforço preenchidos.',
      items: missingPoleSpecs,
    },
    {
      id: 'INCOMPLETE_EQUIPMENT_OR_IP',
      title: 'Transformadores, equipamentos e IP',
      description: 'Pontos com transformador, equipamento ou IP sem dados ou foto.',
      items: incompleteEquipmentOrIp,
    },
    {
      id: 'DISCONNECTED_POINTS',
      title: 'Pontos desconectados / sem ligação',
      description: 'Pontos sem vão ou ligação registrada no croqui.',
      items: disconnectedPoints,
    },
    {
      id: 'SERVICE_DROPS_ISSUES',
      title: 'Ramais',
      description: 'Ramais sem origem, dados básicos ou foto.',
      items: serviceDropsIssues,
    },
    {
      id: 'PRUNINGS_ISSUES',
      title: 'Podas',
      description: 'Podas sem tipo/dimensão ou foto de evidência.',
      items: pruningsIssues,
    },
    {
      id: 'PRORDR_ISSUES',
      title: 'PRORDR (condicional)',
      description: 'Visadas de RÉ, estações incompletas e caderneta PRORDR.',
      items: prordrIssues,
    },
    {
      id: 'CROSSINGS_CLEARANCES_FENCES',
      title: 'Afastamentos, cercas e travessias',
      description: 'Campos obrigatórios ou fotos ausentes em DER/DNIT, LT, ferrovia, cercas ou afastamentos.',
      items: crossingsClearancesFences,
    },
    {
      id: 'SPAN_AND_ELEVATION_ISSUES',
      title: 'Vãos e cotas (Z)',
      description: 'Vãos com comprimento anormal ou salto brusco de cota entre pontos vizinhos.',
      items: spanAndElevationIssues,
    },
    {
      id: 'GNSS_ACCURACY_ISSUES',
      title: 'Precisão GPS/RTK',
      description: 'Pontos registrados com baixa precisão horizontal.',
      items: gnssAccuracyIssues,
    },
    {
      id: 'PROJECT_METADATA_ISSUES',
      title: 'Cabeçalho do serviço',
      description: 'Nome do serviço ou município ausente.',
      items: projectMetadataIssues,
    },
    {
      id: 'SYNC_PENDING',
      title: 'Pendências de sincronização',
      description: 'Dados, fotos ou arquivos ainda não enviados ao Google Drive.',
      items: syncPendingItems,
    },
  ];

  const categories = allCategories.filter((cat) => cat.items.length > 0);
  let criticalCount = 0;
  let warningCount = 0;
  for (const cat of categories) {
    for (const item of cat.items) {
      if (item.severity === 'CRITICAL') criticalCount += 1;
      else warningCount += 1;
    }
  }
  const totalIssues = criticalCount + warningCount;

  return {
    projectId: project.id,
    projectName: project.name,
    auditedAt: new Date().toISOString(),
    isClean: totalIssues === 0,
    totalIssues,
    criticalCount,
    warningCount,
    categories,
  };
}
