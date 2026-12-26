import { describe, expect, it } from 'vitest';
import {
  boxesOverlap,
  computePoleLabelLayouts,
  computePruningLabelLayouts,
  computeSatelliteTileGrid,
  computeSpanLabelLayouts,
  findNearestAffectedAnchor,
  isUtmBoundsContained,
  parseOverpassToUtm,
} from '../croquiGeo';

describe('croquiGeo (satellite UTM alignment, Overpass CAD & anti-overlap)', () => {
  it('computes Esri satellite tiles aligned to SIRGAS 2000 UTM bounds', () => {
    const bounds = {
      minE: 610300,
      maxE: 610480,
      minN: 7796450,
      maxN: 7796620,
    };
    const tiles = computeSatelliteTileGrid(bounds, 23, 'S', 710);
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.length).toBeLessThanOrEqual(30);
    for (const t of tiles) {
      expect(t.url).toContain('World_Imagery/MapServer/tile/');
      expect(t.seEasting).toBeGreaterThan(t.nwEasting);
      expect(t.nwNorthing).toBeGreaterThan(t.seNorthing);
    }
  });

  it('parses Overpass highway and building ways into UTM CAD coordinates', () => {
    const cad = parseOverpassToUtm(
      {
        elements: [
          {
            type: 'way',
            id: 101,
            tags: { highway: 'residential', name: 'Rua da Bahia' },
            geometry: [
              { lat: -19.9227, lon: -43.9451 },
              { lat: -19.9222, lon: -43.9445 },
            ],
          },
          {
            type: 'way',
            id: 202,
            tags: { building: 'yes' },
            geometry: [
              { lat: -19.9228, lon: -43.9452 },
              { lat: -19.9228, lon: -43.945 },
              { lat: -19.9226, lon: -43.945 },
              { lat: -19.9226, lon: -43.9452 },
            ],
          },
        ],
      },
      23,
    );

    expect(cad.source).toBe('OVERPASS');
    expect(cad.roads).toHaveLength(1);
    expect(cad.roads[0].name).toBe('Rua da Bahia');
    expect(cad.roads[0].points[0].easting).toBeGreaterThan(600000);
    expect(cad.buildings).toHaveLength(1);
    expect(cad.buildings[0].points).toHaveLength(4);
  });

  it('places pole and span labels without overlapping adjacent poles', () => {
    const poles = [
      { id: 'p1', x: 220, y: 240, labelWidth: 82, labelHeight: 25 },
      { id: 'p2', x: 248, y: 245, labelWidth: 82, labelHeight: 25 },
      { id: 'p3', x: 380, y: 245, labelWidth: 82, labelHeight: 25 },
    ];
    const spans = [
      { id: 's1', x1: 220, y1: 240, x2: 248, y2: 245, labelWidth: 74, labelHeight: 14 },
      { id: 's2', x1: 248, y1: 245, x2: 380, y2: 245, labelWidth: 74, labelHeight: 14 },
    ];

    const poleLayouts = computePoleLabelLayouts(poles, spans, 710, 580);
    const l1 = poleLayouts.get('p1')!;
    const l2 = poleLayouts.get('p2')!;
    expect(l1).toBeDefined();
    expect(l2).toBeDefined();
    expect(boxesOverlap(l1.box, l2.box, 0)).toBe(false);

    const spanLayouts = computeSpanLabelLayouts(spans, poleLayouts, 710, 580);
    expect(spanLayouts.get('s1')).toBeDefined();
    expect(spanLayouts.get('s2')).toBeDefined();
    expect(
      boxesOverlap(spanLayouts.get('s1')!.box, spanLayouts.get('s2')!.box, 0),
    ).toBe(false);
  });

  it('finds nearest affected span/pole anchor and places pruning labels without overlap', () => {
    const poles = [
      { id: 'p1', x: 200, y: 200, labelWidth: 82, labelHeight: 25 },
      { id: 'p2', x: 350, y: 200, labelWidth: 82, labelHeight: 25 },
    ];
    const spans = [
      { id: 's1', x1: 200, y1: 200, x2: 350, y2: 200, labelWidth: 74, labelHeight: 14 },
    ];
    const prunings = [
      { id: 'pd1', x: 275, y: 222, labelWidth: 122, labelHeight: 21 },
    ];

    const anchor = findNearestAffectedAnchor(prunings[0], poles, spans, 180);
    expect(anchor).not.toBeNull();
    expect(anchor!.targetX).toBeCloseTo(275, 1);
    expect(anchor!.targetY).toBeCloseTo(200, 1);

    const poleLayouts = computePoleLabelLayouts(poles, spans, 710, 580);
    const spanLayouts = computeSpanLabelLayouts(spans, poleLayouts, 710, 580);
    const pruningLayouts = computePruningLabelLayouts(
      prunings,
      poleLayouts,
      spanLayouts,
      poles,
      710,
      580,
    );

    const pdBox = pruningLayouts.get('pd1')!.box;
    expect(boxesOverlap(pdBox, poleLayouts.get('p1')!.box, 0)).toBe(false);
    expect(boxesOverlap(pdBox, spanLayouts.get('s1')!.box, 0)).toBe(false);
  });

  it('expands satellite tile buffer without reducing zoom level and checks containment', () => {
    const bounds = {
      minE: 610300,
      maxE: 610420,
      minN: 7796450,
      maxN: 7796570,
    };
    const tight = computeSatelliteTileGrid(bounds, 23, 'S', 710, 'ESRI', 0);
    const buffered = computeSatelliteTileGrid(bounds, 23, 'S', 710, 'ESRI', 1);
    expect(buffered.length).toBeGreaterThan(tight.length);
    expect(buffered[0].z).toBe(tight[0].z);

    expect(
      isUtmBoundsContained(
        { minE: 610310, maxE: 610410, minN: 7796460, maxN: 7796560 },
        bounds,
      ),
    ).toBe(true);
    expect(
      isUtmBoundsContained(
        { minE: 610290, maxE: 610410, minN: 7796460, maxN: 7796560 },
        bounds,
      ),
    ).toBe(false);
  });
});
