import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Crosshair,
  FileDown,
  GitBranch,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  LiveTelemetry,
  NetworkCrossingLevel,
  NetworkCrossingPhasePoint,
  NetworkCrossingPrordrSightRow,
  NetworkCrossingRecord,
  NetworkCrossingStatus,
  Project,
  SurveyPoint,
  WeatherSnapshot,
} from '../types/models';
import { utmDistanceM } from '../lib/coords';
import { formatDegToDm, maskAngleDmInput } from '../lib/prordrTacheometry';
import { derivePrordrStadiaPatchFromDist } from '../lib/engineeringProfiles';
import {
  buildNetworkCrossingPhasesFromPrordr,
  computeMinNetworkCrossingClearanceM,
  computeNetworkCrossingMetrics,
  computeNetworkCrossingPrordrRow,
  createDefaultNetworkCrossingPhases,
  createDefaultNetworkCrossingPrordrRows,
  formatNetworkCrossingStatusLabel,
  generateNetworkCrossingPdfBlob,
} from '../lib/networkCrossingProfile';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
} from '../lib/exporters/exportFileHelper';

interface NetworkCrossingPanelProps {
  project: Project;
  points: SurveyPoint[];
  records: NetworkCrossingRecord[];
  sunlightMode: boolean;
  telemetry?: LiveTelemetry;
  weather?: WeatherSnapshot;
  onSaveRecords: (records: NetworkCrossingRecord[]) => Promise<void>;
}

type CrossingInputMode = 'GPS_RTK' | 'MANUAL' | 'TOTAL_STATION_PRORDR';

