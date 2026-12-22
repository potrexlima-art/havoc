import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  FileDown,
  MapPin,
  Plus,
  RotateCcw,
  Save,
  TrainTrack,
  Trash2,
} from 'lucide-react';
import type {
  LiveTelemetry,
  Project,
  RailwayCrossingRecord,
  RailwayProfilePoint,
  RailwayProfilePointRole,
  RailwayPrordrSightRow,
  RailwayTransversalProfile,
  SurveyPoint,
  WeatherSnapshot,
} from '../types/models';
import { formatDegToDm, maskAngleDmInput } from '../lib/prordrTacheometry';
import {
  RAILWAY_ROLE_LABELS,
  buildRailwayProfilePointsFromPrordr,
  computeRailwayProfileMetrics,
  computeRailwayPrordrRow,
  createDefaultRailwayProfilePoints,
  createDefaultRailwayPrordrRows,
  generateRailwayCrossingPdfBlob,
} from '../lib/railwayCrossingProfile';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
} from '../lib/exporters/exportFileHelper';

interface RailwayCrossingPanelProps {
  project: Project;
  points: SurveyPoint[];
  records: RailwayCrossingRecord[];
  sunlightMode: boolean;
  telemetry?: LiveTelemetry;
  weather?: WeatherSnapshot;
  onSaveRecords: (records: RailwayCrossingRecord[]) => Promise<void>;
}

type RailwayInputMode = 'GPS_RTK' | 'MANUAL' | 'TOTAL_STATION_PRORDR';

function makeDefaultProfile(
  index: number,
  centerLat: number,
  centerLng: number,
  utmZone: number,
  utmHemisphere: 'S' | 'N',
  baseElevM: number,
): RailwayTransversalProfile {
  return {
    id: `rw-prof-${Date.now()}-${index}`,
    name: `Perfil Transversal ${String(index).padStart(2, '0')}`,
    polePointIds: [],
    inputMode: 'MANUAL',
    stationCode: 'E0',
    stationElevationM: Number(baseElevM.toFixed(2)),
    stationInstrumentHeightM: 1.5,
    cableSagM: 0.85,
    minRequiredRailClearanceM: 9.0,
    points: createDefaultRailwayProfilePoints({
      centerLat,
      centerLng,
      utmZone,
      utmHemisphere,
      baseElevM,
    }),
    prordrRows: createDefaultRailwayPrordrRows({
      stationCode: 'E0',
      stationElevationM: baseElevM,
      instrumentHeightM: 1.5,
    }),
    notes: '',
  };
}

