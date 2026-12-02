import React from 'react';
import type {
  CemigBlockKind,
  FenceType,
  GuyWireType,
  PoleStatus,
  PoleType,
  SurveyPoint,
  SwitchType,
  TransformerCategory,
} from '../types/models';
import {
  formatRemoEffortTag,
  formatRemoLuminaireTag,
  formatRemoSwitchTag,
  formatRemoTransformerTag,
} from '../lib/remoCemigFormatting';

export const CAD_COLORS = {
  BLUE: '#0000FF',
  RED: '#FF0000',
  GREEN: '#00FF00',
  ORANGE: '#F59E0B',
} as const;

export function resolveCadStatusColor(status: PoleStatus): string {
  switch (status) {
    case 'IMPLANTAR':
      return CAD_COLORS.RED;
    case 'RETIRAR':
      return CAD_COLORS.GREEN;
    case 'DESLOCAR':
      return CAD_COLORS.ORANGE;
    case 'EXISTENTE':
      return CAD_COLORS.BLUE;
  }
}

export function formatFenceLabel(
  fenceType: FenceType,
  wireCount: number,
): string {
  const n = Math.max(1, Math.round(wireCount || (fenceType === 'FAF' ? 5 : 4)));
  return `${n}${fenceType}`;
}

export function resolvePointGuyWireType(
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

export type CroquiSymbolKind =
  | 'MADEIRA'
  | 'DT_EXISTENTE'
  | 'CIRCULAR_EXISTENTE'
  | 'REMOVER_EXISTENTE'
  | 'POSTE_NOVO'
  | 'POSTE_DESLOCAR'
  | 'ARVORE';

export function resolvePoleSymbolKind(
  status: PoleStatus,
  poleType: PoleType,
): CroquiSymbolKind {
  if (status === 'RETIRAR') return 'REMOVER_EXISTENTE';
  if (status === 'IMPLANTAR') return 'POSTE_NOVO';
  if (status === 'DESLOCAR') return 'POSTE_DESLOCAR';
  if (poleType === 'MADEIRA') return 'MADEIRA';
  if (poleType === 'DUPLO_T') return 'DT_EXISTENTE';
  return 'CIRCULAR_EXISTENTE';
}

export function resolvePoleSymbolColor(kind: CroquiSymbolKind): string {
  switch (kind) {
    case 'POSTE_NOVO':
      return CAD_COLORS.RED;
    case 'POSTE_DESLOCAR':
      return CAD_COLORS.ORANGE;
    case 'REMOVER_EXISTENTE':
    case 'ARVORE':
      return CAD_COLORS.GREEN;
    case 'MADEIRA':
    case 'DT_EXISTENTE':
    case 'CIRCULAR_EXISTENTE':
      return CAD_COLORS.BLUE;
  }
}

interface CroquiSymbolProps {
  kind: CroquiSymbolKind;
  scale?: number;
}

export const CroquiSymbol: React.FC<CroquiSymbolProps> = ({ kind, scale = 1 }) => {
  const transform = scale !== 1 ? `scale(${scale})` : undefined;

  switch (kind) {
    case 'MADEIRA':
      // 1. Madeira (Existente): Círculo simples (contorno externo, sem círculo interno/preenchimento) - Azul #0000FF
      return (
        <g transform={transform}>
          <circle
            r={8.5}
            fill="none"
            stroke={CAD_COLORS.BLUE}
            strokeWidth={2}
          />
        </g>
      );

    case 'DT_EXISTENTE':
      // 2. DT Existente (Duplo T): Retângulo vertical estreito ~1:2 (apenas contorno, sem preenchimento) - Azul #0000FF
      return (
        <g transform={transform}>
          <rect
            x={-4.5}
            y={-9}
            width={9}
            height={18}
            fill="none"
            stroke={CAD_COLORS.BLUE}
            strokeWidth={2}
          />
        </g>
      );

    case 'CIRCULAR_EXISTENTE':
      // 3. Circular Existente: Dois círculos concêntricos (apenas contornos, sem preenchimento) - Azul #0000FF
      return (
        <g transform={transform}>
          <circle
            r={9}
            fill="none"
            stroke={CAD_COLORS.BLUE}
            strokeWidth={2}
          />
          <circle
            r={4.5}
            fill="none"
            stroke={CAD_COLORS.BLUE}
            strokeWidth={1.6}
          />
        </g>
      );

    case 'REMOVER_EXISTENTE':
      // 4. Remover Existente: Dois círculos concêntricos atravessados por "X" diagonal ultrapassando o anel externo - Verde #00FF00
      return (
        <g transform={transform}>
          <circle
            r={9}
            fill="none"
            stroke={CAD_COLORS.GREEN}
            strokeWidth={1.8}
          />
          <circle
            r={4.5}
            fill="none"
            stroke={CAD_COLORS.GREEN}
            strokeWidth={1.5}
          />
          <line
            x1={-9.2}
            y1={-9.2}
            x2={9.2}
            y2={9.2}
            stroke={CAD_COLORS.GREEN}
            strokeWidth={1.9}
            strokeLinecap="round"
          />
          <line
            x1={9.2}
            y1={-9.2}
            x2={-9.2}
            y2={9.2}
            stroke={CAD_COLORS.GREEN}
            strokeWidth={1.9}
            strokeLinecap="round"
          />
        </g>
      );

    case 'POSTE_NOVO':
      // 5. Postes Novos / Projetados (Implantar): Círculo sólido preenchido no padrão CEMIG / Remo - Vermelho #FF0000
      return (
        <g transform={transform}>
          <circle
            r={9}
            fill={CAD_COLORS.RED}
            fillOpacity={0.22}
            stroke={CAD_COLORS.RED}
            strokeWidth={1.9}
          />
          <circle r={6.2} fill={CAD_COLORS.RED} />
        </g>
      );

    case 'POSTE_DESLOCAR':
      // 5b. Poste a Deslocar (Remanejar): Dois círculos concêntricos laranja + seta de deslocamento
      return (
        <g transform={transform}>
          <circle
            r={9}
            fill="rgba(245, 158, 11, 0.14)"
            stroke={CAD_COLORS.ORANGE}
            strokeWidth={1.9}
            strokeDasharray="3 2"
          />
          <circle
            r={4.2}
            fill="none"
            stroke={CAD_COLORS.ORANGE}
            strokeWidth={1.6}
          />
          <line x1={-11} y1={0} x2={11} y2={0} stroke={CAD_COLORS.ORANGE} strokeWidth={1.5} />
          <polyline points="7,-3.5 11.5,0 7,3.5" fill="none" stroke={CAD_COLORS.ORANGE} strokeWidth={1.5} />
        </g>
      );

    case 'ARVORE':
      // 6. Árvores (Podas / Vegetação): Copa arbórea orgânica irregular vista de cima com nervuras internas - Verde #00FF00
      return (
        <g transform={transform}>
          <path
            d="M 0 -11.5 C 2.4 -11.5 3.6 -9.3 5.5 -9.6 C 7.9 -10.0 9.6 -7.5 8.8 -5.2 C 11.4 -4.1 12.1 -1.0 10.2 1.2 C 11.8 3.4 10.2 6.8 7.5 6.6 C 6.8 9.4 3.8 10.9 1.6 9.3 C 0.3 11.8 -3.4 11.6 -4.6 9.1 C -7.4 10.2 -10.1 8.1 -9.2 5.4 C -11.9 4.2 -12.0 0.7 -9.8 -1.2 C -11.3 -3.7 -9.6 -7.2 -6.8 -6.9 C -6.1 -9.8 -2.8 -11.5 0 -11.5 Z"
            fill="rgba(0, 255, 0, 0.10)"
            stroke={CAD_COLORS.GREEN}
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
          {/* Tronco / centro + nervuras/galhos internos */}
          <circle cx={0} cy={0} r={1.4} fill={CAD_COLORS.GREEN} />
          <g stroke={CAD_COLORS.GREEN} strokeWidth={1.1} strokeLinecap="round" fill="none">
            <path d="M 0 0 L 0 -7.5 M 0 -4.2 L -2.5 -6.3 M 0 -4.5 L 2.8 -6.2" />
            <path d="M 0 0 L 6.8 -3.2 M 3.8 -1.8 L 5.8 -4.4" />
            <path d="M 0 0 L 6.5 4.0 M 3.5 2.2 L 5.6 4.8" />
            <path d="M 0 0 L -1.5 7.4 M -0.8 4.2 L 1.6 6.4" />
            <path d="M 0 0 L -7.0 3.0 M -3.8 1.6 L -6.0 4.5" />
            <path d="M 0 0 L -6.4 -4.2 M -3.6 -2.3 L -5.7 -4.9" />
          </g>
        </g>
      );
  }
};

// ============================================================================
// CEMIG Equipment Vector Symbols: Estais, Transformador + Para-raios, Chaves
// ============================================================================

export const GuyWireSymbol: React.FC<{
  type: GuyWireType;
  color: string;
  angleDeg?: number;
  scale?: number;
}> = ({ type, color, angleDeg = 0, scale = 1 }) => {
  const parts: string[] = [];
  if (angleDeg !== 0) parts.push(`rotate(${angleDeg})`);
  if (scale !== 1) parts.push(`scale(${scale})`);
  const transform = parts.length > 0 ? parts.join(' ') : undefined;

  if (type === 'SUBSOLO_PASSEIO') {
    // Estai de Subsolo / Passeio: Linha terminando em gancho / U quadrado
    return (
      <g transform={transform}>
        <line
          x1={0}
          y1={0}
          x2={18}
          y2={0}
          stroke={color}
          strokeWidth={1.7}
          strokeLinecap="round"
        />
        <path
          d="M 23 -5 L 18 -5 L 18 5 L 23 5"
          fill="none"
          stroke={color}
          strokeWidth={1.7}
          strokeLinejoin="miter"
          strokeLinecap="round"
        />
      </g>
    );
  }

  // Estai de Âncora / Solo: Linha saindo do poste com 3 barras transversais decrescentes na extremidade
  return (
    <g transform={transform}>
      <line
        x1={0}
        y1={0}
        x2={23}
        y2={0}
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
      />
      <line x1={17} y1={-5.5} x2={17} y2={5.5} stroke={color} strokeWidth={1.7} />
      <line x1={20} y1={-3.8} x2={20} y2={3.8} stroke={color} strokeWidth={1.7} />
      <line x1={23} y1={-2} x2={23} y2={2} stroke={color} strokeWidth={1.7} />
    </g>
  );
};

export const TransformerSymbol: React.FC<{
  kva?: number;
  customLabel?: string;
  color: string;
  hasSurgeArrester?: boolean;
  category?: TransformerCategory;
  phase?: 'MONOFASICO' | 'TRIFASICO';
  scale?: number;
}> = ({ kva, customLabel, color, hasSurgeArrester = true, category, phase, scale = 1 }) => {
  const transform = scale !== 1 ? `scale(${scale})` : undefined;
  const phaseTag = phase === 'MONOFASICO' ? '1Φ' : phase === 'TRIFASICO' ? '3Φ' : '';
  const catTag =
    category === 'EXCLUSIVO'
      ? ' EXCL'
      : category === 'CHAVE_DESLOCADA'
        ? ' CD'
        : '';
  const displayLabel =
    customLabel ||
    (kva !== undefined ? `${phaseTag ? `${phaseTag} ` : ''}${kva}kVA${catTag}` : undefined);
  return (
    <g transform={transform}>
      {/* Stem connecting from pole center */}
      <line x1={0} y1={0} x2={0} y2={-6} stroke={color} strokeWidth={1.5} />
      {/* Para-raios / Surge arrester marks on flanking derivations */}
      {hasSurgeArrester && (
        <g stroke={color} strokeWidth={1.2} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M -5.5 -2 L -8.5 -5.5 L -6 -6 L -8.5 -9.5" />
          <path d="M 5.5 -2 L 8.5 -5.5 L 6 -6 L 8.5 -9.5" />
          <line x1={-6} y1={-9.5} x2={-10.5} y2={-9.5} />
          <line x1={6} y1={-9.5} x2={10.5} y2={-9.5} />
        </g>
      )}
      {/* Inverted Triangle (▼); Exclusive gets double border, Ch.Desl gets small switch mark */}
      <polygon
        points="-7.5,-4.5 7.5,-4.5 0,8.5"
        fill={category === 'EXCLUSIVO' ? `${color}45` : `${color}22`}
        stroke={color}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      {category === 'EXCLUSIVO' && (
        <polygon
          points="-5,-3 5,-3 0,5.5"
          fill="none"
          stroke={color}
          strokeWidth={1}
        />
      )}
      {category === 'CHAVE_DESLOCADA' && (
        <line x1={7.5} y1={-4.5} x2={12} y2={-9} stroke={color} strokeWidth={1.4} />
      )}
      {displayLabel && (
        <text
          x={0}
          y={-11.5}
          textAnchor="middle"
          fontSize={7.2}
          fontWeight="900"
          fill={color}
        >
          {displayLabel}
        </text>
      )}
    </g>
  );
};

export const SwitchSymbol: React.FC<{
  type: SwitchType;
  ratingLabel?: string;
  color: string;
  scale?: number;
}> = ({ type, ratingLabel, color, scale = 1 }) => {
  const transform = scale !== 1 ? `scale(${scale})` : undefined;
  return (
    <g transform={transform}>
      {/* Stem and switch contacts */}
      <line x1={0} y1={0} x2={6} y2={0} stroke={color} strokeWidth={1.4} />
      <circle cx={6} cy={0} r={1.8} fill="none" stroke={color} strokeWidth={1.4} />
      <circle cx={19} cy={0} r={1.8} fill="none" stroke={color} strokeWidth={1.4} />
      <line x1={20.8} y1={0} x2={24} y2={0} stroke={color} strokeWidth={1.4} />

      {/* Open angled knife blade */}
      <line
        x1={7.4}
        y1={-1.1}
        x2={17.5}
        y2={-8.5}
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
      />

      {/* Variant geometry */}
      {type === 'CHAVE_FUSIVEL' && (
        <rect
          x={10}
          y={-7.5}
          width={5.5}
          height={2.8}
          transform="rotate(-35 12.7 -6.1)"
          fill="none"
          stroke={color}
          strokeWidth={1.3}
        />
      )}
      {type === 'CHAVE_CAMARA_EXTINCAO' && (
        <circle
          cx={17.5}
          cy={-8.5}
          r={3}
          fill="none"
          stroke={color}
          strokeWidth={1.4}
        />
      )}

      {/* Lateral '+' open switch marker + optional Remo rating label */}
      <g stroke={color} strokeWidth={1.3} strokeLinecap="round">
        <line x1={12.5} y1={4.5} x2={12.5} y2={9.5} />
        <line x1={10} y1={7} x2={15} y2={7} />
      </g>
      {ratingLabel && (
        <text x={24} y={-8} fontSize={6.5} fontWeight="bold" fill={color}>
          {ratingLabel}
        </text>
      )}
    </g>
  );
};

// ============================================================================
// CEMIG Fences (FAF = Arame Farpado, FAL = Arame Liso)
// ============================================================================

export const FenceLegendPreview: React.FC<{
  fenceType: FenceType;
  color: string;
}> = ({ fenceType, color }) => (
  <g>
    <line x1={-14} y1={0} x2={14} y2={0} stroke={color} strokeWidth={1.5} />
    {/* Slanted // ticks at both ends */}
    <line x1={-13} y1={-3.5} x2={-10} y2={3.5} stroke={color} strokeWidth={1.2} />
    <line x1={-10} y1={-3.5} x2={-7} y2={3.5} stroke={color} strokeWidth={1.2} />
    <line x1={7} y1={-3.5} x2={10} y2={3.5} stroke={color} strokeWidth={1.2} />
    <line x1={10} y1={-3.5} x2={13} y2={3.5} stroke={color} strokeWidth={1.2} />
    {fenceType === 'FAF' ? (
      <g stroke={color} strokeWidth={1.5}>
        <line x1={-3.5} y1={-4} x2={3.5} y2={4} />
        <line x1={3.5} y1={-4} x2={-3.5} y2={4} />
      </g>
    ) : (
      <g fill={color}>
        <circle cx={-3.5} cy={0} r={2.1} />
        <circle cx={3.5} cy={0} r={2.1} />
      </g>
    )}
  </g>
);

export const FenceSegmentSvg: React.FC<{
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  fenceType: FenceType;
  wireCount: number;
  status: PoleStatus;
  labelBoxBg: string;
  onClick?: (e: React.MouseEvent<SVGGElement>) => void;
}> = ({
  x1,
  y1,
  x2,
  y2,
  fenceType,
  wireCount,
  status,
  labelBoxBg,
  onClick,
}) => {
  const color = resolveCadStatusColor(status);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 12) return null;

  const ux = dx / len;
  const uy = dy / len;
  // Perpendicular normal
  const nx = -uy;
  const ny = ux;
  const pad = Math.min(12, len * 0.14);
  const sx1 = x1 + ux * pad;
  const sy1 = y1 + uy * pad;
  const sx2 = x2 - ux * pad;
  const sy2 = y2 - uy * pad;
  const midX = (sx1 + sx2) / 2;
  const midY = (sy1 + sy2) / 2;

  const effLen = Math.hypot(sx2 - sx1, sy2 - sy1);
  const markerCount =
    fenceType === 'FAF'
      ? Math.max(1, Math.floor(effLen / 65))
      : Math.max(2, Math.floor(effLen / 28));

  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const readableAngle =
    angleDeg > 90 || angleDeg < -90 ? angleDeg + 180 : angleDeg;
  const label = formatFenceLabel(fenceType, wireCount);

  const endTickPositions = [0.06, 0.11, 0.89, 0.94];

  return (
    <g
      onClick={onClick}
      className={onClick ? 'cursor-pointer' : undefined}
    >
      {/* Wide transparent touch hit area */}
      <line x1={sx1} y1={sy1} x2={sx2} y2={sy2} stroke="transparent" strokeWidth={12} />

      {/* Main fence line (segmented for FAF, continuous for FAL) */}
      <line
        x1={sx1}
        y1={sy1}
        x2={sx2}
        y2={sy2}
        stroke={color}
        strokeWidth={1.7}
        strokeDasharray={fenceType === 'FAF' ? '12 5' : undefined}
      />

      {/* Slanted // tick marks near both extremities */}
      {endTickPositions.map((t, idx) => {
        const bx = sx1 + (sx2 - sx1) * t;
        const by = sy1 + (sy2 - sy1) * t;
        const slantX = (nx * 4.5 + ux * 2.4);
        const slantY = (ny * 4.5 + uy * 2.4);
        return (
          <line
            key={`tick-${idx}`}
            x1={bx - slantX}
            y1={by - slantY}
            x2={bx + slantX}
            y2={by + slantY}
            stroke={color}
            strokeWidth={1.3}
          />
        );
      })}

      {/* FAF: Central "X" crossings | FAL: spaced small circles */}
      {Array.from({ length: markerCount }).map((_, idx) => {
        const t = (idx + 1) / (markerCount + 1);
        const mx = sx1 + (sx2 - sx1) * t;
        const my = sy1 + (sy2 - sy1) * t;
        if (fenceType === 'FAF') {
          const ax = (ux + nx) * 4.2;
          const ay = (uy + ny) * 4.2;
          const bx = (ux - nx) * 4.2;
          const by = (uy - ny) * 4.2;
          return (
            <g key={`mk-${idx}`} stroke={color} strokeWidth={1.6}>
              <line x1={mx - ax} y1={my - ay} x2={mx + ax} y2={my + ay} />
              <line x1={mx - bx} y1={my - by} x2={mx + bx} y2={my + by} />
            </g>
          );
        }
        return (
          <circle
            key={`mk-${idx}`}
            cx={mx}
            cy={my}
            r={2.2}
            fill={color}
            stroke={labelBoxBg}
            strokeWidth={0.5}
          />
        );
      })}

      {/* Wire count + FAF/FAL label (e.g. 5FAF, 8FAL) */}
      <g
        transform={`translate(${midX + nx * 12}, ${midY + ny * 12}) rotate(${readableAngle})`}
      >
        <rect
          x={-18}
          y={-6.5}
          width={36}
          height={12.5}
          rx={3}
          fill={labelBoxBg}
          stroke={color}
          strokeWidth={0.75}
        />
        <text
          x={0}
          y={2.5}
          textAnchor="middle"
          fontSize={8.2}
          fontWeight="900"
          fill={color}
        >
          {label}
        </text>
      </g>
    </g>
  );
};

