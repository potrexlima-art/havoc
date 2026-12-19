import React, { useMemo, useState } from 'react';
import {
  Crosshair,
  FileDown,
  MapPin,
  Plus,
  RotateCcw,
  Route,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  HighwayOccupationRecord,
  HighwayProfileInputMode,
  HighwayProfilePoint,
  HighwayPrordrSightRow,
  HighwayTransversalProfile,
  LiveTelemetry,
  Project,
  SurveyPoint,
  WeatherSnapshot,
} from '../types/models';
import {
  buildHighwayProfilePointsFromPrordr,
  buildLongitudinalProfileFromPoints,
  computeHighwayCrossingMetrics,
  computeHighwayPrordrSightRow,
  createDefaultHighwayProfilePoints,
  createDefaultHighwayPrordrRows,
  derivePrordrStadiaPatchFromDist,
  resolveRecordTransversalProfiles,
  generateHighwayOccupationPdfBlob,
} from '../lib/engineeringProfiles';
import { maskAngleDmInput } from '../lib/prordrTacheometry';
import { generateCrossingDossierPdfBlob } from '../lib/exporters/crossingDossierPdfExporter';
import type { ExportBundle } from '../lib/exporters/types';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
} from '../lib/exporters/exportFileHelper';
import { utmDistanceM } from '../lib/coords';

interface HighwayOccupationPanelProps {
  project: Project;
  points: SurveyPoint[];
  records: HighwayOccupationRecord[];
  sunlightMode: boolean;
  telemetry?: LiveTelemetry;
  bundle?: ExportBundle;
  weather?: WeatherSnapshot;
  onSaveRecord: (rec: HighwayOccupationRecord) => Promise<void>;
  onDeleteRecord: (id: string) => Promise<void>;
}

