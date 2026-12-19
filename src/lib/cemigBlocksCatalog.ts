import type {
  CemigBlockCategory,
  CemigBlockKind,
  PoleStatus,
  SurveyPoint,
} from '../types/models';

export interface CemigBlockDefinition {
  kind: CemigBlockKind;
  category: CemigBlockCategory;
  name: string;
  shortLabel: string;
  defaultStatus: PoleStatus;
  dxfBlockName: string;
  dxfLayer: string;
  defaultLabel?: string;
  defaultKva?: number;
  defaultPowerW?: number;
}

export const CEMIG_BLOCK_CATEGORY_LABELS: Record<CemigBlockCategory, string> = {
  POSTES: 'Postes',
  TRAFOS: 'Trafos',
  PROTECAO: 'Proteção / Estai',
  MANOBRA_IP: 'Manobra / IP',
  REFERENCIAS: 'Referências',
};

export const CEMIG_BLOCK_CATALOG: CemigBlockDefinition[] = [
  // POSTES
  {
    kind: 'POSTE_EXISTENTE',
    category: 'POSTES',
    name: 'Poste Circular Existente',
    shortLabel: 'P. Exist.',
    defaultStatus: 'EXISTENTE',
    dxfBlockName: 'POSTE_CIRC_EXIST',
    dxfLayer: 'CEMIG_EXISTENTE',
  },
  {
    kind: 'POSTE_NOVO',
    category: 'POSTES',
    name: 'Poste Novo / Projetado',
    shortLabel: 'P. Novo',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'POSTE_NOVO',
    dxfLayer: 'CEMIG_IMPLANTAR',
  },
  {
    kind: 'POSTE_RETIRAR',
    category: 'POSTES',
    name: 'Poste a Retirar',
    shortLabel: 'P. Retirar',
    defaultStatus: 'RETIRAR',
    dxfBlockName: 'POSTE_REMOVER',
    dxfLayer: 'CEMIG_RETIRAR',
  },
  {
    kind: 'POSTE_DESLOCAR',
    category: 'POSTES',
    name: 'Poste a Deslocar',
    shortLabel: 'P. Desl.',
    defaultStatus: 'DESLOCAR',
    dxfBlockName: 'POSTE_DESLOCAR',
    dxfLayer: 'CEMIG_DESLOCAR',
  },

  // TRAFOS
  {
    kind: 'TRAFO_MONO',
    category: 'TRAFOS',
    name: 'Trafo Monofásico',
    shortLabel: 'Trafo 1Φ',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'TRAFO_CEMIG',
    dxfLayer: 'TRANSFORMADORES',
    defaultLabel: 'Trafo 1Φ',
    defaultKva: 15,
  },
  {
    kind: 'TRAFO_TRIFASICO',
    category: 'TRAFOS',
    name: 'Trafo Trifásico',
    shortLabel: 'Trafo 3Φ',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'TRAFO_CEMIG',
    dxfLayer: 'TRANSFORMADORES',
    defaultLabel: 'Trafo 3Φ',
    defaultKva: 75,
  },
  {
    kind: 'TRAFO_EXCLUSIVO',
    category: 'TRAFOS',
    name: 'Trafo Exclusivo Particular',
    shortLabel: 'Trafo Excl.',
    defaultStatus: 'EXISTENTE',
    dxfBlockName: 'TRAFO_CEMIG',
    dxfLayer: 'TRANSFORMADORES',
    defaultLabel: 'Trafo Excl.',
    defaultKva: 45,
  },

  // PROTECAO & ATERRAMENTO & ESTAIS
  {
    kind: 'PARA_RAIOS_MT',
    category: 'PROTECAO',
    name: 'Para-Raios MT',
    shortLabel: 'PR-MT',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'PARA_RAIOS_MT',
    dxfLayer: 'CEMIG_PROTECAO',
    defaultLabel: 'PR MT',
  },
  {
    kind: 'PARA_RAIOS_BT',
    category: 'PROTECAO',
    name: 'Para-Raios BT',
    shortLabel: 'PR-BT',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'PARA_RAIOS_BT',
    dxfLayer: 'CEMIG_PROTECAO',
    defaultLabel: 'PR BT',
  },
  {
    kind: 'ATERRAMENTO',
    category: 'PROTECAO',
    name: 'Aterramento / Terra',
    shortLabel: 'Terra',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'ATERRAMENTO',
    dxfLayer: 'CEMIG_PROTECAO',
    defaultLabel: 'ATERR.',
  },
  {
    kind: 'ESTAI_ANCORA',
    category: 'PROTECAO',
    name: 'Estai de Âncora',
    shortLabel: 'Estai Ânc.',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'ESTAI_ANCORA',
    dxfLayer: 'ESTAIS',
  },
  {
    kind: 'ESTAI_CONTRA_POSTE',
    category: 'PROTECAO',
    name: 'Estai Contra-Poste / Passeio',
    shortLabel: 'Estai C.P.',
    defaultStatus: 'EXISTENTE',
    dxfBlockName: 'ESTAI_CONTRA_POSTE',
    dxfLayer: 'ESTAIS',
  },

  // MANOBRA / SECCIONAMENTO / IP
  {
    kind: 'CHAVE_FUSIVEL',
    category: 'MANOBRA_IP',
    name: 'Chave Fusível',
    shortLabel: 'Ch. Fus.',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'CHAVE_FUSIVEL',
    dxfLayer: 'CHAVES',
    defaultLabel: 'CF',
  },
  {
    kind: 'CHAVE_FACA',
    category: 'MANOBRA_IP',
    name: 'Chave Faca / Seccionadora',
    shortLabel: 'Ch. Faca',
    defaultStatus: 'EXISTENTE',
    dxfBlockName: 'CHAVE_FACA',
    dxfLayer: 'CHAVES',
    defaultLabel: 'CH',
  },
  {
    kind: 'RELIGADOR',
    category: 'MANOBRA_IP',
    name: 'Religador Automático',
    shortLabel: 'Religador',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'RELIGADOR',
    dxfLayer: 'CHAVES',
    defaultLabel: 'RA',
  },
  {
    kind: 'SECCIONAMENTO_BT',
    category: 'MANOBRA_IP',
    name: 'Seccionamento de BT',
    shortLabel: 'Secc. BT',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'SECCIONAMENTO_BT',
    dxfLayer: 'CHAVES',
    defaultLabel: 'S-BT',
  },
  {
    kind: 'MEDICAO_BIT',
    category: 'MANOBRA_IP',
    name: 'Medição BIT',
    shortLabel: 'Med. BIT',
    defaultStatus: 'EXISTENTE',
    dxfBlockName: 'MEDICAO_BIT',
    dxfLayer: 'CEMIG_BLOCOS',
    defaultLabel: 'BIT',
  },
  {
    kind: 'LUMINARIA_LED',
    category: 'MANOBRA_IP',
    name: 'Luminária LED IP',
    shortLabel: 'LED IP',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'LUMINARIA_LED',
    dxfLayer: 'CEMIG_IP',
    defaultLabel: 'LED 150W',
    defaultPowerW: 150,
  },

  // REFERENCIAS
  {
    kind: 'SETA_NORTE',
    category: 'REFERENCIAS',
    name: 'Seta de Norte',
    shortLabel: 'Norte',
    defaultStatus: 'EXISTENTE',
    dxfBlockName: 'SETA_NORTE',
    dxfLayer: 'CEMIG_BLOCOS',
    defaultLabel: 'N',
  },
  {
    kind: 'FLUXO_CIRCUITO',
    category: 'REFERENCIAS',
    name: 'Fluxo / Sentido Circuito',
    shortLabel: 'Fluxo',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'FLUXO_CIRCUITO',
    dxfLayer: 'CEMIG_BLOCOS',
    defaultLabel: 'FLUXO',
  },
  {
    kind: 'EDIFICACAO',
    category: 'REFERENCIAS',
    name: 'Edificação / Imóvel',
    shortLabel: 'Edific.',
    defaultStatus: 'EXISTENTE',
    dxfBlockName: 'EDIFICACAO_BLOCO',
    dxfLayer: 'EDIFICACAO_LOTE',
    defaultLabel: 'EDIF.',
  },
  {
    kind: 'ARVORE',
    category: 'REFERENCIAS',
    name: 'Árvore / Vegetação',
    shortLabel: 'Árvore',
    defaultStatus: 'RETIRAR',
    dxfBlockName: 'ARVORE_PODA',
    dxfLayer: 'CEMIG_PODAS',
  },
];

