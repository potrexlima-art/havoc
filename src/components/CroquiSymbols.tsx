import React from 'react';
import type {
  CemigBlockKind,
  EquipmentSide,
  FenceRecord,
  FenceType,
  GuyWireType,
  IpSupportType,
  PoleStatus,
  PoleType,
  SurveyPoint,
  SwitchType,
  TransformerCategory,
} from '../types/models';
import {
  CALIBRATED_ATTACHMENT_CLEARANCE_PX,
  CALIBRATED_POLE_OUTER_RADIUS_PX,
  computeIpPetalAngles,
} from '../lib/cemigCadGeometry';

export function resolveEquipmentSideAngleDeg(
  side: EquipmentSide | undefined,
  baseDeg: number,
  fallbackDeg: number,
): number {
  if (!side) return fallbackDeg;
  if (side === 'ESQUERDA') return baseDeg - 90;
  if (side === 'DIREITA') return baseDeg + 90;
  if (side === 'FRENTE') return baseDeg;
  return baseDeg + 180; // ATRAS
}

export function resolvePrBtSide(
  pt: Pick<SurveyPoint, 'ladoPrBt' | 'grounding' | 'transformerKva' | 'hasSurgeArrester'>,
): 'ESQUERDA' | 'DIREITA' {
  if (pt.ladoPrBt) return pt.ladoPrBt;
  // Quando houver Aterramento/Trafo/PR-MT no lado direito da haste, coloca PR-BT automaticamente no lado oposto
  const hasGroundingCluster = Boolean(
    pt.grounding || pt.transformerKva || pt.hasSurgeArrester,
  );
  return hasGroundingCluster ? 'ESQUERDA' : 'DIREITA';
}

export function resolvePrBtAngleDeg(
  pt: Pick<
    SurveyPoint,
    'ladoPrBt' | 'grounding' | 'transformerKva' | 'hasSurgeArrester' | 'blockRotationDeg' | 'rotationDeg'
  >,
): number {
  const baseRot = pt.rotationDeg ?? pt.blockRotationDeg ?? 0;
  const side = resolvePrBtSide(pt);
  return side === 'ESQUERDA' ? baseRot + 180 : baseRot;
}
import {
  formatCemigTransformerLabel,
  formatRemoSwitchTag,
  isDeadEndStructure,
  resolvePointGuyingAnchors,
} from '../lib/remoCemigFormatting';
import { resolveFlyTapStatusColor } from '../lib/cemigBlocksCatalog';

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

export interface FenceGeometryUtm {
  vertices: Array<{ easting: number; northing: number }>;
  totalLengthM: number;
  longestSegmentIndex: number;
  segmentStart: { easting: number; northing: number };
  segmentEnd: { easting: number; northing: number };
  anchorEasting: number;
  anchorNorthing: number;
}

export function computeFenceGeometryUtm(
  fn: Pick<FenceRecord, 'vertices' | 'fromPointId' | 'toPointId' | 'lengthM'>,
  pointMap?: Map<string, Pick<SurveyPoint, 'easting' | 'northing'>>,
): FenceGeometryUtm | null {
  let vertices: Array<{ easting: number; northing: number }> = [];
  if (fn.vertices && fn.vertices.length >= 2) {
    vertices = fn.vertices.filter(
      (v) => Number.isFinite(v.easting) && Number.isFinite(v.northing),
    );
  } else if (pointMap) {
    const fromPt = fn.fromPointId ? pointMap.get(fn.fromPointId) : undefined;
    const toPt = fn.toPointId ? pointMap.get(fn.toPointId) : undefined;
    if (
      fromPt &&
      toPt &&
      Number.isFinite(fromPt.easting) &&
      Number.isFinite(fromPt.northing) &&
      Number.isFinite(toPt.easting) &&
      Number.isFinite(toPt.northing)
    ) {
      vertices = [
        { easting: fromPt.easting, northing: fromPt.northing },
        { easting: toPt.easting, northing: toPt.northing },
      ];
    }
  }
  if (vertices.length < 2) return null;

  let sumLen = 0;
  let longestSegmentIndex = 0;
  let longestSegLen = -1;
  for (let i = 0; i < vertices.length - 1; i++) {
    const v1 = vertices[i];
    const v2 = vertices[i + 1];
    const segLen = Math.hypot(v2.easting - v1.easting, v2.northing - v1.northing);
    sumLen += segLen;
    if (segLen > longestSegLen) {
      longestSegLen = segLen;
      longestSegmentIndex = i;
    }
  }

  const totalLengthM =
    sumLen > 0.05
      ? sumLen
      : Number.isFinite(fn.lengthM) && fn.lengthM > 0
        ? fn.lengthM
        : 0;
  const segmentStart = vertices[longestSegmentIndex];
  const segmentEnd = vertices[longestSegmentIndex + 1];
  const anchorEasting = (segmentStart.easting + segmentEnd.easting) / 2;
  const anchorNorthing = (segmentStart.northing + segmentEnd.northing) / 2;

  return {
    vertices,
    totalLengthM,
    longestSegmentIndex,
    segmentStart,
    segmentEnd,
    anchorEasting,
    anchorNorthing,
  };
}

export function formatFenceTypeName(
  fn: Partial<Pick<FenceRecord, 'fenceType' | 'wireCount' | 'notes'>> & {
    tipo?: string;
    descricao?: string;
    material?: string;
  },
): string {
  const candidates = [fn.material, fn.descricao, fn.tipo];
  const custom = candidates.find((c) => typeof c === 'string' && c.trim().length > 0)?.trim();
  if (custom) {
    const u = custom.toUpperCase();
    if (u === 'FAF') return 'CERCA ARAME FARPADO';
    if (u === 'FAL') return 'CERCA ARAME LISO';
    return u;
  }
  if (fn.fenceType === 'FAF') return 'CERCA ARAME FARPADO';
  if (fn.fenceType === 'FAL') return 'CERCA ARAME LISO';
  return 'CERCA';
}

