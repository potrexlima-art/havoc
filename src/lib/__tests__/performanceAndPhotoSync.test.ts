import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  expandBounds,
  isPointInBounds,
  isSegmentInBounds,
  type UtmBounds,
} from '../croquiViewport';
import {
  beginAppInteraction,
  endAppInteraction,
  isAppInteracting,
  POST_INTERACTION_DEBOUNCE_MS,
  resetAppInteractionForTest,
  runOrDeferAfterInteraction,
} from '../interactionGuard';
import { stripPhotosFromSyncPackage, buildHavocPackageObject } from '../havocPackage';
import { enqueuePhotoProcessing } from '../nativeCameraService';
import type { Project } from '../../types/models';

describe('Viewport culling helpers', () => {
  const bounds: UtmBounds = { minE: 100, maxE: 200, minN: 1000, maxN: 1200 };

  it('expands bounds by 15% on each side', () => {
    const expanded = expandBounds(bounds, 0.15);
    expect(expanded.minE).toBeCloseTo(85, 5);
    expect(expanded.maxE).toBeCloseTo(215, 5);
    expect(expanded.minN).toBeCloseTo(970, 5);
    expect(expanded.maxN).toBeCloseTo(1230, 5);
  });

  it('checks point and segment inclusion accurately', () => {
    expect(isPointInBounds(150, 1100, bounds)).toBe(true);
    expect(isPointInBounds(50, 1100, bounds)).toBe(false);
    expect(isSegmentInBounds(50, 1100, 250, 1100, bounds)).toBe(true);
    expect(isSegmentInBounds(10, 900, 50, 950, bounds)).toBe(false);
  });
});

describe('interactionGuard auto-save/sync pause & 400ms debounce', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetAppInteractionForTest();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetAppInteractionForTest();
  });

  it('blocks deferred tasks while interacting and runs them 400ms after interaction ends', () => {
    const fn = vi.fn();
    beginAppInteraction();
    expect(isAppInteracting()).toBe(true);

    runOrDeferAfterInteraction('save', fn);
    vi.advanceTimersByTime(1000);
    expect(fn).not.toHaveBeenCalled();

    endAppInteraction();
    expect(isAppInteracting()).toBe(false);

    vi.advanceTimersByTime(POST_INTERACTION_DEBOUNCE_MS - 1);
    expect(fn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('stripPhotosFromSyncPackage & sequential photo queue', () => {
  it('removes all Base64/DataUrl strings from syncState while keeping photoIds and UTM metadata', () => {
    const project: Project = {
      id: 'proj-1',
      name: 'Teste Sync',
      municipality: 'BH',
      concessionaire: 'CEMIG-D',
      datum: 'SIRGAS 2000',
      utmZone: 23,
      utmHemisphere: 'S',
      centerLat: -19.9,
      centerLng: -43.9,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const pkg = buildHavocPackageObject(project, {
      points: [
        {
          id: 'pt-1',
          projectId: 'proj-1',
          code: 'PT-001',
          sequenceNumber: 1,
          notes: '',
          status: 'IMPLANTAR',
          poleType: 'CIRCULAR',
          lat: -19.9,
          lng: -43.9,
          easting: 600123,
          northing: 7798456,
          utmZone: 23,
          utmHemisphere: 'S',
          elevation: 850,
          elevationSource: 'GNSS',
          accuracyM: 2,
          fixQuality: 'GNSS',
          poleHeightM: 11,
          poleLoadDaN: 300,
          structureMt: 'N1',
          structureBt: 'SI',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      spans: [],
      fences: [],
      annotations: [],
      photos: [
        {
          id: 'ph-1',
          projectId: 'proj-1',
          pointId: 'pt-1',
          dataUrl: 'data:image/jpeg;base64,HUGE_BASE64_STRING',
          thumbnailDataUrl: 'data:image/jpeg;base64,SMALL_THUMB',
          watermark: {
            projectName: 'Teste Sync',
            pointCode: 'PT-001',
            status: 'IMPLANTAR',
            lat: -19.9,
            lng: -43.9,
            easting: 600123,
            northing: 7798456,
            utmZone: 23,
            utmHemisphere: 'S',
            elevation: 850,
            elevationSource: 'GNSS',
            accuracyM: 2,
            azimuthDeg: 0,
            capturedAt: '2026-01-01T00:00:00Z',
            notes: '',
          },
          caption: 'Base',
          createdAt: '2026-01-01T00:00:00Z',
        },
      ],
      tracks: [],
      prunings: [],
      serviceDrops: [],
      clearances: [],
      chatMessages: [],
      manualSketches: [],
      vectorDrawings: [],
      technicalSections: [],
      highwayOccupations: [],
      transmissionCrossings: [],
      cemigBlocks: [],
    });

    const light = stripPhotosFromSyncPackage(pkg);
    const json = JSON.stringify(light);
    expect(json).not.toContain('HUGE_BASE64_STRING');
    expect(json).not.toContain('SMALL_THUMB');
    expect(light.data.photos[0].dataUrl).toBe('');
    expect(light.syncState?.lightweight).toBe(true);
    expect(light.syncState?.points[0].photoIds).toEqual(['ph-1']);
    expect(light.syncState?.points[0].utmX).toBe(600123);
    expect(light.syncState?.points[0].utmY).toBe(7798456);
  });

  it('processes queued photo tasks strictly sequentially one at a time', async () => {
    const order: string[] = [];
    const p1 = enqueuePhotoProcessing(async () => {
      order.push('start-1');
      await new Promise((r) => setTimeout(r, 15));
      order.push('end-1');
    });
    const p2 = enqueuePhotoProcessing(async () => {
      order.push('start-2');
      await new Promise((r) => setTimeout(r, 5));
      order.push('end-2');
    });
    await Promise.all([p1, p2]);
    expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2']);
  });
});