/**
 * Blocos estendidos da Biblioteca CAD CEMIG (Bloco 4): Torre LT, Concretagem,
 * Caixa de Passagem CAD, Aterramento Temporário, Seccionador, Âncora, Estai Duplo/Cruz
 * e Blocos de Fim de Rede (R, R1, R2, S2).
 */
export const CEMIG_EXTENDED_CAD_BLOCKS: CemigBlockDefinition[] = [
  {
    kind: 'TORRE_LT',
    category: 'REFERENCIAS',
    name: 'Torre "LT" (4 Quadrados + X)',
    shortLabel: 'Torre LT',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'TORRE_LT',
    dxfLayer: 'CEMIG_LT',
    defaultLabel: 'TORRE LT',
  },
  {
    kind: 'CAIXA_PASSAGEM_CAD',
    category: 'POSTES',
    name: 'Caixa de Passagem CAD',
    shortLabel: 'Cx. Passagem',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'CAIXA_PASSAGEM_CAD',
    dxfLayer: 'CEMIG_SUBT',
    defaultLabel: 'CP',
  },
  {
    kind: 'CONCRETAGEM',
    category: 'POSTES',
    name: 'Concretagem de Poste',
    shortLabel: 'Concret.',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'CONCRETAGEM_POSTE',
    dxfLayer: 'CEMIG_POSTES',
    defaultLabel: 'CONCR.',
  },
  {
    kind: 'ATERRAMENTO_TEMPORARIO',
    category: 'PROTECAO',
    name: 'Aterramento Temporário',
    shortLabel: 'Aterr. Temp.',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'ATERR_TEMP',
    dxfLayer: 'CEMIG_PROTECAO',
    defaultLabel: 'A.T.',
  },
  {
    kind: 'ANCORA',
    category: 'PROTECAO',
    name: 'Âncora de Estai',
    shortLabel: 'Âncora',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'ANCORA_ESTAI',
    dxfLayer: 'ESTAIS',
    defaultLabel: 'ANC.',
  },
  {
    kind: 'SECCIONADOR',
    category: 'MANOBRA_IP',
    name: 'Seccionador (||)',
    shortLabel: 'Seccionador',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'SECCIONADOR',
    dxfLayer: 'CHAVES',
    defaultLabel: 'SECC.',
  },
  {
    kind: 'ESTAI_DUPLO',
    category: 'PROTECAO',
    name: 'Estai Duplo (U1 / N1)',
    shortLabel: 'Estai Duplo',
    defaultStatus: 'EXISTENTE',
    dxfBlockName: 'ESTAI_DUPLO',
    dxfLayer: 'ESTAIS',
    defaultLabel: 'U1-10.150',
  },
  {
    kind: 'ESTAI_CRUZ',
    category: 'PROTECAO',
    name: 'Estai em Cruz (4 Direções)',
    shortLabel: 'Estai Cruz',
    defaultStatus: 'EXISTENTE',
    dxfBlockName: 'ESTAI_CRUZ',
    dxfLayer: 'ESTAIS',
    defaultLabel: 'ESTAI 4x',
  },
  {
    kind: 'FIM_REDE_R',
    category: 'MANOBRA_IP',
    name: 'Fim de Rede / Secc. (R)',
    shortLabel: 'Bloco R',
    defaultStatus: 'EXISTENTE',
    dxfBlockName: 'FIM_REDE_R',
    dxfLayer: 'CHAVES',
    defaultLabel: 'R',
  },
  {
    kind: 'FIM_REDE_R1',
    category: 'MANOBRA_IP',
    name: 'Fim de Rede / Secc. (R1)',
    shortLabel: 'Bloco R1',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'FIM_REDE_R1',
    dxfLayer: 'CHAVES',
    defaultLabel: 'R1',
  },
  {
    kind: 'FIM_REDE_R2',
    category: 'MANOBRA_IP',
    name: 'Fim de Rede / Secc. (R2)',
    shortLabel: 'Bloco R2',
    defaultStatus: 'RETIRAR',
    dxfBlockName: 'FIM_REDE_R2',
    dxfLayer: 'CHAVES',
    defaultLabel: 'R2',
  },
  {
    kind: 'FIM_REDE_S2',
    category: 'MANOBRA_IP',
    name: 'Seccionamento / Bloco S2',
    shortLabel: 'Bloco S2',
    defaultStatus: 'EXISTENTE',
    dxfBlockName: 'FIM_REDE_S2',
    dxfLayer: 'CHAVES',
    defaultLabel: 'S2',
  },
  {
    kind: 'FLY_TAP_MT',
    category: 'MANOBRA_IP',
    name: 'Fly-Tap MT (Derivação no Vão)',
    shortLabel: 'Fly-Tap MT',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'FLY_TAP_MT',
    dxfLayer: 'REDE_MT',
    defaultLabel: 'FT MT Nova',
  },
  {
    kind: 'FLY_TAP_BT',
    category: 'MANOBRA_IP',
    name: 'Fly-Tap BT (Derivação no Vão)',
    shortLabel: 'Fly-Tap BT',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'FLY_TAP_BT',
    dxfLayer: 'REDE_BT',
    defaultLabel: 'FT BT Nova',
  },
  {
    kind: 'FLY_TAP_MT_BT',
    category: 'MANOBRA_IP',
    name: 'Fly-Tap MT × BT (Derivação no Vão)',
    shortLabel: 'Fly-Tap MT×BT',
    defaultStatus: 'IMPLANTAR',
    dxfBlockName: 'FLY_TAP_MT_BT',
    dxfLayer: 'REDE_MT',
    defaultLabel: 'FT MT×BT Nova',
  },
];

