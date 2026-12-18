import type { jsPDF } from 'jspdf';
import type { FenceType } from '../../types/models';

export interface DrawFenceSegmentPdfOptions {
  lineWidth?: number;
  spacingMm?: number;
  xHalfArmMm?: number;
  endTicks?: boolean;
}

/**
 * Desenha um segmento de cerca no PDF exatamente com o mesmo estilo visual
 * do CroquiCanvas (`FenceSegmentSvg`): linha principal (tracejada para FAF,
 * contínua para FAL), marcações inclinadas `//` nas extremidades e marcadores
 * em `X` distribuídos regularmente e rotacionados no ângulo do segmento.
 */
export function drawFenceSegmentPdf(
  doc: jsPDF,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fenceType: FenceType,
  colorRgb: [number, number, number],
  opts?: DrawFenceSegmentPdfOptions,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const lineWidth = opts?.lineWidth ?? 0.36;

  doc.setDrawColor(...colorRgb);
  doc.setLineWidth(lineWidth);

  if (len < 0.4) {
    doc.line(x1, y1, x2, y2);
    return;
  }

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern(fenceType === 'FAF' ? [2.4, 1.0] : [], 0);
  }
  doc.line(x1, y1, x2, y2);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([], 0);
  }

  if (opts?.endTicks !== false && len >= 9) {
    const endTickPositions = [0.06, 0.11, 0.89, 0.94];
    const slantArm = Math.max(0.75, (opts?.xHalfArmMm ?? 0.95) * 0.95);
    const slantX = nx * slantArm + ux * (slantArm * 0.55);
    const slantY = ny * slantArm + uy * (slantArm * 0.55);
    doc.setLineWidth(lineWidth * 0.85);
    for (const t of endTickPositions) {
      const bx = x1 + dx * t;
      const by = y1 + dy * t;
      doc.line(bx - slantX, by - slantY, bx + slantX, by + slantY);
    }
  }

  const spacing = opts?.spacingMm ?? 8.5;
  const arm = opts?.xHalfArmMm ?? 0.95;
  const count = Math.max(len >= 3.0 ? 1 : 0, Math.floor(len / spacing));
  if (count <= 0) return;

  const ax = (ux + nx) * arm;
  const ay = (uy + ny) * arm;
  const bx = (ux - nx) * arm;
  const by = (uy - ny) * arm;

  doc.setLineWidth(lineWidth * 0.95);
  for (let idx = 0; idx < count; idx++) {
    const t = (idx + 1) / (count + 1);
    const mx = x1 + dx * t;
    const my = y1 + dy * t;
    doc.line(mx - ax, my - ay, mx + ax, my + ay);
    doc.line(mx - bx, my - by, mx + bx, my + by);
  }
}
