import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CEMIG_NORMAS_REF_SECTIONS,
  buildCemigNormasSystemPrompt,
} from '../../data/cemigNormasRef';
import {
  askFieldTechnicalAssistant,
  buildLightweightServiceContext,
  clearGeminiByokConfig,
  loadGeminiByokConfig,
  resolveEffectiveGeminiMode,
  saveGeminiByokConfig,
  testGeminiConnection,
} from '../geminiAssistant';
import type { FieldPhoto, Project, SurveyPoint } from '../../types/models';

const NOW = '2026-12-26T18:00:00.000Z';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'svc-ai-01',
    name: 'OS 888 - Teste IA',
    municipality: 'Contagem - MG',
    concessionaire: 'CEMIG-D',
    specialProjects: { travessiaDerDnit: true, prordr: true },
    utmZone: 23,
    utmHemisphere: 'S',
    datum: 'SIRGAS 2000',
    centerLat: -19.93,
    centerLng: -44.05,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makePoint(id: string, code: string): SurveyPoint {
  return {
    id,
    projectId: 'svc-ai-01',
    code,
    sequenceNumber: 1,
    lat: -19.93,
    lng: -44.05,
    easting: 600000,
    northing: 7795000,
    utmZone: 23,
    utmHemisphere: 'S',
    elevation: 840,
    elevationSource: 'GNSS',
    accuracyM: 1,
    fixQuality: 'GNSS',
    status: 'EXISTENTE',
    poleType: 'CIRCULAR',
    poleHeightM: 11,
    poleLoadDaN: 300,
    structureBt: 'SI-1',
    notes: '',
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('Assistente Técnico de Campo (Gemini BYOK + Normas CEMIG)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearGeminiByokConfig();
  });

  it('cobre todas as 10 normas CEMIG obrigatórias no system prompt enxuto', () => {
    const norms = new Set(CEMIG_NORMAS_REF_SECTIONS.flatMap((s) => s.normas));
    for (const code of [
      'ND-2.1',
      'ND-2.9',
      'ND-2.10',
      'ND-2.13',
      'ND-3.1',
      'ND-3.5',
      'ND-4.15',
      'ND-5.1',
      'ND-5.2',
      'ND-5.3',
    ]) {
      expect(norms.has(code)).toBe(true);
    }

    const prompt = buildCemigNormasSystemPrompt();
    expect(prompt).toContain('300 m');
    expect(prompt).toContain('15 m');
    expect(prompt).toContain('20 m');
    expect(prompt).toContain('aterramento');
    expect(prompt.toLowerCase()).toContain('elos fusíveis');
  });

  it('persiste e carrega config BYOK (modelo editável e modo) no localStorage com padrão gemini-2.5-flash', () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    });

    expect(loadGeminiByokConfig('')).toEqual({
      apiKey: '',
      model: 'gemini-2.5-flash',
      mode: 'AUTO',
    });
    saveGeminiByokConfig({
      apiKey: 'AIza-test-key',
      model: 'gemini-3.5-flash',
      mode: 'VERTEX_EXPRESS',
    });
    expect(loadGeminiByokConfig('')).toEqual({
      apiKey: 'AIza-test-key',
      model: 'gemini-3.5-flash',
      mode: 'VERTEX_EXPRESS',
    });
    clearGeminiByokConfig();
    expect(loadGeminiByokConfig('')).toEqual({
      apiKey: '',
      model: 'gemini-2.5-flash',
      mode: 'AUTO',
    });
    expect(resolveEffectiveGeminiMode('AQ.abc', 'AUTO')).toBe('VERTEX_EXPRESS');
    expect(resolveEffectiveGeminiMode('AIza-abc', 'AUTO')).toBe('GEMINI_API');
    expect(resolveEffectiveGeminiMode('AIza-abc', 'VERTEX_EXPRESS')).toBe('VERTEX_EXPRESS');
    expect(resolveEffectiveGeminiMode('AQ.abc', 'GEMINI_API')).toBe('GEMINI_API');
  });

  it('gera resumo leve do serviço sem enviar fotos nem base64', () => {
    const photo: FieldPhoto = {
      id: 'ph-1',
      projectId: 'svc-ai-01',
      pointId: 'p1',
      fileName: 'PT-001.jpg',
      dataUrl: 'data:image/jpeg;base64,SUPER_HEAVY_BASE64_PAYLOAD',
      thumbnailDataUrl: 'data:image/jpeg;base64,THUMB_PAYLOAD',
      watermark: {
        projectName: 'OS 888',
        pointCode: 'PT-001',
        status: 'EXISTENTE',
        easting: 600000,
        northing: 7795000,
        utmZone: 23,
        utmHemisphere: 'S',
        elevation: 840,
        elevationSource: 'GNSS',
        lat: -19.93,
        lng: -44.05,
        accuracyM: 1,
        azimuthDeg: 0,
        capturedAt: NOW,
        notes: '',
      },
      createdAt: NOW,
    };

    const ctx = buildLightweightServiceContext({
      project: makeProject(),
      points: [makePoint('p1', 'PT-001')],
      photos: [photo],
    });
    expect(ctx).toContain('Contagem - MG');
    expect(ctx).toContain('Travessia DER/DNIT');
    expect(ctx).toContain('Auditor Pré-Fechamento');
    expect(ctx).not.toContain('data:image');
    expect(ctx).not.toContain('SUPER_HEAVY_BASE64_PAYLOAD');
  });

  it('seleciona endpoint Gemini API vs Vertex AI Express, trata 401/404/429 e nunca expõe a chave no erro', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'OK' }] } }],
        }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const okGemini = await testGeminiConnection('AIza-valid', 'gemini-3.5-flash', 'GEMINI_API');
    expect(okGemini.ok).toBe(true);
    expect(okGemini.resolvedMode).toBe('GEMINI_API');
    expect(okGemini.message).toMatch(/^Conexão OK • gemini-3\.5-flash \/ Gemini API \(\d+ ms\)$/);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('generativelanguage.googleapis.com');

    const okVertex = await testGeminiConnection('AIza-valid', 'gemini-3.5-pro', 'VERTEX_EXPRESS');
    expect(okVertex.ok).toBe(true);
    expect(okVertex.resolvedMode).toBe('VERTEX_EXPRESS');
    expect(okVertex.message).toMatch(/^Conexão OK • gemini-3\.5-pro \/ Vertex AI Express \(\d+ ms\)$/);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('aiplatform.googleapis.com');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ error: { message: 'Model not found for AIza-secret-123' } }),
      }),
    );
    const notFound = await testGeminiConnection('AIza-secret-123', 'gemini-inexistente', 'GEMINI_API');
    expect(notFound.ok).toBe(false);
    expect(notFound.errorCode).toBe('MODELO_INDISPONIVEL');
    expect(notFound.message).not.toContain('AIza-secret-123');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: async () => JSON.stringify({ error: { message: 'API_KEY_INVALID AIza-invalid' } }),
      }),
    );
    const badKey = await askFieldTechnicalAssistant({
      question: 'afastamento BT',
      apiKey: 'AIza-invalid',
      model: 'gemini-2.5-flash',
      includeServiceContext: false,
    });
    expect(badKey.ok).toBe(false);
    expect(badKey.errorCode).toBe('CHAVE_INVALIDA');
    expect(badKey.errorMessage).not.toContain('AIza-invalid');
    expect(badKey.offlineFallbackText).toBeTruthy();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: async () => JSON.stringify({ error: { message: 'RESOURCE_EXHAUSTED' } }),
      }),
    );
    const quota = await testGeminiConnection('AIza-quota', 'gemini-2.5-flash');
    expect(quota.ok).toBe(false);
    expect(quota.errorCode).toBe('COTA_ATINGIDA');

    const noKey = await askFieldTechnicalAssistant({
      question: 'vão máximo',
      apiKey: '',
      model: 'gemini-2.5-flash',
      includeServiceContext: false,
    });
    expect(noKey.ok).toBe(false);
    expect(noKey.errorCode).toBe('SEM_CHAVE');
  });
});
