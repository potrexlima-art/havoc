import React from 'react';
import { Building2 } from 'lucide-react';
import type {
  BuildingClearanceAssessment,
  BuildingClearanceNormativeStatus,
  BuildingClearanceObstacleType,
  BuildingClearanceSide,
  BuildingClearanceSolution,
  BuildingClearanceVoltageLevel,
} from '../types/models';
import { getCemigMinBuildingClearance } from '../lib/exporters/buildingClearanceDrawings';

export const BUILDING_OBSTACLE_LABELS: Record<
  BuildingClearanceObstacleType,
  string
> = {
  RESIDENCIAL: 'Residencial (Sacada / Janela / Fachada)',
  COMERCIAL_MARQUISE: 'Comercial / Marquise / Toldo',
  GALPAO_COBERTURA: 'Galpão / Cobertura Metálica',
  MURO_ESTRUTURA: 'Muro / Estrutura Metálica',
};

export const BUILDING_VOLTAGE_LABELS: Record<
  BuildingClearanceVoltageLevel,
  string
> = {
  BT: 'Baixa Tensão (BT)',
  MT_CONVENCIONAL: 'Média Tensão Convencional (MT)',
  MT_COMPACTA: 'Média Tensão Compacta (Rede Protegida)',
};

export const BUILDING_STATUS_LABELS: Record<
  BuildingClearanceNormativeStatus,
  string
> = {
  CONFORME: 'Conforme (Afastamento Regulamentar)',
  IRREGULAR_RISCO: 'Irregular / Risco de Contato (Requer Afastamento)',
  CRITICO_EMERGENCIAL: 'Crítico / Emergencial (Intervenção Imediata)',
};

export const BUILDING_SOLUTION_LABELS: Record<
  BuildingClearanceSolution,
  string
> = {
  ESTRUTURA_BECO: 'Estrutura de Afastamento / Beco (B1–B4)',
  REDE_COMPACTA: 'Conversão para Rede Compacta',
  DESLOCAMENTO_POSTE: 'Deslocamento de Poste / Travessia',
  ISOLAMENTO_PROVISORIO: 'Isolamento Provisório / Adequação',
};

export function createDefaultBuildingClearance(): BuildingClearanceAssessment {
  return {
    enabled: false,
    buildingType: 'RESIDENCIAL',
    horizontalDistM: undefined,
    verticalDistM: undefined,
    cableHeightM: undefined,
    sidewalkWidthM: undefined,
    buildingSide: 'DIREITO',
    voltageLevel: 'MT_CONVENCIONAL',
    normativeStatus: 'CONFORME',
    recommendedSolution: 'ESTRUTURA_BECO',
    notes: '',
  };
}

function fmtBr(val: number | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'N/I';
  return `${val.toFixed(2).replace('.', ',')} m`;
}

