import type {
  IpSupportType,
  PoleServiceDropItem,
  RamalSide,
  ServiceDropSpec,
} from '../types/models';

export const INSPECTION_QUICK_TAGS = [
  'Poste Abalroado / Danificado',
  'Poda Necessária (Árvore na Rede)',
  'Acesso Difícil (Caminhão Munck)',
  'Aterramento Existente',
  'Cruzeta Podre / Comprometida',
  'Travessia de Rodovia / Ferrovia',
] as const;

export interface CrossingTypeSpec {
  id: string;
  label: string;
  minHeightM: number;
}

export const CROSSING_TYPES: CrossingTypeSpec[] = [
  { id: 'VIA_URBANA', label: 'Via Urbana / Rua', minHeightM: 5.5 },
  { id: 'RODOVIA', label: 'Rodovia Federal / Estadual', minHeightM: 7.0 },
  { id: 'FERROVIA', label: 'Ferrovia', minHeightM: 9.0 },
  { id: 'ENTRADA_VEICULOS', label: 'Entrada de Veículos / Garagem', minHeightM: 4.5 },
  { id: 'PEDESTRES', label: 'Passeio / Área de Pedestres', minHeightM: 3.5 },
  { id: 'CURSO_DAGUA', label: 'Córrego / Rio / Vale', minHeightM: 6.0 },
];

export const IP_SUPPORT_OPTIONS: Array<{
  value: IpSupportType;
  label: string;
  defaultQty: number;
}> = [
  { value: 'S1', label: 'Suporte S1 (1 Luminária)', defaultQty: 1 },
  { value: 'S2', label: 'Suporte S2 (2 Luminárias)', defaultQty: 2 },
  { value: 'S3', label: 'Suporte S3 (3 Luminárias)', defaultQty: 3 },
  { value: 'S4', label: 'Suporte S4 (4 Luminárias)', defaultQty: 4 },
  { value: 'CHICOTE_SIMPLES', label: 'Chicote Simples (1x)', defaultQty: 1 },
  { value: 'CHICOTE_DUPLO', label: 'Chicote Duplo (2x)', defaultQty: 2 },
  { value: 'CHICOTE_TRIPLO', label: 'Chicote Triplo (3x)', defaultQty: 3 },
];

export interface CemigStructureSpec {
  code: string;
  norm: 'ND-2.1' | 'ND-2.2' | 'ND-2.7' | 'ND-2.9' | 'ND-3.1' | 'ND-3.2';
  category: 'COMPACTA' | 'BECO' | 'RURAL' | 'URBANA' | 'BT';
  description: string;
  isDeadEnd?: boolean;
}

