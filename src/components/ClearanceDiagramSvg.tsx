import React, { forwardRef } from 'react';
import type {
  ClearanceRecord,
  ClearanceSituationNumber,
} from '../types/models';
import {
  evaluateClearanceSafety,
  getClearanceSituation,
} from '../lib/clearanceTemplates';

interface MiniPreviewProps {
  situationNumber: ClearanceSituationNumber;
  active?: boolean;
}

export const SituationMiniPreview: React.FC<MiniPreviewProps> = ({
  situationNumber,
  active,
}) => {
  const spec = getClearanceSituation(situationNumber);
  const strokeMain = active ? '#0F172A' : '#CBD5E1';
  const strokeNetwork = active ? '#B45309' : '#38BDF8';
  const fillEdif = active ? 'rgba(15,23,42,0.18)' : 'rgba(148,163,184,0.22)';

  return (
    <svg viewBox="0 0 110 64" className="w-full h-14">
      {spec.layoutKind === 'SPAN_2_POLES' && (
        <>
          <rect x={28} y={8} width={54} height={18} fill={fillEdif} stroke={strokeMain} strokeWidth={1.3} />
          {spec.hasAvanco && (
            <rect x={42} y={26} width={26} height={6} fill="#EF4444" fillOpacity={0.35} stroke="#EF4444" strokeWidth={1.2} />
          )}
          <line x1={8} y1={38} x2={102} y2={38} stroke={strokeMain} strokeWidth={1} strokeDasharray="3 2" />
          <line x1={18} y1={46} x2={92} y2={46} stroke={strokeNetwork} strokeWidth={1.8} />
          <circle cx={18} cy={46} r={3.5} fill={strokeNetwork} />
          <circle cx={92} cy={46} r={3.5} fill={strokeNetwork} />
        </>
      )}

      {spec.layoutKind === 'SPAN_3_POLES' && (
        <>
          <rect x={24} y={8} width={62} height={18} fill={fillEdif} stroke={strokeMain} strokeWidth={1.3} />
          {spec.hasAvanco && (
            <rect x={40} y={26} width={30} height={6} fill="#EF4444" fillOpacity={0.35} stroke="#EF4444" strokeWidth={1.2} />
          )}
          <line x1={8} y1={38} x2={102} y2={38} stroke={strokeMain} strokeWidth={1} strokeDasharray="3 2" />
          <line x1={14} y1={46} x2={96} y2={46} stroke={strokeNetwork} strokeWidth={1.8} />
          <circle cx={14} cy={46} r={3.2} fill={strokeNetwork} />
          <circle cx={55} cy={46} r={3.6} fill="#EF4444" />
          <circle cx={96} cy={46} r={3.2} fill={strokeNetwork} />
        </>
      )}

      {(spec.layoutKind === 'CORNER_CENTRAL_POSTE' ||
        spec.layoutKind === 'CORNER_RODO_POSTE') && (
        <>
          <rect x={24} y={8} width={44} height={24} fill={fillEdif} stroke={strokeMain} strokeWidth={1.3} />
          {spec.hasAvanco && (
            <path d="M 48 32 H 68 V 18 H 74 V 38 H 48 Z" fill="#EF4444" fillOpacity={0.35} stroke="#EF4444" strokeWidth={1.1} />
          )}
          {/* L-shaped curb */}
          <path d="M 10 42 H 76 V 8" fill="none" stroke={strokeMain} strokeWidth={1} strokeDasharray="3 2" />
          <path
            d={
              spec.layoutKind === 'CORNER_RODO_POSTE'
                ? 'M 14 50 L 76 48 L 84 10'
                : 'M 14 50 H 84 V 10'
            }
            fill="none"
            stroke={strokeNetwork}
            strokeWidth={1.8}
          />
          <circle cx={14} cy={50} r={3} fill={strokeNetwork} />
          <circle
            cx={spec.layoutKind === 'CORNER_RODO_POSTE' ? 76 : 84}
            cy={spec.layoutKind === 'CORNER_RODO_POSTE' ? 48 : 50}
            r={3.5}
            fill="#EF4444"
          />
          <circle cx={84} cy={10} r={3} fill={strokeNetwork} />
        </>
      )}

      {spec.layoutKind === 'CORNER_TWO_POSTES' && (
        <>
          <rect x={24} y={8} width={44} height={24} fill={fillEdif} stroke={strokeMain} strokeWidth={1.3} />
          {spec.hasAvanco && (
            <path d="M 48 32 H 68 V 18 H 74 V 38 H 48 Z" fill="#EF4444" fillOpacity={0.35} stroke="#EF4444" strokeWidth={1.1} />
          )}
          <path d="M 10 42 H 76 V 8" fill="none" stroke={strokeMain} strokeWidth={1} strokeDasharray="3 2" />
          <path d="M 14 50 H 68" stroke={strokeNetwork} strokeWidth={1.8} />
          <path d="M 86 30 V 10" stroke={strokeNetwork} strokeWidth={1.8} />
          <circle cx={14} cy={50} r={3} fill={strokeNetwork} />
          <circle cx={68} cy={50} r={3.5} fill="#EF4444" />
          <circle cx={86} cy={30} r={3.5} fill="#EF4444" />
          <circle cx={86} cy={10} r={3} fill={strokeNetwork} />
        </>
      )}
    </svg>
  );
};

