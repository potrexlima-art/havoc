import type { Project, SurveyPoint } from '../types/models';
import {
  buildCroquiPoleBlockLines,
  formatCroquiIpInterventionTags,
  formatCroquiLuminaireTag,
  formatPoleCurbClearanceTag,
  type CroquiIpInterventionRenderSpec,
  type CroquiPoleBlockLine,
} from './remoCemigFormatting';
import {
  resolvePoleSymbolColor,
  resolvePoleSymbolKind,
  type CroquiSymbolKind,
} from '../components/CroquiSymbols';

export interface PoleRenderMeta {
  symKind: CroquiSymbolKind;
  color: string;
  blockLines: CroquiPoleBlockLine[];
  boxW: number;
  boxH: number;
  curbTag: { text: string; isAlert: boolean } | null | undefined;
  curbTagW: number;
  ipSwap: CroquiIpInterventionRenderSpec | null;
  ipSwapW: number;
  lumInfo: { text: string; status: SurveyPoint['status'] } | undefined;
  lumPillW: number;
}

/**
 * Precomputes derived SVG symbol, block label, curb callout, and IP swap (green/red)
 * metadata once per `points` change so pan/zoom/drag frames never recompute formatting.
 */
export function buildPoleRenderMetaMap(
  points: ReadonlyArray<SurveyPoint>,
): Map<string, PoleRenderMeta> {
  const map = new Map<string, PoleRenderMeta>();
  for (const pt of points) {
    const symKind = resolvePoleSymbolKind(pt.status, pt.poleType);
    const color = resolvePoleSymbolColor(symKind, pt.status);
    const blockLines = buildCroquiPoleBlockLines(pt);
    const longest = Math.max(10, ...blockLines.map((l) => l.text.length));
    const boxW = Math.max(76, Math.min(118, longest * 5.0 + 10));
    const boxH = 5.5 + blockLines.length * 8.8;
    const curbTag = formatPoleCurbClearanceTag(pt);
    const curbTagW = curbTag
      ? Math.max(118, Math.min(240, curbTag.text.length * 6.2 + 16))
      : 0;
    const ipSwap = formatCroquiIpInterventionTags(pt);
    const ipSwapW = ipSwap
      ? Math.max(
          76,
          Math.min(
            180,
            Math.max(ipSwap.retirarText.length, ipSwap.instalarText.length) * 5.0 + 16,
          ),
        )
      : 0;
    const lumInfo = ipSwap ? undefined : formatCroquiLuminaireTag(pt);
    const lumPillW = lumInfo
      ? Math.max(48, Math.min(150, lumInfo.text.length * 5.0 + 10))
      : 0;

    map.set(pt.id, {
      symKind,
      color,
      blockLines,
      boxW,
      boxH,
      curbTag,
      curbTagW,
      ipSwap,
      ipSwapW,
      lumInfo,
      lumPillW,
    });
  }
  return map;
}

export interface CroquiMemoRelevantProps {
  project: Project;
  points: unknown;
  spans: unknown;
  fences?: unknown;
  manualSketches?: unknown;
  vectorDrawings?: unknown;
  technicalSections?: unknown;
  cemigBlocks?: unknown;
  annotations: unknown;
  prunings: unknown;
  clearances?: unknown;
  dem?: unknown;
  sunlightMode: boolean;
  tabletRamSaverMode?: boolean;
  satelliteProvider?: unknown;
  lastSpanTemplate?: unknown;
  repeatLastSpanContinuous?: boolean;
}

/**
 * Custom memo comparator for `CroquiWorkspace`.
 * Ignores transient Drive/sync metadata bumps (`project.updatedAt`, `project.driveFolderId`)
 * and post-pan camera echo saves (`croquiSettings.zoom/panDE/panDN`) so background sync
 * and camera persistence never trigger a full SVG reconciliation.
 */
export function areCroquiWorkspacePropsEqual(
  prev: CroquiMemoRelevantProps,
  next: CroquiMemoRelevantProps,
): boolean {
  if (
    prev.points !== next.points ||
    prev.spans !== next.spans ||
    prev.fences !== next.fences ||
    prev.manualSketches !== next.manualSketches ||
    prev.vectorDrawings !== next.vectorDrawings ||
    prev.technicalSections !== next.technicalSections ||
    prev.cemigBlocks !== next.cemigBlocks ||
    prev.annotations !== next.annotations ||
    prev.prunings !== next.prunings ||
    prev.clearances !== next.clearances ||
    prev.dem !== next.dem ||
    prev.sunlightMode !== next.sunlightMode ||
    prev.tabletRamSaverMode !== next.tabletRamSaverMode ||
    prev.satelliteProvider !== next.satelliteProvider ||
    prev.lastSpanTemplate !== next.lastSpanTemplate ||
    prev.repeatLastSpanContinuous !== next.repeatLastSpanContinuous
  ) {
    return false;
  }

  const p = prev.project;
  const n = next.project;
  if (p === n) return true;

  if (
    p.id !== n.id ||
    p.name !== n.name ||
    p.municipality !== n.municipality ||
    p.concessionaire !== n.concessionaire ||
    p.utmZone !== n.utmZone ||
    p.utmHemisphere !== n.utmHemisphere ||
    p.centerLat !== n.centerLat ||
    p.centerLng !== n.centerLng ||
    p.serviceModality !== n.serviceModality ||
    p.responsibleEngineer !== n.responsibleEngineer ||
    p.crea !== n.crea ||
    p.surveyor !== n.surveyor ||
    p.kmlOverlay !== n.kmlOverlay
  ) {
    return false;
  }

  const pcs = p.croquiSettings;
  const ncs = n.croquiSettings;
  if (pcs === ncs) return true;
  if (!pcs || !ncs) return false;

  return (
    pcs.basemapMode === ncs.basemapMode &&
    pcs.satOpacity === ncs.satOpacity &&
    pcs.showGrid === ncs.showGrid &&
    pcs.gridStyle === ncs.gridStyle &&
    pcs.showPrunings === ncs.showPrunings &&
    pcs.showClearances === ncs.showClearances &&
    pcs.labelOffsets === ncs.labelOffsets &&
    pcs.labelScale === ncs.labelScale &&
    pcs.symbolScale === ncs.symbolScale &&
    pcs.exportMode === ncs.exportMode &&
    pcs.exportScaleDenom === ncs.exportScaleDenom &&
    pcs.exportFormatRule === ncs.exportFormatRule &&
    pcs.layerVisibility === ncs.layerVisibility &&
    pcs.showDetail1200 === ncs.showDetail1200
  );
}
