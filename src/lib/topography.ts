export interface PlanarVertex {
  label?: string;
  easting: number;
  northing: number;
}

export type DeflectionDirection = 'DIREITA' | 'ESQUERDA' | 'ALINHADO';

export interface Nd32Recommendation {
  suggestedStructureMt: string;
  suggestedStructureBt: string;
  guyWireRequired: boolean;
  guyWireType: string;
  rationale: string;
}

export interface ThreePointGeometryResult {
  distanceAB: number;
  distanceBC: number;
  azimuthAB: number;
  azimuthBA: number;
  azimuthBC: number;
  bearingAB: string;
  bearingBC: string;
  internalAngleDeg: number;
  externalAngleDeg: number;
  deflectionDeg: number;
  deflectionDirection: DeflectionDirection;
  bisectorAzimuthDeg: number;
  nd32Recommendation: Nd32Recommendation;
}

export function normalizeDeg(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

export function decimalToDms(deg: number): string {
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const minFloat = (abs - d) * 60;
  const m = Math.floor(minFloat);
  const s = ((minFloat - m) * 60).toFixed(1);
  const sign = deg < 0 ? '-' : '';
  return `${sign}${d}°${String(m).padStart(2, '0')}'${s.padStart(4, '0')}"`;
}

export function azimuthToBearing(azimuthDeg: number): string {
  const az = normalizeDeg(azimuthDeg);
  if (az === 0 || az === 360) return 'N 0°00\'00" (Norte)';
  if (az === 90) return '90°00\'00" E (Leste)';
  if (az === 180) return 'S 0°00\'00" (Sul)';
  if (az === 270) return '90°00\'00" W (Oeste)';
  if (az > 0 && az < 90) return `${decimalToDms(az)} NE`;
  if (az > 90 && az < 180) return `${decimalToDms(180 - az)} SE`;
  if (az > 180 && az < 270) return `${decimalToDms(az - 180)} SW`;
  return `${decimalToDms(360 - az)} NW`;
}

export function cardinalDirection(azimuthDeg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(normalizeDeg(azimuthDeg) / 45) % 8;
  return dirs[idx];
}

export function computeAzimuth(from: PlanarVertex, to: PlanarVertex): number {
  const dE = to.easting - from.easting;
  const dN = to.northing - from.northing;
  if (dE === 0 && dN === 0) return 0;
  const rad = Math.atan2(dE, dN);
  return normalizeDeg((rad * 180) / Math.PI);
}

export function recommendNd32Structure(
  deflectionDeg: number,
  maxSpanM: number,
): Nd32Recommendation {
  const absDef = Math.abs(deflectionDeg);

  if (absDef <= 6) {
    const longSpan = maxSpanM > 50;
    return {
      suggestedStructureMt: longSpan ? 'N2 (Tangente Dupla)' : 'N1 (Tangente Simples)',
      suggestedStructureBt: 'SI-1 (Passagem BT Multiplexada)',
      guyWireRequired: false,
      guyWireType: 'Não obrigatório para tangente em rede alinhada',
      rationale:
        absDef <= 2
          ? 'Trecho praticamente alinhado (deflexão <= 2°). Pela ND 3.2 / ND 2.7 utiliza-se estrutura tangente simples N1 (ou N2 em cruzamento/vão maior).'
          : 'Pequena deflexão (<= 6°) admissível em pino/isolador duplo (N2) conforme tração dos condutores na ND 3.2.',
    };
  }

  if (absDef <= 30) {
    return {
      suggestedStructureMt: 'N2 / B2 (Pequeno Ângulo c/ Isoladores Duplos)',
      suggestedStructureBt: 'SI-2 (Ângulo BT)',
      guyWireRequired: true,
      guyWireType: 'Estai de âncora ou poste reforçado (>= 300/400 daN) na bissetriz externa',
      rationale:
        'Deflexão entre 6° e 30°: exige estrutura de ângulo leve (N2/B2 com dupla amarração) e verificação da resultante transversal para estai ou poste de esforço maior (ND 3.2).',
    };
  }

  if (absDef <= 60) {
    return {
      suggestedStructureMt: 'N4 / CE2 (Ancoragem Dupla em Ângulo)',
      suggestedStructureBt: 'SI-3 / SI-4 (Ancoragem BT)',
      guyWireRequired: true,
      guyWireType: 'Estai de âncora duplo ou poste 11/600–12/1000 autoportante',
      rationale:
        'Deflexão média (30° a 60°): recomenda-se ancoragem dupla com cadeia de isoladores (N4 ou CE2 em rede compacta) e estaiamento na bissetriz externa.',
    };
  }

  return {
    suggestedStructureMt: 'N4 + N4 (Dupla Ancoragem em 90°) ou CE4',
    suggestedStructureBt: 'SI-4 (Dupla Ancoragem BT)',
    guyWireRequired: true,
    guyWireType: 'Dois estais na direção dos vãos (AB e BC) ou poste autoportante 12/1000 daN',
    rationale:
      'Grande deflexão (> 60° / próximo a 90°): exige dupla ancoragem com suspensão/ancoragem independente por vão e estaiamento nos dois alinhamentos ou poste autoportante (ND 3.2 / ND 2.7).',
  };
}

export function calculateThreePointGeometry(
  a: PlanarVertex,
  b: PlanarVertex,
  c: PlanarVertex,
): ThreePointGeometryResult {
  const distanceAB = Math.hypot(b.easting - a.easting, b.northing - a.northing);
  const distanceBC = Math.hypot(c.easting - b.easting, c.northing - b.northing);

  const azimuthAB = computeAzimuth(a, b);
  const azimuthBA = computeAzimuth(b, a);
  const azimuthBC = computeAzimuth(b, c);

  // Signed deflection from AB forward vector to BC vector (-180 to +180)
  let signedDeflection = normalizeDeg(azimuthBC - azimuthAB);
  if (signedDeflection > 180) signedDeflection -= 360;

  let deflectionDirection: DeflectionDirection = 'ALINHADO';
  if (signedDeflection > 0.5) deflectionDirection = 'DIREITA';
  else if (signedDeflection < -0.5) deflectionDirection = 'ESQUERDA';

  const deflectionDeg = Math.abs(signedDeflection);

  // Internal angle at vertex B (between BA and BC, 0..180)
  const internalAngleDeg = Math.max(0, 180 - deflectionDeg);
  const externalAngleDeg = 360 - internalAngleDeg;

  // Bisector pointing OUTSIDE the corner (for guy wire placement)
  const vBAx = distanceAB > 0 ? (a.easting - b.easting) / distanceAB : 0;
  const vBAy = distanceAB > 0 ? (a.northing - b.northing) / distanceAB : 0;
  const vBCx = distanceBC > 0 ? (c.easting - b.easting) / distanceBC : 0;
  const vBCy = distanceBC > 0 ? (c.northing - b.northing) / distanceBC : 0;
  const sumX = vBAx + vBCx;
  const sumY = vBAy + vBCy;
  let bisectorAzimuthDeg = 0;
  if (Math.hypot(sumX, sumY) > 1e-6) {
    // External bisector is opposite to the resultant of BA and BC
    bisectorAzimuthDeg = normalizeDeg(
      (Math.atan2(-sumX, -sumY) * 180) / Math.PI,
    );
  } else {
    bisectorAzimuthDeg = normalizeDeg(azimuthAB + 90);
  }

  const maxSpan = Math.max(distanceAB, distanceBC);

  return {
    distanceAB: Number(distanceAB.toFixed(2)),
    distanceBC: Number(distanceBC.toFixed(2)),
    azimuthAB: Number(azimuthAB.toFixed(2)),
    azimuthBA: Number(azimuthBA.toFixed(2)),
    azimuthBC: Number(azimuthBC.toFixed(2)),
    bearingAB: azimuthToBearing(azimuthAB),
    bearingBC: azimuthToBearing(azimuthBC),
    internalAngleDeg: Number(internalAngleDeg.toFixed(2)),
    externalAngleDeg: Number(externalAngleDeg.toFixed(2)),
    deflectionDeg: Number(deflectionDeg.toFixed(2)),
    deflectionDirection,
    bisectorAzimuthDeg: Number(bisectorAzimuthDeg.toFixed(2)),
    nd32Recommendation: recommendNd32Structure(deflectionDeg, maxSpan),
  };
}

export function calculateFromBearings(
  azimuthAB: number,
  azimuthBC: number,
  distanceAB = 35,
  distanceBC = 35,
): ThreePointGeometryResult {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const b: PlanarVertex = { easting: 0, northing: 0 };
  const a: PlanarVertex = {
    easting: -Math.sin(toRad(azimuthAB)) * distanceAB,
    northing: -Math.cos(toRad(azimuthAB)) * distanceAB,
  };
  const c: PlanarVertex = {
    easting: Math.sin(toRad(azimuthBC)) * distanceBC,
    northing: Math.cos(toRad(azimuthBC)) * distanceBC,
  };
  return calculateThreePointGeometry(a, b, c);
}
