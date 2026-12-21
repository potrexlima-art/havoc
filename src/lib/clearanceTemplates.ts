import type {
  ClearanceRecord,
  ClearanceSituationNumber,
  ClearanceStamp,
  SurveyPoint,
} from '../types/models';

export const MIN_CLEARANCE_BT_M = 1.0;
export const MIN_CLEARANCE_MT_M = 1.5;

export type DimensionCategory =
  | 'GERAL'
  | 'EDIFICACAO'
  | 'AVANCO'
  | 'ESQUINA'
  | 'REDE';

export interface ClearanceDimensionSpec {
  key: string;
  code: string;
  label: string;
  category: DimensionCategory;
  defaultVal: number;
  svgX: number;
  svgY: number;
  isCriticalBt?: boolean;
  isCriticalMt?: boolean;
}

export type ClearanceLayoutKind =
  | 'SPAN_2_POLES'
  | 'SPAN_3_POLES'
  | 'CORNER_CENTRAL_POSTE'
  | 'CORNER_TWO_POSTES'
  | 'CORNER_RODO_POSTE';

export interface ClearanceSituationSpec {
  number: ClearanceSituationNumber;
  shortTitle: string;
  fullTitle: string;
  description: string;
  layoutKind: ClearanceLayoutKind;
  hasAvanco: boolean;
  hasFlyingTapOption: boolean;
  requiresTwoForms: boolean;
  normativeWarning?: string;
  poleRoles: string[];
  formSideOptions?: string[];
  dimensions: ClearanceDimensionSpec[];
}

function makeBaseTwoPoleDims(hasAvanco: boolean): ClearanceDimensionSpec[] {
  const dims: ClearanceDimensionSpec[] = [
    { key: 'd_p1_mf', code: 'd1', label: 'Meio Poste 01 ao Meio-Fio', category: 'GERAL', defaultVal: 0.45, svgX: 145, svgY: 256 },
    { key: 'd_p2_mf', code: 'd2', label: 'Meio Poste 02 ao Meio-Fio', category: 'GERAL', defaultVal: 0.45, svgX: 615, svgY: 256 },
    { key: 'd_larg_passeio', code: 'd3', label: 'Largura do Passeio', category: 'GERAL', defaultVal: 2.20, svgX: 85, svgY: 196 },
    { key: 'd_comp_edif', code: 'd4', label: 'Comprimento da Edificação', category: 'EDIFICACAO', defaultVal: 14.50, svgX: 380, svgY: 64 },
    { key: 'd_p1_edif', code: 'd5', label: 'Poste 01 à Edificação', category: 'EDIFICACAO', defaultVal: 8.20, svgX: 225, svgY: 162 },
    { key: 'd_p2_edif', code: 'd6', label: 'Poste 02 à Edificação', category: 'EDIFICACAO', defaultVal: 9.10, svgX: 535, svgY: 162 },
    { key: 'd_rede_bt', code: 'd7', label: 'Edif./Avanço à Rede B.T.', category: 'REDE', defaultVal: 1.15, svgX: 330, svgY: 220, isCriticalBt: true },
    { key: 'd_rede_mt', code: 'd8', label: 'Edif./Avanço à Rede M.T.', category: 'REDE', defaultVal: 1.75, svgX: 455, svgY: 236, isCriticalMt: true },
  ];
  if (hasAvanco) {
    dims.splice(6, 0, {
      key: 'd_avanco',
      code: 'd9',
      label: 'Projeção do Avanço (Sacada/Marquise)',
      category: 'AVANCO',
      defaultVal: 1.10,
      svgX: 472,
      svgY: 146,
    });
  }
  return dims;
}

function makeThreePoleDims(hasAvanco: boolean): ClearanceDimensionSpec[] {
  const dims: ClearanceDimensionSpec[] = [
    { key: 'd_p1_mf', code: 'd1', label: 'Meio Poste 01 ao Meio-Fio', category: 'GERAL', defaultVal: 0.45, svgX: 98, svgY: 262 },
    { key: 'd_p2_mf', code: 'd2', label: 'Meio Poste 02 ao Meio-Fio', category: 'GERAL', defaultVal: 0.45, svgX: 380, svgY: 262 },
    { key: 'd_p3_mf', code: 'd3', label: 'Meio Poste 03 ao Meio-Fio', category: 'GERAL', defaultVal: 0.45, svgX: 662, svgY: 262 },
    { key: 'd_larg_passeio', code: 'd4', label: 'Largura do Passeio', category: 'GERAL', defaultVal: 2.30, svgX: 54, svgY: 196 },
    { key: 'd_comp_edif', code: 'd5', label: 'Comprimento da Edificação', category: 'EDIFICACAO', defaultVal: 18.00, svgX: 380, svgY: 62 },
    { key: 'd_p2_fim_esq', code: 'd6', label: 'Poste 02 ao Fim Edif. (Esq.)', category: 'EDIFICACAO', defaultVal: 8.50, svgX: 282, svgY: 168 },
    { key: 'd_p2_fim_dir', code: 'd7', label: 'Poste 02 ao Fim Edif. (Dir.)', category: 'EDIFICACAO', defaultVal: 9.50, svgX: 478, svgY: 168 },
    { key: 'd_rede_bt', code: 'd8', label: 'Edif./Avanço à Rede B.T.', category: 'REDE', defaultVal: 1.10, svgX: 315, svgY: 218, isCriticalBt: true },
    { key: 'd_rede_mt', code: 'd9', label: 'Edif./Avanço à Rede M.T.', category: 'REDE', defaultVal: 1.65, svgX: 460, svgY: 235, isCriticalMt: true },
  ];
  if (hasAvanco) {
    dims.splice(7, 0, {
      key: 'd_avanco',
      code: 'd10',
      label: 'Projeção do Avanço (Sacada/Marquise)',
      category: 'AVANCO',
      defaultVal: 1.15,
      svgX: 525,
      svgY: 146,
    });
  }
  return dims;
}

