import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { formatSpanCroquiLabel } from '../spanCables';
import {
  buildDefaultDimensions,
  defaultClearanceStamp,
} from '../clearanceTemplates';
import { generateDxfString } from '../exporters/dxfExporter';
import { generateKmlString, generateKmzBlob } from '../exporters/kmlExporter';
import {
  generateCsvString,
  generateXlsxUint8Array,
} from '../exporters/spreadsheetExporter';
import { generatePdfBlob } from '../exporters/pdfExporter';
import { generateDocxBlob } from '../exporters/docxExporter';
import type { ExportBundle } from '../exporters/types';

const SAMPLE_BUNDLE: ExportBundle = {
  project: {
    id: 'p1',
    name: 'Projeto Teste CEMIG',
    municipality: 'Belo Horizonte - MG',
    concessionaire: 'CEMIG-D',
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    centerLat: -19.9227,
    centerLng: -43.9451,
    createdAt: '2026-12-01T12:00:00Z',
    updatedAt: '2026-12-01T12:00:00Z',
  },
  points: [
    {
      id: 'pt1',
      projectId: 'p1',
      code: 'PT-001',
      sequenceNumber: 1,
      lat: -19.9227,
      lng: -43.9451,
      easting: 610382.12,
      northing: 7796512.44,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 870.5,
      elevationSource: 'MDE',
      accuracyM: 0.02,
      fixQuality: 'RTK_FIXED',
      status: 'IMPLANTAR',
      poleType: 'CIRCULAR',
      poleHeightM: 11,
      poleLoadDaN: 300,
      structureMt: 'N1',
      structureBt: 'SI-1',
      luminaireType: 'LED 150W',
      notes: 'Poste teste implantar',
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
    },
    {
      id: 'pt2',
      projectId: 'p1',
      code: 'PT-002',
      sequenceNumber: 2,
      lat: -19.9224,
      lng: -43.9448,
      easting: 610413.5,
      northing: 7796545.8,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 872.1,
      elevationSource: 'MDE',
      accuracyM: 0.02,
      fixQuality: 'RTK_FIXED',
      status: 'EXISTENTE',
      poleType: 'DUPLO_T',
      poleHeightM: 12,
      poleLoadDaN: 600,
      structureMt: 'CE3',
      notes: 'Existente manter',
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
    },
  ],
  spans: [
    {
      id: 'sp1',
      projectId: 'p1',
      fromPointId: 'pt1',
      toPointId: 'pt2',
      status: 'IMPLANTAR',
      networkType: 'MT_BT',
      cableMt: '3x1/0 AWG CAA',
      cableBt: '3x70+54,6 mm² Al Mux',
      cableType: 'MT: 3x1/0 AWG CAA | BT: 3x70+54,6 mm² Al Mux',
      lengthM: 45.8,
      createdAt: '2026-12-01T12:00:00Z',
    },
    {
      id: 'sp2',
      projectId: 'p1',
      fromPointId: 'pt1',
      toPointId: 'pt2',
      status: 'EXISTENTE',
      networkType: 'MT_BT',
      cableMt: '3x4/0 AWG CAA',
      cableBt: '3x35+54,6 mm² Al Mux',
      cableType: 'MT: 3x4/0 AWG CAA | BT: 3x35+54,6 mm² Al Mux',
      lengthM: 45.8,
      createdAt: '2026-12-01T12:00:00Z',
    },
  ],
  annotations: [],
  photos: [],
  prunings: [
    {
      id: 'pd1',
      projectId: 'p1',
      code: 'PD-001',
      species: 'Sibipiruna',
      treeSize: 'MEDIO',
      estimatedHeightM: 8.5,
      distanceMtM: 1.1,
      distanceBtM: 0.4,
      pruningType: 'PESADA',
      lat: -19.9225,
      lng: -43.9449,
      easting: 610400,
      northing: 7796530,
      elevation: 871,
      photoThumbnailDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
      notes: 'Interferência em BT',
      createdAt: '2026-12-01T12:00:00Z',
    },
  ],
  serviceDrops: [
    {
      id: 'sd1',
      projectId: 'p1',
      pointId: 'pt1',
      quantity: 2,
      phase: 'BIFASICO',
      cableGauge: '16 mm²',
      meterNumber: '123456',
      installationNumber: '3001122',
      compliant: true,
      patternType: 'TIPO_B',
      notes: 'OK',
      createdAt: '2026-12-01T12:00:00Z',
    },
  ],
  clearances: [
    {
      id: 'cl1',
      projectId: 'p1',
      code: 'AF-001',
      situationNumber: 2,
      title: 'Av. Afonso Pena, 1500',
      northRotationDeg: 0,
      flyingTapActive: false,
      formSide: 'Único',
      linkedPoles: { P1: 'pt1', P2: 'pt2' },
      anchorEasting: 610398,
      anchorNorthing: 7796529,
      anchorElevation: 871.3,
      anchorAzimuthDeg: 45,
      dimensions: {
        ...buildDefaultDimensions(2),
        d_rede_bt: 0.9,
        d_rede_mt: 1.7,
        d_avanco: 1.3,
      },
      stamp: defaultClearanceStamp('Eng. Havoc'),
      photos: [],
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
    },
  ],
};

