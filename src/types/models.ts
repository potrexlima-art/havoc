export type PoleStatus = 'IMPLANTAR' | 'EXISTENTE' | 'RETIRAR';

export type PoleType =
  | 'CIRCULAR'
  | 'DUPLO_T'
  | 'MADEIRA'
  | 'METALICO'
  | 'FIBRA'
  | 'PONTO_TOPOGRAFICO';

export type NetworkType = 'MT' | 'BT' | 'MT_BT' | 'IP';

export type FenceType = 'FAF' | 'FAL';

export type GuyWireType = 'ANCORA_SOLO' | 'SUBSOLO_PASSEIO';

export type SwitchType =
  | 'CHAVE_FACA'
  | 'CHAVE_FUSIVEL'
  | 'CHAVE_CAMARA_EXTINCAO';

export type ElevationSource = 'MDE' | 'GNSS' | 'RTK' | 'MANUAL';

export type GnssFixQuality =
  | 'NONE'
  | 'GNSS'
  | 'DGPS'
  | 'RTK_FIXED'
  | 'RTK_FLOAT'
  | 'MANUAL_SATELITE'
  | 'SIMULATED';

export interface CemigColorSpec {
  status: PoleStatus;
  label: string;
  hex: string;
  dxfAci: number;
  kmlAbgr: string;
  description: string;
}

export const CEMIG_COLORS: Record<PoleStatus, CemigColorSpec> = {
  IMPLANTAR: {
    status: 'IMPLANTAR',
    label: 'Implantar (Novo)',
    hex: '#EF4444',
    dxfAci: 1, // Red
    kmlAbgr: 'ff4444ef',
    description: 'Poste, estrutura, condutor ou luminária a implantar',
  },
  EXISTENTE: {
    status: 'EXISTENTE',
    label: 'Existente (Manter)',
    hex: '#2563EB',
    dxfAci: 5, // Blue
    kmlAbgr: 'ffeb6325',
    description: 'Poste, estrutura ou rede existente a manter',
  },
  RETIRAR: {
    status: 'RETIRAR',
    label: 'Retirar (Remover)',
    hex: '#16A34A',
    dxfAci: 3, // Green
    kmlAbgr: 'ff4aa316',
    description: 'Poste, estrutura ou equipamento a retirar/desativar',
  },
};

export interface SurveyorProfile {
  fullName: string;
  title: string;
  registryNumber: string;
  artTrtNumber: string;
  company: string;
  fieldTeam: string;
  equipment: string;
  signatureDataUrl?: string;
}

export interface ProjectCroquiSettings {
  basemapMode: CroquiBasemapMode;
  satOpacity: number;
  showGrid: boolean;
  showPrunings: boolean;
  showClearances: boolean;
  zoom?: number;
  panDE?: number;
  panDN?: number;
}

export type SatelliteProvider = 'GOOGLE_HYBRID' | 'GOOGLE_SAT' | 'ESRI';

export interface Project {
  id: string;
  name: string;
  serviceOrder?: string;
  municipality: string;
  concessionaire: string;
  feeder?: string;
  responsibleEngineer?: string;
  crea?: string;
  surveyor?: SurveyorProfile;
  croquiSettings?: ProjectCroquiSettings;
  utmZone: number;
  utmHemisphere: 'S' | 'N';
  datum: 'SIRGAS 2000';
  centerLat: number;
  centerLng: number;
  createdAt: string;
  updatedAt: string;
}