export const RailwayCrossingPanel: React.FC<RailwayCrossingPanelProps> = ({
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
  const [railwayName, setRailwayName] = useState('Ferrovia — Travessia 01');
  const [concessionaire, setConcessionaire] = useState('FCA / MRS / VALE');
  const [kmLocation, setKmLocation] = useState('km 0+000');
  const [domainStripWidthM, setDomainStripWidthM] = useState<number>(30);
  const [crossingAngleDeg, setCrossingAngleDeg] = useState<number>(90);
  const [notes, setNotes] = useState('');

  const [profiles, setProfiles] = useState<RailwayTransversalProfile[]>(() => [
    makeDefaultProfile(
      1,
      defaultLat,
      defaultLng,
      project.utmZone,
      project.utmHemisphere,
      defaultElev,
    ),
  ]);
  const [activeProfileId, setActiveProfileId] = useState<string>(
    () => profiles[0]?.id ?? '',
  );
  const [busyPdfId, setBusyPdfId] = useState<string | null>(null);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? profiles[0],
    [profiles, activeProfileId],
  );

  const effectivePoints = useMemo(() => {
    if (!activeProfile) return [];
    if (activeProfile.inputMode === 'TOTAL_STATION_PRORDR') {
      return buildRailwayProfilePointsFromPrordr({
        rows: activeProfile.prordrRows ?? [],
        stationElevationM: activeProfile.stationElevationM ?? defaultElev,
        centerLat: defaultLat,
        centerLng: defaultLng,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
      });
    }
    return activeProfile.points;
  }, [activeProfile, defaultElev, defaultLat, defaultLng, project.utmZone, project.utmHemisphere]);

  const metrics = useMemo(
    () =>
      computeRailwayProfileMetrics(
        effectivePoints,
        activeProfile?.cableSagM ?? 0.85,
        activeProfile?.minRequiredRailClearanceM ?? 9.0,
      ),
    [effectivePoints, activeProfile?.cableSagM, activeProfile?.minRequiredRailClearanceM],
  );

  const updateActiveProfile = (
    updater: (prof: RailwayTransversalProfile) => RailwayTransversalProfile,
  ) => {
    if (!activeProfile) return;
    setProfiles((prev) =>
      prev.map((p) => (p.id === activeProfile.id ? updater(p) : p)),
    );
  };

  const handleAddProfile = () => {
    const newProf = makeDefaultProfile(
      profiles.length + 1,
      defaultLat,
      defaultLng,
      project.utmZone,
      project.utmHemisphere,
      defaultElev,
    );
    setProfiles((prev) => [...prev, newProf]);
    setActiveProfileId(newProf.id);
  };

  const handleDeleteProfile = (profId: string) => {
    if (profiles.length <= 1) return;
    setProfiles((prev) => {
      const next = prev.filter((p) => p.id !== profId);
      if (activeProfileId === profId && next[0]) {
        setActiveProfileId(next[0].id);
      }
      return next;
    });
  };

  const handleTogglePole = (poleId: string) => {
    updateActiveProfile((prof) => {
      const exists = prof.polePointIds.includes(poleId);
      return {
        ...prof,
        polePointIds: exists
          ? prof.polePointIds.filter((id) => id !== poleId)
          : [...prof.polePointIds, poleId],
      };
    });
  };

  // --- Pontos / Trilhos (GPS/RTK e Manual) ---
  const handleUpdatePoint = (
    pointId: string,
    patch: Partial<RailwayProfilePoint>,
  ) => {
    updateActiveProfile((prof) => ({
      ...prof,
      points: prof.points.map((pt) =>
        pt.id === pointId ? { ...pt, ...patch } : pt,
      ),
    }));
  };

  const handleDeletePoint = (pointId: string) => {
    updateActiveProfile((prof) => ({
      ...prof,
      points: prof.points
        .filter((pt) => pt.id !== pointId)
        .map((pt, idx) => ({ ...pt, order: idx + 1 })),
    }));
  };

  const handleAddRail = () => {
    updateActiveProfile((prof) => {
      const railCount = prof.points.filter((p) => p.role === 'TRILHO').length;
      const last = prof.points[prof.points.length - 1];
      const newPt: RailwayProfilePoint = {
        id: `rw-rail-${Date.now()}-${railCount + 1}`,
        role: 'TRILHO',
        order: prof.points.length + 1,
        label: `Trilho ${railCount + 1}`,
        railNumber: railCount + 1,
        lat: last?.lat ?? Number(defaultLat.toFixed(7)),
        lng: last?.lng ?? Number(defaultLng.toFixed(7)),
        easting: last?.easting ?? 0,
        northing: last?.northing ?? 0,
        elevationM: last?.elevationM ?? Number(defaultElev.toFixed(2)),
        distFromStartM: last ? Number((last.distFromStartM + 1.6).toFixed(2)) : 0,
        captureSource: prof.inputMode === 'GPS_RTK' ? 'GPS_RTK' : 'MANUAL',
      };
      return { ...prof, points: [...prof.points, newPt] };
    });
  };

  const handleAddSectionPoint = () => {
    updateActiveProfile((prof) => {
      const last = prof.points[prof.points.length - 1];
      const nextNum = prof.points.length + 1;
      const newPt: RailwayProfilePoint = {
        id: `rw-pt-${Date.now()}-${nextNum}`,
        role: 'CUSTOM',
        order: nextNum,
        label: `Ponto / Seção ${nextNum}`,
        lat: last?.lat ?? Number(defaultLat.toFixed(7)),
        lng: last?.lng ?? Number(defaultLng.toFixed(7)),
        easting: last?.easting ?? 0,
        northing: last?.northing ?? 0,
        elevationM: last?.elevationM ?? Number(defaultElev.toFixed(2)),
        distFromStartM: last ? Number((last.distFromStartM + 3.0).toFixed(2)) : 0,
        captureSource: prof.inputMode === 'GPS_RTK' ? 'GPS_RTK' : 'MANUAL',
      };
      return { ...prof, points: [...prof.points, newPt] };
    });
  };

  const handleRestoreDefaultPoints = () => {
    updateActiveProfile((prof) => ({
      ...prof,
      points: createDefaultRailwayProfilePoints({
        centerLat: defaultLat,
        centerLng: defaultLng,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
        baseElevM: defaultElev,
      }),
    }));
  };

  const handleCaptureGpsPoint = (pointId: string) => {
    if (!telemetry) return;
    handleUpdatePoint(pointId, {
      lat: Number(telemetry.lat.toFixed(7)),
      lng: Number(telemetry.lng.toFixed(7)),
      easting: Number(telemetry.easting.toFixed(3)),
      northing: Number(telemetry.northing.toFixed(3)),
      elevationM: Number(telemetry.elevation.toFixed(2)),
      captureSource: 'GPS_RTK',
    });
  };

  // --- Estação Total (PRORDR) ---
  const handleSwitchMode = (mode: RailwayInputMode) => {
    updateActiveProfile((prof) => ({
      ...prof,
      inputMode: mode,
      prordrRows:
        mode === 'TOTAL_STATION_PRORDR' && (!prof.prordrRows || prof.prordrRows.length === 0)
          ? createDefaultRailwayPrordrRows({
              stationCode: prof.stationCode ?? 'E0',
              stationElevationM: prof.stationElevationM ?? defaultElev,
              instrumentHeightM: prof.stationInstrumentHeightM ?? 1.5,
            })
          : prof.prordrRows,
    }));
  };

  const handleUpdatePrordrRow = (
    rowId: string,
    patch: Partial<RailwayPrordrSightRow>,
  ) => {
    updateActiveProfile((prof) => {
      const stElev = prof.stationElevationM ?? defaultElev;
      return {
        ...prof,
        prordrRows: (prof.prordrRows ?? []).map((r) =>
          r.id === rowId ? computeRailwayPrordrRow({ ...r, ...patch }, stElev) : r,
        ),
      };
    });
  };

  const handleAddPrordrRow = (role: RailwayProfilePointRole) => {
    updateActiveProfile((prof) => {
      const rows = prof.prordrRows ?? [];
      const railCount = rows.filter((r) => r.role === 'TRILHO').length;
      const stElev = prof.stationElevationM ?? defaultElev;
      const newRow: RailwayPrordrSightRow = {
        id: `rw-prordr-${Date.now()}-${rows.length + 1}`,
        stationCode: prof.stationCode ?? 'E0',
        instrumentHeightM: prof.stationInstrumentHeightM ?? 1.5,
        targetCode:
          role === 'TRILHO'
            ? `Trilho ${railCount + 1}`
            : `Ponto / Seção ${rows.length + 1}`,
        role,
        sightKind: 'VANTE',
        hzDms: formatDegToDm(180),
        zenithDms: formatDegToDm(90),
        fsM: 1.5,
        fmM: 1.5,
        fiM: 1.5,
        horizontalDistM: 10,
        signedDistFromStationM: 10,
        deltaZM: 0,
        elevationM: stElev,
      };
      return {
        ...prof,
        prordrRows: [...rows, computeRailwayPrordrRow(newRow, stElev)],
      };
    });
  };

  const handleDeletePrordrRow = (rowId: string) => {
    updateActiveProfile((prof) => ({
      ...prof,
      prordrRows: (prof.prordrRows ?? []).filter((r) => r.id !== rowId),
    }));
  };

  const handleRestoreDefaultPrordr = () => {
    updateActiveProfile((prof) => ({
      ...prof,
      prordrRows: createDefaultRailwayPrordrRows({
        stationCode: prof.stationCode ?? 'E0',
        stationElevationM: prof.stationElevationM ?? defaultElev,
        instrumentHeightM: prof.stationInstrumentHeightM ?? 1.5,
      }),
    }));
  };

  const buildDraftRecord = (): RailwayCrossingRecord => {
    const now = new Date().toISOString();
    const existing = records.find((r) => r.id === editingId);
    const finalizedProfiles = profiles.map((prof) => {
      if (prof.inputMode === 'TOTAL_STATION_PRORDR') {
        const stElev = prof.stationElevationM ?? defaultElev;
        const calcRows = (prof.prordrRows ?? []).map((r) =>
          computeRailwayPrordrRow(r, stElev),
        );
        const builtPts = buildRailwayProfilePointsFromPrordr({
          rows: calcRows,
          stationElevationM: stElev,
          centerLat: defaultLat,
          centerLng: defaultLng,
          utmZone: project.utmZone,
          utmHemisphere: project.utmHemisphere,
        });
        return { ...prof, prordrRows: calcRows, points: builtPts };
      }
      return prof;
    });
    return {
      id: editingId ?? `rwc-${Date.now()}`,
      projectId: project.id,
      railwayName: railwayName.trim() || 'Ferrovia',
      concessionaire: concessionaire.trim(),
      kmLocation: kmLocation.trim(),
      domainStripWidthM: Number(domainStripWidthM) || 30,
      crossingAngleDeg: Number(crossingAngleDeg) || 90,
      profiles: finalizedProfiles,
      notes: notes.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
  };

  const resetForm = (isNew = false) => {
    const seq = isNew ? records.length + 1 : 1;
    setEditingId(null);
    setRailwayName(`Ferrovia — Travessia ${String(seq).padStart(2, '0')}`);
    setConcessionaire('FCA / MRS / VALE');
    setKmLocation('km 0+000');
    setDomainStripWidthM(30);
    setCrossingAngleDeg(90);
    setNotes('');
    const p0 = makeDefaultProfile(
      1,
      defaultLat,
      defaultLng,
      project.utmZone,
      project.utmHemisphere,
      defaultElev,
    );
    setProfiles([p0]);
    setActiveProfileId(p0.id);
  };

  const handleLoadRecord = (rec: RailwayCrossingRecord) => {
    setEditingId(rec.id);
    setRailwayName(rec.railwayName);
    setConcessionaire(rec.concessionaire);
    setKmLocation(rec.kmLocation);
    setDomainStripWidthM(rec.domainStripWidthM);
    setCrossingAngleDeg(rec.crossingAngleDeg);
    setNotes(rec.notes ?? '');
    const loadedProfiles =
      rec.profiles.length > 0
        ? rec.profiles
        : [
            makeDefaultProfile(
              1,
              defaultLat,
              defaultLng,
              project.utmZone,
              project.utmHemisphere,
              defaultElev,
            ),
          ];
    setProfiles(loadedProfiles);
    setActiveProfileId(loadedProfiles[0].id);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rec = buildDraftRecord();
    const next = records.some((r) => r.id === rec.id)
      ? records.map((r) => (r.id === rec.id ? rec : r))
      : [rec, ...records];
    await onSaveRecords(next);
    resetForm(true);
  };

  const handleDeleteRecord = async (id: string) => {
    await onSaveRecords(records.filter((r) => r.id !== id));
    if (editingId === id) resetForm(false);
  };

  const handleExportPdf = async (rec: RailwayCrossingRecord) => {
    setBusyPdfId(rec.id);
    try {
      const blob = generateRailwayCrossingPdfBlob(project, rec, points, weather);
      const filename = buildServiceExportFilename(
        project.name,
        `ferrovia_${rec.railwayName.replace(/\s+/g, '_')}`,
        'pdf',
      );
      await exportFileNativeOrWeb({
        filename,
        blob,
        mimeType: 'application/pdf',
        dialogTitle: `Exportar Relatório Ferrovia (${filename})`,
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
            <TrainTrack className="w-4 h-4 text-amber-400" />
            <h3 className="font-black text-sm">
              Travessia de Ferrovia (Perfis Transversais &amp; Trilhos)
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleAddProfile}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[11px] font-black flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              + Adicionar Perfil Ferrovia
            </button>
            <button
              type="button"
              onClick={() => resetForm(true)}
              className="px-2.5 py-1 rounded-lg border border-slate-600 text-[11px] font-bold"
            >
              Nova Travessia
            </button>
          </div>
        </div>

        {/* Dados Gerais da Ferrovia */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
          <div className="lg:col-span-2">
            <label className="font-bold opacity-75">Identificação da Ferrovia</label>
            <input
              type="text"
              value={railwayName}
              onChange={(e) => setRailwayName(e.target.value)}
              placeholder="Ex: EF-354 / Linha Centro FCA"
              className={`mt-1 ${inputCls}`}
              required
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
            <label className="font-bold opacity-75">Km / Trecho</label>
            <input
              type="text"
              value={kmLocation}
              onChange={(e) => setKmLocation(e.target.value)}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="font-bold opacity-75">Faixa (m)</label>
              <input
                type="number"
                step="1"
                value={domainStripWidthM}
                onChange={(e) => setDomainStripWidthM(Number(e.target.value) || 30)}
                className={`mt-1 font-mono ${inputCls}`}
              />
            </div>
            <div>
              <label className="font-bold opacity-75">Âng. (°)</label>
              <input
                type="number"
                step="1"
                min={5}
                max={90}
                value={crossingAngleDeg}
                onChange={(e) => setCrossingAngleDeg(Number(e.target.value) || 90)}
                className={`mt-1 font-mono ${inputCls}`}
              />
            </div>
          </div>
        </div>

        {/* Barra de Múltiplos Perfis Transversais */}
        <div className="rounded-xl border border-sky-500/40 bg-slate-950/50 p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-black text-sky-300 mr-1">
              Perfis ({profiles.length}):
            </span>
            {profiles.map((prof) => {
              const active = prof.id === activeProfile?.id;
              return (
                <div key={prof.id} className="inline-flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => setActiveProfileId(prof.id)}
                    className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border ${
                      active
                        ? 'bg-sky-500 text-slate-950 border-sky-300'
                        : 'border-slate-700 opacity-80'
                    }`}
                  >
                    {prof.name}
                  </button>
                  {profiles.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteProfile(prof.id)}
                      className="p-1 text-rose-400 hover:opacity-100 opacity-75"
                      title="Remover perfil"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {activeProfile && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold opacity-75">Nome do Perfil Ativo</label>
                  <input
                    type="text"
                    value={activeProfile.name}
                    onChange={(e) =>
                      updateActiveProfile((p) => ({ ...p, name: e.target.value }))
                    }
                    className={`mt-0.5 ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold opacity-75">Flecha Cabo (m)</label>
                  <input
                    type="number"
                    step="0.05"
                    value={activeProfile.cableSagM}
                    onChange={(e) =>
                      updateActiveProfile((p) => ({
                        ...p,
                        cableSagM: Number(e.target.value) || 0,
                      }))
                    }
                    className={`mt-0.5 font-mono ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold opacity-75">
                    Folga Mín. s/ Trilho (m)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={activeProfile.minRequiredRailClearanceM}
                    onChange={(e) =>
                      updateActiveProfile((p) => ({
                        ...p,
                        minRequiredRailClearanceM: Number(e.target.value) || 9.0,
                      }))
                    }
                    className={`mt-0.5 font-mono ${inputCls}`}
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-[11px] font-bold cursor-pointer select-none px-2.5 py-1.5 rounded-lg border border-sky-500/35 bg-sky-950/20 text-sky-300">
                <input
                  type="checkbox"
                  checked={Boolean(activeProfile.terrainOnly)}
                  onChange={(e) =>
                    updateActiveProfile((p) => ({
                      ...p,
                      terrainOnly: e.target.checked,
                    }))
                  }
                  className="accent-sky-500 w-3.5 h-3.5"
                />
                <span>Apenas perfil do terreno (sem travessia de rede)</span>
              </label>

              {points.length > 0 && (
                <div className="space-y-1">
                  <span className="font-bold opacity-75 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-sky-400" />
                    Postes deste Perfil ({activeProfile.polePointIds.length} selecionado
                    {activeProfile.polePointIds.length === 1 ? '' : 's'}):
                  </span>
                  <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto p-1">
                    {points.map((pt) => {
                      const selected = activeProfile.polePointIds.includes(pt.id);
                      return (
                        <button
                          key={`rw-pole-${pt.id}`}
                          type="button"
                          onClick={() => handleTogglePole(pt.id)}
                          className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${
                            selected
                              ? 'bg-sky-500 text-slate-950 border-sky-300'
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
            </>
          )}
        </div>

        {/* Gráfico SVG Dinâmico do Perfil Transversal (Trilhos 1..N, Postes e Cabo) */}
        <div className="rounded-xl border border-slate-700/60 bg-slate-950 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-black">
              {metrics.isCompliant ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              )}
              <span className={metrics.isCompliant ? 'text-emerald-400' : 'text-rose-400'}>
                {metrics.isCompliant
                  ? 'CONFORME NORMA'
                  : 'ABAIXO DA FOLGA MÍNIMA S/ TRILHO'}
              </span>
            </div>
            <div className="font-mono text-[10px] sm:text-[11px] flex flex-wrap items-center gap-3">
              <span>
                Trilhos: <strong className="text-amber-300">{metrics.rails.length}</strong>
              </span>
              <span>
                ΔV Mín.:{' '}
                <strong className={metrics.isCompliant ? 'text-emerald-300' : 'text-rose-300'}>
                  {metrics.minRailClearanceM.toFixed(2)} m
                </strong>
              </span>
              <span>
                Exigido:{' '}
                <strong className="text-amber-300">
                  {metrics.minRequiredRailClearanceM.toFixed(2)} m
                </strong>
              </span>
            </div>
          </div>

          <svg viewBox="0 0 680 268" className="w-full h-64 sm:h-72">
            {(() => {
              const pts = metrics.orderedPoints;
              const plotLeft = 62;
              const plotRight = 652;
              const plotTop = 26;
              const plotBottom = 210;
              if (pts.length === 0) {
                return (
                  <g>
                    <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} stroke="#64748B" strokeWidth={1.6} />
                    <text x={340} y={120} textAnchor="middle" fontSize={10.5} fill="#94A3B8">
                      Nenhum ponto mantido — use "+ Adicionar Trilho" ou "+ Adicionar Ponto / Seção"
                    </text>
                  </g>
                );
              }

              const minD = pts[0].distFromStartM;
              const maxD = pts[pts.length - 1].distFromStartM;
              const spanD = Math.max(0.1, maxD - minD);
              const plotH = plotBottom - plotTop;
              const terrainBandBottom = plotBottom - 16;
              const terrainBandTop = plotBottom - plotH * 0.44;

              const stationPt =
                pts.find((p) => p.role === 'POSTE_LADO_1') ??
                pts.find((p) => Math.abs(p.distFromStartM) < 0.01) ??
                pts[0];
              const baseElev =
                activeProfile.inputMode === 'TOTAL_STATION_PRORDR'
                  ? (activeProfile.stationElevationM ?? stationPt.elevationM)
                  : stationPt.elevationM;

              const relZs = pts.map((p) => p.elevationM - baseElev);
              const minRelZ = Math.min(...relZs, 0);
              const maxRelZ = Math.max(...relZs, 0);
              const terrainRange = Math.max(0.01, maxRelZ - minRelZ);
              const terrainExag =
                terrainRange > 0.02 && terrainRange < 2.5
                  ? Number(Math.min(3.5, 2.2 / terrainRange).toFixed(1))
                  : 1.0;

              const exMinZ = minRelZ * terrainExag;
              const exMaxZ = maxRelZ * terrainExag;
              const exSpan = Math.max(0.5, exMaxZ - exMinZ);
              const groundPad = Math.max(0.15, exSpan * 0.16);

              const toX = (d: number) =>
                pts.length === 1 || Math.abs(maxD - minD) < 0.01
                  ? (plotLeft + plotRight) / 2
                  : plotLeft + ((d - minD) / spanD) * (plotRight - plotLeft);
              const toGroundY = (elevM: number) => {
                const rel = (elevM - baseElev) * terrainExag;
                const norm = (rel - (exMinZ - groundPad)) / (exSpan + groundPad * 2);
                return terrainBandBottom - norm * (terrainBandBottom - terrainBandTop);
              };

              const terrainLinePts = pts
                .map((p) => `${toX(p.distFromStartM).toFixed(1)},${toGroundY(p.elevationM).toFixed(1)}`)
                .join(' ');
              const firstX = toX(pts[0].distFromStartM).toFixed(1);
              const lastX = toX(pts[pts.length - 1].distFromStartM).toFixed(1);
              const terrainFillPts = `${firstX},${plotBottom} ${terrainLinePts} ${lastX},${plotBottom}`;

              const railPts = pts.filter((p) => p.role === 'TRILHO');
              const supportPts = pts.filter(
                (p) =>
                  p.role === 'POSTE_LADO_1' ||
                  p.role === 'POSTE_LADO_2' ||
                  typeof p.lowestCableHeightM === 'number',
              );
              const maxCableH = Math.max(
                10,
                ...supportPts.map((p) => p.lowestCableHeightM ?? 11.5),
              );
              const poleTopY = (p: RailwayProfilePoint) => {
                const gy = toGroundY(p.elevationM);
                const hPx = Math.max(
                  46,
                  Math.min(plotH * 0.5, ((p.lowestCableHeightM ?? 11.5) / maxCableH) * (plotH * 0.45)),
                );
                return Math.max(plotTop + 12, gy - hPx);
              };

              const supStart = supportPts[0];
              const supEnd = supportPts.length >= 2 ? supportPts[supportPts.length - 1] : undefined;
              const sagPx = 16;
              const cableYAtX = (xVal: number, fallbackP: RailwayProfilePoint) => {
                if (supStart && supEnd && supStart !== supEnd) {
                  const xA = toX(supStart.distFromStartM);
                  const xB = toX(supEnd.distFromStartM);
                  const yA = poleTopY(supStart) + 3;
                  const yB = poleTopY(supEnd) + 3;
                  const t = Math.max(0, Math.min(1, (xVal - xA) / Math.max(1, xB - xA)));
                  return yA + (yB - yA) * t + 4 * sagPx * t * (1 - t);
                }
                return poleTopY(fallbackP) + 3;
              };

              const gridTicks = [0, 1, 2, 3].map((i) => {
                const t = i / 3;
                const gy = terrainBandBottom - t * (terrainBandBottom - terrainBandTop);
                const valRel = (exMinZ - groundPad + t * (exSpan + groundPad * 2)) / terrainExag;
                return { gy, valRel };
              });

              const prordrMap = new Map<string, RailwayPrordrSightRow>();
              (activeProfile.prordrRows ?? []).forEach((r) => prordrMap.set(r.id, r));
              let lastLblX = -999;

              return (
                <g>
                  {/* Eixo Y + grade horizontal (ΔZ relativo a E0 = 0,00 m) */}
                  {gridTicks.map((tk, ti) => (
                    <g key={`rw-gy-${ti}`}>
                      <line
                        x1={plotLeft}
                        y1={tk.gy}
                        x2={plotRight}
                        y2={tk.gy}
                        stroke="#334155"
                        strokeWidth={0.8}
                        strokeDasharray="3 3"
                      />
                      <text
                        x={plotLeft - 6}
                        y={tk.gy + 3}
                        textAnchor="end"
                        fontSize={8}
                        fill="#94A3B8"
                        fontFamily="monospace"
                      >
                        {`${tk.valRel > 0.005 ? '+' : ''}${tk.valRel.toFixed(2)}m`}
                      </text>
                    </g>
                  ))}
                  <line x1={plotLeft} y1={plotTop} x2={plotLeft} y2={plotBottom} stroke="#475569" strokeWidth={1} />
                  <text x={plotLeft - 6} y={plotTop + 8} textAnchor="end" fontSize={7.5} fontWeight="bold" fill="#CBD5E1">
                    ΔZ (E0=0)
                  </text>
                  {terrainExag > 1.1 && (
                    <text x={plotRight} y={16} textAnchor="end" fontSize={8.5} fontWeight="bold" fill="#38BDF8">
                      Exagero Vertical: {terrainExag.toFixed(1)}×
                    </text>
                  )}

                  {/* Solo / sub-base preenchido */}
                  <polygon
                    points={terrainFillPts}
                    fill={sunlightMode ? '#E7DEC8' : 'rgba(214, 198, 165, 0.22)'}
                  />
                  <polyline fill="none" stroke="#CBD5E1" strokeWidth={2.2} points={terrainLinePts} />

                  {/* Lastro de brita + Eixo da Ferrovia */}
                  {railPts.length > 0 && (() => {
                    const firstRX = toX(railPts[0].distFromStartM);
                    const lastRX = toX(railPts[railPts.length - 1].distFromStartM);
                    const avgRY =
                      railPts.reduce((acc, r) => acc + toGroundY(r.elevationM), 0) / railPts.length;
                    const topL = Math.max(plotLeft, firstRX - 18);
                    const topR = Math.min(plotRight, lastRX + 18);
                    const botL = Math.max(plotLeft, firstRX - 30);
                    const botR = Math.min(plotRight, lastRX + 30);
                    const bTopY = avgRY + 1;
                    const bBotY = Math.min(plotBottom, avgRY + 15);
                    const axisRailX = (firstRX + lastRX) / 2;
                    return (
                      <g>
                        <polygon
                          points={`${topL},${bTopY} ${topR},${bTopY} ${botR},${bBotY} ${botL},${bBotY}`}
                          fill="#6B655B"
                          stroke="#3F3B35"
                          strokeWidth={1}
                        />
                        {Array.from({ length: Math.max(3, Math.floor((topR - topL) / 14)) }).map((_, bi) => {
                          const bx = topL + 7 + bi * 14;
                          return (
                            <g key={`brita-${bi}`}>
                              <circle cx={bx} cy={bTopY + 5} r={1.2} fill="#A8A29E" />
                              <circle cx={Math.min(topR - 4, bx + 6)} cy={Math.min(bBotY - 2, bTopY + 10)} r={1.1} fill="#78716C" />
                            </g>
                          );
                        })}
                        <line
                          x1={axisRailX}
                          y1={plotTop}
                          x2={axisRailX}
                          y2={plotBottom}
                          stroke="#F59E0B"
                          strokeWidth={1.7}
                          strokeDasharray="5 4"
                        />
                        <text x={axisRailX} y={plotTop - 6} textAnchor="middle" fontSize={8.2} fontWeight="bold" fill="#FBBF24">
                          EIXO DA FERROVIA
                        </text>
                      </g>
                    );
                  })()}

                  {/* Cabo aéreo parabólico entre postes */}
                  {!activeProfile.terrainOnly && supStart && supEnd && supStart !== supEnd && (() => {
                    const xA = toX(supStart.distFromStartM);
                    const yA = poleTopY(supStart) + 3;
                    const xB = toX(supEnd.distFromStartM);
                    const yB = poleTopY(supEnd) + 3;
                    const mx = (xA + xB) / 2;
                    const my = (yA + yB) / 2 + sagPx * 2;
                    return (
                      <path
                        d={`M ${xA} ${yA} Q ${mx} ${my} ${xB} ${yB}`}
                        fill="none"
                        stroke="#38BDF8"
                        strokeWidth={2.5}
                      />
                    );
                  })()}

                  {/* Postes, Trilhos em aço (dormente + patim/alma/boleto) e rótulos */}
                  {pts.map((p, idx) => {
                    const px = toX(p.distFromStartM);
                    const py = toGroundY(p.elevationM);
                    const isTerrainOnly = activeProfile.terrainOnly === true;
                    const isPole =
                      p.role === 'POSTE_LADO_1' ||
                      (!isTerrainOnly && p.role === 'POSTE_LADO_2') ||
                      (!isTerrainOnly && typeof p.lowestCableHeightM === 'number');
                    const isRail = p.role === 'TRILHO';
                    const cableY = cableYAtX(px, p);
                    const clr = Number(
                      (metrics.cableElevAtDist(p.distFromStartM) - p.elevationM).toFixed(2),
                    );
                    const ok = clr >= metrics.minRequiredRailClearanceM;
                    const stagger = Math.abs(px - lastLblX) < 58 ? (idx % 2 === 0 ? 0 : 20) : 0;
                    lastLblX = px;
                    const shortLbl = p.label.length > 13 ? `${p.label.slice(0, 11)}…` : p.label;
                    const dz = p.elevationM - baseElev;
                    const zStr =
                      activeProfile.inputMode === 'TOTAL_STATION_PRORDR'
                        ? `${dz >= 0 ? '+' : ''}${dz.toFixed(2)}m`
                        : `Z:${p.elevationM.toFixed(1)}`;
                    const prRow = p.prordrRowId ? prordrMap.get(p.prordrRowId) : undefined;

                    return (
                      <g key={p.id}>
                        {isPole && (
                          <g>
                            <line x1={px} y1={py} x2={px} y2={poleTopY(p)} stroke="#F8FAFC" strokeWidth={3.8} />
                            {!isTerrainOnly && (
                              <>
                                <line x1={px - 10} y1={poleTopY(p) + 3} x2={px + 10} y2={poleTopY(p) + 3} stroke="#CBD5E1" strokeWidth={2.2} />
                                <circle cx={px} cy={poleTopY(p) + 3} r={2.8} fill="#38BDF8" />
                              </>
                            )}
                          </g>
                        )}
                        {isRail && (
                          <g>
                            {!isTerrainOnly && (
                              <line
                                x1={px}
                                y1={py - 11}
                                x2={px}
                                y2={cableY}
                                stroke={ok ? '#22C55E' : '#EF4444'}
                                strokeWidth={1.7}
                                strokeDasharray="3 2"
                              />
                            )}
                            {/* Dormente */}
                            <rect x={px - 9} y={py - 1} width={18} height={4.5} fill="#5C4033" rx={0.8} />
                            {/* Perfil de trilho em aço: patim, alma e boleto */}
                            <rect x={px - 5} y={py - 3.5} width={10} height={2.5} fill="#94A3B8" />
                            <rect x={px - 1.6} y={py - 8.5} width={3.2} height={5.2} fill="#CBD5E1" />
                            <rect x={px - 4} y={py - 11} width={8} height={2.8} fill="#E2E8F0" rx={0.6} />
                            <text
                              x={px}
                              y={(py - 11 + cableY) / 2}
                              textAnchor="middle"
                              fontSize={7.8}
                              fontWeight="bold"
                              fill={ok ? '#4ADE80' : '#F87171'}
                            >
                              {clr.toFixed(2)}m
                            </text>
                          </g>
                        )}
                        {!isPole && !isRail && <circle cx={px} cy={py} r={3.4} fill="#FACC15" stroke="#0F172A" strokeWidth={1} />}
                        <text x={px} y={plotBottom + 14 + stagger} textAnchor="middle" fontSize={7.2} fontWeight="bold" fill="#E2E8F0">
                          {shortLbl}
                        </text>
                        <text x={px} y={plotBottom + 24 + stagger} textAnchor="middle" fontSize={6.5} fill="#94A3B8">
                          {`${p.distFromStartM.toFixed(1)}m | ${zStr}${prRow ? ` Z:${prRow.zenithDms}` : ''}`}
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })()}
          </svg>
        </div>

        {/* 3 Modos de Coleta */}
        {activeProfile && (
          <div className="rounded-xl border border-amber-500/40 bg-slate-950/50 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-black text-xs text-amber-300">
                  Pontos da Seção Transversal ({metrics.orderedPoints.length} pontos •{' '}
                  {metrics.rails.length} trilho{metrics.rails.length === 1 ? '' : 's'})
                </h4>
                <p className="text-[10px] opacity-75">
                  Edite nomes, adicione trilhos ou exclua livremente qualquer linha da seção.
                </p>
              </div>
              <div className="flex flex-wrap gap-1 text-[10px]">
                <button
                  type="button"
                  onClick={() => handleSwitchMode('GPS_RTK')}
                  className={`px-2 py-1 rounded font-bold border ${
                    activeProfile.inputMode === 'GPS_RTK'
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
                    activeProfile.inputMode === 'MANUAL'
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
                    activeProfile.inputMode === 'TOTAL_STATION_PRORDR'
                      ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                      : 'border-slate-700'
                  }`}
                >
                  Estação Total (PRORDR)
                </button>
              </div>
            </div>

            {activeProfile.inputMode === 'TOTAL_STATION_PRORDR' ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs items-end">
                  <div>
                    <label className="text-[10px] font-bold opacity-75">Estação</label>
                    <input
                      type="text"
                      value={activeProfile.stationCode ?? 'E0'}
                      onChange={(e) =>
                        updateActiveProfile((p) => ({ ...p, stationCode: e.target.value }))
                      }
                      className={`mt-0.5 font-mono ${inputCls}`}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold opacity-75">Cota Est. (m)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={activeProfile.stationElevationM ?? defaultElev}
                      onChange={(e) =>
                        updateActiveProfile((p) => ({
                          ...p,
                          stationElevationM: Number(e.target.value) || 0,
                        }))
                      }
                      className={`mt-0.5 font-mono ${inputCls}`}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold opacity-75">HI (m)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={activeProfile.stationInstrumentHeightM ?? 1.5}
                      onChange={(e) =>
                        updateActiveProfile((p) => ({
                          ...p,
                          stationInstrumentHeightM: Number(e.target.value) || 0,
                        }))
                      }
                      className={`mt-0.5 font-mono ${inputCls}`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddPrordrRow('TRILHO')}
                    className="px-2 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-300 font-bold text-[10px] flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    Trilho
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddPrordrRow('CUSTOM')}
                    className="px-2 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 font-bold text-[10px] flex items-center justify-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    Visada
                  </button>
                  <button
                    type="button"
                    onClick={handleRestoreDefaultPrordr}
                    className="px-2 py-1.5 rounded-lg border border-slate-600 text-[10px] font-bold flex items-center justify-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Padrão
                  </button>
                </div>

                <div className="space-y-2">
                  {(activeProfile.prordrRows ?? []).map((row) => {
                    const calc = computeRailwayPrordrRow(
                      row,
                      activeProfile.stationElevationM ?? defaultElev,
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
                          <div className="col-span-2 sm:col-span-2 min-w-0">
                            <label className="block truncate leading-tight opacity-70">Visado / Descrição</label>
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
                              onChange={(e) => {
                                const nextKind = e.target.value as 'RE' | 'VANTE';
                                const absDh = Math.abs(calc.horizontalDistM);
                                handleUpdatePrordrRow(row.id, {
                                  sightKind: nextKind,
                                  signedDistFromStationM:
                                    nextKind === 'RE' ? -absDh : absDh,
                                  hzDms:
                                    nextKind === 'RE' ? "00°00'" : row.hzDms,
                                });
                              }}
                              className={`mt-0.5 ${inputCls}`}
                            >
                              <option value="RE">Ré</option>
                              <option value="VANTE">Vante</option>
                            </select>
                          </div>
                          <div className="min-w-0">
                            <label className="block truncate leading-tight opacity-70">Papel</label>
                            <select
                              value={row.role}
                              onChange={(e) =>
                                handleUpdatePrordrRow(row.id, {
                                  role: e.target.value as RailwayProfilePointRole,
                                })
                              }
                              className={`mt-0.5 ${inputCls}`}
                            >
                              {Object.entries(RAILWAY_ROLE_LABELS).map(([k, lbl]) => (
                                <option key={k} value={k}>
                                  {lbl}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                          <div className="min-w-0">
                            <label className="block truncate leading-tight font-bold text-amber-300">DH / Dist. (m)</label>
                            <input
                              type="number"
                              step="0.1"
                              value={calc.signedDistFromStationM}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                const safeV = Number.isFinite(v) ? v : 0;
                                handleUpdatePrordrRow(row.id, {
                                  horizontalDistM: Math.abs(safeV),
                                  signedDistFromStationM: safeV,
                                  sightKind: safeV < 0 ? 'RE' : 'VANTE',
                                  hzDms: safeV < 0 ? "00°00'" : row.hzDms,
                                  fsM: row.fmM,
                                  fiM: row.fmM,
                                });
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
                            <label className="block truncate leading-tight font-bold text-sky-300">FM (m)</label>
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
                            <label className="block truncate leading-tight opacity-70">Cabo Inf. (m)</label>
                            <input
                              type="number"
                              step="0.1"
                              value={row.lowestCableHeightM ?? ''}
                              placeholder="Opcional"
                              onChange={(e) =>
                                handleUpdatePrordrRow(row.id, {
                                  lowestCableHeightM:
                                    e.target.value === ''
                                      ? undefined
                                      : Number(e.target.value),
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
                    onClick={handleAddRail}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-300 font-bold text-[11px] flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    + Adicionar Trilho
                  </button>
                  <button
                    type="button"
                    onClick={handleAddSectionPoint}
                    className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 border border-sky-500/50 text-sky-300 font-bold text-[11px] flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    + Adicionar Ponto / Seção
                  </button>
                  <button
                    type="button"
                    onClick={handleRestoreDefaultPoints}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-600 font-bold text-[11px] flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restaurar Padrão
                  </button>
                </div>

                <div className="space-y-1.5">
                  {activeProfile.points.map((pt) => {
                    const railEval = metrics.rails.find((r) => r.point.id === pt.id);
                    return (
                      <div
                        key={pt.id}
                        className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[11px] grid grid-cols-2 sm:grid-cols-12 gap-1.5 items-end"
                      >
                        <div className="col-span-2 sm:col-span-3">
                          <label className="text-[9px] opacity-70">Nome / Descrição</label>
                          <input
                            type="text"
                            value={pt.label}
                            onChange={(e) =>
                              handleUpdatePoint(pt.id, { label: e.target.value })
                            }
                            className={`mt-0.5 font-bold ${
                              pt.role === 'TRILHO' ? 'text-amber-300' : ''
                            } ${inputCls}`}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-[9px] opacity-70">Tipo</label>
                          <select
                            value={pt.role}
                            onChange={(e) =>
                              handleUpdatePoint(pt.id, {
                                role: e.target.value as RailwayProfilePointRole,
                              })
                            }
                            className={`mt-0.5 ${inputCls}`}
                          >
                            {Object.entries(RAILWAY_ROLE_LABELS).map(([k, lbl]) => (
                              <option key={k} value={k}>
                                {lbl}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-[9px] opacity-70">Dist. (m)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={pt.distFromStartM}
                            onChange={(e) =>
                              handleUpdatePoint(pt.id, {
                                distFromStartM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-[9px] opacity-70">Cota Z (m)</label>
                          <input
                            type="number"
                            step="0.01"
                            value={pt.elevationM}
                            onChange={(e) =>
                              handleUpdatePoint(pt.id, {
                                elevationM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="sm:col-span-1">
                          <label className="text-[9px] opacity-70">Cabo (m)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={pt.lowestCableHeightM ?? ''}
                            placeholder="-"
                            onChange={(e) =>
                              handleUpdatePoint(pt.id, {
                                lowestCableHeightM:
                                  e.target.value === ''
                                    ? undefined
                                    : Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-2 flex items-center justify-end gap-1">
                          {railEval && (
                            <span
                              className={`px-1.5 py-1 rounded text-[9px] font-black ${
                                railEval.isCompliant
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {railEval.clearanceM.toFixed(1)}m
                            </span>
                          )}
                          {telemetry && (
                            <button
                              type="button"
                              onClick={() => handleCaptureGpsPoint(pt.id)}
                              className="p-1.5 rounded bg-sky-500 text-slate-950 font-black"
                              title="Capturar GPS"
                            >
                              <Crosshair className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeletePoint(pt.id)}
                            className="p-1.5 rounded border border-rose-500/40 text-rose-400"
                            title="Excluir linha"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {activeProfile.points.length === 0 && (
                    <p className="text-center text-xs opacity-60 py-3">
                      Todos os pontos foram excluídos. Use "+ Adicionar Trilho", "+ Adicionar Ponto / Seção" ou "Restaurar Padrão".
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <div>
          <label className="font-bold text-xs opacity-75">Notas Técnicas</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex: Faixa ferroviária bitola métrica, solicitação de travessia aérea..."
            className={`mt-1 ${inputCls}`}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5"
          >
            {editingId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {editingId ? 'Atualizar Travessia Ferrovia' : 'Salvar Travessia Ferrovia'}
          </button>
          <button
            type="button"
            disabled={busyPdfId === 'DRAFT'}
            onClick={() => void handleExportPdf(buildDraftRecord())}
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 font-black text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            Exportar Relatório Ferrovia (PDF)
          </button>
        </div>
      </form>

      {/* Lista de Travessias Ferroviárias Salvas */}
      <div className="space-y-2">
        {records.map((rec) => {
          const totalRails = rec.profiles.reduce(
            (acc, p) => acc + p.points.filter((pt) => pt.role === 'TRILHO').length,
            0,
          );
          return (
            <div
              key={rec.id}
              className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${cardBg}`}
            >
              <div>
                <div className="font-black text-sm flex flex-wrap items-center gap-2">
                  <span>{rec.railwayName}</span>
                  <span className="font-mono text-[11px] opacity-75">
                    {rec.concessionaire}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono">
                    {rec.profiles.length} perfil(is) • {totalRails} trilho(s)
                  </span>
                </div>
                <p className="text-[11px] opacity-80 mt-0.5">
                  Km: {rec.kmLocation || '-'} | Faixa: {rec.domainStripWidthM}m | Ângulo:{' '}
                  {rec.crossingAngleDeg}°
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
            Nenhuma travessia de Ferrovia registrada neste serviço.
          </p>
        )}
      </div>
    </div>
  );
};
