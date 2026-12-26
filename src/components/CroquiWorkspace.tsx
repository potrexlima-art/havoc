import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Building2,
  Camera,
  ClipboardList,
  Columns,
  Compass,
  Copy,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  FileImage,
  GitBranch,
  Grid,
  Layers,
  Link2,
  Magnet,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Mic,
  Minus,
  MousePointer,
  PackagePlus,
  PenTool,
  Printer,
  Redo2,
  RefreshCw,
  Repeat,
  RotateCcw,
  RotateCw,
  Ruler,
  Satellite,
  Scissors,
  Sparkles,
  Trash2,
  Trees,
  Type,
  Undo2,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  type BuildingClearanceAssessment,
  CEMIG_COLORS,
  type CemigBlockCategory,
  type CemigBlockKind,
  type ClearanceRecord,
  type CroquiAnnotation,
  type CroquiTextAlign,
  type CroquiBasemapMode,
  type CroquiGridStyle,
  type CroquiLayerVisibility,
  type ElevationSource,
  type EquipmentSide,
  type FenceRecord,
  type FenceType,
  type GnssFixQuality,
  type GuyingAnchor,
  type LabelOffsetEntry,
  type LiveTelemetry,
  type ManualSketchRecord,
  type NetworkSpan,
  type NetworkType,
  type PavementCutType,
  type PlacedCemigBlock,
  type PoleStatus,
  type PrBtSide,
  type Project,
  type ProjectCroquiSettings,
  type PruningRecord,
  type SatelliteProvider,
  type SpanLabelMode,
  type SpanTracePreset,
  type SurveyPoint,
  type TechnicalSectionRecord,
  type VectorDrawingLayer,
  type VectorDrawingPoint,
  type VectorDrawingStroke,
  type VectorDrawingTool,
} from '../types/models';
import { SATELLITE_PROVIDERS } from '../lib/satelliteProviders';
import {
  canvasDeltaToWorldOffset,
  canvasToWorld,
  computeVisibleWorldBounds,
  createCroquiViewport,
  expandBounds,
  isPointInBounds,
  isSegmentInBounds,
  mercatorToCanvas,
  resolveAnchoredLabelCanvasPos,
  resolveLabelWorldOffset,
  worldToCanvas,
} from '../lib/croquiViewport';
import {
  CROQUI_AUTOFIT_MIN_PAD_PX,
  CROQUI_AUTOFIT_PADDING_RATIO,
  mergeBoundingBoxesWithPadding,
  type BoundingBox2D,
} from '../lib/exporters/croquiAutoFit';
import {
  beginAppInteraction,
  endAppInteraction,
  runOrDeferAfterInteraction,
} from '../lib/interactionGuard';
import {
  computeAutoOrganizedLabelOffsets,
  computeCrosshairRulerTelemetry,
  computeNearestStreetAngleDeg,
  computeParallelPolylineUtm,
  CroquiHistoryManager,
  computePoleStreetSnapOffsetM,
  computeSnapPolesToStreetUpdates,
  findMagneticSnapUtm,
  type MagneticSnapResult,
} from '../lib/croquiCadTools';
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
  clientDeltaToSvgDelta,
  clientPointToSvgCoords,
  mapRectPointWithMeet,
  type RectLike,
} from '../lib/svgCoords';
import {
  CemigBlockSymbol,
  CompositePoleAttachments,
  CroquiSymbol,
  CAD_COLORS,
  FenceLegendPreview,
  FenceSegmentSvg,
  GuyWireSymbol,
  SwitchSymbol,
  TransformerSymbol,
  computeFenceGeometryUtm,
  formatFenceLabel,
  formatFenceTechnicalLabel,
  resolveCadStatusColor,
  resolvePoleSymbolColor,
  resolvePoleSymbolKind,
} from './CroquiSymbols';
import {
  ALL_CEMIG_CAD_BLOCKS,
  CEMIG_BLOCK_CATEGORY_LABELS,
  findCemigBlockDefinition,
  formatDefaultFlyTapLabel,
  isFlyTapBlockKind,
  resolveFlyTapStatusColor,
} from '../lib/cemigBlocksCatalog';
import { resolveNetworkCrossingFlyTapMarker } from '../lib/networkCrossingProfile';
import {
  CALIBRATED_POLE_OUTER_RADIUS_PX,
  buildPolylineSvgD,
  buildSmoothSvgPath,
  computeParallelOffsetPolyline,
  computeSubterraneanHashMarks,
  evaluatePolylineMidAndAngle,
  sampleSpanCurvePoints,
} from '../lib/cemigCadGeometry';
import {
  areCroquiWorkspacePropsEqual,
  buildPoleRenderMetaMap,
} from '../lib/croquiRenderMemo';
import {
  collectProjectLuminaireLegend,
  buildCroquiPoleBlockLines,
  formatCleanLuminaireBalloon,
  formatCounterPoleTieLabel,
  formatCroquiIpInterventionTags,
  formatCroquiLuminaireTag,
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
  formatPoleCurbClearanceTag,
  formatPoleNumberBalloon,
  formatRemoPoleSpec,
  resolvePointGuyingAnchors,
  resolveRemovalAnnotation,
} from '../lib/remoCemigFormatting';
import { getLiveTelemetry } from '../lib/telemetryStore';
import { generateDxfString } from '../lib/exporters/dxfExporter';
import { PhotoGalleryEditor } from './PhotoGalleryEditor';
import { getFencePhotos, readFileAsDataUrl } from '../lib/photoAttachments';
import {
  type CroquiSheetFormat,
  renderCroquiSvgToA4CanvasPng,
} from '../lib/exporters/croquiA4Exporter';
import { generateCroquiMultipagePdf } from '../lib/exporters/croquiPdfGenerator';
import {
  planDynamicA4CorridorSheets,
  type AutoSheetFormatRule,
  type RealEngineeringScale,
  type SheetArticulationFrame,
} from '../lib/sheetPagination';
import {
  generateTechnicalSectionPdfBlob,
} from '../lib/engineeringProfiles';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
  exportTextFileNativeOrWeb,
} from '../lib/exporters/exportFileHelper';
import {
  CABLE_TBD_OPTION_LABEL,
  CABLE_TBD_VALUE,
  CEMIG_BT_CABLE_PRESETS,
  CEMIG_BT_CONVENTIONAL_CABLES,
  CEMIG_BT_MULTIPLEXED_CABLES,
  CEMIG_MT_CABLE_PRESETS,
  CEMIG_SUBTERRANEAN_CABLES,
  buildCombinedCableType,
  computeDeduplicatedSpanLabelModes,
  formatParallelMtBtTrackLabels,
  formatSpanCroquiLabel,
  isCableToBeDefined,
  resolveSpanBtTopology,
  resolveSpanCables,
} from '../lib/spanCables';
import { CROSSING_TYPES } from '../lib/cemigNormsCatalog';
import {
  buildQuantitativeSummary,
  PAVEMENT_CUT_LABELS,
  POLE_TYPE_LABELS,
  validateAllPoleAngles,
} from '../lib/deflectionAndSummary';
import { resolveProjectMunicipality } from '../lib/reverseGeocode';
import {
  extractSpanReplicationTemplate,
  resolveSpanEndpoints,
} from '../lib/fieldReplication';
import { HybridComboInput } from './HybridComboInput';
import {
  BuildingClearanceFormSection,
  createDefaultBuildingClearance,
} from './BuildingClearanceFormSection';
import {
  computePoleLabelLayouts,
  computePruningLabelLayouts,
  computeSatelliteTileGrid,
  computeSpanLabelLayouts,
  fetchOverpassCadBasemap,
  fetchTileAsDataUrl,
  findNearestAffectedAnchor,
  isUtmBoundsContained,
  type CadBasemapData,
  type PoleLabelLayout,
  type PruningAnchorLink,
  type SatelliteTileSpec,
  type UtmBounds,
} from '../lib/croquiGeo';
import { computeCroquiResponsiveBoardSize } from '../lib/croquiResponsiveLayout';
import {
  isEnterKey,
  isZoomInKey,
  isZoomOutKey,
  matchesShortcutKey,
  useKeyboardShortcuts,
} from '../hooks/useKeyboardShortcuts';

interface CroquiWorkspaceProps {
  project: Project;
  points: SurveyPoint[];
  spans: NetworkSpan[];
  fences?: FenceRecord[];
  annotations: CroquiAnnotation[];
  prunings: PruningRecord[];
  clearances?: ClearanceRecord[];
  manualSketches?: ManualSketchRecord[];
  dem?: DemGrid | null;
  telemetry?: LiveTelemetry;
  sunlightMode: boolean;
  tabletRamSaverMode?: boolean;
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
  onAddManualSketch?: (sk: ManualSketchRecord) => Promise<void>;
  onUpdateManualSketch?: (sk: ManualSketchRecord) => Promise<void>;
  onDeleteManualSketch?: (id: string) => Promise<void>;
  vectorDrawings?: VectorDrawingStroke[];
  technicalSections?: TechnicalSectionRecord[];
  cemigBlocks?: PlacedCemigBlock[];
  onAddVectorDrawing?: (stroke: VectorDrawingStroke) => Promise<void>;
  onDeleteVectorDrawing?: (id: string) => Promise<void>;
  onAddTechnicalSection?: (sec: TechnicalSectionRecord) => Promise<void>;
  onDeleteTechnicalSection?: (id: string) => Promise<void>;
  onAddCemigBlock?: (block: PlacedCemigBlock) => Promise<void>;
  onUpdateCemigBlock?: (block: PlacedCemigBlock) => Promise<void>;
  onDeleteCemigBlock?: (id: string) => Promise<void>;
  onUpdatePointBlockTransform?: (
    pointId: string,
    patch: {
      blockRotationDeg?: number;
      rotationDeg?: number;
      blockScale?: number;
      assemblyLocked?: boolean;
      guyingAnchors?: GuyingAnchor[];
      guyWireAzimuthDeg?: number;
      ladoPrBt?: PrBtSide;
      ladoChaveFusivel?: EquipmentSide;
      ladoChaveFaca?: EquipmentSide;
      groundingLayout?: 'LADO_A_LADO' | 'SEPARADO';
      groundingMtSide?: EquipmentSide;
      groundingBtSide?: EquipmentSide;
    },
  ) => Promise<void>;
  onOpenClearance?: () => void;
  lastSpanTemplate?: NetworkSpan | null;
  repeatLastSpanContinuous?: boolean;
  onToggleRepeatLastSpanContinuous?: (enabled: boolean) => void;
}

type ToolMode =
  | 'SELECT'
  | 'MANUAL_CROSSHAIR'
  | 'ADD_SPAN'
  | 'PULL_NETWORK'
  | 'FREE_TRACE'
  | 'ADD_FENCE'
  | 'ADD_DIMENSION'
  | 'ADD_TEXT'
  | 'ADD_SECTION'
  | 'DRAW_POLYLINE'
  | 'DRAW_FREEHAND'
  | 'DRAW_LINE'
  | 'DRAW_POLYGON'
  | 'ERASE_DRAWING'
  | 'PLACE_BLOCK';

interface ResolvedTile extends SatelliteTileSpec {
  dataUrl: string;
}

interface CroquiCountsSummary {
  IMPLANTAR: number;
  EXISTENTE: number;
  RETIRAR: number;
  DESLOCAR: number;
  TOTAL_SPAN_M: number;
}

const CROQUI_INTERACTION_PERF_CSS = `
.croqui-viewport-interacting,
.croqui-viewport-interacting * {
  box-shadow: none !important;
  filter: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  transition: none !important;
}
@media (orientation: landscape) {
  .croqui-bar-main {
    padding-top: 0.25rem !important;
    padding-bottom: 0.25rem !important;
  }
  .croqui-bar-main button {
    padding-top: 0.25rem !important;
    padding-bottom: 0.25rem !important;
  }
  .croqui-bar-basemap {
    padding-top: 0.125rem !important;
    padding-bottom: 0.125rem !important;
  }
  .croqui-bar-basemap button {
    padding-top: 0.125rem !important;
    padding-bottom: 0.125rem !important;
  }
  .croqui-bar-bottom {
    padding-top: 0.125rem !important;
    padding-bottom: 0.125rem !important;
  }
}
`;

interface CroquiToolbarActions {
  selectTool: (id: ToolMode) => void;
  selectFenceWallShortcut: () => void;
  selectTreePruningShortcut: () => void;
  toggleSnap: () => void;
  undo: () => void;
  redo: () => void;
  autoOrganizeLabels: () => void;
  snapPolesToStreet: () => void;
  resetAllLabelOffsets: () => void;
  openQuantitativeModal: () => void;
  toggleBlocksDrawer: () => void;
  autoConnectSequence: () => void;
  applyLengthOnlyOnEqualSpans: () => void;
  quickVoiceCapture: () => void;
  openClearance: () => void;
  zoomOut: () => void;
  zoomIn: () => void;
  resetViewportFit: () => void;
  applyLabelScale: (scale: number) => void;
  applySymbolScale: (scale: number) => void;
  openSketchModal: () => void;
  focusSheetFrame: (idx: number) => void;
  toggleSheetView: () => void;
  cycleGridStyle: () => void;
  openA4Modal: () => void;
  exportDxf: () => void;
  captureSnapshot: () => void;
  selectBasemapMode: (mode: CroquiBasemapMode) => void;
  updateSatelliteProvider: (provider: SatelliteProvider) => void;
  updateSatOpacity: (opacity: number) => void;
  loadCadBasemap: () => void;
  toggleShowPrunings: (checked: boolean) => void;
  toggleShowClearances: (checked: boolean) => void;
  toggleShowGrid: (checked: boolean) => void;
  toggleShowDetail1200: (checked: boolean) => void;
  toggleLayersMenu: () => void;
  closeLayersMenu: () => void;
  toggleLayerVisibility: (key: keyof CroquiLayerVisibility) => void;
  toggleShowManualSketches: (checked: boolean) => void;
}

interface CroquiMirrorTitleblockPanelProps {
  drawW: number;
  legendW: number;
  boardH: number;
  projectName: string;
  pointsCount: number;
  spansCount: number;
  vectorDrawingsCount: number;
}

const CroquiMirrorTitleblockPanel = memo<CroquiMirrorTitleblockPanelProps>(({
  drawW,
  legendW,
  boardH,
  projectName,
  pointsCount,
  spansCount,
  vectorDrawingsCount,
}) => (
  <g transform={`translate(${drawW}, 0)`}>
    <rect x={0} y={0} width={legendW} height={boardH} fill="#F1F5F9" stroke="#334155" strokeWidth={1.5} />
    <text x={12} y={26} fontSize={11} fontWeight="900" fill="#B45309">
      CROQUI CAD LIMPO
    </text>
    <text x={12} y={44} fontSize={9} fill="#0F172A">
      {projectName.slice(0, 26)}
    </text>
    <text x={12} y={62} fontSize={8.5} fill="#0F172A">
      Postes: {pointsCount} | Vãos: {spansCount}
    </text>
    <text x={12} y={78} fontSize={8.5} fill="#0F172A">
      Traçados CAD: {vectorDrawingsCount}
    </text>
  </g>
));

interface CroquiMainToolbarProps {
  sunlightMode: boolean;
  tool: ToolMode;
  drawLayer: VectorDrawingLayer;
  manualTarget: ManualTargetKind;
  snapEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  pointsCount: number;
  hasLabelOffsets: boolean;
  blocksDrawerOpen: boolean;
  cemigBlocksCount: number;
  spansCount: number;
  hasQuickVoiceCapture: boolean;
  hasOpenClearance: boolean;
  zoom: number;
  labelScale: number;
  symbolScale: number;
  manualSketchesCount: number;
  sheetsCount: number;
  sheetViewEnabled: boolean;
  safeSheetIdx: number;
  activeSheetCode: string;
  paginationFormat: string;
  gridStyle: CroquiGridStyle;
  actions: CroquiToolbarActions;
}

const CroquiMainToolbar = memo<CroquiMainToolbarProps>(({
  sunlightMode,
  tool,
  drawLayer,
  manualTarget,
  snapEnabled,
  canUndo,
  canRedo,
  pointsCount,
  hasLabelOffsets,
  blocksDrawerOpen,
  cemigBlocksCount,
  spansCount,
  hasQuickVoiceCapture,
  hasOpenClearance,
  zoom,
  labelScale,
  symbolScale,
  manualSketchesCount,
  sheetsCount,
  sheetViewEnabled,
  safeSheetIdx,
  activeSheetCode,
  paginationFormat,
  gridStyle,
  actions,
}) => (
  <div
    className={`croqui-bar-main shrink-0 border-b px-2 sm:px-3 py-1.5 flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar flex-nowrap ${
      sunlightMode
        ? 'bg-white border-slate-300 text-slate-900'
        : 'bg-slate-900 border-slate-800 text-slate-100'
    }`}
  >
    <div className="flex items-center gap-1.5 flex-nowrap flex-shrink-0">
      {(
        [
          ['SELECT', MousePointer, 'Mover / Selecionar'],
          ['MANUAL_CROSSHAIR', Crosshair, 'Mira Satélite'],
          ['ADD_SPAN', Link2, 'Ligar Vão / Rede'],
          ['PULL_NETWORK', Repeat, 'Puxar Rede'],
          ['FREE_TRACE', GitBranch, 'Traçado Livre'],
          ['ADD_FENCE', Minus, 'Cerca FAF/FAL'],
          ['DRAW_POLYLINE', PenTool, 'Meio-Fio / Rua'],
          ['DRAW_FREEHAND', Sparkles, 'Caneta Livre'],
          ['DRAW_LINE', Minus, 'Linha'],
          ['DRAW_POLYGON', Layers, 'Edificação'],
          ['ERASE_DRAWING', Eraser, 'Borracha'],
          ['ADD_SECTION', Scissors, 'Corte Técnico'],
          ['ADD_DIMENSION', Ruler, 'Cota Linear'],
          ['ADD_TEXT', Type, 'Texto Livre'],
        ] as const
      ).map(([id, Icon, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => actions.selectTool(id)}
          className={`px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border shrink-0 ${
            tool === id
              ? 'bg-amber-500 text-slate-950 border-amber-400'
              : 'border-slate-700 opacity-80'
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{label}</span>
        </button>
      ))}

      {/* Quick Surroundings Shortcuts: Muro/Divisa & Árvore/Poda */}
      <button
        type="button"
        onClick={actions.selectFenceWallShortcut}
        className={`px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border shrink-0 ${
          tool === 'DRAW_POLYLINE' && drawLayer === 'CERCA_DIVISA'
            ? 'bg-amber-500 text-slate-950 border-amber-400'
            : 'border-slate-700 opacity-80'
        }`}
        title="Desenhar Muro / Divisa de Lote (camada DIVISAS_LOTES)"
      >
        <Minus className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Muro/Divisa</span>
      </button>

      <button
        type="button"
        onClick={actions.selectTreePruningShortcut}
        className={`px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border shrink-0 ${
          tool === 'MANUAL_CROSSHAIR' && manualTarget === 'PRUNING'
            ? 'bg-emerald-500 text-slate-950 border-emerald-400'
            : 'border-emerald-500/40 text-emerald-300'
        }`}
        title="Inserir Árvore / Poda no Croqui"
      >
        <Trees className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Árvore/Poda</span>
      </button>

      {/* Snap Magnético (Ímã ON/OFF) */}
      <button
        type="button"
        onClick={actions.toggleSnap}
        className={`px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border shrink-0 ${
          snapEnabled
            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
            : 'border-slate-700 opacity-60'
        }`}
        title="Ímã CAD (Snapping em postes, vértices e interseções)"
      >
        <Magnet className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Ímã {snapEnabled ? 'ON' : 'OFF'}</span>
      </button>

      {/* Undo / Redo (Ctrl+Z / Ctrl+Y) */}
      <button
        type="button"
        disabled={!canUndo}
        onClick={actions.undo}
        className="px-2 py-1.5 rounded-lg text-[11px] font-bold border border-slate-700 flex items-center gap-1 shrink-0 disabled:opacity-35"
        title="Desfazer última ação (Ctrl+Z)"
      >
        <Undo2 className="w-3.5 h-3.5" />
        <span className="hidden md:inline">Desfazer</span>
      </button>
      <button
        type="button"
        disabled={!canRedo}
        onClick={actions.redo}
        className="px-2 py-1.5 rounded-lg text-[11px] font-bold border border-slate-700 flex items-center gap-1 shrink-0 disabled:opacity-35"
        title="Refazer ação (Ctrl+Y)"
      >
        <Redo2 className="w-3.5 h-3.5" />
        <span className="hidden md:inline">Refazer</span>
      </button>

      {/* Auto-Organizar Rótulos (Anti-encavalamento) */}
      {pointsCount > 0 && (
        <button
          type="button"
          onClick={actions.autoOrganizeLabels}
          className="px-2 py-1.5 rounded-lg text-[11px] font-bold border border-emerald-500/40 text-emerald-300 flex items-center gap-1 shrink-0"
          title="Distribuir radialmente balões e rótulos sem sobreposição com linhas de chamada"
        >
          <Sparkles className="w-3 h-3" />
          Auto-Organizar Rótulos
        </button>
      )}

      {/* Alinhar (Snap) Postes à Rua Desenhada */}
      {pointsCount > 0 && (
        <button
          type="button"
          onClick={actions.snapPolesToStreet}
          className="px-2 py-1.5 rounded-lg text-[11px] font-bold border border-sky-500/50 text-sky-300 flex items-center gap-1 shrink-0"
          title="Alinha perpendicularmente o poste selecionado (ou todos os postes) à linha da rua / meio-fio desenhada mais próxima"
        >
          <Compass className="w-3 h-3" />
          Alinhar Postes à Rua
        </button>
      )}

      {hasLabelOffsets && (
        <button
          type="button"
          onClick={actions.resetAllLabelOffsets}
          className="px-2 py-1.5 rounded-lg text-[11px] font-bold border border-amber-500/40 text-amber-300 flex items-center gap-1 shrink-0"
          title="Restaurar posição automática de todos os rótulos arrastados"
        >
          <RefreshCw className="w-3 h-3" />
          Resetar Rótulos
        </button>
      )}

      <button
        type="button"
        onClick={actions.openQuantitativeModal}
        className="px-2 py-1.5 rounded-lg text-[11px] font-bold border border-cyan-500/40 text-cyan-300 flex items-center gap-1 shrink-0"
        title="Abrir Resumo Quantitativo Completo do Serviço (Postes, Vãos Aéreos/Subterrâneos, IP)"
      >
        <ClipboardList className="w-3.5 h-3.5" />
        Quantitativo
      </button>

      <button
        type="button"
        onClick={actions.toggleBlocksDrawer}
        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1 shrink-0 ${
          blocksDrawerOpen || tool === 'PLACE_BLOCK'
            ? 'bg-amber-500 text-slate-950 border-amber-400'
            : 'border-amber-500/40 text-amber-300'
        }`}
        title="Abrir biblioteca interativa de Blocos Técnicos CEMIG"
      >
        <PackagePlus className="w-3.5 h-3.5" />
        <span>Blocos CEMIG ({cemigBlocksCount})</span>
      </button>

      <button
        type="button"
        onClick={actions.autoConnectSequence}
        className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-sky-500/40 text-sky-400 flex items-center gap-1 shrink-0"
      >
        <Sparkles className="w-3.5 h-3.5" />
        Auto-Ligar Rede
      </button>

      {spansCount >= 2 && (
        <button
          type="button"
          onClick={actions.applyLengthOnlyOnEqualSpans}
          className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-emerald-500/40 text-emerald-300 flex items-center gap-1 shrink-0"
          title="Oculta textos repetidos de cabo em vãos consecutivos idênticos (ex.: 30m, 25m)"
        >
          <Ruler className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Aplicar &quot;Somente Metragem&quot; nos Vãos Iguais</span>
          <span className="lg:hidden">Vãos: Só Metragem</span>
        </button>
      )}

      {hasQuickVoiceCapture && (
        <button
          type="button"
          onClick={actions.quickVoiceCapture}
          className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-purple-600/20 border border-purple-500/50 text-purple-300 flex items-center gap-1"
          title="Captura Rápida por Voz (Poste / Vão / Cerca)"
        >
          <Mic className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Voz</span>
        </button>
      )}

      {hasOpenClearance && (
        <button
          type="button"
          onClick={actions.openClearance}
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
        onClick={actions.zoomOut}
        className="p-1.5 rounded-lg border border-slate-700"
        title="Diminuir zoom (até 20%)"
      >
        <ZoomOut className="w-3.5 h-3.5" />
      </button>
      <span className="text-[11px] font-mono w-10 text-center">
        {Math.round(zoom * 100)}%
      </span>
      <button
        type="button"
        onClick={actions.zoomIn}
        className="p-1.5 rounded-lg border border-slate-700"
        title="Aumentar zoom (Overzoom até 1500%)"
      >
        <ZoomIn className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={actions.resetViewportFit}
        className="p-1.5 rounded-lg border border-slate-700"
        title="Ajustar enquadramento"
      >
        <Maximize2 className="w-3.5 h-3.5" />
      </button>

      {/* Controle Manual de Tamanho dos Blocos de Informação / Etiquetas (70% a 200%) */}
      <div
        className="flex items-center gap-0.5 border-l border-slate-700 pl-1.5"
        title="Tamanho dos blocos de informação e etiquetas (70% a 200%)"
      >
        <button
          type="button"
          onClick={() => actions.applyLabelScale(labelScale - 0.15)}
          disabled={labelScale <= 0.7}
          className="px-1.5 py-1 rounded-lg border border-slate-700 text-[11px] font-black disabled:opacity-40 hover:border-amber-400"
          title="Diminuir blocos de informação (mín. 70%)"
        >
          A-
        </button>
        <button
          type="button"
          onClick={() => actions.applyLabelScale(1)}
          className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold ${
            labelScale === 1
              ? 'border-amber-500/60 text-amber-300 bg-amber-500/10'
              : 'border-slate-700 hover:border-amber-400'
          }`}
          title="Restaurar tamanho padrão 1:1 (100%) das etiquetas"
        >
          {labelScale === 1 ? '1:1' : `${Math.round(labelScale * 100)}%`}
        </button>
        <button
          type="button"
          onClick={() => actions.applyLabelScale(labelScale + 0.15)}
          disabled={labelScale >= 2.0}
          className="px-1.5 py-1 rounded-lg border border-slate-700 text-[11px] font-black disabled:opacity-40 hover:border-amber-400"
          title="Aumentar blocos de informação (máx. 200%)"
        >
          A+
        </button>
      </div>

      {/* Escala Global dos Símbolos de Postes e Acessórios (0.5x a 2.5x) */}
      <div
        className="flex items-center gap-1 border-l border-slate-700 pl-1.5"
        title="Escala manual dos símbolos de postes e acessórios (0.5x a 2.5x)"
      >
        <span className="hidden lg:inline text-[10px] font-bold opacity-70">Símbolos:</span>
        <button
          type="button"
          onClick={() => actions.applySymbolScale(symbolScale - 0.15)}
          disabled={symbolScale <= 0.5}
          className="px-1.5 py-1 rounded-lg border border-slate-700 text-[11px] font-black disabled:opacity-40 hover:border-amber-400"
          title="Reduzir símbolos (mín. 0.5x)"
        >
          -
        </button>
        <input
          type="range"
          min={0.5}
          max={2.5}
          step={0.1}
          value={symbolScale}
          onChange={(e) => actions.applySymbolScale(Number(e.target.value))}
          className="w-16 accent-amber-500 hidden sm:inline"
          title={`Escala de símbolos: ${symbolScale.toFixed(1)}x`}
        />
        <button
          type="button"
          onClick={() => actions.applySymbolScale(1)}
          className={`px-1.5 py-1 rounded-lg border text-[10px] font-mono font-bold ${
            symbolScale === 1
              ? 'border-amber-500/60 text-amber-300 bg-amber-500/10'
              : 'border-slate-700 hover:border-amber-400'
          }`}
          title="Restaurar escala padrão 1.0x dos símbolos"
        >
          {symbolScale.toFixed(1)}x
        </button>
        <button
          type="button"
          onClick={() => actions.applySymbolScale(symbolScale + 0.15)}
          disabled={symbolScale >= 2.5}
          className="px-1.5 py-1 rounded-lg border border-slate-700 text-[11px] font-black disabled:opacity-40 hover:border-amber-400"
          title="Ampliar símbolos (máx. 2.5x)"
        >
          +
        </button>
      </div>

      <button
        type="button"
        onClick={actions.openSketchModal}
        className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 border border-sky-500/40 text-sky-300 text-xs font-bold flex items-center gap-1"
        title="Importar, vincular e sobrepor esboço/croqui feito à mão"
      >
        <FileImage className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">
          Croqui Manual ({manualSketchesCount})
        </span>
      </button>

      {/* Seletor de Folhas Articuladas (< Folha 01/04 >) quando a rede é extensa (>250m ou >10 postes) */}
      {sheetsCount > 1 && (
        <div
          className="flex items-center gap-0.5 border-l border-slate-700 pl-1.5 flex-shrink-0"
          title="Navegar entre as folhas articuladas (1:1.000 — 230m × 140m com 25m de sobreposição)"
        >
          <button
            type="button"
            onClick={() => actions.focusSheetFrame(safeSheetIdx - 1)}
            disabled={sheetViewEnabled && safeSheetIdx <= 0}
            className="px-1.5 py-1 rounded-lg border border-amber-500/50 bg-amber-500/10 text-amber-300 text-[11px] font-black disabled:opacity-35 hover:bg-amber-500/20"
            title="Folha anterior"
          >
            &lt;
          </button>
          <button
            type="button"
            onClick={actions.toggleSheetView}
            className={`px-2 py-1 rounded-lg border text-[11px] font-black whitespace-nowrap ${
              sheetViewEnabled
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 text-slate-300'
            }`}
            title={
              sheetViewEnabled
                ? 'Clique para ver a obra inteira (Vista Geral)'
                : 'Clique para enquadrar na Folha Articulada 1:1.000'
            }
          >
            {sheetViewEnabled
              ? `Folha ${activeSheetCode}`
              : `Geral (${sheetsCount} Fls)`}
          </button>
          <button
            type="button"
            onClick={() => actions.focusSheetFrame(safeSheetIdx + 1)}
            disabled={sheetViewEnabled && safeSheetIdx >= sheetsCount - 1}
            className="px-1.5 py-1 rounded-lg border border-amber-500/50 bg-amber-500/10 text-amber-300 text-[11px] font-black disabled:opacity-35 hover:bg-amber-500/20"
            title="Próxima folha"
          >
            &gt;
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={actions.cycleGridStyle}
        className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap flex-shrink-0 ${
          gridStyle === 'OFF'
            ? 'border-slate-700 text-slate-400'
            : gridStyle === 'CROSSES'
              ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
              : 'border-amber-500/50 bg-amber-500/10 text-amber-200'
        }`}
        title="Alternar estilo da grade UTM (Sutil / Cruzetas / Off) — aplicado na tela e no PDF"
      >
        <Grid className="w-3.5 h-3.5" />
        <span>
          Grade: {gridStyle === 'SUBTLE' ? 'Sutil' : gridStyle === 'CROSSES' ? 'Cruzetas' : 'Off'}
        </span>
      </button>

      <button
        type="button"
        onClick={actions.openA4Modal}
        className="px-2.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-black flex items-center gap-1 shadow whitespace-nowrap flex-shrink-0"
        title="Exportar Prancha A4–A0 Multipágina em 300 DPI com Carimbo CEMIG"
      >
        <Printer className="w-3.5 h-3.5" />
        <span>
          {sheetsCount > 1
            ? `Prancha ${paginationFormat} (${sheetsCount} Fls)`
            : `Prancha ${paginationFormat}`}
        </span>
      </button>

      <button
        type="button"
        onClick={actions.exportDxf}
        className="px-2.5 py-1.5 rounded-lg bg-sky-500 text-slate-950 text-xs font-black flex items-center gap-1 shadow"
        title="Exportar arquivo CAD .DXF (AutoCAD / Civil 3D)"
      >
        <span>Exportar .DXF</span>
      </button>

      <button
        type="button"
        onClick={actions.captureSnapshot}
        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 text-xs font-bold flex items-center gap-1"
      >
        <Camera className="w-3.5 h-3.5" />
        <span className="hidden md:inline">Capturar p/ Relatório</span>
      </button>
    </div>
  </div>
));

interface CroquiBasemapBarProps {
  sunlightMode: boolean;
  basemapMode: CroquiBasemapMode;
  isSatView: boolean;
  hasUpdateSatelliteProvider: boolean;
  satelliteProvider: SatelliteProvider;
  satOpacity: number;
  satLoading: boolean;
  cadLoading: boolean;
  cadData: CadBasemapData | null;
  showPrunings: boolean;
  pruningsCount: number;
  showClearances: boolean;
  clearancesCount: number;
  gridStyle: CroquiGridStyle;
  showDetail1200: boolean;
  layersMenuOpen: boolean;
  layerVisibility: CroquiLayerVisibility;
  manualSketchesCount: number;
  showManualSketches: boolean;
  actions: CroquiToolbarActions;
}

const CroquiBasemapBar = memo<CroquiBasemapBarProps>(({
  sunlightMode,
  basemapMode,
  isSatView,
  hasUpdateSatelliteProvider,
  satelliteProvider,
  satOpacity,
  satLoading,
  cadLoading,
  cadData,
  showPrunings,
  pruningsCount,
  showClearances,
  clearancesCount,
  gridStyle,
  showDetail1200,
  layersMenuOpen,
  layerVisibility,
  manualSketchesCount,
  showManualSketches,
  actions,
}) => (
  <div
    className={`croqui-bar-basemap shrink-0 border-b px-2 sm:px-3 py-1 flex flex-nowrap sm:flex-wrap items-center justify-between gap-2 text-xs overflow-x-auto whitespace-nowrap ${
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
          ['SATELLITE', Satellite, 'Satélite Decalque'],
          ['DUAL_SPLIT', Columns, 'Prancha Dupla (Sat + CAD)'],
          ['CAD_CLEAN', FileImage, 'CAD Branco Limpo'],
          ['STREETS_CAD', MapIcon, 'Ruas e Quadras (OSM)'],
          ['PURE_GRID', Grid, 'Grade Técnica Pura'],
        ] as const
      ).map(([id, Icon, label]) => (
        <button
          key={id}
          type="button"
          onClick={() => actions.selectBasemapMode(id)}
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
      {isSatView && (
        <div className="flex items-center gap-2 text-[11px]">
          {hasUpdateSatelliteProvider && (
            <div className="flex items-center gap-1">
              {(Object.keys(SATELLITE_PROVIDERS) as SatelliteProvider[]).map(
                (provId) => (
                  <button
                    key={provId}
                    type="button"
                    onClick={() => actions.updateSatelliteProvider(provId)}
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
              onChange={(e) => actions.updateSatOpacity(Number(e.target.value) / 100)}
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
            onClick={actions.loadCadBasemap}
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
          onChange={(e) => actions.toggleShowPrunings(e.target.checked)}
          className="accent-emerald-500"
        />
        Exibir Podas ({pruningsCount})
      </label>

      <label className="text-[11px] flex items-center gap-1 cursor-pointer">
        <input
          type="checkbox"
          checked={showClearances}
          onChange={(e) => actions.toggleShowClearances(e.target.checked)}
          className="accent-orange-500"
        />
        Exibir Afastamentos ({clearancesCount})
      </label>

      <label className="text-[11px] flex items-center gap-1 cursor-pointer">
        <input
          type="checkbox"
          checked={gridStyle !== 'OFF'}
          onChange={(e) => actions.toggleShowGrid(e.target.checked)}
          className="accent-amber-500"
        />
        Malha UTM
      </label>

      <label
        className="text-[11px] flex items-center gap-1 cursor-pointer"
        title="Exibe quadro ampliado Escala 1:200 (Muro, Calçada, Meio-Fio e Afastamentos)"
      >
        <input
          type="checkbox"
          checked={showDetail1200}
          onChange={(e) => actions.toggleShowDetail1200(e.target.checked)}
          className="accent-red-500"
        />
        Detalhe 1/200
      </label>

      {/* Menu Rápido de Camadas CAD */}
      <div className="relative">
        <button
          type="button"
          onClick={actions.toggleLayersMenu}
          className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 ${
            layersMenuOpen
              ? 'bg-sky-500 text-slate-950 border-sky-400'
              : 'border-slate-700 hover:border-sky-400'
          }`}
          title="Controlar visibilidade das camadas do Croqui"
        >
          <Layers className="w-3.5 h-3.5" />
          Camadas
        </button>
        {layersMenuOpen && (
          <div className="absolute right-0 mt-1 z-40 w-56 rounded-xl border border-slate-700 bg-slate-900 text-slate-100 p-2.5 space-y-1.5 text-[11px]">
            <div className="font-black text-sky-400 uppercase text-[10px] pb-1 border-b border-slate-700/70 flex items-center justify-between">
              <span>Camadas Visíveis</span>
              <button
                type="button"
                onClick={actions.closeLayersMenu}
                className="opacity-70 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {(
              [
                ['satellite', 'Imagem Satélite'],
                ['curbs', 'Meio-Fio / Vias'],
                ['network', 'Rede e Vãos'],
                ['dimensions', 'Cotas e Afastamentos'],
                ['buildingsAndFences', 'Edificações / Cercas'],
              ] as const
            ).map(([k, lbl]) => (
              <label
                key={k}
                className="flex items-center gap-2 cursor-pointer py-0.5"
              >
                <input
                  type="checkbox"
                  checked={layerVisibility[k]}
                  onChange={() => actions.toggleLayerVisibility(k)}
                  className="accent-sky-400"
                />
                <span>{lbl}</span>
              </label>
            ))}
          </div>
        )}
      </div>

      {manualSketchesCount > 0 && (
        <label className="text-[11px] flex items-center gap-1 cursor-pointer">
          <input
            type="checkbox"
            checked={showManualSketches}
            onChange={(e) => actions.toggleShowManualSketches(e.target.checked)}
            className="accent-sky-400"
          />
          Croqui Manual ({manualSketchesCount})
        </label>
      )}
    </div>
  </div>
));

interface CroquiTitleblockPanelProps {
  drawW: number;
  legendW: number;
  boardH: number;
  isLightPaper: boolean;
  textMain: string;
  project: Project;
  basemapMode: CroquiBasemapMode;
  counts: CroquiCountsSummary;
  points: SurveyPoint[];
  spansCount: number;
  fencesCount: number;
  pruningsCount: number;
  annotationsCount: number;
}

const CroquiTitleblockPanel = memo<CroquiTitleblockPanelProps>(({
  drawW,
  legendW,
  boardH,
  isLightPaper,
  textMain,
  project,
  basemapMode,
  counts,
  points,
  spansCount,
  fencesCount,
  pruningsCount,
  annotationsCount,
}) => {
  const ipLegend = useMemo(() => collectProjectLuminaireLegend(points), [points]);

  return (
    <g transform={`translate(${drawW}, 0)`} data-havoc-screen-legend="true">
      <rect
        x={0}
        y={0}
        width={legendW}
        height={boardH}
        fill={isLightPaper ? '#F1F5F9' : '#0F172A'}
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
        CROQUI GEORREFERENCIADO — ND 3.2
      </text>
      <text x={12} y={42} fontSize={9} fill={textMain} opacity={0.8}>
        {project.name.slice(0, 26)}
      </text>
      <text x={12} y={54} fontSize={8.2} fill={textMain} opacity={0.68}>
        {(() => {
          const mun = resolveProjectMunicipality(project);
          return mun
            ? `${mun.slice(0, 18)} • UTM ${project.utmZone}${project.utmHemisphere}`
            : `SIRGAS 2000 UTM ${project.utmZone}${project.utmHemisphere}`;
        })()}
      </text>
      <text x={12} y={66} fontSize={8} fill="#0284C7">
        Fundo:{' '}
        {basemapMode === 'SATELLITE'
          ? 'Satélite Decalque'
          : basemapMode === 'DUAL_SPLIT'
            ? 'Prancha Dupla (Sat+CAD)'
            : basemapMode === 'CAD_CLEAN'
              ? 'CAD Branco Limpo'
              : basemapMode === 'STREETS_CAD'
                ? 'Ruas / Quadras OSM'
                : 'Grade Técnica'}
      </text>

      <line x1={10} y1={76} x2={180} y2={76} stroke="#334155" />

      <text x={12} y={94} fontSize={9.5} fontWeight="bold" fill={textMain}>
        CONVENÇÃO DE CORES
      </text>

      <circle cx={20} cy={110} r={5.5} fill="#EF4444" />
      <text x={34} y={114} fontSize={9.2} fontWeight="bold" fill="#EF4444">
        VERMELHO: Implantar ({counts.IMPLANTAR})
      </text>

      <circle cx={20} cy={127} r={5.5} fill="#2563EB" />
      <text x={34} y={131} fontSize={9.2} fontWeight="bold" fill="#3B82F6">
        AZUL: Existente ({counts.EXISTENTE})
      </text>

      <circle cx={20} cy={144} r={5.5} fill="#16A34A" />
      <text x={34} y={148} fontSize={9.2} fontWeight="bold" fill="#22C55E">
        VERDE: Retirar ({counts.RETIRAR})
      </text>

      <circle cx={20} cy={161} r={5.5} fill="#F59E0B" />
      <text x={34} y={165} fontSize={9.2} fontWeight="bold" fill="#F59E0B">
        LARANJA: Deslocar ({counts.DESLOCAR})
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

      <circle cx={15} cy={502} r={3.6} fill="#0F172A" stroke="#FFFFFF" strokeWidth={0.8} />
      <circle cx={24} cy={502} r={3.6} fill="#EF4444" stroke="#FFFFFF" strokeWidth={0.8} />
      <circle cx={33} cy={502} r={3.6} fill="#16A34A" stroke="#FFFFFF" strokeWidth={0.8} />
      <text x={44} y={505} fontSize={7.6} fontWeight="600" fill={textMain}>
        Fly-Tap (Derivação no Vão)
      </text>

      <line x1={10} y1={511} x2={195} y2={511} stroke="#334155" />

      <text x={12} y={520} fontSize={9.2} fontWeight="bold" fill={textMain}>
        RESUMO DA REDE
      </text>
      <text x={12} y={537} fontSize={8.8} fill={textMain}>
        Postes: {points.length} un
      </text>
      <text x={12} y={553} fontSize={8.8} fill={textMain}>
        Vãos: {spansCount} ({counts.TOTAL_SPAN_M.toFixed(1)} m)
      </text>
      <text x={12} y={569} fontSize={8.8} fill={textMain}>
        Cercas (FAF/FAL): {fencesCount} un
      </text>
      <text x={12} y={585} fontSize={8.8} fill={CAD_COLORS.GREEN} fontWeight="bold">
        Podas: {pruningsCount} un
      </text>
      <text x={12} y={596} fontSize={8.8} fill={textMain}>
        Notas/Cotas: {annotationsCount}
      </text>
      {ipLegend.length > 0 && (
        <text x={12} y={602} fontSize={7.2} fill="#FACC15" fontWeight="bold">
          IP:{' '}
          {ipLegend
            .slice(0, 2)
            .map((l) => `${l.code}(${l.count})`)
            .join(' ')}
        </text>
      )}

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
      <text x={12} y={639} fontSize={6.5} fill="#94A3B8">
        Havoc • Brayan Silva &amp; Neudson Miranda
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
  );
});

interface CroquiBottomSpansBarProps {
  spans: NetworkSpan[];
  fences: FenceRecord[];
  annotations: CroquiAnnotation[];
  pointMap: Map<string, SurveyPoint>;
  onEditSpan: (sp: NetworkSpan) => void;
  onDeleteSpan: (id: string) => void | Promise<void>;
  onEditFence: (fn: FenceRecord) => void;
  onDeleteFence?: (id: string) => void | Promise<void>;
  onDeleteAnnotation: (id: string) => void | Promise<void>;
}

const CroquiBottomSpansBar = memo<CroquiBottomSpansBarProps>(({
  spans,
  fences,
  annotations,
  pointMap,
  onEditSpan,
  onDeleteSpan,
  onEditFence,
  onDeleteFence,
  onDeleteAnnotation,
}) => {
  if (spans.length === 0 && fences.length === 0 && annotations.length === 0) {
    return null;
  }

  return (
    <div className="croqui-bar-bottom px-3 py-1.5 border-t border-slate-800 bg-slate-900/90 flex items-center gap-2 overflow-x-auto text-[11px]">
      <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span className="font-bold shrink-0">Vãos (clique p/ editar cabos):</span>
      {spans.map((sp) => (
        <span
          key={sp.id}
          onClick={() => onEditSpan(sp)}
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
              void onDeleteSpan(sp.id);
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
          onClick={() => onEditFence(fn)}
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
                void onDeleteFence(fn.id);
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
            onClick={() => void onDeleteAnnotation(ann.id)}
            className="text-red-400 ml-0.5"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </span>
      ))}
    </div>
  );
});

interface FastRotationSliderProps {
  value: number;
  min: number;
  max: number;
  onLiveInput: (deg: number) => void;
  onCommit: (deg: number) => void;
  accentClass?: string;
  title?: string;
}

const FastRotationSlider = memo<FastRotationSliderProps>(
  ({
    value,
    min,
    max,
    onLiveInput,
    onCommit,
    accentClass = 'accent-sky-400',
    title,
  }) => {
    const [draft, setDraft] = useState<number>(value);
    const draggingRef = useRef(false);
    const rafRef = useRef<number | null>(null);
    const latestRef = useRef<number>(value);

    useEffect(() => {
      if (!draggingRef.current) {
        setDraft(value);
        latestRef.current = value;
      }
    }, [value]);

    useEffect(
      () => () => {
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      },
      [],
    );

    const scheduleLive = (deg: number) => {
      latestRef.current = deg;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        onLiveInput(latestRef.current);
      });
    };

    const flushCommit = (deg?: number) => {
      draggingRef.current = false;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const finalDeg = deg ?? latestRef.current;
      setDraft(finalDeg);
      onCommit(finalDeg);
    };

    return (
      <input
        type="range"
        min={min}
        max={max}
        value={draft}
        onPointerDown={() => {
          draggingRef.current = true;
        }}
        onTouchStart={() => {
          draggingRef.current = true;
        }}
        onInput={(e) => {
          const next = Number((e.target as HTMLInputElement).value);
          setDraft(next);
          scheduleLive(next);
        }}
        onChange={(e) => {
          const next = Number(e.target.value);
          setDraft(next);
          if (draggingRef.current) {
            scheduleLive(next);
          } else {
            flushCommit(next);
          }
        }}
        onPointerUp={() => flushCommit()}
        onMouseUp={() => flushCommit()}
        onTouchEnd={() => flushCommit()}
        onTouchCancel={() => flushCommit()}
        onBlur={() => {
          if (draggingRef.current) flushCommit();
        }}
        className={`w-24 ${accentClass}`}
        title={title}
      />
    );
  },
);

export const CroquiWorkspace: React.FC<CroquiWorkspaceProps> = memo(({
  project,
  points,
  spans,
  fences = [],
  annotations,
  prunings,
  clearances = [],
  manualSketches = [],
  dem = null,
  telemetry,
  sunlightMode,
  tabletRamSaverMode = false,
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
  onAddManualSketch,
  onUpdateManualSketch,
  onDeleteManualSketch,
  vectorDrawings = [],
  technicalSections = [],
  cemigBlocks = [],
  onAddVectorDrawing,
  onDeleteVectorDrawing,
  onAddTechnicalSection,
  onDeleteTechnicalSection,
  onAddCemigBlock,
  onUpdateCemigBlock,
  onDeleteCemigBlock,
  onUpdatePointBlockTransform,
  onOpenClearance,
  lastSpanTemplate = null,
  repeatLastSpanContinuous = false,
  onToggleRepeatLastSpanContinuous,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const mirrorSvgRef = useRef<SVGSVGElement | null>(null);
  const svgFrameRef = useRef<HTMLDivElement | null>(null);
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  const cameraStageRef = useRef<HTMLDivElement | null>(null);
  const mirrorCameraStageRef = useRef<HTMLDivElement | null>(null);
  const [canvasBox, setCanvasBox] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [isCanvasExpanded, setIsCanvasExpanded] = useState(false);
  const [showLegendOnScreen, setShowLegendOnScreen] = useState(false);
  const cameraLayerRef = useRef<SVGGElement | null>(null);
  const mirrorCameraLayerRef = useRef<SVGGElement | null>(null);
  const cameraPersistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const pointerStateRafRef = useRef<number | null>(null);
  const pendingPointerStateRef = useRef<{
    hasHover?: boolean;
    hover?: { x: number; y: number } | null;
    hasSnap?: boolean;
    snap?: MagneticSnapResult | null;
    rotating?: {
      type: 'MANUAL' | 'POLE' | 'GUY';
      id: string;
      anchorId?: string;
      deg: number;
    } | null;
    drawPts?: VectorDrawingPoint[];
    spanCurve?: {
      spanId: string;
      easting: number;
      northing: number;
      vertexIndex?: number;
    } | null;
  }>({});
  const flushPointerState = useCallback(() => {
    pointerStateRafRef.current = null;
    const pending = pendingPointerStateRef.current;
    pendingPointerStateRef.current = {};
    if (pending.hasHover) setHoverSvgPos(pending.hover ?? null);
    if (pending.hasSnap) setActiveSnap(pending.snap ?? null);
    if (pending.rotating !== undefined) setRotatingPreviewDeg(pending.rotating);
    if (pending.drawPts !== undefined) setActiveDrawPoints(pending.drawPts);
    if (pending.spanCurve !== undefined) setDraggingSpanCurvePos(pending.spanCurve);
  }, []);
  const schedulePointerState = useCallback(
    (patch: typeof pendingPointerStateRef.current) => {
      pendingPointerStateRef.current = {
        ...pendingPointerStateRef.current,
        ...patch,
      };
      if (pointerStateRafRef.current === null) {
        pointerStateRafRef.current = requestAnimationFrame(flushPointerState);
      }
    },
    [flushPointerState],
  );

  useEffect(() => {
    return () => {
      if (cameraPersistTimerRef.current) {
        clearTimeout(cameraPersistTimerRef.current);
        cameraPersistTimerRef.current = null;
      }
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (pointerStateRafRef.current !== null) {
        cancelAnimationFrame(pointerStateRafRef.current);
        pointerStateRafRef.current = null;
      }
    };
  }, []);
  const isInteractingRef = useRef(false);
  const setInteractingState = useCallback((active: boolean) => {
    if (isInteractingRef.current === active) return;
    isInteractingRef.current = active;
    if (viewportContainerRef.current) {
      viewportContainerRef.current.classList.toggle(
        'croqui-viewport-interacting',
        active,
      );
      viewportContainerRef.current.setAttribute(
        'data-croqui-interacting',
        active ? 'true' : 'false',
      );
    }
    const interactingAttr = active ? 'true' : 'false';
    const shapeAttr = active ? 'optimizeSpeed' : 'geometricPrecision';
    if (svgRef.current) {
      svgRef.current.setAttribute('data-interacting', interactingAttr);
      svgRef.current.setAttribute('shape-rendering', shapeAttr);
    }
    if (mirrorSvgRef.current) {
      mirrorSvgRef.current.setAttribute('data-interacting', interactingAttr);
      mirrorSvgRef.current.setAttribute('shape-rendering', shapeAttr);
    }
    if (active) beginAppInteraction();
    else endAppInteraction();
  }, []);
  const toolbarActionsRef = useRef<CroquiToolbarActions | null>(null);
  const toolbarActions = useMemo<CroquiToolbarActions>(
    () => ({
      selectTool: (id) => toolbarActionsRef.current?.selectTool(id),
      selectFenceWallShortcut: () => toolbarActionsRef.current?.selectFenceWallShortcut(),
      selectTreePruningShortcut: () => toolbarActionsRef.current?.selectTreePruningShortcut(),
      toggleSnap: () => toolbarActionsRef.current?.toggleSnap(),
      undo: () => toolbarActionsRef.current?.undo(),
      redo: () => toolbarActionsRef.current?.redo(),
      autoOrganizeLabels: () => toolbarActionsRef.current?.autoOrganizeLabels(),
      snapPolesToStreet: () => toolbarActionsRef.current?.snapPolesToStreet(),
      resetAllLabelOffsets: () => toolbarActionsRef.current?.resetAllLabelOffsets(),
      openQuantitativeModal: () => toolbarActionsRef.current?.openQuantitativeModal(),
      toggleBlocksDrawer: () => toolbarActionsRef.current?.toggleBlocksDrawer(),
      autoConnectSequence: () => toolbarActionsRef.current?.autoConnectSequence(),
      applyLengthOnlyOnEqualSpans: () => toolbarActionsRef.current?.applyLengthOnlyOnEqualSpans(),
      quickVoiceCapture: () => toolbarActionsRef.current?.quickVoiceCapture(),
      openClearance: () => toolbarActionsRef.current?.openClearance(),
      zoomOut: () => toolbarActionsRef.current?.zoomOut(),
      zoomIn: () => toolbarActionsRef.current?.zoomIn(),
      resetViewportFit: () => toolbarActionsRef.current?.resetViewportFit(),
      applyLabelScale: (scale) => toolbarActionsRef.current?.applyLabelScale(scale),
      applySymbolScale: (scale) => toolbarActionsRef.current?.applySymbolScale(scale),
      openSketchModal: () => toolbarActionsRef.current?.openSketchModal(),
      focusSheetFrame: (idx) => toolbarActionsRef.current?.focusSheetFrame(idx),
      toggleSheetView: () => toolbarActionsRef.current?.toggleSheetView(),
      cycleGridStyle: () => toolbarActionsRef.current?.cycleGridStyle(),
      openA4Modal: () => toolbarActionsRef.current?.openA4Modal(),
      exportDxf: () => toolbarActionsRef.current?.exportDxf(),
      captureSnapshot: () => toolbarActionsRef.current?.captureSnapshot(),
      selectBasemapMode: (mode) => toolbarActionsRef.current?.selectBasemapMode(mode),
      updateSatelliteProvider: (provider) => toolbarActionsRef.current?.updateSatelliteProvider(provider),
      updateSatOpacity: (opacity) => toolbarActionsRef.current?.updateSatOpacity(opacity),
      loadCadBasemap: () => toolbarActionsRef.current?.loadCadBasemap(),
      toggleShowPrunings: (checked) => toolbarActionsRef.current?.toggleShowPrunings(checked),
      toggleShowClearances: (checked) => toolbarActionsRef.current?.toggleShowClearances(checked),
      toggleShowGrid: (checked) => toolbarActionsRef.current?.toggleShowGrid(checked),
      toggleShowDetail1200: (checked) => toolbarActionsRef.current?.toggleShowDetail1200(checked),
      toggleLayersMenu: () => toolbarActionsRef.current?.toggleLayersMenu(),
      closeLayersMenu: () => toolbarActionsRef.current?.closeLayersMenu(),
      toggleLayerVisibility: (key) => toolbarActionsRef.current?.toggleLayerVisibility(key),
      toggleShowManualSketches: (checked) => toolbarActionsRef.current?.toggleShowManualSketches(checked),
    }),
    [],
  );
  const cameraRef = useRef<{ zoom: number; panDE: number; panDN: number }>({
    zoom: project.croquiSettings?.zoom ?? 1,
    panDE: project.croquiSettings?.panDE ?? 0,
    panDN: project.croquiSettings?.panDN ?? 0,
  });
  const dragOffsetRef = useRef<{
    dxSvg: number;
    dySvg: number;
    easting: number;
    northing: number;
    worldOffsetX: number;
    worldOffsetY: number;
    targetEl: Element | null;
  } | null>(null);
  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    startPanE: number;
    startPanN: number;
    startMidSvgX: number;
    startMidSvgY: number;
    startMidClientX: number;
    startMidClientY: number;
    startRect: RectLike;
    svgPerPxX: number;
    svgPerPxY: number;
    lastScale: number;
    lastDxSvg: number;
    lastDySvg: number;
  } | null>(null);
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheelScaleRef = useRef<number>(1);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startPanE: number;
    startPanN: number;
    svgPerPxX: number;
    svgPerPxY: number;
    lastDxSvg: number;
    lastDySvg: number;
    moved: boolean;
  } | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const justPannedOrZoomedRef = useRef(false);
  const poleDragRef = useRef<{
    active: boolean;
    pointId: string;
    startX: number;
    startY: number;
    origEasting: number;
    origNorthing: number;
    svgPerPxX: number;
    svgPerPxY: number;
    moved: boolean;
  } | null>(null);
  const pruningDragRef = useRef<{
    active: boolean;
    pruningId: string;
    startX: number;
    startY: number;
    origEasting: number;
    origNorthing: number;
    svgPerPxX: number;
    svgPerPxY: number;
    moved: boolean;
  } | null>(null);
  const justDraggedPoleRef = useRef(false);
  const justDraggedLabelRef = useRef(false);
  const justManipulatedBlockRef = useRef(false);
  const blockDragRef = useRef<{
    active: boolean;
    blockId: string;
    startX: number;
    startY: number;
    origEasting: number;
    origNorthing: number;
    svgPerPxX: number;
    svgPerPxY: number;
    moved: boolean;
  } | null>(null);
  const blockRotateRef = useRef<{
    active: boolean;
    targetType: 'MANUAL' | 'POLE' | 'GUY';
    targetId: string;
    anchorId?: string;
    centerX: number;
    centerY: number;
    startX: number;
    startY: number;
    pointerId?: number;
    latestDeg?: number;
    moved: boolean;
  } | null>(null);
  const TOUCH_DRAG_THRESHOLD_PX = 9;
  const wasDragGesture = (ev?: React.MouseEvent): boolean => {
    if (
      dragRef.current?.moved ||
      justPannedOrZoomedRef.current ||
      justDraggedPoleRef.current ||
      justDraggedLabelRef.current ||
      justManipulatedBlockRef.current
    ) {
      return true;
    }
    if (ev && pointerDownPosRef.current) {
      const dist = Math.hypot(
        ev.clientX - pointerDownPosRef.current.x,
        ev.clientY - pointerDownPosRef.current.y,
      );
      if (dist >= TOUCH_DRAG_THRESHOLD_PX) return true;
    }
    return false;
  };
  const freehandRef = useRef<{
    active: boolean;
    points: VectorDrawingPoint[];
  } | null>(null);
  const spanCurveDragRef = useRef<{
    active: boolean;
    spanId: string;
    easting: number;
    northing: number;
    vertexIndex?: number;
  } | null>(null);
  const labelDragRef = useRef<{
    active: boolean;
    key: string;
    startX: number;
    startY: number;
    origWorldOffsetX: number;
    origWorldOffsetY: number;
    baseWorldX: number;
    baseWorldY: number;
    svgPerPxX: number;
    svgPerPxY: number;
    activeSvgEl: SVGSVGElement | null;
    moved: boolean;
  } | null>(null);
  const latestLabelOffsetsRef = useRef<Record<string, LabelOffsetEntry>>(
    project.croquiSettings?.labelOffsets ?? {},
  );

  const [tool, setTool] = useState<ToolMode>('SELECT');
  const [blocksDrawerOpen, setBlocksDrawerOpen] = useState(false);
  const [blocksCategoryFilter, setBlocksCategoryFilter] = useState<'ALL' | CemigBlockCategory>('ALL');
  const [placingBlockKind, setPlacingBlockKind] = useState<CemigBlockKind>('TRAFO_TRIFASICO');
  const [placingBlockStatus, setPlacingBlockStatus] = useState<PoleStatus>('IMPLANTAR');
  const [selectedBlock, setSelectedBlock] = useState<{
    type: 'MANUAL' | 'POLE';
    id: string;
  } | null>(null);
  const [selectedLabelKey, setSelectedLabelKey] = useState<string | null>(null);
  const [selectedLabelTitle, setSelectedLabelTitle] = useState<string>('');
  const [draggingBlockPos, setDraggingBlockPos] = useState<{
    id: string;
    easting: number;
    northing: number;
  } | null>(null);
  const [rotatingPreviewDeg, setRotatingPreviewDeg] = useState<{
    type: 'MANUAL' | 'POLE' | 'GUY';
    id: string;
    anchorId?: string;
    deg: number;
  } | null>(null);
  const [drawLayer, setDrawLayer] = useState<VectorDrawingLayer>('MEIO_FIO_RUA');
  const [drawWidth, setDrawWidth] = useState<number>(3);
  const [drawColor, setDrawColor] = useState<string>('#2563EB');
  const [drawDashStyle, setDrawDashStyle] = useState<'SOLID' | 'DASHED'>('SOLID');
  const [showVectorDrawings, setShowVectorDrawings] = useState<boolean>(true);
  const [activeCurveSpanId, setActiveCurveSpanId] = useState<string | null>(null);
  const [draggingSpanCurvePos, setDraggingSpanCurvePos] = useState<{
    spanId: string;
    easting: number;
    northing: number;
    vertexIndex?: number;
  } | null>(null);
  const [activeDrawPoints, setActiveDrawPoints] = useState<VectorDrawingPoint[]>([]);
  const [hoverSvgPos, setHoverSvgPos] = useState<{ x: number; y: number } | null>(null);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [rotationSnap15, setRotationSnap15] = useState<boolean>(true);
  const [activeSnap, setActiveSnap] = useState<MagneticSnapResult | null>(null);
  const [crosshairRefPointId, setCrosshairRefPointId] = useState<string>('LAST');
  const [crosshairRadiusLock, setCrosshairRadiusLock] = useState<boolean>(false);
  const [crosshairRadiusM, setCrosshairRadiusM] = useState<string>('30');
  const [showDetail1200, setShowDetail1200] = useState<boolean>(
    project.croquiSettings?.showDetail1200 ?? false,
  );
  const [offsetWidthM, setOffsetWidthM] = useState<string>('9.0');
  const [offsetSide, setOffsetSide] = useState<'LEFT' | 'RIGHT'>('RIGHT');
  const [dimensionStartPt, setDimensionStartPt] = useState<{
    easting: number;
    northing: number;
  } | null>(null);
  const [textFontSize, setTextFontSize] = useState<number>(12);
  const [labelScale, setLabelScale] = useState<number>(() =>
    Math.max(0.7, Math.min(2.0, project.croquiSettings?.labelScale ?? 1)),
  );
  useEffect(() => {
    latestLabelOffsetsRef.current = project.croquiSettings?.labelOffsets ?? {};
  }, [project.croquiSettings?.labelOffsets]);
  useEffect(() => {
    const saved = project.croquiSettings?.labelScale;
    if (typeof saved === 'number' && Number.isFinite(saved)) {
      setLabelScale(Math.max(0.7, Math.min(2.0, saved)));
    } else {
      setLabelScale(1);
    }
  }, [project.id, project.croquiSettings?.labelScale]);
  const applyLabelScale = useCallback(
    (nextScale: number) => {
      const clamped = Math.max(0.7, Math.min(2.0, Number(nextScale.toFixed(2))));
      setLabelScale(clamped);
      onUpdateProjectCroquiSettings?.({ labelScale: clamped });
    },
    [onUpdateProjectCroquiSettings],
  );
  const [symbolScale, setSymbolScale] = useState<number>(() =>
    Math.max(0.5, Math.min(2.5, project.croquiSettings?.symbolScale ?? 1)),
  );
  useEffect(() => {
    const saved = project.croquiSettings?.symbolScale;
    if (typeof saved === 'number' && Number.isFinite(saved)) {
      setSymbolScale(Math.max(0.5, Math.min(2.5, saved)));
    } else {
      setSymbolScale(1);
    }
  }, [project.id, project.croquiSettings?.symbolScale]);
  const applySymbolScale = useCallback(
    (nextScale: number) => {
      const clamped = Math.max(0.5, Math.min(2.5, Number(nextScale.toFixed(2))));
      setSymbolScale(clamped);
      onUpdateProjectCroquiSettings?.({ symbolScale: clamped });
    },
    [onUpdateProjectCroquiSettings],
  );
  const [layersMenuOpen, setLayersMenuOpen] = useState<boolean>(false);
  const [layerVisibility, setLayerVisibility] = useState<CroquiLayerVisibility>({
    satellite: project.croquiSettings?.layerVisibility?.satellite ?? true,
    curbs: project.croquiSettings?.layerVisibility?.curbs ?? true,
    network: project.croquiSettings?.layerVisibility?.network ?? true,
    dimensions: project.croquiSettings?.layerVisibility?.dimensions ?? true,
    buildingsAndFences:
      project.croquiSettings?.layerVisibility?.buildingsAndFences ?? true,
  });
  const historyRef = useRef<CroquiHistoryManager>(new CroquiHistoryManager());
  const [, setHistoryTick] = useState(0);
  const bumpHistory = useCallback(() => setHistoryTick((t) => t + 1), []);
  const [draggingLabel, setDraggingLabel] = useState<{
    key: string;
    worldOffsetX: number;
    worldOffsetY: number;
  } | null>(null);
  const [sectionVertices, setSectionVertices] = useState<
    Array<{ easting: number; northing: number }>
  >([]);
  const [selectedSection, setSelectedSection] =
    useState<TechnicalSectionRecord | null>(null);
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
  const [spanStyleDraft, setSpanStyleDraft] = useState<SpanTracePreset>('MT_PROJ');
  const [spanLabelModeDraft, setSpanLabelModeDraft] = useState<SpanLabelMode>('FULL');
  const [spanCableMt, setSpanCableMt] = useState<string>(CEMIG_MT_CABLE_PRESETS[0]);
  const [spanCableBt, setSpanCableBt] = useState<string>(CEMIG_BT_CABLE_PRESETS[0]);
  const [spanBtTopology, setSpanBtTopology] = useState<'MULTIPLEXADA' | 'CONVENCIONAL'>('MULTIPLEXADA');
  const [spanNeutralHeightDraft, setSpanNeutralHeightDraft] = useState<string>('');
  const [freeTraceAnchor, setFreeTraceAnchor] = useState<{
    easting: number;
    northing: number;
    lat: number;
    lng: number;
    pointId?: string;
  } | null>(null);
  const [angleAlertBanner, setAngleAlertBanner] = useState<string | null>(null);
  const [fenceTypeDraft, setFenceTypeDraft] = useState<FenceType>('FAF');
  const [fenceWiresDraft, setFenceWiresDraft] = useState<number>(5);
  const [fenceStatusDraft, setFenceStatusDraft] = useState<PoleStatus>('EXISTENTE');
  const [fenceVertices, setFenceVertices] = useState<
    Array<{ easting: number; northing: number; pointId?: string }>
  >([]);
  const [editingFence, setEditingFence] = useState<FenceRecord | null>(null);
  const [showManualSketches, setShowManualSketches] = useState(true);
  const [sketchModalOpen, setSketchModalOpen] = useState(false);
  const [sketchTitleDraft, setSketchTitleDraft] = useState('');
  const [sketchLinkPointId, setSketchLinkPointId] = useState('');
  const [sketchLinkSpanId, setSketchLinkSpanId] = useState('');
  const [sketchNotesDraft, setSketchNotesDraft] = useState('');
  const sketchFileInputRef = useRef<HTMLInputElement | null>(null);

  // Dedicated High-Res Multi-Format (A1–A4, 300 DPI) & Real-Scale Auto-Pagination Export Modal
  const [a4ModalOpen, setA4ModalOpen] = useState(false);
  const [exportMode, setExportMode] = useState<'AUTO_SCALE' | 'MANUAL'>(
    project.croquiSettings?.exportMode ?? 'AUTO_SCALE',
  );
  const [realScaleDenom, setRealScaleDenom] = useState<RealEngineeringScale>(
    project.croquiSettings?.exportScaleDenom ?? 1000,
  );
  const [autoFormatRule, setAutoFormatRule] = useState<AutoSheetFormatRule>(
    project.croquiSettings?.exportFormatRule ?? 'AUTO',
  );
  const [selectedSheetIdx, setSelectedSheetIdx] = useState<number>(0);
  const [sheetViewEnabled, setSheetViewEnabled] = useState<boolean>(true);
  const [exportSheetOverride, setExportSheetOverride] =
    useState<SheetArticulationFrame | null>(null);
  const [exportProgressText, setExportProgressText] = useState<string>('');
  const [a4Format, setA4Format] = useState<CroquiSheetFormat>('A4');
  const [a4ScalePct, setA4ScalePct] = useState<number>(100);
  const [a4Orientation, setA4Orientation] = useState<'LANDSCAPE' | 'PORTRAIT'>('LANDSCAPE');
  const [a4MarginMm, setA4MarginMm] = useState<number>(10);
  const [a4IncludeStamp, setA4IncludeStamp] = useState<boolean>(true);
  const [includeKmlInPdf, setIncludeKmlInPdf] = useState<boolean>(true);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [showQuantitativeModal, setShowQuantitativeModal] = useState<boolean>(false);
  const [a4Busy, setA4Busy] = useState(false);
  const [editingSpan, setEditingSpan] = useState<NetworkSpan | null>(null);
  const [editSpanStatus, setEditSpanStatus] = useState<PoleStatus>('EXISTENTE');
  const [editSpanNet, setEditSpanNet] = useState<NetworkType>('MT_BT');
  const [editSpanStyle, setEditSpanStyle] = useState<SpanTracePreset | ''>('');
  const [editSpanLabelMode, setEditSpanLabelMode] = useState<SpanLabelMode>('FULL');
  const [editSpanMt, setEditSpanMt] = useState('');
  const [editSpanBt, setEditSpanBt] = useState('');
  const [editSpanBtTopology, setEditSpanBtTopology] = useState<'MULTIPLEXADA' | 'CONVENCIONAL'>('MULTIPLEXADA');
  const [editSpanManualLen, setEditSpanManualLen] = useState('');
  const [editSpanInstallType, setEditSpanInstallType] =
    useState<'AEREO' | 'SUBTERRANEO'>('AEREO');
  const [editSpanPavementCut, setEditSpanPavementCut] = useState<PavementCutType | ''>(
    '',
  );
  const [editSpanCrossing, setEditSpanCrossing] = useState('');
  const [editSpanLowestHeight, setEditSpanLowestHeight] = useState('');
  const [editSpanNeutralHeight, setEditSpanNeutralHeight] = useState('');
  const [editSpanInvertParallel, setEditSpanInvertParallel] = useState(false);
  const [editSpanDeadEndStart, setEditSpanDeadEndStart] = useState<'NONE' | 'MT' | 'BT' | 'BOTH'>('NONE');
  const [editSpanDeadEndEnd, setEditSpanDeadEndEnd] = useState<'NONE' | 'MT' | 'BT' | 'BOTH'>('NONE');
  const [editSpanVegInterference, setEditSpanVegInterference] = useState<
    'SEM_INTERFERENCIA' | 'PODA_LEVE' | 'PODA_PESADA_SUPRESSAO'
  >('SEM_INTERFERENCIA');
  const [editSpanBuildingClearance, setEditSpanBuildingClearance] =
    useState<BuildingClearanceAssessment>(createDefaultBuildingClearance());
  const [firstPoint, setFirstPoint] = useState<SurveyPoint | null>(null);
  const [textInput, setTextInput] = useState('');
  const [showGrid, setShowGrid] = useState(
    project.croquiSettings?.showGrid ?? true,
  );
  const [gridStyle, setGridStyle] = useState<CroquiGridStyle>(
    project.croquiSettings?.gridStyle ??
      (project.croquiSettings?.showGrid === false ? 'OFF' : 'SUBTLE'),
  );
  const cycleGridStyle = useCallback(() => {
    setGridStyle((prev) => {
      const next: CroquiGridStyle =
        prev === 'SUBTLE' ? 'CROSSES' : prev === 'CROSSES' ? 'OFF' : 'SUBTLE';
      const nextShow = next !== 'OFF';
      setShowGrid(nextShow);
      onUpdateProjectCroquiSettings?.({ gridStyle: next, showGrid: nextShow });
      return next;
    });
  }, [onUpdateProjectCroquiSettings]);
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
  const loadedSatCoverageRef = useRef<{
    bounds: UtmBounds;
    z: number;
    provider: SatelliteProvider;
  } | null>(null);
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
    setGridStyle(
      project.croquiSettings?.gridStyle ??
        (project.croquiSettings?.showGrid === false ? 'OFF' : 'SUBTLE'),
    );
    setShowPrunings(project.croquiSettings?.showPrunings ?? true);
    setShowClearances(project.croquiSettings?.showClearances ?? true);
    setShowDetail1200(project.croquiSettings?.showDetail1200 ?? false);
    setSatTiles([]);
    loadedSatCoverageRef.current = null;
    setCadData(null);
    setFirstPoint(null);
    setEditingSpan(null);
    setEditingFence(null);
    setCroquiVertices([]);
    setActiveDrawPoints([]);
    setSectionVertices([]);
    setHoverSvgPos(null);
    setSelectedSection(null);
    setSelectedBlock(null);
    setDraggingBlockPos(null);
    setRotatingPreviewDeg(null);
    setSelectedSheetIdx(0);
    setExportSheetOverride(null);
    setExportMode(project.croquiSettings?.exportMode ?? 'AUTO_SCALE');
    setRealScaleDenom(project.croquiSettings?.exportScaleDenom ?? 1000);
    setAutoFormatRule(project.croquiSettings?.exportFormatRule ?? 'AUTO');
    setLayerVisibility({
      satellite: project.croquiSettings?.layerVisibility?.satellite ?? true,
      curbs: project.croquiSettings?.layerVisibility?.curbs ?? true,
      network: project.croquiSettings?.layerVisibility?.network ?? true,
      dimensions: project.croquiSettings?.layerVisibility?.dimensions ?? true,
      buildingsAndFences:
        project.croquiSettings?.layerVisibility?.buildingsAndFences ?? true,
    });
    setDimensionStartPt(null);
    setActiveSnap(null);
    historyRef.current.clear();
    bumpHistory();
  }, [project.id]);

  const isExportingBoard = Boolean(exportSheetOverride || isExportingPdf);
  const { width: W, height: H } = useMemo(
    () =>
      computeCroquiResponsiveBoardSize(
        canvasBox.width,
        canvasBox.height,
        isExportingBoard,
      ),
    [canvasBox.width, canvasBox.height, isExportingBoard],
  );
  const LEGEND_W = isExportingBoard ? 205 : 0;
  const DRAW_W = W - LEGEND_W;
  const PAD = 68;

  useEffect(() => {
    const el = svgFrameRef.current;
    if (!el) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;

    const measureNow = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      if (nextW <= 0 || nextH <= 0) return;
      setCanvasBox((prev) =>
        prev.width === 0 ||
        prev.height === 0 ||
        Math.abs(prev.width - nextW) >= 6 ||
        Math.abs(prev.height - nextH) >= 6
          ? { width: nextW, height: nextH }
          : prev,
      );
    };

    const scheduleMeasure = () => {
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = null;
          measureNow();
        });
      }, 120);
    };

    measureNow();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(scheduleMeasure)
        : null;
    ro?.observe(el);
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('orientationchange', scheduleMeasure);
    return () => {
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      if (rafId !== null) cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('orientationchange', scheduleMeasure);
    };
  }, [isCanvasExpanded, basemapMode]);

  const isFreeDrawingTool =
    tool === 'DRAW_LINE' ||
    tool === 'DRAW_POLYLINE' ||
    tool === 'DRAW_POLYGON' ||
    tool === 'DRAW_FREEHAND' ||
    tool === 'ADD_SECTION' ||
    tool === 'ADD_DIMENSION' ||
    tool === 'PLACE_BLOCK' ||
    tool === 'ADD_TEXT';
  const isDrawingOrPlacingTool =
    isFreeDrawingTool ||
    tool === 'ADD_FENCE' ||
    tool === 'MANUAL_CROSSHAIR' ||
    tool === 'PULL_NETWORK' ||
    tool === 'FREE_TRACE';

  useEffect(() => {
    setHoverSvgPos(null);
    setActiveSnap(null);
    setDimensionStartPt(null);
    setFreeTraceAnchor(null);
  }, [tool]);

  const poleAngleValidations = useMemo(
    () => validateAllPoleAngles(points, spans),
    [points, spans],
  );

  const applyLastSpanTemplate = useCallback(() => {
    if (!lastSpanTemplate) return;
    const tpl = extractSpanReplicationTemplate(lastSpanTemplate);
    if (tpl.spanStyle) setSpanStyleDraft(tpl.spanStyle);
    setSpanStatus(tpl.status);
    setSpanNet(tpl.networkType);
    if (tpl.labelMode) setSpanLabelModeDraft(tpl.labelMode);
    if (tpl.cableMt) setSpanCableMt(tpl.cableMt);
    if (tpl.cableBt) setSpanCableBt(tpl.cableBt);
    if (tpl.btTopology) setSpanBtTopology(tpl.btTopology);
    setSpanNeutralHeightDraft(
      tpl.neutralHeightM !== undefined ? String(tpl.neutralHeightM) : '',
    );
  }, [lastSpanTemplate]);

  useEffect(() => {
    if (repeatLastSpanContinuous && lastSpanTemplate) {
      applyLastSpanTemplate();
    }
  }, [repeatLastSpanContinuous, lastSpanTemplate, applyLastSpanTemplate]);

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
      const liveT = getLiveTelemetry();
      const refLat = project.centerLat ?? telemetry?.lat ?? liveT.lat;
      const refLng = project.centerLng ?? telemetry?.lng ?? liveT.lng;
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

  const paginationPlan = useMemo(
    () =>
      planDynamicA4CorridorSheets({
        project,
        points,
        spans,
        prunings,
        clearances,
        preferredScaleDenom: realScaleDenom,
        sheetFormat: autoFormatRule,
        orientation: autoFormatRule === 'AUTO' ? 'LANDSCAPE' : a4Orientation,
        marginMm: a4MarginMm,
        includeCemigStamp: a4IncludeStamp,
      }),
    [
      project,
      points,
      spans,
      prunings,
      clearances,
      realScaleDenom,
      autoFormatRule,
      a4Orientation,
      a4MarginMm,
      a4IncludeStamp,
    ],
  );

  const safeSheetIdx = Math.max(
    0,
    Math.min(Math.max(0, paginationPlan.sheets.length - 1), selectedSheetIdx),
  );
  const activeSheet: SheetArticulationFrame | null =
    paginationPlan.sheets.length > 1 && sheetViewEnabled
      ? paginationPlan.sheets[safeSheetIdx] ?? null
      : null;

  const focusSheetFrame = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(
        0,
        Math.min(Math.max(0, paginationPlan.sheets.length - 1), nextIdx),
      );
      setSelectedSheetIdx(clamped);
      setSheetViewEnabled(true);
      setZoom(1);
      setPanUtm({ dE: 0, dN: 0 });
    },
    [paginationPlan.sheets.length],
  );

  // Enquadramento efetivo: quando houver múltiplas folhas articuladas e modo Folha ativo,
  // centraliza na folha atual (277m × 165m em 1:1.000) mantendo Zoom e Pan livres sobre ela.
  const effectiveBaseExtent = useMemo(() => {
    if (activeSheet && !exportSheetOverride) {
      return {
        minE: activeSheet.minE,
        maxE: activeSheet.maxE,
        minN: activeSheet.minN,
        maxN: activeSheet.maxN,
      };
    }
    return baseExtent;
  }, [activeSheet, exportSheetOverride, baseExtent]);

  // Synchronized EPSG:3857 Web Mercator <-> UTM <-> SVG projection (single shared viewport & worldToCanvas)
  const proj = useMemo(() => {
    const viewport = createCroquiViewport({
      baseExtent: effectiveBaseExtent,
      zoom,
      panDE: panUtm.dE,
      panDN: panUtm.dN,
      drawW: DRAW_W,
      drawH: H,
      pad: activeSheet && !exportSheetOverride ? 12 : PAD,
      utmZone: project.utmZone,
      utmHemisphere: project.utmHemisphere,
      exportSheetOverride,
    });

    const mercToSvg = (mx: number, my: number) =>
      mercatorToCanvas(mx, my, viewport);
    const toSvg = (e: number, n: number) => worldToCanvas(e, n, viewport);
    const toUtm = (x: number, y: number) => canvasToWorld(x, y, viewport);
    const visibleBounds = computeVisibleWorldBounds(viewport);
    const culledBounds = expandBounds(visibleBounds, 0.15);

    return {
      viewport,
      toSvg,
      toUtm,
      mercToSvg,
      scalePxPerM: viewport.scalePxPerM,
      visibleBounds,
      culledBounds,
      cx: viewport.cx,
      cy: viewport.cy,
    };
  }, [
    effectiveBaseExtent,
    activeSheet,
    zoom,
    panUtm,
    DRAW_W,
    H,
    PAD,
    project.utmZone,
    project.utmHemisphere,
    exportSheetOverride,
  ]);

  // Tamanho proporcional REAL dos símbolos dos postes em metros UTM do terreno:
  // raio equivalente a 2.2m no mundo UTM, limitado entre 4px (mín.) e 10px (máx.) na tela (raio nativo do símbolo = 9px).
  const poleRadiusPx = Math.max(4, Math.min(10, 2.2 * proj.scalePxPerM));
  const visualZoomScale = Number((poleRadiusPx / 9).toFixed(3));
  const effectiveSymbolScale = Number((visualZoomScale * symbolScale).toFixed(3));

  // Escala compacta proporcional dos blocos de informação / etiquetas:
  // acompanha diretamente o controle manual A- (70%) .. 1:1 .. A+ (200%) sem cobrir postes vizinhos.
  const worldInfoScale = Math.max(0.55, Math.min(1.12, proj.scalePxPerM / 6.2));
  const infoBlockScale = Number((worldInfoScale * labelScale).toFixed(3));

  // Keep mutable cameraRef synchronized with committed React state
  useEffect(() => {
    cameraRef.current = { zoom, panDE: panUtm.dE, panDN: panUtm.dN };
  }, [zoom, panUtm]);

  // Cleanup any active interaction or animation frame on unmount
  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
      if (isInteractingRef.current) {
        isInteractingRef.current = false;
        endAppInteraction();
      }
    };
  }, []);

  // Fetch & cache Satellite tiles (Google Hybrid/Sat or Esri) with generous full-res edge buffer
  useEffect(() => {
    const needsSatelliteTiles =
      (basemapMode === 'SATELLITE' || basemapMode === 'DUAL_SPLIT') &&
      layerVisibility.satellite;
    if (!needsSatelliteTiles) {
      loadedSatCoverageRef.current = null;
      setSatTiles((prev) => (prev.length > 0 ? [] : prev));
      setSatLoading(false);
      return;
    }
    if (isInteractingRef.current) return;

    const tilePadding = tabletRamSaverMode ? 1 : 2;
    const effectiveWidthPx = Math.min(DRAW_W, 960);
    const specs = computeSatelliteTileGrid(
      proj.visibleBounds,
      project.utmZone,
      project.utmHemisphere,
      effectiveWidthPx,
      satelliteProvider,
      tilePadding,
    );
    const targetZ = specs[0]?.z;
    const cov = loadedSatCoverageRef.current;
    if (
      cov &&
      cov.provider === satelliteProvider &&
      cov.z === targetZ &&
      isUtmBoundsContained(proj.visibleBounds, cov.bounds)
    ) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      if (isInteractingRef.current) return;
      setSatLoading(true);
      try {
        const cacheCap = tabletRamSaverMode ? 96 : 320;
        const loaded = await Promise.all(
          specs.map(async (sp) => {
            const dataUrl = await fetchTileAsDataUrl(sp.url, cacheCap);
            return { ...sp, dataUrl: dataUrl ?? sp.url };
          }),
        );
        if (!cancelled && loaded.length > 0) {
          let minE = Infinity;
          let maxE = -Infinity;
          let minN = Infinity;
          let maxN = -Infinity;
          for (const t of loaded) {
            if (t.nwEasting < minE) minE = t.nwEasting;
            if (t.seEasting > maxE) maxE = t.seEasting;
            if (t.seNorthing < minN) minN = t.seNorthing;
            if (t.nwNorthing > maxN) maxN = t.nwNorthing;
          }
          loadedSatCoverageRef.current = {
            bounds: { minE, maxE, minN, maxN },
            z: loaded[0].z,
            provider: satelliteProvider,
          };
          setSatTiles(loaded);
        }
      } finally {
        if (!cancelled) setSatLoading(false);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    basemapMode,
    layerVisibility.satellite,
    satelliteProvider,
    tabletRamSaverMode,
    points.length,
    project.utmZone,
    project.utmHemisphere,
    DRAW_W,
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

  const poleRenderMetaMap = useMemo(
    () => buildPoleRenderMetaMap(points),
    [points],
  );

  // Angles in UTM plane are invariant to zoom/pan so CompositePoleAttachments stays memoized
  const poleSpanAnglesMap = useMemo(() => {
    const out = new Map<
      string,
      { angles: number[]; deadEndAngles: number[]; btAngle?: number }
    >();
    for (const pt of points) {
      const angles: number[] = [];
      const deadEndAngles: number[] = [];
      let btAngle: number | undefined;
      for (const sp of spans) {
        if (sp.fromPointId !== pt.id && sp.toPointId !== pt.id) continue;
        const isStart = sp.fromPointId === pt.id;
        const otherCoord = isStart
          ? pointMap.get(sp.toPointId) ?? sp.endCoord
          : pointMap.get(sp.fromPointId) ?? sp.startCoord;
        if (!otherCoord) continue;
        const dE = otherCoord.easting - pt.easting;
        const dN = otherCoord.northing - pt.northing;
        const deg = (Math.atan2(-dN, dE) * 180) / Math.PI;
        angles.push(deg);
        const endMode = isStart ? sp.deadEndStart : sp.deadEndEnd;
        if ((endMode && endMode !== 'NONE') || pt.hasDeadEndArrows === true) {
          deadEndAngles.push(deg);
        }
        if (pt.btSectioningSpanId && pt.btSectioningSpanId === sp.id) {
          btAngle = deg;
        }
      }
      out.set(pt.id, { angles, deadEndAngles, btAngle });
    }
    return out;
  }, [points, spans, pointMap]);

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
        const ep = resolveSpanEndpoints(sp, pointMap);
        if (!ep) return null;
        const p1 = proj.toSvg(ep.start.easting, ep.start.northing);
        const p2 = proj.toSvg(ep.end.easting, ep.end.northing);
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
      DESLOCAR: points.filter((p) => p.status === 'DESLOCAR').length,
      TOTAL_SPAN_M: spans.reduce((acc, s) => acc + s.lengthM, 0),
    }),
    [points, spans],
  );

  // Render SVG (auto-fit englobando todos os pontos, vãos, cercas, rótulos e desenhos) to PNG
  const renderCroquiToPng = useCallback(
    (notifyUser: boolean) => {
      if (!svgRef.current) return;
      const svgEl = svgRef.current;
      const clone = svgEl.cloneNode(true) as SVGSVGElement;
      clone
        .querySelectorAll('[data-havoc-ui-only="true"], [data-havoc-screen-legend="true"]')
        .forEach((el) => el.remove());
      clone.querySelectorAll('[clip-path]').forEach((el) => {
        if (el.getAttribute('clip-path') === 'url(#croqui-draw-area)') {
          el.removeAttribute('clip-path');
        }
      });

      const boxes: BoundingBox2D[] = [];
      const addBox = (minX: number, minY: number, maxX: number, maxY: number) => {
        if (
          Number.isFinite(minX) &&
          Number.isFinite(minY) &&
          Number.isFinite(maxX) &&
          Number.isFinite(maxY)
        ) {
          boxes.push({ minX, minY, maxX, maxY });
        }
      };

      const savedOffsets = project.croquiSettings?.labelOffsets ?? {};
      const effLabelScale = Math.max(0.7, Math.min(2.0, labelScale || 1));

      for (const pt of points) {
        const p = proj.toSvg(pt.easting, pt.northing);
        addBox(p.x - 18, p.y - 18, p.x + 18, p.y + 18);
        const lay = labelLayouts.poleLayouts.get(pt.id);
        const off = savedOffsets[pt.id];
        if (off) {
          const baseW = lay ? lay.box.x2 - lay.box.x1 : 90;
          const baseH = lay ? lay.box.y2 - lay.box.y1 : 32;
          const halfW = (baseW * effLabelScale) / 2 + 8;
          const halfH = (baseH * effLabelScale) / 2 + 6;
          let lx = lay ? (lay.box.x1 + lay.box.x2) / 2 : p.x + 28;
          let ly = lay ? (lay.box.y1 + lay.box.y2) / 2 : p.y - 14;
          const dxM =
            off.manualOffsetUtmX ?? off.worldOffsetX ?? off.customOffsetUtmX ?? off.dE;
          const dyM =
            off.manualOffsetUtmY ?? off.worldOffsetY ?? off.customOffsetUtmY ?? off.dN;
          if (typeof dxM === 'number' && Number.isFinite(dxM)) {
            lx = p.x + dxM * proj.scalePxPerM;
          }
          if (typeof dyM === 'number' && Number.isFinite(dyM)) {
            ly = p.y - dyM * proj.scalePxPerM;
          }
          addBox(lx - halfW, ly - halfH, lx + halfW, ly + halfH);
        } else if (lay) {
          addBox(lay.box.x1 - 8, lay.box.y1 - 6, lay.box.x2 + 8, lay.box.y2 + 6);
        }
      }

      for (const sp of spans) {
        const ep = resolveSpanEndpoints(sp, pointMap);
        if (ep) {
          const p1 = proj.toSvg(ep.start.easting, ep.start.northing);
          const p2 = proj.toSvg(ep.end.easting, ep.end.northing);
          addBox(p1.x - 8, p1.y - 8, p1.x + 8, p1.y + 8);
          addBox(p2.x - 8, p2.y - 8, p2.x + 8, p2.y + 8);
        }
        if (sp.curveControlUtm) {
          const cp = proj.toSvg(sp.curveControlUtm.easting, sp.curveControlUtm.northing);
          addBox(cp.x - 8, cp.y - 8, cp.x + 8, cp.y + 8);
        }
        for (const v of sp.curveVerticesUtm ?? []) {
          const vp = proj.toSvg(v.easting, v.northing);
          addBox(vp.x - 6, vp.y - 6, vp.x + 6, vp.y + 6);
        }
        const slay = labelLayouts.spanLayouts.get(sp.id);
        if (slay) {
          addBox(slay.box.x1 - 8, slay.box.y1 - 6, slay.box.x2 + 8, slay.box.y2 + 6);
        }
      }

      for (const fn of fences) {
        const a = pointMap.get(fn.fromPointId);
        const b = pointMap.get(fn.toPointId);
        if (!a || !b) continue;
        const p1 = proj.toSvg(a.easting, a.northing);
        const p2 = proj.toSvg(b.easting, b.northing);
        addBox(p1.x - 6, p1.y - 6, p1.x + 6, p1.y + 6);
        addBox(p2.x - 6, p2.y - 6, p2.x + 6, p2.y + 6);
        const mx = (p1.x + p2.x) / 2;
        const my = (p1.y + p2.y) / 2;
        const estHalfW = Math.max(36, (`${fn.wireCount}${fn.fenceType} ${fn.lengthM.toFixed(1)}m`.length * 5.2) / 2 + 6);
        addBox(mx - estHalfW, my - 14, mx + estHalfW, my + 14);
      }

      if (showPrunings) {
        for (const pd of prunings) {
          const p = proj.toSvg(pd.easting, pd.northing);
          addBox(p.x - 14, p.y - 14, p.x + 14, p.y + 14);
          const play = labelLayouts.pruningLayouts.get(pd.id);
          if (play) {
            addBox(play.box.x1 - 6, play.box.y1 - 6, play.box.x2 + 6, play.box.y2 + 6);
          }
        }
      }

      for (const ann of annotations) {
        if (typeof ann.utmE !== 'number' || typeof ann.utmN !== 'number') continue;
        const p = proj.toSvg(ann.utmE, ann.utmN);
        const halfW = Math.max(24, ((ann.text?.length ?? 8) * 5.4) / 2 + 6);
        addBox(p.x - halfW, p.y - 14, p.x + halfW, p.y + 14);
      }

      for (const vd of vectorDrawings) {
        for (const v of vd.points ?? []) {
          const p = proj.toSvg(v.easting, v.northing);
          addBox(p.x - 6, p.y - 6, p.x + 6, p.y + 6);
        }
      }

      for (const blk of cemigBlocks) {
        const p = proj.toSvg(blk.easting, blk.northing);
        addBox(p.x - 24, p.y - 24, p.x + 24, p.y + 24);
      }

      // Incorpora bounding box real dos rótulos <text>/<rect> renderizados fora de basemap/UI
      try {
        const liveNodes = svgEl.querySelectorAll('text, rect');
        liveNodes.forEach((node) => {
          if (
            node.closest(
              '[data-havoc-basemap="true"], [data-havoc-ui-only="true"], [data-havoc-screen-legend="true"]',
            )
          ) {
            return;
          }
          if (typeof (node as SVGGraphicsElement).getBBox === 'function') {
            const bb = (node as SVGGraphicsElement).getBBox();
            if (
              bb &&
              bb.width > 0 &&
              bb.height > 0 &&
              bb.width < W * 2 &&
              bb.height < H * 2
            ) {
              addBox(bb.x - 2, bb.y - 2, bb.x + bb.width + 2, bb.y + bb.height + 2);
            }
          }
        });
      } catch {
        // getBBox pode falhar em ambientes headless/jsdom
      }

      const fittedViewBox = mergeBoundingBoxesWithPadding(boxes, {
        paddingRatio: CROQUI_AUTOFIT_PADDING_RATIO,
        minPad: CROQUI_AUTOFIT_MIN_PAD_PX,
        minSpan: 120,
      });

      const vbX = fittedViewBox ? fittedViewBox.x : 0;
      const vbY = fittedViewBox ? fittedViewBox.y : 0;
      const vbW = fittedViewBox ? fittedViewBox.width : W;
      const vbH = fittedViewBox ? fittedViewBox.height : H;

      clone.setAttribute('viewBox', `${vbX} ${vbY} ${vbW} ${vbH}`);
      clone.setAttribute('width', String(Math.round(vbW)));
      clone.setAttribute('height', String(Math.round(vbH)));

      const bgColor = svgEl.style?.background || '#0F172A';
      const xml = new XMLSerializer().serializeToString(clone);
      const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const targetLongSide = !notifyUser
          ? 1200
          : isInteractingRef.current || tabletRamSaverMode
            ? 1500
            : 2200;
        const longSide = Math.max(1, vbW, vbH);
        const exportScale = Math.min(3, Math.max(1.5, targetLongSide / longSide));
        canvas.width = Math.max(1, Math.round(vbW * exportScale));
        canvas.height = Math.max(1, Math.round(vbH * exportScale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const png = canvas.toDataURL('image/png');
          onSaveCroquiSnapshot(png);
          if (notifyUser) {
            setSnapshotStatus('Croqui georreferenciado salvo para PDF/DOCX!');
            setTimeout(() => setSnapshotStatus(''), 3000);
          }
        }
        canvas.width = 0;
        canvas.height = 0;
        img.src = '';
        URL.revokeObjectURL(url);
      };
      img.onerror = () => {
        img.src = '';
        URL.revokeObjectURL(url);
      };
      img.src = url;
    },
    [
      H,
      W,
      annotations,
      cemigBlocks,
      fences,
      labelLayouts,
      labelScale,
      onSaveCroquiSnapshot,
      pointMap,
      points,
      proj,
      project.croquiSettings?.labelOffsets,
      prunings,
      showPrunings,
      spans,
      tabletRamSaverMode,
      vectorDrawings,
    ],
  );

  // Silent auto-snapshot so PDF/DOCX export always carries the active background & prunings
  // Debounced at 2200ms and detached from pan/zoom to keep tablet gestures smooth.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (isInteractingRef.current) return;
      renderCroquiToPng(false);
    }, 2200);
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
    project.croquiSettings?.labelOffsets,
    labelScale,
    renderCroquiToPng,
  ]);

  const SPAN_PRESETS: Record<
    SpanTracePreset,
    {
      label: string;
      status: PoleStatus;
      net: NetworkType;
      mt?: string;
      bt?: string;
    }
  > = {
    MT_EXIST: {
      label: 'MT Existente',
      status: 'EXISTENTE',
      net: 'MT',
      mt: '3x1/0 AWG CAA',
    },
    MT_PROJ: {
      label: 'MT Projetada',
      status: 'IMPLANTAR',
      net: 'MT',
      mt: '3x1/0 AWG CAA',
    },
    MT_RETIRAR: {
      label: 'MT a Retirar',
      status: 'RETIRAR',
      net: 'MT',
      mt: '3x2 AWG CAA',
    },
    BT_MUX: {
      label: 'BT Multiplexada',
      status: 'IMPLANTAR',
      net: 'BT',
      bt: '3x50+70mm² MUX',
    },
    REDE_IP: {
      label: 'Rede IP',
      status: 'IMPLANTAR',
      net: 'IP',
      bt: '2x16+25mm² MUX IP',
    },
    ESTAI: {
      label: 'Estai / Âncora',
      status: 'IMPLANTAR',
      net: 'MT',
      mt: 'Cabo Aço 3/8" Estai',
    },
  };

  const applySpanDraftPreset = (preset: SpanTracePreset) => {
    const cfg = SPAN_PRESETS[preset];
    setSpanStyleDraft(preset);
    setSpanStatus(cfg.status);
    setSpanNet(cfg.net);
    if (cfg.mt) setSpanCableMt(cfg.mt);
    if (cfg.bt) setSpanCableBt(cfg.bt);
  };

  const applyEditSpanPreset = (preset: SpanTracePreset) => {
    const cfg = SPAN_PRESETS[preset];
    setEditSpanStyle(preset);
    setEditSpanStatus(cfg.status);
    setEditSpanNet(cfg.net);
    if (cfg.mt) setEditSpanMt(cfg.mt);
    if (cfg.bt) setEditSpanBt(cfg.bt);
  };

  const openSpanEditor = useCallback((sp: NetworkSpan) => {
    const resolved = resolveSpanCables(sp);
    setEditingSpan(sp);
    setEditSpanStatus(sp.status);
    setEditSpanNet(sp.networkType);
    setEditSpanStyle(sp.spanStyle ?? '');
    setEditSpanLabelMode(sp.labelMode ?? 'FULL');
    setEditSpanMt(
      sp.cableMt && isCableToBeDefined(sp.cableMt)
        ? CABLE_TBD_VALUE
        : resolved.mt || (sp.networkType === 'BT' ? 'Sem MT' : CEMIG_MT_CABLE_PRESETS[0]),
    );
    setEditSpanBt(
      sp.cableBt && isCableToBeDefined(sp.cableBt)
        ? CABLE_TBD_VALUE
        : resolved.bt || (sp.networkType === 'MT' ? 'Sem BT' : CEMIG_BT_CABLE_PRESETS[0]),
    );
    setEditSpanBtTopology(resolveSpanBtTopology(sp) ?? 'MULTIPLEXADA');
    setEditSpanManualLen(
      sp.manualLengthM !== undefined && sp.manualLengthM > 0
        ? String(sp.manualLengthM)
        : '',
    );
    setEditSpanInstallType(sp.installationType ?? 'AEREO');
    setEditSpanPavementCut(sp.pavementCutType ?? '');
    setEditSpanCrossing(sp.crossingType ?? '');
    setEditSpanLowestHeight(
      sp.lowestCableHeightM !== undefined ? String(sp.lowestCableHeightM) : '',
    );
    setEditSpanNeutralHeight(
      sp.neutralHeightM !== undefined ? String(sp.neutralHeightM) : '',
    );
    setEditSpanInvertParallel(Boolean(sp.invertParallelOrder));
    setEditSpanDeadEndStart(sp.deadEndStart ?? 'NONE');
    setEditSpanDeadEndEnd(sp.deadEndEnd ?? 'NONE');
    setEditSpanVegInterference(sp.vegetationInterference ?? 'SEM_INTERFERENCIA');
    setEditSpanBuildingClearance(
      sp.buildingClearance ?? createDefaultBuildingClearance(),
    );
  }, []);

  const handleSaveSpanEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSpan) return;
    const parsedManual = Number(editSpanManualLen);
    const parsedLowest = Number(editSpanLowestHeight);
    const parsedNeutral = Number(editSpanNeutralHeight);
    const updated: NetworkSpan = {
      ...editingSpan,
      status: editSpanStatus,
      networkType: editSpanNet,
      spanStyle: editSpanStyle || undefined,
      labelMode: editSpanLabelMode,
      cableMt: editSpanNet === 'BT' || editSpanNet === 'IP' ? 'Sem MT' : editSpanMt.trim(),
      cableBt: editSpanNet === 'MT' ? 'Sem BT' : editSpanBt.trim(),
      btTopology: editSpanNet === 'BT' || editSpanNet === 'MT_BT' ? editSpanBtTopology : undefined,
      cableType: buildCombinedCableType(editSpanNet, editSpanMt, editSpanBt),
      manualLengthM:
        editSpanManualLen.trim() && Number.isFinite(parsedManual) && parsedManual > 0
          ? Number(parsedManual.toFixed(2))
          : undefined,
      installationType: editSpanInstallType,
      pavementCutType:
        editSpanInstallType === 'SUBTERRANEO' && editSpanPavementCut
          ? editSpanPavementCut
          : undefined,
      crossingType: editSpanCrossing.trim() || undefined,
      lowestCableHeightM:
        editSpanLowestHeight.trim() && Number.isFinite(parsedLowest) && parsedLowest > 0
          ? Number(parsedLowest.toFixed(2))
          : undefined,
      neutralHeightM:
        editSpanNeutralHeight.trim() && Number.isFinite(parsedNeutral) && parsedNeutral > 0
          ? Number(parsedNeutral.toFixed(2))
          : undefined,
      invertParallelOrder: editSpanNet === 'MT_BT' && editSpanInvertParallel ? true : undefined,
      deadEndStart: editSpanDeadEndStart !== 'NONE' ? editSpanDeadEndStart : undefined,
      deadEndEnd: editSpanDeadEndEnd !== 'NONE' ? editSpanDeadEndEnd : undefined,
      vegetationInterference:
        editSpanVegInterference === 'SEM_INTERFERENCIA'
          ? undefined
          : editSpanVegInterference,
      buildingClearance: editSpanBuildingClearance.enabled
        ? editSpanBuildingClearance
        : undefined,
    };
    await onUpdateSpan(updated);
    setEditingSpan(null);
  };

  const handleApplyLengthOnlyOnEqualSpans = async () => {
    const changes = computeDeduplicatedSpanLabelModes(spans, points);
    if (changes.length === 0) {
      setSnapshotStatus('Vãos já estão otimizados com "Somente Metragem".');
      setTimeout(() => setSnapshotStatus(''), 2500);
      return;
    }
    const spanById = new Map(spans.map((s) => [s.id, s]));
    for (const ch of changes) {
      const sp = spanById.get(ch.spanId);
      if (sp) {
        await onUpdateSpan({ ...sp, labelMode: ch.labelMode });
      }
    }
    setSnapshotStatus(
      `Modo "Somente Metragem" aplicado em ${changes.length} vão(s)!`,
    );
    setTimeout(() => setSnapshotStatus(''), 3000);
  };

  const createSpanWithValidation = async (
    start: { easting: number; northing: number; lat: number; lng: number; pointId?: string },
    end: { easting: number; northing: number; lat: number; lng: number; pointId?: string },
  ) => {
    const len = Number(utmDistanceM(start, end).toFixed(2));
    if (len < 0.2) return;
    const isOpen = !start.pointId || !end.pointId;
    const parsedNeutral = Number(spanNeutralHeightDraft);
    const newSpan: NetworkSpan = {
      id: `span-${Date.now()}-${Math.round(Math.random() * 999)}`,
      projectId: project.id,
      fromPointId: start.pointId ?? `open-s-${Date.now()}`,
      toPointId: end.pointId ?? `open-e-${Date.now()}`,
      status: spanStatus,
      networkType: spanNet,
      spanStyle: spanStyleDraft,
      labelMode: spanLabelModeDraft,
      cableMt: spanNet === 'BT' || spanNet === 'IP' ? 'Sem MT' : spanCableMt,
      cableBt: spanNet === 'MT' ? 'Sem BT' : spanCableBt,
      btTopology: spanNet === 'BT' || spanNet === 'MT_BT' ? spanBtTopology : undefined,
      cableType: buildCombinedCableType(spanNet, spanCableMt, spanCableBt),
      lengthM: len,
      neutralHeightM:
        spanNeutralHeightDraft.trim() && Number.isFinite(parsedNeutral) && parsedNeutral > 0
          ? Number(parsedNeutral.toFixed(2))
          : undefined,
      isOpenEnded: isOpen || undefined,
      startCoord: !start.pointId
        ? {
            lat: Number(start.lat.toFixed(7)),
            lng: Number(start.lng.toFixed(7)),
            easting: Number(start.easting.toFixed(3)),
            northing: Number(start.northing.toFixed(3)),
          }
        : undefined,
      endCoord: !end.pointId
        ? {
            lat: Number(end.lat.toFixed(7)),
            lng: Number(end.lng.toFixed(7)),
            easting: Number(end.easting.toFixed(3)),
            northing: Number(end.northing.toFixed(3)),
          }
        : undefined,
      createdAt: new Date().toISOString(),
    };
    await onAddSpan(newSpan);
    historyRef.current.push({ type: 'ADD_SPAN', span: newSpan });
    bumpHistory();
    const validations = validateAllPoleAngles(points, [...spans, newSpan]);
    const touchedIds = [start.pointId, end.pointId].filter((id): id is string => Boolean(id));
    const breached = touchedIds.map((id) => validations.get(id)).find((v) => v?.exceedsLimit);
    if (breached) {
      setAngleAlertBanner(`${breached.message} ${breached.recommendation}`);
    } else {
      setAngleAlertBanner(null);
    }
  };

  const handlePoleClick = async (pt: SurveyPoint) => {
    if (tool === 'SELECT') {
      setSelectedBlock({ type: 'POLE', id: pt.id });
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
      await createSpanWithValidation(
        { ...firstPoint, pointId: firstPoint.id },
        { ...pt, pointId: pt.id },
      );
      setFirstPoint(null);
      return;
    }

    if (tool === 'PULL_NETWORK') {
      if (!firstPoint) {
        setFirstPoint(pt);
        return;
      }
      if (firstPoint.id === pt.id) {
        return;
      }
      await createSpanWithValidation(
        { ...firstPoint, pointId: firstPoint.id },
        { ...pt, pointId: pt.id },
      );
      setFirstPoint(pt);
      return;
    }

    if (tool === 'FREE_TRACE') {
      const ptAnchor = {
        easting: pt.easting,
        northing: pt.northing,
        lat: pt.lat,
        lng: pt.lng,
        pointId: pt.id,
      };
      if (!freeTraceAnchor) {
        setFreeTraceAnchor(ptAnchor);
        return;
      }
      if (freeTraceAnchor.pointId === pt.id) return;
      await createSpanWithValidation(freeTraceAnchor, ptAnchor);
      setFreeTraceAnchor(ptAnchor);
      return;
    }

    if (tool === 'ADD_FENCE') {
      setFenceVertices((prev) => [
        ...prev,
        { easting: pt.easting, northing: pt.northing, pointId: pt.id },
      ]);
      return;
    }

    if (tool === 'ADD_DIMENSION') {
      const startPt = dimensionStartPt ?? (firstPoint ? { easting: firstPoint.easting, northing: firstPoint.northing } : null);
      if (!startPt) {
        setFirstPoint(pt);
        setDimensionStartPt({ easting: pt.easting, northing: pt.northing });
        return;
      }
      const dist = utmDistanceM(startPt, pt);
      if (dist < 0.05) {
        setFirstPoint(null);
        setDimensionStartPt(null);
        return;
      }
      const newAnn: CroquiAnnotation = {
        id: `ann-${Date.now()}`,
        projectId: project.id,
        type: 'DIMENSION',
        lat: startPt.easting,
        lng: startPt.northing,
        lat2: pt.easting,
        lng2: pt.northing,
        text: `${dist.toFixed(2)} m`,
        colorHex: '#F59E0B',
        createdAt: new Date().toISOString(),
      };
      await onAddAnnotation(newAnn);
      historyRef.current.push({ type: 'ADD_ANNOTATION', annotation: newAnn });
      bumpHistory();
      setFirstPoint(null);
      setDimensionStartPt(null);
    }
  };

  const fenceDraftTotalLengthM = useMemo(() => {
    let total = 0;
    for (let i = 0; i < fenceVertices.length - 1; i++) {
      total += utmDistanceM(fenceVertices[i], fenceVertices[i + 1]);
    }
    return Number(total.toFixed(2));
  }, [fenceVertices]);

  const handleFinishContinuousFence = async () => {
    if (fenceVertices.length < 2 || !onAddFence) return;
    const first = fenceVertices[0];
    const last = fenceVertices[fenceVertices.length - 1];
    const newFence: FenceRecord = {
      id: `fence-${Date.now()}`,
      projectId: project.id,
      fromPointId: first.pointId ?? 'FREE_START',
      toPointId: last.pointId ?? 'FREE_END',
      vertices: fenceVertices.map((v) => ({
        easting: Number(v.easting.toFixed(3)),
        northing: Number(v.northing.toFixed(3)),
      })),
      fenceType: fenceTypeDraft,
      wireCount: fenceWiresDraft,
      status: fenceStatusDraft,
      lengthM: fenceDraftTotalLengthM,
      createdAt: new Date().toISOString(),
    };
    await onAddFence(newFence);
    historyRef.current.push({ type: 'ADD_FENCE', fence: newFence });
    bumpHistory();
    setFenceVertices([]);
  };

  const handleUploadManualSketch = async (file: File) => {
    if (!onAddManualSketch) return;
    const dataUrl = await readFileAsDataUrl(file);
    const linkedPt = points.find((p) => p.id === sketchLinkPointId);
    const anchorE = linkedPt?.easting ?? proj.cx;
    const anchorN = linkedPt?.northing ?? proj.cy;
    await onAddManualSketch({
      id: `sk-${Date.now()}`,
      projectId: project.id,
      title: sketchTitleDraft.trim() || file.name.replace(/\.[^.]+$/, ''),
      dataUrl,
      thumbnailDataUrl: dataUrl,
      linkedPointId: sketchLinkPointId || undefined,
      linkedSpanId: sketchLinkSpanId || undefined,
      overlayEnabled: true,
      opacity: 0.55,
      anchorEasting: Number(anchorE.toFixed(3)),
      anchorNorthing: Number(anchorN.toFixed(3)),
      widthM: 80,
      heightM: 60,
      rotationDeg: 0,
      notes: sketchNotesDraft.trim() || undefined,
      createdAt: new Date().toISOString(),
    });
    setSketchTitleDraft('');
    setSketchNotesDraft('');
  };

  const labelOffsets = project.croquiSettings?.labelOffsets ?? {};

  const getEffectiveLabelWorldOffset = (key: string) => {
    if (draggingLabel && draggingLabel.key === key) {
      return {
        worldOffsetX: draggingLabel.worldOffsetX,
        worldOffsetY: draggingLabel.worldOffsetY,
        hasCustomOffset: true,
      };
    }
    return resolveLabelWorldOffset(labelOffsets[key], proj.scalePxPerM);
  };

  const resolveLabelPosition = (
    baseWorldX: number,
    baseWorldY: number,
    defaultCanvasDx: number,
    defaultCanvasDy: number,
    key: string,
  ) => {
    const eff = getEffectiveLabelWorldOffset(key);
    return resolveAnchoredLabelCanvasPos(
      baseWorldX,
      baseWorldY,
      defaultCanvasDx,
      defaultCanvasDy,
      eff.hasCustomOffset
        ? { worldOffsetX: eff.worldOffsetX, worldOffsetY: eff.worldOffsetY }
        : undefined,
      proj.viewport,
    );
  };

  const resetAllLabelOffsets = () => {
    onUpdateProjectCroquiSettings?.({ labelOffsets: {} });
  };

  const getLabelStyle = (key: string): { align?: CroquiTextAlign; rotation?: number } => {
    const entry = labelOffsets[key];
    return {
      align:
        entry?.align === 'left' || entry?.align === 'center' || entry?.align === 'right'
          ? entry.align
          : undefined,
      rotation:
        typeof entry?.rotation === 'number' && Number.isFinite(entry.rotation)
          ? entry.rotation
          : undefined,
    };
  };

  const updateLabelStyle = (
    key: string,
    patch: { align?: CroquiTextAlign; rotation?: number | undefined },
  ) => {
    const prevEntry = latestLabelOffsetsRef.current[key] ?? {};
    const nextEntry: LabelOffsetEntry = {
      ...prevEntry,
      ...patch,
    };
    if (patch.rotation === undefined && 'rotation' in patch) {
      delete nextEntry.rotation;
    }
    const nextOffsets: Record<string, LabelOffsetEntry> = {
      ...latestLabelOffsetsRef.current,
      [key]: nextEntry,
    };
    latestLabelOffsetsRef.current = nextOffsets;
    onUpdateProjectCroquiSettings?.({ labelOffsets: nextOffsets });
  };

  const resetSingleLabelOffset = (key: string) => {
    const nextOffsets = { ...latestLabelOffsetsRef.current };
    delete nextOffsets[key];
    latestLabelOffsetsRef.current = nextOffsets;
    onUpdateProjectCroquiSettings?.({ labelOffsets: nextOffsets });
  };

  const selectLabelForEdit = (key: string, title: string) => {
    if (tool !== 'SELECT' || !onUpdateProjectCroquiSettings) return;
    setSelectedBlock(null);
    setSelectedLabelKey(key);
    setSelectedLabelTitle(title);
  };

  const startLabelDrag = (
    ev: React.PointerEvent,
    key: string,
    defaultCanvasDx = 0,
    defaultCanvasDy = 0,
    baseWorldX = 0,
    baseWorldY = 0,
  ) => {
    if (tool !== 'SELECT' || !onUpdateProjectCroquiSettings) return;
    ev.stopPropagation();
    const ownerSvg =
      (ev.currentTarget as SVGElement).ownerSVGElement || svgRef.current;
    try {
      ownerSvg?.setPointerCapture?.(ev.pointerId);
    } catch {
      // Ignore synthetic events where pointerId cannot be captured
    }
    const eff = getEffectiveLabelWorldOffset(key);
    const startWorld = eff.hasCustomOffset
      ? { worldOffsetX: eff.worldOffsetX, worldOffsetY: eff.worldOffsetY }
      : canvasDeltaToWorldOffset(defaultCanvasDx, defaultCanvasDy, proj.viewport);
    const unitDelta = ownerSvg
      ? clientDeltaToSvgDelta(ownerSvg, 1, 1, W, H)
      : { dx: 1, dy: 1 };
    labelDragRef.current = {
      active: true,
      key,
      startX: ev.clientX,
      startY: ev.clientY,
      origWorldOffsetX: startWorld.worldOffsetX,
      origWorldOffsetY: startWorld.worldOffsetY,
      baseWorldX,
      baseWorldY,
      svgPerPxX: unitDelta.dx,
      svgPerPxY: unitDelta.dy,
      activeSvgEl: ownerSvg,
      moved: false,
    };
  };

  const mapStrokeColorForBg = (colorHex: string, lightPaper: boolean) => {
    const upper = colorHex.toUpperCase();
    if (lightPaper && (upper === '#F8FAFC' || upper === '#FFFFFF' || upper === '#E2E8F0')) {
      return '#0F172A';
    }
    if (!lightPaper && (upper === '#0F172A' || upper === '#000000' || upper === '#1E293B')) {
      return '#F8FAFC';
    }
    return colorHex;
  };

  const makeVectorPt = (easting: number, northing: number): VectorDrawingPoint => {
    const ll = utmToLatLng(easting, northing, project.utmZone, project.utmHemisphere);
    return {
      easting: Number(easting.toFixed(3)),
      northing: Number(northing.toFixed(3)),
      lat: Number(ll.lat.toFixed(7)),
      lng: Number(ll.lng.toFixed(7)),
    };
  };

  const saveVectorStroke = async (
    strokeTool: VectorDrawingTool,
    pts: VectorDrawingPoint[],
    closed = false,
  ) => {
    if (!onAddVectorDrawing || pts.length < 2) return;
    const newStroke: VectorDrawingStroke = {
      id: `vdraw-${Date.now()}-${Math.round(Math.random() * 999)}`,
      projectId: project.id,
      layer: drawLayer,
      tool: strokeTool,
      colorHex: drawColor,
      strokeWidth: drawWidth,
      dashStyle: drawDashStyle,
      closed,
      points: pts,
      createdAt: new Date().toISOString(),
    };
    await onAddVectorDrawing(newStroke);
    historyRef.current.push({ type: 'ADD_VECTOR', stroke: newStroke });
    bumpHistory();
  };

  const snapUtmCoord = useCallback(
    (easting: number, northing: number) => {
      if (!snapEnabled) return { easting, northing, snapped: null as MagneticSnapResult | null };
      const toleranceM = Math.max(1.2, 12 / Math.max(0.2, proj.scalePxPerM));
      const hit = findMagneticSnapUtm(
        easting,
        northing,
        toleranceM,
        points,
        vectorDrawings,
        fences,
      );
      return hit
        ? { easting: hit.easting, northing: hit.northing, snapped: hit }
        : { easting, northing, snapped: null };
    },
    [snapEnabled, proj.scalePxPerM, points, vectorDrawings, fences],
  );

  const handleGenerateParallelCurb = async () => {
    const widthM = Number(offsetWidthM);
    if (!Number.isFinite(widthM) || widthM <= 0 || !onAddVectorDrawing) return;
    const sourcePts =
      activeDrawPoints.length >= 2
        ? activeDrawPoints
        : [...vectorDrawings]
            .reverse()
            .find((v) => v.layer === 'MEIO_FIO_RUA' && v.points.length >= 2)
            ?.points;
    if (!sourcePts || sourcePts.length < 2) {
      setSnapshotStatus('Desenhe primeiro um trecho de Meio-Fio (mín. 2 pontos).');
      setTimeout(() => setSnapshotStatus(''), 3000);
      return;
    }
    const res = computeParallelPolylineUtm(
      sourcePts,
      widthM,
      offsetSide,
      project.utmZone,
      project.utmHemisphere,
    );
    if (!res) return;
    const parallelStroke: VectorDrawingStroke = {
      id: `vdraw-offset-${Date.now()}`,
      projectId: project.id,
      layer: 'MEIO_FIO_RUA',
      tool: 'POLYLINE',
      colorHex: drawColor,
      strokeWidth: drawWidth,
      closed: false,
      points: res.points,
      createdAt: new Date().toISOString(),
    };
    await onAddVectorDrawing(parallelStroke);
    historyRef.current.push({ type: 'ADD_VECTOR', stroke: parallelStroke });

    const widthAnn: CroquiAnnotation = {
      id: `ann-roadw-${Date.now()}`,
      projectId: project.id,
      type: 'DIMENSION',
      lat: res.dimensionStart.easting,
      lng: res.dimensionStart.northing,
      lat2: res.dimensionEnd.easting,
      lng2: res.dimensionEnd.northing,
      text: `L=${res.widthM.toFixed(1)}m`,
      colorHex: '#38BDF8',
      createdAt: new Date().toISOString(),
    };
    await onAddAnnotation(widthAnn);
    historyRef.current.push({ type: 'ADD_ANNOTATION', annotation: widthAnn });
    bumpHistory();
    setSnapshotStatus(
      `Meio-fio paralelo (${res.widthM.toFixed(1)}m) e cota gerados em UTM!`,
    );
    setTimeout(() => setSnapshotStatus(''), 3000);
  };

  const handleAutoOrganizeLabels = () => {
    if (!onUpdateProjectCroquiSettings) return;
    const prevOffsets = { ...(project.croquiSettings?.labelOffsets ?? {}) };
    const nextOffsets = computeAutoOrganizedLabelOffsets(
      points,
      spans,
      vectorDrawings,
      6.5,
      prevOffsets,
    );
    historyRef.current.push({
      type: 'UPDATE_LABELS',
      prevOffsets,
      nextOffsets,
    });
    bumpHistory();
    onUpdateProjectCroquiSettings({ labelOffsets: nextOffsets });
    setSnapshotStatus('Rótulos auto-organizados com linhas de chamada!');
    setTimeout(() => setSnapshotStatus(''), 3000);
  };

  const handleSnapPolesToStreet = async (onlySelectedPoleId?: string) => {
    if (!onMovePoint) return;
    const safeScalePxPerM = Math.max(0.05, proj.scalePxPerM);
    const resolvePoleRadiusM = (pt: SurveyPoint): number => {
      const baseRadiusPx =
        pt.poleType === 'MADEIRA' ? 8.5 : CALIBRATED_POLE_OUTER_RADIUS_PX;
      return computePoleStreetSnapOffsetM(
        baseRadiusPx,
        effectiveSymbolScale,
        safeScalePxPerM,
      );
    };
    const updates = computeSnapPolesToStreetUpdates(
      points,
      vectorDrawings,
      cadData?.roads ?? [],
      project.utmZone,
      project.utmHemisphere,
      {
        ...(onlySelectedPoleId ? { onlyPointIds: [onlySelectedPoleId] } : {}),
        resolvePoleRadiusM,
      },
    );
    if (updates.length === 0) {
      setSnapshotStatus(
        'Desenhe primeiro uma linha de Rua / Meio-Fio (ou ative Ruas OSM) para alinhar os postes.',
      );
      setTimeout(() => setSnapshotStatus(''), 3500);
      return;
    }
    for (const upd of updates) {
      await onMovePoint(upd.pointId, upd.lat, upd.lng);
    }
    setSnapshotStatus(
      updates.length === 1
        ? `Poste ${updates[0].code} encostado na rua (${updates[0].distanceM.toFixed(1)}m)!`
        : `${updates.length} poste(s) alinhado(s) à linha da rua mais próxima!`,
    );
    setTimeout(() => setSnapshotStatus(''), 3500);
  };

  const toggleLayerVisibility = (key: keyof CroquiLayerVisibility) => {
    const next: CroquiLayerVisibility = {
      ...layerVisibility,
      [key]: !layerVisibility[key],
    };
    setLayerVisibility(next);
    onUpdateProjectCroquiSettings?.({ layerVisibility: next });
  };

  const handleUndoCroqui = useCallback(async () => {
    const act = historyRef.current.popUndo();
    if (!act) return;
    bumpHistory();
    switch (act.type) {
      case 'ADD_VECTOR':
        await onDeleteVectorDrawing?.(act.stroke.id);
        break;
      case 'DELETE_VECTOR':
        await onAddVectorDrawing?.(act.stroke);
        break;
      case 'ADD_ANNOTATION':
        await onDeleteAnnotation(act.annotation.id);
        break;
      case 'DELETE_ANNOTATION':
        await onAddAnnotation(act.annotation);
        break;
      case 'ADD_SPAN':
        await onDeleteSpan(act.span.id);
        break;
      case 'DELETE_SPAN':
        await onAddSpan(act.span);
        break;
      case 'ADD_FENCE':
        await onDeleteFence?.(act.fence.id);
        break;
      case 'DELETE_FENCE':
        await onAddFence?.(act.fence);
        break;
      case 'UPDATE_LABELS':
        onUpdateProjectCroquiSettings?.({ labelOffsets: act.prevOffsets });
        break;
    }
  }, [
    bumpHistory,
    onAddAnnotation,
    onAddFence,
    onAddSpan,
    onAddVectorDrawing,
    onDeleteAnnotation,
    onDeleteFence,
    onDeleteSpan,
    onDeleteVectorDrawing,
    onUpdateProjectCroquiSettings,
  ]);

  const handleRedoCroqui = useCallback(async () => {
    const act = historyRef.current.popRedo();
    if (!act) return;
    bumpHistory();
    switch (act.type) {
      case 'ADD_VECTOR':
        await onAddVectorDrawing?.(act.stroke);
        break;
      case 'DELETE_VECTOR':
        await onDeleteVectorDrawing?.(act.stroke.id);
        break;
      case 'ADD_ANNOTATION':
        await onAddAnnotation(act.annotation);
        break;
      case 'DELETE_ANNOTATION':
        await onDeleteAnnotation(act.annotation.id);
        break;
      case 'ADD_SPAN':
        await onAddSpan(act.span);
        break;
      case 'DELETE_SPAN':
        await onDeleteSpan(act.span.id);
        break;
      case 'ADD_FENCE':
        await onAddFence?.(act.fence);
        break;
      case 'DELETE_FENCE':
        await onDeleteFence?.(act.fence.id);
        break;
      case 'UPDATE_LABELS':
        onUpdateProjectCroquiSettings?.({ labelOffsets: act.nextOffsets });
        break;
    }
  }, [
    bumpHistory,
    onAddAnnotation,
    onAddFence,
    onAddSpan,
    onAddVectorDrawing,
    onDeleteAnnotation,
    onDeleteFence,
    onDeleteSpan,
    onDeleteVectorDrawing,
    onUpdateProjectCroquiSettings,
  ]);

  const spacePressedRef = useRef(false);

  const isCroquiShortcutsEnabled =
    !a4ModalOpen &&
    !editingSpan &&
    !editingFence &&
    !editingAnnotation &&
    !sketchModalOpen &&
    !showQuantitativeModal &&
    !selectedSection;

  const rotateSelectedItemBy = (deltaDeg: number): boolean => {
    if (selectedLabelKey && onUpdateProjectCroquiSettings) {
      if (selectedLabelKey.startsWith('pole:') || selectedLabelKey.startsWith('ip:')) {
        return false;
      }
      const curRot = Math.round(getLabelStyle(selectedLabelKey).rotation ?? 0);
      const nextRot = ((curRot + deltaDeg + 180) % 360 + 360) % 360 - 180;
      updateLabelStyle(selectedLabelKey, { rotation: nextRot });
      return true;
    }
    if (selectedBlock) {
      if (selectedBlock.type === 'MANUAL' && onUpdateCemigBlock) {
        const manualBlk = cemigBlocks.find((b) => b.id === selectedBlock.id);
        if (!manualBlk) return false;
        const norm = ((Math.round(manualBlk.rotationDeg + deltaDeg) % 360) + 360) % 360;
        void onUpdateCemigBlock({
          ...manualBlk,
          rotationDeg: norm,
          updatedAt: new Date().toISOString(),
        });
        return true;
      }
      if (selectedBlock.type === 'POLE' && onUpdatePointBlockTransform) {
        const polePt = pointMap.get(selectedBlock.id);
        if (!polePt) return false;
        const baseDeg = polePt.rotationDeg ?? polePt.blockRotationDeg ?? 0;
        const norm = ((Math.round(baseDeg + deltaDeg) % 360) + 360) % 360;
        void onUpdatePointBlockTransform(polePt.id, {
          blockRotationDeg: norm,
          rotationDeg: norm,
        });
        return true;
      }
    }
    return false;
  };

  const resetSelectedItem = (): boolean => {
    if (selectedLabelKey && onUpdateProjectCroquiSettings) {
      resetSingleLabelOffset(selectedLabelKey);
      return true;
    }
    if (selectedBlock) {
      if (selectedBlock.type === 'MANUAL' && onUpdateCemigBlock) {
        const manualBlk = cemigBlocks.find((b) => b.id === selectedBlock.id);
        if (!manualBlk) return false;
        void onUpdateCemigBlock({
          ...manualBlk,
          rotationDeg: 0,
          updatedAt: new Date().toISOString(),
        });
        return true;
      }
      if (selectedBlock.type === 'POLE' && onUpdatePointBlockTransform) {
        void onUpdatePointBlockTransform(selectedBlock.id, {
          blockRotationDeg: 0,
          rotationDeg: 0,
        });
        return true;
      }
    }
    return false;
  };

  useKeyboardShortcuts((ev) => {
    if (
      typeof document !== 'undefined' &&
      document.body.classList.contains('havoc-modal-open')
    ) {
      return false;
    }

    const hasCmd = ev.ctrlKey || ev.metaKey;

    if (ev.code === 'Space') {
      spacePressedRef.current = true;
      return false;
    }

    // Undo / Redo (preserva Ctrl+Shift+Z para o menu rápido de Fotos global)
    if (hasCmd && !ev.altKey) {
      if (!ev.shiftKey && matchesShortcutKey(ev, { keys: ['z'], codes: ['KeyZ'] })) {
        void handleUndoCroqui();
        return true;
      }
      if (!ev.shiftKey && matchesShortcutKey(ev, { keys: ['y'], codes: ['KeyY'] })) {
        void handleRedoCroqui();
        return true;
      }
      return false;
    }

    if (ev.altKey) {
      return false;
    }

    // Escape / X: cancelar ferramenta, desmarcar, fechar gaveta de blocos e sair da tela cheia
    if (
      matchesShortcutKey(ev, { keys: ['escape'], codes: ['Escape'] }) ||
      matchesShortcutKey(ev, { keys: ['x'], codes: ['KeyX'] })
    ) {
      setIsCanvasExpanded(false);
      setTool('SELECT');
      setFirstPoint(null);
      setDimensionStartPt(null);
      setActiveDrawPoints([]);
      setSectionVertices([]);
      setFenceVertices([]);
      setSelectedBlock(null);
      setSelectedLabelKey(null);
      setBlocksDrawerOpen(false);
      return true;
    }

    // Enter / NumpadEnter: confirmar/concluir desenho ou traçado ativo no Croqui
    if (!hasCmd && !ev.altKey && isEnterKey(ev)) {
      if (
        (tool === 'DRAW_POLYLINE' ||
          tool === 'DRAW_POLYGON' ||
          tool === 'DRAW_FREEHAND' ||
          tool === 'DRAW_LINE') &&
        activeDrawPoints.length >= 2
      ) {
        const pts = activeDrawPoints;
        setActiveDrawPoints([]);
        const strokeTool =
          tool === 'DRAW_POLYGON'
            ? 'POLYGON'
            : tool === 'DRAW_FREEHAND'
              ? 'FREEHAND'
              : tool === 'DRAW_LINE'
                ? 'LINE'
                : 'POLYLINE';
        void saveVectorStroke(strokeTool, pts, tool === 'DRAW_POLYGON');
        return true;
      }

      if (tool === 'ADD_FENCE' && fenceVertices.length >= 2) {
        void handleFinishContinuousFence();
        return true;
      }

      if (
        (tool === 'ADD_SPAN' ||
          tool === 'PULL_NETWORK' ||
          tool === 'FREE_TRACE') &&
        (firstPoint !== null || freeTraceAnchor !== null)
      ) {
        setFirstPoint(null);
        setFreeTraceAnchor(null);
        return true;
      }

      if (tool === 'MANUAL_CROSSHAIR') {
        captureCroquiAt(croquiCenterInfo.easting, croquiCenterInfo.northing);
        return true;
      }

      if (tool === 'PLACE_BLOCK') {
        setTool('SELECT');
        return true;
      }

      return false;
    }

    // Delete / Backspace: remove bloco manual selecionado
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      if (selectedBlock?.type === 'MANUAL' && onDeleteCemigBlock) {
        const idToDel = selectedBlock.id;
        setSelectedBlock(null);
        void onDeleteCemigBlock(idToDel);
        return true;
      }
      return false;
    }

    // Expandir / Tela Cheia: M (alternativa Android) ou F11
    if (
      matchesShortcutKey(ev, { keys: ['f11'], codes: ['F11'] }) ||
      matchesShortcutKey(ev, { keys: ['m'], codes: ['KeyM'] })
    ) {
      setIsCanvasExpanded((v) => !v);
      return true;
    }

    // Ferramentas (funcionam SEM precisar de etiqueta/bloco selecionado)
    if (matchesShortcutKey(ev, { keys: ['v'], codes: ['KeyV'] })) {
      toolbarActionsRef.current?.selectTool('SELECT');
      return true;
    }
    if (matchesShortcutKey(ev, { keys: ['d'], codes: ['KeyD'] })) {
      toolbarActionsRef.current?.selectTool('DRAW_FREEHAND');
      return true;
    }
    if (matchesShortcutKey(ev, { keys: ['p'], codes: ['KeyP'] })) {
      toolbarActionsRef.current?.selectTool('DRAW_POLYLINE');
      return true;
    }
    if (matchesShortcutKey(ev, { keys: ['l'], codes: ['KeyL'] })) {
      toolbarActionsRef.current?.selectTool('ADD_SPAN');
      return true;
    }
    if (matchesShortcutKey(ev, { keys: ['t'], codes: ['KeyT'] })) {
      toolbarActionsRef.current?.selectTool('ADD_TEXT');
      return true;
    }
    if (matchesShortcutKey(ev, { keys: ['b'], codes: ['KeyB'] })) {
      toolbarActionsRef.current?.toggleBlocksDrawer();
      return true;
    }

    // Zoom & Enquadramento
    if (isZoomInKey(ev)) {
      toolbarActionsRef.current?.zoomIn();
      return true;
    }
    if (isZoomOutKey(ev)) {
      toolbarActionsRef.current?.zoomOut();
      return true;
    }
    if (
      matchesShortcutKey(ev, {
        keys: ['f', '0'],
        codes: ['KeyF', 'Digit0', 'Numpad0'],
      })
    ) {
      toolbarActionsRef.current?.resetViewportFit();
      return true;
    }

    // Rotação e Reset de rótulo ou bloco selecionado
    if (matchesShortcutKey(ev, { keys: ['q'], codes: ['KeyQ'] })) {
      return rotateSelectedItemBy(-15);
    }
    if (matchesShortcutKey(ev, { keys: ['e'], codes: ['KeyE'] })) {
      return rotateSelectedItemBy(15);
    }
    if (matchesShortcutKey(ev, { keys: ['r'], codes: ['KeyR'] })) {
      return resetSelectedItem();
    }

    return false;
  }, isCroquiShortcutsEnabled);

  useEffect(() => {
    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.code === 'Space') {
        spacePressedRef.current = false;
      }
    };
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const createTechnicalSection = async (
    v1: { easting: number; northing: number },
    v2: { easting: number; northing: number },
  ) => {
    const totalLengthM = Number(utmDistanceM(v1, v2).toFixed(2));
    if (totalLengthM < 1) return;
    const samples = 16;
    const sampleElevations: Array<{ distM: number; elevationM: number; label?: string }> = [];
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const e = v1.easting + (v2.easting - v1.easting) * t;
      const n = v1.northing + (v2.northing - v1.northing) * t;
      const ll = utmToLatLng(e, n, project.utmZone, project.utmHemisphere);
      const demZ = sampleElevation(dem, ll.lat, ll.lng);
      let elev = demZ ?? NaN;
      let nearestLabel: string | undefined;
      let bestDist = Infinity;
      for (const pt of points) {
        const d = Math.hypot(pt.easting - e, pt.northing - n);
        if (d < bestDist) {
          bestDist = d;
          if (Number.isNaN(elev)) elev = pt.elevation;
          if (d < Math.max(4, totalLengthM * 0.08)) nearestLabel = pt.code;
        }
      }
      if (Number.isNaN(elev)) elev = getLiveTelemetry().elevation ?? telemetry?.elevation ?? 0;
      sampleElevations.push({
        distM: Number((totalLengthM * t).toFixed(2)),
        elevationM: Number(elev.toFixed(2)),
        label: nearestLabel,
      });
    }
    const idxLetter = String.fromCharCode(65 + (technicalSections.length % 26));
    const newSec: TechnicalSectionRecord = {
      id: `sec-${Date.now()}`,
      projectId: project.id,
      label: `Corte ${idxLetter}-${idxLetter}'`,
      startEasting: Number(v1.easting.toFixed(3)),
      startNorthing: Number(v1.northing.toFixed(3)),
      endEasting: Number(v2.easting.toFixed(3)),
      endNorthing: Number(v2.northing.toFixed(3)),
      lengthM: totalLengthM,
      corridorWidthM: 20,
      samples: sampleElevations,
      createdAt: new Date().toISOString(),
    };
    await onAddTechnicalSection?.(newSec);
    setSelectedSection(newSec);
  };

  const waitFrames = () =>
    new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });

  const handleExportDedicatedA4 = async (format: 'PDF' | 'PNG' | 'DXF') => {
    if (!svgRef.current) return;
    setA4Busy(true);
    setIsExportingPdf(true);
    setExportProgressText('');
    await waitFrames();
    try {
      if (format === 'DXF') {
        const dxfText = generateDxfString({
          project,
          points,
          spans,
          fences,
          annotations,
          prunings,
          clearances,
          vectorDrawings,
          technicalSections,
          cemigBlocks,
          photos: [],
          serviceDrops: [],
          articulationSheets:
            exportMode === 'AUTO_SCALE' ? paginationPlan.sheets : undefined,
        });
        const filename = buildServiceExportFilename(
          project.name,
          'CROQUI_CEMIG',
          'dxf',
        );
        const res = await exportTextFileNativeOrWeb(
          dxfText,
          filename,
          'application/dxf;charset=utf-8',
          `Exportar CAD AutoCAD (${filename})`,
        );
        setSnapshotStatus(
          res.savedPath
            ? `DXF articulado salvo em ${res.savedPath}`
            : `DXF ${filename} exportado!`,
        );
        setTimeout(() => setSnapshotStatus(''), 5000);
        setA4ModalOpen(false);
        return;
      }

      if (format === 'PDF') {
        const pdfMode =
          basemapMode === 'SATELLITE' || basemapMode === 'DUAL_SPLIT'
            ? 'SATELLITE'
            : 'WHITE_CAD';
        const chosenFormat: AutoSheetFormatRule =
          exportMode === 'AUTO_SCALE' ? autoFormatRule : a4Format;
        const chosenOrientation: 'LANDSCAPE' | 'PORTRAIT' =
          exportMode === 'AUTO_SCALE' && autoFormatRule === 'AUTO'
            ? 'LANDSCAPE'
            : a4Orientation;
        const projectWithFreshOffsets: Project = {
          ...project,
          croquiSettings: {
            ...(project.croquiSettings ?? {
              basemapMode,
              satOpacity,
              showGrid,
              showPrunings,
              showClearances,
            }),
            labelOffsets: {
              ...(project.croquiSettings?.labelOffsets ?? {}),
              ...latestLabelOffsetsRef.current,
            },
            labelScale,
            symbolScale,
            gridStyle,
            showGrid: gridStyle !== 'OFF',
          },
        };
        const { blob: pdfBlob, plan } = await generateCroquiMultipagePdf(
          {
            project: projectWithFreshOffsets,
            points,
            spans,
            fences,
            annotations,
            prunings,
            clearances,
            vectorDrawings,
            technicalSections,
            cemigBlocks,
            photos: [],
            serviceDrops: [],
          },
          {
            mode: pdfMode,
            includeKmlInPdf: includeKmlInPdf && Boolean(project.kmlOverlay?.visible),
            scaleDenom: exportMode === 'AUTO_SCALE' ? realScaleDenom : undefined,
            sheetFormat: chosenFormat,
            orientation: chosenOrientation,
            marginMm: a4MarginMm,
            includeCemigStamp: a4IncludeStamp,
            gridStyle,
            satelliteProvider,
            onProgress: (cur, tot, code) => {
              setExportProgressText(
                `Gerando ${chosenFormat === 'AUTO' ? 'A4' : chosenFormat} • Folha ${code} (${cur}/${tot})...`,
              );
            },
          },
        );
        const filename = buildServiceExportFilename(
          project.name,
          `${pdfMode === 'SATELLITE' ? '01_Croqui_Satelite' : '02_Croqui_Fundo_Branco'}_${plan.format}_1_${plan.scaleDenom}_${String(plan.sheets.length).padStart(2, '0')}FLS`,
          'pdf',
        );
        await exportFileNativeOrWeb({
          filename,
          blob: pdfBlob,
          mimeType: 'application/pdf',
          dialogTitle: `Exportar Croqui ${plan.format} ${plan.scaleLabel} (${plan.sheets.length} folha(s))`,
        });
        setSnapshotStatus(
          `PDF ${plan.format} ${plan.scaleLabel} (${plan.sheets.length} folha(s) — ${filename}) exportado!`,
        );
        setTimeout(() => setSnapshotStatus(''), 5000);
        setA4ModalOpen(false);
        return;
      }

      if (exportMode === 'AUTO_SCALE' && paginationPlan.sheets.length > 0) {
        const sheets = paginationPlan.sheets;
        {
          const safeIdx = Math.max(0, Math.min(sheets.length - 1, selectedSheetIdx));
          const sh = sheets[safeIdx];
          setExportProgressText(`Renderizando PNG Folha ${sh.sheetCode}...`);
          setExportSheetOverride(sh);
          await waitFrames();
          const matchLines: Array<{
            edge: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM';
            label: string;
          }> = [];
          if (sh.prevSheet) {
            matchLines.push({ edge: sh.prevSheet.edge, label: sh.prevSheet.label });
          }
          if (sh.nextSheet) {
            matchLines.push({ edge: sh.nextSheet.edge, label: sh.nextSheet.label });
          }
          const opts = {
            project,
            sheetFormat: sh.format,
            drawingScalePct: 100,
            orientation: sh.orientation,
            marginMm: a4MarginMm,
            includeCemigStamp: a4IncludeStamp,
            dpi: 300,
            scaleLabel: `${paginationPlan.scaleLabel} (Escala Real)`,
            sheetLabel: sh.sheetCode,
            matchLines,
            pointsCount: points.length,
            spansCount: spans.length,
            totalSpanM: counts.TOTAL_SPAN_M,
            fencesCount: fences.length,
            pruningsCount: prunings.length,
          };
          const { pngDataUrl } = await renderCroquiSvgToA4CanvasPng(
            svgRef.current,
            opts,
          );
          setExportSheetOverride(null);
          await waitFrames();
          const res = await fetch(pngDataUrl);
          const blob = await res.blob();
          const filename = buildServiceExportFilename(
            project.name,
            `CROQUI_${sh.format}_FL${String(sh.index).padStart(2, '0')}_1_${sh.scaleDenom}`,
            'png',
          );
          await exportFileNativeOrWeb({
            filename,
            blob,
            mimeType: 'image/png',
            dialogTitle: `Exportar PNG Folha ${sh.sheetCode}`,
          });
          setSnapshotStatus(`PNG Folha ${sh.sheetCode} (${filename}) exportada!`);
        }
        setTimeout(() => setSnapshotStatus(''), 5000);
        setA4ModalOpen(false);
        return;
      }

      const opts = {
        project,
        sheetFormat: a4Format,
        drawingScalePct: a4ScalePct,
        orientation: a4Orientation,
        marginMm: a4MarginMm,
        includeCemigStamp: a4IncludeStamp,
        dpi: 300,
        scaleLabel: `${a4ScalePct}% • Zoom ${Math.round(zoom * 100)}%`,
        sheetLabel: '01/01',
        pointsCount: points.length,
        spansCount: spans.length,
        totalSpanM: counts.TOTAL_SPAN_M,
        fencesCount: fences.length,
        pruningsCount: prunings.length,
      };
      const { pngDataUrl } = await renderCroquiSvgToA4CanvasPng(
        svgRef.current,
        opts,
      );
      {
        const res = await fetch(pngDataUrl);
        const blob = await res.blob();
        const filename = buildServiceExportFilename(
          project.name,
          `croqui_${a4Format}_300dpi`,
          'png',
        );
        await exportFileNativeOrWeb({
          filename,
          blob,
          mimeType: 'image/png',
          dialogTitle: `Exportar Imagem ${a4Format} 300 DPI (${filename})`,
        });
        setSnapshotStatus(`Imagem ${a4Format} 300 DPI (${filename}) exportada!`);
      }
      setTimeout(() => setSnapshotStatus(''), 4000);
      setA4ModalOpen(false);
    } catch (err) {
      setExportSheetOverride(null);
      setSnapshotStatus(
        `Erro ${a4Format}: ${err instanceof Error ? err.message : 'desconhecido'}`,
      );
    } finally {
      setExportProgressText('');
      setIsExportingPdf(false);
      setA4Busy(false);
    }
  };

  const handleSvgBackgroundClick = async (e: React.MouseEvent<SVGSVGElement>) => {
    if (wasDragGesture(e)) return;
    if (!svgRef.current) return;
    const { x: svgX, y: svgY } = clientPointToSvgCoords(
      svgRef.current,
      e.clientX,
      e.clientY,
      W,
      H,
    );
    if (svgX < 0 || svgX > DRAW_W || svgY < 0 || svgY > H) return;
    const rawUtm = proj.toUtm(svgX, svgY);
    const snappedPos = snapUtmCoord(rawUtm.easting, rawUtm.northing);
    const utm = { easting: snappedPos.easting, northing: snappedPos.northing };

    if (tool === 'PLACE_BLOCK' && onAddCemigBlock) {
      const def = findCemigBlockDefinition(placingBlockKind);
      const ll = utmToLatLng(utm.easting, utm.northing, project.utmZone, project.utmHemisphere);
      const now = new Date().toISOString();
      const isFt = isFlyTapBlockKind(placingBlockKind);
      const newBlock: PlacedCemigBlock = {
        id: `cblk-${Date.now()}-${Math.round(Math.random() * 999)}`,
        projectId: project.id,
        kind: placingBlockKind,
        status: placingBlockStatus,
        label: isFt
          ? formatDefaultFlyTapLabel(placingBlockKind, placingBlockStatus)
          : def.defaultLabel,
        ...(isFt ? { labelOffsetX: 0, labelOffsetY: 0 } : {}),
        easting: Number(utm.easting.toFixed(3)),
        northing: Number(utm.northing.toFixed(3)),
        lat: Number(ll.lat.toFixed(7)),
        lng: Number(ll.lng.toFixed(7)),
        rotationDeg: 0,
        scale: 1,
        kva: def.defaultKva,
        powerW: def.defaultPowerW,
        createdAt: now,
        updatedAt: now,
      };
      await onAddCemigBlock(newBlock);
      setSelectedBlock({ type: 'MANUAL', id: newBlock.id });
      return;
    }

    if (tool === 'SELECT') {
      setSelectedBlock(null);
    }

    if (tool === 'PULL_NETWORK' && firstPoint) {
      const ll = utmToLatLng(utm.easting, utm.northing, project.utmZone, project.utmHemisphere);
      await createSpanWithValidation(
        { ...firstPoint, pointId: firstPoint.id },
        { easting: utm.easting, northing: utm.northing, lat: ll.lat, lng: ll.lng },
      );
      setFirstPoint(null);
      return;
    }

    if (tool === 'FREE_TRACE') {
      const ll = utmToLatLng(utm.easting, utm.northing, project.utmZone, project.utmHemisphere);
      const nextPt = {
        easting: utm.easting,
        northing: utm.northing,
        lat: ll.lat,
        lng: ll.lng,
      };
      if (!freeTraceAnchor) {
        setFreeTraceAnchor(nextPt);
      } else {
        await createSpanWithValidation(freeTraceAnchor, nextPt);
        setFreeTraceAnchor(nextPt);
      }
      return;
    }

    if (tool === 'ADD_FENCE') {
      setFenceVertices((prev) => [
        ...prev,
        { easting: utm.easting, northing: utm.northing },
      ]);
      return;
    }

    if (tool === 'ADD_DIMENSION') {
      if (!dimensionStartPt) {
        setDimensionStartPt({ easting: utm.easting, northing: utm.northing });
      } else {
        const dist = utmDistanceM(dimensionStartPt, utm);
        if (dist >= 0.05) {
          const newAnn: CroquiAnnotation = {
            id: `ann-${Date.now()}`,
            projectId: project.id,
            type: 'DIMENSION',
            lat: dimensionStartPt.easting,
            lng: dimensionStartPt.northing,
            lat2: utm.easting,
            lng2: utm.northing,
            text: `${dist.toFixed(2)} m`,
            colorHex: '#F59E0B',
            createdAt: new Date().toISOString(),
          };
          await onAddAnnotation(newAnn);
          historyRef.current.push({ type: 'ADD_ANNOTATION', annotation: newAnn });
          bumpHistory();
        }
        setDimensionStartPt(null);
        setFirstPoint(null);
      }
      return;
    }

    if (tool === 'ADD_SECTION') {
      if (sectionVertices.length === 0) {
        setSectionVertices([{ easting: utm.easting, northing: utm.northing }]);
      } else {
        const start = sectionVertices[0];
        setSectionVertices([]);
        await createTechnicalSection(start, utm);
        setTool('SELECT');
      }
      return;
    }

    if (tool === 'DRAW_LINE') {
      if (activeDrawPoints.length === 0) {
        setActiveDrawPoints([makeVectorPt(utm.easting, utm.northing)]);
      } else {
        const nextPts = [...activeDrawPoints, makeVectorPt(utm.easting, utm.northing)];
        setActiveDrawPoints([]);
        await saveVectorStroke('LINE', nextPts, false);
      }
      return;
    }

    if (tool === 'DRAW_POLYLINE' || tool === 'DRAW_POLYGON') {
      setActiveDrawPoints((prev) => [
        ...prev,
        makeVectorPt(utm.easting, utm.northing),
      ]);
      return;
    }

    if (tool !== 'ADD_TEXT') return;
    const label = textInput.trim() || 'Rua / Referência';
    const textAnn: CroquiAnnotation = {
      id: `ann-${Date.now()}`,
      projectId: project.id,
      type: 'TEXT',
      lat: utm.easting,
      lng: utm.northing,
      text: label,
      colorHex:
        basemapMode === 'CAD_CLEAN' || (sunlightMode && basemapMode !== 'SATELLITE' && basemapMode !== 'DUAL_SPLIT')
          ? '#0F172A'
          : '#F8FAFC',
      fontSize: textFontSize,
      createdAt: new Date().toISOString(),
    };
    await onAddAnnotation(textAnn);
    historyRef.current.push({ type: 'ADD_ANNOTATION', annotation: textAnn });
    bumpHistory();
    setTextInput('');
    setTool('SELECT');
  };

  const isPalmTouch = (e: React.PointerEvent) =>
    e.pointerType === 'touch' && ((e.width ?? 0) > 32 || (e.height ?? 0) > 32);

  const scheduleCameraTransform = useCallback(
    (transformStr: string) => {
      if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        if (cameraStageRef.current) {
          cameraStageRef.current.style.transform = transformStr;
        }
        if (mirrorCameraStageRef.current) {
          mirrorCameraStageRef.current.style.transform = transformStr;
        }
      });
    },
    [],
  );

  const clearCameraStageTransform = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (cameraStageRef.current) {
      cameraStageRef.current.style.transform = '';
    }
    if (mirrorCameraStageRef.current) {
      mirrorCameraStageRef.current.style.transform = '';
    }
    if (cameraLayerRef.current) {
      cameraLayerRef.current.removeAttribute('transform');
    }
    if (mirrorCameraLayerRef.current) {
      mirrorCameraLayerRef.current.removeAttribute('transform');
    }
  }, []);

  const scheduleElementTransform = useCallback(
    (
      targetKey: string,
      dxSvg: number,
      dySvg: number,
      scopeSvg?: SVGSVGElement | null,
    ) => {
      if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const el =
          dragOffsetRef.current?.targetEl ??
          (scopeSvg ?? svgRef.current)?.querySelector(
            `[data-drag-target="${targetKey}"]`,
          ) ??
          null;
        if (el) {
          if (dragOffsetRef.current) dragOffsetRef.current.targetEl = el;
          el.setAttribute(
            'transform',
            `translate(${dxSvg.toFixed(2)}, ${dySvg.toFixed(2)})`,
          );
        }
      });
    },
    [],
  );

  const persistCameraDebounced = useCallback(() => {
    if (cameraPersistTimerRef.current) {
      clearTimeout(cameraPersistTimerRef.current);
    }
    cameraPersistTimerRef.current = setTimeout(() => {
      cameraPersistTimerRef.current = null;
      runOrDeferAfterInteraction('croqui-camera', () => {
        onUpdateProjectCroquiSettings?.({
          zoom: cameraRef.current.zoom,
          panDE: Number(cameraRef.current.panDE.toFixed(3)),
          panDN: Number(cameraRef.current.panDN.toFixed(3)),
        });
      });
    }, 1000);
  }, [onUpdateProjectCroquiSettings]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isPalmTouch(e) || pinchRef.current?.active) return;
    const isMiddleMouseOrSpacePan = e.button === 1 || spacePressedRef.current;
    if (!isMiddleMouseOrSpacePan && tool === 'DRAW_FREEHAND' && svgRef.current) {
      const { x: svgX, y: svgY } = clientPointToSvgCoords(
        svgRef.current,
        e.clientX,
        e.clientY,
        W,
        H,
      );
      if (svgX >= 0 && svgX <= DRAW_W && svgY >= 0 && svgY <= H) {
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore synthetic events where pointerId cannot be captured
        }
        const utm = proj.toUtm(svgX, svgY);
        const pt = makeVectorPt(utm.easting, utm.northing);
        freehandRef.current = {
          active: true,
          points: [pt],
        };
        setActiveDrawPoints([pt]);
      }
      return;
    }
    if (!isMiddleMouseOrSpacePan && tool !== 'SELECT' && tool !== 'MANUAL_CROSSHAIR') return;
    pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
    if (e.button === 1) e.preventDefault();
    const targetSvg = e.currentTarget || svgRef.current;
    const unitDelta = targetSvg
      ? clientDeltaToSvgDelta(targetSvg, 1, 1, W, H)
      : { dx: 1, dy: 1 };
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startPanE: cameraRef.current.panDE,
      startPanN: cameraRef.current.panDN,
      svgPerPxX: unitDelta.dx,
      svgPerPxY: unitDelta.dy,
      lastDxSvg: 0,
      lastDySvg: 0,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const svgEl = labelDragRef.current?.activeSvgEl || e.currentTarget || svgRef.current;
    if (!svgEl || isPalmTouch(e) || pinchRef.current?.active) return;

    if (
      isDrawingOrPlacingTool &&
      !dragRef.current?.active &&
      !blockDragRef.current?.active &&
      !poleDragRef.current?.active &&
      !pruningDragRef.current?.active &&
      !labelDragRef.current?.active
    ) {
      const hover = clientPointToSvgCoords(svgEl, e.clientX, e.clientY, W, H);
      if (hover.x >= 0 && hover.x <= DRAW_W && hover.y >= 0 && hover.y <= H) {
        if (snapEnabled) {
          const rawUtm = proj.toUtm(hover.x, hover.y);
          const snap = snapUtmCoord(rawUtm.easting, rawUtm.northing);
          if (snap.snapped) {
            schedulePointerState({
              hasSnap: true,
              snap: snap.snapped,
              hasHover: true,
              hover: proj.toSvg(snap.easting, snap.northing),
            });
          } else {
            schedulePointerState({
              ...(activeSnap ? { hasSnap: true, snap: null } : {}),
              hasHover: true,
              hover,
            });
          }
        } else {
          schedulePointerState({
            ...(activeSnap ? { hasSnap: true, snap: null } : {}),
            hasHover: true,
            hover,
          });
        }
      } else {
        schedulePointerState({
          hasHover: true,
          hover: null,
          ...(activeSnap ? { hasSnap: true, snap: null } : {}),
        });
      }
    } else {
      if (hoverSvgPos !== null || activeSnap !== null) {
        schedulePointerState({
          ...(hoverSvgPos !== null ? { hasHover: true, hover: null } : {}),
          ...(activeSnap !== null ? { hasSnap: true, snap: null } : {}),
        });
      }
    }

    if (blockRotateRef.current?.active) {
      const ROTATE_DRAG_THRESHOLD_PX = 2;
      if (!blockRotateRef.current.moved) {
        const dxRot = e.clientX - blockRotateRef.current.startX;
        const dyRot = e.clientY - blockRotateRef.current.startY;
        if (Math.hypot(dxRot, dyRot) < ROTATE_DRAG_THRESHOLD_PX) {
          return;
        }
        blockRotateRef.current.moved = true;
      }
      setInteractingState(true);
      const { x: svgX, y: svgY } = clientPointToSvgCoords(
        svgEl,
        e.clientX,
        e.clientY,
        W,
        H,
      );
      const angleOffset = blockRotateRef.current.targetType === 'GUY' ? 0 : 90;
      const rawDeg =
        (Math.atan2(
          svgY - blockRotateRef.current.centerY,
          svgX - blockRotateRef.current.centerX,
        ) *
          180) /
          Math.PI +
        angleOffset;
      const rawNorm = ((rawDeg % 360) + 360) % 360;
      const normDeg = rotationSnap15
        ? (Math.round(rawNorm / 15) * 15) % 360
        : Math.round(rawNorm);
      blockRotateRef.current.latestDeg = normDeg;
      schedulePointerState({
        rotating: {
          type: blockRotateRef.current.targetType,
          id: blockRotateRef.current.targetId,
          anchorId: blockRotateRef.current.anchorId,
          deg: normDeg,
        },
      });
      return;
    }

    if (blockDragRef.current?.active) {
      const dxPx = e.clientX - blockDragRef.current.startX;
      const dyPx = e.clientY - blockDragRef.current.startY;
      if (!blockDragRef.current.moved) {
        if (Math.hypot(dxPx, dyPx) < TOUCH_DRAG_THRESHOLD_PX) {
          return;
        }
        blockDragRef.current.moved = true;
        setInteractingState(true);
      }
      const dxSvg = dxPx * blockDragRef.current.svgPerPxX;
      const dySvg = dyPx * blockDragRef.current.svgPerPxY;
      dragOffsetRef.current = {
        dxSvg,
        dySvg,
        easting: Number(
          (blockDragRef.current.origEasting + dxSvg / proj.scalePxPerM).toFixed(3),
        ),
        northing: Number(
          (blockDragRef.current.origNorthing - dySvg / proj.scalePxPerM).toFixed(3),
        ),
        worldOffsetX: 0,
        worldOffsetY: 0,
        targetEl: dragOffsetRef.current?.targetEl ?? null,
      };
      scheduleElementTransform(`block-${blockDragRef.current.blockId}`, dxSvg, dySvg);
      return;
    }

    if (freehandRef.current?.active) {
      const { x: svgX, y: svgY } = clientPointToSvgCoords(
        svgEl,
        e.clientX,
        e.clientY,
        W,
        H,
      );
      if (svgX >= 0 && svgX <= DRAW_W && svgY >= 0 && svgY <= H) {
        const utm = proj.toUtm(svgX, svgY);
        const pts = freehandRef.current.points;
        const last = pts[pts.length - 1];
        const minStepM = Math.max(0.05, 2.0 / Math.max(0.1, proj.scalePxPerM));
        if (!last || Math.hypot(utm.easting - last.easting, utm.northing - last.northing) >= minStepM) {
          pts.push(makeVectorPt(utm.easting, utm.northing));
          schedulePointerState({ drawPts: [...pts] });
        }
      }
      return;
    }

    if (labelDragRef.current?.active) {
      const dxPx = e.clientX - labelDragRef.current.startX;
      const dyPx = e.clientY - labelDragRef.current.startY;
      if (!labelDragRef.current.moved) {
        if (Math.hypot(dxPx, dyPx) < TOUCH_DRAG_THRESHOLD_PX) {
          return;
        }
        labelDragRef.current.moved = true;
        setInteractingState(true);
      }
      const dxSvg = dxPx * labelDragRef.current.svgPerPxX;
      const dySvg = dyPx * labelDragRef.current.svgPerPxY;
      const deltaWorld = canvasDeltaToWorldOffset(dxSvg, dySvg, proj.viewport);
      dragOffsetRef.current = {
        dxSvg,
        dySvg,
        easting: 0,
        northing: 0,
        worldOffsetX: Number(
          (labelDragRef.current.origWorldOffsetX + deltaWorld.worldOffsetX).toFixed(3),
        ),
        worldOffsetY: Number(
          (labelDragRef.current.origWorldOffsetY + deltaWorld.worldOffsetY).toFixed(3),
        ),
        targetEl: dragOffsetRef.current?.targetEl ?? null,
      };
      scheduleElementTransform(
        `label-${labelDragRef.current.key}`,
        dxSvg,
        dySvg,
        labelDragRef.current.activeSvgEl,
      );
      return;
    }

    if (spanCurveDragRef.current?.active) {
      setInteractingState(true);
      const { x: svgX, y: svgY } = clientPointToSvgCoords(
        svgEl,
        e.clientX,
        e.clientY,
        W,
        H,
      );
      const utm = proj.toUtm(svgX, svgY);
      const nextPos = {
        spanId: spanCurveDragRef.current.spanId,
        easting: Number(utm.easting.toFixed(3)),
        northing: Number(utm.northing.toFixed(3)),
        vertexIndex: spanCurveDragRef.current.vertexIndex,
      };
      spanCurveDragRef.current.easting = nextPos.easting;
      spanCurveDragRef.current.northing = nextPos.northing;
      schedulePointerState({ spanCurve: nextPos });
      return;
    }

    if (poleDragRef.current?.active) {
      const dxPx = e.clientX - poleDragRef.current.startX;
      const dyPx = e.clientY - poleDragRef.current.startY;
      if (!poleDragRef.current.moved) {
        if (Math.hypot(dxPx, dyPx) < TOUCH_DRAG_THRESHOLD_PX) {
          return;
        }
        poleDragRef.current.moved = true;
        setInteractingState(true);
      }
      const dxSvg = dxPx * poleDragRef.current.svgPerPxX;
      const dySvg = dyPx * poleDragRef.current.svgPerPxY;
      dragOffsetRef.current = {
        dxSvg,
        dySvg,
        easting: Number(
          (poleDragRef.current.origEasting + dxSvg / proj.scalePxPerM).toFixed(3),
        ),
        northing: Number(
          (poleDragRef.current.origNorthing - dySvg / proj.scalePxPerM).toFixed(3),
        ),
        worldOffsetX: 0,
        worldOffsetY: 0,
        targetEl: dragOffsetRef.current?.targetEl ?? null,
      };
      scheduleElementTransform(`pole-${poleDragRef.current.pointId}`, dxSvg, dySvg);
      return;
    }

    if (pruningDragRef.current?.active) {
      const dxPx = e.clientX - pruningDragRef.current.startX;
      const dyPx = e.clientY - pruningDragRef.current.startY;
      if (!pruningDragRef.current.moved) {
        if (Math.hypot(dxPx, dyPx) < TOUCH_DRAG_THRESHOLD_PX) {
          return;
        }
        pruningDragRef.current.moved = true;
        setInteractingState(true);
      }
      const dxSvg = dxPx * pruningDragRef.current.svgPerPxX;
      const dySvg = dyPx * pruningDragRef.current.svgPerPxY;
      dragOffsetRef.current = {
        dxSvg,
        dySvg,
        easting: Number(
          (pruningDragRef.current.origEasting + dxSvg / proj.scalePxPerM).toFixed(3),
        ),
        northing: Number(
          (pruningDragRef.current.origNorthing - dySvg / proj.scalePxPerM).toFixed(3),
        ),
        worldOffsetX: 0,
        worldOffsetY: 0,
        targetEl: dragOffsetRef.current?.targetEl ?? null,
      };
      scheduleElementTransform(`pruning-${pruningDragRef.current.pruningId}`, dxSvg, dySvg);
      return;
    }

    if (!dragRef.current?.active) return;
    const dxPx = e.clientX - dragRef.current.startX;
    const dyPx = e.clientY - dragRef.current.startY;
    if (!dragRef.current.moved) {
      if (Math.hypot(dxPx, dyPx) < TOUCH_DRAG_THRESHOLD_PX) {
        return;
      }
      dragRef.current.moved = true;
      setInteractingState(true);
    }
    const dxSvg = dxPx * dragRef.current.svgPerPxX;
    const dySvg = dyPx * dragRef.current.svgPerPxY;
    dragRef.current.lastDxSvg = dxSvg;
    dragRef.current.lastDySvg = dySvg;
    cameraRef.current.panDE = dragRef.current.startPanE - dxSvg / proj.scalePxPerM;
    cameraRef.current.panDN = dragRef.current.startPanN + dySvg / proj.scalePxPerM;
    scheduleCameraTransform(`translate3d(${dxPx.toFixed(2)}px, ${dyPx.toFixed(2)}px, 0)`);
  };

  const handlePointerUp = () => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    const clearTempDragEl = () => {
      if (dragOffsetRef.current?.targetEl) {
        dragOffsetRef.current.targetEl.removeAttribute('transform');
      }
      const finalOffset = dragOffsetRef.current;
      dragOffsetRef.current = null;
      return finalOffset;
    };

    if (blockRotateRef.current?.active) {
      const activeRot = blockRotateRef.current;
      blockRotateRef.current = null;
      if (pointerStateRafRef.current !== null) {
        cancelAnimationFrame(pointerStateRafRef.current);
        pointerStateRafRef.current = null;
      }
      pendingPointerStateRef.current.rotating = undefined;
      if (activeRot.pointerId !== undefined) {
        try {
          svgRef.current?.releasePointerCapture?.(activeRot.pointerId);
        } catch {
          // Ignore synthetic events where pointerId is not captured
        }
      }
      setInteractingState(false);
      const finalDeg =
        activeRot.latestDeg ??
        (rotatingPreviewDeg &&
        rotatingPreviewDeg.type === activeRot.targetType &&
        rotatingPreviewDeg.id === activeRot.targetId
          ? rotatingPreviewDeg.deg
          : undefined);
      if (activeRot.moved && finalDeg !== undefined) {
        justManipulatedBlockRef.current = true;
        setTimeout(() => {
          justManipulatedBlockRef.current = false;
        }, 60);
        if (activeRot.targetType === 'MANUAL') {
          const blk = cemigBlocks.find((b) => b.id === activeRot.targetId);
          if (blk && onUpdateCemigBlock) {
            void onUpdateCemigBlock({
              ...blk,
              rotationDeg: finalDeg,
              updatedAt: new Date().toISOString(),
            });
          }
        } else if (activeRot.targetType === 'GUY' && onUpdatePointBlockTransform) {
          const targetPt = points.find((p) => p.id === activeRot.targetId);
          if (targetPt) {
            const existingAnchors = resolvePointGuyingAnchors(targetPt);
            const nextAnchors = existingAnchors.map((anc) =>
              anc.id === activeRot.anchorId
                ? { ...anc, angleDeg: finalDeg }
                : anc,
            );
            void onUpdatePointBlockTransform(activeRot.targetId, {
              guyingAnchors: nextAnchors,
              guyWireAzimuthDeg: nextAnchors[0]?.angleDeg,
            });
          }
        } else if (onUpdatePointBlockTransform) {
          void onUpdatePointBlockTransform(activeRot.targetId, {
            blockRotationDeg: finalDeg,
            rotationDeg: finalDeg,
          });
        }
      }
      setRotatingPreviewDeg(null);
      return;
    }

    if (blockDragRef.current?.active) {
      const activeBlkDrag = blockDragRef.current;
      blockDragRef.current = null;
      const finalOffset = clearTempDragEl();
      setInteractingState(false);
      if (activeBlkDrag.moved && finalOffset) {
        const blk = cemigBlocks.find((b) => b.id === activeBlkDrag.blockId);
        if (blk && onUpdateCemigBlock) {
          const ll = utmToLatLng(
            finalOffset.easting,
            finalOffset.northing,
            project.utmZone,
            project.utmHemisphere,
          );
          justManipulatedBlockRef.current = true;
          setTimeout(() => {
            justManipulatedBlockRef.current = false;
          }, 60);
          void onUpdateCemigBlock({
            ...blk,
            easting: finalOffset.easting,
            northing: finalOffset.northing,
            lat: Number(ll.lat.toFixed(7)),
            lng: Number(ll.lng.toFixed(7)),
            updatedAt: new Date().toISOString(),
          });
        }
      }
      setDraggingBlockPos(null);
      return;
    }

    if (freehandRef.current?.active) {
      const finishedPts = freehandRef.current.points;
      freehandRef.current = null;
      setActiveDrawPoints([]);
      if (finishedPts.length >= 2) {
        void saveVectorStroke('FREEHAND', finishedPts, false);
      }
      return;
    }

    if (labelDragRef.current?.active) {
      const activeLbl = labelDragRef.current;
      labelDragRef.current = null;
      const finalOffset = clearTempDragEl();
      setInteractingState(false);
      if (activeLbl.moved && finalOffset) {
        justDraggedLabelRef.current = true;
        setTimeout(() => {
          justDraggedLabelRef.current = false;
        }, 60);
        const manualLl =
          activeLbl.baseWorldX !== 0 || activeLbl.baseWorldY !== 0
            ? utmToLatLng(
                activeLbl.baseWorldX + finalOffset.worldOffsetX,
                activeLbl.baseWorldY + finalOffset.worldOffsetY,
                project.utmZone,
                project.utmHemisphere,
              )
            : null;
        const prevEntry = latestLabelOffsetsRef.current[activeLbl.key] ?? {};
        const nextOffsets: Record<string, LabelOffsetEntry> = {
          ...latestLabelOffsetsRef.current,
          [activeLbl.key]: {
            ...prevEntry,
            manualOffsetUtmX: finalOffset.worldOffsetX,
            manualOffsetUtmY: finalOffset.worldOffsetY,
            worldOffsetX: finalOffset.worldOffsetX,
            worldOffsetY: finalOffset.worldOffsetY,
            customOffsetUtmX: finalOffset.worldOffsetX,
            customOffsetUtmY: finalOffset.worldOffsetY,
            dE: finalOffset.worldOffsetX,
            dN: finalOffset.worldOffsetY,
            ...(manualLl
              ? {
                  manualLat: Number(manualLl.lat.toFixed(7)),
                  manualLng: Number(manualLl.lng.toFixed(7)),
                }
              : {}),
            isManuallyPositioned: true,
          },
        };
        latestLabelOffsetsRef.current = nextOffsets;
        onUpdateProjectCroquiSettings?.({
          labelOffsets: nextOffsets,
        });
        if (activeLbl.key.startsWith('flytap:') && onUpdateCemigBlock) {
          const ftId = activeLbl.key.slice('flytap:'.length);
          const ftBlk = cemigBlocks.find((b) => b.id === ftId);
          if (ftBlk) {
            void onUpdateCemigBlock({
              ...ftBlk,
              labelOffsetX: Number(finalOffset.worldOffsetX.toFixed(3)),
              labelOffsetY: Number(finalOffset.worldOffsetY.toFixed(3)),
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }
      setDraggingLabel(null);
      return;
    }

    if (spanCurveDragRef.current?.active) {
      const activeCurve = spanCurveDragRef.current;
      spanCurveDragRef.current = null;
      setDraggingSpanCurvePos(null);
      setInteractingState(false);
      const targetSp = spans.find((s) => s.id === activeCurve.spanId);
      if (targetSp) {
        if (typeof activeCurve.vertexIndex === 'number') {
          const nextVerts = [...(targetSp.curveVerticesUtm ?? [])];
          if (activeCurve.vertexIndex >= 0 && activeCurve.vertexIndex < nextVerts.length) {
            nextVerts[activeCurve.vertexIndex] = {
              easting: activeCurve.easting,
              northing: activeCurve.northing,
            };
            void onUpdateSpan({
              ...targetSp,
              curveVerticesUtm: nextVerts,
            });
          }
        } else {
          void onUpdateSpan({
            ...targetSp,
            curveControlUtm: {
              easting: activeCurve.easting,
              northing: activeCurve.northing,
            },
          });
        }
      }
      return;
    }

    if (poleDragRef.current?.active) {
      const activeDrag = poleDragRef.current;
      poleDragRef.current = null;
      const finalOffset = clearTempDragEl();
      setInteractingState(false);
      if (activeDrag.moved && finalOffset) {
        const ll = utmToLatLng(
          finalOffset.easting,
          finalOffset.northing,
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
      const finalOffset = clearTempDragEl();
      setInteractingState(false);
      if (activeDrag.moved && finalOffset) {
        const ll = utmToLatLng(
          finalOffset.easting,
          finalOffset.northing,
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
      const wasMoved = dragRef.current.moved;
      dragRef.current.active = false;
      clearCameraStageTransform();
      if (wasMoved) {
        justPannedOrZoomedRef.current = true;
        setTimeout(() => {
          justPannedOrZoomedRef.current = false;
        }, 180);
        setPanUtm({
          dE: cameraRef.current.panDE,
          dN: cameraRef.current.panDN,
        });
        persistCameraDebounced();
      }
      setInteractingState(false);
      setTimeout(() => {
        if (dragRef.current) dragRef.current.moved = false;
      }, 30);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<SVGSVGElement>) => {
    const svgEl = e.currentTarget || svgRef.current;
    if (e.touches.length === 2 && svgEl) {
      // Cancel single-pointer pan so 2-finger pinch takes over cleanly
      if (dragRef.current) dragRef.current.active = false;
      clearCameraStageTransform();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const midClientX = (t0.clientX + t1.clientX) / 2;
      const midClientY = (t0.clientY + t1.clientY) / 2;
      const frameRect = (svgFrameRef.current ?? svgEl).getBoundingClientRect();
      const unitDelta = clientDeltaToSvgDelta(svgEl, 1, 1, W, H);
      const midSvg = mapRectPointWithMeet(midClientX, midClientY, frameRect, W, H);
      pinchRef.current = {
        active: true,
        startDist: Math.max(10, dist),
        startZoom: cameraRef.current.zoom,
        startPanE: cameraRef.current.panDE,
        startPanN: cameraRef.current.panDN,
        startMidSvgX: midSvg.x,
        startMidSvgY: midSvg.y,
        startMidClientX: midClientX,
        startMidClientY: midClientY,
        startRect: {
          left: frameRect.left,
          top: frameRect.top,
          width: frameRect.width,
          height: frameRect.height,
        },
        svgPerPxX: unitDelta.dx,
        svgPerPxY: unitDelta.dy,
        lastScale: 1,
        lastDxSvg: 0,
        lastDySvg: 0,
      };
      setInteractingState(true);
    }
  };

  const handleTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    if (!pinchRef.current?.active || e.touches.length < 2) return;
    const t0 = e.touches[0];
    const t1 = e.touches[1];
    const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
    const midClientX = (t0.clientX + t1.clientX) / 2;
    const midClientY = (t0.clientY + t1.clientY) / 2;
    const rawScale = dist / pinchRef.current.startDist;
    const clampedZoom = Math.max(
      0.2,
      Math.min(15, Number((pinchRef.current.startZoom * rawScale).toFixed(2))),
    );
    const effectiveScale = clampedZoom / pinchRef.current.startZoom;
    const dxClient = midClientX - pinchRef.current.startMidClientX;
    const dyClient = midClientY - pinchRef.current.startMidClientY;
    const dxSvg = dxClient * pinchRef.current.svgPerPxX;
    const dySvg = dyClient * pinchRef.current.svgPerPxY;
    pinchRef.current.lastScale = effectiveScale;
    pinchRef.current.lastDxSvg = dxSvg;
    pinchRef.current.lastDySvg = dySvg;
    const px = pinchRef.current.startMidSvgX;
    const py = pinchRef.current.startMidSvgY;
    const baseScale = Math.max(1e-4, proj.scalePxPerM);
    cameraRef.current.zoom = clampedZoom;
    cameraRef.current.panDE =
      pinchRef.current.startPanE +
      ((px - DRAW_W / 2) * (1 - 1 / effectiveScale)) / baseScale -
      dxSvg / (baseScale * effectiveScale);
    cameraRef.current.panDN =
      pinchRef.current.startPanN -
      ((py - H / 2) * (1 - 1 / effectiveScale)) / baseScale +
      dySvg / (baseScale * effectiveScale);

    const originX = pinchRef.current.startMidClientX - pinchRef.current.startRect.left;
    const originY = pinchRef.current.startMidClientY - pinchRef.current.startRect.top;
    const tx = dxClient + originX * (1 - effectiveScale);
    const ty = dyClient + originY * (1 - effectiveScale);
    scheduleCameraTransform(
      `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${effectiveScale.toFixed(4)})`,
    );
  };

  const handleTouchEnd = (e: React.TouchEvent<SVGSVGElement>) => {
    if (pinchRef.current?.active && e.touches.length < 2) {
      clearCameraStageTransform();
      pinchRef.current = null;
      justPannedOrZoomedRef.current = true;
      setTimeout(() => {
        justPannedOrZoomedRef.current = false;
      }, 180);
      setZoom(cameraRef.current.zoom);
      setPanUtm({
        dE: cameraRef.current.panDE,
        dN: cameraRef.current.panDN,
      });
      setInteractingState(false);
      persistCameraDebounced();
    }
    if (e.touches.length === 0 && (labelDragRef.current?.active || blockRotateRef.current?.active)) {
      handlePointerUp();
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    const prevZoom = cameraRef.current.zoom;
    const nextZoom = Math.max(
      0.2,
      Math.min(15, Number((prevZoom * factor).toFixed(2))),
    );
    let pivotX = DRAW_W / 2;
    let pivotY = H / 2;
    const svgEl = e.currentTarget || svgRef.current;
    const frameEl = svgFrameRef.current ?? svgEl;
    let originX = frameEl ? frameEl.clientWidth / 2 : DRAW_W / 2;
    let originY = frameEl ? frameEl.clientHeight / 2 : H / 2;
    if (frameEl) {
      const frameRect = frameEl.getBoundingClientRect();
      const pt = mapRectPointWithMeet(e.clientX, e.clientY, frameRect, W, H);
      if (pt.x >= 0 && pt.x <= DRAW_W && pt.y >= 0 && pt.y <= H) {
        pivotX = pt.x;
        pivotY = pt.y;
        originX = e.clientX - frameRect.left;
        originY = e.clientY - frameRect.top;
      }
    }
    const stepScale = nextZoom / Math.max(0.1, prevZoom);
    const dxFromCenter = pivotX - DRAW_W / 2;
    const dyFromCenter = pivotY - H / 2;
    const currentScalePxPerM = proj.scalePxPerM * (prevZoom / Math.max(0.1, zoom));
    cameraRef.current.panDE += (dxFromCenter * (1 - 1 / stepScale)) / Math.max(1e-4, currentScalePxPerM);
    cameraRef.current.panDN -= (dyFromCenter * (1 - 1 / stepScale)) / Math.max(1e-4, currentScalePxPerM);
    cameraRef.current.zoom = nextZoom;

    wheelScaleRef.current = Number((nextZoom / zoom).toFixed(4));
    setInteractingState(true);
    const tx = originX * (1 - wheelScaleRef.current);
    const ty = originY * (1 - wheelScaleRef.current);
    scheduleCameraTransform(
      `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${wheelScaleRef.current})`,
    );
    if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = setTimeout(() => {
      wheelTimerRef.current = null;
      clearCameraStageTransform();
      wheelScaleRef.current = 1;
      setZoom(cameraRef.current.zoom);
      setPanUtm({
        dE: cameraRef.current.panDE,
        dN: cameraRef.current.panDN,
      });
      setInteractingState(false);
      persistCameraDebounced();
    }, 180);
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
    const elev =
      demZ !== null
        ? Number(demZ.toFixed(2))
        : getLiveTelemetry().elevation ?? telemetry?.elevation ?? 0;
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
    const { x: svgX, y: svgY } = clientPointToSvgCoords(
      svgRef.current,
      e.clientX,
      e.clientY,
      W,
      H,
    );
    if (svgX < 0 || svgX > DRAW_W || svgY < 0 || svgY > H) return;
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
          btTopology: spanNet === 'BT' || spanNet === 'MT_BT' ? spanBtTopology : undefined,
          cableType: buildCombinedCableType(spanNet, spanCableMt, spanCableBt),
          lengthM: Number(utmDistanceM(a, b).toFixed(2)),
          createdAt: new Date().toISOString(),
        });
      }
    }
  };

  const isSatView = basemapMode === 'SATELLITE' || basemapMode === 'DUAL_SPLIT';
  const isLightPaper =
    basemapMode === 'CAD_CLEAN' || (sunlightMode && !isSatView);

  const boardBg =
    basemapMode === 'CAD_CLEAN'
      ? '#FFFFFF'
      : isSatView
        ? '#090D16'
        : isLightPaper
          ? '#F8FAFC'
          : '#0B1120';
  const gridStroke = isSatView
    ? 'rgba(226, 232, 240, 0.25)'
    : isLightPaper
      ? '#CBD5E1'
      : '#1E293B';
  const textMain = isLightPaper ? '#0F172A' : '#F8FAFC';
  const labelBoxBg =
    basemapMode === 'CAD_CLEAN'
      ? 'rgba(255, 255, 255, 0.96)'
      : isSatView
        ? 'rgba(9, 13, 24, 0.86)'
        : isLightPaper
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

  toolbarActionsRef.current = {
    selectTool: (id) => {
      setTool(id);
      setFirstPoint(null);
      setDimensionStartPt(null);
      setActiveDrawPoints([]);
      setSectionVertices([]);
      if (id === 'DRAW_POLYLINE') {
        setDrawLayer('MEIO_FIO_RUA');
      }
      if (id === 'DRAW_POLYGON') {
        setDrawLayer('EDIFICACAO_LOTE');
      }
      if (id === 'MANUAL_CROSSHAIR') {
        if (basemapMode === 'PURE_GRID' || basemapMode === 'CAD_CLEAN') {
          setBasemapMode('SATELLITE');
        }
        setZoom((z) => Math.max(z, 2.5));
      }
    },
    selectFenceWallShortcut: () => {
      setDrawLayer('CERCA_DIVISA');
      setDrawDashStyle('DASHED');
      setTool('DRAW_POLYLINE');
      setActiveDrawPoints([]);
    },
    selectTreePruningShortcut: () => {
      setManualTarget('PRUNING');
      setTool('MANUAL_CROSSHAIR');
      if (basemapMode === 'PURE_GRID' || basemapMode === 'CAD_CLEAN') {
        setBasemapMode('SATELLITE');
      }
      setZoom((z) => Math.max(z, 2.5));
    },
    toggleSnap: () => setSnapEnabled((s) => !s),
    undo: () => {
      void handleUndoCroqui();
    },
    redo: () => {
      void handleRedoCroqui();
    },
    autoOrganizeLabels: handleAutoOrganizeLabels,
    snapPolesToStreet: () => {
      void handleSnapPolesToStreet(
        selectedBlock?.type === 'POLE' ? selectedBlock.id : undefined,
      );
    },
    resetAllLabelOffsets,
    openQuantitativeModal: () => setShowQuantitativeModal(true),
    toggleBlocksDrawer: () => setBlocksDrawerOpen((v) => !v),
    autoConnectSequence: () => {
      void handleAutoConnectSequence();
    },
    applyLengthOnlyOnEqualSpans: () => {
      void handleApplyLengthOnlyOnEqualSpans();
    },
    quickVoiceCapture: () => {
      onQuickVoiceCapture?.();
    },
    openClearance: () => {
      onOpenClearance?.();
    },
    zoomOut: () => setZoom((z) => Math.max(0.2, Number((z * 0.82).toFixed(2)))),
    zoomIn: () => setZoom((z) => Math.min(15, Number((z * 1.22).toFixed(2)))),
    resetViewportFit: () => {
      setZoom(1);
      setPanUtm({ dE: 0, dN: 0 });
    },
    applyLabelScale,
    applySymbolScale,
    openSketchModal: () => setSketchModalOpen(true),
    focusSheetFrame,
    toggleSheetView: () => {
      setSheetViewEnabled((prev) => !prev);
      setZoom(1);
      setPanUtm({ dE: 0, dN: 0 });
    },
    cycleGridStyle,
    openA4Modal: () => setA4ModalOpen(true),
    exportDxf: async () => {
      try {
        const dxfText = generateDxfString({
          project,
          points,
          spans,
          fences,
          annotations,
          prunings,
          clearances,
          vectorDrawings,
          technicalSections,
          cemigBlocks,
          photos: [],
          serviceDrops: [],
          articulationSheets: paginationPlan.sheets,
        });
        const filename = buildServiceExportFilename(
          project.name,
          'CROQUI_CEMIG',
          'dxf',
        );
        const res = await exportTextFileNativeOrWeb(
          dxfText,
          filename,
          'application/dxf;charset=utf-8',
          `Exportar CAD AutoCAD (${filename})`,
        );
        setSnapshotStatus(
          res.savedPath
            ? `DXF salvo em ${res.savedPath}`
            : `DXF ${filename} exportado!`,
        );
        setTimeout(() => setSnapshotStatus(''), 5000);
      } catch (err) {
        setSnapshotStatus(
          `Erro DXF: ${err instanceof Error ? err.message : 'desconhecido'}`,
        );
      }
    },
    captureSnapshot: () => renderCroquiToPng(true),
    selectBasemapMode: (id) => {
      setBasemapMode(id);
      onUpdateProjectCroquiSettings?.({ basemapMode: id });
    },
    updateSatelliteProvider: (provId) => {
      onUpdateSatelliteProvider?.(provId);
    },
    updateSatOpacity: (nextOp) => {
      setSatOpacity(nextOp);
      onUpdateProjectCroquiSettings?.({ satOpacity: nextOp });
    },
    loadCadBasemap: () => {
      void loadCadBasemap();
    },
    toggleShowPrunings: (checked) => {
      setShowPrunings(checked);
      onUpdateProjectCroquiSettings?.({ showPrunings: checked });
    },
    toggleShowClearances: (checked) => {
      setShowClearances(checked);
      onUpdateProjectCroquiSettings?.({
        showClearances: checked,
      });
    },
    toggleShowGrid: (checked) => {
      const nextStyle: CroquiGridStyle = checked ? 'SUBTLE' : 'OFF';
      setShowGrid(checked);
      setGridStyle(nextStyle);
      onUpdateProjectCroquiSettings?.({
        showGrid: checked,
        gridStyle: nextStyle,
      });
    },
    toggleShowDetail1200: (checked) => {
      setShowDetail1200(checked);
      onUpdateProjectCroquiSettings?.({
        showDetail1200: checked,
      });
    },
    toggleLayersMenu: () => setLayersMenuOpen((v) => !v),
    closeLayersMenu: () => setLayersMenuOpen(false),
    toggleLayerVisibility,
    toggleShowManualSketches: (checked) => setShowManualSketches(checked),
  };

  return (
    <div
      className={
        isCanvasExpanded
          ? 'fixed inset-0 z-50 bg-slate-950 flex flex-col overflow-hidden'
          : 'h-full flex flex-col overflow-hidden'
      }
    >
      <style>{CROQUI_INTERACTION_PERF_CSS}</style>
      {/* Main Toolbar — 100% responsivo com rolagem horizontal suave em celulares < 480px (Memoized) */}
      {!isCanvasExpanded && (
        <CroquiMainToolbar
        sunlightMode={sunlightMode}
        tool={tool}
        drawLayer={drawLayer}
        manualTarget={manualTarget}
        snapEnabled={snapEnabled}
        canUndo={historyRef.current.canUndo}
        canRedo={historyRef.current.canRedo}
        pointsCount={points.length}
        hasLabelOffsets={Object.keys(labelOffsets).length > 0}
        blocksDrawerOpen={blocksDrawerOpen}
        cemigBlocksCount={cemigBlocks.length}
        spansCount={spans.length}
        hasQuickVoiceCapture={Boolean(onQuickVoiceCapture)}
        hasOpenClearance={Boolean(onOpenClearance)}
        zoom={zoom}
        labelScale={labelScale}
        symbolScale={symbolScale}
        manualSketchesCount={manualSketches.length}
        sheetsCount={paginationPlan.sheets.length}
        sheetViewEnabled={sheetViewEnabled}
        safeSheetIdx={safeSheetIdx}
        activeSheetCode={paginationPlan.sheets[safeSheetIdx]?.sheetCode ?? '01/01'}
        paginationFormat={paginationPlan.format}
        gridStyle={gridStyle}
        actions={toolbarActions}
        />
      )}

      {/* Georeferenced Basemap Selector Bar (Memoized) */}
      {!isCanvasExpanded && (
        <CroquiBasemapBar
        sunlightMode={sunlightMode}
        basemapMode={basemapMode}
        isSatView={isSatView}
        hasUpdateSatelliteProvider={Boolean(onUpdateSatelliteProvider)}
        satelliteProvider={satelliteProvider}
        satOpacity={satOpacity}
        satLoading={satLoading}
        cadLoading={cadLoading}
        cadData={cadData}
        showPrunings={showPrunings}
        pruningsCount={prunings.length}
        showClearances={showClearances}
        clearancesCount={clearances.length}
        gridStyle={gridStyle}
        showDetail1200={showDetail1200}
        layersMenuOpen={layersMenuOpen}
        layerVisibility={layerVisibility}
        manualSketchesCount={manualSketches.length}
        showManualSketches={showManualSketches}
        actions={toolbarActions}
        />
      )}

      {/* Contextual sub-bar for span / fence / draw / section / block / text / crosshair */}
      {!isCanvasExpanded &&
        (tool === 'ADD_SPAN' ||
        tool === 'PULL_NETWORK' ||
        tool === 'FREE_TRACE' ||
        tool === 'ADD_FENCE' ||
        tool === 'ADD_DIMENSION' ||
        tool === 'ADD_TEXT' ||
        tool === 'ADD_SECTION' ||
        tool === 'DRAW_POLYLINE' ||
        tool === 'DRAW_FREEHAND' ||
        tool === 'DRAW_LINE' ||
        tool === 'DRAW_POLYGON' ||
        tool === 'ERASE_DRAWING' ||
        tool === 'PLACE_BLOCK' ||
        tool === 'MANUAL_CROSSHAIR') && (
        <div className="px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 flex flex-wrap items-center gap-2 text-xs">
          {(tool === 'ADD_SPAN' ||
            tool === 'PULL_NETWORK' ||
            tool === 'FREE_TRACE') && (
            <>
              <span className="font-bold text-amber-400">
                {tool === 'PULL_NETWORK'
                  ? firstPoint
                    ? `Puxando de ${firstPoint.code} → Clique no próximo poste ou no mapa (Ponta Aberta)`
                    : 'Puxar Rede: Clique em um poste inicial'
                  : tool === 'FREE_TRACE'
                    ? freeTraceAnchor
                      ? 'Traçado Livre ativo → Clique no próximo vértice ou poste'
                      : 'Traçado Livre (Ponta Aberta): Clique em qualquer poste ou espaço livre'
                    : firstPoint
                      ? `Origem: ${firstPoint.code} → Clique no poste destino (Δ UTM auto)`
                      : 'Clique no Poste A e depois no Poste B'}
              </span>
              {lastSpanTemplate && (
                <button
                  type="button"
                  onClick={applyLastSpanTemplate}
                  className="px-2 py-0.5 rounded bg-sky-500 text-slate-950 font-black text-[10px]"
                  title="Copiar tipo de rede, bitola, status e altura do neutro do último vão lançado"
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
                  className={`px-2 py-0.5 rounded border text-[10px] font-black ${
                    repeatLastSpanContinuous
                      ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                      : 'border-slate-700 bg-slate-900 opacity-85'
                  }`}
                >
                  Auto-Rede: {repeatLastSpanContinuous ? 'ON' : 'OFF'}
                </button>
              )}
              {(firstPoint || freeTraceAnchor) && (
                <button
                  type="button"
                  onClick={() => {
                    setFirstPoint(null);
                    setFreeTraceAnchor(null);
                  }}
                  className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold text-[10px]"
                >
                  Finalizar Ponta Aberta
                </button>
              )}
              <div className="flex flex-wrap items-center gap-1">
                {(Object.keys(SPAN_PRESETS) as SpanTracePreset[]).map((presetKey) => (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => applySpanDraftPreset(presetKey)}
                    className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                      spanStyleDraft === presetKey
                        ? 'bg-amber-500 text-slate-950 border-amber-400'
                        : 'border-slate-700 bg-slate-900 opacity-85'
                    }`}
                  >
                    {SPAN_PRESETS[presetKey].label}
                  </button>
                ))}
              </div>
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
                value={spanLabelModeDraft}
                onChange={(e) => setSpanLabelModeDraft(e.target.value as SpanLabelMode)}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
                title="Exibição do rótulo no vão"
              >
                <option value="FULL">Metragem + Cabo</option>
                <option value="LENGTH_ONLY">Somente Metragem (ex: 30m)</option>
                <option value="VR">VR = XXm (Vão Real)</option>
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
                  <option value={CABLE_TBD_VALUE}>MT: {CABLE_TBD_OPTION_LABEL}</option>
                  {CEMIG_MT_CABLE_PRESETS.map((c) => (
                    <option key={c} value={c}>
                      MT: {c}
                    </option>
                  ))}
                </select>
              )}
              {spanNet !== 'MT' && (
                <>
                  {(spanNet === 'BT' || spanNet === 'MT_BT') && (
                    <div className="flex items-center rounded border border-slate-700 overflow-hidden text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={() => {
                          setSpanBtTopology('MULTIPLEXADA');
                          if (!CEMIG_BT_MULTIPLEXED_CABLES.includes(spanCableBt as (typeof CEMIG_BT_MULTIPLEXED_CABLES)[number])) {
                            setSpanCableBt(CEMIG_BT_MULTIPLEXED_CABLES[0]);
                          }
                        }}
                        className={`px-2 py-1 ${
                          spanBtTopology === 'MULTIPLEXADA'
                            ? 'bg-sky-500 text-slate-950'
                            : 'bg-slate-900 text-slate-300'
                        }`}
                      >
                        Mux BT
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSpanBtTopology('CONVENCIONAL');
                          if (!CEMIG_BT_CONVENTIONAL_CABLES.includes(spanCableBt as (typeof CEMIG_BT_CONVENTIONAL_CABLES)[number])) {
                            setSpanCableBt(CEMIG_BT_CONVENTIONAL_CABLES[0]);
                          }
                        }}
                        className={`px-2 py-1 ${
                          spanBtTopology === 'CONVENCIONAL'
                            ? 'bg-cyan-500 text-slate-950'
                            : 'bg-slate-900 text-slate-300'
                        }`}
                        title="Rede Convencional de Baixa Tensão (Roldana / Armação Secundária)"
                      >
                        Conv. (Roldana)
                      </button>
                    </div>
                  )}
                  <select
                    value={spanCableBt}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSpanCableBt(val);
                      if (CEMIG_BT_CONVENTIONAL_CABLES.includes(val as (typeof CEMIG_BT_CONVENTIONAL_CABLES)[number])) {
                        setSpanBtTopology('CONVENCIONAL');
                      } else if (CEMIG_BT_MULTIPLEXED_CABLES.includes(val as (typeof CEMIG_BT_MULTIPLEXED_CABLES)[number])) {
                        setSpanBtTopology('MULTIPLEXADA');
                      }
                    }}
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
                    title="Cabo BT"
                  >
                    <option value={CABLE_TBD_VALUE}>BT: {CABLE_TBD_OPTION_LABEL}</option>
                    <optgroup label="BT Multiplexada">
                      {CEMIG_BT_MULTIPLEXED_CABLES.map((c) => (
                        <option key={c} value={c}>
                          BT: {c}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="BT Convencional (Roldana / Nu)">
                      {CEMIG_BT_CONVENTIONAL_CABLES.map((c) => (
                        <option key={c} value={c}>
                          BT Conv: {c}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Subterrâneo / IP / Sem BT">
                      {CEMIG_SUBTERRANEAN_CABLES.map((c) => (
                        <option key={c} value={c}>
                          BT: {c}
                        </option>
                      ))}
                      <option value="Sem BT">BT: Sem BT</option>
                    </optgroup>
                  </select>
                </>
              )}
              <input
                type="number"
                step="0.1"
                min={0}
                value={spanNeutralHeightDraft}
                onChange={(e) => setSpanNeutralHeightDraft(e.target.value)}
                placeholder="Neutro (m)"
                title="Altura do neutro (m)"
                className="w-20 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs font-mono"
              />
            </>
          )}
          {tool === 'ADD_FENCE' && (
            <>
              <span className="font-bold text-amber-400">
                {fenceVertices.length === 0
                  ? 'Traçar Cerca: clique nos pontos ou atrás da linha de postes'
                  : `${fenceVertices.length} vértice(s) • Extensão linear: ${fenceDraftTotalLengthM.toFixed(1)} m`}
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
              {fenceVertices.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFenceVertices((prev) => prev.slice(0, -1))}
                  className="px-2 py-1 rounded border border-slate-600 text-[11px] font-bold flex items-center gap-1"
                >
                  <Undo2 className="w-3 h-3" />
                  Desfazer
                </button>
              )}
              {fenceVertices.length >= 2 && (
                <button
                  type="button"
                  onClick={() => void handleFinishContinuousFence()}
                  className="px-2.5 py-1 rounded bg-emerald-500 text-slate-950 font-black text-[11px]"
                >
                  Finalizar Cerca ({fenceDraftTotalLengthM.toFixed(1)}m)
                </button>
              )}
            </>
          )}
          {tool === 'ADD_DIMENSION' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-amber-400">
                {dimensionStartPt
                  ? 'Clique no Ponto B (ou 2º poste) para fixar a Cota Linear em metros UTM'
                  : 'Régua CAD (2 cliques): clique no Ponto A (poste ou canto) e depois no Ponto B'}
              </span>
              {dimensionStartPt && (
                <button
                  type="button"
                  onClick={() => {
                    setDimensionStartPt(null);
                    setFirstPoint(null);
                  }}
                  className="px-2 py-0.5 rounded border border-slate-600 text-[11px]"
                >
                  Cancelar Ponto A
                </button>
              )}
            </div>
          )}
          {tool === 'ADD_TEXT' && (
            <div className="w-full flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Ex: RUA ASFALTADA, ACESSO FAZENDA, DER-MG KM 14..."
                className="bg-slate-900 border border-slate-700 rounded px-2.5 py-1 text-xs flex-1 min-w-[200px] max-w-sm"
              />
              <label className="flex items-center gap-1 text-[11px]">
                <span>Tamanho:</span>
                <select
                  value={textFontSize}
                  onChange={(e) => setTextFontSize(Number(e.target.value))}
                  className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-xs"
                >
                  {[9, 10, 12, 14, 16, 20].map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}pt
                    </option>
                  ))}
                </select>
              </label>
              {['RUA ASFALTADA', 'ACESSO FAZENDA', 'DER-MG KM'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTextInput(preset)}
                  className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900 text-[10px] font-bold hover:border-amber-400"
                >
                  {preset}
                </button>
              ))}
              <span className="opacity-75">Clique na prancha para inserir (DXF TEXTOS_NOTAS)</span>
            </div>
          )}
          {(tool === 'DRAW_POLYLINE' ||
            tool === 'DRAW_FREEHAND' ||
            tool === 'DRAW_LINE' ||
            tool === 'DRAW_POLYGON' ||
            tool === 'ERASE_DRAWING') && (
            <div className="w-full flex flex-wrap items-center gap-2">
              <span className="font-black text-sky-400">
                {tool === 'ERASE_DRAWING'
                  ? 'Clique sobre qualquer traço desenhado para apagar'
                  : tool === 'DRAW_FREEHAND'
                    ? 'Arraste o dedo/mouse sobre o satélite para desenhar'
                    : tool === 'DRAW_LINE'
                      ? activeDrawPoints.length === 0
                        ? 'Clique no início da linha'
                        : 'Clique no fim da linha'
                      : `Vértices: ${activeDrawPoints.length} • Clique para marcar vértices`}
              </span>
              {tool !== 'ERASE_DRAWING' && (
                <>
                  <select
                    value={drawLayer}
                    onChange={(e) => setDrawLayer(e.target.value as VectorDrawingLayer)}
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
                  >
                    <option value="MEIO_FIO_RUA">Camada: Vias / Meio-Fio (DXF VIAS_MEIO_FIO)</option>
                    <option value="EDIFICACAO_LOTE">Camada: Edificação / Construção (DXF EDIFICACOES)</option>
                    <option value="CERCA_DIVISA">Camada: Muro / Divisa Lote (DXF DIVISAS_LOTES)</option>
                    <option value="ANOTACAO">Camada: Anotação Livre</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setDrawDashStyle((d) => (d === 'DASHED' ? 'SOLID' : 'DASHED'))
                    }
                    className={`px-2 py-1 rounded border text-[11px] font-bold ${
                      drawDashStyle === 'DASHED'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                        : 'border-slate-600'
                    }`}
                  >
                    Traço: {drawDashStyle === 'DASHED' ? 'Tracejado' : 'Contínuo'}
                  </button>
                  <select
                    value={drawWidth}
                    onChange={(e) => setDrawWidth(Number(e.target.value))}
                    className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs"
                  >
                    <option value={1.5}>Espessura: Fina (1.5px)</option>
                    <option value={3}>Espessura: Média (3px)</option>
                    <option value={5}>Espessura: Grossa (5px)</option>
                  </select>
                  <div className="flex items-center gap-1" title="Cores da Caneta Livre">
                    {(
                      [
                        ['#2563EB', 'Azul'],
                        ['#EF4444', 'Vermelho'],
                        ['#22C55E', 'Verde'],
                        ['#FACC15', 'Amarelo'],
                        ['#F8FAFC', 'Branco'],
                        ['#0F172A', 'Preto'],
                        ['#06B6D4', 'Ciano'],
                      ] as const
                    ).map(([c, lbl]) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setDrawColor(c)}
                        className={`w-5 h-5 rounded-full border-2 ${
                          drawColor === c ? 'border-amber-400 scale-110' : 'border-slate-600'
                        }`}
                        style={{ backgroundColor: c }}
                        title={lbl}
                      />
                    ))}
                  </div>
                  {onDeleteVectorDrawing && vectorDrawings.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const lastStroke = vectorDrawings[vectorDrawings.length - 1];
                        if (lastStroke) void onDeleteVectorDrawing(lastStroke.id);
                      }}
                      className="px-2 py-1 rounded border border-amber-500/50 bg-amber-500/15 text-amber-300 text-[11px] font-bold"
                      title="Desfazer último traço livre desenhado"
                    >
                      Desfazer Traço
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowVectorDrawings((v) => !v)}
                    className={`px-2 py-1 rounded border text-[11px] font-bold ${
                      showVectorDrawings
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-600 opacity-70'
                    }`}
                  >
                    {showVectorDrawings ? 'Traços: Visíveis' : 'Traços: Ocultos'}
                  </button>
                </>
              )}
              {(tool === 'DRAW_POLYLINE' || tool === 'DRAW_POLYGON') &&
                activeDrawPoints.length >= 2 && (
                  <button
                    type="button"
                    onClick={async () => {
                      const pts = activeDrawPoints;
                      setActiveDrawPoints([]);
                      await saveVectorStroke(
                        tool === 'DRAW_POLYGON' ? 'POLYGON' : 'POLYLINE',
                        pts,
                        tool === 'DRAW_POLYGON',
                      );
                    }}
                    className="px-2.5 py-1 rounded bg-emerald-500 text-slate-950 font-black text-[11px]"
                  >
                    Concluir {tool === 'DRAW_POLYGON' ? 'Edificação' : 'Traço'} ({activeDrawPoints.length} pts)
                  </button>
                )}
              {drawLayer === 'MEIO_FIO_RUA' && (
                <div className="flex flex-wrap items-center gap-1 border-l border-slate-700 pl-2">
                  <span className="text-[10px] font-bold text-sky-300">Largura Via (m):</span>
                  {['7.0', '9.0', '12.0'].map((wPreset) => (
                    <button
                      key={wPreset}
                      type="button"
                      onClick={() => setOffsetWidthM(wPreset)}
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                        offsetWidthM === wPreset
                          ? 'bg-sky-500 text-slate-950 border-sky-400 font-black'
                          : 'border-slate-700'
                      }`}
                    >
                      {wPreset}m
                    </button>
                  ))}
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="60"
                    value={offsetWidthM}
                    onChange={(e) => setOffsetWidthM(e.target.value)}
                    className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] font-mono"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setOffsetSide((s) => (s === 'RIGHT' ? 'LEFT' : 'RIGHT'))
                    }
                    className="px-1.5 py-0.5 rounded border border-slate-600 text-[10px] font-bold"
                    title="Lado do offset paralelo"
                  >
                    {offsetSide === 'RIGHT' ? 'Lado Dir.' : 'Lado Esq.'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGenerateParallelCurb()}
                    className="px-2 py-1 rounded bg-sky-500 text-slate-950 font-black text-[11px]"
                    title="Gera automaticamente a borda paralela oposta em UTM e cota a largura"
                  >
                    Gerar Meio-Fio Oposto (Offset)
                  </button>
                </div>
              )}
              {vectorDrawings.length > 0 && onDeleteVectorDrawing && (
                <button
                  type="button"
                  onClick={() => {
                    const last = vectorDrawings[vectorDrawings.length - 1];
                    if (last) void onDeleteVectorDrawing(last.id);
                  }}
                  className="px-2 py-1 rounded border border-slate-600 text-[11px] font-bold flex items-center gap-1 ml-auto"
                >
                  <Undo2 className="w-3 h-3" />
                  Desfazer Último ({vectorDrawings.length})
                </button>
              )}
            </div>
          )}
          {tool === 'ADD_SECTION' && (
            <div className="w-full flex flex-wrap items-center gap-2">
              <span className="font-bold text-purple-300">
                {sectionVertices.length === 0
                  ? 'Clique no ponto A da seção transversal / corte técnico'
                  : 'Clique no ponto B para gerar o Perfil Altimétrico do Corte'}
              </span>
              {technicalSections.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 ml-auto">
                  {technicalSections.map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setSelectedSection(sec)}
                      className="px-2 py-0.5 rounded bg-purple-500/20 border border-purple-500/40 text-purple-200 text-[11px] font-bold"
                    >
                      {sec.label} ({sec.lengthM.toFixed(1)}m)
                    </button>
                  ))}
                </div>
              )}
            </div>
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
                    : `${(getLiveTelemetry().elevation ?? telemetry?.elevation ?? 0).toFixed(2)}m`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {points.length > 0 && (
                  <>
                    <select
                      value={crosshairRefPointId}
                      onChange={(e) => setCrosshairRefPointId(e.target.value)}
                      className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-[11px] text-sky-300 font-bold"
                      title="Ponto de Referência para régua da mira"
                    >
                      <option value="LAST">
                        Ref: Último ({[...points].sort((a, b) => a.sequenceNumber - b.sequenceNumber)[points.length - 1]?.code})
                      </option>
                      {points.map((p) => (
                        <option key={p.id} value={p.id}>
                          Ref: {p.code}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setCrosshairRadiusLock((v) => !v)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold border ${
                        crosshairRadiusLock
                          ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                          : 'border-slate-700 text-cyan-300'
                      }`}
                    >
                      Travar Raio
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={crosshairRadiusM}
                      onChange={(e) => setCrosshairRadiusM(e.target.value)}
                      className="w-14 bg-slate-900 border border-slate-700 rounded px-1.5 py-1 text-[11px] font-mono"
                    />
                    <span className="text-[11px] opacity-75">m</span>
                  </>
                )}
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

      {/* Collapsible CEMIG Blocks Palette Drawer */}
      {blocksDrawerOpen && (
        <div className="shrink-0 border-b border-slate-700 bg-slate-900/95 text-slate-100 p-2.5 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-black text-amber-400 flex items-center gap-1 mr-1">
                <PackagePlus className="w-4 h-4" />
                Biblioteca CEMIG:
              </span>
              {(
                [
                  ['ALL', 'Todos'],
                  ['POSTES', CEMIG_BLOCK_CATEGORY_LABELS.POSTES],
                  ['TRAFOS', CEMIG_BLOCK_CATEGORY_LABELS.TRAFOS],
                  ['PROTECAO', CEMIG_BLOCK_CATEGORY_LABELS.PROTECAO],
                  ['MANOBRA_IP', CEMIG_BLOCK_CATEGORY_LABELS.MANOBRA_IP],
                  ['REFERENCIAS', CEMIG_BLOCK_CATEGORY_LABELS.REFERENCIAS],
                ] as const
              ).map(([cat, lbl]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setBlocksCategoryFilter(cat)}
                  className={`px-2 py-0.5 rounded-lg text-[11px] font-bold border ${
                    blocksCategoryFilter === cat
                      ? 'bg-sky-500 text-slate-950 border-sky-400'
                      : 'border-slate-700 opacity-75'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold opacity-70">Cor/Status:</span>
              {(['IMPLANTAR', 'EXISTENTE', 'RETIRAR', 'DESLOCAR'] as PoleStatus[]).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setPlacingBlockStatus(st)}
                    style={{
                      borderColor:
                        placingBlockStatus === st ? CEMIG_COLORS[st].hex : undefined,
                      backgroundColor:
                        placingBlockStatus === st
                          ? `${CEMIG_COLORS[st].hex}30`
                          : undefined,
                    }}
                    className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                      placingBlockStatus === st ? '' : 'border-slate-700 opacity-70'
                    }`}
                  >
                    {st}
                  </button>
                ),
              )}
              <button
                type="button"
                onClick={() => setBlocksDrawerOpen(false)}
                className="p-1 rounded border border-slate-700 ml-1"
                title="Fechar biblioteca"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pb-1">
            <span className="text-[10px] font-bold text-amber-300">Atalho Fly-Tap:</span>
            {(
              [
                ['FLY_TAP_MT', 'EXISTENTE', 'Fly-Tap MT Exist.', '#0F172A'],
                ['FLY_TAP_MT', 'IMPLANTAR', 'Fly-Tap MT Nova', '#EF4444'],
                ['FLY_TAP_BT', 'EXISTENTE', 'Fly-Tap BT Exist.', '#0F172A'],
                ['FLY_TAP_BT', 'IMPLANTAR', 'Fly-Tap BT Nova', '#EF4444'],
                ['FLY_TAP_MT_BT', 'EXISTENTE', 'Fly-Tap MT×BT Exist.', '#0F172A'],
                ['FLY_TAP_MT_BT', 'IMPLANTAR', 'Fly-Tap MT×BT Nova', '#EF4444'],
              ] as const
            ).map(([k, st, lbl, dotColor]) => {
              const isAct =
                tool === 'PLACE_BLOCK' &&
                placingBlockKind === k &&
                placingBlockStatus === st;
              return (
                <button
                  key={`${k}-${st}`}
                  type="button"
                  onClick={() => {
                    setPlacingBlockKind(k);
                    setPlacingBlockStatus(st);
                    setTool('PLACE_BLOCK');
                  }}
                  className={`px-2 py-0.5 rounded-full border text-[10px] font-bold flex items-center gap-1 ${
                    isAct
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-slate-950/70 hover:border-sky-400'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-white shrink-0"
                    style={{ backgroundColor: dotColor }}
                  />
                  {lbl}
                </button>
              );
            })}
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1 havoc-scroll">
            {ALL_CEMIG_CAD_BLOCKS.filter(
              (b) =>
                blocksCategoryFilter === 'ALL' ||
                b.category === blocksCategoryFilter,
            ).map((def) => {
              const active =
                tool === 'PLACE_BLOCK' && placingBlockKind === def.kind;
              return (
                <button
                  key={def.kind}
                  type="button"
                  onClick={() => {
                    setPlacingBlockKind(def.kind);
                    setPlacingBlockStatus(def.defaultStatus);
                    setTool('PLACE_BLOCK');
                  }}
                  className={`shrink-0 w-24 rounded-xl border p-1.5 flex flex-col items-center gap-1 transition ${
                    active
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-slate-950/70 hover:border-sky-400'
                  }`}
                >
                  <svg viewBox="-26 -24 52 46" className="w-12 h-10 overflow-visible">
                    <CemigBlockSymbol
                      kind={def.kind}
                      status={active ? placingBlockStatus : def.defaultStatus}
                      kva={def.defaultKva}
                      powerW={def.defaultPowerW}
                      scale={0.9}
                    />
                  </svg>
                  <span className="text-[10px] font-bold text-center leading-tight line-clamp-1">
                    {def.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
          {tool === 'PLACE_BLOCK' && (
            <div className="flex items-center justify-between text-[11px] bg-amber-500/15 border border-amber-500/40 rounded-lg px-2.5 py-1">
              <span className="font-bold text-amber-300">
                Modo Carimbo Ativo: {findCemigBlockDefinition(placingBlockKind).name} ({placingBlockStatus}) — Toque na prancha para inserir
              </span>
              <button
                type="button"
                onClick={() => setTool('SELECT')}
                className="px-2 py-0.5 rounded bg-slate-800 border border-slate-600 font-bold text-slate-200"
              >
                Concluir (Mover/Girar)
              </button>
            </div>
          )}
        </div>
      )}

      {angleAlertBanner && (
        <div className="px-3 py-1.5 bg-amber-500/20 border-b border-amber-500/50 flex items-center justify-between gap-2 text-[11px] text-amber-200">
          <span className="font-bold">
            ⚠ {angleAlertBanner}
          </span>
          <button
            type="button"
            onClick={() => setAngleAlertBanner(null)}
            className="px-2 py-0.5 rounded border border-amber-400/50 text-[10px] font-bold text-amber-100 shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Selected Block Direct Manipulation Bar (Move / Rotate / Scale / Duplicate / Delete) */}
      {selectedBlock &&
        (() => {
          const isManual = selectedBlock.type === 'MANUAL';
          const manualBlk = isManual
            ? cemigBlocks.find((b) => b.id === selectedBlock.id)
            : undefined;
          const polePt = !isManual
            ? points.find((p) => p.id === selectedBlock.id)
            : undefined;
          if (!manualBlk && !polePt) return null;

          const curDeg =
            rotatingPreviewDeg &&
            rotatingPreviewDeg.type === selectedBlock.type &&
            rotatingPreviewDeg.id === selectedBlock.id
              ? rotatingPreviewDeg.deg
              : isManual
                ? manualBlk!.rotationDeg
                : polePt!.rotationDeg ?? polePt!.blockRotationDeg ?? 0;
          const curScale = isManual
            ? manualBlk!.scale
            : polePt!.blockScale ?? 1;

          const applyDeg = (nextDeg: number) => {
            pendingPointerStateRef.current.rotating = undefined;
            setRotatingPreviewDeg(null);
            const norm = ((Math.round(nextDeg) % 360) + 360) % 360;
            if (isManual && manualBlk && onUpdateCemigBlock) {
              void onUpdateCemigBlock({
                ...manualBlk,
                rotationDeg: norm,
                updatedAt: new Date().toISOString(),
              });
            } else if (polePt && onUpdatePointBlockTransform) {
              void onUpdatePointBlockTransform(polePt.id, {
                blockRotationDeg: norm,
                rotationDeg: norm,
              });
            }
          };

          const applyScale = (nextScale: number) => {
            const clamped = Math.max(0.5, Math.min(2.5, Number(nextScale.toFixed(2))));
            if (isManual && manualBlk && onUpdateCemigBlock) {
              void onUpdateCemigBlock({
                ...manualBlk,
                scale: clamped,
                updatedAt: new Date().toISOString(),
              });
            } else if (polePt && onUpdatePointBlockTransform) {
              void onUpdatePointBlockTransform(polePt.id, {
                blockScale: clamped,
              });
            }
          };

          return (
            <div
              className="shrink-0 w-full max-w-full border-b border-amber-500/40 bg-slate-900 px-2.5 py-1.5 overflow-x-auto no-scrollbar text-xs text-slate-100"
              style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x' }}
            >
              <div className="flex flex-nowrap items-center justify-between gap-2 min-w-full w-max whitespace-nowrap">
              <div className="flex flex-nowrap items-center gap-2 shrink-0">
                <span className="font-black text-amber-400 flex items-center gap-1">
                  <RotateCw className="w-3.5 h-3.5" />
                  {isManual
                    ? findCemigBlockDefinition(manualBlk!.kind).shortLabel
                    : `Poste ${polePt!.code}`}
                </span>
                <span className="font-mono text-[11px] bg-slate-800 px-1.5 py-0.5 rounded">
                  {curDeg}° • {Math.round(curScale * 100)}%
                </span>
                <FastRotationSlider
                  min={0}
                  max={359}
                  value={curDeg}
                  onLiveInput={(deg) => {
                    schedulePointerState({
                      rotating: {
                        type: selectedBlock.type,
                        id: selectedBlock.id,
                        deg,
                      },
                    });
                  }}
                  onCommit={(deg) => applyDeg(deg)}
                  accentClass="accent-amber-500"
                  title="Ângulo de rotação em graus"
                />
                <input
                  type="number"
                  min={0}
                  max={359}
                  step={1}
                  value={curDeg}
                  onChange={(e) => applyDeg(Number(e.target.value) || 0)}
                  className="w-14 px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-[11px] text-center"
                  title="Ângulo exato (0° a 359°)"
                />
                <button
                  type="button"
                  onClick={() => {
                    const nextDeg = ((Math.round(curDeg + 180) % 360) + 360) % 360;
                    if (
                      !isManual &&
                      polePt &&
                      polePt.assemblyLocked !== false &&
                      polePt.guyingAnchors?.length &&
                      onUpdatePointBlockTransform
                    ) {
                      void onUpdatePointBlockTransform(polePt.id, {
                        blockRotationDeg: nextDeg,
                        rotationDeg: nextDeg,
                        guyingAnchors: polePt.guyingAnchors.map((anc) => ({
                          ...anc,
                          angleDeg: ((Math.round(anc.angleDeg + 180) % 360) + 360) % 360,
                        })),
                      });
                    } else {
                      applyDeg(curDeg + 180);
                    }
                  }}
                  className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/60 text-cyan-300 font-bold text-[10px]"
                  title="Espelhar/girar todo o conjunto em 180° para o lado oposto da via"
                >
                  Lado Oposto (180°)
                </button>
                {polePt && onUpdatePointBlockTransform && (
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdatePointBlockTransform(polePt.id, {
                        assemblyLocked: !(polePt.assemblyLocked !== false),
                      })
                    }
                    className={`px-2 py-0.5 rounded border font-bold text-[10px] ${
                      polePt.assemblyLocked !== false
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                        : 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                    }`}
                    title="Travado: gira postes e acessórios em bloco único | Solto: permite orientar equipamentos separado"
                  >
                    {polePt.assemblyLocked !== false ? 'Conjunto: Travado' : 'Conjunto: Solto'}
                  </button>
                )}
                <div className="flex items-center gap-1">
                  {([-90, -45, -15, 15, 45, 90] as const).map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() => applyDeg(curDeg + delta)}
                      className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-[10px] hover:border-amber-400"
                    >
                      {delta > 0 ? `+${delta}°` : `${delta}°`}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => applyDeg(0)}
                    className="px-1.5 py-0.5 rounded border border-slate-700 font-mono text-[10px]"
                  >
                    0°
                  </button>
                  <button
                    type="button"
                    onClick={() => setRotationSnap15((v) => !v)}
                    className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                      rotationSnap15
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'border-slate-700 opacity-70'
                    }`}
                    title="Trava a rotação livre da alça a cada 15°"
                  >
                    Snap 15° {rotationSnap15 ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetE = isManual ? manualBlk!.easting : polePt!.easting;
                      const targetN = isManual ? manualBlk!.northing : polePt!.northing;
                      const streetAngle = computeNearestStreetAngleDeg(
                        targetE,
                        targetN,
                        vectorDrawings,
                        cadData?.roads ?? [],
                      );
                      if (streetAngle === null) {
                        setSnapshotStatus(
                          'Trace um Meio-Fio ou ative Ruas OSM para alinhar o bloco à rua.',
                        );
                        setTimeout(() => setSnapshotStatus(''), 3000);
                        return;
                      }
                      applyDeg(streetAngle);
                      setSnapshotStatus(`Bloco alinhado à rua (${streetAngle}°)!`);
                      setTimeout(() => setSnapshotStatus(''), 2500);
                    }}
                    className="px-2 py-0.5 rounded bg-sky-500/20 border border-sky-400/60 text-sky-300 font-bold text-[10px] flex items-center gap-1"
                    title="Girar automaticamente o bloco/cruzeta paralelo ao meio-fio mais próximo"
                  >
                    <Compass className="w-3 h-3" />
                    Alinhar Bloco à Rua
                  </button>
                  {polePt && (
                    <button
                      type="button"
                      onClick={() => {
                        const spAng = poleSpanAnglesMap.get(polePt.id)?.angles[0];
                        if (typeof spAng === 'number') {
                          applyDeg(spAng);
                          setSnapshotStatus(`Poste ${polePt.code} alinhado à rede (${Math.round(spAng)}°)!`);
                          setTimeout(() => setSnapshotStatus(''), 2500);
                        }
                      }}
                      className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/60 text-emerald-300 font-bold text-[10px]"
                      title="Alinhar Poste DT / equipamento ao azimute do vão conectado"
                    >
                      Alinhar à Rede
                    </button>
                  )}
                  {polePt && polePt.status === 'DESLOCAR' && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetPt =
                          (polePt.displacementTargetPointId
                            ? points.find((p) => p.id === polePt.displacementTargetPointId)
                            : undefined) ??
                          points.find((p) => p.sequenceNumber === polePt.sequenceNumber + 1) ??
                          points.find((p) => p.id !== polePt.id);
                        if (targetPt) {
                          const deg = Math.round(
                            (Math.atan2(-(targetPt.northing - polePt.northing), targetPt.easting - polePt.easting) *
                              180) /
                              Math.PI,
                          );
                          applyDeg(deg);
                          setSnapshotStatus(`Seta DESLOCAR apontada para ${targetPt.code}!`);
                          setTimeout(() => setSnapshotStatus(''), 2500);
                        }
                      }}
                      className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-amber-300 font-bold text-[10px]"
                      title="Apontar seta DESLOCAR para o destino / próximo ponto"
                    >
                      Apontar p/ Próximo Ponto
                    </button>
                  )}
                  {polePt && onMovePoint && (
                    <button
                      type="button"
                      onClick={() => void handleSnapPolesToStreet(polePt.id)}
                      className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/60 text-cyan-300 font-bold text-[10px]"
                      title="Desloca perpendicularmente este poste até encostar na linha da rua / meio-fio desenhada mais próxima"
                    >
                      Encostar na Rua
                    </button>
                  )}
                  {polePt && polePt.grounding && polePt.groundingMt && onUpdatePointBlockTransform && (
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdatePointBlockTransform(polePt.id, {
                          groundingLayout:
                            polePt.groundingLayout === 'SEPARADO'
                              ? 'LADO_A_LADO'
                              : 'SEPARADO',
                        })
                      }
                      className="px-2 py-0.5 rounded bg-teal-500/20 border border-teal-400/60 text-teal-300 font-bold text-[10px]"
                      title="Alternar posicionamento de AT-MT e AT-BT (lado a lado ou separados)"
                    >
                      AT MT/BT: {polePt.groundingLayout === 'SEPARADO' ? 'Separados' : 'Lado a Lado'}
                    </button>
                  )}
                  {polePt && polePt.hasSurgeArresterBt && onUpdatePointBlockTransform && (
                    <button
                      type="button"
                      onClick={() => {
                        const cur = polePt.ladoPrBt ?? (polePt.grounding ? 'ESQUERDA' : 'DIREITA');
                        void onUpdatePointBlockTransform(polePt.id, {
                          ladoPrBt: cur === 'ESQUERDA' ? 'DIREITA' : 'ESQUERDA',
                        });
                      }}
                      className="px-2 py-0.5 rounded bg-purple-500/20 border border-purple-400/60 text-purple-300 font-bold text-[10px]"
                    >
                      Inverter Lado PR-BT ↔
                    </button>
                  )}
                  {polePt && polePt.switchType && onUpdatePointBlockTransform && (
                    <div className="flex items-center gap-0.5 border-l border-slate-700 pl-1.5">
                      <span className="text-[10px] text-amber-300 font-bold mr-0.5">Chave:</span>
                      {(
                        [
                          ['ESQUERDA', 'Esq'],
                          ['DIREITA', 'Dir'],
                          ['FRENTE', 'Frente'],
                          ['ATRAS', 'Atrás'],
                        ] as const
                      ).map(([sv, sl]) => {
                        const isKnife = polePt.switchType === 'CHAVE_FACA';
                        const activeSide = isKnife
                          ? polePt.ladoChaveFaca
                          : polePt.ladoChaveFusivel;
                        return (
                          <button
                            key={sv}
                            type="button"
                            onClick={() =>
                              void onUpdatePointBlockTransform(
                                polePt.id,
                                isKnife
                                  ? { ladoChaveFaca: sv }
                                  : { ladoChaveFusivel: sv },
                              )
                            }
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                              activeSide === sv
                                ? 'bg-amber-500 text-slate-950 border-amber-300'
                                : 'border-slate-700 opacity-75'
                            }`}
                          >
                            {sl}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 border-l border-slate-700 pl-2">
                  <button
                    type="button"
                    onClick={() => {
                      applyScale(curScale - 0.15);
                      applyLabelScale(labelScale - 0.15);
                    }}
                    className="px-1.5 py-0.5 rounded border border-slate-700 font-bold text-[11px]"
                    title="Reduzir bloco e etiquetas"
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      applyScale(1);
                      applyLabelScale(1);
                    }}
                    className="px-1.5 py-0.5 rounded border border-slate-700 font-mono text-[10px]"
                    title="Restaurar escala 1:1 do bloco e etiquetas"
                  >
                    1:1
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      applyScale(curScale + 0.15);
                      applyLabelScale(labelScale + 0.15);
                    }}
                    className="px-1.5 py-0.5 rounded border border-slate-700 font-bold text-[11px]"
                    title="Ampliar bloco e etiquetas"
                  >
                    A+
                  </button>
                  <span className="text-[10px] opacity-70 ml-1">Bloco:</span>
                  <button
                    type="button"
                    onClick={() => applyScale(curScale - 0.15)}
                    disabled={curScale <= 0.5}
                    className="px-1.5 py-0.5 rounded border border-slate-700 font-bold text-[11px] disabled:opacity-40"
                    title="Reduzir apenas este bloco (mín. 0.5x)"
                  >
                    -
                  </button>
                  <button
                    type="button"
                    onClick={() => applyScale(1)}
                    className="px-1.5 py-0.5 rounded border border-slate-700 font-mono text-[10px]"
                    title="Restaurar escala individual 1.0x"
                  >
                    {curScale.toFixed(1)}x
                  </button>
                  <button
                    type="button"
                    onClick={() => applyScale(curScale + 0.15)}
                    disabled={curScale >= 2.5}
                    className="px-1.5 py-0.5 rounded border border-slate-700 font-bold text-[11px] disabled:opacity-40"
                    title="Ampliar apenas este bloco (máx. 2.5x)"
                  >
                    +
                  </button>
                </div>

                {isManual && manualBlk && onUpdateCemigBlock && (
                  <div className="flex flex-nowrap shrink-0 items-center gap-1 border-l border-slate-700 pl-2">
                    {isFlyTapBlockKind(manualBlk.kind) && (
                      <div className="flex items-center gap-0.5 mr-1">
                        {(['FLY_TAP_MT', 'FLY_TAP_BT', 'FLY_TAP_MT_BT'] as const).map((ftKind) => (
                          <button
                            key={ftKind}
                            type="button"
                            onClick={() => {
                              const prevDefault = formatDefaultFlyTapLabel(
                                manualBlk.kind as 'FLY_TAP_MT' | 'FLY_TAP_BT' | 'FLY_TAP_MT_BT',
                                manualBlk.status,
                              );
                              const nextLbl =
                                !manualBlk.label || manualBlk.label === prevDefault
                                  ? formatDefaultFlyTapLabel(ftKind, manualBlk.status)
                                  : manualBlk.label;
                              void onUpdateCemigBlock({
                                ...manualBlk,
                                kind: ftKind,
                                label: nextLbl,
                                updatedAt: new Date().toISOString(),
                              });
                            }}
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-black ${
                              manualBlk.kind === ftKind
                                ? 'bg-amber-500 text-slate-950 border-amber-300'
                                : 'border-slate-700 opacity-75'
                            }`}
                          >
                            {ftKind === 'FLY_TAP_MT_BT'
                              ? 'MT×BT'
                              : ftKind === 'FLY_TAP_MT'
                                ? 'MT'
                                : 'BT'}
                          </button>
                        ))}
                      </div>
                    )}
                    <input
                      type="text"
                      value={manualBlk.label ?? ''}
                      onChange={(e) =>
                        void onUpdateCemigBlock({
                          ...manualBlk,
                          label: e.target.value,
                          updatedAt: new Date().toISOString(),
                        })
                      }
                      placeholder={isFlyTapBlockKind(manualBlk.kind) ? 'FT / Rótulo...' : 'Etiqueta...'}
                      className="w-24 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[11px]"
                    />
                    {isFlyTapBlockKind(manualBlk.kind) && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateCemigBlock({
                              ...manualBlk,
                              label: 'FT',
                              updatedAt: new Date().toISOString(),
                            })
                          }
                          className="px-1.5 py-0.5 rounded border border-slate-700 text-[10px] font-bold"
                          title="Usar rótulo curto FT"
                        >
                          FT
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const key = `flytap:${manualBlk.id}`;
                            const nextOffsets = { ...latestLabelOffsetsRef.current };
                            delete nextOffsets[key];
                            latestLabelOffsetsRef.current = nextOffsets;
                            onUpdateProjectCroquiSettings?.({ labelOffsets: nextOffsets });
                            void onUpdateCemigBlock({
                              ...manualBlk,
                              labelOffsetX: 0,
                              labelOffsetY: 0,
                              updatedAt: new Date().toISOString(),
                            });
                          }}
                          className="px-1.5 py-0.5 rounded border border-slate-700 text-[10px] font-bold"
                          title="Resetar posição da etiqueta"
                        >
                          Reset Texto
                        </button>
                      </>
                    )}
                    <select
                      value={manualBlk.status}
                      onChange={(e) => {
                        const nextStatus = e.target.value as PoleStatus;
                        const nextPatch: Partial<PlacedCemigBlock> = {
                          status: nextStatus,
                          updatedAt: new Date().toISOString(),
                        };
                        if (isFlyTapBlockKind(manualBlk.kind)) {
                          const prevDef = formatDefaultFlyTapLabel(manualBlk.kind, manualBlk.status);
                          if (!manualBlk.label || manualBlk.label === prevDef) {
                            nextPatch.label = formatDefaultFlyTapLabel(manualBlk.kind, nextStatus);
                          }
                        }
                        void onUpdateCemigBlock({
                          ...manualBlk,
                          ...nextPatch,
                        });
                      }}
                      className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] font-bold"
                    >
                      <option value="IMPLANTAR">{isFlyTapBlockKind(manualBlk.kind) ? 'NOVA / PROPOSTA' : 'IMPLANTAR'}</option>
                      <option value="EXISTENTE">EXISTENTE</option>
                      <option value="RETIRAR">RETIRAR</option>
                      <option value="DESLOCAR">DESLOCAR</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="flex flex-nowrap shrink-0 items-center gap-1.5">
                {!isManual && polePt && (
                  <button
                    type="button"
                    onClick={() => onSelectPoint(polePt)}
                    className="px-2.5 py-1 rounded-lg bg-sky-500 text-slate-950 font-black text-[11px]"
                  >
                    Editar Ficha do Poste
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRotationSnap15((v) => !v)}
                  className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                    rotationSnap15
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                      : 'border-slate-700 opacity-70'
                  }`}
                  title="Trava a rotação livre da alça a cada 15°"
                >
                  Snap 15° {rotationSnap15 ? 'ON' : 'OFF'}
                </button>
                {isManual && manualBlk && onAddCemigBlock && (
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date().toISOString();
                      const nextE = manualBlk.easting + 4;
                      const nextN = manualBlk.northing - 4;
                      const ll = utmToLatLng(
                        nextE,
                        nextN,
                        project.utmZone,
                        project.utmHemisphere,
                      );
                      void onAddCemigBlock({
                        ...manualBlk,
                        id: `cblk-${Date.now()}`,
                        easting: Number(nextE.toFixed(3)),
                        northing: Number(nextN.toFixed(3)),
                        lat: Number(ll.lat.toFixed(7)),
                        lng: Number(ll.lng.toFixed(7)),
                        createdAt: now,
                        updatedAt: now,
                      });
                    }}
                    className="px-2 py-1 rounded-lg border border-sky-500/40 text-sky-300 font-bold flex items-center gap-1"
                  >
                    <Copy className="w-3 h-3" />
                    Duplicar
                  </button>
                )}
                {isManual && manualBlk && onDeleteCemigBlock && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteCemigBlock(manualBlk.id);
                      setSelectedBlock(null);
                    }}
                    className="px-2 py-1 rounded-lg border border-rose-500/40 text-rose-400 font-bold flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    Excluir
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedBlock(null)}
                  className="p-1 rounded border border-slate-700"
                  title="Desselecionar"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              </div>
            </div>
          );
        })()}

      {/* Floating Label Inspector Bar (Alinhamento + Rotação + Reset) */}
      {selectedLabelKey && onUpdateProjectCroquiSettings && (() => {
        const lblStyle = getLabelStyle(selectedLabelKey);
        const curAlign: CroquiTextAlign =
          lblStyle.align ??
          (selectedLabelKey.startsWith('pole:') || selectedLabelKey.startsWith('ann:')
            ? 'left'
            : 'center');
        const curRot = Math.round(lblStyle.rotation ?? 0);
        const annMatch = selectedLabelKey.startsWith('ann:')
          ? annotations.find((a) => a.id === selectedLabelKey.slice(4))
          : undefined;
        const fenceMatch = selectedLabelKey.startsWith('fence:')
          ? fences.find((f) => f.id === selectedLabelKey.slice(6))
          : undefined;
        return (
          <div
            className="shrink-0 w-full max-w-full px-2.5 py-1.5 border-b border-sky-500/40 bg-slate-900/95 text-slate-100 overflow-x-auto no-scrollbar text-xs"
            style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x' }}
          >
            <div className="flex flex-nowrap items-center justify-between gap-2 min-w-full w-max whitespace-nowrap">
            <div className="flex flex-nowrap items-center gap-2 shrink-0">
              <span className="font-black text-sky-400">
                Rótulo: {selectedLabelTitle || selectedLabelKey}
              </span>
              <div className="flex items-center gap-0.5 border-l border-slate-700 pl-2">
                <span className="text-[10px] text-slate-400 font-bold mr-1">Alinhar:</span>
                {(
                  [
                    ['left', AlignLeft, 'Esq.'],
                    ['center', AlignCenter, 'Centro'],
                    ['right', AlignRight, 'Dir.'],
                  ] as const
                ).map(([al, Icon, lbl]) => (
                  <button
                    key={al}
                    type="button"
                    onClick={() => updateLabelStyle(selectedLabelKey, { align: al })}
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-bold flex items-center gap-1 ${
                      curAlign === al
                        ? 'bg-sky-500 text-slate-950 border-sky-300'
                        : 'border-slate-700 text-slate-300 hover:border-sky-400'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 border-l border-slate-700 pl-2">
                <span className="text-[10px] text-slate-400 font-bold">Rotação:</span>
                <FastRotationSlider
                  min={-180}
                  max={180}
                  value={curRot}
                  onLiveInput={(deg) => {
                    const applyDomRot = (root: SVGSVGElement | null) => {
                      if (!root) return;
                      root
                        .querySelectorAll<SVGGElement>(
                          `[data-label-rot-key="${selectedLabelKey}"]`,
                        )
                        .forEach((el) => {
                          const prefix = el.getAttribute('data-rot-prefix') ?? '';
                          const pivot = el.getAttribute('data-rot-pivot') ?? '';
                          const suffix = el.getAttribute('data-rot-suffix') ?? '';
                          const rotStr = pivot
                            ? `rotate(${deg}, ${pivot})`
                            : `rotate(${deg})`;
                          el.setAttribute(
                            'transform',
                            [prefix, rotStr, suffix].filter(Boolean).join(' '),
                          );
                        });
                    };
                    applyDomRot(svgRef.current);
                    applyDomRot(mirrorSvgRef.current);
                  }}
                  onCommit={(deg) =>
                    updateLabelStyle(selectedLabelKey, {
                      rotation: deg,
                    })
                  }
                  accentClass="accent-sky-400"
                  title="Rotação manual do rótulo"
                />
                <input
                  type="number"
                  min={-180}
                  max={180}
                  step={1}
                  value={curRot}
                  onChange={(e) =>
                    updateLabelStyle(selectedLabelKey, {
                      rotation: Math.max(-180, Math.min(180, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-12 px-1 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-[10px] text-center"
                />
                <span className="font-mono text-[10px] text-slate-400">°</span>
                {([-90, -15, 0, 15, 90] as const).map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() =>
                      updateLabelStyle(selectedLabelKey, {
                        rotation: step === 0 ? 0 : Math.max(-180, Math.min(180, curRot + step)),
                      })
                    }
                    className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-[10px] hover:border-sky-400"
                  >
                    {step === 0 ? '0°' : step > 0 ? `+${step}°` : `${step}°`}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-nowrap shrink-0 items-center gap-1.5">
              {annMatch && onUpdateAnnotation && (
                <button
                  type="button"
                  onClick={() => setEditingAnnotation(annMatch)}
                  className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-amber-300 font-bold text-[10px]"
                >
                  Editar Texto
                </button>
              )}
              {fenceMatch && (
                <button
                  type="button"
                  onClick={() => setEditingFence(fenceMatch)}
                  className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/60 text-cyan-300 font-bold text-[10px]"
                >
                  Editar Cerca
                </button>
              )}
              <button
                type="button"
                onClick={() => resetSingleLabelOffset(selectedLabelKey)}
                className="px-2 py-0.5 rounded border border-slate-700 text-slate-300 hover:border-amber-400 font-bold text-[10px] flex items-center gap-1"
                title="Restaurar posição, alinhamento e rotação padrão deste rótulo"
              >
                <RotateCcw className="w-3 h-3" />
                Resetar
              </button>
              <button
                type="button"
                onClick={() => setSelectedLabelKey(null)}
                className="p-1 rounded border border-slate-700"
                title="Fechar barra do rótulo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            </div>
          </div>
        );
      })()}

      {/* Interactive Georeferenced SVG Croqui Sheet */}
      <div
        ref={viewportContainerRef}
        data-croqui-interacting="false"
        className={`relative flex-1 min-h-0 w-full h-full bg-slate-950 ${
          basemapMode === 'DUAL_SPLIT'
            ? 'overflow-auto p-1 grid grid-cols-1 lg:grid-cols-2 gap-1.5 items-stretch'
            : 'p-0 flex items-center justify-center overflow-hidden'
        }`}
        style={{
          backfaceVisibility: 'hidden',
          WebkitBackfaceVisibility: 'hidden',
          willChange: 'transform',
        }}
      >
        <div
          className={`flex flex-col ${
            basemapMode === 'DUAL_SPLIT'
              ? 'min-h-[320px] min-w-0 h-full w-full'
              : 'flex-1 min-h-0 w-full h-full'
          }`}
        >
          {basemapMode === 'DUAL_SPLIT' && (
            <div className="text-[10px] font-black uppercase tracking-wider text-sky-300 mb-1 flex items-center justify-between px-1">
              <span>1. Base Satélite (Decalque Vetorial)</span>
              <span className="opacity-75">Desenhe ruas/lotes aqui →</span>
            </div>
          )}
          <div ref={svgFrameRef} className="relative flex-1 min-h-0 w-full h-full overflow-hidden">
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setIsCanvasExpanded((v) => !v)}
              title={
                isCanvasExpanded
                  ? 'Restaurar barras do Croqui (Esc)'
                  : 'Expandir Croqui em tela cheia'
              }
              aria-label={
                isCanvasExpanded
                  ? 'Restaurar barras do Croqui'
                  : 'Expandir Croqui em tela cheia'
              }
              className="absolute top-2 left-2 z-20 p-1.5 rounded-lg border border-slate-600/80 bg-slate-900/90 hover:bg-slate-800 text-amber-400 transition"
            >
              {isCanvasExpanded ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setShowLegendOnScreen((v) => !v)}
              title={
                showLegendOnScreen
                  ? 'Ocultar legenda na tela (PDF mantém legenda completa)'
                  : 'Mostrar legenda sobreposta na tela'
              }
              aria-label={
                showLegendOnScreen
                  ? 'Ocultar legenda na tela'
                  : 'Mostrar legenda na tela'
              }
              aria-pressed={showLegendOnScreen}
              className={`absolute top-2 right-2 z-20 px-2 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition ${
                showLegendOnScreen
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-slate-600/80 bg-slate-900/85 hover:bg-slate-800 text-slate-200'
              }`}
            >
              {showLegendOnScreen ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              <span>Legenda</span>
            </button>
            {showLegendOnScreen && !isExportingBoard && (
              <aside
                aria-label="Legenda do Croqui"
                onPointerDown={(e) => e.stopPropagation()}
                onWheel={(e) => e.stopPropagation()}
                className={`absolute top-11 right-2 z-20 w-56 max-h-[calc(100%-3.25rem)] overflow-y-auto havoc-scroll rounded-xl border p-2.5 space-y-2 text-[10px] leading-snug ${
                  isLightPaper
                    ? 'bg-white/85 border-slate-300/85 text-slate-900'
                    : 'bg-slate-950/75 border-slate-700/80 text-slate-100'
                }`}
              >
                <div className="border-b border-slate-600/40 pb-1.5">
                  <div className="text-[11px] font-black text-amber-400">
                    CROQUI GEORREFERENCIADO — ND 3.2
                  </div>
                  <div className="font-semibold truncate opacity-85">
                    {project.name}
                  </div>
                  <div className="opacity-70 truncate">
                    {(() => {
                      const mun = resolveProjectMunicipality(project);
                      return mun
                        ? `${mun} • UTM ${project.utmZone}${project.utmHemisphere}`
                        : `SIRGAS 2000 UTM ${project.utmZone}${project.utmHemisphere}`;
                    })()}
                  </div>
                </div>

                <div className="space-y-1 border-b border-slate-600/40 pb-1.5">
                  <div className="text-[9.5px] font-black uppercase tracking-wider opacity-80">
                    Convenção de Cores
                  </div>
                  <div className="flex items-center gap-1.5 font-bold text-red-400">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444] shrink-0" />
                    <span>Implantar ({counts.IMPLANTAR})</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-bold text-blue-400">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB] shrink-0" />
                    <span>Existente ({counts.EXISTENTE})</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-bold text-green-400">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A] shrink-0" />
                    <span>Retirar ({counts.RETIRAR})</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-bold text-amber-400">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] shrink-0" />
                    <span>Deslocar ({counts.DESLOCAR})</span>
                  </div>
                </div>

                <div className="space-y-1 border-b border-slate-600/40 pb-1.5">
                  <div className="text-[9.5px] font-black uppercase tracking-wider opacity-80">
                    Simbologia CEMIG
                  </div>
                  {(
                    [
                      ['MADEIRA', 'Madeira'],
                      ['DT_EXISTENTE', 'DT Existente'],
                      ['CIRCULAR_EXISTENTE', 'Circular Existente'],
                      ['REMOVER_EXISTENTE', 'Remover Existente'],
                      ['POSTE_NOVO', 'Postes Novos'],
                      ['ARVORE', 'Árvores (Podas)'],
                    ] as const
                  ).map(([symKind, label]) => (
                    <div key={symKind} className="flex items-center gap-1.5">
                      <svg viewBox="-14 -12 28 24" className="w-5 h-4 shrink-0 overflow-visible">
                        <CroquiSymbol kind={symKind} scale={0.5} />
                      </svg>
                      <span className="opacity-90">{label}</span>
                    </div>
                  ))}
                  <div className="flex flex-nowrap shrink-0 items-center gap-1.5">
                    <svg viewBox="-16 -8 32 16" className="w-5 h-3.5 shrink-0 overflow-visible">
                      <FenceLegendPreview fenceType="FAF" color={CAD_COLORS.BLUE} />
                    </svg>
                    <span className="opacity-90">Cerca FAF</span>
                  </div>
                  <div className="flex flex-nowrap shrink-0 items-center gap-1.5">
                    <svg viewBox="-16 -8 32 16" className="w-5 h-3.5 shrink-0 overflow-visible">
                      <FenceLegendPreview fenceType="FAL" color={CAD_COLORS.BLUE} />
                    </svg>
                    <span className="opacity-90">Cerca FAL</span>
                  </div>
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <span className="inline-flex items-center gap-0.5 shrink-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#0F172A] border border-white" />
                      <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444] border border-white" />
                      <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A] border border-white" />
                    </span>
                    <span className="opacity-90">Fly-Tap (Derivação no Vão)</span>
                  </div>
                </div>

                <div className="space-y-0.5 border-b border-slate-600/40 pb-1.5">
                  <div className="text-[9.5px] font-black uppercase tracking-wider opacity-80">
                    Resumo da Rede
                  </div>
                  <div>Postes: <strong>{points.length} un</strong></div>
                  <div>
                    Vãos: <strong>{spans.length}</strong> ({counts.TOTAL_SPAN_M.toFixed(1)} m)
                  </div>
                  <div>Cercas: <strong>{fences.length} un</strong></div>
                  <div className="text-emerald-400 font-bold">Podas: {prunings.length} un</div>
                  <div>Notas/Cotas: <strong>{annotations.length}</strong></div>
                </div>

                <div className="text-[9px] opacity-75">
                  <div className="font-bold truncate">
                    Resp.:{' '}
                    {project.surveyor?.fullName ||
                      project.responsibleEngineer ||
                      'Topógrafo'}
                  </div>
                  <div className="truncate">
                    {project.surveyor?.registryNumber ||
                      project.crea ||
                      'SIRGAS 2000'}
                  </div>
                </div>
              </aside>
            )}
            <div
              ref={cameraStageRef}
              className="w-full h-full"
              style={{
                transformOrigin: '0 0',
                willChange: 'transform',
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
              }}
            >
            <svg
              ref={svgRef}
              viewBox={`0 0 ${W} ${H}`}
              data-interacting="false"
              shapeRendering="geometricPrecision"
              onClick={handleSvgBackgroundClick}
              onDoubleClick={handleSvgDoubleClick}
              onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault();
              }}
              onPointerDownCapture={(e) => {
                pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
              }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onMouseUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onPointerLeave={() => {
                setHoverSvgPos(null);
                if (!labelDragRef.current?.active && !blockRotateRef.current?.active) handlePointerUp();
              }}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onTouchCancel={handleTouchEnd}
              onWheel={handleWheel}
              className={`havoc-gpu-layer havoc-croqui-canvas block w-full h-full select-none touch-none ${
                basemapMode === 'DUAL_SPLIT'
                  ? 'rounded-lg border border-slate-700'
                  : 'border-y border-slate-800/80'
              } ${
                tool === 'SELECT' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
              }`}
            style={{
              background: boardBg,
              touchAction: 'none',
              overflow: isExportingBoard ? 'hidden' : 'visible',
              backfaceVisibility: 'hidden',
              WebkitBackfaceVisibility: 'hidden',
            }}
          >
          <defs>
            <clipPath id="croqui-draw-area">
              <rect x={0} y={0} width={DRAW_W} height={H} />
            </clipPath>
            <pattern
              id="croqui-building-hatch"
              width="7"
              height="7"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="7"
                stroke={isLightPaper ? 'rgba(51, 65, 85, 0.35)' : 'rgba(248, 250, 252, 0.25)'}
                strokeWidth="1.2"
              />
            </pattern>
          </defs>

          {/* Unclipped satellite buffer on live screen so pan/zoom shows pre-loaded edges seamlessly */}
          {!isExportingBoard &&
            isSatView &&
            layerVisibility.satellite &&
            satTiles.length > 0 && (
              <g data-havoc-basemap="true">
                {satTiles.map((tile) => {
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
              </g>
            )}

          <g clipPath="url(#croqui-draw-area)">
            <g ref={cameraLayerRef}>
            {/* MODE 1: SATELLITE IMAGERY (clipped strictly inside sheet area during PDF/export) */}
            {isExportingBoard &&
              isSatView &&
              layerVisibility.satellite &&
              satTiles.length > 0 && (
                <g data-havoc-basemap="true">
                  {satTiles.map((tile) => {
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
                </g>
              )}

            {/* MODE 2: VECTORIZED CAD STREETS & BLOCKS */}
            {basemapMode === 'STREETS_CAD' && cadData && (
              <g data-havoc-basemap="true">
                {/* Buildings / Blocks */}
                {cadData.buildings
                  .filter((bld) =>
                    bld.points.some((p) =>
                      isPointInBounds(p.easting, p.northing, proj.culledBounds),
                    ),
                  )
                  .map((bld) => {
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

            {/* Georeferenced KML / KMZ Reference Layer (if visible and included) */}
            {project.kmlOverlay?.visible && (!isExportingPdf || includeKmlInPdf) && (
              <g data-havoc-kml-layer="true" opacity={0.82}>
                {project.kmlOverlay.polygons.map((pl, pIdx) => {
                  const ptsStr = pl.coords
                    .map(([lat, lng]) => {
                      const u = latLngToUtm(lat, lng, project.utmZone);
                      const s = proj.toSvg(u.easting, u.northing);
                      return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
                    })
                    .join(' ');
                  if (!ptsStr) return null;
                  return (
                    <polygon
                      key={`kml-pl-${pIdx}`}
                      points={ptsStr}
                      fill="rgba(245, 158, 11, 0.14)"
                      stroke="#F59E0B"
                      strokeWidth={1.6}
                      strokeDasharray="6 3"
                    />
                  );
                })}
                {project.kmlOverlay.lines.map((ln, lIdx) => {
                  const ptsStr = ln.coords
                    .map(([lat, lng]) => {
                      const u = latLngToUtm(lat, lng, project.utmZone);
                      const s = proj.toSvg(u.easting, u.northing);
                      return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
                    })
                    .join(' ');
                  if (!ptsStr) return null;
                  return (
                    <polyline
                      key={`kml-ln-${lIdx}`}
                      points={ptsStr}
                      fill="none"
                      stroke="#F59E0B"
                      strokeWidth={1.8}
                      strokeDasharray="7 3"
                    />
                  );
                })}
                {project.kmlOverlay.points.map((kp, idx) => {
                  const u = latLngToUtm(kp.lat, kp.lng, project.utmZone);
                  const s = proj.toSvg(u.easting, u.northing);
                  return (
                    <g key={`kml-p-${idx}`} transform={`translate(${s.x},${s.y})`}>
                      <polygon points="0,-5 4.5,0 0,5 -4.5,0" fill="#F59E0B" stroke="#0F172A" strokeWidth={0.9} />
                      <text x={6} y={3} fontSize={7.5} fontWeight="700" fill="#FBBF24">
                        {kp.name}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* Georeferenced SIRGAS 2000 UTM Grid (Sutil | Cruzetas | Off) */}
            {gridStyle !== 'OFF' && (
              <g pointerEvents="none">
                {gridStyle === 'SUBTLE' && (
                  <>
                    {gridEastings.map((e) => {
                      const s = proj.toSvg(e, proj.cy);
                      return (
                        <line
                          key={`ge-ln-${e}`}
                          x1={s.x}
                          y1={0}
                          x2={s.x}
                          y2={H}
                          stroke={
                            isSatView
                              ? 'rgba(255, 255, 255, 0.18)'
                              : 'rgba(148, 163, 184, 0.25)'
                          }
                          strokeWidth={0.45}
                        />
                      );
                    })}
                    {gridNorthings.map((n) => {
                      const s = proj.toSvg(proj.cx, n);
                      return (
                        <line
                          key={`gn-ln-${n}`}
                          x1={0}
                          y1={s.y}
                          x2={DRAW_W}
                          y2={s.y}
                          stroke={
                            isSatView
                              ? 'rgba(255, 255, 255, 0.18)'
                              : 'rgba(148, 163, 184, 0.25)'
                          }
                          strokeWidth={0.45}
                        />
                      );
                    })}
                  </>
                )}
                {gridStyle === 'CROSSES' &&
                  gridEastings.map((e) => {
                    const sx = proj.toSvg(e, proj.cy).x;
                    return gridNorthings.map((n) => {
                      const sy = proj.toSvg(proj.cx, n).y;
                      const cStroke = isSatView
                        ? 'rgba(255, 255, 255, 0.45)'
                        : 'rgba(100, 116, 139, 0.48)';
                      return (
                        <g key={`gc-${e}-${n}`}>
                          <line x1={sx - 4.5} y1={sy} x2={sx + 4.5} y2={sy} stroke={cStroke} strokeWidth={0.65} />
                          <line x1={sx} y1={sy - 4.5} x2={sx} y2={sy + 4.5} stroke={cStroke} strokeWidth={0.65} />
                        </g>
                      );
                    });
                  })}
                {/* Coordenadas UTM nítidas nas bordas externas */}
                {gridEastings.map((e) => {
                  const s = proj.toSvg(e, proj.cy);
                  return (
                    <text
                      key={`ge-tx-${e}`}
                      x={s.x + 2}
                      y={11}
                      fontSize={8}
                      fontFamily="monospace"
                      fontWeight="700"
                      fill={isSatView ? '#E2E8F0' : '#475569'}
                    >
                      {e.toFixed(0)}E
                    </text>
                  );
                })}
                {gridNorthings.map((n) => {
                  const s = proj.toSvg(proj.cx, n);
                  return (
                    <text
                      key={`gn-tx-${n}`}
                      x={4}
                      y={s.y - 2}
                      fontSize={8}
                      fontFamily="monospace"
                      fontWeight="700"
                      fill={isSatView ? '#E2E8F0' : '#475569'}
                    >
                      {n.toFixed(0)}N
                    </text>
                  );
                })}
              </g>
            )}

            {/* User-Drawn Vector Strokes (Streets, Curbs, Lots, Dividers) */}
            {(showVectorDrawings || tool === 'ERASE_DRAWING') &&
              vectorDrawings
                .filter((stroke) => {
                  if (stroke.layer === 'MEIO_FIO_RUA') return layerVisibility.curbs;
                  if (
                    stroke.layer === 'EDIFICACAO_LOTE' ||
                    stroke.layer === 'CERCA_DIVISA'
                  ) {
                    return layerVisibility.buildingsAndFences;
                  }
                  return true;
                })
                .map((stroke) => {
                if (stroke.points.length < 2) return null;
                const ptsSvg = stroke.points.map((p) => proj.toSvg(p.easting, p.northing));
                const pathD =
                  stroke.tool === 'FREEHAND'
                    ? buildSmoothSvgPath(ptsSvg, Boolean(stroke.closed))
                    : buildPolylineSvgD(ptsSvg, Boolean(stroke.closed));
                const col = mapStrokeColorForBg(stroke.colorHex, isLightPaper);
                const isBuildingFill = stroke.layer === 'EDIFICACAO_LOTE' && stroke.closed;
                const isDashed =
                  stroke.dashStyle === 'DASHED' ||
                  (stroke.layer === 'CERCA_DIVISA' && stroke.dashStyle !== 'SOLID');
                return (
                  <g
                    key={stroke.id}
                    onClick={(ev) => {
                      if (tool === 'ERASE_DRAWING' && onDeleteVectorDrawing) {
                        ev.stopPropagation();
                        historyRef.current.push({ type: 'DELETE_VECTOR', stroke });
                        bumpHistory();
                        void onDeleteVectorDrawing(stroke.id);
                      }
                    }}
                    className={tool === 'ERASE_DRAWING' ? 'cursor-pointer' : undefined}
                  >
                    {tool === 'ERASE_DRAWING' && (
                      <path
                        d={pathD}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={Math.max(14, stroke.strokeWidth + 8)}
                      />
                    )}
                    <path
                      d={pathD}
                      fill={
                        isBuildingFill
                          ? 'url(#croqui-building-hatch)'
                          : stroke.closed
                            ? `${col}18`
                            : 'none'
                      }
                      stroke={col}
                      strokeWidth={stroke.strokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={isDashed ? '6 4' : undefined}
                    />
                  </g>
                );
              })}

            {/* Live Active Vector Drawing Draft */}
            {activeDrawPoints.length > 0 && (
              <g data-havoc-ui-only="true" pointerEvents="none">
                {activeDrawPoints.length >= 2 && (
                  <path
                    d={
                      tool === 'DRAW_FREEHAND'
                        ? buildSmoothSvgPath(
                            activeDrawPoints.map((p) => proj.toSvg(p.easting, p.northing)),
                            false,
                          )
                        : buildPolylineSvgD(
                            activeDrawPoints.map((p) => proj.toSvg(p.easting, p.northing)),
                            false,
                          )
                    }
                    fill={tool === 'DRAW_POLYGON' ? `${drawColor}22` : 'none'}
                    stroke={mapStrokeColorForBg(drawColor, isLightPaper)}
                    strokeWidth={drawWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={drawDashStyle === 'DASHED' ? '6 4' : '4 3'}
                  />
                )}
                {activeDrawPoints.map((p, idx) => {
                  const s = proj.toSvg(p.easting, p.northing);
                  return (
                    <circle
                      key={`dp-${idx}`}
                      data-havoc-vertex="true"
                      cx={s.x}
                      cy={s.y}
                      r={3.5}
                      fill="#38BDF8"
                      stroke="#0F172A"
                      strokeWidth={1}
                    />
                  );
                })}
              </g>
            )}

            {/* Live Precision Crosshair & Rubber-Band Distance Preview */}
            {hoverSvgPos && isDrawingOrPlacingTool && (() => {
              const anchorUtm =
                (tool === 'DRAW_LINE' || tool === 'DRAW_POLYLINE' || tool === 'DRAW_POLYGON') &&
                activeDrawPoints.length > 0
                  ? activeDrawPoints[activeDrawPoints.length - 1]
                  : tool === 'ADD_FENCE' && fenceVertices.length > 0
                    ? fenceVertices[fenceVertices.length - 1]
                    : tool === 'ADD_SECTION' && sectionVertices.length > 0
                      ? sectionVertices[sectionVertices.length - 1]
                      : tool === 'PULL_NETWORK' && firstPoint
                        ? firstPoint
                        : tool === 'FREE_TRACE' && freeTraceAnchor
                          ? freeTraceAnchor
                          : null;
              const anchorSvg = anchorUtm ? proj.toSvg(anchorUtm.easting, anchorUtm.northing) : null;
              const hoverUtm = anchorUtm ? proj.toUtm(hoverSvgPos.x, hoverSvgPos.y) : null;
              const segDistM =
                anchorUtm && hoverUtm
                  ? Math.hypot(hoverUtm.easting - anchorUtm.easting, hoverUtm.northing - anchorUtm.northing)
                  : 0;
              return (
                <g data-havoc-ui-only="true" data-havoc-crosshair="true" pointerEvents="none">
                  {anchorSvg && (
                    <>
                      <line
                        x1={anchorSvg.x}
                        y1={anchorSvg.y}
                        x2={hoverSvgPos.x}
                        y2={hoverSvgPos.y}
                        stroke={tool === 'ADD_FENCE' ? '#F59E0B' : tool === 'ADD_SECTION' ? '#A855F7' : '#38BDF8'}
                        strokeWidth={1.6}
                        strokeDasharray="5 3"
                      />
                      <rect
                        x={(anchorSvg.x + hoverSvgPos.x) / 2 - 22}
                        y={(anchorSvg.y + hoverSvgPos.y) / 2 - 14}
                        width={44}
                        height={13}
                        rx={3}
                        fill="rgba(15, 23, 42, 0.88)"
                        stroke="#38BDF8"
                        strokeWidth={0.6}
                      />
                      <text
                        x={(anchorSvg.x + hoverSvgPos.x) / 2}
                        y={(anchorSvg.y + hoverSvgPos.y) / 2 - 5}
                        textAnchor="middle"
                        fontSize={8}
                        fontWeight="bold"
                        fill="#F8FAFC"
                      >
                        {segDistM.toFixed(1)} m
                      </text>
                    </>
                  )}
                  <circle
                    cx={hoverSvgPos.x}
                    cy={hoverSvgPos.y}
                    r={4}
                    fill="none"
                    stroke="#38BDF8"
                    strokeWidth={1.2}
                  />
                  <line
                    x1={hoverSvgPos.x - 10}
                    y1={hoverSvgPos.y}
                    x2={hoverSvgPos.x - 3}
                    y2={hoverSvgPos.y}
                    stroke="#38BDF8"
                    strokeWidth={1.1}
                  />
                  <line
                    x1={hoverSvgPos.x + 3}
                    y1={hoverSvgPos.y}
                    x2={hoverSvgPos.x + 10}
                    y2={hoverSvgPos.y}
                    stroke="#38BDF8"
                    strokeWidth={1.1}
                  />
                  <line
                    x1={hoverSvgPos.x}
                    y1={hoverSvgPos.y - 10}
                    x2={hoverSvgPos.x}
                    y2={hoverSvgPos.y - 3}
                    stroke="#38BDF8"
                    strokeWidth={1.1}
                  />
                  <line
                    x1={hoverSvgPos.x}
                    y1={hoverSvgPos.y + 3}
                    x2={hoverSvgPos.x}
                    y2={hoverSvgPos.y + 10}
                    stroke="#38BDF8"
                    strokeWidth={1.1}
                  />
                </g>
              );
            })()}

            {/* Saved Technical Cross-Section Cut Lines */}
            {technicalSections.map((sec) => {
              const s1 = proj.toSvg(sec.startEasting, sec.startNorthing);
              const s2 = proj.toSvg(sec.endEasting, sec.endNorthing);
              const mx = (s1.x + s2.x) / 2;
              const my = (s1.y + s2.y) / 2;
              const letter = sec.label.replace('Corte ', '');
              return (
                <g
                  key={sec.id}
                  onClick={(ev) => {
                    if (isDrawingOrPlacingTool) return;
                    ev.stopPropagation();
                    setSelectedSection(sec);
                  }}
                  className="cursor-pointer"
                >
                  <line
                    x1={s1.x}
                    y1={s1.y}
                    x2={s2.x}
                    y2={s2.y}
                    stroke="#A855F7"
                    strokeWidth={2}
                    strokeDasharray="7 3 2 3"
                  />
                  <circle cx={s1.x} cy={s1.y} r={5} fill="#A855F7" stroke="#FFF" strokeWidth={1.2} />
                  <circle cx={s2.x} cy={s2.y} r={5} fill="#A855F7" stroke="#FFF" strokeWidth={1.2} />
                  <rect
                    x={mx - 34}
                    y={my - 9}
                    width={68}
                    height={15}
                    rx={3}
                    fill={labelBoxBg}
                    stroke="#A855F7"
                    strokeWidth={0.9}
                  />
                  <text
                    x={mx}
                    y={my + 1.5}
                    textAnchor="middle"
                    fontSize={8}
                    fontWeight="900"
                    fill="#C084FC"
                  >
                    {letter} ({sec.lengthM.toFixed(0)}m)
                  </text>
                </g>
              );
            })}

            {sectionVertices.map((sv, idx) => {
              const s = proj.toSvg(sv.easting, sv.northing);
              return (
                <circle
                  key={`sv-${idx}`}
                  data-havoc-ui-only="true"
                  cx={s.x}
                  cy={s.y}
                  r={6}
                  fill="#A855F7"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />
              );
            })}

            {/* Network Spans + Anti-Overlap Cable Labels (Clickable to Edit, supports Open-Ended) */}
            {layerVisibility.network &&
              spans
              .filter((sp) => {
                const ep = resolveSpanEndpoints(sp, pointMap);
                if (!ep) return false;
                return isSegmentInBounds(
                  ep.start.easting,
                  ep.start.northing,
                  ep.end.easting,
                  ep.end.northing,
                  proj.culledBounds,
                );
              })
              .map((sp) => {
              const ep = resolveSpanEndpoints(sp, pointMap);
              if (!ep) return null;
              const a = ep.start;
              const b = ep.end;
              const effA =
                a.point && draggingPolePos?.id === a.point.id
                  ? { easting: draggingPolePos.easting, northing: draggingPolePos.northing }
                  : a;
              const effB =
                b.point && draggingPolePos?.id === b.point.id
                  ? { easting: draggingPolePos.easting, northing: draggingPolePos.northing }
                  : b;
              const p1 = proj.toSvg(effA.easting, effA.northing);
              const p2 = proj.toSvg(effB.easting, effB.northing);
              const liveCtrlUtm =
                draggingSpanCurvePos?.spanId === sp.id &&
                draggingSpanCurvePos.vertexIndex === undefined
                  ? { easting: draggingSpanCurvePos.easting, northing: draggingSpanCurvePos.northing }
                  : sp.curveControlUtm;
              const ctrlSvg = liveCtrlUtm
                ? proj.toSvg(liveCtrlUtm.easting, liveCtrlUtm.northing)
                : null;
              const vertsSvg = (sp.curveVerticesUtm ?? []).map((v, vIdx) => {
                const liveV =
                  draggingSpanCurvePos?.spanId === sp.id &&
                  draggingSpanCurvePos.vertexIndex === vIdx
                    ? { easting: draggingSpanCurvePos.easting, northing: draggingSpanCurvePos.northing }
                    : v;
                return proj.toSvg(liveV.easting, liveV.northing);
              });
              const spanPts = sampleSpanCurvePoints(p1, p2, ctrlSvg, vertsSvg, 22);
              const spanPathD = buildPolylineSvgD(spanPts, false);
              const curveMidInfo = evaluatePolylineMidAndAngle(spanPts);
              const color =
                sp.status === 'IMPLANTAR'
                  ? CAD_COLORS.RED
                  : sp.status === 'RETIRAR'
                    ? CAD_COLORS.GREEN
                    : CAD_COLORS.BLUE;
              const layout = labelLayouts.spanLayouts.get(sp.id);
              const isMovingSpan =
                (a.point && draggingPolePos?.id === a.point.id) ||
                (b.point && draggingPolePos?.id === b.point.id);
              const midWorldE = (effA.easting + effB.easting) / 2;
              const midWorldN = (effA.northing + effB.northing) / 2;
              const defaultSpanDx =
                isMovingSpan || ctrlSvg || !layout ? 0 : layout.x - (p1.x + p2.x) / 2;
              const defaultSpanDy =
                isMovingSpan || ctrlSvg || !layout ? 0 : layout.y - (p1.y + p2.y) / 2;
              const midAnchorUtm =
                ctrlSvg || vertsSvg.length > 0
                  ? proj.toUtm(curveMidInfo.mid.x, curveMidInfo.mid.y)
                  : { easting: midWorldE, northing: midWorldN };
              const spanLbl = resolveLabelPosition(
                midAnchorUtm.easting,
                midAnchorUtm.northing,
                defaultSpanDx,
                defaultSpanDy,
                `span:${sp.id}`,
              );
              const baseLx = spanLbl.baseX;
              const baseLy = spanLbl.baseY;
              const lx = spanLbl.x;
              const ly = spanLbl.y;
              const spanNeedsLeader =
                spanLbl.hasCustomOffset && Math.hypot(spanLbl.dx, spanLbl.dy) > 5;
              const angle =
                ctrlSvg || vertsSvg.length > 0
                  ? curveMidInfo.angleDeg
                  : layout?.angleDeg ?? curveMidInfo.angleDeg;
              const liveLengthM = isMovingSpan
                ? Number(utmDistanceM(effA, effB).toFixed(2))
                : sp.lengthM;
              const rawSpanLbl = formatSpanCroquiLabel({
                ...sp,
                lengthM: liveLengthM,
              });
              const labelText =
                sp.neutralHeightM && (sp.networkType === 'MT_BT' || sp.networkType === 'BT')
                  ? `${rawSpanLbl} | H(N):${sp.neutralHeightM}m`
                  : rawSpanLbl;
              const boxW = Math.max(88, Math.min(280, labelText.length * 6.5 + 18));
              const isEditingThis = editingSpan?.id === sp.id;
              const showCurveHandle =
                activeCurveSpanId === sp.id ||
                isEditingThis ||
                Boolean(ctrlSvg) ||
                vertsSvg.length > 0;

              return (
                <g
                  key={sp.id}
                  onClick={(ev) => {
                    if (isDrawingOrPlacingTool || wasDragGesture(ev)) {
                      ev.stopPropagation();
                      return;
                    }
                    ev.stopPropagation();
                    openSpanEditor(sp);
                  }}
                  className="cursor-pointer"
                >
                  {/* Halo stroke for high visibility over satellite */}
                  <path
                    d={spanPathD}
                    fill="none"
                    stroke={isEditingThis ? '#F59E0B' : '#090D16'}
                    strokeWidth={isEditingThis ? 7 : 5.5}
                    opacity={isEditingThis ? 0.9 : basemapMode === 'SATELLITE' ? 0.55 : 0}
                  />
                  {/* Invisible wide hit target for easy touch selection */}
                  <path
                    d={spanPathD}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                  />
                  {(() => {
                    const isSubterranean = sp.installationType === 'SUBTERRANEO';
                    const isMtBtParallel = !isSubterranean && sp.networkType === 'MT_BT';
                    const dashPattern =
                      sp.spanStyle === 'MT_RETIRAR' || sp.status === 'RETIRAR'
                        ? '7 5'
                        : sp.networkType === 'MT' || sp.spanStyle === 'MT_PROJ'
                          ? '8 5'
                          : sp.spanStyle === 'ESTAI'
                            ? '4 3'
                            : sp.spanStyle === 'REDE_IP'
                              ? '8 3'
                              : undefined;
                    const strokeW =
                      sp.spanStyle === 'MT_EXIST'
                        ? 3.8
                        : sp.spanStyle === 'ESTAI'
                          ? 2.2
                          : 3.3;
                    const strokeColor = color;
                    const showRemoveX =
                      sp.spanStyle === 'MT_RETIRAR' || sp.status === 'RETIRAR';
                    const segLenPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
                    const subTicks = isSubterranean
                      ? computeSubterraneanHashMarks(spanPts, 12, 5.5)
                      : [];
                    const mtOffPx = sp.invertParallelOrder ? 4.2 : -4.2;
                    const mtParallelD = isMtBtParallel
                      ? buildPolylineSvgD(computeParallelOffsetPolyline(spanPts, mtOffPx), false)
                      : '';
                    const btParallelD = isMtBtParallel
                      ? buildPolylineSvgD(computeParallelOffsetPolyline(spanPts, -mtOffPx), false)
                      : '';
                    const xMarks =
                      showRemoveX && segLenPx > 28 && spanPts.length >= 4
                        ? [0.33, 0.67].map((t) =>
                            spanPts[Math.min(spanPts.length - 1, Math.max(0, Math.round((spanPts.length - 1) * t)))],
                          )
                        : [];

                    const renderEndpointDeadEnd = (
                      anchor: { x: number; y: number },
                      toward: { x: number; y: number },
                      mode?: 'NONE' | 'MT' | 'BT' | 'BOTH',
                    ) => {
                      if (!mode || mode === 'NONE') return null;
                      const deg = (Math.atan2(toward.y - anchor.y, toward.x - anchor.x) * 180) / Math.PI;
                      const rad = (deg * Math.PI) / 180;
                      const list: number[] = [];
                      if (isMtBtParallel) {
                        if (mode === 'MT' || mode === 'BOTH') list.push(mtOffPx);
                        if (mode === 'BT' || mode === 'BOTH') list.push(-mtOffPx);
                      } else {
                        list.push(0);
                      }
                      return list.map((off, idx) => {
                        const ax = anchor.x - Math.sin(rad) * off;
                        const ay = anchor.y + Math.cos(rad) * off;
                        return (
                          <g key={`dea-${idx}`} transform={`translate(${ax},${ay}) rotate(${deg})`}>
                            <polygon points="10.5,0 18.5,-4.0 18.5,4.0" fill={strokeColor} />
                          </g>
                        );
                      });
                    };

                    return (
                      <>
                        {isMtBtParallel ? (
                          <>
                            <path
                              d={mtParallelD}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth={3.1}
                              strokeDasharray="8 5"
                            />
                            <path
                              d={btParallelD}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth={2.5}
                            />
                          </>
                        ) : (
                          <path
                            d={spanPathD}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth={strokeW}
                            strokeDasharray={isSubterranean ? undefined : dashPattern}
                          />
                        )}
                        {subTicks.map((tk, ti) => (
                          <line
                            key={`stk-${sp.id}-${ti}`}
                            x1={tk.x1}
                            y1={tk.y1}
                            x2={tk.x2}
                            y2={tk.y2}
                            stroke={strokeColor}
                            strokeWidth={2.1}
                          />
                        ))}
                        {spanPts.length >= 2 && renderEndpointDeadEnd(spanPts[0], spanPts[1], sp.deadEndStart)}
                        {spanPts.length >= 2 &&
                          renderEndpointDeadEnd(
                            spanPts[spanPts.length - 1],
                            spanPts[spanPts.length - 2],
                            sp.deadEndEnd,
                          )}
                        {ep.isOpenEnd && (
                          <circle
                            cx={p2.x}
                            cy={p2.y}
                            r={4.2}
                            fill="#FFFFFF"
                            stroke={strokeColor}
                            strokeWidth={2}
                          />
                        )}
                        {ep.isOpenStart && (
                          <circle
                            cx={p1.x}
                            cy={p1.y}
                            r={4.2}
                            fill="#FFFFFF"
                            stroke={strokeColor}
                            strokeWidth={2}
                          />
                        )}
                        {xMarks.map((xm, xi) => (
                          <g
                            key={`xm-${sp.id}-${xi}`}
                            transform={`translate(${xm.x},${xm.y})`}
                            pointerEvents="none"
                          >
                            <line x1={-4} y1={-4} x2={4} y2={4} stroke={color} strokeWidth={1.8} />
                            <line x1={-4} y1={4} x2={4} y2={-4} stroke={color} strokeWidth={1.8} />
                          </g>
                        ))}
                        {showCurveHandle && (
                          <>
                            <g
                              data-havoc-ui-only="true"
                              onPointerDown={(ev) => {
                                ev.stopPropagation();
                                const hPos = ctrlSvg ?? curveMidInfo.mid;
                                const hUtm = proj.toUtm(hPos.x, hPos.y);
                                spanCurveDragRef.current = {
                                  active: true,
                                  spanId: sp.id,
                                  easting: hUtm.easting,
                                  northing: hUtm.northing,
                                };
                                setDraggingSpanCurvePos({
                                  spanId: sp.id,
                                  easting: hUtm.easting,
                                  northing: hUtm.northing,
                                });
                              }}
                              onClick={(ev) => ev.stopPropagation()}
                              className="cursor-grab active:cursor-grabbing"
                            >
                              <circle
                                cx={(ctrlSvg ?? curveMidInfo.mid).x}
                                cy={(ctrlSvg ?? curveMidInfo.mid).y}
                                r={7}
                                fill="#06B6D4"
                                fillOpacity={0.9}
                                stroke="#0F172A"
                                strokeWidth={1.6}
                              />
                            </g>
                            {vertsSvg.map((vSvg, vIdx) => (
                              <g
                                key={`vh-${sp.id}-${vIdx}`}
                                data-havoc-ui-only="true"
                                onPointerDown={(ev) => {
                                  ev.stopPropagation();
                                  const vUtm = proj.toUtm(vSvg.x, vSvg.y);
                                  spanCurveDragRef.current = {
                                    active: true,
                                    spanId: sp.id,
                                    easting: vUtm.easting,
                                    northing: vUtm.northing,
                                    vertexIndex: vIdx,
                                  };
                                  setDraggingSpanCurvePos({
                                    spanId: sp.id,
                                    easting: vUtm.easting,
                                    northing: vUtm.northing,
                                    vertexIndex: vIdx,
                                  });
                                }}
                                onClick={(ev) => ev.stopPropagation()}
                                className="cursor-grab active:cursor-grabbing"
                              >
                                <circle
                                  cx={vSvg.x}
                                  cy={vSvg.y}
                                  r={5.8}
                                  fill="#F59E0B"
                                  fillOpacity={0.95}
                                  stroke="#0F172A"
                                  strokeWidth={1.5}
                                />
                              </g>
                            ))}
                          </>
                        )}
                      </>
                    );
                  })()}
                  {spanNeedsLeader && (
                    <g pointerEvents="none">
                      <line
                        x1={baseLx}
                        y1={baseLy}
                        x2={lx}
                        y2={ly}
                        stroke={color}
                        strokeWidth={1}
                        strokeDasharray="2 2"
                        opacity={0.85}
                      />
                      <circle cx={baseLx} cy={baseLy} r={2} fill={color} />
                    </g>
                  )}
                  {(() => {
                    const spanStyle = getLabelStyle(`span:${sp.id}`);
                    const effSpanRot =
                      typeof spanStyle.rotation === 'number'
                        ? spanStyle.rotation
                        : angle;
                    const spanAlign: CroquiTextAlign = spanStyle.align ?? 'center';
                    const isLabelSelected = selectedLabelKey === `span:${sp.id}`;
                    return (
                  <g data-drag-target={`label-span:${sp.id}`}>
                    <g
                      data-label-rot-key={`span:${sp.id}`}
                      data-rot-prefix={`translate(${lx},${ly})`}
                      data-rot-suffix={`scale(${infoBlockScale})`}
                      transform={`translate(${lx},${ly}) rotate(${effSpanRot}) scale(${infoBlockScale})`}
                      onPointerDown={(ev) =>
                        startLabelDrag(
                          ev,
                          `span:${sp.id}`,
                          defaultSpanDx,
                          defaultSpanDy,
                          midWorldE,
                          midWorldN,
                        )
                      }
                      onClick={(ev) => {
                        if (wasDragGesture(ev)) {
                          ev.stopPropagation();
                          return;
                        }
                        if (tool === 'SELECT' && onUpdateProjectCroquiSettings) {
                          ev.stopPropagation();
                          selectLabelForEdit(`span:${sp.id}`, `Vão ${sp.lengthM.toFixed(1)}m`);
                        }
                      }}
                      className={
                        tool === 'SELECT' && onUpdateProjectCroquiSettings
                          ? 'cursor-grab active:cursor-grabbing'
                          : 'cursor-pointer'
                      }
                    >
                      {(() => {
                        const isParallelDualLabel =
                          sp.networkType === 'MT_BT' &&
                          sp.installationType !== 'SUBTERRANEO' &&
                          (!sp.labelMode || sp.labelMode === 'FULL');
                        if (isParallelDualLabel) {
                          const { mtLabel, btLabel } = formatParallelMtBtTrackLabels({
                            ...sp,
                            lengthM: liveLengthM,
                          });
                          const dualW = Math.max(
                            92,
                            Math.min(280, Math.max(mtLabel.length, btLabel.length) * 6.3 + 18),
                          );
                          const mtY = sp.invertParallelOrder ? 10.5 : -6.5;
                          const btY = sp.invertParallelOrder ? -6.5 : 10.5;
                          const haloStroke =
                            sp.status === 'IMPLANTAR' || isEditingThis
                              ? 'none'
                              : isSatView
                                ? 'rgba(9, 13, 24, 0.92)'
                                : 'rgba(255, 255, 255, 0.96)';
                          const tx =
                            spanAlign === 'left'
                              ? -dualW / 2 + 6
                              : spanAlign === 'right'
                                ? dualW / 2 - 6
                                : 0;
                          const tAnc =
                            spanAlign === 'left'
                              ? 'start'
                              : spanAlign === 'right'
                                ? 'end'
                                : 'middle';
                          return (
                            <>
                              {sp.status === 'IMPLANTAR' || isEditingThis || isLabelSelected ? (
                                <rect
                                  x={-dualW / 2}
                                  y={-17}
                                  width={dualW}
                                  height={34}
                                  rx={4}
                                  fill={
                                    sp.status === 'IMPLANTAR' || isEditingThis
                                      ? isSatView
                                        ? 'rgba(9, 13, 24, 0.90)'
                                        : 'rgba(255, 255, 255, 0.96)'
                                      : 'transparent'
                                  }
                                  stroke={isLabelSelected ? '#38BDF8' : isEditingThis ? '#F59E0B' : color}
                                  strokeWidth={isLabelSelected || isEditingThis ? 1.8 : 1.2}
                                />
                              ) : (
                                <rect
                                  x={-dualW / 2}
                                  y={-17}
                                  width={dualW}
                                  height={34}
                                  rx={4}
                                  fill="transparent"
                                  stroke="none"
                                />
                              )}
                              <text
                                x={tx}
                                y={mtY}
                                textAnchor={tAnc}
                                fontSize={9.6}
                                fontWeight="800"
                                fill={color}
                                stroke={haloStroke}
                                strokeWidth={sp.status === 'IMPLANTAR' || isEditingThis ? 0 : 3.0}
                                strokeLinejoin="round"
                                paintOrder="stroke"
                              >
                                {mtLabel}
                              </text>
                              <text
                                x={tx}
                                y={btY}
                                textAnchor={tAnc}
                                fontSize={9.2}
                                fontWeight="700"
                                fill={color}
                                stroke={haloStroke}
                                strokeWidth={sp.status === 'IMPLANTAR' || isEditingThis ? 0 : 3.0}
                                strokeLinejoin="round"
                                paintOrder="stroke"
                              >
                                {btLabel}
                              </text>
                            </>
                          );
                        }

                        const sTx =
                          spanAlign === 'left'
                            ? -boxW / 2 + 6
                            : spanAlign === 'right'
                              ? boxW / 2 - 6
                              : 0;
                        const sAnc =
                          spanAlign === 'left'
                            ? 'start'
                            : spanAlign === 'right'
                              ? 'end'
                              : 'middle';
                        return (
                          <>
                            {sp.status === 'IMPLANTAR' || isEditingThis || isLabelSelected ? (
                              <rect
                                x={-boxW / 2}
                                y={-10}
                                width={boxW}
                                height={20}
                                rx={4}
                                fill={
                                  sp.status === 'IMPLANTAR' || isEditingThis
                                    ? isSatView
                                      ? 'rgba(9, 13, 24, 0.90)'
                                      : 'rgba(255, 255, 255, 0.96)'
                                    : 'transparent'
                                }
                                stroke={isLabelSelected ? '#38BDF8' : isEditingThis ? '#F59E0B' : color}
                                strokeWidth={isLabelSelected || isEditingThis ? 1.8 : 1.2}
                              />
                            ) : (
                              <rect
                                x={-boxW / 2}
                                y={-10}
                                width={boxW}
                                height={20}
                                rx={4}
                                fill="transparent"
                                stroke="none"
                              />
                            )}
                            <text
                              x={sTx}
                              y={3.5}
                              textAnchor={sAnc}
                              fontSize={10.5}
                              fontWeight="800"
                              fill={color}
                              stroke={
                                sp.status === 'IMPLANTAR' || isEditingThis
                                  ? 'none'
                                  : isSatView
                                    ? 'rgba(9, 13, 24, 0.92)'
                                    : 'rgba(255, 255, 255, 0.96)'
                              }
                              strokeWidth={sp.status === 'IMPLANTAR' || isEditingThis ? 0 : 3.2}
                              strokeLinejoin="round"
                              paintOrder="stroke"
                            >
                              {labelText}
                            </text>
                          </>
                        );
                      })()}
                    </g>
                  </g>
                    );
                  })()}
                </g>
              );
            })}

            {/* Calibrated Hand-Drawn Manual Sketch Overlay Layer */}
            {showManualSketches &&
              manualSketches
                .filter((sk) => sk.overlayEnabled && sk.dataUrl)
                .map((sk) => {
                  const center = proj.toSvg(sk.anchorEasting, sk.anchorNorthing);
                  const wPx = Math.max(40, sk.widthM * proj.scalePxPerM);
                  const hPx = Math.max(30, sk.heightM * proj.scalePxPerM);
                  return (
                    <g
                      key={sk.id}
                      transform={`translate(${center.x},${center.y}) rotate(${sk.rotationDeg})`}
                      opacity={sk.opacity}
                    >
                      <image
                        href={sk.dataUrl}
                        x={-wPx / 2}
                        y={-hPx / 2}
                        width={wPx}
                        height={hPx}
                        preserveAspectRatio="xMidYMid meet"
                      />
                    </g>
                  );
                })}

            {/* CEMIG Fences (FAF / FAL) — point-to-point AND continuous multi-vertex */}
            {layerVisibility.buildingsAndFences &&
              (() => {
                const effPointMap: Map<
                  string,
                  Pick<SurveyPoint, 'easting' | 'northing'>
                > = draggingPolePos
                  ? new Map<string, Pick<SurveyPoint, 'easting' | 'northing'>>([
                      ...pointMap.entries(),
                      [
                        draggingPolePos.id,
                        {
                          easting: draggingPolePos.easting,
                          northing: draggingPolePos.northing,
                        },
                      ],
                    ])
                  : pointMap;

                return fences.map((fn) => {
                  const geom = computeFenceGeometryUtm(fn, effPointMap);
                  if (!geom) return null;
                  if (
                    !geom.vertices.some((v) =>
                      isPointInBounds(v.easting, v.northing, proj.culledBounds),
                    )
                  ) {
                    return null;
                  }

                  const segP1 = proj.toSvg(
                    geom.segmentStart.easting,
                    geom.segmentStart.northing,
                  );
                  const segP2 = proj.toSvg(
                    geom.segmentEnd.easting,
                    geom.segmentEnd.northing,
                  );
                  const segDx = segP2.x - segP1.x;
                  const segDy = segP2.y - segP1.y;
                  const segPx = Math.hypot(segDx, segDy);
                  const rawNx = segPx > 1 ? -segDy / segPx : 0;
                  const rawNy = segPx > 1 ? segDx / segPx : -1;
                  const upNx = rawNy <= 0 ? rawNx : -rawNx;
                  const upNy = rawNy <= 0 ? rawNy : -rawNy;
                  const defaultDx = segPx > 1 ? upNx * 13 : 0;
                  const defaultDy = segPx > 1 ? upNy * 13 : -13;
                  const rawAngle = (Math.atan2(segDy, segDx) * 180) / Math.PI;
                  const readableAngle =
                    rawAngle > 90 || rawAngle < -90 ? rawAngle + 180 : rawAngle;

                  const fenceLblKey = `fence:${fn.id}`;
                  const fenceLblPos = resolveLabelPosition(
                    geom.anchorEasting,
                    geom.anchorNorthing,
                    defaultDx,
                    defaultDy,
                    fenceLblKey,
                  );
                  const baseAnchorSvg = proj.toSvg(
                    geom.anchorEasting,
                    geom.anchorNorthing,
                  );
                  const hasMovedFromAnchor =
                    Math.hypot(
                      fenceLblPos.x - baseAnchorSvg.x,
                      fenceLblPos.y - baseAnchorSvg.y,
                    ) > 22;
                  const fenceText = formatFenceTechnicalLabel(
                    fn,
                    geom.totalLengthM,
                  );
                  const boxW = Math.max(
                    54,
                    Math.min(220, fenceText.length * 5.2 + 14),
                  );
                  const boxH = 14.5;

                  return (
                    <g key={fn.id}>
                      {geom.vertices.slice(0, -1).map((v1, idx) => {
                        const v2 = geom.vertices[idx + 1];
                        const p1 = proj.toSvg(v1.easting, v1.northing);
                        const p2 = proj.toSvg(v2.easting, v2.northing);
                        return (
                          <FenceSegmentSvg
                            key={`${fn.id}-seg-${idx}`}
                            x1={p1.x}
                            y1={p1.y}
                            x2={p2.x}
                            y2={p2.y}
                            fenceType={fn.fenceType}
                            wireCount={fn.wireCount}
                            status={fn.status}
                            labelBoxBg={labelBoxBg}
                            showLabel={false}
                            onClick={(ev) => {
                              if (isDrawingOrPlacingTool || wasDragGesture(ev)) {
                                ev.stopPropagation();
                                return;
                              }
                              ev.stopPropagation();
                              setEditingFence(fn);
                            }}
                          />
                        );
                      })}
                      {hasMovedFromAnchor && (
                        <line
                          x1={baseAnchorSvg.x}
                          y1={baseAnchorSvg.y}
                          x2={fenceLblPos.x}
                          y2={fenceLblPos.y}
                          stroke={isSatView ? '#38BDF8' : '#1E40AF'}
                          strokeWidth={0.9}
                          strokeDasharray="2 2"
                          opacity={0.75}
                        />
                      )}
                      {(() => {
                        const fnStyle = getLabelStyle(fenceLblKey);
                        const effFenceRot =
                          typeof fnStyle.rotation === 'number'
                            ? fnStyle.rotation
                            : readableAngle;
                        const fnAlign: CroquiTextAlign = fnStyle.align ?? 'center';
                        const isFnSelected = selectedLabelKey === fenceLblKey;
                        const fnTx =
                          fnAlign === 'left'
                            ? -boxW / 2 + 5
                            : fnAlign === 'right'
                              ? boxW / 2 - 5
                              : 0;
                        const fnAnc =
                          fnAlign === 'left'
                            ? 'start'
                            : fnAlign === 'right'
                              ? 'end'
                              : 'middle';
                        return (
                      <g data-drag-target={`label-${fenceLblKey}`}>
                        <g
                          data-label-rot-key={fenceLblKey}
                          data-rot-prefix={`translate(${fenceLblPos.x},${fenceLblPos.y})`}
                          data-rot-suffix={`scale(${infoBlockScale})`}
                          transform={`translate(${fenceLblPos.x},${fenceLblPos.y}) rotate(${effFenceRot}) scale(${infoBlockScale})`}
                          onPointerDown={(ev) =>
                            startLabelDrag(
                              ev,
                              fenceLblKey,
                              defaultDx,
                              defaultDy,
                              geom.anchorEasting,
                              geom.anchorNorthing,
                            )
                          }
                          onClick={(ev) => {
                            if (wasDragGesture(ev)) {
                              ev.stopPropagation();
                              return;
                            }
                            if (isDrawingOrPlacingTool) return;
                            ev.stopPropagation();
                            if (tool === 'SELECT' && onUpdateProjectCroquiSettings) {
                              selectLabelForEdit(fenceLblKey, fenceText);
                            } else {
                              setEditingFence(fn);
                            }
                          }}
                          onDoubleClick={(ev) => {
                            ev.stopPropagation();
                            setEditingFence(fn);
                          }}
                          className={
                            tool === 'SELECT' && onUpdateProjectCroquiSettings
                              ? 'cursor-grab active:cursor-grabbing'
                              : 'cursor-pointer'
                          }
                        >
                          <rect
                            x={-boxW / 2}
                            y={-boxH / 2}
                            width={boxW}
                            height={boxH}
                            rx={3.5}
                            fill={
                              isSatView
                                ? 'rgba(15, 23, 42, 0.94)'
                                : 'rgba(255, 255, 255, 0.96)'
                            }
                            stroke={isFnSelected ? '#F59E0B' : isSatView ? '#38BDF8' : '#1E3A8A'}
                            strokeWidth={isFnSelected ? 1.6 : 0.95}
                          />
                          <text
                            x={fnTx}
                            y={2.7}
                            textAnchor={fnAnc}
                            fontSize={7.8}
                            fontWeight="800"
                            fill={isSatView ? '#FFFFFF' : '#1E3A8A'}
                          >
                            {fenceText}
                          </text>
                        </g>
                      </g>
                        );
                      })()}
                    </g>
                  );
                });
              })()}

            {/* Live Continuous Fence Drawing Preview */}
            {tool === 'ADD_FENCE' && fenceVertices.length > 0 && (
              <g data-havoc-ui-only="true">
                {fenceVertices.length >= 2 && (
                  <polyline
                    points={fenceVertices
                      .map((v) => {
                        const s = proj.toSvg(v.easting, v.northing);
                        return `${s.x.toFixed(1)},${s.y.toFixed(1)}`;
                      })
                      .join(' ')}
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                  />
                )}
                {fenceVertices.map((v, idx) => {
                  const s = proj.toSvg(v.easting, v.northing);
                  return (
                    <circle
                      key={`fv-${idx}`}
                      cx={s.x}
                      cy={s.y}
                      r={4.5}
                      fill="#F59E0B"
                      stroke="#090D16"
                      strokeWidth={1.5}
                    />
                  );
                })}
              </g>
            )}

            {/* Ligações de Contraposte (escrita movível, alinhamento e rotação) */}
            {points.map((pt) => {
              if (!pt.isCounterPole || !pt.counterPoleTargetId) return null;
              const mainPt = pointMap.get(pt.counterPoleTargetId);
              if (!mainPt) return null;
              const pA = proj.toSvg(pt.easting, pt.northing);
              const pB = proj.toSvg(mainPt.easting, mainPt.northing);
              const mx = (pA.x + pB.x) / 2;
              const my = (pA.y + pB.y) / 2;
              const col = resolveCadStatusColor(pt.status);
              const tieLbl = formatCounterPoleTieLabel(pt.counterPoleTieType);
              const cpKey = `counterpole:${pt.id}`;
              const cpMidE = (pt.easting + mainPt.easting) / 2;
              const cpMidN = (pt.northing + mainPt.northing) / 2;
              const cpLbl = resolveLabelPosition(cpMidE, cpMidN, 0, -7, cpKey);
              const cpStyle = getLabelStyle(cpKey);
              const cpAlign: CroquiTextAlign = cpStyle.align ?? 'center';
              const cpRot = cpStyle.rotation ?? 0;
              const cpText = `CONTRAPOSTE ${mainPt.code} - ${tieLbl}`;
              const cpBoxW = Math.max(76, cpText.length * 4.8 + 12);
              const cpBoxH = 14;
              const isCpSelected = selectedLabelKey === cpKey;
              const cpTx =
                cpAlign === 'left'
                  ? -cpBoxW / 2 + 5
                  : cpAlign === 'right'
                    ? cpBoxW / 2 - 5
                    : 0;
              const cpAnc =
                cpAlign === 'left'
                  ? 'start'
                  : cpAlign === 'right'
                    ? 'end'
                    : 'middle';
              return (
                <g key={`cp-link-${pt.id}`}>
                  <line
                    x1={pA.x}
                    y1={pA.y}
                    x2={pB.x}
                    y2={pB.y}
                    stroke={col}
                    strokeWidth={1.8}
                    strokeDasharray="6 3"
                  />
                  {cpLbl.hasCustomOffset && Math.hypot(cpLbl.dx, cpLbl.dy) > 12 && (
                    <line
                      x1={mx}
                      y1={my}
                      x2={cpLbl.x}
                      y2={cpLbl.y}
                      stroke={col}
                      strokeWidth={0.9}
                      strokeDasharray="2 2"
                      opacity={0.8}
                      pointerEvents="none"
                    />
                  )}
                  <g data-drag-target={`label-${cpKey}`}>
                    <g
                      data-label-rot-key={cpKey}
                      data-rot-prefix={`translate(${cpLbl.x},${cpLbl.y})`}
                      data-rot-suffix={`scale(${infoBlockScale})`}
                      transform={`translate(${cpLbl.x},${cpLbl.y}) rotate(${cpRot}) scale(${infoBlockScale})`}
                      onPointerDown={(ev) =>
                        startLabelDrag(ev, cpKey, 0, -7, cpMidE, cpMidN)
                      }
                      onClick={(ev) => {
                        if (wasDragGesture(ev)) {
                          ev.stopPropagation();
                          return;
                        }
                        if (tool === 'SELECT' && onUpdateProjectCroquiSettings) {
                          ev.stopPropagation();
                          selectLabelForEdit(cpKey, `Contraposte ${pt.code}`);
                        }
                      }}
                      className={
                        tool === 'SELECT' && onUpdateProjectCroquiSettings
                          ? 'cursor-grab active:cursor-grabbing'
                          : undefined
                      }
                    >
                      <rect
                        x={-cpBoxW / 2}
                        y={-cpBoxH / 2}
                        width={cpBoxW}
                        height={cpBoxH}
                        rx={3}
                        fill={
                          isCpSelected
                            ? isSatView
                              ? 'rgba(15, 23, 42, 0.85)'
                              : 'rgba(255, 255, 255, 0.90)'
                            : 'transparent'
                        }
                        stroke={isCpSelected ? '#38BDF8' : 'none'}
                        strokeWidth={isCpSelected ? 1.2 : 0}
                      />
                      <text
                        x={cpTx}
                        y={2.5}
                        textAnchor={cpAnc}
                        fontSize={7.4}
                        fontWeight="900"
                        fill={col}
                        stroke={!isSatView ? '#FFFFFF' : '#0F172A'}
                        strokeWidth={2.4}
                        paintOrder="stroke"
                      >
                        {cpText}
                      </text>
                    </g>
                  </g>
                </g>
              );
            })}

            {/* Croqui Annotations */}
            {annotations
              .filter((ann) => {
                if (ann.type === 'DIMENSION' && !layerVisibility.dimensions) return false;
                return isPointInBounds(ann.lat, ann.lng, proj.culledBounds);
              })
              .map((ann) => {
              if (
                ann.type === 'DIMENSION' &&
                ann.lat2 !== undefined &&
                ann.lng2 !== undefined
              ) {
                const p1 = proj.toSvg(ann.lat, ann.lng);
                const p2 = proj.toSvg(ann.lat2, ann.lng2);
                const mx = (p1.x + p2.x) / 2;
                const my = (p1.y + p2.y) / 2;
                const col = ann.colorHex || '#F59E0B';
                return (
                  <g key={ann.id}>
                    <line
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke={col}
                      strokeWidth={1.6}
                      strokeDasharray="3 2"
                    />
                    <circle cx={p1.x} cy={p1.y} r={2.5} fill={col} />
                    <circle cx={p2.x} cy={p2.y} r={2.5} fill={col} />
                    <rect
                      x={mx - 30}
                      y={my - 15}
                      width={60}
                      height={14}
                      rx={3}
                      fill={labelBoxBg}
                      stroke={col}
                      strokeWidth={0.7}
                    />
                    <text
                      x={mx}
                      y={my - 5}
                      textAnchor="middle"
                      fontSize={9}
                      fontWeight="bold"
                      fill={col}
                    >
                      {ann.text}
                    </text>
                  </g>
                );
              }
              const annLbl = resolveLabelPosition(
                ann.lat,
                ann.lng,
                0,
                0,
                `ann:${ann.id}`,
              );
              const annFont = Math.max(11, ann.fontSize ?? 12);
              const annBoxW = Math.max(64, ann.text.length * (annFont * 0.62) + 16);
              const annBoxH = annFont + 10;
              const annStyle = getLabelStyle(`ann:${ann.id}`);
              const annAlign: CroquiTextAlign = annStyle.align ?? 'left';
              const annRot = annStyle.rotation ?? 0;
              const isAnnSelected = selectedLabelKey === `ann:${ann.id}`;
              const annTx =
                annAlign === 'center'
                  ? -4 + annBoxW / 2
                  : annAlign === 'right'
                    ? -4 + annBoxW - 6
                    : 4;
              const annAnc =
                annAlign === 'center'
                  ? 'middle'
                  : annAlign === 'right'
                    ? 'end'
                    : 'start';
              return (
                <g key={ann.id} data-drag-target={`label-ann:${ann.id}`}>
                  {annLbl.hasCustomOffset && Math.hypot(annLbl.dx, annLbl.dy) > 5 && (
                    <line
                      x1={annLbl.baseX}
                      y1={annLbl.baseY}
                      x2={annLbl.x}
                      y2={annLbl.y}
                      stroke={ann.colorHex || '#F59E0B'}
                      strokeWidth={1}
                      strokeDasharray="2 2"
                      opacity={0.75}
                      pointerEvents="none"
                    />
                  )}
                  <g
                    data-label-rot-key={`ann:${ann.id}`}
                    data-rot-prefix={`translate(${annLbl.x},${annLbl.y})`}
                    data-rot-pivot={`${-4 + annBoxW / 2}, ${-annFont - 2 + annBoxH / 2}`}
                    data-rot-suffix={`scale(${infoBlockScale})`}
                    transform={`translate(${annLbl.x},${annLbl.y}) rotate(${annRot}, ${-4 + annBoxW / 2}, ${-annFont - 2 + annBoxH / 2}) scale(${infoBlockScale})`}
                    onPointerDown={(ev) =>
                      startLabelDrag(ev, `ann:${ann.id}`, 0, 0, ann.lat, ann.lng)
                    }
                    onClick={(ev) => {
                      if (isDrawingOrPlacingTool || wasDragGesture(ev)) {
                        ev.stopPropagation();
                        return;
                      }
                      ev.stopPropagation();
                      if (tool === 'SELECT' && onUpdateProjectCroquiSettings) {
                        selectLabelForEdit(`ann:${ann.id}`, ann.text.slice(0, 22));
                      } else if (onUpdateAnnotation) {
                        setEditingAnnotation(ann);
                      }
                    }}
                    onDoubleClick={(ev) => {
                      ev.stopPropagation();
                      if (onUpdateAnnotation) setEditingAnnotation(ann);
                    }}
                    className={
                      tool === 'SELECT' && onUpdateProjectCroquiSettings
                        ? 'cursor-grab active:cursor-grabbing'
                        : onUpdateAnnotation
                          ? 'cursor-pointer'
                          : undefined
                    }
                  >
                    <rect
                      x={-4}
                      y={-annFont - 2}
                      width={annBoxW}
                      height={annBoxH}
                      rx={4}
                      fill={isSatView ? 'rgba(9, 13, 24, 0.88)' : 'rgba(255, 255, 255, 0.94)'}
                      stroke={isAnnSelected ? '#38BDF8' : ann.colorHex || '#F59E0B'}
                      strokeWidth={isAnnSelected ? 1.8 : 1.2}
                    />
                    <text
                      x={annTx}
                      y={2}
                      textAnchor={annAnc}
                      fontSize={annFont}
                      fontWeight="800"
                      fill={ann.colorHex || '#F59E0B'}
                    >
                      {ann.text}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Poles with Exact Office Vector Symbology + Anti-Overlap Labels */}
            {points
              .filter((pt) =>
                isPointInBounds(pt.easting, pt.northing, proj.culledBounds),
              )
              .map((pt) => {
              const isDraggingThis = draggingPolePos?.id === pt.id;
              const effE = isDraggingThis ? draggingPolePos.easting : pt.easting;
              const effN = isDraggingThis ? draggingPolePos.northing : pt.northing;
              const { x, y } = proj.toSvg(effE, effN);
              const meta = poleRenderMetaMap.get(pt.id);
              const symKind = meta?.symKind ?? resolvePoleSymbolKind(pt.status, pt.poleType);
              const color = meta?.color ?? resolvePoleSymbolColor(symKind, pt.status);
              const angleVal = poleAngleValidations.get(pt.id);
              const isSelected = firstPoint?.id === pt.id;
              const layout = labelLayouts.poleLayouts.get(pt.id);
              const defaultPoleDx = layout?.dx ?? 13;
              const defaultPoleDy = layout?.dy ?? -12;
              const poleLbl = resolveLabelPosition(
                effE,
                effN,
                defaultPoleDx,
                defaultPoleDy,
                `pole:${pt.id}`,
              );
              const lx = poleLbl.dx;
              const ly = poleLbl.dy;
              const hasCustomOffset = poleLbl.hasCustomOffset;

              return (
                <g key={pt.id} data-drag-target={`pole-${pt.id}`}>
                <g
                  transform={`translate(${x},${y})`}
                  onPointerDown={(ev) => {
                    if (tool !== 'SELECT' || !onMovePoint) return;
                    ev.stopPropagation();
                    const unitDelta = svgRef.current
                      ? clientDeltaToSvgDelta(svgRef.current, 1, 1, W, H)
                      : { dx: 1, dy: 1 };
                    poleDragRef.current = {
                      active: true,
                      pointId: pt.id,
                      startX: ev.clientX,
                      startY: ev.clientY,
                      origEasting: pt.easting,
                      origNorthing: pt.northing,
                      svgPerPxX: unitDelta.dx,
                      svgPerPxY: unitDelta.dy,
                      moved: false,
                    };
                  }}
                  onClick={(ev) => {
                    if (isFreeDrawingTool) return;
                    ev.stopPropagation();
                    if (wasDragGesture(ev)) return;
                    handlePoleClick(pt);
                  }}
                  onDoubleClick={(ev) => {
                    ev.stopPropagation();
                    onSelectPoint(pt);
                  }}
                  className={tool === 'SELECT' && onMovePoint ? 'cursor-move' : 'cursor-pointer'}
                >
                  <circle
                    data-havoc-ui-only="true"
                    cx={0}
                    cy={0}
                    r={Math.max(20, Math.min(34, Math.round(22 * Math.max(0.9, effectiveSymbolScale))))}
                    fill="transparent"
                    pointerEvents="all"
                  />
                  {(isSelected ||
                    isDraggingThis ||
                    (selectedBlock?.type === 'POLE' && selectedBlock.id === pt.id)) && (
                    <circle
                      r={18}
                      fill="none"
                      stroke={isDraggingThis ? '#FACC15' : '#F59E0B'}
                      strokeWidth={2.3}
                      strokeDasharray={isDraggingThis ? '3 2' : '4 2'}
                      pointerEvents="none"
                    />
                  )}

                  {/* Leader line if label was offset away to avoid collision or dragged */}
                  {pt.poleType !== 'PONTO_TOPOGRAFICO' &&
                    (layout?.needsLeader || hasCustomOffset) && (
                    <g pointerEvents="none">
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
                      <circle cx={0} cy={0} r={2} fill={color} />
                    </g>
                  )}

                  {/* Exact Vector Pole Symbol + CEMIG ND-3.1 Composite Block scaled proportionally with zoom & symbolScale */}
                  <g transform={effectiveSymbolScale !== 1 ? `scale(${effectiveSymbolScale})` : undefined}>
                    <CroquiSymbol
                      kind={symKind}
                      status={pt.status}
                      poleType={pt.poleType}
                      isConcreted={pt.isConcreted}
                      ipSupportType={pt.ipSupportType}
                      rotationDeg={
                        rotatingPreviewDeg?.type === 'POLE' && rotatingPreviewDeg.id === pt.id
                          ? rotatingPreviewDeg.deg
                          : pt.rotationDeg ??
                            pt.blockRotationDeg ??
                            (pt.poleType === 'DUPLO_T'
                              ? poleSpanAnglesMap.get(pt.id)?.angles[0] ?? 0
                              : 0)
                      }
                    />

                    {pt.poleType !== 'PONTO_TOPOGRAFICO' && (
                      <CompositePoleAttachments
                        pt={
                          rotatingPreviewDeg?.id === pt.id
                            ? rotatingPreviewDeg.type === 'POLE'
                              ? {
                                  ...pt,
                                  blockRotationDeg: rotatingPreviewDeg.deg,
                                  rotationDeg: rotatingPreviewDeg.deg,
                                }
                              : rotatingPreviewDeg.type === 'GUY'
                                ? {
                                    ...pt,
                                    guyingAnchors: resolvePointGuyingAnchors(pt).map((anc) =>
                                      anc.id === rotatingPreviewDeg.anchorId
                                        ? { ...anc, angleDeg: rotatingPreviewDeg.deg }
                                        : anc,
                                    ),
                                  }
                                : pt
                            : pt
                        }
                        color={color}
                        spanAnglesDeg={poleSpanAnglesMap.get(pt.id)?.angles}
                        deadEndAnglesDeg={poleSpanAnglesMap.get(pt.id)?.deadEndAngles}
                        btSectionSpanAngleDeg={poleSpanAnglesMap.get(pt.id)?.btAngle}
                      />
                    )}

                    {/* Projected Balloon (01, 02...) compacto e proporcional */}
                    {pt.poleType !== 'PONTO_TOPOGRAFICO' && pt.status === 'IMPLANTAR' && (
                      <g transform="translate(-11, -12)">
                        <circle
                          r={5.6}
                          fill="#EF4444"
                          stroke="#FFFFFF"
                          strokeWidth={0.9}
                        />
                        <text
                          x={0}
                          y={2.1}
                          textAnchor="middle"
                          fontSize={6.2}
                          fontWeight="900"
                          fill="#FFFFFF"
                        >
                          {formatPoleNumberBalloon(pt.sequenceNumber)}
                        </text>
                      </g>
                    )}

                    {/* Discrete Derivation/Deflection Angle Validator Alert Badge */}
                    {angleVal?.exceedsLimit && (
                      <g
                        data-havoc-ui-only="true"
                        transform="translate(12, -16)"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setAngleAlertBanner(`${angleVal.message} ${angleVal.recommendation}`);
                        }}
                        className="cursor-pointer"
                      >
                        <rect
                          x={-16}
                          y={-6}
                          width={34}
                          height={12}
                          rx={3}
                          fill="#F59E0B"
                          stroke="#0F172A"
                          strokeWidth={0.9}
                        />
                        <text
                          x={1}
                          y={2.5}
                          textAnchor="middle"
                          fontSize={7.2}
                          fontWeight="900"
                          fill="#0F172A"
                        >
                          ⚠ {Math.round(angleVal.measuredAngleDeg)}°
                        </text>
                      </g>
                    )}
                  </g>

                  {pt.poleType === 'PONTO_TOPOGRAFICO' ? (
                    <g data-drag-target={`label-pole:${pt.id}`}>
                      {(() => {
                        const topoRot = getLabelStyle(`pole:${pt.id}`).rotation ?? 0;
                        return (
                      <g
                        data-label-rot-key={`pole:${pt.id}`}
                        data-rot-prefix={`translate(${lx},${ly}) scale(${infoBlockScale})`}
                        transform={`translate(${lx},${ly}) scale(${infoBlockScale})${topoRot ? ` rotate(${topoRot})` : ''}`}
                        pointerEvents={tool === 'SELECT' && onUpdateProjectCroquiSettings ? 'auto' : 'none'}
                        onPointerDown={(ev) =>
                          startLabelDrag(
                            ev,
                            `pole:${pt.id}`,
                            10,
                            -6,
                            effE,
                            effN,
                          )
                        }
                        onClick={(ev) => {
                          if (wasDragGesture(ev)) ev.stopPropagation();
                        }}
                        className={
                          tool === 'SELECT' && onUpdateProjectCroquiSettings
                            ? 'cursor-grab active:cursor-grabbing'
                            : undefined
                        }
                      >
                        <text
                          x={0}
                          y={4}
                          fontSize={8.2}
                          fontWeight="700"
                          fill={isSatView ? '#FDE68A' : '#334155'}
                          stroke={isSatView ? 'rgba(9, 13, 24, 0.92)' : 'rgba(255, 255, 255, 0.96)'}
                          strokeWidth={2.8}
                          strokeLinejoin="round"
                          paintOrder="stroke"
                        >
                          {pt.notes?.trim()
                            ? `${pt.code} • ${pt.notes.trim().slice(0, 24)}`
                            : pt.code}
                        </text>
                      </g>
                        );
                      })()}
                    </g>
                  ) : (
                  <>
                  {/* Bloco Compacto de Informação do Poste (escala A-/A+ + leader line + travado em isManuallyPositioned) */}
                  <g data-drag-target={`label-pole:${pt.id}`}>
                    <line
                      x1={0}
                      y1={0}
                      x2={lx + 10 * infoBlockScale}
                      y2={ly + 8 * infoBlockScale}
                      stroke={color}
                      strokeWidth={0.9}
                      strokeDasharray="2.2 1.8"
                      opacity={hasCustomOffset ? 0.92 : 0.7}
                      pointerEvents="none"
                    />
                    {(() => {
                      const poleStyle = getLabelStyle(`pole:${pt.id}`);
                      const poleAlign: CroquiTextAlign = poleStyle.align ?? 'left';
                      const poleRot = poleStyle.rotation ?? 0;
                      const isPoleLblSelected = selectedLabelKey === `pole:${pt.id}`;
                      const blockLines = meta?.blockLines ?? buildCroquiPoleBlockLines(pt);
                      const boxW = meta?.boxW ?? 76;
                      const boxH = meta?.boxH ?? 5.5 + blockLines.length * 8.8;
                      const textX =
                        poleAlign === 'center'
                          ? boxW / 2
                          : poleAlign === 'right'
                            ? boxW - 4
                            : 4;
                      const textAnc =
                        poleAlign === 'center'
                          ? 'middle'
                          : poleAlign === 'right'
                            ? 'end'
                            : 'start';
                      return (
                    <g
                      data-label-rot-key={`pole:${pt.id}`}
                      data-rot-prefix={`translate(${lx},${ly}) scale(${infoBlockScale})`}
                      data-rot-pivot={`${boxW / 2}, ${boxH / 2}`}
                      transform={`translate(${lx},${ly}) scale(${infoBlockScale}) rotate(${poleRot}, ${boxW / 2}, ${boxH / 2})`}
                      pointerEvents={tool === 'SELECT' && onUpdateProjectCroquiSettings ? 'auto' : 'none'}
                      onPointerDown={(ev) =>
                        startLabelDrag(
                          ev,
                          `pole:${pt.id}`,
                          defaultPoleDx,
                          defaultPoleDy,
                          effE,
                          effN,
                        )
                      }
                      onClick={(ev) => {
                        if (wasDragGesture(ev)) {
                          ev.stopPropagation();
                          return;
                        }
                        if (tool === 'SELECT' && onUpdateProjectCroquiSettings) {
                          ev.stopPropagation();
                          selectLabelForEdit(`pole:${pt.id}`, pt.code);
                        }
                      }}
                      className={
                        tool === 'SELECT' && onUpdateProjectCroquiSettings
                          ? 'cursor-grab active:cursor-grabbing'
                          : undefined
                      }
                    >
                      <rect
                        x={0}
                        y={0}
                        width={boxW}
                        height={boxH}
                        rx={3}
                        fill={isSatView ? 'rgba(9, 13, 24, 0.90)' : 'rgba(255, 255, 255, 0.96)'}
                        stroke={isPoleLblSelected ? '#38BDF8' : color}
                        strokeWidth={isPoleLblSelected ? 1.6 : 1.0}
                      />
                      {blockLines.map((ln, li) => (
                        <text
                          key={`pl-${li}`}
                          x={textX}
                          y={10 + li * 8.8}
                          textAnchor={textAnc}
                          fontSize={
                            ln.role === 'TITLE'
                              ? 8.8
                              : ln.role === 'SUBTITLE'
                                ? 7.6
                                : 7.2
                          }
                          fontWeight={ln.role === 'NOTE' ? '600' : '800'}
                          fill={
                            ln.role === 'TITLE' || ln.role === 'IMPLANTAR_STRUCT'
                              ? color
                              : ln.role === 'SUBTITLE'
                                ? isSatView
                                  ? '#F1F5F9'
                                  : textMain
                                : ln.role === 'DISPLACE'
                                  ? CAD_COLORS.ORANGE
                                  : ln.role === 'REMOVAL'
                                    ? CAD_COLORS.GREEN
                                    : isSatView
                                      ? '#CBD5E1'
                                      : '#334155'
                          }
                        >
                          {ln.text}
                        </text>
                      ))}
                    </g>
                      );
                    })()}
                  </g>

                  {/* Draggable Curb / Road Alignment Clearance Callout (curb:<pointId>) */}
                  {(() => {
                    const curbTag = meta?.curbTag;
                    if (!curbTag) return null;
                    const curbLbl = resolveLabelPosition(
                      effE,
                      effN,
                      14,
                      22,
                      `curb:${pt.id}`,
                    );
                    const cx = curbLbl.dx;
                    const cy = curbLbl.dy;
                    const tagW = meta.curbTagW;
                    const tagCol = curbTag.isAlert ? '#F87171' : '#38BDF8';
                    return (
                      <g data-drag-target={`label-curb:${pt.id}`}>
                        <g pointerEvents="none">
                          <line
                            x1={0}
                            y1={0}
                            x2={cx + 12 * infoBlockScale}
                            y2={cy + 10 * infoBlockScale}
                            stroke={tagCol}
                            strokeWidth={1}
                            strokeDasharray="2.5 2"
                            opacity={0.85}
                          />
                          <circle cx={0} cy={0} r={1.8} fill={tagCol} />
                        </g>
                        <g
                          transform={`translate(${cx},${cy}) scale(${infoBlockScale})`}
                          pointerEvents={tool === 'SELECT' && onUpdateProjectCroquiSettings ? 'auto' : 'none'}
                          onPointerDown={(ev) =>
                            startLabelDrag(ev, `curb:${pt.id}`, 14, 22, effE, effN)
                          }
                          onClick={(ev) => {
                            if (wasDragGesture(ev)) ev.stopPropagation();
                          }}
                          className={
                            tool === 'SELECT' && onUpdateProjectCroquiSettings
                              ? 'cursor-grab active:cursor-grabbing'
                              : undefined
                          }
                        >
                          <rect
                            x={0}
                            y={0}
                            width={tagW}
                            height={22}
                            rx={4}
                            fill={isSatView ? 'rgba(9, 13, 24, 0.90)' : 'rgba(255, 255, 255, 0.96)'}
                            stroke={tagCol}
                            strokeWidth={1.2}
                          />
                          <text
                            x={6}
                            y={14.5}
                            fontSize={10}
                            fontWeight="800"
                            fill={tagCol}
                          >
                            {curbTag.text}
                          </text>
                        </g>
                      </g>
                    );
                  })()}
                  {/* Balão/Rótulo Arrastável da Luminária IP (Troca verde/vermelho ou NOVA/EXISTENTE padrão) */}
                  {(() => {
                    const ipSwap = meta?.ipSwap ?? null;
                    if (ipSwap) {
                      const lumLbl = resolveLabelPosition(
                        effE,
                        effN,
                        -32,
                        -28,
                        `ip:${pt.id}`,
                      );
                      const ix = lumLbl.dx;
                      const iy = lumLbl.dy;
                      const pillW = meta?.ipSwapW ?? 110;
                      const pillH = 24;
                      const ipStyle = getLabelStyle(`ip:${pt.id}`);
                      const ipRot = ipStyle.rotation ?? 0;
                      const isIpSelected = selectedLabelKey === `ip:${pt.id}`;
                      return (
                        <g data-drag-target={`label-ip:${pt.id}`}>
                          <line
                            x1={0}
                            y1={0}
                            x2={ix + (pillW * infoBlockScale) / 2}
                            y2={iy + (pillH * infoBlockScale) / 2}
                            stroke={CAD_COLORS.RED}
                            strokeWidth={0.85}
                            strokeDasharray="2.2 1.8"
                            opacity={0.85}
                            pointerEvents="none"
                          />
                          <g
                            data-label-rot-key={`ip:${pt.id}`}
                            data-rot-prefix={`translate(${ix},${iy}) scale(${infoBlockScale})`}
                            data-rot-pivot={`${pillW / 2}, ${pillH / 2}`}
                            transform={`translate(${ix},${iy}) scale(${infoBlockScale}) rotate(${ipRot}, ${pillW / 2}, ${pillH / 2})`}
                            pointerEvents={tool === 'SELECT' && onUpdateProjectCroquiSettings ? 'auto' : 'none'}
                            onPointerDown={(ev) =>
                              startLabelDrag(ev, `ip:${pt.id}`, -32, -28, effE, effN)
                            }
                            onClick={(ev) => {
                              if (wasDragGesture(ev)) {
                                ev.stopPropagation();
                                return;
                              }
                              if (tool === 'SELECT' && onUpdateProjectCroquiSettings) {
                                ev.stopPropagation();
                                selectLabelForEdit(`ip:${pt.id}`, `IP ${pt.code}`);
                              }
                            }}
                            className={
                              tool === 'SELECT' && onUpdateProjectCroquiSettings
                                ? 'cursor-grab active:cursor-grabbing'
                                : undefined
                            }
                          >
                            <rect
                              x={0}
                              y={0}
                              width={pillW}
                              height={pillH}
                              rx={3}
                              fill={isSatView ? 'rgba(9, 13, 24, 0.92)' : '#FFFFFF'}
                              stroke={isIpSelected ? '#38BDF8' : '#64748B'}
                              strokeWidth={isIpSelected ? 1.5 : 0.9}
                            />
                            <rect x={0} y={0} width={3.5} height={pillH / 2} rx={1.5} fill={CAD_COLORS.GREEN} />
                            <rect x={0} y={pillH / 2} width={3.5} height={pillH / 2} rx={1.5} fill={CAD_COLORS.RED} />
                            <text
                              x={7}
                              y={9.5}
                              fontSize={7.3}
                              fontWeight="900"
                              fill={CAD_COLORS.GREEN}
                            >
                              {ipSwap.retirarText}
                            </text>
                            <text
                              x={7}
                              y={19.5}
                              fontSize={7.3}
                              fontWeight="900"
                              fill={CAD_COLORS.RED}
                            >
                              {ipSwap.instalarText}
                            </text>
                          </g>
                        </g>
                      );
                    }
                    const lumInfo = meta?.lumInfo;
                    if (!lumInfo) return null;
                    const isNewIp = lumInfo.status === 'IMPLANTAR';
                    const lumColor = isNewIp
                      ? CAD_COLORS.RED
                      : lumInfo.status === 'EXISTENTE'
                        ? isSatView
                          ? '#60A5FA'
                          : '#2563EB'
                        : resolveCadStatusColor(lumInfo.status);
                    const lumLbl = resolveLabelPosition(
                      effE,
                      effN,
                      -32,
                      -24,
                      `ip:${pt.id}`,
                    );
                    const ix = lumLbl.dx;
                    const iy = lumLbl.dy;
                    const pillW = meta?.lumPillW ?? Math.max(48, Math.min(150, lumInfo.text.length * 5.0 + 10));
                    const ipStyle = getLabelStyle(`ip:${pt.id}`);
                    const ipAlign: CroquiTextAlign = ipStyle.align ?? 'center';
                    const ipRot = ipStyle.rotation ?? 0;
                    const isIpSelected = selectedLabelKey === `ip:${pt.id}`;
                    const ipTx =
                      ipAlign === 'left'
                        ? 4
                        : ipAlign === 'right'
                          ? pillW - 4
                          : pillW / 2;
                    const ipAnc =
                      ipAlign === 'left'
                        ? 'start'
                        : ipAlign === 'right'
                          ? 'end'
                          : 'middle';
                    return (
                      <g data-drag-target={`label-ip:${pt.id}`}>
                        {isNewIp && (
                          <line
                            x1={0}
                            y1={0}
                            x2={ix + (pillW * infoBlockScale) / 2}
                            y2={iy + 7.5 * infoBlockScale}
                            stroke={lumColor}
                            strokeWidth={0.85}
                            strokeDasharray="2.2 1.8"
                            opacity={0.85}
                            pointerEvents="none"
                          />
                        )}
                        <g
                          data-label-rot-key={`ip:${pt.id}`}
                          data-rot-prefix={`translate(${ix},${iy}) scale(${infoBlockScale})`}
                          data-rot-pivot={`${pillW / 2}, 7.5`}
                          transform={`translate(${ix},${iy}) scale(${infoBlockScale}) rotate(${ipRot}, ${pillW / 2}, 7.5)`}
                          pointerEvents={tool === 'SELECT' && onUpdateProjectCroquiSettings ? 'auto' : 'none'}
                          onPointerDown={(ev) =>
                            startLabelDrag(ev, `ip:${pt.id}`, -32, -24, effE, effN)
                          }
                          onClick={(ev) => {
                            if (wasDragGesture(ev)) {
                              ev.stopPropagation();
                              return;
                            }
                            if (tool === 'SELECT' && onUpdateProjectCroquiSettings) {
                              ev.stopPropagation();
                              selectLabelForEdit(`ip:${pt.id}`, `IP ${pt.code}`);
                            }
                          }}
                          className={
                            tool === 'SELECT' && onUpdateProjectCroquiSettings
                              ? 'cursor-grab active:cursor-grabbing'
                              : undefined
                          }
                        >
                          <rect
                            x={0}
                            y={0}
                            width={pillW}
                            height={15}
                            rx={3}
                            fill={
                              isNewIp
                                ? isSatView
                                  ? 'rgba(9, 13, 24, 0.90)'
                                  : '#FFFFFF'
                                : 'transparent'
                            }
                            stroke={isIpSelected ? '#38BDF8' : isNewIp ? lumColor : 'none'}
                            strokeWidth={isIpSelected ? 1.5 : isNewIp ? 1.0 : 0}
                          />
                          <text
                            x={ipTx}
                            y={10.5}
                            textAnchor={ipAnc}
                            fontSize={isNewIp ? 7.8 : 7.4}
                            fontWeight={isNewIp ? '900' : '800'}
                            fill={lumColor}
                            stroke={
                              isNewIp
                                ? 'none'
                                : isSatView
                                  ? 'rgba(9, 13, 24, 0.92)'
                                  : 'rgba(255, 255, 255, 0.96)'
                            }
                            strokeWidth={isNewIp ? 0 : 2.6}
                            strokeLinejoin="round"
                            paintOrder="stroke"
                          >
                            {lumInfo.text}
                          </text>
                        </g>
                      </g>
                    );
                  })()}
                  </>
                  )}

                  {/* Interactive Rotation Knob Handle rendered on TOP so symbols/labels never block it */}
                  {selectedBlock?.type === 'POLE' &&
                    selectedBlock.id === pt.id &&
                    (() => {
                      const deg =
                        rotatingPreviewDeg?.type === 'POLE' &&
                        rotatingPreviewDeg.id === pt.id
                          ? rotatingPreviewDeg.deg
                          : pt.rotationDeg ?? pt.blockRotationDeg ?? 0;
                      const rad = ((deg - 90) * Math.PI) / 180;
                      const handleR = Math.max(28, Math.round(28 * effectiveSymbolScale));
                      const hx = Math.cos(rad) * handleR;
                      const hy = Math.sin(rad) * handleR;
                      return (
                        <g data-havoc-ui-only="true">
                          <line
                            x1={0}
                            y1={0}
                            x2={hx}
                            y2={hy}
                            stroke="#FACC15"
                            strokeWidth={1.3}
                            strokeDasharray="2 2"
                            pointerEvents="none"
                          />
                          <g
                            className="cursor-grab active:cursor-grabbing"
                            onClick={(ev) => ev.stopPropagation()}
                            onPointerDown={(ev) => {
                              ev.stopPropagation();
                              ev.preventDefault();
                              try {
                                svgRef.current?.setPointerCapture?.(ev.pointerId);
                              } catch {
                                // Ignore synthetic events
                              }
                              blockRotateRef.current = {
                                active: true,
                                targetType: 'POLE',
                                targetId: pt.id,
                                centerX: x,
                                centerY: y,
                                startX: ev.clientX,
                                startY: ev.clientY,
                                pointerId: ev.pointerId,
                                latestDeg: undefined,
                                moved: false,
                              };
                            }}
                          >
                            <circle
                              cx={hx}
                              cy={hy}
                              r={13}
                              fill="transparent"
                              pointerEvents="all"
                            />
                            <circle
                              cx={hx}
                              cy={hy}
                              r={6}
                              fill="#F59E0B"
                              stroke="#0F172A"
                              strokeWidth={1.5}
                            />
                          </g>
                          <g transform={`translate(${hx}, ${hy - 12})`} pointerEvents="none">
                            <rect x={-16} y={-9} width={32} height={13} rx={3} fill="#0F172A" stroke="#F59E0B" strokeWidth={0.8} />
                            <text x={0} y={1} textAnchor="middle" fontSize={8} fontWeight="bold" fill="#FACC15">
                              {Math.round(deg)}°
                            </text>
                          </g>

                          {/* Alças individuais de rotação 360° para cada Estai (1, 2, 3...) */}
                          {resolvePointGuyingAnchors(pt).map((anc, ancIdx) => {
                            const effAng =
                              rotatingPreviewDeg?.type === 'GUY' &&
                              rotatingPreviewDeg.id === pt.id &&
                              rotatingPreviewDeg.anchorId === anc.id
                                ? rotatingPreviewDeg.deg
                                : anc.id === 'legacy-guy-1' && !pt.guyingAnchors?.length
                                  ? anc.angleDeg + (pt.rotationDeg ?? pt.blockRotationDeg ?? 0)
                                  : anc.angleDeg;
                            const aRad = (effAng * Math.PI) / 180;
                            const aDist = 26 + Math.min(18, (anc.lengthM ?? 6) * 1.5);
                            const ax = Math.cos(aRad) * aDist;
                            const ay = Math.sin(aRad) * aDist;
                            return (
                              <g key={`guy-hdl-${anc.id}`}>
                                <g
                                  className="cursor-grab active:cursor-grabbing"
                                  onClick={(ev) => ev.stopPropagation()}
                                  onPointerDown={(ev) => {
                                    ev.stopPropagation();
                                    ev.preventDefault();
                                    try {
                                      svgRef.current?.setPointerCapture?.(ev.pointerId);
                                    } catch {
                                      // Ignore synthetic events
                                    }
                                    blockRotateRef.current = {
                                      active: true,
                                      targetType: 'GUY',
                                      targetId: pt.id,
                                      anchorId: anc.id,
                                      centerX: x,
                                      centerY: y,
                                      startX: ev.clientX,
                                      startY: ev.clientY,
                                      pointerId: ev.pointerId,
                                      latestDeg: undefined,
                                      moved: false,
                                    };
                                  }}
                                >
                                  <circle
                                    cx={ax}
                                    cy={ay}
                                    r={13}
                                    fill="transparent"
                                    pointerEvents="all"
                                  />
                                  <circle
                                    cx={ax}
                                    cy={ay}
                                    r={5.5}
                                    fill="#38BDF8"
                                    stroke="#0F172A"
                                    strokeWidth={1.4}
                                  />
                                </g>
                                <text
                                  x={ax}
                                  y={ay - 8}
                                  textAnchor="middle"
                                  fontSize={6.8}
                                  fontWeight="900"
                                  fill="#38BDF8"
                                  stroke="#0F172A"
                                  strokeWidth={2}
                                  paintOrder="stroke"
                                  pointerEvents="none"
                                >
                                  E{ancIdx + 1} {Math.round(effAng)}°
                                </text>
                              </g>
                            );
                          })}
                        </g>
                      );
                    })()}
                </g>
                </g>
              );
            })}

            {/* Prunings / Vegetation Interference (SIRGAS 2000 UTM — Draggable with Mouse) */}
            {showPrunings &&
              prunings
                .filter((pd) =>
                  isPointInBounds(pd.easting, pd.northing, proj.culledBounds),
                )
                .map((pd) => {
                const isDraggingPd = draggingPruningPos?.id === pd.id;
                const effE = isDraggingPd ? draggingPruningPos.easting : pd.easting;
                const effN = isDraggingPd ? draggingPruningPos.northing : pd.northing;
                const { x, y } = proj.toSvg(effE, effN);
                const isSuppression = pd.pruningType === 'SUPRESSAO';
                const isHeavy = pd.pruningType === 'PESADA';
                const treeColor = CAD_COLORS.GREEN;

                const anchor = labelLayouts.pruningAnchors.get(pd.id);
                const layout = labelLayouts.pruningLayouts.get(pd.id);
                const defaultPdDx = layout?.dx ?? 14;
                const defaultPdDy = layout?.dy ?? -14;
                const pdLbl = resolveLabelPosition(
                  effE,
                  effN,
                  defaultPdDx,
                  defaultPdDy,
                  `pruning:${pd.id}`,
                );
                const lx = pdLbl.dx;
                const ly = pdLbl.dy;

                const shortSpecies = pd.species.split('(')[0].trim().slice(0, 14);
                const actionLabel = isSuppression
                  ? 'PODAR (Supressão)'
                  : isHeavy
                    ? 'PODAR (Pesada)'
                    : 'PODAR';

                return (
                  <g
                    key={pd.id}
                    data-drag-target={`pruning-${pd.id}`}
                    onPointerDown={(ev) => {
                      if (tool !== 'SELECT' || !onMovePruning) return;
                      ev.stopPropagation();
                      const unitDelta = svgRef.current
                        ? clientDeltaToSvgDelta(svgRef.current, 1, 1, W, H)
                        : { dx: 1, dy: 1 };
                      pruningDragRef.current = {
                        active: true,
                        pruningId: pd.id,
                        startX: ev.clientX,
                        startY: ev.clientY,
                        origEasting: pd.easting,
                        origNorthing: pd.northing,
                        svgPerPxX: unitDelta.dx,
                        svgPerPxY: unitDelta.dy,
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

                    {/* Leader line when label offset or manually moved */}
                    {(layout?.needsLeader || pdLbl.hasCustomOffset) && (
                      <line
                        x1={x}
                        y1={y}
                        x2={x + lx + 12 * infoBlockScale}
                        y2={y + ly + 14 * infoBlockScale}
                        stroke={treeColor}
                        strokeWidth={1}
                        strokeDasharray="2.5 2"
                        pointerEvents="none"
                      />
                    )}

                    {/* Detailed Top-Down Organic Tree Canopy Vector Block (#00FF00) */}
                    <g transform={`translate(${x},${y})`}>
                      <CroquiSymbol kind="ARVORE" />
                    </g>

                    {/* Bloco de Informação Arrastável de Poda (2.2x legível + travado em isManuallyPositioned) */}
                    <g data-drag-target={`label-pruning:${pd.id}`}>
                      <g
                        transform={`translate(${x + lx},${y + ly}) scale(${infoBlockScale})`}
                        onPointerDown={(ev) =>
                          startLabelDrag(
                            ev,
                            `pruning:${pd.id}`,
                            defaultPdDx,
                            defaultPdDy,
                            effE,
                            effN,
                          )
                        }
                        onClick={(ev) => {
                          if (justDraggedLabelRef.current) ev.stopPropagation();
                        }}
                        className={
                          tool === 'SELECT' && onUpdateProjectCroquiSettings
                            ? 'cursor-grab active:cursor-grabbing'
                            : undefined
                        }
                      >
                        <rect
                          x={0}
                          y={0}
                          width={150}
                          height={32}
                          rx={4}
                          fill={isSatView ? 'rgba(9, 13, 24, 0.90)' : 'rgba(255, 255, 255, 0.96)'}
                          stroke={treeColor}
                          strokeWidth={1.2}
                        />
                        <text
                          x={5}
                          y={13.5}
                          fontSize={10.5}
                          fontWeight="800"
                          fill={treeColor}
                        >
                          {pd.code} | {shortSpecies}
                        </text>
                        <text
                          x={5}
                          y={26}
                          fontSize={9.2}
                          fontWeight="700"
                          fill={isSatView ? '#F1F5F9' : textMain}
                        >
                          {actionLabel} • MT {pd.distanceMtM}m
                        </text>
                      </g>
                    </g>
                  </g>
                );
              })}

            {/* Stamped Manual CEMIG Library Blocks (Movable / Rotatable / Scalable) */}
            {cemigBlocks
              .filter((blk) =>
                isPointInBounds(blk.easting, blk.northing, proj.culledBounds),
              )
              .map((blk) => {
              const isDraggingThis = draggingBlockPos?.id === blk.id;
              const effE = isDraggingThis ? draggingBlockPos.easting : blk.easting;
              const effN = isDraggingThis ? draggingBlockPos.northing : blk.northing;
              const { x, y } = proj.toSvg(effE, effN);
              const effRot =
                rotatingPreviewDeg?.type === 'MANUAL' &&
                rotatingPreviewDeg.id === blk.id
                  ? rotatingPreviewDeg.deg
                  : blk.rotationDeg;
              const isBlkSel =
                selectedBlock?.type === 'MANUAL' && selectedBlock.id === blk.id;
              const rad = ((effRot - 90) * Math.PI) / 180;
              const handleR = Math.max(24, 24 * blk.scale * visualZoomScale);
              const hx = Math.cos(rad) * handleR;
              const hy = Math.sin(rad) * handleR;

              const isFlyTap = isFlyTapBlockKind(blk.kind);
              const ftColor = isFlyTap ? resolveFlyTapStatusColor(blk.status) : '';
              const ftLabelKey = `flytap:${blk.id}`;
              const ftLabelText = (blk.label ?? '').trim();
              const ftEntry = isFlyTap ? labelOffsets[ftLabelKey] : undefined;
              const ftOffX =
                ftEntry?.manualOffsetUtmX ??
                ftEntry?.worldOffsetX ??
                blk.labelOffsetX ??
                0;
              const ftOffY =
                ftEntry?.manualOffsetUtmY ??
                ftEntry?.worldOffsetY ??
                blk.labelOffsetY ??
                0;
              const hasFtOffset = Math.hypot(ftOffX, ftOffY) > 0.01;
              const ftLblSvg = isFlyTap
                ? hasFtOffset
                  ? proj.toSvg(effE + ftOffX, effN + ftOffY)
                  : { x: x + 16, y: y - 14 }
                : { x, y };
              const ftLblW = Math.max(24, ftLabelText.length * 5.6 + 10);

              return (
                <React.Fragment key={blk.id}>
                <g data-drag-target={`block-${blk.id}`}>
                <g
                  transform={`translate(${x}, ${y})`}
                  onPointerDown={(ev) => {
                    if (tool !== 'SELECT') return;
                    ev.stopPropagation();
                    const unitDelta = svgRef.current
                      ? clientDeltaToSvgDelta(svgRef.current, 1, 1, W, H)
                      : { dx: 1, dy: 1 };
                    blockDragRef.current = {
                      active: true,
                      blockId: blk.id,
                      startX: ev.clientX,
                      startY: ev.clientY,
                      origEasting: blk.easting,
                      origNorthing: blk.northing,
                      svgPerPxX: unitDelta.dx,
                      svgPerPxY: unitDelta.dy,
                      moved: false,
                    };
                  }}
                  onClick={(ev) => {
                    if (isDrawingOrPlacingTool) return;
                    ev.stopPropagation();
                    if (wasDragGesture(ev)) return;
                    if (tool === 'ERASE_DRAWING' && onDeleteCemigBlock) {
                      void onDeleteCemigBlock(blk.id);
                      return;
                    }
                    setTool('SELECT');
                    setSelectedBlock({ type: 'MANUAL', id: blk.id });
                  }}
                  className="cursor-move"
                >
                  <circle
                    r={isFlyTap ? Math.max(10, 10 * blk.scale) : Math.max(14, 14 * blk.scale)}
                    fill="transparent"
                    pointerEvents="all"
                  />
                  <g transform={`rotate(${effRot})`}>
                    <CemigBlockSymbol
                      kind={blk.kind}
                      status={blk.status}
                      label={blk.label}
                      kva={blk.kva}
                      powerW={blk.powerW}
                      scale={blk.scale * visualZoomScale}
                      hideLabel={isFlyTap}
                      parentRotationDeg={effRot}
                    />
                  </g>
                  {isBlkSel && (
                    <g data-havoc-ui-only="true">
                      <rect
                        x={-18 * blk.scale}
                        y={-18 * blk.scale}
                        width={36 * blk.scale}
                        height={36 * blk.scale}
                        rx={6}
                        fill="none"
                        stroke="#FACC15"
                        strokeWidth={1.6}
                        strokeDasharray="4 2"
                        pointerEvents="none"
                      />
                      <line
                        x1={0}
                        y1={0}
                        x2={hx}
                        y2={hy}
                        stroke="#FACC15"
                        strokeWidth={1.3}
                        pointerEvents="none"
                      />
                      <g
                        className="cursor-grab active:cursor-grabbing"
                        onClick={(ev) => ev.stopPropagation()}
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          ev.preventDefault();
                          try {
                            svgRef.current?.setPointerCapture?.(ev.pointerId);
                          } catch {
                            // Ignore synthetic events
                          }
                          blockRotateRef.current = {
                            active: true,
                            targetType: 'MANUAL',
                            targetId: blk.id,
                            centerX: x,
                            centerY: y,
                            startX: ev.clientX,
                            startY: ev.clientY,
                            pointerId: ev.pointerId,
                            latestDeg: undefined,
                            moved: false,
                          };
                        }}
                      >
                        <circle
                          cx={hx}
                          cy={hy}
                          r={13}
                          fill="transparent"
                          pointerEvents="all"
                        />
                        <circle
                          cx={hx}
                          cy={hy}
                          r={6}
                          fill="#F59E0B"
                          stroke="#0F172A"
                          strokeWidth={1.5}
                        />
                      </g>
                      <g transform={`translate(${hx}, ${hy - 12})`} pointerEvents="none">
                        <rect x={-16} y={-9} width={32} height={13} rx={3} fill="#0F172A" stroke="#F59E0B" strokeWidth={0.8} />
                        <text x={0} y={1} textAnchor="middle" fontSize={8} fontWeight="bold" fill="#FACC15">
                          {Math.round(effRot)}°
                        </text>
                      </g>
                    </g>
                  )}
                </g>
                </g>
                {isFlyTap && ftLabelText.length > 0 && (
                  <>
                    {Math.hypot(ftLblSvg.x - x, ftLblSvg.y - y) > 16 && (
                      <line
                        x1={x}
                        y1={y}
                        x2={ftLblSvg.x}
                        y2={ftLblSvg.y}
                        stroke={ftColor === '#0F172A' && !isLightPaper ? '#E2E8F0' : ftColor}
                        strokeWidth={0.9}
                        strokeDasharray="2 2"
                        pointerEvents="none"
                      />
                    )}
                    <g data-drag-target={`label-${ftLabelKey}`}>
                    <g
                      transform={`translate(${ftLblSvg.x}, ${ftLblSvg.y})`}
                      className="cursor-move"
                      onPointerDown={(ev) => {
                        if (tool !== 'SELECT') return;
                        ev.stopPropagation();
                        const unitDelta = svgRef.current
                          ? clientDeltaToSvgDelta(svgRef.current, 1, 1, W, H)
                          : { dx: 1, dy: 1 };
                        labelDragRef.current = {
                          active: true,
                          key: ftLabelKey,
                          startX: ev.clientX,
                          startY: ev.clientY,
                          baseWorldX: effE,
                          baseWorldY: effN,
                          origWorldOffsetX: hasFtOffset ? ftOffX : (ftLblSvg.x - x) / proj.scalePxPerM,
                          origWorldOffsetY: hasFtOffset ? ftOffY : -(ftLblSvg.y - y) / proj.scalePxPerM,
                          svgPerPxX: unitDelta.dx,
                          svgPerPxY: unitDelta.dy,
                          activeSvgEl: svgRef.current,
                          moved: false,
                        };
                      }}
                      onClick={(ev) => {
                        if (isDrawingOrPlacingTool) return;
                        ev.stopPropagation();
                        if (wasDragGesture(ev)) return;
                        setTool('SELECT');
                        setSelectedBlock({ type: 'MANUAL', id: blk.id });
                      }}
                    >
                      <rect
                        x={-ftLblW / 2}
                        y={-7.5}
                        width={ftLblW}
                        height={15}
                        rx={3.5}
                        fill="#FFFFFF"
                        fillOpacity={0.95}
                        stroke={ftColor}
                        strokeWidth={1.1}
                        pointerEvents="all"
                      />
                      <text
                        x={0}
                        y={2.8}
                        textAnchor="middle"
                        fontSize={8.2}
                        fontWeight="800"
                        fill={ftColor}
                        pointerEvents="none"
                      >
                        {ftLabelText}
                      </text>
                    </g>
                    </g>
                  </>
                )}
                </React.Fragment>
              );
            })}

            {/* Auto-rendered Fly-Tap solid circles from active Travessias MT/BT (hasFlyTap === true) */}
            {(project.networkCrossings ?? []).map((nc) => {
              const marker = resolveNetworkCrossingFlyTapMarker(nc, points);
              if (!marker) return null;
              if (!isPointInBounds(marker.easting, marker.northing, proj.culledBounds)) {
                return null;
              }
              const { x: mx, y: my } = proj.toSvg(marker.easting, marker.northing);
              const mColor = resolveFlyTapStatusColor(marker.status);
              const ncLblKey = `flytap-nc:${nc.id}`;
              const ncEntry = labelOffsets[ncLblKey];
              const ncOffX = ncEntry?.manualOffsetUtmX ?? ncEntry?.worldOffsetX ?? 0;
              const ncOffY = ncEntry?.manualOffsetUtmY ?? ncEntry?.worldOffsetY ?? 0;
              const hasNcOff = Math.hypot(ncOffX, ncOffY) > 0.01;
              const ncLblSvg = hasNcOff
                ? proj.toSvg(marker.easting + ncOffX, marker.northing + ncOffY)
                : { x: mx + 18, y: my - 16 };
              const ncLblW = Math.max(36, marker.defaultLabel.length * 5.6 + 10);

              return (
                <React.Fragment key={ncLblKey}>
                  <g transform={`translate(${mx}, ${my})`} pointerEvents="none">
                    <circle
                      cx={0}
                      cy={0}
                      r={marker.levelLabel === 'BT' ? 4.4 : 5.4}
                      fill={mColor}
                      stroke="#FFFFFF"
                      strokeWidth={1.35}
                    />
                  </g>
                  {Math.hypot(ncLblSvg.x - mx, ncLblSvg.y - my) > 16 && (
                    <line
                      x1={mx}
                      y1={my}
                      x2={ncLblSvg.x}
                      y2={ncLblSvg.y}
                      stroke={mColor === '#0F172A' && !isLightPaper ? '#E2E8F0' : mColor}
                      strokeWidth={0.9}
                      strokeDasharray="2 2"
                      pointerEvents="none"
                    />
                  )}
                  <g data-drag-target={`label-${ncLblKey}`}>
                    <g
                      transform={`translate(${ncLblSvg.x}, ${ncLblSvg.y})`}
                      className="cursor-move"
                      onPointerDown={(ev) => {
                        if (tool !== 'SELECT') return;
                        ev.stopPropagation();
                        const unitDelta = svgRef.current
                          ? clientDeltaToSvgDelta(svgRef.current, 1, 1, W, H)
                          : { dx: 1, dy: 1 };
                        labelDragRef.current = {
                          active: true,
                          key: ncLblKey,
                          startX: ev.clientX,
                          startY: ev.clientY,
                          baseWorldX: marker.easting,
                          baseWorldY: marker.northing,
                          origWorldOffsetX: hasNcOff
                            ? ncOffX
                            : (ncLblSvg.x - mx) / proj.scalePxPerM,
                          origWorldOffsetY: hasNcOff
                            ? ncOffY
                            : -(ncLblSvg.y - my) / proj.scalePxPerM,
                          svgPerPxX: unitDelta.dx,
                          svgPerPxY: unitDelta.dy,
                          activeSvgEl: svgRef.current,
                          moved: false,
                        };
                      }}
                    >
                      <rect
                        x={-ncLblW / 2}
                        y={-7.5}
                        width={ncLblW}
                        height={15}
                        rx={3.5}
                        fill="#FFFFFF"
                        fillOpacity={0.95}
                        stroke={mColor}
                        strokeWidth={1.1}
                        pointerEvents="all"
                      />
                      <text
                        x={0}
                        y={2.8}
                        textAnchor="middle"
                        fontSize={8.0}
                        fontWeight="800"
                        fill={mColor}
                        pointerEvents="none"
                      >
                        {marker.defaultLabel}
                      </text>
                    </g>
                  </g>
                </React.Fragment>
              );
            })}

            {/* Building Clearance Footprints (Afastamento Predial CEMIG) */}
            {showClearances &&
              layerVisibility.dimensions &&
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
                const clLbl = resolveLabelPosition(
                  footprint.labelAnchor.easting,
                  footprint.labelAnchor.northing,
                  0,
                  0,
                  `clearance:${record.id}`,
                );
                const lblSvg = { x: clLbl.baseX, y: clLbl.baseY };
                const clX = clLbl.x;
                const clY = clLbl.y;
                const clMoved =
                  clLbl.hasCustomOffset && Math.hypot(clLbl.dx, clLbl.dy) > 4;
                const strokeCol = footprint.unsafe ? '#EF4444' : '#F59E0B';
                const fillCol = footprint.unsafe
                  ? 'rgba(239,68,68,0.16)'
                  : 'rgba(245,158,11,0.14)';
                return (
                  <g
                    key={record.id}
                    className={onOpenClearance ? 'cursor-pointer' : undefined}
                    onClick={(ev) => {
                      if (isDrawingOrPlacingTool || justDraggedLabelRef.current) {
                        ev.stopPropagation();
                        return;
                      }
                      onOpenClearance?.();
                    }}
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
                    {clMoved && (
                      <g pointerEvents="none">
                        <line
                          x1={lblSvg.x}
                          y1={lblSvg.y}
                          x2={clX}
                          y2={clY}
                          stroke={strokeCol}
                          strokeWidth={1}
                          strokeDasharray="2 2"
                          opacity={0.9}
                        />
                        <circle cx={lblSvg.x} cy={lblSvg.y} r={2} fill={strokeCol} />
                      </g>
                    )}
                    <g data-drag-target={`label-clearance:${record.id}`}>
                      <g
                        transform={`translate(${clX.toFixed(1)}, ${clY.toFixed(1)}) scale(${infoBlockScale})`}
                        onPointerDown={(ev) =>
                          startLabelDrag(
                            ev,
                            `clearance:${record.id}`,
                            0,
                            0,
                            footprint.labelAnchor.easting,
                            footprint.labelAnchor.northing,
                          )
                        }
                        onClick={(ev) => {
                          if (justDraggedLabelRef.current) ev.stopPropagation();
                        }}
                        className={
                          tool === 'SELECT' && onUpdateProjectCroquiSettings
                            ? 'cursor-grab active:cursor-grabbing'
                            : undefined
                        }
                      >
                        <rect
                          x={-Math.max(105, Math.min(145, footprint.summaryText.length * 3.4 + 14))}
                          y={-12}
                          width={Math.max(210, Math.min(290, footprint.summaryText.length * 6.8 + 28))}
                          height={24}
                          rx={4}
                          fill={isSatView ? 'rgba(9, 13, 24, 0.90)' : 'rgba(255, 255, 255, 0.96)'}
                          stroke={strokeCol}
                          strokeWidth={1.2}
                        />
                        <text
                          x={0}
                          y={3.5}
                          textAnchor="middle"
                          fontSize={10.2}
                          fontWeight="800"
                          fill={strokeCol}
                        >
                          {footprint.summaryText}
                        </text>
                      </g>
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

            {/* Live 2-Click Linear Dimension Preview & Magnetic Snap Indicator */}
            {dimensionStartPt && hoverSvgPos && (
              <g data-havoc-ui-only="true" pointerEvents="none">
                {(() => {
                  const s1 = proj.toSvg(dimensionStartPt.easting, dimensionStartPt.northing);
                  const hUtm = proj.toUtm(hoverSvgPos.x, hoverSvgPos.y);
                  const liveDist = utmDistanceM(dimensionStartPt, hUtm);
                  const mx = (s1.x + hoverSvgPos.x) / 2;
                  const my = (s1.y + hoverSvgPos.y) / 2;
                  return (
                    <>
                      <line
                        x1={s1.x}
                        y1={s1.y}
                        x2={hoverSvgPos.x}
                        y2={hoverSvgPos.y}
                        stroke="#F59E0B"
                        strokeWidth={1.8}
                        strokeDasharray="4 3"
                      />
                      <circle cx={s1.x} cy={s1.y} r={3.5} fill="#F59E0B" />
                      <rect x={mx - 28} y={my - 14} width={56} height={14} rx={3} fill="#0F172A" stroke="#F59E0B" strokeWidth={0.8} />
                      <text x={mx} y={my - 4} textAnchor="middle" fontSize={8.5} fontWeight="bold" fill="#FACC15">
                        {liveDist.toFixed(2)} m
                      </text>
                    </>
                  );
                })()}
              </g>
            )}

            {activeSnap && (
              <g
                data-havoc-ui-only="true"
                transform={`translate(${proj.toSvg(activeSnap.easting, activeSnap.northing).x}, ${proj.toSvg(activeSnap.easting, activeSnap.northing).y})`}
                pointerEvents="none"
              >
                <circle r={7} fill="none" stroke="#22D3EE" strokeWidth={2} />
                <circle r={2.5} fill="#22D3EE" />
                <rect x={9} y={-14} width={Math.max(66, activeSnap.label.length * 5.2)} height={14} rx={3} fill="rgba(8, 47, 73, 0.92)" stroke="#22D3EE" strokeWidth={0.8} />
                <text x={13} y={-4} fontSize={8} fontWeight="bold" fill="#67E8F9">
                  {activeSnap.label}
                </text>
              </g>
            )}

            {tool === 'MANUAL_CROSSHAIR' && (
              <>
                {(() => {
                  const refPt =
                    crosshairRefPointId !== 'LAST'
                      ? points.find((p) => p.id === crosshairRefPointId)
                      : [...points].sort((a, b) => a.sequenceNumber - b.sequenceNumber)[
                          points.length - 1
                        ];
                  if (!refPt) return null;
                  const refSvg = proj.toSvg(refPt.easting, refPt.northing);
                  const ruler = computeCrosshairRulerTelemetry(
                    { easting: refPt.easting, northing: refPt.northing },
                    {
                      easting: croquiCenterInfo.easting,
                      northing: croquiCenterInfo.northing,
                    },
                  );
                  const rVal = Number(crosshairRadiusM);
                  const radiusPx =
                    crosshairRadiusLock && Number.isFinite(rVal) && rVal > 0
                      ? rVal * proj.scalePxPerM
                      : 0;
                  return (
                    <g data-havoc-ui-only="true" pointerEvents="none">
                      {radiusPx > 0 && (
                        <circle
                          cx={refSvg.x}
                          cy={refSvg.y}
                          r={radiusPx}
                          fill="rgba(34, 211, 238, 0.06)"
                          stroke="#22D3EE"
                          strokeWidth={1.8}
                          strokeDasharray="6 4"
                        />
                      )}
                      <line
                        x1={refSvg.x}
                        y1={refSvg.y}
                        x2={DRAW_W / 2}
                        y2={H / 2}
                        stroke="#38BDF8"
                        strokeWidth={2}
                        strokeDasharray="5 4"
                      />
                      <g transform={`translate(${DRAW_W / 2 + 34}, ${H / 2 - 42})`}>
                        <rect
                          x={0}
                          y={0}
                          width={175}
                          height={36}
                          rx={6}
                          fill="rgba(9, 13, 24, 0.92)"
                          stroke="#38BDF8"
                          strokeWidth={1.1}
                        />
                        <text x={8} y={14} fontSize={9.5} fontWeight="bold" fill="#FACC15">
                          Dist: {ruler.distanceM.toFixed(1).replace('.', ',')} m • Az: {ruler.azimuthDeg}°
                        </text>
                        <text x={8} y={28} fontSize={8.2} fontFamily="monospace" fill="#7DD3FC">
                          X:{Math.round(croquiCenterInfo.easting)} | Y:{Math.round(croquiCenterInfo.northing)}
                        </text>
                      </g>
                    </g>
                  );
                })()}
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
              </>
            )}

            {/* Linhas de Corte Técnico (Match Lines) da folha articulada ativa */}
            {activeSheet &&
              [
                ...(activeSheet.prevSheet ? [{ link: activeSheet.prevSheet, dir: 'IN' as const }] : []),
                ...(activeSheet.nextSheet ? [{ link: activeSheet.nextSheet, dir: 'OUT' as const }] : []),
                ...(activeSheet.branchLinks ?? []).map((b) => ({ link: b, dir: 'OUT' as const })),
              ].map(({ link, dir }, mlIdx) => {
                const lineCol = link.isBranch ? '#F59E0B' : '#EF4444';
                let cx = DRAW_W / 2;
                let cy = H / 2;
                let spanAngSvg = 0;
                if (
                  link.cutWorldE !== undefined &&
                  link.cutWorldN !== undefined &&
                  link.spanAngleRad !== undefined
                ) {
                  const ptSvg = proj.toSvg(link.cutWorldE, link.cutWorldN);
                  cx = Math.max(32, Math.min(DRAW_W - 32, ptSvg.x));
                  cy = Math.max(24, Math.min(H - 24, ptSvg.y));
                  spanAngSvg = -link.spanAngleRad;
                } else if (link.edge === 'RIGHT') {
                  cx = DRAW_W - 18;
                } else if (link.edge === 'LEFT') {
                  cx = 18;
                } else if (link.edge === 'TOP') {
                  cy = 18;
                  spanAngSvg = -Math.PI / 2;
                } else {
                  cy = H - 18;
                  spanAngSvg = Math.PI / 2;
                }
                const perp = spanAngSvg + Math.PI / 2;
                const halfLen = 68;
                const pillTxt =
                  dir === 'OUT' ? `${link.label} ➔` : `⬅ ${link.label}`;
                const pillW = Math.min(280, pillTxt.length * 5.3 + 16);
                // Desloca a etiqueta de corte 17m na direção de saída/lateral fora dos postes com linha de chamada tracejada
                const outAng = dir === 'OUT' ? spanAngSvg + Math.PI * 0.28 : spanAngSvg + Math.PI * 1.28;
                const offPx = Math.max(46, Math.min(90, 17 * proj.scalePxPerM));
                const pillX = Math.max(
                  10,
                  Math.min(DRAW_W - pillW - 10, cx + Math.cos(outAng) * offPx - pillW / 2),
                );
                const pillY = Math.max(
                  10,
                  Math.min(H - 28, cy + Math.sin(outAng) * offPx - 9),
                );
                const nearX = Math.max(pillX, Math.min(pillX + pillW, cx));
                const nearY = Math.max(pillY, Math.min(pillY + 18, cy));
                return (
                  <g key={`match-line-${mlIdx}`} pointerEvents="none">
                    <line
                      x1={cx - Math.cos(perp) * halfLen}
                      y1={cy - Math.sin(perp) * halfLen}
                      x2={cx + Math.cos(perp) * halfLen}
                      y2={cy + Math.sin(perp) * halfLen}
                      stroke={lineCol}
                      strokeWidth={2.2}
                      strokeDasharray="10 4 2.5 4"
                    />
                    <line
                      x1={cx}
                      y1={cy}
                      x2={nearX}
                      y2={nearY}
                      stroke={lineCol}
                      strokeWidth={1.3}
                      strokeDasharray="4 3"
                    />
                    <circle cx={cx} cy={cy} r={3} fill={lineCol} />
                    <rect
                      x={pillX}
                      y={pillY}
                      width={pillW}
                      height={18}
                      rx={4}
                      fill="rgba(15, 23, 42, 0.92)"
                      stroke={lineCol}
                      strokeWidth={1.2}
                    />
                    <text
                      x={pillX + pillW / 2}
                      y={pillY + 12}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight="900"
                      fill="#FFFFFF"
                    >
                      {pillTxt}
                    </text>
                  </g>
                );
              })}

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
                fill={isSatView ? '#F8FAFC' : textMain}
              >
                N
              </text>
            </g>
            </g>

            {/* Detalhe de Afastamento Escala 1:200 (Padrão Remo / CEMIG) */}
            {showDetail1200 && (
              <g transform={`translate(12, ${H - 132})`}>
                <rect
                  x={0}
                  y={0}
                  width={230}
                  height={120}
                  rx={6}
                  fill={isLightPaper ? 'rgba(255,255,255,0.96)' : 'rgba(9,13,24,0.92)'}
                  stroke="#EF4444"
                  strokeWidth={1.4}
                />
                <text x={8} y={14} fontSize={8.2} fontWeight="900" fill="#EF4444">
                  DETALHE AFASTAMENTO • ESC. 1/200
                </text>
                {/* Muro, Calçada, Meio-Fio e Poste */}
                <rect x={16} y={24} width={40} height={68} fill="url(#croqui-building-hatch)" stroke="#64748B" strokeWidth={1} />
                <text x={36} y={60} textAnchor="middle" fontSize={7.2} fontWeight="bold" fill={textMain}>
                  MURO
                </text>
                <line x1={56} y1={24} x2={56} y2={92} stroke="#94A3B8" strokeWidth={1.4} />
                <text x={86} y={60} textAnchor="middle" fontSize={7} fontWeight="bold" fill="#94A3B8">
                  CALÇADA
                </text>
                <line x1={120} y1={24} x2={120} y2={92} stroke="#38BDF8" strokeWidth={1.8} />
                <text x={124} y={33} fontSize={6.8} fontWeight="bold" fill="#38BDF8">
                  MEIO-FIO
                </text>
                <circle cx={108} cy={58} r={6} fill="none" stroke="#EF4444" strokeWidth={1.6} />
                <circle cx={108} cy={58} r={2} fill="#EF4444" />
                {/* Cotas em vermelho */}
                <line x1={56} y1={102} x2={108} y2={102} stroke="#EF4444" strokeWidth={1.2} />
                <text x={82} y={113} textAnchor="middle" fontSize={7.2} fontWeight="bold" fill="#EF4444">
                  {clearances[0]?.dimensions?.d_rede_bt
                    ? `dBT ${clearances[0].dimensions.d_rede_bt.toFixed(2)}m`
                    : 'AFAST. MÍN.'}
                </text>
                <line x1={108} y1={102} x2={120} y2={102} stroke="#EF4444" strokeWidth={1.2} />
                <text x={168} y={60} fontSize={7.2} fontWeight="bold" fill="#EF4444">
                  {clearances[0]?.dimensions?.d_rede_mt
                    ? `dMT ${clearances[0].dimensions.d_rede_mt.toFixed(2)}m`
                    : 'PISTA / VIA'}
                </text>
              </g>
            )}
          </g>

          {/* Right Panel: Automatic CEMIG Legend & Sheet Block (Fixa e opaca no PDF/exportação) */}
          {isExportingBoard && (
            <CroquiTitleblockPanel
              drawW={DRAW_W}
              legendW={LEGEND_W}
              boardH={H}
              isLightPaper={isLightPaper}
              textMain={textMain}
              project={project}
              basemapMode={basemapMode}
              counts={counts}
              points={points}
              spansCount={spans.length}
              fencesCount={fences.length}
              pruningsCount={prunings.length}
              annotationsCount={annotations.length}
            />
          )}
        </svg>
            </div>
          </div>
        </div>

        {/* Synchronized Clean White CAD Board Mirror (Prancha Dupla) */}
        {basemapMode === 'DUAL_SPLIT' && (
          <div className="flex flex-col min-h-[320px] min-w-0 h-full w-full">
            <div className="text-[10px] font-black uppercase tracking-wider text-emerald-300 mb-1 flex items-center justify-between px-1">
              <span>2. Espelho Croqui CAD Limpo (Fundo Branco)</span>
              <button
                type="button"
                onClick={() => {
                  setBasemapMode('CAD_CLEAN');
                  onUpdateProjectCroquiSettings?.({ basemapMode: 'CAD_CLEAN' });
                }}
                className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 font-black normal-case"
              >
                Exportar em Modo CAD Limpo
              </button>
            </div>
            <div className="relative flex-1 min-h-0 w-full h-full overflow-hidden rounded-lg border border-slate-500">
            <div
              ref={mirrorCameraStageRef}
              className="w-full h-full"
              style={{
                transformOrigin: '0 0',
                willChange: 'transform',
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
              }}
            >
            <svg
              ref={mirrorSvgRef}
              viewBox={`0 0 ${W} ${H}`}
              data-interacting="false"
              shapeRendering="geometricPrecision"
              onPointerDownCapture={(e) => {
                pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
              }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onMouseUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onPointerLeave={() => {
                setHoverSvgPos(null);
                if (!labelDragRef.current?.active && !blockRotateRef.current?.active) handlePointerUp();
              }}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onTouchCancel={handleTouchEnd}
              onWheel={handleWheel}
              className="havoc-gpu-layer havoc-croqui-canvas block w-full h-full select-none touch-none"
              style={{
                background: '#FFFFFF',
                touchAction: 'none',
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
              }}
            >
              <defs>
                <clipPath id="croqui-draw-area-mirror">
                  <rect x={0} y={0} width={DRAW_W} height={H} />
                </clipPath>
                <pattern
                  id="croqui-building-hatch-mirror"
                  width="7"
                  height="7"
                  patternTransform="rotate(45 0 0)"
                  patternUnits="userSpaceOnUse"
                >
                  <line x1="0" y1="0" x2="0" y2="7" stroke="rgba(51, 65, 85, 0.35)" strokeWidth="1.2" />
                </pattern>
              </defs>
              <g clipPath="url(#croqui-draw-area-mirror)">
                <g ref={mirrorCameraLayerRef}>
                {gridStyle !== 'OFF' && (
                  <g pointerEvents="none">
                    {gridStyle === 'SUBTLE' && (
                      <>
                        {gridEastings.map((e) => {
                          const s = proj.toSvg(e, proj.cy);
                          return (
                            <line
                              key={`mg-e-${e}`}
                              x1={s.x}
                              y1={0}
                              x2={s.x}
                              y2={H}
                              stroke="rgba(148, 163, 184, 0.25)"
                              strokeWidth={0.45}
                            />
                          );
                        })}
                        {gridNorthings.map((n) => {
                          const s = proj.toSvg(proj.cx, n);
                          return (
                            <line
                              key={`mg-n-${n}`}
                              x1={0}
                              y1={s.y}
                              x2={DRAW_W}
                              y2={s.y}
                              stroke="rgba(148, 163, 184, 0.25)"
                              strokeWidth={0.45}
                            />
                          );
                        })}
                      </>
                    )}
                    {gridStyle === 'CROSSES' &&
                      gridEastings.map((e) => {
                        const sx = proj.toSvg(e, proj.cy).x;
                        return gridNorthings.map((n) => {
                          const sy = proj.toSvg(proj.cx, n).y;
                          return (
                            <g key={`mgc-${e}-${n}`}>
                              <line x1={sx - 4.5} y1={sy} x2={sx + 4.5} y2={sy} stroke="rgba(100, 116, 139, 0.48)" strokeWidth={0.65} />
                              <line x1={sx} y1={sy - 4.5} x2={sx} y2={sy + 4.5} stroke="rgba(100, 116, 139, 0.48)" strokeWidth={0.65} />
                            </g>
                          );
                        });
                      })}
                  </g>
                )}

                {showVectorDrawings &&
                  vectorDrawings
                  .filter((stroke) => {
                    if (stroke.layer === 'MEIO_FIO_RUA') return layerVisibility.curbs;
                    if (stroke.layer === 'EDIFICACAO_LOTE' || stroke.layer === 'CERCA_DIVISA') {
                      return layerVisibility.buildingsAndFences;
                    }
                    return true;
                  })
                  .map((stroke) => {
                  if (stroke.points.length < 2) return null;
                  const ptsSvg = stroke.points.map((p) => proj.toSvg(p.easting, p.northing));
                  const d =
                    stroke.tool === 'FREEHAND'
                      ? buildSmoothSvgPath(ptsSvg, Boolean(stroke.closed))
                      : buildPolylineSvgD(ptsSvg, Boolean(stroke.closed));
                  const col = mapStrokeColorForBg(stroke.colorHex, true);
                  const isBuildingFill = stroke.layer === 'EDIFICACAO_LOTE' && stroke.closed;
                  const isDashed =
                    stroke.dashStyle === 'DASHED' ||
                    (stroke.layer === 'CERCA_DIVISA' && stroke.dashStyle !== 'SOLID');
                  return (
                    <path
                      key={`m-vd-${stroke.id}`}
                      d={d}
                      fill={isBuildingFill ? 'url(#croqui-building-hatch-mirror)' : stroke.closed ? `${col}15` : 'none'}
                      stroke={col}
                      strokeWidth={stroke.strokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={isDashed ? '6 4' : undefined}
                    />
                  );
                })}

                {layerVisibility.network && spans
              .filter((sp) => {
                const ep = resolveSpanEndpoints(sp, pointMap);
                if (!ep) return false;
                return isSegmentInBounds(
                  ep.start.easting,
                  ep.start.northing,
                  ep.end.easting,
                  ep.end.northing,
                  proj.culledBounds,
                );
              })
              .map((sp) => {
                  const ep = resolveSpanEndpoints(sp, pointMap);
                  if (!ep) return null;
                  const a = ep.start;
                  const b = ep.end;
                  const p1 = proj.toSvg(a.easting, a.northing);
                  const p2 = proj.toSvg(b.easting, b.northing);
                  const ctrlSvg = sp.curveControlUtm
                    ? proj.toSvg(sp.curveControlUtm.easting, sp.curveControlUtm.northing)
                    : null;
                  const vertsSvg = (sp.curveVerticesUtm ?? []).map((v) =>
                    proj.toSvg(v.easting, v.northing),
                  );
                  const mSpanPts = sampleSpanCurvePoints(p1, p2, ctrlSvg, vertsSvg, 20);
                  const mPathD = buildPolylineSvgD(mSpanPts, false);
                  const mMidInfo = evaluatePolylineMidAndAngle(mSpanPts);
                  const isSubt = sp.installationType === 'SUBTERRANEO';
                  const isMtBt = !isSubt && sp.networkType === 'MT_BT';
                  const mOff = sp.invertParallelOrder ? 4.0 : -4.0;
                  const col = resolveCadStatusColor(sp.status);
                  const layout = labelLayouts.spanLayouts.get(sp.id);
                  const spanLbl = resolveLabelPosition(
                    (a.easting + b.easting) / 2,
                    (a.northing + b.northing) / 2,
                    layout ? layout.x - (p1.x + p2.x) / 2 : 0,
                    layout ? layout.y - (p1.y + p2.y) / 2 : 0,
                    `span:${sp.id}`,
                  );
                  const lx = spanLbl.x;
                  const ly = spanLbl.y;
                  return (
                    <g key={`m-sp-${sp.id}`}>
                      {isMtBt ? (
                        <>
                          <path
                            d={buildPolylineSvgD(computeParallelOffsetPolyline(mSpanPts, mOff), false)}
                            fill="none"
                            stroke={col}
                            strokeWidth={2.9}
                            strokeDasharray="8 5"
                          />
                          <path
                            d={buildPolylineSvgD(computeParallelOffsetPolyline(mSpanPts, -mOff), false)}
                            fill="none"
                            stroke={col}
                            strokeWidth={2.3}
                          />
                        </>
                      ) : (
                        <path
                          d={mPathD}
                          fill="none"
                          stroke={col}
                          strokeWidth={3}
                          strokeDasharray={
                            !isSubt && (sp.status === 'RETIRAR' || sp.networkType === 'MT')
                              ? '7 5'
                              : undefined
                          }
                        />
                      )}
                      {isSubt &&
                        computeSubterraneanHashMarks(mSpanPts, 12, 5.2).map((tk, ti) => (
                          <line
                            key={`mstk-${sp.id}-${ti}`}
                            x1={tk.x1}
                            y1={tk.y1}
                            x2={tk.x2}
                            y2={tk.y2}
                            stroke={col}
                            strokeWidth={2}
                          />
                        ))}
                      <g data-drag-target={`label-span:${sp.id}`} opacity={0.99}>
                        {spanLbl.hasCustomOffset && Math.hypot(spanLbl.dx, spanLbl.dy) > 5 && (
                          <line
                            x1={spanLbl.baseX}
                            y1={spanLbl.baseY}
                            x2={lx}
                            y2={ly}
                            stroke={col}
                            strokeWidth={0.9}
                            strokeDasharray="2 2"
                            opacity={0.85}
                          />
                        )}
                      </g>
                      <g data-drag-target={`label-span:${sp.id}`}>
                        <g
                          transform={`translate(${lx},${ly}) rotate(${layout?.angleDeg ?? 0}) scale(${infoBlockScale})`}
                          onPointerDown={(ev) =>
                            startLabelDrag(
                              ev,
                              `span:${sp.id}`,
                              layout ? layout.x - (p1.x + p2.x) / 2 : 0,
                              layout ? layout.y - (p1.y + p2.y) / 2 : 0,
                              (a.easting + b.easting) / 2,
                              (a.northing + b.northing) / 2,
                            )
                          }
                          className={
                            tool === 'SELECT' && onUpdateProjectCroquiSettings
                              ? 'cursor-grab active:cursor-grabbing'
                              : undefined
                          }
                        >
                          {sp.status === 'IMPLANTAR' ? (
                            <rect
                              x={-54}
                              y={-10}
                              width={108}
                              height={20}
                              rx={4}
                              fill="rgba(255,255,255,0.96)"
                              stroke={col}
                              strokeWidth={1.2}
                            />
                          ) : (
                            <rect
                              x={-54}
                              y={-10}
                              width={108}
                              height={20}
                              rx={4}
                              fill="transparent"
                              stroke="none"
                            />
                          )}
                          <text
                            x={0}
                            y={3.5}
                            textAnchor="middle"
                            fontSize={10.5}
                            fontWeight="800"
                            fill={col}
                            stroke={sp.status === 'IMPLANTAR' ? 'none' : 'rgba(255,255,255,0.96)'}
                            strokeWidth={sp.status === 'IMPLANTAR' ? 0 : 3}
                            strokeLinejoin="round"
                            paintOrder="stroke"
                          >
                            {formatSpanCroquiLabel(sp)}
                          </text>
                        </g>
                      </g>
                    </g>
                  );
                })}

                {fences.map((fc) => {
                  const geom = computeFenceGeometryUtm(fc, pointMap);
                  if (!geom) return null;
                  const svgPts = geom.vertices.map((v) =>
                    proj.toSvg(v.easting, v.northing),
                  );
                  const segP1 = proj.toSvg(
                    geom.segmentStart.easting,
                    geom.segmentStart.northing,
                  );
                  const segP2 = proj.toSvg(
                    geom.segmentEnd.easting,
                    geom.segmentEnd.northing,
                  );
                  const segDx = segP2.x - segP1.x;
                  const segDy = segP2.y - segP1.y;
                  const segPx = Math.hypot(segDx, segDy);
                  const rawNx = segPx > 1 ? -segDy / segPx : 0;
                  const rawNy = segPx > 1 ? segDx / segPx : -1;
                  const upNx = rawNy <= 0 ? rawNx : -rawNx;
                  const upNy = rawNy <= 0 ? rawNy : -rawNy;
                  const defaultDx = segPx > 1 ? upNx * 13 : 0;
                  const defaultDy = segPx > 1 ? upNy * 13 : -13;
                  const rawAngle = (Math.atan2(segDy, segDx) * 180) / Math.PI;
                  const readableAngle =
                    rawAngle > 90 || rawAngle < -90 ? rawAngle + 180 : rawAngle;
                  const fenceLblPos = resolveLabelPosition(
                    geom.anchorEasting,
                    geom.anchorNorthing,
                    defaultDx,
                    defaultDy,
                    `fence:${fc.id}`,
                  );
                  const fenceText = formatFenceTechnicalLabel(
                    fc,
                    geom.totalLengthM,
                  );
                  const boxW = Math.max(
                    54,
                    Math.min(220, fenceText.length * 5.2 + 14),
                  );
                  const boxH = 14.5;
                  return (
                    <g key={`m-fc-${fc.id}`}>
                      {svgPts.slice(0, -1).map((p1, segIdx) => {
                        const p2 = svgPts[segIdx + 1];
                        return (
                          <FenceSegmentSvg
                            key={`m-fc-${fc.id}-${segIdx}`}
                            x1={p1.x}
                            y1={p1.y}
                            x2={p2.x}
                            y2={p2.y}
                            fenceType={fc.fenceType}
                            wireCount={fc.wireCount}
                            status={fc.status}
                            labelBoxBg="rgba(255,255,255,0.94)"
                            showLabel={false}
                          />
                        );
                      })}
                      <g
                        transform={`translate(${fenceLblPos.x},${fenceLblPos.y}) rotate(${readableAngle}) scale(${infoBlockScale})`}
                      >
                        <rect
                          x={-boxW / 2}
                          y={-boxH / 2}
                          width={boxW}
                          height={boxH}
                          rx={3.5}
                          fill="#FFFFFF"
                          stroke="#1E3A8A"
                          strokeWidth={0.95}
                        />
                        <text
                          x={0}
                          y={2.7}
                          textAnchor="middle"
                          fontSize={7.8}
                          fontWeight="800"
                          fill="#1E3A8A"
                        >
                          {fenceText}
                        </text>
                      </g>
                    </g>
                  );
                })}

                {points.map((pt) => {
                  const { x, y } = proj.toSvg(pt.easting, pt.northing);
                  const meta = poleRenderMetaMap.get(pt.id);
                  const symKind = meta?.symKind ?? resolvePoleSymbolKind(pt.status, pt.poleType);
                  const col = meta?.color ?? resolvePoleSymbolColor(symKind, pt.status);
                  const layout = labelLayouts.poleLayouts.get(pt.id);
                  const poleLbl = resolveLabelPosition(
                    pt.easting,
                    pt.northing,
                    layout?.dx ?? 13,
                    layout?.dy ?? -12,
                    `pole:${pt.id}`,
                  );
                  const lx = poleLbl.dx;
                  const ly = poleLbl.dy;
                  const curbTag = meta?.curbTag;
                  const curbLbl = curbTag
                    ? resolveLabelPosition(pt.easting, pt.northing, 14, 22, `curb:${pt.id}`)
                    : null;
                  const ipSwap = meta?.ipSwap ?? null;
                  const lumInfo = meta?.lumInfo;
                  const lumLbl = lumInfo
                    ? resolveLabelPosition(pt.easting, pt.northing, -32, -24, `ip:${pt.id}`)
                    : null;
                  return (
                    <g key={`m-pt-${pt.id}`} transform={`translate(${x},${y})`}>
                      <g transform={effectiveSymbolScale !== 1 ? `scale(${effectiveSymbolScale})` : undefined}>
                        <CroquiSymbol
                          kind={symKind}
                          status={pt.status}
                          poleType={pt.poleType}
                          isConcreted={pt.isConcreted}
                          ipSupportType={pt.ipSupportType}
                          rotationDeg={
                            pt.rotationDeg ??
                            pt.blockRotationDeg ??
                            (pt.poleType === 'DUPLO_T'
                              ? poleSpanAnglesMap.get(pt.id)?.angles[0] ?? 0
                              : 0)
                          }
                        />
                        {pt.poleType !== 'PONTO_TOPOGRAFICO' && (
                          <CompositePoleAttachments
                            pt={pt}
                            color={col}
                            spanAnglesDeg={poleSpanAnglesMap.get(pt.id)?.angles}
                            deadEndAnglesDeg={poleSpanAnglesMap.get(pt.id)?.deadEndAngles}
                            btSectionSpanAngleDeg={poleSpanAnglesMap.get(pt.id)?.btAngle}
                          />
                        )}
                      </g>
                      {pt.poleType === 'PONTO_TOPOGRAFICO' ? (
                        <text
                          x={8}
                          y={3}
                          fontSize={8}
                          fontWeight="700"
                          fill="#334155"
                          stroke="rgba(255,255,255,0.96)"
                          strokeWidth={2.6}
                          strokeLinejoin="round"
                          paintOrder="stroke"
                        >
                          {pt.notes?.trim()
                            ? `${pt.code} • ${pt.notes.trim().slice(0, 24)}`
                            : pt.code}
                        </text>
                      ) : (
                      <>
                      <g data-drag-target={`label-pole:${pt.id}`}>
                        <line
                          x1={0}
                          y1={0}
                          x2={lx + 10 * infoBlockScale}
                          y2={ly + 8 * infoBlockScale}
                          stroke={col}
                          strokeWidth={0.9}
                          strokeDasharray="2.2 1.8"
                          opacity={poleLbl.hasCustomOffset ? 0.92 : 0.7}
                          pointerEvents="none"
                        />
                        {(() => {
                          const mPoleLines = meta?.blockLines ?? buildCroquiPoleBlockLines(pt);
                          const mBoxW = meta?.boxW ?? 76;
                          const mBoxH = meta?.boxH ?? 5.5 + mPoleLines.length * 8.8;
                          const mPoleStyle = getLabelStyle(`pole:${pt.id}`);
                          const mPoleAlign: CroquiTextAlign = mPoleStyle.align ?? 'left';
                          const mPoleRot = mPoleStyle.rotation ?? 0;
                          const mTextX =
                            mPoleAlign === 'center'
                              ? mBoxW / 2
                              : mPoleAlign === 'right'
                                ? mBoxW - 4
                                : 4;
                          const mTextAnc =
                            mPoleAlign === 'center'
                              ? 'middle'
                              : mPoleAlign === 'right'
                                ? 'end'
                                : 'start';
                          return (
                        <g
                          data-label-rot-key={`pole:${pt.id}`}
                          data-rot-prefix={`translate(${lx},${ly}) scale(${infoBlockScale})`}
                          data-rot-pivot={`${mBoxW / 2}, ${mBoxH / 2}`}
                          transform={`translate(${lx},${ly}) scale(${infoBlockScale}) rotate(${mPoleRot}, ${mBoxW / 2}, ${mBoxH / 2})`}
                          onPointerDown={(ev) =>
                            startLabelDrag(
                              ev,
                              `pole:${pt.id}`,
                              layout?.dx ?? 13,
                              layout?.dy ?? -12,
                              pt.easting,
                              pt.northing,
                            )
                          }
                          className={
                            tool === 'SELECT' && onUpdateProjectCroquiSettings
                              ? 'cursor-grab active:cursor-grabbing'
                              : undefined
                          }
                        >
                          <rect
                            x={0}
                            y={0}
                            width={mBoxW}
                            height={mBoxH}
                            rx={3}
                            fill="rgba(255,255,255,0.96)"
                            stroke={col}
                            strokeWidth={1.0}
                          />
                          {mPoleLines.map((ln, li) => (
                            <text
                              key={`mpl-${li}`}
                              x={mTextX}
                              y={10 + li * 8.8}
                              textAnchor={mTextAnc}
                              fontSize={
                                ln.role === 'TITLE'
                                  ? 8.8
                                  : ln.role === 'SUBTITLE'
                                    ? 7.6
                                    : 7.2
                              }
                              fontWeight={ln.role === 'NOTE' ? '600' : '800'}
                              fill={
                                ln.role === 'TITLE' || ln.role === 'IMPLANTAR_STRUCT'
                                  ? col
                                  : ln.role === 'SUBTITLE'
                                    ? '#0F172A'
                                    : ln.role === 'DISPLACE'
                                      ? CAD_COLORS.ORANGE
                                      : ln.role === 'REMOVAL'
                                        ? CAD_COLORS.GREEN
                                        : '#334155'
                              }
                            >
                              {ln.text}
                            </text>
                          ))}
                        </g>
                          );
                        })()}
                      </g>
                      {(() => {
                        if (!ipSwap) return null;
                        const mSwapLbl = resolveLabelPosition(pt.easting, pt.northing, -32, -28, `ip:${pt.id}`);
                        const mSwapW = meta?.ipSwapW ?? 110;
                        const mSwapH = 24;
                        const mIpRot = getLabelStyle(`ip:${pt.id}`).rotation ?? 0;
                        return (
                          <g data-drag-target={`label-ip:${pt.id}`}>
                            <line
                              x1={0}
                              y1={0}
                              x2={mSwapLbl.dx + (mSwapW * infoBlockScale) / 2}
                              y2={mSwapLbl.dy + (mSwapH * infoBlockScale) / 2}
                              stroke={CAD_COLORS.RED}
                              strokeWidth={0.85}
                              strokeDasharray="2.2 1.8"
                              pointerEvents="none"
                            />
                            <g
                              data-label-rot-key={`ip:${pt.id}`}
                              data-rot-prefix={`translate(${mSwapLbl.dx},${mSwapLbl.dy}) scale(${infoBlockScale})`}
                              data-rot-pivot={`${mSwapW / 2}, ${mSwapH / 2}`}
                              transform={`translate(${mSwapLbl.dx},${mSwapLbl.dy}) scale(${infoBlockScale}) rotate(${mIpRot}, ${mSwapW / 2}, ${mSwapH / 2})`}
                              onPointerDown={(ev) =>
                                startLabelDrag(ev, `ip:${pt.id}`, -32, -28, pt.easting, pt.northing)
                              }
                              className={
                                tool === 'SELECT' && onUpdateProjectCroquiSettings
                                  ? 'cursor-grab active:cursor-grabbing'
                                  : undefined
                              }
                            >
                              <rect
                                x={0}
                                y={0}
                                width={mSwapW}
                                height={mSwapH}
                                rx={3}
                                fill="#FFFFFF"
                                stroke="#64748B"
                                strokeWidth={0.9}
                              />
                              <rect x={0} y={0} width={3.5} height={mSwapH / 2} rx={1.5} fill={CAD_COLORS.GREEN} />
                              <rect x={0} y={mSwapH / 2} width={3.5} height={mSwapH / 2} rx={1.5} fill={CAD_COLORS.RED} />
                              <text x={7} y={9.5} fontSize={7.3} fontWeight="900" fill={CAD_COLORS.GREEN}>
                                {ipSwap.retirarText}
                              </text>
                              <text x={7} y={19.5} fontSize={7.3} fontWeight="900" fill={CAD_COLORS.RED}>
                                {ipSwap.instalarText}
                              </text>
                            </g>
                          </g>
                        );
                      })()}
                      {!ipSwap && lumInfo && lumLbl && (() => {
                        const isNewIp = lumInfo.status === 'IMPLANTAR';
                        const mLumCol = isNewIp
                          ? CAD_COLORS.RED
                          : lumInfo.status === 'EXISTENTE'
                            ? '#2563EB'
                            : resolveCadStatusColor(lumInfo.status);
                        const mPillW = meta?.lumPillW ?? Math.max(48, Math.min(150, lumInfo.text.length * 5.0 + 10));
                        const mIpStyle = getLabelStyle(`ip:${pt.id}`);
                        const mIpRot = mIpStyle.rotation ?? 0;
                        return (
                          <g data-drag-target={`label-ip:${pt.id}`}>
                            {isNewIp && (
                              <line
                                x1={0}
                                y1={0}
                                x2={lumLbl.dx + (mPillW * infoBlockScale) / 2}
                                y2={lumLbl.dy + 7.5 * infoBlockScale}
                                stroke={mLumCol}
                                strokeWidth={0.85}
                                strokeDasharray="2.2 1.8"
                                pointerEvents="none"
                              />
                            )}
                            <g
                              data-label-rot-key={`ip:${pt.id}`}
                              data-rot-prefix={`translate(${lumLbl.dx},${lumLbl.dy}) scale(${infoBlockScale})`}
                              data-rot-pivot={`${mPillW / 2}, 7.5`}
                              transform={`translate(${lumLbl.dx},${lumLbl.dy}) scale(${infoBlockScale}) rotate(${mIpRot}, ${mPillW / 2}, 7.5)`}
                              onPointerDown={(ev) =>
                                startLabelDrag(ev, `ip:${pt.id}`, -32, -24, pt.easting, pt.northing)
                              }
                              className={
                                tool === 'SELECT' && onUpdateProjectCroquiSettings
                                  ? 'cursor-grab active:cursor-grabbing'
                                  : undefined
                              }
                            >
                              <rect
                                x={0}
                                y={0}
                                width={mPillW}
                                height={15}
                                rx={3}
                                fill={isNewIp ? '#FFFFFF' : 'transparent'}
                                stroke={isNewIp ? mLumCol : 'none'}
                                strokeWidth={isNewIp ? 1.0 : 0}
                              />
                              <text
                                x={mPillW / 2}
                                y={10.5}
                                textAnchor="middle"
                                fontSize={isNewIp ? 7.8 : 7.4}
                                fontWeight={isNewIp ? '900' : '800'}
                                fill={mLumCol}
                                stroke={isNewIp ? 'none' : 'rgba(255,255,255,0.96)'}
                                strokeWidth={isNewIp ? 0 : 2.6}
                                strokeLinejoin="round"
                                paintOrder="stroke"
                              >
                                {lumInfo.text}
                              </text>
                            </g>
                          </g>
                        );
                      })()}
                      {curbTag && curbLbl && (() => {
                        const mTagW = Math.max(118, Math.min(240, curbTag.text.length * 6.2 + 16));
                        const mTagCol = curbTag.isAlert ? '#DC2626' : '#0284C7';
                        return (
                          <g data-drag-target={`label-curb:${pt.id}`}>
                            <line
                              x1={0}
                              y1={0}
                              x2={curbLbl.dx + 12 * infoBlockScale}
                              y2={curbLbl.dy + 10 * infoBlockScale}
                              stroke={mTagCol}
                              strokeWidth={1}
                              strokeDasharray="2.5 2"
                              pointerEvents="none"
                            />
                            <g
                              transform={`translate(${curbLbl.dx},${curbLbl.dy}) scale(${infoBlockScale})`}
                              onPointerDown={(ev) =>
                                startLabelDrag(ev, `curb:${pt.id}`, 14, 22, pt.easting, pt.northing)
                              }
                              className={
                                tool === 'SELECT' && onUpdateProjectCroquiSettings
                                  ? 'cursor-grab active:cursor-grabbing'
                                  : undefined
                              }
                            >
                              <rect
                                x={0}
                                y={0}
                                width={mTagW}
                                height={22}
                                rx={4}
                                fill="#FFFFFF"
                                stroke={mTagCol}
                                strokeWidth={1.2}
                              />
                              <text
                                x={6}
                                y={14.5}
                                fontSize={10}
                                fontWeight="800"
                                fill={mTagCol}
                              >
                                {curbTag.text}
                              </text>
                            </g>
                          </g>
                        );
                      })()}
                      </>
                      )}
                    </g>
                  );
                })}

                {showPrunings &&
                  prunings.map((pd) => {
                    const { x, y } = proj.toSvg(pd.easting, pd.northing);
                    const layout = labelLayouts.pruningLayouts.get(pd.id);
                    const defaultPdDx = layout?.dx ?? 14;
                    const defaultPdDy = layout?.dy ?? -14;
                    const pdLbl = resolveLabelPosition(
                      pd.easting,
                      pd.northing,
                      defaultPdDx,
                      defaultPdDy,
                      `pruning:${pd.id}`,
                    );
                    const shortSpecies = pd.species.split('(')[0].trim().slice(0, 14);
                    const actionLabel =
                      pd.pruningType === 'SUPRESSAO'
                        ? 'PODAR (Supressão)'
                        : pd.pruningType === 'PESADA'
                          ? 'PODAR (Pesada)'
                          : 'PODAR';
                    return (
                      <g key={`m-pd-${pd.id}`}>
                        <g transform={`translate(${x},${y})`}>
                          <CroquiSymbol kind="ARVORE" />
                        </g>
                        <g data-drag-target={`label-pruning:${pd.id}`}>
                          <line
                            x1={x}
                            y1={y}
                            x2={x + pdLbl.dx + 12 * infoBlockScale}
                            y2={y + pdLbl.dy + 14 * infoBlockScale}
                            stroke={CAD_COLORS.GREEN}
                            strokeWidth={1}
                            strokeDasharray="2.5 2"
                            pointerEvents="none"
                          />
                          <g
                            transform={`translate(${x + pdLbl.dx},${y + pdLbl.dy}) scale(${infoBlockScale})`}
                            onPointerDown={(ev) =>
                              startLabelDrag(
                                ev,
                                `pruning:${pd.id}`,
                                defaultPdDx,
                                defaultPdDy,
                                pd.easting,
                                pd.northing,
                              )
                            }
                            className={
                              tool === 'SELECT' && onUpdateProjectCroquiSettings
                                ? 'cursor-grab active:cursor-grabbing'
                                : undefined
                            }
                          >
                            <rect
                              x={0}
                              y={0}
                              width={150}
                              height={32}
                              rx={4}
                              fill="#FFFFFF"
                              stroke={CAD_COLORS.GREEN}
                              strokeWidth={1.2}
                            />
                            <text x={5} y={13.5} fontSize={10.5} fontWeight="800" fill="#15803D">
                              {pd.code} | {shortSpecies}
                            </text>
                            <text x={5} y={26} fontSize={9.2} fontWeight="700" fill="#0F172A">
                              {actionLabel} • MT {pd.distanceMtM}m
                            </text>
                          </g>
                        </g>
                      </g>
                    );
                  })}

                {showClearances &&
                  layerVisibility.dimensions &&
                  clearanceFootprints.map(({ record, footprint }) => {
                    const clLbl = resolveLabelPosition(
                      footprint.labelAnchor.easting,
                      footprint.labelAnchor.northing,
                      0,
                      0,
                      `clearance:${record.id}`,
                    );
                    const strokeCol = footprint.unsafe ? '#DC2626' : '#D97706';
                    const boxW = Math.max(210, Math.min(290, footprint.summaryText.length * 6.8 + 28));
                    return (
                      <g key={`m-cl-${record.id}`} data-drag-target={`label-clearance:${record.id}`}>
                        {clLbl.hasCustomOffset && Math.hypot(clLbl.dx, clLbl.dy) > 4 && (
                          <line
                            x1={clLbl.baseX}
                            y1={clLbl.baseY}
                            x2={clLbl.x}
                            y2={clLbl.y}
                            stroke={strokeCol}
                            strokeWidth={1}
                            strokeDasharray="2.5 2"
                            pointerEvents="none"
                          />
                        )}
                        <g
                          transform={`translate(${clLbl.x.toFixed(1)}, ${clLbl.y.toFixed(1)}) scale(${infoBlockScale})`}
                          onPointerDown={(ev) =>
                            startLabelDrag(
                              ev,
                              `clearance:${record.id}`,
                              0,
                              0,
                              footprint.labelAnchor.easting,
                              footprint.labelAnchor.northing,
                            )
                          }
                          className={
                            tool === 'SELECT' && onUpdateProjectCroquiSettings
                              ? 'cursor-grab active:cursor-grabbing'
                              : undefined
                          }
                        >
                          <rect
                            x={-boxW / 2}
                            y={-12}
                            width={boxW}
                            height={24}
                            rx={4}
                            fill="#FFFFFF"
                            stroke={strokeCol}
                            strokeWidth={1.2}
                          />
                          <text
                            x={0}
                            y={3.5}
                            textAnchor="middle"
                            fontSize={10.2}
                            fontWeight="800"
                            fill={strokeCol}
                          >
                            {footprint.summaryText}
                          </text>
                        </g>
                      </g>
                    );
                  })}

                {cemigBlocks.map((blk) => {
                  const { x, y } = proj.toSvg(blk.easting, blk.northing);
                  return (
                    <g
                      key={`m-blk-${blk.id}`}
                      transform={`translate(${x},${y}) rotate(${blk.rotationDeg})`}
                    >
                      <CemigBlockSymbol
                        kind={blk.kind}
                        status={blk.status}
                        label={blk.label}
                        kva={blk.kva}
                        powerW={blk.powerW}
                        scale={blk.scale}
                        parentRotationDeg={blk.rotationDeg}
                      />
                    </g>
                  );
                })}

                {annotations
                  .filter((ann) => !(ann.type === 'DIMENSION' && !layerVisibility.dimensions))
                  .map((ann) => {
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
                        <g key={`m-ann-${ann.id}`}>
                          <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#B45309" strokeWidth={1.4} strokeDasharray="3 2" />
                          <text x={mx} y={my - 4} textAnchor="middle" fontSize={8.5} fontWeight="bold" fill="#B45309">
                            {ann.text}
                          </text>
                        </g>
                      );
                    }
                    const annLbl = resolveLabelPosition(ann.lat, ann.lng, 0, 0, `ann:${ann.id}`);
                    const annFont = Math.max(11, ann.fontSize ?? 11);
                    const annBoxW = Math.max(64, ann.text.length * (annFont * 0.62) + 16);
                    return (
                      <g key={`m-ann-${ann.id}`} data-drag-target={`label-ann:${ann.id}`}>
                        <g
                          transform={`translate(${annLbl.x},${annLbl.y}) scale(${infoBlockScale})`}
                          onPointerDown={(ev) =>
                            startLabelDrag(ev, `ann:${ann.id}`, 0, 0, ann.lat, ann.lng)
                          }
                          className={
                            tool === 'SELECT' && onUpdateProjectCroquiSettings
                              ? 'cursor-grab active:cursor-grabbing'
                              : undefined
                          }
                        >
                          <rect
                            x={-4}
                            y={-annFont - 2}
                            width={annBoxW}
                            height={annFont + 10}
                            rx={4}
                            fill="#FFFFFF"
                            stroke="#0F172A"
                            strokeWidth={1.2}
                          />
                          <text x={4} y={2} fontSize={annFont} fontWeight="800" fill="#0F172A">
                            {ann.text}
                          </text>
                        </g>
                      </g>
                    );
                  })}
                </g>
              </g>
              {isExportingBoard && (
                <CroquiMirrorTitleblockPanel
                  drawW={DRAW_W}
                  legendW={LEGEND_W}
                  boardH={H}
                  projectName={project.name}
                  pointsCount={points.length}
                  spansCount={spans.length}
                  vectorDrawingsCount={vectorDrawings.length}
                />
              )}
            </svg>
            </div>
            </div>
          </div>
        )}
      </div>

      {/* Quick Span Cable Editor Panel (MT / BT / Subterrâneo / Travessia) */}
      {editingSpan &&
        createPortal(
          <div
            data-havoc-modal="true"
            className="havoc-modal-backdrop"
          >
            <form
              onSubmit={handleSaveSpanEdit}
              className={`w-full max-w-lg rounded-2xl border p-4 space-y-3 text-xs ${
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
                    Cálculo UTM: {editingSpan.lengthM.toFixed(2)} m
                    {editingSpan.manualLengthM
                      ? ` • Campo: ${editingSpan.manualLengthM.toFixed(2)} m`
                      : ''}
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

              {/* Distância Medida em Campo + Usar Auto */}
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-amber-300">
                    Distância Medida em Campo / Trena (m)
                  </label>
                  <button
                    type="button"
                    onClick={() => setEditSpanManualLen('')}
                    className="px-2 py-0.5 rounded bg-slate-800 border border-slate-600 text-[10px] font-bold text-sky-300"
                  >
                    Usar Auto ({editingSpan.lengthM.toFixed(1)}m)
                  </button>
                </div>
                <input
                  type="number"
                  step="0.01"
                  value={editSpanManualLen}
                  onChange={(e) => setEditSpanManualLen(e.target.value)}
                  placeholder={`Automático UTM (${editingSpan.lengthM.toFixed(2)} m)`}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-2.5 py-1.5 font-mono"
                />
              </div>

              {/* Tipo de Instalação (Aéreo / Subterrâneo) + Corte de Pavimento */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold opacity-75">
                  Tipo de Instalação do Vão
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['AEREO', 'Rede Aérea'],
                      ['SUBTERRANEO', 'Rede Subterrânea'],
                    ] as const
                  ).map(([inst, lbl]) => (
                    <button
                      key={inst}
                      type="button"
                      onClick={() => setEditSpanInstallType(inst)}
                      className={`py-1.5 rounded-lg border text-[11px] font-black ${
                        editSpanInstallType === inst
                          ? inst === 'SUBTERRANEO'
                            ? 'bg-amber-500 text-slate-950 border-amber-300'
                            : 'bg-sky-500 text-slate-950 border-sky-300'
                          : 'border-slate-700 bg-slate-950/60'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                {editSpanInstallType === 'SUBTERRANEO' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 pt-1">
                    {(Object.keys(PAVEMENT_CUT_LABELS) as PavementCutType[]).map(
                      (cut) => (
                        <button
                          key={cut}
                          type="button"
                          onClick={() => setEditSpanPavementCut(cut)}
                          className={`px-1.5 py-1 rounded border text-[10px] font-bold ${
                            editSpanPavementCut === cut
                              ? 'bg-orange-500 text-slate-950 border-orange-300'
                              : 'border-slate-700 bg-slate-950/70'
                          }`}
                        >
                          {PAVEMENT_CUT_LABELS[cut]}
                        </button>
                      ),
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="text-[11px] font-bold opacity-75">
                  Padrão Rápido de Rede / Traçado CEMIG
                </label>
                <div className="mt-1 grid grid-cols-3 gap-1">
                  {(Object.keys(SPAN_PRESETS) as SpanTracePreset[]).map((presetKey) => (
                    <button
                      key={presetKey}
                      type="button"
                      onClick={() => applyEditSpanPreset(presetKey)}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold ${
                        editSpanStyle === presetKey
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'border-slate-700 bg-slate-950/60 opacity-85'
                      }`}
                    >
                      {SPAN_PRESETS[presetKey].label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold opacity-75">
                  Exibição do Rótulo do Vão
                </label>
                <div className="mt-1 grid grid-cols-3 gap-1">
                  {(
                    [
                      ['FULL', 'Metragem + Cabo'],
                      ['LENGTH_ONLY', 'Somente Metragem (30m)'],
                      ['VR', 'VR = XXm'],
                    ] as const
                  ).map(([mode, lbl]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setEditSpanLabelMode(mode)}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold ${
                        editSpanLabelMode === mode
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'border-slate-700 bg-slate-950/60 opacity-85'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-bold opacity-75">Situação CEMIG</label>
                  <div className="mt-1 grid grid-cols-3 gap-1">
                    {(
                      [
                        ['IMPLANTAR', 'Impl.'],
                        ['EXISTENTE', 'Exist.'],
                        ['RETIRAR', 'Ret.'],
                      ] as const
                    ).map(([st, lbl]) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setEditSpanStatus(st)}
                        className={`py-1.5 rounded-lg border text-[10px] font-bold ${
                          editSpanStatus === st
                            ? 'bg-amber-500 text-slate-950 border-amber-300'
                            : 'border-slate-700 bg-slate-950/60'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-bold opacity-75">Categoria da Rede</label>
                  <div className="mt-1 grid grid-cols-4 gap-1">
                    {(
                      [
                        ['BT', 'Só BT'],
                        ['MT', 'Só MT'],
                        ['MT_BT', 'MT+BT'],
                        ['IP', 'IP'],
                      ] as const
                    ).map(([nt, ntLbl]) => (
                      <button
                        key={nt}
                        type="button"
                        onClick={() => setEditSpanNet(nt)}
                        className={`py-1.5 rounded-lg border text-[10px] font-bold ${
                          editSpanNet === nt
                            ? 'bg-sky-500 text-slate-950 border-sky-300'
                            : 'border-slate-700 bg-slate-950/60'
                        }`}
                      >
                        {ntLbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Traçado Duplo MT/BT, Encabeçamento Independente & Cabo Maleável (Curvo) */}
              <div className="rounded-xl border border-cyan-500/35 bg-cyan-500/10 p-2.5 space-y-2">
                {editSpanNet === 'MT_BT' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-cyan-300">
                      Traçado Duplo (MT Tracejada + BT Contínua)
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditSpanInvertParallel((v) => !v)}
                      className={`px-2 py-1 rounded border text-[10px] font-black ${
                        editSpanInvertParallel
                          ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                          : 'border-cyan-500/50 text-cyan-200 bg-slate-950/60'
                      }`}
                    >
                      Inverter Lado MT ↔ BT {editSpanInvertParallel ? '(BT↑ / MT↓)' : '(MT↑ / BT↓)'}
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-bold opacity-75">Encabeçamento Origem</label>
                    <div className="mt-1 grid grid-cols-4 gap-1">
                      {(['NONE', 'MT', 'BT', 'BOTH'] as const).map((de) => (
                        <button
                          key={`des-${de}`}
                          type="button"
                          onClick={() => setEditSpanDeadEndStart(de)}
                          className={`py-1 rounded border text-[9px] font-bold ${
                            editSpanDeadEndStart === de
                              ? 'bg-amber-500 text-slate-950 border-amber-300'
                              : 'border-slate-700 bg-slate-950/60'
                          }`}
                        >
                          {de === 'NONE' ? 'Nenhuma' : de === 'MT' ? 'Só MT' : de === 'BT' ? 'Só BT' : 'Ambas'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold opacity-75">Encabeçamento Destino</label>
                    <div className="mt-1 grid grid-cols-4 gap-1">
                      {(['NONE', 'MT', 'BT', 'BOTH'] as const).map((de) => (
                        <button
                          key={`dee-${de}`}
                          type="button"
                          onClick={() => setEditSpanDeadEndEnd(de)}
                          className={`py-1 rounded border text-[9px] font-bold ${
                            editSpanDeadEndEnd === de
                              ? 'bg-amber-500 text-slate-950 border-amber-300'
                              : 'border-slate-700 bg-slate-950/60'
                          }`}
                        >
                          {de === 'NONE' ? 'Nenhuma' : de === 'MT' ? 'Só MT' : de === 'BT' ? 'Só BT' : 'Ambas'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const ep = resolveSpanEndpoints(editingSpan, pointMap);
                      if (!ep) return;
                      const mx = (ep.start.easting + ep.end.easting) / 2;
                      const my = (ep.start.northing + ep.end.northing) / 2;
                      const dx = ep.end.easting - ep.start.easting;
                      const dy = ep.end.northing - ep.start.northing;
                      const d = Math.max(1, Math.hypot(dx, dy));
                      const ctrl = editingSpan.curveControlUtm ?? {
                        easting: Number((mx + (-dy / d) * Math.min(6, d * 0.2)).toFixed(3)),
                        northing: Number((my + (dx / d) * Math.min(6, d * 0.2)).toFixed(3)),
                      };
                      await onUpdateSpan({ ...editingSpan, curveControlUtm: ctrl });
                      setActiveCurveSpanId(editingSpan.id);
                      setEditingSpan(null);
                      setSnapshotStatus('Arraste a alça ciano no croqui para ajustar a curva do cabo/duto.');
                      setTimeout(() => setSnapshotStatus(''), 3500);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-cyan-500 text-slate-950 font-black text-[10px]"
                  >
                    + Curvar Vão (Alça Bézier)
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ep = resolveSpanEndpoints(editingSpan, pointMap);
                      if (!ep) return;
                      const curVerts = [...(editingSpan.curveVerticesUtm ?? [])];
                      const chain = [
                        { easting: ep.start.easting, northing: ep.start.northing },
                        ...curVerts,
                        { easting: ep.end.easting, northing: ep.end.northing },
                      ];
                      let bestIdx = 0;
                      let bestLen = -1;
                      for (let i = 0; i < chain.length - 1; i++) {
                        const segLen = Math.hypot(
                          chain[i + 1].easting - chain[i].easting,
                          chain[i + 1].northing - chain[i].northing,
                        );
                        if (segLen > bestLen) {
                          bestLen = segLen;
                          bestIdx = i;
                        }
                      }
                      const pA = chain[bestIdx];
                      const pB = chain[bestIdx + 1];
                      const dx = pB.easting - pA.easting;
                      const dy = pB.northing - pA.northing;
                      const d = Math.max(1, Math.hypot(dx, dy));
                      const newVert = {
                        easting: Number(((pA.easting + pB.easting) / 2 + (-dy / d) * Math.min(4.5, d * 0.16)).toFixed(3)),
                        northing: Number(((pA.northing + pB.northing) / 2 + (dx / d) * Math.min(4.5, d * 0.16)).toFixed(3)),
                      };
                      const nextVerts = [
                        ...curVerts.slice(0, bestIdx),
                        newVert,
                        ...curVerts.slice(bestIdx),
                      ];
                      const updated = { ...editingSpan, curveVerticesUtm: nextVerts };
                      await onUpdateSpan(updated);
                      setActiveCurveSpanId(editingSpan.id);
                      setEditingSpan(null);
                      setSnapshotStatus(`Vértice adicionado (${nextVerts.length} vértice(s)). Arraste a alça âmbar no croqui.`);
                      setTimeout(() => setSnapshotStatus(''), 3500);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-300 font-black text-[10px]"
                  >
                    + Adicionar Vértice/Curva
                  </button>
                  {(editingSpan.curveControlUtm || (editingSpan.curveVerticesUtm?.length ?? 0) > 0) && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onUpdateSpan({
                          ...editingSpan,
                          curveControlUtm: undefined,
                          curveVerticesUtm: undefined,
                        });
                        setEditingSpan({
                          ...editingSpan,
                          curveControlUtm: undefined,
                          curveVerticesUtm: undefined,
                        });
                        if (activeCurveSpanId === editingSpan.id) setActiveCurveSpanId(null);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-slate-600 bg-slate-900 font-bold text-[10px]"
                    >
                      Retificar Curva
                    </button>
                  )}
                </div>
              </div>

              {editSpanNet !== 'BT' && editSpanNet !== 'IP' && (
                <HybridComboInput
                  label="Cabo MT (Média Tensão)"
                  value={
                    isCableToBeDefined(editSpanMt)
                      ? CABLE_TBD_OPTION_LABEL
                      : editSpanMt
                  }
                  onChange={(v) =>
                    setEditSpanMt(isCableToBeDefined(v) ? CABLE_TBD_VALUE : v)
                  }
                  options={[
                    {
                      value: CABLE_TBD_VALUE,
                      label: CABLE_TBD_OPTION_LABEL,
                      description: 'Exibe "A definir" nos relatórios e croqui',
                    },
                    ...CEMIG_MT_CABLE_PRESETS,
                  ]}
                  placeholder="Digite ou escolha cabo MT..."
                />
              )}

              {editSpanNet !== 'MT' && (
                <div className="space-y-1.5">
                  {editSpanInstallType !== 'SUBTERRANEO' && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase text-slate-400">
                        Topologia BT:
                      </span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditSpanBtTopology('MULTIPLEXADA');
                            if (!CEMIG_BT_MULTIPLEXED_CABLES.includes(editSpanBt as (typeof CEMIG_BT_MULTIPLEXED_CABLES)[number])) {
                              setEditSpanBt(CEMIG_BT_MULTIPLEXED_CABLES[0]);
                            }
                          }}
                          className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                            editSpanBtTopology === 'MULTIPLEXADA'
                              ? 'bg-sky-500 text-slate-950 border-sky-300'
                              : 'border-slate-700 bg-slate-950/60 text-slate-300'
                          }`}
                        >
                          Multiplexada
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditSpanBtTopology('CONVENCIONAL');
                            if (!CEMIG_BT_CONVENTIONAL_CABLES.includes(editSpanBt as (typeof CEMIG_BT_CONVENTIONAL_CABLES)[number])) {
                              setEditSpanBt(CEMIG_BT_CONVENTIONAL_CABLES[0]);
                            }
                          }}
                          className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                            editSpanBtTopology === 'CONVENCIONAL'
                              ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                              : 'border-slate-700 bg-slate-950/60 text-slate-300'
                          }`}
                        >
                          Convencional (Roldana)
                        </button>
                      </div>
                    </div>
                  )}
                  <HybridComboInput
                    label={
                      editSpanInstallType === 'SUBTERRANEO'
                        ? 'Cabo Subterrâneo (XLPE / EPR)'
                        : editSpanBtTopology === 'CONVENCIONAL'
                          ? 'Cabo BT Convencional (Roldana / CA / Nu)'
                          : 'Cabo BT (Baixa Tensão)'
                    }
                    value={
                      isCableToBeDefined(editSpanBt)
                        ? CABLE_TBD_OPTION_LABEL
                        : editSpanBt
                    }
                    onChange={(v) =>
                      setEditSpanBt(isCableToBeDefined(v) ? CABLE_TBD_VALUE : v)
                    }
                    options={[
                      {
                        value: CABLE_TBD_VALUE,
                        label: CABLE_TBD_OPTION_LABEL,
                        description: 'Exibe "A definir" nos relatórios e croqui',
                      },
                      ...(editSpanInstallType === 'SUBTERRANEO'
                        ? [...CEMIG_SUBTERRANEAN_CABLES]
                        : editSpanBtTopology === 'CONVENCIONAL'
                          ? [...CEMIG_BT_CONVENTIONAL_CABLES, ...CEMIG_BT_MULTIPLEXED_CABLES]
                          : [...CEMIG_BT_CABLE_PRESETS]),
                    ]}
                    placeholder="Digite ou escolha cabo..."
                  />
                </div>
              )}

              {/* Travessia e Interferência Vegetal */}
              <div className="rounded-xl border border-slate-700/80 bg-slate-950/40 p-2.5 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <HybridComboInput
                    label="Travessia / Cruzamento"
                    value={editSpanCrossing}
                    onChange={setEditSpanCrossing}
                    options={CROSSING_TYPES.map((c) => ({
                      value: c.id,
                      label: `${c.label} (Mín: ${c.minHeightM.toFixed(1)}m)`,
                    }))}
                    placeholder="Selecione se houver travessia..."
                  />
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-400">
                      Altura Cabo Mais Baixo (m)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={editSpanLowestHeight}
                      onChange={(e) => setEditSpanLowestHeight(e.target.value)}
                      placeholder="Ex: 5.8"
                      className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-400">
                      Altura do Neutro (m)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={editSpanNeutralHeight}
                      onChange={(e) => setEditSpanNeutralHeight(e.target.value)}
                      placeholder="Ex: 6.5"
                      className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs"
                    />
                  </div>
                </div>
                {(() => {
                  const foundCross = CROSSING_TYPES.find(
                    (c) => c.id === editSpanCrossing,
                  );
                  const lowH = Number(editSpanLowestHeight);
                  if (
                    foundCross &&
                    editSpanLowestHeight.trim() &&
                    Number.isFinite(lowH) &&
                    lowH < foundCross.minHeightM
                  ) {
                    return (
                      <div className="rounded-lg border border-rose-500/70 bg-rose-500/20 px-2.5 py-1.5 text-[11px] font-bold text-rose-200 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                        Alerta CEMIG: Altura informada ({lowH.toFixed(2)}m) abaixo da mínima exigida ({foundCross.minHeightM.toFixed(2)}m) para {foundCross.label}!
                      </div>
                    );
                  }
                  return null;
                })()}
                <div>
                  <div className="text-[10px] font-bold uppercase text-emerald-300 mb-1">
                    Interferência Arbórea / Poda no Vão
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['SEM_INTERFERENCIA', 'Sem Poda'],
                        ['PODA_LEVE', 'Poda Leve'],
                        ['PODA_PESADA_SUPRESSAO', 'Pesada / Supressão'],
                      ] as const
                    ).map(([veg, lbl]) => (
                      <button
                        key={veg}
                        type="button"
                        onClick={() => setEditSpanVegInterference(veg)}
                        className={`px-1.5 py-1.5 rounded-lg border text-[10px] font-bold ${
                          editSpanVegInterference === veg
                            ? veg === 'SEM_INTERFERENCIA'
                              ? 'bg-slate-600 text-white border-slate-400'
                              : veg === 'PODA_LEVE'
                                ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                                : 'bg-orange-500 text-slate-950 border-orange-300'
                            : 'border-slate-700 bg-slate-950/60 opacity-80'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <BuildingClearanceFormSection
                value={editSpanBuildingClearance}
                onChange={setEditSpanBuildingClearance}
                poleCode={pointMap.get(editingSpan.fromPointId)?.code || 'PT'}
                poleHeightM={pointMap.get(editingSpan.fromPointId)?.poleHeightM ?? 11}
              />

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
          </div>,
          document.body,
        )}

      {/* Quantitative Summary Modal */}
      {showQuantitativeModal &&
        createPortal(
          <div
            data-havoc-modal="true"
            className="havoc-modal-backdrop"
            onClick={() => setShowQuantitativeModal(false)}
          >
            <div
              className="w-full max-w-lg max-h-[88vh] overflow-y-auto havoc-scroll bg-slate-900 border border-cyan-500/50 rounded-2xl p-4 space-y-3 text-xs text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-700 pb-2">
                <h3 className="font-black text-sm text-cyan-300 flex items-center gap-1.5">
                  <ClipboardList className="w-4 h-4" />
                  Resumo Quantitativo do Serviço
                </h3>
                <button
                  type="button"
                  onClick={() => setShowQuantitativeModal(false)}
                  className="px-2 py-1 rounded border border-slate-700"
                >
                  Fechar
                </button>
              </div>
              {(() => {
                const q = buildQuantitativeSummary({
                  project,
                  points,
                  spans,
                  fences,
                  annotations,
                  prunings,
                  serviceDrops: [],
                  photos: [],
                  clearances,
                });
                const trafosTotal = q.transformersByKva.reduce(
                  (acc, t) => acc + t.count,
                  0,
                );
                return (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div className="rounded-xl bg-slate-950 border border-slate-800 p-2">
                        <div className="text-[10px] text-slate-400">Total Postes / Pontos</div>
                        <div className="font-black text-base text-amber-300">{q.totalPoles}</div>
                      </div>
                      <div className="rounded-xl bg-slate-950 border border-slate-800 p-2">
                        <div className="text-[10px] text-slate-400">Extensão Aérea</div>
                        <div className="font-black text-base text-sky-300">
                          {q.totalAerialM.toFixed(1)} m
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-950 border border-slate-800 p-2">
                        <div className="text-[10px] text-slate-400">Extensão Subterrânea</div>
                        <div className="font-black text-base text-orange-300">
                          {q.totalSubterraneanM.toFixed(1)} m
                        </div>
                      </div>
                    </div>
                    <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5 space-y-1">
                      <div className="font-bold text-slate-300">Por Tipo / Porte de Poste</div>
                      {q.polesByTypeAndHeight.map((item) => (
                        <div key={`${item.label}-${item.status}`} className="flex justify-between text-[11px]">
                          <span>{item.label} ({item.status})</span>
                          <b className="text-amber-300">{item.count} un</b>
                        </div>
                      ))}
                    </div>
                    <div className="rounded-xl bg-slate-950 border border-slate-800 p-2.5 space-y-1">
                      <div className="font-bold text-slate-300">Resumo Adicional</div>
                      <div className="flex justify-between">
                        <span>Luminárias IP</span>
                        <b>{q.ipLuminairesTotal} un</b>
                      </div>
                      <div className="flex justify-between">
                        <span>Transformadores</span>
                        <b>{trafosTotal} un</b>
                      </div>
                      <div className="flex justify-between">
                        <span>Podas Cadastradas</span>
                        <b>{q.totalPruningsCount} un</b>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>,
          document.body,
        )}

      {/* Quick Fence Editor Modal */}
      {editingFence && (
        <div
          data-havoc-modal="true"
          className="havoc-modal-backdrop"
        >
          <div
            className={`w-full max-w-sm rounded-2xl border p-4 shadow-none space-y-3 text-xs ${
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

      {/* Dedicated High-Res A4 (300 DPI) Croqui Export Modal */}
      {a4ModalOpen && (
        <div
          data-havoc-modal="true"
          className="havoc-modal-backdrop"
        >
          <div
            className={`w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border p-4 shadow-none space-y-3 text-xs ${
              sunlightMode
                ? 'bg-white border-slate-300 text-slate-900'
                : 'bg-slate-900 border-slate-700 text-slate-100'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-700/60 pb-2">
              <h3 className="font-black text-sm text-amber-400 flex items-center gap-1.5">
                <Printer className="w-4 h-4" />
                Exportar Pranchas — {exportMode === 'AUTO_SCALE' ? `${paginationPlan.format} (${paginationPlan.scaleLabel})` : `${a4Format} (Manual)`} • 300 DPI
              </h3>
              <button
                type="button"
                onClick={() => setA4ModalOpen(false)}
                className="px-2 py-1 rounded-lg border border-slate-700"
              >
                Fechar
              </button>
            </div>

            {/* Seletor de Modo: Escala Real Automática vs Manual */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950/60 p-1 border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setExportMode('AUTO_SCALE');
                  onUpdateProjectCroquiSettings?.({ exportMode: 'AUTO_SCALE' });
                }}
                className={`py-1.5 rounded-lg font-black transition ${
                  exportMode === 'AUTO_SCALE'
                    ? 'bg-amber-500 text-slate-950'
                    : 'opacity-70 hover:opacity-100'
                }`}
              >
                Automático (Escala Real)
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportMode('MANUAL');
                  onUpdateProjectCroquiSettings?.({ exportMode: 'MANUAL' });
                }}
                className={`py-1.5 rounded-lg font-black transition ${
                  exportMode === 'MANUAL'
                    ? 'bg-amber-500 text-slate-950'
                    : 'opacity-70 hover:opacity-100'
                }`}
              >
                Manual (Zoom Atual)
              </button>
            </div>

            {exportMode === 'AUTO_SCALE' ? (
              <div className="space-y-3">
                {/* Escala de Engenharia */}
                <div>
                  <label className="text-[11px] font-bold opacity-75">
                    Escala Real de Projeto (Padrão CEMIG ND-2.1 / ND-2.2 / ND-2.7 / ND-2.9 / ND-3.1 / ND-3.2 / ND-5.1 / ND-5.2)
                  </label>
                  <div className="mt-1 grid grid-cols-3 gap-1.5">
                    {([
                      [500, '1:500', 'Urbano curto'],
                      [1000, '1:1.000', 'Padrão ND-3.1'],
                      [2000, '1:2.000', 'Rural extenso'],
                    ] as const).map(([denom, lbl, hint]) => (
                      <button
                        key={denom}
                        type="button"
                        onClick={() => {
                          setRealScaleDenom(denom);
                          setSelectedSheetIdx(0);
                          onUpdateProjectCroquiSettings?.({ exportScaleDenom: denom });
                        }}
                        className={`rounded-xl border px-2 py-1.5 text-left transition ${
                          realScaleDenom === denom
                            ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                            : 'border-slate-700 bg-slate-950/50 opacity-80'
                        }`}
                      >
                        <div className="font-black text-xs">{lbl}</div>
                        <div className="text-[10px] opacity-75">{hint}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Regra de Formato & Margens */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold opacity-75">
                      Seleção da Folha
                    </label>
                    <select
                      value={autoFormatRule}
                      onChange={(e) => {
                        const val = e.target.value as AutoSheetFormatRule;
                        setAutoFormatRule(val);
                        setSelectedSheetIdx(0);
                        onUpdateProjectCroquiSettings?.({ exportFormatRule: val });
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-2 font-bold"
                    >
                      <option value="AUTO">Automático (A4 • 1:1.000)</option>
                      <option value="A4">Articular em A4 (297×210)</option>
                      <option value="A3">Articular em A3 (420×297)</option>
                      <option value="A2">Articular em A2 (594×420)</option>
                      <option value="A1">Articular em A1 (841×594)</option>
                      <option value="A0">Articular em A0 (1189×841)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold opacity-75">Margens Técnicas</label>
                    <select
                      value={a4MarginMm}
                      onChange={(e) => setA4MarginMm(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-2 font-mono"
                    >
                      <option value={8}>8 mm (Compacta)</option>
                      <option value={10}>10 mm (Padrão ABNT)</option>
                      <option value={15}>15 mm (Encadernação)</option>
                    </select>
                  </div>
                </div>

                {autoFormatRule !== 'AUTO' && (
                  <div>
                    <label className="text-[11px] font-bold opacity-75">Orientação Forçada</label>
                    <select
                      value={a4Orientation}
                      onChange={(e) => {
                        setA4Orientation(e.target.value as 'LANDSCAPE' | 'PORTRAIT');
                        setSelectedSheetIdx(0);
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                    >
                      <option value="LANDSCAPE">Paisagem</option>
                      <option value="PORTRAIT">Retrato</option>
                    </select>
                  </div>
                )}

                {/* Resumo da Paginação Calculada */}
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 space-y-1 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-black text-emerald-300">
                    <span>
                      {paginationPlan.format} ({paginationPlan.orientation === 'LANDSCAPE' ? 'Paisagem' : 'Retrato'}) • Escala {paginationPlan.scaleLabel}
                    </span>
                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono">
                      {paginationPlan.sheets.length} {paginationPlan.sheets.length === 1 ? 'FOLHA (01/01)' : `FOLHAS (01/${String(paginationPlan.sheets.length).padStart(2, '0')})`}
                    </span>
                  </div>
                  <div className="opacity-85">
                    Extensão UTM: {paginationPlan.projectBounds.deltaE.toFixed(1)}m × {paginationPlan.projectBounds.deltaN.toFixed(1)}m • Sobreposição técnica: {paginationPlan.overlapPct}%
                    {paginationPlan.sheets[0] && (
                      <span>
                        {' '}• Cobertura/folha: {paginationPlan.sheets[0].groundW_m.toFixed(0)}m × {paginationPlan.sheets[0].groundH_m.toFixed(0)}m
                      </span>
                    )}
                  </div>
                </div>

                {/* Mini-Mapa de Articulação (Índice de Folhas) */}
                {(() => {
                  const sheets = paginationPlan.sheets;
                  const safeIdx = Math.max(0, Math.min(sheets.length - 1, selectedSheetIdx));
                  const activeSheet = sheets[safeIdx];
                  let mMinE = paginationPlan.projectBounds.minE;
                  let mMaxE = paginationPlan.projectBounds.maxE;
                  let mMinN = paginationPlan.projectBounds.minN;
                  let mMaxN = paginationPlan.projectBounds.maxN;
                  for (const sh of sheets) {
                    if (sh.minE < mMinE) mMinE = sh.minE;
                    if (sh.maxE > mMaxE) mMaxE = sh.maxE;
                    if (sh.minN < mMinN) mMinN = sh.minN;
                    if (sh.maxN > mMaxN) mMaxN = sh.maxN;
                  }
                  const spanE = Math.max(20, mMaxE - mMinE);
                  const spanN = Math.max(20, mMaxN - mMinN);
                  const mmW = 380;
                  const mmH = 128;
                  const mmPad = 10;
                  const mmScale = Math.min((mmW - mmPad * 2) / spanE, (mmH - mmPad * 2) / spanN);
                  const ox = (mmW - spanE * mmScale) / 2;
                  const oy = (mmH - spanN * mmScale) / 2;
                  const toMm = (e: number, n: number) => ({
                    x: ox + (e - mMinE) * mmScale,
                    y: mmH - oy - (n - mMinN) * mmScale,
                  });

                  return (
                    <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-2 space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] font-bold opacity-80">
                        <span className="uppercase tracking-wide text-purple-300">
                          Mini-Mapa de Articulação (Índice de Folhas)
                        </span>
                        {activeSheet && (
                          <span className="font-mono text-amber-300">
                            FOLHA {activeSheet.sheetCode}
                          </span>
                        )}
                      </div>
                      <svg
                        viewBox={`0 0 ${mmW} ${mmH}`}
                        className="w-full h-28 rounded-lg bg-slate-900 border border-slate-800"
                      >
                        {spans
              .filter((sp) => {
                const ep = resolveSpanEndpoints(sp, pointMap);
                if (!ep) return false;
                return isSegmentInBounds(
                  ep.start.easting,
                  ep.start.northing,
                  ep.end.easting,
                  ep.end.northing,
                  proj.culledBounds,
                );
              })
              .map((sp) => {
                          const ep = resolveSpanEndpoints(sp, pointMap);
                          if (!ep) return null;
                          const p1 = toMm(ep.start.easting, ep.start.northing);
                          const p2 = toMm(ep.end.easting, ep.end.northing);
                          return (
                            <line
                              key={`mm-sp-${sp.id}`}
                              x1={p1.x}
                              y1={p1.y}
                              x2={p2.x}
                              y2={p2.y}
                              stroke="#38BDF8"
                              strokeWidth={1.2}
                              opacity={0.75}
                            />
                          );
                        })}
                        {points.map((pt) => {
                          const p = toMm(pt.easting, pt.northing);
                          return (
                            <circle
                              key={`mm-pt-${pt.id}`}
                              cx={p.x}
                              cy={p.y}
                              r={2.2}
                              fill={pt.status === 'IMPLANTAR' ? '#EF4444' : pt.status === 'RETIRAR' ? '#22C55E' : '#3B82F6'}
                            />
                          );
                        })}
                        {sheets.map((sh, idx) => {
                          const tl = toMm(sh.minE, sh.maxN);
                          const br = toMm(sh.maxE, sh.minN);
                          const rw = Math.max(8, br.x - tl.x);
                          const rh = Math.max(8, br.y - tl.y);
                          const isSel = idx === safeIdx;
                          return (
                            <g
                              key={`mm-sh-${sh.index}`}
                              onClick={() => setSelectedSheetIdx(idx)}
                              className="cursor-pointer"
                            >
                              <rect
                                x={tl.x}
                                y={tl.y}
                                width={rw}
                                height={rh}
                                fill={isSel ? 'rgba(245, 158, 11, 0.16)' : 'rgba(168, 85, 247, 0.08)'}
                                stroke={isSel ? '#F59E0B' : '#A855F7'}
                                strokeWidth={isSel ? 1.8 : 1}
                                strokeDasharray={isSel ? undefined : '3 2'}
                              />
                              <text
                                x={tl.x + 3}
                                y={tl.y + 10}
                                fontSize={8.5}
                                fontWeight="900"
                                fill={isSel ? '#FBBF24' : '#E9D5FF'}
                              >
                                FL {String(sh.index).padStart(2, '0')}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                      {activeSheet && (activeSheet.prevSheet || activeSheet.nextSheet) && (
                        <div className="flex flex-wrap gap-2 text-[10px] text-purple-300 font-semibold">
                          {activeSheet.prevSheet && (
                            <span className="rounded bg-purple-500/15 px-1.5 py-0.5 border border-purple-500/30">
                              ← {activeSheet.prevSheet.label}
                            </span>
                          )}
                          {activeSheet.nextSheet && (
                            <span className="rounded bg-purple-500/15 px-1.5 py-0.5 border border-purple-500/30">
                              {activeSheet.nextSheet.label} →
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            ) : (
              <>
                <p className="text-[11px] opacity-80">
                  Modo Manual: gera prancha única no enquadramento atual do zoom ({a4Format}, 300 DPI).
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold opacity-75">Formato da Prancha</label>
                    <select
                      value={a4Format}
                      onChange={(e) => setA4Format(e.target.value as CroquiSheetFormat)}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-2 font-bold"
                    >
                      <option value="A4">A4 (297×210 mm)</option>
                      <option value="A3">A3 (420×297 mm)</option>
                      <option value="A2">A2 (594×420 mm)</option>
                      <option value="A1">A1 (841×594 mm)</option>
                      <option value="A0">A0 (1189×841 mm)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold opacity-75">
                      Escala do Desenho ({a4ScalePct}%)
                    </label>
                    <input
                      type="range"
                      min={60}
                      max={180}
                      step={5}
                      value={a4ScalePct}
                      onChange={(e) => setA4ScalePct(Number(e.target.value))}
                      className="mt-2.5 w-full accent-amber-500"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold opacity-75">Orientação ({a4Format})</label>
                    <select
                      value={a4Orientation}
                      onChange={(e) =>
                        setA4Orientation(e.target.value as 'LANDSCAPE' | 'PORTRAIT')
                      }
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-2"
                    >
                      <option value="LANDSCAPE">Paisagem</option>
                      <option value="PORTRAIT">Retrato</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold opacity-75">Margens Técnicas</label>
                    <select
                      value={a4MarginMm}
                      onChange={(e) => setA4MarginMm(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-2 font-mono"
                    >
                      <option value={8}>8 mm (Compacta)</option>
                      <option value={10}>10 mm (Padrão ABNT)</option>
                      <option value={15}>15 mm (Encadernação)</option>
                    </select>
                  </div>
                </div>
              </>
            )}

            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={a4IncludeStamp}
                onChange={(e) => setA4IncludeStamp(e.target.checked)}
                className="accent-amber-500"
              />
              Incluir Carimbo Técnico CEMIG (ND-3.1 / ND-3.2) + Topógrafo &amp; Assinatura
            </label>

            {project.kmlOverlay && (
              <label className="flex items-center gap-2 font-semibold cursor-pointer text-amber-300">
                <input
                  type="checkbox"
                  checked={includeKmlInPdf}
                  onChange={(e) => setIncludeKmlInPdf(e.target.checked)}
                  className="accent-amber-500"
                />
                Incluir camada KML de referência nos PDFs exportados
              </label>
            )}

            {exportProgressText && (
              <div className="text-[11px] font-bold text-amber-300 animate-pulse">
                {exportProgressText}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-700/60">
              <button
                type="button"
                disabled={a4Busy}
                onClick={() => void handleExportDedicatedA4('PDF')}
                className="flex-1 py-2 rounded-xl bg-amber-500 text-slate-950 font-black disabled:opacity-50"
              >
                {a4Busy
                  ? 'Renderizando 300 DPI...'
                  : exportMode === 'AUTO_SCALE'
                    ? `Exportar PDF (${paginationPlan.sheets.length} ${paginationPlan.sheets.length === 1 ? 'Folha' : 'Folhas'} • ${paginationPlan.scaleLabel})`
                    : `Exportar PDF ${a4Format} (300 DPI)`}
              </button>
              <button
                type="button"
                disabled={a4Busy}
                onClick={() => void handleExportDedicatedA4('PNG')}
                className="py-2 px-3 rounded-xl border border-sky-500/50 bg-sky-500/15 text-sky-300 font-bold disabled:opacity-50"
              >
                {exportMode === 'AUTO_SCALE' && paginationPlan.sheets.length > 1
                  ? `PNG FL ${String(Math.min(paginationPlan.sheets.length, selectedSheetIdx + 1)).padStart(2, '0')}`
                  : `PNG ${exportMode === 'AUTO_SCALE' ? paginationPlan.format : a4Format}`}
              </button>
              <button
                type="button"
                disabled={a4Busy}
                onClick={() => void handleExportDedicatedA4('DXF')}
                className="py-2 px-3 rounded-xl border border-purple-500/50 bg-purple-500/15 text-purple-300 font-bold disabled:opacity-50"
              >
                .DXF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Technical Cross-Section / Elevation Profile Modal */}
      {selectedSection && (
        <div
          data-havoc-modal="true"
          className="havoc-modal-backdrop"
        >
          <div
            className={`w-full max-w-lg rounded-2xl border p-4 shadow-none space-y-3 text-xs ${
              sunlightMode
                ? 'bg-white border-slate-300 text-slate-900'
                : 'bg-slate-900 border-slate-700 text-slate-100'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-700/60 pb-2">
              <h3 className="font-black text-sm text-purple-400 flex items-center gap-1.5">
                <Scissors className="w-4 h-4" />
                {selectedSection.label} — Perfil Altimétrico ({selectedSection.lengthM.toFixed(1)} m)
              </h3>
              <button
                type="button"
                onClick={() => setSelectedSection(null)}
                className="px-2 py-1 rounded-lg border border-slate-700"
              >
                Fechar
              </button>
            </div>
            {(() => {
              const samples = selectedSection.samples ?? [];
              const minZ = samples.length ? Math.min(...samples.map((s) => s.elevationM)) : 0;
              const maxZ = samples.length ? Math.max(...samples.map((s) => s.elevationM)) : 10;
              const spanZ = Math.max(1, maxZ - minZ);
              const totalD = Math.max(1, selectedSection.lengthM);
              const w = 440;
              const h = 150;
              const pad = 24;
              const ptsAttr = samples
                .map((s) => {
                  const x = pad + (s.distM / totalD) * (w - pad * 2);
                  const y = h - pad - ((s.elevationM - minZ) / spanZ) * (h - pad * 2);
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');
              return (
                <div className="space-y-2">
                  <svg
                    viewBox={`0 0 ${w} ${h}`}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950"
                  >
                    <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} stroke="#475569" strokeWidth={1} />
                    <line x1={pad} y1={pad} x2={pad} y2={h - pad} stroke="#475569" strokeWidth={1} />
                    {samples.length >= 2 && (
                      <polyline
                        fill="none"
                        stroke="#A855F7"
                        strokeWidth={2.5}
                        points={ptsAttr}
                      />
                    )}
                    {samples.map((s, idx) => {
                      const x = pad + (s.distM / totalD) * (w - pad * 2);
                      const y = h - pad - ((s.elevationM - minZ) / spanZ) * (h - pad * 2);
                      return (
                        <g key={`ss-${idx}`}>
                          <circle cx={x} cy={y} r={2.8} fill="#FACC15" />
                          {s.label && (
                            <text
                              x={x}
                              y={Math.max(12, y - 6)}
                              textAnchor="middle"
                              fontSize={8}
                              fontWeight="bold"
                              fill="#38BDF8"
                            >
                              {s.label}
                            </text>
                          )}
                        </g>
                      );
                    })}
                    <text x={4} y={pad + 4} fontSize={8} fill="#94A3B8">
                      {maxZ.toFixed(1)}m
                    </text>
                    <text x={4} y={h - pad} fontSize={8} fill="#94A3B8">
                      {minZ.toFixed(1)}m
                    </text>
                  </svg>
                  <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                    <div className="p-2 rounded-lg bg-slate-950/50 border border-slate-800">
                      Cota Mín: <strong>{minZ.toFixed(2)} m</strong>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-950/50 border border-slate-800">
                      Cota Máx: <strong>{maxZ.toFixed(2)} m</strong>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-950/50 border border-slate-800">
                      Desnível: <strong>{(maxZ - minZ).toFixed(2)} m</strong>
                    </div>
                  </div>
                </div>
              );
            })()}
            <div className="flex items-center gap-2 pt-2 border-t border-slate-700/60">
              {onDeleteTechnicalSection && (
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteTechnicalSection(selectedSection.id);
                    setSelectedSection(null);
                  }}
                  className="px-3 py-2 rounded-xl border border-rose-500/40 text-rose-400 font-bold"
                >
                  Excluir Corte
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const blob = generateTechnicalSectionPdfBlob(project, selectedSection);
                  const filename = buildServiceExportFilename(
                    project.name,
                    `corte_${selectedSection.label.replace(/[^a-zA-Z0-9]/g, '_')}`,
                    'pdf',
                  );
                  await exportFileNativeOrWeb({
                    filename,
                    blob,
                    mimeType: 'application/pdf',
                    dialogTitle: `Exportar ${selectedSection.label}`,
                  });
                }}
                className="flex-1 py-2 rounded-xl bg-purple-500 text-slate-950 font-black"
              >
                Exportar Prancha do Corte (PDF)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hand-Drawn Manual Sketch Import & Overlay Calibration Modal */}
      {sketchModalOpen && (
        <div
          data-havoc-modal="true"
          className="havoc-modal-backdrop"
        >
          <div
            className={`w-full max-w-lg max-h-[88vh] overflow-y-auto havoc-scroll rounded-2xl border p-4 shadow-none space-y-3 text-xs ${
              sunlightMode
                ? 'bg-white border-slate-300 text-slate-900'
                : 'bg-slate-900 border-slate-700 text-slate-100'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-700/60 pb-2">
              <h3 className="font-black text-sm text-sky-400 flex items-center gap-1.5">
                <FileImage className="w-4 h-4" />
                Croquis Manuais (Esboço à Mão + Sobreposição)
              </h3>
              <button
                type="button"
                onClick={() => setSketchModalOpen(false)}
                className="px-2 py-1 rounded-lg border border-slate-700"
              >
                Fechar
              </button>
            </div>

            {onAddManualSketch && (
              <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-3 space-y-2">
                <div className="font-bold text-sky-300">
                  Importar Foto ou Digitalização de Croqui Manual
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={sketchTitleDraft}
                    onChange={(e) => setSketchTitleDraft(e.target.value)}
                    placeholder="Título (ex: Esboço Esquina Rua A)"
                    className="rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                  />
                  <select
                    value={sketchLinkPointId}
                    onChange={(e) => setSketchLinkPointId(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                  >
                    <option value="">Vincular ao centro do croqui...</option>
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        Ponto: {p.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={sketchLinkSpanId}
                    onChange={(e) => setSketchLinkSpanId(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                  >
                    <option value="">Opcional: vincular a trecho/vão...</option>
                    {spans.map((s) => (
                      <option key={s.id} value={s.id}>
                        Vão {pointMap.get(s.fromPointId)?.code} →{' '}
                        {pointMap.get(s.toPointId)?.code} ({s.lengthM}m)
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={sketchNotesDraft}
                    onChange={(e) => setSketchNotesDraft(e.target.value)}
                    placeholder="Observações do esboço..."
                    className="rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => sketchFileInputRef.current?.click()}
                  className="px-3.5 py-2 rounded-xl bg-sky-500 text-slate-950 font-black flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4" />
                  Selecionar Foto / Scan do Croqui Manual
                </button>
                <input
                  ref={sketchFileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void handleUploadManualSketch(f);
                  }}
                />
              </div>
            )}

            {manualSketches.length === 0 ? (
              <p className="text-center opacity-60 py-4">
                Nenhum croqui manual vinculado a este serviço ainda.
              </p>
            ) : (
              <div className="space-y-2.5">
                {manualSketches.map((sk) => (
                  <div
                    key={sk.id}
                    className="rounded-xl border border-slate-700 p-2.5 space-y-2 bg-slate-950/40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <img
                          src={sk.thumbnailDataUrl || sk.dataUrl}
                          loading="lazy"
                          decoding="async"
                          alt={sk.title}
                          className="w-16 h-12 rounded object-cover border border-slate-700"
                        />
                        <div>
                          <div className="font-bold">{sk.title}</div>
                          <div className="text-[10px] opacity-70">
                            {sk.linkedPointId
                              ? `Vínculo: ${pointMap.get(sk.linkedPointId)?.code ?? sk.linkedPointId}`
                              : 'Referência geral'}{' '}
                            • {sk.widthM}m × {sk.heightM}m • Rot: {sk.rotationDeg}°
                          </div>
                        </div>
                      </div>
                      {onDeleteManualSketch && (
                        <button
                          type="button"
                          onClick={() => void onDeleteManualSketch(sk.id)}
                          className="p-1 rounded text-red-400 hover:bg-red-500/20"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {onUpdateManualSketch && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-slate-800 text-[10px]">
                        <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={sk.overlayEnabled}
                            onChange={(e) =>
                              void onUpdateManualSketch({
                                ...sk,
                                overlayEnabled: e.target.checked,
                              })
                            }
                            className="accent-sky-400"
                          />
                          Sobrepor
                        </label>
                        <label className="flex flex-col">
                          <span>Opac: {Math.round(sk.opacity * 100)}%</span>
                          <input
                            type="range"
                            min={15}
                            max={100}
                            value={Math.round(sk.opacity * 100)}
                            onChange={(e) =>
                              void onUpdateManualSketch({
                                ...sk,
                                opacity: Number(e.target.value) / 100,
                              })
                            }
                            className="accent-sky-400"
                          />
                        </label>
                        <label className="flex flex-col">
                          <span>Escala: {sk.widthM}m</span>
                          <input
                            type="range"
                            min={20}
                            max={300}
                            value={sk.widthM}
                            onChange={(e) => {
                              const nextW = Number(e.target.value);
                              void onUpdateManualSketch({
                                ...sk,
                                widthM: nextW,
                                heightM: Math.round(nextW * 0.75),
                              });
                            }}
                            className="accent-amber-500"
                          />
                        </label>
                        <label className="flex flex-col">
                          <span>Rotação: {sk.rotationDeg}°</span>
                          <input
                            type="range"
                            min={-180}
                            max={180}
                            value={sk.rotationDeg}
                            onChange={(e) =>
                              void onUpdateManualSketch({
                                ...sk,
                                rotationDeg: Number(e.target.value),
                              })
                            }
                            className="accent-emerald-400"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick Text / Annotation Editor Modal (Desktop Mouse Fine Edit) */}
      {editingAnnotation && onUpdateAnnotation && (
        <div
          data-havoc-modal="true"
          className="havoc-modal-backdrop"
        >
          <div
            className={`w-full max-w-sm rounded-2xl border p-4 shadow-none space-y-3 text-xs ${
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

      {/* Quick span/fence/annotation list strip (Memoized) */}
      {!isCanvasExpanded && (
        <CroquiBottomSpansBar
          spans={spans}
          fences={fences}
          annotations={annotations}
          pointMap={pointMap}
          onEditSpan={openSpanEditor}
          onDeleteSpan={onDeleteSpan}
          onEditFence={setEditingFence}
          onDeleteFence={onDeleteFence}
          onDeleteAnnotation={onDeleteAnnotation}
        />
      )}
    </div>
  );
}, (prev, next) => areCroquiWorkspacePropsEqual(prev, next));