const BuildingClearanceLivePreviewSvg: React.FC<{
  value: BuildingClearanceAssessment;
  poleCode?: string;
  poleHeightM?: number;
}> = ({ value, poleCode = 'PT-001', poleHeightM = 11 }) => {
  const side: BuildingClearanceSide = value.buildingSide ?? 'DIREITO';
  const isLeftBldg = side === 'ESQUERDO';
  const minSpec = getCemigMinBuildingClearance(value.voltageLevel);
  const dhBelowMin =
    typeof value.horizontalDistM === 'number' &&
    value.horizontalDistM < minSpec.minHorizontalM;
  const dvBelowMin =
    typeof value.verticalDistM === 'number' &&
    value.verticalDistM < minSpec.minVerticalM;
  const isIrregular =
    value.normativeStatus !== 'CONFORME' || dhBelowMin || dvBelowMin;

  const W = 340;
  const H = 175;
  const groundY = 148;
  const mapX = (nx: number) => (isLeftBldg ? W - nx * W : nx * W);
  const dir = isLeftBldg ? -1 : 1;

  const clamp = (v: number, min: number, max: number) =>
    Math.max(min, Math.min(max, v));
  const realDh =
    typeof value.horizontalDistM === 'number' && Number.isFinite(value.horizontalDistM)
      ? value.horizontalDistM
      : 2.0;
  const realSidewalk =
    typeof value.sidewalkWidthM === 'number' && Number.isFinite(value.sidewalkWidthM)
      ? value.sidewalkWidthM
      : 2.2;
  const realCableH =
    typeof value.cableHeightM === 'number' && Number.isFinite(value.cableHeightM)
      ? value.cableHeightM
      : 6.5;
  const realDv =
    typeof value.verticalDistM === 'number' && Number.isFinite(value.verticalDistM)
      ? value.verticalDistM
      : 2.0;

  const poleXNorm = clamp(0.24 - (realSidewalk - 2.2) * 0.025, 0.16, 0.29);
  const gapNorm = clamp(0.22 + realDh * 0.045, 0.24, 0.44);
  const bFaceNorm = clamp(poleXNorm + 0.12 + gapNorm, 0.52, 0.78);

  const poleX = mapX(poleXNorm);
  const bFaceX = mapX(bFaceNorm);
  const bBackX = mapX(0.96);
  const bMinX = Math.min(bFaceX, bBackX);
  const bW = Math.abs(bBackX - bFaceX);

  const poleTopY = 24;
  const mtY = 36;
  const btY = clamp(96 - (realCableH - 5.0) * 8, 56, 98);
  const nearestCondX =
    value.voltageLevel === 'MT_CONVENCIONAL'
      ? poleX + dir * 24
      : value.voltageLevel === 'MT_COMPACTA'
        ? poleX + dir * 20
        : poleX + dir * 8;
  const nearestCondY = value.voltageLevel === 'BT' ? btY : mtY;

  const protrDepth =
    value.buildingType === 'RESIDENCIAL'
      ? 24
      : value.buildingType === 'COMERCIAL_MARQUISE'
        ? 28
        : value.buildingType === 'GALPAO_COBERTURA'
          ? 18
          : 0;
  // Garante que a sacada/marquise nunca sobreponha os condutores/poste
  const maxSafeProtr = Math.max(0, Math.abs(bFaceX - nearestCondX) - 18);
  const safeProtrDepth = Math.min(protrDepth, maxSafeProtr);
  const protrX = bFaceX - dir * safeProtrDepth;
  const baseRefY =
    value.buildingType === 'GALPAO_COBERTURA'
      ? 72
      : value.buildingType === 'MURO_ESTRUTURA'
        ? 92
        : 86;
  const refY = clamp(nearestCondY + realDv * 16, baseRefY - 14, groundY - 26);

  const zX = Math.min(nearestCondX, protrX);
  const zW = Math.max(12, Math.abs(protrX - nearestCondX));
  const zY = Math.min(nearestCondY, refY);
  const zH = Math.max(14, Math.abs(refY - nearestCondY));
  const dhCol = isIrregular ? '#EF4444' : '#16A34A';
  const dhY = Math.max(20, nearestCondY - 12);

  return (
    <div className="rounded-lg border border-slate-700/80 bg-white overflow-hidden">
      <div className="bg-slate-900 px-2 py-1 flex items-center justify-between text-[9px] font-bold text-slate-100">
        <span>PREVIEW EM TEMPO REAL — CORTE TRANSVERSAL (LADO {side})</span>
        <span
          className={`px-1.5 py-0.5 rounded text-[8px] font-black ${
            isIrregular ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'
          }`}
        >
          {isIrregular ? 'IRREGULAR' : 'CONFORME'}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block">
        <defs>
          <pattern
            id="bc-risk-hatch"
            width="6"
            height="6"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="6"
              stroke={dhCol}
              strokeWidth="1.2"
              opacity="0.45"
            />
          </pattern>
        </defs>

        {/* Solo e passeio */}
        <rect x={0} y={groundY} width={W} height={H - groundY} fill="#F1F5F9" />
        <line x1={4} y1={groundY} x2={W - 4} y2={groundY} stroke="#334155" strokeWidth={1.6} />
        <text x={mapX(0.08)} y={groundY + 13} textAnchor="middle" fontSize={7.5} fill="#475569">
          VIA
        </text>
        <text x={mapX(0.43)} y={groundY + 13} textAnchor="middle" fontSize={7.5} fill="#475569">
          {value.sidewalkWidthM
            ? `PASSEIO (${fmtBr(value.sidewalkWidthM)})`
            : 'PASSEIO / CALÇADA'}
        </text>

        {/* Poste */}
        <polygon
          points={`${poleX - 5},${groundY} ${poleX + 5},${groundY} ${poleX + 2.5},${poleTopY} ${poleX - 2.5},${poleTopY}`}
          fill="#CBD5E1"
          stroke="#1E293B"
          strokeWidth={1.2}
        />
        <text
          x={poleX - dir * 18}
          y={poleTopY + 16}
          textAnchor="middle"
          fontSize={8.5}
          fontWeight="800"
          fill="#0F172A"
        >
          {poleCode}
        </text>
        <text
          x={poleX - dir * 18}
          y={poleTopY + 26}
          textAnchor="middle"
          fontSize={7.2}
          fill="#475569"
        >
          {poleHeightM}m
        </text>

        {/* Estrutura MT / BT */}
        {value.voltageLevel === 'MT_CONVENCIONAL' && (
          <g>
            <line x1={poleX - 25} y1={mtY + 3} x2={poleX + 25} y2={mtY + 3} stroke="#475569" strokeWidth={2.2} />
            <circle cx={poleX - 24} cy={mtY} r={2.8} fill="#DC2626" />
            <circle cx={poleX} cy={mtY} r={2.8} fill="#DC2626" />
            <circle cx={poleX + 24} cy={mtY} r={2.8} fill="#DC2626" />
          </g>
        )}
        {value.voltageLevel === 'MT_COMPACTA' && (
          <g>
            <line x1={poleX} y1={mtY + 2} x2={poleX + dir * 18} y2={mtY + 2} stroke="#475569" strokeWidth={1.8} />
            <circle cx={poleX + dir * 18} cy={mtY - 4} r={2.5} fill="#EA580C" />
            <circle cx={poleX + dir * 14} cy={mtY + 4} r={2.5} fill="#EA580C" />
            <circle cx={poleX + dir * 21} cy={mtY + 4} r={2.5} fill="#EA580C" />
          </g>
        )}
        <circle cx={poleX + dir * 8} cy={btY} r={2.6} fill="#2563EB" />
        <circle cx={poleX + dir * 8} cy={btY + 6} r={2.4} fill="#2563EB" />

        {/* Edificação */}
        <rect
          x={bMinX}
          y={value.buildingType === 'MURO_ESTRUTURA' ? 92 : 34}
          width={bW}
          height={groundY - (value.buildingType === 'MURO_ESTRUTURA' ? 92 : 34)}
          fill="#F8FAFC"
          stroke="#334155"
          strokeWidth={1.4}
        />
        {value.buildingType === 'RESIDENCIAL' && (
          <g>
            <rect
              x={isLeftBldg ? bFaceX : bFaceX - 24}
              y={86}
              width={24}
              height={5}
              fill="#CBD5E1"
              stroke="#334155"
            />
            <rect
              x={isLeftBldg ? bFaceX : bFaceX - 24}
              y={71}
              width={24}
              height={15}
              fill="none"
              stroke="#475569"
              strokeWidth={1}
            />
            <text x={bMinX + bW / 2} y={54} textAnchor="middle" fontSize={8} fontWeight="800" fill="#1E293B">
              SACADA
            </text>
          </g>
        )}
        {value.buildingType === 'COMERCIAL_MARQUISE' && (
          <g>
            <rect
              x={isLeftBldg ? bFaceX : bFaceX - 28}
              y={86}
              width={28}
              height={6}
              fill="#FDE68A"
              stroke="#B45309"
            />
            <text x={bMinX + bW / 2} y={54} textAnchor="middle" fontSize={7.8} fontWeight="800" fill="#B45309">
              MARQUISE
            </text>
          </g>
        )}
        {value.buildingType === 'GALPAO_COBERTURA' && (
          <g>
            <line x1={protrX} y1={72} x2={bBackX} y2={34} stroke="#1E293B" strokeWidth={2.2} />
            <text x={bMinX + bW / 2} y={96} textAnchor="middle" fontSize={7.8} fontWeight="800" fill="#1E293B">
              GALPÃO
            </text>
          </g>
        )}

        {/* Faixa de segurança / zona crítica */}
        <rect
          x={zX}
          y={zY}
          width={zW}
          height={zH}
          fill="url(#bc-risk-hatch)"
          stroke={dhCol}
          strokeWidth={1.1}
          strokeDasharray="3 2"
        />

        {/* Cota dH */}
        <line x1={nearestCondX} y1={dhY} x2={protrX} y2={dhY} stroke={dhCol} strokeWidth={1.3} strokeDasharray="3 2" />
        <rect x={(nearestCondX + protrX) / 2 - 30} y={dhY - 9} width={60} height={13} rx={3} fill="#FFFFFF" stroke={dhCol} />
        <text x={(nearestCondX + protrX) / 2} y={dhY + 0.5} textAnchor="middle" fontSize={8} fontWeight="800" fill={dhCol}>
          dH = {fmtBr(value.horizontalDistM)}
        </text>

        {/* Cota dV */}
        <line
          x1={(nearestCondX + protrX) / 2}
          y1={nearestCondY}
          x2={(nearestCondX + protrX) / 2}
          y2={refY}
          stroke="#0284C7"
          strokeWidth={1.2}
        />
        <rect x={(nearestCondX + protrX) / 2 - 28} y={(nearestCondY + refY) / 2 - 6} width={56} height={12} rx={3} fill="#FFFFFF" stroke="#0284C7" />
        <text x={(nearestCondX + protrX) / 2} y={(nearestCondY + refY) / 2 + 2.8} textAnchor="middle" fontSize={7.6} fontWeight="800" fill="#0284C7">
          dV = {fmtBr(value.verticalDistM)}
        </text>

        {/* Cota H (Altura do cabo ao solo) */}
        <line x1={poleX + dir * 28} y1={btY + 6} x2={poleX + dir * 28} y2={groundY} stroke="#1D4ED8" strokeWidth={1.2} />
        <rect x={poleX + dir * 28 - 25} y={(btY + 6 + groundY) / 2 - 6} width={50} height={12} rx={3} fill="#FFFFFF" stroke="#1D4ED8" />
        <text x={poleX + dir * 28} y={(btY + 6 + groundY) / 2 + 2.8} textAnchor="middle" fontSize={7.6} fontWeight="800" fill="#1D4ED8">
          H = {fmtBr(value.cableHeightM)}
        </text>
      </svg>
    </div>
  );
};

