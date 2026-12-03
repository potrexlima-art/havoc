import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { ensureDemoProject } from './db/seedDemo';
import {
  deleteProjectCascade,
  duplicateProjectWithData,
  loadIsolatedProjectData,
  migrateOrphanRecordsToDefaultService,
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
import {
  exportProjectToHavocPackage,
  findConflictingProject,
  importHavocPackage,
  mergeHavocPackage,
  parseHavocPackageText,
  type HavocProjectPackage,
} from './lib/havocPackage';
import { exportTextFileNativeOrWeb } from './lib/exporters/exportFileHelper';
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
import { LocalSyncModal } from './components/LocalSyncModal';
import { ErrorBoundary } from './components/ErrorBoundary';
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
  LiveTelemetry,
  ManualSketchRecord,
  NetworkSpan,
  PlacedCemigBlock,
  PoleAiAnalysis,
  Project,
  ProjectCroquiSettings,
  ProjectRoadProfile,
  PruningRecord,
  ServiceDropRecord,
  SurveyPoint,
  SurveyorProfile,
  TechnicalSectionRecord,
  TrackPoint,
  TransmissionCrossingRecord,
  VectorDrawingStroke,
} from './types/models';

type MainTab = 'MAP' | 'POINTS' | 'CROQUI' | 'AI' | 'ANGLES' | 'FIELD';

