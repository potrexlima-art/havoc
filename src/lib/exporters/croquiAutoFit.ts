import type { ExportBundle } from './types';

export const CROQUI_AUTOFIT_PADDING_RATIO = 0.10; // 10% da maior dimensão
export const CROQUI_AUTOFIT_MIN_PAD_PX = 24;
export const CROQUI_LANDSCAPE_RATIO_THRESHOLD = 1.35;

export interface BoundingBox2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PaddedViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
  rawWidth: number;
  rawHeight: number;
  padX: number;
  padY: number;
}

export interface ContainRect {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
}

export interface WorldCroquiBounds {
  minE: number;
  maxE: number;
  minN: number;
  maxN: number;
  widthM: number;
  heightM: number;
  padM: number;
}

export function mergeBoundingBoxesWithPadding(
  boxes: BoundingBox2D[],
  options?: { paddingRatio?: number; minPad?: number; minSpan?: number },
): PaddedViewBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasValid = false;

  for (const b of boxes) {
    if (
      !Number.isFinite(b.minX) ||
      !Number.isFinite(b.minY) ||
      !Number.isFinite(b.maxX) ||
      !Number.isFinite(b.maxY)
    ) {
      continue;
    }
    hasValid = true;
    const bx1 = Math.min(b.minX, b.maxX);
    const bx2 = Math.max(b.minX, b.maxX);
    const by1 = Math.min(b.minY, b.maxY);
    const by2 = Math.max(b.minY, b.maxY);
    if (bx1 < minX) minX = bx1;
    if (by1 < minY) minY = by1;
    if (bx2 > maxX) maxX = bx2;
    if (by2 > maxY) maxY = by2;
  }

  if (!hasValid) {
    return null;
  }

  const rawWidth = Math.max(0, maxX - minX);
  const rawHeight = Math.max(0, maxY - minY);
  const minSpan = Math.max(1, options?.minSpan ?? 1);

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const effW = Math.max(rawWidth, minSpan);
  const effH = Math.max(rawHeight, minSpan);
  const adjMinX = rawWidth < minSpan ? cx - effW / 2 : minX;
  const adjMinY = rawHeight < minSpan ? cy - effH / 2 : minY;

  const baseSpan = Math.max(effW, effH);
  const paddingRatio = options?.paddingRatio ?? CROQUI_AUTOFIT_PADDING_RATIO;
  const minPad = options?.minPad ?? 0;
  const pad = Math.max(minPad, baseSpan * paddingRatio);

  return {
    x: adjMinX - pad,
    y: adjMinY - pad,
    width: effW + pad * 2,
    height: effH + pad * 2,
    rawWidth,
    rawHeight,
    padX: pad,
    padY: pad,
  };
}

/**
 * Calcula o bounding box em UTM (metros) englobando pontos, deslocamentos manuais de
 * etiquetas (`labelOffsets`, somente leitura), vãos, cercas + rótulos, podas,
 * anotações, desenhos vetoriais e blocos CEMIG.
 */
export function computeWorldCroquiBoundingBox(
  bundle: ExportBundle,
  options?: { paddingRatio?: number; minSpanM?: number },
): WorldCroquiBounds | null {
  const boxes: BoundingBox2D[] = [];
  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  const offsets = bundle.project.croquiSettings?.labelOffsets ?? {};

  const pushPt = (e: number, n: number, rx = 2.0, ry = 2.0) => {
    if (!Number.isFinite(e) || !Number.isFinite(n)) return;
    boxes.push({ minX: e - rx, minY: n - ry, maxX: e + rx, maxY: n + ry });
  };

  for (const pt of bundle.points) {
    pushPt(pt.easting, pt.northing, 2.5, 2.5);
    const off = offsets[pt.id];
    if (off) {
      const dx =
        off.manualOffsetUtmX ?? off.worldOffsetX ?? off.customOffsetUtmX ?? off.dE ?? 0;
      const dy =
        off.manualOffsetUtmY ?? off.worldOffsetY ?? off.customOffsetUtmY ?? off.dN ?? 0;
      if (Number.isFinite(dx) && Number.isFinite(dy)) {
        // Estima extensão do bloco de texto em metros (~8m x 3m) em torno do offset salvo
        pushPt(pt.easting + dx, pt.northing + dy, 6.0, 2.5);
      }
    } else {
      // Reserva margem discreta para código/etiqueta padrão ao lado do poste
      pushPt(pt.easting + 2.5, pt.northing + 1.5, 4.0, 2.0);
    }
  }

  for (const sp of bundle.spans) {
    const a = ptMap.get(sp.fromPointId) ?? sp.startCoord;
    const b = ptMap.get(sp.toPointId) ?? sp.endCoord;
    if (a) pushPt(a.easting, a.northing, 1.5, 1.5);
    if (b) pushPt(b.easting, b.northing, 1.5, 1.5);
    if (sp.curveControlUtm) {
      pushPt(sp.curveControlUtm.easting, sp.curveControlUtm.northing, 1.5, 1.5);
    }
    for (const v of sp.curveVerticesUtm ?? []) {
      pushPt(v.easting, v.northing, 1.5, 1.5);
    }
    if (a && b) {
      pushPt(
        (a.easting + b.easting) / 2,
        (a.northing + b.northing) / 2,
        4.5,
        2.0,
      );
    }
  }

  for (const fn of bundle.fences ?? []) {
    const a = ptMap.get(fn.fromPointId);
    const b = ptMap.get(fn.toPointId);
    if (a) pushPt(a.easting, a.northing, 1.5, 1.5);
    if (b) pushPt(b.easting, b.northing, 1.5, 1.5);
    if (a && b) {
      pushPt(
        (a.easting + b.easting) / 2,
        (a.northing + b.northing) / 2,
        5.0,
        2.0,
      );
    }
  }

  if (bundle.project.croquiSettings?.showPrunings !== false) {
    for (const pd of bundle.prunings ?? []) {
      pushPt(pd.easting, pd.northing, 4.5, 2.5);
    }
  }

  for (const ann of bundle.annotations ?? []) {
    if (typeof ann.utmE === 'number' && typeof ann.utmN === 'number') {
      const approxHalfW = Math.max(4, Math.min(18, (ann.text?.length ?? 8) * 0.45));
      pushPt(ann.utmE, ann.utmN, approxHalfW, 2.5);
    }
  }

  for (const vd of bundle.vectorDrawings ?? []) {
    for (const v of vd.points ?? []) {
      pushPt(v.easting, v.northing, 1.0, 1.0);
    }
  }

  for (const blk of bundle.cemigBlocks ?? []) {
    pushPt(blk.easting, blk.northing, 3.0, 3.0);
  }

  const padded = mergeBoundingBoxesWithPadding(boxes, {
    paddingRatio: options?.paddingRatio ?? CROQUI_AUTOFIT_PADDING_RATIO,
    minPad: 2.5,
    minSpan: options?.minSpanM ?? 20,
  });
  if (!padded) return null;

  return {
    minE: padded.x,
    maxE: padded.x + padded.width,
    minN: padded.y,
    maxN: padded.y + padded.height,
    widthM: padded.width,
    heightM: padded.height,
    padM: padded.padX,
  };
}

