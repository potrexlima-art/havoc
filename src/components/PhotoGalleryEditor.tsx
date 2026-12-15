import React, { useRef, useState } from 'react';
import { Camera, Download, ImagePlus, Maximize2, Trash2, X } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import type { AttachedPhoto } from '../types/models';
import { savePhotoToGallery } from '../utils/savePhotoToGallery';
import {
  formatPhotoSequenceLabel,
  readFileAsDataUrl,
  resolveAttachedPhotoPreviewSrc,
} from '../lib/photoAttachments';
import {
  captureNativeHighResPhoto,
  capturePruningPhoto2K,
  enqueuePhotoProcessing,
} from '../lib/nativeCameraService';

export interface PhotoStampContext {
  label: string;
  index: number;
  total: number;
}

export interface StampedPhotoOutput {
  dataUrl: string;
  thumbnailDataUrl?: string;
  localFileUri?: string;
  fileName?: string;
  relativePath?: string;
  displayUrl?: string;
  projectId?: string;
}

interface PhotoGalleryEditorProps {
  code: string;
  photos: AttachedPhoto[];
  utm?: AttachedPhoto['utm'];
  /** Aplica carimbo georreferenciado (data/hora, UTM, numeração) na foto bruta. */
  stampPhoto?: (
    rawSource: string | Blob,
    ctx: PhotoStampContext,
  ) => Promise<StampedPhotoOutput>;
  onChange: (photos: AttachedPhoto[]) => void | Promise<void>;
  captionSuggestions?: string[];
  compact?: boolean;
  /** Quando true (seção de Podas), captura em 2K (2560px) via Blob/URI sem Base64 gigante na RAM. */
  usePruning2kCapture?: boolean;
}

const DEFAULT_SUGGESTIONS = [
  'Base do poste',
  'Cruzeta / Transformador',
  'Afastamento da sacada',
  'Vista geral',
  'Copa da árvore',
  'Cerca / Divisa',
];

