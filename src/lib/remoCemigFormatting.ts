import type {
  CounterPoleTieType,
  GuyingAnchor,
  IpInterventionType,
  LuminaireArmSize,
  NetworkSpan,
  PoleStatus,
  Project,
  SurveyPoint,
} from '../types/models';
import { formatCableForReport, resolveSpanCables } from './spanCables';

export const HAVOC_CEMIG_HEADER_TITLE =
  'CROQUI GEORREFERENCIADO — PADRÃO TÉCNICO DE ENGENHARIA (ND-2.1 / ND-2.2 / ND-2.7 / ND-2.9 / ND-3.1 / ND-3.2 / ND-5.1 / ND-5.2)';

export const HAVOC_AUTHORSHIP_FOOTER = '';

export const NO_STRUCTURE_VALUE = 'NAO_EXISTE';
export const NO_STRUCTURE_LABEL = 'Não existe estrutura';

export function isNoStructureValue(raw?: string): boolean {
  if (!raw) return true;
  const norm = raw
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return (
    !norm ||
    norm === '-' ||
    norm === '—' ||
    norm === 'NAO_EXISTE' ||
    norm === 'NAO EXISTE' ||
    norm === 'NAO EXISTE ESTRUTURA' ||
    norm === 'SEM ESTRUTURA' ||
    norm === 'NENHUMA' ||
    norm === 'NULL' ||
    norm === 'UNDEFINED'
  );
}

/**
 * Divide uma string de estrutura composta (`CE3 + CE4`, `SI-1 / SI-3`, `S1, S3`)
 * sem quebrar o hífen interno de códigos como `SI-1`..`SI-4` ou `BECO-ANCORAGEM`.
 */
export function splitStructureCodes(raw?: string): string[] {
  if (isNoStructureValue(raw)) return [];
  return raw!
    .split(/[+/,;]+/)
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && !isNoStructureValue(s));
}

export function getPointMtStructures(
  pt: Pick<SurveyPoint, 'structureMt' | 'structureMtSecondary'>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const code of [
    ...splitStructureCodes(pt.structureMt),
    ...splitStructureCodes(pt.structureMtSecondary),
  ]) {
    const key = code.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(code);
    }
  }
  return out;
}

export function getPointBtStructures(
  pt: Pick<SurveyPoint, 'structureBt' | 'structureBtSecondary'>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const code of [
    ...splitStructureCodes(pt.structureBt),
    ...splitStructureCodes(pt.structureBtSecondary),
  ]) {
    const key = code.toUpperCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(code);
    }
  }
  return out;
}

/**
 * Formata múltiplas estruturas no padrão CEMIG de croqui:
 * - Sem hífen interno (ex.: `['CE3', 'CE4']` -> `'CE3-CE4'`, `['S1', 'S3']` -> `'S1-S3'`)
 * - Com hífen interno (ex.: `['SI-1', 'SI-3']` -> `'SI-1+SI-3'`)
 */
export function formatStructureCodeGroup(codes: string[]): string {
  if (codes.length === 0) return '';
  if (codes.length === 1) return codes[0];
  const hasInternalDash = codes.some((c) => c.includes('-'));
  return codes.join(hasInternalDash ? '+' : '-');
}

export function formatPointMtStructureLabel(
  pt: Pick<SurveyPoint, 'structureMt' | 'structureMtSecondary'>,
): string {
  return formatStructureCodeGroup(getPointMtStructures(pt));
}

export function formatPointBtStructureLabel(
  pt: Pick<SurveyPoint, 'structureBt' | 'structureBtSecondary'>,
): string {
  return formatStructureCodeGroup(getPointBtStructures(pt));
}

export function formatCombinedPoleStructures(
  pt: Pick<
    SurveyPoint,
    'structureMt' | 'structureMtSecondary' | 'structureBt' | 'structureBtSecondary'
  >,
): string {
  return [formatPointMtStructureLabel(pt), formatPointBtStructureLabel(pt)]
    .filter(Boolean)
    .join(' ');
}

/**
 * Formats height/load/type into CEMIG board shorthand cleanly:
 * - Steel/Ornamental/QM/CP without daN -> `Aço 8m`, `Ornamental 4m`, `QM/CM`, `CP`
 * - Concrete with daN -> `11-300DT`, `10-150L`, `10-300`
 * - Concrete without daN -> `11m DT`, `11m` (never `11m-`, `undefined` or `0 daN`)
 */