export function App() {
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<MainTab>('MAP');
  const [fieldSubTab, setFieldSubTab] = useState<FieldSubTab>('WEATHER');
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
  });
  const [servicesModalOpen, setServicesModalOpen] = useState(false);
  const [localSyncOpen, setLocalSyncOpen] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState<ParsedVoiceCommand | null>(null);
  const [quickVoiceOpen, setQuickVoiceOpen] = useState(false);
  const [quickVoiceListening, setQuickVoiceListening] = useState(false);
  const [quickVoiceText, setQuickVoiceText] = useState('');
  const [quickVoiceAnswer, setQuickVoiceAnswer] = useState('');
  const [pendingImportPkg, setPendingImportPkg] = useState<{
    pkg: HavocProjectPackage;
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

  // Point Capture Modal
  const [captureModalOpen, setCaptureModalOpen] = useState(false);
  const [editingPoint, setEditingPoint] = useState<SurveyPoint | null>(null);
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

  // Live Telemetry & RTK/BLE
  const [telemetry, setTelemetry] = useState<LiveTelemetry>(() => {
    const lat = -19.9227;
    const lng = -43.9451;
    const utm = latLngToUtm(lat, lng, 23);
    return {
      lat,
      lng,
      easting: utm.easting,
      northing: utm.northing,
      utmZone: utm.zone,
      utmHemisphere: utm.hemisphere,
      elevation: 873.5,
      elevationSource: 'MDE',
      accuracyM: 99,
      fixQuality: 'NONE',
      satellites: 0,
      hdop: 99,
      headingDeg: 0,
      speedKmh: 0,
      sourceLabel: 'Buscando GPS...',
      updatedAt: new Date().toISOString(),
    };
  });

  const [rtkSimulatorOn, setRtkSimulatorOn] = useState(false);
  const [bleConn, setBleConn] = useState<BleNmeaConnection | null>(null);
  const [nmeaLog, setNmeaLog] = useState<string[]>([]);
  const [isRecordingTrack, setIsRecordingTrack] = useState(false);
  const [activeTrackPoints, setActiveTrackPoints] = useState<TrackPoint[]>([]);
  const [toast, setToast] = useState('');

  const demRef = useRef<DemGrid | null>(null);
  demRef.current = dem;
  const hasAutoCenteredGpsRef = useRef(false);
  const hasCustomDemRef = useRef(false);

  const activeProject = projects.find((p) => p.id === settings.activeProjectId);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const loadProjectData = useCallback(async (projectId: string) => {
    setCroquiSnapshot('');
    setEditingPoint(null);
    setCaptureLatLng(null);
    setVoiceDraft(null);
    setPendingPruningCoord(null);
    setPendingClearanceSeed(null);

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
  }, []);

  // Boot offline-first DB and DEM
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const initialSettings = await ensureDemoProject();
        const envKey = getEnvGeminiApiKey();
        let hydratedSettings = initialSettings;
        if (!initialSettings.geminiApiKey?.trim() && envKey) {
          hydratedSettings = { ...initialSettings, geminiApiKey: envKey };
          await db.settings.put(hydratedSettings);
        }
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
        }
        setReady(true);
      } catch (err) {
        if (!cancelled) {
          console.error('[Havoc] Erro no boot:', err);
          setBootError(
            err instanceof Error ? err.message : 'Falha ao iniciar banco offline.',
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadProjectData]);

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
    const onOrientation = (ev: DeviceOrientationEvent) => {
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
        setTelemetry((prev) => ({
          ...prev,
          headingDeg: Number(heading.toFixed(1)),
        }));
      }
    };
    window.addEventListener('deviceorientation', onOrientation);
    return () => window.removeEventListener('deviceorientation', onOrientation);
  }, []);

  const applyDeviceGpsSample = useCallback((sample: GpsFixSample) => {
    const { lat, lng, altitude, accuracy, heading, speed } = sample;
    const utm = latLngToUtm(lat, lng);

    let activeDem = demRef.current;
    if (!hasCustomDemRef.current && !hasAutoCenteredGpsRef.current) {
      activeDem = createSyntheticMgDem(lat, lng);
      setDem(activeDem);
    }

    const demZ = sampleElevation(activeDem, lat, lng);
    const elev = demZ ?? (altitude !== null ? altitude : 850);

    setTelemetry((prev) => ({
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
      setFocusLatLng({ lat, lng });
    }
  }, []);

  // Internal Geolocation watcher (Capacitor native + Web fallback when RTK simulator & BLE are off)
  useEffect(() => {
    if (rtkSimulatorOn || bleConn) return;
    let stopFn: (() => void) | null = null;
    let cancelled = false;

    void startGpsWatch(
      (sample) => {
        if (!cancelled) applyDeviceGpsSample(sample);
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
  }, [rtkSimulatorOn, bleConn, applyDeviceGpsSample]);

  const handleLocateGps = useCallback(async () => {
    if (rtkSimulatorOn) {
      setRtkSimulatorOn(false);
    }
    showToast('Buscando sua posição GPS...');
    try {
      const sample = await fetchSingleGpsPosition();
      hasAutoCenteredGpsRef.current = false;
      applyDeviceGpsSample(sample);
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

  // Process incoming NMEA line
  const handleNmeaSentence = useCallback((sentence: string) => {
    setNmeaLog((prev) => [sentence, ...prev].slice(0, 30));
    const parsed = parseNmeaSentence(sentence);
    if (!parsed || !parsed.validChecksum) return;

    setTelemetry((prev) => {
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
    if (!rtkSimulatorOn || bleConn) return;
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
  }, [rtkSimulatorOn, bleConn, activeProject, handleNmeaSentence]);

  // Append active track point when recording
  useEffect(() => {
    if (!isRecordingTrack) return;
    setActiveTrackPoints((prev) => {
      const last = prev[prev.length - 1];
      if (
        last &&
        haversineDistanceM(last, { lat: telemetry.lat, lng: telemetry.lng }) < 1.5
      ) {
        return prev;
      }
      return [
        ...prev,
        {
          lat: telemetry.lat,
          lng: telemetry.lng,
          elevation: telemetry.elevation,
          accuracyM: telemetry.accuracyM,
          timestamp: new Date().toISOString(),
        },
      ];
    });
  }, [isRecordingTrack, telemetry.lat, telemetry.lng, telemetry.elevation, telemetry.accuracyM]);

  const updateSettings = async (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await db.settings.put(next);
  };

  const handleSelectProject = async (projectId: string) => {
    await updateSettings({ activeProjectId: projectId });
    const proj = projects.find((p) => p.id === projectId);
    if (proj) {
      setDem(createSyntheticMgDem(proj.centerLat, proj.centerLng));
      setFocusLatLng({ lat: proj.centerLat, lng: proj.centerLng });
      await loadProjectData(projectId);
    }
  };

  const handleCreateProject = async (name: string, municipality: string) => {
    const now = new Date().toISOString();
    const utm = latLngToUtm(telemetry.lat, telemetry.lng);
    const proj: Project = {
      id: `proj-${Date.now()}`,
      name,
      municipality,
      concessionaire: 'CEMIG-D',
      utmZone: utm.zone,
      utmHemisphere: utm.hemisphere,
      datum: 'SIRGAS 2000',
      centerLat: telemetry.lat,
      centerLng: telemetry.lng,
      createdAt: now,
      updatedAt: now,
    };
    await db.projects.put(proj);
    setProjects((prev) => [...prev, proj]);
    await updateSettings({ activeProjectId: proj.id });
    setDem(createSyntheticMgDem(proj.centerLat, proj.centerLng));
    await loadProjectData(proj.id);
    showToast(`Projeto "${name}" criado!`);
  };

  const handleCreateServiceFromModal = async (input: {
    name: string;
    serviceOrder: string;
    municipality: string;
    concessionaire: string;
    utmZone: number;
    responsibleName: string;
  }) => {
    const now = new Date().toISOString();
    const utm = latLngToUtm(telemetry.lat, telemetry.lng, input.utmZone);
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
    const proj: Project = {
      id: `proj-${Date.now()}`,
      name: input.name,
      serviceOrder: input.serviceOrder || undefined,
      municipality: input.municipality,
      concessionaire: input.concessionaire || 'CEMIG-D',
      responsibleEngineer: surveyor.fullName || undefined,
      crea: surveyor.registryNumber || undefined,
      surveyor,
      utmZone: input.utmZone || utm.zone,
      utmHemisphere: utm.hemisphere,
      datum: 'SIRGAS 2000',
      centerLat: telemetry.lat,
      centerLng: telemetry.lng,
      createdAt: now,
      updatedAt: now,
    };
    await db.projects.put(proj);
    setProjects((prev) => [...prev, proj]);
    await updateSettings({ activeProjectId: proj.id });
    setDem(createSyntheticMgDem(proj.centerLat, proj.centerLng));
    setFocusLatLng({ lat: proj.centerLat, lng: proj.centerLng });
    await loadProjectData(proj.id);
    showToast(`Novo serviço "${proj.name}" iniciado com área limpa!`);
  };

  const handleUpdateServiceHeader = async (
    proj: Project,
    patch: {
      name: string;
      serviceOrder: string;
      municipality: string;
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
      municipality: patch.municipality,
      concessionaire: patch.concessionaire || 'CEMIG-D',
      utmZone: patch.utmZone,
      responsibleEngineer: patch.responsibleName || proj.responsibleEngineer,
      surveyor: nextSurveyor,
      updatedAt: new Date().toISOString(),
    };
    await db.projects.put(updated);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    showToast(`Cabeçalho de "${updated.name}" atualizado!`);
  };

  const handleDuplicateService = async (projectId: string) => {
    const cloned = await duplicateProjectWithData(projectId);
    if (!cloned) return;
    setProjects((prev) => [...prev, cloned]);
    await updateSettings({ activeProjectId: cloned.id });
    setDem(createSyntheticMgDem(cloned.centerLat, cloned.centerLng));
    setFocusLatLng({ lat: cloned.centerLat, lng: cloned.centerLng });
    await loadProjectData(cloned.id);
    showToast(`Serviço duplicado: "${cloned.name}"!`);
  };

  const handleDeleteService = async (projectId: string) => {
    if (projects.length <= 1) {
      showToast('Mantenha pelo menos um serviço cadastrado.');
      return;
    }
    const remaining = projects.filter((p) => p.id !== projectId);
    await deleteProjectCascade(projectId);
    setProjects(remaining);
    if (settings.activeProjectId === projectId && remaining[0]) {
      const nextProj = remaining[0];
      await updateSettings({ activeProjectId: nextProj.id });
      setDem(createSyntheticMgDem(nextProj.centerLat, nextProj.centerLng));
      setFocusLatLng({ lat: nextProj.centerLat, lng: nextProj.centerLng });
      await loadProjectData(nextProj.id);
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
    const merged: ProjectCroquiSettings = {
      basemapMode: activeProject.croquiSettings?.basemapMode ?? 'SATELLITE',
      satOpacity: activeProject.croquiSettings?.satOpacity ?? 0.78,
      showGrid: activeProject.croquiSettings?.showGrid ?? true,
      showPrunings: activeProject.croquiSettings?.showPrunings ?? true,
      showClearances: activeProject.croquiSettings?.showClearances ?? true,
      ...patch,
    };
    const updated: Project = {
      ...activeProject,
      croquiSettings: merged,
      updatedAt: new Date().toISOString(),
    };
    await db.projects.put(updated);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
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
    setCaptureLatLng({
      lat: telemetry.lat,
      lng: telemetry.lng,
      elevation: telemetry.elevation,
      fixQuality: telemetry.fixQuality,
      accuracyM: telemetry.accuracyM,
      elevationSource: telemetry.elevationSource,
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
      const { filename, json } = await exportProjectToHavocPackage(targetId);
      await exportTextFileNativeOrWeb(
        json,
        filename,
        'application/json;charset=utf-8',
        `Compartilhar Pacote Havoc (${filename})`,
      );
      showToast(`Pacote "${filename}" exportado com fotos e dados!`);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Erro ao exportar pacote .havoc.',
      );
    }
  };

  const finalizeHavocImport = async (
    pkg: HavocProjectPackage,
    strategy: 'REPLACE' | 'NEW_COPY',
  ) => {
    try {
      const imported = await importHavocPackage(pkg, strategy);
      const all = await db.projects.toArray();
      setProjects(all);
      await updateSettings({ activeProjectId: imported.id });
      setDem(createSyntheticMgDem(imported.centerLat, imported.centerLng));
      setFocusLatLng({ lat: imported.centerLat, lng: imported.centerLng });
      await loadProjectData(imported.id);
      setPendingImportPkg(null);
      setServicesModalOpen(false);
      showToast(
        `Serviço "${imported.name}" importado com sucesso (${pkg.data.points.length} pontos, ${pkg.data.photos.length} fotos)!`,
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao importar arquivo .havoc.',
      );
    }
  };

  const handleImportHavocPackage = async (file: File) => {
    try {
      const rawText = await file.text();
      const pkg = parseHavocPackageText(rawText);
      const conflict = await findConflictingProject(pkg);
      if (conflict) {
        setPendingImportPkg({ pkg, existingName: conflict.name });
        return;
      }
      await finalizeHavocImport(pkg, 'REPLACE');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Arquivo .havoc inválido.',
      );
    }
  };

  const handleMergeHavocPackageFile = async (file: File) => {
    if (!activeProject) return;
    try {
      const rawText = await file.text();
      const pkg = parseHavocPackageText(rawText);
      const summary = await mergeHavocPackage(activeProject.id, pkg);
      const all = await db.projects.toArray();
      setProjects(all);
      await loadProjectData(activeProject.id);
      showToast(
        `Mesclado: +${summary.addedPoints} pontos (${summary.updatedPoints} atualizados), +${summary.addedPhotos} fotos (${summary.mergedTotalRecords} registros).`,
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao mesclar pacote .havoc.',
      );
    }
  };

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
    };
    await db.prunings.put(updated);
    setPrunings((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    showToast(`${updated.code} reposicionada!`);
  };

  const handleUpdatePruning = async (updated: PruningRecord) => {
    await db.prunings.put(updated);
    setPrunings((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    showToast(`Fotos/dados da poda ${updated.code} salvos!`);
  };

  const handleUpdateAnnotation = async (updated: CroquiAnnotation) => {
    await db.croquiAnnotations.put(updated);
    setAnnotations((prev) =>
      prev.map((a) => (a.id === updated.id ? updated : a)),
    );
    showToast('Texto do croqui atualizado!');
  };

  const handleUploadDemFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const lower = file.name.toLowerCase();
      const grid = lower.endsWith('.hgt')
        ? parseHgtBuffer(buf, file.name, {
            minLat: Math.floor(telemetry.lat),
            minLng: Math.floor(telemetry.lng),
          })
        : await parseGeoTiffBuffer(buf, file.name, {
            lat: telemetry.lat,
            lng: telemetry.lng,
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
    await db.points.put(point);
    if (pointPhotos.length > 0) {
      await db.photos.bulkPut(pointPhotos);
    }
    if (deletedPhotoIds.length > 0) {
      await db.photos.bulkDelete(deletedPhotoIds);
    }
    setPoints((prev) => {
      const exists = prev.some((p) => p.id === point.id);
      return exists
        ? prev.map((p) => (p.id === point.id ? point : p))
        : [...prev, point];
    });
    setPhotos((prev) => {
      const kept = prev.filter(
        (ph) =>
          !deletedPhotoIds.includes(ph.id) &&
          !pointPhotos.some((np) => np.id === ph.id),
      );
      return [...pointPhotos, ...kept];
    });
    showToast(`${point.code} salvo offline!`);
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
        return `${a.code} → ${b.code}`;
      }
    }

    const seq =
      cmd.pointNumber ??
      (points.reduce((m, p) => Math.max(m, p.sequenceNumber), 0) + 1);
    const existing = points.find((p) => p.sequenceNumber === seq);
    const now = new Date().toISOString();

    // Slightly offset each voice-created new point if GPS didn't move yet
    const lat = existing
      ? existing.lat
      : Number((telemetry.lat + (seq - 1) * 0.00018).toFixed(7));
    const lng = existing
      ? existing.lng
      : Number((telemetry.lng + (seq - 1) * 0.00014).toFixed(7));
    const utm = latLngToUtm(lat, lng, activeProject.utmZone);
    const elev = sampleElevation(dem, lat, lng) ?? telemetry.elevation;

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
      elevationSource: telemetry.elevationSource,
      accuracyM: telemetry.accuracyM,
      fixQuality: telemetry.fixQuality,
      azimuthDeg: telemetry.headingDeg,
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
      }
    }

    return pt.code;
  };

  const handleToggleTrackRecording = async () => {
    if (!activeProject) return;
    if (!isRecordingTrack) {
      setActiveTrackPoints([
        {
          lat: telemetry.lat,
          lng: telemetry.lng,
          elevation: telemetry.elevation,
          accuracyM: telemetry.accuracyM,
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

  if (!ready || !activeProject) {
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
        <div className="mt-10 text-xs font-bold text-slate-300 border-t border-slate-800 pt-3">
          Desenvolvido por <span className="text-amber-400">Brayan Lima Silva</span>
        </div>
      </div>
    );
  }

  const nextSeq =
    points.reduce((max, p) => Math.max(max, p.sequenceNumber), 0) + 1;

  const rootTheme = settings.sunlightMode
    ? 'bg-slate-100 text-slate-900'
    : 'bg-slate-950 text-slate-100';

  return (
    <div className={`h-[100dvh] w-full flex flex-col overflow-hidden ${rootTheme}`}>
      <TopTelemetryBar
        projects={projects}
        activeProject={activeProject}
        telemetry={telemetry}
        isOnline={isOnline}
        sunlightMode={settings.sunlightMode}
        onSelectProject={handleSelectProject}
        onCreateProject={handleCreateProject}
        onOpenServicesManager={() => setServicesModalOpen(true)}
        onOpenLocalSync={() => setLocalSyncOpen(true)}
        onToggleSunlight={() =>
          updateSettings({ sunlightMode: !settings.sunlightMode })
        }
        onOpenRtkConfig={() => {
          setFieldSubTab('RTK_CONFIG');
          setActiveTab('FIELD');
        }}
      />

      {toast && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 z-[1000] px-4 py-2 rounded-full bg-amber-500 text-slate-950 font-black text-xs shadow-2xl">
          {toast}
        </div>
      )}

      <main className="flex-1 min-h-0 relative overflow-hidden">
        {activeTab === 'MAP' && (
          <ErrorBoundary title="Erro ao renderizar o Mapa">
            <MapWorkspace
              points={points}
              spans={spans}
              photos={photos}
              prunings={prunings}
              clearances={clearances}
              tracks={tracks}
              activeTrackPoints={activeTrackPoints}
              isRecordingTrack={isRecordingTrack}
              telemetry={telemetry}
              utmZone={activeProject.utmZone}
              dem={dem}
              mbtiles={mbtiles}
              settings={settings}
              focusLatLng={focusLatLng}
              onUpdateSettings={updateSettings}
              onUploadDemFile={handleUploadDemFile}
              onUploadMbTilesFile={handleUploadMbTilesFile}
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
            onAddPointHere={() => {
              setEditingPoint(null);
              setCaptureLatLng({
                lat: telemetry.lat,
                lng: telemetry.lng,
                elevation: telemetry.elevation,
              });
              setCaptureModalOpen(true);
            }}
            onEditPoint={(pt) => {
              setEditingPoint(pt);
              setCaptureLatLng(null);
              setCaptureModalOpen(true);
            }}
            onDeletePoint={handleDeletePoint}
            onFocusOnMap={(pt) => {
              setFocusLatLng({ lat: pt.lat, lng: pt.lng });
              setActiveTab('MAP');
            }}
          />
        )}

        {activeTab === 'CROQUI' && (
          <CroquiWorkspace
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
            telemetry={telemetry}
            sunlightMode={settings.sunlightMode}
            tabletRamSaverMode={settings.tabletRamSaverMode ?? false}
            satelliteProvider={settings.satelliteProvider ?? 'GOOGLE_HYBRID'}
            onUpdateSatelliteProvider={(prov) =>
              void updateSettings({ satelliteProvider: prov })
            }
            onUpdateProjectCroquiSettings={(patch) =>
              void handleUpdateProjectCroquiSettings(patch)
            }
            onQuickVoiceCapture={() => void handleOpenQuickVoice()}
            onAddSpan={async (sp) => {
              await db.spans.put(sp);
              setSpans((prev) => [...prev, sp]);
            }}
            onUpdateSpan={async (sp) => {
              await db.spans.put(sp);
              setSpans((prev) => prev.map((s) => (s.id === sp.id ? sp : s)));
              showToast('Condutores BT/MT do vão atualizados!');
            }}
            onDeleteSpan={async (id) => {
              await db.spans.delete(id);
              setSpans((prev) => prev.filter((s) => s.id !== id));
            }}
            onAddFence={async (fn) => {
              await db.fences.put(fn);
              setFences((prev) => [...prev, fn]);
              showToast(`Cerca ${fn.wireCount}${fn.fenceType} lançada!`);
            }}
            onUpdateFence={async (fn) => {
              await db.fences.put(fn);
              setFences((prev) => prev.map((f) => (f.id === fn.id ? fn : f)));
              showToast('Cerca atualizada!');
            }}
            onDeleteFence={async (id) => {
              await db.fences.delete(id);
              setFences((prev) => prev.filter((f) => f.id !== id));
            }}
            onAddAnnotation={async (ann) => {
              await db.croquiAnnotations.put(ann);
              setAnnotations((prev) => [...prev, ann]);
            }}
            onUpdateAnnotation={handleUpdateAnnotation}
            onDeleteAnnotation={async (id) => {
              await db.croquiAnnotations.delete(id);
              setAnnotations((prev) => prev.filter((a) => a.id !== id));
            }}
            onSelectPoint={(pt) => {
              setEditingPoint(pt);
              setCaptureLatLng(null);
              setCaptureModalOpen(true);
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
            onSaveCroquiSnapshot={(png) => setCroquiSnapshot(png)}
            onAddManualSketch={async (sk) => {
              await db.manualSketches.put(sk);
              setManualSketches((prev) => [...prev, sk]);
              showToast(`Croqui manual "${sk.title}" vinculado!`);
            }}
            onUpdateManualSketch={async (sk) => {
              await db.manualSketches.put(sk);
              setManualSketches((prev) =>
                prev.map((x) => (x.id === sk.id ? sk : x)),
              );
            }}
            onDeleteManualSketch={async (id) => {
              await db.manualSketches.delete(id);
              setManualSketches((prev) => prev.filter((x) => x.id !== id));
            }}
            onAddVectorDrawing={async (stroke) => {
              await db.vectorDrawings.put(stroke);
              setVectorDrawings((prev) => [...prev, stroke]);
            }}
            onDeleteVectorDrawing={async (id) => {
              await db.vectorDrawings.delete(id);
              setVectorDrawings((prev) => prev.filter((v) => v.id !== id));
            }}
            onAddTechnicalSection={async (sec) => {
              await db.technicalSections.put(sec);
              setTechnicalSections((prev) => [...prev, sec]);
              showToast(`${sec.label} gerado!`);
            }}
            onDeleteTechnicalSection={async (id) => {
              await db.technicalSections.delete(id);
              setTechnicalSections((prev) => prev.filter((s) => s.id !== id));
            }}
            onAddCemigBlock={async (blk) => {
              await db.cemigBlocks.put(blk);
              setCemigBlocks((prev) => [...prev, blk]);
              showToast(`Bloco ${blk.kind} inserido no croqui!`);
            }}
            onUpdateCemigBlock={async (blk) => {
              await db.cemigBlocks.put(blk);
              setCemigBlocks((prev) => prev.map((b) => (b.id === blk.id ? blk : b)));
            }}
            onDeleteCemigBlock={async (id) => {
              await db.cemigBlocks.delete(id);
              setCemigBlocks((prev) => prev.filter((b) => b.id !== id));
            }}
            onUpdatePointBlockTransform={async (pointId, patch) => {
              const target = points.find((p) => p.id === pointId);
              if (!target) return;
              const updated: SurveyPoint = {
                ...target,
                ...patch,
                updatedAt: new Date().toISOString(),
              };
              await db.points.put(updated);
              setPoints((prev) => prev.map((p) => (p.id === pointId ? updated : p)));
            }}
            onOpenClearance={() => {
              setFieldSubTab('CLEARANCE');
              setActiveTab('FIELD');
            }}
          />
        )}

        {activeTab === 'AI' && (
          <AssistantPanel
            project={activeProject}
            points={points}
            messages={chatMessages}
            telemetry={telemetry}
            settings={settings}
            sunlightMode={settings.sunlightMode}
            onUpdateSettings={updateSettings}
            onAddChatMessage={async (msg) => {
              await db.chatMessages.put(msg);
              setChatMessages((prev) => [...prev, msg]);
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
            telemetry={telemetry}
            sunlightMode={settings.sunlightMode}
          />
        )}

        {activeTab === 'FIELD' && (
          <FieldModulesPanel
            key={fieldSubTab}
            initialSubTab={fieldSubTab}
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
            telemetry={telemetry}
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
            onAddPruning={async (pd) => {
              await db.prunings.put(pd);
              setPrunings((prev) => [...prev, pd]);
              showToast(`${pd.code} registrada!`);
            }}
            onUpdatePruning={handleUpdatePruning}
            onDeletePruning={async (id) => {
              await db.prunings.delete(id);
              setPrunings((prev) => prev.filter((p) => p.id !== id));
            }}
            onAddServiceDrop={async (sd) => {
              await db.serviceDrops.put(sd);
              setServiceDrops((prev) => [...prev, sd]);
              showToast('Ramal cadastrado!');
            }}
            onDeleteServiceDrop={async (id) => {
              await db.serviceDrops.delete(id);
              setServiceDrops((prev) => prev.filter((d) => d.id !== id));
            }}
            onSaveClearance={async (cl) => {
              await db.clearances.put(cl);
              setClearances((prev) => {
                const exists = prev.some((c) => c.id === cl.id);
                return exists
                  ? prev.map((c) => (c.id === cl.id ? cl : c))
                  : [cl, ...prev];
              });
              showToast('Levantamento de afastamento salvo!');
            }}
            onDeleteClearance={async (id) => {
              await db.clearances.delete(id);
              setClearances((prev) => prev.filter((c) => c.id !== id));
            }}
            onSaveHighwayOccupation={async (rec) => {
              await db.highwayOccupations.put(rec);
              setHighwayOccupations((prev) => {
                const exists = prev.some((r) => r.id === rec.id);
                return exists
                  ? prev.map((r) => (r.id === rec.id ? rec : r))
                  : [rec, ...prev];
              });
              showToast(`Ocupação de faixa "${rec.highwayName}" salva!`);
            }}
            onDeleteHighwayOccupation={async (id) => {
              await db.highwayOccupations.delete(id);
              setHighwayOccupations((prev) => prev.filter((r) => r.id !== id));
            }}
            onSaveTransmissionCrossing={async (rec) => {
              await db.transmissionCrossings.put(rec);
              setTransmissionCrossings((prev) => {
                const exists = prev.some((r) => r.id === rec.id);
                return exists
                  ? prev.map((r) => (r.id === rec.id ? rec : r))
                  : [rec, ...prev];
              });
              showToast(`Travessia "${rec.ltName}" salva!`);
            }}
            onDeleteTransmissionCrossing={async (id) => {
              await db.transmissionCrossings.delete(id);
              setTransmissionCrossings((prev) => prev.filter((r) => r.id !== id));
            }}
            onSaveSurveyorProfile={handleSaveSurveyorProfile}
            onExportHavocPackage={() => handleExportHavocPackage(activeProject.id)}
            onImportHavocPackage={handleImportHavocPackage}
            onMergeHavocPackage={handleMergeHavocPackageFile}
            onOpenLocalSync={() => setLocalSyncOpen(true)}
          />
        )}
      </main>

      {/* Bottom Mobile Navigation */}
      <nav
        className={`shrink-0 z-40 border-t px-1 py-1 grid grid-cols-6 gap-0.5 ${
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
      {quickVoiceOpen && (
        <div className="fixed inset-0 z-[1050] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-purple-500/50 bg-slate-900 text-slate-100 p-4 shadow-2xl space-y-3">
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
        </div>
      )}

      {/* Services / Projects Manager Modal */}
      <ServicesManagerModal
        isOpen={servicesModalOpen}
        activeProjectId={activeProject.id}
        defaultSurveyor={settings.defaultSurveyorProfile}
        sunlightMode={settings.sunlightMode}
        onClose={() => setServicesModalOpen(false)}
        onSelectProject={handleSelectProject}
        onCreateService={handleCreateServiceFromModal}
        onUpdateServiceHeader={handleUpdateServiceHeader}
        onDuplicateService={handleDuplicateService}
        onDeleteService={handleDeleteService}
        onExportHavocPackage={handleExportHavocPackage}
        onImportHavocPackage={handleImportHavocPackage}
      />

      {/* .havoc Import Conflict Resolution Modal */}
      {pendingImportPkg && (
        <div className="fixed inset-0 z-[1150] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-amber-500/50 bg-slate-900 text-slate-100 p-4 shadow-2xl space-y-3 text-xs">
            <h3 className="font-black text-sm text-amber-400">
              Serviço já existente neste dispositivo
            </h3>
            <p className="opacity-85 leading-relaxed">
              O pacote <b>{pendingImportPkg.pkg.project.name}</b> possui o mesmo ID do serviço já salvo{' '}
              <b>&quot;{pendingImportPkg.existingName}&quot;</b> ({pendingImportPkg.pkg.data.points.length} pontos,{' '}
              {pendingImportPkg.pkg.data.photos.length} fotos). Como deseja importar?
            </p>
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                type="button"
                onClick={() =>
                  void finalizeHavocImport(pendingImportPkg.pkg, 'REPLACE')
                }
                className="flex-1 px-3 py-2 rounded-xl bg-amber-500 text-slate-950 font-black"
              >
                Substituir / Atualizar Existente
              </button>
              <button
                type="button"
                onClick={() =>
                  void finalizeHavocImport(pendingImportPkg.pkg, 'NEW_COPY')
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
        </div>
      )}

      {/* Point + Conota Camera Modal */}
      {captureModalOpen && (
        <PointCaptureModal
          isOpen={captureModalOpen}
          project={activeProject}
          telemetry={telemetry}
          existingPoint={editingPoint}
          initialLatLng={captureLatLng}
          nextSequenceNumber={nextSeq}
          existingPhotos={
            editingPoint
              ? photos.filter((ph) => ph.pointId === editingPoint.id)
              : []
          }
          allPoints={points}
          onAddFence={async (fn) => {
            await db.fences.put(fn);
            setFences((prev) => [...prev, fn]);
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
          onClose={() => {
            setCaptureModalOpen(false);
            setVoiceDraft(null);
          }}
          onSavePoint={handleSavePoint}
        />
      )}

      {activeProject && (
        <LocalSyncModal
          isOpen={localSyncOpen}
          project={activeProject}
          sunlightMode={settings.sunlightMode}
          onClose={() => setLocalSyncOpen(false)}
          onExportHavocPackage={() => handleExportHavocPackage(activeProject.id)}
          onMergedProjectData={async (summaryMsg) => {
            const all = await db.projects.toArray();
            setProjects(all);
            await loadProjectData(activeProject.id);
            showToast(summaryMsg);
          }}
        />
      )}
    </div>
  );
}

function handleExecuteVoiceVoiceWrapper(
  fn: (cmd: ParsedVoiceCommand) => Promise<string>,
) {
  return fn;
}

export default App;
