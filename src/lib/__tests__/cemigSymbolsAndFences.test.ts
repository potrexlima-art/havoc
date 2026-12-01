import { describe, expect, it } from 'vitest';
import { parseVoiceCroquiCommand } from '../voiceParser';
import { analyzeFencePhoto } from '../cemigRag';
import { generateDxfString } from '../exporters/dxfExporter';
import type { ExportBundle } from '../exporters/types';

const SAMPLE_EQUIPMENT_BUNDLE: ExportBundle = {
  project: {
    id: 'p-cemig',
    name: 'Projeto Simbologia CEMIG',
    municipality: 'Contagem - MG',
    concessionaire: 'CEMIG-D',
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    centerLat: -19.93,
    centerLng: -44.05,
    createdAt: '2026-12-01T12:00:00Z',
    updatedAt: '2026-12-01T12:00:00Z',
  },
  points: [
    {
      id: 'pt1',
      projectId: 'p-cemig',
      code: 'PT-001',
      sequenceNumber: 1,
      lat: -19.93,
      lng: -44.05,
      easting: 599450,
      northing: 7795800,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 880,
      elevationSource: 'MDE',
      accuracyM: 0.02,
      fixQuality: 'RTK_FIXED',
      status: 'EXISTENTE',
      poleType: 'CIRCULAR',
      poleHeightM: 12,
      poleLoadDaN: 600,
      transformerKva: 75,
      hasSurgeArrester: true,
      guyWire: 'Estai de âncora/solo',
      guyWireType: 'ANCORA_SOLO',
      switchType: 'CHAVE_FUSIVEL',
      notes: '',
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
    },
    {
      id: 'pt2',
      projectId: 'p-cemig',
      code: 'PT-002',
      sequenceNumber: 2,
      lat: -19.9297,
      lng: -44.0497,
      easting: 599482,
      northing: 7795830,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 881,
      elevationSource: 'MDE',
      accuracyM: 0.02,
      fixQuality: 'RTK_FIXED',
      status: 'IMPLANTAR',
      poleType: 'CIRCULAR',
      poleHeightM: 11,
      poleLoadDaN: 300,
      guyWire: 'Estai de subsolo/passeio',
      guyWireType: 'SUBSOLO_PASSEIO',
      switchType: 'CHAVE_FACA',
      notes: '',
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
    },
    {
      id: 'pt3',
      projectId: 'p-cemig',
      code: 'PT-003',
      sequenceNumber: 3,
      lat: -19.9294,
      lng: -44.0494,
      easting: 599515,
      northing: 7795862,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 882,
      elevationSource: 'MDE',
      accuracyM: 0.02,
      fixQuality: 'RTK_FIXED',
      status: 'RETIRAR',
      poleType: 'DUPLO_T',
      poleHeightM: 12,
      poleLoadDaN: 600,
      switchType: 'CHAVE_CAMARA_EXTINCAO',
      notes: '',
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
    },
  ],
  spans: [],
  fences: [
    {
      id: 'f1',
      projectId: 'p-cemig',
      fromPointId: 'pt1',
      toPointId: 'pt2',
      fenceType: 'FAF',
      wireCount: 5,
      status: 'EXISTENTE',
      lengthM: 43.86,
      createdAt: '2026-12-01T12:00:00Z',
    },
    {
      id: 'f2',
      projectId: 'p-cemig',
      fromPointId: 'pt2',
      toPointId: 'pt3',
      fenceType: 'FAL',
      wireCount: 8,
      status: 'IMPLANTAR',
      lengthM: 45.97,
      createdAt: '2026-12-01T12:00:00Z',
    },
  ],
  annotations: [],
  photos: [],
  prunings: [],
  serviceDrops: [],
};

describe('CEMIG standard fences, estais, transformers & switches', () => {
  it('parses FAF barbed-wire fence voice commands accurately', () => {
    const cmd = parseVoiceCroquiCommand(
      'Entre o ponto 1 e o ponto 2 tem cerca de arame farpado com 5 fios',
    );
    expect(cmd.matched).toBe(true);
    expect(cmd.action).toBe('ADD_FENCE');
    expect(cmd.fenceFrom).toBe(1);
    expect(cmd.fenceTo).toBe(2);
    expect(cmd.fenceType).toBe('FAF');
    expect(cmd.wireCount).toBe(5);
    expect(cmd.humanSummary).toContain('5FAF');
  });

  it('parses FAL smooth-wire fence and equipment pole voice commands', () => {
    const cmdFal = parseVoiceCroquiCommand(
      'Cerca de arame liso 8 fios entre ponto 2 e ponto 3 implantar',
    );
    expect(cmdFal.action).toBe('ADD_FENCE');
    expect(cmdFal.fenceType).toBe('FAL');
    expect(cmdFal.wireCount).toBe(8);
    expect(cmdFal.status).toBe('IMPLANTAR');

    const cmdPole = parseVoiceCroquiCommand(
      'Ponto 3 poste 12/600 existente com estai de subsolo, trafo 75 kVA e chave fusivel',
    );
    expect(cmdPole.action).toBe('CREATE_OR_UPDATE_POINT');
    expect(cmdPole.guyWireType).toBe('SUBSOLO_PASSEIO');
    expect(cmdPole.transformerKva).toBe(75);
    expect(cmdPole.hasSurgeArrester).toBe(true);
    expect(cmdPole.switchType).toBe('CHAVE_FUSIVEL');
  });

  it('detects FAF and FAL fences via offline camera heuristic', async () => {
    const faf = await analyzeFencePhoto(
      'data:image/jpeg;base64,/9j/4AAQ',
      '',
      'arame farpado 5 fios',
    );
    expect(faf.fenceType).toBe('FAF');
    expect(faf.wireCount).toBe(5);
    expect(faf.label).toBe('5FAF');

    const fal = await analyzeFencePhoto(
      'data:image/jpeg;base64,/9j/4AAQ',
      '',
      'cerca arame liso 8 fios',
    );
    expect(fal.fenceType).toBe('FAL');
    expect(fal.wireCount).toBe(8);
    expect(fal.label).toBe('8FAL');
  });

  it('exports DXF with CERCAS, ESTAIS, TRANSFORMADORES and CHAVES layers and CEMIG blocks', () => {
    const dxf = generateDxfString(SAMPLE_EQUIPMENT_BUNDLE);
    expect(dxf).toContain('CERCAS');
    expect(dxf).toContain('ESTAIS');
    expect(dxf).toContain('TRANSFORMADORES');
    expect(dxf).toContain('CHAVES');
    expect(dxf).toContain('ESTAI_ANCORA');
    expect(dxf).toContain('ESTAI_SUBSOLO');
    expect(dxf).toContain('TRAFO_CEMIG');
    expect(dxf).toContain('CHAVE_FACA');
    expect(dxf).toContain('CHAVE_FUSIVEL');
    expect(dxf).toContain('CHAVE_CAMARA');
    expect(dxf).toContain('5FAF');
    expect(dxf).toContain('8FAL');
    expect(dxf).toContain('75 kVA');
  });
});