export interface SurveyPoint {
  id: string;
  projectId: string;
  code: string; // e.g., "PT-001"
  sequenceNumber: number;
  lat: number;
  lng: number;
  easting: number;
  northing: number;
  utmZone: number;
  utmHemisphere: 'S' | 'N';
  elevation: number;
  elevationSource: ElevationSource;
  accuracyM: number;
  fixQuality: GnssFixQuality;
  azimuthDeg?: number;
  status: PoleStatus;
  poleType: PoleType;
  poleHeightM?: number; // e.g. 10, 11, 12, 13
  poleLoadDaN?: number; // e.g. 150, 300, 400, 600, 1000
  structureMt?: string; // e.g. N1, N2, N3, N4, B1..B4, CE1..CE4
  structureBt?: string; // e.g. SI-1, SI-2, SI-3, SI-4
  transformerKva?: number; // e.g. 15, 30, 45, 75, 112.5
  hasSurgeArrester?: boolean;
  switchType?: SwitchType;
  luminaireType?: string; // e.g. "LED 150W", "VS 250W"
  luminairePowerW?: number;
  luminaireArm?: string; // e.g. "Braço curvo 2,0m"
  grounding?: boolean;
  guyWire?: string; // e.g. "Estai de âncora", "Estai de subsolo"
  guyWireType?: GuyWireType;
  guyWireAzimuthDeg?: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface NetworkSpan {
  id: string;
  projectId: string;
  fromPointId: string;
  toPointId: string;
  status: PoleStatus;
  networkType: NetworkType;
  cableType: string; // Combined summary, e.g. "MT: 3x1/0 AWG CAA | BT: 3x70+54,6 mm² Al Mux"
  cableMt?: string;
  cableBt?: string;
  lengthM: number;
  notes?: string;
  createdAt: string;
}

export interface CroquiAnnotation {
  id: string;
  projectId: string;
  type: 'TEXT' | 'DIMENSION' | 'NORTH_ARROW';
  lat: number;
  lng: number;
  lat2?: number;
  lng2?: number;
  text: string;
  colorHex: string;
  createdAt: string;
}

export interface WatermarkMeta {
  projectName: string;
  pointCode: string;
  status: PoleStatus;
  easting: number;
  northing: number;
  utmZone: number;
  utmHemisphere: 'S' | 'N';
  elevation: number;
  elevationSource: ElevationSource;
  lat: number;
  lng: number;
  accuracyM: number;
  azimuthDeg: number;
  capturedAt: string;
  notes: string;
  photoLabel?: string; // e.g. "PT-001 - Foto 1/3"
  caption?: string;
}

export interface PoleAiAnalysis {
  poleType: PoleType;
  poleHeightM?: number;
  poleLoadDaN?: number;
  crossarm?: string;
  transformerKva?: number;
  luminaire?: string;
  suggestedStructureMt?: string;
  suggestedStructureBt?: string;
  observations: string;
  confidence: 'ALTA' | 'MEDIA' | 'BAIXA';
  source: 'GEMINI_VISION' | 'LOCAL_HEURISTIC';
  analyzedAt: string;
}

export interface FieldPhoto {
  id: string;
  projectId: string;
  pointId: string;
  dataUrl: string; // Full watermarked JPEG base64
  thumbnailDataUrl: string; // Resized JPEG base64 for fast lists and KMZ
  watermark: WatermarkMeta;
  caption?: string; // Legenda individual (ex.: "Base do poste")
  aiAnalysis?: PoleAiAnalysis;
  createdAt: string;
}

/** Foto genérica anexada a Podas, Cercas e demais elementos (várias por elemento). */
export interface AttachedPhoto {
  id: string;
  dataUrl: string;
  thumbnailDataUrl?: string;
  timestamp: string;
  utm?: {
    easting: number;
    northing: number;
    zone: number;
    hemisphere: 'S' | 'N';
  };
  caption: string;
}

export interface TrackPoint {
  lat: number;
  lng: number;
  elevation: number;
  accuracyM: number;
  timestamp: string;
}

export interface GnssTrack {
  id: string;
  projectId: string;
  name: string;
  points: TrackPoint[];
  totalDistanceM: number;
  startedAt: string;
  endedAt?: string;
}

export type PruningSeverity = 'LEVE' | 'PESADA' | 'SUPRESSAO';

export type CroquiBasemapMode = 'SATELLITE' | 'STREETS_CAD' | 'PURE_GRID';

export interface TreeAiAnalysis {
  popularName: string;
  scientificName: string;
  treeSize: 'PEQUENO' | 'MEDIO' | 'GRANDE';
  estimatedHeightM: number;
  networkContactRisk:
    | 'SEM_CONTATO'
    | 'PROXIMO_BT'
    | 'CONTATO_BT'
    | 'PROXIMO_MT'
    | 'CONTATO_MT';
  suggestedDistanceMtM: number;
  suggestedDistanceBtM: number;
  recommendedPruningType: PruningSeverity;
  riskSummary: string;
  confidence: 'ALTA' | 'MEDIA' | 'BAIXA';
  source: 'GEMINI_VISION' | 'LOCAL_HEURISTIC';
  analyzedAt: string;
}

export interface PruningRecord {
  id: string;
  projectId: string;
  pointId?: string;
  code: string;
  species: string;
  scientificName?: string;
  treeSize: 'PEQUENO' | 'MEDIO' | 'GRANDE';
  estimatedHeightM?: number;
  distanceMtM: number;
  distanceBtM: number;
  pruningType: PruningSeverity;
  networkRisk?: TreeAiAnalysis['networkContactRisk'];
  lat: number;
  lng: number;
  easting: number;
  northing: number;
  elevation: number;
  photoDataUrl?: string;
  photoThumbnailDataUrl?: string;
  photos?: AttachedPhoto[];
  aiAnalysis?: TreeAiAnalysis;
  notes: string;
  createdAt: string;
}

export type ClearanceSituationNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface ClearanceStamp {
  proj: string;
  lev: string;
  conf: string;
  visto: string;
  aprov: string;
  data: string;
  folha: string;
  notas: string;
}

export interface ClearancePhoto {
  id: string;
  dataUrl: string;
  thumbnailDataUrl: string;
  caption: string;
  capturedAt: string;
}

export interface ClearanceRecord {
  id: string;
  projectId: string;
  code: string;
  situationNumber: ClearanceSituationNumber;
  title: string;
  northRotationDeg: number;
  flyingTapActive?: boolean;
  formSide?: string;
  linkedPoles: Record<string, string>; // e.g. { P1: pointId, P2: pointId }
  customBuildingPolyUtm?: Array<{ easting: number; northing: number }>;
  dimensions: Record<string, number>;
  stamp: ClearanceStamp;
  photos: ClearancePhoto[];
  anchorEasting: number;
  anchorNorthing: number;
  anchorElevation: number;
  anchorAzimuthDeg: number;
  createdAt: string;
  updatedAt: string;
}

export type ConnectionPhase = 'MONOFASICO' | 'BIFASICO' | 'TRIFASICO';

export interface ServiceDropRecord {
  id: string;
  projectId: string;
  pointId: string;
  quantity: number;
  phase: ConnectionPhase;
  cableGauge: string; // e.g. "10 mm² Concentrico", "16 mm² Multiplexado"
  meterNumber: string;
  installationNumber: string;
  compliant: boolean;
  nonConformityReason?: string;
  patternType: 'TIPO_A' | 'TIPO_B' | 'TIPO_C' | 'AGRUPADO';
  notes: string;
  createdAt: string;
}

export interface RagCitation {
  normCode: string;
  section: string;
  title: string;
  excerpt: string;
}

export interface ChatMessage {
  id: string;
  projectId: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: RagCitation[];
  createdPointCode?: string;
  createdAt: string;
}

export interface DemMetadata {
  name: string;
  format: 'HGT' | 'GEOTIFF' | 'SYNTHETIC_MG';
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
  width: number;
  height: number;
  minElev: number;
  maxElev: number;
}

export interface WeatherSnapshot {
  fetchedAt: string;
  lat: number;
  lng: number;
  temperatureC: number;
  humidityPct: number;
  windSpeedKmh: number;
  windGustKmh: number;
  precipitationProbPct: number;
  precipitationMm: number;
  weatherCode: number;
  weatherLabel: string;
  lightningRisk: 'BAIXO' | 'MODERADO' | 'ALTO';
  droneFlightSafe: boolean;
  fieldSafetyAlert?: string;
}

export interface LiveTelemetry {
  lat: number;
  lng: number;
  easting: number;
  northing: number;
  utmZone: number;
  utmHemisphere: 'S' | 'N';
  elevation: number;
  elevationSource: ElevationSource;
  accuracyM: number;
  fixQuality: GnssFixQuality;
  satellites: number;
  hdop: number;
  headingDeg: number;
  speedKmh: number;
  sourceLabel: string;
  updatedAt: string;
}

export interface AppSettings {
  id: 'default';
  activeProjectId: string;
  geminiApiKey: string;
  sunlightMode: boolean;
  contourIntervalM: number;
  showContours: boolean;
  showHypsometry: boolean;
  baseLayer: 'OSM' | 'SATELLITE' | 'STREETS' | 'MBTILES';
  satelliteProvider?: SatelliteProvider;
  defaultSurveyorProfile?: SurveyorProfile;
  voiceTtsEnabled: boolean;
  cachedWeather?: WeatherSnapshot;
}

export interface FenceRecord {
  id: string;
  projectId: string;
  fromPointId: string;
  toPointId: string;
  fenceType: FenceType;
  wireCount: number;
  status: PoleStatus;
  lengthM: number;
  notes?: string;
  photos?: AttachedPhoto[];
  createdAt: string;
}

export interface FenceAiAnalysis {
  fenceType: FenceType;
  wireCount: number;
  label: string;
  observations: string;
  confidence: 'ALTA' | 'MEDIA' | 'BAIXA';
  source: 'GEMINI_VISION' | 'LOCAL_HEURISTIC';
  analyzedAt: string;
}
