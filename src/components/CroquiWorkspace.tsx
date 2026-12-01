import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Camera,
  Crosshair,
  Grid,
  Link2,
  Map as MapIcon,
  Maximize2,
  Mic,
  Minus,
  MousePointer,
  RefreshCw,
  Ruler,
  Satellite,
  Sparkles,
  Trash2,
  Trees,
  Type,
  Undo2,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CEMIG_COLORS,
  type ClearanceRecord,
  type CroquiAnnotation,
  type CroquiBasemapMode,
  type ElevationSource,
  type FenceRecord,
  type FenceType,
  type GnssFixQuality,
  type LiveTelemetry,
  type NetworkSpan,
  type NetworkType,
  type PoleStatus,
  type Project,
  type ProjectCroquiSettings,
  type PruningRecord,
  type SatelliteProvider,
  type SurveyPoint,
} from '../types/models';
import {
  SATELLITE_PROVIDERS,
  latLngToMercatorM,
  mercatorMToLatLng,
} from '../lib/satelliteProviders';
import {
  buildClearanceSeedFromVertices,
  type CapturedCoordTarget,
  type ClearanceDraftSeed,
  type ManualTargetKind,
} from '../lib/manualCapture';
import { sampleElevation, type DemGrid } from '../lib/dem';
import { computeClearanceFootprintUtm } from '../lib/clearanceTemplates';
import { latLngToUtm, utmDistanceM, utmToLatLng } from '../lib/coords';
import {
  CroquiSymbol,
  CAD_COLORS,
  FenceLegendPreview,
  FenceSegmentSvg,
  GuyWireSymbol,
  SwitchSymbol,
  TransformerSymbol,
  formatFenceLabel,
  resolveCadStatusColor,
  resolvePointGuyWireType,
  resolvePoleSymbolColor,
  resolvePoleSymbolKind,
} from './CroquiSymbols';
import { PhotoGalleryEditor } from './PhotoGalleryEditor';
import { getFencePhotos } from '../lib/photoAttachments';
import {
  CEMIG_BT_CABLE_PRESETS,
  CEMIG_MT_CABLE_PRESETS,
  buildCombinedCableType,
  formatSpanCroquiLabel,
  resolveSpanCables,
} from '../lib/spanCables';
import {
  computePoleLabelLayouts,
  computePruningLabelLayouts,
  computeSatelliteTileGrid,
  computeSpanLabelLayouts,
  fetchOverpassCadBasemap,
  fetchTileAsDataUrl,
  findNearestAffectedAnchor,
  type CadBasemapData,
  type PoleLabelLayout,
  type PruningAnchorLink,
  type SatelliteTileSpec,
  type UtmBounds,
} from '../lib/croquiGeo';

