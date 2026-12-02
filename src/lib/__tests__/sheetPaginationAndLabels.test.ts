import { describe, expect, it } from 'vitest';
import type { Project, SurveyPoint } from '../../types/models';
import { formatPoleCurbClearanceTag } from '../remoCemigFormatting';
import { planRealScaleSheets } from '../sheetPagination';
import { generateMultiSheetCroquiPdfBlob } from '../exporters/croquiA4Exporter';
import { generateDxfString } from '../exporters/dxfExporter';
import type { ExportBundle } from '../exporters/types';

function makePole(
  idx: number,
  easting: number,
  northing: number,
  extra: Partial<SurveyPoint> = {},
): SurveyPoint {
  return {
    id: `pt-${idx}`,
    projectId: 'p-pag',
    code: `PT-${String(idx).padStart(3, '0')}`,
    sequenceNumber: idx,
    lat: -19.92,
    lng: -43.94,
    easting,
    northing,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 800,
    elevationSource: 'MDE',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: idx % 2 === 0 ? 'IMPLANTAR' : 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    notes: '',
    createdAt: '2026-12-02T12:00:00Z',
    updatedAt: '2026-12-02T12:00:00Z',
    ...extra,
  };
}

const BASE_PROJECT: Project = {
  id: 'p-pag',
  name: 'Alimentador Remo BET-2024-020',
  concessionaire: 'CEMIG-D',
  municipality: 'Betim - MG',
  responsibleEngineer: 'Eng. Topografia',
  crea: 'CREA-MG 12345',
  datum: 'SIRGAS 2000',
  utmZone: 23,
  utmHemisphere: 'S',
  centerLat: -19.92,
  centerLng: -43.94,
  createdAt: '2026-12-02T12:00:00Z',
  updatedAt: '2026-12-02T12:00:00Z',
};

