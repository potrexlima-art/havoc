import { Capacitor, CapacitorHttp } from '@capacitor/core';
import {
  buildCemigNormasSystemPrompt,
  searchLocalNormasFallback,
} from '../data/cemigNormasRef';
import {
  runPreClosureAudit,
  type PreClosureAuditReport,
} from './preClosureAudit';
import type {
  ChatMessage,
  ClearanceRecord,
  FenceRecord,
  FieldPhoto,
  HighwayOccupationRecord,
  NetworkSpan,
  Project,
  PruningRecord,
  ServiceDropRecord,
  SurveyPoint,
  TransmissionCrossingRecord,
} from '../types/models';

export const GEMINI_BYOK_STORAGE_KEY = 'havoc_gemini_byok_config_v1';

export type GeminiAssistantModel =
  | 'gemini-2.5-flash'
  | 'gemini-2.5-flash-lite'
  | 'gemini-2.5-pro'
  | 'gemini-2.0-flash';

export const GEMINI_ASSISTANT_MODELS: Array<{
  id: GeminiAssistantModel;
  label: string;
}> = [
  { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Padrão • Rápido e econômico)' },
  { id: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite (Ultra-rápido)' },
  { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro (Análise aprofundada)' },
  { id: 'gemini-2.0-flash', label: 'gemini-2.0-flash (Compatibilidade)' },
];

export interface GeminiByokConfig {
  apiKey: string;
  model: GeminiAssistantModel;
}

const VALID_MODELS = new Set<string>(GEMINI_ASSISTANT_MODELS.map((m) => m.id));

function normalizeModel(raw?: string): GeminiAssistantModel {
  if (raw && VALID_MODELS.has(raw)) {
    return raw as GeminiAssistantModel;
  }
  return 'gemini-2.5-flash';
}

export function loadGeminiByokConfig(fallbackKey = ''): GeminiByokConfig {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(GEMINI_BYOK_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GeminiByokConfig>;
        return {
          apiKey: (parsed.apiKey ?? fallbackKey ?? '').trim(),
          model: normalizeModel(parsed.model),
        };
      }
    }
  } catch {
    // Ignore storage errors cleanly
  }
  return {
    apiKey: (fallbackKey ?? '').trim(),
    model: 'gemini-2.5-flash',
  };
}

export function saveGeminiByokConfig(config: GeminiByokConfig): void {
  const normalized: GeminiByokConfig = {
    apiKey: (config.apiKey ?? '').trim(),
    model: normalizeModel(config.model),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GEMINI_BYOK_STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function clearGeminiByokConfig(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(GEMINI_BYOK_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}

export type GeminiErrorCode =
  | 'SEM_CHAVE'
  | 'SEM_INTERNET'
  | 'CHAVE_INVALIDA'
  | 'COTA_ATINGIDA'
  | 'MODELO_INDISPONIVEL'
  | 'ERRO_API';

export interface GeminiConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  model: GeminiAssistantModel;
  message: string;
  errorCode?: GeminiErrorCode;
}

export interface GeminiAssistantAnswer {
  ok: boolean;
  text: string;
  usedGemini: boolean;
  model: GeminiAssistantModel;
  errorCode?: GeminiErrorCode;
  errorMessage?: string;
  offlineFallbackText?: string;
}

function buildModelEndpoint(apiKey: string, model: GeminiAssistantModel): string {
  const encoded = encodeURIComponent(apiKey.trim());
  const isNative = Capacitor.isNativePlatform();
  const useLocalProxy =
    !isNative &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  if (apiKey.trim().startsWith('AQ.')) {
    const base = useLocalProxy ? '/api/vertex-ai' : 'https://aiplatform.googleapis.com';
    return `${base}/v1/publishers/google/models/${model}:generateContent?key=${encoded}`;
  }
  const base = useLocalProxy ? '/api/gemini-ai' : 'https://generativelanguage.googleapis.com';
  return `${base}/v1beta/models/${model}:generateContent?key=${encoded}`;
}

function classifyHttpError(
  status: number,
  rawBody: string,
): { code: GeminiErrorCode; message: string } {
  const lower = rawBody.toLowerCase();
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      code: 'COTA_ATINGIDA',
      message: 'Cota da API do Gemini atingida (HTTP 429). Aguarde alguns instantes ou verifique o limite da sua chave.',
    };
  }
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied')
  ) {
    return {
      code: 'CHAVE_INVALIDA',
      message: 'Chave da API do Gemini inválida ou sem permissão (verifique se foi colada corretamente).',
    };
  }
  if (status === 404 || lower.includes('not found')) {
    return {
      code: 'MODELO_INDISPONIVEL',
      message: 'Modelo não encontrado para esta chave. Tente selecionar gemini-2.5-flash.',
    };
  }
  return {
    code: 'ERRO_API',
    message: `Erro na API do Gemini (HTTP ${status}). Tente novamente.`,
  };
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
  }>;
  error?: {
    message?: string;
    status?: string;
  };
}

