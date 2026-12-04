import type {
  NetworkSpan,
  Project,
  SurveyPoint,
} from '../types/models';
import { resolveSpanCables } from './spanCables';

/**
 * Formats height/load/type into Remo/CEMIG board shorthand:
 * e.g. `11-300DT`, `10-150L`, `10-300`, `11-600P`
 */
export function formatRemoPoleSpec(pt: SurveyPoint): string {
  const h = pt.poleHeightM ?? 11;
  const load = pt.poleLoadDaN ?? 300;
  const suffix =
    pt.poleType === 'DUPLO_T'
      ? 'DT'
      : pt.poleType === 'MADEIRA'
        ? 'L'
        : pt.poleType === 'METALICO'
          ? 'P'
          : '';
  return `${h}-${load}${suffix}`;
}

/**
 * Formats Public Lighting luminaire into Remo/CEMIG label:
 * e.g. `60C-AB`, `40C-AB`, `60C-BC`, or falls back to luminairePowerW/luminaireType.
 */
export function formatRemoLuminaireTag(pt: SurveyPoint): string | undefined {
  if (pt.luminaireCode && pt.luminaireCode.trim()) {
    const base = pt.luminaireCode.trim().toUpperCase();
    if (pt.luminairePhase && !base.includes('-')) {
      return `${base}-${pt.luminairePhase}`;
    }
    return base;
  }
  if (!pt.luminaireType && !pt.luminairePowerW) return undefined;
  if (pt.luminairePhase && pt.luminairePowerW) {
    const armShort = (pt.luminaireArm ?? '').toLowerCase().includes('long')
      ? 'L'
      : 'C';
    return `${pt.luminairePowerW}${armShort}-${pt.luminairePhase}`;
  }
  return pt.luminairePowerW
    ? `LED ${pt.luminairePowerW}W`
    : pt.luminaireType || 'IP';
}

/**
 * Formats Transformer identification according to official CEMIG ND-3.1 standard:
 * - With transformer number (e.g. `419305`, 75kVA):
 *   - Existente: `419305-75` (or `P-419305-75` if Particular)
 *   - A Instalar (`IMPLANTAR`): `(419305-75)` (or `(P-419305-75)`)
 * - Without transformer number:
 *   - Existente: `75kVA` (or `P-75kVA`)
 *   - A Instalar (`IMPLANTAR`): `(75kVA)` (or `(P-75kVA)`)
 */
export function formatCemigTransformerLabel(pt: SurveyPoint): string | undefined {
  const num = pt.transformerNumber?.trim() || '';
  const kva = pt.transformerKva;
  const ownershipPrefix = pt.transformerOwnership === 'PARTICULAR' ? 'P-' : '';

  if (num && kva) {
    const base = `${ownershipPrefix}${num}-${kva}`;
    return pt.status === 'IMPLANTAR' ? `(${base})` : base;
  }

  if (pt.transformerCode && pt.transformerCode.trim() && !num) {
    return pt.transformerCode.trim();
  }

  if (!kva && !num) return undefined;

  if (kva) {
    const base = `${ownershipPrefix}${kva}kVA`;
    return pt.status === 'IMPLANTAR' ? `(${base})` : base;
  }

  const base = `${ownershipPrefix}${num}`;
  return pt.status === 'IMPLANTAR' ? `(${base})` : base;
}

/**
 * Determines whether a pole requires network dead-end arrows (Encabeçamento)
 * automatically from CEMIG structures (`CE4`, `SI4`, `CE2`, `CE3`, `N4`, `M4`)
 * or explicit manual flag `hasDeadEndArrows`.
 */
export function isDeadEndStructure(
  pt: Pick<SurveyPoint, 'structureMt' | 'structureBt' | 'structureConfig' | 'hasDeadEndArrows'>,
): boolean {
  if (pt.hasDeadEndArrows === true) return true;
  if (pt.structureConfig === 'ENCABECADA') return true;
  const combined = `${pt.structureMt ?? ''} ${pt.structureBt ?? ''}`.toUpperCase();
  return /\b(CE2|CE3|CE4|SI4|SI-4|N4|M4|B4)\b/.test(combined);
}

/**
 * Formats Transformer label in CEMIG ND-3.1 pattern (delegates to formatCemigTransformerLabel).
 */
export function formatRemoTransformerTag(pt: SurveyPoint): string | undefined {
  return formatCemigTransformerLabel(pt);
}

/**
 * Formats Switch label in Remo/CEMIG pattern: e.g. `100A-10kA-3H`
 */
