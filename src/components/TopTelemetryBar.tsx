import React, { memo, useEffect, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Cloud,
  CloudOff,
  Compass,
  Crosshair,
  FolderPlus,
  Navigation,
  Radio,
  Satellite,
  Sun,
  Moon,
  Wifi,
  WifiOff,
  ChevronDown,
} from 'lucide-react';
import type { LiveTelemetry, Project } from '../types/models';
import { getLiveTelemetry, useLiveTelemetry } from '../lib/telemetryStore';
import { isValidGpsCoord, reverseGeocodeCity } from '../lib/reverseGeocode';

interface TopTelemetryBarProps {
  projects: Project[];
  activeProject?: Project;
  telemetry?: LiveTelemetry;
  isOnline: boolean;
  sunlightMode: boolean;
  gpsEnabled: boolean;
  syncRole?: 'NONE' | 'HOST' | 'CLIENT';
  driveSignedIn?: boolean;
  driveTokenExpired?: boolean;
  driveEmail?: string;
  drivePendingCount?: number;
  driveHasConflict?: boolean;
  driveHasError?: boolean;
  driveIsSyncing?: boolean;
  onOpenDriveSync?: () => void;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (name: string, municipality: string) => void;
  onOpenServicesManager: () => void;
  onCompleteService?: () => void;
  onOpenLocalSync?: () => void;
  onToggleSunlight: () => void;
  onToggleGpsEnabled: () => void;
  onOpenRtkConfig: () => void;
}

const LiveGpsStatusPill = memo<{
  gpsEnabled: boolean;
  onOpenRtkConfig: () => void;
}>(({ gpsEnabled, onOpenRtkConfig }) => {
  const telemetry = useLiveTelemetry();

  const fixColor =
    telemetry.fixQuality === 'RTK_FIXED'
      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
      : telemetry.fixQuality === 'RTK_FLOAT' || telemetry.fixQuality === 'DGPS'
        ? 'bg-amber-500/20 text-amber-400 border-amber-500/40'
        : telemetry.fixQuality === 'NONE'
          ? 'bg-rose-500/20 text-rose-400 border-rose-500/40'
          : 'bg-sky-500/20 text-sky-400 border-sky-500/40';

  const fixLabel =
    telemetry.fixQuality === 'RTK_FIXED'
      ? 'RTK FIX'
      : telemetry.fixQuality === 'RTK_FLOAT'
        ? 'RTK FLT'
        : telemetry.fixQuality === 'GNSS'
          ? 'GPS'
          : telemetry.fixQuality === 'NONE'
            ? 'SEM GPS'
            : 'SIM';

  return (
    <button
      type="button"
      onClick={onOpenRtkConfig}
      className={`flex items-center gap-0.5 sm:gap-1 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full border text-[9.5px] sm:text-[11px] font-bold flex-shrink-0 ${
        !gpsEnabled
          ? 'bg-slate-800/80 text-slate-400 border-slate-700'
          : fixColor
      }`}
      title="Configurar GNSS / RTK Bluetooth"
    >
      {telemetry.fixQuality === 'RTK_FIXED' ? (
        <Radio className="w-2.5 h-2.5 sm:w-3 sm:h-3 animate-pulse" />
      ) : (
        <Satellite className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
      )}
      <span className="hidden sm:inline">{gpsEnabled ? fixLabel : 'ESCRITÓRIO'}</span>
      {gpsEnabled && telemetry.fixQuality !== 'NONE' && (
        <span className="font-mono">±{telemetry.accuracyM.toFixed(0)}m</span>
      )}
      {!gpsEnabled && <span className="sm:hidden">OFF</span>}
    </button>
  );
});

const LiveTelemetryCoordsStrip = memo<{ subBg: string }>(({ subBg }) => {
  const telemetry = useLiveTelemetry();
  return (
    <div
      className={`mt-1 flex items-center gap-2 overflow-x-auto no-scrollbar whitespace-nowrap text-[11px] sm:text-xs font-mono px-2.5 py-0.5 rounded-md border ${subBg}`}
    >
      <div className="flex items-center gap-2 flex-shrink-0">
        <span className="text-amber-500 font-bold">
          SIRGAS {telemetry.utmZone}
          {telemetry.utmHemisphere}
        </span>
        <span>E:{telemetry.easting.toFixed(1)}</span>
        <span>N:{telemetry.northing.toFixed(1)}</span>
        <span className="text-emerald-400 font-semibold">
          Z:{telemetry.elevation.toFixed(1)}m
        </span>
      </div>
      <div className="flex items-center gap-2 opacity-80 flex-shrink-0 ml-auto">
        <span className="flex items-center gap-0.5">
          <Compass className="w-3 h-3 text-sky-400" />
          {telemetry.headingDeg.toFixed(0)}°
        </span>
        <span>Sats:{telemetry.satellites}</span>
      </div>
    </div>
  );
});

