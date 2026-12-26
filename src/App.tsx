import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  getLiveTelemetry,
  setLiveTelemetry,
  subscribeTelemetry,
} from './lib/telemetryStore';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import {
  Bot,
  Compass,
  Grid,
  ListChecks,
  Map as MapIcon,
  Mic,
  MicOff,
  Wrench,
} from 'lucide-react';
import { db } from './db/database';
// Sem seed automático de serviço de teste em produção (Empty State limpo)
import {
  createNewProject,
  deleteProjectCascade,
  duplicateProjectWithData,
  loadIsolatedProjectData,
  migrateOrphanRecordsToDefaultService,
  persistIsolatedServiceSnapshot,
  type IsolatedProjectData,
} from './db/projectService';
import {
  createSyntheticMgDem,
  parseGeoTiffBuffer,
  parseHgtBuffer,
  sampleElevation,
  type DemGrid,
} from './lib/dem';
import { openMbTilesArchive, type MbTilesArchive } from './lib/mbtiles';
import { latLngToUtm, haversineDistanceM, utmDistanceM } from './lib/coords';
import {
  fetchSingleGpsPosition,
  startGpsWatch,
  type GpsFixSample,
} from './lib/geolocation';
import {
  isPlaceholderMunicipality,
  isValidGpsCoord,
  reverseGeocodeCity,
} from './lib/reverseGeocode';
import {
  isAppInteracting,
  runOrDeferAfterInteraction,
} from './lib/interactionGuard';
import {
  recalculatePointMove,
  type CapturedCoordTarget,
  type ClearanceDraftSeed,
} from './lib/manualCapture';
import {
  buildSimulatedGgaSentence,
  connectBluetoothNmeaReceiver,
  parseNmeaSentence,
  type BleNmeaConnection,
} from './lib/nmea';
import {
  type ParsedVoiceCommand,
} from './lib/voiceParser';
import { classifyAiIntent } from './lib/aiIntentRouter';
import { askCemigAssistant, getEnvGeminiApiKey } from './lib/cemigRag';
import { loadGeminiByokConfig } from './lib/geminiAssistant';
import {
  cleanBase64ToUint8Array,
  collectPruningSyncPhotoDescriptors,
  exportAndShareHavocArchive,
  exportLightweightSyncPackage,
  findConflictingProject,
  formatHavocImportSummaryMessage,
  importInspectedHavocArchive,
  inspectHavocArchiveBytes,
  inspectHavocFile,
  mergeHavocArchiveFile,
  mergeHavocPackage,
  parseHavocPackageText,
  preserveLocalPruningMedia,
  upsertServiceFromHostPackage,
  type HavocProjectPackage,
  type InspectedHavocArchive,
} from './lib/havocPackage';
import {
  createHostSessionId,
  fetchSyncDeltasFromHost,
  generateRoomCode,
  getLocalDeviceSenderId,
  mergeEntityUpsertByTimestamp,
  publishHostDelta,
  pushSyncDeltaToHost,
  removeEntityById,
  startLocalSyncHost,
  stopLocalSyncHost,
  subscribeHostIncomingDelta,
  subscribeHostIncomingSync,
  subscribeHostMediaReceived,
  subscribeHostPhotoSignals,
  syncClientWithHost,
  updateLocalSyncHostPackage,
  validateIncomingSyncHeader,
  type CanvasUpdatePayload,
  type LocalSyncHostSession,
  type SyncDeltaEvent,
  type SyncDeltaType,
} from './lib/localWifiSync';
import {
  enqueueMediaSync,
  flushPendingMediaSync,
  globalPhotoSyncQueue,
  uploadSinglePruningPhotoAndSignal,
} from './lib/photoSyncQueue';
import {
  clearPreCameraCheckpoint,
  copyCapturedUriToMediaDir,
  loadPreCameraCheckpoint,
  savePreCameraCheckpoint,
} from './lib/nativeCameraService';
import { findNextAvailablePointSequence } from './lib/fieldReplication';
import { loadMapViewport } from './lib/mapViewportStorage';
import { syncPointPhotosWatermark } from './lib/photoWatermarkSync';
import { convertKmlToProjectEntities } from './lib/kmlImporter';
import {
  clearSyncSessionConfig,
  enqueueOutboxDelta,
  flushOutboxDeltasToHost,
  loadSyncSessionConfig,
  saveFullServiceSnapshotToDisk,
  saveSyncSessionConfig,
} from './lib/syncPersistence';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
  exportTextFileNativeOrWeb,
} from './lib/exporters/exportFileHelper';
import { generateDxfString } from './lib/exporters/dxfExporter';
import { generateKmzBlob } from './lib/exporters/kmlExporter';
import { generatePdfBlob } from './lib/exporters/pdfExporter';
import {
  getDigitShortcutNumber,
  isHelpQuestionKey,
  matchesShortcutKey,
  useKeyboardShortcuts,
} from './hooks/useKeyboardShortcuts';
import {
  getElectronAPI,
  openFileNativeDesktop,
} from './utils/nativePlatform';
import { startHybridSpeechRecognition } from './lib/voiceRecognitionService';
import { TopTelemetryBar } from './components/TopTelemetryBar';
import { MapWorkspace } from './components/MapWorkspace';
import { PointsPanel } from './components/PointsPanel';
import { CroquiWorkspace } from './components/CroquiWorkspace';
import { AssistantPanel } from './components/AssistantPanel';
import { AngleCalculator } from './components/AngleCalculator';
import {
  FieldModulesPanel,
  type FieldSubTab,
} from './components/FieldModulesPanel';
import { PointCaptureModal } from './components/PointCaptureModal';
import { ServicesManagerModal } from './components/ServicesManagerModal';
import {
  LocalSyncModal,
  type ActiveClientConnection,
} from './components/LocalSyncModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExportQuickPickModal } from './components/ExportQuickPickModal';
import { ShortcutsHelpModal } from './components/ShortcutsHelpModal';
import { DriveSyncDrawer } from './components/DriveSyncDrawer';
import { DriveConflictModal } from './components/DriveConflictModal';
import { DriveExportBanner } from './components/DriveExportBanner';
import { DriveCompletionModal } from './components/DriveCompletionModal';
import { PreClosureAuditModal } from './components/PreClosureAuditModal';
import {
  runPreClosureAudit,
  type AuditIssueItem,
  type PreClosureAuditReport,
} from './lib/preClosureAudit';
import {
  previewCompletionExportSummary,
  runSurveyCompletionDriveExport,
  type CompletionExportProgress,
} from './lib/driveCompletionExporter';
import {
  getDriveAuthState,
  getLocalDeviceDisplayName,
  restoreDriveSession,
  signInGoogleDrive,
  signOutGoogleDrive,
  subscribeDriveAuth,
} from './lib/driveAuth';
import {
  clearActiveDriveConflict,
  clearLocalProjectCache,
  computeProjectDriveStatus,
  downloadProjectFromDrive,
  enqueueOrUploadExportToDrive,
  flushPendingDriveSyncNow,
  formatClearLocalCacheSummary,
  getAutoSyncFieldEnabled,
  getClearLocalCacheEligibility,
  getDriveOfflineQueueCounts,
  getDriveSyncOverview,
  getWifiClientBlockedMessage,
  getWifiClientDrivePauseState,
  loadDriveLocalState,
  markProjectLocalEdit,
  markProjectPhotoAdded,
  refreshDriveCatalog,
  resolveConflictSaveAsSeparateCopy,
  setAutoSyncFieldEnabled,
  setWifiClientDrivePaused,
  subscribeDriveSyncOverview,
  uploadProjectToDrive,
} from './lib/driveSyncService';
import { getPruningPhotos } from './lib/photoAttachments';
import {
  getAutoUploadExportsEnabled,
  setAutoUploadExportsEnabled,
  setDriveActiveProjectContext,
  subscribeExportedArtifact,
} from './lib/driveExportBridge';
import type {
  DriveAuthState,
  DriveExportArtifact,
  DriveSyncOverviewState,
} from './lib/driveSyncTypes';
import {
  buildPdfQuickExportOptions,
  buildPhotoQuickExportOptions,
} from './lib/quickExportActions';
import type {
  AppSettings,
  ChatMessage,
  ClearanceRecord,
  CroquiAnnotation,
  ElevationSource,
  FenceRecord,
  FieldPhoto,
  GnssFixQuality,
  GnssTrack,
  HighwayOccupationRecord,
  KmlOverlayData,
  LiveTelemetry,
  ManualSketchRecord,
  NetworkSpan,
  PlacedCemigBlock,
  PointPhotoRef,
  PoleAiAnalysis,
  Project,
  ProjectCroquiSettings,
  ProjectRoadProfile,
  PruningRecord,
  SatelliteProvider,
  ServiceDropRecord,
  ServiceModality,
  SpecialProjectFlags,
  SurveyPoint,
  SurveyorProfile,
  TechnicalSectionRecord,
  TrackPoint,
  TransmissionCrossingRecord,
  VectorDrawingStroke,
} from './types/models';

type MainTab = 'MAP' | 'POINTS' | 'CROQUI' | 'AI' | 'ANGLES' | 'FIELD';

function triggerSafeMapInvalidate(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('havoc:map-invalidate'));
  }
}