interface BuildingClearanceFormSectionProps {
  value: BuildingClearanceAssessment;
  onChange: (next: BuildingClearanceAssessment) => void;
  inputBg?: string;
  poleCode?: string;
  poleHeightM?: number;
}

export const BuildingClearanceFormSection: React.FC<
  BuildingClearanceFormSectionProps
> = ({
  value,
  onChange,
  inputBg = 'bg-slate-950 border-slate-700 text-slate-100',
  poleCode,
  poleHeightM,
}) => {
  const parseNum = (raw: string): number | undefined =>
    raw.trim() && Number.isFinite(Number(raw)) ? Number(raw) : undefined;

  return (
    <div className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-3 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-black uppercase tracking-wider text-orange-300 flex items-center gap-1.5">
          <Building2 className="w-3.5 h-3.5" />
          Afastamento de Rede Predial (Edificação / Sacada / Marquise)
        </span>
        <button
          type="button"
          onClick={() => onChange({ ...value, enabled: !value.enabled })}
          className={`px-2.5 py-1 rounded-lg border text-[10px] font-black ${
            value.enabled
              ? 'bg-orange-500 text-slate-950 border-orange-300'
              : 'border-slate-600 text-slate-300'
          }`}
        >
          {value.enabled ? 'ATIVO ✓' : 'Ativar Registro'}
        </button>
      </div>

      {value.enabled && (
        <div className="space-y-2.5">
          <div>
            <div className="text-[10px] font-bold opacity-75 mb-1">
              Tipo de Edificação / Obstáculo
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {(
                Object.keys(BUILDING_OBSTACLE_LABELS) as BuildingClearanceObstacleType[]
              ).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onChange({ ...value, buildingType: t })}
                  className={`px-2 py-1.5 rounded-lg border text-left text-[10px] font-bold ${
                    value.buildingType === t
                      ? 'bg-orange-500/25 border-orange-400 text-orange-200'
                      : 'border-slate-700 bg-slate-950/60 opacity-80'
                  }`}
                >
                  {BUILDING_OBSTACLE_LABELS[t]}
                </button>
              ))}
            </div>
          </div>

          {/* Cotas Medidas: dH, dV, H (Altura Cabo) e Largura da Calçada */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-bold opacity-75">
                Dist. Horizontal Medida (dH em m)
              </label>
              <input
                type="number"
                step="0.05"
                value={value.horizontalDistM ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    horizontalDistM: parseNum(e.target.value),
                  })
                }
                placeholder="Ex: 1.25"
                className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs ${inputBg}`}
              />
            </div>
            <div>
              <label className="text-[10px] font-bold opacity-75">
                Dist. Vertical Medida (dV em m)
              </label>
              <input
                type="number"
                step="0.05"
                value={value.verticalDistM ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    verticalDistM: parseNum(e.target.value),
                  })
                }
                placeholder="Ex: 2.80"
                className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs ${inputBg}`}
              />
            </div>
            <div>
              <label className="text-[10px] font-bold opacity-75">
                Altura do Cabo ao Solo (H em m)
              </label>
              <input
                type="number"
                step="0.05"
                value={value.cableHeightM ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    cableHeightM: parseNum(e.target.value),
                  })
                }
                placeholder="Ex: 6.20"
                className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs ${inputBg}`}
              />
            </div>
            <div>
              <label className="text-[10px] font-bold opacity-75">
                Largura da Calçada / Passeio (m)
              </label>
              <input
                type="number"
                step="0.1"
                value={value.sidewalkWidthM ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    sidewalkWidthM: parseNum(e.target.value),
                  })
                }
                placeholder="Opcional (Ex: 2.00)"
                className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs ${inputBg}`}
              />
            </div>
          </div>

          {/* Lado da Edificação em relação à rede */}
          <div>
            <div className="text-[10px] font-bold opacity-75 mb-1">
              Lado da Edificação em Relação à Rede
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['ESQUERDO', 'Lado Esquerdo (Edificação à Esq.)'],
                  ['DIREITO', 'Lado Direito (Edificação à Dir.)'],
                ] as const
              ).map(([sideKey, sideLabel]) => (
                <button
                  key={sideKey}
                  type="button"
                  onClick={() => onChange({ ...value, buildingSide: sideKey })}
                  className={`px-2 py-1.5 rounded-lg border text-[10px] font-bold ${
                    (value.buildingSide ?? 'DIREITO') === sideKey
                      ? 'bg-amber-500 text-slate-950 border-amber-300'
                      : 'border-slate-700 bg-slate-950/60 opacity-80'
                  }`}
                >
                  {sideLabel}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-bold opacity-75 mb-1">
              Nível de Tensão Próximo
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1">
              {(
                Object.keys(BUILDING_VOLTAGE_LABELS) as BuildingClearanceVoltageLevel[]
              ).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => onChange({ ...value, voltageLevel: v })}
                  className={`px-2 py-1 rounded-lg border text-[10px] font-bold ${
                    value.voltageLevel === v
                      ? 'bg-sky-500 text-slate-950 border-sky-300'
                      : 'border-slate-700 bg-slate-950/60 opacity-80'
                  }`}
                >
                  {BUILDING_VOLTAGE_LABELS[v]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-bold opacity-75 mb-1">
              Parecer Técnico / Situação Normativa (CEMIG ND-2.1 / ND-2.7 / ND-3.1)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1">
              {(
                Object.keys(
                  BUILDING_STATUS_LABELS,
                ) as BuildingClearanceNormativeStatus[]
              ).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => onChange({ ...value, normativeStatus: st })}
                  className={`px-2 py-1.5 rounded-lg border text-left text-[10px] font-bold ${
                    value.normativeStatus === st
                      ? st === 'CONFORME'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                        : st === 'IRREGULAR_RISCO'
                          ? 'bg-amber-500 text-slate-950 border-amber-300'
                          : 'bg-rose-600 text-white border-rose-400'
                      : 'border-slate-700 bg-slate-950/60 opacity-80'
                  }`}
                >
                  {BUILDING_STATUS_LABELS[st]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-bold opacity-75 mb-1">
              Solução Técnica Recomendada
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {(
                Object.keys(BUILDING_SOLUTION_LABELS) as BuildingClearanceSolution[]
              ).map((sol) => (
                <button
                  key={sol}
                  type="button"
                  onClick={() => onChange({ ...value, recommendedSolution: sol })}
                  className={`px-2 py-1.5 rounded-lg border text-left text-[10px] font-bold ${
                    value.recommendedSolution === sol
                      ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                      : 'border-slate-700 bg-slate-950/60 opacity-80'
                  }`}
                >
                  {BUILDING_SOLUTION_LABELS[sol]}
                </button>
              ))}
            </div>
          </div>

          {/* Preview em tempo real do Corte Transversal Cotado */}
          <BuildingClearanceLivePreviewSvg
            value={value}
            poleCode={poleCode}
            poleHeightM={poleHeightM}
          />

          <div>
            <label className="text-[10px] font-bold opacity-75">
              Observações Técnicas do Afastamento
            </label>
            <textarea
              rows={2}
              value={value.notes ?? ''}
              onChange={(e) => onChange({ ...value, notes: e.target.value })}
              placeholder="Ex.: Sacada do 2º pavimento invadindo faixa de segurança MT..."
              className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs ${inputBg}`}
            />
          </div>
        </div>
      )}
    </div>
  );
};
