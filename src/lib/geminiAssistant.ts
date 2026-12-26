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

export type GeminiApiMode = 'AUTO' | 'GEMINI_API' | 'VERTEX_EXPRESS';

export type GeminiAssistantModel = string;

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

export const GEMINI_ASSISTANT_MODELS: Array<{
  id: string;
  label: string;
}> = [
  { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Padrão • Rápido e econômico)' },
  { id: 'gemini-2.5-flash-lite', label: 'gemini-2.5-flash-lite (Ultra-rápido)' },
  { id: 'gemini-2.5-pro', label: 'gemini-2.5-pro (Análise aprofundada)' },
  { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash (Nova geração • Rápido)' },
  { id: 'gemini-3.5-pro', label: 'gemini-3.5-pro (Nova geração • Avançado)' },
  { id: 'gemini-2.0-flash', label: 'gemini-2.0-flash (Compatibilidade)' },
];

export interface GeminiByokConfig {
  apiKey: string;
  model: string;
  mode: GeminiApiMode;
}

const VALID_MODES = new Set<GeminiApiMode>(['AUTO', 'GEMINI_API', 'VERTEX_EXPRESS']);

function normalizeMode(raw?: string): GeminiApiMode {
  if (raw && VALID_MODES.has(raw as GeminiApiMode)) {
    return raw as GeminiApiMode;
  }
  return 'AUTO';
}

function normalizeModel(raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/\s+/g, '');
  return trimmed || DEFAULT_GEMINI_MODEL;
}

export function resolveEffectiveGeminiMode(
  apiKey: string,
  mode: GeminiApiMode = 'AUTO',
): 'GEMINI_API' | 'VERTEX_EXPRESS' {
  if (mode === 'GEMINI_API' || mode === 'VERTEX_EXPRESS') {
    return mode;
  }
  return apiKey.trim().startsWith('AQ.') ? 'VERTEX_EXPRESS' : 'GEMINI_API';
}

export function formatGeminiModeLabel(
  resolved: 'GEMINI_API' | 'VERTEX_EXPRESS',
): string {
  return resolved === 'VERTEX_EXPRESS' ? 'Vertex AI Express' : 'Gemini API';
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
          mode: normalizeMode(parsed.mode),
        };
      }
    }
  } catch {
    // Ignore storage errors cleanly
  }
  return {
    apiKey: (fallbackKey ?? '').trim(),
    model: DEFAULT_GEMINI_MODEL,
    mode: 'AUTO',
  };
}

export function saveGeminiByokConfig(config: GeminiByokConfig): void {
  const normalized: GeminiByokConfig = {
    apiKey: (config.apiKey ?? '').trim(),
    model: normalizeModel(config.model),
    mode: normalizeMode(config.mode),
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
  model: string;
  resolvedMode: 'GEMINI_API' | 'VERTEX_EXPRESS';
  message: string;
  errorCode?: GeminiErrorCode;
}

export interface GeminiAssistantAnswer {
  ok: boolean;
  text: string;
  usedGemini: boolean;
  model: string;
  errorCode?: GeminiErrorCode;
  errorMessage?: string;
  offlineFallbackText?: string;
}

function sanitizeErrorText(text: string, apiKey: string): string {
  const cleanKey = apiKey.trim();
  if (!cleanKey) return text;
  const encodedKey = encodeURIComponent(cleanKey);
  return text.split(cleanKey).join('[CHAVE]').split(encodedKey).join('[CHAVE]');
}

function buildModelEndpoint(
  apiKey: string,
  model: string,
  mode: GeminiApiMode = 'AUTO',
): { endpoint: string; resolvedMode: 'GEMINI_API' | 'VERTEX_EXPRESS' } {
  const cleanModel = normalizeModel(model);
  const encoded = encodeURIComponent(apiKey.trim());
  const isNative = Capacitor.isNativePlatform();
  const useLocalProxy =
    !isNative &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  const resolvedMode = resolveEffectiveGeminiMode(apiKey, mode);
  if (resolvedMode === 'VERTEX_EXPRESS') {
    const base = useLocalProxy ? '/api/vertex-ai' : 'https://aiplatform.googleapis.com';
    return {
      resolvedMode,
      endpoint: `${base}/v1/publishers/google/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encoded}`,
    };
  }
  const base = useLocalProxy ? '/api/gemini-ai' : 'https://generativelanguage.googleapis.com';
  return {
    resolvedMode,
    endpoint: `${base}/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encoded}`,
  };
}

function classifyHttpError(
  status: number,
  rawBody: string,
  cleanModel: string,
  resolvedMode: 'GEMINI_API' | 'VERTEX_EXPRESS',
): { code: GeminiErrorCode; message: string } {
  const lower = rawBody.toLowerCase();
  const modeLabel = formatGeminiModeLabel(resolvedMode);
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      code: 'COTA_ATINGIDA',
      message: `Cota atingida em ${modeLabel} (HTTP 429). Aguarde ou verifique o limite da chave.`,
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
      message: `Chave inválida ou sem permissão em ${modeLabel} (HTTP ${status}). Verifique a chave e o modo.`,
    };
  }
  if (status === 404 || lower.includes('not found')) {
    return {
      code: 'MODELO_INDISPONIVEL',
      message: `Modelo "${cleanModel}" não encontrado em ${modeLabel} (HTTP 404). Verifique o nome do modelo.`,
    };
  }
  return {
    code: 'ERRO_API',
    message: `Erro na API ${modeLabel} (HTTP ${status}). Tente novamente.`,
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
  model: string,
  payload: Record<string, unknown>,
  timeoutMs = 20000,
  mode: GeminiApiMode = 'AUTO',
): Promise<
  | { ok: true; text: string; resolvedMode: 'GEMINI_API' | 'VERTEX_EXPRESS'; model: string }
  | {
      ok: false;
      errorCode: GeminiErrorCode;
      message: string;
      resolvedMode: 'GEMINI_API' | 'VERTEX_EXPRESS';
      model: string;
    }
