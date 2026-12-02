import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  computeA4CanvasDimensions,
  generateCroquiA4PdfBlob,
} from '../exporters/croquiA4Exporter';
import { generateDxfString } from '../exporters/dxfExporter';
import { generatePdfBlob } from '../exporters/pdfExporter';
import {
  collectAllProjectPhotos,
  generatePhotosZipBlob,
} from '../exporters/photoGalleryExporter';
import { generateXlsxUint8Array } from '../exporters/spreadsheetExporter';
import type { ExportBundle } from '../exporters/types';
import { parseVoiceCroquiCommand } from '../voiceParser';
import { normalizeFieldSpeechTranscript } from '../voiceRecognitionService';

const TINY_JPEG =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

const INSPECTION_BUNDLE: ExportBundle = {
  project: {
    id: 'proj-insp-01',
    name: 'Inspeção Estrutural Centro',
    serviceOrder: 'OS-2026-8801',
    municipality: 'Belo Horizonte - MG',
    concessionaire: 'CEMIG-D',
    surveyor: {
      fullName: 'Brayan Lima Silva',
      title: 'Topógrafo Responsável',
      registryNumber: 'CFT-MG 112233',
      artTrtNumber: 'TRT-2026-88',
      company: 'Havoc Topografia',
      fieldTeam: 'Equipe 01',
      equipment: 'GNSS RTK',
    },
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    centerLat: -19.92,
    centerLng: -43.94,
    createdAt: '2026-12-02T09:00:00Z',
    updatedAt: '2026-12-02T09:00:00Z',
  },
  points: [
    {
      id: 'pt1',
      projectId: 'proj-insp-01',
      code: 'PT-001',
      sequenceNumber: 1,
      lat: -19.92,
      lng: -43.94,
      easting: 610400,
      northing: 7796500,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 870,
      elevationSource: 'RTK',
      accuracyM: 0.02,
      fixQuality: 'RTK_FIXED',
      status: 'EXISTENTE',
      poleType: 'CIRCULAR',
      poleHeightM: 12,
      poleLoadDaN: 600,
      heightLoadLegible: true,
      structureMt: 'M3',
      structureBt: 'SI-3',
      structureConfig: 'ENCABECADA',
      physicalCondition: 'TOPO_TRINCADO',
      crossarmCondition: 'DETERIORADA',
      curbAlignment: 'FORA_ALINHAMENTO',
      curbOffsetM: 1.2,
      curbCorrectionDirection: 'Recuar em relação ao meio-fio',
      pathologies: ['TOPO_TRINCADO', 'CRUZETA_DETERIORADA', 'FORA_MEIO_FIO'],
      transformerKva: 75,
      transformerCategory: 'CHAVE_DESLOCADA',
      specialEquipment: ['RELIGADOR', 'MEDICAO_BIT'],
      hasSurgeArrester: true,
      hasSurgeArresterBt: true,
      grounding: true,
      hasBtSectioning: true,
      notes: 'Inspeção 5 blocos completa',
      createdAt: '2026-12-02T09:00:00Z',
      updatedAt: '2026-12-02T09:00:00Z',
    },
  ],
  spans: [],
  fences: [
    {
      id: 'fn-poly',
      projectId: 'proj-insp-01',
      fromPointId: 'FREE_START',
      toPointId: 'FREE_END',
      vertices: [
        { easting: 610390, northing: 7796490 },
        { easting: 610410, northing: 7796500 },
        { easting: 610430, northing: 7796515 },
      ],
      fenceType: 'FAF',
      wireCount: 5,
      status: 'EXISTENTE',
      lengthM: 47.36,
      createdAt: '2026-12-02T09:00:00Z',
    },
  ],
  manualSketches: [
    {
      id: 'sk-1',
      projectId: 'proj-insp-01',
      title: 'Esboço Esquina Rua A',
      dataUrl: TINY_JPEG,
      thumbnailDataUrl: TINY_JPEG,
      linkedPointId: 'pt1',
      overlayEnabled: true,
      opacity: 0.6,
      anchorEasting: 610400,
      anchorNorthing: 7796500,
      widthM: 80,
      heightM: 60,
      rotationDeg: 15,
      notes: 'Referência manual de campo',
      createdAt: '2026-12-02T09:00:00Z',
    },
  ],
  annotations: [],
  photos: [
    {
      id: 'ph-1',
      projectId: 'proj-insp-01',
      pointId: 'pt1',
      dataUrl: TINY_JPEG,
      thumbnailDataUrl: TINY_JPEG,
      caption: 'Topo trincado e cruzeta',
      watermark: {
        projectName: 'Inspeção Estrutural Centro',
        pointCode: 'PT-001',
        status: 'EXISTENTE',
        easting: 610400,
        northing: 7796500,
        utmZone: 23,
        utmHemisphere: 'S',
        elevation: 870,
        elevationSource: 'RTK',
        lat: -19.92,
        lng: -43.94,
        accuracyM: 0.02,
        azimuthDeg: 45,
        capturedAt: '2026-12-02T09:00:00Z',
        notes: 'Inspeção',
        photoLabel: 'PT-001 - Foto 1/1',
        caption: 'Topo trincado e cruzeta',
      },
      createdAt: '2026-12-02T09:00:00Z',
    },
  ],
  prunings: [],
  serviceDrops: [],
  clearances: [],
};