export function formatFenceTechnicalLabel(
  fn: Partial<Pick<FenceRecord, 'fenceType' | 'wireCount' | 'lengthM' | 'notes'>> & {
    tipo?: string;
    descricao?: string;
    material?: string;
  },
  computedLengthM?: number,
): string {
  const typeName = formatFenceTypeName(fn);
  const lenM =
    typeof computedLengthM === 'number' &&
    Number.isFinite(computedLengthM) &&
    computedLengthM > 0
      ? computedLengthM
      : typeof fn.lengthM === 'number' && Number.isFinite(fn.lengthM) && fn.lengthM > 0
        ? fn.lengthM
        : 0;
  const rounded = Math.round(lenM);
  return rounded > 0 ? `${typeName} - ${rounded}m` : typeName;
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
  | 'ACO_IP'
  | 'ORNAMENTAL_IP'
  | 'PADRAO_QM'
  | 'CAIXA_CP'
  | 'PONTO_TOPOGRAFICO'
  | 'REMOVER_EXISTENTE'
  | 'POSTE_NOVO'
  | 'POSTE_DESLOCAR'
  | 'ARVORE';

export function resolvePoleSymbolKind(
  status: PoleStatus,
  poleType: PoleType,
): CroquiSymbolKind {
  if (poleType === 'PONTO_TOPOGRAFICO') return 'PONTO_TOPOGRAFICO';
  if (poleType === 'PADRAO_ENTRADA') return 'PADRAO_QM';
  if (poleType === 'CAIXA_PASSAGEM') return 'CAIXA_CP';
  if (status === 'RETIRAR') return 'REMOVER_EXISTENTE';
  if (poleType === 'ACO') return 'ACO_IP';
  if (poleType === 'ORNAMENTAL') return 'ORNAMENTAL_IP';
  if (status === 'IMPLANTAR') return 'POSTE_NOVO';
  if (status === 'DESLOCAR') return 'POSTE_DESLOCAR';
  if (poleType === 'MADEIRA') return 'MADEIRA';
  if (poleType === 'DUPLO_T') return 'DT_EXISTENTE';
  return 'CIRCULAR_EXISTENTE';
}

export function resolvePoleSymbolColor(
  kind: CroquiSymbolKind,
  status?: PoleStatus,
): string {
  if (
    status === 'IMPLANTAR' &&
    kind !== 'PONTO_TOPOGRAFICO' &&
    kind !== 'ARVORE'
  ) {
    return CAD_COLORS.RED;
  }
  if (status === 'RETIRAR' && kind !== 'PONTO_TOPOGRAFICO') {
    return CAD_COLORS.GREEN;
  }
  if (status === 'DESLOCAR' && kind !== 'PONTO_TOPOGRAFICO') {
    return CAD_COLORS.ORANGE;
  }
  switch (kind) {
    case 'POSTE_NOVO':
      return CAD_COLORS.RED;
    case 'POSTE_DESLOCAR':
      return CAD_COLORS.ORANGE;
    case 'REMOVER_EXISTENTE':
    case 'ARVORE':
      return CAD_COLORS.GREEN;
    case 'ACO_IP':
    case 'ORNAMENTAL_IP':
      return '#06B6D4';
    case 'PADRAO_QM':
      return '#F59E0B';
    case 'CAIXA_CP':
      return '#A855F7';
    case 'PONTO_TOPOGRAFICO':
      return '#F59E0B';
    case 'MADEIRA':
    case 'DT_EXISTENTE':
    case 'CIRCULAR_EXISTENTE':
      return CAD_COLORS.BLUE;
  }
}

interface CroquiSymbolProps {
  kind: CroquiSymbolKind;
  scale?: number;
  rotationDeg?: number;
  status?: PoleStatus;
  poleType?: PoleType;
  isConcreted?: boolean;
  ipSupportType?: IpSupportType;
}

/** Pétalas / Projetores de Iluminação Pública ancorados fora da borda externa do poste */
export const IpSupportPetalsSymbol: React.FC<{
  supportType?: IpSupportType;
  color: string;
  status?: PoleStatus;
  isConcreted?: boolean;
  rotationDeg?: number;
}> = ({ supportType, color, status, isConcreted = false, rotationDeg = 0 }) => {
  const angles = computeIpPetalAngles(supportType);
  if (angles.length === 0) return null;
  const rInner = isConcreted
    ? CALIBRATED_POLE_OUTER_RADIUS_PX + 5.0
    : CALIBRATED_POLE_OUTER_RADIUS_PX + CALIBRATED_ATTACHMENT_CLEARANCE_PX;
  const rOuter = rInner + 6.8;
  const isRetirar = status === 'RETIRAR';

  return (
    <g transform={rotationDeg !== 0 ? `rotate(${rotationDeg})` : undefined}>
      {angles.map((ang) => (
        <g key={`ip-petal-${ang}`} transform={`rotate(${ang})`}>
          <line x1={rInner - 2.2} y1={0} x2={rInner} y2={0} stroke={color} strokeWidth={1.3} />
          <polygon
            points={`${rInner},-2.4 ${rOuter},-4.4 ${rOuter},4.4 ${rInner},2.4`}
            fill={status === 'IMPLANTAR' ? `${color}33` : 'none'}
            stroke={color}
            strokeWidth={1.4}
            strokeLinejoin="round"
          />
          {isRetirar && (
            <g stroke={CAD_COLORS.GREEN} strokeWidth={1.35} strokeLinecap="round">
              <line x1={rInner - 0.5} y1={-4.2} x2={rOuter + 0.5} y2={4.2} />
              <line x1={rInner - 0.5} y1={4.2} x2={rOuter + 0.5} y2={-4.2} />
            </g>
          )}
        </g>
      ))}
    </g>
  );
};

export const CroquiSymbol: React.FC<CroquiSymbolProps> = ({
  kind,
  scale = 1,
  rotationDeg = 0,
  status,
  poleType,
  isConcreted = false,
  ipSupportType,
}) => {
  const transform = scale !== 1 ? `scale(${scale})` : undefined;
  const rotTransform =
    rotationDeg !== 0
      ? scale !== 1
        ? `rotate(${rotationDeg}) scale(${scale})`
        : `rotate(${rotationDeg})`
      : transform;

  const effStatus: PoleStatus =
    status ??
    (kind === 'POSTE_NOVO'
      ? 'IMPLANTAR'
      : kind === 'REMOVER_EXISTENTE'
        ? 'RETIRAR'
        : kind === 'POSTE_DESLOCAR'
          ? 'DESLOCAR'
          : 'EXISTENTE');
  const effColor = resolvePoleSymbolColor(kind, effStatus);

  const renderRetirarX = (r = 9.5) => (
    <g stroke={CAD_COLORS.GREEN} strokeWidth={1.85} strokeLinecap="round">
      <line x1={-r} y1={-r} x2={r} y2={r} />
      <line x1={r} y1={-r} x2={-r} y2={r} />
    </g>
  );

  const renderConcretingRing = () => {
    if (!isConcreted) return null;
    const ticks = Array.from({ length: 12 }, (_, idx) => {
      const rad = (idx * 30 * Math.PI) / 180;
      return {
        x1: Math.cos(rad) * 10.6,
        y1: Math.sin(rad) * 10.6,
        x2: Math.cos(rad) * 13.4,
        y2: Math.sin(rad) * 13.4,
      };
    });
    return (
      <g>
        <circle
          r={13.5}
          fill="none"
          stroke={effColor}
          strokeWidth={1.45}
          strokeDasharray="3.2 2.2"
        />
        {ticks.map((tk, i) => (
          <line
            key={`concr-${i}`}
            x1={tk.x1}
            y1={tk.y1}
            x2={tk.x2}
            y2={tk.y2}
            stroke={effColor}
            strokeWidth={1.25}
          />
        ))}
        {effStatus === 'RETIRAR' && renderRetirarX(13.8)}
      </g>
    );
  };

  const renderPetals = () =>
    ipSupportType ? (
      <IpSupportPetalsSymbol
        supportType={ipSupportType}
        color={effColor}
        status={effStatus}
        isConcreted={isConcreted}
        rotationDeg={rotationDeg}
      />
    ) : null;

  // Respeitar poleType explícito (DT / Madeira / Circular) mesmo quando status é IMPLANTAR ou RETIRAR
  if (
    poleType === 'DUPLO_T' &&
    kind !== 'CAIXA_CP' &&
    kind !== 'PADRAO_QM' &&
    kind !== 'PONTO_TOPOGRAFICO' &&
    kind !== 'ARVORE'
  ) {
    return (
      <g transform={transform}>
        <g transform={rotationDeg !== 0 ? `rotate(${rotationDeg})` : undefined}>
          <rect
            x={-4.5}
            y={-9}
            width={9}
            height={18}
            fill="none"
            stroke={effColor}
            strokeWidth={1.9}
          />
          {effStatus === 'EXISTENTE' && (
            <rect x={0} y={-9} width={4.5} height={18} fill={effColor} fillOpacity={0.28} />
          )}
          {effStatus === 'IMPLANTAR' && (
            <rect x={0} y={-9} width={4.5} height={18} fill={effColor} />
          )}
          {effStatus === 'RETIRAR' && (
            <g stroke={CAD_COLORS.GREEN} strokeWidth={1.8} strokeLinecap="round">
              <line x1={-6} y1={-10} x2={6} y2={10} />
              <line x1={6} y1={-10} x2={-6} y2={10} />
            </g>
          )}
        </g>
        {effStatus === 'DESLOCAR' && (
          <g transform={rotationDeg !== 0 ? `rotate(${rotationDeg})` : undefined}>
            <line x1={-10} y1={0} x2={13} y2={0} stroke={CAD_COLORS.ORANGE} strokeWidth={1.8} />
            <polyline points="8.5,-4 13.5,0 8.5,4" fill="none" stroke={CAD_COLORS.ORANGE} strokeWidth={1.8} />
          </g>
        )}
        {renderConcretingRing()}
        {renderPetals()}
      </g>
    );
  }

  if (
    poleType === 'MADEIRA' &&
    (kind === 'POSTE_NOVO' || kind === 'REMOVER_EXISTENTE' || kind === 'MADEIRA')
  ) {
    return (
      <g transform={transform}>
        <circle r={8.5} fill="none" stroke={effColor} strokeWidth={1.9} />
        {effStatus === 'IMPLANTAR' && (
          <path d="M 0 -8.5 A 8.5 8.5 0 0 1 0 8.5 Z" fill={effColor} />
        )}
        {effStatus === 'RETIRAR' && renderRetirarX(9.2)}
        {renderConcretingRing()}
        {renderPetals()}
      </g>
    );
  }

  switch (kind) {
    case 'MADEIRA':
      // Madeira (Existente): Círculo simples vazado - Azul #0000FF
      return (
        <g transform={transform}>
          <circle
            r={8.5}
            fill="none"
            stroke={effColor}
            strokeWidth={2}
          />
          {effStatus === 'IMPLANTAR' && (
            <path d="M 0 -8.5 A 8.5 8.5 0 0 1 0 8.5 Z" fill={effColor} />
          )}
          {effStatus === 'RETIRAR' && renderRetirarX(9.2)}
          {renderConcretingRing()}
          {renderPetals()}
        </g>
      );

    case 'DT_EXISTENTE':
      // DT Existente (Duplo T): Retângulo alinhado ao eixo da rua/vão via rotationDeg
      return (
        <g transform={transform}>
          <g transform={rotationDeg !== 0 ? `rotate(${rotationDeg})` : undefined}>
            <rect
              x={-4.5}
              y={-9}
              width={9}
              height={18}
              fill="none"
              stroke={CAD_COLORS.BLUE}
              strokeWidth={2}
            />
            <rect x={0} y={-9} width={4.5} height={18} fill={CAD_COLORS.BLUE} fillOpacity={0.28} />
          </g>
          {renderConcretingRing()}
          {renderPetals()}
        </g>
      );

    case 'CIRCULAR_EXISTENTE':
      // Circular Existente: Dois círculos concêntricos vazados - Azul #0000FF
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
          {renderConcretingRing()}
          {renderPetals()}
        </g>
      );

    case 'REMOVER_EXISTENTE':
      // Remover Existente: Dois círculos concêntricos atravessados por "X" diagonal - Verde #00FF00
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
          {renderRetirarX(9.4)}
          {renderConcretingRing()}
          {renderPetals()}
        </g>
      );

    case 'POSTE_NOVO':
      // Poste Circular A Instalar (Padrão CAD CEMIG): dois círculos concêntricos com meia-lua direita preenchida em vermelho
      return (
        <g transform={transform}>
          <circle
            r={9}
            fill="none"
            stroke={CAD_COLORS.RED}
            strokeWidth={1.9}
          />
          <path
            d="M 0 -9 A 9 9 0 0 1 0 9 L 0 4.5 A 4.5 4.5 0 0 0 0 -4.5 Z"
            fill={CAD_COLORS.RED}
          />
          <circle
            r={4.5}
            fill="none"
            stroke={CAD_COLORS.RED}
            strokeWidth={1.6}
          />
          {renderConcretingRing()}
          {renderPetals()}
        </g>
      );

    case 'POSTE_DESLOCAR':
      // Poste a Deslocar (Remanejar): Dois círculos concêntricos laranja + seta direcional rotacionável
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
          <g transform={rotationDeg !== 0 ? `rotate(${rotationDeg})` : undefined}>
            <line x1={-11} y1={0} x2={13} y2={0} stroke={CAD_COLORS.ORANGE} strokeWidth={1.8} strokeLinecap="round" />
            <polyline points="8.5,-4 13.5,0 8.5,4" fill="none" stroke={CAD_COLORS.ORANGE} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
          </g>
          {renderConcretingRing()}
          {renderPetals()}
        </g>
      );

    case 'ACO_IP': {
      // Poste de Aço Seção Circular/Poligonal (CN, ES, PG, CT): Círculo com núcleo interno
      const col = effColor;
      return (
        <g transform={transform}>
          <circle r={8.5} fill="none" stroke={col} strokeWidth={1.9} />
          {effStatus === 'IMPLANTAR' ? (
            <circle r={4.2} fill={col} stroke={col} strokeWidth={1.4} />
          ) : effStatus === 'RETIRAR' ? (
            <>
              <rect x={-3.6} y={-3.6} width={7.2} height={7.2} fill="none" stroke={col} strokeWidth={1.4} />
              {renderRetirarX(9.2)}
            </>
          ) : (
            <circle r={4.2} fill="none" stroke={col} strokeWidth={1.5} />
          )}
          {renderConcretingRing()}
          {renderPetals()}
        </g>
      );
    }

    case 'ORNAMENTAL_IP': {
      // Poste de Aço para IP Ornamental: Círculo bipartido verticalmente
      const col = effColor;
      return (
        <g transform={transform}>
          <circle r={8.5} fill="none" stroke={col} strokeWidth={1.9} />
          <line x1={0} y1={-8.5} x2={0} y2={8.5} stroke={col} strokeWidth={1.5} />
          {effStatus === 'IMPLANTAR' && (
            <path d="M 0 -8.5 A 8.5 8.5 0 0 1 0 8.5 Z" fill={col} />
          )}
          {effStatus === 'RETIRAR' && renderRetirarX(9.2)}
          {renderConcretingRing()}
          {renderPetals()}
        </g>
      );
    }

    case 'PADRAO_QM': {
      const col =
        status && status !== 'EXISTENTE' ? resolveCadStatusColor(status) : '#F59E0B';
      const fillCol =
        status === 'IMPLANTAR' ? 'rgba(255,0,0,0.22)' : 'rgba(245,158,11,0.2)';
      return (
        <g transform={transform}>
          <rect x={-8} y={-8} width={16} height={16} fill={fillCol} stroke={col} strokeWidth={1.8} />
          <text x={0} y={3} textAnchor="middle" fontSize={7.5} fontWeight="900" fill={col}>QM</text>
        </g>
      );
    }

    case 'CAIXA_CP': {
      // Caixa de Passagem CAD CEMIG:
      // EXISTENTE (Azul): quadrado vazado simples | IMPLANTAR (Vermelho): quadrado dividido na diagonal c/ triângulo preenchido | RETIRAR (Verde): quadrado com X
      const col = resolveCadStatusColor(effStatus);
      return (
        <g transform={rotTransform}>
          {effStatus === 'IMPLANTAR' ? (
            <>
              <rect x={-7.5} y={-7.5} width={15} height={15} fill="none" stroke={col} strokeWidth={1.8} />
              <polygon points="-7.5,-7.5 7.5,-7.5 7.5,7.5" fill={col} />
            </>
          ) : effStatus === 'RETIRAR' ? (
            <>
              <rect x={-7.5} y={-7.5} width={15} height={15} fill="none" stroke={col} strokeWidth={1.8} />
              <line x1={-7.5} y1={-7.5} x2={7.5} y2={7.5} stroke={col} strokeWidth={1.6} />
              <line x1={7.5} y1={-7.5} x2={-7.5} y2={7.5} stroke={col} strokeWidth={1.6} />
            </>
          ) : (
            <rect
              x={-7.5}
              y={-7.5}
              width={15}
              height={15}
              fill="none"
              stroke={col}
              strokeWidth={1.8}
              strokeDasharray={effStatus === 'DESLOCAR' ? '3 2' : undefined}
            />
          )}
        </g>
      );
    }

    case 'PONTO_TOPOGRAFICO':
      // Ponto Topográfico / Interferência: marcador discreto (cruzeta + pequeno triângulo de referência, sem bloco de poste)
      return (
        <g transform={transform}>
          <line x1={-6} y1={0} x2={6} y2={0} stroke="#F59E0B" strokeWidth={1.3} strokeLinecap="round" />
          <line x1={0} y1={-6} x2={0} y2={6} stroke="#F59E0B" strokeWidth={1.3} strokeLinecap="round" />
          <polygon
            points="0,-4.5 4,3 -4,3"
            fill="rgba(245,158,11,0.18)"
            stroke="#F59E0B"
            strokeWidth={1.2}
          />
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
  status?: PoleStatus;
  rStart?: number;
}> = ({ type, color, angleDeg = 0, scale = 1, status, rStart = 0 }) => {
  const parts: string[] = [];
  if (angleDeg !== 0) parts.push(`rotate(${angleDeg})`);
  if (scale !== 1) parts.push(`scale(${scale})`);
  const transform = parts.length > 0 ? parts.join(' ') : undefined;
  const x0 = rStart;

  if (type === 'SUBSOLO_PASSEIO') {
    // Estai de Subsolo / Passeio: Linha terminando em gancho / U quadrado
    return (
      <g transform={transform}>
        <line
          x1={x0}
          y1={0}
          x2={18}
          y2={0}
          stroke={color}
          strokeWidth={1.65}
          strokeLinecap="round"
        />
        <path
          d="M 23 -4.8 L 18 -4.8 L 18 4.8 L 23 4.8"
          fill="none"
          stroke={color}
          strokeWidth={1.65}
          strokeLinejoin="miter"
          strokeLinecap="round"
        />
        {status === 'IMPLANTAR' && (
          <circle cx={20} cy={0} r={5.8} fill="none" stroke={color} strokeWidth={1.15} />
        )}
        {status === 'RETIRAR' && (
          <g stroke={CAD_COLORS.GREEN} strokeWidth={1.3}>
            <line x1={15.5} y1={-4.5} x2={23.5} y2={4.5} />
            <line x1={23.5} y1={-4.5} x2={15.5} y2={4.5} />
          </g>
        )}
      </g>
    );
  }

  // Estai de Âncora / Solo: Linha com "Y" na ponta (cápsula circular se A Instalar, X se A Retirar)
  return (
    <g transform={transform}>
      <line
        x1={x0}
        y1={0}
        x2={18.5}
        y2={0}
        stroke={color}
        strokeWidth={1.65}
        strokeLinecap="round"
      />
      <polyline
        points="23,-4.6 18.5,0 23,4.6"
        fill="none"
        stroke={color}
        strokeWidth={1.65}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {status === 'IMPLANTAR' && (
        <circle cx={20.5} cy={0} r={5.8} fill="none" stroke={color} strokeWidth={1.15} />
      )}
      {status === 'RETIRAR' && (
        <g stroke={CAD_COLORS.GREEN} strokeWidth={1.3}>
          <line x1={15.5} y1={-4.5} x2={23.5} y2={4.5} />
          <line x1={23.5} y1={-4.5} x2={15.5} y2={4.5} />
        </g>
      )}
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
      {/* Hollow/solid ND-3.1 triangle pointing at pole stem tip */}
      <polygon
        points="-7.5,-4.5 7.5,-4.5 0,8.5"
        fill={category === 'EXCLUSIVO' ? color : '#FFFFFF'}
        stroke={color}
        strokeWidth={1.7}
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
  showLabel?: boolean;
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
  showLabel = true,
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
      {showLabel && (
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
      )}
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
  angleDeg?: number;
  labelText?: string;
  scale?: number;
}> = ({ color, angleDeg = 0, labelText, scale = 1 }) => {
  const parts: string[] = [];
  if (angleDeg !== 0) parts.push(`rotate(${angleDeg})`);
  if (scale !== 1) parts.push(`scale(${scale})`);
  const transform = parts.length > 0 ? parts.join(' ') : undefined;
  return (
    <g transform={transform} stroke={color} strokeWidth={1.7} strokeLinecap="round">
      {/* Dois traços paralelos perpendiculares (—||—) encostados na borda externa do poste (r=9..14) */}
      <line x1={8.5} y1={0} x2={11} y2={0} />
      <line x1={11} y1={-5.2} x2={11} y2={5.2} />
      <line x1={14} y1={-5.2} x2={14} y2={5.2} />
      <line x1={14} y1={0} x2={17.5} y2={0} />
      {labelText && labelText !== 'NONE' && (
        <g transform="translate(22, -7)">
          <text
            x={0}
            y={0}
            transform={angleDeg ? `rotate(${-angleDeg})` : undefined}
            textAnchor="start"
            fontSize={6.2}
            fontWeight="900"
            fill={color}
            stroke="none"
          >
            {labelText}
          </text>
        </g>
      )}
    </g>
  );
};

/** Símbolo oficial ND-3.1 (pág. 14-6) de Chave Fusível diretamente sobre o vão da rede */
export const FuseCutoutOnSpanSymbol: React.FC<{
  type: SwitchType;
  ratingLabel?: string;
  color: string;
  angleDeg?: number;
  status?: PoleStatus;
}> = ({ type, ratingLabel, color, angleDeg = 0, status }) => (
  <g transform={`rotate(${angleDeg})`}>
    <g transform="translate(17, 0)">
      {/* Semicírculo/círculo base na linha do condutor + haste inclinada ND-3.1 */}
      <circle cx={-3.2} cy={0} r={2.2} fill="#FFFFFF" stroke={color} strokeWidth={1.5} />
      <path d="M 3.2 -2.2 A 2.2 2.2 0 1 1 3.2 2.2" fill="none" stroke={color} strokeWidth={1.5} />
      <line x1={-2.2} y1={-1.5} x2={5.5} y2={-7.5} stroke={color} strokeWidth={1.7} strokeLinecap="round" />
      {type === 'CHAVE_FUSIVEL' && (
        <rect
          x={-0.6}
          y={-6.4}
          width={4.6}
          height={2.1}
          transform="rotate(-38 1.7 -5.3)"
          fill="#FFFFFF"
          stroke={color}
          strokeWidth={1.15}
        />
      )}
      {type === 'CHAVE_CAMARA_EXTINCAO' && (
        <circle cx={5.5} cy={-7.5} r={2.3} fill="#FFFFFF" stroke={color} strokeWidth={1.3} />
      )}
      {status === 'IMPLANTAR' && (
        <ellipse cx={1.2} cy={-2.8} rx={7.5} ry={6.2} fill="none" stroke={color} strokeWidth={1.05} />
      )}
      {status === 'RETIRAR' && (
        <g stroke={CAD_COLORS.GREEN} strokeWidth={1.25}>
          <line x1={-4.5} y1={-7} x2={6.5} y2={2.5} />
          <line x1={6.5} y1={-7} x2={-4.5} y2={2.5} />
        </g>
      )}
      {ratingLabel && (
        <g transform="translate(2, -12)">
          <text
            x={0}
            y={0}
            transform={angleDeg ? `rotate(${-angleDeg})` : undefined}
            textAnchor="middle"
            fontSize={6.2}
            fontWeight="900"
            fill={color}
          >
            {ratingLabel}
          </text>
        </g>
      )}
    </g>
  </g>
);

/** Seta invertida de encabeçamento com a ponta (`apex`) encostada na borda do círculo do poste apontando para o centro (sem texto daN) */
export const DeadEndArrowSymbol: React.FC<{
  color: string;
  angleDeg: number;
}> = ({ color, angleDeg }) => (
  <g transform={`rotate(${angleDeg})`}>
    <polygon points="9,0 15.2,-3.8 14,0 15.2,3.8" fill={color} />
    <line x1={14} y1={0} x2={20} y2={0} stroke={color} strokeWidth={1.7} strokeLinecap="round" />
  </g>
);

/**
 * Conjunto vetorial CEMIG ND-3.1 atrás do poste (no eixo `rot`, padrão perpendicular -90°):
 * - Única haste reta axial saindo da borda do poste (`r=9` até `43`, proporcional a 10m).
 * - Na ponta (`100%`): vértice do triângulo equilátero conectado à linha e base plana para fora
 *   (vazado se Existente, preenchido sólido se A Instalar), com identificação centralizada fora da base.
 * - A 40% do comprimento: ramo lateral perpendicular (90°) com Para-raios MT + Aterramento (sem chave fusível).
 */
export const GroupedRemoTrafoAssembly: React.FC<{
  pt: SurveyPoint;
  color: string;
  rot?: number;
}> = ({ pt, color, rot = -90 }) => {
  const hasTrafo = Boolean(pt.transformerKva || pt.transformerCode || pt.transformerNumber);
  const hasArrester = hasTrafo ? pt.hasSurgeArrester !== false : Boolean(pt.hasSurgeArrester);
  const hasGrounding = Boolean(pt.grounding) || hasArrester || hasTrafo;
  const hasSwitch = Boolean(pt.switchType || pt.switchRating);
  const trafoTag = formatCemigTransformerLabel(pt);
  const switchTag = formatRemoSwitchTag(pt);
  const counterRot = rot ? `rotate(${-rot})` : undefined;

  if (!hasTrafo && !hasArrester && !hasGrounding) {
    return null;
  }

  const isImplantar = pt.status === 'IMPLANTAR';
  const isRetirar = pt.status === 'RETIRAR';
  const isThreePhase = pt.transformerPhase !== 'MONOFASICO';
  const rBase = pt.isConcreted
    ? CALIBRATED_POLE_OUTER_RADIUS_PX + 5.0
    : CALIBRATED_POLE_OUTER_RADIUS_PX + 1.8; // nunca sobrepõe a borda do poste
  const stemEndX = hasTrafo ? rBase + 28 : rBase + 20;

  return (
    <g>
      {/* 1) HASTE CENTRAL: do offset calibrado do poste até o triângulo do Trafo */}
      <line x1={rBase} y1={0} x2={stemEndX} y2={0} stroke={color} strokeWidth={1.65} strokeLinecap="round" />

      {/* 2) HASTE ESQUERDA (-22°): Para-raios BT (retângulo + diagonal S) -> Garfo U (Chave Fusível) */}
      {(hasSwitch || pt.hasSurgeArresterBt || hasTrafo) && (
        <g transform={`translate(${rBase}, 0) rotate(-22)`}>
          <line x1={0} y1={0} x2={27} y2={0} stroke={color} strokeWidth={1.4} />
          {/* Bloco Para-raios BT */}
          <rect x={8} y={-2.8} width={8.5} height={5.6} fill="none" stroke={color} strokeWidth={1.25} />
          <path d="M 8 -2.8 L 16.5 2.8" stroke={color} strokeWidth={1.15} fill="none" />
          {/* Garfo U (Chave / Porta-fusível) */}
          <path d="M 27 -4.2 L 32.5 -4.2 M 27 4.2 L 32.5 4.2 M 27 -4.2 L 27 4.2" fill="none" stroke={color} strokeWidth={1.4} />
          {isImplantar && (
            <>
              <rect x={6.5} y={-4.8} width={11.5} height={9.6} rx={4.5} fill="none" stroke={color} strokeWidth={1.05} />
              <rect x={24.5} y={-6.2} width={10.5} height={12.4} rx={5.0} fill="none" stroke={color} strokeWidth={1.05} />
            </>
          )}
          {isRetirar && (
            <g stroke={CAD_COLORS.GREEN} strokeWidth={1.25} strokeLinecap="round">
              <line x1={7} y1={-4.5} x2={17} y2={4.5} />
              <line x1={7} y1={4.5} x2={17} y2={-4.5} />
              <line x1={25} y1={-5.5} x2={34} y2={5.5} />
              <line x1={25} y1={5.5} x2={34} y2={-5.5} />
            </g>
          )}
        </g>
      )}

      {/* 3) HASTE DIREITA (+22°): Para-raios AT + Aterramento (3 traços paralelos) */}
      {(hasArrester || hasGrounding) && (
        <g transform={`translate(${rBase}, 0) rotate(22)`}>
          <line x1={0} y1={0} x2={29} y2={0} stroke={color} strokeWidth={1.4} />
          {/* Para-raios AT (3 barras paralelas) */}
          {hasArrester && (
            <g stroke={color} strokeWidth={1.3} strokeLinecap="round">
              <line x1={10.5} y1={-4.2} x2={10.5} y2={4.2} />
              <line x1={12.8} y1={-3.6} x2={12.8} y2={3.6} />
              <line x1={15.1} y1={-3.0} x2={15.1} y2={3.0} />
            </g>
          )}
          {/* Aterramento (3 traços paralelos horizontais) */}
          {hasGrounding && (
            <g stroke={color} strokeWidth={1.35} strokeLinecap="round">
              <line x1={25.5} y1={-4.8} x2={25.5} y2={4.8} />
              <line x1={28.0} y1={-3.3} x2={28.0} y2={3.3} />
              <line x1={30.5} y1={-1.8} x2={30.5} y2={1.8} />
            </g>
          )}
          {isImplantar && (
            <>
              {hasArrester && (
                <rect x={8.2} y={-5.8} width={9.5} height={11.6} rx={4.5} fill="none" stroke={color} strokeWidth={1.05} />
              )}
              <rect x={23.2} y={-6.2} width={9.6} height={12.4} rx={4.6} fill="none" stroke={color} strokeWidth={1.05} />
            </>
          )}
          {isRetirar && (
            <g stroke={CAD_COLORS.GREEN} strokeWidth={1.25} strokeLinecap="round">
              <line x1={9} y1={-5} x2={17} y2={5} />
              <line x1={9} y1={5} x2={17} y2={-5} />
              <line x1={24} y1={-5.5} x2={32} y2={5.5} />
              <line x1={24} y1={5.5} x2={32} y2={-5.5} />
            </g>
          )}
        </g>
      )}

      {/* Triângulo invertido do Trafo (vazado Mono / metade preenchida Trifásico) */}
      {hasTrafo && (
        <g>
          <polygon
            points={`${stemEndX},0 ${stemEndX + 11.5},-7.0 ${stemEndX + 11.5},7.0`}
            fill="none"
            stroke={color}
            strokeWidth={1.75}
            strokeLinejoin="miter"
          />
          {isThreePhase && (
            <polygon
              points={`${stemEndX},0 ${stemEndX + 11.5},0 ${stemEndX + 11.5},7.0`}
              fill={color}
            />
          )}
          {isRetirar && (
            <g stroke={CAD_COLORS.GREEN} strokeWidth={1.45} strokeLinecap="round">
              <line x1={stemEndX - 1} y1={-7.5} x2={stemEndX + 12.5} y2={7.5} />
              <line x1={stemEndX - 1} y1={7.5} x2={stemEndX + 12.5} y2={-7.5} />
            </g>
          )}
          {(trafoTag || switchTag) && (
            <g transform={`translate(${stemEndX + 20}, 0)`}>
              <g transform={counterRot}>
                {trafoTag && (
                  <g>
                    {isImplantar && (
                      <rect
                        x={-Math.max(16, trafoTag.length * 2.5 + 4)}
                        y={-5.5}
                        width={Math.max(32, trafoTag.length * 5.0 + 8)}
                        height={10.5}
                        rx={5.2}
                        fill="none"
                        stroke={color}
                        strokeWidth={1.0}
                      />
                    )}
                    <text
                      x={0}
                      y={0}
                      dominantBaseline="middle"
                      textAnchor="middle"
                      fontSize={7.1}
                      fontWeight="900"
                      fill={color}
                    >
                      {trafoTag}
                    </text>
                    {isRetirar && (
                      <g stroke={CAD_COLORS.GREEN} strokeWidth={1.2} strokeLinecap="round">
                        <line
                          x1={-Math.max(14, trafoTag.length * 2.4)}
                          y1={-3.8}
                          x2={Math.max(14, trafoTag.length * 2.4)}
                          y2={3.8}
                        />
                        <line
                          x1={Math.max(14, trafoTag.length * 2.4)}
                          y1={-3.8}
                          x2={-Math.max(14, trafoTag.length * 2.4)}
                          y2={3.8}
                        />
                      </g>
                    )}
                  </g>
                )}
                {switchTag && (
                  <g transform="translate(0, -11.5)">
                    {isImplantar && (
                      <rect
                        x={-Math.max(18, switchTag.length * 2.4 + 4)}
                        y={-5.0}
                        width={Math.max(36, switchTag.length * 4.8 + 8)}
                        height={9.8}
                        rx={4.8}
                        fill="none"
                        stroke={color}
                        strokeWidth={0.95}
                      />
                    )}
                    <text
                      x={0}
                      y={0}
                      dominantBaseline="middle"
                      textAnchor="middle"
                      fontSize={6.2}
                      fontWeight="900"
                      fill={color}
                    >
                      {switchTag}
                    </text>
                    {isRetirar && (
                      <g stroke={CAD_COLORS.GREEN} strokeWidth={1.15} strokeLinecap="round">
                        <line
                          x1={-Math.max(16, switchTag.length * 2.3)}
                          y1={-3.4}
                          x2={Math.max(16, switchTag.length * 2.3)}
                          y2={3.4}
                        />
                        <line
                          x1={Math.max(16, switchTag.length * 2.3)}
                          y1={-3.4}
                          x2={-Math.max(16, switchTag.length * 2.3)}
                          y2={3.4}
                        />
                      </g>
                    )}
                  </g>
                )}
              </g>
            </g>
          )}
        </g>
      )}
    </g>
  );
};

export const CompositePoleAttachments: React.FC<{
  pt: SurveyPoint;
  color: string;
  spanAnglesDeg?: number[];
  btSectionSpanAngleDeg?: number;
}> = ({ pt, spanAnglesDeg = [], btSectionSpanAngleDeg }) => {
  const guyingAnchors = resolvePointGuyingAnchors(pt);
  const rot = pt.rotationDeg ?? pt.blockRotationDeg ?? 0;
  const trafoAxisDeg = rot - 90;
  const scl = pt.blockScale ?? 1;
  const statusCol = resolveCadStatusColor(pt.status);
  const switchTag = formatRemoSwitchTag(pt);

  const hasGroupedTrafo =
    Boolean(pt.transformerKva || pt.transformerCode || pt.transformerNumber) ||
    Boolean(pt.hasSurgeArrester) ||
    Boolean(pt.grounding);

  const hasFuseSwitch =
    pt.switchType === 'CHAVE_FUSIVEL' ||
    pt.switchType === 'CHAVE_CAMARA_EXTINCAO' ||
    Boolean(pt.specialEquipment?.includes('CHAVE_FUSIVEL'));
  const hasKnifeSwitch = pt.switchType === 'CHAVE_FACA';
  const hasSwitchOnNetwork = hasFuseSwitch || hasKnifeSwitch;

  const showDeadEndArrows = isDeadEndStructure(pt);

  const hasAttachments =
    guyingAnchors.length > 0 ||
    hasGroupedTrafo ||
    hasSwitchOnNetwork ||
    showDeadEndArrows ||
    Boolean(pt.hasSurgeArresterBt) ||
    Boolean(pt.hasBtSectioning) ||
    Boolean(pt.specialEquipment?.length);

  if (!hasAttachments) return null;

  const scaleTransform = scl !== 1 ? `scale(${scl})` : undefined;
  const isAssemblyLocked = pt.assemblyLocked !== false;
  const calibratedEdgeR = pt.isConcreted
    ? CALIBRATED_POLE_OUTER_RADIUS_PX + CALIBRATED_ATTACHMENT_CLEARANCE_PX + 1.3
    : CALIBRATED_POLE_OUTER_RADIUS_PX + 1.2;
  const primarySpanAngle = spanAnglesDeg[0] ?? 0;
  const deadEndAngles =
    spanAnglesDeg.length > 0 ? spanAnglesDeg : [0, 180];
  const switchKind: SwitchType = pt.switchType ?? 'CHAVE_FUSIVEL';
  const fuseAngleDeg = resolveEquipmentSideAngleDeg(
    pt.ladoChaveFusivel,
    isAssemblyLocked ? rot : primarySpanAngle,
    primarySpanAngle,
  );
  const knifeAngleDeg = resolveEquipmentSideAngleDeg(
    pt.ladoChaveFaca,
    isAssemblyLocked ? rot : primarySpanAngle,
    primarySpanAngle,
  );
  const prBtAngleDeg = isAssemblyLocked
    ? resolvePrBtAngleDeg(pt)
    : resolvePrBtAngleDeg({ ...pt, rotationDeg: 0, blockRotationDeg: 0 });

  return (
    <g transform={scaleTransform}>
      {guyingAnchors.map((anc) => {
        const ang = isAssemblyLocked
          ? anc.id === 'legacy-guy-1' && !pt.guyingAnchors?.length
            ? anc.angleDeg + rot
            : anc.angleDeg
          : anc.angleDeg;
        const ancScale =
          0.85 * Math.max(0.75, Math.min(1.65, (anc.lengthM ?? 6) / 6));
        return (
          <GuyWireSymbol
            key={anc.id}
            type={anc.type ?? 'ANCORA_SOLO'}
            color={statusCol}
            angleDeg={ang}
            scale={ancScale}
            status={pt.status}
            rStart={calibratedEdgeR}
          />
        );
      })}

      {/* Setas curtas de encabeçamento encostadas na borda do poste (sem texto daN) */}
      {showDeadEndArrows &&
        deadEndAngles.map((ang, idx) => (
          <DeadEndArrowSymbol
            key={`de-${idx}`}
            color={statusCol}
            angleDeg={ang}
          />
        ))}

      {/* Chave Fusível / Câmara de Extinção posicionada no lado selecionado (ladoChaveFusivel) */}
      {hasFuseSwitch && (
        <FuseCutoutOnSpanSymbol
          type={switchKind === 'CHAVE_CAMARA_EXTINCAO' ? 'CHAVE_CAMARA_EXTINCAO' : 'CHAVE_FUSIVEL'}
          ratingLabel={switchTag || 'CH-FUS 100A'}
          color={statusCol}
          angleDeg={fuseAngleDeg}
          status={pt.status}
        />
      )}

      {/* Chave Faca / Seccionadora posicionada no lado selecionado (ladoChaveFaca) */}
      {hasKnifeSwitch && (
        <FuseCutoutOnSpanSymbol
          type="CHAVE_FACA"
          ratingLabel={switchTag || 'CH-FACA'}
          color={statusCol}
          angleDeg={knifeAngleDeg}
          status={pt.status}
        />
      )}

      {/* Seccionamento BT (—||—) acoplado na borda externa do poste */}
      {pt.hasBtSectioning && (
        <BtSectioningSymbol
          color={statusCol}
          angleDeg={btSectionSpanAngleDeg ?? primarySpanAngle}
          labelText={pt.btSectioningLabel}
        />
      )}

      {/* Conjunto Axial Atrás do Poste: Haste reta -> Trafo triângulo ponta-para-dentro + PR/Terra */}
      {hasGroupedTrafo && (
        <g transform={trafoAxisDeg ? `rotate(${trafoAxisDeg})` : undefined}>
          <GroupedRemoTrafoAssembly pt={pt} color={statusCol} rot={trafoAxisDeg} />
        </g>
      )}

      {/* Para-raios de Baixa Tensão (PR-BT) na mesma geometria/escala técnica do Aterramento, ancorado fora da borda do poste */}
      {pt.hasSurgeArresterBt && (
        <g transform={`rotate(${prBtAngleDeg})`}>
          <line x1={calibratedEdgeR} y1={0} x2={calibratedEdgeR + 6.5} y2={0} stroke={statusCol} strokeWidth={1.45} strokeLinecap="round" />
          <path
            d={`M ${calibratedEdgeR + 6.5} 0 L ${calibratedEdgeR + 8.5} -2.3 L ${calibratedEdgeR + 11} 2.3 L ${calibratedEdgeR + 13.5} -2.3 L ${calibratedEdgeR + 15.5} 0`}
            fill="none"
            stroke={statusCol}
            strokeWidth={1.4}
            strokeLinejoin="round"
          />
          <line x1={calibratedEdgeR + 15.5} y1={0} x2={calibratedEdgeR + 19} y2={0} stroke={statusCol} strokeWidth={1.45} />
          {/* 3 barras decrescentes de descarga à terra idênticas ao Aterramento */}
          <line x1={calibratedEdgeR + 19} y1={-5} x2={calibratedEdgeR + 19} y2={5} stroke={statusCol} strokeWidth={1.45} strokeLinecap="round" />
          <line x1={calibratedEdgeR + 21.5} y1={-3.3} x2={calibratedEdgeR + 21.5} y2={3.3} stroke={statusCol} strokeWidth={1.45} strokeLinecap="round" />
          <line x1={calibratedEdgeR + 24} y1={-1.6} x2={calibratedEdgeR + 24} y2={1.6} stroke={statusCol} strokeWidth={1.45} strokeLinecap="round" />
          <g transform={`translate(${calibratedEdgeR + 28.5}, 0)`}>
            <text
              x={0}
              y={0}
              dominantBaseline="middle"
              textAnchor="middle"
              transform={prBtAngleDeg ? `rotate(${-prBtAngleDeg})` : undefined}
              fontSize={6.5}
              fontWeight="900"
              fill={statusCol}
            >
              PR-BT
            </text>
          </g>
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
  hideLabel?: boolean;
}> = ({ kind, status, label, kva, powerW, scale = 1, hideLabel = false }) => {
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
        <g>
          <rect
            x={-16}
            y={-7.5}
            width={32}
            height={15}
            rx={3.5}
            fill="#FFFFFF"
            fillOpacity={0.92}
            stroke={color}
            strokeWidth={1.1}
          />
          <text
            x={0}
            y={2.5}
            textAnchor="middle"
            fontSize={7.2}
            fontWeight="900"
            fill={color}
          >
            {powerW ? `${powerW}W C` : label || '150W C'}
          </text>
        </g>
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
      {kind === 'TORRE_LT' && (
        <g stroke={color} fill="none">
          {[12, 9, 6, 3].map((hs, idx) => (
            <rect
              key={`lt-sq-${idx}`}
              x={-hs}
              y={-hs}
              width={hs * 2}
              height={hs * 2}
              strokeWidth={idx === 0 ? 1.8 : 1.15}
            />
          ))}
          <line x1={-12} y1={-12} x2={12} y2={12} strokeWidth={1.1} />
          <line x1={12} y1={-12} x2={-12} y2={12} strokeWidth={1.1} />
        </g>
      )}
      {kind === 'CAIXA_PASSAGEM_CAD' && (
        <CroquiSymbol kind="CAIXA_CP" status={status} />
      )}
      {kind === 'CONCRETAGEM' && (
        <CroquiSymbol kind="CIRCULAR_EXISTENTE" status={status} isConcreted />
      )}
      {kind === 'ATERRAMENTO_TEMPORARIO' && (
        <g stroke={color} strokeWidth={1.5} fill="none">
          <line x1={0} y1={-10} x2={0} y2={2} />
          <polyline points="-5,8 -5,2 5,2 5,8" />
          {status === 'IMPLANTAR' && (
            <ellipse cx={0} cy={4} rx={8} ry={7.5} strokeWidth={1.1} />
          )}
          {status === 'RETIRAR' && (
            <g stroke={CAD_COLORS.GREEN}>
              <line x1={-6} y1={-6} x2={6} y2={6} />
              <line x1={6} y1={-6} x2={-6} y2={6} />
            </g>
          )}
        </g>
      )}
      {kind === 'ANCORA' && (
        <g>
          <polygon points="-8,0 7,-4 7,4" fill={color} />
          {status === 'RETIRAR' && (
            <g stroke={CAD_COLORS.GREEN} strokeWidth={1.3}>
              <line x1={-7} y1={-5} x2={7} y2={5} />
              <line x1={7} y1={-5} x2={-7} y2={5} />
            </g>
          )}
        </g>
      )}
      {kind === 'SECCIONADOR' && (
        <g stroke={color} strokeWidth={1.7} fill="none">
          <line x1={-2.2} y1={-6} x2={-2.2} y2={6} />
          <line x1={2.2} y1={-6} x2={2.2} y2={6} />
          {status === 'IMPLANTAR' && (
            <ellipse cx={0} cy={0} rx={6.5} ry={9.5} strokeWidth={1.15} />
          )}
          {status === 'RETIRAR' && (
            <g stroke={CAD_COLORS.GREEN} strokeWidth={1.4}>
              <line x1={-5.5} y1={-7} x2={5.5} y2={7} />
              <line x1={5.5} y1={-7} x2={-5.5} y2={7} />
            </g>
          )}
        </g>
      )}
      {kind === 'ESTAI_DUPLO' && (
        <g>
          <GuyWireSymbol type="ANCORA_SOLO" color={color} angleDeg={0} scale={0.78} status={status} />
          <GuyWireSymbol type="ANCORA_SOLO" color={color} angleDeg={180} scale={0.78} status={status} />
        </g>
      )}
      {kind === 'ESTAI_CRUZ' && (
        <g>
          {[0, 90, 180, 270].map((a) => (
            <GuyWireSymbol key={a} type="ANCORA_SOLO" color={color} angleDeg={a} scale={0.72} status={status} />
          ))}
        </g>
      )}
      {(kind === 'FIM_REDE_R' ||
        kind === 'FIM_REDE_R1' ||
        kind === 'FIM_REDE_R2' ||
        kind === 'FIM_REDE_S2') && (
        <g>
          <line x1={-14} y1={0} x2={-5} y2={0} stroke={color} strokeWidth={1.6} />
          {kind === 'FIM_REDE_R' ? (
            <circle cx={2} cy={0} r={6.5} fill="none" stroke={color} strokeWidth={1.6} />
          ) : (
            <rect x={-5} y={-6} width={13} height={12} fill="none" stroke={color} strokeWidth={1.6} />
          )}
          <text x={1.5} y={2.5} textAnchor="middle" fontSize={7.2} fontWeight="900" fill={color}>
            {kind === 'FIM_REDE_R'
              ? 'R'
              : kind === 'FIM_REDE_R1'
                ? 'R1'
                : kind === 'FIM_REDE_R2'
                  ? 'R2'
                  : 'S2'}
          </text>
        </g>
      )}
      {(kind === 'FLY_TAP_MT' ||
        kind === 'FLY_TAP_BT' ||
        kind === 'FLY_TAP_MT_BT') && (
        <circle
          cx={0}
          cy={0}
          r={
            kind === 'FLY_TAP_MT_BT'
              ? 5.4
              : kind === 'FLY_TAP_MT'
                ? 5.2
                : 4.2
          }
          fill={resolveFlyTapStatusColor(status)}
          stroke="#FFFFFF"
          strokeWidth={1.35}
        />
      )}
      {!hideLabel &&
        label &&
        kind !== 'LUMINARIA_LED' &&
        kind !== 'FLUXO_CIRCUITO' &&
        kind !== 'SETA_NORTE' &&
        kind !== 'FLY_TAP_MT' &&
        kind !== 'FLY_TAP_BT' &&
        kind !== 'FLY_TAP_MT_BT' && (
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
