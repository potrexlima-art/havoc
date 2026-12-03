import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  QrCode,
  RefreshCw,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import type { Project } from '../types/models';
import { generateQrMatrix } from '../lib/qrSvg';
import {
  generateRoomCode,
  parseSyncQrPayload,
  startLocalSyncHost,
  stopLocalSyncHost,
  subscribeHostIncomingSync,
  syncClientWithHost,
  updateLocalSyncHostPackage,
  type LocalSyncHostSession,
} from '../lib/localWifiSync';
import { mergeHavocPackage, parseHavocPackageText } from '../lib/havocPackage';

interface LocalSyncModalProps {
  isOpen: boolean;
  project: Project;
  sunlightMode: boolean;
  onClose: () => void;
  onExportHavocPackage: () => Promise<void>;
  onMergedProjectData: (summaryMsg: string) => Promise<void>;
}

export const LocalSyncModal: React.FC<LocalSyncModalProps> = ({
  isOpen,
  project,
  sunlightMode,
  onClose,
  onExportHavocPackage,
  onMergedProjectData,
}) => {
  const [role, setRole] = useState<'HOST' | 'CLIENT'>('HOST');
  const [hostSession, setHostSession] = useState<LocalSyncHostSession | null>(null);
  const [clientUrl, setClientUrl] = useState('192.168.43.1:8765');
  const [clientCode, setClientCode] = useState('');
  const [autoSync, setAutoSync] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [qrInputText, setQrInputText] = useState('');
  const mergeFileRef = useRef<HTMLInputElement | null>(null);

  const qrMatrix = useMemo(
    () => (hostSession ? generateQrMatrix(hostSession.qrPayload) : null),
    [hostSession],
  );

  // Subscribe to incoming pushes while Host is active
  useEffect(() => {
    if (!hostSession) return;
    let subHandle: { remove: () => Promise<void> } | null = null;
    const subPromise = subscribeHostIncomingSync(async (json) => {
      try {
        const pkg = parseHavocPackageText(json);
        const res = await mergeHavocPackage(project.id, pkg);
        await updateLocalSyncHostPackage(hostSession, project.id);
        await onMergedProjectData(
          `Sync Wi-Fi: +${res.addedPoints} pontos, ${res.updatedPoints} atualizados, +${res.addedPhotos} fotos`,
        );
        setStatusMsg(
          `Recebido do Cliente: +${res.addedPoints} pts, ${res.updatedPoints} atualiz., +${res.addedPhotos} fotos.`,
        );
      } catch {
        // ignore malformed payload
      }
    });
    if (subPromise) {
      void subPromise.then((h) => {
        subHandle = h;
      });
    }

    const interval = setInterval(() => {
      void updateLocalSyncHostPackage(hostSession, project.id);
    }, 4000);

    return () => {
      clearInterval(interval);
      void subHandle?.remove();
    };
  }, [hostSession, project.id, onMergedProjectData]);

  // Client auto-sync polling
  useEffect(() => {
    if (role !== 'CLIENT' || !autoSync || !clientUrl.trim() || !clientCode.trim()) {
      return;
    }
    const timer = setInterval(() => {
      void handleClientSync(true);
    }, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, autoSync, clientUrl, clientCode, project.id]);

  if (!isOpen) return null;

  const handleStartHost = async () => {
    setBusy(true);
    setStatusMsg('');
    try {
      const code = generateRoomCode();
      const session = await startLocalSyncHost(project.id, code, 8765);
      setHostSession(session);
      setStatusMsg(
        `Host ativo em ${session.ip}:${session.port} • Código ${session.roomCode}`,
      );
    } catch (err) {
      setStatusMsg(
        `Erro ao iniciar Host: ${err instanceof Error ? err.message : 'desconhecido'}`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleStopHost = async () => {
    await stopLocalSyncHost(hostSession);
    setHostSession(null);
    setStatusMsg('Servidor Wi-Fi local encerrado.');
  };

  const handleClientSync = async (silent = false) => {
    if (!silent) setBusy(true);
    try {
      const res = await syncClientWithHost(clientUrl, clientCode, project.id);
      const summary = `Sincronizado com Host! +${res.addedPoints} pontos, ${res.updatedPoints} atualizados, +${res.addedPhotos} fotos.`;
      setStatusMsg(summary);
      await onMergedProjectData(summary);
    } catch (err) {
      if (!silent) {
        setStatusMsg(
          `Erro na sincronização: ${err instanceof Error ? err.message : 'verifique IP/Hotspot'}`,
        );
      }
    } finally {
      if (!silent) setBusy(false);
    }
  };

  const handleApplyQrText = (raw: string) => {
    setQrInputText(raw);
    const parsed = parseSyncQrPayload(raw);
    if (parsed) {
      setClientUrl(parsed.baseUrl);
      setClientCode(parsed.roomCode);
      setStatusMsg('QR Code lido! Clique em "Conectar e Sincronizar".');
    }
  };

  const handleMergeOfflineFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const pkg = parseHavocPackageText(text);
      const res = await mergeHavocPackage(project.id, pkg);
      const summary = `Mesclagem offline concluída: +${res.addedPoints} pontos novos, ${res.updatedPoints} atualizados, +${res.addedPhotos} fotos.`;
      setStatusMsg(summary);
      await onMergedProjectData(summary);
    } catch (err) {
      setStatusMsg(
        `Erro ao mesclar .havoc: ${err instanceof Error ? err.message : 'arquivo inválido'}`,
      );
    } finally {
      setBusy(false);
    }
  };

  const cardBg = sunlightMode
    ? 'bg-white text-slate-900 border-slate-300'
    : 'bg-slate-900 text-slate-100 border-slate-700';

  const modalNode = (
    <div
      style={{ zIndex: 9999 }}
      className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-xs flex items-center justify-center p-3"
    >
      <div
        className={`w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border p-4 shadow-2xl space-y-3 text-xs ${cardBg}`}
      >
        <div className="flex items-center justify-between border-b border-slate-700/60 pb-2">
          <h3 className="font-black text-sm text-sky-400 flex items-center gap-1.5">
            <Wifi className="w-4 h-4" />
            Sincronizar via Wi-Fi Local (Hotspot)
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[11px] opacity-80">
          Trabalhe em equipe com 2 aparelhos na mesma rede Wi-Fi ou Hotspot (sem precisar de internet): um aparelho coleta pontos/fotos e o outro desenha o Croqui em tempo real.
        </p>

        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950/60 p-1 border border-slate-800">
          <button
            type="button"
            onClick={() => setRole('HOST')}
            className={`py-1.5 rounded-lg font-black ${
              role === 'HOST' ? 'bg-sky-500 text-slate-950' : 'opacity-75'
            }`}
          >
            Modo Host (Principal)
          </button>
          <button
            type="button"
            onClick={() => setRole('CLIENT')}
            className={`py-1.5 rounded-lg font-black ${
              role === 'CLIENT' ? 'bg-sky-500 text-slate-950' : 'opacity-75'
            }`}
          >
            Modo Cliente (2º Aparelho)
          </button>
        </div>

        {role === 'HOST' ? (
          <div className="space-y-3 rounded-xl border border-slate-700/70 p-3 bg-slate-950/40">
            {!hostSession ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartHost()}
                className="w-full py-2.5 rounded-xl bg-sky-500 text-slate-950 font-black"
              >
                Iniciar Servidor Wi-Fi Local
              </button>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] opacity-70 uppercase font-bold">
                      Endereço IP Local
                    </div>
                    <div className="font-mono font-black text-sm text-emerald-400">
                      {hostSession.ip}:{hostSession.port}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] opacity-70 uppercase font-bold">
                      Código da Sala
                    </div>
                    <div className="font-mono font-black text-lg text-amber-400">
                      {hostSession.roomCode}
                    </div>
                  </div>
                </div>

                {qrMatrix && (
                  <div className="flex flex-col items-center gap-1.5 bg-white p-3 rounded-xl w-fit mx-auto">
                    <svg
                      width={156}
                      height={156}
                      viewBox={`0 0 ${qrMatrix.size + 4} ${qrMatrix.size + 4}`}
                    >
                      <rect
                        width={qrMatrix.size + 4}
                        height={qrMatrix.size + 4}
                        fill="#FFFFFF"
                      />
                      {qrMatrix.modules.map((row, r) =>
                        row.map((on, c) =>
                          on ? (
                            <rect
                              key={`${r}-${c}`}
                              x={c + 2}
                              y={r + 2}
                              width={1}
                              height={1}
                              fill="#0F172A"
                            />
                          ) : null,
                        ),
                      )}
                    </svg>
                    <span className="text-[10px] font-mono text-slate-700 font-bold flex items-center gap-1">
                      <QrCode className="w-3 h-3" />
                      Aponte o 2º aparelho ou copie o código
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void handleStopHost()}
                  className="w-full py-2 rounded-xl border border-rose-500/50 text-rose-300 font-bold"
                >
                  Encerrar Host Wi-Fi
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2.5 rounded-xl border border-slate-700/70 p-3 bg-slate-950/40">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold opacity-75">
                  IP do Host (ex: 192.168.43.1:8765)
                </label>
                <input
                  value={clientUrl}
                  onChange={(e) => setClientUrl(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold opacity-75">
                  Código da Sala
                </label>
                <input
                  value={clientCode}
                  onChange={(e) => setClientCode(e.target.value)}
                  placeholder="123456"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-bold opacity-75">
                Ou cole o texto do QR Code (HAVOC_SYNC|...)
              </label>
              <input
                value={qrInputText}
                onChange={(e) => handleApplyQrText(e.target.value)}
                placeholder="HAVOC_SYNC|http://192.168.43.1:8765|123456"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px]"
              />
            </div>

            <label className="flex items-center gap-2 text-[11px] font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={autoSync}
                onChange={(e) => setAutoSync(e.target.checked)}
                className="accent-sky-400"
              />
              Sincronização contínua automática (a cada 5s)
            </label>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleClientSync(false)}
              className="w-full py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
              Conectar e Sincronizar Agora
            </button>
          </div>
        )}

        {/* Fallback 100% Offline (.havoc) */}
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2">
          <div className="font-black text-xs text-amber-300">
            Fallback 100% Offline (Quick Share / Bluetooth — Pacote .havoc)
          </div>
          <p className="text-[11px] opacity-80">
            Exporte e mescle pacotes de serviço entre aparelhos sem duplicar pontos já existentes (mesclagem automática por pointId e updatedAt).
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void onExportHavocPackage()}
              className="flex-1 py-2 px-3 rounded-xl bg-sky-500 text-slate-950 font-black flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar Pacote de Serviço (.havoc)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => mergeFileRef.current?.click()}
              className="flex-1 py-2 px-3 rounded-xl border border-emerald-500/60 bg-emerald-500/15 text-emerald-300 font-black flex items-center justify-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              Mesclar Pacote Recebido
            </button>
            <input
              ref={mergeFileRef}
              type="file"
              accept=".havoc,.json"
              onChange={(e) => void handleMergeOfflineFile(e)}
              className="hidden"
            />
          </div>
        </div>

        {statusMsg && (
          <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-[11px] font-semibold text-sky-200">
            {statusMsg}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};