function makeCornerCentralOrRodoDims(
  hasAvanco: boolean,
  isRodo: boolean,
): ClearanceDimensionSpec[] {
  const dims: ClearanceDimensionSpec[] = [
    { key: 'd_p1_mf', code: 'd1', label: 'Meio Poste 01 ao Meio-Fio', category: 'GERAL', defaultVal: 0.45, svgX: 112, svgY: 292 },
    { key: 'd_p2_mf_a', code: 'd2', label: 'Poste 02 ao Meio-Fio (Via A)', category: 'GERAL', defaultVal: 0.50, svgX: isRodo ? 445 : 478, svgY: 292 },
    { key: 'd_p2_mf_b', code: 'd3', label: 'Poste 02 ao Meio-Fio (Via B)', category: 'GERAL', defaultVal: 0.50, svgX: isRodo ? 520 : 532, svgY: 235 },
    { key: 'd_p3_mf', code: 'd4', label: 'Meio Poste 03 ao Meio-Fio', category: 'GERAL', defaultVal: 0.45, svgX: 545, svgY: 82 },
    { key: 'd_larg_passeio_a', code: 'd5', label: 'Largura Passeio (Via Principal)', category: 'GERAL', defaultVal: 2.40, svgX: 72, svgY: 225 },
    { key: 'd_larg_passeio_b', code: 'd6', label: 'Largura Passeio (Via Transversal)', category: 'GERAL', defaultVal: 2.10, svgX: 452, svgY: 46 },
    { key: 'd_comp_edif', code: 'd7', label: 'Comprimento da Edificação (Frente)', category: 'EDIFICACAO', defaultVal: 15.00, svgX: 295, svgY: 58 },
    { key: 'd_p1_edif', code: 'd8', label: 'Poste 01 à Edificação', category: 'EDIFICACAO', defaultVal: 7.50, svgX: 158, svgY: 184 },
    { key: 'd_quina_p2', code: 'd9', label: 'Quina Edif./Avanço ao Meio Poste 02', category: 'ESQUINA', defaultVal: 2.35, svgX: 432, svgY: 205 },
    { key: 'd_rede_bt', code: 'd10', label: 'Edif./Avanço à Rede B.T.', category: 'REDE', defaultVal: 1.05, svgX: 300, svgY: 242, isCriticalBt: true },
    { key: 'd_rede_mt', code: 'd11', label: 'Edif./Avanço à Rede M.T.', category: 'REDE', defaultVal: 1.55, svgX: 382, svgY: 262, isCriticalMt: true },
  ];
  if (hasAvanco) {
    dims.splice(9, 0, {
      key: 'd_avanco',
      code: 'd12',
      label: 'Projeção do Avanço na Esquina',
      category: 'AVANCO',
      defaultVal: 1.20,
      svgX: 372,
      svgY: 162,
    });
  }
  return dims;
}

