import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

export interface HybridVoiceCallbacks {
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  onError?: (msg: string) => void;
  onListeningChange?: (listening: boolean) => void;
}

/**
 * Dicionário técnico de campo (PT-BR): corrige erros comuns de ASR/ditado
 * em topografia e redes de distribuição (CEMIG), incluindo comandos de
 * movimentação em relação ao meio-fio e equipamentos especiais.
 */
const FIELD_VOICE_CORRECTIONS: Array<[RegExp, string]> = [
  [/\bmeio[\s-]?fios?\b/gi, 'meio-fio'],
  [/\bfora\s+do\s+meio[\s-]?fio\b/gi, 'fora do meio-fio'],
  [/\b(?:alinhado\s+(?:ao|com\s+o)|no)\s+meio[\s-]?fio\b/gi, 'alinhado ao meio-fio'],
  [/\b(?:recuar|afastar|puxar|deslocar)\s+(?:para\s+tras\s+)?(\d+(?:[.,]\d+)?)\s*(?:metros?|m)\s*(?:do\s+)?meio[\s-]?fio\b/gi, 'recuar $1m do meio-fio'],
  [/\b(?:avancar|aproximar)\s+(\d+(?:[.,]\d+)?)\s*(?:metros?|m)\s*(?:do\s+)?meio[\s-]?fio\b/gi, 'avançar $1m do meio-fio'],
  [/\b(?:fletivo|fretido|fletido|inclinado)\b/gi, 'fletido'],
  [/\btopo\s+(?:trincado|quebrado|lascado|danificado)\b/gi, 'topo trincado'],
  [/\bcruzeta\s+(?:deteriorada|podre|ruim|quebrada|danificada)\b/gi, 'cruzeta deteriorada'],
  [/\bcruzeta\s+(?:boa|ok|normal|integra)\b/gi, 'cruzeta boa'],
  [/\b(?:encabecada|encabeçada|encabecado|em\s+cabecada)\b/gi, 'encabeçada'],
  [/\b(?:passante|em\s+passagem|tangente)\b/gi, 'passante'],
  [/\bchave\s+deslocada\b/gi, 'chave deslocada'],
  [/\b(?:trafo|transformador)\s+exclusivo\b/gi, 'transformador exclusivo'],
  [/\b(?:trafo|transformador)\s+normal\b/gi, 'transformador normal'],
  [/\b(?:medicao|medição)\s+(?:bit|b\.?i\.?t\.?|bete|bitch)\b/gi, 'medição BIT'],
  [/\bbanco\s+de\s+capacitores?\b/gi, 'banco de capacitores'],
  [/\b(?:religador|relegador)\b/gi, 'religador'],
  [/\bchave\s+(?:fusivel|fusível|fuzil)\b/gi, 'chave fusível'],
  [/\b(?:seccionamento|selecionamento|secionamento)\s+(?:de\s+)?bt\b/gi, 'seccionamento BT'],
  [/\bpara[\s-]?raios?\s+bt\b/gi, 'para-raios BT'],
  [/\bpara[\s-]?raios?\s+mt\b/gi, 'para-raios MT'],
  [/\b(?:nao\s+legivel|não\s+legível|ilegivel|ilegível|apagado)\b/gi, 'ilegível'],
  [/\b(?:legivel|legível)\b/gi, 'legível'],
  [/\b(\d+)\s*(?:da\s*n|dan|d\s*a\s*n|quilos?)\b/gi, '$1 daN'],
  [/\b(\d+(?:[.,]\d+)?)\s*(?:k\s*v\s*a|cavea|cava)\b/gi, '$1 kVA'],
  [/\b(?:arame\s+farpado|f\s*a\s*f)\b/gi, 'arame farpado'],
  [/\b(?:arame\s+liso|f\s*a\s*l)\b/gi, 'arame liso'],
  [/\b(?:duplo\s+t[eê]?|d\s*t)\b/gi, 'duplo T'],
  [/\b(?:estai|estais|stay|stays)\b/gi, 'estai'],
];

export function normalizeFieldSpeechTranscript(raw: string): string {
  let out = raw.trim();
  if (!out) return '';
  for (const [pattern, replacement] of FIELD_VOICE_CORRECTIONS) {
    out = out.replace(pattern, replacement);
  }
  return out.replace(/\s+/g, ' ').trim();
}

