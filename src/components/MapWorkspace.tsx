import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import { beginAppInteraction, endAppInteraction } from '../lib/interactionGuard';
import { computeCrosshairRulerTelemetry } from '../lib/croquiCadTools';
import {
  getLiveTelemetry,
  subscribeTelemetry,
  useLiveTelemetry,
} from '../lib/telemetryStore';
import {
  computeKmlBounds,
  parseKmlOrKmzFile,
} from '../lib/kmlImporter';
import {
  Building2,
  CloudDownload,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  FileUp,
  Layers,
  Link2,
  LocateFixed,
  MapPinPlus,
  Mic,
  Mountain,
  Move,
  Navigation,
  Play,
  Repeat,
  Ruler,
  Satellite,
  Square,
  Trash2,
  Trees,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  CEMIG_COLORS,
  type AppSettings,
  type ClearanceRecord,
  type CroquiAnnotation,
  type ElevationSource,
  type FieldPhoto,
  type GnssFixQuality,
  type GnssTrack,
  type KmlOverlayData,
  type LiveTelemetry,
  type NetworkSpan,
  type NetworkType,
  type PoleStatus,
  type PruningRecord,
  type SatelliteProvider,
  type SurveyPoint,
} from '../types/models';
import { SATELLITE_PROVIDERS } from '../lib/satelliteProviders';
import {
  createOfflineAwareTileLayer,
  type OfflineBounds,
} from '../lib/offlineTileCache';
import { isValidGpsCoord } from '../lib/reverseGeocode';
import {
  loadMapViewport,
  saveMapViewport,
} from '../lib/mapViewportStorage';
import { OfflineMapsPanel } from './OfflineMapsPanel';
import {
  generateContours,
  renderHypsometryDataUrl,
  sampleElevation,
  type DemGrid,
} from '../lib/dem';
import { latLngToUtm, utmDistanceM, utmToLatLng } from '../lib/coords';
import { computeClearanceFootprintUtm } from '../lib/clearanceTemplates';
import { validateAllPoleAngles } from '../lib/deflectionAndSummary';
import {
  extractSpanReplicationTemplate,
  resolveSpanEndpoints,
} from '../lib/fieldReplication';
import {
  CABLE_TBD_OPTION_LABEL,
  CABLE_TBD_VALUE,
  CEMIG_BT_CABLE_PRESETS,
  CEMIG_MT_CABLE_PRESETS,
  buildCombinedCableType,
} from '../lib/spanCables';
import {
  buildClearanceSeedFromVertices,
  type CaptureMode,
  type CapturedCoordTarget,
  type ClearanceDraftSeed,
  type ManualTargetKind,
} from '../lib/manualCapture';
import type { MbTilesArchive } from '../lib/mbtiles';

// Blindagem global contra TypeError no L.Canvas (_ctx indefinido durante troca de aba/modal/serviço)
if (typeof window !== 'undefined' && L?.Canvas?.prototype) {
  const canvasProto = L.Canvas.prototype as unknown as {
    __havocCanvasPatched?: boolean;
    _clear?: () => void;
    _redraw?: () => void;
    _ctx?: CanvasRenderingContext2D | null;
    _container?: HTMLElement | null;
  };
  if (!canvasProto.__havocCanvasPatched) {
    canvasProto.__havocCanvasPatched = true;
    const origClear = canvasProto._clear;
    const origRedraw = canvasProto._redraw;
    if (typeof origClear === 'function') {
      canvasProto._clear = function patchedClear(this: typeof canvasProto) {
        if (!this._ctx || !this._container || !this._container.parentNode) {
          return;
        }
        return origClear.call(this);
      };
    }
    if (typeof origRedraw === 'function') {
      canvasProto._redraw = function patchedRedraw(this: typeof canvasProto) {
        if (!this._ctx || !this._container || !this._container.parentNode) {
          return;
        }
        return origRedraw.call(this);
      };
    }
  }
}

// Blindagem global contra TypeError: Cannot read properties of undefined (reading '_leaflet_pos')
if (typeof window !== 'undefined' && L?.Map?.prototype) {
  const mapProto = L.Map.prototype as unknown as {
    __havocMapPanePatched?: boolean;
    _getMapPanePos?: () => L.Point;
    _mapPane?: (HTMLElement & { _leaflet_pos?: L.Point }) | null;
  };
  if (!mapProto.__havocMapPanePatched) {
    mapProto.__havocMapPanePatched = true;
    const origGetMapPanePos = mapProto._getMapPanePos;
    if (typeof origGetMapPanePos === 'function') {
      mapProto._getMapPanePos = function patchedGetMapPanePos(this: typeof mapProto) {
        if (!this._mapPane || !this._mapPane._leaflet_pos) {
          return L.point(0, 0);
        }
        return origGetMapPanePos.call(this);
      };
    }
  }
}

if (typeof window !== 'undefined' && L?.DomUtil) {
  const domUtil = L.DomUtil as unknown as {
    __havocDomUtilPatched?: boolean;
    getPosition?: (el: HTMLElement | null | undefined) => L.Point;
  };
  if (!domUtil.__havocDomUtilPatched) {
    domUtil.__havocDomUtilPatched = true;
    const origGetPosition = domUtil.getPosition;
    if (typeof origGetPosition === 'function') {
      domUtil.getPosition = function patchedGetPosition(
        el: HTMLElement | null | undefined,
      ) {
        if (!el) return L.point(0, 0);
        return origGetPosition.call(this, el);
      };
    }
  }
}

interface MapWorkspaceProps {
  projectId?: string;
  projectName?: string;
  points: SurveyPoint[];
  spans: NetworkSpan[];
  annotations?: CroquiAnnotation[];
  kmlOverlay?: KmlOverlayData;
  photos?: FieldPhoto[];
  prunings: PruningRecord[];
  clearances?: ClearanceRecord[];
  tracks: GnssTrack[];
  activeTrackPoints: Array<{ lat: number; lng: number }>;
  isRecordingTrack: boolean;
  telemetry: LiveTelemetry;
  utmZone: number;
  dem: DemGrid | null;
  mbtiles: MbTilesArchive | null;
  settings: AppSettings;
  focusLatLng?: { lat: number; lng: number } | null;
  onClearFocusLatLng?: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onUploadDemFile: (file: File) => Promise<void>;
  onUploadMbTilesFile: (file: File) => Promise<void>;
  onImportKmlOverlay?: (
    kml: KmlOverlayData,
    mode: 'REFERENCE' | 'CONVERT',
  ) => Promise<void>;
  onToggleKmlVisibility?: (visible?: boolean) => Promise<void>;
  onAddAnnotation?: (ann: CroquiAnnotation) => Promise<void>;
  onUpdateAnnotation?: (ann: CroquiAnnotation) => Promise<void>;
  onDeleteAnnotation?: (id: string) => Promise<void>;
  onCapturePointAt: (
    lat: number,
    lng: number,
    elev?: number,
    options?: {
      fixQuality?: GnssFixQuality;
      accuracyM?: number;
      elevationSource?: ElevationSource;
    },
  ) => void;
  onMovePoint: (
    pointId: string,
    lat: number,
    lng: number,
    elev?: number,
  ) => Promise<void>;
  onMovePruning?: (
    pruningId: string,
    lat: number,
    lng: number,
    elev?: number,
  ) => Promise<void>;
  onCapturePruningAt?: (target: CapturedCoordTarget) => void;
  onCaptureClearanceVertices?: (seed: ClearanceDraftSeed) => void;
  onSelectPoint: (pt: SurveyPoint) => void;
  onToggleTrackRecording: () => void;
  onOpenVoiceAssistant: () => void;
  onQuickVoiceCapture?: () => void;
  onOpenClearance?: () => void;
  onLocateGps?: () => Promise<void> | void;
  onAddSpan?: (span: NetworkSpan) => Promise<void>;
  lastSpanTemplate?: NetworkSpan | null;
  repeatLastPoleContinuous?: boolean;
  onToggleRepeatLastPoleContinuous?: (enabled: boolean) => void;
  repeatLastSpanContinuous?: boolean;
  onToggleRepeatLastSpanContinuous?: (enabled: boolean) => void;
}

const MapCompassBadge = memo(() => {
  const telemetry = useLiveTelemetry();
  return (
    <div className="min-h-[36px] bg-slate-950/95 border border-slate-700 text-slate-100 rounded-xl px-2 py-1 flex items-center gap-1 flex-shrink-0">
      <Navigation
        className="w-3.5 h-3.5 text-red-500 transition-transform duration-200"
        style={{ transform: `rotate(${telemetry.headingDeg}deg)` }}
      />
      <span className="text-[10px] font-mono font-black text-amber-400">
        {telemetry.headingDeg.toFixed(0)}°
      </span>
    </div>
  );
});

