import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  CheckCircle2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AppSettings,
  ChatMessage,
  LiveTelemetry,
  PoleAiAnalysis,
  Project,
  SurveyPoint,
} from '../types/models';
import { analyzePolePhoto, askCemigAssistant } from '../lib/cemigRag';
import {
  type ParsedVoiceCommand,
} from '../lib/voiceParser';
import { classifyAiIntent, type AiInteractionMode } from '../lib/aiIntentRouter';
import { startHybridSpeechRecognition } from '../lib/voiceRecognitionService';

interface AssistantPanelProps {
  project: Project;
  points: SurveyPoint[];
  messages: ChatMessage[];
  telemetry: LiveTelemetry;
  settings: AppSettings;
  sunlightMode: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddChatMessage: (msg: ChatMessage) => Promise<void>;
  onExecuteVoiceCommand: (cmd: ParsedVoiceCommand) => Promise<string>;
  onApplyVisionToPoint: (pointId: string, analysis: PoleAiAnalysis) => Promise<void>;
}

const QUICK_PROMPTS = [
  'Qual o afastamento mínimo da rede MT para uma sacada?',
  'Qual a altura mínima da BT sobre entrada de garagem?',
  'Ponto 7, poste 11-300 novo, estrutura N1, luminária LED 150W',
  'Quando usar estai na ND 3.2 conforme o ângulo de deflexão?',
  'Qual a zona controlada da NR-10 para 13,8 kV?',
];

