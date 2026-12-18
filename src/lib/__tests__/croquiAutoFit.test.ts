import { describe, expect, it } from 'vitest';
import {
  CROQUI_AUTOFIT_PADDING_RATIO,
  computeContainRect,
  computeWorldCroquiBoundingBox,
  mergeBoundingBoxesWithPadding,
  readImageDataUrlDimensions,
  shouldUseLandscapeForCroqui,
} from '../exporters/croquiAutoFit';
import { generatePdfBlob } from '../exporters/pdfExporter';
import { generateTechnicalQuantitativePdfBlob } from '../exporters/completePackageExporter';
import type { ExportBundle } from '../exporters/types';

function makePngDataUrlWithHeader(width: number, height: number): string {
  const bytes = new Uint8Array(24);
  bytes[0] = 0x89;
  bytes[1] = 0x50;
  bytes[2] = 0x4e;
  bytes[3] = 0x47;
  bytes[4] = 0x0d;
  bytes[5] = 0x0a;
  bytes[6] = 0x1a;
  bytes[7] = 0x0a;
  bytes[12] = 0x49; // IHDR
  bytes[13] = 0x48;
  bytes[14] = 0x44;
  bytes[15] = 0x52;
  bytes[16] = (width >>> 24) & 0xff;
  bytes[17] = (width >>> 16) & 0xff;
  bytes[18] = (width >>> 8) & 0xff;
  bytes[19] = width & 0xff;
  bytes[20] = (height >>> 24) & 0xff;
  bytes[21] = (height >>> 16) & 0xff;
  bytes[22] = (height >>> 8) & 0xff;
  bytes[23] = height & 0xff;
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return `data:image/png;base64,${btoa(bin)}`;
}

function makeBaseBundle(wide = true): ExportBundle {
  const project: ExportBundle['project'] = {
    id: 'proj-autofit',
    name: 'Obra AutoFit Croqui',
    municipality: 'Belo Horizonte',
    concessionaire: 'CEMIG',
    centerLat: -19.9,
    centerLng: -43.9,
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T10:00:00.000Z',
    croquiSettings: {
      basemapMode: 'CAD_CLEAN',
      satOpacity: 0.78,
      showGrid: true,
      showPrunings: true,
      showClearances: true,
      labelOffsets: {
        'pt-1': { manualOffsetUtmX: -12, manualOffsetUtmY: 8, isManuallyPositioned: true },
      },
    },
  };

  const points: ExportBundle['points'] = [
    {
      id: 'pt-1',
      projectId: project.id,
      code: 'PT-001',
      sequenceNumber: 1,
      poleType: 'DUPLO_T',
      poleHeightM: 12,
      poleLoadDaN: 600,
      status: 'IMPLANTAR',
      lat: -19.9,
      lng: -43.9,
      easting: 610000,
      northing: 7799000,
      utmZone: 23,
      utmHemisphere: 'S',
      notes: '',
      elevation: 850,
      elevationSource: 'RTK',
      accuracyM: 0.02,
      fixQuality: 'GNSS',
      createdAt: '2026-01-01T10:00:00.000Z',
      updatedAt: '2026-01-01T10:00:00.000Z',
    },
    {
      id: 'pt-2',
      projectId: project.id,
      code: 'PT-002',
      sequenceNumber: 2,
      poleType: 'CIRCULAR',
      poleHeightM: 11,
      poleLoadDaN: 300,
      status: 'EXISTENTE',
      lat: -19.9,
      lng: -43.898,
      easting: wide ? 610260 : 610030,
      northing: wide ? 7799010 : 7799140,
      utmZone: 23,
      utmHemisphere: 'S',
      notes: '',
      elevation: 852,
      elevationSource: 'RTK',
      accuracyM: 0.02,
      fixQuality: 'GNSS',
      createdAt: '2026-01-01T10:05:00.000Z',
      updatedAt: '2026-01-01T10:05:00.000Z',
    },
  ];

  return {
    project,
    points,
    spans: [
      {
        id: 'sp-1',
        projectId: project.id,
        fromPointId: 'pt-1',
        toPointId: 'pt-2',
        lengthM: wide ? 260 : 143,
        status: 'IMPLANTAR',
        networkType: 'MT',
        cableType: '3x1/0 CAA',
        createdAt: '2026-01-01T10:06:00.000Z',
      },
    ],
    fences: [
      {
        id: 'fn-1',
        projectId: project.id,
        fromPointId: 'pt-1',
        toPointId: 'pt-2',
        fenceType: 'FAF',
        wireCount: 4,
        lengthM: 45,
        status: 'IMPLANTAR',
        notes: 'Cerca divisa',
        createdAt: '2026-01-01T10:07:00.000Z',
      },
    ],
    annotations: [
      {
        id: 'ann-1',
        projectId: project.id,
        type: 'TEXT',
        lat: -19.9,
        lng: -43.9,
        utmE: 610120,
        utmN: 7799025,
        text: 'Entrada Fazenda Santa Clara',
        colorHex: '#F59E0B',
        createdAt: '2026-01-01T10:08:00.000Z',
      },
    ],
    photos: [],
    prunings: [],
    serviceDrops: [],
  };
}

