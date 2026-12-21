import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Copy,
  FileDown,
  Mic,
  MicOff,
  Plus,
  RotateCw,
  Ruler,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  ClearancePhoto,
  ClearanceRecord,
  ClearanceSituationNumber,
  LiveTelemetry,
  Project,
  SurveyPoint,
} from '../types/models';
import {
  CLEARANCE_SITUATIONS,
  MIN_CLEARANCE_BT_M,
  MIN_CLEARANCE_MT_M,
  buildDefaultDimensions,
  defaultClearanceStamp,
  detectBuildingSideByCrossProduct,
  evaluateClearanceSafety,
  extractRealClearanceMetrics,
  getClearanceSituation,
  mapLinkedPolesRealDistances,
  parseSpokenDimension,
  type DimensionCategory,
} from '../lib/clearanceTemplates';
import type { ClearanceDraftSeed } from '../lib/manualCapture';
import {
  ClearanceDiagramSvg,
  SituationMiniPreview,
} from './ClearanceDiagramSvg';
import { renderWatermarkedPhoto } from '../lib/watermark';
import { generateClearancePranchaPdfBlob } from '../lib/exporters/clearancePdfExporter';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
} from '../lib/exporters/exportFileHelper';
import { startHybridSpeechRecognition } from '../lib/voiceRecognitionService';

interface ClearancePanelProps {
  project: Project;
  points: SurveyPoint[];
  clearances: ClearanceRecord[];
  telemetry: LiveTelemetry;
  pendingSeed?: ClearanceDraftSeed | null;
  onConsumePendingSeed?: () => void;
  sunlightMode: boolean;
  onSaveClearance: (record: ClearanceRecord) => Promise<void>;
  onDeleteClearance: (id: string) => Promise<void>;
}

const CATEGORY_LABELS: Record<DimensionCategory, string> = {
  GERAL: 'Cotas Gerais (Poste ao Meio-Fio & Passeio)',
  EDIFICACAO: 'Cotas da Edificação',
  AVANCO: 'Cotas de Avanço (Sacada / Marquise)',
  ESQUINA: 'Cotas de Esquina',
  REDE: 'Afastamentos Críticos à Rede (BT / MT)',
};