export function formatRemoPoleSpec(pt: SurveyPoint): string {
  if (pt.poleType === 'PONTO_TOPOGRAFICO') {
    return '';
  }

  const hasHeight =
    typeof pt.poleHeightM === 'number' &&
    Number.isFinite(pt.poleHeightM) &&
    pt.poleHeightM > 0;
  const h = hasHeight ? pt.poleHeightM : undefined;
  const hasLoad =
    typeof pt.poleLoadDaN === 'number' &&
    Number.isFinite(pt.poleLoadDaN) &&
    pt.poleLoadDaN > 0;

  if (pt.poleType === 'NAO_DEFINIDO') {
    if (hasHeight && hasLoad) return `${h}-${pt.poleLoadDaN}`;
    if (hasHeight) return `${h}m`;
    return '';
  }

  if (pt.poleType === 'ACO') {
    const hTxt = h ? `${h}m` : '';
    return hasLoad ? `Aço ${hTxt} ${pt.poleLoadDaN}daN`.trim() : `Aço ${hTxt}`.trim();
  }
  if (pt.poleType === 'ORNAMENTAL') {
    const hTxt = h ? `${h}m` : '';
    return hasLoad
      ? `Ornamental ${hTxt} ${pt.poleLoadDaN}daN`.trim()
      : `Ornamental ${hTxt}`.trim();
  }
  if (pt.poleType === 'PADRAO_ENTRADA') {
    return h ? `QM/CM ${h}m` : 'QM/CM';
  }
  if (pt.poleType === 'CAIXA_PASSAGEM') {
    return 'CP';
  }

  const suffix =
    pt.poleType === 'DUPLO_T'
      ? 'DT'
      : pt.poleType === 'MADEIRA'
        ? 'L'
        : pt.poleType === 'METALICO'
          ? 'P'
          : '';
  if (!hasHeight && !hasLoad) {
    return suffix;
  }
  const effH = h ?? 11;
  if (hasLoad) {
    return `${effH}-${pt.poleLoadDaN}${suffix}`;
  }
  return suffix ? `${effH}m ${suffix}` : `${effH}m`;
}

export const LUMINAIRE_ARM_OPTIONS: Array<{
  value: LuminaireArmSize;
  shortLabel: string;
  fullLabel: string;
  tagCode: string;
}> = [
  { value: 'C', shortLabel: 'Curto (C)', fullLabel: 'Braço Curto (C)', tagCode: 'C' },
  { value: 'M', shortLabel: 'Médio (M)', fullLabel: 'Braço Médio (M)', tagCode: 'M' },
  { value: 'L', shortLabel: 'Longo (L)', fullLabel: 'Braço Longo (L)', tagCode: 'L' },
  { value: 'S1', shortLabel: 'Suporte S1', fullLabel: 'Suporte S1', tagCode: 'S1' },
  { value: 'S2', shortLabel: 'Suporte S2', fullLabel: 'Suporte S2', tagCode: 'S2' },
  { value: 'S3', shortLabel: 'Suporte S3', fullLabel: 'Suporte S3', tagCode: 'S3' },
  { value: 'S4', shortLabel: 'Suporte S4', fullLabel: 'Suporte S4', tagCode: 'S4' },
  { value: 'CHICOTE', shortLabel: 'Chicote', fullLabel: 'Chicote', tagCode: 'CHICOTE' },
];

export function formatLuminaireArmFullLabel(code: LuminaireArmSize): string {
  return (
    LUMINAIRE_ARM_OPTIONS.find((o) => o.value === code)?.fullLabel ??
    'Braço Curto (C)'
  );
}

/**
 * Resolves the clean IP luminaire arm / support code (`C`, `M`, `L`, `S1`..`S4`, `CHICOTE`):
 * - `C`: Braço Curto
 * - `M`: Braço Médio
 * - `L`: Braço Longo
 * - `S1`..`S4`: Suportes S1..S4
 * - `CHICOTE`: Chicote
 */
