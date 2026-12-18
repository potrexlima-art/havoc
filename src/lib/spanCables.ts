import type {
  NetworkSpan,
  NetworkType,
  SpanLabelMode,
  SurveyPoint,
} from '../types/models';

export const CEMIG_BT_MULTIPLEXED_CABLES = [
  '3x35+54,6 mm² Al Mux',
  '3x70+54,6 mm² Al Mux',
  '3x120+70 mm² Al Mux',
  '2x16+16 mm² Al Mux',
] as const;

export const CEMIG_BT_CONVENTIONAL_CABLES = [
  '2#4 AWG CA (Conv. BT Roldana)',
  '3#4 AWG CA (Conv. BT Roldana)',
  '3#2 AWG CA (Conv. BT Roldana)',
  '3#1/0 AWG CA (Conv. BT Roldana)',
  '4#2 AWG CA (Conv. BT Roldana)',
  '4#1/0 AWG CA (Conv. BT Roldana)',
  '3#1/0 CAA + 1#2 CAA (Nu)',
  '3#2 CAA + 1#4 CAA (Nu)',
] as const;

export const CEMIG_SUBTERRANEAN_CABLES = [
  '2x10mm² Cobre XLPE/EPR (Subt./IP)',
  '3x10mm² Cobre XLPE/EPR (Subt./IP)',
  '4x16mm² Cobre XLPE/EPR (Subt./IP)',
  '4x25mm² Cobre XLPE/EPR (Subt./IP)',
  '4x35mm² Cobre XLPE/EPR (Subt./IP)',
] as const;

export const CEMIG_BT_CABLE_PRESETS = [
  ...CEMIG_BT_MULTIPLEXED_CABLES,
  ...CEMIG_BT_CONVENTIONAL_CABLES,
  ...CEMIG_SUBTERRANEAN_CABLES,
  'Sem BT',
] as const;

export function isConventionalBtCable(cable?: string): boolean {
  if (!cable) return false;
  const c = cable.trim();
  if (!c || /mux|subt\./i.test(c)) return false;
  return /conv\.|roldana|\(nu\)|awg\s+ca\b|caa\b/i.test(c);
}

export function resolveSpanBtTopology(
  span: Pick<NetworkSpan, 'btTopology' | 'cableBt' | 'cableType' | 'networkType'>,
): 'CONVENCIONAL' | 'MULTIPLEXADA' | undefined {
  if (span.networkType === 'MT' || span.networkType === 'IP') return undefined;
  if (span.btTopology === 'CONVENCIONAL' || span.btTopology === 'MULTIPLEXADA') {
    return span.btTopology;
  }
  const probe = `${span.cableBt ?? ''} ${span.cableType ?? ''}`.trim();
  if (isConventionalBtCable(probe)) return 'CONVENCIONAL';
  if (/mux/i.test(probe)) return 'MULTIPLEXADA';
  return undefined;
}

export const CEMIG_MT_CABLE_PRESETS = [
  '3#1/0 AWG CAA',
  '3#2 AWG CAA',
  '3#4 AWG CAA',
  '3#4/0 AWG CAA',
  '3#336,4 MCM CAA',
  '1#4 AWG CAA',
  '1#2 AWG CAA',
  '1#1/0 AWG CAA',
  'Aço Galvanizado 3 fios (MRT)',
  '3#50mm² XLPE + Mensageiro 9,5mm',
  '3#150mm² XLPE + Mensageiro 9,5mm',
  '3#185mm² XLPE + Mensageiro 9,5mm',
  'Sem MT',
] as const;

export const CABLE_TBD_VALUE = 'A_DEFINIR';
export const CABLE_TBD_OPTION_LABEL = 'A ser definido pelo projetista';
export const CABLE_TBD_REPORT_LABEL = 'A definir';

export function isCableToBeDefined(value?: string): boolean {
  if (!value) return false;
  const norm = value
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return (
    norm === 'A_DEFINIR' ||
    norm === 'A DEFINIR' ||
    norm === 'A SER DEFINIDO PELO PROJETISTA' ||
    norm === 'A DEFINIR PELO PROJETISTA'
  );
}

function isNoCable(value?: string): boolean {
  if (!value) return true;
  if (isCableToBeDefined(value)) return false;
  const v = value.trim().toLowerCase();
  return !v || v === 'sem bt' || v === 'sem mt' || v === 'nenhum' || v === '-';
}