export const MapWorkspace: React.FC<MapWorkspaceProps> = memo(({
  projectId = '',
  projectName,
  points,
  spans,
  annotations = [],
  kmlOverlay,
  photos = [],
  prunings,
  clearances = [],
  tracks,
  activeTrackPoints,
  isRecordingTrack,
  telemetry,
  utmZone,
  dem,
  mbtiles,
  settings,
  focusLatLng,
  onClearFocusLatLng,
  onUpdateSettings,
  onUploadDemFile,
  onUploadMbTilesFile,
  onImportKmlOverlay,
  onToggleKmlVisibility,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onCapturePointAt,
  onMovePoint,
  onMovePruning,
  onCapturePruningAt,
  onCaptureClearanceVertices,
  onSelectPoint,
  onToggleTrackRecording,
  onOpenVoiceAssistant,
  onQuickVoiceCapture,
  onOpenClearance,
  onLocateGps,
  onAddSpan,
  lastSpanTemplate = null,
  repeatLastPoleContinuous = false,
  onToggleRepeatLastPoleContinuous,
  repeatLastSpanContinuous = false,
  onToggleRepeatLastSpanContinuous,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.Layer | null>(null);
  const hypsometryLayerRef = useRef<L.ImageOverlay | null>(null);
  const contourGroupRef = useRef<L.LayerGroup | null>(null);
  const kmlGroupRef = useRef<L.LayerGroup | null>(null);
  const featuresGroupRef = useRef<L.LayerGroup | null>(null);
  const gpsMarkerRef = useRef<L.CircleMarker | null>(null);
  const guideLineRef = useRef<L.Polyline | null>(null);
  const guideCircleRef = useRef<L.Circle | null>(null);
  const rulerDistRef = useRef<HTMLDivElement | null>(null);
  const rulerUtmRef = useRef<HTMLDivElement | null>(null);
  const kmlInputRef = useRef<HTMLInputElement | null>(null);

  const gpsEnabled = settings.gpsEnabled !== false;
  const [mapReady, setMapReady] = useState(false);
  const [boundsVersion, setBoundsVersion] = useState(0);
  const [showLayerMenu, setShowLayerMenu] = useState(false);
  const [showOfflinePanel, setShowOfflinePanel] = useState(false);
  const [offlineStatusLabel, setOfflineStatusLabel] = useState<string | null>(null);
  const [offlinePreviewBounds, setOfflinePreviewBounds] = useState<OfflineBounds | null>(null);
  const offlineRectLayerRef = useRef<L.Rectangle | null>(null);
  const hasResolvedInitialViewRef = useRef(false);
  const userMovedMapRef = useRef(false);
  const projectIdRef = useRef(projectId);
  projectIdRef.current = projectId;

  const getCurrentMapBounds = useCallback((): OfflineBounds | null => {
    const map = mapRef.current;
    if (!map) return null;
    const b = map.getBounds();
    return {
      north: b.getNorth(),
      south: b.getSouth(),
      east: b.getEast(),
      west: b.getWest(),
    };
  }, []);

  const getCurrentMapCenter = useCallback((): { lat: number; lng: number } | null => {
    const map = mapRef.current;
    if (!map) return null;
    const c = map.getCenter();
    return { lat: c.lat, lng: c.lng };
  }, []);

  const getCurrentGpsCenter = useCallback((): { lat: number; lng: number } | null => {
    const t = getLiveTelemetry();
    if (!isValidGpsCoord(t.lat, t.lng)) return null;
    return { lat: t.lat, lng: t.lng };
  }, []);

  const handleOfflineBusyChange = useCallback(
    (busy: boolean, progressLabel?: string) => {
      setOfflineStatusLabel(busy ? (progressLabel ?? '...') : null);
    },
    [],
  );

  const handleCloseOfflinePanel = useCallback(() => {
    setShowOfflinePanel(false);
    setOfflinePreviewBounds(null);
  }, []);

  const handleFocusOfflineBounds = useCallback((b: OfflineBounds) => {
    const map = mapRef.current;
    if (!map) return;
    map.fitBounds(
      [
        [b.south, b.west],
        [b.north, b.east],
      ],
      { padding: [24, 24] },
    );
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (offlineRectLayerRef.current) {
      offlineRectLayerRef.current.remove();
      offlineRectLayerRef.current = null;
    }
    if (!map || !mapReady || !offlinePreviewBounds) return;
    const rect = L.rectangle(
      [
        [offlinePreviewBounds.south, offlinePreviewBounds.west],
        [offlinePreviewBounds.north, offlinePreviewBounds.east],
      ],
      {
        color: '#F59E0B',
        weight: 2,
        dashArray: '6 4',
        fillColor: '#F59E0B',
        fillOpacity: 0.08,
        interactive: false,
      },
    ).addTo(map);
    offlineRectLayerRef.current = rect;
    return () => {
      rect.remove();
      if (offlineRectLayerRef.current === rect) {
        offlineRectLayerRef.current = null;
      }
    };
  }, [mapReady, offlinePreviewBounds]);
  const [captureMode, setCaptureMode] = useState<CaptureMode>('GPS_RTK');
  const [manualTarget, setManualTarget] = useState<ManualTargetKind>('POLE');
  const [textToolActive, setTextToolActive] = useState(false);
  const [pendingTextPopup, setPendingTextPopup] = useState<{
    existing?: CroquiAnnotation;
    lat: number;
    lng: number;
    text: string;
    colorHex: string;
    sizeTag: 'P' | 'M' | 'G';
  } | null>(null);
  const [pendingKmlChoice, setPendingKmlChoice] = useState<KmlOverlayData | null>(null);
  const [directTapCapture, setDirectTapCapture] = useState(true);
  const [dragPolesEnabled, setDragPolesEnabled] = useState(false);
  const [pullNetworkActive, setPullNetworkActive] = useState(false);
  const [pullAnchorPoint, setPullAnchorPoint] = useState<SurveyPoint | null>(null);
  const [pullOpenEndMode, setPullOpenEndMode] = useState(false);
  const [pullSpanStatus, setPullSpanStatus] = useState<PoleStatus>('IMPLANTAR');
  const [pullSpanNet, setPullSpanNet] = useState<NetworkType>('MT_BT');
  const [pullSpanCableMt, setPullSpanCableMt] = useState<string>(CEMIG_MT_CABLE_PRESETS[0]);
  const [pullSpanCableBt, setPullSpanCableBt] = useState<string>(CEMIG_BT_CABLE_PRESETS[0]);
  const [pullSpanNeutralH, setPullSpanNeutralH] = useState<string>('');
  const [pullAngleAlert, setPullAngleAlert] = useState<string | null>(null);
  const [refPointId, setRefPointId] = useState<string>('LAST');
  const [lockedRadiusM, setLockedRadiusM] = useState<string>('30');
  const [radiusLockActive, setRadiusLockActive] = useState<boolean>(false);
  const [clearanceVertices, setClearanceVertices] = useState<
    Array<{
      lat: number;
      lng: number;
      easting: number;
      northing: number;
      elevation: number;
    }>
  >([]);
  const [crosshairInfo, setCrosshairInfo] = useState(() => {
    const utm = latLngToUtm(telemetry.lat, telemetry.lng, utmZone);
    return {
      lat: telemetry.lat,
      lng: telemetry.lng,
      easting: utm.easting,
      northing: utm.northing,
      zone: utm.zone,
      hemisphere: utm.hemisphere,
      elev: telemetry.elevation as number | null,
      zoom: 18,
    };
  });
  const [cursorInfo, setCursorInfo] = useState<{
    lat: number;
    lng: number;
    elev: number | null;
  } | null>(null);

  const onCapturePointRef = useRef(onCapturePointAt);
  onCapturePointRef.current = onCapturePointAt;
  const onCapturePruningRef = useRef(onCapturePruningAt);
  onCapturePruningRef.current = onCapturePruningAt;
  const onMovePointRef = useRef(onMovePoint);
  onMovePointRef.current = onMovePoint;
  const onSelectPointRef = useRef(onSelectPoint);
  onSelectPointRef.current = onSelectPoint;
  const captureModeRef = useRef(captureMode);
  captureModeRef.current = captureMode;
  const textToolActiveRef = useRef(textToolActive);
  textToolActiveRef.current = textToolActive;
  const directTapCaptureRef = useRef(directTapCapture);
  directTapCaptureRef.current = directTapCapture;
  const pullNetworkActiveRef = useRef(pullNetworkActive);
  pullNetworkActiveRef.current = pullNetworkActive;
  const pullAnchorPointRef = useRef(pullAnchorPoint);
  pullAnchorPointRef.current = pullAnchorPoint;
  const pullOpenEndModeRef = useRef(pullOpenEndMode);
  pullOpenEndModeRef.current = pullOpenEndMode;
  const onAddSpanRef = useRef(onAddSpan);
  onAddSpanRef.current = onAddSpan;
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const spansRef = useRef(spans);
  spansRef.current = spans;
  const pullDraftRef = useRef({
    status: pullSpanStatus,
    net: pullSpanNet,
    mt: pullSpanCableMt,
    bt: pullSpanCableBt,
    neutralH: pullSpanNeutralH,
  });
  pullDraftRef.current = {
    status: pullSpanStatus,
    net: pullSpanNet,
    mt: pullSpanCableMt,
    bt: pullSpanCableBt,
    neutralH: pullSpanNeutralH,
  };

  const applyLastMapSpanTemplate = () => {
    if (!lastSpanTemplate) return;
    const tpl = extractSpanReplicationTemplate(lastSpanTemplate);
    setPullSpanStatus(tpl.status);
    setPullSpanNet(tpl.networkType);
    if (tpl.cableMt) setPullSpanCableMt(tpl.cableMt);
    if (tpl.cableBt) setPullSpanCableBt(tpl.cableBt);
    setPullSpanNeutralH(
      tpl.neutralHeightM !== undefined ? String(tpl.neutralHeightM) : '',
    );
  };

  useEffect(() => {
    if (repeatLastSpanContinuous && lastSpanTemplate) {
      applyLastMapSpanTemplate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repeatLastSpanContinuous, lastSpanTemplate?.id]);

  const createPullSpan = async (
    anchor: SurveyPoint,
    targetPt: SurveyPoint | null,
    openEndLatLng?: { lat: number; lng: number },
  ) => {
    if (!onAddSpanRef.current) return;
    const d = pullDraftRef.current;
    const targetUtm = openEndLatLng
      ? latLngToUtm(openEndLatLng.lat, openEndLatLng.lng, utmZone)
      : null;
    const endPos = targetPt ?? targetUtm;
    if (!endPos) return;
    const len = Number(utmDistanceM(anchor, endPos).toFixed(2));
    if (len < 0.2) return;
    const parsedNeutral = Number(d.neutralH);
    const newSpan: NetworkSpan = {
      id: `span-${Date.now()}-${Math.round(Math.random() * 999)}`,
      projectId: projectId || anchor.projectId,
      fromPointId: anchor.id,
      toPointId: targetPt ? targetPt.id : `open-${Date.now()}`,
      status: d.status,
      networkType: d.net,
      cableMt: d.net === 'BT' || d.net === 'IP' ? 'Sem MT' : d.mt,
      cableBt: d.net === 'MT' ? 'Sem BT' : d.bt,
      cableType: buildCombinedCableType(d.net, d.mt, d.bt),
      lengthM: len,
      neutralHeightM:
        d.neutralH.trim() && Number.isFinite(parsedNeutral) && parsedNeutral > 0
          ? Number(parsedNeutral.toFixed(2))
          : undefined,
      isOpenEnded: !targetPt || undefined,
      endCoord:
        !targetPt && openEndLatLng && targetUtm
          ? {
              lat: Number(openEndLatLng.lat.toFixed(7)),
              lng: Number(openEndLatLng.lng.toFixed(7)),
              easting: Number(targetUtm.easting.toFixed(3)),
              northing: Number(targetUtm.northing.toFixed(3)),
            }
          : undefined,
      createdAt: new Date().toISOString(),
    };
    await onAddSpanRef.current(newSpan);
    const nextSpans = [...spansRef.current, newSpan];
    const validations = validateAllPoleAngles(pointsRef.current, nextSpans);
    const checkIds = targetPt ? [anchor.id, targetPt.id] : [anchor.id];
    const breached = checkIds
      .map((id) => validations.get(id))
      .find((v) => v?.exceedsLimit);
    if (breached) {
      setPullAngleAlert(`${breached.message} ${breached.recommendation}`);
    } else {
      setPullAngleAlert(null);
    }
    if (targetPt) {
      setPullAnchorPoint(targetPt);
    }
  };
  const createPullSpanRef = useRef(createPullSpan);
  createPullSpanRef.current = createPullSpan;

  const demInputRef = useRef<HTMLInputElement | null>(null);
  const mbtilesInputRef = useRef<HTMLInputElement | null>(null);

  const contours = useMemo(() => {
    if (!dem || !settings.showContours) return [];
    return generateContours(dem, settings.contourIntervalM);
  }, [dem, settings.showContours, settings.contourIntervalM]);

  const hypsometryUrl = useMemo(() => {
    if (!dem || !settings.showHypsometry) return '';
    return renderHypsometryDataUrl(dem);
  }, [dem, settings.showHypsometry]);

  const getValidServicePoints = (list: SurveyPoint[]): SurveyPoint[] =>
    list.filter(
      (p) =>
        Number.isFinite(p.lat) &&
        Number.isFinite(p.lng) &&
        (Math.abs(p.lat) > 0.0001 || Math.abs(p.lng) > 0.0001),
    );

  const fitServicePointsOnMap = (
    map: L.Map,
    list: SurveyPoint[],
    animate: boolean,
  ): boolean => {
    const valid = getValidServicePoints(list);
    if (valid.length === 0) return false;
    if (valid.length === 1) {
      map.setView([valid[0].lat, valid[0].lng], 19, { animate });
      return true;
    }
    const bounds = L.latLngBounds(
      valid.map((p) => [p.lat, p.lng] as [number, number]),
    );
    map.fitBounds(bounds, {
      padding: [48, 48],
      maxZoom: 19,
      animate,
    });
    return true;
  };

  // Initialize Leaflet map once with tablet 60FPS Canvas + GPU flags + keyboard focus guard
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const initT = getLiveTelemetry();
    const savedVp = loadMapViewport(projectIdRef.current);
    const validInitialPts = getValidServicePoints(pointsRef.current);

    let initialCenter: [number, number] = [initT.lat, initT.lng];
    let initialZoom = 18;
    if (savedVp) {
      initialCenter = [savedVp.lat, savedVp.lng];
      initialZoom = savedVp.zoom;
      hasResolvedInitialViewRef.current = true;
    } else if (validInitialPts.length > 0) {
      initialCenter = [validInitialPts[0].lat, validInitialPts[0].lng];
      initialZoom = 19;
    }

    const map = L.map(container, {
      center: initialCenter,
      zoom: initialZoom,
      zoomControl: false,
      maxZoom: 23,
      preferCanvas: true,
      zoomAnimation: true,
      fadeAnimation: false,
      markerZoomAnimation: false,
      inertiaDeceleration: 3000,
    });

    if (!savedVp && validInitialPts.length > 0) {
      fitServicePointsOnMap(map, validInitialPts, false);
      hasResolvedInitialViewRef.current = true;
      const c = map.getCenter();
      saveMapViewport(projectIdRef.current, {
        lat: c.lat,
        lng: c.lng,
        zoom: map.getZoom(),
      });
    }

    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(map);

    contourGroupRef.current = L.layerGroup().addTo(map);
    kmlGroupRef.current = L.layerGroup().addTo(map);
    featuresGroupRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;
    setMapReady(true);

    const onFocusIn = (ev: FocusEvent) => {
      const t = ev.target as HTMLElement | null;
      if (t && t.matches('input, textarea, [contenteditable="true"]')) {
        map.dragging.disable();
        map.keyboard?.disable();
      }
    };
    const onFocusOut = (ev: FocusEvent) => {
      const t = ev.target as HTMLElement | null;
      if (t && t.matches('input, textarea, [contenteditable="true"]')) {
        map.dragging.enable();
        map.keyboard?.enable();
      }
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);

    let invalidateRafId: number | null = null;
    const safeInvalidateSize = () => {
      if (invalidateRafId !== null) {
        cancelAnimationFrame(invalidateRafId);
      }
      invalidateRafId = requestAnimationFrame(() => {
        invalidateRafId = null;
        if (
          mapRef.current !== map ||
          !container.isConnected ||
          container.offsetWidth <= 0 ||
          container.offsetHeight <= 0
        ) {
          return;
        }
        try {
          map.invalidateSize({ animate: false });
        } catch {
          // Ignora invalidate durante desmontagem/transição do DOM
        }
      });
    };

    const resizeTimer = setTimeout(() => {
      safeInvalidateSize();
    }, 150);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        safeInvalidateSize();
      });
      observer.observe(container);
    }

    window.addEventListener('havoc:map-invalidate', safeInvalidateSize);

    return () => {
      if (hasResolvedInitialViewRef.current || userMovedMapRef.current) {
        const c = map.getCenter();
        saveMapViewport(projectIdRef.current, {
          lat: c.lat,
          lng: c.lng,
          zoom: map.getZoom(),
        });
      }
      if (invalidateRafId !== null) {
        cancelAnimationFrame(invalidateRafId);
      }
      window.removeEventListener('havoc:map-invalidate', safeInvalidateSize);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      clearTimeout(resizeTimer);
      observer?.disconnect();
      baseLayerRef.current = null;
      hypsometryLayerRef.current = null;
      contourGroupRef.current = null;
      kmlGroupRef.current = null;
      featuresGroupRef.current = null;
      gpsMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Centraliza automaticamente no levantamento quando pontos carregam e não há viewport salvo
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (hasResolvedInitialViewRef.current || userMovedMapRef.current) return;
    if (loadMapViewport(projectId)) {
      hasResolvedInitialViewRef.current = true;
      return;
    }
    const validPts = getValidServicePoints(points);
    if (validPts.length > 0 && fitServicePointsOnMap(map, validPts, false)) {
      hasResolvedInitialViewRef.current = true;
      const c = map.getCenter();
      saveMapViewport(projectId, {
        lat: c.lat,
        lng: c.lng,
        zoom: map.getZoom(),
      });
    }
  }, [points, mapReady, projectId]);

  const buildManualTargetAt = (lat: number, lng: number): CapturedCoordTarget => {
    const utm = latLngToUtm(lat, lng, utmZone);
    const demZ = sampleElevation(dem, lat, lng);
    return {
      lat,
      lng,
      easting: utm.easting,
      northing: utm.northing,
      utmZone: utm.zone,
      utmHemisphere: utm.hemisphere,
      elevation: demZ !== null ? Number(demZ.toFixed(2)) : getLiveTelemetry().elevation,
      elevationSource: demZ !== null ? 'MDE' : 'MANUAL',
      fixQuality: 'MANUAL_SATELITE',
      accuracyM: 0.3,
    };
  };

  const captureAt = (lat: number, lng: number) => {
    const target = buildManualTargetAt(lat, lng);
    if (manualTarget === 'POLE') {
      onCapturePointRef.current(lat, lng, target.elevation, {
        fixQuality: target.fixQuality,
        accuracyM: target.accuracyM,
        elevationSource: target.elevationSource,
      });
    } else if (manualTarget === 'PRUNING') {
      onCapturePruningRef.current?.(target);
    } else if (manualTarget === 'CLEARANCE') {
      setClearanceVertices((prev) => [
        ...prev,
        {
          lat: target.lat,
          lng: target.lng,
          easting: target.easting,
          northing: target.northing,
          elevation: target.elevation,
        },
      ]);
    }
  };

  const captureAtRef = useRef(captureAt);
  captureAtRef.current = captureAt;

  const referencePoint = useMemo(() => {
    if (points.length === 0) return null;
    if (refPointId !== 'LAST') {
      const explicit = points.find((p) => p.id === refPointId);
      if (explicit) return explicit;
    }
    return [...points].sort((a, b) => a.sequenceNumber - b.sequenceNumber)[
      points.length - 1
    ];
  }, [points, refPointId]);

  const referencePointRef = useRef(referencePoint);
  referencePointRef.current = referencePoint;

  // Keep OruxMaps crosshair elastic guide line, locked radius circle & live ruler synced with zero React re-renders
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const cleanupGuides = () => {
      if (guideLineRef.current) {
        guideLineRef.current.remove();
        guideLineRef.current = null;
      }
      if (guideCircleRef.current) {
        guideCircleRef.current.remove();
        guideCircleRef.current = null;
      }
    };

    if (captureMode !== 'MANUAL_CROSSHAIR') {
      cleanupGuides();
      return;
    }

    const updateRulerLive = () => {
      const center = map.getCenter();
      const utm = latLngToUtm(center.lat, center.lng, utmZone);
      const refPt = referencePointRef.current;
      if (refPt) {
        if (!guideLineRef.current) {
          guideLineRef.current = L.polyline(
            [
              [refPt.lat, refPt.lng],
              [center.lat, center.lng],
            ],
            {
              color: '#38BDF8',
              weight: 2.5,
              dashArray: '6 5',
              opacity: 0.92,
              interactive: false,
            },
          ).addTo(map);
        } else {
          guideLineRef.current.setLatLngs([
            [refPt.lat, refPt.lng],
            [center.lat, center.lng],
          ]);
        }
        const ruler = computeCrosshairRulerTelemetry(
          { easting: refPt.easting, northing: refPt.northing },
          { easting: utm.easting, northing: utm.northing },
        );
        if (rulerDistRef.current) {
          rulerDistRef.current.textContent = `Dist: ${ruler.distanceM.toFixed(1).replace('.', ',')} m  •  Az: ${ruler.azimuthDeg}° (${refPt.code})`;
        }
      } else {
        if (guideLineRef.current) {
          guideLineRef.current.remove();
          guideLineRef.current = null;
        }
        if (rulerDistRef.current) {
          rulerDistRef.current.textContent = 'Sem ponto de referência';
        }
      }

      if (rulerUtmRef.current) {
        rulerUtmRef.current.textContent = `X: ${Math.round(utm.easting)} | Y: ${Math.round(utm.northing)}`;
      }
    };

    const rVal = Number(lockedRadiusM);
    if (radiusLockActive && referencePoint && Number.isFinite(rVal) && rVal > 0) {
      if (!guideCircleRef.current) {
        guideCircleRef.current = L.circle([referencePoint.lat, referencePoint.lng], {
          radius: rVal,
          color: '#22D3EE',
          weight: 2,
          dashArray: '6 4',
          fillColor: '#22D3EE',
          fillOpacity: 0.06,
          interactive: false,
        }).addTo(map);
      } else {
        guideCircleRef.current.setLatLng([referencePoint.lat, referencePoint.lng]);
        guideCircleRef.current.setRadius(rVal);
      }
    } else if (guideCircleRef.current) {
      guideCircleRef.current.remove();
      guideCircleRef.current = null;
    }

    updateRulerLive();
    map.on('move', updateRulerLive);
    map.on('zoom', updateRulerLive);

    return () => {
      map.off('move', updateRulerLive);
      map.off('zoom', updateRulerLive);
      cleanupGuides();
    };
  }, [mapReady, captureMode, referencePoint, radiusLockActive, lockedRadiusM, utmZone]);

  // Keep mousemove, crosshair HUD, click & contextmenu fresh
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const syncCenter = () => {
      const center = map.getCenter();
      const utm = latLngToUtm(center.lat, center.lng, utmZone);
      const z = sampleElevation(dem, center.lat, center.lng);
      setCrosshairInfo({
        lat: center.lat,
        lng: center.lng,
        easting: utm.easting,
        northing: utm.northing,
        zone: utm.zone,
        hemisphere: utm.hemisphere,
        elev: z,
        zoom: map.getZoom(),
      });
    };

    const onMove = (ev: L.LeafletMouseEvent) => {
      const z = sampleElevation(dem, ev.latlng.lat, ev.latlng.lng);
      setCursorInfo({ lat: ev.latlng.lat, lng: ev.latlng.lng, elev: z });
    };

    const onTap = (ev: L.LeafletMouseEvent) => {
      const z = sampleElevation(dem, ev.latlng.lat, ev.latlng.lng);
      setCursorInfo({ lat: ev.latlng.lat, lng: ev.latlng.lng, elev: z });
      if (
        pullNetworkActiveRef.current &&
        pullAnchorPointRef.current &&
        pullOpenEndModeRef.current
      ) {
        void createPullSpanRef.current(pullAnchorPointRef.current, null, {
          lat: ev.latlng.lat,
          lng: ev.latlng.lng,
        });
        return;
      }
      if (textToolActiveRef.current) {
        setPendingTextPopup({
          lat: ev.latlng.lat,
          lng: ev.latlng.lng,
          text: '',
          colorHex: '#FFFFFF',
          sizeTag: 'M',
        });
        setTextToolActive(false);
        return;
      }
      if (captureModeRef.current === 'MANUAL_CROSSHAIR') {
        if (directTapCaptureRef.current) {
          captureAtRef.current(ev.latlng.lat, ev.latlng.lng);
        } else {
          map.panTo(ev.latlng, { animate: true });
        }
      }
    };

    const onContextMenu = (ev: L.LeafletMouseEvent) => {
      captureAtRef.current(ev.latlng.lat, ev.latlng.lng);
    };

    const onMoveStart = () => {
      beginAppInteraction();
      userMovedMapRef.current = true;
      hasResolvedInitialViewRef.current = true;
    };
    const onMoveEnd = () => {
      endAppInteraction();
      syncCenter();
      setBoundsVersion((v) => v + 1);
      if (hasResolvedInitialViewRef.current || userMovedMapRef.current) {
        const c = map.getCenter();
        saveMapViewport(projectIdRef.current, {
          lat: c.lat,
          lng: c.lng,
          zoom: map.getZoom(),
        });
      }
    };
    const onZoomStart = () => {
      beginAppInteraction();
      userMovedMapRef.current = true;
      hasResolvedInitialViewRef.current = true;
    };
    const onZoomEnd = () => {
      endAppInteraction();
      syncCenter();
      setBoundsVersion((v) => v + 1);
      if (hasResolvedInitialViewRef.current || userMovedMapRef.current) {
        const c = map.getCenter();
        saveMapViewport(projectIdRef.current, {
          lat: c.lat,
          lng: c.lng,
          zoom: map.getZoom(),
        });
      }
    };

    syncCenter();
    map.on('movestart', onMoveStart);
    map.on('zoomstart', onZoomStart);
    map.on('moveend', onMoveEnd);
    map.on('zoomend', onZoomEnd);
    map.on('mousemove', onMove);
    map.on('click', onTap);
    map.on('contextmenu', onContextMenu);

    return () => {
      map.off('movestart', onMoveStart);
      map.off('zoomstart', onZoomStart);
      map.off('moveend', onMoveEnd);
      map.off('zoomend', onZoomEnd);
      map.off('mousemove', onMove);
      map.off('click', onTap);
      map.off('contextmenu', onContextMenu);
    };
  }, [
    dem,
    mapReady,
    captureMode,
    manualTarget,
    directTapCapture,
    utmZone,
  ]);

  // Base Layer switching (OSM / Satellite / Streets / Offline MBTiles)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }

    if (settings.baseLayer === 'MBTILES' && mbtiles) {
      const MbGrid = L.GridLayer.extend({
        createTile(coords: L.Coords) {
          const tile = document.createElement('img');
          tile.width = 256;
          tile.height = 256;
          const url = mbtiles.getTileDataUrl(coords.z, coords.x, coords.y);
          if (url) {
            tile.src = url;
          } else {
            tile.style.opacity = '0';
          }
          return tile;
        },
      });
      const layer = new (MbGrid as unknown as {
        new (opts?: L.GridLayerOptions): L.GridLayer;
      })({ maxZoom: 22, maxNativeZoom: 19 });
      layer.addTo(map);
      baseLayerRef.current = layer;
      return;
    }

    let url = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    let attribution = '© OpenStreetMap';
    let maxNativeZoom = 19;
    if (settings.baseLayer === 'SATELLITE') {
      const satSpec =
        SATELLITE_PROVIDERS[settings.satelliteProvider ?? 'GOOGLE_HYBRID'] ??
        SATELLITE_PROVIDERS.GOOGLE_HYBRID;
      url = satSpec.urlTemplate;
      attribution = satSpec.attribution;
      maxNativeZoom = satSpec.maxNativeZoom;
    } else if (settings.baseLayer === 'STREETS') {
      url = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
      attribution = '© Carto / OSM';
    }

    const tileLayer = createOfflineAwareTileLayer(L, {
      layer: settings.baseLayer === 'SATELLITE' ? 'sat' : 'map',
      urlTemplate: url,
      attribution,
      maxNativeZoom,
      maxZoom: 23,
    });
    tileLayer.addTo(map);
    baseLayerRef.current = tileLayer;
  }, [settings.baseLayer, settings.satelliteProvider, mbtiles, mapReady]);

  // Camada KML/KMZ Offline com Viewport Culling e rAF
  useEffect(() => {
    const map = mapRef.current;
    const group = kmlGroupRef.current;
    if (!map || !group || !mapReady) return;

    let rafId = requestAnimationFrame(() => {
      group.clearLayers();
      if (!kmlOverlay || !kmlOverlay.visible) return;
      const padded = map.getBounds().pad(0.25);

      for (const pl of kmlOverlay.polygons) {
        if (pl.coords.length < 3) continue;
        const polyBounds = L.latLngBounds(pl.coords.map((c) => [c[0], c[1]] as [number, number]));
        if (!padded.intersects(polyBounds)) continue;
        const poly = L.polygon(
          pl.coords.map((c) => [c[0], c[1]] as [number, number]),
          {
            color: '#F59E0B',
            weight: 2,
            dashArray: '6 4',
            fillColor: '#F59E0B',
            fillOpacity: 0.12,
          },
        );
        if (pl.name) poly.bindTooltip(pl.name, { direction: 'center' });
        poly.addTo(group);
      }

      for (const ln of kmlOverlay.lines) {
        if (ln.coords.length < 2) continue;
        const lineBounds = L.latLngBounds(ln.coords.map((c) => [c[0], c[1]] as [number, number]));
        if (!padded.intersects(lineBounds)) continue;
        const line = L.polyline(
          ln.coords.map((c) => [c[0], c[1]] as [number, number]),
          {
            color: '#22D3EE',
            weight: 3,
            dashArray: '8 4',
            opacity: 0.92,
          },
        );
        if (ln.name) line.bindTooltip(ln.name, { sticky: true });
        line.addTo(group);
      }

      for (const kp of kmlOverlay.points) {
        if (!padded.contains([kp.lat, kp.lng])) continue;
        const m = L.circleMarker([kp.lat, kp.lng], {
          radius: 5.5,
          color: '#0F172A',
          fillColor: '#22D3EE',
          fillOpacity: 0.95,
          weight: 1.5,
        });
        m.bindTooltip(
          `${kp.name}${kp.description ? ` — ${kp.description}` : ''}`,
          { permanent: true, direction: 'top', opacity: 0.9 },
        );
        m.addTo(group);
      }
    });

    return () => cancelAnimationFrame(rafId);
  }, [kmlOverlay, mapReady, boundsVersion]);

  // Hypsometry overlay
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (hypsometryLayerRef.current) {
      map.removeLayer(hypsometryLayerRef.current);
      hypsometryLayerRef.current = null;
    }
    if (dem && settings.showHypsometry && hypsometryUrl) {
      const overlay = L.imageOverlay(
        hypsometryUrl,
        [
          [dem.minLat, dem.minLng],
          [dem.maxLat, dem.maxLng],
        ],
        { opacity: 0.45, interactive: false },
      );
      overlay.addTo(map);
      hypsometryLayerRef.current = overlay;
    }
  }, [dem, settings.showHypsometry, hypsometryUrl, mapReady]);

  // Contour lines overlay
  useEffect(() => {
    const group = contourGroupRef.current;
    if (!group || !mapReady) return;
    group.clearLayers();
    if (!settings.showContours) return;

    for (const c of contours) {
      const poly = L.polyline(c.coords, {
        color: c.isMajor ? '#f59e0b' : '#fbbf24',
        weight: c.isMajor ? 1.8 : 0.9,
        opacity: c.isMajor ? 0.78 : 0.45,
        interactive: false,
      });
      poly.addTo(group);
    }
  }, [contours, settings.showContours, mapReady]);

  // Points, Spans, Prunings, Tracks, Text Annotations (Debounce 150ms + rAF + Viewport Culling)
  useEffect(() => {
    const map = mapRef.current;
    const group = featuresGroupRef.current;
    if (!map || !group || !mapReady) return;

    let rafId: number | null = null;
    const debounceTimer = setTimeout(() => {
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (mapRef.current !== map || featuresGroupRef.current !== group) {
          return;
        }
        const mapPane = (
          map as unknown as { _mapPane?: { _leaflet_pos?: unknown } | null }
        )._mapPane;
        if (!mapPane || !mapPane._leaflet_pos) {
          return;
        }
        try {
          group.clearLayers();
          const paddedBounds = map.getBounds().pad(0.25);
          const ptMap = new Map(points.map((p) => [p.id, p]));

      // Spans (including Open-Ended Spans)
      for (const sp of spans) {
        const ep = resolveSpanEndpoints(sp, ptMap);
        if (!ep) continue;
        if (
          !paddedBounds.contains([ep.start.lat, ep.start.lng]) &&
          !paddedBounds.contains([ep.end.lat, ep.end.lng])
        ) {
          continue;
        }
        const color =
          sp.installationType === 'SUBTERRANEO'
            ? '#f59e0b'
            : CEMIG_COLORS[sp.status].hex;
        const effLen = sp.manualLengthM ?? sp.lengthM;
        L.polyline(
          [
            [ep.start.lat, ep.start.lng],
            [ep.end.lat, ep.end.lng],
          ],
          {
            color,
            weight: 4,
            dashArray:
              sp.installationType === 'SUBTERRANEO'
                ? '10 6'
                : sp.status === 'RETIRAR' || sp.isOpenEnded
                  ? '8 6'
                  : undefined,
          },
        )
          .bindTooltip(
            `${sp.networkType} • ${effLen.toFixed(1)}m${sp.isOpenEnded ? ' [Ponta Aberta]' : ''}${sp.installationType === 'SUBTERRANEO' ? ' SUBT.' : ''} (${sp.status})`,
          )
          .addTo(group);
        if (ep.isOpenEnd) {
          L.circleMarker([ep.end.lat, ep.end.lng], {
            radius: 5,
            color,
            fillColor: '#ffffff',
            fillOpacity: 1,
            weight: 2.5,
          })
            .bindTooltip('Ponta Aberta (Fim de trecho)')
            .addTo(group);
        }
      }

      // Saved GNSS Tracks
      for (const tr of tracks) {
        if (tr.points.length < 2) continue;
        L.polyline(
          tr.points.map((p) => [p.lat, p.lng] as [number, number]),
          { color: '#38bdf8', weight: 3, dashArray: '4 4' },
        ).addTo(group);
      }

      // Active recording track
      if (activeTrackPoints.length >= 2) {
        L.polyline(
          activeTrackPoints.map((p) => [p.lat, p.lng] as [number, number]),
          { color: '#f43f5e', weight: 3.5 },
        ).addTo(group);
      }

      // Prunings (draggable with mouse when fine-edit/crosshair mode is active)
      const polesDraggable = dragPolesEnabled || captureMode === 'MANUAL_CROSSHAIR';
      for (const pd of prunings) {
        if (!paddedBounds.contains([pd.lat, pd.lng])) continue;
        const pdPhotosCount = (pd.photos?.length ?? 0) || (pd.photoDataUrl ? 1 : 0);
        if (polesDraggable && onMovePruning) {
          const treeIcon = L.divIcon({
            className: 'havoc-pruning-icon',
            html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);cursor:grab;">
            <div style="width:16px;height:16px;border-radius:9999px;background:#15803d;border:2px solid #4ade80;outline:2px dashed #facc15;outline-offset:1px;"></div>
            <span style="margin-top:1px;background:rgba(15,23,42,.92);color:#4ade80;padding:0 4px;border-radius:4px;font-size:9px;font-weight:800;white-space:nowrap;">${pd.code}${pdPhotosCount > 0 ? ` 📷${pdPhotosCount}` : ''}</span>
          </div>`,
            iconSize: [0, 0],
          });
          const treeMarker = L.marker([pd.lat, pd.lng], {
            icon: treeIcon,
            draggable: true,
          });
          treeMarker.on('dragend', () => {
            const ll = treeMarker.getLatLng();
            const z = sampleElevation(dem, ll.lat, ll.lng);
            void onMovePruning(pd.id, ll.lat, ll.lng, z ?? undefined);
          });
          treeMarker
            .bindTooltip(
              `${pd.code}: Poda ${pd.pruningType} (${pd.species})${pdPhotosCount > 0 ? ` • 📷 ${pdPhotosCount} foto(s)` : ''} • Arraste p/ ajustar`,
            )
            .addTo(group);
        } else {
          L.circleMarker([pd.lat, pd.lng], {
            radius: 7,
            color: '#22c55e',
            fillColor: '#15803d',
            fillOpacity: 0.85,
            weight: 2,
          })
            .bindTooltip(
              `${pd.code}: Poda ${pd.pruningType} (${pd.species})${pdPhotosCount > 0 ? ` • 📷 ${pdPhotosCount} foto(s)` : ''}`,
            )
            .addTo(group);
        }
      }

      // Saved Building Clearance footprints
      for (const cl of clearances) {
        const fp = computeClearanceFootprintUtm(cl, points);
        const latLngs = fp.buildingPoly.map((c) => {
          const ll = utmToLatLng(c.easting, c.northing, utmZone, 'S');
          return [ll.lat, ll.lng] as [number, number];
        });
        L.polygon(latLngs, {
          color: fp.unsafe ? '#EF4444' : '#F59E0B',
          weight: 2,
          dashArray: '5 4',
          fillOpacity: 0.18,
        })
          .bindTooltip(fp.summaryText)
          .addTo(group);
      }

      // Active Clearance Vertices being traced with Crosshair
      if (clearanceVertices.length > 0) {
        const latLngs = clearanceVertices.map(
          (v) => [v.lat, v.lng] as [number, number],
        );
        if (latLngs.length >= 2) {
          L.polygon(latLngs, {
            color: '#F97316',
            weight: 2.5,
            dashArray: '4 4',
            fillOpacity: 0.22,
          }).addTo(group);
        }
        clearanceVertices.forEach((v, idx) => {
          L.circleMarker([v.lat, v.lng], {
            radius: 6,
            color: '#ffffff',
            fillColor: '#F97316',
            fillOpacity: 1,
            weight: 2,
          })
            .bindTooltip(`Vértice V${idx + 1}`)
            .addTo(group);
        });
      }

      // Free Text Annotations (draggable, editable, deletable)
      for (const ann of annotations) {
        if (ann.type !== 'TEXT' || !ann.text) continue;
        if (!paddedBounds.contains([ann.lat, ann.lng])) continue;
        const sizePx =
          ann.sizeTag === 'G' ? 14 : ann.sizeTag === 'P' ? 10 : 12;
        const textIcon = L.divIcon({
          className: 'havoc-free-text-icon',
          html: `<div style="transform:translate(-50%,-50%);background:rgba(15,23,42,0.88);border:1px solid ${ann.colorHex || '#fff'};color:${ann.colorHex || '#fff'};padding:2px 6px;border-radius:6px;font-size:${sizePx}px;font-weight:800;white-space:nowrap;cursor:pointer;">${ann.text}</div>`,
          iconSize: [0, 0],
        });
        const tMarker = L.marker([ann.lat, ann.lng], {
          icon: textIcon,
          draggable: Boolean(onUpdateAnnotation),
        });
        tMarker.on('click', () => {
          setPendingTextPopup({
            existing: ann,
            lat: ann.lat,
            lng: ann.lng,
            text: ann.text ?? '',
            colorHex: ann.colorHex || '#FFFFFF',
            sizeTag: ann.sizeTag ?? 'M',
          });
        });
        tMarker.on('dragend', () => {
          if (!onUpdateAnnotation) return;
          const ll = tMarker.getLatLng();
          const u = latLngToUtm(ll.lat, ll.lng, utmZone);
          void onUpdateAnnotation({
            ...ann,
            lat: ll.lat,
            lng: ll.lng,
            utmE: u.easting,
            utmN: u.northing,
            isManuallyPositioned: true,
          });
        });
        tMarker.addTo(group);
      }

      // Poles / Survey Points (viewport culled, no box-shadow for 60FPS)
      const photoCountByPoint = new Map<string, number>();
      for (const ph of photos) {
        photoCountByPoint.set(
          ph.pointId,
          (photoCountByPoint.get(ph.pointId) ?? 0) + 1,
        );
      }
      for (const pt of points) {
        if (!paddedBounds.contains([pt.lat, pt.lng])) continue;
        const spec = CEMIG_COLORS[pt.status];
        const ptPhotoCount =
          (pt.photos?.length ?? 0) || (photoCountByPoint.get(pt.id) ?? 0);
        const isDt = pt.poleType === 'DUPLO_T';
        const isIpSteelOrOrnamental =
          pt.poleType === 'ACO' || pt.poleType === 'ORNAMENTAL';
        const isQmOrCp =
          pt.poleType === 'PADRAO_ENTRADA' || pt.poleType === 'CAIXA_PASSAGEM';
        const dragBorder = polesDraggable ? 'outline:2px dashed #facc15;outline-offset:2px;' : '';
        const badgeGlyph = pt.transformerKva
          ? 'T'
          : isIpSteelOrOrnamental
            ? 'IP'
            : pt.poleType === 'PADRAO_ENTRADA'
              ? 'QM'
              : pt.poleType === 'CAIXA_PASSAGEM'
                ? 'CP'
                : '';
        const radiusCss = isDt || isQmOrCp ? 'border-radius:3px;' : 'border-radius:9999px;';
        const iconHtml = `<div style="width:18px;height:18px;${radiusCss}background:${spec.hex};border:2px solid #fff;${dragBorder}display:flex;align-items:center;justify-content:center;font-size:8px;color:#fff;font-weight:900;">${badgeGlyph}</div>`;

        const photoBadge =
          ptPhotoCount > 0
            ? `<span style="margin-left:3px;color:#fbbf24;">📷${ptPhotoCount}</span>`
            : '';

        const icon = L.divIcon({
          className: 'havoc-pole-icon',
          html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);cursor:${polesDraggable ? 'grab' : 'pointer'};">
          ${iconHtml}
          <span style="margin-top:2px;background:rgba(15,23,42,.9);color:#f8fafc;padding:1px 4px;border-radius:4px;font-size:10px;font-weight:800;white-space:nowrap;border:1px solid ${spec.hex};">${pt.code}${photoBadge}</span>
        </div>`,
          iconSize: [0, 0],
        });

        const marker = L.marker([pt.lat, pt.lng], {
          icon,
          draggable: polesDraggable,
        });
        marker.on('click', () => {
          if (pullNetworkActiveRef.current) {
            if (!pullAnchorPointRef.current) {
              setPullAnchorPoint(pt);
              setPullAngleAlert(null);
            } else if (pullAnchorPointRef.current.id !== pt.id) {
              void createPullSpanRef.current(pullAnchorPointRef.current, pt);
            }
            return;
          }
          onSelectPointRef.current(pt);
        });
        marker.on('drag', () => {
          const ll = marker.getLatLng();
          const z = sampleElevation(dem, ll.lat, ll.lng);
          setCursorInfo({ lat: ll.lat, lng: ll.lng, elev: z });
        });
        marker.on('dragend', () => {
          const ll = marker.getLatLng();
          const z = sampleElevation(dem, ll.lat, ll.lng);
          void onMovePointRef.current(pt.id, ll.lat, ll.lng, z ?? undefined);
        });
        marker.bindTooltip(
          `${pt.code} (${pt.status}) • ${pt.poleType} ${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'} • Z=${pt.elevation.toFixed(2)}m${ptPhotoCount > 0 ? ` • 📷 ${ptPhotoCount} foto(s)` : ''}${polesDraggable ? ' • Arraste p/ ajustar' : ''}`,
        );
        marker.addTo(group);
      }
        } catch {
          // Ignora redesenho transitório enquanto o _mapPane está sendo reconstruído
        }
      });
    }, 150);

    return () => {
      clearTimeout(debounceTimer);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [
    points,
    spans,
    annotations,
    photos,
    prunings,
    clearances,
    clearanceVertices,
    tracks,
    activeTrackPoints,
    mapReady,
    boundsVersion,
    dragPolesEnabled,
    captureMode,
    utmZone,
    dem,
    onMovePruning,
    onUpdateAnnotation,
  ]);

  // Live GPS cursor (via assinatura externa: zero re-render do MapWorkspace a cada fix GPS)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (!gpsEnabled) {
      if (gpsMarkerRef.current) {
        gpsMarkerRef.current.remove();
        gpsMarkerRef.current = null;
      }
      return;
    }

    const syncGpsMarker = (t: LiveTelemetry) => {
      const mapPane = (
        map as unknown as { _mapPane?: { _leaflet_pos?: unknown } | null }
      )._mapPane;
      if (mapRef.current !== map || !mapPane || !mapPane._leaflet_pos) {
        return;
      }
      if (!gpsMarkerRef.current) {
        gpsMarkerRef.current = L.circleMarker([t.lat, t.lng], {
          radius: 8,
          color: '#ffffff',
          fillColor: '#0ea5e9',
          fillOpacity: 1,
          weight: 3,
        }).addTo(map);
      } else {
        gpsMarkerRef.current.setLatLng([t.lat, t.lng]);
      }
    };

    syncGpsMarker(getLiveTelemetry());
    return subscribeTelemetry(syncGpsMarker);
  }, [gpsEnabled, mapReady]);

  // Modo Escritório: garante Mira desligada por padrão e habilita arraste sem pulos de GPS
  useEffect(() => {
    if (!gpsEnabled) {
      setCaptureMode('GPS_RTK');
      setDragPolesEnabled(true);
    }
  }, [gpsEnabled]);

  // Focus map when requested from PointsPanel or explicit GPS fix
  useEffect(() => {
    if (focusLatLng && mapRef.current && mapReady) {
      mapRef.current.setView([focusLatLng.lat, focusLatLng.lng], 19, {
        animate: true,
      });
      hasResolvedInitialViewRef.current = true;
      saveMapViewport(projectIdRef.current, {
        lat: focusLatLng.lat,
        lng: focusLatLng.lng,
        zoom: 19,
      });
      onClearFocusLatLng?.();
    }
  }, [focusLatLng, mapReady, onClearFocusLatLng]);

  const centerOnGps = () => {
    if (!gpsEnabled) return;
    const t = getLiveTelemetry();
    if (mapRef.current) {
      mapRef.current.setView([t.lat, t.lng], 19, {
        animate: true,
      });
      hasResolvedInitialViewRef.current = true;
      saveMapViewport(projectIdRef.current, {
        lat: t.lat,
        lng: t.lng,
        zoom: 19,
      });
    }
  };

  const centerOnService = () => {
    const map = mapRef.current;
    if (!map) return;
    if (fitServicePointsOnMap(map, points, true)) {
      hasResolvedInitialViewRef.current = true;
      const c = map.getCenter();
      saveMapViewport(projectIdRef.current, {
        lat: c.lat,
        lng: c.lng,
        zoom: map.getZoom(),
      });
    }
  };

  const toggleManualCrosshair = () => {
    if (captureMode === 'MANUAL_CROSSHAIR') {
      setCaptureMode('GPS_RTK');
      return;
    }
    setCaptureMode('MANUAL_CROSSHAIR');
    setDragPolesEnabled(true);
    if (settings.baseLayer === 'OSM' || settings.baseLayer === 'STREETS') {
      onUpdateSettings({ baseLayer: 'SATELLITE' });
    }
    if (mapRef.current && mapRef.current.getZoom() < 20) {
      mapRef.current.setZoom(20, { animate: true });
    }
  };

  const sendClearanceVertices = () => {
    const seed = buildClearanceSeedFromVertices(clearanceVertices);
    if (!seed) return;
    onCaptureClearanceVertices?.(seed);
    setClearanceVertices([]);
  };

  return (
    <div className="relative w-full h-full overflow-hidden">
      <div ref={mapContainerRef} id="map" className="w-full h-full" />

      {/* Center Precision Crosshair Reticle + OruxMaps Dynamic Ruler Balloon */}
      {captureMode === 'MANUAL_CROSSHAIR' && (
        <div className="pointer-events-none absolute inset-0 z-[440] flex items-center justify-center">
          <div className="relative flex items-center justify-center">
            <svg
              width={88}
              height={88}
              viewBox="-44 -44 88 88"
            >
              <circle
                r={26}
                fill="none"
                stroke="#0F172A"
                strokeWidth={3.2}
                strokeOpacity={0.75}
              />
              <circle
                r={26}
                fill="none"
                stroke="#FACC15"
                strokeWidth={1.6}
                strokeDasharray="6 4"
              />
              <circle r={8} fill="none" stroke="#FFFFFF" strokeWidth={1.2} />
              <line x1={-40} y1={0} x2={-10} y2={0} stroke="#0F172A" strokeWidth={3} />
              <line x1={10} y1={0} x2={40} y2={0} stroke="#0F172A" strokeWidth={3} />
              <line x1={0} y1={-40} x2={0} y2={-10} stroke="#0F172A" strokeWidth={3} />
              <line x1={0} y1={10} x2={0} y2={40} stroke="#0F172A" strokeWidth={3} />
              <line x1={-40} y1={0} x2={-10} y2={0} stroke="#FACC15" strokeWidth={1.5} />
              <line x1={10} y1={0} x2={40} y2={0} stroke="#FACC15" strokeWidth={1.5} />
              <line x1={0} y1={-40} x2={0} y2={-10} stroke="#FACC15" strokeWidth={1.5} />
              <line x1={0} y1={10} x2={0} y2={40} stroke="#FACC15" strokeWidth={1.5} />
              <circle r={2.2} fill="#EF4444" stroke="#FFFFFF" strokeWidth={0.8} />
            </svg>
            <div className="absolute left-16 -top-7 bg-slate-950/95 border border-sky-400/70 rounded-xl px-2.5 py-1.5 whitespace-nowrap">
              <div
                ref={rulerDistRef}
                className="font-mono font-black text-[11px] text-amber-300"
              >
                Dist: 0,0 m • Az: 0°
              </div>
              <div
                ref={rulerUtmRef}
                className="font-mono text-[10px] text-sky-300"
              >
                X: {Math.round(crosshairInfo.easting)} | Y: {Math.round(crosshairInfo.northing)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Responsive Top Overlay Row: compactado em celulares <= 480px sem cortar botões */}
      <div className="absolute top-1.5 sm:top-2 inset-x-1.5 sm:inset-x-2 z-[450] flex items-start justify-between gap-1 sm:gap-1.5 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-1 sm:gap-1.5 min-w-0 flex-1 overflow-x-auto no-scrollbar flex-nowrap">
          <div className="bg-slate-950/95 border border-slate-700 rounded-xl p-0.5 flex items-center gap-0.5 flex-shrink-0">
            <button
              type="button"
              onClick={() => {
                setCaptureMode('GPS_RTK');
                if (!gpsEnabled) {
                  setDragPolesEnabled(true);
                }
              }}
              className={`min-h-[30px] sm:min-h-[36px] px-1.5 sm:px-2.5 py-1 rounded-lg text-[9.5px] sm:text-[11px] font-black flex items-center gap-0.5 sm:gap-1 transition whitespace-nowrap flex-shrink-0 ${
                captureMode === 'GPS_RTK' && gpsEnabled
                  ? 'bg-sky-500 text-slate-950'
                  : !gpsEnabled
                    ? 'text-slate-500'
                    : 'text-slate-300 hover:text-white'
              }`}
              title={
                gpsEnabled
                  ? 'Capturar na posição GPS atual'
                  : 'GPS desligado (Modo Escritório — clique em Mira se quiser usar régua manual)'
              }
            >
              <Crosshair className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>{gpsEnabled ? 'GPS' : 'Off'}</span>
            </button>
            <button
              type="button"
              onClick={toggleManualCrosshair}
              className={`min-h-[30px] sm:min-h-[36px] px-1.5 sm:px-2.5 py-1 rounded-lg text-[9.5px] sm:text-[11px] font-black flex items-center gap-0.5 sm:gap-1 transition whitespace-nowrap flex-shrink-0 ${
                captureMode === 'MANUAL_CROSSHAIR'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
              title="Ativar/desativar Mira manual e régua de azimute/distância"
            >
              <Satellite className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>Mira</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setDragPolesEnabled((v) => !v)}
            className={`min-h-[30px] sm:min-h-[36px] px-1.5 sm:px-2.5 py-1 sm:py-1.5 rounded-xl border text-[9.5px] sm:text-[11px] font-bold flex items-center gap-0.5 sm:gap-1 transition whitespace-nowrap flex-shrink-0 ${
              dragPolesEnabled || captureMode === 'MANUAL_CROSSHAIR'
                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                : 'bg-slate-950/95 border-slate-700 text-slate-300'
            }`}
            title="Habilita arrastar postes sobre a imagem de satélite recalculando os vãos"
          >
            <Move className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            <span>Mover</span>
          </button>

          <button
            type="button"
            onClick={() => setTextToolActive((v) => !v)}
            className={`min-h-[30px] sm:min-h-[36px] px-1.5 sm:px-2.5 py-1 sm:py-1.5 rounded-xl border text-[9.5px] sm:text-[11px] font-bold flex items-center gap-0.5 sm:gap-1 transition whitespace-nowrap flex-shrink-0 ${
              textToolActive
                ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                : 'bg-slate-950/95 border-slate-700 text-slate-200'
            }`}
            title="Adicionar texto livre georreferenciado no mapa e croqui (T)"
          >
            <Type className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            <span>Texto (T)</span>
          </button>

          {onAddSpan && (
            <button
              type="button"
              onClick={() => {
                setPullNetworkActive((v) => {
                  const next = !v;
                  if (!next) {
                    setPullAnchorPoint(null);
                    setPullAngleAlert(null);
                  }
                  return next;
                });
              }}
              className={`min-h-[30px] sm:min-h-[36px] px-1.5 sm:px-2.5 py-1 sm:py-1.5 rounded-xl border text-[9.5px] sm:text-[11px] font-black flex items-center gap-0.5 sm:gap-1 transition whitespace-nowrap flex-shrink-0 ${
                pullNetworkActive
                  ? 'bg-rose-500 text-white border-rose-300'
                  : 'bg-slate-950/95 border-slate-700 text-sky-300'
              }`}
              title="Puxar Rede: toque em um poste e conecte vãos sequenciais ou em ponta aberta"
            >
              <Link2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>Puxar Rede</span>
            </button>
          )}

          {onToggleRepeatLastPoleContinuous && (
            <button
              type="button"
              onClick={() =>
                onToggleRepeatLastPoleContinuous(!repeatLastPoleContinuous)
              }
              className={`min-h-[30px] sm:min-h-[36px] px-1.5 sm:px-2.5 py-1 sm:py-1.5 rounded-xl border text-[9.5px] sm:text-[11px] font-black flex items-center gap-0.5 sm:gap-1 transition whitespace-nowrap flex-shrink-0 ${
                repeatLastPoleContinuous
                  ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                  : 'bg-slate-950/95 border-slate-700 text-slate-300'
              }`}
              title="Replicar características do último poste automaticamente ao coletar o próximo"
            >
              <Repeat className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>Repetir Poste: {repeatLastPoleContinuous ? 'ON' : 'OFF'}</span>
            </button>
          )}

          {kmlOverlay && (
            <button
              type="button"
              onClick={() => void onToggleKmlVisibility?.()}
              className={`min-h-[30px] sm:min-h-[36px] px-1.5 sm:px-2.5 py-1 sm:py-1.5 rounded-xl border text-[9.5px] sm:text-[11px] font-black flex items-center gap-0.5 sm:gap-1 transition whitespace-nowrap flex-shrink-0 ${
                kmlOverlay.visible
                  ? 'bg-amber-500/25 border-amber-400 text-amber-300'
                  : 'bg-slate-950/95 border-slate-700 text-slate-400'
              }`}
              title={`Alternar visibilidade KML (${kmlOverlay.fileName})`}
            >
              {kmlOverlay.visible ? (
                <Eye className="w-3.5 h-3.5 text-amber-300" />
              ) : (
                <EyeOff className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>KML: {kmlOverlay.visible ? 'ON' : 'OFF'}</span>
            </button>
          )}
        </div>

        <div className="pointer-events-auto flex flex-col items-end gap-1.5 flex-shrink-0">
          <div className="flex items-center gap-1">
            <MapCompassBadge />

            <button
              type="button"
              onClick={() => {
                setShowOfflinePanel((v) => {
                  const next = !v;
                  if (next) setShowLayerMenu(false);
                  return next;
                });
              }}
              className={`min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-950/95 border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap flex-shrink-0 ${
                showOfflinePanel || offlineStatusLabel !== null
                  ? 'border-sky-400 text-sky-300'
                  : 'border-slate-700 text-slate-100 hover:border-sky-400'
              }`}
              title="Mapas Offline"
            >
              <CloudDownload className="w-3.5 h-3.5 text-sky-400" />
              {offlineStatusLabel ? (
                <span>{offlineStatusLabel}</span>
              ) : (
                <>
                  <span className="sm:hidden">Offline</span>
                  <span className="hidden sm:inline">Mapas Offline</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setShowLayerMenu((v) => {
                  const next = !v;
                  if (next) setShowOfflinePanel(false);
                  return next;
                });
              }}
              className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-950/95 border border-slate-700 text-slate-100 text-[11px] font-bold flex items-center gap-1 hover:border-amber-500 whitespace-nowrap flex-shrink-0"
              title="Camadas & MDE"
            >
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Camadas</span>
            </button>
          </div>

          {(showOfflinePanel || offlineStatusLabel !== null) && (
            <OfflineMapsPanel
              open={showOfflinePanel}
              onClose={handleCloseOfflinePanel}
              getMapBounds={getCurrentMapBounds}
              getGpsCenter={getCurrentGpsCenter}
              getMapCenter={getCurrentMapCenter}
              points={points}
              projectName={projectName}
              boundsVersion={boundsVersion}
              satelliteProvider={settings.satelliteProvider ?? 'GOOGLE_HYBRID'}
              baseLayer={settings.baseLayer}
              onPreviewBoundsChange={setOfflinePreviewBounds}
              onFocusBounds={handleFocusOfflineBounds}
              onBusyChange={handleOfflineBusyChange}
            />
          )}

          {showLayerMenu && (
            <div className="w-[min(19rem,calc(100vw-1rem))] max-h-[60vh] overflow-y-auto havoc-scroll bg-slate-950/98 border border-slate-700 text-slate-100 rounded-2xl p-3 space-y-3 text-xs">
              <div>
                <div className="font-bold text-amber-400 uppercase text-[10px] tracking-wider mb-1.5">
                  Mapa Base (Online / Offline)
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['OSM', 'OpenStreetMap'],
                      ['SATELLITE', 'Satélite HD'],
                      ['STREETS', 'Ruas / Quadras'],
                      ['MBTILES', mbtiles ? 'MBTiles Ativo' : 'MBTiles (Offline)'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      disabled={id === 'MBTILES' && !mbtiles}
                      onClick={() => onUpdateSettings({ baseLayer: id })}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold truncate ${
                        settings.baseLayer === id
                          ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                          : 'border-slate-700 opacity-80 disabled:opacity-40'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {settings.baseLayer === 'SATELLITE' && (
                  <div className="mt-1.5">
                    <div className="text-[10px] font-bold text-sky-400 uppercase tracking-wider mb-1">
                      Provedor de Satélite
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(Object.keys(SATELLITE_PROVIDERS) as SatelliteProvider[]).map(
                        (provId) => {
                          const activeProv =
                            settings.satelliteProvider ?? 'GOOGLE_HYBRID';
                          return (
                            <button
                              key={provId}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({ satelliteProvider: provId })
                              }
                              className={`px-1.5 py-1 rounded-lg border text-[10px] font-bold truncate ${
                                activeProv === provId
                                  ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                                  : 'border-slate-700 text-slate-300 opacity-80'
                              }`}
                              title={SATELLITE_PROVIDERS[provId].label}
                            >
                              {SATELLITE_PROVIDERS[provId].shortLabel}
                            </button>
                          );
                        },
                      )}
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => mbtilesInputRef.current?.click()}
                  className="mt-1.5 w-full py-1.5 px-2 rounded-lg border border-dashed border-sky-500/50 text-sky-300 text-[11px] font-semibold flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {mbtiles ? `MBTiles: ${mbtiles.name}` : 'Carregar .mbtiles Offline'}
                </button>
                <input
                  ref={mbtilesInputRef}
                  type="file"
                  accept=".mbtiles,.sqlite,.db"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onUploadMbTilesFile(f);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </div>

              <div className="border-t border-slate-800 pt-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-400 uppercase text-[10px] tracking-wider flex items-center gap-1">
                    <FileUp className="w-3.5 h-3.5" />
                    Camada KML / KMZ Offline
                  </span>
                  {kmlOverlay && (
                    <span className="text-[10px] text-slate-300 truncate max-w-[110px]">
                      {kmlOverlay.fileName}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => kmlInputRef.current?.click()}
                  className="w-full py-1.5 px-2 rounded-lg border border-dashed border-amber-500/60 text-amber-300 text-[11px] font-semibold flex items-center justify-center gap-1.5"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  Importar .KML / .KMZ
                </button>
                <input
                  ref={kmlInputRef}
                  type="file"
                  accept=".kml,.kmz"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    try {
                      const parsed = await parseKmlOrKmzFile(f);
                      setPendingKmlChoice(parsed);
                      setShowLayerMenu(false);
                    } catch (err) {
                      alert(
                        `Falha ao ler KML/KMZ: ${err instanceof Error ? err.message : String(err)}`,
                      );
                    }
                  }}
                  className="hidden"
                />
                {kmlOverlay && (
                  <label className="flex items-center justify-between gap-2 cursor-pointer pt-1">
                    <span>
                      Mostrar KML ({kmlOverlay.points.length} pts /{' '}
                      {kmlOverlay.lines.length + kmlOverlay.polygons.length} traçados)
                    </span>
                    <input
                      type="checkbox"
                      checked={kmlOverlay.visible}
                      onChange={(e) =>
                        void onToggleKmlVisibility?.(e.target.checked)
                      }
                      className="accent-amber-500"
                    />
                  </label>
                )}
              </div>

              <div className="border-t border-slate-800 pt-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-400 uppercase text-[10px] tracking-wider flex items-center gap-1">
                    <Mountain className="w-3.5 h-3.5" />
                    MDE / DEM ({dem ? dem.format : 'Nenhum'})
                  </span>
                  <span className="text-[10px] opacity-75">
                    {dem ? `${dem.minElev}–${dem.maxElev}m` : ''}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.showHypsometry}
                      onChange={(e) =>
                        onUpdateSettings({ showHypsometry: e.target.checked })
                      }
                      className="accent-amber-500"
                    />
                    Hipsometria (Gradiente Z)
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.showContours}
                      onChange={(e) =>
                        onUpdateSettings({ showContours: e.target.checked })
                      }
                      className="accent-amber-500"
                    />
                    Curvas de Nível
                  </label>
                  <div className="flex items-center gap-1">
                    {[2, 5, 10].map((iv) => (
                      <button
                        key={iv}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({ contourIntervalM: iv })
                        }
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                          settings.contourIntervalM === iv
                            ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                            : 'bg-slate-900 border-slate-700 text-slate-300'
                        }`}
                      >
                        {iv}m
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => demInputRef.current?.click()}
                  className="w-full py-1.5 px-2 rounded-lg border border-dashed border-emerald-500/50 text-emerald-300 text-[11px] font-semibold flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importar MDE (.tif / .hgt)
                </button>
                <input
                  ref={demInputRef}
                  type="file"
                  accept=".tif,.tiff,.hgt"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onUploadDemFile(f);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Puxar Rede Interactive Floating Strip */}
      {pullNetworkActive && (
        <div className="pointer-events-auto absolute top-14 inset-x-2 z-[456] flex flex-col items-center gap-1">
          <div className="bg-slate-950/95 border border-sky-400/70 text-slate-100 rounded-xl px-2.5 py-1.5 flex flex-wrap items-center gap-1.5 text-[10px] max-w-full">
            <span className="font-black text-amber-300">
              {pullAnchorPoint
                ? `Âncora: ${pullAnchorPoint.code} → Toque no próximo poste${pullOpenEndMode ? ' ou no mapa (Ponta Aberta)' : ''}`
                : 'Puxar Rede: Toque em qualquer poste para iniciar'}
            </span>
            <select
              value={pullSpanStatus}
              onChange={(e) => setPullSpanStatus(e.target.value as PoleStatus)}
              className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px]"
            >
              <option value="IMPLANTAR">Implantar</option>
              <option value="EXISTENTE">Existente</option>
              <option value="RETIRAR">Retirar</option>
            </select>
            <select
              value={pullSpanNet}
              onChange={(e) => setPullSpanNet(e.target.value as NetworkType)}
              className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px]"
            >
              <option value="MT_BT">MT+BT</option>
              <option value="MT">MT</option>
              <option value="BT">BT</option>
              <option value="IP">IP</option>
            </select>
            {pullSpanNet !== 'BT' && pullSpanNet !== 'IP' && (
              <select
                value={pullSpanCableMt}
                onChange={(e) => setPullSpanCableMt(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] max-w-[140px]"
                title="Cabo MT"
              >
                <option value={CABLE_TBD_VALUE}>MT: {CABLE_TBD_OPTION_LABEL}</option>
                {CEMIG_MT_CABLE_PRESETS.map((c) => (
                  <option key={c} value={c}>
                    MT: {c}
                  </option>
                ))}
              </select>
            )}
            {pullSpanNet !== 'MT' && (
              <select
                value={pullSpanCableBt}
                onChange={(e) => setPullSpanCableBt(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] max-w-[140px]"
                title="Cabo BT"
              >
                <option value={CABLE_TBD_VALUE}>BT: {CABLE_TBD_OPTION_LABEL}</option>
                {CEMIG_BT_CABLE_PRESETS.map((c) => (
                  <option key={c} value={c}>
                    BT: {c}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => setPullOpenEndMode((v) => !v)}
              className={`px-2 py-0.5 rounded border font-bold ${
                pullOpenEndMode
                  ? 'bg-amber-500 text-slate-950 border-amber-300'
                  : 'border-slate-700 text-slate-300'
              }`}
            >
              Ponta Aberta: {pullOpenEndMode ? 'ON' : 'OFF'}
            </button>
            {lastSpanTemplate && (
              <button
                type="button"
                onClick={applyLastMapSpanTemplate}
                className="px-2 py-0.5 rounded bg-sky-500 text-slate-950 font-black"
              >
                Repetir Última Rede
              </button>
            )}
            {onToggleRepeatLastSpanContinuous && (
              <button
                type="button"
                onClick={() =>
                  onToggleRepeatLastSpanContinuous(!repeatLastSpanContinuous)
                }
                className={`px-2 py-0.5 rounded border font-bold ${
                  repeatLastSpanContinuous
                    ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                    : 'border-slate-700 text-slate-300'
                }`}
              >
                Auto-Rede: {repeatLastSpanContinuous ? 'ON' : 'OFF'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPullNetworkActive(false);
                setPullAnchorPoint(null);
                setPullAngleAlert(null);
              }}
              className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold"
            >
              Encerrar
            </button>
          </div>
          {pullAngleAlert && (
            <div className="bg-amber-500/95 text-slate-950 px-3 py-1 rounded-lg text-[10px] font-black shadow">
              ⚠ {pullAngleAlert}
            </div>
          )}
        </div>
      )}

      {/* Text Tool Hint */}
      {textToolActive && (
        <div className="pointer-events-none absolute top-14 inset-x-2 z-[455] flex justify-center">
          <div className="bg-emerald-500 text-slate-950 px-3 py-1.5 rounded-xl font-black text-xs border border-emerald-200">
            Toque em qualquer ponto do mapa para inserir Texto Livre (ou toque em Texto (T) p/ cancelar)
          </div>
        </div>
      )}

      {/* Live Crosshair Coordinate Strip or Desktop Cursor Hint */}
      {captureMode === 'MANUAL_CROSSHAIR' ? (
        <div className="pointer-events-none absolute top-12 inset-x-2 z-[445] flex justify-center sm:justify-start">
          <div className="bg-slate-950/95 border border-amber-500/60 text-slate-100 rounded-xl px-2 py-1 text-[10px] font-mono max-w-full overflow-x-auto whitespace-nowrap">
            <div className="flex items-center gap-2">
              <span className="font-black text-amber-400">
                {crosshairInfo.zone}
                {crosshairInfo.hemisphere} E:{crosshairInfo.easting.toFixed(1)} N:
                {crosshairInfo.northing.toFixed(1)}
              </span>
              <b className="text-emerald-400">
                Z:
                {crosshairInfo.elev !== null
                  ? `${crosshairInfo.elev.toFixed(1)}m`
                  : `${getLiveTelemetry().elevation.toFixed(1)}m`}
              </b>
              <span className="px-1 py-0.2 rounded bg-slate-800 text-[9px] font-black text-sky-300">
                Z{crosshairInfo.zoom}
                {crosshairInfo.zoom >= 20 ? ' • Overzoom' : ''}
              </span>
            </div>
            <div className="text-[9px] text-slate-300">
              {crosshairInfo.lat.toFixed(6)}°, {crosshairInfo.lng.toFixed(6)}°
            </div>
          </div>
        </div>
      ) : (
        cursorInfo && (
          <div className="pointer-events-none absolute top-12 left-2 z-[445] bg-slate-950/92 border border-slate-700 text-slate-200 rounded-xl px-2.5 py-1 text-[10px] font-mono hidden sm:flex items-center gap-2">
            <Compass className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              Cursor: {cursorInfo.lat.toFixed(5)}, {cursorInfo.lng.toFixed(5)} |{' '}
              <b className="text-emerald-400">
                Z:{' '}
                {cursorInfo.elev !== null
                  ? `${cursorInfo.elev.toFixed(2)}m`
                  : 'fora do MDE'}
              </b>
            </span>
          </div>
        )
      )}

      {/* Right Slim Icon Rail (compact for Tablet/Mobile) */}
      <div className="absolute bottom-24 right-2 z-[450] flex flex-col items-end gap-1.5">
        {onOpenClearance && (
          <button
            type="button"
            onClick={onOpenClearance}
            className="h-10 px-2.5 rounded-xl bg-slate-900/95 text-amber-400 border border-amber-500/40 font-bold text-[11px] flex items-center gap-1 hover:border-amber-400"
            title="Abrir Levantamento de Afastamento Predial (Situações 01–10 CEMIG)"
          >
            <Ruler className="w-4 h-4" />
            <span className="hidden sm:inline">Afastamento</span>
          </button>
        )}

        <button
          type="button"
          onClick={onQuickVoiceCapture ?? onOpenVoiceAssistant}
          className="w-10 h-10 rounded-xl bg-purple-600 text-white border border-purple-400/50 flex items-center justify-center transition"
          title="Captura Rápida por Voz (Poste / Vão / Cerca)"
        >
          <Mic className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleTrackRecording}
          className={`h-10 px-2.5 rounded-xl border font-bold text-[11px] flex items-center gap-1 transition ${
            isRecordingTrack
              ? 'bg-rose-600 text-white border-rose-400'
              : 'bg-slate-900/95 text-slate-100 border-slate-700'
          }`}
          title="Gravar trajeto GNSS/RTK"
        >
          {isRecordingTrack ? (
            <>
              <Square className="w-4 h-4 fill-current" />
              <span>Parar ({activeTrackPoints.length})</span>
            </>
          ) : (
            <>
              <Play className="w-4 h-4 text-sky-400" />
              <span className="hidden sm:inline">Trajeto</span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={points.length === 0}
          onClick={centerOnService}
          className="h-10 px-2.5 rounded-xl bg-slate-900/95 text-amber-300 border border-slate-700 hover:border-amber-400 font-bold text-[11px] flex items-center gap-1 disabled:opacity-40"
          title="Centralizar mapa nos pontos do serviço"
        >
          <LocateFixed className="w-4 h-4 text-amber-400" />
          <span className="hidden sm:inline">Ir para o Serviço</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (onLocateGps) {
              void onLocateGps();
            } else {
              centerOnGps();
            }
          }}
          className="w-10 h-10 rounded-xl bg-slate-900/95 text-sky-400 border border-slate-700 flex items-center justify-center"
          title="Centralizar no meu GPS atual"
        >
          <Crosshair className="w-4 h-4" />
        </button>
      </div>

      {/* Bottom Primary Action Dock */}
      <div className="pointer-events-none absolute bottom-2 inset-x-2 z-[450] flex flex-col items-end gap-1.5">
        {captureMode === 'MANUAL_CROSSHAIR' && (
          <div className="pointer-events-auto bg-slate-950/95 border border-amber-500/40 rounded-xl p-1 flex items-center gap-1 max-w-full overflow-x-auto">
            {(
              [
                ['POLE', MapPinPlus, 'Poste'],
                ['PRUNING', Trees, 'Poda'],
                ['CLEARANCE', Building2, 'Afast.'],
              ] as const
            ).map(([k, Icon, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setManualTarget(k)}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 whitespace-nowrap ${
                  manualTarget === k
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3 h-3" />
                {lbl}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setDirectTapCapture((v) => !v)}
              className={`px-2 py-1 rounded-lg text-[10px] font-bold border whitespace-nowrap ${
                directTapCapture
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  : 'border-slate-700 text-slate-400'
              }`}
              title="Quando ativo, um toque no mapa coleta imediatamente no local clicado"
            >
              Toque
            </button>
            {points.length > 0 && (
              <div className="flex items-center gap-1 border-l border-slate-700 pl-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const ids = ['LAST', ...points.map((p) => p.id)];
                    const idx = ids.indexOf(refPointId);
                    setRefPointId(ids[(idx + 1) % ids.length]);
                  }}
                  className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[10px] text-sky-300 font-bold whitespace-nowrap"
                  title="Alternar Ponto de Referência para a Régua da Mira"
                >
                  Ref: {referencePoint?.code ?? 'Último'}
                </button>
                <button
                  type="button"
                  onClick={() => setRadiusLockActive((v) => !v)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border whitespace-nowrap ${
                    radiusLockActive
                      ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                      : 'border-slate-700 text-cyan-300'
                  }`}
                  title="Desenha um círculo guia com a metragem exata ao redor do ponto de referência"
                >
                  Travar Raio
                </button>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={lockedRadiusM}
                  onChange={(e) => setLockedRadiusM(e.target.value)}
                  className="w-12 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[10px] font-mono text-cyan-200"
                  title="Raio em metros"
                />
                <span className="text-[10px] text-slate-400">m</span>
              </div>
            )}
          </div>
        )}

        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => {
              const t = getLiveTelemetry();
              onCapturePointAt(
                crosshairInfo.lat || t.lat,
                crosshairInfo.lng || t.lng,
                crosshairInfo.elev ?? t.elevation,
                {
                  fixQuality: 'MANUAL_SATELITE',
                  accuracyM: 0.05,
                  elevationSource: 'MANUAL',
                },
              );
            }}
            className="px-3 py-2.5 rounded-2xl bg-slate-900/95 text-sky-300 border border-sky-500/60 font-black text-xs flex items-center gap-1.5"
            title="Coletar poste informando Coordenada Manual (UTM 23S / LatLon / Z)"
          >
            <Compass className="w-4 h-4" />
            <span>Coord. Manual</span>
          </button>

          {captureMode === 'MANUAL_CROSSHAIR' &&
            manualTarget === 'CLEARANCE' &&
            clearanceVertices.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setClearanceVertices((prev) => prev.slice(0, -1))
                  }
                  className="px-2.5 py-2 rounded-xl bg-slate-900/95 text-slate-200 border border-slate-700 text-[11px] font-bold flex items-center gap-1"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  Desfazer
                </button>
                <button
                  type="button"
                  onClick={sendClearanceVertices}
                  className="px-2.5 py-2 rounded-xl bg-orange-500 text-slate-950 font-black text-[11px] border border-orange-300 flex items-center gap-1"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  Enviar ({clearanceVertices.length})
                </button>
              </>
            )}

          {captureMode === 'MANUAL_CROSSHAIR' ? (
            <button
              type="button"
              onClick={() => captureAt(crosshairInfo.lat, crosshairInfo.lng)}
              className={`px-3.5 py-2.5 rounded-2xl font-black text-xs border flex items-center gap-1.5 transition ${
                manualTarget === 'PRUNING'
                  ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                  : manualTarget === 'CLEARANCE'
                    ? 'bg-orange-500 text-slate-950 border-orange-300'
                    : 'bg-amber-400 text-slate-950 border-yellow-200'
              }`}
            >
              <Crosshair className="w-4 h-4" />
              {manualTarget === 'PRUNING'
                ? 'Fixar Poda na Mira'
                : manualTarget === 'CLEARANCE'
                  ? `Marcar Vértice (${clearanceVertices.length})`
                  : 'Fixar Ponto Aqui'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                const t = getLiveTelemetry();
                onCapturePointAt(t.lat, t.lng, t.elevation);
              }}
              className="px-3.5 py-2.5 rounded-2xl bg-amber-500 text-slate-950 font-black text-xs border border-amber-300 flex items-center gap-1.5 transition"
            >
              <MapPinPlus className="w-4 h-4" />
              Coletar Ponto + Foto
            </button>
          )}
        </div>
      </div>

      {/* Portal Modal: KML/KMZ Import Choice (Reference vs Editable) */}
      {pendingKmlChoice &&
        createPortal(
          <div
            data-havoc-modal="true"
            className="havoc-modal-backdrop"
            onClick={() => setPendingKmlChoice(null)}
          >
            <div
              className="w-full max-w-md bg-slate-900 border border-amber-500/60 rounded-2xl p-4 space-y-3 text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-black text-sm text-amber-400 flex items-center gap-1.5">
                  <FileUp className="w-4 h-4" />
                  Importar KML / KMZ ({pendingKmlChoice.fileName})
                </h3>
                <button
                  type="button"
                  onClick={() => setPendingKmlChoice(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-300">
                Detectados <b>{pendingKmlChoice.points.length}</b> marcadores (Point) e{' '}
                <b>{pendingKmlChoice.lines.length + pendingKmlChoice.polygons.length}</b> linhas/polígonos. Escolha como importar:
              </p>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={async () => {
                    const kml = pendingKmlChoice;
                    setPendingKmlChoice(null);
                    await onImportKmlOverlay?.(kml, 'REFERENCE');
                    const b = computeKmlBounds(kml);
                    if (b && mapRef.current) {
                      mapRef.current.fitBounds(b, { padding: [40, 40] });
                    }
                  }}
                  className="w-full p-3 rounded-xl border border-amber-500/60 bg-amber-500/15 hover:bg-amber-500/25 text-left"
                >
                  <div className="font-black text-xs text-amber-300">
                    Modo 1: Camada de Referência (Fundo Offline)
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    Exibe o traçado KML no mapa com toggle rápido KML ON/OFF sem alterar seus pontos coletados.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const kml = pendingKmlChoice;
                    setPendingKmlChoice(null);
                    await onImportKmlOverlay?.(kml, 'CONVERT');
                    const b = computeKmlBounds(kml);
                    if (b && mapRef.current) {
                      mapRef.current.fitBounds(b, { padding: [40, 40] });
                    }
                  }}
                  className="w-full p-3 rounded-xl border border-sky-500/60 bg-sky-500/15 hover:bg-sky-500/25 text-left"
                >
                  <div className="font-black text-xs text-sky-300">
                    Modo 2: Converter em Entidades Editáveis
                  </div>
                  <div className="text-[11px] text-slate-300 mt-0.5">
                    Converte vértices/marcadores em Postes e linhas em Vãos editáveis (mantendo a camada KML de referência).
                  </div>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Portal Modal: Free Text Annotation */}
      {pendingTextPopup &&
        createPortal(
          <div
            data-havoc-modal="true"
            className="havoc-modal-backdrop"
            onClick={() => setPendingTextPopup(null)}
          >
            <div
              className="w-full max-w-md bg-slate-900 border border-emerald-500/60 rounded-2xl p-4 space-y-3 text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-black text-sm text-emerald-400 flex items-center gap-1.5">
                  <Type className="w-4 h-4" />
                  {pendingTextPopup.existing ? 'Editar Texto Livre' : 'Inserir Texto Livre'}
                </h3>
                <button
                  type="button"
                  onClick={() => setPendingTextPopup(null)}
                  className="text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <input
                type="text"
                autoFocus
                placeholder="Ex: RUA SÃO JOSÉ / FAIXA DE DOMÍNIO / PORTÃO..."
                value={pendingTextPopup.text}
                onChange={(e) =>
                  setPendingTextPopup((prev) =>
                    prev ? { ...prev, text: e.target.value } : prev,
                  )
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
              />

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase mb-1">
                    Cor do Texto
                  </div>
                  <div className="flex items-center gap-1.5">
                    {[
                      ['#FFFFFF', 'Branco'],
                      ['#FACC15', 'Amarelo'],
                      ['#38BDF8', 'Ciano'],
                      ['#EF4444', 'Vermelho'],
                    ].map(([hex, lbl]) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() =>
                          setPendingTextPopup((prev) =>
                            prev ? { ...prev, colorHex: hex } : prev,
                          )
                        }
                        className={`px-2 py-1 rounded border text-[10px] font-bold ${
                          pendingTextPopup.colorHex === hex
                            ? 'border-white scale-105'
                            : 'border-slate-700 opacity-75'
                        }`}
                        style={{ color: hex, backgroundColor: '#0f172a' }}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-bold text-slate-400 uppercase mb-1">
                    Tamanho
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['P', 'M', 'G'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() =>
                          setPendingTextPopup((prev) =>
                            prev ? { ...prev, sizeTag: sz } : prev,
                          )
                        }
                        className={`px-2.5 py-1 rounded border text-[10px] font-black ${
                          pendingTextPopup.sizeTag === sz
                            ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                            : 'bg-slate-950 border-slate-700 text-slate-300'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                {pendingTextPopup.existing && onDeleteAnnotation ? (
                  <button
                    type="button"
                    onClick={async () => {
                      const id = pendingTextPopup.existing!.id;
                      setPendingTextPopup(null);
                      await onDeleteAnnotation(id);
                    }}
                    className="px-3 py-2 rounded-xl bg-rose-600/20 border border-rose-500/60 text-rose-300 text-xs font-bold flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingTextPopup(null)}
                    className="px-3 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const clean = pendingTextPopup.text.trim();
                      if (!clean) return;
                      const utm = latLngToUtm(
                        pendingTextPopup.lat,
                        pendingTextPopup.lng,
                        utmZone,
                      );
                      if (pendingTextPopup.existing && onUpdateAnnotation) {
                        await onUpdateAnnotation({
                          ...pendingTextPopup.existing,
                          text: clean,
                          colorHex: pendingTextPopup.colorHex,
                          sizeTag: pendingTextPopup.sizeTag,
                          lat: pendingTextPopup.lat,
                          lng: pendingTextPopup.lng,
                          utmE: utm.easting,
                          utmN: utm.northing,
                        });
                      } else if (onAddAnnotation) {
                        const ann: CroquiAnnotation = {
                          id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                          projectId,
                          type: 'TEXT',
                          lat: pendingTextPopup.lat,
                          lng: pendingTextPopup.lng,
                          utmE: utm.easting,
                          utmN: utm.northing,
                          colorHex: pendingTextPopup.colorHex,
                          text: clean,
                          sizeTag: pendingTextPopup.sizeTag,
                          createdAt: new Date().toISOString(),
                        };
                        await onAddAnnotation(ann);
                      }
                      setPendingTextPopup(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black text-xs"
                  >
                    Salvar Texto
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
});
