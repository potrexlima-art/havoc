import { db } from '../db/database';
import { loadIsolatedProjectData } from '../db/projectService';
import type { FieldPhoto, Project } from '../types/models';
import { readPhotoDataUrlFromDisk } from './nativeCameraService';
import { getPruningPhotos } from './photoAttachments';
import {
  enqueueOrUploadExportToDrive,
  uploadProjectToDrive,
} from './driveSyncService';
import type { DriveExportSubfolder } from './driveSyncTypes';
import type { DriveApiOptions } from './googleDriveApi';
import type { ExportBundle } from './exporters/types';
import { sanitizeFilename } from './exporters/downloadHelper';
import { generateCroquiMultipagePdf } from './exporters/croquiPdfGenerator';
import { generatePdfBlob } from './exporters/pdfExporter';
import {
  collectConsolidatedPrunings,
  generateBuildingClearancePdfBlob,
  generateCompleteProjectZipBlob,
  generatePhotosOnlyZipBlob,
  generatePolesPhotoBookPdfBlob,
  generatePruningsDossierZipBlob,
  generatePruningsOnlyKmlString,
  generatePruningsReportAndPhotoPdfBlob,
  generateTechnicalQuantitativePdfBlob,
} from './exporters/completePackageExporter';
import {
  generateCsvString,
  generateXlsxUint8Array,
} from './exporters/spreadsheetExporter';
import { generateDocxBlob } from './exporters/docxExporter';
import { generateDxfString } from './exporters/dxfExporter';
import { generateKmlString, generateKmzBlob } from './exporters/kmlExporter';
import {
  generatePrordrA3PdfBlob,
  generatePrordrCsvString,
} from './exporters/prordrExporter';
import {
  generateHighwayOccupationPdfBlob,
  generateTechnicalSectionPdfBlob,
  generateTransmissionCrossingPdfBlob,
} from './engineeringProfiles';
import { generateLtParallelismPdfBlob } from './ltParallelismProfile';
import { generateNetworkCrossingPdfBlob } from './networkCrossingProfile';
import { generateRailwayCrossingPdfBlob } from './railwayCrossingProfile';
import {
  generateCrossingDossierPdfBlob,
  hasAnyCrossingDossierData,
} from './exporters/crossingDossierPdfExporter';
import { generateClearancePranchaPdfBlob } from './exporters/clearancePdfExporter';
import {
  generateRamaisReportPdfBlob,
  hasAnyProjectRamais,
} from './exporters/ramaisReportPdfExporter';
import { collectAllProjectPhotos } from './exporters/photoGalleryExporter';
import { exportProjectToHavocArchive } from './havocPackage';

export interface CompletionRunContext {
  satCroquiPdfBlob?: Blob;
  whiteCroquiPdfBlob?: Blob;
}

export interface CompletionExportTask {
  id: string;
  label: string;
  filename: string;
  subfolder: DriveExportSubfolder;
  mimeType: string;
  generate: (ctx: CompletionRunContext) => Promise<Blob> | Blob;
}

export interface CompletionExportProgress {
  phase: 'SYNCING_DATA' | 'EXPORTING' | 'DONE' | 'CANCELLED' | 'ERROR';
  currentIndex: number;
  totalCount: number;
  currentLabel: string;
  uploadedCount: number;
  queuedOfflineCount: number;
  failedItems: Array<{ label: string; filename: string; error: string }>;
  completedItems: Array<{
    label: string;
    filename: string;
    mode: 'UPLOADED' | 'QUEUED_PENDING';
  }>;
  dataSyncStatus?: 'SYNCED' | 'CONFLICT' | 'QUEUED_OFFLINE' | 'ERROR';
}

const MIME_PDF = 'application/pdf';
const MIME_CSV = 'text/csv;charset=utf-8';
const MIME_XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MIME_DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MIME_DXF = 'application/dxf';
const MIME_KML = 'application/vnd.google-earth.kml+xml';
const MIME_KMZ = 'application/vnd.google-earth.kmz';
const MIME_ZIP = 'application/zip';
const MIME_OCTET = 'application/octet-stream';

function safeSlug(raw: string | undefined, fallback: string): string {
  return sanitizeFilename(raw || fallback) || fallback;
}

function makeCsvBlob(csv: string): Blob {
  const payload = csv.startsWith('\uFEFF') ? csv : `\uFEFF${csv}`;
  return new Blob([payload], { type: MIME_CSV });
}

