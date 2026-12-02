import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { CEMIG_KNOWLEDGE_BASE, type CemigKnowledgeChunk } from './cemigKnowledge';
import type {
  FenceAiAnalysis,
  FenceType,
  PoleAiAnalysis,
  PoleType,
  Project,
  PruningSeverity,
  RagCitation,
  SurveyPoint,
  TreeAiAnalysis,
} from '../types/models';

function normalizePt(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9/\-\s.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOPWORDS = new Set([
  'a', 'o', 'e', 'de', 'da', 'do', 'das', 'dos', 'em', 'na', 'no', 'nas', 'nos',
  'para', 'por', 'com', 'sem', 'um', 'uma', 'que', 'qual', 'quais', 'como', 'onde',
  'sobre', 'entre', 'ate', 'ou', 'se', 'ao', 'aos', 'as', 'os', 'um', 'ser', 'ter',
]);

function tokenize(text: string): string[] {
  return normalizePt(text)
    .split(' ')
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

export function searchCemigKnowledge(
  query: string,
  topK = 4,
): RagCitation[] {
  const normQuery = normalizePt(query);
  const tokens = tokenize(query);

  if (tokens.length === 0) {
    return CEMIG_KNOWLEDGE_BASE.slice(0, topK).map((c) => ({
      normCode: c.normCode,
      section: c.section,
      title: c.title,
      excerpt: c.content,
    }));
  }

  const scored = CEMIG_KNOWLEDGE_BASE.map((chunk: CemigKnowledgeChunk) => {
    let score = 0;
    const normTitle = normalizePt(chunk.title);
    const normContent = normalizePt(chunk.content);
    const normNorm = normalizePt(chunk.normCode);
    const normKeywords = chunk.keywords.map(normalizePt);

    // Exact norm boost (e.g. "nd 4.5", "nd 3.2", "nd 2.7", "nd 5.1")
    if (normQuery.includes(normNorm.split('/')[0].trim())) score += 8;
    if (normQuery.includes('5.2') && normNorm.includes('5.2')) score += 8;

    for (const tok of tokens) {
      if (normKeywords.some((kw) => kw === tok || kw.includes(tok))) {
        score += 4.5;
      }
      if (normTitle.includes(tok)) {
        score += 3;
      }
      if (normContent.includes(tok)) {
        score += 1.5;
      }
    }

    return { chunk, score };
  });

  scored.sort((a, b) => b.score - a.score);

  const hits = scored.filter((s) => s.score > 0).slice(0, topK);
  const selected =
    hits.length > 0 ? hits : scored.slice(0, Math.min(2, topK));

  return selected.map(({ chunk }) => ({
    normCode: chunk.normCode,
    section: chunk.section,
    title: chunk.title,
    excerpt: chunk.content,
  }));
}

export function getEnvGeminiApiKey(): string {
  try {
    return (import.meta.env?.VITE_GEMINI_API_KEY ?? '').trim();
  } catch {
    return '';
  }
}

const GEMINI_FLASH_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'] as const;

export function buildGeminiEndpoints(
  apiKey: string,
  options?: { useLocalProxy?: boolean },
): string[] {
  const encoded = encodeURIComponent(apiKey.trim());
  const vertexBase = options?.useLocalProxy
    ? '/api/vertex-ai'
    : 'https://aiplatform.googleapis.com';
  const studioBase = options?.useLocalProxy
    ? '/api/gemini-ai'
    : 'https://generativelanguage.googleapis.com';

  const vertexEndpoints = GEMINI_FLASH_MODELS.map(
    (model) =>
      `${vertexBase}/v1/publishers/google/models/${model}:generateContent?key=${encoded}`,
  );
  const studioEndpoints = GEMINI_FLASH_MODELS.map(
    (model) =>
      `${studioBase}/v1beta/models/${model}:generateContent?key=${encoded}`,
  );
  return apiKey.trim().startsWith('AQ.')
    ? [...vertexEndpoints, ...studioEndpoints]
    : [...studioEndpoints, ...vertexEndpoints];
}

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
  }>;
}

