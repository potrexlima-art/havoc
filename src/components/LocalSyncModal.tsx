import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  QrCode,
  Radio,
  RefreshCw,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import type { Project } from '../types/models';
import { generateQrMatrix } from '../lib/qrSvg';
import {
  parseSyncQrPayload,
  type LocalSyncHostSession,
} from '../lib/localWifiSync';
import { mergeHavocPackage, parseHavocPackageText } from '../lib/havocPackage';

export interface ActiveClientConnection {
  hostUrl: string;
  roomCode: string;
  hostSessionId: string;
  connectedAt: string;
}

interface LocalSyncModalProps {
  isOpen: boolean;
  project: Project;
  sunlightMode: boolean;
  syncRole: 'NONE' | 'HOST' | 'CLIENT';
  hostSession: LocalSyncHostSession | null;
  hostSessionId: string;
  syncRevision: number;
  clientConnection: ActiveClientConnection | null;
  statusMessage?: string;
  onClose: () => void;
  onStartHostSession: () => Promise<LocalSyncHostSession>;
  onStopHostSession: () => Promise<void>;
  onConnectClient: (
    hostUrl: string,
    roomCode: string,
  ) => Promise<{ summary: string }>;
  onDisconnectClient: () => void;
  onExportHavocPackage: () => Promise<void>;
  onMergedProjectData: (summaryMsg: string) => Promise<void>;
}

