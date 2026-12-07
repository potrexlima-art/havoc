import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  Camera,
  CheckCircle,
  ClipboardList,
  CloudLightning,
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Globe,
  Plug,
  Radio,
  RefreshCw,
  Route,
  Ruler,
  Sparkles,
  Trees,
  Upload,
  Wind,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  AppSettings,
  ClearanceRecord,
  ConnectionPhase,
  CroquiAnnotation,
  FenceRecord,
  FieldPhoto,
  HighwayOccupationRecord,
  LiveTelemetry,
  ManualSketchRecord,
  NetworkSpan,
  PlacedCemigBlock,
  Project,
  ProjectRoadProfile,
  PruningRecord,
  PruningSeverity,
  ServiceDropRecord,
  SurveyPoint,
  SurveyorProfile,
  TechnicalSectionRecord,
  TransmissionCrossingRecord,
  TreeAiAnalysis,
  VectorDrawingStroke,
  WeatherSnapshot,
} from '../types/models';
import { ClearancePanel } from './ClearancePanel';
import { fetchFieldWeather } from '../lib/weather';
import { latLngToUtm } from '../lib/coords';
import { analyzeTreePhoto } from '../lib/cemigRag';
import {
  generateSimulatedTreePhoto,
  renderPruningWatermarkedPhoto,
} from '../lib/watermark';
import { generateDxfString } from '../lib/exporters/dxfExporter';
import { generateKmlString, generateKmzBlob } from '../lib/exporters/kmlExporter';
import {
  generateCsvString,
  generateXlsxUint8Array,
} from '../lib/exporters/spreadsheetExporter';
import { generatePdfBlob } from '../lib/exporters/pdfExporter';
import {
  type CroquiSheetFormat,
  generateCroquiA4PdfBlob,
} from '../lib/exporters/croquiA4Exporter';
import {
  generateBuildingClearancePdfBlob,
  generateCompleteProjectZipBlob,
  generatePhotosOnlyZipBlob,
  generatePruningsDossierZipBlob,
} from '../lib/exporters/completePackageExporter';
import { sanitizeFilename } from '../lib/exporters/downloadHelper';
import {
  PAVEMENT_CUT_LABELS,
  POLE_TYPE_LABELS,
  buildQuantitativeSummary,
} from '../lib/deflectionAndSummary';
import { generateDocxBlob } from '../lib/exporters/docxExporter';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
  exportTextFileNativeOrWeb,
} from '../lib/exporters/exportFileHelper';
import { SurveyorProfileTab } from './SurveyorProfileTab';
import { PhotoGalleryEditor } from './PhotoGalleryEditor';
import { PhotoExportPanel } from './PhotoExportPanel';
import { HighwayOccupationPanel } from './HighwayOccupationPanel';
import { TransmissionCrossingPanel } from './TransmissionCrossingPanel';
import { RoadClearanceReportSection } from './RoadClearanceReportSection';
import { getPruningPhotos, normalizePruningPhotos } from '../lib/photoAttachments';
import type { ExportBundle } from '../lib/exporters/types';
import type {
  CapturedCoordTarget,
  ClearanceDraftSeed,
} from '../lib/manualCapture';

export type FieldSubTab =
  | 'CLEARANCE'
  | 'HIGHWAY'
  | 'LT_CROSSING'
  | 'WEATHER'
  | 'PRUNING'
  | 'DROPS'
  | 'PHOTOS'
  | 'EXPORT'
  | 'RTK_CONFIG';

interface FieldModulesPanelProps {
  initialSubTab?: FieldSubTab;
  project: Project;
  points: SurveyPoint[];
  spans: NetworkSpan[];
  fences?: FenceRecord[];
  manualSketches?: ManualSketchRecord[];
  vectorDrawings?: VectorDrawingStroke[];
  technicalSections?: TechnicalSectionRecord[];
  highwayOccupations?: HighwayOccupationRecord[];
  transmissionCrossings?: TransmissionCrossingRecord[];
  cemigBlocks?: PlacedCemigBlock[];
  annotations: CroquiAnnotation[];
  photos: FieldPhoto[];
  prunings: PruningRecord[];
  serviceDrops: ServiceDropRecord[];
  clearances: ClearanceRecord[];
  telemetry: LiveTelemetry;
  pendingPruningCoord?: CapturedCoordTarget | null;
  onClearPendingPruningCoord?: () => void;
  pendingClearanceSeed?: ClearanceDraftSeed | null;
  onClearPendingClearanceSeed?: () => void;
  settings: AppSettings;
  croquiSnapshot?: string;
  sunlightMode: boolean;
  rtkSimulatorOn: boolean;
  bleDeviceName: string | null;
  nmeaLog: string[];
  onToggleRtkSimulator: () => void;
  onConnectBleRtk: () => void;
  onDisconnectBleRtk: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddPruning: (p: PruningRecord) => Promise<void>;
  onUpdatePruning?: (p: PruningRecord) => Promise<void>;
  onDeletePruning: (id: string) => Promise<void>;
  onAddServiceDrop: (d: ServiceDropRecord) => Promise<void>;
  onDeleteServiceDrop: (id: string) => Promise<void>;
  onSaveClearance: (c: ClearanceRecord) => Promise<void>;
  onDeleteClearance: (id: string) => Promise<void>;
  onSaveHighwayOccupation?: (rec: HighwayOccupationRecord) => Promise<void>;
  onDeleteHighwayOccupation?: (id: string) => Promise<void>;
  onSaveTransmissionCrossing?: (rec: TransmissionCrossingRecord) => Promise<void>;
  onDeleteTransmissionCrossing?: (id: string) => Promise<void>;
  onUpdateProjectRoadProfile?: (profile: ProjectRoadProfile) => Promise<void>;
  onSaveSurveyorProfile?: (
    profile: SurveyorProfile,
    saveAsDefault: boolean,
  ) => Promise<void>;
  onExportHavocPackage?: () => Promise<void>;
  onImportHavocPackage?: (file: File) => Promise<void>;
  onMergeHavocPackage?: (file: File) => Promise<void>;
  onOpenLocalSync?: () => void;
}