export const HighwayOccupationPanel: React.FC<HighwayOccupationPanelProps> = ({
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
  const [highwayName, setHighwayName] = useState('MG-050');
  const [authority, setAuthority] = useState<HighwayOccupationRecord['authority']>('DER-MG');
  const [concessionaire, setConcessionaire] = useState('DER-MG / Concessionária');
  const [kmStart, setKmStart] = useState('12+400');
  const [kmEnd, setKmEnd] = useState('12+850');
  const [roadWidthM, setRoadWidthM] = useState<number>(7.2);
  const [shoulderWidthM, setShoulderWidthM] = useState<number>(2.0);
  const [domainStripWidthM, setDomainStripWidthM] = useState<number>(40);
  const [occupationLengthM, setOccupationLengthM] = useState<number>(150);
  const [side, setSide] = useState<HighwayOccupationRecord['side']>('DIREITO');
  const [axisOffsetM, setAxisOffsetM] = useState<number>(16.5);
  const [cableSagM, setCableSagM] = useState<number>(0.85);
  const [minRequiredRoadClearanceM, setMinRequiredRoadClearanceM] =
    useState<number>(7.0);
  const [profileInputMode, setProfileInputMode] = useState<'GPS_RTK' | 'MANUAL'>(
    'MANUAL',
  );
  const makeDefaultProfile = (
    idx: number,
    overrides?: Partial<HighwayTransversalProfile>,
  ): HighwayTransversalProfile => {
    const id = `hprof-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
    const baseElev = telemetry?.elevation ?? points[0]?.elevation ?? 850;
    return {
      id,
      name: `Perfil Transversal ${idx}`,
      linkedPointIds: [],
      inputMode: 'MANUAL',
      cableSagM: 0.85,
      minRequiredRoadClearanceM: 7.0,
      stationCode: 'E0 (Poste)',
      stationElevationM: Number(baseElev.toFixed(2)),
      stationInstrumentHeightM: 1.5,
      stationCableHeightM: 9.5,
      points: createDefaultHighwayProfilePoints({
        roadWidthM: 7.2,
        shoulderWidthM: 2.0,
        domainStripWidthM: 40,
        centerLat: telemetry?.lat ?? project.centerLat,
        centerLng: telemetry?.lng ?? project.centerLng,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
        baseElevM: baseElev,
      }),
      ...overrides,
    };
  };

  const [transversalProfiles, setTransversalProfiles] = useState<
    HighwayTransversalProfile[]
  >(() => [makeDefaultProfile(1)]);
  const [activeProfileId, setActiveProfileId] = useState<string>(
    () => transversalProfiles[0]?.id ?? '',
  );
  const [linkedPointIds, setLinkedPointIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [busyPdfId, setBusyPdfId] = useState<string | null>(null);

  const activeProfile = useMemo(
    () =>
      transversalProfiles.find((p) => p.id === activeProfileId) ??
      transversalProfiles[0],
    [transversalProfiles, activeProfileId],
  );

  const profileSourcePoints = useMemo(() => {
    if (linkedPointIds.length >= 2) {
      return points.filter((p) => linkedPointIds.includes(p.id));
    }
    return points;
  }, [points, linkedPointIds]);

  const elevationProfile = useMemo(
    () => buildLongitudinalProfileFromPoints(profileSourcePoints),
    [profileSourcePoints],
  );

  const crossingMetrics = useMemo(
    () =>
      computeHighwayCrossingMetrics(
        activeProfile?.points ?? [],
        activeProfile?.cableSagM ?? cableSagM,
        activeProfile?.minRequiredRoadClearanceM ?? minRequiredRoadClearanceM,
      ),
    [activeProfile, cableSagM, minRequiredRoadClearanceM],
  );

  const updateActiveProfile = (
    updater: (prof: HighwayTransversalProfile) => HighwayTransversalProfile,
  ) => {
    if (!activeProfile) return;
    setTransversalProfiles((prev) =>
      prev.map((p) => (p.id === activeProfile.id ? updater(p) : p)),
    );
  };

  const getPointKey = (pt: HighwayProfilePoint, idx: number) =>
    pt.id ?? `${pt.role}-${idx}`;

  const updateProfilePointById = (
    pointKey: string,
    patch: Partial<HighwayProfilePoint>,
  ) => {
    updateActiveProfile((prof) => ({
      ...prof,
      points: prof.points.map((p, idx) =>
        getPointKey(p, idx) === pointKey ? { ...p, ...patch } : p,
      ),
    }));
  };

  const deleteProfilePointById = (pointKey: string) => {
    updateActiveProfile((prof) => ({
      ...prof,
      points: prof.points
        .filter((p, idx) => getPointKey(p, idx) !== pointKey)
        .map((p, idx) => ({ ...p, order: idx + 1 })),
    }));
  };

  const handleAddCustomProfilePoint = () => {
    if (!activeProfile) return;
    const baseElev = telemetry?.elevation ?? points[0]?.elevation ?? 850;
    const lastDist =
      activeProfile.points.length > 0
        ? activeProfile.points[activeProfile.points.length - 1].distFromStartM
        : 0;
    const newPt: HighwayProfilePoint = {
      id: `hpt-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'CUSTOM',
      order: activeProfile.points.length + 1,
      label: `Ponto / Seção ${activeProfile.points.length + 1}`,
      lat: Number((telemetry?.lat ?? project.centerLat).toFixed(7)),
      lng: Number((telemetry?.lng ?? project.centerLng).toFixed(7)),
      easting: Number((telemetry?.easting ?? 0).toFixed(3)),
      northing: Number((telemetry?.northing ?? 0).toFixed(3)),
      elevationM: Number(baseElev.toFixed(2)),
      distFromStartM: Number((lastDist + 5).toFixed(2)),
      captureSource: activeProfile.inputMode,
    };
    updateActiveProfile((prof) => ({
      ...prof,
      points: [...prof.points, newPt],
    }));
  };

  const handleRestoreDefaultProfilePoints = () => {
    const baseElev = telemetry?.elevation ?? points[0]?.elevation ?? 850;
    const defaults = createDefaultHighwayProfilePoints({
      roadWidthM,
      shoulderWidthM,
      domainStripWidthM,
      centerLat: telemetry?.lat ?? project.centerLat,
      centerLng: telemetry?.lng ?? project.centerLng,
      utmZone: project.utmZone,
      utmHemisphere: project.utmHemisphere,
      baseElevM: baseElev,
    }).map((p, idx) => ({
      ...p,
      id: `hpt-def-${Date.now()}-${idx}`,
    }));
    updateActiveProfile((prof) => ({
      ...prof,
      inputMode: prof.inputMode === 'TOTAL_STATION_PRORDR' ? 'MANUAL' : prof.inputMode,
      points: defaults,
    }));
  };

  const handleCaptureGpsForPoint = (pointKey: string) => {
    if (!telemetry) return;
    updateProfilePointById(pointKey, {
      lat: Number(telemetry.lat.toFixed(7)),
      lng: Number(telemetry.lng.toFixed(7)),
      easting: Number(telemetry.easting.toFixed(3)),
      northing: Number(telemetry.northing.toFixed(3)),
      elevationM: Number(telemetry.elevation.toFixed(2)),
      captureSource: 'GPS_RTK',
    });
  };

  const syncProfileFromPrordr = (
    prof: HighwayTransversalProfile,
    nextRows: HighwayPrordrSightRow[],
    stationPatch?: {
      stationCode?: string;
      stationElevationM?: number;
      stationInstrumentHeightM?: number;
      stationCableHeightM?: number;
    },
  ): HighwayTransversalProfile => {
    const stationCode = stationPatch?.stationCode ?? prof.stationCode ?? 'E0 (Poste)';
    const stationElevationM =
      stationPatch?.stationElevationM ??
      prof.stationElevationM ??
      telemetry?.elevation ??
      points[0]?.elevation ??
      850;
    const stationInstrumentHeightM =
      stationPatch?.stationInstrumentHeightM ?? prof.stationInstrumentHeightM ?? 1.5;
    const stationCableHeightM =
      stationPatch?.stationCableHeightM ?? prof.stationCableHeightM ?? 9.5;

    const recomputedRows = nextRows.map((r) =>
      computeHighwayPrordrSightRow(
        { ...r, stationCode: r.stationCode || stationCode },
        stationElevationM,
      ),
    );
    const derivedPoints = buildHighwayProfilePointsFromPrordr(recomputedRows, {
      stationCode,
      stationElevationM,
      stationCableHeightM,
      centerLat: telemetry?.lat ?? project.centerLat,
      centerLng: telemetry?.lng ?? project.centerLng,
      utmZone: project.utmZone,
      utmHemisphere: project.utmHemisphere,
    });
    return {
      ...prof,
      stationCode,
      stationElevationM,
      stationInstrumentHeightM,
      stationCableHeightM,
      prordrRows: recomputedRows,
      points: derivedPoints,
    };
  };

  const handleSwitchProfileInputMode = (nextMode: HighwayProfileInputMode) => {
    if (!activeProfile) return;
    if (nextMode === 'TOTAL_STATION_PRORDR') {
      updateActiveProfile((prof) => {
        const baseElev =
          prof.stationElevationM ?? telemetry?.elevation ?? points[0]?.elevation ?? 850;
        const hi = prof.stationInstrumentHeightM ?? 1.5;
        const stCode = prof.stationCode || 'E0 (Poste)';
        const rows =
          prof.prordrRows && prof.prordrRows.length > 0
            ? prof.prordrRows
            : createDefaultHighwayPrordrRows({
                stationCode: stCode,
                instrumentHeightM: hi,
                stationElevationM: baseElev,
                roadWidthM,
                shoulderWidthM,
                domainStripWidthM,
              });
        return syncProfileFromPrordr(
          { ...prof, inputMode: 'TOTAL_STATION_PRORDR' },
          rows,
          {
            stationCode: stCode,
            stationElevationM: baseElev,
            stationInstrumentHeightM: hi,
          },
        );
      });
    } else {
      updateActiveProfile((prof) => ({ ...prof, inputMode: nextMode }));
    }
  };

  const handleLoadDefaultPrordrFlow = () => {
    if (!activeProfile) return;
    const baseElev =
      activeProfile.stationElevationM ??
      telemetry?.elevation ??
      points[0]?.elevation ??
      850;
    const hi = activeProfile.stationInstrumentHeightM ?? 1.5;
    const stCode = activeProfile.stationCode || 'E0 (Poste)';
    const rows = createDefaultHighwayPrordrRows({
      stationCode: stCode,
      instrumentHeightM: hi,
      stationElevationM: baseElev,
      roadWidthM,
      shoulderWidthM,
      domainStripWidthM,
    });
    updateActiveProfile((prof) => syncProfileFromPrordr(prof, rows));
  };

  const handleUpdatePrordrRow = (
    rowId: string,
    patch: Partial<HighwayPrordrSightRow>,
  ) => {
    updateActiveProfile((prof) => {
      const nextRows = (prof.prordrRows ?? []).map((r) =>
        r.id === rowId ? { ...r, ...patch } : r,
      );
      return syncProfileFromPrordr(prof, nextRows);
    });
  };

  const handleAddPrordrRow = () => {
    updateActiveProfile((prof) => {
      const hi = prof.stationInstrumentHeightM ?? 1.5;
      const stElev = prof.stationElevationM ?? 850;
      const newRow: HighwayPrordrSightRow = computeHighwayPrordrSightRow(
        {
          id: `pr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          stationCode: prof.stationCode || 'E0 (Poste)',
          instrumentHeightM: hi,
          targetCode: `Ponto ${(prof.prordrRows?.length ?? 0) + 1}`,
          sightKind: 'VANTE',
          hzDms: "180°00'",
          zenithDms: "90°00'",
          fsM: Number((hi + 0.05).toFixed(3)),
          fmM: hi,
          fiM: Number(Math.max(0, hi - 0.05).toFixed(3)),
          horizontalDistM: 10,
          signedDistFromStationM: 10,
          deltaZM: 0,
          elevationM: stElev,
        },
        stElev,
      );
      return syncProfileFromPrordr(prof, [...(prof.prordrRows ?? []), newRow]);
    });
  };

  const handleDeletePrordrRow = (rowId: string) => {
    updateActiveProfile((prof) => {
      const nextRows = (prof.prordrRows ?? []).filter((r) => r.id !== rowId);
      return syncProfileFromPrordr(prof, nextRows);
    });
  };

  const handleAddTransversalProfile = () => {
    const nextIdx = transversalProfiles.length + 1;
    const newProf = makeDefaultProfile(nextIdx);
    setTransversalProfiles((prev) => [...prev, newProf]);
    setActiveProfileId(newProf.id);
  };

  const handleDeleteTransversalProfile = (profileId: string) => {
    if (transversalProfiles.length <= 1) return;
    const remaining = transversalProfiles.filter((p) => p.id !== profileId);
    setTransversalProfiles(remaining);
    if (activeProfileId === profileId) {
      setActiveProfileId(remaining[0].id);
    }
  };

  const calcLinkedLengthM = () => {
    const src = [...profileSourcePoints].sort(
      (a, b) => a.sequenceNumber - b.sequenceNumber,
    );
    if (src.length < 2) return;
    let total = 0;
    for (let i = 1; i < src.length; i++) {
      total += utmDistanceM(src[i - 1], src[i]);
    }
    setOccupationLengthM(Number(total.toFixed(1)));
  };

  const resetForm = () => {
    setEditingId(null);
    setHighwayName('MG-050');
    setAuthority('DER-MG');
    setConcessionaire('DER-MG / Concessionária');
    setKmStart('12+400');
    setKmEnd('12+850');
    setRoadWidthM(7.2);
    setShoulderWidthM(2.0);
    setDomainStripWidthM(40);
    setOccupationLengthM(150);
    setSide('DIREITO');
    setAxisOffsetM(16.5);
    setCableSagM(0.85);
    setMinRequiredRoadClearanceM(7.0);
    const nextProf = makeDefaultProfile(1);
    setTransversalProfiles([nextProf]);
    setActiveProfileId(nextProf.id);
    setLinkedPointIds([]);
    setNotes('');
  };

  const handleLoadRecord = (rec: HighwayOccupationRecord) => {
    setEditingId(rec.id);
    setHighwayName(rec.highwayName);
    setAuthority(rec.authority);
    setConcessionaire(rec.concessionaire ?? rec.authority);
    setKmStart(rec.kmStart);
    setKmEnd(rec.kmEnd);
    setRoadWidthM(rec.roadWidthM);
    setShoulderWidthM(rec.shoulderWidthM);
    setDomainStripWidthM(rec.domainStripWidthM);
    setOccupationLengthM(rec.occupationLengthM);
    setSide(rec.side);
    setAxisOffsetM(rec.axisOffsetM);
    setCableSagM(rec.cableSagM ?? 0.85);
    setMinRequiredRoadClearanceM(rec.minRequiredRoadClearanceM ?? 7.0);
    const loadedProfiles = resolveRecordTransversalProfiles(rec, {
      centerLat: telemetry?.lat ?? project.centerLat,
      centerLng: telemetry?.lng ?? project.centerLng,
      utmZone: project.utmZone,
      utmHemisphere: project.utmHemisphere,
      baseElevM: telemetry?.elevation ?? points[0]?.elevation ?? 850,
    }).map((prof, pIdx) => ({
      ...prof,
      id: prof.id || `hprof-load-${pIdx}-${Date.now()}`,
      points: prof.points.map((pt, i) => ({
        ...pt,
        id: pt.id ?? `hpt-${pIdx}-${pt.role}-${i}`,
      })),
    }));
    setTransversalProfiles(loadedProfiles);
    setActiveProfileId(loadedProfiles[0]?.id ?? '');
    setLinkedPointIds(rec.linkedPointIds ?? []);
    setNotes(rec.notes ?? '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const existing = records.find((r) => r.id === editingId);
    const normalizedProfiles = transversalProfiles.map((prof) => {
      const m = computeHighwayCrossingMetrics(
        prof.points,
        prof.cableSagM,
        prof.minRequiredRoadClearanceM,
      );
      return {
        ...prof,
        points: m.orderedPoints,
      };
    });
    const primaryProfile = normalizedProfiles[0];
    const primaryMetrics = computeHighwayCrossingMetrics(
      primaryProfile?.points ?? [],
      primaryProfile?.cableSagM ?? cableSagM,
      primaryProfile?.minRequiredRoadClearanceM ?? minRequiredRoadClearanceM,
    );
    const mergedLinkedIds = Array.from(
      new Set([
        ...linkedPointIds,
        ...normalizedProfiles.flatMap((p) => p.linkedPointIds),
      ]),
    );
    const record: HighwayOccupationRecord = {
      id: editingId ?? `hwy-${Date.now()}`,
      projectId: project.id,
      highwayName: highwayName.trim() || 'Rodovia S/N',
      authority,
      concessionaire: concessionaire.trim() || authority,
      kmStart: kmStart.trim() || '0+000',
      kmEnd: kmEnd.trim() || '0+100',
      roadWidthM: Math.max(2, Number(roadWidthM) || 7),
      shoulderWidthM: Math.max(0, Number(shoulderWidthM) || 0),
      domainStripWidthM: Math.max(10, Number(domainStripWidthM) || 30),
      occupationLengthM: Math.max(1, Number(occupationLengthM) || 100),
      side,
      axisOffsetM: Number(axisOffsetM) || 0,
      crossingProfilePoints: primaryMetrics.orderedPoints,
      transversalProfiles: normalizedProfiles,
      cableSagM: primaryProfile?.cableSagM ?? cableSagM,
      axisClearanceM: primaryMetrics.axisClearanceM,
      minRequiredRoadClearanceM:
        primaryProfile?.minRequiredRoadClearanceM ?? minRequiredRoadClearanceM,
      isRoadClearanceCompliant: normalizedProfiles.every(
        (p) =>
          computeHighwayCrossingMetrics(
            p.points,
            p.cableSagM,
            p.minRequiredRoadClearanceM,
          ).isCompliant,
      ),
      linkedPointIds: mergedLinkedIds,
      notes: notes.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await onSaveRecord(record);
    resetForm();
  };

  const handleExportPdf = async (rec: HighwayOccupationRecord) => {
    setBusyPdfId(rec.id);
    try {
      const blob = generateHighwayOccupationPdfBlob(project, rec, points, weather);
      const filename = buildServiceExportFilename(
        project.name,
        `faixa_${rec.authority}_${rec.highwayName.replace(/[^a-zA-Z0-9]/g, '_')}`,
        'pdf',
      );
      await exportFileNativeOrWeb({
        filename,
        blob,
        mimeType: 'application/pdf',
        dialogTitle: `Exportar Ocupação de Faixa (${filename})`,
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
        highwayOccupations: records,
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

  const halfStrip = domainStripWidthM / 2;
  const insideDomain = Math.abs(axisOffsetM) <= halfStrip;

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/40 pb-2">
          <div className="flex items-center gap-2">
            <Route className="w-4 h-4 text-amber-400" />
            <h3 className="font-black text-sm">
              Ocupação de Faixa de Domínio Rodoviário (DER-MG / DNIT)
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

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
          <div>
            <label className="font-bold opacity-75">Rodovia / Via</label>
            <input
              type="text"
              value={highwayName}
              onChange={(e) => setHighwayName(e.target.value)}
              placeholder="Ex: MG-050, BR-262"
              className={`mt-1 ${inputCls}`}
              required
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Órgão Gestor</label>
            <select
              value={authority}
              onChange={(e) =>
                setAuthority(e.target.value as HighwayOccupationRecord['authority'])
              }
              className={`mt-1 ${inputCls}`}
            >
              <option value="DER-MG">DER-MG</option>
              <option value="DNIT">DNIT</option>
              <option value="MUNICIPAL">Faixa Municipal</option>
            </select>
          </div>
          <div>
            <label className="font-bold opacity-75">Concessionária Rod.</label>
            <input
              type="text"
              value={concessionaire}
              onChange={(e) => setConcessionaire(e.target.value)}
              placeholder="Ex: AB Nascentes, EPR..."
              className={`mt-1 ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">KM Inicial</label>
            <input
              type="text"
              value={kmStart}
              onChange={(e) => setKmStart(e.target.value)}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">KM Final</label>
            <input
              type="text"
              value={kmEnd}
              onChange={(e) => setKmEnd(e.target.value)}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
          <div>
            <label className="font-bold opacity-75">Pista (m)</label>
            <input
              type="number"
              step="0.1"
              value={roadWidthM}
              onChange={(e) => setRoadWidthM(Number(e.target.value))}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Acostamento (m)</label>
            <input
              type="number"
              step="0.1"
              value={shoulderWidthM}
              onChange={(e) => setShoulderWidthM(Number(e.target.value))}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Faixa Total (m)</label>
            <input
              type="number"
              step="1"
              value={domainStripWidthM}
              onChange={(e) => setDomainStripWidthM(Number(e.target.value))}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Afast. Eixo (m)</label>
            <input
              type="number"
              step="0.1"
              value={axisOffsetM}
              onChange={(e) => setAxisOffsetM(Number(e.target.value))}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
          <div>
            <label className="font-bold opacity-75">Lado</label>
            <select
              value={side}
              onChange={(e) =>
                setSide(e.target.value as HighwayOccupationRecord['side'])
              }
              className={`mt-1 ${inputCls}`}
            >
              <option value="DIREITO">Direito</option>
              <option value="ESQUERDO">Esquerdo</option>
              <option value="AMBOS">Ambos (Travessia)</option>
            </select>
          </div>
          <div>
            <label className="font-bold opacity-75 flex items-center justify-between">
              <span>Extensão (m)</span>
              <button
                type="button"
                onClick={calcLinkedLengthM}
                className="text-[10px] text-sky-400 underline"
              >
                Auto UTM
              </button>
            </label>
            <input
              type="number"
              step="0.1"
              value={occupationLengthM}
              onChange={(e) => setOccupationLengthM(Number(e.target.value))}
              className={`mt-1 font-mono ${inputCls}`}
            />
          </div>
        </div>

        {/* Cross-section preview (Seção Transversal da Faixa de Domínio) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
          <div className="rounded-xl border border-slate-700/60 bg-slate-950 p-2.5">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="font-bold text-amber-400">
                Seção Transversal da Faixa ({authority})
              </span>
              <span
                className={`px-2 py-0.5 rounded font-black text-[10px] ${
                  insideDomain
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-emerald-500/20 text-emerald-300'
                }`}
              >
                {insideDomain
                  ? 'DENTRO DA FAIXA DE DOMÍNIO (Requer ART/Projeto)'
                  : 'FORA DA FAIXA DE DOMÍNIO'}
              </span>
            </div>
            <svg viewBox="0 0 420 110" className="w-full h-28">
              {(() => {
                const maxSpan = Math.max(domainStripWidthM * 1.35, Math.abs(axisOffsetM) * 2.5, 45);
                const toX = (m: number) => 210 + (m / maxSpan) * 380;
                const dHalf = domainStripWidthM / 2;
                const rHalf = roadWidthM / 2;
                const sTotal = rHalf + shoulderWidthM;
                const poleM = side === 'ESQUERDO' ? -Math.abs(axisOffsetM) : Math.abs(axisOffsetM);
                return (
                  <g>
                    <line x1={10} y1={84} x2={410} y2={84} stroke="#475569" strokeWidth={1.5} />
                    {/* Domain strip limits */}
                    <line x1={toX(-dHalf)} y1={18} x2={toX(-dHalf)} y2={92} stroke="#EF4444" strokeWidth={1.5} strokeDasharray="4 3" />
                    <line x1={toX(dHalf)} y1={18} x2={toX(dHalf)} y2={92} stroke="#EF4444" strokeWidth={1.5} strokeDasharray="4 3" />
                    {/* Shoulders */}
                    <rect x={toX(-sTotal)} y={78} width={toX(sTotal) - toX(-sTotal)} height={6} fill="#64748B" />
                    {/* Roadway */}
                    <rect x={toX(-rHalf)} y={76} width={toX(rHalf) - toX(-rHalf)} height={8} fill="#1E293B" stroke="#94A3B8" strokeWidth={0.8} />
                    {/* Axis */}
                    <line x1={210} y1={24} x2={210} y2={92} stroke="#FACC15" strokeWidth={1} strokeDasharray="3 3" />
                    {/* Pole */}
                    <line x1={toX(poleM)} y1={28} x2={toX(poleM)} y2={84} stroke="#38BDF8" strokeWidth={3} />
                    <circle cx={toX(poleM)} cy={26} r={3.5} fill="#38BDF8" />
                    <text x={toX(poleM)} y={18} textAnchor="middle" fontSize={8} fontWeight="bold" fill="#38BDF8">
                      Poste ({poleM.toFixed(1)}m)
                    </text>
                    <text x={toX(-dHalf)} y={13} textAnchor="middle" fontSize={7.5} fill="#EF4444">
                      -{dHalf.toFixed(0)}m
                    </text>
                    <text x={toX(dHalf)} y={13} textAnchor="middle" fontSize={7.5} fill="#EF4444">
                      +{dHalf.toFixed(0)}m
                    </text>
                  </g>
                );
              })()}
            </svg>
          </div>

          {/* Longitudinal Elevation Profile from UTM points */}
          <div className="rounded-xl border border-slate-700/60 bg-slate-950 p-2.5">
            <div className="flex items-center justify-between text-[11px] mb-1">
              <span className="font-bold text-sky-400">
                Perfil Longitudinal Altimétrico ({elevationProfile.length} pontos)
              </span>
              <span className="font-mono text-[10px] opacity-75">
                {elevationProfile.length >= 2
                  ? `${elevationProfile[elevationProfile.length - 1].distM.toFixed(0)}m`
                  : 'Mín. 2 pontos'}
              </span>
            </div>
            <svg viewBox="0 0 420 110" className="w-full h-28">
              {elevationProfile.length >= 2 ? (
                (() => {
                  const maxD = Math.max(1, elevationProfile[elevationProfile.length - 1].distM);
                  const minZ = Math.min(...elevationProfile.map((p) => p.elevationM));
                  const maxZ = Math.max(...elevationProfile.map((p) => p.elevationM));
                  const spanZ = Math.max(1, maxZ - minZ);
                  const pts = elevationProfile
                    .map((p) => {
                      const x = 28 + (p.distM / maxD) * 368;
                      const y = 90 - ((p.elevationM - minZ) / spanZ) * 64;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <g>
                      <line x1={28} y1={90} x2={396} y2={90} stroke="#334155" strokeWidth={1} />
                      <polyline fill="none" stroke="#38BDF8" strokeWidth={2} points={pts} />
                      {elevationProfile.map((p, idx) => {
                        const x = 28 + (p.distM / maxD) * 368;
                        const y = 90 - ((p.elevationM - minZ) / spanZ) * 64;
                        return (
                          <g key={`ep-${idx}`}>
                            <circle cx={x} cy={y} r={2.5} fill="#FACC15" />
                            {(idx === 0 || idx === elevationProfile.length - 1 || elevationProfile.length <= 8) && (
                              <text x={x} y={Math.max(12, y - 5)} textAnchor="middle" fontSize={7.5} fill="#CBD5E1">
                                {p.code}
                              </text>
                            )}
                          </g>
                        );
                      })}
                      <text x={4} y={28} fontSize={7.5} fill="#94A3B8">{maxZ.toFixed(1)}m</text>
                      <text x={4} y={92} fontSize={7.5} fill="#94A3B8">{minZ.toFixed(1)}m</text>
                    </g>
                  );
                })()
              ) : (
                <text x={210} y={58} textAnchor="middle" fontSize={10} fill="#64748B">
                  Cadastre ao menos 2 pontos para exibir o perfil longitudinal
                </text>
              )}
            </svg>
          </div>
        </div>

        {points.length > 0 && (
          <div className="text-xs space-y-1">
            <span className="font-bold opacity-75 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-sky-400" />
              Postes na Faixa Rodoviária ({linkedPointIds.length} selecionados):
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
            Observações Técnicas / Condicionantes DER-DNIT
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex: Sinalização viária, drenagem existente, distância de cercas da faixa..."
            className={`mt-1 ${inputCls}`}
          />
        </div>

        {/* Múltiplos Perfis Transversais de Travessia Rodoviária */}
        <div className="rounded-xl border border-amber-500/40 bg-slate-950/50 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-black text-xs text-amber-300">
                Perfis Transversais da Travessia ({transversalProfiles.length})
              </h4>
              <p className="text-[10px] opacity-75">
                Edite ou exclua qualquer linha livremente • Suporta GPS/RTK, Manual e Estação Total (PRORDR)
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddTransversalProfile}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-300 font-black text-[10px] flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              + Adicionar Perfil Transversal
            </button>
          </div>

          {/* Abas de perfis transversais */}
          <div className="flex flex-wrap items-center gap-1.5">
            {transversalProfiles.map((prof) => {
              const isAct = prof.id === activeProfile?.id;
              return (
                <div key={prof.id} className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => setActiveProfileId(prof.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      isAct
                        ? 'bg-amber-500 text-slate-950 border-amber-300'
                        : 'border-slate-700 bg-slate-900/70 opacity-80'
                    }`}
                  >
                    {prof.name} ({prof.points.length})
                  </button>
                  {transversalProfiles.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteTransversalProfile(prof.id)}
                      className="p-1 rounded border border-rose-500/40 text-rose-400 hover:bg-rose-500/15"
                      title={`Excluir ${prof.name}`}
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
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold opacity-75">
                    Nome / Identificação deste Perfil
                  </label>
                  <input
                    type="text"
                    value={activeProfile.name}
                    onChange={(e) =>
                      updateActiveProfile((p) => ({ ...p, name: e.target.value }))
                    }
                    placeholder="Ex: Perfil km 12+450 (Travessia Principal)"
                    className={`mt-0.5 ${inputCls}`}
                  />
                </div>
                <div className="flex items-end gap-2">
                  <label className="flex-1 text-[10px] font-bold">
                    <span className="opacity-75">Flecha (m)</span>
                    <input
                      type="number"
                      step="0.05"
                      value={activeProfile.cableSagM}
                      onChange={(e) => {
                        const v = Number(e.target.value) || 0;
                        setCableSagM(v);
                        updateActiveProfile((p) => ({ ...p, cableSagM: v }));
                      }}
                      className={`mt-0.5 font-mono ${inputCls}`}
                    />
                  </label>
                  <label className="flex-1 text-[10px] font-bold">
                    <span className="opacity-75">Mín. (m)</span>
                    <input
                      type="number"
                      step="0.1"
                      value={activeProfile.minRequiredRoadClearanceM}
                      onChange={(e) => {
                        const v = Number(e.target.value) || 7;
                        setMinRequiredRoadClearanceM(v);
                        updateActiveProfile((p) => ({
                          ...p,
                          minRequiredRoadClearanceM: v,
                        }));
                      }}
                      className={`mt-0.5 font-mono ${inputCls}`}
                    />
                  </label>
                </div>
              </div>

              {/* Seleção múltipla de postes deste perfil */}
              {points.length > 0 && (
                <div className="text-[11px] space-y-1">
                  <span className="font-bold opacity-75 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-sky-400" />
                    Postes deste Perfil ({activeProfile.linkedPointIds.length} selecionados):
                  </span>
                  <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                    {points.map((pt) => {
                      const sel = activeProfile.linkedPointIds.includes(pt.id);
                      return (
                        <button
                          key={`${activeProfile.id}-${pt.id}`}
                          type="button"
                          onClick={() =>
                            updateActiveProfile((prof) => ({
                              ...prof,
                              linkedPointIds: sel
                                ? prof.linkedPointIds.filter((id) => id !== pt.id)
                                : [...prof.linkedPointIds, pt.id],
                            }))
                          }
                          className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${
                            sel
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

              {/* Seletor de Modo: GPS/RTK, Manual, Estação Total (PRORDR) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() => handleSwitchProfileInputMode('GPS_RTK')}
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
                    onClick={() => handleSwitchProfileInputMode('MANUAL')}
                    className={`px-2 py-1 rounded font-bold border ${
                      activeProfile.inputMode === 'MANUAL'
                        ? 'bg-amber-500 text-slate-950 border-amber-300'
                        : 'border-slate-700'
                    }`}
                  >
                    Manual (Escritório)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleSwitchProfileInputMode('TOTAL_STATION_PRORDR')
                    }
                    className={`px-2 py-1 rounded font-bold border ${
                      activeProfile.inputMode === 'TOTAL_STATION_PRORDR'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                        : 'border-slate-700'
                    }`}
                  >
                    Estação Total (PRORDR)
                  </button>
                </div>

                {activeProfile.inputMode !== 'TOTAL_STATION_PRORDR' && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <button
                      type="button"
                      onClick={handleAddCustomProfilePoint}
                      className="px-2 py-1 rounded bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 font-bold flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      + Adicionar Ponto / Seção
                    </button>
                    <button
                      type="button"
                      onClick={handleRestoreDefaultProfilePoints}
                      className="px-2 py-1 rounded border border-slate-700 text-slate-300 font-bold flex items-center gap-1 hover:border-amber-400"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restaurar Pontos Padrão
                    </button>
                  </div>
                )}
              </div>

              {/* Resumo de Conformidade */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px]">
                <span>
                  Altura Livre / Flecha sobre Eixo:{' '}
                  <b
                    className={
                      crossingMetrics.isCompliant ? 'text-emerald-400' : 'text-rose-400'
                    }
                  >
                    {crossingMetrics.axisClearanceM.toFixed(2)} m
                  </b>{' '}
                  (Mínimo: {crossingMetrics.minRequiredClearanceM.toFixed(2)} m)
                </span>
                <span
                  className={`px-2 py-0.5 rounded font-black text-[10px] ${
                    crossingMetrics.isCompliant
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  {crossingMetrics.isCompliant ? 'CONFORME' : 'ABAIXO DO MÍNIMO'}
                </span>
              </div>

              {/* Gráfico Dinâmico do Perfil Transversal */}
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
                <div className="flex items-center justify-between text-[10px] mb-1">
                  <span className="font-bold text-amber-300">
                    Gráfico Dinâmico — {activeProfile.name} ({crossingMetrics.orderedPoints.length} ponto(s))
                  </span>
                  <span className="font-mono opacity-75">
                    Largura: {crossingMetrics.totalSpanWidthM.toFixed(1)} m
                  </span>
                </div>
                <svg viewBox="0 0 460 120" className="w-full h-32">
                  {crossingMetrics.orderedPoints.length >= 2 ? (
                    (() => {
                      const pts = crossingMetrics.orderedPoints;
                      const ds = pts.map((p) => p.distFromStartM);
                      const minD = Math.min(...ds);
                      const maxD = Math.max(...ds);
                      const spanD = Math.max(1, maxD - minD);
                      const zVals = pts.map((p) => p.elevationM);
                      const cablePts = pts.filter(
                        (p) => typeof p.lowestCableHeightM === 'number',
                      );
                      const cableTops = cablePts.map(
                        (p) => p.elevationM + (p.lowestCableHeightM ?? 0),
                      );
                      const minZ = Math.min(...zVals) - 1;
                      const maxZ = Math.max(...zVals, ...cableTops, minZ + 4) + 1.5;
                      const spanZ = Math.max(4, maxZ - minZ);
                      const toX = (d: number) => 28 + ((d - minD) / spanD) * 404;
                      const toY = (z: number) => 94 - ((z - minZ) / spanZ) * 70;
                      const poly = pts
                        .map((p) => `${toX(p.distFromStartM).toFixed(1)},${toY(p.elevationM).toFixed(1)}`)
                        .join(' ');
                      const sup1 = cablePts[0];
                      const sup2 = cablePts.length >= 2 ? cablePts[cablePts.length - 1] : undefined;
                      const axisPt =
                        pts.find((p) => p.role === 'EIXO_RODOVIA') ??
                        pts.find((p) => p.label.toLowerCase().includes('eixo')) ??
                        pts[Math.floor(pts.length / 2)];
                      return (
                        <g>
                          <line x1={20} y1={94} x2={440} y2={94} stroke="#334155" strokeWidth={1} />
                          <polyline fill="none" stroke="#94A3B8" strokeWidth={2} points={poly} />
                          {cablePts.map((cp, ci) => {
                            const sx = toX(cp.distFromStartM);
                            return (
                              <line
                                key={`sup-${ci}`}
                                x1={sx}
                                y1={toY(cp.elevationM)}
                                x2={sx}
                                y2={toY(cp.elevationM + (cp.lowestCableHeightM ?? 0))}
                                stroke="#38BDF8"
                                strokeWidth={2.5}
                              />
                            );
                          })}
                          {sup1 && sup2 && sup1 !== sup2 && (
                            <polyline
                              fill="none"
                              stroke="#EF4444"
                              strokeWidth={1.8}
                              points={`${toX(sup1.distFromStartM)},${toY(sup1.elevationM + (sup1.lowestCableHeightM ?? 0))} ${toX(axisPt.distFromStartM)},${toY(crossingMetrics.cableElevAtAxisM)} ${toX(sup2.distFromStartM)},${toY(sup2.elevationM + (sup2.lowestCableHeightM ?? 0))}`}
                            />
                          )}
                          {pts.map((p, idx) => {
                            const px = toX(p.distFromStartM);
                            const py = toY(p.elevationM);
                            const shortLbl = p.label
                              .replace(/^\d+\.\s*/, '')
                              .replace(/^(Ré|Vante):\s*/, '')
                              .slice(0, 12);
                            return (
                              <g key={`gp-${p.id ?? idx}`}>
                                <circle cx={px} cy={py} r={3} fill="#FACC15" />
                                <text
                                  x={px}
                                  y={Math.max(11, py - 6)}
                                  textAnchor="middle"
                                  fontSize={6.5}
                                  fill="#E2E8F0"
                                >
                                  {idx + 1}. {shortLbl}
                                </text>
                                <text
                                  x={px}
                                  y={109}
                                  textAnchor="middle"
                                  fontSize={6.2}
                                  fill="#94A3B8"
                                >
                                  {p.distFromStartM.toFixed(1)}m
                                </text>
                              </g>
                            );
                          })}
                        </g>
                      );
                    })()
                  ) : (
                    <text x={230} y={62} textAnchor="middle" fontSize={10} fill="#64748B">
                      Mantenha ao menos 2 pontos para visualizar o gráfico transversal
                    </text>
                  )}
                </svg>
              </div>

              {/* Modo Estação Total (PRORDR Completo) */}
              {activeProfile.inputMode === 'TOTAL_STATION_PRORDR' ? (
                <div className="space-y-2.5">
                  <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/5 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-emerald-300">
                        Estação Total (E0 no Poste) — Ré atrás (dist. negativa) e Vantes à frente
                      </span>
                      <div className="flex flex-wrap gap-1.5 text-[10px]">
                        <button
                          type="button"
                          onClick={handleLoadDefaultPrordrFlow}
                          className="px-2 py-1 rounded border border-emerald-500/50 text-emerald-300 font-bold"
                        >
                          Carregar Fluxo E0 + Ré + Vantes
                        </button>
                        <button
                          type="button"
                          onClick={handleAddPrordrRow}
                          className="px-2 py-1 rounded bg-emerald-500 text-slate-950 font-black flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          + Adicionar Visada PRORDR
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
                      <div className="min-w-0">
                        <label className="block truncate leading-tight text-[9px] opacity-75">Estação (Ex: E0 / PT-001)</label>
                        <input
                          type="text"
                          value={activeProfile.stationCode ?? 'E0 (Poste)'}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateActiveProfile((prof) =>
                              syncProfileFromPrordr(prof, prof.prordrRows ?? [], {
                                stationCode: val,
                              }),
                            );
                          }}
                          className={`mt-0.5 ${inputCls}`}
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block truncate leading-tight text-[9px] opacity-75">HI Estação (m)</label>
                        <input
                          type="number"
                          step="0.001"
                          value={activeProfile.stationInstrumentHeightM ?? 1.5}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 1.5;
                            updateActiveProfile((prof) =>
                              syncProfileFromPrordr(
                                prof,
                                (prof.prordrRows ?? []).map((r) => ({
                                  ...r,
                                  instrumentHeightM: val,
                                })),
                                { stationInstrumentHeightM: val },
                              ),
                            );
                          }}
                          className={`mt-0.5 font-mono ${inputCls}`}
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block truncate leading-tight text-[9px] opacity-75">Cota Z Estação (m)</label>
                        <input
                          type="number"
                          step="0.01"
                          value={activeProfile.stationElevationM ?? 850}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            updateActiveProfile((prof) =>
                              syncProfileFromPrordr(prof, prof.prordrRows ?? [], {
                                stationElevationM: val,
                              }),
                            );
                          }}
                          className={`mt-0.5 font-mono ${inputCls}`}
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block truncate leading-tight text-[9px] opacity-75">Cabo Inf. Poste E0 (m)</label>
                        <input
                          type="number"
                          step="0.1"
                          value={activeProfile.stationCableHeightM ?? ''}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const val = raw === '' ? undefined : Number(raw);
                            updateActiveProfile((prof) =>
                              syncProfileFromPrordr(prof, prof.prordrRows ?? [], {
                                stationCableHeightM: val,
                              }),
                            );
                          }}
                          placeholder="Opcional"
                          className={`mt-0.5 font-mono ${inputCls}`}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {(activeProfile.prordrRows ?? []).map((row) => (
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
                              Dist: <b className="text-amber-300">{row.signedDistFromStationM.toFixed(2)}m</b>
                            </span>
                            <span className="whitespace-nowrap">
                              ΔZ: <b>{row.deltaZM.toFixed(3)}m</b>
                            </span>
                            <span className="whitespace-nowrap">
                              Z: <b className="text-emerald-400">{row.elevationM.toFixed(2)}m</b>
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
                                handleUpdatePrordrRow(row.id, {
                                  stationCode: e.target.value,
                                })
                              }
                              className={`mt-0.5 ${inputCls}`}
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
                            <label className="block truncate leading-tight opacity-70">Visado / Descrição</label>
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

                        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                          <div className="min-w-0">
                            <label className="block truncate leading-tight font-bold text-amber-300">Dist. (m)</label>
                            <input
                              type="number"
                              step="0.1"
                              value={row.signedDistFromStationM}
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
                              placeholder="00°00'"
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
                                  zenithDms: maskAngleDmInput(
                                    e.target.value,
                                    row.zenithDms,
                                  ),
                                })
                              }
                              placeholder="90°00'"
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
                                handleUpdatePrordrRow(row.id, {
                                  fsM: Number(e.target.value),
                                })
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
                                handleUpdatePrordrRow(row.id, {
                                  fmM: Number(e.target.value),
                                })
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
                                handleUpdatePrordrRow(row.id, {
                                  fiM: Number(e.target.value),
                                })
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
                              onChange={(e) =>
                                handleUpdatePrordrRow(row.id, {
                                  lowestCableHeightM:
                                    e.target.value === ''
                                      ? undefined
                                      : Number(e.target.value),
                                })
                              }
                              placeholder="Opcional"
                              className={`mt-0.5 font-mono ${inputCls}`}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                /* Modo GPS/RTK e Manual: edição e exclusão livre de todas as linhas */
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {activeProfile.points.map((pt, idx) => {
                    const ptKey = getPointKey(pt, idx);
                    return (
                      <div
                        key={ptKey}
                        className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[11px] space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <input
                            type="text"
                            value={pt.label}
                            onChange={(e) =>
                              updateProfilePointById(ptKey, {
                                label: e.target.value,
                              })
                            }
                            placeholder="Nome / descrição da seção"
                            className="flex-1 min-w-0 rounded border border-slate-700 bg-slate-950/70 px-2 py-1 text-[11px] font-bold text-sky-300"
                          />
                          {telemetry && (
                            <button
                              type="button"
                              onClick={() => handleCaptureGpsForPoint(ptKey)}
                              className="px-2 py-1 rounded bg-sky-500 text-slate-950 font-black text-[10px] flex items-center gap-1 shrink-0"
                            >
                              <Crosshair className="w-3 h-3" />
                              GPS
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => deleteProfilePointById(ptKey)}
                            className="p-1 rounded border border-rose-500/40 text-rose-400 hover:bg-rose-500/15 shrink-0"
                            title="Excluir ponto / seção"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <div>
                            <label className="text-[9px] opacity-70">Dist. (m)</label>
                            <input
                              type="number"
                              step="0.1"
                              value={pt.distFromStartM}
                              onChange={(e) =>
                                updateProfilePointById(ptKey, {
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
                              value={pt.elevationM}
                              onChange={(e) =>
                                updateProfilePointById(ptKey, {
                                  elevationM: Number(e.target.value),
                                })
                              }
                              className={`mt-0.5 font-mono ${inputCls}`}
                            />
                          </div>
                          <div>
                            <label className="text-[9px] opacity-70">Cabo Inf. (m)</label>
                            <input
                              type="number"
                              step="0.1"
                              value={pt.lowestCableHeightM ?? ''}
                              onChange={(e) =>
                                updateProfilePointById(ptKey, {
                                  lowestCableHeightM:
                                    e.target.value === ''
                                      ? undefined
                                      : Number(e.target.value),
                                })
                              }
                              placeholder="Opcional"
                              className={`mt-0.5 font-mono ${inputCls}`}
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={pt.poleCode ?? ''}
                            onChange={(e) =>
                              updateProfilePointById(ptKey, {
                                poleCode: e.target.value,
                              })
                            }
                            placeholder="Poste (opcional, ex: PT-001)"
                            className={inputCls}
                          />
                          <input
                            type="text"
                            value={pt.structureCode ?? ''}
                            onChange={(e) =>
                              updateProfilePointById(ptKey, {
                                structureCode: e.target.value,
                              })
                            }
                            placeholder="Estrutura (opcional, ex: N3)"
                            className={inputCls}
                          />
                        </div>
                      </div>
                    );
                  })}
                  {activeProfile.points.length === 0 && (
                    <div className="md:col-span-2 text-center text-[11px] opacity-65 py-4">
                      Nenhum ponto neste perfil. Clique em &quot;+ Adicionar Ponto / Seção&quot; ou &quot;Restaurar Pontos Padrão&quot;.
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5"
          >
            {editingId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {editingId ? 'Atualizar Ocupação de Faixa' : 'Registrar Ocupação de Faixa'}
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

      {/* Saved Highway Occupation List */}
      <div className="space-y-2">
        {records.map((rec) => (
          <div
            key={rec.id}
            className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${cardBg}`}
          >
            <div>
              <div className="font-black text-sm flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-400 text-[10px] font-black">
                  {rec.authority}
                </span>
                <span>{rec.highwayName}</span>
                <span className="font-mono text-[11px] opacity-75">
                  KM {rec.kmStart} → {rec.kmEnd}
                </span>
              </div>
              <p className="text-[11px] opacity-80 mt-0.5">
                Faixa: {rec.domainStripWidthM}m | Pista: {rec.roadWidthM}m | Afast. Eixo: {rec.axisOffsetM}m ({rec.side}) | Extensão: {rec.occupationLengthM.toFixed(1)}m | Postes: {rec.linkedPointIds.length}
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
                {busyPdfId === rec.id ? 'Gerando...' : 'PDF Faixa'}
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
            Nenhuma ocupação de faixa rodoviária registrada neste serviço.
          </p>
        )}
      </div>
    </div>
  );
};
