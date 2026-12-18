import type { QuickPickOption } from '../components/ExportQuickPickModal';
import type { SatelliteProvider } from '../types/models';
import {
  generateBuildingClearancePdfBlob,
  generatePhotosOnlyZipBlob,
  generatePolesPhotoBookPdfBlob,
  generatePrordrA3PdfBlob,
  generatePruningsDossierZipBlob,
  generatePruningsReportAndPhotoPdfBlob,
  generateRamaisReportPdfBlob,
  generateTechnicalQuantitativePdfBlob,
} from './exporters/completePackageExporter';
import { generateCroquiMultipagePdf } from './exporters/croquiPdfGenerator';
import { generateCrossingDossierPdfBlob } from './exporters/crossingDossierPdfExporter';
import { sanitizeFilename } from './exporters/downloadHelper';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
} from './exporters/exportFileHelper';
import { generatePdfBlob } from './exporters/pdfExporter';
import {
  collectAllProjectPhotos,
  generatePhotosZipBlob,
} from './exporters/photoGalleryExporter';
import type { ExportBundle } from './exporters/types';

export interface QuickExportContext {
  bundle: ExportBundle;
  croquiSnapshot?: string;
  satelliteProvider?: SatelliteProvider;
  includeKmlInPdf?: boolean;
  includePhotoWatermark?: boolean;
  onProgress: (label: string) => void;
  onComplete: (message: string) => void;
  onError: (message: string) => void;
}