export function resolveLuminaireArmCode(
  pt: Pick<SurveyPoint, 'luminaireArmSize' | 'luminaireArm' | 'luminaireCode'>,
): LuminaireArmSize {
  const rawSize =
    typeof pt.luminaireArmSize === 'string'
      ? pt.luminaireArmSize.trim().toUpperCase()
      : '';
  if (
    rawSize === 'C' ||
    rawSize === 'M' ||
    rawSize === 'L' ||
    rawSize === 'S1' ||
    rawSize === 'S2' ||
    rawSize === 'S3' ||
    rawSize === 'S4' ||
    rawSize === 'CHICOTE'
  ) {
    return rawSize as LuminaireArmSize;
  }
  const armText = (pt.luminaireArm ?? '').trim().toLowerCase();
  if (armText.includes('chicote')) return 'CHICOTE';
  if (/\bs4\b/.test(armText)) return 'S4';
  if (/\bs3\b/.test(armText)) return 'S3';
  if (/\bs2\b/.test(armText)) return 'S2';
  if (/\bs1\b/.test(armText)) return 'S1';
  if (armText.includes('long') || armText === 'l' || /\(\s*l\s*\)/.test(armText)) {
    return 'L';
  }
  if (armText.includes('méd') || armText.includes('med') || armText === 'm' || /\(\s*m\s*\)/.test(armText)) {
    return 'M';
  }
  if (armText.includes('curt') || armText === 'c' || /\(\s*c\s*\)/.test(armText)) {
    return 'C';
  }
  const rawCode = (pt.luminaireCode ?? '').toUpperCase();
  if (/\bCHICOTE\b/.test(rawCode)) return 'CHICOTE';
  if (/\bS4\b/.test(rawCode)) return 'S4';
  if (/\bS3\b/.test(rawCode)) return 'S3';
  if (/\bS2\b/.test(rawCode)) return 'S2';
  if (/\bS1\b/.test(rawCode)) return 'S1';
  if (/\d+\s*W?\s*L\b/.test(rawCode)) return 'L';
  if (/\d+\s*W?\s*M\b/.test(rawCode)) return 'M';
  return 'C';
}

/**
 * Formats Public Lighting luminaire into clean balloon label without vector luminaire drawing:
 * e.g. `150W C`, `100W M`, `250W L`.
 */
export function formatCleanLuminaireBalloon(
  pt: Pick<
    SurveyPoint,
    'luminaireCode' | 'luminairePowerW' | 'luminaireType' | 'luminaireArm' | 'luminaireArmSize'
  >,
): string | undefined {
  const powerMatch = (pt.luminaireType || pt.luminaireCode || '').match(/(\d{2,4})\s*W?/i);
  const powerW =
    pt.luminairePowerW && pt.luminairePowerW > 0
      ? Math.round(pt.luminairePowerW)
      : powerMatch
        ? Number(powerMatch[1])
        : undefined;

  if (!powerW && !pt.luminaireType?.trim() && !pt.luminaireCode?.trim()) {
    return undefined;
  }

  const armCode = resolveLuminaireArmCode(pt);
  if (powerW && Number.isFinite(powerW)) {
    return `${powerW}W ${armCode}`;
  }
  const cleanType = (pt.luminaireCode || pt.luminaireType || 'IP').trim();
  return `${cleanType} ${armCode}`;
}

/**
 * Formats Public Lighting luminaire label (delegates to clean CEMIG balloon format `150W C`).
 */
export function formatRemoLuminaireTag(pt: SurveyPoint): string | undefined {
  return formatCleanLuminaireBalloon(pt);
}

/**
 * Controla a exibição do balão/etiqueta de IP no CroquiCanvas e no PDF do Croqui:
 * tanto luminárias EXISTENTE quanto NOVA (`IMPLANTAR`) são exibidas de forma limpa.
 */
export function shouldShowLuminaireBalloonOnCroqui(
  pt: Pick<
    SurveyPoint,
    | 'status'
    | 'luminaireStatus'
    | 'luminaireCode'
    | 'luminairePowerW'
    | 'luminaireType'
    | 'luminaireArm'
    | 'luminaireArmSize'
  >,
): boolean {
  return Boolean(formatCleanLuminaireBalloon(pt));
}

/**
 * Formata a etiqueta limpa de IP para o CroquiCanvas e PDFs do Croqui diferenciando
 * claramente luminária EXISTENTE (`IP EX: 150W C`) de luminária NOVA (`IP NOVA: 150W C`).
 */