export const LocalSyncModal: React.FC<LocalSyncModalProps> = ({
  isOpen,
  project,
  sunlightMode,
  syncRole,
  hostSession,
  hostSessionId,
  syncRevision,
  clientConnection,
  statusMessage = '',
  onClose,
  onStartHostSession,
  onStopHostSession,
  onConnectClient,
  onDisconnectClient,
  onExportHavocPackage,
  onMergedProjectData,
}) => {
  const [selectedTab, setSelectedTab] = useState<'HOST' | 'CLIENT'>(
    syncRole === 'CLIENT' ? 'CLIENT' : 'HOST',
  );
  const [clientUrl, setClientUrl] = useState(
    clientConnection?.hostUrl ?? '192.168.43.1:8765',
  );
  const [clientCode, setClientCode] = useState(
    clientConnection?.roomCode ?? '',
  );
  const [busy, setBusy] = useState(false);
  const [localStatusMsg, setLocalStatusMsg] = useState('');
  const [qrInputText, setQrInputText] = useState('');
  const mergeFileRef = useRef<HTMLInputElement | null>(null);

  const qrMatrix = useMemo(
    () => (hostSession ? generateQrMatrix(hostSession.qrPayload) : null),
    [hostSession],
  );

  if (!isOpen) return null;

  const effectiveStatus = localStatusMsg || statusMessage;

  const handleStartHost = async () => {
    setBusy(true);
    setLocalStatusMsg('');
    try {
      const session = await onStartHostSession();
      setLocalStatusMsg(
        `Host ativo em ${session.ip}:${session.port} • Código ${session.roomCode} • Tempo real 300ms habilitado`,
      );
    } catch (err) {
      setLocalStatusMsg(
        `Erro ao iniciar Host: ${err instanceof Error ? err.message : 'desconhecido'}`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleStopHost = async () => {
    setBusy(true);
    try {
      await onStopHostSession();
      setLocalStatusMsg('Servidor Wi-Fi local encerrado.');
    } finally {
      setBusy(false);
    }
  };

  const handleClientSync = async () => {
    setBusy(true);
    setLocalStatusMsg('');
    try {
      const res = await onConnectClient(clientUrl, clientCode);
      setLocalStatusMsg(res.summary);
    } catch (err) {
      setLocalStatusMsg(
        `Erro na sincronização: ${err instanceof Error ? err.message : 'verifique IP/Hotspot'}`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleApplyQrText = (raw: string) => {
    setQrInputText(raw);
    const parsed = parseSyncQrPayload(raw);
    if (parsed) {
      setClientUrl(parsed.baseUrl);
      setClientCode(parsed.roomCode);
      setLocalStatusMsg('QR Code lido! Clique em "Conectar e Sincronizar".');
    }
  };

  const handleMergeOfflineFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (syncRole === 'CLIENT') {
      setLocalStatusMsg(
        'Controlado pelo Host da sessão. Desconecte antes de mesclar pacote offline.',
      );
      return;
    }
    setBusy(true);
    try {
      const text = await file.text();
      const pkg = parseHavocPackageText(text);
      const res = await mergeHavocPackage(project.id, pkg);
      const summary = `Mesclagem offline concluída: +${res.addedPoints} pontos novos, ${res.updatedPoints} atualizados, +${res.addedPhotos} fotos.`;
      setLocalStatusMsg(summary);
      await onMergedProjectData(summary);
    } catch (err) {
      setLocalStatusMsg(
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
      style={{ position: 'fixed', inset: 0, zIndex: 99999, pointerEvents: 'auto' }}
      className="bg-black/75 backdrop-blur-xs flex items-center justify-center p-3"
    >
      <div
        className={`w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border p-4 shadow-2xl space-y-3 text-xs ${cardBg}`}
      >
        <div className="flex items-center justify-between border-b border-slate-700/60 pb-2">
          <h3 className="font-black text-sm text-sky-400 flex items-center gap-1.5">
            <Wifi className="w-4 h-4" />
            Sincronizar via Wi-Fi Local (Hotspot • Tempo Real)
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Session Envelope Diagnostics */}
        <div className="rounded-xl border border-slate-700/80 bg-slate-950/60 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="space-y-0.5">
            <div className="font-bold flex items-center gap-1.5">
              <Radio
                className={`w-3.5 h-3.5 ${
                  syncRole !== 'NONE'
                    ? 'text-emerald-400 animate-pulse'
                    : 'text-slate-500'
                }`}
              />
              <span>
                Papel:{' '}
                <b className="text-amber-300">
                  {syncRole === 'HOST'
                    ? 'HOST (Autoridade do Serviço)'
                    : syncRole === 'CLIENT'
                      ? 'CLIENTE (Controlado pelo Host)'
                      : 'Desconectado'}
                </b>
              </span>
            </div>
            <div className="font-mono text-[10px] opacity-80">
              serviceId: {project.id} • rev {syncRevision}
              {hostSessionId ? ` • sessão ${hostSessionId.slice(0, 12)}` : ''}
            </div>
          </div>
          {syncRole !== 'NONE' && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-bold text-[10px]">
              Delta ~250ms ativo
            </span>
          )}
        </div>

        <p className="text-[11px] opacity-80">
          O Host comanda qual serviço está aberto ({project.name}). Ao criar ou abrir outro serviço no Host, o 2º aparelho troca automaticamente para o mesmo serviço sem misturar pontos. A sessão continua ativa em segundo plano ao fechar esta janela.
        </p>

        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950/60 p-1 border border-slate-800">
          <button
            type="button"
            disabled={syncRole === 'CLIENT'}
            onClick={() => setSelectedTab('HOST')}
            className={`py-1.5 rounded-lg font-black disabled:opacity-40 ${
              selectedTab === 'HOST' ? 'bg-sky-500 text-slate-950' : 'opacity-75'
            }`}
          >
            Modo Host (Principal)
          </button>
          <button
            type="button"
            disabled={syncRole === 'HOST'}
            onClick={() => setSelectedTab('CLIENT')}
            className={`py-1.5 rounded-lg font-black disabled:opacity-40 ${
              selectedTab === 'CLIENT' ? 'bg-sky-500 text-slate-950' : 'opacity-75'
            }`}
          >
            Modo Cliente (2º Aparelho)
          </button>
        </div>

        {selectedTab === 'HOST' ? (
          <div className="space-y-3 rounded-xl border border-slate-700/70 p-3 bg-slate-950/40">
            {!hostSession ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStartHost()}
                className="w-full py-2.5 rounded-xl bg-sky-500 text-slate-950 font-black"
              >
                Iniciar Servidor Wi-Fi Local (Host)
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
                  disabled={busy}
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

            <div className="text-[11px] font-semibold text-emerald-300">
              Ao conectar, pontos, vãos e croqui são sincronizados automaticamente em tempo real (~300ms), seguindo sempre o serviço ativo do Host.
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleClientSync()}
                className="flex-1 py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-black flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
                {clientConnection
                  ? 'Ressincronizar com Host'
                  : 'Conectar ao Host (Tempo Real)'}
              </button>
              {clientConnection && (
                <button
                  type="button"
                  onClick={() => {
                    onDisconnectClient();
                    setLocalStatusMsg('Cliente desconectado da sessão.');
                  }}
                  className="px-3 py-2.5 rounded-xl border border-rose-500/50 text-rose-300 font-bold"
                >
                  Desconectar
                </button>
              )}
            </div>
          </div>
        )}

        {/* Fallback 100% Offline (.havoc) */}
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 space-y-2">
          <div className="font-black text-xs text-amber-300">
            Fallback 100% Offline (Quick Share / Bluetooth — Pacote .havoc)
          </div>
          <p className="text-[11px] opacity-80">
            Exporte e mescle pacotes de serviço entre aparelhos sem duplicar pontos já existentes.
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
              disabled={busy || syncRole === 'CLIENT'}
              onClick={() => mergeFileRef.current?.click()}
              className="flex-1 py-2 px-3 rounded-xl border border-emerald-500/60 bg-emerald-500/15 text-emerald-300 font-black flex items-center justify-center gap-1.5 disabled:opacity-40"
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

        {effectiveStatus && (
          <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-[11px] font-semibold text-sky-200">
            {effectiveStatus}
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