async function runExportTask(
  ctx: QuickExportContext,
  initialLabel: string,
  task: () => Promise<string>,
): Promise<void> {
  ctx.onProgress(initialLabel);
  await new Promise<void>((r) => setTimeout(r, 30));
  try {
    const filename = await task();
    ctx.onComplete(`Exportado com sucesso: ${filename}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    ctx.onError(`Erro ao exportar: ${msg}`);
  }
}

export function buildPdfQuickExportOptions(
  ctx: QuickExportContext,
): QuickPickOption[] {
  const { bundle, croquiSnapshot, satelliteProvider = 'GOOGLE_HYBRID', includeKmlInPdf = true } = ctx;
  const projectName = bundle.project.name;
  const safeName = sanitizeFilename(projectName) || 'Servico';

  return [
    {
      id: 'pdf-general',
      shortcutKey: '1',
      label: 'Relatório Geral do Levantamento (PDF)',
      description: 'Postes, vãos, quantitativos e croqui do serviço',
      badge: 'PDF',
      onSelect: () =>
        runExportTask(ctx, 'Gerando Relatório Geral (PDF)...', async () => {
          const filename = buildServiceExportFilename(projectName, 'relatorio', 'pdf');
          const blob = generatePdfBlob(bundle, croquiSnapshot);
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/pdf',
            dialogTitle: `Exportar Relatório PDF (${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'pdf-croqui-sat',
      shortcutKey: '2',
      label: 'Croqui Satélite Multipágina (PDF)',
      description: 'Pranchas georreferenciadas com satélite e carimbo CEMIG',
      badge: 'A4/A3',
      onSelect: () =>
        runExportTask(ctx, 'Gerando Croqui Satélite Multipágina (PDF)...', async () => {
          const { blob, plan } = await generateCroquiMultipagePdf(bundle, {
            mode: 'SATELLITE',
            includeKmlInPdf,
            satelliteProvider,
          });
          const filename = buildServiceExportFilename(
            projectName,
            `croqui_satelite_1_${plan.scaleDenom}_${String(plan.sheets.length).padStart(2, '0')}fls`,
            'pdf',
          );
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/pdf',
            dialogTitle: `Exportar Croqui Satélite (${plan.sheets.length} folha(s) • ${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'pdf-ramais',
      shortcutKey: '3',
      label: 'Relatório e Croquis de Ramais (PDF)',
      description: '09_Relatorio_e_Croquis_Ramais.pdf',
      badge: 'RAMAIS',
      onSelect: () =>
        runExportTask(ctx, 'Gerando Relatório e Croquis de Ramais (PDF)...', async () => {
          const filename = '09_Relatorio_e_Croquis_Ramais.pdf';
          const blob = generateRamaisReportPdfBlob(bundle);
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/pdf',
            dialogTitle: `Exportar PDF Relatório e Croquis de Ramais (${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'pdf-building-clearance',
      shortcutKey: '4',
      label: 'Relatório de Afastamento Predial / Rede (PDF)',
      description: 'Medições de afastamento e croquis vetoriais',
      badge: 'AFAST.',
      onSelect: () =>
        runExportTask(ctx, 'Gerando PDF de Afastamento Predial...', async () => {
          const filename = `Relatorio_Afastamento_Rede_Predial_${safeName}.pdf`;
          const blob = generateBuildingClearancePdfBlob(bundle);
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/pdf',
            dialogTitle: `Exportar PDF Afastamento Predial (${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'pdf-crossing-highway',
      shortcutKey: '5',
      label: 'Dossiê de Travessia LT e Ocupação de Faixa / Rodovia (PDF)',
      description: '11_Relatorio_Travessia_Ocupacao_Faixa.pdf',
      badge: 'LT/ROD.',
      onSelect: () =>
        runExportTask(ctx, 'Gerando Dossiê de Travessias e Rodovias (PDF)...', async () => {
          const filename = '11_Relatorio_Travessia_Ocupacao_Faixa.pdf';
          const blob = generateCrossingDossierPdfBlob(bundle);
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/pdf',
            dialogTitle: `Exportar Dossiê de Travessias (${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'pdf-prordr-a3',
      shortcutKey: '6',
      label: 'Caderneta PRORDR / Taquimetria A3 (PDF)',
      description: '12_Caderneta_PRORDR_REMO_A3.pdf',
      badge: 'A3',
      onSelect: () =>
        runExportTask(ctx, 'Gerando Caderneta PRORDR A3 (PDF)...', async () => {
          const filename = '12_Caderneta_PRORDR_REMO_A3.pdf';
          const blob = generatePrordrA3PdfBlob(bundle);
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/pdf',
            dialogTitle: `Exportar Caderneta PRORDR A3 (${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'pdf-prunings',
      shortcutKey: '7',
      label: 'Relatório Técnico e Fotográfico de Podas (PDF)',
      description: '05_Relatorio_Tecnico_e_Fotografico_Podas.pdf',
      badge: 'PODAS',
      onSelect: () =>
        runExportTask(ctx, 'Gerando Relatório de Podas (PDF)...', async () => {
          const filename = '05_Relatorio_Tecnico_e_Fotografico_Podas.pdf';
          const blob = generatePruningsReportAndPhotoPdfBlob(bundle);
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/pdf',
            dialogTitle: `Exportar Relatório de Podas (${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'pdf-technical-quant',
      shortcutKey: '8',
      label: 'Relatório Técnico e Quantitativo CEMIG (PDF)',
      description: '03_Relatorio_Tecnico_e_Quantitativo.pdf',
      badge: 'QUANT.',
      onSelect: () =>
        runExportTask(ctx, 'Gerando Relatório Técnico e Quantitativo (PDF)...', async () => {
          const filename = '03_Relatorio_Tecnico_e_Quantitativo.pdf';
          const blob = generateTechnicalQuantitativePdfBlob(bundle);
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/pdf',
            dialogTitle: `Exportar Relatório Técnico e Quantitativo (${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'pdf-poles-photobook',
      shortcutKey: '9',
      label: 'Caderno Fotográfico de Postes (PDF)',
      description: '04_Relatorio_Fotografico_Postes.pdf',
      badge: 'FOTOS PDF',
      onSelect: () =>
        runExportTask(ctx, 'Gerando Caderno Fotográfico de Postes (PDF)...', async () => {
          const filename = '04_Relatorio_Fotografico_Postes.pdf';
          const blob = generatePolesPhotoBookPdfBlob(bundle);
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/pdf',
            dialogTitle: `Exportar Caderno Fotográfico de Postes (${filename})`,
          });
          return filename;
        }),
    },
  ];
}

export function buildPhotoQuickExportOptions(
  ctx: QuickExportContext,
): QuickPickOption[] {
  const { bundle, includePhotoWatermark = true } = ctx;
  const projectName = bundle.project.name;
  const safeName = sanitizeFilename(projectName) || 'Servico';
  const today = new Date().toISOString().slice(0, 10);

  const allPhotos = collectAllProjectPhotos(bundle);
  const normalSurveyPhotos = allPhotos.filter(
    (p) => p.category === 'POSTE' || p.category === 'CERCA',
  );
  const pruningAndClearancePhotos = allPhotos.filter(
    (p) => p.category === 'PODA' || p.category === 'AFASTAMENTO',
  );

  return [
    {
      id: 'photos-only-zip',
      shortcutKey: '1',
      label: 'Todas as Fotos do Serviço (.ZIP)',
      description: 'Pacote APENAS_FOTOS.zip (mesmo botão da aba Exportar)',
      badge: `${allPhotos.length}`,
      onSelect: () =>
        runExportTask(ctx, 'Compactando todas as fotos (.ZIP)...', async () => {
          const filename = buildServiceExportFilename(projectName, 'APENAS_FOTOS', 'zip');
          const photosZip = await generatePhotosOnlyZipBlob(bundle, {
            includeWatermark: includePhotoWatermark,
            onProgress: (cur, tot, fname) =>
              ctx.onProgress(`Empacotando foto ${cur} de ${tot}: ${fname}`),
          });
          await exportFileNativeOrWeb({
            filename,
            blob: photosZip,
            mimeType: 'application/zip',
            dialogTitle: `Exportar Fotos (.ZIP) (${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'photos-normal-survey',
      shortcutKey: '2',
      label: 'Fotos do Levantamento Normal — Postes e Cercas (.ZIP)',
      description: 'Apenas categorias POSTE e CERCA com manifesto UTM',
      badge: `${normalSurveyPhotos.length}`,
      disabled: normalSurveyPhotos.length === 0,
      onSelect: () =>
        runExportTask(ctx, 'Compactando fotos do levantamento normal...', async () => {
          const filename = buildServiceExportFilename(
            projectName,
            'fotos_levantamento_normal',
            'zip',
          );
          const blob = await generatePhotosZipBlob(
            projectName,
            normalSurveyPhotos,
            (cur, tot, fname) =>
              ctx.onProgress(`Empacotando foto ${cur} de ${tot}: ${fname}`),
          );
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/zip',
            dialogTitle: `Exportar Fotos do Levantamento Normal (${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'photos-pruning-clearance',
      shortcutKey: '3',
      label: 'Fotos de Poda e Afastamento (.ZIP)',
      description: 'Apenas categorias PODA e AFASTAMENTO com manifesto UTM',
      badge: `${pruningAndClearancePhotos.length}`,
      disabled: pruningAndClearancePhotos.length === 0,
      onSelect: () =>
        runExportTask(ctx, 'Compactando fotos de poda e afastamento...', async () => {
          const filename = buildServiceExportFilename(
            projectName,
            'fotos_poda_afastamento',
            'zip',
          );
          const blob = await generatePhotosZipBlob(
            projectName,
            pruningAndClearancePhotos,
            (cur, tot, fname) =>
              ctx.onProgress(`Empacotando foto ${cur} de ${tot}: ${fname}`),
          );
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/zip',
            dialogTitle: `Exportar Fotos de Poda e Afastamento (${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'photos-prunings-dossier',
      shortcutKey: '4',
      label: 'Dossiê Completo de Podas (.ZIP)',
      description: 'Havoc_Dossie_Podas.zip (relatório + KML + fotos de poda)',
      badge: 'DOSSIÊ',
      onSelect: () =>
        runExportTask(ctx, 'Compactando Dossiê de Podas (.ZIP)...', async () => {
          const filename = `Havoc_Dossie_Podas_${safeName}_${today}.zip`;
          const podasZip = await generatePruningsDossierZipBlob(bundle, {
            includeWatermark: includePhotoWatermark,
            onProgress: (cur, tot, fname) =>
              ctx.onProgress(`Empacotando Dossiê Podas — foto ${cur} de ${tot}: ${fname}`),
          });
          await exportFileNativeOrWeb({
            filename,
            blob: podasZip,
            mimeType: 'application/zip',
            dialogTitle: `Exportar Dossiê de Podas (.ZIP) (${filename})`,
          });
          return filename;
        }),
    },
    {
      id: 'photos-gallery-manifest',
      shortcutKey: '5',
      label: 'Galeria Completa com Manifesto UTM (.ZIP)',
      description: 'Todas as categorias organizadas por pasta + CSV/JSON',
      badge: `${allPhotos.length}`,
      disabled: allPhotos.length === 0,
      onSelect: () =>
        runExportTask(ctx, 'Compactando galeria completa com manifesto...', async () => {
          const filename = buildServiceExportFilename(
            projectName,
            'galeria_fotos',
            'zip',
          );
          const blob = await generatePhotosZipBlob(
            projectName,
            allPhotos,
            (cur, tot, fname) =>
              ctx.onProgress(`Empacotando foto ${cur} de ${tot}: ${fname}`),
          );
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'application/zip',
            dialogTitle: `Exportar Galeria de Fotos (${filename})`,
          });
          return filename;
        }),
    },
  ];
}
