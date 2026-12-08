import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import type { NetworkSpan, Project, SurveyPoint } from '../../types/models';
import {
  computeKmlBounds,
  convertKmlToProjectEntities,
  parseKmlText,
} from '../kmlImporter';
import {
  buildQuantitativeSummary,
  computeVertexDeflections,
  resolveEffectiveSpanLengthM,
} from '../deflectionAndSummary';
import { formatSpanCroquiLabel } from '../spanCables';
import { computeUsableSheetMm } from '../sheetPagination';
import { generateDxfString } from '../exporters/dxfExporter';
import { generateCsvString } from '../exporters/spreadsheetExporter';
import { generateKmlString } from '../exporters/kmlExporter';
import { formatRemoPoleSpec } from '../remoCemigFormatting';
import { sanitizeFilename } from '../exporters/downloadHelper';
import {
  generateBuildingClearancePdfBlob,
  generateCompleteProjectZipBlob,
  generatePruningsDossierZipBlob,
  generatePruningsOnlyKmlString,
} from '../exporters/completePackageExporter';
import type { ExportBundle } from '../exporters/types';

function makePt(
  idx: number,
  easting: number,
  northing: number,
  extra: Partial<SurveyPoint> = {},
): SurveyPoint {
  return {
    id: `pt-${idx}`,
    projectId: 'srv-ip-01',
    code: `PT-${String(idx).padStart(3, '0')}`,
    sequenceNumber: idx,
    lat: -19.92 + idx * 0.0002,
    lng: -43.94 + idx * 0.0002,
    easting,
    northing,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 820,
    elevationSource: 'GNSS',
    accuracyM: 0.03,
    fixQuality: 'RTK_FIXED',
    status: 'IMPLANTAR',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    notes: '',
    createdAt: '2026-12-07T12:00:00Z',
    updatedAt: '2026-12-07T12:00:00Z',
    ...extra,
  };
}

const SAMPLE_PROJECT: Project = {
  id: 'srv-ip-01',
  name: 'Projeto IP Praça Central',
  serviceOrder: 'OS-2026-990',
  municipality: 'Contagem - MG',
  concessionaire: 'CEMIG-D',
  responsibleEngineer: 'Brayan Silva',
  crea: 'CREA-MG 123456',
  datum: 'SIRGAS 2000',
  utmZone: 23,
  utmHemisphere: 'S',
  centerLat: -19.92,
  centerLng: -43.94,
  serviceModality: 'ILUMINACAO_PUBLICA',
  createdAt: '2026-12-07T12:00:00Z',
  updatedAt: '2026-12-07T12:00:00Z',
};