export function formatCableForReport(value?: string): string {
  if (isCableToBeDefined(value)) return CABLE_TBD_REPORT_LABEL;
  if (isNoCable(value)) return '';
  return value!.trim();
}

function shortenCableForCroqui(raw: string): string {
  if (isCableToBeDefined(raw)) return CABLE_TBD_REPORT_LABEL;
  return raw
    .replace(/\s*AWG\s*/gi, ' ')
    .replace(/\s*MCM\s*/gi, ' ')
    .replace(/mm²\s*Al\s*Mux/gi, 'Mux')
    .replace(/mm²\s*Multiplexado/gi, 'Mux')
    .replace(/mm²\s*Protegido\s*\(Compacta\)/gi, 'mm² Comp.')
    .replace(/Multiplex\s*/gi, 'Mux ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildCombinedCableType(
  networkType: NetworkType,
  cableMt?: string,
  cableBt?: string,
): string {
  const parts: string[] = [];
  const fmtMt = formatCableForReport(cableMt);
  const fmtBt = formatCableForReport(cableBt);
  if (networkType !== 'BT' && networkType !== 'IP' && fmtMt) {
    parts.push(`MT: ${fmtMt}`);
  }
  if (networkType !== 'MT' && fmtBt) {
    parts.push(`BT: ${fmtBt}`);
  }
  if (parts.length > 0) return parts.join(' | ');
  if (networkType === 'IP') return 'Rede Exclusiva IP';
  return 'Condutor padrão';
}

export function resolveSpanCables(span: NetworkSpan): {
  mt: string;
  bt: string;
} {
  let mt = span.cableMt?.trim() ?? '';
  let bt = span.cableBt?.trim() ?? '';

  if (!mt && !bt && span.cableType) {
    if (span.networkType === 'MT') {
      mt = span.cableType;
    } else if (span.networkType === 'BT') {
      bt = span.cableType;
    } else if (span.networkType === 'MT_BT') {
      const splitPlus = span.cableType.split(/\s*(?:\+|\||\/)\s*/);
      if (splitPlus.length >= 2) {
        mt = splitPlus[0].replace(/^MT:\s*/i, '').trim();
        bt = splitPlus[1].replace(/^BT:\s*/i, '').trim();
      } else {
        mt = span.cableType;
      }
    }
  }

  return {
    mt: span.networkType === 'BT' || span.networkType === 'IP' ? '' : formatCableForReport(mt),
    bt: span.networkType === 'MT' ? '' : formatCableForReport(bt),
  };
}

function formatSpanLengthM(lengthM: number): string {
  return Math.abs(lengthM - Math.round(lengthM)) < 0.05
    ? `${Math.round(lengthM)}m`
    : `${lengthM.toFixed(1)}m`;
}

export function formatSpanCroquiLabel(span: NetworkSpan): string {
  const effectiveLen =
    typeof span.manualLengthM === 'number' &&
    Number.isFinite(span.manualLengthM) &&
    span.manualLengthM > 0
      ? span.manualLengthM
      : span.lengthM;

  const subtSuffix =
    span.installationType === 'SUBTERRANEO'
      ? ` SUBT. (${(
          span.pavementCutType === 'PEDRA_BLOQUETE'
            ? 'PEDRA/BLOQ.'
            : span.pavementCutType || 'TERRA'
        ).toUpperCase()})`
      : '';

  if (span.labelMode === 'LENGTH_ONLY') {
    return `${formatSpanLengthM(effectiveLen)}${subtSuffix}`;
  }
  if (span.labelMode === 'VR') {
    return `VR = ${formatSpanLengthM(effectiveLen)}${subtSuffix}`;
  }
  const { mt, bt } = resolveSpanCables(span);
  const btTopology = resolveSpanBtTopology(span);
  const lenText = `${effectiveLen.toFixed(1)}m${subtSuffix}`;
  const parts = [lenText];
  if (mt) parts.push(`MT: ${shortenCableForCroqui(mt)}`);
  if (bt) {
    const shortBt = shortenCableForCroqui(bt);
    const btPrefix =
      btTopology === 'CONVENCIONAL' && !/conv\.|roldana|\(nu\)/i.test(shortBt)
        ? 'BT Conv'
        : 'BT';
    parts.push(`${btPrefix}: ${shortBt}`);
  }
  if (!mt && !bt) {
    const fallbackCable = isCableToBeDefined(span.cableType)
      ? CABLE_TBD_REPORT_LABEL
      : span.cableType || span.networkType;
    parts.push(span.networkType === 'IP' ? 'IP' : fallbackCable);
  }
  return parts.join(' | ');
}

/**
 * Formata rótulos separados por lado para vãos Mista (MT Tracejada + BT Contínua):
 * - `mtLabel`: distância efetiva + condutor MT
 * - `btLabel`: condutor BT + altura do neutro `H(N):XXm` quando informada
 */
export function formatParallelMtBtTrackLabels(span: NetworkSpan): {
  mtLabel: string;
  btLabel: string;
} {
  const effectiveLen =
    typeof span.manualLengthM === 'number' &&
    Number.isFinite(span.manualLengthM) &&
    span.manualLengthM > 0
      ? span.manualLengthM
      : span.lengthM;
  const { mt, bt } = resolveSpanCables(span);
  const btTopology = resolveSpanBtTopology(span);
  const shortMt = mt ? shortenCableForCroqui(mt) : 'MT';
  const shortBt = bt ? shortenCableForCroqui(bt) : 'BT';
  const btPrefix =
    btTopology === 'CONVENCIONAL' && !/conv\.|roldana|\(nu\)/i.test(shortBt)
      ? 'BT Conv'
      : 'BT';
  const hNSuffix =
    typeof span.neutralHeightM === 'number' &&
    Number.isFinite(span.neutralHeightM) &&
    span.neutralHeightM > 0
      ? ` | H(N):${span.neutralHeightM}m`
      : '';
  return {
    mtLabel: `${effectiveLen.toFixed(1)}m | MT: ${shortMt}`,
    btLabel: `${btPrefix}: ${shortBt}${hNSuffix}`,
  };
}

/**
 * Deduplicates repeated conductor labels across consecutive identical spans (Remo standard):
 * keeps 'FULL' on the first span of each circuit/cable run or whenever cable/status changes,
 * and sets 'LENGTH_ONLY' on identical consecutive spans (preserving 'VR' if already set).
 */
export function computeDeduplicatedSpanLabelModes(
  spans: NetworkSpan[],
  points: SurveyPoint[],
): Array<{ spanId: string; labelMode: SpanLabelMode }> {
  const seqById = new Map<string, number>();
  for (const pt of points) {
    seqById.set(pt.id, pt.sequenceNumber);
  }

  const ordered = [...spans].sort((a, b) => {
    const seqA = Math.min(
      seqById.get(a.fromPointId) ?? 99999,
      seqById.get(a.toPointId) ?? 99999,
    );
    const seqB = Math.min(
      seqById.get(b.fromPointId) ?? 99999,
      seqById.get(b.toPointId) ?? 99999,
    );
    if (seqA !== seqB) return seqA - seqB;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const updates: Array<{ spanId: string; labelMode: SpanLabelMode }> = [];
  let prevSig: string | null = null;
  let prevPts = new Set<string>();

  for (const sp of ordered) {
    const { mt, bt } = resolveSpanCables(sp);
    const sig = `${sp.status}|${sp.networkType}|${mt}|${bt}|${sp.cableType}`;
    if (sp.labelMode === 'VR') {
      prevSig = sig;
      prevPts = new Set([sp.fromPointId, sp.toPointId]);
      continue;
    }

    const isConnectedToPrev =
      prevPts.has(sp.fromPointId) || prevPts.has(sp.toPointId);
    const targetMode: SpanLabelMode =
      prevSig !== null && isConnectedToPrev && sig === prevSig
        ? 'LENGTH_ONLY'
        : 'FULL';

    if ((sp.labelMode ?? 'FULL') !== targetMode) {
      updates.push({ spanId: sp.id, labelMode: targetMode });
    }
    prevSig = sig;
    prevPts = new Set([sp.fromPointId, sp.toPointId]);
  }

  return updates;
}

export function formatSpanFullCableSummary(span: NetworkSpan): string {
  const { mt, bt } = resolveSpanCables(span);
  const btTopology = resolveSpanBtTopology(span);
  const parts: string[] = [];
  if (mt) parts.push(`MT: ${mt}`);
  if (bt) {
    const btPrefix =
      btTopology === 'CONVENCIONAL' && !/conv\.|roldana|\(nu\)/i.test(bt)
        ? 'BT Conv'
        : 'BT';
    parts.push(`${btPrefix}: ${bt}`);
  }
  if (parts.length === 0) {
    return isCableToBeDefined(span.cableType)
      ? CABLE_TBD_REPORT_LABEL
      : span.cableType || span.networkType;
  }
  return parts.join(' | ');
}