function dataUrlToImageBlob(dataUrl: string, fallbackMime = 'image/jpeg'): Blob {
  const commaIdx = dataUrl.indexOf(',');
  const header = commaIdx >= 0 ? dataUrl.slice(0, commaIdx) : '';
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mime = mimeMatch?.[1] || fallbackMime;
  const b64 = (commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl).replace(
    /\s+/g,
    '',
  );
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

function resolveGridStyle(project: Project) {
  return (
    project.croquiSettings?.gridStyle ??
    (project.croquiSettings?.showGrid === false ? 'OFF' : 'SUBTLE')
  );
}

/**
 * Pure planner that returns ONLY the export tasks whose modules have saved data.
 * Deterministic filenames (no timestamps) ensure re-running replaces the exact same
 * file inside Havoc_Teste/Havoc_Levantamentos/<servico>/exportacoes/.
 */
export function planCompletionExportTasks(
  bundle: ExportBundle,
  options?: { projectId?: string },
): CompletionExportTask[] {
  const tasks: CompletionExportTask[] = [];
  const safeName = safeSlug(bundle.project.name, 'Servico');
  const gridStyle = resolveGridStyle(bundle.project);

  const hasCroquiGeometry =
    bundle.points.length > 0 ||
    bundle.spans.length > 0 ||
    (bundle.vectorDrawings?.length ?? 0) > 0 ||
    (bundle.cemigBlocks?.length ?? 0) > 0 ||
    (bundle.fences?.length ?? 0) > 0;
  const hasPointsOrSpans = bundle.points.length > 0 || bundle.spans.length > 0;
  const hasAnyGeo = hasPointsOrSpans || bundle.prunings.length > 0;

  const pruningEntries = collectConsolidatedPrunings(bundle);
  const hasPruningRecords = bundle.prunings.length > 0 || pruningEntries.length > 0;
  const allPhotos = collectAllProjectPhotos(bundle);
  const polePhotos = allPhotos.filter((ph) => ph.category === 'POSTE');

  const prordrFieldbooksWithRows = (
    bundle.project.prordrFieldbooks ?? []
  ).filter((fb) => (fb.rows?.length ?? 0) > 0);
  const standalonePrordrRows =
    prordrFieldbooksWithRows.length === 0
      ? (bundle.project.prordrRows ?? bundle.prordrEntries ?? [])
      : [];

  const ltCrossingList = bundle.transmissionCrossings ?? [];
  const ltParallelismList = bundle.project.ltParallelisms ?? [];
  const networkCrossingList = bundle.project.networkCrossings ?? [];
  const highwayList = bundle.highwayOccupations ?? [];
  const railwayList = bundle.project.railwayCrossings ?? [];
  const clearanceList = bundle.clearances ?? [];
  const sectionList = bundle.technicalSections ?? [];
  const hasRamais = hasAnyProjectRamais(bundle);

  const hasAnyProjectData =
    hasCroquiGeometry ||
    hasPruningRecords ||
    clearanceList.length > 0 ||
    highwayList.length > 0 ||
    ltCrossingList.length > 0 ||
    ltParallelismList.length > 0 ||
    networkCrossingList.length > 0 ||
    railwayList.length > 0 ||
    prordrFieldbooksWithRows.length > 0 ||
    standalonePrordrRows.length > 0 ||
    allPhotos.length > 0 ||
    hasRamais ||
    sectionList.length > 0;

  // 1. Croquis principais nas escalas 1:1000 e 1:500 (Fundo Branco e Satélite -> exportacoes/Croqui/)
  if (hasCroquiGeometry) {
    tasks.push({
      id: 'croqui-white-1000',
      label: 'Croqui Fundo Branco 1:1000 (PDF)',
      filename: 'Croqui_Fundo_Branco_1-1000.pdf',
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: async (ctx) => {
        const res = await generateCroquiMultipagePdf(bundle, {
          mode: 'WHITE_CAD',
          sheetFormat: 'A4',
          scaleDenom: 1000,
          includeKmlInPdf: true,
          gridStyle,
        });
        ctx.whiteCroquiPdfBlob = res.blob;
        return res.blob;
      },
    });
    tasks.push({
      id: 'croqui-sat-1000',
      label: 'Croqui Satélite 1:1000 (PDF)',
      filename: 'Croqui_Satelite_1-1000.pdf',
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: async (ctx) => {
        const res = await generateCroquiMultipagePdf(bundle, {
          mode: 'SATELLITE',
          sheetFormat: 'A4',
          scaleDenom: 1000,
          includeKmlInPdf: true,
          gridStyle,
          satelliteProvider: 'GOOGLE_HYBRID',
        });
        ctx.satCroquiPdfBlob = res.blob;
        return res.blob;
      },
    });
    tasks.push({
      id: 'croqui-white-500',
      label: 'Croqui Fundo Branco 1:500 (PDF)',
      filename: 'Croqui_Fundo_Branco_1-500.pdf',
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: async () => {
        const res = await generateCroquiMultipagePdf(bundle, {
          mode: 'WHITE_CAD',
          sheetFormat: 'A4',
          scaleDenom: 500,
          includeKmlInPdf: true,
          gridStyle,
        });
        return res.blob;
      },
    });
    tasks.push({
      id: 'croqui-sat-500',
      label: 'Croqui Satélite 1:500 (PDF)',
      filename: 'Croqui_Satelite_1-500.pdf',
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: async () => {
        const res = await generateCroquiMultipagePdf(bundle, {
          mode: 'SATELLITE',
          sheetFormat: 'A4',
          scaleDenom: 500,
          includeKmlInPdf: true,
          gridStyle,
          satelliteProvider: 'GOOGLE_HYBRID',
        });
        return res.blob;
      },
    });
  }

  // 3. Relatório Técnico e Quantitativo (PDF -> Relatorios/)
  if (hasPointsOrSpans) {
    tasks.push({
      id: 'relatorio-quantitativo',
      label: 'Relatório Quantitativo (PDF)',
      filename: `03_Relatorio_Quantitativo_${safeName}.pdf`,
      subfolder: 'Relatorios',
      mimeType: MIME_PDF,
      generate: () => generateTechnicalQuantitativePdfBlob(bundle),
    });
  }

  // 4. Relatório Geral / Caracterização Viária (PDF -> Relatorios/)
  if (hasPointsOrSpans) {
    tasks.push({
      id: 'relatorio-geral',
      label: 'Relatório Geral (PDF)',
      filename: `04_Relatorio_Geral_${safeName}.pdf`,
      subfolder: 'Relatorios',
      mimeType: MIME_PDF,
      generate: () => generatePdfBlob(bundle),
    });
  }

  // 5. Planilha Coordenadas / Altimetria (CSV -> Relatorios/)
  if (bundle.points.length > 0) {
    tasks.push({
      id: 'planilha-csv',
      label: 'Planilha de Coordenadas (CSV)',
      filename: `05_Planilha_Coordenadas_${safeName}.csv`,
      subfolder: 'Relatorios',
      mimeType: MIME_CSV,
      generate: () => makeCsvBlob(generateCsvString(bundle)),
    });
  }

  // 6. Planilha Completa Excel (XLSX -> Relatorios/)
  if (hasPointsOrSpans || hasPruningRecords || bundle.serviceDrops.length > 0) {
    tasks.push({
      id: 'planilha-xlsx',
      label: 'Planilha do Levantamento (XLSX)',
      filename: `06_Planilha_Levantamento_${safeName}.xlsx`,
      subfolder: 'Relatorios',
      mimeType: MIME_XLSX,
      generate: () => {
        const bytes = generateXlsxUint8Array(bundle);
        return new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
          type: MIME_XLSX,
        });
      },
    });
  }

  // 7. Memorial Descritivo Word (DOCX -> Relatorios/)
  if (hasPointsOrSpans) {
    tasks.push({
      id: 'memorial-docx',
      label: 'Memorial Descritivo (DOCX)',
      filename: `07_Memorial_Descritivo_${safeName}.docx`,
      subfolder: 'Relatorios',
      mimeType: MIME_DOCX,
      generate: () => generateDocxBlob(bundle),
    });
  }

  // 8. Desenho AutoCAD (DXF -> KMZ/)
  if (hasCroquiGeometry) {
    tasks.push({
      id: 'cad-dxf',
      label: 'Desenho AutoCAD (DXF)',
      filename: `08_Levantamento_${safeName}_UTM${bundle.project.utmZone}${bundle.project.utmHemisphere}.dxf`,
      subfolder: 'KMZ',
      mimeType: MIME_DXF,
      generate: () => new Blob([generateDxfString(bundle)], { type: MIME_DXF }),
    });
  }

  // 9. Mapa Vetorial (KML -> KMZ/)
  if (hasAnyGeo) {
    tasks.push({
      id: 'mapa-kml',
      label: 'Mapa Google Earth (KML)',
      filename: `09_Levantamento_${safeName}.kml`,
      subfolder: 'KMZ',
      mimeType: MIME_KML,
      generate: () => new Blob([generateKmlString(bundle)], { type: MIME_KML }),
    });
  }

  // 10. Google Earth com Fotos (KMZ -> KMZ/)
  if (hasAnyGeo) {
    tasks.push({
      id: 'mapa-kmz',
      label: 'Google Earth com Fotos (KMZ)',
      filename: `10_Levantamento_${safeName}.kmz`,
      subfolder: 'KMZ',
      mimeType: MIME_KMZ,
      generate: () => generateKmzBlob(bundle),
    });
  }

  // 11. Caderneta PRORDR (PDF A3 -> Croqui/, CSV -> Relatorios/)
  if (prordrFieldbooksWithRows.length > 0) {
    prordrFieldbooksWithRows.forEach((fb, i) => {
      const idx = i + 1;
      const fbSlug = safeSlug(fb.name, `Caderneta_${idx}`);
      tasks.push({
        id: `prordr-pdf-${idx}`,
        label: `Caderneta PRORDR (${fb.name || idx}) PDF`,
        filename: `11_Caderneta_PRORDR_${idx}_${fbSlug}.pdf`,
        subfolder: 'Croqui',
        mimeType: MIME_PDF,
        generate: () => generatePrordrA3PdfBlob(bundle, fb.rows, fb.name),
      });
      tasks.push({
        id: `prordr-csv-${idx}`,
        label: `Caderneta PRORDR (${fb.name || idx}) CSV`,
        filename: `11_Caderneta_PRORDR_${idx}_${fbSlug}.csv`,
        subfolder: 'Relatorios',
        mimeType: MIME_CSV,
        generate: () => makeCsvBlob(generatePrordrCsvString(bundle, fb.rows)),
      });
    });
  } else if (standalonePrordrRows.length > 0) {
    tasks.push({
      id: 'prordr-pdf',
      label: 'Caderneta PRORDR (PDF A3)',
      filename: `11_Caderneta_PRORDR_${safeName}.pdf`,
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: () => generatePrordrA3PdfBlob(bundle, standalonePrordrRows),
    });
    tasks.push({
      id: 'prordr-csv',
      label: 'Caderneta PRORDR (CSV)',
      filename: `11_Caderneta_PRORDR_${safeName}.csv`,
      subfolder: 'Relatorios',
      mimeType: MIME_CSV,
      generate: () =>
        makeCsvBlob(generatePrordrCsvString(bundle, standalonePrordrRows)),
    });
  }

  // 12. Travessia LT (-> Croqui/)
  ltCrossingList.forEach((rec, i) => {
    const idx = i + 1;
    const slug = safeSlug(rec.ltName || rec.id, `LT_${idx}`);
    tasks.push({
      id: `travessia-lt-${idx}`,
      label: `Travessia LT (${rec.ltName || idx})`,
      filename: `12_Travessia_LT_${idx}_${slug}.pdf`,
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: () =>
        generateTransmissionCrossingPdfBlob(
          bundle.project,
          rec,
          bundle.points,
          bundle.weather,
        ),
    });
  });

  // 13. Paralelismo LT (-> Croqui/)
  ltParallelismList.forEach((rec, i) => {
    const idx = i + 1;
    const slug = safeSlug(rec.ltName || rec.id, `Paralelismo_${idx}`);
    tasks.push({
      id: `paralelismo-lt-${idx}`,
      label: `Paralelismo LT (${rec.ltName || idx})`,
      filename: `13_Paralelismo_LT_${idx}_${slug}.pdf`,
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: () =>
        generateLtParallelismPdfBlob(
          bundle.project,
          rec,
          bundle.points,
          bundle.weather,
        ),
    });
  });

  // 14. Travessia MT × MT / BT (inclui fly-tap -> Croqui/)
  networkCrossingList.forEach((rec, i) => {
    const idx = i + 1;
    const slug = safeSlug(rec.title || rec.id, `MT_BT_${idx}`);
    tasks.push({
      id: `travessia-mtbt-${idx}`,
      label: `Travessia MT × MT / BT (${rec.title || idx})`,
      filename: `14_Travessia_MT_BT_${idx}_${slug}.pdf`,
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: () =>
        generateNetworkCrossingPdfBlob(
          bundle.project,
          rec,
          bundle.points,
          bundle.weather,
        ),
    });
  });

  // 15. Faixa DER/DNIT (travessia/faixa de rodovia -> Croqui/)
  highwayList.forEach((rec, i) => {
    const idx = i + 1;
    const slug = safeSlug(rec.highwayName || rec.id, `Rodovia_${idx}`);
    tasks.push({
      id: `faixa-der-dnit-${idx}`,
      label: `Faixa DER/DNIT (${rec.highwayName || idx})`,
      filename: `15_Faixa_DER_DNIT_${idx}_${slug}.pdf`,
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: () =>
        generateHighwayOccupationPdfBlob(
          bundle.project,
          rec,
          bundle.points,
          bundle.weather,
        ),
    });
  });

  // 16. Dossiê Unificado de Travessias e Faixa (-> Croqui/)
  if (hasAnyCrossingDossierData(bundle)) {
    tasks.push({
      id: 'dossie-travessias',
      label: 'Dossiê Travessias / Faixa (PDF)',
      filename: `16_Dossie_Travessias_Faixa_${safeName}.pdf`,
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: () => generateCrossingDossierPdfBlob(bundle),
    });
  }

  // 17. Ferrovia (-> Croqui/)
  railwayList.forEach((rec, i) => {
    const idx = i + 1;
    const slug = safeSlug(rec.railwayName || rec.id, `Ferrovia_${idx}`);
    tasks.push({
      id: `ferrovia-${idx}`,
      label: `Ferrovia (${rec.railwayName || idx})`,
      filename: `17_Travessia_Ferrovia_${idx}_${slug}.pdf`,
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: () =>
        generateRailwayCrossingPdfBlob(
          bundle.project,
          rec,
          bundle.points,
          bundle.weather,
        ),
    });
  });

  // 18. Afastamento Predial (PDF consolidado + pranchas -> Croqui/)
  if (clearanceList.length > 0) {
    tasks.push({
      id: 'afastamento-predial-pdf',
      label: 'Afastamento Predial (PDF)',
      filename: `18_Afastamento_Predial_${safeName}.pdf`,
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: () => generateBuildingClearancePdfBlob(bundle),
    });
    clearanceList.forEach((rec, i) => {
      const idx = i + 1;
      const sit = String(rec.situationNumber).padStart(2, '0');
      tasks.push({
        id: `afastamento-prancha-${idx}`,
        label: `Prancha Afastamento Sit. ${sit} (#${idx})`,
        filename: `18_Prancha_Afastamento_${idx}_Sit${sit}.pdf`,
        subfolder: 'Croqui',
        mimeType: MIME_PDF,
        generate: () =>
          generateClearancePranchaPdfBlob(bundle.project, rec, bundle.points),
      });
    });
  }

  // 19. Cortes Técnicos / Perfis Transversais (-> Croqui/)
  sectionList.forEach((sec, i) => {
    const idx = i + 1;
    const slug = safeSlug(sec.label || sec.id, `Corte_${idx}`);
    tasks.push({
      id: `corte-tecnico-${idx}`,
      label: `Corte Técnico (${sec.label || idx})`,
      filename: `19_Corte_Tecnico_${idx}_${slug}.pdf`,
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: () =>
        generateTechnicalSectionPdfBlob(bundle.project, sec, bundle.weather),
    });
  });

  // 20. Podas (Relatório/Caderno Fotográfico PDF -> Relatorios/, KML -> KMZ/, Dossiê ZIP -> Relatorios/)
  if (hasPruningRecords) {
    tasks.push({
      id: 'podas-pdf',
      label: 'Podas — Relatório Fotográfico (PDF)',
      filename: `20_Relatorio_Fotografico_Podas_${safeName}.pdf`,
      subfolder: 'Relatorios',
      mimeType: MIME_PDF,
      generate: () =>
        generatePruningsReportAndPhotoPdfBlob(bundle, { includeWatermark: true }),
    });
    tasks.push({
      id: 'podas-kml',
      label: 'Podas — Mapa (KML)',
      filename: `20_Podas_${safeName}.kml`,
      subfolder: 'KMZ',
      mimeType: MIME_KML,
      generate: () =>
        new Blob([generatePruningsOnlyKmlString(bundle)], { type: MIME_KML }),
    });
    tasks.push({
      id: 'podas-zip',
      label: 'Podas — Dossiê Completo (ZIP)',
      filename: `20_Dossie_Podas_${safeName}.zip`,
      subfolder: 'Relatorios',
      mimeType: MIME_ZIP,
      generate: () =>
        generatePruningsDossierZipBlob(bundle, { includeWatermark: true }),
    });
  }

  // 21. Ramais (-> Croqui/)
  if (hasRamais) {
    tasks.push({
      id: 'ramais-pdf',
      label: 'Relatório de Ramais (PDF)',
      filename: `21_Relatorio_Ramais_${safeName}.pdf`,
      subfolder: 'Croqui',
      mimeType: MIME_PDF,
      generate: () => generateRamaisReportPdfBlob(bundle),
    });
  }

  // 22. Cadernos Fotográficos (Postes -> Relatorios/) + Fotos (.ZIP e espelhamento individual -> Fotos/)
  if (polePhotos.length > 0) {
    tasks.push({
      id: 'caderno-postes-pdf',
      label: 'Caderno Fotográfico de Postes (PDF)',
      filename: `22_Caderno_Fotografico_Postes_${safeName}.pdf`,
      subfolder: 'Relatorios',
      mimeType: MIME_PDF,
      generate: () =>
        generatePolesPhotoBookPdfBlob(bundle, { includeWatermark: true }),
    });
  }
  if (allPhotos.length > 0) {
    tasks.push({
      id: 'fotos-zip',
      label: 'Fotos de Campo (.ZIP)',
      filename: `22_Fotos_${safeName}.zip`,
      subfolder: 'Fotos',
      mimeType: MIME_ZIP,
      generate: () =>
        generatePhotosOnlyZipBlob(bundle, { includeWatermark: true }),
    });
  }

  // Espelhamento individual das fotos de midias/ para exportacoes/Fotos/ com os nomes originais
  const seenPhotoNames = new Set<string>();
  const targetProjectId = options?.projectId ?? bundle.project.id;
  let mirroredPhotoIdx = 0;
  const pushMirroredPhotoTask = (
    ph: {
      id: string;
      fileName?: string;
      dataUrl?: string;
      relativePath?: string;
      localFileUri?: string;
    },
    prefix: 'POINT' | 'PRUNING',
  ) => {
    const cleanName = (ph.fileName || `${prefix}_${ph.id}.jpg`).replace(
      /[\\/]+/g,
      '_',
    );
    const dedupeKey = cleanName.toLowerCase();
    if (seenPhotoNames.has(dedupeKey)) return;
    seenPhotoNames.add(dedupeKey);
    mirroredPhotoIdx += 1;
    tasks.push({
      id: `foto-midia-${mirroredPhotoIdx}`,
      label: `Foto ${cleanName}`,
      filename: cleanName,
      subfolder: 'Fotos',
      mimeType: 'image/jpeg',
      generate: async () => {
        const dataUrl =
          ph.dataUrl && ph.dataUrl.startsWith('data:image/')
            ? ph.dataUrl
            : await readPhotoDataUrlFromDisk({
                id: ph.id,
                dataUrl: ph.dataUrl,
                relativePath: ph.relativePath,
                localFileUri: ph.localFileUri,
                fileName: cleanName,
                projectId: targetProjectId,
              }).catch(() => null);
        if (!dataUrl) {
          throw new Error(`Bytes locais indisponíveis para a foto ${cleanName}.`);
        }
        return dataUrlToImageBlob(dataUrl, 'image/jpeg');
      },
    });
  };
  for (const ph of bundle.photos) {
    pushMirroredPhotoTask(ph, 'POINT');
  }
  for (const pd of bundle.prunings) {
    for (const ph of getPruningPhotos(pd)) {
      pushMirroredPhotoTask(ph, 'PRUNING');
    }
  }

  // 23. Pacote Completo (.ZIP -> Relatorios/)
  if (hasPointsOrSpans || hasPruningRecords || clearanceList.length > 0) {
    tasks.push({
      id: 'pacote-completo-zip',
      label: 'Pacote Completo (.ZIP)',
      filename: `23_Pacote_Completo_${safeName}.zip`,
      subfolder: 'Relatorios',
      mimeType: MIME_ZIP,
      generate: async (ctx) => {
        const blob = await generateCompleteProjectZipBlob(bundle, {
          includeWatermark: true,
          includeKmlInPdf: true,
          satCroquiPdfBlob: ctx.satCroquiPdfBlob,
          whiteCroquiPdfBlob: ctx.whiteCroquiPdfBlob,
        });
        // Release cached croqui PDFs immediately to free tablet RAM
        ctx.satCroquiPdfBlob = undefined;
        ctx.whiteCroquiPdfBlob = undefined;
        return blob;
      },
    });
  }

  // 24. Pacote Portátil (.havoc -> Relatorios/)
  if (hasAnyProjectData && options?.projectId) {
    const pid = options.projectId;
    tasks.push({
      id: 'backup-havoc',
      label: 'Pacote Portátil (.havoc)',
      filename: `24_Backup_Portatil_${safeName}.havoc`,
      subfolder: 'Relatorios',
      mimeType: MIME_OCTET,
      generate: async () => {
        const archive = await exportProjectToHavocArchive(pid);
        return new Blob(
          [
            archive.bytes.buffer.slice(
              archive.bytes.byteOffset,
              archive.bytes.byteOffset + archive.bytes.byteLength,
            ) as ArrayBuffer,
          ],
          { type: MIME_OCTET },
        );
      },
    });
  }

  return tasks;
}

