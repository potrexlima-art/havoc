import React from 'react';
import { Building2 } from 'lucide-react';
import type {
  BuildingClearanceAssessment,
  BuildingClearanceNormativeStatus,
  BuildingClearanceObstacleType,
  BuildingClearanceSolution,
  BuildingClearanceVoltageLevel,
} from '../types/models';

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
    voltageLevel: 'MT_CONVENCIONAL',
    normativeStatus: 'CONFORME',
    recommendedSolution: 'ESTRUTURA_BECO',
    notes: '',
  };
}

interface BuildingClearanceFormSectionProps {
  value: BuildingClearanceAssessment;
  onChange: (next: BuildingClearanceAssessment) => void;
  inputBg?: string;
}

export const BuildingClearanceFormSection: React.FC<
  BuildingClearanceFormSectionProps
> = ({
  value,
  onChange,
  inputBg = 'bg-slate-950 border-slate-700 text-slate-100',
}) => {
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

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-bold opacity-75">
                Dist. Horizontal Medida (m)
              </label>
              <input
                type="number"
                step="0.05"
                value={value.horizontalDistM ?? ''}
                onChange={(e) => {
                  const raw = e.target.value;
                  onChange({
                    ...value,
                    horizontalDistM:
                      raw.trim() && Number.isFinite(Number(raw))
                        ? Number(raw)
                        : undefined,
                  });
                }}
                placeholder="Ex: 1.25"
                className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs ${inputBg}`}
              />
            </div>
            <div>
              <label className="text-[10px] font-bold opacity-75">
                Dist. Vertical Medida (m)
              </label>
              <input
                type="number"
                step="0.05"
                value={value.verticalDistM ?? ''}
                onChange={(e) => {
                  const raw = e.target.value;
                  onChange({
                    ...value,
                    verticalDistM:
                      raw.trim() && Number.isFinite(Number(raw))
                        ? Number(raw)
                        : undefined,
                  });
                }}
                placeholder="Ex: 2.80"
                className={`mt-1 w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs ${inputBg}`}
              />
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
