import { describe, expect, it } from 'vitest';
import {
  azimuthToBearing,
  calculateFromBearings,
  calculateThreePointGeometry,
} from '../topography';

describe('topography (3-point angles, bearings & ND 3.2)', () => {
  it('calculates a 90° right deflection at vertex B and recommends anchoring/guy wire', () => {
    // A is South of B (A->B goes North Az=0°), C is East of B (B->C goes East Az=90°)
    const res = calculateThreePointGeometry(
      { easting: 1000, northing: 1000 },
      { easting: 1000, northing: 1040 },
      { easting: 1035, northing: 1040 },
    );

    expect(res.distanceAB).toBe(40);
    expect(res.distanceBC).toBe(35);
    expect(res.azimuthAB).toBe(0);
    expect(res.azimuthBC).toBe(90);
    expect(res.deflectionDeg).toBe(90);
    expect(res.deflectionDirection).toBe('DIREITA');
    expect(res.internalAngleDeg).toBe(90);
    expect(res.externalAngleDeg).toBe(270);
    expect(res.nd32Recommendation.guyWireRequired).toBe(true);
    expect(res.nd32Recommendation.suggestedStructureMt).toContain('N4');
  });

  it('detects aligned tangent network and recommends N1/SI-1 without guy wire', () => {
    const res = calculateFromBearings(45, 46, 32, 34);
    expect(res.deflectionDeg).toBe(1);
    expect(res.nd32Recommendation.guyWireRequired).toBe(false);
    expect(res.nd32Recommendation.suggestedStructureMt).toContain('N1');
  });

  it('formats bearing quadrants properly', () => {
    expect(azimuthToBearing(45)).toContain('NE');
    expect(azimuthToBearing(135)).toContain('SE');
    expect(azimuthToBearing(225)).toContain('SW');
    expect(azimuthToBearing(315)).toContain('NW');
  });
});
