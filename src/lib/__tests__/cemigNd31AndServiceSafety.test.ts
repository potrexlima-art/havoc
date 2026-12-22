import { describe, expect, it } from 'vitest';
import {
  HAVOC_AUTHORSHIP_FOOTER,
  HAVOC_CEMIG_HEADER_TITLE,
  formatCemigTransformerLabel,
  formatCleanLuminaireBalloon,
  isDeadEndStructure,
} from '../remoCemigFormatting';
import { searchCemigStructures } from '../cemigNormsCatalog';
import { CEMIG_MT_CABLE_PRESETS } from '../spanCables';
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
    expect(isDeadEndStructure(makePoint({ structureMt: 'CEN3' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'CEN4' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'U3' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'U4' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'BECO-ANCORAGEM' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureBt: 'SI4' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'N4' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'M4' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'CE2' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'CE3' }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'N1', hasDeadEndArrows: true }))).toBe(true);
    expect(isDeadEndStructure(makePoint({ structureMt: 'N1', structureConfig: 'PASSANTE' }))).toBe(false);
  });

  it('pesquisa normas CEMIG (CEN3/BJ/BECO/U1-U4), condutores rurais/compactos e formata balão IP limpo', () => {
    expect(searchCemigStructures('CEN3').some((s) => s.code === 'CEN3')).toBe(true);
    expect(searchCemigStructures('BJ').some((s) => s.code === 'BJ')).toBe(true);
    expect(searchCemigStructures('BECO').some((s) => s.code === 'BECO-ANCORAGEM')).toBe(true);
    expect(searchCemigStructures('U3').some((s) => s.code === 'U3')).toBe(true);

    expect(CEMIG_MT_CABLE_PRESETS).toContain('Aço Galvanizado 3 fios (MRT)');
    expect(CEMIG_MT_CABLE_PRESETS).toContain('3#185mm² XLPE + Mensageiro 9,5mm');
    expect(CEMIG_MT_CABLE_PRESETS).toContain('1#4 AWG CAA');

    expect(
      formatCleanLuminaireBalloon(
        makePoint({ luminairePowerW: 150, luminaireArmSize: 'C', luminaireType: 'LED 150W' }),
      ),
    ).toBe('150W C');
    expect(
      formatCleanLuminaireBalloon(
        makePoint({ luminairePowerW: 100, luminaireArmSize: 'M', luminaireType: 'LED 100W' }),
      ),
    ).toBe('100W M');
    expect(
      formatCleanLuminaireBalloon(
        makePoint({ luminairePowerW: 250, luminaireArmSize: 'L', luminaireType: 'LED 250W' }),
      ),
    ).toBe('250W L');
  });

  it('exporta DXF com autoria exclusiva, normas CEMIG completas, contraposte, múltiplos estais, ramal e IP sem vetor', () => {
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
      luminaireType: 'LED 150W',
      luminairePowerW: 150,
      luminaireArmSize: 'C',
      guyingAnchors: [
        { id: 'e1', angleDeg: 30, lengthM: 6, type: 'ANCORA_SOLO' },
        { id: 'e2', angleDeg: 210, lengthM: 7, type: 'SUBSOLO_PASSEIO' },
      ],
      serviceDrop: {
        norm: 'ND-5.2',
        phaseType: 'COLETIVA_MULTIPLOS_MEDIDORES',
        metersCount: 4,
      },
    });
    const pt2 = makePoint({
      id: 'p2',
      code: 'PT-002',
      sequenceNumber: 2,
      lat: -19.9325,
      lng: -44.0535,
      easting: 599040,
      northing: 7794960,
      isCounterPole: true,
      counterPoleTargetId: 'p1',
      counterPoleTieType: 'CRUZETA_A_POSTE',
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
    expect(HAVOC_CEMIG_HEADER_TITLE).toContain('ND-5.1 / ND-5.2');
    expect(HAVOC_AUTHORSHIP_FOOTER).toBe('');
    expect(dxf).not.toContain('Brayan Silva');
    expect(dxf).not.toContain('Neudson Miranda');
    expect(dxf).not.toContain('Havoc');
    expect(dxf).toContain('ND-2.1 / ND-2.2 / ND-2.7 / ND-2.9 / ND-3.1 / ND-3.2 / ND-5.1 / ND-5.2');
    expect(dxf).not.toContain('REMO / CEMIG');
    expect(dxf).not.toContain('Construtora Remo');
    expect(dxf).not.toContain('292,6daN');
    expect(dxf).not.toContain('EFFORT_ARROW');
    expect(dxf).toContain('(419305-75)');
    expect(dxf).toContain('SOLID'); // Triângulo sólido a implantar
    expect(dxf).toContain('ESTRUTURAS_ENCABECAMENTO');
    expect(dxf).toContain('SECCIONAMENTO BT');
    expect(dxf).toContain('150W C');
    expect(dxf).not.toContain('INSERT\n8\nCEMIG_IP');
    expect(dxf).toContain('CONTRAPOSTES');
    expect(dxf).toContain('CONTRAPOSTE PT-001 - CRUZETA A POSTE');
    expect(dxf).toContain('RAMAIS_ND51_ND52');
    expect(dxf).toContain('RAMAL ND-5.2 COLETIVA (4 MED.)');
    expect(dxf).toContain('ESTAI_ANCORA');
    expect(dxf).toContain('ESTAI_SUBSOLO');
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