interface ClearanceDiagramSvgProps {
  record: ClearanceRecord;
  linkedPointCodes: Record<string, string>;
  selectedDimKey?: string | null;
  onSelectDim?: (dimKey: string) => void;
  blueprintMode?: boolean;
}

export const ClearanceDiagramSvg = forwardRef<
  SVGSVGElement,
  ClearanceDiagramSvgProps
>(
  (
    {
      record,
      linkedPointCodes,
      selectedDimKey,
      onSelectDim,
      blueprintMode = false,
    },
    ref,
  ) => {
    const spec = getClearanceSituation(record.situationNumber);
    const safety = evaluateClearanceSafety(record.dimensions);

    const bg = blueprintMode ? '#FFFFFF' : '#0B1120';
    const ink = blueprintMode ? '#0F172A' : '#E2E8F0';
    const curb = blueprintMode ? '#475569' : '#94A3B8';
    const roadFill = blueprintMode ? '#F1F5F9' : '#0F172A';
    const edifFill = blueprintMode ? '#E2E8F0' : 'rgba(51, 65, 85, 0.55)';
    const avancoFill = blueprintMode ? 'rgba(239,68,68,0.2)' : 'rgba(239,68,68,0.28)';
    const btColor = blueprintMode ? '#1D4ED8' : '#38BDF8';
    const mtColor = blueprintMode ? '#B45309' : '#F59E0B';

    const poleText = (role: string, num: string) =>
      linkedPointCodes[role] ? `P${num} (${linkedPointCodes[role]})` : `Poste ${num}`;

    const renderPole = (cx: number, cy: number, role: string, num: string, highlight = false) => (
      <g key={role}>
        <circle
          cx={cx}
          cy={cy}
          r={10}
          fill={bg}
          stroke={highlight ? '#EF4444' : ink}
          strokeWidth={2.5}
        />
        <circle cx={cx} cy={cy} r={4.5} fill={highlight ? '#EF4444' : ink} />
        <text
          x={cx}
          y={cy + 23}
          textAnchor="middle"
          fontSize={10}
          fontWeight="800"
          fill={highlight ? '#EF4444' : ink}
        >
          {poleText(role, num)}
        </text>
      </g>
    );

    const isCorner =
      spec.layoutKind === 'CORNER_CENTRAL_POSTE' ||
      spec.layoutKind === 'CORNER_TWO_POSTES' ||
      spec.layoutKind === 'CORNER_RODO_POSTE';

    return (
      <svg
        ref={ref}
        viewBox="0 0 760 410"
        className="w-full h-auto rounded-xl border border-slate-700 select-none"
        style={{ background: bg }}
      >
        <defs>
          <pattern
            id="avanco-hatch"
            width="8"
            height="8"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <line x1="0" y1="0" x2="0" y2="8" stroke="#EF4444" strokeWidth="1.5" />
          </pattern>
          <marker
            id="cd-arrow-end"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={curb} />
          </marker>
          <marker
            id="cd-arrow-red"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#EF4444" />
          </marker>
          <marker
            id="cd-arrow-bt"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={btColor} />
          </marker>
          <marker
            id="cd-arrow-mt"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={mtColor} />
          </marker>
        </defs>

        {/* Title Header inside Blueprint */}
        <text x={18} y={24} fontSize={12} fontWeight="900" fill={ink}>
          CEMIG — {spec.fullTitle.toUpperCase()}
        </text>
        <text x={18} y={39} fontSize={9.5} fill={curb}>
          {record.code} • Lado da Edificação: {record.ladoEdificacao ?? 'ESQUERDO'}
          {!blueprintMode && (
            <tspan data-havoc-screen-only="true">
              {' '}• Clique em qualquer caixa d= para editar a cota
            </tspan>
          )}
        </text>

        {/* ================= STRAIGHT SPAN LAYOUTS (01 - 04) ================= */}
        {!isCorner && (
          <g>
            {/* Street / Roadway */}
            <rect x={20} y={272} width={720} height={115} fill={roadFill} />
            <text x={380} y={365} textAnchor="middle" fontSize={11} fontWeight="700" fill={curb} letterSpacing={3}>
              LEITO DA VIA PÚBLICA
            </text>

            {/* Curb (Meio-fio) & Sidewalk (Passeio) — PASSEIO deslocado para nunca sobrepor d3 */}
            <line x1={20} y1={272} x2={740} y2={272} stroke={curb} strokeWidth={2.5} />
            <text x={28} y={246} fontSize={9.2} fill={curb} fontWeight="800" letterSpacing={1.2}>
              PASSEIO
            </text>

            {/* Building (Edificação) */}
            <rect
              x={190}
              y={74}
              width={380}
              height={102}
              fill={edifFill}
              stroke={ink}
              strokeWidth={2}
            />
            <text x={380} y={122} textAnchor="middle" fontSize={13} fontWeight="900" fill={ink}>
              EDIFICAÇÃO
            </text>

            {/* Avanço (Situações 02 e 04) */}
            {spec.hasAvanco && (
              <g>
                <rect
                  x={270}
                  y={176}
                  width={220}
                  height={28}
                  fill={avancoFill}
                  stroke="#EF4444"
                  strokeWidth={2}
                />
                <rect
                  x={270}
                  y={176}
                  width={220}
                  height={28}
                  fill="url(#avanco-hatch)"
                  opacity={0.55}
                />
                <text x={380} y={194} textAnchor="middle" fontSize={10} fontWeight="900" fill="#EF4444">
                  AVANÇO (SACADA / MARQUISE)
                </text>
              </g>
            )}

            {/* Conductors BT & MT */}
            <line x1={70} y1={296} x2={690} y2={296} stroke={btColor} strokeWidth={2.5} />
            <text x={35} y={300} fontSize={9.5} fontWeight="800" fill={btColor}>
              B.T.
            </text>
            <line x1={70} y1={314} x2={690} y2={314} stroke={mtColor} strokeWidth={2.5} strokeDasharray="8 4" />
            <text x={35} y={318} fontSize={9.5} fontWeight="800" fill={mtColor}>
              M.T.
            </text>

            {/* Poles */}
            {spec.layoutKind === 'SPAN_2_POLES' ? (
              <>
                {renderPole(145, 304, 'P1', '01')}
                {renderPole(615, 304, 'P2', '02')}
              </>
            ) : (
              <>
                {renderPole(98, 304, 'P1', '01')}
                {renderPole(380, 304, 'P2', '02', true)}
                {renderPole(662, 304, 'P3', '03')}
              </>
            )}
          </g>
        )}

        {/* ================= CORNER LAYOUTS (05 - 10) ================= */}
        {isCorner && (
          <g>
            {/* L-Shaped Roadways */}
            <rect x={20} y={310} width={720} height={85} fill={roadFill} />
            <rect x={545} y={45} width={195} height={350} fill={roadFill} />

            {/* Curbs */}
            <path d="M 20 310 H 545 V 45" fill="none" stroke={curb} strokeWidth={2.5} />
            <text x={140} y={376} fontSize={10.5} fontWeight="700" fill={curb} letterSpacing={2}>
              VIA PRINCIPAL
            </text>
            <text
              x={645}
              y={170}
              fontSize={10.5}
              fontWeight="700"
              fill={curb}
              letterSpacing={2}
              transform="rotate(-90 645 170)"
              textAnchor="middle"
            >
              VIA TRANSVERSAL
            </text>

            {/* Building at Corner */}
            <rect
              x={150}
              y={74}
              width={295}
              height={148}
              fill={edifFill}
              stroke={ink}
              strokeWidth={2}
            />
            <text x={295} y={144} textAnchor="middle" fontSize={13} fontWeight="900" fill={ink}>
              EDIFICAÇÃO (ESQUINA)
            </text>

            {/* Avanço on Corner */}
            {spec.hasAvanco && (
              <g>
                <path
                  d="M 235 222 H 445 V 115 H 472 V 248 H 235 Z"
                  fill={avancoFill}
                  stroke="#EF4444"
                  strokeWidth={2}
                />
                <text x={342} y={240} textAnchor="middle" fontSize={9.5} fontWeight="900" fill="#EF4444">
                  AVANÇO
                </text>
              </g>
            )}

            {/* Networks by Corner Layout */}
            {spec.layoutKind === 'CORNER_TWO_POSTES' ? (
              <>
                {/* Via A span P1 -> P2 */}
                <path d="M 85 328 H 455" fill="none" stroke={btColor} strokeWidth={2.4} />
                <path d="M 85 344 H 455" fill="none" stroke={mtColor} strokeWidth={2.4} strokeDasharray="8 4" />
                {/* Via B span P5 -> P4 */}
                <path d="M 565 200 V 72" fill="none" stroke={btColor} strokeWidth={2.4} />
                <path d="M 582 200 V 72" fill="none" stroke={mtColor} strokeWidth={2.4} strokeDasharray="8 4" />
                {renderPole(102, 336, 'P1', '01')}
                {renderPole(445, 336, 'P2', '02', true)}
                {renderPole(573, 198, 'P5', '05', true)}
                {renderPole(573, 74, 'P4', '04')}
              </>
            ) : (
              <>
                {/* Central (P2 at 566,336) or Rodo (P2 at 492,324) */}
                {(() => {
                  const p2x = spec.layoutKind === 'CORNER_RODO_POSTE' ? 498 : 566;
                  const p2y = spec.layoutKind === 'CORNER_RODO_POSTE' ? 322 : 336;
                  return (
                    <>
                      <path
                        d={`M 92 330 L ${p2x} ${p2y - 6} L 568 78`}
                        fill="none"
                        stroke={btColor}
                        strokeWidth={2.4}
                      />
                      <path
                        d={`M 92 346 L ${p2x} ${p2y + 10} L 584 78`}
                        fill="none"
                        stroke={mtColor}
                        strokeWidth={2.4}
                        strokeDasharray="8 4"
                      />
                      {record.flyingTapActive && (
                        <g>
                          <path
                            d={`M ${p2x - 45} ${p2y - 5} Q ${p2x + 12} ${p2y - 45} 568 ${p2y - 75}`}
                            fill="none"
                            stroke="#EC4899"
                            strokeWidth={2.4}
                            strokeDasharray="5 3"
                          />
                          <text
                            x={p2x + 28}
                            y={p2y - 50}
                            fontSize={9.5}
                            fontWeight="900"
                            fill="#EC4899"
                          >
                            FLYING-TAP
                          </text>
                        </g>
                      )}
                      {renderPole(110, 338, 'P1', '01')}
                      {renderPole(p2x, p2y, 'P2', '02', true)}
                      {renderPole(574, 80, 'P3', '03')}
                    </>
                  );
                })()}
              </>
            )}
          </g>
        )}

        {/* ================= ROTATABLE COMPASS ROSE (ROSA DOS VENTOS) ================= */}
        <g transform={`translate(708, 56) rotate(${record.northRotationDeg})`}>
          <circle r={24} fill={bg} stroke={curb} strokeWidth={1.3} />
          <line x1={0} y1={-22} x2={0} y2={22} stroke={curb} strokeWidth={0.9} />
          <line x1={-22} y1={0} x2={22} y2={0} stroke={curb} strokeWidth={0.9} />
          <polygon points="0,-20 5.5,4 0,-1 -5.5,4" fill="#EF4444" />
          <polygon points="0,20 4.5,-2 0,2 -4.5,-2" fill={curb} />
          <text
            x={0}
            y={-26}
            textAnchor="middle"
            fontSize={10}
            fontWeight="900"
            fill="#EF4444"
          >
            N
          </text>
        </g>

        {/* ================= VECTOR CAD DIMENSION LINES + CLICKABLE CALLOUTS (d1..d9) ================= */}
        {spec.dimensions.map((dim) => {
          const val = record.dimensions[dim.key] ?? dim.defaultVal;
          const isSelected = selectedDimKey === dim.key;
          const isUnsafe =
            (dim.isCriticalBt && safety.btViolated) ||
            (dim.isCriticalMt && safety.mtViolated);

          const boxBorder = isUnsafe
            ? '#EF4444'
            : isSelected
              ? '#F59E0B'
              : dim.isCriticalBt
                ? btColor
                : dim.isCriticalMt
                  ? mtColor
                  : curb;
          const boxBg = isUnsafe
            ? 'rgba(239, 68, 68, 0.22)'
            : blueprintMode
              ? '#FFFFFF'
              : 'rgba(15, 23, 42, 0.92)';
          const txtColor = isUnsafe
            ? '#EF4444'
            : blueprintMode
              ? '#0F172A'
              : '#F8FAFC';

          const markerId = isUnsafe
            ? 'url(#cd-arrow-red)'
            : dim.isCriticalBt
              ? 'url(#cd-arrow-bt)'
              : dim.isCriticalMt
                ? 'url(#cd-arrow-mt)'
                : 'url(#cd-arrow-end)';

          // Calcula linha de cota vetorial exata com setas + linhas de chamada tracejadas
          let seg: { x1: number; y1: number; x2: number; y2: number; ext1?: [number, number]; ext2?: [number, number] } | null = null;
          if (!isCorner) {
            const frontY = spec.hasAvanco ? 204 : 176;
            if (dim.key === 'd_p1_mf' || dim.key === 'd_p2_mf' || dim.key === 'd_p3_mf') {
              seg = { x1: dim.svgX, y1: 272, x2: dim.svgX, y2: 304 };
            } else if (dim.key === 'd_larg_passeio') {
              seg = { x1: dim.svgX + 44, y1: 176, x2: dim.svgX + 44, y2: 272, ext1: [190, 176], ext2: [dim.svgX + 44, 272] };
            } else if (dim.key === 'd_comp_edif') {
              seg = { x1: 190, y1: dim.svgY, x2: 570, y2: dim.svgY, ext1: [190, 74], ext2: [570, 74] };
            } else if (dim.key === 'd_p1_edif' || dim.key === 'd_p2_fim_esq') {
              seg = { x1: 145, y1: dim.svgY, x2: 190, y2: dim.svgY, ext1: [145, 304], ext2: [190, 176] };
            } else if (dim.key === 'd_p2_edif' || dim.key === 'd_p2_fim_dir') {
              seg = { x1: 570, y1: dim.svgY, x2: 615, y2: dim.svgY, ext1: [570, 176], ext2: [615, 304] };
            } else if (dim.key === 'd_avanco') {
              seg = { x1: 498, y1: 176, x2: 498, y2: 204, ext1: [490, 176], ext2: [490, 204] };
            } else if (dim.key === 'd_rede_bt') {
              seg = { x1: dim.svgX, y1: frontY, x2: dim.svgX, y2: 296 };
            } else if (dim.key === 'd_rede_mt') {
              seg = { x1: dim.svgX, y1: frontY, x2: dim.svgX, y2: 314 };
            }
          } else {
            if (dim.key === 'd_rede_bt') {
              seg = { x1: dim.svgX, y1: spec.hasAvanco ? 248 : 222, x2: dim.svgX, y2: 330 };
            } else if (dim.key === 'd_rede_mt') {
              seg = { x1: dim.svgX, y1: spec.hasAvanco ? 248 : 222, x2: dim.svgX, y2: 346 };
            } else if (dim.key === 'd_comp_edif') {
              seg = { x1: 150, y1: dim.svgY, x2: 445, y2: dim.svgY, ext1: [150, 74], ext2: [445, 74] };
            } else if (dim.key.includes('_mf')) {
              seg = { x1: dim.svgX, y1: dim.svgY - 14, x2: dim.svgX, y2: dim.svgY + 14 };
            } else {
              seg = { x1: dim.svgX - 24, y1: dim.svgY, x2: dim.svgX + 24, y2: dim.svgY };
            }
          }

          return (
            <g key={dim.key}>
              {seg && (
                <g pointerEvents="none">
                  {seg.ext1 && (
                    <line
                      x1={seg.x1}
                      y1={seg.y1}
                      x2={seg.ext1[0]}
                      y2={seg.ext1[1]}
                      stroke={boxBorder}
                      strokeWidth={0.85}
                      strokeDasharray="3 2"
                      opacity={0.7}
                    />
                  )}
                  {seg.ext2 && (
                    <line
                      x1={seg.x2}
                      y1={seg.y2}
                      x2={seg.ext2[0]}
                      y2={seg.ext2[1]}
                      stroke={boxBorder}
                      strokeWidth={0.85}
                      strokeDasharray="3 2"
                      opacity={0.7}
                    />
                  )}
                  <line
                    x1={seg.x1}
                    y1={seg.y1}
                    x2={seg.x2}
                    y2={seg.y2}
                    stroke={boxBorder}
                    strokeWidth={1.25}
                    markerStart={markerId}
                    markerEnd={markerId}
                  />
                </g>
              )}
              <g
                transform={`translate(${dim.svgX}, ${dim.svgY})`}
                onClick={() => onSelectDim?.(dim.key)}
                className={onSelectDim ? 'cursor-pointer' : undefined}
              >
                <rect
                  x={-36}
                  y={-12}
                  width={72}
                  height={22}
                  rx={4}
                  fill={boxBg}
                  stroke={boxBorder}
                  strokeWidth={isSelected || isUnsafe ? 2 : 1.1}
                />
                <text
                  x={0}
                  y={2.5}
                  textAnchor="middle"
                  fontSize={9.5}
                  fontWeight="900"
                  fontFamily="monospace"
                  fill={txtColor}
                >
                  {dim.code}={val.toFixed(2)}m
                </text>
              </g>
            </g>
          );
        })}
      </svg>
    );
  },
);

ClearanceDiagramSvg.displayName = 'ClearanceDiagramSvg';