describe('exporters (DXF, KML/KMZ, CSV/XLSX, PDF, DOCX)', () => {
  it('generates AutoCAD DXF with all 6 exact office blocks, SOLID fill, MT/BT span layers, and PODAS_ARBORIZACAO layer', () => {
    const dxf = generateDxfString(SAMPLE_BUNDLE);
    expect(dxf).toContain('SECTION');
    expect(dxf).toContain('CEMIG_IMPLANTAR');
    expect(dxf).toContain('CEMIG_EXISTENTE');
    expect(dxf).toContain('CEMIG_RETIRAR');
    expect(dxf).toContain('REDE_PROJETADA');
    expect(dxf).toContain('REDE_MT_EXISTENTE');
    expect(dxf).toContain('REDE_BT_EXISTENTE');
    expect(dxf).toContain('PODAS_ARBORIZACAO');
    expect(dxf).toContain('AFASTAMENTO_EDIFICACAO');
    expect(dxf).toContain('AF-001 SIT-02 | dBT=0.90m | dMT=1.70m');
    expect(dxf).toContain('POSTE_MADEIRA');
    expect(dxf).toContain('POSTE_DT_EXIST');
    expect(dxf).toContain('POSTE_CIRC_EXIST');
    expect(dxf).toContain('POSTE_REMOVER');
    expect(dxf).toContain('POSTE_NOVO');
    expect(dxf).toContain('ARVORE_PODA');
    expect(dxf).toContain('SOLID');
    expect(dxf).toContain('45.8m | MT: 3x1/0 AWG CAA | BT: 3x70+54,6 mm² Al Mux');
    expect(dxf).toContain('BT: 3x35+54,6 mm² Al Mux');
    expect(dxf).toContain('PD-001 | Sibipiruna - PESADA');
    expect(dxf).toContain('PT-001');
    expect(dxf).toContain('EOF');

    const croquiLbl = formatSpanCroquiLabel(SAMPLE_BUNDLE.spans[0]);
    expect(croquiLbl).toBe('45.8m | MT: 3x1/0 CAA | BT: 3x70+54,6 Mux');
  });

  it('generates KML and KMZ archive with embedded pruning photos', async () => {
    const kml = generateKmlString(SAMPLE_BUNDLE, true);
    expect(kml).toContain('<kml');
    expect(kml).toContain('PT-001');
    expect(kml).toContain('files/PD-001_poda.jpg');
    const kmz = await generateKmzBlob(SAMPLE_BUNDLE);
    expect(kmz.size).toBeGreaterThan(200);

    const zip = await JSZip.loadAsync(await kmz.arrayBuffer());
    expect(zip.file('doc.kml')).not.toBeNull();
    expect(zip.file('files/PD-001_poda.jpg')).not.toBeNull();
  });

  it('embeds point photos inside files/ in KMZ, includes technical details in description, and safely skips missing photos', async () => {
    const validJpg =
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    const bundleWithPhotos: ExportBundle = {
      ...SAMPLE_BUNDLE,
      points: [
        {
          ...SAMPLE_BUNDLE.points[0],
          transformerKva: 45,
          transformerCode: '419305-45',
          switchType: 'CHAVE_FUSIVEL',
          switchRating: '100A-10kA',
        },
        SAMPLE_BUNDLE.points[1],
      ],
      photos: [
        {
          id: 'ph-pt1-1',
          projectId: 'p1',
          pointId: 'pt1',
          dataUrl: validJpg,
          thumbnailDataUrl: '',
          caption: 'Vista geral do poste',
          createdAt: '2026-12-01T12:00:00Z',
          watermark: {
            projectName: 'Projeto Teste CEMIG',
            pointCode: 'PT-001',
            status: 'IMPLANTAR',
            easting: 610382.12,
            northing: 7796512.44,
            utmZone: 23,
            utmHemisphere: 'S',
            elevation: 870.5,
            elevationSource: 'MDE',
            lat: -19.9227,
            lng: -43.9451,
            accuracyM: 0.02,
            azimuthDeg: 0,
            capturedAt: '2026-12-01T12:00:00Z',
            notes: '',
          },
        },
        {
          id: 'ph-pt1-2',
          projectId: 'p1',
          pointId: 'pt1',
          dataUrl: validJpg,
          thumbnailDataUrl: '',
          caption: 'Placa de identificação',
          createdAt: '2026-12-01T12:01:00Z',
          watermark: {
            projectName: 'Projeto Teste CEMIG',
            pointCode: 'PT-001',
            status: 'IMPLANTAR',
            easting: 610382.12,
            northing: 7796512.44,
            utmZone: 23,
            utmHemisphere: 'S',
            elevation: 870.5,
            elevationSource: 'MDE',
            lat: -19.9227,
            lng: -43.9451,
            accuracyM: 0.02,
            azimuthDeg: 0,
            capturedAt: '2026-12-01T12:01:00Z',
            notes: '',
          },
        },
        {
          id: 'ph-pt2-missing',
          projectId: 'p1',
          pointId: 'pt2',
          dataUrl: 'file:///nonexistent.jpg',
          thumbnailDataUrl: '',
          createdAt: '2026-12-01T12:02:00Z',
          watermark: {
            projectName: 'Projeto Teste CEMIG',
            pointCode: 'PT-002',
            status: 'EXISTENTE',
            easting: 610413.5,
            northing: 7796545.8,
            utmZone: 23,
            utmHemisphere: 'S',
            elevation: 872.1,
            elevationSource: 'MDE',
            lat: -19.9224,
            lng: -43.9448,
            accuracyM: 0.02,
            azimuthDeg: 0,
            capturedAt: '2026-12-01T12:02:00Z',
            notes: '',
          },
        },
      ],
    };

    const kmz = await generateKmzBlob(bundleWithPhotos);
    const zip = await JSZip.loadAsync(await kmz.arrayBuffer());
    expect(zip.file('files/PT-001_1.jpg')).not.toBeNull();
    expect(zip.file('files/PT-001_2.jpg')).not.toBeNull();
    expect(zip.file('files/PT-002_1.jpg')).toBeNull();

    const docKml = await zip.file('doc.kml')!.async('text');
    expect(docKml).toContain(
      '<img src="files/PT-001_1.jpg" style="max-width:520px; width:100%; height:auto; margin-top:8px; border-radius:4px;" />',
    );
    expect(docKml).toContain(
      '<img src="files/PT-001_2.jpg" style="max-width:520px; width:100%; height:auto; margin-top:8px; border-radius:4px;" />',
    );
    expect(docKml).not.toContain('files/PT-002_1.jpg');
    expect(docKml).not.toContain('file://');
    expect(docKml).not.toContain('capacitor://');
    expect(docKml).not.toContain('content://');
    expect(docKml).not.toContain('blob:');

    expect(docKml).toContain('ID do Ponto:');
    expect(docKml).toContain('Material/Altura/Esforço:');
    expect(docKml).toContain('Estruturas MT/BT:');
    expect(docKml).toContain('Trafo/Chave:');
    expect(docKml).toContain('45 kVA (419305-45)');
    expect(docKml).toContain('IP:');
    expect(docKml).toContain('LED 150W');
    expect(docKml).toContain('UTM SIRGAS 2000 (23S):');
    expect(docKml).toContain('Observações:');
  });

  it('generates CSV and XLSX workbook with Cabo_MT and Cabo_BT columns', () => {
    const csv = generateCsvString(SAMPLE_BUNDLE);
    expect(csv).toContain('PT-001');
    expect(csv).toContain('IMPLANTAR');
    const xlsxBytes = generateXlsxUint8Array(SAMPLE_BUNDLE);
    expect(xlsxBytes.byteLength).toBeGreaterThan(1000);

    const wb = XLSX.read(xlsxBytes, { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.Vaos);
    expect(rows[0].Cabo_MT).toBe('3x1/0 AWG CAA');
    expect(rows[0].Cabo_BT).toBe('3x70+54,6 mm² Al Mux');
  });

  it('generates PDF and DOCX blobs', async () => {
    const pdf = generatePdfBlob(SAMPLE_BUNDLE);
    expect(pdf.size).toBeGreaterThan(1000);
    const docx = await generateDocxBlob(SAMPLE_BUNDLE);
    expect(docx.size).toBeGreaterThan(1000);
  });
});
