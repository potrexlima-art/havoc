import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertOctagon,
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronRight,
  CloudOff,
  Compass,
  Copy,
  FileWarning,
  Link2Off,
  LocateFixed,
  Plug,
  Route,
  Ruler,
  ShieldCheck,
  Trees,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type {
  AuditCategoryId,
  AuditIssueItem,
  PreClosureAuditReport,
} from '../lib/preClosureAudit';

interface PreClosureAuditModalProps {
  report: PreClosureAuditReport | null;
  mode: 'AUDIT_ONLY' | 'PRE_CLOSE';
  sunlightMode: boolean;
  onNavigateIssue: (item: AuditIssueItem) => void;
  onProceedAnyway: () => void;
  onClose: () => void;
}

function getCategoryIcon(id: AuditCategoryId) {
  switch (id) {
    case 'POLES_WITHOUT_PHOTO':
      return <Camera className="w-4 h-4 text-rose-400 shrink-0" />;
    case 'DUPLICATE_CODES':
      return <Copy className="w-4 h-4 text-rose-400 shrink-0" />;
    case 'OVERLAPPING_POINTS':
      return <LocateFixed className="w-4 h-4 text-orange-400 shrink-0" />;
    case 'MISSING_POLE_SPECS':
      return <Wrench className="w-4 h-4 text-yellow-400 shrink-0" />;
    case 'INCOMPLETE_EQUIPMENT_OR_IP':
      return <Zap className="w-4 h-4 text-orange-400 shrink-0" />;
    case 'DISCONNECTED_POINTS':
      return <Link2Off className="w-4 h-4 text-rose-400 shrink-0" />;
    case 'SERVICE_DROPS_ISSUES':
      return <Plug className="w-4 h-4 text-amber-400 shrink-0" />;
    case 'PRUNINGS_ISSUES':
      return <Trees className="w-4 h-4 text-emerald-400 shrink-0" />;
    case 'PRORDR_ISSUES':
      return <Compass className="w-4 h-4 text-rose-400 shrink-0" />;
    case 'CROSSINGS_CLEARANCES_FENCES':
      return <Route className="w-4 h-4 text-orange-400 shrink-0" />;
    case 'SPAN_AND_ELEVATION_ISSUES':
      return <Ruler className="w-4 h-4 text-yellow-400 shrink-0" />;
    case 'GNSS_ACCURACY_ISSUES':
      return <LocateFixed className="w-4 h-4 text-yellow-400 shrink-0" />;
    case 'PROJECT_METADATA_ISSUES':
      return <FileWarning className="w-4 h-4 text-orange-400 shrink-0" />;
    case 'SYNC_PENDING':
      return <CloudOff className="w-4 h-4 text-purple-400 shrink-0" />;
  }
}

