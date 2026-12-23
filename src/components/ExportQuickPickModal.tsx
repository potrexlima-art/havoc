import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import {
  getDigitShortcutNumber,
  matchesShortcutKey,
} from '../hooks/useKeyboardShortcuts';

export interface QuickPickOption {
  id: string;
  label: string;
  description?: string;
  badge?: string;
  shortcutKey?: string;
  disabled?: boolean;
  onSelect: () => void | Promise<void>;
}

export interface ExportQuickPickModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  shortcutHint?: string;
  options: QuickPickOption[];
  sunlightMode?: boolean;
  busyLabel?: string;
  driveAutoSend?: boolean;
  onToggleDriveAutoSend?: (next: boolean) => void;
  onClose: () => void;
}

export const ExportQuickPickModal: React.FC<ExportQuickPickModalProps> = ({
  isOpen,
  title,
  subtitle,
  shortcutHint,
  options,
  sunlightMode = false,
  busyLabel = '',
  driveAutoSend,
  onToggleDriveAutoSend,
  onClose,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const isBusy = Boolean(busyLabel);

  useEffect(() => {
    if (!isOpen) return;
    const firstEnabled = options.findIndex((o) => !o.disabled);
    setActiveIndex(firstEnabled >= 0 ? firstEnabled : 0);
  }, [isOpen, title, options.length]);

  useEffect(() => {
    if (!isOpen) return;

    const triggerOption = (opt: QuickPickOption | undefined) => {
      if (!opt || opt.disabled || isBusy) return;
      void opt.onSelect();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') {
        e.stopImmediatePropagation();
      }

      if (
        matchesShortcutKey(e, { keys: ['escape'], codes: ['Escape'] }) ||
        (!e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          matchesShortcutKey(e, { keys: ['x'], codes: ['KeyX'] }))
      ) {
        if (!isBusy) onClose();
        return;
      }

      if (isBusy || options.length === 0) return;

      if (matchesShortcutKey(e, { keys: ['arrowdown'], codes: ['ArrowDown'] })) {
        setActiveIndex((prev) => (prev + 1) % options.length);
        return;
      }

      if (matchesShortcutKey(e, { keys: ['arrowup'], codes: ['ArrowUp'] })) {
        setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
        return;
      }

      if (matchesShortcutKey(e, { keys: ['enter'], codes: ['Enter', 'NumpadEnter'] })) {
        triggerOption(options[activeIndex]);
        return;
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const keyNum = getDigitShortcutNumber(e);
        if (keyNum && keyNum !== '0') {
          const byShortcut = options.find((opt) => opt.shortcutKey === keyNum);
          const byIndex = options[Number(keyNum) - 1];
          triggerOption(byShortcut ?? byIndex);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isOpen, options, activeIndex, isBusy, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const panelClass = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-700 text-slate-100';

  const itemInactiveClass = sunlightMode
    ? 'border-slate-200 bg-slate-50 hover:border-amber-500'
    : 'border-slate-800 bg-slate-950/70 hover:border-amber-500/70';

  const itemActiveClass = sunlightMode
    ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-400'
    : 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-500/50';

  return createPortal(
    <div
      data-havoc-modal="true"
      className="havoc-modal-backdrop"
      style={{ paddingTop: '6vh', paddingBottom: '6vh' }}
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[86vh] ${panelClass}`}
      >
        <div className="shrink-0 px-4 py-3 border-b border-slate-700/60 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-black text-amber-400 truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[11px] opacity-75 mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Fechar menu rápido"
            className="p-1.5 rounded-lg border border-slate-700 hover:border-amber-500 disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {busyLabel && (
          <div className="shrink-0 px-4 py-2 bg-amber-500/15 border-b border-amber-500/40 text-amber-300 text-xs font-bold flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span className="truncate">{busyLabel}</span>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto havoc-scroll p-2.5 space-y-1.5">
          {options.map((opt, idx) => {
            const keycap = opt.shortcutKey ?? (idx < 9 ? String(idx + 1) : '');
            const isHighlighted = idx === activeIndex;
            const disabled = Boolean(opt.disabled || isBusy);

            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  if (!disabled) {
                    setActiveIndex(idx);
                    void opt.onSelect();
                  }
                }}
                className={`w-full text-left rounded-xl border px-3 py-2.5 flex items-center gap-3 transition ${
                  isHighlighted && !opt.disabled ? itemActiveClass : itemInactiveClass
                } ${disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                {keycap && (
                  <kbd className="w-6 h-6 rounded-md bg-amber-500 text-slate-950 font-mono text-xs font-black flex items-center justify-center shrink-0 shadow-sm">
                    {keycap}
                  </kbd>
                )}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-[13px] font-bold truncate">
                      {opt.label}
                    </span>
                    {opt.badge && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border border-slate-600/80 opacity-85 shrink-0">
                        {opt.badge}
                      </span>
                    )}
                  </div>
                  {opt.description && (
                    <div className="text-[11px] opacity-70 truncate mt-0.5">
                      {opt.description}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="shrink-0 px-4 py-2 border-t border-slate-700/60 text-[10px] opacity-75 flex flex-wrap items-center justify-between gap-2">
          <span>
            {shortcutHint || '1–9: dispara • ↑/↓ + Enter: seleciona • Esc / X: fecha'}
          </span>
          {onToggleDriveAutoSend && (
            <label className="flex items-center gap-1.5 font-bold text-sky-400 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(driveAutoSend)}
                onChange={(e) => onToggleDriveAutoSend(e.target.checked)}
                className="w-3.5 h-3.5 accent-sky-400"
              />
              Enviar também para o Drive
            </label>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