> {
  const cleanKey = apiKey.trim();
  const cleanModel = normalizeModel(model);
  const resolvedMode = resolveEffectiveGeminiMode(cleanKey, mode);

  if (!cleanKey) {
    return {
      ok: false,
      errorCode: 'SEM_CHAVE',
      resolvedMode,
      model: cleanModel,
      message: 'Nenhuma Gemini API Key configurada. Informe sua chave em "Configurar IA".',
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      errorCode: 'SEM_INTERNET',
      resolvedMode,
      model: cleanModel,
      message: 'Sem conexão com a internet no momento.',
    };
  }

  const { endpoint } = buildModelEndpoint(cleanKey, cleanModel, mode);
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
      const classified = classifyHttpError(status, rawText, cleanModel, resolvedMode);
      return {
        ok: false,
        errorCode: classified.code,
        resolvedMode,
        model: cleanModel,
        message: sanitizeErrorText(classified.message, cleanKey),
      };
    }

    const aiText = parsed?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!aiText) {
      return {
        ok: false,
        errorCode: 'ERRO_API',
        resolvedMode,
        model: cleanModel,
        message: 'A API respondeu sem texto útil. Reformule a pergunta e tente novamente.',
      };
    }

    return { ok: true, text: aiText, resolvedMode, model: cleanModel };
  } catch (err) {
    const msg = sanitizeErrorText(
      err instanceof Error ? err.message : String(err ?? ''),
      cleanKey,
    );
    if (msg.toLowerCase().includes('abort') || msg.toLowerCase().includes('timeout')) {
      return {
        ok: false,
        errorCode: 'SEM_INTERNET',
        resolvedMode,
        model: cleanModel,
        message: 'Tempo esgotado ao contatar a API. Verifique sua conexão.',
      };
    }
    return {
      ok: false,
      errorCode: 'SEM_INTERNET',
      resolvedMode,
      model: cleanModel,
      message: 'Falha de rede ou sem internet ao acessar a API.',
    };
  }
}

export async function testGeminiConnection(
  apiKey: string,
  model: string = DEFAULT_GEMINI_MODEL,
  mode: GeminiApiMode = 'AUTO',
): Promise<GeminiConnectionTestResult> {
  const cleanModel = normalizeModel(model);
  const started = Date.now();
  const res = await sendGeminiRequest(
    apiKey,
    cleanModel,
    {
      contents: [{ role: 'user', parts: [{ text: 'Responda apenas OK.' }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 16 },
    },
    12000,
    mode,
  );
  const latencyMs = Math.max(1, Date.now() - started);
  const modeLabel = formatGeminiModeLabel(res.resolvedMode);
  if (res.ok) {
    return {
      ok: true,
      latencyMs,
      model: res.model,
      resolvedMode: res.resolvedMode,
      message: `Conexão OK • ${res.model} / ${modeLabel} (${latencyMs} ms)`,
    };
  }
  return {
    ok: false,
    latencyMs,
    model: res.model,
    resolvedMode: res.resolvedMode,
    errorCode: res.errorCode,
    message: sanitizeErrorText(res.message, apiKey),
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
  model: string;
  mode?: GeminiApiMode;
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
    mode = 'AUTO',
    includeServiceContext,
    serviceContext,
  } = input;

  const cleanModel = normalizeModel(model);
  const fallback = searchLocalNormasFallback(question);
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return {
      ok: false,
      usedGemini: false,
      model: cleanModel,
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

  const res = await sendGeminiRequest(cleanKey, cleanModel, payload, 25000, mode);
  if (res.ok) {
    return {
      ok: true,
      usedGemini: true,
      model: res.model,
      text: res.text,
    };
  }

  return {
    ok: false,
    usedGemini: false,
    model: res.model,
    errorCode: res.errorCode,
    errorMessage: res.message,
    text: fallback,
    offlineFallbackText: fallback,
  };
}