describe('7 Integrated Updates (A4 300 DPI, Photo ZIP, 5-Block Guided Voice, Continuous Fences, Structural Reports)', () => {
  it('computes exact A4 300 DPI dimensions and generates dedicated A4 Croqui PDF', () => {
    const land = computeA4CanvasDimensions('LANDSCAPE', 300);
    expect(land.widthPx).toBe(3508);
    expect(land.heightPx).toBe(2480);

    const port = computeA4CanvasDimensions('PORTRAIT', 300);
    expect(port.widthPx).toBe(2480);
    expect(port.heightPx).toBe(3508);

    const pdf = generateCroquiA4PdfBlob('', {
      project: INSPECTION_BUNDLE.project,
      orientation: 'LANDSCAPE',
      marginMm: 10,
      includeCemigStamp: true,
      dpi: 300,
    });
    expect(pdf.size).toBeGreaterThan(800);
  });

  it('normalizes field vocabulary and parses a full 5-block dictated inspection sentence', () => {
    const normalized = normalizeFieldSpeechTranscript(
      'Poste circular 12 metros 600 dan legivel estrutura M3 encabecada topo trincado cruzeta deteriorada recuar 1,2 metros do meio fio transformador chave deslocada 75 cavea religador medicao bete para-raios BT aterramento seccionamento de BT',
    );
    expect(normalized).toContain('meio-fio');
    expect(normalized).toContain('medição BIT');
    expect(normalized).toContain('seccionamento BT');

    const parsed = parseVoiceCroquiCommand(normalized);
    expect(parsed.matched).toBe(true);
    expect(parsed.poleHeightM).toBe(12);
    expect(parsed.poleLoadDaN).toBe(600);
    expect(parsed.heightLoadLegible).toBe(true);
    expect(parsed.structureMt).toBe('M3');
    expect(parsed.structureConfig).toBe('ENCABECADA');
    expect(parsed.physicalCondition).toBe('TOPO_TRINCADO');
    expect(parsed.crossarmCondition).toBe('DETERIORADA');
    expect(parsed.curbAlignment).toBe('FORA_ALINHAMENTO');
    expect(parsed.curbOffsetM).toBe(1.2);
    expect(parsed.transformerKva).toBe(75);
    expect(parsed.transformerCategory).toBe('CHAVE_DESLOCADA');
    expect(parsed.specialEquipment).toContain('RELIGADOR');
    expect(parsed.specialEquipment).toContain('MEDICAO_BIT');
    expect(parsed.hasSurgeArresterBt).toBe(true);
    expect(parsed.grounding).toBe(true);
    expect(parsed.hasBtSectioning).toBe(true);
  });

  it('exports all project photos and manual sketches into a structured ZIP with UTM manifest', async () => {
    const items = collectAllProjectPhotos(INSPECTION_BUNDLE);
    expect(items.length).toBe(2); // 1 pole photo + 1 manual sketch

    const zipBlob = await generatePhotosZipBlob(
      INSPECTION_BUNDLE.project.name,
      items,
    );
    const zip = await JSZip.loadAsync(await zipBlob.arrayBuffer());
    expect(zip.file('manifesto_fotos_utm.csv')).not.toBeNull();
    expect(zip.file('metadados_fotos.json')).not.toBeNull();
    expect(zip.file('PT-001/PT-001_Foto_1_de_1.jpg')).not.toBeNull();
    expect(zip.file('Croquis_Manuais/esboco_esquina_rua_a.jpg')).not.toBeNull();
  });

  it('includes structural integrity, continuous multi-vertex fences and manual sketches in XLSX, DXF and PDF', () => {
    const xlsxBytes = generateXlsxUint8Array(INSPECTION_BUNDLE);
    const wb = XLSX.read(xlsxBytes, { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      wb.Sheets.Pontos,
    );
    expect(rows[0].Condicao_Fisica).toBe('TOPO_TRINCADO');
    expect(rows[0].Cruzeta).toBe('DETERIORADA');
    expect(rows[0].Alinhamento_MeioFio).toBe('FORA_ALINHAMENTO');
    expect(rows[0].Correcao_MeioFio_m).toBe(1.2);
    expect(rows[0].Seccionamento_BT).toBe('SIM');

    const dxf = generateDxfString(INSPECTION_BUNDLE);
    expect(dxf).toContain('CERCAS');
    expect(dxf).toContain('5FAF');

    const pdf = generatePdfBlob(INSPECTION_BUNDLE);
    expect(pdf.size).toBeGreaterThan(2000);
  });
});