async function callGeminiContent(
  apiKey: string,
  parts: Array<Record<string, unknown>>,
  generationConfig: Record<string, unknown>,
): Promise<string | null> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) return null;

  const isNative = Capacitor.isNativePlatform();
  const useLocalProxy =
    !isNative &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  const payload = {
    contents: [{ role: 'user', parts }],
    generationConfig,
  };

  for (const endpoint of buildGeminiEndpoints(cleanKey, {
    useLocalProxy: isNative ? false : useLocalProxy,
  })) {
    try {
      let data: GeminiGenerateResponse | null = null;
      if (isNative) {
        const res = await CapacitorHttp.post({
          url: endpoint,
          headers: { 'Content-Type': 'application/json' },
          data: payload,
        });
        if (res.status < 200 || res.status >= 300) continue;
        data =
          typeof res.data === 'string'
            ? (JSON.parse(res.data) as GeminiGenerateResponse)
            : (res.data as GeminiGenerateResponse);
      } else {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) continue;
        data = (await res.json()) as GeminiGenerateResponse;
      }

      const aiText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (aiText) return aiText;
    } catch {
      // Try next endpoint / fallback transparently
    }
  }
  return null;
}

export interface AssistantContextSummary {
  project?: Project;
  pointsCount: number;
  selectedPoint?: SurveyPoint;
}

export interface AssistantAnswer {
  text: string;
  citations: RagCitation[];
  usedGemini: boolean;
}

export async function askCemigAssistant(
  question: string,
  context: AssistantContextSummary,
  geminiApiKey?: string,
): Promise<AssistantAnswer> {
  const citations = searchCemigKnowledge(question, 4);

  const apiKey = geminiApiKey?.trim();
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  if (apiKey && isOnline) {
    try {
      const ragText = citations
        .map(
          (c, idx) =>
            `[${idx + 1}] ${c.normCode} (${c.section}) - ${c.title}:\n${c.excerpt}`,
        )
        .join('\n\n');

      const fieldCtx = context.project
        ? `Projeto ativo: ${context.project.name} (${context.project.municipality}, ${context.pointsCount} pontos levantados).` +
          (context.selectedPoint
            ? ` Ponto selecionado: ${context.selectedPoint.code} (${context.selectedPoint.status}, poste ${context.selectedPoint.poleType} ${context.selectedPoint.poleHeightM ?? '?'}m/${context.selectedPoint.poleLoadDaN ?? '?'}daN, MT=${context.selectedPoint.structureMt ?? '-'}, BT=${context.selectedPoint.structureBt ?? '-'}).`
            : '')
        : '';

      const prompt = `Você é o Assistente Técnico de Campo do aplicativo Havoc, especialista em Topografia de Redes e Normas de Distribuição (CEMIG ND 2.7, ND 3.1, ND 3.2, ND 4.5, ND 5.1, ND 5.2, ND 5.3, ABNT NBR 15688, NBR 5410 e NR-10).
Esta é uma CONSULTA TÉCNICA: responda apenas na conversa, sem criar ou alterar pontos no mapa.
Responda de forma clara, objetiva, prática e técnica em Português (BR) para uso em campo, citando explicitamente as normas aplicáveis e os valores numéricos (afastamentos, alturas, engastamento, esforços, faixas). Quando um valor depender da revisão vigente da norma, avise o usuário para confirmar.

${fieldCtx}

TRECHOS RECUPERADOS DA BASE NORMATIVA (RAG):
${ragText}

PERGUNTA DO USUÁRIO:
${question}`;

      const aiText = await callGeminiContent(
        apiKey,
        [{ text: prompt }],
        { temperature: 0.2, maxOutputTokens: 700 },
      );
      if (aiText) {
        return { text: aiText, citations, usedGemini: true };
      }
    } catch {
      // Fallback transparently to offline RAG synthesis
    }
  }

  // 100% Offline RAG synthesis
  const primary = citations[0];
  const secondary = citations[1];

  const lines: string[] = [
    `Consulta offline às Normas CEMIG (${citations.map((c) => c.normCode).filter((v, i, a) => a.indexOf(v) === i).join(' • ')}):`,
    '',
    `**${primary.normCode} — ${primary.title}** (${primary.section}):`,
    primary.excerpt,
  ];

  if (secondary) {
    lines.push(
      '',
      `**Complemento (${secondary.normCode} — ${secondary.title}):**`,
      secondary.excerpt,
    );
  }

  if (context.selectedPoint) {
    lines.push(
      '',
      `_Contexto do ponto ativo ${context.selectedPoint.code}: ${context.selectedPoint.status}, ${context.selectedPoint.poleHeightM ?? '--'}/${context.selectedPoint.poleLoadDaN ?? '--'}, MT ${context.selectedPoint.structureMt ?? '--'}._`,
    );
  }

  return {
    text: lines.join('\n'),
    citations,
    usedGemini: false,
  };
}

