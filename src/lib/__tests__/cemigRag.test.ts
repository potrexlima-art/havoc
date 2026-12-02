import { describe, expect, it } from 'vitest';
import {
  analyzeTreePhoto,
  askCemigAssistant,
  buildGeminiEndpoints,
  searchCemigKnowledge,
} from '../cemigRag';

describe('cemigRag (Offline RAG CEMIG ND 4.5 / 3.2 / 2.7 / 5.1 & Tree AI)', () => {
  it('retrieves ND 3.2 color coding for red/blue/green poles', () => {
    const hits = searchCemigKnowledge('cores vermelho azul verde croqui implantar retirar');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].normCode).toBe('ND 3.2');
    expect(hits[0].excerpt).toContain('VERMELHO');
  });

  it('retrieves ND 4.5 for LED street lighting and ND 5.1/5.2 for service drops', async () => {
    const ipRes = await askCemigAssistant(
      'Qual potência de luminária LED usar na ND 4.5?',
      { pointsCount: 3 },
    );
    expect(ipRes.usedGemini).toBe(false);
    expect(ipRes.citations[0].normCode).toBe('ND 4.5');

    const ramalRes = await askCemigAssistant(
      'Altura mínima do ramal de entrada cruzando rua na ND 5.1',
      { pointsCount: 3 },
    );
    expect(ramalRes.citations[0].normCode).toBe('ND 5.1 / 5.2');
    expect(ramalRes.text).toContain('5,50 m');
  });

  it('analyzes tree photos with offline heuristic fallback and recommends pruning severity', async () => {
    const res = await analyzeTreePhoto('data:image/jpeg;base64,/9j/4AAQ', undefined, 'Ficus grande tocando MT');
    expect(res.popularName).toContain('Ficus');
    expect(res.scientificName).toBe('Ficus benjamina');
    expect(res.treeSize).toBe('GRANDE');
    expect(res.networkContactRisk).toBe('CONTATO_MT');
    expect(res.recommendedPruningType).toBe('PESADA');
  });

  it('routes AQ.* keys to Vertex AI Express first and AIza* keys to AI Studio first', () => {
    const vertexFirst = buildGeminiEndpoints('AQ.dummyVertexKey');
    expect(vertexFirst[0]).toContain('aiplatform.googleapis.com');
    expect(vertexFirst[vertexFirst.length - 1]).toContain('generativelanguage.googleapis.com');

    const studioFirst = buildGeminiEndpoints('AIzaDummyStudioKey');
    expect(studioFirst[0]).toContain('generativelanguage.googleapis.com');
    expect(studioFirst[studioFirst.length - 1]).toContain('aiplatform.googleapis.com');

    const localProxy = buildGeminiEndpoints('AQ.dummyVertexKey', {
      useLocalProxy: true,
    });
    expect(localProxy[0].startsWith('/api/vertex-ai/')).toBe(true);
  });
});
