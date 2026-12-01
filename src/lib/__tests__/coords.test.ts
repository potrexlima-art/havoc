import { describe, expect, it } from 'vitest';
import {
  detectUtmZone,
  haversineDistanceM,
  latLngToUtm,
  utmDistanceM,
  utmToLatLng,
} from '../coords';

describe('coords (SIRGAS 2000 UTM & WGS84)', () => {
  it('converts Belo Horizonte WGS84 to SIRGAS 2000 UTM 23S and back accurately', () => {
    const lat = -19.9227;
    const lng = -43.9451;
    expect(detectUtmZone(lng)).toBe(23);

    const utm = latLngToUtm(lat, lng);
    expect(utm.zone).toBe(23);
    expect(utm.hemisphere).toBe('S');
    expect(utm.epsg).toBe('EPSG:31983');
    expect(utm.easting).toBeGreaterThan(600000);
    expect(utm.northing).toBeGreaterThan(7700000);

    const back = utmToLatLng(utm.easting, utm.northing, utm.zone, utm.hemisphere);
    expect(Math.abs(back.lat - lat)).toBeLessThan(1e-5);
    expect(Math.abs(back.lng - lng)).toBeLessThan(1e-5);
  });

  it('computes consistent planar UTM and geodetic Haversine distances', () => {
    const a = { lat: -19.9227, lng: -43.9451 };
    const b = { lat: -19.9224, lng: -43.9448 };
    const utmA = latLngToUtm(a.lat, a.lng, 23);
    const utmB = latLngToUtm(b.lat, b.lng, 23);

    const dGeo = haversineDistanceM(a, b);
    const dUtm = utmDistanceM(utmA, utmB);
    expect(Math.abs(dGeo - dUtm)).toBeLessThan(0.5);
    expect(dUtm).toBeGreaterThan(40);
    expect(dUtm).toBeLessThan(50);
  });
});
