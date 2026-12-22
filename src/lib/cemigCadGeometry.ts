import type { IpSupportType, SurveyPoint } from '../types/models';

export const CALIBRATED_POLE_OUTER_RADIUS_PX = 9;
export const CALIBRATED_ATTACHMENT_CLEARANCE_PX = 3.2;

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Gera pontos amostrados ao longo de um vão (reto, Bézier quadrático ou poligonal com vértices).
 */
export function sampleSpanCurvePoints(
  p1: Point2D,
  p2: Point2D,
  controlPt?: Point2D | null,
  vertices?: Point2D[],
  segments = 24,
): Point2D[] {
  if (vertices && vertices.length > 0) {
    const raw = [p1, ...vertices, p2];
    if (raw.length === 2 || segments <= 2) return raw;
    // Suaviza cada trecho usando pontos médios quadráticos
    const out: Point2D[] = [raw[0]];
    const subSteps = Math.max(4, Math.round(segments / raw.length));
    for (let i = 1; i < raw.length - 1; i++) {
      const prev = raw[i - 1];
      const cur = raw[i];
      const next = raw[i + 1];
      const sPt = { x: (prev.x + cur.x) / 2, y: (prev.y + cur.y) / 2 };
      const ePt = { x: (cur.x + next.x) / 2, y: (cur.y + next.y) / 2 };
      out.push(sPt);
      for (let s = 1; s <= subSteps; s++) {
        const t = s / subSteps;
        const mt = 1 - t;
        out.push({
          x: mt * mt * sPt.x + 2 * mt * t * cur.x + t * t * ePt.x,
          y: mt * mt * sPt.y + 2 * mt * t * cur.y + t * t * ePt.y,
        });
      }
    }
    out.push(raw[raw.length - 1]);
    return out;
  }

  if (controlPt) {
    const n = Math.max(8, segments);
    const pts: Point2D[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const mt = 1 - t;
      pts.push({
        x: mt * mt * p1.x + 2 * mt * t * controlPt.x + t * t * p2.x,
        y: mt * mt * p1.y + 2 * mt * t * controlPt.y + t * t * p2.y,
      });
    }
    return pts;
  }

  return [p1, p2];
}

/**
 * Desloca uma polilinha/curva perpendicularmente por `offsetDist` mantendo continuidade suave.
 */
export function computeParallelOffsetPolyline(
  pts: Point2D[],
  offsetDist: number,
): Point2D[] {
  if (pts.length < 2 || Math.abs(offsetDist) < 1e-4) return pts;
  const out: Point2D[] = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) {
      out.push(pts[i]);
    } else {
      const nx = -dy / len;
      const ny = dx / len;
      out.push({
        x: pts[i].x + nx * offsetDist,
        y: pts[i].y + ny * offsetDist,
      });
    }
  }
  return out;
}

/**
 * Gera traços transversais perpendiculares (`+` / hash marks) ao longo de uma polilinha/curva
 * para representar duto/eletroduto de Rede Subterrânea no padrão CAD CEMIG.
 */
export function computeSubterraneanHashMarks(
  pts: Point2D[],
  spacing: number,
  halfTickLen: number,
): Array<{ x1: number; y1: number; x2: number; y2: number; cx: number; cy: number }> {
  if (pts.length < 2 || spacing <= 0) return [];
  const marks: Array<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    cx: number;
    cy: number;
  }> = [];

  let accum = spacing * 0.5;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 1e-5) continue;
    const ux = dx / segLen;
    const uy = dy / segLen;
    const nx = -uy;
    const ny = ux;

    let pos = accum;
    while (pos <= segLen) {
      const cx = a.x + ux * pos;
      const cy = a.y + uy * pos;
      marks.push({
        cx,
        cy,
        x1: cx - nx * halfTickLen,
        y1: cy - ny * halfTickLen,
        x2: cx + nx * halfTickLen,
        y2: cy + ny * halfTickLen,
      });
      pos += spacing;
    }
    accum = pos - segLen;
  }

  return marks;
}

/**
 * Converte uma polilinha para atributo `d` SVG.
 */
export function buildPolylineSvgD(pts: Point2D[], closed = false): string {
  if (pts.length === 0) return '';
  const body = pts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  return closed ? `${body} Z` : body;
}

/**
 * Filtra pontos muito próximos em traços à mão livre para suavização vetorial limpa.
 */
export function smoothFreehandPoints(
  pts: Point2D[],
  minStep = 2.5,
): Point2D[] {
  if (pts.length <= 2) return pts;
  const filtered: Point2D[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const last = filtered[filtered.length - 1];
    if (Math.hypot(pts[i].x - last.x, pts[i].y - last.y) >= minStep) {
      filtered.push(pts[i]);
    }
  }
  filtered.push(pts[pts.length - 1]);
  return filtered;
}