function makeCornerTwoPostesDims(hasAvanco: boolean): ClearanceDimensionSpec[] {
  const dims: ClearanceDimensionSpec[] = [
    { key: 'd_p1_mf', code: 'd1', label: 'Meio Poste 01 ao Meio-Fio', category: 'GERAL', defaultVal: 0.45, svgX: 102, svgY: 292 },
    { key: 'd_p2_mf', code: 'd2', label: 'Meio Poste 02 ao Meio-Fio', category: 'GERAL', defaultVal: 0.45, svgX: 435, svgY: 292 },
    { key: 'd_p5_mf', code: 'd3', label: 'Meio Poste 05 ao Meio-Fio (Via B)', category: 'GERAL', defaultVal: 0.45, svgX: 546, svgY: 178 },
    { key: 'd_larg_passeio_a', code: 'd4', label: 'Largura Passeio (Via Principal)', category: 'GERAL', defaultVal: 2.30, svgX: 70, svgY: 225 },
    { key: 'd_larg_passeio_b', code: 'd5', label: 'Largura Passeio (Via Transversal)', category: 'GERAL', defaultVal: 2.10, svgX: 468, svgY: 46 },
    { key: 'd_comp_edif', code: 'd6', label: 'Comprimento da Edificação', category: 'EDIFICACAO', defaultVal: 14.00, svgX: 295, svgY: 58 },
    { key: 'd_p1_edif', code: 'd7', label: 'Poste 01 à Edificação', category: 'EDIFICACAO', defaultVal: 7.00, svgX: 155, svgY: 185 },
    { key: 'd_p4_edif', code: 'd8', label: 'Poste 04 (Lateral) à Edificação', category: 'EDIFICACAO', defaultVal: 6.50, svgX: 525, svgY: 74 },
    { key: 'd_quina_p2', code: 'd9', label: 'Quina ao Poste 02 / Poste 05', category: 'ESQUINA', defaultVal: 2.50, svgX: 438, svgY: 205 },
    { key: 'd_rede_bt', code: 'd10', label: 'Edif./Avanço à Rede B.T.', category: 'REDE', defaultVal: 1.10, svgX: 300, svgY: 242, isCriticalBt: true },
    { key: 'd_rede_mt', code: 'd11', label: 'Edif./Avanço à Rede M.T.', category: 'REDE', defaultVal: 1.60, svgX: 375, svgY: 262, isCriticalMt: true },
  ];
  if (hasAvanco) {
    dims.splice(9, 0, {
      key: 'd_avanco',
      code: 'd12',
      label: 'Projeção do Avanço',
      category: 'AVANCO',
      defaultVal: 1.15,
      svgX: 372,
      svgY: 162,
    });
  }
  return dims;
}

