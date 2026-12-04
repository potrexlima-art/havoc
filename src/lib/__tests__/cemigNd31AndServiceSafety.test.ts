import { describe, expect, it } from 'vitest';
import {
  formatCemigTransformerLabel,
  isDeadEndStructure,
} from '../remoCemigFormatting';
import { generateDxfString } from '../exporters/dxfExporter';
import { validateIncomingSyncHeader } from '../localWifiSync';
import type { ExportBundle } from '../exporters/types';
import type { Project, SurveyPoint } from '../../types/models';

const BASE_PROJ: Project = {
  id: 'svc-nd31-test',
  name: 'OS-ND31-001',
  serviceStatus: 'em_andamento',
  municipality: 'Contagem - MG',
  concessionaire: 'CEMIG-D',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -19.9321,
  centerLng: -44.0539,
  createdAt: '2026-12-04T09:00:00Z',
  updatedAt: '2026-12-04T09:00:00Z',
};

function makePoint(overrides: Partial<SurveyPoint> = {}): SurveyPoint {
  return {
    id: 'pt-1',
    projectId: BASE_PROJ.id,
    code: 'PT-001',
    sequenceNumber: 1,
    lat: -19.9321,
    lng: -44.0539,
    easting: 599000,
    northing: 7795000,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 840,
    elevationSource: 'MDE',
    accuracyM: 0.05,
    fixQuality: 'GNSS',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    notes: '',
    createdAt: '2026-12-04T09:00:00Z',
    updatedAt: '2026-12-04T09:00:00Z',
    ...overrides,
  };
}

describe('Padrão CEMIG ND-3.1, Identidade Exclusiva e Segurança de Serviço', () => {
  it('formata identificação do Trafo CEMIG/Particular para Existente e A Instalar', () => {
    expect(
      formatCemigTransformerLabel(
        makePoint({ status: 'EXISTENTE', transformerNumber: '419305', transformerKva: 75 }),
      ),
    ).toBe('419305-75');

    expect(
      formatCemigTransformerLabel(
        makePoint({ status: 'IMPLANTAR', transformerNumber: '419305', transformerKva: 75 }),
      ),
    ).toBe('(419305-75)');

    expect(
      formatCemigTransformerLabel(
        makePoint({
          status: 'EXISTENTE',
          transformerNumber: '419305',
          transformerKva: 75,
          transformerOwnership: 'PARTICULAR',
        }),
      ),
    ).toBe('P-419305-75');

    expect(
      formatCemigTransformerLabel(
        makePoint({ status: 'EXISTENTE', transformerKva: 75 }),
      ),
    ).toBe('75kVA');

    expect(
      formatCemigTransformerLabel(
        makePoint({ status: 'IMPLANTAR', transformerKva: 75 }),
      ),
    ).toBe('(75kVA)');
  });

  it('detecta encabeçamento automático por estrutura CEMIG ou opção manual', () => {
    expect(isDeadEndStructure(makePoint({ structureMt: 'CE4' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureBt: 'SI4' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'N4' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'M4' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'CE2' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'CE3' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'N1', hasDeadEndArrows: true }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'N1', structureConfig: 'PASSANTE' }))).toBe(false);
  });

  it('exporta DXF com autoria exclusiva Brayan Silva & Neudson Miranda, trafo ND-3.1 e conversão Lat/Lng -> UTM 23S', () => {
    const pt1 = makePoint({
      id: 'p1',
      code: 'PT-001',
      status: 'IMPLANTAR',
      easting: 0,
      northing: 0,
      structureMt: 'CE4',
      transformerKva: 75,
      transformerNumber: '419305',
      switchType: 'CHAVE_FUSIVEL',
      hasBtSectioning: true,
      btSectioningLabel: 'SECCIONAMENTO BT',
      resultantEffortDaN: 292.6, // não deve emitir daN no DXF
    });
    const pt2 = makePoint({
      id: 'p2',
      code: 'PT-002',
      sequenceNumber: 2,
      lat: -19.9325,
      lng: -44.0535,
      easting: 599040,
      northing: 7794960,
    });
    const bundle: ExportBundle = {
      project: BASE_PROJ,
      points: [pt1, pt2],
      spans: [
        {
          id: 'sp-1',
          projectId: BASE_PROJ.id,
          fromPointId: 'p1',
          toPointId: 'p2',
          status: 'IMPLANTAR',
          networkType: 'MT_BT',
          cableType: '3x1/0 AWG',
          lengthM: 42,
          createdAt: '2026-12-04T09:00:00Z',
        },
      ],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
    };

    const dxf = generateDxfString(bundle);
    expect(dxf).toContain('Brayan Silva & Neudson Miranda');
    expect(dxf).not.toContain('REMO / CEMIG');
    expect(dxf).not.toContain('Construtora Remo');
    expect(dxf).not.toContain('292,6daN');
    expect(dxf).not.toContain('EFFORT_ARROW');
    expect(dxf).toContain('(419305-75)');
    expect(dxf).toContain('SOLID'); // Triângulo sólido a implantar
    expect(dxf).toContain('ESTRUTURAS_ENCABECAMENTO');
    expect(dxf).toContain('SECCIONAMENTO BT');
  });

  it('aceita FORCE_LOAD_HOST_SERVICE somente no Cliente e bloqueia pacotes cruzados', () => {
    const clientRes = validateIncomingSyncHeader(
      { hostSessionId: 'h1', activeServiceId: 'svc-novo', revision: 4 },
      {
        role: 'CLIENT',
        hostSessionId: 'h1',
        activeServiceId: 'svc-antigo',
        revision: 3,
      },
      'FORCE_LOAD_HOST_SERVICE',
    );
    expect(clientRes).toEqual({ accept: true, switchService: true });

    const crossRejected = validateIncomingSyncHeader(
      { hostSessionId: 'h1', activeServiceId: 'svc-antigo', revision: 4 },
      {
        role: 'CLIENT',
        hostSessionId: 'h1',
        activeServiceId: 'svc-novo',
        revision: 4,
      },
      'POINT_UPSERT',
    );
    expect(crossRejected).toEqual({
      accept: false,
      reason: 'CROSS_SERVICE_REJECTED',
    });
  });
});
