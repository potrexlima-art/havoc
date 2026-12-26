import { describe, expect, it } from 'vitest';
import { runPreClosureAudit, shouldAuditPrordr } from '../preClosureAudit';
import { formatCroquiIpInterventionTags } from '../remoCemigFormatting';
import type {
  HighwayOccupationRecord,
  NetworkSpan,
  Project,
  PruningRecord,
  ServiceDropRecord,
  SurveyPoint,
  TransmissionCrossingRecord,
} from '../../types/models';

const NOW = '2026-12-26T16:00:00.000Z';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'svc-audit-01',
    name: 'OS 900 - Teste Auditor',
    municipality: 'Belo Horizonte - MG',
    concessionaire: 'CEMIG-D',
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    centerLat: -19.92,
    centerLng: -43.94,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makePoint(
  overrides: Partial<SurveyPoint> & { id: string; code: string; sequenceNumber: number },
): SurveyPoint {
  return {
    projectId: 'svc-audit-01',
    lat: -19.92,
    lng: -43.94,
    easting: 610000 + overrides.sequenceNumber * 30,
    northing: 7796000,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850,
    elevationSource: 'GNSS',
    accuracyM: 1.2,
    fixQuality: 'GNSS',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    structureBt: 'SI-1',
    photos: [
      {
        id: `ph-${overrides.id}`,
        fileName: `${overrides.code}.jpg`,
        relativePath: `havoc_media/${overrides.code}.jpg`,
        timestamp: NOW,
        lat: -19.92,
        lng: -43.94,
      },
    ],
    notes: '',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeSpan(fromPointId: string, toPointId: string, lengthM = 30): NetworkSpan {
  return {
    id: `sp-${fromPointId}-${toPointId}`,
    projectId: 'svc-audit-01',
    fromPointId,
    toPointId,
    status: 'EXISTENTE',
    networkType: 'BT',
    cableType: '3x70+54,6 mm² Al Mux',
    lengthM,
    createdAt: NOW,
  };
}

const syncedMeta = {
  projectId: 'svc-audit-01',
  baseVersion: 1,
  remoteVersion: 1,
  lastSyncStatus: 'SYNCED' as const,
  localDirty: false,
  cachedLocally: true,
  uploadedMediaNames: ['PT-001.jpg', 'PT-002.jpg', 'PT-003.jpg'],
  pendingMediaNames: [],
  updatedAt: NOW,
};

describe('Projetos Especiais + Auditor Pré-Fechamento inteligente', () => {
  it('mantém PRORDR condicional: desligado em serviço comum e com Padrão/Outros isolado', () => {
    expect(shouldAuditPrordr({ project: makeProject() })).toBe(false);
    expect(
      shouldAuditPrordr({
        project: makeProject({ specialProjects: { padraoOutros: true } }),
      }),
    ).toBe(false);

    const commonReport = runPreClosureAudit({
      project: makeProject(),
      points: [
        makePoint({ id: 'p1', code: 'PT-001', sequenceNumber: 1 }),
        makePoint({ id: 'p2', code: 'PT-002', sequenceNumber: 2 }),
      ],
      spans: [makeSpan('p1', 'p2')],
      photos: [],
      driveMeta: syncedMeta,
      hasRemoteEntry: true,
    });
    expect(commonReport.categories.map((c) => c.id)).not.toContain('PRORDR_ISSUES');
    expect(commonReport.isClean).toBe(true);
  });

  it('ativa auditoria de PRORDR quando marcado em Projetos Especiais ou com travessia cadastrada', () => {
    expect(
      shouldAuditPrordr({ project: makeProject({ specialProjects: { travessiaDerDnit: true } }) }),
    ).toBe(true);
    expect(
      shouldAuditPrordr({ project: makeProject({ specialProjects: { travessiaLt: true } }) }),
    ).toBe(true);
    expect(
      shouldAuditPrordr({ project: makeProject({ specialProjects: { ferrovia: true } }) }),
    ).toBe(true);
    expect(
      shouldAuditPrordr({ project: makeProject({ specialProjects: { prordr: true } }) }),
    ).toBe(true);

    const hw: HighwayOccupationRecord = {
      id: 'hw-1',
      projectId: 'svc-audit-01',
      highwayName: 'BR-381',
      authority: 'DNIT',
      kmStart: '10',
      kmEnd: '10.2',
      roadWidthM: 7,
      shoulderWidthM: 2,
      domainStripWidthM: 40,
      occupationLengthM: 100,
      side: 'AMBOS',
      axisOffsetM: 0,
      linkedPointIds: [],
      notes: '',
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(shouldAuditPrordr({ project: makeProject(), highwayOccupations: [hw] })).toBe(true);

    const lt: TransmissionCrossingRecord = {
      id: 'lt-1',
      projectId: 'svc-audit-01',
      ltName: 'LT 138kV',
      ltVoltageKv: 138,
      distNetworkType: 'MT_13_8',
      ltLowerCableHeightM: 12,
      distCableHeightM: 6,
      crossingAngleDeg: 90,
      towerDistLeftM: 50,
      towerDistRightM: 50,
      hasGrounding: true,
      hasGuyWire: false,
      minRequiredClearanceM: 3,
      actualClearanceM: 6,
      isCompliant: true,
      linkedPointIds: [],
      notes: '',
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(shouldAuditPrordr({ project: makeProject(), transmissionCrossings: [lt] })).toBe(true);
  });

  it('detecta falta de caderneta PRORDR, RÉ diferente de 00°00′ e estação incompleta', () => {
    const missingBookReport = runPreClosureAudit({
      project: makeProject({ specialProjects: { prordr: true } }),
      points: [
        makePoint({ id: 'p1', code: 'PT-001', sequenceNumber: 1 }),
        makePoint({ id: 'p2', code: 'PT-002', sequenceNumber: 2 }),
      ],
      spans: [makeSpan('p1', 'p2')],
      photos: [],
      driveMeta: syncedMeta,
      hasRemoteEntry: true,
    });
    const missingBookCat = missingBookReport.categories.find((c) => c.id === 'PRORDR_ISSUES');
    expect(missingBookCat?.items.some((i) => i.detail.includes('Caderneta PRORDR'))).toBe(true);

    const badReReport = runPreClosureAudit({
      project: makeProject({
        specialProjects: { prordr: true },
        prordrRows: [
          {
            id: 'r1',
            stationCode: 'E1',
            stationEasting: 610000,
            stationNorthing: 7796000,
            stationElevationM: 850,
            instrumentHeightM: 1.5,
            targetCode: 'E0',
            sightKind: 'RE',
            azimuthDeg: 0,
            hzDeg: 1.5,
            hzDms: "01°30'",
            zenithDeg: 90,
            zenithDms: "90°00'",
            fsM: 1.6,
            fmM: 1.5,
            fiM: 1.4,
            horizontalDistM: 20,
            deltaZM: 0,
            targetEasting: 610020,
            targetNorthing: 7796000,
            targetElevationM: 850,
            description: '',
            notes: '',
          },
        ],
      }),
      points: [
        makePoint({ id: 'p1', code: 'PT-001', sequenceNumber: 1 }),
        makePoint({ id: 'p2', code: 'PT-002', sequenceNumber: 2 }),
      ],
      spans: [makeSpan('p1', 'p2')],
      photos: [],
      driveMeta: syncedMeta,
      hasRemoteEntry: true,
    });
    const badReCat = badReReport.categories.find((c) => c.id === 'PRORDR_ISSUES');
    expect(badReCat?.items.some((i) => i.detail.includes("00°00'"))).toBe(true);
    expect(badReCat?.items.some((i) => i.detail.includes('sem visada de VANTE'))).toBe(true);
  });

  it('detecta alertas de ramais, podas, sobreposição (< 0,5 m), dados técnicos, vão/Z e precisão', () => {
    const p1 = makePoint({
      id: 'p1',
      code: 'PT-001',
      sequenceNumber: 1,
      easting: 610000,
      northing: 7796000,
      elevation: 850,
      accuracyM: 15,
      poleHeightM: undefined,
      transformerKva: 75,
      photos: [],
    });
    const p2 = makePoint({
      id: 'p2',
      code: 'PT-002',
      sequenceNumber: 2,
      easting: 610000.2,
      northing: 7796000,
      elevation: 890,
      serviceDrop: { norm: 'ND-5.1', phaseType: 'MONOFASICO' },
    });
    const dropInvalidOrigin: ServiceDropRecord = {
      id: 'sd-1',
      projectId: 'svc-audit-01',
      pointId: 'missing-id',
      quantity: 1,
      phase: 'MONOFASICO',
      cableGauge: '',
      meterNumber: '',
      installationNumber: '',
      compliant: true,
      patternType: 'TIPO_A',
      notes: '',
      createdAt: NOW,
    };
    const pruning: PruningRecord = {
      id: 'pd-1',
      projectId: 'svc-audit-01',
      code: 'ARV-01',
      species: 'Ipê',
      treeSize: 'MEDIO',
      distanceMtM: 0,
      distanceBtM: 0,
      pruningType: 'LEVE',
      lat: -19.92,
      lng: -43.94,
      easting: 610005,
      northing: 7796005,
      elevation: 850,
      notes: '',
      createdAt: NOW,
    };

    const report = runPreClosureAudit({
      project: makeProject({ municipality: '' }),
      points: [p1, p2],
      spans: [makeSpan('p1', 'p2', 2)],
      photos: [],
      serviceDrops: [dropInvalidOrigin],
      prunings: [pruning],
      driveMeta: syncedMeta,
      hasRemoteEntry: true,
    });

    const ids = report.categories.map((c) => c.id);
    expect(ids).toContain('OVERLAPPING_POINTS');
    expect(ids).toContain('MISSING_POLE_SPECS');
    expect(ids).toContain('INCOMPLETE_EQUIPMENT_OR_IP');
    expect(ids).toContain('SERVICE_DROPS_ISSUES');
    expect(ids).toContain('PRUNINGS_ISSUES');
    expect(ids).toContain('SPAN_AND_ELEVATION_ISSUES');
    expect(ids).toContain('GNSS_ACCURACY_ISSUES');
    expect(ids).toContain('PROJECT_METADATA_ISSUES');
    expect(report.criticalCount).toBeGreaterThan(0);
    expect(report.warningCount).toBeGreaterThan(0);
    expect(report.totalIssues).toBe(report.criticalCount + report.warningCount);
  });
});

describe('Opções de troca de Iluminação Pública (IP) no Croqui', () => {
  it('retorna null para MANTER ou indefinido e etiquetas verde/vermelho para cada tipo de troca', () => {
    expect(formatCroquiIpInterventionTags({ ipInterventionType: undefined })).toBeNull();
    expect(formatCroquiIpInterventionTags({ ipInterventionType: 'MANTER' })).toBeNull();

    expect(
      formatCroquiIpInterventionTags({
        ipInterventionType: 'TROCA_LUMINARIA',
        luminaireType: 'VS 250W',
        luminaireNewType: 'LED 120W',
      }),
    ).toEqual({
      mode: 'TROCA_LUMINARIA',
      retirarText: 'RET LUM: VS 250W',
      instalarText: 'INST LUM: LED 120W',
    });

    expect(
      formatCroquiIpInterventionTags({
        ipInterventionType: 'TROCA_BRACO',
        luminaireArmSize: 'C',
        luminaireNewArmSize: 'L',
      }),
    ).toEqual({
      mode: 'TROCA_BRACO',
      retirarText: 'RET BRAÇO: C',
      instalarText: 'INST BRAÇO: L',
    });

    expect(
      formatCroquiIpInterventionTags({
        ipInterventionType: 'TROCA_AMBOS',
        luminaireType: 'VS 150W',
        luminaireArmSize: 'C',
        luminaireNewType: 'LED 100W',
        luminaireNewArmSize: 'M',
      }),
    ).toEqual({
      mode: 'TROCA_AMBOS',
      retirarText: 'RET IP: VS 150W C',
      instalarText: 'INST IP: LED 100W M',
    });
  });
});
