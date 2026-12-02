import React, { useMemo, useState } from 'react';
import {
  FileDown,
  Printer,
  Route,
} from 'lucide-react';
import type {
  Project,
  ProjectRoadProfile,
  SurveyPoint,
} from '../types/models';
import {
  buildRoadClearanceRows,
  formatRemoLuminaireTag,
  formatRemoPoleSpec,
} from '../lib/remoCemigFormatting';
import { generatePdfBlob } from '../lib/exporters/pdfExporter';
import {
  buildServiceExportFilename,
  exportFileNativeOrWeb,
} from '../lib/exporters/exportFileHelper';
import type { ExportBundle } from '../lib/exporters/types';

interface RoadClearanceReportSectionProps {
  bundle: ExportBundle;
  croquiSnapshot?: string;
  sunlightMode: boolean;
  onUpdateProjectRoadProfile?: (profile: ProjectRoadProfile) => Promise<void>;
}

export const RoadClearanceReportSection: React.FC<RoadClearanceReportSectionProps> = ({
  bundle,
  croquiSnapshot,
  sunlightMode,
  onUpdateProjectRoadProfile,
}) => {
  const { project, points, spans } = bundle;
  const rows = useMemo(
    () => buildRoadClearanceRows(project, points, spans),
    [project, points, spans],
  );
  const [selectedPointId, setSelectedPointId] = useState<string>(
    points[0]?.id ?? '',
  );
  const [pdfBusy, setPdfBusy] = useState(false);

  const roadProfile: ProjectRoadProfile = project.roadProfile ?? {
    curbCondition: 'COM_MEIO_FIO',
    telecomImplication: false,
    telecomNotes: '',
  };

  const activePoint: SurveyPoint | undefined =
    points.find((p) => p.id === selectedPointId) ?? points[0];

  const cardBg = sunlightMode
    ? 'bg-white border-slate-300 text-slate-900'
    : 'bg-slate-900 border-slate-800 text-slate-100';
  const inputCls = sunlightMode
    ? 'rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs'
    : 'rounded-lg border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 text-xs';

  const handleExportPdf = async () => {
    setPdfBusy(true);
    try {
      const blob = generatePdfBlob(bundle, croquiSnapshot);
      const filename = buildServiceExportFilename(
        project.name,
        'relatorio_afastamento',
        'pdf',
      );
      await exportFileNativeOrWeb({
        filename,
        blob,
        mimeType: 'application/pdf',
        dialogTitle: `Exportar Relatório Técnico (${filename})`,
      });
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/40 pb-2">
        <div className="flex items-center gap-2">
          <Route className="w-4 h-4 text-amber-400" />
          <div>
            <h3 className="font-black text-sm">
              Relatório Técnico — Afastamento e Caracterização Viária (CEMIG / Remo)
            </h3>
            <p className="text-[11px] opacity-75">
              Replica automaticamente todos os postes coletados com porte, UTM, alinhamento ao meio-fio, condutores e IP.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 print:hidden">
          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => void handleExportPdf()}
            className="px-3 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-black text-xs flex items-center gap-1 disabled:opacity-50"
          >
            <FileDown className="w-3.5 h-3.5" />
            {pdfBusy ? 'Gerando PDF...' : 'Exportar PDF'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-2.5 py-1.5 rounded-xl border border-slate-600 text-xs font-bold flex items-center gap-1"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir
          </button>
        </div>
      </div>

      {/* Resumo de Enquadramento Viário */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
        <div>
          <label className="text-[11px] font-bold opacity-75 block mb-1">
            Condição de Meio-Fio do Local
          </label>
          <select
            value={roadProfile.curbCondition}
            onChange={(e) =>
              void onUpdateProjectRoadProfile?.({
                ...roadProfile,
                curbCondition: e.target.value as ProjectRoadProfile['curbCondition'],
              })
            }
            className={`w-full ${inputCls}`}
          >
            <option value="COM_MEIO_FIO">Local COM meio-fio definido</option>
            <option value="SEM_MEIO_FIO">Local SEM meio-fio definido</option>
            <option value="MISTO">Trecho misto (com/sem meio-fio)</option>
          </select>
        </div>

        <div>
          <label className="text-[11px] font-bold opacity-75 block mb-1">
            Implicação c/ Telecomunicações
          </label>
          <select
            value={roadProfile.telecomImplication ? 'SIM' : 'NAO'}
            onChange={(e) =>
              void onUpdateProjectRoadProfile?.({
                ...roadProfile,
                telecomImplication: e.target.value === 'SIM',
              })
            }
            className={`w-full ${inputCls}`}
          >
            <option value="NAO">Não / Sem compartilhamento crítico</option>
            <option value="SIM">Sim — Uso mútuo / Remanejamento Telecom</option>
          </select>
        </div>

        <div>
          <label className="text-[11px] font-bold opacity-75 block mb-1">
            Referência Geodésica
          </label>
          <div className={`w-full font-mono ${inputCls}`}>
            {project.datum} • Fuso UTM {project.utmZone}
            {project.utmHemisphere}
          </div>
        </div>

        <div>
          <label className="text-[11px] font-bold opacity-75 block mb-1">
            Notas Telecom / Enquadramento
          </label>
          <input
            type="text"
            value={roadProfile.telecomNotes ?? ''}
            onChange={(e) =>
              void onUpdateProjectRoadProfile?.({
                ...roadProfile,
                telecomNotes: e.target.value,
              })
            }
            placeholder="Ex: Cabos de telefonia baixos no vão"
            className={`w-full ${inputCls}`}
          />
        </div>
      </div>

      {/* Diagrama Esquemático de Perfil / Seção de Afastamento vinculado ao poste */}
      {activePoint && (
        <div className="rounded-xl border border-slate-700/60 bg-slate-950 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-sky-400">
              Diagrama Esquemático de Perfil / Seção Viária —{' '}
              {activePoint.code} ({formatRemoPoleSpec(activePoint)})
            </span>
            <select
              value={activePoint.id}
              onChange={(e) => setSelectedPointId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-100"
            >
              {points.map((pt) => (
                <option key={pt.id} value={pt.id}>
                  {pt.code} ({pt.status})
                </option>
              ))}
            </select>
          </div>

          <svg viewBox="0 0 520 155" className="w-full h-36">
            {(() => {
              const curbOffset =
                activePoint.roadAxisOffsetM ?? activePoint.curbOffsetM ?? 0.45;
              const isOutOfAlign =
                activePoint.curbAlignment === 'FORA_ALINHAMENTO';
              const isNoCurb = activePoint.curbAlignment === 'SEM_MEIO_FIO';
              const lumTag = formatRemoLuminaireTag(activePoint);
              const poleX = isOutOfAlign ? 310 : 275;
              const curbX = 240;
              return (
                <g>
                  {/* Asphalt roadway + Sidewalk */}
                  <rect x={20} y={118} width={curbX - 20} height={14} fill="#1E293B" />
                  <rect x={curbX} y={112} width={260} height={20} fill="#334155" />
                  {!isNoCurb && (
                    <rect x={curbX - 4} y={110} width={8} height={22} fill="#94A3B8" />
                  )}
                  <text x={130} y={128} textAnchor="middle" fontSize={8.5} fill="#CBD5E1">
                    LEITO CARROÇÁVEL (PISTA)
                  </text>
                  <text x={385} y={126} textAnchor="middle" fontSize={8.5} fill="#CBD5E1">
                    PASSEIO / FAIXA SERVIDÃO
                  </text>

                  {/* Grounding line */}
                  <line x1={20} y1={132} x2={500} y2={132} stroke="#64748B" strokeWidth={1.5} />

                  {/* Pole vertical shaft */}
                  <line
                    x1={poleX}
                    y1={24}
                    x2={poleX}
                    y2={112}
                    stroke={isOutOfAlign ? '#F59E0B' : '#38BDF8'}
                    strokeWidth={6}
                  />
                  {/* Crossarm + Conductors */}
                  <line x1={poleX - 20} y1={32} x2={poleX + 20} y2={32} stroke="#FACC15" strokeWidth={2.5} />
                  <circle cx={poleX - 18} cy={29} r={2.5} fill="#EF4444" />
                  <circle cx={poleX} cy={29} r={2.5} fill="#EF4444" />
                  <circle cx={poleX + 18} cy={29} r={2.5} fill="#EF4444" />

                  {/* Luminaire arm toward roadway */}
                  {lumTag && (
                    <g>
                      <path
                        d={`M ${poleX} 48 Q ${poleX - 18} 40 ${poleX - 36} 44`}
                        fill="none"
                        stroke="#FACC15"
                        strokeWidth={2}
                      />
                      <circle cx={poleX - 38} cy={45} r={3.5} fill="#FACC15" />
                      <text
                        x={poleX - 42}
                        y={38}
                        textAnchor="end"
                        fontSize={8}
                        fontWeight="bold"
                        fill="#FACC15"
                      >
                        IP: {lumTag}
                      </text>
                    </g>
                  )}

                  {/* Height & Curb offset callouts */}
                  <text x={poleX + 12} y={70} fontSize={8.5} fontWeight="bold" fill="#38BDF8">
                    {formatRemoPoleSpec(activePoint)}
                  </text>
                  <line
                    x1={curbX}
                    y1={96}
                    x2={poleX}
                    y2={96}
                    stroke={isOutOfAlign ? '#F59E0B' : '#22C55E'}
                    strokeWidth={1.6}
                    strokeDasharray="3 2"
                  />
                  <text
                    x={(curbX + poleX) / 2 + 12}
                    y={92}
                    textAnchor="middle"
                    fontSize={8}
                    fontWeight="bold"
                    fill={isOutOfAlign ? '#FBBF24' : '#4ADE80'}
                  >
                    Afast.: {curbOffset.toFixed(2)}m (
                    {isNoCurb
                      ? 'S/ Meio-Fio'
                      : isOutOfAlign
                        ? 'Fora Alinh.'
                        : 'Alinhado'}
                    )
                  </text>
                </g>
              );
            })()}
          </svg>
        </div>
      )}

      {/* Structured 6-Column Road Clearance Table replicating every collected pole */}
      <div className="overflow-x-auto rounded-xl border border-slate-700/60">
        <table className="w-full text-left border-collapse text-[11px]">
          <thead>
            <tr className="bg-slate-800/80 text-amber-300 font-black">
              <th className="p-2 border-b border-slate-700">1. ID / Status</th>
              <th className="p-2 border-b border-slate-700">2. Coordenadas UTM (X / Y)</th>
              <th className="p-2 border-b border-slate-700">3. Porte / Estrutura</th>
              <th className="p-2 border-b border-slate-700">4. Afast. Meio-Fio / Alinhamento</th>
              <th className="p-2 border-b border-slate-700">5. Rede / Condutores e Vão</th>
              <th className="p-2 border-b border-slate-700">6. Equip., IP e Obs.</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.pointId}
                onClick={() => setSelectedPointId(r.pointId)}
                className={`border-b border-slate-800 cursor-pointer hover:bg-amber-500/10 ${
                  activePoint?.id === r.pointId ? 'bg-amber-500/15' : ''
                }`}
              >
                <td className="p-2 font-bold whitespace-nowrap">{r.idAndStatus}</td>
                <td className="p-2 font-mono whitespace-pre-line">{r.utmCoords}</td>
                <td className="p-2 font-semibold">{r.poleAndStructure}</td>
                <td className="p-2 whitespace-pre-line">{r.curbOffsetAndAlignment}</td>
                <td className="p-2 whitespace-pre-line font-mono text-[10px]">{r.networkAndSpans}</td>
                <td className="p-2">{r.equipmentIpAndNotes}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="p-4 text-center opacity-65">
                  Nenhum poste coletado no serviço ativo para replicar na tabela de afastamento.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
