import React, { useCallback, useEffect, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  LICENSE_CHANGED_EVENT,
  activateDeviceLicense,
  checkCurrentDeviceLicense,
  copyTextToClipboard,
  type DeviceIdentity,
  type LicenseValidationResult,
} from '../utils/license';

interface ActivationGateProps {
  children: React.ReactNode;
}

export const ActivationGate: React.FC<ActivationGateProps> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [validation, setValidation] = useState<LicenseValidationResult | null>(null);

  const [inputKey, setInputKey] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  const refreshLicenseState = useCallback(async () => {
    try {
      const res = await checkCurrentDeviceLicense();
      setIdentity(res.identity);
      setValidation(res.validation);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshLicenseState();

    const handleLicenseChanged = () => {
      setBannerDismissed(false);
      void refreshLicenseState();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshLicenseState();
      }
    };

    window.addEventListener(LICENSE_CHANGED_EVENT, handleLicenseChanged);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          void refreshLicenseState();
        }
      }).then((handle) => {
        appStateHandle = handle;
      });
    }

    const intervalId = window.setInterval(() => {
      void refreshLicenseState();
    }, 60_000);

    return () => {
      window.removeEventListener(LICENSE_CHANGED_EVENT, handleLicenseChanged);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(intervalId);
      if (appStateHandle) {
        void appStateHandle.remove();
      }
    };
  }, [refreshLicenseState]);

  const handleCopyDeviceId = async () => {
    if (!identity?.deviceId) return;
    const ok = await copyTextToClipboard(identity.deviceId);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2400);
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputKey.trim()) {
      setSubmitError('Cole a chave de ativação recebida do administrador.');
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await activateDeviceLicense(inputKey);
      setIdentity(res.identity);
      setValidation(res.validation);
      if (!res.validation.valid) {
        setSubmitError(res.validation.message);
      } else {
        setInputKey('');
        setSubmitError('');
        setBannerDismissed(false);
      }
    } catch {
      setSubmitError('Não foi possível validar a chave neste aparelho.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen w-full bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-6 select-none">
        <div className="w-12 h-12 rounded-2xl bg-amber-500 text-slate-950 font-black flex items-center justify-center text-xl shadow-lg mb-4">
          H
        </div>
        <div className="flex items-center gap-2 text-sm font-bold text-slate-300">
          <ShieldCheck className="w-4 h-4 text-amber-400 animate-pulse" />
          <span>Verificando licença do dispositivo...</span>
        </div>
      </div>
    );
  }

  if (!validation?.valid) {
    const storedWarning =
      validation &&
      validation.reason !== 'MISSING' &&
      !submitError
        ? validation.message
        : '';
    const activeError = submitError || storedWarning;

    return (
      <div className="min-h-screen w-full bg-slate-950 text-slate-100 overflow-y-auto havoc-scroll flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/95 shadow-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-500 text-slate-950 font-black flex items-center justify-center text-lg shadow shrink-0">
              H
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-black tracking-tight text-white flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Havoc — Ativação do Aplicativo</span>
              </h1>
              <p className="text-xs text-slate-400">
                Licenciamento Offline por Dispositivo
              </p>
            </div>
          </div>

          {activeError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/50 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="font-semibold leading-relaxed">{activeError}</span>
            </div>
          )}

          <div className="rounded-xl border border-amber-500/35 bg-slate-950/90 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5" />
                Device ID deste Aparelho
              </span>
              {identity?.model && (
                <span className="text-[10px] text-slate-400 truncate max-w-[160px]">
                  {identity.model}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <code className="flex-1 rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 font-mono text-xs sm:text-sm font-bold text-amber-300 select-all break-all">
                {identity?.deviceId ?? '---'}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyDeviceId()}
                className="shrink-0 px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs flex items-center gap-1.5 transition"
              >
                {copiedId ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copiado!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar ID</span>
                  </>
                )}
              </button>
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              Copie o código acima e envie ao administrador para receber sua chave de ativação exclusiva para este aparelho.
            </p>
          </div>

          <form onSubmit={(e) => void handleActivate(e)} className="space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="havoc-license-key-input"
                className="text-xs font-bold text-slate-200 flex items-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                Chave de Ativação
              </label>
              <textarea
                id="havoc-license-key-input"
                rows={3}
                value={inputKey}
                onChange={(e) => {
                  setInputKey(e.target.value);
                  if (submitError) setSubmitError('');
                }}
                placeholder="HVC1-XXXXXXXXXXXXXXXX-XXXXXXXX-XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
                spellCheck={false}
                autoCapitalize="characters"
                autoCorrect="off"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500 resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-lg transition"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{submitting ? 'Validando...' : 'Ativar Aplicativo'}</span>
            </button>
          </form>

          <div className="pt-1 border-t border-slate-800 text-[10px] text-slate-500 text-center">
            Validação 100% offline • Vínculo criptográfico HMAC-SHA256
          </div>
        </div>
      </div>
    );
  }

  const showExpiringBanner = validation.expiringSoon && !bannerDismissed;

  return (
    <>
      {showExpiringBanner && (
        <div className="fixed top-0 left-0 right-0 z-[99990] bg-amber-500 text-slate-950 px-3 py-1.5 text-[11px] font-bold flex items-center justify-between gap-2 shadow">
          <div className="flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {validation.daysRemaining === 0
                ? `Sua licença do Havoc vence hoje (${validation.expiresAtFormatted}).`
                : `Sua licença do Havoc vence em ${validation.daysRemaining} dia(s) (${validation.expiresAtFormatted}).`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dispensar aviso de vencimento"
            className="p-0.5 rounded hover:bg-slate-950/15 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {children}
    </>
  );
};