function buildBundleFromProjectData(
  project: Project,
  data: Awaited<ReturnType<typeof loadIsolatedProjectData>>,
  photosOverride?: FieldPhoto[],
): ExportBundle {
  return {
    project,
    points: data.points,
    spans: data.spans,
    annotations: data.annotations,
    photos: photosOverride ?? data.photos,
    prunings: data.prunings,
    serviceDrops: data.serviceDrops,
    clearances: data.clearances,
    fences: data.fences,
    manualSketches: data.manualSketches,
    vectorDrawings: data.vectorDrawings,
    technicalSections: data.technicalSections,
    highwayOccupations: data.highwayOccupations,
    transmissionCrossings: data.transmissionCrossings,
    cemigBlocks: data.cemigBlocks,
    weather: project.weatherReport,
    prordrEntries: project.prordrRows,
  };
}

/**
 * Fast preview (no photo disk hydration) used in the confirmation modal.
 */
export async function previewCompletionExportSummary(
  projectId: string,
): Promise<{ taskLabels: string[]; totalCount: number }> {
  const project = await db.projects.get(projectId);
  if (!project) return { taskLabels: [], totalCount: 0 };
  const data = await loadIsolatedProjectData(projectId);
  const bundle = buildBundleFromProjectData(project, data);
  const tasks = planCompletionExportTasks(bundle, { projectId });
  return {
    taskLabels: tasks.map((t) => t.label),
    totalCount: tasks.length,
  };
}

