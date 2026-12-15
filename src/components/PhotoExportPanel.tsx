import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Camera,
  CheckSquare,
  Download,
  FolderArchive,
  Maximize2,
  Smartphone,
  Square,
  X,
} from 'lucide-react';
import {
  collectAllProjectPhotos,
  exportSinglePhotoNativeOrWeb,
  generatePhotosZipBlob,
  savePhotosToDeviceGallery,
  type UnifiedGalleryPhotoItem,
} from '../lib/exporters/photoGalleryExporter';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
} from '../lib/exporters/exportFileHelper';
import type { ExportBundle } from '../lib/exporters/types';

interface PhotoExportPanelProps {
  bundle: ExportBundle;
  sunlightMode: boolean;
}

type CategoryFilter =
  | 'ALL'
  | 'POSTE'
  | 'PODA'
  | 'AFASTAMENTO'
  | 'CERCA'
  | 'CROQUI_MANUAL';

function resolveGalleryPreviewSrc(item: UnifiedGalleryPhotoItem): string {
  if (item.localFileUri && Capacitor.isNativePlatform()) {
    return Capacitor.convertFileSrc(item.localFileUri);
  }
  return item.dataUrl || item.thumbnailDataUrl || item.localFileUri || '';
}

interface PhotoExportCardProps {
  item: UnifiedGalleryPhotoItem;
  isSelected: boolean;
  busy: boolean;
  cardBg: string;
  onToggleSelect: (id: string) => void;
  onPreview: (item: UnifiedGalleryPhotoItem) => void;
  onSaveSingle: (item: UnifiedGalleryPhotoItem) => void;
}

const PhotoExportCard = memo<PhotoExportCardProps>(({
  item,
  isSelected,
  busy,
  cardBg,
  onToggleSelect,
  onPreview,
  onSaveSingle,
}) => (
  <div
    className={`havoc-list-item rounded-xl border overflow-hidden flex flex-col justify-between ${
      isSelected
        ? 'border-amber-500 ring-1 ring-amber-500/50'
        : 'border-slate-700/80'
    } ${cardBg}`}
  >
    <div className="relative">
      <button
        type="button"
        onClick={() => onPreview(item)}
        className="block w-full"
        title="Abrir em tela cheia"
      >
        <img
          src={resolveGalleryPreviewSrc(item)}
          loading="lazy"
          decoding="async"
          alt={item.filename}
          className="w-full h-32 object-cover"
        />
      </button>
      <button
        type="button"
        onClick={() => onToggleSelect(item.id)}
        className="absolute top-1.5 left-1.5 p-1 rounded bg-black/75 text-white"
        title="Selecionar foto para lote"
      >
        {isSelected ? (
          <CheckSquare className="w-3.5 h-3.5 text-amber-400" />
        ) : (
          <Square className="w-3.5 h-3.5 opacity-80" />
        )}
      </button>
      <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-mono font-bold text-amber-300">
        {item.elementCode}
      </span>
      <button
        type="button"
        onClick={() => onPreview(item)}
        className="absolute bottom-1.5 right-1.5 p-1 rounded bg-black/70 text-white"
      >
        <Maximize2 className="w-3 h-3" />
      </button>
    </div>

    <div className="p-2 space-y-1">
      <div className="font-bold text-[11px] truncate">{item.filename}</div>
      {item.caption && (
        <div className="text-[10px] opacity-80 line-clamp-2">{item.caption}</div>
      )}
      <div className="text-[9px] font-mono opacity-65">
        {item.easting != null && item.northing != null
          ? `E:${item.easting.toFixed(1)} N:${item.northing.toFixed(1)}`
          : item.category}{' '}
        • {new Date(item.timestamp).toLocaleDateString('pt-BR')}
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => onSaveSingle(item)}
        className="w-full mt-1 py-1 rounded-lg border border-slate-700 hover:border-amber-500 text-[10px] font-bold flex items-center justify-center gap-1 disabled:opacity-40"
      >
        <Download className="w-3 h-3" />
        Salvar Foto
      </button>
    </div>
  </div>
));

