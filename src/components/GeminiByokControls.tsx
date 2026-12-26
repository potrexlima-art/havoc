import React, { useId, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  GEMINI_ASSISTANT_MODELS,
  testGeminiConnection,
  type GeminiApiMode,
  type GeminiByokConfig,
  type GeminiConnectionTestResult,
} from '../lib/geminiAssistant';

interface GeminiByokControlsProps {
  apiKey: string;
  model: string;
  mode: GeminiApiMode;
  sunlightMode: boolean;
  onChangeConfig: (next: GeminiByokConfig) => void;
  onSaveConfig: (next: GeminiByokConfig) => void;
  onClearConfig: () => void;
  onTestResult?: (result: GeminiConnectionTestResult | null) => void;
  compact?: boolean;
}

export const GeminiByokControls: React.FC<GeminiByokControlsProps> = ({
  apiKey,
  model,
  mode,
  sunlightMode,
  onChangeConfig,
  onSaveConfig,
  onClearConfig,
  onTestResult,
  compact = false,
}) => {
  const datalistId = useId();
  const [showKey, setShowKey] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] =
    useState<GeminiConnectionTestResult | null>(null);
  const [notice, setNotice] = useState('');

  const inputBg = sunlightMode
    ? 'bg-slate-50 border-slate-300 text-slate-900'
    : 'bg-slate-950/70 border-slate-700 text-slate-100';

  const notify = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3000);
  };

  const handleSave = () => {
    const next: GeminiByokConfig = {
      apiKey: apiKey.trim(),
      model: model.trim() || 'gemini-2.5-flash',
      mode,
    };
    onSaveConfig(next);
    notify(
      next.apiKey
        ? 'Configuração salva localmente neste dispositivo.'
        : 'Chave removida deste dispositivo.',
    );
  };

  const handleClear = () => {
    setTestResult(null);
    onTestResult?.(null);
    onClearConfig();
    notify('Chave removida deste dispositivo.');
  };

  const handleTestConnection = async () => {
    const cleanKey = apiKey.trim();
    if (!cleanKey || testBusy) return;
    const cleanModel = model.trim() || 'gemini-2.5-flash';
    setTestBusy(true);
    setTestResult(null);
    onTestResult?.(null);
    try {
      const res = await testGeminiConnection(cleanKey, cleanModel, mode);
      setTestResult(res);
      onTestResult?.(res);
    } finally {
      setTestBusy(false);
    }
  };

  return (
    <div className={compact ? 'space-y-2 text-xs' : 'space-y-2.5 text-xs'}>
      {/* API Key input */}
      <div className="relative flex items-center">
        <input
          type={showKey ? 'text' : 'password'}
          value={apiKey}
          onChange={(e) => {
            const nextKey = e.target.value;
            onChangeConfig({ apiKey: nextKey, model, mode });
            if (testResult) {
              setTestResult(null);
              onTestResult?.(null);
            }
          }}
          placeholder="Cole sua chave Gemini API (AIza...) ou Vertex AI Express (AQ...)"
          className={`w-full rounded-xl border px-3 py-2 pr-9 font-mono text-xs ${inputBg}`}
          autoComplete="off"
          spellCheck={false}
        />
        <button
          type="button"
          onClick={() => setShowKey((v) => !v)}
          className="absolute right-2 p-1 opacity-70 hover:opacity-100"
          aria-label={showKey ? 'Ocultar chave' : 'Mostrar chave'}
        >
          {showKey ? (
            <EyeOff className="w-3.5 h-3.5" />
          ) : (
            <Eye className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* Mode selector + editable model */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="space-y-1 block">
          <span className="text-[10px] font-bold uppercase tracking-wide opacity-75">
            Modo / Endpoint
          </span>
          <select
            value={mode}
            onChange={(e) => {
              onChangeConfig({
                apiKey,
                model,
                mode: e.target.value as GeminiApiMode,
              });
              if (testResult) {
                setTestResult(null);
                onTestResult?.(null);
              }
            }}
            className={`w-full rounded-xl border px-2.5 py-2 text-xs font-semibold ${inputBg}`}
            aria-label="Modo da API Gemini ou Vertex AI Express"
          >
            <option value="AUTO">Automático (detecta AIza / AQ.)</option>
            <option value="GEMINI_API">Gemini API (AI Studio)</option>
            <option value="VERTEX_EXPRESS">Vertex AI Express</option>
          </select>
        </label>

        <label className="space-y-1 block">
          <span className="text-[10px] font-bold uppercase tracking-wide opacity-75">
            Modelo (editável)
          </span>
          <input
            type="text"
            list={datalistId}
            value={model}
            onChange={(e) => {
              onChangeConfig({ apiKey, model: e.target.value, mode });
              if (testResult) {
                setTestResult(null);
                onTestResult?.(null);
              }
            }}
            placeholder="ex.: gemini-2.5-flash ou gemini-3.5-flash"
            className={`w-full rounded-xl border px-2.5 py-2 text-xs font-mono ${inputBg}`}
            aria-label="Identificador do modelo Gemini"
            autoComplete="off"
            spellCheck={false}
          />
          <datalist id={datalistId}>
            {GEMINI_ASSISTANT_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </datalist>
        </label>
      </div>

      {/* Action buttons */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={testBusy || !apiKey.trim()}
          onClick={() => void handleTestConnection()}
          className="px-3 py-1.5 rounded-lg border border-purple-400/60 bg-purple-500/20 text-purple-200 font-bold text-[11px] flex items-center gap-1.5 disabled:opacity-40"
        >
          {testBusy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          Testar conexão
        </button>

        <button
          type="button"
          onClick={handleSave}
          className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-black text-[11px] flex items-center gap-1"
        >
          <Save className="w-3.5 h-3.5" />
          Salvar
        </button>

        <button
          type="button"
          disabled={!apiKey.trim()}
          onClick={handleClear}
          className="px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-300 font-bold text-[11px] flex items-center gap-1 disabled:opacity-40"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Limpar chave
        </button>

        {notice && (
          <span className="text-[11px] text-emerald-400 font-bold">{notice}</span>
        )}
      </div>

      {/* Connection result banner */}
      {testResult && (
        <div
          className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold flex items-center gap-1.5 ${
            testResult.ok
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
              : testResult.errorCode === 'COTA_ATINGIDA' ||
                  testResult.errorCode === 'SEM_INTERNET'
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                : 'border-rose-500/50 bg-rose-500/15 text-rose-300'
          }`}
          role="status"
        >
          {testResult.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span className="break-words">{testResult.message}</span>
        </div>
      )}
    </div>
  );
};
