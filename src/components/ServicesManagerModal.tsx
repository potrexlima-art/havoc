import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Briefcase,
  Check,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Crosshair,
  Download,
  Edit3,
  FolderPlus,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatServiceDataSizeMb } from '../lib/formatSize';
import type { Project, ServiceModality, SpecialProjectFlags, SurveyorProfile } from '../types/models';
import type {
  DriveCatalogEntry,
  DriveExportQueueRecord,
  DriveProjectSyncStatus,
  DriveSyncMetaRecord,
} from '../lib/driveSyncTypes';
import {
  computeProjectDriveStatus,
  getClearLocalCacheEligibility,
} from '../lib/driveSyncService';
import {
  getAllProjectSummaries,
  type ProjectSummary,
} from '../db/projectService';
import { getLiveTelemetry } from '../lib/telemetryStore';
import {
  isValidGpsCoord,
  reverseGeocodeCity,
} from '../lib/reverseGeocode';

interface ServicesManagerModalProps {
  isOpen: boolean;
  activeProjectId: string;
  defaultSurveyor?: SurveyorProfile;
  sunlightMode: boolean;
  isClientControlledByHost?: boolean;
  onClose: () => void;
  onSelectProject: (projectId: string) => Promise<unknown>;
  onCreateService: (input: {
    name: string;
    serviceOrder: string;
    municipality: string;
    municipalityManuallyEdited?: boolean;
    autoDetectedCity?: string;
    concessionaire: string;
    utmZone: number;
    responsibleName: string;
    serviceModality: ServiceModality;
    specialProjects?: SpecialProjectFlags;
  }) => Promise<void>;
  onUpdateServiceHeader: (
    project: Project,
    patch: {
      name: string;
      serviceOrder: string;
      municipality: string;
      municipalityManuallyEdited?: boolean;
      autoDetectedCity?: string;
      concessionaire: string;
      utmZone: number;
      responsibleName: string;
      serviceModality: ServiceModality;
      specialProjects?: SpecialProjectFlags;
    },
  ) => Promise<void>;
  initialEditProjectId?: string | null;
  onClearInitialEditProjectId?: () => void;
  onDuplicateService: (projectId: string) => Promise<void>;
  onDeleteService: (projectId: string) => Promise<void>;
  onCompleteService?: (projectId: string) => Promise<void>;
  onExportHavocPackage?: (projectId: string) => Promise<void>;
  onImportHavocPackage?: (file: File) => Promise<void>;
  driveSignedIn?: boolean;
  driveCatalog?: DriveCatalogEntry[];
  driveMetas?: Record<string, DriveSyncMetaRecord>;
  driveExportQueue?: DriveExportQueueRecord[];
  driveBusy?: boolean;
  onRefreshDriveCatalog?: () => Promise<void>;
  onSyncProjectToDrive?: (projectId: string) => Promise<void>;
  onDownloadProjectFromDrive?: (projectId: string) => Promise<boolean | void>;
  onClearLocalProjectCache?: (projectId: string) => Promise<void>;
  onOpenDriveConflict?: (projectId: string) => void;
  onAuditService?: (projectId: string) => Promise<void>;
  wifiSyncRole?: 'NONE' | 'HOST' | 'CLIENT';
  wifiHostName?: string;
  wifiDrivePaused?: boolean;
}

