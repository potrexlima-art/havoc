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
import { derivePrordrStadiaPatchFromDist } from '../lib/engineeringProfiles';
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
        fsM: 1.56,
        fmM: 1.5,
        fiM: 1.44,
        horizontalDistM: 0,
        signedDistFromStationM: 0,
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

          <svg viewBox="0 0 460 165" className="w-full h-40">
            {(() => {
              const pts = metrics.orderedPoints;
              const plotTop = 18;
              const plotBottom = 132;
              if (pts.length === 0) {
                return (
                  <g>
                    <line x1={20} y1={plotBottom} x2={440} y2={plotBottom} stroke="#64748B" strokeWidth={1.6} />
                    <text x={230} y={80} textAnchor="middle" fontSize={10} fill="#94A3B8">
                      Nenhum ponto mantido — use "+ Adicionar Trilho" ou "+ Adicionar Ponto / Seção"
                    </text>
                  </g>
                );
              }
              const minD = pts[0].distFromStartM;
              const maxD = pts[pts.length - 1].distFromStartM;
              const spanD = Math.max(0.1, maxD - minD);
              const allZ = pts.map((p) => p.elevationM);
              if (metrics.supportStart && metrics.supportEnd) {
                allZ.push(
                  metrics.cableElevAtDist(metrics.supportStart.distFromStartM),
                  metrics.cableElevAtDist(metrics.supportEnd.distFromStartM),
                  metrics.cableElevAtDist(
                    (metrics.supportStart.distFromStartM + metrics.supportEnd.distFromStartM) / 2,
                  ),
                );
              }
              const minZ = Math.min(...allZ) - 1.5;
              const maxZ = Math.max(...allZ) + 2.0;
              const spanZ = Math.max(1.0, maxZ - minZ);
              const toX = (d: number) =>
                pts.length === 1 || Math.abs(maxD - minD) < 0.01
                  ? 230
                  : 32 + ((d - minD) / spanD) * 396;
              const toY = (z: number) =>
                plotBottom - ((z - minZ) / spanZ) * (plotBottom - plotTop);

              // Terreno
              const terrainPath = pts
                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.distFromStartM).toFixed(1)} ${toY(p.elevationM).toFixed(1)}`)
                .join(' ');

              // Cabo catenária
              let cablePath = '';
              if (
                metrics.supportStart &&
                metrics.supportEnd &&
                metrics.supportStart.id !== metrics.supportEnd.id
              ) {
                const dA = metrics.supportStart.distFromStartM;
                const dB = metrics.supportEnd.distFromStartM;
                const steps = 20;
                const segs: string[] = [];
                for (let s = 0; s <= steps; s += 1) {
                  const d = dA + (s / steps) * (dB - dA);
                  segs.push(
                    `${s === 0 ? 'M' : 'L'} ${toX(d).toFixed(1)} ${toY(metrics.cableElevAtDist(d)).toFixed(1)}`,
                  );
                }
                cablePath = segs.join(' ');
              }

              return (
                <g>
                  <path d={terrainPath} fill="none" stroke="#94A3B8" strokeWidth={2} />
                  {cablePath && (
                    <path d={cablePath} fill="none" stroke="#38BDF8" strokeWidth={2.4} />
                  )}
                  {pts.map((p) => {
                    const px = toX(p.distFromStartM);
                    const py = toY(p.elevationM);
                    const isPole =
                      p.role === 'POSTE_LADO_1' ||
                      p.role === 'POSTE_LADO_2' ||
                      typeof p.lowestCableHeightM === 'number';
                    const isRail = p.role === 'TRILHO';
                    const cableY = toY(metrics.cableElevAtDist(p.distFromStartM));
                    const clr = Number(
                      (metrics.cableElevAtDist(p.distFromStartM) - p.elevationM).toFixed(2),
                    );
                    const ok = clr >= metrics.minRequiredRailClearanceM;
                    const shortLbl = p.label.length > 12 ? `${p.label.slice(0, 10)}…` : p.label;

                    return (
                      <g key={p.id}>
                        {isPole && (
                          <line x1={px} y1={py} x2={px} y2={cableY} stroke="#E2E8F0" strokeWidth={3} />
                        )}
                        {isRail && (
                          <>
                            <line
                              x1={px}
                              y1={py}
                              x2={px}
                              y2={cableY}
                              stroke={ok ? '#22C55E' : '#EF4444'}
                              strokeWidth={1.6}
                              strokeDasharray="3 2"
                            />
                            <rect x={px - 4} y={py - 6} width={8} height={6} fill="#F59E0B" rx={1} />
                            <text
                              x={px}
                              y={(py + cableY) / 2}
                              textAnchor="middle"
                              fontSize={6.5}
                              fontWeight="bold"
                              fill={ok ? '#4ADE80' : '#F87171'}
                            >
                              {clr.toFixed(1)}m
                            </text>
                          </>
                        )}
                        {!isPole && !isRail && <circle cx={px} cy={py} r={3} fill="#CBD5E1" />}
                        <text x={px} y={plotBottom + 12} textAnchor="middle" fontSize={6.2} fill="#CBD5E1">
                          {shortLbl}
                        </text>
                        <text x={px} y={plotBottom + 20} textAnchor="middle" fontSize={5.8} fill="#94A3B8">
                          {p.distFromStartM.toFixed(1)}m
                        </text>
                        <text x={px} y={plotBottom + 28} textAnchor="middle" fontSize={5.4} fill="#64748B">
                          Z:{p.elevationM.toFixed(1)}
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

                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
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