export const FieldModulesPanel: React.FC<FieldModulesPanelProps> = ({
  initialSubTab = 'WEATHER',
  project,
  points,
  spans,
  fences = [],
  manualSketches = [],
  vectorDrawings = [],
  technicalSections = [],
  highwayOccupations = [],
  transmissionCrossings = [],
  cemigBlocks = [],
  annotations,
  photos,
  prunings,
  serviceDrops,
  clearances,
  telemetry,
  pendingPruningCoord,
  onClearPendingPruningCoord,
  pendingClearanceSeed,
  onClearPendingClearanceSeed,
  settings,
  croquiSnapshot,
  sunlightMode,
  rtkSimulatorOn,
  bleDeviceName,
  nmeaLog,
  onToggleRtkSimulator,
  onConnectBleRtk,
  onDisconnectBleRtk,
  onUpdateSettings,
  onAddPruning,
  onUpdatePruning,
  onDeletePruning,
  onAddServiceDrop,
  onDeleteServiceDrop,
  onSaveClearance,
  onDeleteClearance,
  onSaveHighwayOccupation,
  onDeleteHighwayOccupation,
  onSaveTransmissionCrossing,
  onDeleteTransmissionCrossing,
  onUpdateProjectRoadProfile,
  onSaveSurveyorProfile,
  onExportHavocPackage,
  onImportHavocPackage,
  onMergeHavocPackage,
  onOpenLocalSync,
}) => {
  const [subTab, setSubTab] = useState<FieldSubTab>(initialSubTab);
  const [croquiFormat, setCroquiFormat] = useState<CroquiSheetFormat>('A4');
  const [croquiOrientation, setCroquiOrientation] = useState<'LANDSCAPE' | 'PORTRAIT'>('LANDSCAPE');
  const [croquiScalePct, setCroquiScalePct] = useState<number>(100);
  const havocMergeInputRef = useRef<HTMLInputElement | null>(null);

  // Weather state
  const [weather, setWeather] = useState<WeatherSnapshot | undefined>(
    settings.cachedWeather,
  );
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherErr, setWeatherErr] = useState('');

  // Pruning form state
  const [species, setSpecies] = useState('Sibipiruna');
  const [scientificName, setScientificName] = useState('');
  const [treeSize, setTreeSize] = useState<PruningRecord['treeSize']>('MEDIO');
  const [estimatedHeightM, setEstimatedHeightM] = useState<number>(8.5);
  const [pruningType, setPruningType] = useState<PruningSeverity>('LEVE');
  const [distMt, setDistMt] = useState(1.2);
  const [distBt, setDistBt] = useState(0.5);
  const [podaNotes, setPodaNotes] = useState('');
  const [podaRawPhoto, setPodaRawPhoto] = useState<string>('');
  const [podaStampedPhoto, setPodaStampedPhoto] = useState<string>('');
  const [podaThumbPhoto, setPodaThumbPhoto] = useState<string>('');
  const [treeAi, setTreeAi] = useState<TreeAiAnalysis | null>(null);
  const [treeAnalyzing, setTreeAnalyzing] = useState(false);
  const treeFileInputRef = useRef<HTMLInputElement | null>(null);
  const havocImportInputRef = useRef<HTMLInputElement | null>(null);

  // Service drop form state
  const [dropPointId, setDropPointId] = useState(points[0]?.id ?? '');
  const [dropQty, setDropQty] = useState(1);
  const [dropPhase, setDropPhase] = useState<ConnectionPhase>('BIFASICO');
  const [dropPattern, setDropPattern] =
    useState<ServiceDropRecord['patternType']>('TIPO_B');
  const [dropGauge, setDropGauge] = useState('16 mm² Multiplexado Al');
  const [meterNum, setMeterNum] = useState('');
  const [instNum, setInstNum] = useState('');
  const [compliant, setCompliant] = useState(true);
  const [ncReason, setNcReason] = useState('');

  // Export busy state
  const [exportMsg, setExportMsg] = useState('');
  const [includePhotoWatermark, setIncludePhotoWatermark] = useState(true);
  const [includeKmlInPdf, setIncludeKmlInPdf] = useState(true);
  const [zipBusy, setZipBusy] = useState(false);

  const refreshWeather = async () => {
    setWeatherLoading(true);
    setWeatherErr('');
    try {
      const snap = await fetchFieldWeather(telemetry.lat, telemetry.lng);
      setWeather(snap);
      onUpdateSettings({ cachedWeather: snap });
    } catch (err) {
      setWeatherErr(
        err instanceof Error
          ? err.message
          : 'Sem conexão. Exibindo último registro em cache.',
      );
    } finally {
      setWeatherLoading(false);
    }
  };

  const processTreeImageWithAi = async (rawDataUrl: string) => {
    setPodaRawPhoto(rawDataUrl);
    setTreeAnalyzing(true);
    try {
      const analysis = await analyzeTreePhoto(
        rawDataUrl,
        settings.geminiApiKey,
        `${species} ${podaNotes}`,
      );
      setTreeAi(analysis);
      const displaySpecies = analysis.scientificName
        ? `${analysis.popularName} (${analysis.scientificName})`
        : analysis.popularName;
      setSpecies(displaySpecies);
      setScientificName(analysis.scientificName);
      setTreeSize(analysis.treeSize);
      setEstimatedHeightM(analysis.estimatedHeightM);
      setDistMt(analysis.suggestedDistanceMtM);
      setDistBt(analysis.suggestedDistanceBtM);
      setPruningType(analysis.recommendedPruningType);
      setPodaNotes(analysis.riskSummary);

      const utm = latLngToUtm(telemetry.lat, telemetry.lng, project.utmZone);
      const nextCode = `PD-${String(prunings.length + 1).padStart(3, '0')}`;
      const stamped = await renderPruningWatermarkedPhoto(rawDataUrl, {
        projectName: project.name,
        code: nextCode,
        species: analysis.popularName,
        scientificName: analysis.scientificName,
        treeSize: analysis.treeSize,
        estimatedHeightM: analysis.estimatedHeightM,
        pruningType: analysis.recommendedPruningType,
        distanceMtM: analysis.suggestedDistanceMtM,
        distanceBtM: analysis.suggestedDistanceBtM,
        easting: utm.easting,
        northing: utm.northing,
        utmZone: utm.zone,
        utmHemisphere: utm.hemisphere,
        elevation: telemetry.elevation,
        capturedAt: new Date().toISOString(),
        notes: analysis.riskSummary,
      });
      setPodaStampedPhoto(stamped.dataUrl);
      setPodaThumbPhoto(stamped.thumbnailDataUrl);
    } finally {
      setTreeAnalyzing(false);
    }
  };

  const handleTreePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        await processTreeImageWithAi(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSavePruning = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetLat = pendingPruningCoord?.lat ?? telemetry.lat;
    const targetLng = pendingPruningCoord?.lng ?? telemetry.lng;
    const targetElev = pendingPruningCoord?.elevation ?? telemetry.elevation;
    const utm = pendingPruningCoord
      ? {
          easting: pendingPruningCoord.easting,
          northing: pendingPruningCoord.northing,
          zone: pendingPruningCoord.utmZone,
          hemisphere: pendingPruningCoord.utmHemisphere,
        }
      : latLngToUtm(targetLat, targetLng, project.utmZone);
    const code = `PD-${String(prunings.length + 1).padStart(3, '0')}`;

    let finalPhoto = podaStampedPhoto;
    let finalThumb = podaThumbPhoto;
    if (podaRawPhoto) {
      const reStamped = await renderPruningWatermarkedPhoto(podaRawPhoto, {
        projectName: project.name,
        code,
        species,
        scientificName: scientificName || undefined,
        treeSize,
        estimatedHeightM,
        pruningType,
        distanceMtM: distMt,
        distanceBtM: distBt,
        easting: utm.easting,
        northing: utm.northing,
        utmZone: utm.zone,
        utmHemisphere: utm.hemisphere,
        elevation: targetElev,
        capturedAt: new Date().toISOString(),
        notes: podaNotes,
      });
      finalPhoto = reStamped.dataUrl;
      finalThumb = reStamped.thumbnailDataUrl;
    }

    await onAddPruning({
      id: `poda-${Date.now()}`,
      projectId: project.id,
      code,
      species,
      scientificName: scientificName || undefined,
      treeSize,
      estimatedHeightM,
      distanceMtM: distMt,
      distanceBtM: distBt,
      pruningType,
      networkRisk: treeAi?.networkContactRisk,
      lat: targetLat,
      lng: targetLng,
      easting: utm.easting,
      northing: utm.northing,
      elevation: targetElev,
      photoDataUrl: finalPhoto || undefined,
      photoThumbnailDataUrl: finalThumb || undefined,
      aiAnalysis: treeAi ?? undefined,
      notes: podaNotes,
      createdAt: new Date().toISOString(),
    });
    onClearPendingPruningCoord?.();
    setPodaNotes('');
    setScientificName('');
    setPodaRawPhoto('');
    setPodaStampedPhoto('');
    setPodaThumbPhoto('');
    setTreeAi(null);
  };

  const handleSaveDrop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dropPointId && !points[0]) return;
    await onAddServiceDrop({
      id: `ramal-${Date.now()}`,
      projectId: project.id,
      pointId: dropPointId || points[0].id,
      quantity: dropQty,
      phase: dropPhase,
      cableGauge: dropGauge,
      meterNumber: meterNum || 'S/N',
      installationNumber: instNum || 'S/N',
      compliant,
      nonConformityReason: compliant ? undefined : ncReason,
      patternType: dropPattern,
      notes: '',
      createdAt: new Date().toISOString(),
    });
    setMeterNum('');
    setInstNum('');
    setNcReason('');
  };

  const bundle: ExportBundle = {
    project,
    points,
    spans,
    fences,
    manualSketches,
    vectorDrawings,
    technicalSections,
    highwayOccupations,
    transmissionCrossings,
    cemigBlocks,
    annotations,
    photos,
    prunings,
    serviceDrops,
    clearances,
  };

  const runExport = async (
    kind:
      | 'DXF'
      | 'KML'
      | 'KMZ'
      | 'CSV'
      | 'XLSX'
      | 'PDF'
      | 'CROQUI_A4'
      | 'DOCX'
      | 'FULL_ZIP'
      | 'PHOTOS_ZIP'
      | 'BUILDING_CLEARANCE_PDF'
      | 'PRUNINGS_DOSSIER_ZIP',
  ) => {
    setExportMsg(`Gerando ${kind} do serviço "${project.name}"...`);
    if (
      kind === 'FULL_ZIP' ||
      kind === 'PHOTOS_ZIP' ||
      kind === 'PRUNINGS_DOSSIER_ZIP'
    ) {
      setZipBusy(true);
    }
    try {
      let filename = '';
      let savedPathHint = '';
      if (kind === 'DXF') {
        filename = buildServiceExportFilename(project.name, 'CROQUI_CEMIG', 'dxf');
        const res = await exportTextFileNativeOrWeb(
          generateDxfString(bundle),
          filename,
          'application/dxf;charset=utf-8',
          `Exportar CAD (${filename})`,
        );
        savedPathHint = res.savedPath ? ` (${res.savedPath})` : '';
      } else if (kind === 'KML') {
        filename = buildServiceExportFilename(project.name, '', 'kml');
        await exportTextFileNativeOrWeb(
          generateKmlString(bundle),
          filename,
          'application/vnd.google-earth.kml+xml',
          `Exportar KML (${filename})`,
        );
      } else if (kind === 'KMZ') {
        filename = buildServiceExportFilename(project.name, 'fotos', 'kmz');
        const blob = await generateKmzBlob(bundle);
        await exportFileNativeOrWeb({
          filename,
          blob,
          mimeType: 'application/vnd.google-earth.kmz',
          dialogTitle: `Exportar KMZ (${filename})`,
        });
      } else if (kind === 'CSV') {
        filename = buildServiceExportFilename(project.name, '', 'csv');
        await exportTextFileNativeOrWeb(
          generateCsvString(bundle),
          filename,
          'text/csv;charset=utf-8',
          `Exportar CSV (${filename})`,
        );
      } else if (kind === 'XLSX') {
        filename = buildServiceExportFilename(project.name, '', 'xlsx');
        const arr = generateXlsxUint8Array(bundle);
        const copy = new Uint8Array(arr.length);
        copy.set(arr);
        await exportFileNativeOrWeb({
          filename,
          blob: new Blob([copy], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          }),
          mimeType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          dialogTitle: `Exportar Planilha (${filename})`,
        });
      } else if (kind === 'PDF') {
        filename = buildServiceExportFilename(project.name, 'relatorio', 'pdf');
        const blob = generatePdfBlob(bundle, croquiSnapshot);
        await exportFileNativeOrWeb({
          filename,
          blob,
          mimeType: 'application/pdf',
          dialogTitle: `Exportar Relatório PDF (${filename})`,
        });
      } else if (kind === 'CROQUI_A4') {
        filename = buildServiceExportFilename(
          project.name,
          `croqui_${croquiFormat}_300dpi`,
          'pdf',
        );
        const blob = generateCroquiA4PdfBlob(croquiSnapshot ?? '', {
          project,
          sheetFormat: croquiFormat,
          drawingScalePct: croquiScalePct,
          orientation: croquiOrientation,
          marginMm: 10,
          includeCemigStamp: true,
          dpi: 300,
          scaleLabel: `${croquiScalePct}%`,
          pointsCount: points.length,
          spansCount: spans.length,
          totalSpanM: spans.reduce((acc, s) => acc + s.lengthM, 0),
          fencesCount: fences.length,
          pruningsCount: prunings.length,
        });
        await exportFileNativeOrWeb({
          filename,
          blob,
          mimeType: 'application/pdf',
          dialogTitle: `Exportar Croqui ${croquiFormat} 300 DPI (${filename})`,
        });
      } else if (kind === 'DOCX') {
        filename = buildServiceExportFilename(project.name, 'relatorio', 'docx');
        const blob = await generateDocxBlob(bundle, croquiSnapshot);
        await exportFileNativeOrWeb({
          filename,
          blob,
          mimeType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          dialogTitle: `Exportar Word (${filename})`,
        });
      } else if (kind === 'FULL_ZIP') {
        const safeName = sanitizeFilename(project.name) || 'Servico';
        const today = new Date().toISOString().slice(0, 10);
        filename = `Havoc_${safeName}_${today}.zip`;
        const satPdf = croquiSnapshot
          ? generateCroquiA4PdfBlob(croquiSnapshot, {
              project,
              sheetFormat: croquiFormat,
              drawingScalePct: croquiScalePct,
              orientation: croquiOrientation,
              marginMm: 10,
              includeCemigStamp: true,
              dpi: 300,
              pointsCount: points.length,
              spansCount: spans.length,
              totalSpanM: spans.reduce(
                (acc, s) => acc + (s.manualLengthM ?? s.lengthM),
                0,
              ),
              fencesCount: fences.length,
              pruningsCount: prunings.length,
            })
          : undefined;
        const zipBlob = await generateCompleteProjectZipBlob(bundle, {
          includeWatermark: includePhotoWatermark,
          includeKmlInPdf,
          scaleDenom: 1000,
          satCroquiPdfBlob: satPdf,
        });
        await exportFileNativeOrWeb({
          filename,
          blob: zipBlob,
          mimeType: 'application/zip',
          dialogTitle: `Exportar Pacote Completo (${filename})`,
        });
      } else if (kind === 'PHOTOS_ZIP') {
        filename = buildServiceExportFilename(project.name, 'APENAS_FOTOS', 'zip');
        const photosZip = await generatePhotosOnlyZipBlob(bundle, {
          includeWatermark: includePhotoWatermark,
        });
        await exportFileNativeOrWeb({
          filename,
          blob: photosZip,
          mimeType: 'application/zip',
          dialogTitle: `Exportar Fotos (.ZIP) (${filename})`,
        });
      } else if (kind === 'BUILDING_CLEARANCE_PDF') {
        const safeName = sanitizeFilename(project.name) || 'Servico';
        filename = `Relatorio_Afastamento_Rede_Predial_${safeName}.pdf`;
        const blob = generateBuildingClearancePdfBlob(bundle);
        await exportFileNativeOrWeb({
          filename,
          blob,
          mimeType: 'application/pdf',
          dialogTitle: `Exportar PDF Afastamento Predial (${filename})`,
        });
      } else if (kind === 'PRUNINGS_DOSSIER_ZIP') {
        const safeName = sanitizeFilename(project.name) || 'Servico';
        const today = new Date().toISOString().slice(0, 10);
        filename = `Havoc_Dossie_Podas_${safeName}_${today}.zip`;
        const podasZip = await generatePruningsDossierZipBlob(bundle, {
          includeWatermark: includePhotoWatermark,
        });
        await exportFileNativeOrWeb({
          filename,
          blob: podasZip,
          mimeType: 'application/zip',
          dialogTitle: `Exportar Dossiê de Podas (.ZIP) (${filename})`,
        });
      }
      setExportMsg(`${kind} (${filename}) exportado com sucesso!${savedPathHint}`);
    } catch (err) {
      setExportMsg(
        `Erro ao exportar ${kind}: ${err instanceof Error ? err.message : 'desconhecido'}`,
      );
    } finally {
      setZipBusy(false);
    }
  };

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-800 text-slate-100';

  const pointMap = new Map(points.map((p) => [p.id, p]));

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Sub-navigation */}
      <div className={`border-b px-3 py-2 flex gap-1.5 overflow-x-auto ${cardBg}`}>
        {(
          [
            ['CLEARANCE', Ruler, 'Afastamento'],
            ['HIGHWAY', Route, 'Faixa DER/DNIT'],
            ['LT_CROSSING', Zap, 'Travessia LT'],
            ['WEATHER', CloudLightning, 'Clima'],
            ['PRUNING', Trees, 'Podas'],
            ['DROPS', Plug, 'Ramais'],
            ['PHOTOS', Camera, 'Fotos'],
            ['EXPORT', Download, 'Exportar'],
            ['RTK_CONFIG', Radio, 'RTK & Config'],
          ] as const
        ).map(([id, Icon, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap border ${
              subTab === id
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'border-slate-700 opacity-75'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto havoc-scroll p-3 space-y-3">
        {/* ================= CLEARANCE (AFASTAMENTO CEMIG) ================= */}
        {subTab === 'CLEARANCE' && (
          <div className="space-y-4">
            <ClearancePanel
              project={project}
              points={points}
              clearances={clearances}
              telemetry={telemetry}
              pendingSeed={pendingClearanceSeed}
              onConsumePendingSeed={onClearPendingClearanceSeed}
              sunlightMode={sunlightMode}
              onSaveClearance={onSaveClearance}
              onDeleteClearance={onDeleteClearance}
            />
            <RoadClearanceReportSection
              bundle={bundle}
              croquiSnapshot={croquiSnapshot}
              sunlightMode={sunlightMode}
              onUpdateProjectRoadProfile={onUpdateProjectRoadProfile}
            />
          </div>
        )}

        {/* ================= HIGHWAY RIGHT-OF-WAY (DER / DNIT) ================= */}
        {subTab === 'HIGHWAY' && (
          <HighwayOccupationPanel
            project={project}
            points={points}
            records={highwayOccupations}
            sunlightMode={sunlightMode}
            onSaveRecord={async (rec) => {
              await onSaveHighwayOccupation?.(rec);
            }}
            onDeleteRecord={async (id) => {
              await onDeleteHighwayOccupation?.(id);
            }}
          />
        )}

        {/* ================= TRANSMISSION LINE CROSSING (JANELA LT) ================= */}
        {subTab === 'LT_CROSSING' && (
          <TransmissionCrossingPanel
            project={project}
            points={points}
            records={transmissionCrossings}
            sunlightMode={sunlightMode}
            onSaveRecord={async (rec) => {
              await onSaveTransmissionCrossing?.(rec);
            }}
            onDeleteRecord={async (id) => {
              await onDeleteTransmissionCrossing?.(id);
            }}
          />
        )}

        {/* ================= WEATHER ================= */}
        {subTab === 'WEATHER' && (
          <div className="space-y-3">
            <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black">
                    Condição Climática & Segurança de Campo
                  </h3>
                  <p className="text-xs opacity-70">
                    Coord: {telemetry.lat.toFixed(4)}, {telemetry.lng.toFixed(4)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={refreshWeather}
                  disabled={weatherLoading}
                  className="px-3 py-1.5 rounded-xl bg-sky-500 text-slate-950 font-bold text-xs flex items-center gap-1.5"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${weatherLoading ? 'animate-spin' : ''}`}
                  />
                  Atualizar
                </button>
              </div>

              {weatherErr && <p className="text-xs text-amber-400">{weatherErr}</p>}

              {weather ? (
                <>
                  {weather.fieldSafetyAlert && (
                    <div className="rounded-xl border border-red-500/50 bg-red-500/15 p-3 text-xs text-red-300 font-bold flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{weather.fieldSafetyAlert}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="p-3 rounded-xl bg-slate-950/40 border border-slate-800">
                      <div className="opacity-65 text-[10px]">TEMPERATURA</div>
                      <div className="text-xl font-black text-amber-400">
                        {weather.temperatureC}°C
                      </div>
                      <div className="text-[11px]">{weather.weatherLabel}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950/40 border border-slate-800">
                      <div className="opacity-65 text-[10px]">VENTO / RAJADAS</div>
                      <div className="text-xl font-black text-sky-400 flex items-center gap-1">
                        <Wind className="w-4 h-4" />
                        {weather.windSpeedKmh}
                      </div>
                      <div className="text-[11px]">
                        Rajada: {weather.windGustKmh} km/h
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950/40 border border-slate-800">
                      <div className="opacity-65 text-[10px]">CHUVA / UMIDADE</div>
                      <div className="text-xl font-black text-emerald-400">
                        {weather.precipitationProbPct}%
                      </div>
                      <div className="text-[11px]">Umid: {weather.humidityPct}%</div>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-950/40 border border-slate-800">
                      <div className="opacity-65 text-[10px]">RAIOS & VOO DRONE</div>
                      <div className="text-sm font-black mt-1">
                        Raios: {weather.lightningRisk}
                      </div>
                      <div
                        className={`text-[11px] font-bold ${
                          weather.droneFlightSafe
                            ? 'text-emerald-400'
                            : 'text-red-400'
                        }`}
                      >
                        Drone: {weather.droneFlightSafe ? 'LIBERADO' : 'RESTRITO'}
                      </div>
                    </div>
                  </div>
                  <p className="text-[10px] opacity-60">
                    Última atualização (cache offline):{' '}
                    {new Date(weather.fetchedAt).toLocaleString('pt-BR')}
                  </p>
                </>
              ) : (
                <p className="text-xs opacity-70 py-4 text-center">
                  Clique em &quot;Atualizar&quot; quando houver sinal para baixar e cachear a previsão Open-Meteo da área.
                </p>
              )}
            </div>
          </div>
        )}

        {/* ================= PRUNING ================= */}
        {subTab === 'PRUNING' && (
          <div className="space-y-3">
            <form
              onSubmit={handleSavePruning}
              className={`rounded-2xl border p-3.5 space-y-3 text-xs ${cardBg}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-black text-emerald-400 flex items-center gap-1.5">
                  <Trees className="w-4 h-4" />
                  Registrar Interferência Arbórea / Poda
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={treeAnalyzing}
                    onClick={() => treeFileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-xl bg-purple-600 text-white font-bold text-xs flex items-center gap-1.5 shadow disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {treeAnalyzing
                      ? 'Identificando IA...'
                      : 'Identificar Árvore por Foto (IA)'}
                  </button>
                  <button
                    type="button"
                    disabled={treeAnalyzing}
                    onClick={() => processTreeImageWithAi(generateSimulatedTreePhoto())}
                    className="px-2.5 py-1.5 rounded-xl border border-emerald-500/40 text-emerald-400 font-semibold text-xs flex items-center gap-1"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Foto Teste IA
                  </button>
                  <input
                    ref={treeFileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleTreePhotoUpload}
                    className="hidden"
                  />
                </div>
              </div>

              {pendingPruningCoord && (
                <div className="rounded-xl border border-purple-500/40 bg-purple-500/15 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono font-bold text-purple-200">
                    Coordenada da Mira (Satélite): E{' '}
                    {pendingPruningCoord.easting.toFixed(2)}m | N{' '}
                    {pendingPruningCoord.northing.toFixed(2)}m | Z{' '}
                    {pendingPruningCoord.elevation.toFixed(2)}m
                  </span>
                  {onClearPendingPruningCoord && (
                    <button
                      type="button"
                      onClick={onClearPendingPruningCoord}
                      className="px-2 py-0.5 rounded bg-slate-800 border border-slate-600 text-slate-200 font-bold"
                    >
                      Usar GPS
                    </button>
                  )}
                </div>
              )}

              {treeAi && (
                <div className="rounded-xl border border-purple-500/40 bg-purple-500/10 p-2.5 space-y-1">
                  <div className="flex items-center justify-between font-bold text-purple-300">
                    <span className="flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      IA Multimodal ({treeAi.source} • Confiança {treeAi.confidence})
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px]">
                      Risco: {treeAi.networkContactRisk}
                    </span>
                  </div>
                  <p>
                    <b>Espécie:</b> {treeAi.popularName} (<i>{treeAi.scientificName}</i>) •{' '}
                    <b>Porte:</b> {treeAi.treeSize} (≈{treeAi.estimatedHeightM}m) •{' '}
                    <b>Poda Sugerida:</b> {treeAi.recommendedPruningType}
                  </p>
                </div>
              )}

              {podaStampedPhoto && (
                <div className="rounded-xl overflow-hidden border border-emerald-500/40 bg-black">
                  <img
                    src={podaStampedPhoto}
                    alt="Foto da árvore carimbada"
                    className="w-full max-h-56 object-contain"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <input
                  type="text"
                  value={species}
                  onChange={(e) => setSpecies(e.target.value)}
                  placeholder="Espécie (Popular / Científica)"
                  className="col-span-2 rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                  required
                />
                <select
                  value={treeSize}
                  onChange={(e) =>
                    setTreeSize(e.target.value as PruningRecord['treeSize'])
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
                >
                  <option value="PEQUENO">Porte Pequeno</option>
                  <option value="MEDIO">Porte Médio</option>
                  <option value="GRANDE">Porte Grande</option>
                </select>
                <select
                  value={pruningType}
                  onChange={(e) =>
                    setPruningType(e.target.value as PruningSeverity)
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
                >
                  <option value="LEVE">Poda Leve / Limpeza</option>
                  <option value="PESADA">Poda Pesada / Rebaixamento</option>
                  <option value="SUPRESSAO">Supressão / Remoção</option>
                </select>
                <input
                  type="number"
                  step="0.1"
                  value={distMt}
                  onChange={(e) => setDistMt(Number(e.target.value))}
                  placeholder="Dist MT (m)"
                  title="Distância da rede MT (m)"
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
                />
                <input
                  type="number"
                  step="0.1"
                  value={distBt}
                  onChange={(e) => setDistBt(Number(e.target.value))}
                  placeholder="Dist BT (m)"
                  title="Distância da rede BT (m)"
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={podaNotes}
                  onChange={(e) => setPodaNotes(e.target.value)}
                  placeholder="Análise de risco BT/MT ou observação de campo"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                />
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-black"
                >
                  Salvar Poda GPS
                </button>
              </div>
            </form>

            <div className="space-y-2">
              {prunings.map((pd) => {
                const pdPhotos = getPruningPhotos(pd);
                return (
                <div
                  key={pd.id}
                  className={`rounded-xl border p-3 space-y-2 text-xs ${cardBg}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-bold flex flex-wrap items-center gap-1.5">
                        <span>
                          {pd.code} • {pd.species} ({pd.treeSize}
                          {pd.estimatedHeightM ? ` ≈${pd.estimatedHeightM}m` : ''})
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px]">
                          {pd.pruningType}
                        </span>
                        {pd.networkRisk && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px]">
                            {pd.networkRisk}
                          </span>
                        )}
                      </div>
                      <div className="opacity-75 font-mono text-[11px] mt-0.5">
                        Dist. MT: {pd.distanceMtM}m | BT: {pd.distanceBtM}m | E:{' '}
                        {pd.easting.toFixed(1)} N: {pd.northing.toFixed(1)}
                      </div>
                      {pd.notes && <div className="opacity-80 mt-0.5">{pd.notes}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeletePruning(pd.id)}
                      className="text-red-400 px-2 py-1 text-[11px] shrink-0"
                    >
                      Excluir
                    </button>
                  </div>
                  {onUpdatePruning && (
                    <div className="pt-2 border-t border-slate-700/40">
                      <PhotoGalleryEditor
                        code={pd.code}
                        photos={pdPhotos}
                        utm={{
                          easting: pd.easting,
                          northing: pd.northing,
                          zone: project.utmZone,
                          hemisphere: project.utmHemisphere,
                        }}
                        compact
                        captionSuggestions={[
                          'Copa da árvore',
                          'Contato com rede MT',
                          'Contato com rede BT',
                          'Tronco / Base',
                          'Vista geral',
                        ]}
                        stampPhoto={async (raw, ctx) =>
                          renderPruningWatermarkedPhoto(raw, {
                            projectName: project.name,
                            code: ctx.label,
                            species: pd.species,
                            scientificName: pd.scientificName,
                            treeSize: pd.treeSize,
                            estimatedHeightM: pd.estimatedHeightM,
                            pruningType: pd.pruningType,
                            distanceMtM: pd.distanceMtM,
                            distanceBtM: pd.distanceBtM,
                            easting: pd.easting,
                            northing: pd.northing,
                            utmZone: project.utmZone,
                            utmHemisphere: project.utmHemisphere,
                            elevation: pd.elevation,
                            capturedAt: new Date().toISOString(),
                            notes: pd.notes,
                          })
                        }
                        onChange={(nextPhotos) =>
                          onUpdatePruning(
                            normalizePruningPhotos({ ...pd, photos: nextPhotos }),
                          )
                        }
                      />
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================= SERVICE DROPS ================= */}
        {subTab === 'DROPS' && (
          <div className="space-y-3">
            <form
              onSubmit={handleSaveDrop}
              className={`rounded-2xl border p-3.5 space-y-2.5 text-xs ${cardBg}`}
            >
              <h3 className="text-sm font-black text-sky-400 flex items-center gap-1.5">
                <Plug className="w-4 h-4" />
                Cadastro de Ramais de Clientes (ND 5.1 / ND 5.2)
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <select
                  value={dropPointId}
                  onChange={(e) => setDropPointId(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
                >
                  {points.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={dropQty}
                  onChange={(e) => setDropQty(Number(e.target.value))}
                  placeholder="Qtd ramais"
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
                />
                <select
                  value={dropPhase}
                  onChange={(e) =>
                    setDropPhase(e.target.value as ConnectionPhase)
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
                >
                  <option value="MONOFASICO">Monofásico</option>
                  <option value="BIFASICO">Bifásico</option>
                  <option value="TRIFASICO">Trifásico</option>
                </select>
                <select
                  value={dropPattern}
                  onChange={(e) =>
                    setDropPattern(
                      e.target.value as ServiceDropRecord['patternType'],
                    )
                  }
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
                >
                  <option value="TIPO_A">Padrão Tipo A</option>
                  <option value="TIPO_B">Padrão Tipo B</option>
                  <option value="TIPO_C">Padrão Tipo C</option>
                  <option value="AGRUPADO">Agrupado (ND 5.2)</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={dropGauge}
                  onChange={(e) => setDropGauge(e.target.value)}
                  placeholder="Bitola do cabo"
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                />
                <input
                  type="text"
                  value={meterNum}
                  onChange={(e) => setMeterNum(e.target.value)}
                  placeholder="Nº Medidor"
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                />
                <input
                  type="text"
                  value={instNum}
                  onChange={(e) => setInstNum(e.target.value)}
                  placeholder="Nº Instalação"
                  className="rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={compliant}
                    onChange={(e) => setCompliant(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Padrão de entrada conforme ND 5.1 / ND 5.2
                </label>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-black"
                >
                  Adicionar Ramal
                </button>
              </div>
              {!compliant && (
                <input
                  type="text"
                  value={ncReason}
                  onChange={(e) => setNcReason(e.target.value)}
                  placeholder="Descreva a não conformidade (ex: travessia < 5,5m)"
                  className="w-full rounded-lg border border-red-500/50 bg-slate-950/60 px-2.5 py-1.5"
                />
              )}
            </form>

            <div className="space-y-2">
              {serviceDrops.map((sd) => (
                <div
                  key={sd.id}
                  className={`rounded-xl border p-3 flex items-center justify-between gap-2 text-xs ${cardBg}`}
                >
                  <div>
                    <div className="font-bold flex items-center gap-1.5">
                      <span>
                        {pointMap.get(sd.pointId)?.code ?? sd.pointId} • {sd.quantity}x{' '}
                        {sd.phase} ({sd.patternType})
                      </span>
                      {sd.compliant ? (
                        <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-red-400" />
                      )}
                    </div>
                    <div className="opacity-75">
                      Cabo: {sd.cableGauge} | Medidor: {sd.meterNumber} | Inst:{' '}
                      {sd.installationNumber}
                    </div>
                    {!sd.compliant && sd.nonConformityReason && (
                      <div className="text-red-400 mt-0.5">
                        NC: {sd.nonConformityReason}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteServiceDrop(sd.id)}
                    className="text-red-400 px-2 py-1 text-[11px]"
                  >
                    Excluir
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================= DEDICATED PHOTOS GALLERY & ZIP EXPORT ================= */}
        {subTab === 'PHOTOS' && (
          <PhotoExportPanel bundle={bundle} sunlightMode={sunlightMode} />
        )}

        {/* ================= EXPORTERS ================= */}
        {subTab === 'EXPORT' && (
          <div className="space-y-3">
            <div className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
              <h3 className="text-sm font-black">
                Exportação Completa do Projeto ({project.name})
              </h3>
              <p className="text-xs opacity-75">
                {points.length} pontos • {spans.length} vãos • {photos.length} fotos •{' '}
                {prunings.length} podas • {serviceDrops.length} ramais
              </p>
              {exportMsg && (
                <div className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-bold">
                  {exportMsg}
                </div>
              )}
            </div>

            {/* Pacote Completo (.ZIP) + Resumo Quantitativo */}
            <div className="rounded-2xl border border-amber-500/50 bg-amber-500/10 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-black text-sm text-amber-300 flex items-center gap-1.5">
                    <FileArchive className="w-4 h-4" />
                    Pacote Completo de Engenharia (.ZIP Unificado)
                  </h4>
                  <p className="opacity-80 mt-0.5">
                    Gera e compartilha um único .ZIP com Croqui Satélite A4, Croqui Fundo Branco A4, Relatório Quantitativo, Cadernos Fotográficos, .DXF, .KML, .CSV e pastas /fotos/postes/ e /fotos/podas/.
                  </p>
                </div>
              </div>

              {(() => {
                const q = buildQuantitativeSummary(bundle);
                return (
                  <div className="rounded-xl border border-slate-700/70 bg-slate-950/60 p-3 space-y-1.5">
                    <div className="font-bold text-cyan-300 flex items-center gap-1.5 text-[11px]">
                      <ClipboardList className="w-3.5 h-3.5" />
                      Resumo Quantitativo ({q.totalPoles} postes • {q.totalAerialM.toFixed(1)}m aéreo • {q.totalSubterraneanM.toFixed(1)}m subt.)
                    </div>
                    <div className="flex flex-wrap gap-2 text-[10px] text-slate-300">
                      {q.polesByTypeAndHeight.map((item) => (
                        <span
                          key={`${item.label}-${item.status}`}
                          className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700"
                        >
                          {item.label} ({item.status}): <b>{item.count}</b>
                        </span>
                      ))}
                      {Object.entries(q.subterraneanByCutM)
                        .filter(([, m]) => m > 0)
                        .map(([cut, m]) => (
                          <span
                            key={cut}
                            className="px-2 py-0.5 rounded bg-orange-500/15 border border-orange-500/40 text-orange-200"
                          >
                            Subt. {PAVEMENT_CUT_LABELS[cut as keyof typeof PAVEMENT_CUT_LABELS] ?? cut}: <b>{m.toFixed(1)}m</b>
                          </span>
                        ))}
                    </div>
                  </div>
                );
              })()}

              <div className="space-y-1.5">
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={includePhotoWatermark}
                    onChange={(e) => setIncludePhotoWatermark(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Incluir carimbo georreferenciado nas fotos exportadas
                </label>
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={includeKmlInPdf}
                    onChange={(e) => setIncludeKmlInPdf(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Incluir camada KML de referência nos PDFs exportados
                </label>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={zipBusy}
                  onClick={() => void runExport('FULL_ZIP')}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-50"
                >
                  <FileArchive className="w-4 h-4" />
                  {zipBusy ? 'Compactando Pacote .ZIP...' : 'Exportar Pacote Completo (.ZIP)'}
                </button>
                <button
                  type="button"
                  disabled={zipBusy}
                  onClick={() => void runExport('BUILDING_CLEARANCE_PDF')}
                  className="px-3.5 py-2.5 rounded-xl bg-orange-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-50"
                >
                  <FileText className="w-4 h-4" />
                  Exportar PDF Afastamento Predial
                </button>
                <button
                  type="button"
                  disabled={zipBusy}
                  onClick={() => void runExport('PRUNINGS_DOSSIER_ZIP')}
                  className="px-3.5 py-2.5 rounded-xl border border-emerald-400/60 bg-emerald-500/15 text-emerald-200 font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trees className="w-4 h-4" />
                  Exportar Apenas Dossiê de Podas (.ZIP)
                </button>
                <button
                  type="button"
                  disabled={zipBusy}
                  onClick={() => void runExport('PHOTOS_ZIP')}
                  className="px-3.5 py-2.5 rounded-xl border border-amber-400/60 bg-slate-950 text-amber-200 font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Camera className="w-4 h-4" />
                  Exportar Apenas Fotos (.ZIP)
                </button>
              </div>
            </div>

            {/* Portable Mobile <-> PC Package (.havoc) */}
            {(onExportHavocPackage || onImportHavocPackage) && (
              <div className="rounded-2xl border border-sky-500/40 bg-sky-500/10 p-4 space-y-2.5 text-xs">
                <div>
                  <h4 className="font-black text-sm text-sky-300">
                    Colaboração em Campo &amp; Pacote Portátil (.havoc)
                  </h4>
                  <p className="opacity-80 mt-0.5">
                    Sincronize em tempo real via Wi-Fi Local (Hotspot) entre celular e tablet sem internet, ou exporte/mescle o pacote completo (.havoc) sem duplicar pontos ou fotos.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {onOpenLocalSync && (
                    <button
                      type="button"
                      onClick={onOpenLocalSync}
                      className="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center gap-1.5 shadow"
                    >
                      <Radio className="w-4 h-4" />
                      Sincronizar via Wi-Fi Local (Hotspot)
                    </button>
                  )}
                  {onExportHavocPackage && (
                    <button
                      type="button"
                      onClick={() => void onExportHavocPackage()}
                      className="px-3.5 py-2 rounded-xl bg-sky-500 text-slate-950 font-black flex items-center gap-1.5 shadow"
                    >
                      <Download className="w-4 h-4" />
                      Exportar Pacote de Serviço (.havoc)
                    </button>
                  )}
                  {onImportHavocPackage && (
                    <>
                      <button
                        type="button"
                        onClick={() => havocImportInputRef.current?.click()}
                        className="px-3.5 py-2 rounded-xl border border-sky-400/60 text-sky-200 font-bold flex items-center gap-1.5"
                      >
                        <Upload className="w-4 h-4" />
                        Importar Projeto (.havoc)
                      </button>
                      <input
                        ref={havocImportInputRef}
                        type="file"
                        accept=".havoc,.json"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void onImportHavocPackage(f);
                        }}
                      />
                    </>
                  )}
                  {onMergeHavocPackage && (
                    <>
                      <button
                        type="button"
                        onClick={() => havocMergeInputRef.current?.click()}
                        className="px-3.5 py-2 rounded-xl border border-emerald-400/60 text-emerald-200 font-bold flex items-center gap-1.5"
                      >
                        <Upload className="w-4 h-4" />
                        Mesclar Pacote Recebido (.havoc)
                      </button>
                      <input
                        ref={havocMergeInputRef}
                        type="file"
                        accept=".havoc,.json"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void onMergeHavocPackage(f);
                        }}
                      />
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Dedicated Multi-Format Croqui Board Settings (A1 / A2 / A3 / A4 + Scale) */}
            <RoadClearanceReportSection
              bundle={bundle}
              croquiSnapshot={croquiSnapshot}
              sunlightMode={sunlightMode}
              onUpdateProjectRoadProfile={onUpdateProjectRoadProfile}
            />

            <div className={`rounded-2xl border p-3.5 space-y-2 text-xs ${cardBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-black text-amber-400">
                  Configuração da Prancha do Croqui ({croquiFormat} • 300 DPI)
                </span>
                <span className="opacity-75">
                  Traços CAD: {vectorDrawings.length} • Cortes: {technicalSections.length}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-bold opacity-75">Formato da Folha</label>
                  <select
                    value={croquiFormat}
                    onChange={(e) => setCroquiFormat(e.target.value as CroquiSheetFormat)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 font-bold"
                  >
                    <option value="A4">A4 (297×210 mm)</option>
                    <option value="A3">A3 (420×297 mm)</option>
                    <option value="A2">A2 (594×420 mm)</option>
                    <option value="A1">A1 (841×594 mm)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold opacity-75">Orientação</label>
                  <select
                    value={croquiOrientation}
                    onChange={(e) =>
                      setCroquiOrientation(e.target.value as 'LANDSCAPE' | 'PORTRAIT')
                    }
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1.5"
                  >
                    <option value="LANDSCAPE">Paisagem</option>
                    <option value="PORTRAIT">Retrato</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold opacity-75">
                    Escala do Desenho ({croquiScalePct}%)
                  </label>
                  <input
                    type="range"
                    min={60}
                    max={180}
                    step={5}
                    value={croquiScalePct}
                    onChange={(e) => setCroquiScalePct(Number(e.target.value))}
                    className="mt-2.5 w-full accent-amber-500"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {(
                [
                  [
                    'DXF',
                    'CAD AutoCAD (.DXF)',
                    'Layers e cores CEMIG (Vermelho/Azul/Verde), blocos 3D com cota Z e atributos.',
                    FileText,
                  ],
                  [
                    'KMZ',
                    'Google Earth (.KMZ)',
                    'Georreferenciado com ícones CEMIG e fotos carimbadas embutidas no pacote.',
                    Globe,
                  ],
                  [
                    'KML',
                    'GIS Vetorial (.KML)',
                    'Arquivo XML KML 2.2 para QGIS, ArcGIS e Google Earth.',
                    Globe,
                  ],
                  [
                    'CROQUI_A4',
                    `Croqui ${croquiFormat} Dedicado (300 DPI)`,
                    `Prancha ${croquiFormat} exclusiva do croqui (${croquiScalePct}%) com margens técnicas e carimbo CEMIG atualizado.`,
                    FileText,
                  ],
                  [
                    'PDF',
                    'Relatório Técnico (.PDF)',
                    'Pronto p/ Prefeitura/CEMIG: croqui, coordenadas, materiais, podas, ramais e fotos.',
                    FileText,
                  ],
                  [
                    'DOCX',
                    'Relatório Editável (.DOCX)',
                    'Documento Word completo com tabelas formatadas e fichas fotográficas.',
                    FileText,
                  ],
                  [
                    'XLSX',
                    'Planilha Excel (.XLSX)',
                    'Múltiplas abas: Resumo, Pontos, Vãos, Materiais CEMIG, Podas e Ramais.',
                    FileSpreadsheet,
                  ],
                  [
                    'CSV',
                    'Planilha CSV (.CSV)',
                    'Tabela UTF-8 ponto-e-vírgula compatível com Excel PT-BR e software topográfico.',
                    FileSpreadsheet,
                  ],
                ] as const
              ).map(([kind, title, desc, Icon]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => runExport(kind)}
                  className={`text-left rounded-2xl border p-3.5 hover:border-amber-500 transition flex flex-col justify-between gap-2 ${cardBg}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-sm flex items-center gap-1.5 text-amber-400">
                      <Icon className="w-4 h-4" />
                      {title}
                    </span>
                    <Download className="w-4 h-4 opacity-60" />
                  </div>
                  <p className="opacity-75 leading-relaxed">{desc}</p>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ================= RTK & CONFIG ================= */}
        {subTab === 'RTK_CONFIG' && (
          <div className="space-y-3 text-xs">
            <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
              <h3 className="text-sm font-black flex items-center gap-1.5 text-emerald-400">
                <Bluetooth className="w-4 h-4" />
                Receptor GNSS / RTK Externo (NMEA-0183 via Bluetooth)
              </h3>
              <div className="flex flex-wrap gap-2">
                {bleDeviceName ? (
                  <button
                    type="button"
                    onClick={onDisconnectBleRtk}
                    className="px-3.5 py-2 rounded-xl bg-red-500 text-white font-bold"
                  >
                    Desconectar ({bleDeviceName})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onConnectBleRtk}
                    className="px-3.5 py-2 rounded-xl bg-sky-500 text-slate-950 font-black flex items-center gap-1.5"
                  >
                    <Bluetooth className="w-4 h-4" />
                    Parear Receptor RTK BLE
                  </button>
                )}

                <button
                  type="button"
                  onClick={onToggleRtkSimulator}
                  className={`px-3.5 py-2 rounded-xl border font-bold ${
                    rtkSimulatorOn
                      ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                      : 'border-slate-700'
                  }`}
                >
                  {rtkSimulatorOn
                    ? 'Simulador RTK Ativo (±0.02m)'
                    : 'Ativar Simulador RTK NMEA'}
                </button>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-sky-500/35 bg-sky-500/10 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(settings.tabletRamSaverMode)}
                  onChange={(e) =>
                    onUpdateSettings({ tabletRamSaverMode: e.target.checked })
                  }
                  className="mt-0.5 w-4 h-4 accent-sky-400"
                />
                <div className="space-y-0.5">
                  <div className="font-black text-xs text-sky-300">
                    Modo Tablet / Economia de RAM (Otimizado para 4GB RAM)
                  </div>
                  <p className="text-[11px] opacity-80">
                    Limita o DPR do canvas interativo a 1.5x (preservando 300 DPI nas pranchas finais), reduz cache de tiles em memória, limita fotos a 2048px e ativa rejeição de palma para caneta capacitiva e mouse Bluetooth.
                  </p>
                </div>
              </label>

              <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5 font-mono text-[11px] max-h-36 overflow-y-auto havoc-scroll text-emerald-400">
                {nmeaLog.length > 0 ? (
                  nmeaLog.map((line, i) => <div key={i}>{line}</div>)
                ) : (
                  <span className="opacity-50">
                    Aguardando sentenças $GNGGA / $GNRMC...
                  </span>
                )}
              </div>
            </div>

            <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-black text-purple-400">
                  Integração IA Híbrida (Google Gemini / Vertex AI Express)
                </h3>
                {settings.geminiApiKey.trim() && (
                  <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 border border-emerald-500/40">
                    {settings.geminiApiKey.trim().startsWith('AQ.')
                      ? 'Chave vinculada (Vertex AI Express)'
                      : 'Chave vinculada (Gemini AI Studio)'}
                  </span>
                )}
              </div>
              <p className="opacity-75">
                O RAG local das normas CEMIG funciona 100% offline. Informe uma chave Gemini API (AI Studio ou Vertex AI Express) abaixo caso deseje habilitar análise neural de fotos de postes e respostas avançadas quando houver internet.
              </p>
              <input
                type="password"
                value={settings.geminiApiKey}
                onChange={(e) =>
                  onUpdateSettings({ geminiApiKey: e.target.value })
                }
                placeholder="AQ... ou AIza... (Vertex AI Express / Gemini API — armazenada localmente)"
                className="w-full rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2 font-mono text-xs"
              />
            </div>

            {onSaveSurveyorProfile && (
              <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg}`}>
                <h3 className="text-sm font-black text-amber-400">
                  Perfil do Topógrafo Responsável ({project.name})
                </h3>
                <SurveyorProfileTab
                  initialProfile={
                    project.surveyor ?? settings.defaultSurveyorProfile
                  }
                  sunlightMode={sunlightMode}
                  onSaveProfile={onSaveSurveyorProfile}
                />
              </div>
            )}

            {/* Sobre o App & Créditos Oficiais */}
            <div className={`rounded-2xl border p-4 space-y-1.5 text-center ${cardBg}`}>
              <div className="font-black text-sm text-amber-400">
                Havoc — Engenharia &amp; Topografia de Redes
              </div>
              <div className="text-[11px] opacity-75">
                Versão 1.0.0 • Offline-First (CEMIG-MG / SIRGAS 2000)
              </div>
              <div className="text-xs font-bold text-slate-300 pt-1">
                Desenvolvido por Brayan Silva e Neudson Miranda
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