interface LuminaireSymbolProps {
  label: string;
  color: string;
  scale?: number;
}

/** Símbolo vetorial de Luminária IP (braço + cabeça LED + etiqueta W). */
export const LuminaireSymbol: React.FC<LuminaireSymbolProps> = ({
  label,
  color,
  scale = 1,
}) => (
  <g transform={scale !== 1 ? `scale(${scale})` : undefined}>
    <line x1={0} y1={0} x2={-11} y2={-9} stroke={color} strokeWidth={1.6} />
    <ellipse
      cx={-13}
      cy={-11}
      rx={4.2}
      ry={2.2}
      transform="rotate(-38 -13 -11)"
      fill={color}
      fillOpacity={0.35}
      stroke={color}
      strokeWidth={1.3}
    />
    <text
      x={-18}
      y={-15}
      textAnchor="end"
      fontSize={7.2}
      fontWeight="bold"
      fill={color}
    >
      {label}
    </text>
  </g>
);

// ============================================================================
// Extended CEMIG Technical Library: Surge Arresters, Grounding, Recloser, BIT,
// BT Sectioning, Composite Pole Attachments & Stamped Manual Block Renderer
// ============================================================================

export const SurgeArresterSymbol: React.FC<{
  voltage: 'MT' | 'BT';
  color: string;
  scale?: number;
}> = ({ voltage, color, scale = 1 }) => (
  <g transform={scale !== 1 ? `scale(${scale})` : undefined}>
    <line x1={0} y1={0} x2={0} y2={-6} stroke={color} strokeWidth={1.4} />
    <path
      d="M -2.5 -6 L 2.5 -9.5 L -2.5 -12 L 2.5 -15"
      fill="none"
      stroke={color}
      strokeWidth={1.5}
      strokeLinejoin="round"
    />
    <line x1={-4} y1={-15.5} x2={4} y2={-15.5} stroke={color} strokeWidth={1.4} />
    <text x={5.5} y={-8.5} fontSize={6.5} fontWeight="bold" fill={color}>
      PR-{voltage}
    </text>
  </g>
);

