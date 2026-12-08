import { describe, expect, it } from 'vitest';
import {
  canvasDeltaToWorldOffset,
  canvasToWorld,
  createCroquiViewport,
  resolveAnchoredLabelCanvasPos,
  resolveLabelWorldOffset,
  worldToCanvas,
} from '../croquiViewport';
import { computeAutoOrganizedLabelOffsets } from '../croquiCadTools';
import { generateDxfString } from '../exporters/dxfExporter';
import type { ExportBundle } from '../exporters/types';
import type { Project, SurveyPoint } from '../../types/models';

const BASE_EXTENT = {
  minE: 583800,
  maxE: 584050,
  minN: 7791850,
  maxN: 7792050,
};

describe('croquiViewport (Unified worldToCanvas & Zoom/Pan-Invariant World Offsets)', () => {
  it('keeps label world position strictly invariant across zoom, pan, and 1:1.000 sheet export viewports', () => {
    const poleE = 583900;
    const poleN = 7791940;
    const worldOffsetX = 12.5; // +12.5 m East
    const worldOffsetY = -8.0; // -8.0 m South

    const vpZoom1 = createCroquiViewport({
      baseExtent: BASE_EXTENT,
      zoom: 1,
      panDE: 0,
      panDN: 0,
      drawW: 715,
      drawH: 650,
      pad: 68,
      utmZone: 23,
      utmHemisphere: 'S',
    });

    const vpZoom3Pan = createCroquiViewport({
      baseExtent: BASE_EXTENT,
      zoom: 3.2,
      panDE: 45,
      panDN: -30,
      drawW: 715,
      drawH: 650,
      pad: 68,
      utmZone: 23,
      utmHemisphere: 'S',
    });

    const vpSheet1000 = createCroquiViewport({
      baseExtent: BASE_EXTENT,
      zoom: 1,
      panDE: 0,
      panDN: 0,
      drawW: 715,
      drawH: 650,
      pad: 68,
      utmZone: 23,
      utmHemisphere: 'S',
      exportSheetOverride: {
        index: 1,
        totalSheets: 1,
        sheetCode: '01/01',
        format: 'A4',
        orientation: 'LANDSCAPE',
        scaleDenom: 1000,
        minE: 583765.5,
        maxE: 584034.5,
        minN: 7791864,
        maxN: 7792016,
        centerE: 583900,
        centerN: 7791940,
        usableW_mm: 269,
        usableH_mm: 152,
        groundW_m: 269,
        groundH_m: 152,
        overlapM_x: 26.9,
        overlapM_y: 15.2,
      },
    });

    for (const vp of [vpZoom1, vpZoom3Pan, vpSheet1000]) {
      const resolved = resolveAnchoredLabelCanvasPos(
        poleE,
        poleN,
        13,
        -12,
        { worldOffsetX, worldOffsetY },
        vp,
      );
      const expected = worldToCanvas(poleE + worldOffsetX, poleN + worldOffsetY, vp);
      expect(resolved.x).toBeCloseTo(expected.x, 6);
      expect(resolved.y).toBeCloseTo(expected.y, 6);

      // Inverse projection back to UTM must match exact world coordinate regardless of zoom/pan
      const backToWorld = canvasToWorld(resolved.x, resolved.y, vp);
      expect(backToWorld.easting).toBeCloseTo(poleE + worldOffsetX, 2);
      expect(backToWorld.northing).toBeCloseTo(poleN + worldOffsetY, 2);
    }

    // Visual canvas separation scales proportionally with viewport.scalePxPerM
    const r1 = resolveAnchoredLabelCanvasPos(
      poleE,
      poleN,
      13,
      -12,
      { worldOffsetX, worldOffsetY },
      vpZoom1,
    );
    const r3 = resolveAnchoredLabelCanvasPos(
      poleE,
      poleN,
      13,
      -12,
      { worldOffsetX, worldOffsetY },
      vpZoom3Pan,
    );
    expect(r3.dx / r1.dx).toBeCloseTo(vpZoom3Pan.scalePxPerM / vpZoom1.scalePxPerM, 3);
    expect(r3.dy / r1.dy).toBeCloseTo(vpZoom3Pan.scalePxPerM / vpZoom1.scalePxPerM, 3);
  });

  it('converts screen/SVG drag delta at any zoom directly into invariant world meters', () => {
    const vpZoom25 = createCroquiViewport({
      baseExtent: BASE_EXTENT,
      zoom: 2.5,
      panDE: -20,
      panDN: 15,
      drawW: 715,
      drawH: 650,
      pad: 68,
      utmZone: 23,
      utmHemisphere: 'S',
    });

    const dxSvg = 60;
    const dySvg = -45;
    const { worldOffsetX, worldOffsetY } = canvasDeltaToWorldOffset(
      dxSvg,
      dySvg,
      vpZoom25,
    );
    const resolved = resolveAnchoredLabelCanvasPos(
      583900,
      7791940,
      0,
      0,
      { worldOffsetX, worldOffsetY },
      vpZoom25,
    );
    expect(Math.abs(resolved.dx - dxSvg)).toBeLessThan(1.0);
    expect(Math.abs(resolved.dy - dySvg)).toBeLessThan(1.0);
  });

  it('exports exact worldX + worldOffsetX and worldY + worldOffsetY into .DXF', () => {
    const pt: SurveyPoint = {
      id: 'pt-w1',
      projectId: 'p-w',
      code: 'PT-001',
      sequenceNumber: 1,
      lat: -19.92,
      lng: -43.94,
      easting: 583900,
      northing: 7791940,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 800,
      elevationSource: 'MDE',
      accuracyM: 0.02,
      fixQuality: 'RTK_FIXED',
      status: 'EXISTENTE',
      poleType: 'CIRCULAR',
      poleHeightM: 11,
      poleLoadDaN: 300,
      roadAxisOffsetM: 1.5,
      notes: '',
      createdAt: '2026-12-03T10:00:00Z',
      updatedAt: '2026-12-03T10:00:00Z',
    };

    const project: Project = {
      id: 'p-w',
      name: 'Teste World Offset',
      concessionaire: 'CEMIG-D',
      municipality: 'Betim - MG',
      responsibleEngineer: 'Eng. Topografia',
      crea: 'CREA-MG 12345',
      datum: 'SIRGAS 2000',
      utmZone: 23,
      utmHemisphere: 'S',
      centerLat: -19.92,
      centerLng: -43.94,
      croquiSettings: {
        basemapMode: 'CAD_CLEAN',
        satOpacity: 0.8,
        showGrid: true,
        showPrunings: true,
        showClearances: true,
        labelOffsets: {
          'pole:pt-w1': { worldOffsetX: 15.25, worldOffsetY: 7.5 },
          'curb:pt-w1': { worldOffsetX: 9.0, worldOffsetY: -6.25 },
        },
      },
      createdAt: '2026-12-03T10:00:00Z',
      updatedAt: '2026-12-03T10:00:00Z',
    };

    const bundle: ExportBundle = {
      project,
      points: [pt],
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
    };

    const dxf = generateDxfString(bundle);
    expect(dxf).not.toContain('NaN');
    // 583900 + 15.25 = 583915.250; 7791940 + 7.5 = 7791947.500
    expect(dxf).toContain('583915.250');
    expect(dxf).toContain('7791947.500');
    // 583900 + 9.0 = 583909.000; 7791940 - 6.25 = 7791933.750
    expect(dxf).toContain('583909.000');
    expect(dxf).toContain('7791933.750');
  });

  it('locks manualOffsetUtmX/Y with isManuallyPositioned=true even near (0,0) and blocks auto-organize overwrite', () => {
    const locked = resolveLabelWorldOffset({
      manualOffsetUtmX: 0.01,
      manualOffsetUtmY: -0.01,
      isManuallyPositioned: true,
    });
    expect(locked.hasCustomOffset).toBe(true);
    expect(locked.isManuallyPositioned).toBe(true);
    expect(locked.worldOffsetX).toBeCloseTo(0.01, 4);
    expect(locked.worldOffsetY).toBeCloseTo(-0.01, 4);

    const pt: SurveyPoint = {
      id: 'pt-lock',
      projectId: 'p-lock',
      code: 'PT-001',
      sequenceNumber: 1,
      lat: -19.92,
      lng: -43.94,
      easting: 583900,
      northing: 7791940,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 800,
      elevationSource: 'MDE',
      accuracyM: 0.02,
      fixQuality: 'RTK_FIXED',
      status: 'EXISTENTE',
      poleType: 'CIRCULAR',
      poleHeightM: 11,
      poleLoadDaN: 300,
      notes: '',
      createdAt: '2026-12-07T10:00:00Z',
      updatedAt: '2026-12-07T10:00:00Z',
    };
    const existing = {
      'pole:pt-lock': {
        manualOffsetUtmX: 18.5,
        manualOffsetUtmY: -9.2,
        worldOffsetX: 18.5,
        worldOffsetY: -9.2,
        isManuallyPositioned: true,
      },
      'pruning:pd-1': {
        manualOffsetUtmX: -12.0,
        manualOffsetUtmY: 7.5,
        worldOffsetX: -12.0,
        worldOffsetY: 7.5,
        isManuallyPositioned: true,
      },
    };
    const next = computeAutoOrganizedLabelOffsets([pt], [], [], 6.5, existing);
    expect(next['pole:pt-lock'].manualOffsetUtmX).toBe(18.5);
    expect(next['pole:pt-lock'].manualOffsetUtmY).toBe(-9.2);
    expect(next['pole:pt-lock'].isManuallyPositioned).toBe(true);
    expect(next['pruning:pd-1'].manualOffsetUtmX).toBe(-12.0);
    expect(next['pruning:pd-1'].isManuallyPositioned).toBe(true);
  });
});
