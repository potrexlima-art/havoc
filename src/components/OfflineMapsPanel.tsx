import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CloudDownload, HardDrive, Layers, Map, Satellite, Trash2, X } from 'lucide-react';
import type { AppSettings, SatelliteProvider } from '../types/models';
import { SATELLITE_PROVIDERS } from '../lib/satelliteProviders';
import {
  clearOfflineTileCache,
  computeRegionTilePlan,
  downloadTilesBatch,
  getOfflineTileCacheStats,
  type OfflineBounds,
  type OfflineDownloadMode,
  type OfflineDownloadProgress,
  type OfflineTileCacheStats,
} from '../lib/offlineTileCache';

interface OfflineMapsPanelProps {
  open: boolean;
  onClose: () => void;
  getMapBounds: () => OfflineBounds | null;
  boundsVersion: number;
  satelliteProvider: SatelliteProvider;
  baseLayer: AppSettings['baseLayer'];
  onBusyChange?: (busy: boolean, progressLabel?: string) => void;
}

const OSM_URL_TEMPLATE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const STREETS_URL_TEMPLATE =
  'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';

function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 100) return `${mb.toFixed(0)} MB`;
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}

export const OfflineMapsPanel = memo(function OfflineMapsPanel({
  open,
  onClose,
  getMapBounds,
  boundsVersion,
  satelliteProvider,
  baseLayer,
  onBusyChange,
}: OfflineMapsPanelProps) {
  const [mode, setMode] = useState<OfflineDownloadMode>('both');
  const [stats, setStats] = useState<OfflineTileCacheStats | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [progress, setProgress] = useState<OfflineDownloadProgress | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const onBusyChangeRef = useRef(onBusyChange);
  onBusyChangeRef.current = onBusyChange;

  const refreshStats = useCallback(async () => {
    const next = await getOfflineTileCacheStats();
    setStats(next);
  }, []);

  useEffect(() => {
    if (open) {
      void refreshStats();
    }
  }, [open, refreshStats]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      onBusyChangeRef.current?.(false, undefined);
    };
  }, []);

  const mapUrlTemplate =
    baseLayer === 'STREETS' ? STREETS_URL_TEMPLATE : OSM_URL_TEMPLATE;

  const plan = useMemo(() => {
    if (!open) return null;
    const bounds = getMapBounds();
    if (!bounds) return null;
    return computeRegionTilePlan({
      bounds,
      mode,
      satelliteProvider,
      mapUrlTemplate,
      minZoom: 13,
      targetMaxZoom: 19,
    });
    // boundsVersion triggers recalculation when the visible viewport changes
  }, [open, boundsVersion, mode, satelliteProvider, mapUrlTemplate, getMapBounds]);

  const handleStartDownload = useCallback(async () => {
    if (downloading || clearing) return;
    const bounds = getMapBounds();
    if (!bounds) {
      setStatusMessage('Aguarde o mapa carregar para calcular a área.');
      return;
    }

    const currentPlan = computeRegionTilePlan({
      bounds,
      mode,
      satelliteProvider,
      mapUrlTemplate,
      minZoom: 13,
      targetMaxZoom: 19,
    });

    if (currentPlan.tooLarge) {
      setStatusMessage(
        'Área muito extensa. Aproxime o zoom no mapa antes de iniciar.',
      );
      return;
    }

    const tasks = currentPlan.buildTasks();
    if (tasks.length === 0) {
      setStatusMessage('Nenhum bloco calculado para esta área.');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setDownloading(true);
    setStatusMessage(null);
    setProgress({
      completed: 0,
      downloaded: 0,
      skipped: 0,
      failed: 0,
      total: tasks.length,
      bytesDownloaded: 0,
      cancelled: false,
    });
    onBusyChangeRef.current?.(true, `0/${tasks.length}`);

    try {
      const result = await downloadTilesBatch(tasks, {
        concurrency: 4,
        delayMs: 50,
        signal: controller.signal,
        onProgress: (p) => {
          setProgress(p);
          onBusyChangeRef.current?.(true, `${p.completed}/${p.total}`);
        },
      });

      setProgress(result);
      await refreshStats();

      if (result.cancelled) {
        setStatusMessage(
          `Download cancelado (${result.downloaded} novos salvos, ${result.skipped} já em cache).`,
        );
      } else if (result.failed > 0) {
        setStatusMessage(
          `Concluído: ${result.downloaded} salvos, ${result.skipped} em cache e ${result.failed} falharam.`,
        );
      } else {
        setStatusMessage(
          `Área pronta para uso offline (${result.downloaded} baixados, ${result.skipped} já salvos).`,
        );
      }
    } catch (err) {
      setStatusMessage(
        `Erro ao baixar área: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      abortRef.current = null;
      setDownloading(false);
      onBusyChangeRef.current?.(false, undefined);
    }
  }, [
    downloading,
    clearing,
    getMapBounds,
    mode,
    satelliteProvider,
    mapUrlTemplate,
    refreshStats,
  ]);

  const handleCancelDownload = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleClearCache = useCallback(async () => {
    if (downloading || clearing) return;
    const confirmed = window.confirm(
      'Remover todos os blocos de mapa e satélite salvos offline neste dispositivo?',
    );
    if (!confirmed) return;

    setClearing(true);
    try {
      await clearOfflineTileCache();
      setProgress(null);
      setStatusMessage('Cache offline limpo com sucesso.');
      await refreshStats();
    } catch (err) {
      setStatusMessage(
        `Falha ao limpar cache: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setClearing(false);
    }
  }, [downloading, clearing, refreshStats]);

  const satLabel =
    SATELLITE_PROVIDERS[satelliteProvider]?.shortLabel ?? 'Satélite';

  const progressPct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.completed / progress.total) * 100))
      : 0;

  return (
    <div
      className={
        open
          ? 'w-[min(20rem,calc(100vw-1rem))] max-h-[65vh] overflow-y-auto havoc-scroll bg-slate-950/98 border border-slate-700 text-slate-100 rounded-2xl p-3 space-y-3 text-xs shadow-xl'
          : 'hidden'
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-amber-400 uppercase text-[11px] tracking-wider">
          <CloudDownload className="w-4 h-4" />
          <span>Mapas Offline</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800"
          title="Fechar painel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div>
        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
          Camada para Baixar
        </div>
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            disabled={downloading}
            onClick={() => setMode('sat')}
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold flex flex-col items-center gap-0.5 disabled:opacity-50 ${
              mode === 'sat'
                ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                : 'border-slate-700 text-slate-300'
            }`}
          >
            <Satellite className="w-3.5 h-3.5" />
            <span>Satélite</span>
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={() => setMode('map')}
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold flex flex-col items-center gap-0.5 disabled:opacity-50 ${
              mode === 'map'
                ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                : 'border-slate-700 text-slate-300'
            }`}
          >
            <Map className="w-3.5 h-3.5" />
            <span>Mapa</span>
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={() => setMode('both')}
            className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold flex flex-col items-center gap-0.5 disabled:opacity-50 ${
              mode === 'both'
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                : 'border-slate-700 text-slate-300'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Ambos</span>
          </button>
        </div>
        {mode !== 'map' && (
          <div className="mt-1 text-[10px] text-slate-400 truncate">
            Satélite ativo: <span className="text-sky-300">{satLabel}</span>
          </div>
        )}
      </div>

      <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2.5 space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-slate-300 font-semibold">Área Visível na Tela</span>
          {plan && (
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                plan.cappedTo18
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-slate-800 text-slate-200'
              }`}
            >
              Z{plan.minZoom}–Z{plan.maxZoom}
              {plan.cappedTo18 ? ' (auto)' : ''}
            </span>
          )}
        </div>

        {plan ? (
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>
              <strong className="text-slate-100">
                {plan.totalTiles.toLocaleString('pt-BR')}
              </strong>{' '}
              blocos
            </span>
            <span>
              Estimativa:{' '}
              <strong className="text-amber-300">
                ~
                {plan.estimatedMb >= 100
                  ? plan.estimatedMb.toFixed(0)
                  : plan.estimatedMb.toFixed(1).replace('.', ',')}{' '}
                MB
              </strong>
            </span>
          </div>
        ) : (
          <div className="text-[11px] text-slate-400">
            Calculando enquadramento atual...
          </div>
        )}

        {plan?.cappedTo18 && !plan.tooLarge && (
          <div className="text-[10px] text-amber-300/90 leading-snug">
            Área ampla: zoom máximo ajustado automaticamente para 18 para evitar excesso de blocos.
          </div>
        )}

        {plan?.tooLarge && (
          <div className="text-[10px] text-rose-300 leading-snug font-medium">
            Área muito grande ({plan.totalTiles.toLocaleString('pt-BR')} blocos). Aproxime mais o mapa antes de baixar.
          </div>
        )}
      </div>

      {progress && (
        <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-100">
              Baixados {progress.completed.toLocaleString('pt-BR')} de{' '}
              {progress.total.toLocaleString('pt-BR')}
            </span>
            <span className="font-bold text-amber-300">{progressPct}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-all duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            <span>Novos: {progress.downloaded}</span>
            <span>Cache: {progress.skipped}</span>
            {progress.failed > 0 && (
              <span className="text-rose-300">Falhas: {progress.failed}</span>
            )}
          </div>
        </div>
      )}

      {statusMessage && (
        <div className="text-[11px] text-slate-200 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 leading-snug">
          {statusMessage}
        </div>
      )}

      <div className="flex items-center gap-1.5">
        {!downloading ? (
          <button
            type="button"
            disabled={!plan || plan.tooLarge || clearing}
            onClick={() => void handleStartDownload()}
            className="flex-1 py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            <CloudDownload className="w-4 h-4" />
            <span>Baixar Área Visível</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleCancelDownload}
            className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] flex items-center justify-center gap-1.5"
          >
            <X className="w-4 h-4" />
            <span>Cancelar</span>
          </button>
        )}
      </div>

      <div className="border-t border-slate-800 pt-2.5 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1 text-slate-300 font-semibold">
            <HardDrive className="w-3.5 h-3.5 text-sky-400" />
            <span>Cache Offline</span>
          </span>
          <span className="font-bold text-sky-300">
            {stats ? formatMb(stats.totalBytes) : '0,0 MB'}
          </span>
        </div>

        {stats && (
          <div className="text-[10px] text-slate-400 flex items-center justify-between">
            <span>{stats.totalTiles.toLocaleString('pt-BR')} blocos salvos</span>
            <span>
              Sat: {stats.satTiles} | Mapa: {stats.mapTiles}
            </span>
          </div>
        )}

        <button
          type="button"
          disabled={downloading || clearing || !stats || stats.totalTiles === 0}
          onClick={() => void handleClearCache()}
          className="w-full py-1.5 px-2.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 text-[11px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>{clearing ? 'Limpando Cache...' : 'Limpar Cache Offline'}</span>
        </button>
      </div>
    </div>
  );
});
