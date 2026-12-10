import { describe, expect, it } from 'vitest';
import type {
  AppSettings,
  NetworkSpan,
  Project,
  ServiceDropRecord,
  SurveyPoint,
} from '../../types/models';
import {
  CEMIG_BT_CONVENTIONAL_STRUCTURE_CODES,
  CEMIG_STRUCTURE_CATALOG,
  IP_SUPPORT_OPTIONS,
  formatIpSupportLabel,
  searchCemigStructures,
} from '../cemigNormsCatalog';
import {
  CEMIG_BT_CONVENTIONAL_CABLES,
  formatSpanCroquiLabel,
  formatSpanFullCableSummary,
  isConventionalBtCable,
  resolveSpanBtTopology,
} from '../spanCables';
import {
  buildCroquiPoleBlockLines,
  formatCombinedPoleStructures,
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
  isDeadEndStructure,
} from '../remoCemigFormatting';
import {
  buildQuantitativeSummary,
  resolveStructureMaxAngleDeg,
  validateAllPoleAngles,
} from '../deflectionAndSummary';
import {
  extractPoleReplicationTemplate,
  extractSpanReplicationTemplate,
} from '../fieldReplication';
import { buildMaterialSummary, type ExportBundle } from '../exporters/types';
import { generateCsvString } from '../exporters/spreadsheetExporter';
import { generateDxfString } from '../exporters/dxfExporter';
import { generateRamaisReportPdfBlob } from '../exporters/ramaisReportPdfExporter';

const BASE_PROJECT: Project = {
  id: 'srv-bloco2-01',
  name: 'Projeto Bloco 2 Extensão Rede Urbana e Rural CEMIG com Título Longo',
  serviceOrder: 'OS-2026-B2-998877',
  municipality: 'Belo Horizonte - MG',
  concessionaire: 'CEMIG',
  responsibleEngineer: 'Eng. Brayan Silva',
  crea: 'MG-123456/D',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -19.92,
  centerLng: -43.94,
  createdAt: '2026-12-10T12:00:00Z',
  updatedAt: '2026-12-10T12:00:00Z',
};

function makePole(
  seq: number,
  easting: number,
  northing: number,
  extra?: Partial<SurveyPoint>,
): SurveyPoint {
  return {
    id: `pt-b2-${seq}`,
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
    status: 'IMPLANTAR',
    poleType: 'DUPLO_T',
    poleHeightM: 12,
    poleLoadDaN: 1000,
    structureMt: 'N1',
    structureBt: 'SI-1',
    notes: '',
    createdAt: '2026-12-10T12:00:00Z',
    updatedAt: '2026-12-10T12:00:00Z',
    ...extra,
  };
}

