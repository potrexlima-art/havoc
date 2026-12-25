import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Cloud,
  CloudOff,
  FolderSync,
  LogIn,
  LogOut,
  RefreshCw,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  detectDriveDeviceKind,
  getSavedDriveWebClientId,
  setSavedDriveWebClientId,
} from '../lib/driveAuth';
import {
  DRIVE_OAUTH_SCOPE,
  DRIVE_ROOT_FOLDER_NAME,
  type DriveAuthState,
  type DriveSyncOverviewState,
} from '../lib/driveSyncTypes';
import { getDriveOfflineQueueCounts } from '../lib/driveSyncService';

interface DriveSyncDrawerProps {
  isOpen: boolean;
  sunlightMode: boolean;
  isOnline: boolean;
  auth: DriveAuthState;
  overview: DriveSyncOverviewState;
  autoUploadExports: boolean;
  autoSyncField: boolean;
  activeProjectId?: string;
  activeProjectName?: string;
  activeProjectStatus?: 'em_andamento' | 'concluido';
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onRefreshCatalog: () => Promise<void>;
  onToggleAutoUploadExports: (next: boolean) => void;
  onToggleAutoSyncField: (next: boolean) => void;
  onClearLocalCache?: (projectId: string) => Promise<void>;
  onAuditActiveProject?: () => void;
  onCompleteActiveProject?: () => void;
}