/**
 * Constrói path SVG suavizado por curvas quadráticas (para Caneta Desenho Livre).
 */
export function buildSmoothSvgPath(pts: Point2D[], closed = false): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) return buildPolylineSvgD(pts, closed);

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    d += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return closed ? `${d} Z` : d;
}

/**
 * Calcula ponto médio real ao longo da curva e ângulo tangente legível (graus).
 */
export function evaluatePolylineMidAndAngle(
  pts: Point2D[],
): { mid: Point2D; angleDeg: number } {
  if (pts.length === 0) return { mid: { x: 0, y: 0 }, angleDeg: 0 };
  if (pts.length === 1) return { mid: pts[0], angleDeg: 0 };
  const midIdx = Math.floor((pts.length - 1) / 2);
  const a = pts[midIdx];
  const b = pts[Math.min(pts.length - 1, midIdx + 1)];
  const mid =
    pts.length === 2
      ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      : pts[Math.floor(pts.length / 2)];
  let angleDeg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (angleDeg > 90 || angleDeg < -90) angleDeg += 180;
  return { mid, angleDeg };
}

/**
 * Retorna os ângulos de distribuição (em graus) das pétalas/projetores IP ao redor do poste:
 * - S1 / Chicote Simples -> 1 leque (0°)
 * - S2 / Chicote Duplo -> 2 leques a 180° (0°, 180°)
 * - S3 -> 3 leques a 120° (0°, 120°, 240°)
 * - S4 -> 4 leques ortogonais a 90° em cruz (0°, 90°, 180°, 270°)
 */
export function computeIpPetalAngles(supportType?: IpSupportType): number[] {
  switch (supportType) {
    case 'S1':
    case 'CHICOTE_SIMPLES':
      return [0];
    case 'S2':
    case 'CHICOTE_DUPLO':
      return [0, 180];
    case 'S3':
      return [0, 120, 240];
    case 'S4':
      return [0, 90, 180, 270];
    case 'CHICOTE_TRIPLO':
      return [0, 120, 240];
    default:
      return [];
  }
}

export interface TransformerVisualMode {
  isExclusive: boolean;
  isChaveDeslocada: boolean;
  isNormal: boolean;
  isParticular: boolean;
}

/**
 * Resolve o modo visual do transformador conforme Categoria e Propriedade:
 * - Normal (Concessionária): triângulo vazado sem preenchimento pesado.
 * - Exclusivo / Particular (P-): preenchimento sólido na cor de status com destaque interno.
 * - Chave Deslocada: traçado tracejado abaixo/ao lado do símbolo indicando a chave deslocada.
 */
export function resolveTransformerVisualMode(
  pt: Pick<SurveyPoint, 'transformerCategory' | 'transformerOwnership'>,
): TransformerVisualMode {
  const isParticular = pt.transformerOwnership === 'PARTICULAR';
  const isChaveDeslocada = pt.transformerCategory === 'CHAVE_DESLOCADA';
  const isExclusive = pt.transformerCategory === 'EXCLUSIVO' || isParticular;
  const isNormal = !isExclusive && !isChaveDeslocada;
  return { isExclusive, isChaveDeslocada, isNormal, isParticular };
}

export interface PoleSymbolLayerOffsetsInput {
  deadEndAnglesDeg: number[];
  hasBtSectioning: boolean;
  btSectionAngleDeg?: number;
  hasFuseSwitch: boolean;
  fuseAngleDeg?: number;
  hasKnifeSwitch: boolean;
  knifeAngleDeg?: number;
  hasRecloser: boolean;
  recloserAngleDeg?: number;
  hasTrafoOrAxial: boolean;
  trafoAxisDeg?: number;
  /** Passos de afastamento por unidade (SVG px, PDF mm ou DXF m) */
  stepDeadEnd: number;
  stepSectioning: number;
  stepSwitch: number;
  stepRecloser: number;
  collisionArcDeg?: number;
}

export interface PoleSymbolLayerOffsets {
  btSectionOffset: number;
  fuseSwitchOffset: number;
  knifeSwitchOffset: number;
  recloserOffset: number;
  trafoStemExtraOffset: number;
}

function angularDiffDeg(a: number, b: number): number {
  const raw = Math.abs(((((a - b) % 360) + 540) % 360) - 180);
  return Math.min(180, raw);
}

/**
 * Calcula afastamentos radiais automáticos ao longo da direção do vão da rede para
 * evitar sobreposição quando um mesmo poste possui múltiplos símbolos simultâneos
 * (encabeçamento, seccionamento, chave, religador e trafo).
 */