export const CLEARANCE_SITUATIONS: ClearanceSituationSpec[] = [
  {
    number: 1,
    shortTitle: 'Situação 01',
    fullTitle: 'Situação 01 — Vão entre 2 Postes (Sem Avanço)',
    description: 'Vão entre 2 postes (Postes 1 e 2) — Edificação sem avanço.',
    layoutKind: 'SPAN_2_POLES',
    hasAvanco: false,
    hasFlyingTapOption: false,
    requiresTwoForms: false,
    poleRoles: ['P1', 'P2'],
    dimensions: makeBaseTwoPoleDims(false),
  },
  {
    number: 2,
    shortTitle: 'Situação 02',
    fullTitle: 'Situação 02 — Vão entre 2 Postes (Com Avanço)',
    description: 'Vão entre 2 postes (Postes 1 e 2) — Edificação com Avanço (sacada/marquise).',
    layoutKind: 'SPAN_2_POLES',
    hasAvanco: true,
    hasFlyingTapOption: false,
    requiresTwoForms: false,
    poleRoles: ['P1', 'P2'],
    dimensions: makeBaseTwoPoleDims(true),
  },
  {
    number: 3,
    shortTitle: 'Situação 03',
    fullTitle: 'Situação 03 — 3 Postes c/ Poste 02 em Frente (Sem Avanço)',
    description: 'Trecho de 3 postes (Postes 1, 2 e 3) com Poste 02 em frente à edificação — Sem avanço.',
    layoutKind: 'SPAN_3_POLES',
    hasAvanco: false,
    hasFlyingTapOption: false,
    requiresTwoForms: false,
    poleRoles: ['P1', 'P2', 'P3'],
    dimensions: makeThreePoleDims(false),
  },
  {
    number: 4,
    shortTitle: 'Situação 04',
    fullTitle: 'Situação 04 — 3 Postes c/ Poste 02 em Frente (Com Avanço)',
    description: 'Trecho de 3 postes (Postes 1, 2 e 3) com Poste 02 em frente à edificação — Com Avanço.',
    layoutKind: 'SPAN_3_POLES',
    hasAvanco: true,
    hasFlyingTapOption: false,
    requiresTwoForms: false,
    poleRoles: ['P1', 'P2', 'P3'],
    dimensions: makeThreePoleDims(true),
  },
  {
    number: 5,
    shortTitle: 'Situação 05',
    fullTitle: 'Situação 05 — Esquina Poste Central + Flying-Tap (Sem Avanço)',
    description: 'Cruzamento / Esquina com poste central (Poste 02) + opção Flying-Tap — Sem avanço.',
    layoutKind: 'CORNER_CENTRAL_POSTE',
    hasAvanco: false,
    hasFlyingTapOption: true,
    requiresTwoForms: true,
    normativeWarning:
      'ATENÇÃO CEMIG (Situação 05): Verificar condição para o projetista executar Flying-Tap e preencher DOIS formulários (um para cada lado da edificação na esquina).',
    poleRoles: ['P1', 'P2', 'P3'],
    formSideOptions: ['Lado Via Principal (1/2)', 'Lado Via Transversal (2/2)'],
    dimensions: makeCornerCentralOrRodoDims(false, false),
  },
  {
    number: 6,
    shortTitle: 'Situação 06',
    fullTitle: 'Situação 06 — Esquina Poste Central + Flying-Tap (Com Avanço)',
    description: 'Cruzamento / Esquina com poste central (Poste 02) + opção Flying-Tap — Com Avanço.',
    layoutKind: 'CORNER_CENTRAL_POSTE',
    hasAvanco: true,
    hasFlyingTapOption: true,
    requiresTwoForms: true,
    normativeWarning:
      'ATENÇÃO CEMIG (Situação 06): Verificar condição para o projetista executar Flying-Tap e preencher DOIS formulários (um para cada lado da edificação/avanço).',
    poleRoles: ['P1', 'P2', 'P3'],
    formSideOptions: ['Lado Via Principal (1/2)', 'Lado Via Transversal (2/2)'],
    dimensions: makeCornerCentralOrRodoDims(true, false),
  },
  {
    number: 7,
    shortTitle: 'Situação 07',
    fullTitle: 'Situação 07 — Esquina c/ Dois Postes de Canto P2 e P5 (Sem Avanço)',
    description: 'Cruzamento / Esquina com dois postes de canto (Poste 02 e Poste 05 — 2 formulários) — Sem avanço.',
    layoutKind: 'CORNER_TWO_POSTES',
    hasAvanco: false,
    hasFlyingTapOption: false,
    requiresTwoForms: true,
    normativeWarning:
      'ATENÇÃO CEMIG (Situação 07): Obrigatório preencher DOIS formulários distintos — um para o Poste 02 e outro para o Poste 05.',
    poleRoles: ['P1', 'P2', 'P4', 'P5'],
    formSideOptions: ['Formulário Poste 02 (1/2)', 'Formulário Poste 05 (2/2)'],
    dimensions: makeCornerTwoPostesDims(false),
  },
  {
    number: 8,
    shortTitle: 'Situação 08',
    fullTitle: 'Situação 08 — Esquina c/ Dois Postes de Canto P2 e P5 (Com Avanço)',
    description: 'Cruzamento / Esquina com dois postes de canto (Poste 02 e Poste 05 — 2 formulários) — Com Avanço.',
    layoutKind: 'CORNER_TWO_POSTES',
    hasAvanco: true,
    hasFlyingTapOption: false,
    requiresTwoForms: true,
    normativeWarning:
      'ATENÇÃO CEMIG (Situação 08): Obrigatório preencher DOIS formulários distintos — um para o Poste 02 e outro para o Poste 05.',
    poleRoles: ['P1', 'P2', 'P4', 'P5'],
    formSideOptions: ['Formulário Poste 02 (1/2)', 'Formulário Poste 05 (2/2)'],
    dimensions: makeCornerTwoPostesDims(true),
  },
  {
    number: 9,
    shortTitle: 'Situação 09',
    fullTitle: 'Situação 09 — Esquina Poste Posição de Rodo + Flying-Tap (Sem Avanço)',
    description: 'Esquina com poste em posição de rodo (Poste 02) + opção Flying-Tap — Sem avanço.',
    layoutKind: 'CORNER_RODO_POSTE',
    hasAvanco: false,
    hasFlyingTapOption: true,
    requiresTwoForms: true,
    normativeWarning:
      'ATENÇÃO CEMIG (Situação 09): Poste em posição de rodo — avaliar execução de Flying-Tap pelo projetista e preencher DOIS formulários (um para cada lado da edificação).',
    poleRoles: ['P1', 'P2', 'P3'],
    formSideOptions: ['Lado Via Principal (1/2)', 'Lado Via Transversal (2/2)'],
    dimensions: makeCornerCentralOrRodoDims(false, true),
  },
  {
    number: 10,
    shortTitle: 'Situação 10',
    fullTitle: 'Situação 10 — Esquina Poste Posição de Rodo + Flying-Tap (Com Avanço)',
    description: 'Esquina com poste em posição de rodo (Poste 02) + opção Flying-Tap — Com Avanço.',
    layoutKind: 'CORNER_RODO_POSTE',
    hasAvanco: true,
    hasFlyingTapOption: true,
    requiresTwoForms: true,
    normativeWarning:
      'ATENÇÃO CEMIG (Situação 10): Poste em posição de rodo com avanço — avaliar execução de Flying-Tap pelo projetista e preencher DOIS formulários (um para cada lado da edificação).',
    poleRoles: ['P1', 'P2', 'P3'],
    formSideOptions: ['Lado Via Principal (1/2)', 'Lado Via Transversal (2/2)'],
    dimensions: makeCornerCentralOrRodoDims(true, true),
  },
];

export function getClearanceSituation(
  num: ClearanceSituationNumber,
): ClearanceSituationSpec {
  return (
    CLEARANCE_SITUATIONS.find((s) => s.number === num) ?? CLEARANCE_SITUATIONS[0]
  );
}

export function buildDefaultDimensions(
  num: ClearanceSituationNumber,
): Record<string, number> {
  const spec = getClearanceSituation(num);
  const out: Record<string, number> = {};
  for (const d of spec.dimensions) {
    out[d.key] = d.defaultVal;
  }
  return out;
}

