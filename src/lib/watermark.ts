import {
  CEMIG_COLORS,
  type PruningSeverity,
  type WatermarkMeta,
} from '../types/models';
import { cardinalDirection } from './topography';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar imagem para carimbo.'));
    img.src = src;
  });
}

function drawTechnicalHudOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  meta: WatermarkMeta,
) {
  const barHeight = Math.max(150, Math.round(h * 0.24));
  const y0 = h - barHeight;
  const pad = Math.round(w * 0.028);

  // Dark translucent footer band
  ctx.fillStyle = 'rgba(9, 13, 24, 0.86)';
  ctx.fillRect(0, y0, w, barHeight);

  // Accent bar in CEMIG status color
  const colorSpec = CEMIG_COLORS[meta.status];
  ctx.fillStyle = colorSpec.hex;
  ctx.fillRect(0, y0, w, Math.max(5, Math.round(h * 0.008)));

  const titleFont = Math.max(15, Math.round(w * 0.025));
  const bodyFont = Math.max(12, Math.round(w * 0.019));
  const smallFont = Math.max(11, Math.round(w * 0.016));

  // Top row: HAVOC + Project + Point Badge
  ctx.fillStyle = '#F59E0B';
  ctx.font = `bold ${titleFont}px monospace`;
  ctx.fillText(`HAVOC // ${meta.projectName.slice(0, 34)}`, pad, y0 + titleFont + 10);

  // Point ID + Status badge on right
  const badgeText = meta.photoLabel
    ? `${meta.photoLabel} • ${meta.status}`
    : `${meta.pointCode} • ${meta.status}`;
  ctx.font = `bold ${bodyFont}px sans-serif`;
  const badgeW = ctx.measureText(badgeText).width + 24;
  const badgeH = bodyFont + 14;
  const badgeX = w - pad - badgeW;
  const badgeY = y0 + 10;
  ctx.fillStyle = colorSpec.hex;
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(badgeText, badgeX + 12, badgeY + bodyFont + 3);

  // Coordinates & Telemetry Grid
  const line1Y = y0 + titleFont + bodyFont + 24;
  const line2Y = line1Y + bodyFont + 10;
  const line3Y = line2Y + bodyFont + 10;
  const line4Y = line3Y + smallFont + 10;

  ctx.fillStyle = '#E2E8F0';
  ctx.font = `600 ${bodyFont}px monospace`;
  ctx.fillText(
    `UTM SIRGAS 2000 (${meta.utmZone}${meta.utmHemisphere}): E ${meta.easting.toFixed(2)}m | N ${meta.northing.toFixed(2)}m | Z ${meta.elevation.toFixed(2)}m (${meta.elevationSource})`,
    pad,
    line1Y,
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = `${bodyFont}px monospace`;
  const dir = cardinalDirection(meta.azimuthDeg);
  ctx.fillText(
    `WGS84: ${meta.lat.toFixed(6)}, ${meta.lng.toFixed(6)} | Precisão: ±${meta.accuracyM.toFixed(2)}m | Azimute: ${meta.azimuthDeg.toFixed(0)}° (${dir})`,
    pad,
    line2Y,
  );

  const formattedDate = new Date(meta.capturedAt).toLocaleString('pt-BR');
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(`Data/Hora: ${formattedDate}`, pad, line3Y);

  const obsLine = [meta.caption, meta.notes].filter(Boolean).join(' | ');
  if (obsLine) {
    ctx.fillStyle = '#FDE68A';
    ctx.font = `${smallFont}px sans-serif`;
    ctx.fillText(`Obs: ${obsLine.slice(0, 88)}`, pad, line4Y);
  }
}

export interface RenderWatermarkedPhotoOptions {
  /** Limite máximo de largura/altura no lado maior (padrão: 1600px) */
  maxDimension?: number;
  /** Qualidade JPEG (padrão: 0.80) */
  jpegQuality?: number;
}

export async function renderWatermarkedPhoto(
  imageSource: string,
  meta: WatermarkMeta,
  options?: RenderWatermarkedPhotoOptions,
): Promise<{ dataUrl: string; thumbnailDataUrl: string }> {
  const img = await loadImage(imageSource);
  const rawW = Math.max(1, img.naturalWidth || img.width || 640);
  const rawH = Math.max(1, img.naturalHeight || img.height || 480);
  const maxDim = options?.maxDimension ?? 1600;
  const scale =
    maxDim > 0 && Math.max(rawW, rawH) > maxDim
      ? maxDim / Math.max(rawW, rawH)
      : 1;
  const w = Math.max(1, Math.round(rawW * scale));
  const h = Math.max(1, Math.round(rawH * scale));

  const canvas = document.createElement('canvas');
  const thumbCanvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  let tCtx: CanvasRenderingContext2D | null = null;
  try {
    canvas.width = w;
    canvas.height = h;
    ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponível.');

    ctx.drawImage(img, 0, 0, w, h);
    drawTechnicalHudOverlay(ctx, w, h, meta);

    const quality = options?.jpegQuality ?? 0.80;
    const dataUrl = canvas.toDataURL('image/jpeg', quality);

    // Lightweight 200px thumbnail for fast UI & KMZ embedding
    const thumbScale = Math.min(1, 200 / Math.max(w, h));
    const thumbW = Math.max(1, Math.round(w * thumbScale));
    const thumbH = Math.max(1, Math.round(h * thumbScale));
    thumbCanvas.width = thumbW;
    thumbCanvas.height = thumbH;
    tCtx = thumbCanvas.getContext('2d');
    tCtx?.drawImage(canvas, 0, 0, thumbW, thumbH);
    const thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.78);

    return { dataUrl, thumbnailDataUrl };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    ctx = null;
    thumbCanvas.width = 0;
    thumbCanvas.height = 0;
    tCtx = null;
  }
}

