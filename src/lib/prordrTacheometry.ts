import {
  formatPointBtStructureLabel,
  formatPointMtStructureLabel,
} from './remoCemigFormatting';
import type {
  PrordrSightKind,
  PrordrTacheometricRow,
  SurveyPoint,
} from '../types/models';

export function normalizeAngle360(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

/**
 * Converte ângulo decimal em graus para formato DM `DD°MM'` / `DDD°MM'` (sem segundos).
 */
export function formatDegToDm(deg: number): string {
  const safe = normalizeAngle360(Number.isFinite(deg) ? deg : 0);
  let totalMin = Math.round(safe * 60);
  const fullCircle = 360 * 60;
  if (totalMin >= fullCircle) totalMin -= fullCircle;
  const d = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(d).padStart(2, '0')}°${String(m).padStart(2, '0')}'`;
}

/**
 * Alias de compatibilidade: formata ângulo decimal para Graus e Minutos (`DD°MM'`).
 */
export function formatDegToDms(deg: number): string {
  return formatDegToDm(deg);
}

function formatDigitsAsDmMask(digits: string): string {
  if (!digits) return '';
  if (digits.length <= 3) return digits;
  if (digits.length === 4) {
    const d2 = digits.slice(0, 2);
    const m2 = digits.slice(2, 4);
    const d3 = Number(digits.slice(0, 3));
    if (Number(m2) > 59 && d3 <= 360) {
      return `${digits.slice(0, 3)}°${digits.slice(3)}`;
    }
    return `${d2}°${m2}'`;
  }
  const d3 = digits.slice(0, 3);
  const m2 = digits.slice(3, 5);
  return `${d3}°${m2}'`;
}

/**
 * Converte ou trunca string legada com segundos (`287°04'18"`, `00°00'00"`, `287 04 18`)
 * ou já em Graus e Minutos (`287°04'`, `85°36'`) para o formato `DD°MM'` / `DDD°MM'`.
 */
