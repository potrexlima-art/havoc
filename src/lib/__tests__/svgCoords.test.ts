import { describe, expect, it } from 'vitest';
import {
  clientDeltaToSvgDelta,
  clientPointToSvgCoords,
  mapRectPointWithMeet,
} from '../svgCoords';

describe('svgCoords (Exact screen <-> SVG viewBox mapping with preserveAspectRatio meet)', () => {
  it('maps clicks inside a wide container with horizontal letterboxing accurately', () => {
    // viewBox = 980 x 680; container = 1200 x 600 at (100, 50)
    // scale = min(1200/980, 600/680) = 600/680
    const scale = 600 / 680;
    const renderedW = 980 * scale;
    const offsetX = (1200 - renderedW) / 2;
    const rect = { left: 100, top: 50, width: 1200, height: 600 };

    const leftEdge = mapRectPointWithMeet(100 + offsetX, 50, rect, 980, 680);
    expect(leftEdge.x).toBeCloseTo(0, 6);
    expect(leftEdge.y).toBeCloseTo(0, 6);

    const rightEdge = mapRectPointWithMeet(
      100 + offsetX + renderedW,
      50 + 600,
      rect,
      980,
      680,
    );
    expect(rightEdge.x).toBeCloseTo(980, 6);
    expect(rightEdge.y).toBeCloseTo(680, 6);
  });

  it('maps clicks inside a tall container with vertical letterboxing accurately', () => {
    // viewBox = 980 x 680; container = 490 x 800 at (0, 0)
    // scale = 0.5 -> renderedH = 340 -> offsetY = 230
    const rect = { left: 0, top: 0, width: 490, height: 800 };

    const topLeft = mapRectPointWithMeet(0, 230, rect, 980, 680);
    expect(topLeft.x).toBeCloseTo(0, 6);
    expect(topLeft.y).toBeCloseTo(0, 6);

    const bottomRight = mapRectPointWithMeet(490, 230 + 340, rect, 980, 680);
    expect(bottomRight.x).toBeCloseTo(980, 6);
    expect(bottomRight.y).toBeCloseTo(680, 6);
  });

  it('uses svg.getScreenCTM().inverse() when available and falls back cleanly when null', () => {
    const scale = 2;
    const mockSvgWithCtm = {
      getScreenCTM: () => ({
        a: scale,
        b: 0,
        c: 0,
        d: scale,
        e: 150,
        f: 40,
        inverse: () => ({
          a: 1 / scale,
          b: 0,
          c: 0,
          d: 1 / scale,
          e: -150 / scale,
          f: -40 / scale,
        }),
      }),
      createSVGPoint: () => {
        const pt = {
          x: 0,
          y: 0,
          matrixTransform(m: { a: number; c: number; e: number; b: number; d: number; f: number }) {
            return {
              x: m.a * pt.x + m.c * pt.y + m.e,
              y: m.b * pt.x + m.d * pt.y + m.f,
            };
          },
        };
        return pt;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    } as unknown as SVGSVGElement;

    const pt = clientPointToSvgCoords(mockSvgWithCtm, 350, 240, 920, 650);
    expect(pt.x).toBeCloseTo(100, 6);
    expect(pt.y).toBeCloseTo(100, 6);

    const delta = clientDeltaToSvgDelta(mockSvgWithCtm, 40, -20, 920, 650);
    expect(delta.dx).toBeCloseTo(20, 6);
    expect(delta.dy).toBeCloseTo(-10, 6);

    const mockSvgFallback = {
      getScreenCTM: () => null,
      getBoundingClientRect: () => ({
        left: 20,
        top: 10,
        width: 1120,
        height: 650,
      }),
    } as unknown as SVGSVGElement;

    // For 920x650 in 1120x650: scale = 1, offsetX = 100
    const ptFallback = clientPointToSvgCoords(mockSvgFallback, 120 + 230, 10 + 150, 920, 650);
    expect(ptFallback.x).toBeCloseTo(230, 6);
    expect(ptFallback.y).toBeCloseTo(150, 6);

    const deltaFallback = clientDeltaToSvgDelta(mockSvgFallback, 45, 30, 920, 650);
    expect(deltaFallback.dx).toBeCloseTo(45, 6);
    expect(deltaFallback.dy).toBeCloseTo(30, 6);
  });
});
