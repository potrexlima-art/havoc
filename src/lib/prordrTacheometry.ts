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
 * Converte ângulo decimal em graus para formato DMS `DD°MM'SS"`.
 */
export function formatDegToDms(deg: number): string {
  const safe = normalizeAngle360(Number.isFinite(deg) ? deg : 0);
  let totalSec = Math.round(safe * 3600);
  const fullCircle = 360 * 3600;
  if (totalSec >= fullCircle) totalSec -= fullCircle;
  const d = Math.floor(totalSec / 3600);
  const rem = totalSec % 3600;
  const m = Math.floor(rem / 60);
  const s = rem % 60;
  return `${String(d).padStart(2, '0')}°${String(m).padStart(2, '0')}'${String(s).padStart(2, '0')}"`;
}

/**
 * Interpreta string DMS (`12°34'56"` ou `12 34 56`) ou decimal (`12.58`) para graus decimais.
 */
export function parseDmsToDeg(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  const dmsMatch = clean.match(
    /^(-?\d+(?:[.,]\d+)?)[°\s:]+(\d+(?:[.,]\d+)?)['\s:]*(\d+(?:[.,]\d+)?)?["']?$/,
  );
  if (dmsMatch) {
    const d = Number(dmsMatch[1].replace(',', '.'));
    const m = Number((dmsMatch[2] ?? '0').replace(',', '.'));
    const s = Number((dmsMatch[3] ?? '0').replace(',', '.'));
    if ([d, m, s].every(Number.isFinite)) {
      const sign = d < 0 ? -1 : 1;
      return normalizeAngle360(sign * (Math.abs(d) + m / 60 + s / 3600));
    }
  }
  const num = Number(clean.replace(',', '.').replace(/[°'"]/g, ''));
  return Number.isFinite(num) ? normalizeAngle360(num) : null;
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
 * gera Azimute, Hz (com Ré zerada em 00°00'00"), Ângulo Zenital Z, DH, ΔZ e fios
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
    hzDms: formatDegToDms(hzDeg),
    zenithDeg,
    zenithDms: formatDegToDms(zenithDeg),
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
    description: [pt.poleType !== 'PONTO_TOPOGRAFICO' ? 'Poste' : 'Topog.', pt.structureMt, pt.structureBt]
      .filter(Boolean)
      .join(' '),
  };
}

/**
 * Gera automaticamente a Caderneta Taqueométrica PRORDR (padrão REMO Engenharia)
 * a partir dos pontos levantados em campo, aplicando mudança de estação e Ré zerada
 * (`00°00'00"`) sempre que a deflexão em curva ultrapassar `stationChangeThresholdDeg` (3°).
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

      // Visada de Ré zerada (00°00'00") na estação anterior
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
          notes: `Ré zerada 00°00'00" (curva ${deflection.toFixed(1)}° > ${thresholdDeg}°)`,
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
 * Recalcula DH, ΔZ, Cota Z e DMS a partir de edição manual direta na caderneta PRORDR.
 */
export function recomputePrordrRowFromManualEdit(
  row: PrordrTacheometricRow,
): PrordrTacheometricRow {
  const safeHz = normalizeAngle360(Number.isFinite(row.hzDeg) ? row.hzDeg : 0);
  const safeZen = Math.max(
    1,
    Math.min(179, Number.isFinite(row.zenithDeg) ? row.zenithDeg : 90),
  );
  const zRad = (safeZen * Math.PI) / 180;
  const sinZ = Math.sin(zRad);
  const fs = Number(row.fsM) || 0;
  const fi = Number(row.fiM) || 0;
  const fm = Number(row.fmM) || Number(((fs + fi) / 2).toFixed(3));
  const hi = Number(row.instrumentHeightM) || 1.5;

  const stadia = Math.max(0, fs - fi);
  const dh = Number((100 * stadia * sinZ * sinZ).toFixed(2));
  const tanZ = Math.tan(zRad);
  const deltaZM =
    dh >= 0.01 && Math.abs(90 - safeZen) > 1e-4 && Math.abs(tanZ) > 1e-6
      ? Number((dh / tanZ + hi - fm).toFixed(3))
      : Number((hi - fm).toFixed(3));

  const targetElev = Number((row.stationElevationM + deltaZM).toFixed(3));

  return {
    ...row,
    hzDeg: safeHz,
    hzDms: formatDegToDms(safeHz),
    zenithDeg: safeZen,
    zenithDms: formatDegToDms(safeZen),
    fsM: Number(fs.toFixed(3)),
    fmM: Number(fm.toFixed(3)),
    fiM: Number(fi.toFixed(3)),
    instrumentHeightM: Number(hi.toFixed(3)),
    horizontalDistM: dh,
    deltaZM,
    targetElevationM: targetElev,
  };
}
