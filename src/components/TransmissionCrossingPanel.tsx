import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  FileDown,
  MapPin,
  Plus,
  Save,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  LiveTelemetry,
  LtTrackPoint,
  Project,
  SurveyPoint,
  TransmissionCrossingRecord,
  WeatherSnapshot,
} from '../types/models';
import {
  computeLtThreeTrackMetrics,
  computeMinLtClearanceM,
  createDefaultLtTrackPoints,
  generateTransmissionCrossingPdfBlob,
} from '../lib/engineeringProfiles';
import { generateCrossingDossierPdfBlob } from '../lib/exporters/crossingDossierPdfExporter';
import type { ExportBundle } from '../lib/exporters/types';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
} from '../lib/exporters/exportFileHelper';

interface TransmissionCrossingPanelProps {
  project: Project;
  points: SurveyPoint[];
  records: TransmissionCrossingRecord[];
  sunlightMode: boolean;
  telemetry?: LiveTelemetry;
  bundle?: ExportBundle;
  weather?: WeatherSnapshot;
  onSaveRecord: (rec: TransmissionCrossingRecord) => Promise<void>;
  onDeleteRecord: (id: string) => Promise<void>;
}

export const TransmissionCrossingPanel: React.FC<TransmissionCrossingPanelProps> = ({
  project,
  points,
  records,
  sunlightMode,
  telemetry,
  bundle,
  weather,
  onSaveRecord,
  onDeleteRecord,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [ltName, setLtName] = useState('LT 138 kV CEMIG');
  const [concessionaire, setConcessionaire] = useState('CEMIG / Transmissora');
  const [ltVoltageKv, setLtVoltageKv] =
    useState<TransmissionCrossingRecord['ltVoltageKv']>(138);
  const [distNetworkType, setDistNetworkType] =
    useState<TransmissionCrossingRecord['distNetworkType']>('MT_13_8');
  const [distCircuitStatus, setDistCircuitStatus] =
    useState<'EXISTENTE' | 'PROJETADA'>('PROJETADA');
  const [ltStripWidthM, setLtStripWidthM] = useState<number>(20);
  const [ltLowerCableHeightM, setLtLowerCableHeightM] = useState<number>(14.5);
  const [distCableHeightM, setDistCableHeightM] = useState<number>(9.8);
  const [crossingAngleDeg, setCrossingAngleDeg] = useState<number>(78);
  const [towerDistLeftM, setTowerDistLeftM] = useState<number>(95);
  const [towerDistRightM, setTowerDistRightM] = useState<number>(110);
  const [hasGrounding, setHasGrounding] = useState<boolean>(true);
  const [hasGuyWire, setHasGuyWire] = useState<boolean>(true);
  const [trackInputMode, setTrackInputMode] = useState<'GPS_RTK' | 'MANUAL'>(
    'MANUAL',
  );
  const [ltTrackPoints, setLtTrackPoints] = useState<LtTrackPoint[]>(() =>
    createDefaultLtTrackPoints({
      ltLowerCableHeightM: 14.5,
      distCableHeightM: 9.8,
      ltStripWidthM: 20,
      centerLat: telemetry?.lat ?? project.centerLat,
      centerLng: telemetry?.lng ?? project.centerLng,
      utmZone: project.utmZone,
      utmHemisphere: project.utmHemisphere,
      baseElevM: telemetry?.elevation ?? points[0]?.elevation ?? 850,
    }),
  );
  const [linkedPointIds, setLinkedPointIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [busyPdfId, setBusyPdfId] = useState<string | null>(null);

  const trackMetrics = useMemo(
    () => computeLtThreeTrackMetrics(ltTrackPoints, ltVoltageKv, distNetworkType),
    [ltTrackPoints, ltVoltageKv, distNetworkType],
  );
  const minRequiredClearanceM = useMemo(
    () => computeMinLtClearanceM(ltVoltageKv, distNetworkType),
    [ltVoltageKv, distNetworkType],
  );
  const actualClearanceM =
    ltTrackPoints.length > 0
      ? trackMetrics.minActualClearanceM
      : Number((ltLowerCableHeightM - distCableHeightM).toFixed(2));
  const isCompliant = actualClearanceM >= minRequiredClearanceM;

  const updateTrackPoint = (
    role: LtTrackPoint['role'],
    patch: Partial<LtTrackPoint>,
  ) => {
    setLtTrackPoints((prev) =>
      prev.map((t) => {
        if (t.role !== role) return t;
        const next = { ...t, ...patch };
        return {
          ...next,
          verticalClearanceM: Number(
            (next.ltCableHeightM - next.distCableHeightM).toFixed(2),
          ),
        };
      }),
    );
  };

  const handleCaptureGpsTrack = (role: LtTrackPoint['role']) => {
    if (!telemetry) return;
    updateTrackPoint(role, {
      lat: Number(telemetry.lat.toFixed(7)),
      lng: Number(telemetry.lng.toFixed(7)),
      easting: Number(telemetry.easting.toFixed(3)),
      northing: Number(telemetry.northing.toFixed(3)),
      elevationM: Number(telemetry.elevation.toFixed(2)),
      captureSource: 'GPS_RTK',
    });
  };

  const resetForm = () => {
    setEditingId(null);
    setLtName('LT 138 kV CEMIG');
    setConcessionaire('CEMIG / Transmissora');
    setLtVoltageKv(138);
    setDistNetworkType('MT_13_8');
    setDistCircuitStatus('PROJETADA');
    setLtStripWidthM(20);
    setLtLowerCableHeightM(14.5);
    setDistCableHeightM(9.8);
    setCrossingAngleDeg(78);
    setTowerDistLeftM(95);
    setTowerDistRightM(110);
    setHasGrounding(true);
    setHasGuyWire(true);
    setLtTrackPoints(
      createDefaultLtTrackPoints({
        ltLowerCableHeightM: 14.5,
        distCableHeightM: 9.8,
        ltStripWidthM: 20,
        centerLat: telemetry?.lat ?? project.centerLat,
        centerLng: telemetry?.lng ?? project.centerLng,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
        baseElevM: telemetry?.elevation ?? points[0]?.elevation ?? 850,
      }),
    );
    setLinkedPointIds([]);
    setNotes('');
  };

  const handleLoadRecord = (rec: TransmissionCrossingRecord) => {
    setEditingId(rec.id);
    setLtName(rec.ltName);
    setConcessionaire(rec.concessionaire ?? project.concessionaire);
    setLtVoltageKv(rec.ltVoltageKv);
    setDistNetworkType(rec.distNetworkType);
    setDistCircuitStatus(rec.distCircuitStatus ?? 'PROJETADA');
    setLtStripWidthM(rec.ltStripWidthM ?? 20);
    setLtLowerCableHeightM(rec.ltLowerCableHeightM);
    setDistCableHeightM(rec.distCableHeightM);
    setCrossingAngleDeg(rec.crossingAngleDeg);
    setTowerDistLeftM(rec.towerDistLeftM);
    setTowerDistRightM(rec.towerDistRightM);
    setHasGrounding(rec.hasGrounding);
    setHasGuyWire(rec.hasGuyWire);
    setLtTrackPoints(
      rec.ltTrackPoints && rec.ltTrackPoints.length > 0
        ? rec.ltTrackPoints
        : createDefaultLtTrackPoints({
            ltLowerCableHeightM: rec.ltLowerCableHeightM,
            distCableHeightM: rec.distCableHeightM,
            ltStripWidthM: rec.ltStripWidthM ?? 20,
            centerLat: telemetry?.lat ?? project.centerLat,
            centerLng: telemetry?.lng ?? project.centerLng,
            utmZone: project.utmZone,
            utmHemisphere: project.utmHemisphere,
          }),
    );
    setLinkedPointIds(rec.linkedPointIds ?? []);
    setNotes(rec.notes ?? '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const existing = records.find((r) => r.id === editingId);
    const rec: TransmissionCrossingRecord = {
      id: editingId ?? `ltc-${Date.now()}`,
      projectId: project.id,
      ltName: ltName.trim() || `LT ${ltVoltageKv} kV`,
      concessionaire: concessionaire.trim() || project.concessionaire,
      ltVoltageKv,
      distNetworkType,
      distCircuitStatus,
      ltStripWidthM,
      ltTrackPoints: trackMetrics.orderedTracks,
      ltLowerCableHeightM: Number(ltLowerCableHeightM) || 0,
      distCableHeightM: Number(distCableHeightM) || 0,
      crossingAngleDeg: Number(crossingAngleDeg) || 90,
      towerDistLeftM: Number(towerDistLeftM) || 0,
      towerDistRightM: Number(towerDistRightM) || 0,
      hasGrounding,
      hasGuyWire,
      minRequiredClearanceM,
      actualClearanceM,
      isCompliant,
      linkedPointIds,
      notes: notes.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await onSaveRecord(rec);
    resetForm();
  };

  const handleExportPdf = async (rec: TransmissionCrossingRecord) => {
    setBusyPdfId(rec.id);
    try {
      const blob = generateTransmissionCrossingPdfBlob(project, rec, points, weather);
      const filename = buildServiceExportFilename(
        project.name,
        `travessia_LT_${rec.ltVoltageKv}kV`,
        'pdf',
      );
      await exportFileNativeOrWeb({
        filename,
        blob,
        mimeType: 'application/pdf',
        dialogTitle: `Exportar Janela LT (${filename})`,
      });
    } finally {
      setBusyPdfId(null);
    }
  };

  const handleExportUnifiedDossier = async () => {
    setBusyPdfId('DOSSIER-11');
    try {
      const targetBundle: ExportBundle = bundle ?? {
        project,
        points,
        spans: [],
        annotations: [],
        photos: [],
        prunings: [],
        serviceDrops: [],
        transmissionCrossings: records,
        weather,
      };
      const blob = generateCrossingDossierPdfBlob(targetBundle);
      await exportFileNativeOrWeb({
        filename: '11_Relatorio_Travessia_Ocupacao_Faixa.pdf',
        blob,
        mimeType: 'application/pdf',
        dialogTitle: 'Exportar 11_Relatorio_Travessia_Ocupacao_Faixa.pdf',
      });
    } finally {
      setBusyPdfId(null);
    }
  };

  const cardBg = sunlightMode
    ? 'bg-slate-50 border-slate-300 text-slate-900'
    : 'bg-slate-900/90 border-slate-800 text-slate-100';
  const inputCls = sunlightMode
    ? 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs'
    : 'w-full rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 text-xs';

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/40 pb-2">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <h3 className="font-black text-sm">
              Travessia de Linha de Transmissão ("Janela LT")
            </h3>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-2.5 py-1 rounded-lg border border-slate-600 text-[11px] font-bold"
            >
              Cancelar Edição
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
          <div className="sm:col-span-2">
            <label className="font-bold opacity-75">Identificação da LT</label>
            <input
              type="text"
              value={ltName}
              onChange={(e) => setLtName(e.target.value)}
              placeholder="Ex: LT 138 kV Furnas / CEMIG"
              className={`mt-1 ${inputCls}`}
              required
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Concessionária LT</label>
            <input
              type="text"
              value={concessionaire}
              onChange={(e) => setConcessionaire(e.target.value)}
              className={`mt-1 ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Tensão LT (kV)</label>
            <select
              value={ltVoltageKv}
              onChange={(e) =>
                setLtVoltageKv(
                  Number(e.target.value) as TransmissionCrossingRecord['ltVoltageKv'],
                )
              }
              className={`mt-1 ${inputCls}`}
            >
              <option value={69}>69 kV</option>
              <option value={138}>138 kV</option>
              <option value={230}>230 kV</option>
              <option value={345}>345 kV</option>
              <option value={500}>500 kV</option>
            </select>
          </div>
          <div>
            <label className="font-bold opacity-75">Rede Dist.</label>
            <select
              value={distNetworkType}
              onChange={(e) =>
                setDistNetworkType(
                  e.target.value as TransmissionCrossingRecord['distNetworkType'],
                )
              }
              className={`mt-1 ${inputCls}`}
            >
              <option value="MT_13_8">MT 13,8 kV</option>
              <option value="MT_24_2">MT 24,2 kV</option>
              <option value="BT">BT (Secundária)</option>
            </select>
          </div>
          <div>
            <label className="font-bold opacity-75">Situação Dist. / Faixa(m)</label>
            <div className="flex gap-1 mt-1">
              <select
                value={distCircuitStatus}
                onChange={(e) =>
                  setDistCircuitStatus(e.target.value as 'EXISTENTE' | 'PROJETADA')
                }
                className={inputCls}
              >
                <option value="PROJETADA">Projetada</option>
                <option value="EXISTENTE">Existente</option>
              </select>
              <input
                type="number"
                step="1"
                value={ltStripWidthM}
                onChange={(e) => setLtStripWidthM(Number(e.target.value) || 20)}
                title="Largura da Faixa LT (m)"
                className={`w-14 font-mono ${inputCls}`}
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          <div>
            <label className="font-bold opacity-75">Cabo Inf. LT (m)</label>
            <input
              type="number"
              step="0.1"
              value={ltLowerCableHeightM}
              onChange={(e) => setLtLowerCableHeightM(Number(e.target.value))}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Cabo Sup. Dist. (m)</label>
            <input
              type="number"
              step="0.1"
              value={distCableHeightM}
              onChange={(e) => setDistCableHeightM(Number(e.target.value))}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Ângulo Cruz. (°)</label>
            <input
              type="number"
              step="1"
              min={5}
              max={90}
              value={crossingAngleDeg}
              onChange={(e) => setCrossingAngleDeg(Number(e.target.value))}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Dist. Torre Esq. (m)</label>
            <input
              type="number"
              step="1"
              value={towerDistLeftM}
              onChange={(e) => setTowerDistLeftM(Number(e.target.value))}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Dist. Torre Dir. (m)</label>
            <input
              type="number"
              step="1"
              value={towerDistRightM}
              onChange={(e) => setTowerDistRightM(Number(e.target.value))}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={hasGrounding}
              onChange={(e) => setHasGrounding(e.target.checked)}
              className="accent-emerald-500"
            />
            Aterramento Especial de Travessia
          </label>
          <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={hasGuyWire}
              onChange={(e) => setHasGuyWire(e.target.checked)}
              className="accent-amber-500"
            />
            Poste de Ancoragem / Estaiado
          </label>
        </div>

        {/* Live Compliance + Vertical Janela LT SVG */}
        <div className="rounded-xl border border-slate-700/60 bg-slate-950 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-black">
              {isCompliant ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              )}
              <span className={isCompliant ? 'text-emerald-400' : 'text-rose-400'}>
                {isCompliant
                  ? 'CONFORME NORMA'
                  : 'ABAIXO DO MÍNIMO NORMATIVO'}
              </span>
            </div>
            <div className="font-mono text-[11px] flex items-center gap-3">
              <span>
                Vão Vertical Real:{' '}
                <strong className={isCompliant ? 'text-emerald-300' : 'text-rose-300'}>
                  {actualClearanceM.toFixed(2)} m
                </strong>
              </span>
              <span>
                Mínimo Exigido ({ltVoltageKv} kV):{' '}
                <strong className="text-amber-300">
                  {minRequiredClearanceM.toFixed(2)} m
                </strong>
              </span>
            </div>
          </div>

          <svg viewBox="0 0 460 135" className="w-full h-32">
            {(() => {
              const maxH = Math.max(ltLowerCableHeightM + 4, 20);
              const toY = (hM: number) => 118 - (hM / maxH) * 98;
              const yLt = toY(ltLowerCableHeightM);
              const yDist = toY(distCableHeightM);
              return (
                <g>
                  <line x1={20} y1={118} x2={440} y2={118} stroke="#64748B" strokeWidth={1.8} />
                  {/* Left & Right LT Towers */}
                  <polygon points="36,118 46,16 56,118" fill="none" stroke="#94A3B8" strokeWidth={1.5} />
                  <polygon points="404,118 414,16 424,118" fill="none" stroke="#94A3B8" strokeWidth={1.5} />
                  {/* LT Catenary lower cable */}
                  <path
                    d={`M 46 28 Q 230 ${Math.min(110, yLt + (yLt - 28) * 0.45)} 414 28`}
                    fill="none"
                    stroke="#F59E0B"
                    strokeWidth={2.5}
                  />
                  {/* Distribution poles & cables */}
                  <line x1={140} y1={yDist} x2={140} y2={118} stroke="#38BDF8" strokeWidth={3.5} />
                  <line x1={320} y1={yDist} x2={320} y2={118} stroke="#38BDF8" strokeWidth={3.5} />
                  <line x1={140} y1={yDist} x2={320} y2={yDist} stroke="#38BDF8" strokeWidth={2.4} />
                  {/* Vertical Clearance Dimension */}
                  <line
                    x1={230}
                    y1={yLt}
                    x2={230}
                    y2={yDist}
                    stroke={isCompliant ? '#22C55E' : '#EF4444'}
                    strokeWidth={2}
                    strokeDasharray="3 2"
                  />
                  <rect
                    x={236}
                    y={(yLt + yDist) / 2 - 8}
                    width={108}
                    height={16}
                    rx={3}
                    fill="#0F172A"
                    stroke={isCompliant ? '#22C55E' : '#EF4444'}
                    strokeWidth={0.8}
                  />
                  <text
                    x={290}
                    y={(yLt + yDist) / 2 + 3}
                    textAnchor="middle"
                    fontSize={8.5}
                    fontWeight="bold"
                    fill={isCompliant ? '#4ADE80' : '#F87171'}
                  >
                    ΔV = {actualClearanceM.toFixed(2)}m (Mín {minRequiredClearanceM.toFixed(2)}m)
                  </text>
                  <text x={230} y={Math.max(12, yLt - 6)} textAnchor="middle" fontSize={8} fill="#FACC15">
                    Cabo LT {ltVoltageKv} kV: {ltLowerCableHeightM.toFixed(1)}m
                  </text>
                  <text x={140} y={Math.min(112, yDist + 12)} textAnchor="middle" fontSize={8} fill="#38BDF8">
                    Dist.: {distCableHeightM.toFixed(1)}m
                  </text>
                </g>
              );
            })()}
          </svg>
        </div>

        {points.length > 0 && (
          <div className="text-xs space-y-1">
            <span className="font-bold opacity-75 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-sky-400" />
              Postes de Travessia / Ancoragem ({linkedPointIds.length} selecionados):
            </span>
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1">
              {points.map((pt) => {
                const selected = linkedPointIds.includes(pt.id);
                return (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() =>
                      setLinkedPointIds((prev) =>
                        selected ? prev.filter((id) => id !== pt.id) : [...prev, pt.id],
                      )
                    }
                    className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${
                      selected
                        ? 'bg-sky-500 text-slate-950 border-sky-400'
                        : 'border-slate-700 opacity-75'
                    }`}
                  >
                    {pt.code}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div>
          <label className="font-bold text-xs opacity-75">
            Notas Técnicas / Esforços Mecânicos / Aterramento
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex: Condutor CAA, flecha máxima a 75°C verificada em campo..."
            className={`mt-1 ${inputCls}`}
          />
        </div>

        {/* Coleta nas 3 Faixas da LT (GPS/RTK ou Manual) */}
        <div className="rounded-xl border border-amber-500/40 bg-slate-950/50 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-black text-xs text-amber-300">
                Coleta nas 3 Faixas da LT (Fase Lateral 1 • Eixo Central • Fase Lateral 2)
              </h4>
              <p className="text-[10px] opacity-75">
                Calcula distância horizontal entre faixas e a folga vertical mínima de segurança em relação à rede de distribuição.
              </p>
            </div>
            <div className="flex gap-1 text-[10px]">
              <button
                type="button"
                onClick={() => setTrackInputMode('GPS_RTK')}
                className={`px-2 py-1 rounded font-bold border ${
                  trackInputMode === 'GPS_RTK'
                    ? 'bg-sky-500 text-slate-950 border-sky-300'
                    : 'border-slate-700'
                }`}
              >
                Coleta GPS/RTK
              </button>
              <button
                type="button"
                onClick={() => setTrackInputMode('MANUAL')}
                className={`px-2 py-1 rounded font-bold border ${
                  trackInputMode === 'MANUAL'
                    ? 'bg-amber-500 text-slate-950 border-amber-300'
                    : 'border-slate-700'
                }`}
              >
                Manual
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {trackMetrics.orderedTracks.map((tr) => {
              const ok = tr.verticalClearanceM >= minRequiredClearanceM;
              return (
                <div
                  key={tr.role}
                  className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[11px] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-black text-amber-300">{tr.label}</span>
                    {telemetry && (
                      <button
                        type="button"
                        onClick={() => handleCaptureGpsTrack(tr.role)}
                        className="px-2 py-0.5 rounded bg-sky-500 text-slate-950 font-black text-[10px] flex items-center gap-1"
                      >
                        <Crosshair className="w-3 h-3" />
                        GPS
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="text-[9px] opacity-70">Dist. Horiz. (m)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={tr.distFromTrack1M}
                        onChange={(e) =>
                          updateTrackPoint(tr.role, {
                            distFromTrack1M: Number(e.target.value),
                          })
                        }
                        className={`mt-0.5 font-mono ${inputCls}`}
                      />
                    </div>
                    <div>
                      <label className="text-[9px] opacity-70">Cota Z (m)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={tr.elevationM}
                        onChange={(e) =>
                          updateTrackPoint(tr.role, {
                            elevationM: Number(e.target.value),
                          })
                        }
                        className={`mt-0.5 font-mono ${inputCls}`}
                      />
                    </div>
                    <div>
                      <label className="text-[9px] opacity-70">Cabo LT (m)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={tr.ltCableHeightM}
                        onChange={(e) =>
                          updateTrackPoint(tr.role, {
                            ltCableHeightM: Number(e.target.value),
                          })
                        }
                        className={`mt-0.5 font-mono ${inputCls}`}
                      />
                    </div>
                    <div>
                      <label className="text-[9px] opacity-70">Rede Dist. (m)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={tr.distCableHeightM}
                        onChange={(e) =>
                          updateTrackPoint(tr.role, {
                            distCableHeightM: Number(e.target.value),
                          })
                        }
                        className={`mt-0.5 font-mono ${inputCls}`}
                      />
                    </div>
                  </div>
                  <div
                    className={`px-2 py-1 rounded text-[10px] font-black text-center ${
                      ok
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    Folga ΔV: {tr.verticalClearanceM.toFixed(2)} m (Mín {minRequiredClearanceM.toFixed(2)} m)
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5"
          >
            {editingId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {editingId ? 'Atualizar Travessia LT' : 'Registrar Travessia LT'}
          </button>
          <button
            type="button"
            disabled={busyPdfId === 'DOSSIER-11'}
            onClick={() => void handleExportUnifiedDossier()}
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 font-black text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            Exportar 11_Relatorio_Travessia_Ocupacao_Faixa.pdf
          </button>
        </div>
      </form>

      {/* Saved Crossings List */}
      <div className="space-y-2">
        {records.map((rec) => (
          <div
            key={rec.id}
            className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${cardBg}`}
          >
            <div>
              <div className="font-black text-sm flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-black ${
                    rec.isCompliant
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : 'bg-rose-500/20 text-rose-400'
                  }`}
                >
                  {rec.isCompliant ? 'CONFORME' : 'NÃO CONFORME'}
                </span>
                <span>{rec.ltName}</span>
                <span className="font-mono text-[11px] opacity-75">
                  {rec.ltVoltageKv} kV
                </span>
              </div>
              <p className="text-[11px] opacity-80 mt-0.5">
                Cabo LT: {rec.ltLowerCableHeightM.toFixed(1)}m | Dist.: {rec.distCableHeightM.toFixed(1)}m | Folga: {rec.actualClearanceM.toFixed(2)}m (Mín {rec.minRequiredClearanceM.toFixed(2)}m) | Ângulo: {rec.crossingAngleDeg}°
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busyPdfId === rec.id}
                onClick={() => void handleExportPdf(rec)}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 font-bold flex items-center gap-1 disabled:opacity-50"
              >
                <FileDown className="w-3.5 h-3.5" />
                {busyPdfId === rec.id ? 'Gerando...' : 'PDF Janela LT'}
              </button>
              <button
                type="button"
                onClick={() => handleLoadRecord(rec)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-600 font-bold"
              >
                Editar
              </button>
              <button
                type="button"
                onClick={() => void onDeleteRecord(rec.id)}
                className="p-1.5 rounded-lg border border-rose-500/40 text-rose-400"
                title="Excluir"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
        {records.length === 0 && (
          <p className="text-xs opacity-60 text-center py-4">
            Nenhuma travessia de Linha de Transmissão registrada neste serviço.
          </p>
        )}
      </div>
    </div>
  );
};
