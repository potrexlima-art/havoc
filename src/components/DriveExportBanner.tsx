import React from 'react';
import { CloudUpload, X } from 'lucide-react';
import type { DriveExportArtifact } from '../lib/driveSyncTypes';

interface DriveExportBannerProps {
  artifact: DriveExportArtifact | null;
  sending: boolean;
  onSendToDrive: (artifact: DriveExportArtifact) => Promise<void>;
  onDismiss: () => void;
}

export const DriveExportBanner: React.FC<DriveExportBannerProps> = ({
  artifact,
  sending,
  onSendToDrive,
  onDismiss,
}) => {
  if (!artifact) return null;

  return (
    <div className="fixed bottom-16 right-3 z-[9000] max-w-sm rounded-xl border border-sky-500/60 bg-slate-950/95 text-slate-100 shadow-2xl px-3 py-2.5 flex items-center gap-2.5 text-xs">
      <div className="min-w-0 flex-1">
        <div className="font-bold text-sky-400 text-[11px] truncate">
          Exportado: {artifact.filename}
        </div>
        <div className="text-[10px] opacity-75 truncate">
          Enviar para exportacoes/ do projeto no Drive
        </div>
      </div>
      <button
        type="button"
        disabled={sending}
        onClick={() => void onSendToDrive(artifact)}
        className="px-2.5 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-black text-[11px] flex items-center gap-1 shrink-0 disabled:opacity-50"
      >
        <CloudUpload className="w-3.5 h-3.5" />
        {sending ? 'Enviando...' : 'Enviar para o Drive'}
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Fechar aviso"
        className="p-1 rounded border border-slate-700 opacity-75 hover:opacity-100 shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
