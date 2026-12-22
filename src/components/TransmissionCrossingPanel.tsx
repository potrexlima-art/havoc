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
  computePoleFreeMountingHeightM,
  createDefaultLtPrordrRows,
  createDefaultLtTrackPoints,
  generateTransmissionCrossingPdfBlob,
  resolveLtLongitudinalPoles,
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
  const [ltName, setLtName] = useState('LT 138 kV');
  const [concessionaire, setConcessionaire] = useState('Transmissora');
  const [ltGroups, setLtGroups] = useState<Array<{ id: string; name: string; voltageKv: 69 | 138 | 230 | 345 | 500 }>>([
    { id: 'LT-1', name: 'LT 138 kV', voltageKv: 138 },
  ]);
  const [extraPolePointIds, setExtraPolePointIds] = useState<string[]>([]);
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
  const [distPrevPointId, setDistPrevPointId] = useState<string>('');
  const [distNextPointId, setDistNextPointId] = useState<string>('');
  const [distHeightCalculatedFromPole, setDistHeightCalculatedFromPole] = useState<boolean>(false);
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

  const longitudinalPoles = useMemo(
    () =>
      resolveLtLongitudinalPoles(
        {
          distPrevPointId: distPrevPointId || undefined,
          distOriginPointId: distOriginPointId || undefined,
          distDestinationPointId: distDestinationPointId || undefined,
          distNextPointId: distNextPointId || undefined,
          ltPointIds,
          distCableHeightM,
          distHeightCalculatedFromPole,
          ltTrackPoints: trackMetrics.orderedTracks,
        },
        points,
      ),
    [
      distPrevPointId,
      distOriginPointId,
      distDestinationPointId,
      distNextPointId,
      ltPointIds,
      distCableHeightM,
      distHeightCalculatedFromPole,
      trackMetrics.orderedTracks,
      points,
    ],
  );

  const propagateDistCableHeight = (nextHeightM: number) => {
    const safeH = Number.isFinite(nextHeightM) ? Number(nextHeightM.toFixed(2)) : 0;
    setDistCableHeightM(safeH);
    setLtTrackPoints((prev) =>
      prev.map((t, idx) => {
        const item = ensureTrackId(t, idx);
        return {
          ...item,
          distCableHeightM: safeH,
          verticalClearanceM: Number((item.ltCableHeightM - safeH).toFixed(2)),
        };
      }),
    );
    setPrordrRows((prev) =>
      prev.map((r) =>
        computeLtPrordrSightRow({ ...r, distCableHeightM: safeH }, stationElevationM),
      ),
    );
  };

  const applyPoleDerivedDistHeight = (nextOriginId: string, nextDestId: string) => {
    const oPt = points.find((p) => p.id === nextOriginId);
    const dPt = points.find((p) => p.id === nextDestId);
    const oH = Number(oPt?.poleHeightM ?? 0);
    const dH = Number(dPt?.poleHeightM ?? 0);
    const nominalL = Number.isFinite(oH) && oH > 0 ? oH : Number.isFinite(dH) && dH > 0 ? dH : 0;
    if (nominalL > 0) {
      const freeH = computePoleFreeMountingHeightM(nominalL);
      propagateDistCableHeight(freeH);
      setDistHeightCalculatedFromPole(true);
    }
  };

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
      const phaseCount = prev.filter((r) => r.sightKind !== 'RE').length;
      const nextPhase = phaseCount + 1;
      const activeGroup = ltGroups[0]?.id ?? 'LT-1';
      const newRow: LtPrordrSightRow = {
        id: `lt-prordr-${Date.now()}-${nextPhase}`,
        stationCode: stationCode.trim() || 'E0',
        instrumentHeightM: Number(stationInstrumentHeightM) || 1.5,
        targetCode: `${nextPhase}ª Fase ${activeGroup}`,
        sightKind: 'VANTE',
        ltGroup: activeGroup,
        description: `${nextPhase}ª Fase ${activeGroup}`,
        hzDms: formatDegToDm(180),
        zenithDms: formatDegToDm(90),
        fsM: 1.5,
        fmM: 1.5,
        fiM: 1.5,
        horizontalDistM: 10,
        signedDistFromStationM: 10,
        deltaZM: 0,
        elevationM: stationElevationM,
        ltCableHeightM: Number(ltLowerCableHeightM) || 14.5,
        distCableHeightM: Number(distCableHeightM) || 9.8,
      };
      return [...prev, syncPrordrRow(newRow)];
    });
  };

  const handleAddLtGroup = () => {
    setLtGroups((prev) => {
      const idx = prev.length + 1;
      return [...prev, { id: `LT-${idx}`, name: `LT-${idx} (${ltVoltageKv} kV)`, voltageKv: ltVoltageKv }];
    });
  };

  const handleDeletePrordrRow = (rowId: string) => {
    setPrordrRows((prev) => prev.filter((r) => r.id !== rowId));
  };

  const handleLoadDefaultPrordrFlow = () => {
    setPrordrRows(
      createDefaultLtPrordrRows({
        stationCode: stationCode.trim() || 'E0',
        prevPoleCode: points.find((p) => p.id === distPrevPointId)?.code || longitudinalPoles.prev.code,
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
        : 'LT 138 kV',
    );
    setConcessionaire('Transmissora');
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
    setDistPrevPointId('');
    setDistNextPointId('');
    setDistHeightCalculatedFromPole(false);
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
    setDistPrevPointId(rec.distPrevPointId ?? '');
    setDistNextPointId(rec.distNextPointId ?? '');
    setDistHeightCalculatedFromPole(Boolean(rec.distHeightCalculatedFromPole));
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
      ltGroups,
      extraPolePointIds,
      distPrevPointId: distPrevPointId || undefined,
      distNextPointId: distNextPointId || undefined,
      distHeightCalculatedFromPole,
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
              placeholder="Ex: LT 138 kV"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <div>
              <label className="font-bold opacity-75">Poste Anterior / Ré (Auto)</label>
              <select
                value={distPrevPointId}
                onChange={(e) => setDistPrevPointId(e.target.value)}
                className={`mt-1 ${inputCls}`}
              >
                <option value="">
                  Auto ({longitudinalPoles.prev.code} — {longitudinalPoles.prev.nominalHeightM} m)
                </option>
                {points.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.code}
                    {pt.poleHeightM ? ` — ${pt.poleHeightM} m` : ''}
                    {pt.structureMt ? ` (${pt.structureMt})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold opacity-75">Poste Origem (E0 — 0,00 m)</label>
              <select
                value={distOriginPointId}
                onChange={(e) => {
                  const val = e.target.value;
                  setDistOriginPointId(val);
                  applyPoleDerivedDistHeight(val, distDestinationPointId);
                }}
                className={`mt-1 ${inputCls}`}
              >
                <option value="">— Selecione o poste de origem —</option>
                {points.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.code}
                    {pt.poleHeightM ? ` — ${pt.poleHeightM} m` : ''}
                    {pt.structureMt ? ` (${pt.structureMt})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold opacity-75">Poste Destino (Rede Dist.)</label>
              <select
                value={distDestinationPointId}
                onChange={(e) => {
                  const val = e.target.value;
                  setDistDestinationPointId(val);
                  applyPoleDerivedDistHeight(distOriginPointId, val);
                }}
                className={`mt-1 ${inputCls}`}
              >
                <option value="">— Selecione o poste de destino —</option>
                {points.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.code}
                    {pt.poleHeightM ? ` — ${pt.poleHeightM} m` : ''}
                    {pt.structureMt ? ` (${pt.structureMt})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold opacity-75">Poste Posterior (Auto)</label>
              <select
                value={distNextPointId}
                onChange={(e) => setDistNextPointId(e.target.value)}
                className={`mt-1 ${inputCls}`}
              >
                <option value="">
                  Auto ({longitudinalPoles.next.code} — {longitudinalPoles.next.nominalHeightM} m)
                </option>
                {points.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.code}
                    {pt.poleHeightM ? ` — ${pt.poleHeightM} m` : ''}
                    {pt.structureMt ? ` (${pt.structureMt})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {points.length > 0 && (
            <div className="space-y-1">
              <span className="font-bold opacity-75 block">
                Postes adjacentes extras (ex.: PT-004, PT-005...) ({extraPolePointIds.length} selecionado{extraPolePointIds.length === 1 ? '' : 's'}):
              </span>
              <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto p-1">
                {points.map((pt) => {
                  const selected = extraPolePointIds.includes(pt.id);
                  return (
                    <button
                      key={`extra-${pt.id}`}
                      type="button"
                      onClick={() =>
                        setExtraPolePointIds((prev) =>
                          prev.includes(pt.id)
                            ? prev.filter((id) => id !== pt.id)
                            : [...prev, pt.id],
                        )
                      }
                      className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${
                        selected
                          ? 'bg-sky-500 text-slate-950 border-sky-300'
                          : 'border-slate-700 bg-slate-950/50 text-slate-300'
                      }`}
                    >
                      {pt.code}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold opacity-75 text-[10px]">Linhas de Transmissão (LTs):</span>
            {ltGroups.map((g) => (
              <span
                key={g.id}
                className="px-2 py-0.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10px] font-bold"
              >
                {g.id} ({g.voltageKv} kV)
              </span>
            ))}
            <button
              type="button"
              onClick={handleAddLtGroup}
              className="px-2 py-0.5 rounded-md border border-emerald-500/50 bg-emerald-500/15 text-emerald-300 text-[10px] font-bold"
            >
              + Adicionar LT
            </button>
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
            <label className="font-bold opacity-75">
              Altura Rede Dist. (m)*{' '}
              <span className="text-[10px] font-semibold text-sky-400">
                {distHeightCalculatedFromPole
                  ? '(Calculado pelo Poste)'
                  : '(Ajuste Manual)'}
              </span>
            </label>
            <input
              type="number"
              step="0.01"
              value={distCableHeightM}
              onChange={(e) => {
                const val = Number(e.target.value);
                setDistHeightCalculatedFromPole(false);
                propagateDistCableHeight(val);
              }}
              title="Calculado automaticamente por L - (L/10 + 0,60). Editável manualmente."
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
                Folga Vertical ΔV (m)*:{' '}
                <strong className={isCompliant ? 'text-emerald-300' : 'text-rose-300'}>
                  {actualClearanceM.toFixed(2)} m*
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

          <svg viewBox="0 0 680 270" className="w-full h-64 sm:h-72">
            {(() => {
              const tracks = [...trackMetrics.orderedTracks].sort(
                (a, b) => a.distFromTrack1M - b.distFromTrack1M,
              );
              const fmtBr = (v: number, d = 2) => v.toFixed(d).replace('.', ',');
              const plotLeft = 24;
              const plotRight = 656;
              const plotW = plotRight - plotLeft;
              const xP1 = plotLeft + 0.06 * plotW;
              const xP2 = plotLeft + 0.25 * plotW; // 0,00 m (E0)
              const xP3 = plotLeft + 0.77 * plotW;
              const xP4 = plotLeft + 0.94 * plotW;
              const spanPx = xP3 - xP2;

              const stepGap = Math.max(13, Math.min(20, 68 / Math.max(1, tracks.length)));
              const bottomArea = Math.max(82, 46 + tracks.length * stepGap);
              const topArea = 30;
              const groundY = 270 - bottomArea;

              const distH = longitudinalPoles.distFreeHeightM;
              const maxH = Math.max(
                distH + 6,
                ltLowerCableHeightM + 3,
                ...tracks.map((t) => Math.max(t.ltCableHeightM, t.distCableHeightM) + 3),
                18,
              );
              const usableH = Math.max(60, groundY - topArea);
              const toY = (hM: number) => groundY - (Math.max(0, hM) / maxH) * usableH;

              const yDistTop = toY(distH);
              const sagMain = 14;
              const sagSide = 9;
              const quadPath = (xA: number, xB: number, sag: number) =>
                `M ${xA} ${yDistTop} Q ${(xA + xB) / 2} ${yDistTop + sag * 2} ${xB} ${yDistTop}`;

              const corridorLeft = xP2 + 0.22 * spanPx;
              const corridorRight = xP3 - 0.22 * spanPx;
              const corridorCenter = (corridorLeft + corridorRight) / 2;
              const clampMinX = xP2 + 0.13 * spanPx;
              const clampMaxX = xP3 - 0.13 * spanPx;
              const innerLeft = corridorLeft + (corridorRight - corridorLeft) * 0.12;
              const innerRight = corridorRight - (corridorRight - corridorLeft) * 0.12;
              const dxPersp = Math.min(34, spanPx * 0.1);
              const dyPersp = 18;

              let criticalGap: { cx: number; yLt: number; yDistMid: number; dv: number } | null =
                null;
              const trackCoords = tracks.map((t, idx) => {
                const frac = tracks.length === 1 ? 0.5 : idx / (tracks.length - 1);
                const cx = innerLeft + (innerRight - innerLeft) * frac;
                const yLt = toY(t.ltCableHeightM);
                const spanT = (cx - xP2) / spanPx;
                const yDistMid = toY(t.distCableHeightM) + 4 * sagMain * spanT * (1 - spanT);
                if (!criticalGap || t.verticalClearanceM < criticalGap.dv) {
                  criticalGap = { cx, yLt, yDistMid, dv: t.verticalClearanceM };
                }
                return { t, idx, cx, yLt, yDistMid };
              });

              const polesSpec = [
                {
                  x: xP1,
                  code: longitudinalPoles.prev.code,
                  line2: `Anterior / Ré — ${longitudinalPoles.prev.nominalHeightM} m*`,
                },
                {
                  x: xP2,
                  code: longitudinalPoles.origin.code,
                  line2: `Origem — 0,00 m E0*`,
                },
                {
                  x: xP3,
                  code: longitudinalPoles.dest.code,
                  line2: `Destino — ${longitudinalPoles.dest.statusLabel ?? 'Existente'} ${longitudinalPoles.dest.nominalHeightM} m*`,
                },
                {
                  x: xP4,
                  code: longitudinalPoles.next.code,
                  line2: `Posterior — ${longitudinalPoles.next.nominalHeightM} m*`,
                },
              ];

              const leftDimY = groundY + 34;

              return (
                <g>
                  {/* Linha do solo */}
                  <line x1={plotLeft - 6} y1={groundY} x2={plotRight + 6} y2={groundY} stroke="#64748B" strokeWidth={2} />

                  {/* Referência vertical 0,00 m E0 */}
                  <line
                    x1={xP2}
                    y1={groundY}
                    x2={xP2}
                    y2={264}
                    stroke="#64748B"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                  />

                  {/* Banner da LT acima do vão central livre */}
                  <text
                    x={corridorCenter}
                    y={16}
                    textAnchor="middle"
                    fontSize={10.5}
                    fontWeight="bold"
                    fill="#FBBF24"
                  >
                    LINHA DE TRANSMISSÃO LT {ltVoltageKv} kV
                  </text>

                  {/* Cabo contínuo da Rede de Distribuição com leve flecha pelos 4 postes */}
                  <path d={quadPath(xP1, xP2, sagSide)} fill="none" stroke="#38BDF8" strokeWidth={2.4} />
                  <path d={quadPath(xP2, xP3, sagMain)} fill="none" stroke="#38BDF8" strokeWidth={2.8} />
                  <path d={quadPath(xP3, xP4, sagSide)} fill="none" stroke="#38BDF8" strokeWidth={2.4} />
                  <text
                    x={xP2 + spanPx * 0.14}
                    y={Math.min(groundY - 6, yDistTop + 18)}
                    textAnchor="middle"
                    fontSize={9}
                    fontWeight="bold"
                    fill="#7DD3FC"
                  >
                    Altura: {fmtBr(distH)} m*
                  </text>

                  {/* 4 Postes sobre o solo */}
                  {polesSpec.map((p) => (
                    <g key={p.code + p.x}>
                      <line x1={p.x} y1={groundY} x2={p.x} y2={yDistTop - 2} stroke="#E2E8F0" strokeWidth={4} />
                      <line x1={p.x - 10} y1={yDistTop} x2={p.x + 10} y2={yDistTop} stroke="#CBD5E1" strokeWidth={2.5} />
                      <circle cx={p.x} cy={yDistTop} r={3.5} fill="#38BDF8" />
                      <text x={p.x} y={groundY + 13} textAnchor="middle" fontSize={9.5} fontWeight="bold" fill="#F8FAFC">
                        {p.code}
                      </text>
                      <text x={p.x} y={groundY + 23} textAnchor="middle" fontSize={7.2} fill="#94A3B8">
                        {p.line2}
                      </text>
                    </g>
                  ))}

                  {/* Cota negativa à esquerda (PT-001 até PT-002 E0) */}
                  <line x1={xP1} y1={leftDimY} x2={xP2} y2={leftDimY} stroke="#94A3B8" strokeWidth={1.1} />
                  <line x1={xP1} y1={leftDimY - 4} x2={xP1} y2={leftDimY + 4} stroke="#94A3B8" strokeWidth={1.1} />
                  <line x1={xP2} y1={leftDimY - 4} x2={xP2} y2={leftDimY + 4} stroke="#94A3B8" strokeWidth={1.1} />
                  <text
                    x={(xP1 + xP2) / 2}
                    y={leftDimY + 11}
                    textAnchor="middle"
                    fontSize={8.2}
                    fontWeight="bold"
                    fill="#CBD5E1"
                  >
                    {longitudinalPoles.prev.code} ({fmtBr(longitudinalPoles.prev.signedDistM)} m)
                  </text>

                  {/* Cabos da LT em perspectiva estritamente no meio do vão */}
                  {trackCoords.length === 0 ? (
                    <text
                      x={corridorCenter}
                      y={(topArea + yDistTop) / 2 + 6}
                      textAnchor="middle"
                      fontSize={10}
                      fill="#94A3B8"
                    >
                      Nenhum cabo/faixa adicionado — use "+ Adicionar Cabo / Faixa"
                    </text>
                  ) : (
                    trackCoords.map(({ t, idx, cx, yLt }) => {
                      const x1 = Math.max(clampMinX, cx - dxPersp);
                      const x2 = Math.min(clampMaxX, cx + dxPersp);
                      const y1 = Math.max(topArea - 6, yLt - dyPersp);
                      const y2 = Math.min(groundY - 10, yLt + dyPersp);
                      const dimY = groundY + 34 + idx * stepGap;
                      const shortLbl = t.label.length > 22 ? `${t.label.slice(0, 20)}…` : t.label;
                      return (
                        <g key={t.id ?? idx}>
                          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#F59E0B" strokeWidth={2.4} />
                          <circle cx={cx} cy={yLt} r={4.5} fill="#FBBF24" stroke="#0F172A" strokeWidth={1} />
                          <text
                            x={cx}
                            y={Math.max(topArea, yLt - 9)}
                            textAnchor="middle"
                            fontSize={8.5}
                            fontWeight="bold"
                            fill="#FDE047"
                          >
                            {fmtBr(t.ltCableHeightM, 1)} m
                          </text>
                          {/* Linha de chamada vertical pontilhada descendo até a cota em escada */}
                          <line
                            x1={cx}
                            y1={yLt + 5}
                            x2={cx}
                            y2={dimY}
                            stroke="#64748B"
                            strokeWidth={1}
                            strokeDasharray="2.5 2.5"
                          />
                          {/* Cota horizontal acumulada saindo de 0,00 m (E0) */}
                          <line x1={xP2} y1={dimY} x2={cx} y2={dimY} stroke="#CBD5E1" strokeWidth={1.1} />
                          <line x1={xP2} y1={dimY - 3.5} x2={xP2} y2={dimY + 3.5} stroke="#CBD5E1" strokeWidth={1.1} />
                          <line x1={cx} y1={dimY - 3.5} x2={cx} y2={dimY + 3.5} stroke="#CBD5E1" strokeWidth={1.1} />
                          <text
                            x={cx + 6}
                            y={dimY + 3}
                            textAnchor="start"
                            fontSize={8.2}
                            fontWeight="bold"
                            fill="#E2E8F0"
                          >
                            {fmtBr(t.distFromTrack1M)} m ({shortLbl})
                          </text>
                        </g>
                      );
                    })
                  )}

                  {/* Cota vertical ΔV em destaque no ponto crítico */}
                  {criticalGap && (() => {
                    const g = criticalGap as { cx: number; yLt: number; yDistMid: number; dv: number };
                    const strokeCol = isCompliant ? '#22C55E' : '#EF4444';
                    const fillBg = isCompliant ? '#052E16' : '#450A0A';
                    const midY = (g.yLt + g.yDistMid) / 2;
                    const badgeW = 246;
                    const bx = Math.min(plotRight - badgeW, Math.max(plotLeft, corridorCenter - badgeW / 2));
                    const by = Math.min(groundY - 22, Math.max(topArea + 2, midY - 9));
                    return (
                      <g>
                        <line x1={g.cx} y1={g.yLt + 5} x2={g.cx} y2={g.yDistMid - 2} stroke={strokeCol} strokeWidth={2.2} />
                        <polygon points={`${g.cx},${g.yLt + 4} ${g.cx - 4},${g.yLt + 11} ${g.cx + 4},${g.yLt + 11}`} fill={strokeCol} />
                        <polygon points={`${g.cx},${g.yDistMid - 1} ${g.cx - 4},${g.yDistMid - 8} ${g.cx + 4},${g.yDistMid - 8}`} fill={strokeCol} />
                        <rect x={bx} y={by} width={badgeW} height={18} rx={4} fill={fillBg} stroke={strokeCol} strokeWidth={1.2} />
                        <text
                          x={bx + badgeW / 2}
                          y={by + 12}
                          textAnchor="middle"
                          fontSize={8.5}
                          fontWeight="bold"
                          fill={isCompliant ? '#4ADE80' : '#FCA5A5'}
                        >
                          {`ΔV = ${g.dv.toFixed(2)} m* (Exigido: ${minRequiredClearanceM.toFixed(2)} m) → ${isCompliant ? 'CONFORME' : 'NÃO CONFORME'}`}
                        </text>
                      </g>
                    );
                  })()}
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
                          {row.sightKind === 'RE' ? 'RÉ (Poste Anterior)' : `VANTE (${row.ltGroup || 'LT-1'})`}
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
                        <div className="col-span-2 sm:col-span-2 min-w-0">
                          <label className="block truncate leading-tight opacity-70">
                            {row.sightKind === 'RE' ? 'Visado (Poste Anterior)' : 'Visado (Fase / Cabo)'}
                          </label>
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
                          <label className="block truncate leading-tight opacity-70">LT</label>
                          <select
                            value={row.ltGroup ?? (row.sightKind === 'RE' ? '' : 'LT-1')}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, { ltGroup: e.target.value })
                            }
                            className={`mt-0.5 ${inputCls}`}
                          >
                            <option value="">—</option>
                            {ltGroups.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.id}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-2 sm:col-span-6 min-w-0">
                          <label className="block truncate leading-tight opacity-70">Descrição / Observação (ex.: Poste anterior, 1ª Fase LT-1, Solo)</label>
                          <input
                            type="text"
                            value={row.description ?? ''}
                            onChange={(e) =>
                              handleUpdatePrordrRow(row.id, { description: e.target.value })
                            }
                            placeholder={row.sightKind === 'RE' ? 'Ré no poste anterior' : 'Descreva o que foi visado'}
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
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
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
                          <label className="block truncate leading-tight opacity-70">Altura Rede Dist. (m)*</label>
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
                          <label className="text-[9px] opacity-70">Altura Rede Dist. (m)*</label>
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
                        Folga Vertical ΔV (m)*: {tr.verticalClearanceM.toFixed(2)} m (Mín {minRequiredClearanceM.toFixed(2)} m)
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