export function formatCroquiLuminaireTag(
  pt: Pick<
    SurveyPoint,
    | 'status'
    | 'luminaireStatus'
    | 'luminaireCode'
    | 'luminairePowerW'
    | 'luminaireType'
    | 'luminaireArm'
    | 'luminaireArmSize'
  >,
): { text: string; status: PoleStatus } | undefined {
  const base = formatCleanLuminaireBalloon(pt);
  if (!base) return undefined;
  const effStatus: PoleStatus = pt.luminaireStatus ?? pt.status;
  const prefix =
    effStatus === 'IMPLANTAR'
      ? 'IP NOVA: '
      : effStatus === 'EXISTENTE'
        ? 'IP EX: '
        : effStatus === 'RETIRAR'
          ? 'IP RET: '
          : 'IP DESL: ';
  return { text: `${prefix}${base}`, status: effStatus };
}

export interface CroquiIpInterventionRenderSpec {
  mode: Exclude<IpInterventionType, 'MANTER'>;
  retirarText: string;
  instalarText: string;
}

function formatCompactLuminaireLabel(
  luminaireType?: string,
  luminairePowerW?: number,
  luminaireCode?: string,
): string {
  const cleanType = (luminaireType ?? '').trim();
  if (cleanType) return cleanType;
  if (luminairePowerW && luminairePowerW > 0) return `${Math.round(luminairePowerW)}W`;
  const cleanCode = (luminaireCode ?? '').trim();
  if (cleanCode) return cleanCode;
  return 'IP';
}

/**
 * Formata etiquetas duplas (verde retirar / vermelho instalar) para intervenções de troca
 * de Iluminação Pública (IP) no Croqui. Retorna `null` para `MANTER` ou indefinido.
 */
