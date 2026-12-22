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

    const clamp = (v: number, min: number, max: number) =>
      Math.max(min, Math.min(max, v));
    const dimVal = (key: string, fallback: number) => {
      const v = record.dimensions?.[key];
      return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    };

    // ================= GEOMETRIA DINÂMICA — LAYOUTS RETOS (01 - 04) =================
    const curbY = 276;
    const sidewalkM = dimVal('d_larg_passeio', 2.2);
    const sidewalkPx = clamp(sidewalkM * 36, 68, 108);
    const bldgBottomY = curbY - sidewalkPx;
    const bldgTopY = 74;
    const bldgH = Math.max(70, bldgBottomY - bldgTopY);

    const compEdifM = dimVal('d_comp_edif', spec.layoutKind === 'SPAN_3_POLES' ? 18 : 14.5);
    const bldgW = clamp(compEdifM * 18, 190, 340);
    const bldgLeft = 380 - bldgW / 2;
    const bldgRight = 380 + bldgW / 2;

    const avancoM = dimVal('d_avanco', 1.1);
    const avancoPx = spec.hasAvanco ? clamp(avancoM * 22, 18, Math.min(sidewalkPx * 0.44, 40)) : 0;
    const avancoBottomY = bldgBottomY + avancoPx;
    const avancoW = Math.min(bldgW * 0.62, 220);
    const avancoLeft = 380 - avancoW / 2;

    const straightPoleY = (mfVal: number) =>
      Math.max(
        avancoBottomY + 20,
        curbY - clamp(mfVal * 26, 8, Math.max(10, sidewalkPx * 0.36)),
      );

    const p1EdifM = dimVal('d_p1_edif', 8.2);
    const p2EdifM = dimVal('d_p2_edif', 9.1);
    const p1MfM = dimVal('d_p1_mf', 0.45);
    const p2MfM = dimVal('d_p2_mf', 0.45);
    const p3MfM = dimVal('d_p3_mf', 0.45);

    const p1X = clamp(bldgLeft - clamp(p1EdifM * 11, 30, 120), 72, bldgLeft - 24);
    const p1Y = straightPoleY(p1MfM);

    const p2StraightX =
      spec.layoutKind === 'SPAN_2_POLES'
        ? clamp(bldgRight + clamp(p2EdifM * 11, 30, 120), bldgRight + 24, 688)
        : (() => {
            const leftD = Math.max(0.5, dimVal('d_p2_fim_esq', compEdifM / 2));
            const rightD = Math.max(0.5, dimVal('d_p2_fim_dir', compEdifM / 2));
            const frac = clamp(leftD / (leftD + rightD), 0.2, 0.8);
            return clamp(bldgLeft + bldgW * frac, bldgLeft + 36, bldgRight - 36);
          })();
    const p2StraightY = straightPoleY(p2MfM);

    const p3X = clamp(bldgRight + 62, bldgRight + 24, 688);
    const p3Y = straightPoleY(p3MfM);

    const netBtOffset = clamp(dimVal('d_rede_bt', 1.15) * 14, 14, 40);
    const netMtOffset = clamp(dimVal('d_rede_mt', 1.75) * 14, netBtOffset + 12, 60);
    const baseNetY = Math.min(curbY - 12, avancoBottomY + netBtOffset);
    const btLineY = clamp(baseNetY, avancoBottomY + 14, curbY + 14);
    const mtLineY = clamp(
      Math.max(btLineY + 14, avancoBottomY + netMtOffset),
      btLineY + 14,
      curbY + 34,
    );

    // ================= GEOMETRIA DINÂMICA — LAYOUTS DE ESQUINA (05 - 10) =================
    const cornerCurbX = 545;
    const cornerCurbY = 310;
    const sideAPx = clamp(dimVal('d_larg_passeio_a', 2.4) * 32, 62, 98);
    const sideBPx = clamp(dimVal('d_larg_passeio_b', 2.1) * 32, 58, 96);
    const cBldgRight = cornerCurbX - sideBPx;
    const cBldgBottom = cornerCurbY - sideAPx;
    const cBldgW = clamp(dimVal('d_comp_edif', 14.5) * 18, 190, Math.max(190, cBldgRight - 108));
    const cBldgLeft = Math.max(108, cBldgRight - cBldgW);
    const cBldgTop = 74;
    const cBldgH = Math.max(90, cBldgBottom - cBldgTop);

    const cAvancoPx = spec.hasAvanco
      ? clamp(dimVal('d_avanco', 1.15) * 18, 16, Math.min(sideAPx * 0.42, sideBPx * 0.42, 30))
      : 0;
    const cAvancoBottom = cBldgBottom + cAvancoPx;
    const cAvancoRight = cBldgRight + cAvancoPx;

    const cP1X = clamp(cBldgLeft - clamp(dimVal('d_p1_edif', 7.5) * 7, 22, 65), 62, cBldgLeft - 20);
    const cP1Y = Math.max(
      cAvancoBottom + 18,
      cornerCurbY - clamp(dimVal('d_p1_mf', 0.45) * 24, 8, 22),
    );
    const quinaDist = clamp(dimVal('d_quina_p2', 2.35) * 12, 18, 48);
    const cP2TwoX = clamp(cAvancoRight + quinaDist * 0.35, cBldgRight - 10, cornerCurbX - 42);
    const cP2TwoY = Math.max(
      cAvancoBottom + 18,
      cornerCurbY - clamp(dimVal('d_p2_mf', 0.45) * 24, 8, 22),
    );
    const cP5X = Math.max(
      cAvancoRight + 22,
      cornerCurbX - clamp(dimVal('d_p5_mf', 0.45) * 24, 8, 22),
    );
    const cP5Y = clamp(cAvancoBottom - 16, cBldgTop + 60, cornerCurbY - 36);
    const cP4X = cP5X;
    const cP4Y = clamp(cBldgTop + clamp(dimVal('d_p4_edif', 6.5) * 2, 0, 26), 68, 102);

    const cP2CentralX =
      spec.layoutKind === 'CORNER_RODO_POSTE'
        ? Math.max(
            cAvancoRight + 18,
            cornerCurbX - clamp(dimVal('d_p2_mf_b', 0.5) * 28, 14, 38),
          )
        : Math.max(
            cAvancoRight + 22,
            cornerCurbX - clamp(dimVal('d_p2_mf_b', 0.5) * 24, 8, 22),
          );
    const cP2CentralY =
      spec.layoutKind === 'CORNER_RODO_POSTE'
        ? Math.max(
            cAvancoBottom + 18,
            cornerCurbY - clamp(dimVal('d_p2_mf_a', 0.5) * 28, 14, 34),
          )
        : Math.max(
            cAvancoBottom + 18,
            cornerCurbY - clamp(dimVal('d_p2_mf_a', 0.5) * 24, 8, 22),
          );
    const cP3X = Math.max(
      cAvancoRight + 22,
      cornerCurbX - clamp(dimVal('d_p3_mf', 0.45) * 24, 8, 22),
    );
    const cP3Y = 82;

    const cBtY = clamp(cAvancoBottom + clamp(dimVal('d_rede_bt', 1.05) * 14, 14, 34), cAvancoBottom + 14, cornerCurbY + 8);
    const cMtY = clamp(
      Math.max(cBtY + 13, cAvancoBottom + clamp(dimVal('d_rede_mt', 1.55) * 14, 24, 48)),
      cBtY + 13,
      cornerCurbY + 26,
    );

    const cornerPoles: Record<string, [number, number]> =
      spec.layoutKind === 'CORNER_TWO_POSTES'
        ? { P1: [cP1X, cP1Y], P2: [cP2TwoX, cP2TwoY], P5: [cP5X, cP5Y], P4: [cP4X, cP4Y] }
        : { P1: [cP1X, cP1Y], P2: [cP2CentralX, cP2CentralY], P3: [cP3X, cP3Y] };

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
          RELATÓRIO — {spec.fullTitle.toUpperCase()}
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
            <rect x={20} y={curbY} width={720} height={410 - curbY - 22} fill={roadFill} />
            <text x={380} y={365} textAnchor="middle" fontSize={11} fontWeight="700" fill={curb} letterSpacing={3}>
              LEITO DA VIA PÚBLICA
            </text>

            {/* Curb (Meio-fio) & Sidewalk (Passeio) */}
            <line x1={20} y1={curbY} x2={740} y2={curbY} stroke={curb} strokeWidth={2.5} />
            <text x={28} y={Math.max(198, curbY - 22)} fontSize={9.2} fill={curb} fontWeight="800" letterSpacing={1.2}>
              PASSEIO
            </text>

            {/* Building (Edificação) */}
            <rect
              x={bldgLeft}
              y={bldgTopY}
              width={bldgW}
              height={bldgH}
              fill={edifFill}
              stroke={ink}
              strokeWidth={2}
            />
            <text x={380} y={bldgTopY + bldgH / 2 + 4} textAnchor="middle" fontSize={13} fontWeight="900" fill={ink}>
              EDIFICAÇÃO
            </text>

            {/* Avanço (Situações 02 e 04) */}
            {spec.hasAvanco && (
              <g>
                <rect
                  x={avancoLeft}
                  y={bldgBottomY}
                  width={avancoW}
                  height={avancoPx}
                  fill={avancoFill}
                  stroke="#EF4444"
                  strokeWidth={2}
                />
                <rect
                  x={avancoLeft}
                  y={bldgBottomY}
                  width={avancoW}
                  height={avancoPx}
                  fill="url(#avanco-hatch)"
                  opacity={0.55}
                />
                <text x={380} y={bldgBottomY + avancoPx / 2 + 3.5} textAnchor="middle" fontSize={9.5} fontWeight="900" fill="#EF4444">
                  AVANÇO (SACADA / MARQUISE)
                </text>
              </g>
            )}

            {/* Conductors BT & MT */}
            <line x1={Math.min(p1X - 24, 66)} y1={btLineY} x2={Math.max(spec.layoutKind === 'SPAN_2_POLES' ? p2StraightX + 24 : p3X + 24, 694)} y2={btLineY} stroke={btColor} strokeWidth={2.5} />
            <text x={30} y={btLineY + 3.5} fontSize={9.2} fontWeight="800" fill={btColor}>
              B.T.
            </text>
            <line x1={Math.min(p1X - 24, 66)} y1={mtLineY} x2={Math.max(spec.layoutKind === 'SPAN_2_POLES' ? p2StraightX + 24 : p3X + 24, 694)} y2={mtLineY} stroke={mtColor} strokeWidth={2.5} strokeDasharray="8 4" />
            <text x={30} y={mtLineY + 3.5} fontSize={9.2} fontWeight="800" fill={mtColor}>
              M.T.
            </text>

            {/* Poles positioned on sidewalk respecting real distances */}
            {spec.layoutKind === 'SPAN_2_POLES' ? (
              <>
                {renderPole(p1X, p1Y, 'P1', '01')}
                {renderPole(p2StraightX, p2StraightY, 'P2', '02')}
              </>
            ) : (
              <>
                {renderPole(p1X, p1Y, 'P1', '01')}
                {renderPole(p2StraightX, p2StraightY, 'P2', '02', true)}
                {renderPole(p3X, p3Y, 'P3', '03')}
              </>
            )}
          </g>
        )}

        {/* ================= CORNER LAYOUTS (05 - 10) ================= */}
        {isCorner && (
          <g>
            {/* L-Shaped Roadways */}
            <rect x={20} y={cornerCurbY} width={720} height={85} fill={roadFill} />
            <rect x={cornerCurbX} y={45} width={195} height={350} fill={roadFill} />

            {/* Curbs */}
            <path d={`M 20 ${cornerCurbY} H ${cornerCurbX} V 45`} fill="none" stroke={curb} strokeWidth={2.5} />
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
              x={cBldgLeft}
              y={cBldgTop}
              width={cBldgW}
              height={cBldgH}
              fill={edifFill}
              stroke={ink}
              strokeWidth={2}
            />
            <text
              x={cBldgLeft + cBldgW / 2}
              y={cBldgTop + cBldgH / 2 + 4}
              textAnchor="middle"
              fontSize={12.5}
              fontWeight="900"
              fill={ink}
            >
              EDIFICAÇÃO (ESQUINA)
            </text>

            {/* Avanço on Corner */}
            {spec.hasAvanco && (
              <g>
                <path
                  d={`M ${cBldgLeft + cBldgW * 0.25} ${cBldgBottom} H ${cBldgRight} V ${cBldgTop + 36} H ${cAvancoRight} V ${cAvancoBottom} H ${cBldgLeft + cBldgW * 0.25} Z`}
                  fill={avancoFill}
                  stroke="#EF4444"
                  strokeWidth={2}
                />
                <text
                  x={cBldgLeft + cBldgW * 0.62}
                  y={cBldgBottom + cAvancoPx / 2 + 3.5}
                  textAnchor="middle"
                  fontSize={9}
                  fontWeight="900"
                  fill="#EF4444"
                >
                  AVANÇO
                </text>
              </g>
            )}

            {/* Networks by Corner Layout */}
            {spec.layoutKind === 'CORNER_TWO_POSTES' ? (
              <>
                <path d={`M ${cP1X - 18} ${cBtY} H ${cP2TwoX + 16}`} fill="none" stroke={btColor} strokeWidth={2.4} />
                <path d={`M ${cP1X - 18} ${cMtY} H ${cP2TwoX + 16}`} fill="none" stroke={mtColor} strokeWidth={2.4} strokeDasharray="8 4" />
                <path d={`M ${cP5X - 6} ${cP5Y + 12} V ${cP4Y - 12}`} fill="none" stroke={btColor} strokeWidth={2.4} />
                <path d={`M ${cP5X + 8} ${cP5Y + 12} V ${cP4Y - 12}`} fill="none" stroke={mtColor} strokeWidth={2.4} strokeDasharray="8 4" />
                {renderPole(cP1X, cP1Y, 'P1', '01')}
                {renderPole(cP2TwoX, cP2TwoY, 'P2', '02', true)}
                {renderPole(cP5X, cP5Y, 'P5', '05', true)}
                {renderPole(cP4X, cP4Y, 'P4', '04')}
              </>
            ) : (
              <>
                <path
                  d={`M ${cP1X - 18} ${cBtY} L ${cP2CentralX} ${cBtY} L ${cP3X} ${cP3Y - 10}`}
                  fill="none"
                  stroke={btColor}
                  strokeWidth={2.4}
                />
                <path
                  d={`M ${cP1X - 18} ${cMtY} L ${cP2CentralX + 8} ${cMtY} L ${cP3X + 12} ${cP3Y - 10}`}
                  fill="none"
                  stroke={mtColor}
                  strokeWidth={2.4}
                  strokeDasharray="8 4"
                />
                {record.flyingTapActive && (
                  <g>
                    <path
                      d={`M ${cP2CentralX - 42} ${cBtY} Q ${cP2CentralX + 8} ${cP2CentralY - 40} ${cP3X} ${Math.max(120, cP2CentralY - 82)}`}
                      fill="none"
                      stroke="#EC4899"
                      strokeWidth={2.4}
                      strokeDasharray="5 3"
                    />
                    <text
                      x={Math.min(620, cP2CentralX + 20)}
                      y={cP2CentralY - 46}
                      fontSize={9.5}
                      fontWeight="900"
                      fill="#EC4899"
                    >
                      FLYING-TAP
                    </text>
                  </g>
                )}
                {renderPole(cP1X, cP1Y, 'P1', '01')}
                {renderPole(cP2CentralX, cP2CentralY, 'P2', '02', true)}
                {renderPole(cP3X, cP3Y, 'P3', '03')}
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

          // Calcula linha de cota vetorial e posição do badge ancoradas nas coordenadas reais
          let seg: { x1: number; y1: number; x2: number; y2: number; ext1?: [number, number]; ext2?: [number, number] } | null = null;
          let badgeX = dim.svgX;
          let badgeY = dim.svgY;
          if (!isCorner) {
            const frontY = spec.hasAvanco ? avancoBottomY : bldgBottomY;
            if (dim.key === 'd_p1_mf') {
              seg = { x1: p1X, y1: p1Y, x2: p1X, y2: curbY };
              badgeX = p1X;
              badgeY = curbY + 42;
            } else if (dim.key === 'd_p2_mf') {
              seg = { x1: p2StraightX, y1: p2StraightY, x2: p2StraightX, y2: curbY };
              badgeX = p2StraightX;
              badgeY = curbY + 42;
            } else if (dim.key === 'd_p3_mf') {
              seg = { x1: p3X, y1: p3Y, x2: p3X, y2: curbY };
              badgeX = p3X;
              badgeY = curbY + 42;
            } else if (dim.key === 'd_larg_passeio') {
              const lx = Math.max(46, Math.min(bldgLeft, p1X) - 18);
              seg = { x1: lx, y1: bldgBottomY, x2: lx, y2: curbY, ext1: [bldgLeft, bldgBottomY], ext2: [lx, curbY] };
              badgeX = lx + 4;
              badgeY = (bldgBottomY + curbY) / 2;
            } else if (dim.key === 'd_comp_edif') {
              const ly = bldgTopY - 12;
              seg = { x1: bldgLeft, y1: ly, x2: bldgRight, y2: ly, ext1: [bldgLeft, bldgTopY], ext2: [bldgRight, bldgTopY] };
              badgeX = 380;
              badgeY = ly;
            } else if (dim.key === 'd_p1_edif') {
              const ly = bldgBottomY - 12;
              seg = { x1: p1X, y1: ly, x2: bldgLeft, y2: ly, ext1: [p1X, p1Y], ext2: [bldgLeft, bldgBottomY] };
              badgeX = (p1X + bldgLeft) / 2;
              badgeY = ly;
            } else if (dim.key === 'd_p2_edif') {
              const ly = bldgBottomY - 12;
              seg = { x1: bldgRight, y1: ly, x2: p2StraightX, y2: ly, ext1: [bldgRight, bldgBottomY], ext2: [p2StraightX, p2StraightY] };
              badgeX = (bldgRight + p2StraightX) / 2;
              badgeY = ly;
            } else if (dim.key === 'd_p2_fim_esq') {
              const ly = bldgBottomY - 12;
              seg = { x1: bldgLeft, y1: ly, x2: p2StraightX, y2: ly, ext1: [bldgLeft, bldgBottomY], ext2: [p2StraightX, p2StraightY] };
              badgeX = (bldgLeft + p2StraightX) / 2;
              badgeY = ly;
            } else if (dim.key === 'd_p2_fim_dir') {
              const ly = bldgBottomY - 12;
              seg = { x1: p2StraightX, y1: ly, x2: bldgRight, y2: ly, ext1: [p2StraightX, p2StraightY], ext2: [bldgRight, bldgBottomY] };
              badgeX = (p2StraightX + bldgRight) / 2;
              badgeY = ly;
            } else if (dim.key === 'd_avanco') {
              const lx = avancoLeft + avancoW + 10;
              seg = { x1: lx, y1: bldgBottomY, x2: lx, y2: avancoBottomY, ext1: [avancoLeft + avancoW, bldgBottomY], ext2: [avancoLeft + avancoW, avancoBottomY] };
              badgeX = Math.min(690, lx + 38);
              badgeY = (bldgBottomY + avancoBottomY) / 2;
            } else if (dim.key === 'd_rede_bt') {
              const rx = spec.layoutKind === 'SPAN_3_POLES' ? clamp(bldgLeft + 52, 230, 340) : 322;
              seg = { x1: rx, y1: frontY, x2: rx, y2: btLineY };
              badgeX = rx;
              badgeY = (frontY + btLineY) / 2;
            } else if (dim.key === 'd_rede_mt') {
              const rx = spec.layoutKind === 'SPAN_3_POLES' ? clamp(bldgRight - 52, 420, 530) : 446;
              seg = { x1: rx, y1: frontY, x2: rx, y2: mtLineY };
              badgeX = rx;
              badgeY = (frontY + mtLineY) / 2 + 8;
            }
          } else {
            const frontY = spec.hasAvanco ? cAvancoBottom : cBldgBottom;
            if (dim.key === 'd_rede_bt') {
              const rx = cBldgLeft + cBldgW * 0.35;
              seg = { x1: rx, y1: frontY, x2: rx, y2: cBtY };
              badgeX = rx;
              badgeY = (frontY + cBtY) / 2;
            } else if (dim.key === 'd_rede_mt') {
              const rx = cBldgLeft + cBldgW * 0.68;
              seg = { x1: rx, y1: frontY, x2: rx, y2: cMtY };
              badgeX = rx;
              badgeY = (frontY + cMtY) / 2 + 8;
            } else if (dim.key === 'd_comp_edif') {
              const ly = cBldgTop - 14;
              seg = { x1: cBldgLeft, y1: ly, x2: cBldgRight, y2: ly, ext1: [cBldgLeft, cBldgTop], ext2: [cBldgRight, cBldgTop] };
              badgeX = cBldgLeft + cBldgW / 2;
              badgeY = ly;
            } else if (dim.key === 'd_larg_passeio_a') {
              const lx = Math.max(46, cBldgLeft - 18);
              seg = { x1: lx, y1: cBldgBottom, x2: lx, y2: cornerCurbY, ext1: [cBldgLeft, cBldgBottom], ext2: [lx, cornerCurbY] };
              badgeX = lx + 4;
              badgeY = (cBldgBottom + cornerCurbY) / 2;
            } else if (dim.key === 'd_larg_passeio_b') {
              const ly = cBldgTop - 28;
              seg = { x1: cBldgRight, y1: ly, x2: cornerCurbX, y2: ly, ext1: [cBldgRight, cBldgTop], ext2: [cornerCurbX, 45] };
              badgeX = (cBldgRight + cornerCurbX) / 2;
              badgeY = ly;
            } else if (dim.key === 'd_p1_edif') {
              const ly = cBldgBottom - 12;
              seg = { x1: cornerPoles.P1[0], y1: ly, x2: cBldgLeft, y2: ly, ext1: [cornerPoles.P1[0], cornerPoles.P1[1]], ext2: [cBldgLeft, cBldgBottom] };
              badgeX = (cornerPoles.P1[0] + cBldgLeft) / 2;
              badgeY = ly;
            } else if (dim.key === 'd_p1_mf') {
              const [px, py] = cornerPoles.P1;
              seg = { x1: px, y1: py, x2: px, y2: cornerCurbY };
              badgeX = px + 14;
              badgeY = cornerCurbY + 34;
            } else if (dim.key === 'd_p2_mf' || dim.key === 'd_p2_mf_a') {
              const [px, py] = cornerPoles.P2;
              seg = { x1: px, y1: py, x2: px, y2: cornerCurbY };
              badgeX = Math.min(620, px);
              badgeY = cornerCurbY + 34;
            } else if (dim.key === 'd_p2_mf_b') {
              const [px, py] = cornerPoles.P2;
              seg = { x1: px, y1: py, x2: cornerCurbX, y2: py };
              badgeX = Math.min(660, cornerCurbX + 34);
              badgeY = py;
            } else if (dim.key === 'd_p3_mf' && cornerPoles.P3) {
              const [px, py] = cornerPoles.P3;
              seg = { x1: px, y1: py, x2: cornerCurbX, y2: py };
              badgeX = Math.min(640, cornerCurbX + 26);
              badgeY = py;
            } else if (dim.key === 'd_p5_mf' && cornerPoles.P5) {
              const [px, py] = cornerPoles.P5;
              seg = { x1: px, y1: py, x2: cornerCurbX, y2: py };
              badgeX = Math.min(660, cornerCurbX + 34);
              badgeY = py;
            } else if (dim.key === 'd_p4_edif' && cornerPoles.P4) {
              const [px, py] = cornerPoles.P4;
              seg = { x1: cBldgRight, y1: py, x2: px, y2: py };
              badgeX = (cBldgRight + px) / 2;
              badgeY = py - 14;
            } else if (dim.key === 'd_quina_p2') {
              const [px, py] = cornerPoles.P2;
              const qx = spec.hasAvanco ? cAvancoRight : cBldgRight;
              const qy = spec.hasAvanco ? cAvancoBottom : cBldgBottom;
              seg = { x1: qx, y1: qy, x2: px, y2: py };
              badgeX = (qx + px) / 2 - 18;
              badgeY = (qy + py) / 2;
            } else if (dim.key === 'd_avanco') {
              seg = { x1: cBldgRight, y1: cBldgBottom - 16, x2: cAvancoRight, y2: cBldgBottom - 16 };
              badgeX = cAvancoRight - 22;
              badgeY = cBldgBottom - 36;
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
                transform={`translate(${clamp(badgeX, 42, 718)}, ${clamp(badgeY, 54, 392)})`}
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