export function computePoleSymbolLayerOffsets(
  params: PoleSymbolLayerOffsetsInput,
): PoleSymbolLayerOffsets {
  const arc = params.collisionArcDeg ?? 36;
  const collidesWith = (ang: number | undefined, list: number[]): boolean => {
    if (ang === undefined || !Number.isFinite(ang)) return false;
    return list.some((d) => Number.isFinite(d) && angularDiffDeg(ang, d) <= arc);
  };

  // Camada 1: Seccionamento BT (afasta após encabeçamento se no mesmo eixo)
  const btSectionOffset =
    params.hasBtSectioning &&
    params.btSectionAngleDeg !== undefined &&
    collidesWith(params.btSectionAngleDeg, params.deadEndAnglesDeg)
      ? params.stepDeadEnd
      : 0;

  // Camada 2a: Chave Fusível / Câmara de Extinção
  let fuseSwitchOffset = 0;
  if (params.hasFuseSwitch && params.fuseAngleDeg !== undefined) {
    if (collidesWith(params.fuseAngleDeg, params.deadEndAnglesDeg)) {
      fuseSwitchOffset += params.stepDeadEnd;
    }
    if (
      params.hasBtSectioning &&
      params.btSectionAngleDeg !== undefined &&
      angularDiffDeg(params.fuseAngleDeg, params.btSectionAngleDeg) <= arc
    ) {
      fuseSwitchOffset += params.stepSectioning;
    }
  }

  // Camada 2b: Chave Faca / Seccionadora
  let knifeSwitchOffset = 0;
  if (params.hasKnifeSwitch && params.knifeAngleDeg !== undefined) {
    if (collidesWith(params.knifeAngleDeg, params.deadEndAnglesDeg)) {
      knifeSwitchOffset += params.stepDeadEnd;
    }
    if (
      params.hasBtSectioning &&
      params.btSectionAngleDeg !== undefined &&
      angularDiffDeg(params.knifeAngleDeg, params.btSectionAngleDeg) <= arc
    ) {
      knifeSwitchOffset += params.stepSectioning;
    }
    if (
      params.hasFuseSwitch &&
      params.fuseAngleDeg !== undefined &&
      angularDiffDeg(params.knifeAngleDeg, params.fuseAngleDeg) <= arc
    ) {
      knifeSwitchOffset += params.stepSwitch;
    }
  }

  // Camada 2c: Religador Automático (RA)
  let recloserOffset = 0;
  if (params.hasRecloser && params.recloserAngleDeg !== undefined) {
    if (collidesWith(params.recloserAngleDeg, params.deadEndAnglesDeg)) {
      recloserOffset += params.stepDeadEnd;
    }
    if (
      params.hasBtSectioning &&
      params.btSectionAngleDeg !== undefined &&
      angularDiffDeg(params.recloserAngleDeg, params.btSectionAngleDeg) <= arc
    ) {
      recloserOffset += params.stepSectioning;
    }
    const switchAngles: number[] = [];
    if (params.hasFuseSwitch && params.fuseAngleDeg !== undefined) {
      switchAngles.push(params.fuseAngleDeg);
    }
    if (params.hasKnifeSwitch && params.knifeAngleDeg !== undefined) {
      switchAngles.push(params.knifeAngleDeg);
    }
    if (collidesWith(params.recloserAngleDeg, switchAngles)) {
      recloserOffset += params.stepSwitch;
    }
  }

  // Camada 3: Haste do Trafo / Equipamentos axiais
  let trafoStemExtraOffset = 0;
  if (params.hasTrafoOrAxial && params.trafoAxisDeg !== undefined) {
    const trafoArc = Math.min(32, arc);
    const hits = (ang: number | undefined): boolean =>
      ang !== undefined && Number.isFinite(ang) && angularDiffDeg(params.trafoAxisDeg!, ang) <= trafoArc;

    let acc = 0;
    if (params.deadEndAnglesDeg.some((d) => hits(d))) {
      acc += params.stepDeadEnd;
    }
    if (params.hasBtSectioning && hits(params.btSectionAngleDeg)) {
      acc += params.stepSectioning;
    }
    if (params.hasFuseSwitch && hits(params.fuseAngleDeg)) {
      acc += params.stepRecloser;
    }
    if (params.hasKnifeSwitch && hits(params.knifeAngleDeg)) {
      acc += params.stepRecloser;
    }
    if (params.hasRecloser && hits(params.recloserAngleDeg)) {
      acc += params.stepRecloser;
    }
    trafoStemExtraOffset = Math.min(acc, params.stepDeadEnd + params.stepSectioning);
  }

  return {
    btSectionOffset,
    fuseSwitchOffset,
    knifeSwitchOffset,
    recloserOffset,
    trafoStemExtraOffset,
  };
}
