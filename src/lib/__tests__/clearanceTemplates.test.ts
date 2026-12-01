import { describe, expect, it } from 'vitest';
import {
  CLEARANCE_SITUATIONS,
  MIN_CLEARANCE_BT_M,
  MIN_CLEARANCE_MT_M,
  buildDefaultDimensions,
  computeClearanceFootprintUtm,
  defaultClearanceStamp,
  evaluateClearanceSafety,
  getClearanceSituation,
  parseSpokenDimension,
} from '../clearanceTemplates';
import { generateClearancePranchaPdfBlob } from '../exporters/clearancePdfExporter';
import type { ClearanceRecord, Project, SurveyPoint } from '../../types/models';

const TEST_PROJECT: Project = {
  id: 'p1',
  name: 'Projeto Teste Afastamento CEMIG',
  municipality: 'Belo Horizonte - MG',
  concessionaire: 'CEMIG-D',
  utmZone: 23,
  utmHemisphere: 'S',
  datum: 'SIRGAS 2000',
  centerLat: -19.9227,
  centerLng: -43.9451,
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-01T12:00:00Z',
};

const TEST_POINTS: SurveyPoint[] = [
  {
    id: 'pt1',
    projectId: 'p1',
    code: 'PT-01',
    sequenceNumber: 1,
    lat: -19.9227,
    lng: -43.9451,
    easting: 610380,
    northing: 7796510,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 870,
    elevationSource: 'MDE',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    notes: '',
    createdAt: '2026-12-01T12:00:00Z',
    updatedAt: '2026-12-01T12:00:00Z',
  },
  {
    id: 'pt2',
    projectId: 'p1',
    code: 'PT-02',
    sequenceNumber: 2,
    lat: -19.9225,
    lng: -43.9449,
    easting: 610412,
    northing: 7796528,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 871,
    elevationSource: 'MDE',
    accuracyM: 0.02,
    fixQuality: 'RTK_FIXED',
    status: 'EXISTENTE',
    poleType: 'DUPLO_T',
    poleHeightM: 12,
    poleLoadDaN: 600,
    notes: '',
    createdAt: '2026-12-01T12:00:00Z',
    updatedAt: '2026-12-01T12:00:00Z',
  },
];

describe('clearanceTemplates & CEMIG Situações 01-10', () => {
  it('defines all 10 CEMIG situations with correct Avanço, Flying-Tap and 2-form flags', () => {
    expect(CLEARANCE_SITUATIONS).toHaveLength(10);
    expect(CLEARANCE_SITUATIONS.map((s) => s.number)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);

    for (const sit of CLEARANCE_SITUATIONS) {
      expect(sit.hasAvanco).toBe(sit.number % 2 === 0);
      expect(sit.dimensions.length).toBeGreaterThanOrEqual(8);
    }

    expect(getClearanceSituation(5).hasFlyingTapOption).toBe(true);
    expect(getClearanceSituation(6).hasFlyingTapOption).toBe(true);
    expect(getClearanceSituation(7).requiresTwoForms).toBe(true);
    expect(getClearanceSituation(8).requiresTwoForms).toBe(true);
    expect(getClearanceSituation(9).layoutKind).toBe('CORNER_RODO_POSTE');
    expect(getClearanceSituation(10).hasFlyingTapOption).toBe(true);
    expect(getClearanceSituation(10).requiresTwoForms).toBe(true);
  });

  it('flags unsafe BT (< 1.0m) and MT (< 1.5m) clearances cleanly', () => {
    expect(MIN_CLEARANCE_BT_M).toBe(1.0);
    expect(MIN_CLEARANCE_MT_M).toBe(1.5);

    const safe = evaluateClearanceSafety({ d_rede_bt: 1.2, d_rede_mt: 1.8 });
    expect(safe.unsafe).toBe(false);
    expect(safe.alerts).toHaveLength(0);

    const unsafeBoth = evaluateClearanceSafety({
      d_rede_bt: 0.75,
      d_rede_mt: 1.1,
    });
    expect(unsafeBoth.btViolated).toBe(true);
    expect(unsafeBoth.mtViolated).toBe(true);
    expect(unsafeBoth.unsafe).toBe(true);
    expect(unsafeBoth.alerts).toHaveLength(2);
  });

  it('parses Portuguese voice dimension inputs accurately', () => {
    expect(parseSpokenDimension('um vírgula oitenta e cinco metros')).toBe(1.85);
    expect(parseSpokenDimension('dois ponto cinco')).toBe(2.5);
    expect(parseSpokenDimension('3,40 m')).toBe(3.4);
    expect(parseSpokenDimension('zero vírgula noventa')).toBe(0.9);
    expect(parseSpokenDimension('texto sem numero')).toBeNull();
  });

  it('computes UTM footprint with avanço polygon and exports valid A4 Landscape Prancha PDF blob', () => {
    const record: ClearanceRecord = {
      id: 'cl-test-1',
      projectId: 'p1',
      code: 'AF-001',
      situationNumber: 2,
      title: 'Rua da Bahia, 1200 - Centro',
      northRotationDeg: 35,
      flyingTapActive: false,
      formSide: 'Único',
      linkedPoles: { P1: 'pt1', P2: 'pt2' },
      anchorEasting: 610396,
      anchorNorthing: 7796519,
      anchorElevation: 870.5,
      anchorAzimuthDeg: 60,
      dimensions: {
        ...buildDefaultDimensions(2),
        d_rede_bt: 0.85,
        d_rede_mt: 1.65,
        d_avanco: 1.4,
      },
      stamp: defaultClearanceStamp('Eng. Teste'),
      photos: [],
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
    };

    const fp = computeClearanceFootprintUtm(record, TEST_POINTS);
    expect(fp.buildingPoly).toHaveLength(4);
    expect(fp.avancoPoly).toHaveLength(4);
    expect(fp.unsafe).toBe(true);
    expect(fp.summaryText).toContain('AF-001 SIT-02');

    const pdfBlob = generateClearancePranchaPdfBlob(
      TEST_PROJECT,
      record,
      TEST_POINTS,
    );
    expect(pdfBlob.size).toBeGreaterThan(1500);
  });
});
