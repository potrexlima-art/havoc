import React, { memo, useMemo, useState } from 'react';
import { Compass, RotateCw, ShieldAlert } from 'lucide-react';
import type { LiveTelemetry, SurveyPoint } from '../types/models';
import { getLiveTelemetry, useLiveTelemetry } from '../lib/telemetryStore';
import {
  calculateFromBearings,
  calculateThreePointGeometry,
  decimalToDms,
} from '../lib/topography';

interface AngleCalculatorProps {
  points: SurveyPoint[];
  telemetry?: LiveTelemetry;
  sunlightMode: boolean;
}

const LiveCompassHeading = memo(() => {
  const telemetry = useLiveTelemetry();
  return (
    <span className="font-bold flex items-center gap-1.5 text-sky-400">
      <Compass className="w-4 h-4" />
      Bússola Ao Vivo: {telemetry.headingDeg.toFixed(1)}°
    </span>
  );
});

export const AngleCalculator: React.FC<AngleCalculatorProps> = memo(({
  points,
  sunlightMode,
}) => {
  const [mode, setMode] = useState<'POINTS' | 'COMPASS'>('POINTS');

  const sorted = useMemo(
    () => [...points].sort((a, b) => a.sequenceNumber - b.sequenceNumber),
    [points],
  );

  const [idA, setIdA] = useState(sorted[0]?.id ?? '');
  const [idB, setIdB] = useState(sorted[1]?.id ?? '');
  const [idC, setIdC] = useState(sorted[2]?.id ?? '');

  // Compass / inertial sensor mode
  const [azAB, setAzAB] = useState(45);
  const [azBC, setAzBC] = useState(88);
  const [distAB, setDistAB] = useState(35);
  const [distBC, setDistBC] = useState(38);

  const result = useMemo(() => {
    if (mode === 'COMPASS') {
      return calculateFromBearings(azAB, azBC, distAB, distBC);
    }
    const a = sorted.find((p) => p.id === idA) ?? sorted[0];
    const b = sorted.find((p) => p.id === idB) ?? sorted[1];
    const c = sorted.find((p) => p.id === idC) ?? sorted[2];
    if (!a || !b || !c) return null;
    return calculateThreePointGeometry(a, b, c);
  }, [mode, sorted, idA, idB, idC, azAB, azBC, distAB, distBC]);

  // SVG vector diagram vertices
  const diagram = useMemo(() => {
    if (!result) return null;
    const cx = 160;
    const cy = 130;
    const lenA = 82;
    const lenC = 82;
    const toRad = (d: number) => (d * Math.PI) / 180;

    // A is backward from B (azimuthBA), C is forward from B (azimuthBC)
    const ax = cx + Math.sin(toRad(result.azimuthBA)) * lenA;
    const ay = cy - Math.cos(toRad(result.azimuthBA)) * lenA;
    const cx2 = cx + Math.sin(toRad(result.azimuthBC)) * lenC;
    const cy2 = cy - Math.cos(toRad(result.azimuthBC)) * lenC;
    const gx = cx + Math.sin(toRad(result.bisectorAzimuthDeg)) * 68;
    const gy = cy - Math.cos(toRad(result.bisectorAzimuthDeg)) * 68;

    return { cx, cy, ax, ay, cx2, cy2, gx, gy };
  }, [result]);

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-800 text-slate-100';

  return (
    <div className="h-full overflow-y-auto havoc-scroll p-3 pb-24 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-black">
            Calculadora Topográfica & Deflexão ND 3.2
          </h2>
          <p className="text-xs opacity-70">
            Cálculo de Azimute, Rumo, Ângulo Interno/Externo, Deflexão e Estaiamento
          </p>
        </div>

        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setMode('POINTS')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
              mode === 'POINTS'
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'border-slate-700'
            }`}
          >
            3 Vértices (A-B-C)
          </button>
          <button
            type="button"
            onClick={() => setMode('COMPASS')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
              mode === 'COMPASS'
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'border-slate-700'
            }`}
          >
            Bússola / Inercial
          </button>
        </div>
      </div>

      {mode === 'POINTS' ? (
        <div className={`rounded-2xl border p-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 ${cardBg}`}>
          {[
            ['Vértice A (Ré)', idA, setIdA],
            ['Vértice B (Estação / Poste)', idB, setIdB],
            ['Vértice C (Vante)', idC, setIdC],
          ].map(([label, val, setter], idx) => (
            <div key={idx}>
              <label className="text-[11px] font-bold opacity-75">{label as string}</label>
              <select
                value={val as string}
                onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950/60 px-2.5 py-2 text-xs font-bold"
              >
                {sorted.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.code} ({pt.status})
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      ) : (
        <div className={`rounded-2xl border p-3 space-y-3 ${cardBg}`}>
          <div className="flex items-center justify-between text-xs">
            <LiveCompassHeading />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div>
              <label className="text-[11px] opacity-75">Azimute A→B (°)</label>
              <div className="flex gap-1 mt-1">
                <input
                  type="number"
                  value={azAB}
                  onChange={(e) => setAzAB(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setAzAB(Math.round(getLiveTelemetry().headingDeg))}
                  className="px-2 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-500/40"
                  title="Capturar da bússola"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div>
              <label className="text-[11px] opacity-75">Azimute B→C (°)</label>
              <div className="flex gap-1 mt-1">
                <input
                  type="number"
                  value={azBC}
                  onChange={(e) => setAzBC(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setAzBC(Math.round(getLiveTelemetry().headingDeg))}
                  className="px-2 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-500/40"
                  title="Capturar da bússola"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div>
              <label className="text-[11px] opacity-75">Vão A→B (m)</label>
              <input
                type="number"
                value={distAB}
                onChange={(e) => setDistAB(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 font-mono"
              />
            </div>
            <div>
              <label className="text-[11px] opacity-75">Vão B→C (m)</label>
              <input
                type="number"
                value={distBC}
                onChange={(e) => setDistBC(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2 py-1.5 font-mono"
              />
            </div>
          </div>
        </div>
      )}

      {result && diagram ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {/* Vector SVG Diagram */}
          <div className={`rounded-2xl border p-3 flex flex-col items-center ${cardBg}`}>
            <svg viewBox="0 0 320 260" className="w-full max-w-sm">
              {/* North guide */}
              <line
                x1={diagram.cx}
                y1={diagram.cy}
                x2={diagram.cx}
                y2={20}
                stroke="#475569"
                strokeDasharray="4 3"
              />
              <text x={diagram.cx + 5} y={24} fontSize={10} fill="#94A3B8" fontWeight="bold">
                N (0°)
              </text>

              {/* Guy wire bisector */}
              {result.nd32Recommendation.guyWireRequired && (
                <>
                  <line
                    x1={diagram.cx}
                    y1={diagram.cy}
                    x2={diagram.gx}
                    y2={diagram.gy}
                    stroke="#F59E0B"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                  />
                  <text
                    x={diagram.gx}
                    y={diagram.gy - 5}
                    fontSize={9}
                    fontWeight="bold"
                    fill="#F59E0B"
                    textAnchor="middle"
                  >
                    ESTAI ({result.bisectorAzimuthDeg.toFixed(0)}°)
                  </text>
                </>
              )}

              {/* Leg A-B */}
              <line
                x1={diagram.ax}
                y1={diagram.ay}
                x2={diagram.cx}
                y2={diagram.cy}
                stroke="#38BDF8"
                strokeWidth={3.5}
              />
              {/* Leg B-C */}
              <line
                x1={diagram.cx}
                y1={diagram.cy}
                x2={diagram.cx2}
                y2={diagram.cy2}
                stroke="#EF4444"
                strokeWidth={3.5}
              />

              {/* Vertices */}
              <circle cx={diagram.ax} cy={diagram.ay} r={6} fill="#38BDF8" />
              <text x={diagram.ax + 8} y={diagram.ay} fontSize={11} fontWeight="bold" fill="#38BDF8">
                A ({result.distanceAB}m)
              </text>

              <circle cx={diagram.cx} cy={diagram.cy} r={8} fill="#F59E0B" stroke="#fff" strokeWidth={2} />
              <text x={diagram.cx + 10} y={diagram.cy + 4} fontSize={11} fontWeight="900" fill="#F59E0B">
                B (Defl. {result.deflectionDeg}°)
              </text>

              <circle cx={diagram.cx2} cy={diagram.cy2} r={6} fill="#EF4444" />
              <text x={diagram.cx2 + 8} y={diagram.cy2} fontSize={11} fontWeight="bold" fill="#EF4444">
                C ({result.distanceBC}m)
              </text>
            </svg>
          </div>

          {/* Numeric Results & ND 3.2 Engineering Recommendation */}
          <div className="space-y-3">
            <div className={`rounded-2xl border p-3 grid grid-cols-2 gap-2.5 text-xs ${cardBg}`}>
              <div className="p-2 rounded-xl bg-slate-950/40">
                <div className="opacity-65 text-[10px]">DEFLEXÃO ({result.deflectionDirection})</div>
                <div className="text-lg font-black text-amber-400 font-mono">
                  {decimalToDms(result.deflectionDeg)}
                </div>
                <div className="text-[10px] opacity-70">{result.deflectionDeg}°</div>
              </div>
              <div className="p-2 rounded-xl bg-slate-950/40">
                <div className="opacity-65 text-[10px]">ÂNGULO INTERNO / EXTERNO</div>
                <div className="text-sm font-black font-mono">
                  {result.internalAngleDeg}° / {result.externalAngleDeg}°
                </div>
                <div className="text-[10px] opacity-70">Estai Az: {result.bisectorAzimuthDeg}°</div>
              </div>
              <div className="p-2 rounded-xl bg-slate-950/40">
                <div className="opacity-65 text-[10px]">AZIMUTE / RUMO A→B</div>
                <div className="font-bold font-mono">{result.azimuthAB}°</div>
                <div className="text-[10px] opacity-75">{result.bearingAB}</div>
              </div>
              <div className="p-2 rounded-xl bg-slate-950/40">
                <div className="opacity-65 text-[10px]">AZIMUTE / RUMO B→C</div>
                <div className="font-bold font-mono">{result.azimuthBC}°</div>
                <div className="text-[10px] opacity-75">{result.bearingBC}</div>
              </div>
            </div>

            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-1.5">
              <div className="font-black text-amber-400 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" />
                Recomendação Estrutural CEMIG (ND 3.2 / ND 2.7)
              </div>
              <p>
                <b>Estrutura MT:</b> {result.nd32Recommendation.suggestedStructureMt}
              </p>
              <p>
                <b>Estrutura BT:</b> {result.nd32Recommendation.suggestedStructureBt}
              </p>
              <p>
                <b>Estaiamento:</b>{' '}
                {result.nd32Recommendation.guyWireRequired ? 'OBRIGATÓRIO — ' : 'Opcional — '}
                {result.nd32Recommendation.guyWireType}
              </p>
              <p className="opacity-85 pt-1">{result.nd32Recommendation.rationale}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className={`rounded-2xl border p-6 text-center text-xs opacity-70 ${cardBg}`}>
          Cadastre pelo menos 3 pontos no projeto ou mude para o modo Bússola / Inercial.
        </div>
      )}
    </div>
  );
});
