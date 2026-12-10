import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type {
  FieldPhoto,
  NetworkSpan,
  Project,
  SurveyPoint,
} from '../../types/models';
import {
  buildStandardizedPhotoFileName,
} from '../nativeCameraService';
import {
  buildNextCodeFromSequence,
  extractPoleReplicationTemplate,
  extractSpanReplicationTemplate,
  resolveSpanEndpoints,
} from '../fieldReplication';
import {
  buildQuantitativeSummary,
  validateAllPoleAngles,
} from '../deflectionAndSummary';
import {
  CAD_COLORS,
  resolvePoleSymbolColor,
  resolvePoleSymbolKind,
} from '../../components/CroquiSymbols';
import {
  generateCompleteProjectZipBlob,
  generatePhotosOnlyZipBlob,
} from '../exporters/completePackageExporter';
import { generateCroquiMultipagePdfSync } from '../exporters/croquiPdfGenerator';
import { generateDxfString } from '../exporters/dxfExporter';
import {
  buildHavocPackageObject,
  parseHavocPackageText,
  stripPhotosFromSyncPackage,
} from '../havocPackage';
import type { ExportBundle } from '../exporters/types';

const BASE_PROJECT: Project = {
  id: 'srv-bloco1-01',
  name: 'Projeto Bloco 1 Teste',
  serviceOrder: 'OS-2026-B1',
  municipality: 'Belo Horizonte - MG',
  concessionaire: 'CEMIG',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -19.92,
  centerLng: -43.94,
  createdAt: '2026-12-10T10:00:00Z',
  updatedAt: '2026-12-10T10:00:00Z',
};

function makePole(
  seq: number,
  easting: number,
  northing: number,
  extra?: Partial<SurveyPoint>,
): SurveyPoint {
  return {
    id: `pt-${seq}`,
    projectId: BASE_PROJECT.id,
    code: `PT-${String(seq).padStart(3, '0')}`,
    sequenceNumber: seq,
    lat: -19.92 + seq * 0.0002,
    lng: -43.94 + seq * 0.0002,
    easting,
    northing,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850,
    elevationSource: 'GNSS',
    accuracyM: 0.4,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    structureMt: 'N1',
    structureBt: 'SI-1',
    notes: '',
    createdAt: '2026-12-10T10:00:00Z',
    updatedAt: '2026-12-10T10:00:00Z',
    ...extra,
  };
}