export function formatCroquiIpInterventionTags(
  pt: Pick<
    SurveyPoint,
    | 'ipInterventionType'
    | 'luminaireType'
    | 'luminairePowerW'
    | 'luminaireCode'
    | 'luminaireArm'
    | 'luminaireArmSize'
    | 'luminaireNewType'
    | 'luminaireNewPowerW'
    | 'luminaireNewCode'
    | 'luminaireNewArm'
    | 'luminaireNewArmSize'
  >,
): CroquiIpInterventionRenderSpec | null {
  const mode = pt.ipInterventionType;
  if (!mode || mode === 'MANTER') return null;

  const existLum = formatCompactLuminaireLabel(
    pt.luminaireType,
    pt.luminairePowerW,
    pt.luminaireCode,
  );
  const newLum = formatCompactLuminaireLabel(
    pt.luminaireNewType,
    pt.luminaireNewPowerW,
    pt.luminaireNewCode,
  );
  const existArm = resolveLuminaireArmCode({
    luminaireArmSize: pt.luminaireArmSize,
    luminaireArm: pt.luminaireArm,
    luminaireCode: pt.luminaireCode,
  });
  const newArm =
    pt.luminaireNewArmSize ??
    resolveLuminaireArmCode({
      luminaireArmSize: undefined,
      luminaireArm: pt.luminaireNewArm,
      luminaireCode: pt.luminaireNewCode,
    });

  if (mode === 'TROCA_LUMINARIA') {
    return {
      mode,
      retirarText: `RET LUM: ${existLum}`,
      instalarText: `INST LUM: ${newLum}`,
    };
  }
  if (mode === 'TROCA_BRACO') {
    return {
      mode,
      retirarText: `RET BRAÇO: ${existArm}`,
      instalarText: `INST BRAÇO: ${newArm}`,
    };
  }
  return {
    mode,
    retirarText: `RET IP: ${existLum} ${existArm}`,
    instalarText: `INST IP: ${newLum} ${newArm}`,
  };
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
 * automatically from CEMIG structures (`CE2`, `CE3`, `CE4`, `CEN3`, `CEN4`, `SI4`,
 * `N4`, `M4`, `U3`, `U4`, `B4`, `BECO-ANCORAGEM`) or explicit manual flag `hasDeadEndArrows`.
 */
export function isDeadEndStructure(
  pt: Pick<
    SurveyPoint,
    | 'structureMt'
    | 'structureMtSecondary'
    | 'structureBt'
    | 'structureBtSecondary'
    | 'structureConfig'
    | 'hasDeadEndArrows'
  >,
): boolean {
  if (pt.hasDeadEndArrows === true) return true;
  if (pt.structureConfig === 'ENCABECADA') return true;
  const combined = [...getPointMtStructures(pt), ...getPointBtStructures(pt)]
    .join(' ')
    .toUpperCase();
  return /\b(CE2|CE3|CE4|CEN3|CEN4|SI3|SI-3|SI4|SI-4|S3|S4|N4|M4|U3|U4|B4|BECO-ANCORAGEM)\b/.test(
    combined,
  );
}

export function formatCounterPoleTieLabel(tieType?: CounterPoleTieType): string {
  switch (tieType) {
    case 'POSTE_A_POSTE':
      return 'POSTE A POSTE';
    case 'CRUZETA_A_CRUZETA':
      return 'CRUZETA A CRUZETA';
    case 'CRUZETA_A_POSTE':
    default:
      return 'CRUZETA A POSTE';
  }
}

export function resolvePointGuyingAnchors(
  pt: Pick<SurveyPoint, 'guyingAnchors' | 'guyWire' | 'guyWireType' | 'guyWireAzimuthDeg'>,
): GuyingAnchor[] {
  if (Array.isArray(pt.guyingAnchors) && pt.guyingAnchors.length > 0) {
    return pt.guyingAnchors;
  }
  if (pt.guyWireType || (pt.guyWire && pt.guyWire.trim())) {
    const text = (pt.guyWire ?? '').toLowerCase();
    const inferredType =
      pt.guyWireType ??
      (text.includes('subsolo') || text.includes('passeio')
        ? 'SUBSOLO_PASSEIO'
        : 'ANCORA_SOLO');
    return [
      {
        id: 'legacy-guy-1',
        angleDeg: pt.guyWireAzimuthDeg ?? 45,
        lengthM: 6,
        type: inferredType,
      },
    ];
  }
  return [];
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

    const struct = [formatPointMtStructureLabel(pt), formatPointBtStructureLabel(pt)]
      .filter(Boolean)
      .join('/');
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
      pt.plannedCable ? `Cabo: ${formatCableForReport(pt.plannedCable)}` : undefined,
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

export type CroquiPoleBlockLineRole =
  | 'TITLE'
  | 'SUBTITLE'
  | 'IMPLANTAR_STRUCT'
  | 'REMOVAL'
  | 'DISPLACE'
  | 'NOTE';

export interface CroquiPoleBlockLine {
  text: string;
  role: CroquiPoleBlockLineRole;
}

/**
 * Monta exatamente as mesmas linhas, ordem e conteúdo do bloco de informação do poste
 * exibido na tela do CroquiWorkspace (para reuso idêntico nos PDFs do Croqui).
 */
export function buildCroquiPoleBlockLines(
  pt: SurveyPoint,
): CroquiPoleBlockLine[] {
  const spec = formatRemoPoleSpec(pt);
  const mtLabel = formatPointMtStructureLabel(pt);
  const btLabel = formatPointBtStructureLabel(pt);
  const combinedStruct = [mtLabel, btLabel].filter(Boolean).join(' ');

  const lines: CroquiPoleBlockLine[] = [
    {
      text: spec ? `${pt.code} • ${spec}` : pt.code,
      role: 'TITLE',
    },
  ];

  if (pt.status === 'IMPLANTAR') {
    lines.push({
      text: `E=${pt.easting.toFixed(1)} N=${pt.northing.toFixed(1)}`,
      role: 'SUBTITLE',
    });
    if (combinedStruct) {
      lines.push({
        text: combinedStruct,
        role: 'IMPLANTAR_STRUCT',
      });
    }
  } else {
    if (combinedStruct) {
      lines.push({
        text: combinedStruct,
        role: 'SUBTITLE',
      });
    }
    if (pt.status === 'RETIRAR') {
      lines.push({
        text: resolveRemovalAnnotation(pt).slice(0, 22),
        role: 'REMOVAL',
      });
    }
  }

  if (pt.status === 'DESLOCAR') {
    const dispLine = `DESLOCAR${pt.displacementTargetCode ? ` → ${pt.displacementTargetCode}` : ''}${pt.displacementDistanceM ? ` (${pt.displacementDistanceM.toFixed(1).replace('.', ',')}m)` : ''}`;
    lines.push({
      text: dispLine.slice(0, 24),
      role: 'DISPLACE',
    });
  }

  const noteLine = pt.notes?.trim() ? pt.notes.trim() : '';
  if (noteLine) {
    lines.push({
      text: `Obs: ${noteLine.slice(0, 22)}`,
      role: 'NOTE',
    });
  }

  return lines;
}