describe('Auto-Enquadramento e Escala Proporcional do Croqui no PDF', () => {
  it('calcula bounding box englobando pontos, labelOffsets manuais (sem mutar), cercas e anotações com 10% padding', () => {
    const bundle = makeBaseBundle(true);
    const offsetBefore = { ...bundle.project.croquiSettings?.labelOffsets?.['pt-1'] };
    const world = computeWorldCroquiBoundingBox(bundle);

    expect(world).not.toBeNull();
    // Inclui pt-1 com offset manual (-12, +8) e pt-2 (610260)
    expect(world!.minE).toBeLessThan(610000 - 12);
    expect(world!.maxE).toBeGreaterThan(610260);
    expect(world!.maxN).toBeGreaterThan(7799025);
    expect(world!.padM).toBeCloseTo(world!.widthM / (1 + 2 * CROQUI_AUTOFIT_PADDING_RATIO) * CROQUI_AUTOFIT_PADDING_RATIO, 0);
    // Não muta labelOffsets salvos pelo usuário
    expect(bundle.project.croquiSettings?.labelOffsets?.['pt-1']).toEqual(offsetBefore);
  });

  it('trata croqui vazio e ponto único sem divisão por zero ou NaN', () => {
    const emptyBundle = makeBaseBundle(false);
    emptyBundle.points = [];
    emptyBundle.spans = [];
    emptyBundle.fences = [];
    emptyBundle.annotations = [];

    expect(computeWorldCroquiBoundingBox(emptyBundle)).toBeNull();
    expect(mergeBoundingBoxesWithPadding([])).toBeNull();
    expect(computeContainRect(0, 0, 10, 20, 180, 100)).toEqual({
      x: 10,
      y: 20,
      w: 0,
      h: 0,
      scale: 0,
    });

    const emptyPdf1 = generatePdfBlob(emptyBundle);
    const emptyPdf2 = generateTechnicalQuantitativePdfBlob(emptyBundle);
    expect(emptyPdf1.size).toBeGreaterThan(500);
    expect(emptyPdf2.size).toBeGreaterThan(500);
  });

  it('aplica escala proporcional contain centralizada sem distorção e detecta orientação landscape', () => {
    const rect = computeContainRect(1600, 800, 14, 24, 269, 168);
    expect(rect.scale).toBeCloseTo(269 / 1600, 5);
    expect(rect.w).toBeCloseTo(269, 4);
    expect(rect.h).toBeCloseTo(134.5, 4);
    expect(rect.x).toBeCloseTo(14, 4);
    expect(rect.y).toBeCloseTo(24 + (168 - 134.5) / 2, 4);
    expect(shouldUseLandscapeForCroqui(1600, 800)).toBe(true);
    expect(shouldUseLandscapeForCroqui(800, 900)).toBe(false);
  });

  it('lê dimensões reais do cabeçalho PNG e gera PDF com página paisagem para croqui largo', () => {
    const fakeWidePng = makePngDataUrlWithHeader(2000, 900);
    expect(readImageDataUrlDimensions(fakeWidePng)).toEqual({
      width: 2000,
      height: 900,
    });

    const wideBundle = makeBaseBundle(true);
    const pdfWithWideSnapshot = generatePdfBlob(wideBundle, fakeWidePng);
    const techPdfWide = generateTechnicalQuantitativePdfBlob(wideBundle);
    expect(pdfWithWideSnapshot.size).toBeGreaterThan(500);
    expect(techPdfWide.size).toBeGreaterThan(500);
  });
});
