export type PoleStatus = 'IMPLANTAR' | 'EXISTENTE' | 'RETIRAR' | 'DESLOCAR';

export type PoleType =
  | 'NAO_DEFINIDO'
  | 'CIRCULAR'
  | 'DUPLO_T'
  | 'MADEIRA'
  | 'METALICO'
  | 'FIBRA'
  | 'ACO'
  | 'ORNAMENTAL'
  | 'PADRAO_ENTRADA'
  | 'CAIXA_PASSAGEM'
  | 'PONTO_TOPOGRAFICO';

export type ServiceModality = 'DISTRIBUICAO_CEMIG' | 'ILUMINACAO_PUBLICA';

export type IpSupportType =
  | 'S1'
  | 'S2'
  | 'S3'
  | 'S4'
  | 'CHICOTE_SIMPLES'
  | 'CHICOTE_DUPLO'
  | 'CHICOTE_TRIPLO';

export type IpInterventionType =
  | 'MANTER'
  | 'TROCA_LUMINARIA'
  | 'TROCA_BRACO'
  | 'TROCA_AMBOS';

export interface SpecialProjectFlags {
  travessiaDerDnit?: boolean;
  travessiaLt?: boolean;
  ferrovia?: boolean;
  prordr?: boolean;
  padraoOutros?: boolean;
}

export type LuminaireArmSize =
  | 'C'
  | 'M'
  | 'L'
  | 'S1'
  | 'S2'
  | 'S3'
  | 'S4'
  | 'CHICOTE';

export type PavementCutType =
  | 'ASFALTO'
  | 'TERRA'
  | 'CONCRETO'
  | 'PEDRA_BLOQUETE';

export type NetworkType = 'MT' | 'BT' | 'MT_BT' | 'IP';

export type FenceType = 'FAF' | 'FAL';

export type GuyWireType = 'ANCORA_SOLO' | 'SUBSOLO_PASSEIO';

export type SwitchType =
  | 'CHAVE_FACA'
  | 'CHAVE_FUSIVEL'
  | 'CHAVE_CAMARA_EXTINCAO';

export type PolePhysicalCondition =
  | 'BOM_ESTADO'
  | 'DETERIORADO'
  | 'COM_TRINCAS'
  | 'TOPO_TRINCADO'
  | 'FLETIDO_INCLINADO';

export type PolePathology =
  | 'FLETIDO'
  | 'TRINCADO'
  | 'TOPO_TRINCADO'
  | 'CRUZETA_DETERIORADA'
  | 'FORA_MEIO_FIO';

export type CrossarmCondition = 'BOA' | 'DETERIORADA' | 'NAO_SE_APLICA';

export type CurbAlignment = 'ALINHADO' | 'FORA_ALINHAMENTO' | 'SEM_MEIO_FIO';

export interface ProjectRoadProfile {
  curbCondition: 'COM_MEIO_FIO' | 'SEM_MEIO_FIO' | 'MISTO';
  telecomImplication: boolean;
  telecomNotes?: string;
}

export type StructureConfig = 'PASSANTE' | 'ENCABECADA';

export type TransformerCategory = 'NORMAL' | 'EXCLUSIVO' | 'CHAVE_DESLOCADA';

