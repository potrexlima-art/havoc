import { describe, expect, it, vi } from 'vitest';
import {
  buildPdfQuickExportOptions,
  buildPhotoQuickExportOptions,
  type QuickExportContext,
} from '../quickExportActions';
import type { ExportBundle } from '../exporters/types';

function makeDummyBundle(): ExportBundle {
  const project: ExportBundle['project'] = {
    id: 'p-quick',
    name: 'Obra Atalhos',
    municipality: 'Belo Horizonte - MG',
    concessionaire: 'CEMIG',
    centerLat: -19.9,
    centerLng: -43.9,
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    createdAt: '2026-12-18T10:00:00.000Z',
    updatedAt: '2026-12-18T10:00:00.000Z',
  };

  return {
    project,
    points: [
      {
        id: 'pt-1',
        projectId: project.id,
        code: 'PT-001',
        sequenceNumber: 1,
        poleType: 'CIRCULAR',
        poleHeightM: 11,
        poleLoadDaN: 300,
        status: 'EXISTENTE',
        lat: -19.9,
        lng: -43.9,
        easting: 610000,
        northing: 7799000,
        utmZone: 23,
        utmHemisphere: 'S',
        elevation: 850,
        elevationSource: 'RTK',
        accuracyM: 0.02,
        fixQuality: 'GNSS',
        notes: '',
        createdAt: '2026-12-18T10:00:00.000Z',
        updatedAt: '2026-12-18T10:00:00.000Z',
      },
    ],
    spans: [],
    fences: [
      {
        id: 'fn-1',
        projectId: project.id,
        fromPointId: 'pt-1',
        toPointId: 'pt-1',
        fenceType: 'FAF',
        wireCount: 4,
        lengthM: 20,
        status: 'IMPLANTAR',
        notes: 'Cerca teste',
        createdAt: '2026-12-18T10:00:00.000Z',
        photos: [
          {
            id: 'fph-1',
            dataUrl: 'data:image/jpeg;base64,AA==',
            thumbnailDataUrl: 'data:image/jpeg;base64,AA==',
            caption: 'Foto cerca',
            timestamp: '2026-12-18T10:00:00.000Z',
          },
        ],
      },
    ],
    annotations: [],
    photos: [
      {
        id: 'ph-1',
        projectId: project.id,
        pointId: 'pt-1',
        dataUrl: 'data:image/jpeg;base64,AA==',
        thumbnailDataUrl: 'data:image/jpeg;base64,AA==',
        caption: 'Foto poste',
        watermark: {
          projectName: project.name,
          pointCode: 'PT-001',
          status: 'EXISTENTE',
          capturedAt: '2026-12-18T10:00:00.000Z',
          lat: -19.9,
          lng: -43.9,
          easting: 610000,
          northing: 7799000,
          utmZone: 23,
          utmHemisphere: 'S',
          elevation: 850,
          elevationSource: 'RTK',
          accuracyM: 1,
          azimuthDeg: 0,
          notes: '',
        },
        createdAt: '2026-12-18T10:00:00.000Z',
      },
    ],
    prunings: [
      {
        id: 'pd-1',
        projectId: project.id,
        code: 'PD-01',
        species: 'Eucalipto',
        treeSize: 'MEDIO',
        distanceMtM: 0.8,
        distanceBtM: 0.5,
        pruningType: 'LEVE',
        lat: -19.9,
        lng: -43.9,
        easting: 610010,
        northing: 7799005,
        elevation: 850,
        notes: '',
        photoDataUrl: 'data:image/jpeg;base64,AA==',
        photoThumbnailDataUrl: 'data:image/jpeg;base64,AA==',
        createdAt: '2026-12-18T10:00:00.000Z',
        updatedAt: '2026-12-18T10:00:00.000Z',
      },
    ],
    serviceDrops: [],
    clearances: [],
    manualSketches: [],
  };
}

function makeCtx(bundle: ExportBundle): QuickExportContext {
  return {
    bundle,
    onProgress: vi.fn(),
    onComplete: vi.fn(),
    onError: vi.fn(),
  };
}

describe('quickExportActions (Menus Rápidos de PDFs e Fotos)', () => {
  it('mapeia 9 opções de PDF numeradas de 1 a 9 com handlers válidos', () => {
    const options = buildPdfQuickExportOptions(makeCtx(makeDummyBundle()));
    expect(options).toHaveLength(9);
    expect(options.map((o) => o.shortcutKey)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
    ]);
    for (const opt of options) {
      expect(opt.label.length).toBeGreaterThan(5);
      expect(typeof opt.onSelect).toBe('function');
    }
  });

  it('mapeia 5 opções de Fotos numeradas de 1 a 5 com filtros corretos por categoria', () => {
    const options = buildPhotoQuickExportOptions(makeCtx(makeDummyBundle()));
    expect(options).toHaveLength(5);
    expect(options.map((o) => o.shortcutKey)).toEqual(['1', '2', '3', '4', '5']);

    // 1 poste + 1 cerca + 1 poda = 3 total
    expect(options[0].badge).toBe('3');
    // Levantamento normal (POSTE + CERCA) = 2
    expect(options[1].badge).toBe('2');
    expect(options[1].disabled).toBe(false);
    // Poda e Afastamento = 1
    expect(options[2].badge).toBe('1');
    expect(options[2].disabled).toBe(false);
    // Galeria completa = 3
    expect(options[4].badge).toBe('3');
  });

  it('desabilita categorias de fotos vazias', () => {
    const empty = makeDummyBundle();
    empty.photos = [];
    empty.fences = [];
    empty.prunings = [];
    const options = buildPhotoQuickExportOptions(makeCtx(empty));
    expect(options[1].disabled).toBe(true);
    expect(options[2].disabled).toBe(true);
    expect(options[4].disabled).toBe(true);
  });
});