export const TopTelemetryBar: React.FC<TopTelemetryBarProps> = memo(({
  projects,
  activeProject,
  isOnline,
  sunlightMode,
  gpsEnabled,
  syncRole = 'NONE',
  driveSignedIn = false,
  driveTokenExpired = false,
  driveEmail = '',
  drivePendingCount = 0,
  driveHasConflict = false,
  driveHasError = false,
  driveIsSyncing = false,
  onOpenDriveSync,
  onSelectProject,
  onCreateProject,
  onOpenServicesManager,
  onCompleteService,
  onOpenLocalSync,
  onToggleSunlight,
  onToggleGpsEnabled,
  onOpenRtkConfig,
}) => {
  const isClientControlledByHost = syncRole === 'CLIENT';
  const [showNewProj, setShowNewProj] = useState(false);
  const [projName, setProjName] = useState('');
  const [projCity, setProjCity] = useState('');
  const [detectingCity, setDetectingCity] = useState(false);
  const projCityManualRef = useRef(false);

  const runQuickDetectCity = async (force = false) => {
    const t = getLiveTelemetry();
    if (!isValidGpsCoord(t.lat, t.lng)) return;
    setDetectingCity(true);
    try {
      const res = await reverseGeocodeCity(t.lat, t.lng);
      if (res?.formatted && (force || !projCityManualRef.current)) {
        setProjCity(res.formatted);
        if (force) projCityManualRef.current = false;
      }
    } finally {
      setDetectingCity(false);
    }
  };

  useEffect(() => {
    if (showNewProj && !projCity.trim() && !projCityManualRef.current) {
      void runQuickDetectCity(false);
    }
  }, [showNewProj]);

  const bgClass = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-950/95 border-slate-800 text-slate-100';

  const subBg = sunlightMode ? 'bg-slate-100 border-slate-300' : 'bg-slate-900 border-slate-800';

  return (
    <header className={`shrink-0 border-b px-1.5 sm:px-2 py-1 select-none z-30 ${bgClass}`}>
      {/* Linha 1: Header Principal 100% responsivo em celulares < 480px */}
      <div className="flex items-center justify-between gap-1 sm:gap-1.5 min-w-0">
        {/* Brand + Project Selector */}
        <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <div className="w-5 h-5 sm:w-7 sm:h-7 rounded-lg bg-amber-500 text-slate-950 font-black flex items-center justify-center text-[11px] sm:text-sm shadow flex-shrink-0">
              H
            </div>
            <span className="font-black tracking-wider text-sm hidden sm:inline">
              HAVOC
            </span>
          </div>

          <div className="relative min-w-0 flex-1 max-w-[96px] min-[400px]:max-w-[118px] sm:max-w-[230px]">
            <select
              aria-label="Projeto ativo"
              disabled={isClientControlledByHost}
              title={
                isClientControlledByHost
                  ? 'Controlado pelo Host da sessão'
                  : activeProject?.name || 'Serviços'
              }
              value={activeProject?.id ?? ''}
              onChange={(e) => onSelectProject(e.target.value)}
              className={`w-full min-w-0 appearance-none text-[10px] sm:text-xs font-semibold rounded-lg border px-1.5 sm:px-2 py-0.5 sm:py-1 pr-5 sm:pr-6 truncate text-ellipsis focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-60 disabled:cursor-not-allowed ${subBg}`}
            >
              {projects.length === 0 ? (
                <option value="">Serviços</option>
              ) : (
                projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))
              )}
            </select>
            <ChevronDown className="w-3 h-3 sm:w-3.5 sm:h-3.5 absolute right-1 sm:right-1.5 top-1/2 -translate-y-1/2 pointer-events-none opacity-60" />
          </div>

          <button
            type="button"
            onClick={onOpenServicesManager}
            title="Gerenciar Meus Serviços / Obras"
            className="px-1.5 sm:px-2 py-0.5 sm:py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-400 text-[9.5px] sm:text-[11px] font-black flex-shrink-0 hover:bg-amber-500/25 transition whitespace-nowrap"
          >
            <span className="sm:hidden">Serviços</span>
            <span className="hidden sm:inline">Meus Serviços</span>
          </button>

          {onCompleteService && activeProject && (
            <button
              type="button"
              onClick={onCompleteService}
              title={
                activeProject.serviceStatus === 'concluido'
                  ? 'Serviço marcado como Concluído (clique para gerenciar)'
                  : 'Salvar e marcar serviço como Concluído'
              }
              className={`p-1 sm:px-2 sm:py-1.5 rounded-lg border text-[10px] sm:text-[11px] font-black flex-shrink-0 transition whitespace-nowrap flex items-center gap-1 ${
                activeProject.serviceStatus === 'concluido'
                  ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
              }`}
            >
              <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span className="hidden md:inline">
                {activeProject.serviceStatus === 'concluido'
                  ? 'Concluído'
                  : 'Concluir Serviço'}
              </span>
            </button>
          )}

          {onOpenLocalSync && (
            <button
              type="button"
              onClick={onOpenLocalSync}
              title="Sincronizar via Wi-Fi Local (Hotspot)"
              className={`p-1 sm:px-2 sm:py-1.5 rounded-lg border text-[10px] sm:text-[11px] font-black flex-shrink-0 transition whitespace-nowrap flex items-center gap-1 ${
                syncRole === 'HOST'
                  ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300'
                  : syncRole === 'CLIENT'
                    ? 'border-amber-500/60 bg-amber-500/20 text-amber-300'
                    : 'border-sky-500/40 bg-sky-500/15 text-sky-400 hover:bg-sky-500/25'
              }`}
            >
              <Wifi className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">
                {syncRole === 'HOST'
                  ? 'Host Live'
                  : syncRole === 'CLIENT'
                    ? 'Cliente Live'
                    : 'Wi-Fi Sync'}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={isClientControlledByHost}
            onClick={() => setShowNewProj((v) => !v)}
            title={
              isClientControlledByHost
                ? 'Controlado pelo Host da sessão'
                : 'Criação rápida de serviço'
            }
            className={`p-1 sm:p-1.5 rounded-lg border flex-shrink-0 hover:border-amber-500 transition disabled:opacity-40 disabled:cursor-not-allowed ${subBg}`}
          >
            <FolderPlus className="w-3 h-3 sm:w-4 sm:h-4 text-amber-500" />
          </button>
        </div>

        {/* Status Pills com scroll horizontal suave em telas estreitas */}
        <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap min-w-0 max-w-[40vw] sm:max-w-none">
          <button
            type="button"
            aria-pressed={gpsEnabled}
            onClick={onToggleGpsEnabled}
            className={`flex items-center gap-0.5 sm:gap-1 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full border text-[9.5px] sm:text-[11px] font-black flex-shrink-0 transition ${
              gpsEnabled
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60 hover:bg-emerald-500/30'
                : 'bg-amber-500/25 text-amber-300 border-amber-400/70 hover:bg-amber-500/35'
            }`}
            title={
              gpsEnabled
                ? 'GPS ativo em campo. Clique para desativar e entrar no Modo Escritório'
                : 'Modo Escritório ativo (GPS desligado). Clique para reativar o rastreamento GPS'
            }
          >
            {gpsEnabled ? (
              <Navigation className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            ) : (
              <Building2 className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            )}
            <span className="sm:hidden">{gpsEnabled ? 'GPS' : 'Off'}</span>
            <span className="hidden sm:inline">
              {gpsEnabled ? 'GPS: ATIVO' : 'GPS: INATIVO (Modo Escritório)'}
            </span>
          </button>

          <LiveGpsStatusPill
            gpsEnabled={gpsEnabled}
            onOpenRtkConfig={onOpenRtkConfig}
          />

          <span
            className={`flex items-center gap-1 px-1.5 py-0.5 sm:py-1 rounded-full border text-[10px] font-semibold flex-shrink-0 ${
              isOnline
                ? 'border-emerald-500/30 text-emerald-400 bg-emerald-500/10'
                : 'border-amber-500/40 text-amber-400 bg-amber-500/15'
            }`}
            title={isOnline ? 'Conectado (Híbrido)' : 'Modo Offline-First'}
          >
            {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            <span className="hidden md:inline">{isOnline ? 'Online' : 'Offline'}</span>
          </span>
        </div>

        {/* Controles sempre visíveis à direita (Google Drive + Tema) */}
        <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0">
          {onOpenDriveSync && (() => {
            const driveRed = driveHasConflict || driveTokenExpired || driveHasError;
            const driveAmber = !driveRed && driveSignedIn && (driveIsSyncing || drivePendingCount > 0);
            const driveGreen = !driveRed && !driveAmber && driveSignedIn;
            const dotClass = driveRed
              ? 'bg-rose-500'
              : driveAmber
                ? 'bg-amber-400 animate-pulse'
                : driveGreen
                  ? 'bg-emerald-400'
                  : 'bg-slate-400';
            const btnClass = driveRed
              ? 'border-rose-500/70 bg-rose-500/20 text-rose-300'
              : driveAmber
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : driveGreen
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-600/80 bg-slate-800/70 text-slate-300 hover:border-sky-400';
            const label = driveHasConflict
              ? 'Conflito'
              : driveTokenExpired
                ? 'Reconectar'
                : driveHasError
                  ? 'Erro'
                  : driveSignedIn
                    ? driveEmail.split('@')[0] || 'Drive'
                    : 'Drive';
            return (
              <button
                type="button"
                onClick={onOpenDriveSync}
                aria-label="Abrir painel do Google Drive"
                title={
                  driveHasConflict
                    ? 'Google Drive: conflito detectado (clique para resolver)'
                    : driveTokenExpired
                      ? `Google Drive (${driveEmail || 'conectado'}): sessão expirada — clique para reconectar`
                      : driveHasError
                        ? 'Google Drive: erro de sincronização (clique para ver)'
                        : driveSignedIn
                          ? `Google Drive: ${driveEmail || 'conectado'}${drivePendingCount > 0 ? ` (${drivePendingCount} pendente(s))` : ' (sincronizado)'}`
                          : 'Conectar ao Google Drive'
                }
                className={`flex items-center gap-1 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full border text-[9.5px] sm:text-[10px] font-bold flex-shrink-0 transition ${btnClass}`}
              >
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${dotClass}`} />
                {driveSignedIn && !driveTokenExpired ? (
                  <Cloud className={`w-3.5 h-3.5 ${driveIsSyncing ? 'animate-pulse' : ''}`} />
                ) : (
                  <CloudOff className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline max-w-[96px] truncate">{label}</span>
                {drivePendingCount > 0 && !driveRed && (
                  <span className="px-1 rounded-full bg-amber-500 text-slate-950 font-black text-[9px] leading-tight">
                    {drivePendingCount}
                  </span>
                )}
              </button>
            );
          })()}

          <button
            type="button"
            onClick={onToggleSunlight}
            title={sunlightMode ? 'Modo Noturno' : 'Modo Sol (Alto Contraste)'}
            className={`p-1 sm:p-1.5 rounded-lg border flex-shrink-0 ${subBg}`}
          >
            {sunlightMode ? (
              <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-700" />
            ) : (
              <Sun className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400" />
            )}
          </button>
        </div>
      </div>

      {/* Linha 2: Coordenadas SIRGAS 23S + Z + Azimute isolado para não re-renderizar o app */}
      <LiveTelemetryCoordsStrip subBg={subBg} />

      {showNewProj && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!projName.trim()) return;
            onCreateProject(projName.trim(), projCity.trim());
            setProjName('');
            setProjCity('');
            projCityManualRef.current = false;
            setShowNewProj(false);
          }}
          className={`mt-2 p-2.5 rounded-xl border flex flex-col sm:flex-row gap-2 ${subBg}`}
        >
          <input
            type="text"
            value={projName}
            onChange={(e) => setProjName(e.target.value)}
            placeholder="Nome do projeto (ex: Extensão Rede Rua Bahia)"
            className="flex-1 rounded-lg px-2.5 py-1.5 text-xs bg-slate-950/60 border border-slate-700 text-inherit focus:outline-none focus:border-amber-500"
            required
          />
          <div className="flex items-center gap-1 sm:w-52">
            <input
              type="text"
              value={projCity}
              onChange={(e) => {
                setProjCity(e.target.value);
                projCityManualRef.current = true;
              }}
              placeholder="Município - UF (auto GPS)"
              className="flex-1 min-w-0 rounded-lg px-2.5 py-1.5 text-xs bg-slate-950/60 border border-slate-700 text-inherit focus:outline-none focus:border-amber-500"
            />
            <button
              type="button"
              disabled={detectingCity}
              onClick={() => void runQuickDetectCity(true)}
              title="Detectar cidade pelo GPS"
              className="p-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
            >
              <Crosshair className={`w-3.5 h-3.5 ${detectingCity ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div className="flex gap-1.5">
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-xs"
            >
              Criar
            </button>
            <button
              type="button"
              onClick={() => setShowNewProj(false)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-600 text-xs"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </header>
  );
});