export const GroundingSymbol: React.FC<{
  color: string;
  scale?: number;
}> = ({ color, scale = 1 }) => (
  <g transform={scale !== 1 ? `scale(${scale})` : undefined} stroke={color} strokeWidth={1.5} strokeLinecap="round">
    <line x1={0} y1={0} x2={0} y2={8} />
    <line x1={-6} y1={8} x2={6} y2={8} />
    <line x1={-4} y1={11} x2={4} y2={11} />
    <line x1={-2} y1={14} x2={2} y2={14} />
  </g>
);

export const RecloserSymbol: React.FC<{
  color: string;
  scale?: number;
}> = ({ color, scale = 1 }) => (
  <g transform={scale !== 1 ? `scale(${scale})` : undefined}>
    <rect x={-7} y={-7} width={14} height={14} rx={2} fill={`${color}22`} stroke={color} strokeWidth={1.6} />
    <text x={0} y={2.5} textAnchor="middle" fontSize={7.8} fontWeight="900" fill={color}>
      RA
    </text>
  </g>
);

export const BitMeteringSymbol: React.FC<{
  color: string;
  scale?: number;
}> = ({ color, scale = 1 }) => (
  <g transform={scale !== 1 ? `scale(${scale})` : undefined}>
    <circle r={7} fill={`${color}22`} stroke={color} strokeWidth={1.5} />
    <text x={0} y={2.5} textAnchor="middle" fontSize={6.5} fontWeight="900" fill={color}>
      BIT
    </text>
  </g>
);

