import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardList,
  FileDown,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  Project,
  PrordrFieldbook,
  PrordrSightKind,
  PrordrTacheometricRow,
  SurveyPoint,
} from '../types/models';
import {
  buildPrordrTopographicProfile,
  computePrordrAlignedExtentM,
  computePrordrProfilePlotLayout,
  formatDegToDm,
  generatePrordrFieldbookFromPoints,
  maskAngleDmInput,
  normalizePrordrRowAnglesToDm,
  parseDmToDeg,
  propagatePrordrElevationsChain,
  recomputePrordrRowFromManualEdit,
} from '../lib/prordrTacheometry';
import {
  generatePrordrA3PdfBlob,
  generatePrordrCsvString,
} from '../lib/exporters/prordrExporter';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
  exportTextFileNativeOrWeb,
} from '../lib/exporters/exportFileHelper';
import type { ExportBundle } from '../lib/exporters/types';

interface PrordrFieldbookPanelProps {
  project: Project;
  points: SurveyPoint[];
  bundle: ExportBundle;
  sunlightMode: boolean;
  initialRows?: PrordrTacheometricRow[];
  initialFieldbooks?: PrordrFieldbook[];
  onSaveRows?: (rows: PrordrTacheometricRow[], fieldbooks?: PrordrFieldbook[]) => Promise<void>;
}

interface PrordrRowItemProps {
  row: PrordrTacheometricRow;
  diffM?: number;
  inputCls: string;
  onUpdateRow: (
    id: string,
    patch: Partial<PrordrTacheometricRow>,
    recalculate?: boolean,
    preserveDisplayStrings?: boolean,
  ) => void;
  onDeleteRow: (id: string) => void;
}