export function defaultClearanceStamp(engineer = ''): ClearanceStamp {
  return {
    proj: engineer || 'HAVOC PROJETOS',
    lev: engineer || 'EQUIPE DE CAMPO',
    conf: '',
    visto: '',
    aprov: 'CEMIG DISTRIBUIÇÃO S.A.',
    data: new Date().toLocaleDateString('pt-BR'),
    folha: '01/01',
    notas:
      'Levantamento planialtimétrico de afastamento predial conforme modelos CEMIG para eliminação de condição insegura (ND 3.2 / ND 5.1).',
  };
}

export interface ClearanceSafetyEvaluation {
  btViolated: boolean;
  mtViolated: boolean;
  unsafe: boolean;
  btDistanceM: number;
  mtDistanceM: number;
  alerts: string[];
}

export function evaluateClearanceSafety(
  dimensions: Record<string, number>,
): ClearanceSafetyEvaluation {
  const bt = Number(dimensions.d_rede_bt ?? 99);
  const mt = Number(dimensions.d_rede_mt ?? 99);
  const btViolated = bt < MIN_CLEARANCE_BT_M;
  const mtViolated = mt < MIN_CLEARANCE_MT_M;
  const alerts: string[] = [];

  if (btViolated) {
    alerts.push(
      `CONDIÇÃO INSEGURA BT: Afastamento medido (${bt.toFixed(2)} m) abaixo do mínimo normativo de ${MIN_CLEARANCE_BT_M.toFixed(2)} m.`,
    );
  }
  if (mtViolated) {
    alerts.push(
      `CONDIÇÃO INSEGURA MT: Afastamento medido (${mt.toFixed(2)} m) abaixo do mínimo normativo de ${MIN_CLEARANCE_MT_M.toFixed(2)} m (ND 3.2).`,
    );
  }

  return {
    btViolated,
    mtViolated,
    unsafe: btViolated || mtViolated,
    btDistanceM: bt,
    mtDistanceM: mt,
    alerts,
  };
}

const PT_NUMBER_WORDS: Record<string, number> = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5,
  seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12,
  treze: 13, quatorze: 14, catorze: 14, quinze: 15, vinte: 20, trinta: 30,
  quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
};

export function parseSpokenDimension(raw: string): number | null {
  const clean = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/metros?/g, '')
    .replace(/\bm\b/g, '')
    .trim();

  // Direct numeric match: "1,35", "1.35", "2"
  const numMatch = clean.match(/(\d+(?:[.,]\d+)?)/);
  if (numMatch) {
    const val = Number(numMatch[1].replace(',', '.'));
    if (Number.isFinite(val) && val >= 0) return Number(val.toFixed(2));
  }

  // Spoken PT-BR: "um virgula trinta e cinco" or "zero ponto oitenta"
  const sepMatch = clean.split(/\s+(?:virgula|ponto)\s+/);
  const parseWords = (part: string): number | null => {
    const tokens = part.split(/[\s]+/).filter((t) => t && t !== 'e');
    if (tokens.length === 0) return null;
    let sum = 0;
    for (const tok of tokens) {
      if (PT_NUMBER_WORDS[tok] === undefined) return null;
      sum += PT_NUMBER_WORDS[tok];
    }
    return sum;
  };

  if (sepMatch.length === 2) {
    const whole = parseWords(sepMatch[0]);
    const frac = parseWords(sepMatch[1]);
    if (whole !== null && frac !== null) {
      const div = frac < 10 && sepMatch[1].trim().startsWith('zero') ? 100 : frac >= 10 ? 100 : 10;
      return Number((whole + frac / div).toFixed(2));
    }
  } else {
    const single = parseWords(clean);
    if (single !== null) return single;
  }

  return null;
}

export interface ClearanceUtmFootprint {
  buildingPoly: Array<{ easting: number; northing: number }>;
  avancoPoly?: Array<{ easting: number; northing: number }>;
  labelAnchor: { easting: number; northing: number; elevation: number };
  unsafe: boolean;
  summaryText: string;
}

/**
 * Detecta automaticamente o lado da edificação (ESQUERDO ou DIREITO) em relação
 * ao vetor direcionado da rede (P1 → P2) via produto vetorial 2D:
 *   cross = (P2 - P1) × (PontoToque - P1)
 *   cross >= 0 → ESQUERDO | cross < 0 → DIREITO
 */
export function detectBuildingSideByCrossProduct(
  p1: { easting: number; northing: number },
  p2: { easting: number; northing: number },
  target: { easting: number; northing: number },
): 'ESQUERDO' | 'DIREITO' {
  const cross =
    (p2.easting - p1.easting) * (target.northing - p1.northing) -
    (p2.northing - p1.northing) * (target.easting - p1.easting);
  return cross >= 0 ? 'ESQUERDO' : 'DIREITO';
}

