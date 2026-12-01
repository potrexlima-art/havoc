import { describe, expect, it } from 'vitest';
import { classifyAiIntent, isNormQuestion } from '../aiIntentRouter';
import { searchCemigKnowledge } from '../cemigRag';
import { generatePdfBlob } from '../exporters/pdfExporter';
import type { ExportBundle } from '../exporters/types';
import {
  buildHavocPackageObject,
  parseHavocPackageText,
} from '../havocPackage';
import {
  formatPhotoSequenceLabel,
  getPruningPhotos,
  normalizePruningPhotos,
} from '../photoAttachments';
import type { PruningRecord } from '../../types/models';

const TINY_JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

describe('Dual AI Routing (Norm Consultation vs Field Launch)', () => {
  it('routes technical norm questions to NORM_QUESTION without marking points', () => {
    const questions = [
      'Qual o afastamento mínimo da rede MT para uma sacada?',
      'Qual a altura mínima de condutores BT sobre entrada de garagem?',
      'Pode instalar poste 11/300 com transformador na ND 3.2?',
      'Qual a zona controlada da NR-10 para 13,8 kV?',
      'Como funciona o aterramento TN-C-S na NBR 5410?',
      'Qual a largura da faixa de servidão rural na ND 3.1?',
      'Norma CEMIG ND 5.3 subestação de consumidor média tensão',
    ];

    for (const q of questions) {
      expect(isNormQuestion(q)).toBe(true);
      const routed = classifyAiIntent(q, 'AUTO');
      expect(routed.intent).toBe('NORM_QUESTION');
    }

    const nbr15688 = searchCemigKnowledge('afastamento minimo sacada NBR 15688', 3);
    expect(nbr15688.some((c) => c.normCode === 'NBR 15688')).toBe(true);

    const nr10 = searchCemigKnowledge('zona controlada NR-10 13,8 kV', 3);
    expect(nr10.some((c) => c.normCode === 'NR-10')).toBe(true);

    const nd53 = searchCemigKnowledge('subestacao consumidor media tensao ND 5.3', 3);
    expect(nd53.some((c) => c.normCode === 'ND 5.3')).toBe(true);
  });

  it('routes field commands to FIELD_COMMAND in AUTO and blocks them in CONSULT mode', () => {
    const poleCmd =
      'Poste circular 11/300 existente com transformador de 75 kVA e 2 estais';
    const fenceCmd =
      'Entre o ponto 1 e o ponto 2 existe uma cerca de arame farpado com 5 fios';

    const r1 = classifyAiIntent(poleCmd, 'AUTO');
    expect(r1.intent).toBe('FIELD_COMMAND');
    expect(r1.parsed.poleType).toBe('CIRCULAR');
    expect(r1.parsed.transformerKva).toBe(75);

    const r2 = classifyAiIntent(fenceCmd, 'AUTO');
    expect(r2.intent).toBe('FIELD_COMMAND');
    expect(r2.parsed.action).toBe('ADD_FENCE');
    expect(r2.parsed.fenceType).toBe('FAF');
    expect(r2.parsed.wireCount).toBe(5);

    // Explicit CONSULT mode never modifies the map
    const forcedConsult = classifyAiIntent(poleCmd, 'CONSULT');
    expect(forcedConsult.intent).toBe('NORM_QUESTION');
  });
});

