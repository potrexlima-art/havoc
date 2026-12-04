import { describe, expect, it } from 'vitest';
import {
  buildRoadClearanceRows,
  collectProjectLuminaireLegend,
  formatPoleNumberBalloon,
  formatRemoEffortTag,
  formatRemoLuminaireTag,
  formatRemoPoleSpec,
} from '../remoCemigFormatting';
import { generateDxfString } from '../exporters/dxfExporter';
import { generatePdfBlob } from '../exporters/pdfExporter';
import type { ExportBundle } from '../exporters/types';
import type { Project, SurveyPoint } from '../../types/models';

const TEST_PROJECT: Project = {
  id: 'bet-2024-020',
  name: 'BET-2024-020 Remo',
  municipality: 'Betim - MG',
  concessionaire: 'CEMIG-D',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -19.9675,
  centerLng: -44.1982,
  roadProfile: {
    curbCondition: 'COM_MEIO_FIO',
    telecomImplication: true,
    telecomNotes: 'Uso mútuo Telecom no passeio direito',
  },
  createdAt: '2026-12-02T14:00:00Z',
  updatedAt: '2026-12-02T14:00:00Z',
};

describe('Remo/CEMIG Composite Formatting, Resilient DXF & Road Clearance Report', () => {
  it('formats pole specs, luminaire tags, balloons, efforts and IP legend accurately', () => {
    const pExist: SurveyPoint = {
      id: 'p1',
      projectId: TEST_PROJECT.id,
      code: 'PT-001',
      sequenceNumber: 1,
      lat: -19.9675,
      lng: -44.1982,
      easting: 0, // intentionally missing to test fallback conversion in DXF
      northing: NaN,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 785.2,
      elevationSource: 'MDE',
      accuracyM: 0.03,
      fixQuality: 'GNSS',
      status: 'EXISTENTE',
      poleType: 'DUPLO_T',
      poleHeightM: 11,
      poleLoadDaN: 300,
      luminaireCode: '60C-AB',
      transformerKva: 45,
      transformerCode: '11096-3-45kVA',
      switchType: 'CHAVE_FUSIVEL',
      switchRating: '100A-10kA-3H',
      resultantEffortDaN: 171.5,
      curbAlignment: 'ALINHADO',
      roadAxisOffsetM: 0.45,
      notes: '',
      createdAt: '2026-12-02T14:01:00Z',
      updatedAt: '2026-12-02T14:01:00Z',
    };
    expect(formatRemoPoleSpec(pExist)).toBe('11-300DT');
    expect(formatRemoLuminaireTag(pExist)).toBe('60C-AB');
    expect(formatRemoEffortTag(171.5)).toBe('171,5daN');
    expect(formatPoleNumberBalloon(1)).toBe('01');

    const legend = collectProjectLuminaireLegend([pExist]);
    expect(legend).toHaveLength(1);
    expect(legend[0].code).toBe('60C-AB');
    expect(legend[0].count).toBe(1);
  });

  it('produces valid AutoCAD R12/2000 DXF even with missing UTM, including LTYPE/STYLE/Remo tags', () => {
    const bundle: ExportBundle = {
      project: TEST_PROJECT,
      points: [
        {
          id: 'p1',
          projectId: TEST_PROJECT.id,
          code: 'PT-001',
          sequenceNumber: 1,
          lat: -19.9675,
          lng: -44.1982,
          easting: NaN, // triggers automatic Lat/Long -> UTM 23S conversion
          northing: 0,
          utmZone: 23,
          utmHemisphere: 'S',
          elevation: 785.0,
          elevationSource: 'GNSS',
          accuracyM: 0.05,
          fixQuality: 'GNSS',
          status: 'IMPLANTAR',
          poleType: 'CIRCULAR',
          poleHeightM: 11,
          poleLoadDaN: 300,
          structureMt: 'CE2',
          luminaireCode: '60C-AB',
          transformerKva: 45,
          transformerCode: '11096-3-45kVA',
          switchType: 'CHAVE_FUSIVEL',
          switchRating: '100A-10kA-3H',
          resultantEffortDaN: 171.5,
          curbAlignment: 'FORA_ALINHAMENTO',
          curbOffsetM: 1.2,
          notes: '',
          createdAt: '2026-12-02T14:01:00Z',
          updatedAt: '2026-12-02T14:01:00Z',
        },
        {
          id: 'p2',
          projectId: TEST_PROJECT.id,
          code: 'PT-002',
          sequenceNumber: 2,
          lat: -19.9672,
          lng: -44.1978,
          easting: 583920.5,
          northing: 7792010.4,
          utmZone: 23,
          utmHemisphere: 'S',
          elevation: 786.5,
          elevationSource: 'MDE',
          accuracyM: 0.02,
          fixQuality: 'RTK_FIXED',
          status: 'RETIRAR',
          poleType: 'DUPLO_T',
          poleHeightM: 11,
          poleLoadDaN: 300,
          removalReason: 'Poste retirado deteriorado',
          notes: '',
          createdAt: '2026-12-02T14:02:00Z',
          updatedAt: '2026-12-02T14:02:00Z',
        },
      ],
      spans: [
        {
          id: 'sp-1',
          projectId: TEST_PROJECT.id,
          fromPointId: 'p1',
          toPointId: 'p2',
          status: 'IMPLANTAR',
          networkType: 'MT_BT',
          cableType: '3#50+9,5',
          lengthM: 38.0,
          createdAt: '2026-12-02T14:03:00Z',
        },
      ],
      annotations: [],
      photos: [],
      prunings: [
        {
          id: 'pd-1',
          projectId: TEST_PROJECT.id,
          pointId: 'p1',
          code: 'PD-001',
          species: 'Sibipiruna',
          treeSize: 'MEDIO',
          distanceMtM: 1.2,
          distanceBtM: 0.4,
          pruningType: 'LEVE',
          lat: -19.9674,
          lng: -44.198,
          easting: 583900,
          northing: 7791990,
          elevation: 785,
          notes: 'Poda preventiva',
          createdAt: '2026-12-02T14:04:00Z',
        },
      ],
      serviceDrops: [],
    };

    const dxf = generateDxfString(bundle);
    expect(dxf).not.toContain('NaN');
    expect(dxf).toContain('TABLE\n2\nLTYPE');
    expect(dxf).toContain('TABLE\n2\nSTYLE');
    expect(dxf).toContain('ENDSEC\n0\nEOF');
    expect(dxf).toContain('11096-3-45kVA');
    expect(dxf).toContain('100A-10kA-3H');
    expect(dxf).toContain('60C-AB');
    expect(dxf).toContain('ESTRUTURAS_ENCABECAMENTO');
    expect(dxf).not.toContain('171,5daN');
    expect(dxf).toContain('11-300DT | Poste retirado deteriorado');
    expect(dxf).toContain('PODAR | PD-001');
  });

  it('replicates all collected poles into the Road Clearance table and PDF report', () => {
    const pt: SurveyPoint = {
      id: 'p1',
      projectId: TEST_PROJECT.id,
      code: 'PT-001',
      sequenceNumber: 1,
      lat: -19.9675,
      lng: -44.1982,
      easting: 583880.12,
      northing: 7791975.44,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 785.0,
      elevationSource: 'RTK',
      accuracyM: 0.02,
      fixQuality: 'RTK_FIXED',
      status: 'EXISTENTE',
      poleType: 'DUPLO_T',
      poleHeightM: 11,
      poleLoadDaN: 300,
      structureMt: 'U3.2',
      luminaireCode: '60C-AB',
      transformerKva: 45,
      hasSurgeArrester: true,
      grounding: true,
      curbAlignment: 'ALINHADO',
      roadAxisOffsetM: 0.45,
      notes: 'Poste OK',
      createdAt: '2026-12-02T14:01:00Z',
      updatedAt: '2026-12-02T14:01:00Z',
    };
    const bundle: ExportBundle = {
      project: TEST_PROJECT,
      points: [pt],
      spans: [],
      annotations: [],
      photos: [],
      prunings: [],
      serviceDrops: [],
    };
    const rows = buildRoadClearanceRows(TEST_PROJECT, [pt], []);
    expect(rows).toHaveLength(1);
    expect(rows[0].poleAndStructure).toContain('11-300DT');
    expect(rows[0].curbOffsetAndAlignment).toContain('0.45 m');
    expect(rows[0].equipmentIpAndNotes).toContain('IP: 60C-AB');

    const pdf = generatePdfBlob(bundle);
    expect(pdf).toBeInstanceOf(Blob);
    expect(pdf.size).toBeGreaterThan(1500);
  });
});