export const DriveSyncDrawer: React.FC<DriveSyncDrawerProps> = ({
  isOpen,
  sunlightMode,
  isOnline,
  auth,
  overview,
  autoUploadExports,
  autoSyncField,
  activeProjectId,
  activeProjectName,
  activeProjectStatus,
  onClose,
  onSignIn,
  onSignOut,
  onSyncNow,
  onRefreshCatalog,
  onToggleAutoUploadExports,
  onToggleAutoSyncField,
  onAuditActiveProject,
  onCompleteActiveProject,
}) => {
  const [webClientId, setWebClientId] = useState<string>(() =>
    getSavedDriveWebClientId(),
  );
  const [errMsg, setErrMsg] = useState('');

  if (!isOpen) return null;

  const queueCounts = getDriveOfflineQueueCounts(overview, activeProjectId);
  const pendingExports = overview.exportQueue.filter(
    (q) => q.status === 'PENDING',
  );
  const deviceKind = detectDriveDeviceKind();

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-700 text-slate-100';

  const node = (
    <div
      data-havoc-modal="true"
      className="havoc-modal-backdrop"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sincronização Google Drive"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[88vh] text-xs ${cardBg}`}
      >
        <div className="px-4 py-3 border-b border-slate-700/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {auth.signedIn && !auth.tokenExpired ? (
              <Cloud className="w-5 h-5 text-emerald-400" />
            ) : (
              <CloudOff className="w-5 h-5 text-amber-400" />
            )}
            <div>
              <h2 className="font-black text-sm text-sky-400">
                Google Drive Sync ({DRIVE_ROOT_FOLDER_NAME})
              </h2>
              <p className="text-[10px] opacity-75">
                Offline-first • Escopo mínimo <code>drive.file</code> • Dispositivo: {deviceKind}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-slate-700 hover:border-sky-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto havoc-scroll flex-1">
          {auth.tokenExpired && auth.signedIn && (
            <div className="rounded-xl border border-amber-500/60 bg-amber-500/15 p-3 space-y-2 text-amber-200">
              <div className="flex items-start gap-2 font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                <span>
                  Acesso expirado no Google Drive. Seus dados locais estão 100% preservados — reconecte para continuar sincronizando.
                </span>
              </div>
              <button
                type="button"
                disabled={auth.isBusy || !isOnline}
                onClick={async () => {
                  setErrMsg('');
                  try {
                    await onSignIn();
                  } catch (e) {
                    setErrMsg(e instanceof Error ? e.message : String(e));
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-40"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reconectar Google Drive
              </button>
            </div>
          )}

          <div className="rounded-xl border border-slate-700/70 bg-slate-950/40 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-bold">
                  {auth.signedIn
                    ? auth.tokenExpired
                      ? 'Reconectar conta'
                      : 'Conectado ao Google Drive'
                    : 'Não conectado'}
                </div>
                {auth.email && (
                  <div className="text-[11px] font-mono text-sky-400 mt-0.5">
                    {auth.email}
                  </div>
                )}
              </div>
              {auth.signedIn ? (
                <button
                  type="button"
                  disabled={auth.isBusy}
                  onClick={() => void onSignOut()}
                  className="px-2.5 py-1.5 rounded-lg border border-rose-500/40 text-rose-300 font-bold flex items-center gap-1 disabled:opacity-40"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sair
                </button>
              ) : (
                <button
                  type="button"
                  disabled={auth.isBusy || !isOnline}
                  onClick={async () => {
                    setErrMsg('');
                    try {
                      if (auth.mode === 'WEB_GIS') {
                        setSavedDriveWebClientId(webClientId);
                      }
                      await onSignIn();
                    } catch (e) {
                      setErrMsg(e instanceof Error ? e.message : String(e));
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-black flex items-center gap-1.5 disabled:opacity-40"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Entrar com Google
                </button>
              )}
            </div>

            {auth.mode === 'WEB_GIS' && !auth.signedIn && (
              <div className="pt-2 border-t border-slate-800 space-y-1">
                <label className="text-[10px] font-bold opacity-80 block">
                  Web Client ID OAuth (somente navegador/desktop; no Android é automático)
                </label>
                <input
                  type="text"
                  value={webClientId}
                  onChange={(e) => {
                    setWebClientId(e.target.value);
                    setSavedDriveWebClientId(e.target.value);
                  }}
                  placeholder="xxxxx.apps.googleusercontent.com"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] font-mono"
                />
              </div>
            )}

            <div className="text-[10px] opacity-65 font-mono truncate">
              Pasta raiz: {DRIVE_ROOT_FOLDER_NAME}/ • Escopo: {DRIVE_OAUTH_SCOPE}
            </div>
          </div>

          {(errMsg || auth.lastError || overview.lastSyncError) && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-300 break-words">
              {errMsg || auth.lastError || overview.lastSyncError}
            </div>
          )}

          {overview.wifiClientDrivePaused && (
            <div className="rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-200 font-semibold">
              Drive pausado (enviado pelo host): sincronização gerenciada pelo host ({overview.wifiHostName || 'Host'}) durante a sessão Wi-Fi.
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!overview.wifiClientDrivePaused && (!auth.signedIn || auth.tokenExpired || !isOnline || overview.isSyncing)}
              onClick={() => void onSyncNow()}
              className="px-3 py-2 rounded-xl bg-sky-500 text-slate-950 font-black flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <FolderSync className={`w-4 h-4 ${overview.isSyncing ? 'animate-spin' : ''}`} />
              {overview.isSyncing ? 'Sincronizando...' : 'Sincronizar agora'}
            </button>
            <button
              type="button"
              disabled={!auth.signedIn || auth.tokenExpired || !isOnline || overview.isRefreshingCatalog}
              onClick={() => void onRefreshCatalog()}
              className="px-3 py-2 rounded-xl border border-slate-600 font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${overview.isRefreshingCatalog ? 'animate-spin' : ''}`} />
              Atualizar catálogo
            </button>
          </div>

          {onAuditActiveProject && activeProjectId && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onAuditActiveProject();
              }}
              className="w-full px-3 py-2 rounded-xl border border-amber-500/60 bg-amber-500/15 text-amber-300 font-black flex items-center justify-center gap-1.5"
            >
              <AlertTriangle className="w-4 h-4" />
              Auditar antes de concluir
            </button>
          )}

          {onCompleteActiveProject && activeProjectId && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onCompleteActiveProject();
              }}
              className="w-full px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center justify-center gap-1.5"
            >
              <UploadCloud className="w-4 h-4" />
              {activeProjectStatus === 'concluido'
                ? `Reenviar fechamento completo (${activeProjectName || 'Serviço'})`
                : 'Marcar como concluído (Exportar tudo ao Drive)'}
            </button>
          )}

          <label className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 cursor-pointer">
            <span className="font-bold flex items-center gap-1.5 text-emerald-300">
              <Cloud className="w-4 h-4 text-emerald-400" />
              Sincronizar automaticamente em campo
            </span>
            <input
              type="checkbox"
              checked={autoSyncField}
              onChange={(e) => onToggleAutoSyncField(e.target.checked)}
              className="w-4 h-4 accent-emerald-400"
            />
          </label>

          <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-700/70 bg-slate-950/35 px-3 py-2 cursor-pointer">
            <span className="font-bold flex items-center gap-1.5">
              <UploadCloud className="w-4 h-4 text-sky-400" />
              Enviar automaticamente exportações para o Drive
            </span>
            <input
              type="checkbox"
              checked={autoUploadExports}
              onChange={(e) => onToggleAutoUploadExports(e.target.checked)}
              className="w-4 h-4 accent-sky-400"
            />
          </label>

          <div className="rounded-xl border border-slate-700/70 bg-slate-950/35 p-3 space-y-1.5">
            <div className="font-bold flex items-center justify-between">
              <span>Resumo da fila offline</span>
              <span className="font-mono text-[10px] opacity-75">
                {overview.catalog.length} no catálogo
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <div className="rounded-lg border border-slate-800 px-2.5 py-1.5">
                <div className="opacity-70 text-[10px]">Projetos</div>
                <div className="font-black text-amber-400 text-sm">
                  {queueCounts.pendingProjectsCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 px-2.5 py-1.5">
                <div className="opacity-70 text-[10px]">Fotos na fila</div>
                <div className="font-black text-amber-400 text-sm">
                  {queueCounts.pendingPhotosTotal}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 px-2.5 py-1.5">
                <div className="opacity-70 text-[10px]">Exportações</div>
                <div className="font-black text-amber-400 text-sm">
                  {queueCounts.pendingExportsCount}
                </div>
              </div>
            </div>
            {overview.lastSyncMessage && (
              <p className="text-[11px] text-sky-300 pt-1">
                {overview.lastSyncMessage}
              </p>
            )}
            {pendingExports.length > 0 && (
              <div className="pt-1 space-y-1 max-h-28 overflow-y-auto havoc-scroll">
                {pendingExports.map((q) => (
                  <div
                    key={q.id}
                    className={`text-[10px] border rounded px-2 py-1 space-y-0.5 ${
                      q.errorMessage
                        ? 'border-rose-500/40 bg-rose-500/10'
                        : 'border-amber-500/30 bg-amber-500/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">{q.filename}</span>
                      <span
                        className={`font-bold shrink-0 ${
                          q.errorMessage ? 'text-rose-300' : 'text-amber-300'
                        }`}
                      >
                        {q.errorMessage ? 'Erro' : 'Pendente'}
                      </span>
                    </div>
                    {q.errorMessage && (
                      <div className="text-[9.5px] text-rose-200 break-words">
                        {q.errorMessage}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' && document.body
    ? createPortal(node, document.body)
    : node;
};
