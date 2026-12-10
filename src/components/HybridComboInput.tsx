import React, { useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';

export interface HybridComboOption {
  value: string;
  label: string;
  description?: string;
}

interface HybridComboInputProps {
  value: string;
  onChange: (value: string) => void;
  options: Array<string | HybridComboOption>;
  placeholder?: string;
  label?: string;
  className?: string;
  inputClassName?: string;
  maxSuggestions?: number;
  allowCustom?: boolean;
}

/**
 * Tablet-safe controlled input + clickable suggestion list replacing native <select>.
 * Separa `searchQuery` do valor selecionado (`value`), zerando o filtro ao abrir
 * o dropdown para exibir imediatamente TODAS as opções padrão CEMIG.
 */
export const HybridComboInput: React.FC<HybridComboInputProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Digite ou escolha...',
  label,
  className = '',
  inputClassName = '',
  maxSuggestions = 30,
  allowCustom = true,
}) => {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const normalized = useMemo<HybridComboOption[]>(
    () =>
      options.map((opt) =>
        typeof opt === 'string' ? { value: opt, label: opt } : opt,
      ),
    [options],
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return normalized.slice(0, maxSuggestions);
    const exact = normalized.filter(
      (o) =>
        o.value.toLowerCase().includes(q) ||
        o.label.toLowerCase().includes(q) ||
        (o.description && o.description.toLowerCase().includes(q)),
    );
    return (exact.length > 0 ? exact : normalized).slice(0, maxSuggestions);
  }, [normalized, searchQuery, maxSuggestions]);

  const openFullList = () => {
    setSearchQuery('');
    setOpen(true);
  };

  return (
    <div className={`relative ${className}`}>
      {label && (
        <div className="text-[10px] font-bold uppercase text-slate-300 mb-1 block">
          {label}
        </div>
      )}
      <div className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
        <input
          type="text"
          value={value}
          placeholder={placeholder}
          onFocus={openFullList}
          onClick={openFullList}
          onBlur={() => {
            setTimeout(() => {
              setOpen(false);
              setSearchQuery('');
            }, 180);
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            onChange(nextVal);
            setSearchQuery(nextVal);
            if (!open) setOpen(true);
          }}
          className={`w-full pl-8 ${value.trim() ? 'pr-20' : 'pr-8'} py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 focus:border-amber-400 focus:outline-none ${inputClassName}`}
        />
        {value.trim() && (
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => {
              e.preventDefault();
              onChange('');
              setSearchQuery('');
              setOpen(true);
            }}
            className="absolute right-8 px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-bold text-slate-300 hover:text-amber-300"
            title="Limpar campo e mostrar todas as opções"
          >
            Limpar
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={(e) => {
            e.preventDefault();
            setOpen((prev) => {
              const next = !prev;
              if (next) setSearchQuery('');
              return next;
            });
          }}
          className="absolute right-1.5 p-1 text-slate-400 hover:text-amber-300"
          title="Mostrar todas as sugestões"
        >
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open && filtered.length > 0 && (
        <div className="absolute left-0 right-0 mt-1 max-h-[220px] overflow-y-auto havoc-scroll rounded-xl bg-slate-950 border border-amber-500/60 shadow-2xl z-50 divide-y divide-slate-800/80">
          {filtered.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(opt.value);
                setSearchQuery('');
                setOpen(false);
              }}
              className={`w-full px-3 py-2 text-left text-xs hover:bg-amber-500/15 flex flex-col ${
                value === opt.value
                  ? 'bg-amber-500/20 text-amber-300 font-bold'
                  : 'text-slate-100'
              }`}
            >
              <span>{opt.label}</span>
              {opt.description && (
                <span className="text-[10px] text-slate-400 truncate">
                  {opt.description}
                </span>
              )}
            </button>
          ))}
          {allowCustom &&
            value.trim() &&
            !normalized.some(
              (o) => o.value.toLowerCase() === value.trim().toLowerCase(),
            ) && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onChange(value.trim());
                  setSearchQuery('');
                  setOpen(false);
                }}
                className="w-full px-3 py-2 text-left text-[11px] font-bold text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20"
              >
                Usar valor digitado: &ldquo;{value.trim()}&rdquo;
              </button>
            )}
        </div>
      )}
    </div>
  );
};
