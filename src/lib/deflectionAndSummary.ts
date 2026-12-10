import { utmDistanceM } from './coords';
import { formatIpSupportLabel } from './cemigNormsCatalog';
import { resolveSpanEndpoints } from './fieldReplication';
import {
  formatCombinedPoleStructures,
  formatRemoLuminaireTag,
  getPointBtStructures,
  getPointMtStructures,
  resolvePointGuyingAnchors,
} from './remoCemigFormatting';
import { resolveSpanBtTopology } from './spanCables';
import type {
  NetworkSpan,
  PavementCutType,
  PoleType,
  SurveyPoint,
} from '../types/models';
import type { ExportBundle } from './exporters/types';

export const PAVEMENT_CUT_LABELS: Record<PavementCutType, string> = {
  ASFALTO: 'Asfalto',
  TERRA: 'Terra',
  CONCRETO: 'Concreto',
  PEDRA_BLOQUETE: 'Pedra / Bloquete / Calçamento',
};

export const POLE_TYPE_LABELS: Record<PoleType, string> = {
  NAO_DEFINIDO: 'Não definido (A definir em projeto)',
  CIRCULAR: 'Poste Circular Concreto',
  DUPLO_T: 'Poste Duplo T Concreto',
  MADEIRA: 'Poste Madeira',
  METALICO: 'Poste Metálico',
  FIBRA: 'Poste Fibra',
  ACO: 'Poste de Aço (IP)',
  ORNAMENTAL: 'Poste Ornamental (IP)',
  PADRAO_ENTRADA: 'Padrão de Entrada / Quadro (QM/CM)',
  CAIXA_PASSAGEM: 'Caixa de Passagem Subterrânea (CP)',
  PONTO_TOPOGRAFICO: 'Ponto Topográfico / Referência',
};

export interface VertexDeflectionInfo {
  pointId: string;
  pointCode: string;
  prevCode: string;
  nextCode: string;
  deflectionDeg: number; // 0° (reta) .. 180° (retorno)
  suggestedStructureMt: string;
  classification: string;
}

/**
 * Calcula automaticamente o ângulo de deflexão nos vértices P1 -> P2 -> P3
 * formados por vãos conectados e sugere a estrutura CEMIG equivalente.
 */
export function computeVertexDeflections(
  points: SurveyPoint[],
  spans: NetworkSpan[],
): Map<string, VertexDeflectionInfo> {
  const result = new Map<string, VertexDeflectionInfo>();
  const ptById = new Map(points.map((p) => [p.id, p]));
  const neighbors = new Map<string, Set<string>>();

  for (const sp of spans) {
    if (sp.fromPointId === sp.toPointId) continue;
    if (!neighbors.has(sp.fromPointId)) neighbors.set(sp.fromPointId, new Set());
    if (!neighbors.has(sp.toPointId)) neighbors.set(sp.toPointId, new Set());
    neighbors.get(sp.fromPointId)!.add(sp.toPointId);
    neighbors.get(sp.toPointId)!.add(sp.fromPointId);
  }

  for (const pt of points) {
    const adjIds = Array.from(neighbors.get(pt.id) ?? []);
    if (adjIds.length !== 2) continue;
    const pA = ptById.get(adjIds[0]);
    const pB = ptById.get(adjIds[1]);
    if (!pA || !pB) continue;

    // Mantém ordem cronológica por sequenceNumber (P1 -> P2 -> P3)
    const [prev, next] = pA.sequenceNumber <= pB.sequenceNumber ? [pA, pB] : [pB, pA];

    const v1x = pt.easting - prev.easting;
    const v1y = pt.northing - prev.northing;
    const v2x = next.easting - pt.easting;
    const v2y = next.northing - pt.northing;
    const m1 = Math.hypot(v1x, v1y);
    const m2 = Math.hypot(v2x, v2y);
    if (m1 < 0.05 || m2 < 0.05) continue;

    const cosTheta = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (m1 * m2)));
    const deflectionDeg = Number(((Math.acos(cosTheta) * 180) / Math.PI).toFixed(1));

    let suggestedStructureMt = 'N1 / CE1 / U1';
    let classification = 'Tangente (0°–5°)';
    if (deflectionDeg > 30) {
      suggestedStructureMt = 'N4 / CE4 / CEN4 / U4';
      classification = 'Encabeçamento / Ângulo Forte (>30°)';
    } else if (deflectionDeg > 5) {
      suggestedStructureMt = 'N2 / CE2 / U2';
      classification = 'Ângulo Moderado (5°–30°)';
    }

    result.set(pt.id, {
      pointId: pt.id,
      pointCode: pt.code,
      prevCode: prev.code,
      nextCode: next.code,
      deflectionDeg,
      suggestedStructureMt,
      classification,
    });
  }

  return result;
}

