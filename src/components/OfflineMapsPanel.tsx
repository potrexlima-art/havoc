import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CloudDownload,
  Crosshair,
  HardDrive,
  Layers,
  Lock,
  Map,
  Pause,
  Play,
  RefreshCw,
  Satellite,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { AppSettings, SatelliteProvider } from '../types/models';
import { SATELLITE_PROVIDERS } from '../lib/satelliteProviders';
import {
  SERVICE_BUFFER_OPTIONS_M,
  buildTileKey,
  clearOfflineTileCache,
  clearOldOfflineTiles,
  computeBoundsDimensionsKm,
  computeRegionTilePlan,
  computeServiceAreaBounds,
  deleteOfflinePackage,
  downloadTilesBatch,
  getOfflineTileCacheStats,
  getOldOfflineTilesStats,
  listOfflinePackages,
  saveOfflinePackage,
  type OfflineBounds,
  type OfflineCachePackage,
  type OfflineDownloadMode,
  type OfflineDownloadProgress,
  type OfflineTileCacheStats,
  type OfflineTileTask,
  type ServiceBufferMeters,
} from '../lib/offlineTileCache';

interface OfflineMapsPanelProps {
  open: boolean;
  onClose: () => void;
  getMapBounds: () => OfflineBounds | null;
  getGpsCenter?: () => { lat: number; lng: number } | null;
  getMapCenter?: () => { lat: number; lng: number } | null;
  points?: Array<{ lat: number; lng: number }>;
  boundsVersion: number;
  satelliteProvider: SatelliteProvider;
  baseLayer: AppSettings['baseLayer'];
  projectName?: string;
  onPreviewBoundsChange?: (bounds: OfflineBounds | null) => void;
  onFocusBounds?: (bounds: OfflineBounds) => void;
  onBusyChange?: (busy: boolean, progressLabel?: string) => void;
}

const OSM_URL_TEMPLATE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const STREETS_URL_TEMPLATE =
  'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
const ZOOM_OPTIONS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19];

function formatBufferLabel(m: ServiceBufferMeters): string {
  return m >= 1000 ? `${m / 1000}km` : `${m}m`;
}

function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 100) return `${mb.toFixed(0)} MB`;
  return `${mb.toFixed(1).replace('.', ',')} MB`;
}

function formatDateTimePt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatModeLabel(mode: OfflineDownloadMode): string {
  if (mode === 'sat') return 'Satélite';
  if (mode === 'map') return 'Mapa';
  return 'Ambos';
}

