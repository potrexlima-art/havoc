import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  ChatMessage,
  ClearanceRecord,
  FenceRecord,
  FieldPhoto,
  HighwayOccupationRecord,
  LiveTelemetry,
  NetworkSpan,
  PoleAiAnalysis,
  Project,
  PruningRecord,
  ServiceDropRecord,
  SurveyPoint,
  TransmissionCrossingRecord,
} from '../types/models';
import { analyzePolePhoto } from '../lib/cemigRag';
import type { PreClosureAuditReport } from '../lib/preClosureAudit';
import {
  GEMINI_ASSISTANT_MODELS,
  askFieldTechnicalAssistant,
  loadGeminiByokConfig,
  saveGeminiByokConfig,
  testGeminiConnection,
  type GeminiAssistantModel,
  type GeminiConnectionTestResult,
} from '../lib/geminiAssistant';
import { type ParsedVoiceCommand } from '../lib/voiceParser';
import { classifyAiIntent, type AiInteractionMode } from '../lib/aiIntentRouter';
import { startHybridSpeechRecognition } from '../lib/voiceRecognitionService';

interface AssistantPanelProps {
  project: Project;
  points: SurveyPoint[];
  spans?: NetworkSpan[];
  prunings?: PruningRecord[];
  serviceDrops?: ServiceDropRecord[];
  fences?: FenceRecord[];
  clearances?: ClearanceRecord[];
  highwayOccupations?: HighwayOccupationRecord[];
  transmissionCrossings?: TransmissionCrossingRecord[];
  photos?: FieldPhoto[];
  lastAuditReport?: PreClosureAuditReport | null;
  messages: ChatMessage[];
  telemetry: LiveTelemetry;
  settings: AppSettings;
  sunlightMode: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddChatMessage: (msg: ChatMessage) => Promise<void>;
  onClearChatMessages?: () => Promise<void>;
  onExecuteVoiceCommand: (cmd: ParsedVoiceCommand) => Promise<string>;
  onApplyVisionToPoint: (pointId: string, analysis: PoleAiAnalysis) => Promise<void>;
}

const SHORTCUT_CHIPS: Array<{
  label: string;
  prompt: string;
  forceServiceContext?: boolean;
}> = [
  {
    label: 'Afastamentos mínimos',
    prompt:
      'Quais são os afastamentos mínimos solo-condutor (ruas, garagens, rodovias, área rural, ferrovia) e condutor-edificação conforme as normas CEMIG?',
  },
  {
    label: 'Vão máximo / estrutura',
    prompt:
      'Qual o vão máximo recomendado e quando usar estruturas N/M/B/CE/TE/HT em redes urbanas e rurais?',
  },
  {
    label: 'Analisar alertas do serviço',
    prompt:
      'Analise os alertas e pendências atuais do serviço aberto (Auditor Pré-Fechamento) e liste o que devo corrigir primeiro em campo.',
    forceServiceContext: true,
  },
  {
    label: 'Dúvida de IP / braço',
    prompt:
      'Quais os cuidados de campo para troca de luminária/braço de Iluminação Pública (afastamento de BT/MT, aterramento de ferragens e convenção de cores)?',
  },
];