export type SpecialEquipmentType =
  | 'RELIGADOR'
  | 'CHAVE_FUSIVEL'
  | 'BANCO_CAPACITORES'
  | 'MEDICAO_BIT';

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
  DESLOCAR: {
    status: 'DESLOCAR',
    label: 'Deslocar (Remanejar)',
    hex: '#F59E0B',
    dxfAci: 30, // Orange
    kmlAbgr: 'ff0b9ef5',
    description: 'Poste ou estrutura existente a deslocar / remanejar',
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

export type CroquiTextAlign = 'left' | 'center' | 'right';

export interface LabelOffsetEntry {
  /** Deslocamento manual absoluto em metros UTM relativo ao ponto/vão âncora */
  manualOffsetUtmX?: number;
  manualOffsetUtmY?: number;
  /** Coordenada geográfica manual opcional (para anotações/blocos livres) */
  manualLat?: number;
  manualLng?: number;
  worldOffsetX?: number;
  worldOffsetY?: number;
  customOffsetUtmX?: number;
  customOffsetUtmY?: number;
  /** Alinhamento manual do texto do bloco/etiqueta */
  align?: CroquiTextAlign;
  /** Rotação manual em graus do bloco/etiqueta */
  rotation?: number;
  /** Travado contra reposicionamento automático após arraste manual */
  isManuallyPositioned?: boolean;
  /** @deprecated Legacy pixel/UTM aliases kept for backwards compatibility */
  dx?: number;
  dy?: number;
  dE?: number;
  dN?: number;
}

export interface CroquiLayerVisibility {
  satellite: boolean;
  curbs: boolean;
  network: boolean;
  dimensions: boolean;
  buildingsAndFences: boolean;
}

export type CroquiGridStyle = 'SUBTLE' | 'CROSSES' | 'OFF';

export interface ProjectCroquiSettings {
  basemapMode: CroquiBasemapMode;
  satOpacity: number;
  showGrid: boolean;
  gridStyle?: CroquiGridStyle;
  showPrunings: boolean;
  showClearances: boolean;
  zoom?: number;
  panDE?: number;
  panDN?: number;
  labelOffsets?: Record<string, LabelOffsetEntry>;
  /** Multiplicador manual dos blocos de informação / etiquetas (0.70 a 2.00; padrão 1.0) */
  labelScale?: number;
  /** Multiplicador global da escala vetorial dos símbolos de poste e acessórios (0.5 a 2.5; padrão 1.0) */
  symbolScale?: number;
  exportMode?: 'AUTO_SCALE' | 'MANUAL';
  exportScaleDenom?: 500 | 1000 | 2000;
  exportFormatRule?: 'AUTO' | 'A4' | 'A3' | 'A2' | 'A1' | 'A0';
  layerVisibility?: CroquiLayerVisibility;
  showDetail1200?: boolean;
}

export type SatelliteProvider = 'GOOGLE_HYBRID' | 'GOOGLE_SAT' | 'ESRI';

export interface KmlPointFeature {
  name: string;
  description?: string;
  lat: number;
  lng: number;
  altitude?: number;
}

export interface KmlGeometryFeature {
  name: string;
  description?: string;
  coords: Array<[number, number, number?]>; // [lat, lng, alt?]
}

export interface KmlOverlayData {
  fileName: string;
  visible: boolean;
  importedAt: string;
  points: KmlPointFeature[];
  lines: KmlGeometryFeature[];
  polygons: KmlGeometryFeature[];
}

export type ProjectSyncRole = 'host' | 'client' | 'solo';

export interface Project {
  id: string;
  name: string;
  serviceOrder?: string;
  serviceStatus?: 'em_andamento' | 'concluido';
  serviceModality?: ServiceModality;
  specialProjects?: SpecialProjectFlags;
  driveFolderId?: string;
  originDeviceName?: string;
  isSharedSession?: boolean;
  sharedWithHostName?: string;
  syncRole?: ProjectSyncRole;
  kmlOverlay?: KmlOverlayData;
  municipality: string;
  municipalityManuallyEdited?: boolean;
  autoDetectedCity?: string;
  concessionaire: string;
  feeder?: string;
  responsibleEngineer?: string;
  crea?: string;
  surveyor?: SurveyorProfile;
  croquiSettings?: ProjectCroquiSettings;
  roadProfile?: ProjectRoadProfile;
  weatherReport?: WeatherSnapshot;
  prordrRows?: PrordrTacheometricRow[];
  prordrFieldbooks?: PrordrFieldbook[];
  networkCrossings?: NetworkCrossingRecord[];
  railwayCrossings?: RailwayCrossingRecord[];
  ltParallelisms?: LtParallelismRecord[];
  utmZone: number;
  utmHemisphere: 'S' | 'N';
  datum: 'SIRGAS 2000';
  centerLat: number;
  centerLng: number;
  createdAt: string;
  updatedAt: string;
}

export interface PointPhotoRef {
  id: string;
  fileName: string;
  relativePath: string;
  uri?: string;
  displayUrl?: string;
  timestamp: string;
  lat: number;
  lng: number;
  altitude?: number;
}

export interface GuyingAnchor {
  id: string;
  angleDeg: number;
  lengthM: number;
  type?: GuyWireType;
}

export type CounterPoleTieType =
  | 'CRUZETA_A_POSTE'
  | 'POSTE_A_POSTE'
  | 'CRUZETA_A_CRUZETA';

export type EquipmentSide = 'ESQUERDA' | 'DIREITA' | 'FRENTE' | 'ATRAS';
export type PrBtSide = 'ESQUERDA' | 'DIREITA';
export type SingleRamalSide = 'MESMO_LADO_ATRAS' | 'LADO_OPOSTO_TRAVESSIA';
export type RamalSide = SingleRamalSide | 'AMBOS_OS_LADOS';
export type RamalDisplacementCondition = 'ALCANCAVEL' | 'REQUER_SUBSTITUICAO';

export interface PoleServiceDropItem {
  id: string;
  lado: SingleRamalSide;
  norm: 'ND-5.1' | 'ND-5.2';
  phaseType: 'MONOFASICO' | 'BIFASICO' | 'TRIFASICO' | 'COLETIVA_MULTIPLOS_MEDIDORES';
  metersCount?: number;
  distanciaMeters?: number;
  pontaleteM?: number;
  condicaoDeslocamento?: RamalDisplacementCondition;
  notes?: string;
}

export interface ServiceDropSpec {
  norm: 'ND-5.1' | 'ND-5.2';
  phaseType:
    | 'MONOFASICO'
    | 'BIFASICO'
    | 'TRIFASICO'
    | 'COLETIVA_MULTIPLOS_MEDIDORES';
  metersCount?: number;
  targetBuildingId?: string;
  targetLat?: number;
  targetLng?: number;
  label?: string;
  /** Lado do ramal em relação ao poste / rua */
  ladoRamal?: RamalSide;
  /** Distância até o padrão / consumidor em metros */
  distanciaMeters?: number;
  /** Condição do ramal em caso de deslocamento de poste */
  condicaoDeslocamento?: RamalDisplacementCondition;
  /** Indica se há Caixa de Ramal / Medição instalada neste ponto */
  hasCaixaRamal?: boolean;
  /** Quantidade de caixas / medidores na caixa de ramal */
  caixaRamalQtd?: number;
  /** Observações da caixa de ramal */
  caixaRamalObs?: string;
  /** Lista detalhada de ramais por lado (permite saída simultânea em ambos os lados) */
  items?: PoleServiceDropItem[];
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
  poleHeightM?: number; // e.g. 4..15
  poleLoadDaN?: number | null; // e.g. 150, 300, 400, 600, 1000, 1500, 2000 (opcional / null para Aço, Ornamental, QM, CP)
  heightLoadLegible?: boolean; // Bloco 1: Legível [Sim/Não]
  structureMt?: string; // e.g. N1, N2, N3, N4, B1..B4, M1..M4, CE1..CE4
  structureMtSecondary?: string; // 2ª estrutura MT no mesmo poste (ex.: CE4 em CE3 + CE4)
  structureBt?: string; // e.g. SI-1, SI-2, SI-3, SI-4, S1..S4
  structureBtSecondary?: string; // 2ª estrutura BT no mesmo poste (ex.: SI-3 em SI-1 + SI-3 ou S3 em S1 + S3)
  plannedCable?: string; // Cabo opcional definido na implantação/edição do poste (ex.: A_DEFINIR ou cabo CEMIG)
  structureConfig?: StructureConfig; // Bloco 2: Passante ou Encabeçada
  physicalCondition?: PolePhysicalCondition; // Condição física do poste
  crossarmCondition?: CrossarmCondition; // Condição da cruzeta
  curbAlignment?: CurbAlignment; // Alinhamento viário (meio-fio)
  curbOffsetM?: number; // Distância de correção necessária (m)
  curbCorrectionDirection?: string; // Ex: "Recuar", "Avançar"
  pathologies?: PolePathology[]; // Bloco 3: Checkboxes de patologias
  transformerKva?: number; // e.g. 15, 30, 45, 75, 112.5, 150
  transformerNumber?: string; // e.g. "419305"
  transformerOwnership?: 'CEMIG' | 'PARTICULAR';
  transformerPhase?: 'MONOFASICO' | 'TRIFASICO';
  transformerCategory?: TransformerCategory; // Normal, Exclusivo, Chave Deslocada
  blockRotationDeg?: number;
  /** Rotação do Poste Duplo T (DT) ou seta DESLOCAR em graus (sincronizada com blockRotationDeg) */
  rotationDeg?: number;
  blockScale?: number;
  specialEquipment?: SpecialEquipmentType[]; // Religador, Chave Fusível, Banco Capacitores, Medição BIT
  hasSurgeArrester?: boolean; // Para-raios MT
  hasSurgeArresterBt?: boolean; // Para-raios BT
  /** Lado do Para-raios de BT (padrão automático oposto ao aterramento) */
  ladoPrBt?: PrBtSide;
  /** Lado independente da Chave Fusível / Câmara de Extinção */
  ladoChaveFusivel?: EquipmentSide;
  /** Lado independente da Chave Faca / Seccionadora */
  ladoChaveFaca?: EquipmentSide;
  hasBtSectioning?: boolean; // Bloco 5: Seccionamento de BT
  btSectioningSpanId?: string;
  btSectioningLabel?: 'NONE' | 'SECCIONAMENTO BT' | 'CONECTAR BT';
  hasDeadEndArrows?: boolean; // Opção manual "Encabeçamento de Rede"
  /** Destino vinculado quando status === 'DESLOCAR' */
  displacementTargetPointId?: string;
  displacementTargetCode?: string;
  displacementDistanceM?: number;
  displacementReason?: string;
  pendingSync?: boolean;
  switchType?: SwitchType;
  luminaireType?: string; // e.g. "LED 150W", "VS 250W"
  luminaireModel?: string; // e.g. "LED Viária", "LED Decorativa"
  luminaireCode?: string; // Padrão CEMIG ND-3.1, ex.: "60C-AB", "40C-AB", "60C-BC"
  luminairePhase?: 'AB' | 'AC' | 'BC' | 'FN';
  luminairePowerW?: number;
  luminaireStatus?: PoleStatus;
  luminaireArm?: string; // e.g. "Braço Curto (C)", "Braço Médio (M)", "Braço Longo (L)", "Suporte S1".."Suporte S4", "Chicote"
  luminaireArmSize?: LuminaireArmSize;
  ipInterventionType?: IpInterventionType;
  luminaireNewType?: string;
  luminaireNewModel?: string;
  luminaireNewPowerW?: number;
  luminaireNewArm?: string;
  luminaireNewArmSize?: LuminaireArmSize;
  luminaireNewCode?: string;
  steelPoleBase?: 'ENGASTADA' | 'FLANGEADA' | 'NAO_SE_APLICA';
  ornamentalModel?: string;
  ipSupportType?: IpSupportType;
  ipLuminaireQty?: number;
  inspectionTags?: string[];
  isManuallyPositioned?: boolean;
  isConcreted?: boolean;
  /** Conjunto rígido travado (padrão true: move e gira junto ao poste com offset calibrado) */
  assemblyLocked?: boolean;
  transformerCode?: string; // ex.: "419305-75", "(419305-75)", "75kVA"
  switchRating?: string; // ex.: "100A-10kA-3H"
  resultantEffortDaN?: number; // ex.: 130, 171.5, 292.6
  resultantEffortAzimuthDeg?: number;
  removalReason?: string; // ex.: "Poste retirado deteriorado"
  roadAxisOffsetM?: number; // Afastamento ao meio-fio / eixo da via (m)
  grounding?: boolean; // Aterramento BT
  groundingMt?: boolean; // Aterramento MT independente
  groundingLayout?: 'LADO_A_LADO' | 'SEPARADO'; // Posicionamento conjunto ou separado de AT-MT e AT-BT
  groundingMtSide?: EquipmentSide; // Lado opcional do Aterramento MT
  groundingBtSide?: EquipmentSide; // Lado opcional do Aterramento BT
  guyWire?: string; // e.g. "Estai de âncora", "Estai de subsolo"
  guyWireType?: GuyWireType;
  guyWireAzimuthDeg?: number;
  guyingAnchors?: GuyingAnchor[];
  isCounterPole?: boolean;
  counterPoleTargetId?: string;
  counterPoleTieType?: CounterPoleTieType;
  serviceDrop?: ServiceDropSpec;
  buildingClearance?: BuildingClearanceAssessment;
  photos?: PointPhotoRef[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type BuildingClearanceObstacleType =
  | 'RESIDENCIAL'
  | 'COMERCIAL_MARQUISE'
  | 'GALPAO_COBERTURA'
  | 'MURO_ESTRUTURA';

export type BuildingClearanceVoltageLevel =
  | 'BT'
  | 'MT_CONVENCIONAL'
  | 'MT_COMPACTA';

export type BuildingClearanceNormativeStatus =
  | 'CONFORME'
  | 'IRREGULAR_RISCO'
  | 'CRITICO_EMERGENCIAL';

export type BuildingClearanceSolution =
  | 'ESTRUTURA_BECO'
  | 'REDE_COMPACTA'
  | 'DESLOCAMENTO_POSTE'
  | 'ISOLAMENTO_PROVISORIO';

export type BuildingClearanceSide = 'DIREITO' | 'ESQUERDO';

export interface BuildingClearanceAssessment {
  enabled: boolean;
  buildingType: BuildingClearanceObstacleType;
  horizontalDistM?: number;
  verticalDistM?: number;
  /** Altura do cabo mais baixo ao solo / passeio (H em m) */
  cableHeightM?: number;
  /** Largura da calçada / passeio (m) — opcional */
  sidewalkWidthM?: number;
  /** Lado da edificação em relação à rede (Direito ou Esquerdo) */
  buildingSide?: BuildingClearanceSide;
  voltageLevel: BuildingClearanceVoltageLevel;
  normativeStatus: BuildingClearanceNormativeStatus;
  recommendedSolution: BuildingClearanceSolution;
  notes?: string;
}

export type SpanTracePreset =
  | 'MT_EXIST'
  | 'MT_PROJ'
  | 'MT_RETIRAR'
  | 'BT_MUX'
  | 'REDE_IP'
  | 'ESTAI';

export type SpanLabelMode = 'FULL' | 'LENGTH_ONLY' | 'VR';

export interface NetworkSpan {
  id: string;
  projectId: string;
  fromPointId: string;
  toPointId: string;
  status: PoleStatus;
  networkType: NetworkType;
  spanStyle?: SpanTracePreset;
  labelMode?: SpanLabelMode;
  cableType: string; // Combined summary, e.g. "MT: 3x1/0 AWG CAA | BT: 3x70+54,6 mm² Al Mux"
  cableMt?: string;
  cableBt?: string;
  btTopology?: 'MULTIPLEXADA' | 'CONVENCIONAL'; // Tipo de rede BT (Multiplexada ou Convencional com isolador roldana)
  lengthM: number;
  manualLengthM?: number;
  installationType?: 'AEREO' | 'SUBTERRANEO';
  pavementCutType?: PavementCutType;
  crossingType?: string;
  lowestCableHeightM?: number;
  neutralHeightM?: number;
  /** Inverte ordem paralela no traçado duplo: BT acima / MT abaixo */
  invertParallelOrder?: boolean;
  /** Encabeçamento independente na origem e no destino do vão */
  deadEndStart?: 'NONE' | 'MT' | 'BT' | 'BOTH';
  deadEndEnd?: 'NONE' | 'MT' | 'BT' | 'BOTH';
  /** Ponto de controle Bézier quadrático em UTM para cabos/dutos curvos */
  curveControlUtm?: { easting: number; northing: number };
  /** Vértices intermediários opcionais em UTM */
  curveVerticesUtm?: Array<{ easting: number; northing: number }>;
  isOpenEnded?: boolean;
  startCoord?: {
    lat: number;
    lng: number;
    easting: number;
    northing: number;
  };
  endCoord?: {
    lat: number;
    lng: number;
    easting: number;
    northing: number;
  };
  openEndLabel?: string;
  vegetationInterference?: 'SEM_INTERFERENCIA' | 'PODA_LEVE' | 'PODA_PESADA_SUPRESSAO';
  buildingClearance?: BuildingClearanceAssessment;
  notes?: string;
  createdAt: string;
}

export interface CroquiAnnotation {
  id: string;
  projectId: string;
  type: 'TEXT' | 'DIMENSION' | 'NORTH_ARROW';
  lat: number;
  lng: number;
  utmE?: number;
  utmN?: number;
  lat2?: number;
  lng2?: number;
  text: string;
  colorHex: string;
  fontSize?: number;
  sizeTag?: 'P' | 'M' | 'G';
  isManuallyPositioned?: boolean;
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
  municipality?: string;
  technicianName?: string;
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
  dataUrl: string; // Full watermarked JPEG base64 (or preview URL)
  thumbnailDataUrl: string; // Resized JPEG base64 for fast lists and KMZ
  localFileUri?: string; // URI persistida em Directory.Data no Android nativo
  fileName?: string; // Nome do arquivo físico em Directory.Data/havoc_media/<serviceId>/<fileName>
  relativePath?: string; // Ex.: havoc_media/<serviceId>/<fileName>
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
  localFileUri?: string;
  fileName?: string;
  relativePath?: string;
  displayUrl?: string;
  projectId?: string;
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

export type CroquiBasemapMode =
  | 'SATELLITE'
  | 'CAD_CLEAN'
  | 'DUAL_SPLIT'
  | 'STREETS_CAD'
  | 'PURE_GRID';

export type VectorDrawingLayer =
  | 'MEIO_FIO_RUA'
  | 'EDIFICACAO_LOTE'
  | 'CERCA_DIVISA'
  | 'ANOTACAO';

export type VectorDrawingTool = 'POLYLINE' | 'FREEHAND' | 'LINE' | 'POLYGON';

export interface VectorDrawingPoint {
  easting: number;
  northing: number;
  lat: number;
  lng: number;
}

export interface VectorDrawingStroke {
  id: string;
  projectId: string;
  tool: VectorDrawingTool;
  layer: VectorDrawingLayer;
  colorHex: string;
  strokeWidth: number;
  dashStyle?: 'SOLID' | 'DASHED';
  closed?: boolean;
  label?: string;
  points: VectorDrawingPoint[];
  createdAt: string;
}

export interface TechnicalSectionRecord {
  id: string;
  projectId: string;
  label: string;
  startEasting: number;
  startNorthing: number;
  endEasting: number;
  endNorthing: number;
  lengthM: number;
  corridorWidthM: number;
  samples: Array<{ distM: number; elevationM: number; label?: string }>;
  notes?: string;
  createdAt: string;
}

export type HighwayCrossingProfilePointRole =
  | 'CERCA_LADO_1'
  | 'POSTE_LADO_1'
  | 'BORDA_PISTA_1'
  | 'EIXO_RODOVIA'
  | 'BORDA_PISTA_2'
  | 'CERCA_LADO_2'
  | 'CUSTOM';

export type HighwayProfileInputMode =
  | 'GPS_RTK'
  | 'MANUAL'
  | 'TOTAL_STATION_PRORDR';

export interface HighwayProfilePoint {
  id?: string;
  role: HighwayCrossingProfilePointRole;
  order: number;
  label: string;
  lat: number;
  lng: number;
  easting: number;
  northing: number;
  elevationM: number;
  distFromStartM: number;
  poleCode?: string;
  structureCode?: string;
  lowestCableHeightM?: number;
  captureSource: HighwayProfileInputMode;
  prordrRowId?: string;
}

export interface HighwayPrordrSightRow {
  id: string;
  stationCode: string;
  instrumentHeightM: number;
  targetCode: string;
  sightKind: 'RE' | 'VANTE';
  hzDms: string;
  zenithDms: string;
  fsM: number;
  fmM: number;
  fiM: number;
  horizontalDistM: number;
  signedDistFromStationM: number;
  deltaZM: number;
  elevationM: number;
  lowestCableHeightM?: number;
  poleCode?: string;
  structureCode?: string;
}

export interface HighwayTransversalProfile {
  id: string;
  name: string;
  linkedPointIds: string[];
  inputMode: HighwayProfileInputMode;
  cableSagM: number;
  minRequiredRoadClearanceM: number;
  terrainOnly?: boolean;
  stationCode?: string;
  stationElevationM?: number;
  stationInstrumentHeightM?: number;
  stationCableHeightM?: number;
  points: HighwayProfilePoint[];
  prordrRows?: HighwayPrordrSightRow[];
}

export interface HighwayOccupationRecord {
  id: string;
  projectId: string;
  highwayName: string;
  authority: 'DER-MG' | 'DNIT' | 'MUNICIPAL';
  concessionaire?: string;
  kmStart: string;
  kmEnd: string;
  roadWidthM: number;
  shoulderWidthM: number;
  domainStripWidthM: number;
  occupationLengthM: number;
  side: 'ESQUERDO' | 'DIREITO' | 'AMBOS';
  axisOffsetM: number;
  crossingProfilePoints?: HighwayProfilePoint[];
  transversalProfiles?: HighwayTransversalProfile[];
  cableSagM?: number;
  axisClearanceM?: number;
  minRequiredRoadClearanceM?: number;
  isRoadClearanceCompliant?: boolean;
  linkedPointIds: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type LtTrackPointRole =
  | 'FASE_LATERAL_1'
  | 'EIXO_CENTRAL'
  | 'FASE_LATERAL_2'
  | 'CUSTOM';

export interface LtTrackPoint {
  id?: string;
  role: LtTrackPointRole;
  order: number;
  label: string;
  ltGroup?: string;
  description?: string;
  lat: number;
  lng: number;
  easting: number;
  northing: number;
  elevationM: number;
  distFromTrack1M: number;
  ltCableHeightM: number;
  distCableHeightM: number;
  verticalClearanceM: number;
  captureSource: 'GPS_RTK' | 'MANUAL' | 'TOTAL_STATION_PRORDR';
  prordrRowId?: string;
}

export interface LtPrordrSightRow {
  id: string;
  stationCode: string;
  instrumentHeightM: number;
  targetCode: string;
  sightKind: 'RE' | 'VANTE';
  ltGroup?: string;
  description?: string;
  hzDms: string;
  zenithDms: string;
  fsM: number;
  fmM: number;
  fiM: number;
  horizontalDistM: number;
  signedDistFromStationM: number;
  deltaZM: number;
  elevationM: number;
  ltCableHeightM: number;
  distCableHeightM: number;
}

export interface LtCrossingLineGroup {
  id: string;
  name: string;
  voltageKv: 69 | 138 | 230 | 345 | 500;
}

export interface TransmissionCrossingRecord {
  id: string;
  projectId: string;
  ltName: string;
  concessionaire?: string;
  ltVoltageKv: 69 | 138 | 230 | 345 | 500;
  ltGroups?: LtCrossingLineGroup[];
  distNetworkType: 'MT_13_8' | 'MT_24_2' | 'BT';
  distCircuitStatus?: 'EXISTENTE' | 'PROJETADA';
  ltStripWidthM?: number;
  ltTrackPoints?: LtTrackPoint[];
  distOriginPointId?: string;
  distDestinationPointId?: string;
  distPrevPointId?: string;
  distNextPointId?: string;
  extraPolePointIds?: string[];
  distHeightCalculatedFromPole?: boolean;
  ltPointIds?: string[];
  trackInputMode?: 'GPS_RTK' | 'MANUAL' | 'TOTAL_STATION_PRORDR';
  stationCode?: string;
  stationElevationM?: number;
  stationInstrumentHeightM?: number;
  prordrRows?: LtPrordrSightRow[];
  ltLowerCableHeightM: number;
  distCableHeightM: number;
  crossingAngleDeg: number;
  towerDistLeftM: number;
  towerDistRightM: number;
  hasGrounding: boolean;
  hasGuyWire: boolean;
  minRequiredClearanceM: number;
  actualClearanceM: number;
  isCompliant: boolean;
  linkedPointIds: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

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
  photoFileName?: string;
  photoRelativePath?: string;
  photoLocalFileUri?: string;
  photos?: AttachedPhoto[];
  aiAnalysis?: TreeAiAnalysis;
  notes: string;
  createdAt: string;
  updatedAt?: string;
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
  /** Lado da edificação em relação ao eixo da rede (detecção automática por produto vetorial ou manual) */
  ladoEdificacao?: 'ESQUERDO' | 'DIREITO';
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
  ladoRamal?: RamalSide;
  distanciaMeters?: number;
  pontaleteM?: number;
  norm?: 'ND-5.1' | 'ND-5.2';
  condicaoDeslocamento?: RamalDisplacementCondition;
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
  regionLabel?: string;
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

export type PrordrSightKind = 'RE' | 'VANTE_ESTACAO' | 'VANTE_IRRADIACAO';

export interface PrordrFieldbook {
  id: string;
  name: string;
  initialStationElevationM?: number;
  propagateElevations?: boolean;
  rows: PrordrTacheometricRow[];
  createdAt: string;
  updatedAt: string;
}

export interface PrordrTacheometricRow {
  id: string;
  stationCode: string;
  stationEasting: number;
  stationNorthing: number;
  stationElevationM: number;
  instrumentHeightM: number;
  targetCode: string;
  sightKind: PrordrSightKind;
  azimuthDeg: number;
  hzDeg: number;
  hzDms: string;
  zenithDeg: number;
  zenithDms: string;
  fsM: number;
  fmM: number;
  fiM: number;
  horizontalDistM: number;
  deltaZM: number;
  targetEasting: number;
  targetNorthing: number;
  targetElevationM: number;
  deflectionDeg?: number;
  isStationChange?: boolean;
  description: string;
  notes: string;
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
  tabletRamSaverMode?: boolean;
  gpsEnabled?: boolean; // true = GPS ATIVO (padrão); false = GPS INATIVO (Modo Escritório)
  cachedWeather?: WeatherSnapshot;
}

export interface FenceRecord {
  id: string;
  projectId: string;
  fromPointId: string;
  toPointId: string;
  /** Optional polyline vertices (UTM) for continuous multi-point fence drawing */
  vertices?: Array<{ easting: number; northing: number }>;
  fenceType: FenceType;
  wireCount: number;
  status: PoleStatus;
  lengthM: number;
  notes?: string;
  photos?: AttachedPhoto[];
  createdAt: string;
}

export interface ManualSketchRecord {
  id: string;
  projectId: string;
  title: string;
  dataUrl: string;
  thumbnailDataUrl: string;
  linkedPointId?: string;
  linkedSpanId?: string;
  overlayEnabled: boolean;
  opacity: number;
  anchorEasting: number;
  anchorNorthing: number;
  widthM: number;
  heightM: number;
  rotationDeg: number;
  notes?: string;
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

export type CemigBlockCategory =
  | 'POSTES'
  | 'TRAFOS'
  | 'PROTECAO'
  | 'MANOBRA_IP'
  | 'REFERENCIAS';

export type CemigBlockKind =
  | 'POSTE_EXISTENTE'
  | 'POSTE_NOVO'
  | 'POSTE_RETIRAR'
  | 'POSTE_DESLOCAR'
  | 'TRAFO_MONO'
  | 'TRAFO_TRIFASICO'
  | 'TRAFO_EXCLUSIVO'
  | 'CHAVE_FUSIVEL'
  | 'CHAVE_FACA'
  | 'RELIGADOR'
  | 'SECCIONAMENTO_BT'
  | 'MEDICAO_BIT'
  | 'PARA_RAIOS_MT'
  | 'PARA_RAIOS_BT'
  | 'ATERRAMENTO'
  | 'ESTAI_ANCORA'
  | 'ESTAI_CONTRA_POSTE'
  | 'LUMINARIA_LED'
  | 'SETA_NORTE'
  | 'FLUXO_CIRCUITO'
  | 'EDIFICACAO'
  | 'ARVORE'
  | 'TORRE_LT'
  | 'CAIXA_PASSAGEM_CAD'
  | 'CONCRETAGEM'
  | 'ATERRAMENTO_TEMPORARIO'
  | 'ANCORA'
  | 'SECCIONADOR'
  | 'ESTAI_DUPLO'
  | 'ESTAI_CRUZ'
  | 'FIM_REDE_R'
  | 'FIM_REDE_R1'
  | 'FIM_REDE_R2'
  | 'FIM_REDE_S2'
  | 'FLY_TAP_MT'
  | 'FLY_TAP_BT'
  | 'FLY_TAP_MT_BT';

export interface PlacedCemigBlock {
  id: string;
  projectId: string;
  kind: CemigBlockKind;
  status: PoleStatus;
  label?: string;
  labelOffsetX?: number;
  labelOffsetY?: number;
  easting: number;
  northing: number;
  lat: number;
  lng: number;
  rotationDeg: number;
  scale: number;
  kva?: number;
  powerW?: number;
  createdAt: string;
  updatedAt: string;
}

export type NetworkCrossingLevel = 'MT' | 'BT';
export type NetworkCrossingStatus = 'EXISTENTE' | 'IMPLANTAR' | 'RETIRAR';

export interface NetworkCrossingPhasePoint {
  id: string;
  order: number;
  label: string;
  lat: number;
  lng: number;
  easting: number;
  northing: number;
  elevationM: number;
  distFromStartM: number;
  upperCableHeightM: number;
  lowerCableHeightM: number;
  verticalClearanceM: number;
  captureSource: 'GPS_RTK' | 'MANUAL' | 'TOTAL_STATION_PRORDR';
  prordrRowId?: string;
}

export interface NetworkCrossingPrordrSightRow {
  id: string;
  stationCode: string;
  instrumentHeightM: number;
  targetCode: string;
  sightKind: 'RE' | 'VANTE';
  hzDms: string;
  zenithDms: string;
  fsM: number;
  fmM: number;
  fiM: number;
  horizontalDistM: number;
  signedDistFromStationM: number;
  deltaZM: number;
  elevationM: number;
  upperCableHeightM: number;
  lowerCableHeightM: number;
}

export interface NetworkCrossingRecord {
  id: string;
  projectId: string;
  title: string;
  upperNetworkLevel: NetworkCrossingLevel;
  upperNetworkStatus: NetworkCrossingStatus;
  upperOriginPointId?: string;
  upperDestinationPointId?: string;
  lowerNetworkLevel: NetworkCrossingLevel;
  lowerNetworkStatus: NetworkCrossingStatus;
  lowerOriginPointId?: string;
  lowerDestinationPointId?: string;
  hasFlyTap: boolean;
  crossingAngleDeg: number;
  inputMode: 'GPS_RTK' | 'MANUAL' | 'TOTAL_STATION_PRORDR';
  stationCode?: string;
  stationElevationM?: number;
  stationInstrumentHeightM?: number;
  prordrRows?: NetworkCrossingPrordrSightRow[];
  phases: NetworkCrossingPhasePoint[];
  minRequiredClearanceM: number;
  actualClearanceM: number;
  isCompliant: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type RailwayProfilePointRole =
  | 'CERCA_LADO_1'
  | 'POSTE_LADO_1'
  | 'TRILHO'
  | 'POSTE_LADO_2'
  | 'CERCA_LADO_2'
  | 'CUSTOM';

export interface RailwayProfilePoint {
  id: string;
  role: RailwayProfilePointRole;
  order: number;
  label: string;
  railNumber?: number;
  lat: number;
  lng: number;
  easting: number;
  northing: number;
  elevationM: number;
  distFromStartM: number;
  lowestCableHeightM?: number;
  poleCode?: string;
  captureSource: 'GPS_RTK' | 'MANUAL' | 'TOTAL_STATION_PRORDR';
  prordrRowId?: string;
}

export interface RailwayPrordrSightRow {
  id: string;
  stationCode: string;
  instrumentHeightM: number;
  targetCode: string;
  role: RailwayProfilePointRole;
  sightKind: 'RE' | 'VANTE';
  hzDms: string;
  zenithDms: string;
  fsM: number;
  fmM: number;
  fiM: number;
  horizontalDistM: number;
  signedDistFromStationM: number;
  deltaZM: number;
  elevationM: number;
  lowestCableHeightM?: number;
}

export interface RailwayTransversalProfile {
  id: string;
  name: string;
  polePointIds: string[];
  inputMode: 'GPS_RTK' | 'MANUAL' | 'TOTAL_STATION_PRORDR';
  terrainOnly?: boolean;
  stationCode?: string;
  stationElevationM?: number;
  stationInstrumentHeightM?: number;
  cableSagM: number;
  minRequiredRailClearanceM: number;
  points: RailwayProfilePoint[];
  prordrRows?: RailwayPrordrSightRow[];
  notes?: string;
}

export interface RailwayCrossingRecord {
  id: string;
  projectId: string;
  railwayName: string;
  concessionaire: string;
  kmLocation: string;
  domainStripWidthM: number;
  crossingAngleDeg: number;
  profiles: RailwayTransversalProfile[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type LtParallelismPointRole =
  | 'LIMITE_FAIXA'
  | 'CABO_LATERAL_1'
  | 'CABO_LATERAL_2'
  | 'EIXO_LT'
  | 'CERCA_DIVISA'
  | 'POSTE_REDE'
  | 'CUSTOM';

export interface LtParallelismMeasurePoint {
  id: string;
  role: LtParallelismPointRole;
  order: number;
  label: string;
  distFromOriginM: number;
  elevationM: number;
  captureSource: 'MANUAL' | 'TOTAL_STATION_PRORDR';
  prordrRowId?: string;
}

export interface LtParallelismPrordrSightRow {
  id: string;
  stationCode: string;
  instrumentHeightM: number;
  targetCode: string;
  role: LtParallelismPointRole;
  sightKind: 'RE' | 'VANTE';
  hzDms: string;
  zenithDms: string;
  fsM: number;
  fmM: number;
  fiM: number;
  horizontalDistM: number;
  signedDistFromStationM: number;
  deltaZM: number;
  elevationM: number;
}

export interface LtParallelismRecord {
  id: string;
  projectId: string;
  ltName: string;
  concessionaire: string;
  ltVoltageKv: 69 | 138 | 230 | 345 | 500;
  stripWidthM: number;
  minRequiredDistM: number;
  parallelLengthM: number;
  networkType: 'MT' | 'BT' | 'MT_BT';
  networkStatus: 'EXISTENTE' | 'PROJETADA';
  startPolePointId?: string;
  endPolePointId?: string;
  poleNominalHeightM: number;
  ltPointIds?: string[];
  linkedPointIds?: string[];
  inputMode: 'MANUAL' | 'TOTAL_STATION_PRORDR';
  stationCode?: string;
  stationElevationM?: number;
  stationInstrumentHeightM?: number;
  points: LtParallelismMeasurePoint[];
  prordrRows?: LtParallelismPrordrSightRow[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}