export interface StructureAngleValidation {
  pointId: string;
  pointCode: string;
  measuredAngleDeg: number;
  maxAllowedDeg: number;
  structureLabel: string;
  isDerivationBranch: boolean;
  exceedsLimit: boolean;
  severity: 'OK' | 'WARNING' | 'CRITICAL';
  suggestedStructure: string;
  message: string;
  recommendation: string;
}

/**
 * Retorna o limite angular padrão considerando todas as estruturas CEMIG cadastradas no poste
 * (inclusive dupla estrutura MT e/ou BT).
 */
export function resolveStructureMaxAngleDeg(
  structureMt?: string,
  structureBt?: string,
  structureMtSecondary?: string,
  structureBtSecondary?: string,
): { maxDeg: number; label: string } {
  const mtCodes = getPointMtStructures({ structureMt, structureMtSecondary });
  const btCodes = getPointBtStructures({ structureBt, structureBtSecondary });
  const allCodes = [...mtCodes, ...btCodes].map((c) => c.toUpperCase());
  const combinedLabel =
    formatCombinedPoleStructures({
      structureMt,
      structureMtSecondary,
      structureBt,
      structureBtSecondary,
    }) || 'N1 (Tangente)';

  let maxDeg = 5;
  for (const raw of allCodes) {
    if (
      /BECO/.test(raw) ||
      /^(N|CE|CEN|U|B|M)[34]\b/.test(raw) ||
      /^(SI-?[34]|S[34])\b/.test(raw)
    ) {
      maxDeg = Math.max(maxDeg, 90);
    } else if (/^(N|CE|CEN|U|B|M)2\b/.test(raw) || /^(SI-?2|S2)\b/.test(raw)) {
      maxDeg = Math.max(maxDeg, 30);
    }
  }
  return { maxDeg, label: combinedLabel };
}

/**
 * Valida deflexões e ângulos de derivação em todos os postes conectados a vãos
 * (incluindo vãos em ponta aberta com `endCoord`/`startCoord`).
 */
