import { describe, expect, it } from 'vitest';
import { jsPDF } from 'jspdf';
import {
  NO_STRUCTURE_VALUE,
  buildCroquiPoleBlockLines,
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
  isNoStructureValue,
} from '../remoCemigFormatting';
import {
  CABLE_TBD_OPTION_LABEL,
  CABLE_TBD_REPORT_LABEL,
  CABLE_TBD_VALUE,
  buildCombinedCableType,
  formatCableForReport,
  formatSpanCroquiLabel,
  formatSpanFullCableSummary,
  resolveSpanCables,
} from '../spanCables';
import { resolveLabelWorldOffset } from '../croquiViewport';
import { drawFenceSegmentPdf } from '../exporters/pdfFenceRenderer';
import { generateCroquiMultipagePdfSync } from '../exporters/croquiPdfGenerator';
import { generatePdfBlob } from '../exporters/pdfExporter';
import { generateTechnicalQuantitativePdfBlob } from '../exporters/completePackageExporter';
import type { ExportBundle } from '../exporters/types';
import type { NetworkSpan, SurveyPoint } from '../../types/models';

function buildTestBundle(): ExportBundle {
  const project: ExportBundle['project'] = {
    id: 'proj-4items',
    name: 'Projeto 4 Ajustes CEMIG',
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
        'pole:pt-1': {
          worldOffsetX: 6,
          worldOffsetY: 4,
          align: 'center',
          rotation: 15,
          isManuallyPositioned: true,
        },
        'counterpole:pt-cp': {
          worldOffsetX: 3,
          worldOffsetY: -2,
          align: 'right',
          rotation: -30,
          isManuallyPositioned: true,
        },
      },
    },
  };

  const points: SurveyPoint[] = [
    {
      id: 'pt-1',
      projectId: project.id,
      code: 'PT-001',
      sequenceNumber: 1,
      poleType: 'DUPLO_T',
      poleHeightM: 12,
      poleLoadDaN: 600,
      status: 'IMPLANTAR',
      structureMt: NO_STRUCTURE_VALUE,
      structureBt: NO_STRUCTURE_VALUE,
      plannedCable: CABLE_TBD_VALUE,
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
      structureMt: 'N1',
      structureBt: NO_STRUCTURE_VALUE,
      lat: -19.9,
      lng: -43.899,
      easting: 610045,
      northing: 7799015,
      utmZone: 23,
      utmHemisphere: 'S',
      notes: '',
      elevation: 851,
      elevationSource: 'RTK',
      accuracyM: 0.02,
      fixQuality: 'GNSS',
      createdAt: '2026-01-01T10:05:00.000Z',
      updatedAt: '2026-01-01T10:05:00.000Z',
    },
    {
      id: 'pt-cp',
      projectId: project.id,
      code: 'CP-001',
      sequenceNumber: 3,
      poleType: 'CIRCULAR',
      poleHeightM: 9,
      poleLoadDaN: 150,
      status: 'IMPLANTAR',
      isCounterPole: true,
      counterPoleTargetId: 'pt-1',
      counterPoleTieType: 'CRUZETA_A_POSTE',
      lat: -19.9001,
      lng: -43.9001,
      easting: 609990,
      northing: 7798992,
      utmZone: 23,
      utmHemisphere: 'S',
      notes: '',
      elevation: 849.5,
      elevationSource: 'RTK',
      accuracyM: 0.02,
      fixQuality: 'GNSS',
      createdAt: '2026-01-01T10:06:00.000Z',
      updatedAt: '2026-01-01T10:06:00.000Z',
    },
  ];

  const spans: NetworkSpan[] = [
    {
      id: 'sp-1',
      projectId: project.id,
      fromPointId: 'pt-1',
      toPointId: 'pt-2',
      lengthM: 47.4,
      status: 'IMPLANTAR',
      networkType: 'MT_BT',
      cableMt: CABLE_TBD_VALUE,
      cableBt: CABLE_TBD_VALUE,
      cableType: buildCombinedCableType('MT_BT', CABLE_TBD_VALUE, CABLE_TBD_VALUE),
      createdAt: '2026-01-01T10:07:00.000Z',
    },
  ];

  return {
    project,
    points,
    spans,
    fences: [
      {
        id: 'fn-1',
        projectId: project.id,
        fromPointId: 'pt-1',
        toPointId: 'pt-2',
        fenceType: 'FAF',
        wireCount: 5,
        lengthM: 47.4,
        status: 'IMPLANTAR',
        notes: 'Cerca divisa',
        createdAt: '2026-01-01T10:08:00.000Z',
      },
      {
        id: 'fn-2',
        projectId: project.id,
        fromPointId: 'pt-2',
        toPointId: 'pt-cp',
        fenceType: 'FAL',
        wireCount: 4,
        lengthM: 59.6,
        status: 'EXISTENTE',
        notes: '',
        createdAt: '2026-01-01T10:09:00.000Z',
      },
    ],
    annotations: [],
    photos: [],
    prunings: [],
    serviceDrops: [],
  };
}