async function hydratePhotosSequentially(
  projectId: string,
  photos: FieldPhoto[],
  signal?: AbortSignal,
): Promise<FieldPhoto[]> {
  const hydrated: FieldPhoto[] = [];
  for (const ph of photos) {
    if (signal?.aborted) break;
    if (ph.dataUrl && ph.dataUrl.startsWith('data:image/')) {
      hydrated.push(ph);
      continue;
    }
    const diskUrl = await readPhotoDataUrlFromDisk({
      id: ph.id,
      dataUrl: ph.dataUrl,
      relativePath: ph.relativePath,
      localFileUri: ph.localFileUri,
      fileName: ph.fileName,
      projectId,
    }).catch(() => null);
    hydrated.push(diskUrl ? { ...ph, dataUrl: diskUrl } : ph);
  }
  return hydrated;
}

async function hydratePruningsSequentially(
  projectId: string,
  prunings: Awaited<ReturnType<typeof loadIsolatedProjectData>>['prunings'],
  signal?: AbortSignal,
) {
  const out = [];
  for (const pd of prunings) {
    if (signal?.aborted) break;
    const attached = getPruningPhotos(pd);
    if (attached.length === 0) {
      out.push(pd);
      continue;
    }
    const nextPhotos = [];
    for (const ph of attached) {
      if (ph.dataUrl && ph.dataUrl.startsWith('data:image/')) {
        nextPhotos.push(ph);
        continue;
      }
      const diskUrl = await readPhotoDataUrlFromDisk({
        id: ph.id,
        dataUrl: ph.dataUrl,
        relativePath: ph.relativePath,
        localFileUri: ph.localFileUri,
        fileName: ph.fileName,
        projectId,
      }).catch(() => null);
      nextPhotos.push(diskUrl ? { ...ph, dataUrl: diskUrl } : ph);
    }
    out.push({ ...pd, photos: nextPhotos });
  }
  return out;
}