export const AssistantPanel: React.FC<AssistantPanelProps> = ({
  project,
  points,
  spans = [],
  prunings = [],
  serviceDrops = [],
  fences = [],
  clearances = [],
  highwayOccupations = [],
  transmissionCrossings = [],
  photos = [],
  lastAuditReport = null,
  messages,
  settings,
  sunlightMode,
  onUpdateSettings,
  onAddChatMessage,
  onClearChatMessages,
  onExecuteVoiceCommand,
  onApplyVisionToPoint,
}) => {
  const initialByok = useMemo(
    () => loadGeminiByokConfig(settings.geminiApiKey),
    [],
  );

  const [subTab, setSubTab] = useState<'CHAT' | 'VISION'>('CHAT');
  const [apiKeyDraft, setApiKeyDraft] = useState(initialByok.apiKey);
  const [activeModel, setActiveModel] = useState<GeminiAssistantModel>(
    initialByok.model,
  );
  const [showKey, setShowKey] = useState(false);
  const [showConfig, setShowConfig] = useState(!initialByok.apiKey.trim());
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] =
    useState<GeminiConnectionTestResult | null>(null);
  const [savedNotice, setSavedNotice] = useState('');

  const [includeServiceContext, setIncludeServiceContext] = useState(true);
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [voicePartial, setVoicePartial] = useState('');
  const [aiMode, setAiMode] = useState<AiInteractionMode>('CONSULT');
  const [busy, setBusy] = useState(false);
  const [lastErrorBanner, setLastErrorBanner] = useState('');
  const speechStopRef = useRef<(() => void) | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const [selectedPointId, setSelectedPointId] = useState<string>(
    points[0]?.id ?? '',
  );
  const [visionImage, setVisionImage] = useState<string>('');
  const [visionResult, setVisionResult] = useState<PoleAiAnalysis | null>(null);
  const [visionBusy, setVisionBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, busy]);

  useEffect(() => {
    const incoming = (settings.geminiApiKey ?? '').trim();
    if (incoming && !apiKeyDraft.trim()) {
      setApiKeyDraft(incoming);
    }
  }, [settings.geminiApiKey]);

  const effectiveKey = apiKeyDraft.trim() || (settings.geminiApiKey ?? '').trim();

  const handleSaveConfig = () => {
    const cleanKey = apiKeyDraft.trim();
    saveGeminiByokConfig({ apiKey: cleanKey, model: activeModel });
    onUpdateSettings({ geminiApiKey: cleanKey });
    setSavedNotice(
      cleanKey
        ? 'Chave e modelo salvos localmente neste dispositivo.'
        : 'Chave removida deste dispositivo.',
    );
    setTestResult(null);
    setTimeout(() => setSavedNotice(''), 3000);
    if (cleanKey) setShowConfig(false);
  };

  const handleTestConnection = async () => {
    const cleanKey = apiKeyDraft.trim();
    setTestBusy(true);
    setTestResult(null);
    try {
      saveGeminiByokConfig({ apiKey: cleanKey, model: activeModel });
      onUpdateSettings({ geminiApiKey: cleanKey });
      const res = await testGeminiConnection(cleanKey, activeModel);
      setTestResult(res);
    } finally {
      setTestBusy(false);
    }
  };

  const speak = (text: string) => {
    if (!settings.voiceTtsEnabled || typeof window === 'undefined') return;
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*_`#]/g, '');
    const utt = new SpeechSynthesisUtterance(clean.slice(0, 420));
    utt.lang = 'pt-BR';
    utt.rate = 1.05;
    window.speechSynthesis.speak(utt);
  };

  const handleSend = async (
    rawText?: string,
    opts?: { forceServiceContext?: boolean },
  ) => {
    const query = (rawText ?? input).trim();
    if (!query || busy) return;
    if (!rawText) setInput('');
    setLastErrorBanner('');
    setBusy(true);

    const userMsg: ChatMessage = {
      id: `msg-u-${Date.now()}`,
      projectId: project.id,
      role: 'user',
      content: query,
      createdAt: new Date().toISOString(),
    };
    await onAddChatMessage(userMsg);

    try {
      const routed = classifyAiIntent(query, aiMode);
      const parsed = routed.parsed;
      if (
        routed.intent === 'FIELD_COMMAND' &&
        parsed.matched &&
        parsed.action !== 'NONE'
      ) {
        const appliedCode = await onExecuteVoiceCommand(parsed);
        const reply = `📍 Lançamento executado no Mapa e no Croqui!\n\n**Resumo:** ${parsed.humanSummary}\n**Elemento:** ${appliedCode}`;
        await onAddChatMessage({
          id: `msg-a-${Date.now()}`,
          projectId: project.id,
          role: 'assistant',
          content: reply,
          createdPointCode: appliedCode,
          createdAt: new Date().toISOString(),
        });
        speak(`Lançamento concluído: ${parsed.humanSummary}`);
        return;
      }

      if (routed.intent === 'FIELD_COMMAND') {
        await onAddChatMessage({
          id: `msg-a-${Date.now()}`,
          projectId: project.id,
          role: 'assistant',
          content:
            'Modo "Lançar no Mapa": não identifiquei um comando de cadastro.\nExemplos: "Poste circular 11/300 existente com transformador de 75 kVA" ou "Entre o ponto 1 e o ponto 2 cerca de arame farpado com 5 fios".\nPara dúvidas técnicas, use [💬 Consultar].',
          createdAt: new Date().toISOString(),
        });
        return;
      }

      const ans = await askFieldTechnicalAssistant({
        question: query,
        history: messages,
        apiKey: effectiveKey,
        model: activeModel,
        includeServiceContext: Boolean(
          opts?.forceServiceContext || includeServiceContext,
        ),
        serviceContext: {
          project,
          points,
          spans,
          prunings,
          serviceDrops,
          fences,
          clearances,
          highwayOccupations,
          transmissionCrossings,
          photos,
          auditReport: lastAuditReport,
        },
      });

      if (!ans.ok && ans.errorMessage) {
        setLastErrorBanner(ans.errorMessage);
      }

      const headerTag = ans.usedGemini
        ? `✨ Gemini (${ans.model})`
        : ans.errorCode === 'SEM_CHAVE'
          ? '📘 Referência Offline (configure sua chave Gemini)'
          : ans.errorCode === 'SEM_INTERNET'
            ? '📴 Offline — Referência rápida das normas'
            : `⚠ Fallback Offline (${ans.errorMessage || 'erro na API'})`;

      await onAddChatMessage({
        id: `msg-a-${Date.now()}`,
        projectId: project.id,
        role: 'assistant',
        content: `${headerTag}\n\n${ans.text}`,
        createdAt: new Date().toISOString(),
      });
      speak(ans.text);
    } finally {
      setBusy(false);
    }
  };

  const handleClearChat = async () => {
    setLastErrorBanner('');
    if (onClearChatMessages) {
      await onClearChatMessages();
    }
  };

  const toggleSpeechRecognition = async () => {
    if (listening && speechStopRef.current) {
      speechStopRef.current();
      speechStopRef.current = null;
      setListening(false);
      setVoicePartial('');
      return;
    }

    setVoicePartial('');
    speechStopRef.current = await startHybridSpeechRecognition({
      onListeningChange: (active) => setListening(active),
      onPartial: (partial) => {
        setVoicePartial(partial);
        setInput(partial);
      },
      onFinal: (transcript) => {
        setVoicePartial('');
        setInput(transcript);
        void handleSend(transcript);
      },
      onError: (msg) => {
        setVoicePartial('');
        setListening(false);
        setInput(msg);
      },
    });
  };

  const handleVisionUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        setVisionImage(reader.result);
        setVisionBusy(true);
        try {
          const res = await analyzePolePhoto(reader.result, effectiveKey);
          setVisionResult(res);
        } finally {
          setVisionBusy(false);
        }
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-800 text-slate-100';
  const inputBg = sunlightMode
    ? 'bg-slate-50 border-slate-300 text-slate-900'
    : 'bg-slate-950/70 border-slate-700 text-slate-100';

  return (
    <div className="h-full flex flex-col overflow-hidden pb-16">
      {/* Header & Subtabs */}
      <div
        className={`border-b px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${cardBg}`}
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setSubTab('CHAT')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subTab === 'CHAT'
                ? 'bg-purple-600 text-white'
                : 'border border-slate-700 opacity-75'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Assistente Técnico
          </button>
          <button
            type="button"
            onClick={() => setSubTab('VISION')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subTab === 'VISION'
                ? 'bg-purple-600 text-white'
                : 'border border-slate-700 opacity-75'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            Visão IA
          </button>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setShowConfig((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 ${
              effectiveKey
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/60 bg-amber-500/15 text-amber-300'
            }`}
            title="Configurar Gemini API Key (armazenada apenas localmente)"
          >
            <KeyRound className="w-3.5 h-3.5" />
            {effectiveKey ? 'Chave OK' : 'Configurar IA'}
          </button>
          {subTab === 'CHAT' && onClearChatMessages && (
            <button
              type="button"
              onClick={() => void handleClearChat()}
              className="px-2 py-1 rounded-lg border border-slate-700 text-[11px] font-bold flex items-center gap-1 hover:border-rose-400"
              title="Iniciar nova conversa / limpar histórico local"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Nova conversa</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ voiceTtsEnabled: !settings.voiceTtsEnabled })
            }
            className="p-1.5 rounded-lg border border-slate-700"
            title="Ativar/desativar leitura por voz (TTS)"
          >
            {settings.voiceTtsEnabled ? (
              <Volume2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <VolumeX className="w-4 h-4 opacity-50" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible BYOK Gemini Configuration */}
      {showConfig && (
        <div
          className={`border-b px-3 py-3 space-y-2 text-xs ${
            sunlightMode
              ? 'bg-purple-50 border-purple-200 text-slate-900'
              : 'bg-slate-950/90 border-purple-500/40 text-slate-100'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-black text-purple-400 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4" />
              Configuração da Gemini API Key (BYOK)
            </div>
            <button
              type="button"
              onClick={() => setShowConfig(false)}
              className="p-1 rounded border border-slate-700 opacity-75 hover:opacity-100"
              aria-label="Fechar configuração de IA"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] opacity-80 leading-relaxed">
            A chave fica salva <b>apenas localmente</b> no dispositivo (<code>localStorage</code>) e nenhuma requisição é feita em segundo plano.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="relative flex items-center">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKeyDraft}
                onChange={(e) => setApiKeyDraft(e.target.value)}
                placeholder="Cole sua Gemini API Key (AIza... ou AQ...)"
                className={`w-full rounded-xl border px-3 py-2 pr-9 font-mono text-xs ${inputBg}`}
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
            <select
              value={activeModel}
              onChange={(e) =>
                setActiveModel(e.target.value as GeminiAssistantModel)
              }
              className={`rounded-xl border px-2.5 py-2 text-xs font-semibold ${inputBg}`}
              aria-label="Modelo Gemini"
            >
              {GEMINI_ASSISTANT_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSaveConfig}
              className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-black text-[11px]"
            >
              Salvar
            </button>
            <button
              type="button"
              disabled={testBusy || !apiKeyDraft.trim()}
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
            {savedNotice && (
              <span className="text-[11px] text-emerald-400 font-bold">
                {savedNotice}
              </span>
            )}
          </div>
          {testResult && (
            <div
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold flex items-center gap-1.5 ${
                testResult.ok
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-rose-500/50 bg-rose-500/15 text-rose-300'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}
        </div>
      )}

      {subTab === 'CHAT' ? (
        <>
          {/* Mode Selector + Context Toggle */}
          <div className="px-3 py-1.5 border-b border-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  ['CONSULT', '💬 Consultar'],
                  ['AUTO', '🤖 Auto'],
                  ['LAUNCH', '📍 Lançar no Mapa'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setAiMode(id)}
                  className={`px-2 py-1 rounded-lg font-bold border ${
                    aiMode === id
                      ? id === 'CONSULT'
                        ? 'bg-sky-500 text-slate-950 border-sky-400'
                        : id === 'LAUNCH'
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-purple-600 text-white border-purple-400'
                      : 'border-slate-700 opacity-75'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-1.5 cursor-pointer select-none font-semibold">
              <input
                type="checkbox"
                checked={includeServiceContext}
                onChange={(e) => setIncludeServiceContext(e.target.checked)}
                className="accent-emerald-400"
              />
              <FileText className="w-3.5 h-3.5 text-emerald-400" />
              <span>Usar dados do serviço aberto</span>
            </label>
          </div>

          {includeServiceContext && (
            <div className="px-3 py-1 border-b border-slate-800/50 bg-emerald-500/5 text-[10px] text-emerald-300 flex flex-wrap items-center gap-1.5">
              <span className="font-bold truncate max-w-[200px]">
                {project.name}
              </span>
              <span>•</span>
              <span>
                {points.length} pts, {spans.length} vãos, {serviceDrops.length}{' '}
                ramais, {prunings.length} podas
              </span>
              <span className="opacity-70">(apenas texto, sem fotos)</span>
            </div>
          )}

          {lastErrorBanner && (
            <div className="mx-3 mt-2 rounded-xl border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-200 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold">
                {lastErrorBanner.toLowerCase().includes('internet') ||
                lastErrorBanner.toLowerCase().includes('rede') ? (
                  <WifiOff className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                {lastErrorBanner}
              </span>
              <button
                type="button"
                onClick={() => setLastErrorBanner('')}
                className="p-0.5 opacity-80 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto havoc-scroll p-3 space-y-3">
            {messages.length === 0 && (
              <div className={`rounded-2xl border p-4 text-xs space-y-2 ${cardBg}`}>
                <div className="font-black text-purple-400 flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4" />
                  Assistente Técnico de Campo (Normas CEMIG)
                </div>
                <p className="opacity-85 leading-relaxed">
                  Consulte rapidamente <b>ND-2.1, ND-2.9, ND-2.10, ND-2.13, ND-3.1, ND-3.5, ND-4.15, ND-5.1, ND-5.2 e ND-5.3</b>, peça análise dos alertas do Auditor ou tire dúvidas de IP, vãos, afastamentos e PRORDR.
                </p>
                <p className="text-[11px] opacity-70">
                  Use os atalhos abaixo do campo de conversa ou toque em <b>Nova conversa</b> para reiniciar o histórico.
                </p>
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] space-y-2 border shadow-sm ${
                    m.role === 'user'
                      ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                      : cardBg
                  }`}
                >
                  <div className="whitespace-pre-wrap leading-relaxed break-words">
                    {m.content}
                  </div>
                  {m.createdPointCode && (
                    <div className="flex items-center gap-1 text-emerald-400 font-bold text-[11px]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Atualizado no mapa e croqui: {m.createdPointCode}
                    </div>
                  )}
                  {m.citations && m.citations.length > 0 && (
                    <div className="pt-2 border-t border-slate-700/60 space-y-1">
                      <div className="text-[10px] font-bold uppercase text-purple-400 flex items-center gap-1">
                        <BookOpen className="w-3 h-3" />
                        Fontes Normativas
                      </div>
                      {m.citations.slice(0, 2).map((c, idx) => (
                        <div
                          key={idx}
                          className="text-[10px] bg-slate-950/40 rounded-lg p-1.5 border border-slate-800"
                        >
                          <b>{c.normCode}</b> ({c.section}) — {c.title}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {busy && (
              <div className="flex justify-start">
                <div
                  className={`rounded-2xl border px-3.5 py-2 text-xs flex items-center gap-2 ${cardBg}`}
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-400" />
                  Consultando...
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Quick Shortcut Chips */}
          <div
            className="px-3 py-1.5 border-t border-slate-800/70 flex gap-1.5 overflow-x-auto no-scrollbar"
            style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x' }}
          >
            {SHORTCUT_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={busy}
                onClick={() =>
                  void handleSend(chip.prompt, {
                    forceServiceContext: chip.forceServiceContext,
                  })
                }
                className="px-3 py-1 rounded-full border border-purple-500/40 bg-purple-500/10 text-purple-200 text-[11px] font-bold whitespace-nowrap shrink-0 hover:bg-purple-500/25 disabled:opacity-40"
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Voice indicator */}
          {listening && (
            <div className="px-3 py-1.5 bg-purple-600/20 border-t border-purple-500/40 text-purple-200 text-[11px] flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-bold">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                Ouvindo...{' '}
                {voicePartial && (
                  <span className="font-normal opacity-90">
                    &ldquo;{voicePartial}&rdquo;
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={() => void toggleSpeechRecognition()}
                className="text-[10px] font-bold underline"
              >
                Parar
              </button>
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className={`border-t p-2.5 flex items-center gap-2 ${cardBg}`}
          >
            <button
              type="button"
              onClick={() => void toggleSpeechRecognition()}
              className={`p-2.5 rounded-xl border font-bold shrink-0 ${
                listening
                  ? 'bg-rose-600 text-white border-rose-400 animate-pulse'
                  : 'bg-purple-600/20 text-purple-300 border-purple-500/40'
              }`}
              title="Comando de Voz (PT-BR)"
            >
              {listening ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Pergunte sobre afastamentos, vãos, PRORDR, IP ou alertas..."
              className={`flex-1 min-w-0 rounded-xl border px-3 py-2 text-xs sm:text-[13px] focus:outline-none focus:border-purple-500 ${inputBg}`}
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="px-3.5 py-2 rounded-xl bg-purple-600 text-white font-bold text-xs flex items-center gap-1 shrink-0 disabled:opacity-45"
            >
              <Send className="w-3.5 h-3.5" />
              Enviar
            </button>
          </form>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto havoc-scroll p-3 space-y-3">
          <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black">
                  Identificação Visual de Postes & Estruturas CEMIG
                </h3>
                <p className="text-xs opacity-75">
                  Envie uma foto de poste para identificar tipo, altura/esforço, cruzeta, transformador e luminária.
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-purple-600 text-white font-bold text-xs flex items-center gap-1.5"
              >
                <Camera className="w-4 h-4" />
                Tirar / Enviar Foto
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleVisionUpload}
                className="hidden"
              />
            </div>

            {visionImage && (
              <img
                src={visionImage}
                loading="lazy"
                decoding="async"
                alt="Poste para análise"
                className="w-full max-h-64 object-contain rounded-xl bg-black border border-slate-700"
              />
            )}

            {visionBusy && (
              <p className="text-xs text-purple-400 font-bold animate-pulse">
                Analisando ferragens, cruzeta, poste e luminária...
              </p>
            )}

            {visionResult && (
              <div className="rounded-xl border border-purple-500/40 bg-purple-500/10 p-3 space-y-2 text-xs">
                <div className="font-bold text-purple-300">
                  Diagnóstico ({visionResult.source} • Confiança{' '}
                  {visionResult.confidence})
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono">
                  <div>Poste: {visionResult.poleType}</div>
                  <div>
                    Dimensão: {visionResult.poleHeightM ?? '-'}/
                    {visionResult.poleLoadDaN ?? '-'} daN
                  </div>
                  <div>
                    Estrutura MT: {visionResult.suggestedStructureMt ?? '-'}
                  </div>
                  <div>
                    Estrutura BT: {visionResult.suggestedStructureBt ?? '-'}
                  </div>
                  <div>Cruzeta: {visionResult.crossarm ?? '-'}</div>
                  <div>IP: {visionResult.luminaire ?? '-'}</div>
                </div>
                <p className="opacity-85">{visionResult.observations}</p>

                {points.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-purple-500/30">
                    <select
                      value={selectedPointId}
                      onChange={(e) => setSelectedPointId(e.target.value)}
                      className="bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs"
                    >
                      {points.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} ({p.status})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        selectedPointId &&
                        onApplyVisionToPoint(selectedPointId, visionResult)
                      }
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-black text-xs"
                    >
                      Aplicar ao Ponto Selecionado
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