export function computeContainRect(
  cropW: number,
  cropH: number,
  availX: number,
  availY: number,
  availW: number,
  availH: number,
): ContainRect {
  if (
    !Number.isFinite(cropW) ||
    !Number.isFinite(cropH) ||
    !Number.isFinite(availW) ||
    !Number.isFinite(availH) ||
    cropW <= 0 ||
    cropH <= 0 ||
    availW <= 0 ||
    availH <= 0
  ) {
    return { x: availX, y: availY, w: 0, h: 0, scale: 0 };
  }
  const scale = Math.min(availW / cropW, availH / cropH);
  const w = cropW * scale;
  const h = cropH * scale;
  const x = availX + (availW - w) / 2;
  const y = availY + (availH - h) / 2;
  return { x, y, w, h, scale };
}

export function shouldUseLandscapeForCroqui(
  cropW: number,
  cropH: number,
  threshold = CROQUI_LANDSCAPE_RATIO_THRESHOLD,
): boolean {
  return (
    Number.isFinite(cropW) &&
    Number.isFinite(cropH) &&
    cropW > 0 &&
    cropH > 0 &&
    cropW / cropH >= threshold
  );
}

/**
 * Lê largura e altura reais (px) diretamente do cabeçalho binário PNG ou JPEG
 * em DataURL, de forma síncrona (compatível com navegador e Node/Vitest).
 */
export function readImageDataUrlDimensions(
  dataUrl: string,
): { width: number; height: number } | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const base64 = dataUrl.slice(commaIdx + 1).trim();
  if (!base64) return null;

  try {
    // Decodifica até 64KB iniciais (suficiente para IHDR PNG e SOF JPEG)
    const sliceLen = Math.min(base64.length, 87380);
    const alignedLen = sliceLen - (sliceLen % 4);
    const bin = atob(base64.slice(0, alignedLen));
    const len = bin.length;
    if (len < 24) return null;

    // PNG signature: 89 50 4E 47 0D 0A 1A 0A -> IHDR width@16, height@20
    if (
      bin.charCodeAt(0) === 0x89 &&
      bin.charCodeAt(1) === 0x50 &&
      bin.charCodeAt(2) === 0x4e &&
      bin.charCodeAt(3) === 0x47
    ) {
      const width =
        ((bin.charCodeAt(16) << 24) |
          (bin.charCodeAt(17) << 16) |
          (bin.charCodeAt(18) << 8) |
          bin.charCodeAt(19)) >>>
        0;
      const height =
        ((bin.charCodeAt(20) << 24) |
          (bin.charCodeAt(21) << 16) |
          (bin.charCodeAt(22) << 8) |
          bin.charCodeAt(23)) >>>
        0;
      if (width > 0 && height > 0) return { width, height };
      return null;
    }

    // JPEG signature: FF D8 -> procurar marcador SOF0..SOF3 (0xC0..0xC3)
    if (bin.charCodeAt(0) === 0xff && bin.charCodeAt(1) === 0xd8) {
      let i = 2;
      while (i + 8 < len) {
        if (bin.charCodeAt(i) !== 0xff) {
          i += 1;
          continue;
        }
        const marker = bin.charCodeAt(i + 1);
        if (marker === 0xd9 || marker === 0xda) break;
        if (marker >= 0xc0 && marker <= 0xc3) {
          const height = (bin.charCodeAt(i + 5) << 8) | bin.charCodeAt(i + 6);
          const width = (bin.charCodeAt(i + 7) << 8) | bin.charCodeAt(i + 8);
          if (width > 0 && height > 0) return { width, height };
          return null;
        }
        const segLen = (bin.charCodeAt(i + 2) << 8) | bin.charCodeAt(i + 3);
        if (segLen < 2) break;
        i += 2 + segLen;
      }
    }
  } catch {
    return null;
  }
  return null;
}