export interface RealClearanceMetrics {
  btDistM?: number;
  mtDistM?: number;
  criticalHorizontalM?: number;
  verticalDistM?: number;
  cableHeightM?: number;
  sidewalkWidthM?: number;
  facadeLengthM?: number;
  avancoM?: number;
  linkedSpanMeters?: number;
  fromPointId?: string;
  toPointId?: string;
  pointId?: string;
  status: 'CONFORME' | 'IRREGULAR_RISCO';
  safety: ReturnType<typeof evaluateClearanceSafety>;
  dimsSummary: string;
}

function readOptionalFinite(val: number | undefined): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

export function extractRealClearanceMetrics(
  record: ClearanceRecord,
  points: SurveyPoint[],
): RealClearanceMetrics {
  const dims = record.dimensions ?? {};
  const btDistM = readOptionalFinite(dims.d_rede_bt);
  const mtDistM = readOptionalFinite(dims.d_rede_mt);
  const fallbackH =
    readOptionalFinite(dims.horizontalM) ??
    readOptionalFinite(dims.hM) ??
    readOptionalFinite(dims.afastamentoH);

  let criticalHorizontalM: number | undefined;
  if (btDistM !== undefined && mtDistM !== undefined) {
    criticalHorizontalM = Math.min(btDistM, mtDistM);
  } else {
    criticalHorizontalM = btDistM ?? mtDistM ?? fallbackH;
  }

  const verticalDistM =
    readOptionalFinite(dims.verticalM) ??
    readOptionalFinite(dims.vM) ??
    readOptionalFinite(dims.afastamentoV);

  const cableHeightM =
    readOptionalFinite(dims.alturaCaboM) ??
    readOptionalFinite(dims.cableHeightM) ??
    readOptionalFinite(dims.hSoloM);

  const sidewalkWidthM =
    readOptionalFinite(dims.d_larg_passeio) ??
    readOptionalFinite(dims.d_larg_passeio_a) ??
    readOptionalFinite(dims.d_larg_passeio_b);

  const facadeLengthM = readOptionalFinite(dims.d_comp_edif);
  const avancoM = readOptionalFinite(dims.d_avanco);

  const ptMap = new Map(points.map((p) => [p.id, p]));
  const p1 = record.linkedPoles?.P1 ? ptMap.get(record.linkedPoles.P1) : undefined;
  const p2 = record.linkedPoles?.P2 ? ptMap.get(record.linkedPoles.P2) : undefined;
  const p3 = record.linkedPoles?.P3 ? ptMap.get(record.linkedPoles.P3) : undefined;

  let linkedSpanMeters: number | undefined;
  if (p1 && p2) {
    linkedSpanMeters = Number(
      Math.hypot(p2.easting - p1.easting, p2.northing - p1.northing).toFixed(2),
    );
  } else if (p2 && p3) {
    linkedSpanMeters = Number(
      Math.hypot(p3.easting - p2.easting, p3.northing - p2.northing).toFixed(2),
    );
  }

  const fromPointId = p1?.id ?? p2?.id;
  const toPointId = p1 && p2 ? p2.id : p2 && p3 ? p3.id : undefined;
  const pointId = p1?.id ?? p2?.id ?? p3?.id;

  const safety = evaluateClearanceSafety(dims);
  const status: 'CONFORME' | 'IRREGULAR_RISCO' = safety.unsafe
    ? 'IRREGULAR_RISCO'
    : 'CONFORME';

  const parts: string[] = [];
  if (btDistM !== undefined) parts.push(`dBT=${btDistM.toFixed(2).replace('.', ',')}m`);
  if (mtDistM !== undefined) parts.push(`dMT=${mtDistM.toFixed(2).replace('.', ',')}m`);
  if (sidewalkWidthM !== undefined) {
    parts.push(`Passeio=${sidewalkWidthM.toFixed(2).replace('.', ',')}m`);
  }
  if (facadeLengthM !== undefined) {
    parts.push(`Edif=${facadeLengthM.toFixed(2).replace('.', ',')}m`);
  }
  if (avancoM !== undefined) {
    parts.push(`Avanço=${avancoM.toFixed(2).replace('.', ',')}m`);
  }
  if (linkedSpanMeters !== undefined) {
    parts.push(`Vão UTM=${linkedSpanMeters.toFixed(2).replace('.', ',')}m`);
  }

  return {
    btDistM,
    mtDistM,
    criticalHorizontalM,
    verticalDistM,
    cableHeightM,
    sidewalkWidthM,
    facadeLengthM,
    avancoM,
    linkedSpanMeters,
    fromPointId,
    toPointId,
    pointId,
    status,
    safety,
    dimsSummary: parts.join(' | '),
  };
}

