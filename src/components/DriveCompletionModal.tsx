import React from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Loader2,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import type { Project } from '../types/models';
import { DRIVE_ROOT_FOLDER_NAME } from '../lib/driveSyncTypes';
import type { CompletionExportProgress } from '../lib/driveCompletionExporter';

interface DriveCompletionModalProps {
  confirmProject: Project | null;
  previewLabels: string[];
  progress: CompletionExportProgress | null;
  isOnline: boolean;
  driveConnected: boolean;
  sunlightMode: boolean;
  onConfirmExportAll: (project: Project) => void;
  onConfirmMarkOnly: (project: Project) => void;
  onCancelConfirm: () => void;
  onCancelRunning: () => void;
  onCloseFinished: () => void;
}

export const DriveCompletionModal: React.FC<DriveCompletionModalProps> = ({
  confirmProject,
  previewLabels,
  progress,
  isOnline,
  driveConnected,
  sunlightMode,
  onConfirmExportAll,
  onConfirmMarkOnly,
  onCancelConfirm,
  onCancelRunning,
  onCloseFinished,
}) => {
  if (!confirmProject && !progress) return null;

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-700 text-slate-100';

  const isRunning =
    progress?.phase === 'SYNCING_DATA' || progress?.phase === 'EXPORTING';
  const pct =
    progress && progress.totalCount > 0
      ? Math.min(
          100,
          Math.round(
            ((progress.completedItems.length + progress.failedItems.length) /
              progress.totalCount) *
              100,
          ),
        )
      : progress?.phase === 'DONE'
        ? 100
        : 0;

  const node = (
    <div
      data-havoc-modal="true"
      className="havoc-modal-backdrop"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Concluir Levantamento"
        className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[88vh] text-xs ${cardBg}`}
      >
        <div className="px-4 py-3 border-b border-slate-700/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {progress ? (
              isRunning ? (
                <Loader2 className="w-5 h-5 text-sky-400 animate-spin" />
              ) : progress.phase === 'DONE' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-400" />
              )
            ) : (
              <CloudUpload className="w-5 h-5 text-emerald-400" />
            )}
            <h2 className="font-black text-sm text-emerald-400">
              {progress
                ? isRunning
                  ? 'Exportando Fechamento Completo'
                  : progress.phase === 'CANCELLED'
                    ? 'Exportação Cancelada'
                    : 'Fechamento Concluído'
                : 'Concluir Levantamento'}
            </h2>
          </div>
          {!isRunning && (
            <button
              type="button"
              onClick={progress ? onCloseFinished : onCancelConfirm}
              className="p-1.5 rounded-lg border border-slate-700 hover:border-sky-400"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-4 space-y-3 overflow-y-auto havoc-scroll flex-1">
          {/* CONFIRM STATE */}
          {!progress && confirmProject && (
            <>
              <p className="text-[12px] leading-relaxed">
                Deseja gerar e enviar todos os arquivos com dados do projeto{' '}
                <b>&quot;{confirmProject.name}&quot;</b> para o Google Drive agora?
              </p>

              <div
                className={`rounded-xl border px-3 py-2 text-[11px] flex items-start gap-2 ${
                  isOnline && driveConnected
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                }`}
              >
                {isOnline && driveConnected ? (
                  <CloudUpload className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                ) : (
                  <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                )}
                <span>
                  {isOnline && driveConnected
                    ? `Os arquivos serão gerados um por vez e enviados para ${DRIVE_ROOT_FOLDER_NAME}/Havoc_Levantamentos/.../exportacoes/ (substituindo arquivos de mesmo nome sem duplicar), junto com dados.json, index.json e fotos pendentes (midias/).`
                    : 'Sem conexão ativa com o Drive: os arquivos serão gerados e salvos localmente na fila Pendente de envio para subir automaticamente quando a internet/sessão voltar.'}
                </span>
              </div>

              <div className="rounded-xl border border-slate-700/70 bg-slate-950/40 p-3 space-y-1.5">
                <div className="font-bold flex items-center justify-between">
                  <span>Arquivos detectados com dados salvos</span>
                  <span className="font-mono text-sky-400 font-black">
                    {previewLabels.length} arquivo(s)
                  </span>
                </div>
                {previewLabels.length > 0 ? (
                  <div className="flex flex-wrap gap-1 max-h-36 overflow-y-auto havoc-scroll pt-0.5">
                    {previewLabels.map((lbl, i) => (
                      <span
                        key={`${lbl}-${i}`}
                        className="px-2 py-0.5 rounded-md border border-slate-700 bg-slate-900/80 text-[10px]"
                      >
                        {lbl}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] opacity-70">
                    Nenhum módulo com dados preenchidos encontrado ainda — apenas o status será atualizado para Concluído.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onConfirmExportAll(confirmProject)}
                  className="w-full px-4 py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center justify-center gap-1.5"
                >
                  <CloudUpload className="w-4 h-4" />
                  Concluir e Enviar Tudo ao Drive
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onConfirmMarkOnly(confirmProject)}
                    className="px-3 py-2 rounded-xl border border-slate-600 font-bold"
                  >
                    Apenas Marcar Concluído
                  </button>
                  <button
                    type="button"
                    onClick={onCancelConfirm}
                    className="px-3 py-2 rounded-xl border border-slate-700 opacity-80 font-semibold"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </>
          )}

          {/* RUNNING / FINISHED STATE */}
          {progress && (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span className="text-sky-300 truncate">
                    {progress.phase === 'EXPORTING'
                      ? `Exportando e enviando ${progress.currentIndex}/${progress.totalCount}: ${progress.currentLabel}...`
                      : progress.currentLabel}
                  </span>
                  <span className="font-mono text-[11px] shrink-0">{pct}%</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden border border-slate-700">
                  <div
                    className={`h-full transition-all duration-200 ${
                      progress.phase === 'DONE'
                        ? 'bg-emerald-500'
                        : progress.phase === 'CANCELLED'
                          ? 'bg-amber-500'
                          : 'bg-sky-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5">
                  <div className="text-[10px] opacity-75">Enviados</div>
                  <div className="font-black text-emerald-400 text-sm">
                    {progress.uploadedCount}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-2 py-1.5">
                  <div className="text-[10px] opacity-75">Fila Offline</div>
                  <div className="font-black text-amber-400 text-sm">
                    {progress.queuedOfflineCount}
                  </div>
                </div>
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 py-1.5">
                  <div className="text-[10px] opacity-75">Erros</div>
                  <div className="font-black text-rose-400 text-sm">
                    {progress.failedItems.length}
                  </div>
                </div>
              </div>

              {progress.dataSyncStatus === 'CONFLICT' && (
                <div className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>
                    Conflito de versão detectado no dados.json/index.json. Os arquivos de exportação seguem na fila, mas resolva o conflito no painel do Drive.
                  </span>
                </div>
              )}

              {(progress.completedItems.length > 0 ||
                progress.failedItems.length > 0) && (
                <div className="rounded-xl border border-slate-700/70 bg-slate-950/40 p-2.5 max-h-48 overflow-y-auto havoc-scroll space-y-1 text-[10px]">
                  {progress.completedItems.map((it, i) => (
                    <div
                      key={`${it.filename}-${i}`}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="truncate flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                        {it.label}
                      </span>
                      <span
                        className={`font-bold shrink-0 ${
                          it.mode === 'UPLOADED'
                            ? 'text-emerald-300'
                            : 'text-amber-300'
                        }`}
                      >
                        {it.mode === 'UPLOADED' ? 'Drive' : 'Fila'}
                      </span>
                    </div>
                  ))}
                  {progress.failedItems.map((it, i) => (
                    <div
                      key={`err-${it.filename}-${i}`}
                      className="flex items-center justify-between gap-2 text-rose-300"
                    >
                      <span className="truncate flex items-center gap-1">
                        <XCircle className="w-3 h-3 text-rose-400 shrink-0" />
                        {it.label}: {it.error}
                      </span>
                      <span className="font-bold shrink-0">Falha</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-1">
                {isRunning ? (
                  <button
                    type="button"
                    onClick={onCancelRunning}
                    className="w-full px-4 py-2 rounded-xl border border-amber-500/60 bg-amber-500/15 text-amber-300 font-bold"
                  >
                    Cancelar envio restante (mantém os já enviados)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onCloseFinished}
                    className="w-full px-4 py-2.5 rounded-xl bg-sky-500 text-slate-950 font-black"
                  >
                    Fechar
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' && document.body
    ? createPortal(node, document.body)
    : node;
};
