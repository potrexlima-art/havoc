import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { installGlobalNativeDownloadInterceptor } from './utils/nativeExport';
import './index.css';

try {
  installGlobalNativeDownloadInterceptor();
} catch (err) {
  console.warn('[Havoc] Falha ao registrar interceptador de download:', err);
}

try {
  registerSW({ immediate: true });
} catch (err) {
  console.warn('[Havoc] Falha ao registrar Service Worker:', err);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary title="Erro Crítico no Havoc">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
