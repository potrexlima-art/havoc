/**
 * Exact screen-pixel <-> SVG viewBox coordinate mapping helpers.
 *
 * Accounts for SVG `preserveAspectRatio="xMidYMid meet"` letterboxing via
 * `svg.getScreenCTM()` with a mathematical `xMidYMid meet` fallback so pointer
 * clicks and drags always map 1:1 to the visual canvas regardless of container
 * aspect ratio or CSS scaling.
 */

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function mapRectPointWithMeet(
  clientX: number,
  clientY: number,
  rect: RectLike,
  viewBoxW: number,
  viewBoxH: number,
): { x: number; y: number; scale: number } {
  const safeW = Math.max(1e-6, viewBoxW);
  const safeH = Math.max(1e-6, viewBoxH);
  if (rect.width <= 0 || rect.height <= 0) {
    return { x: 0, y: 0, scale: 1 };
  }
  const scale = Math.min(rect.width / safeW, rect.height / safeH);
  const renderedW = safeW * scale;
  const renderedH = safeH * scale;
  const offsetX = (rect.width - renderedW) / 2;
  const offsetY = (rect.height - renderedH) / 2;
  return {
    x: (clientX - rect.left - offsetX) / scale,
    y: (clientY - rect.top - offsetY) / scale,
    scale,
  };
}

export function clientPointToSvgCoords(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  viewBoxW: number,
  viewBoxH: number,
): { x: number; y: number } {
  const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
  if (ctm && ctm.a !== 0 && ctm.d !== 0) {
    const inv = ctm.inverse();
    if (typeof DOMPoint === 'function') {
      const p = new DOMPoint(clientX, clientY).matrixTransform(inv);
      return { x: p.x, y: p.y };
    }
    if (typeof svg.createSVGPoint === 'function') {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const p = pt.matrixTransform(inv);
      return { x: p.x, y: p.y };
    }
    return {
      x: inv.a * clientX + inv.c * clientY + inv.e,
      y: inv.b * clientX + inv.d * clientY + inv.f,
    };
  }

  const mapped = mapRectPointWithMeet(
    clientX,
    clientY,
    svg.getBoundingClientRect(),
    viewBoxW,
    viewBoxH,
  );
  return { x: mapped.x, y: mapped.y };
}

export function clientDeltaToSvgDelta(
  svg: SVGSVGElement,
  dxPx: number,
  dyPx: number,
  viewBoxW: number,
  viewBoxH: number,
): { dx: number; dy: number } {
  const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
  if (ctm && ctm.a !== 0 && ctm.d !== 0) {
    return {
      dx: dxPx / ctm.a,
      dy: dyPx / ctm.d,
    };
  }

  const rect = svg.getBoundingClientRect();
  const safeW = Math.max(1e-6, viewBoxW);
  const safeH = Math.max(1e-6, viewBoxH);
  const scale =
    rect.width > 0 && rect.height > 0
      ? Math.min(rect.width / safeW, rect.height / safeH)
      : 1;
  return {
    dx: dxPx / scale,
    dy: dyPx / scale,
  };
}