async function sendGeminiRequest(
  apiKey: string,
  model: GeminiAssistantModel,
  payload: Record<string, unknown>,
  timeoutMs = 20000,
): Promise<
  | { ok: true; text: string }
  | { ok: false; errorCode: GeminiErrorCode; message: string }
> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return {
      ok: false,
      errorCode: 'SEM_CHAVE',
      message: 'Nenhuma Gemini API Key configurada. Informe sua chave em "Configurar IA".',
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      errorCode: 'SEM_INTERNET',
      message: 'Sem conexão com a internet no momento.',
    };
  }

  const endpoint = buildModelEndpoint(cleanKey, model);
  const isNative = Capacitor.isNativePlatform();

  try {
    let status = 0;
    let rawText = '';
    let parsed: GeminiResponsePayload | null = null;

    if (isNative) {
      const res = await CapacitorHttp.post({
        url: endpoint,
        headers: { 'Content-Type': 'application/json' },
        data: payload,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      });
      status = res.status;
      if (typeof res.data === 'string') {
        rawText = res.data;
        try {
          parsed = JSON.parse(res.data) as GeminiResponsePayload;
        } catch {
          parsed = null;
        }
      } else {
        parsed = (res.data ?? null) as GeminiResponsePayload | null;
        rawText = JSON.stringify(res.data ?? {});
      }
    } else {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        status = res.status;
        rawText = await res.text();
        try {
          parsed = JSON.parse(rawText) as GeminiResponsePayload;
        } catch {
          parsed = null;
        }
      } finally {
        clearTimeout(timer);
      }
    }

    if (status < 200 || status >= 300) {
      const classified = classifyHttpError(status, rawText);
      return { ok: false, errorCode: classified.code, message: classified.message };
    }

    const aiText = parsed?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!aiText) {
      return {
        ok: false,
        errorCode: 'ERRO_API',
        message: 'A API respondeu sem texto útil. Reformule a pergunta e tente novamente.',
      };
    }

    return { ok: true, text: aiText };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('timeout')) {
      return {
        ok: false,
        errorCode: 'SEM_INTERNET',
        message: 'Tempo esgotado ao contatar a API do Gemini. Verifique sua conexão.',
      };
    }
    return {
      ok: false,
      errorCode: 'SEM_INTERNET',
      message: 'Falha de rede ao acessar a API do Gemini. Verifique sua internet.',
    };
  }
}