export function validateAllPoleAngles(
  points: SurveyPoint[],
  spans: NetworkSpan[],
): Map<string, StructureAngleValidation> {
  const result = new Map<string, StructureAngleValidation>();
  const pointMap = new Map(points.map((p) => [p.id, p]));
  const vectorsByPole = new Map<string, Array<{ vx: number; vy: number }>>();

  for (const sp of spans) {
    const resolved = resolveSpanEndpoints(sp, pointMap);
    if (!resolved) continue;
    const dx = resolved.end.easting - resolved.start.easting;
    const dy = resolved.end.northing - resolved.start.northing;
    const len = Math.hypot(dx, dy);
    if (len < 0.05) continue;

    if (resolved.start.point) {
      const arr = vectorsByPole.get(resolved.start.point.id) ?? [];
      arr.push({ vx: dx / len, vy: dy / len });
      vectorsByPole.set(resolved.start.point.id, arr);
    }
    if (resolved.end.point) {
      const arr = vectorsByPole.get(resolved.end.point.id) ?? [];
      arr.push({ vx: -dx / len, vy: -dy / len });
      vectorsByPole.set(resolved.end.point.id, arr);
    }
  }

  for (const pt of points) {
    const dirs = vectorsByPole.get(pt.id);
    if (!dirs || dirs.length < 2) continue;

    let measuredAngleDeg = 0;
    const isDerivationBranch = dirs.length >= 3;

    if (dirs.length === 2) {
      // Deflexão entre direção de chegada (-dirs[0]) e saída (dirs[1])
      const cosTheta = Math.max(
        -1,
        Math.min(1, -dirs[0].vx * dirs[1].vx + -dirs[0].vy * dirs[1].vy),
      );
      measuredAngleDeg = Number(
        ((Math.acos(cosTheta) * 180) / Math.PI).toFixed(1),
      );
    } else {
      // Derivação (3+ ramos): pega a maior deflexão/abertura de derivação em relação ao eixo principal
      let maxBranchDeg = 0;
      for (let i = 0; i < dirs.length; i++) {
        for (let j = i + 1; j < dirs.length; j++) {
          const rawAngle =
            (Math.acos(
              Math.max(
                -1,
                Math.min(1, dirs[i].vx * dirs[j].vx + dirs[i].vy * dirs[j].vy),
              ),
            ) *
              180) /
            Math.PI;
          const deflFromLine = Math.abs(180 - rawAngle);
          const candidate = Math.min(rawAngle, deflFromLine);
          if (candidate > maxBranchDeg) maxBranchDeg = candidate;
        }
      }
      measuredAngleDeg = Number(maxBranchDeg.toFixed(1));
    }

    const { maxDeg, label } = resolveStructureMaxAngleDeg(
      pt.structureMt,
      pt.structureBt,
      pt.structureMtSecondary,
      pt.structureBtSecondary,
    );
    const exceedsLimit =
      measuredAngleDeg > maxDeg || (isDerivationBranch && maxDeg <= 5);
    const hasGuy = resolvePointGuyingAnchors(pt).length > 0;
    const suggestedStructure =
      measuredAngleDeg > 30 || isDerivationBranch
        ? 'N4 / CE4 / N3 + Estai'
        : measuredAngleDeg > 5
          ? 'N2 / CE2 / SI-2'
          : 'N1 / CE1';

    let severity: StructureAngleValidation['severity'] = 'OK';
    if (exceedsLimit) {
      severity =
        measuredAngleDeg > 30 && !hasGuy ? 'CRITICAL' : 'WARNING';
    }

    const kindLabel = isDerivationBranch ? 'Derivação' : 'Deflexão';
    const message = exceedsLimit
      ? `${pt.code}: ${kindLabel} de ${measuredAngleDeg.toFixed(1)}° excede o limite de ${maxDeg}° (${label}).`
      : `${pt.code}: ${kindLabel} ${measuredAngleDeg.toFixed(1)}° compatível com ${label}.`;
    const recommendation = exceedsLimit
      ? `Sugerido reforço/amarração (${suggestedStructure})${hasGuy ? '' : ' + estaiamento'}.`
      : 'Estrutura compatível.';

    result.set(pt.id, {
      pointId: pt.id,
      pointCode: pt.code,
      measuredAngleDeg,
      maxAllowedDeg: maxDeg,
      structureLabel: label,
      isDerivationBranch,
      exceedsLimit,
      severity,
      suggestedStructure,
      message,
      recommendation,
    });
  }

  return result;
}

