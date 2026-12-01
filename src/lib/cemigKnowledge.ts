export interface CemigKnowledgeChunk {
  id: string;
  normCode:
    | 'ND 4.5'
    | 'ND 3.2'
    | 'ND 2.7'
    | 'ND 5.1 / 5.2'
    | 'ND 5.3'
    | 'ND 3.1'
    | 'NBR 15688'
    | 'NBR 5410'
    | 'NR-10';
  section: string;
  title: string;
  keywords: string[];
  content: string;
}

export const CEMIG_KNOWLEDGE_BASE: CemigKnowledgeChunk[] = [
  // ================= ND 4.5 — ILUMINAÇÃO PÚBLICA =================
  {
    id: 'nd45-01',
    normCode: 'ND 4.5',
    section: 'Seção 3 — Critérios Gerais de IP',
    title: 'Luminárias LED e Eficiência Energética em Vias Públicas',
    keywords: ['nd 4.5', 'iluminacao publica', 'ip', 'led', 'luminaria', 'potencia', 'eficiencia', 'fluxo luminoso'],
    content:
      'A ND 4.5 estabelece os critérios para projetos de Iluminação Pública na área de concessão da CEMIG. Recomenda-se luminárias a LED com temperatura de cor entre 3000K e 5000K (tipicamente 4000K para vias urbanas), IRC >= 70, DPS integrado (mínimo 10 kV / 10 kA) e driver dimerizável/telegestão (tomada NEMA 7 pinos). Potências usuais: 60W a 100W para vias locais/residenciais (V4/V5), 120W a 150W para vias coletoras (V3), e 180W a 240W para vias arteriais/rápidas (V1/V2).',
  },
  {
    id: 'nd45-02',
    normCode: 'ND 4.5',
    section: 'Seção 4 — Braços e Fixação em Postes',
    title: 'Braços de Iluminação Pública e Altura de Montagem',
    keywords: ['nd 4.5', 'braco', 'curvo', 'reto', 'altura', 'montagem', 'poste', 'cinta', 'afastamento'],
    content:
      'Os braços para luminárias IP na rede CEMIG devem ser de aço galvanizado a fogo com diâmetro externo compatível (tipicamente 48,3 mm ou 60,3 mm na ponta). Braços curtos/médios (1,0 m a 2,0 m) são fixados por cintas ou parafusos passantes abaixo da rede BT (afastamento mínimo de 0,60 m dos condutores energizados de BT e mínimo 1,50 m abaixo da MT 13,8 kV). Braços longos (3,0 m a 4,5 m) são indicados para avenidas largas mantendo ângulo de inclinação entre 5° e 15°.',
  },
  {
    id: 'nd45-03',
    normCode: 'ND 4.5',
    section: 'Seção 5 — Comando e Proteção de IP',
    title: 'Relé Fotoelétrico, Ligação na Rede BT e Aterramento',
    keywords: ['nd 4.5', 'rele', 'fotoeletrico', 'comando', 'bt', 'aterramento', 'dps', 'fase', 'neutro'],
    content:
      'O acionamento individual deve utilizar relé fotoelétrico (fail-off ou fail-on conforme padrão municipal) posicionado na parte superior da luminária (base NEMA) voltado para o quadrante Sul para evitar disparo falso pela luz solar direta. A alimentação é derivada da rede secundária multiplexada ou nua por meio de conectores perfurantes (CDP) ou cunha, respeitando o equilíbrio entre fases (A, B, C) ao longo do circuito.',
  },
  {
    id: 'nd45-04',
    normCode: 'ND 4.5',
    section: 'Seção 6 — Vãos e Classificação Viária NBR 5101',
    title: 'Relação Vão / Altura para Uniformidade Luminotécnica',
    keywords: ['nd 4.5', 'nbr 5101', 'vao', 'espacamento', 'unilateral', 'bilateral', 'canteiro', 'via'],
    content:
      'Em projetos novos de IP conforme ND 4.5 e ABNT NBR 5101, o espaçamento típico entre postes urbanos varia de 25 m a 38 m. A relação vão/altura de montagem ideal situa-se entre 3,0 e 4,0. Vias estreitas (<= 9 m) utilizam arranjo unilateral; vias com largura entre 9 m e 14 m exigem arranjo bilateral alternado ou braço duplo em canteiro central; avenidas > 14 m requerem arranjo bilateral oposto.',
  },
  {
    id: 'nd45-05',
    normCode: 'ND 4.5',
    section: 'Seção 7 — Redes Exclusivas e Telecontrole',
    title: 'Alimentação Exclusiva de IP e Cadastramento no Croqui',
    keywords: ['nd 4.5', 'croqui', 'simbologia', 'exclusiva', 'medicao', 'led'],
    content:
      'Toda luminária projetada ou substituída deve constar no croqui com indicação de potência (W), tipo (LED/VS/VM), comprimento do braço e código de status (Vermelho para implantar/substituir, Azul para manter, Verde para retirar). Quando o município possuir contrato de telegestão, registrar o endereço/nó da base NEMA 7 pinos.',
  },

  // ================= ND 3.2 — PROJETOS DE REDES AÉREAS URBANAS =================
  {
    id: 'nd32-01',
    normCode: 'ND 3.2',
    section: 'Seção 4 — Convenção de Cores em Projetos',
    title: 'Codificação Obrigatória de Cores nos Croquis e Plantas CEMIG',
    keywords: ['nd 3.2', 'cor', 'cores', 'vermelho', 'azul', 'verde', 'implantar', 'existente', 'retirar', 'croqui', 'simbologia'],
    content:
      'Nos projetos e croquis padrão CEMIG (ND 3.2), é obrigatória a codificação por cores para identificar a situação dos elementos: VERMELHO indica material/poste/rede/equipamento A IMPLANTAR (novo); AZUL indica material/poste/rede EXISTENTE a permanecer no circuito; VERDE indica material/poste/rede A RETIRAR ou desativar. Elementos realocados são mostrados em Verde na posição original e Vermelho na nova posição.',
  },
  {
    id: 'nd32-02',
    normCode: 'ND 3.2',
    section: 'Seção 5 — Postes Padronizados (Altura e Esforço Nominal)',
    title: 'Dimensionamento de Postes de Concreto Circular e Duplo T',
    keywords: ['nd 3.2', 'poste', 'circular', 'duplo t', '10/150', '11/300', '11/600', '12/600', '12/1000', '13/1000', 'esforco', 'dan', 'engastamento'],
    content:
      'Postes padronizados pela CEMIG na ND 3.2: Circular (C) e Duplo T (DT). Alturas e esforços nominais principais em redes urbanas: 10/150 e 10/300 (BT exclusiva); 11/300 (MT+BT tangente urbana padrão); 11/600 (ângulo, derivação ou trafo até 75 kVA); 12/600 e 12/1000 (travessias de rodovias, grande ângulo/fim de linha autoportante, bancos ou trafos > 75 kVA); 13/600 e 13/1000 (saídas de alimentador ou altura adicional). O engastamento padrão em solo firme segue a fórmula e = (L / 10) + 0,60 m (ex.: poste 11 m -> engastamento de 1,70 m).',
  },
  {
    id: 'nd32-03',
    normCode: 'ND 3.2',
    section: 'Seção 6 — Vãos Máximos e Tração Mecânica',
    title: 'Vãos Médios e Máximos em Rede Aérea Urbana',
    keywords: ['nd 3.2', 'vao', 'distancia', 'maximo', 'urbano', 'compacta', 'nua', 'multiplexada'],
    content:
      'Em áreas urbanas, os vãos típicos de rede de distribuição são de 30 m a 40 m (respeitando divisas de lotes e esquinas). Para rede compacta protegida (15 kV / 24,2 kV) com cabo coberto + mensageiro, o vão máximo urbano recomendado é de 45 m a 50 m (máximo absoluto 60 m com cálculo de flecha e esforço). Para rede secundária multiplexada (BT), recomenda-se vãos entre 25 m e 40 m.',
  },
  {
    id: 'nd32-04',
    normCode: 'ND 3.2',
    section: 'Seção 7 — Ângulos de Deflexão e Estaiamento',
    title: 'Critérios para Ângulos, Ancoragem e Aplicação de Estais',
    keywords: ['nd 3.2', 'angulo', 'deflexao', 'estai', 'ancora', 'contraposte', 'bissetriz', 'esforco', 'ancoragem'],
    content:
      'Conforme a ND 3.2, deflexões até 6° em rede convencional ou compacta podem utilizar estruturas de passagem/ângulo leve (N1/N2 ou CE1/CE2) verificando a resultante dos cabos. Deflexões de 6° a 30° requerem estrutura dupla (N2/B2/CE2) com verificação de esforço transversal. Acima de 30° até 60° exige ancoragem dupla (N4/CE4) e estai de âncora na bissetriz externa (ou poste autoportante >= 600 daN). Acima de 60° (próximo a 90°), recomenda-se dupla ancoragem em dois alinhamentos com dois estais na direção dos vãos ou poste 1000 daN sem estai em passeios estreitos.',
  },
  {
    id: 'nd32-05',
    normCode: 'ND 3.2',
    section: 'Seção 8 — Transformadores de Distribuição',
    title: 'Instalação e Potências Padronizadas de Transformadores em Poste',
    keywords: ['nd 3.2', 'transformador', 'trafo', 'kva', '15', '30', '45', '75', '112.5', '150', 'elo fusivel', 'para-raios', 'aterramento'],
    content:
      'Potências trifásicas usuais em poste na CEMIG: 15, 30, 45, 75, 112,5 e 150 kVA (13,8 kV ou 24,2 kV para 220/127V ou 380/220V). Trafos até 75 kVA podem ser instalados em poste 11/600 ou 12/600; acima de 75 kVA (112,5/150 kVA) exigem poste mínimo 11/600 ou 12/1000 conforme arranjo. Todo transformador exige conjunto de 3 chaves fusíveis, 3 para-raios poliméricos de ZnO e malha de aterramento com resistência compatível (tipicamente 3 a 5 hastes em linha ou triângulo).',
  },
  {
    id: 'nd32-06',
    normCode: 'ND 3.2',
    section: 'Seção 9 — Condutores Padronizados MT e BT',
    title: 'Bitolas de Cabos CAA, Protegidos (XLPE) e Multiplexados',
    keywords: ['nd 3.2', 'cabo', 'condutor', 'awg', 'caa', 'xlpe', 'multiplex', 'multiplexado', '35mm', '50mm', '70mm', '120mm', '185mm'],
    content:
      'Condutores padronizados pela CEMIG: Rede MT Nua (CAA 4 AWG, 2 AWG, 1/0 AWG, 4/0 AWG, 336,4 MCM); Rede MT Compacta Protegida 15 kV (cabo coberto XLPE/HDPE 50 mm², 70 mm², 150 mm² ou 185 mm² com mensageiro aço 9,5 mm); Rede BT Multiplexada Autossustentada (3x35+54,6 mm², 3x70+54,6 mm², 3x120+70 mm² em alumínio com neutro isolado ou nu).',
  },
  {
    id: 'nd32-07',
    normCode: 'ND 3.2',
    section: 'Seção 10 — Queda de Tensão e Critérios Elétricos',
    title: 'Limites de Queda de Tensão em Redes Secundárias e Primárias',
    keywords: ['nd 3.2', 'queda de tensao', 'tensao', 'aneel', 'prodist', 'bt', 'mt', 'carregamento'],
    content:
      'Nos projetos urbanos ND 3.2, os circuitos BT partindo do transformador não devem ultrapassar tipicamente 3,5% a 5% de queda de tensão acumulada até o último poste (garantindo atendimento aos limites adequados do PRODIST Módulo 8 no ponto de entrega: 220/127V entre 202V–231V / 117V–133V). Recomenda-se extensão máxima de circuito BT em torno de 180 m a 250 m a partir do transformador, dividindo cargas em novos pontos de transformação quando excedido.',
  },

  // ================= ND 2.7 — INSTALAÇÕES BÁSICAS DE REDES AÉREAS =================
  {
    id: 'nd27-01',
    normCode: 'ND 2.7',
    section: 'Estruturas MT Convencional — Série N',
    title: 'Estruturas Normais N1, N2, N3 e N4 (Cruzeta 2,40 m)',
    keywords: ['nd 2.7', 'n1', 'n2', 'n3', 'n4', 'cruzeta', 'convencional', 'tangente', 'ancoragem', 'fim de linha'],
    content:
      'Estruturas série N (Rede Convencional Urbana em cruzeta simétrica de 2,40 m de aço/concreto/fibra): N1 = tangente simples com 1 cruzeta e 3 isoladores de pino (deflexão até 6°); N2 = tangente dupla / pequeno ângulo com 2 cruzetas e 6 isoladores de pino (6° a 30° ou cruzamentos); N3 = fim de linha com 2 cruzetas e 3 cadeias de ancoragem poliméricas; N4 = dupla ancoragem (em linha ou ângulo 30° a 60°/90°) com 2 cruzetas e 6 cadeias de isoladores.',
  },
  {
    id: 'nd27-02',
    normCode: 'ND 2.7',
    section: 'Estruturas MT Beco — Série B e Meio-Beco M',
    title: 'Estruturas em Beco B1–B4 e M1–M4 para Afastamento de Fachadas',
    keywords: ['nd 2.7', 'b1', 'b2', 'b3', 'b4', 'm1', 'm2', 'm3', 'm4', 'beco', 'fachada', 'edificacao'],
    content:
      'Quando o poste está próximo a edificações ou marquises e exige deslocamento assimétrico dos condutores para o leito da via, utiliza-se a série B (Beco com mão francesa lateral: B1 tangente, B2 dupla, B3 fim de linha, B4 dupla ancoragem) ou série M (Meio-beco: M1 a M4). Mantém o afastamento mínimo de segurança de fachadas/sacadas (mínimo 1,50 m horizontal em MT 13,8 kV).',
  },
  {
    id: 'nd27-03',
    normCode: 'ND 2.7',
    section: 'Estruturas Rede Compacta — Série CE',
    title: 'Estruturas CE1, CE2, CE3 e CE4 (Espaçador Losangular)',
    keywords: ['nd 2.7', 'ce1', 'ce2', 'ce3', 'ce4', 'compacta', 'espacador', 'mensageiro', 'cabo coberto'],
    content:
      'Na rede compacta protegida (15 kV), utilizam-se estruturas série CE sem cruzeta tradicional: CE1 = tangente com suporte C/L e espaçador losangular polimérico (ângulo <= 6°); CE2 = ângulo de 6° a 30° com suporte duplo/isoladores; CE3 = fim de linha com braço antibalanço e ancoragem dos 3 cabos cobertos + mensageiro; CE4 = dupla ancoragem para ângulos acentuados (> 30°), emendas ou seccionamentos.',
  },
  {
    id: 'nd27-04',
    normCode: 'ND 2.7',
    section: 'Estruturas Secundárias Multiplexadas — Série SI',
    title: 'Estruturas SI-1, SI-2, SI-3 e SI-4 para Rede BT Multiplexada',
    keywords: ['nd 2.7', 'si-1', 'si-2', 'si-3', 'si-4', 'si1', 'si2', 'si3', 'si4', 'bt', 'multiplexada', 'secundaria'],
    content:
      'Para rede secundária isolada/multiplexada (BT), a ND 2.7 padroniza a série SI fixada por olhal/suporte no fuste do poste: SI-1 = passagem/tangente com alça ou grampo de suspensão para o neutro mensageiro (ângulo <= 15°); SI-2 = ângulo leve com suporte reforçado (15° a 30°); SI-3 = fim de linha com alça pré-formada ou cunha de ancoragem no neutro; SI-4 = dupla ancoragem ou derivação em ângulo > 30°.',
  },
  {
    id: 'nd27-05',
    normCode: 'ND 2.7',
    section: 'Afastamentos Mínimos Verticais e Solo',
    title: 'Alturas Mínimas de Condutores ao Solo e Cruzamentos',
    keywords: ['nd 2.7', 'altura minima', 'solo', 'travessia', 'rua', 'rodovia', 'afastamento', 'telecomunicacao'],
    content:
      'Alturas mínimas recomendadas ao solo (condição de flecha máxima): Rede MT (13,8 kV) sobre vias urbanas/ruas >= 6,00 m (sobre rodovias estaduais/federais >= 7,00 m); Rede BT Multiplexada sobre ruas/avenidas >= 5,50 m, sobre entradas de veículos/garagens >= 4,50 m, sobre passeios exclusivos de pedestres >= 3,50 m. O compartilhamento de telecomunicação deve ficar no mínimo a 0,60 m abaixo da BT e 1,50 m abaixo da MT.',
  },

  // ================= ND 5.1 / ND 5.2 — FORNECIMENTO BT & PADRÃO DE ENTRADA =================
  {
    id: 'nd51-01',
    normCode: 'ND 5.1 / 5.2',
    section: 'Seção 4 — Tipos de Fornecimento e Padrão de Entrada',
    title: 'Classificação Tipo A, B, C e Ligações Mono/Bi/Trifásicas',
    keywords: ['nd 5.1', 'nd 5.2', 'padrao de entrada', 'ramal', 'tipo a', 'tipo b', 'tipo c', 'monofasico', 'bifasico', 'trifasico', 'medidor'],
    content:
      'A ND 5.1 (edificações individuais até 75 kW) e ND 5.2 (edificações coletivas/agrupadas) classificam o fornecimento em BT (127/220V): Monofásico (Tipo A — 2 fios F+N, carga até ~10 kW, disjuntor até 50A/63A, cabo típico 10 mm²); Bifásico (Tipo B — 3 fios 2F+N, disjuntor até 63A/70A, cabo 16 mm²); Trifásico (Tipo C — 4 fios 3F+N, de 15 kW a 75 kW, disjuntores 40A a 200A, cabos 16 mm² a 95 mm²).',
  },
  {
    id: 'nd51-02',
    normCode: 'ND 5.1 / 5.2',
    section: 'Seção 6 — Ramal de Ligação Aéreo e Travessias',
    title: 'Altura do Ramal de Ligação, Ancoragem e Comprimento Máximo',
    keywords: ['nd 5.1', 'nd 5.2', 'ramal de ligacao', 'altura', '5,5m', '4,5m', '3,5m', '30m', 'pontalete', 'poste auxiliar'],
    content:
      'O ramal de ligação aéreo (cabo concêntrico ou multiplexado da CEMIG até a ancoragem do consumidor) deve ter comprimento máximo de 30 m (ou 40 m em casos excepcionais previstos). Alturas mínimas do ponto mais baixo da catenária do ramal: 5,50 m quando cruzar rua/via pública (exigindo poste auxiliar de 7 m no lado oposto se necessário); 4,50 m sobre entradas de garagem/veículos; 3,50 m sobre passeio sem travessia de veículos.',
  },
  {
    id: 'nd51-03',
    normCode: 'ND 5.1 / 5.2',
    section: 'Seção 7 — Caixas de Medição (CM) e Aterramento do Padrão',
    title: 'Conformidade de Caixas CM, Disjuntor e Haste de Aterramento',
    keywords: ['nd 5.1', 'nd 5.2', 'caixa cm', 'cm-1', 'cm-2', 'cm-3', 'aterramento', 'haste', 'conformidade', 'muro', 'fachada'],
    content:
      'A caixa de medição (CM-1 monofásica, CM-2 bifásica/trifásica ou agrupamentos CM-3/CM-4) deve ser instalada em local de livre acesso à leitura pela via pública (muro frontal ou fachada), a uma altura do visor entre 1,40 m e 1,70 m do piso acabado. É obrigatório eletroduto rígido, curva de pingadeira/cabeçote na entrada do ramal de entrada e haste de aterramento cobreada (mínimo 2,40 m x 5/8") com caixa de inspeção ligada ao neutro e à carcaça.',
  },
  {
    id: 'nd51-04',
    normCode: 'ND 5.1 / 5.2',
    section: 'Seção 8 — Inspeção de Ramais Existentes em Campo',
    title: 'Checklist de Não Conformidades Comuns em Ramais de Clientes',
    keywords: ['nd 5.1', 'nd 5.2', 'nao conformidade', 'inspecao', 'clandestino', 'bitola', 'cabo', 'poste auxiliar'],
    content:
      'Principais não conformidades a registrar no levantamento de campo de ramais: (1) Ramal cruzando via pública abaixo de 5,50 m; (2) Ramal passando sobre telhado ou terreno de terceiros; (3) Mais de 1 ramal por ponto sem caixa de derivação ou sem suporte adequado; (4) Caixa CM corroída, sem visor ou obstruída dentro de imóvel trancado; (5) Ausência de pingadeira ou eletroduto quebrado expondo condutores; (6) Bitola subdimensionada para a carga instalada.',
  },

  // ================= ND 5.3 — FORNECIMENTO EM MÉDIA TENSÃO =================
  {
    id: 'nd53-01',
    normCode: 'ND 5.3',
    section: 'Fornecimento em Média Tensão (13,8 / 22 / 34,5 kV)',
    title: 'Entrada de Serviço em MT, Subestação de Consumidor e Proteção',
    keywords: ['nd 5.3', 'media tensao', 'mt', 'subestacao', 'cabine', 'consumidor', 'entrada', 'religador', 'disjuntor', 'medicao indireta'],
    content:
      'A ND 5.3 da CEMIG trata do fornecimento em média tensão a consumidores (tipicamente carga instalada acima de 75 kW). Define o ramal de ligação MT até o ponto de entrega, subestação simplificada em poste (transformador até 300 kVA em estrutura própria) ou abrigada/cabine (acima disso), proteção geral com chave fusível ou disjuntor MT com relé secundário, medição indireta com TCs e TPs e malha de aterramento dimensionada. O projeto da subestação particular deve ser aprovado pela CEMIG antes da ligação. Valores de referência — confirme sempre na revisão vigente da norma.',
  },
  {
    id: 'nd53-02',
    normCode: 'ND 5.3',
    section: 'Afastamentos de Segurança em Subestações de Consumidor',
    title: 'Distâncias de Segurança de Partes Energizadas MT',
    keywords: ['nd 5.3', 'afastamento', 'distancia', 'seguranca', 'partes vivas', 'cerca', 'grade', 'altura minima'],
    content:
      'Em subestações de consumidor, as partes energizadas de MT devem ficar inacessíveis: em instalações ao tempo, exige-se cerca/grade de proteção com altura mínima de referência de 2,0 m e placas de advertência; barramentos e buchas MT a altura mínima de referência de 3,0 m sobre o piso de circulação, ou protegidos por barreiras. Portas abrem para fora e o acesso é restrito a pessoal autorizado (NR-10).',
  },

  // ================= ND 3.1 — REDES AÉREAS RURAIS =================
  {
    id: 'nd31-01',
    normCode: 'ND 3.1',
    section: 'Projetos de Redes de Distribuição Aéreas Rurais',
    title: 'Vãos, Estruturas Rurais e Faixa de Servidão',
    keywords: ['nd 3.1', 'rural', 'vao', 'monofasica', 'mrt', 'faixa de servidao', 'servidao', 'pasto', 'cerca', 'seccionamento de cerca'],
    content:
      'A ND 3.1 orienta projetos de redes aéreas rurais da CEMIG (MRT monofásica com retorno por terra, bifásica e trifásica). Vãos rurais são maiores que os urbanos (tipicamente 80 m a 150 m em MT nua, conforme flecha e esforço do poste). A faixa de servidão deve ser mantida limpa de vegetação de grande porte e edificações (largura de referência de 15 m para MT 13,8/22 kV — 7,5 m para cada lado do eixo). Cercas de arame que cruzam ou correm paralelas à rede devem ser seccionadas e aterradas para evitar tensões induzidas.',
  },
  {
    id: 'nd31-02',
    normCode: 'ND 3.1',
    section: 'Alturas Mínimas em Áreas Rurais',
    title: 'Altura de Condutores sobre Pastagens, Estradas e Plantações',
    keywords: ['nd 3.1', 'altura', 'altura minima', 'rural', 'estrada', 'pastagem', 'maquinas agricolas', 'plantacao'],
    content:
      'Valores de referência para MT rural (flecha máxima): sobre áreas acessíveis apenas a pedestres ≥ 5,50 m; sobre pastagens, culturas e estradas vicinais com tráfego de máquinas agrícolas ≥ 6,00 m; sobre rodovias ≥ 7,00 m. Em áreas com colheitadeiras ou cana, avaliar acréscimo de altura. Confirme os valores na revisão vigente da ND 3.1 e na NBR 15688.',
  },

  // ================= NBR 15688 — REDES AÉREAS COM CONDUTORES NUS =================
  {
    id: 'nbr15688-01',
    normCode: 'NBR 15688',
    section: 'Distâncias Mínimas de Segurança — Edificações',
    title: 'Afastamento de Condutores a Edificações, Sacadas, Janelas e Marquises',
    keywords: ['nbr 15688', 'afastamento', 'edificacao', 'sacada', 'janela', 'marquise', 'fachada', 'telhado', 'horizontal', 'vertical', 'condicao insegura'],
    content:
      'A ABNT NBR 15688 (redes aéreas de distribuição com condutores nus) estabelece distâncias mínimas entre condutores e edificações. Valores de referência usuais em campo: MT até 15 kV — afastamento horizontal mínimo de 1,50 m de paredes, sacadas, janelas, terraços e marquises acessíveis, e vertical mínimo de 3,00 m acima de telhados/lajes acessíveis; BT nua — horizontal mínimo de 1,00 m e vertical de 2,50 m sobre áreas acessíveis; BT multiplexada (isolada) admite afastamentos menores (referência 0,60 m). Situações abaixo desses valores caracterizam condição insegura e devem ser levantadas nos modelos CEMIG de Afastamento (Situações 01 a 10). Confirme sempre na revisão vigente.',
  },
  {
    id: 'nbr15688-02',
    normCode: 'NBR 15688',
    section: 'Distâncias Mínimas ao Solo',
    title: 'Altura Mínima de Condutores sobre Vias, Rodovias, Entradas e Passeios',
    keywords: ['nbr 15688', 'altura', 'altura minima', 'solo', 'rua', 'via', 'rodovia', 'entrada de veiculos', 'garagem', 'passeio', 'ferrovia'],
    content:
      'Alturas mínimas de referência ao solo na condição de flecha máxima: MT até 15 kV — sobre ruas e avenidas 6,00 m, sobre rodovias 7,00 m, sobre ferrovias 9,00 m, sobre entradas de veículos 6,00 m e sobre locais acessíveis só a pedestres 5,00 m; BT — sobre ruas 5,50 m, sobre entradas de garagem 4,50 m e sobre passeios 3,50 m (alinhado à ND 2.7/ND 5.1 CEMIG). Travessias de rodovias federais/estaduais requerem autorização do órgão gestor (DNIT/DER).',
  },
  {
    id: 'nbr15688-03',
    normCode: 'NBR 15688',
    section: 'Engastamento, Esforço de Postes e Estais',
    title: 'Engastamento, Esforço Resultante e Uso de Estais',
    keywords: ['nbr 15688', 'engastamento', 'esforco', 'dan', 'poste', 'estai', 'ancora', 'resultante', 'ruptura'],
    content:
      'O engastamento mínimo de postes em solo normal segue e = L/10 + 0,60 m (ex.: 11 m → 1,70 m; 12 m → 1,80 m), com reforço de base (concreto ou brita compactada) em solos fracos. O esforço nominal do poste (daN) deve superar a resultante dos condutores no topo com coeficiente de segurança; quando não atende, usa-se estai de âncora no solo na bissetriz externa do ângulo ou estai de contraposte/subsolo em passeios. Estais devem ter isolador de estai (castanha) quando próximos de partes energizadas.',
  },

  // ================= NBR 5410 — INSTALAÇÕES ELÉTRICAS DE BAIXA TENSÃO =================
  {
    id: 'nbr5410-01',
    normCode: 'NBR 5410',
    section: 'Aterramento e Esquemas de Aterramento',
    title: 'Aterramento, Esquema TN-C-S e Equipotencialização na Entrada',
    keywords: ['nbr 5410', 'aterramento', 'tn-c-s', 'tn', 'tt', 'haste', 'equipotencializacao', 'dps', 'dr', 'neutro', 'pe'],
    content:
      'A ABNT NBR 5410 rege instalações elétricas de baixa tensão internas ao consumidor. Na entrada de serviço CEMIG é usual o esquema TN-C-S: o neutro é aterrado no padrão de entrada (haste cobreada mínima 2,40 m) e separado em N e PE a partir do quadro geral. Exige-se equipotencialização principal (BEP), DPS na origem da instalação e DR de alta sensibilidade (30 mA) em circuitos de áreas molhadas e tomadas externas.',
  },
  {
    id: 'nbr5410-02',
    normCode: 'NBR 5410',
    section: 'Dimensionamento de Condutores e Proteção',
    title: 'Seção Mínima, Queda de Tensão e Proteção contra Sobrecorrente',
    keywords: ['nbr 5410', 'secao minima', 'bitola', 'queda de tensao', 'disjuntor', 'sobrecarga', 'curto-circuito', 'condutor'],
    content:
      'Seções mínimas de referência em cobre: 1,5 mm² para iluminação e 2,5 mm² para tomadas de uso geral. A queda de tensão máxima admitida, somando ramal e circuitos internos, é de referência 7% a partir do ponto de entrega (4% nos circuitos terminais). Cada circuito deve ter proteção contra sobrecarga e curto-circuito coordenada com a capacidade de condução do condutor.',
  },

  // ================= NR-10 — SEGURANÇA EM INSTALAÇÕES ELÉTRICAS =================
  {
    id: 'nr10-01',
    normCode: 'NR-10',
    section: 'Zonas de Risco e Zona Controlada (Anexo II)',
    title: 'Distâncias de Zona de Risco e Zona Controlada por Nível de Tensão',
    keywords: ['nr-10', 'nr10', 'nr 10', 'zona de risco', 'zona controlada', 'distancia de seguranca', 'aproximacao', 'trabalho', 'topografo', 'seguranca'],
    content:
      'O Anexo II da NR-10 define raios de delimitação a partir de partes energizadas. Para tensões até 1 kV: zona de risco 0,20 m e zona controlada 0,70 m. Para 3 a 6 kV: 0,40 m / 1,40 m. Para 10 a 15 kV (MT 13,8 kV): zona de risco 0,38 m e zona controlada 1,38 m. Para 20 a 30 kV: 0,56 m / 1,56 m. Para 30 a 36 kV (34,5 kV): 0,58 m / 1,58 m. Profissionais não autorizados (incluindo topógrafos sem treinamento NR-10) não podem ingressar na zona controlada; réguas, bastões e miras devem ser não condutivos e mantidos afastados da rede.',
  },
  {
    id: 'nr10-02',
    normCode: 'NR-10',
    section: 'Medidas de Controle e Procedimentos',
    title: 'Desenergização, EPIs e Autorização de Trabalhadores',
    keywords: ['nr-10', 'nr10', 'desenergizacao', 'epi', 'epc', 'autorizacao', 'treinamento', 'aterramento temporario', 'bloqueio'],
    content:
      'A NR-10 exige, para trabalho em instalações elétricas, a sequência de desenergização: seccionamento, impedimento de reenergização (bloqueio e etiquetagem), constatação de ausência de tensão, aterramento temporário com equipotencialização, proteção dos elementos energizados na zona controlada e sinalização. Trabalhadores devem ser qualificados/capacitados, autorizados formalmente e possuir curso básico NR-10 (40 h) com reciclagem bienal, usando EPIs adequados (vestimenta antichama, luvas isolantes, capacete classe B).',
  },
];