describe('Havoc Tablet/IP/KML/ZIP Integrated Suite', () => {
  it('computes A4 Landscape full-bleed area as 277mm x 168mm', () => {
    const area = computeUsableSheetMm('A4', 'LANDSCAPE', 10, true);
    expect(area).toEqual({ usableW_mm: 277, usableH_mm: 168 });
  });

  it('parses KML points/lines/polygons, calculates bounds and converts editable entities', () => {
    const kmlXml = `<?xml version="1.0" encoding="UTF-8"?>
      <kml xmlns="http://www.opengis.net/kml/2.2">
        <Document>
          <Placemark>
            <name>Poste 01 KML</name>
            <Point><coordinates>-43.94,-19.92,810</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>Poste 02 KML</name>
            <Point><coordinates>-43.9395,-19.92,811</coordinates></Point>
          </Placemark>
          <Placemark>
            <name>Rede Projetada</name>
            <LineString><coordinates>-43.94,-19.92,810 -43.9395,-19.92,811</coordinates></LineString>
          </Placemark>
          <Placemark>
            <name>Praça</name>
            <Polygon><outerBoundaryIs><LinearRing><coordinates>-43.941,-19.921,0 -43.939,-19.921,0 -43.939,-19.919,0 -43.941,-19.921,0</coordinates></LinearRing></outerBoundaryIs></Polygon>
          </Placemark>
        </Document>
      </kml>`;
    const parsed = parseKmlText(kmlXml, 'praca.kml');
    expect(parsed.points).toHaveLength(2);
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.polygons).toHaveLength(1);
    const bounds = computeKmlBounds(parsed);
    expect(bounds).not.toBeNull();

    const converted = convertKmlToProjectEntities(parsed, 'srv-ip-01', 23, 1);
    expect(converted.points).toHaveLength(2);
    expect(converted.spans).toHaveLength(1);
    expect(converted.vectorDrawings.length).toBeGreaterThanOrEqual(2);
  });

  it('computes deflection angle at 90-degree vertex and quantitative IP summary', () => {
    const p1 = makePt(1, 583800, 7791900, {
      poleType: 'ACO',
      poleHeightM: 8,
      steelPoleBase: 'FLANGEADA',
      luminaireType: 'LED 120W',
      ipLuminaireQty: 2,
      ipSupportType: 'S2',
    });
    const p2 = makePt(2, 583830, 7791900, {
      poleType: 'ORNAMENTAL',
      poleHeightM: 5,
      transformerKva: 45,
      luminaireType: 'LED 150W',
      ipLuminaireQty: 1,
    });
    const p3 = makePt(3, 583830, 7791930, {
      poleType: 'PADRAO_ENTRADA',
    });

    const sp1: NetworkSpan = {
      id: 'sp-1',
      projectId: 'srv-ip-01',
      fromPointId: p1.id,
      toPointId: p2.id,
      status: 'IMPLANTAR',
      networkType: 'BT',
      cableType: '3x10mm² XLPE',
      lengthM: 30,
      manualLengthM: 28.5,
      installationType: 'SUBTERRANEO',
      pavementCutType: 'ASFALTO',
      createdAt: '2026-12-07T12:00:00Z',
    };
    const sp2: NetworkSpan = {
      id: 'sp-2',
      projectId: 'srv-ip-01',
      fromPointId: p2.id,
      toPointId: p3.id,
      status: 'IMPLANTAR',
      networkType: 'IP',
      cableType: '2x16 mm² Multiplexado Al',
      lengthM: 30,
      installationType: 'AEREO',
      createdAt: '2026-12-07T12:00:00Z',
    };

    const deflections = computeVertexDeflections([p1, p2, p3], [sp1, sp2]);
    const defl2 = deflections.get(p2.id);
    expect(defl2).toBeDefined();
    expect(defl2!.deflectionDeg).toBeCloseTo(90, 1);

    expect(resolveEffectiveSpanLengthM(sp1)).toBe(28.5);
    expect(formatSpanCroquiLabel(sp1)).toContain('SUBT.');
    expect(formatSpanCroquiLabel(sp1)).toContain('ASFALTO');

    const summary = buildQuantitativeSummary({
      project: SAMPLE_PROJECT,
      points: [p1, p2, p3],
      spans: [sp1, sp2],
      fences: [],
      annotations: [],
      prunings: [],
      serviceDrops: [],
      photos: [],
      clearances: [],
    });
    expect(summary.totalPoles).toBe(3);
    expect(summary.totalSubterraneanM).toBe(28.5);
    expect(summary.totalAerialM).toBe(30);
    expect(summary.ipLuminairesTotal).toBe(3);
    expect(summary.transformersByKva.reduce((s, t) => s + t.count, 0)).toBe(1);
    expect(summary.subterraneanByCutM.ASFALTO).toBe(28.5);
  });

  it('exports DXF, 14-column CSV, KML texts, Building Clearance PDF, Prunings Dossier and 12-item Complete ZIP + clean daN labels', async () => {
    const p1 = makePt(1, 583800, 7791900, {
      poleType: 'ACO',
      poleHeightM: 8,
      poleLoadDaN: null,
      luminaireType: 'LED 100W',
      inspectionTags: ['Poda Necessária (Árvore na Rede)'],
      buildingClearance: {
        enabled: true,
        buildingType: 'RESIDENCIAL',
        horizontalDistM: 0.9,
        verticalDistM: 2.1,
        voltageLevel: 'MT_CONVENCIONAL',
        normativeStatus: 'CRITICO_EMERGENCIAL',
        recommendedSolution: 'ESTRUTURA_BECO',
        notes: 'Sacada próxima à rede MT',
      },
    });
    const p2 = makePt(2, 583830, 7791900, {
      poleType: 'ORNAMENTAL',
      poleHeightM: 4,
      poleLoadDaN: null,
    });
    const p3 = makePt(3, 583860, 7791900, {
      poleType: 'CIRCULAR',
      poleHeightM: 11,
      poleLoadDaN: null,
    });

    expect(formatRemoPoleSpec(p1)).toBe('Aço 8m');
    expect(formatRemoPoleSpec(p2)).toBe('Ornamental 4m');
    expect(formatRemoPoleSpec(p3)).toBe('11m');

    const sp: NetworkSpan = {
      id: 'sp-subt',
      projectId: 'srv-ip-01',
      fromPointId: p1.id,
      toPointId: p2.id,
      status: 'IMPLANTAR',
      networkType: 'BT',
      cableType: '3x10mm² XLPE',
      lengthM: 30,
      manualLengthM: 28.5,
      installationType: 'SUBTERRANEO',
      pavementCutType: 'ASFALTO',
      vegetationInterference: 'PODA_PESADA_SUPRESSAO',
      buildingClearance: {
        enabled: true,
        buildingType: 'COMERCIAL_MARQUISE',
        horizontalDistM: 1.1,
        verticalDistM: 2.4,
        cableHeightM: 5.8,
        sidewalkWidthM: 2.2,
        buildingSide: 'ESQUERDO',
        voltageLevel: 'BT',
        normativeStatus: 'IRREGULAR_RISCO',
        recommendedSolution: 'REDE_COMPACTA',
      },
      createdAt: '2026-12-07T12:00:00Z',
    };

    const dummyJpgDataUrl =
      'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

    const bundle: ExportBundle = {
      project: SAMPLE_PROJECT,
      points: [p1, p2, p3],
      spans: [sp],
      fences: [],
      annotations: [
        {
          id: 'ann-txt-1',
          projectId: 'srv-ip-01',
          type: 'TEXT',
          lat: -19.92,
          lng: -43.94,
          utmE: 583815,
          utmN: 7791905,
          colorHex: '#FFFFFF',
          text: 'TRAVESSIA SUBTERRANEA ASFALTO',
          sizeTag: 'M',
          createdAt: '2026-12-07T12:00:00Z',
        },
      ],
      prunings: [],
      serviceDrops: [],
      photos: [
        {
          id: 'ph-1',
          projectId: 'srv-ip-01',
          pointId: p1.id,
          dataUrl: dummyJpgDataUrl,
          thumbnailDataUrl: dummyJpgDataUrl,
          createdAt: '2026-12-07T12:00:00Z',
          watermark: {
            projectName: SAMPLE_PROJECT.name,
            pointCode: p1.code,
            status: p1.status,
            easting: p1.easting,
            northing: p1.northing,
            utmZone: 23,
            utmHemisphere: 'S',
            elevation: p1.elevation,
            elevationSource: 'GNSS',
            lat: p1.lat,
            lng: p1.lng,
            accuracyM: 0.03,
            azimuthDeg: 0,
            capturedAt: '2026-12-07T12:00:00Z',
            notes: '',
          },
        },
      ],
      clearances: [],
    };

    const dxf = generateDxfString(bundle);
    expect(dxf).toContain('POSTES_ACO_ORNAMENTAL');
    expect(dxf).toContain('REDE_SUBTERRANEA');
    expect(dxf).toContain('TEXTOS_LIVRES');
    expect(dxf).toContain('TRAVESSIA SUBTERRANEA ASFALTO');

    const csv = generateCsvString(bundle);
    expect(csv).toContain('"Angulo_Deflexao"');
    expect(csv).toContain('"Iluminacao_Publica"');
    expect(csv).toContain('"Aço 8m"');
    expect(csv.split('\r\n')[0].split(';')).toHaveLength(14);

    const kml = generateKmlString(bundle);
    expect(kml).toContain('Anotações de Texto Livre');
    expect(kml).toContain('TRAVESSIA SUBTERRANEA ASFALTO');

    const bcPdf = generateBuildingClearancePdfBlob(bundle);
    expect(bcPdf.size).toBeGreaterThan(1000);

    const pruningsKml = generatePruningsOnlyKmlString(bundle);
    expect(pruningsKml).toContain('PODA-01');
    expect(pruningsKml).toContain('PODA-02');

    const safeName = sanitizeFilename(SAMPLE_PROJECT.name);
    const pruningsDossier = await generatePruningsDossierZipBlob(bundle);
    const loadedPodas = await JSZip.loadAsync(await pruningsDossier.arrayBuffer());
    expect(
      loadedPodas.file('05_Relatorio_Tecnico_e_Fotografico_Podas.pdf'),
    ).not.toBeNull();
    expect(loadedPodas.file(`06_Podas_${safeName}.kml`)).not.toBeNull();
    expect(loadedPodas.file('fotos/Podas/PODA_PT-001_Foto_1.jpg')).not.toBeNull();

    const zipBlob = await generateCompleteProjectZipBlob(bundle);
    expect(zipBlob.size).toBeGreaterThan(2000);
    const loaded = await JSZip.loadAsync(await zipBlob.arrayBuffer());
    expect(loaded.file('01_Croqui_Satelite_1_1000.pdf')).not.toBeNull();
    expect(loaded.file('02_Croqui_Fundo_Branco_1_1000.pdf')).not.toBeNull();
    expect(loaded.file('03_Relatorio_Tecnico_e_Quantitativo.pdf')).not.toBeNull();
    expect(loaded.file('04_Relatorio_Fotografico_Postes.pdf')).not.toBeNull();
    expect(
      loaded.file('05_Relatorio_Tecnico_e_Fotografico_Podas.pdf'),
    ).not.toBeNull();
    expect(
      loaded.file('06_Relatorio_Afastamento_Rede_Predial.pdf'),
    ).not.toBeNull();
    expect(loaded.file(`07_Levantamento_Completo_${safeName}.kml`)).not.toBeNull();
    expect(loaded.file(`08_Podas_${safeName}.kml`)).not.toBeNull();
    expect(loaded.file(`09_Levantamento_${safeName}_UTM23S.dxf`)).not.toBeNull();
    expect(loaded.file(`10_Coordenadas_Altimetria_${safeName}.csv`)).not.toBeNull();
    expect(loaded.file(`11_Backup_Projeto_${safeName}.json`)).not.toBeNull();
    expect(loaded.folder('fotos/Postes')).not.toBeNull();
    expect(loaded.folder('fotos/Podas')).not.toBeNull();
    expect(loaded.file('fotos/Podas/PODA_PT-001_Foto_1.jpg')).not.toBeNull();
  });
});
