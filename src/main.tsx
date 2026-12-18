import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { ActivationGate } from './components/ActivationGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

function escapeBannerText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showGlobalErrorBanner(message: string, sourceLoc: string): void {
  if (typeof document === 'undefined' || !document.body) return;
  const trimmedMsg = (message || 'Erro JavaScript não tratado').trim();
  if (
    trimmedMsg.includes('ResizeObserver loop limit exceeded') ||
    trimmedMsg.includes('ResizeObserver loop completed with undelivered notifications')
  ) {
    return;
  }

  let banner = document.getElementById('havoc-global-error-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'havoc-global-error-banner';
    banner.setAttribute('role', 'alert');
    banner.style.cssText = [
      'position:fixed',
      'top:8px',
      'left:8px',
      'right:8px',
      'z-index:999999',
      'background:#450a0a',
      'color:#fef2f2',
      'border:2px solid #ef4444',
      'border-radius:12px',
      'padding:10px 12px',
      'font-family:system-ui,-apple-system,sans-serif',
      'font-size:12px',
      'box-shadow:0 12px 30px rgba(0,0,0,0.65)',
      'max-height:42vh',
      'overflow:auto',
    ].join(';');
    document.body.appendChild(banner);
  }

  const fullText = sourceLoc ? `${trimmedMsg}\nOrigem: ${sourceLoc}` : trimmedMsg;
  banner.innerHTML = `
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
      <div style="flex:1;min-width:0;">
        <div style="font-weight:800;color:#fca5a5;margin-bottom:4px;">Erro detectado no Havoc</div>
        <div style="white-space:pre-wrap;word-break:break-word;font-family:monospace;font-size:11px;">${escapeBannerText(trimmedMsg)}</div>
        ${sourceLoc ? `<div style="margin-top:4px;opacity:0.85;font-family:monospace;font-size:10px;word-break:break-all;">${escapeBannerText(sourceLoc)}</div>` : ''}
      </div>
      <div style="display:flex;gap:6px;flex-shrink:0;">
        <button id="havoc-err-copy-btn" type="button" style="background:#ef4444;color:#fff;border:none;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;">Copiar</button>
        <button id="havoc-err-close-btn" type="button" style="background:#7f1d1d;color:#fecaca;border:1px solid #f87171;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;">Fechar</button>
      </div>
    </div>
  `;

  const copyBtn = document.getElementById('havoc-err-copy-btn');
  if (copyBtn) {
    copyBtn.onclick = () => {
      try {
        void navigator.clipboard?.writeText(fullText);
        copyBtn.textContent = 'Copiado!';
      } catch {
        // ignore clipboard unavailability
      }
    };
  }
  const closeBtn = document.getElementById('havoc-err-close-btn');
  if (closeBtn) {
    closeBtn.onclick = () => {
      banner?.remove();
    };
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('error', (event: ErrorEvent) => {
    const errObj = event.error as Error | undefined;
    const msg = event.message || errObj?.message || 'Erro de execução inesperado';
    const stackLine =
      errObj?.stack
        ?.split('\n')
        .slice(1, 3)
        .map((s) => s.trim())
        .join(' | ') || '';
    const loc = event.filename
      ? `${event.filename}:${event.lineno || 0}:${event.colno || 0}${stackLine ? ` (${stackLine})` : ''}`
      : stackLine;
    showGlobalErrorBanner(msg, loc);
  });

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? reason.message || reason.name
        : typeof reason === 'string'
          ? reason
          : (() => {
              try {
                return JSON.stringify(reason);
              } catch {
                return String(reason || 'Promise rejeitada sem detalhes');
              }
            })();
    const loc =
      reason instanceof Error && reason.stack
        ? reason.stack
            .split('\n')
            .slice(1, 3)
            .map((s) => s.trim())
            .join(' | ')
        : 'Promise não tratada';
    showGlobalErrorBanner(msg, loc);
  });
}

try {
  registerSW({ immediate: true });
} catch (err) {
  console.warn('[Havoc] Falha ao registrar Service Worker:', err);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary title="Erro Crítico no Havoc">
      <ActivationGate>
        <App />
      </ActivationGate>
    </ErrorBoundary>
  </StrictMode>,
);
