/**
 * Base local enxuta de referência rápida das normas CEMIG para o Assistente Técnico de Campo.
 * Para atualizar valores ou incluir novas revisões oficiais, edite apenas este arquivo.
 *
 * Normas cobertas: ND-2.1, ND-2.9, ND-2.10, ND-2.13, ND-3.1, ND-3.5, ND-4.15, ND-5.1, ND-5.2, ND-5.3.
 */

export interface CemigNormaRefSection {
  id: string;
  normas: string[];
  titulo: string;
  capituloRef: string;
  conteudo: string;
}

export const CEMIG_NORMAS_REF_SECTIONS: CemigNormaRefSection[] = [
  {
    id: 'afastamentos-solo',
    normas: ['ND-2.1', 'ND-3.1', 'ND-3.5'],
    titulo: 'Afastamentos mínimos solo–condutor',
    capituloRef: 'ND-3.1 / ND-2.1 — Critérios de Afastamentos Verticais (ref. NBR 15688)',
    conteudo: [
      '- Ruas e avenidas urbanas (tráfego de veículos): BT >= 5,50 m | MT (13,8/24,2/34,5 kV) >= 6,00 m.',
      '- Entradas de prédios, garagens e locais acessíveis a veículos pesados: BT >= 4,50 m (ramal >= 4,00 m em casos específicos ND-5.1) | MT >= 6,00 m.',
      '- Rodovias (DER-MG / DNIT) e estradas vicinais principais: BT >= 7,00 m | MT >= 7,00 m (confirmar exigência específica da concessionária/órgão da rodovia).',
      '- Áreas rurais / lavouras / circulação de máquinas agrícolas: BT >= 6,00 m | MT >= 6,00 m (6,50 m a 7,00 m quando houver colheitadeiras altas).',
      '- Ferrovias (não eletrificadas): verificar gabarito ferroviário — referência típica >= 9,00 m acima do topo do trilho (sempre confirmar com a concessionária ferroviária).',
      '- Locais exclusivos de pedestres / passeios: BT isolada >= 3,50 m | MT >= 5,50 m.',
    ].join('\n'),
  },
  {
    id: 'afastamentos-edificacao',
    normas: ['ND-2.1', 'ND-3.1', 'ND-5.1'],
    titulo: 'Afastamentos mínimos condutor–edificação',
    capituloRef: 'ND-3.1 / ND-2.1 — Proximidade de Edificações (ref. NBR 15688 / NR-10)',
    conteudo: [
      '- BT (multiplexada / isolada): horizontal >= 0,50 m (janelas/sacadas: >= 1,20 m quando acessível); vertical sobre telhados/terraços >= 2,50 m (lajes acessíveis) ou >= 1,50 m (telhado inclinado não acessível).',
      '- MT convencional nua (13,8 kV / 24,2 kV): horizontal >= 1,50 m (paredes sem abertura >= 1,00 m; janelas, sacadas e terraços >= 1,50 m a 2,00 m); vertical sobre telhados >= 3,00 m (laje/terraço acessível >= 3,50 m).',
      '- MT compacta protegida (15 kV / 24,2 kV com espaçadores): reduz balanço e risco, mantendo referência horizontal >= 1,00 m a 1,20 m e vertical >= 2,50 m a 3,00 m.',
      '- Soluções usuais em campo para invasão de afastamento: estrutura beco (B1–B4 / CEB), rede compacta, deslocamento de poste ou isolamento provisório (verificar aprovação da engenharia CEMIG).',
    ].join('\n'),
  },
  {
    id: 'vaos-estruturas',
    normas: ['ND-2.1', 'ND-2.9', 'ND-2.10', 'ND-2.13', 'ND-3.1'],
    titulo: 'Vãos máximos, estruturas e engastamento',
    capituloRef: 'ND-2.1 / ND-2.9 / ND-2.10 / ND-2.13 / ND-3.1 — Estruturas Padronizadas',
    conteudo: [
      '- Estruturas MT convencional (ND-2.1 / ND-3.1): N1 (tangente/ângulo leve até ~6°), N2 (ângulo médio 6°–30°), N3 (fim de rede / ancoragem simples), N4 (dupla ancoragem / ângulo > 30°). Variantes: M (meio-beco), B (beco), U (triangular/especial).',
      '- Estruturas BT (ND-2.1 / ND-3.1): S1–S4 (convencional com roldana), SI-1 a SI-4 (secundária multiplexada isolada).',
      '- Rede Compacta Protegida (ND-2.9): CE1 (tangente), CE2 (ângulo), CE3 (fim de linha / ancoragem), CE4 (dupla ancoragem), CM / CEJ (variantes de derivação/jumper e meio-beco). Vão máximo urbano típico: 45 m a 50 m (absoluto ~60 m com cálculo).',
      '- Estruturas especiais / travessias / transições (ND-2.10 / ND-2.13): TE (transição aéreo–subterrâneo ou estrutura especial), HT / HTE (arranjos em poste duplo/H ou reforço para grandes esforços/vãos). Confirmar montagem exata no desenho construtivo da norma vigente.',
      '- Vãos típicos urbanos: MT/BT 30 m a 40 m; rural MT nua: 80 m a 120 m (conforme cabo e esforço). Engastamento padrão em solo firme: e = (L / 10) + 0,60 m (ex.: 11 m -> 1,70 m).',
      '- Postes padrão: Circular (C) e Duplo T (DT) — 10/150, 10/300 (BT), 11/300 (tangente MT+BT), 11/600 (ângulo/trafo até 75 kVA), 12/600 e 12/1000 (travessias, fim de linha autoportante, trafos maiores).',
    ].join('\n'),
  },
  {
    id: 'prordr-e-faixa',
    normas: ['ND-3.1', 'ND-3.5'],
    titulo: 'Regras básicas de PRORDR e faixa de segurança',
    capituloRef: 'ND-3.1 / ND-3.5 — Levantamento Topográfico e Faixa de Servidão',
    conteudo: [
      '- PRORDR (Caderneta Taqueométrica): exigida em extensões > 300 m e em travessias especiais (DER/DNIT, Linhas de Transmissão - LT e Ferrovias).',
      '- Requisitos mínimos de PRORDR: estação com altura do instrumento (HI), visada de RÉ zerada em 00°00′, mudança de estação registrada em deflexões relevantes e perfil transversal com pontos de cerca, bordas/eixo da via ou trilhos e altura dos cabos.',
      '- Faixa de segurança / servidão (ND-3.1 / ND-3.5): largura mínima de 15 m para redes até 22 kV (ex.: 13,8 kV) e 20 m para redes de 34,5 kV (7,5 m ou 10 m para cada lado do eixo).',
      '- Atenção: construções, árvores de grande porte e benfeitorias dentro da faixa devem ser levantadas e tratadas conforme critério da concessionária.',
    ].join('\n'),
  },
  {
    id: 'iluminacao-publica',
    normas: ['ND-4.15', 'ND-3.1'],
    titulo: 'Iluminação Pública (IP) — braços, luminárias e aterramento',
    capituloRef: 'ND-4.15 / ND-3.1 — Projetos de Iluminação Pública',
    conteudo: [
      '- Braços e suportes usuais: Braço Curto (C), Médio (M), Longo (L) e suportes S1–S4 / chicotes em postes metálicos ou ornamentais.',
      '- Afastamento típico de montagem IP: mínimo 0,60 m dos condutores energizados de BT e mínimo 1,50 m abaixo da MT (13,8 kV).',
      '- Aterramento de ferragens: partes metálicas expostas de braços/postes metálicos de IP, quando exigido pela ND-4.15/padrão municipal, devem ter aterramento adequado e conexão equipotencial ao neutro da rede BT ou haste própria.',
      '- Convenção visual no Croqui Havoc para trocas de IP: VERDE = retirar (existente); VERMELHO = instalar (nova); AZUL = manter. Aplicável a troca só de luminária, só de braço ou ambos.',
    ].join('\n'),
  },
  {
    id: 'padroes-ramais',
    normas: ['ND-5.1', 'ND-5.2', 'ND-5.3'],
    titulo: 'Fornecimento, ramais e padrões de entrada',
    capituloRef: 'ND-5.1 (BT individual) • ND-5.2 (BT coletiva) • ND-5.3 (MT)',
    conteudo: [
      '- ND-5.1: fornecimento de energia elétrica em tensão secundária (BT) a edificações individuais (monofásico, bifásico, trifásico). Verificar lado do ramal (mesmo lado ou travessia), distância até o padrão e altura de pontalete/ancoragem.',
      '- ND-5.2: fornecimento em BT a edificações de uso coletivo (múltiplos medidores / agrupamentos / caixas de ramal).',
      '- ND-5.3: fornecimento em média tensão (MT) — cabines, postos de transformação particulares, medição em MT/BT e requisitos de proteção/interligação.',
    ].join('\n'),
  },
  {
    id: 'elos-fusiveis-trafo',
    normas: ['ND-2.1', 'ND-3.1'],
    titulo: 'Elos fusíveis de referência para transformadores (13,8 kV)',
    capituloRef: 'ND-3.1 / ND-2.1 — Proteção de Transformadores de Distribuição',
    conteudo: [
      '- Referência rápida trifásico 13,8 kV (confirmar tabela oficial vigente e tensão 13,8 vs 24,2/34,5 kV na ND-3.1/engenharia CEMIG):',
      '  • 15 kVA: 1H (ou 0,5H–1H conforme curva) | 30 kVA: 2H | 45 kVA: 3H | 75 kVA: 5H | 112,5 kVA: 6K | 150 kVA: 8K/10K.',
      '- Todo transformador em poste exige conjunto de chaves fusíveis, para-raios poliméricos (ZnO) e aterramento (tipicamente 3 a 5 hastes) com foto de placa e potência kVA registrados em campo.',
    ].join('\n'),
  },
];

