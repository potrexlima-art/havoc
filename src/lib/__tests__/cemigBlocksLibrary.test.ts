import { describe, expect, it } from 'vitest';
import {
  CEMIG_BLOCK_CATALOG,
  buildCompositePoleSummary,
  findCemigBlockDefinition,
} from '../cemigBlocksCatalog';
import { parseVoiceCroquiCommand } from '../voiceParser';
import { generateDxfString } from '../exporters/dxfExporter';
import type { ExportBundle } from '../exporters/types';
import type { Project, SurveyPoint } from '../../types/models';

const PROJECT: Project = {
  id: 'proj-blk-1',
  name: 'OS 7744 — Blocos CEMIG & Travessia',
  municipality: 'Contagem - MG',
  concessionaire: 'CEMIG-D',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -19.931,
  centerLng: -44.053,
  createdAt: '2026-12-02T12:00:00Z',
  updatedAt: '2026-12-02T12:00:00Z',
};

describe('Biblioteca de Blocos Técnicos CEMIG & Geração Composta DXF', () => {
  it('provides all 22 CEMIG block definitions spanning all 5 categories', () => {
    expect(CEMIG_BLOCK_CATALOG).toHaveLength(22);
    const categories = new Set(CEMIG_BLOCK_CATALOG.map((b) => b.category));
    expect(categories).toEqual(
      new Set(['POSTES', 'TRAFOS', 'PROTECAO', 'MANOBRA_IP', 'REFERENCIAS']),
    );
    expect(findCemigBlockDefinition('POSTE_DESLOCAR').dxfLayer).toBe(
      'CEMIG_DESLOCAR',
    );
    expect(findCemigBlockDefinition('RELIGADOR').dxfBlockName).toBe('RELIGADOR');
  });

  it('builds composite pole summary tags from all coupled equipment', () => {
    const pt: SurveyPoint = {
      id: 'pt-c1',
      projectId: PROJECT.id,
      code: 'PT-001',
      sequenceNumber: 1,
      lat: -19.931,
      lng: -44.053,
      easting: 599120.5,
      northing: 7795820.2,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 842.0,
      elevationSource: 'MDE',
      accuracyM: 0.02,
      fixQuality: 'RTK_FIXED',
      status: 'DESLOCAR',
      poleType: 'CIRCULAR',
      poleHeightM: 12,
      poleLoadDaN: 600,
      transformerKva: 75,
      transformerPhase: 'TRIFASICO',
      transformerCategory: 'EXCLUSIVO',
      hasSurgeArrester: true,
      hasSurgeArresterBt: true,
      grounding: true,
      switchType: 'CHAVE_FUSIVEL',
      specialEquipment: ['RELIGADOR', 'MEDICAO_BIT'],
      hasBtSectioning: true,
      guyWireType: 'ANCORA_SOLO',
      luminairePowerW: 150,
      notes: '',
      createdAt: '2026-12-02T12:01:00Z',
      updatedAt: '2026-12-02T12:01:00Z',
    };
    const tags = buildCompositePoleSummary(pt);
    expect(tags).toEqual([
      'Trafo 3Φ 75kVA Excl.',
      'PR-MT',
      'PR-BT',
      'Terra',
      'Ch.Fusível',
      'Religador',
      'Med.BIT',
      'Secc.BT',
      'Estai',
      'LED 150W',
    ]);
  });

  it('parses DESLOCAR status and monofásico/trifásico phase in PT-BR voice commands', () => {
    const parsed = parseVoiceCroquiCommand(
      'Poste circular 11/300 a deslocar com transformador monofásico 15 kVA e aterramento',
    );
    expect(parsed.matched).toBe(true);
    expect(parsed.action).toBe('CREATE_OR_UPDATE_POINT');
    expect(parsed.status).toBe('DESLOCAR');
    expect(parsed.transformerPhase).toBe('MONOFASICO');
    expect(parsed.transformerKva).toBe(15);
    expect(parsed.grounding).toBe(true);
  });

  it('exports composite pole blocks (with rotation/scale) and manual cemigBlocks to DXF accurately', () => {
    const bundle: ExportBundle = {
      project: PROJECT,
      points: [
        {
          id: 'pt-1',
          projectId: PROJECT.id,
          code: 'PT-001',
          sequenceNumber: 1,
          lat: -19.931,
          lng: -44.053,
          easting: 599120.0,
          northing: 7795820.0,
          utmZone: 23,
          utmHemisphere: 'S',
          elevation: 840.0,
          elevationSource: 'MDE',
          accuracyM: 0.02,
          fixQuality: 'RTK_FIXED',
          status: 'DESLOCAR',
          poleType: 'CIRCULAR',
          poleHeightM: 12,
          poleLoadDaN: 600,
          transformerKva: 75,
          transformerPhase: 'TRIFASICO',
          hasSurgeArrester: true,
          hasSurgeArresterBt: true,
          grounding: true,
          specialEquipment: ['RELIGADOR', 'MEDICAO_BIT'],
          hasBtSectioning: true,
          blockRotationDeg: 45,
          blockScale: 1.25,
          notes: '',
          createdAt: '2026-12-02T12:01:00Z',
          updatedAt: '2026-12-02T12:01:00Z',
        },
      ],
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
      cemigBlocks: [
        {
          id: 'blk-1',
          projectId: PROJECT.id,
          kind: 'TRAFO_EXCLUSIVO',
          status: 'EXISTENTE',
          label: 'Trafo Cliente A',
          easting: 599155.25,
          northing: 7795840.75,
          lat: -19.9308,
          lng: -44.0526,
          rotationDeg: 135,
          scale: 1.5,
          kva: 45,
          createdAt: '2026-12-02T12:05:00Z',
          updatedAt: '2026-12-02T12:05:00Z',
        },
        {
          id: 'blk-2',
          projectId: PROJECT.id,
          kind: 'SETA_NORTE',
          status: 'EXISTENTE',
          label: 'NORTE',
          easting: 599100.0,
          northing: 7795850.0,
          lat: -19.9307,
          lng: -44.0532,
          rotationDeg: 30,
          scale: 1,
          createdAt: '2026-12-02T12:06:00Z',
          updatedAt: '2026-12-02T12:06:00Z',
        },
      ],
    };

    const dxf = generateDxfString(bundle);

    expect(dxf).toContain('CEMIG_DESLOCAR');
    expect(dxf).toContain('POSTE_DESLOCAR');
    expect(dxf).toContain('CEMIG_PROTECAO');
    expect(dxf).toContain('PARA_RAIOS_BT');
    expect(dxf).toContain('ATERRAMENTO');
    expect(dxf).toContain('RELIGADOR');
    expect(dxf).toContain('MEDICAO_BIT');
    expect(dxf).toContain('SECCIONAMENTO_BT');
    expect(dxf).toContain('CEMIG_BLOCOS');
    expect(dxf).toContain('SETA_NORTE');
    expect(dxf).toContain('3F 75 kVA');

    // Exact manual block placement, scale (1.50), and rotation (135 deg)
    expect(dxf).toContain('599155.250');
    expect(dxf).toContain('7795840.750');
    expect(dxf).toContain('41\n1.50\n42\n1.50\n43\n1.50\n50\n135');
    // Composite pole attachment rotation (45 deg) and scale (1.25)
    expect(dxf).toContain('41\n1.25\n42\n1.25\n43\n1.25\n50\n45');
  });
});