export const ServicesManagerModal: React.FC<ServicesManagerModalProps> = ({
  isOpen,
  activeProjectId,
  defaultSurveyor,
  sunlightMode,
  isClientControlledByHost = false,
  onClose,
  onSelectProject,
  onCreateService,
  onUpdateServiceHeader,
  initialEditProjectId = null,
  onClearInitialEditProjectId,
  onDuplicateService,
  onDeleteService,
  onCompleteService,
  onExportHavocPackage,
  onImportHavocPackage,
  driveSignedIn = false,
  driveCatalog = [],
  driveMetas = {},
  driveExportQueue = [],
  driveBusy = false,
  onRefreshDriveCatalog,
  onSyncProjectToDrive,
  onDownloadProjectFromDrive,
  onClearLocalProjectCache,
  onOpenDriveConflict,
  onAuditService,
  wifiSyncRole = 'NONE',
  wifiHostName,
  wifiDrivePaused = false,
}) => {
  const [summaries, setSummaries] = useState<ProjectSummary[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [downloadingProjectId, setDownloadingProjectId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [editingProj, setEditingProj] = useState<Project | null>(null);
  const [confirmDeleteProj, setConfirmDeleteProj] = useState<Project | null>(null);

  const [name, setName] = useState('');
  const [serviceOrder, setServiceOrder] = useState('');
  const [municipality, setMunicipality] = useState('');
  const [municipalityManuallyEdited, setMunicipalityManuallyEdited] = useState(false);
  const [autoDetectedCity, setAutoDetectedCity] = useState('');
  const [detectingCity, setDetectingCity] = useState(false);
  const [cityDetectHint, setCityDetectHint] = useState('');
  const municipalityManualRef = useRef(false);
  const [concessionaire, setConcessionaire] = useState('CEMIG-D');
  const [utmZone, setUtmZone] = useState(23);
  const [responsibleName, setResponsibleName] = useState(
    defaultSurveyor?.fullName ?? '',
  );
  const [serviceModality, setServiceModality] =
    useState<ServiceModality>('DISTRIBUICAO_CEMIG');
  const [specialProjects, setSpecialProjects] = useState<SpecialProjectFlags>({});

  const reloadSummaries = async () => {
    const list = await getAllProjectSummaries();
    setSummaries(list);
  };

  useEffect(() => {
    if (isOpen) {
      void reloadSummaries();
    }
  }, [isOpen, activeProjectId]);

  useEffect(() => {
    if (!isOpen || !initialEditProjectId || summaries.length === 0) return;
    const found = summaries.find((s) => s.project.id === initialEditProjectId)?.project;
    if (found) {
      startEdit(found);
      onClearInitialEditProjectId?.();
    }
  }, [isOpen, initialEditProjectId, summaries, onClearInitialEditProjectId]);

  if (!isOpen) return null;

  const detectCityFromGps = async (manualTrigger: boolean) => {
    const t = getLiveTelemetry();
    const lat = isValidGpsCoord(t.lat, t.lng)
      ? t.lat
      : editingProj?.centerLat ?? 0;
    const lng = isValidGpsCoord(t.lat, t.lng)
      ? t.lng
      : editingProj?.centerLng ?? 0;
    if (!isValidGpsCoord(lat, lng)) {
      if (manualTrigger) {
        setCityDetectHint('Sem sinal GPS válido — digite manualmente.');
      }
      return;
    }
    setDetectingCity(true);
    if (manualTrigger) setCityDetectHint('');
    try {
      const res = await reverseGeocodeCity(lat, lng);
      if (!res?.formatted) {
        if (manualTrigger) {
          setCityDetectHint('Offline/sem resposta — digite manualmente.');
        }
        return;
      }
      if (manualTrigger || !municipalityManualRef.current) {
        setMunicipality(res.formatted);
        setAutoDetectedCity(res.formatted);
        setMunicipalityManuallyEdited(false);
        municipalityManualRef.current = false;
        if (manualTrigger) {
          setCityDetectHint(`Detectado: ${res.formatted}`);
        }
      }
    } finally {
      setDetectingCity(false);
    }
  };

  const startCreate = () => {
    setEditingProj(null);
    setName('');
    setServiceOrder('');
    setMunicipality('');
    setMunicipalityManuallyEdited(false);
    setAutoDetectedCity('');
    setCityDetectHint('');
    municipalityManualRef.current = false;
    setConcessionaire('CEMIG-D');
    setUtmZone(23);
    setResponsibleName(defaultSurveyor?.fullName ?? '');
    setServiceModality('DISTRIBUICAO_CEMIG');
    setSpecialProjects({});
    setShowCreateForm(true);
    void detectCityFromGps(false);
  };

  const startEdit = (proj: Project) => {
    setShowCreateForm(false);
    setEditingProj(proj);
    setName(proj.name);
    setServiceOrder(proj.serviceOrder ?? '');
    setMunicipality(proj.municipality || proj.autoDetectedCity || '');
    setMunicipalityManuallyEdited(Boolean(proj.municipalityManuallyEdited));
    setAutoDetectedCity(proj.autoDetectedCity ?? '');
    setCityDetectHint('');
    municipalityManualRef.current = Boolean(proj.municipalityManuallyEdited);
    setConcessionaire(proj.concessionaire);
    setUtmZone(proj.utmZone);
    setResponsibleName(
      proj.surveyor?.fullName ?? proj.responsibleEngineer ?? '',
    );
    setServiceModality(proj.serviceModality ?? 'DISTRIBUICAO_CEMIG');
    setSpecialProjects({ ...(proj.specialProjects ?? {}) });
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const normalizedSpecialProjects: SpecialProjectFlags = {};
    if (specialProjects.travessiaDerDnit) normalizedSpecialProjects.travessiaDerDnit = true;
    if (specialProjects.travessiaLt) normalizedSpecialProjects.travessiaLt = true;
    if (specialProjects.ferrovia) normalizedSpecialProjects.ferrovia = true;
    if (specialProjects.prordr) normalizedSpecialProjects.prordr = true;
    if (specialProjects.padraoOutros) normalizedSpecialProjects.padraoOutros = true;
    const payload = {
      name: name.trim(),
      serviceOrder: serviceOrder.trim(),
      municipality: municipality.trim(),
      municipalityManuallyEdited,
      autoDetectedCity: autoDetectedCity || undefined,
      concessionaire: concessionaire.trim() || 'CEMIG-D',
      utmZone,
      responsibleName: responsibleName.trim(),
      serviceModality,
      specialProjects:
        Object.keys(normalizedSpecialProjects).length > 0
          ? normalizedSpecialProjects
          : undefined,
    };

    if (editingProj) {
      await onUpdateServiceHeader(editingProj, payload);
      setEditingProj(null);
    } else {
      await onCreateService(payload);
      setShowCreateForm(false);
      onClose();
    }
    await reloadSummaries();
  };

  const cardBg = sunlightMode
    ? 'bg-white text-slate-900 border-slate-300'
    : 'bg-slate-900 text-slate-100 border-slate-700';
  const inputBg = sunlightMode
    ? 'bg-slate-50 border-slate-300 text-slate-900'
    : 'bg-slate-950 border-slate-700 text-slate-100';

  const modalNode = (
    <div
      data-havoc-modal="true"
      className="havoc-modal-backdrop"
    >
      <div
        className={`w-full sm:max-w-2xl rounded-2xl border flex flex-col shadow-2xl ${cardBg}`}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700/60">
          <div>
            <h2 className="font-black text-base flex items-center gap-2 text-amber-400">
              <Briefcase className="w-4 h-4" />
              Meus Serviços / Obras (Armazenamento Isolado)
            </h2>
            <p className="text-[11px] opacity-75">
              Cada serviço mantém seus próprios postes, vãos, podas, cercas, croqui e fotos.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-slate-800/60"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto havoc-scroll space-y-3 flex-1 text-xs">
          {isClientControlledByHost && (
            <div className="rounded-xl border border-amber-500/60 bg-amber-500/15 px-3 py-2 text-[11px] font-bold text-amber-300">
              Controlado pelo Host da sessão: criação ou troca manual de serviço está bloqueada neste aparelho enquanto conectado como Cliente.
            </div>
          )}
          {downloadingProjectId && (
            <div className="rounded-xl border border-sky-500/60 bg-sky-500/15 px-3 py-2 text-[11px] font-bold text-sky-300 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              Baixando dados do serviço...
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold opacity-75">
              {summaries.length} serviço(s) cadastrado(s)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {onRefreshDriveCatalog && driveSignedIn && (
                <button
                  type="button"
                  disabled={driveBusy}
                  onClick={() => void onRefreshDriveCatalog()}
                  className="px-2.5 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 font-bold flex items-center gap-1.5 disabled:opacity-40"
                  title="Baixa apenas o index.json leve do Google Drive"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${driveBusy ? 'animate-spin' : ''}`} />
                  Atualizar Drive
                </button>
              )}
              {onImportHavocPackage && (
                <>
                  <button
                    type="button"
                    disabled={isClientControlledByHost}
                    onClick={() => importInputRef.current?.click()}
                    className="px-3 py-2 rounded-xl border border-sky-500/50 bg-sky-500/15 text-sky-300 font-bold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                    title={
                      isClientControlledByHost
                        ? 'Controlado pelo Host da sessão'
                        : 'Restaurar serviço completo exportado do celular ou PC'
                    }
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Importar (.havoc)
                  </button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept=".havoc,.zip,.json,application/octet-stream,*/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) {
                        await onImportHavocPackage(f);
                        await reloadSummaries();
                      }
                    }}
                  />
                </>
              )}
              <button
                type="button"
                disabled={isClientControlledByHost}
                onClick={startCreate}
                title={
                  isClientControlledByHost
                    ? 'Controlado pelo Host da sessão'
                    : 'Criar novo serviço / obra limpo'
                }
                className="px-3.5 py-2 rounded-xl bg-amber-500 text-slate-950 font-black flex items-center gap-1.5 shadow disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <FolderPlus className="w-4 h-4" />
                {isClientControlledByHost
                  ? 'Controlado pelo Host da sessão'
                  : '+ Novo Serviço / Obra'}
              </button>
            </div>
          </div>

          {(showCreateForm || editingProj) && (
            <form
              onSubmit={handleSubmitForm}
              className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5"
            >
              <div className="font-black text-amber-400 text-xs">
                {editingProj
                  ? `Editar Cabeçalho: ${editingProj.name}`
                  : 'Novo Serviço / Obra (Área de Trabalho 100% Limpa)'}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold opacity-75">
                    Nome do Serviço / OS *
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: OS 4512 - Extensão Centro"
                    className={`mt-1 w-full rounded-lg border px-2.5 py-2 ${inputBg}`}
                    required
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold opacity-75">
                    Nº OS / Projeto
                  </label>
                  <input
                    type="text"
                    value={serviceOrder}
                    onChange={(e) => setServiceOrder(e.target.value)}
                    placeholder="Ex: OS-2026-4512"
                    className={`mt-1 w-full rounded-lg border px-2.5 py-2 ${inputBg}`}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold opacity-75">
                      Município / UF
                    </label>
                    <button
                      type="button"
                      disabled={detectingCity}
                      onClick={() => void detectCityFromGps(true)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-sky-500/50 bg-sky-500/15 text-sky-300 text-[10px] font-bold hover:bg-sky-500/25 disabled:opacity-50"
                      title="Detectar cidade e UF automaticamente pela posição GPS atual"
                    >
                      {detectingCity ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Crosshair className="w-3 h-3" />
                      )}
                      Detectar pelo GPS
                    </button>
                  </div>
                  <input
                    type="text"
                    value={municipality}
                    placeholder="Detectado via GPS ou digite Cidade - UF"
                    onChange={(e) => {
                      setMunicipality(e.target.value);
                      setMunicipalityManuallyEdited(true);
                      municipalityManualRef.current = true;
                      setCityDetectHint('');
                    }}
                    className={`mt-1 w-full rounded-lg border px-2.5 py-2 ${inputBg}`}
                  />
                  {cityDetectHint && (
                    <div className="mt-0.5 text-[10px] text-sky-400">
                      {cityDetectHint}
                    </div>
                  )}
                </div>
                <div>
                  <label className="text-[11px] font-semibold opacity-75">
                    Cliente / Concessionária
                  </label>
                  <input
                    type="text"
                    value={concessionaire}
                    onChange={(e) => setConcessionaire(e.target.value)}
                    placeholder="CEMIG-D"
                    className={`mt-1 w-full rounded-lg border px-2.5 py-2 ${inputBg}`}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold opacity-75">
                    Fuso UTM (SIRGAS 2000)
                  </label>
                  <div className="mt-1 flex items-center gap-1">
                    {[21, 22, 23, 24, 25].map((z) => (
                      <button
                        key={z}
                        type="button"
                        onClick={() => setUtmZone(z)}
                        className={`flex-1 py-2 rounded-lg border text-[11px] font-black ${
                          utmZone === z
                            ? 'bg-amber-500 text-slate-950 border-amber-300'
                            : 'bg-slate-950 border-slate-700 text-slate-300'
                        }`}
                      >
                        {z}S
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-semibold opacity-75">
                    Topógrafo Responsável
                  </label>
                  <input
                    type="text"
                    value={responsibleName}
                    onChange={(e) => setResponsibleName(e.target.value)}
                    placeholder="Nome do responsável técnico"
                    className={`mt-1 w-full rounded-lg border px-2.5 py-2 ${inputBg}`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-semibold opacity-75">
                    Modalidade do Serviço / Rede
                  </label>
                  <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setServiceModality('DISTRIBUICAO_CEMIG')}
                      className={`p-2 rounded-xl border text-left ${
                        serviceModality === 'DISTRIBUICAO_CEMIG'
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-slate-700 bg-slate-950/70 text-slate-300'
                      }`}
                    >
                      <div className="font-black text-xs">
                        Rede de Distribuição (CEMIG)
                      </div>
                      <div className="text-[10px] opacity-80">
                        Postes DT/CIRC, MT/BT, Trafo, Chaves, ND-3.1 / ND-5.1
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setServiceModality('ILUMINACAO_PUBLICA')}
                      className={`p-2 rounded-xl border text-left ${
                        serviceModality === 'ILUMINACAO_PUBLICA'
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                          : 'border-slate-700 bg-slate-950/70 text-slate-300'
                      }`}
                    >
                      <div className="font-black text-xs">
                        Iluminação Pública (Aço / Ornamental / QM)
                      </div>
                      <div className="text-[10px] opacity-80">
                        Poste Aço 4m–12m, Ornamental, Suportes S1–S4, Subterrâneo
                      </div>
                    </button>
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-semibold opacity-75">
                    Projetos Especiais (opcional)
                  </label>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {(
                      [
                        ['travessiaDerDnit', 'Travessia DER/DNIT'],
                        ['travessiaLt', 'Travessia LT'],
                        ['ferrovia', 'Ferrovia'],
                        ['prordr', 'PRORDR'],
                        ['padraoOutros', 'Padrão / Outros'],
                      ] as Array<[keyof SpecialProjectFlags, string]>
                    ).map(([flagKey, label]) => {
                      const active = Boolean(specialProjects[flagKey]);
                      return (
                        <button
                          key={flagKey}
                          type="button"
                          onClick={() =>
                            setSpecialProjects((prev) => ({
                              ...prev,
                              [flagKey]: !prev[flagKey],
                            }))
                          }
                          aria-pressed={active}
                          className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition ${
                            active
                              ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                              : 'border-slate-700 bg-slate-950/70 text-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block w-3 h-3 rounded-sm border ${
                              active
                                ? 'bg-amber-400 border-amber-300'
                                : 'border-slate-500'
                            }`}
                          />
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1 text-[10px] opacity-70">
                    Marcar Travessia DER/DNIT, LT, Ferrovia ou PRORDR habilita as verificações de PRORDR e travessias no Auditor Pré-Fechamento.
                  </p>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateForm(false);
                    setEditingProj(null);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-black flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  {editingProj ? 'Salvar Cabeçalho' : 'Criar e Abrir Serviço Limpo'}
                </button>
              </div>
            </form>
          )}

          {/* List of Saved Services */}
          <div className="space-y-2">
            {summaries.map(
              ({
                project,
                pointsCount,
                spansCount,
                fencesCount,
                pruningsCount,
                clearancesCount,
                estimatedBytes,
              }) => {
                const isActive = project.id === activeProjectId;
                const remoteEntry = driveCatalog.find((e) => e.id === project.id);
                const meta = driveMetas[project.id];
                const displayBytes =
                  remoteEntry && remoteEntry.tamanhoBytes > 0 && !meta?.localDirty
                    ? remoteEntry.tamanhoBytes
                    : estimatedBytes;
                const originLabel =
                  wifiSyncRole === 'HOST' && isActive
                    ? {
                        label: 'Em sessão Wi-Fi (Host)',
                        cls: 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300',
                      }
                    : project.isSharedSession ||
                        project.syncRole === 'client' ||
                        project.syncRole === 'host'
                      ? {
                          label: `Trabalhado em conjunto • Host: ${project.sharedWithHostName || wifiHostName || project.originDeviceName || 'Host'}`,
                          cls: 'bg-sky-500/15 border-sky-500/50 text-sky-300',
                        }
                      : {
                          label: 'Original deste dispositivo',
                          cls: 'bg-slate-800/70 border-slate-600/70 text-slate-300',
                        };
                const showDrivePausedBadge =
                  wifiDrivePaused && (isActive || project.syncRole === 'client');
                const driveStatus: DriveProjectSyncStatus = computeProjectDriveStatus(
                  true,
                  meta,
                  remoteEntry,
                );
                const clearEligibility = getClearLocalCacheEligibility(
                  {
                    catalog: driveCatalog,
                    metas: driveMetas,
                    exportQueue: driveExportQueue,
                    isSyncing: driveBusy || downloadingProjectId !== null,
                  },
                  project.id,
                  true,
                );
                const statusBadge =
                  driveStatus === 'SYNCED'
                    ? {
                        label: `Sincronizado v${remoteEntry?.version ?? meta?.baseVersion ?? 1}`,
                        cls: 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300',
                      }
                    : driveStatus === 'PENDING'
                      ? {
                          label: 'Pendente de envio',
                          cls: 'bg-amber-500/20 border-amber-500/60 text-amber-300',
                        }
                      : driveStatus === 'UPDATE_AVAILABLE'
                        ? {
                            label: `Atualização disponível (v${remoteEntry?.version ?? '?'})`,
                            cls: 'bg-sky-500/20 border-sky-500/60 text-sky-300',
                          }
                        : driveStatus === 'CONFLICT'
                          ? {
                              label: 'Conflito',
                              cls: 'bg-rose-500/20 border-rose-500/60 text-rose-300',
                            }
                          : null;
                return (
                  <div
                    key={project.id}
                    className={`rounded-2xl border p-3 space-y-2 ${
                      isActive
                        ? 'border-amber-500 bg-amber-500/10'
                        : 'border-slate-700/70 bg-slate-950/35'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-sm">
                            {project.name}
                          </span>
                          {isActive && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black">
                              SERVIÇO ATIVO
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              project.serviceStatus === 'concluido'
                                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                                : 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                            }`}
                          >
                            {project.serviceStatus === 'concluido'
                              ? 'Concluído'
                              : 'Em Andamento'}
                          </span>
                          {statusBadge && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border flex items-center gap-1 ${statusBadge.cls}`}
                            >
                              <Cloud className="w-2.5 h-2.5" />
                              {statusBadge.label}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${originLabel.cls}`}
                          >
                            {originLabel.label}
                          </span>
                          {showDrivePausedBadge && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-amber-500/20 border-amber-500/60 text-amber-300">
                              Drive pausado (enviado pelo host)
                            </span>
                          )}
                          {(
                            [
                              ['travessiaDerDnit', 'DER/DNIT'],
                              ['travessiaLt', 'LT'],
                              ['ferrovia', 'Ferrovia'],
                              ['prordr', 'PRORDR'],
                              ['padraoOutros', 'Padrão/Outros'],
                            ] as Array<[keyof SpecialProjectFlags, string]>
                          )
                            .filter(([k]) => Boolean(project.specialProjects?.[k]))
                            .map(([k, badgeText]) => (
                              <span
                                key={`sp-${project.id}-${k}`}
                                className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-amber-500/15 border-amber-500/45 text-amber-300"
                              >
                                {badgeText}
                              </span>
                            ))}
                        </div>
                        <p className="text-[11px] opacity-80 mt-0.5">
                          {project.municipality} • {project.concessionaire} • UTM{' '}
                          {project.utmZone}
                          {project.utmHemisphere} •{' '}
                          {new Date(project.updatedAt).toLocaleDateString('pt-BR')}
                        </p>
                        <p className="text-[11px] font-mono text-sky-400 mt-0.5">
                          {pointsCount} postes • {spansCount} vãos •{' '}
                          {fencesCount} cercas • {pruningsCount} podas •{' '}
                          {clearancesCount} afastamentos •{' '}
                          {formatServiceDataSizeMb(displayBytes)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {!isActive && (
                          <button
                            type="button"
                            disabled={isClientControlledByHost}
                            onClick={async () => {
                              await onSelectProject(project.id);
                              onClose();
                            }}
                            title={
                              isClientControlledByHost
                                ? 'Controlado pelo Host da sessão'
                                : 'Abrir serviço'
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-black text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Abrir / Ativar
                          </button>
                        )}
                        {onExportHavocPackage && (
                          <button
                            type="button"
                            onClick={() => void onExportHavocPackage(project.id)}
                            className="px-2 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-sky-300 text-[11px] font-bold flex items-center gap-1"
                            title="Exportar Projeto Completo (.havoc) com todas as fotos e dados"
                          >
                            <Download className="w-3 h-3" />
                            .havoc
                          </button>
                        )}
                        {driveSignedIn && onSyncProjectToDrive && driveStatus !== 'CONFLICT' && (
                          <button
                            type="button"
                            disabled={driveBusy}
                            onClick={async () => {
                              await onSyncProjectToDrive(project.id);
                              await reloadSummaries();
                            }}
                            className="px-2 py-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/10 text-emerald-300 text-[11px] font-bold flex items-center gap-1 disabled:opacity-40"
                            title="Sincronizar este projeto com o Google Drive"
                          >
                            <CloudUpload className="w-3 h-3" />
                            {driveStatus === 'PENDING' ? 'Sincronizar' : 'Drive'}
                          </button>
                        )}
                        {driveSignedIn && driveStatus === 'UPDATE_AVAILABLE' && onDownloadProjectFromDrive && (
                          <button
                            type="button"
                            disabled={driveBusy || downloadingProjectId !== null}
                            onClick={async () => {
                              setDownloadingProjectId(project.id);
                              try {
                                const ok = await onDownloadProjectFromDrive(project.id);
                                await reloadSummaries();
                                if (ok !== false) onClose();
                              } finally {
                                setDownloadingProjectId(null);
                              }
                            }}
                            className="px-2 py-1.5 rounded-lg bg-sky-500 text-slate-950 text-[11px] font-black flex items-center gap-1 disabled:opacity-40"
                          >
                            {downloadingProjectId === project.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <CloudDownload className="w-3 h-3" />
                            )}
                            {downloadingProjectId === project.id
                              ? 'Baixando...'
                              : `Baixar v${remoteEntry?.version}`}
                          </button>
                        )}
                        {driveSignedIn && driveStatus === 'CONFLICT' && onOpenDriveConflict && (
                          <button
                            type="button"
                            onClick={() => onOpenDriveConflict(project.id)}
                            className="px-2 py-1.5 rounded-lg bg-rose-500 text-white text-[11px] font-black"
                          >
                            Resolver Conflito
                          </button>
                        )}
                        {remoteEntry && onClearLocalProjectCache && (
                          <button
                            type="button"
                            disabled={
                              !clearEligibility.canClear ||
                              driveBusy ||
                              downloadingProjectId !== null
                            }
                            onClick={async () => {
                              if (!clearEligibility.canClear) return;
                              if (
                                !window.confirm(
                                  `Limpar cache local de "${project.name}"? Apenas fotos e dados locais deste aparelho serão removidos; o serviço permanecerá intacto no Google Drive.`,
                                )
                              ) {
                                return;
                              }
                              await onClearLocalProjectCache(project.id);
                              await reloadSummaries();
                            }}
                            className="px-2 py-1.5 rounded-lg border border-slate-500/60 text-slate-300 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                            title={
                              clearEligibility.canClear
                                ? 'Remove apenas os arquivos locais pesados; tudo continua seguro no Google Drive'
                                : clearEligibility.reason
                            }
                          >
                            <HardDrive className="w-3 h-3" />
                            Limpar cache local
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await onDuplicateService(project.id);
                            await reloadSummaries();
                          }}
                          className="px-2 py-1.5 rounded-lg border border-slate-600 text-[11px] font-semibold flex items-center gap-1"
                          title="Duplicar serviço"
                        >
                          <Copy className="w-3 h-3" />
                          Duplicar
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(project)}
                          className="px-2 py-1.5 rounded-lg border border-slate-600 text-[11px] font-semibold flex items-center gap-1"
                          title="Editar cabeçalho"
                        >
                          <Edit3 className="w-3 h-3" />
                          Editar
                        </button>
                        {onAuditService && (
                          <button
                            type="button"
                            onClick={() => void onAuditService(project.id)}
                            className="px-2 py-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 text-amber-300 text-[11px] font-bold flex items-center gap-1"
                            title="Auditar pendências antes de concluir este serviço"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            Auditar
                          </button>
                        )}
                        {onCompleteService && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onCompleteService(project.id);
                              await reloadSummaries();
                            }}
                            className="px-2 py-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 text-emerald-300 text-[11px] font-bold flex items-center gap-1"
                            title={
                              project.serviceStatus === 'concluido'
                                ? 'Reexportar e atualizar todos os arquivos deste serviço no Google Drive'
                                : 'Marcar como Concluído e exportar todos os arquivos para o Google Drive'
                            }
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            {project.serviceStatus === 'concluido'
                              ? 'Enviar fechamento ao Drive'
                              : 'Marcar como concluído'}
                          </button>
                        )}
                        {summaries.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteProj(project)}
                            className="px-2 py-1.5 rounded-lg border border-red-500/40 text-red-400 text-[11px] font-bold flex items-center gap-1"
                            title="Excluir Serviço"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Excluir Serviço
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              },
            )}

            {/* Projetos disponíveis apenas no Google Drive (download sob demanda) */}
            {driveCatalog
              .filter((e) => !summaries.some((s) => s.project.id === e.id))
              .map((remote) => (
                <div
                  key={`cloud-${remote.id}`}
                  className="rounded-2xl border border-dashed border-sky-500/50 bg-sky-500/5 p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-sm">{remote.nome}</span>
                      <span className="px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-500/50 text-sky-300 text-[10px] font-bold flex items-center gap-1">
                        <Cloud className="w-2.5 h-2.5" />
                        Na nuvem • v{remote.version}
                      </span>
                    </div>
                    <p className="text-[11px] opacity-75 mt-0.5 font-mono">
                      {remote.quantidadePontos} pts • {formatServiceDataSizeMb(remote.tamanhoBytes)} •{' '}
                      {remote.lastDevice} • {new Date(remote.updatedAt).toLocaleString('pt-BR')}
                      {remote.possuiMidia ? ' • c/ fotos' : ''}
                    </p>
                  </div>
                  {onDownloadProjectFromDrive && (
                    <button
                      type="button"
                      disabled={
                        driveBusy || !driveSignedIn || downloadingProjectId !== null
                      }
                      onClick={async () => {
                        setDownloadingProjectId(remote.id);
                        try {
                          const ok = await onDownloadProjectFromDrive(remote.id);
                          await reloadSummaries();
                          if (ok !== false) onClose();
                        } finally {
                          setDownloadingProjectId(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-black text-[11px] flex items-center gap-1 disabled:opacity-40"
                    >
                      {downloadingProjectId === remote.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CloudDownload className="w-3.5 h-3.5" />
                      )}
                      {downloadingProjectId === remote.id
                        ? 'Baixando...'
                        : 'Baixar do Drive'}
                    </button>
                  )}
                </div>
              ))}
          </div>
        </div>
      </div>

      {/* Pop-Up Modal Obrigatório de Confirmação para Exclusão Manual de Serviço */}
      {confirmDeleteProj && (
        <div
          data-havoc-modal="true"
          className="havoc-modal-backdrop"
        >
          <div
            className={`w-full max-w-md rounded-2xl border border-red-500/60 p-5 shadow-2xl space-y-4 text-xs ${cardBg}`}
          >
            <h3 className="font-black text-sm text-red-400 flex items-center gap-2">
              <Trash2 className="w-4 h-4" />
              Confirmar Exclusão de Serviço
            </h3>
            <p className="leading-relaxed opacity-90">
              Deseja realmente apagar permanentemente o serviço{' '}
              <b>&apos;{confirmDeleteProj.name}&apos;</b>? Esta ação não poderá ser desfeita.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteProj(null)}
                className="px-4 py-2 rounded-xl border border-slate-600 font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = confirmDeleteProj.id;
                  await onDeleteService(targetId);
                  setConfirmDeleteProj(null);
                  await reloadSummaries();
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-white font-black"
              >
                Sim, Apagar Serviço
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};