export function normalizeAngleDmString(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';

  const legacyDmsMatch = clean.match(
    /^(-?\d{1,3})\s*[°\s:]\s*(\d{1,2})\s*['\s:]+\s*(\d{1,2})[\s"']*$/,
  );
  if (legacyDmsMatch) {
    const d = Math.abs(Number(legacyDmsMatch[1]));
    const m = Number(legacyDmsMatch[2]);
    if (Number.isFinite(d) && Number.isFinite(m)) {
      const totalMin = d * 60 + m;
      const fullCircle = 360 * 60;
      const wrapped = ((totalMin % fullCircle) + fullCircle) % fullCircle;
      const outD = Math.floor(wrapped / 60);
      const outM = wrapped % 60;
      return `${String(outD).padStart(2, '0')}°${String(outM).padStart(2, '0')}'`;
    }
  }

  const dmMatch = clean.match(/^(-?\d{1,3})\s*[°\s:]\s*(\d{1,2})[\s']*$/);
  if (dmMatch) {
    const d = Math.abs(Number(dmMatch[1]));
    const m = Number(dmMatch[2]);
    if (Number.isFinite(d) && Number.isFinite(m)) {
      const totalMin = d * 60 + m;
      const fullCircle = 360 * 60;
      const wrapped = ((totalMin % fullCircle) + fullCircle) % fullCircle;
      const outD = Math.floor(wrapped / 60);
      const outM = wrapped % 60;
      return `${String(outD).padStart(2, '0')}°${String(outM).padStart(2, '0')}'`;
    }
  }

  const parsed = parseDmToDeg(clean);
  return parsed !== null ? formatDegToDm(parsed) : '';
}

/**
 * Máscara de digitação automática para ângulos em Graus e Minutos (`DDD°MM'`), sem segundos (`"`).
 * Exemplos: `28704` -> `287°04'`, `8536` -> `85°36'`, `287°04'18"` -> `287°04'`.
 */
export function maskAngleDmInput(raw: string, prev = ''): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Permite apagar normalmente quando o cursor está após o `'` final
  if (prev.endsWith("'") && raw === prev.slice(0, -1)) {
    const prevDigits = prev.replace(/\D/g, '');
    return formatDigitsAsDmMask(prevDigits.slice(0, -1));
  }

  // Valor legado colado com segundos (`287°04'18"`, `00°00'00"`, `287 04 18`)
  const legacyThreeGroups = trimmed.match(
    /^(-?\d{1,3})\s*[°\s:]\s*(\d{1,2})\s*['\s:]+\s*(\d{1,2})[\s"']*$/,
  );
  if (legacyThreeGroups || trimmed.includes('"')) {
    const normalized = normalizeAngleDmString(trimmed);
    if (normalized) return normalized;
  }

  // Edição com separador explícito (`°`, `:`, espaço), exceto quando continuando digitação após `'`
  const hasTrailingDigitAfterMinuteQuote = /'\s*\d+$/.test(trimmed);
  if (!hasTrailingDigitAfterMinuteQuote && /[°:\s]/.test(trimmed)) {
    const explicitMatch = trimmed.match(/^(\d{1,3})[°:\s]+(\d{0,2})'?$/);
    if (explicitMatch) {
      const degPart = explicitMatch[1];
      const minPart = explicitMatch[2];
      if (minPart.length === 0) return `${degPart}°`;
      if (minPart.length === 1) return `${degPart}°${minPart}`;
      return `${degPart}°${minPart}'`;
    }
  }

  let digits = trimmed.replace(/\D/g, '');
  const prevDigits = prev.replace(/\D/g, '');

  // Valor numérico legado colado com segundos (`853618` -> `8536`, `2870418` -> `28704`)
  if (digits.length === 6 && prevDigits.length <= 4) {
    digits = digits.slice(0, 4);
  } else if (digits.length >= 7 && prevDigits.length <= 4) {
    digits = digits.slice(0, 5);
  } else if (digits.length > 5) {
    digits = digits.slice(0, 5);
  }

  if (digits.length === 5 && Number(digits.slice(0, 3)) > 360) {
    if (prev && prevDigits.length === 4) {
      return prev;
    }
    digits = digits.slice(0, 4);
  }

  return formatDigitsAsDmMask(digits);
}

/**
 * Interpreta string de ângulo em Graus e Minutos (`287°04'`, `85°36'`, `00°00'`, `287 04`, `28704`),
 * legado DMS truncando segundos (`287°04'18"` -> `graus + minutos / 60`) ou decimal (`85.6`)
 * para graus decimais.
 */
export function parseDmToDeg(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  const dmMatch = clean.match(
    /^(-?\d+(?:[.,]\d+)?)[°\s:]+(\d+(?:[.,]\d+)?)?(?:['\s:]+(\d+(?:[.,]\d+)?))?["']*$/,
  );
  if (dmMatch) {
    const d = Number(dmMatch[1].replace(',', '.'));
    const m = Number((dmMatch[2] ?? '0').replace(',', '.'));
    if (Number.isFinite(d) && Number.isFinite(m)) {
      const sign = d < 0 ? -1 : 1;
      return normalizeAngle360(sign * (Math.abs(d) + m / 60));
    }
  }
  if (/^\d{4}$/.test(clean)) {
    const d = Number(clean.slice(0, 2));
    const m = Number(clean.slice(2, 4));
    if (m <= 59) {
      return normalizeAngle360(d + m / 60);
    }
  }
  if (/^\d{5}$/.test(clean)) {
    const d = Number(clean.slice(0, 3));
    const m = Number(clean.slice(3, 5));
    if (d <= 360 && m <= 59) {
      return normalizeAngle360(d + m / 60);
    }
  }
  const num = Number(clean.replace(',', '.').replace(/[°'"]/g, ''));
  return Number.isFinite(num) ? normalizeAngle360(num) : null;
}

/**
 * Alias de compatibilidade: interpreta ângulo DM/DMS para graus decimais (`graus + minutos / 60`).
 */
export function parseDmsToDeg(raw: string): number | null {
  return parseDmToDeg(raw);
}

/**
 * Normaliza/trunca os campos Hz e Z de uma linha da Caderneta PRORDR para Graus e Minutos (`DDD°MM'`),
 * convertendo registros legados que contenham segundos (`287°04'18"`).
 */
export function normalizePrordrRowAnglesToDm(
  row: PrordrTacheometricRow,
): PrordrTacheometricRow {
  const hzHasLegacySec = /["]|^\s*-?\d+\s*[°\s:]\s*\d+\s*['\s:]+\s*\d+/.test(
    row.hzDms ?? '',
  );
  const zHasLegacySec = /["]|^\s*-?\d+\s*[°\s:]\s*\d+\s*['\s:]+\s*\d+/.test(
    row.zenithDms ?? '',
  );

  const normalizedHzStr =
    (row.hzDms ? normalizeAngleDmString(row.hzDms) : '') ||
    formatDegToDm(row.hzDeg);
  const normalizedZStr =
    (row.zenithDms ? normalizeAngleDmString(row.zenithDms) : '') ||
    formatDegToDm(row.zenithDeg);

  const hzDeg = hzHasLegacySec
    ? (parseDmToDeg(normalizedHzStr) ?? normalizeAngle360(row.hzDeg))
    : Number.isFinite(row.hzDeg)
      ? normalizeAngle360(row.hzDeg)
      : (parseDmToDeg(normalizedHzStr) ?? 0);

  const zenithDeg = zHasLegacySec
    ? (parseDmToDeg(normalizedZStr) ?? row.zenithDeg)
    : Number.isFinite(row.zenithDeg)
      ? row.zenithDeg
      : (parseDmToDeg(normalizedZStr) ?? 90);

  return {
    ...row,
    hzDeg,
    hzDms: normalizedHzStr,
    zenithDeg,
    zenithDms: normalizedZStr,
  };
}

/**
 * Calcula azimute topográfico (0° Norte, sentido horário) entre duas coordenadas UTM.
 */
export function computeAzimuthDeg(
  e1: number,
  n1: number,
  e2: number,
  n2: number,
): number {
  const dE = e2 - e1;
  const dN = n2 - n1;
  if (Math.hypot(dE, dN) < 1e-6) return 0;
  const rad = Math.atan2(dE, dN);
  return Number(normalizeAngle360((rad * 180) / Math.PI).toFixed(4));
}

/**
 * Calcula deflexão angular absoluta [0°, 180°] entre dois azimutes consecutivos.
 */
export function computeAlignmentDeflectionDeg(
  azIncomingDeg: number,
  azOutgoingDeg: number,
): number {
  const diff = Math.abs(
    normalizeAngle360(azOutgoingDeg) - normalizeAngle360(azIncomingDeg),
  );
  const folded = diff > 180 ? 360 - diff : diff;
  return Number(folded.toFixed(2));
}

export interface ReverseSightPointRef {
  code: string;
  easting: number;
  northing: number;
  elevationM: number;
  description?: string;
}

/**
 * Cálculo taqueométrico reverso exato: a partir de estação e ponto visado (UTM + cota Z),
 * gera Azimute, Hz (com Ré zerada em 00°00'), Ângulo Zenital Z, DH, ΔZ e fios
 * estadimétricos FS, FM, FI coerentes com DH = 100·(FS-FI)·sen²(Z) e ΔZ = DH·cot(Z)+HI-FM.
 */
export function computeReverseTacheometrySight(params: {
  id: string;
  station: ReverseSightPointRef;
  target: ReverseSightPointRef;
  sightKind: PrordrSightKind;
  instrumentHeightM?: number;
  targetFmM?: number;
  backsightAzimuthDeg?: number;
  deflectionDeg?: number;
  isStationChange?: boolean;
  notes?: string;
}): PrordrTacheometricRow {
  const hi = Number((params.instrumentHeightM ?? 1.5).toFixed(3));
  const dE = params.target.easting - params.station.easting;
  const dN = params.target.northing - params.station.northing;
  const dh = Number(Math.hypot(dE, dN).toFixed(3));
  const deltaZPts = params.target.elevationM - params.station.elevationM;
  const azimuthDeg = computeAzimuthDeg(
    params.station.easting,
    params.station.northing,
    params.target.easting,
    params.target.northing,
  );

  const hzDeg =
    params.sightKind === 'RE'
      ? 0
      : params.backsightAzimuthDeg !== undefined
        ? Number(normalizeAngle360(azimuthDeg - params.backsightAzimuthDeg).toFixed(4))
        : azimuthDeg;

  let fm = Math.max(0.2, Number((params.targetFmM ?? 1.5).toFixed(3)));
  let zRad = Math.PI / 2;
  let g = 0;

  if (dh >= 0.01) {
    const computeZAndG = (curFm: number) => {
      const slopeAngle = Math.atan2(deltaZPts - hi + curFm, dh);
      const zen = Math.PI / 2 - slopeAngle;
      const sinZ = Math.max(0.1, Math.sin(zen));
      const gen = dh / (100 * sinZ * sinZ);
      return { zen, gen };
    };
    const pass1 = computeZAndG(fm);
    zRad = pass1.zen;
    g = pass1.gen;
    if (fm - g / 2 < 0.1) {
      fm = Number((g / 2 + 0.15).toFixed(3));
      const pass2 = computeZAndG(fm);
      zRad = pass2.zen;
      g = pass2.gen;
    }
  }

  const zenithDeg = Number(((zRad * 180) / Math.PI).toFixed(4));
  const fsM = Number((fm + g / 2).toFixed(3));
  const fmM = Number(fm.toFixed(3));
  const fiM = Number(Math.max(0, fm - g / 2).toFixed(3));

  const sinZ = Math.sin(zRad);
  const calcDh =
    dh >= 0.01
      ? Number((100 * (fsM - fiM) * sinZ * sinZ).toFixed(2))
      : 0;
  const tanZ = Math.tan(zRad);
  const calcDeltaZ =
    calcDh >= 0.01 && Math.abs(Math.PI / 2 - zRad) > 1e-6 && Math.abs(tanZ) > 1e-6
      ? Number((calcDh / tanZ + hi - fmM).toFixed(3))
      : Number((hi - fmM).toFixed(3));

  return {
    id: params.id,
    stationCode: params.station.code,
    stationEasting: Number(params.station.easting.toFixed(3)),
    stationNorthing: Number(params.station.northing.toFixed(3)),
    stationElevationM: Number(params.station.elevationM.toFixed(3)),
    instrumentHeightM: hi,
    targetCode: params.target.code,
    sightKind: params.sightKind,
    azimuthDeg,
    hzDeg,
    hzDms: formatDegToDm(hzDeg),
    zenithDeg,
    zenithDms: formatDegToDm(zenithDeg),
    fsM,
    fmM,
    fiM,
    horizontalDistM: calcDh,
    deltaZM: calcDeltaZ,
    targetEasting: Number(params.target.easting.toFixed(3)),
    targetNorthing: Number(params.target.northing.toFixed(3)),
    targetElevationM: Number((params.station.elevationM + calcDeltaZ).toFixed(3)),
    deflectionDeg: params.deflectionDeg,
    isStationChange: params.isStationChange,
    description: params.target.description ?? params.target.code,
    notes: params.notes ?? '',
  };
}

function pointToRef(pt: SurveyPoint): ReverseSightPointRef {
  return {
    code: pt.code,
    easting: pt.easting,
    northing: pt.northing,
    elevationM: pt.elevation,
    description: [
      pt.poleType !== 'PONTO_TOPOGRAFICO' ? 'Poste' : 'Topog.',
      formatPointMtStructureLabel(pt),
      formatPointBtStructureLabel(pt),
    ]
      .filter(Boolean)
      .join(' '),
  };
}

/**
 * Gera automaticamente a Caderneta Taqueométrica PRORDR (padrão REMO Engenharia)
 * a partir dos pontos levantados em campo, aplicando mudança de estação e Ré zerada
 * (`00°00'`) sempre que a deflexão em curva ultrapassar `stationChangeThresholdDeg` (3°).
 */
export function generatePrordrFieldbookFromPoints(
  points: SurveyPoint[],
  options?: {
    instrumentHeightM?: number;
    defaultFmM?: number;
    stationChangeThresholdDeg?: number;
  },
): PrordrTacheometricRow[] {
  const sorted = [...points].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  if (sorted.length < 2) return [];

  const hi = options?.instrumentHeightM ?? 1.5;
  const fm = options?.defaultFmM ?? 1.5;
  const thresholdDeg = options?.stationChangeThresholdDeg ?? 3;

  const rows: PrordrTacheometricRow[] = [];
  let currentStation = sorted[0];
  let backsightAz: number | undefined;
  let seqIdx = 1;

  // Primeira visada direta da estação inicial
  rows.push(
    computeReverseTacheometrySight({
      id: `prordr-${seqIdx++}`,
      station: pointToRef(currentStation),
      target: pointToRef(sorted[1]),
      sightKind: 'VANTE_IRRADIACAO',
      instrumentHeightM: hi,
      targetFmM: fm,
      backsightAzimuthDeg: backsightAz,
      notes: 'Visada inicial de alinhamento',
    }),
  );

  let prevAz = computeAzimuthDeg(
    sorted[0].easting,
    sorted[0].northing,
    sorted[1].easting,
    sorted[1].northing,
  );

  for (let i = 2; i < sorted.length; i++) {
    const vertex = sorted[i - 1];
    const nextPt = sorted[i];
    const azOut = computeAzimuthDeg(
      vertex.easting,
      vertex.northing,
      nextPt.easting,
      nextPt.northing,
    );
    const deflection = computeAlignmentDeflectionDeg(prevAz, azOut);

    if (deflection > thresholdDeg) {
      // Marca a visada para o vértice como Vante de Mudança de Estação
      const lastRow = rows[rows.length - 1];
      if (lastRow && lastRow.targetCode === vertex.code) {
        lastRow.sightKind = 'VANTE_ESTACAO';
        lastRow.isStationChange = true;
        lastRow.deflectionDeg = deflection;
        lastRow.notes = `Deflexão ${deflection.toFixed(1)}° > ${thresholdDeg}° — Mudança de Estação`;
      }

      const prevStation = currentStation;
      currentStation = vertex;
      backsightAz = computeAzimuthDeg(
        currentStation.easting,
        currentStation.northing,
        prevStation.easting,
        prevStation.northing,
      );

      // Visada de Ré zerada (00°00') na estação anterior
      rows.push(
        computeReverseTacheometrySight({
          id: `prordr-${seqIdx++}`,
          station: pointToRef(currentStation),
          target: {
            ...pointToRef(prevStation),
            description: `Ré em ${prevStation.code}`,
          },
          sightKind: 'RE',
          instrumentHeightM: hi,
          targetFmM: fm,
          backsightAzimuthDeg: backsightAz,
          deflectionDeg: deflection,
          isStationChange: true,
          notes: `Ré zerada 00°00' (curva ${deflection.toFixed(1)}° > ${thresholdDeg}°)`,
        }),
      );

      // Prossegue vante a partir da nova estação
      rows.push(
        computeReverseTacheometrySight({
          id: `prordr-${seqIdx++}`,
          station: pointToRef(currentStation),
          target: pointToRef(nextPt),
          sightKind: 'VANTE_IRRADIACAO',
          instrumentHeightM: hi,
          targetFmM: fm,
          backsightAzimuthDeg: backsightAz,
          deflectionDeg: deflection,
          notes: `Prosseguimento após estação ${currentStation.code}`,
        }),
      );
    } else {
      rows.push(
        computeReverseTacheometrySight({
          id: `prordr-${seqIdx++}`,
          station: pointToRef(currentStation),
          target: pointToRef(nextPt),
          sightKind: 'VANTE_IRRADIACAO',
          instrumentHeightM: hi,
          targetFmM: fm,
          backsightAzimuthDeg: backsightAz,
          deflectionDeg: deflection,
          notes: `Tangente (${deflection.toFixed(1)}° ≤ ${thresholdDeg}° — mesma estação)`,
        }),
      );
    }

    prevAz = azOut;
  }

  return rows;
}

/**
 * Recalcula DH, ΔZ, Cota Z e DM (`DDD°MM'`) a partir de edição manual direta na caderneta PRORDR.
 */
export function recomputePrordrRowFromManualEdit(
  row: PrordrTacheometricRow,
  options?: { preserveDisplayStrings?: boolean },
): PrordrTacheometricRow {
  const parsedHz = Number.isFinite(row.hzDeg)
    ? row.hzDeg
    : (parseDmToDeg(row.hzDms) ?? 0);
  const parsedZen = Number.isFinite(row.zenithDeg)
    ? row.zenithDeg
    : (parseDmToDeg(row.zenithDms) ?? 90);
  const safeHz = normalizeAngle360(parsedHz);
  const safeZen = Math.max(0.1, Math.min(179.9, parsedZen));
  const zRad = (safeZen * Math.PI) / 180;
  const sinZ = Math.sin(zRad);
  const fs = Number(row.fsM) || 0;
  const fi = Number(row.fiM) || 0;
  const fm = Number.isFinite(row.fmM)
    ? Number(row.fmM)
    : Number(((fs + fi) / 2).toFixed(3));
  const hi = Number.isFinite(row.instrumentHeightM)
    ? Number(row.instrumentHeightM)
    : 1.5;

  let dh = 0;
  if (Number.isFinite(row.horizontalDistM) && row.horizontalDistM > 0) {
    dh = Number(Math.abs(row.horizontalDistM).toFixed(2));
  } else {
    // Fallback retroativo apenas para linhas legadas com estádia FS/FI e DH zerado
    const stadia = Math.max(0, fs - fi);
    dh = Number((100 * stadia * sinZ * sinZ).toFixed(2));
  }

  const cotZ = Math.abs(safeZen - 90) < 1e-6 ? 0 : 1 / Math.tan(zRad);
  const deltaZM = Number((Math.abs(dh) * cotZ + hi - fm).toFixed(3));

  const targetElev = Number((row.stationElevationM + deltaZM).toFixed(3));
  const preserveDisplay = options?.preserveDisplayStrings === true;

  return {
    ...row,
    hzDeg: safeHz,
    hzDms: preserveDisplay ? row.hzDms : formatDegToDm(safeHz),
    zenithDeg: safeZen,
    zenithDms: preserveDisplay ? row.zenithDms : formatDegToDm(safeZen),
    fsM: Number(fs.toFixed(3)),
    fmM: Number(fm.toFixed(3)),
    fiM: Number(fi.toFixed(3)),
    instrumentHeightM: Number(hi.toFixed(3)),
    horizontalDistM: dh,
    deltaZM,
    targetElevationM: targetElev,
  };
}

export interface PropagatePrordrOptions {
  enabled: boolean;
  initialStationElevationM?: number;
  referencePointElevations?: Record<string, number>;
}

export interface PropagatePrordrResult {
  rows: PrordrTacheometricRow[];
  diffsByRowId: Record<string, number | undefined>;
}

function normPrordrCode(s: string): string {
  return String(s ?? '').trim().toUpperCase();
}

/**
 * Propaga cotas em cadeia pela estação (E0 -> Vante/E1 -> Estação E1 -> Vante...),
 * recalculando ΔZ diretamente por DH, Z (DM), HI e FM:
 *   ΔZ = |DH| / tan(Z_rad) + HI - FM
 * Em visada de Ré para ponto conhecido/ajustado:
 *   Cota_Estacao = Cota_Re - ΔZ_Re
 */
export function propagatePrordrElevationsChain(
  rows: PrordrTacheometricRow[],
  options: PropagatePrordrOptions,
): PropagatePrordrResult {
  const diffsByRowId: Record<string, number | undefined> = {};
  if (rows.length === 0) {
    return { rows: [], diffsByRowId };
  }

  const refMap = options.referencePointElevations ?? {};

  if (!options.enabled) {
    const out = rows.map((raw) => {
      const r = recomputePrordrRowFromManualEdit(raw, { preserveDisplayStrings: true });
      const tgKey = normPrordrCode(r.targetCode);
      const refZ = refMap[tgKey];
      if (typeof refZ === 'number' && Number.isFinite(refZ)) {
        diffsByRowId[r.id] = Number((r.targetElevationM - refZ).toFixed(3));
      }
      return r;
    });
    return { rows: out, diffsByRowId };
  }

  const knownElev = new Map<string, number>();
  const firstStKey = normPrordrCode(rows[0].stationCode);
  const startElev =
    typeof options.initialStationElevationM === 'number' &&
    Number.isFinite(options.initialStationElevationM)
      ? Number(options.initialStationElevationM.toFixed(3))
      : rows[0].stationElevationM;
  knownElev.set(firstStKey, startElev);

  const out: PrordrTacheometricRow[] = [];

  for (const raw of rows) {
    const calc = recomputePrordrRowFromManualEdit(raw, { preserveDisplayStrings: true });
    const stKey = normPrordrCode(calc.stationCode);
    const tgKey = normPrordrCode(calc.targetCode);
    const deltaZM = calc.deltaZM;

    let stationElev = calc.stationElevationM;
    let targetElev = calc.targetElevationM;

    if (calc.sightKind === 'RE') {
      const refRe = refMap[tgKey];
      if (knownElev.has(tgKey)) {
        const cotaRe = knownElev.get(tgKey)!;
        stationElev = Number((cotaRe - deltaZM).toFixed(3));
        targetElev = Number(cotaRe.toFixed(3));
        knownElev.set(stKey, stationElev);
      } else if (typeof refRe === 'number' && Number.isFinite(refRe)) {
        const cotaRe = Number(refRe.toFixed(3));
        stationElev = Number((cotaRe - deltaZM).toFixed(3));
        targetElev = cotaRe;
        knownElev.set(tgKey, cotaRe);
        knownElev.set(stKey, stationElev);
      } else {
        stationElev = knownElev.get(stKey) ?? calc.stationElevationM;
        targetElev = Number((stationElev + deltaZM).toFixed(3));
        knownElev.set(stKey, stationElev);
        knownElev.set(tgKey, targetElev);
      }
    } else {
      if (knownElev.has(stKey)) {
        stationElev = knownElev.get(stKey)!;
      } else {
        knownElev.set(stKey, stationElev);
      }
      targetElev = Number((stationElev + deltaZM).toFixed(3));
      knownElev.set(tgKey, targetElev);
    }

    const refZ = refMap[tgKey];
    if (typeof refZ === 'number' && Number.isFinite(refZ)) {
      diffsByRowId[calc.id] = Number((targetElev - refZ).toFixed(3));
    }

    out.push({
      ...calc,
      stationElevationM: Number(stationElev.toFixed(3)),
      targetElevationM: Number(targetElev.toFixed(3)),
    });
  }

  return { rows: out, diffsByRowId };
}

export interface PrordrProfileNode {
  index: number;
  label: string;
  cumDistM: number;
  elevationM: number;
  zenithDms: string;
  sightKind?: PrordrTacheometricRow['sightKind'];
  isOriginStation: boolean;
  isOccupiedStation: boolean;
}

/**
 * Constrói a sequência ordenada de nós topográficos (distância acumulada × cota ajustada)
 * para o Perfil Topográfico simples (apenas terreno e pontos coletados).
 * Trata corretamente visadas de RÉ (ex.: estação no ponto 2 e ré no ponto 1) e mudança de estação,
 * normalizando o eixo X para iniciar sempre em 0,00 m.
 */
export function buildPrordrTopographicProfile(
  rows: PrordrTacheometricRow[],
): PrordrProfileNode[] {
  if (rows.length === 0) return [];

  const occupiedStationKeys = new Set<string>();
  rows.forEach((r) => {
    const key = normPrordrCode(r.stationCode);
    if (key) occupiedStationKeys.add(key);
  });

  const rawByKey = new Map<
    string,
    {
      key: string;
      label: string;
      pos: number;
      elevationM: number;
      zenithDms: string;
      sightKind?: PrordrTacheometricRow['sightKind'];
      isOriginStation: boolean;
      order: number;
    }
  >();

  let seq = 0;
  const first = rows[0];
  const firstStKey = normPrordrCode(first.stationCode || 'E0');
  if (occupiedStationKeys.size === 0 && firstStKey) {
    occupiedStationKeys.add(firstStKey);
  }
  rawByKey.set(firstStKey, {
    key: firstStKey,
    label: first.stationCode || 'E0',
    pos: 0,
    elevationM: first.stationElevationM,
    zenithDms: "90°00'",
    isOriginStation: true,
    order: seq++,
  });

  let lastPos = 0;

  rows.forEach((r) => {
    const stKey = normPrordrCode(r.stationCode || 'E0');
    const tgKey = normPrordrCode(r.targetCode || `PT-${seq}`);
    const absDh = Math.abs(Number(r.horizontalDistM) || 0);

    if (r.sightKind === 'RE') {
      const hasSt = rawByKey.has(stKey);
      const hasTg = rawByKey.has(tgKey);
      if (hasTg && !hasSt) {
        const tgNode = rawByKey.get(tgKey)!;
        const stPos = Number((tgNode.pos + absDh).toFixed(3));
        rawByKey.set(stKey, {
          key: stKey,
          label: r.stationCode || stKey,
          pos: stPos,
          elevationM: r.stationElevationM,
          zenithDms: "90°00'",
          isOriginStation: false,
          order: seq++,
        });
        lastPos = stPos;
      } else if (hasSt && !hasTg) {
        const stNode = rawByKey.get(stKey)!;
        const rePos = Number((stNode.pos - absDh).toFixed(3));
        rawByKey.set(tgKey, {
          key: tgKey,
          label: r.targetCode || tgKey,
          pos: rePos,
          elevationM: r.targetElevationM,
          zenithDms: r.zenithDms,
          sightKind: 'RE',
          isOriginStation: false,
          order: seq++,
        });
      } else if (!hasSt && !hasTg) {
        const rePos = lastPos;
        const stPos = Number((rePos + absDh).toFixed(3));
        rawByKey.set(tgKey, {
          key: tgKey,
          label: r.targetCode || tgKey,
          pos: rePos,
          elevationM: r.targetElevationM,
          zenithDms: r.zenithDms,
          sightKind: 'RE',
          isOriginStation: false,
          order: seq++,
        });
        rawByKey.set(stKey, {
          key: stKey,
          label: r.stationCode || stKey,
          pos: stPos,
          elevationM: r.stationElevationM,
          zenithDms: "90°00'",
          isOriginStation: false,
          order: seq++,
        });
        lastPos = stPos;
      }
      return;
    }

    if (!rawByKey.has(stKey)) {
      rawByKey.set(stKey, {
        key: stKey,
        label: r.stationCode || stKey,
        pos: lastPos,
        elevationM: r.stationElevationM,
        zenithDms: "90°00'",
        isOriginStation: false,
        order: seq++,
      });
    }

    const basePos = rawByKey.get(stKey)!.pos;
    const nextPos = Number((basePos + absDh).toFixed(3));
    lastPos = nextPos;
    const existing = rawByKey.get(tgKey);
    if (existing) {
      existing.elevationM = r.targetElevationM;
      existing.zenithDms = r.zenithDms;
      existing.sightKind = r.sightKind;
      existing.pos = nextPos;
    } else {
      rawByKey.set(tgKey, {
        key: tgKey,
        label: r.targetCode || `PT-${seq}`,
        pos: nextPos,
        elevationM: r.targetElevationM,
        zenithDms: r.zenithDms,
        sightKind: r.sightKind,
        isOriginStation: false,
        order: seq++,
      });
    }
  });

  const sorted = Array.from(rawByKey.values()).sort((a, b) =>
    Math.abs(a.pos - b.pos) > 1e-4 ? a.pos - b.pos : a.order - b.order,
  );
  const minPos = sorted[0]?.pos ?? 0;

  return sorted.map((item, idx) => ({
    index: idx,
    label: item.label,
    cumDistM: Number((item.pos - minPos).toFixed(2)),
    elevationM: item.elevationM,
    zenithDms: item.zenithDms,
    sightKind: item.sightKind,
    isOriginStation: item.isOriginStation,
    isOccupiedStation: occupiedStationKeys.has(item.key),
  }));
}

/**
 * Retorna a extensão acumulada alinhada com o Perfil Topográfico (Extensão Vante / Perfil),
 * evitando divergência entre os cards da caderneta e o cabeçalho do gráfico.
 */
export function computePrordrAlignedExtentM(rows: PrordrTacheometricRow[]): number {
  const nodes = buildPrordrTopographicProfile(rows);
  if (nodes.length === 0) return 0;
  const maxDist = Math.max(...nodes.map((n) => n.cumDistM));
  return Number((Number.isFinite(maxDist) ? maxDist : 0).toFixed(2));
}

export interface PrordrProfileLayoutConfig {
  boxLeft: number;
  boxRight: number;
  boxTop: number;
  plotLeft: number;
  plotRight: number;
  plotTop: number;
  plotBottom: number;
  edgeSafeMargin: number;
  minGapX: number;
  bottomLaneStepY: number;
  topLaneStepY: number;
  maxBottomLanes: number;
  maxTopLanes: number;
  stationTripodClearanceY: number;
  normalTopOffsetY: number;
  topMinY: number;
  measureTopLabelWidth: (node: PrordrProfileNode) => number;
  measureBottomLabelWidth: (node: PrordrProfileNode) => number;
}

export interface PrordrProfilePositionedNode {
  node: PrordrProfileNode;
  x: number;
  y: number;
  topLabelX: number;
  topLabelY: number;
  topAlign: 'left' | 'center' | 'right';
  topLane: number;
  topLeftBound: number;
  topRightBound: number;
  bottomLabelX: number;
  bottomStaggerY: number;
  bottomAlign: 'left' | 'center' | 'right';
  bottomLane: number;
  bottomLeftBound: number;
  bottomRightBound: number;
}

export interface PrordrProfilePlotLayout {
  minDistM: number;
  maxDistM: number;
  minZ: number;
  maxZ: number;
  spanZ: number;
  items: PrordrProfilePositionedNode[];
  stationItems: PrordrProfilePositionedNode[];
}

function placeLabelHorizontally(
  x: number,
  width: number,
  safeMinX: number,
  safeMaxX: number,
): {
  align: 'left' | 'center' | 'right';
  labelX: number;
  leftBound: number;
  rightBound: number;
} {
  if (x - width / 2 < safeMinX) {
    const labelX = Math.max(safeMinX, Math.min(x, safeMaxX - width));
    return {
      align: 'left',
      labelX,
      leftBound: labelX,
      rightBound: labelX + width,
    };
  }
  if (x + width / 2 > safeMaxX) {
    const labelX = Math.min(safeMaxX, Math.max(x, safeMinX + width));
    return {
      align: 'right',
      labelX,
      leftBound: labelX - width,
      rightBound: labelX,
    };
  }
  return {
    align: 'center',
    labelX: x,
    leftBound: x - width / 2,
    rightBound: x + width / 2,
  };
}

function pickLabelLane(
  laneRights: number[],
  leftBound: number,
  minGapX: number,
): number {
  for (let i = 0; i < laneRights.length; i += 1) {
    if (leftBound >= laneRights[i] + minGapX) {
      return i;
    }
  }
  let bestIdx = 0;
  let bestRight = laneRights[0];
  for (let i = 1; i < laneRights.length; i += 1) {
    if (laneRights[i] < bestRight) {
      bestRight = laneRights[i];
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Calcula coordenadas X/Y, limites verticais e posicionamento de rótulos sem corte
 * nem sobreposição horizontal para o Perfil Topográfico PRORDR (SVG e PDF).
 */
export function computePrordrProfilePlotLayout(
  nodes: PrordrProfileNode[],
  config: PrordrProfileLayoutConfig,
): PrordrProfilePlotLayout {
  if (nodes.length === 0) {
    return {
      minDistM: 0,
      maxDistM: 0,
      minZ: 0,
      maxZ: 1,
      spanZ: 1,
      items: [],
      stationItems: [],
    };
  }

  const dists = nodes.map((n) => n.cumDistM);
  const minDistM = Math.min(...dists);
  const maxDistM = Math.max(...dists);
  const distSpan = maxDistM - minDistM;

  const elevs = nodes.map((n) => n.elevationM);
  const minZRaw = Math.min(...elevs);
  const maxZRaw = Math.max(...elevs);
  const padZ = Math.max(0.5, (maxZRaw - minZRaw) * 0.22);
  const minZ = minZRaw - padZ;
  const maxZ = maxZRaw + padZ * 1.45;
  const spanZ = Math.max(1.0, maxZ - minZ);

  const toX = (d: number) =>
    nodes.length <= 1 || distSpan <= 1e-6
      ? (config.plotLeft + config.plotRight) / 2
      : config.plotLeft + ((d - minDistM) / distSpan) * (config.plotRight - config.plotLeft);
  const toY = (z: number) =>
    config.plotBottom - ((z - minZ) / spanZ) * (config.plotBottom - config.plotTop);

  const safeMinX = config.boxLeft + config.edgeSafeMargin;
  const safeMaxX = config.boxRight - config.edgeSafeMargin;
  const maxBottomLanes = Math.max(1, config.maxBottomLanes);
  const maxTopLanes = Math.max(1, config.maxTopLanes);
  const bottomLaneRight = Array<number>(maxBottomLanes).fill(-Infinity);
  const topLaneRight = Array<number>(maxTopLanes).fill(-Infinity);

  const items: PrordrProfilePositionedNode[] = nodes.map((node) => {
    const x = toX(node.cumDistM);
    const y = toY(node.elevationM);

    const topW = Math.max(1, config.measureTopLabelWidth(node));
    const topPos = placeLabelHorizontally(x, topW, safeMinX, safeMaxX);
    const topLane = pickLabelLane(topLaneRight, topPos.leftBound, config.minGapX);
    topLaneRight[topLane] = Math.max(topLaneRight[topLane], topPos.rightBound);
    const topOffset = node.isOccupiedStation
      ? config.stationTripodClearanceY
      : config.normalTopOffsetY;
    const topLabelY = Math.max(
      config.topMinY,
      y - topOffset - topLane * config.topLaneStepY,
    );

    const bottomW = Math.max(1, config.measureBottomLabelWidth(node));
    const bottomPos = placeLabelHorizontally(x, bottomW, safeMinX, safeMaxX);
    const bottomLane = pickLabelLane(bottomLaneRight, bottomPos.leftBound, config.minGapX);
    bottomLaneRight[bottomLane] = Math.max(bottomLaneRight[bottomLane], bottomPos.rightBound);
    const bottomStaggerY = bottomLane * config.bottomLaneStepY;

    return {
      node,
      x,
      y,
      topLabelX: topPos.labelX,
      topLabelY,
      topAlign: topPos.align,
      topLane,
      topLeftBound: topPos.leftBound,
      topRightBound: topPos.rightBound,
      bottomLabelX: bottomPos.labelX,
      bottomStaggerY,
      bottomAlign: bottomPos.align,
      bottomLane,
      bottomLeftBound: bottomPos.leftBound,
      bottomRightBound: bottomPos.rightBound,
    };
  });

  const stationItems = items.filter((it) => it.node.isOccupiedStation);

  return {
    minDistM,
    maxDistM,
    minZ,
    maxZ,
    spanZ,
    items,
    stationItems,
  };
}