export function mapLinkedPolesRealDistances(
  record: ClearanceRecord,
  points: SurveyPoint[],
): {
  record: ClearanceRecord;
  mappedSpanMeters?: number;
} {
  const spec = getClearanceSituation(record.situationNumber);
  const ptMap = new Map(points.map((p) => [p.id, p]));
  const p1 = record.linkedPoles?.P1 ? ptMap.get(record.linkedPoles.P1) : undefined;
  const p2 = record.linkedPoles?.P2 ? ptMap.get(record.linkedPoles.P2) : undefined;
  const p3 = record.linkedPoles?.P3 ? ptMap.get(record.linkedPoles.P3) : undefined;

  if (!p1 || !p2) {
    return { record };
  }

  const span12 = Number(
    Math.hypot(p2.easting - p1.easting, p2.northing - p1.northing).toFixed(2),
  );
  if (span12 < 3) {
    return { record, mappedSpanMeters: span12 };
  }

  const nextDims: Record<string, number> = { ...(record.dimensions ?? {}) };
  const facadeLen = Math.max(
    1,
    readOptionalFinite(nextDims.d_comp_edif) ??
      spec.dimensions.find((d) => d.key === 'd_comp_edif')?.defaultVal ??
      12,
  );

  if (spec.layoutKind === 'SPAN_2_POLES') {
    const remaining = Math.max(1.0, span12 - Math.min(facadeLen, span12 - 1.0));
    const prevP1 = Math.max(0.5, readOptionalFinite(nextDims.d_p1_edif) ?? remaining / 2);
    const prevP2 = Math.max(0.5, readOptionalFinite(nextDims.d_p2_edif) ?? remaining / 2);
    const ratio = prevP1 / Math.max(0.5, prevP1 + prevP2);
    nextDims.d_p1_edif = Number(Math.max(0.5, remaining * ratio).toFixed(2));
    nextDims.d_p2_edif = Number(Math.max(0.5, remaining * (1 - ratio)).toFixed(2));
  } else if (spec.layoutKind === 'SPAN_3_POLES') {
    const halfEdif = Math.max(1.0, facadeLen / 2);
    if (p3) {
      const span23 = Math.hypot(p3.easting - p2.easting, p3.northing - p2.northing);
      const total = Math.max(2.0, span12 + span23);
      const ratioEsq = Math.max(0.25, Math.min(0.75, span12 / total));
      nextDims.d_p2_fim_esq = Number(Math.max(0.5, facadeLen * ratioEsq).toFixed(2));
      nextDims.d_p2_fim_dir = Number(Math.max(0.5, facadeLen * (1 - ratioEsq)).toFixed(2));
    } else {
      nextDims.d_p2_fim_esq = Number(halfEdif.toFixed(2));
      nextDims.d_p2_fim_dir = Number(halfEdif.toFixed(2));
    }
  }

  const hasCustomPoly = Boolean(
    record.customBuildingPolyUtm && record.customBuildingPolyUtm.length >= 3,
  );
  const dx = p2.easting - p1.easting;
  const dy = p2.northing - p1.northing;
  const azimuthDeg = Number((((Math.atan2(dx, dy) * 180) / Math.PI) + 360) % 360);

  return {
    record: {
      ...record,
      dimensions: nextDims,
      anchorEasting: hasCustomPoly
        ? record.anchorEasting
        : Number(((p1.easting + p2.easting) / 2).toFixed(3)),
      anchorNorthing: hasCustomPoly
        ? record.anchorNorthing
        : Number(((p1.northing + p2.northing) / 2).toFixed(3)),
      anchorElevation: hasCustomPoly
        ? record.anchorElevation
        : Number(((p1.elevation + p2.elevation) / 2).toFixed(2)),
      anchorAzimuthDeg: hasCustomPoly
        ? record.anchorAzimuthDeg
        : Number(azimuthDeg.toFixed(1)),
    },
    mappedSpanMeters: span12,
  };
}