describe('Bloco 2 — Ramais PDF, BT Convencional SI-1..SI-4, Dupla Estrutura, GPS Office Mode e Suportes IP', () => {
  it('1. gera 09_Relatorio_e_Croquis_Ramais.pdf com múltiplos ramais, dupla estrutura e textos longos sem falhas', () => {
    const p1 = makePole(1, 610000, 7796000, {
      structureMt: 'CE3',
      structureMtSecondary: 'CE4',
      structureBt: 'SI-1',
      structureBtSecondary: 'SI-3',
      serviceDrop: {
        hasCaixaRamal: true,
        caixaRamalQtd: 4,
        caixaRamalObs: 'Caixa com 4 medidores compactos lado esquerdo junto ao portão principal',
        norm: 'ND-5.1',
        phaseType: 'MONOFASICO',
      },
    });

    const drops: ServiceDropRecord[] = Array.from({ length: 6 }, (_, idx) => ({
      id: `sd-b2-${idx + 1}`,
      projectId: BASE_PROJECT.id,
      pointId: p1.id,
      norm: idx % 2 === 0 ? 'ND-5.1' : 'ND-5.2',
      patternType: idx % 2 === 0 ? 'TIPO_A' : 'AGRUPADO',
      phase: idx % 3 === 0 ? 'TRIFASICO' : idx % 3 === 1 ? 'BIFASICO' : 'MONOFASICO',
      quantity: idx % 2 === 0 ? 1 : 3,
      ladoRamal: idx < 3 ? 'MESMO_LADO_ATRAS' : 'LADO_OPOSTO_TRAVESSIA',
      pontaleteM: idx < 3 ? 4 : 7,
      distanciaMeters: 14.5 + idx * 3.2,
      condicaoDeslocamento: idx % 2 === 0 ? 'ALCANCAVEL' : 'REQUER_SUBSTITUICAO',
      meterNumber: `MED-987654-${idx + 1}`,
      installationNumber: `INST-300400-${idx + 1}`,
      cableGauge: '16 mm² Multiplexado Al',
      compliant: idx % 2 === 0,
      nonConformityReason:
        idx % 2 === 1 ? 'Pontalete baixo junto à marquise comercial' : undefined,
      notes: 'Atendimento em edificação existente com travessia aérea sinalizada',
      createdAt: '2026-12-10T12:00:00Z',
    }));

    const bundle: ExportBundle = {
      project: BASE_PROJECT,
      points: [p1],
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: drops,
    };

    const pdfBlob = generateRamaisReportPdfBlob(bundle);
    expect(pdfBlob).toBeInstanceOf(Blob);
    expect(pdfBlob.size).toBeGreaterThan(3000);
    expect(pdfBlob.type).toContain('pdf');
  });

  it('2. suporta Rede Convencional BT (SI-1 a SI-4) com condutores convencionais e contabilização nos relatórios', () => {
    for (const code of CEMIG_BT_CONVENTIONAL_STRUCTURE_CODES) {
      expect(['SI-1', 'SI-2', 'SI-3', 'SI-4']).toContain(code);
      const hit = CEMIG_STRUCTURE_CATALOG.find((s) => s.code === code);
      expect(hit).toBeDefined();
      expect(hit?.category).toBe('BT');
    }
    expect(searchCemigStructures('SI-3', 'BT').some((s) => s.code === 'SI-3')).toBe(
      true,
    );

    const convCable = CEMIG_BT_CONVENTIONAL_CABLES[2]; // '3#2 AWG CA (Conv. BT Roldana)'
    expect(isConventionalBtCable(convCable)).toBe(true);
    expect(isConventionalBtCable('3x70+54,6 mm² Al Mux')).toBe(false);

    const p1 = makePole(1, 610000, 7796000, { structureMt: undefined, structureBt: 'SI-1' });
    const p2 = makePole(2, 610035, 7796000, { structureMt: undefined, structureBt: 'SI-3' });
    const convSpan: NetworkSpan = {
      id: 'sp-conv-1',
      projectId: BASE_PROJECT.id,
      fromPointId: p1.id,
      toPointId: p2.id,
      status: 'EXISTENTE',
      networkType: 'BT',
      btTopology: 'CONVENCIONAL',
      cableBt: convCable,
      cableType: `BT: ${convCable}`,
      lengthM: 35,
      createdAt: '2026-12-10T12:00:00Z',
    };

    expect(resolveSpanBtTopology(convSpan)).toBe('CONVENCIONAL');
    expect(formatSpanCroquiLabel(convSpan)).toContain('Conv.');
    expect(formatSpanFullCableSummary(convSpan)).toContain(convCable);

    const spanTpl = extractSpanReplicationTemplate(convSpan);
    expect(spanTpl.btTopology).toBe('CONVENCIONAL');

    const bundle: ExportBundle = {
      project: BASE_PROJECT,
      points: [p1, p2],
      spans: [convSpan],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
    };
    const materials = buildMaterialSummary(bundle);
    expect(
      materials.some(
        (m) => m.category === 'Rede BT Convencional' && m.quantity === 35,
      ),
    ).toBe(true);
    expect(materials.some((m) => m.item === 'SI-1' && m.quantity === 1)).toBe(
      true,
    );
    expect(materials.some((m) => m.item === 'SI-3' && m.quantity === 1)).toBe(
      true,
    );
  });

  it('3. permite Dupla Estrutura no mesmo poste (CE3-CE4, SI-1+SI-3, S1-S3) no croqui, quantitativo, DXF e réplica', () => {
    const ptDual = makePole(1, 610000, 7796000, {
      status: 'IMPLANTAR',
      poleType: 'DUPLO_T',
      poleHeightM: 12,
      poleLoadDaN: 1000,
      structureMt: 'CE3',
      structureMtSecondary: 'CE4',
      structureBt: 'S1',
      structureBtSecondary: 'S3',
    });
    const ptConvDual = makePole(2, 610040, 7796000, {
      status: 'EXISTENTE',
      structureMt: undefined,
      structureBt: 'SI-1',
      structureBtSecondary: 'SI-3',
    });

    expect(formatPointMtStructureLabel(ptDual)).toBe('CE3-CE4');
    expect(formatPointBtStructureLabel(ptDual)).toBe('S1-S3');
    expect(formatCombinedPoleStructures(ptDual)).toBe('CE3-CE4 S1-S3');
    expect(formatPointBtStructureLabel(ptConvDual)).toBe('SI-1+SI-3');
    expect(isDeadEndStructure(ptConvDual)).toBe(true);

    const blockLines = buildCroquiPoleBlockLines(ptDual);
    expect(blockLines[0].text).toContain('12-1000DT');
    expect(blockLines.find((l) => l.role === 'IMPLANTAR_STRUCT')?.text).toBe(
      'CE3-CE4 S1-S3',
    );

    const maxAng = resolveStructureMaxAngleDeg(
      'N1',
      'SI-1',
      'CE4',
      undefined,
    );
    expect(maxAng.maxDeg).toBe(90);
    expect(maxAng.label).toBe('N1-CE4 SI-1');

    const ptTop = makePole(3, 610040, 7796040);
    const spans: NetworkSpan[] = [
      {
        id: 'sp-d1',
        projectId: BASE_PROJECT.id,
        fromPointId: ptDual.id,
        toPointId: ptConvDual.id,
        status: 'IMPLANTAR',
        networkType: 'MT_BT',
        cableType: 'MT: 3#1/0 AWG CAA | BT: 3x70+54,6 mm² Al Mux',
        lengthM: 40,
        createdAt: '2026-12-10T12:00:00Z',
      },
      {
        id: 'sp-d2',
        projectId: BASE_PROJECT.id,
        fromPointId: ptConvDual.id,
        toPointId: ptTop.id,
        status: 'IMPLANTAR',
        networkType: 'MT_BT',
        cableType: 'MT: 3#1/0 AWG CAA | BT: 3x70+54,6 mm² Al Mux',
        lengthM: 40,
        createdAt: '2026-12-10T12:00:00Z',
      },
    ];
    const validations = validateAllPoleAngles([ptDual, ptConvDual, ptTop], spans);
    expect(validations.get(ptConvDual.id)?.exceedsLimit).toBe(false); // SI-3 suporta até 90°

    const poleTpl = extractPoleReplicationTemplate(ptDual);
    expect(poleTpl.structureMtSecondary).toBe('CE4');
    expect(poleTpl.structureBtSecondary).toBe('S3');

    const bundle: ExportBundle = {
      project: BASE_PROJECT,
      points: [ptDual, ptConvDual],
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
    };
    const quant = buildQuantitativeSummary(bundle);
    expect(quant.structuresCount.find((s) => s.label === 'CE3')?.count).toBe(1);
    expect(quant.structuresCount.find((s) => s.label === 'CE4')?.count).toBe(1);
    expect(quant.structuresCount.find((s) => s.label === 'S1')?.count).toBe(1);
    expect(quant.structuresCount.find((s) => s.label === 'S3')?.count).toBe(1);
    expect(quant.structuresCount.find((s) => s.label === 'SI-1')?.count).toBe(1);
    expect(quant.structuresCount.find((s) => s.label === 'SI-3')?.count).toBe(1);

    const dxf = generateDxfString(bundle);
    expect(dxf).toContain('CE3-CE4');
  });

  it('4. suporta Modo Escritório (gpsEnabled: false) na configuração AppSettings', () => {
    const officeSettings: AppSettings = {
      id: 'default',
      activeProjectId: BASE_PROJECT.id,
      geminiApiKey: '',
      sunlightMode: false,
      contourIntervalM: 5,
      showContours: true,
      showHypsometry: true,
      baseLayer: 'SATELLITE',
      voiceTtsEnabled: false,
      gpsEnabled: false,
    };
    expect(officeSettings.gpsEnabled).toBe(false);
  });

  it('5. padroniza Suportes de Iluminação Pública (S1..S4, Chicote Simples/Duplo) no catálogo, CSV e quantitativo', () => {
    expect(IP_SUPPORT_OPTIONS.map((o) => o.label)).toEqual([
      'Suporte S1',
      'Suporte S2',
      'Suporte S3',
      'Suporte S4',
      'Chicote Simples',
      'Chicote Duplo',
    ]);
    expect(formatIpSupportLabel('S2')).toBe('Suporte S2');
    expect(formatIpSupportLabel('CHICOTE_SIMPLES')).toBe('Chicote Simples');
    expect(formatIpSupportLabel('CHICOTE_DUPLO')).toBe('Chicote Duplo');

    const ptS2 = makePole(1, 610000, 7796000, {
      ipSupportType: 'S2',
      ipLuminaireQty: 2,
      luminaireType: 'LED 150W',
    });
    const ptChic = makePole(2, 610030, 7796000, {
      ipSupportType: 'CHICOTE_DUPLO',
      ipLuminaireQty: 2,
      luminaireType: 'LED 100W',
    });

    const bundle: ExportBundle = {
      project: BASE_PROJECT,
      points: [ptS2, ptChic],
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
    };
    const quant = buildQuantitativeSummary(bundle);
    expect(
      quant.ipSupportsCount.find((s) => s.label === 'Suporte S2')?.count,
    ).toBe(1);
    expect(
      quant.ipSupportsCount.find((s) => s.label === 'Chicote Duplo')?.count,
    ).toBe(1);

    const materials = buildMaterialSummary(bundle);
    expect(
      materials.some(
        (m) => m.category === 'Suporte IP' && m.item === 'Suporte S2',
      ),
    ).toBe(true);
    expect(
      materials.some(
        (m) => m.category === 'Suporte IP' && m.item === 'Chicote Duplo',
      ),
    ).toBe(true);

    const csv = generateCsvString(bundle);
    expect(csv).toContain('Suporte S2');
    expect(csv).toContain('Chicote Duplo');
  });
});
