import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  buildDefaultDimensions,
  defaultClearanceStamp,
} from '../clearanceTemplates';
import { computeSatelliteTileGrid } from '../croquiGeo';
import { generateClearancePranchaPdfBlob } from '../exporters/clearancePdfExporter';
import { generateDxfString } from '../exporters/dxfExporter';
import { buildServiceExportFilename } from '../exporters/exportFileHelper';
import { generatePdfBlob } from '../exporters/pdfExporter';
import { generateXlsxUint8Array } from '../exporters/spreadsheetExporter';
import type { ExportBundle } from '../exporters/types';
import type { ClearanceRecord } from '../../types/models';
import {
  SATELLITE_PROVIDERS,
  buildTileUrl,
  latLngToMercatorM,
  mercatorMToLatLng,
} from '../satelliteProviders';
import { parseVoiceCroquiCommand } from '../voiceParser';

const SAMPLE_CLEARANCE: ClearanceRecord = {
  id: 'cl-1',
  projectId: 'svc-01',
  code: 'AF-001',
  situationNumber: 1,
  title: 'Rua Principal, 42',
  northRotationDeg: 0,
  flyingTapActive: false,
  formSide: 'Único',
  linkedPoles: { P1: 'pt1' },
  anchorEasting: 620720.1,
  anchorNorthing: 7789650.2,
  anchorElevation: 820.5,
  anchorAzimuthDeg: 0,
  dimensions: buildDefaultDimensions(1),
  stamp: defaultClearanceStamp('Brayan Lima Silva'),
  photos: [],
  createdAt: '2026-12-01T12:00:00Z',
  updatedAt: '2026-12-01T12:00:00Z',
};

const SURVEYOR_BUNDLE: ExportBundle = {
  project: {
    id: 'svc-01',
    name: 'Extensão Rede Rural Nova Lima',
    serviceOrder: 'OS-2026-9914',
    municipality: 'Nova Lima - MG',
    concessionaire: 'CEMIG-D',
    feeder: 'NLIM-02',
    surveyor: {
      fullName: 'Brayan Lima Silva',
      title: 'Topógrafo Responsável',
      registryNumber: 'CFT-MG 987654-3',
      artTrtNumber: 'TRT-MG 2026001122',
      company: 'Havoc Topografia & Engenharia',
      fieldTeam: 'Equipe Alpha RTK',
      equipment: 'RTK CHC i73 + Havoc',
    },
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    centerLat: -19.985,
    centerLng: -43.846,
    createdAt: '2026-12-01T12:00:00Z',
    updatedAt: '2026-12-01T12:00:00Z',
  },
  points: [
    {
      id: 'pt1',
      projectId: 'svc-01',
      code: 'PT-001',
      sequenceNumber: 1,
      lat: -19.985,
      lng: -43.846,
      easting: 620720.1,
      northing: 7789650.2,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 820.5,
      elevationSource: 'RTK',
      accuracyM: 0.02,
      fixQuality: 'RTK_FIXED',
      status: 'EXISTENTE',
      poleType: 'CIRCULAR',
      poleHeightM: 11,
      poleLoadDaN: 300,
      transformerKva: 75,
      guyWireType: 'ANCORA_SOLO',
      guyWire: '2x Estai de âncora/solo',
      notes: 'Ponto com transformador',
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
    },
  ],
  spans: [],
  fences: [],
  annotations: [],
  photos: [],
  prunings: [],
  serviceDrops: [],
  clearances: [SAMPLE_CLEARANCE],
};

