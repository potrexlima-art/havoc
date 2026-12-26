import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  areCroquiWorkspacePropsEqual,
  buildPoleRenderMetaMap,
  type CroquiMemoRelevantProps,
} from '../croquiRenderMemo';
import type { Project, SurveyPoint } from '../../types/models';

const NOW = '2026-12-26T17:00:00.000Z';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'svc-perf-01',
    name: 'OS 700 - Teste Perf',
    municipality: 'Belo Horizonte - MG',
    concessionaire: 'CEMIG-D',
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    centerLat: -19.92,
    centerLng: -43.94,
    croquiSettings: {
      basemapMode: 'SATELLITE',
      satOpacity: 0.78,
      showGrid: true,
      showPrunings: true,
      showClearances: true,
      zoom: 1,
      panDE: 0,
      panDN: 0,
      labelScale: 1,
      symbolScale: 1,
    },
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeBaseProps(overrides: Partial<CroquiMemoRelevantProps> = {}): CroquiMemoRelevantProps {
  return {
    project: makeProject(),
    points: [],
    spans: [],
    fences: [],
    manualSketches: [],
    vectorDrawings: [],
    technicalSections: [],
    cemigBlocks: [],
    annotations: [],
    prunings: [],
    clearances: [],
    dem: null,
    sunlightMode: false,
    tabletRamSaverMode: false,
    satelliteProvider: 'GOOGLE_HYBRID',
    lastSpanTemplate: null,
    repeatLastSpanContinuous: false,
    ...overrides,
  };
}

function makePoint(
  overrides: Partial<SurveyPoint> & { id: string; code: string },
): SurveyPoint {
  return {
    projectId: 'svc-perf-01',
    sequenceNumber: 1,
    lat: -19.92,
    lng: -43.94,
    easting: 610000,
    northing: 7796000,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 850,
    elevationSource: 'GNSS',
    accuracyM: 1,
    fixQuality: 'GNSS',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    notes: '',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('Otimizações de performance do Croqui', () => {
  it('ignora updates transitórios de sync/timestamp/camera-echo no comparator memo', () => {
    const base = makeBaseProps();
    const withSyncBump: CroquiMemoRelevantProps = {
      ...base,
      project: {
        ...base.project,
        updatedAt: '2026-12-26T17:05:00.000Z',
        driveFolderId: 'folder-xyz',
        croquiSettings: {
          ...base.project.croquiSettings!,
          zoom: 2.5,
          panDE: 12.3,
          panDN: -4.8,
        },
      },
    };
    expect(areCroquiWorkspacePropsEqual(base, withSyncBump)).toBe(true);

    expect(
      areCroquiWorkspacePropsEqual(base, {
        ...base,
        points: [makePoint({ id: 'p1', code: 'PT-001' })],
      }),
    ).toBe(false);

    expect(
      areCroquiWorkspacePropsEqual(base, {
        ...base,
        project: {
          ...base.project,
          croquiSettings: {
            ...base.project.croquiSettings!,
            labelScale: 1.3,
          },
        },
      }),
    ).toBe(false);

    expect(
      areCroquiWorkspacePropsEqual(base, {
        ...base,
        project: {
          ...base.project,
          croquiSettings: {
            ...base.project.croquiSettings!,
            basemapMode: 'CAD_CLEAN',
          },
        },
      }),
    ).toBe(false);
  });

  it('pré-calcula metadados de IP verde/vermelho e blocos de poste em passagem única', () => {
    const pts = [
      makePoint({
        id: 'p1',
        code: 'PT-001',
        ipInterventionType: 'TROCA_LUMINARIA',
        luminaireType: 'VS 250W',
        luminaireNewType: 'LED 120W',
      }),
      makePoint({
        id: 'p2',
        code: 'PT-002',
        ipInterventionType: 'TROCA_BRACO',
        luminaireArmSize: 'C',
        luminaireNewArmSize: 'L',
      }),
      makePoint({
        id: 'p3',
        code: 'PT-003',
        ipInterventionType: 'TROCA_AMBOS',
        luminaireType: 'VS 150W',
        luminaireArmSize: 'C',
        luminaireNewType: 'LED 100W',
        luminaireNewArmSize: 'M',
      }),
    ];

    const map = buildPoleRenderMetaMap(pts);
    expect(map.get('p1')?.ipSwap?.retirarText).toBe('RET LUM: VS 250W');
    expect(map.get('p1')?.ipSwap?.instalarText).toBe('INST LUM: LED 120W');
    expect(map.get('p1')?.lumInfo).toBeUndefined();
    expect(map.get('p2')?.ipSwap?.retirarText).toBe('RET BRAÇO: C');
    expect(map.get('p2')?.ipSwap?.instalarText).toBe('INST BRAÇO: L');
    expect(map.get('p3')?.ipSwap?.retirarText).toBe('RET IP: VS 150W C');
    expect(map.get('p3')?.ipSwap?.instalarText).toBe('INST IP: LED 100W M');
    expect(map.get('p1')?.boxW).toBeGreaterThanOrEqual(76);
    expect(map.get('p1')?.ipSwapW).toBeGreaterThanOrEqual(76);
  });

  it('garante que CroquiWorkspace não importa nem executa o Auditor Pré-Fechamento', () => {
    const src = readFileSync(
      resolve(process.cwd(), 'src/components/CroquiWorkspace.tsx'),
      'utf8',
    );
    expect(src).not.toContain('runPreClosureAudit');
    expect(src).not.toContain('shouldAuditPrordr');
    expect(src).not.toContain('setIsInteracting(');
    expect(src).not.toContain('<IpInterventionCroquiSymbol');
    expect(src).toContain('ipSwap.retirarText');
    expect(src).toContain('ipSwap.instalarText');
    expect(src).toContain("touchAction: 'pan-x'");
    expect(src).toContain('isUtmBoundsContained');
  });
});