describe('Ajustes: Sem Estrutura, Cabo A Definir, Cerca com X no PDF e Rótulos', () => {
  it('omite completamente MT e BT no croqui quando marcado "Não existe estrutura"', () => {
    expect(isNoStructureValue(NO_STRUCTURE_VALUE)).toBe(true);
    expect(isNoStructureValue('Não existe estrutura')).toBe(true);
    expect(isNoStructureValue('')).toBe(true);
    expect(isNoStructureValue('N1')).toBe(false);

    const bundle = buildTestBundle();
    const pt1 = bundle.points[0];
    expect(formatPointMtStructureLabel(pt1)).toBe('');
    expect(formatPointBtStructureLabel(pt1)).toBe('');

    const lines1 = buildCroquiPoleBlockLines(pt1);
    expect(lines1.some((l) => l.role === 'IMPLANTAR_STRUCT')).toBe(false);
    expect(lines1.map((l) => l.text).join(' ')).not.toMatch(/NAO_EXISTE|Não existe|\bN1\b|null|undefined|(^|\s)-(\s|$)/);

    const pt2 = bundle.points[1];
    const lines2 = buildCroquiPoleBlockLines(pt2);
    expect(lines2.find((l) => l.role === 'SUBTITLE')?.text).toBe('N1');
  });

  it('formata "A ser definido pelo projetista" como "A definir" em relatórios e croqui', () => {
    expect(formatCableForReport(CABLE_TBD_VALUE)).toBe(CABLE_TBD_REPORT_LABEL);
    expect(formatCableForReport(CABLE_TBD_OPTION_LABEL)).toBe(CABLE_TBD_REPORT_LABEL);

    const bundle = buildTestBundle();
    const sp = bundle.spans[0];
    expect(sp.cableType).toBe('MT: A definir | BT: A definir');
    expect(resolveSpanCables(sp)).toEqual({
      mt: 'A definir',
      bt: 'A definir',
    });
    expect(formatSpanFullCableSummary(sp)).toBe('MT: A definir | BT: A definir');
    expect(formatSpanCroquiLabel(sp)).toBe('47.4m | MT: A definir | BT: A definir');
  });

  it('desenha cerca FAF e FAL com marcadores X no PDF sem erros', () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    expect(() => {
      drawFenceSegmentPdf(doc, 10, 20, 85, 55, 'FAF', [239, 68, 68]);
      drawFenceSegmentPdf(doc, 15, 70, 90, 70, 'FAL', [29, 78, 216]);
      drawFenceSegmentPdf(doc, 10, 10, 10.2, 10.1, 'FAF', [180, 83, 9]);
    }).not.toThrow();
  });

  it('preserva align e rotation em resolveLabelWorldOffset e mantém compatibilidade legada', () => {
    const bundle = buildTestBundle();
    const cpOff = resolveLabelWorldOffset(
      bundle.project.croquiSettings?.labelOffsets?.['counterpole:pt-cp'],
    );
    expect(cpOff.align).toBe('right');
    expect(cpOff.rotation).toBe(-30);
    expect(cpOff.hasCustomStyle).toBe(true);
    expect(cpOff.worldOffsetX).toBe(3);

    const legacy = resolveLabelWorldOffset({ dE: 4, dN: -2 });
    expect(legacy.align).toBeUndefined();
    expect(legacy.rotation).toBeUndefined();
    expect(legacy.hasCustomStyle).toBe(false);
    expect(legacy.worldOffsetX).toBe(4);
  });

  it('gera PDFs do croqui, técnico e quantitativo com os 4 ajustes integrados', () => {
    const bundle = buildTestBundle();
    const croquiPdf = generateCroquiMultipagePdfSync(bundle, {
      mode: 'WHITE_CAD',
    });
    expect(croquiPdf.blob.size).toBeGreaterThan(1000);

    const techPdf = generatePdfBlob(bundle);
    expect(techPdf.size).toBeGreaterThan(1000);

    const quantPdf = generateTechnicalQuantitativePdfBlob(bundle);
    expect(quantPdf.size).toBeGreaterThan(1000);
  });
});
