import React, { useMemo, useState } from 'react';
import {
  Crosshair,
  FileDown,
  MapPin,
  Plus,
  Route,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  HighwayOccupationRecord,
  HighwayProfilePoint,
  LiveTelemetry,
  Project,
  SurveyPoint,
  WeatherSnapshot,
} from '../types/models';
import {
  buildLongitudinalProfileFromPoints,
  computeHighwayCrossingMetrics,
  createDefaultHighwayProfilePoints,
  generateHighwayOccupationPdfBlob,
} from '../lib/engineeringProfiles';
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
  const [crossingProfilePoints, setCrossingProfilePoints] = useState<
    HighwayProfilePoint[]
  >(() =>
    createDefaultHighwayProfilePoints({
      roadWidthM: 7.2,
      shoulderWidthM: 2.0,
      domainStripWidthM: 40,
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
        crossingProfilePoints,
        cableSagM,
        minRequiredRoadClearanceM,
      ),
    [crossingProfilePoints, cableSagM, minRequiredRoadClearanceM],
  );

  const updateProfilePoint = (
    role: HighwayProfilePoint['role'],
    patch: Partial<HighwayProfilePoint>,
  ) => {
    setCrossingProfilePoints((prev) =>
      prev.map((p) => (p.role === role ? { ...p, ...patch } : p)),
    );
  };

  const handleCaptureGpsForPoint = (role: HighwayProfilePoint['role']) => {
    if (!telemetry) return;
    updateProfilePoint(role, {
      lat: Number(telemetry.lat.toFixed(7)),
      lng: Number(telemetry.lng.toFixed(7)),
      easting: Number(telemetry.easting.toFixed(3)),
      northing: Number(telemetry.northing.toFixed(3)),
      elevationM: Number(telemetry.elevation.toFixed(2)),
      captureSource: 'GPS_RTK',
    });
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
    setCrossingProfilePoints(
      createDefaultHighwayProfilePoints({
        roadWidthM: 7.2,
        shoulderWidthM: 2.0,
        domainStripWidthM: 40,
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
    setCrossingProfilePoints(
      rec.crossingProfilePoints && rec.crossingProfilePoints.length > 0
        ? rec.crossingProfilePoints
        : createDefaultHighwayProfilePoints({
            roadWidthM: rec.roadWidthM,
            shoulderWidthM: rec.shoulderWidthM,
            domainStripWidthM: rec.domainStripWidthM,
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
      crossingProfilePoints: crossingMetrics.orderedPoints,
      cableSagM,
      axisClearanceM: crossingMetrics.axisClearanceM,
      minRequiredRoadClearanceM,
      isRoadClearanceCompliant: crossingMetrics.isCompliant,
      linkedPointIds,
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

        {/* Perfil Transversal Obrigatório de Travessia Rodoviária (6 Pontos) */}
        <div className="rounded-xl border border-amber-500/40 bg-slate-950/50 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-black text-xs text-amber-300">
                Perfil Transversal de Travessia de Rodovia (6 Pontos Obrigatórios)
              </h4>
              <p className="text-[10px] opacity-75">
                Cerca 1 → Poste Lado 1 → Borda 1 → Eixo da Rodovia (flecha) → Borda 2 → Cerca 2
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <button
                type="button"
                onClick={() => setProfileInputMode('GPS_RTK')}
                className={`px-2 py-1 rounded font-bold border ${
                  profileInputMode === 'GPS_RTK'
                    ? 'bg-sky-500 text-slate-950 border-sky-300'
                    : 'border-slate-700'
                }`}
              >
                Coleta GPS/RTK
              </button>
              <button
                type="button"
                onClick={() => setProfileInputMode('MANUAL')}
                className={`px-2 py-1 rounded font-bold border ${
                  profileInputMode === 'MANUAL'
                    ? 'bg-amber-500 text-slate-950 border-amber-300'
                    : 'border-slate-700'
                }`}
              >
                Manual (Escritório)
              </button>
              <label className="flex items-center gap-1 font-bold">
                <span>Flecha(m):</span>
                <input
                  type="number"
                  step="0.05"
                  value={cableSagM}
                  onChange={(e) => setCableSagM(Number(e.target.value) || 0)}
                  className="w-14 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono"
                />
              </label>
              <label className="flex items-center gap-1 font-bold">
                <span>Mín.(m):</span>
                <input
                  type="number"
                  step="0.1"
                  value={minRequiredRoadClearanceM}
                  onChange={(e) =>
                    setMinRequiredRoadClearanceM(Number(e.target.value) || 7)
                  }
                  className="w-14 rounded border border-slate-700 bg-slate-900 px-1 py-0.5 font-mono"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px]">
            <span>
              Altura Livre / Flecha sobre Eixo da Rodovia:{' '}
              <b
                className={
                  crossingMetrics.isCompliant ? 'text-emerald-400' : 'text-rose-400'
                }
              >
                {crossingMetrics.axisClearanceM.toFixed(2)} m
              </b>{' '}
              (Mínimo: {minRequiredRoadClearanceM.toFixed(2)} m)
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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {crossingProfilePoints.map((pt) => (
              <div
                key={pt.role}
                className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[11px] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-black text-sky-300">{pt.label}</span>
                  {telemetry && (
                    <button
                      type="button"
                      onClick={() => handleCaptureGpsForPoint(pt.role)}
                      className="px-2 py-0.5 rounded bg-sky-500 text-slate-950 font-black text-[10px] flex items-center gap-1"
                    >
                      <Crosshair className="w-3 h-3" />
                      Capturar GPS
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <div>
                    <label className="text-[9px] opacity-70">Dist. (m)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={pt.distFromStartM}
                      onChange={(e) =>
                        updateProfilePoint(pt.role, {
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
                        updateProfilePoint(pt.role, {
                          elevationM: Number(e.target.value),
                        })
                      }
                      className={`mt-0.5 font-mono ${inputCls}`}
                    />
                  </div>
                  {(pt.role === 'POSTE_LADO_1' || pt.role === 'CERCA_LADO_2') && (
                    <div>
                      <label className="text-[9px] opacity-70">Cabo Inf. (m)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={pt.lowestCableHeightM ?? 9.5}
                        onChange={(e) =>
                          updateProfilePoint(pt.role, {
                            lowestCableHeightM: Number(e.target.value),
                          })
                        }
                        className={`mt-0.5 font-mono ${inputCls}`}
                      />
                    </div>
                  )}
                </div>
                {(pt.role === 'POSTE_LADO_1' || pt.role === 'CERCA_LADO_2') && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={pt.poleCode ?? ''}
                      onChange={(e) =>
                        updateProfilePoint(pt.role, { poleCode: e.target.value })
                      }
                      placeholder="Poste (ex: PT-001)"
                      className={inputCls}
                    />
                    <input
                      type="text"
                      value={pt.structureCode ?? ''}
                      onChange={(e) =>
                        updateProfilePoint(pt.role, {
                          structureCode: e.target.value,
                        })
                      }
                      placeholder="Estrutura (ex: N3 / CE3)"
                      className={inputCls}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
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
