import { describe, expect, it } from 'vitest';
import {
  buildSimulatedGgaSentence,
  parseNmeaSentence,
  verifyNmeaChecksum,
} from '../nmea';

describe('nmea (GNSS/RTK NMEA-0183 parser)', () => {
  it('builds and parses RTK Fixed GNGGA sentence with valid XOR checksum', () => {
    const sentence = buildSimulatedGgaSentence(-19.9227, -43.9451, 873.5, true);
    expect(verifyNmeaChecksum(sentence)).toBe(true);

    const parsed = parseNmeaSentence(sentence);
    expect(parsed).not.toBeNull();
    expect(parsed?.validChecksum).toBe(true);
    expect(parsed?.fixQuality).toBe('RTK_FIXED');
    expect(parsed?.altitudeM).toBeCloseTo(873.5, 1);
    expect(parsed?.lat).toBeCloseTo(-19.9227, 4);
    expect(parsed?.lng).toBeCloseTo(-43.9451, 4);
    expect(parsed?.accuracyM).toBeLessThan(0.05);
  });

  it('rejects sentences with corrupted checksum', () => {
    const sentence = buildSimulatedGgaSentence(-19.9227, -43.9451, 873.5, true);
    const corrupted = sentence.slice(0, -2) + '00';
    expect(verifyNmeaChecksum(corrupted)).toBe(false);
    const parsed = parseNmeaSentence(corrupted);
    expect(parsed?.validChecksum).toBe(false);
  });
});