const PrordrRowItem = memo<PrordrRowItemProps>(({
  row: r,
  diffM,
  inputCls,
  onUpdateRow,
  onDeleteRow,
}) => (
  <tr
    className={`border-t border-slate-800 ${
      r.sightKind === 'RE'
        ? 'bg-amber-500/10'
        : r.sightKind === 'VANTE_ESTACAO'
          ? 'bg-sky-500/10'
          : ''
    }`}
  >
    <td className="p-1.5">
      <input
        type="text"
        value={r.stationCode}
        onChange={(e) =>
          onUpdateRow(r.id, { stationCode: e.target.value }, false)
        }
        className={`w-16 font-bold ${inputCls}`}
      />
    </td>
    <td className="p-1.5">
      <input
        type="number"
        step="0.01"
        value={r.instrumentHeightM}
        onChange={(e) =>
          onUpdateRow(r.id, { instrumentHeightM: Number(e.target.value) })
        }
        className={`w-14 ${inputCls}`}
      />
    </td>
    <td className="p-1.5">
      <input
        type="text"
        value={r.targetCode}
        onChange={(e) =>
          onUpdateRow(r.id, { targetCode: e.target.value }, false)
        }
        className={`w-16 font-bold ${inputCls}`}
      />
    </td>
    <td className="p-1.5">
      <select
        value={r.sightKind}
        onChange={(e) =>
          onUpdateRow(
            r.id,
            { sightKind: e.target.value as PrordrSightKind },
            false,
          )
        }
        className={inputCls}
      >
        <option value="RE">RÉ (00°)</option>
        <option value="VANTE_ESTACAO">VANTE EST.</option>
        <option value="VANTE_IRRADIACAO">VANTE IRR.</option>
      </select>
    </td>
    <td className="p-1.5">
      <input
        type="text"
        inputMode="numeric"
        placeholder="00°00'"
        value={r.hzDms}
        onChange={(e) => {
          const masked = maskAngleDmInput(e.target.value, r.hzDms);
          const parsed = parseDmToDeg(masked);
          if (parsed !== null) {
            onUpdateRow(r.id, { hzDeg: parsed, hzDms: masked }, true, true);
          } else {
            onUpdateRow(r.id, { hzDms: masked }, false);
          }
        }}
        onBlur={() => {
          const parsed = parseDmToDeg(r.hzDms);
          const finalDeg = parsed !== null ? parsed : r.hzDeg;
          onUpdateRow(
            r.id,
            { hzDeg: finalDeg, hzDms: formatDegToDm(finalDeg) },
            true,
          );
        }}
        className={`w-20 ${inputCls}`}
      />
    </td>
    <td className="p-1.5">
      <input
        type="text"
        inputMode="numeric"
        placeholder="90°00'"
        value={r.zenithDms}
        onChange={(e) => {
          const masked = maskAngleDmInput(e.target.value, r.zenithDms);
          const parsed = parseDmToDeg(masked);
          if (parsed !== null) {
            onUpdateRow(
              r.id,
              { zenithDeg: parsed, zenithDms: masked },
              true,
              true,
            );
          } else {
            onUpdateRow(r.id, { zenithDms: masked }, false);
          }
        }}
        onBlur={() => {
          const parsed = parseDmToDeg(r.zenithDms);
          const finalDeg = parsed !== null ? parsed : r.zenithDeg;
          onUpdateRow(
            r.id,
            { zenithDeg: finalDeg, zenithDms: formatDegToDm(finalDeg) },
            true,
          );
        }}
        className={`w-20 ${inputCls}`}
      />
    </td>
    <td className="p-1.5">
      <input
        type="number"
        step="0.001"
        value={r.fmM}
        onChange={(e) => onUpdateRow(r.id, { fmM: Number(e.target.value) })}
        className={`w-20 ${inputCls}`}
        title="Ponto médio / altura do prisma (FM)"
      />
    </td>
    <td className="p-1.5">
      <input
        type="number"
        step="0.01"
        value={r.horizontalDistM}
        onChange={(e) => {
          const val = Math.max(0, Number(e.target.value) || 0);
          onUpdateRow(r.id, {
            horizontalDistM: val,
            fsM: r.fmM,
            fiM: r.fmM,
          });
        }}
        className={`w-20 font-bold text-sky-300 ${inputCls}`}
        title="Distância Horizontal (DH) editável diretamente"
      />
    </td>
    <td className="p-1.5 text-right font-mono font-bold text-amber-300">
      {`${r.deltaZM >= 0 ? '+' : ''}${r.deltaZM.toFixed(3)}`}
    </td>
    <td className="p-1.5 text-right font-mono font-bold text-emerald-300">
      {r.targetElevationM.toFixed(3)}
    </td>
    <td className="p-1.5 text-right font-mono text-[10px]">
      {typeof diffM === 'number' && Number.isFinite(diffM) ? (
        <span
          className={
            Math.abs(diffM) > 0.1 ? 'text-amber-300 font-bold' : 'text-emerald-400'
          }
          title="Diferença entre cota ajustada e cota de referência/GPS"
        >
          {`${diffM >= 0 ? '+' : ''}${diffM.toFixed(3)}`}
        </span>
      ) : (
        <span className="opacity-40">—</span>
      )}
    </td>
    <td className="p-1.5">
      <input
        type="text"
        value={r.notes}
        onChange={(e) => onUpdateRow(r.id, { notes: e.target.value }, false)}
        className={`w-48 ${inputCls}`}
      />
    </td>
    <td className="p-1.5">
      <button
        type="button"
        onClick={() => onDeleteRow(r.id)}
        className="p-1 text-rose-400 hover:text-rose-300"
        title="Remover linha"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </td>
  </tr>
));