export const BtSectioningSymbol: React.FC<{
  color: string;
  scale?: number;
}> = ({ color, scale = 1 }) => (
  <g transform={scale !== 1 ? `scale(${scale})` : undefined} stroke={color} strokeWidth={1.5}>
    <line x1={-7} y1={0} x2={7} y2={0} />
    <circle cx={-3.5} cy={0} r={2} fill="#FFF" />
    <circle cx={3.5} cy={0} r={2} fill="#FFF" />
    <line x1={0} y1={-4.5} x2={0} y2={4.5} strokeDasharray="2 1" />
  </g>
);

/**
 * Renders the automatic composite CEMIG block attached to a SurveyPoint:
 * Trafo (with phase & category), PR-MT, PR-BT, Grounding, Switch, Recloser,
 * Medição BIT, Seccionamento BT, GuyWire and LED Luminaire, rotatable & scalable
 * as a single aligned assembly around the pole center.
 */
/** Directional resultant mechanical effort arrow with daN value (e.g. 171,5daN) */
export const EffortArrowSymbol: React.FC<{
  label: string;
  color: string;
  angleDeg?: number;
  scale?: number;
}> = ({ label, color, angleDeg = 35, scale = 1 }) => (
  <g transform={scale !== 1 ? `scale(${scale})` : undefined}>
    <g transform={`rotate(${angleDeg})`}>
      <line x1={0} y1={0} x2={24} y2={0} stroke={color} strokeWidth={1.6} />
      <polyline points="18,-3.8 25,0 18,3.8" fill="none" stroke={color} strokeWidth={1.6} />
    </g>
    <text
      x={Math.cos((angleDeg * Math.PI) / 180) * 28}
      y={Math.sin((angleDeg * Math.PI) / 180) * 28 + 3}
      textAnchor="middle"
      fontSize={7.2}
      fontWeight="900"
      fill={color}
    >
      {label}
    </text>
  </g>
);