function parseDataUrlBase64(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

export async function analyzePolePhoto(
  imageDataUrl: string,
  geminiApiKey?: string,
  hintNotes?: string,
): Promise<PoleAiAnalysis> {
  const apiKey = geminiApiKey?.trim();
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const parsed = parseDataUrlBase64(imageDataUrl);

  if (apiKey && isOnline && parsed) {
    try {
      const prompt = `Analise esta foto de poste de rede elétrica / iluminação pública segundo o padrão CEMIG (ND 2.7, ND 3.2, ND 4.5).
Retorne APENAS um JSON válido (sem markdown) com exatamente estes campos:
{
  "poleType": "CIRCULAR" | "DUPLO_T" | "MADEIRA" | "METALICO" | "FIBRA",
  "poleHeightM": number (ex: 10, 11, 12, 13),
  "poleLoadDaN": number (ex: 150, 300, 400, 600, 1000),
  "crossarm": string (descrição curta ex: "Cruzeta 2,40m simples" ou "Sem cruzeta / Compacta"),
  "transformerKva": number | null,
  "luminaire": string | null (ex: "LED 150W em braço curvo 2m"),
  "suggestedStructureMt": string (ex: "N1", "N2", "N4", "CE1", "CE3"),
  "suggestedStructureBt": string (ex: "SI-1", "SI-3", "SI-4"),
  "observations": string (resumo técnico objetivo em português),
  "confidence": "ALTA" | "MEDIA" | "BAIXA"
}`;

      const rawText = await callGeminiContent(
        apiKey,
        [
          { text: prompt },
          {
            inlineData: {
              mimeType: parsed.mimeType,
              data: parsed.data,
            },
          },
        ],
        {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      );

      if (rawText) {
        const clean = rawText
          .replace(/```json/gi, '')
          .replace(/```/g, '')
          .trim();
        const obj = JSON.parse(clean) as Partial<PoleAiAnalysis>;
        return {
          poleType: (obj.poleType as PoleType) || 'CIRCULAR',
          poleHeightM: obj.poleHeightM ?? 11,
          poleLoadDaN: obj.poleLoadDaN ?? 300,
          crossarm: obj.crossarm ?? 'Cruzeta metálica/concreto 2,40 m',
          transformerKva: obj.transformerKva ?? undefined,
          luminaire: obj.luminaire ?? undefined,
          suggestedStructureMt: obj.suggestedStructureMt ?? 'N1',
          suggestedStructureBt: obj.suggestedStructureBt ?? 'SI-1',
          observations:
            obj.observations ||
            'Identificação automática via Gemini Vision concluída.',
          confidence: obj.confidence ?? 'ALTA',
          source: 'GEMINI_VISION',
          analyzedAt: new Date().toISOString(),
        };
      }
    } catch {
      // Fallback to local heuristic analyzer
    }
  }

  // Local offline heuristic classifier (uses image metadata / field notes if present)
  const hint = normalizePt(hintNotes || '');
  const isDt = hint.includes('duplo t') || hint.includes('dt');
  const isTrafo = hint.includes('trafo') || hint.includes('transformador');
  const isCompact = hint.includes('compacta') || hint.includes('ce');

  return {
    poleType: isDt ? 'DUPLO_T' : 'CIRCULAR',
    poleHeightM: isTrafo ? 12 : 11,
    poleLoadDaN: isTrafo ? 600 : 300,
    crossarm: isCompact
      ? 'Suporte C/L Rede Compacta 15 kV'
      : 'Cruzeta simétrica 2,40 m (3 isoladores de pino)',
    transformerKva: isTrafo ? 75 : undefined,
    luminaire: 'Luminária pública LED com braço curvo (ND 4.5)',
    suggestedStructureMt: isCompact ? 'CE1' : isTrafo ? 'N4' : 'N1',
    suggestedStructureBt: isTrafo ? 'SI-4' : 'SI-1',
    observations:
      'Análise assistida em modo OFFLINE (heurística local CEMIG). Para visão computacional neural automática em fotos arbitrárias, configure sua chave Gemini API em Config.',
    confidence: 'MEDIA',
    source: 'LOCAL_HEURISTIC',
    analyzedAt: new Date().toISOString(),
  };
}

export async function analyzeTreePhoto(
  imageDataUrl: string,
  geminiApiKey?: string,
  hintNotes?: string,
): Promise<TreeAiAnalysis> {
  const apiKey = geminiApiKey?.trim();
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const parsed = parseDataUrlBase64(imageDataUrl);

  if (apiKey && isOnline && parsed) {
    try {
      const prompt = `Você é um Engenheiro Florestal e Especialista em Redes de Distribuição CEMIG (faixa de segurança BT/MT).
Analise esta foto de árvore próxima à rede elétrica aérea urbana e retorne APENAS um JSON válido (sem markdown) com estes campos:
{
  "popularName": string (ex: "Sibipiruna", "Oiti", "Ficus", "Ipê-amarelo", "Mangueira", "Pata-de-vaca"),
  "scientificName": string (ex: "Cenostigma pluviosum" ou "Licania tomentosa"),
  "treeSize": "PEQUENO" | "MEDIO" | "GRANDE",
  "estimatedHeightM": number (altura total estimada da árvore em metros, ex: 7.5),
  "networkContactRisk": "SEM_CONTATO" | "PROXIMO_BT" | "CONTATO_BT" | "PROXIMO_MT" | "CONTATO_MT",
  "suggestedDistanceMtM": number (distância estimada da copa até a rede MT em metros, ex: 0.8),
  "suggestedDistanceBtM": number (distância estimada da copa até a rede BT em metros, ex: 0.3),
  "recommendedPruningType": "LEVE" | "PESADA" | "SUPRESSAO",
  "riskSummary": string (resumo objetivo do risco à rede BT/MT e recomendação de poda conforme faixa de segurança CEMIG),
  "confidence": "ALTA" | "MEDIA" | "BAIXA"
}`;

      const rawText = await callGeminiContent(
        apiKey,
        [
          { text: prompt },
          {
            inlineData: {
              mimeType: parsed.mimeType,
              data: parsed.data,
            },
          },
        ],
        {
          temperature: 0.15,
          responseMimeType: 'application/json',
        },
      );

      if (rawText) {
        const clean = rawText
          .replace(/```json/gi, '')
          .replace(/```/g, '')
          .trim();
        const obj = JSON.parse(clean) as Partial<TreeAiAnalysis>;
        const size =
          obj.treeSize === 'PEQUENO' ||
          obj.treeSize === 'MEDIO' ||
          obj.treeSize === 'GRANDE'
            ? obj.treeSize
            : 'MEDIO';
        const pruning: PruningSeverity =
          obj.recommendedPruningType === 'LEVE' ||
          obj.recommendedPruningType === 'PESADA' ||
          obj.recommendedPruningType === 'SUPRESSAO'
            ? obj.recommendedPruningType
            : 'PESADA';

        return {
          popularName: obj.popularName || 'Árvore Urbana',
          scientificName: obj.scientificName || 'Espécie a confirmar',
          treeSize: size,
          estimatedHeightM: Number(obj.estimatedHeightM ?? 8.5),
          networkContactRisk: obj.networkContactRisk || 'PROXIMO_BT',
          suggestedDistanceMtM: Number(obj.suggestedDistanceMtM ?? 1.2),
          suggestedDistanceBtM: Number(obj.suggestedDistanceBtM ?? 0.4),
          recommendedPruningType: pruning,
          riskSummary:
            obj.riskSummary ||
            'Identificação arbórea e análise de proximidade à rede concluídas via Gemini Vision.',
          confidence: obj.confidence || 'ALTA',
          source: 'GEMINI_VISION',
          analyzedAt: new Date().toISOString(),
        };
      }
    } catch {
      // Fallback transparently to offline heuristic
    }
  }

  // Offline / Local Heuristic Fallback
  const hint = normalizePt(hintNotes || '');
  const isLarge =
    hint.includes('grande') || hint.includes('ficus') || hint.includes('mangueira');
  const isMtTouch = hint.includes('mt') || hint.includes('alta');

  return {
    popularName: hint.includes('oiti')
      ? 'Oiti'
      : hint.includes('ipe')
        ? 'Ipê-amarelo'
        : hint.includes('ficus')
          ? 'Ficus Benjamina'
          : 'Sibipiruna',
    scientificName: hint.includes('oiti')
      ? 'Licania tomentosa'
      : hint.includes('ipe')
        ? 'Handroanthus chrysotrichus'
        : hint.includes('ficus')
          ? 'Ficus benjamina'
          : 'Cenostigma pluviosum',
    treeSize: isLarge ? 'GRANDE' : 'MEDIO',
    estimatedHeightM: isLarge ? 12.0 : 8.5,
    networkContactRisk: isMtTouch ? 'CONTATO_MT' : 'CONTATO_BT',
    suggestedDistanceMtM: isMtTouch ? 0.4 : 1.1,
    suggestedDistanceBtM: 0.2,
    recommendedPruningType: isMtTouch || isLarge ? 'PESADA' : 'LEVE',
    riskSummary:
      'Análise assistida em modo OFFLINE (heurística local). Galhos próximos/tocando a rede BT e faixa de segurança MT — recomendada poda de rebaixamento/abertura em "V". Para visão neural Gemini, configure a chave API em RTK & Config.',
    confidence: 'MEDIA',
    source: 'LOCAL_HEURISTIC',
    analyzedAt: new Date().toISOString(),
  };
}

export async function analyzeFencePhoto(
  imageDataUrl: string,
  geminiApiKey?: string,
  hintNotes?: string,
): Promise<FenceAiAnalysis> {
  const apiKey = geminiApiKey?.trim();
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const parsed = parseDataUrlBase64(imageDataUrl);

  if (apiKey && isOnline && parsed) {
    try {
      const prompt = `Você é um Engenheiro Eletricista / Topógrafo especialista em faixas de servidão e simbologia padrão CEMIG.
Analise esta foto de cerca rural/urbana e retorne APENAS um JSON válido (sem markdown) com estes campos:
{
  "fenceType": "FAF" | "FAL" ("FAF" se arame farpado, "FAL" se arame liso),
  "wireCount": number (quantidade estimada de fios/arames horizontais da cerca, ex: 4, 5, 6, 8),
  "observations": string (descrição técnica breve em português: tipo de arame, nº de fios, estado de conservação),
  "confidence": "ALTA" | "MEDIA" | "BAIXA"
}`;

      const rawText = await callGeminiContent(
        apiKey,
        [
          { text: prompt },
          {
            inlineData: {
              mimeType: parsed.mimeType,
              data: parsed.data,
            },
          },
        ],
        {
          temperature: 0.15,
          responseMimeType: 'application/json',
        },
      );

      if (rawText) {
        const clean = rawText
          .replace(/```json/gi, '')
          .replace(/```/g, '')
          .trim();
        const obj = JSON.parse(clean) as Partial<FenceAiAnalysis>;
        const fenceType: FenceType = obj.fenceType === 'FAL' ? 'FAL' : 'FAF';
        const wireCount = Math.max(
          1,
          Math.min(20, Math.round(Number(obj.wireCount ?? (fenceType === 'FAF' ? 5 : 4)))),
        );
        return {
          fenceType,
          wireCount,
          label: `${wireCount}${fenceType}`,
          observations:
            obj.observations ||
            `Identificada cerca padrão CEMIG ${wireCount}${fenceType} via Gemini Vision.`,
          confidence: obj.confidence || 'ALTA',
          source: 'GEMINI_VISION',
          analyzedAt: new Date().toISOString(),
        };
      }
    } catch {
      // Fallback transparently to offline heuristic
    }
  }

  const hint = normalizePt(hintNotes || '');
  const fenceType: FenceType =
    hint.includes('liso') || /\bfal\b/.test(hint) ? 'FAL' : 'FAF';
  const wireMatch = hint.match(/(\d{1,2})\s*(?:fios?|arames?|faf|fal)/);
  const wireCount = wireMatch
    ? Math.max(1, Math.min(20, Number(wireMatch[1])))
    : fenceType === 'FAF'
      ? 5
      : 4;

  return {
    fenceType,
    wireCount,
    label: `${wireCount}${fenceType}`,
    observations: `Análise assistida OFFLINE: cerca ${fenceType === 'FAF' ? 'de arame farpado' : 'de arame liso'} com ${wireCount} fios (${wireCount}${fenceType}).`,
    confidence: 'MEDIA',
    source: 'LOCAL_HEURISTIC',
    analyzedAt: new Date().toISOString(),
  };
}
