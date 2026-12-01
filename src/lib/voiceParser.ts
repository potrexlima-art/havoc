import type {
  FenceType,
  GuyWireType,
  NetworkType,
  PoleStatus,
  PoleType,
  SwitchType,
} from '../types/models';
import { buildCombinedCableType } from './spanCables';

export interface ParsedVoiceCommand {
  matched: boolean;
  action: 'CREATE_OR_UPDATE_POINT' | 'CONNECT_SPAN' | 'ADD_FENCE' | 'NONE';
  pointNumber?: number;
  status?: PoleStatus;
  poleType?: PoleType;
  poleHeightM?: number;
  poleLoadDaN?: number;
  structureMt?: string;
  structureBt?: string;
  luminaireType?: string;
  luminairePowerW?: number;
  transformerKva?: number;
  hasSurgeArrester?: boolean;
  guyWire?: string;
  guyWireType?: GuyWireType;
  switchType?: SwitchType;
  spanFrom?: number;
  spanTo?: number;
  networkType?: NetworkType;
  cableType?: string;
  cableMt?: string;
  cableBt?: string;
  fenceFrom?: number;
  fenceTo?: number;
  fenceType?: FenceType;
  wireCount?: number;
  notes?: string;
  humanSummary: string;
}

function normalizeVoiceText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseVoiceCroquiCommand(rawTranscript: string): ParsedVoiceCommand {
  const norm = normalizeVoiceText(rawTranscript);

  if (!norm) {
    return {
      matched: false,
      action: 'NONE',
      humanSummary: 'Comando vazio.',
    };
  }

  // Check fence command: "Entre o ponto 1 e o ponto 2 tem cerca de arame farpado com 5 fios"
  if (/(?:\bcerca\b|\bfaf\b|\bfal\b)/.test(norm)) {
    const pairMatch = norm.match(
      /(?:ponto|pt|poste)?[\s-]*0*(\d+)\s+(?:e\s+o\s+|ao\s+|e\s+|ate\s+|para\s+|a\s+)(?:o\s+)?(?:ponto|pt|poste)?[\s-]*0*(\d+)/,
    );
    if (pairMatch) {
      const from = Number(pairMatch[1]);
      const to = Number(pairMatch[2]);
      const fenceType: FenceType = /(?:liso|\bfal\b)/.test(norm) ? 'FAL' : 'FAF';
      const wireTokenMatch =
        norm.match(/(\d{1,2})\s*(?:fios?|arames?|faf|fal)/) ??
        norm.match(/(?:com|de)\s*(\d{1,2})\s*(?:fios?)/);
      const wireCount = wireTokenMatch
        ? Math.max(1, Math.min(20, Number(wireTokenMatch[1])))
        : fenceType === 'FAF'
          ? 5
          : 4;

      let status: PoleStatus = 'EXISTENTE';
      if (/(?:implantar|novo|nova|projetar|projetada)/.test(norm)) {
        status = 'IMPLANTAR';
      } else if (/(?:retirar|remover|desativar|excluir)/.test(norm)) {
        status = 'RETIRAR';
      }

      const label = `${wireCount}${fenceType}`;
      return {
        matched: true,
        action: 'ADD_FENCE',
        fenceFrom: from,
        fenceTo: to,
        fenceType,
        wireCount,
        status,
        humanSummary: `Cerca ${label} (${status}) PT-${String(from).padStart(3, '0')} ↔ PT-${String(to).padStart(3, '0')}`,
      };
    }
  }

  // Check span connection command: "ligar ponto 1 ao ponto 2 ..." or "vao PT-01 para PT-02 existente, cabo MT 1/0 CAA e BT multiplex 3x70"
  const spanMatch = norm.match(
    /(?:ligar|conectar|lancar vao|editar vao|vao)\s+(?:o\s+)?(?:ponto|pt|poste)?[\s-]*0*(\d+)\s+(?:ao|ate|com|para|a)\s+(?:o\s+)?(?:ponto|pt|poste)?[\s-]*0*(\d+)/,
  );
  if (spanMatch) {
    const from = Number(spanMatch[1]);
    const to = Number(spanMatch[2]);
    let status: PoleStatus = 'IMPLANTAR';
    if (norm.includes('existente') || norm.includes('manter')) status = 'EXISTENTE';
    else if (norm.includes('retirar') || norm.includes('remover')) status = 'RETIRAR';

    // Extract MT cable
    let cableMt: string | undefined;
    if (/sem\s+mt/.test(norm)) {
      cableMt = 'Sem MT';
    } else if (/1\s*\/\s*0/.test(norm)) {
      cableMt = '3x1/0 AWG CAA';
    } else if (/4\s*\/\s*0/.test(norm)) {
      cableMt = '3x4/0 AWG CAA';
    } else if (/336/.test(norm)) {
      cableMt = '3x336,4 MCM CAA';
    } else if (/150\s*mm|compacta\s*150/.test(norm)) {
      cableMt = '3x150 mm² Protegido (Compacta)';
    } else if (/50\s*mm|compacta/.test(norm)) {
      cableMt = '3x50 mm² Protegido (Compacta)';
    } else {
      const mtText = norm.match(/\bmt\s+(?:cabo\s+)?([a-z0-9\/\+\,\s]{3,22}?)(?=\s+(?:e\s+bt|\bbt\b|$))/);
      if (mtText) cableMt = mtText[1].trim().toUpperCase();
    }

    // Extract BT cable
    let cableBt: string | undefined;
    if (/sem\s+bt/.test(norm)) {
      cableBt = 'Sem BT';
    } else if (/3\s*x\s*120|120\s*mm/.test(norm)) {
      cableBt = '3x120+70 mm² Al Mux';
    } else if (/3\s*x\s*70|70\s*mm/.test(norm)) {
      cableBt = '3x70+54,6 mm² Al Mux';
    } else if (/3\s*x\s*35|35\s*mm/.test(norm)) {
      cableBt = '3x35+54,6 mm² Al Mux';
    } else if (/nu\s*2|2\s*awg/.test(norm)) {
      cableBt = 'Nu 2 AWG Al';
    } else if (/multiplex|mux/.test(norm)) {
      cableBt = '3x70+54,6 mm² Al Mux';
    } else {
      const btText = norm.match(/\bbt\s+(?:cabo\s+)?([a-z0-9\/\+\,\s]{3,22}?)(?=\s+(?:e\s+mt|\bmt\b|$))/);
      if (btText) cableBt = btText[1].trim();
    }

    let networkType: NetworkType = 'MT_BT';
    const hasMt = Boolean(cableMt && cableMt !== 'Sem MT');
    const hasBt = Boolean(cableBt && cableBt !== 'Sem BT');
    if (hasMt && hasBt) networkType = 'MT_BT';
    else if (hasMt || (/\bmt\b/.test(norm) && !/\bbt\b/.test(norm))) networkType = 'MT';
    else if (hasBt || (/\bbt\b/.test(norm) && !/\bmt\b/.test(norm))) networkType = 'BT';
    else if (/\bip\b|iluminacao/.test(norm)) networkType = 'IP';

    if (!cableMt && networkType !== 'BT' && networkType !== 'IP') {
      cableMt = '3x1/0 AWG CAA';
    }
    if (!cableBt && (networkType === 'BT' || networkType === 'MT_BT')) {
      cableBt = '3x70+54,6 mm² Al Mux';
    }

    const cableType = buildCombinedCableType(networkType, cableMt, cableBt);

    return {
      matched: true,
      action: 'CONNECT_SPAN',
      spanFrom: from,
      spanTo: to,
      status,
      networkType,
      cableType,
      cableMt,
      cableBt,
      humanSummary: `Vão ${networkType} (${status}) PT-${String(from).padStart(3, '0')} → PT-${String(to).padStart(3, '0')} (${cableType})`,
    };
  }

  // Point command: "Ponto 1, poste 11-300 novo, estrutura N1, luminaria LED 150W"
  const pointMatch = norm.match(/(?:ponto|pt|poste)\s*(\d+)/);
  const hasPoleTokens =
    /(?:poste|estrutura|luminaria|led|trafo|transformador|estai|chave|fusivel|seccionadora|religador|para[\s-]?raios|implantar|existente|retirar|novo|duplo t|circular|madeira|eucalipto|\b[nbm]\s*[1-4]\b|\bce\s*[1-4]\b|\bsi[\-\s]?[1-4]\b)/.test(
      norm,
    );

  if (!pointMatch && !hasPoleTokens) {
    return {
      matched: false,
      action: 'NONE',
      humanSummary: 'Pergunta normativa (sem comando direto de lançamento no croqui).',
    };
  }

  const pointNumber = pointMatch ? Number(pointMatch[1]) : undefined;

  // Status (CEMIG colors)
  let status: PoleStatus = 'IMPLANTAR';
  if (/(?:existente|manter|atual|antigo manter)/.test(norm)) {
    status = 'EXISTENTE';
  } else if (/(?:retirar|remover|desativar|excluir)/.test(norm)) {
    status = 'RETIRAR';
  } else if (/(?:novo|nova|implantar|projetar|projetado)/.test(norm)) {
    status = 'IMPLANTAR';
  }

  // Pole Type
  let poleType: PoleType = 'CIRCULAR';
  if (/duplo\s*t|\bdt\b/.test(norm)) poleType = 'DUPLO_T';
  else if (/madeira|eucalipto/.test(norm)) poleType = 'MADEIRA';
  else if (/metalico|aco/.test(norm)) poleType = 'METALICO';
  else if (/fibra/.test(norm)) poleType = 'FIBRA';

  // Pole Height / Load: e.g. "11-300", "11/300", "11 por 300", "12 600", "11 metros 300 daN"
  let poleHeightM: number | undefined;
  let poleLoadDaN: number | undefined;
  const dimMatch = norm.match(
    /\b(9|10|11|12|13|14|15)\s*(?:metros?|m)?\s*(?:-|\/|por|\s)\s*(150|200|300|400|600|800|1000|1200|1500)\s*(?:dan)?\b/,
  );
  if (dimMatch) {
    poleHeightM = Number(dimMatch[1]);
    poleLoadDaN = Number(dimMatch[2]);
  }

  // MT Structure: N1..N4, B1..B4, M1..M4, CE1..CE4
  let structureMt: string | undefined;
  const mtMatch = norm.match(/\b(ce|n|b|m)\s*([1-4])\b/);
  if (mtMatch) {
    structureMt = `${mtMatch[1].toUpperCase()}${mtMatch[2]}`;
  }

  // BT Structure: SI-1..SI-4
  let structureBt: string | undefined;
  const btMatch = norm.match(/\bsi[\-\s]?([1-4])\b/);
  if (btMatch) {
    structureBt = `SI-${btMatch[1]}`;
  }

  // Luminaire: "luminaria LED 150W", "vapor de sodio 250W"
  let luminaireType: string | undefined;
  let luminairePowerW: number | undefined;
  const lumPowerMatch = norm.match(
    /(?:luminaria|led|vapor|ip)[^0-9]{0,16}(\d{2,3})\s*(?:w|watts)?/,
  );
  if (lumPowerMatch) {
    luminairePowerW = Number(lumPowerMatch[1]);
    const isVs = /sodio|vs/.test(norm);
    luminaireType = `${isVs ? 'VS' : 'LED'} ${luminairePowerW}W`;
  } else if (/luminaria|led/.test(norm)) {
    luminaireType = 'LED 150W';
    luminairePowerW = 150;
  }

  // Transformer: "trafo 75 kva", "transformador 45"
  let transformerKva: number | undefined;
  const trafoMatch = norm.match(
    /(?:trafo|transformador)\s*(?:de\s*)?(15|30|45|75|112\.?5|150)\s*(?:kva)?/,
  );
  if (trafoMatch) {
    transformerKva = Number(trafoMatch[1].replace(',', '.'));
  }

  // Guy wire (Âncora/Solo vs Subsolo/Passeio) with optional count like "2 estais"
  let guyWireType: GuyWireType | undefined;
  let guyWire: string | undefined;
  const guyCountMatch = norm.match(/\b(\d+)\s*estais?\b/);
  const guyCountPrefix = guyCountMatch ? `${guyCountMatch[1]}x ` : '';
  if (/subsolo|passeio/.test(norm)) {
    guyWireType = 'SUBSOLO_PASSEIO';
    guyWire = `${guyCountPrefix}Estai de subsolo/passeio`;
  } else if (/\bestai|\bestais/.test(norm)) {
    guyWireType = 'ANCORA_SOLO';
    guyWire = `${guyCountPrefix}Estai de âncora/solo`;
  }

  // Switches (Chave Faca / Chave Fusível / Câmara de Extinção)
  let switchType: SwitchType | undefined;
  if (/camara|extincao|religador/.test(norm)) {
    switchType = 'CHAVE_CAMARA_EXTINCAO';
  } else if (/fusivel/.test(norm)) {
    switchType = 'CHAVE_FUSIVEL';
  } else if (/chave\s*faca|seccionadora/.test(norm)) {
    switchType = 'CHAVE_FACA';
  }

  const hasSurgeArrester =
    transformerKva !== undefined || /para[\s-]?raios/.test(norm)
      ? true
      : undefined;

  const summaryParts: string[] = [];
  summaryParts.push(
    pointNumber ? `PT-${String(pointNumber).padStart(3, '0')}` : 'Novo Ponto',
  );
  summaryParts.push(status);
  summaryParts.push(
    `${poleType}${poleHeightM && poleLoadDaN ? ` ${poleHeightM}/${poleLoadDaN}` : ''}`,
  );
  if (structureMt) summaryParts.push(`MT ${structureMt}`);
  if (structureBt) summaryParts.push(`BT ${structureBt}`);
  if (luminaireType) summaryParts.push(`IP ${luminaireType}`);
  if (transformerKva) summaryParts.push(`Trafo ${transformerKva} kVA`);
  if (guyWireType) {
    summaryParts.push(
      guyWireType === 'SUBSOLO_PASSEIO' ? 'Estai Subsolo' : 'Estai Âncora',
    );
  }
  if (switchType) summaryParts.push(switchType);

  return {
    matched: true,
    action: 'CREATE_OR_UPDATE_POINT',
    pointNumber,
    status,
    poleType,
    poleHeightM,
    poleLoadDaN,
    structureMt,
    structureBt,
    luminaireType,
    luminairePowerW,
    transformerKva,
    hasSurgeArrester,
    guyWire,
    guyWireType,
    switchType,
    notes: `Lançado por voz: "${rawTranscript.trim()}"`,
    humanSummary: summaryParts.join(' • '),
  };
}
