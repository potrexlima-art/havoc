import type { NetworkSpan, NetworkType } from '../types/models';

export const CEMIG_BT_CABLE_PRESETS = [
  '3x70+54,6 mm² Al Mux',
  '3x35+54,6 mm² Al Mux',
  '3x120+70 mm² Al Mux',
  'Nu 2 AWG Al',
  'Sem BT',
] as const;

export const CEMIG_MT_CABLE_PRESETS = [
  '3x1/0 AWG CAA',
  '3x4/0 AWG CAA',
  '3x336,4 MCM CAA',
  '3x50 mm² Protegido (Compacta)',
  '3x150 mm² Protegido (Compacta)',
  'Sem MT',
] as const;

function isNoCable(value?: string): boolean {
  if (!value) return true;
  const v = value.trim().toLowerCase();
  return !v || v === 'sem bt' || v === 'sem mt' || v === 'nenhum' || v === '-';
}

function shortenCableForCroqui(raw: string): string {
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
  if (networkType !== 'BT' && networkType !== 'IP' && !isNoCable(cableMt)) {
    parts.push(`MT: ${cableMt!.trim()}`);
  }
  if (networkType !== 'MT' && !isNoCable(cableBt)) {
    parts.push(`BT: ${cableBt!.trim()}`);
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
    mt: isNoCable(mt) || span.networkType === 'BT' || span.networkType === 'IP' ? '' : mt,
    bt: isNoCable(bt) || span.networkType === 'MT' ? '' : bt,
  };
}

export function formatSpanCroquiLabel(span: NetworkSpan): string {
  const { mt, bt } = resolveSpanCables(span);
  const parts = [`${span.lengthM.toFixed(1)}m`];
  if (mt) parts.push(`MT: ${shortenCableForCroqui(mt)}`);
  if (bt) parts.push(`BT: ${shortenCableForCroqui(bt)}`);
  if (!mt && !bt) {
    parts.push(span.networkType === 'IP' ? 'IP' : span.cableType || span.networkType);
  }
  return parts.join(' | ');
}

export function formatSpanFullCableSummary(span: NetworkSpan): string {
  const { mt, bt } = resolveSpanCables(span);
  const parts: string[] = [];
  if (mt) parts.push(`MT: ${mt}`);
  if (bt) parts.push(`BT: ${bt}`);
  if (parts.length === 0) return span.cableType || span.networkType;
  return parts.join(' | ');
}