export const CEMIG_STRUCTURE_CATALOG: CemigStructureSpec[] = [
  // Rede Compacta / Encabeçamento (ND-2.7)
  { code: 'CE1', norm: 'ND-2.7', category: 'COMPACTA', description: 'Rede compacta tangente / passagem (Braço C)' },
  { code: 'CE2', norm: 'ND-2.7', category: 'COMPACTA', description: 'Rede compacta ângulo / encabeçamento simples', isDeadEnd: true },
  { code: 'CE3', norm: 'ND-2.7', category: 'COMPACTA', description: 'Rede compacta fim de linha / derivação', isDeadEnd: true },
  { code: 'CE4', norm: 'ND-2.7', category: 'COMPACTA', description: 'Rede compacta encabeçamento duplo', isDeadEnd: true },
  { code: 'CEN3', norm: 'ND-2.7', category: 'COMPACTA', description: 'Encabeçamento rede compacta (fim de linha / normal)', isDeadEnd: true },
  { code: 'CEN4', norm: 'ND-2.7', category: 'COMPACTA', description: 'Encabeçamento duplo rede compacta', isDeadEnd: true },
  { code: 'TE1', norm: 'ND-2.7', category: 'COMPACTA', description: 'Tangente especial espaçador losangular' },
  { code: 'TE2', norm: 'ND-2.7', category: 'COMPACTA', description: 'Ângulo especial rede compacta' },
  { code: 'BE1', norm: 'ND-2.7', category: 'COMPACTA', description: 'Beco rede compacta em afastamento' },
  { code: 'BJ', norm: 'ND-2.7', category: 'COMPACTA', description: 'Braço J / Derivação compacta' },

  // Estruturas de Afastamento / Beco (ND-2.1 / ND-2.7)
  { code: 'BECO', norm: 'ND-2.1', category: 'BECO', description: 'Estrutura de afastamento padrão BECO' },
  { code: 'B1', norm: 'ND-2.1', category: 'BECO', description: 'Beco passagem tangente (afastamento)' },
  { code: 'B2', norm: 'ND-2.1', category: 'BECO', description: 'Beco ângulo leve (afastamento)' },
  { code: 'B3', norm: 'ND-2.1', category: 'BECO', description: 'Beco fim de linha em afastamento', isDeadEnd: true },
  { code: 'B4', norm: 'ND-2.1', category: 'BECO', description: 'Beco ancoragem dupla em afastamento', isDeadEnd: true },
  { code: 'BECO-PASSAGEM', norm: 'ND-2.7', category: 'BECO', description: 'Beco passagem (espaçamento reduzido)' },
  { code: 'BECO-ANCORAGEM', norm: 'ND-2.7', category: 'BECO', description: 'Beco ancoragem / encabeçamento em afastamento', isDeadEnd: true },

  // Rede Rural Monofásica / Trifásica (ND-2.2 / ND-2.9 / ND-3.2)
  { code: 'U1', norm: 'ND-2.2', category: 'RURAL', description: 'Tangente monofásica rural (MRT/monopolar)' },
  { code: 'U2', norm: 'ND-2.2', category: 'RURAL', description: 'Ângulo monofásico rural' },
  { code: 'U3', norm: 'ND-2.2', category: 'RURAL', description: 'Fim de linha / encabeçamento monofásico rural', isDeadEnd: true },
  { code: 'U4', norm: 'ND-2.2', category: 'RURAL', description: 'Encabeçamento duplo monofásico rural', isDeadEnd: true },

  // Rede Convencional Urbana / Rural Trifásica (ND-2.1 / ND-2.2 / ND-2.9)
  { code: 'N1', norm: 'ND-2.1', category: 'URBANA', description: 'Normal tangente trifásica' },
  { code: 'N2', norm: 'ND-2.1', category: 'URBANA', description: 'Normal ângulo trifásico' },
  { code: 'N3', norm: 'ND-2.1', category: 'URBANA', description: 'Normal fim de linha / derivação', isDeadEnd: true },
  { code: 'N4', norm: 'ND-2.1', category: 'URBANA', description: 'Normal encabeçamento duplo', isDeadEnd: true },
  { code: 'M1', norm: 'ND-2.1', category: 'URBANA', description: 'Meio-beco tangente trifásica' },
  { code: 'M2', norm: 'ND-2.1', category: 'URBANA', description: 'Meio-beco ângulo trifásico' },
  { code: 'M3', norm: 'ND-2.1', category: 'URBANA', description: 'Meio-beco fim de linha', isDeadEnd: true },
  { code: 'M4', norm: 'ND-2.1', category: 'URBANA', description: 'Meio-beco encabeçamento duplo', isDeadEnd: true },

  // Baixa Tensão / Secundária (ND-2.1 / ND-3.1)
  { code: 'SI1', norm: 'ND-3.1', category: 'BT', description: 'Secundária isolada/multiplexada tangente' },
  { code: 'SI2', norm: 'ND-3.1', category: 'BT', description: 'Secundária ângulo' },
  { code: 'SI3', norm: 'ND-3.1', category: 'BT', description: 'Secundária fim de linha / derivação', isDeadEnd: true },
  { code: 'SI4', norm: 'ND-3.1', category: 'BT', description: 'Secundária encabeçamento duplo', isDeadEnd: true },
];

export function searchCemigStructures(
  query: string,
  category?: CemigStructureSpec['category'] | 'ALL',
): CemigStructureSpec[] {
  const q = query.trim().toLowerCase();
  return CEMIG_STRUCTURE_CATALOG.filter((item) => {
    if (category && category !== 'ALL' && item.category !== category) {
      return false;
    }
    if (!q) return true;
    return (
      item.code.toLowerCase().includes(q) ||
      item.norm.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q)
    );
  });
}

export interface ServiceDropPreset {
  norm: ServiceDropSpec['norm'];
  phaseType: ServiceDropSpec['phaseType'];
  label: string;
  shortTag: string;
}

export const SERVICE_DROP_PRESETS: ServiceDropPreset[] = [
  {
    norm: 'ND-5.1',
    phaseType: 'MONOFASICO',
    label: 'ND-5.1 Individual — Monofásico (1F+N)',
    shortTag: 'RAMAL ND-5.1 1F',
  },
  {
    norm: 'ND-5.1',
    phaseType: 'BIFASICO',
    label: 'ND-5.1 Individual — Bifásico (2F+N)',
    shortTag: 'RAMAL ND-5.1 2F',
  },
  {
    norm: 'ND-5.1',
    phaseType: 'TRIFASICO',
    label: 'ND-5.1 Individual — Trifásico (3F+N)',
    shortTag: 'RAMAL ND-5.1 3F',
  },
  {
    norm: 'ND-5.2',
    phaseType: 'COLETIVA_MULTIPLOS_MEDIDORES',
    label: 'ND-5.2 Coletiva — Múltiplos Medidores',
    shortTag: 'RAMAL ND-5.2 COLETIVA',
  },
];

