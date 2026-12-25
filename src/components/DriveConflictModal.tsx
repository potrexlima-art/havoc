import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CloudDownload, Copy, UploadCloud } from 'lucide-react';
import type { DriveConflictInfo } from '../lib/driveSyncTypes';

interface DriveConflictModalProps {
  conflict: DriveConflictInfo | null | undefined;
  sunlightMode: boolean;
  isBusy: boolean;
  onDownloadCloud: (projectId: string) => Promise<void>;
  onOverwriteCloud: (projectId: string) => Promise<void>;
  onSaveAsCopy: (projectId: string) => Promise<void>;
  onDismiss: () => void;
}

export const DriveConflictModal: React.FC<DriveConflictModalProps> = ({
  conflict,
  sunlightMode,
  isBusy,
  onDownloadCloud,
  onOverwriteCloud,
  onSaveAsCopy,
  onDismiss,
}) => {
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  if (!conflict) return null;

  const formattedRemoteTime = (() => {
    try {
      return new Date(conflict.remoteUpdatedAt).toLocaleString('pt-BR');
    } catch {
      return conflict.remoteUpdatedAt;
    }
  })();

  const cardBg = sunlightMode
    ? 'bg-white border-rose-500 text-slate-900'
    : 'bg-slate-900 border-rose-500/80 text-slate-100';

  const node = (
    <div data-havoc-modal="true" className="havoc-modal-backdrop">
      <div
        role="alertdialog"
        aria-modal="true"
        className={`w-full max-w-md rounded-2xl border p-4 shadow-2xl space-y-3 text-xs ${cardBg}`}
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <h2 className="font-black text-sm text-rose-400">
              Conflito de Sincronização (Celular × Tablet)
            </h2>
            <p className="mt-1 opacity-90 leading-relaxed">
              O envio automático de <b>{conflict.projectName}</b> foi bloqueado para evitar sobrescrever alterações mais recentes no Google Drive.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-700/70 bg-slate-950/40 p-3 space-y-1 text-[11px] font-mono">
          <div>Base local: <b>v{conflict.localBaseVersion}</b></div>
          <div>Versão no Drive: <b className="text-sky-400">v{conflict.remoteVersion}</b></div>
          <div>Último dispositivo: <b className="text-amber-300">{conflict.remoteLastDevice}</b></div>
          <div>Horário no Drive: <b>{formattedRemoteTime}</b></div>
        </div>

        {conflict.conflictingPoints && conflict.conflictingPoints.length > 0 && (
          <div className="rounded-xl border border-amber-500/45 bg-amber-500/10 p-2.5 space-y-1 text-[11px]">
            <div className="font-bold text-amber-300">
              Pontos com alteração simultânea incompatível:
            </div>
            <div className="max-h-24 overflow-y-auto havoc-scroll space-y-0.5 font-mono text-[10px]">
              {conflict.conflictingPoints.map((cp) => (
                <div key={cp.pointId} className="opacity-90">
                  <b>{cp.pointCode}</b>: {cp.fields.join(', ')}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void onDownloadCloud(conflict.projectId)}
            className="w-full px-3 py-2.5 rounded-xl bg-sky-500 text-slate-950 font-black flex items-center justify-center gap-2 disabled:opacity-40"
          >
            <CloudDownload className="w-4 h-4" />
            1. Baixar versão da nuvem
          </button>

          {!confirmOverwrite ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setConfirmOverwrite(true)}
              className="w-full px-3 py-2.5 rounded-xl border border-rose-500/60 bg-rose-500/15 text-rose-300 font-bold flex items-center justify-center gap-2 disabled:opacity-40"
            >
              <UploadCloud className="w-4 h-4" />
              2. Sobrescrever nuvem com a versão local
            </button>
          ) : (
            <div className="rounded-xl border border-rose-500 bg-rose-500/20 p-2.5 space-y-2">
              <p className="text-[11px] font-bold text-rose-200">
                Confirmar sobrescrita? A versão v{conflict.remoteVersion} ({conflict.remoteLastDevice}) será substituída pela sua cópia local.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmOverwrite(false)}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-600 font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setConfirmOverwrite(false);
                    void onOverwriteCloud(conflict.projectId);
                  }}
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-black"
                >
                  Confirmar Sobrescrita
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void onSaveAsCopy(conflict.projectId)}
            className="w-full px-3 py-2.5 rounded-xl border border-emerald-500/60 bg-emerald-500/15 text-emerald-300 font-bold flex items-center justify-center gap-2 disabled:opacity-40"
          >
            <Copy className="w-4 h-4" />
            3. Salvar como cópia separada
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={onDismiss}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-700 text-[11px] opacity-80"
          >
            Decidir depois (manter edição local pendente)
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' && document.body
    ? createPortal(node, document.body)
    : node;
};