interface CroquiWorkspaceProps {
  project: Project;
  points: SurveyPoint[];
  spans: NetworkSpan[];
  fences?: FenceRecord[];
  annotations: CroquiAnnotation[];
  prunings: PruningRecord[];
  clearances?: ClearanceRecord[];
  dem?: DemGrid | null;
  telemetry?: LiveTelemetry;
  sunlightMode: boolean;
  satelliteProvider?: SatelliteProvider;
  onUpdateSatelliteProvider?: (provider: SatelliteProvider) => void;
  onUpdateProjectCroquiSettings?: (patch: Partial<ProjectCroquiSettings>) => void;
  onQuickVoiceCapture?: () => void;
  onAddSpan: (span: NetworkSpan) => Promise<void>;
  onUpdateSpan: (span: NetworkSpan) => Promise<void>;
  onDeleteSpan: (spanId: string) => Promise<void>;
  onAddFence?: (fence: FenceRecord) => Promise<void>;
  onUpdateFence?: (fence: FenceRecord) => Promise<void>;
  onDeleteFence?: (fenceId: string) => Promise<void>;
  onAddAnnotation: (ann: CroquiAnnotation) => Promise<void>;
  onUpdateAnnotation?: (ann: CroquiAnnotation) => Promise<void>;
  onDeleteAnnotation: (annId: string) => Promise<void>;
  onSelectPoint: (pt: SurveyPoint) => void;
  onCapturePointAt?: (
    lat: number,
    lng: number,
    elev?: number,
    options?: {
      fixQuality?: GnssFixQuality;
      accuracyM?: number;
      elevationSource?: ElevationSource;
    },
  ) => void;
  onMovePoint?: (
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
  onSaveCroquiSnapshot: (pngDataUrl: string) => void;
  onOpenClearance?: () => void;
}

type ToolMode =
  | 'SELECT'
  | 'MANUAL_CROSSHAIR'
  | 'ADD_SPAN'
  | 'ADD_FENCE'
  | 'ADD_DIMENSION'
  | 'ADD_TEXT';

interface ResolvedTile extends SatelliteTileSpec {
  dataUrl: string;
}

export const CroquiWorkspace: React.FC<CroquiWorkspaceProps> = ({
  project,
  points,
  spans,
  fences = [],
  annotations,
  prunings,
  clearances = [],
  dem = null,
  telemetry,
  sunlightMode,
  satelliteProvider = 'GOOGLE_HYBRID',
  onUpdateSatelliteProvider,
  onUpdateProjectCroquiSettings,
  onQuickVoiceCapture,
  onAddSpan,
  onUpdateSpan,
  onDeleteSpan,
  onAddFence,
  onUpdateFence,
  onDeleteFence,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onSelectPoint,
  onCapturePointAt,
  onMovePoint,
  onMovePruning,
  onCapturePruningAt,
  onCaptureClearanceVertices,
  onSaveCroquiSnapshot,
  onOpenClearance,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startPanE: number;
    startPanN: number;
    moved: boolean;
  } | null>(null);
  const poleDragRef = useRef<{
    active: boolean;
    pointId: string;
    startX: number;
    startY: number;
    origEasting: number;
    origNorthing: number;
    moved: boolean;
  } | null>(null);
  const pruningDragRef = useRef<{
    active: boolean;
    pruningId: string;
    startX: number;
    startY: number;
    origEasting: number;
    origNorthing: number;
    moved: boolean;
  } | null>(null);
  const justDraggedPoleRef = useRef(false);

  const [tool, setTool] = useState<ToolMode>('SELECT');
  const [manualTarget, setManualTarget] = useState<ManualTargetKind>('POLE');
  const [draggingPolePos, setDraggingPolePos] = useState<{
    id: string;
    easting: number;
    northing: number;
  } | null>(null);
  const [draggingPruningPos, setDraggingPruningPos] = useState<{
    id: string;
    easting: number;
    northing: number;
  } | null>(null);
  const [editingAnnotation, setEditingAnnotation] =
    useState<CroquiAnnotation | null>(null);
  const [croquiVertices, setCroquiVertices] = useState<
    Array<{ easting: number; northing: number; elevation: number }>
  >([]);
  const [basemapMode, setBasemapMode] = useState<CroquiBasemapMode>(
    project.croquiSettings?.basemapMode ?? 'SATELLITE',
  );
  const [satOpacity, setSatOpacity] = useState<number>(
    project.croquiSettings?.satOpacity ?? 0.78,
  );
  const [zoom, setZoom] = useState<number>(project.croquiSettings?.zoom ?? 1);
  const [panUtm, setPanUtm] = useState<{ dE: number; dN: number }>({
    dE: project.croquiSettings?.panDE ?? 0,
    dN: project.croquiSettings?.panDN ?? 0,
  });

  const [spanStatus, setSpanStatus] = useState<PoleStatus>('IMPLANTAR');
  const [spanNet, setSpanNet] = useState<NetworkType>('MT_BT');
  const [spanCableMt, setSpanCableMt] = useState<string>(CEMIG_MT_CABLE_PRESETS[0]);
  const [spanCableBt, setSpanCableBt] = useState<string>(CEMIG_BT_CABLE_PRESETS[0]);
  const [fenceTypeDraft, setFenceTypeDraft] = useState<FenceType>('FAF');
  const [fenceWiresDraft, setFenceWiresDraft] = useState<number>(5);
  const [fenceStatusDraft, setFenceStatusDraft] = useState<PoleStatus>('EXISTENTE');
  const [editingFence, setEditingFence] = useState<FenceRecord | null>(null);
  const [editingSpan, setEditingSpan] = useState<NetworkSpan | null>(null);
  const [editSpanStatus, setEditSpanStatus] = useState<PoleStatus>('EXISTENTE');
  const [editSpanNet, setEditSpanNet] = useState<NetworkType>('MT_BT');
  const [editSpanMt, setEditSpanMt] = useState('');
  const [editSpanBt, setEditSpanBt] = useState('');
  const [firstPoint, setFirstPoint] = useState<SurveyPoint | null>(null);
  const [textInput, setTextInput] = useState('');
  const [showGrid, setShowGrid] = useState(
    project.croquiSettings?.showGrid ?? true,
  );
  const [showPrunings, setShowPrunings] = useState(
    project.croquiSettings?.showPrunings ?? true,
  );
  const [showClearances, setShowClearances] = useState(
    project.croquiSettings?.showClearances ?? true,
  );
  const [snapshotStatus, setSnapshotStatus] = useState('');

  // Georeferenced backgrounds state
  const [satTiles, setSatTiles] = useState<ResolvedTile[]>([]);
  const [satLoading, setSatLoading] = useState(false);
  const [cadData, setCadData] = useState<CadBasemapData | null>(null);
  const [cadLoading, setCadLoading] = useState(false);

  // Reset per-service viewport & caches cleanly when switching active project
  useEffect(() => {
    setBasemapMode(project.croquiSettings?.basemapMode ?? 'SATELLITE');
    setSatOpacity(project.croquiSettings?.satOpacity ?? 0.78);
    setZoom(project.croquiSettings?.zoom ?? 1);
    setPanUtm({
      dE: project.croquiSettings?.panDE ?? 0,
      dN: project.croquiSettings?.panDN ?? 0,
    });
    setShowGrid(project.croquiSettings?.showGrid ?? true);
    setShowPrunings(project.croquiSettings?.showPrunings ?? true);
    setShowClearances(project.croquiSettings?.showClearances ?? true);
    setSatTiles([]);
    setCadData(null);
    setFirstPoint(null);
    setEditingSpan(null);
    setEditingFence(null);
    setCroquiVertices([]);
  }, [project.id]);

  const W = 920;
  const H = 650;
  const LEGEND_W = 205;
  const DRAW_W = W - LEGEND_W;
  const PAD = 68;

  // Clearance footprints projected to UTM SIRGAS 2000
  const clearanceFootprints = useMemo(
    () =>
      showClearances
        ? clearances.map((cl) => ({
            record: cl,
            footprint: computeClearanceFootprintUtm(cl, points),
          }))
        : [],
    [clearances, points, showClearances],
  );

  // Base UTM bounding box of project points (and visible prunings / clearances)
  const baseExtent = useMemo(() => {
    const hasPrunings = showPrunings && prunings.length > 0;
    const hasClearances = clearanceFootprints.length > 0;
    if (points.length === 0 && !hasPrunings && !hasClearances) {
      const refLat = telemetry?.lat ?? project.centerLat;
      const refLng = telemetry?.lng ?? project.centerLng;
      const centerUtm = latLngToUtm(refLat, refLng, project.utmZone);
      return {
        minE: centerUtm.easting - 80,
        maxE: centerUtm.easting + 80,
        minN: centerUtm.northing - 75,
        maxN: centerUtm.northing + 75,
      };
    }
    let minE = Infinity;
    let maxE = -Infinity;
    let minN = Infinity;
    let maxN = -Infinity;
    for (const pt of points) {
      if (pt.easting < minE) minE = pt.easting;
      if (pt.easting > maxE) maxE = pt.easting;
      if (pt.northing < minN) minN = pt.northing;
      if (pt.northing > maxN) maxN = pt.northing;
    }
    if (hasPrunings) {
      for (const pd of prunings) {
        if (pd.easting < minE) minE = pd.easting;
        if (pd.easting > maxE) maxE = pd.easting;
        if (pd.northing < minN) minN = pd.northing;
        if (pd.northing > maxN) maxN = pd.northing;
      }
    }
    if (hasClearances) {
      for (const { footprint } of clearanceFootprints) {
        for (const corner of footprint.buildingPoly) {
          if (corner.easting < minE) minE = corner.easting;
          if (corner.easting > maxE) maxE = corner.easting;
          if (corner.northing < minN) minN = corner.northing;
          if (corner.northing > maxN) maxN = corner.northing;
        }
      }
    }
    return { minE, maxE, minN, maxN };
  }, [
    points,
    prunings,
    showPrunings,
    clearanceFootprints,
    telemetry?.lat,
    telemetry?.lng,
    project.centerLat,
    project.centerLng,
    project.utmZone,
  ]);

  // Synchronized EPSG:3857 Web Mercator <-> UTM <-> SVG projection (1:1 aligned with Leaflet tiles)
  const proj = useMemo(() => {
    const cx = (baseExtent.minE + baseExtent.maxE) / 2 + panUtm.dE;
    const cy = (baseExtent.minN + baseExtent.maxN) / 2 + panUtm.dN;
    const sw = utmToLatLng(
      baseExtent.minE,
      baseExtent.minN,
      project.utmZone,
      project.utmHemisphere,
    );
    const ne = utmToLatLng(
      baseExtent.maxE,
      baseExtent.maxN,
      project.utmZone,
      project.utmHemisphere,
    );
    const centerLl = utmToLatLng(
      cx,
      cy,
      project.utmZone,
      project.utmHemisphere,
    );
    const swM = latLngToMercatorM(sw.lat, sw.lng);
    const neM = latLngToMercatorM(ne.lat, ne.lng);
    const centerM = latLngToMercatorM(centerLl.lat, centerLl.lng);
    const cosLat = Math.max(0.2, Math.cos((centerLl.lat * Math.PI) / 180));

    const spanMx = Math.max(45 / cosLat, Math.abs(neM.mx - swM.mx));
    const spanMy = Math.max(45 / cosLat, Math.abs(neM.my - swM.my));
    const baseMercScale = Math.min(
      (DRAW_W - PAD * 2) / spanMx,
      (H - PAD * 2) / spanMy,
    );
    const mercScale = baseMercScale * zoom;
    const scalePxPerM = mercScale / cosLat;

    const viewCx = DRAW_W / 2;
    const viewCy = H / 2;

    const mercToSvg = (mx: number, my: number) => ({
      x: viewCx + (mx - centerM.mx) * mercScale,
      y: viewCy - (my - centerM.my) * mercScale,
    });

    const toSvg = (e: number, n: number) => {
      const ll = utmToLatLng(e, n, project.utmZone, project.utmHemisphere);
      const m = latLngToMercatorM(ll.lat, ll.lng);
      return mercToSvg(m.mx, m.my);
    };

    const toUtm = (x: number, y: number) => {
      const mx = centerM.mx + (x - viewCx) / mercScale;
      const my = centerM.my - (y - viewCy) / mercScale;
      const ll = mercatorMToLatLng(mx, my);
      const u = latLngToUtm(ll.lat, ll.lng, project.utmZone);
      return {
        easting: u.easting,
        northing: u.northing,
      };
    };

    const nw = toUtm(0, 0);
    const se = toUtm(DRAW_W, H);
    const visibleBounds: UtmBounds = {
      minE: Math.min(nw.easting, se.easting),
      maxE: Math.max(nw.easting, se.easting),
      minN: Math.min(nw.northing, se.northing),
      maxN: Math.max(nw.northing, se.northing),
    };

    return {
      toSvg,
      toUtm,
      mercToSvg,
      scalePxPerM,
      visibleBounds,
      cx,
      cy,
    };
  }, [
    baseExtent,
    zoom,
    panUtm,
    DRAW_W,
    H,
    PAD,
    project.utmZone,
    project.utmHemisphere,
  ]);

  // Fetch & cache Satellite tiles (Google Hybrid/Sat or Esri) aligned to visible Mercator/UTM bounds
  useEffect(() => {
    if (basemapMode !== 'SATELLITE') return;
    let cancelled = false;

    const timer = setTimeout(async () => {
      setSatLoading(true);
      try {
        const specs = computeSatelliteTileGrid(
          proj.visibleBounds,
          project.utmZone,
          project.utmHemisphere,
          DRAW_W,
          satelliteProvider,
        );
        const loaded = await Promise.all(
          specs.map(async (sp) => {
            const dataUrl = await fetchTileAsDataUrl(sp.url);
            return { ...sp, dataUrl: dataUrl ?? sp.url };
          }),
        );
        if (!cancelled) {
          setSatTiles(loaded);
        }
      } finally {
        if (!cancelled) setSatLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    basemapMode,
    satelliteProvider,
    points.length,
    project.utmZone,
    project.utmHemisphere,
    proj.visibleBounds.minE,
    proj.visibleBounds.maxE,
    proj.visibleBounds.minN,
    proj.visibleBounds.maxN,
  ]);

  // Fetch Overpass / OSM CAD streets & blocks
  const loadCadBasemap = useCallback(async () => {
    setCadLoading(true);
    try {
      const data = await fetchOverpassCadBasemap(
        proj.visibleBounds,
        project.utmZone,
        project.utmHemisphere,
      );
      setCadData(data);
    } finally {
      setCadLoading(false);
    }
  }, [
    proj.visibleBounds.minE,
    proj.visibleBounds.maxE,
    proj.visibleBounds.minN,
    proj.visibleBounds.maxN,
    project.utmZone,
    project.utmHemisphere,
  ]);

  useEffect(() => {
    if (basemapMode !== 'STREETS_CAD') return;
    const timer = setTimeout(() => {
      loadCadBasemap();
    }, 250);
    return () => clearTimeout(timer);
  }, [basemapMode, loadCadBasemap]);

  const pointMap = useMemo(() => new Map(points.map((p) => [p.id, p])), [points]);

  // Anti-collision layout computation for pole & span labels
  const labelLayouts = useMemo(() => {
    const poleInputs = points.map((pt) => {
      const { x, y } = proj.toSvg(pt.easting, pt.northing);
      return {
        id: pt.id,
        x,
        y,
        labelWidth: 82,
        labelHeight: 26,
      };
    });

    const spanInputs = spans
      .map((sp) => {
        const a = pointMap.get(sp.fromPointId);
        const b = pointMap.get(sp.toPointId);
        if (!a || !b) return null;
        const p1 = proj.toSvg(a.easting, a.northing);
        const p2 = proj.toSvg(b.easting, b.northing);
        const labelText = formatSpanCroquiLabel(sp);
        const labelWidth = Math.max(76, Math.min(230, labelText.length * 4.9 + 12));
        return {
          id: sp.id,
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          labelWidth,
          labelHeight: 15,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const poleLayouts = computePoleLabelLayouts(poleInputs, spanInputs, DRAW_W, H);
    const spanLayouts = computeSpanLabelLayouts(
      spanInputs,
      poleLayouts,
      DRAW_W,
      H,
      poleInputs,
    );

    let pruningLayouts = new Map<string, PoleLabelLayout>();
    const pruningAnchors = new Map<string, PruningAnchorLink>();
    if (showPrunings && prunings.length > 0) {
      const pruningInputs = prunings.map((pd) => {
        const { x, y } = proj.toSvg(pd.easting, pd.northing);
        return {
          id: pd.id,
          x,
          y,
          linkedPointId: pd.pointId,
          labelWidth: 122,
          labelHeight: 22,
        };
      });
      for (const prIn of pruningInputs) {
        const anchor = findNearestAffectedAnchor(prIn, poleInputs, spanInputs, 190);
        if (anchor) pruningAnchors.set(prIn.id, anchor);
      }
      pruningLayouts = computePruningLabelLayouts(
        pruningInputs,
        poleLayouts,
        spanLayouts,
        poleInputs,
        DRAW_W,
        H,
      );
    }

    return { poleLayouts, spanLayouts, pruningLayouts, pruningAnchors };
  }, [points, spans, prunings, showPrunings, pointMap, proj, DRAW_W, H]);

  const counts = useMemo(
    () => ({
      IMPLANTAR: points.filter((p) => p.status === 'IMPLANTAR').length,
      EXISTENTE: points.filter((p) => p.status === 'EXISTENTE').length,
      RETIRAR: points.filter((p) => p.status === 'RETIRAR').length,
      TOTAL_SPAN_M: spans.reduce((acc, s) => acc + s.lengthM, 0),
    }),
    [points, spans],
  );

  // Render SVG (including embedded base64 satellite tiles or CAD roads) to PNG
  const renderCroquiToPng = useCallback(
    (notifyUser: boolean) => {
      if (!svgRef.current) return;
      const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
      clone
        .querySelectorAll('[data-havoc-ui-only="true"]')
        .forEach((el) => el.remove());
      const xml = new XMLSerializer().serializeToString(clone);
      const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const exportScale = 2;
        canvas.width = W * exportScale;
        canvas.height = H * exportScale;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const png = canvas.toDataURL('image/png');
          onSaveCroquiSnapshot(png);
          if (notifyUser) {
            setSnapshotStatus('Croqui georreferenciado salvo para PDF/DOCX!');
            setTimeout(() => setSnapshotStatus(''), 3000);
          }
        }
        URL.revokeObjectURL(url);
      };
      img.onerror = () => URL.revokeObjectURL(url);
      img.src = url;
    },
    [H, W, onSaveCroquiSnapshot],
  );

  // Silent auto-snapshot so PDF/DOCX export always carries the active background & prunings
  useEffect(() => {
    const timer = setTimeout(() => {
      renderCroquiToPng(false);
    }, 850);
    return () => clearTimeout(timer);
  }, [
    basemapMode,
    satOpacity,
    satTiles,
    cadData,
    points,
    spans,
    fences,
    prunings,
    showPrunings,
    clearances,
    showClearances,
    zoom,
    panUtm,
    renderCroquiToPng,
  ]);

  const openSpanEditor = (sp: NetworkSpan) => {
    const resolved = resolveSpanCables(sp);
    setEditingSpan(sp);
    setEditSpanStatus(sp.status);
    setEditSpanNet(sp.networkType);
    setEditSpanMt(resolved.mt || (sp.networkType === 'BT' ? 'Sem MT' : CEMIG_MT_CABLE_PRESETS[0]));
    setEditSpanBt(resolved.bt || (sp.networkType === 'MT' ? 'Sem BT' : CEMIG_BT_CABLE_PRESETS[0]));
  };

  const handleSaveSpanEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSpan) return;
    const updated: NetworkSpan = {
      ...editingSpan,
      status: editSpanStatus,
      networkType: editSpanNet,
      cableMt: editSpanNet === 'BT' || editSpanNet === 'IP' ? 'Sem MT' : editSpanMt.trim(),
      cableBt: editSpanNet === 'MT' ? 'Sem BT' : editSpanBt.trim(),
      cableType: buildCombinedCableType(editSpanNet, editSpanMt, editSpanBt),
    };
    await onUpdateSpan(updated);
    setEditingSpan(null);
  };

  const handlePoleClick = async (pt: SurveyPoint) => {
    if (tool === 'SELECT') {
      onSelectPoint(pt);
      return;
    }

    if (tool === 'ADD_SPAN') {
      if (!firstPoint) {
        setFirstPoint(pt);
        return;
      }
      if (firstPoint.id === pt.id) {
        setFirstPoint(null);
        return;
      }
      const len = Number(utmDistanceM(firstPoint, pt).toFixed(2));
      await onAddSpan({
        id: `span-${Date.now()}`,
        projectId: project.id,
        fromPointId: firstPoint.id,
        toPointId: pt.id,
        status: spanStatus,
        networkType: spanNet,
        cableMt: spanNet === 'BT' || spanNet === 'IP' ? 'Sem MT' : spanCableMt,
        cableBt: spanNet === 'MT' ? 'Sem BT' : spanCableBt,
        cableType: buildCombinedCableType(spanNet, spanCableMt, spanCableBt),
        lengthM: len,
        createdAt: new Date().toISOString(),
      });
      setFirstPoint(null);
      return;
    }

    if (tool === 'ADD_FENCE') {
      if (!firstPoint) {
        setFirstPoint(pt);
        return;
      }
      if (firstPoint.id === pt.id) {
        setFirstPoint(null);
        return;
      }
      const len = Number(utmDistanceM(firstPoint, pt).toFixed(2));
      await onAddFence?.({
        id: `fence-${Date.now()}`,
        projectId: project.id,
        fromPointId: firstPoint.id,
        toPointId: pt.id,
        fenceType: fenceTypeDraft,
        wireCount: fenceWiresDraft,
        status: fenceStatusDraft,
        lengthM: len,
        createdAt: new Date().toISOString(),
      });
      setFirstPoint(null);
      return;
    }

    if (tool === 'ADD_DIMENSION') {
      if (!firstPoint) {
        setFirstPoint(pt);
        return;
      }
      if (firstPoint.id === pt.id) {
        setFirstPoint(null);
        return;
      }
      const dist = utmDistanceM(firstPoint, pt);
      await onAddAnnotation({
        id: `ann-${Date.now()}`,
        projectId: project.id,
        type: 'DIMENSION',
        lat: firstPoint.easting,
        lng: firstPoint.northing,
        lat2: pt.easting,
        lng2: pt.northing,
        text: `${dist.toFixed(2)} m`,
        colorHex: '#F59E0B',
        createdAt: new Date().toISOString(),
      });
      setFirstPoint(null);
    }
  };

  const handleSvgBackgroundClick = async (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragRef.current?.moved) return;
    if (tool !== 'ADD_TEXT' || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * W;
    const svgY = ((e.clientY - rect.top) / rect.height) * H;
    const utm = proj.toUtm(svgX, svgY);
    const label = textInput.trim() || 'Rua / Referência';
    await onAddAnnotation({
      id: `ann-${Date.now()}`,
      projectId: project.id,
      type: 'TEXT',
      lat: utm.easting,
      lng: utm.northing,
      text: label,
      colorHex: sunlightMode && basemapMode !== 'SATELLITE' ? '#0F172A' : '#F8FAFC',
      createdAt: new Date().toISOString(),
    });
    setTextInput('');
    setTool('SELECT');
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (tool !== 'SELECT' && tool !== 'MANUAL_CROSSHAIR') return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startPanE: panUtm.dE,
      startPanN: panUtm.dN,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();

    if (poleDragRef.current?.active) {
      const dxPx = e.clientX - poleDragRef.current.startX;
      const dyPx = e.clientY - poleDragRef.current.startY;
      if (Math.hypot(dxPx, dyPx) > 3) {
        poleDragRef.current.moved = true;
      }
      const dxSvg = (dxPx / rect.width) * W;
      const dySvg = (dyPx / rect.height) * H;
      setDraggingPolePos({
        id: poleDragRef.current.pointId,
        easting: Number(
          (poleDragRef.current.origEasting + dxSvg / proj.scalePxPerM).toFixed(3),
        ),
        northing: Number(
          (poleDragRef.current.origNorthing - dySvg / proj.scalePxPerM).toFixed(3),
        ),
      });
      return;
    }

    if (pruningDragRef.current?.active) {
      const dxPx = e.clientX - pruningDragRef.current.startX;
      const dyPx = e.clientY - pruningDragRef.current.startY;
      if (Math.hypot(dxPx, dyPx) > 3) {
        pruningDragRef.current.moved = true;
      }
      const dxSvg = (dxPx / rect.width) * W;
      const dySvg = (dyPx / rect.height) * H;
      setDraggingPruningPos({
        id: pruningDragRef.current.pruningId,
        easting: Number(
          (pruningDragRef.current.origEasting + dxSvg / proj.scalePxPerM).toFixed(3),
        ),
        northing: Number(
          (pruningDragRef.current.origNorthing - dySvg / proj.scalePxPerM).toFixed(3),
        ),
      });
      return;
    }

    if (!dragRef.current?.active) return;
    const dxPx = e.clientX - dragRef.current.startX;
    const dyPx = e.clientY - dragRef.current.startY;
    if (Math.hypot(dxPx, dyPx) > 4) {
      dragRef.current.moved = true;
    }
    const dxSvg = (dxPx / rect.width) * W;
    const dySvg = (dyPx / rect.height) * H;
    setPanUtm({
      dE: dragRef.current.startPanE - dxSvg / proj.scalePxPerM,
      dN: dragRef.current.startPanN + dySvg / proj.scalePxPerM,
    });
  };

  const handlePointerUp = () => {
    if (poleDragRef.current?.active) {
      const activeDrag = poleDragRef.current;
      poleDragRef.current = null;
      if (activeDrag.moved && draggingPolePos && draggingPolePos.id === activeDrag.pointId) {
        const ll = utmToLatLng(
          draggingPolePos.easting,
          draggingPolePos.northing,
          project.utmZone,
          project.utmHemisphere,
        );
        const z = sampleElevation(dem, ll.lat, ll.lng);
        justDraggedPoleRef.current = true;
        setTimeout(() => {
          justDraggedPoleRef.current = false;
        }, 60);
        void onMovePoint?.(activeDrag.pointId, ll.lat, ll.lng, z ?? undefined);
      }
      setDraggingPolePos(null);
      return;
    }

    if (pruningDragRef.current?.active) {
      const activeDrag = pruningDragRef.current;
      pruningDragRef.current = null;
      if (
        activeDrag.moved &&
        draggingPruningPos &&
        draggingPruningPos.id === activeDrag.pruningId
      ) {
        const ll = utmToLatLng(
          draggingPruningPos.easting,
          draggingPruningPos.northing,
          project.utmZone,
          project.utmHemisphere,
        );
        const z = sampleElevation(dem, ll.lat, ll.lng);
        void onMovePruning?.(activeDrag.pruningId, ll.lat, ll.lng, z ?? undefined);
      }
      setDraggingPruningPos(null);
      return;
    }

    if (dragRef.current) {
      dragRef.current.active = false;
      setTimeout(() => {
        if (dragRef.current) dragRef.current.moved = false;
      }, 30);
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    setZoom((z) => Math.max(0.45, Math.min(12, Number((z * factor).toFixed(2)))));
  };

  const croquiCenterInfo = useMemo(() => {
    const utm = proj.toUtm(DRAW_W / 2, H / 2);
    const ll = utmToLatLng(
      utm.easting,
      utm.northing,
      project.utmZone,
      project.utmHemisphere,
    );
    const z = sampleElevation(dem, ll.lat, ll.lng);
    return {
      ...ll,
      easting: Number(utm.easting.toFixed(3)),
      northing: Number(utm.northing.toFixed(3)),
      elev: z,
    };
  }, [proj, DRAW_W, H, project.utmZone, project.utmHemisphere, dem]);

  const captureCroquiAt = (easting: number, northing: number) => {
    const ll = utmToLatLng(easting, northing, project.utmZone, project.utmHemisphere);
    const demZ = sampleElevation(dem, ll.lat, ll.lng);
    const elev = demZ !== null ? Number(demZ.toFixed(2)) : telemetry?.elevation ?? 0;
    const elevationSource: ElevationSource = demZ !== null ? 'MDE' : 'MANUAL';

    if (manualTarget === 'POLE') {
      onCapturePointAt?.(ll.lat, ll.lng, elev, {
        fixQuality: 'MANUAL_SATELITE',
        accuracyM: 0.3,
        elevationSource,
      });
    } else if (manualTarget === 'PRUNING') {
      onCapturePruningAt?.({
        lat: ll.lat,
        lng: ll.lng,
        easting: Number(easting.toFixed(3)),
        northing: Number(northing.toFixed(3)),
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
        elevation: elev,
        elevationSource,
        fixQuality: 'MANUAL_SATELITE',
        accuracyM: 0.3,
      });
    } else if (manualTarget === 'CLEARANCE') {
      setCroquiVertices((prev) => [
        ...prev,
        {
          easting: Number(easting.toFixed(3)),
          northing: Number(northing.toFixed(3)),
          elevation: elev,
        },
      ]);
    }
  };

  const handleSvgDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (tool !== 'MANUAL_CROSSHAIR' || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * W;
    const svgY = ((e.clientY - rect.top) / rect.height) * H;
    if (svgX > DRAW_W) return;
    const utm = proj.toUtm(svgX, svgY);
    captureCroquiAt(utm.easting, utm.northing);
  };

  const handleAutoConnectSequence = async () => {
    const sorted = [...points].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      const exists = spans.some(
        (s) =>
          (s.fromPointId === a.id && s.toPointId === b.id) ||
          (s.fromPointId === b.id && s.toPointId === a.id),
      );
      if (!exists) {
        const status: PoleStatus =
          a.status === 'IMPLANTAR' || b.status === 'IMPLANTAR'
            ? 'IMPLANTAR'
            : a.status;
        await onAddSpan({
          id: `span-${Date.now()}-${i}`,
          projectId: project.id,
          fromPointId: a.id,
          toPointId: b.id,
          status,
          networkType: spanNet,
          cableMt: spanNet === 'BT' || spanNet === 'IP' ? 'Sem MT' : spanCableMt,
          cableBt: spanNet === 'MT' ? 'Sem BT' : spanCableBt,
          cableType: buildCombinedCableType(spanNet, spanCableMt, spanCableBt),
          lengthM: Number(utmDistanceM(a, b).toFixed(2)),
          createdAt: new Date().toISOString(),
        });
      }
    }
  };

  const boardBg =
    basemapMode === 'SATELLITE'
      ? '#090D16'
      : sunlightMode
        ? '#F8FAFC'
        : '#0B1120';
  const gridStroke =
    basemapMode === 'SATELLITE'
      ? 'rgba(226, 232, 240, 0.25)'
      : sunlightMode
        ? '#CBD5E1'
        : '#1E293B';
  const textMain = sunlightMode ? '#0F172A' : '#F8FAFC';
  const labelBoxBg =
    basemapMode === 'SATELLITE'
      ? 'rgba(9, 13, 24, 0.86)'
      : sunlightMode
        ? 'rgba(248, 250, 252, 0.92)'
        : 'rgba(11, 17, 32, 0.9)';

  // Compute UTM coordinate grid lines aligned to real meters (every 25m or 50m)
  const gridStepM = proj.scalePxPerM > 3 ? 20 : proj.scalePxPerM > 1.2 ? 40 : 80;
  const gridEastings: number[] = [];
  const startE = Math.ceil(proj.visibleBounds.minE / gridStepM) * gridStepM;
  for (let e = startE; e <= proj.visibleBounds.maxE; e += gridStepM) {
    gridEastings.push(e);
  }
  const gridNorthings: number[] = [];
  const startN = Math.ceil(proj.visibleBounds.minN / gridStepM) * gridStepM;
  for (let n = startN; n <= proj.visibleBounds.maxN; n += gridStepM) {
    gridNorthings.push(n);
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Main Toolbar */}
      <div
        className={`shrink-0 border-b px-2 sm:px-3 py-1.5 flex flex-nowrap sm:flex-wrap items-center justify-between gap-2 overflow-x-auto ${
          sunlightMode
            ? 'bg-white border-slate-300 text-slate-900'
            : 'bg-slate-900 border-slate-800 text-slate-100'
        }`}
      >
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 shrink-0">
          {(
            [
              ['SELECT', MousePointer, 'Mover / Selecionar'],
              ['MANUAL_CROSSHAIR', Crosshair, 'Mira Satélite'],
              ['ADD_SPAN', Link2, 'Desenhar Vão'],
              ['ADD_FENCE', Minus, 'Cerca FAF/FAL'],
              ['ADD_DIMENSION', Ruler, 'Cotar'],
              ['ADD_TEXT', Type, 'Texto'],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTool(id);
                setFirstPoint(null);
                if (id === 'MANUAL_CROSSHAIR') {
                  if (basemapMode === 'PURE_GRID') setBasemapMode('SATELLITE');
                  setZoom((z) => Math.max(z, 2.5));
                }
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 border ${
                tool === id
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'border-slate-700 opacity-80'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          ))}

          <button
            type="button"
            onClick={handleAutoConnectSequence}
            className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-sky-500/40 text-sky-400 flex items-center gap-1"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Auto-Ligar Rede
          </button>

          {onQuickVoiceCapture && (
            <button
              type="button"
              onClick={onQuickVoiceCapture}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-purple-600/20 border border-purple-500/50 text-purple-300 flex items-center gap-1"
              title="Captura Rápida por Voz (Poste / Vão / Cerca)"
            >
              <Mic className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Voz</span>
            </button>
          )}

          {onOpenClearance && (
            <button
              type="button"
              onClick={onOpenClearance}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-orange-500/40 text-orange-400 flex items-center gap-1"
              title="Abrir Levantamento de Afastamento Predial (CEMIG Situações 01-10)"
            >
              <Building2 className="w-3.5 h-3.5" />
              Afastamento
            </button>
          )}
        </div>

        {/* Zoom & Snapshot */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.45, Number((z * 0.82).toFixed(2))))}
            className="p-1.5 rounded-lg border border-slate-700"
            title="Diminuir zoom"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(12, Number((z * 1.22).toFixed(2))))}
            className="p-1.5 rounded-lg border border-slate-700"
            title="Aumentar zoom (Overzoom até 1200%)"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPanUtm({ dE: 0, dN: 0 });
            }}
            className="p-1.5 rounded-lg border border-slate-700"
            title="Ajustar enquadramento"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => renderCroquiToPng(true)}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 text-xs font-bold flex items-center gap-1"
          >
            <Camera className="w-3.5 h-3.5" />
            Capturar p/ Relatório
          </button>
        </div>
      </div>

      {/* Georeferenced Basemap Selector Bar */}
      <div
        className={`shrink-0 border-b px-2 sm:px-3 py-1 flex flex-nowrap sm:flex-wrap items-center justify-between gap-2 text-xs overflow-x-auto whitespace-nowrap ${
          sunlightMode
            ? 'bg-slate-100 border-slate-300 text-slate-900'
            : 'bg-slate-950/90 border-slate-800 text-slate-200'
        }`}
      >
        <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 shrink-0">
          <span className="text-[10px] font-black uppercase tracking-wider opacity-65 mr-1">
            Fundo Georreferenciado:
          </span>
          {(
            [
              ['SATELLITE', Satellite, 'Satélite Real'],
              ['STREETS_CAD', MapIcon, 'Ruas e Quadras (CAD)'],
              ['PURE_GRID', Grid, 'Grade Técnica Pura'],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setBasemapMode(id);
                onUpdateProjectCroquiSettings?.({ basemapMode: id });
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 border transition ${
                basemapMode === id
                  ? 'bg-sky-500 text-slate-950 border-sky-400'
                  : 'border-slate-700 opacity-75 hover:opacity-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-nowrap sm:flex-wrap items-center gap-3 shrink-0">
          {basemapMode === 'SATELLITE' && (
            <div className="flex items-center gap-2 text-[11px]">
              {onUpdateSatelliteProvider && (
                <div className="flex items-center gap-1">
                  {(Object.keys(SATELLITE_PROVIDERS) as SatelliteProvider[]).map(
                    (provId) => (
                      <button
                        key={provId}
                        type="button"
                        onClick={() => onUpdateSatelliteProvider(provId)}
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                          satelliteProvider === provId
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : 'border-slate-700 opacity-75 hover:opacity-100'
                        }`}
                        title={SATELLITE_PROVIDERS[provId].label}
                      >
                        {SATELLITE_PROVIDERS[provId].shortLabel}
                      </button>
                    ),
                  )}
                </div>
              )}
              <label className="flex items-center gap-1.5">
                <span className="opacity-75">
                  Opac: <b>{Math.round(satOpacity * 100)}%</b>
                </span>
                <input
                  type="range"
                  min={30}
                  max={100}
                  value={Math.round(satOpacity * 100)}
                  onChange={(e) => {
                    const nextOp = Number(e.target.value) / 100;
                    setSatOpacity(nextOp);
                    onUpdateProjectCroquiSettings?.({ satOpacity: nextOp });
                  }}
                  className="w-20 accent-amber-500"
                />
                {satLoading && (
                  <span className="text-amber-400 animate-pulse">Tiles...</span>
                )}
              </label>
            </div>
          )}

          {basemapMode === 'STREETS_CAD' && (
            <div className="flex items-center gap-2 text-[11px]">
              <span className="opacity-75">
                {cadLoading
                  ? 'Consultando OSM Overpass...'
                  : cadData
                    ? `${cadData.roads.length} vias • ${cadData.buildings.length} quadras (${cadData.source === 'OVERPASS' ? 'OSM Real' : 'Base Offline'})`
                    : 'Aguardando vias'}
              </span>
              <button
                type="button"
                onClick={loadCadBasemap}
                disabled={cadLoading}
                className="p-1 rounded border border-slate-700 hover:border-sky-400"
                title="Recarregar vias da área"
              >
                <RefreshCw
                  className={`w-3 h-3 ${cadLoading ? 'animate-spin' : ''}`}
                />
              </button>
            </div>
          )}

          <label className="text-[11px] flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={showPrunings}
              onChange={(e) => {
                setShowPrunings(e.target.checked);
                onUpdateProjectCroquiSettings?.({ showPrunings: e.target.checked });
              }}
              className="accent-emerald-500"
            />
            Exibir Podas ({prunings.length})
          </label>

          <label className="text-[11px] flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={showClearances}
              onChange={(e) => {
                setShowClearances(e.target.checked);
                onUpdateProjectCroquiSettings?.({
                  showClearances: e.target.checked,
                });
              }}
              className="accent-orange-500"
            />
            Exibir Afastamentos ({clearances.length})
          </label>

          <label className="text-[11px] flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={showGrid}
              onChange={(e) => {
                setShowGrid(e.target.checked);
                onUpdateProjectCroquiSettings?.({ showGrid: e.target.checked });
              }}
              className="accent-amber-500"
            />
            Malha UTM
          </label>
        </div>
      </div>

      {/* Contextual sub-bar for span / fence / text / crosshair */}
      {(tool === 'ADD_SPAN' ||
        tool === 'ADD_FENCE' ||
        tool === 'ADD_DIMENSION' ||
        tool === 'ADD_TEXT' ||
        tool === 'MANUAL_CROSSHAIR') && (
        <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 flex flex-wrap items-center gap-2 text-xs">
          {tool === 'ADD_SPAN' && (
            <>
              <span className="font-bold text-amber-400">
                {firstPoint
                  ? `Origem: ${firstPoint.code} → Clique no poste destino`
                  : 'Clique no 1º poste do vão'}
              </span>
              <select
                value={spanStatus}
                onChange={(e) => setSpanStatus(e.target.value as PoleStatus)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
              >
                <option value="IMPLANTAR">Vermelho (Implantar)</option>
                <option value="EXISTENTE">Azul (Existente)</option>
                <option value="RETIRAR">Verde (Retirar)</option>
              </select>
              <select
                value={spanNet}
                onChange={(e) => setSpanNet(e.target.value as NetworkType)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
              >
                <option value="MT_BT">MT + BT</option>
                <option value="MT">Somente MT</option>
                <option value="BT">Somente BT</option>
                <option value="IP">IP Exclusiva</option>
              </select>
              {spanNet !== 'BT' && spanNet !== 'IP' && (
                <select
                  value={spanCableMt}
                  onChange={(e) => setSpanCableMt(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
                  title="Cabo MT"
                >
                  {CEMIG_MT_CABLE_PRESETS.map((c) => (
                    <option key={c} value={c}>
                      MT: {c}
                    </option>
                  ))}
                </select>
              )}
              {spanNet !== 'MT' && (
                <select
                  value={spanCableBt}
                  onChange={(e) => setSpanCableBt(e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
                  title="Cabo BT"
                >
                  {CEMIG_BT_CABLE_PRESETS.map((c) => (
                    <option key={c} value={c}>
                      BT: {c}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
          {tool === 'ADD_FENCE' && (
            <>
              <span className="font-bold text-amber-400">
                {firstPoint
                  ? `Cerca de ${firstPoint.code} → Clique no 2º ponto`
                  : 'Clique em dois pontos para lançar Cerca (FAF / FAL)'}
              </span>
              <select
                value={fenceTypeDraft}
                onChange={(e) => setFenceTypeDraft(e.target.value as FenceType)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
              >
                <option value="FAF">FAF (Arame Farpado — X central)</option>
                <option value="FAL">FAL (Arame Liso — bolinhas)</option>
              </select>
              <select
                value={fenceWiresDraft}
                onChange={(e) => setFenceWiresDraft(Number(e.target.value))}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono"
                title="Quantidade de fios"
              >
                {[3, 4, 5, 6, 8, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} fios ({formatFenceLabel(fenceTypeDraft, n)})
                  </option>
                ))}
              </select>
              <select
                value={fenceStatusDraft}
                onChange={(e) => setFenceStatusDraft(e.target.value as PoleStatus)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
              >
                <option value="EXISTENTE">Azul (Existente)</option>
                <option value="IMPLANTAR">Vermelho (Implantar)</option>
                <option value="RETIRAR">Verde (Retirar)</option>
              </select>
            </>
          )}
          {tool === 'ADD_DIMENSION' && (
            <span className="font-bold text-amber-400">
              {firstPoint
                ? `Início: ${firstPoint.code} → Clique no 2º poste para cotar`
                : 'Clique em dois postes para inserir linha de cota'}
            </span>
          )}
          {tool === 'ADD_TEXT' && (
            <>
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Digite o texto (ex: RUA BAHIA) e clique no croqui..."
                className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-xs flex-1 max-w-sm"
              />
              <span className="opacity-75">Clique na prancha para posicionar</span>
            </>
          )}
          {tool === 'MANUAL_CROSSHAIR' && (
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono text-[11px] flex flex-wrap items-center gap-2">
                <span className="text-amber-400 font-black">
                  Mira SIRGAS 2000 {project.utmZone}
                  {project.utmHemisphere}: E {croquiCenterInfo.easting.toFixed(2)}m | N{' '}
                  {croquiCenterInfo.northing.toFixed(2)}m
                </span>
                <span className="opacity-80">
                  Lat {croquiCenterInfo.lat.toFixed(6)}° | Lng{' '}
                  {croquiCenterInfo.lng.toFixed(6)}°
                </span>
                <span className="text-emerald-400 font-bold">
                  Z:{' '}
                  {croquiCenterInfo.elev !== null
                    ? `${croquiCenterInfo.elev.toFixed(2)}m`
                    : `${(telemetry?.elevation ?? 0).toFixed(2)}m`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['POLE', MapIcon, 'Poste'],
                    ['PRUNING', Trees, 'Poda'],
                    ['CLEARANCE', Building2, 'Afastamento'],
                  ] as const
                ).map(([k, Icon, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setManualTarget(k)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 border ${
                      manualTarget === k
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'border-slate-700 opacity-80'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    {lbl}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() =>
                    captureCroquiAt(
                      croquiCenterInfo.easting,
                      croquiCenterInfo.northing,
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-black text-[11px] flex items-center gap-1"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {manualTarget === 'CLEARANCE'
                    ? `Marcar Vértice (${croquiVertices.length})`
                    : 'Fixar na Mira'}
                </button>

                {manualTarget === 'CLEARANCE' && croquiVertices.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const seed =
                          buildClearanceSeedFromVertices(croquiVertices);
                        if (!seed) return;
                        onCaptureClearanceVertices?.(seed);
                        setCroquiVertices([]);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-orange-500 text-slate-950 font-black text-[11px] flex items-center gap-1"
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      Enviar p/ Afastamento ({croquiVertices.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setCroquiVertices([])}
                      className="px-2 py-1 rounded-lg border border-slate-600 text-[11px] font-bold flex items-center gap-1"
                    >
                      <Undo2 className="w-3 h-3" />
                      Limpar
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {snapshotStatus && (
        <div className="px-3 py-1 bg-emerald-600 text-white text-xs font-bold text-center">
          {snapshotStatus}
        </div>
      )}

      {/* Interactive Georeferenced SVG Croqui Sheet */}
      <div className="flex-1 overflow-hidden p-2 flex items-center justify-center bg-slate-950">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          onClick={handleSvgBackgroundClick}
          onDoubleClick={handleSvgDoubleClick}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onWheel={handleWheel}
          className={`w-full h-full max-w-[1160px] rounded-xl border border-slate-700 shadow-2xl select-none touch-none ${
            tool === 'SELECT' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
          }`}
          style={{ background: boardBg }}
        >
          <defs>
            <clipPath id="croqui-draw-area">
              <rect x={0} y={0} width={DRAW_W} height={H} />
            </clipPath>
          </defs>

          <g clipPath="url(#croqui-draw-area)">
            {/* MODE 1: SATELLITE IMAGERY (1:1 Web Mercator Aligned) */}
            {basemapMode === 'SATELLITE' &&
              satTiles.map((tile) => {
                const nw = proj.mercToSvg(tile.nwMx, tile.nwMy);
                const se = proj.mercToSvg(tile.seMx, tile.seMy);
                const tw = Math.max(1, se.x - nw.x);
                const th = Math.max(1, se.y - nw.y);
                return (
                  <image
                    key={`${satelliteProvider}-${tile.z}-${tile.x}-${tile.y}`}
                    href={tile.dataUrl}
                    x={nw.x}
                    y={nw.y}
                    width={tw + 0.6}
                    height={th + 0.6}
                    opacity={satOpacity}
                    preserveAspectRatio="none"
                  />
                );
              })}

            {/* MODE 2: VECTORIZED CAD STREETS & BLOCKS */}
            {basemapMode === 'STREETS_CAD' && cadData && (
              <g>
                {/* Buildings / Blocks */}
                {cadData.buildings.map((bld) => {
                  const ptsStr = bld.points
                    .map((p) => {
                      const s = proj.toSvg(p.easting, p.northing);
                      return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <polygon
                      key={bld.id}
                      points={ptsStr}
                      fill={
                        sunlightMode
                          ? 'rgba(148, 163, 184, 0.22)'
                          : 'rgba(148, 163, 184, 0.12)'
                      }
                      stroke={sunlightMode ? '#94A3B8' : '#475569'}
                      strokeWidth={1}
                    />
                  );
                })}

                {/* Road casings (curbs) + inner roadway + dashed centerline */}
                {cadData.roads.map((road) => {
                  const d = road.points
                    .map((p, idx) => {
                      const s = proj.toSvg(p.easting, p.northing);
                      return `${idx === 0 ? 'M' : 'L'}${s.x.toFixed(1)},${s.y.toFixed(1)}`;
                    })
                    .join(' ');
                  const pxWidth = Math.max(4, road.widthM * proj.scalePxPerM);
                  return (
                    <g key={road.id}>
                      <path
                        d={d}
                        fill="none"
                        stroke={sunlightMode ? '#94A3B8' : '#64748B'}
                        strokeWidth={pxWidth + 2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke={sunlightMode ? '#E2E8F0' : '#1E293B'}
                        strokeWidth={pxWidth}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={d}
                        fill="none"
                        stroke={sunlightMode ? '#CBD5E1' : '#475569'}
                        strokeWidth={0.8}
                        strokeDasharray="6 6"
                      />
                    </g>
                  );
                })}

                {/* Street Names */}
                {cadData.roads.map((road) => {
                  if (!road.name || road.points.length < 2) return null;
                  const midIdx = Math.floor(road.points.length / 2);
                  const a = road.points[Math.max(0, midIdx - 1)];
                  const b = road.points[Math.min(road.points.length - 1, midIdx)];
                  const p1 = proj.toSvg(a.easting, a.northing);
                  const p2 = proj.toSvg(b.easting, b.northing);
                  const mx = (p1.x + p2.x) / 2;
                  const my = (p1.y + p2.y) / 2;
                  if (mx < 10 || mx > DRAW_W - 10 || my < 10 || my > H - 10) {
                    return null;
                  }
                  const rawDeg =
                    (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
                  const deg =
                    rawDeg > 90 || rawDeg < -90 ? rawDeg + 180 : rawDeg;
                  return (
                    <text
                      key={`${road.id}-lbl`}
                      x={mx}
                      y={my - 2}
                      textAnchor="middle"
                      transform={`rotate(${deg} ${mx} ${my})`}
                      fontSize={9.5}
                      fontWeight="700"
                      fill={sunlightMode ? '#475569' : '#94A3B8'}
                      letterSpacing={0.6}
                    >
                      {road.name.toUpperCase().slice(0, 32)}
                    </text>
                  );
                })}
              </g>
            )}

            {/* Georeferenced SIRGAS 2000 UTM Grid */}
            {showGrid && (
              <g>
                {gridEastings.map((e) => {
                  const s = proj.toSvg(e, proj.cy);
                  return (
                    <g key={`ge-${e}`}>
                      <line
                        x1={s.x}
                        y1={0}
                        x2={s.x}
                        y2={H}
                        stroke={gridStroke}
                        strokeWidth={0.7}
                        strokeDasharray="4 4"
                      />
                      <text
                        x={s.x + 2}
                        y={11}
                        fontSize={8}
                        fontFamily="monospace"
                        fill={
                          basemapMode === 'SATELLITE'
                            ? '#CBD5E1'
                            : sunlightMode
                              ? '#64748B'
                              : '#64748B'
                        }
                      >
                        {e.toFixed(0)}E
                      </text>
                    </g>
                  );
                })}
                {gridNorthings.map((n) => {
                  const s = proj.toSvg(proj.cx, n);
                  return (
                    <g key={`gn-${n}`}>
                      <line
                        x1={0}
                        y1={s.y}
                        x2={DRAW_W}
                        y2={s.y}
                        stroke={gridStroke}
                        strokeWidth={0.7}
                        strokeDasharray="4 4"
                      />
                      <text
                        x={4}
                        y={s.y - 2}
                        fontSize={8}
                        fontFamily="monospace"
                        fill={
                          basemapMode === 'SATELLITE'
                            ? '#CBD5E1'
                            : sunlightMode
                              ? '#64748B'
                              : '#64748B'
                        }
                      >
                        {n.toFixed(0)}N
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* Network Spans + Anti-Overlap Cable Labels (Clickable to Edit) */}
            {spans.map((sp) => {
              const a = pointMap.get(sp.fromPointId);
              const b = pointMap.get(sp.toPointId);
              if (!a || !b) return null;
              const effA =
                draggingPolePos?.id === a.id
                  ? { easting: draggingPolePos.easting, northing: draggingPolePos.northing }
                  : a;
              const effB =
                draggingPolePos?.id === b.id
                  ? { easting: draggingPolePos.easting, northing: draggingPolePos.northing }
                  : b;
              const p1 = proj.toSvg(effA.easting, effA.northing);
              const p2 = proj.toSvg(effB.easting, effB.northing);
              const color =
                sp.status === 'IMPLANTAR'
                  ? CAD_COLORS.RED
                  : sp.status === 'RETIRAR'
                    ? CAD_COLORS.GREEN
                    : CAD_COLORS.BLUE;
              const layout = labelLayouts.spanLayouts.get(sp.id);
              const isMovingSpan =
                draggingPolePos?.id === a.id || draggingPolePos?.id === b.id;
              const lx = isMovingSpan
                ? (p1.x + p2.x) / 2
                : layout?.x ?? (p1.x + p2.x) / 2;
              const ly = isMovingSpan
                ? (p1.y + p2.y) / 2
                : layout?.y ?? (p1.y + p2.y) / 2;
              const angle = layout?.angleDeg ?? 0;
              const liveLengthM = isMovingSpan
                ? Number(utmDistanceM(effA, effB).toFixed(2))
                : sp.lengthM;
              const labelText = formatSpanCroquiLabel({
                ...sp,
                lengthM: liveLengthM,
              });
              const boxW = Math.max(76, Math.min(230, labelText.length * 4.9 + 12));
              const isEditingThis = editingSpan?.id === sp.id;

              return (
                <g
                  key={sp.id}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    openSpanEditor(sp);
                  }}
                  className="cursor-pointer"
                >
                  {/* Halo stroke for high visibility over satellite */}
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={isEditingThis ? '#F59E0B' : '#090D16'}
                    strokeWidth={isEditingThis ? 7 : 5.5}
                    opacity={isEditingThis ? 0.9 : basemapMode === 'SATELLITE' ? 0.55 : 0}
                  />
                  {/* Invisible wide hit target for easy touch selection */}
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="transparent"
                    strokeWidth={14}
                  />
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={color}
                    strokeWidth={3.5}
                    strokeDasharray={sp.status === 'RETIRAR' ? '7 5' : undefined}
                  />
                  <g transform={`translate(${lx},${ly}) rotate(${angle})`}>
                    <rect
                      x={-boxW / 2}
                      y={-8}
                      width={boxW}
                      height={14}
                      rx={3}
                      fill={labelBoxBg}
                      stroke={isEditingThis ? '#F59E0B' : color}
                      strokeWidth={isEditingThis ? 1.4 : 0.7}
                    />
                    <text
                      x={0}
                      y={2}
                      textAnchor="middle"
                      fontSize={8.2}
                      fontWeight="bold"
                      fill={color}
                    >
                      {labelText}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* CEMIG Fences (FAF / FAL) between surveyed points */}
            {fences.map((fn) => {
              const a = pointMap.get(fn.fromPointId);
              const b = pointMap.get(fn.toPointId);
              if (!a || !b) return null;
              const effA =
                draggingPolePos?.id === a.id
                  ? { easting: draggingPolePos.easting, northing: draggingPolePos.northing }
                  : a;
              const effB =
                draggingPolePos?.id === b.id
                  ? { easting: draggingPolePos.easting, northing: draggingPolePos.northing }
                  : b;
              const p1 = proj.toSvg(effA.easting, effA.northing);
              const p2 = proj.toSvg(effB.easting, effB.northing);
              return (
                <FenceSegmentSvg
                  key={fn.id}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  fenceType={fn.fenceType}
                  wireCount={fn.wireCount}
                  status={fn.status}
                  labelBoxBg={labelBoxBg}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setEditingFence(fn);
                  }}
                />
              );
            })}

            {/* Croqui Annotations */}
            {annotations.map((ann) => {
              if (
                ann.type === 'DIMENSION' &&
                ann.lat2 !== undefined &&
                ann.lng2 !== undefined
              ) {
                const p1 = proj.toSvg(ann.lat, ann.lng);
                const p2 = proj.toSvg(ann.lat2, ann.lng2);
                const mx = (p1.x + p2.x) / 2;
                const my = (p1.y + p2.y) / 2;
                return (
                  <g key={ann.id}>
                    <line
                      x1={p1.x}
                      y1={p1.y - 14}
                      x2={p2.x}
                      y2={p2.y - 14}
                      stroke="#F59E0B"
                      strokeWidth={1.6}
                      strokeDasharray="3 2"
                    />
                    <rect
                      x={mx - 28}
                      y={my - 28}
                      width={56}
                      height={13}
                      rx={3}
                      fill={labelBoxBg}
                    />
                    <text
                      x={mx}
                      y={my - 18}
                      textAnchor="middle"
                      fontSize={9.5}
                      fontWeight="bold"
                      fill="#F59E0B"
                    >
                      ⟷ {ann.text}
                    </text>
                  </g>
                );
              }
              const pos = proj.toSvg(ann.lat, ann.lng);
              return (
                <text
                  key={ann.id}
                  x={pos.x}
                  y={pos.y}
                  fontSize={12}
                  fontWeight="bold"
                  fill={ann.colorHex}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    if (onUpdateAnnotation) setEditingAnnotation(ann);
                  }}
                  className={onUpdateAnnotation ? 'cursor-pointer' : undefined}
                >
                  {ann.text}
                </text>
              );
            })}

            {/* Poles with Exact Office Vector Symbology + Anti-Overlap Labels */}
            {points.map((pt) => {
              const isDraggingThis = draggingPolePos?.id === pt.id;
              const effE = isDraggingThis ? draggingPolePos.easting : pt.easting;
              const effN = isDraggingThis ? draggingPolePos.northing : pt.northing;
              const { x, y } = proj.toSvg(effE, effN);
              const symKind = resolvePoleSymbolKind(pt.status, pt.poleType);
              const color = resolvePoleSymbolColor(symKind);
              const isSelected = firstPoint?.id === pt.id;
              const layout = labelLayouts.poleLayouts.get(pt.id);
              const lx = layout?.dx ?? 13;
              const ly = layout?.dy ?? -12;

              return (
                <g
                  key={pt.id}
                  transform={`translate(${x},${y})`}
                  onPointerDown={(ev) => {
                    if (tool !== 'SELECT' || !onMovePoint) return;
                    ev.stopPropagation();
                    poleDragRef.current = {
                      active: true,
                      pointId: pt.id,
                      startX: ev.clientX,
                      startY: ev.clientY,
                      origEasting: pt.easting,
                      origNorthing: pt.northing,
                      moved: false,
                    };
                  }}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    if (justDraggedPoleRef.current) return;
                    handlePoleClick(pt);
                  }}
                  className={tool === 'SELECT' && onMovePoint ? 'cursor-move' : 'cursor-pointer'}
                >
                  {(isSelected || isDraggingThis) && (
                    <circle
                      r={16}
                      fill="none"
                      stroke={isDraggingThis ? '#FACC15' : '#F59E0B'}
                      strokeWidth={2.5}
                      strokeDasharray={isDraggingThis ? '3 2' : undefined}
                    />
                  )}

                  {/* Leader line if label was offset away to avoid collision */}
                  {layout?.needsLeader && (
                    <line
                      x1={0}
                      y1={0}
                      x2={lx + 10}
                      y2={ly + 12}
                      stroke={color}
                      strokeWidth={1}
                      strokeDasharray="2 2"
                      opacity={0.85}
                    />
                  )}

                  {/* Luminaire Arm Indicator (ND 4.5) */}
                  {pt.luminaireType && (
                    <g>
                      <line
                        x1={0}
                        y1={0}
                        x2={14}
                        y2={-12}
                        stroke={color}
                        strokeWidth={1.8}
                      />
                      <circle cx={15} cy={-13} r={2.8} fill="#FACC15" />
                    </g>
                  )}

                  {/* Exact Vector Pole Symbol (Madeira / DT / Circular / Remover / Novo) */}
                  <CroquiSymbol kind={symKind} />

                  {/* Estai Vector Block (Âncora/Solo vs Subsolo/Passeio) */}
                  {(() => {
                    const gwType = resolvePointGuyWireType(pt);
                    if (!gwType) return null;
                    return (
                      <g transform="translate(0, 0)">
                        <GuyWireSymbol
                          type={gwType}
                          color={resolveCadStatusColor(pt.status)}
                          angleDeg={pt.guyWireAzimuthDeg ?? 45}
                          scale={0.85}
                        />
                      </g>
                    );
                  })()}

                  {/* Transformer Vector Block (▼ + kVA + Para-raios) */}
                  {pt.transformerKva && (
                    <g transform="translate(-14, 10)">
                      <TransformerSymbol
                        kva={pt.transformerKva}
                        color={resolveCadStatusColor(pt.status)}
                        hasSurgeArrester={pt.hasSurgeArrester !== false}
                        scale={0.88}
                      />
                    </g>
                  )}

                  {/* Switch Vector Block (Chave Faca / Fusível / Câmara de Extinção + '+') */}
                  {pt.switchType && (
                    <g transform="translate(9, -12)">
                      <SwitchSymbol
                        type={pt.switchType}
                        color={resolveCadStatusColor(pt.status)}
                        scale={0.82}
                      />
                    </g>
                  )}

                  {/* Offset Callout Box */}
                  <g transform={`translate(${lx},${ly})`}>
                    <rect
                      x={0}
                      y={0}
                      width={82}
                      height={25}
                      rx={4}
                      fill={labelBoxBg}
                      stroke={color}
                      strokeWidth={0.8}
                    />
                    <text
                      x={4}
                      y={11}
                      fontSize={10}
                      fontWeight="800"
                      fill={color}
                    >
                      {pt.code}
                    </text>
                    <text
                      x={4}
                      y={21}
                      fontSize={8.2}
                      fill={basemapMode === 'SATELLITE' ? '#E2E8F0' : textMain}
                    >
                      {pt.poleHeightM ?? '-'}/{pt.poleLoadDaN ?? '-'}{' '}
                      {pt.structureMt ?? ''}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Prunings / Vegetation Interference (SIRGAS 2000 UTM — Draggable with Mouse) */}
            {showPrunings &&
              prunings.map((pd) => {
                const isDraggingPd = draggingPruningPos?.id === pd.id;
                const effE = isDraggingPd ? draggingPruningPos.easting : pd.easting;
                const effN = isDraggingPd ? draggingPruningPos.northing : pd.northing;
                const { x, y } = proj.toSvg(effE, effN);
                const isSuppression = pd.pruningType === 'SUPRESSAO';
                const isHeavy = pd.pruningType === 'PESADA';
                const treeColor = CAD_COLORS.GREEN;

                const anchor = labelLayouts.pruningAnchors.get(pd.id);
                const layout = labelLayouts.pruningLayouts.get(pd.id);
                const lx = layout?.dx ?? 13;
                const ly = layout?.dy ?? -12;

                const shortSpecies = pd.species.split('(')[0].trim().slice(0, 14);
                const actionLabel = isSuppression
                  ? 'Supressão'
                  : isHeavy
                    ? 'Poda Pesada'
                    : 'Poda Leve';

                return (
                  <g
                    key={pd.id}
                    onPointerDown={(ev) => {
                      if (tool !== 'SELECT' || !onMovePruning) return;
                      ev.stopPropagation();
                      pruningDragRef.current = {
                        active: true,
                        pruningId: pd.id,
                        startX: ev.clientX,
                        startY: ev.clientY,
                        origEasting: pd.easting,
                        origNorthing: pd.northing,
                        moved: false,
                      };
                    }}
                    className={tool === 'SELECT' && onMovePruning ? 'cursor-move' : undefined}
                  >
                    {/* Thin dotted line connecting tree to nearest affected span or pole */}
                    {anchor && (
                      <g>
                        <line
                          x1={x}
                          y1={y}
                          x2={anchor.targetX}
                          y2={anchor.targetY}
                          stroke={treeColor}
                          strokeWidth={1.2}
                          strokeDasharray="2.5 2.5"
                          opacity={0.9}
                        />
                        <circle
                          cx={anchor.targetX}
                          cy={anchor.targetY}
                          r={2.5}
                          fill={treeColor}
                        />
                      </g>
                    )}

                    {/* Leader line when label offset */}
                    {layout?.needsLeader && (
                      <line
                        x1={x}
                        y1={y}
                        x2={x + lx + 8}
                        y2={y + ly + 11}
                        stroke={treeColor}
                        strokeWidth={1}
                        strokeDasharray="2 2"
                      />
                    )}

                    {/* Detailed Top-Down Organic Tree Canopy Vector Block (#00FF00) */}
                    <g transform={`translate(${x},${y})`}>
                      <CroquiSymbol kind="ARVORE" />
                    </g>

                    {/* Compact Anti-Overlap Label */}
                    <g transform={`translate(${x + lx},${y + ly})`}>
                      <rect
                        x={0}
                        y={0}
                        width={122}
                        height={21}
                        rx={4}
                        fill={labelBoxBg}
                        stroke={treeColor}
                        strokeWidth={0.8}
                      />
                      <text
                        x={4}
                        y={9.5}
                        fontSize={8.5}
                        fontWeight="800"
                        fill={treeColor}
                      >
                        {pd.code} | {shortSpecies}
                      </text>
                      <text
                        x={4}
                        y={18.5}
                        fontSize={7.8}
                        fill={basemapMode === 'SATELLITE' ? '#E2E8F0' : textMain}
                      >
                        {actionLabel} • MT {pd.distanceMtM}m
                      </text>
                    </g>
                  </g>
                );
              })}

            {/* Building Clearance Footprints (Afastamento Predial CEMIG) */}
            {showClearances &&
              clearanceFootprints.map(({ record, footprint }) => {
                const bPts = footprint.buildingPoly
                  .map((c) => {
                    const s = proj.toSvg(c.easting, c.northing);
                    return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
                  })
                  .join(' ');
                const avPts = footprint.avancoPoly
                  ? footprint.avancoPoly
                      .map((c) => {
                        const s = proj.toSvg(c.easting, c.northing);
                        return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
                      })
                      .join(' ')
                  : null;
                const lblSvg = proj.toSvg(
                  footprint.labelAnchor.easting,
                  footprint.labelAnchor.northing,
                );
                const strokeCol = footprint.unsafe ? '#EF4444' : '#F59E0B';
                const fillCol = footprint.unsafe
                  ? 'rgba(239,68,68,0.16)'
                  : 'rgba(245,158,11,0.14)';
                return (
                  <g
                    key={record.id}
                    className={onOpenClearance ? 'cursor-pointer' : undefined}
                    onClick={onOpenClearance}
                  >
                    <polygon
                      points={bPts}
                      fill={fillCol}
                      stroke={strokeCol}
                      strokeWidth={1.6}
                      strokeDasharray="5 3"
                    />
                    {avPts && (
                      <polygon
                        points={avPts}
                        fill="rgba(249,115,22,0.22)"
                        stroke="#F97316"
                        strokeWidth={1.4}
                        strokeDasharray="3 2"
                      />
                    )}
                    <g transform={`translate(${lblSvg.x.toFixed(1)}, ${lblSvg.y.toFixed(1)})`}>
                      <rect
                        x={-88}
                        y={-10}
                        width={176}
                        height={18}
                        rx={4}
                        fill={labelBoxBg}
                        stroke={strokeCol}
                        strokeWidth={0.9}
                      />
                      <text
                        x={0}
                        y={2}
                        textAnchor="middle"
                        fontSize={8}
                        fontWeight="800"
                        fill={strokeCol}
                      >
                        {footprint.summaryText}
                      </text>
                    </g>
                  </g>
                );
              })}

            {/* UI-Only Draft Clearance Vertices & Precision Center Crosshair */}
            {croquiVertices.length > 0 && (
              <g data-havoc-ui-only="true">
                {croquiVertices.length >= 2 && (
                  <polygon
                    points={croquiVertices
                      .map((v) => {
                        const s = proj.toSvg(v.easting, v.northing);
                        return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
                      })
                      .join(' ')}
                    fill="rgba(249,115,22,0.18)"
                    stroke="#F97316"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                  />
                )}
                {croquiVertices.map((v, idx) => {
                  const s = proj.toSvg(v.easting, v.northing);
                  return (
                    <g key={`cv-${idx}`} transform={`translate(${s.x}, ${s.y})`}>
                      <circle r={4.5} fill="#F97316" stroke="#FFF" strokeWidth={1.2} />
                      <text
                        x={6}
                        y={-4}
                        fontSize={8}
                        fontWeight="bold"
                        fill="#F97316"
                      >
                        V{idx + 1}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {tool === 'MANUAL_CROSSHAIR' && (
              <g
                data-havoc-ui-only="true"
                transform={`translate(${DRAW_W / 2}, ${H / 2})`}
                pointerEvents="none"
              >
                <circle r={24} fill="none" stroke="#0F172A" strokeWidth={3} opacity={0.75} />
                <circle
                  r={24}
                  fill="none"
                  stroke="#FACC15"
                  strokeWidth={1.5}
                  strokeDasharray="5 3"
                />
                <circle r={7} fill="none" stroke="#FFFFFF" strokeWidth={1.1} />
                <line x1={-36} y1={0} x2={-9} y2={0} stroke="#0F172A" strokeWidth={2.8} />
                <line x1={9} y1={0} x2={36} y2={0} stroke="#0F172A" strokeWidth={2.8} />
                <line x1={0} y1={-36} x2={0} y2={-9} stroke="#0F172A" strokeWidth={2.8} />
                <line x1={0} y1={9} x2={0} y2={36} stroke="#0F172A" strokeWidth={2.8} />
                <line x1={-36} y1={0} x2={-9} y2={0} stroke="#FACC15" strokeWidth={1.4} />
                <line x1={9} y1={0} x2={36} y2={0} stroke="#FACC15" strokeWidth={1.4} />
                <line x1={0} y1={-36} x2={0} y2={-9} stroke="#FACC15" strokeWidth={1.4} />
                <line x1={0} y1={9} x2={0} y2={36} stroke="#FACC15" strokeWidth={1.4} />
                <circle r={2} fill="#EF4444" stroke="#FFFFFF" strokeWidth={0.7} />
              </g>
            )}

            {/* North Arrow */}
            <g transform="translate(36, 48)">
              <circle
                r={19}
                fill={labelBoxBg}
                stroke="#64748B"
                strokeWidth={1.5}
              />
              <polygon points="0,-14 5.5,7 0,2.5 -5.5,7" fill="#EF4444" />
              <text
                x={0}
                y={-21}
                textAnchor="middle"
                fontSize={10}
                fontWeight="900"
                fill={basemapMode === 'SATELLITE' ? '#F8FAFC' : textMain}
              >
                N
              </text>
            </g>
          </g>

          {/* Right Panel: Automatic CEMIG Legend & Sheet Block */}
          <g transform={`translate(${DRAW_W}, 0)`}>
            <rect
              x={0}
              y={0}
              width={LEGEND_W}
              height={H}
              fill={sunlightMode ? '#E2E8F0' : '#0F172A'}
              stroke="#334155"
              strokeWidth={1.5}
            />
            <text
              x={12}
              y={26}
              fontSize={11}
              fontWeight="900"
              fill="#F59E0B"
            >
              CROQUI CEMIG — ND 3.2
            </text>
            <text x={12} y={42} fontSize={9} fill={textMain} opacity={0.8}>
              {project.name.slice(0, 26)}
            </text>
            <text x={12} y={54} fontSize={8.5} fill={textMain} opacity={0.65}>
              SIRGAS 2000 UTM {project.utmZone}
              {project.utmHemisphere}
            </text>
            <text x={12} y={66} fontSize={8} fill="#38BDF8">
              Fundo:{' '}
              {basemapMode === 'SATELLITE'
                ? 'Satélite Esri'
                : basemapMode === 'STREETS_CAD'
                  ? 'Ruas / Quadras CAD'
                  : 'Grade Técnica'}
            </text>

            <line x1={10} y1={76} x2={180} y2={76} stroke="#334155" />

            <text x={12} y={94} fontSize={9.5} fontWeight="bold" fill={textMain}>
              CONVENÇÃO DE CORES
            </text>

            <circle cx={20} cy={114} r={6} fill="#EF4444" />
            <text x={34} y={118} fontSize={9.5} fontWeight="bold" fill="#EF4444">
              VERMELHO: Implantar ({counts.IMPLANTAR})
            </text>

            <circle cx={20} cy={136} r={6} fill="#2563EB" />
            <text x={34} y={140} fontSize={9.5} fontWeight="bold" fill="#3B82F6">
              AZUL: Existente ({counts.EXISTENTE})
            </text>

            <circle cx={20} cy={158} r={6} fill="#16A34A" />
            <text x={34} y={162} fontSize={9.5} fontWeight="bold" fill="#22C55E">
              VERDE: Retirar ({counts.RETIRAR})
            </text>

            <line x1={10} y1={178} x2={180} y2={178} stroke="#334155" />

            <text x={12} y={176} fontSize={9} fontWeight="bold" fill={textMain}>
              SIMBOLOGIA CEMIG
            </text>

            {(
              [
                ['MADEIRA', 'Madeira', 194],
                ['DT_EXISTENTE', 'DT Existente', 214],
                ['CIRCULAR_EXISTENTE', 'Circular Existente', 234],
                ['REMOVER_EXISTENTE', 'Remover Existente', 254],
                ['POSTE_NOVO', 'Postes Novos', 274],
                ['ARVORE', 'Árvores (Podas)', 294],
              ] as const
            ).map(([symKind, label, cy]) => (
              <g key={symKind}>
                <g transform={`translate(24, ${cy})`}>
                  <CroquiSymbol kind={symKind} scale={0.62} />
                </g>
                <text x={44} y={cy + 3} fontSize={8.6} fontWeight="600" fill={textMain}>
                  {label}
                </text>
              </g>
            ))}

            {/* Cercas FAF / FAL in Legend */}
            <g transform="translate(24, 315)">
              <FenceLegendPreview fenceType="FAF" color={CAD_COLORS.BLUE} />
            </g>
            <text x={44} y={318} fontSize={8.5} fontWeight="600" fill={textMain}>
              Cerca Arame Farpado (FAF)
            </text>

            <g transform="translate(24, 334)">
              <FenceLegendPreview fenceType="FAL" color={CAD_COLORS.BLUE} />
            </g>
            <text x={44} y={337} fontSize={8.5} fontWeight="600" fill={textMain}>
              Cerca Arame Liso (FAL)
            </text>

            <line x1={10} y1={348} x2={195} y2={348} stroke="#334155" />

            <text x={12} y={362} fontSize={8.8} fontWeight="bold" fill={textMain}>
              ESTAIS, TRAFO &amp; CHAVES
            </text>

            <g transform="translate(14, 378)">
              <GuyWireSymbol type="ANCORA_SOLO" color={CAD_COLORS.BLUE} scale={0.68} />
            </g>
            <text x={44} y={381} fontSize={8.4} fontWeight="600" fill={textMain}>
              Estai de Âncora / Solo
            </text>

            <g transform="translate(14, 398)">
              <GuyWireSymbol type="SUBSOLO_PASSEIO" color={CAD_COLORS.BLUE} scale={0.68} />
            </g>
            <text x={44} y={401} fontSize={8.4} fontWeight="600" fill={textMain}>
              Estai Subsolo / Passeio
            </text>

            <g transform="translate(24, 421)">
              <TransformerSymbol color={CAD_COLORS.BLUE} hasSurgeArrester scale={0.68} />
            </g>
            <text x={44} y={423} fontSize={8.4} fontWeight="600" fill={textMain}>
              Trafo (kVA) + Para-raios
            </text>

            <g transform="translate(14, 444)">
              <SwitchSymbol type="CHAVE_FACA" color={CAD_COLORS.BLUE} scale={0.68} />
            </g>
            <text x={44} y={447} fontSize={8.4} fontWeight="600" fill={textMain}>
              Chave Faca / Seccion. (+)
            </text>

            <g transform="translate(14, 466)">
              <SwitchSymbol type="CHAVE_FUSIVEL" color={CAD_COLORS.BLUE} scale={0.68} />
            </g>
            <text x={44} y={469} fontSize={8.4} fontWeight="600" fill={textMain}>
              Chave Fusível (+)
            </text>

            <g transform="translate(14, 488)">
              <SwitchSymbol type="CHAVE_CAMARA_EXTINCAO" color={CAD_COLORS.BLUE} scale={0.68} />
            </g>
            <text x={44} y={491} fontSize={8.4} fontWeight="600" fill={textMain}>
              Chave Câmara Extinção (+)
            </text>

            <line x1={10} y1={504} x2={195} y2={504} stroke="#334155" />

            <text x={12} y={520} fontSize={9.2} fontWeight="bold" fill={textMain}>
              RESUMO DA REDE
            </text>
            <text x={12} y={537} fontSize={8.8} fill={textMain}>
              Postes: {points.length} un
            </text>
            <text x={12} y={553} fontSize={8.8} fill={textMain}>
              Vãos: {spans.length} ({counts.TOTAL_SPAN_M.toFixed(1)} m)
            </text>
            <text x={12} y={569} fontSize={8.8} fill={textMain}>
              Cercas (FAF/FAL): {fences.length} un
            </text>
            <text x={12} y={585} fontSize={8.8} fill={CAD_COLORS.GREEN} fontWeight="bold">
              Podas: {prunings.length} un
            </text>
            <text x={12} y={596} fontSize={8.8} fill={textMain}>
              Notas/Cotas: {annotations.length}
            </text>

            <line x1={10} y1={604} x2={195} y2={604} stroke="#334155" />
            <text x={12} y={616} fontSize={7.5} fontWeight="bold" fill="#94A3B8">
              RESP.:{' '}
              {(
                project.surveyor?.fullName ||
                project.responsibleEngineer ||
                'Topógrafo'
              ).slice(0, 22)}
            </text>
            <text x={12} y={627} fontSize={7.3} fill={textMain}>
              {(
                project.surveyor?.registryNumber ||
                project.crea ||
                'SIRGAS 2000'
              ).slice(0, 22)}
            </text>
            <text x={12} y={639} fontSize={6.6} fill="#94A3B8">
              Havoc • Brayan Lima Silva
            </text>
            {project.surveyor?.signatureDataUrl && (
              <image
                href={project.surveyor.signatureDataUrl}
                x={128}
                y={609}
                width={66}
                height={33}
                preserveAspectRatio="xMidYMid meet"
              />
            )}
          </g>
        </svg>
      </div>

      {/* Quick Span Cable Editor Panel (MT / BT) */}
      {editingSpan && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
          <form
            onSubmit={handleSaveSpanEdit}
            className={`w-full max-w-md rounded-2xl border p-4 shadow-2xl space-y-3 text-xs ${
              sunlightMode
                ? 'bg-white border-slate-300 text-slate-900'
                : 'bg-slate-900 border-slate-700 text-slate-100'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-700/60 pb-2">
              <div>
                <h3 className="font-black text-sm text-amber-400">
                  Editar Trecho / Vão:{' '}
                  {pointMap.get(editingSpan.fromPointId)?.code} →{' '}
                  {pointMap.get(editingSpan.toPointId)?.code}
                </h3>
                <p className="text-[11px] opacity-75">
                  Extensão do vão: {editingSpan.lengthM.toFixed(2)} m
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSpan(null)}
                className="px-2 py-1 rounded-lg border border-slate-700 text-xs"
              >
                Fechar
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-bold opacity-75">Situação CEMIG</label>
                <select
                  value={editSpanStatus}
                  onChange={(e) => setEditSpanStatus(e.target.value as PoleStatus)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-2"
                >
                  <option value="IMPLANTAR">Implantar (Vermelho)</option>
                  <option value="EXISTENTE">Existente (Azul)</option>
                  <option value="RETIRAR">Retirar (Verde)</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold opacity-75">Categoria da Rede</label>
                <select
                  value={editSpanNet}
                  onChange={(e) => setEditSpanNet(e.target.value as NetworkType)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-2"
                >
                  <option value="BT">Somente BT</option>
                  <option value="MT">Somente MT</option>
                  <option value="MT_BT">MT + BT (Compartilhado)</option>
                  <option value="IP">IP Exclusiva</option>
                </select>
              </div>
            </div>

            {editSpanNet !== 'BT' && editSpanNet !== 'IP' && (
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-amber-400">
                  Cabo MT (Média Tensão)
                </label>
                <select
                  value={
                    CEMIG_MT_CABLE_PRESETS.includes(
                      editSpanMt as (typeof CEMIG_MT_CABLE_PRESETS)[number],
                    )
                      ? editSpanMt
                      : '__CUSTOM__'
                  }
                  onChange={(e) => {
                    if (e.target.value !== '__CUSTOM__') setEditSpanMt(e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                >
                  {CEMIG_MT_CABLE_PRESETS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="__CUSTOM__">Personalizado (digitar abaixo)</option>
                </select>
                <input
                  type="text"
                  value={editSpanMt}
                  onChange={(e) => setEditSpanMt(e.target.value)}
                  placeholder="Digite manualmente o cabo MT..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 font-mono"
                />
              </div>
            )}

            {editSpanNet !== 'MT' && (
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-sky-400">
                  Cabo BT (Baixa Tensão)
                </label>
                <select
                  value={
                    CEMIG_BT_CABLE_PRESETS.includes(
                      editSpanBt as (typeof CEMIG_BT_CABLE_PRESETS)[number],
                    )
                      ? editSpanBt
                      : '__CUSTOM__'
                  }
                  onChange={(e) => {
                    if (e.target.value !== '__CUSTOM__') setEditSpanBt(e.target.value);
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                >
                  {CEMIG_BT_CABLE_PRESETS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="__CUSTOM__">Personalizado (digitar abaixo)</option>
                </select>
                <input
                  type="text"
                  value={editSpanBt}
                  onChange={(e) => setEditSpanBt(e.target.value)}
                  placeholder="Digite manualmente o cabo BT..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5 font-mono"
                />
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-700/60">
              <button
                type="button"
                onClick={async () => {
                  await onDeleteSpan(editingSpan.id);
                  setEditingSpan(null);
                }}
                className="px-3 py-2 rounded-xl border border-red-500/40 text-red-400 font-bold flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Excluir Vão
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-black"
              >
                Salvar Trecho
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Fence Editor Modal */}
      {editingFence && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4">
          <div
            className={`w-full max-w-sm rounded-2xl border p-4 shadow-2xl space-y-3 text-xs ${
              sunlightMode
                ? 'bg-white border-slate-300 text-slate-900'
                : 'bg-slate-900 border-slate-700 text-slate-100'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-700/60 pb-2">
              <h3 className="font-black text-sm text-amber-400">
                Editar Cerca{' '}
                {formatFenceLabel(editingFence.fenceType, editingFence.wireCount)}
              </h3>
              <button
                type="button"
                onClick={() => setEditingFence(null)}
                className="px-2 py-1 rounded-lg border border-slate-700"
              >
                Fechar
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select
                value={editingFence.fenceType}
                onChange={(e) =>
                  setEditingFence({
                    ...editingFence,
                    fenceType: e.target.value as FenceType,
                  })
                }
                className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
              >
                <option value="FAF">FAF (Farpado)</option>
                <option value="FAL">FAL (Liso)</option>
              </select>
              <input
                type="number"
                min={1}
                max={20}
                value={editingFence.wireCount}
                onChange={(e) =>
                  setEditingFence({
                    ...editingFence,
                    wireCount: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 font-mono"
              />
              <select
                value={editingFence.status}
                onChange={(e) =>
                  setEditingFence({
                    ...editingFence,
                    status: e.target.value as PoleStatus,
                  })
                }
                className="rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
              >
                <option value="EXISTENTE">Existente</option>
                <option value="IMPLANTAR">Implantar</option>
                <option value="RETIRAR">Retirar</option>
              </select>
            </div>
            <div className="pt-2 border-t border-slate-700/50">
              <PhotoGalleryEditor
                code={formatFenceLabel(
                  editingFence.fenceType,
                  editingFence.wireCount,
                )}
                photos={getFencePhotos(editingFence)}
                compact
                captionSuggestions={[
                  'Cerca / Divisa',
                  'Seccionamento de cerca',
                  'Esticador / Mourão',
                  'Vista geral do trecho',
                ]}
                onChange={(nextPhotos) =>
                  setEditingFence({
                    ...editingFence,
                    photos: nextPhotos,
                  })
                }
              />
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-700/60">
              {onDeleteFence && (
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteFence(editingFence.id);
                    setEditingFence(null);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-red-500/40 text-red-400 font-bold flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Excluir
                </button>
              )}
              {onUpdateFence && (
                <button
                  type="button"
                  onClick={async () => {
                    await onUpdateFence(editingFence);
                    setEditingFence(null);
                  }}
                  className="px-4 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-black ml-auto"
                >
                  Salvar Cerca
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Text / Annotation Editor Modal (Desktop Mouse Fine Edit) */}
      {editingAnnotation && onUpdateAnnotation && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`w-full max-w-sm rounded-2xl border p-4 shadow-2xl space-y-3 text-xs ${
              sunlightMode
                ? 'bg-white border-slate-300 text-slate-900'
                : 'bg-slate-900 border-slate-700 text-slate-100'
            }`}
          >
            <h3 className="font-black text-sm text-amber-400">
              Editar Texto / Cota do Croqui
            </h3>
            <input
              type="text"
              value={editingAnnotation.text}
              onChange={(e) =>
                setEditingAnnotation({
                  ...editingAnnotation,
                  text: e.target.value,
                })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-2"
            />
            <div className="flex items-center justify-between pt-2 border-t border-slate-700/60">
              <button
                type="button"
                onClick={async () => {
                  await onDeleteAnnotation(editingAnnotation.id);
                  setEditingAnnotation(null);
                }}
                className="px-3 py-1.5 rounded-xl border border-red-500/40 text-red-400 font-bold"
              >
                Excluir
              </button>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditingAnnotation(null)}
                  className="px-3 py-1.5 rounded-xl border border-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onUpdateAnnotation(editingAnnotation);
                    setEditingAnnotation(null);
                  }}
                  className="px-4 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-black"
                >
                  Salvar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick span/fence/annotation list strip */}
      {(spans.length > 0 || fences.length > 0 || annotations.length > 0) && (
        <div className="px-3 py-1.5 border-t border-slate-800 bg-slate-900/90 flex items-center gap-2 overflow-x-auto text-[11px]">
          <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="font-bold shrink-0">Vãos (clique p/ editar cabos):</span>
          {spans.map((sp) => (
            <span
              key={sp.id}
              onClick={() => openSpanEditor(sp)}
              className="px-2 py-0.5 rounded-full border border-slate-700 hover:border-amber-500 cursor-pointer flex items-center gap-1 shrink-0"
              title="Clique para editar cabos BT/MT deste vão"
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: CEMIG_COLORS[sp.status].hex }}
              />
              {pointMap.get(sp.fromPointId)?.code}→{pointMap.get(sp.toPointId)?.code} (
              {formatSpanCroquiLabel(sp)})
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteSpan(sp.id);
                }}
                className="text-red-400 ml-0.5"
                title="Remover vão"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </span>
          ))}
          {fences.map((fn) => (
            <span
              key={fn.id}
              onClick={() => setEditingFence(fn)}
              className="px-2 py-0.5 rounded-full border border-sky-500/40 text-sky-300 hover:border-amber-500 cursor-pointer flex items-center gap-1 shrink-0"
              title="Clique para editar esta cerca"
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: CEMIG_COLORS[fn.status].hex }}
              />
              {formatFenceLabel(fn.fenceType, fn.wireCount)}:{' '}
              {pointMap.get(fn.fromPointId)?.code}↔{pointMap.get(fn.toPointId)?.code}
              {onDeleteFence && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteFence(fn.id);
                  }}
                  className="text-red-400 ml-0.5"
                  title="Remover cerca"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
          {annotations.map((ann) => (
            <span
              key={ann.id}
              className="px-2 py-0.5 rounded-full border border-amber-500/30 text-amber-300 flex items-center gap-1 shrink-0"
            >
              {ann.text}
              <button
                type="button"
                onClick={() => onDeleteAnnotation(ann.id)}
                className="text-red-400 ml-0.5"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
