import type {
  CrossarmCondition,
  CurbAlignment,
  IpInterventionType,
  IpSupportType,
  LuminaireArmSize,
  NetworkSpan,
  NetworkType,
  PavementCutType,
  PolePhysicalCondition,
  PoleStatus,
  PoleType,
  SpanLabelMode,
  SpanTracePreset,
  StructureConfig,
  SurveyPoint,
} from '../types/models';

export interface PoleReplicationTemplate {
  sourceCode: string;
  status: PoleStatus;
  poleType: PoleType;
  poleHeightM?: number;
  poleLoadDaN?: number | null;
  heightLoadLegible?: boolean;
  steelPoleBase?: 'ENGASTADA' | 'FLANGEADA' | 'NAO_SE_APLICA';
  ornamentalModel?: string;
  structureMt?: string;
  structureMtSecondary?: string;
  structureBt?: string;
  structureBtSecondary?: string;
  structureConfig?: StructureConfig;
  hasDeadEndArrows?: boolean;
  ipSupportType?: IpSupportType;
  luminaireType?: string;
  luminaireModel?: string;
  luminairePowerW?: number;
  luminaireArm?: string;
  luminaireArmSize?: LuminaireArmSize;
  luminaireStatus?: PoleStatus;
  ipInterventionType?: IpInterventionType;
  luminaireNewType?: string;
  luminaireNewModel?: string;
  luminaireNewPowerW?: number;
  luminaireNewArm?: string;
  luminaireNewArmSize?: LuminaireArmSize;
  luminaireNewCode?: string;
  ipLuminaireQty?: number;
  physicalCondition?: PolePhysicalCondition;
  crossarmCondition?: CrossarmCondition;
  curbAlignment?: CurbAlignment;
}

/**
 * Extrai um gabarito técnico completo do último poste cadastrado para replicação
 * rápida no próximo poste, sem copiar coordenadas, fotos ou ID/sequencial.
 */
export function extractPoleReplicationTemplate(
  pt: SurveyPoint,
): PoleReplicationTemplate {
  return {
    sourceCode: pt.code,
    status: pt.status,
    poleType: pt.poleType,
    poleHeightM: pt.poleHeightM,
    poleLoadDaN: pt.poleLoadDaN,
    heightLoadLegible: pt.heightLoadLegible,
    steelPoleBase: pt.steelPoleBase,
    ornamentalModel: pt.ornamentalModel,
    structureMt: pt.structureMt,
    structureMtSecondary: pt.structureMtSecondary,
    structureBt: pt.structureBt,
    structureBtSecondary: pt.structureBtSecondary,
    structureConfig: pt.structureConfig,
    hasDeadEndArrows: pt.hasDeadEndArrows,
    ipSupportType: pt.ipSupportType,
    luminaireType: pt.luminaireType,
    luminaireModel: pt.luminaireModel,
    luminairePowerW: pt.luminairePowerW,
    luminaireArm: pt.luminaireArm,
    luminaireArmSize: pt.luminaireArmSize,
    luminaireStatus: pt.luminaireStatus,
    ipInterventionType: pt.ipInterventionType,
    luminaireNewType: pt.luminaireNewType,
    luminaireNewModel: pt.luminaireNewModel,
    luminaireNewPowerW: pt.luminaireNewPowerW,
    luminaireNewArm: pt.luminaireNewArm,
    luminaireNewArmSize: pt.luminaireNewArmSize,
    luminaireNewCode: pt.luminaireNewCode,
    ipLuminaireQty: pt.ipLuminaireQty,
    physicalCondition: pt.physicalCondition,
    crossarmCondition: pt.crossarmCondition,
    curbAlignment: pt.curbAlignment,
  };
}

export interface SpanReplicationTemplate {
  networkType: NetworkType;
  status: PoleStatus;
  spanStyle?: SpanTracePreset;
  labelMode?: SpanLabelMode;
  cableMt?: string;
  cableBt?: string;
  cableType: string;
  btTopology?: 'MULTIPLEXADA' | 'CONVENCIONAL';
  installationType?: 'AEREO' | 'SUBTERRANEO';
  pavementCutType?: PavementCutType;
  neutralHeightM?: number;
  lowestCableHeightM?: number;
}

/**
 * Extrai as especificações técnicas do último vão lançado para replicação rápida
 * no próximo trecho de rede.
 */
