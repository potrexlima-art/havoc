import { describe, expect, it } from 'vitest';
import {
  createSyntheticMgDem,
  generateContours,
  parseHgtBuffer,
  parseHgtOriginFromFilename,
  sampleElevation,
} from '../dem';

describe('dem (HGT parser, bilinear Z sampling & contours)', () => {
  it('parses SRTM HGT filename origin and binary big-endian elevation matrix', () => {
    const origin = parseHgtOriginFromFilename('S20W044.hgt');
    expect(origin).toEqual({ minLat: -20, minLng: -44 });

    const dim = 1201;
    const buf = new ArrayBuffer(dim * dim * 2);
    const view = new DataView(buf);
    for (let i = 0; i < dim * dim; i++) {
      view.setInt16(i * 2, 850 + (i % 10), false);
    }

    const grid = parseHgtBuffer(buf, 'S20W044.hgt');
    expect(grid.width).toBe(1201);
    expect(grid.minLat).toBe(-20);
    expect(grid.maxLat).toBe(-19);
    expect(grid.minLng).toBe(-44);
    expect(grid.maxLng).toBe(-43);

    const z = sampleElevation(grid, -19.5, -43.5);
    expect(z).not.toBeNull();
    expect(z!).toBeGreaterThanOrEqual(850);
    expect(z!).toBeLessThanOrEqual(860);
  });

  it('generates contour lines from synthetic Minas Gerais DEM', () => {
    const dem = createSyntheticMgDem(-19.9227, -43.9451);
    const zCenter = sampleElevation(dem, -19.9227, -43.9451);
    expect(zCenter).not.toBeNull();
    expect(zCenter!).toBeGreaterThan(800);

    const contours = generateContours(dem, 10);
    expect(contours.length).toBeGreaterThan(20);
  });
});