describe('Curb labels & Real-Scale Sheet Pagination (Remo/CEMIG 1:1.000)', () => {
  it('formats draggable curb alignment and offset callouts accurately', () => {
    const outOfAlign = makePole(1, 583800, 7791900, {
      curbAlignment: 'FORA_ALINHAMENTO',
      curbCorrectionDirection: 'Recuar',
      curbOffsetM: 0.85,
    });
    expect(formatPoleCurbClearanceTag(outOfAlign)).toEqual({
      text: 'Fora do alinhamento — Recuar 0,85m',
      isAlert: true,
    });

    const normalOffset = makePole(2, 583840, 7791900, {
      curbAlignment: 'ALINHADO',
      roadAxisOffsetM: 1.5,
    });
    expect(formatPoleCurbClearanceTag(normalOffset)).toEqual({
      text: 'Afastamento meio-fio: 1,50m',
      isAlert: false,
    });

    const noCurb = makePole(3, 583880, 7791900, {
      curbAlignment: 'SEM_MEIO_FIO',
    });
    expect(formatPoleCurbClearanceTag(noCurb)).toEqual({
      text: 'Sem meio-fio',
      isAlert: false,
    });

    const plain = makePole(4, 583920, 7791900);
    expect(formatPoleCurbClearanceTag(plain)).toBeNull();
  });

  it('auto-selects smallest sheet format (A4 -> A3 -> A2 -> A1) at 1:1.000 real scale', () => {
    const planA4 = planRealScaleSheets({
      project: BASE_PROJECT,
      points: [makePole(1, 583800, 7791900), makePole(2, 583920, 7791940)],
      scaleDenom: 1000,
      formatRule: 'AUTO',
    });
    expect(planA4.format).toBe('A4');
    expect(planA4.sheets).toHaveLength(1);
    expect(planA4.sheets[0].sheetCode).toBe('01/01');

    // ~340m x 120m -> exceeds A4 (269m x 152m), fits cleanly inside A3 (392m x 239m)
    const planA3 = planRealScaleSheets({
      project: BASE_PROJECT,
      points: [makePole(1, 583800, 7791900), makePole(2, 584140, 7792020)],
      scaleDenom: 1000,
      formatRule: 'AUTO',
    });
    expect(planA3.format).toBe('A3');
    expect(planA3.sheets).toHaveLength(1);

    // ~480m x 280m -> exceeds A3, fits inside A2 (566m x 362m)
    const planA2 = planRealScaleSheets({
      project: BASE_PROJECT,
      points: [makePole(1, 583800, 7791900), makePole(2, 584280, 7792180)],
      scaleDenom: 1000,
      formatRule: 'AUTO',
    });
    expect(planA2.format).toBe('A2');
    expect(planA2.sheets).toHaveLength(1);

    // ~680m x 420m -> fits inside A1 (813m x 536m)
    const planA1 = planRealScaleSheets({
      project: BASE_PROJECT,
      points: [makePole(1, 583800, 7791900), makePole(2, 584480, 7792320)],
      scaleDenom: 1000,
      formatRule: 'AUTO',
    });
    expect(planA1.format).toBe('A1');
    expect(planA1.sheets).toHaveLength(1);
  });

  it('articulates a 1,100 m corridor into sequential A4 sheets with 10% overlap and cut labels', () => {
    const poles: SurveyPoint[] = [];
    for (let i = 0; i <= 22; i++) {
      poles.push(makePole(i + 1, 583800 + i * 50, 7791900 + Math.sin(i * 0.3) * 15));
    }

    const plan = planRealScaleSheets({
      project: BASE_PROJECT,
      points: poles,
      scaleDenom: 1000,
      formatRule: 'A4',
    });

    expect(plan.scaleLabel).toBe('1:1.000');
    expect(plan.overlapPct).toBe(10);
    expect(plan.sheets.length).toBeGreaterThanOrEqual(4);

    const totalStr = String(plan.sheets.length).padStart(2, '0');
    expect(plan.sheets[0].sheetCode).toBe(`01/${totalStr}`);
    expect(plan.sheets[0].nextSheet?.label).toBe('CONTINUA NA FOLHA 02');
    expect(plan.sheets[1].prevSheet?.label).toBe('CONTINUAÇÃO DA FOLHA 01');

    // Every single pole must fall inside at least one articulated sheet frame
    for (const p of poles) {
      const covered = plan.sheets.some(
        (sh) =>
          p.easting >= sh.minE &&
          p.easting <= sh.maxE &&
          p.northing >= sh.minN &&
          p.northing <= sh.maxN,
      );
      expect(covered).toBe(true);
    }

    // Multi-page PDF export generates valid Blob
    const pdfBlob = generateMultiSheetCroquiPdfBlob(
      plan.sheets.map((sh) => ({
        imageDataUrl: '',
        options: {
          project: BASE_PROJECT,
          sheetFormat: sh.format,
          orientation: sh.orientation,
          marginMm: 10,
          includeCemigStamp: true,
          dpi: 300,
          scaleLabel: plan.scaleLabel,
          sheetLabel: sh.sheetCode,
        },
      })),
    );
    expect(pdfBlob).toBeInstanceOf(Blob);
    expect(pdfBlob.size).toBeGreaterThan(800);
  });

  it('exports displaced labels with leader lines and articulated sheet frames into .DXF without NaN', () => {
    const p1 = makePole(1, 583800, 7791900, { roadAxisOffsetM: 1.5 });
    const p2 = makePole(2, 584350, 7791900, {
      curbAlignment: 'FORA_ALINHAMENTO',
      curbCorrectionDirection: 'Recuar',
      curbOffsetM: 0.7,
    });
    const projectWithOffsets: Project = {
      ...BASE_PROJECT,
      croquiSettings: {
        basemapMode: 'SATELLITE',
        satOpacity: 0.8,
        showGrid: true,
        showPrunings: true,
        showClearances: true,
        exportMode: 'AUTO_SCALE',
        exportScaleDenom: 1000,
        exportFormatRule: 'A4',
        labelOffsets: {
          'pole:pt-1': { dx: 30, dy: -20, dE: 8.5, dN: 4.2 },
          'curb:pt-1': { dx: 24, dy: 20, dE: 6.0, dN: -5.0 },
          'span:sp-1': { dx: 18, dy: -18, dE: 4.0, dN: 3.5 },
        },
      },
    };

    const plan = planRealScaleSheets({
      project: projectWithOffsets,
      points: [p1, p2],
      scaleDenom: 1000,
      formatRule: 'A4',
    });

    const bundle: ExportBundle = {
      project: projectWithOffsets,
      points: [p1, p2],
      spans: [
        {
          id: 'sp-1',
          projectId: 'p-pag',
          fromPointId: 'pt-1',
          toPointId: 'pt-2',
          status: 'IMPLANTAR',
          networkType: 'MT_BT',
          cableMt: '3#50',
          cableBt: '3#70+54,6',
          cableType: 'MT: 3#50 | BT: 3#70+54,6',
          lengthM: 550,
          createdAt: '2026-12-02T12:00:00Z',
        },
      ],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
      articulationSheets: plan.sheets,
    };

    const dxf = generateDxfString(bundle);
    expect(dxf).not.toContain('NaN');
    expect(dxf).toContain('PRANCHAS_ARTICULACAO');
    expect(dxf).toContain('CONTINUA NA FOLHA 02');
    expect(dxf).toContain('Afastamento meio-fio: 1,50m');
    expect(dxf).toContain('Fora do alinhamento - Recuar 0,70m');
    expect(dxf).toContain('FOLHA: 01/');
  });
});
