import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Maximize2,
  Mic,
  MicOff,
  Sparkles,
  Trash2,
  Upload,
  Video,
  X,
  Zap,
} from 'lucide-react';
import {
  CEMIG_COLORS,
  type ElevationSource,
  type FenceAiAnalysis,
  type FenceRecord,
  type FenceType,
  type FieldPhoto,
  type GnssFixQuality,
  type GuyWireType,
  type LiveTelemetry,
  type PoleAiAnalysis,
  type PoleStatus,
  type PoleType,
  type Project,
  type SurveyPoint,
  type SurveyorProfile,
  type SwitchType,
  type WatermarkMeta,
} from '../types/models';
import { latLngToUtm, utmDistanceM } from '../lib/coords';
import { formatFixQualityLabel } from '../lib/manualCapture';
import {
  formatPhotoSequenceLabel,
  readFileAsDataUrl,
} from '../lib/photoAttachments';
import {
  parseVoiceCroquiCommand,
  type ParsedVoiceCommand,
} from '../lib/voiceParser';
import { startHybridSpeechRecognition } from '../lib/voiceRecognitionService';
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
  onAddFence?: (fence: FenceRecord) => Promise<void>;
  surveyorProfile?: SurveyorProfile;
  onSaveSurveyorProfile?: (
    profile: SurveyorProfile,
    saveAsDefault: boolean,
  ) => Promise<void>;
  initialVoiceDraft?: ParsedVoiceCommand | null;
  geminiApiKey?: string;
  sunlightMode: boolean;
  onClose: () => void;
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