export const ClearancePanel: React.FC<ClearancePanelProps> = ({
  project,
  points,
  clearances,
  telemetry,
  pendingSeed,
  onConsumePendingSeed,
  sunlightMode,
  onSaveClearance,
  onDeleteClearance,
}) => {
  const diagramSvgRef = useRef<SVGSVGElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const createBlankDraft = (
    sitNum: ClearanceSituationNumber = 1,
    side?: string,
  ): ClearanceRecord => {
    const spec = getClearanceSituation(sitNum);
    const now = new Date().toISOString();
    const baseStamp = defaultClearanceStamp(
      project.surveyor?.fullName || project.responsibleEngineer,
    );
    return {
      id: `af-${Date.now()}`,
      projectId: project.id,
      code: `AF-${String(clearances.length + 1).padStart(3, '0')}`,
      situationNumber: sitNum,
      title: spec.fullTitle,
      northRotationDeg: Math.round(telemetry.headingDeg),
      flyingTapActive: spec.hasFlyingTapOption ? false : undefined,
      formSide: side ?? spec.formSideOptions?.[0],
      ladoEdificacao: 'ESQUERDO',
      linkedPoles: {},
      dimensions: buildDefaultDimensions(sitNum),
      stamp: {
        ...baseStamp,
        lev: project.surveyor?.fullName || baseStamp.lev,
        proj: project.surveyor?.fullName || baseStamp.proj,
      },
      photos: [],
      anchorEasting: telemetry.easting,
      anchorNorthing: telemetry.northing,
      anchorElevation: telemetry.elevation,
      anchorAzimuthDeg: telemetry.headingDeg,
      createdAt: now,
      updatedAt: now,
    };
  };

  const [draft, setDraft] = useState<ClearanceRecord>(() =>
    clearances[0] ? { ...clearances[0] } : createBlankDraft(1),
  );
  const [selectedDimKey, setSelectedDimKey] = useState<string | null>(
    'd_rede_bt',
  );
  const [listeningDim, setListeningDim] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    if (!pendingSeed) return;
    const base = createBlankDraft(draft.situationNumber);
    const updated: ClearanceRecord = {
      ...base,
      anchorEasting: pendingSeed.anchorEasting,
      anchorNorthing: pendingSeed.anchorNorthing,
      anchorElevation: pendingSeed.anchorElevation,
      anchorAzimuthDeg: pendingSeed.anchorAzimuthDeg,
      customBuildingPolyUtm: pendingSeed.customBuildingPolyUtm,
      dimensions: {
        ...base.dimensions,
        ...(pendingSeed.facadeLengthM !== undefined
          ? { d_comp_edif: pendingSeed.facadeLengthM }
          : {}),
      },
    };
    setDraft(updated);
    setStatusMsg('Vértices / âncora da edificação importados da Mira Satélite!');
    onConsumePendingSeed?.();
  }, [pendingSeed]);

  const spec = getClearanceSituation(draft.situationNumber);
  const safety = useMemo(
    () => evaluateClearanceSafety(draft.dimensions),
    [draft.dimensions],
  );
  const realMetrics = useMemo(
    () => extractRealClearanceMetrics(draft, points),
    [draft, points],
  );

  const linkedPointCodes = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [role, ptId] of Object.entries(draft.linkedPoles)) {
      const pt = points.find((p) => p.id === ptId);
      if (pt) out[role] = pt.code;
    }
    return out;
  }, [draft.linkedPoles, points]);

  const selectSituation = (num: ClearanceSituationNumber) => {
    const nextSpec = getClearanceSituation(num);
    const defaults = buildDefaultDimensions(num);
    // Preserve matching keys already typed by user
    const merged: Record<string, number> = {};
    for (const d of nextSpec.dimensions) {
      merged[d.key] = draft.dimensions[d.key] ?? defaults[d.key];
    }
    setDraft((prev) => ({
      ...prev,
      situationNumber: num,
      title: nextSpec.fullTitle,
      flyingTapActive: nextSpec.hasFlyingTapOption ? prev.flyingTapActive ?? false : undefined,
      formSide: nextSpec.formSideOptions?.[0],
      dimensions: merged,
    }));
    setSelectedDimKey(nextSpec.dimensions[0]?.key ?? null);
  };

  const updateDimension = (key: string, value: number) => {
    setDraft((prev) => ({
      ...prev,
      dimensions: {
        ...prev.dimensions,
        [key]: Number.isFinite(value) ? value : 0,
      },
    }));
  };

  const handleLinkPole = (role: string, pointId: string) => {
    const pt = points.find((p) => p.id === pointId);
    let mappedSpanMsg: number | undefined;
    setDraft((prev) => {
      const nextLinked = { ...prev.linkedPoles };
      if (pointId) nextLinked[role] = pointId;
      else delete nextLinked[role];

      const p1 = nextLinked.P1 ? points.find((p) => p.id === nextLinked.P1) : undefined;
      const p2 = nextLinked.P2 ? points.find((p) => p.id === nextLinked.P2) : undefined;
      const autoSide =
        p1 && p2
          ? detectBuildingSideByCrossProduct(p1, p2, {
              easting: prev.anchorEasting,
              northing: prev.anchorNorthing,
            })
          : prev.ladoEdificacao;

      const updated: ClearanceRecord = {
        ...prev,
        linkedPoles: nextLinked,
        ladoEdificacao: autoSide ?? prev.ladoEdificacao ?? 'ESQUERDO',
        anchorEasting: pt ? pt.easting : prev.anchorEasting,
        anchorNorthing: pt ? pt.northing : prev.anchorNorthing,
        anchorElevation: pt ? pt.elevation : prev.anchorElevation,
      };
      const mapped = mapLinkedPolesRealDistances(updated, points);
      mappedSpanMsg = mapped.mappedSpanMeters;
      return mapped.record;
    });
    if (mappedSpanMsg !== undefined && mappedSpanMsg >= 3) {
      setStatusMsg(
        `Vão real UTM P1-P2 (${mappedSpanMsg.toFixed(2).replace('.', ',')} m) mapeado automaticamente nas cotas.`,
      );
    }
  };

  const handleVoiceDimension = async () => {
    if (!selectedDimKey) return;
    await startHybridSpeechRecognition({
      onListeningChange: (on) => setListeningDim(on),
      onFinal: (txt) => {
        const val = parseSpokenDimension(txt);
        if (val !== null) {
          updateDimension(selectedDimKey, val);
          setStatusMsg(`Voz "${txt}" → ${val.toFixed(2)} m`);
        } else {
          setStatusMsg(`Não entendi o valor em "${txt}".`);
        }
      },
      onError: (msg) => setStatusMsg(msg),
    });
  };

  const handleAttachPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      const stamped = await renderWatermarkedPhoto(reader.result, {
        projectName: project.name,
        pointCode: `${draft.code} SIT-${String(draft.situationNumber).padStart(2, '0')}`,
        status: safety.unsafe ? 'IMPLANTAR' : 'EXISTENTE',
        easting: draft.anchorEasting,
        northing: draft.anchorNorthing,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
        elevation: draft.anchorElevation,
        elevationSource: telemetry.elevationSource,
        lat: telemetry.lat,
        lng: telemetry.lng,
        accuracyM: telemetry.accuracyM,
        azimuthDeg: draft.northRotationDeg,
        capturedAt: new Date().toISOString(),
        municipality: project.municipality,
        technicianName:
          project.surveyor?.fullName || project.responsibleEngineer || undefined,
        notes: `Afast. dBT=${safety.btDistanceM.toFixed(2)}m | dMT=${safety.mtDistanceM.toFixed(2)}m`,
      });
      const ph: ClearancePhoto = {
        id: `af-ph-${Date.now()}`,
        dataUrl: stamped.dataUrl,
        thumbnailDataUrl: stamped.thumbnailDataUrl,
        caption: `Fachada / Avanço — ${spec.shortTitle}`,
        capturedAt: new Date().toISOString(),
      };
      setDraft((prev) => ({ ...prev, photos: [...prev.photos, ph] }));
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSave = async () => {
    const toSave: ClearanceRecord = {
      ...draft,
      updatedAt: new Date().toISOString(),
    };
    await onSaveClearance(toSave);
    setDraft(toSave);
    setStatusMsg(`${toSave.code} salvo offline com sucesso!`);
    setTimeout(() => setStatusMsg(''), 3000);
  };

  const handleDuplicateSecondForm = async () => {
    const secondSide =
      spec.formSideOptions?.[1] ??
      (draft.situationNumber === 7 || draft.situationNumber === 8
        ? 'Formulário Poste 05 (2/2)'
        : 'Lado Via Transversal (2/2)');
    const now = new Date().toISOString();
    const copy: ClearanceRecord = {
      ...draft,
      id: `af-${Date.now()}`,
      code: `AF-${String(clearances.length + 1).padStart(3, '0')}`,
      formSide: secondSide,
      stamp: {
        ...draft.stamp,
        folha: '02/02',
      },
      createdAt: now,
      updatedAt: now,
    };
    await onSaveClearance(copy);
    setDraft(copy);
    setStatusMsg(`2º formulário (${copy.code}) criado!`);
    setTimeout(() => setStatusMsg(''), 3000);
  };

  const handleExportPranchaPdf = async () => {
    setExportingPdf(true);
    try {
      let diagramPng: string | undefined;
      if (diagramSvgRef.current) {
        const clone = diagramSvgRef.current.cloneNode(true) as SVGSVGElement;
        clone
          .querySelectorAll('[data-havoc-screen-only="true"]')
          .forEach((el) => el.remove());
        const xml = new XMLSerializer().serializeToString(clone);
        const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);
        diagramPng = await new Promise<string | undefined>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = 1520;
            canvas.height = 820;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#0B1120';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL('image/png'));
            } else {
              resolve(undefined);
            }
            URL.revokeObjectURL(url);
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(undefined);
          };
          img.src = url;
        });
      }
      const pdfBlob = generateClearancePranchaPdfBlob(
        project,
        draft,
        points,
        diagramPng,
      );
      const sitStr = String(draft.situationNumber).padStart(2, '0');
      const filename = buildServiceExportFilename(
        project.name,
        `${draft.code}_situacao_${sitStr}`,
        'pdf',
      );
      const res = await exportFileNativeOrWeb({
        filename,
        blob: pdfBlob,
        mimeType: 'application/pdf',
        dialogTitle: `Prancha CEMIG ${draft.code}`,
      });
      setStatusMsg(
        res.mode === 'NATIVE_SHARE'
          ? `Prancha ${filename} pronta para salvar/compartilhar!`
          : `Prancha ${filename} gerada com sucesso!`,
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-800 text-slate-100';

  const selectedDimSpec = spec.dimensions.find((d) => d.key === selectedDimKey);

  // Group dimensions by category
  const groupedDims = useMemo(() => {
    const order: DimensionCategory[] = [
      'REDE',
      'AVANCO',
      'ESQUINA',
      'EDIFICACAO',
      'GERAL',
    ];
    return order
      .map((cat) => ({
        category: cat,
        title: CATEGORY_LABELS[cat],
        items: spec.dimensions.filter((d) => d.category === cat),
      }))
      .filter((g) => g.items.length > 0);
  }, [spec]);

  return (
    <div className="space-y-3 text-xs pb-8">
      {/* Saved Clearances Bar */}
      <div className={`rounded-2xl border p-3 flex flex-wrap items-center justify-between gap-2 ${cardBg}`}>
        <div className="flex flex-wrap items-center gap-1.5">
          <Ruler className="w-4 h-4 text-amber-400" />
          <span className="font-black text-sm">
            Afastamento Predial CEMIG (Situações 01–10)
          </span>
          {clearances.map((cl) => (
            <button
              key={cl.id}
              type="button"
              onClick={() => setDraft({ ...cl })}
              className={`px-2.5 py-1 rounded-full border text-[11px] font-bold flex items-center gap-1 ${
                draft.id === cl.id
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'border-slate-700 opacity-80'
              }`}
            >
              <span>
                {cl.code} (Sit.{String(cl.situationNumber).padStart(2, '0')})
              </span>
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteClearance(cl.id);
                }}
                className="text-red-500 ml-0.5"
                title="Excluir"
              >
                ×
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setDraft(createBlankDraft(draft.situationNumber))}
            className="px-2.5 py-1.5 rounded-xl border border-amber-500/50 bg-amber-500/15 text-amber-300 font-bold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            + Novo Afastamento Predial
          </button>
          <div className="flex items-center gap-1 border-l border-slate-700 pl-1.5">
            <button
              type="button"
              onClick={() => setDraft((prev) => ({ ...prev, ladoEdificacao: 'ESQUERDO' }))}
              className={`px-2 py-1.5 rounded-xl border text-[10px] font-bold ${
                (draft.ladoEdificacao ?? 'ESQUERDO') === 'ESQUERDO'
                  ? 'bg-sky-500 text-slate-950 border-sky-300'
                  : 'border-slate-700 opacity-80'
              }`}
            >
              Lado Esquerdo
            </button>
            <button
              type="button"
              onClick={() => setDraft((prev) => ({ ...prev, ladoEdificacao: 'DIREITO' }))}
              className={`px-2 py-1.5 rounded-xl border text-[10px] font-bold ${
                draft.ladoEdificacao === 'DIREITO'
                  ? 'bg-sky-500 text-slate-950 border-sky-300'
                  : 'border-slate-700 opacity-80'
              }`}
            >
              Lado Direito
            </button>
            <button
              type="button"
              onClick={() =>
                setDraft((prev) => ({
                  ...prev,
                  ladoEdificacao:
                    (prev.ladoEdificacao ?? 'ESQUERDO') === 'ESQUERDO'
                      ? 'DIREITO'
                      : 'ESQUERDO',
                }))
              }
              className="px-2 py-1.5 rounded-xl border border-amber-500/40 text-amber-300 text-[10px] font-bold"
              title="Inverter lado da edificação em relação à rede"
            >
              Inverter Lado ↔
            </button>
          </div>
          {realMetrics.linkedSpanMeters !== undefined && (
            <span className="px-2 py-1 rounded-lg border border-sky-500/40 bg-sky-500/10 text-sky-300 text-[10px] font-bold font-mono">
              Vão real UTM: {realMetrics.linkedSpanMeters.toFixed(2).replace('.', ',')} m
            </span>
          )}
          <button
            type="button"
            onClick={handleSave}
            className="px-3 py-1.5 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center gap-1"
          >
            <Save className="w-3.5 h-3.5" />
            Salvar
          </button>
          <button
            type="button"
            disabled={exportingPdf}
            onClick={handleExportPranchaPdf}
            className="px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-black flex items-center gap-1"
          >
            <FileDown className="w-3.5 h-3.5" />
            {exportingPdf ? 'Gerando...' : 'Exportar Prancha PDF'}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-bold">
          {statusMsg}
        </div>
      )}

      {/* 1. Visual Selector of the 10 CEMIG Situations */}
      <div className={`rounded-2xl border p-3 space-y-2 ${cardBg}`}>
        <div className="text-[11px] font-black uppercase tracking-wider opacity-75">
          1. Selecione o Modelo Oficial CEMIG (Situações 01 a 10)
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {CLEARANCE_SITUATIONS.map((s) => {
            const active = draft.situationNumber === s.number;
            return (
              <button
                key={s.number}
                type="button"
                onClick={() => selectSituation(s.number)}
                className={`rounded-xl border p-2 text-left transition flex flex-col gap-1 ${
                  active
                    ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-lg'
                    : 'border-slate-700/80 hover:border-amber-500/60'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-black text-[11px]">{s.shortTitle}</span>
                  {s.hasAvanco && (
                    <span
                      className={`px-1.5 py-0.2 rounded text-[9px] font-black ${
                        active
                          ? 'bg-slate-950 text-amber-400'
                          : 'bg-red-500/20 text-red-400'
                      }`}
                    >
                      AVANÇO
                    </span>
                  )}
                </div>
                <SituationMiniPreview situationNumber={s.number} active={active} />
                <div className="text-[9.5px] leading-tight line-clamp-2 opacity-85">
                  {s.description}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Automatic CEMIG Normative & Safety Alerts */}
      {spec.normativeWarning && (
        <div className="rounded-xl border border-amber-500/50 bg-amber-500/15 p-3 text-amber-300 font-semibold flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-start gap-2 flex-1">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>{spec.normativeWarning}</span>
          </div>
          <div className="flex items-center gap-2">
            {spec.hasFlyingTapOption && (
              <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/60 border border-pink-500/40 text-pink-300 cursor-pointer font-bold">
                <input
                  type="checkbox"
                  checked={Boolean(draft.flyingTapActive)}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, flyingTapActive: e.target.checked }))
                  }
                  className="accent-pink-500"
                />
                Flying-Tap
              </label>
            )}
            {spec.requiresTwoForms && (
              <button
                type="button"
                onClick={handleDuplicateSecondForm}
                className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-black flex items-center gap-1"
              >
                <Copy className="w-3.5 h-3.5" />
                Criar 2º Formulário
              </button>
            )}
          </div>
        </div>
      )}

      {safety.unsafe ? (
        <div className="rounded-xl border border-red-500/60 bg-red-500/15 p-3 text-red-300 font-bold space-y-1">
          {safety.alerts.map((a, i) => (
            <div key={i} className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
              <span>{a}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-emerald-300 font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            Afastamentos dentro dos limites mínimos referenciais (BT ≥{' '}
            {MIN_CLEARANCE_BT_M.toFixed(2)} m | MT ≥ {MIN_CLEARANCE_MT_M.toFixed(2)} m).
          </span>
        </div>
      )}

      {/* 2. Interactive Vector Diagram + Quick Dimension Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className={`lg:col-span-7 rounded-2xl border p-3 space-y-2.5 ${cardBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-black text-sky-400">
              2. Diagrama Interativo ({spec.shortTitle})
            </span>
            <div className="flex items-center gap-2">
              <span className="opacity-75">Norte (Rosa dos Ventos):</span>
              <input
                type="range"
                min={0}
                max={359}
                value={draft.northRotationDeg}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    northRotationDeg: Number(e.target.value),
                  }))
                }
                className="w-24 accent-red-500"
              />
              <span className="font-mono font-bold w-9">
                {draft.northRotationDeg}°
              </span>
              <button
                type="button"
                onClick={() =>
                  setDraft((p) => ({
                    ...p,
                    northRotationDeg: Math.round(telemetry.headingDeg),
                  }))
                }
                className="p-1 rounded border border-slate-700"
                title="Sincronizar com bússola"
              >
                <RotateCw className="w-3.5 h-3.5 text-sky-400" />
              </button>
            </div>
          </div>

          <ClearanceDiagramSvg
            ref={diagramSvgRef}
            record={draft}
            linkedPointCodes={linkedPointCodes}
            selectedDimKey={selectedDimKey}
            onSelectDim={(k) => setSelectedDimKey(k)}
          />

          {/* Quick direct editor for clicked d= box */}
          {selectedDimSpec && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-black text-amber-400 font-mono">
                  {selectedDimSpec.code}
                </span>{' '}
                — <b>{selectedDimSpec.label}</b>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  step="0.05"
                  min={0}
                  value={draft.dimensions[selectedDimSpec.key] ?? 0}
                  onChange={(e) =>
                    updateDimension(selectedDimSpec.key, Number(e.target.value))
                  }
                  className="w-24 rounded-lg border border-amber-500 bg-slate-950 px-2.5 py-1.5 font-mono font-bold text-amber-300"
                />
                <span className="font-bold">m</span>
                <button
                  type="button"
                  onClick={handleVoiceDimension}
                  className={`px-2.5 py-1.5 rounded-lg border font-bold flex items-center gap-1 ${
                    listeningDim
                      ? 'bg-rose-600 text-white border-rose-400 animate-pulse'
                      : 'bg-purple-600/20 border-purple-500/40 text-purple-300'
                  }`}
                  title="Ditar medida por voz (ex: 1 vírgula 35)"
                >
                  {listeningDim ? (
                    <MicOff className="w-3.5 h-3.5" />
                  ) : (
                    <Mic className="w-3.5 h-3.5" />
                  )}
                  Voz
                </button>
              </div>
            </div>
          )}

          {/* Pole Linking to Survey Points */}
          <div className="rounded-xl border border-slate-700/70 p-2.5 space-y-2">
            <div className="font-bold opacity-80">
              Vincular Postes aos Pontos Levantados no Projeto
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {spec.poleRoles.map((role) => (
                <div key={role}>
                  <label className="text-[10px] font-bold opacity-70">
                    Poste {role.replace('P', '0')}
                  </label>
                  <select
                    value={draft.linkedPoles[role] ?? ''}
                    onChange={(e) => handleLinkPole(role, e.target.value)}
                    className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5"
                  >
                    <option value="">-- Não vinculado --</option>
                    {points.map((pt) => (
                      <option key={pt.id} value={pt.id}>
                        {pt.code} ({pt.status})
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 3. Organized Dimensions Form + Official CEMIG Stamp + Photos */}
        <div className="lg:col-span-5 space-y-3">
          <div className={`rounded-2xl border p-3 space-y-3 ${cardBg}`}>
            <div className="font-black text-emerald-400">
              3. Medidas Exigidas (m)
            </div>
            {spec.formSideOptions && (
              <div>
                <label className="text-[11px] font-bold opacity-75">
                  Identificação do Formulário (Esquina)
                </label>
                <select
                  value={draft.formSide ?? spec.formSideOptions[0]}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, formSide: e.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 py-1.5"
                >
                  {spec.formSideOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {groupedDims.map((grp) => (
              <div key={grp.category} className="space-y-1.5">
                <div className="text-[10px] font-black uppercase tracking-wider opacity-70 border-b border-slate-700/50 pb-0.5">
                  {grp.title}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {grp.items.map((dim) => {
                    const val = draft.dimensions[dim.key] ?? dim.defaultVal;
                    const bad =
                      (dim.isCriticalBt && val < MIN_CLEARANCE_BT_M) ||
                      (dim.isCriticalMt && val < MIN_CLEARANCE_MT_M);
                    return (
                      <label
                        key={dim.key}
                        onClick={() => setSelectedDimKey(dim.key)}
                        className={`rounded-lg border px-2 py-1.5 flex items-center justify-between gap-2 cursor-pointer ${
                          bad
                            ? 'border-red-500 bg-red-500/15'
                            : selectedDimKey === dim.key
                              ? 'border-amber-500 bg-amber-500/10'
                              : 'border-slate-700/70'
                        }`}
                      >
                        <span className="truncate text-[11px]">
                          <b className="font-mono">{dim.code}</b> {dim.label}
                        </span>
                        <input
                          type="number"
                          step="0.05"
                          value={val}
                          onChange={(e) =>
                            updateDimension(dim.key, Number(e.target.value))
                          }
                          className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono font-bold"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Official CEMIG Stamp */}
          <div className={`rounded-2xl border p-3 space-y-2 ${cardBg}`}>
            <div className="font-black text-amber-400">
              4. Carimbo Oficial CEMIG & Notas
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(
                [
                  ['proj', 'PROJ'],
                  ['lev', 'LEV'],
                  ['conf', 'CONF'],
                  ['visto', 'VISTO'],
                  ['aprov', 'APROV'],
                  ['data', 'DATA'],
                  ['folha', 'FOLHA'],
                ] as const
              ).map(([field, lbl]) => (
                <div key={field}>
                  <label className="text-[10px] font-bold opacity-70">{lbl}</label>
                  <input
                    type="text"
                    value={draft.stamp[field]}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        stamp: { ...p.stamp, [field]: e.target.value },
                      }))
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1 text-[11px]"
                  />
                </div>
              ))}
            </div>
            <div>
              <label className="text-[10px] font-bold opacity-70">NOTAS</label>
              <textarea
                rows={2}
                value={draft.stamp.notas}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    stamp: { ...p.stamp, notas: e.target.value },
                  }))
                }
                className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1 text-[11px]"
              />
            </div>
          </div>

          {/* Geo-stamped Facade / Avanço Photos */}
          <div className={`rounded-2xl border p-3 space-y-2 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <span className="font-black text-purple-400">
                5. Fotos da Fachada / Avanço ({draft.photos.length})
              </span>
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="px-3 py-1.5 rounded-xl bg-purple-600 text-white font-bold flex items-center gap-1"
              >
                <Camera className="w-3.5 h-3.5" />
                Anexar Foto
              </button>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleAttachPhoto}
                className="hidden"
              />
            </div>

            {draft.photos.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {draft.photos.map((ph) => (
                  <div
                    key={ph.id}
                    className="relative rounded-lg overflow-hidden border border-slate-700"
                  >
                    <img
                      src={ph.dataUrl || ph.thumbnailDataUrl}
                      loading="lazy"
                      decoding="async"
                      alt={ph.caption}
                      className="w-full h-24 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          photos: p.photos.filter((x) => x.id !== ph.id),
                        }))
                      }
                      className="absolute top-1 right-1 p-1 rounded bg-black/70 text-red-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
