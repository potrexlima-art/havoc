import React from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronRight,
  CloudOff,
  Copy,
  Link2Off,
  ShieldCheck,
  X,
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
      return <Camera className="w-4 h-4 text-amber-400 shrink-0" />;
    case 'DISCONNECTED_POINTS':
      return <Link2Off className="w-4 h-4 text-sky-400 shrink-0" />;
    case 'DUPLICATE_CODES':
      return <Copy className="w-4 h-4 text-rose-400 shrink-0" />;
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
  if (!report) return null;

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-700 text-slate-100';
  const itemBg = sunlightMode
    ? 'bg-slate-50 border-slate-200 hover:border-amber-500 text-slate-900'
    : 'bg-slate-950/60 border-slate-800 hover:border-amber-400 text-slate-100';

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
            ) : (
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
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
                Nenhuma pendência de foto, ligação, numeração duplicada ou sincronização encontrada neste serviço.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300 font-semibold">
                {report.totalIssues} pendência(s) encontrada(s) em {report.categories.length}{' '}
                categoria(s). Toque em qualquer item para ir direto ao ponto/aba e corrigir.
              </div>

              <div className="space-y-3">
                {report.categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="rounded-xl border border-slate-700/70 bg-slate-950/30 overflow-hidden"
                  >
                    <div className="px-3 py-2 border-b border-slate-700/60 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-black text-[11px]">
                        {getCategoryIcon(cat.id)}
                        <span>{cat.title}</span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-black">
                        {cat.items.length}
                      </span>
                    </div>
                    <div className="p-2 space-y-1.5 max-h-48 overflow-y-auto havoc-scroll">
                      {cat.items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onNavigateIssue(item)}
                          className={`w-full text-left rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 transition ${itemBg}`}
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-[11px] truncate font-mono">
                              {item.label}
                            </div>
                            <div className="text-[10px] opacity-75 truncate">
                              {item.detail}
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 opacity-60 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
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
              {mode === 'PRE_CLOSE' && (
                <button
                  type="button"
                  onClick={onProceedAnyway}
                  className="flex-1 px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-black"
                >
                  Concluir mesmo assim
                </button>
              )}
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
