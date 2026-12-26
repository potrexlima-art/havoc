import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { getLiveTelemetry, useLiveTelemetry } from '../lib/telemetryStore';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  Bluetooth,
  Camera,
  CheckCircle,
  ClipboardList,
  Cloud,
  CloudLightning,
  CloudOff,
  Download,
  FileArchive,
  FileSpreadsheet,
  FileText,
  FolderSync,
  Globe,
  HardDrive,
  LogIn,
  LogOut,
  Pencil,
  Plug,
  Radio,
  RefreshCw,
  Route,
  Ruler,
  Sparkles,
  TrainTrack,
  Trash2,
  Trees,
  Upload,
  Wind,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  AppSettings,
  AttachedPhoto,
  ClearanceRecord,
  ConnectionPhase,
  CroquiAnnotation,
  FenceRecord,
  FieldPhoto,
  HighwayOccupationRecord,
  LiveTelemetry,
  LtParallelismRecord,
  ManualSketchRecord,
  NetworkCrossingRecord,
  NetworkSpan,
  PlacedCemigBlock,
  PoleServiceDropItem,
  Project,
  ProjectRoadProfile,
  PrordrFieldbook,
  PrordrTacheometricRow,
  PruningRecord,
  PruningSeverity,
  RailwayCrossingRecord,
  RamalDisplacementCondition,
  RamalSide,
  ServiceDropRecord,
  ServiceDropSpec,
  SingleRamalSide,
  SurveyPoint,
  SurveyorProfile,
  TechnicalSectionRecord,
  TransmissionCrossingRecord,
  TreeAiAnalysis,
  VectorDrawingStroke,
  WeatherSnapshot,
} from '../types/models';
import { ClearancePanel } from './ClearancePanel';
import { GeminiByokControls } from './GeminiByokControls';
import { PrordrFieldbookPanel } from './PrordrFieldbookPanel';
import {
  clearGeminiByokConfig,
  formatGeminiModeLabel,
  loadGeminiByokConfig,
  resolveEffectiveGeminiMode,
  saveGeminiByokConfig,
  type GeminiByokConfig,
  type GeminiConnectionTestResult,
} from '../lib/geminiAssistant';
import {
  WEATHER_CONDITION_PRESETS,
  fetchFieldWeather,
} from '../lib/weather';
import { latLngToUtm } from '../lib/coords';
import {
  CABLE_TBD_OPTION_LABEL,
  CABLE_TBD_VALUE,
  formatCableForReport,
  isCableToBeDefined,
} from '../lib/spanCables';
import { resolveProjectMunicipality, reverseGeocodeCity } from '../lib/reverseGeocode';
import { analyzeTreePhoto } from '../lib/cemigRag';
import {
  PRUNING_JPEG_QUALITY,
  PRUNING_MAX_PHOTO_DIMENSION,
  generateSimulatedTreePhoto,
  renderPruningWatermarkedPhoto,
} from '../lib/watermark';
import {
  capturePruningPhoto2K,
  enqueuePhotoProcessing,
  persistPruningPhotoToDataDir,
} from '../lib/nativeCameraService';
import { generateDxfString } from '../lib/exporters/dxfExporter';
import { generateKmlString, generateKmzBlob } from '../lib/exporters/kmlExporter';
import {
  generateCsvString,
  generateXlsxUint8Array,
} from '../lib/exporters/spreadsheetExporter';
import { generatePdfBlob } from '../lib/exporters/pdfExporter';
import {
  type CroquiSheetFormat,
} from '../lib/exporters/croquiA4Exporter';
import { generateCroquiMultipagePdf } from '../lib/exporters/croquiPdfGenerator';
import {
  generateBuildingClearancePdfBlob,
  generateCompleteProjectZipBlob,
  generateCrossingDossierPdfBlob,
  generatePhotosOnlyZipBlob,
  generatePrordrA3PdfBlob,
  generatePruningsDossierZipBlob,
  generateRamaisReportPdfBlob,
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
import {
  getAutoUploadExportsEnabled,
  setAutoUploadExportsEnabled,
} from '../lib/driveExportBridge';
import {
  DRIVE_OAUTH_SCOPE,
  DRIVE_ROOT_FOLDER_NAME,
  type DriveAuthState,
  type DriveSyncOverviewState,
} from '../lib/driveSyncTypes';
import {
  computeProjectDriveStatus,
  getClearLocalCacheEligibility,
  getDriveOfflineQueueCounts,
} from '../lib/driveSyncService';
import {
  getSavedDriveWebClientId,
  setSavedDriveWebClientId,
} from '../lib/driveAuth';
import { SurveyorProfileTab } from './SurveyorProfileTab';
import { LicenseStatusCard } from './LicenseStatusCard';
import { PhotoGalleryEditor } from './PhotoGalleryEditor';
import { PhotoExportPanel } from './PhotoExportPanel';
import { savePhotoToGallery } from '../utils/savePhotoToGallery';
import { HighwayOccupationPanel } from './HighwayOccupationPanel';
import { TransmissionCrossingPanel } from './TransmissionCrossingPanel';
import { LtParallelismPanel } from './LtParallelismPanel';
import { NetworkCrossingPanel } from './NetworkCrossingPanel';
import { RailwayCrossingPanel } from './RailwayCrossingPanel';
import { RoadClearanceReportSection } from './RoadClearanceReportSection';
import {
  getPruningPhotos,
  normalizePruningPhotos,
  resolveAttachedPhotoPreviewSrc,
} from '../lib/photoAttachments';
import {
  formatRamalSideLabel,
  formatServiceDropTag,
  resolveDefaultPontaleteM,
  resolveEffectivePontaleteM,
  resolvePoleServiceDropItems,
} from '../lib/cemigNormsCatalog';
import { collectPoleRamaisEntries } from '../lib/exporters/ramaisReportPdfExporter';
import type { ExportBundle } from '../lib/exporters/types';
import type {
  CapturedCoordTarget,
  ClearanceDraftSeed,
} from '../lib/manualCapture';

export type FieldSubTab =
  | 'CLEARANCE'
  | 'HIGHWAY'
  | 'LT_CROSSING'
  | 'LT_PARALLELISM'
  | 'MT_BT_CROSSING'
  | 'RAILWAY'
  | 'PRORDR'
  | 'WEATHER'
  | 'PRUNING'
  | 'DROPS'
  | 'PHOTOS'
  | 'EXPORT'
  | 'RTK_CONFIG';

interface FieldModulesPanelProps {
  initialSubTab?: FieldSubTab;
  initialDropPointId?: string | null;
  onClearInitialDropPointId?: () => void;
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
  onUpdateServiceDrop?: (d: ServiceDropRecord) => Promise<void>;
  onDeleteServiceDrop: (id: string) => Promise<void>;
  onUpdatePoint?: (pt: SurveyPoint) => Promise<void>;
  onSaveClearance: (c: ClearanceRecord) => Promise<void>;
  onDeleteClearance: (id: string) => Promise<void>;
  onSaveHighwayOccupation?: (rec: HighwayOccupationRecord) => Promise<void>;
  onDeleteHighwayOccupation?: (id: string) => Promise<void>;
  onSaveTransmissionCrossing?: (rec: TransmissionCrossingRecord) => Promise<void>;
  onDeleteTransmissionCrossing?: (id: string) => Promise<void>;
  onUpdateProjectRoadProfile?: (profile: ProjectRoadProfile) => Promise<void>;
  onUpdateProjectWeather?: (weather: WeatherSnapshot) => Promise<void>;
  onSavePrordrRows?: (rows: PrordrTacheometricRow[], fieldbooks?: PrordrFieldbook[]) => Promise<void>;
  onSaveNetworkCrossings?: (records: NetworkCrossingRecord[]) => Promise<void>;
  onSaveRailwayCrossings?: (records: RailwayCrossingRecord[]) => Promise<void>;
  onSaveLtParallelisms?: (records: LtParallelismRecord[]) => Promise<void>;
  onSaveSurveyorProfile?: (
    profile: SurveyorProfile,
    saveAsDefault: boolean,
  ) => Promise<void>;
  onExportHavocPackage?: () => Promise<void>;
  onImportHavocPackage?: (file: File) => Promise<void>;
  onMergeHavocPackage?: (file: File) => Promise<void>;
  onOpenLocalSync?: () => void;
  isOnline?: boolean;
  driveAuth?: DriveAuthState;
  driveOverview?: DriveSyncOverviewState;
  driveAutoSyncField?: boolean;
  onDriveSignIn?: () => Promise<void>;
  onDriveSignOut?: () => Promise<void>;
  onDriveToggleAutoSyncField?: (next: boolean) => void;
  onDriveSyncNow?: () => Promise<void>;
  onDriveRefreshCatalog?: () => Promise<void>;
  onDriveClearLocalCache?: (projectId: string) => Promise<void>;
  onOpenDriveSyncModal?: () => void;
  onAuditService?: () => void;
  onCompleteService?: () => void;
}

const LiveWeatherCoordLabel = memo(() => {
  const t = useLiveTelemetry();
  return (
    <p className="text-xs opacity-70">
      Coord: {t.lat.toFixed(4)}, {t.lng.toFixed(4)} • Vinculado automaticamente aos cabeçalhos dos PDFs
    </p>
  );
});

interface PruningCardItemProps {
  pd: PruningRecord;
  project: Project;
  cardBg: string;
  onDeletePruning: (id: string) => Promise<void>;
  onUpdatePruning?: (p: PruningRecord) => Promise<void>;
}

const PruningCardItem = memo<PruningCardItemProps>(({
  pd,
  project,
  cardBg,
  onDeletePruning,
  onUpdatePruning,
}) => {
  const pdPhotos = useMemo(() => getPruningPhotos(pd), [pd]);
  return (
    <div className={`havoc-list-item rounded-xl border p-3 space-y-2 text-xs ${cardBg}`}>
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
          onClick={() => void onDeletePruning(pd.id)}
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
            usePruning2kCapture
            captionSuggestions={[
              'Copa da árvore',
              'Contato com rede MT',
              'Contato com rede BT',
              'Tronco / Base',
              'Vista geral',
            ]}
            stampPhoto={async (raw, ctx) => {
              try {
                const stamped = await renderPruningWatermarkedPhoto(
                  raw,
                  {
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
                  },
                  {
                    maxDimension: PRUNING_MAX_PHOTO_DIMENSION,
                    jpegQuality: PRUNING_JPEG_QUALITY,
                  },
                );
                const photoId = `aph-${Date.now()}-${ctx.index}`;
                const stored = await persistPruningPhotoToDataDir(
                  project.id,
                  project.name,
                  pd.code,
                  stamped.dataUrl,
                  pdPhotos
                    .map((p) => p.fileName)
                    .filter((f): f is string => Boolean(f)),
                  photoId,
                );
                const isNativeDisk =
                  Boolean(stored.localFileUri) && Capacitor.isNativePlatform();
                return {
                  dataUrl: isNativeDisk ? '' : stamped.dataUrl,
                  thumbnailDataUrl: isNativeDisk
                    ? undefined
                    : stamped.thumbnailDataUrl,
                  localFileUri: stored.localFileUri,
                  fileName: stored.fileName,
                  relativePath: stored.relativePath,
                  displayUrl: stored.displayUrl,
                  projectId: project.id,
                };
              } catch (err) {
                throw new Error(
                  `Falha ao processar foto 2K da poda: ${err instanceof Error ? err.message : 'erro inesperado'}`,
                );
              }
            }}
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
});

export const FieldModulesPanel: React.FC<FieldModulesPanelProps> = memo(({
  initialSubTab = 'WEATHER',
  initialDropPointId,
  onClearInitialDropPointId,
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
  onUpdateServiceDrop,
  onDeleteServiceDrop,
  onUpdatePoint,
  onSaveClearance,
  onDeleteClearance,
  onSaveHighwayOccupation,
  onDeleteHighwayOccupation,
  onSaveTransmissionCrossing,
  onDeleteTransmissionCrossing,
  onUpdateProjectRoadProfile,
  onUpdateProjectWeather,
  onSavePrordrRows,
  onSaveNetworkCrossings,
  onSaveRailwayCrossings,
  onSaveLtParallelisms,
  onSaveSurveyorProfile,
  onExportHavocPackage,
  onImportHavocPackage,
  onMergeHavocPackage,
  onOpenLocalSync,
  isOnline = true,
  driveAuth,
  driveOverview,
  driveAutoSyncField = true,
  onDriveSignIn,
  onDriveSignOut,
  onDriveToggleAutoSyncField,
  onDriveSyncNow,
  onDriveRefreshCatalog,
  onDriveClearLocalCache,
  onOpenDriveSyncModal,
  onAuditService,
  onCompleteService,
}) => {
  const [subTab, setSubTab] = useState<FieldSubTab>(initialSubTab);
  const [driveWebClientId, setDriveWebClientId] = useState<string>(() =>
    getSavedDriveWebClientId(),
  );
  const [driveCardError, setDriveCardError] = useState<string>('');
  const [croquiFormat, setCroquiFormat] = useState<CroquiSheetFormat>('A4');
  const [croquiOrientation, setCroquiOrientation] = useState<'LANDSCAPE' | 'PORTRAIT'>('LANDSCAPE');
  const [croquiScalePct, setCroquiScalePct] = useState<number>(100);
  const havocMergeInputRef = useRef<HTMLInputElement | null>(null);

  // Weather state
  const [weather, setWeather] = useState<WeatherSnapshot | undefined>(
    project.weatherReport ?? settings.cachedWeather,
  );
  const [weatherRegionInput, setWeatherRegionInput] = useState<string>(
    project.weatherReport?.regionLabel ??
      settings.cachedWeather?.regionLabel ??
      resolveProjectMunicipality(project),
  );
  const [weatherTempInput, setWeatherTempInput] = useState<string>(
    String(
      (project.weatherReport ?? settings.cachedWeather)?.temperatureC ?? 25,
    ),
  );
  const [weatherCondInput, setWeatherCondInput] = useState<string>(
    (project.weatherReport ?? settings.cachedWeather)?.weatherLabel ??
      WEATHER_CONDITION_PRESETS[0],
  );
  const [weatherSavedMsg, setWeatherSavedMsg] = useState<string>('');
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
  const [podaDraftPhoto, setPodaDraftPhoto] = useState<AttachedPhoto | null>(null);
  const [podaPhotoError, setPodaPhotoError] = useState('');
  const [podaGallerySaving, setPodaGallerySaving] = useState(false);
  const [podaGalleryNotice, setPodaGalleryNotice] = useState('');
  const [podaSaving, setPodaSaving] = useState(false);
  const [treeAi, setTreeAi] = useState<TreeAiAnalysis | null>(null);
  const [treeAnalyzing, setTreeAnalyzing] = useState(false);
  const treeFileInputRef = useRef<HTMLInputElement | null>(null);
  const havocImportInputRef = useRef<HTMLInputElement | null>(null);

  // Service drop form state (Unified Campo -> Ramais)
  const [dropPointId, setDropPointId] = useState(
    initialDropPointId || points[0]?.id || '',
  );
  const [editingDropId, setEditingDropId] = useState<string | null>(null);
  const [editingLegacyItem, setEditingLegacyItem] = useState<{
    pointId: string;
    itemId: string;
  } | null>(null);
  const [dropSide, setDropSide] = useState<SingleRamalSide>('MESMO_LADO_ATRAS');
  const [dropPontaleteM, setDropPontaleteM] = useState<number>(4);
  const [dropNorm, setDropNorm] = useState<'ND-5.1' | 'ND-5.2'>('ND-5.1');
  const [dropQty, setDropQty] = useState(1);
  const [dropPhase, setDropPhase] = useState<ConnectionPhase>('BIFASICO');
  const [dropPattern, setDropPattern] =
    useState<ServiceDropRecord['patternType']>('TIPO_B');
  const [dropGauge, setDropGauge] = useState('16 mm² Multiplexado Al');
  const [dropDistanceM, setDropDistanceM] = useState<string>('');
  const [dropCondition, setDropCondition] =
    useState<RamalDisplacementCondition>('ALCANCAVEL');
  const [meterNum, setMeterNum] = useState('');
  const [instNum, setInstNum] = useState('');
  const [compliant, setCompliant] = useState(true);
  const [ncReason, setNcReason] = useState('');
  const [dropNotes, setDropNotes] = useState('');

  useEffect(() => {
    if (initialDropPointId) {
      setDropPointId(initialDropPointId);
      setSubTab('DROPS');
      onClearInitialDropPointId?.();
    } else if (!dropPointId && points[0]?.id) {
      setDropPointId(points[0].id);
    }
  }, [initialDropPointId, onClearInitialDropPointId, dropPointId, points]);

  // Export busy state
  const [exportMsg, setExportMsg] = useState('');
  const [includePhotoWatermark, setIncludePhotoWatermark] = useState(true);
  const [includeKmlInPdf, setIncludeKmlInPdf] = useState(true);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);

  const refreshWeather = async () => {
    setWeatherLoading(true);
    setWeatherErr('');
    try {
      const liveT = getLiveTelemetry();
      const rawSnap = await fetchFieldWeather(liveT.lat, liveT.lng);
      const snap: WeatherSnapshot = {
        ...rawSnap,
        regionLabel:
          weatherRegionInput.trim() || resolveProjectMunicipality(project),
      };
      setWeather(snap);
      setWeatherTempInput(String(snap.temperatureC));
      setWeatherCondInput(snap.weatherLabel);
      onUpdateSettings({ cachedWeather: snap });
      await onUpdateProjectWeather?.(snap);
      setWeatherSavedMsg('Clima atualizado e vinculado aos relatórios/PDFs!');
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

  const handleSaveManualWeather = async () => {
    const tempNum = Number(weatherTempInput);
    const base = weather ?? project.weatherReport ?? settings.cachedWeather;
    const liveT = getLiveTelemetry();
    const manualSnap: WeatherSnapshot = {
      fetchedAt: new Date().toISOString(),
      regionLabel:
        weatherRegionInput.trim() || resolveProjectMunicipality(project),
      lat: base?.lat ?? liveT.lat,
      lng: base?.lng ?? liveT.lng,
      temperatureC: Number.isFinite(tempNum) ? tempNum : 25,
      humidityPct: base?.humidityPct ?? 60,
      windSpeedKmh: base?.windSpeedKmh ?? 10,
      windGustKmh: base?.windGustKmh ?? 15,
      precipitationProbPct: base?.precipitationProbPct ?? 10,
      precipitationMm: base?.precipitationMm ?? 0,
      weatherCode: base?.weatherCode ?? 0,
      weatherLabel: weatherCondInput.trim() || WEATHER_CONDITION_PRESETS[0],
      lightningRisk: base?.lightningRisk ?? 'BAIXO',
      droneFlightSafe: base?.droneFlightSafe ?? true,
      fieldSafetyAlert: base?.fieldSafetyAlert,
    };
    setWeather(manualSnap);
    onUpdateSettings({ cachedWeather: manualSnap });
    await onUpdateProjectWeather?.(manualSnap);
    setWeatherSavedMsg(
      `Região "${manualSnap.regionLabel}" (${manualSnap.temperatureC}°C • ${manualSnap.weatherLabel}) aplicada nos relatórios!`,
    );
  };

  const processTreeImageWithAi = async (source: string | Blob) => {
    setPodaPhotoError('');
    setTreeAnalyzing(true);
    try {
      await enqueuePhotoProcessing(async () => {
        const liveT = getLiveTelemetry();
        const targetLat = pendingPruningCoord?.lat ?? liveT.lat;
        const targetLng = pendingPruningCoord?.lng ?? liveT.lng;
        const targetElev = pendingPruningCoord?.elevation ?? liveT.elevation;
        const utm = pendingPruningCoord
          ? {
              easting: pendingPruningCoord.easting,
              northing: pendingPruningCoord.northing,
              zone: pendingPruningCoord.utmZone,
              hemisphere: pendingPruningCoord.utmHemisphere,
            }
          : latLngToUtm(targetLat, targetLng, project.utmZone);
        const nextCode = `PD-${String(prunings.length + 1).padStart(3, '0')}`;
        const capturedAt = new Date().toISOString();

        // 1) Redimensiona em 2K (2560px) via createImageBitmap e aplica carimbo leve
        let working = await renderPruningWatermarkedPhoto(
          source,
          {
            projectName: project.name,
            code: nextCode,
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
            capturedAt,
            notes: podaNotes,
          },
          {
            maxDimension: PRUNING_MAX_PHOTO_DIMENSION,
            jpegQuality: PRUNING_JPEG_QUALITY,
          },
        );

        // 2) Análise de IA opcional usando imagem já reduzida para 2K (sem 50MP na RAM)
        let nextSpecies = species;
        let nextSci = scientificName;
        let nextTreeSize = treeSize;
        let nextHeight = estimatedHeightM;
        let nextDistMt = distMt;
        let nextDistBt = distBt;
        let nextPruningType = pruningType;
        let nextNotes = podaNotes;

        try {
          const analysis = await analyzeTreePhoto(
            working.dataUrl,
            settings.geminiApiKey,
            `${species} ${podaNotes}`,
          );
          setTreeAi(analysis);
          const displaySpecies = analysis.scientificName
            ? `${analysis.popularName} (${analysis.scientificName})`
            : analysis.popularName;
          nextSpecies = displaySpecies;
          nextSci = analysis.scientificName;
          nextTreeSize = analysis.treeSize;
          nextHeight = analysis.estimatedHeightM;
          nextDistMt = analysis.suggestedDistanceMtM;
          nextDistBt = analysis.suggestedDistanceBtM;
          nextPruningType = analysis.recommendedPruningType;
          nextNotes = analysis.riskSummary;

          setSpecies(displaySpecies);
          setScientificName(analysis.scientificName);
          setTreeSize(analysis.treeSize);
          setEstimatedHeightM(analysis.estimatedHeightM);
          setDistMt(analysis.suggestedDistanceMtM);
          setDistBt(analysis.suggestedDistanceBtM);
          setPruningType(analysis.recommendedPruningType);
          setPodaNotes(analysis.riskSummary);

          working = await renderPruningWatermarkedPhoto(
            working.dataUrl,
            {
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
              elevation: targetElev,
              capturedAt,
              notes: analysis.riskSummary,
            },
            {
              maxDimension: PRUNING_MAX_PHOTO_DIMENSION,
              jpegQuality: PRUNING_JPEG_QUALITY,
            },
          );
        } catch {
          // Falha na IA não impede o salvamento seguro da foto da poda
        }

        const photoId = `aph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const stored = await persistPruningPhotoToDataDir(
          project.id,
          project.name,
          nextCode,
          working.dataUrl,
          podaDraftPhoto?.fileName ? [podaDraftPhoto.fileName] : [],
          photoId,
        );
        const isNativeDisk = Boolean(stored.localFileUri) && Capacitor.isNativePlatform();
        setPodaDraftPhoto({
          id: photoId,
          projectId: project.id,
          dataUrl: isNativeDisk ? '' : working.dataUrl,
          thumbnailDataUrl: isNativeDisk ? undefined : working.dataUrl,
          fileName: stored.fileName,
          relativePath: stored.relativePath,
          localFileUri: stored.localFileUri,
          displayUrl: stored.displayUrl,
          timestamp: capturedAt,
          utm: {
            easting: utm.easting,
            northing: utm.northing,
            zone: utm.zone,
            hemisphere: utm.hemisphere,
          },
          caption: nextSpecies ? `${nextSpecies} (${nextPruningType})` : nextNotes || 'Foto da poda',
        });
      });
    } catch (err) {
      setPodaPhotoError(
        `Erro ao capturar ou salvar foto da poda: ${err instanceof Error ? err.message : 'erro inesperado'}`,
      );
    } finally {
      setTreeAnalyzing(false);
    }
  };

  const handleCaptureTreeCamera = async () => {
    setPodaPhotoError('');
    if (Capacitor.isNativePlatform()) {
      setTreeAnalyzing(true);
      try {
        const uri = await capturePruningPhoto2K();
        if (uri) {
          await processTreeImageWithAi(uri);
          return;
        }
      } catch (err) {
        setPodaPhotoError(
          `Não foi possível capturar foto da poda: ${err instanceof Error ? err.message : 'verifique a câmera'}`,
        );
        setTreeAnalyzing(false);
        return;
      }
      setTreeAnalyzing(false);
    }
    treeFileInputRef.current?.click();
  };

  const handleTreePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processTreeImageWithAi(file);
  };

  const handleSavePruning = async (e: React.FormEvent) => {
    e.preventDefault();
    if (podaSaving) return;
    setPodaPhotoError('');
    setPodaSaving(true);
    try {
      const liveT = getLiveTelemetry();
      const targetLat = pendingPruningCoord?.lat ?? liveT.lat;
      const targetLng = pendingPruningCoord?.lng ?? liveT.lng;
      const targetElev = pendingPruningCoord?.elevation ?? liveT.elevation;
      const utm = pendingPruningCoord
        ? {
            easting: pendingPruningCoord.easting,
            northing: pendingPruningCoord.northing,
            zone: pendingPruningCoord.utmZone,
            hemisphere: pendingPruningCoord.utmHemisphere,
          }
        : latLngToUtm(targetLat, targetLng, project.utmZone);
      const code = `PD-${String(prunings.length + 1).padStart(3, '0')}`;

      const record = normalizePruningPhotos({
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
        photos: podaDraftPhoto ? [podaDraftPhoto] : undefined,
        aiAnalysis: treeAi ?? undefined,
        notes: podaNotes,
        createdAt: new Date().toISOString(),
      });

      await onAddPruning(record);
      onClearPendingPruningCoord?.();
      setPodaNotes('');
      setScientificName('');
      setPodaDraftPhoto(null);
      setTreeAi(null);
    } catch (err) {
      setPodaPhotoError(
        `Erro ao salvar poda: ${err instanceof Error ? err.message : 'tente novamente'}`,
      );
    } finally {
      setPodaSaving(false);
    }
  };

  const resetDropForm = () => {
    setEditingDropId(null);
    setEditingLegacyItem(null);
    setDropSide('MESMO_LADO_ATRAS');
    setDropPontaleteM(4);
    setDropNorm('ND-5.1');
    setDropQty(1);
    setDropPhase('BIFASICO');
    setDropPattern('TIPO_B');
    setDropGauge('16 mm² Multiplexado Al');
    setDropDistanceM('');
    setDropCondition('ALCANCAVEL');
    setMeterNum('');
    setInstNum('');
    setCompliant(true);
    setNcReason('');
    setDropNotes('');
  };

  const [caixaObsDraft, setCaixaObsDraft] = useState<string>('');
  const caixaObsDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selectedDropPole = useMemo(
    () => points.find((p) => p.id === dropPointId) ?? points[0],
    [points, dropPointId],
  );

  useEffect(() => {
    setCaixaObsDraft(selectedDropPole?.serviceDrop?.caixaRamalObs ?? '');
  }, [selectedDropPole?.id, selectedDropPole?.serviceDrop?.caixaRamalObs]);

  useEffect(() => {
    return () => {
      if (caixaObsDebounceRef.current) {
        clearTimeout(caixaObsDebounceRef.current);
      }
    };
  }, []);

  const handleSavePoleRamalConfig = useCallback(async (
    targetPt: SurveyPoint,
    patch: {
      hasCaixaRamal?: boolean;
      caixaRamalQtd?: number;
      caixaRamalObs?: string;
      ladoRamal?: RamalSide;
    },
  ) => {
    if (!onUpdatePoint) return;
    const prev = targetPt.serviceDrop;
    const nextHasCaixa =
      patch.hasCaixaRamal !== undefined
        ? patch.hasCaixaRamal
        : Boolean(prev?.hasCaixaRamal);
    const nextQtd =
      patch.caixaRamalQtd !== undefined
        ? Math.max(1, patch.caixaRamalQtd)
        : prev?.caixaRamalQtd ?? 2;
    const nextObs =
      patch.caixaRamalObs !== undefined
        ? patch.caixaRamalObs
        : prev?.caixaRamalObs ?? '';
    const nextSide: RamalSide =
      patch.ladoRamal ?? prev?.ladoRamal ?? 'MESMO_LADO_ATRAS';

    const existingItems = prev?.items ?? [];
    const hasLinkedRecords = serviceDrops.some((d) => d.pointId === targetPt.id);

    if (!nextHasCaixa && existingItems.length === 0 && !patch.ladoRamal && !hasLinkedRecords) {
      await onUpdatePoint({ ...targetPt, serviceDrop: undefined });
      return;
    }

    const baseNorm = prev?.norm ?? 'ND-5.1';
    const basePhase = prev?.phaseType ?? 'MONOFASICO';
    const nextSpec: ServiceDropSpec = {
      norm: baseNorm,
      phaseType: basePhase,
      metersCount: prev?.metersCount,
      ladoRamal: nextSide,
      distanciaMeters: prev?.distanciaMeters,
      condicaoDeslocamento: prev?.condicaoDeslocamento ?? 'ALCANCAVEL',
      hasCaixaRamal: nextHasCaixa || undefined,
      caixaRamalQtd: nextHasCaixa ? nextQtd : undefined,
      caixaRamalObs:
        nextHasCaixa && nextObs.trim() ? nextObs.trim() : undefined,
      items: existingItems.length > 0 ? existingItems : undefined,
      label:
        prev?.label ??
        formatServiceDropTag({
          norm: baseNorm,
          phaseType: basePhase,
          metersCount: prev?.metersCount,
        }),
    };
    await onUpdatePoint({ ...targetPt, serviceDrop: nextSpec });
  }, [onUpdatePoint, serviceDrops]);

  const handleSaveDrop = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetPointId = dropPointId || points[0]?.id;
    if (!targetPointId) return;
    const parsedDist =
      dropDistanceM.trim() && Number.isFinite(Number(dropDistanceM)) && Number(dropDistanceM) > 0
        ? Number(dropDistanceM)
        : undefined;
    const resolvedPontalete = resolveEffectivePontaleteM(dropSide, dropPontaleteM);
    const effectiveQty = dropNorm === 'ND-5.2' ? Math.max(2, dropQty) : Math.max(1, dropQty);
    const effectivePattern =
      dropNorm === 'ND-5.2' ? 'AGRUPADO' : dropPattern;

    if (editingLegacyItem && onUpdatePoint) {
      const targetPt = points.find((p) => p.id === editingLegacyItem.pointId);
      if (targetPt) {
        const currentItems = resolvePoleServiceDropItems(targetPt.serviceDrop);
        const phaseType: ServiceDropSpec['phaseType'] =
          dropNorm === 'ND-5.2'
            ? 'COLETIVA_MULTIPLOS_MEDIDORES'
            : dropPhase;
        const updatedItems: PoleServiceDropItem[] = currentItems.map((it) =>
          it.id === editingLegacyItem.itemId
            ? {
                ...it,
                lado: dropSide,
                norm: dropNorm,
                phaseType,
                metersCount: dropNorm === 'ND-5.2' ? effectiveQty : undefined,
                distanciaMeters: parsedDist,
                pontaleteM: resolvedPontalete,
                condicaoDeslocamento: dropCondition,
                notes: dropNotes.trim() || undefined,
              }
            : it,
        );
        const hasL = updatedItems.some((it) => it.lado === 'MESMO_LADO_ATRAS');
        const hasR = updatedItems.some((it) => it.lado === 'LADO_OPOSTO_TRAVESSIA');
        const nextSide: RamalSide =
          hasL && hasR
            ? 'AMBOS_OS_LADOS'
            : hasR
              ? 'LADO_OPOSTO_TRAVESSIA'
              : 'MESMO_LADO_ATRAS';
        const first = updatedItems[0];
        await onUpdatePoint({
          ...targetPt,
          serviceDrop: {
            ...(targetPt.serviceDrop ?? {
              norm: first?.norm ?? 'ND-5.1',
              phaseType: first?.phaseType ?? 'MONOFASICO',
            }),
            norm: first?.norm ?? 'ND-5.1',
            phaseType: first?.phaseType ?? 'MONOFASICO',
            metersCount: first?.metersCount,
            ladoRamal: nextSide,
            distanciaMeters: first?.distanciaMeters,
            condicaoDeslocamento: first?.condicaoDeslocamento,
            items: updatedItems,
            label: formatServiceDropTag({
              norm: first?.norm ?? 'ND-5.1',
              phaseType: first?.phaseType ?? 'MONOFASICO',
              metersCount: first?.metersCount,
            }),
          },
        });
      }
      resetDropForm();
      return;
    }

    if (editingDropId && onUpdateServiceDrop) {
      const prevRec = serviceDrops.find((d) => d.id === editingDropId);
      await onUpdateServiceDrop({
        id: editingDropId,
        projectId: project.id,
        pointId: targetPointId,
        quantity: effectiveQty,
        phase: dropPhase,
        cableGauge: isCableToBeDefined(dropGauge)
          ? CABLE_TBD_VALUE
          : dropGauge || '16 mm² Multiplexado Al',
        meterNumber: meterNum || 'S/N',
        installationNumber: instNum || 'S/N',
        compliant,
        nonConformityReason: compliant ? undefined : ncReason,
        patternType: effectivePattern,
        ladoRamal: dropSide,
        distanciaMeters: parsedDist,
        pontaleteM: resolvedPontalete,
        norm: dropNorm,
        condicaoDeslocamento: dropCondition,
        notes: dropNotes.trim(),
        createdAt: prevRec?.createdAt ?? new Date().toISOString(),
      });
      resetDropForm();
      return;
    }

    await onAddServiceDrop({
      id: `ramal-${Date.now()}`,
      projectId: project.id,
      pointId: targetPointId,
      quantity: effectiveQty,
      phase: dropPhase,
      cableGauge: dropGauge || '16 mm² Multiplexado Al',
      meterNumber: meterNum || 'S/N',
      installationNumber: instNum || 'S/N',
      compliant,
      nonConformityReason: compliant ? undefined : ncReason,
      patternType: effectivePattern,
      ladoRamal: dropSide,
      distanciaMeters: parsedDist,
      pontaleteM: resolvedPontalete,
      norm: dropNorm,
      condicaoDeslocamento: dropCondition,
      notes: dropNotes.trim(),
      createdAt: new Date().toISOString(),
    });
    resetDropForm();
  };

  const resolvedWeather = weather ?? project.weatherReport ?? settings.cachedWeather;
  const bundle: ExportBundle = useMemo(
    () => ({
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
      weather: resolvedWeather,
      prordrEntries: project.prordrRows,
    }),
    [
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
      resolvedWeather,
    ],
  );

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
      | 'RAMAIS_REPORT_PDF'
      | 'CROSSING_DOSSIER_PDF'
      | 'PRORDR_A3_PDF'
      | 'PRUNINGS_DOSSIER_ZIP',
  ) => {
    if (exportingFormat !== null) return;
    setExportingFormat(kind);
    setExportMsg(`Gerando ${kind} do serviço "${project.name}"...`);
    await new Promise<void>((r) => setTimeout(r, 50));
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
        const blob = await generateKmzBlob(bundle, {
          onProgress: (cur, tot, fname) =>
            setExportMsg(`Montando KMZ — foto ${cur} de ${tot}: ${fname}`),
        });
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
        const { blob, plan } = await generateCroquiMultipagePdf(bundle, {
          mode: 'SATELLITE',
          includeKmlInPdf,
          satelliteProvider: settings.satelliteProvider ?? 'GOOGLE_HYBRID',
        });
        filename = buildServiceExportFilename(
          project.name,
          `croqui_satelite_1_${plan.scaleDenom}_${String(plan.sheets.length).padStart(2, '0')}fls`,
          'pdf',
        );
        await exportFileNativeOrWeb({
          filename,
          blob,
          mimeType: 'application/pdf',
          dialogTitle: `Exportar Croqui Satélite (${plan.sheets.length} folha(s) • ${filename})`,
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
        const zipBlob = await generateCompleteProjectZipBlob(bundle, {
          includeWatermark: includePhotoWatermark,
          includeKmlInPdf,
          scaleDenom: 1000,
          satelliteProvider: settings.satelliteProvider ?? 'GOOGLE_HYBRID',
          onProgress: (cur, tot, fname) =>
            setExportMsg(`Empacotando ZIP — foto ${cur} de ${tot}: ${fname}`),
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
          onProgress: (cur, tot, fname) =>
            setExportMsg(`Empacotando foto ${cur} de ${tot}: ${fname}`),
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
      } else if (kind === 'RAMAIS_REPORT_PDF') {
        filename = '09_Relatorio_e_Croquis_Ramais.pdf';
        const blob = generateRamaisReportPdfBlob(bundle);
        await exportFileNativeOrWeb({
          filename,
          blob,
          mimeType: 'application/pdf',
          dialogTitle: `Exportar PDF Relatório e Croquis de Ramais (${filename})`,
        });
      } else if (kind === 'CROSSING_DOSSIER_PDF') {
        filename = '11_Relatorio_Travessia_Ocupacao_Faixa.pdf';
        const blob = generateCrossingDossierPdfBlob(bundle);
        await exportFileNativeOrWeb({
          filename,
          blob,
          mimeType: 'application/pdf',
          dialogTitle: `Exportar Dossiê de Travessias (${filename})`,
        });
      } else if (kind === 'PRORDR_A3_PDF') {
        filename = '12_Caderneta_PRORDR_REMO_A3.pdf';
        const blob = generatePrordrA3PdfBlob(bundle);
        await exportFileNativeOrWeb({
          filename,
          blob,
          mimeType: 'application/pdf',
          dialogTitle: `Exportar Caderneta PRORDR A3 (${filename})`,
        });
      } else if (kind === 'PRUNINGS_DOSSIER_ZIP') {
        const safeName = sanitizeFilename(project.name) || 'Servico';
        const today = new Date().toISOString().slice(0, 10);
        filename = `Havoc_Dossie_Podas_${safeName}_${today}.zip`;
        const podasZip = await generatePruningsDossierZipBlob(bundle, {
          includeWatermark: includePhotoWatermark,
          onProgress: (cur, tot, fname) =>
            setExportMsg(`Empacotando Dossiê Podas — foto ${cur} de ${tot}: ${fname}`),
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
      const errMsg = err instanceof Error ? err.message : String(err);
      setExportMsg(`Erro ao exportar ${kind}: ${errMsg}`);
      if (typeof alert === 'function') {
        alert(`Erro ao exportar: ${errMsg}`);
      }
    } finally {
      setExportingFormat(null);
    }
  };

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-800 text-slate-100';

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Sub-navigation */}
      <div className={`border-b px-3 py-2 flex gap-1.5 overflow-x-auto ${cardBg}`}>
        {(
          [
            ['CLEARANCE', Ruler, 'Afastamento'],
            ['HIGHWAY', Route, 'Faixa DER/DNIT'],
            ['LT_CROSSING', Zap, 'Travessia LT'],
            ['LT_PARALLELISM', ArrowLeftRight, 'Paralelismo LT'],
            ['MT_BT_CROSSING', ArrowUpDown, 'Travessia MT × MT'],
            ['RAILWAY', TrainTrack, 'Ferrovia'],
            ['PRORDR', ClipboardList, 'Caderneta PRORDR'],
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
            telemetry={telemetry}
            bundle={bundle}
            weather={bundle.weather}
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
            telemetry={telemetry}
            bundle={bundle}
            weather={bundle.weather}
            onSaveRecord={async (rec) => {
              await onSaveTransmissionCrossing?.(rec);
            }}
            onDeleteRecord={async (id) => {
              await onDeleteTransmissionCrossing?.(id);
            }}
          />
        )}

        {/* ================= TRANSMISSION LINE PARALLELISM (PARALELISMO LT) ================= */}
        {subTab === 'LT_PARALLELISM' && (
          <LtParallelismPanel
            project={project}
            points={points}
            records={project.ltParallelisms ?? []}
            sunlightMode={sunlightMode}
            weather={bundle.weather}
            onSaveRecords={async (nextRecords) => {
              await onSaveLtParallelisms?.(nextRecords);
            }}
          />
        )}

        {/* ================= NETWORK CROSSING (MT × MT / BT) ================= */}
        {subTab === 'MT_BT_CROSSING' && (
          <NetworkCrossingPanel
            project={project}
            points={points}
            records={project.networkCrossings ?? []}
            sunlightMode={sunlightMode}
            telemetry={telemetry}
            weather={bundle.weather}
            onSaveRecords={async (nextRecords) => {
              await onSaveNetworkCrossings?.(nextRecords);
            }}
          />
        )}

        {/* ================= RAILWAY CROSSING (FERROVIA) ================= */}
        {subTab === 'RAILWAY' && (
          <RailwayCrossingPanel
            project={project}
            points={points}
            records={project.railwayCrossings ?? []}
            sunlightMode={sunlightMode}
            telemetry={telemetry}
            weather={bundle.weather}
            onSaveRecords={async (nextRecords) => {
              await onSaveRailwayCrossings?.(nextRecords);
            }}
          />
        )}

        {/* ================= CADERNETA PRORDR (REMO ENGENHARIA) ================= */}
        {subTab === 'PRORDR' && (
          <PrordrFieldbookPanel
            project={project}
            points={points}
            bundle={bundle}
            sunlightMode={sunlightMode}
            initialRows={project.prordrRows}
            initialFieldbooks={project.prordrFieldbooks}
            onSaveRows={onSavePrordrRows}
          />
        )}

        {/* ================= WEATHER ================= */}
        {subTab === 'WEATHER' && (
          <div className="space-y-3">
            <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black">
                    Condição Climática, Região & Segurança de Campo
                  </h3>
                  <LiveWeatherCoordLabel />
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
                  Atualizar Online
                </button>
              </div>

              <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-2 text-xs">
                <div className="font-bold text-sky-300">
                  Região/Cidade e Clima para Cabeçalho dos Relatórios e PDFs
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] opacity-75">Município / Região</label>
                      <button
                        type="button"
                        onClick={() => {
                          const t = getLiveTelemetry();
                          void reverseGeocodeCity(t.lat, t.lng).then((res) => {
                            if (res?.formatted) setWeatherRegionInput(res.formatted);
                          });
                        }}
                        className="text-[9px] font-bold text-sky-400 hover:underline"
                        title="Detectar cidade pelo GPS"
                      >
                        Detectar GPS
                      </button>
                    </div>
                    <input
                      type="text"
                      value={weatherRegionInput}
                      onChange={(e) => setWeatherRegionInput(e.target.value)}
                      placeholder="Ex: Belo Horizonte - MG"
                      className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] opacity-75">Temperatura (°C)</label>
                    <input
                      type="number"
                      step="1"
                      value={weatherTempInput}
                      onChange={(e) => setWeatherTempInput(e.target.value)}
                      className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] opacity-75">Condição Climática</label>
                    <input
                      type="text"
                      value={weatherCondInput}
                      onChange={(e) => setWeatherCondInput(e.target.value)}
                      className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  {WEATHER_CONDITION_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setWeatherCondInput(preset)}
                      className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                        weatherCondInput === preset
                          ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                          : 'border-slate-700 opacity-75'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveManualWeather()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-black text-xs"
                >
                  Aplicar nos Relatórios & PDFs
                </button>
                {weatherSavedMsg && (
                  <p className="text-[11px] font-bold text-emerald-300">
                    {weatherSavedMsg}
                  </p>
                )}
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
                    onClick={() => void handleCaptureTreeCamera()}
                    className="px-3 py-1.5 rounded-xl bg-purple-600 text-white font-bold text-xs flex items-center gap-1.5 shadow disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {treeAnalyzing
                      ? 'Processando 2K / IA...'
                      : 'Identificar Árvore por Foto (IA)'}
                  </button>
                  <button
                    type="button"
                    disabled={treeAnalyzing}
                    onClick={() => void processTreeImageWithAi(generateSimulatedTreePhoto())}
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
                    onChange={(e) => void handleTreePhotoUpload(e)}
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

              {podaPhotoError && (
                <div className="rounded-xl border border-red-500/50 bg-red-500/15 px-3 py-2 text-xs text-red-300 font-semibold">
                  {podaPhotoError}
                </div>
              )}

              {podaDraftPhoto && (
                <div className="rounded-xl overflow-hidden border border-emerald-500/40 bg-black space-y-1.5 pb-1.5">
                  <img
                    src={resolveAttachedPhotoPreviewSrc(podaDraftPhoto)}
                    loading="lazy"
                    decoding="async"
                    alt="Foto da árvore carimbada"
                    className="w-full max-h-56 object-contain"
                  />
                  <div className="px-2 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={podaGallerySaving}
                      onClick={async () => {
                        setPodaGallerySaving(true);
                        try {
                          const res = await savePhotoToGallery({
                            id: podaDraftPhoto.id,
                            fileName: podaDraftPhoto.fileName,
                            dataUrl: podaDraftPhoto.dataUrl,
                            thumbnailDataUrl: podaDraftPhoto.thumbnailDataUrl,
                            relativePath: podaDraftPhoto.relativePath,
                            localFileUri: podaDraftPhoto.localFileUri,
                            projectId: podaDraftPhoto.projectId || project.id,
                            fallbackBaseName: `Poda_${prunings.length + 1}`,
                          });
                          setPodaGalleryNotice(res.message);
                        } catch (err) {
                          setPodaGalleryNotice(
                            `Erro ao salvar: ${err instanceof Error ? err.message : 'erro'}`,
                          );
                        } finally {
                          setPodaGallerySaving(false);
                          setTimeout(() => setPodaGalleryNotice(''), 3500);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-black flex items-center gap-1 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {podaGallerySaving ? 'Salvando...' : 'Salvar na Galeria'}
                    </button>
                    {podaGalleryNotice && (
                      <span className="text-[11px] font-bold text-emerald-300">
                        {podaGalleryNotice}
                      </span>
                    )}
                  </div>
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
                  disabled={podaSaving || treeAnalyzing}
                  className="px-4 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-black disabled:opacity-50"
                >
                  {podaSaving ? 'Salvando...' : 'Salvar Poda GPS'}
                </button>
              </div>
            </form>

            <div className="space-y-2">
              {prunings.map((pd) => (
                <PruningCardItem
                  key={pd.id}
                  pd={pd}
                  project={project}
                  cardBg={cardBg}
                  onDeletePruning={onDeletePruning}
                  onUpdatePruning={onUpdatePruning}
                />
              ))}
            </div>
          </div>
        )}

        {/* ================= SERVICE DROPS (UNIFIED CAMPO -> RAMAIS) ================= */}
        {subTab === 'DROPS' && (() => {
          const selectedPole =
            points.find((p) => p.id === dropPointId) ?? points[0];
          const poleGeneralSide: RamalSide =
            selectedPole?.serviceDrop?.ladoRamal ?? 'MESMO_LADO_ATRAS';
          const poleHasCaixa = Boolean(selectedPole?.serviceDrop?.hasCaixaRamal);
          const poleCaixaQtd = selectedPole?.serviceDrop?.caixaRamalQtd ?? 2;
          const poleCaixaObs = selectedPole?.serviceDrop?.caixaRamalObs ?? '';
          const unifiedEntries = collectPoleRamaisEntries(bundle);

          return (
            <div className="space-y-3">
              {/* Cabeçalho + Seletor do Poste + Botão Exportar 09_Relatorio */}
              <div className={`rounded-2xl border p-3.5 space-y-3 text-xs ${cardBg}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-black text-sky-400 flex items-center gap-1.5">
                    <Plug className="w-4 h-4" />
                    Cadastro de Ramais de Clientes (ND 5.1 / ND 5.2)
                  </h3>
                  <button
                    type="button"
                    onClick={() => void runExport('RAMAIS_REPORT_PDF')}
                    className="px-3 py-1 rounded-lg bg-sky-500/20 border border-sky-400/60 text-sky-200 font-bold text-[11px] flex items-center gap-1"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Exportar 09_Relatorio_e_Croquis_Ramais.pdf
                  </button>
                </div>

                {/* Configuração do Poste Selecionado */}
                <div className="rounded-xl border border-slate-700/70 bg-slate-950/40 p-2.5 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                    <label className="space-y-1">
                      <span className="text-[11px] font-bold opacity-80 block">
                        Poste Selecionado
                      </span>
                      <select
                        value={selectedPole?.id ?? ''}
                        onChange={(e) => setDropPointId(e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 font-bold"
                      >
                        {points.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} ({p.status})
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold opacity-80 block">
                        Saída Geral no Poste
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            selectedPole &&
                            void handleSavePoleRamalConfig(selectedPole, {
                              ladoRamal: 'MESMO_LADO_ATRAS',
                            })
                          }
                          className={`px-2 py-1 rounded-lg border text-[10px] font-bold ${
                            poleGeneralSide === 'MESMO_LADO_ATRAS'
                              ? 'bg-sky-500 text-slate-950 border-sky-300'
                              : 'border-slate-700 opacity-80'
                          }`}
                        >
                          A Favor do Poste
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            selectedPole &&
                            void handleSavePoleRamalConfig(selectedPole, {
                              ladoRamal: 'LADO_OPOSTO_TRAVESSIA',
                            })
                          }
                          className={`px-2 py-1 rounded-lg border text-[10px] font-bold ${
                            poleGeneralSide === 'LADO_OPOSTO_TRAVESSIA'
                              ? 'bg-amber-500 text-slate-950 border-amber-300'
                              : 'border-slate-700 opacity-80'
                          }`}
                        >
                          Contra o Poste (Trav.)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            selectedPole &&
                            void handleSavePoleRamalConfig(selectedPole, {
                              ladoRamal: 'AMBOS_OS_LADOS',
                            })
                          }
                          className={`px-2 py-1 rounded-lg border text-[10px] font-black ${
                            poleGeneralSide === 'AMBOS_OS_LADOS'
                              ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                              : 'border-slate-700 opacity-80'
                          }`}
                        >
                          Ambos os Lados
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Caixa de Ramal no Poste Selecionado */}
                  {selectedPole && (
                    <div className="rounded-lg border border-amber-500/35 bg-amber-500/5 p-2 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={poleHasCaixa}
                            onChange={(e) =>
                              void handleSavePoleRamalConfig(selectedPole, {
                                hasCaixaRamal: e.target.checked,
                              })
                            }
                            className="w-3.5 h-3.5 accent-amber-500"
                          />
                          Caixa de Ramal no Poste (Qtd. medidores / saídas)
                        </label>
                        {poleHasCaixa && (
                          <label className="flex items-center gap-1 text-[11px] font-semibold">
                            <span>Qtd.:</span>
                            <input
                              type="number"
                              min={1}
                              max={48}
                              value={poleCaixaQtd}
                              onChange={(e) =>
                                void handleSavePoleRamalConfig(selectedPole, {
                                  hasCaixaRamal: true,
                                  caixaRamalQtd: Math.max(
                                    1,
                                    Number(e.target.value) || 1,
                                  ),
                                })
                              }
                              className="w-14 rounded border border-slate-700 bg-slate-950/70 px-1.5 py-0.5 font-mono text-[11px]"
                            />
                          </label>
                        )}
                      </div>
                      {poleHasCaixa && (
                        <input
                          type="text"
                          value={caixaObsDraft}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCaixaObsDraft(val);
                            if (caixaObsDebounceRef.current) {
                              clearTimeout(caixaObsDebounceRef.current);
                            }
                            caixaObsDebounceRef.current = setTimeout(() => {
                              void handleSavePoleRamalConfig(selectedPole, {
                                hasCaixaRamal: true,
                                caixaRamalObs: val,
                              });
                            }, 1000);
                          }}
                          placeholder="Obs. Caixa de Ramal (ex.: Derivação para 4 medidores ND-5.2)"
                          className="w-full rounded border border-slate-700 bg-slate-950/70 px-2 py-1 text-[11px]"
                        />
                      )}
                    </div>
                  )}
                </div>

                {/* Formulário Individual de Cadastro/Edição do Ramal */}
                <form onSubmit={handleSaveDrop} className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-black text-sky-300">
                      {editingDropId || editingLegacyItem
                        ? 'Editando Ramal Selecionado'
                        : `Novo Ramal no Poste ${selectedPole?.code ?? '-'}`}
                    </span>
                    {(editingDropId || editingLegacyItem) && (
                      <button
                        type="button"
                        onClick={resetDropForm}
                        className="px-2.5 py-0.5 rounded bg-slate-700 text-slate-200 text-[10px] font-bold"
                      >
                        Cancelar Edição
                      </button>
                    )}
                  </div>

                  {/* Lado + Regra Automática de Pontalete */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setDropSide('MESMO_LADO_ATRAS');
                          setDropPontaleteM(resolveDefaultPontaleteM('MESMO_LADO_ATRAS'));
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold ${
                          dropSide === 'MESMO_LADO_ATRAS'
                            ? 'bg-sky-500 text-slate-950 border-sky-300'
                            : 'border-slate-700 opacity-80'
                        }`}
                      >
                        A Favor do Poste (Pontalete 4m)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDropSide('LADO_OPOSTO_TRAVESSIA');
                          setDropPontaleteM(
                            resolveDefaultPontaleteM('LADO_OPOSTO_TRAVESSIA'),
                          );
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold ${
                          dropSide === 'LADO_OPOSTO_TRAVESSIA'
                            ? 'bg-amber-500 text-slate-950 border-amber-300'
                            : 'border-slate-700 opacity-80'
                        }`}
                      >
                        Contra o Poste / Trav. (Pontalete 7m)
                      </button>
                    </div>
                    <label className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1">
                      <span className="text-[11px] font-bold whitespace-nowrap">
                        Pontalete (m):
                      </span>
                      <input
                        type="number"
                        step="0.5"
                        min={1}
                        max={15}
                        value={dropPontaleteM}
                        onChange={(e) =>
                          setDropPontaleteM(Math.max(1, Number(e.target.value) || 4))
                        }
                        className="w-full bg-transparent font-mono font-bold text-right outline-none"
                      />
                    </label>
                  </div>

                  {/* Tipo / Norma / Padrão / Qtd Medidores */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <select
                      value={dropNorm}
                      onChange={(e) => {
                        const n = e.target.value as 'ND-5.1' | 'ND-5.2';
                        setDropNorm(n);
                        if (n === 'ND-5.2') {
                          setDropPattern('AGRUPADO');
                          setDropQty((q) => Math.max(2, q));
                        } else if (dropPattern === 'AGRUPADO') {
                          setDropPattern('TIPO_B');
                        }
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
                    >
                      <option value="ND-5.1">ND-5.1 Individual</option>
                      <option value="ND-5.2">ND-5.2 Coletiva</option>
                    </select>
                    <select
                      value={dropPhase}
                      onChange={(e) =>
                        setDropPhase(e.target.value as ConnectionPhase)
                      }
                      className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
                    >
                      <option value="MONOFASICO">Monofásico (1F)</option>
                      <option value="BIFASICO">Bifásico (2F)</option>
                      <option value="TRIFASICO">Trifásico (3F)</option>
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
                    <label className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1">
                      <span className="text-[10px] opacity-80 whitespace-nowrap">
                        Qtd. Med:
                      </span>
                      <input
                        type="number"
                        min={dropNorm === 'ND-5.2' ? 2 : 1}
                        max={48}
                        value={dropQty}
                        onChange={(e) =>
                          setDropQty(Math.max(1, Number(e.target.value) || 1))
                        }
                        className="w-full bg-transparent font-mono text-right outline-none"
                      />
                    </label>
                  </div>

                  {/* Cabo, Metragem, Condição */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="flex flex-col gap-1">
                      <input
                        type="text"
                        value={
                          isCableToBeDefined(dropGauge)
                            ? CABLE_TBD_OPTION_LABEL
                            : dropGauge
                        }
                        onChange={(e) =>
                          setDropGauge(
                            isCableToBeDefined(e.target.value)
                              ? CABLE_TBD_VALUE
                              : e.target.value,
                          )
                        }
                        placeholder="Cabo (ex.: 16 mm² Multiplexado Al)"
                        className="rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => setDropGauge(CABLE_TBD_VALUE)}
                        className={`self-start px-2 py-0.5 rounded border text-[10px] font-bold ${
                          isCableToBeDefined(dropGauge)
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-slate-700 text-slate-300 hover:border-amber-400'
                        }`}
                      >
                        {CABLE_TBD_OPTION_LABEL} ({formatCableForReport(CABLE_TBD_VALUE)})
                      </button>
                    </div>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={dropDistanceM}
                      onChange={(e) => setDropDistanceM(e.target.value)}
                      placeholder="Metragem (m)"
                      className="rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 font-mono"
                    />
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDropCondition('ALCANCAVEL')}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold ${
                          dropCondition === 'ALCANCAVEL'
                            ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                            : 'border-slate-700 opacity-80'
                        }`}
                      >
                        Alcança
                      </button>
                      <button
                        type="button"
                        onClick={() => setDropCondition('REQUER_SUBSTITUICAO')}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold ${
                          dropCondition === 'REQUER_SUBSTITUICAO'
                            ? 'bg-rose-500 text-white border-rose-300'
                            : 'border-slate-700 opacity-80'
                        }`}
                      >
                        Substituir
                      </button>
                    </div>
                  </div>

                  {/* Medidor, Instalação, Observação */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
                    <input
                      type="text"
                      value={dropNotes}
                      onChange={(e) => setDropNotes(e.target.value)}
                      placeholder="Observação do ramal"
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
                      {editingDropId || editingLegacyItem
                        ? 'Salvar Alterações'
                        : 'Adicionar Ramal'}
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
              </div>

              {/* Lista Unificada e Agrupada por Poste */}
              <div className="space-y-2.5">
                {unifiedEntries.length === 0 && (
                  <div className={`rounded-xl border p-4 text-center text-xs opacity-75 ${cardBg}`}>
                    Nenhum ramal ou caixa de ramal cadastrado neste serviço.
                  </div>
                )}
                {unifiedEntries.map((entry) => (
                  <div
                    key={entry.point.id}
                    className={`rounded-2xl border p-3 space-y-2 text-xs ${cardBg}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/60 pb-1.5">
                      <div className="font-black text-sky-300 flex flex-wrap items-center gap-2">
                        <span>{entry.point.code}</span>
                        <span className="text-[10px] font-semibold opacity-75">
                          ({entry.point.status})
                        </span>
                        {entry.hasCaixaRamal && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                            Cx. Ramal ({entry.caixaRamalQtd ?? 1})
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] opacity-80">
                        A Favor (4m): {entry.leftItems.length} • Contra (7m):{' '}
                        {entry.rightItems.length}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {entry.rows
                        .filter((r) => r.sourceKind !== 'CAIXA_ONLY')
                        .map((r, rIdx) => {
                          const linkedRec =
                            r.sourceKind === 'SERVICE_DROP_RECORD'
                              ? serviceDrops.find((d) => d.id === r.sourceId)
                              : undefined;
                          const legacyIt =
                            r.sourceKind === 'POLE_LEGACY_ITEM'
                              ? resolvePoleServiceDropItems(
                                  entry.point.serviceDrop,
                                ).find((it) => it.id === r.sourceId)
                              : undefined;
                          return (
                            <div
                              key={`${r.sourceKind}-${r.sourceId}-${rIdx}`}
                              className="rounded-xl border border-slate-700/60 bg-slate-950/40 p-2.5 flex flex-wrap items-center justify-between gap-2"
                            >
                              <div className="space-y-0.5">
                                <div className="font-bold flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={
                                      r.lado === 'LADO_OPOSTO_TRAVESSIA'
                                        ? 'text-amber-300'
                                        : 'text-sky-300'
                                    }
                                  >
                                    {formatRamalSideLabel(r.lado, r.pontaleteM)}
                                  </span>
                                  <span>• {r.patternLabel}</span>
                                  {r.compliantLabel === 'Conforme' ? (
                                    <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <XCircle className="w-3.5 h-3.5 text-red-400" />
                                  )}
                                </div>
                                <div className="opacity-80 text-[11px]">
                                  Cabo: {r.cableLabel} | Metragem:{' '}
                                  {r.distanceLabel} | Medidor:{' '}
                                  {r.meterNumber || 'S/N'} | Condição:{' '}
                                  {r.conditionLabel}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDropPointId(entry.point.id);
                                    if (linkedRec) {
                                      setEditingLegacyItem(null);
                                      setEditingDropId(linkedRec.id);
                                      const s: SingleRamalSide =
                                        linkedRec.ladoRamal ===
                                        'LADO_OPOSTO_TRAVESSIA'
                                          ? 'LADO_OPOSTO_TRAVESSIA'
                                          : 'MESMO_LADO_ATRAS';
                                      setDropSide(s);
                                      setDropPontaleteM(
                                        resolveEffectivePontaleteM(
                                          s,
                                          linkedRec.pontaleteM,
                                        ),
                                      );
                                      setDropNorm(
                                        linkedRec.norm ??
                                          (linkedRec.patternType === 'AGRUPADO'
                                            ? 'ND-5.2'
                                            : 'ND-5.1'),
                                      );
                                      setDropQty(linkedRec.quantity);
                                      setDropPhase(linkedRec.phase);
                                      setDropPattern(linkedRec.patternType);
                                      setDropGauge(linkedRec.cableGauge);
                                      setDropDistanceM(
                                        linkedRec.distanciaMeters !== undefined
                                          ? String(linkedRec.distanciaMeters)
                                          : '',
                                      );
                                      setDropCondition(
                                        linkedRec.condicaoDeslocamento ??
                                          'ALCANCAVEL',
                                      );
                                      setMeterNum(linkedRec.meterNumber);
                                      setInstNum(linkedRec.installationNumber);
                                      setCompliant(linkedRec.compliant);
                                      setNcReason(
                                        linkedRec.nonConformityReason ?? '',
                                      );
                                      setDropNotes(linkedRec.notes ?? '');
                                    } else if (legacyIt) {
                                      setEditingDropId(null);
                                      setEditingLegacyItem({
                                        pointId: entry.point.id,
                                        itemId: legacyIt.id,
                                      });
                                      setDropSide(legacyIt.lado);
                                      setDropPontaleteM(
                                        resolveEffectivePontaleteM(
                                          legacyIt.lado,
                                          legacyIt.pontaleteM,
                                        ),
                                      );
                                      setDropNorm(legacyIt.norm);
                                      setDropQty(legacyIt.metersCount ?? 1);
                                      setDropPhase(
                                        legacyIt.phaseType === 'TRIFASICO'
                                          ? 'TRIFASICO'
                                          : legacyIt.phaseType === 'BIFASICO'
                                            ? 'BIFASICO'
                                            : 'MONOFASICO',
                                      );
                                      setDropPattern(
                                        legacyIt.norm === 'ND-5.2'
                                          ? 'AGRUPADO'
                                          : 'TIPO_B',
                                      );
                                      setDropDistanceM(
                                        legacyIt.distanciaMeters !== undefined
                                          ? String(legacyIt.distanciaMeters)
                                          : '',
                                      );
                                      setDropCondition(
                                        legacyIt.condicaoDeslocamento ??
                                          'ALCANCAVEL',
                                      );
                                      setDropNotes(legacyIt.notes ?? '');
                                    }
                                  }}
                                  className="px-2 py-1 rounded bg-sky-500/20 text-sky-300 text-[11px] font-bold flex items-center gap-1"
                                >
                                  <Pencil className="w-3 h-3" />
                                  Editar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (r.sourceKind === 'SERVICE_DROP_RECORD') {
                                      void onDeleteServiceDrop(r.sourceId);
                                    } else if (
                                      r.sourceKind === 'POLE_LEGACY_ITEM' &&
                                      onUpdatePoint
                                    ) {
                                      const curItems = resolvePoleServiceDropItems(
                                        entry.point.serviceDrop,
                                      );
                                      const remItems = curItems.filter(
                                        (it) => it.id !== r.sourceId,
                                      );
                                      const nextSpec: ServiceDropSpec | undefined =
                                        remItems.length > 0 ||
                                        entry.hasCaixaRamal
                                          ? {
                                              ...(entry.point.serviceDrop ?? {
                                                norm: 'ND-5.1',
                                                phaseType: 'MONOFASICO',
                                              }),
                                              items: remItems,
                                            }
                                          : undefined;
                                      void onUpdatePoint({
                                        ...entry.point,
                                        serviceDrop: nextSpec,
                                      });
                                    }
                                  }}
                                  className="px-2 py-1 rounded bg-red-500/20 text-red-400 text-[11px] font-bold flex items-center gap-1"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Excluir
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* ================= DEDICATED PHOTOS GALLERY & ZIP EXPORT ================= */}
        {subTab === 'PHOTOS' && (
          <PhotoExportPanel bundle={bundle} sunlightMode={sunlightMode} />
        )}

        {/* ================= EXPORTERS ================= */}
        {subTab === 'EXPORT' && (
          <div className="space-y-3">
            <div className="rounded-2xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-black text-sky-300">
                  Google Drive — Exportação direta (exportacoes/)
                </div>
                <div className="text-[11px] opacity-80">
                  Qualquer arquivo exportado abaixo pode ser enviado ao Drive (ou salvo na fila se estiver offline).
                </div>
              </div>
              <label className="flex items-center gap-2 font-bold text-sky-200 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  defaultChecked={getAutoUploadExportsEnabled()}
                  onChange={(e) => setAutoUploadExportsEnabled(e.target.checked)}
                  className="w-4 h-4 accent-sky-400"
                />
                Enviar automaticamente para o Drive
              </label>
            </div>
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
                  disabled={exportingFormat !== null}
                  onClick={() => void runExport('FULL_ZIP')}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-50"
                >
                  <FileArchive className="w-4 h-4" />
                  {exportingFormat === 'FULL_ZIP'
                    ? 'Gerando...'
                    : 'Exportar Pacote Completo (.ZIP)'}
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void runExport('BUILDING_CLEARANCE_PDF')}
                  className="px-3.5 py-2.5 rounded-xl bg-orange-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-50"
                >
                  <FileText className="w-4 h-4" />
                  {exportingFormat === 'BUILDING_CLEARANCE_PDF'
                    ? 'Gerando...'
                    : 'Exportar PDF Afastamento Predial'}
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void runExport('RAMAIS_REPORT_PDF')}
                  className="px-3.5 py-2.5 rounded-xl bg-sky-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-50"
                >
                  <FileText className="w-4 h-4" />
                  {exportingFormat === 'RAMAIS_REPORT_PDF'
                    ? 'Gerando...'
                    : 'Exportar PDF Relatório e Croquis de Ramais'}
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void runExport('CROSSING_DOSSIER_PDF')}
                  className="px-3.5 py-2.5 rounded-xl bg-cyan-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Route className="w-4 h-4" />
                  {exportingFormat === 'CROSSING_DOSSIER_PDF'
                    ? 'Gerando...'
                    : 'Exportar 11_Relatorio_Travessia_Ocupacao_Faixa.pdf'}
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void runExport('PRORDR_A3_PDF')}
                  className="px-3.5 py-2.5 rounded-xl bg-violet-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-50"
                >
                  <ClipboardList className="w-4 h-4" />
                  {exportingFormat === 'PRORDR_A3_PDF'
                    ? 'Gerando...'
                    : 'Exportar Caderneta PRORDR A3'}
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void runExport('PRUNINGS_DOSSIER_ZIP')}
                  className="px-3.5 py-2.5 rounded-xl border border-emerald-400/60 bg-emerald-500/15 text-emerald-200 font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trees className="w-4 h-4" />
                  {exportingFormat === 'PRUNINGS_DOSSIER_ZIP'
                    ? 'Gerando...'
                    : 'Exportar Apenas Dossiê de Podas (.ZIP)'}
                </button>
                <button
                  type="button"
                  disabled={exportingFormat !== null}
                  onClick={() => void runExport('PHOTOS_ZIP')}
                  className="px-3.5 py-2.5 rounded-xl border border-amber-400/60 bg-slate-950 text-amber-200 font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Camera className="w-4 h-4" />
                  {exportingFormat === 'PHOTOS_ZIP'
                    ? 'Gerando...'
                    : 'Exportar Apenas Fotos (.ZIP)'}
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
                        accept=".havoc,.zip,.json,application/octet-stream,*/*"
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
                        accept=".havoc,.zip,.json,application/octet-stream,*/*"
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
                    'Layers e cores técnicas (Vermelho/Azul/Verde), blocos 3D com cota Z e atributos.',
                    FileText,
                  ],
                  [
                    'KMZ',
                    'Google Earth (.KMZ)',
                    'Georreferenciado com ícones técnicos e fotos carimbadas embutidas no pacote.',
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
                    `Prancha ${croquiFormat} exclusiva do croqui (${croquiScalePct}%) com margens e carimbo técnico.`,
                    FileText,
                  ],
                  [
                    'PDF',
                    'Relatório Técnico (.PDF)',
                    'Relatório completo: croqui, coordenadas, materiais, podas, ramais e fotos.',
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
                    'Múltiplas abas: Resumo, Pontos, Vãos, Materiais, Podas e Ramais.',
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
                  disabled={exportingFormat !== null}
                  onClick={() => void runExport(kind)}
                  className={`text-left rounded-2xl border p-3.5 hover:border-amber-500 transition flex flex-col justify-between gap-2 disabled:opacity-50 ${cardBg}`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-sm flex items-center gap-1.5 text-amber-400">
                      <Icon className="w-4 h-4" />
                      {exportingFormat === kind ? 'Gerando...' : title}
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

            {driveAuth && driveOverview && (() => {
              const currentMeta = driveOverview.metas[project.id];
              const currentRemote = driveOverview.catalog.find(
                (c) => c.id === project.id,
              );
              const currentStatus = computeProjectDriveStatus(
                true,
                currentMeta,
                currentRemote,
              );
              const queueCounts = getDriveOfflineQueueCounts(
                driveOverview,
                project.id,
              );
              const statusMeta =
                currentStatus === 'SYNCED'
                  ? {
                      label: 'Sincronizado',
                      cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
                    }
                  : currentStatus === 'PENDING'
                    ? {
                        label: 'Pendente de envio',
                        cls: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
                      }
                    : currentStatus === 'UPDATE_AVAILABLE'
                      ? {
                          label: 'Atualização disponível',
                          cls: 'bg-sky-500/20 text-sky-300 border-sky-500/50',
                        }
                      : currentStatus === 'CONFLICT'
                        ? {
                            label: 'Conflito',
                            cls: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
                          }
                        : {
                            label: 'Apenas local',
                            cls: 'bg-slate-700/60 text-slate-300 border-slate-600',
                          };
              const clearCacheEligibility = getClearLocalCacheEligibility(
                driveOverview,
                project.id,
                true,
              );
              const canClearCache = clearCacheEligibility.canClear;
              const isConnected = driveAuth.signedIn && !driveAuth.tokenExpired;
              return (
                <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-black flex items-center gap-1.5 text-sky-400">
                      {isConnected ? (
                        <Cloud className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <CloudOff className="w-4 h-4 text-slate-400" />
                      )}
                      Google Drive — Sincronização em Campo
                    </h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-black border ${statusMeta.cls}`}
                    >
                      {statusMeta.label}
                    </span>
                  </div>

                  <div className="rounded-xl border border-slate-700/70 bg-slate-950/40 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-[11px]">
                          {driveAuth.signedIn
                            ? driveAuth.tokenExpired
                              ? 'Sessão expirada — reconecte a conta Google'
                              : 'Conta Google conectada'
                            : 'Desconectado do Google Drive'}
                        </div>
                        {driveAuth.email && (
                          <div className="text-[11px] font-mono text-sky-400 truncate">
                            {driveAuth.email}
                          </div>
                        )}
                        <div className="text-[10px] opacity-65 font-mono truncate">
                          Pasta: {DRIVE_ROOT_FOLDER_NAME}/ • Escopo: {DRIVE_OAUTH_SCOPE}
                        </div>
                      </div>

                      {driveAuth.signedIn && !driveAuth.tokenExpired ? (
                        <button
                          type="button"
                          disabled={driveAuth.isBusy}
                          onClick={() => void onDriveSignOut?.()}
                          className="px-3 py-1.5 rounded-xl border border-rose-500/40 text-rose-300 font-bold flex items-center gap-1.5 disabled:opacity-40"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          Desconectar
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={driveAuth.isBusy || !isOnline}
                          onClick={async () => {
                            setDriveCardError('');
                            try {
                              if (driveAuth.mode === 'WEB_GIS') {
                                setSavedDriveWebClientId(driveWebClientId);
                              }
                              await onDriveSignIn?.();
                            } catch (e) {
                              setDriveCardError(
                                e instanceof Error ? e.message : String(e),
                              );
                            }
                          }}
                          className="px-3 py-1.5 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-40"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          Conectar conta Google
                        </button>
                      )}
                    </div>

                    {driveAuth.mode === 'WEB_GIS' && !driveAuth.signedIn && (
                      <div className="pt-2 border-t border-slate-800 space-y-1">
                        <label className="text-[10px] font-bold opacity-80 block">
                          Web Client ID OAuth (navegador/desktop; no Android é automático)
                        </label>
                        <input
                          type="text"
                          value={driveWebClientId}
                          onChange={(e) => {
                            setDriveWebClientId(e.target.value);
                            setSavedDriveWebClientId(e.target.value);
                          }}
                          placeholder="xxxxx.apps.googleusercontent.com"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-mono"
                        />
                      </div>
                    )}
                  </div>

                  {(() => {
                    const driveVisibleError =
                      driveCardError ||
                      driveAuth.lastError ||
                      driveOverview.lastSyncError ||
                      currentMeta?.lastError ||
                      driveOverview.exportQueue.find(
                        (q) => q.status === 'PENDING' && Boolean(q.errorMessage),
                      )?.errorMessage ||
                      '';
                    if (!driveVisibleError && !driveAuth.tokenExpired) return null;
                    return (
                      <div className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-300 break-words">
                        {driveVisibleError ||
                          'Token expirado no Google Drive. Seus dados locais estão preservados — toque em "Conectar conta Google" para reconectar.'}
                      </div>
                    );
                  })()}

                  <label className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 cursor-pointer">
                    <div className="space-y-0.5">
                      <div className="font-black text-emerald-300">
                        Sincronizar automaticamente em campo
                      </div>
                      <p className="text-[10px] opacity-80">
                        Envia alterações de pontos, croqui, cadernetas e novas fotos com debounce de 4s quando houver internet.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={driveAutoSyncField}
                      onChange={(e) =>
                        onDriveToggleAutoSyncField?.(e.target.checked)
                      }
                      className="w-4 h-4 accent-emerald-400 shrink-0"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded-xl border border-slate-700/70 bg-slate-950/35 px-3 py-2">
                      <div className="opacity-70 text-[10px]">
                        Fotos na fila offline
                      </div>
                      <div className="font-black text-amber-400 text-sm">
                        {queueCounts.pendingPhotosActive}{' '}
                        <span className="text-[10px] font-semibold opacity-75">
                          neste serviço ({queueCounts.pendingPhotosTotal} total)
                        </span>
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-700/70 bg-slate-950/35 px-3 py-2">
                      <div className="opacity-70 text-[10px]">
                        Dados / projetos pendentes
                      </div>
                      <div className="font-black text-amber-400 text-sm">
                        {queueCounts.pendingProjectsCount}{' '}
                        <span className="text-[10px] font-semibold opacity-75">
                          serviço(s) • {queueCounts.pendingExportsCount} exp.
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {driveOverview.wifiClientDrivePaused && (
                      <div className="rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-200 font-semibold">
                        Drive pausado (enviado pelo host): sincronização gerenciada pelo host ({driveOverview.wifiHostName || 'Host'}) durante a sessão Wi-Fi.
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={
                        !driveOverview.wifiClientDrivePaused &&
                        (!isConnected || !isOnline || driveOverview.isSyncing)
                      }
                      onClick={() => void onDriveSyncNow?.()}
                      className="px-3 py-2 rounded-xl bg-sky-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <FolderSync
                        className={`w-3.5 h-3.5 ${
                          driveOverview.isSyncing ? 'animate-spin' : ''
                        }`}
                      />
                      {driveOverview.isSyncing
                        ? 'Sincronizando...'
                        : 'Sincronizar agora'}
                    </button>

                    <button
                      type="button"
                      disabled={
                        !isConnected ||
                        !isOnline ||
                        driveOverview.isRefreshingCatalog
                      }
                      onClick={() => void onDriveRefreshCatalog?.()}
                      className="px-3 py-2 rounded-xl border border-slate-600 font-bold flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          driveOverview.isRefreshingCatalog
                            ? 'animate-spin'
                            : ''
                        }`}
                      />
                      Atualizar lista da nuvem (index.json)
                    </button>

                    <button
                      type="button"
                      disabled={!canClearCache || !onDriveClearLocalCache}
                      title={
                        canClearCache
                          ? 'Remove apenas os arquivos locais pesados deste serviço; tudo continua seguro no Google Drive'
                          : clearCacheEligibility.reason ||
                            'Disponível apenas quando não houver pendências de sincronização'
                      }
                      onClick={() => {
                        if (!canClearCache || !onDriveClearLocalCache) return;
                        if (
                          window.confirm(
                            `Limpar cache local de "${project.name}"? Apenas fotos e dados locais deste aparelho serão removidos; nada será apagado em ${DRIVE_ROOT_FOLDER_NAME}/ no Google Drive.`,
                          )
                        ) {
                          void onDriveClearLocalCache(project.id);
                        }
                      }}
                      className="px-3 py-2 rounded-xl border border-amber-500/40 text-amber-300 font-bold flex items-center gap-1.5 disabled:opacity-40"
                    >
                      <HardDrive className="w-3.5 h-3.5" />
                      Limpar cache local
                    </button>

                    {onAuditService && (
                      <button
                        type="button"
                        onClick={onAuditService}
                        className="px-3 py-2 rounded-xl border border-amber-500/60 bg-amber-500/15 text-amber-300 font-black flex items-center gap-1.5"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Auditar
                      </button>
                    )}

                    {onCompleteService && (
                      <button
                        type="button"
                        onClick={onCompleteService}
                        className="px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center gap-1.5"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        {project.serviceStatus === 'concluido'
                          ? 'Reenviar fechamento completo'
                          : 'Marcar como concluído'}
                      </button>
                    )}

                    {onOpenDriveSyncModal && (
                      <button
                        type="button"
                        onClick={onOpenDriveSyncModal}
                        className="px-3 py-2 rounded-xl border border-slate-700 font-bold text-slate-300 hover:border-sky-400"
                      >
                        Abrir painel completo
                      </button>
                    )}
                  </div>

                  {!canClearCache && (
                    <p className="text-[10px] opacity-75 text-amber-300/90">
                      {clearCacheEligibility.reason ||
                        '"Limpar cache local" fica disponível após sincronizar todas as pendências do serviço atual com o Google Drive.'}
                    </p>
                  )}

                  {driveOverview.lastSyncMessage && (
                    <p className="text-[11px] text-sky-300">
                      {driveOverview.lastSyncMessage}
                    </p>
                  )}
                </div>
              );
            })()}

            <GeminiIntegrationCard
              cardBg={cardBg}
              geminiApiKey={settings.geminiApiKey}
              sunlightMode={sunlightMode}
              onUpdateSettings={onUpdateSettings}
            />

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

            <LicenseStatusCard cardBg={cardBg} />

            {/* Sobre o App & Créditos Oficiais */}
            <div className={`rounded-2xl border p-4 space-y-1.5 text-center ${cardBg}`}>
              <div className="font-black text-sm text-amber-400">
                Havoc — Engenharia &amp; Topografia de Redes
              </div>
              <div className="text-[11px] opacity-75">
                Versão 1.0.0 • Offline-First (SIRGAS 2000)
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
});

const GeminiIntegrationCard: React.FC<{
  cardBg: string;
  geminiApiKey: string;
  sunlightMode: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}> = ({ cardBg, geminiApiKey, sunlightMode, onUpdateSettings }) => {
  const initialConfig = useMemo(
    () => loadGeminiByokConfig(geminiApiKey),
    [],
  );
  const [config, setConfig] = useState<GeminiByokConfig>(initialConfig);
  const [lastTest, setLastTest] =
    useState<GeminiConnectionTestResult | null>(null);

  useEffect(() => {
    const incoming = (geminiApiKey ?? '').trim();
    if (incoming && !config.apiKey.trim()) {
      setConfig((prev) => ({ ...prev, apiKey: incoming }));
    }
  }, [geminiApiKey]);

  const resolvedMode = resolveEffectiveGeminiMode(config.apiKey, config.mode);
  const modeLabel = formatGeminiModeLabel(resolvedMode);

  return (
    <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-black text-purple-400">
          Integração IA Híbrida (Google Gemini / Vertex AI Express)
        </h3>
        {lastTest?.ok ? (
          <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 border border-emerald-500/40">
            Conexão OK • {formatGeminiModeLabel(lastTest.resolvedMode)}
          </span>
        ) : config.apiKey.trim() ? (
          <span className="rounded-full bg-sky-500/20 px-2.5 py-0.5 text-[10px] font-bold text-sky-300 border border-sky-500/40">
            Chave vinculada ({modeLabel})
          </span>
        ) : null}
      </div>
      <p className="opacity-75">
        O RAG local das normas técnicas funciona 100% offline. Informe uma chave Gemini API (AI Studio ou Vertex AI Express) abaixo caso deseje habilitar análise neural de fotos de postes e respostas avançadas quando houver internet.
      </p>
      <GeminiByokControls
        apiKey={config.apiKey}
        model={config.model}
        mode={config.mode}
        sunlightMode={sunlightMode}
        onChangeConfig={(next) => {
          setConfig(next);
          onUpdateSettings({ geminiApiKey: next.apiKey });
        }}
        onSaveConfig={(next) => {
          setConfig(next);
          saveGeminiByokConfig(next);
          onUpdateSettings({ geminiApiKey: next.apiKey });
        }}
        onClearConfig={() => {
          const cleared: GeminiByokConfig = {
            apiKey: '',
            model: config.model,
            mode: config.mode,
          };
          setConfig(cleared);
          setLastTest(null);
          clearGeminiByokConfig();
          onUpdateSettings({ geminiApiKey: '' });
        }}
        onTestResult={setLastTest}
      />
    </div>
  );
};