export const PreClosureAuditModal: React.FC<PreClosureAuditModalProps> = ({
  report,
  mode,
  sunlightMode,
  onNavigateIssue,
  onProceedAnyway,
  onClose,
}) => {
  const [hideWarnings, setHideWarnings] = useState(false);

  useEffect(() => {
    setHideWarnings(false);
  }, [report?.auditedAt, report?.projectId]);

  if (!report) return null;

  const criticalItems: Array<{ categoryTitle: string; item: AuditIssueItem }> = [];
  const warningItems: Array<{ categoryTitle: string; item: AuditIssueItem }> = [];
  for (const cat of report.categories) {
    for (const item of cat.items) {
      if (item.severity === 'CRITICAL') {
        criticalItems.push({ categoryTitle: cat.title, item });
      } else {
        warningItems.push({ categoryTitle: cat.title, item });
      }
    }
  }

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-700 text-slate-100';
  const itemBg = sunlightMode
    ? 'bg-slate-50 border-slate-200 hover:border-amber-500 text-slate-900'
    : 'bg-slate-950/60 border-slate-800 hover:border-amber-400 text-slate-100';

  const renderIssueGroup = (
    title: string,
    entries: Array<{ categoryTitle: string; item: AuditIssueItem }>,
    tone: 'CRITICAL' | 'WARNING',
  ) => {
    if (entries.length === 0) return null;
    const isCritical = tone === 'CRITICAL';
    const wrapperCls = isCritical
      ? 'border-rose-500/50 bg-rose-500/5'
      : 'border-yellow-500/45 bg-yellow-500/5';
    const headerCls = isCritical
      ? 'border-rose-500/40 text-rose-300'
      : 'border-yellow-500/35 text-yellow-300';
    const badgeCls = isCritical
      ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
      : 'bg-yellow-500/20 border-yellow-500/50 text-yellow-200';
    const tagCls = isCritical
      ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
      : 'bg-yellow-500/15 border-yellow-500/35 text-yellow-300';

    return (
      <div className={`rounded-xl border overflow-hidden ${wrapperCls}`}>
        <div className={`px-3 py-2 border-b flex items-center justify-between gap-2 ${headerCls}`}>
          <div className="flex items-center gap-2 font-black text-[11px]">
            {isCritical ? (
              <AlertOctagon className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-yellow-400 shrink-0" />
            )}
            <span>{title}</span>
          </div>
          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-black ${badgeCls}`}>
            {entries.length}
          </span>
        </div>
        <div className="p-2 space-y-1.5 max-h-60 overflow-y-auto havoc-scroll">
          {entries.map(({ categoryTitle, item }) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigateIssue(item)}
              className={`w-full text-left rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 transition ${itemBg}`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <div className="mt-0.5">{getCategoryIcon(item.category)}</div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-bold text-[11px] truncate font-mono">
                      {item.label}
                    </span>
                    <span className={`px-1.5 py-0 rounded border text-[9px] font-bold ${tagCls}`}>
                      {categoryTitle}
                    </span>
                  </div>
                  <div className="text-[10px] opacity-75 truncate">{item.detail}</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 opacity-60 shrink-0" />
            </button>
          ))}
        </div>
      </div>
    );
  };

  const node = (
    <div data-havoc-modal="true" className="havoc-modal-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Auditor Pré-Fechamento"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[88vh] text-xs ${cardBg}`}
      >
        <div className="px-4 py-3 border-b border-slate-700/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {report.isClean ? (
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : report.criticalCount > 0 ? (
              <AlertOctagon className="w-5 h-5 text-rose-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-5 h-5 text-yellow-400 shrink-0" />
            )}
            <div className="min-w-0">
              <h2 className="font-black text-sm text-amber-400 truncate">
                Auditor Pré-Fechamento
              </h2>
              <p className="text-[10px] opacity-75 truncate">{report.projectName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg border border-slate-700 hover:border-amber-400"
            aria-label="Fechar auditoria"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto havoc-scroll flex-1">
          {report.isClean ? (
            <div className="rounded-2xl border border-emerald-500/60 bg-emerald-500/15 p-5 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <div className="text-base font-black text-emerald-400">
                Tudo certo para fechamento!
              </div>
              <p className="text-[11px] opacity-85">
                Nenhuma pendência crítica ou de atenção encontrada neste serviço.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-slate-700/70 bg-slate-950/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/50 text-rose-300 text-[10px] font-black">
                    {report.criticalCount} Crítico(s)
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-yellow-500/20 border border-yellow-500/50 text-yellow-300 text-[10px] font-black">
                    {report.warningCount} Atenção
                  </span>
                </div>
                {report.warningCount > 0 && (
                  <label className="flex items-center gap-1.5 text-[10px] font-bold cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={hideWarnings}
                      onChange={(e) => setHideWarnings(e.target.checked)}
                      className="accent-amber-400"
                    />
                    Ocultar alertas de Atenção
                  </label>
                )}
              </div>

              <p className="text-[11px] opacity-80">
                Toque em qualquer alerta para ir direto ao ponto ou aba correspondente e corrigir.
              </p>

              <div className="space-y-3">
                {renderIssueGroup('Críticos', criticalItems, 'CRITICAL')}
                {!hideWarnings && renderIssueGroup('Atenção', warningItems, 'WARNING')}
                {hideWarnings && report.criticalCount === 0 && (
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2.5 text-[11px] text-emerald-300 font-semibold text-center">
                    Nenhum alerta crítico! {report.warningCount} alerta(s) de Atenção oculto(s).
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-700/60 flex flex-wrap gap-2">
          {report.isClean ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-600 font-bold"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={onProceedAnyway}
                className="flex-1 px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black"
              >
                {mode === 'PRE_CLOSE' ? 'Prosseguir para Fechamento' : 'Concluir serviço'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-3 py-2 rounded-xl border border-amber-500/60 bg-amber-500/15 text-amber-300 font-black"
              >
                Corrigir agora
              </button>
              <button
                type="button"
                onClick={onProceedAnyway}
                className="flex-1 px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black"
              >
                Concluir mesmo assim
              </button>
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