export const OfflineMapsPanel = memo(function OfflineMapsPanel({
  open,
  onClose,
  getMapBounds,
  getGpsCenter,
  getMapCenter,
  points = [],
  boundsVersion,
  satelliteProvider,
  baseLayer,
  projectName,
  onPreviewBoundsChange,
  onFocusBounds,
  onBusyChange,
}: OfflineMapsPanelProps) {
  const [areaMode, setAreaMode] = useState<'SERVICE' | 'VIEWPORT'>('SERVICE');
  const [bufferMeters, setBufferMeters] = useState<ServiceBufferMeters>(500);
  const [mode, setMode] = useState<OfflineDownloadMode>('sat');
  const [minZoom, setMinZoom] = useState<number>(14);
  const [maxZoom, setMaxZoom] = useState<number>(18);
  const [packageName, setPackageName] = useState<string>(
    () => projectName?.trim() || 'Área Offline',
  );
  const [lockedBounds, setLockedBounds] = useState<OfflineBounds | null>(null);
  const [stats, setStats] = useState<OfflineTileCacheStats | null>(null);
  const [oldStats, setOldStats] = useState<{ oldTiles: number; oldBytes: number } | null>(null);
  const [showClearOptions, setShowClearOptions] = useState(false);
  const [packages, setPackages] = useState<OfflineCachePackage[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [paused, setPaused] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [progress, setProgress] = useState<OfflineDownloadProgress | null>(null);
  const [failedTasks, setFailedTasks] = useState<OfflineTileTask[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const pausedRef = useRef(false);
  const lastPackageRef = useRef<OfflineCachePackage | null>(null);
  const onBusyChangeRef = useRef(onBusyChange);
  onBusyChangeRef.current = onBusyChange;

  useEffect(() => {
    if (projectName?.trim() && packageName === 'Área Offline') {
      setPackageName(projectName.trim());
    }
  }, [projectName, packageName]);

  const refreshStats = useCallback(async () => {
    const [next, old] = await Promise.all([
      getOfflineTileCacheStats(),
      getOldOfflineTilesStats(7),
    ]);
    setStats(next);
    setOldStats(old);
    setPackages(listOfflinePackages());
  }, []);

  useEffect(() => {
    if (open) {
      void refreshStats();
    }
  }, [open, refreshStats]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      pausedRef.current = false;
      onPreviewBoundsChange?.(null);
      onBusyChangeRef.current?.(false, undefined);
    };
  }, [onPreviewBoundsChange]);

  const mapUrlTemplate =
    baseLayer === 'STREETS' ? STREETS_URL_TEMPLATE : OSM_URL_TEMPLATE;

  const serviceArea = useMemo(() => {
    if (!open || areaMode !== 'SERVICE') {
      return { bounds: null, source: 'NONE' as const, pointsCount: 0 };
    }
    return computeServiceAreaBounds({
      points,
      bufferMeters,
      gpsCenter: getGpsCenter?.() ?? null,
      mapCenter: getMapCenter?.() ?? null,
    });
    // boundsVersion recalculates fallback map center when user pans
  }, [open, areaMode, points, bufferMeters, getGpsCenter, getMapCenter, boundsVersion]);

  const activeBounds = useMemo(() => {
    if (!open) return null;
    if (areaMode === 'SERVICE') return serviceArea.bounds;
    return lockedBounds ?? getMapBounds();
    // boundsVersion triggers recalculation when the visible viewport changes
  }, [open, areaMode, serviceArea.bounds, lockedBounds, boundsVersion, getMapBounds]);

  useEffect(() => {
    onPreviewBoundsChange?.(open ? activeBounds : null);
  }, [open, activeBounds, onPreviewBoundsChange]);

  const dimensionsKm = useMemo(
    () => (activeBounds ? computeBoundsDimensionsKm(activeBounds) : null),
    [activeBounds],
  );

  const plan = useMemo(() => {
    if (!open || !activeBounds) return null;
    return computeRegionTilePlan({
      bounds: activeBounds,
      mode,
      satelliteProvider,
      mapUrlTemplate,
      minZoom,
      targetMaxZoom: maxZoom,
    });
  }, [open, activeBounds, mode, satelliteProvider, mapUrlTemplate, minZoom, maxZoom]);

  const handleMinZoomChange = (nextMin: number) => {
    setMinZoom(nextMin);
    if (maxZoom < nextMin) setMaxZoom(nextMin);
  };

  const handleMaxZoomChange = (nextMax: number) => {
    setMaxZoom(Math.max(minZoom, Math.min(19, nextMax)));
  };

  const handleToggleLockBounds = () => {
    if (lockedBounds) {
      setLockedBounds(null);
      return;
    }
    const b = getMapBounds();
    if (b) setLockedBounds(b);
  };

  const runBatch = useCallback(
    async (
      tasks: OfflineTileTask[],
      meta: {
        isRetry: boolean;
        pkgMeta?: Omit<OfflineCachePackage, 'id' | 'createdAt' | 'estimatedBytes'>;
      },
    ) => {
      const controller = new AbortController();
      abortRef.current = controller;
      pausedRef.current = false;
      setPaused(false);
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
        paused: false,
        failedTasks: [],
      });
      onBusyChangeRef.current?.(true, `0/${tasks.length}`);

      try {
        const result = await downloadTilesBatch(tasks, {
          concurrency: 4,
          delayMs: 50,
          signal: controller.signal,
          isPaused: () => pausedRef.current,
          onProgress: (p) => {
            setProgress(p);
            const label = p.paused
              ? `Pausado ${p.completed}/${p.total}`
              : `${p.completed}/${p.total}`;
            onBusyChangeRef.current?.(true, label);
          },
        });

        setProgress(result);
        const remainingFailed = result.failedTasks ?? [];
        setFailedTasks(remainingFailed);

        if (!result.cancelled && (result.downloaded > 0 || result.skipped > 0)) {
          if (!meta.isRetry && meta.pkgMeta) {
            const estBytes =
              result.bytesDownloaded > 0
                ? result.bytesDownloaded + result.skipped * 22 * 1024
                : meta.pkgMeta.tileCount * 22 * 1024;
            const savedPkg: OfflineCachePackage = {
              id: `pkg-${Date.now()}`,
              createdAt: new Date().toISOString(),
              estimatedBytes: estBytes,
              ...meta.pkgMeta,
            };
            lastPackageRef.current = savedPkg;
            setPackages(saveOfflinePackage(savedPkg));
          } else if (meta.isRetry && lastPackageRef.current) {
            const updated: OfflineCachePackage = {
              ...lastPackageRef.current,
              estimatedBytes: lastPackageRef.current.estimatedBytes + result.bytesDownloaded,
            };
            lastPackageRef.current = updated;
            setPackages(saveOfflinePackage(updated));
          }
        }

        await refreshStats();

        if (result.cancelled) {
          setStatusMessage(
            `Download cancelado (${result.downloaded} novos salvos, ${result.skipped} já em cache).`,
          );
        } else if (remainingFailed.length > 0) {
          setStatusMessage(
            `Concluído com ${remainingFailed.length} falha(s). Use "Tentar novamente falhas" para baixar somente os pendentes.`,
          );
        } else if (meta.isRetry) {
          setStatusMessage(
            `Todos os ${result.downloaded} tile(s) pendentes foram recuperados com sucesso!`,
          );
        } else {
          setStatusMessage(
            `Área pronta offline (${result.downloaded} baixados, ${result.skipped} já em cache).`,
          );
        }
      } catch (err) {
        setStatusMessage(
          `Erro ao baixar área: ${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        abortRef.current = null;
        pausedRef.current = false;
        setPaused(false);
        setDownloading(false);
        onBusyChangeRef.current?.(false, undefined);
      }
    },
    [refreshStats],
  );

  const handleStartDownload = useCallback(async () => {
    if (downloading || clearing) return;
    const bounds =
      areaMode === 'SERVICE' ? serviceArea.bounds : (lockedBounds ?? getMapBounds());
    if (!bounds) {
      setStatusMessage('Aguarde o mapa carregar para calcular a área.');
      return;
    }

    const currentPlan = computeRegionTilePlan({
      bounds,
      mode,
      satelliteProvider,
      mapUrlTemplate,
      minZoom,
      targetMaxZoom: maxZoom,
    });

    if (currentPlan.tooLarge) {
      setStatusMessage(
        'Área muito extensa. Aproxime o zoom ou reduza o Zoom Máx. antes de iniciar.',
      );
      return;
    }

    const tasks = currentPlan.buildTasks();
    if (tasks.length === 0) {
      setStatusMessage('Nenhum bloco calculado para esta área.');
      return;
    }

    const tileKeys = tasks.map((t) => buildTileKey(t.layer, t.z, t.x, t.y));
    await runBatch(tasks, {
      isRetry: false,
      pkgMeta: {
        name: packageName.trim() || projectName?.trim() || 'Área Offline',
        projectName: projectName?.trim(),
        minZoom: currentPlan.minZoom,
        maxZoom: currentPlan.maxZoom,
        mode,
        satelliteProvider,
        bounds,
        tileKeys,
        tileCount: tasks.length,
      },
    });
  }, [
    downloading,
    clearing,
    areaMode,
    serviceArea.bounds,
    lockedBounds,
    getMapBounds,
    mode,
    satelliteProvider,
    mapUrlTemplate,
    minZoom,
    maxZoom,
    packageName,
    projectName,
    runBatch,
  ]);

  const handleRetryFailed = useCallback(async () => {
    if (downloading || clearing || failedTasks.length === 0) return;
    await runBatch(failedTasks, { isRetry: true });
  }, [downloading, clearing, failedTasks, runBatch]);

  const handleTogglePause = useCallback(() => {
    if (!downloading) return;
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
  }, [downloading]);

  const handleCancelDownload = useCallback(() => {
    pausedRef.current = false;
    setPaused(false);
    abortRef.current?.abort();
  }, []);

  const handleDeletePackage = useCallback(
    async (pkg: OfflineCachePackage) => {
      if (downloading || clearing) return;
      const ok = window.confirm(
        `Excluir o pacote "${pkg.name}" (Z${pkg.minZoom}–Z${pkg.maxZoom}, ${pkg.tileCount} tiles)?`,
      );
      if (!ok) return;
      setClearing(true);
      try {
        const res = await deleteOfflinePackage(pkg.id);
        setPackages(res.remainingPackages);
        setStatusMessage(
          `Pacote "${pkg.name}" removido (${res.deletedTiles} bloco(s) exclusivo(s) liberado(s)).`,
        );
        await refreshStats();
      } finally {
        setClearing(false);
      }
    },
    [downloading, clearing, refreshStats],
  );

  const handleClearOldTiles = useCallback(async () => {
    if (downloading || clearing) return;
    setClearing(true);
    try {
      const res = await clearOldOfflineTiles(7);
      setShowClearOptions(false);
      setStatusMessage(
        res.deletedTiles > 0
          ? `Tiles antigos removidos: ${res.deletedTiles.toLocaleString('pt-BR')} (${formatMb(res.freedBytes)} liberados).`
          : 'Nenhum tile com mais de 7 dias encontrado no cache.',
      );
      await refreshStats();
    } catch (err) {
      setStatusMessage(
        `Falha ao limpar tiles antigos: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setClearing(false);
    }
  }, [downloading, clearing, refreshStats]);

  const handleClearCache = useCallback(async () => {
    if (downloading || clearing) return;
    const confirmed = window.confirm(
      'Remover todos os blocos e pacotes de mapa/satélite salvos offline neste dispositivo?',
    );
    if (!confirmed) return;

    setClearing(true);
    try {
      await clearOfflineTileCache();
      setProgress(null);
      setFailedTasks([]);
      setPackages([]);
      setShowClearOptions(false);
      lastPackageRef.current = null;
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
          ? 'w-[min(21rem,calc(100vw-1rem))] max-h-[70vh] overflow-y-auto havoc-scroll bg-slate-950/95 border border-slate-700 text-slate-100 rounded-2xl p-3 space-y-2.5 text-xs shadow-xl'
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

      {/* Nome do Pacote */}
      <div>
        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          Nome da Área / Serviço
        </label>
        <input
          type="text"
          disabled={downloading}
          value={packageName}
          onChange={(e) => setPackageName(e.target.value)}
          placeholder="Ex: Trecho Rural BH"
          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-100 disabled:opacity-50"
        />
      </div>

      {/* Camada */}
      <div>
        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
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

      {/* Área & Faixa de Zoom */}
      <div className="rounded-xl bg-slate-900 border border-slate-800 p-2.5 space-y-2">
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            disabled={downloading}
            onClick={() => setAreaMode('SERVICE')}
            className={`px-2 py-1.5 rounded-lg border text-[10px] font-bold disabled:opacity-50 ${
              areaMode === 'SERVICE'
                ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                : 'border-slate-700 text-slate-300'
            }`}
          >
            Baixar área do serviço
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={() => setAreaMode('VIEWPORT')}
            className={`px-2 py-1.5 rounded-lg border text-[10px] font-bold disabled:opacity-50 ${
              areaMode === 'VIEWPORT'
                ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                : 'border-slate-700 text-slate-300'
            }`}
          >
            Área visível da tela
          </button>
        </div>

        {areaMode === 'SERVICE' ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span className="font-bold uppercase">Raio / Buffer</span>
              {serviceArea.bounds && onFocusBounds && (
                <button
                  type="button"
                  onClick={() => onFocusBounds(serviceArea.bounds!)}
                  className="text-sky-300 hover:underline font-bold flex items-center gap-0.5"
                >
                  <Crosshair className="w-3 h-3" />
                  Enquadrar
                </button>
              )}
            </div>
            <div className="grid grid-cols-4 gap-1">
              {SERVICE_BUFFER_OPTIONS_M.map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={downloading}
                  onClick={() => setBufferMeters(m)}
                  className={`py-1 rounded border text-[10px] font-bold disabled:opacity-50 ${
                    bufferMeters === m
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                      : 'border-slate-700 text-slate-300'
                  }`}
                >
                  {formatBufferLabel(m)}
                </button>
              ))}
            </div>
            <div className="text-[10px] text-sky-300/90">
              {serviceArea.source === 'POINTS'
                ? `Cobrindo ${serviceArea.pointsCount} ponto(s) + buffer de ${formatBufferLabel(bufferMeters)}`
                : serviceArea.source === 'GPS'
                  ? `Sem pontos ainda — usando GPS atual ±${formatBufferLabel(bufferMeters)}`
                  : serviceArea.source === 'MAP_CENTER'
                    ? `Sem pontos ainda — usando centro da tela ±${formatBufferLabel(bufferMeters)}`
                    : 'Aguardando posição GPS ou centro do mapa...'}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-200 font-semibold">
              {lockedBounds ? 'Retângulo Travado' : 'Área Visível'}
            </span>
            <button
              type="button"
              disabled={downloading}
              onClick={handleToggleLockBounds}
              className={`px-2 py-0.5 rounded border text-[10px] font-bold flex items-center gap-1 disabled:opacity-50 ${
                lockedBounds
                  ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                  : 'border-slate-700 text-slate-300'
              }`}
            >
              {lockedBounds ? (
                <>
                  <Unlock className="w-3 h-3" />
                  <span>Usar Tela Atual</span>
                </>
              ) : (
                <>
                  <Lock className="w-3 h-3" />
                  <span>Travar Área</span>
                </>
              )}
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 text-[10px]">
          <div>
            <label className="text-slate-400 font-bold">Zoom Mín.</label>
            <select
              disabled={downloading}
              value={minZoom}
              onChange={(e) => handleMinZoomChange(Number(e.target.value))}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-mono text-slate-100 disabled:opacity-50"
            >
              {ZOOM_OPTIONS.filter((z) => z <= 18).map((z) => (
                <option key={`zmin-${z}`} value={z}>
                  Z{z}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-slate-400 font-bold">Zoom Máx. (até 19)</label>
            <select
              disabled={downloading}
              value={maxZoom}
              onChange={(e) => handleMaxZoomChange(Number(e.target.value))}
              className="mt-0.5 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-mono text-slate-100 disabled:opacity-50"
            >
              {ZOOM_OPTIONS.filter((z) => z >= minZoom).map((z) => (
                <option key={`zmax-${z}`} value={z}>
                  Z{z}
                </option>
              ))}
            </select>
          </div>
        </div>

        {plan ? (
          <div className="space-y-1 pt-1 border-t border-slate-800 text-[11px] text-slate-400">
            <div className="flex items-center justify-between">
              <span>
                <strong className="text-slate-100">
                  {plan.totalTiles.toLocaleString('pt-BR')}
                </strong>{' '}
                tiles
                {mode === 'both' && (
                  <span className="text-[10px] opacity-80">
                    {' '}
                    (Sat {plan.satTiles} / Mapa {plan.mapTiles})
                  </span>
                )}
              </span>
              <span>
                Est.:{' '}
                <strong className="text-amber-300">
                  ~
                  {plan.estimatedMb >= 100
                    ? plan.estimatedMb.toFixed(0)
                    : plan.estimatedMb.toFixed(1).replace('.', ',')}{' '}
                  MB
                </strong>
              </span>
            </div>
            {dimensionsKm && (
              <div className="flex items-center justify-between text-[10px] opacity-80">
                <span>
                  Faixa: Z{plan.minZoom}–Z{plan.maxZoom}
                </span>
                <span>
                  {dimensionsKm.widthKm} × {dimensionsKm.heightKm} km
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="text-[11px] text-slate-400">
            Calculando enquadramento atual...
          </div>
        )}

        {plan?.tooLarge && (
          <div className="text-[10px] text-rose-300 leading-snug font-medium">
            Área muito grande ({plan.totalTiles.toLocaleString('pt-BR')} tiles). Aproxime o mapa ou reduza o Zoom Máx.
          </div>
        )}
      </div>

      {/* Progresso */}
      {progress && (
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-100">
              {paused ? 'Pausado: ' : 'Baixados '}
              {progress.completed.toLocaleString('pt-BR')} /{' '}
              {progress.total.toLocaleString('pt-BR')}
            </span>
            <span className="font-bold text-amber-300">{progressPct}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${
                paused ? 'bg-sky-400' : 'bg-amber-400'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            <span>Novos: {progress.downloaded}</span>
            <span>Cache: {progress.skipped}</span>
            {progress.bytesDownloaded > 0 && (
              <span>{formatMb(progress.bytesDownloaded)}</span>
            )}
            {progress.failed > 0 && (
              <span className="text-rose-300 font-bold">
                Falhas: {progress.failed}
              </span>
            )}
          </div>
        </div>
      )}

      {statusMessage && (
        <div className="text-[11px] text-slate-200 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 leading-snug">
          {statusMessage}
        </div>
      )}

      {/* Ações de Download */}
      <div className="space-y-1.5">
        {!downloading ? (
          <button
            type="button"
            disabled={!plan || plan.tooLarge || clearing}
            onClick={() => void handleStartDownload()}
            className="w-full py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            <CloudDownload className="w-4 h-4" />
            <span>Baixar Área Selecionada</span>
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={handleTogglePause}
              className={`py-2 px-2 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1 ${
                paused
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-sky-600 text-white'
              }`}
            >
              {paused ? (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Retomar</span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pausar</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleCancelDownload}
              className="py-2 px-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] flex items-center justify-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancelar</span>
            </button>
          </div>
        )}

        {!downloading && failedTasks.length > 0 && (
          <button
            type="button"
            onClick={() => void handleRetryFailed()}
            className="w-full py-1.5 px-3 rounded-xl border border-amber-400/60 bg-amber-500/15 text-amber-300 font-bold text-[11px] flex items-center justify-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Tentar novamente falhas ({failedTasks.length})</span>
          </button>
        )}
      </div>

      {/* Gerenciador de Cache Offline */}
      <div className="border-t border-slate-800 pt-2.5 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1 text-slate-300 font-semibold">
            <HardDrive className="w-3.5 h-3.5 text-sky-400" />
            <span>Cache Offline ({packages.length} pac.)</span>
          </span>
          <span className="font-bold text-sky-300">
            {stats ? formatMb(stats.totalBytes) : '0,0 MB'}
          </span>
        </div>

        {stats && (
          <div className="text-[10px] text-slate-400 flex items-center justify-between">
            <span>{stats.totalTiles.toLocaleString('pt-BR')} tiles salvos</span>
            <span>
              Sat: {stats.satTiles} | Mapa: {stats.mapTiles}
            </span>
          </div>
        )}

        {packages.length > 0 && (
          <div className="space-y-1.5 max-h-40 overflow-y-auto havoc-scroll pr-0.5">
            {packages.map((pkg) => (
              <div
                key={pkg.id}
                className="rounded-lg bg-slate-900 border border-slate-800 p-2 text-[10px] space-y-1"
              >
                <div className="flex items-start justify-between gap-1.5">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-100 truncate">
                      {pkg.name}
                    </div>
                    <div className="text-slate-400">
                      {formatDateTimePt(pkg.createdAt)} • Z{pkg.minZoom}–Z
                      {pkg.maxZoom} • {formatModeLabel(pkg.mode)}
                    </div>
                    <div className="text-sky-300 font-mono">
                      {pkg.tileCount.toLocaleString('pt-BR')} tiles • ~
                      {formatMb(pkg.estimatedBytes)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {onFocusBounds && (
                      <button
                        type="button"
                        onClick={() => onFocusBounds(pkg.bounds)}
                        className="p-1 rounded border border-slate-700 text-slate-300 hover:border-sky-400"
                        title="Ir para esta área no mapa"
                      >
                        <Crosshair className="w-3 h-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={downloading || clearing}
                      onClick={() => void handleDeletePackage(pkg)}
                      className="p-1 rounded border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 disabled:opacity-40"
                      title="Excluir este pacote"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {!showClearOptions ? (
          <button
            type="button"
            disabled={downloading || clearing || !stats || stats.totalTiles === 0}
            onClick={() => setShowClearOptions(true)}
            className="w-full py-1.5 px-2.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 text-[11px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>
              {clearing ? 'Limpando Cache...' : 'Limpar tiles antigos / cache do mapa'}
            </span>
          </button>
        ) : (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2 space-y-1.5 text-[10px]">
            <div className="font-bold text-rose-200">
              Liberar espaço do mapa offline:
            </div>
            <button
              type="button"
              disabled={downloading || clearing}
              onClick={() => void handleClearOldTiles()}
              className="w-full py-1.5 px-2 rounded border border-amber-500/50 bg-amber-500/15 text-amber-200 font-bold"
            >
              Limpar antigos (&gt; 7 dias)
              {oldStats && oldStats.oldTiles > 0
                ? ` — ${oldStats.oldTiles} tiles (${formatMb(oldStats.oldBytes)})`
                : ''}
            </button>
            <button
              type="button"
              disabled={downloading || clearing}
              onClick={() => void handleClearCache()}
              className="w-full py-1.5 px-2 rounded bg-rose-600 text-white font-bold"
            >
              Limpar todo cache do mapa ({stats ? formatMb(stats.totalBytes) : '0,0 MB'})
            </button>
            <button
              type="button"
              disabled={clearing}
              onClick={() => setShowClearOptions(false)}
              className="w-full py-1 rounded border border-slate-600 text-slate-300 font-semibold"
            >
              Cancelar
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
