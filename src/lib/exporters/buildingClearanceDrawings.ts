import type { jsPDF } from 'jspdf';
import type {
  BuildingClearanceNormativeStatus,
  BuildingClearanceObstacleType,
  BuildingClearanceSide,
  BuildingClearanceVoltageLevel,
  ClearanceRecord,
} from '../../types/models';
import type { ExportBundle } from './types';

export interface BuildingClearanceDrawingData {
  refId: string;
  poleCode: string;
  poleSpecLabel?: string;
  poleHeightM?: number;
  easting: number;
  northing: number;
  elevation: number;
  fromPointId?: string;
  toPointId?: string;
  pointId?: string;
  clearanceCode?: string;
  clearanceRecord?: ClearanceRecord;
  buildingType: BuildingClearanceObstacleType;
  buildingTypeLabel: string;
  voltageLevel: BuildingClearanceVoltageLevel;
  voltageLabel: string;
  horizontalDistM?: number;
  verticalDistM?: number;
  cableHeightM?: number;
  sidewalkWidthM?: number;
  buildingSide: BuildingClearanceSide;
  status: BuildingClearanceNormativeStatus;
  statusLabel: string;
  solutionLabel: string;
}

export interface CemigMinClearanceSpec {
  minHorizontalM: number;
  minVerticalM: number;
  minGroundHeightM: number;
  normRef: string;
}

export function getCemigMinBuildingClearance(
  voltageLevel: BuildingClearanceVoltageLevel,
): CemigMinClearanceSpec {
  if (voltageLevel === 'BT') {
    return {
      minHorizontalM: 1.0,
      minVerticalM: 2.5,
      minGroundHeightM: 5.0,
      normRef: 'CEMIG ND-2.1 / ND-2.2 (BT)',
    };
  }
  if (voltageLevel === 'MT_COMPACTA') {
    return {
      minHorizontalM: 1.0,
      minVerticalM: 3.0,
      minGroundHeightM: 6.0,
      normRef: 'CEMIG ND-2.9 / ND-2.7 (MT Compacta)',
    };
  }
  return {
    minHorizontalM: 1.5,
    minVerticalM: 3.2,
    minGroundHeightM: 6.0,
    normRef: 'CEMIG ND-2.1 / ND-2.7 (MT Conv.)',
  };
}

function fmtMetersBr(val: number | undefined, fallback = 'N/I'): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return `${val.toFixed(2).replace('.', ',')} m`;
}

function drawArrowhead(
  doc: jsPDF,
  tipX: number,
  tipY: number,
  dirX: number,
  dirY: number,
  size = 1.4,
) {
  const len = Math.hypot(dirX, dirY) || 1;
  const ux = dirX / len;
  const uy = dirY / len;
  const px = -uy;
  const py = ux;
  const b1x = tipX - ux * size + px * (size * 0.45);
  const b1y = tipY - uy * size + py * (size * 0.45);
  const b2x = tipX - ux * size - px * (size * 0.45);
  const b2y = tipY - uy * size - py * (size * 0.45);
  doc.triangle(tipX, tipY, b1x, b1y, b2x, b2y, 'F');
}

function drawDimLine(
  doc: jsPDF,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  label: string,
  color: [number, number, number],
  opts?: { dashed?: boolean; labelOffsetY?: number; labelOffsetX?: number },
) {
  doc.setDrawColor(...color);
  doc.setFillColor(...color);
  doc.setLineWidth(0.32);
  if (opts?.dashed && typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([1.2, 0.9], 0);
  }
  doc.line(x1, y1, x2, y2);
  if (opts?.dashed && typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([], 0);
  }
  drawArrowhead(doc, x1, y1, x1 - x2, y1 - y2, 1.35);
  drawArrowhead(doc, x2, y2, x2 - x1, y2 - y1, 1.35);

  const mx = (x1 + x2) / 2 + (opts?.labelOffsetX ?? 0);
  const my = (y1 + y2) / 2 + (opts?.labelOffsetY ?? 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  const tw = doc.getTextWidth(label) + 2.4;
  const th = 3.5;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...color);
  doc.setLineWidth(0.22);
  doc.roundedRect(mx - tw / 2, my - th / 2, tw, th, 0.6, 0.6, 'FD');
  doc.setTextColor(...color);
  doc.text(label, mx, my + 1.0, { align: 'center' });
}