export async function testGeminiConnection(
  apiKey: string,
  model: GeminiAssistantModel = 'gemini-2.5-flash',
): Promise<GeminiConnectionTestResult> {
  const started = Date.now();
  const res = await sendGeminiRequest(
    apiKey,
    model,
    {
      contents: [{ role: 'user', parts: [{ text: 'Responda apenas OK.' }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 16 },
    },
    12000,
  );
  const latencyMs = Math.max(1, Date.now() - started);
  if (res.ok) {
    return {
      ok: true,
      latencyMs,
      model,
      message: `Conexão OK com ${model} (${latencyMs} ms).`,
    };
  }
  return {
    ok: false,
    latencyMs,
    model,
    errorCode: res.errorCode,
    message: res.message,
  };
}

export interface ServiceContextInput {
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
  auditReport?: PreClosureAuditReport | null;
}

/**
 * Monta um resumo estritamente textual e leve do serviço aberto (ZERO fotos/base64).
 */
export function buildLightweightServiceContext(input: ServiceContextInput): string {
  const {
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
    auditReport,
  } = input;

  const specialFlags: string[] = [];
  if (project.specialProjects?.travessiaDerDnit) specialFlags.push('Travessia DER/DNIT');
  if (project.specialProjects?.travessiaLt) specialFlags.push('Travessia LT');
  if (project.specialProjects?.ferrovia) specialFlags.push('Ferrovia');
  if (project.specialProjects?.prordr) specialFlags.push('PRORDR');
  if (project.specialProjects?.padraoOutros) specialFlags.push('Padrão/Outros');

  const statusCounts = { EXISTENTE: 0, IMPLANTAR: 0, RETIRAR: 0, DESLOCAR: 0 };
  let ipSwapCount = 0;
  for (const pt of points) {
    if (pt.status in statusCounts) statusCounts[pt.status] += 1;
    if (pt.ipInterventionType && pt.ipInterventionType !== 'MANTER') ipSwapCount += 1;
  }
  const totalSpanM = spans.reduce((sum, s) => sum + (s.manualLengthM ?? s.lengthM ?? 0), 0);

  // Use cached auditReport if matching project; otherwise run lightweight metadata-only audit
  const effectiveAudit =
    auditReport && auditReport.projectId === project.id
      ? auditReport
      : runPreClosureAudit({
          project,
          points,
          spans,
          // Pass only lightweight refs — never base64/dataUrl
          photos: photos.map((ph) => ({
            id: ph.id,
            projectId: ph.projectId,
            pointId: ph.pointId,
            fileName: ph.fileName,
            dataUrl: '',
            thumbnailDataUrl: '',
            watermark: ph.watermark,
            createdAt: ph.createdAt,
          })),
          prunings: prunings.map((pd) => ({
            ...pd,
            photoDataUrl: undefined,
            photoThumbnailDataUrl: undefined,
            photos: pd.photos?.map((a) => ({
              ...a,
              dataUrl: '',
              thumbnailDataUrl: undefined,
              displayUrl: undefined,
            })),
          })),
          serviceDrops,
          fences: fences.map((fn) => ({
            ...fn,
            photos: fn.photos?.map((a) => ({
              ...a,
              dataUrl: '',
              thumbnailDataUrl: undefined,
              displayUrl: undefined,
            })),
          })),
          clearances: clearances.map((cl) => ({
            ...cl,
            photos: cl.photos?.map((a) => ({
              ...a,
              dataUrl: '',
              thumbnailDataUrl: '',
            })),
          })),
          highwayOccupations,
          transmissionCrossings,
          hasRemoteEntry: true,
        });

  const alertLines: string[] = [];
  for (const cat of effectiveAudit.categories) {
    for (const item of cat.items) {
      if (alertLines.length >= 15) break;
      const tag = item.severity === 'CRITICAL' ? 'CRÍTICO' : 'ATENÇÃO';
      alertLines.push(`- [${tag}] ${item.label}: ${item.detail}`);
    }
    if (alertLines.length >= 15) break;
  }

  return [
    'RESUMO DO SERVIÇO ABERTO (sem imagens/base64):',
    `- Serviço: ${project.name}${project.serviceOrder ? ` (OS: ${project.serviceOrder})` : ''}`,
    `- Município: ${project.municipality || 'Não informado'} | Concessionária: ${project.concessionaire || 'CEMIG-D'} | Modalidade: ${project.serviceModality ?? 'DISTRIBUICAO_CEMIG'}`,
    `- Projetos Especiais: ${specialFlags.length > 0 ? specialFlags.join(', ') : 'Nenhum marcado'}`,
    `- Postes/pontos: ${points.length} (EX: ${statusCounts.EXISTENTE}, NOVO: ${statusCounts.IMPLANTAR}, RET: ${statusCounts.RETIRAR}, DESL: ${statusCounts.DESLOCAR}; trocas de IP: ${ipSwapCount})`,
    `- Vãos: ${spans.length} (extensão total: ${totalSpanM.toFixed(1)} m)`,
    `- Ramais: ${serviceDrops.length} | Podas: ${prunings.length} | Cercas: ${fences.length} | Afastamentos: ${clearances.length}`,
    `- Travessias: DER/DNIT=${highwayOccupations.length}, LT=${transmissionCrossings.length}, Ferrovia=${project.railwayCrossings?.length ?? 0}`,
    `- Auditor Pré-Fechamento: ${effectiveAudit.isClean ? 'Limpo (0 alertas)' : `${effectiveAudit.criticalCount} crítico(s), ${effectiveAudit.warningCount} atenção`}`,
    ...(alertLines.length > 0 ? ['Alertas principais:', ...alertLines] : []),
  ].join('\n');
}

export interface AskFieldAssistantInput {
  question: string;
  history?: ChatMessage[];
  apiKey: string;
  model: GeminiAssistantModel;
  includeServiceContext: boolean;
  serviceContext?: ServiceContextInput;
}

export async function askFieldTechnicalAssistant(
  input: AskFieldAssistantInput,
): Promise<GeminiAssistantAnswer> {
  const {
    question,
    history = [],
    apiKey,
    model,
    includeServiceContext,
    serviceContext,
  } = input;

  const fallback = searchLocalNormasFallback(question);
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return {
      ok: false,
      usedGemini: false,
      model,
      errorCode: 'SEM_CHAVE',
      errorMessage: 'Configure sua Gemini API Key em "Configurar IA" para respostas inteligentes.',
      text: fallback,
      offlineFallbackText: fallback,
    };
  }

  const systemText = buildCemigNormasSystemPrompt();
  const contextText =
    includeServiceContext && serviceContext
      ? `${buildLightweightServiceContext(serviceContext)}\n\n`
      : '';

  const recent = history.slice(-8).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content.slice(0, 1200) }],
  }));

  const payload = {
    systemInstruction: {
      parts: [{ text: systemText }],
    },
    contents: [
      ...recent,
      {
        role: 'user',
        parts: [{ text: `${contextText}PERGUNTA DE CAMPO:\n${question}` }],
      },
    ],
    generationConfig: {
      temperature: 0.25,
      maxOutputTokens: 900,
    },
  };

  const res = await sendGeminiRequest(cleanKey, model, payload, 25000);
  if (res.ok) {
    return {
      ok: true,
      usedGemini: true,
      model,
      text: res.text,
    };
  }

  return {
    ok: false,
    usedGemini: false,
    model,
    errorCode: res.errorCode,
    errorMessage: res.message,
    text: fallback,
    offlineFallbackText: fallback,
  };
}
