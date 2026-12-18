import { describe, expect, it, vi } from 'vitest';
import { jsPDF } from 'jspdf';
import {
  A4_PORTRAIT_MARGINS,
  createPdfFlow,
  drawFittedSingleLineText,
  drawWrappedTextBlock,
} from '../exporters/pdfLayoutHelper';
import { generatePdfBlob } from '../exporters/pdfExporter';
import {
  generateBuildingClearancePdfBlob,
  generatePruningsReportAndPhotoPdfBlob,
  generateTechnicalQuantitativePdfBlob,
} from '../exporters/completePackageExporter';
import { generateClearancePranchaPdfBlob } from '../exporters/clearancePdfExporter';
import { generateCrossingDossierPdfBlob } from '../exporters/crossingDossierPdfExporter';
import { generatePrordrA3PdfBlob } from '../exporters/prordrExporter';
import { generateRamaisReportPdfBlob } from '../exporters/ramaisReportPdfExporter';
import {
  generateHighwayOccupationPdfBlob,
  generateTechnicalSectionPdfBlob,
  generateTransmissionCrossingPdfBlob,
} from '../engineeringProfiles';
import type { ExportBundle } from '../exporters/types';

const TINY_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAA==';

function buildStressBundle(): ExportBundle {
  const longText =
    'Observação técnica extensa de campo com endereço completo na Rodovia BR-040 km 512,5 próximo ao trevo industrial, suporte duplo reforçado S2, travessia aérea com necessidade de adequação normativa CEMIG ND-2.7 / ND-3.1 e verificação de folga mínima.';

  const project: ExportBundle['project'] = {
    id: 'proj-overlap-stress',
    name: 'Obra Extensão de Rede Rural & Urbana — Bairro Industrial / Distrito Norte — Etapa 02 Completa',
    municipality: 'Conselheiro Lafaiete - MG',
    concessionaire: 'CEMIG',
    serviceOrder: 'OS-2026-998877-AB',
    centerLat: -20.66,
    centerLng: -43.78,
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    createdAt: '2026-01-01T10:00:00.000Z',
    updatedAt: '2026-01-01T12:00:00.000Z',
    surveyor: {
      fullName: 'Brayan Silva de Oliveira e Souza',
      title: 'Engenheiro Agrimensor / Topógrafo',
      registryNumber: 'CREA-MG 123456/D',
      artTrtNumber: 'ART-2026-00987654321',
      company: 'Havoc Topografia & Engenharia de Redes Ltda',
      fieldTeam: 'Equipe Alpha 01 - RTK Base + Rover',
      equipment: 'GNSS RTK Multifrequência + Trena Laser',
    },
    roadProfile: {
      curbCondition: 'MISTO',
      telecomImplication: true,
      telecomNotes:
        'Compartilhamento com 3 operadoras de fibra óptica e cabos metálicos baixos necessitando elevação.',
    },
  };

  const points: ExportBundle['points'] = [
    {
      id: 'pt-1',
      projectId: project.id,
      code: 'PT-001',
      sequenceNumber: 1,
      poleType: 'DUPLO_T',
      poleHeightM: 12,
      poleLoadDaN: 600,
      status: 'IMPLANTAR',
      structureMt: 'N3',
      structureBt: 'S1',
      ipSupportType: 'S2',
      luminaireType: 'LED 150W',
      transformerKva: 75,
      lat: -20.66,
      lng: -43.78,
      easting: 627000,
      northing: 7715000,
      elevation: 950.2,
      elevationSource: 'RTK',
      accuracyM: 0.02,
      fixQuality: 'GNSS',
      utmZone: 23,
      utmHemisphere: 'S',
      notes: longText,
      physicalCondition: 'DETERIORADO',
      curbAlignment: 'FORA_ALINHAMENTO',
      curbOffsetM: 0.35,
      buildingClearance: {
        enabled: true,
        buildingType: 'COMERCIAL_MARQUISE',
        horizontalDistM: 0.85,
        verticalDistM: 2.1,
        cableHeightM: 5.4,
        sidewalkWidthM: 1.5,
        buildingSide: 'DIREITO',
        voltageLevel: 'MT_CONVENCIONAL',
        normativeStatus: 'IRREGULAR_RISCO',
        recommendedSolution: 'DESLOCAMENTO_POSTE',
        notes: longText,
      },
      createdAt: '2026-01-01T10:00:00.000Z',
      updatedAt: '2026-01-01T10:00:00.000Z',
    },
    {
      id: 'pt-2',
      projectId: project.id,
      code: 'PT-002',
      sequenceNumber: 2,
      poleType: 'CIRCULAR',
      poleHeightM: 11,
      poleLoadDaN: 300,
      status: 'EXISTENTE',
      structureMt: 'N1',
      structureBt: 'SI-2',
      ipSupportType: 'CHICOTE_DUPLO',
      lat: -20.6603,
      lng: -43.7803,
      easting: 627035,
      northing: 7715030,
      elevation: 951.4,
      elevationSource: 'RTK',
      accuracyM: 0.02,
      fixQuality: 'GNSS',
      utmZone: 23,
      utmHemisphere: 'S',
      notes: longText,
      createdAt: '2026-01-01T10:05:00.000Z',
      updatedAt: '2026-01-01T10:05:00.000Z',
    },
  ];

  const spans: ExportBundle['spans'] = [
    {
      id: 'sp-1',
      projectId: project.id,
      fromPointId: 'pt-1',
      toPointId: 'pt-2',
      lengthM: 46.1,
      status: 'IMPLANTAR',
      networkType: 'MT_BT',
      cableType: '3x1/0 CAA + 3x70+54,6 Mux',
      createdAt: '2026-01-01T10:06:00.000Z',
    },
  ];

  const photos: ExportBundle['photos'] = [1, 2, 3, 4].map((n) => ({
    id: `ph-${n}`,
    projectId: project.id,
    pointId: n <= 2 ? 'pt-1' : 'pt-2',
    fileName: `PT-00${n <= 2 ? 1 : 2}_Foto${n}.jpg`,
    dataUrl: TINY_JPEG,
    thumbnailDataUrl: TINY_JPEG,
    caption: `Foto ${n} — ${longText}`,
    createdAt: '2026-01-01T10:10:00.000Z',
    watermark: {
      projectName: project.name,
      municipality: project.municipality,
      technicianName: project.surveyor?.fullName ?? '',
      pointCode: n <= 2 ? 'PT-001' : 'PT-002',
      status: 'IMPLANTAR',
      easting: 627000,
      northing: 7715000,
      utmZone: 23,
      utmHemisphere: 'S',
      elevation: 950.2,
      elevationSource: 'RTK',
      lat: -20.66,
      lng: -43.78,
      accuracyM: 0.02,
      azimuthDeg: 45,
      capturedAt: '2026-01-01T10:10:00.000Z',
      notes: longText,
    },
  }));

  const prunings: ExportBundle['prunings'] = [
    {
      id: 'pd-1',
      projectId: project.id,
      code: 'PODA-001',
      lat: -20.6601,
      lng: -43.7801,
      easting: 627012,
      northing: 7715012,
      elevation: 950.5,
      species: 'Eucalipto / Sibipiruna de grande porte',
      treeSize: 'GRANDE',
      estimatedHeightM: 14,
      pruningType: 'PESADA',
      distanceMtM: 0.9,
      distanceBtM: 0.5,
      notes: longText,
      photoDataUrl: TINY_JPEG,
      createdAt: '2026-01-01T10:12:00.000Z',
      updatedAt: '2026-01-01T10:12:00.000Z',
    },
  ];

  const serviceDrops: ExportBundle['serviceDrops'] = [
    {
      id: 'sd-1',
      projectId: project.id,
      pointId: 'pt-1',
      quantity: 2,
      phase: 'BIFASICO',
      patternType: 'TIPO_B',
      cableGauge: '16 mm² Multiplexado Al',
      meterNumber: 'MED-99887766',
      installationNumber: 'INST-44556677',
      ladoRamal: 'AMBOS_OS_LADOS',
      distanciaMeters: 18.5,
      condicaoDeslocamento: 'REQUER_SUBSTITUICAO',
      compliant: false,
      nonConformityReason: longText,
      notes: longText,
      createdAt: '2026-01-01T10:15:00.000Z',
    },
  ];

  const clearances: ExportBundle['clearances'] = [
    {
      id: 'cl-1',
      projectId: project.id,
      code: 'AF-001',
      situationNumber: 1,
      title: 'Situação 01 — Edificação com sacada e marquise próxima à rede MT/BT',
      northRotationDeg: 0,
      anchorEasting: 627000,
      anchorNorthing: 7715000,
      anchorElevation: 950.2,
      anchorAzimuthDeg: 45,
      dimensions: { a: 1.2, b: 2.3, c: 5.5, d: 1.8 },
      linkedPoles: { P1: 'pt-1', P2: 'pt-2' },
      stamp: {
        proj: project.name,
        lev: project.surveyor?.fullName ?? '',
        conf: 'Eng. Responsável',
        visto: 'CEMIG',
        aprov: 'Aprovado',
        data: '01/01/2026',
        folha: '01/01',
        notas: longText,
      },
      photos: [
        { id: 'clp-1', dataUrl: TINY_JPEG, thumbnailDataUrl: TINY_JPEG, caption: longText, capturedAt: '2026-01-01T10:20:00.000Z' },
        { id: 'clp-2', dataUrl: TINY_JPEG, thumbnailDataUrl: TINY_JPEG, caption: longText, capturedAt: '2026-01-01T10:21:00.000Z' },
        { id: 'clp-3', dataUrl: TINY_JPEG, thumbnailDataUrl: TINY_JPEG, caption: longText, capturedAt: '2026-01-01T10:22:00.000Z' },
      ],
      createdAt: '2026-01-01T10:20:00.000Z',
      updatedAt: '2026-01-01T10:20:00.000Z',
    },
  ];

  const highwayOccupations: ExportBundle['highwayOccupations'] = [
    {
      id: 'hw-1',
      projectId: project.id,
      highwayName: 'BR-040 — Trecho Sul Metropolitano',
      authority: 'DNIT',
      concessionaire: 'EPR Via Mineira Concessionária S.A.',
      kmStart: '512+200',
      kmEnd: '512+850',
      roadWidthM: 12,
      shoulderWidthM: 2.5,
      domainStripWidthM: 40,
      occupationLengthM: 650,
      axisOffsetM: 18,
      side: 'DIREITO',
      notes: longText,
      linkedPointIds: ['pt-1', 'pt-2'],
      createdAt: '2026-01-01T10:25:00.000Z',
      updatedAt: '2026-01-01T10:25:00.000Z',
    },
  ];

  const transmissionCrossings: ExportBundle['transmissionCrossings'] = [
    {
      id: 'lt-1',
      projectId: project.id,
      ltName: 'LT 138kV Ouro Branco — Lafaiete Circuito Duplo',
      ltVoltageKv: 138,
      concessionaire: 'CEMIG GT',
      distNetworkType: 'MT_13_8',
      crossingAngleDeg: 85,
      towerDistLeftM: 120,
      towerDistRightM: 145,
      ltLowerCableHeightM: 14.5,
      distCableHeightM: 7.2,
      actualClearanceM: 7.3,
      minRequiredClearanceM: 4.5,
      isCompliant: true,
      hasGrounding: true,
      hasGuyWire: true,
      notes: longText,
      linkedPointIds: ['pt-1', 'pt-2'],
      createdAt: '2026-01-01T10:30:00.000Z',
      updatedAt: '2026-01-01T10:30:00.000Z',
    },
  ];

  return {
    project,
    points,
    spans,
    fences: [],
    annotations: [],
    photos,
    prunings,
    serviceDrops,
    clearances,
    highwayOccupations,
    transmissionCrossings,
  };
}

