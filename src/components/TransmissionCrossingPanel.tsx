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
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  LiveTelemetry,
  LtPrordrSightRow,
  LtTrackPoint,
  Project,
  SurveyPoint,
  TransmissionCrossingRecord,
  WeatherSnapshot,
} from '../types/models';
import { utmDistanceM } from '../lib/coords';
import { formatDegToDm, maskAngleDmInput } from '../lib/prordrTacheometry';
import {
  buildLtTrackPointsFromPrordr,
  computeLtPrordrSightRow,
  computeLtThreeTrackMetrics,
  computeMinLtClearanceM,
  createDefaultLtPrordrRows,
  createDefaultLtTrackPoints,
  derivePrordrStadiaPatchFromDist,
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

type LtInputMode = 'GPS_RTK' | 'MANUAL' | 'TOTAL_STATION_PRORDR';

function ensureTrackId(pt: LtTrackPoint, idx: number): LtTrackPoint {
  return pt.id ? pt : { ...pt, id: `lt-track-${pt.order}-${pt.role.toLowerCase()}-${idx}` };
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
  const defaultLat = telemetry?.lat ?? project.centerLat;
  const defaultLng = telemetry?.lng ?? project.centerLng;
  const defaultElev = telemetry?.elevation ?? points[0]?.elevation ?? 850;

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

  // Vínculo Rede de Distribuição × Linhas de Transmissão (LT)
  const [distOriginPointId, setDistOriginPointId] = useState<string>('');
  const [distDestinationPointId, setDistDestinationPointId] = useState<string>('');
  const [ltPointIds, setLtPointIds] = useState<string[]>([]);
  const [linkedPointIds, setLinkedPointIds] = useState<string[]>([]);

  // Modo de Coleta + Estação Total (PRORDR)
  const [trackInputMode, setTrackInputMode] = useState<LtInputMode>('MANUAL');
  const [stationCode, setStationCode] = useState<string>('E0');
  const [stationElevationM, setStationElevationM] = useState<number>(
    Number(defaultElev.toFixed(2)),
  );
  const [stationInstrumentHeightM, setStationInstrumentHeightM] = useState<number>(1.5);
  const [prordrRows, setPrordrRows] = useState<LtPrordrSightRow[]>(() =>
    createDefaultLtPrordrRows({
      stationCode: 'E0',
      stationElevationM: defaultElev,
      instrumentHeightM: 1.5,
      ltLowerCableHeightM: 14.5,
      distCableHeightM: 9.8,
    }),
  );

  const [ltTrackPoints, setLtTrackPoints] = useState<LtTrackPoint[]>(() =>
    createDefaultLtTrackPoints({
      ltLowerCableHeightM: 14.5,
      distCableHeightM: 9.8,
      ltStripWidthM: 20,
      centerLat: defaultLat,
      centerLng: defaultLng,
      utmZone: project.utmZone,
      utmHemisphere: project.utmHemisphere,
      baseElevM: defaultElev,
    }).map(ensureTrackId),
  );
  const [notes, setNotes] = useState('');
  const [busyPdfId, setBusyPdfId] = useState<string | null>(null);

  const originPoint = useMemo(
    () => points.find((p) => p.id === distOriginPointId),
    [points, distOriginPointId],
  );
  const destPoint = useMemo(
    () => points.find((p) => p.id === distDestinationPointId),
    [points, distDestinationPointId],
  );
  const selectedLtPoints = useMemo(() => {
    const idSet = new Set(ltPointIds);
    return points.filter((p) => idSet.has(p.id));
  }, [points, ltPointIds]);

  const spanDistM = useMemo(() => {
    if (!originPoint || !destPoint) return null;
    return Number(utmDistanceM(originPoint, destPoint).toFixed(2));
  }, [originPoint, destPoint]);

  const netLinkLabel = `${originPoint?.code ?? '-'} → ${destPoint?.code ?? '-'}`;
  const ltCodesLabel = selectedLtPoints.map((p) => p.code).join(', ') || '-';

  const effectiveTracks = useMemo(() => {
    if (trackInputMode === 'TOTAL_STATION_PRORDR') {
      return buildLtTrackPointsFromPrordr({
        rows: prordrRows,
        stationElevationM,
        centerLat: originPoint?.lat ?? defaultLat,
        centerLng: originPoint?.lng ?? defaultLng,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
      });
    }
    return ltTrackPoints;
  }, [
    trackInputMode,
    prordrRows,
    stationElevationM,
    ltTrackPoints,
    originPoint,
    defaultLat,
    defaultLng,
    project.utmZone,
    project.utmHemisphere,
  ]);

  const trackMetrics = useMemo(
    () => computeLtThreeTrackMetrics(effectiveTracks, ltVoltageKv, distNetworkType),
    [effectiveTracks, ltVoltageKv, distNetworkType],
  );
  const minRequiredClearanceM = useMemo(
    () => computeMinLtClearanceM(ltVoltageKv, distNetworkType),
    [ltVoltageKv, distNetworkType],
  );
  const actualClearanceM =
    trackMetrics.orderedTracks.length > 0
      ? trackMetrics.minActualClearanceM
      : Number((ltLowerCableHeightM - distCableHeightM).toFixed(2));
  const isCompliant = actualClearanceM >= minRequiredClearanceM;

  const updateTrackPointById = (
    targetId: string,
    patch: Partial<LtTrackPoint>,
  ) => {
    setLtTrackPoints((prev) =>
      prev.map((t, idx) => {
        const item = ensureTrackId(t, idx);
        if (item.id !== targetId) return item;
        const next = { ...item, ...patch };
        return {
          ...next,
          verticalClearanceM: Number(
            (next.ltCableHeightM - next.distCableHeightM).toFixed(2),
          ),
        };
      }),
    );
  };

  const handleDeleteTrackPoint = (targetId: string) => {
    setLtTrackPoints((prev) =>
      prev
        .map(ensureTrackId)
        .filter((t) => t.id !== targetId)
        .map((t, idx) => ({ ...t, order: idx + 1 })),
    );
  };

  const handleAddTrackPoint = () => {
    setLtTrackPoints((prev) => {
      const normalized = prev.map(ensureTrackId);
      const last = normalized[normalized.length - 1];
      const nextDist = last ? Number((last.distFromTrack1M + 6).toFixed(2)) : 0;
      const newOrder = normalized.length + 1;
      const basePt: LtTrackPoint = {
        id: `lt-custom-${Date.now()}-${newOrder}`,
        role: 'CUSTOM',
        order: newOrder,
        label: `Cabo / Faixa ${newOrder}`,
        lat: last?.lat ?? Number(defaultLat.toFixed(7)),
        lng: last?.lng ?? Number(defaultLng.toFixed(7)),
        easting: last?.easting ?? 0,
        northing: last?.northing ?? 0,
        elevationM: last?.elevationM ?? Number(defaultElev.toFixed(2)),
        distFromTrack1M: nextDist,
        ltCableHeightM: last?.ltCableHeightM ?? ltLowerCableHeightM,
        distCableHeightM: last?.distCableHeightM ?? distCableHeightM,
        verticalClearanceM: Number(
          ((last?.ltCableHeightM ?? ltLowerCableHeightM) -
            (last?.distCableHeightM ?? distCableHeightM)).toFixed(2),
        ),
        captureSource: trackInputMode === 'GPS_RTK' ? 'GPS_RTK' : 'MANUAL',
      };
      return [...normalized, basePt];
    });
  };

  const handleRestoreDefaultTracks = () => {
    setLtTrackPoints(
      createDefaultLtTrackPoints({
        ltLowerCableHeightM,
        distCableHeightM,
        ltStripWidthM,
        centerLat: originPoint?.lat ?? defaultLat,
        centerLng: originPoint?.lng ?? defaultLng,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
        baseElevM: originPoint?.elevation ?? defaultElev,
      }).map(ensureTrackId),
    );
  };

  const handleCaptureGpsTrack = (targetId: string) => {
    if (!telemetry) return;
    updateTrackPointById(targetId, {
      lat: Number(telemetry.lat.toFixed(7)),
      lng: Number(telemetry.lng.toFixed(7)),
      easting: Number(telemetry.easting.toFixed(3)),
      northing: Number(telemetry.northing.toFixed(3)),
      elevationM: Number(telemetry.elevation.toFixed(2)),
      captureSource: 'GPS_RTK',
    });
  };

  // --- Estação Total (PRORDR) Handlers ---
  const syncPrordrRow = (row: LtPrordrSightRow, elevOverride?: number): LtPrordrSightRow =>
    computeLtPrordrSightRow(row, elevOverride ?? stationElevationM);

  const handleUpdatePrordrRow = (
    rowId: string,
    patch: Partial<LtPrordrSightRow>,
  ) => {
    setPrordrRows((prev) =>
      prev.map((r) => (r.id === rowId ? syncPrordrRow({ ...r, ...patch }) : r)),
    );
  };

  const handleAddPrordrRow = () => {
    setPrordrRows((prev) => {
      const nextNum = prev.length + 1;
      const newRow: LtPrordrSightRow = {
        id: `lt-prordr-${Date.now()}-${nextNum}`,
        stationCode: stationCode.trim() || 'E0',
        instrumentHeightM: Number(stationInstrumentHeightM) || 1.5,
        targetCode: `Cabo LT ${nextNum}`,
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
        ltCableHeightM: Number(ltLowerCableHeightM) || 14.5,
        distCableHeightM: Number(distCableHeightM) || 9.8,
      };
      return [...prev, syncPrordrRow(newRow)];
    });
  };

  const handleDeletePrordrRow = (rowId: string) => {
    setPrordrRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleLoadDefaultPrordrFlow = () => {
    setPrordrRows(
      createDefaultLtPrordrRows({
        stationCode: stationCode.trim() || 'E0',
        stationElevationM,
        instrumentHeightM: stationInstrumentHeightM,
        ltLowerCableHeightM,
        distCableHeightM,
      }),
    );
  };

  const handleSwitchMode = (mode: LtInputMode) => {
    if (mode === 'TOTAL_STATION_PRORDR' && prordrRows.length === 0) {
      setPrordrRows(
        createDefaultLtPrordrRows({
          stationCode: stationCode.trim() || 'E0',
          stationElevationM,
          instrumentHeightM: stationInstrumentHeightM,
          ltLowerCableHeightM,
          distCableHeightM,
        }),
      );
    }
    setTrackInputMode(mode);
  };

  const resetForm = (isNewCrossing = false) => {
    const seq = isNewCrossing ? records.length + 1 : 1;
    setEditingId(null);
    setLtName(
      isNewCrossing && records.length > 0
        ? `LT 138 kV — Travessia ${seq}`
        : 'LT 138 kV CEMIG',
    );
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
    setDistOriginPointId('');
    setDistDestinationPointId('');
    setLtPointIds([]);
    setLinkedPointIds([]);
    setTrackInputMode('MANUAL');
    setStationCode('E0');
    setStationElevationM(Number(defaultElev.toFixed(2)));
    setStationInstrumentHeightM(1.5);
    setPrordrRows(
      createDefaultLtPrordrRows({
        stationCode: 'E0',
        stationElevationM: defaultElev,
        instrumentHeightM: 1.5,
        ltLowerCableHeightM: 14.5,
        distCableHeightM: 9.8,
      }),
    );
    setLtTrackPoints(
      createDefaultLtTrackPoints({
        ltLowerCableHeightM: 14.5,
        distCableHeightM: 9.8,
        ltStripWidthM: 20,
        centerLat: defaultLat,
        centerLng: defaultLng,
        utmZone: project.utmZone,
        utmHemisphere: project.utmHemisphere,
        baseElevM: defaultElev,
      }).map(ensureTrackId),
    );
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
    setDistOriginPointId(rec.distOriginPointId ?? '');
    setDistDestinationPointId(rec.distDestinationPointId ?? '');
    setLtPointIds(rec.ltPointIds ?? []);
    setLinkedPointIds(rec.linkedPointIds ?? []);
    setTrackInputMode(rec.trackInputMode ?? 'MANUAL');
    setStationCode(rec.stationCode ?? 'E0');
    setStationElevationM(rec.stationElevationM ?? Number(defaultElev.toFixed(2)));
    setStationInstrumentHeightM(rec.stationInstrumentHeightM ?? 1.5);
    setPrordrRows(
      rec.prordrRows && rec.prordrRows.length > 0
        ? rec.prordrRows.map((r) =>
            computeLtPrordrSightRow(r, rec.stationElevationM ?? defaultElev),
          )
        : createDefaultLtPrordrRows({
            stationCode: rec.stationCode ?? 'E0',
            stationElevationM: rec.stationElevationM ?? defaultElev,
            instrumentHeightM: rec.stationInstrumentHeightM ?? 1.5,
            ltLowerCableHeightM: rec.ltLowerCableHeightM,
            distCableHeightM: rec.distCableHeightM,
          }),
    );
    setLtTrackPoints(
      Array.isArray(rec.ltTrackPoints)
        ? rec.ltTrackPoints.map(ensureTrackId)
        : createDefaultLtTrackPoints({
            ltLowerCableHeightM: rec.ltLowerCableHeightM,
            distCableHeightM: rec.distCableHeightM,
            ltStripWidthM: rec.ltStripWidthM ?? 20,
            centerLat: defaultLat,
            centerLng: defaultLng,
            utmZone: project.utmZone,
            utmHemisphere: project.utmHemisphere,
          }).map(ensureTrackId),
    );
    setNotes(rec.notes ?? '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const existing = records.find((r) => r.id === editingId);
    const mergedLinkedIds = Array.from(
      new Set([
        ...(distOriginPointId ? [distOriginPointId] : []),
        ...(distDestinationPointId ? [distDestinationPointId] : []),
        ...ltPointIds,
        ...linkedPointIds,
      ]),
    );
    const minTrackLtH =
      trackMetrics.orderedTracks.length > 0
        ? Math.min(...trackMetrics.orderedTracks.map((t) => t.ltCableHeightM))
        : Number(ltLowerCableHeightM) || 0;
    const computedPrordrRows =
      trackInputMode === 'TOTAL_STATION_PRORDR'
        ? prordrRows.map((r) => computeLtPrordrSightRow(r, stationElevationM))
        : prordrRows;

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
      distOriginPointId: distOriginPointId || undefined,
      distDestinationPointId: distDestinationPointId || undefined,
      ltPointIds,
      trackInputMode,
      stationCode: stationCode.trim() || 'E0',
      stationElevationM: Number(stationElevationM) || 0,
      stationInstrumentHeightM: Number(stationInstrumentHeightM) || 1.5,
      prordrRows: computedPrordrRows,
      ltLowerCableHeightM: minTrackLtH,
      distCableHeightM: Number(distCableHeightM) || 0,
      crossingAngleDeg: Number(crossingAngleDeg) || 90,
      towerDistLeftM: Number(towerDistLeftM) || 0,
      towerDistRightM: Number(towerDistRightM) || 0,
      hasGrounding,
      hasGuyWire,
      minRequiredClearanceM,
      actualClearanceM,
      isCompliant,
      linkedPointIds: mergedLinkedIds,
      notes: notes.trim(),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await onSaveRecord(rec);
    resetForm(false);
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

        {/* Múltiplas Travessias — Seletor rápido */}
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
                  {rec.ltName} ({rec.ltVoltageKv}kV)
                </button>
              );
            })}
          </div>
        )}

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

        {/* Vínculo Explícito Rede de Distribuição × Pontos da LT */}
        <div className="rounded-xl border border-sky-500/40 bg-slate-950/50 p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-black text-sky-300 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" />
              Vínculo Rede de Distribuição × Linhas de Transmissão (LT)
            </span>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-900 border border-slate-700">
              Vão Rede: <strong className="text-sky-300">{netLinkLabel}</strong>
              {spanDistM !== null ? ` (${spanDistM.toFixed(2)} m)` : ''} | LT:{' '}
              <strong className="text-amber-300">{ltCodesLabel}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="font-bold opacity-75">Poste Origem (Rede Dist.)</label>
              <select
                value={distOriginPointId}
                onChange={(e) => setDistOriginPointId(e.target.value)}
                className={`mt-1 ${inputCls}`}
              >
                <option value="">— Selecione o poste de origem —</option>
                {points.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.code}
                    {pt.structureMt ? ` (${pt.structureMt})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold opacity-75">Poste Destino (Rede Dist.)</label>
              <select
                value={distDestinationPointId}
                onChange={(e) => setDistDestinationPointId(e.target.value)}
                className={`mt-1 ${inputCls}`}
              >
                <option value="">— Selecione o poste de destino —</option>
                {points.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.code}
                    {pt.structureMt ? ` (${pt.structureMt})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {points.length > 0 && (
            <div className="space-y-1">
              <span className="font-bold opacity-75 block">
                Pontos cadastrados que são a Linha de Transmissão (LT) ({ltPointIds.length} selecionado{ltPointIds.length === 1 ? '' : 's'}):
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1">
                {points.map((pt) => {
                  const selected = ltPointIds.includes(pt.id);
                  return (
                    <button
                      key={`lt-pt-${pt.id}`}
                      type="button"
                      onClick={() =>
                        setLtPointIds((prev) =>
                          selected ? prev.filter((id) => id !== pt.id) : [...prev, pt.id],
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

        {/* Live Compliance + Dynamic Vertical Janela LT SVG */}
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
            </div>
            <div className="font-mono text-[10px] sm:text-[11px] flex flex-wrap items-center gap-3">
              <span className="text-sky-300">
                Rede: <strong>{netLinkLabel}</strong>
              </span>
              <span className="text-amber-300">
                Pontos LT: <strong>{ltCodesLabel}</strong>
              </span>
              <span>
                Folga Mín.:{' '}
                <strong className={isCompliant ? 'text-emerald-300' : 'text-rose-300'}>
                  {actualClearanceM.toFixed(2)} m
                </strong>
              </span>
              <span>
                Exigido ({ltVoltageKv} kV):{' '}
                <strong className="text-amber-300">
                  {minRequiredClearanceM.toFixed(2)} m
                </strong>
              </span>
            </div>
          </div>

          <svg viewBox="0 0 460 150" className="w-full h-36">
            {(() => {
              const tracks = [...trackMetrics.orderedTracks].sort(
                (a, b) => a.distFromTrack1M - b.distFromTrack1M,
              );
              const groundY = 122;
              if (tracks.length === 0) {
                return (
                  <g>
                    <line x1={20} y1={groundY} x2={440} y2={groundY} stroke="#64748B" strokeWidth={1.8} />
                    <text x={230} y={76} textAnchor="middle" fontSize={10} fill="#94A3B8">
                      Nenhum cabo/faixa adicionado — use "+ Adicionar Cabo / Faixa"
                    </text>
                  </g>
                );
              }
              const minD = tracks[0].distFromTrack1M;
              const maxD = tracks[tracks.length - 1].distFromTrack1M;
              const spanD = Math.max(0.1, maxD - minD);
              const toX = (d: number) =>
                tracks.length === 1 || Math.abs(maxD - minD) < 0.01
                  ? 230
                  : 82 + ((d - minD) / spanD) * 296;
              const maxH = Math.max(
                20,
                ...tracks.map((t) => Math.max(t.ltCableHeightM, t.distCableHeightM) + 4),
              );
              const toY = (hM: number) => groundY - (hM / maxH) * 96;
              const firstDistY = toY(tracks[0].distCableHeightM);
              const lastDistY = toY(tracks[tracks.length - 1].distCableHeightM);
              return (
                <g>
                  <line x1={20} y1={groundY} x2={440} y2={groundY} stroke="#64748B" strokeWidth={1.8} />
                  {/* Postes Origem e Destino da Rede */}
                  <line x1={42} y1={firstDistY} x2={42} y2={groundY} stroke="#38BDF8" strokeWidth={3} />
                  <line x1={418} y1={lastDistY} x2={418} y2={groundY} stroke="#38BDF8" strokeWidth={3} />
                  <text x={42} y={Math.max(12, firstDistY - 5)} textAnchor="middle" fontSize={7.5} fontWeight="bold" fill="#38BDF8">
                    {originPoint?.code || 'Origem'}
                  </text>
                  <text x={418} y={Math.max(12, lastDistY - 5)} textAnchor="middle" fontSize={7.5} fontWeight="bold" fill="#38BDF8">
                    {destPoint?.code || 'Destino'}
                  </text>
                  {/* Linha da Rede de Distribuição */}
                  {tracks.length === 1 ? (
                    <line x1={42} y1={firstDistY} x2={418} y2={firstDistY} stroke="#38BDF8" strokeWidth={2.2} />
                  ) : (
                    <>
                      <line x1={42} y1={firstDistY} x2={toX(tracks[0].distFromTrack1M)} y2={firstDistY} stroke="#38BDF8" strokeWidth={2.2} />
                      {tracks.slice(1).map((t, i) => (
                        <line
                          key={`dist-seg-${t.id ?? i}`}
                          x1={toX(tracks[i].distFromTrack1M)}
                          y1={toY(tracks[i].distCableHeightM)}
                          x2={toX(t.distFromTrack1M)}
                          y2={toY(t.distCableHeightM)}
                          stroke="#38BDF8"
                          strokeWidth={2.2}
                        />
                      ))}
                      <line x1={toX(tracks[tracks.length - 1].distFromTrack1M)} y1={lastDistY} x2={418} y2={lastDistY} stroke="#38BDF8" strokeWidth={2.2} />
                    </>
                  )}
                  {/* Cabos / Faixas LT */}
                  {tracks.map((t, idx) => {
                    const px = toX(t.distFromTrack1M);
                    const yLt = toY(t.ltCableHeightM);
                    const yDist = toY(t.distCableHeightM);
                    const ok = t.verticalClearanceM >= minRequiredClearanceM;
                    const shortLbl = t.label.length > 14 ? `${t.label.slice(0, 12)}…` : t.label;
                    return (
                      <g key={t.id ?? idx}>
                        <line
                          x1={px}
                          y1={yLt}
                          x2={px}
                          y2={yDist}
                          stroke={ok ? '#22C55E' : '#EF4444'}
                          strokeWidth={2}
                          strokeDasharray="3 2"
                        />
                        <circle cx={px} cy={yLt} r={4} fill="#F59E0B" />
                        <text x={px} y={Math.max(11, yLt - 6)} textAnchor="middle" fontSize={7.2} fontWeight="bold" fill="#FACC15">
                          {t.ltCableHeightM.toFixed(1)}m
                        </text>
                        <text x={px} y={(yLt + yDist) / 2 + 2} textAnchor="middle" fontSize={7} fontWeight="bold" fill={ok ? '#4ADE80' : '#F87171'}>
                          ΔV {t.verticalClearanceM.toFixed(2)}m
                        </text>
                        <text x={px} y={groundY + 11} textAnchor="middle" fontSize={6.8} fill="#CBD5E1">
                          {shortLbl}
                        </text>
                        <text x={px} y={groundY + 20} textAnchor="middle" fontSize={6.3} fill="#94A3B8">
                          {t.distFromTrack1M.toFixed(2)}m
                        </text>
                      </g>
                    );
                  })}
                </g>
              );
            })()}
          </svg>
        </div>

        {/* Postes Adjacentes Extras */}
        {points.length > 0 && (
          <div className="text-xs space-y-1">
            <span className="font-bold opacity-75 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-sky-400" />
              Postes Adjacentes / Ancoragem Extras ({linkedPointIds.length} selecionados):
            </span>
            <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto p-1">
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

        {/* Coleta nas Faixas / Cabos da LT (GPS/RTK, Manual ou Estação Total PRORDR) */}
        <div className="rounded-xl border border-amber-500/40 bg-slate-950/50 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-black text-xs text-amber-300">
                Cabos / Faixas da LT ({trackMetrics.orderedTracks.length} linha{trackMetrics.orderedTracks.length === 1 ? '' : 's'})
              </h4>
              <p className="text-[10px] opacity-75">
                Edite nomes, adicione ou exclua livremente qualquer faixa — inclusive as 3 padrão.
              </p>
            </div>
            <div className="flex flex-wrap gap-1 text-[10px]">
              <button
                type="button"
                onClick={() => handleSwitchMode('GPS_RTK')}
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
                onClick={() => handleSwitchMode('MANUAL')}
                className={`px-2 py-1 rounded font-bold border ${
                  trackInputMode === 'MANUAL'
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
                  trackInputMode === 'TOTAL_STATION_PRORDR'
                    ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                    : 'border-slate-700'
                }`}
              >
                Estação Total (PRORDR)
              </button>
            </div>
          </div>

          {trackInputMode === 'TOTAL_STATION_PRORDR' ? (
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
                  const calc = computeLtPrordrSightRow(row, stationElevationM);
                  const dv = Number((calc.ltCableHeightM - calc.distCableHeightM).toFixed(2));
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
                          <label className="block truncate leading-tight opacity-70">Visado (Cabo / Faixa)</label>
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
                          <label className="block truncate leading-tight opacity-70">Cabo LT (m)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={row.ltCableHeightM}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                ltCableHeightM: Number(e.target.value),
                              })
                            }
                            className={`mt-0.5 font-mono ${inputCls}`}
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block truncate leading-tight opacity-70">Rede Dist. (m)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={row.distCableHeightM}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, {
                                distCableHeightM: Number(e.target.value),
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
                  onClick={handleAddTrackPoint}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/50 text-amber-300 font-bold text-[11px] flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  + Adicionar Cabo / Faixa
                </button>
                <button
                  type="button"
                  onClick={handleRestoreDefaultTracks}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-600 font-bold text-[11px] flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  Restaurar 3 Faixas Padrão
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {trackMetrics.orderedTracks.map((tr, idx) => {
                  const rowId = ensureTrackId(tr, idx).id!;
                  const ok = tr.verticalClearanceM >= minRequiredClearanceM;
                  return (
                    <div
                      key={rowId}
                      className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[11px] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <input
                          type="text"
                          value={tr.label}
                          onChange={(e) =>
                            updateTrackPointById(rowId, { label: e.target.value })
                          }
                          className={`font-bold text-amber-300 ${inputCls}`}
                        />
                        {telemetry && (
                          <button
                            type="button"
                            onClick={() => handleCaptureGpsTrack(rowId)}
                            className="px-2 py-1 rounded bg-sky-500 text-slate-950 font-black text-[10px] flex items-center gap-0.5 shrink-0"
                            title="Capturar GPS"
                          >
                            <Crosshair className="w-3 h-3" />
                            GPS
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteTrackPoint(rowId)}
                          className="p-1 rounded border border-rose-500/40 text-rose-400 shrink-0"
                          title="Excluir faixa/cabo"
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
                            value={tr.distFromTrack1M}
                            onChange={(e) =>
                              updateTrackPointById(rowId, {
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
                              updateTrackPointById(rowId, {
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
                              updateTrackPointById(rowId, {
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
                              updateTrackPointById(rowId, {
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
                {trackMetrics.orderedTracks.length === 0 && (
                  <p className="md:col-span-3 text-center text-xs opacity-60 py-3">
                    Todas as faixas foram removidas. Use "+ Adicionar Cabo / Faixa" ou "Restaurar 3 Faixas Padrão".
                  </p>
                )}
              </div>
            </div>
          )}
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
        {records.map((rec) => {
          const recOrigin = points.find((p) => p.id === rec.distOriginPointId)?.code;
          const recDest = points.find((p) => p.id === rec.distDestinationPointId)?.code;
          const recLtCodes = points
            .filter((p) => (rec.ltPointIds ?? []).includes(p.id))
            .map((p) => p.code)
            .join(', ');
          const modeLabel =
            rec.trackInputMode === 'TOTAL_STATION_PRORDR'
              ? 'PRORDR'
              : rec.trackInputMode === 'GPS_RTK'
                ? 'GPS/RTK'
                : 'Manual';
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
                  <span>{rec.ltName}</span>
                  <span className="font-mono text-[11px] opacity-75">
                    {rec.ltVoltageKv} kV
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono">
                    {modeLabel} • {rec.ltTrackPoints?.length ?? 3} faixa(s)
                  </span>
                </div>
                <p className="text-[11px] opacity-80 mt-0.5">
                  {recOrigin || recDest ? `Rede: ${recOrigin ?? '-'} → ${recDest ?? '-'} | ` : ''}
                  {recLtCodes ? `LT: ${recLtCodes} | ` : ''}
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
          );
        })}
        {records.length === 0 && (
          <p className="text-xs opacity-60 text-center py-4">
            Nenhuma travessia de Linha de Transmissão registrada neste serviço.
          </p>
        )}
      </div>
    </div>
  );
};