export const PointCaptureModal: React.FC<PointCaptureModalProps> = ({
  isOpen,
  project,
  telemetry,
  existingPoint,
  initialLatLng,
  nextSequenceNumber,
  existingPhotos,
  allPoints = [],
  onAddFence,
  surveyorProfile,
  onSaveSurveyorProfile,
  initialVoiceDraft,
  geminiApiKey,
  sunlightMode,
  onClose,
  onSavePoint,
}) => {
  const seq = existingPoint?.sequenceNumber ?? nextSequenceNumber;
  const pointId = existingPoint?.id ?? `pt-${Date.now()}`;
  const defaultCode =
    existingPoint?.code ?? `PT-${String(seq).padStart(3, '0')}`;

  const initLat = existingPoint?.lat ?? initialLatLng?.lat ?? telemetry.lat;
  const initLng = existingPoint?.lng ?? initialLatLng?.lng ?? telemetry.lng;
  const initUtm = latLngToUtm(initLat, initLng, project.utmZone);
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
    existingPoint?.status ?? initialVoiceDraft?.status ?? 'IMPLANTAR',
  );
  const [poleType, setPoleType] = useState<PoleType>(
    existingPoint?.poleType ?? initialVoiceDraft?.poleType ?? 'CIRCULAR',
  );
  const [poleHeightM, setPoleHeightM] = useState<number>(
    existingPoint?.poleHeightM ?? initialVoiceDraft?.poleHeightM ?? 11,
  );
  const [poleLoadDaN, setPoleLoadDaN] = useState<number>(
    existingPoint?.poleLoadDaN ?? initialVoiceDraft?.poleLoadDaN ?? 300,
  );
  const [structureMt, setStructureMt] = useState(
    existingPoint?.structureMt ?? initialVoiceDraft?.structureMt ?? 'N1',
  );
  const [structureBt, setStructureBt] = useState(
    existingPoint?.structureBt ?? initialVoiceDraft?.structureBt ?? 'SI-1',
  );
  const [transformerKva, setTransformerKva] = useState<string>(
    existingPoint?.transformerKva
      ? String(existingPoint.transformerKva)
      : initialVoiceDraft?.transformerKva
        ? String(initialVoiceDraft.transformerKva)
        : '',
  );
  const [luminaireType, setLuminaireType] = useState(
    existingPoint?.luminaireType ?? initialVoiceDraft?.luminaireType ?? 'LED 150W',
  );
  const [luminaireArm, setLuminaireArm] = useState(
    existingPoint?.luminaireArm ?? 'Braço curvo 2,0m',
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
      Boolean(existingPoint?.transformerKva ?? initialVoiceDraft?.transformerKva),
  );
  const [switchType, setSwitchType] = useState<SwitchType | ''>(
    existingPoint?.switchType ?? initialVoiceDraft?.switchType ?? '',
  );
  const [grounding, setGrounding] = useState(existingPoint?.grounding ?? false);
  const [elevation, setElevation] = useState<number>(initElev);
  const [notes, setNotes] = useState(
    existingPoint?.notes ?? initialVoiceDraft?.notes ?? '',
  );
  const [modalTab, setModalTab] = useState<'POINT' | 'SURVEYOR'>('POINT');
  const [voicePartialText, setVoicePartialText] = useState('');
  const stopVoiceRef = useRef<(() => void) | null>(null);

  // Photos & Camera
  const [photos, setPhotos] = useState<FieldPhoto[]>(existingPhotos);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const [fullscreenPhoto, setFullscreenPhoto] = useState<FieldPhoto | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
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
    easting: initUtm.easting,
    northing: initUtm.northing,
    utmZone: initUtm.zone,
    utmHemisphere: initUtm.hemisphere,
    elevation,
    elevationSource: resolvedElevSource,
    lat: initLat,
    lng: initLng,
    accuracyM: resolvedAccuracyM,
    azimuthDeg: existingPoint?.azimuthDeg ?? telemetry.headingDeg,
    capturedAt: new Date().toISOString(),
    notes,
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
      if (parsed.structureMt) setStructureMt(parsed.structureMt);
      if (parsed.structureBt) setStructureBt(parsed.structureBt);
      if (parsed.luminaireType) setLuminaireType(parsed.luminaireType);
      if (parsed.transformerKva) {
        setTransformerKva(String(parsed.transformerKva));
        setHasSurgeArrester(true);
      }
      if (parsed.hasSurgeArrester) setHasSurgeArrester(true);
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

  const startLiveCamera = async () => {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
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
        'Câmera não disponível ou sem permissão. Use "Enviar Foto" ou "Foto Simulada".',
      );
    }
  };

  const stopLiveCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  const captureFromVideo = async () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const rawDataUrl = canvas.toDataURL('image/jpeg', 0.9);
    stopLiveCamera();
    await addStampedPhoto(rawDataUrl);
  };

  const addStampedPhoto = async (
    rawDataUrl: string,
    indexOffset = 0,
    batchSize = 1,
  ) => {
    const idx = photos.length + indexOffset;
    const total = photos.length + batchSize;
    const meta = buildWatermarkMeta(idx, total);
    const { dataUrl, thumbnailDataUrl } = await renderWatermarkedPhoto(
      rawDataUrl,
      meta,
    );
    const newPhoto: FieldPhoto = {
      id: `ph-${Date.now()}-${indexOffset}-${Math.random().toString(36).slice(2, 6)}`,
      projectId: project.id,
      pointId,
      dataUrl,
      thumbnailDataUrl,
      watermark: meta,
      caption: '',
      createdAt: meta.capturedAt,
    };
    setPhotos((prev) => [...prev, newPhoto]);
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
      `${code} • ${poleType} ${poleHeightM}/${poleLoadDaN} • ${structureMt || 'BT'}`,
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
    setPhotos((prev) => [...prev, newPhoto]);
  };

  const handleAnalyzePhoto = async (photo: FieldPhoto) => {
    setAnalyzingId(photo.id);
    try {
      const analysis = await analyzePolePhoto(
        photo.dataUrl,
        geminiApiKey,
        `${poleType} ${notes}`,
      );
      setAiResult(analysis);
      setPhotos((prev) =>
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
        photo.dataUrl,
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
      const now = new Date().toISOString();
      const point: SurveyPoint = {
        id: pointId,
        projectId: project.id,
        code: code.trim() || defaultCode,
        sequenceNumber: seq,
        lat: initLat,
        lng: initLng,
        easting: initUtm.easting,
        northing: initUtm.northing,
        utmZone: initUtm.zone,
        utmHemisphere: initUtm.hemisphere,
        elevation: Number(elevation),
        elevationSource: resolvedElevSource,
        accuracyM: resolvedAccuracyM,
        fixQuality: resolvedFixQuality,
        azimuthDeg: existingPoint?.azimuthDeg ?? telemetry.headingDeg,
        status,
        poleType,
        poleHeightM,
        poleLoadDaN,
        structureMt: structureMt.trim() || undefined,
        structureBt: structureBt.trim() || undefined,
        transformerKva: transformerKva ? Number(transformerKva) : undefined,
        hasSurgeArrester: transformerKva ? hasSurgeArrester : false,
        switchType: switchType || undefined,
        luminaireType: luminaireType.trim() || undefined,
        luminaireArm: luminaireArm.trim() || undefined,
        grounding,
        guyWire:
          guyWire.trim() ||
          (guyWireType === 'ANCORA_SOLO'
            ? 'Estai de âncora/solo'
            : guyWireType === 'SUBSOLO_PASSEIO'
              ? 'Estai de subsolo/passeio'
              : undefined),
        guyWireType: guyWireType || undefined,
        notes: notes.trim(),
        createdAt: existingPoint?.createdAt ?? now,
        updatedAt: now,
      };
      await onSavePoint(point, photos, deletedIds);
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

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className={`w-full sm:max-w-2xl max-h-[94vh] rounded-t-2xl sm:rounded-2xl border flex flex-col shadow-2xl ${cardBg}`}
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
            </div>
            <p className="text-[11px] font-mono opacity-75">
              SIRGAS 2000 {initUtm.zone}
              {initUtm.hemisphere}: E {initUtm.easting.toFixed(2)}m | N{' '}
              {initUtm.northing.toFixed(2)}m | ±{resolvedAccuracyM.toFixed(2)}m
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
            <div className="grid grid-cols-3 gap-2">
              {(['IMPLANTAR', 'EXISTENTE', 'RETIRAR'] as PoleStatus[]).map(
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
          </div>

          {/* ID, Elevation & Pole Type */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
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
              <label className="text-[11px] font-semibold opacity-75">
                Cota Z (m)
              </label>
              <input
                type="number"
                step="0.01"
                value={elevation}
                onChange={(e) => setElevation(Number(e.target.value))}
                className={`mt-1 w-full rounded-lg border px-2.5 py-2 text-xs font-mono ${inputBg}`}
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold opacity-75">
                Tipo de Poste
              </label>
              <select
                value={poleType}
                onChange={(e) => setPoleType(e.target.value as PoleType)}
                className={`mt-1 w-full rounded-lg border px-2 py-2 text-xs ${inputBg}`}
              >
                <option value="CIRCULAR">Circular Concreto</option>
                <option value="DUPLO_T">Duplo T (DT)</option>
                <option value="MADEIRA">Madeira</option>
                <option value="METALICO">Metálico</option>
                <option value="FIBRA">Fibra</option>
                <option value="PONTO_TOPOGRAFICO">Ponto Topográfico</option>
              </select>
              <div className="flex gap-1 mt-1">
                {(
                  [
                    ['CIRCULAR', 'Circular'],
                    ['DUPLO_T', 'Duplo T'],
                    ['MADEIRA', 'Madeira'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setPoleType(val)}
                    className={`flex-1 py-0.5 rounded text-[10px] font-bold border ${
                      poleType === val
                        ? 'border-amber-500 bg-amber-500/20 text-amber-400'
                        : 'border-slate-700 opacity-65'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold opacity-75">
                Altura / Esforço
              </label>
              <select
                value={`${poleHeightM}/${poleLoadDaN}`}
                onChange={(e) => {
                  const [h, l] = e.target.value.split('/').map(Number);
                  setPoleHeightM(h);
                  setPoleLoadDaN(l);
                }}
                className={`mt-1 w-full rounded-lg border px-2 py-2 text-xs font-mono ${inputBg}`}
              >
                {HEIGHT_LOAD_PRESETS.map((p) => (
                  <option key={p} value={p}>
                    {p} daN
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Structures & IP */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="text-[11px] font-semibold opacity-75">
                Estrutura MT (ND 2.7)
              </label>
              <input
                type="text"
                value={structureMt}
                onChange={(e) => setStructureMt(e.target.value)}
                placeholder="N1, N4, CE1..."
                className={`mt-1 w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold opacity-75">
                Estrutura BT
              </label>
              <input
                type="text"
                value={structureBt}
                onChange={(e) => setStructureBt(e.target.value)}
                placeholder="SI-1, SI-3..."
                className={`mt-1 w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold opacity-75">
                Luminária IP (ND 4.5)
              </label>
              <input
                type="text"
                value={luminaireType}
                onChange={(e) => setLuminaireType(e.target.value)}
                placeholder="LED 150W"
                className={`mt-1 w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold opacity-75">
                Trafo (kVA)
              </label>
              <input
                type="number"
                step="0.5"
                value={transformerKva}
                onChange={(e) => setTransformerKva(e.target.value)}
                placeholder="Ex: 75"
                className={`mt-1 w-full rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
              />
            </div>
          </div>

          {/* Equipamentos Padrão CEMIG (Estais, Transformador + Para-raios, Chaves) */}
          <div className="rounded-xl border border-slate-700/70 p-3 space-y-2.5 bg-slate-950/30">
            <div className="text-[11px] font-black uppercase tracking-wider text-amber-400">
              Equipamentos Padrão CEMIG (Blocos Croqui & CAD)
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-semibold opacity-75 block mb-1">
                  Estai no Poste
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['', 'Nenhum'],
                      ['ANCORA_SOLO', 'Âncora / Solo'],
                      ['SUBSOLO_PASSEIO', 'Subsolo / Passeio'],
                    ] as const
                  ).map(([val, lbl]) => {
                    const active = guyWireType === val;
                    return (
                      <button
                        key={val || 'NONE'}
                        type="button"
                        onClick={() => {
                          setGuyWireType(val);
                          if (!val) setGuyWire('');
                          else if (val === 'ANCORA_SOLO')
                            setGuyWire('Estai de âncora/solo');
                          else setGuyWire('Estai de subsolo/passeio');
                        }}
                        className={`p-1.5 rounded-lg border text-[10px] font-bold flex flex-col items-center gap-1 ${
                          active
                            ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                            : 'border-slate-700 opacity-75'
                        }`}
                      >
                        {val ? (
                          <svg width={36} height={18} viewBox="-4 -9 34 18">
                            <GuyWireSymbol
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
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-700/40">
              <div className="flex items-center gap-2">
                <svg width={32} height={24} viewBox="-16 -16 32 28">
                  <TransformerSymbol
                    kva={transformerKva ? Number(transformerKva) : 75}
                    color={CEMIG_COLORS[status].hex}
                    hasSurgeArrester={hasSurgeArrester}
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
                Braço IP / Estaiamento
              </label>
              <div className="flex gap-2 mt-1">
                <input
                  type="text"
                  value={luminaireArm}
                  onChange={(e) => setLuminaireArm(e.target.value)}
                  placeholder="Braço curvo 2,0m"
                  className={`w-1/2 rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
                />
                <input
                  type="text"
                  value={guyWire}
                  onChange={(e) => setGuyWire(e.target.value)}
                  placeholder="Estai (se houver)"
                  className={`w-1/2 rounded-lg border px-2.5 py-2 text-xs ${inputBg}`}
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
                Aterramento no ponto (haste/malha)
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
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={startLiveCamera}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs flex items-center gap-1"
                >
                  <Video className="w-3.5 h-3.5" />
                  + Adicionar Foto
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
              <div className="relative rounded-xl overflow-hidden bg-black border border-amber-500">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full max-h-60 object-cover"
                />
                <div className="absolute bottom-2 inset-x-2 bg-black/70 text-[10px] font-mono text-slate-200 px-2 py-1 rounded flex justify-between items-center">
                  <span>
                    {code} | E:{initUtm.easting.toFixed(1)} N:{initUtm.northing.toFixed(1)} Z:{elevation.toFixed(1)}m
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={captureFromVideo}
                      className="px-3 py-1 rounded bg-amber-500 text-slate-950 font-bold"
                    >
                      Capturar
                    </button>
                    <button
                      type="button"
                      onClick={stopLiveCamera}
                      className="px-2 py-1 rounded bg-slate-700 text-white"
                    >
                      Fechar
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
                        src={ph.dataUrl}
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
                          setPhotos((prev) =>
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
                            setDeletedIds((d) => [...d, ph.id]);
                            setPhotos((p) => p.filter((x) => x.id !== ph.id));
                          }}
                          className="p-1.5 rounded bg-red-500/20 text-red-400"
                          title="Excluir somente esta foto"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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
                  src={fullscreenPhoto.dataUrl}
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
};