describe('PDF Layout Guards & Zero Sobreposição', () => {
  it('pdfLayoutHelper quebra página ao atingir marginBottom e avança Y pelo número real de linhas', () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    let headerCalls = 0;
    const flow = createPdfFlow(doc, A4_PORTRAIT_MARGINS, () => {
      headerCalls += 1;
      return A4_PORTRAIT_MARGINS.top;
    });
    expect(flow.getY()).toBe(A4_PORTRAIT_MARGINS.top);
    flow.setY(flow.maxY - 5);
    const broke = flow.ensureSpace(10);
    expect(broke).toBe(true);
    expect(headerCalls).toBe(1);
    expect(flow.getPageNumber()).toBe(2);
    expect(flow.getY()).toBe(A4_PORTRAIT_MARGINS.top);

    doc.setFontSize(8);
    const out = drawWrappedTextBlock(
      doc,
      'Texto muito longo para testar quebra automática em múltiplas linhas sem invadir coluna vizinha.',
      12,
      flow.getY(),
      40,
      4.0,
    );
    expect(out.lines.length).toBeGreaterThan(1);
    expect(out.nextY).toBe(flow.getY() + out.lines.length * 4.0);

    const ptUsed = drawFittedSingleLineText(
      doc,
      'Texto longo de célula do carimbo técnico CEMIG',
      12,
      100,
      30,
      10,
      4.5,
    );
    expect(ptUsed).toBeLessThan(10);
  });

  it('gera todos os relatórios PDF sem avisos de overflow (could not fit page) mesmo com textos longos', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    try {
      const bundle = buildStressBundle();

      const blobs = [
        generatePdfBlob(bundle),
        generateTechnicalQuantitativePdfBlob(bundle),
        generatePruningsReportAndPhotoPdfBlob(bundle),
        generateBuildingClearancePdfBlob(bundle),
        generateClearancePranchaPdfBlob(
          bundle.project,
          bundle.clearances![0],
          bundle.points,
        ),
        generateCrossingDossierPdfBlob(bundle),
        generatePrordrA3PdfBlob(bundle),
        generateRamaisReportPdfBlob(bundle),
        generateTechnicalSectionPdfBlob(bundle.project, {
          id: 'sec-1',
          projectId: bundle.project.id,
          label: 'Corte Transversal BR-040',
          startEasting: 627000,
          startNorthing: 7715000,
          endEasting: 627035,
          endNorthing: 7715030,
          lengthM: 35,
          corridorWidthM: 20,
          samples: [
            { distM: 0, elevationM: 950, label: 'PT-001' },
            { distM: 35, elevationM: 951.4, label: 'PT-002' },
          ],
          createdAt: '2026-01-01T10:00:00.000Z',
        }),
        generateHighwayOccupationPdfBlob(
          bundle.project,
          bundle.highwayOccupations![0],
          bundle.points,
        ),
        generateTransmissionCrossingPdfBlob(
          bundle.project,
          bundle.transmissionCrossings![0],
          bundle.points,
        ),
      ];

      for (const b of blobs) {
        expect(b.size).toBeGreaterThan(500);
      }

      const allConsoleMessages = [
        ...warnSpy.mock.calls.flat(),
        ...errSpy.mock.calls.flat(),
        ...logSpy.mock.calls.flat(),
      ].map(String);

      const fitWarnings = allConsoleMessages.filter((msg) =>
        msg.toLowerCase().includes('could not fit page'),
      );
      expect(fitWarnings).toEqual([]);
    } finally {
      warnSpy.mockRestore();
      errSpy.mockRestore();
      logSpy.mockRestore();
    }
  });
});