export const PhotoGalleryEditor: React.FC<PhotoGalleryEditorProps> = ({
  code,
  photos,
  utm,
  stampPhoto,
  onChange,
  captionSuggestions = DEFAULT_SUGGESTIONS,
  compact = false,
  usePruning2kCapture = false,
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [fullscreen, setFullscreen] = useState<AttachedPhoto | null>(null);
  const [savingGalleryId, setSavingGalleryId] = useState<string | null>(null);
  const [galleryNotice, setGalleryNotice] = useState('');
  const galleryNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listId = `cap-sugg-${code.replace(/[^a-zA-Z0-9]/g, '')}`;

  const handleSaveAttachedToGallery = async (ph: AttachedPhoto, index: number) => {
    setSavingGalleryId(ph.id);
    try {
      const res = await savePhotoToGallery({
        id: ph.id,
        fileName: ph.fileName,
        dataUrl: ph.dataUrl,
        thumbnailDataUrl: ph.thumbnailDataUrl,
        relativePath: ph.relativePath,
        localFileUri: ph.localFileUri,
        projectId: ph.projectId,
        fallbackBaseName: `${code || 'FOTO'}_${index + 1}`,
      });
      setGalleryNotice(res.message);
    } catch (err) {
      setGalleryNotice(
        `Erro ao salvar na Galeria: ${err instanceof Error ? err.message : 'erro inesperado'}`,
      );
    } finally {
      setSavingGalleryId(null);
      if (galleryNoticeTimerRef.current) clearTimeout(galleryNoticeTimerRef.current);
      galleryNoticeTimerRef.current = setTimeout(() => setGalleryNotice(''), 3500);
    }
  };

  const appendRawSource = async (
    raw: string | Blob,
    indexOffset = 0,
    batch = 1,
  ) => {
    return enqueuePhotoProcessing(async () => {
      const next = [...photos];
      const index = next.length + indexOffset;
      const total = photos.length + batch;
      const label = formatPhotoSequenceLabel(code, index, total);
      let stamped: StampedPhotoOutput;
      if (stampPhoto) {
        stamped = await stampPhoto(raw, { label, index, total });
      } else {
        const fallbackUrl =
          typeof raw === 'string' ? raw : await readFileAsDataUrl(raw as File);
        stamped = { dataUrl: fallbackUrl, thumbnailDataUrl: fallbackUrl };
      }
      const isDiskBacked = Boolean(stamped.localFileUri) && !stamped.dataUrl;
      await onChange([
        ...next,
        {
          id: `aph-${Date.now()}-${indexOffset}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl: isDiskBacked ? '' : stamped.dataUrl,
          thumbnailDataUrl: isDiskBacked
            ? undefined
            : stamped.thumbnailDataUrl ?? stamped.dataUrl,
          localFileUri: stamped.localFileUri,
          fileName: stamped.fileName,
          relativePath: stamped.relativePath,
          displayUrl: stamped.displayUrl,
          projectId: stamped.projectId,
          timestamp: new Date().toISOString(),
          utm,
          caption: '',
        },
      ]);
    });
  };

  const handleNativeCameraClick = async () => {
    setErrorMsg('');
    if (Capacitor.isNativePlatform()) {
      setBusy(true);
      try {
        const raw = usePruning2kCapture
          ? await capturePruningPhoto2K()
          : await captureNativeHighResPhoto();
        if (raw) {
          await appendRawSource(raw, 0, 1);
          return;
        }
      } catch (err) {
        setErrorMsg(
          `Falha ao capturar/salvar foto: ${err instanceof Error ? err.message : 'erro inesperado'}`,
        );
        return;
      } finally {
        setBusy(false);
      }
    }
    cameraInputRef.current?.click();
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setErrorMsg('');
    setBusy(true);
    try {
      const next = [...photos];
      const fileArr = Array.from(files);
      for (let i = 0; i < fileArr.length; i++) {
        const file = fileArr[i];
        const index = next.length;
        const total = photos.length + fileArr.length;
        const label = formatPhotoSequenceLabel(code, index, total);
        let stamped: StampedPhotoOutput;
        if (stampPhoto) {
          const sourceForStamp = usePruning2kCapture
            ? file
            : await readFileAsDataUrl(file);
          stamped = await stampPhoto(sourceForStamp, { label, index, total });
        } else {
          const raw = await readFileAsDataUrl(file);
          stamped = { dataUrl: raw, thumbnailDataUrl: raw };
        }
        const isDiskBacked = Boolean(stamped.localFileUri) && !stamped.dataUrl;
        next.push({
          id: `aph-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl: isDiskBacked ? '' : stamped.dataUrl,
          thumbnailDataUrl: isDiskBacked
            ? undefined
            : stamped.thumbnailDataUrl ?? stamped.dataUrl,
          localFileUri: stamped.localFileUri,
          fileName: stamped.fileName,
          relativePath: stamped.relativePath,
          displayUrl: stamped.displayUrl,
          projectId: stamped.projectId,
          timestamp: new Date().toISOString(),
          utm,
          caption: '',
        });
      }
      await onChange(next);
    } catch (err) {
      setErrorMsg(
        `Não foi possível processar a imagem: ${err instanceof Error ? err.message : 'erro de memória/armazenamento'}`,
      );
    } finally {
      setBusy(false);
    }
  };

  const updateCaption = (id: string, caption: string) => {
    void onChange(photos.map((p) => (p.id === id ? { ...p, caption } : p)));
  };

  const removePhoto = (id: string) => {
    void onChange(photos.filter((p) => p.id !== id));
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-[11px] font-bold opacity-80">
          📷 {photos.length} foto{photos.length === 1 ? '' : 's'}
        </span>
        <div className="flex gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleNativeCameraClick()}
            className="px-2 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-[10px] flex items-center gap-1 disabled:opacity-50"
          >
            <Camera className="w-3 h-3" />+ Adicionar Foto
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => galleryInputRef.current?.click()}
            className="px-2 py-1 rounded-lg border border-slate-600 font-semibold text-[10px] flex items-center gap-1 disabled:opacity-50"
          >
            <ImagePlus className="w-3 h-3" />
            Galeria
          </button>
        </div>
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {busy && (
        <p className="text-[10px] text-amber-400 animate-pulse">
          Aplicando carimbo georreferenciado...
        </p>
      )}
      {errorMsg && (
        <p className="text-[10px] text-red-400 bg-red-500/10 border border-red-500/40 rounded px-2 py-1">
          {errorMsg}
        </p>
      )}
      {galleryNotice && (
        <p className="text-[10px] text-emerald-300 bg-emerald-500/15 border border-emerald-500/40 rounded px-2 py-1 font-bold">
          {galleryNotice}
        </p>
      )}

      {photos.length > 0 && (
        <div
          className={`grid gap-1.5 ${compact ? 'grid-cols-3 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3'}`}
        >
          {photos.map((ph, idx) => (
            <div
              key={ph.id}
              className="rounded-lg overflow-hidden border border-slate-700 bg-slate-950/50"
            >
              <button
                type="button"
                onClick={() => setFullscreen(ph)}
                className="relative block w-full"
                title="Ver em tela cheia"
              >
                <img
                  src={resolveAttachedPhotoPreviewSrc(ph)}
                  loading="lazy"
                  decoding="async"
                  alt={formatPhotoSequenceLabel(code, idx, photos.length)}
                  className={`w-full object-cover ${compact ? 'h-16' : 'h-24'}`}
                />
                <span className="absolute top-0.5 left-0.5 px-1 rounded bg-black/70 text-[9px] font-mono text-amber-300">
                  {formatPhotoSequenceLabel(code, idx, photos.length)}
                </span>
                <Maximize2 className="absolute top-0.5 right-0.5 w-3 h-3 text-white drop-shadow" />
              </button>
              <div className="p-1 flex items-center gap-1">
                <input
                  type="text"
                  list={listId}
                  value={ph.caption}
                  onChange={(e) => updateCaption(ph.id, e.target.value)}
                  placeholder="Legenda..."
                  className="flex-1 min-w-0 rounded border border-slate-700 bg-slate-950/70 px-1 py-0.5 text-[10px]"
                />
                <button
                  type="button"
                  disabled={savingGalleryId === ph.id}
                  onClick={() => void handleSaveAttachedToGallery(ph, idx)}
                  className="p-0.5 rounded text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
                  title="Salvar na Galeria (Pictures/Havoc)"
                >
                  <Download className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => removePhoto(ph.id)}
                  className="p-0.5 rounded text-red-400 hover:bg-red-500/20"
                  title="Excluir somente esta foto"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              <button
                type="button"
                disabled={savingGalleryId === ph.id}
                onClick={() => void handleSaveAttachedToGallery(ph, idx)}
                className="w-full py-0.5 border-t border-slate-700/70 bg-emerald-500/10 text-emerald-300 text-[9px] font-bold flex items-center justify-center gap-1 disabled:opacity-40"
              >
                <Download className="w-2.5 h-2.5" />
                {savingGalleryId === ph.id ? 'Salvando...' : 'Salvar na Galeria'}
              </button>
            </div>
          ))}
        </div>
      )}
      <datalist id={listId}>
        {captionSuggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>

      {fullscreen && (
        <div
          className="fixed inset-0 z-[1200] bg-black/95 flex flex-col items-center justify-center p-3"
          onClick={() => setFullscreen(null)}
        >
          <button
            type="button"
            className="absolute top-3 right-3 p-2 rounded-full bg-slate-800 text-white"
            onClick={() => setFullscreen(null)}
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={resolveAttachedPhotoPreviewSrc(fullscreen)}
            decoding="async"
            alt={fullscreen.caption || code}
            className="max-w-full max-h-[85vh] object-contain rounded-lg"
          />
          <p className="mt-2 text-xs text-slate-200 text-center">
            {formatPhotoSequenceLabel(
              code,
              Math.max(0, photos.findIndex((p) => p.id === fullscreen.id)),
              photos.length,
            )}
            {fullscreen.caption ? ` — ${fullscreen.caption}` : ''} •{' '}
            {new Date(fullscreen.timestamp).toLocaleString('pt-BR')}
          </p>
          <div
            className="mt-3 flex flex-col items-center gap-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={savingGalleryId === fullscreen.id}
              onClick={() =>
                void handleSaveAttachedToGallery(
                  fullscreen,
                  Math.max(0, photos.findIndex((p) => p.id === fullscreen.id)),
                )
              }
              className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow-lg disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              {savingGalleryId === fullscreen.id
                ? 'Salvando na Galeria...'
                : 'Salvar na Galeria'}
            </button>
            {galleryNotice && (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-[11px] font-bold text-emerald-200">
                {galleryNotice}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