export function isFlyTapBlockKind(
  kind: CemigBlockKind,
): kind is 'FLY_TAP_MT' | 'FLY_TAP_BT' | 'FLY_TAP_MT_BT' {
  return (
    kind === 'FLY_TAP_MT' ||
    kind === 'FLY_TAP_BT' ||
    kind === 'FLY_TAP_MT_BT'
  );
}

export function resolveFlyTapStatusColor(status: PoleStatus): string {
  switch (status) {
    case 'EXISTENTE':
      return '#0F172A'; // Preto
    case 'IMPLANTAR':
      return '#EF4444'; // Vermelho
    case 'RETIRAR':
      return '#16A34A'; // Verde
    case 'DESLOCAR':
      return '#F59E0B'; // Laranja
    default:
      return '#0F172A';
  }
}

export function resolveFlyTapStatusRgb(
  status: PoleStatus,
): [number, number, number] {
  switch (status) {
    case 'EXISTENTE':
      return [15, 23, 42];
    case 'IMPLANTAR':
      return [239, 68, 68];
    case 'RETIRAR':
      return [22, 163, 74];
    case 'DESLOCAR':
      return [245, 158, 11];
    default:
      return [15, 23, 42];
  }
}

export function formatDefaultFlyTapLabel(
  kind: 'FLY_TAP_MT' | 'FLY_TAP_BT' | 'FLY_TAP_MT_BT',
  status: PoleStatus,
): string {
  const lvl =
    kind === 'FLY_TAP_MT_BT'
      ? 'MT×BT'
      : kind === 'FLY_TAP_MT'
        ? 'MT'
        : 'BT';
  if (status === 'EXISTENTE') return `FT ${lvl} Exist.`;
  if (status === 'IMPLANTAR') return `FT ${lvl} Nova`;
  if (status === 'RETIRAR') return `FT ${lvl} Ret.`;
  return `FT ${lvl} Desl.`;
}

