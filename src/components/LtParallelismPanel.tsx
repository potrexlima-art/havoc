import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  FileDown,
  MapPin,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  LtParallelismMeasurePoint,
  LtParallelismPointRole,
  LtParallelismPrordrSightRow,
  LtParallelismRecord,
  Project,
  SurveyPoint,
  WeatherSnapshot,
} from '../types/models';
import { utmDistanceM } from '../lib/coords';
import { formatDegToDm, maskAngleDmInput } from '../lib/prordrTacheometry';
import {
  LT_PARALLELISM_DMIN_BY_KV,
  LT_PARALLELISM_ROLE_LABELS,
  LT_PARALLELISM_STRIP_BY_KV,
  buildLtParallelismPointsFromPrordr,
  classifyLtParallelismPointStrip,
  computeLtParallelismMetrics,
  computeLtParallelismPrordrRow,
  createDefaultLtParallelismPoints,
  createDefaultLtParallelismPrordrRows,
  deriveLtParallelismStadiaPatchFromDist,
  generateLtParallelismPdfBlob,
  inferLtParallelismRoleFromLabel,
} from '../lib/ltParallelismProfile';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
} from '../lib/exporters/exportFileHelper';

interface LtParallelismPanelProps {
  project: Project;
  points: SurveyPoint[];
  records: LtParallelismRecord[];
  sunlightMode: boolean;
  weather?: WeatherSnapshot;
  onSaveRecords: (records: LtParallelismRecord[]) => Promise<void>;
}

type InputMode = 'TOTAL_STATION_PRORDR' | 'MANUAL';

function fmtBr(v: number, d = 2): string {
  return v.toFixed(d).replace('.', ',');
}