export const PhotoExportPanel: React.FC<PhotoExportPanelProps> = memo(({
  bundle,
  sunlightMode,
}) => {
  const [category, setCategory] = useState<CategoryFilter>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyMsg, setBusyMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const exportingRef = useRef(false);
  const [fullscreen, setFullscreen] = useState<UnifiedGalleryPhotoItem | null>(
    null,
  );

  const allPhotos = useMemo(() => collectAllProjectPhotos(bundle), [bundle]);

  const filteredPhotos = useMemo(
    () =>
      category === 'ALL'
        ? allPhotos
        : allPhotos.filter((p) => p.category === category),
    [allPhotos, category],
  );

  const activeSelection = useMemo(() => {
    if (selectedIds.size === 0) return filteredPhotos;
    return filteredPhotos.filter((p) => selectedIds.has(p.id));
  }, [filteredPhotos, selectedIds]);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredPhotos.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredPhotos.map((p) => p.id)));
    }
  };

  const handleExportZip = async () => {
    if (activeSelection.length === 0 || exportingRef.current) return;
    exportingRef.current = true;
    setExportingFormat('PHOTOS_ZIP');
    setBusyMsg('Gerando...');
    setStatusMsg('');
    await new Promise<void>((r) => setTimeout(r, 50));
    try {
      setBusyMsg(
        `Compactando ${activeSelection.length} foto(s) em resolução original...`,
      );
      const blob = await generatePhotosZipBlob(
        bundle.project.name,
        activeSelection,
        (cur, tot, fname) =>
          setBusyMsg(`Empacotando foto ${cur} de ${tot}: ${fname}`),
      );
      const filename = buildServiceExportFilename(
        bundle.project.name,
        'galeria_fotos',
        'zip',
      );
      await exportFileNativeOrWeb({
        filename,
        blob,
        mimeType: 'application/zip',
        dialogTitle: `Exportar Galeria de Fotos (${filename})`,
      });
      setStatusMsg(
        `Pacote ZIP "${filename}" gerado com ${activeSelection.length} foto(s) + manifesto UTM!`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMsg(`Erro ao gerar ZIP: ${msg}`);
      if (typeof alert === 'function') {
        alert(`Erro ao exportar: ${msg}`);
      }
    } finally {
      exportingRef.current = false;
      setExportingFormat(null);
      setBusyMsg('');
    }
  };

  const handleSaveToDevice = async () => {
    if (activeSelection.length === 0 || exportingRef.current) return;
    exportingRef.current = true;
    setExportingFormat('SAVE_DEVICE');
    setBusyMsg('Gerando...');
    setStatusMsg('');
    await new Promise<void>((r) => setTimeout(r, 50));
    try {
      setBusyMsg(`Salvando ${activeSelection.length} foto(s) no dispositivo...`);
      const res = await savePhotosToDeviceGallery(
        bundle.project.name,
        activeSelection,
        (cur, tot, fname) =>
          setBusyMsg(`Preparando foto ${cur} de ${tot}: ${fname}`),
      );
      setStatusMsg(
        `${res.savedCount} foto(s) salva(s) em ${res.locationLabel}.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMsg(`Erro ao salvar fotos: ${msg}`);
      if (typeof alert === 'function') {
        alert(`Erro ao exportar: ${msg}`);
      }
    } finally {
      exportingRef.current = false;
      setExportingFormat(null);
      setBusyMsg('');
    }
  };

  const handleSaveSinglePhoto = useCallback(async (item: UnifiedGalleryPhotoItem) => {
    if (exportingRef.current) return;
    exportingRef.current = true;
    setExportingFormat('SINGLE_PHOTO');
    setBusyMsg(`Gerando ${item.filename}...`);
    setStatusMsg('');
    await new Promise<void>((r) => setTimeout(r, 50));
    try {
      const res = await exportSinglePhotoNativeOrWeb(item);
      setStatusMsg(
        `Foto "${item.filename}" pronta para salvar/compartilhar (${res.savedPath || res.filename}).`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMsg(`Erro ao exportar foto: ${msg}`);
      if (typeof alert === 'function') {
        alert(`Erro ao exportar: ${msg}`);
      }
    } finally {
      exportingRef.current = false;
      setExportingFormat(null);
      setBusyMsg('');
    }
  }, []);

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-800 text-slate-100';

  return (
    <div className="space-y-3 text-xs">
      <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-amber-400 flex items-center gap-1.5">
              <Camera className="w-4 h-4" />
              Galeria &amp; Exportação em Lote de Fotos ({allPhotos.length})
            </h3>
            <p className="text-[11px] opacity-75">
              Exporta todas as fotos em resolução original organizadas por ID do ponto + manifesto CSV/JSON com coordenadas UTM, data/hora e legenda.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={exportingFormat !== null || activeSelection.length === 0}
              onClick={() => void handleExportZip()}
              className="px-3.5 py-2 rounded-xl bg-amber-500 text-slate-950 font-black flex items-center gap-1.5 shadow disabled:opacity-40"
            >
              <FolderArchive className="w-4 h-4" />
              {exportingFormat === 'PHOTOS_ZIP'
                ? 'Gerando...'
                : `Exportar Pacote .ZIP (${activeSelection.length})`}
            </button>
            <button
              type="button"
              disabled={exportingFormat !== null || activeSelection.length === 0}
              onClick={() => void handleSaveToDevice()}
              className="px-3 py-2 rounded-xl border border-emerald-500/50 bg-emerald-500/15 text-emerald-300 font-bold flex items-center gap-1.5 disabled:opacity-40"
            >
              <Smartphone className="w-4 h-4" />
              {exportingFormat === 'SAVE_DEVICE'
                ? 'Gerando...'
                : 'Salvar na Galeria / Dispositivo'}
            </button>
          </div>
        </div>

        {/* Category Filters + Select All */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-700/50">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['ALL', 'Todas'],
                ['POSTE', 'Postes'],
                ['PODA', 'Podas'],
                ['AFASTAMENTO', 'Afastamentos'],
                ['CERCA', 'Cercas'],
                ['CROQUI_MANUAL', 'Croquis Manuais'],
              ] as const
            ).map(([cat, lbl]) => {
              const count =
                cat === 'ALL'
                  ? allPhotos.length
                  : allPhotos.filter((p) => p.category === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCategory(cat);
                    setSelectedIds(new Set());
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    category === cat
                      ? 'bg-sky-500 text-slate-950 border-sky-400'
                      : 'border-slate-700 opacity-75'
                  }`}
                >
                  {lbl} ({count})
                </button>
              );
            })}
          </div>
          {filteredPhotos.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="px-2.5 py-1 rounded-lg border border-slate-700 text-[11px] font-semibold flex items-center gap-1"
            >
              {selectedIds.size === filteredPhotos.length ? (
                <CheckSquare className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Square className="w-3.5 h-3.5 opacity-60" />
              )}
              {selectedIds.size > 0
                ? `${selectedIds.size} selecionada(s)`
                : 'Selecionar todas'}
            </button>
          )}
        </div>

        {busyMsg && (
          <div className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold animate-pulse">
            {busyMsg}
          </div>
        )}
        {statusMsg && (
          <div className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-bold">
            {statusMsg}
          </div>
        )}
      </div>

      {filteredPhotos.length === 0 ? (
        <div className={`rounded-2xl border p-8 text-center opacity-65 ${cardBg}`}>
          Nenhuma foto encontrada nesta categoria para o serviço ativo.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {filteredPhotos.map((item) => (
            <PhotoExportCard
              key={item.id}
              item={item}
              isSelected={selectedIds.has(item.id)}
              busy={Boolean(busyMsg)}
              cardBg={cardBg}
              onToggleSelect={toggleSelect}
              onPreview={setFullscreen}
              onSaveSingle={(it) => void handleSaveSinglePhoto(it)}
            />
          ))}
        </div>
      )}

      {fullscreen && (
        <div
          className="fixed inset-0 z-[1200] bg-black/95 flex flex-col items-center justify-center p-4"
          onClick={() => setFullscreen(null)}
        >
          <button
            type="button"
            onClick={() => setFullscreen(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-slate-800 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={resolveGalleryPreviewSrc(fullscreen)}
            decoding="async"
            alt={fullscreen.filename}
            className="max-w-full max-h-[82vh] object-contain rounded-lg"
          />
          <div className="mt-2 text-xs text-slate-200 text-center">
            <b>{fullscreen.folderName}/{fullscreen.filename}</b>
            {fullscreen.caption ? ` — ${fullscreen.caption}` : ''}
          </div>
        </div>
      )}
    </div>
  );
});