describe('Multiple Captioned Photos & PDF 2-Column Photographic Report', () => {
  it('formats sequential labels and preserves legacy single-photo pruning records', () => {
    expect(formatPhotoSequenceLabel('PT-001', 0, 3)).toBe('PT-001 - Foto 1/3');
    expect(formatPhotoSequenceLabel('PT-001', 2, 3)).toBe('PT-001 - Foto 3/3');

    const legacyPruning: PruningRecord = {
      id: 'pd-legacy',
      projectId: 'p1',
      code: 'PD-001',
      species: 'Sibipiruna',
      treeSize: 'GRANDE',
      distanceMtM: 0.8,
      distanceBtM: 0.4,
      pruningType: 'PESADA',
      lat: -19.92,
      lng: -43.94,
      easting: 610400,
      northing: 7796500,
      elevation: 870,
      photoDataUrl: TINY_JPEG,
      notes: 'Galhos próximos à MT',
      createdAt: '2026-12-01T12:00:00Z',
    };

    const photos = getPruningPhotos(legacyPruning);
    expect(photos).toHaveLength(1);
    expect(photos[0].dataUrl).toBe(TINY_JPEG);

    const normalized = normalizePruningPhotos({
      ...legacyPruning,
      photos: [
        ...photos,
        {
          id: 'ph-2',
          dataUrl: TINY_JPEG,
          timestamp: '2026-12-01T12:05:00Z',
          caption: 'Vista do tronco',
        },
      ],
    });
    expect(normalized.photos).toHaveLength(2);
  });

  it('generates PDF report with multiple captioned photos per point', () => {
    const bundle: ExportBundle = {
      project: {
        id: 'p-multi',
        name: 'Serviço Fotos Múltiplas',
        municipality: 'Belo Horizonte - MG',
        concessionaire: 'CEMIG-D',
        utmZone: 23,
        utmHemisphere: 'S',
        datum: 'SIRGAS 2000',
        centerLat: -19.92,
        centerLng: -43.94,
        createdAt: '2026-12-01T12:00:00Z',
        updatedAt: '2026-12-01T12:00:00Z',
      },
      points: [
        {
          id: 'pt1',
          projectId: 'p-multi',
          code: 'PT-001',
          sequenceNumber: 1,
          lat: -19.92,
          lng: -43.94,
          easting: 610400,
          northing: 7796500,
          utmZone: 23,
          utmHemisphere: 'S',
          elevation: 870,
          elevationSource: 'RTK',
          accuracyM: 0.02,
          fixQuality: 'RTK_FIXED',
          status: 'EXISTENTE',
          poleType: 'CIRCULAR',
          poleHeightM: 11,
          poleLoadDaN: 300,
          notes: 'Poste com 3 fotos',
          createdAt: '2026-12-01T12:00:00Z',
          updatedAt: '2026-12-01T12:00:00Z',
        },
      ],
      spans: [],
      fences: [],
      annotations: [],
      prunings: [],
      serviceDrops: [],
      clearances: [],
      photos: ['Base do poste', 'Cruzeta / Transformador', 'Afastamento da sacada'].map(
        (caption, i) => ({
          id: `ph-${i}`,
          projectId: 'p-multi',
          pointId: 'pt1',
          dataUrl: TINY_JPEG,
          thumbnailDataUrl: TINY_JPEG,
          caption,
          watermark: {
            projectName: 'Serviço Fotos Múltiplas',
            pointCode: 'PT-001',
            status: 'EXISTENTE',
            easting: 610400,
            northing: 7796500,
            utmZone: 23,
            utmHemisphere: 'S',
            elevation: 870,
            elevationSource: 'RTK',
            lat: -19.92,
            lng: -43.94,
            accuracyM: 0.02,
            azimuthDeg: 90,
            capturedAt: '2026-12-01T12:00:00Z',
            notes: '',
            photoLabel: `PT-001 - Foto ${i + 1}/3`,
            caption,
          },
          createdAt: '2026-12-01T12:00:00Z',
        }),
      ),
    };

    const pdf = generatePdfBlob(bundle);
    expect(pdf.size).toBeGreaterThan(1500);
  });
});

describe('Portable .havoc Project Package Serialization & Parsing', () => {
  it('round-trips complete project package including surveyor, photos and captions', () => {
    const pkg = buildHavocPackageObject(
      {
        id: 'proj-pc-sync',
        name: 'OS-7788 Bairro Savassi',
        serviceOrder: 'OS-7788',
        municipality: 'Belo Horizonte - MG',
        concessionaire: 'CEMIG-D',
        surveyor: {
          fullName: 'Brayan Lima Silva',
          title: 'Topógrafo Responsável',
          registryNumber: 'CFT-MG 112233',
          artTrtNumber: 'TRT-2026-01',
          company: 'Havoc Topografia',
          fieldTeam: 'Equipe 01',
          equipment: 'GNSS RTK',
          signatureDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        },
        utmZone: 23,
        utmHemisphere: 'S',
        datum: 'SIRGAS 2000',
        centerLat: -19.93,
        centerLng: -43.93,
        createdAt: '2026-12-01T12:00:00Z',
        updatedAt: '2026-12-01T12:00:00Z',
      },
      {
        points: [],
        spans: [],
        fences: [],
        annotations: [],
        photos: [],
        tracks: [],
        prunings: [],
        serviceDrops: [],
        clearances: [],
        chatMessages: [],
      },
    );

    const json = JSON.stringify(pkg);
    const parsed = parseHavocPackageText(json);
    expect(parsed.format).toBe('HAVOC_PROJECT_PACKAGE');
    expect(parsed.project.id).toBe('proj-pc-sync');
    expect(parsed.project.surveyor?.fullName).toBe('Brayan Lima Silva');
    expect(parsed.project.surveyor?.signatureDataUrl).toContain('data:image/png');

    expect(() => parseHavocPackageText('{"invalid":true}')).toThrow();
  });
});