describe('Bloco 1 — Câmera/Fotos, Replicação, Traçado Livre, Validador Angular e Simbologia', () => {
  it('gera nomes padronizados de foto física sem colisões (PT-001_Geral.jpg, PT-001_Placa.jpg)', () => {
    expect(buildStandardizedPhotoFileName('PT-001', 'Geral', [])).toBe(
      'PT-001_Geral.jpg',
    );
    expect(
      buildStandardizedPhotoFileName('PT-001', 'Placa', ['PT-001_Geral.jpg']),
    ).toBe('PT-001_Placa.jpg');
    expect(
      buildStandardizedPhotoFileName('PT-001', 'Geral', ['PT-001_Geral.jpg']),
    ).toBe('PT-001_Geral_02.jpg');
  });

  it('replica último poste e último vão mantendo próximo código sequencial e altura do neutro', () => {
    const prevPole = makePole(3, 583900, 7791900, {
      status: 'IMPLANTAR',
      poleType: 'ACO',
      poleHeightM: 9,
      poleLoadDaN: null,
      steelPoleBase: 'NAO_SE_APLICA',
      crossarmCondition: 'NAO_SE_APLICA',
      structureMt: 'CE1',
      structureBt: 'SI-3',
      ipSupportType: 'CHICOTE_DUPLO',
      luminaireType: 'LED 150W',
      luminaireStatus: 'IMPLANTAR',
    });
    const tpl = extractPoleReplicationTemplate(prevPole);
    expect(tpl.poleType).toBe('ACO');
    expect(tpl.steelPoleBase).toBe('NAO_SE_APLICA');
    expect(tpl.crossarmCondition).toBe('NAO_SE_APLICA');
    expect(tpl.structureMt).toBe('CE1');
    expect(tpl.ipSupportType).toBe('CHICOTE_DUPLO');
    expect(buildNextCodeFromSequence(4)).toBe('PT-004');

    const prevSpan: NetworkSpan = {
      id: 'sp-last',
      projectId: BASE_PROJECT.id,
      fromPointId: 'pt-1',
      toPointId: 'pt-2',
      status: 'IMPLANTAR',
      networkType: 'MT_BT',
      cableMt: '3x1/0 AWG CAA',
      cableBt: '3x70+54,6 mm² Al Mux',
      cableType: 'MT: 3x1/0 AWG CAA | BT: 3x70+54,6 mm² Al Mux',
      lengthM: 38.5,
      neutralHeightM: 6.4,
      createdAt: '2026-12-10T10:00:00Z',
    };
    const spanTpl = extractSpanReplicationTemplate(prevSpan);
    expect(spanTpl.status).toBe('IMPLANTAR');
    expect(spanTpl.networkType).toBe('MT_BT');
    expect(spanTpl.cableMt).toBe('3x1/0 AWG CAA');
    expect(spanTpl.neutralHeightM).toBe(6.4);
  });

  it('resolve vãos em ponta aberta (Traçado Livre) e valida ângulos de deflexão/derivação', () => {
    const p1 = makePole(1, 583900, 7791900);
    const p2 = makePole(2, 583940, 7791900, { structureMt: 'N1' }); // tangente max 5 deg
    const p3 = makePole(3, 583940, 7791940); // deflexão de 90 deg em PT-002!
    const p4 = makePole(4, 583980, 7791900, { structureMt: 'N4' }); // derivação com estrutura pesada
    const p5 = makePole(5, 583980, 7791935);

    const spans: NetworkSpan[] = [
      {
        id: 'sp-1',
        projectId: BASE_PROJECT.id,
        fromPointId: p1.id,
        toPointId: p2.id,
        status: 'EXISTENTE',
        networkType: 'MT',
        cableType: '3x1/0 AWG CAA',
        lengthM: 40,
        createdAt: '2026-12-10T10:00:00Z',
      },
      {
        id: 'sp-2',
        projectId: BASE_PROJECT.id,
        fromPointId: p2.id,
        toPointId: p3.id,
        status: 'IMPLANTAR',
        networkType: 'MT',
        cableType: '3x1/0 AWG CAA',
        lengthM: 40,
        createdAt: '2026-12-10T10:01:00Z',
      },
      {
        id: 'sp-open',
        projectId: BASE_PROJECT.id,
        fromPointId: p3.id,
        toPointId: 'open-end-99',
        status: 'IMPLANTAR',
        networkType: 'BT',
        cableType: '3x70+54,6 mm² Al Mux',
        lengthM: 22.5,
        isOpenEnded: true,
        endCoord: {
          lat: -19.919,
          lng: -43.939,
          easting: 583962.5,
          northing: 7791940,
        },
        createdAt: '2026-12-10T10:02:00Z',
      },
      // 3-way T derivation around p4 (p2 -> p4 -> p5 + open branch)
      {
        id: 'sp-t1',
        projectId: BASE_PROJECT.id,
        fromPointId: p2.id,
        toPointId: p4.id,
        status: 'EXISTENTE',
        networkType: 'MT',
        cableType: '3x1/0 AWG CAA',
        lengthM: 40,
        createdAt: '2026-12-10T10:03:00Z',
      },
      {
        id: 'sp-t2',
        projectId: BASE_PROJECT.id,
        fromPointId: p4.id,
        toPointId: p5.id,
        status: 'IMPLANTAR',
        networkType: 'MT',
        cableType: '3x1/0 AWG CAA',
        lengthM: 35,
        createdAt: '2026-12-10T10:04:00Z',
      },
    ];

    const pointMap = new Map([p1, p2, p3, p4, p5].map((p) => [p.id, p]));
    const openResolved = resolveSpanEndpoints(spans[2], pointMap);
    expect(openResolved).not.toBeNull();
    expect(openResolved?.isOpenEnd).toBe(true);
    expect(openResolved?.end.easting).toBe(583962.5);

    const validations = validateAllPoleAngles([p1, p2, p3, p4, p5], spans);
    const pt2Val = validations.get(p2.id);
    expect(pt2Val?.exceedsLimit).toBe(true);
    expect(pt2Val?.severity).toBe('CRITICAL');
    expect(pt2Val?.isDerivationBranch).toBe(true);
    expect(pt2Val?.recommendation).toContain('estai');

    const pt4Val = validations.get(p4.id);
    expect(pt4Val?.exceedsLimit).toBe(false); // N4 permite até 90°
  });

  it('usa cor vermelha para Poste e Caixa de Passagem A Implantar e respeita Não se aplica no Poste de Aço', () => {
    expect(
      resolvePoleSymbolColor(
        resolvePoleSymbolKind('IMPLANTAR', 'CAIXA_PASSAGEM'),
        'IMPLANTAR',
      ),
    ).toBe(CAD_COLORS.RED);
    expect(
      resolvePoleSymbolColor(
        resolvePoleSymbolKind('IMPLANTAR', 'ACO'),
        'IMPLANTAR',
      ),
    ).toBe(CAD_COLORS.RED);
    expect(
      resolvePoleSymbolColor(
        resolvePoleSymbolKind('IMPLANTAR', 'CIRCULAR'),
        'IMPLANTAR',
      ),
    ).toBe(CAD_COLORS.RED);

    const steelPole = makePole(1, 583900, 7791900, {
      status: 'IMPLANTAR',
      poleType: 'ACO',
      poleHeightM: 9,
      poleLoadDaN: null,
      steelPoleBase: 'NAO_SE_APLICA',
      crossarmCondition: 'NAO_SE_APLICA',
    });
    const caixaImplantar = makePole(2, 583930, 7791900, {
      status: 'IMPLANTAR',
      poleType: 'CAIXA_PASSAGEM',
      poleHeightM: undefined,
      poleLoadDaN: null,
    });
    const openSpan: NetworkSpan = {
      id: 'sp-open-box',
      projectId: BASE_PROJECT.id,
      fromPointId: steelPole.id,
      toPointId: 'open-end-box',
      status: 'IMPLANTAR',
      networkType: 'BT',
      cableType: '3x70+54,6 mm² Al Mux',
      lengthM: 18,
      isOpenEnded: true,
      endCoord: {
        lat: -19.9201,
        lng: -43.9396,
        easting: 583918,
        northing: 7791900,
      },
      createdAt: '2026-12-10T10:00:00Z',
    };

    const dummyJpg =
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    const photos: FieldPhoto[] = [
      {
        id: 'ph-1',
        projectId: BASE_PROJECT.id,
        pointId: steelPole.id,
        dataUrl: dummyJpg,
        thumbnailDataUrl: dummyJpg,
        fileName: 'PT-001_Geral.jpg',
        relativePath: `havoc_media/${BASE_PROJECT.id}/PT-001_Geral.jpg`,
        watermark: {
          projectName: BASE_PROJECT.name,
          pointCode: steelPole.code,
          status: steelPole.status,
          easting: steelPole.easting,
          northing: steelPole.northing,
          utmZone: 23,
          utmHemisphere: 'S',
          elevation: 850,
          elevationSource: 'GNSS',
          lat: steelPole.lat,
          lng: steelPole.lng,
          accuracyM: 0.4,
          azimuthDeg: 0,
          capturedAt: '2026-12-10T10:00:00Z',
          notes: '',
        },
        createdAt: '2026-12-10T10:00:00Z',
      },
    ];

    const bundle: ExportBundle = {
      project: BASE_PROJECT,
      points: [steelPole, caixaImplantar],
      spans: [openSpan],
      fences: [],
      annotations: [],
      prunings: [],
      serviceDrops: [],
      photos,
      clearances: [],
    };

    const summary = buildQuantitativeSummary(bundle);
    expect(summary.polesByTypeAndHeight[0].label).not.toContain('Engastada');

    const pkg = buildHavocPackageObject(BASE_PROJECT, {
      points: bundle.points,
      spans: bundle.spans,
      fences: [],
      annotations: [],
      photos,
      tracks: [],
      prunings: [],
      serviceDrops: [],
      clearances: [],
      chatMessages: [],
    });
    const light = stripPhotosFromSyncPackage(pkg);
    expect(light.syncState?.points[0].photoIds).toEqual(['ph-1']);
    expect(light.data.photos[0].fileName).toBe('PT-001_Geral.jpg');
    const reparsed = parseHavocPackageText(JSON.stringify(pkg));
    expect(reparsed.data.photos[0].relativePath).toContain('PT-001_Geral.jpg');
  });

  it('inclui pasta /Fotos/ no ZIP completo e gera DXF/PDF com vãos em ponta aberta', async () => {
    const p1 = makePole(1, 583900, 7791900, { status: 'IMPLANTAR' });
    const dummyJpg =
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    const ph1: FieldPhoto = {
      id: 'ph-zip-1',
      projectId: BASE_PROJECT.id,
      pointId: p1.id,
      dataUrl: dummyJpg,
      thumbnailDataUrl: dummyJpg,
      fileName: 'PT-001_Geral.jpg',
      relativePath: `havoc_media/${BASE_PROJECT.id}/PT-001_Geral.jpg`,
      watermark: {
        projectName: BASE_PROJECT.name,
        pointCode: p1.code,
        status: p1.status,
        easting: p1.easting,
        northing: p1.northing,
        utmZone: 23,
        utmHemisphere: 'S',
        elevation: 850,
        elevationSource: 'GNSS',
        lat: p1.lat,
        lng: p1.lng,
        accuracyM: 0.4,
        azimuthDeg: 0,
        capturedAt: '2026-12-10T10:00:00Z',
        notes: '',
      },
      createdAt: '2026-12-10T10:00:00Z',
    };
    const openSpan: NetworkSpan = {
      id: 'sp-open-pdf',
      projectId: BASE_PROJECT.id,
      fromPointId: p1.id,
      toPointId: 'open-end-pdf',
      status: 'IMPLANTAR',
      networkType: 'BT',
      cableType: '3x70+54,6 mm² Al Mux',
      lengthM: 24.0,
      isOpenEnded: true,
      endCoord: {
        lat: -19.9198,
        lng: -43.9397,
        easting: 583924,
        northing: 7791900,
      },
      createdAt: '2026-12-10T10:00:00Z',
    };
    const bundle: ExportBundle = {
      project: BASE_PROJECT,
      points: [p1],
      spans: [openSpan],
      fences: [],
      annotations: [],
      prunings: [],
      serviceDrops: [],
      photos: [ph1],
      clearances: [],
    };

    const photosZip = await generatePhotosOnlyZipBlob(bundle);
    const loadedPhotosZip = await JSZip.loadAsync(await photosZip.arrayBuffer());
    expect(loadedPhotosZip.file('Fotos/PT-001_Geral.jpg')).not.toBeNull();
    expect(loadedPhotosZip.file('fotos/Postes/PT-001_Geral.jpg')).not.toBeNull();

    const croquiSat = generateCroquiMultipagePdfSync(bundle, { mode: 'SATELLITE' });
    const croquiWhite = generateCroquiMultipagePdfSync(bundle, { mode: 'WHITE_CAD' });
    expect(croquiSat.blob.size).toBeGreaterThan(2000);
    expect(croquiWhite.blob.size).toBeGreaterThan(2000);

    const dxf = generateDxfString(bundle);
    expect(dxf).toContain('LINE');
    expect(dxf).toContain('583924.000');

    const fullZip = await generateCompleteProjectZipBlob(bundle, {
      satCroquiPdfBlob: croquiSat.blob,
      whiteCroquiPdfBlob: croquiWhite.blob,
    });
    const loadedFullZip = await JSZip.loadAsync(await fullZip.arrayBuffer());
    expect(loadedFullZip.file('Fotos/PT-001_Geral.jpg')).not.toBeNull();
    expect(loadedFullZip.file('fotos/Postes/PT-001_Geral.jpg')).not.toBeNull();
  });
});
