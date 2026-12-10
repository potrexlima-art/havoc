import type {
  ClearanceRecord,
  CroquiAnnotation,
  FenceRecord,
  FieldPhoto,
  HighwayOccupationRecord,
  ManualSketchRecord,
  NetworkSpan,
  PlacedCemigBlock,
  PoleStatus,
  Project,
  PrordrTacheometricRow,
  PruningRecord,
  ServiceDropRecord,
  SurveyPoint,
  TechnicalSectionRecord,
  TransmissionCrossingRecord,
  VectorDrawingStroke,
  WeatherSnapshot,
} from '../../types/models';
import type { SheetArticulationFrame } from '../sheetPagination';
import { formatIpSupportLabel } from '../cemigNormsCatalog';
import {
  getPointBtStructures,
  getPointMtStructures,
} from '../remoCemigFormatting';
import { resolveSpanBtTopology } from '../spanCables';

export interface ExportBundle {
  project: Project;
  points: SurveyPoint[];
  spans: NetworkSpan[];
  annotations: CroquiAnnotation[];
  photos: FieldPhoto[];
  prunings: PruningRecord[];
  serviceDrops: ServiceDropRecord[];
  clearances?: ClearanceRecord[];
  fences?: FenceRecord[];
  manualSketches?: ManualSketchRecord[];
  vectorDrawings?: VectorDrawingStroke[];
  technicalSections?: TechnicalSectionRecord[];
  highwayOccupations?: HighwayOccupationRecord[];
  transmissionCrossings?: TransmissionCrossingRecord[];
  cemigBlocks?: PlacedCemigBlock[];
  articulationSheets?: SheetArticulationFrame[];
  weather?: WeatherSnapshot;
  prordrEntries?: PrordrTacheometricRow[];
}

export interface MaterialSummaryRow {
  category: string;
  item: string;
  status: PoleStatus;
  quantity: number;
  unit: string;
}

export function buildMaterialSummary(bundle: ExportBundle): MaterialSummaryRow[] {
  const map = new Map<string, MaterialSummaryRow>();

  const add = (
    category: string,
    item: string,
    status: PoleStatus,
    quantity: number,
    unit: string,
  ) => {
    const key = `${category}|${item}|${status}`;
    const existing = map.get(key);
    if (existing) {
      existing.quantity = Number((existing.quantity + quantity).toFixed(2));
    } else {
      map.set(key, { category, item, status, quantity, unit });
    }
  };

  for (const pt of bundle.points) {
    if (pt.poleType !== 'PONTO_TOPOGRAFICO') {
      const dims =
        pt.poleHeightM && pt.poleLoadDaN
          ? `${pt.poleHeightM}/${pt.poleLoadDaN} daN`
          : 'Padrão';
      add('Poste', `${pt.poleType} ${dims}`, pt.status, 1, 'un');
    }
    for (const stMt of getPointMtStructures(pt)) {
      add('Estrutura MT', stMt, pt.status, 1, 'cj');
    }
    for (const stBt of getPointBtStructures(pt)) {
      add('Estrutura BT', stBt, pt.status, 1, 'cj');
    }
    if (pt.ipSupportType) {
      add(
        'Suporte IP',
        formatIpSupportLabel(pt.ipSupportType),
        pt.luminaireStatus ?? pt.status,
        1,
        'un',
      );
    }
    if (pt.transformerKva) {
      add('Transformador', `Trafo ${pt.transformerKva} kVA`, pt.status, 1, 'un');
    }
    if (pt.luminaireType) {
      add('Iluminação Pública', pt.luminaireType, pt.status, 1, 'cj');
    }
    if (pt.grounding) {
      add('Aterramento', 'Haste / Malha de Aterramento', pt.status, 1, 'cj');
    }
    if (pt.guyWire) {
      add('Estaiamento', pt.guyWire, pt.status, 1, 'cj');
    }
  }

  for (const sp of bundle.spans) {
    const btTopo = resolveSpanBtTopology(sp);
    const category =
      btTopo === 'CONVENCIONAL'
        ? sp.networkType === 'BT'
          ? 'Rede BT Convencional'
          : `Rede ${sp.networkType} (BT Conv.)`
        : `Rede ${sp.networkType}`;
    add(
      category,
      sp.cableType || 'Condutor Aéreo',
      sp.status,
      sp.lengthM,
      'm',
    );
  }

  return Array.from(map.values());
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] ?? '';
  const binStr = atob(base64);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}