describe('Havoc critical updates (services, satellite Mercator, voice, surveyor exports)', () => {
  it('builds safe service-prefixed export filenames', () => {
    expect(buildServiceExportFilename('OS 4021 - Nova Lima', '', 'dxf')).toBe(
      'Havoc_os_4021_-_nova_lima.dxf',
    );
    expect(
      buildServiceExportFilename('Serviço 01 (Geral)', 'Prancha_AF01', '.pdf'),
    ).toBe('Havoc_servico_01_geral_prancha_af01.pdf');
  });

  it('defines Google Hybrid, Google Sat and Esri satellite providers up to zoom 23 with exact Mercator round-trip', () => {
    expect(SATELLITE_PROVIDERS.GOOGLE_HYBRID.urlTemplate).toContain('lyrs=y');
    expect(SATELLITE_PROVIDERS.GOOGLE_SAT.urlTemplate).toContain('lyrs=s');
    expect(SATELLITE_PROVIDERS.ESRI.urlTemplate).toContain('World_Imagery');
    expect(SATELLITE_PROVIDERS.GOOGLE_HYBRID.maxZoom).toBe(23);
    expect(SATELLITE_PROVIDERS.GOOGLE_SAT.maxZoom).toBe(23);
    expect(SATELLITE_PROVIDERS.ESRI.maxZoom).toBe(23);

    expect(buildTileUrl('GOOGLE_HYBRID', 20, 123, 456)).toBe(
      'https://mt1.google.com/vt/lyrs=y&x=123&y=456&z=20',
    );

    const orig = { lat: -19.9227, lng: -43.9451 };
    const m = latLngToMercatorM(orig.lat, orig.lng);
    const back = mercatorMToLatLng(m.mx, m.my);
    expect(back.lat).toBeCloseTo(orig.lat, 5);
    expect(back.lng).toBeCloseTo(orig.lng, 5);

    const tiles = computeSatelliteTileGrid(
      { minE: 610300, maxE: 610460, minN: 7796450, maxN: 7796600 },
      23,
      'S',
      710,
      'GOOGLE_HYBRID',
    );
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles[0].url).toContain('mt1.google.com/vt/lyrs=y');
    expect(tiles[0].nwMx).toBeLessThan(tiles[0].seMx);
    expect(tiles[0].nwMy).toBeGreaterThan(tiles[0].seMy);
  });

  it('parses natural PT-BR voice commands with meters, daN, trafo kVA and guy wires', () => {
    const parsed = parseVoiceCroquiCommand(
      'Poste circular 11 metros 300 daN existente com transformador de 75 kVA e 2 estais',
    );
    expect(parsed.matched).toBe(true);
    expect(parsed.poleType).toBe('CIRCULAR');
    expect(parsed.poleHeightM).toBe(11);
    expect(parsed.poleLoadDaN).toBe(300);
    expect(parsed.status).toBe('EXISTENTE');
    expect(parsed.transformerKva).toBe(75);
    expect(parsed.guyWireType).toBe('ANCORA_SOLO');
    expect(parsed.guyWire).toContain('2x');
  });

  it('embeds SurveyorProfile metadata across DXF, XLSX, technical PDF and CEMIG Prancha PDF', async () => {
    const dxf = generateDxfString(SURVEYOR_BUNDLE);
    expect(dxf).toContain('CEMIG_TEXTOS');
    expect(dxf).toContain('Brayan Lima Silva');
    expect(dxf).toContain('CFT-MG 987654-3');

    const xlsxBytes = generateXlsxUint8Array(SURVEYOR_BUNDLE);
    const wb = XLSX.read(xlsxBytes, { type: 'array' });
    const resumo = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets.Resumo,
    );
    expect(resumo[0].Topografo_Responsavel).toBe('Brayan Lima Silva');
    expect(resumo[0].CREA_CFT).toBe('CFT-MG 987654-3');
    expect(resumo[0].ART_TRT).toBe('TRT-MG 2026001122');

    const techPdf = generatePdfBlob(SURVEYOR_BUNDLE);
    expect(techPdf.size).toBeGreaterThan(1000);
    const techPdfBytes = await techPdf.text();
    expect(techPdfBytes).toContain('%PDF');

    const pranchaPdf = generateClearancePranchaPdfBlob(
      SURVEYOR_BUNDLE.project,
      SAMPLE_CLEARANCE,
      SURVEYOR_BUNDLE.points,
    );
    expect(pranchaPdf.size).toBeGreaterThan(1000);
    const pranchaPdfText = await pranchaPdf.text();
    expect(pranchaPdfText).toContain('%PDF');
  });
});
