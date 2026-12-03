import {
  CEMIG_COLORS,
  type GuyWireType,
  type NetworkSpan,
  type PoleStatus,
  type SurveyPoint,
  type SwitchType,
} from '../../types/models';
import {
  formatSpanFullCableSummary,
  resolveSpanCables,
} from '../spanCables';
import { computeClearanceFootprintUtm } from '../clearanceTemplates';
import { findCemigBlockDefinition } from '../cemigBlocksCatalog';
import { latLngToUtm } from '../coords';
import {
  formatPoleCurbClearanceTag,
  formatPoleNumberBalloon,
  formatRemoEffortTag,
  formatRemoLuminaireTag,
  formatRemoPoleSpec,
  formatRemoSwitchTag,
  formatRemoTransformerTag,
  resolveRemovalAnnotation,
} from '../remoCemigFormatting';
import { planRealScaleSheets } from '../sheetPagination';
import { resolveLabelWorldOffset } from '../croquiViewport';
import type { ExportBundle } from './types';

function resolveLabelUtmOffset(
  labelOffsets:
    | Record<
        string,
        {
          worldOffsetX?: number;
          worldOffsetY?: number;
          dx?: number;
          dy?: number;
          dE?: number;
          dN?: number;
        }
      >
    | undefined,
  key: string,
): { dE: number; dN: number; moved: boolean } {
  const { worldOffsetX, worldOffsetY, hasCustomOffset } = resolveLabelWorldOffset(
    labelOffsets?.[key],
  );
  return {
    dE: worldOffsetX,
    dN: worldOffsetY,
    moved: hasCustomOffset,
  };
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function safeStatus(status?: PoleStatus): PoleStatus {
  if (
    status === 'IMPLANTAR' ||
    status === 'EXISTENTE' ||
    status === 'RETIRAR' ||
    status === 'DESLOCAR'
  ) {
    return status;
  }
  return 'EXISTENTE';
}

function resolveSafeUtm(
  easting: number | undefined,
  northing: number | undefined,
  lat: number | undefined,
  lng: number | undefined,
  utmZone = 23,
): { easting: number; northing: number } {
  const eOk = typeof easting === 'number' && Number.isFinite(easting) && easting > 1000;
  const nOk = typeof northing === 'number' && Number.isFinite(northing) && northing > 1000;
  if (eOk && nOk) {
    return { easting, northing };
  }
  const latOk = typeof lat === 'number' && Number.isFinite(lat) && Math.abs(lat) <= 90;
  const lngOk = typeof lng === 'number' && Number.isFinite(lng) && Math.abs(lng) <= 180;
  if (latOk && lngOk && (lat !== 0 || lng !== 0)) {
    const conv = latLngToUtm(lat, lng, utmZone || 23);
    return { easting: conv.easting, northing: conv.northing };
  }
  return { easting: safeNum(easting, 0), northing: safeNum(northing, 0) };
}

function rotateOffset(dx: number, dy: number, deg: number): [number, number] {
  if (!deg) return [dx, dy];
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [dx * c - dy * s, dx * s + dy * c];
}

function resolvePointGuyWireType(
  pt: Pick<SurveyPoint, 'guyWireType' | 'guyWire'>,
): GuyWireType | null {
  if (pt.guyWireType) return pt.guyWireType;
  const text = (pt.guyWire ?? '').toLowerCase();
  if (!text.trim()) return null;
  if (text.includes('subsolo') || text.includes('passeio')) {
    return 'SUBSOLO_PASSEIO';
  }
  return 'ANCORA_SOLO';
}

function resolveSpanDxfLayer(span: NetworkSpan): string {
  if (span.status === 'IMPLANTAR') return 'REDE_PROJETADA';
  if (span.status === 'RETIRAR') return 'REDE_RETIRAR';
  if (span.networkType === 'BT') return 'REDE_BT_EXISTENTE';
  return 'REDE_MT_EXISTENTE';
}

function layerForStatus(status: PoleStatus): string {
  switch (status) {
    case 'IMPLANTAR':
      return 'CEMIG_IMPLANTAR';
    case 'EXISTENTE':
      return 'CEMIG_EXISTENTE';
    case 'RETIRAR':
      return 'CEMIG_RETIRAR';
    case 'DESLOCAR':
      return 'CEMIG_DESLOCAR';
  }
}

function dxfLayerDef(name: string, aci: number): string {
  return [
    '0',
    'LAYER',
    '2',
    name,
    '70',
    '0',
    '62',
    String(aci),
    '6',
    'CONTINUOUS',
  ].join('\n');
}

function dxfCircleEntity(r: number): string[] {
  return [
    '0',
    'CIRCLE',
    '8',
    '0',
    '10',
    '0.0',
    '20',
    '0.0',
    '30',
    '0.0',
    '40',
    r.toFixed(3),
  ];
}

function dxfLineEntity(x1: number, y1: number, x2: number, y2: number): string[] {
  return [
    '0',
    'LINE',
    '8',
    '0',
    '10',
    x1.toFixed(3),
    '20',
    y1.toFixed(3),
    '30',
    '0.0',
    '11',
    x2.toFixed(3),
    '21',
    y2.toFixed(3),
    '31',
    '0.0',
  ];
}

function dxfSolidQuadEntity(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  x4: number,
  y4: number,
): string[] {
  return [
    '0',
    'SOLID',
    '8',
    '0',
    '10',
    x1.toFixed(3),
    '20',
    y1.toFixed(3),
    '30',
    '0.0',
    '11',
    x2.toFixed(3),
    '21',
    y2.toFixed(3),
    '31',
    '0.0',
    '12',
    x3.toFixed(3),
    '22',
    y3.toFixed(3),
    '32',
    '0.0',
    '13',
    x4.toFixed(3),
    '23',
    y4.toFixed(3),
    '33',
    '0.0',
  ];
}

function dxfPoleAttDefs(): string[] {
  const attDefs: Array<[string, number, string]> = [
    ['ID', 1.4, 'PT-000'],
    ['COTA_Z', -1.8, '0.00'],
    ['ESTRUTURA', -3.2, 'N1'],
    ['DESCRICAO', -4.6, 'POSTE'],
  ];
  const lines: string[] = [];
  for (const [tag, dy, defVal] of attDefs) {
    lines.push(
      '0',
      'ATTDEF',
      '8',
      '0',
      '10',
      '1.2',
      '20',
      String(dy),
      '30',
      '0.0',
      '40',
      '1.0',
      '1',
      defVal,
      '3',
      tag,
      '2',
      tag,
      '70',
      '0',
    );
  }
  return lines;
}

function dxfBlockHeader(name: string): string[] {
  return [
    '0',
    'BLOCK',
    '8',
    '0',
    '2',
    name,
    '70',
    '2',
    '10',
    '0.0',
    '20',
    '0.0',
    '30',
    '0.0',
  ];
}

type PoleBlockKind =
  | 'POSTE_MADEIRA'
  | 'POSTE_DT_EXIST'
  | 'POSTE_CIRC_EXIST'
  | 'POSTE_REMOVER'
  | 'POSTE_NOVO'
  | 'POSTE_DESLOCAR';

function dxfPoleBlock(kind: PoleBlockKind): string {
  const lines: string[] = [...dxfBlockHeader(kind)];

  if (kind === 'POSTE_MADEIRA') {
    // 1. Madeira (Existente): Círculo simples sem preenchimento e sem círculo interno
    lines.push(...dxfCircleEntity(0.7));
  } else if (kind === 'POSTE_DT_EXIST') {
    // 2. DT Existente: Retângulo vertical estreito ~1:2 sem preenchimento
    lines.push(
      ...dxfLineEntity(-0.4, -0.8, 0.4, -0.8),
      ...dxfLineEntity(0.4, -0.8, 0.4, 0.8),
      ...dxfLineEntity(0.4, 0.8, -0.4, 0.8),
      ...dxfLineEntity(-0.4, 0.8, -0.4, -0.8),
    );
  } else if (kind === 'POSTE_CIRC_EXIST') {
    // 3. Circular Existente: Dois círculos concêntricos sem preenchimento
    lines.push(...dxfCircleEntity(0.75), ...dxfCircleEntity(0.38));
  } else if (kind === 'POSTE_REMOVER') {
    // 4. Remover Existente: Dois círculos concêntricos + "X" diagonal ultrapassando o anel externo
    lines.push(
      ...dxfCircleEntity(0.75),
      ...dxfCircleEntity(0.38),
      ...dxfLineEntity(-0.85, -0.85, 0.85, 0.85),
      ...dxfLineEntity(0.85, -0.85, -0.85, 0.85),
    );
  } else if (kind === 'POSTE_NOVO') {
    // 5. Postes Novos: Dois círculos concêntricos com metade direita (180° entre r=0.38 e r=0.75) preenchida em sólido
    lines.push(...dxfCircleEntity(0.75), ...dxfCircleEntity(0.38));
    const segments = 12;
    const rIn = 0.38;
    const rOut = 0.75;
    for (let i = 0; i < segments; i++) {
      // Right half in XY: angle from -pi/2 (bottom) to +pi/2 (top)
      const a0 = -Math.PI / 2 + (i / segments) * Math.PI;
      const a1 = -Math.PI / 2 + ((i + 1) / segments) * Math.PI;
      const ix0 = Math.cos(a0) * rIn;
      const iy0 = Math.sin(a0) * rIn;
      const ox0 = Math.cos(a0) * rOut;
      const oy0 = Math.sin(a0) * rOut;
      const ix1 = Math.cos(a1) * rIn;
      const iy1 = Math.sin(a1) * rIn;
      const ox1 = Math.cos(a1) * rOut;
      const oy1 = Math.sin(a1) * rOut;
      // AutoCAD SOLID vertex order: p1(inner0), p2(outer0), p3(inner1), p4(outer1)
      lines.push(...dxfSolidQuadEntity(ix0, iy0, ox0, oy0, ix1, iy1, ox1, oy1));
    }
  } else if (kind === 'POSTE_DESLOCAR') {
    // 5b. Poste a Deslocar: Dois círculos concêntricos + seta horizontal de remanejamento
    lines.push(
      ...dxfCircleEntity(0.75),
      ...dxfCircleEntity(0.38),
      ...dxfLineEntity(-1.05, 0.0, 1.05, 0.0),
      ...dxfLineEntity(0.65, 0.35, 1.05, 0.0),
      ...dxfLineEntity(0.65, -0.35, 1.05, 0.0),
    );
  }

  lines.push(...dxfPoleAttDefs(), '0', 'ENDBLK');
  return lines.join('\n');
}

function dxfTreeBlock(name = 'ARVORE_PODA'): string {
  const lines: string[] = [...dxfBlockHeader(name)];

  // 6. Árvores: Contorno orgânico irregular/ramificado de folhagem vista de cima + nervuras internas
  const numPts = 24;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < numPts; i++) {
    const theta = (i / numPts) * Math.PI * 2;
    const lobe = 1.25 + 0.28 * Math.sin(theta * 5) + 0.12 * Math.cos(theta * 3);
    pts.push([Math.cos(theta) * lobe, Math.sin(theta) * lobe]);
  }
  for (let i = 0; i < numPts; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % numPts];
    lines.push(...dxfLineEntity(x1, y1, x2, y2));
  }

  // Center trunk + 6 radial branches/veins
  lines.push(...dxfCircleEntity(0.14));
  for (let b = 0; b < 6; b++) {
    const ang = (b / 6) * Math.PI * 2 + 0.25;
    const bx = Math.cos(ang) * 0.92;
    const by = Math.sin(ang) * 0.92;
    const mx = Math.cos(ang) * 0.52;
    const my = Math.sin(ang) * 0.52;
    const fx = Math.cos(ang + 0.42) * 0.86;
    const fy = Math.sin(ang + 0.42) * 0.86;
    lines.push(...dxfLineEntity(0, 0, bx, by), ...dxfLineEntity(mx, my, fx, fy));
  }

  const attDefs: Array<[string, number, string]> = [
    ['CODIGO', 1.6, 'PD-000'],
    ['ESPECIE', -1.8, 'ARVORE'],
    ['TIPO_PODA', -3.1, 'LEVE'],
    ['DIST_MT_BT', -4.4, '1.0/0.5m'],
  ];
  for (const [tag, dy, defVal] of attDefs) {
    lines.push(
      '0',
      'ATTDEF',
      '8',
      '0',
      '10',
      '1.6',
      '20',
      String(dy),
      '30',
      '0.0',
      '40',
      '0.85',
      '1',
      defVal,
      '3',
      tag,
      '2',
      tag,
      '70',
      '0',
    );
  }

  lines.push('0', 'ENDBLK');
  return lines.join('\n');
}

