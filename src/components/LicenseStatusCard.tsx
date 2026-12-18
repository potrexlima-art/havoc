import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  LICENSE_CHANGED_EVENT,
  activateDeviceLicense,
  checkCurrentDeviceLicense,
  clearStoredLicenseKey,
  copyTextToClipboard,
  type DeviceIdentity,
  type LicenseValidationResult,
} from '../utils/license';

interface LicenseStatusCardProps {
  cardBg: string;
}

export const LicenseStatusCard: React.FC<LicenseStatusCardProps> = ({ cardBg }) => {
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [validation, setValidation] = useState<LicenseValidationResult | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [showRenew, setShowRenew] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const loadStatus = useCallback(async () => {
    const res = await checkCurrentDeviceLicense();
    setIdentity(res.identity);
    setValidation(res.validation);
  }, []);

  useEffect(() => {
    void loadStatus();
    const onChanged = () => {
      void loadStatus();
    };
    window.addEventListener(LICENSE_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener(LICENSE_CHANGED_EVENT, onChanged);
    };
  }, [loadStatus]);

  const handleCopyId = async () => {
    if (!identity?.deviceId) return;
    const ok = await copyTextToClipboard(identity.deviceId);
    if (ok) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2200);
    }
  };

  const handleRenewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKey.trim()) {
      setFeedback({ ok: false, text: 'Informe a nova chave de ativação.' });
      return;
    }
    const res = await activateDeviceLicense(newKey);
    if (res.validation.valid) {
      setNewKey('');
      setShowRenew(false);
      setFeedback({ ok: true, text: 'Licença atualizada com sucesso!' });
      window.setTimeout(() => setFeedback(null), 3000);
    } else {
      setFeedback({ ok: false, text: res.validation.message });
    }
  };

  const handleClearLicense = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 4000);
      return;
    }
    await clearStoredLicenseKey();
  };

  const statusBadge = validation?.isLifetime ? (
    <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 border border-emerald-500/40">
      Acesso Vitalício
    </span>
  ) : validation?.valid ? (
    <span
      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
        validation.expiringSoon
          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
      }`}
    >
      Ativa até {validation.expiresAtFormatted} (
      {validation.daysRemaining === 0
        ? 'vence hoje'
        : `${validation.daysRemaining}d`}
      )
    </span>
  ) : (
    <span className="rounded-full bg-rose-500/20 px-2.5 py-0.5 text-[10px] font-bold text-rose-300 border border-rose-500/40">
      Inativa / Expirada
    </span>
  );

  return (
    <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-black text-amber-400 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4" />
          Licença do Dispositivo (Offline)
        </h3>
        {statusBadge}
      </div>

      <div className="flex items-center gap-2">
        <code className="flex-1 rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 font-mono text-[11px] font-bold text-amber-300 select-all break-all">
          {identity?.deviceId ?? 'Carregando...'}
        </code>
        <button
          type="button"
          onClick={() => void handleCopyId()}
          className="px-2.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-300 font-bold text-[11px] flex items-center gap-1 shrink-0"
        >
          {copiedId ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>Copiado</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copiar ID</span>
            </>
          )}
        </button>
      </div>

      {validation?.expiringSoon && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>{validation.message}</span>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
            feedback.ok
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => {
            setShowRenew((v) => !v);
            setFeedback(null);
          }}
          className="px-2.5 py-1.5 rounded-lg border border-slate-700 text-[11px] font-bold flex items-center gap-1 hover:border-amber-500/50"
        >
          <RefreshCw className="w-3 h-3" />
          <span>{showRenew ? 'Cancelar' : 'Atualizar / Renovar Chave'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleClearLicense()}
          className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 ${
            confirmClear
              ? 'border-rose-500 bg-rose-500/20 text-rose-300'
              : 'border-slate-700 text-slate-400 hover:text-rose-300'
          }`}
        >
          <Trash2 className="w-3 h-3" />
          <span>
            {confirmClear
              ? 'Confirmar Desativação'
              : 'Desativar Licença neste Aparelho'}
          </span>
        </button>
      </div>

      {showRenew && (
        <form onSubmit={(e) => void handleRenewSubmit(e)} className="space-y-2 pt-1">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300">
            <KeyRound className="w-3.5 h-3.5 text-amber-400" />
            <span>Nova Chave de Ativação</span>
          </div>
          <textarea
            rows={2}
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder="HVC1-..."
            spellCheck={false}
            autoCapitalize="characters"
            className="w-full rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 font-mono text-[11px] resize-none"
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-black text-[11px]"
          >
            Validar e Salvar Nova Chave
          </button>
        </form>
      )}
    </div>
  );
};