export const LtParallelismPanel: React.FC<LtParallelismPanelProps> = ({
  project,
  points,
  records,
  sunlightMode,
  weather,
  onSaveRecords,
}) => {
  const defaultElev = points[0]?.elevation ?? 850;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [ltName, setLtName] = useState('LT 138 kV CEMIG');
  const [concessionaire, setConcessionaire] = useState(
    project.concessionaire || 'CEMIG / Transmissora',
  );
  const [ltVoltageKv, setLtVoltageKv] =
    useState<LtParallelismRecord['ltVoltageKv']>(138);
  const [stripWidthM, setStripWidthM] = useState<number>(30);
  const [minRequiredDistM, setMinRequiredDistM] = useState<number>(15);
  const [parallelLengthM, setParallelLengthM] = useState<number>(120);
  const [networkType, setNetworkType] =
    useState<LtParallelismRecord['networkType']>('MT');
  const [networkStatus, setNetworkStatus] =
    useState<LtParallelismRecord['networkStatus']>('EXISTENTE');
  const [startPolePointId, setStartPolePointId] = useState<string>('');
  const [endPolePointId, setEndPolePointId] = useState<string>('');
  const [poleNominalHeightM, setPoleNominalHeightM] = useState<number>(11);
  const [ltPointIds, setLtPointIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');

  const [inputMode, setInputMode] = useState<InputMode>('TOTAL_STATION_PRORDR');
  const [stationCode, setStationCode] = useState<string>('E0');
  const [stationElevationM, setStationElevationM] = useState<number>(
    Number(defaultElev.toFixed(2)),
  );
  const [stationInstrumentHeightM, setStationInstrumentHeightM] =
    useState<number>(1.5);
  const [prordrRows, setPrordrRows] = useState<LtParallelismPrordrSightRow[]>(
    () =>
      createDefaultLtParallelismPrordrRows({
        stationCode: 'E0',
        stationElevationM: defaultElev,
        instrumentHeightM: 1.5,
        stripWidthM: 30,
      }),
  );
  const [manualPoints, setManualPoints] = useState<LtParallelismMeasurePoint[]>(
    () =>
      createDefaultLtParallelismPoints({
        baseElevM: defaultElev,
        stripWidthM: 30,
      }),
  );
  const [busyPdfId, setBusyPdfId] = useState<string | null>(null);

  const startPole = useMemo(
    () => points.find((p) => p.id === startPolePointId),
    [points, startPolePointId],
  );
  const endPole = useMemo(
    () => points.find((p) => p.id === endPolePointId),
    [points, endPolePointId],
  );

  const effectivePoints = useMemo(() => {
    if (inputMode === 'TOTAL_STATION_PRORDR') {
      return buildLtParallelismPointsFromPrordr(prordrRows, stationElevationM);
    }
    return manualPoints;
  }, [inputMode, prordrRows, stationElevationM, manualPoints]);

  const metrics = useMemo(
    () =>
      computeLtParallelismMetrics({
        points: effectivePoints,
        stripWidthM,
        minRequiredDistM,
        poleNominalHeightM,
      }),
    [effectivePoints, stripWidthM, minRequiredDistM, poleNominalHeightM],
  );

  const handleVoltageChange = (kv: LtParallelismRecord['ltVoltageKv']) => {
    setLtVoltageKv(kv);
    setStripWidthM(LT_PARALLELISM_STRIP_BY_KV[kv]);
    setMinRequiredDistM(LT_PARALLELISM_DMIN_BY_KV[kv]);
  };

  const handlePoleLinkChange = (nextStartId: string, nextEndId: string) => {
    setStartPolePointId(nextStartId);
    setEndPolePointId(nextEndId);
    const pStart = points.find((p) => p.id === nextStartId);
    const pEnd = points.find((p) => p.id === nextEndId);
    const rawH = Number(pStart?.poleHeightM ?? pEnd?.poleHeightM ?? 0);
    if (Number.isFinite(rawH) && rawH > 0) {
      setPoleNominalHeightM(rawH);
    }
    if (pStart && pEnd && pStart.id !== pEnd.id) {
      setParallelLengthM(Number(utmDistanceM(pStart, pEnd).toFixed(1)));
    }
  };

  const handleUpdatePrordrRow = (
    rowId: string,
    patch: Partial<LtParallelismPrordrSightRow>,
  ) => {
    setPrordrRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const merged = { ...r, ...patch };
        if (patch.targetCode !== undefined && patch.role === undefined) {
          merged.role = inferLtParallelismRoleFromLabel(patch.targetCode);
        }
        return computeLtParallelismPrordrRow(merged, stationElevationM);
      }),
    );
  };

  const handleAddPrordrRow = () => {
    setPrordrRows((prev) => {
      const n = prev.length + 1;
      const base: LtParallelismPrordrSightRow = {
        id: `ltp-prordr-${Date.now()}-${n}`,
        stationCode: stationCode.trim() || 'E0',
        instrumentHeightM: Number(stationInstrumentHeightM) || 1.5,
        targetCode: `Ponto ${n}`,
        role: 'CUSTOM',
        sightKind: 'VANTE',
        hzDms: formatDegToDm(180),
        zenithDms: formatDegToDm(90),
        fsM: 1.55,
        fmM: 1.5,
        fiM: 1.45,
        horizontalDistM: 0,
        signedDistFromStationM: 0,
        deltaZM: 0,
        elevationM: stationElevationM,
      };
      return [...prev, computeLtParallelismPrordrRow(base, stationElevationM)];
    });
  };

  const handleDeletePrordrRow = (rowId: string) => {
    setPrordrRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleLoadDefaultPrordr = () => {
    setPrordrRows(
      createDefaultLtParallelismPrordrRows({
        stationCode: stationCode.trim() || 'E0',
        stationElevationM,
        instrumentHeightM: stationInstrumentHeightM,
        stripWidthM,
      }),
    );
  };

  const handleAddManualPoint = () => {
    setManualPoints((prev) => {
      const last = prev[prev.length - 1];
      const n = prev.length + 1;
      return [
        ...prev,
        {
          id: `ltp-man-${Date.now()}-${n}`,
          role: 'CUSTOM',
          order: n,
          label: `Ponto ${n}`,
          distFromOriginM: last ? Number((last.distFromOriginM + 5).toFixed(2)) : 0,
          elevationM: last?.elevationM ?? Number(defaultElev.toFixed(2)),
          captureSource: 'MANUAL',
        },
      ];
    });
  };

  const handleUpdateManualPoint = (
    id: string,
    patch: Partial<LtParallelismMeasurePoint>,
  ) => {
    setManualPoints((prev) =>
      prev.map((pt) => {
        if (pt.id !== id) return pt;
        const merged = { ...pt, ...patch };
        if (patch.label !== undefined && patch.role === undefined) {
          merged.role = inferLtParallelismRoleFromLabel(patch.label);
        }
        return merged;
      }),
    );
  };

  const handleDeleteManualPoint = (id: string) => {
    setManualPoints((prev) =>
      prev.filter((pt) => pt.id !== id).map((pt, i) => ({ ...pt, order: i + 1 })),
    );
  };

  const resetForm = (isNew = false) => {
    const seq = isNew ? records.length + 1 : 1;
    setEditingId(null);
    setLtName(
      isNew && records.length > 0
        ? `LT 138 kV — Paralelismo ${seq}`
        : 'LT 138 kV CEMIG',
    );
    setConcessionaire(project.concessionaire || 'CEMIG / Transmissora');
    setLtVoltageKv(138);
    setStripWidthM(30);
    setMinRequiredDistM(15);
    setParallelLengthM(120);
    setNetworkType('MT');
    setNetworkStatus('EXISTENTE');
    setStartPolePointId('');
    setEndPolePointId('');
    setPoleNominalHeightM(11);
    setLtPointIds([]);
    setNotes('');
    setInputMode('TOTAL_STATION_PRORDR');
    setStationCode('E0');
    setStationElevationM(Number(defaultElev.toFixed(2)));
    setStationInstrumentHeightM(1.5);
    setPrordrRows(
      createDefaultLtParallelismPrordrRows({
        stationCode: 'E0',
        stationElevationM: defaultElev,
        instrumentHeightM: 1.5,
        stripWidthM: 30,
      }),
    );
    setManualPoints(
      createDefaultLtParallelismPoints({
        baseElevM: defaultElev,
        stripWidthM: 30,
      }),
    );
  };

  const handleLoadRecord = (rec: LtParallelismRecord) => {
    setEditingId(rec.id);
    setLtName(rec.ltName);
    setConcessionaire(rec.concessionaire);
    setLtVoltageKv(rec.ltVoltageKv);
    setStripWidthM(rec.stripWidthM);
    setMinRequiredDistM(rec.minRequiredDistM);
    setParallelLengthM(rec.parallelLengthM);
    setNetworkType(rec.networkType);
    setNetworkStatus(rec.networkStatus);
    setStartPolePointId(rec.startPolePointId ?? '');
    setEndPolePointId(rec.endPolePointId ?? '');
    setPoleNominalHeightM(rec.poleNominalHeightM);
    setLtPointIds(rec.ltPointIds ?? []);
    setNotes(rec.notes ?? '');
    setInputMode(rec.inputMode);
    setStationCode(rec.stationCode ?? 'E0');
    setStationElevationM(rec.stationElevationM ?? Number(defaultElev.toFixed(2)));
    setStationInstrumentHeightM(rec.stationInstrumentHeightM ?? 1.5);
    setPrordrRows(
      rec.prordrRows && rec.prordrRows.length > 0
        ? rec.prordrRows.map((r) =>
            computeLtParallelismPrordrRow(
              r,
              rec.stationElevationM ?? defaultElev,
            ),
          )
        : createDefaultLtParallelismPrordrRows({
            stationCode: rec.stationCode ?? 'E0',
            stationElevationM: rec.stationElevationM ?? defaultElev,
            instrumentHeightM: rec.stationInstrumentHeightM ?? 1.5,
            stripWidthM: rec.stripWidthM,
          }),
    );
    setManualPoints(
      rec.points && rec.points.length > 0
        ? rec.points
        : createDefaultLtParallelismPoints({
            baseElevM: defaultElev,
            stripWidthM: rec.stripWidthM,
          }),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const existing = records.find((r) => r.id === editingId);
    const computedPrordrRows = prordrRows.map((r) =>
      computeLtParallelismPrordrRow(r, stationElevationM),
    );
    const rec: LtParallelismRecord = {
      id: editingId ?? `ltp-${Date.now()}`,
      projectId: project.id,
      ltName: ltName.trim() || `LT ${ltVoltageKv} kV`,
      concessionaire: concessionaire.trim() || project.concessionaire,
      ltVoltageKv,
      stripWidthM: Number(stripWidthM) || 30,
      minRequiredDistM: Number(minRequiredDistM) || 15,
      parallelLengthM: Number(parallelLengthM) || 0,
      networkType,
      networkStatus,
      startPolePointId: startPolePointId || undefined,
      endPolePointId: endPolePointId || undefined,
      poleNominalHeightM: Number(poleNominalHeightM) || 11,
      ltPointIds,
      linkedPointIds: Array.from(
        new Set([
          ...(startPolePointId ? [startPolePointId] : []),
          ...(endPolePointId ? [endPolePointId] : []),
          ...ltPointIds,
        ]),
      ),
      inputMode,
      stationCode: stationCode.trim() || 'E0',
      stationElevationM: Number(stationElevationM) || 0,
      stationInstrumentHeightM: Number(stationInstrumentHeightM) || 1.5,
      points:
        inputMode === 'TOTAL_STATION_PRORDR'
          ? buildLtParallelismPointsFromPrordr(
              computedPrordrRows,
              stationElevationM,
            )
          : manualPoints,
      prordrRows: computedPrordrRows,
      notes: notes.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const nextRecords = editingId
      ? records.map((r) => (r.id === editingId ? rec : r))
      : [...records, rec];
    await onSaveRecords(nextRecords);
    resetForm(false);
  };

  const handleDeleteRecord = async (id: string) => {
    const nextRecords = records.filter((r) => r.id !== id);
    await onSaveRecords(nextRecords);
    if (editingId === id) resetForm(false);
  };

  const handleExportPdf = async (rec: LtParallelismRecord) => {
    setBusyPdfId(rec.id);
    try {
      const blob = generateLtParallelismPdfBlob(project, rec, points, weather);
      const filename = buildServiceExportFilename(
        project.name,
        `paralelismo_LT_${rec.ltVoltageKv}kV`,
        'pdf',
      );
      await exportFileNativeOrWeb({
        filename,
        blob,
        mimeType: 'application/pdf',
        dialogTitle: `Exportar Paralelismo LT (${filename})`,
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
      <form
        onSubmit={handleSubmit}
        className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/40 pb-2">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-amber-400" />
            <h3 className="font-black text-sm">
              Paralelismo com Linha de Transmissão (LT)
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => resetForm(true)}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[11px] font-black flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              + Adicionar Paralelismo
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

        {/* Lista rápida de trechos salvos */}
        {records.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            <span className="font-bold opacity-70">
              Trechos salvos ({records.length}):
            </span>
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
                      : 'border-slate-700 opacity-80'
                  }`}
                >
                  {rec.ltName} ({rec.ltVoltageKv} kV)
                </button>
              );
            })}
          </div>
        )}

        {/* 1. Dados do Trecho em Paralelismo */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
          <div>
            <label className="font-bold opacity-75">Linha de Transmissão</label>
            <input
              type="text"
              value={ltName}
              onChange={(e) => setLtName(e.target.value)}
              className={`mt-1 ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Concessionária</label>
            <input
              type="text"
              value={concessionaire}
              onChange={(e) => setConcessionaire(e.target.value)}
              className={`mt-1 ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Tensão da LT</label>
            <select
              value={ltVoltageKv}
              onChange={(e) =>
                handleVoltageChange(
                  Number(e.target.value) as LtParallelismRecord['ltVoltageKv'],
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
            <label className="font-bold opacity-75">
              Faixa Servidão (m){' '}
              <span className="text-[10px] text-amber-400">
                (Semi: {fmtBr(metrics.halfStripM, 1)} m)
              </span>
            </label>
            <input
              type="number"
              step="0.5"
              value={stripWidthM}
              onChange={(e) => setStripWidthM(Number(e.target.value) || 0)}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div>
            <label className="font-bold opacity-75">
              Afast. Mín. Dmin (m)
            </label>
            <input
              type="number"
              step="0.1"
              value={minRequiredDistM}
              onChange={(e) => setMinRequiredDistM(Number(e.target.value) || 0)}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">
              Extensão L (m)
            </label>
            <input
              type="number"
              step="0.5"
              value={parallelLengthM}
              onChange={(e) => setParallelLengthM(Number(e.target.value) || 0)}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Rede Paralela</label>
            <select
              value={networkType}
              onChange={(e) =>
                setNetworkType(
                  e.target.value as LtParallelismRecord['networkType'],
                )
              }
              className={`mt-1 ${inputCls}`}
            >
              <option value="MT">MT</option>
              <option value="BT">BT</option>
              <option value="MT_BT">MT + BT</option>
            </select>
          </div>
          <div>
            <label className="font-bold opacity-75">Status da Rede</label>
            <select
              value={networkStatus}
              onChange={(e) =>
                setNetworkStatus(
                  e.target.value as LtParallelismRecord['networkStatus'],
                )
              }
              className={`mt-1 ${inputCls}`}
            >
              <option value="EXISTENTE">Existente</option>
              <option value="PROJETADA">Nova / Proposta</option>
            </select>
          </div>
        </div>

        {/* Vínculo dos Postes e LT */}
        <div className="rounded-xl border border-sky-500/40 bg-slate-950/50 p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-black text-sky-300 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" />
              Vínculo dos Postes & Pontos da LT
            </span>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-900 border border-slate-700">
              {startPole?.code ?? '-'} → {endPole?.code ?? '-'} | Poste:{' '}
              {fmtBr(poleNominalHeightM, 1)} m
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div>
              <label className="font-bold opacity-75">Poste Inicial</label>
              <select
                value={startPolePointId}
                onChange={(e) =>
                  handlePoleLinkChange(e.target.value, endPolePointId)
                }
                className={`mt-1 ${inputCls}`}
              >
                <option value="">— Selecione —</option>
                {points.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.code}
                    {pt.poleHeightM ? ` — ${pt.poleHeightM} m` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold opacity-75">Poste Final</label>
              <select
                value={endPolePointId}
                onChange={(e) =>
                  handlePoleLinkChange(startPolePointId, e.target.value)
                }
                className={`mt-1 ${inputCls}`}
              >
                <option value="">— Selecione —</option>
                {points.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.code}
                    {pt.poleHeightM ? ` — ${pt.poleHeightM} m` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold opacity-75">
                Altura Nominal Poste (m)
              </label>
              <input
                type="number"
                step="0.5"
                value={poleNominalHeightM}
                onChange={(e) =>
                  setPoleNominalHeightM(Number(e.target.value) || 0)
                }
                title="Utilizada para checagem de critério de queda"
                className={`mt-1 font-mono ${inputCls}`}
              />
            </div>
          </div>

          {points.length > 0 && (
            <div className="space-y-1">
              <span className="font-bold opacity-75 block">
                Pontos da LT vinculados ({ltPointIds.length}):
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto p-1">
                {points.map((pt) => {
                  const selected = ltPointIds.includes(pt.id);
                  return (
                    <button
                      key={`ltp-pt-${pt.id}`}
                      type="button"
                      onClick={() =>
                        setLtPointIds((prev) =>
                          selected
                            ? prev.filter((id) => id !== pt.id)
                            : [...prev, pt.id],
                        )
                      }
                      className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${
                        selected
                          ? 'bg-amber-500 text-slate-950 border-amber-300'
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
        </div>

        {/* 2. Cálculos Automáticos e Parecer */}
        <div
          className={`rounded-xl border p-3 space-y-2 ${
            metrics.isCompliant
              ? 'border-emerald-500/50 bg-emerald-950/30'
              : 'border-rose-500/50 bg-rose-950/30'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-black flex items-center gap-1.5">
              {metrics.isCompliant ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              )}
              Parecer Técnico:{' '}
              <span
                className={
                  metrics.isCompliant ? 'text-emerald-300' : 'text-rose-300'
                }
              >
                {metrics.complianceLabel}
              </span>
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                metrics.isOutsideStrip
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                  : 'bg-rose-500/20 text-rose-300 border-rose-500/50'
              }`}
            >
              {metrics.stripStatusLabel}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-2">
              <div className="opacity-70 text-[10px]">Dh (Eixo da LT)</div>
              <div className="font-mono font-black text-sky-300 text-sm">
                {fmtBr(metrics.dhAxisM)} m
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-2">
              <div className="opacity-70 text-[10px]">Cabo Lateral Próx.</div>
              <div className="font-mono font-black text-amber-300 text-sm">
                {metrics.nearestLateralCableDistM !== null
                  ? `${fmtBr(metrics.nearestLateralCableDistM)} m`
                  : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-2">
              <div className="opacity-70 text-[10px]">Folga à Faixa</div>
              <div
                className={`font-mono font-black text-sm ${
                  metrics.isOutsideStrip ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {fmtBr(metrics.distToStripLimitM)} m
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/60 border border-slate-800 p-2">
              <div className="opacity-70 text-[10px]">
                Critério de Queda ({fmtBr(poleNominalHeightM, 1)} m)
              </div>
              <div
                className={`font-mono font-black text-sm ${
                  metrics.poleFallCompliant
                    ? 'text-emerald-300'
                    : 'text-amber-300'
                }`}
              >
                {metrics.poleFallCompliant ? 'OK' : 'ATENÇÃO'} (
                {fmtBr(metrics.poleFallMarginM)} m)
              </div>
            </div>
          </div>
        </div>

        {/* 3. Seção Transversal (Perfil Lateral em SVG) */}
        <div className="rounded-xl border border-slate-700/70 bg-slate-950/75 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] mb-1">
            <span className="font-black text-slate-200">
              Seção Transversal — Perfil Lateral (Faixa {fmtBr(stripWidthM, 1)}{' '}
              m • Semi-faixa {fmtBr(metrics.halfStripM, 1)} m)
            </span>
            <span className="text-amber-300 font-bold">
              Dmin: {fmtBr(minRequiredDistM)} m | Dh: {fmtBr(metrics.dhAxisM)} m
            </span>
          </div>

          <svg viewBox="0 0 680 250" className="w-full h-60 sm:h-64">
            {(() => {
              const groundY = 176;
              const topPlotY = 24;
              const xPoste = 104;
              const xAxis = 548;
              const half = Math.max(1, metrics.halfStripM);
              const dh = Math.max(1, metrics.dhAxisM);
              const totalSpanVisual = Math.max(dh, half + 6);
              const scale = (xAxis - xPoste) / totalSpanVisual;
              const xStripLeft = Math.max(
                44,
                Math.min(xAxis - 40, xAxis - half * scale),
              );
              const xStripRight = Math.min(
                660,
                xAxis + Math.min(92, half * scale * 0.6),
              );
              const poleTopY =
                groundY -
                Math.max(58, Math.min(96, (poleNominalHeightM / 14) * 88));
              const towerTopY = 38;
              const cableOffsetPx = Math.min(
                46,
                Math.max(22, (xAxis - xStripLeft) * 0.42),
              );
              const statusTxt =
                networkStatus === 'EXISTENTE' ? 'Existente' : 'Novo';
              const netLabel =
                networkType === 'MT_BT' ? 'MT + BT' : networkType;
              const stripStroke = metrics.isOutsideStrip
                ? '#F59E0B'
                : '#EF4444';
              const stripFill = metrics.isOutsideStrip
                ? 'rgba(245, 158, 11, 0.14)'
                : 'rgba(239, 68, 68, 0.18)';

              return (
                <g>
                  <defs>
                    <pattern
                      id="ltpStripHatch"
                      width="10"
                      height="10"
                      patternUnits="userSpaceOnUse"
                      patternTransform="rotate(45)"
                    >
                      <line
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="10"
                        stroke={stripStroke}
                        strokeOpacity="0.28"
                        strokeWidth="2"
                      />
                    </pattern>
                  </defs>

                  {/* Faixa de servidão sombreada + hachurada */}
                  <rect
                    x={xStripLeft}
                    y={topPlotY}
                    width={xStripRight - xStripLeft}
                    height={groundY - topPlotY}
                    fill={stripFill}
                  />
                  <rect
                    x={xStripLeft}
                    y={topPlotY}
                    width={xStripRight - xStripLeft}
                    height={groundY - topPlotY}
                    fill="url(#ltpStripHatch)"
                  />

                  {/* Solo */}
                  <line
                    x1={20}
                    y1={groundY}
                    x2={660}
                    y2={groundY}
                    stroke="#64748B"
                    strokeWidth={2}
                  />

                  {/* Limite da faixa / Divisa */}
                  <line
                    x1={xStripLeft}
                    y1={topPlotY}
                    x2={xStripLeft}
                    y2={groundY + 26}
                    stroke={stripStroke}
                    strokeWidth={1.8}
                    strokeDasharray="5 4"
                  />
                  <text
                    x={xStripLeft}
                    y={topPlotY - 6}
                    textAnchor="middle"
                    fontSize={8.5}
                    fontWeight="bold"
                    fill={stripStroke}
                  >
                    LIMITE DA FAIXA / DIVISA
                  </text>

                  {/* Torre e cabos LT */}
                  <line
                    x1={xAxis - 20}
                    y1={groundY}
                    x2={xAxis - 7}
                    y2={towerTopY}
                    stroke="#CBD5E1"
                    strokeWidth={2}
                  />
                  <line
                    x1={xAxis + 20}
                    y1={groundY}
                    x2={xAxis + 7}
                    y2={towerTopY}
                    stroke="#CBD5E1"
                    strokeWidth={2}
                  />
                  <line
                    x1={xAxis - 15}
                    y1={groundY - 36}
                    x2={xAxis + 15}
                    y2={groundY - 36}
                    stroke="#94A3B8"
                    strokeWidth={1.4}
                  />
                  <line
                    x1={xAxis - 11}
                    y1={groundY - 72}
                    x2={xAxis + 11}
                    y2={groundY - 72}
                    stroke="#94A3B8"
                    strokeWidth={1.4}
                  />
                  <line
                    x1={xAxis - 34}
                    y1={towerTopY + 18}
                    x2={xAxis + 34}
                    y2={towerTopY + 18}
                    stroke="#CBD5E1"
                    strokeWidth={1.8}
                  />
                  <line
                    x1={xAxis - 28}
                    y1={towerTopY + 38}
                    x2={xAxis + 28}
                    y2={towerTopY + 38}
                    stroke="#CBD5E1"
                    strokeWidth={1.8}
                  />
                  <circle
                    cx={xAxis - cableOffsetPx}
                    cy={towerTopY + 38}
                    r={4.5}
                    fill="#F59E0B"
                  />
                  <circle
                    cx={xAxis + cableOffsetPx}
                    cy={towerTopY + 38}
                    r={4.5}
                    fill="#F59E0B"
                  />
                  <circle cx={xAxis} cy={towerTopY + 18} r={4.5} fill="#F59E0B" />
                  <text
                    x={xAxis}
                    y={towerTopY - 6}
                    textAnchor="middle"
                    fontSize={9}
                    fontWeight="bold"
                    fill="#FDE047"
                  >
                    EIXO LT ({ltVoltageKv} kV)
                  </text>
                  <text
                    x={xAxis - cableOffsetPx}
                    y={towerTopY + 53}
                    textAnchor="middle"
                    fontSize={7.2}
                    fill="#FCD34D"
                  >
                    Cabo Lat. 1
                  </text>
                  <text
                    x={xAxis + cableOffsetPx}
                    y={towerTopY + 53}
                    textAnchor="middle"
                    fontSize={7.2}
                    fill="#FCD34D"
                  >
                    Cabo Lat. 2
                  </text>

                  {/* Poste da rede MT/BT à esquerda */}
                  <line
                    x1={xPoste}
                    y1={groundY}
                    x2={xPoste}
                    y2={poleTopY}
                    stroke="#E2E8F0"
                    strokeWidth={4.5}
                  />
                  <line
                    x1={xPoste - 15}
                    y1={poleTopY + 5}
                    x2={xPoste + 15}
                    y2={poleTopY + 5}
                    stroke="#CBD5E1"
                    strokeWidth={2.5}
                  />
                  <circle cx={xPoste - 10} cy={poleTopY + 5} r={3} fill="#38BDF8" />
                  <circle cx={xPoste} cy={poleTopY + 5} r={3} fill="#38BDF8" />
                  <circle cx={xPoste + 10} cy={poleTopY + 5} r={3} fill="#38BDF8" />
                  <text
                    x={xPoste}
                    y={poleTopY - 12}
                    textAnchor="middle"
                    fontSize={9}
                    fontWeight="bold"
                    fill="#7DD3FC"
                  >
                    {startPole?.code ?? 'PT-001'} ({netLabel})
                  </text>
                  <text
                    x={xPoste}
                    y={poleTopY - 2}
                    textAnchor="middle"
                    fontSize={7.5}
                    fill="#CBD5E1"
                  >
                    {statusTxt} — {fmtBr(poleNominalHeightM, 1)} m
                  </text>
                  <text
                    x={xPoste}
                    y={groundY + 13}
                    textAnchor="middle"
                    fontSize={7.8}
                    fontWeight="bold"
                    fill="#E2E8F0"
                  >
                    E0 (0,00 m)
                  </text>
                  <text
                    x={xAxis}
                    y={groundY + 13}
                    textAnchor="middle"
                    fontSize={7.8}
                    fontWeight="bold"
                    fill="#FDE047"
                  >
                    Eixo LT
                  </text>

                  {/* Cotas horizontais escalonadas (zero sobreposição) */}
                  <line
                    x1={xPoste}
                    y1={groundY + 26}
                    x2={xStripLeft}
                    y2={groundY + 26}
                    stroke={metrics.isOutsideStrip ? '#22C55E' : '#EF4444'}
                    strokeWidth={1.6}
                  />
                  <line
                    x1={xPoste}
                    y1={groundY + 21}
                    x2={xPoste}
                    y2={groundY + 31}
                    stroke={metrics.isOutsideStrip ? '#22C55E' : '#EF4444'}
                    strokeWidth={1.6}
                  />
                  <text
                    x={(xPoste + xStripLeft) / 2}
                    y={groundY + 22}
                    textAnchor="middle"
                    fontSize={8}
                    fontWeight="bold"
                    fill={metrics.isOutsideStrip ? '#4ADE80' : '#FCA5A5'}
                  >
                    {metrics.isOutsideStrip
                      ? `Folga: ${fmtBr(metrics.distToStripLimitM)} m`
                      : `INVADE: ${fmtBr(Math.abs(metrics.distToStripLimitM))} m`}
                  </text>

                  <line
                    x1={xStripLeft}
                    y1={groundY + 26}
                    x2={xAxis}
                    y2={groundY + 26}
                    stroke="#F59E0B"
                    strokeWidth={1.6}
                  />
                  <line
                    x1={xAxis}
                    y1={groundY + 21}
                    x2={xAxis}
                    y2={groundY + 31}
                    stroke="#F59E0B"
                    strokeWidth={1.6}
                  />
                  <text
                    x={(xStripLeft + xAxis) / 2}
                    y={groundY + 22}
                    textAnchor="middle"
                    fontSize={8}
                    fontWeight="bold"
                    fill="#FCD34D"
                  >
                    Semi-faixa: {fmtBr(metrics.halfStripM)} m
                  </text>

                  {/* Cota acumulada total Dh */}
                  <line
                    x1={xPoste}
                    y1={groundY + 48}
                    x2={xAxis}
                    y2={groundY + 48}
                    stroke="#E2E8F0"
                    strokeWidth={1.9}
                  />
                  <line
                    x1={xPoste}
                    y1={groundY + 43}
                    x2={xPoste}
                    y2={groundY + 53}
                    stroke="#E2E8F0"
                    strokeWidth={1.9}
                  />
                  <line
                    x1={xAxis}
                    y1={groundY + 43}
                    x2={xAxis}
                    y2={groundY + 53}
                    stroke="#E2E8F0"
                    strokeWidth={1.9}
                  />
                  <text
                    x={(xPoste + xAxis) / 2}
                    y={groundY + 44}
                    textAnchor="middle"
                    fontSize={9}
                    fontWeight="bold"
                    fill="#F8FAFC"
                  >
                    Dh = {fmtBr(metrics.dhAxisM)} m (Afastamento ao Eixo LT)
                  </text>
                </g>
              );
            })()}
          </svg>
        </div>

        {/* 4. Coleta Estação Total (PRORDR) ou Manual (Escritório) */}
        <div className="rounded-xl border border-amber-500/40 bg-slate-950/50 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-black text-xs text-amber-300">
                Medições da Seção ({metrics.orderedPoints.length} ponto
                {metrics.orderedPoints.length === 1 ? '' : 's'})
              </h4>
              <p className="text-[10px] opacity-75">
                Estação (E0) no Poste/Eixo da Rede • Ré negativa • Vantes (+)
                com Dist. (m) editável direto na linha.
              </p>
            </div>
            <div className="flex gap-1 text-[10px]">
              <button
                type="button"
                onClick={() => setInputMode('TOTAL_STATION_PRORDR')}
                className={`px-2.5 py-1 rounded font-bold border ${
                  inputMode === 'TOTAL_STATION_PRORDR'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                    : 'border-slate-700'
                }`}
              >
                Estação Total (PRORDR)
              </button>
              <button
                type="button"
                onClick={() => setInputMode('MANUAL')}
                className={`px-2.5 py-1 rounded font-bold border ${
                  inputMode === 'MANUAL'
                    ? 'bg-amber-500 text-slate-950 border-amber-300'
                    : 'border-slate-700'
                }`}
              >
                Manual (Escritório)
              </button>
            </div>
          </div>

          {inputMode === 'TOTAL_STATION_PRORDR' ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs items-end">
                <div>
                  <label className="text-[10px] font-bold opacity-75">
                    Estação (E0)
                  </label>
                  <input
                    type="text"
                    value={stationCode}
                    onChange={(e) => setStationCode(e.target.value)}
                    className={`mt-0.5 font-mono ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold opacity-75">
                    Cota Estação (m)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={stationElevationM}
                    onChange={(e) =>
                      setStationElevationM(Number(e.target.value) || 0)
                    }
                    className={`mt-0.5 font-mono ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold opacity-75">
                    HI Padrão (m)
                  </label>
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
                  onClick={handleLoadDefaultPrordr}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-600 text-[11px] font-bold flex items-center justify-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Fluxo Padrão
                </button>
              </div>

              <div className="space-y-2">
                {prordrRows.map((row) => {
                  const calc = computeLtParallelismPrordrRow(
                    row,
                    stationElevationM,
                  );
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
                          {row.sightKind === 'RE'
                            ? 'RÉ (Dist. Negativa)'
                            : 'VANTE (+)'}
                        </span>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10px]">
                          <span className="whitespace-nowrap">
                            Dist:{' '}
                            <b className="text-amber-300">
                              {calc.signedDistFromStationM.toFixed(2)}m
                            </b>
                          </span>
                          <span className="whitespace-nowrap">
                            ΔZ: <b>{calc.deltaZM.toFixed(3)}m</b>
                          </span>
                          <span className="whitespace-nowrap">
                            Z:{' '}
                            <b className="text-emerald-400">
                              {calc.elevationM.toFixed(2)}m
                            </b>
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
                          <label className="block truncate leading-tight opacity-70">
                            Estação
                          </label>
                          <input
                            type="text"
                            value={row.stationCode}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                stationCode: e.target.value,
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">
                            HI (m)
                          </label>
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
                          <label className="block truncate leading-tight opacity-70">
                            Visado (Referência)
                          </label>
                          <input
                            type="text"
                            value={row.targetCode}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                targetCode: e.target.value,
                              })
                            }
                            className={`mt-0.5 ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">
                            Tipo
                          </label>
                          <select
                            value={row.sightKind}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                sightKind: e.target.value as 'RE' | 'VANTE',
                                hzDms:
                                  e.target.value === 'RE'
                                    ? "00°00'"
                                    : row.hzDms,
                              })
                            }
                            className={`mt-0.5 ${inputCls}`}
                          >
                            <option value="RE">Ré</option>
                            <option value="VANTE">Vante</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                        <div className="min-w-0">
                          <label className="block truncate leading-tight font-bold text-amber-300">
                            Dist. (m)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            value={calc.signedDistFromStationM}
                            onChange={(e) => {
                              const patch =
                                deriveLtParallelismStadiaPatchFromDist(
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
                          <label className="block truncate leading-tight opacity-70">
                            Hz (DM)
                          </label>
                          <input
                            type="text"
                            value={row.hzDms}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                hzDms: maskAngleDmInput(
                                  e.target.value,
                                  row.hzDms,
                                ),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">
                            Z (DM)
                          </label>
                          <input
                            type="text"
                            value={row.zenithDms}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                zenithDms: maskAngleDmInput(
                                  e.target.value,
                                  row.zenithDms,
                                ),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">
                            FS (m)
                          </label>
                          <input
                            type="number"
                            step="0.001"
                            value={row.fsM}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                fsM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">
                            FM (m)
                          </label>
                          <input
                            type="number"
                            step="0.001"
                            value={row.fmM}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                fmM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">
                            FI (m)
                          </label>
                          <input
                            type="number"
                            step="0.001"
                            value={row.fiM}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                fiM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleAddManualPoint}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-300 font-bold text-[11px] flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  + Adicionar Ponto / Referência
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setManualPoints(
                      createDefaultLtParallelismPoints({
                        baseElevM: defaultElev,
                        stripWidthM,
                      }),
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-600 font-bold text-[11px] flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Restaurar Padrão
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                {manualPoints.map((pt) => {
                  const cls = classifyLtParallelismPointStrip(
                    pt,
                    metrics.dhAxisM,
                    metrics.halfStripM,
                  );
                  return (
                    <div
                      key={pt.id}
                      className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[11px] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <input
                          type="text"
                          value={pt.label}
                          onChange={(e) =>
                            handleUpdateManualPoint(pt.id, {
                              label: e.target.value,
                            })
                          }
                          className={`font-bold text-amber-300 ${inputCls}`}
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteManualPoint(pt.id)}
                          className="p-1 rounded border border-rose-500/40 text-rose-400 shrink-0"
                          title="Excluir ponto"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div>
                          <label className="text-[9px] opacity-70">
                            Dist. Horiz. (m)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            value={pt.distFromOriginM}
                            onChange={(e) =>
                              handleUpdateManualPoint(pt.id, {
                                distFromOriginM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div>
                          <label className="text-[9px] opacity-70">
                            Cota Z (m)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            value={pt.elevationM}
                            onChange={(e) =>
                              handleUpdateManualPoint(pt.id, {
                                elevationM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-[9px] opacity-70">Papel</label>
                        <select
                          value={pt.role}
                          onChange={(e) =>
                            handleUpdateManualPoint(pt.id, {
                              role: e.target.value as LtParallelismPointRole,
                            })
                          }
                          className={`mt-0.5 ${inputCls}`}
                        >
                          {Object.entries(LT_PARALLELISM_ROLE_LABELS).map(
                            ([k, lbl]) => (
                              <option key={k} value={k}>
                                {lbl}
                              </option>
                            ),
                          )}
                        </select>
                      </div>
                      <div
                        className={`px-2 py-0.5 rounded text-[9.5px] font-black text-center ${
                          cls.insideStrip
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        Faixa: {cls.distToAxisM.toFixed(2)} m • {cls.statusText}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div>
          <label className="font-bold text-xs opacity-75">
            Notas Técnicas / Observações de Campo
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex: Paralelismo verificado junto à cerca lateral da faixa..."
            className={`mt-1 ${inputCls}`}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5"
          >
            {editingId ? (
              <Save className="w-4 h-4" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            {editingId ? 'Atualizar Paralelismo LT' : 'Salvar Paralelismo LT'}
          </button>
        </div>
      </form>

      {/* Registros salvos */}
      {records.length > 0 && (
        <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg}`}>
          <h4 className="font-black text-xs uppercase tracking-wider opacity-80">
            Paralelismos Registrados ({records.length})
          </h4>
          <div className="space-y-2">
            {records.map((rec) => {
              const effPts =
                rec.inputMode === 'TOTAL_STATION_PRORDR' && rec.prordrRows?.length
                  ? buildLtParallelismPointsFromPrordr(
                      rec.prordrRows,
                      rec.stationElevationM ?? defaultElev,
                    )
                  : rec.points;
              const recM = computeLtParallelismMetrics({
                points: effPts,
                stripWidthM: rec.stripWidthM,
                minRequiredDistM: rec.minRequiredDistM,
                poleNominalHeightM: rec.poleNominalHeightM,
              });
              return (
                <div
                  key={rec.id}
                  className="rounded-xl border border-slate-700/60 bg-slate-950/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-black flex flex-wrap items-center gap-2">
                      <span>
                        {rec.ltName} ({rec.ltVoltageKv} kV)
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                          recM.isCompliant
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {recM.complianceLabel} • {recM.stripStatusLabel}
                      </span>
                    </div>
                    <div className="text-[11px] opacity-75 font-mono">
                      Faixa: {fmtBr(rec.stripWidthM, 1)} m | Dh:{' '}
                      {fmtBr(recM.dhAxisM)} m | Dmin:{' '}
                      {fmtBr(rec.minRequiredDistM)} m | L:{' '}
                      {fmtBr(rec.parallelLengthM, 1)} m
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleLoadRecord(rec)}
                      className="px-2.5 py-1 rounded-lg border border-amber-500/50 text-amber-300 font-bold text-[11px]"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      disabled={busyPdfId === rec.id}
                      onClick={() => handleExportPdf(rec)}
                      className="px-2.5 py-1 rounded-lg bg-sky-500 text-slate-950 font-black text-[11px] flex items-center gap-1 disabled:opacity-60"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      {busyPdfId === rec.id
                        ? 'Gerando...'
                        : 'Exportar PDF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRecord(rec.id)}
                      className="p-1.5 rounded-lg border border-rose-500/40 text-rose-400"
                      title="Excluir"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