export const AssistantPanel: React.FC<AssistantPanelProps> = ({
  project,
  points,
  messages,
  settings,
  sunlightMode,
  onUpdateSettings,
  onAddChatMessage,
  onExecuteVoiceCommand,
  onApplyVisionToPoint,
}) => {
  const [subTab, setSubTab] = useState<'CHAT' | 'VISION'>('CHAT');
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [voicePartial, setVoicePartial] = useState('');
  const [aiMode, setAiMode] = useState<AiInteractionMode>('AUTO');
  const [busy, setBusy] = useState(false);
  const speechStopRef = useRef<(() => void) | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<string>(
    points[0]?.id ?? '',
  );
  const [visionImage, setVisionImage] = useState<string>('');
  const [visionResult, setVisionResult] = useState<PoleAiAnalysis | null>(null);
  const [visionBusy, setVisionBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const handleSend = async (rawText?: string) => {
    const query = (rawText ?? input).trim();
    if (!query || busy) return;
    if (!rawText) setInput('');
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
            'Modo "Lançar no Mapa": não identifiquei um comando de cadastro.\nExemplos: "Poste circular 11/300 existente com transformador de 75 kVA e 2 estais" ou "Entre o ponto 1 e o ponto 2 existe uma cerca de arame farpado com 5 fios".\nPara dúvidas de norma, use [💬 Consultar Norma].',
          createdAt: new Date().toISOString(),
        });
        return;
      }

      const selectedPt = points.find((p) => p.id === selectedPointId);
      const ans = await askCemigAssistant(
        query,
        {
          project,
          pointsCount: points.length,
          selectedPoint: selectedPt,
        },
        settings.geminiApiKey,
      );

      await onAddChatMessage({
        id: `msg-a-${Date.now()}`,
        projectId: project.id,
        role: 'assistant',
        content: `${ans.usedGemini ? '✨ IA Vertex/Gemini + Normas CEMIG' : '💬 Consulta técnica offline'} (nenhum ponto foi marcado no mapa)\n\n${ans.text}`,
        citations: ans.citations,
        createdAt: new Date().toISOString(),
      });
      speak(ans.text);
    } finally {
      setBusy(false);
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
          const res = await analyzePolePhoto(
            reader.result,
            settings.geminiApiKey,
          );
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

  return (
    <div className="h-full flex flex-col overflow-hidden pb-16">
      {/* Header & Subtabs */}
      <div
        className={`border-b px-3 py-2 flex flex-wrap items-center justify-between gap-2 ${cardBg}`}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('CHAT')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subTab === 'CHAT'
                ? 'bg-purple-600 text-white'
                : 'border border-slate-700 opacity-75'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            Voz & Normas CEMIG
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
            Visão de Postes IA
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] px-2 py-0.5 rounded-full border border-purple-500/40 text-purple-300">
            {settings.geminiApiKey ? 'Híbrido (RAG + Gemini)' : 'RAG Offline CEMIG'}
          </span>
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

      {subTab === 'CHAT' ? (
        <>
          {/* Dual AI Routing Selector */}
          <div className="px-3 py-2 border-b border-slate-800/70 flex flex-wrap items-center gap-1.5 text-[11px]">
            {(
              [
                ['AUTO', '🤖 Automático', 'Detecta sozinho se é dúvida de norma ou comando de cadastro'],
                ['CONSULT', '💬 Consultar Norma', 'Apenas responde dúvidas técnicas — nunca altera o mapa'],
                ['LAUNCH', '📍 Lançar no Mapa', 'Interpreta comandos de campo e cadastra no Mapa/Croqui'],
              ] as const
            ).map(([id, label, hint]) => (
              <button
                key={id}
                type="button"
                title={hint}
                onClick={() => setAiMode(id)}
                className={`px-2.5 py-1 rounded-lg font-bold border ${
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
            <span className="opacity-60 ml-1">
              {aiMode === 'CONSULT'
                ? 'Somente respostas técnicas (ND, NBR 15688, NBR 5410, NR-10).'
                : aiMode === 'LAUNCH'
                  ? 'Comandos de campo serão plotados no Mapa e Croqui.'
                  : 'Perguntas não marcam pontos no mapa.'}
            </span>
          </div>

          {/* Quick Prompts */}
          <div className="px-3 py-2 border-b border-slate-800/70 flex gap-1.5 overflow-x-auto">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => handleSend(q)}
                className="px-2.5 py-1 rounded-full border border-slate-700 bg-slate-900/70 text-[11px] whitespace-nowrap hover:border-purple-500"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto havoc-scroll p-3 space-y-3">
            {messages.length === 0 && (
              <div className={`rounded-2xl border p-4 text-xs space-y-2 ${cardBg}`}>
                <div className="font-bold text-purple-400 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  Assistente Técnico Havoc (ND 2.7 • 3.1 • 3.2 • 4.5 • 5.1/5.2/5.3 • NBR 15688 • NBR 5410 • NR-10)
                </div>
                <p className="opacity-80">
                  Pergunte sobre normas da CEMIG ou dite comandos de lançamento direto no croqui, como:
                </p>
                <p className="font-mono text-amber-400 bg-slate-950/60 p-2 rounded-lg">
                  &quot;Ponto 1, poste 11-300 novo, estrutura N1, luminária LED 150W&quot;
                </p>
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs space-y-2 border ${
                    m.role === 'user'
                      ? 'bg-amber-500 text-slate-950 border-amber-400 font-semibold'
                      : `${cardBg}`
                  }`}
                >
                  <div className="whitespace-pre-wrap leading-relaxed">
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
                        Fontes Normativas CEMIG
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
          </div>

          {/* Voice + Text Input Bar */}
          {listening && (
            <div className="px-3 py-1.5 bg-purple-600/20 border-t border-purple-500/40 text-purple-200 text-[11px] flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-bold">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                Ouvindo... {voicePartial && <span className="font-normal opacity-90">&ldquo;{voicePartial}&rdquo;</span>}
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
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className={`border-t p-2.5 flex items-center gap-2 ${cardBg}`}
          >
            <button
              type="button"
              onClick={() => void toggleSpeechRecognition()}
              className={`p-2.5 rounded-xl border font-bold ${
                listening
                  ? 'bg-rose-600 text-white border-rose-400 animate-pulse'
                  : 'bg-purple-600/20 text-purple-300 border-purple-500/40'
              }`}
              title="Comando de Voz (PT-BR)"
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Pergunte sobre ND 3.2/4.5 ou dite 'Ponto 7 poste 11-300 novo...' "
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950/60 px-3 py-2 text-xs focus:outline-none focus:border-purple-500"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-3.5 py-2 rounded-xl bg-purple-600 text-white font-bold text-xs flex items-center gap-1 disabled:opacity-50"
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
                  Diagnóstico ({visionResult.source} • Confiança {visionResult.confidence})
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono">
                  <div>Poste: {visionResult.poleType}</div>
                  <div>
                    Dimensão: {visionResult.poleHeightM ?? '-'}/
                    {visionResult.poleLoadDaN ?? '-'} daN
                  </div>
                  <div>Estrutura MT: {visionResult.suggestedStructureMt ?? '-'}</div>
                  <div>Estrutura BT: {visionResult.suggestedStructureBt ?? '-'}</div>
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
