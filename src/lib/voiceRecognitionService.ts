import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

export interface HybridVoiceCallbacks {
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  onError?: (msg: string) => void;
  onListeningChange?: (listening: boolean) => void;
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
      const trimmed = txt.trim();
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
            latestText = txt;
            onPartial?.(txt);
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
    latestTranscript = txt;
    onPartial?.(txt);
    if (item.isFinal) {
      finalized = true;
      onFinal(txt.trim());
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