export function resolveEffectiveSpanLengthM(
  span: Pick<
    NetworkSpan,
    | 'lengthM'
    | 'manualLengthM'
    | 'fromPointId'
    | 'toPointId'
    | 'startCoord'
    | 'endCoord'
    | 'isOpenEnded'
  >,
  pointMap?: Map<string, SurveyPoint>,
): number {
  if (
    typeof span.manualLengthM === 'number' &&
    Number.isFinite(span.manualLengthM) &&
    span.manualLengthM > 0
  ) {
    return Number(span.manualLengthM.toFixed(2));
  }
  if (Number.isFinite(span.lengthM) && span.lengthM > 0) {
    return Number(span.lengthM.toFixed(2));
  }
  if (pointMap) {
    const endpoints = resolveSpanEndpoints(span, pointMap);
    if (endpoints) {
      return Number(utmDistanceM(endpoints.start, endpoints.end).toFixed(2));
    }
  }
  return 0;
}

export interface QuantitativeSummary {
  totalPoints: number;
  totalPoles: number;
  totalSpans: number;
  totalAerialM: number;
  totalSubterraneanM: number;
  subterraneanByCutM: Record<PavementCutType, number>;
  polesByTypeAndHeight: Array<{ label: string; status: string; count: number }>;
  structuresCount: Array<{ label: string; status: string; count: number }>;
  ipSupportsCount: Array<{ label: string; count: number }>;
  ipLuminairesTotal: number;
  ipLuminairesByModel: Array<{ label: string; count: number }>;
  transformersByKva: Array<{ label: string; status: string; count: number }>;
  cablesByType: Array<{
    cable: string;
    installationType: 'AEREO' | 'SUBTERRANEO';
    status: string;
    totalM: number;
  }>;
  totalGuysCount: number;
  totalCounterPolesCount: number;
  totalPruningsCount: number;
  totalClearancesCount: number;
}

