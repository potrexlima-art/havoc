import React, { memo, useDeferredValue, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Camera,
  Edit3,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  CEMIG_COLORS,
  type FieldPhoto,
  type PoleStatus,
  type SurveyPoint,
} from '../types/models';
import { formatFixQualityLabel } from '../lib/manualCapture';
import {
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
} from '../lib/remoCemigFormatting';

interface PointsPanelProps {
  points: SurveyPoint[];
  photos: FieldPhoto[];
  sunlightMode: boolean;
  onAddPointHere: () => void;
  onEditPoint: (pt: SurveyPoint) => void;
  onDeletePoint: (pointId: string) => void;
  onFocusOnMap: (pt: SurveyPoint) => void;
  onAuditService?: () => void;
}

function resolvePointThumbSrc(ph: FieldPhoto): string {
  if (ph.localFileUri && Capacitor.isNativePlatform()) {
    return Capacitor.convertFileSrc(ph.localFileUri);
  }
  return ph.thumbnailDataUrl || ph.dataUrl || ph.localFileUri || '';
}

const PointCardItem = memo<{
  pt: SurveyPoint;
  ptPhotos: FieldPhoto[];
  cardBg: string;
  onEditPoint: (pt: SurveyPoint) => void;
  onDeletePoint: (pointId: string) => void;
  onFocusOnMap: (pt: SurveyPoint) => void;
  onAuditService?: () => void;
}>(({ pt, ptPhotos, cardBg, onEditPoint, onDeletePoint, onFocusOnMap }) => {
  const spec = CEMIG_COLORS[pt.status];
  return (
    <div
      className={`havoc-list-item rounded-2xl border p-3 flex flex-col justify-between gap-2.5 ${cardBg}`}
      style={{ borderLeftWidth: 5, borderLeftColor: spec.hex }}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono font-black text-sm">{pt.code}</span>
            <span
              className="px-2 py-0.5 rounded-full text-[10px] font-black text-white"
              style={{ backgroundColor: spec.hex }}
            >
              {pt.status}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold border ${
                pt.fixQuality === 'MANUAL_SATELITE'
                  ? 'bg-purple-500/15 text-purple-400 border-purple-500/40'
                  : 'bg-slate-700/50 text-slate-300 border-slate-600'
              }`}
            >
              {formatFixQualityLabel(pt.fixQuality)}
            </span>
            {pt.transformerKva && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 text-[10px] font-bold">
                {pt.transformerKva} kVA
              </span>
            )}
          </div>
          <p className="text-xs font-semibold mt-1">
            {pt.poleType} {pt.poleHeightM ?? '-'}/{pt.poleLoadDaN ?? '-'} daN •{' '}
            {[formatPointMtStructureLabel(pt), formatPointBtStructureLabel(pt)]
              .filter(Boolean)
              .join(' • ') || 'Sem estrutura'}
          </p>
          {pt.luminaireType && (
            <p className="text-[11px] text-amber-400 font-medium">
              IP: {pt.luminaireType} ({pt.luminaireArm ?? 'Braço padrão'})
            </p>
          )}
        </div>

        {ptPhotos.length > 0 && (
          <div className="flex items-center gap-1 shrink-0">
            {ptPhotos.slice(0, 2).map((ph, idx) => (
              <img
                key={ph.id}
                src={resolvePointThumbSrc(ph)}
                loading="lazy"
                decoding="async"
                alt={`${pt.code} foto ${idx + 1}`}
                className="w-12 h-12 rounded-lg object-cover border border-slate-700"
              />
            ))}
            {ptPhotos.length > 2 && (
              <span className="w-8 h-12 rounded-lg bg-slate-800 border border-slate-700 text-[10px] font-black text-amber-400 flex items-center justify-center">
                +{ptPhotos.length - 2}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="text-[11px] font-mono opacity-80 bg-slate-950/40 rounded-lg px-2 py-1.5">
        E: {pt.easting.toFixed(2)}m | N: {pt.northing.toFixed(2)}m | Z:{' '}
        {pt.elevation.toFixed(2)}m (±{pt.accuracyM.toFixed(2)}m)
      </div>

      {pt.notes && <p className="text-xs opacity-80 line-clamp-2">{pt.notes}</p>}

      <div className="flex items-center justify-between pt-1 border-t border-slate-700/40">
        <span
          className={`text-[11px] flex items-center gap-1 px-2 py-0.5 rounded-full font-bold ${
            ptPhotos.length > 0
              ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
              : 'opacity-65'
          }`}
        >
          <Camera className="w-3.5 h-3.5" />
          📷 {ptPhotos.length} foto{ptPhotos.length === 1 ? '' : 's'}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onFocusOnMap(pt)}
            className="px-2.5 py-1 rounded-lg border border-slate-700 text-xs flex items-center gap-1 hover:border-sky-500"
          >
            <MapPin className="w-3.5 h-3.5 text-sky-400" />
            Mapa
          </button>
          <button
            type="button"
            onClick={() => onEditPoint(pt)}
            className="px-2.5 py-1 rounded-lg border border-slate-700 text-xs flex items-center gap-1 hover:border-amber-500"
          >
            <Edit3 className="w-3.5 h-3.5 text-amber-400" />
            Editar / Foto
          </button>
          <button
            type="button"
            onClick={() => onDeletePoint(pt.id)}
            className="p-1.5 rounded-lg border border-red-500/30 text-red-400 hover:bg-red-500/15"
            title="Excluir ponto"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
});

const EMPTY_POINT_PHOTOS: FieldPhoto[] = [];

export const PointsPanel: React.FC<PointsPanelProps> = memo(({
  points,
  photos,
  sunlightMode,
  onAddPointHere,
  onEditPoint,
  onDeletePoint,
  onFocusOnMap,
  onAuditService,
}) => {
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [statusFilter, setStatusFilter] = useState<PoleStatus | 'ALL'>('ALL');

  const photosByPoint = useMemo(() => {
    const map = new Map<string, FieldPhoto[]>();
    for (const ph of photos) {
      const list = map.get(ph.pointId) ?? [];
      list.push(ph);
      map.set(ph.pointId, list);
    }
    return map;
  }, [photos]);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return [...points]
      .sort((a, b) => a.sequenceNumber - b.sequenceNumber)
      .filter((pt) => {
        if (statusFilter !== 'ALL' && pt.status !== statusFilter) return false;
        if (!q) return true;
        return (
          pt.code.toLowerCase().includes(q) ||
          pt.notes.toLowerCase().includes(q) ||
          (pt.structureMt ?? '').toLowerCase().includes(q) ||
          (pt.luminaireType ?? '').toLowerCase().includes(q)
        );
      });
  }, [points, deferredSearch, statusFilter]);

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900/90 border-slate-800 text-slate-100';

  return (
    <div className="h-full overflow-y-auto havoc-scroll p-3 pb-24 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-black tracking-tight">
            Pontos Coletados & Fotos Conota
          </h2>
          <p className="text-xs opacity-70">
            {points.length} pontos • {photos.length} fotos georreferenciadas
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {onAuditService && (
            <button
              type="button"
              onClick={onAuditService}
              className="px-3 py-2 rounded-xl border border-amber-500/60 bg-amber-500/15 text-amber-400 font-black text-xs flex items-center gap-1.5"
              title="Auditar pendências antes de concluir"
            >
              <ShieldCheck className="w-4 h-4" />
              Auditar
            </button>
          )}
          <button
            type="button"
            onClick={onAddPointHere}
            className="px-3.5 py-2 rounded-xl bg-amber-500 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow"
          >
            <Plus className="w-4 h-4" />
            Capturar Ponto GPS
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar ID, estrutura (N1, CE3), luminária ou nota..."
            className={`w-full rounded-xl border pl-9 pr-3 py-2 text-xs focus:outline-none focus:border-amber-500 ${cardBg}`}
          />
        </div>
        <div className="flex gap-1.5 overflow-x-auto">
          {(['ALL', 'IMPLANTAR', 'EXISTENTE', 'RETIRAR', 'DESLOCAR'] as const).map((st) => {
            const active = statusFilter === st;
            const hex = st === 'ALL' ? '#F59E0B' : CEMIG_COLORS[st].hex;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                style={{
                  borderColor: active ? hex : undefined,
                  backgroundColor: active ? `${hex}22` : undefined,
                }}
                className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold whitespace-nowrap ${
                  active ? '' : 'border-slate-700 opacity-70'
                }`}
              >
                {st === 'ALL' ? 'Todos' : st}
              </button>
            );
          })}
        </div>
      </div>

      {/* List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {filtered.map((pt) => (
          <PointCardItem
            key={pt.id}
            pt={pt}
            ptPhotos={photosByPoint.get(pt.id) ?? EMPTY_POINT_PHOTOS}
            cardBg={cardBg}
            onEditPoint={onEditPoint}
            onDeletePoint={onDeletePoint}
            onFocusOnMap={onFocusOnMap}
          />
        ))}
      </div>

      {filtered.length === 0 && (
        <div className="text-center py-12 opacity-60 text-sm">
          Nenhum ponto encontrado com os filtros atuais.
        </div>
      )}
    </div>
  );
});