export const CompositePoleAttachments: React.FC<{
  pt: SurveyPoint;
  color: string;
}> = ({ pt, color }) => {
  const gwType = resolvePointGuyWireType(pt);
  const rot = pt.blockRotationDeg ?? 0;
  const scl = pt.blockScale ?? 1;
  const statusCol = resolveCadStatusColor(pt.status);
  const lumTag = formatRemoLuminaireTag(pt);
  const trafoTag = formatRemoTransformerTag(pt);
  const swTag = formatRemoSwitchTag(pt);
  const effTag = formatRemoEffortTag(pt.resultantEffortDaN);

  const hasAttachments =
    Boolean(gwType) ||
    Boolean(effTag) ||
    Boolean(pt.transformerKva || pt.transformerCode) ||
    Boolean(pt.switchType) ||
    Boolean(pt.hasSurgeArrester) ||
    Boolean(pt.hasSurgeArresterBt) ||
    Boolean(pt.grounding) ||
    Boolean(pt.hasBtSectioning) ||
    Boolean(pt.specialEquipment?.length) ||
    Boolean(lumTag);

  if (!hasAttachments) return null;

  const rotTransform = `${rot ? `rotate(${rot}) ` : ''}${scl !== 1 ? `scale(${scl})` : ''}`.trim() || undefined;

  return (
    <g transform={rotTransform}>
      {lumTag && (
        <LuminaireSymbol
          label={lumTag}
          color={
            pt.luminaireStatus ? resolveCadStatusColor(pt.luminaireStatus) : color
          }
          scale={0.95}
        />
      )}

      {gwType && (
        <GuyWireSymbol
          type={gwType}
          color={statusCol}
          angleDeg={pt.guyWireAzimuthDeg ?? 45}
          scale={0.85}
        />
      )}

      {effTag && (
        <EffortArrowSymbol
          label={effTag}
          color={statusCol}
          angleDeg={pt.resultantEffortAzimuthDeg ?? pt.guyWireAzimuthDeg ?? 35}
          scale={0.9}
        />
      )}

      {(pt.transformerKva || pt.transformerCode) && (
        <g transform="translate(-14, 10)">
          <TransformerSymbol
            kva={pt.transformerKva}
            customLabel={trafoTag}
            color={statusCol}
            hasSurgeArrester={pt.hasSurgeArrester !== false}
            category={pt.transformerCategory}
            phase={pt.transformerPhase}
            scale={0.88}
          />
        </g>
      )}

      {/* Standalone PR-MT when no transformer already drew it */}
      {pt.hasSurgeArrester && !pt.transformerKva && !pt.transformerCode && (
        <g transform="translate(-12, -8)">
          <SurgeArresterSymbol voltage="MT" color={statusCol} scale={0.78} />
        </g>
      )}

      {pt.hasSurgeArresterBt && (
        <g transform="translate(13, 12)">
          <SurgeArresterSymbol voltage="BT" color={statusCol} scale={0.75} />
        </g>
      )}

      {pt.grounding && (
        <g transform="translate(0, 12)">
          <GroundingSymbol color={statusCol} scale={0.82} />
        </g>
      )}

      {pt.switchType && (
        <g transform="translate(9, -12)">
          <SwitchSymbol
            type={pt.switchType}
            ratingLabel={swTag}
            color={statusCol}
            scale={0.82}
          />
        </g>
      )}

      {pt.specialEquipment?.includes('RELIGADOR') && (
        <g transform="translate(15, -2)">
          <RecloserSymbol color={statusCol} scale={0.78} />
        </g>
      )}

      {pt.specialEquipment?.includes('MEDICAO_BIT') && (
        <g transform="translate(-15, -14)">
          <BitMeteringSymbol color={statusCol} scale={0.78} />
        </g>
      )}

      {pt.hasBtSectioning && (
        <g transform="translate(0, -14)">
          <BtSectioningSymbol color={statusCol} scale={0.9} />
        </g>
      )}
    </g>
  );
};