export function buildQuantitativeSummary(bundle: ExportBundle): QuantitativeSummary {
  const pointMap = new Map(bundle.points.map((p) => [p.id, p]));
  const polesMap = new Map<string, { label: string; status: string; count: number }>();
  const structsMap = new Map<string, { label: string; status: string; count: number }>();
  const supportsMap = new Map<string, number>();
  const luminairesMap = new Map<string, number>();
  const trafosMap = new Map<string, { label: string; status: string; count: number }>();
  const cablesMap = new Map<
    string,
    {
      cable: string;
      installationType: 'AEREO' | 'SUBTERRANEO';
      status: string;
      totalM: number;
    }
  >();

  let totalPoles = 0;
  let ipLuminairesTotal = 0;
  let totalGuysCount = 0;
  let totalCounterPolesCount = 0;

  for (const pt of bundle.points) {
    if (pt.poleType !== 'PONTO_TOPOGRAFICO') {
      totalPoles += 1;
      const baseName = POLE_TYPE_LABELS[pt.poleType] ?? pt.poleType;
      const heightStr = pt.poleHeightM ? `${pt.poleHeightM}m` : '';
      const hasLoad = typeof pt.poleLoadDaN === 'number' && Number.isFinite(pt.poleLoadDaN) && pt.poleLoadDaN > 0;
      const loadStr = hasLoad ? `/${pt.poleLoadDaN}daN` : '';
      const baseNote =
        (pt.poleType === 'ACO' || pt.poleType === 'ORNAMENTAL') &&
        pt.steelPoleBase &&
        pt.steelPoleBase !== 'NAO_SE_APLICA'
          ? ` (${pt.steelPoleBase === 'FLANGEADA' ? 'Flangeada' : 'Engastada'})`
          : '';
      const lbl = `${baseName} ${heightStr}${loadStr}${baseNote}`.trim();
      const k = `${lbl}|${pt.status}`;
      const ex = polesMap.get(k);
      if (ex) ex.count += 1;
      else polesMap.set(k, { label: lbl, status: pt.status, count: 1 });
    }

    for (const stMt of getPointMtStructures(pt)) {
      const k = `${stMt}|${pt.status}`;
      const ex = structsMap.get(k);
      if (ex) ex.count += 1;
      else structsMap.set(k, { label: stMt, status: pt.status, count: 1 });
    }
    for (const stBt of getPointBtStructures(pt)) {
      const k = `${stBt}|${pt.status}`;
      const ex = structsMap.get(k);
      if (ex) ex.count += 1;
      else structsMap.set(k, { label: stBt, status: pt.status, count: 1 });
    }

    if (pt.ipSupportType) {
      const supLbl = formatIpSupportLabel(pt.ipSupportType);
      supportsMap.set(supLbl, (supportsMap.get(supLbl) ?? 0) + 1);
    }

    const lumTag = formatRemoLuminaireTag(pt);
    if (lumTag) {
      const qty = Math.max(1, pt.ipLuminaireQty ?? 1);
      ipLuminairesTotal += qty;
      luminairesMap.set(lumTag, (luminairesMap.get(lumTag) ?? 0) + qty);
    }

    if (pt.transformerKva) {
      const lbl = `${pt.transformerKva} kVA (${pt.transformerOwnership ?? 'CEMIG'})`;
      const k = `${lbl}|${pt.status}`;
      const ex = trafosMap.get(k);
      if (ex) ex.count += 1;
      else trafosMap.set(k, { label: lbl, status: pt.status, count: 1 });
    }

    totalGuysCount += resolvePointGuyingAnchors(pt).length;
    if (pt.isCounterPole) totalCounterPolesCount += 1;
  }

  let totalAerialM = 0;
  let totalSubterraneanM = 0;
  const subterraneanByCutM: Record<PavementCutType, number> = {
    ASFALTO: 0,
    TERRA: 0,
    CONCRETO: 0,
    PEDRA_BLOQUETE: 0,
  };

  for (const sp of bundle.spans) {
    const len = resolveEffectiveSpanLengthM(sp, pointMap);
    const inst: 'AEREO' | 'SUBTERRANEO' =
      sp.installationType === 'SUBTERRANEO' ? 'SUBTERRANEO' : 'AEREO';

    if (inst === 'SUBTERRANEO') {
      totalSubterraneanM = Number((totalSubterraneanM + len).toFixed(2));
      const cut = sp.pavementCutType ?? 'TERRA';
      subterraneanByCutM[cut] = Number((subterraneanByCutM[cut] + len).toFixed(2));
    } else {
      totalAerialM = Number((totalAerialM + len).toFixed(2));
    }

    const baseCableLbl = sp.cableType || sp.networkType;
    const btTopo = resolveSpanBtTopology(sp);
    const cableLbl =
      btTopo === 'CONVENCIONAL' && !/conv\.|roldana|\(nu\)/i.test(baseCableLbl)
        ? `${baseCableLbl} [BT Convencional]`
        : baseCableLbl;
    const ck = `${cableLbl}|${inst}|${sp.status}`;
    const ex = cablesMap.get(ck);
    if (ex) {
      ex.totalM = Number((ex.totalM + len).toFixed(2));
    } else {
      cablesMap.set(ck, {
        cable: cableLbl,
        installationType: inst,
        status: sp.status,
        totalM: len,
      });
    }
  }

  return {
    totalPoints: bundle.points.length,
    totalPoles,
    totalSpans: bundle.spans.length,
    totalAerialM,
    totalSubterraneanM,
    subterraneanByCutM,
    polesByTypeAndHeight: Array.from(polesMap.values()),
    structuresCount: Array.from(structsMap.values()),
    ipSupportsCount: Array.from(supportsMap.entries()).map(([label, count]) => ({
      label,
      count,
    })),
    ipLuminairesTotal,
    ipLuminairesByModel: Array.from(luminairesMap.entries()).map(([label, count]) => ({
      label,
      count,
    })),
    transformersByKva: Array.from(trafosMap.values()),
    cablesByType: Array.from(cablesMap.values()),
    totalGuysCount,
    totalCounterPolesCount,
    totalPruningsCount: bundle.prunings.length,
    totalClearancesCount: (bundle.clearances ?? []).length,
  };
}