function dxfEquipmentBlocks(): string {
  const blocks: string[] = [];

  // 7. Estai de Âncora / Solo: Linha + 3 barras transversais decrescentes
  blocks.push(
    [
      ...dxfBlockHeader('ESTAI_ANCORA'),
      ...dxfLineEntity(0, 0, 2.2, 0),
      ...dxfLineEntity(1.6, -0.55, 1.6, 0.55),
      ...dxfLineEntity(1.9, -0.38, 1.9, 0.38),
      ...dxfLineEntity(2.2, -0.2, 2.2, 0.2),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 8. Estai de Subsolo / Passeio: Linha terminando em U quadrado
  blocks.push(
    [
      ...dxfBlockHeader('ESTAI_SUBSOLO'),
      ...dxfLineEntity(0, 0, 1.8, 0),
      ...dxfLineEntity(2.3, -0.5, 1.8, -0.5),
      ...dxfLineEntity(1.8, -0.5, 1.8, 0.5),
      ...dxfLineEntity(1.8, 0.5, 2.3, 0.5),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 9. Transformador (▼) com proteção / para-raios nas derivações
  blocks.push(
    [
      ...dxfBlockHeader('TRAFO_CEMIG'),
      ...dxfLineEntity(0, 0, 0, 0.6),
      ...dxfLineEntity(-0.75, 0.45, 0.75, 0.45),
      ...dxfLineEntity(0.75, 0.45, 0, -0.85),
      ...dxfLineEntity(0, -0.85, -0.75, 0.45),
      // Para-raios esquerda/direita
      ...dxfLineEntity(-0.55, 0.2, -0.85, 0.55),
      ...dxfLineEntity(-0.85, 0.55, -0.6, 0.6),
      ...dxfLineEntity(-0.6, 0.6, -0.85, 0.95),
      ...dxfLineEntity(0.55, 0.2, 0.85, 0.55),
      ...dxfLineEntity(0.85, 0.55, 0.6, 0.6),
      ...dxfLineEntity(0.6, 0.6, 0.85, 0.95),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 10-12. Chaves (Faca, Fusível, Câmara de Extinção) com marcador '+'
  const switchSpecs: Array<{
    name: string;
    variant: SwitchType;
  }> = [
    { name: 'CHAVE_FACA', variant: 'CHAVE_FACA' },
    { name: 'CHAVE_FUSIVEL', variant: 'CHAVE_FUSIVEL' },
    { name: 'CHAVE_CAMARA', variant: 'CHAVE_CAMARA_EXTINCAO' },
  ];
  for (const sw of switchSpecs) {
    const swLines = [
      ...dxfBlockHeader(sw.name),
      ...dxfLineEntity(0, 0, 0.5, 0),
      // Terminais circulares
      '0',
      'CIRCLE',
      '8',
      '0',
      '10',
      '0.5',
      '20',
      '0.0',
      '30',
      '0.0',
      '40',
      '0.16',
      '0',
      'CIRCLE',
      '8',
      '0',
      '10',
      '1.7',
      '20',
      '0.0',
      '30',
      '0.0',
      '40',
      '0.16',
      ...dxfLineEntity(1.86, 0, 2.2, 0),
      // Lâmina aberta
      ...dxfLineEntity(0.62, 0.1, 1.55, 0.85),
      // Marcador lateral '+'
      ...dxfLineEntity(1.1, -0.45, 1.1, -0.95),
      ...dxfLineEntity(0.85, -0.7, 1.35, -0.7),
    ];
    if (sw.variant === 'CHAVE_FUSIVEL') {
      swLines.push(
        ...dxfLineEntity(0.85, 0.55, 1.35, 0.95),
        ...dxfLineEntity(0.98, 0.38, 1.48, 0.78),
        ...dxfLineEntity(0.85, 0.55, 0.98, 0.38),
        ...dxfLineEntity(1.35, 0.95, 1.48, 0.78),
      );
    } else if (sw.variant === 'CHAVE_CAMARA_EXTINCAO') {
      swLines.push(
        '0',
        'CIRCLE',
        '8',
        '0',
        '10',
        '1.55',
        '20',
        '0.85',
        '30',
        '0.0',
        '40',
        '0.28',
      );
    }
    swLines.push('0', 'ENDBLK');
    blocks.push(swLines.join('\n'));
  }

  // 8b. Estai Contra-Poste / Passeio (alias explícito)
  blocks.push(
    [
      ...dxfBlockHeader('ESTAI_CONTRA_POSTE'),
      ...dxfLineEntity(0, 0, 1.8, 0),
      ...dxfLineEntity(2.3, -0.5, 1.8, -0.5),
      ...dxfLineEntity(1.8, -0.5, 1.8, 0.5),
      ...dxfLineEntity(1.8, 0.5, 2.3, 0.5),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 13. Para-raios MT e BT
  for (const prName of ['PARA_RAIOS_MT', 'PARA_RAIOS_BT']) {
    blocks.push(
      [
        ...dxfBlockHeader(prName),
        ...dxfLineEntity(0, 0, 0, 0.55),
        ...dxfLineEntity(-0.25, 0.55, 0.25, 0.9),
        ...dxfLineEntity(0.25, 0.9, -0.25, 1.15),
        ...dxfLineEntity(-0.25, 1.15, 0.25, 1.45),
        ...dxfLineEntity(-0.4, 1.5, 0.4, 1.5),
        '0',
        'ENDBLK',
      ].join('\n'),
    );
  }

  // 14. Aterramento (Símbolo Terra)
  blocks.push(
    [
      ...dxfBlockHeader('ATERRAMENTO'),
      ...dxfLineEntity(0, 0, 0, -0.75),
      ...dxfLineEntity(-0.55, -0.75, 0.55, -0.75),
      ...dxfLineEntity(-0.38, -1.05, 0.38, -1.05),
      ...dxfLineEntity(-0.2, -1.35, 0.2, -1.35),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 15. Religador Automático (RA)
  blocks.push(
    [
      ...dxfBlockHeader('RELIGADOR'),
      ...dxfLineEntity(-0.65, -0.65, 0.65, -0.65),
      ...dxfLineEntity(0.65, -0.65, 0.65, 0.65),
      ...dxfLineEntity(0.65, 0.65, -0.65, 0.65),
      ...dxfLineEntity(-0.65, 0.65, -0.65, -0.65),
      ...dxfLineEntity(-0.65, -0.65, 0.65, 0.65),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 16. Medição BIT
  blocks.push(
    [
      ...dxfBlockHeader('MEDICAO_BIT'),
      ...dxfCircleEntity(0.65),
      ...dxfLineEntity(-0.45, 0, 0.45, 0),
      ...dxfLineEntity(0, -0.45, 0, 0.45),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 17. Seccionamento BT
  blocks.push(
    [
      ...dxfBlockHeader('SECCIONAMENTO_BT'),
      ...dxfLineEntity(-0.7, 0, 0.7, 0),
      ...dxfLineEntity(0, -0.45, 0, 0.45),
      ...dxfCircleEntity(0.22),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 18. Luminária LED
  blocks.push(
    [
      ...dxfBlockHeader('LUMINARIA_LED'),
      ...dxfLineEntity(0, 0, -1.3, 1.1),
      ...dxfCircleEntity(0.32),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 19. Seta de Norte
  blocks.push(
    [
      ...dxfBlockHeader('SETA_NORTE'),
      ...dxfCircleEntity(0.95),
      ...dxfLineEntity(0, -0.8, 0, 0.9),
      ...dxfLineEntity(-0.35, 0.25, 0, 0.9),
      ...dxfLineEntity(0.35, 0.25, 0, 0.9),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 20. Fluxo Circuito
  blocks.push(
    [
      ...dxfBlockHeader('FLUXO_CIRCUITO'),
      ...dxfLineEntity(-1.2, 0, 1.2, 0),
      ...dxfLineEntity(0.6, 0.45, 1.2, 0),
      ...dxfLineEntity(0.6, -0.45, 1.2, 0),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 21. Edificação Bloco
  blocks.push(
    [
      ...dxfBlockHeader('EDIFICACAO_BLOCO'),
      ...dxfLineEntity(-1.1, -0.75, 1.1, -0.75),
      ...dxfLineEntity(1.1, -0.75, 1.1, 0.75),
      ...dxfLineEntity(1.1, 0.75, -1.1, 0.75),
      ...dxfLineEntity(-1.1, 0.75, -1.1, -0.75),
      ...dxfLineEntity(-1.1, -0.75, 1.1, 0.75),
      ...dxfLineEntity(-1.1, 0.75, 1.1, -0.75),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  // 22. Seta de Esforço Resultante (daN)
  blocks.push(
    [
      ...dxfBlockHeader('EFFORT_ARROW'),
      ...dxfLineEntity(0, 0, 2.4, 0),
      ...dxfLineEntity(1.75, 0.42, 2.4, 0),
      ...dxfLineEntity(1.75, -0.42, 2.4, 0),
      '0',
      'ENDBLK',
    ].join('\n'),
  );

  return blocks.join('\n');
}

function resolveDxfPoleBlock(pt: SurveyPoint): {
  blockName: PoleBlockKind;
  aci: number;
} {
  if (pt.status === 'RETIRAR') {
    return { blockName: 'POSTE_REMOVER', aci: 3 }; // Verde
  }
  if (pt.status === 'IMPLANTAR') {
    return { blockName: 'POSTE_NOVO', aci: 1 }; // Vermelho
  }
  if (pt.status === 'DESLOCAR') {
    return { blockName: 'POSTE_DESLOCAR', aci: 30 }; // Laranja
  }
  if (pt.poleType === 'MADEIRA') {
    return { blockName: 'POSTE_MADEIRA', aci: 5 }; // Azul
  }
  if (pt.poleType === 'DUPLO_T') {
    return { blockName: 'POSTE_DT_EXIST', aci: 5 }; // Azul
  }
  return { blockName: 'POSTE_CIRC_EXIST', aci: 5 }; // Azul
}

function cleanDxfText(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\u00B0\u00B1\u00B2\u00B3\u00B5\u00D8\u00F8]/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function generateDxfString(bundle: ExportBundle): string {
  const { points = [], spans = [], prunings = [], serviceDrops = [] } = bundle;
  const fallbackZone = bundle.project?.utmZone || 23;

  const safeCoordsByPointId = new Map<
    string,
    { easting: number; northing: number; elevation: number }
  >();
  for (const pt of points) {
    const u = resolveSafeUtm(
      pt.easting,
      pt.northing,
      pt.lat,
      pt.lng,
      pt.utmZone || fallbackZone,
    );
    safeCoordsByPointId.set(pt.id, {
      easting: u.easting,
      northing: u.northing,
      elevation: safeNum(pt.elevation, 0),
    });
  }

  let minE = Infinity;
  let minN = Infinity;
  let maxE = -Infinity;
  let maxN = -Infinity;

  for (const pt of points) {
    const u = safeCoordsByPointId.get(pt.id)!;
    if (u.easting < minE) minE = u.easting;
    if (u.northing < minN) minN = u.northing;
    if (u.easting > maxE) maxE = u.easting;
    if (u.northing > maxN) maxN = u.northing;
  }
  for (const pd of prunings) {
    const u = resolveSafeUtm(pd.easting, pd.northing, pd.lat, pd.lng, fallbackZone);
    if (u.easting < minE) minE = u.easting;
    if (u.northing < minN) minN = u.northing;
    if (u.easting > maxE) maxE = u.easting;
    if (u.northing > maxN) maxN = u.northing;
  }
  for (const blk of bundle.cemigBlocks ?? []) {
    const u = resolveSafeUtm(blk.easting, blk.northing, blk.lat, blk.lng, fallbackZone);
    if (u.easting < minE) minE = u.easting;
    if (u.northing < minN) minN = u.northing;
    if (u.easting > maxE) maxE = u.easting;
    if (u.northing > maxN) maxN = u.northing;
  }
  if (!Number.isFinite(minE)) {
    minE = 0;
    minN = 0;
    maxE = 100;
    maxN = 100;
  }

  const out: string[] = [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$ACADVER',
    '1',
    'AC1009',
    '9',
    '$INSUNITS',
    '70',
    '6', // Meters
    '9',
    '$EXTMIN',
    '10',
    minE.toFixed(3),
    '20',
    minN.toFixed(3),
    '30',
    '0.0',
    '9',
    '$EXTMAX',
    '10',
    maxE.toFixed(3),
    '20',
    maxN.toFixed(3),
    '30',
    '1500.0',
    '0',
    'ENDSEC',
    // TABLES (LTYPE, LAYER, STYLE — AutoCAD R12/2000 & Civil 3D compliant)
    '0',
    'SECTION',
    '2',
    'TABLES',
    '0',
    'TABLE',
    '2',
    'LTYPE',
    '70',
    '3',
    '0',
    'LTYPE',
    '2',
    'CONTINUOUS',
    '70',
    '0',
    '3',
    'Solid line',
    '72',
    '65',
    '73',
    '0',
    '40',
    '0.0',
    '0',
    'LTYPE',
    '2',
    'DASHED',
    '70',
    '0',
    '3',
    'Dashed __ __ __',
    '72',
    '65',
    '73',
    '2',
    '40',
    '1.5',
    '49',
    '1.0',
    '49',
    '-0.5',
    '0',
    'LTYPE',
    '2',
    'CENTER',
    '70',
    '0',
    '3',
    'Center ____ _ ____',
    '72',
    '65',
    '73',
    '4',
    '40',
    '2.4',
    '49',
    '1.5',
    '49',
    '-0.3',
    '49',
    '0.3',
    '49',
    '-0.3',
    '0',
    'ENDTAB',
    '0',
    'TABLE',
    '2',
    'STYLE',
    '70',
    '1',
    '0',
    'STYLE',
    '2',
    'STANDARD',
    '70',
    '0',
    '40',
    '0.0',
    '41',
    '1.0',
    '50',
    '0.0',
    '71',
    '0',
    '42',
    '0.8',
    '3',
    'txt',
    '4',
    '',
    '0',
    'ENDTAB',
    '0',
    'TABLE',
    '2',
    'LAYER',
    '70',
    '25',
    dxfLayerDef('CEMIG_IMPLANTAR', 1), // Vermelho
    dxfLayerDef('CEMIG_EXISTENTE', 5), // Azul
    dxfLayerDef('CEMIG_RETIRAR', 3), // Verde
    dxfLayerDef('CEMIG_DESLOCAR', 30), // Laranja
    dxfLayerDef('REDE_PROJETADA', 1), // Vermelho
    dxfLayerDef('REDE_MT_EXISTENTE', 5), // Azul
    dxfLayerDef('REDE_BT_EXISTENTE', 5), // Azul
    dxfLayerDef('REDE_RETIRAR', 3), // Verde
    dxfLayerDef('CERCAS', 5), // Cercas FAF / FAL
    dxfLayerDef('ESTAIS', 5), // Estais Âncora / Subsolo
    dxfLayerDef('TRANSFORMADORES', 5), // Transformadores + Para-raios
    dxfLayerDef('CHAVES', 5), // Chaves Faca / Fusível / Câmara / Religador / Secc BT
    dxfLayerDef('CEMIG_PROTECAO', 6), // Para-raios MT/BT e Aterramento
    dxfLayerDef('CEMIG_BLOCOS', 7), // Blocos Técnicos CEMIG inseridos manualmente e Medição BIT
    dxfLayerDef('CEMIG_IP', 2), // Iluminação Pública (Luminárias LED/VS)
    dxfLayerDef('VIAS_MEIO_FIO', 7), // Traçados de Ruas / Meio-Fio desenhados sobre satélite
    dxfLayerDef('EDIFICACAO_LOTE', 8), // Edificações / Lotes desenhados
    dxfLayerDef('DIVISAS_DESENHO', 4), // Cercas / Divisas vetorizadas
    dxfLayerDef('CEMIG_TEXTOS', 7), // Branco/Preto
    dxfLayerDef('CEMIG_COTAS', 2), // Amarelo
    dxfLayerDef('CEMIG_PODAS', 3), // Verde
    dxfLayerDef('PODAS_ARBORIZACAO', 3), // Verde
    dxfLayerDef('AFASTAMENTO_EDIFICACAO', 6), // Magenta (ou Vermelho por entidade se inseguro)
    dxfLayerDef('CEMIG_RAMAIS', 4), // Ciano
    dxfLayerDef('PRANCHAS_ARTICULACAO', 6), // Articulações e linhas de corte de folhas (1:1000)
    '0',
    'ENDTAB',
    '0',
    'ENDSEC',
    // BLOCKS (office poles, trees, estais, transformers, switches)
    '0',
    'SECTION',
    '2',
    'BLOCKS',
    dxfPoleBlock('POSTE_MADEIRA'),
    dxfPoleBlock('POSTE_DT_EXIST'),
    dxfPoleBlock('POSTE_CIRC_EXIST'),
    dxfPoleBlock('POSTE_REMOVER'),
    dxfPoleBlock('POSTE_NOVO'),
    dxfPoleBlock('POSTE_DESLOCAR'),
    dxfTreeBlock('ARVORE_PODA'),
    dxfEquipmentBlocks(),
    '0',
    'ENDSEC',
    // ENTITIES
    '0',
    'SECTION',
    '2',
    'ENTITIES',
  ];

  const labelOffsets = bundle.project?.croquiSettings?.labelOffsets;

  // Responsible Surveyor Metadata Text Header in CEMIG_TEXTOS
  const surv = bundle.project.surveyor;
  const respName = surv?.fullName || bundle.project.responsibleEngineer;
  const respCre = surv?.registryNumber || bundle.project.crea;
  if (respName || respCre || surv?.equipment) {
    out.push(
      '0',
      'TEXT',
      '8',
      'CEMIG_TEXTOS',
      '62',
      '7',
      '10',
      minE.toFixed(3),
      '20',
      (maxN + 6.0).toFixed(3),
      '30',
      '0.0',
      '40',
      '1.0',
      '1',
      cleanDxfText(
        `SERVICO: ${bundle.project.name} | RESP. TECNICO: ${respName || '-'} | CREA/CFT: ${respCre || '-'} | EQUIP: ${surv?.equipment || '-'}`,
      ),
    );
  }

  // Insert poles as BLOCK INSERT + ATTRIBs + Remo/CEMIG composite tags
  for (const pt of points) {
    const ptStatus = safeStatus(pt.status);
    const ptCoords = safeCoordsByPointId.get(pt.id)!;
    const layer = layerForStatus(ptStatus);
    const { blockName, aci } = resolveDxfPoleBlock({ ...pt, status: ptStatus });
    const e = ptCoords.easting.toFixed(3);
    const n = ptCoords.northing.toFixed(3);
    const z = ptCoords.elevation.toFixed(3);
    const structStr = [pt.structureMt, pt.structureBt].filter(Boolean).join('/') || '-';
    const remoPoleSpec = formatRemoPoleSpec(pt);
    const remoLum = formatRemoLuminaireTag(pt);
    const remoTrafo = formatRemoTransformerTag(pt);
    const descStr = cleanDxfText(
      `${remoPoleSpec} ${remoLum ?? ''} ${remoTrafo ? `Trafo ${remoTrafo}` : ''}`.trim(),
    );

    out.push(
      '0',
      'INSERT',
      '8',
      layer,
      '62',
      String(aci),
      '2',
      blockName,
      '10',
      e,
      '20',
      n,
      '30',
      z,
      '41',
      '1.0',
      '42',
      '1.0',
      '43',
      '1.0',
      '66',
      '1',
    );

    const attrs: Array<[string, string, number]> = [
      ['ID', pt.code || `PT-${pt.sequenceNumber}`, 1.4],
      ['COTA_Z', ptCoords.elevation.toFixed(2), -1.8],
      ['ESTRUTURA', structStr, -3.2],
      ['DESCRICAO', descStr, -4.6],
    ];
    for (const [tag, val, dy] of attrs) {
      out.push(
        '0',
        'ATTRIB',
        '8',
        'CEMIG_TEXTOS',
        '10',
        (ptCoords.easting + 1.2).toFixed(3),
        '20',
        (ptCoords.northing + dy).toFixed(3),
        '30',
        z,
        '40',
        '0.95',
        '1',
        cleanDxfText(val),
        '2',
        tag,
        '70',
        '0',
      );
    }
    out.push('0', 'SEQEND');

    const poleOff = resolveLabelUtmOffset(labelOffsets, `pole:${pt.id}`);
    const poleLblE = poleOff.moved
      ? ptCoords.easting + poleOff.dE
      : ptCoords.easting + 1.2;
    const poleLblN = poleOff.moved
      ? ptCoords.northing + poleOff.dN
      : ptCoords.northing + 0.2;
    if (poleOff.moved) {
      out.push(
        '0',
        'LINE',
        '8',
        'CEMIG_COTAS',
        '62',
        String(aci),
        '10',
        e,
        '20',
        n,
        '30',
        z,
        '11',
        poleLblE.toFixed(3),
        '21',
        poleLblN.toFixed(3),
        '31',
        z,
      );
    }

    out.push(
      '0',
      'TEXT',
      '8',
      'CEMIG_COTAS',
      '10',
      poleLblE.toFixed(3),
      '20',
      poleLblN.toFixed(3),
      '30',
      z,
      '40',
      '0.85',
      '1',
      cleanDxfText(`${pt.code || 'PT'} (Z=${ptCoords.elevation.toFixed(2)}m)`),
    );

    const curbTag = formatPoleCurbClearanceTag(pt);
    if (curbTag) {
      const curbOff = resolveLabelUtmOffset(labelOffsets, `curb:${pt.id}`);
      const curbE = curbOff.moved
        ? ptCoords.easting + curbOff.dE
        : ptCoords.easting + 2.2;
      const curbN = curbOff.moved
        ? ptCoords.northing + curbOff.dN
        : ptCoords.northing - 2.6;
      out.push(
        '0',
        'LINE',
        '8',
        'CEMIG_COTAS',
        '62',
        curbTag.isAlert ? '1' : '4',
        '10',
        e,
        '20',
        n,
        '30',
        z,
        '11',
        curbE.toFixed(3),
        '21',
        curbN.toFixed(3),
        '31',
        z,
        '0',
        'TEXT',
        '8',
        'CEMIG_COTAS',
        '62',
        curbTag.isAlert ? '1' : '4',
        '10',
        curbE.toFixed(3),
        '20',
        curbN.toFixed(3),
        '30',
        z,
        '40',
        '0.72',
        '1',
        cleanDxfText(curbTag.text),
      );
    }

    // Remo / CEMIG board pole tags: balloon (01) + UTM for IMPLANTAR, height-load (11-300DT) for EXISTENTE, reason for RETIRAR
    if (ptStatus === 'IMPLANTAR') {
      const balloon = formatPoleNumberBalloon(pt.sequenceNumber);
      out.push(
        '0',
        'CIRCLE',
        '8',
        'CEMIG_IMPLANTAR',
        '62',
        '1',
        '10',
        (ptCoords.easting - 1.6).toFixed(3),
        '20',
        (ptCoords.northing + 2.0).toFixed(3),
        '30',
        z,
        '40',
        '0.85',
        '0',
        'TEXT',
        '8',
        'CEMIG_IMPLANTAR',
        '62',
        '1',
        '10',
        (ptCoords.easting - 1.95).toFixed(3),
        '20',
        (ptCoords.northing + 1.65).toFixed(3),
        '30',
        z,
        '40',
        '0.7',
        '1',
        balloon,
        '0',
        'TEXT',
        '8',
        'CEMIG_COTAS',
        '62',
        '7',
        '10',
        (ptCoords.easting + 1.2).toFixed(3),
        '20',
        (ptCoords.northing + 1.35).toFixed(3),
        '30',
        z,
        '40',
        '0.65',
        '1',
        cleanDxfText(`${remoPoleSpec} X=${e} Y=${n}`),
      );
    } else if (ptStatus === 'RETIRAR') {
      out.push(
        '0',
        'TEXT',
        '8',
        'CEMIG_RETIRAR',
        '62',
        '3',
        '10',
        (ptCoords.easting + 1.2).toFixed(3),
        '20',
        (ptCoords.northing + 1.35).toFixed(3),
        '30',
        z,
        '40',
        '0.7',
        '1',
        cleanDxfText(`${remoPoleSpec} | ${resolveRemovalAnnotation(pt)}`),
      );
    } else {
      out.push(
        '0',
        'TEXT',
        '8',
        'CEMIG_TEXTOS',
        '62',
        String(aci),
        '10',
        (ptCoords.easting + 1.2).toFixed(3),
        '20',
        (ptCoords.northing + 1.35).toFixed(3),
        '30',
        z,
        '40',
        '0.75',
        '1',
        cleanDxfText(remoPoleSpec),
      );
    }

    // Pole Equipment Inserts on dedicated CEMIG CAD layers with composite rotation & scale
    const rot = safeNum(pt.blockRotationDeg, 0);
    const scl = Math.max(0.5, safeNum(pt.blockScale, 1));
    const sclStr = scl.toFixed(2);
    const pushPoleAttach = (
      attachLayer: string,
      attachBlock: string,
      dx: number,
      dy: number,
      angleDeg = rot,
    ) => {
      const [rx, ry] = rotateOffset(dx * scl, dy * scl, rot);
      out.push(
        '0',
        'INSERT',
        '8',
        attachLayer,
        '62',
        String(aci),
        '2',
        attachBlock,
        '10',
        (ptCoords.easting + rx).toFixed(3),
        '20',
        (ptCoords.northing + ry).toFixed(3),
        '30',
        z,
        '41',
        sclStr,
        '42',
        sclStr,
        '43',
        sclStr,
        '50',
        String(((Math.round(safeNum(angleDeg, 0)) % 360) + 360) % 360),
      );
    };

    const gwType = resolvePointGuyWireType(pt);
    if (gwType) {
      pushPoleAttach(
        'ESTAIS',
        gwType === 'SUBSOLO_PASSEIO' ? 'ESTAI_SUBSOLO' : 'ESTAI_ANCORA',
        0,
        0,
        safeNum(pt.guyWireAzimuthDeg, 45) + rot,
      );
    }

    const effTag = formatRemoEffortTag(pt.resultantEffortDaN);
    if (effTag) {
      const effAz = safeNum(pt.resultantEffortAzimuthDeg, safeNum(pt.guyWireAzimuthDeg, 35)) + rot;
      pushPoleAttach('ESTAIS', 'EFFORT_ARROW', 0, 0, effAz);
      const [ex, ey] = rotateOffset(2.7 * scl, 0, effAz);
      out.push(
        '0',
        'TEXT',
        '8',
        'ESTAIS',
        '62',
        String(aci),
        '10',
        (ptCoords.easting + ex).toFixed(3),
        '20',
        (ptCoords.northing + ey).toFixed(3),
        '30',
        z,
        '40',
        '0.7',
        '1',
        cleanDxfText(effTag),
      );
    }

    if (pt.transformerKva) {
      const [lx, ly] = rotateOffset(-1.4 * scl, -2.3 * scl, rot);
      const phStr =
        pt.transformerPhase === 'MONOFASICO'
          ? '1F '
          : pt.transformerPhase === 'TRIFASICO'
            ? '3F '
            : '';
      const catStr =
        pt.transformerCategory === 'EXCLUSIVO'
          ? ' EXCL'
          : pt.transformerCategory === 'CHAVE_DESLOCADA'
            ? ' CH.DESL'
            : '';
      const trafoLabel = pt.transformerCode
        ? pt.transformerCode
        : `${phStr}${pt.transformerKva} kVA${catStr}${pt.hasSurgeArrester !== false ? ' + PR' : ''}`;
      pushPoleAttach('TRANSFORMADORES', 'TRAFO_CEMIG', -1.4, -1.1, rot);
      out.push(
        '0',
        'TEXT',
        '8',
        'TRANSFORMADORES',
        '62',
        String(aci),
        '10',
        (ptCoords.easting + lx).toFixed(3),
        '20',
        (ptCoords.northing + ly).toFixed(3),
        '30',
        z,
        '40',
        '0.75',
        '1',
        cleanDxfText(trafoLabel),
      );
    }

    if (pt.hasSurgeArrester && !pt.transformerKva) {
      pushPoleAttach('CEMIG_PROTECAO', 'PARA_RAIOS_MT', -1.2, 0.8, rot);
    }
    if (pt.hasSurgeArresterBt) {
      pushPoleAttach('CEMIG_PROTECAO', 'PARA_RAIOS_BT', 1.3, -1.2, rot);
    }
    if (pt.grounding) {
      pushPoleAttach('CEMIG_PROTECAO', 'ATERRAMENTO', 0, -1.2, rot);
    }

    if (pt.switchType) {
      const swBlock =
        pt.switchType === 'CHAVE_FUSIVEL'
          ? 'CHAVE_FUSIVEL'
          : pt.switchType === 'CHAVE_CAMARA_EXTINCAO'
            ? 'CHAVE_CAMARA'
            : 'CHAVE_FACA';
      const swText = formatRemoSwitchTag(pt) || swBlock;
      const [sx, sy] = rotateOffset(1.0 * scl, 2.3 * scl, rot);
      pushPoleAttach('CHAVES', swBlock, 1.0, 1.2, rot);
      out.push(
        '0',
        'TEXT',
        '8',
        'CHAVES',
        '62',
        String(aci),
        '10',
        (ptCoords.easting + sx).toFixed(3),
        '20',
        (ptCoords.northing + sy).toFixed(3),
        '30',
        z,
        '40',
        '0.7',
        '1',
        cleanDxfText(swText),
      );
    }

    if (pt.specialEquipment?.includes('RELIGADOR')) {
      pushPoleAttach('CHAVES', 'RELIGADOR', 1.5, 0.2, rot);
    }
    if (pt.specialEquipment?.includes('MEDICAO_BIT')) {
      pushPoleAttach('CEMIG_BLOCOS', 'MEDICAO_BIT', -1.5, 1.4, rot);
    }
    if (pt.hasBtSectioning) {
      pushPoleAttach('CHAVES', 'SECCIONAMENTO_BT', 0, 1.4, rot);
    }

    // Public Lighting Luminaire vector arm + label on CEMIG_IP layer
    if (pt.luminaireType || pt.luminairePowerW || pt.luminaireCode) {
      const lumLabel = remoLum || `${pt.luminaireModel ?? 'LED'} ${pt.luminairePowerW ?? 150}W`;
      const [ax, ay] = rotateOffset(-1.6 * scl, -1.3 * scl, rot);
      const [tx, ty] = rotateOffset(-1.9 * scl, -2.1 * scl, rot);
      const armX = (ptCoords.easting + ax).toFixed(3);
      const armY = (ptCoords.northing + ay).toFixed(3);
      pushPoleAttach('CEMIG_IP', 'LUMINARIA_LED', 0, 0, rot);
      out.push(
        '0',
        'LINE',
        '8',
        'CEMIG_IP',
        '62',
        String(aci),
        '10',
        e,
        '20',
        n,
        '30',
        z,
        '11',
        armX,
        '21',
        armY,
        '31',
        z,
        '0',
        'CIRCLE',
        '8',
        'CEMIG_IP',
        '62',
        String(aci),
        '10',
        armX,
        '20',
        armY,
        '30',
        z,
        '40',
        '0.35',
        '0',
        'TEXT',
        '8',
        'CEMIG_IP',
        '62',
        String(aci),
        '10',
        (ptCoords.easting + tx).toFixed(3),
        '20',
        (ptCoords.northing + ty).toFixed(3),
        '30',
        z,
        '40',
        '0.65',
        '1',
        cleanDxfText(lumLabel),
      );
    }
  }

  // Network Spans (3D LINE + MT/BT cable specs on dedicated layers)
  for (const sp of spans) {
    const a = safeCoordsByPointId.get(sp.fromPointId);
    const b = safeCoordsByPointId.get(sp.toPointId);
    if (!a || !b) continue;
    const spanLayer = resolveSpanDxfLayer(sp);
    const aci = CEMIG_COLORS[safeStatus(sp.status)].dxfAci;
    const { mt, bt } = resolveSpanCables(sp);
    const fullCableSummary = formatSpanFullCableSummary(sp);
    const lenM = safeNum(
      sp.lengthM,
      Math.hypot(b.easting - a.easting, b.northing - a.northing),
    );

    out.push(
      '0',
      'LINE',
      '8',
      spanLayer,
      '62',
      String(aci),
      '10',
      a.easting.toFixed(3),
      '20',
      a.northing.toFixed(3),
      '30',
      a.elevation.toFixed(3),
      '11',
      b.easting.toFixed(3),
      '21',
      b.northing.toFixed(3),
      '31',
      b.elevation.toFixed(3),
    );

    const baseMidE = (a.easting + b.easting) / 2;
    const baseMidN = (a.northing + b.northing) / 2;
    const spanOff = resolveLabelUtmOffset(labelOffsets, `span:${sp.id}`);
    const effMidE = spanOff.moved ? baseMidE + spanOff.dE : baseMidE;
    const effMidN = spanOff.moved ? baseMidN + spanOff.dN : baseMidN + 0.9;
    const midE = effMidE.toFixed(3);
    const midN = effMidN.toFixed(3);
    const midZ = ((a.elevation + b.elevation) / 2).toFixed(3);
    if (spanOff.moved) {
      out.push(
        '0',
        'LINE',
        '8',
        'CEMIG_COTAS',
        '62',
        String(aci),
        '10',
        baseMidE.toFixed(3),
        '20',
        baseMidN.toFixed(3),
        '30',
        midZ,
        '11',
        midE,
        '21',
        midN,
        '31',
        midZ,
      );
    }
    out.push(
      '0',
      'TEXT',
      '8',
      spanLayer,
      '62',
      String(aci),
      '10',
      midE,
      '20',
      midN,
      '30',
      midZ,
      '40',
      '0.8',
      '1',
      cleanDxfText(`${lenM.toFixed(1)}m | ${fullCableSummary}`),
    );

    // If existing shared MT+BT span, also register BT cable text on REDE_BT_EXISTENTE
    if (sp.status === 'EXISTENTE' && sp.networkType === 'MT_BT' && bt) {
      out.push(
        '0',
        'TEXT',
        '8',
        'REDE_BT_EXISTENTE',
        '62',
        '5',
        '10',
        midE,
        '20',
        (effMidN - 2.0).toFixed(3),
        '30',
        midZ,
        '40',
        '0.72',
        '1',
        cleanDxfText(`BT: ${bt}${mt ? ` (comp. ${mt})` : ''}`),
      );
    }
  }

  // Pruning trees on layer PODAS_ARBORIZACAO (Green ACI = 3)
  for (const pd of prunings) {
    const pdUtm = resolveSafeUtm(
      pd.easting,
      pd.northing,
      pd.lat,
      pd.lng,
      fallbackZone,
    );
    const pdZ = safeNum(pd.elevation, 0);
    const e = pdUtm.easting.toFixed(3);
    const n = pdUtm.northing.toFixed(3);
    const z = pdZ.toFixed(3);

    out.push(
      '0',
      'INSERT',
      '8',
      'PODAS_ARBORIZACAO',
      '62',
      '3',
      '2',
      'ARVORE_PODA',
      '10',
      e,
      '20',
      n,
      '30',
      z,
      '41',
      '1.0',
      '42',
      '1.0',
      '43',
      '1.0',
      '66',
      '1',
    );

    const attrs: Array<[string, string, number]> = [
      ['CODIGO', pd.code, 1.6],
      ['ESPECIE', pd.species, -1.8],
      ['TIPO_PODA', pd.pruningType, -3.1],
      ['DIST_MT_BT', `MT:${pd.distanceMtM}m BT:${pd.distanceBtM}m`, -4.4],
    ];
    for (const [tag, val, dy] of attrs) {
      out.push(
        '0',
        'ATTRIB',
        '8',
        'PODAS_ARBORIZACAO',
        '10',
        (pdUtm.easting + 1.6).toFixed(3),
        '20',
        (pdUtm.northing + dy).toFixed(3),
        '30',
        z,
        '40',
        '0.8',
        '1',
        cleanDxfText(val),
        '2',
        tag,
        '70',
        '0',
      );
    }
    out.push('0', 'SEQEND');

    out.push(
      '0',
      'TEXT',
      '8',
      'PODAS_ARBORIZACAO',
      '62',
      '3',
      '10',
      (pdUtm.easting + 1.6).toFixed(3),
      '20',
      (pdUtm.northing + 0.3).toFixed(3),
      '30',
      z,
      '40',
      '0.8',
      '1',
      cleanDxfText(`PODAR | ${pd.code} | ${pd.species.split('(')[0].trim()} - ${pd.pruningType}`),
    );

    const linkedPole = pd.pointId ? safeCoordsByPointId.get(pd.pointId) : undefined;
    if (linkedPole) {
      out.push(
        '0',
        'LINE',
        '8',
        'PODAS_ARBORIZACAO',
        '62',
        '3',
        '10',
        e,
        '20',
        n,
        '30',
        z,
        '11',
        linkedPole.easting.toFixed(3),
        '21',
        linkedPole.northing.toFixed(3),
        '31',
        linkedPole.elevation.toFixed(3),
      );
    }
  }

  // Service drop summary near parent pole
  for (const sd of serviceDrops) {
    const pole = safeCoordsByPointId.get(sd.pointId);
    if (!pole) continue;
    out.push(
      '0',
      'TEXT',
      '8',
      'CEMIG_RAMAIS',
      '10',
      (pole.easting - 3.5).toFixed(3),
      '20',
      (pole.northing - 2.2).toFixed(3),
      '30',
      pole.elevation.toFixed(3),
      '40',
      '0.7',
      '1',
      cleanDxfText(`RAMAL ${sd.quantity}x ${sd.phase} (${sd.compliant ? 'OK' : 'NC'})`),
    );
  }

  // Building / Avanço clearances on layer AFASTAMENTO_EDIFICACAO
  for (const cl of bundle.clearances ?? []) {
    const fp = computeClearanceFootprintUtm(cl, points);
    const aci = fp.unsafe ? '1' : '6'; // Red if unsafe, Magenta if compliant
    const z = fp.labelAnchor.elevation.toFixed(3);

    for (let i = 0; i < fp.buildingPoly.length; i++) {
      const p1 = fp.buildingPoly[i];
      const p2 = fp.buildingPoly[(i + 1) % fp.buildingPoly.length];
      out.push(
        '0',
        'LINE',
        '8',
        'AFASTAMENTO_EDIFICACAO',
        '62',
        aci,
        '10',
        p1.easting.toFixed(3),
        '20',
        p1.northing.toFixed(3),
        '30',
        z,
        '11',
        p2.easting.toFixed(3),
        '21',
        p2.northing.toFixed(3),
        '31',
        z,
      );
    }

    if (fp.avancoPoly) {
      for (let i = 0; i < fp.avancoPoly.length; i++) {
        const p1 = fp.avancoPoly[i];
        const p2 = fp.avancoPoly[(i + 1) % fp.avancoPoly.length];
        out.push(
          '0',
          'LINE',
          '8',
          'AFASTAMENTO_EDIFICACAO',
          '62',
          '1',
          '10',
          p1.easting.toFixed(3),
          '20',
          p1.northing.toFixed(3),
          '30',
          z,
          '11',
          p2.easting.toFixed(3),
          '21',
          p2.northing.toFixed(3),
          '31',
          z,
        );
      }
    }

    const clOff = resolveLabelUtmOffset(labelOffsets, `clearance:${cl.id}`);
    const clTextE = fp.labelAnchor.easting + clOff.dE;
    const clTextN = fp.labelAnchor.northing + clOff.dN;
    if (clOff.moved) {
      out.push(
        '0',
        'LINE',
        '8',
        'AFASTAMENTO_EDIFICACAO',
        '62',
        aci,
        '10',
        fp.labelAnchor.easting.toFixed(3),
        '20',
        fp.labelAnchor.northing.toFixed(3),
        '30',
        z,
        '11',
        clTextE.toFixed(3),
        '21',
        clTextN.toFixed(3),
        '31',
        z,
      );
    }

    out.push(
      '0',
      'TEXT',
      '8',
      'AFASTAMENTO_EDIFICACAO',
      '62',
      aci,
      '10',
      clTextE.toFixed(3),
      '20',
      clTextN.toFixed(3),
      '30',
      z,
      '40',
      '0.85',
      '1',
      cleanDxfText(fp.summaryText),
    );
  }

  // Fences (CERCAS FAF / FAL) — supports point-to-point AND continuous multi-vertex polylines
  for (const fn of bundle.fences ?? []) {
    const segPairs: Array<{
      a: { easting: number; northing: number; elevation: number };
      b: { easting: number; northing: number; elevation: number };
    }> = [];
    if (fn.vertices && fn.vertices.length >= 2) {
      for (let vi = 0; vi < fn.vertices.length - 1; vi++) {
        segPairs.push({
          a: { ...fn.vertices[vi], elevation: 0 },
          b: { ...fn.vertices[vi + 1], elevation: 0 },
        });
      }
    } else {
      const a = safeCoordsByPointId.get(fn.fromPointId);
      const b = safeCoordsByPointId.get(fn.toPointId);
      if (a && b) segPairs.push({ a, b });
    }

    for (const { a, b } of segPairs) {
    const dx = b.easting - a.easting;
    const dy = b.northing - a.northing;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) continue;

    const aci = String(CEMIG_COLORS[fn.status].dxfAci);
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const z = ((a.elevation + b.elevation) / 2).toFixed(3);
    const fenceLabel = `${Math.max(1, Math.round(fn.wireCount))}${fn.fenceType}`;

    const emitFenceLine = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
    ) => {
      out.push(
        '0',
        'LINE',
        '8',
        'CERCAS',
        '62',
        aci,
        '10',
        x1.toFixed(3),
        '20',
        y1.toFixed(3),
        '30',
        z,
        '11',
        x2.toFixed(3),
        '21',
        y2.toFixed(3),
        '31',
        z,
      );
    };

    // Slanted // ticks near both ends
    for (const t of [0.06, 0.1, 0.9, 0.94]) {
      const bx = a.easting + dx * t;
      const by = a.northing + dy * t;
      const sx = nx * 0.45 + ux * 0.24;
      const sy = ny * 0.45 + uy * 0.24;
      emitFenceLine(bx - sx, by - sy, bx + sx, by + sy);
    }

    if (fn.fenceType === 'FAF') {
      // Segmented line with central X
      const segs = Math.max(2, Math.round(len / 4));
      for (let i = 0; i < segs; i++) {
        if (i % 2 === 0 || i === segs - 1) {
          const t0 = i / segs;
          const t1 = Math.min(1, (i + 0.72) / segs);
          emitFenceLine(
            a.easting + dx * t0,
            a.northing + dy * t0,
            a.easting + dx * t1,
            a.northing + dy * t1,
          );
        }
      }
      const mx = (a.easting + b.easting) / 2;
      const my = (a.northing + b.northing) / 2;
      const ax = (ux + nx) * 0.45;
      const ay = (uy + ny) * 0.45;
      const bx = (ux - nx) * 0.45;
      const by = (uy - ny) * 0.45;
      emitFenceLine(mx - ax, my - ay, mx + ax, my + ay);
      emitFenceLine(mx - bx, my - by, mx + bx, my + by);
    } else {
      // FAL: Continuous line + spaced circles
      emitFenceLine(a.easting, a.northing, b.easting, b.northing);
      const numCircles = Math.max(2, Math.floor(len / 5));
      for (let i = 1; i <= numCircles; i++) {
        const t = i / (numCircles + 1);
        out.push(
          '0',
          'CIRCLE',
          '8',
          'CERCAS',
          '62',
          aci,
          '10',
          (a.easting + dx * t).toFixed(3),
          '20',
          (a.northing + dy * t).toFixed(3),
          '30',
          z,
          '40',
          '0.22',
        );
      }
    }

    out.push(
      '0',
      'TEXT',
      '8',
      'CERCAS',
      '62',
      aci,
      '10',
      ((a.easting + b.easting) / 2 + nx * 1.0).toFixed(3),
      '20',
      ((a.northing + b.northing) / 2 + ny * 1.0).toFixed(3),
      '30',
      z,
      '40',
      '0.8',
      '1',
      cleanDxfText(fenceLabel),
    );
    }
  }

  // Hand-traced vector polylines from Croqui Satélite (VIAS_MEIO_FIO / EDIFICACAO_LOTE / DIVISAS_DESENHO)
  for (const stroke of bundle.vectorDrawings ?? []) {
    if (stroke.points.length < 2) continue;
    const layer =
      stroke.layer === 'EDIFICACAO_LOTE'
        ? 'EDIFICACAO_LOTE'
        : stroke.layer === 'CERCA_DIVISA'
          ? 'DIVISAS_DESENHO'
          : stroke.layer === 'ANOTACAO'
            ? 'CEMIG_TEXTOS'
            : 'VIAS_MEIO_FIO';
    const aci =
      layer === 'VIAS_MEIO_FIO'
        ? '7'
        : layer === 'EDIFICACAO_LOTE'
          ? '2'
          : layer === 'DIVISAS_DESENHO'
            ? '3'
            : '4';
    const segCount = stroke.closed
      ? stroke.points.length
      : stroke.points.length - 1;
    for (let i = 0; i < segCount; i++) {
      const p1 = stroke.points[i];
      const p2 = stroke.points[(i + 1) % stroke.points.length];
      out.push(
        '0',
        'LINE',
        '8',
        layer,
        '62',
        aci,
        '10',
        p1.easting.toFixed(3),
        '20',
        p1.northing.toFixed(3),
        '30',
        '0.0',
        '11',
        p2.easting.toFixed(3),
        '21',
        p2.northing.toFixed(3),
        '31',
        '0.0',
      );
    }
  }

  // Stamped Manual CEMIG Library Blocks (exact coordinates, rotation & scale)
  for (const blk of bundle.cemigBlocks ?? []) {
    const def = findCemigBlockDefinition(blk.kind);
    const aci = CEMIG_COLORS[blk.status].dxfAci;
    const sclStr = blk.scale.toFixed(2);
    out.push(
      '0',
      'INSERT',
      '8',
      def.dxfLayer,
      '62',
      String(aci),
      '2',
      def.dxfBlockName,
      '10',
      blk.easting.toFixed(3),
      '20',
      blk.northing.toFixed(3),
      '30',
      '0.0',
      '41',
      sclStr,
      '42',
      sclStr,
      '43',
      sclStr,
      '50',
      String(Math.round(blk.rotationDeg)),
    );
    const labelParts = [
      blk.label,
      blk.kva ? `${blk.kva} kVA` : undefined,
      blk.powerW ? `LED ${blk.powerW}W` : undefined,
    ].filter(Boolean);
    if (labelParts.length > 0) {
      out.push(
        '0',
        'TEXT',
        '8',
        def.dxfLayer,
        '62',
        String(aci),
        '10',
        (blk.easting + 1.1).toFixed(3),
        '20',
        (blk.northing + 1.1).toFixed(3),
        '30',
        '0.0',
        '40',
        '0.8',
        '1',
        cleanDxfText(labelParts.join(' ')),
      );
    }
  }

  // Articulated Real-Scale Sheets (PRANCHAS_ARTICULACAO — Padrão Remo / CEMIG 1:1.000)
  const articulationSheets =
    bundle.articulationSheets && bundle.articulationSheets.length > 0
      ? bundle.articulationSheets
      : points.length >= 1
        ? planRealScaleSheets({
            project: bundle.project,
            points,
            vectorDrawings: bundle.vectorDrawings,
            fences: bundle.fences,
            prunings,
            clearances: bundle.clearances,
            cemigBlocks: bundle.cemigBlocks,
            scaleDenom: bundle.project?.croquiSettings?.exportScaleDenom ?? 1000,
            formatRule: bundle.project?.croquiSettings?.exportFormatRule ?? 'AUTO',
          }).sheets
        : [];

  for (const sh of articulationSheets) {
    const x1 = sh.minE.toFixed(3);
    const y1 = sh.minN.toFixed(3);
    const x2 = sh.maxE.toFixed(3);
    const y2 = sh.maxN.toFixed(3);
    const edges: Array<[string, string, string, string]> = [
      [x1, y1, x2, y1],
      [x2, y1, x2, y2],
      [x2, y2, x1, y2],
      [x1, y2, x1, y1],
    ];
    for (const [ax, ay, bx, by] of edges) {
      out.push(
        '0',
        'LINE',
        '8',
        'PRANCHAS_ARTICULACAO',
        '62',
        '6',
        '6',
        'DASHED',
        '10',
        ax,
        '20',
        ay,
        '30',
        '0.0',
        '11',
        bx,
        '21',
        by,
        '31',
        '0.0',
      );
    }

    const emitCutLabel = (
      edge: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM',
      label: string,
    ) => {
      const tx =
        edge === 'LEFT'
          ? sh.minE + 3
          : edge === 'RIGHT'
            ? sh.maxE - 38
            : sh.centerE - 18;
      const ty =
        edge === 'BOTTOM'
          ? sh.minN + 4
          : edge === 'TOP'
            ? sh.maxN - 5
            : sh.centerN;
      out.push(
        '0',
        'TEXT',
        '8',
        'PRANCHAS_ARTICULACAO',
        '62',
        '6',
        '10',
        tx.toFixed(3),
        '20',
        ty.toFixed(3),
        '30',
        '0.0',
        '40',
        '1.8',
        '1',
        cleanDxfText(label),
      );
    };

    if (sh.prevSheet) {
      emitCutLabel(sh.prevSheet.edge, sh.prevSheet.label);
    }
    if (sh.nextSheet) {
      emitCutLabel(sh.nextSheet.edge, sh.nextSheet.label);
    }

    out.push(
      '0',
      'TEXT',
      '8',
      'PRANCHAS_ARTICULACAO',
      '62',
      '6',
      '10',
      (sh.minE + 3).toFixed(3),
      '20',
      (sh.minN + 2.5).toFixed(3),
      '30',
      '0.0',
      '40',
      '1.8',
      '1',
      cleanDxfText(
        `FOLHA: ${sh.sheetCode} | ESCALA: 1:${sh.scaleDenom} | FORMATO: ${sh.format} | REMO / CEMIG`,
      ),
    );
  }

  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}