/**
 * Generates and uploads (or queues offline) EVERY file with saved data
 * strictly sequentially to protect tablet RAM.
 */
export async function runSurveyCompletionDriveExport(params: {
  projectId: string;
  signal?: AbortSignal;
  onProgress?: (progress: CompletionExportProgress) => void;
  api?: DriveApiOptions;
}): Promise<CompletionExportProgress> {
  const { projectId, signal, onProgress, api } = params;

  const progress: CompletionExportProgress = {
    phase: 'SYNCING_DATA',
    currentIndex: 0,
    totalCount: 0,
    currentLabel:
      'Sincronizando dados.json, index.json e fotos pendentes (midias/)...',
    uploadedCount: 0,
    queuedOfflineCount: 0,
    failedItems: [],
    completedItems: [],
  };
  const emit = () => onProgress?.({
    ...progress,
    failedItems: [...progress.failedItems],
    completedItems: [...progress.completedItems],
  });

  const project = await db.projects.get(projectId);
  if (!project) {
    progress.phase = 'ERROR';
    progress.currentLabel = 'Serviço não encontrado localmente.';
    emit();
    return progress;
  }

  emit();

  // 1. Sync dados.json (serviceStatus: 'concluido'), index.json, and pending midias/
  const syncRes = await uploadProjectToDrive(projectId, { api });
  progress.dataSyncStatus = syncRes.status;

  if (signal?.aborted) {
    progress.phase = 'CANCELLED';
    progress.currentLabel = 'Exportação cancelada pelo usuário.';
    emit();
    return progress;
  }

  // 2. Load data & sequentially hydrate media bytes from disk
  const rawData = await loadIsolatedProjectData(projectId);
  const hydratedPhotos = await hydratePhotosSequentially(
    projectId,
    rawData.photos,
    signal,
  );
  const hydratedPrunings = await hydratePruningsSequentially(
    projectId,
    rawData.prunings,
    signal,
  );
  const bundle = buildBundleFromProjectData(
    project,
    { ...rawData, prunings: hydratedPrunings },
    hydratedPhotos,
  );
  const tasks = planCompletionExportTasks(bundle, { projectId });
  progress.totalCount = tasks.length;

  const ctx: CompletionRunContext = {};

  try {
    for (let i = 0; i < tasks.length; i++) {
      if (signal?.aborted) {
        progress.phase = 'CANCELLED';
        progress.currentLabel =
          'Exportação cancelada. Os arquivos já enviados permanecem salvos no Drive.';
        emit();
        return progress;
      }

      const task = tasks[i];
      progress.phase = 'EXPORTING';
      progress.currentIndex = i + 1;
      progress.currentLabel = task.label;
      emit();

      try {
        const blob = await task.generate(ctx);
        if (signal?.aborted) {
          progress.phase = 'CANCELLED';
          progress.currentLabel =
            'Exportação cancelada. Os arquivos já enviados permanecem salvos no Drive.';
          emit();
          return progress;
        }
        const mode = await enqueueOrUploadExportToDrive(
          {
            projectId,
            projectName: project.name,
            filename: task.filename,
            blob,
            mimeType: task.mimeType,
            subfolder: task.subfolder,
          },
          api,
        );
        progress.completedItems.push({
          label: task.label,
          filename: task.filename,
          mode,
        });
        if (mode === 'UPLOADED') progress.uploadedCount += 1;
        else progress.queuedOfflineCount += 1;
      } catch (err) {
        progress.failedItems.push({
          label: task.label,
          filename: task.filename,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      emit();
      // Yield to UI loop so progress bar paints and GC can reclaim previous blob
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
  } finally {
    ctx.satCroquiPdfBlob = undefined;
    ctx.whiteCroquiPdfBlob = undefined;
  }

  progress.phase = signal?.aborted ? 'CANCELLED' : 'DONE';
  progress.currentLabel =
    progress.phase === 'CANCELLED'
      ? 'Exportação cancelada. Os arquivos já enviados permanecem salvos no Drive.'
      : `Concluído: ${progress.uploadedCount} enviado(s) ao Drive, ${progress.queuedOfflineCount} na fila offline` +
        (progress.failedItems.length > 0
          ? `, ${progress.failedItems.length} erro(s).`
          : '.');
  emit();
  return progress;
}