export function formatServiceDropTag(spec?: ServiceDropSpec): string | undefined {
  if (!spec) return undefined;
  if (spec.label && spec.label.trim()) return spec.label.trim();
  const base =
    SERVICE_DROP_PRESETS.find(
      (p) => p.norm === spec.norm && p.phaseType === spec.phaseType,
    )?.shortTag ?? `RAMAL ${spec.norm}`;
  if (
    spec.phaseType === 'COLETIVA_MULTIPLOS_MEDIDORES' &&
    spec.metersCount &&
    spec.metersCount > 1
  ) {
    return `${base} (${spec.metersCount} MED.)`;
  }
  return base;
}

export function resolveDefaultPontaleteM(lado?: RamalSide): number {
  return lado === 'LADO_OPOSTO_TRAVESSIA' ? 7 : 4;
}

export function resolveEffectivePontaleteM(
  lado?: RamalSide,
  explicitPontaleteM?: number,
): number {
  if (
    typeof explicitPontaleteM === 'number' &&
    Number.isFinite(explicitPontaleteM) &&
    explicitPontaleteM > 0
  ) {
    return explicitPontaleteM;
  }
  return resolveDefaultPontaleteM(lado);
}

export function formatRamalSideLabel(
  lado?: RamalSide,
  pontaleteM?: number,
  includePontalete = true,
): string {
  if (lado === 'AMBOS_OS_LADOS') {
    return includePontalete
      ? 'Ambos os Lados (A Favor 4m + Contra 7m)'
      : 'Ambos os Lados (A Favor + Contra)';
  }
  const base =
    lado === 'LADO_OPOSTO_TRAVESSIA'
      ? 'Contra o Poste (Travessia)'
      : 'A Favor do Poste';
  if (!includePontalete) return base;
  const h = resolveEffectivePontaleteM(lado, pontaleteM);
  return `${base} (Pontalete ${h}m)`;
}

export function formatSingleRamalItemTag(item: PoleServiceDropItem): string {
  const short =
    item.phaseType === 'MONOFASICO'
      ? 'RAMAL ND-5.1 1F'
      : item.phaseType === 'BIFASICO'
        ? 'RAMAL ND-5.1 2F'
        : item.phaseType === 'TRIFASICO'
          ? 'RAMAL ND-5.1 3F'
          : 'RAMAL ND-5.2 COLETIVA';
  if (
    item.phaseType === 'COLETIVA_MULTIPLOS_MEDIDORES' &&
    item.metersCount &&
    item.metersCount > 1
  ) {
    return `${short} (${item.metersCount} MED.)`;
  }
  return short;
}

export function resolvePoleServiceDropItems(
  spec?: ServiceDropSpec,
): PoleServiceDropItem[] {
  if (!spec) return [];
  if (Array.isArray(spec.items) && spec.items.length > 0) {
    return spec.items.map((item) => ({
      ...item,
      pontaleteM: resolveEffectivePontaleteM(item.lado, item.pontaleteM),
    }));
  }
  if (spec.ladoRamal === 'AMBOS_OS_LADOS') {
    return [
      {
        id: 'ramal-afavor-1',
        lado: 'MESMO_LADO_ATRAS',
        norm: spec.norm,
        phaseType: spec.phaseType,
        metersCount: spec.metersCount,
        distanciaMeters: spec.distanciaMeters,
        pontaleteM: resolveDefaultPontaleteM('MESMO_LADO_ATRAS'),
        condicaoDeslocamento: spec.condicaoDeslocamento,
      },
      {
        id: 'ramal-contra-2',
        lado: 'LADO_OPOSTO_TRAVESSIA',
        norm: spec.norm,
        phaseType: spec.phaseType,
        metersCount: spec.metersCount,
        distanciaMeters: spec.distanciaMeters,
        pontaleteM: resolveDefaultPontaleteM('LADO_OPOSTO_TRAVESSIA'),
        condicaoDeslocamento: spec.condicaoDeslocamento,
      },
    ];
  }
  const lado =
    spec.ladoRamal === 'LADO_OPOSTO_TRAVESSIA'
      ? 'LADO_OPOSTO_TRAVESSIA'
      : 'MESMO_LADO_ATRAS';
  return [
    {
      id: 'ramal-legacy-1',
      lado,
      norm: spec.norm,
      phaseType: spec.phaseType,
      metersCount: spec.metersCount,
      distanciaMeters: spec.distanciaMeters,
      pontaleteM: resolveDefaultPontaleteM(lado),
      condicaoDeslocamento: spec.condicaoDeslocamento,
    },
  ];
}
