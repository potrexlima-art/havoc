import React, { useRef, useState } from 'react';
import { Camera, ImagePlus, Maximize2, Trash2, X } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import type { AttachedPhoto } from '../types/models';
import { formatPhotoSequenceLabel, readFileAsDataUrl } from '../lib/photoAttachments';
import {
  captureNativeHighResPhoto,
  enqueuePhotoProcessing,
} from '../lib/nativeCameraService';

export interface PhotoStampContext {
  label: string;
  index: number;
  total: number;
}

interface PhotoGalleryEditorProps {
  code: string;
  photos: AttachedPhoto[];
  utm?: AttachedPhoto['utm'];
  /** Aplica carimbo georreferenciado (data/hora, UTM, numeração) na foto bruta. */
  stampPhoto?: (
    rawDataUrl: string,
    ctx: PhotoStampContext,
  ) => Promise<{ dataUrl: string; thumbnailDataUrl?: string }>;
  onChange: (photos: AttachedPhoto[]) => void | Promise<void>;
  captionSuggestions?: string[];
  compact?: boolean;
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
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [fullscreen, setFullscreen] = useState<AttachedPhoto | null>(null);
  const listId = `cap-sugg-${code.replace(/[^a-zA-Z0-9]/g, '')}`;

  const appendRawDataUrl = async (raw: string, indexOffset = 0, batch = 1) => {
    return enqueuePhotoProcessing(async () => {
      const next = [...photos];
      const index = next.length + indexOffset;
      const total = photos.length + batch;
      const label = formatPhotoSequenceLabel(code, index, total);
      const stamped = stampPhoto
        ? await stampPhoto(raw, { label, index, total })
        : { dataUrl: raw, thumbnailDataUrl: raw };
      await onChange([
        ...next,
        {
          id: `aph-${Date.now()}-${indexOffset}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl: stamped.dataUrl,
          thumbnailDataUrl: stamped.thumbnailDataUrl ?? stamped.dataUrl,
          timestamp: new Date().toISOString(),
          utm,
          caption: '',
        },
      ]);
    });
  };

  const handleNativeCameraClick = async () => {
    if (Capacitor.isNativePlatform()) {
      setBusy(true);
      try {
        const raw = await captureNativeHighResPhoto();
        if (raw) {
          await appendRawDataUrl(raw, 0, 1);
          return;
        }
      } catch {
        // fallback to input capture
      } finally {
        setBusy(false);
      }
    }
    cameraInputRef.current?.click();
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const next = [...photos];
      const fileArr = Array.from(files);
      for (let i = 0; i < fileArr.length; i++) {
        const raw = await readFileAsDataUrl(fileArr[i]);
        const index = next.length;
        const total = photos.length + fileArr.length;
        const label = formatPhotoSequenceLabel(code, index, total);
        const stamped = stampPhoto
          ? await stampPhoto(raw, { label, index, total })
          : { dataUrl: raw, thumbnailDataUrl: raw };
        next.push({
          id: `aph-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl: stamped.dataUrl,
          thumbnailDataUrl: stamped.thumbnailDataUrl ?? stamped.dataUrl,
          timestamp: new Date().toISOString(),
          utm,
          caption: '',
        });
      }
      await onChange(next);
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
                  src={ph.dataUrl || ph.thumbnailDataUrl}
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
                  onClick={() => removePhoto(ph.id)}
                  className="p-0.5 rounded text-red-400 hover:bg-red-500/20"
                  title="Excluir somente esta foto"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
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
            src={fullscreen.dataUrl}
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
        </div>
      )}
    </div>
  );
};