export function formatRemoSwitchTag(pt: SurveyPoint): string | undefined {
  if (pt.switchRating && pt.switchRating.trim()) {
    return pt.switchRating.trim();
  }
  if (!pt.switchType) return undefined;
  if (pt.switchType === 'CHAVE_FUSIVEL') return '100A-10kA-3H';
  if (pt.switchType === 'CHAVE_CAMARA_EXTINCAO') return 'CF-CE';
  return 'CH-FACA';
}

/**
 * Formats resultant effort in Portuguese decimal comma format:
 * e.g. `130daN`, `171,5daN`, `292,6daN`
 */
export function formatRemoEffortTag(daN?: number): string | undefined {
  if (daN == null || !Number.isFinite(daN) || daN <= 0) return undefined;
  const formatted = Number.isInteger(daN)
    ? String(daN)
    : daN.toFixed(1).replace('.', ',');
  return `${formatted}daN`;
}

/**
 * Formats two-digit projected pole sequence balloon (`01`, `02`, `04`...)
 */
export function formatPoleNumberBalloon(sequenceNumber: number): string {
  const n = Math.max(1, Math.round(sequenceNumber || 1));
  return String(n).padStart(2, '0');
}

export function resolveRemovalAnnotation(pt: SurveyPoint): string {
  if (pt.removalReason && pt.removalReason.trim()) {
    return pt.removalReason.trim();
  }
  if (pt.physicalCondition && pt.physicalCondition !== 'BOM_ESTADO') {
    const condMap: Record<string, string> = {
      DETERIORADO: 'Poste retirado deteriorado',
      COM_TRINCAS: 'Poste retirado com trincas',
      TOPO_TRINCADO: 'Poste retirado topo trincado',
      FLETIDO_INCLINADO: 'Poste retirado fletido/inclinado',
    };
    return condMap[pt.physicalCondition] ?? 'Poste a retirar';
  }
  return 'Poste a retirar';
}

/**
 * Collects unique IP luminaire tags present in the project for automatic Legend block.
 */
export function collectProjectLuminaireLegend(
  points: SurveyPoint[],
): Array<{ code: string; count: number; description: string }> {
  const counts = new Map<string, { count: number; description: string }>();
  for (const pt of points) {
    const tag = formatRemoLuminaireTag(pt);
    if (!tag) continue;
    const prev = counts.get(tag);
    const desc = [pt.luminaireModel || 'Luminária IP', pt.luminaireArm]
      .filter(Boolean)
      .join(' • ');
    if (prev) {
      prev.count += 1;
    } else {
      counts.set(tag, { count: 1, description: desc });
    }
  }
  return Array.from(counts.entries()).map(([code, val]) => ({
    code,
    count: val.count,
    description: val.description,
  }));
}

export interface RoadClearanceRow {
  pointId: string;
  idAndStatus: string;
  utmCoords: string;
  poleAndStructure: string;
  curbOffsetAndAlignment: string;
  networkAndSpans: string;
  equipmentIpAndNotes: string;
}

/**
 * Replicates every collected pole in the project into the 6-column
 * Road Clearance & Characterization table (Remo / CEMIG technical standard).
 */