export function extractSpanReplicationTemplate(
  sp: NetworkSpan,
): SpanReplicationTemplate {
  return {
    networkType: sp.networkType,
    status: sp.status,
    spanStyle: sp.spanStyle,
    labelMode: sp.labelMode,
    cableMt: sp.cableMt,
    cableBt: sp.cableBt,
    cableType: sp.cableType,
    btTopology: sp.btTopology,
    installationType: sp.installationType,
    pavementCutType: sp.pavementCutType,
    neutralHeightM: sp.neutralHeightM,
    lowestCableHeightM: sp.lowestCableHeightM,
  };
}

/** Formata o código sequencial padrão de ponto (`PT-001`, `PT-002`, ...). */
export function buildNextCodeFromSequence(nextSequenceNumber: number): string {
  const safeSeq = Math.max(1, Math.round(nextSequenceNumber || 1));
  return `PT-${String(safeSeq).padStart(3, '0')}`;
}

/**
 * Extrai o inteiro positivo ao final do código do ponto (ex.: `PT-012` -> `12`, `P5` -> `5`, `12` -> `12`).
 */
export function parsePointCodeNumber(code?: string | null): number | null {
  if (!code) return null;
  const match = /(\d+)\s*$/.exec(code.trim());
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : null;
}

/**
 * Busca o menor número inteiro positivo disponível (1, 2, 3...) que ainda não
 * esteja em uso na lista atual de pontos do projeto, preenchendo lacunas após exclusões.
 */
export function findNextAvailablePointSequence(
  points: ReadonlyArray<Pick<SurveyPoint, 'sequenceNumber' | 'code'>>,
): number {
  const usedNumbers = new Set<number>();
  for (const pt of points) {
    if (
      typeof pt.sequenceNumber === 'number' &&
      Number.isInteger(pt.sequenceNumber) &&
      pt.sequenceNumber >= 1
    ) {
      usedNumbers.add(pt.sequenceNumber);
    }
    const codeNum = parsePointCodeNumber(pt.code);
    if (codeNum !== null) {
      usedNumbers.add(codeNum);
    }
  }
  let candidate = 1;
  while (usedNumbers.has(candidate)) {
    candidate += 1;
  }
  return candidate;
}

export interface ResolvedSpanEndpoint {
  easting: number;
  northing: number;
  lat: number;
  lng: number;
  point?: SurveyPoint;
}

export interface ResolvedSpanEndpoints {
  start: ResolvedSpanEndpoint;
  end: ResolvedSpanEndpoint;
  isOpenStart: boolean;
  isOpenEnd: boolean;
}

/**
 * Resolve as extremidades de um vão suportando tanto vãos clássicos entre dois postes
 * (`fromPointId` / `toPointId`) quanto trechos em ponta aberta (`startCoord` / `endCoord`).
 */
export function resolveSpanEndpoints(
  span: Pick<
    NetworkSpan,
    'fromPointId' | 'toPointId' | 'startCoord' | 'endCoord' | 'isOpenEnded'
  >,
  pointMap: Map<string, SurveyPoint>,
): ResolvedSpanEndpoints | null {
  const pFrom = span.fromPointId ? pointMap.get(span.fromPointId) : undefined;
  const pTo = span.toPointId ? pointMap.get(span.toPointId) : undefined;

  const start: ResolvedSpanEndpoint | null = pFrom
    ? {
        easting: pFrom.easting,
        northing: pFrom.northing,
        lat: pFrom.lat,
        lng: pFrom.lng,
        point: pFrom,
      }
    : span.startCoord
      ? {
          easting: span.startCoord.easting,
          northing: span.startCoord.northing,
          lat: span.startCoord.lat,
          lng: span.startCoord.lng,
        }
      : null;

  const end: ResolvedSpanEndpoint | null = pTo
    ? {
        easting: pTo.easting,
        northing: pTo.northing,
        lat: pTo.lat,
        lng: pTo.lng,
        point: pTo,
      }
    : span.endCoord
      ? {
          easting: span.endCoord.easting,
          northing: span.endCoord.northing,
          lat: span.endCoord.lat,
          lng: span.endCoord.lng,
        }
      : null;

  if (!start || !end) return null;

  return {
    start,
    end,
    isOpenStart: !pFrom,
    isOpenEnd: !pTo || Boolean(span.isOpenEnded && !pTo),
  };
}
