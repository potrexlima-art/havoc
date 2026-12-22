import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, X } from 'lucide-react';
import {
  isHelpQuestionKey,
  matchesShortcutKey,
} from '../hooks/useKeyboardShortcuts';

interface ShortcutsHelpModalProps {
  isOpen: boolean;
  sunlightMode?: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ keys: string; description: string }>;
}> = [
  {
    title: 'Exportação Rápida (Global)',
    items: [
      {
        keys: 'Ctrl + Shift + P',
        description: 'Abre o menu de escolha rápida de PDFs (1–9)',
      },
      {
        keys: 'Ctrl + Shift + Z',
        description: 'Abre o menu de escolha rápida de Fotos .ZIP (1–5)',
      },
      {
        keys: 'Ctrl + Shift + D',
        description: 'Exportar CAD .DXF do serviço ativo',
      },
      {
        keys: 'Ctrl + Shift + K',
        description: 'Exportar .KMZ com fotos',
      },
      {
        keys: 'Ctrl + Shift + S',
        description: 'Exportar pacote completo .havoc',
      },
    ],
  },
  {
    title: 'Abas & Ajuda (Alternativas para Android)',
    items: [
      { keys: 'Alt + 1 / 2 / 3', description: 'Alternar entre Mapa, Pontos e Croqui' },
      { keys: 'Alt + 4 / 5 / 6', description: 'Alternar entre IA Voz, Ângulos e Campo' },
      {
        keys: '?  /  F1  /  H',
        description: 'Abre ou fecha este guia rápido de atalhos',
      },
    ],
  },
  {
    title: 'Navegação nos Menus Rápidos',
    items: [
      { keys: '1 – 9', description: 'Dispara imediatamente a opção numerada' },
      { keys: '↑ / ↓  +  Enter', description: 'Move o destaque e confirma a opção' },
      { keys: 'Esc  /  X', description: 'Fecha o menu sem executar nenhuma ação' },
    ],
  },
  {
    title: 'Croqui — Ferramentas, Zoom & Tela Cheia',
    items: [
      { keys: 'V', description: 'Selecionar / Mover' },
      { keys: 'D  /  P', description: 'Caneta livre (D) / Polilinha (P)' },
      { keys: 'L  /  T  /  B', description: 'Ligar Vão (L) / Texto (T) / Blocos Técnicos (B)' },
      { keys: '+  /  -', description: 'Aumentar / diminuir zoom' },
      { keys: 'F  /  0', description: 'Enquadrar obra inteira na tela' },
      { keys: 'M  (alt. F11)', description: 'Expandir / restaurar tela cheia no tablet' },
      { keys: 'Enter', description: 'Confirmar / Concluir desenho ou traçado ativo' },
      { keys: 'Esc  /  X', description: 'Cancelar ferramenta, desmarcar ou sair da tela cheia' },
    ],
  },
  {
    title: 'Croqui — Rotação & Edição',
    items: [
      { keys: 'Q  /  E', description: 'Rotacionar rótulo ou bloco selecionado (±15°)' },
      { keys: 'R', description: 'Resetar rótulo ou rotação selecionada' },
      { keys: 'Ctrl + Z  /  Ctrl + Y', description: 'Desfazer / Refazer ação no Croqui' },
      { keys: 'Espaço + Arrastar', description: 'Mover visualização (pan)' },
      { keys: 'Delete / Backspace', description: 'Remover bloco CEMIG selecionado' },
    ],
  },
];

export const ShortcutsHelpModal: React.FC<ShortcutsHelpModalProps> = ({
  isOpen,
  sunlightMode = false,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') {
        e.stopImmediatePropagation();
      }
      if (
        matchesShortcutKey(e, { keys: ['escape', 'f1'], codes: ['Escape', 'F1'] }) ||
        isHelpQuestionKey(e) ||
        (!e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          matchesShortcutKey(e, { keys: ['x', 'h'], codes: ['KeyX', 'KeyH'] }))
      ) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const panelClass = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-700 text-slate-100';

  return createPortal(
    <div
      data-havoc-modal="true"
      className="havoc-modal-backdrop"
      style={{ paddingTop: '6vh', paddingBottom: '6vh' }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Guia Rápido de Atalhos"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden flex flex-col max-h-[86vh] ${panelClass}`}
      >
        <div className="shrink-0 px-4 py-3 border-b border-slate-700/60 flex items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-black text-amber-400 flex items-center gap-2">
            <Keyboard className="w-4 h-4" />
            Guia Rápido de Atalhos
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar guia de atalhos"
            className="p-1.5 rounded-lg border border-slate-700 hover:border-amber-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto havoc-scroll p-4 space-y-4 text-xs">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1.5">
              <h3 className="text-[11px] font-black uppercase tracking-wider text-sky-400">
                {group.title}
              </h3>
              <div className="space-y-1">
                {group.items.map((item) => (
                  <div
                    key={item.keys}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-700/60 px-3 py-2"
                  >
                    <kbd className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-[10px] font-bold text-amber-300 shrink-0">
                      {item.keys}
                    </kbd>
                    <span className="text-[11px] opacity-85 text-right">
                      {item.description}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
};
