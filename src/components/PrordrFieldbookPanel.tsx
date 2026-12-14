import React, { useMemo, useState } from 'react';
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
  PrordrSightKind,
  PrordrTacheometricRow,
  SurveyPoint,
} from '../types/models';
import {
  formatDegToDm,
  generatePrordrFieldbookFromPoints,
  maskAngleDmInput,
  normalizePrordrRowAnglesToDm,
  parseDmToDeg,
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
  onSaveRows?: (rows: PrordrTacheometricRow[]) => Promise<void>;
}

export const PrordrFieldbookPanel: React.FC<PrordrFieldbookPanelProps> = ({
  project,
  points,
  bundle,
  sunlightMode,
  initialRows,
  onSaveRows,
}) => {
  const [defaultHiM, setDefaultHiM] = useState<number>(1.5);
  const [curveThresholdDeg, setCurveThresholdDeg] = useState<number>(3);
  const [rows, setRows] = useState<PrordrTacheometricRow[]>(() =>
    initialRows && initialRows.length > 0
      ? initialRows.map(normalizePrordrRowAnglesToDm)
      : generatePrordrFieldbookFromPoints(points, {
          instrumentHeightM: 1.5,
          stationChangeThresholdDeg: 3,
        }),
  );
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [busyExport, setBusyExport] = useState<boolean>(false);

  const summary = useMemo(() => {
    const stations = new Set(rows.map((r) => r.stationCode)).size;
    const stationChanges = rows.filter((r) => r.sightKind === 'RE').length;
    const totalDh = rows
      .filter((r) => r.sightKind !== 'RE')
      .reduce((acc, r) => acc + r.horizontalDistM, 0);
    return { stations, stationChanges, totalDh };
  }, [rows]);

  const handleGenerateAuto = () => {
    const generated = generatePrordrFieldbookFromPoints(points, {
      instrumentHeightM: defaultHiM,
      stationChangeThresholdDeg: curveThresholdDeg,
    });
    setRows(generated);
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
      fsM: 1.65,
      fmM: 1.5,
      fiM: 1.35,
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

  const updateRow = (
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
  };

  const handleSave = async () => {
    if (!onSaveRows) return;
    const normalizedRows = rows.map(normalizePrordrRowAnglesToDm);
    setRows(normalizedRows);
    await onSaveRows(normalizedRows);
    setStatusMsg('Caderneta PRORDR salva no serviço!');
  };

  const handleExportA3Pdf = async () => {
    setBusyExport(true);
    try {
      const normalizedRows = rows.map(normalizePrordrRowAnglesToDm);
      const blob = generatePrordrA3PdfBlob(bundle, normalizedRows);
      const filename = buildServiceExportFilename(
        project.name,
        'PRORDR_REMO_A3',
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
      const normalizedRows = rows.map(normalizePrordrRowAnglesToDm);
      const csv = generatePrordrCsvString(bundle, normalizedRows);
      const filename = buildServiceExportFilename(
        project.name,
        'PRORDR_REMO',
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
            Caderneta Taqueométrica PRORDR (Padrão REMO Engenharia — A3)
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
          Exportar PDF A3 (REMO)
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

      <div className="overflow-x-auto rounded-xl border border-slate-700/70">
        <table className="w-full text-[11px] border-collapse min-w-[920px]">
          <thead className="bg-slate-950 text-amber-300 text-left">
            <tr>
              <th className="p-2">Estação</th>
              <th className="p-2">HI (m)</th>
              <th className="p-2">Visado</th>
              <th className="p-2">Tipo</th>
              <th className="p-2">Hz (DM)</th>
              <th className="p-2">Z (DM)</th>
              <th className="p-2">FS (m)</th>
              <th className="p-2">FM (m)</th>
              <th className="p-2">FI (m)</th>
              <th className="p-2 text-right">DH (m)</th>
              <th className="p-2 text-right">Cota Z (m)</th>
              <th className="p-2">Obs.</th>
              <th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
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
                      updateRow(r.id, { stationCode: e.target.value }, false)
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
                      updateRow(r.id, { instrumentHeightM: Number(e.target.value) })
                    }
                    className={`w-14 ${inputCls}`}
                  />
                </td>
                <td className="p-1.5">
                  <input
                    type="text"
                    value={r.targetCode}
                    onChange={(e) =>
                      updateRow(r.id, { targetCode: e.target.value }, false)
                    }
                    className={`w-16 font-bold ${inputCls}`}
                  />
                </td>
                <td className="p-1.5">
                  <select
                    value={r.sightKind}
                    onChange={(e) =>
                      updateRow(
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
                        updateRow(
                          r.id,
                          { hzDeg: parsed, hzDms: masked },
                          true,
                          true,
                        );
                      } else {
                        updateRow(r.id, { hzDms: masked }, false);
                      }
                    }}
                    onBlur={() => {
                      const parsed = parseDmToDeg(r.hzDms);
                      const finalDeg = parsed !== null ? parsed : r.hzDeg;
                      updateRow(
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
                      const masked = maskAngleDmInput(
                        e.target.value,
                        r.zenithDms,
                      );
                      const parsed = parseDmToDeg(masked);
                      if (parsed !== null) {
                        updateRow(
                          r.id,
                          { zenithDeg: parsed, zenithDms: masked },
                          true,
                          true,
                        );
                      } else {
                        updateRow(r.id, { zenithDms: masked }, false);
                      }
                    }}
                    onBlur={() => {
                      const parsed = parseDmToDeg(r.zenithDms);
                      const finalDeg = parsed !== null ? parsed : r.zenithDeg;
                      updateRow(
                        r.id,
                        {
                          zenithDeg: finalDeg,
                          zenithDms: formatDegToDm(finalDeg),
                        },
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
                    value={r.fsM}
                    onChange={(e) => updateRow(r.id, { fsM: Number(e.target.value) })}
                    className={`w-16 ${inputCls}`}
                  />
                </td>
                <td className="p-1.5">
                  <input
                    type="number"
                    step="0.001"
                    value={r.fmM}
                    onChange={(e) => updateRow(r.id, { fmM: Number(e.target.value) })}
                    className={`w-16 ${inputCls}`}
                  />
                </td>
                <td className="p-1.5">
                  <input
                    type="number"
                    step="0.001"
                    value={r.fiM}
                    onChange={(e) => updateRow(r.id, { fiM: Number(e.target.value) })}
                    className={`w-16 ${inputCls}`}
                  />
                </td>
                <td className="p-1.5 text-right font-mono font-bold text-sky-300">
                  {r.horizontalDistM.toFixed(2)}
                </td>
                <td className="p-1.5 text-right font-mono font-bold text-emerald-300">
                  {r.targetElevationM.toFixed(3)}
                </td>
                <td className="p-1.5">
                  <input
                    type="text"
                    value={r.notes}
                    onChange={(e) =>
                      updateRow(r.id, { notes: e.target.value }, false)
                    }
                    className={`w-44 ${inputCls}`}
                  />
                </td>
                <td className="p-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setRows((prev) => prev.filter((item) => item.id !== r.id))
                    }
                    className="p-1 text-rose-400 hover:text-rose-300"
                    title="Remover linha"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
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
};