export function computeClearanceFootprintUtm(
  record: ClearanceRecord,
  points: SurveyPoint[],
): ClearanceUtmFootprint {
  const spec = getClearanceSituation(record.situationNumber);
  const safety = evaluateClearanceSafety(record.dimensions);
  const sitStr = String(record.situationNumber).padStart(2, '0');
  const summaryText = `${record.code} SIT-${sitStr} | dBT=${safety.btDistanceM.toFixed(2)}m | dMT=${safety.mtDistanceM.toFixed(2)}m`;

  if (record.customBuildingPolyUtm && record.customBuildingPolyUtm.length >= 3) {
    const poly = record.customBuildingPolyUtm;
    const avgE = poly.reduce((acc, c) => acc + c.easting, 0) / poly.length;
    const avgN = poly.reduce((acc, c) => acc + c.northing, 0) / poly.length;

    let avancoPoly: Array<{ easting: number; northing: number }> | undefined;
    if (spec.hasAvanco) {
      const a = poly[0];
      const b = poly[1];
      const dx = b.easting - a.easting;
      const dy = b.northing - a.northing;
      const edgeLen = Math.max(0.5, Math.hypot(dx, dy));
      const ux = dx / edgeLen;
      const uy = dy / edgeLen;
      // Normal outward from building edge 0->1 away from centroid
      let nx = -uy;
      let ny = ux;
      const midE = (a.easting + b.easting) / 2;
      const midN = (a.northing + b.northing) / 2;
      if ((midE - avgE) * nx + (midN - avgN) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      const avProj = Math.max(0.4, Math.min(4, record.dimensions.d_avanco ?? 1.1));
      const margin = edgeLen * 0.22;
      const pStart = {
        easting: Number((a.easting + ux * margin).toFixed(3)),
        northing: Number((a.northing + uy * margin).toFixed(3)),
      };
      const pEnd = {
        easting: Number((b.easting - ux * margin).toFixed(3)),
        northing: Number((b.northing - uy * margin).toFixed(3)),
      };
      avancoPoly = [
        {
          easting: Number((pStart.easting + nx * avProj).toFixed(3)),
          northing: Number((pStart.northing + ny * avProj).toFixed(3)),
        },
        {
          easting: Number((pEnd.easting + nx * avProj).toFixed(3)),
          northing: Number((pEnd.northing + ny * avProj).toFixed(3)),
        },
        pEnd,
        pStart,
      ];
    }

    return {
      buildingPoly: poly,
      avancoPoly,
      labelAnchor: {
        easting: Number(avgE.toFixed(3)),
        northing: Number(avgN.toFixed(3)),
        elevation: record.anchorElevation,
      },
      unsafe: safety.unsafe,
      summaryText,
    };
  }

  // Use linked P1/P2 if present to align building parallel to street span
  const p1 = record.linkedPoles.P1
    ? points.find((p) => p.id === record.linkedPoles.P1)
    : undefined;
  const p2 = record.linkedPoles.P2
    ? points.find((p) => p.id === record.linkedPoles.P2)
    : undefined;

  let baseE = record.anchorEasting;
  let baseN = record.anchorNorthing;
  let baseZ = record.anchorElevation;
  let ux = Math.sin((record.anchorAzimuthDeg * Math.PI) / 180);
  let uy = Math.cos((record.anchorAzimuthDeg * Math.PI) / 180);

  if (p1 && p2) {
    baseE = (p1.easting + p2.easting) / 2;
    baseN = (p1.northing + p2.northing) / 2;
    baseZ = (p1.elevation + p2.elevation) / 2;
    const dx = p2.easting - p1.easting;
    const dy = p2.northing - p1.northing;
    const len = Math.max(1, Math.hypot(dx, dy));
    ux = dx / len;
    uy = dy / len;
  } else if (p2 || p1) {
    const ref = p2 ?? p1!;
    baseE = ref.easting;
    baseN = ref.northing;
    baseZ = ref.elevation;
  }

  // Normal pointing toward sidewalk/building respecting ladoEdificacao (ESQUERDO = left of P1->P2, DIREITO = right)
  const resolvedSide =
    record.ladoEdificacao ??
    (p1 && p2
      ? detectBuildingSideByCrossProduct(p1, p2, {
          easting: record.anchorEasting,
          northing: record.anchorNorthing,
        })
      : 'ESQUERDO');
  const sideSign = resolvedSide === 'DIREITO' ? -1 : 1;
  const nx = -uy * sideSign;
  const ny = ux * sideSign;

  const lengthM = Math.max(4, Math.min(35, record.dimensions.d_comp_edif ?? 12));
  const depthM = 6.5;
  const btSetback = readOptionalFinite(record.dimensions.d_rede_bt);
  const mtSetback = readOptionalFinite(record.dimensions.d_rede_mt);
  const realMinClearance =
    btSetback !== undefined && mtSetback !== undefined
      ? Math.min(btSetback, mtSetback)
      : btSetback ?? mtSetback ?? 1.5;
  const setbackM = Math.max(1.2, realMinClearance) + 1.1;

  const toUtm = (along: number, perp: number) => ({
    easting: Number((baseE + ux * along + nx * perp).toFixed(3)),
    northing: Number((baseN + uy * along + ny * perp).toFixed(3)),
  });

  const halfL = lengthM / 2;
  const buildingPoly = [
    toUtm(-halfL, setbackM),
    toUtm(halfL, setbackM),
    toUtm(halfL, setbackM + depthM),
    toUtm(-halfL, setbackM + depthM),
  ];

  let avancoPoly: Array<{ easting: number; northing: number }> | undefined;
  if (spec.hasAvanco) {
    const avProj = Math.max(0.5, Math.min(4, record.dimensions.d_avanco ?? 1.1));
    const avStart = -halfL * 0.45;
    const avEnd = halfL * 0.45;
    avancoPoly = [
      toUtm(avStart, Math.max(0.5, setbackM - avProj)),
      toUtm(avEnd, Math.max(0.5, setbackM - avProj)),
      toUtm(avEnd, setbackM),
      toUtm(avStart, setbackM),
    ];
  }

  const labelCenter = toUtm(0, setbackM + depthM / 2);

  return {
    buildingPoly,
    avancoPoly,
    labelAnchor: {
      easting: labelCenter.easting,
      northing: labelCenter.northing,
      elevation: baseZ,
    },
    unsafe: safety.unsafe,
    summaryText,
  };
}