export const NetworkCrossingPanel: React.FC<NetworkCrossingPanelProps> = ({
  project,
  points,
  records,
  sunlightMode,
  telemetry,
  weather,
  onSaveRecords,
}) => {
  const defaultLat = telemetry?.lat ?? project.centerLat;
  const defaultLng = telemetry?.lng ?? project.centerLng;
  const defaultElev = telemetry?.elevation ?? points[0]?.elevation ?? 850;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('Travessia MT × MT 01');

  // Rede Superior
  const [upperLevel, setUpperLevel] = useState<NetworkCrossingLevel>('MT');
  const [upperStatus, setUpperStatus] = useState<NetworkCrossingStatus>('IMPLANTAR');
  const [upperOriginId, setUpperOriginId] = useState('');
  const [upperDestId, setUpperDestId] = useState('');

  // Rede Inferior
  const [lowerLevel, setLowerLevel] = useState<NetworkCrossingLevel>('MT');
  const [lowerStatus, setLowerStatus] = useState<NetworkCrossingStatus>('EXISTENTE');
  const [lowerOriginId, setLowerOriginId] = useState('');
  const [lowerDestId, setLowerDestId] = useState('');

  // Fly-Tap & Ângulo
  const [hasFlyTap, setHasFlyTap] = useState<boolean>(false);
  const [crossingAngleDeg, setCrossingAngleDeg] = useState<number>(90);

  // Modos de Coleta & PRORDR
  const [inputMode, setInputMode] = useState<CrossingInputMode>('MANUAL');
  const [stationCode, setStationCode] = useState('E0');
  const [stationElevationM, setStationElevationM] = useState<number>(
    Number(defaultElev.toFixed(2)),
  );
  const [stationInstrumentHeightM, setStationInstrumentHeightM] = useState<number>(1.5);
  const [prordrRows, setPrordrRows] = useState<NetworkCrossingPrordrSightRow[]>(() =>
    createDefaultNetworkCrossingPrordrRows({
      stationCode: 'E0',
      stationElevationM: defaultElev,
      instrumentHeightM: 1.5,
      upperLevel: 'MT',
      lowerLevel: 'MT',
    }),
  );

  const [phases, setPhases] = useState<NetworkCrossingPhasePoint[]>(() =>
    createDefaultNetworkCrossingPhases({
      upperLevel: 'MT',
      lowerLevel: 'MT',
      centerLat: defaultLat,
      centerLng: defaultLng,
      utmZone: project.utmZone,
      utmHemisphere: project.utmHemisphere,
      baseElevM: defaultElev,
    }),
  );
  const [notes, setNotes] = useState('');
  const [busyPdfId, setBusyPdfId] = useState<string | null>(null);

  const upperOrigin = useMemo(() => points.find((p) => p.id === upperOriginId), [points, upperOriginId]);
  const upperDest = useMemo(() => points.find((p) => p.id === upperDestId), [points, upperDestId]);
  const lowerOrigin = useMemo(() => points.find((p) => p.id === lowerOriginId), [points, lowerOriginId]);
  const lowerDest = useMemo(() => points.find((p) => p.id === lowerDestId), [points, lowerDestId]);

  const upperSpanDist = useMemo(
    () => (upperOrigin && upperDest ? Number(utmDistanceM(upperOrigin, upperDest).toFixed(2)) : null),
    [upperOrigin, upperDest],
  );
  const lowerSpanDist = useMemo(
    () => (lowerOrigin && lowerDest ? Number(utmDistanceM(lowerOrigin, lowerDest).toFixed(2)) : null),
    [lowerOrigin, lowerDest],
  );

  const upperSpanLabel = `${upperOrigin?.code ?? '-'} → ${upperDest?.code ?? '-'}`;
  const lowerSpanLabel = `${lowerOrigin?.code ?? '-'} → ${lowerDest?.code ?? '-'}`;

  const effectivePhases = useMemo(() => {
    if (inputMode === 'TOTAL_STATION_PRORDR') {
      return buildNetworkCrossingPhasesFromPrordr({
        rows: prordrRows,
        stationElevationM,
        centerLat: upperOrigin?.lat ?? defaultLat,
        centerLng: upperOrigin?.lng ?? defaultLng,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
      });
    }
    return phases;
  }, [
    inputMode,
    prordrRows,
    stationElevationM,
    phases,
    upperOrigin,
    defaultLat,
    defaultLng,
    project.utmZone,
    project.utmHemisphere,
  ]);

  const metrics = useMemo(
    () => computeNetworkCrossingMetrics(effectivePhases, upperLevel, lowerLevel),
    [effectivePhases, upperLevel, lowerLevel],
  );
  const minRequiredClearanceM = useMemo(
    () => computeMinNetworkCrossingClearanceM(upperLevel, lowerLevel),
    [upperLevel, lowerLevel],
  );
  const actualClearanceM =
    metrics.orderedPhases.length > 0 ? metrics.minActualClearanceM : 0;
  const isCompliant =
    metrics.orderedPhases.length > 0 && actualClearanceM >= minRequiredClearanceM;

  const updatePhaseById = (
    phaseId: string,
    patch: Partial<NetworkCrossingPhasePoint>,
  ) => {
    setPhases((prev) =>
      prev.map((ph) => {
        if (ph.id !== phaseId) return ph;
        const next = { ...ph, ...patch };
        return {
          ...next,
          verticalClearanceM: Number(
            ((Number(next.upperCableHeightM) || 0) - (Number(next.lowerCableHeightM) || 0)).toFixed(2),
          ),
        };
      }),
    );
  };

  const handleDeletePhase = (phaseId: string) => {
    setPhases((prev) =>
      prev.filter((p) => p.id !== phaseId).map((p, idx) => ({ ...p, order: idx + 1 })),
    );
  };

  const handleAddPhase = () => {
    setPhases((prev) => {
      const last = prev[prev.length - 1];
      const nextOrder = prev.length + 1;
      const upperH = last?.upperCableHeightM ?? (upperLevel === 'BT' ? 7.5 : 10.5);
      const lowerH = last?.lowerCableHeightM ?? (lowerLevel === 'BT' ? 6.2 : 8.9);
      const newPhase: NetworkCrossingPhasePoint = {
        id: `nc-custom-${Date.now()}-${nextOrder}`,
        order: nextOrder,
        label: `Cabo / Fase ${nextOrder}`,
        lat: last?.lat ?? Number(defaultLat.toFixed(7)),
        lng: last?.lng ?? Number(defaultLng.toFixed(7)),
        easting: last?.easting ?? 0,
        northing: last?.northing ?? 0,
        elevationM: last?.elevationM ?? Number(defaultElev.toFixed(2)),
        distFromStartM: last ? Number((last.distFromStartM + 1.2).toFixed(2)) : 0,
        upperCableHeightM: upperH,
        lowerCableHeightM: lowerH,
        verticalClearanceM: Number((upperH - lowerH).toFixed(2)),
        captureSource: inputMode === 'GPS_RTK' ? 'GPS_RTK' : 'MANUAL',
      };
      return [...prev, newPhase];
    });
  };

  const handleRestoreDefaultPhases = () => {
    setPhases(
      createDefaultNetworkCrossingPhases({
        upperLevel,
        lowerLevel,
        centerLat: upperOrigin?.lat ?? defaultLat,
        centerLng: upperOrigin?.lng ?? defaultLng,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
        baseElevM: upperOrigin?.elevation ?? defaultElev,
      }),
    );
  };

  const handleCaptureGpsPhase = (phaseId: string) => {
    if (!telemetry) return;
    updatePhaseById(phaseId, {
      lat: Number(telemetry.lat.toFixed(7)),
      lng: Number(telemetry.lng.toFixed(7)),
      easting: Number(telemetry.easting.toFixed(3)),
      northing: Number(telemetry.northing.toFixed(3)),
      elevationM: Number(telemetry.elevation.toFixed(2)),
      captureSource: 'GPS_RTK',
    });
  };

  // --- Estação Total (PRORDR) ---
  const handleUpdatePrordrRow = (
    rowId: string,
    patch: Partial<NetworkCrossingPrordrSightRow>,
  ) => {
    setPrordrRows((prev) =>
      prev.map((r) =>
        r.id === rowId
          ? computeNetworkCrossingPrordrRow({ ...r, ...patch }, stationElevationM)
          : r,
      ),
    );
  };

  const handleAddPrordrRow = () => {
    setPrordrRows((prev) => {
      const nextNum = prev.length + 1;
      const newRow: NetworkCrossingPrordrSightRow = {
        id: `nc-prordr-${Date.now()}-${nextNum}`,
        stationCode: stationCode.trim() || 'E0',
        instrumentHeightM: Number(stationInstrumentHeightM) || 1.5,
        targetCode: `Cabo / Fase ${nextNum}`,
        sightKind: 'VANTE',
        hzDms: formatDegToDm(180),
        zenithDms: formatDegToDm(90),
        fsM: 1.52,
        fmM: 1.5,
        fiM: 1.48,
        horizontalDistM: 0,
        signedDistFromStationM: 0,
        deltaZM: 0,
        elevationM: stationElevationM,
        upperCableHeightM: upperLevel === 'BT' ? 7.5 : 10.5,
        lowerCableHeightM: lowerLevel === 'BT' ? 6.2 : 8.9,
      };
      return [...prev, computeNetworkCrossingPrordrRow(newRow, stationElevationM)];
    });
  };

  const handleDeletePrordrRow = (rowId: string) => {
    setPrordrRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleLoadDefaultPrordrFlow = () => {
    setPrordrRows(
      createDefaultNetworkCrossingPrordrRows({
        stationCode: stationCode.trim() || 'E0',
        stationElevationM,
        instrumentHeightM: stationInstrumentHeightM,
        upperLevel,
        lowerLevel,
      }),
    );
  };

  const handleSwitchMode = (mode: CrossingInputMode) => {
    if (mode === 'TOTAL_STATION_PRORDR' && prordrRows.length === 0) {
      handleLoadDefaultPrordrFlow();
    }
    setInputMode(mode);
  };

  const resetForm = (isNew = false) => {
    const seq = isNew ? records.length + 1 : 1;
    setEditingId(null);
    setTitle(`Travessia MT × MT ${String(seq).padStart(2, '0')}`);
    setUpperLevel('MT');
    setUpperStatus('IMPLANTAR');
    setUpperOriginId('');
    setUpperDestId('');
    setLowerLevel('MT');
    setLowerStatus('EXISTENTE');
    setLowerOriginId('');
    setLowerDestId('');
    setHasFlyTap(false);
    setCrossingAngleDeg(90);
    setInputMode('MANUAL');
    setStationCode('E0');
    setStationElevationM(Number(defaultElev.toFixed(2)));
    setStationInstrumentHeightM(1.5);
    setPrordrRows(
      createDefaultNetworkCrossingPrordrRows({
        stationCode: 'E0',
        stationElevationM: defaultElev,
        instrumentHeightM: 1.5,
        upperLevel: 'MT',
        lowerLevel: 'MT',
      }),
    );
    setPhases(
      createDefaultNetworkCrossingPhases({
        upperLevel: 'MT',
        lowerLevel: 'MT',
        centerLat: defaultLat,
        centerLng: defaultLng,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
        baseElevM: defaultElev,
      }),
    );
    setNotes('');
  };

  const handleLoadRecord = (rec: NetworkCrossingRecord) => {
    setEditingId(rec.id);
    setTitle(rec.title);
    setUpperLevel(rec.upperNetworkLevel);
    setUpperStatus(rec.upperNetworkStatus);
    setUpperOriginId(rec.upperOriginPointId ?? '');
    setUpperDestId(rec.upperDestinationPointId ?? '');
    setLowerLevel(rec.lowerNetworkLevel);
    setLowerStatus(rec.lowerNetworkStatus);
    setLowerOriginId(rec.lowerOriginPointId ?? '');
    setLowerDestId(rec.lowerDestinationPointId ?? '');
    setHasFlyTap(rec.hasFlyTap);
    setCrossingAngleDeg(rec.crossingAngleDeg);
    setInputMode(rec.inputMode);
    setStationCode(rec.stationCode ?? 'E0');
    setStationElevationM(rec.stationElevationM ?? Number(defaultElev.toFixed(2)));
    setStationInstrumentHeightM(rec.stationInstrumentHeightM ?? 1.5);
    setPrordrRows(
      rec.prordrRows && rec.prordrRows.length > 0
        ? rec.prordrRows.map((r) =>
            computeNetworkCrossingPrordrRow(r, rec.stationElevationM ?? defaultElev),
          )
        : createDefaultNetworkCrossingPrordrRows({
            stationCode: rec.stationCode ?? 'E0',
            stationElevationM: rec.stationElevationM ?? defaultElev,
            instrumentHeightM: rec.stationInstrumentHeightM ?? 1.5,
            upperLevel: rec.upperNetworkLevel,
            lowerLevel: rec.lowerNetworkLevel,
          }),
    );
    setPhases(Array.isArray(rec.phases) ? rec.phases : []);
    setNotes(rec.notes ?? '');
  };

  const buildCurrentDraftRecord = (): NetworkCrossingRecord => {
    const now = new Date().toISOString();
    const existing = records.find((r) => r.id === editingId);
    const computedPrordr =
      inputMode === 'TOTAL_STATION_PRORDR'
        ? prordrRows.map((r) => computeNetworkCrossingPrordrRow(r, stationElevationM))
        : prordrRows;
    return {
      id: editingId ?? `nxc-${Date.now()}`,
      projectId: project.id,
      title: title.trim() || `Travessia ${upperLevel} × ${lowerLevel}`,
      upperNetworkLevel: upperLevel,
      upperNetworkStatus: upperStatus,
      upperOriginPointId: upperOriginId || undefined,
      upperDestinationPointId: upperDestId || undefined,
      lowerNetworkLevel: lowerLevel,
      lowerNetworkStatus: lowerStatus,
      lowerOriginPointId: lowerOriginId || undefined,
      lowerDestinationPointId: lowerDestId || undefined,
      hasFlyTap,
      crossingAngleDeg: Number(crossingAngleDeg) || 90,
      inputMode,
      stationCode: stationCode.trim() || 'E0',
      stationElevationM: Number(stationElevationM) || 0,
      stationInstrumentHeightM: Number(stationInstrumentHeightM) || 1.5,
      prordrRows: computedPrordr,
      phases: metrics.orderedPhases,
      minRequiredClearanceM,
      actualClearanceM,
      isCompliant,
      notes: notes.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rec = buildCurrentDraftRecord();
    const nextList = records.some((r) => r.id === rec.id)
      ? records.map((r) => (r.id === rec.id ? rec : r))
      : [rec, ...records];
    await onSaveRecords(nextList);
    resetForm(true);
  };

  const handleDeleteRecord = async (id: string) => {
    await onSaveRecords(records.filter((r) => r.id !== id));
    if (editingId === id) {
      resetForm(false);
    }
  };

  const handleExportPdf = async (rec: NetworkCrossingRecord) => {
    setBusyPdfId(rec.id);
    try {
      const blob = generateNetworkCrossingPdfBlob(project, rec, points, weather);
      const filename = buildServiceExportFilename(
        project.name,
        `travessia_${rec.upperNetworkLevel}x${rec.lowerNetworkLevel}${rec.hasFlyTap ? '_flytap' : ''}`,
        'pdf',
      );
      await exportFileNativeOrWeb({
        filename,
        blob,
        mimeType: 'application/pdf',
        dialogTitle: `Exportar Relatório Travessia (${filename})`,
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
            <ArrowUpDown className="w-4 h-4 text-amber-400" />
            <h3 className="font-black text-sm">
              Travessia entre Redes ({upperLevel} × {lowerLevel})
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => resetForm(true)}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[11px] font-black flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              + Adicionar Travessia
            </button>
            {editingId && (
              <button
                type="button"
                onClick={() => resetForm(false)}
                className="px-2.5 py-1 rounded-lg border border-slate-600 text-[11px] font-bold"
              >
                Cancelar Edição
              </button>
            )}
          </div>
        </div>

        {/* Múltiplas Travessias — Chips rápidos */}
        {records.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="font-bold opacity-70">Travessias no serviço ({records.length}):</span>
            {records.map((rec) => {
              const active = editingId === rec.id;
              return (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => handleLoadRecord(rec)}
                  className={`px-2 py-0.5 rounded-full border font-bold ${
                    active
                      ? 'bg-amber-500 text-slate-950 border-amber-300'
                      : rec.isCompliant
                        ? 'border-emerald-500/40 text-emerald-300'
                        : 'border-rose-500/40 text-rose-300'
                  }`}
                >
                  {rec.title} ({rec.upperNetworkLevel}×{rec.lowerNetworkLevel})
                </button>
              );
            })}
          </div>
        )}

        {/* Identificação + Ângulo */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
          <div className="sm:col-span-3">
            <label className="font-bold opacity-75">Identificação da Travessia</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Cruzamento Alimentador 02 × Ramal Rua A"
              className={`mt-1 ${inputCls}`}
              required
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
        </div>

        {/* Vínculo Explícito das 2 Redes */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
          {/* Rede Superior */}
          <div className="rounded-xl border border-amber-500/40 bg-slate-950/50 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-black text-amber-300">Rede Superior</span>
              <span className="font-mono text-[10px] opacity-80">
                {upperSpanLabel}
                {upperSpanDist !== null ? ` (${upperSpanDist.toFixed(2)} m)` : ''}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold opacity-75">Nível</label>
                <select
                  value={upperLevel}
                  onChange={(e) => {
                    const nextU = e.target.value as NetworkCrossingLevel;
                    setUpperLevel(nextU);
                    setTitle((prev) =>
                      /^Travessia\s+(MT|BT)\s*[×xX]\s*(MT|BT)(\s+\d+)?$/i.test(prev.trim())
                        ? prev.replace(
                            /^Travessia\s+(MT|BT)\s*[×xX]\s*(MT|BT)/i,
                            `Travessia ${nextU} × ${lowerLevel}`,
                          )
                        : prev,
                    );
                  }}
                  className={`mt-0.5 ${inputCls}`}
                >
                  <option value="MT">MT (Média Tensão)</option>
                  <option value="BT">BT (Baixa Tensão)</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold opacity-75">Status</label>
                <select
                  value={upperStatus}
                  onChange={(e) => setUpperStatus(e.target.value as NetworkCrossingStatus)}
                  className={`mt-0.5 ${inputCls}`}
                >
                  <option value="EXISTENTE">Existente</option>
                  <option value="IMPLANTAR">Nova / Proposta</option>
                  <option value="RETIRAR">Retirar</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold opacity-75">Poste Origem</label>
                <select
                  value={upperOriginId}
                  onChange={(e) => setUpperOriginId(e.target.value)}
                  className={`mt-0.5 ${inputCls}`}
                >
                  <option value="">— Origem —</option>
                  {points.map((pt) => (
                    <option key={`up-o-${pt.id}`} value={pt.id}>
                      {pt.code}
                      {pt.structureMt ? ` (${pt.structureMt})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold opacity-75">Poste Destino</label>
                <select
                  value={upperDestId}
                  onChange={(e) => setUpperDestId(e.target.value)}
                  className={`mt-0.5 ${inputCls}`}
                >
                  <option value="">— Destino —</option>
                  {points.map((pt) => (
                    <option key={`up-d-${pt.id}`} value={pt.id}>
                      {pt.code}
                      {pt.structureMt ? ` (${pt.structureMt})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Rede Inferior */}
          <div className="rounded-xl border border-sky-500/40 bg-slate-950/50 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="font-black text-sky-300">Rede Inferior</span>
              <span className="font-mono text-[10px] opacity-80">
                {lowerSpanLabel}
                {lowerSpanDist !== null ? ` (${lowerSpanDist.toFixed(2)} m)` : ''}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold opacity-75">Nível</label>
                <select
                  value={lowerLevel}
                  onChange={(e) => {
                    const nextL = e.target.value as NetworkCrossingLevel;
                    setLowerLevel(nextL);
                    setTitle((prev) =>
                      /^Travessia\s+(MT|BT)\s*[×xX]\s*(MT|BT)(\s+\d+)?$/i.test(prev.trim())
                        ? prev.replace(
                            /^Travessia\s+(MT|BT)\s*[×xX]\s*(MT|BT)/i,
                            `Travessia ${upperLevel} × ${nextL}`,
                          )
                        : prev,
                    );
                  }}
                  className={`mt-0.5 ${inputCls}`}
                >
                  <option value="MT">MT (Média Tensão)</option>
                  <option value="BT">BT (Baixa Tensão)</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold opacity-75">Status</label>
                <select
                  value={lowerStatus}
                  onChange={(e) => setLowerStatus(e.target.value as NetworkCrossingStatus)}
                  className={`mt-0.5 ${inputCls}`}
                >
                  <option value="EXISTENTE">Existente</option>
                  <option value="IMPLANTAR">Nova / Proposta</option>
                  <option value="RETIRAR">Retirar</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold opacity-75">Poste Origem</label>
                <select
                  value={lowerOriginId}
                  onChange={(e) => setLowerOriginId(e.target.value)}
                  className={`mt-0.5 ${inputCls}`}
                >
                  <option value="">— Origem —</option>
                  {points.map((pt) => (
                    <option key={`lo-o-${pt.id}`} value={pt.id}>
                      {pt.code}
                      {pt.structureMt ? ` (${pt.structureMt})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold opacity-75">Poste Destino</label>
                <select
                  value={lowerDestId}
                  onChange={(e) => setLowerDestId(e.target.value)}
                  className={`mt-0.5 ${inputCls}`}
                >
                  <option value="">— Destino —</option>
                  {points.map((pt) => (
                    <option key={`lo-d-${pt.id}`} value={pt.id}>
                      {pt.code}
                      {pt.structureMt ? ` (${pt.structureMt})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Toggle de Fly-Tap */}
        <div className="rounded-xl border border-violet-500/40 bg-slate-950/50 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-black text-violet-300 flex items-center gap-1.5">
            <GitBranch className="w-4 h-4" />
            Conexão no Vão (Fly-Tap):
          </span>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setHasFlyTap(true)}
              className={`px-3 py-1.5 rounded-lg font-black text-[11px] border ${
                hasFlyTap
                  ? 'bg-violet-500 text-white border-violet-300'
                  : 'border-slate-700 opacity-75'
              }`}
            >
              Com Fly-Tap (Derivação no Vão)
            </button>
            <button
              type="button"
              onClick={() => setHasFlyTap(false)}
              className={`px-3 py-1.5 rounded-lg font-black text-[11px] border ${
                !hasFlyTap
                  ? 'bg-slate-200 text-slate-950 border-white'
                  : 'border-slate-700 opacity-75'
              }`}
            >
              Sem Fly-Tap (Apenas Cruzamento)
            </button>
          </div>
        </div>

        {/* Gráfico SVG do Cruzamento destacando ΔV e Fly-Tap */}
        <div className="rounded-xl border border-slate-700/60 bg-slate-950 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-black">
              {isCompliant ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              )}
              <span className={isCompliant ? 'text-emerald-400' : 'text-rose-400'}>
                {isCompliant ? 'CONFORME NORMA' : 'ABAIXO DO MÍNIMO NORMATIVO'}
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-black ${
                  hasFlyTap
                    ? 'bg-violet-500/30 text-violet-200 border border-violet-400/50'
                    : 'bg-slate-800 text-slate-300 border border-slate-700'
                }`}
              >
                {hasFlyTap ? 'COM FLY-TAP' : 'SEM FLY-TAP'}
              </span>
            </div>
            <div className="font-mono text-[10px] sm:text-[11px] flex flex-wrap items-center gap-3">
              <span>
                ΔV Mín.:{' '}
                <strong className={isCompliant ? 'text-emerald-300' : 'text-rose-300'}>
                  {actualClearanceM.toFixed(2)} m
                </strong>
              </span>
              <span>
                Exigido ({upperLevel}×{lowerLevel}):{' '}
                <strong className="text-amber-300">
                  {minRequiredClearanceM.toFixed(2)} m
                </strong>
              </span>
            </div>
          </div>

          <svg viewBox="0 0 460 155" className="w-full h-36">
            {(() => {
              const sorted = [...metrics.orderedPhases].sort(
                (a, b) => a.distFromStartM - b.distFromStartM,
              );
              const groundY = 126;
              if (sorted.length === 0) {
                return (
                  <g>
                    <line x1={20} y1={groundY} x2={440} y2={groundY} stroke="#64748B" strokeWidth={1.8} />
                    <text x={230} y={76} textAnchor="middle" fontSize={10} fill="#94A3B8">
                      Nenhum cabo/fase adicionado — use "+ Adicionar Cabo / Fase"
                    </text>
                  </g>
                );
              }
              const minD = sorted[0].distFromStartM;
              const maxD = sorted[sorted.length - 1].distFromStartM;
              const spanD = Math.max(0.1, maxD - minD);
              const toX = (d: number) =>
                sorted.length === 1 || Math.abs(maxD - minD) < 0.01
                  ? 230
                  : 82 + ((d - minD) / spanD) * 296;
              const maxH = Math.max(
                14,
                ...sorted.map((p) => Math.max(p.upperCableHeightM, p.lowerCableHeightM) + 2.5),
              );
              const toY = (h: number) => groundY - (h / maxH) * 96;
              const firstUpY = toY(sorted[0].upperCableHeightM);
              const lastUpY = toY(sorted[sorted.length - 1].upperCableHeightM);
              const firstLoY = toY(sorted[0].lowerCableHeightM);
              const lastLoY = toY(sorted[sorted.length - 1].lowerCableHeightM);
              return (
                <g>
                  <line x1={20} y1={groundY} x2={440} y2={groundY} stroke="#64748B" strokeWidth={1.8} />
                  {/* Rótulos Rede Sup / Inf */}
                  <text x={24} y={Math.max(11, firstUpY - 5)} fontSize={7} fontWeight="bold" fill="#FBBF24">
                    SUP {upperLevel} ({formatNetworkCrossingStatusLabel(upperStatus)})
                  </text>
                  <text x={24} y={Math.min(groundY - 3, firstLoY + 11)} fontSize={7} fontWeight="bold" fill="#38BDF8">
                    INF {lowerLevel} ({formatNetworkCrossingStatusLabel(lowerStatus)})
                  </text>

                  {/* Linha Rede Superior */}
                  {sorted.length === 1 ? (
                    <line x1={38} y1={firstUpY} x2={422} y2={firstUpY} stroke="#F59E0B" strokeWidth={2.4} />
                  ) : (
                    <>
                      <line x1={38} y1={firstUpY} x2={toX(sorted[0].distFromStartM)} y2={firstUpY} stroke="#F59E0B" strokeWidth={2.4} />
                      {sorted.slice(1).map((p, i) => (
                        <line
                          key={`up-seg-${p.id}`}
                          x1={toX(sorted[i].distFromStartM)}
                          y1={toY(sorted[i].upperCableHeightM)}
                          x2={toX(p.distFromStartM)}
                          y2={toY(p.upperCableHeightM)}
                          stroke="#F59E0B"
                          strokeWidth={2.4}
                        />
                      ))}
                      <line x1={toX(sorted[sorted.length - 1].distFromStartM)} y1={lastUpY} x2={422} y2={lastUpY} stroke="#F59E0B" strokeWidth={2.4} />
                    </>
                  )}

                  {/* Linha Rede Inferior */}
                  {sorted.length === 1 ? (
                    <line x1={38} y1={firstLoY} x2={422} y2={firstLoY} stroke="#38BDF8" strokeWidth={2.4} />
                  ) : (
                    <>
                      <line x1={38} y1={firstLoY} x2={toX(sorted[0].distFromStartM)} y2={firstLoY} stroke="#38BDF8" strokeWidth={2.4} />
                      {sorted.slice(1).map((p, i) => (
                        <line
                          key={`lo-seg-${p.id}`}
                          x1={toX(sorted[i].distFromStartM)}
                          y1={toY(sorted[i].lowerCableHeightM)}
                          x2={toX(p.distFromStartM)}
                          y2={toY(p.lowerCableHeightM)}
                          stroke="#38BDF8"
                          strokeWidth={2.4}
                        />
                      ))}
                      <line x1={toX(sorted[sorted.length - 1].distFromStartM)} y1={lastLoY} x2={422} y2={lastLoY} stroke="#38BDF8" strokeWidth={2.4} />
                    </>
                  )}

                  {/* Fases / Cabos e destaque de ΔV */}
                  {sorted.map((p, idx) => {
                    const px = toX(p.distFromStartM);
                    const yUp = toY(p.upperCableHeightM);
                    const yLo = toY(p.lowerCableHeightM);
                    const ok = p.verticalClearanceM >= minRequiredClearanceM;
                    const isFlyTapNode = hasFlyTap && idx === Math.floor(sorted.length / 2);
                    const shortLbl = p.label.length > 14 ? `${p.label.slice(0, 12)}…` : p.label;
                    return (
                      <g key={p.id}>
                        <line
                          x1={px}
                          y1={yUp}
                          x2={px}
                          y2={yLo}
                          stroke={isFlyTapNode ? '#A78BFA' : ok ? '#22C55E' : '#EF4444'}
                          strokeWidth={isFlyTapNode ? 2.5 : 2}
                          strokeDasharray={isFlyTapNode ? undefined : '3 2'}
                        />
                        <circle cx={px} cy={yUp} r={isFlyTapNode ? 4.5 : 3.5} fill={isFlyTapNode ? '#8B5CF6' : '#F59E0B'} />
                        <circle cx={px} cy={yLo} r={isFlyTapNode ? 4.5 : 3.5} fill={isFlyTapNode ? '#8B5CF6' : '#38BDF8'} />
                        {isFlyTapNode && (
                          <text x={px + 7} y={(yUp + yLo) / 2 - 7} fontSize={6.8} fontWeight="bold" fill="#C4B5FD">
                            FLY-TAP
                          </text>
                        )}
                        <text x={px} y={Math.max(11, yUp - 5)} textAnchor="middle" fontSize={7} fontWeight="bold" fill="#FDE68A">
                          {p.upperCableHeightM.toFixed(2)}m
                        </text>
                        <text x={px} y={(yUp + yLo) / 2 + 2.5} textAnchor="middle" fontSize={7.2} fontWeight="bold" fill={ok ? '#4ADE80' : '#F87171'}>
                          ΔV {p.verticalClearanceM.toFixed(2)}m
                        </text>
                        <text x={px} y={Math.min(groundY - 2, yLo + 9)} textAnchor="middle" fontSize={7} fill="#BAE6FD">
                          {p.lowerCableHeightM.toFixed(2)}m
                        </text>
                        <text x={px} y={groundY + 11} textAnchor="middle" fontSize={6.8} fill="#CBD5E1">
                          {shortLbl}
                        </text>
                        <text x={px} y={groundY + 20} textAnchor="middle" fontSize={6.3} fill="#94A3B8">
                          {p.distFromStartM.toFixed(2)}m
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })()}
          </svg>
        </div>

        {/* 3 Modos de Coleta: GPS/RTK, Manual, Estação Total (PRORDR) */}
        <div className="rounded-xl border border-amber-500/40 bg-slate-950/50 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-black text-xs text-amber-300">
                Cabos / Fases do Cruzamento ({metrics.orderedPhases.length} linha{metrics.orderedPhases.length === 1 ? '' : 's'})
              </h4>
              <p className="text-[10px] opacity-75">
                Adicione, edite ou exclua qualquer linha. O vão vertical ΔV é calculado automaticamente.
              </p>
            </div>
            <div className="flex flex-wrap gap-1 text-[10px]">
              <button
                type="button"
                onClick={() => handleSwitchMode('GPS_RTK')}
                className={`px-2 py-1 rounded font-bold border ${
                  inputMode === 'GPS_RTK'
                    ? 'bg-sky-500 text-slate-950 border-sky-300'
                    : 'border-slate-700'
                }`}
              >
                Coleta GPS/RTK
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('MANUAL')}
                className={`px-2 py-1 rounded font-bold border ${
                  inputMode === 'MANUAL'
                    ? 'bg-amber-500 text-slate-950 border-amber-300'
                    : 'border-slate-700'
                }`}
              >
                Manual
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('TOTAL_STATION_PRORDR')}
                className={`px-2 py-1 rounded font-bold border ${
                  inputMode === 'TOTAL_STATION_PRORDR'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                    : 'border-slate-700'
                }`}
              >
                Estação Total (PRORDR)
              </button>
            </div>
          </div>

          {inputMode === 'TOTAL_STATION_PRORDR' ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs items-end">
                <div>
                  <label className="text-[10px] font-bold opacity-75">Estação</label>
                  <input
                    type="text"
                    value={stationCode}
                    onChange={(e) => setStationCode(e.target.value)}
                    className={`mt-0.5 font-mono ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold opacity-75">Cota Estação (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={stationElevationM}
                    onChange={(e) => setStationElevationM(Number(e.target.value) || 0)}
                    className={`mt-0.5 font-mono ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold opacity-75">HI Padrão (m)</label>
                  <input
                    type="number"
                    step="0.001"
                    value={stationInstrumentHeightM}
                    onChange={(e) =>
                      setStationInstrumentHeightM(Number(e.target.value) || 0)
                    }
                    className={`mt-0.5 font-mono ${inputCls}`}
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddPrordrRow}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 font-bold text-[11px] flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar Visada
                </button>
                <button
                  type="button"
                  onClick={handleLoadDefaultPrordrFlow}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-600 text-[11px] font-bold flex items-center justify-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Fluxo Padrão
                </button>
              </div>

              <div className="space-y-2">
                {prordrRows.map((row) => {
                  const calc = computeNetworkCrossingPrordrRow(row, stationElevationM);
                  const dv = Number(
                    (calc.upperCableHeightM - calc.lowerCableHeightM).toFixed(2),
                  );
                  const ok = dv >= minRequiredClearanceM;
                  return (
                    <div
                      key={row.id}
                      className="rounded-lg border border-slate-800 bg-slate-900/75 p-2 text-[10px] space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                        <span
                          className={`px-2 py-0.5 rounded font-black text-[9.5px] shrink-0 ${
                            row.sightKind === 'RE'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                          }`}
                        >
                          {row.sightKind === 'RE' ? 'RÉ (Dist. Negativa)' : 'VANTE (À Frente)'}
                        </span>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10px]">
                          <span className="whitespace-nowrap">
                            Dist: <b className="text-amber-300">{calc.signedDistFromStationM.toFixed(2)}m</b>
                          </span>
                          <span className="whitespace-nowrap">
                            ΔZ: <b>{calc.deltaZM.toFixed(3)}m</b>
                          </span>
                          <span className="whitespace-nowrap">
                            Z: <b className="text-emerald-400">{calc.elevationM.toFixed(2)}m</b>
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-black ${
                              ok
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            ΔV {dv.toFixed(2)}m
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeletePrordrRow(row.id)}
                            className="p-1 rounded border border-rose-500/40 text-rose-400 shrink-0"
                            title="Excluir visada"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">Estação</label>
                          <input
                            type="text"
                            value={row.stationCode}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, { stationCode: e.target.value })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">HI (m)</label>
                          <input
                            type="number"
                            step="0.001"
                            value={row.instrumentHeightM}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                instrumentHeightM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-3 min-w-0">
                          <label className="block truncate leading-tight opacity-70">Visado (Cabo / Fase)</label>
                          <input
                            type="text"
                            value={row.targetCode}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, { targetCode: e.target.value })
                            }
                            className={`mt-0.5 ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">Tipo</label>
                          <select
                            value={row.sightKind}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                sightKind: e.target.value as 'RE' | 'VANTE',
                                hzDms:
                                  e.target.value === 'RE' ? "00°00'" : row.hzDms,
                              })
                            }
                            className={`mt-0.5 ${inputCls}`}
                          >
                            <option value="RE">Ré</option>
                            <option value="VANTE">Vante</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                        <div className="min-w-0">
                          <label className="block truncate leading-tight font-bold text-amber-300">Dist. (m)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={calc.signedDistFromStationM}
                            onChange={(e) => {
                              const patch = derivePrordrStadiaPatchFromDist(
                                row,
                                Number(e.target.value),
                              );
                              handleUpdatePrordrRow(row.id, patch);
                            }}
                            className={`mt-0.5 font-mono ${inputCls}`}
                            title="Digite distância negativa para Ré ou positiva para Vante"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">Hz (DM)</label>
                          <input
                            type="text"
                            value={row.hzDms}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                hzDms: maskAngleDmInput(e.target.value, row.hzDms),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">Z (DM)</label>
                          <input
                            type="text"
                            value={row.zenithDms}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                zenithDms: maskAngleDmInput(e.target.value, row.zenithDms),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">FS (m)</label>
                          <input
                            type="number"
                            step="0.001"
                            value={row.fsM}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, { fsM: Number(e.target.value) })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">FM (m)</label>
                          <input
                            type="number"
                            step="0.001"
                            value={row.fmM}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, { fmM: Number(e.target.value) })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">FI (m)</label>
                          <input
                            type="number"
                            step="0.001"
                            value={row.fiM}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, { fiM: Number(e.target.value) })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">Cabo Sup. (m)</label>
                          <input
                            type="number"
                            step="0.01"
                            value={row.upperCableHeightM}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                upperCableHeightM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">Cabo Inf. (m)</label>
                          <input
                            type="number"
                            step="0.01"
                            value={row.lowerCableHeightM}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                lowerCableHeightM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
                {prordrRows.length === 0 && (
                  <p className="text-center text-xs opacity-60 py-3">
                    Nenhuma visada PRORDR cadastrada. Clique em "Adicionar Visada" ou "Fluxo Padrão".
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleAddPhase}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-300 font-bold text-[11px] flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  + Adicionar Cabo / Fase
                </button>
                <button
                  type="button"
                  onClick={handleRestoreDefaultPhases}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-600 font-bold text-[11px] flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Restaurar Fases Padrão
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {metrics.orderedPhases.map((ph) => {
                  const ok = ph.verticalClearanceM >= minRequiredClearanceM;
                  return (
                    <div
                      key={ph.id}
                      className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[11px] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <input
                          type="text"
                          value={ph.label}
                          onChange={(e) => updatePhaseById(ph.id, { label: e.target.value })}
                          className={`font-bold text-amber-300 ${inputCls}`}
                        />
                        {telemetry && (
                          <button
                            type="button"
                            onClick={() => handleCaptureGpsPhase(ph.id)}
                            className="px-2 py-1 rounded bg-sky-500 text-slate-950 font-black text-[10px] flex items-center gap-0.5 shrink-0"
                            title="Capturar GPS"
                          >
                            <Crosshair className="w-3 h-3" />
                            GPS
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeletePhase(ph.id)}
                          className="p-1 rounded border border-rose-500/40 text-rose-400 shrink-0"
                          title="Excluir cabo/fase"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div>
                          <label className="text-[9px] opacity-70">Dist. Horiz. (m)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={ph.distFromStartM}
                            onChange={(e) =>
                              updatePhaseById(ph.id, {
                                distFromStartM: Number(e.target.value),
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
                            value={ph.elevationM}
                            onChange={(e) =>
                              updatePhaseById(ph.id, {
                                elevationM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div>
                          <label className="text-[9px] opacity-70">Cabo Superior (m)</label>
                          <input
                            type="number"
                            step="0.01"
                            value={ph.upperCableHeightM}
                            onChange={(e) =>
                              updatePhaseById(ph.id, {
                                upperCableHeightM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div>
                          <label className="text-[9px] opacity-70">Cabo Inferior (m)</label>
                          <input
                            type="number"
                            step="0.01"
                            value={ph.lowerCableHeightM}
                            onChange={(e) =>
                              updatePhaseById(ph.id, {
                                lowerCableHeightM: Number(e.target.value),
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
                        Vão Vertical ΔV: {ph.verticalClearanceM.toFixed(2)} m (Mín {minRequiredClearanceM.toFixed(2)} m)
                      </div>
                    </div>
                  );
                })}
                {metrics.orderedPhases.length === 0 && (
                  <p className="md:col-span-3 text-center text-xs opacity-60 py-3">
                    Nenhum cabo/fase mantido. Use "+ Adicionar Cabo / Fase" ou "Restaurar Fases Padrão".
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        <div>
          <label className="font-bold text-xs opacity-75">
            Notas Técnicas / Fly-Tap / Observações
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex: Cruzamento aéreo com estribo/jumper Fly-Tap, folga verificada em campo..."
            className={`mt-1 ${inputCls}`}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5"
          >
            {editingId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {editingId ? 'Atualizar Travessia' : 'Registrar Travessia'}
          </button>
          <button
            type="button"
            disabled={busyPdfId === 'DRAFT'}
            onClick={() => void handleExportPdf(buildCurrentDraftRecord())}
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 font-black text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            Exportar Relatório Travessia (PDF)
          </button>
        </div>
      </form>

      {/* Lista de Travessias Salvas */}
      <div className="space-y-2">
        {records.map((rec) => {
          const uOrig = points.find((p) => p.id === rec.upperOriginPointId)?.code ?? '-';
          const uDest = points.find((p) => p.id === rec.upperDestinationPointId)?.code ?? '-';
          const lOrig = points.find((p) => p.id === rec.lowerOriginPointId)?.code ?? '-';
          const lDest = points.find((p) => p.id === rec.lowerDestinationPointId)?.code ?? '-';
          return (
            <div
              key={rec.id}
              className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${cardBg}`}
            >
              <div>
                <div className="font-black text-sm flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-black ${
                      rec.isCompliant
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-rose-500/20 text-rose-400'
                    }`}
                  >
                    {rec.isCompliant ? 'CONFORME' : 'NÃO CONFORME'}
                  </span>
                  <span>{rec.title}</span>
                  <span className="font-mono text-[11px] opacity-80">
                    {rec.upperNetworkLevel} × {rec.lowerNetworkLevel}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 text-[10px] font-bold">
                    {rec.hasFlyTap ? 'Com Fly-Tap' : 'Sem Fly-Tap'}
                  </span>
                </div>
                <p className="text-[11px] opacity-80 mt-0.5">
                  Sup. ({formatNetworkCrossingStatusLabel(rec.upperNetworkStatus)}): {uOrig} → {uDest} | Inf. ({formatNetworkCrossingStatusLabel(rec.lowerNetworkStatus)}): {lOrig} → {lDest} | ΔV Mín.: {rec.actualClearanceM.toFixed(2)}m (Exig. {rec.minRequiredClearanceM.toFixed(2)}m) | {rec.phases.length} fase(s)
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
                  {busyPdfId === rec.id ? 'Gerando...' : 'PDF'}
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
                  onClick={() => void handleDeleteRecord(rec.id)}
                  className="p-1.5 rounded-lg border border-rose-500/40 text-rose-400"
                  title="Excluir"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
        {records.length === 0 && (
          <p className="text-xs opacity-60 text-center py-4">
            Nenhuma travessia MT × MT / BT registrada neste serviço.
          </p>
        )}
      </div>
    </div>
  );
};