/**
 * 1. Croqui Esquemático em Corte Transversal (Perfil Poste × Rede × Edificação Cotado)
 * Renderização 100% vetorial em alta nitidez no jsPDF.
 */
export function drawBuildingClearanceCrossSectionPdf(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  data: BuildingClearanceDrawingData,
): void {
  const minSpec = getCemigMinBuildingClearance(data.voltageLevel);
  const dhBelowMin =
    typeof data.horizontalDistM === 'number' &&
    data.horizontalDistM < minSpec.minHorizontalM;
  const dvBelowMin =
    typeof data.verticalDistM === 'number' &&
    data.verticalDistM < minSpec.minVerticalM;
  const isIrregular = data.status !== 'CONFORME' || dhBelowMin || dvBelowMin;
  const isLeftBuilding = data.buildingSide === 'ESQUERDO';

  // Quadro externo
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.rect(x, y, w, h, 'FD');

  // Faixa de título superior
  doc.setFillColor(15, 23, 42);
  doc.rect(x, y, w, 5.4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.3);
  doc.setTextColor(248, 250, 252);
  doc.text(
    `CORTE TRANSVERSAL COTADO — POSTE × REDE × EDIFICAÇÃO (LADO ${data.buildingSide})`,
    x + 2,
    y + 3.7,
  );

  // Selo CONFORME / IRREGULAR no canto direito da barra
  const badgeTxt = isIrregular ? 'IRREGULAR — REQUER AFASTAMENTO' : 'CONFORME';
  const badgeColor: [number, number, number] = isIrregular ? [220, 38, 38] : [21, 128, 61];
  doc.setFontSize(5.5);
  const badgeW = doc.getTextWidth(badgeTxt) + 3.2;
  doc.setFillColor(...badgeColor);
  doc.roundedRect(x + w - badgeW - 1.2, y + 0.9, badgeW, 3.6, 0.7, 0.7, 'F');
  doc.setTextColor(255, 255, 255);
  doc.text(badgeTxt, x + w - badgeW / 2 - 1.2, y + 3.3, { align: 'center' });

  // Área útil do desenho (acima do rodapé técnico interno)
  const footerH = 6.2;
  const plotTop = y + 6.4;
  const plotBot = y + h - footerH - 1.0;
  const groundY = plotBot - 6.0;
  const plotH = groundY - plotTop;

  // Helper para espelhar horizontalmente caso a edificação esteja do lado ESQUERDO
  const mapX = (normX: number) =>
    isLeftBuilding ? x + w - normX * w : x + normX * w;

  // Linha do solo + passeio + hachura de terreno
  doc.setFillColor(241, 245, 249);
  doc.rect(x + 0.5, groundY, w - 1.0, plotBot - groundY, 'F');
  doc.setDrawColor(51, 65, 85);
  doc.setLineWidth(0.5);
  doc.line(x + 1.5, groundY, x + w - 1.5, groundY);
  // Hachura inclinada do solo
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.18);
  for (let gx = x + 3; gx < x + w - 2; gx += 4.2) {
    doc.line(gx, groundY, gx - 2.0, groundY + 2.6);
  }

  // Coordenadas horizontais proporcionais às distâncias reais (passeio e dH)
  const clamp = (v: number, min: number, max: number) =>
    Math.max(min, Math.min(max, v));
  const realSidewalk =
    typeof data.sidewalkWidthM === 'number' && Number.isFinite(data.sidewalkWidthM)
      ? data.sidewalkWidthM
      : 2.2;
  const realDh =
    typeof data.horizontalDistM === 'number' && Number.isFinite(data.horizontalDistM)
      ? data.horizontalDistM
      : 2.0;
  const realCableH =
    typeof data.cableHeightM === 'number' && Number.isFinite(data.cableHeightM)
      ? data.cableHeightM
      : 6.5;
  const realDv =
    typeof data.verticalDistM === 'number' && Number.isFinite(data.verticalDistM)
      ? data.verticalDistM
      : 2.0;

  const poleNorm = clamp(0.24 - (realSidewalk - 2.2) * 0.025, 0.17, 0.28);
  const curbNorm = clamp(poleNorm - 0.08, 0.09, 0.19);
  const faceNorm = clamp(poleNorm + 0.28 + realDh * 0.04, 0.56, 0.78);
  const poleX = mapX(poleNorm);
  const curbX = mapX(curbNorm);
  const buildingFaceX = mapX(faceNorm);
  const buildingBackX = mapX(0.95);
  const dirToBldg = isLeftBuilding ? -1 : 1;

  // Marcação do meio-fio / passeio
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.35);
  doc.line(curbX, groundY, curbX, groundY + 1.6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.2);
  doc.setTextColor(71, 85, 105);
  doc.text('VIA', mapX(0.08), groundY + 3.8, { align: 'center' });
  doc.text(
    data.sidewalkWidthM
      ? `PASSEIO (${fmtMetersBr(data.sidewalkWidthM)})`
      : 'PASSEIO / CALÇADA',
    mapX(0.42),
    groundY + 3.8,
    { align: 'center' },
  );

  // --- POSTE ---
  const poleTopY = plotTop + plotH * 0.08;
  const poleBaseHalfW = 1.65;
  const poleTopHalfW = 0.85;
  doc.setFillColor(203, 213, 225);
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.38);
  // Tronco cônico do poste (quadrilátero)
  doc.lines(
    [
      [poleBaseHalfW * 2, 0],
      [-(poleBaseHalfW - poleTopHalfW), -(groundY - poleTopY)],
      [-poleTopHalfW * 2, 0],
    ],
    poleX - poleBaseHalfW,
    groundY,
    [1, 1],
    'FD',
    true,
  );
  // Rótulo do poste
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.1);
  doc.setTextColor(15, 23, 42);
  doc.text(
    data.poleCode || 'PT',
    poleX - dirToBldg * 6.5,
    poleTopY + 5,
    { align: 'center' },
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    data.poleSpecLabel || `${data.poleHeightM ?? 11}m`,
    poleX - dirToBldg * 6.5,
    poleTopY + 8.3,
    { align: 'center' },
  );

  // --- ESTRUTURA / CRUZETA E CONDUTORES (MT e BT) ---
  const mtY = poleTopY + 4.2;
  const btY = clamp(
    groundY - plotH * clamp(0.28 + (realCableH - 4.5) * 0.075, 0.24, 0.58),
    mtY + 7.5,
    groundY - 12,
  );
  let nearestCondX = poleX + dirToBldg * 8.5;
  let nearestCondY = mtY;

  if (data.voltageLevel === 'MT_CONVENCIONAL') {
    // Cruzeta horizontal 2,4m
    const armHalf = 8.5;
    doc.setDrawColor(71, 85, 105);
    doc.setLineWidth(0.7);
    doc.line(poleX - armHalf, mtY + 1.2, poleX + armHalf, mtY + 1.2);
    // Mãos francesas
    doc.setLineWidth(0.28);
    doc.line(poleX, mtY + 5.2, poleX - armHalf * 0.55, mtY + 1.2);
    doc.line(poleX, mtY + 5.2, poleX + armHalf * 0.55, mtY + 1.2);
    // 3 fases MT
    for (const dx of [-armHalf + 0.6, 0, armHalf - 0.6]) {
      doc.setFillColor(220, 38, 38);
      doc.setDrawColor(127, 29, 29);
      doc.circle(poleX + dx, mtY, 0.95, 'FD');
    }
    nearestCondX = poleX + dirToBldg * (armHalf - 0.6);
    nearestCondY = mtY;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.4);
    doc.setTextColor(185, 28, 28);
    doc.text('MT (3Ø)', poleX, mtY - 2.0, { align: 'center' });
  } else if (data.voltageLevel === 'MT_COMPACTA') {
    // Braço tipo C + espaçador losangular (Rede Compacta)
    const bx = poleX + dirToBldg * 6.2;
    doc.setDrawColor(71, 85, 105);
    doc.setLineWidth(0.55);
    doc.line(poleX, mtY + 1.0, bx, mtY + 1.0);
    doc.setDrawColor(234, 88, 12);
    doc.setLineWidth(0.32);
    doc.triangle(bx, mtY - 1.8, bx - 2.0, mtY + 2.0, bx + 2.0, mtY + 2.0, 'S');
    for (const [cx, cy] of [
      [bx, mtY - 1.8],
      [bx - 2.0, mtY + 2.0],
      [bx + 2.0, mtY + 2.0],
    ]) {
      doc.setFillColor(234, 88, 12);
      doc.circle(cx, cy, 0.85, 'F');
    }
    nearestCondX = bx + dirToBldg * 2.0;
    nearestCondY = mtY + 2.0;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.3);
    doc.setTextColor(194, 65, 12);
    doc.text('MT COMPACTA', bx, mtY - 3.2, { align: 'center' });
  }

  // Condutores BT (sempre mostrados; foco principal se voltageLevel === 'BT')
  const btX = poleX + dirToBldg * 2.4;
  doc.setFillColor(37, 99, 235);
  doc.setDrawColor(30, 64, 175);
  doc.circle(btX, btY, 0.9, 'FD');
  doc.circle(btX, btY + 2.0, 0.85, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.2);
  doc.setTextColor(37, 99, 235);
  doc.text('BT', btX + dirToBldg * 3.4, btY + 1.5, { align: 'center' });

  if (data.voltageLevel === 'BT') {
    nearestCondX = btX;
    nearestCondY = btY;
  }
  const lowestCondY = data.voltageLevel === 'BT' ? btY + 2.0 : btY + 2.0;

  // --- EDIFICAÇÃO (conforme buildingType, evitando sobreposição com condutores/poste) ---
  const bMinX = Math.min(buildingFaceX, buildingBackX);
  const bW = Math.abs(buildingBackX - buildingFaceX);
  const maxSafeProtr = Math.max(0, Math.abs(buildingFaceX - nearestCondX) - 7.5);
  let protrusionX = buildingFaceX;
  let refSurfaceY = clamp(nearestCondY + realDv * 5.2, plotTop + plotH * 0.28, groundY - 14);

  if (data.buildingType === 'RESIDENCIAL') {
    const bTopY = plotTop + plotH * 0.14;
    // Corpo do prédio (2 pavimentos)
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.45);
    doc.rect(bMinX, bTopY, bW, groundY - bTopY, 'FD');
    // Laje entre pavimentos + janelas
    const slabY = groundY - plotH * 0.44;
    doc.line(bMinX, slabY, bMinX + bW, slabY);
    // Sacada / Varanda em balanço voltada para a rede (clamped para não sobrepor o poste)
    const balcDepth = Math.min(7.5, maxSafeProtr);
    const balcX = isLeftBuilding ? buildingFaceX : buildingFaceX - balcDepth;
    protrusionX = buildingFaceX - dirToBldg * balcDepth;
    refSurfaceY = slabY;
    doc.setFillColor(226, 232, 240);
    doc.rect(balcX, slabY, balcDepth, 1.8, 'FD');
    // Guarda-corpo da sacada
    const railH = 5.0;
    doc.setDrawColor(71, 85, 105);
    doc.setLineWidth(0.32);
    doc.rect(balcX, slabY - railH, balcDepth, railH, 'S');
    for (let rx = balcX + 1.8; rx < balcX + balcDepth; rx += 1.9) {
      doc.line(rx, slabY - railH, rx, slabY);
    }
    // Janela superior
    doc.setFillColor(186, 230, 253);
    doc.rect(bMinX + bW * 0.25, bTopY + 5, bW * 0.45, 7, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.4);
    doc.setTextColor(30, 41, 59);
    doc.text('EDIFICAÇÃO', bMinX + bW / 2, bTopY + 3.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(4.9);
    doc.text('SACADA', balcX + balcDepth / 2, slabY + 4.3, { align: 'center' });
  } else if (data.buildingType === 'COMERCIAL_MARQUISE') {
    const bTopY = plotTop + plotH * 0.16;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.45);
    doc.rect(bMinX, bTopY, bW, groundY - bTopY, 'FD');
    const marqY = groundY - plotH * 0.46;
    const marqDepth = Math.min(9.0, maxSafeProtr);
    const marqX = isLeftBuilding ? buildingFaceX : buildingFaceX - marqDepth;
    protrusionX = buildingFaceX - dirToBldg * marqDepth;
    refSurfaceY = marqY;
    doc.setFillColor(253, 230, 138);
    doc.setDrawColor(180, 83, 9);
    doc.rect(marqX, marqY, marqDepth, 2.2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.3);
    doc.setTextColor(30, 41, 59);
    doc.text('COMERCIAL', bMinX + bW / 2, bTopY + 4, { align: 'center' });
    doc.setFontSize(4.9);
    doc.setTextColor(180, 83, 9);
    doc.text('MARQUISE', marqX + marqDepth / 2, marqY + 4.8, { align: 'center' });
  } else if (data.buildingType === 'GALPAO_COBERTURA') {
    const wallTopY = groundY - plotH * 0.56;
    const ridgeY = plotTop + plotH * 0.14;
    const eaveDepth = Math.min(5.5, maxSafeProtr);
    protrusionX = buildingFaceX - dirToBldg * eaveDepth;
    refSurfaceY = wallTopY;
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.45);
    doc.rect(bMinX, wallTopY, bW, groundY - wallTopY, 'FD');
    // Cobertura metálica inclinada + beiral
    doc.setDrawColor(30, 41, 59);
    doc.setLineWidth(0.75);
    doc.line(protrusionX, wallTopY, buildingBackX, ridgeY);
    doc.line(buildingBackX, ridgeY, buildingBackX, wallTopY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.3);
    doc.setTextColor(30, 41, 59);
    doc.text('GALPÃO / COBERT.', bMinX + bW / 2, wallTopY + 7, { align: 'center' });
  } else {
    // MURO_ESTRUTURA
    const wallTopY = groundY - plotH * 0.42;
    protrusionX = buildingFaceX;
    refSurfaceY = wallTopY;
    doc.setFillColor(226, 232, 240);
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.45);
    doc.rect(bMinX, wallTopY, bW * 0.45, groundY - wallTopY, 'FD');
    // Estrutura metálica acima do muro
    const metalTopY = wallTopY - 6.5;
    doc.setDrawColor(71, 85, 105);
    doc.setLineWidth(0.4);
    doc.line(buildingFaceX, wallTopY, buildingFaceX, metalTopY);
    doc.line(buildingFaceX, metalTopY, buildingFaceX + dirToBldg * 6, metalTopY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.2);
    doc.setTextColor(30, 41, 59);
    doc.text('MURO / ESTRUT.', bMinX + bW * 0.45, wallTopY + 6, { align: 'center' });
  }

  // --- FAIXA DE SEGURANÇA / ZONA DE RISCO HACHURADA ---
  const zoneX1 = Math.min(nearestCondX, protrusionX);
  const zoneX2 = Math.max(nearestCondX, protrusionX);
  const zoneY1 = Math.min(nearestCondY, refSurfaceY);
  const zoneY2 = Math.max(nearestCondY, refSurfaceY);
  const zoneW = Math.max(4, zoneX2 - zoneX1);
  const zoneH = Math.max(6, zoneY2 - zoneY1);
  const zoneColor: [number, number, number] = isIrregular ? [239, 68, 68] : [22, 163, 74];
  doc.setFillColor(isIrregular ? 254 : 220, isIrregular ? 226 : 252, isIrregular ? 226 : 231);
  doc.rect(zoneX1, zoneY1, zoneW, zoneH, 'F');
  doc.setDrawColor(...zoneColor);
  doc.setLineWidth(0.2);
  // Hachura diagonal interna contida no retângulo da zona crítica
  for (let off = -zoneH; off < zoneW; off += 3.2) {
    const sx = Math.max(zoneX1, zoneX1 + off);
    const ex = Math.min(zoneX2, zoneX1 + off + zoneH);
    const sy = zoneY1 + Math.max(0, sx - (zoneX1 + off));
    const ey = zoneY1 + Math.max(0, ex - (zoneX1 + off));
    if (ex > sx) {
      doc.line(sx, sy, ex, ey);
    }
  }
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([1.2, 1.0], 0);
  }
  doc.setLineWidth(0.32);
  doc.rect(zoneX1, zoneY1, zoneW, zoneH, 'S');
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([], 0);
  }

  // --- COTAS TÉCNICAS (dH, dV, H) ---
  // 1. Cota Horizontal (dH) entre condutor mais próximo e face/sacada/marquise
  const dhColor: [number, number, number] =
    dhBelowMin || isIrregular ? [220, 38, 38] : [21, 128, 61];
  const dhLineY = Math.max(plotTop + 3.2, nearestCondY - 4.2);
  // Linhas de chamada verticais para dH
  doc.setDrawColor(...dhColor);
  doc.setLineWidth(0.2);
  doc.line(nearestCondX, nearestCondY, nearestCondX, dhLineY - 1.0);
  doc.line(protrusionX, refSurfaceY, protrusionX, dhLineY - 1.0);
  drawDimLine(
    doc,
    nearestCondX,
    dhLineY,
    protrusionX,
    dhLineY,
    `dH = ${fmtMetersBr(data.horizontalDistM)}`,
    dhColor,
    { dashed: true, labelOffsetY: -2.5 },
  );

  // 2. Cota Vertical (dV) entre condutor e superfície da sacada/marquise/cobertura
  const dvColor: [number, number, number] = dvBelowMin ? [220, 38, 38] : [2, 132, 199];
  const dvLineX = (nearestCondX + protrusionX) / 2;
  drawDimLine(
    doc,
    dvLineX,
    nearestCondY,
    dvLineX,
    refSurfaceY,
    `dV = ${fmtMetersBr(data.verticalDistM)}`,
    dvColor,
    { labelOffsetX: 0 },
  );

  // 3. Altura do Cabo ao Solo / Passeio (H)
  const hLineX = poleX + dirToBldg * 10.5;
  const hColor: [number, number, number] = [30, 64, 175];
  doc.setDrawColor(...hColor);
  doc.setLineWidth(0.18);
  doc.line(btX, lowestCondY, hLineX + dirToBldg * 1.0, lowestCondY);
  drawDimLine(
    doc,
    hLineX,
    lowestCondY,
    hLineX,
    groundY,
    `H = ${fmtMetersBr(data.cableHeightM)}`,
    hColor,
  );

  // Rodapé técnico interno do corte (Solução + Norma)
  const footY = y + h - footerH;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(x, footY, w, footerH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.7);
  doc.setTextColor(15, 23, 42);
  doc.text(`SOLUÇÃO: ${data.solutionLabel}`.slice(0, 68), x + 2, footY + 2.7);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Ref. ${minSpec.normRef} (Mín. dH >= ${minSpec.minHorizontalM.toFixed(2).replace('.', ',')}m | dV >= ${minSpec.minVerticalM.toFixed(2).replace('.', ',')}m | H >= ${minSpec.minGroundHeightM.toFixed(2).replace('.', ',')}m)`,
    x + 2,
    footY + 5.2,
  );
}

/**
 * 2. Mini-Planta de Localização Georreferenciada (Trecho do Croqui na Ocorrência)
 * Renderização vetorial centrada no ponto/vão com poste, eixo da rede, projeção AF e Norte.
 */
export function drawBuildingClearanceMiniPlanPdf(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  data: BuildingClearanceDrawingData,
  bundle: ExportBundle,
): void {
  const isIrregular = data.status !== 'CONFORME';

  // Quadro externo
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.rect(x, y, w, h, 'FD');

  // Título superior
  doc.setFillColor(15, 23, 42);
  doc.rect(x, y, w, 5.4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(248, 250, 252);
  doc.text('MINI-PLANTA GEORREFERENCIADA', x + 2, y + 3.7);

  const footH = 6.2;
  const mapX = x + 1.5;
  const mapY = y + 6.4;
  const mapW = w - 3.0;
  const mapH = h - 6.4 - footH - 1.0;

  // Fundo limpo com grade UTM suave
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  doc.rect(mapX, mapY, mapW, mapH, 'FD');

  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  let centerE = data.easting || bundle.points[0]?.easting || 0;
  let centerN = data.northing || bundle.points[0]?.northing || 0;

  // Define janela de visualização em metros UTM (mínimo ±24m ou englobando o vão alvo)
  let halfRangeM = 24;
  if (data.fromPointId && data.toPointId) {
    const a = ptMap.get(data.fromPointId);
    const b = ptMap.get(data.toPointId);
    if (a && b) {
      if (!data.easting && !data.northing) {
        centerE = (a.easting + b.easting) / 2;
        centerN = (a.northing + b.northing) / 2;
      }
      const spanDist = Math.hypot(b.easting - a.easting, b.northing - a.northing);
      halfRangeM = Math.max(24, spanDist * 0.72);
    }
  }
  const scaleMmPerM = Math.min(mapW / (halfRangeM * 2), mapH / (halfRangeM * 2));
  const cx = mapX + mapW / 2;
  const cy = mapY + mapH / 2;
  const toPlan = (e: number, n: number) => ({
    px: cx + (e - centerE) * scaleMmPerM,
    py: cy - (n - centerN) * scaleMmPerM,
  });
  const inBox = (px: number, py: number) =>
    px >= mapX && px <= mapX + mapW && py >= mapY && py <= mapY + mapH;

  // Grade suave 10m
  const stepPx = 10 * scaleMmPerM;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.14);
  if (stepPx >= 3) {
    for (let gx = cx % stepPx; gx <= mapX + mapW; gx += stepPx) {
      if (gx > mapX && gx < mapX + mapW) doc.line(gx, mapY, gx, mapY + mapH);
    }
    for (let gy = cy % stepPx; gy <= mapY + mapH; gy += stepPx) {
      if (gy > mapY && gy < mapY + mapH) doc.line(mapX, gy, mapX + mapW, gy);
    }
  }

  // Determina ângulo local do eixo da rede (para orientar projeção da edificação)
  let axisAngleRad = 0;
  let foundAxis = false;
  for (const sp of bundle.spans) {
    const a = ptMap.get(sp.fromPointId);
    const b = ptMap.get(sp.toPointId);
    if (!a || !b) continue;
    const isTargetSpan =
      (data.fromPointId &&
        data.toPointId &&
        sp.fromPointId === data.fromPointId &&
        sp.toPointId === data.toPointId) ||
      (data.pointId && (sp.fromPointId === data.pointId || sp.toPointId === data.pointId));
    if (isTargetSpan && !foundAxis) {
      axisAngleRad = Math.atan2(b.northing - a.northing, b.easting - a.easting);
      foundAxis = true;
    }

    const p1 = toPlan(a.easting, a.northing);
    const p2 = toPlan(b.easting, b.northing);
    if (!inBox(p1.px, p1.py) && !inBox(p2.px, p2.py)) continue;

    // Clamping simples na borda da mini-planta para evitar vazamento visual
    const clampX = (v: number) => Math.max(mapX + 0.5, Math.min(mapX + mapW - 0.5, v));
    const clampY = (v: number) => Math.max(mapY + 0.5, Math.min(mapY + mapH - 0.5, v));
    doc.setDrawColor(
      isTargetSpan ? 239 : 37,
      isTargetSpan ? 68 : 99,
      isTargetSpan ? 68 : 235,
    );
    doc.setLineWidth(isTargetSpan ? 0.75 : 0.45);
    doc.line(clampX(p1.px), clampY(p1.py), clampX(p2.px), clampY(p2.py));
  }

  // Projeção da Edificação / Área de Afastamento (AF)
  const bldgStroke: [number, number, number] = isIrregular ? [220, 38, 38] : [217, 119, 6];
  const bldgFill: [number, number, number] = isIrregular ? [254, 226, 226] : [254, 243, 199];

  const sideSign = data.buildingSide === 'ESQUERDO' ? 1 : -1;
  const perpAng = axisAngleRad + (sideSign * Math.PI) / 2;
  const minClearanceM = 2.6 / Math.max(0.1, scaleMmPerM);
  const dhM = Math.max(minClearanceM, Math.min(12, data.horizontalDistM ?? 2.0));
  const bldgDepthM = 7.0;
  const bldgLenM = 11.0;
  const ux = Math.cos(axisAngleRad);
  const uy = Math.sin(axisAngleRad);
  const nx = Math.cos(perpAng);
  const ny = Math.sin(perpAng);

  // 4 vértices da edificação projetada em UTM
  const c1 = toPlan(
    centerE + nx * dhM - ux * (bldgLenM / 2),
    centerN + ny * dhM - uy * (bldgLenM / 2),
  );
  const c2 = toPlan(
    centerE + nx * dhM + ux * (bldgLenM / 2),
    centerN + ny * dhM + uy * (bldgLenM / 2),
  );
  const c3 = toPlan(
    centerE + nx * (dhM + bldgDepthM) + ux * (bldgLenM / 2),
    centerN + ny * (dhM + bldgDepthM) + uy * (bldgLenM / 2),
  );
  const c4 = toPlan(
    centerE + nx * (dhM + bldgDepthM) - ux * (bldgLenM / 2),
    centerN + ny * (dhM + bldgDepthM) - uy * (bldgLenM / 2),
  );
  doc.setFillColor(...bldgFill);
  doc.setDrawColor(...bldgStroke);
  doc.setLineWidth(0.45);
  doc.lines(
    [
      [c2.px - c1.px, c2.py - c1.py],
      [c3.px - c2.px, c3.py - c2.py],
      [c4.px - c3.px, c4.py - c3.py],
    ],
    c1.px,
    c1.py,
    [1, 1],
    'FD',
    true,
  );
  const bCenterX = (c1.px + c2.px + c3.px + c4.px) / 4;
  const bCenterY = (c1.py + c2.py + c3.py + c4.py) / 4;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.4);
  doc.setTextColor(...bldgStroke);
  doc.text(data.clearanceCode || 'AF-01', bCenterX, bCenterY + 0.8, { align: 'center' });
  doc.setFontSize(4.7);
  doc.text(
    `dH=${fmtMetersBr(data.horizontalDistM)}`,
    bCenterX,
    bCenterY + 3.4,
    { align: 'center' },
  );

  // Linha de ligação entre eixo da rede e face da edificação
  const faceMidX = (c1.px + c2.px) / 2;
  const faceMidY = (c1.py + c2.py) / 2;
  doc.setDrawColor(...bldgStroke);
  doc.setLineWidth(0.3);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([0.9, 0.7], 0);
  }
  doc.line(cx, cy, faceMidX, faceMidY);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([], 0);
  }

  // Postes dentro da mini-planta
  for (const pt of bundle.points) {
    const p = toPlan(pt.easting, pt.northing);
    if (!inBox(p.px, p.py)) continue;
    const isTargetPt =
      pt.id === data.pointId || pt.id === data.fromPointId || pt.id === data.toPointId;
    if (isTargetPt) {
      doc.setDrawColor(245, 158, 11);
      doc.setLineWidth(0.45);
      doc.circle(p.px, p.py, 2.5, 'S');
    }
    if (pt.status === 'IMPLANTAR') {
      doc.setFillColor(239, 68, 68);
      doc.setDrawColor(185, 28, 28);
      doc.circle(p.px, p.py, 1.3, 'FD');
    } else {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(37, 99, 235);
      doc.circle(p.px, p.py, 1.3, 'FD');
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.3);
    doc.setTextColor(15, 23, 42);
    doc.text(pt.code, p.px + 1.8, p.py - 1.3);
  }

  // Alvo central caso seja meio de vão sem poste no centro
  if (data.fromPointId && data.toPointId) {
    doc.setFillColor(245, 158, 11);
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.25);
    doc.circle(cx, cy, 1.1, 'FD');
  }

  // Seta de Norte Geográfico (canto superior direito)
  const northX = mapX + mapW - 5.2;
  const northY = mapY + 7.5;
  doc.setFillColor(15, 23, 42);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.line(northX, northY + 2.5, northX, northY - 3.2);
  drawArrowhead(doc, northX, northY - 3.8, 0, -1, 1.8);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.text('N', northX, northY - 4.8, { align: 'center' });

  // Barra de escala (canto inferior esquerdo da mini-planta)
  const barMeters = 10;
  const barW = Math.min(mapW * 0.35, barMeters * scaleMmPerM);
  const barX = mapX + 2.2;
  const barY = mapY + mapH - 2.2;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.line(barX, barY, barX + barW, barY);
  doc.line(barX, barY - 1.0, barX, barY + 0.6);
  doc.line(barX + barW, barY - 1.0, barX + barW, barY + 0.6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.9);
  doc.text(`${barMeters} m`, barX + barW / 2, barY - 1.2, { align: 'center' });

  // Rodapé da mini-planta com UTM
  const footY = y + h - footH;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(x, footY, w, footH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.3);
  doc.setTextColor(15, 23, 42);
  doc.text(`REF: ${data.refId}`.slice(0, 32), x + 1.8, footY + 2.6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.0);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `E:${centerE.toFixed(1)} N:${centerN.toFixed(1)} Z:${data.elevation.toFixed(1)}m`,
    x + 1.8,
    footY + 5.1,
  );
}
