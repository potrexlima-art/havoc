import { describe, expect, it } from 'vitest';
import {
  CROQUI_BASE_HEIGHT,
  CROQUI_BASE_WIDTH,
  CROQUI_MAX_ASPECT,
  CROQUI_MIN_ASPECT,
  computeCroquiResponsiveBoardSize,
} from '../croquiResponsiveLayout';

describe('croquiResponsiveLayout (Enquadramento em Retrato e Paisagem)', () => {
  it('expande a altura no modo retrato mantendo largura base 920 e proporção real do container', () => {
    const size = computeCroquiResponsiveBoardSize(400, 700, false);
    expect(size.width).toBe(CROQUI_BASE_WIDTH);
    expect(size.height).toBeGreaterThan(CROQUI_BASE_HEIGHT);
    expect(size.width / size.height).toBeCloseTo(400 / 700, 2);
  });

  it('expande a largura no modo paisagem mantendo altura base 650 e proporção real do container', () => {
    const size = computeCroquiResponsiveBoardSize(1280, 560, false);
    expect(size.height).toBe(CROQUI_BASE_HEIGHT);
    expect(size.width).toBeGreaterThan(CROQUI_BASE_WIDTH);
    expect(size.width / size.height).toBeCloseTo(1280 / 560, 2);
  });

  it('mantém exatamente 920x650 durante exportação', () => {
    expect(computeCroquiResponsiveBoardSize(400, 700, true)).toEqual({
      width: CROQUI_BASE_WIDTH,
      height: CROQUI_BASE_HEIGHT,
    });
    expect(computeCroquiResponsiveBoardSize(1600, 600, true)).toEqual({
      width: CROQUI_BASE_WIDTH,
      height: CROQUI_BASE_HEIGHT,
    });
  });

  it('trata dimensões zeradas ou extremas com fallback seguro e clamp sem NaN', () => {
    expect(computeCroquiResponsiveBoardSize(0, 0, false)).toEqual({
      width: CROQUI_BASE_WIDTH,
      height: CROQUI_BASE_HEIGHT,
    });
    expect(computeCroquiResponsiveBoardSize(-100, 500, false)).toEqual({
      width: CROQUI_BASE_WIDTH,
      height: CROQUI_BASE_HEIGHT,
    });

    const veryTall = computeCroquiResponsiveBoardSize(100, 1000, false);
    expect(veryTall.width).toBe(CROQUI_BASE_WIDTH);
    expect(veryTall.height).toBe(Math.round(CROQUI_BASE_WIDTH / CROQUI_MIN_ASPECT));

    const veryWide = computeCroquiResponsiveBoardSize(4000, 500, false);
    expect(veryWide.height).toBe(CROQUI_BASE_HEIGHT);
    expect(veryWide.width).toBe(Math.round(CROQUI_BASE_HEIGHT * CROQUI_MAX_ASPECT));
  });
});
