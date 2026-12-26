import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import {
  Camera,
  Check,
  Compass,
  Download,
  Maximize2,
  Mic,
  MicOff,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { savePhotoToGallery } from '../utils/savePhotoToGallery';
import {
  type BuildingClearanceAssessment,
  CEMIG_COLORS,
  type CounterPoleTieType,
  type CrossarmCondition,
  type CurbAlignment,
  type ElevationSource,
  type EquipmentSide,
  type FenceAiAnalysis,
  type FenceRecord,
  type FenceType,
  type FieldPhoto,
  type GnssFixQuality,
  type GuyingAnchor,
  type GuyWireType,
  type IpInterventionType,
  type IpSupportType,
  type LiveTelemetry,
  type LuminaireArmSize,
  type NetworkSpan,
  type PointPhotoRef,
  type PoleAiAnalysis,
  type PolePathology,
  type PolePhysicalCondition,
  type PoleStatus,
  type PoleType,
  type PrBtSide,
  type Project,
  type ServiceDropRecord,
  type SpecialEquipmentType,
  type StructureConfig,
  type SurveyPoint,
  type SurveyorProfile,
  type SwitchType,
  type TransformerCategory,
  type WatermarkMeta,
} from '../types/models';
import {
  CEMIG_BT_CONVENTIONAL_STRUCTURE_CODES,
  CEMIG_BT_MULTIPLEXED_STRUCTURE_CODES,
  INSPECTION_QUICK_TAGS,
  IP_SUPPORT_OPTIONS,
  formatIpSupportLabel,
  resolvePoleServiceDropItems,
  searchCemigStructures,
} from '../lib/cemigNormsCatalog';
import {
  LUMINAIRE_ARM_OPTIONS,
  NO_STRUCTURE_LABEL,
  NO_STRUCTURE_VALUE,
  formatCleanLuminaireBalloon,
  formatCroquiIpInterventionTags,
  formatCroquiLuminaireTag,
  formatLuminaireArmFullLabel,
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
  isNoStructureValue,
  resolveLuminaireArmCode,
  resolvePointGuyingAnchors,
} from '../lib/remoCemigFormatting';
import {
  CABLE_TBD_OPTION_LABEL,
  CABLE_TBD_VALUE,
  CEMIG_BT_CABLE_PRESETS,
  CEMIG_MT_CABLE_PRESETS,
  formatCableForReport,
  isCableToBeDefined,
} from '../lib/spanCables';
import { latLngToUtm, utmDistanceM, utmToLatLng } from '../lib/coords';
import {
  computeVertexDeflections,
  validateAllPoleAngles,
} from '../lib/deflectionAndSummary';
import {
  extractPoleReplicationTemplate,
  parsePointCodeNumber,
} from '../lib/fieldReplication';
import { HybridComboInput } from './HybridComboInput';
import {
  BuildingClearanceFormSection,
  createDefaultBuildingClearance,
} from './BuildingClearanceFormSection';
import { formatFixQualityLabel } from '../lib/manualCapture';
import {
  formatPhotoSequenceLabel,
  readFileAsDataUrl,
} from '../lib/photoAttachments';
import {
  getCachedReverseGeocodeCity,
  isPlaceholderMunicipality,
  resolveProjectMunicipality,
  reverseGeocodeCity,
} from '../lib/reverseGeocode';
import {
  parseVoiceCroquiCommand,
  type ParsedVoiceCommand,
} from '../lib/voiceParser';
import { startHybridSpeechRecognition } from '../lib/voiceRecognitionService';
import {
  PHOTO_KIND_TAGS,
  type PhotoKindTag,
  buildStandardizedPhotoFileName,
  captureHighResFromStream,
  captureNativePhotoToMediaDir,
  enqueuePhotoProcessing,
  openMaxResCameraStream,
  persistPhotoBytesToMediaDir,
} from '../lib/nativeCameraService';
import { SurveyorProfileTab } from './SurveyorProfileTab';
import {
  generateSimulatedPolePhoto,
  renderWatermarkedPhoto,
} from '../lib/watermark';
import { analyzeFencePhoto, analyzePolePhoto } from '../lib/cemigRag';
import {
  formatFenceLabel,
  GuyWireSymbol,
  SwitchSymbol,
  TransformerSymbol,
} from './CroquiSymbols';

interface PointCaptureModalProps {
  isOpen: boolean;
  project: Project;
  telemetry: LiveTelemetry;
  existingPoint?: SurveyPoint | null;
  initialLatLng?: {
    lat: number;
    lng: number;
    elevation?: number;
    fixQuality?: GnssFixQuality;
    accuracyM?: number;
    elevationSource?: ElevationSource;
  } | null;
  nextSequenceNumber: number;
  existingPhotos: FieldPhoto[];
  allPoints?: SurveyPoint[];
  allSpans?: NetworkSpan[];
  onAddFence?: (fence: FenceRecord) => Promise<void>;
  surveyorProfile?: SurveyorProfile;
  onSaveSurveyorProfile?: (
    profile: SurveyorProfile,
    saveAsDefault: boolean,
  ) => Promise<void>;
  initialVoiceDraft?: ParsedVoiceCommand | null;
  geminiApiKey?: string;
  tabletRamSaverMode?: boolean;
  sunlightMode: boolean;
  lastPointTemplate?: SurveyPoint | null;
  repeatLastPoleContinuous?: boolean;
  onToggleRepeatLastPoleContinuous?: (enabled: boolean) => void;
  linkedServiceDrops?: ServiceDropRecord[];
  onManageRamais?: (pointId: string) => void;
  onClose: () => void;
  onBeforeNativeCamera?: (pointId: string, lat: number, lng: number) => Promise<void>;
  onImmediatePhotoCaptured?: (
    draftPoint: SurveyPoint,
    newPhoto: FieldPhoto,
    photoRef: PointPhotoRef,
  ) => Promise<void>;
  onSavePoint: (
    point: SurveyPoint,
    newPhotos: FieldPhoto[],
    deletedPhotoIds: string[],
  ) => Promise<void>;
}

const HEIGHT_LOAD_PRESETS = [
  '10/150',
  '10/300',
  '11/300',
  '11/600',
  '12/600',
  '12/1000',
  '13/1000',
];

function resolvePhotoPreviewSrc(ph: FieldPhoto): string {
  if (ph.localFileUri && Capacitor.isNativePlatform()) {
    return Capacitor.convertFileSrc(ph.localFileUri);
  }
  return ph.dataUrl || ph.localFileUri || ph.thumbnailDataUrl || '';
}

function resolvePhotoFullSrc(ph: FieldPhoto): string {
  if (ph.localFileUri && Capacitor.isNativePlatform()) {
    return Capacitor.convertFileSrc(ph.localFileUri);
  }
  return ph.dataUrl || ph.localFileUri || ph.thumbnailDataUrl || '';
}

export const PointCaptureModal: React.FC<PointCaptureModalProps> = ({
  isOpen,
  project,
  telemetry,
  existingPoint,
  initialLatLng,
  nextSequenceNumber,
  existingPhotos,
  allPoints = [],
  allSpans = [],
  onAddFence,
  surveyorProfile,
  onSaveSurveyorProfile,
  initialVoiceDraft,
  geminiApiKey,
  tabletRamSaverMode = false,
  sunlightMode,
  lastPointTemplate = null,
  repeatLastPoleContinuous = false,
  onToggleRepeatLastPoleContinuous,
  linkedServiceDrops = [],
  onManageRamais,
  onClose,
  onBeforeNativeCamera,
  onImmediatePhotoCaptured,
  onSavePoint,
}) => {
  const seq = existingPoint?.sequenceNumber ?? nextSequenceNumber;
  const [pointId] = useState<string>(
    () => existingPoint?.id ?? `pt-${Date.now()}`,
  );
  const defaultCode =
    existingPoint?.code ?? `PT-${String(seq).padStart(3, '0')}`;
  const initialTemplate = useMemo(
    () =>
      !existingPoint &&
      !initialVoiceDraft &&
      repeatLastPoleContinuous &&
      lastPointTemplate
        ? extractPoleReplicationTemplate(lastPointTemplate)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const initLat = existingPoint?.lat ?? initialLatLng?.lat ?? telemetry.lat;
  const initLng = existingPoint?.lng ?? initialLatLng?.lng ?? telemetry.lng;
  const computedUtm = latLngToUtm(initLat, initLng, project.utmZone);
  const initUtm = {
    easting: existingPoint?.easting ?? computedUtm.easting,
    northing: existingPoint?.northing ?? computedUtm.northing,
    zone: existingPoint?.utmZone ?? computedUtm.zone,
    hemisphere: existingPoint?.utmHemisphere ?? computedUtm.hemisphere,
  };
  const initElev =
    existingPoint?.elevation ?? initialLatLng?.elevation ?? telemetry.elevation;
  const resolvedFixQuality: GnssFixQuality =
    existingPoint?.fixQuality ??
    initialLatLng?.fixQuality ??
    telemetry.fixQuality;
  const resolvedAccuracyM =
    existingPoint?.accuracyM ??
    initialLatLng?.accuracyM ??
    telemetry.accuracyM;
  const resolvedElevSource: ElevationSource =
    existingPoint?.elevationSource ??
    initialLatLng?.elevationSource ??
    telemetry.elevationSource;

  const [code, setCode] = useState(
    existingPoint?.code ??
      (initialVoiceDraft?.pointNumber
        ? `PT-${String(initialVoiceDraft.pointNumber).padStart(3, '0')}`
        : defaultCode),
  );
  const [status, setStatus] = useState<PoleStatus>(
    existingPoint?.status ??
      initialVoiceDraft?.status ??
      initialTemplate?.status ??
      'IMPLANTAR',
  );
  const [poleType, setPoleType] = useState<PoleType>(
    existingPoint?.poleType ??
      initialVoiceDraft?.poleType ??
      initialTemplate?.poleType ??
      'CIRCULAR',
  );
  const [isConcreted, setIsConcreted] = useState<boolean>(
    Boolean(existingPoint?.isConcreted),
  );
  const [poleHeightM, setPoleHeightM] = useState<number | ''>(() => {
    const initType =
      existingPoint?.poleType ??
      initialVoiceDraft?.poleType ??
      initialTemplate?.poleType ??
      'CIRCULAR';
    if (initType === 'NAO_DEFINIDO' || initType === 'PONTO_TOPOGRAFICO') {
      return existingPoint?.poleHeightM ?? initialTemplate?.poleHeightM ?? '';
    }
    if (existingPoint) {
      return typeof existingPoint.poleHeightM === 'number' &&
        existingPoint.poleHeightM > 0
        ? existingPoint.poleHeightM
        : '';
    }
    if (initialTemplate) {
      return initialTemplate.poleHeightM ?? '';
    }
    return initialVoiceDraft?.poleHeightM ?? 11;
  });
  const [poleLoadDaN, setPoleLoadDaN] = useState<number | ''>(() => {
    const initType =
      existingPoint?.poleType ??
      initialVoiceDraft?.poleType ??
      initialTemplate?.poleType ??
      'CIRCULAR';
    if (
      initType === 'NAO_DEFINIDO' ||
      initType === 'PONTO_TOPOGRAFICO' ||
      initType === 'ORNAMENTAL' ||
      initType === 'PADRAO_ENTRADA' ||
      initType === 'CAIXA_PASSAGEM'
    ) {
      return '';
    }
    if (initType === 'ACO') {
      return typeof existingPoint?.poleLoadDaN === 'number' && existingPoint.poleLoadDaN > 0
        ? existingPoint.poleLoadDaN
        : initialTemplate?.poleLoadDaN && initialTemplate.poleLoadDaN > 0
          ? initialTemplate.poleLoadDaN
          : '';
    }
    if (existingPoint) {
      return typeof existingPoint.poleLoadDaN === 'number' && existingPoint.poleLoadDaN > 0
        ? existingPoint.poleLoadDaN
        : '';
    }
    if (initialTemplate) {
      return initialTemplate.poleLoadDaN && initialTemplate.poleLoadDaN > 0
        ? initialTemplate.poleLoadDaN
        : '';
    }
    return initialVoiceDraft?.poleLoadDaN ?? 300;
  });
  const [buildingClearance, setBuildingClearance] = useState<BuildingClearanceAssessment>(
    existingPoint?.buildingClearance ?? createDefaultBuildingClearance(),
  );
  const [structureMt, setStructureMt] = useState(
    existingPoint
      ? existingPoint.structureMt ?? ''
      : initialVoiceDraft?.structureMt ??
          initialTemplate?.structureMt ??
          'N1',
  );
  const [structureMtSecondary, setStructureMtSecondary] = useState(
    existingPoint?.structureMtSecondary ??
      initialTemplate?.structureMtSecondary ??
      '',
  );
  const [structureBt, setStructureBt] = useState(
    existingPoint
      ? existingPoint.structureBt ?? ''
      : initialVoiceDraft?.structureBt ??
          initialTemplate?.structureBt ??
          'SI-1',
  );
  const [structureBtSecondary, setStructureBtSecondary] = useState(
    existingPoint?.structureBtSecondary ??
      initialTemplate?.structureBtSecondary ??
      '',
  );
  const [plannedCable, setPlannedCable] = useState(
    existingPoint?.plannedCable ?? '',
  );
  const [transformerKva, setTransformerKva] = useState<string>(
    existingPoint?.transformerKva
      ? String(existingPoint.transformerKva)
      : initialVoiceDraft?.transformerKva
        ? String(initialVoiceDraft.transformerKva)
        : '',
  );
  const [luminaireType, setLuminaireType] = useState(
    existingPoint?.luminaireType ??
      initialVoiceDraft?.luminaireType ??
      initialTemplate?.luminaireType ??
      'LED 150W',
  );
  const [luminaireCode, setLuminaireCode] = useState(
    existingPoint?.luminaireCode ?? '',
  );
  const [luminairePhase, setLuminairePhase] = useState<'AB' | 'AC' | 'BC' | 'FN' | ''>(
    existingPoint?.luminairePhase ?? '',
  );
  const [luminaireModel, setLuminaireModel] = useState(
    existingPoint?.luminaireModel ??
      initialTemplate?.luminaireModel ??
      'LED Viária',
  );
  const [luminaireStatus, setLuminaireStatus] = useState<PoleStatus>(
    existingPoint?.luminaireStatus ??
      initialVoiceDraft?.status ??
      initialTemplate?.luminaireStatus ??
      'IMPLANTAR',
  );
  const [luminairePowerW, setLuminairePowerW] = useState<number>(
    existingPoint?.luminairePowerW ??
      initialVoiceDraft?.luminairePowerW ??
      initialTemplate?.luminairePowerW ??
      150,
  );
  const [luminaireArmSize, setLuminaireArmSize] = useState<LuminaireArmSize>(() =>
    existingPoint
      ? resolveLuminaireArmCode(existingPoint)
      : initialTemplate?.luminaireArmSize ?? 'C',
  );
  const [luminaireArm, setLuminaireArm] = useState(
    existingPoint?.luminaireArm ??
      initialTemplate?.luminaireArm ??
      'Braço Curto (C)',
  );
  const [ipInterventionType, setIpInterventionType] = useState<IpInterventionType>(
    existingPoint?.ipInterventionType ??
      initialTemplate?.ipInterventionType ??
      'MANTER',
  );
  const [luminaireNewModel, setLuminaireNewModel] = useState(
    existingPoint?.luminaireNewModel ??
      initialTemplate?.luminaireNewModel ??
      'LED Viária',
  );
  const [luminaireNewPowerW, setLuminaireNewPowerW] = useState<number>(
    existingPoint?.luminaireNewPowerW ??
      initialTemplate?.luminaireNewPowerW ??
      100,
  );
  const [luminaireNewType, setLuminaireNewType] = useState(
    existingPoint?.luminaireNewType ??
      initialTemplate?.luminaireNewType ??
      '',
  );
  const [luminaireNewArmSize, setLuminaireNewArmSize] = useState<LuminaireArmSize>(
    () =>
      existingPoint?.luminaireNewArmSize ??
      initialTemplate?.luminaireNewArmSize ??
      'C',
  );
  const [luminaireNewArm, setLuminaireNewArm] = useState(
    existingPoint?.luminaireNewArm ??
      initialTemplate?.luminaireNewArm ??
      'Braço Curto (C)',
  );
  const [luminaireNewCode, setLuminaireNewCode] = useState(
    existingPoint?.luminaireNewCode ??
      initialTemplate?.luminaireNewCode ??
      '',
  );
  const [structureSearch, setStructureSearch] = useState('');
  const [structureCategoryFilter, setStructureCategoryFilter] = useState<
    'ALL' | 'COMPACTA' | 'BECO' | 'RURAL' | 'URBANA'
  >('ALL');
  const [guyingAnchors, setGuyingAnchors] = useState<GuyingAnchor[]>(() =>
    existingPoint ? resolvePointGuyingAnchors(existingPoint) : [],
  );
  const [isCounterPole, setIsCounterPole] = useState<boolean>(
    Boolean(existingPoint?.isCounterPole),
  );
  const [counterPoleTargetId, setCounterPoleTargetId] = useState<string>(
    existingPoint?.counterPoleTargetId ?? '',
  );
  const [counterPoleTieType, setCounterPoleTieType] =
    useState<CounterPoleTieType>(
      existingPoint?.counterPoleTieType ?? 'CRUZETA_A_POSTE',
    );
  const [ladoPrBt, setLadoPrBt] = useState<PrBtSide | undefined>(
    existingPoint?.ladoPrBt,
  );
  const [ladoChaveFusivel, setLadoChaveFusivel] = useState<EquipmentSide | undefined>(
    existingPoint?.ladoChaveFusivel,
  );
  const [ladoChaveFaca, setLadoChaveFaca] = useState<EquipmentSide | undefined>(
    existingPoint?.ladoChaveFaca,
  );
  const [poleRotationDeg, setPoleRotationDeg] = useState<number>(
    existingPoint?.rotationDeg ?? existingPoint?.blockRotationDeg ?? 0,
  );
  const [displacementTargetPointId, setDisplacementTargetPointId] = useState<string>(
    existingPoint?.displacementTargetPointId ?? '',
  );
  const [displacementReason, setDisplacementReason] = useState<string>(
    existingPoint?.displacementReason ?? '',
  );
  const [transformerNumber, setTransformerNumber] = useState(
    existingPoint?.transformerNumber ?? '',
  );
  const [transformerOwnership, setTransformerOwnership] = useState<'CEMIG' | 'PARTICULAR'>(
    existingPoint?.transformerOwnership ?? 'CEMIG',
  );
  const [transformerCode, setTransformerCode] = useState(
    existingPoint?.transformerCode ?? '',
  );
  const [switchRating, setSwitchRating] = useState(
    existingPoint?.switchRating ?? '',
  );
  const [resultantEffortDaN, setResultantEffortDaN] = useState(
    existingPoint?.resultantEffortDaN != null
      ? String(existingPoint.resultantEffortDaN)
      : '',
  );
  const [removalReason, setRemovalReason] = useState(
    existingPoint?.removalReason ?? '',
  );
  const [roadAxisOffsetM, setRoadAxisOffsetM] = useState(
    existingPoint?.roadAxisOffsetM != null
      ? String(existingPoint.roadAxisOffsetM)
      : '',
  );
  const [guyWire, setGuyWire] = useState(
    existingPoint?.guyWire ?? initialVoiceDraft?.guyWire ?? '',
  );
  const [guyWireType, setGuyWireType] = useState<GuyWireType | ''>(
    existingPoint?.guyWireType ??
      initialVoiceDraft?.guyWireType ??
      (existingPoint?.guyWire?.toLowerCase().includes('subsolo')
        ? 'SUBSOLO_PASSEIO'
        : existingPoint?.guyWire
          ? 'ANCORA_SOLO'
          : ''),
  );
  const [hasSurgeArrester, setHasSurgeArrester] = useState<boolean>(
    existingPoint?.hasSurgeArrester ??
      initialVoiceDraft?.hasSurgeArrester ??
      false,
  );
  const [switchType, setSwitchType] = useState<SwitchType | ''>(
    existingPoint?.switchType ?? initialVoiceDraft?.switchType ?? '',
  );
  const [grounding, setGrounding] = useState(
    existingPoint?.grounding ?? initialVoiceDraft?.grounding ?? false,
  );
  const [groundingMt, setGroundingMt] = useState<boolean>(
    existingPoint?.groundingMt ?? false,
  );
  const [groundingLayout, setGroundingLayout] = useState<'LADO_A_LADO' | 'SEPARADO'>(
    existingPoint?.groundingLayout ?? 'LADO_A_LADO',
  );
  const [groundingMtSide, setGroundingMtSide] = useState<EquipmentSide | undefined>(
    existingPoint?.groundingMtSide,
  );
  const [groundingBtSide, setGroundingBtSide] = useState<EquipmentSide | undefined>(
    existingPoint?.groundingBtSide,
  );
  // 5-Block Guided Inspection & Structural Condition State
  const [heightLoadLegible, setHeightLoadLegible] = useState<boolean>(
    existingPoint?.heightLoadLegible ??
      initialVoiceDraft?.heightLoadLegible ??
      initialTemplate?.heightLoadLegible ??
      true,
  );
  const [structureConfig, setStructureConfig] = useState<StructureConfig>(
    existingPoint?.structureConfig ??
      initialVoiceDraft?.structureConfig ??
      initialTemplate?.structureConfig ??
      'PASSANTE',
  );
  const [physicalCondition, setPhysicalCondition] =
    useState<PolePhysicalCondition>(
      existingPoint?.physicalCondition ??
        initialVoiceDraft?.physicalCondition ??
        initialTemplate?.physicalCondition ??
        'BOM_ESTADO',
    );
  const [crossarmCondition, setCrossarmCondition] =
    useState<CrossarmCondition>(
      existingPoint?.crossarmCondition ??
        initialVoiceDraft?.crossarmCondition ??
        initialTemplate?.crossarmCondition ??
        'BOA',
    );
  const [curbAlignment, setCurbAlignment] = useState<CurbAlignment>(
    existingPoint?.curbAlignment ??
      initialVoiceDraft?.curbAlignment ??
      initialTemplate?.curbAlignment ??
      'ALINHADO',
  );
  const [curbOffsetM, setCurbOffsetM] = useState<string>(
    existingPoint?.curbOffsetM != null
      ? String(existingPoint.curbOffsetM)
      : initialVoiceDraft?.curbOffsetM != null
        ? String(initialVoiceDraft.curbOffsetM)
        : '',
  );
  const [curbCorrectionDirection, setCurbCorrectionDirection] = useState<string>(
    existingPoint?.curbCorrectionDirection ??
      initialVoiceDraft?.curbCorrectionDirection ??
      '',
  );
  const [pathologies, setPathologies] = useState<PolePathology[]>(
    existingPoint?.pathologies ?? initialVoiceDraft?.pathologies ?? [],
  );
  const [transformerCategory, setTransformerCategory] =
    useState<TransformerCategory>(
      existingPoint?.transformerCategory ??
        initialVoiceDraft?.transformerCategory ??
        'NORMAL',
    );
  const [transformerPhase, setTransformerPhase] = useState<'MONOFASICO' | 'TRIFASICO'>(
    existingPoint?.transformerPhase ??
      initialVoiceDraft?.transformerPhase ??
      'TRIFASICO',
  );
  const [specialEquipment, setSpecialEquipment] = useState<
    SpecialEquipmentType[]
  >(
    existingPoint?.specialEquipment ??
      initialVoiceDraft?.specialEquipment ??
      [],
  );
  const [hasSurgeArresterBt, setHasSurgeArresterBt] = useState<boolean>(
    existingPoint?.hasSurgeArresterBt ??
      initialVoiceDraft?.hasSurgeArresterBt ??
      false,
  );
  const [hasBtSectioning, setHasBtSectioning] = useState<boolean>(
    existingPoint?.hasBtSectioning ??
      initialVoiceDraft?.hasBtSectioning ??
      false,
  );
  const [btSectioningSpanId, setBtSectioningSpanId] = useState<string>(
    existingPoint?.btSectioningSpanId ?? '',
  );
  const [btSectioningLabel, setBtSectioningLabel] = useState<
    'NONE' | 'SECCIONAMENTO BT' | 'CONECTAR BT'
  >(existingPoint?.btSectioningLabel ?? 'NONE');
  const [hasDeadEndArrows, setHasDeadEndArrows] = useState<boolean>(
    existingPoint?.hasDeadEndArrows ??
      initialTemplate?.hasDeadEndArrows ??
      false,
  );
  const [elevation, setElevation] = useState<number>(initElev);
  const [coordLat, setCoordLat] = useState<number>(initLat);
  const [coordLng, setCoordLng] = useState<number>(initLng);
  const [coordEasting, setCoordEasting] = useState<number>(initUtm.easting);
  const [coordNorthing, setCoordNorthing] = useState<number>(initUtm.northing);
  const [showManualCoordPanel, setShowManualCoordPanel] = useState<boolean>(
    resolvedFixQuality === 'MANUAL_SATELITE' && resolvedElevSource === 'MANUAL',
  );
  const [steelPoleBase, setSteelPoleBase] = useState<
    'ENGASTADA' | 'FLANGEADA' | 'NAO_SE_APLICA'
  >(
    existingPoint?.steelPoleBase ??
      initialTemplate?.steelPoleBase ??
      'ENGASTADA',
  );
  const [ornamentalModel, setOrnamentalModel] = useState<string>(
    existingPoint?.ornamentalModel ??
      initialTemplate?.ornamentalModel ??
      '',
  );
  const [ipSupportType, setIpSupportType] = useState<IpSupportType | ''>(
    existingPoint?.ipSupportType ?? initialTemplate?.ipSupportType ?? '',
  );
  const [ipLuminaireQty, setIpLuminaireQty] = useState<number>(
    existingPoint?.ipLuminaireQty ?? initialTemplate?.ipLuminaireQty ?? 1,
  );
  const [selectedPhotoTag, setSelectedPhotoTag] = useState<PhotoKindTag>('Geral');
  const shootingLockRef = useRef(false);
  const [inspectionTags, setInspectionTags] = useState<string[]>(
    existingPoint?.inspectionTags ?? [],
  );

  const applyLastPoleTemplate = () => {
    if (!lastPointTemplate) return;
    const tpl = extractPoleReplicationTemplate(lastPointTemplate);
    setStatus(tpl.status);
    setPoleType(tpl.poleType);
    setIsConcreted(Boolean(lastPointTemplate.isConcreted));
    setPoleHeightM(tpl.poleHeightM ?? '');
    setPoleLoadDaN(
      tpl.poleLoadDaN && tpl.poleLoadDaN > 0 ? tpl.poleLoadDaN : '',
    );
    if (tpl.heightLoadLegible !== undefined) {
      setHeightLoadLegible(tpl.heightLoadLegible);
    }
    if (tpl.steelPoleBase) setSteelPoleBase(tpl.steelPoleBase);
    if (tpl.ornamentalModel !== undefined) {
      setOrnamentalModel(tpl.ornamentalModel);
    }
    if (tpl.structureMt !== undefined) setStructureMt(tpl.structureMt);
    setStructureMtSecondary(tpl.structureMtSecondary ?? '');
    if (tpl.structureBt !== undefined) setStructureBt(tpl.structureBt);
    setStructureBtSecondary(tpl.structureBtSecondary ?? '');
    if (tpl.structureConfig) setStructureConfig(tpl.structureConfig);
    if (tpl.hasDeadEndArrows !== undefined) {
      setHasDeadEndArrows(tpl.hasDeadEndArrows);
    }
    setIpSupportType(tpl.ipSupportType ?? '');
    if (tpl.luminaireType !== undefined) setLuminaireType(tpl.luminaireType);
    if (tpl.luminaireModel !== undefined) setLuminaireModel(tpl.luminaireModel);
    if (tpl.luminairePowerW !== undefined) setLuminairePowerW(tpl.luminairePowerW);
    if (tpl.luminaireArm !== undefined) setLuminaireArm(tpl.luminaireArm);
    if (tpl.luminaireArmSize) setLuminaireArmSize(tpl.luminaireArmSize);
    if (tpl.luminaireStatus) setLuminaireStatus(tpl.luminaireStatus);
    if (tpl.ipInterventionType) setIpInterventionType(tpl.ipInterventionType);
    if (tpl.luminaireNewType !== undefined) setLuminaireNewType(tpl.luminaireNewType);
    if (tpl.luminaireNewModel !== undefined) setLuminaireNewModel(tpl.luminaireNewModel);
    if (tpl.luminaireNewPowerW !== undefined) setLuminaireNewPowerW(tpl.luminaireNewPowerW);
    if (tpl.luminaireNewArm !== undefined) setLuminaireNewArm(tpl.luminaireNewArm);
    if (tpl.luminaireNewArmSize) setLuminaireNewArmSize(tpl.luminaireNewArmSize);
    if (tpl.luminaireNewCode !== undefined) setLuminaireNewCode(tpl.luminaireNewCode);
    if (tpl.ipLuminaireQty !== undefined) setIpLuminaireQty(tpl.ipLuminaireQty);
    if (tpl.physicalCondition) setPhysicalCondition(tpl.physicalCondition);
    if (tpl.crossarmCondition) setCrossarmCondition(tpl.crossarmCondition);
    if (tpl.curbAlignment) setCurbAlignment(tpl.curbAlignment);
  };

  const deflectionInfo = useMemo(() => {
    if (!existingPoint || allPoints.length === 0 || allSpans.length === 0) {
      return undefined;
    }
    return computeVertexDeflections(allPoints, allSpans).get(pointId);
  }, [existingPoint, allPoints, allSpans, pointId]);

  const angleValidation = useMemo(() => {
    if (!existingPoint || allPoints.length === 0 || allSpans.length === 0) {
      return undefined;
    }
    const simulatedPoints = allPoints.map((p) =>
      p.id === pointId
        ? {
            ...p,
            structureMt: isNoStructureValue(structureMt)
              ? structureMt.trim()
                ? NO_STRUCTURE_VALUE
                : undefined
              : structureMt.trim(),
            structureMtSecondary: isNoStructureValue(structureMtSecondary)
              ? undefined
              : structureMtSecondary.trim(),
            structureBt: isNoStructureValue(structureBt)
              ? structureBt.trim()
                ? NO_STRUCTURE_VALUE
                : undefined
              : structureBt.trim(),
            structureBtSecondary: isNoStructureValue(structureBtSecondary)
              ? undefined
              : structureBtSecondary.trim(),
            guyingAnchors,
          }
        : p,
    );
    return validateAllPoleAngles(simulatedPoints, allSpans).get(pointId);
  }, [
    existingPoint,
    allPoints,
    allSpans,
    pointId,
    structureMt,
    structureMtSecondary,
    structureBt,
    structureBtSecondary,
    guyingAnchors,
  ]);

  const handleEditLatLng = (nextLat: number, nextLng: number) => {
    setCoordLat(nextLat);
    setCoordLng(nextLng);
    if (Number.isFinite(nextLat) && Number.isFinite(nextLng)) {
      const utm = latLngToUtm(nextLat, nextLng, initUtm.zone);
      setCoordEasting(Number(utm.easting.toFixed(3)));
      setCoordNorthing(Number(utm.northing.toFixed(3)));
    }
  };

  const handleEditUtm = (nextE: number, nextN: number) => {
    setCoordEasting(nextE);
    setCoordNorthing(nextN);
    if (Number.isFinite(nextE) && Number.isFinite(nextN) && nextE > 100000 && nextN > 1000000) {
      const ll = utmToLatLng(nextE, nextN, initUtm.zone, initUtm.hemisphere);
      setCoordLat(Number(ll.lat.toFixed(7)));
      setCoordLng(Number(ll.lng.toFixed(7)));
    }
  };
  const [notes, setNotes] = useState(
    existingPoint?.notes ?? initialVoiceDraft?.notes ?? '',
  );
  const [modalTab, setModalTab] = useState<'POINT' | 'SURVEYOR'>('POINT');
  const [voicePartialText, setVoicePartialText] = useState('');
  const stopVoiceRef = useRef<(() => void) | null>(null);

  // Photos & Camera + Refs sincronizadas contra stale closure
  const [photos, setPhotos] = useState<FieldPhoto[]>(existingPhotos);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const latestPhotosRef = useRef<FieldPhoto[]>(photos);
  const deletedIdsRef = useRef<string[]>(deletedIds);
  latestPhotosRef.current = photos;
  deletedIdsRef.current = deletedIds;

  const commitPhotos = (updater: (prev: FieldPhoto[]) => FieldPhoto[]) => {
    setPhotos((prev) => {
      const next = updater(prev);
      latestPhotosRef.current = next;
      return next;
    });
  };

  const commitDeletedIds = (updater: (prev: string[]) => string[]) => {
    setDeletedIds((prev) => {
      const next = updater(prev);
      deletedIdsRef.current = next;
      return next;
    });
  };
  const [fullscreenPhoto, setFullscreenPhoto] = useState<FieldPhoto | null>(null);
  const [savingGalleryId, setSavingGalleryId] = useState<string | null>(null);
  const [galleryNotice, setGalleryNotice] = useState<string>('');
  const galleryNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleSavePointPhotoToGallery = async (ph: FieldPhoto, index: number) => {
    setSavingGalleryId(ph.id);
    try {
      const res = await savePhotoToGallery({
        id: ph.id,
        fileName: ph.fileName,
        dataUrl: ph.dataUrl,
        thumbnailDataUrl: ph.thumbnailDataUrl,
        relativePath: ph.relativePath,
        localFileUri: ph.localFileUri,
        projectId: ph.projectId || project.id,
        fallbackBaseName: `${code || 'PONTO'}_Foto_${index + 1}`,
      });
      setGalleryNotice(res.message);
    } catch (err) {
      setGalleryNotice(
        `Erro ao salvar na Galeria: ${err instanceof Error ? err.message : 'erro inesperado'}`,
      );
    } finally {
      setSavingGalleryId(null);
      if (galleryNoticeTimerRef.current) clearTimeout(galleryNoticeTimerRef.current);
      galleryNoticeTimerRef.current = setTimeout(() => setGalleryNotice(''), 3500);
    }
  };
  const [cameraOpen, setCameraOpen] = useState(false);
  const [burstNativeMode, setBurstNativeMode] = useState(false);
  const [burstQueue, setBurstQueue] = useState<string[]>([]);
  const [burstProcessing, setBurstProcessing] = useState(false);
  const [burstProgressText, setBurstProgressText] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [analyzingFenceId, setAnalyzingFenceId] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<PoleAiAnalysis | null>(null);
  const [fenceAiResult, setFenceAiResult] = useState<FenceAiAnalysis | null>(null);
  const [fenceTypeDraft, setFenceTypeDraft] = useState<FenceType>('FAF');
  const [fenceWiresDraft, setFenceWiresDraft] = useState<number>(5);
  const [fenceStatusDraft, setFenceStatusDraft] = useState<PoleStatus>('EXISTENTE');
  const [fenceFromId, setFenceFromId] = useState<string>(existingPoint?.id ?? '');
  const [fenceToId, setFenceToId] = useState<string>(
    () =>
      allPoints.find((p) => p.id !== existingPoint?.id)?.id ??
      allPoints[0]?.id ??
      '',
  );
  const [fenceSavedMsg, setFenceSavedMsg] = useState('');
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceInputOpen, setVoiceInputOpen] = useState(false);
  const [voiceTextCmd, setVoiceTextCmd] = useState('');
  const [voiceSummary, setVoiceSummary] = useState(
    initialVoiceDraft?.humanSummary ?? '',
  );
  const [saving, setSaving] = useState(false);
  const [detectedCity, setDetectedCity] = useState<string>(
    () => getCachedReverseGeocodeCity(coordLat, coordLng)?.formatted ?? '',
  );

  useEffect(() => {
    if (!isOpen) return;
    if (
      project.municipalityManuallyEdited ||
      !isPlaceholderMunicipality(project.municipality)
    ) {
      return;
    }
    let cancelled = false;
    void reverseGeocodeCity(coordLat, coordLng).then((res) => {
      if (!cancelled && res?.formatted) {
        setDetectedCity(res.formatted);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    coordLat,
    coordLng,
    project.municipality,
    project.municipalityManuallyEdited,
  ]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  if (!isOpen) return null;

  const buildWatermarkMeta = (
    photoIndex = photos.length,
    photoTotal = photos.length + 1,
    caption?: string,
  ): WatermarkMeta => ({
    projectName: project.name,
    pointCode: code,
    status,
    easting: coordEasting,
    northing: coordNorthing,
    utmZone: initUtm.zone,
    utmHemisphere: initUtm.hemisphere,
    elevation,
    elevationSource: resolvedElevSource,
    lat: coordLat,
    lng: coordLng,
    accuracyM: resolvedAccuracyM,
    azimuthDeg: existingPoint?.azimuthDeg ?? telemetry.headingDeg,
    capturedAt: new Date().toISOString(),
    notes,
    municipality: resolveProjectMunicipality(project) || detectedCity || undefined,
    technicianName:
      surveyorProfile?.fullName ||
      project.surveyor?.fullName ||
      project.responsibleEngineer ||
      undefined,
    photoLabel: formatPhotoSequenceLabel(code, photoIndex, photoTotal),
    caption,
  });

  const applyVoiceTranscript = (transcript: string) => {
    const parsed = parseVoiceCroquiCommand(transcript);
    if (parsed.matched && parsed.action === 'CREATE_OR_UPDATE_POINT') {
      if (parsed.status) setStatus(parsed.status);
      if (parsed.poleType) setPoleType(parsed.poleType);
      if (parsed.poleHeightM) setPoleHeightM(parsed.poleHeightM);
      if (parsed.poleLoadDaN) setPoleLoadDaN(parsed.poleLoadDaN);
      if (parsed.heightLoadLegible !== undefined) {
        setHeightLoadLegible(parsed.heightLoadLegible);
      }
      if (parsed.structureMt) setStructureMt(parsed.structureMt);
      if (parsed.structureBt) setStructureBt(parsed.structureBt);
      if (parsed.structureConfig) setStructureConfig(parsed.structureConfig);
      if (parsed.physicalCondition) setPhysicalCondition(parsed.physicalCondition);
      if (parsed.crossarmCondition) setCrossarmCondition(parsed.crossarmCondition);
      if (parsed.curbAlignment) setCurbAlignment(parsed.curbAlignment);
      if (parsed.curbOffsetM !== undefined) setCurbOffsetM(String(parsed.curbOffsetM));
      if (parsed.curbCorrectionDirection) {
        setCurbCorrectionDirection(parsed.curbCorrectionDirection);
      }
      if (parsed.pathologies && parsed.pathologies.length > 0) {
        setPathologies((prev) =>
          Array.from(new Set([...prev, ...parsed.pathologies!])),
        );
      }
      if (parsed.luminaireType) setLuminaireType(parsed.luminaireType);
      if (parsed.transformerKva) {
        setTransformerKva(String(parsed.transformerKva));
        setHasSurgeArrester(true);
      }
      if (parsed.transformerCategory) {
        setTransformerCategory(parsed.transformerCategory);
      }
      if (parsed.specialEquipment && parsed.specialEquipment.length > 0) {
        setSpecialEquipment((prev) =>
          Array.from(new Set([...prev, ...parsed.specialEquipment!])),
        );
      }
      if (parsed.transformerPhase) setTransformerPhase(parsed.transformerPhase);
      if (parsed.hasSurgeArrester) setHasSurgeArrester(true);
      if (parsed.hasSurgeArresterBt) setHasSurgeArresterBt(true);
      if (parsed.grounding) setGrounding(true);
      if (parsed.hasBtSectioning) setHasBtSectioning(true);
      if (parsed.guyWire) setGuyWire(parsed.guyWire);
      if (parsed.guyWireType) setGuyWireType(parsed.guyWireType);
      if (parsed.switchType) setSwitchType(parsed.switchType);
      setNotes((prev) =>
        prev ? `${prev} | ${transcript.trim()}` : transcript.trim(),
      );
      setVoiceSummary(parsed.humanSummary);
    } else {
      setVoiceSummary(parsed.humanSummary);
    }
  };

  const toggleVoiceCapture = async () => {
    if (voiceListening && stopVoiceRef.current) {
      stopVoiceRef.current();
      stopVoiceRef.current = null;
      setVoiceListening(false);
      return;
    }
    setVoicePartialText('');
    const stop = await startHybridSpeechRecognition({
      onListeningChange: (isOn) => setVoiceListening(isOn),
      onPartial: (txt) => {
        setVoicePartialText(txt);
        setVoiceTextCmd(txt);
      },
      onFinal: (txt) => {
        setVoicePartialText('');
        setVoiceTextCmd(txt);
        applyVoiceTranscript(txt);
      },
      onError: (msg) => {
        setVoiceInputOpen(true);
        setVoiceSummary(msg);
      },
    });
    stopVoiceRef.current = stop;
  };

  const buildDraftPoint = (
    currentPhotos: FieldPhoto[],
    currentDeletedIds: string[],
  ): SurveyPoint => {
    const now = new Date().toISOString();
    const photoRefs: PointPhotoRef[] = currentPhotos
      .filter((p) => !currentDeletedIds.includes(p.id))
      .map((p) => ({
        id: p.id,
        fileName: p.fileName || `${p.id}.jpg`,
        relativePath:
          p.relativePath || `havoc_media/${project.id}/${p.fileName || `${p.id}.jpg`}`,
        timestamp: p.createdAt,
        lat: p.watermark.lat,
        lng: p.watermark.lng,
      }));

    const firstAnchor = guyingAnchors[0];
    const resolvedGuyWireType: GuyWireType | undefined =
      (guyWireType || firstAnchor?.type) || undefined;
    const resolvedGuyWireLabel =
      guyWire.trim() ||
      (resolvedGuyWireType === 'ANCORA_SOLO'
        ? 'Estai de âncora/solo'
        : resolvedGuyWireType === 'SUBSOLO_PASSEIO'
          ? 'Estai de subsolo/passeio'
          : undefined);

    const armLabelByCode = formatLuminaireArmFullLabel(luminaireArmSize);

    const resolvedServiceDrop = existingPoint?.serviceDrop;
    const dispTargetPt =
      status === 'DESLOCAR' && displacementTargetPointId
        ? allPoints.find((p) => p.id === displacementTargetPointId)
        : undefined;
    const dispDistM = dispTargetPt
      ? Number(
          Math.hypot(
            dispTargetPt.easting - Number(coordEasting),
            dispTargetPt.northing - Number(coordNorthing),
          ).toFixed(1),
        )
      : existingPoint?.displacementDistanceM;

    const finalCode = code.trim() || defaultCode;
    const parsedCodeNum = parsePointCodeNumber(finalCode);
    const resolvedSeq = existingPoint
      ? finalCode !== existingPoint.code && parsedCodeNum !== null
        ? parsedCodeNum
        : seq
      : parsedCodeNum !== null
        ? parsedCodeNum
        : seq;

    return {
      id: pointId,
      projectId: project.id,
      code: finalCode,
      sequenceNumber: resolvedSeq,
      lat: Number(coordLat),
      lng: Number(coordLng),
      easting: Number(coordEasting),
      northing: Number(coordNorthing),
      utmZone: initUtm.zone,
      utmHemisphere: initUtm.hemisphere,
      elevation: Number(elevation),
      elevationSource: resolvedElevSource,
      accuracyM: resolvedAccuracyM,
      fixQuality: resolvedFixQuality,
      azimuthDeg: existingPoint?.azimuthDeg ?? telemetry.headingDeg,
      status,
      poleType,
      isConcreted: isConcreted || undefined,
      assemblyLocked: existingPoint?.assemblyLocked,
      poleHeightM:
        poleHeightM === '' || Number(poleHeightM) <= 0
          ? undefined
          : Number(poleHeightM),
      poleLoadDaN:
        poleType === 'NAO_DEFINIDO' ||
        poleType === 'PONTO_TOPOGRAFICO' ||
        poleType === 'ORNAMENTAL' ||
        poleType === 'PADRAO_ENTRADA' ||
        poleType === 'CAIXA_PASSAGEM' ||
        poleLoadDaN === '' ||
        Number(poleLoadDaN) <= 0
          ? null
          : Number(poleLoadDaN),
      buildingClearance: buildingClearance.enabled
        ? buildingClearance
        : undefined,
      steelPoleBase:
        poleType === 'ACO' || poleType === 'ORNAMENTAL'
          ? steelPoleBase
          : undefined,
      ornamentalModel:
        poleType === 'ORNAMENTAL' && ornamentalModel.trim()
          ? ornamentalModel.trim()
          : undefined,
      ipSupportType: ipSupportType || undefined,
      ipLuminaireQty: luminaireType.trim() ? ipLuminaireQty : undefined,
      inspectionTags: inspectionTags.length > 0 ? inspectionTags : undefined,
      heightLoadLegible,
      structureMt: isNoStructureValue(structureMt)
        ? structureMt.trim()
          ? NO_STRUCTURE_VALUE
          : undefined
        : structureMt.trim(),
      structureMtSecondary: isNoStructureValue(structureMtSecondary)
        ? undefined
        : structureMtSecondary.trim(),
      structureBt: isNoStructureValue(structureBt)
        ? structureBt.trim()
          ? NO_STRUCTURE_VALUE
          : undefined
        : structureBt.trim(),
      structureBtSecondary: isNoStructureValue(structureBtSecondary)
        ? undefined
        : structureBtSecondary.trim(),
      plannedCable: plannedCable.trim()
        ? isCableToBeDefined(plannedCable)
          ? CABLE_TBD_VALUE
          : plannedCable.trim()
        : undefined,
      structureConfig,
      physicalCondition,
      crossarmCondition,
      curbAlignment,
      curbOffsetM:
        curbAlignment === 'FORA_ALINHAMENTO' && curbOffsetM
          ? Number(curbOffsetM)
          : undefined,
      curbCorrectionDirection:
        curbAlignment === 'FORA_ALINHAMENTO' && curbCorrectionDirection.trim()
          ? curbCorrectionDirection.trim()
          : undefined,
      pathologies: pathologies.length > 0 ? pathologies : undefined,
      transformerKva: transformerKva ? Number(transformerKva) : undefined,
      transformerNumber: transformerNumber.trim() || undefined,
      transformerOwnership: transformerKva ? transformerOwnership : undefined,
      transformerPhase: transformerKva ? transformerPhase : undefined,
      transformerCategory: transformerKva ? transformerCategory : undefined,
      blockRotationDeg: poleRotationDeg,
      rotationDeg: poleRotationDeg,
      blockScale: existingPoint?.blockScale,
      specialEquipment:
        specialEquipment.length > 0 ? specialEquipment : undefined,
      hasSurgeArrester,
      hasSurgeArresterBt,
      ladoPrBt: hasSurgeArresterBt ? ladoPrBt : undefined,
      ladoChaveFusivel:
        switchType === 'CHAVE_FUSIVEL' || switchType === 'CHAVE_CAMARA_EXTINCAO'
          ? ladoChaveFusivel
          : undefined,
      ladoChaveFaca: switchType === 'CHAVE_FACA' ? ladoChaveFaca : undefined,
      hasBtSectioning,
      btSectioningSpanId:
        hasBtSectioning && btSectioningSpanId ? btSectioningSpanId : undefined,
      btSectioningLabel: hasBtSectioning ? btSectioningLabel : undefined,
      hasDeadEndArrows,
      displacementTargetPointId:
        status === 'DESLOCAR' && displacementTargetPointId
          ? displacementTargetPointId
          : undefined,
      displacementTargetCode:
        status === 'DESLOCAR' ? dispTargetPt?.code : undefined,
      displacementDistanceM: status === 'DESLOCAR' ? dispDistM : undefined,
      displacementReason:
        status === 'DESLOCAR' && displacementReason.trim()
          ? displacementReason.trim()
          : undefined,
      switchType: switchType || undefined,
      luminaireType: luminaireType.trim() || undefined,
      luminaireCode: luminaireCode.trim() || undefined,
      luminairePhase: luminairePhase || undefined,
      luminaireModel:
        luminaireType.trim() || ipInterventionType !== 'MANTER'
          ? luminaireModel
          : undefined,
      luminairePowerW:
        luminaireType.trim() || ipInterventionType !== 'MANTER'
          ? luminairePowerW
          : undefined,
      luminaireStatus:
        luminaireType.trim() || ipInterventionType !== 'MANTER'
          ? luminaireStatus
          : undefined,
      luminaireArm:
        luminaireType.trim() || ipInterventionType !== 'MANTER'
          ? luminaireArm.trim() || armLabelByCode
          : undefined,
      luminaireArmSize:
        luminaireType.trim() || ipInterventionType !== 'MANTER'
          ? luminaireArmSize
          : undefined,
      ipInterventionType:
        ipInterventionType !== 'MANTER'
          ? ipInterventionType
          : luminaireType.trim()
            ? 'MANTER'
            : undefined,
      luminaireNewType:
        ipInterventionType === 'TROCA_LUMINARIA' || ipInterventionType === 'TROCA_AMBOS'
          ? luminaireNewType.trim() ||
            `${luminaireNewModel.startsWith('VS') ? 'VS' : 'LED'} ${luminaireNewPowerW}W`
          : undefined,
      luminaireNewModel:
        ipInterventionType === 'TROCA_LUMINARIA' || ipInterventionType === 'TROCA_AMBOS'
          ? luminaireNewModel
          : undefined,
      luminaireNewPowerW:
        ipInterventionType === 'TROCA_LUMINARIA' || ipInterventionType === 'TROCA_AMBOS'
          ? luminaireNewPowerW
          : undefined,
      luminaireNewCode:
        ipInterventionType === 'TROCA_LUMINARIA' || ipInterventionType === 'TROCA_AMBOS'
          ? luminaireNewCode.trim() || undefined
          : undefined,
      luminaireNewArm:
        ipInterventionType === 'TROCA_BRACO' || ipInterventionType === 'TROCA_AMBOS'
          ? luminaireNewArm.trim() || formatLuminaireArmFullLabel(luminaireNewArmSize)
          : undefined,
      luminaireNewArmSize:
        ipInterventionType === 'TROCA_BRACO' || ipInterventionType === 'TROCA_AMBOS'
          ? luminaireNewArmSize
          : undefined,
      transformerCode: transformerCode.trim() || undefined,
      switchRating: switchRating.trim() || undefined,
      resultantEffortDaN: resultantEffortDaN
        ? Number(resultantEffortDaN)
        : undefined,
      removalReason:
        status === 'RETIRAR' && removalReason.trim()
          ? removalReason.trim()
          : undefined,
      roadAxisOffsetM: roadAxisOffsetM ? Number(roadAxisOffsetM) : undefined,
      grounding,
      groundingMt,
      groundingLayout: grounding && groundingMt ? groundingLayout : undefined,
      groundingMtSide: groundingMt ? groundingMtSide : undefined,
      groundingBtSide: grounding ? groundingBtSide : undefined,
      guyWire: resolvedGuyWireLabel,
      guyWireType: resolvedGuyWireType,
      guyWireAzimuthDeg: firstAnchor?.angleDeg ?? existingPoint?.guyWireAzimuthDeg,
      guyingAnchors: guyingAnchors.length > 0 ? guyingAnchors : undefined,
      isCounterPole: isCounterPole || undefined,
      counterPoleTargetId:
        isCounterPole && counterPoleTargetId ? counterPoleTargetId : undefined,
      counterPoleTieType:
        isCounterPole && counterPoleTargetId ? counterPoleTieType : undefined,
      serviceDrop: resolvedServiceDrop,
      photos: photoRefs.length > 0 ? photoRefs : undefined,
      notes: notes.trim(),
      createdAt: existingPoint?.createdAt ?? now,
      updatedAt: now,
    };
  };

  const shootNativeBurstShot = async () => {
    if (shootingLockRef.current) return;
    shootingLockRef.current = true;
    setCameraError('');
    try {
      await onBeforeNativeCamera?.(pointId, initLat, initLng);
      const existingFileNames = latestPhotosRef.current
        .map((p) => p.fileName)
        .filter((f): f is string => Boolean(f));
      const copied = await captureNativePhotoToMediaDir(
        project.id,
        pointId,
        initLat,
        initLng,
        undefined,
        {
          projectName: project.name,
          pointCode: code,
          photoTag: selectedPhotoTag,
          existingFileNames,
        },
      );
      if (copied) {
        const currentCount = latestPhotosRef.current.length;
        const meta = buildWatermarkMeta(currentCount, currentCount + 1);
        let finalLocalUri = copied.localFileUri;
        let finalPreviewSrc = copied.previewSrc;
        try {
          const stampedNative = await enqueuePhotoProcessing(() =>
            renderWatermarkedPhoto(copied.previewSrc, meta),
          );
          const persistedStamped = await persistPhotoBytesToMediaDir(
            project.id,
            project.name,
            copied.photoRef.fileName || `${copied.photoRef.id}.jpg`,
            stampedNative.dataUrl,
            copied.photoRef.id,
          );
          if (persistedStamped.localFileUri) {
            finalLocalUri = persistedStamped.localFileUri;
            finalPreviewSrc = Capacitor.isNativePlatform()
              ? Capacitor.convertFileSrc(persistedStamped.localFileUri)
              : persistedStamped.localFileUri;
          }
        } catch {
          // Mantém o arquivo nativo original em resolução máxima caso a WebView não consiga decodificar o URI
        }
        const finalPhotoRef: PointPhotoRef = {
          ...copied.photoRef,
          uri: finalLocalUri,
          displayUrl: finalPreviewSrc,
        };
        const newPhoto: FieldPhoto = {
          id: finalPhotoRef.id,
          projectId: project.id,
          pointId,
          dataUrl: '',
          thumbnailDataUrl: finalPreviewSrc,
          localFileUri: finalLocalUri,
          fileName: finalPhotoRef.fileName,
          relativePath: finalPhotoRef.relativePath,
          watermark: meta,
          caption: '',
          createdAt: finalPhotoRef.timestamp,
        };
        const updatedPhotos = [...latestPhotosRef.current, newPhoto];
        commitPhotos(() => updatedPhotos);
        setBurstQueue((prev) => [...prev, finalPreviewSrc]);
        const draftPoint = buildDraftPoint(updatedPhotos, deletedIdsRef.current);
        await onImmediatePhotoCaptured?.(draftPoint, newPhoto, finalPhotoRef);
      }
    } catch {
      setCameraError(
        'Não foi possível capturar foto nativa. Verifique as permissões de câmera.',
      );
    } finally {
      shootingLockRef.current = false;
    }
  };

  const startLiveCamera = async () => {
    setCameraError('');
    setBurstQueue([]);
    if (Capacitor.isNativePlatform()) {
      setBurstNativeMode(true);
      setCameraOpen(true);
      await shootNativeBurstShot();
      return;
    }
    try {
      setBurstNativeMode(false);
      const stream = await openMaxResCameraStream();
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setCameraError(
        'Câmera não disponível ou sem permissão. Use "Galeria" ou "Foto Simulada".',
      );
    }
  };

  const stopLiveCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
    setBurstNativeMode(false);
    setBurstQueue([]);
  };

  const captureFromVideo = async () => {
    const video = videoRef.current;
    if (!video) return;
    const rawDataUrl = await captureHighResFromStream(video, streamRef.current);
    setBurstQueue((prev) => [...prev, rawDataUrl]);
  };

  const finishBurstCapture = async () => {
    if (burstNativeMode) {
      // Fotos nativas já foram copiadas via Filesystem.copy e persistidas imediatamente
      stopLiveCamera();
      return;
    }
    if (burstQueue.length === 0) {
      stopLiveCamera();
      return;
    }
    setBurstProcessing(true);
    try {
      const total = burstQueue.length;
      for (let i = 0; i < total; i++) {
        setBurstProgressText(`Carimbando foto ${i + 1} de ${total}...`);
        await addStampedPhoto(burstQueue[i], i, total);
      }
      stopLiveCamera();
    } finally {
      setBurstProcessing(false);
      setBurstProgressText('');
    }
  };

  const addStampedPhoto = async (
    imageSource: string,
    indexOffset = 0,
    batchSize = 1,
  ) => {
    return enqueuePhotoProcessing(async () => {
      const idx = latestPhotosRef.current.length + indexOffset;
      const total = latestPhotosRef.current.length + batchSize;
      const meta = buildWatermarkMeta(idx, total);
      const { dataUrl, thumbnailDataUrl } = await renderWatermarkedPhoto(
        imageSource,
        meta,
      );
      const newId = `ph-${Date.now()}-${indexOffset}-${Math.random().toString(36).slice(2, 6)}`;
      const existingFileNames = latestPhotosRef.current
        .map((p) => p.fileName)
        .filter((f): f is string => Boolean(f));
      const standardizedName = buildStandardizedPhotoFileName(
        code,
        selectedPhotoTag,
        existingFileNames,
      );
      const persisted = await persistPhotoBytesToMediaDir(
        project.id,
        project.name,
        standardizedName,
        dataUrl,
        newId,
      );
      const isNative = Capacitor.isNativePlatform();
      const newPhoto: FieldPhoto = {
        id: newId,
        projectId: project.id,
        pointId,
        dataUrl: isNative && persisted.localFileUri ? '' : dataUrl,
        thumbnailDataUrl,
        localFileUri: persisted.localFileUri,
        fileName: persisted.fileName,
        relativePath: persisted.relativePath,
        watermark: meta,
        caption: '',
        createdAt: meta.capturedAt,
      };
      commitPhotos((prev) => [...prev, newPhoto]);
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const arr = Array.from(files);
    for (let i = 0; i < arr.length; i++) {
      const raw = await readFileAsDataUrl(arr[i]);
      await addStampedPhoto(raw, i, arr.length);
    }
    e.target.value = '';
  };

  const handleSimulatedPhoto = () => {
    const meta = buildWatermarkMeta(photos.length, photos.length + 1);
    const { dataUrl, thumbnailDataUrl } = generateSimulatedPolePhoto(
      meta,
      `${code} • ${poleType}${poleHeightM ? ` ${poleHeightM}m` : ''}${poleLoadDaN ? `/${poleLoadDaN}daN` : ''}${!isNoStructureValue(structureMt) ? ` • ${structureMt}` : ''}`,
    );
    const newPhoto: FieldPhoto = {
      id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      projectId: project.id,
      pointId,
      dataUrl,
      thumbnailDataUrl,
      watermark: meta,
      caption: '',
      createdAt: meta.capturedAt,
    };
    commitPhotos((prev) => [...prev, newPhoto]);
  };

  const handleAnalyzePhoto = async (photo: FieldPhoto) => {
    setAnalyzingId(photo.id);
    try {
      const analysis = await analyzePolePhoto(
        resolvePhotoFullSrc(photo),
        geminiApiKey,
        `${poleType} ${notes}`,
      );
      setAiResult(analysis);
      commitPhotos((prev) =>
        prev.map((p) => (p.id === photo.id ? { ...p, aiAnalysis: analysis } : p)),
      );
    } finally {
      setAnalyzingId(null);
    }
  };

  const handleAnalyzeFencePhoto = async (photo: FieldPhoto) => {
    setAnalyzingFenceId(photo.id);
    setFenceSavedMsg('');
    try {
      const analysis = await analyzeFencePhoto(
        resolvePhotoFullSrc(photo),
        geminiApiKey,
        notes,
      );
      setFenceAiResult(analysis);
      setFenceTypeDraft(analysis.fenceType);
      setFenceWiresDraft(analysis.wireCount);
      if (!fenceFromId && allPoints.length > 0) {
        setFenceFromId(existingPoint?.id ?? allPoints[0].id);
      }
      if (!fenceToId && allPoints.length > 1) {
        const second =
          allPoints.find((p) => p.id !== (existingPoint?.id ?? allPoints[0].id)) ??
          allPoints[1];
        setFenceToId(second.id);
      }
    } finally {
      setAnalyzingFenceId(null);
    }
  };

  const handleLinkDetectedFence = async () => {
    if (!onAddFence || !fenceFromId || !fenceToId || fenceFromId === fenceToId) {
      return;
    }
    const pA = allPoints.find((p) => p.id === fenceFromId);
    const pB = allPoints.find((p) => p.id === fenceToId);
    const lengthM =
      pA && pB ? Number(utmDistanceM(pA, pB).toFixed(2)) : 0;
    const label = formatFenceLabel(fenceTypeDraft, fenceWiresDraft);
    await onAddFence({
      id: `fence-${Date.now()}`,
      projectId: project.id,
      fromPointId: fenceFromId,
      toPointId: fenceToId,
      fenceType: fenceTypeDraft,
      wireCount: fenceWiresDraft,
      status: fenceStatusDraft,
      lengthM,
      notes: fenceAiResult?.observations,
      createdAt: new Date().toISOString(),
    });
    setFenceSavedMsg(`Cerca ${label} vinculada entre ${pA?.code ?? '?'} e ${pB?.code ?? '?'}!`);
  };

  const applyAiToPoint = (analysis: PoleAiAnalysis) => {
    setPoleType(analysis.poleType);
    if (analysis.poleHeightM) setPoleHeightM(analysis.poleHeightM);
    if (analysis.poleLoadDaN) setPoleLoadDaN(analysis.poleLoadDaN);
    if (analysis.suggestedStructureMt) setStructureMt(analysis.suggestedStructureMt);
    if (analysis.suggestedStructureBt) setStructureBt(analysis.suggestedStructureBt);
    if (analysis.transformerKva) setTransformerKva(String(analysis.transformerKva));
    if (analysis.luminaire) setLuminaireType(analysis.luminaire);
    setNotes((prev) =>
      prev ? `${prev} | IA: ${analysis.observations}` : analysis.observations,
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const currentPhotos = latestPhotosRef.current;
      const currentDeletedIds = deletedIdsRef.current;
      const point = buildDraftPoint(currentPhotos, currentDeletedIds);
      await onSavePoint(point, currentPhotos, currentDeletedIds);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const cardBg = sunlightMode
    ? 'bg-white text-slate-900 border-slate-300'
    : 'bg-slate-900 text-slate-100 border-slate-700';
  const inputBg = sunlightMode
    ? 'bg-slate-50 border-slate-300 text-slate-900'
    : 'bg-slate-950 border-slate-700 text-slate-100';

  const modalNode = (
    <div
      data-havoc-modal="true"
      className="havoc-modal-backdrop"
    >
      <div
        className={`w-full sm:max-w-2xl rounded-2xl border flex flex-col ${cardBg}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700/60">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold text-base flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-500" />
                {existingPoint ? `Editar ${existingPoint.code}` : `Novo Ponto (${code})`}
              </h2>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                  resolvedFixQuality === 'MANUAL_SATELITE'
                    ? 'bg-purple-500/20 text-purple-300 border-purple-400/50'
                    : resolvedFixQuality === 'RTK_FIXED'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/50'
                      : 'bg-sky-500/20 text-sky-300 border-sky-400/50'
                }`}
              >
                {formatFixQualityLabel(resolvedFixQuality)}
              </span>
              {deflectionInfo && (
                <span
                  className="px-2 py-0.5 rounded-full text-[10px] font-black bg-cyan-500/20 text-cyan-300 border border-cyan-400/50"
                  title={`${deflectionInfo.classification} • Sugestão: ${deflectionInfo.suggestedStructureMt}`}
                >
                  Defl. {deflectionInfo.deflectionDeg.toFixed(1)}° • {deflectionInfo.suggestedStructureMt}
                </span>
              )}
              <button
                type="button"
                onClick={() => setShowManualCoordPanel((v) => !v)}
                className={`px-2 py-0.5 rounded-full text-[10px] font-black border flex items-center gap-1 ${
                  showManualCoordPanel
                    ? 'bg-sky-500 text-slate-950 border-sky-300'
                    : 'bg-slate-800 text-sky-300 border-sky-500/40'
                }`}
              >
                <Compass className="w-3 h-3" />
                Coord. Manual
              </button>
            </div>
            <p className="text-[11px] font-mono opacity-75">
              SIRGAS 2000 {initUtm.zone}
              {initUtm.hemisphere}: E {coordEasting.toFixed(2)}m | N{' '}
              {coordNorthing.toFixed(2)}m | Z {elevation.toFixed(2)}m | ±{resolvedAccuracyM.toFixed(2)}m
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopVoiceRef.current?.();
              stopLiveCamera();
              onClose();
            }}
            className="p-2 rounded-lg hover:bg-slate-800/60"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-Tabs: Ponto & Notas vs Topógrafo Responsável */}
        <div className="px-4 py-2 border-b border-slate-700/50 flex gap-2 bg-slate-950/30">
          <button
            type="button"
            onClick={() => setModalTab('POINT')}
            className={`px-3 py-1.5 rounded-lg text-xs font-black border transition ${
              modalTab === 'POINT'
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'border-slate-700 opacity-75'
            }`}
          >
            Ponto &amp; Notas Técnicas
          </button>
          <button
            type="button"
            onClick={() => setModalTab('SURVEYOR')}
            className={`px-3 py-1.5 rounded-lg text-xs font-black border transition ${
              modalTab === 'SURVEYOR'
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'border-slate-700 opacity-75'
            }`}
          >
            Topógrafo Responsável
          </button>
        </div>

        {modalTab === 'SURVEYOR' ? (
          <div className="overflow-y-auto havoc-scroll p-4 flex-1">
            <SurveyorProfileTab
              initialProfile={surveyorProfile ?? project.surveyor}
              sunlightMode={sunlightMode}
              onSaveProfile={async (prof, saveDef) => {
                await onSaveSurveyorProfile?.(prof, saveDef);
              }}
            />
          </div>
        ) : (
        <form
          onSubmit={handleSave}
          className="overflow-y-auto havoc-scroll p-4 space-y-4 flex-1"
        >
          {/* Replicação Rápida do Último Poste */}
          {!existingPoint && lastPointTemplate && (
            <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="space-y-0.5">
                <div className="font-black text-sky-300">
                  Replicação Rápida ({lastPointTemplate.code})
                </div>
                <div className="text-[10px] opacity-80">
                  Copia material, altura/esforço, estrutura MT/BT, situação e IP mantendo o próximo ID ({code}).
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={applyLastPoleTemplate}
                  className="px-2.5 py-1 rounded-lg bg-sky-500 text-slate-950 font-black text-[11px]"
                >
                  Repetir Último Poste ({lastPointTemplate.code})
                </button>
                {onToggleRepeatLastPoleContinuous && (
                  <button
                    type="button"
                    onClick={() =>
                      onToggleRepeatLastPoleContinuous(!repeatLastPoleContinuous)
                    }
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-black ${
                      repeatLastPoleContinuous
                        ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                        : 'border-slate-600 text-slate-300'
                    }`}
                  >
                    Repetir Contínuo: {repeatLastPoleContinuous ? 'ON' : 'OFF'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Voice Quick-Fill Bar */}
          <div className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-bold text-purple-300">
                Preenchimento Rápido por Voz (PT-BR)
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleVoiceCapture}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 border ${
                    voiceListening
                      ? 'bg-rose-600 text-white border-rose-400 animate-pulse'
                      : 'bg-purple-600 text-white border-purple-400'
                  }`}
                >
                  {voiceListening ? (
                    <>
                      <MicOff className="w-3.5 h-3.5" />
                      Ouvindo...
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      Ditar Ficha
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setVoiceInputOpen((v) => !v)}
                  className="px-2 py-1 rounded-lg text-[10px] font-bold border border-purple-400/40 text-purple-200"
                >
                  {voiceInputOpen ? 'Ocultar Texto' : 'Digitar Comando'}
                </button>
              </div>
            </div>
            {voiceInputOpen && (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={voiceTextCmd}
                  onChange={(e) => setVoiceTextCmd(e.target.value)}
                  placeholder='Ex: "Poste circular 11-300 existente, estrutura N1"'
                  className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs ${inputBg}`}
                />
                <button
                  type="button"
                  onClick={() => applyVoiceTranscript(voiceTextCmd)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                >
                  Aplicar
                </button>
              </div>
            )}
            {voiceListening && (
              <div className="text-[11px] font-bold px-2.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/50 text-rose-200 animate-pulse">
                Ouvindo... {voicePartialText || 'Fale as especificações do poste'}
              </div>
            )}
            {voiceSummary && (
              <div className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                ✓ {voiceSummary}
              </div>
            )}
          </div>

          {/* CEMIG Status Color Selector */}
          <div>
            <label className="text-xs font-bold uppercase tracking-wider opacity-75 block mb-1.5">
              Situação / Cor Padrão CEMIG (ND 3.2)
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['IMPLANTAR', 'EXISTENTE', 'RETIRAR', 'DESLOCAR'] as PoleStatus[]).map(
                (st) => {
                  const spec = CEMIG_COLORS[st];
                  const active = status === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatus(st)}
                      style={{
                        borderColor: active ? spec.hex : undefined,
                        backgroundColor: active ? `${spec.hex}25` : undefined,
                      }}
                      className={`py-2.5 px-2 rounded-xl border-2 text-xs font-bold flex flex-col items-center gap-1 transition ${
                        active ? '' : 'border-slate-700 opacity-70'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full"
                        style={{ backgroundColor: spec.hex }}
                      />
                      <span>{st}</span>
                    </button>
                  );
                },
              )}
            </div>
            {status === 'RETIRAR' && (
              <input
                type="text"
                value={removalReason}
                onChange={(e) => setRemovalReason(e.target.value)}
                placeholder="Motivo retirada (ex.: Poste retirado deteriorado)"
                className={`mt-2 w-full rounded-lg border border-emerald-500/40 px-2.5 py-1.5 text-xs ${inputBg}`}
              />
            )}
            {status === 'DESLOCAR' && (() => {
              const curE = Number(coordEasting) || 0;
              const curN = Number(coordNorthing) || 0;
              const targetPt = allPoints.find((p) => p.id === displacementTargetPointId);
              const distPreview = targetPt
                ? Math.hypot(
                    targetPt.easting - curE,
                    targetPt.northing - curN,
                  )
                : null;
              return (
                <div className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2 text-xs">
                  <div className="text-[10px] font-black uppercase text-amber-300">
                    Deslocamento de Poste (Seta Giratória + Destino Vinculado)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-bold opacity-80">
                        Ponto / Poste de Destino
                      </label>
                      <select
                        value={displacementTargetPointId}
                        onChange={(e) => {
                          const tid = e.target.value;
                          setDisplacementTargetPointId(tid);
                          const tp = allPoints.find((p) => p.id === tid);
                          if (tp) {
                            const deg = Math.round(
                              (Math.atan2(-(tp.northing - curN), tp.easting - curE) *
                                180) /
                                Math.PI,
                            );
                            setPoleRotationDeg(((deg % 360) + 360) % 360);
                          }
                        }}
                        className={`mt-1 w-full rounded-lg border px-2 py-1.5 text-xs ${inputBg}`}
                      >
                        <option value="">Selecionar poste de destino...</option>
                        {allPoints
                          .filter((p) => p.id !== existingPoint?.id)
                          .map((p) => {
                            const d = Math.hypot(
                              p.easting - curE,
                              p.northing - curN,
                            );
                            return (
                              <option key={p.id} value={p.id}>
                                {p.code} ({p.status}) — {d.toFixed(1)}m
                              </option>
                            );
                          })}
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold opacity-80">
                        Direção / Motivo do Deslocamento
                      </label>
                      <input
                        type="text"
                        value={displacementReason}
                        onChange={(e) => setDisplacementReason(e.target.value)}
                        placeholder="Ex.: Alinhamento meio-fio / garagem"
                        className={`mt-1 w-full rounded-lg border px-2 py-1.5 text-xs ${inputBg}`}
                      />
                    </div>
                  </div>
                  {targetPt && distPreview !== null && (
                    <div className="text-[11px] font-black text-amber-300">
                      DESLOCAR → {targetPt.code} ({distPreview.toFixed(1).replace('.', ',')}m)
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] font-bold opacity-80 mr-1">
                      Seta: {poleRotationDeg}°
                    </span>
                    {([-45, -15, 15, 45, 90] as const).map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() =>
                          setPoleRotationDeg((d) => (((d + delta) % 360) + 360) % 360)
                        }
                        className="px-2 py-1 rounded border border-slate-700 bg-slate-950 font-mono text-[10px] hover:border-amber-400"
                      >
                        {delta > 0 ? `+${delta}°` : `${delta}°`}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* ID, Elevation & Pole Type */}
          {/* BLOCO 1 — IDENTIFICAÇÃO E PORTE */}
          <div className="rounded-xl border border-slate-700/70 p-3 space-y-2.5 bg-slate-950/25">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-amber-400">
                1. Identificação e Porte do Poste
              </span>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="opacity-75 font-semibold">Alt./Esforço Legível?</span>
                {(
                  [
                    [true, 'Sim'],
                    [false, 'Não'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => setHeightLoadLegible(val)}
                    className={`px-2 py-0.5 rounded font-bold border ${
                      heightLoadLegible === val
                        ? val
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                          : 'border-rose-500 bg-rose-500/20 text-rose-300'
                        : 'border-slate-700 opacity-65'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div>
                <label className="text-[11px] font-semibold opacity-75">ID Ponto</label>
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className={`mt-1 w-full rounded-lg border px-2.5 py-2 text-xs font-mono font-bold ${inputBg}`}
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold opacity-75">Cota Z (m)</label>
                <input
                  type="number"
                  step="0.01"
                  value={elevation}
                  onChange={(e) => setElevation(Number(e.target.value))}
                  className={`mt-1 w-full rounded-lg border px-2.5 py-2 text-xs font-mono ${inputBg}`}
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold opacity-75">Tipo</label>
                <select
                  value={poleType}
                  onChange={(e) => {
                    const nextType = e.target.value as PoleType;
                    setPoleType(nextType);
                    if (
                      nextType === 'NAO_DEFINIDO' ||
                      nextType === 'PONTO_TOPOGRAFICO'
                    ) {
                      setPoleHeightM('');
                      setPoleLoadDaN('');
                    } else if (
                      nextType === 'ACO' ||
                      nextType === 'ORNAMENTAL' ||
                      nextType === 'PADRAO_ENTRADA' ||
                      nextType === 'CAIXA_PASSAGEM'
                    ) {
                      if (poleHeightM === '') setPoleHeightM(11);
                      setPoleLoadDaN('');
                      if (nextType === 'ACO') {
                        setCrossarmCondition('NAO_SE_APLICA');
                      }
                    } else {
                      if (poleHeightM === '') setPoleHeightM(11);
                      if (poleLoadDaN === '') setPoleLoadDaN(300);
                    }
                  }}
                  className={`mt-1 w-full rounded-lg border px-2 py-2 text-xs ${inputBg}`}
                >
                  <option value="NAO_DEFINIDO">Não definido (A definir em projeto)</option>
                  <option value="CIRCULAR">Circular</option>
                  <option value="DUPLO_T">Duplo T (DT)</option>
                  <option value="ACO">Aço IP (4–12m)</option>
                  <option value="ORNAMENTAL">Ornamental IP</option>
                  <option value="PADRAO_ENTRADA">Padrão Entrada (QM/CM)</option>
                  <option value="CAIXA_PASSAGEM">Caixa Passagem (CP)</option>
                  <option value="MADEIRA">Madeira</option>
                  <option value="METALICO">Metálico</option>
                  <option value="FIBRA">Fibra</option>
                  <option value="PONTO_TOPOGRAFICO">Topográfico</option>
                </select>
              </div>
              {poleType !== 'PONTO_TOPOGRAFICO' && (
                <div>
                  <label className="text-[11px] font-semibold opacity-75">
                    Altura (opcional)
                  </label>
                  <select
                    value={poleHeightM === '' ? '' : String(poleHeightM)}
                    onChange={(e) =>
                      setPoleHeightM(
                        e.target.value === '' ? '' : Number(e.target.value),
                      )
                    }
                    className={`mt-1 w-full rounded-lg border px-2 py-2 text-xs font-mono ${inputBg}`}
                  >
                    <option value="">Não definida (opcional)</option>
                    {[4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map((h) => (
                      <option key={h} value={h}>
                        {h} m
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {poleType !== 'NAO_DEFINIDO' &&
                poleType !== 'PONTO_TOPOGRAFICO' &&
                poleType !== 'ORNAMENTAL' &&
                poleType !== 'PADRAO_ENTRADA' &&
                poleType !== 'CAIXA_PASSAGEM' && (
                  <div>
                    <label className="text-[11px] font-semibold opacity-75">Esforço (daN)</label>
                    <select
                      value={poleLoadDaN === '' ? '' : String(poleLoadDaN)}
                      onChange={(e) =>
                        setPoleLoadDaN(
                          e.target.value === '' ? '' : Number(e.target.value),
                        )
                      }
                      className={`mt-1 w-full rounded-lg border px-2 py-2 text-xs font-mono ${inputBg}`}
                    >
                      <option value="">Não se aplica</option>
                      {[150, 200, 300, 400, 600, 800, 1000, 1500, 2000].map((l) => (
                        <option key={l} value={l}>
                          {l} daN
                        </option>
                      ))}
                    </select>
                  </div>
                )}
            </div>

            {poleType !== 'PONTO_TOPOGRAFICO' &&
              poleType !== 'CAIXA_PASSAGEM' &&
              poleType !== 'PADRAO_ENTRADA' && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setIsConcreted((v) => !v)}
                    className={`w-full sm:w-auto px-3 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-2 transition ${
                      isConcreted
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                        : 'border-slate-700 bg-slate-950/60 opacity-80 hover:border-slate-500'
                    }`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] font-black ${
                        isConcreted
                          ? 'bg-emerald-500 border-emerald-300 text-slate-950'
                          : 'border-slate-600'
                      }`}
                    >
                      {isConcreted ? '✓' : ''}
                    </span>
                    Concretagem de Poste (anel radial CAD CEMIG)
                  </button>
                </div>
              )}

            {(poleType === 'ACO' || poleType === 'ORNAMENTAL') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="text-[10px] font-semibold opacity-75">
                    Fixação do Poste de Aço / Ornamental
                  </label>
                  <div className="mt-1 flex gap-1.5">
                    {(['ENGASTADA', 'FLANGEADA', 'NAO_SE_APLICA'] as const).map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setSteelPoleBase(b)}
                        className={`flex-1 py-1.5 rounded-lg border text-[11px] font-bold ${
                          steelPoleBase === b
                            ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                            : 'border-slate-700 text-slate-300'
                        }`}
                      >
                        {b === 'ENGASTADA'
                          ? 'Engastada'
                          : b === 'FLANGEADA'
                            ? 'Flangeada'
                            : 'Não se aplica'}
                      </button>
                    ))}
                  </div>
                </div>
                {poleType === 'ORNAMENTAL' && (
                  <div>
                    <label className="text-[10px] font-semibold opacity-75">
                      Modelo Ornamental / Cônico
                    </label>
                    <input
                      type="text"
                      value={ornamentalModel}
                      onChange={(e) => setOrnamentalModel(e.target.value)}
                      placeholder="Ex: Telecônico Curvo, Republicano..."
                      className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs ${inputBg}`}
                    />
                  </div>
                )}
              </div>
            )}

            {showManualCoordPanel && (
              <div className="rounded-xl border border-sky-500/50 bg-sky-500/10 p-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-black text-sky-300">
                  <span className="flex items-center gap-1">
                    <Compass className="w-3.5 h-3.5" />
                    Coordenada Manual Bidirecional (SIRGAS 2000 UTM {initUtm.zone}{initUtm.hemisphere} ↔ Lat/Lon)
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div>
                    <label className="text-[10px] opacity-75">UTM Este (X / m)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={coordEasting}
                      onChange={(e) =>
                        handleEditUtm(Number(e.target.value), coordNorthing)
                      }
                      className={`mt-0.5 w-full rounded-lg border px-2 py-1.5 font-mono text-xs ${inputBg}`}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] opacity-75">UTM Norte (Y / m)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={coordNorthing}
                      onChange={(e) =>
                        handleEditUtm(coordEasting, Number(e.target.value))
                      }
                      className={`mt-0.5 w-full rounded-lg border px-2 py-1.5 font-mono text-xs ${inputBg}`}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] opacity-75">Latitude (°)</label>
                    <input
                      type="number"
                      step="0.000001"
                      value={coordLat}
                      onChange={(e) =>
                        handleEditLatLng(Number(e.target.value), coordLng)
                      }
                      className={`mt-0.5 w-full rounded-lg border px-2 py-1.5 font-mono text-xs ${inputBg}`}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] opacity-75">Longitude (°)</label>
                    <input
                      type="number"
                      step="0.000001"
                      value={coordLng}
                      onChange={(e) =>
                        handleEditLatLng(coordLat, Number(e.target.value))
                      }
                      className={`mt-0.5 w-full rounded-lg border px-2 py-1.5 font-mono text-xs ${inputBg}`}
                    />
                  </div>
                </div>
              </div>
            )}
            {poleType !== 'NAO_DEFINIDO' &&
              poleType !== 'PONTO_TOPOGRAFICO' &&
              poleType !== 'ACO' &&
              poleType !== 'ORNAMENTAL' &&
              poleType !== 'PADRAO_ENTRADA' &&
              poleType !== 'CAIXA_PASSAGEM' && (
                <div className="flex flex-wrap gap-1">
                  {HEIGHT_LOAD_PRESETS.map((p) => {
                    const active = `${poleHeightM}/${poleLoadDaN}` === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          const [h, l] = p.split('/').map(Number);
                          setPoleHeightM(h);
                          setPoleLoadDaN(l);
                        }}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                          active
                            ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                            : 'border-slate-700 opacity-70'
                        }`}
                      >
                        {p}
                      </button>
                    );
                  })}
                </div>
              )}
          </div>

          {/* BLOCO 2 — ESTRUTURA DA REDE (MT / BT + PASSANTE / ENCABEÇADA) */}
          <div className="rounded-xl border border-slate-700/70 p-3 space-y-2.5 bg-slate-950/25">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-sky-400">
                2. Estrutura da Rede (MT / BT)
              </span>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {(
                  [
                    ['PASSANTE', 'Passante'],
                    ['ENCABECADA', 'Encabeçada'],
                  ] as const
                ).map(([cfg, lbl]) => (
                  <button
                    key={cfg}
                    type="button"
                    onClick={() => setStructureConfig(cfg)}
                    className={`px-2.5 py-0.5 rounded-lg font-bold border ${
                      structureConfig === cfg
                        ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                        : 'border-slate-700 opacity-70'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setHasDeadEndArrows((v) => !v)}
                  className={`px-2.5 py-0.5 rounded-lg font-bold border ${
                    hasDeadEndArrows
                      ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                      : 'border-slate-700 opacity-70'
                  }`}
                  title="Desenha setas de encabeçamento encostadas no poste (automático também em CE2/CE3/CE4/SI4/N4/M4)"
                >
                  Encabeçamento de Rede {hasDeadEndArrows ? '✓' : ''}
                </button>
              </div>
            </div>

            {angleValidation?.exceedsLimit && (
              <div className="rounded-lg border border-amber-500/60 bg-amber-500/15 p-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-200">
                <div>
                  <b>⚠ Alerta de Ângulo:</b> {angleValidation.message}{' '}
                  <span className="opacity-90">{angleValidation.recommendation}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStructureMt(angleValidation.measuredAngleDeg > 30 ? 'N4' : 'N2');
                    setStructureBt(angleValidation.measuredAngleDeg > 30 ? 'SI-4' : 'SI-2');
                    if (angleValidation.measuredAngleDeg > 30) {
                      setStructureConfig('ENCABECADA');
                      setHasDeadEndArrows(true);
                    }
                  }}
                  className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 font-black text-[10px]"
                >
                  Aplicar Reforço ({angleValidation.measuredAngleDeg > 30 ? 'N4/SI-4' : 'N2/SI-2'})
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] font-semibold opacity-75">
                  Estrutura MT (ND 2.1 / 2.2 / 2.7 / 2.9 / 3.2)
                </label>
                <HybridComboInput
                  value={
                    structureMt === NO_STRUCTURE_VALUE
                      ? NO_STRUCTURE_LABEL
                      : structureMt
                  }
                  onChange={(v) => {
                    if (isNoStructureValue(v)) {
                      setStructureMt(v.trim() ? NO_STRUCTURE_VALUE : '');
                      setStructureMtSecondary('');
                    } else {
                      setStructureMt(v);
                    }
                  }}
                  placeholder="CE1, CEN3, CEN4, BJ, BECO, U1..U4..."
                  options={[
                    {
                      value: NO_STRUCTURE_VALUE,
                      label: NO_STRUCTURE_LABEL,
                      description:
                        'Sem estrutura MT neste poste (omitido no croqui e relatórios)',
                    },
                    ...searchCemigStructures(
                      structureSearch,
                      structureCategoryFilter,
                    )
                      .filter((item) => item.category !== 'BT')
                      .map((item) => ({
                        value: item.code,
                        label: `${item.code} (${item.norm})`,
                        description: item.description,
                      })),
                  ]}
                  className="mt-1"
                />
                <div className="flex items-center gap-1 mt-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setStructureMt(NO_STRUCTURE_VALUE);
                      setStructureMtSecondary('');
                    }}
                    className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                      isNoStructureValue(structureMt)
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 text-slate-300 hover:border-amber-400'
                    }`}
                  >
                    {NO_STRUCTURE_LABEL}
                  </button>
                  {(
                    [
                      ['ALL', 'Todas'],
                      ['COMPACTA', 'Compacta'],
                      ['BECO', 'Beco'],
                      ['RURAL', 'Rural'],
                      ['URBANA', 'Urbana'],
                    ] as const
                  ).map(([cat, lbl]) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setStructureCategoryFilter(cat)}
                      className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                        structureCategoryFilter === cat
                          ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                          : 'border-slate-700 text-slate-400'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1 mt-1 max-h-20 overflow-y-auto havoc-scroll">
                  {searchCemigStructures(structureSearch, structureCategoryFilter)
                    .filter((item) => item.category !== 'BT')
                    .map((item) => (
                      <button
                        key={item.code}
                        type="button"
                        title={`${item.norm} — ${item.description}`}
                        onClick={() => setStructureMt(item.code)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                          structureMt === item.code
                            ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                            : 'border-slate-700 opacity-75 hover:opacity-100'
                        }`}
                      >
                        {item.code}
                      </button>
                    ))}
                </div>
                <div className="mt-2 pt-1.5 border-t border-slate-700/60">
                  <div className="flex items-center justify-between gap-1">
                    <label className="text-[10px] font-bold text-amber-300">
                      + 2ª Estrutura MT (Dupla ex: CE3 + CE4)
                    </label>
                    {structureMtSecondary && (
                      <button
                        type="button"
                        onClick={() => setStructureMtSecondary('')}
                        className="text-[9px] text-rose-300 underline"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                  <HybridComboInput
                    value={structureMtSecondary}
                    onChange={setStructureMtSecondary}
                    placeholder="Opcional: CE4, N3, CEN4..."
                    options={searchCemigStructures(structureSearch, structureCategoryFilter)
                      .filter((item) => item.category !== 'BT')
                      .map((item) => ({
                        value: item.code,
                        label: `${item.code} (${item.norm})`,
                        description: item.description,
                      }))}
                    className="mt-0.5"
                    inputClassName="py-1 text-[11px]"
                  />
                  {(structureMt.trim() || structureMtSecondary.trim()) && (
                    <div className="mt-1 text-[10px] font-mono text-sky-300">
                      Croqui MT:{' '}
                      <b>
                        {formatPointMtStructureLabel({
                          structureMt,
                          structureMtSecondary,
                        }) || 'omitido no croqui'}
                      </b>
                    </div>
                  )}
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold opacity-75">
                  Estrutura BT (Convencional Roldana / Multiplexada)
                </label>
                <input
                  type="text"
                  value={
                    structureBt === NO_STRUCTURE_VALUE
                      ? NO_STRUCTURE_LABEL
                      : structureBt
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    if (isNoStructureValue(v)) {
                      setStructureBt(v.trim() ? NO_STRUCTURE_VALUE : '');
                      if (v.trim()) setStructureBtSecondary('');
                    } else {
                      setStructureBt(v);
                    }
                  }}
                  placeholder="SI-1..SI-4 (Conv.) ou S1..S4"
                  className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs ${inputBg}`}
                />
                <div className="mt-1 space-y-1">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setStructureBt(NO_STRUCTURE_VALUE);
                        setStructureBtSecondary('');
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                        isNoStructureValue(structureBt)
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-slate-700 opacity-80 hover:opacity-100'
                      }`}
                    >
                      {NO_STRUCTURE_LABEL}
                    </button>
                  </div>
                  <div className="text-[9px] font-bold uppercase text-cyan-300/90">
                    Convencional BT (Roldana):
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {CEMIG_BT_CONVENTIONAL_STRUCTURE_CODES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStructureBt(st)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                          structureBt === st
                            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                            : 'border-slate-700 opacity-75'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                  <div className="text-[9px] font-bold uppercase text-sky-300/90">
                    Multiplexada BT:
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {CEMIG_BT_MULTIPLEXED_STRUCTURE_CODES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStructureBt(st)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                          structureBt === st
                            ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                            : 'border-slate-700 opacity-75'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-2 pt-1.5 border-t border-slate-700/60">
                  <div className="flex items-center justify-between gap-1">
                    <label className="text-[10px] font-bold text-amber-300">
                      + 2ª Estrutura BT (Dupla ex: SI-1 + SI-3 / S1 + S3)
                    </label>
                    {structureBtSecondary && (
                      <button
                        type="button"
                        onClick={() => setStructureBtSecondary('')}
                        className="text-[9px] text-rose-300 underline"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={structureBtSecondary}
                    onChange={(e) => setStructureBtSecondary(e.target.value)}
                    placeholder="Opcional: SI-3, SI-4, S3..."
                    className={`mt-0.5 w-full rounded-lg border px-2 py-1 text-[11px] ${inputBg}`}
                  />
                  <div className="flex flex-wrap gap-1 mt-1">
                    {[
                      ...CEMIG_BT_CONVENTIONAL_STRUCTURE_CODES,
                      ...CEMIG_BT_MULTIPLEXED_STRUCTURE_CODES,
                    ].map((st) => (
                      <button
                        key={`sec-${st}`}
                        type="button"
                        onClick={() =>
                          setStructureBtSecondary((prev) => (prev === st ? '' : st))
                        }
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                          structureBtSecondary === st
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-slate-700 opacity-70'
                        }`}
                      >
                        +{st}
                      </button>
                    ))}
                  </div>
                  {(structureBt.trim() || structureBtSecondary.trim()) && (
                    <div className="mt-1 text-[10px] font-mono text-cyan-300">
                      Croqui BT:{' '}
                      <b>
                        {formatPointBtStructureLabel({
                          structureBt,
                          structureBtSecondary,
                        }) || 'omitido no croqui'}
                      </b>
                    </div>
                  )}
                </div>
                <div className="mt-2 pt-1.5 border-t border-slate-700/60">
                  <HybridComboInput
                    label="Cabo de Rede Previsto (Opcional)"
                    value={
                      isCableToBeDefined(plannedCable)
                        ? CABLE_TBD_OPTION_LABEL
                        : plannedCable
                    }
                    onChange={(v) =>
                      setPlannedCable(
                        isCableToBeDefined(v) ? CABLE_TBD_VALUE : v,
                      )
                    }
                    placeholder="Ex: 3#1/0 AWG CAA ou A ser definido..."
                    options={[
                      {
                        value: CABLE_TBD_VALUE,
                        label: CABLE_TBD_OPTION_LABEL,
                        description:
                          'Exibe "A definir" na descrição e tabelas do relatório PDF',
                      },
                      ...CEMIG_MT_CABLE_PRESETS.filter((c) => c !== 'Sem MT').map(
                        (c) => ({
                          value: c,
                          label: `MT: ${c}`,
                        }),
                      ),
                      ...CEMIG_BT_CABLE_PRESETS.filter((c) => c !== 'Sem BT').map(
                        (c) => ({
                          value: c,
                          label: `BT: ${c}`,
                        }),
                      ),
                    ]}
                    inputClassName="py-1 text-[11px]"
                  />
                  {plannedCable.trim() && (
                    <div className="mt-0.5 text-[10px] font-mono text-amber-300">
                      Relatório: <b>{formatCableForReport(plannedCable) || '—'}</b>
                    </div>
                  )}
                </div>
              </div>
              <div>
                <label className="text-[11px] font-semibold opacity-75">
                  Luminária IP (Braço C/M/L, Suporte S1–S4 ou Chicote)
                </label>
                <div className="mt-1 space-y-1">
                  <div className="text-[10px] font-bold opacity-80">
                    Tipo de intervenção IP:
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ['MANTER', 'Manter / Existente'],
                        ['TROCA_LUMINARIA', 'Troca só luminária'],
                        ['TROCA_BRACO', 'Troca só braço'],
                        ['TROCA_AMBOS', 'Troca ambos (lum. + braço)'],
                      ] as Array<[IpInterventionType, string]>
                    ).map(([modeKey, modeLabel]) => {
                      const active = ipInterventionType === modeKey;
                      return (
                        <button
                          key={modeKey}
                          type="button"
                          onClick={() => {
                            setIpInterventionType(modeKey);
                            if (
                              modeKey === 'TROCA_LUMINARIA' ||
                              modeKey === 'TROCA_AMBOS'
                            ) {
                              if (!luminaireNewType.trim()) {
                                setLuminaireNewType(
                                  `${luminaireNewModel.startsWith('VS') ? 'VS' : 'LED'} ${luminaireNewPowerW}W`,
                                );
                              }
                            }
                            if (modeKey !== 'MANTER') {
                              if (luminaireModel === 'Sem IP') {
                                setLuminaireModel('LED Viária');
                                if (!luminaireType.trim()) {
                                  setLuminaireType(`LED ${luminairePowerW}W`);
                                }
                              } else if (!luminaireType.trim()) {
                                setLuminaireType(
                                  `${luminaireModel.startsWith('VS') ? 'VS' : 'LED'} ${luminairePowerW}W`,
                                );
                              }
                            }
                          }}
                          aria-pressed={active}
                          className={`px-2 py-1.5 rounded-lg border text-[10px] font-bold text-left transition ${
                            active
                              ? modeKey === 'MANTER'
                                ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                                : 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                              : 'border-slate-700 bg-slate-950/60 text-slate-300'
                          }`}
                        >
                          {modeLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {ipInterventionType !== 'MANTER' && (
                  <div className="mt-1.5 px-2 py-1 rounded-lg border border-emerald-500/50 bg-emerald-500/10 text-[10px] font-bold text-emerald-300">
                    Existente — retirar em verde no Croqui
                  </div>
                )}
                <div className="grid grid-cols-3 gap-1 mt-1">
                  <select
                    value={luminaireModel}
                    onChange={(e) => {
                      const m = e.target.value;
                      setLuminaireModel(m);
                      setLuminaireType(
                        m === 'Sem IP'
                          ? ''
                          : `${m.startsWith('VS') ? 'VS' : 'LED'} ${luminairePowerW}W`,
                      );
                    }}
                    className={`rounded-lg border px-1.5 py-1.5 text-[11px] ${inputBg}`}
                    title="Modelo"
                  >
                    <option value="LED Viária">LED Viária</option>
                    <option value="LED Decorativa">LED Decor.</option>
                    <option value="VS">Vapor Sódio</option>
                    <option value="Sem IP">Sem IP</option>
                  </select>
                  <select
                    value={luminairePowerW}
                    onChange={(e) => {
                      const w = Number(e.target.value);
                      setLuminairePowerW(w);
                      if (luminaireModel !== 'Sem IP') {
                        setLuminaireType(
                          `${luminaireModel.startsWith('VS') ? 'VS' : 'LED'} ${w}W`,
                        );
                      }
                    }}
                    className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-mono ${inputBg}`}
                    title="Potência (W)"
                  >
                    {[50, 60, 80, 100, 120, 150, 180, 240, 250].map((w) => (
                      <option key={w} value={w}>
                        {w}W
                      </option>
                    ))}
                  </select>
                  <select
                    value={luminaireArmSize}
                    onChange={(e) => {
                      const sz = e.target.value as LuminaireArmSize;
                      setLuminaireArmSize(sz);
                      setLuminaireArm(formatLuminaireArmFullLabel(sz));
                    }}
                    className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-bold ${inputBg}`}
                    title="Tipo de Braço / Suporte IP (C/M/L/S1–S4/Chicote)"
                  >
                    {LUMINAIRE_ARM_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.shortLabel}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <label className="text-[10px] opacity-75 shrink-0">Situação IP:</label>
                  <select
                    value={luminaireStatus}
                    onChange={(e) => setLuminaireStatus(e.target.value as PoleStatus)}
                    className={`flex-1 rounded-lg border px-2 py-1 text-[11px] font-bold ${inputBg}`}
                    title="Situação da Luminária IP"
                  >
                    <option value="IMPLANTAR">Nova / Implantar (IP NOVA em vermelho no Croqui/PDF)</option>
                    <option value="EXISTENTE">Existente (IP EX em azul discreto no Croqui/PDF + Relatório)</option>
                    <option value="RETIRAR">Retirar (IP RET no Croqui/PDF)</option>
                    <option value="DESLOCAR">Deslocar (IP DESL no Croqui/PDF)</option>
                  </select>
                </div>
                {ipInterventionType !== 'MANTER' && (
                  <div className="mt-1.5 rounded-lg border border-rose-500/50 bg-rose-500/10 p-2 space-y-1.5">
                    <div className="text-[10px] font-black text-rose-300">
                      Nova a instalar — em vermelho no Croqui
                    </div>
                    {(ipInterventionType === 'TROCA_LUMINARIA' ||
                      ipInterventionType === 'TROCA_AMBOS') && (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
                          <select
                            value={luminaireNewModel}
                            onChange={(e) => {
                              const m = e.target.value;
                              setLuminaireNewModel(m);
                              setLuminaireNewType(
                                `${m.startsWith('VS') ? 'VS' : 'LED'} ${luminaireNewPowerW}W`,
                              );
                            }}
                            className={`rounded-lg border px-1.5 py-1 text-[11px] ${inputBg}`}
                            title="Modelo da nova luminária"
                          >
                            <option value="LED Viária">LED Viária</option>
                            <option value="LED Decorativa">LED Decor.</option>
                            <option value="VS">Vapor Sódio</option>
                          </select>
                          <select
                            value={luminaireNewPowerW}
                            onChange={(e) => {
                              const w = Number(e.target.value);
                              setLuminaireNewPowerW(w);
                              setLuminaireNewType(
                                `${luminaireNewModel.startsWith('VS') ? 'VS' : 'LED'} ${w}W`,
                              );
                            }}
                            className={`rounded-lg border px-1.5 py-1 text-[11px] font-mono ${inputBg}`}
                            title="Potência da nova luminária (W)"
                          >
                            {[50, 60, 80, 100, 120, 150, 180, 240, 250].map((w) => (
                              <option key={w} value={w}>
                                {w}W
                              </option>
                            ))}
                          </select>
                          {ipInterventionType === 'TROCA_AMBOS' && (
                            <select
                              value={luminaireNewArmSize}
                              onChange={(e) => {
                                const sz = e.target.value as LuminaireArmSize;
                                setLuminaireNewArmSize(sz);
                                setLuminaireNewArm(formatLuminaireArmFullLabel(sz));
                              }}
                              className={`rounded-lg border px-1.5 py-1 text-[11px] font-bold ${inputBg}`}
                              title="Novo braço / suporte IP"
                            >
                              {LUMINAIRE_ARM_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.shortLabel}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={luminaireNewType}
                            onChange={(e) => setLuminaireNewType(e.target.value)}
                            placeholder="Nova luminária (ex: LED 100W)"
                            className={`rounded-lg border px-2 py-1 text-[11px] ${inputBg}`}
                          />
                          <input
                            type="text"
                            value={luminaireNewCode}
                            onChange={(e) => setLuminaireNewCode(e.target.value)}
                            placeholder="Etiqueta nova (opcional)"
                            className={`rounded-lg border px-2 py-1 text-[11px] font-mono ${inputBg}`}
                          />
                        </div>
                        {ipInterventionType === 'TROCA_LUMINARIA' && (
                          <div className="text-[10px] opacity-80">
                            Braço mantido: <b>{luminaireArmSize}</b>
                          </div>
                        )}
                      </>
                    )}
                    {ipInterventionType === 'TROCA_BRACO' && (
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <label className="text-[10px] opacity-80 shrink-0">
                            Novo braço:
                          </label>
                          <select
                            value={luminaireNewArmSize}
                            onChange={(e) => {
                              const sz = e.target.value as LuminaireArmSize;
                              setLuminaireNewArmSize(sz);
                              setLuminaireNewArm(formatLuminaireArmFullLabel(sz));
                            }}
                            className={`flex-1 rounded-lg border px-2 py-1 text-[11px] font-bold ${inputBg}`}
                            title="Novo braço / suporte IP"
                          >
                            {LUMINAIRE_ARM_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.shortLabel}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="text-[10px] opacity-80">
                          Luminária mantida:{' '}
                          <b>{luminaireType.trim() || `${luminairePowerW}W`}</b>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 mt-1 px-2 py-1 rounded bg-slate-900/50 border border-slate-700/50 text-[10px]">
                  <span className="opacity-75 shrink-0">Rótulo no Croqui/PDF:</span>
                  {ipInterventionType !== 'MANTER' ? (() => {
                    const swapPreview = formatCroquiIpInterventionTags({
                      ipInterventionType,
                      luminaireType,
                      luminairePowerW,
                      luminaireCode,
                      luminaireArm,
                      luminaireArmSize,
                      luminaireNewType,
                      luminaireNewPowerW,
                      luminaireNewCode,
                      luminaireNewArm,
                      luminaireNewArmSize,
                    });
                    return swapPreview ? (
                      <div className="text-right font-mono font-black leading-tight">
                        <div className="text-emerald-400">{swapPreview.retirarText}</div>
                        <div className="text-rose-400">{swapPreview.instalarText}</div>
                      </div>
                    ) : (
                      <span className="font-mono font-black text-amber-300">—</span>
                    );
                  })() : (
                    <span className="font-mono font-black text-amber-300">
                      {!luminaireType.trim()
                        ? 'Sem IP'
                        : formatCroquiLuminaireTag({
                            status,
                            luminaireStatus,
                            luminaireCode,
                            luminairePowerW,
                            luminaireType,
                            luminaireArm,
                            luminaireArmSize,
                          })?.text ?? '—'}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5 mt-1">
                  <input
                    type="text"
                    value={luminaireType}
                    onChange={(e) => setLuminaireType(e.target.value)}
                    placeholder="LED 150W (vazio se sem IP)"
                    className={`rounded-lg border px-2 py-1 text-[11px] ${inputBg}`}
                  />
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={luminaireCode}
                      onChange={(e) => setLuminaireCode(e.target.value)}
                      placeholder="Etiqueta IP (60C-AB)"
                      className={`flex-1 min-w-0 rounded-lg border px-2 py-1 text-[11px] font-mono ${inputBg}`}
                    />
                    <select
                      value={luminairePhase}
                      onChange={(e) =>
                        setLuminairePhase(
                          e.target.value as 'AB' | 'AC' | 'BC' | 'FN' | '',
                        )
                      }
                      className={`rounded-lg border px-1 py-1 text-[10px] font-mono ${inputBg}`}
                      title="Ligação / Fase IP"
                    >
                      <option value="">Fase</option>
                      <option value="AB">AB</option>
                      <option value="AC">AC</option>
                      <option value="BC">BC</option>
                      <option value="FN">F+N</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-1.5">
                  <div>
                    <label className="text-[10px] opacity-75">
                      Suporte de Iluminação Pública (IP)
                    </label>
                    <select
                      value={ipSupportType}
                      onChange={(e) => {
                        const val = e.target.value as IpSupportType | '';
                        setIpSupportType(val);
                        const found = IP_SUPPORT_OPTIONS.find((o) => o.value === val);
                        if (found) setIpLuminaireQty(found.defaultQty);
                      }}
                      className={`mt-0.5 w-full rounded-lg border px-2 py-1 text-[11px] font-semibold ${inputBg}`}
                      title="Suporte / Chicote de Iluminação Pública"
                    >
                      <option value="">Sem suporte definido</option>
                      {IP_SUPPORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                      {ipSupportType === 'CHICOTE_TRIPLO' && (
                        <option value="CHICOTE_TRIPLO">
                          {formatIpSupportLabel('CHICOTE_TRIPLO')}
                        </option>
                      )}
                    </select>
                    <div className="flex flex-wrap gap-1 mt-1">
                      {IP_SUPPORT_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          title={opt.description}
                          onClick={() => {
                            setIpSupportType((prev) => {
                              const next = prev === opt.value ? '' : opt.value;
                              if (next) setIpLuminaireQty(opt.defaultQty);
                              return next;
                            });
                          }}
                          className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                            ipSupportType === opt.value
                              ? 'border-cyan-400 bg-cyan-500/25 text-cyan-200'
                              : 'border-slate-700 text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] opacity-75">
                      Qtd. Luminárias no Suporte
                    </label>
                    <div className="flex gap-1 mt-1">
                      {[1, 2, 3, 4].map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => setIpLuminaireQty(q)}
                          className={`flex-1 py-1 rounded-lg border text-[11px] font-black ${
                            ipLuminaireQty === q
                              ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                              : 'border-slate-700 text-slate-300'
                          }`}
                        >
                          {q}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* BLOCO 2B — TAGS RÁPIDAS DE INSPEÇÃO DE CAMPO */}
          <div className="rounded-xl border border-cyan-500/30 p-3 space-y-2 bg-cyan-500/5">
            <div className="text-[11px] font-black uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5" />
              Tags Rápidas de Inspeção / Campo
            </div>
            <div className="flex flex-wrap gap-1.5">
              {INSPECTION_QUICK_TAGS.map((tag) => {
                const active = inspectionTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() =>
                      setInspectionTags((prev) =>
                        prev.includes(tag)
                          ? prev.filter((x) => x !== tag)
                          : [...prev, tag],
                      )
                    }
                    className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition ${
                      active
                        ? 'bg-cyan-500 text-slate-950 border-cyan-300'
                        : 'bg-slate-950/60 border-slate-700 text-slate-300'
                    }`}
                  >
                    {active ? '✓ ' : ''}
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <BuildingClearanceFormSection
            value={buildingClearance}
            onChange={setBuildingClearance}
            inputBg={inputBg}
            poleCode={code || existingPoint?.code || 'PT'}
            poleHeightM={typeof poleHeightM === 'number' ? poleHeightM : undefined}
          />

          {/* BLOCO 3 — PATOLOGIAS, CONDIÇÃO ESTRUTURAL E ALINHAMENTO VIÁRIO */}
          <div className="rounded-xl border border-rose-500/40 p-3 space-y-2.5 bg-rose-500/5">
            <div className="text-[11px] font-black uppercase tracking-wider text-rose-400">
              3. Condição Estrutural, Patologias e Alinhamento ao Meio-Fio
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold opacity-75 block">
                Condição Física do Poste
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['BOM_ESTADO', 'Bom Estado'],
                    ['DETERIORADO', 'Deteriorado'],
                    ['COM_TRINCAS', 'Com Trincas'],
                    ['TOPO_TRINCADO', 'Topo Trincado'],
                    ['FLETIDO_INCLINADO', 'Fletido / Inclinado'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setPhysicalCondition(val)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      physicalCondition === val
                        ? val === 'BOM_ESTADO'
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                          : 'border-rose-500 bg-rose-500/25 text-rose-200'
                        : 'border-slate-700 opacity-75'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-semibold opacity-75 block mb-1">
                  Condição da Cruzeta
                </label>
                <div className="flex gap-1.5">
                  {(
                    [
                      ['BOA', 'Boa'],
                      ['DETERIORADA', 'Deteriorada'],
                      ['NAO_SE_APLICA', 'Não se aplica'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setCrossarmCondition(val);
                        if (val === 'DETERIORADA') {
                          setPathologies((prev) =>
                            prev.includes('CRUZETA_DETERIORADA')
                              ? prev
                              : [...prev, 'CRUZETA_DETERIORADA'],
                          );
                        } else {
                          setPathologies((prev) =>
                            prev.filter((p) => p !== 'CRUZETA_DETERIORADA'),
                          );
                        }
                      }}
                      className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold border ${
                        crossarmCondition === val
                          ? val === 'BOA'
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                            : val === 'DETERIORADA'
                              ? 'border-rose-500 bg-rose-500/25 text-rose-200'
                              : 'border-sky-500 bg-sky-500/20 text-sky-200'
                          : 'border-slate-700 opacity-75'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold opacity-75 block mb-1">
                  Alinhamento Viário (Meio-Fio)
                </label>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['ALINHADO', 'Alinhado Meio-Fio'],
                      ['FORA_ALINHAMENTO', 'Fora Alinh.'],
                      ['SEM_MEIO_FIO', 'Sem Meio-Fio'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setCurbAlignment(val);
                        if (val === 'FORA_ALINHAMENTO') {
                          setPathologies((prev) =>
                            prev.includes('FORA_MEIO_FIO')
                              ? prev
                              : [...prev, 'FORA_MEIO_FIO'],
                          );
                        } else {
                          setPathologies((prev) =>
                            prev.filter((p) => p !== 'FORA_MEIO_FIO'),
                          );
                        }
                      }}
                      className={`py-1.5 px-1 rounded-lg text-[10px] font-bold border ${
                        curbAlignment === val
                          ? val === 'ALINHADO'
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                            : val === 'FORA_ALINHAMENTO'
                              ? 'border-amber-500 bg-amber-500/25 text-amber-200'
                              : 'border-sky-500 bg-sky-500/25 text-sky-200'
                          : 'border-slate-700 opacity-75'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <label className="text-[10px] font-semibold opacity-75 whitespace-nowrap">
                    Afast. Meio-Fio / Eixo (m):
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    value={roadAxisOffsetM}
                    onChange={(e) => setRoadAxisOffsetM(e.target.value)}
                    placeholder="Ex: 0.45"
                    className={`w-24 rounded-lg border px-2 py-1 text-[11px] font-mono ${inputBg}`}
                  />
                </div>
              </div>
            </div>

            {curbAlignment === 'FORA_ALINHAMENTO' && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="text-[11px] font-semibold text-amber-300">
                    Distância de Correção (m)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={curbOffsetM}
                    onChange={(e) => setCurbOffsetM(e.target.value)}
                    placeholder="Ex: 1.20"
                    className={`mt-1 w-full rounded-lg border border-amber-500/50 px-2.5 py-1.5 text-xs font-mono ${inputBg}`}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-amber-300">
                    Sentido da Correção
                  </label>
                  <input
                    type="text"
                    value={curbCorrectionDirection}
                    onChange={(e) => setCurbCorrectionDirection(e.target.value)}
                    placeholder="Ex: Recuar 1,2m do meio-fio"
                    className={`mt-1 w-full rounded-lg border border-amber-500/50 px-2.5 py-1.5 text-xs ${inputBg}`}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-700/40 text-[11px]">
              {(
                [
                  ['FLETIDO', 'Poste Fletido'],
                  ['TRINCADO', 'Trincado'],
                  ['TOPO_TRINCADO', 'Topo Trincado'],
                  ['CRUZETA_DETERIORADA', 'Cruzeta Deteriorada'],
                  ['FORA_MEIO_FIO', 'Fora do Meio-Fio'],
                ] as const
              ).map(([codeP, lbl]) => {
                const checked = pathologies.includes(codeP);
                return (
                  <label
                    key={codeP}
                    className={`px-2 py-1 rounded-lg border cursor-pointer flex items-center gap-1.5 font-semibold ${
                      checked
                        ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                        : 'border-slate-700 opacity-75'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        setPathologies((prev) =>
                          prev.includes(codeP)
                            ? prev.filter((x) => x !== codeP)
                            : [...prev, codeP],
                        );
                        if (!checked) {
                          if (codeP === 'CRUZETA_DETERIORADA') setCrossarmCondition('DETERIORADA');
                          if (codeP === 'FORA_MEIO_FIO') setCurbAlignment('FORA_ALINHAMENTO');
                          if (codeP === 'FLETIDO') setPhysicalCondition('FLETIDO_INCLINADO');
                          if (codeP === 'TOPO_TRINCADO') setPhysicalCondition('TOPO_TRINCADO');
                          if (codeP === 'TRINCADO') setPhysicalCondition('COM_TRINCAS');
                        }
                      }}
                      className="accent-rose-500"
                    />
                    {lbl}
                  </label>
                );
              })}
            </div>
          </div>

          {/* BLOCO 4 — EQUIPAMENTOS E PROTEÇÃO + BLOCOS CEMIG */}
          <div className="rounded-xl border border-slate-700/70 p-3 space-y-2.5 bg-slate-950/30">
            <div className="text-[11px] font-black uppercase tracking-wider text-amber-400">
              4. Equipamentos, Proteção e Blocos CEMIG
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-semibold opacity-75">
                  Transformador (kVA — Padrão ND-3.1)
                </label>
                <div className="flex flex-wrap gap-1">
                  {[15, 30, 45, 75, 112.5, 150].map((kvaOpt) => (
                    <button
                      key={kvaOpt}
                      type="button"
                      onClick={() => {
                        setTransformerKva(String(kvaOpt));
                      }}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${
                        transformerKva === String(kvaOpt)
                          ? 'border-amber-400 bg-amber-500 text-slate-950'
                          : kvaOpt === 75
                            ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                            : 'border-slate-700 opacity-80'
                      }`}
                    >
                      {kvaOpt === 75 ? '75★' : kvaOpt}
                    </button>
                  ))}
                  {transformerKva && (
                    <button
                      type="button"
                      onClick={() => setTransformerKva('')}
                      className="px-2 py-0.5 rounded-md text-[10px] font-bold border border-red-500/40 text-red-400"
                    >
                      Limpar
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <div>
                  <label className="text-[11px] font-semibold opacity-75">
                    Potência (kVA)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={transformerKva}
                    onChange={(e) => setTransformerKva(e.target.value)}
                    placeholder="75 (padrão)"
                    className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs ${inputBg}`}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold opacity-75">
                    Número do Trafo
                  </label>
                  <input
                    type="text"
                    value={transformerNumber}
                    onChange={(e) => setTransformerNumber(e.target.value)}
                    placeholder="Ex: 419305"
                    className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs font-mono ${inputBg}`}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold opacity-75 block mb-1">
                    Propriedade Trafo
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['CEMIG', 'CEMIG'],
                        ['PARTICULAR', 'Part. (P-)'],
                      ] as const
                    ).map(([own, lbl]) => (
                      <button
                        key={own}
                        type="button"
                        onClick={() => setTransformerOwnership(own)}
                        className={`py-1.5 rounded-lg text-[10px] font-bold border ${
                          transformerOwnership === own
                            ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                            : 'border-slate-700 opacity-75'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-semibold opacity-75 block mb-1">
                    Fases do Trafo
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['MONOFASICO', '1Φ Mono'],
                        ['TRIFASICO', '3Φ Trif.'],
                      ] as const
                    ).map(([ph, lbl]) => (
                      <button
                        key={ph}
                        type="button"
                        onClick={() => setTransformerPhase(ph)}
                        className={`py-1.5 rounded-lg text-[10px] font-bold border ${
                          transformerPhase === ph
                            ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                            : 'border-slate-700 opacity-75'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold opacity-75 block mb-1">
                  Categoria do Transformador
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['NORMAL', 'Normal'],
                      ['EXCLUSIVO', 'Exclusivo'],
                      ['CHAVE_DESLOCADA', 'Chave Deslocada'],
                    ] as const
                  ).map(([cat, lbl]) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setTransformerCategory(cat)}
                      className={`py-1.5 rounded-lg text-[11px] font-bold border ${
                        transformerCategory === cat
                          ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                          : 'border-slate-700 opacity-75'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold opacity-75 block mb-1">
                Equipamentos Especiais
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['RELIGADOR', 'Religador'],
                    ['CHAVE_FUSIVEL', 'Chave Fusível'],
                    ['BANCO_CAPACITORES', 'Banco de Capacitores'],
                    ['MEDICAO_BIT', 'Medição BIT'],
                  ] as const
                ).map(([eq, lbl]) => {
                  const active = specialEquipment.includes(eq);
                  return (
                    <button
                      key={eq}
                      type="button"
                      onClick={() =>
                        setSpecialEquipment((prev) =>
                          prev.includes(eq)
                            ? prev.filter((x) => x !== eq)
                            : [...prev, eq],
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                        active
                          ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                          : 'border-slate-700 opacity-75'
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-1 text-[11px]">
              <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasSurgeArrester}
                  onChange={(e) => setHasSurgeArrester(e.target.checked)}
                  className="accent-amber-500"
                />
                Para-raios MT
              </label>
              <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasSurgeArresterBt}
                  onChange={(e) => setHasSurgeArresterBt(e.target.checked)}
                  className="accent-amber-500"
                />
                Para-raios BT
              </label>
              {hasSurgeArresterBt && (
                <button
                  type="button"
                  onClick={() =>
                    setLadoPrBt((prev) => {
                      const current = prev ?? (grounding ? 'ESQUERDA' : 'DIREITA');
                      return current === 'ESQUERDA' ? 'DIREITA' : 'ESQUERDA';
                    })
                  }
                  className="px-2 py-1 rounded-lg border border-amber-500/50 bg-amber-500/15 text-amber-300 text-[10px] font-black"
                  title="Inverter lado do PR-BT em relação ao poste"
                >
                  Inverter Lado PR-BT ↔ ({ladoPrBt ?? (grounding ? 'ESQ' : 'DIR')})
                </button>
              )}
              <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={groundingMt}
                  onChange={(e) => setGroundingMt(e.target.checked)}
                  className="accent-amber-500"
                />
                Aterramento MT
              </label>
              <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={grounding}
                  onChange={(e) => setGrounding(e.target.checked)}
                  className="accent-amber-500"
                />
                Aterramento BT
              </label>
            </div>
            {(groundingMt || grounding) && (
              <div className="flex flex-wrap items-center gap-2 pt-1.5 text-[10px]">
                {groundingMt && grounding && (
                  <div className="flex items-center gap-1">
                    <span className="font-bold opacity-75">AT MT/BT:</span>
                    {(
                      [
                        ['LADO_A_LADO', 'Lado a Lado'],
                        ['SEPARADO', 'Separados'],
                      ] as const
                    ).map(([mode, lbl]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setGroundingLayout(mode)}
                        className={`px-2 py-0.5 rounded border font-bold ${
                          groundingLayout === mode
                            ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                            : 'border-slate-700 opacity-80'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}
                {groundingMt && (
                  <div className="flex items-center gap-1">
                    <span className="font-bold text-amber-300">Lado AT-MT:</span>
                    {(
                      [
                        [undefined, 'Auto'],
                        ['ESQUERDA', 'Esq'],
                        ['DIREITA', 'Dir'],
                        ['FRENTE', 'Frente'],
                        ['ATRAS', 'Atrás'],
                      ] as const
                    ).map(([val, lbl]) => (
                      <button
                        key={`atmt-${lbl}`}
                        type="button"
                        onClick={() => setGroundingMtSide(val)}
                        className={`px-1.5 py-0.5 rounded border font-bold ${
                          groundingMtSide === val
                            ? 'bg-amber-500 text-slate-950 border-amber-300'
                            : 'border-slate-700 opacity-75'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}
                {grounding && (
                  <div className="flex items-center gap-1">
                    <span className="font-bold text-sky-300">Lado AT-BT:</span>
                    {(
                      [
                        [undefined, 'Auto'],
                        ['ESQUERDA', 'Esq'],
                        ['DIREITA', 'Dir'],
                        ['FRENTE', 'Frente'],
                        ['ATRAS', 'Atrás'],
                      ] as const
                    ).map(([val, lbl]) => (
                      <button
                        key={`atbt-${lbl}`}
                        type="button"
                        onClick={() => setGroundingBtSide(val)}
                        className={`px-1.5 py-0.5 rounded border font-bold ${
                          groundingBtSide === val
                            ? 'bg-sky-500 text-slate-950 border-sky-300'
                            : 'border-slate-700 opacity-75'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* BLOCO 5 — SECCIONAMENTO BT */}
            <div className="pt-2 border-t border-slate-700/50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-400">
                  5. Seccionamento de BT no Poste (—||—)
                </span>
                <button
                  type="button"
                  onClick={() => setHasBtSectioning((v) => !v)}
                  className={`px-3 py-1 rounded-full text-[11px] font-black border transition ${
                    hasBtSectioning
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                      : 'border-slate-600 opacity-70'
                  }`}
                >
                  {hasBtSectioning ? 'SIM — BT Seccionada' : 'NÃO'}
                </button>
              </div>
              {hasBtSectioning && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-semibold opacity-75">
                      Rótulo no Croqui / DXF
                    </label>
                    <select
                      value={btSectioningLabel}
                      onChange={(e) =>
                        setBtSectioningLabel(
                          e.target.value as 'NONE' | 'SECCIONAMENTO BT' | 'CONECTAR BT',
                        )
                      }
                      className={`mt-1 w-full rounded-lg border px-2 py-1.5 text-[11px] ${inputBg}`}
                    >
                      <option value="NONE">Apenas símbolo (—||—)</option>
                      <option value="SECCIONAMENTO BT">SECCIONAMENTO BT</option>
                      <option value="CONECTAR BT">CONECTAR BT</option>
                    </select>
                  </div>
                  {existingPoint && (
                    <div>
                      <label className="text-[10px] font-semibold opacity-75">
                        Vão Seccionado
                      </label>
                      <select
                        value={btSectioningSpanId}
                        onChange={(e) => setBtSectioningSpanId(e.target.value)}
                        className={`mt-1 w-full rounded-lg border px-2 py-1.5 text-[11px] ${inputBg}`}
                      >
                        <option value="">Automático (1º vão conectado)</option>
                        {allSpans
                          .filter(
                            (s) =>
                              s.fromPointId === existingPoint.id ||
                              s.toPointId === existingPoint.id,
                          )
                          .map((s) => {
                            const otherId =
                              s.fromPointId === existingPoint.id
                                ? s.toPointId
                                : s.fromPointId;
                            const otherCode =
                              allPoints.find((p) => p.id === otherId)?.code ??
                              otherId;
                            return (
                              <option key={s.id} value={s.id}>
                                Sentido → {otherCode} ({s.lengthM.toFixed(1)}m)
                              </option>
                            );
                          })}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-semibold opacity-75">
                    Estais no Poste ({guyingAnchors.length}) — Rotação Livre 360°
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const defaultType: GuyWireType = guyWireType || 'ANCORA_SOLO';
                      const nextIdx = guyingAnchors.length + 1;
                      const nextAngle = ((nextIdx - 1) * 45) % 360;
                      setGuyingAnchors((prev) => [
                        ...prev,
                        {
                          id: `est-${Date.now()}-${nextIdx}`,
                          angleDeg: nextAngle,
                          lengthM: 6,
                          type: defaultType,
                        },
                      ]);
                      if (!guyWireType) {
                        setGuyWireType('ANCORA_SOLO');
                        setGuyWire('Estai de âncora/solo');
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[10px] font-black"
                  >
                    + Adicionar Estai
                  </button>
                </div>

                {guyingAnchors.length > 0 ? (
                  <div className="space-y-1.5">
                    {guyingAnchors.map((anc, aIdx) => (
                      <div
                        key={anc.id}
                        className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2 flex flex-wrap items-center gap-2 text-[10px]"
                      >
                        <span className="font-black text-amber-300 min-w-[54px]">
                          Estai {aIdx + 1}
                        </span>
                        <select
                          value={anc.type ?? 'ANCORA_SOLO'}
                          onChange={(e) => {
                            const tp = e.target.value as GuyWireType;
                            setGuyingAnchors((prev) =>
                              prev.map((x) =>
                                x.id === anc.id ? { ...x, type: tp } : x,
                              ),
                            );
                          }}
                          className={`rounded border px-1.5 py-1 text-[10px] ${inputBg}`}
                        >
                          <option value="ANCORA_SOLO">Âncora / Solo</option>
                          <option value="SUBSOLO_PASSEIO">Subsolo / Passeio</option>
                        </select>
                        <label className="flex items-center gap-1">
                          <span>Ângulo:</span>
                          <input
                            type="number"
                            min={0}
                            max={360}
                            value={Math.round(anc.angleDeg)}
                            onChange={(e) => {
                              const val = ((Number(e.target.value) % 360) + 360) % 360;
                              setGuyingAnchors((prev) =>
                                prev.map((x) =>
                                  x.id === anc.id ? { ...x, angleDeg: val } : x,
                                ),
                              );
                            }}
                            className={`w-14 rounded border px-1.5 py-0.5 font-mono text-[10px] ${inputBg}`}
                          />
                          <span>°</span>
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={359}
                          value={Math.round(((anc.angleDeg % 360) + 360) % 360)}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setGuyingAnchors((prev) =>
                              prev.map((x) =>
                                x.id === anc.id ? { ...x, angleDeg: val } : x,
                              ),
                            );
                          }}
                          className="w-20 accent-amber-500"
                        />
                        <label className="flex items-center gap-1">
                          <span>Comp.:</span>
                          <input
                            type="number"
                            step="0.5"
                            min={2}
                            max={25}
                            value={anc.lengthM}
                            onChange={(e) => {
                              const len = Math.max(2, Number(e.target.value) || 6);
                              setGuyingAnchors((prev) =>
                                prev.map((x) =>
                                  x.id === anc.id ? { ...x, lengthM: len } : x,
                                ),
                              );
                            }}
                            className={`w-12 rounded border px-1 py-0.5 font-mono text-[10px] ${inputBg}`}
                          />
                          <span>m</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const next = guyingAnchors.filter((x) => x.id !== anc.id);
                            setGuyingAnchors(next);
                            if (next.length === 0) {
                              setGuyWireType('');
                              setGuyWire('');
                            }
                          }}
                          className="ml-auto p-1 rounded bg-red-500/20 text-red-400"
                          title="Remover estai"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] opacity-60">
                    Nenhum estai adicionado. Clique em &quot;+ Adicionar Estai&quot; para 1, 2, 3 ou mais estais.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* Contraposte */}
                <div className="rounded-lg border border-slate-700/70 p-2 space-y-1.5 bg-slate-900/40">
                  <label className="flex items-center gap-1.5 text-[11px] font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isCounterPole}
                      onChange={(e) => setIsCounterPole(e.target.checked)}
                      className="w-3.5 h-3.5 accent-amber-500"
                    />
                    Marcar como Contraposte Vinculado
                  </label>
                  {isCounterPole && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={counterPoleTargetId}
                        onChange={(e) => setCounterPoleTargetId(e.target.value)}
                        className={`rounded border px-2 py-1 text-[10px] ${inputBg}`}
                      >
                        <option value="">Selecionar Poste Principal...</option>
                        {allPoints
                          .filter((p) => p.id !== pointId)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              Poste {p.code}
                            </option>
                          ))}
                      </select>
                      <select
                        value={counterPoleTieType}
                        onChange={(e) =>
                          setCounterPoleTieType(e.target.value as CounterPoleTieType)
                        }
                        className={`rounded border px-2 py-1 text-[10px] ${inputBg}`}
                      >
                        <option value="CRUZETA_A_POSTE">Cruzeta a Poste</option>
                        <option value="POSTE_A_POSTE">Poste a Poste</option>
                        <option value="CRUZETA_A_CRUZETA">Cruzeta a Cruzeta</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* Resumo + Atalho para Gerenciamento Unificado em Campo -> Ramais */}
                {(() => {
                  const legacyItems = resolvePoleServiceDropItems(
                    existingPoint?.serviceDrop,
                  );
                  const aFavorCount =
                    legacyItems.filter((it) => it.lado === 'MESMO_LADO_ATRAS')
                      .length +
                    (linkedServiceDrops ?? []).filter(
                      (sd) =>
                        sd.ladoRamal !== 'LADO_OPOSTO_TRAVESSIA',
                    ).length;
                  const contraCount =
                    legacyItems.filter(
                      (it) => it.lado === 'LADO_OPOSTO_TRAVESSIA',
                    ).length +
                    (linkedServiceDrops ?? []).filter(
                      (sd) =>
                        sd.ladoRamal === 'LADO_OPOSTO_TRAVESSIA' ||
                        sd.ladoRamal === 'AMBOS_OS_LADOS',
                    ).length;
                  const totalRamaisCount =
                    legacyItems.length + (linkedServiceDrops ?? []).length;
                  const hasCx = Boolean(existingPoint?.serviceDrop?.hasCaixaRamal);
                  return (
                    <div className="sm:col-span-2 rounded-lg border border-sky-500/35 p-2.5 bg-slate-900/40 flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5 text-[10px]">
                        <div className="font-black text-sky-300">
                          Ramais &amp; Caixa de Ramal (Campo → Ramais)
                        </div>
                        <div className="opacity-85">
                          {existingPoint
                            ? `Ramais vinculados: ${totalRamaisCount} (A Favor: ${aFavorCount} • Contra: ${contraCount}) • Caixa de Ramal: ${hasCx ? `Sim (${existingPoint.serviceDrop?.caixaRamalQtd ?? 1})` : 'Não'}`
                            : 'Salve o poste primeiro para lançar ramais e caixa de ramal na aba Campo → Ramais.'}
                        </div>
                      </div>
                      {existingPoint && onManageRamais && (
                        <button
                          type="button"
                          onClick={() => onManageRamais(existingPoint.id)}
                          className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-black text-[10px]"
                        >
                          Gerenciar Ramais ➔
                        </button>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div>
                <label className="text-[11px] font-semibold opacity-75 block mb-1">
                  Chaves (MT)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(
                    [
                      ['', 'Nenhuma'],
                      ['CHAVE_FACA', 'Faca'],
                      ['CHAVE_FUSIVEL', 'Fusível'],
                      ['CHAVE_CAMARA_EXTINCAO', 'Câmara Ext.'],
                    ] as const
                  ).map(([val, lbl]) => {
                    const active = switchType === val;
                    return (
                      <button
                        key={val || 'NONE_SW'}
                        type="button"
                        onClick={() => setSwitchType(val)}
                        className={`p-1.5 rounded-lg border text-[10px] font-bold flex flex-col items-center gap-1 ${
                          active
                            ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                            : 'border-slate-700 opacity-75'
                        }`}
                      >
                        {val ? (
                          <svg width={34} height={18} viewBox="-2 -12 30 24">
                            <SwitchSymbol
                              type={val}
                              color={CEMIG_COLORS[status].hex}
                              scale={0.9}
                            />
                          </svg>
                        ) : (
                          <span className="h-[18px] flex items-center text-[10px] opacity-60">
                            —
                          </span>
                        )}
                        <span className="text-center leading-tight">{lbl}</span>
                      </button>
                    );
                  })}
                </div>
                {switchType && (() => {
                  const isKnife = switchType === 'CHAVE_FACA';
                  const curSide = isKnife ? ladoChaveFaca : ladoChaveFusivel;
                  const setSide = isKnife ? setLadoChaveFaca : setLadoChaveFusivel;
                  const invertSide = () => {
                    if (curSide === 'ESQUERDA') setSide('DIREITA');
                    else if (curSide === 'DIREITA') setSide('ESQUERDA');
                    else if (curSide === 'FRENTE') setSide('ATRAS');
                    else setSide('ESQUERDA');
                  };
                  return (
                    <div className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase text-amber-300">
                          Lado da {isKnife ? 'Chave Faca' : 'Chave Fusível / Câmara'}
                        </span>
                        <button
                          type="button"
                          onClick={invertSide}
                          className="px-2 py-0.5 rounded border border-amber-400/50 text-amber-300 text-[10px] font-bold"
                        >
                          Inverter Lado ↔
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {(
                          [
                            ['ESQUERDA', 'Esquerda'],
                            ['DIREITA', 'Direita'],
                            ['FRENTE', 'Frente'],
                            ['ATRAS', 'Atrás'],
                          ] as const
                        ).map(([sideVal, sideLbl]) => (
                          <button
                            key={sideVal}
                            type="button"
                            onClick={() => setSide(sideVal)}
                            className={`px-1.5 py-1 rounded border text-[10px] font-bold ${
                              curSide === sideVal
                                ? 'bg-amber-500 text-slate-950 border-amber-300'
                                : 'border-slate-700 opacity-80'
                            }`}
                          >
                            {sideLbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-700/40">
              <div className="flex items-center gap-2">
                <svg width={32} height={24} viewBox="-16 -16 32 28">
                  <TransformerSymbol
                    kva={transformerKva ? Number(transformerKva) : 75}
                    color={CEMIG_COLORS[status].hex}
                    hasSurgeArrester={hasSurgeArrester}
                    category={transformerCategory}
                    ownership={transformerOwnership}
                    phase={transformerPhase}
                    status={status}
                    scale={0.9}
                  />
                </svg>
                <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasSurgeArrester}
                    onChange={(e) => setHasSurgeArrester(e.target.checked)}
                    className="w-3.5 h-3.5 accent-amber-500"
                  />
                  Proteção / Para-raios nas derivações (Trafo ▼)
                </label>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-[11px] font-semibold opacity-75">
                Braço IP / Observação de Estai
              </label>
              <div className="flex gap-2 mt-1">
                <select
                  value={luminaireArmSize}
                  onChange={(e) => {
                    const sz = e.target.value as LuminaireArmSize;
                    setLuminaireArmSize(sz);
                    setLuminaireArm(formatLuminaireArmFullLabel(sz));
                  }}
                  className={`w-1/2 rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
                >
                  {LUMINAIRE_ARM_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.fullLabel}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={guyWire}
                  onChange={(e) => setGuyWire(e.target.value)}
                  placeholder="Obs. Estai (se houver)"
                  className={`w-1/2 rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
                />
              </div>
              <div className="grid grid-cols-3 gap-1.5 mt-1.5">
                <input
                  type="text"
                  value={transformerCode}
                  onChange={(e) => setTransformerCode(e.target.value)}
                  placeholder="Cód. Trafo (11096-3-45kVA)"
                  className={`rounded-lg border px-2 py-1 text-[10px] font-mono ${inputBg}`}
                />
                <input
                  type="text"
                  value={switchRating}
                  onChange={(e) => setSwitchRating(e.target.value)}
                  placeholder="Chave (100A-10kA-3H)"
                  className={`rounded-lg border px-2 py-1 text-[10px] font-mono ${inputBg}`}
                />
                <input
                  type="number"
                  step="0.5"
                  value={resultantEffortDaN}
                  onChange={(e) => setResultantEffortDaN(e.target.value)}
                  placeholder="Esforço (daN)"
                  className={`rounded-lg border px-2 py-1 text-[10px] font-mono ${inputBg}`}
                />
              </div>
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={grounding}
                  onChange={(e) => setGrounding(e.target.checked)}
                  className="w-4 h-4 accent-amber-500"
                />
                Aterramento BT no ponto (haste/malha)
              </label>
            </div>
          </div>

          <div>
            <label className="text-[11px] font-semibold opacity-75">
              Observações Técnicas de Campo
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detalhes do local, interferências, distância de fachada..."
              className={`mt-1 w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
            />
            {(surveyorProfile?.fullName || project.surveyor?.fullName) && (
              <div className="mt-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700/60 bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                <span>
                  Resp. Técnico:{' '}
                  <b>
                    {surveyorProfile?.fullName || project.surveyor?.fullName}
                  </b>{' '}
                  •{' '}
                  {surveyorProfile?.registryNumber ||
                    project.surveyor?.registryNumber ||
                    'S/ Reg.'}{' '}
                  •{' '}
                  {surveyorProfile?.equipment ||
                    project.surveyor?.equipment ||
                    ''}
                </span>
                {(surveyorProfile?.signatureDataUrl ||
                  project.surveyor?.signatureDataUrl) && (
                  <img
                    src={
                      surveyorProfile?.signatureDataUrl ||
                      project.surveyor?.signatureDataUrl
                    }
                    loading="lazy"
                    decoding="async"
                    alt="Assinatura"
                    className="h-6 bg-white rounded px-1"
                  />
                )}
              </div>
            )}
          </div>

          {/* Conota Camera Section */}
          <div className="rounded-xl border border-slate-700/70 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-500 flex items-center gap-1.5">
                <Camera className="w-4 h-4" />
                Fotos Georreferenciadas ({photos.length})
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {PHOTO_KIND_TAGS.map((tg) => (
                  <button
                    key={tg}
                    type="button"
                    onClick={() => setSelectedPhotoTag(tg)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                      selectedPhotoTag === tg
                        ? 'bg-sky-500 text-slate-950 border-sky-300'
                        : 'border-slate-700 opacity-75'
                    }`}
                  >
                    {tg}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={startLiveCamera}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs flex items-center gap-1"
                >
                  <Video className="w-3.5 h-3.5" />
                  + Adicionar Fotos (Rajada)
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-600 text-xs font-semibold flex items-center gap-1"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Galeria (várias)
                </button>
                <button
                  type="button"
                  onClick={handleSimulatedPhoto}
                  className="px-2.5 py-1.5 rounded-lg border border-sky-500/40 text-sky-400 text-xs font-semibold"
                >
                  + Foto Simulada
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => void handleFileUpload(e)}
                className="hidden"
              />
            </div>

            {cameraError && (
              <p className="text-xs text-amber-400">{cameraError}</p>
            )}

            {cameraOpen && (
              <div className="rounded-xl overflow-hidden bg-slate-950 border-2 border-amber-500 p-2.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-black text-amber-400">
                    Modo Rajada — {burstQueue.length}{' '}
                    {burstQueue.length === 1 ? 'foto capturada' : 'fotos capturadas'} neste ponto
                  </span>
                  <span className="font-mono text-[10px] opacity-80">
                    {code} | E:{initUtm.easting.toFixed(1)} N:{initUtm.northing.toFixed(1)}
                  </span>
                </div>

                {!burstNativeMode ? (
                  <div className="relative rounded-lg overflow-hidden bg-black">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full max-h-56 object-cover"
                    />
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-700 bg-slate-900/80 p-3 text-center space-y-2">
                    <p className="text-[11px] opacity-80">
                      Cada clique dispara a câmera nativa (`width: 1024`, `quality: 65`, `Uri`) e salva imediatamente em `Directory.Data/havoc_media/` sem sobrecarregar a memória.
                    </p>
                  </div>
                )}

                {burstQueue.length > 0 && (
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {burstQueue.map((src, bIdx) => (
                      <div
                        key={`burst-${bIdx}`}
                        className="relative w-14 h-14 shrink-0 rounded-lg overflow-hidden border border-amber-500/60"
                      >
                        <img
                          src={src}
                          loading="lazy"
                          decoding="async"
                          alt={`Rajada ${bIdx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setBurstQueue((prev) => prev.filter((_, idx) => idx !== bIdx))
                          }
                          className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[9px] font-black flex items-center justify-center"
                          title="Descartar foto"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {burstProgressText && (
                  <p className="text-[11px] font-bold text-emerald-300 animate-pulse">
                    {burstProgressText}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={burstProcessing}
                    onClick={() =>
                      void (burstNativeMode ? shootNativeBurstShot() : captureFromVideo())
                    }
                    className="px-3 py-2 rounded-lg bg-amber-500 text-slate-950 font-black text-xs flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" />
                    {burstQueue.length === 0 ? 'Capturar 1ª Foto' : '+ Disparar Próxima Foto'}
                  </button>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={burstProcessing || burstQueue.length === 0}
                      onClick={() => void finishBurstCapture()}
                      className="px-3 py-2 rounded-lg bg-emerald-500 text-slate-950 font-black text-xs disabled:opacity-40"
                    >
                      Concluir e Anexar Todas ({burstQueue.length})
                    </button>
                    <button
                      type="button"
                      disabled={burstProcessing}
                      onClick={stopLiveCamera}
                      className="px-2.5 py-2 rounded-lg bg-slate-700 text-white text-xs font-semibold"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {aiResult && (
              <div className="rounded-lg border border-purple-500/40 bg-purple-500/10 p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-purple-300 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    Visão IA ({aiResult.source})
                  </span>
                  <button
                    type="button"
                    onClick={() => applyAiToPoint(aiResult)}
                    className="px-2 py-0.5 rounded bg-purple-500 text-white font-bold text-[11px]"
                  >
                    Aplicar no Ponto
                  </button>
                </div>
                <p>
                  Poste: <b>{aiResult.poleType}</b> {aiResult.poleHeightM}/{aiResult.poleLoadDaN} • MT:{' '}
                  <b>{aiResult.suggestedStructureMt}</b> • BT:{' '}
                  <b>{aiResult.suggestedStructureBt}</b>
                </p>
                <p className="opacity-80">{aiResult.observations}</p>
              </div>
            )}

            {fenceAiResult && (
              <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-2.5 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sky-300 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    Cerca Identificada IA ({fenceAiResult.source}):{' '}
                    <b>{formatFenceLabel(fenceTypeDraft, fenceWiresDraft)}</b>
                  </span>
                </div>
                <p className="text-[11px] opacity-80">{fenceAiResult.observations}</p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[11px]">
                  <select
                    value={fenceTypeDraft}
                    onChange={(e) => setFenceTypeDraft(e.target.value as FenceType)}
                    className={`rounded border px-2 py-1 ${inputBg}`}
                  >
                    <option value="FAF">FAF (Farpado)</option>
                    <option value="FAL">FAL (Liso)</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={fenceWiresDraft}
                    onChange={(e) =>
                      setFenceWiresDraft(Math.max(1, Number(e.target.value) || 1))
                    }
                    className={`rounded border px-2 py-1 font-mono ${inputBg}`}
                    title="Quantidade de fios"
                  />
                  <select
                    value={fenceStatusDraft}
                    onChange={(e) => setFenceStatusDraft(e.target.value as PoleStatus)}
                    className={`rounded border px-2 py-1 ${inputBg}`}
                  >
                    <option value="EXISTENTE">Existente (Azul)</option>
                    <option value="IMPLANTAR">Implantar (Verm.)</option>
                    <option value="RETIRAR">Retirar (Verde)</option>
                  </select>
                  <select
                    value={fenceFromId}
                    onChange={(e) => setFenceFromId(e.target.value)}
                    className={`rounded border px-2 py-1 ${inputBg}`}
                  >
                    <option value="">Ponto A...</option>
                    {allPoints.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code}
                      </option>
                    ))}
                  </select>
                  <select
                    value={fenceToId}
                    onChange={(e) => setFenceToId(e.target.value)}
                    className={`rounded border px-2 py-1 ${inputBg}`}
                  >
                    <option value="">Ponto B...</option>
                    {allPoints.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code}
                      </option>
                    ))}
                  </select>
                </div>
                {onAddFence && (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={
                        !fenceFromId || !fenceToId || fenceFromId === fenceToId
                      }
                      onClick={handleLinkDetectedFence}
                      className="px-3 py-1 rounded-lg bg-sky-500 text-slate-950 font-black text-[11px] disabled:opacity-40"
                    >
                      Vincular Cerca no Croqui (
                      {formatFenceLabel(fenceTypeDraft, fenceWiresDraft)})
                    </button>
                    {fenceSavedMsg && (
                      <span className="text-[11px] font-bold text-emerald-400">
                        {fenceSavedMsg}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            {galleryNotice && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300">
                {galleryNotice}
              </div>
            )}

            {photos.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {photos.map((ph, idx) => (
                  <div
                    key={ph.id}
                    className="rounded-lg overflow-hidden border border-slate-700 bg-slate-950/60"
                  >
                    <button
                      type="button"
                      onClick={() => setFullscreenPhoto(ph)}
                      className="relative block w-full"
                      title="Visualizar foto em tela cheia"
                    >
                      <img
                        src={resolvePhotoPreviewSrc(ph)}
                        loading="lazy"
                        decoding="async"
                        alt={formatPhotoSequenceLabel(code, idx, photos.length)}
                        className="w-full h-40 object-cover"
                      />
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono font-bold text-amber-300">
                        {formatPhotoSequenceLabel(code, idx, photos.length)}
                      </span>
                      <span className="absolute top-1.5 right-1.5 p-1 rounded bg-black/65 text-white">
                        <Maximize2 className="w-3.5 h-3.5" />
                      </span>
                    </button>
                    <div className="p-2 space-y-1.5">
                      <input
                        type="text"
                        list="havoc-photo-captions"
                        value={ph.caption ?? ph.watermark.caption ?? ''}
                        onChange={(e) => {
                          const nextCap = e.target.value;
                          commitPhotos((prev) =>
                            prev.map((x) =>
                              x.id === ph.id
                                ? {
                                    ...x,
                                    caption: nextCap,
                                    watermark: {
                                      ...x.watermark,
                                      caption: nextCap,
                                    },
                                  }
                                : x,
                            ),
                          );
                        }}
                        placeholder="Legenda (ex: Base do poste, Cruzeta/Trafo, Sacada...)"
                        className={`w-full rounded border px-2 py-1 text-[11px] ${inputBg}`}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <button
                          type="button"
                          disabled={analyzingId === ph.id}
                          onClick={() => handleAnalyzePhoto(ph)}
                          className="flex-1 py-1 px-2 rounded bg-purple-600/20 border border-purple-500/40 text-purple-300 text-[10px] font-bold flex items-center justify-center gap-1"
                        >
                          <Sparkles className="w-3 h-3" />
                          {analyzingId === ph.id
                            ? 'Analisando...'
                            : 'Analisar Poste IA'}
                        </button>
                        <button
                          type="button"
                          disabled={analyzingFenceId === ph.id}
                          onClick={() => handleAnalyzeFencePhoto(ph)}
                          className="flex-1 py-1 px-2 rounded bg-sky-600/20 border border-sky-500/40 text-sky-300 text-[10px] font-bold flex items-center justify-center gap-1"
                        >
                          <Sparkles className="w-3 h-3" />
                          {analyzingFenceId === ph.id
                            ? 'Analisando...'
                            : 'Cerca IA (FAF/FAL)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            commitDeletedIds((d) => [...d, ph.id]);
                            commitPhotos((p) => p.filter((x) => x.id !== ph.id));
                          }}
                          className="p-1.5 rounded bg-red-500/20 text-red-400"
                          title="Excluir somente esta foto"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={savingGalleryId === ph.id}
                          onClick={() => void handleSavePointPhotoToGallery(ph, idx)}
                          className="w-full py-1 px-2 rounded bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold flex items-center justify-center gap-1 disabled:opacity-50"
                          title="Salvar cópia na Galeria do aparelho (Pictures/Havoc)"
                        >
                          <Download className="w-3 h-3" />
                          {savingGalleryId === ph.id
                            ? 'Salvando...'
                            : 'Salvar na Galeria'}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                <datalist id="havoc-photo-captions">
                  <option value="Base do poste" />
                  <option value="Cruzeta / Transformador" />
                  <option value="Afastamento da sacada" />
                  <option value="Vista geral do trecho" />
                  <option value="Cerca / Divisa" />
                  <option value="Placa / Identificação" />
                </datalist>
              </div>
            ) : (
              <p className="text-xs opacity-60 text-center py-2">
                Nenhuma foto vinculada a este ponto ainda.
              </p>
            )}
            {fullscreenPhoto && (
              <div
                className="fixed inset-0 z-[1200] bg-black/95 flex flex-col items-center justify-center p-4"
                onClick={() => setFullscreenPhoto(null)}
              >
                <button
                  type="button"
                  onClick={() => setFullscreenPhoto(null)}
                  className="absolute top-4 right-4 p-2 rounded-full bg-slate-800 text-white"
                >
                  <X className="w-5 h-5" />
                </button>
                <img
                  src={resolvePhotoFullSrc(fullscreenPhoto)}
                  decoding="async"
                  alt={fullscreenPhoto.caption || code}
                  className="max-w-full max-h-[82vh] object-contain rounded-lg"
                />
                <div className="mt-2 text-xs text-slate-200 text-center">
                  <b>
                    {formatPhotoSequenceLabel(
                      code,
                      Math.max(
                        0,
                        photos.findIndex((p) => p.id === fullscreenPhoto.id),
                      ),
                      photos.length,
                    )}
                  </b>
                  {fullscreenPhoto.caption ? ` — ${fullscreenPhoto.caption}` : ''} •{' '}
                  E:{fullscreenPhoto.watermark.easting.toFixed(1)} N:
                  {fullscreenPhoto.watermark.northing.toFixed(1)}
                </div>
                <div
                  className="mt-3 flex flex-col items-center gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={savingGalleryId === fullscreenPhoto.id}
                    onClick={() =>
                      void handleSavePointPhotoToGallery(
                        fullscreenPhoto,
                        Math.max(
                          0,
                          photos.findIndex((p) => p.id === fullscreenPhoto.id),
                        ),
                      )
                    }
                    className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow-lg disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    {savingGalleryId === fullscreenPhoto.id
                      ? 'Salvando na Galeria...'
                      : 'Salvar na Galeria'}
                  </button>
                  {galleryNotice && (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-[11px] font-bold text-emerald-200">
                      {galleryNotice}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-700/60">
            <button
              type="button"
              onClick={() => {
                stopLiveCamera();
                onClose();
              }}
              className="px-4 py-2.5 rounded-xl border border-slate-600 text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-lg"
            >
              <Check className="w-4 h-4" />
              {saving ? 'Salvando...' : 'Salvar Ponto'}
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};