export function generateSimulatedPolePhoto(
  meta: WatermarkMeta,
  poleLabel = 'Poste Circular 11/300 • N1 + IP LED 150W',
): { dataUrl: string; thumbnailDataUrl: string } {
  const w = 960;
  const h = 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: '', thumbnailDataUrl: '' };

  // Sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.72);
  sky.addColorStop(0, '#0284c7');
  sky.addColorStop(1, '#bae6fd');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Ground / sidewalk
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, h * 0.68, w, h * 0.32);
  ctx.fillStyle = '#475569';
  ctx.fillRect(0, h * 0.68, w, 18);

  // Concrete pole
  const poleGrad = ctx.createLinearGradient(w * 0.47, 0, w * 0.53, 0);
  poleGrad.addColorStop(0, '#94a3b8');
  poleGrad.addColorStop(0.5, '#e2e8f0');
  poleGrad.addColorStop(1, '#64748b');
  ctx.fillStyle = poleGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.488, 95);
  ctx.lineTo(w * 0.512, 95);
  ctx.lineTo(w * 0.53, h * 0.74);
  ctx.lineTo(w * 0.47, h * 0.74);
  ctx.closePath();
  ctx.fill();

  // Crossarm MT (N1)
  ctx.fillStyle = '#475569';
  ctx.fillRect(w * 0.36, 128, w * 0.28, 12);
  // Insulators
  ctx.fillStyle = '#7c2d12';
  for (const x of [w * 0.38, w * 0.5, w * 0.62]) {
    ctx.fillRect(x - 5, 110, 10, 18);
  }

  // Wires
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.5;
  for (const x of [w * 0.38, w * 0.5, w * 0.62]) {
    ctx.beginPath();
    ctx.moveTo(0, 130);
    ctx.quadraticCurveTo(x * 0.5, 148, x, 112);
    ctx.quadraticCurveTo((x + w) * 0.5, 152, w, 126);
    ctx.stroke();
  }

  // Streetlight arm + LED luminaire
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(w * 0.505, 220);
  ctx.quadraticCurveTo(w * 0.59, 195, w * 0.65, 205);
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(w * 0.635, 200, 48, 12);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(w * 0.642, 211, 34, 4);

  // Subtle field tag
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(24, 24, 370, 34);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 14px monospace';
  ctx.fillText(`CAMPO SIMULADO • ${poleLabel}`, 36, 46);

  drawTechnicalHudOverlay(ctx, w, h, meta);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = 360;
  thumbCanvas.height = 270;
  const tCtx = thumbCanvas.getContext('2d');
  tCtx?.drawImage(canvas, 0, 0, 360, 270);
  return {
    dataUrl,
    thumbnailDataUrl: thumbCanvas.toDataURL('image/jpeg', 0.78),
  };
}

export interface PruningWatermarkMeta {
  projectName: string;
  code: string;
  species: string;
  scientificName?: string;
  treeSize: 'PEQUENO' | 'MEDIO' | 'GRANDE';
  estimatedHeightM?: number;
  pruningType: PruningSeverity;
  distanceMtM: number;
  distanceBtM: number;
  easting: number;
  northing: number;
  utmZone: number;
  utmHemisphere: 'S' | 'N';
  elevation: number;
  capturedAt: string;
  notes: string;
}

function drawPruningOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  meta: PruningWatermarkMeta,
) {
  const barHeight = Math.max(155, Math.round(h * 0.25));
  const y0 = h - barHeight;
  const pad = Math.round(w * 0.028);

  ctx.fillStyle = 'rgba(9, 13, 24, 0.88)';
  ctx.fillRect(0, y0, w, barHeight);

  const badgeColor =
    meta.pruningType === 'SUPRESSAO'
      ? '#EF4444'
      : meta.pruningType === 'PESADA'
        ? '#F59E0B'
        : '#16A34A';

  ctx.fillStyle = badgeColor;
  ctx.fillRect(0, y0, w, Math.max(5, Math.round(h * 0.008)));

  const titleFont = Math.max(15, Math.round(w * 0.024));
  const bodyFont = Math.max(12, Math.round(w * 0.0185));
  const smallFont = Math.max(11, Math.round(w * 0.0155));

  ctx.fillStyle = '#4ADE80';
  ctx.font = `bold ${titleFont}px monospace`;
  ctx.fillText(
    `HAVOC PODA // ${meta.projectName.slice(0, 30)}`,
    pad,
    y0 + titleFont + 10,
  );

  const badgeText = `${meta.code} • ${meta.pruningType}`;
  ctx.font = `bold ${bodyFont}px sans-serif`;
  const badgeW = ctx.measureText(badgeText).width + 24;
  const badgeH = bodyFont + 14;
  const badgeX = w - pad - badgeW;
  const badgeY = y0 + 10;
  ctx.fillStyle = badgeColor;
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(badgeText, badgeX + 12, badgeY + bodyFont + 3);

  const l1 = y0 + titleFont + bodyFont + 24;
  const l2 = l1 + bodyFont + 10;
  const l3 = l2 + bodyFont + 10;
  const l4 = l3 + smallFont + 10;

  ctx.fillStyle = '#F8FAFC';
  ctx.font = `bold ${bodyFont}px sans-serif`;
  const sci = meta.scientificName ? ` (${meta.scientificName})` : '';
  const hTxt = meta.estimatedHeightM ? ` • H≈${meta.estimatedHeightM}m` : '';
  ctx.fillText(
    `Espécie (IA): ${meta.species}${sci} | Porte: ${meta.treeSize}${hTxt}`.slice(0, 86),
    pad,
    l1,
  );

  ctx.fillStyle = '#E2E8F0';
  ctx.font = `600 ${bodyFont}px monospace`;
  ctx.fillText(
    `SIRGAS 2000 (${meta.utmZone}${meta.utmHemisphere}): E ${meta.easting.toFixed(2)}m | N ${meta.northing.toFixed(2)}m | Z ${meta.elevation.toFixed(2)}m`,
    pad,
    l2,
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = `${bodyFont}px monospace`;
  ctx.fillText(
    `Dist. Rede: MT ${meta.distanceMtM}m | BT ${meta.distanceBtM}m | Data: ${new Date(meta.capturedAt).toLocaleString('pt-BR')}`,
    pad,
    l3,
  );

  if (meta.notes) {
    ctx.fillStyle = '#FDE68A';
    ctx.font = `${smallFont}px sans-serif`;
    ctx.fillText(`Risco/Obs: ${meta.notes.slice(0, 88)}`, pad, l4);
  }
}

export async function renderPruningWatermarkedPhoto(
  imageSource: string,
  meta: PruningWatermarkMeta,
  options?: RenderWatermarkedPhotoOptions,
): Promise<{ dataUrl: string; thumbnailDataUrl: string }> {
  const img = await loadImage(imageSource);
  const rawW = Math.max(1, img.naturalWidth || img.width || 640);
  const rawH = Math.max(1, img.naturalHeight || img.height || 480);
  const maxDim = options?.maxDimension ?? 1600;
  const scale =
    maxDim > 0 && Math.max(rawW, rawH) > maxDim
      ? maxDim / Math.max(rawW, rawH)
      : 1;
  const w = Math.max(1, Math.round(rawW * scale));
  const h = Math.max(1, Math.round(rawH * scale));

  const canvas = document.createElement('canvas');
  const thumbCanvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  let tCtx: CanvasRenderingContext2D | null = null;
  try {
    canvas.width = w;
    canvas.height = h;
    ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponível.');

    ctx.drawImage(img, 0, 0, w, h);
    drawPruningOverlay(ctx, w, h, meta);

    const dataUrl = canvas.toDataURL('image/jpeg', options?.jpegQuality ?? 0.80);
    const thumbScale = Math.min(1, 240 / Math.max(w, h));
    const thumbW = Math.max(1, Math.round(w * thumbScale));
    const thumbH = Math.max(1, Math.round(h * thumbScale));
    thumbCanvas.width = thumbW;
    thumbCanvas.height = thumbH;
    tCtx = thumbCanvas.getContext('2d');
    tCtx?.drawImage(canvas, 0, 0, thumbW, thumbH);

    return {
      dataUrl,
      thumbnailDataUrl: thumbCanvas.toDataURL('image/jpeg', 0.78),
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    ctx = null;
    thumbCanvas.width = 0;
    thumbCanvas.height = 0;
    tCtx = null;
  }
}

export function generateSimulatedTreePhoto(): string {
  const w = 960;
  const h = 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.72);
  sky.addColorStop(0, '#0369a1');
  sky.addColorStop(1, '#bae6fd');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#334155';
  ctx.fillRect(0, h * 0.68, w, h * 0.32);

  // Trunk
  ctx.fillStyle = '#5c4033';
  ctx.fillRect(w * 0.44, h * 0.36, 42, h * 0.36);

  // Canopy touching BT wires
  const circles: Array<[number, number, number, string]> = [
    [w * 0.46, h * 0.31, 130, '#15803d'],
    [w * 0.36, h * 0.36, 95, '#166534'],
    [w * 0.57, h * 0.34, 105, '#22c55e'],
    [w * 0.48, h * 0.21, 90, '#16a34a'],
  ];
  for (const [cx, cy, r, col] of circles) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Overhead MT & BT lines
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 3;
  for (const y of [130, 152, 235]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(w * 0.5, y + 18, w, y - 6);
    ctx.stroke();
  }

  return canvas.toDataURL('image/jpeg', 0.88);
}