export function buildRoadClearanceRows(
  _project: Project,
  points: SurveyPoint[],
  spans: NetworkSpan[],
): RoadClearanceRow[] {
  const sorted = [...points].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  const pointMap = new Map(sorted.map((p) => [p.id, p]));

  return sorted.map((pt) => {
    const idAndStatus = `${pt.code} (${pt.status})`;

    const utmCoords = `X=${pt.easting.toFixed(2)}\nY=${pt.northing.toFixed(2)}`;

    const struct = [pt.structureMt, pt.structureBt].filter(Boolean).join('/');
    const poleSpec = formatRemoPoleSpec(pt);
    const poleAndStructure = [
      poleSpec,
      struct || undefined,
      pt.structureConfig === 'ENCABECADA'
        ? 'Encab.'
        : pt.structureConfig === 'PASSANTE'
          ? 'Pass.'
          : undefined,
    ]
      .filter(Boolean)
      .join(' • ');

    let alignmentLabel = 'Alinhado ao Meio-Fio';
    if (pt.curbAlignment === 'SEM_MEIO_FIO') {
      alignmentLabel = 'Sem Meio-Fio Definido';
    } else if (pt.curbAlignment === 'FORA_ALINHAMENTO') {
      const dist = pt.curbOffsetM ?? pt.roadAxisOffsetM;
      alignmentLabel = dist
        ? `Fora do Alinhamento — Mover ${dist}m${pt.curbCorrectionDirection ? ` (${pt.curbCorrectionDirection})` : ''}`
        : 'Fora do Alinhamento';
    }
    const offsetValue =
      pt.roadAxisOffsetM != null
        ? `${pt.roadAxisOffsetM.toFixed(2)} m`
        : pt.curbOffsetM != null
          ? `${pt.curbOffsetM.toFixed(2)} m`
          : '—';
    const curbOffsetAndAlignment = `${offsetValue}\n${alignmentLabel}`;

    const connectedSpans = spans.filter(
      (s) => s.fromPointId === pt.id || s.toPointId === pt.id,
    );
    const networkAndSpans =
      connectedSpans.length > 0
        ? connectedSpans
            .map((sp) => {
              const otherId =
                sp.fromPointId === pt.id ? sp.toPointId : sp.fromPointId;
              const otherCode = pointMap.get(otherId)?.code ?? otherId;
              const { mt, bt } = resolveSpanCables(sp);
              const cableStr = [mt, bt].filter(Boolean).join(' / ') || sp.cableType;
              return `${otherCode}: VR=${sp.lengthM.toFixed(1)}m (${cableStr})`;
            })
            .join('\n')
        : 'Sem vão conectado';

    const lumTag = formatRemoLuminaireTag(pt);
    const trafoTag = formatRemoTransformerTag(pt);
    const swTag = formatRemoSwitchTag(pt);
    const effTag = formatRemoEffortTag(pt.resultantEffortDaN);
    const obsParts = [
      lumTag ? `IP: ${lumTag}` : undefined,
      trafoTag ? `Trafo ${trafoTag}` : undefined,
      swTag ? `Chave ${swTag}` : undefined,
      pt.hasSurgeArrester ? 'PR-MT' : undefined,
      pt.hasSurgeArresterBt ? 'PR-BT' : undefined,
      pt.grounding ? 'Aterramento' : undefined,
      pt.hasBtSectioning ? 'Secc.BT' : undefined,
      effTag ? `Esf. ${effTag}` : undefined,
      pt.physicalCondition && pt.physicalCondition !== 'BOM_ESTADO'
        ? pt.physicalCondition.replace(/_/g, ' ')
        : undefined,
      pt.status === 'RETIRAR' ? resolveRemovalAnnotation(pt) : undefined,
      pt.notes ? pt.notes : undefined,
    ].filter(Boolean);

    return {
      pointId: pt.id,
      idAndStatus,
      utmCoords,
      poleAndStructure,
      curbOffsetAndAlignment,
      networkAndSpans,
      equipmentIpAndNotes: obsParts.join(' • ') || '—',
    };
  });
}

/**
 * Formats curb alignment / road offset tag for draggable Croqui & DXF callouts:
 * e.g. `Fora do alinhamento — Recuar 0,80m`, `Afastamento meio-fio: 1,50m`, `Sem meio-fio`.
 */
export function formatPoleCurbClearanceTag(
  pt: SurveyPoint,
): { text: string; isAlert: boolean } | null {
  const fmtNum = (v: number) => v.toFixed(2).replace('.', ',');
  if (pt.curbAlignment === 'FORA_ALINHAMENTO') {
    const dir = pt.curbCorrectionDirection?.trim() || 'Mover';
    const dist =
      pt.curbOffsetM && pt.curbOffsetM > 0
        ? ` ${fmtNum(pt.curbOffsetM)}m`
        : pt.roadAxisOffsetM && pt.roadAxisOffsetM > 0
          ? ` ${fmtNum(pt.roadAxisOffsetM)}m`
          : '';
    return {
      text: `Fora do alinhamento — ${dir}${dist}`.trim(),
      isAlert: true,
    };
  }
  if (typeof pt.roadAxisOffsetM === 'number' && pt.roadAxisOffsetM > 0) {
    return {
      text: `Afastamento meio-fio: ${fmtNum(pt.roadAxisOffsetM)}m`,
      isAlert: false,
    };
  }
  if (pt.curbAlignment === 'SEM_MEIO_FIO') {
    return {
      text: 'Sem meio-fio',
      isAlert: false,
    };
  }
  if (typeof pt.curbOffsetM === 'number' && pt.curbOffsetM > 0) {
    return {
      text: `Afastamento meio-fio: ${fmtNum(pt.curbOffsetM)}m`,
      isAlert: false,
    };
  }
  return null;
}
