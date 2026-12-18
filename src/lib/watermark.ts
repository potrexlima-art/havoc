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

export const DEFAULT_MAX_PHOTO_DIMENSION = 4096;
export const DEFAULT_JPEG_QUALITY = 0.96;
export const WATERMARK_PADDING_BOTTOM_MIN_PX = 8;
export const WATERMARK_PADDING_BOTTOM_FONT_RATIO = 0.35;

function drawHavocBrandIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
) {
  ctx.save();
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.fill();

  // Raio vetorial nítido dentro do selo HAVOC
  ctx.fillStyle = '#090D18';
  ctx.beginPath();
  ctx.moveTo(x + size * 0.56, y + size * 0.14);
  ctx.lineTo(x + size * 0.26, y + size * 0.54);
  ctx.lineTo(x + size * 0.48, y + size * 0.54);
  ctx.lineTo(x + size * 0.42, y + size * 0.86);
  ctx.lineTo(x + size * 0.74, y + size * 0.44);
  ctx.lineTo(x + size * 0.52, y + size * 0.44);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTechnicalHudOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  meta: WatermarkMeta,
  opaqueFooter = false,
) {
  const baseFont = Math.max(16, Math.round(w * 0.022));
  const titleFont = Math.round(baseFont * 1.12);
  const bodyFont = baseFont;
  const smallFont = Math.round(baseFont * 0.86);
  const pad = Math.max(18, Math.round(w * 0.028));
  const lineGap = Math.max(6, Math.round(baseFont * 0.42));
  const accentH = Math.max(5, Math.round(h * 0.008));

  const padTop = Math.max(8, Math.round(pad * 0.35));
  const paddingBottom = Math.max(
    WATERMARK_PADDING_BOTTOM_MIN_PX,
    Math.round(baseFont * WATERMARK_PADDING_BOTTOM_FONT_RATIO),
  );
  const obsLine = [meta.caption, meta.notes].filter(Boolean).join(' | ');
  const lastFont = obsLine ? smallFont : bodyFont;
  const descenderPad = Math.ceil(lastFont * 0.28);
  const contentSpanToBaseline =
    titleFont +
    lineGap +
    bodyFont * 0.75 +
    (bodyFont + lineGap) * 2 +
    (obsLine ? smallFont + lineGap : 0);

  const lastBaselineY = h - paddingBottom - descenderPad;
  const headerY = Math.max(
    accentH + padTop,
    Math.round(lastBaselineY - contentSpanToBaseline),
  );
  const compactBarHeight = h - Math.max(0, headerY - padTop - accentH);
  const barHeight = opaqueFooter
    ? Math.max(Math.round(h * 0.22), compactBarHeight)
    : compactBarHeight;
  const y0 = h - barHeight;

  // Dark translucent footer band (or solid opaque band when re-stamping over an existing watermark)
  ctx.fillStyle = opaqueFooter ? '#090D18' : 'rgba(9, 13, 24, 0.86)';
  ctx.fillRect(0, y0, w, barHeight);

  // Accent bar in CEMIG status color
  const colorSpec = CEMIG_COLORS[meta.status];
  ctx.fillStyle = colorSpec.hex;
  ctx.fillRect(0, y0, w, accentH);

  // Top row: Small HAVOC logo icon + HAVOC // City/OS + Point Badge
  const iconSize = Math.round(titleFont * 1.05);
  drawHavocBrandIcon(ctx, pad, headerY, iconSize);

  const cityPrefix = meta.municipality ? `${meta.municipality} • ` : '';
  ctx.fillStyle = '#F59E0B';
  ctx.font = `bold ${titleFont}px monospace`;
  ctx.fillText(
    `HAVOC // ${cityPrefix}${meta.projectName}`.slice(0, 52),
    pad + iconSize + Math.round(baseFont * 0.5),
    headerY + titleFont * 0.88,
  );

  // Point ID + Status badge on right
  const badgeText = meta.photoLabel
    ? `${meta.photoLabel} • ${meta.status}`
    : `${meta.pointCode} • ${meta.status}`;
  ctx.font = `bold ${bodyFont}px sans-serif`;
  const badgePadX = Math.round(baseFont * 0.75);
  const badgeW = ctx.measureText(badgeText).width + badgePadX * 2;
  const badgeH = Math.round(bodyFont * 1.55);
  const badgeX = w - pad - badgeW;
  const badgeY = headerY;
  ctx.fillStyle = colorSpec.hex;
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(badgeText, badgeX + badgePadX, badgeY + Math.round(bodyFont * 1.12));

  // Coordinates & Telemetry Grid
  const line1Y = headerY + titleFont + lineGap + bodyFont * 0.75;
  const line2Y = line1Y + bodyFont + lineGap;
  const line3Y = line2Y + bodyFont + lineGap;
  const line4Y = line3Y + smallFont + lineGap;

  ctx.fillStyle = '#E2E8F0';
  ctx.font = `600 ${bodyFont}px monospace`;
  ctx.fillText(
    `Ponto: ${meta.pointCode} | SIRGAS 2000 (${meta.utmZone}${meta.utmHemisphere}): E ${meta.easting.toFixed(2)}m | N ${meta.northing.toFixed(2)}m | Z ${meta.elevation.toFixed(2)}m`,
    pad,
    line1Y,
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = `${bodyFont}px monospace`;
  const dir = cardinalDirection(meta.azimuthDeg);
  ctx.fillText(
    `WGS84: ${meta.lat.toFixed(6)}, ${meta.lng.toFixed(6)} | ±${meta.accuracyM.toFixed(2)}m | Az: ${meta.azimuthDeg.toFixed(0)}° (${dir})`,
    pad,
    line2Y,
  );

  const formattedDate = new Date(meta.capturedAt).toLocaleString('pt-BR');
  const techPart = meta.technicianName ? ` | Técnico: ${meta.technicianName}` : '';
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(`Data/Hora: ${formattedDate}${techPart}`, pad, line3Y);

  if (obsLine) {
    ctx.fillStyle = '#FDE68A';
    ctx.font = `${smallFont}px sans-serif`;
    ctx.fillText(`Obs: ${obsLine.slice(0, 96)}`, pad, line4Y);
  }
}

export interface RenderWatermarkedPhotoOptions {
  /** Teto técnico máximo no lado maior para WebView (padrão: 4096px; 0 = preservar 100% original) */
  maxDimension?: number;
  /** Qualidade JPEG (padrão: 0.96) */
  jpegQuality?: number;
  /** Pinta faixa inferior 100% opaca ao recarimbar imagem já marcada */
  opaqueFooter?: boolean;
}

export async function renderWatermarkedPhoto(
  imageSource: string,
  meta: WatermarkMeta,
  options?: RenderWatermarkedPhotoOptions,
): Promise<{ dataUrl: string; thumbnailDataUrl: string }> {
  const img = await loadImage(imageSource);
  const rawW = Math.max(1, img.naturalWidth || img.width || 640);
  const rawH = Math.max(1, img.naturalHeight || img.height || 480);
  const maxDim = options?.maxDimension ?? DEFAULT_MAX_PHOTO_DIMENSION;
  const scale =
    maxDim > 0 && Math.max(rawW, rawH) > maxDim
      ? maxDim / Math.max(rawW, rawH)
      : 1;
  const w = Math.max(1, Math.round(rawW * scale));
  const h = Math.max(1, Math.round(rawH * scale));

  const canvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    canvas.width = w;
    canvas.height = h;
    ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponível.');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    drawTechnicalHudOverlay(ctx, w, h, meta, Boolean(options?.opaqueFooter));

    const quality = options?.jpegQuality ?? DEFAULT_JPEG_QUALITY;
    const dataUrl = canvas.toDataURL('image/jpeg', quality);

    return { dataUrl, thumbnailDataUrl: dataUrl };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    ctx = null;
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

  const dataUrl = canvas.toDataURL('image/jpeg', DEFAULT_JPEG_QUALITY);
  return {
    dataUrl,
    thumbnailDataUrl: dataUrl,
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
  const baseFont = Math.max(16, Math.round(w * 0.022));
  const titleFont = Math.round(baseFont * 1.08);
  const bodyFont = baseFont;
  const smallFont = Math.round(baseFont * 0.84);
  const pad = Math.max(18, Math.round(w * 0.028));
  const lineGap = Math.max(6, Math.round(baseFont * 0.42));
  const accentH = Math.max(5, Math.round(h * 0.008));

  const padTop = Math.max(8, Math.round(pad * 0.35));
  const paddingBottom = Math.max(
    WATERMARK_PADDING_BOTTOM_MIN_PX,
    Math.round(baseFont * WATERMARK_PADDING_BOTTOM_FONT_RATIO),
  );
  const lastFont = meta.notes ? smallFont : bodyFont;
  const descenderPad = Math.ceil(lastFont * 0.28);
  const contentSpanToBaseline =
    titleFont +
    lineGap +
    bodyFont * 0.75 +
    (bodyFont + lineGap) * 2 +
    (meta.notes ? smallFont + lineGap : 0);

  const lastBaselineY = h - paddingBottom - descenderPad;
  const headerY = Math.max(
    accentH + padTop,
    Math.round(lastBaselineY - contentSpanToBaseline),
  );
  const y0 = Math.max(0, headerY - padTop - accentH);
  const barHeight = h - y0;

  ctx.fillStyle = 'rgba(9, 13, 24, 0.88)';
  ctx.fillRect(0, y0, w, barHeight);

  const badgeColor =
    meta.pruningType === 'SUPRESSAO'
      ? '#EF4444'
      : meta.pruningType === 'PESADA'
        ? '#F59E0B'
        : '#16A34A';

  ctx.fillStyle = badgeColor;
  ctx.fillRect(0, y0, w, accentH);

  const iconSize = Math.round(titleFont * 1.05);
  drawHavocBrandIcon(ctx, pad, headerY, iconSize);

  ctx.fillStyle = '#4ADE80';
  ctx.font = `bold ${titleFont}px monospace`;
  ctx.fillText(
    `HAVOC PODA // ${meta.projectName.slice(0, 34)}`,
    pad + iconSize + Math.round(baseFont * 0.5),
    headerY + titleFont * 0.88,
  );

  const badgeText = `${meta.code} • ${meta.pruningType}`;
  ctx.font = `bold ${bodyFont}px sans-serif`;
  const badgePadX = Math.round(baseFont * 0.75);
  const badgeW = ctx.measureText(badgeText).width + badgePadX * 2;
  const badgeH = Math.round(bodyFont * 1.55);
  const badgeX = w - pad - badgeW;
  const badgeY = headerY;
  ctx.fillStyle = badgeColor;
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(badgeText, badgeX + badgePadX, badgeY + Math.round(bodyFont * 1.12));

  const l1 = headerY + titleFont + lineGap + bodyFont * 0.75;
  const l2 = l1 + bodyFont + lineGap;
  const l3 = l2 + bodyFont + lineGap;
  const l4 = l3 + smallFont + lineGap;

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

export const PRUNING_MAX_PHOTO_DIMENSION = 2560;
export const PRUNING_JPEG_QUALITY = 0.90;

export async function renderPruningWatermarkedPhoto(
  imageSource: string | Blob,
  meta: PruningWatermarkMeta,
  options?: RenderWatermarkedPhotoOptions,
): Promise<{ dataUrl: string; thumbnailDataUrl: string }> {
  const maxDim = options?.maxDimension ?? PRUNING_MAX_PHOTO_DIMENSION;
  const quality = options?.jpegQuality ?? PRUNING_JPEG_QUALITY;

  const canvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  let bitmap: ImageBitmap | null = null;
  let tempObjectUrl: string | null = null;

  try {
    let drawTarget: CanvasImageSource;
    let srcW: number;
    let srcH: number;

    const canUseBitmap = typeof createImageBitmap === 'function';
    let sourceBlob: Blob | null = imageSource instanceof Blob ? imageSource : null;
    if (
      !sourceBlob &&
      canUseBitmap &&
      typeof fetch === 'function' &&
      typeof imageSource === 'string'
    ) {
      try {
        const resp = await fetch(imageSource);
        if (resp.ok) {
          sourceBlob = await resp.blob();
        }
      } catch {
        sourceBlob = null;
      }
    }

    if (canUseBitmap && sourceBlob) {
      try {
        // Decodifica diretamente com teto 2560px (2K) para não alocar 50MP brutos na WebView
        const shouldPreResize = sourceBlob.size >= 250_000;
        bitmap = shouldPreResize
          ? await createImageBitmap(sourceBlob, {
              resizeWidth: maxDim,
              resizeQuality: 'high',
            })
          : await createImageBitmap(sourceBlob);
        drawTarget = bitmap;
        srcW = Math.max(1, bitmap.width);
        srcH = Math.max(1, bitmap.height);
      } catch {
        bitmap = null;
        tempObjectUrl = URL.createObjectURL(sourceBlob);
        const img = await loadImage(tempObjectUrl);
        drawTarget = img;
        srcW = Math.max(1, img.naturalWidth || img.width || 640);
        srcH = Math.max(1, img.naturalHeight || img.height || 480);
      }
    } else {
      const urlToLoad =
        imageSource instanceof Blob
          ? (tempObjectUrl = URL.createObjectURL(imageSource))
          : imageSource;
      const img = await loadImage(urlToLoad);
      drawTarget = img;
      srcW = Math.max(1, img.naturalWidth || img.width || 640);
      srcH = Math.max(1, img.naturalHeight || img.height || 480);
    }

    const scale =
      maxDim > 0 && Math.max(srcW, srcH) > maxDim
        ? maxDim / Math.max(srcW, srcH)
        : 1;
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));

    canvas.width = w;
    canvas.height = h;
    ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponível.');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(drawTarget, 0, 0, w, h);
    drawPruningOverlay(ctx, w, h, meta);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);

    return {
      dataUrl,
      thumbnailDataUrl: dataUrl,
    };
  } finally {
    if (bitmap) {
      try {
        bitmap.close();
      } catch {
        // ignore
      }
      bitmap = null;
    }
    if (tempObjectUrl) {
      try {
        URL.revokeObjectURL(tempObjectUrl);
      } catch {
        // ignore
      }
      tempObjectUrl = null;
    }
    canvas.width = 0;
    canvas.height = 0;
    ctx = null;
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

  return canvas.toDataURL('image/jpeg', DEFAULT_JPEG_QUALITY);
}