export async function startHybridSpeechRecognition(
  callbacks: HybridVoiceCallbacks,
): Promise<() => void> {
  const { onPartial, onFinal, onError, onListeningChange } = callbacks;

  if (Capacitor.isNativePlatform()) {
    let partialHandle: PluginListenerHandle | null = null;
    let stateHandle: PluginListenerHandle | null = null;
    let stopped = false;
    let latestText = '';
    let finalized = false;

    const cleanup = () => {
      stopped = true;
      onListeningChange?.(false);
      void partialHandle?.remove().catch(() => {});
      void stateHandle?.remove().catch(() => {});
    };

    const emitFinalOnce = (txt: string) => {
      if (finalized) return;
      const trimmed = normalizeFieldSpeechTranscript(txt);
      if (trimmed) {
        finalized = true;
        onFinal(trimmed);
      }
    };

    try {
      const avail = await SpeechRecognition.available();
      if (!avail.available) {
        onError?.(
          'Reconhecimento de voz não disponível neste aparelho Android.',
        );
        return () => {};
      }

      const perm = await SpeechRecognition.checkPermissions();
      if (perm.speechRecognition !== 'granted') {
        const req = await SpeechRecognition.requestPermissions();
        if (req.speechRecognition !== 'granted') {
          onError?.(
            'Permissão de microfone negada. Autorize o microfone nas configurações.',
          );
          return () => {};
        }
      }

      partialHandle = await SpeechRecognition.addListener(
        'partialResults',
        (data) => {
          if (stopped) return;
          const txt = data.matches?.[0] ?? '';
          if (txt) {
            const norm = normalizeFieldSpeechTranscript(txt);
            latestText = norm;
            onPartial?.(norm);
          }
        },
      );

      stateHandle = await SpeechRecognition.addListener(
        'listeningState',
        (data) => {
          if (stopped) return;
          if (data.status === 'started') {
            onListeningChange?.(true);
          } else if (data.status === 'stopped') {
            onListeningChange?.(false);
            if (latestText) {
              emitFinalOnce(latestText);
            }
            cleanup();
          }
        },
      );

      onListeningChange?.(true);
      const res = await SpeechRecognition.start({
        language: 'pt-BR',
        maxResults: 1,
        prompt: 'Fale os dados do levantamento (PT-BR)...',
        partialResults: true,
        popup: false,
      });

      const match = res?.matches?.[0];
      if (match) {
        latestText = match;
        emitFinalOnce(match);
        cleanup();
      }
    } catch (err) {
      cleanup();
      onError?.(
        err instanceof Error
          ? err.message
          : 'Falha ao iniciar reconhecimento de voz nativo.',
      );
    }

    return () => {
      cleanup();
      void SpeechRecognition.stop().catch(() => {});
    };
  }

  // Web Browser fallback (Web Speech API)
  const w = window as unknown as {
    SpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult:
        | ((ev: {
            results: ArrayLike<{
              isFinal: boolean;
              0: { transcript: string };
            }>;
          }) => void)
        | null;
      onerror: ((ev: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    webkitSpeechRecognition?: new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult:
        | ((ev: {
            results: ArrayLike<{
              isFinal: boolean;
              0: { transcript: string };
            }>;
          }) => void)
        | null;
      onerror: ((ev: { error?: string }) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
  };

  const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!SR) {
    onListeningChange?.(false);
    onError?.(
      'Reconhecimento de voz não suportado neste navegador — use a caixa de texto.',
    );
    return () => {};
  }

  const rec = new SR();
  rec.lang = 'pt-BR';
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  let latestTranscript = '';
  let finalized = false;

  onListeningChange?.(true);
  rec.onresult = (ev) => {
    const lastIdx = ev.results.length - 1;
    if (lastIdx < 0) return;
    const item = ev.results[lastIdx];
    const txt = item?.[0]?.transcript ?? '';
    if (!txt) return;
    const norm = normalizeFieldSpeechTranscript(txt);
    latestTranscript = norm;
    onPartial?.(norm);
    if (item.isFinal) {
      finalized = true;
      onFinal(norm);
    }
  };
  rec.onerror = (ev) => {
    onListeningChange?.(false);
    onError?.(
      ev.error === 'not-allowed'
        ? 'Permissão de microfone negada no navegador.'
        : 'Não foi possível captar fala pelo microfone.',
    );
  };
  rec.onend = () => {
    onListeningChange?.(false);
    if (!finalized && latestTranscript.trim()) {
      finalized = true;
      onFinal(latestTranscript.trim());
    }
  };
  rec.start();

  return () => {
    try {
      rec.stop();
    } catch {
      // ignore
    }
    onListeningChange?.(false);
  };
}
