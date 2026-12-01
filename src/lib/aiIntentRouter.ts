import { parseVoiceCroquiCommand, type ParsedVoiceCommand } from './voiceParser';

export type AiInteractionMode = 'AUTO' | 'CONSULT' | 'LAUNCH';
export type AiIntent = 'NORM_QUESTION' | 'FIELD_COMMAND';

export interface AiIntentResult {
  intent: AiIntent;
  parsed: ParsedVoiceCommand;
  reason: string;
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Palavras que indicam dúvida técnica / consulta normativa
const QUESTION_KEYWORDS: RegExp[] = [
  /\bqua(l|is)\b/,
  /\bcomo\b/,
  /\bpode(m|ria)?\b/,
  /\bposso\b/,
  /\bafastamentos?\b/,
  /\baltura(s)?\b/,
  /\bnormas?\b/,
  /\bnormativ[ao]s?\b/,
  /\bcemig\b/,
  /\bnd\b/,
  /\bnd[\s-]?\d/,
  /\bnbr\b/,
  /\bnr[\s-]?10\b/,
  /\bdistancias?\b/,
  /\bminim[ao]s?\b/,
  /\bmaxim[ao]s?\b/,
  /\bpadr(ao|oes)\b/,
  /\bquando\b/,
  /\bonde\b/,
  /\bpor ?que\b/,
  /\bo que\b/,
  /\bquant[oa]s?\b/,
  /\bdeve(m)?\b/,
  /\bexige\b/,
  /\bpermitid[oa]\b/,
];

// Verbos explícitos de cadastro: só eles "vencem" as palavras de dúvida
const EXPLICIT_COMMAND_VERBS =
  /\b(lancar|lanca|cadastrar|cadastra|marcar|marca|registrar|registra|adicionar|adiciona|criar|cria|plotar|plota|inserir|insere|ligar|conectar)\b/;

const INTERROGATIVE_START =
  /^(qual|quais|como|quando|onde|por que|porque|pode|posso|devo|deve|o que|quanto|quantos|quantas|existe|e permitido|e obrigatorio)\b/;

export function isNormQuestion(rawText: string): boolean {
  const norm = normalize(rawText);
  if (!norm) return false;
  if (rawText.includes('?')) return true;
  if (INTERROGATIVE_START.test(norm)) return true;
  const hasQuestionWord = QUESTION_KEYWORDS.some((re) => re.test(norm));
  if (!hasQuestionWord) return false;
  return !EXPLICIT_COMMAND_VERBS.test(norm);
}

/**
 * Roteamento dual da IA:
 * - NORM_QUESTION: responde na conversa, NUNCA altera o mapa.
 * - FIELD_COMMAND: interpreta e cadastra no Mapa/Croqui.
 */
export function classifyAiIntent(
  rawText: string,
  mode: AiInteractionMode = 'AUTO',
): AiIntentResult {
  const parsed = parseVoiceCroquiCommand(rawText);

  if (mode === 'CONSULT') {
    return {
      intent: 'NORM_QUESTION',
      parsed,
      reason: 'Modo "Consultar Norma" ativo — o mapa não é alterado.',
    };
  }

  if (mode === 'LAUNCH') {
    return {
      intent: 'FIELD_COMMAND',
      parsed,
      reason: 'Modo "Lançar no Mapa" ativo.',
    };
  }

  if (isNormQuestion(rawText)) {
    return {
      intent: 'NORM_QUESTION',
      parsed,
      reason: 'Pergunta/dúvida técnica detectada — nenhuma marcação no mapa.',
    };
  }

  if (parsed.matched && parsed.action !== 'NONE') {
    return {
      intent: 'FIELD_COMMAND',
      parsed,
      reason: 'Comando de cadastro de campo detectado.',
    };
  }

  return {
    intent: 'NORM_QUESTION',
    parsed,
    reason: 'Sem comando de cadastro reconhecido — tratado como consulta.',
  };
}