/**
 * Unified vector renderer for all 22 CEMIG Library blocks (used both in
 * the Croqui "Blocos CEMIG" palette thumbnails and stamped on the sheet).
 */
export const CemigBlockSymbol: React.FC<{
  kind: CemigBlockKind;
  status: PoleStatus;
  label?: string;
  kva?: number;
  powerW?: number;
  scale?: number;
}> = ({ kind, status, label, kva, powerW, scale = 1 }) => {
  const color = resolveCadStatusColor(status);
  const scaleT = scale !== 1 ? `scale(${scale})` : undefined;

  return (
    <g transform={scaleT}>
      {kind === 'POSTE_EXISTENTE' && <CroquiSymbol kind="CIRCULAR_EXISTENTE" />}
      {kind === 'POSTE_NOVO' && <CroquiSymbol kind="POSTE_NOVO" />}
      {kind === 'POSTE_RETIRAR' && <CroquiSymbol kind="REMOVER_EXISTENTE" />}
      {kind === 'POSTE_DESLOCAR' && <CroquiSymbol kind="POSTE_DESLOCAR" />}
      {kind === 'ARVORE' && <CroquiSymbol kind="ARVORE" />}
      {kind === 'TRAFO_MONO' && (
        <TransformerSymbol
          kva={kva ?? 15}
          phase="MONOFASICO"
          color={color}
          hasSurgeArrester
        />
      )}
      {kind === 'TRAFO_TRIFASICO' && (
        <TransformerSymbol
          kva={kva ?? 75}
          phase="TRIFASICO"
          color={color}
          hasSurgeArrester
        />
      )}
      {kind === 'TRAFO_EXCLUSIVO' && (
        <TransformerSymbol
          kva={kva ?? 45}
          category="EXCLUSIVO"
          color={color}
          hasSurgeArrester
        />
      )}
      {kind === 'CHAVE_FUSIVEL' && <SwitchSymbol type="CHAVE_FUSIVEL" color={color} />}
      {kind === 'CHAVE_FACA' && <SwitchSymbol type="CHAVE_FACA" color={color} />}
      {kind === 'RELIGADOR' && <RecloserSymbol color={color} />}
      {kind === 'SECCIONAMENTO_BT' && <BtSectioningSymbol color={color} />}
      {kind === 'MEDICAO_BIT' && <BitMeteringSymbol color={color} />}
      {kind === 'PARA_RAIOS_MT' && <SurgeArresterSymbol voltage="MT" color={color} />}
      {kind === 'PARA_RAIOS_BT' && <SurgeArresterSymbol voltage="BT" color={color} />}
      {kind === 'ATERRAMENTO' && <GroundingSymbol color={color} />}
      {kind === 'ESTAI_ANCORA' && <GuyWireSymbol type="ANCORA_SOLO" color={color} />}
      {kind === 'ESTAI_CONTRA_POSTE' && (
        <GuyWireSymbol type="SUBSOLO_PASSEIO" color={color} />
      )}
      {kind === 'LUMINARIA_LED' && (
        <LuminaireSymbol
          label={powerW ? `LED ${powerW}W` : label || 'LED 150W'}
          color={color}
        />
      )}
      {kind === 'SETA_NORTE' && (
        <g>
          <circle r={11} fill="none" stroke={color} strokeWidth={1.3} />
          <polygon points="0,-9 4,5 0,1.5 -4,5" fill="#EF4444" stroke={color} strokeWidth={0.6} />
          <text x={0} y={-13} textAnchor="middle" fontSize={7.5} fontWeight="900" fill={color}>
            N
          </text>
        </g>
      )}
      {kind === 'FLUXO_CIRCUITO' && (
        <g stroke={color} strokeWidth={1.8} fill="none">
          <line x1={-14} y1={0} x2={12} y2={0} />
          <polyline points="6,-5 13,0 6,5" />
          <text x={0} y={-7} textAnchor="middle" fontSize={6.8} fontWeight="bold" fill={color} stroke="none">
            {label || 'FLUXO'}
          </text>
        </g>
      )}
      {kind === 'EDIFICACAO' && (
        <g>
          <rect x={-12} y={-8} width={24} height={16} fill={`${color}18`} stroke={color} strokeWidth={1.4} />
          <line x1={-12} y1={-8} x2={12} y2={8} stroke={color} strokeWidth={0.8} strokeDasharray="2 2" />
          <line x1={-12} y1={8} x2={12} y2={-8} stroke={color} strokeWidth={0.8} strokeDasharray="2 2" />
        </g>
      )}
      {label &&
        kind !== 'LUMINARIA_LED' &&
        kind !== 'FLUXO_CIRCUITO' &&
        kind !== 'SETA_NORTE' && (
          <text
            x={0}
            y={20}
            textAnchor="middle"
            fontSize={7.5}
            fontWeight="800"
            fill={color}
          >
            {label}
          </text>
        )}
    </g>
  );
};