export const ALL_CEMIG_CAD_BLOCKS: CemigBlockDefinition[] = [
  ...CEMIG_BLOCK_CATALOG,
  ...CEMIG_EXTENDED_CAD_BLOCKS,
];

export function findCemigBlockDefinition(
  kind: CemigBlockKind,
): CemigBlockDefinition {
  return (
    ALL_CEMIG_CAD_BLOCKS.find((b) => b.kind === kind) ?? ALL_CEMIG_CAD_BLOCKS[0]
  );
}

/**
 * Builds human-readable technical tags describing all coupled equipment
 * in a composite pole block for callout, tooltip, and DXF attributes.
 */
export function buildCompositePoleSummary(pt: SurveyPoint): string[] {
  const tags: string[] = [];
  if (pt.transformerKva) {
    const phase = pt.transformerPhase === 'MONOFASICO' ? '1Φ' : '3Φ';
    const cat =
      pt.transformerCategory === 'EXCLUSIVO'
        ? ' Excl.'
        : pt.transformerCategory === 'CHAVE_DESLOCADA'
          ? ' Ch.Desl.'
          : '';
    tags.push(`Trafo ${phase} ${pt.transformerKva}kVA${cat}`);
  }
  if (pt.hasSurgeArrester) tags.push('PR-MT');
  if (pt.hasSurgeArresterBt) tags.push('PR-BT');
  if (pt.grounding) tags.push('Terra');
  if (pt.switchType) {
    tags.push(
      pt.switchType === 'CHAVE_FUSIVEL'
        ? 'Ch.Fusível'
        : pt.switchType === 'CHAVE_CAMARA_EXTINCAO'
          ? 'Ch.Câmara'
          : 'Ch.Faca',
    );
  }
  if (pt.specialEquipment?.includes('RELIGADOR')) tags.push('Religador');
  if (pt.specialEquipment?.includes('MEDICAO_BIT')) tags.push('Med.BIT');
  if (pt.specialEquipment?.includes('BANCO_CAPACITORES')) tags.push('B.Cap.');
  if (pt.hasBtSectioning) tags.push('Secc.BT');
  if (pt.guyWireType || pt.guyWire) tags.push('Estai');
  if (pt.luminaireType || pt.luminairePowerW) {
    tags.push(
      pt.luminairePowerW
        ? `LED ${pt.luminairePowerW}W`
        : pt.luminaireType || 'IP',
    );
  }
  return tags;
}