export const PrordrFieldbookPanel: React.FC<PrordrFieldbookPanelProps> = memo(({
  project,
  points,
  bundle,
  sunlightMode,
  initialRows,
  initialFieldbooks,
  onSaveRows,
}) => {
  const [defaultHiM, setDefaultHiM] = useState<number>(1.5);
  const [curveThresholdDeg, setCurveThresholdDeg] = useState<number>(3);
  const [fieldbooks, setFieldbooks] = useState<PrordrFieldbook[]>(() => {
    if (initialFieldbooks && initialFieldbooks.length > 0) {
      return initialFieldbooks.map((fb) => ({
        ...fb,
        rows: (fb.rows ?? []).map(normalizePrordrRowAnglesToDm),
      }));
    }
    const seedRows =
      initialRows && initialRows.length > 0
        ? initialRows.map(normalizePrordrRowAnglesToDm)
        : generatePrordrFieldbookFromPoints(points, {
            instrumentHeightM: 1.5,
            stationChangeThresholdDeg: 3,
          });
    const now = new Date().toISOString();
    return [
      {
        id: 'prordr-fb-1',
        name: 'Caderneta PRORDR 01',
        initialStationElevationM:
          seedRows.length > 0 ? seedRows[0].stationElevationM : (points[0]?.elevation ?? 850),
        propagateElevations: true,
        rows: seedRows,
        createdAt: now,
        updatedAt: now,
      },
    ];
  });
  const [activeFieldbookId, setActiveFieldbookId] = useState<string>(
    () => (initialFieldbooks && initialFieldbooks[0]?.id) || 'prordr-fb-1',
  );
  const activeFieldbook = useMemo(
    () => fieldbooks.find((fb) => fb.id === activeFieldbookId) ?? fieldbooks[0],
    [fieldbooks, activeFieldbookId],
  );
  const [propagateElevations, setPropagateElevations] = useState<boolean>(
    () => activeFieldbook?.propagateElevations ?? true,
  );
  const [rows, setRows] = useState<PrordrTacheometricRow[]>(
    () => activeFieldbook?.rows ?? [],
  );
  const [initialStationElevationM, setInitialStationElevationM] = useState<number>(
    () =>
      activeFieldbook?.initialStationElevationM ??
      (activeFieldbook?.rows?.[0]?.stationElevationM ?? points[0]?.elevation ?? 850),
  );
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [busyExport, setBusyExport] = useState<boolean>(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstMountRef = useRef<boolean>(true);
  const onSaveRowsRef = useRef(onSaveRows);
  onSaveRowsRef.current = onSaveRows;

  const referencePointElevations = useMemo(() => {
    const map: Record<string, number> = {};
    points.forEach((pt) => {
      if (pt.code && Number.isFinite(pt.elevation)) {
        map[pt.code.trim().toUpperCase()] = pt.elevation;
      }
    });
    return map;
  }, [points]);

  const propagatedResult = useMemo(
    () =>
      propagatePrordrElevationsChain(rows, {
        enabled: propagateElevations,
        initialStationElevationM,
        referencePointElevations,
      }),
    [rows, propagateElevations, initialStationElevationM, referencePointElevations],
  );
  const displayRows = propagatedResult.rows;
  const profileNodes = useMemo(
    () => buildPrordrTopographicProfile(displayRows),
    [displayRows],
  );

  const buildUpdatedFieldbooks = useCallback(
    (nextRows: PrordrTacheometricRow[]) =>
      fieldbooks.map((fb) =>
        fb.id === activeFieldbook?.id
          ? {
              ...fb,
              rows: nextRows,
              initialStationElevationM,
              propagateElevations,
              updatedAt: new Date().toISOString(),
            }
          : fb,
      ),
    [fieldbooks, activeFieldbook?.id, initialStationElevationM, propagateElevations],
  );

  // Debounce de 1000ms para salvar alterações da caderneta sem travar a digitação no Android
  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }
    if (!onSaveRowsRef.current) return;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = setTimeout(() => {
      const normalized = displayRows.map(normalizePrordrRowAnglesToDm);
      const nextBooks = buildUpdatedFieldbooks(normalized);
      setFieldbooks(nextBooks);
      void onSaveRowsRef.current?.(normalized, nextBooks);
    }, 1000);
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [displayRows, buildUpdatedFieldbooks]);

  const summary = useMemo(() => {
    const stations = new Set(displayRows.map((r) => r.stationCode)).size;
    const stationChanges = displayRows.filter((r) => r.sightKind === 'RE').length;
    const totalDh = computePrordrAlignedExtentM(displayRows);
    return { stations, stationChanges, totalDh };
  }, [displayRows]);

  const handleSelectFieldbook = (id: string) => {
    if (id === activeFieldbook?.id) return;
    const normalized = displayRows.map(normalizePrordrRowAnglesToDm);
    const updatedBooks = buildUpdatedFieldbooks(normalized);
    setFieldbooks(updatedBooks);
    const target = updatedBooks.find((fb) => fb.id === id);
    if (!target) return;
    setActiveFieldbookId(target.id);
    setRows(target.rows ?? []);
    setInitialStationElevationM(
      target.initialStationElevationM ?? target.rows?.[0]?.stationElevationM ?? points[0]?.elevation ?? 850,
    );
    setPropagateElevations(target.propagateElevations ?? true);
    setStatusMsg(`Caderneta "${target.name}" aberta.`);
  };

  const handleCreateFieldbook = () => {
    const normalized = displayRows.map(normalizePrordrRowAnglesToDm);
    const updatedBooks = buildUpdatedFieldbooks(normalized);
    const idx = updatedBooks.length + 1;
    const now = new Date().toISOString();
    const newFb: PrordrFieldbook = {
      id: `prordr-fb-${Date.now()}-${idx}`,
      name: `Caderneta PRORDR ${String(idx).padStart(2, '0')}`,
      initialStationElevationM: points[0]?.elevation ?? 850,
      propagateElevations: true,
      rows: [],
      createdAt: now,
      updatedAt: now,
    };
    const nextBooks = [...updatedBooks, newFb];
    setFieldbooks(nextBooks);
    setActiveFieldbookId(newFb.id);
    setRows([]);
    setInitialStationElevationM(newFb.initialStationElevationM ?? 850);
    setPropagateElevations(true);
    void onSaveRowsRef.current?.([], nextBooks);
    setStatusMsg(`Nova caderneta "${newFb.name}" criada.`);
  };

  const handleRenameActiveFieldbook = (name: string) => {
    setFieldbooks((prev) =>
      prev.map((fb) =>
        fb.id === activeFieldbook?.id
          ? { ...fb, name, updatedAt: new Date().toISOString() }
          : fb,
      ),
    );
  };

  const handleDeleteActiveFieldbook = () => {
    if (fieldbooks.length <= 1 || !activeFieldbook) return;
    const nextBooks = fieldbooks.filter((fb) => fb.id !== activeFieldbook.id);
    const fallback = nextBooks[0];
    setFieldbooks(nextBooks);
    setActiveFieldbookId(fallback.id);
    setRows(fallback.rows ?? []);
    setInitialStationElevationM(
      fallback.initialStationElevationM ?? fallback.rows?.[0]?.stationElevationM ?? points[0]?.elevation ?? 850,
    );
    setPropagateElevations(fallback.propagateElevations ?? true);
    void onSaveRowsRef.current?.(fallback.rows ?? [], nextBooks);
    setStatusMsg(`Caderneta excluída. Ativa: "${fallback.name}".`);
  };

  const handleGenerateAuto = () => {
    const generated = generatePrordrFieldbookFromPoints(points, {
      instrumentHeightM: defaultHiM,
      stationChangeThresholdDeg: curveThresholdDeg,
    });
    setRows(generated);
    if (generated.length > 0 && Number.isFinite(generated[0].stationElevationM)) {
      setInitialStationElevationM(generated[0].stationElevationM);
    }
    setStatusMsg(
      generated.length > 0
        ? `Caderneta PRORDR gerada (${generated.length} visadas, regra de curva > ${curveThresholdDeg}°).`
        : 'Cadastre ao menos 2 pontos para calcular a caderneta automática.',
    );
  };

  const handleAddManualRow = () => {
    const last = rows[rows.length - 1];
    const baseStation = last?.stationCode || points[0]?.code || 'EST-01';
    const baseE = last?.stationEasting ?? points[0]?.easting ?? 600000;
    const baseN = last?.stationNorthing ?? points[0]?.northing ?? 7790000;
    const baseZ = last?.stationElevationM ?? points[0]?.elevation ?? 850;
    const raw: PrordrTacheometricRow = {
      id: `prordr-man-${Date.now()}`,
      stationCode: baseStation,
      stationEasting: baseE,
      stationNorthing: baseN,
      stationElevationM: baseZ,
      instrumentHeightM: defaultHiM,
      targetCode: `PT-${String(rows.length + 1).padStart(3, '0')}`,
      sightKind: 'VANTE_IRRADIACAO',
      azimuthDeg: 0,
      hzDeg: 0,
      hzDms: "00°00'",
      zenithDeg: 90,
      zenithDms: "90°00'",
      fsM: 1.5,
      fmM: 1.5,
      fiM: 1.5,
      horizontalDistM: 30,
      deltaZM: 0,
      targetEasting: baseE,
      targetNorthing: baseN + 30,
      targetElevationM: baseZ,
      description: 'Visada Manual',
      notes: 'Inserida manualmente',
    };
    setRows((prev) => [...prev, recomputePrordrRowFromManualEdit(raw)]);
  };

  const updateRow = useCallback((
    id: string,
    patch: Partial<PrordrTacheometricRow>,
    recalculate = true,
    preserveDisplayStrings = false,
  ) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const merged = { ...r, ...patch };
        return recalculate
          ? recomputePrordrRowFromManualEdit(merged, { preserveDisplayStrings })
          : merged;
      }),
    );
  }, []);

  const deleteRow = useCallback((id: string) => {
    setRows((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleSave = async () => {
    if (!onSaveRows) return;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const normalizedRows = displayRows.map(normalizePrordrRowAnglesToDm);
    const nextBooks = buildUpdatedFieldbooks(normalizedRows);
    setRows(normalizedRows);
    setFieldbooks(nextBooks);
    await onSaveRows(normalizedRows, nextBooks);
    setStatusMsg(`Caderneta "${activeFieldbook?.name ?? 'PRORDR'}" salva no serviço!`);
  };

  const handleExportA3Pdf = async () => {
    setBusyExport(true);
    try {
      const normalizedRows = displayRows.map(normalizePrordrRowAnglesToDm);
      const blob = generatePrordrA3PdfBlob(bundle, normalizedRows, activeFieldbook?.name);
      const filename = buildServiceExportFilename(
        project.name,
        `PRORDR_A3_${(activeFieldbook?.name || '01').replace(/\s+/g, '_')}`,
        'pdf',
      );
      await exportFileNativeOrWeb({
        filename,
        blob,
        mimeType: 'application/pdf',
        dialogTitle: `Exportar Caderneta PRORDR A3 (${filename})`,
      });
      setStatusMsg(`PDF A3 (${filename}) exportado!`);
    } finally {
      setBusyExport(false);
    }
  };

  const handleExportCsv = async () => {
    setBusyExport(true);
    try {
      const normalizedRows = displayRows.map(normalizePrordrRowAnglesToDm);
      const csv = generatePrordrCsvString(bundle, normalizedRows);
      const filename = buildServiceExportFilename(
        project.name,
        `PRORDR_${(activeFieldbook?.name || '01').replace(/\s+/g, '_')}`,
        'csv',
      );
      await exportTextFileNativeOrWeb(
        csv,
        filename,
        'text/csv;charset=utf-8',
        `Exportar Caderneta PRORDR CSV (${filename})`,
      );
      setStatusMsg(`CSV (${filename}) exportado!`);
    } finally {
      setBusyExport(false);
    }
  };

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900/90 border-slate-800 text-slate-100';
  const inputCls = sunlightMode
    ? 'rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-mono text-slate-900'
    : 'rounded border border-slate-700 bg-slate-950/80 px-1.5 py-1 text-[11px] font-mono text-slate-100';

  return (
    <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/40 pb-2">
        <div>
          <h3 className="text-sm font-black flex items-center gap-1.5 text-amber-400">
            <ClipboardList className="w-4 h-4" />
            Caderneta Taqueométrica PRORDR (A3)
          </h3>
          <p className="text-[11px] opacity-75">
            Cálculo reverso das coordenadas/elevações ou edição manual. Curvas &gt; {curveThresholdDeg}° geram mudança de estação e Ré zerada 00°00&apos;.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <label className="flex items-center gap-1 font-bold">
            <span>HI (m):</span>
            <input
              type="number"
              step="0.01"
              value={defaultHiM}
              onChange={(e) => setDefaultHiM(Number(e.target.value) || 1.5)}
              className={`w-16 ${inputCls}`}
            />
          </label>
          <label className="flex items-center gap-1 font-bold">
            <span>Curva (°):</span>
            <input
              type="number"
              step="0.5"
              min={0.5}
              value={curveThresholdDeg}
              onChange={(e) => setCurveThresholdDeg(Number(e.target.value) || 3)}
              className={`w-14 ${inputCls}`}
            />
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs rounded-xl border border-slate-700/70 bg-slate-950/50 px-3 py-2">
        <span className="font-bold text-amber-300 shrink-0">Cadernetas ({fieldbooks.length}):</span>
        <div className="flex flex-wrap gap-1">
          {fieldbooks.map((fb) => (
            <button
              key={fb.id}
              type="button"
              onClick={() => handleSelectFieldbook(fb.id)}
              className={`px-2 py-1 rounded-lg border text-[10.5px] font-bold ${
                fb.id === activeFieldbook?.id
                  ? 'bg-amber-500 text-slate-950 border-amber-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              {fb.name}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={handleCreateFieldbook}
          className="px-2 py-1 rounded-lg border border-emerald-500/50 bg-emerald-500/15 text-emerald-300 text-[10.5px] font-bold flex items-center gap-1"
        >
          <Plus className="w-3 h-3" />
          Nova Caderneta
        </button>
        {activeFieldbook && (
          <input
            type="text"
            value={activeFieldbook.name}
            onChange={(e) => handleRenameActiveFieldbook(e.target.value)}
            className={`w-40 ${inputCls}`}
            title="Renomear caderneta ativa"
          />
        )}
        {fieldbooks.length > 1 && (
          <button
            type="button"
            onClick={handleDeleteActiveFieldbook}
            className="p-1.5 rounded-lg border border-rose-500/40 text-rose-400"
            title="Excluir caderneta ativa"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={handleGenerateAuto}
          className="px-3 py-1.5 rounded-xl bg-sky-500 text-slate-950 font-black flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Gerar Automático (Reverso)
        </button>
        <button
          type="button"
          onClick={handleAddManualRow}
          className="px-3 py-1.5 rounded-xl border border-cyan-500/60 bg-cyan-500/15 text-cyan-300 font-bold flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          + Linha Manual
        </button>
        {onSaveRows && (
          <button
            type="button"
            onClick={() => void handleSave()}
            className="px-3 py-1.5 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center gap-1.5"
          >
            <Save className="w-3.5 h-3.5" />
            Salvar no Serviço
          </button>
        )}
        <button
          type="button"
          disabled={busyExport}
          onClick={() => void handleExportA3Pdf()}
          className="px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-50"
        >
          <FileDown className="w-3.5 h-3.5" />
          Exportar PDF A3
        </button>
        <button
          type="button"
          disabled={busyExport}
          onClick={() => void handleExportCsv()}
          className="px-3 py-1.5 rounded-xl border border-amber-400/50 text-amber-300 font-bold flex items-center gap-1.5 disabled:opacity-50"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          Exportar CSV
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs rounded-xl border border-emerald-500/35 bg-emerald-950/20 px-3 py-2">
        <label className="flex items-center gap-2 font-black cursor-pointer select-none text-emerald-300">
          <input
            type="checkbox"
            checked={propagateElevations}
            onChange={(e) => setPropagateElevations(e.target.checked)}
            className="accent-emerald-500 w-4 h-4"
          />
          <span>Propagar Cotas pela Estação</span>
        </label>
        <label className="flex items-center gap-1.5 font-bold">
          <span className="opacity-80">Cota Inicial E0 (m):</span>
          <input
            type="number"
            step="0.01"
            value={initialStationElevationM}
            onChange={(e) => setInitialStationElevationM(Number(e.target.value) || 0)}
            className={`w-24 ${inputCls}`}
          />
        </label>
        <span className="text-[10.5px] opacity-75 font-mono">
          ΔZ = |DH| / tan(Z) + HI - FM
        </span>
      </div>

      {statusMsg && (
        <div className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="rounded-xl border border-slate-700/60 bg-slate-950/40 px-3 py-2">
          <div className="text-[10px] opacity-65">ESTAÇÕES OCUPADAS</div>
          <div className="text-base font-black text-sky-400">{summary.stations}</div>
        </div>
        <div className="rounded-xl border border-slate-700/60 bg-slate-950/40 px-3 py-2">
          <div className="text-[10px] opacity-65">MUDANÇAS (&gt;{curveThresholdDeg}°)</div>
          <div className="text-base font-black text-amber-400">{summary.stationChanges}</div>
        </div>
        <div className="rounded-xl border border-slate-700/60 bg-slate-950/40 px-3 py-2">
          <div className="text-[10px] opacity-65">TOTAL VISADAS</div>
          <div className="text-base font-black">{rows.length}</div>
        </div>
        <div className="rounded-xl border border-slate-700/60 bg-slate-950/40 px-3 py-2">
          <div className="text-[10px] opacity-65">EXTENSÃO VANTE (DH)</div>
          <div className="text-base font-black text-emerald-400">
            {summary.totalDh.toFixed(1)} m
          </div>
        </div>
      </div>

      {/* Perfil Topográfico Simples (SVG) — apenas terreno e pontos coletados */}
      <div className="rounded-xl border border-slate-700/70 bg-slate-950/80 p-3 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-black text-sky-300">
            Perfil Topográfico (PRORDR) — Terreno e Pontos Coletados
          </span>
          <span className="font-mono text-[10px] opacity-75">
            {profileNodes.length > 0
              ? `Extensão Acumulada: ${Math.max(...profileNodes.map((n) => n.cumDistM)).toFixed(2)} m`
              : 'Sem pontos'}
          </span>
        </div>

        <svg
          viewBox="0 0 760 278"
          preserveAspectRatio="xMidYMid meet"
          className="w-full h-64 sm:h-72 block"
        >
          {(() => {
            const plotLeft = 74;
            const plotRight = 696;
            const plotTop = 36;
            const plotBottom = 196;
            if (profileNodes.length === 0) {
              return (
                <text x={380} y={139} textAnchor="middle" fontSize={11} fill="#64748B">
                  Adicione ou gere visadas para visualizar o Perfil Topográfico.
                </text>
              );
            }
            const layout = computePrordrProfilePlotLayout(profileNodes, {
              boxLeft: 0,
              boxRight: 760,
              boxTop: 0,
              plotLeft,
              plotRight,
              plotTop,
              plotBottom,
              edgeSafeMargin: 8,
              minGapX: 6,
              bottomLaneStepY: 24,
              topLaneStepY: 12,
              maxBottomLanes: 3,
              maxTopLanes: 2,
              stationTripodClearanceY: 26,
              normalTopOffsetY: 9,
              topMinY: 14,
              measureTopLabelWidth: (n) => `${n.index}. ${n.label}`.length * 5.2 + 6,
              measureBottomLabelWidth: (n) =>
                Math.max(
                  `${n.cumDistM.toFixed(2)}m`.length * 4.8,
                  `${n.elevationM.toFixed(2)}m | Z:${n.zenithDms}`.length * 4.2,
                ) + 6,
            });
            const { minZ, spanZ, items, stationItems } = layout;

            const linePts = items
              .map((it) => `${it.x.toFixed(1)},${it.y.toFixed(1)}`)
              .join(' ');
            const firstX = items[0].x.toFixed(1);
            const lastX = items[items.length - 1].x.toFixed(1);
            const fillPts = `${firstX},${plotBottom} ${linePts} ${lastX},${plotBottom}`;
            const toSvgAnchor = (align: 'left' | 'center' | 'right'): 'start' | 'middle' | 'end' =>
              align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';

            return (
              <g>
                {/* Eixo Y com grade horizontal */}
                {[0, 1, 2, 3, 4].map((i) => {
                  const t = i / 4;
                  const gy = plotBottom - t * (plotBottom - plotTop);
                  const gz = minZ + t * spanZ;
                  return (
                    <g key={`pr-gy-${i}`}>
                      <line
                        x1={plotLeft}
                        y1={gy}
                        x2={plotRight}
                        y2={gy}
                        stroke="#334155"
                        strokeWidth={0.8}
                        strokeDasharray="3 3"
                      />
                      <text
                        x={plotLeft - 6}
                        y={gy + 3}
                        textAnchor="end"
                        fontSize={8}
                        fill="#94A3B8"
                        fontFamily="monospace"
                      >
                        {`${gz.toFixed(2)}m`}
                      </text>
                    </g>
                  );
                })}
                <line x1={plotLeft} y1={plotTop} x2={plotLeft} y2={plotBottom} stroke="#64748B" strokeWidth={1.2} />
                <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} stroke="#64748B" strokeWidth={1.2} />

                {/* Solo limpo bege/terra suave com linha superior azul */}
                <polygon
                  points={fillPts}
                  fill={sunlightMode ? '#E7DEC8' : 'rgba(214, 198, 165, 0.25)'}
                />
                <polyline fill="none" stroke="#38BDF8" strokeWidth={2.5} points={linePts} />

                {/* Ícone de Estação Total sobre tripé exclusivamente nos pontos da coluna Estação */}
                {stationItems.map((st) => (
                  <g
                    key={`pr-station-${st.node.index}-${st.node.label}`}
                    data-station-icon={st.node.label}
                  >
                    <line x1={st.x - 7} y1={st.y} x2={st.x} y2={st.y - 14} stroke="#CBD5E1" strokeWidth={1.5} />
                    <line x1={st.x + 7} y1={st.y} x2={st.x} y2={st.y - 14} stroke="#CBD5E1" strokeWidth={1.5} />
                    <line x1={st.x} y1={st.y} x2={st.x} y2={st.y - 14} stroke="#CBD5E1" strokeWidth={1.2} />
                    <rect x={st.x - 5} y={st.y - 21} width={10} height={7} rx={1.2} fill="#FACC15" stroke="#0F172A" strokeWidth={1} />
                  </g>
                ))}

                {/* Pontos numerados com linhas tracejadas verticais até o eixo X */}
                {items.map((it) => {
                  const topAnchor = toSvgAnchor(it.topAlign);
                  const bottomAnchor = toSvgAnchor(it.bottomAlign);
                  return (
                    <g key={`pr-node-${it.node.index}-${it.node.label}`}>
                      <line
                        x1={it.x}
                        y1={it.y}
                        x2={it.x}
                        y2={plotBottom}
                        stroke="#64748B"
                        strokeWidth={0.9}
                        strokeDasharray="3 3"
                      />
                      <circle
                        cx={it.x}
                        cy={it.y}
                        r={4.2}
                        fill={it.node.isOccupiedStation ? '#F59E0B' : '#38BDF8'}
                        stroke="#0F172A"
                        strokeWidth={1.1}
                      />
                      <text
                        x={it.topLabelX}
                        y={it.topLabelY}
                        textAnchor={topAnchor}
                        fontSize={8}
                        fontWeight="bold"
                        fill="#F8FAFC"
                      >
                        {`${it.node.index}. ${it.node.label}`}
                      </text>
                      <text
                        x={it.bottomLabelX}
                        y={plotBottom + 14 + it.bottomStaggerY}
                        textAnchor={bottomAnchor}
                        fontSize={7.6}
                        fontWeight="bold"
                        fill="#E2E8F0"
                      >
                        {`${it.node.cumDistM.toFixed(2)}m`}
                      </text>
                      <text
                        x={it.bottomLabelX}
                        y={plotBottom + 24 + it.bottomStaggerY}
                        textAnchor={bottomAnchor}
                        fontSize={6.8}
                        fill="#94A3B8"
                      >
                        {`${it.node.elevationM.toFixed(2)}m | Z:${it.node.zenithDms}`}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })()}
        </svg>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-700/70">
        <table className="w-full text-[11px] border-collapse min-w-[960px]">
          <thead className="bg-slate-950 text-amber-300 text-left">
            <tr>
              <th className="p-2">Estação</th>
              <th className="p-2">HI (m)</th>
              <th className="p-2">Visado</th>
              <th className="p-2">Tipo</th>
              <th className="p-2">Hz (DM)</th>
              <th className="p-2">Z (DM)</th>
              <th className="p-2">FM (m)</th>
              <th className="p-2">DH (m)</th>
              <th className="p-2 text-right">ΔZ (m)</th>
              <th className="p-2 text-right">Cota Ajust. (m)</th>
              <th className="p-2 text-right">Dif. / Erro</th>
              <th className="p-2">Observação</th>
              <th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {displayRows.map((r) => (
              <PrordrRowItem
                key={r.id}
                row={r}
                diffM={propagatedResult.diffsByRowId[r.id]}
                inputCls={inputCls}
                onUpdateRow={updateRow}
                onDeleteRow={deleteRow}
              />
            ))}
            {displayRows.length === 0 && (
              <tr>
                <td colSpan={13} className="p-4 text-center opacity-70">
                  Nenhuma linha na caderneta PRORDR. Clique em &quot;Gerar Automático&quot; ou &quot;+ Linha Manual&quot;.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
});