export function App() {
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<MainTab>('MAP');
  const [fieldSubTab, setFieldSubTab] = useState<FieldSubTab>('WEATHER');
  const [selectedDropPointId, setSelectedDropPointId] = useState<string | null>(
    null,
  );
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  const [projects, setProjects] = useState<Project[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    id: 'default',
    activeProjectId: '',
    geminiApiKey: getEnvGeminiApiKey(),
    sunlightMode: false,
    contourIntervalM: 5,
    showContours: true,
    showHypsometry: true,
    baseLayer: 'SATELLITE',
    satelliteProvider: 'GOOGLE_HYBRID',
    voiceTtsEnabled: true,
    gpsEnabled: true,
  });
  const [servicesModalOpen, setServicesModalOpen] = useState(false);
  const [initialEditServiceId, setInitialEditServiceId] = useState<string | null>(null);
  const [localSyncOpen, setLocalSyncOpen] = useState(false);
  const [driveSyncOpen, setDriveSyncOpen] = useState(false);
  const [driveAuth, setDriveAuth] = useState<DriveAuthState>(() => getDriveAuthState());
  const [driveOverview, setDriveOverview] = useState<DriveSyncOverviewState>(() =>
    getDriveSyncOverview(),
  );
  const [driveAutoUploadExports, setDriveAutoUploadExports] = useState<boolean>(() =>
    getAutoUploadExportsEnabled(),
  );
  const [driveAutoSyncField, setDriveAutoSyncField] = useState<boolean>(() =>
    getAutoSyncFieldEnabled(),
  );
  const [pendingExportArtifact, setPendingExportArtifact] =
    useState<DriveExportArtifact | null>(null);
  const [sendingExportToDrive, setSendingExportToDrive] = useState(false);
  const [completionConfirmProject, setCompletionConfirmProject] =
    useState<Project | null>(null);
  const [completionPreviewLabels, setCompletionPreviewLabels] = useState<string[]>([]);
  const [completionProgress, setCompletionProgress] =
    useState<CompletionExportProgress | null>(null);
  const [auditReport, setAuditReport] = useState<PreClosureAuditReport | null>(null);
  const [auditMode, setAuditMode] = useState<'AUDIT_ONLY' | 'PRE_CLOSE'>('AUDIT_ONLY');
  const completionAbortRef = useRef<AbortController | null>(null);
  const prevOnlineRef = useRef(isOnline);
  const [quickExportMenu, setQuickExportMenu] = useState<'PDF' | 'PHOTOS' | null>(null);
  const [quickExportBusyLabel, setQuickExportBusyLabel] = useState('');
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState<ParsedVoiceCommand | null>(null);
  const [quickVoiceOpen, setQuickVoiceOpen] = useState(false);
  const [quickVoiceListening, setQuickVoiceListening] = useState(false);
  const [quickVoiceText, setQuickVoiceText] = useState('');
  const autoCityInFlightRef = useRef<Set<string>>(new Set());
  const [quickVoiceAnswer, setQuickVoiceAnswer] = useState('');
  const [pendingImportPkg, setPendingImportPkg] = useState<{
    inspected: InspectedHavocArchive;
    existingName: string;
  } | null>(null);
  const quickVoiceStopRef = useRef<(() => void) | null>(null);

  // Project-scoped entities
  const [points, setPoints] = useState<SurveyPoint[]>([]);
  const [spans, setSpans] = useState<NetworkSpan[]>([]);
  const [annotations, setAnnotations] = useState<CroquiAnnotation[]>([]);
  const [photos, setPhotos] = useState<FieldPhoto[]>([]);
  const [tracks, setTracks] = useState<GnssTrack[]>([]);
  const [prunings, setPrunings] = useState<PruningRecord[]>([]);
  const [serviceDrops, setServiceDrops] = useState<ServiceDropRecord[]>([]);
  const [clearances, setClearances] = useState<ClearanceRecord[]>([]);
  const [fences, setFences] = useState<FenceRecord[]>([]);
  const [manualSketches, setManualSketches] = useState<ManualSketchRecord[]>([]);
  const [vectorDrawings, setVectorDrawings] = useState<VectorDrawingStroke[]>([]);
  const [technicalSections, setTechnicalSections] = useState<TechnicalSectionRecord[]>([]);
  const [highwayOccupations, setHighwayOccupations] = useState<HighwayOccupationRecord[]>([]);
  const [transmissionCrossings, setTransmissionCrossings] = useState<TransmissionCrossingRecord[]>([]);
  const [cemigBlocks, setCemigBlocks] = useState<PlacedCemigBlock[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  // Geospatial layers
  const [dem, setDem] = useState<DemGrid | null>(null);
  const [mbtiles, setMbtiles] = useState<MbTilesArchive | null>(null);
  const [croquiSnapshot, setCroquiSnapshot] = useState<string>('');
  const [focusLatLng, setFocusLatLng] = useState<{
    lat: number;
    lng: number;
  } | null>(null);

  // Point Capture Modal & Quick Field Replication Flags
  const [captureModalOpen, setCaptureModalOpen] = useState(false);
  const [editingPoint, setEditingPoint] = useState<SurveyPoint | null>(null);
  const [repeatLastPoleContinuous, setRepeatLastPoleContinuous] = useState<boolean>(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('havoc_repeat_last_pole') === '1';
    } catch {
      return false;
    }
  });
  const [repeatLastSpanContinuous, setRepeatLastSpanContinuous] = useState<boolean>(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('havoc_repeat_last_span') === '1';
    } catch {
      return false;
    }
  });
  const toggleRepeatLastPoleContinuous = useCallback((next: boolean) => {
    setRepeatLastPoleContinuous(next);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('havoc_repeat_last_pole', next ? '1' : '0');
      }
    } catch {
      // ignore
    }
  }, []);
  const toggleRepeatLastSpanContinuous = useCallback((next: boolean) => {
    setRepeatLastSpanContinuous(next);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('havoc_repeat_last_span', next ? '1' : '0');
      }
    } catch {
      // ignore
    }
  }, []);
  const [captureLatLng, setCaptureLatLng] = useState<{
    lat: number;
    lng: number;
    elevation?: number;
    fixQuality?: GnssFixQuality;
    accuracyM?: number;
    elevationSource?: ElevationSource;
  } | null>(null);
  const [pendingPruningCoord, setPendingPruningCoord] =
    useState<CapturedCoordTarget | null>(null);
  const [pendingClearanceSeed, setPendingClearanceSeed] =
    useState<ClearanceDraftSeed | null>(null);

  // Live Telemetry & RTK/BLE isolada em store externa (evita re-render global a cada tick de GPS/Bússola)
  const initialTelemetryRef = useRef<LiveTelemetry>(getLiveTelemetry());

  const [rtkSimulatorOn, setRtkSimulatorOn] = useState(false);
  const [bleConn, setBleConn] = useState<BleNmeaConnection | null>(null);
  const [nmeaLog, setNmeaLog] = useState<string[]>([]);
  const nmeaLogRef = useRef<string[]>([]);
  const activeTabRef = useRef<MainTab>(activeTab);
  activeTabRef.current = activeTab;
  const pendingDriveOverviewRef = useRef<DriveSyncOverviewState | null>(null);
  const [isRecordingTrack, setIsRecordingTrack] = useState(false);
  const [activeTrackPoints, setActiveTrackPoints] = useState<TrackPoint[]>([]);
  const [toast, setToast] = useState('');

  const demRef = useRef<DemGrid | null>(null);
  demRef.current = dem;
  const hasAutoCenteredGpsRef = useRef(false);
  const hasCustomDemRef = useRef(false);

  // Sessão colaborativa elevada em App.tsx (Host com autoridade + loop delta ~300ms)
  const [syncRole, setSyncRole] = useState<'NONE' | 'HOST' | 'CLIENT'>('NONE');
  const [hostSession, setHostSession] = useState<LocalSyncHostSession | null>(null);
  const [hostSessionId, setHostSessionId] = useState<string>('');
  const [syncRevision, setSyncRevision] = useState<number>(1);
  const [clientConnection, setClientConnection] =
    useState<ActiveClientConnection | null>(null);
  const [syncStatusMessage, setSyncStatusMessage] = useState<string>('');
  const [completedServicePrompt, setCompletedServicePrompt] =
    useState<Project | null>(null);

  const syncRoleRef = useRef<'NONE' | 'HOST' | 'CLIENT'>('NONE');
  const hostSessionRef = useRef<LocalSyncHostSession | null>(null);
  const hostSessionIdRef = useRef<string>('');
  const syncRevisionRef = useRef<number>(1);
  const clientConnectionRef = useRef<ActiveClientConnection | null>(null);
  const activeProjectIdRef = useRef<string>('');
  const pointsCountRef = useRef<number>(0);
  pointsCountRef.current = points.length;
  const lastDeltaSeqRef = useRef<number>(0);
  const hostPackageSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const diskBackupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const autoReconnectInFlightRef = useRef<boolean>(false);

  syncRoleRef.current = syncRole;
  hostSessionRef.current = hostSession;
  hostSessionIdRef.current = hostSessionId;
  syncRevisionRef.current = syncRevision;
  clientConnectionRef.current = clientConnection;

  const activeProject = useMemo(
    () => projects.find((p) => p.id === settings.activeProjectId),
    [projects, settings.activeProjectId],
  );
  activeProjectIdRef.current = activeProject?.id ?? settings.activeProjectId ?? '';
  const gpsEnabled = settings.gpsEnabled !== false;
  const gpsEnabledRef = useRef<boolean>(gpsEnabled);
  gpsEnabledRef.current = gpsEnabled;

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string, durationMs = 3500) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      setToast('');
    }, durationMs);
  }, []);

  /**
   * Reset síncrono e total de todo estado ativo em memória antes de abrir ou criar qualquer serviço,
   * eliminando definitivamente pontos/vãos/desenhos fantasmas entre serviços.
   */
  const resetActiveServiceState = useCallback(() => {
    setPoints([]);
    setSpans([]);
    setAnnotations([]);
    setPhotos([]);
    setTracks([]);
    setActiveTrackPoints([]);
    setPrunings([]);
    setServiceDrops([]);
    setClearances([]);
    setFences([]);
    setManualSketches([]);
    setVectorDrawings([]);
    setTechnicalSections([]);
    setHighwayOccupations([]);
    setTransmissionCrossings([]);
    setCemigBlocks([]);
    setChatMessages([]);
    setCroquiSnapshot('');
    setEditingPoint(null);
    setCaptureLatLng(null);
    setCaptureModalOpen(false);
    setVoiceDraft(null);
    setPendingPruningCoord(null);
    setPendingClearanceSeed(null);
    setFocusLatLng(null);
    hasAutoCenteredGpsRef.current = false;
  }, []);

  const loadProjectData = useCallback(
    async (projectId: string) => {
      resetActiveServiceState();
      const data = await loadIsolatedProjectData(projectId);
      setPoints(data.points);
      setSpans(data.spans);
      setAnnotations(data.annotations);
      setPhotos(data.photos);
      setTracks(data.tracks);
      setPrunings(data.prunings);
      setServiceDrops(data.serviceDrops);
      setClearances(data.clearances);
      setFences(data.fences);
      setManualSketches(data.manualSketches ?? []);
      setVectorDrawings(data.vectorDrawings ?? []);
      setTechnicalSections(data.technicalSections ?? []);
      setHighwayOccupations(data.highwayOccupations ?? []);
      setTransmissionCrossings(data.transmissionCrossings ?? []);
      setCemigBlocks(data.cemigBlocks ?? []);
      setChatMessages(data.chatMessages);

      const proj = await db.projects.get(projectId);
      if (proj) {
        persistIsolatedServiceSnapshot(proj, data);
      }
      return data;
    },
    [resetActiveServiceState],
  );

  // Boot offline-first DB sem criação automática de serviço de teste (Empty State limpo)
  useEffect(() => {
    let cancelled = false;
    const bootRoutine = async () => {
      const existingSettings = await db.settings.get('default');
      const envKey = getEnvGeminiApiKey();
      const byokKey = loadGeminiByokConfig('').apiKey;
      const hydratedSettings: AppSettings = existingSettings
        ? {
            ...existingSettings,
            geminiApiKey:
              byokKey ||
              (existingSettings.geminiApiKey?.trim()
                ? existingSettings.geminiApiKey
                : envKey),
            satelliteProvider: existingSettings.satelliteProvider ?? 'GOOGLE_HYBRID',
          }
        : {
            id: 'default',
            activeProjectId: '',
            geminiApiKey: byokKey || envKey,
            sunlightMode: false,
            contourIntervalM: 5,
            showContours: false,
            showHypsometry: false,
            baseLayer: 'SATELLITE',
            satelliteProvider: 'GOOGLE_HYBRID',
            voiceTtsEnabled: true,
          };
      await db.settings.put(hydratedSettings);
      await migrateOrphanRecordsToDefaultService();
      const allProjects = await db.projects.toArray();
      if (cancelled) return;
      setProjects(allProjects);
      setSettings(hydratedSettings);

      const proj =
        allProjects.find((p) => p.id === hydratedSettings.activeProjectId) ??
        allProjects[0];
      if (proj) {
        const localDem = createSyntheticMgDem(proj.centerLat, proj.centerLng);
        setDem(localDem);
        await loadProjectData(proj.id);
      } else {
        setDem(createSyntheticMgDem(-19.9227, -43.9451));
      }
    };

    const timeoutGuard = new Promise<'TIMEOUT'>((resolve) => {
      setTimeout(() => resolve('TIMEOUT'), 2000);
    });

    (async () => {
      try {
        const outcome = await Promise.race([
          bootRoutine().then(() => 'OK' as const),
          timeoutGuard,
        ]);
        if (outcome === 'TIMEOUT' && !cancelled) {
          console.warn('[Havoc] Boot excedeu 2000ms — liberando tela inicial.');
        }
      } catch (err) {
        console.error('[Havoc] Erro no boot:', err);
      } finally {
        if (!cancelled) {
          setReady(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loadProjectData]);

  // Google Drive offline-first subscriptions & silent session restore
  useEffect(() => {
    const unsubAuth = subscribeDriveAuth(setDriveAuth);
    const unsubOverview = subscribeDriveSyncOverview((next) => {
      if (isAppInteracting()) {
        pendingDriveOverviewRef.current = next;
        runOrDeferAfterInteraction('drive-overview-ui', () => {
          if (pendingDriveOverviewRef.current) {
            const latest = pendingDriveOverviewRef.current;
            pendingDriveOverviewRef.current = null;
            setDriveOverview(latest);
          }
        });
        return;
      }
      pendingDriveOverviewRef.current = null;
      setDriveOverview(next);
    });
    const unsubExport = subscribeExportedArtifact((artifact) => {
      if (getWifiClientDrivePauseState().paused) {
        showToast(getWifiClientBlockedMessage());
        return;
      }
      if (getAutoUploadExportsEnabled()) {
        void enqueueOrUploadExportToDrive(artifact).then((res) => {
          showToast(
            res === 'UPLOADED'
              ? `"${artifact.filename}" enviado automaticamente para o Drive!`
              : `"${artifact.filename}" salvo na fila Pendente de envio.`,
          );
        });
      } else {
        setPendingExportArtifact(artifact);
      }
    });
    void loadDriveLocalState();
    void restoreDriveSession().then((st) => {
      if (st.signedIn && !st.tokenExpired && typeof navigator !== 'undefined' && navigator.onLine !== false) {
        void refreshDriveCatalog();
      }
    });
    return () => {
      unsubAuth();
      unsubOverview();
      unsubExport();
    };
  }, []);

  // Keep active project context in sync for direct export -> Drive uploads
  useEffect(() => {
    if (activeProject?.id) {
      setDriveActiveProjectContext(activeProject.id, activeProject.name);
    }
  }, [activeProject?.id, activeProject?.name]);

  // Auto-flush offline queue when internet returns
  useEffect(() => {
    const wasOnline = prevOnlineRef.current;
    prevOnlineRef.current = isOnline;
    if (!wasOnline && isOnline) {
      const auth = getDriveAuthState();
      if (auth.signedIn && !auth.tokenExpired && !getWifiClientDrivePauseState().paused) {
        void flushPendingDriveSyncNow();
      }
    }
  }, [isOnline]);

  // Global modal focusin guard: smooth-scroll active input into center above virtual keyboard
  useEffect(() => {
    let focusTimer: ReturnType<typeof setTimeout> | null = null;
    const onFocusIn = (ev: FocusEvent) => {
      const target = ev.target as HTMLElement | null;
      if (!target || !target.matches('input, textarea')) return;
      if (!target.closest('[data-havoc-modal="true"]')) return;
      if (focusTimer) clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        try {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch {
          // ignore unsupported smooth scroll options on older WebViews
        }
      }, 150);
    };
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      if (focusTimer) clearTimeout(focusTimer);
    };
  }, []);

  // Online / Offline listener
  useEffect(() => {
    const onUp = () => setIsOnline(true);
    const onDown = () => setIsOnline(false);
    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    return () => {
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
    };
  }, []);

  // Compass sensor listener
  useEffect(() => {
    let lastHeadingTs = 0;
    const onOrientation = (ev: DeviceOrientationEvent) => {
      const now = Date.now();
      if (isAppInteracting() || now - lastHeadingTs < 1000) return;
      const evAny = ev as DeviceOrientationEvent & {
        webkitCompassHeading?: number;
      };
      const heading =
        typeof evAny.webkitCompassHeading === 'number'
          ? evAny.webkitCompassHeading
          : typeof ev.alpha === 'number'
            ? (360 - ev.alpha) % 360
            : null;
      if (heading !== null && Number.isFinite(heading)) {
        lastHeadingTs = now;
        setLiveTelemetry((prev) => ({
          ...prev,
          headingDeg: Number(heading.toFixed(1)),
        }));
      }
    };
    window.addEventListener('deviceorientation', onOrientation);
    return () => window.removeEventListener('deviceorientation', onOrientation);
  }, []);

  const lastGpsUiUpdateRef = useRef<number>(0);

  const applyDeviceGpsSample = useCallback((sample: GpsFixSample, forceImmediate = false) => {
    if (!gpsEnabledRef.current && !forceImmediate) {
      return;
    }
    const now = Date.now();
    if (
      !forceImmediate &&
      hasAutoCenteredGpsRef.current &&
      (isAppInteracting() || now - lastGpsUiUpdateRef.current < 1000)
    ) {
      return;
    }
    lastGpsUiUpdateRef.current = now;

    const { lat, lng, altitude, accuracy, heading, speed } = sample;
    const utm = latLngToUtm(lat, lng);

    let activeDem = demRef.current;
    if (!hasCustomDemRef.current && !hasAutoCenteredGpsRef.current) {
      activeDem = createSyntheticMgDem(lat, lng);
      setDem(activeDem);
    }

    const demZ = sampleElevation(activeDem, lat, lng);
    const elev = demZ ?? (altitude !== null ? altitude : 850);

    setLiveTelemetry((prev) => ({
      ...prev,
      lat,
      lng,
      easting: utm.easting,
      northing: utm.northing,
      utmZone: utm.zone,
      utmHemisphere: utm.hemisphere,
      elevation: Number(elev.toFixed(2)),
      elevationSource: demZ !== null ? 'MDE' : 'GNSS',
      accuracyM: Number((accuracy || 5).toFixed(2)),
      fixQuality: 'GNSS',
      satellites: accuracy <= 6 ? 14 : accuracy <= 15 ? 9 : 5,
      headingDeg:
        heading !== null && !Number.isNaN(heading) ? heading : prev.headingDeg,
      speedKmh:
        speed !== null && !Number.isNaN(speed)
          ? Number((speed * 3.6).toFixed(1))
          : 0,
      sourceLabel: 'GPS Celular',
      updatedAt: new Date().toISOString(),
    }));

    if (!hasAutoCenteredGpsRef.current) {
      hasAutoCenteredGpsRef.current = true;
      const pid = activeProjectIdRef.current;
      if (!loadMapViewport(pid) && pointsCountRef.current === 0) {
        setFocusLatLng({ lat, lng });
      }
    }
  }, []);

  // Internal Geolocation watcher (Capacitor native + Web fallback when RTK simulator, BLE & Office Mode are off)
  useEffect(() => {
    if (!gpsEnabled || rtkSimulatorOn || bleConn) return;
    let stopFn: (() => void) | null = null;
    let cancelled = false;

    void startGpsWatch(
      (sample) => {
        if (!cancelled && gpsEnabledRef.current) applyDeviceGpsSample(sample);
      },
      (errMsg) => {
        if (!cancelled) showToast(errMsg);
      },
    ).then((stop) => {
      if (cancelled) stop();
      else stopFn = stop;
    });

    return () => {
      cancelled = true;
      stopFn?.();
    };
  }, [gpsEnabled, rtkSimulatorOn, bleConn, applyDeviceGpsSample]);

  const handleLocateGps = useCallback(async () => {
    if (!gpsEnabledRef.current) {
      showToast(
        'GPS INATIVO (Modo Escritório). Clique em "GPS: INATIVO" no topo para reativar.',
      );
      return;
    }
    if (rtkSimulatorOn) {
      setRtkSimulatorOn(false);
    }
    showToast('Buscando sua posição GPS...');
    try {
      const sample = await fetchSingleGpsPosition();
      hasAutoCenteredGpsRef.current = false;
      applyDeviceGpsSample(sample, true);
      setFocusLatLng({ lat: sample.lat, lng: sample.lng });
      showToast(`GPS atualizado (±${sample.accuracy.toFixed(1)}m)!`);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Não foi possível obter a localização GPS.',
      );
    }
  }, [rtkSimulatorOn, applyDeviceGpsSample]);

  // Sync buffered NMEA log only when user opens FIELD tab (avoids root re-renders on Croqui/Map)
  useEffect(() => {
    if (activeTab === 'FIELD') {
      setNmeaLog(nmeaLogRef.current);
    }
  }, [activeTab]);

  // Process incoming NMEA line
  const handleNmeaSentence = useCallback((sentence: string) => {
    const nextLog = [sentence, ...nmeaLogRef.current].slice(0, 30);
    nmeaLogRef.current = nextLog;
    if (activeTabRef.current === 'FIELD') {
      setNmeaLog(nextLog);
    }
    const parsed = parseNmeaSentence(sentence);
    if (!parsed || !parsed.validChecksum) return;

    setLiveTelemetry((prev) => {
      const lat = parsed.lat ?? prev.lat;
      const lng = parsed.lng ?? prev.lng;
      const utm = latLngToUtm(lat, lng);
      const demZ = sampleElevation(demRef.current, lat, lng);
      const fixQuality = parsed.fixQuality ?? prev.fixQuality;
      const elevation =
        fixQuality === 'RTK_FIXED' && parsed.altitudeM !== undefined
          ? parsed.altitudeM
          : demZ ?? parsed.altitudeM ?? prev.elevation;
      const elevationSource =
        fixQuality === 'RTK_FIXED' && parsed.altitudeM !== undefined
          ? 'RTK'
          : demZ !== null
            ? 'MDE'
            : 'GNSS';

      return {
        ...prev,
        lat,
        lng,
        easting: utm.easting,
        northing: utm.northing,
        utmZone: utm.zone,
        utmHemisphere: utm.hemisphere,
        elevation: Number(elevation.toFixed(2)),
        elevationSource,
        accuracyM: parsed.accuracyM ?? prev.accuracyM,
        fixQuality,
        satellites: parsed.satellites ?? prev.satellites,
        hdop: parsed.hdop ?? prev.hdop,
        headingDeg: parsed.headingDeg ?? prev.headingDeg,
        speedKmh: parsed.speedKmh ?? prev.speedKmh,
        updatedAt: new Date().toISOString(),
      };
    });
  }, []);

  // RTK Simulator tick
  useEffect(() => {
    if (!gpsEnabled || !rtkSimulatorOn || bleConn) return;
    let step = 0;
    const id = setInterval(() => {
      step += 1;
      const baseLat = activeProject?.centerLat ?? -19.9227;
      const baseLng = activeProject?.centerLng ?? -43.9451;
      const lat = baseLat + Math.sin(step * 0.25) * 0.00018;
      const lng = baseLng + Math.cos(step * 0.25) * 0.00018;
      const z = sampleElevation(demRef.current, lat, lng) ?? 873.5;
      const gga = buildSimulatedGgaSentence(lat, lng, z, true);
      handleNmeaSentence(gga);
    }, 2500);
    return () => clearInterval(id);
  }, [gpsEnabled, rtkSimulatorOn, bleConn, activeProject, handleNmeaSentence]);

  // Append active track point when recording (via external subscription, zero App re-render)
  useEffect(() => {
    if (!isRecordingTrack) return;
    return subscribeTelemetry((t) => {
      setActiveTrackPoints((prev) => {
        const last = prev[prev.length - 1];
        if (
          last &&
          haversineDistanceM(last, { lat: t.lat, lng: t.lng }) < 1.5
        ) {
          return prev;
        }
        return [
          ...prev,
          {
            lat: t.lat,
            lng: t.lng,
            elevation: t.elevation,
            accuracyM: t.accuracyM,
            timestamp: new Date().toISOString(),
          },
        ];
      });
    });
  }, [isRecordingTrack]);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    let nextSettings: AppSettings | null = null;
    setSettings((prev) => {
      nextSettings = { ...prev, ...patch };
      return nextSettings;
    });
    if (nextSettings) {
      await db.settings.put(nextSettings);
    }
  }, []);

  const scheduleDiskBackup = useCallback((projectId: string) => {
    if (!projectId) return;
    if (diskBackupTimerRef.current) {
      clearTimeout(diskBackupTimerRef.current);
    }
    diskBackupTimerRef.current = setTimeout(() => {
      if (isAppInteracting()) {
        scheduleDiskBackup(projectId);
        return;
      }
      void saveFullServiceSnapshotToDisk(projectId);
    }, 1200);
  }, []);

  const scheduleHostPackageRefresh = useCallback((projectId: string) => {
    if (syncRoleRef.current !== 'HOST' || !hostSessionRef.current) return;
    if (hostPackageSyncTimerRef.current) {
      clearTimeout(hostPackageSyncTimerRef.current);
    }
    hostPackageSyncTimerRef.current = setTimeout(() => {
      const sess = hostSessionRef.current;
      if (syncRoleRef.current !== 'HOST' || !sess) return;
      if (isAppInteracting()) {
        scheduleHostPackageRefresh(projectId);
        return;
      }
      void updateLocalSyncHostPackage(sess, projectId, {
        hostSessionId: hostSessionIdRef.current,
        activeServiceId: projectId,
        revision: syncRevisionRef.current,
      });
    }, 350);
  }, []);

  const emitLocalDelta = useCallback(
    (type: SyncDeltaType, payload: unknown, serviceIdOverride?: string) => {
      const role = syncRoleRef.current;
      const targetServiceId = serviceIdOverride || activeProjectIdRef.current;
      if (!targetServiceId) return;

      // Garante cópia de segurança redundante imediata em disco a cada alteração
      scheduleDiskBackup(targetServiceId);
      // Agenda sincronização offline-first com Google Drive (debounce 4s / fila offline)
      void markProjectLocalEdit(targetServiceId).catch(() => {});

      if (role === 'NONE') return;

      const delta: SyncDeltaEvent = {
        senderId: getLocalDeviceSenderId(),
        header: {
          hostSessionId: hostSessionIdRef.current,
          activeServiceId: targetServiceId,
          revision: syncRevisionRef.current,
        },
        type,
        timestampMs: Date.now(),
        payload,
      };

      if (role === 'HOST' && hostSessionRef.current) {
        void publishHostDelta(hostSessionRef.current, delta).catch(() => {});
        scheduleHostPackageRefresh(targetServiceId);
      } else if (role === 'CLIENT' && clientConnectionRef.current) {
        void pushSyncDeltaToHost(
          clientConnectionRef.current.hostUrl,
          clientConnectionRef.current.roomCode,
          delta,
        ).catch(() => {
          enqueueOutboxDelta(delta);
        });
      }
    },
    [scheduleDiskBackup, scheduleHostPackageRefresh],
  );

  const broadcastHostServiceChanged = useCallback(async (project: Project) => {
    if (syncRoleRef.current !== 'HOST' || !hostSessionRef.current) return;
    const nextRevision = syncRevisionRef.current + 1;
    syncRevisionRef.current = nextRevision;
    setSyncRevision(nextRevision);

    const hostMeta = await db.driveSyncMeta.get(project.id).catch(() => undefined);
    const header = {
      hostSessionId: hostSessionIdRef.current,
      activeServiceId: project.id,
      revision: nextRevision,
      hostDeviceName: getLocalDeviceDisplayName(),
      ...(project.driveFolderId || hostMeta?.driveFolderId
        ? { driveFolderId: project.driveFolderId ?? hostMeta?.driveFolderId }
        : {}),
      ...(hostMeta?.driveFolderName ? { driveFolderName: hostMeta.driveFolderName } : {}),
    };

    try {
      const { pkg } = await exportLightweightSyncPackage(project.id, header);
      await updateLocalSyncHostPackage(hostSessionRef.current, project.id, header);
      const delta: SyncDeltaEvent = {
        senderId: getLocalDeviceSenderId(),
        header,
        type: 'FORCE_LOAD_HOST_SERVICE',
        timestampMs: Date.now(),
        payload: pkg,
      };
      await publishHostDelta(hostSessionRef.current, delta);
      setSyncStatusMessage(
        `Host definiu serviço ativo "${project.name}" (rev ${nextRevision}).`,
      );
    } catch {
      // ignore non-fatal broadcast issue
    }
  }, []);

  const applyIncomingDelta = useCallback(
    async (delta: SyncDeltaEvent) => {
      if (!delta || delta.senderId === getLocalDeviceSenderId()) return;
      const role = syncRoleRef.current;
      if (role === 'NONE') return;

      const validation = validateIncomingSyncHeader(
        delta.header,
        {
          role: role === 'HOST' ? 'HOST' : 'CLIENT',
          hostSessionId: hostSessionIdRef.current,
          activeServiceId: activeProjectIdRef.current,
          revision: syncRevisionRef.current,
        },
        delta.type,
      );

      if (!validation.accept) {
        return;
      }

      if (
        delta.type === 'FORCE_LOAD_HOST_SERVICE' ||
        delta.type === 'HOST_ACTIVE_SERVICE_CHANGED'
      ) {
        const incomingPkg = delta.payload as HavocProjectPackage | undefined;
        if (!incomingPkg?.project?.id) return;
        // Salva primeiro na pasta local do Cliente o serviço que estava aberto antes de trocar
        if (activeProjectIdRef.current) {
          await saveFullServiceSnapshotToDisk(activeProjectIdRef.current);
        }
        resetActiveServiceState();
        const hostDisplayName =
          incomingPkg.syncHeader?.hostDeviceName ||
          incomingPkg.project.sharedWithHostName ||
          incomingPkg.project.originDeviceName ||
          'Host';
        setWifiClientDrivePaused(true, hostDisplayName);
        const switchedId = await upsertServiceFromHostPackage(incomingPkg, {
          hostDeviceName: hostDisplayName,
        });
        await loadDriveLocalState();
        syncRevisionRef.current = delta.header.revision;
        setSyncRevision(delta.header.revision);
        activeProjectIdRef.current = switchedId;
        const all = await db.projects.toArray();
        setProjects(all);
        await updateSettings({ activeProjectId: switchedId });
        setDem(
          createSyntheticMgDem(
            incomingPkg.project.centerLat,
            incomingPkg.project.centerLng,
          ),
        );
        setFocusLatLng({
          lat: incomingPkg.project.centerLat,
          lng: incomingPkg.project.centerLng,
        });
        await loadProjectData(switchedId);
        triggerSafeMapInvalidate();
        void saveFullServiceSnapshotToDisk(switchedId);
        setSyncStatusMessage(
          `Host abriu o serviço "${incomingPkg.project.name}" (rev ${delta.header.revision}).`,
        );
        showToast(`Host abriu o serviço: "${incomingPkg.project.name}"`);
        return;
      }

      if (delta.type === 'POINT_UPSERT') {
        const pt = delta.payload as SurveyPoint | undefined;
        if (!pt?.id || pt.projectId !== activeProjectIdRef.current) return;
        setPoints((prev) => mergeEntityUpsertByTimestamp(prev, pt).next);
        void db.points.put(pt);
        const conn = clientConnectionRef.current;
        const activeBaseUrl =
          role === 'CLIENT' && conn
            ? conn.hostUrl
            : role === 'HOST' && hostSessionRef.current
              ? hostSessionRef.current.baseUrl
              : '';
        const activeRoomCode =
          role === 'CLIENT' && conn
            ? conn.roomCode
            : role === 'HOST' && hostSessionRef.current
              ? hostSessionRef.current.roomCode
              : '';
        if (activeBaseUrl && Array.isArray(pt.photos) && pt.photos.length > 0) {
          void globalPhotoSyncQueue.enqueueMissingFromList(
            pt.photos.map((pref) => ({
              kind: 'POINT' as const,
              pointId: pt.id,
              projectId: pt.projectId,
              photoId: pref.id,
              fileName: pref.fileName,
              relativePath: pref.relativePath,
            })),
            activeBaseUrl,
            activeRoomCode,
          );
        }
        scheduleDiskBackup(activeProjectIdRef.current);
        if (role === 'HOST') {
          scheduleHostPackageRefresh(activeProjectIdRef.current);
        }
        return;
      }

      if (delta.type === 'POINT_DELETE') {
        const { pointId } = (delta.payload ?? {}) as { pointId?: string };
        if (!pointId) return;
        setPoints((prev) => removeEntityById(prev, pointId));
        void db.points.delete(pointId);
        scheduleDiskBackup(activeProjectIdRef.current);
        if (role === 'HOST') {
          scheduleHostPackageRefresh(activeProjectIdRef.current);
        }
        return;
      }

      if (delta.type === 'CANVAS_UPDATE') {
        const cu = delta.payload as CanvasUpdatePayload | undefined;
        if (!cu || !cu.entity) return;

        if (cu.entity === 'span') {
          if (cu.op === 'delete' && cu.id) {
            setSpans((prev) => removeEntityById(prev, cu.id!));
            void db.spans.delete(cu.id);
          } else if (cu.op === 'upsert' && cu.item) {
            const sp = cu.item as NetworkSpan;
            if (sp.projectId === activeProjectIdRef.current) {
              setSpans((prev) => mergeEntityUpsertByTimestamp(prev, sp).next);
              void db.spans.put(sp);
            }
          }
        } else if (cu.entity === 'vectorDrawing') {
          if (cu.op === 'delete' && cu.id) {
            setVectorDrawings((prev) => removeEntityById(prev, cu.id!));
            void db.vectorDrawings.delete(cu.id);
          } else if (cu.op === 'upsert' && cu.item) {
            const vd = cu.item as VectorDrawingStroke;
            if (vd.projectId === activeProjectIdRef.current) {
              setVectorDrawings((prev) => mergeEntityUpsertByTimestamp(prev, vd).next);
              void db.vectorDrawings.put(vd);
            }
          }
        } else if (cu.entity === 'fence') {
          if (cu.op === 'delete' && cu.id) {
            setFences((prev) => removeEntityById(prev, cu.id!));
            void db.fences.delete(cu.id);
          } else if (cu.op === 'upsert' && cu.item) {
            const fn = cu.item as FenceRecord;
            if (fn.projectId === activeProjectIdRef.current) {
              setFences((prev) => mergeEntityUpsertByTimestamp(prev, fn).next);
              void db.fences.put(fn);
            }
          }
        } else if (cu.entity === 'annotation') {
          if (cu.op === 'delete' && cu.id) {
            setAnnotations((prev) => removeEntityById(prev, cu.id!));
            void db.croquiAnnotations.delete(cu.id);
          } else if (cu.op === 'upsert' && cu.item) {
            const ann = cu.item as CroquiAnnotation;
            if (ann.projectId === activeProjectIdRef.current) {
              setAnnotations((prev) => mergeEntityUpsertByTimestamp(prev, ann).next);
              void db.croquiAnnotations.put(ann);
            }
          }
        } else if (cu.entity === 'cemigBlock') {
          if (cu.op === 'delete' && cu.id) {
            setCemigBlocks((prev) => removeEntityById(prev, cu.id!));
            void db.cemigBlocks.delete(cu.id);
          } else if (cu.op === 'upsert' && cu.item) {
            const blk = cu.item as PlacedCemigBlock;
            if (blk.projectId === activeProjectIdRef.current) {
              setCemigBlocks((prev) => mergeEntityUpsertByTimestamp(prev, blk).next);
              void db.cemigBlocks.put(blk);
            }
          }
        } else if (cu.entity === 'pruning') {
          if (cu.op === 'delete' && cu.id) {
            setPrunings((prev) => removeEntityById(prev, cu.id!));
            void db.prunings.delete(cu.id);
          } else if (cu.op === 'upsert' && cu.item) {
            const incomingPd = cu.item as PruningRecord;
            const currentPid = activeProjectIdRef.current;
            if (incomingPd.projectId === currentPid) {
              const existingPd = await db.prunings.get(incomingPd.id);
              const mergedPd = preserveLocalPruningMedia(
                existingPd,
                incomingPd,
                currentPid,
              );
              await db.prunings.put(mergedPd);
              setPrunings((prev) => mergeEntityUpsertByTimestamp(prev, mergedPd).next);
              const conn = clientConnectionRef.current;
              const activeBaseUrl =
                role === 'CLIENT' && conn
                  ? conn.hostUrl
                  : role === 'HOST' && hostSessionRef.current
                    ? hostSessionRef.current.baseUrl
                    : '';
              const activeRoomCode =
                role === 'CLIENT' && conn
                  ? conn.roomCode
                  : role === 'HOST' && hostSessionRef.current
                    ? hostSessionRef.current.roomCode
                    : '';
              if (activeBaseUrl) {
                const pdDescriptors = collectPruningSyncPhotoDescriptors(
                  currentPid,
                  [mergedPd],
                );
                if (pdDescriptors.length > 0) {
                  void globalPhotoSyncQueue.enqueueMissingFromList(
                    pdDescriptors.map((d) => ({
                      kind: 'PRUNING' as const,
                      pointId: '',
                      pruningId: d.pruningId,
                      projectId: d.projectId,
                      photoId: d.photoId,
                      fileName: d.fileName,
                      relativePath: d.relativePath,
                    })),
                    activeBaseUrl,
                    activeRoomCode,
                  );
                }
              }
            }
          }
        }

        scheduleDiskBackup(activeProjectIdRef.current);
        if (role === 'HOST') {
          scheduleHostPackageRefresh(activeProjectIdRef.current);
        }
      }
    },
    [
      loadProjectData,
      resetActiveServiceState,
      scheduleDiskBackup,
      scheduleHostPackageRefresh,
      showToast,
      updateSettings,
    ],
  );

  // Listeners em tempo real quando HOST ativo (permanece ativo mesmo com modal fechado)
  useEffect(() => {
    if (syncRole !== 'HOST' || !hostSession) return;
    let deltaHandle: { remove: () => Promise<void> } | null = null;
    let pkgHandle: { remove: () => Promise<void> } | null = null;
    let sigHandle: { remove: () => Promise<void> } | null = null;
    let mediaHandle: { remove: () => Promise<void> } | null = null;

    let photoRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    let pruningRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    globalPhotoSyncQueue.setOnPhotoSynced((_photoId, _pointId, kind) => {
      const pid = activeProjectIdRef.current;
      if (!pid) return;
      if (kind === 'PRUNING') {
        if (pruningRefreshTimer) clearTimeout(pruningRefreshTimer);
        pruningRefreshTimer = setTimeout(() => {
          pruningRefreshTimer = null;
          void db.prunings
            .where('projectId')
            .equals(pid)
            .toArray()
            .then((pds) => setPrunings(pds.filter((x) => x.projectId === pid)))
            .catch(() => {});
        }, 300);
      } else {
        if (photoRefreshTimer) clearTimeout(photoRefreshTimer);
        photoRefreshTimer = setTimeout(() => {
          photoRefreshTimer = null;
          void db.photos
            .where('projectId')
            .equals(pid)
            .toArray()
            .then((phs) => setPhotos(phs.filter((x) => x.projectId === pid)))
            .catch(() => {});
        }, 300);
      }
    });

    const dSub = subscribeHostIncomingDelta(hostSession, (delta) => {
      void applyIncomingDelta(delta);
    });
    if (dSub) {
      void dSub.then((h) => {
        deltaHandle = h;
      });
    }

    const pSub = subscribeHostIncomingSync(async (json) => {
      try {
        const pkg = parseHavocPackageText(json);
        const currentServiceId = activeProjectIdRef.current;
        if (!currentServiceId || pkg.project.id !== currentServiceId) {
          return;
        }
        const validation = validateIncomingSyncHeader(
          pkg.syncHeader ?? {
            hostSessionId: hostSessionIdRef.current,
            activeServiceId: pkg.project.id,
            revision: syncRevisionRef.current,
          },
          {
            role: 'HOST',
            hostSessionId: hostSessionIdRef.current,
            activeServiceId: currentServiceId,
            revision: syncRevisionRef.current,
          },
          'FULL_PACKAGE_PUSH',
        );
        if (!validation.accept) return;

        const res = await mergeHavocPackage(currentServiceId, pkg, {
          strictServiceId: true,
        });
        const missingPointItems = pkg.data.photos
          .filter((ph) => !ph.dataUrl)
          .map((ph) => ({
            kind: 'POINT' as const,
            pointId: ph.pointId,
            projectId: currentServiceId,
            photoId: ph.id,
            fileName: ph.fileName,
            relativePath: ph.relativePath,
          }));
        const missingPruningItems = collectPruningSyncPhotoDescriptors(
          currentServiceId,
          pkg.data.prunings,
        ).map((pdPh) => ({
          kind: 'PRUNING' as const,
          pointId: '',
          pruningId: pdPh.pruningId,
          projectId: pdPh.projectId,
          photoId: pdPh.photoId,
          fileName: pdPh.fileName,
          relativePath: pdPh.relativePath,
        }));
        const allMissing = [...missingPointItems, ...missingPruningItems];
        if (allMissing.length > 0) {
          void globalPhotoSyncQueue.enqueueMissingFromList(
            allMissing,
            hostSession.baseUrl,
            hostSession.roomCode,
          );
        }
        await updateLocalSyncHostPackage(hostSession, currentServiceId, {
          hostSessionId: hostSessionIdRef.current,
          activeServiceId: currentServiceId,
          revision: syncRevisionRef.current,
        });
        await loadProjectData(currentServiceId);
        setSyncStatusMessage(
          `Sync Wi-Fi: +${res.addedPoints} pts, ${res.updatedPoints} atualizados.`,
        );
      } catch {
        // Ignore invalid or cross-service push
      }
    });
    if (pSub) {
      void pSub.then((h) => {
        pkgHandle = h;
      });
    }

    const sSub = subscribeHostPhotoSignals((signal) => {
      void globalPhotoSyncQueue.enqueueSignal(
        signal,
        hostSession.baseUrl,
        hostSession.roomCode,
      );
    });
    if (sSub) {
      void sSub.then((h) => {
        sigHandle = h;
      });
    }

    const mSub = subscribeHostMediaReceived((info) => {
      const pid = activeProjectIdRef.current;
      if (pid && info.serviceId === pid) {
        void (async () => {
          try {
            const phs = await db.photos.where('projectId').equals(pid).toArray();
            const matched = phs.find(
              (p) =>
                p.fileName === info.fileName ||
                p.relativePath === info.relativePath,
            );
            if (matched && Capacitor.isNativePlatform()) {
              let localUri = matched.localFileUri;
              try {
                const stat = await Filesystem.stat({
                  path: info.relativePath,
                  directory: Directory.Data,
                });
                if (stat.uri) localUri = stat.uri;
              } catch {
                // fallback
              }
              if (localUri) {
                const preview = Capacitor.convertFileSrc(localUri);
                await db.photos.put({
                  ...matched,
                  localFileUri: localUri,
                  relativePath: info.relativePath,
                  fileName: info.fileName,
                  thumbnailDataUrl: matched.thumbnailDataUrl || preview,
                });
                const fresh = await db.photos
                  .where('projectId')
                  .equals(pid)
                  .toArray();
                setPhotos(fresh.filter((x) => x.projectId === pid));
              }
            }
          } catch {
            // ignore background sync refresh error
          }
        })();
        scheduleDiskBackup(pid);
        scheduleHostPackageRefresh(pid);
      }
    });
    if (mSub) {
      void mSub.then((h) => {
        mediaHandle = h;
      });
    }

    return () => {
      if (photoRefreshTimer) clearTimeout(photoRefreshTimer);
      if (pruningRefreshTimer) clearTimeout(pruningRefreshTimer);
      void deltaHandle?.remove();
      void pkgHandle?.remove();
      void sigHandle?.remove();
      void mediaHandle?.remove();
      globalPhotoSyncQueue.setOnPhotoSynced(undefined);
    };
  }, [syncRole, hostSession, applyIncomingDelta, loadProjectData, scheduleDiskBackup, scheduleHostPackageRefresh]);

  // Loop de tempo real (1000ms) quando CLIENTE conectado
  useEffect(() => {
    if (syncRole !== 'CLIENT' || !clientConnection) return;

    let photoRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    let pruningRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    globalPhotoSyncQueue.setOnPhotoSynced((_photoId, _pointId, kind) => {
      const pid = activeProjectIdRef.current;
      if (!pid) return;
      if (kind === 'PRUNING') {
        if (pruningRefreshTimer) clearTimeout(pruningRefreshTimer);
        pruningRefreshTimer = setTimeout(() => {
          pruningRefreshTimer = null;
          void db.prunings
            .where('projectId')
            .equals(pid)
            .toArray()
            .then((pds) => setPrunings(pds.filter((x) => x.projectId === pid)))
            .catch(() => {});
        }, 300);
      } else {
        if (photoRefreshTimer) clearTimeout(photoRefreshTimer);
        photoRefreshTimer = setTimeout(() => {
          photoRefreshTimer = null;
          void db.photos
            .where('projectId')
            .equals(pid)
            .toArray()
            .then((phs) => setPhotos(phs.filter((x) => x.projectId === pid)))
            .catch(() => {});
        }, 300);
      }
    });

    let inFlight = false;
    let consecutiveFailures = 0;
    const MAX_CONSECUTIVE_FAILURES = 15;
    const timer = setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetchSyncDeltasFromHost(
          clientConnection.hostUrl,
          clientConnection.roomCode,
          lastDeltaSeqRef.current,
        );
        if (!res.reachable) {
          consecutiveFailures += 1;
          if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
            clearInterval(timer);
            setClientConnection(null);
            setSyncRole('NONE');
            setHostSessionId('');
            lastDeltaSeqRef.current = 0;
            clearSyncSessionConfig();
            setWifiClientDrivePaused(false);
            setSyncStatusMessage(
              'Conexão Wi-Fi com o Host encerrada. Sincronização do Drive restaurada (manual).',
            );
            showToast(
              'Conexão Wi-Fi com o Host encerrada. Sincronização do Drive restaurada (manual).',
            );
            return;
          }
        } else {
          consecutiveFailures = 0;
        }
        if (res.latestSeq > lastDeltaSeqRef.current) {
          lastDeltaSeqRef.current = res.latestSeq;
        }
        for (const d of res.deltas) {
          try {
            await applyIncomingDelta(d);
          } catch {
            // Isola falha de delta individual sem quebrar o loop
          }
        }
      } catch {
        consecutiveFailures += 1;
        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          clearInterval(timer);
          setClientConnection(null);
          setSyncRole('NONE');
          setHostSessionId('');
          lastDeltaSeqRef.current = 0;
          clearSyncSessionConfig();
          setWifiClientDrivePaused(false);
          setSyncStatusMessage(
            'Conexão Wi-Fi com o Host encerrada. Sincronização do Drive restaurada (manual).',
          );
          showToast(
            'Conexão Wi-Fi com o Host encerrada. Sincronização do Drive restaurada (manual).',
          );
        }
      } finally {
        inFlight = false;
      }
    }, 1000);

    return () => {
      clearInterval(timer);
      if (photoRefreshTimer) clearTimeout(photoRefreshTimer);
      if (pruningRefreshTimer) clearTimeout(pruningRefreshTimer);
      globalPhotoSyncQueue.setOnPhotoSynced(undefined);
    };
  }, [syncRole, clientConnection, applyIncomingDelta]);

  const handleStartHostSession = useCallback(
    async (opts?: { roomCode?: string; hostSessionId?: string; port?: number }) => {
      const pid = activeProjectIdRef.current;
      if (!pid) {
        throw new Error('Nenhum serviço ativo para hospedar.');
      }
      const newSessionId = opts?.hostSessionId || createHostSessionId();
      const roomCode = opts?.roomCode || generateRoomCode();
      const port = opts?.port ?? 8765;
      syncRevisionRef.current = 1;
      setSyncRevision(1);
      hostSessionIdRef.current = newSessionId;
      setHostSessionId(newSessionId);

      const hostName = getLocalDeviceDisplayName();
      const hostMeta = await db.driveSyncMeta.get(pid).catch(() => undefined);
      const localProj = await db.projects.get(pid).catch(() => undefined);
      setWifiClientDrivePaused(false);

      const sess = await startLocalSyncHost(pid, roomCode, port, {
        hostSessionId: newSessionId,
        activeServiceId: pid,
        revision: 1,
        hostDeviceName: hostName,
        ...(localProj?.driveFolderId || hostMeta?.driveFolderId
          ? { driveFolderId: localProj?.driveFolderId ?? hostMeta?.driveFolderId }
          : {}),
        ...(hostMeta?.driveFolderName ? { driveFolderName: hostMeta.driveFolderName } : {}),
      });
      if (localProj) {
        const sharedHostProj: Project = {
          ...localProj,
          originDeviceName: localProj.originDeviceName || hostName,
          isSharedSession: true,
          sharedWithHostName: hostName,
          syncRole: 'host',
        };
        await db.projects.put(sharedHostProj);
        setProjects((prev) => prev.map((p) => (p.id === sharedHostProj.id ? sharedHostProj : p)));
      }
      setClientConnection(null);
      setHostSession(sess);
      setSyncRole('HOST');
      saveSyncSessionConfig({
        role: 'host',
        lastHostIp: sess.ip,
        lastHostPort: sess.port,
        lastRoomCode: sess.roomCode,
        hostSessionId: newSessionId,
        hostDeviceName: hostName,
        updatedAt: Date.now(),
      });
      setSyncStatusMessage(
        `Host ativo em ${sess.ip}:${sess.port} • Código ${sess.roomCode}`,
      );
      showToast(`Host Wi-Fi iniciado (Código ${sess.roomCode})`);
      return sess;
    },
    [showToast],
  );

  const handleStopHostSession = useCallback(async () => {
    if (hostPackageSyncTimerRef.current) {
      clearTimeout(hostPackageSyncTimerRef.current);
      hostPackageSyncTimerRef.current = null;
    }
    await stopLocalSyncHost(hostSessionRef.current);
    setHostSession(null);
    setSyncRole('NONE');
    setHostSessionId('');
    clearSyncSessionConfig();
    setSyncStatusMessage('Servidor Host encerrado.');
  }, []);

  const handleConnectClient = useCallback(
    async (hostUrl: string, roomCode: string) => {
      const localPid = activeProjectIdRef.current;
      if (!localPid) {
        throw new Error('Nenhum serviço local selecionado.');
      }
      const res = await syncClientWithHost(hostUrl, roomCode, localPid, {
        hostSessionId: hostSessionIdRef.current,
        activeServiceId: localPid,
        revision: syncRevisionRef.current,
      });

      const resolvedHostSessionId =
        res.hostHeader?.hostSessionId ?? `host-${roomCode.trim()}`;
      const resolvedRevision = res.hostHeader?.revision ?? 1;
      hostSessionIdRef.current = resolvedHostSessionId;
      setHostSessionId(resolvedHostSessionId);
      syncRevisionRef.current = resolvedRevision;
      setSyncRevision(resolvedRevision);
      lastDeltaSeqRef.current = res.latestDeltaSeq;

      const resolvedHostName =
        res.hostHeader?.hostDeviceName ||
        res.project.sharedWithHostName ||
        res.project.originDeviceName ||
        hostUrl.trim();
      setWifiClientDrivePaused(true, resolvedHostName);
      await loadDriveLocalState();

      const conn: ActiveClientConnection = {
        hostUrl: hostUrl.trim(),
        roomCode: roomCode.trim(),
        hostSessionId: resolvedHostSessionId,
        hostDeviceName: resolvedHostName,
        connectedAt: new Date().toISOString(),
      };
      setHostSession(null);
      setClientConnection(conn);
      setSyncRole('CLIENT');
      saveSyncSessionConfig({
        role: 'client',
        lastHostIp: hostUrl.trim(),
        lastHostPort: 8765,
        lastRoomCode: roomCode.trim(),
        hostSessionId: resolvedHostSessionId,
        hostDeviceName: resolvedHostName,
        updatedAt: Date.now(),
      });

      let finalServiceId = localPid;
      if (res.switchedToServiceId) {
        await saveFullServiceSnapshotToDisk(localPid);
        resetActiveServiceState();
        finalServiceId = res.switchedToServiceId;
        activeProjectIdRef.current = res.switchedToServiceId;
        const all = await db.projects.toArray();
        setProjects(all);
        await updateSettings({ activeProjectId: res.switchedToServiceId });
        setDem(createSyntheticMgDem(res.project.centerLat, res.project.centerLng));
        setFocusLatLng({
          lat: res.project.centerLat,
          lng: res.project.centerLng,
        });
        await loadProjectData(res.switchedToServiceId);
        triggerSafeMapInvalidate();
      } else {
        const all = await db.projects.toArray();
        setProjects(all);
        await loadProjectData(localPid);
      }
      void saveFullServiceSnapshotToDisk(finalServiceId);

      // Reconcilia deltas pendentes criados offline (Outbox) e fotos pendentes para o serviço ativo
      const flushed = await flushOutboxDeltasToHost(
        hostUrl.trim(),
        roomCode.trim(),
        finalServiceId,
      ).catch(() => 0);
      try {
        void flushPendingMediaSync(hostUrl.trim(), roomCode.trim()).catch(() => 0);
      } catch {
        // non-blocking
      }
      const loadedPoints = await db.points
        .where('projectId')
        .equals(finalServiceId)
        .toArray();
      const pendingPointRefs: Array<{
        kind: 'POINT';
        pointId: string;
        projectId: string;
        photoId: string;
        fileName: string;
        relativePath: string;
      }> = [];
      for (const lp of loadedPoints) {
        if (Array.isArray(lp.photos) && lp.photos.length > 0) {
          for (const pref of lp.photos) {
            if (pref?.id && pref?.fileName) {
              pendingPointRefs.push({
                kind: 'POINT',
                pointId: lp.id,
                projectId: finalServiceId,
                photoId: pref.id,
                fileName: pref.fileName,
                relativePath: pref.relativePath,
              });
            }
          }
        }
      }
      if (pendingPointRefs.length > 0) {
        void globalPhotoSyncQueue.enqueueMissingFromList(
          pendingPointRefs,
          hostUrl.trim(),
          roomCode.trim(),
        );
      }

      const summary = res.switchedToServiceId
        ? `Conectado ao Host! Serviço alterado para "${res.project.name}" (${res.addedPoints} pts${flushed ? `, ${flushed} offline enviados` : ''}).`
        : `Conectado ao Host! +${res.addedPoints} pts, ${res.updatedPoints} atualiz.${flushed ? `, ${flushed} offline enviados` : ''}.`;
      setSyncStatusMessage(summary);
      showToast(summary);
      return { summary };
    },
    [loadProjectData, resetActiveServiceState, showToast, updateSettings],
  );

  const handleDisconnectClient = useCallback(() => {
    setClientConnection(null);
    setSyncRole('NONE');
    setHostSessionId('');
    lastDeltaSeqRef.current = 0;
    clearSyncSessionConfig();
    // Restaura opção de sincronização manual/automática sem disparar upload imediato
    setWifiClientDrivePaused(false);
    setSyncStatusMessage(
      'Desconectado do Host. Sincronização do Drive restaurada (nenhum envio automático iniciado).',
    );
  }, []);

  // Reconexão Automática Wi-Fi sem refazer pareamento (Boot / App Resume / Online / Loop 2s)
  useEffect(() => {
    if (!ready) return;

    const tryAutoRestoreSession = async () => {
      if (syncRoleRef.current !== 'NONE' || autoReconnectInFlightRef.current) return;
      const cfg = loadSyncSessionConfig();
      if (!cfg) return;
      autoReconnectInFlightRef.current = true;
      try {
        if (cfg.role === 'host') {
          await handleStartHostSession({
            roomCode: cfg.lastRoomCode || generateRoomCode(),
            hostSessionId: cfg.hostSessionId || undefined,
            port: cfg.lastHostPort || 8765,
          });
        } else if (cfg.role === 'client' && cfg.lastHostIp) {
          await handleConnectClient(cfg.lastHostIp, cfg.lastRoomCode);
        }
      } catch {
        // Silencioso; o loop de 2s tentará novamente quando o Wi-Fi estiver disponível
      } finally {
        autoReconnectInFlightRef.current = false;
      }
    };

    void tryAutoRestoreSession();

    const retryInterval = setInterval(() => {
      if (syncRoleRef.current === 'NONE') {
        const cfg = loadSyncSessionConfig();
        if (cfg && (cfg.role === 'host' || (cfg.role === 'client' && cfg.lastHostIp))) {
          void tryAutoRestoreSession();
        }
      }
    }, 2000);

    const onResumeOrNetwork = () => {
      void tryAutoRestoreSession();
    };
    window.addEventListener('online', onResumeOrNetwork);
    window.addEventListener('focus', onResumeOrNetwork);
    const onVisChange = () => {
      if (document.visibilityState === 'visible') onResumeOrNetwork();
    };
    document.addEventListener('visibilitychange', onVisChange);

    // Capacitor App / Network plugins se registrados nativamente
    const capPlugins = (
      Capacitor as unknown as {
        Plugins?: {
          App?: {
            addListener?: (
              ev: string,
              cb: (s: { isActive: boolean }) => void,
            ) => Promise<{ remove: () => void }>;
          };
          Network?: {
            addListener?: (
              ev: string,
              cb: (s: { connected: boolean }) => void,
            ) => Promise<{ remove: () => void }>;
          };
        };
      }
    ).Plugins;
    let appSub: { remove: () => void } | null = null;
    let netSub: { remove: () => void } | null = null;
    if (capPlugins?.App?.addListener) {
      void capPlugins.App.addListener('appStateChange', (s) => {
        if (s?.isActive) onResumeOrNetwork();
      }).then((h) => {
        appSub = h;
      });
    }
    if (capPlugins?.Network?.addListener) {
      void capPlugins.Network.addListener('networkStatusChange', (s) => {
        if (s?.connected) onResumeOrNetwork();
      }).then((h) => {
        netSub = h;
      });
    }

    return () => {
      clearInterval(retryInterval);
      window.removeEventListener('online', onResumeOrNetwork);
      window.removeEventListener('focus', onResumeOrNetwork);
      document.removeEventListener('visibilitychange', onVisChange);
      appSub?.remove();
      netSub?.remove();
    };
  }, [ready, handleStartHostSession, handleConnectClient]);

  // Recupera foto nativa caso HyperOS (POCO C85) ou One UI (Samsung A16) recrie a Activity durante a câmera
  useEffect(() => {
    if (!ready || !Capacitor.isNativePlatform()) return;
    let handle: { remove: () => Promise<void> } | null = null;
    void CapacitorApp.addListener('appRestoredResult', (result) => {
      if (
        result?.pluginId === 'Camera' &&
        result?.methodName === 'getPhoto' &&
        result?.success &&
        result?.data
      ) {
        const data = result.data as { path?: string; webPath?: string };
        const srcUri = data.path || data.webPath;
        if (!srcUri) return;
        void (async () => {
          const ckpt = await loadPreCameraCheckpoint();
          const serviceId = ckpt?.activeServiceId || activeProjectIdRef.current;
          const targetPointId = ckpt?.activePointId;
          if (!serviceId || !targetPointId) return;
          try {
            const copied = await copyCapturedUriToMediaDir(
              srcUri,
              serviceId,
              targetPointId,
              ckpt?.lat ?? 0,
              ckpt?.lng ?? 0,
            );
            const pt = await db.points.get(targetPointId);
            if (pt) {
              const nextRefs = [...(pt.photos ?? []), copied.photoRef];
              const updatedPt: SurveyPoint = {
                ...pt,
                photos: nextRefs,
                updatedAt: new Date().toISOString(),
              };
              await db.points.put(updatedPt);
              setPoints((prev) =>
                prev.some((x) => x.id === updatedPt.id)
                  ? prev.map((x) => (x.id === updatedPt.id ? updatedPt : x))
                  : [...prev, updatedPt],
              );
            }
            const restoredPhoto: FieldPhoto = {
              id: copied.photoRef.id,
              projectId: serviceId,
              pointId: targetPointId,
              dataUrl: '',
              thumbnailDataUrl: copied.previewSrc,
              localFileUri: copied.localFileUri,
              fileName: copied.photoRef.fileName,
              relativePath: copied.photoRef.relativePath,
              watermark: {
                projectName: '',
                pointCode: pt?.code ?? targetPointId,
                status: pt?.status ?? 'EXISTENTE',
                easting: pt?.easting ?? 0,
                northing: pt?.northing ?? 0,
                utmZone: pt?.utmZone ?? 23,
                utmHemisphere: pt?.utmHemisphere ?? 'S',
                elevation: pt?.elevation ?? 0,
                elevationSource: pt?.elevationSource ?? 'GNSS',
                lat: ckpt?.lat ?? pt?.lat ?? 0,
                lng: ckpt?.lng ?? pt?.lng ?? 0,
                accuracyM: pt?.accuracyM ?? 0,
                azimuthDeg: pt?.azimuthDeg ?? 0,
                capturedAt: copied.photoRef.timestamp,
                notes: '',
              },
              createdAt: copied.photoRef.timestamp,
            };
            await db.photos.put(restoredPhoto);
            setPhotos((prev) => [restoredPhoto, ...prev]);
            enqueueMediaSync({
              serviceId,
              pointId: targetPointId,
              photoId: restoredPhoto.id,
              fileName: copied.photoRef.fileName,
              relativePath: copied.photoRef.relativePath,
            });
            await saveFullServiceSnapshotToDisk(serviceId);
            await clearPreCameraCheckpoint();
            showToast('Foto recuperada após retorno da câmera e salva no ponto!');
          } catch {
            // Não trava inicialização caso arquivo temporário tenha expirado
          }
        })();
      }
    }).then((h) => {
      handle = h;
    });

    return () => {
      void handle?.remove();
    };
  }, [ready, showToast]);

  // Mantém container do mapa bloqueado atrás dos modais enquanto qualquer modal/pop-up estiver aberto
  useEffect(() => {
    const anyModalOpen = Boolean(
      servicesModalOpen ||
        captureModalOpen ||
        localSyncOpen ||
        pendingImportPkg ||
        completedServicePrompt ||
        quickExportMenu !== null ||
        shortcutsHelpOpen,
    );
    document.body.classList.toggle('havoc-modal-open', anyModalOpen);
    return () => {
      document.body.classList.remove('havoc-modal-open');
    };
  }, [
    servicesModalOpen,
    captureModalOpen,
    localSyncOpen,
    pendingImportPkg,
    completedServicePrompt,
    quickExportMenu,
    shortcutsHelpOpen,
  ]);

  const globalShortcutsEnabled =
    quickExportMenu === null &&
    !shortcutsHelpOpen &&
    !servicesModalOpen &&
    !captureModalOpen &&
    !localSyncOpen &&
    !pendingImportPkg &&
    !completedServicePrompt;

  // Atalhos globais normalizados (e.key + e.code, fase de captura)
  useKeyboardShortcuts((e) => {
    const hasCmd = e.ctrlKey || e.metaKey;

    if (hasCmd && e.shiftKey && !e.altKey) {
      if (matchesShortcutKey(e, { keys: ['p'], codes: ['KeyP'] })) {
        setShortcutsHelpOpen(false);
        setQuickExportMenu('PDF');
        return true;
      }
      if (matchesShortcutKey(e, { keys: ['z'], codes: ['KeyZ'] })) {
        setShortcutsHelpOpen(false);
        setQuickExportMenu('PHOTOS');
        return true;
      }
      if (activeProject && matchesShortcutKey(e, { keys: ['d'], codes: ['KeyD'] })) {
        const bundle = {
          project: activeProject,
          points,
          spans,
          fences,
          annotations,
          photos,
          prunings,
          serviceDrops,
          clearances,
          manualSketches,
          vectorDrawings,
          technicalSections,
          highwayOccupations,
          transmissionCrossings,
          cemigBlocks,
          croquiSnapshotDataUrl: croquiSnapshot || undefined,
        };
        void (async () => {
          try {
            const dxfText = generateDxfString(bundle);
            const filename = buildServiceExportFilename(
              activeProject.name,
              'CROQUI_CEMIG',
              'dxf',
            );
            const res = await exportTextFileNativeOrWeb(
              dxfText,
              filename,
              'application/dxf;charset=utf-8',
              `Exportar CAD (${filename})`,
            );
            showToast(`DXF salvo: ${res.savedPath ?? filename}`);
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Exportação DXF cancelada.');
          }
        })();
        return true;
      }
      if (activeProject && matchesShortcutKey(e, { keys: ['k'], codes: ['KeyK'] })) {
        const bundle = {
          project: activeProject,
          points,
          spans,
          fences,
          annotations,
          photos,
          prunings,
          serviceDrops,
          clearances,
          manualSketches,
          vectorDrawings,
          technicalSections,
          highwayOccupations,
          transmissionCrossings,
          cemigBlocks,
          croquiSnapshotDataUrl: croquiSnapshot || undefined,
        };
        void (async () => {
          try {
            showToast('Gerando KMZ...');
            const filename = buildServiceExportFilename(activeProject.name, 'fotos', 'kmz');
            const blob = await generateKmzBlob(bundle);
            const res = await exportFileNativeOrWeb({
              filename,
              blob,
              mimeType: 'application/vnd.google-earth.kmz',
              dialogTitle: `Exportar KMZ (${filename})`,
            });
            showToast(`KMZ salvo: ${res.savedPath ?? filename}`);
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Exportação KMZ cancelada.');
          }
        })();
        return true;
      }
      if (activeProject && matchesShortcutKey(e, { keys: ['s'], codes: ['KeyS'] })) {
        void handleExportHavocPackage(activeProject.id);
        return true;
      }
    }

    if (e.altKey && !hasCmd) {
      const digit = getDigitShortcutNumber(e);
      if (digit === '1') {
        setActiveTab('MAP');
        return true;
      }
      if (digit === '2') {
        setActiveTab('POINTS');
        return true;
      }
      if (digit === '3') {
        setActiveTab('CROQUI');
        return true;
      }
      if (digit === '4') {
        setActiveTab('AI');
        return true;
      }
      if (digit === '5') {
        setActiveTab('ANGLES');
        return true;
      }
      if (digit === '6') {
        setActiveTab('FIELD');
        return true;
      }
    }

    if (
      matchesShortcutKey(e, { keys: ['f1'], codes: ['F1'] }) ||
      (!hasCmd && !e.altKey && isHelpQuestionKey(e)) ||
      (!hasCmd && !e.altKey && !e.shiftKey && matchesShortcutKey(e, { keys: ['h'], codes: ['KeyH'] }))
    ) {
      setQuickExportMenu(null);
      setShortcutsHelpOpen((prev) => !prev);
      return true;
    }

    return false;
  }, globalShortcutsEnabled);

  const handleSelectProject = async (
    projectId: string,
    projectOverride?: Project,
  ): Promise<IsolatedProjectData | null> => {
    if (syncRoleRef.current === 'CLIENT') {
      showToast('Controlado pelo Host da sessão');
      return null;
    }
    if (activeProjectIdRef.current && activeProjectIdRef.current !== projectId) {
      await saveFullServiceSnapshotToDisk(activeProjectIdRef.current);
    }
    resetActiveServiceState();
    activeProjectIdRef.current = projectId;
    await updateSettings({ activeProjectId: projectId });
    const proj =
      projectOverride ??
      projects.find((p) => p.id === projectId) ??
      (await db.projects.get(projectId));
    if (!proj) {
      return null;
    }
    setProjects((prev) =>
      prev.some((p) => p.id === proj.id)
        ? prev.map((p) => (p.id === proj.id ? proj : p))
        : [proj, ...prev],
    );
    const loaded = await loadProjectData(proj.id);
    const firstValidPoint = loaded.points.find((pt) =>
      isValidGpsCoord(pt.lat, pt.lng),
    );
    const focus = firstValidPoint
      ? { lat: firstValidPoint.lat, lng: firstValidPoint.lng }
      : { lat: proj.centerLat, lng: proj.centerLng };
    setDem(createSyntheticMgDem(focus.lat, focus.lng));
    setFocusLatLng(focus);
    triggerSafeMapInvalidate();
    if (syncRoleRef.current === 'HOST') {
      await broadcastHostServiceChanged(proj);
    }
    return loaded;
  };

  const handleDownloadProjectFromDrive = async (
    projectId: string,
  ): Promise<boolean> => {
    showToast('Baixando dados do serviço...', 10000);
    try {
      const proj = await downloadProjectFromDrive(projectId);
      const all = await db.projects.toArray();
      setProjects(all);
      const loaded = await handleSelectProject(proj.id, proj);
      const ptsCount = loaded?.points.length ?? 0;
      showToast(`"${proj.name}" carregado da nuvem (${ptsCount} ponto(s))!`, 4000);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`Erro ao baixar serviço: ${msg}`, 5500);
      return false;
    }
  };

  const handleClearLocalProjectCache = async (
    projectId: string,
  ): Promise<void> => {
    const eligibility = getClearLocalCacheEligibility(driveOverview, projectId, true);
    if (!eligibility.canClear) {
      showToast(
        eligibility.reason || 'Sincronize o serviço antes de limpar o cache local.',
        4500,
      );
      return;
    }
    try {
      const res = await clearLocalProjectCache(projectId);
      const all = await db.projects.toArray();
      setProjects(all);
      if (projectId === activeProjectIdRef.current) {
        if (all.length > 0) {
          await handleSelectProject(all[0].id, all[0]);
        } else {
          resetActiveServiceState();
          activeProjectIdRef.current = '';
          await updateSettings({ activeProjectId: '' });
          setServicesModalOpen(true);
        }
      }
      showToast(formatClearLocalCacheSummary(res), 5500);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), 5000);
    }
  };

  const autoFillProjectCityFromCoords = useCallback(
    async (projectId: string, lat: number, lng: number) => {
      if (!projectId || !isValidGpsCoord(lat, lng)) return;
      if (autoCityInFlightRef.current.has(projectId)) return;
      const current = await db.projects.get(projectId);
      if (
        !current ||
        current.municipalityManuallyEdited ||
        (current.municipality?.trim() &&
          !isPlaceholderMunicipality(current.municipality))
      ) {
        return;
      }
      autoCityInFlightRef.current.add(projectId);
      try {
        const res = await reverseGeocodeCity(lat, lng);
        if (!res?.formatted) return;
        const latest = await db.projects.get(projectId);
        if (
          !latest ||
          latest.municipalityManuallyEdited ||
          (latest.municipality?.trim() &&
            !isPlaceholderMunicipality(latest.municipality))
        ) {
          return;
        }
        const updated: Project = {
          ...latest,
          municipality: res.formatted,
          autoDetectedCity: res.formatted,
          updatedAt: new Date().toISOString(),
        };
        await db.projects.put(updated);
        persistIsolatedServiceSnapshot(updated);
        setProjects((prev) =>
          prev.map((p) => (p.id === updated.id ? updated : p)),
        );
      } catch {
        // Silent fallback when offline
      } finally {
        autoCityInFlightRef.current.delete(projectId);
      }
    },
    [],
  );

  useEffect(() => {
    if (!activeProject || activeProject.municipalityManuallyEdited) return;
    if (
      activeProject.municipality?.trim() &&
      !isPlaceholderMunicipality(activeProject.municipality)
    ) {
      return;
    }
    const firstPt = points.find((pt) => isValidGpsCoord(pt.lat, pt.lng));
    const live = getLiveTelemetry();
    const targetLat = firstPt
      ? firstPt.lat
      : isValidGpsCoord(live.lat, live.lng)
        ? live.lat
        : activeProject.centerLat;
    const targetLng = firstPt
      ? firstPt.lng
      : isValidGpsCoord(live.lat, live.lng)
        ? live.lng
        : activeProject.centerLng;
    if (isValidGpsCoord(targetLat, targetLng)) {
      void autoFillProjectCityFromCoords(
        activeProject.id,
        targetLat,
        targetLng,
      );
    }
  }, [
    activeProject?.id,
    activeProject?.municipality,
    activeProject?.municipalityManuallyEdited,
    activeProject?.centerLat,
    activeProject?.centerLng,
    points,
    autoFillProjectCityFromCoords,
  ]);

  const handleCreateProject = async (name: string, municipality: string) => {
    if (syncRoleRef.current === 'CLIENT') {
      showToast('Controlado pelo Host da sessão');
      return;
    }
    // Preserva intacto o serviço atual na pasta antes de abrir área limpa
    if (activeProjectIdRef.current) {
      await saveFullServiceSnapshotToDisk(activeProjectIdRef.current);
    }
    resetActiveServiceState();
    const t = getLiveTelemetry();
    const utm = latLngToUtm(t.lat, t.lng);
    const proj = await createNewProject({
      name,
      municipality,
      concessionaire: 'CEMIG-D',
      utmZone: utm.zone,
      centerLat: t.lat,
      centerLng: t.lng,
    });
    activeProjectIdRef.current = proj.id;
    setProjects((prev) => [...prev, proj]);
    await updateSettings({ activeProjectId: proj.id });
    setDem(createSyntheticMgDem(proj.centerLat, proj.centerLng));
    setFocusLatLng({ lat: proj.centerLat, lng: proj.centerLng });
    await loadProjectData(proj.id);
    await saveFullServiceSnapshotToDisk(proj.id);
    void markProjectLocalEdit(proj.id).catch(() => {});
    if (syncRoleRef.current === 'HOST') {
      await broadcastHostServiceChanged(proj);
    }
    if (isPlaceholderMunicipality(proj.municipality)) {
      void autoFillProjectCityFromCoords(proj.id, proj.centerLat, proj.centerLng);
    }
    showToast(`Projeto "${name}" criado com área 100% limpa!`);
  };

  const handleCreateServiceFromModal = async (input: {
    name: string;
    serviceOrder: string;
    serviceModality?: ServiceModality;
    specialProjects?: SpecialProjectFlags;
    municipality: string;
    municipalityManuallyEdited?: boolean;
    autoDetectedCity?: string;
    concessionaire: string;
    utmZone: number;
    responsibleName: string;
  }) => {
    if (syncRoleRef.current === 'CLIENT') {
      showToast('Controlado pelo Host da sessão');
      return;
    }
    // Preserva intacto o serviço atual na pasta antes de gerar novo serviceId
    if (activeProjectIdRef.current) {
      await saveFullServiceSnapshotToDisk(activeProjectIdRef.current);
    }
    resetActiveServiceState();
    const t = getLiveTelemetry();
    const utm = latLngToUtm(t.lat, t.lng, input.utmZone);
    const defaultSurv = settings.defaultSurveyorProfile;
    const surveyor: SurveyorProfile = {
      fullName: input.responsibleName || defaultSurv?.fullName || '',
      title: defaultSurv?.title || 'Topógrafo / Técnico',
      registryNumber: defaultSurv?.registryNumber || '',
      artTrtNumber: defaultSurv?.artTrtNumber || '',
      company: defaultSurv?.company || '',
      fieldTeam: defaultSurv?.fieldTeam || '',
      equipment: defaultSurv?.equipment || 'GNSS RTK / Havoc Mobile',
      signatureDataUrl: defaultSurv?.signatureDataUrl,
    };
    const proj = await createNewProject({
      name: input.name,
      serviceOrder: input.serviceOrder,
      serviceModality: input.serviceModality ?? 'DISTRIBUICAO_CEMIG',
      specialProjects: input.specialProjects,
      municipality: input.municipality,
      municipalityManuallyEdited: input.municipalityManuallyEdited,
      autoDetectedCity: input.autoDetectedCity,
      concessionaire: input.concessionaire || 'CEMIG-D',
      utmZone: input.utmZone || utm.zone,
      centerLat: t.lat,
      centerLng: t.lng,
      responsibleName: surveyor.fullName,
      surveyor,
    });
    activeProjectIdRef.current = proj.id;
    setProjects((prev) => [...prev, proj]);
    await updateSettings({ activeProjectId: proj.id });
    setDem(createSyntheticMgDem(proj.centerLat, proj.centerLng));
    setFocusLatLng({ lat: proj.centerLat, lng: proj.centerLng });
    await loadProjectData(proj.id);
    await saveFullServiceSnapshotToDisk(proj.id);
    void markProjectLocalEdit(proj.id).catch(() => {});
    if (syncRoleRef.current === 'HOST') {
      await broadcastHostServiceChanged(proj);
    }
    if (
      !proj.municipalityManuallyEdited &&
      isPlaceholderMunicipality(proj.municipality)
    ) {
      void autoFillProjectCityFromCoords(proj.id, proj.centerLat, proj.centerLng);
    }
    showToast(`Novo serviço "${proj.name}" iniciado com área 100% limpa!`);
  };

  const openCompletionConfirmModal = useCallback(
    async (projectId: string) => {
      const target =
        projects.find((p) => p.id === projectId) ??
        (await db.projects.get(projectId));
      if (!target) return;
      setCompletionPreviewLabels([]);
      setCompletionConfirmProject(target);
      void previewCompletionExportSummary(target.id)
        .then((res) => setCompletionPreviewLabels(res.taskLabels))
        .catch(() => setCompletionPreviewLabels([]));
    },
    [projects],
  );

  const runAuditForProject = useCallback(
    async (projectId: string, mode: 'AUDIT_ONLY' | 'PRE_CLOSE') => {
      const target =
        projects.find((p) => p.id === projectId) ??
        (await db.projects.get(projectId));
      if (!target) return;
      const isolated = await loadIsolatedProjectData(target.id);
      const latestOverview = getDriveSyncOverview();
      const report = runPreClosureAudit({
        project: target,
        points: isolated.points,
        spans: isolated.spans,
        photos: isolated.photos,
        prunings: isolated.prunings,
        serviceDrops: isolated.serviceDrops,
        fences: isolated.fences,
        clearances: isolated.clearances,
        highwayOccupations: isolated.highwayOccupations,
        transmissionCrossings: isolated.transmissionCrossings,
        driveMeta: latestOverview.metas[target.id],
        driveExportQueue: latestOverview.exportQueue,
        hasRemoteEntry: latestOverview.catalog.some((c) => c.id === target.id),
      });
      setAuditMode(mode);
      setAuditReport(report);
    },
    [projects],
  );

  const handleCompleteService = useCallback(
    async (projectId: string) => {
      await runAuditForProject(projectId, 'PRE_CLOSE');
    },
    [runAuditForProject],
  );

  const handleNavigateAuditIssue = useCallback(
    async (item: AuditIssueItem) => {
      const auditedProjectId = auditReport?.projectId;
      setAuditReport(null);
      setServicesModalOpen(false);
      if (auditedProjectId && auditedProjectId !== activeProjectIdRef.current) {
        await handleSelectProject(auditedProjectId);
      }
      const target = item.target;
      if (target.kind === 'DRIVE_SYNC') {
        setDriveSyncOpen(true);
        return;
      }
      if (target.kind === 'SERVICE_EDIT') {
        setInitialEditServiceId(target.projectId);
        setServicesModalOpen(true);
        return;
      }
      if (target.kind === 'FIELD_TAB') {
        if (target.subTab === 'DROPS') {
          setSelectedDropPointId(target.pointId ?? null);
        }
        setFieldSubTab(target.subTab);
        setActiveTab('FIELD');
        return;
      }
      if (target.kind === 'CROQUI_POINT') {
        if (target.pointId) {
          const pt = await db.points.get(target.pointId);
          if (pt) {
            setFocusLatLng({ lat: pt.lat, lng: pt.lng });
          }
        }
        setActiveTab('CROQUI');
        return;
      }
      if (target.kind === 'POINT_EDIT') {
        const pt = await db.points.get(target.pointId);
        if (pt) {
          setEditingPoint(pt);
          setCaptureLatLng(null);
          setCaptureModalOpen(true);
          setActiveTab('POINTS');
        }
      }
    },
    [auditReport?.projectId, handleSelectProject],
  );

  const handleConfirmMarkCompletedOnly = useCallback(
    async (target: Project) => {
      setCompletionConfirmProject(null);
      const updated: Project = {
        ...target,
        serviceStatus: 'concluido',
        updatedAt: new Date().toISOString(),
      };
      await db.projects.put(updated);
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      await saveFullServiceSnapshotToDisk(updated.id);
      void markProjectLocalEdit(updated.id).catch(() => {});
      setCompletedServicePrompt(updated);
      showToast(`Serviço "${updated.name}" salvo e marcado como Concluído!`);
    },
    [showToast],
  );

  const handleConfirmCompleteAndExportDrive = useCallback(
    async (target: Project) => {
      setCompletionConfirmProject(null);
      const updated: Project = {
        ...target,
        serviceStatus: 'concluido',
        updatedAt: new Date().toISOString(),
      };
      await db.projects.put(updated);
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      await saveFullServiceSnapshotToDisk(updated.id);

      const controller = new AbortController();
      completionAbortRef.current = controller;
      setCompletionProgress({
        phase: 'SYNCING_DATA',
        currentIndex: 0,
        totalCount: completionPreviewLabels.length,
        currentLabel:
          'Sincronizando dados.json, index.json e fotos pendentes (midias/)...',
        uploadedCount: 0,
        queuedOfflineCount: 0,
        failedItems: [],
        completedItems: [],
      });

      const finalProgress = await runSurveyCompletionDriveExport({
        projectId: updated.id,
        signal: controller.signal,
        onProgress: setCompletionProgress,
      });
      completionAbortRef.current = null;
      if (finalProgress.phase === 'CANCELLED') {
        showToast('Exportação de fechamento cancelada (arquivos já enviados preservados).');
      } else {
        showToast(
          `Fechamento concluído: ${finalProgress.uploadedCount} enviado(s) ao Drive, ${finalProgress.queuedOfflineCount} na fila offline.`,
        );
      }
    },
    [completionPreviewLabels.length, showToast],
  );

  const handleUpdateServiceHeader = async (
    proj: Project,
    patch: {
      name: string;
      serviceOrder: string;
      serviceModality?: ServiceModality;
      specialProjects?: SpecialProjectFlags;
      municipality: string;
      municipalityManuallyEdited?: boolean;
      autoDetectedCity?: string;
      concessionaire: string;
      utmZone: number;
      responsibleName: string;
    },
  ) => {
    const nextSurveyor: SurveyorProfile = {
      fullName: patch.responsibleName,
      title: proj.surveyor?.title ?? 'Topógrafo / Técnico',
      registryNumber: proj.surveyor?.registryNumber ?? proj.crea ?? '',
      artTrtNumber: proj.surveyor?.artTrtNumber ?? '',
      company: proj.surveyor?.company ?? '',
      fieldTeam: proj.surveyor?.fieldTeam ?? '',
      equipment: proj.surveyor?.equipment ?? '',
      signatureDataUrl: proj.surveyor?.signatureDataUrl,
    };
    const updated: Project = {
      ...proj,
      name: patch.name,
      serviceOrder: patch.serviceOrder || undefined,
      serviceModality: patch.serviceModality ?? proj.serviceModality ?? 'DISTRIBUICAO_CEMIG',
      specialProjects: patch.specialProjects,
      municipality: patch.municipality,
      municipalityManuallyEdited:
        patch.municipalityManuallyEdited ?? proj.municipalityManuallyEdited,
      autoDetectedCity: patch.autoDetectedCity ?? proj.autoDetectedCity,
      concessionaire: patch.concessionaire || 'CEMIG-D',
      utmZone: patch.utmZone,
      responsibleEngineer: patch.responsibleName || proj.responsibleEngineer,
      surveyor: nextSurveyor,
      updatedAt: new Date().toISOString(),
    };
    await db.projects.put(updated);
    persistIsolatedServiceSnapshot(updated);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    void markProjectLocalEdit(updated.id).catch(() => {});
    showToast(`Cabeçalho de "${updated.name}" atualizado!`);
  };

  const handleImportKmlOverlay = useCallback(
    async (kml: KmlOverlayData, mode: 'REFERENCE' | 'CONVERT') => {
      if (!activeProject) return;
      const updatedProj: Project = {
        ...activeProject,
        kmlOverlay: { ...kml, visible: true },
        updatedAt: new Date().toISOString(),
      };
      await db.projects.put(updatedProj);
      setProjects((prev) =>
        prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)),
      );

      if (mode === 'CONVERT') {
        const nextSeq =
          points.reduce((m, p) => Math.max(m, p.sequenceNumber), 0) + 1;
        const converted = convertKmlToProjectEntities(
          kml,
          activeProject.id,
          activeProject.utmZone,
          nextSeq,
        );
        if (converted.points.length > 0) {
          await db.points.bulkPut(converted.points);
          setPoints((prev) => [...prev, ...converted.points]);
        }
        if (converted.spans.length > 0) {
          await db.spans.bulkPut(converted.spans);
          setSpans((prev) => [...prev, ...converted.spans]);
        }
        if (converted.vectorDrawings.length > 0) {
          await db.vectorDrawings.bulkPut(converted.vectorDrawings);
          setVectorDrawings((prev) => [...prev, ...converted.vectorDrawings]);
        }
      }

      await saveFullServiceSnapshotToDisk(activeProject.id);
      if (syncRoleRef.current === 'HOST') {
        scheduleHostPackageRefresh(activeProject.id);
      }
      showToast(
        `KML importado com sucesso (${kml.points.length} pontos, ${kml.lines.length} linhas)`,
      );
    },
    [activeProject, points, scheduleHostPackageRefresh, showToast],
  );

  const handleToggleKmlVisibility = useCallback(
    async (visible?: boolean) => {
      if (!activeProject?.kmlOverlay) return;
      const nextVis =
        visible !== undefined ? visible : !activeProject.kmlOverlay.visible;
      const updatedProj: Project = {
        ...activeProject,
        kmlOverlay: { ...activeProject.kmlOverlay, visible: nextVis },
        updatedAt: new Date().toISOString(),
      };
      await db.projects.put(updatedProj);
      setProjects((prev) =>
        prev.map((p) => (p.id === updatedProj.id ? updatedProj : p)),
      );
      await saveFullServiceSnapshotToDisk(activeProject.id);
      showToast(`Camada KML: ${nextVis ? 'ON' : 'OFF'}`);
    },
    [activeProject, showToast],
  );

  const handleDuplicateService = async (projectId: string) => {
    if (syncRoleRef.current === 'CLIENT') {
      showToast('Controlado pelo Host da sessão');
      return;
    }
    resetActiveServiceState();
    const cloned = await duplicateProjectWithData(projectId);
    if (!cloned) return;
    activeProjectIdRef.current = cloned.id;
    setProjects((prev) => [...prev, cloned]);
    await updateSettings({ activeProjectId: cloned.id });
    setDem(createSyntheticMgDem(cloned.centerLat, cloned.centerLng));
    setFocusLatLng({ lat: cloned.centerLat, lng: cloned.centerLng });
    await loadProjectData(cloned.id);
    if (syncRoleRef.current === 'HOST') {
      await broadcastHostServiceChanged(cloned);
    }
    showToast(`Serviço duplicado: "${cloned.name}"!`);
  };

  const handleDeleteService = async (projectId: string) => {
    if (syncRoleRef.current === 'CLIENT') {
      showToast('Controlado pelo Host da sessão');
      return;
    }
    if (projects.length <= 1) {
      showToast('Mantenha pelo menos um serviço cadastrado.');
      return;
    }
    const remaining = projects.filter((p) => p.id !== projectId);
    await deleteProjectCascade(projectId);
    setProjects(remaining);
    if (settings.activeProjectId === projectId && remaining[0]) {
      resetActiveServiceState();
      const nextProj = remaining[0];
      activeProjectIdRef.current = nextProj.id;
      await updateSettings({ activeProjectId: nextProj.id });
      setDem(createSyntheticMgDem(nextProj.centerLat, nextProj.centerLng));
      setFocusLatLng({ lat: nextProj.centerLat, lng: nextProj.centerLng });
      await loadProjectData(nextProj.id);
      if (syncRoleRef.current === 'HOST') {
        await broadcastHostServiceChanged(nextProj);
      }
    }
    showToast('Serviço excluído permanentemente.');
  };

  const handleSaveSurveyorProfile = async (
    profile: SurveyorProfile,
    saveAsDefault: boolean,
  ) => {
    if (!activeProject) return;
    const updated: Project = {
      ...activeProject,
      responsibleEngineer: profile.fullName || activeProject.responsibleEngineer,
      crea: profile.registryNumber || activeProject.crea,
      surveyor: profile,
      updatedAt: new Date().toISOString(),
    };
    await db.projects.put(updated);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    void markProjectLocalEdit(updated.id).catch(() => {});
    if (saveAsDefault) {
      await updateSettings({ defaultSurveyorProfile: profile });
    }
    showToast(
      saveAsDefault
        ? 'Topógrafo salvo no serviço e definido como padrão!'
        : 'Dados do Topógrafo salvos no serviço ativo!',
    );
  };

  const handleUpdateProjectCroquiSettings = async (
    patch: Partial<ProjectCroquiSettings>,
  ) => {
    if (!activeProject) return;
    const targetId = activeProject.id;
    let persistedProject: Project | null = null;
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== targetId) return p;
        const existing = p.croquiSettings;
        const merged: ProjectCroquiSettings = {
          ...(existing ?? {}),
          basemapMode: existing?.basemapMode ?? 'SATELLITE',
          satOpacity: existing?.satOpacity ?? 0.78,
          showGrid: existing?.showGrid ?? true,
          showPrunings: existing?.showPrunings ?? true,
          showClearances: existing?.showClearances ?? true,
          ...patch,
          // Preserva posições manuais travadas (isManuallyPositioned) em qualquer patch parcial
          labelOffsets:
            patch.labelOffsets !== undefined
              ? patch.labelOffsets
              : existing?.labelOffsets,
        };
        const updated: Project = {
          ...p,
          croquiSettings: merged,
          updatedAt: new Date().toISOString(),
        };
        persistedProject = updated;
        return updated;
      }),
    );
    const toPersist = persistedProject ?? {
      ...activeProject,
      croquiSettings: {
        ...(activeProject.croquiSettings ?? {}),
        basemapMode: activeProject.croquiSettings?.basemapMode ?? 'SATELLITE',
        satOpacity: activeProject.croquiSettings?.satOpacity ?? 0.78,
        showGrid: activeProject.croquiSettings?.showGrid ?? true,
        showPrunings: activeProject.croquiSettings?.showPrunings ?? true,
        showClearances: activeProject.croquiSettings?.showClearances ?? true,
        ...patch,
      },
      updatedAt: new Date().toISOString(),
    };
    if (patch.labelOffsets !== undefined || patch.labelScale !== undefined) {
      await db.projects.put(toPersist);
    } else {
      runOrDeferAfterInteraction(`croqui-settings-${toPersist.id}`, () => {
        void db.projects.put(toPersist);
      });
    }
  };

  const handleUpdateProjectRoadProfile = async (
    roadProfile: ProjectRoadProfile,
  ) => {
    if (!activeProject) return;
    const updated: Project = {
      ...activeProject,
      roadProfile,
      updatedAt: new Date().toISOString(),
    };
    await db.projects.put(updated);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    void markProjectLocalEdit(updated.id).catch(() => {});
  };

  const applyVoiceTextToWorkflow = async (transcript: string) => {
    const clean = transcript.trim();
    if (!clean || !activeProject) return;
    const routed = classifyAiIntent(clean, 'AUTO');
    const parsed = routed.parsed;

    // Dúvida técnica: responde sem marcar nenhum ponto no mapa
    if (routed.intent === 'NORM_QUESTION') {
      setQuickVoiceAnswer('Consultando normas técnicas...');
      const ans = await askCemigAssistant(
        clean,
        { project: activeProject, pointsCount: points.length },
        settings.geminiApiKey,
      );
      const now = new Date().toISOString();
      const userMsg: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        projectId: activeProject.id,
        role: 'user',
        content: clean,
        createdAt: now,
      };
      const aiMsg: ChatMessage = {
        id: `msg-a-${Date.now() + 1}`,
        projectId: activeProject.id,
        role: 'assistant',
        content: `💬 Consulta técnica (nenhum ponto foi marcado no mapa)\n\n${ans.text}`,
        citations: ans.citations,
        createdAt: now,
      };
      await db.chatMessages.bulkPut([userMsg, aiMsg]);
      setChatMessages((prev) => [...prev, userMsg, aiMsg]);
      setQuickVoiceAnswer(ans.text);
      return;
    }

    setQuickVoiceAnswer('');
    if (parsed.action === 'ADD_FENCE' || parsed.action === 'CONNECT_SPAN') {
      const code = await handleExecuteVoiceCommand(parsed);
      setQuickVoiceOpen(false);
      showToast(`Lançado por voz: ${code || parsed.humanSummary}`);
      return;
    }
    setQuickVoiceOpen(false);
    setEditingPoint(null);
    const t = getLiveTelemetry();
    setCaptureLatLng({
      lat: t.lat,
      lng: t.lng,
      elevation: t.elevation,
      fixQuality: t.fixQuality,
      accuracyM: t.accuracyM,
      elevationSource: t.elevationSource,
    });
    setVoiceDraft(parsed);
    setCaptureModalOpen(true);
    showToast('Voz interpretada! Revise o ponto e salve.');
  };

  const handleOpenQuickVoice = async () => {
    quickVoiceStopRef.current?.();
    setQuickVoiceText('');
    setQuickVoiceAnswer('');
    setQuickVoiceOpen(true);
    quickVoiceStopRef.current = await startHybridSpeechRecognition({
      onListeningChange: (active) => setQuickVoiceListening(active),
      onPartial: (partial) => setQuickVoiceText(partial),
      onFinal: (finalText) => {
        setQuickVoiceText(finalText);
        void applyVoiceTextToWorkflow(finalText);
      },
      onError: (msg) => {
        setQuickVoiceListening(false);
        showToast(msg);
      },
    });
  };

  const handleExportHavocPackage = async (projectId?: string) => {
    const targetId = projectId ?? activeProject?.id;
    if (!targetId) return;
    try {
      const { filename, manifest } = await exportAndShareHavocArchive(targetId);
      showToast(
        `Pacote "${filename}" exportado (${manifest.counts.points} pontos, ${manifest.counts.prunings} podas e ${manifest.counts.photos} fotos)!`,
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : String(err || 'Erro ao exportar pacote .havoc.'),
      );
    }
  };

  const finalizeHavocImport = async (
    inspected: InspectedHavocArchive,
    strategy: 'REPLACE' | 'NEW_COPY',
  ) => {
    try {
      const summary = await importInspectedHavocArchive(inspected, strategy);
      const imported = summary.project;
      const all = await db.projects.toArray();
      setProjects(all);
      await updateSettings({ activeProjectId: imported.id });
      setDem(createSyntheticMgDem(imported.centerLat, imported.centerLng));
      setFocusLatLng({ lat: imported.centerLat, lng: imported.centerLng });
      await loadProjectData(imported.id);
      setPendingImportPkg(null);
      setServicesModalOpen(false);
      showToast(formatHavocImportSummaryMessage(summary));
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : String(err || 'Erro ao importar arquivo .havoc.'),
      );
    }
  };

  const handleImportHavocPackage = async (file: File) => {
    try {
      const inspected = await inspectHavocFile(file);
      const conflict = await findConflictingProject(inspected.pkg);
      if (conflict) {
        setPendingImportPkg({ inspected, existingName: conflict.name });
        return;
      }
      await finalizeHavocImport(inspected, 'REPLACE');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : String(err || 'Arquivo .havoc inválido.'),
      );
    }
  };

  // Electron Desktop Native Menu Actions (Novo Projeto, Abrir .havoc, Exportar DXF/PDF)
  useEffect(() => {
    const api = getElectronAPI();
    if (!api) return;
    return api.onMenuAction(async (action) => {
      if (action === 'NEW_PROJECT') {
        if (syncRoleRef.current === 'CLIENT') {
          showToast('Controlado pelo Host da sessão');
          return;
        }
        setServicesModalOpen(true);
        return;
      }
      if (action === 'OPEN_HAVOC') {
        try {
          const picked = await openFileNativeDesktop({
            dialogTitle: 'Abrir Pacote de Projeto Havoc (.havoc)',
            filters: [{ name: 'Pacote Havoc (.havoc)', extensions: ['havoc', 'zip', 'json'] }],
            readAsBase64: true,
          });
          if (picked.canceled || !picked.content) return;
          const bytes = picked.isBase64
            ? cleanBase64ToUint8Array(picked.content)
            : new TextEncoder().encode(picked.content);
          const inspected = await inspectHavocArchiveBytes(bytes);
          const conflict = await findConflictingProject(inspected.pkg);
          if (conflict) {
            setPendingImportPkg({ inspected, existingName: conflict.name });
            return;
          }
          await finalizeHavocImport(inspected, 'REPLACE');
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : String(err || 'Falha ao abrir arquivo .havoc.'),
          );
        }
        return;
      }
      if (!activeProject) return;
      const bundle = {
        project: activeProject,
        points,
        spans,
        fences,
        annotations,
        photos,
        prunings,
        serviceDrops,
        clearances,
        manualSketches,
        vectorDrawings,
        technicalSections,
        highwayOccupations,
        transmissionCrossings,
        cemigBlocks,
        croquiSnapshotDataUrl: croquiSnapshot ?? undefined,
      };
      if (action === 'EXPORT_DXF') {
        try {
          const dxfText = generateDxfString(bundle);
          const filename = buildServiceExportFilename(activeProject.name, 'CROQUI_CEMIG', 'dxf');
          const res = await exportTextFileNativeOrWeb(dxfText, filename, 'application/dxf;charset=utf-8');
          showToast(`DXF salvo: ${res.savedPath ?? filename}`);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Exportação DXF cancelada.');
        }
        return;
      }
      if (action === 'EXPORT_PDF') {
        try {
          const pdfBlob = generatePdfBlob(bundle);
          const filename = buildServiceExportFilename(activeProject.name, 'RELATORIO_CEMIG', 'pdf');
          const res = await exportFileNativeOrWeb({ filename, blob: pdfBlob, mimeType: 'application/pdf' });
          showToast(`PDF salvo: ${res.savedPath ?? filename}`);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Exportação PDF cancelada.');
        }
      }
    });
  });

  const handleMergeHavocPackageFile = async (file: File) => {
    if (!activeProject) return;
    try {
      const summary = await mergeHavocArchiveFile(activeProject.id, file);
      const all = await db.projects.toArray();
      setProjects(all);
      await loadProjectData(activeProject.id);
      showToast(formatHavocImportSummaryMessage(summary));
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : String(err || 'Erro ao mesclar pacote .havoc.'),
      );
    }
  };

  const syncPruningChange = useCallback(
    (pd: PruningRecord, op: 'upsert' | 'delete') => {
      const lightPd: PruningRecord = {
        ...pd,
        photoDataUrl: undefined,
        photoThumbnailDataUrl: undefined,
        photoLocalFileUri: undefined,
        photos: (pd.photos ?? []).map((ph) => ({
          ...ph,
          dataUrl: '',
          thumbnailDataUrl: undefined,
          localFileUri: undefined,
          displayUrl: undefined,
        })),
      };
      emitLocalDelta(
        'CANVAS_UPDATE',
        op === 'delete'
          ? {
              entity: 'pruning',
              op: 'delete',
              id: pd.id,
              updatedAt: Date.now(),
            }
          : {
              entity: 'pruning',
              op: 'upsert',
              item: lightPd,
              updatedAt: Date.now(),
            },
        pd.projectId,
      );
      if (
        op === 'upsert' &&
        syncRoleRef.current === 'CLIENT' &&
        clientConnectionRef.current
      ) {
        const { hostUrl, roomCode } = clientConnectionRef.current;
        const descriptors = collectPruningSyncPhotoDescriptors(pd.projectId, [pd]);
        if (descriptors.length > 0) {
          void (async () => {
            for (const desc of descriptors) {
              try {
                await uploadSinglePruningPhotoAndSignal(hostUrl, roomCode, desc);
              } catch {
                // retry on next sync
              }
              await new Promise<void>((r) => setTimeout(r, 40));
            }
          })();
        }
      }
    },
    [emitLocalDelta],
  );

  const handleMovePruning = async (
    pruningId: string,
    lat: number,
    lng: number,
    elev?: number,
  ) => {
    if (!activeProject) return;
    const target = prunings.find((p) => p.id === pruningId);
    if (!target) return;
    const utm = latLngToUtm(lat, lng, activeProject.utmZone);
    const updated: PruningRecord = {
      ...target,
      lat,
      lng,
      easting: utm.easting,
      northing: utm.northing,
      elevation: elev ?? target.elevation,
      updatedAt: new Date().toISOString(),
    };
    await db.prunings.put(updated);
    setPrunings((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    syncPruningChange(updated, 'upsert');
    showToast(`${updated.code} reposicionada!`);
  };

  const handleUpdatePruning = async (updated: PruningRecord) => {
    const stamped: PruningRecord = {
      ...updated,
      updatedAt: new Date().toISOString(),
    };
    await db.prunings.put(stamped);
    setPrunings((prev) => prev.map((p) => (p.id === stamped.id ? stamped : p)));
    syncPruningChange(stamped, 'upsert');
    const pruningPhotoNames = getPruningPhotos(stamped).map(
      (ph) => ph.fileName || `PRUNING_${ph.id}.jpg`,
    );
    if (pruningPhotoNames.length > 0) {
      void markProjectPhotoAdded(stamped.projectId, pruningPhotoNames).catch(() => {});
    } else {
      void markProjectLocalEdit(stamped.projectId).catch(() => {});
    }
    showToast(`Fotos/dados da poda ${stamped.code} salvos!`);
  };

  const handleUpdateAnnotation = async (updated: CroquiAnnotation) => {
    await db.croquiAnnotations.put(updated);
    setAnnotations((prev) =>
      prev.map((a) => (a.id === updated.id ? updated : a)),
    );
    emitLocalDelta(
      'CANVAS_UPDATE',
      {
        entity: 'annotation',
        op: 'upsert',
        item: updated,
        updatedAt: Date.now(),
      } satisfies CanvasUpdatePayload,
      updated.projectId,
    );
    showToast('Texto do croqui atualizado!');
  };

  const handleUploadDemFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const lower = file.name.toLowerCase();
      const t = getLiveTelemetry();
      const grid = lower.endsWith('.hgt')
        ? parseHgtBuffer(buf, file.name, {
            minLat: Math.floor(t.lat),
            minLng: Math.floor(t.lng),
          })
        : await parseGeoTiffBuffer(buf, file.name, {
            lat: t.lat,
            lng: t.lng,
          });
      hasCustomDemRef.current = true;
      setDem(grid);
      showToast(`MDE "${grid.name}" carregado (${grid.minElev}m–${grid.maxElev}m)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao ler MDE.');
    }
  };

  const handleUploadMbTilesFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      if (mbtiles) mbtiles.close();
      const archive = await openMbTilesArchive(buf, file.name);
      setMbtiles(archive);
      await updateSettings({ baseLayer: 'MBTILES' });
      if (archive.bounds) {
        const [w, s, e, n] = archive.bounds;
        setFocusLatLng({ lat: (s + n) / 2, lng: (w + e) / 2 });
      }
      showToast(`MBTiles offline "${archive.name}" ativado!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao abrir MBTiles.');
    }
  };

  const handleSavePoint = async (
    point: SurveyPoint,
    pointPhotos: FieldPhoto[],
    deletedPhotoIds: string[],
  ) => {
    const existingPt = await db.points.get(point.id);
    const existingDbPhotos = await db.photos
      .where('pointId')
      .equals(point.id)
      .toArray();
    const photoMap = new Map<string, FieldPhoto>();
    for (const dbPh of existingDbPhotos) {
      if (!deletedPhotoIds.includes(dbPh.id)) {
        photoMap.set(dbPh.id, dbPh);
      }
    }
    for (const np of pointPhotos) {
      if (!deletedPhotoIds.includes(np.id)) {
        photoMap.set(np.id, np);
      }
    }
    const activePointPhotos = Array.from(photoMap.values());

    const pointRenumbered = Boolean(
      existingPt &&
        (existingPt.code !== point.code ||
          existingPt.sequenceNumber !== point.sequenceNumber),
    );
    const hasStalePhotoCode = activePointPhotos.some(
      (ph) => ph.watermark?.pointCode !== point.code,
    );

    let finalPointPhotos = pointPhotos;
    let syncedAllPointPhotos: FieldPhoto[] | null = null;
    let syncedPhotoRefs: PointPhotoRef[] | null = null;
    let restampedCount = 0;

    if (
      (pointRenumbered || hasStalePhotoCode) &&
      activePointPhotos.length > 0 &&
      activeProject
    ) {
      const syncResult = await syncPointPhotosWatermark({
        point,
        project: activeProject,
        photos: activePointPhotos,
        technicianName:
          settings.defaultSurveyorProfile?.fullName ||
          activeProject.surveyor?.fullName ||
          activeProject.responsibleEngineer ||
          undefined,
      });
      syncedAllPointPhotos = syncResult.photos;
      syncedPhotoRefs = syncResult.photoRefs;
      restampedCount = syncResult.restampedCount;
      finalPointPhotos = syncResult.photos;
    }

    const mergedPhotoRefs =
      syncedPhotoRefs && syncedPhotoRefs.length > 0
        ? syncedPhotoRefs
        : [...(point.photos ?? existingPt?.photos ?? [])].filter(
            (ref) => !deletedPhotoIds.includes(ref.id),
          );
    if (!syncedPhotoRefs) {
      for (const np of finalPointPhotos) {
        if (
          np.fileName &&
          np.relativePath &&
          !mergedPhotoRefs.some((r) => r.id === np.id)
        ) {
          mergedPhotoRefs.push({
            id: np.id,
            fileName: np.fileName,
            relativePath: np.relativePath,
            timestamp: np.createdAt,
            lat: np.watermark.lat,
            lng: np.watermark.lng,
          });
        }
      }
    }
    const finalPoint: SurveyPoint = {
      ...point,
      photos: mergedPhotoRefs.length > 0 ? mergedPhotoRefs : point.photos,
    };

    await db.points.put(finalPoint);
    if (finalPointPhotos.length > 0) {
      await db.photos.bulkPut(finalPointPhotos);
      const photoNamesForDrive: string[] = [];
      for (const np of finalPointPhotos) {
        photoNamesForDrive.push(np.fileName || `POINT_${np.id}.jpg`);
        if (np.fileName && np.relativePath) {
          enqueueMediaSync({
            serviceId: finalPoint.projectId,
            pointId: finalPoint.id,
            photoId: np.id,
            fileName: np.fileName,
            relativePath: np.relativePath,
          });
        }
      }
      void markProjectPhotoAdded(finalPoint.projectId, photoNamesForDrive).catch(() => {});
    }
    if (deletedPhotoIds.length > 0) {
      await db.photos.bulkDelete(deletedPhotoIds);
    }
    setPoints((prev) => {
      const exists = prev.some((p) => p.id === finalPoint.id);
      return exists
        ? prev.map((p) => (p.id === finalPoint.id ? finalPoint : p))
        : [...prev, finalPoint];
    });
    setPhotos((prev) => {
      const updatedMap = new Map(
        (syncedAllPointPhotos ?? finalPointPhotos).map((p) => [p.id, p]),
      );
      const kept = prev.filter(
        (ph) => !deletedPhotoIds.includes(ph.id) && !updatedMap.has(ph.id),
      );
      return [...Array.from(updatedMap.values()), ...kept];
    });
    await saveFullServiceSnapshotToDisk(finalPoint.projectId);
    if (syncRoleRef.current === 'CLIENT' && clientConnectionRef.current) {
      void flushPendingMediaSync(
        clientConnectionRef.current.hostUrl,
        clientConnectionRef.current.roomCode,
      ).catch(() => 0);
    }
    emitLocalDelta('POINT_UPSERT', finalPoint, finalPoint.projectId);
    void autoFillProjectCityFromCoords(
      finalPoint.projectId,
      finalPoint.lat,
      finalPoint.lng,
    );
    showToast(
      restampedCount > 0
        ? `Ponto ${finalPoint.code} e marca d'água de ${restampedCount} foto(s) atualizados`
        : `Ponto e ${finalPointPhotos.length} foto(s) salvos com sucesso`,
    );
  };

  const handleDeletePoint = async (pointId: string) => {
    await db.points.delete(pointId);
    const linkedSpans = spans
      .filter((s) => s.fromPointId === pointId || s.toPointId === pointId)
      .map((s) => s.id);
    if (linkedSpans.length > 0) await db.spans.bulkDelete(linkedSpans);
    const linkedFences = fences
      .filter((f) => f.fromPointId === pointId || f.toPointId === pointId)
      .map((f) => f.id);
    if (linkedFences.length > 0) await db.fences.bulkDelete(linkedFences);
    setPoints((prev) => prev.filter((p) => p.id !== pointId));
    setSpans((prev) => prev.filter((s) => !linkedSpans.includes(s.id)));
    setFences((prev) => prev.filter((f) => !linkedFences.includes(f.id)));
    emitLocalDelta('POINT_DELETE', { pointId });
    for (const sid of linkedSpans) {
      emitLocalDelta('CANVAS_UPDATE', {
        entity: 'span',
        op: 'delete',
        id: sid,
        updatedAt: Date.now(),
      } satisfies CanvasUpdatePayload);
    }
    for (const fid of linkedFences) {
      emitLocalDelta('CANVAS_UPDATE', {
        entity: 'fence',
        op: 'delete',
        id: fid,
        updatedAt: Date.now(),
      } satisfies CanvasUpdatePayload);
    }
  };

  const handleMovePoint = async (
    pointId: string,
    lat: number,
    lng: number,
    elev?: number,
  ) => {
    if (!activeProject) return;
    const existing = points.find((p) => p.id === pointId);
    if (!existing) return;
    const { updatedPoint, updatedSpans } = recalculatePointMove(
      existing,
      lat,
      lng,
      elev ?? null,
      activeProject.utmZone,
      spans,
      points,
    );
    await db.points.put(updatedPoint);
    if (updatedSpans.length > 0) {
      await db.spans.bulkPut(updatedSpans);
    }
    const nextPointMap = new Map(points.map((p) => [p.id, p]));
    nextPointMap.set(updatedPoint.id, updatedPoint);
    const updatedFences: FenceRecord[] = [];
    for (const fn of fences) {
      if (fn.fromPointId !== pointId && fn.toPointId !== pointId) continue;
      const a = nextPointMap.get(fn.fromPointId);
      const b = nextPointMap.get(fn.toPointId);
      if (a && b) {
        updatedFences.push({
          ...fn,
          lengthM: Number(utmDistanceM(a, b).toFixed(2)),
        });
      }
    }
    if (updatedFences.length > 0) {
      await db.fences.bulkPut(updatedFences);
      const fMap = new Map(updatedFences.map((f) => [f.id, f]));
      setFences((prev) => prev.map((f) => fMap.get(f.id) ?? f));
    }
    setPoints((prev) =>
      prev.map((p) => (p.id === updatedPoint.id ? updatedPoint : p)),
    );
    if (updatedSpans.length > 0) {
      const spanMap = new Map(updatedSpans.map((s) => [s.id, s]));
      setSpans((prev) => prev.map((s) => spanMap.get(s.id) ?? s));
    }
    emitLocalDelta('POINT_UPSERT', updatedPoint, updatedPoint.projectId);
    for (const sp of updatedSpans) {
      emitLocalDelta(
        'CANVAS_UPDATE',
        {
          entity: 'span',
          op: 'upsert',
          item: sp,
          updatedAt: Date.now(),
        } satisfies CanvasUpdatePayload,
        sp.projectId,
      );
    }
    for (const fn of updatedFences) {
      emitLocalDelta(
        'CANVAS_UPDATE',
        {
          entity: 'fence',
          op: 'upsert',
          item: fn,
          updatedAt: Date.now(),
        } satisfies CanvasUpdatePayload,
        fn.projectId,
      );
    }
    showToast(
      `${updatedPoint.code} reposicionado!${updatedSpans.length ? ` ${updatedSpans.length} vão(s) recalculado(s).` : ''}`,
    );
  };

  const handleCapturePruningAt = (target: CapturedCoordTarget) => {
    setPendingPruningCoord(target);
    setFieldSubTab('PRUNING');
    setActiveTab('FIELD');
    showToast('Coordenada da árvore enviada para Podas!');
  };

  const handleCaptureClearanceVertices = (seed: ClearanceDraftSeed) => {
    setPendingClearanceSeed(seed);
    setFieldSubTab('CLEARANCE');
    setActiveTab('FIELD');
    showToast('Vértices / âncora enviados para Afastamento!');
  };

  const handleExecuteVoiceCommand = async (
    cmd: ParsedVoiceCommand,
  ): Promise<string> => {
    if (!activeProject) return '';

    if (cmd.action === 'ADD_FENCE' && cmd.fenceFrom && cmd.fenceTo) {
      const a = points.find((p) => p.sequenceNumber === cmd.fenceFrom);
      const b = points.find((p) => p.sequenceNumber === cmd.fenceTo);
      if (a && b) {
        const fence: FenceRecord = {
          id: `fence-${Date.now()}`,
          projectId: activeProject.id,
          fromPointId: a.id,
          toPointId: b.id,
          fenceType: cmd.fenceType ?? 'FAF',
          wireCount: cmd.wireCount ?? 5,
          status: cmd.status ?? 'EXISTENTE',
          lengthM: Number(utmDistanceM(a, b).toFixed(2)),
          createdAt: new Date().toISOString(),
        };
        await db.fences.put(fence);
        setFences((prev) => [...prev, fence]);
        emitLocalDelta(
          'CANVAS_UPDATE',
          {
            entity: 'fence',
            op: 'upsert',
            item: fence,
            updatedAt: Date.now(),
          } satisfies CanvasUpdatePayload,
          fence.projectId,
        );
        return `${fence.wireCount}${fence.fenceType} (${a.code} ↔ ${b.code})`;
      }
    }

    if (cmd.action === 'CONNECT_SPAN' && cmd.spanFrom && cmd.spanTo) {
      const a = points.find((p) => p.sequenceNumber === cmd.spanFrom);
      const b = points.find((p) => p.sequenceNumber === cmd.spanTo);
      if (a && b) {
        const existingSpan = spans.find(
          (s) =>
            (s.fromPointId === a.id && s.toPointId === b.id) ||
            (s.fromPointId === b.id && s.toPointId === a.id),
        );
        const span: NetworkSpan = {
          id: existingSpan?.id ?? `span-${Date.now()}`,
          projectId: activeProject.id,
          fromPointId: existingSpan?.fromPointId ?? a.id,
          toPointId: existingSpan?.toPointId ?? b.id,
          status: cmd.status ?? existingSpan?.status ?? 'IMPLANTAR',
          networkType: cmd.networkType ?? existingSpan?.networkType ?? 'MT_BT',
          cableMt: cmd.cableMt ?? existingSpan?.cableMt,
          cableBt: cmd.cableBt ?? existingSpan?.cableBt,
          cableType: cmd.cableType ?? existingSpan?.cableType ?? '3x1/0 AWG CAA',
          lengthM: Number(utmDistanceM(a, b).toFixed(2)),
          createdAt: existingSpan?.createdAt ?? new Date().toISOString(),
        };
        await db.spans.put(span);
        setSpans((prev) =>
          existingSpan
            ? prev.map((s) => (s.id === span.id ? span : s))
            : [...prev, span],
        );
        emitLocalDelta(
          'CANVAS_UPDATE',
          {
            entity: 'span',
            op: 'upsert',
            item: span,
            updatedAt: Date.now(),
          } satisfies CanvasUpdatePayload,
          span.projectId,
        );
        return `${a.code} → ${b.code}`;
      }
    }

    const seq =
      cmd.pointNumber ?? findNextAvailablePointSequence(points);
    const existing = points.find((p) => p.sequenceNumber === seq);
    const now = new Date().toISOString();

    const t = getLiveTelemetry();
    // Slightly offset each voice-created new point if GPS didn't move yet
    const lat = existing
      ? existing.lat
      : Number((t.lat + (seq - 1) * 0.00018).toFixed(7));
    const lng = existing
      ? existing.lng
      : Number((t.lng + (seq - 1) * 0.00014).toFixed(7));
    const utm = latLngToUtm(lat, lng, activeProject.utmZone);
    const elev = sampleElevation(dem, lat, lng) ?? t.elevation;

    const pt: SurveyPoint = {
      id: existing?.id ?? `pt-voice-${Date.now()}`,
      projectId: activeProject.id,
      code: existing?.code ?? `PT-${String(seq).padStart(3, '0')}`,
      sequenceNumber: seq,
      lat,
      lng,
      easting: utm.easting,
      northing: utm.northing,
      utmZone: utm.zone,
      utmHemisphere: utm.hemisphere,
      elevation: elev,
      elevationSource: t.elevationSource,
      accuracyM: t.accuracyM,
      fixQuality: t.fixQuality,
      azimuthDeg: t.headingDeg,
      status: cmd.status ?? existing?.status ?? 'IMPLANTAR',
      poleType: cmd.poleType ?? existing?.poleType ?? 'CIRCULAR',
      poleHeightM: cmd.poleHeightM ?? existing?.poleHeightM ?? 11,
      poleLoadDaN: cmd.poleLoadDaN ?? existing?.poleLoadDaN ?? 300,
      structureMt: cmd.structureMt ?? existing?.structureMt,
      structureBt: cmd.structureBt ?? existing?.structureBt,
      luminaireType: cmd.luminaireType ?? existing?.luminaireType,
      luminairePowerW: cmd.luminairePowerW ?? existing?.luminairePowerW,
      transformerKva: cmd.transformerKva ?? existing?.transformerKva,
      hasSurgeArrester:
        cmd.hasSurgeArrester ??
        existing?.hasSurgeArrester ??
        Boolean(cmd.transformerKva ?? existing?.transformerKva),
      switchType: cmd.switchType ?? existing?.switchType,
      guyWire: cmd.guyWire ?? existing?.guyWire,
      guyWireType: cmd.guyWireType ?? existing?.guyWireType,
      notes: cmd.notes ?? existing?.notes ?? '',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await db.points.put(pt);
    setPoints((prev) =>
      existing ? prev.map((p) => (p.id === pt.id ? pt : p)) : [...prev, pt],
    );
    emitLocalDelta('POINT_UPSERT', pt, pt.projectId);

    // Auto-connect from previous sequence point if creating a new point
    if (!existing && seq > 1) {
      const prevPt = points.find((p) => p.sequenceNumber === seq - 1);
      if (prevPt) {
        const span: NetworkSpan = {
          id: `span-v-${Date.now()}`,
          projectId: activeProject.id,
          fromPointId: prevPt.id,
          toPointId: pt.id,
          status: pt.status,
          networkType: 'MT_BT',
          cableType: '3x1/0 AWG CAA + Multiplex 70mm²',
          lengthM: Number(utmDistanceM(prevPt, pt).toFixed(2)),
          createdAt: now,
        };
        await db.spans.put(span);
        setSpans((prev) => [...prev, span]);
        emitLocalDelta(
          'CANVAS_UPDATE',
          {
            entity: 'span',
            op: 'upsert',
            item: span,
            updatedAt: Date.now(),
          } satisfies CanvasUpdatePayload,
          span.projectId,
        );
      }
    }

    return pt.code;
  };

  const handleToggleTrackRecording = async () => {
    if (!activeProject) return;
    if (!isRecordingTrack) {
      const t = getLiveTelemetry();
      setActiveTrackPoints([
        {
          lat: t.lat,
          lng: t.lng,
          elevation: t.elevation,
          accuracyM: t.accuracyM,
          timestamp: new Date().toISOString(),
        },
      ]);
      setIsRecordingTrack(true);
      showToast('Gravação de trajeto GNSS iniciada.');
    } else {
      setIsRecordingTrack(false);
      if (activeTrackPoints.length >= 2) {
        let total = 0;
        for (let i = 0; i < activeTrackPoints.length - 1; i++) {
          total += haversineDistanceM(
            activeTrackPoints[i],
            activeTrackPoints[i + 1],
          );
        }
        const tr: GnssTrack = {
          id: `trk-${Date.now()}`,
          projectId: activeProject.id,
          name: `Trajeto ${new Date().toLocaleTimeString('pt-BR')}`,
          points: activeTrackPoints,
          totalDistanceM: Number(total.toFixed(1)),
          startedAt: activeTrackPoints[0].timestamp,
          endedAt: new Date().toISOString(),
        };
        await db.tracks.put(tr);
        setTracks((prev) => [...prev, tr]);
        showToast(`Trajeto salvo (${tr.totalDistanceM}m).`);
      }
      setActiveTrackPoints([]);
    }
  };

  const handleOpenAddPointHere = useCallback(() => {
    const t = getLiveTelemetry();
    setEditingPoint(null);
    setCaptureLatLng({
      lat: t.lat,
      lng: t.lng,
      elevation: t.elevation,
    });
    setCaptureModalOpen(true);
  }, []);

  const handleOpenEditPoint = useCallback((pt: SurveyPoint) => {
    setEditingPoint(pt);
    setCaptureLatLng(null);
    setCaptureModalOpen(true);
  }, []);

  const handleFocusPointOnMap = useCallback((pt: SurveyPoint) => {
    setFocusLatLng({ lat: pt.lat, lng: pt.lng });
    setActiveTab('MAP');
  }, []);

  const handleClearFocusLatLng = useCallback(() => {
    setFocusLatLng(null);
  }, []);

  const nextSeq = useMemo(
    () => findNextAvailablePointSequence(points),
    [points],
  );

  const croquiHandlersRef = useRef({
    onUpdateSatelliteProvider: (_prov: SatelliteProvider) => {},
    onUpdateProjectCroquiSettings: (_patch: Partial<ProjectCroquiSettings>) => {},
    onQuickVoiceCapture: () => {},
    onAddSpan: async (_sp: NetworkSpan) => {},
    onUpdateSpan: async (_sp: NetworkSpan) => {},
    onDeleteSpan: async (_id: string) => {},
    onAddFence: async (_fn: FenceRecord) => {},
    onUpdateFence: async (_fn: FenceRecord) => {},
    onDeleteFence: async (_id: string) => {},
    onAddAnnotation: async (_ann: CroquiAnnotation) => {},
    onUpdateAnnotation: async (_ann: CroquiAnnotation) => {},
    onDeleteAnnotation: async (_id: string) => {},
    onSelectPoint: (_pt: SurveyPoint) => {},
    onCapturePointAt: (
      _lat: number,
      _lng: number,
      _elev?: number,
      _options?: {
        fixQuality?: GnssFixQuality;
        accuracyM?: number;
        elevationSource?: ElevationSource;
      },
    ) => {},
    onMovePoint: async (
      _pointId: string,
      _lat: number,
      _lng: number,
      _elev?: number,
    ) => {},
    onMovePruning: async (
      _pruningId: string,
      _lat: number,
      _lng: number,
      _elev?: number,
    ) => {},
    onCapturePruningAt: (_target: CapturedCoordTarget) => {},
    onCaptureClearanceVertices: (_seed: ClearanceDraftSeed) => {},
    onSaveCroquiSnapshot: (_png: string) => {},
    onAddManualSketch: async (_sk: ManualSketchRecord) => {},
    onUpdateManualSketch: async (_sk: ManualSketchRecord) => {},
    onDeleteManualSketch: async (_id: string) => {},
    onAddVectorDrawing: async (_stroke: VectorDrawingStroke) => {},
    onDeleteVectorDrawing: async (_id: string) => {},
    onAddTechnicalSection: async (_sec: TechnicalSectionRecord) => {},
    onDeleteTechnicalSection: async (_id: string) => {},
    onAddCemigBlock: async (_blk: PlacedCemigBlock) => {},
    onUpdateCemigBlock: async (_blk: PlacedCemigBlock) => {},
    onDeleteCemigBlock: async (_id: string) => {},
    onUpdatePointBlockTransform: async (
      _pointId: string,
      _patch: Partial<SurveyPoint>,
    ) => {},
    onOpenClearance: () => {},
  });

  croquiHandlersRef.current = {
    onUpdateSatelliteProvider: (prov) => void updateSettings({ satelliteProvider: prov }),
    onUpdateProjectCroquiSettings: (patch) => void handleUpdateProjectCroquiSettings(patch),
    onQuickVoiceCapture: () => void handleOpenQuickVoice(),
    onAddSpan: async (sp) => {
      await db.spans.put(sp);
      setSpans((prev) => [...prev, sp]);
      emitLocalDelta(
        'CANVAS_UPDATE',
        { entity: 'span', op: 'upsert', item: sp, updatedAt: Date.now() } satisfies CanvasUpdatePayload,
        sp.projectId,
      );
    },
    onUpdateSpan: async (sp) => {
      await db.spans.put(sp);
      setSpans((prev) => prev.map((s) => (s.id === sp.id ? sp : s)));
      emitLocalDelta(
        'CANVAS_UPDATE',
        { entity: 'span', op: 'upsert', item: sp, updatedAt: Date.now() } satisfies CanvasUpdatePayload,
        sp.projectId,
      );
      showToast('Condutores BT/MT do vão atualizados!');
    },
    onDeleteSpan: async (id) => {
      await db.spans.delete(id);
      setSpans((prev) => prev.filter((s) => s.id !== id));
      emitLocalDelta('CANVAS_UPDATE', {
        entity: 'span',
        op: 'delete',
        id,
        updatedAt: Date.now(),
      } satisfies CanvasUpdatePayload);
    },
    onAddFence: async (fn) => {
      await db.fences.put(fn);
      setFences((prev) => [...prev, fn]);
      emitLocalDelta(
        'CANVAS_UPDATE',
        { entity: 'fence', op: 'upsert', item: fn, updatedAt: Date.now() } satisfies CanvasUpdatePayload,
        fn.projectId,
      );
      showToast(`Cerca ${fn.wireCount}${fn.fenceType} lançada!`);
    },
    onUpdateFence: async (fn) => {
      await db.fences.put(fn);
      setFences((prev) => prev.map((f) => (f.id === fn.id ? fn : f)));
      emitLocalDelta(
        'CANVAS_UPDATE',
        { entity: 'fence', op: 'upsert', item: fn, updatedAt: Date.now() } satisfies CanvasUpdatePayload,
        fn.projectId,
      );
      showToast('Cerca atualizada!');
    },
    onDeleteFence: async (id) => {
      await db.fences.delete(id);
      setFences((prev) => prev.filter((f) => f.id !== id));
      emitLocalDelta('CANVAS_UPDATE', {
        entity: 'fence',
        op: 'delete',
        id,
        updatedAt: Date.now(),
      } satisfies CanvasUpdatePayload);
    },
    onAddAnnotation: async (ann) => {
      await db.croquiAnnotations.put(ann);
      setAnnotations((prev) => [...prev, ann]);
      emitLocalDelta(
        'CANVAS_UPDATE',
        { entity: 'annotation', op: 'upsert', item: ann, updatedAt: Date.now() } satisfies CanvasUpdatePayload,
        ann.projectId,
      );
    },
    onUpdateAnnotation: handleUpdateAnnotation,
    onDeleteAnnotation: async (id) => {
      await db.croquiAnnotations.delete(id);
      setAnnotations((prev) => prev.filter((a) => a.id !== id));
      emitLocalDelta('CANVAS_UPDATE', {
        entity: 'annotation',
        op: 'delete',
        id,
        updatedAt: Date.now(),
      } satisfies CanvasUpdatePayload);
    },
    onSelectPoint: (pt) => {
      setEditingPoint(pt);
      setCaptureLatLng(null);
      setCaptureModalOpen(true);
    },
    onCapturePointAt: (lat, lng, elev, options) => {
      setEditingPoint(null);
      setCaptureLatLng({ lat, lng, elevation: elev, ...options });
      setCaptureModalOpen(true);
    },
    onMovePoint: handleMovePoint,
    onMovePruning: handleMovePruning,
    onCapturePruningAt: handleCapturePruningAt,
    onCaptureClearanceVertices: handleCaptureClearanceVertices,
    onSaveCroquiSnapshot: (png) => setCroquiSnapshot(png),
    onAddManualSketch: async (sk) => {
      await db.manualSketches.put(sk);
      setManualSketches((prev) => [...prev, sk]);
      showToast(`Croqui manual "${sk.title}" vinculado!`);
    },
    onUpdateManualSketch: async (sk) => {
      await db.manualSketches.put(sk);
      setManualSketches((prev) => prev.map((x) => (x.id === sk.id ? sk : x)));
    },
    onDeleteManualSketch: async (id) => {
      await db.manualSketches.delete(id);
      setManualSketches((prev) => prev.filter((x) => x.id !== id));
    },
    onAddVectorDrawing: async (stroke) => {
      await db.vectorDrawings.put(stroke);
      setVectorDrawings((prev) => [...prev, stroke]);
      emitLocalDelta(
        'CANVAS_UPDATE',
        { entity: 'vectorDrawing', op: 'upsert', item: stroke, updatedAt: Date.now() } satisfies CanvasUpdatePayload,
        stroke.projectId,
      );
    },
    onDeleteVectorDrawing: async (id) => {
      await db.vectorDrawings.delete(id);
      setVectorDrawings((prev) => prev.filter((v) => v.id !== id));
      emitLocalDelta('CANVAS_UPDATE', {
        entity: 'vectorDrawing',
        op: 'delete',
        id,
        updatedAt: Date.now(),
      } satisfies CanvasUpdatePayload);
    },
    onAddTechnicalSection: async (sec) => {
      await db.technicalSections.put(sec);
      setTechnicalSections((prev) => [...prev, sec]);
      showToast(`${sec.label} gerado!`);
    },
    onDeleteTechnicalSection: async (id) => {
      await db.technicalSections.delete(id);
      setTechnicalSections((prev) => prev.filter((s) => s.id !== id));
    },
    onAddCemigBlock: async (blk) => {
      await db.cemigBlocks.put(blk);
      setCemigBlocks((prev) => [...prev, blk]);
      emitLocalDelta(
        'CANVAS_UPDATE',
        { entity: 'cemigBlock', op: 'upsert', item: blk, updatedAt: Date.now() } satisfies CanvasUpdatePayload,
        blk.projectId,
      );
      showToast(`Bloco ${blk.kind} inserido no croqui!`);
    },
    onUpdateCemigBlock: async (blk) => {
      await db.cemigBlocks.put(blk);
      setCemigBlocks((prev) => prev.map((b) => (b.id === blk.id ? blk : b)));
      emitLocalDelta(
        'CANVAS_UPDATE',
        { entity: 'cemigBlock', op: 'upsert', item: blk, updatedAt: Date.now() } satisfies CanvasUpdatePayload,
        blk.projectId,
      );
    },
    onDeleteCemigBlock: async (id) => {
      await db.cemigBlocks.delete(id);
      setCemigBlocks((prev) => prev.filter((b) => b.id !== id));
      emitLocalDelta('CANVAS_UPDATE', {
        entity: 'cemigBlock',
        op: 'delete',
        id,
        updatedAt: Date.now(),
      } satisfies CanvasUpdatePayload);
    },
    onUpdatePointBlockTransform: async (pointId, patch) => {
      const target = points.find((p) => p.id === pointId);
      if (!target) return;
      const updated: SurveyPoint = {
        ...target,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      await db.points.put(updated);
      setPoints((prev) => prev.map((p) => (p.id === pointId ? updated : p)));
      emitLocalDelta('POINT_UPSERT', updated, updated.projectId);
    },
    onOpenClearance: () => {
      setFieldSubTab('CLEARANCE');
      setActiveTab('FIELD');
    },
  };

  const croquiCallbacks = useMemo(
    () => ({
      onUpdateSatelliteProvider: (prov: SatelliteProvider) =>
        croquiHandlersRef.current.onUpdateSatelliteProvider(prov),
      onUpdateProjectCroquiSettings: (patch: Partial<ProjectCroquiSettings>) =>
        croquiHandlersRef.current.onUpdateProjectCroquiSettings(patch),
      onQuickVoiceCapture: () => croquiHandlersRef.current.onQuickVoiceCapture(),
      onAddSpan: (sp: NetworkSpan) => croquiHandlersRef.current.onAddSpan(sp),
      onUpdateSpan: (sp: NetworkSpan) => croquiHandlersRef.current.onUpdateSpan(sp),
      onDeleteSpan: (id: string) => croquiHandlersRef.current.onDeleteSpan(id),
      onAddFence: (fn: FenceRecord) => croquiHandlersRef.current.onAddFence(fn),
      onUpdateFence: (fn: FenceRecord) => croquiHandlersRef.current.onUpdateFence(fn),
      onDeleteFence: (id: string) => croquiHandlersRef.current.onDeleteFence(id),
      onAddAnnotation: (ann: CroquiAnnotation) => croquiHandlersRef.current.onAddAnnotation(ann),
      onUpdateAnnotation: (ann: CroquiAnnotation) => croquiHandlersRef.current.onUpdateAnnotation(ann),
      onDeleteAnnotation: (id: string) => croquiHandlersRef.current.onDeleteAnnotation(id),
      onSelectPoint: (pt: SurveyPoint) => croquiHandlersRef.current.onSelectPoint(pt),
      onCapturePointAt: (
        lat: number,
        lng: number,
        elev?: number,
        options?: {
          fixQuality?: GnssFixQuality;
          accuracyM?: number;
          elevationSource?: ElevationSource;
        },
      ) => croquiHandlersRef.current.onCapturePointAt(lat, lng, elev, options),
      onMovePoint: (pointId: string, lat: number, lng: number, elev?: number) =>
        croquiHandlersRef.current.onMovePoint(pointId, lat, lng, elev),
      onMovePruning: (pruningId: string, lat: number, lng: number, elev?: number) =>
        croquiHandlersRef.current.onMovePruning(pruningId, lat, lng, elev),
      onCapturePruningAt: (target: CapturedCoordTarget) =>
        croquiHandlersRef.current.onCapturePruningAt(target),
      onCaptureClearanceVertices: (seed: ClearanceDraftSeed) =>
        croquiHandlersRef.current.onCaptureClearanceVertices(seed),
      onSaveCroquiSnapshot: (png: string) => croquiHandlersRef.current.onSaveCroquiSnapshot(png),
      onAddManualSketch: (sk: ManualSketchRecord) => croquiHandlersRef.current.onAddManualSketch(sk),
      onUpdateManualSketch: (sk: ManualSketchRecord) =>
        croquiHandlersRef.current.onUpdateManualSketch(sk),
      onDeleteManualSketch: (id: string) => croquiHandlersRef.current.onDeleteManualSketch(id),
      onAddVectorDrawing: (stroke: VectorDrawingStroke) =>
        croquiHandlersRef.current.onAddVectorDrawing(stroke),
      onDeleteVectorDrawing: (id: string) => croquiHandlersRef.current.onDeleteVectorDrawing(id),
      onAddTechnicalSection: (sec: TechnicalSectionRecord) =>
        croquiHandlersRef.current.onAddTechnicalSection(sec),
      onDeleteTechnicalSection: (id: string) =>
        croquiHandlersRef.current.onDeleteTechnicalSection(id),
      onAddCemigBlock: (blk: PlacedCemigBlock) => croquiHandlersRef.current.onAddCemigBlock(blk),
      onUpdateCemigBlock: (blk: PlacedCemigBlock) =>
        croquiHandlersRef.current.onUpdateCemigBlock(blk),
      onDeleteCemigBlock: (id: string) => croquiHandlersRef.current.onDeleteCemigBlock(id),
      onUpdatePointBlockTransform: (pointId: string, patch: Partial<SurveyPoint>) =>
        croquiHandlersRef.current.onUpdatePointBlockTransform(pointId, patch),
      onOpenClearance: () => croquiHandlersRef.current.onOpenClearance(),
    }),
    [],
  );

  if (bootError) {
    return (
      <div className="h-screen w-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl border border-red-500/50 bg-slate-900 p-5 space-y-3 text-center">
          <h2 className="text-base font-black text-red-400">
            Falha ao Inicializar Banco Offline (Havoc)
          </h2>
          <p className="text-xs font-mono text-red-300 bg-slate-950 p-3 rounded-xl border border-slate-800 break-words">
            {bootError}
          </p>
          <div className="flex justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs"
            >
              Recarregar
            </button>
            <button
              type="button"
              onClick={async () => {
                await db.delete();
                window.location.reload();
              }}
              className="px-4 py-2 rounded-xl border border-red-500/40 text-red-300 font-bold text-xs"
            >
              Resetar Cache Local
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="h-[100dvh] w-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-6 text-center select-none">
        <div className="w-16 h-16 rounded-2xl bg-amber-500 text-slate-950 font-black text-3xl flex items-center justify-center shadow-2xl mb-4">
          H
        </div>
        <h1 className="text-xl font-black tracking-[0.22em] text-amber-400">
          HAVOC TOPOGRAFIA
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          Engenharia & Levantamento de Redes CEMIG • Offline-First
        </p>
        <div className="mt-6 text-[11px] font-bold text-sky-400 animate-pulse">
          CARREGANDO BANCO DE SERVIÇOS ISOLADOS...
        </div>
        <button
          type="button"
          onClick={() => setReady(true)}
          className="mt-4 px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-black text-xs shadow-lg hover:bg-amber-400 transition cursor-pointer"
        >
          Entrar Agora
        </button>
        <div className="mt-10 text-xs font-bold text-slate-300 border-t border-slate-800 pt-3">
          Desenvolvido por <span className="text-amber-400">Brayan Silva e Neudson Miranda</span>
        </div>
      </div>
    );
  }

  if (!activeProject || projects.length === 0) {
    return (
      <div className="h-[100dvh] w-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-6 text-center select-none">
        <div className="w-20 h-20 rounded-2xl bg-amber-500 text-slate-950 font-black text-4xl flex items-center justify-center shadow-2xl mb-5">
          H
        </div>
        <h1 className="text-2xl font-black tracking-[0.2em] text-amber-400">
          HAVOC
        </h1>
        <p className="text-xs text-slate-300 mt-1.5 max-w-md">
          Engenharia & Topografia de Redes • Padrão Técnico CEMIG (ND-2.1 / ND-2.2 / ND-2.7 / ND-2.9 / ND-3.1 / ND-3.2 / ND-5.1 / ND-5.2) • SIRGAS 2000 UTM 23S
        </p>
        <p className="text-xs text-slate-400 mt-4 max-w-sm">
          Nenhum serviço ou levantamento cadastrado neste dispositivo. Inicie uma nova obra para começar a levantar postes, vãos, podas e afastamentos.
        </p>
        <div className="mt-6 flex flex-col sm:flex-row items-center gap-3">
          <button
            type="button"
            onClick={() => setServicesModalOpen(true)}
            className="px-6 py-3.5 rounded-xl bg-amber-500 text-slate-950 font-black text-sm shadow-xl hover:bg-amber-400 transition cursor-pointer"
          >
            + Criar Novo Serviço / Levantamento
          </button>
        </div>
        <div className="mt-10 text-xs font-bold text-slate-400 border-t border-slate-800 pt-3">
          Havoc — Engenharia & Topografia de Redes | Desenvolvido por{' '}
          <span className="text-amber-400">Brayan Silva e Neudson Miranda</span>
        </div>

        {toast && (
          <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[1200] px-4 py-2 rounded-full bg-amber-500 text-slate-950 font-black text-xs shadow-lg max-w-[90vw] text-center">
            {toast}
          </div>
        )}

        <ServicesManagerModal
          isOpen={servicesModalOpen}
          activeProjectId={settings.activeProjectId}
          defaultSurveyor={settings.defaultSurveyorProfile}
          sunlightMode={settings.sunlightMode}
          isClientControlledByHost={syncRole === 'CLIENT'}
          wifiSyncRole={syncRole}
          wifiHostName={clientConnection?.hostDeviceName || driveOverview.wifiHostName}
          wifiDrivePaused={Boolean(driveOverview.wifiClientDrivePaused)}
          driveSignedIn={driveAuth.signedIn && !driveAuth.tokenExpired}
          driveCatalog={driveOverview.catalog}
          driveMetas={driveOverview.metas}
          driveExportQueue={driveOverview.exportQueue}
          driveBusy={driveOverview.isSyncing || driveOverview.isRefreshingCatalog}
          onRefreshDriveCatalog={async () => {
            await refreshDriveCatalog();
          }}
          onSyncProjectToDrive={async (projectId) => {
            const res = await uploadProjectToDrive(projectId);
            if (res.status === 'PAUSED_WIFI_CLIENT') {
              showToast(res.error || getWifiClientBlockedMessage());
            } else if (res.status === 'SYNCED') {
              showToast(
                res.mergedFromRemote
                  ? `Projeto mesclado por ponto e sincronizado no Drive (v${res.version})!`
                  : `Projeto sincronizado no Drive (v${res.version})!`,
              );
            } else if (res.status === 'QUEUED_OFFLINE') {
              showToast('Sem conexão: projeto marcado como Pendente de envio.');
            } else if (res.status === 'ERROR') {
              showToast(res.error || 'Erro ao sincronizar projeto.');
            }
          }}
          onDownloadProjectFromDrive={handleDownloadProjectFromDrive}
          onClearLocalProjectCache={handleClearLocalProjectCache}
          onOpenDriveConflict={(projectId) => {
            const meta = driveOverview.metas[projectId];
            if (meta?.conflictInfo) {
              setDriveSyncOpen(false);
              void refreshDriveCatalog();
            }
          }}
          onClose={() => setServicesModalOpen(false)}
          onSelectProject={handleSelectProject}
          onCreateService={handleCreateServiceFromModal}
          onUpdateServiceHeader={handleUpdateServiceHeader}
          initialEditProjectId={initialEditServiceId}
          onClearInitialEditProjectId={() => setInitialEditServiceId(null)}
          onDuplicateService={handleDuplicateService}
          onDeleteService={handleDeleteService}
          onAuditService={(projectId) => runAuditForProject(projectId, 'AUDIT_ONLY')}
          onCompleteService={handleCompleteService}
          onExportHavocPackage={handleExportHavocPackage}
          onImportHavocPackage={handleImportHavocPackage}
        />
      </div>
    );
  }

  const rootTheme = settings.sunlightMode
    ? 'bg-slate-100 text-slate-900'
    : 'bg-slate-950 text-slate-100';

  return (
    <div className={`h-[100dvh] w-full flex flex-col overflow-hidden ${rootTheme}`}>
      <div className="relative z-30 shrink-0">
        <TopTelemetryBar
          projects={projects}
          activeProject={activeProject}
          telemetry={initialTelemetryRef.current}
          isOnline={isOnline}
          sunlightMode={settings.sunlightMode}
          gpsEnabled={gpsEnabled}
          syncRole={syncRole}
          driveSignedIn={driveAuth.signedIn}
          driveTokenExpired={driveAuth.tokenExpired}
          driveEmail={driveAuth.email}
          drivePendingCount={
            getDriveOfflineQueueCounts(driveOverview, activeProject?.id)
              .totalPendingItems
          }
          driveHasConflict={Boolean(
            driveOverview.activeConflict ||
              Object.values(driveOverview.metas).some(
                (m) => m.lastSyncStatus === 'CONFLICT',
              ),
          )}
          driveHasError={Boolean(
            driveAuth.lastError ||
              driveOverview.lastSyncError ||
              Object.values(driveOverview.metas).some((m) =>
                Boolean(m.lastError),
              ) ||
              driveOverview.exportQueue.some(
                (q) => q.status === 'PENDING' && Boolean(q.errorMessage),
              ),
          )}
          driveIsSyncing={driveOverview.isSyncing || driveOverview.isRefreshingCatalog}
          onOpenDriveSync={() => setDriveSyncOpen(true)}
          onSelectProject={handleSelectProject}
          onCreateProject={handleCreateProject}
          onOpenServicesManager={() => setServicesModalOpen(true)}
          onCompleteService={() => void handleCompleteService(activeProject.id)}
          onOpenLocalSync={() => setLocalSyncOpen(true)}
          onToggleSunlight={() =>
            updateSettings({ sunlightMode: !settings.sunlightMode })
          }
          onToggleGpsEnabled={() => {
            const next = !gpsEnabled;
            void updateSettings({ gpsEnabled: next });
            if (!next) {
              if (rtkSimulatorOn) setRtkSimulatorOn(false);
              hasAutoCenteredGpsRef.current = true;
              setLiveTelemetry((prev) => ({
                ...prev,
                sourceLabel: 'Modo Escritório (GPS Inativo)',
              }));
              showToast(
                'Modo Escritório ativado: GPS pausado, mapa destravado para edição livre.',
              );
            } else {
              setLiveTelemetry((prev) => ({
                ...prev,
                sourceLabel: 'GPS Celular',
              }));
              showToast('GPS ATIVO: rastreamento de localização retomado.');
            }
          }}
          onOpenRtkConfig={() => {
            setFieldSubTab('RTK_CONFIG');
            setActiveTab('FIELD');
          }}
        />
      </div>

      {toast && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 z-[1000] px-4 py-2 rounded-full bg-amber-500 text-slate-950 font-black text-xs shadow-lg">
          {toast}
        </div>
      )}

      <main className="flex-1 min-h-0 relative overflow-hidden">
        {activeTab === 'MAP' && (
          <ErrorBoundary title="Erro ao renderizar o Mapa">
            <MapWorkspace
              key={activeProject.id}
              projectId={activeProject.id}
              projectName={activeProject.name}
              points={points}
              spans={spans}
              annotations={annotations}
              kmlOverlay={activeProject.kmlOverlay}
              photos={photos}
              prunings={prunings}
              clearances={clearances}
              tracks={tracks}
              activeTrackPoints={activeTrackPoints}
              isRecordingTrack={isRecordingTrack}
              telemetry={initialTelemetryRef.current}
              utmZone={activeProject.utmZone}
              dem={dem}
              mbtiles={mbtiles}
              settings={settings}
              focusLatLng={focusLatLng}
              onClearFocusLatLng={handleClearFocusLatLng}
              onUpdateSettings={updateSettings}
              onUploadDemFile={handleUploadDemFile}
              onUploadMbTilesFile={handleUploadMbTilesFile}
              onImportKmlOverlay={handleImportKmlOverlay}
              onToggleKmlVisibility={handleToggleKmlVisibility}
              onAddAnnotation={async (ann) => {
                await db.croquiAnnotations.put(ann);
                setAnnotations((prev) => [...prev, ann]);
                emitLocalDelta(
                  'CANVAS_UPDATE',
                  {
                    entity: 'annotation',
                    op: 'upsert',
                    item: ann,
                    updatedAt: Date.now(),
                  } satisfies CanvasUpdatePayload,
                  ann.projectId,
                );
              }}
              onUpdateAnnotation={handleUpdateAnnotation}
              onDeleteAnnotation={async (id) => {
                await db.croquiAnnotations.delete(id);
                setAnnotations((prev) => prev.filter((a) => a.id !== id));
                emitLocalDelta('CANVAS_UPDATE', {
                  entity: 'annotation',
                  op: 'delete',
                  id,
                  updatedAt: Date.now(),
                } satisfies CanvasUpdatePayload);
              }}
              onCapturePointAt={(lat, lng, elev, options) => {
                setEditingPoint(null);
                setCaptureLatLng({ lat, lng, elevation: elev, ...options });
                setCaptureModalOpen(true);
              }}
              onMovePoint={handleMovePoint}
              onMovePruning={handleMovePruning}
              onCapturePruningAt={handleCapturePruningAt}
              onCaptureClearanceVertices={handleCaptureClearanceVertices}
              onLocateGps={handleLocateGps}
              onAddSpan={async (sp) => {
                await db.spans.put(sp);
                setSpans((prev) => [...prev, sp]);
                emitLocalDelta(
                  'CANVAS_UPDATE',
                  {
                    entity: 'span',
                    op: 'upsert',
                    item: sp,
                    updatedAt: Date.now(),
                  } satisfies CanvasUpdatePayload,
                  sp.projectId,
                );
              }}
              lastSpanTemplate={spans.length > 0 ? spans[spans.length - 1] : null}
              repeatLastPoleContinuous={repeatLastPoleContinuous}
              onToggleRepeatLastPoleContinuous={toggleRepeatLastPoleContinuous}
              repeatLastSpanContinuous={repeatLastSpanContinuous}
              onToggleRepeatLastSpanContinuous={toggleRepeatLastSpanContinuous}
              onSelectPoint={(pt) => {
                setEditingPoint(pt);
                setCaptureLatLng(null);
                setCaptureModalOpen(true);
              }}
              onToggleTrackRecording={handleToggleTrackRecording}
              onOpenVoiceAssistant={() => setActiveTab('AI')}
              onQuickVoiceCapture={() => void handleOpenQuickVoice()}
              onOpenClearance={() => {
                setFieldSubTab('CLEARANCE');
                setActiveTab('FIELD');
              }}
            />
          </ErrorBoundary>
        )}

        {activeTab === 'POINTS' && (
          <PointsPanel
            points={points}
            photos={photos}
            sunlightMode={settings.sunlightMode}
            onAddPointHere={handleOpenAddPointHere}
            onEditPoint={handleOpenEditPoint}
            onDeletePoint={handleDeletePoint}
            onFocusOnMap={handleFocusPointOnMap}
            onAuditService={() => void runAuditForProject(activeProject.id, 'AUDIT_ONLY')}
          />
        )}

        {activeTab === 'CROQUI' && (
          <CroquiWorkspace
            key={activeProject.id}
            project={activeProject}
            points={points}
            spans={spans}
            fences={fences}
            manualSketches={manualSketches}
            vectorDrawings={vectorDrawings}
            technicalSections={technicalSections}
            cemigBlocks={cemigBlocks}
            annotations={annotations}
            prunings={prunings}
            clearances={clearances}
            dem={dem}
            telemetry={initialTelemetryRef.current}
            sunlightMode={settings.sunlightMode}
            tabletRamSaverMode={settings.tabletRamSaverMode ?? false}
            satelliteProvider={settings.satelliteProvider ?? 'GOOGLE_HYBRID'}
            onUpdateSatelliteProvider={croquiCallbacks.onUpdateSatelliteProvider}
            onUpdateProjectCroquiSettings={croquiCallbacks.onUpdateProjectCroquiSettings}
            onQuickVoiceCapture={croquiCallbacks.onQuickVoiceCapture}
            lastSpanTemplate={spans.length > 0 ? spans[spans.length - 1] : null}
            repeatLastSpanContinuous={repeatLastSpanContinuous}
            onToggleRepeatLastSpanContinuous={toggleRepeatLastSpanContinuous}
            onAddSpan={croquiCallbacks.onAddSpan}
            onUpdateSpan={croquiCallbacks.onUpdateSpan}
            onDeleteSpan={croquiCallbacks.onDeleteSpan}
            onAddFence={croquiCallbacks.onAddFence}
            onUpdateFence={croquiCallbacks.onUpdateFence}
            onDeleteFence={croquiCallbacks.onDeleteFence}
            onAddAnnotation={croquiCallbacks.onAddAnnotation}
            onUpdateAnnotation={croquiCallbacks.onUpdateAnnotation}
            onDeleteAnnotation={croquiCallbacks.onDeleteAnnotation}
            onSelectPoint={croquiCallbacks.onSelectPoint}
            onCapturePointAt={croquiCallbacks.onCapturePointAt}
            onMovePoint={croquiCallbacks.onMovePoint}
            onMovePruning={croquiCallbacks.onMovePruning}
            onCapturePruningAt={croquiCallbacks.onCapturePruningAt}
            onCaptureClearanceVertices={croquiCallbacks.onCaptureClearanceVertices}
            onSaveCroquiSnapshot={croquiCallbacks.onSaveCroquiSnapshot}
            onAddManualSketch={croquiCallbacks.onAddManualSketch}
            onUpdateManualSketch={croquiCallbacks.onUpdateManualSketch}
            onDeleteManualSketch={croquiCallbacks.onDeleteManualSketch}
            onAddVectorDrawing={croquiCallbacks.onAddVectorDrawing}
            onDeleteVectorDrawing={croquiCallbacks.onDeleteVectorDrawing}
            onAddTechnicalSection={croquiCallbacks.onAddTechnicalSection}
            onDeleteTechnicalSection={croquiCallbacks.onDeleteTechnicalSection}
            onAddCemigBlock={croquiCallbacks.onAddCemigBlock}
            onUpdateCemigBlock={croquiCallbacks.onUpdateCemigBlock}
            onDeleteCemigBlock={croquiCallbacks.onDeleteCemigBlock}
            onUpdatePointBlockTransform={croquiCallbacks.onUpdatePointBlockTransform}
            onOpenClearance={croquiCallbacks.onOpenClearance}
          />
        )}

        {activeTab === 'AI' && (
          <AssistantPanel
            project={activeProject}
            points={points}
            spans={spans}
            prunings={prunings}
            serviceDrops={serviceDrops}
            fences={fences}
            clearances={clearances}
            highwayOccupations={highwayOccupations}
            transmissionCrossings={transmissionCrossings}
            photos={photos}
            lastAuditReport={auditReport}
            messages={chatMessages}
            telemetry={initialTelemetryRef.current}
            settings={settings}
            sunlightMode={settings.sunlightMode}
            onUpdateSettings={updateSettings}
            onAddChatMessage={async (msg) => {
              await db.chatMessages.put(msg);
              setChatMessages((prev) => [...prev, msg]);
            }}
            onClearChatMessages={async () => {
              await db.chatMessages
                .where('projectId')
                .equals(activeProject.id)
                .delete();
              setChatMessages([]);
            }}
            onExecuteVoiceCommand={handleExecuteVoiceVoiceWrapper(
              handleExecuteVoiceCommand,
            )}
            onApplyVisionToPoint={async (pointId, analysis: PoleAiAnalysis) => {
              const target = points.find((p) => p.id === pointId);
              if (!target) return;
              const updated: SurveyPoint = {
                ...target,
                poleType: analysis.poleType,
                poleHeightM: analysis.poleHeightM ?? target.poleHeightM,
                poleLoadDaN: analysis.poleLoadDaN ?? target.poleLoadDaN,
                structureMt: analysis.suggestedStructureMt ?? target.structureMt,
                structureBt: analysis.suggestedStructureBt ?? target.structureBt,
                transformerKva:
                  analysis.transformerKva ?? target.transformerKva,
                luminaireType: analysis.luminaire ?? target.luminaireType,
                notes: `${target.notes ? `${target.notes} | ` : ''}IA: ${analysis.observations}`,
                updatedAt: new Date().toISOString(),
              };
              await db.points.put(updated);
              setPoints((prev) =>
                prev.map((p) => (p.id === updated.id ? updated : p)),
              );
              showToast(`Visão IA aplicada em ${updated.code}!`);
            }}
          />
        )}

        {activeTab === 'ANGLES' && (
          <AngleCalculator
            points={points}
            telemetry={initialTelemetryRef.current}
            sunlightMode={settings.sunlightMode}
          />
        )}

        {activeTab === 'FIELD' && (
          <FieldModulesPanel
            key={fieldSubTab}
            initialSubTab={fieldSubTab}
            initialDropPointId={selectedDropPointId}
            onClearInitialDropPointId={() => setSelectedDropPointId(null)}
            project={activeProject}
            points={points}
            spans={spans}
            fences={fences}
            manualSketches={manualSketches}
            vectorDrawings={vectorDrawings}
            technicalSections={technicalSections}
            highwayOccupations={highwayOccupations}
            transmissionCrossings={transmissionCrossings}
            cemigBlocks={cemigBlocks}
            annotations={annotations}
            photos={photos}
            prunings={prunings}
            serviceDrops={serviceDrops}
            clearances={clearances}
            telemetry={initialTelemetryRef.current}
            pendingPruningCoord={pendingPruningCoord}
            onClearPendingPruningCoord={() => setPendingPruningCoord(null)}
            pendingClearanceSeed={pendingClearanceSeed}
            onClearPendingClearanceSeed={() => setPendingClearanceSeed(null)}
            settings={settings}
            croquiSnapshot={croquiSnapshot}
            sunlightMode={settings.sunlightMode}
            rtkSimulatorOn={rtkSimulatorOn}
            bleDeviceName={bleConn?.deviceName ?? null}
            nmeaLog={nmeaLog}
            onToggleRtkSimulator={() => setRtkSimulatorOn((v) => !v)}
            onConnectBleRtk={async () => {
              const conn = await connectBluetoothNmeaReceiver(
                handleNmeaSentence,
                (err) => showToast(err),
              );
              if (conn) {
                setBleConn(conn);
                setRtkSimulatorOn(false);
                showToast(`RTK BLE conectado: ${conn.deviceName}`);
              }
            }}
            onDisconnectBleRtk={() => {
              bleConn?.disconnect();
              setBleConn(null);
            }}
            onUpdateSettings={updateSettings}
            onUpdateProjectRoadProfile={handleUpdateProjectRoadProfile}
            onUpdateProjectWeather={async (weatherReport) => {
              const updated: Project = {
                ...activeProject,
                weatherReport,
                municipality:
                  weatherReport.regionLabel?.trim() || activeProject.municipality,
                updatedAt: new Date().toISOString(),
              };
              await db.projects.put(updated);
              setProjects((prev) =>
                prev.map((p) => (p.id === updated.id ? updated : p)),
              );
              void markProjectLocalEdit(updated.id).catch(() => {});
              showToast('Clima e Região aplicados nos relatórios!');
            }}
            onSavePrordrRows={async (prordrRows, prordrFieldbooks) => {
              const updated: Project = {
                ...activeProject,
                prordrRows,
                ...(prordrFieldbooks ? { prordrFieldbooks } : {}),
                updatedAt: new Date().toISOString(),
              };
              await db.projects.put(updated);
              setProjects((prev) =>
                prev.map((p) => (p.id === updated.id ? updated : p)),
              );
              void markProjectLocalEdit(updated.id).catch(() => {});
              showToast(`Caderneta PRORDR salva (${prordrRows.length} visadas)!`);
            }}
            onSaveNetworkCrossings={async (networkCrossings) => {
              const updated: Project = {
                ...activeProject,
                networkCrossings,
                updatedAt: new Date().toISOString(),
              };
              await db.projects.put(updated);
              setProjects((prev) =>
                prev.map((p) => (p.id === updated.id ? updated : p)),
              );
              void markProjectLocalEdit(updated.id).catch(() => {});
              showToast(`Travessias MT/BT salvas (${networkCrossings.length})!`);
            }}
            onSaveRailwayCrossings={async (railwayCrossings) => {
              const updated: Project = {
                ...activeProject,
                railwayCrossings,
                updatedAt: new Date().toISOString(),
              };
              await db.projects.put(updated);
              setProjects((prev) =>
                prev.map((p) => (p.id === updated.id ? updated : p)),
              );
              void markProjectLocalEdit(updated.id).catch(() => {});
              showToast(`Travessias Ferrovia salvas (${railwayCrossings.length})!`);
            }}
            onSaveLtParallelisms={async (ltParallelisms) => {
              const updated: Project = {
                ...activeProject,
                ltParallelisms,
                updatedAt: new Date().toISOString(),
              };
              await db.projects.put(updated);
              setProjects((prev) =>
                prev.map((p) => (p.id === updated.id ? updated : p)),
              );
              void markProjectLocalEdit(updated.id).catch(() => {});
              showToast(`Paralelismos LT salvos (${ltParallelisms.length})!`);
            }}
            onAddPruning={async (pd) => {
              const stamped: PruningRecord = {
                ...pd,
                updatedAt: pd.updatedAt || new Date().toISOString(),
              };
              await db.prunings.put(stamped);
              setPrunings((prev) => [...prev, stamped]);
              syncPruningChange(stamped, 'upsert');
              const pruningPhotoNames = getPruningPhotos(stamped).map(
                (ph) => ph.fileName || `PRUNING_${ph.id}.jpg`,
              );
              if (pruningPhotoNames.length > 0) {
                void markProjectPhotoAdded(stamped.projectId, pruningPhotoNames).catch(() => {});
              } else {
                void markProjectLocalEdit(stamped.projectId).catch(() => {});
              }
              showToast(`${stamped.code} registrada!`);
            }}
            onUpdatePruning={handleUpdatePruning}
            onDeletePruning={async (id) => {
              const existing = prunings.find((p) => p.id === id);
              await db.prunings.delete(id);
              setPrunings((prev) => prev.filter((p) => p.id !== id));
              if (existing) {
                syncPruningChange(existing, 'delete');
                void markProjectLocalEdit(existing.projectId).catch(() => {});
              }
            }}
            onAddServiceDrop={async (sd) => {
              await db.serviceDrops.put(sd);
              setServiceDrops((prev) => [...prev, sd]);
              void markProjectLocalEdit(sd.projectId).catch(() => {});
              showToast('Ramal cadastrado!');
            }}
            onUpdateServiceDrop={async (sd) => {
              await db.serviceDrops.put(sd);
              setServiceDrops((prev) =>
                prev.map((d) => (d.id === sd.id ? sd : d)),
              );
              void markProjectLocalEdit(sd.projectId).catch(() => {});
              showToast('Ramal atualizado!');
            }}
            onDeleteServiceDrop={async (id) => {
              const existing = serviceDrops.find((d) => d.id === id);
              await db.serviceDrops.delete(id);
              setServiceDrops((prev) => prev.filter((d) => d.id !== id));
              if (existing) {
                void markProjectLocalEdit(existing.projectId).catch(() => {});
              }
            }}
            onUpdatePoint={async (updated) => {
              const next: SurveyPoint = {
                ...updated,
                updatedAt: new Date().toISOString(),
              };
              await db.points.put(next);
              setPoints((prev) =>
                prev.map((p) => (p.id === next.id ? next : p)),
              );
              emitLocalDelta('POINT_UPSERT', next, next.projectId);
            }}
            onSaveClearance={async (cl) => {
              await db.clearances.put(cl);
              setClearances((prev) => {
                const exists = prev.some((c) => c.id === cl.id);
                return exists
                  ? prev.map((c) => (c.id === cl.id ? cl : c))
                  : [cl, ...prev];
              });
              void markProjectLocalEdit(cl.projectId).catch(() => {});
              showToast('Levantamento de afastamento salvo!');
            }}
            onDeleteClearance={async (id) => {
              const existing = clearances.find((c) => c.id === id);
              await db.clearances.delete(id);
              setClearances((prev) => prev.filter((c) => c.id !== id));
              if (existing) {
                void markProjectLocalEdit(existing.projectId).catch(() => {});
              }
            }}
            onSaveHighwayOccupation={async (rec) => {
              await db.highwayOccupations.put(rec);
              setHighwayOccupations((prev) => {
                const exists = prev.some((r) => r.id === rec.id);
                return exists
                  ? prev.map((r) => (r.id === rec.id ? rec : r))
                  : [rec, ...prev];
              });
              void markProjectLocalEdit(rec.projectId).catch(() => {});
              showToast(`Ocupação de faixa "${rec.highwayName}" salva!`);
            }}
            onDeleteHighwayOccupation={async (id) => {
              const existing = highwayOccupations.find((r) => r.id === id);
              await db.highwayOccupations.delete(id);
              setHighwayOccupations((prev) => prev.filter((r) => r.id !== id));
              if (existing) {
                void markProjectLocalEdit(existing.projectId).catch(() => {});
              }
            }}
            onSaveTransmissionCrossing={async (rec) => {
              await db.transmissionCrossings.put(rec);
              setTransmissionCrossings((prev) => {
                const exists = prev.some((r) => r.id === rec.id);
                return exists
                  ? prev.map((r) => (r.id === rec.id ? rec : r))
                  : [rec, ...prev];
              });
              void markProjectLocalEdit(rec.projectId).catch(() => {});
              showToast(`Travessia "${rec.ltName}" salva!`);
            }}
            onDeleteTransmissionCrossing={async (id) => {
              const existing = transmissionCrossings.find((r) => r.id === id);
              await db.transmissionCrossings.delete(id);
              setTransmissionCrossings((prev) => prev.filter((r) => r.id !== id));
              if (existing) {
                void markProjectLocalEdit(existing.projectId).catch(() => {});
              }
            }}
            onSaveSurveyorProfile={handleSaveSurveyorProfile}
            onExportHavocPackage={() => handleExportHavocPackage(activeProject.id)}
            onImportHavocPackage={handleImportHavocPackage}
            onMergeHavocPackage={handleMergeHavocPackageFile}
            onOpenLocalSync={() => setLocalSyncOpen(true)}
            isOnline={isOnline}
            driveAuth={driveAuth}
            driveOverview={driveOverview}
            driveAutoSyncField={driveAutoSyncField}
            onDriveSignIn={async () => {
              await signInGoogleDrive();
              await refreshDriveCatalog();
              if (getAutoSyncFieldEnabled() && !getWifiClientDrivePauseState().paused) {
                void flushPendingDriveSyncNow();
              }
              showToast('Google Drive conectado com sucesso!');
            }}
            onDriveSignOut={async () => {
              await signOutGoogleDrive();
              showToast('Conta Google desconectada. Dados locais preservados.');
            }}
            onDriveToggleAutoSyncField={(next) => {
              setDriveAutoSyncField(next);
              setAutoSyncFieldEnabled(next);
              showToast(
                next
                  ? 'Sincronização automática em campo ativada.'
                  : 'Sincronização automática em campo pausada (modo manual).',
              );
            }}
            onDriveSyncNow={async () => {
              const res = await flushPendingDriveSyncNow();
              if (res.skippedReason) {
                showToast(res.skippedReason);
              } else if (res.errors.length > 0) {
                showToast(`Falha no Google Drive: ${res.errors[0]}`);
              } else if (res.conflicts > 0) {
                showToast(
                  `Sincronização: ${res.conflicts} conflito(s) detectado(s).`,
                );
              } else if (res.uploadedProjects === 0 && res.uploadedExports === 0) {
                showToast('Tudo já está sincronizado com o Google Drive.');
              } else {
                showToast(
                  `Sincronizado: ${res.uploadedProjects} projeto(s), ${res.uploadedExports} exportação(ões).`,
                );
              }
            }}
            onDriveRefreshCatalog={async () => {
              const list = await refreshDriveCatalog();
              showToast(`Catálogo do Drive atualizado (${list.length} projeto(s)).`);
            }}
            onDriveClearLocalCache={handleClearLocalProjectCache}
            onOpenDriveSyncModal={() => setDriveSyncOpen(true)}
            onAuditService={() => void runAuditForProject(activeProject.id, 'AUDIT_ONLY')}
            onCompleteService={() => void handleCompleteService(activeProject.id)}
          />
        )}
      </main>

      {/* Bottom Mobile Navigation */}
      <nav
        className={`relative z-30 shrink-0 border-t px-1 py-1 grid grid-cols-6 gap-0.5 ${
          settings.sunlightMode
            ? 'bg-white border-slate-300 text-slate-800'
            : 'bg-slate-950/95 border-slate-800 text-slate-300'
        }`}
      >
        {(
          [
            ['MAP', MapIcon, 'Mapa'],
            ['POINTS', ListChecks, 'Pontos'],
            ['CROQUI', Grid, 'Croqui'],
            ['AI', Bot, 'IA Voz'],
            ['ANGLES', Compass, 'Ângulos'],
            ['FIELD', Wrench, 'Campo'],
          ] as const
        ).map(([id, Icon, label]) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${
                active
                  ? 'text-amber-500 bg-amber-500/15'
                  : 'opacity-70 hover:opacity-100'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Quick Voice Command Overlay */}
      {quickVoiceOpen &&
        createPortal(
          <div
            data-havoc-modal="true"
            className="havoc-modal-backdrop"
          >
            <div className="w-full max-w-md rounded-2xl border border-purple-500/60 bg-slate-900 text-slate-100 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-black text-sm text-purple-300">
                <Mic
                  className={`w-4 h-4 ${quickVoiceListening ? 'text-rose-400 animate-pulse' : ''}`}
                />
                {quickVoiceListening ? 'Ouvindo Comando de Voz...' : 'Comando de Voz (PT-BR)'}
              </div>
              <button
                type="button"
                onClick={() => {
                  quickVoiceStopRef.current?.();
                  setQuickVoiceListening(false);
                  setQuickVoiceOpen(false);
                }}
                className="text-xs px-2 py-1 rounded border border-slate-700"
              >
                Fechar
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Ex.: &quot;Poste circular 11 metros 300 daN existente com transformador de 75 kVA e 2 estais&quot; ou &quot;Cerca arame farpado 5 fios entre ponto 1 e 2&quot;.
            </p>
            <textarea
              rows={3}
              value={quickVoiceText}
              onChange={(e) => setQuickVoiceText(e.target.value)}
              placeholder="Fale agora ou digite o comando técnico..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2.5 text-xs"
            />
            {quickVoiceAnswer && (
              <div className="max-h-48 overflow-y-auto havoc-scroll rounded-xl border border-sky-500/40 bg-sky-500/10 p-2.5 text-[11px] whitespace-pre-wrap leading-relaxed">
                <div className="font-black text-sky-300 mb-1">
                  💬 Consulta Técnica — nenhum ponto foi marcado no mapa
                </div>
                {quickVoiceAnswer}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handleOpenQuickVoice()}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border ${
                  quickVoiceListening
                    ? 'bg-rose-600 text-white border-rose-400'
                    : 'bg-purple-600/20 text-purple-300 border-purple-500/40'
                }`}
              >
                {quickVoiceListening ? (
                  <>
                    <MicOff className="w-3.5 h-3.5" />
                    Ouvir Novamente
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" />
                    Falar Novamente
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={!quickVoiceText.trim()}
                onClick={() => void applyVoiceTextToWorkflow(quickVoiceText)}
                className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs disabled:opacity-40"
              >
                Interpretar (Norma ou Cadastro)
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Services / Projects Manager Modal */}
      <ServicesManagerModal
        isOpen={servicesModalOpen}
        activeProjectId={activeProject.id}
        defaultSurveyor={settings.defaultSurveyorProfile}
        sunlightMode={settings.sunlightMode}
        isClientControlledByHost={syncRole === 'CLIENT'}
        wifiSyncRole={syncRole}
        wifiHostName={clientConnection?.hostDeviceName || driveOverview.wifiHostName}
        wifiDrivePaused={Boolean(driveOverview.wifiClientDrivePaused)}
        driveSignedIn={driveAuth.signedIn && !driveAuth.tokenExpired}
        driveCatalog={driveOverview.catalog}
        driveMetas={driveOverview.metas}
        driveExportQueue={driveOverview.exportQueue}
        driveBusy={driveOverview.isSyncing || driveOverview.isRefreshingCatalog}
        onRefreshDriveCatalog={async () => {
          await refreshDriveCatalog();
        }}
        onSyncProjectToDrive={async (projectId) => {
          const res = await uploadProjectToDrive(projectId);
          if (res.status === 'PAUSED_WIFI_CLIENT') {
            showToast(res.error || getWifiClientBlockedMessage());
          } else if (res.status === 'SYNCED') {
            if (res.mergedFromRemote && projectId === activeProjectIdRef.current) {
              const all = await db.projects.toArray();
              setProjects(all);
              await loadProjectData(projectId);
            }
            showToast(
              res.mergedFromRemote
                ? `Projeto mesclado por ponto e sincronizado no Drive (v${res.version})!`
                : `Projeto sincronizado no Drive (v${res.version})!`,
            );
          } else if (res.status === 'QUEUED_OFFLINE') {
            showToast('Sem conexão: projeto marcado como Pendente de envio.');
          } else if (res.status === 'ERROR') {
            showToast(res.error || 'Erro ao sincronizar projeto.');
          }
        }}
        onDownloadProjectFromDrive={handleDownloadProjectFromDrive}
        onClearLocalProjectCache={handleClearLocalProjectCache}
        onOpenDriveConflict={() => {
          void refreshDriveCatalog();
        }}
        onClose={() => setServicesModalOpen(false)}
        onSelectProject={handleSelectProject}
        onCreateService={handleCreateServiceFromModal}
        onUpdateServiceHeader={handleUpdateServiceHeader}
        initialEditProjectId={initialEditServiceId}
        onClearInitialEditProjectId={() => setInitialEditServiceId(null)}
        onDuplicateService={handleDuplicateService}
        onDeleteService={handleDeleteService}
        onAuditService={(projectId) => runAuditForProject(projectId, 'AUDIT_ONLY')}
        onCompleteService={handleCompleteService}
        onExportHavocPackage={handleExportHavocPackage}
        onImportHavocPackage={handleImportHavocPackage}
      />

      {/* Pop-Up Pós-Conclusão de Serviço */}
      {completedServicePrompt &&
        createPortal(
          <div
            data-havoc-modal="true"
            className="havoc-modal-backdrop"
          >
            <div className="w-full max-w-md rounded-2xl border border-emerald-500/60 bg-slate-900 text-slate-100 p-5 space-y-3 text-xs">
              <h3 className="font-black text-sm text-emerald-400">
                Serviço Concluído e Salvo na Pasta!
              </h3>
              <p className="opacity-85 leading-relaxed">
                O serviço <b>&quot;{completedServicePrompt.name}&quot;</b> foi marcado como{' '}
                <b>Concluído</b> e gravado em disco. Você pode reabrir e editá-lo a qualquer momento. O que deseja fazer agora?
              </p>
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setCompletedServicePrompt(null);
                    setServicesModalOpen(true);
                  }}
                  className="flex-1 px-3 py-2 rounded-xl bg-amber-500 text-slate-950 font-black"
                >
                  Voltar à Lista de Serviços
                </button>
                <button
                  type="button"
                  disabled={syncRole === 'CLIENT'}
                  onClick={() => {
                    setCompletedServicePrompt(null);
                    setServicesModalOpen(true);
                  }}
                  className="flex-1 px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black disabled:opacity-40"
                >
                  Iniciar Novo Serviço
                </button>
              </div>
              <button
                type="button"
                onClick={() => setCompletedServicePrompt(null)}
                className="w-full py-1.5 rounded-lg border border-slate-700 opacity-75"
              >
                Continuar neste serviço
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* .havoc Import Conflict Resolution Modal */}
      {pendingImportPkg &&
        createPortal(
          <div
            data-havoc-modal="true"
            className="havoc-modal-backdrop"
          >
            <div className="w-full max-w-md rounded-2xl border border-amber-500/60 bg-slate-900 text-slate-100 p-4 space-y-3 text-xs">
              <h3 className="font-black text-sm text-amber-400">
                Serviço já existente neste dispositivo
              </h3>
              <p className="opacity-85 leading-relaxed">
                O pacote <b>{pendingImportPkg.inspected.pkg.project.name}</b> possui o mesmo ID do serviço já salvo{' '}
                <b>&quot;{pendingImportPkg.existingName}&quot;</b> ({pendingImportPkg.inspected.pkg.data.points.length} pontos,{' '}
                {pendingImportPkg.inspected.pkg.data.photos.length} fotos). Como deseja importar?
              </p>
              <div className="flex flex-col sm:flex-row gap-2 pt-2">
                <button
                  type="button"
                  onClick={() =>
                    void finalizeHavocImport(pendingImportPkg.inspected, 'REPLACE')
                  }
                  className="flex-1 px-3 py-2 rounded-xl bg-amber-500 text-slate-950 font-black"
                >
                  Substituir / Atualizar Existente
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void finalizeHavocImport(pendingImportPkg.inspected, 'NEW_COPY')
                  }
                  className="flex-1 px-3 py-2 rounded-xl bg-sky-500 text-slate-950 font-black"
                >
                  Importar como Nova Cópia
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPendingImportPkg(null)}
                className="w-full py-1.5 rounded-lg border border-slate-700 opacity-75"
              >
                Cancelar
              </button>
            </div>
          </div>,
          document.body,
        )}

      {/* Point + Conota Camera Modal */}
      {captureModalOpen && (
        <PointCaptureModal
          isOpen={captureModalOpen}
          project={activeProject}
          telemetry={getLiveTelemetry()}
          existingPoint={editingPoint}
          initialLatLng={captureLatLng}
          nextSequenceNumber={nextSeq}
          existingPhotos={
            editingPoint
              ? photos.filter((ph) => ph.pointId === editingPoint.id)
              : []
          }
          allPoints={points}
          allSpans={spans}
          onBeforeNativeCamera={async (ptId, lat, lng) => {
            await savePreCameraCheckpoint({
              activeServiceId: activeProject.id,
              activePointId: ptId,
              lat,
              lng,
              savedAt: new Date().toISOString(),
            });
            await saveFullServiceSnapshotToDisk(activeProject.id);
          }}
          onImmediatePhotoCaptured={async (draftPoint, newPhoto, photoRef) => {
            const existingPt = await db.points.get(draftPoint.id);
            const prevRefs = existingPt?.photos ?? draftPoint.photos ?? [];
            const nextRefs = prevRefs.some((r) => r.id === photoRef.id)
              ? prevRefs
              : [...prevRefs, photoRef];
            const savedPt: SurveyPoint = {
              ...draftPoint,
              photos: nextRefs,
              updatedAt: new Date().toISOString(),
            };
            await db.points.put(savedPt);
            await db.photos.put(newPhoto);
            setPoints((prev) =>
              prev.some((p) => p.id === savedPt.id)
                ? prev.map((p) => (p.id === savedPt.id ? savedPt : p))
                : [...prev, savedPt],
            );
            setPhotos((prev) => [newPhoto, ...prev.filter((p) => p.id !== newPhoto.id)]);
            enqueueMediaSync({
              serviceId: savedPt.projectId,
              pointId: savedPt.id,
              photoId: newPhoto.id,
              fileName: photoRef.fileName,
              relativePath: photoRef.relativePath,
            });
            void markProjectPhotoAdded(
              savedPt.projectId,
              photoRef.fileName || newPhoto.fileName || `POINT_${newPhoto.id}.jpg`,
            ).catch(() => {});
            await saveFullServiceSnapshotToDisk(savedPt.projectId);
            await clearPreCameraCheckpoint();
            if (syncRoleRef.current === 'CLIENT' && clientConnectionRef.current) {
              void flushPendingMediaSync(
                clientConnectionRef.current.hostUrl,
                clientConnectionRef.current.roomCode,
              ).catch(() => 0);
            }
            emitLocalDelta('POINT_UPSERT', savedPt, savedPt.projectId);
          }}
          onAddFence={async (fn) => {
            await db.fences.put(fn);
            setFences((prev) => [...prev, fn]);
            emitLocalDelta(
              'CANVAS_UPDATE',
              {
                entity: 'fence',
                op: 'upsert',
                item: fn,
                updatedAt: Date.now(),
              } satisfies CanvasUpdatePayload,
              fn.projectId,
            );
            showToast(`Cerca ${fn.wireCount}${fn.fenceType} vinculada ao croqui!`);
          }}
          surveyorProfile={
            activeProject.surveyor ?? settings.defaultSurveyorProfile
          }
          onSaveSurveyorProfile={handleSaveSurveyorProfile}
          initialVoiceDraft={voiceDraft}
          geminiApiKey={settings.geminiApiKey}
          sunlightMode={settings.sunlightMode}
          tabletRamSaverMode={settings.tabletRamSaverMode ?? false}
          lastPointTemplate={
            points.length > 0
              ? [...points].sort((a, b) => a.sequenceNumber - b.sequenceNumber)[
                  points.length - 1
                ]
              : null
          }
          repeatLastPoleContinuous={repeatLastPoleContinuous}
          onToggleRepeatLastPoleContinuous={toggleRepeatLastPoleContinuous}
          onClose={() => {
            setCaptureModalOpen(false);
            setVoiceDraft(null);
          }}
          linkedServiceDrops={
            editingPoint
              ? serviceDrops.filter((sd) => sd.pointId === editingPoint.id)
              : []
          }
          onManageRamais={(pointId) => {
            setCaptureModalOpen(false);
            setVoiceDraft(null);
            setSelectedDropPointId(pointId);
            setFieldSubTab('DROPS');
            setActiveTab('FIELD');
          }}
          onSavePoint={handleSavePoint}
        />
      )}

      {activeProject && (
        <LocalSyncModal
          isOpen={localSyncOpen}
          project={activeProject}
          sunlightMode={settings.sunlightMode}
          syncRole={syncRole}
          hostSession={hostSession}
          hostSessionId={hostSessionId}
          syncRevision={syncRevision}
          clientConnection={clientConnection}
          statusMessage={syncStatusMessage}
          onClose={() => {
            setLocalSyncOpen(false);
            triggerSafeMapInvalidate();
          }}
          onStartHostSession={handleStartHostSession}
          onStopHostSession={handleStopHostSession}
          onConnectClient={handleConnectClient}
          onDisconnectClient={handleDisconnectClient}
          onExportHavocPackage={() => handleExportHavocPackage(activeProject.id)}
          onMergedProjectData={async (summaryMsg) => {
            const all = await db.projects.toArray();
            setProjects(all);
            await loadProjectData(activeProject.id);
            showToast(summaryMsg);
          }}
        />
      )}
      {activeProject && quickExportMenu && (
        <ExportQuickPickModal
          isOpen
          sunlightMode={settings.sunlightMode}
          busyLabel={quickExportBusyLabel}
          driveAutoSend={driveAutoUploadExports}
          onToggleDriveAutoSend={(next) => {
            setDriveAutoUploadExports(next);
            setAutoUploadExportsEnabled(next);
          }}
          title={
            quickExportMenu === 'PDF'
              ? 'Exportação Rápida — PDFs'
              : 'Exportação Rápida — Fotos (.ZIP)'
          }
          subtitle={activeProject.name}
          options={(() => {
            const ctx = {
              bundle: {
                project: activeProject,
                points,
                spans,
                fences,
                annotations,
                photos,
                prunings,
                serviceDrops,
                clearances,
                manualSketches,
                vectorDrawings,
                technicalSections,
                highwayOccupations,
                transmissionCrossings,
                cemigBlocks,
                croquiSnapshotDataUrl: croquiSnapshot || undefined,
              },
              croquiSnapshot,
              satelliteProvider: settings.satelliteProvider ?? 'GOOGLE_HYBRID',
              includeKmlInPdf: true,
              includePhotoWatermark: true,
              onProgress: (label: string) => setQuickExportBusyLabel(label),
              onComplete: (msg: string) => {
                setQuickExportBusyLabel('');
                setQuickExportMenu(null);
                showToast(msg);
              },
              onError: (msg: string) => {
                setQuickExportBusyLabel('');
                showToast(msg);
              },
            };
            return quickExportMenu === 'PDF'
              ? buildPdfQuickExportOptions(ctx)
              : buildPhotoQuickExportOptions(ctx);
          })()}
          onClose={() => {
            setQuickExportBusyLabel('');
            setQuickExportMenu(null);
          }}
        />
      )}

      <ShortcutsHelpModal
        isOpen={shortcutsHelpOpen}
        sunlightMode={settings.sunlightMode}
        onClose={() => setShortcutsHelpOpen(false)}
      />

      <DriveSyncDrawer
        isOpen={driveSyncOpen}
        sunlightMode={settings.sunlightMode}
        isOnline={isOnline}
        auth={driveAuth}
        overview={driveOverview}
        autoUploadExports={driveAutoUploadExports}
        autoSyncField={driveAutoSyncField}
        activeProjectId={activeProject?.id}
        activeProjectName={activeProject?.name}
        activeProjectStatus={activeProject?.serviceStatus}
        onClose={() => setDriveSyncOpen(false)}
        onAuditActiveProject={() => {
          if (activeProject) void runAuditForProject(activeProject.id, 'AUDIT_ONLY');
        }}
        onCompleteActiveProject={() => {
          if (activeProject) void handleCompleteService(activeProject.id);
        }}
        onSignIn={async () => {
          await signInGoogleDrive();
          await refreshDriveCatalog();
          if (getAutoSyncFieldEnabled() && !getWifiClientDrivePauseState().paused) {
            void flushPendingDriveSyncNow();
          }
          showToast('Google Drive conectado com sucesso!');
        }}
        onSignOut={async () => {
          await signOutGoogleDrive();
          showToast('Conta Google desconectada. Dados locais preservados.');
        }}
        onSyncNow={async () => {
          const res = await flushPendingDriveSyncNow();
          if (res.skippedReason) {
            showToast(res.skippedReason);
          } else if (res.errors.length > 0) {
            showToast(`Falha no Google Drive: ${res.errors[0]}`);
          } else if (res.conflicts > 0) {
            showToast(
              `Sincronização: ${res.conflicts} conflito(s) detectado(s).`,
            );
          } else if (res.uploadedProjects === 0 && res.uploadedExports === 0) {
            showToast('Tudo já está sincronizado com o Google Drive.');
          } else {
            showToast(
              `Sincronizado: ${res.uploadedProjects} projeto(s), ${res.uploadedExports} exportação(ões).`,
            );
          }
        }}
        onRefreshCatalog={async () => {
          const list = await refreshDriveCatalog();
          showToast(`Catálogo do Drive atualizado (${list.length} projeto(s)).`);
        }}
        onToggleAutoUploadExports={(next) => {
          setDriveAutoUploadExports(next);
          setAutoUploadExportsEnabled(next);
        }}
        onToggleAutoSyncField={(next) => {
          setDriveAutoSyncField(next);
          setAutoSyncFieldEnabled(next);
        }}
      />

      <DriveConflictModal
        conflict={driveOverview.activeConflict}
        sunlightMode={settings.sunlightMode}
        isBusy={driveOverview.isSyncing}
        onDownloadCloud={async (projectId) => {
          await handleDownloadProjectFromDrive(projectId);
        }}
        onOverwriteCloud={async (projectId) => {
          const res = await uploadProjectToDrive(projectId, { forceOverwrite: true });
          showToast(
            res.status === 'SYNCED'
              ? `Nuvem atualizada com a versão local (v${res.version}).`
              : res.error || 'Erro ao sobrescrever nuvem.',
          );
        }}
        onSaveAsCopy={async (projectId) => {
          const { copyProject } = await resolveConflictSaveAsSeparateCopy(projectId);
          const all = await db.projects.toArray();
          setProjects(all);
          if (activeProject?.id === projectId) {
            await loadProjectData(projectId);
          }
          showToast(
            copyProject
              ? `Cópia separada criada: "${copyProject.name}".`
              : 'Conflito resolvido com cópia separada.',
          );
        }}
        onDismiss={() => clearActiveDriveConflict()}
      />

      <DriveExportBanner
        artifact={pendingExportArtifact}
        sending={sendingExportToDrive}
        onSendToDrive={async (artifact) => {
          setSendingExportToDrive(true);
          try {
            const res = await enqueueOrUploadExportToDrive(artifact);
            showToast(
              res === 'UPLOADED'
                ? `"${artifact.filename}" enviado para exportacoes/ no Drive!`
                : `"${artifact.filename}" salvo na fila Pendente de envio.`,
            );
            setPendingExportArtifact(null);
          } finally {
            setSendingExportToDrive(false);
          }
        }}
        onDismiss={() => setPendingExportArtifact(null)}
      />

      <DriveCompletionModal
        confirmProject={completionConfirmProject}
        previewLabels={completionPreviewLabels}
        progress={completionProgress}
        isOnline={isOnline}
        driveConnected={driveAuth.signedIn && !driveAuth.tokenExpired}
        sunlightMode={settings.sunlightMode}
        onConfirmExportAll={(proj) => void handleConfirmCompleteAndExportDrive(proj)}
        onConfirmMarkOnly={(proj) => void handleConfirmMarkCompletedOnly(proj)}
        onCancelConfirm={() => setCompletionConfirmProject(null)}
        onCancelRunning={() => completionAbortRef.current?.abort()}
        onCloseFinished={() => setCompletionProgress(null)}
      />

      <PreClosureAuditModal
        report={auditReport}
        mode={auditMode}
        sunlightMode={settings.sunlightMode}
        onNavigateIssue={(item) => void handleNavigateAuditIssue(item)}
        onProceedAnyway={() => {
          const targetProjectId = auditReport?.projectId;
          setAuditReport(null);
          if (targetProjectId) {
            void openCompletionConfirmModal(targetProjectId);
          }
        }}
        onClose={() => setAuditReport(null)}
      />
    </div>
  );
}

function handleExecuteVoiceVoiceWrapper(
  fn: (cmd: ParsedVoiceCommand) => Promise<string>,
) {
  return fn;
}

export default App;