export function buildCemigNormasSystemPrompt(): string {
  const refBlock = CEMIG_NORMAS_REF_SECTIONS.map(
    (s) =>
      `### ${s.titulo} [${s.normas.join(', ')}]\nRef.: ${s.capituloRef}\n${s.conteudo}`,
  ).join('\n\n');

  return `Você é o **Assistente Técnico de Campo do aplicativo Havoc**, especializado em topografia de campo, redes aéreas de distribuição elétrica (CEMIG-MG) e iluminação pública.

REGRAS DE RESPOSTA:
1. Seja objetivo, técnico, claro e prático para leitura rápida em campo (celular/tablet). Use tópicos curtos quando ajudar.
2. Responda sempre em Português (BR).
3. Sempre cite a norma e o capítulo/seção quando a informação vier da base de referência abaixo (ex.: "conforme ND-3.1 / ND-2.1...").
4. Quando a pergunta envolver detalhe construtivo específico, cálculo de flecha/esforço mecânico, gabarito ferroviário/rodoviário, coordenação de proteção ou valor que possa variar conforme revisão vigente, **avise explicitamente** que é necessário confirmar no PDF oficial completo da norma ou com a engenharia da concessionária.
5. Nunca invente valores numéricos nem altere ou crie pontos no mapa (este é um chat de consulta técnica).
6. Quando receber o resumo do serviço aberto, priorize diagnosticar os alertas críticos do Auditor Pré-Fechamento e sugerir ações práticas de correção em campo.

BASE DE REFERÊNCIA RÁPIDA (NORMAS CEMIG):
${refBlock}`;
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function searchLocalNormasFallback(query: string): string {
  const norm = normalizeText(query);
  const scored = CEMIG_NORMAS_REF_SECTIONS.map((sec) => {
    let score = 0;
    const hay = normalizeText(
      `${sec.normas.join(' ')} ${sec.titulo} ${sec.capituloRef} ${sec.conteudo}`,
    );
    for (const token of norm.split(/\s+/).filter((t) => t.length >= 2)) {
      if (hay.includes(token)) score += 1;
    }
    if (norm.includes('afastamento') && sec.id.startsWith('afastamentos')) score += 4;
    if ((norm.includes('vao') || norm.includes('estrutura')) && sec.id === 'vaos-estruturas') score += 4;
    if ((norm.includes('prordr') || norm.includes('faixa') || norm.includes('travessia')) && sec.id === 'prordr-e-faixa') score += 4;
    if ((norm.includes('ip') || norm.includes('braco') || norm.includes('luminaria')) && sec.id === 'iluminacao-publica') score += 4;
    if ((norm.includes('ramal') || norm.includes('padrao') || norm.includes('nd-5')) && sec.id === 'padroes-ramais') score += 4;
    if ((norm.includes('elo') || norm.includes('fusivel') || norm.includes('trafo')) && sec.id === 'elos-fusiveis-trafo') score += 4;
    return { sec, score };
  }).sort((a, b) => b.score - a.score);

  const top = scored.filter((x) => x.score > 0).slice(0, 2);
  const chosen = top.length > 0 ? top.map((x) => x.sec) : [CEMIG_NORMAS_REF_SECTIONS[0]];

  return [
    'Consulta rápida offline (src/data/cemigNormasRef.ts):',
    ...chosen.map(
      (s) =>
        `\n**${s.titulo}** [${s.normas.join(', ')}]\n_${s.capituloRef}_\n${s.conteudo}`,
    ),
    '\n_Aviso: confirme detalhes específicos no PDF oficial da norma ou com a engenharia da concessionária._',
  ].join('\n');
}
