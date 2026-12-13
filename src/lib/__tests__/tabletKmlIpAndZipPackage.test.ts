import { describe, expect, it, vi } from 'vitest';
import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import type {
  NetworkSpan,
  PoleStatus,
  PoleType,
  Project,
  SurveyPoint,
} from '../../types/models';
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
import {
  computeUsableSheetMm,
  planDynamicA4CorridorSheets,
} from '../sheetPagination';
import { detectBuildingSideByCrossProduct } from '../clearanceTemplates';
import { generateDxfString } from '../exporters/dxfExporter';
import { generateCsvString } from '../exporters/spreadsheetExporter';
import { generateKmlString } from '../exporters/kmlExporter';
import {
  buildCroquiPoleBlockLines,
  formatCroquiLuminaireTag,
  formatRemoPoleSpec,
  shouldShowLuminaireBalloonOnCroqui,
} from '../remoCemigFormatting';
import {
  formatRamalSideLabel,
  resolveDefaultPontaleteM,
  resolvePoleServiceDropItems,
} from '../cemigNormsCatalog';
import { sanitizeFilename } from '../exporters/downloadHelper';
import {
  drawPoleSymbolPdf,
  generateCroquiMultipagePdfSync,
  normalizeReadableSpanAngleRad,
} from '../exporters/croquiPdfGenerator';
import { collectPoleRamaisEntries } from '../exporters/ramaisReportPdfExporter';
import {
  generateBuildingClearancePdfBlob,
  generateCompleteProjectZipBlob,
  generatePruningsDossierZipBlob,
  generatePruningsOnlyKmlString,
  generateRamaisReportPdfBlob,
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
  it('computes A4 Landscape full-bleed area as 277mm x 165mm', () => {
    const area = computeUsableSheetMm('A4', 'LANDSCAPE', 10, true);
    expect(area).toEqual({ usableW_mm: 277, usableH_mm: 165 });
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

  it('plans unlimited dynamic A4 1:1000 corridor sheets with >=25m overlap, anchor pole sharing, Match Lines and multipage PDF output', async () => {
    // 700m corridor -> multiple sheets with >=25m overlap, >=1 shared anchor pole and Match Lines
    const pts: SurveyPoint[] = Array.from({ length: 15 }, (_, idx) =>
      makePt(idx + 1, 583800 + idx * 50, 7791900),
    );
    const sps: NetworkSpan[] = pts.slice(0, -1).map((p, idx) => ({
      id: `sp-cor-${idx + 1}`,
      projectId: 'srv-ip-01',
      fromPointId: p.id,
      toPointId: pts[idx + 1].id,
      status: 'IMPLANTAR',
      networkType: 'MT',
      cableType: '3#1/0 AWG CAA',
      lengthM: 50,
      createdAt: '2026-12-07T12:00:00Z',
    }));
    const plan = planDynamicA4CorridorSheets({
      project: SAMPLE_PROJECT,
      points: pts,
      spans: sps,
    });
    expect(plan.scaleDenom).toBe(1000);
    expect(plan.sheets.length).toBeGreaterThanOrEqual(4);
    expect(plan.sheets[0].sheetCode).toBe(
      `01/${String(plan.sheets.length).padStart(2, '0')}`,
    );
    expect(plan.sheets[0].nextSheet?.label).toContain('CORTE TÉCNICO');
    expect(plan.sheets[0].nextSheet?.label).toContain('FOLHA 02');
    expect(plan.sheets[1].prevSheet?.label).toContain('CONTINUAÇÃO DA FOLHA 01');
    expect(plan.sheets[0].nextSheet?.spanAngleRad).toBeDefined();

    // Verifica que toda dupla de folhas consecutivas compartilha >= 1 poste de amarração e >= 25m
    for (let i = 0; i < plan.sheets.length - 1; i++) {
      const sA = plan.sheets[i];
      const sB = plan.sheets[i + 1];
      const overlapE = Math.min(sA.maxE, sB.maxE) - Math.max(sA.minE, sB.minE);
      expect(overlapE).toBeGreaterThanOrEqual(25);
      const sharedPoles = pts.filter(
        (p) =>
          p.easting >= sA.minE &&
          p.easting <= sA.maxE &&
          p.easting >= sB.minE &&
          p.easting <= sB.maxE,
      );
      expect(sharedPoles.length).toBeGreaterThanOrEqual(1);
    }

    // Verifica que o PDF multipágina realmente gera N páginas (nunca espreme em 1)
    const { blob: satMultiPdf } = generateCroquiMultipagePdfSync(
      {
        project: SAMPLE_PROJECT,
        points: pts,
        spans: sps,
        fences: [],
        annotations: [],
        prunings: [],
        serviceDrops: [],
        photos: [],
        clearances: [],
      },
      { mode: 'SATELLITE' },
    );
    const pdfRaw = new TextDecoder('latin1').decode(await satMultiPdf.arrayBuffer());
    const pageMatches = pdfRaw.match(/\/Type\s*\/Page\b/g) ?? [];
    expect(pageMatches.length).toBe(plan.sheets.length);

    // Rede extensa de 2 km (2000m) -> paginação ilimitada sem espremer
    const pts2km: SurveyPoint[] = Array.from({ length: 41 }, (_, idx) =>
      makePt(idx + 1, 583800 + idx * 50, 7791900),
    );
    const sps2km: NetworkSpan[] = pts2km.slice(0, -1).map((p, idx) => ({
      id: `sp-2km-${idx + 1}`,
      projectId: 'srv-ip-01',
      fromPointId: p.id,
      toPointId: pts2km[idx + 1].id,
      status: 'IMPLANTAR',
      networkType: 'MT',
      cableType: '3#1/0 AWG CAA',
      lengthM: 50,
      createdAt: '2026-12-07T12:00:00Z',
    }));
    const plan2km = planDynamicA4CorridorSheets({
      project: SAMPLE_PROJECT,
      points: pts2km,
      spans: sps2km,
    });
    expect(plan2km.scaleDenom).toBe(1000);
    expect(plan2km.sheets.length).toBeGreaterThanOrEqual(9);

    // A mesma rede de 700m em A1 (841×594mm) na escala 1:1.000 cabe em 1 única folha 01/01!
    const a1Plan = planDynamicA4CorridorSheets({
      project: SAMPLE_PROJECT,
      points: pts,
      spans: sps,
      sheetFormat: 'A1',
      orientation: 'LANDSCAPE',
      preferredScaleDenom: 1000,
    });
    expect(a1Plan.format).toBe('A1');
    expect(a1Plan.sheets).toHaveLength(1);
    expect(a1Plan.sheets[0].sheetCode).toBe('01/01');

    const { blob: a1Pdf } = generateCroquiMultipagePdfSync(
      {
        project: {
          ...SAMPLE_PROJECT,
          croquiSettings: {
            basemapMode: 'SATELLITE',
            satOpacity: 0.78,
            showGrid: true,
            gridStyle: 'CROSSES',
            showPrunings: true,
            showClearances: true,
            labelOffsets: {
              [`pole:${pts[0].id}`]: {
                manualOffsetUtmX: 18,
                manualOffsetUtmY: -12,
                isManuallyPositioned: true,
              },
            },
          },
        },
        points: pts,
        spans: sps,
        fences: [],
        annotations: [],
        prunings: [],
        serviceDrops: [],
        photos: [],
        clearances: [],
      },
      { mode: 'WHITE_CAD', sheetFormat: 'A1', orientation: 'LANDSCAPE', gridStyle: 'CROSSES' },
    );
    const a1Raw = new TextDecoder('latin1').decode(await a1Pdf.arrayBuffer());
    expect((a1Raw.match(/\/Type\s*\/Page\b/g) ?? []).length).toBe(1);
    // MediaBox A1 Paisagem exato: 841mm x 594mm = 2383.937 x 1683.779 pt
    expect(a1Raw).toContain('2383.93');
    expect(a1Raw).toContain('1683.77');

    // Short corridor (<= 110m) -> single 01/01 sheet at 1:500
    const shortPlan = planDynamicA4CorridorSheets({
      project: SAMPLE_PROJECT,
      points: pts.slice(0, 3),
      spans: sps.slice(0, 2),
    });
    expect(shortPlan.sheets).toHaveLength(1);
    expect(shortPlan.sheets[0].sheetCode).toBe('01/01');
    expect(shortPlan.scaleDenom).toBe(500);
  });

  it('auto-detects building side (ESQUERDO vs DIREITO) using 2D cross product', () => {
    const p1 = { easting: 583800, northing: 7791900 };
    const p2 = { easting: 583850, northing: 7791900 }; // moving East (+X)
    // North (+Y) is left of East vector; South (-Y) is right
    expect(detectBuildingSideByCrossProduct(p1, p2, { easting: 583825, northing: 7791910 })).toBe('ESQUERDO');
    expect(detectBuildingSideByCrossProduct(p1, p2, { easting: 583825, northing: 7791890 })).toBe('DIREITO');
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
    expect(kml).toContain('<altitudeMode>clampToGround</altitudeMode>');
    expect(kml).toContain('<gx:altitudeMode>clampToGround</gx:altitudeMode>');
    expect(kml).toContain('<hotSpot x="0.5" y="0.5" xunits="fraction" yunits="fraction"/>');

    const bcPdf = generateBuildingClearancePdfBlob(bundle);
    expect(bcPdf.size).toBeGreaterThan(1000);

    const pruningsKml = generatePruningsOnlyKmlString(bundle);
    expect(pruningsKml).toContain('PODA-01');
    expect(pruningsKml).toContain('PODA-02');
    expect(pruningsKml).toContain('<altitudeMode>clampToGround</altitudeMode>');
    expect(pruningsKml).toContain('<hotSpot x="0.5" y="0.5" xunits="fraction" yunits="fraction"/>');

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
      loaded.file('06_Relatorio_e_Croquis_Afastamento_Predial.pdf'),
    ).not.toBeNull();
    expect(loaded.file(`07_Levantamento_Completo_${safeName}.kml`)).not.toBeNull();
    const embeddedKmzEntry = loaded.file(`07_Levantamento_Completo_${safeName}.kmz`);
    expect(embeddedKmzEntry).not.toBeNull();
    const embeddedKmz = await JSZip.loadAsync(await embeddedKmzEntry!.async('arraybuffer'));
    expect(embeddedKmz.file('doc.kml')).not.toBeNull();
    expect(embeddedKmz.file(/^files\/.*\.jpg$/i).length).toBeGreaterThan(0);
    expect(loaded.file(`08_Podas_${safeName}.kml`)).not.toBeNull();
    expect(loaded.file(`09_Levantamento_${safeName}_UTM23S.dxf`)).not.toBeNull();
    expect(loaded.file(`10_Coordenadas_Altimetria_${safeName}.csv`)).not.toBeNull();
    expect(loaded.file(`11_Backup_Projeto_${safeName}.json`)).not.toBeNull();
    expect(loaded.folder('fotos/Postes')).not.toBeNull();
    expect(loaded.folder('fotos/Podas')).not.toBeNull();
    expect(loaded.file('fotos/Podas/PODA_PT-001_Foto_1.jpg')).not.toBeNull();
  });

  it('draws all 6 CEMIG croqui elements in SATELLITE and WHITE_CAD PDFs (dead-end, sectioning, trafo, switches, PR-BT, guy wire, ramal, pruning, clearance, manual offset)', () => {
    const pt1 = makePt(1, 583800, 7791900, {
      status: 'EXISTENTE',
      structureMt: 'CE4',
      structureBt: 'SI4',
      hasDeadEndArrows: true,
      hasBtSectioning: true,
      btSectioningLabel: 'SECCIONAMENTO BT',
      transformerKva: 45,
      transformerNumber: '12345',
      hasSurgeArrester: true,
      grounding: true,
      hasSurgeArresterBt: true,
      switchType: 'CHAVE_FUSIVEL',
      ladoChaveFusivel: 'DIREITA',
      guyWire: 'Âncora',
      specialEquipment: ['RELIGADOR', 'MEDICAO_BIT'],
      serviceDrop: {
        norm: 'ND-5.1',
        phaseType: 'BIFASICO',
        ladoRamal: 'LADO_OPOSTO_TRAVESSIA',
        distanciaMeters: 14.5,
      },
    });
    const pt2 = makePt(2, 583845, 7791905, {
      status: 'IMPLANTAR',
      structureMt: 'N1',
      structureBt: 'SI1',
      luminaireType: 'LED 150W',
      ipSupportType: 'S1',
    });
    const pt3 = makePt(3, 583890, 7791910, {
      status: 'DESLOCAR',
      rotationDeg: 35,
      displacementTargetPointId: pt2.id,
      displacementTargetCode: pt2.code,
      displacementDistanceM: 45,
    });
    const pt4 = makePt(4, 583935, 7791910, {
      status: 'RETIRAR',
    });

    const richSpans: NetworkSpan[] = [
      {
        id: 'sp-ex',
        projectId: SAMPLE_PROJECT.id,
        fromPointId: pt1.id,
        toPointId: pt2.id,
        status: 'EXISTENTE',
        networkType: 'MT_BT',
        cableType: '3#1/0 CAA + 3x70 Mux',
        lengthM: 45.3,
        createdAt: '2026-12-08T10:00:00Z',
      },
      {
        id: 'sp-imp',
        projectId: SAMPLE_PROJECT.id,
        fromPointId: pt2.id,
        toPointId: pt3.id,
        status: 'IMPLANTAR',
        networkType: 'BT',
        cableType: '3x70+54,6 mm² Al Mux',
        lengthM: 45.3,
        createdAt: '2026-12-08T10:00:00Z',
      },
      {
        id: 'sp-ret',
        projectId: SAMPLE_PROJECT.id,
        fromPointId: pt3.id,
        toPointId: pt4.id,
        status: 'RETIRAR',
        networkType: 'BT',
        cableType: '3x35+54,6 mm² Al Mux',
        lengthM: 45.0,
        createdAt: '2026-12-08T10:00:00Z',
      },
      {
        id: 'sp-desl',
        projectId: SAMPLE_PROJECT.id,
        fromPointId: pt1.id,
        toPointId: pt3.id,
        status: 'DESLOCAR',
        networkType: 'MT',
        cableType: '3#2 AWG CAA',
        lengthM: 90.5,
        createdAt: '2026-12-08T10:00:00Z',
      },
    ];

    const richBundle: ExportBundle = {
      project: {
        ...SAMPLE_PROJECT,
        croquiSettings: {
          basemapMode: 'SATELLITE',
          satOpacity: 0.78,
          showGrid: true,
          gridStyle: 'SUBTLE',
          showPrunings: true,
          showClearances: true,
          labelOffsets: {
            [`pole:${pt1.id}`]: {
              manualOffsetUtmX: 18,
              manualOffsetUtmY: -12,
              isManuallyPositioned: true,
            },
          },
        },
      },
      points: [pt1, pt2, pt3, pt4],
      spans: richSpans,
      fences: [],
      annotations: [],
      prunings: [
        {
          id: 'pd-2',
          projectId: SAMPLE_PROJECT.id,
          code: 'PD-002',
          species: 'Sibipiruna',
          pruningType: 'LEVE',
          treeSize: 'MEDIO',
          distanceMtM: 1.2,
          distanceBtM: 0.8,
          lat: -19.92,
          lng: -43.94,
          easting: 583822,
          northing: 7791912,
          elevation: 800,
          notes: 'Poda preventiva',
          createdAt: '2026-12-08T10:00:00Z',
        },
      ],
      serviceDrops: [],
      photos: [],
      clearances: [
        {
          id: 'af-1',
          projectId: SAMPLE_PROJECT.id,
          code: 'AF-001',
          situationNumber: 2,
          title: 'Situação 02',
          northRotationDeg: 0,
          ladoEdificacao: 'DIREITO',
          anchorEasting: 583822,
          anchorNorthing: 7791888,
          anchorElevation: 800,
          anchorAzimuthDeg: 0,
          linkedPoles: { P1: pt1.id, P2: pt2.id },
          dimensions: { d_rede_bt: 0.9, d_rede_mt: 1.4, d_comp_edif: 12 },
          stamp: {
            proj: 'Havoc',
            lev: 'Brayan',
            conf: 'Neudson',
            visto: 'OK',
            aprov: 'CEMIG',
            data: '08/12/2026',
            folha: '01/01',
            notas: 'Edificação sob rede',
          },
          photos: [],
          createdAt: '2026-12-08T10:00:00Z',
          updatedAt: '2026-12-08T10:00:00Z',
        },
      ],
    };

    const satRes = generateCroquiMultipagePdfSync(richBundle, { mode: 'SATELLITE' });
    const whiteRes = generateCroquiMultipagePdfSync(richBundle, { mode: 'WHITE_CAD' });
    expect(satRes.blob.size).toBeGreaterThan(2000);
    expect(whiteRes.blob.size).toBeGreaterThan(2000);
  });

  it('aligns PDF span labels with cable angle (kept readable left-to-right) and matches CroquiCanvas pole/IP block lines', () => {
    expect(normalizeReadableSpanAngleRad(0, 0, 10, 0)).toBeCloseTo(0, 5);
    expect(normalizeReadableSpanAngleRad(10, 0, 0, 0)).toBeCloseTo(0, 5);
    expect(normalizeReadableSpanAngleRad(0, 0, 10, 10)).toBeCloseTo(Math.PI / 4, 5);
    expect(normalizeReadableSpanAngleRad(10, 10, 0, 0)).toBeCloseTo(Math.PI / 4, 5);
    expect(normalizeReadableSpanAngleRad(0, 10, 10, 0)).toBeCloseTo(-Math.PI / 4, 5);

    const ptExist = makePt(1, 583800, 7791900, {
      status: 'EXISTENTE',
      poleType: 'CIRCULAR',
      poleHeightM: 11,
      poleLoadDaN: 300,
      structureMt: 'CE4',
      structureBt: 'SI1',
      notes: 'Poste de derivação principal',
    });
    expect(buildCroquiPoleBlockLines(ptExist)).toEqual([
      { text: 'PT-001 • 11-300', role: 'TITLE' },
      { text: 'CE4 SI1', role: 'SUBTITLE' },
      { text: 'Obs: Poste de derivação pri', role: 'NOTE' },
    ]);

    const ptImp = makePt(2, 583840.2, 7791940.4, {
      status: 'IMPLANTAR',
      poleType: 'DUPLO_T',
      poleHeightM: 12,
      poleLoadDaN: 600,
      structureMt: 'N1',
      structureBt: 'SI2',
      luminaireType: 'LED 150W',
      luminaireArmSize: 'C',
    });
    expect(buildCroquiPoleBlockLines(ptImp)).toEqual([
      { text: 'PT-002 • 12-600DT', role: 'TITLE' },
      { text: 'E=583840.2 N=7791940.4', role: 'SUBTITLE' },
      { text: 'N1 SI2', role: 'IMPLANTAR_STRUCT' },
    ]);

    const ptRet = makePt(3, 583800, 7791940, {
      status: 'RETIRAR',
      removalReason: 'Poste retirado com trincas severas na base',
      structureMt: 'N1',
    });
    expect(buildCroquiPoleBlockLines(ptRet)).toEqual([
      { text: 'PT-003 • 11-300', role: 'TITLE' },
      { text: 'N1', role: 'SUBTITLE' },
      { text: 'Poste retirado com tri', role: 'REMOVAL' },
    ]);

    const ptDesl = makePt(4, 583760, 7791900, {
      status: 'DESLOCAR',
      displacementTargetCode: 'PT-005',
      displacementDistanceM: 4.5,
      structureMt: 'M2',
      structureBt: 'SI1',
    });
    expect(buildCroquiPoleBlockLines(ptDesl)).toEqual([
      { text: 'PT-004 • 11-300', role: 'TITLE' },
      { text: 'M2 SI1', role: 'SUBTITLE' },
      { text: 'DESLOCAR → PT-005 (4,5m)', role: 'DISPLACE' },
    ]);

    const angledSpans: NetworkSpan[] = [
      {
        id: 'sp-45',
        projectId: SAMPLE_PROJECT.id,
        fromPointId: ptExist.id,
        toPointId: ptImp.id,
        status: 'EXISTENTE',
        networkType: 'MT_BT',
        cableMt: '3#1/0 AWG CAA',
        cableBt: '3x70+54,6 mm² Al Mux',
        cableType: '3#1/0 CAA + 3x70 Mux',
        lengthM: 56.8,
        createdAt: '2026-12-08T10:00:00Z',
      },
      {
        id: 'sp-135',
        projectId: SAMPLE_PROJECT.id,
        fromPointId: ptImp.id,
        toPointId: ptDesl.id,
        status: 'IMPLANTAR',
        networkType: 'MT',
        cableMt: '3#2 AWG CAA',
        cableType: '3#2 AWG CAA',
        lengthM: 89.6,
        createdAt: '2026-12-08T10:00:00Z',
      },
      {
        id: 'sp-neg45',
        projectId: SAMPLE_PROJECT.id,
        fromPointId: ptRet.id,
        toPointId: ptDesl.id,
        status: 'RETIRAR',
        networkType: 'BT',
        cableBt: '3x35+54,6 mm² Al Mux',
        cableType: '3x35+54,6 mm² Al Mux',
        lengthM: 56.6,
        createdAt: '2026-12-08T10:00:00Z',
      },
    ];

    const bundle: ExportBundle = {
      project: SAMPLE_PROJECT,
      points: [ptExist, ptImp, ptRet, ptDesl],
      spans: angledSpans,
      fences: [],
      annotations: [],
      prunings: [],
      serviceDrops: [],
      photos: [],
      clearances: [],
    };
    const satPdf = generateCroquiMultipagePdfSync(bundle, { mode: 'SATELLITE' });
    const whitePdf = generateCroquiMultipagePdfSync(bundle, { mode: 'WHITE_CAD' });
    expect(satPdf.blob.size).toBeGreaterThan(2000);
    expect(whitePdf.blob.size).toBeGreaterThan(2000);
  });

  it('draws distinct vector pole symbology by PoleType across all CEMIG statuses without floating numeric balloon', () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const linesSpy = vi.spyOn(doc, 'lines');
    const circleSpy = vi.spyOn(doc, 'circle');
    const rectSpy = vi.spyOn(doc, 'rect');
    const textSpy = vi.spyOn(doc, 'text');

    drawPoleSymbolPdf(doc, 50, 50, 'DUPLO_T', 'IMPLANTAR', 0.4, false, [255, 255, 255]);
    expect(linesSpy).toHaveBeenCalledTimes(2);
    expect(circleSpy).not.toHaveBeenCalled();
    expect(textSpy).not.toHaveBeenCalled();

    const poleTypes: PoleType[] = [
      'DUPLO_T',
      'CIRCULAR',
      'MADEIRA',
      'ACO',
      'ORNAMENTAL',
      'PADRAO_ENTRADA',
      'CAIXA_PASSAGEM',
    ];
    const statuses: PoleStatus[] = ['IMPLANTAR', 'EXISTENTE', 'RETIRAR', 'DESLOCAR'];
    const allPts: SurveyPoint[] = [];
    let seq = 1;
    for (const status of statuses) {
      for (const poleType of poleTypes) {
        const pt = makePt(seq, 583800 + (seq % 7) * 28, 7791900 + Math.floor(seq / 7) * 28, {
          status,
          poleType,
          rotationDeg: 25,
        });
        allPts.push(pt);
        drawPoleSymbolPdf(doc, 60 + seq * 5, 80, poleType, status, 0.3, true, [9, 13, 24]);
        seq += 1;
      }
    }
    expect(rectSpy).toHaveBeenCalled();

    const allTypesBundle: ExportBundle = {
      project: SAMPLE_PROJECT,
      points: allPts,
      spans: allPts.slice(0, -1).map((p, i) => ({
        id: `sp-all-${i}`,
        projectId: SAMPLE_PROJECT.id,
        fromPointId: p.id,
        toPointId: allPts[i + 1].id,
        status: p.status,
        networkType: 'MT_BT',
        cableType: '3#1/0 CAA + 3x70 Mux',
        lengthM: 28,
        createdAt: '2026-12-08T10:00:00Z',
      })),
      fences: [],
      annotations: [],
      prunings: [],
      serviceDrops: [],
      photos: [],
      clearances: [],
    };
    const satOut = generateCroquiMultipagePdfSync(allTypesBundle, { mode: 'SATELLITE' });
    const whiteOut = generateCroquiMultipagePdfSync(allTypesBundle, { mode: 'WHITE_CAD' });
    expect(satOut.blob.size).toBeGreaterThan(2000);
    expect(whiteOut.blob.size).toBeGreaterThan(2000);
  });

  it('renders clean IP labels for EXISTENTE and NOVA, supports NAO_DEFINIDO without 11-300, PONTO_TOPOGRAFICO cleanly, and multi-side ramais + PDF/ZIP', async () => {
    const ipExistPole = makePt(1, 583800, 7791900, {
      status: 'EXISTENTE',
      luminaireType: 'LED 150W',
      luminaireStatus: 'EXISTENTE',
      luminaireArmSize: 'C',
    });
    const ipNewOnExistPole = makePt(2, 583840, 7791900, {
      status: 'EXISTENTE',
      luminaireType: 'LED 150W',
      luminaireStatus: 'IMPLANTAR',
      luminaireArmSize: 'C',
    });
    const noIpPole = makePt(3, 583880, 7791900, {
      status: 'IMPLANTAR',
      luminaireType: undefined,
    });
    expect(shouldShowLuminaireBalloonOnCroqui(ipExistPole)).toBe(true);
    expect(formatCroquiLuminaireTag(ipExistPole)).toEqual({
      text: 'IP EX: 150W C',
      status: 'EXISTENTE',
    });
    expect(shouldShowLuminaireBalloonOnCroqui(ipNewOnExistPole)).toBe(true);
    expect(formatCroquiLuminaireTag(ipNewOnExistPole)).toEqual({
      text: 'IP NOVA: 150W C',
      status: 'IMPLANTAR',
    });
    expect(shouldShowLuminaireBalloonOnCroqui(noIpPole)).toBe(false);
    expect(formatCroquiLuminaireTag(noIpPole)).toBeUndefined();

    const bothSidesPole = makePt(6, 583900, 7791920, {
      status: 'EXISTENTE',
      serviceDrop: {
        norm: 'ND-5.1',
        phaseType: 'BIFASICO',
        ladoRamal: 'AMBOS_OS_LADOS',
        hasCaixaRamal: true,
        caixaRamalQtd: 4,
        caixaRamalObs: 'Cx. central 4 med.',
        items: [
          {
            id: 'rm-esq',
            lado: 'MESMO_LADO_ATRAS',
            norm: 'ND-5.1',
            phaseType: 'MONOFASICO',
            distanciaMeters: 8.5,
            condicaoDeslocamento: 'ALCANCAVEL',
          },
          {
            id: 'rm-dir',
            lado: 'LADO_OPOSTO_TRAVESSIA',
            norm: 'ND-5.2',
            phaseType: 'COLETIVA_MULTIPLOS_MEDIDORES',
            metersCount: 4,
            distanciaMeters: 16.0,
            condicaoDeslocamento: 'REQUER_SUBSTITUICAO',
          },
        ],
      },
    });
    expect(resolvePoleServiceDropItems(bothSidesPole.serviceDrop)).toHaveLength(2);

    const undefPole = makePt(4, 583920, 7791900, {
      status: 'IMPLANTAR',
      poleType: 'NAO_DEFINIDO',
      poleHeightM: undefined,
      poleLoadDaN: null,
      structureMt: 'N1',
      structureBt: 'SI-1',
      notes: 'Definir em projeto',
    });
    expect(formatRemoPoleSpec(undefPole)).toBe('');
    expect(buildCroquiPoleBlockLines(undefPole)).toEqual([
      { text: 'PT-004', role: 'TITLE' },
      { text: 'E=583920.0 N=7791900.0', role: 'SUBTITLE' },
      { text: 'N1 SI-1', role: 'IMPLANTAR_STRUCT' },
      { text: 'Obs: Definir em projeto', role: 'NOTE' },
    ]);

    const topoPt = makePt(5, 583820, 7791920, {
      status: 'EXISTENTE',
      poleType: 'PONTO_TOPOGRAFICO',
      poleHeightM: undefined,
      poleLoadDaN: null,
      notes: 'Canto muro / meio-fio',
    });
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const triSpy = vi.spyOn(doc, 'triangle');
    const lineSpy = vi.spyOn(doc, 'line');
    const rectSpy = vi.spyOn(doc, 'rect');
    drawPoleSymbolPdf(doc, 40, 40, 'PONTO_TOPOGRAFICO', 'EXISTENTE', 0, false, [255, 255, 255]);
    expect(triSpy).toHaveBeenCalledTimes(1);
    expect(lineSpy).toHaveBeenCalledTimes(2);
    expect(rectSpy).not.toHaveBeenCalled();

    const cleanSpans: NetworkSpan[] = [
      {
        id: 'sp-exist-clean',
        projectId: SAMPLE_PROJECT.id,
        fromPointId: ipExistPole.id,
        toPointId: ipNewOnExistPole.id,
        status: 'EXISTENTE',
        networkType: 'MT_BT',
        cableMt: '3#1/0 AWG CAA',
        cableBt: '3x70+54,6 mm² Al Mux',
        cableType: '3#1/0 CAA + 3x70 Mux',
        lengthM: 40,
        createdAt: '2026-12-08T10:00:00Z',
      },
      {
        id: 'sp-ret-clean',
        projectId: SAMPLE_PROJECT.id,
        fromPointId: ipNewOnExistPole.id,
        toPointId: noIpPole.id,
        status: 'RETIRAR',
        networkType: 'BT',
        cableBt: '3x35+54,6 mm² Al Mux',
        cableType: '3x35+54,6 mm² Al Mux',
        lengthM: 40,
        createdAt: '2026-12-08T10:00:00Z',
      },
      {
        id: 'sp-imp-box',
        projectId: SAMPLE_PROJECT.id,
        fromPointId: noIpPole.id,
        toPointId: undefPole.id,
        status: 'IMPLANTAR',
        networkType: 'MT',
        cableMt: '3#2 AWG CAA',
        cableType: '3#2 AWG CAA',
        lengthM: 40,
        createdAt: '2026-12-08T10:00:00Z',
      },
    ];

    const mixedBundle: ExportBundle = {
      project: SAMPLE_PROJECT,
      points: [ipExistPole, ipNewOnExistPole, noIpPole, undefPole, topoPt, bothSidesPole],
      spans: cleanSpans,
      fences: [],
      annotations: [],
      prunings: [],
      serviceDrops: [],
      photos: [],
      clearances: [],
    };
    const satCleanPdf = generateCroquiMultipagePdfSync(mixedBundle, { mode: 'SATELLITE' });
    const whiteCleanPdf = generateCroquiMultipagePdfSync(mixedBundle, { mode: 'WHITE_CAD' });
    expect(satCleanPdf.blob.size).toBeGreaterThan(2000);
    expect(whiteCleanPdf.blob.size).toBeGreaterThan(2000);

    const dxfOut = generateDxfString(mixedBundle);
    expect(dxfOut).toContain('CX. RAMAL (4 MED.)');
    expect(dxfOut).toContain('Mesmo Lado');
    expect(dxfOut).toContain('Travessia');

    const ramaisPdf = generateRamaisReportPdfBlob(mixedBundle);
    expect(ramaisPdf.size).toBeGreaterThan(2000);

    const zipWithRamais = await generateCompleteProjectZipBlob(mixedBundle, {
      satCroquiPdfBlob: satCleanPdf.blob,
      whiteCroquiPdfBlob: whiteCleanPdf.blob,
    });
    const loadedZip = await JSZip.loadAsync(await zipWithRamais.arrayBuffer());
    expect(loadedZip.file('09_Relatorio_e_Croquis_Ramais.pdf')).not.toBeNull();
  });

  it('applies unified Campo -> Ramais rules (A Favor 4m / Contra 7m), merges legacy + serviceDrops, and keeps Croqui PDF clean', async () => {
    expect(resolveDefaultPontaleteM('MESMO_LADO_ATRAS')).toBe(4);
    expect(resolveDefaultPontaleteM('LADO_OPOSTO_TRAVESSIA')).toBe(7);
    expect(formatRamalSideLabel('MESMO_LADO_ATRAS')).toBe(
      'A Favor do Poste (Pontalete 4m)',
    );
    expect(formatRamalSideLabel('LADO_OPOSTO_TRAVESSIA')).toBe(
      'Contra o Poste (Travessia) (Pontalete 7m)',
    );

    const poleA: SurveyPoint = {
      ...makePt(1, 583900, 7791950),
      serviceDrop: {
        norm: 'ND-5.1',
        phaseType: 'MONOFASICO',
        ladoRamal: 'AMBOS_OS_LADOS',
        hasCaixaRamal: true,
        caixaRamalQtd: 3,
        caixaRamalObs: 'Derivação ND-5.2',
        items: [
          {
            id: 'leg-1',
            lado: 'MESMO_LADO_ATRAS',
            norm: 'ND-5.1',
            phaseType: 'BIFASICO',
            distanciaMeters: 11.5,
            condicaoDeslocamento: 'ALCANCAVEL',
          },
        ],
      },
    };
    const poleB = makePt(2, 583945, 7791950);

    const unifiedBundle: ExportBundle = {
      project: SAMPLE_PROJECT,
      points: [poleA, poleB],
      spans: [],
      fences: [],
      annotations: [],
      prunings: [],
      serviceDrops: [
        {
          id: 'sd-rec-1',
          projectId: SAMPLE_PROJECT.id,
          pointId: poleA.id,
          quantity: 1,
          phase: 'TRIFASICO',
          cableGauge: '16 mm² Multiplexado Al',
          meterNumber: 'MED-991',
          installationNumber: 'INST-442',
          compliant: true,
          patternType: 'TIPO_C',
          ladoRamal: 'LADO_OPOSTO_TRAVESSIA',
          distanciaMeters: 18.0,
          pontaleteM: 7,
          norm: 'ND-5.1',
          condicaoDeslocamento: 'REQUER_SUBSTITUICAO',
          notes: 'Travessia pista',
          createdAt: '2026-12-08T12:00:00Z',
        },
      ],
      photos: [],
      clearances: [],
    };

    const entries = collectPoleRamaisEntries(unifiedBundle);
    expect(entries.length).toBe(1);
    expect(entries[0].leftItems.length).toBe(1);
    expect(entries[0].rightItems.length).toBe(1);
    expect(entries[0].rows.map((r) => r.sideLabel)).toEqual([
      'A Favor do Poste (Pontalete 4m)',
      'Contra o Poste (Travessia) (Pontalete 7m)',
    ]);

    const csv = generateCsvString(unifiedBundle);
    expect(csv).toContain('A Favor do Poste (Pontalete 4m)');
    expect(csv).toContain('Contra o Poste (Travessia) (Pontalete 7m)');

    const ramaisPdf = generateRamaisReportPdfBlob(unifiedBundle);
    expect(ramaisPdf.size).toBeGreaterThan(2000);

    const croquiSat = generateCroquiMultipagePdfSync(unifiedBundle, {
      mode: 'SATELLITE',
    });
    expect(croquiSat.blob.size).toBeGreaterThan(2000);
  });
});
