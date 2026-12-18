import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  PoleServiceDropItem,
  ServiceDropRecord,
  SingleRamalSide,
  SurveyPoint,
} from '../../types/models';
import {
  formatRamalSideLabel,
  formatSingleRamalItemTag,
  resolveEffectivePontaleteM,
  resolvePoleServiceDropItems,
} from '../cemigNormsCatalog';
import {
  HAVOC_AUTHORSHIP_FOOTER,
  formatCombinedPoleStructures,
  formatRemoPoleSpec,
} from '../remoCemigFormatting';
import { formatWeatherReportSummary } from '../weather';
import type { ExportBundle } from './types';

export interface PoleRamaisReportRow {
  poleCode: string;
  sideLabel: string;
  lado: SingleRamalSide;
  pontaleteM: number;
  pontaleteLabel: string;
  cableLabel: string;
  patternLabel: string;
  metersLabel: string;
  distanceLabel: string;
  conditionLabel: string;
  meterNumber: string;
  installationNumber: string;
  compliantLabel: string;
  conditionAndNotes: string;
  sourceKind: 'SERVICE_DROP_RECORD' | 'POLE_LEGACY_ITEM' | 'CAIXA_ONLY';
  sourceId: string;
}

export interface PoleRamaisEntry {
  point: SurveyPoint;
  poleSpec: string;
  hasCaixaRamal: boolean;
  caixaRamalQtd?: number;
  caixaRamalObs?: string;
  leftItems: PoleServiceDropItem[];
  rightItems: PoleServiceDropItem[];
  rows: PoleRamaisReportRow[];
}

interface UnifiedRamalItem {
  item: PoleServiceDropItem;
  cableLabel: string;
  meterNumber: string;
  installationNumber: string;
  compliantLabel: string;
  sourceKind: 'SERVICE_DROP_RECORD' | 'POLE_LEGACY_ITEM';
  sourceId: string;
}

function mapRecordToUnifiedItems(rec: ServiceDropRecord): UnifiedRamalItem[] {
  const phaseType =
    rec.patternType === 'AGRUPADO'
      ? 'COLETIVA_MULTIPLOS_MEDIDORES'
      : rec.phase === 'TRIFASICO'
        ? 'TRIFASICO'
        : rec.phase === 'BIFASICO'
          ? 'BIFASICO'
          : 'MONOFASICO';
  const norm = rec.norm ?? (rec.patternType === 'AGRUPADO' ? 'ND-5.2' : 'ND-5.1');
  const noteParts = [
    rec.patternType,
    rec.meterNumber ? `Med. ${rec.meterNumber}` : '',
    rec.installationNumber ? `Inst. ${rec.installationNumber}` : '',
    !rec.compliant && rec.nonConformityReason
      ? `NC: ${rec.nonConformityReason}`
      : '',
    rec.notes,
  ].filter(Boolean);
  const cableLabel = rec.cableGauge || '16 mm² Multiplexado Al';
  const compliantLabel = rec.compliant ? 'Conforme' : 'Não Conforme';

  if (rec.ladoRamal === 'AMBOS_OS_LADOS') {
    const pontaleteAFavor = resolveEffectivePontaleteM('MESMO_LADO_ATRAS');
    const pontaleteContra = resolveEffectivePontaleteM('LADO_OPOSTO_TRAVESSIA');
    return [
      {
        item: {
          id: `${rec.id}-afavor`,
          lado: 'MESMO_LADO_ATRAS',
          norm,
          phaseType,
          metersCount: rec.quantity > 1 ? rec.quantity : undefined,
          distanciaMeters: rec.distanciaMeters,
          pontaleteM: pontaleteAFavor,
          condicaoDeslocamento: rec.condicaoDeslocamento,
          notes: noteParts.join(' • '),
        },
        cableLabel,
        meterNumber: rec.meterNumber || '',
        installationNumber: rec.installationNumber || '',
        compliantLabel,
        sourceKind: 'SERVICE_DROP_RECORD',
        sourceId: rec.id,
      },
      {
        item: {
          id: `${rec.id}-contra`,
          lado: 'LADO_OPOSTO_TRAVESSIA',
          norm,
          phaseType,
          metersCount: rec.quantity > 1 ? rec.quantity : undefined,
          distanciaMeters: rec.distanciaMeters,
          pontaleteM: pontaleteContra,
          condicaoDeslocamento: rec.condicaoDeslocamento,
          notes: noteParts.join(' • '),
        },
        cableLabel,
        meterNumber: rec.meterNumber || '',
        installationNumber: rec.installationNumber || '',
        compliantLabel,
        sourceKind: 'SERVICE_DROP_RECORD',
        sourceId: rec.id,
      },
    ];
  }

  const lado: SingleRamalSide =
    rec.ladoRamal === 'LADO_OPOSTO_TRAVESSIA'
      ? 'LADO_OPOSTO_TRAVESSIA'
      : 'MESMO_LADO_ATRAS';
  return [
    {
      item: {
        id: rec.id,
        lado,
        norm,
        phaseType,
        metersCount: rec.quantity > 1 ? rec.quantity : undefined,
        distanciaMeters: rec.distanciaMeters,
        pontaleteM: resolveEffectivePontaleteM(lado, rec.pontaleteM),
        condicaoDeslocamento: rec.condicaoDeslocamento,
        notes: noteParts.join(' • '),
      },
      cableLabel,
      meterNumber: rec.meterNumber || '',
      installationNumber: rec.installationNumber || '',
      compliantLabel,
      sourceKind: 'SERVICE_DROP_RECORD',
      sourceId: rec.id,
    },
  ];
}

export function collectPoleRamaisEntries(
  bundle: ExportBundle,
): PoleRamaisEntry[] {
  const dropsByPoint = new Map<string, ServiceDropRecord[]>();
  for (const sd of bundle.serviceDrops ?? []) {
    const arr = dropsByPoint.get(sd.pointId) ?? [];
    arr.push(sd);
    dropsByPoint.set(sd.pointId, arr);
  }

  const entries: PoleRamaisEntry[] = [];

  for (const pt of bundle.points) {
    const pointItems: UnifiedRamalItem[] = resolvePoleServiceDropItems(
      pt.serviceDrop,
    ).map((it) => ({
      item: it,
      cableLabel: '-',
      meterNumber: '',
      installationNumber: '',
      compliantLabel: 'Conforme',
      sourceKind: 'POLE_LEGACY_ITEM',
      sourceId: it.id,
    }));
    const linkedRecords = dropsByPoint.get(pt.id) ?? [];
    const recordItems = linkedRecords.flatMap(mapRecordToUnifiedItems);
    const allUnified = [...pointItems, ...recordItems];
    const allItems = allUnified.map((u) => u.item);
    const hasCaixaRamal = Boolean(pt.serviceDrop?.hasCaixaRamal);

    if (allItems.length === 0 && !hasCaixaRamal) continue;

    const leftItems = allItems.filter((it) => it.lado === 'MESMO_LADO_ATRAS');
    const rightItems = allItems.filter(
      (it) => it.lado === 'LADO_OPOSTO_TRAVESSIA',
    );
    const caixaLabel = hasCaixaRamal
      ? `Cx. Ramal (${pt.serviceDrop?.caixaRamalQtd ?? 1})`
      : '-';

    const rows: PoleRamaisReportRow[] =
      allUnified.length > 0
        ? allUnified.map((u) => {
            const it = u.item;
            const pontaleteM = resolveEffectivePontaleteM(
              it.lado,
              it.pontaleteM,
            );
            const pontaleteLabel = `Pontalete ${pontaleteM}m`;
            const sideBase = formatRamalSideLabel(it.lado, pontaleteM, false);
            const metersTxt =
              it.phaseType === 'COLETIVA_MULTIPLOS_MEDIDORES'
                ? `${it.metersCount ?? 2} med.${hasCaixaRamal ? ` • ${caixaLabel}` : ''}`
                : hasCaixaRamal
                  ? `1 med. • ${caixaLabel}`
                  : '1 med.';
            const condTxt =
              it.condicaoDeslocamento === 'REQUER_SUBSTITUICAO'
                ? 'Substituir'
                : 'Alcança';
            const obsParts = [
              condTxt,
              it.notes,
              hasCaixaRamal ? pt.serviceDrop?.caixaRamalObs : undefined,
            ].filter((x): x is string => Boolean(x && x.trim()));
            return {
              poleCode: pt.code,
              sideLabel: `${sideBase} (${pontaleteLabel})`,
              lado: it.lado,
              pontaleteM,
              pontaleteLabel,
              cableLabel: u.cableLabel,
              patternLabel: formatSingleRamalItemTag(it),
              metersLabel: metersTxt,
              distanceLabel:
                typeof it.distanciaMeters === 'number' &&
                Number.isFinite(it.distanciaMeters)
                  ? `${it.distanciaMeters.toFixed(1).replace('.', ',')} m`
                  : 'N/I',
              conditionLabel: condTxt,
              meterNumber: u.meterNumber,
              installationNumber: u.installationNumber,
              compliantLabel: u.compliantLabel,
              conditionAndNotes: obsParts.join(' • '),
              sourceKind: u.sourceKind,
              sourceId: u.sourceId,
            };
          })
        : [
            {
              poleCode: pt.code,
              sideLabel: 'Ponto com Caixa de Ramal',
              lado: 'MESMO_LADO_ATRAS',
              pontaleteM: 4,
              pontaleteLabel: '-',
              cableLabel: '-',
              patternLabel: 'Caixa de Ramal',
              metersLabel: caixaLabel,
              distanceLabel: '-',
              conditionLabel: '-',
              meterNumber: '',
              installationNumber: '',
              compliantLabel: 'Conforme',
              conditionAndNotes:
                pt.serviceDrop?.caixaRamalObs || 'Sem ramais lançados',
              sourceKind: 'CAIXA_ONLY',
              sourceId: pt.id,
            },
          ];

    entries.push({
      point: pt,
      poleSpec: formatRemoPoleSpec(pt),
      hasCaixaRamal,
      caixaRamalQtd: pt.serviceDrop?.caixaRamalQtd,
      caixaRamalObs: pt.serviceDrop?.caixaRamalObs,
      leftItems,
      rightItems,
      rows,
    });
  }

  return entries;
}

export function hasAnyProjectRamais(bundle: ExportBundle): boolean {
  return collectPoleRamaisEntries(bundle).length > 0;
}

function addRamaisHeaderAndFooter(
  doc: jsPDF,
  bundle: ExportBundle,
  subtitle: string,
  pageNumber: number,
): number {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  const surv = bundle.project.surveyor;
  const respName =
    surv?.fullName || bundle.project.responsibleEngineer || 'Topógrafo';
  const maxTextW = w - 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const titleLines = doc
    .splitTextToSize(`${bundle.project.name}  |  ${subtitle}`, maxTextW)
    .slice(0, 2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  const weatherTxt = formatWeatherReportSummary(bundle.project, bundle.weather);
  const metaText = `${weatherTxt} | OS: ${bundle.project.serviceOrder || '-'} | Resp.: ${respName} | SIRGAS 2000 UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`;
  const metaLines = doc.splitTextToSize(metaText, maxTextW).slice(0, 2);

  const headerH = Math.max(
    21,
    10.5 + titleLines.length * 4.2 + metaLines.length * 3.4,
  );

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, headerH, 'F');
  doc.setTextColor(250, 204, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.0);
  doc.text(
    'Havoc — Engenharia & Topografia de Redes | Padrão CEMIG (ND-5.1 / ND-5.2)',
    10,
    6.5,
  );

  doc.setTextColor(248, 250, 252);
  doc.setFontSize(9.5);
  titleLines.forEach((line: string, i: number) => {
    doc.text(line, 10, 11.8 + i * 4.2);
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(148, 163, 184);
  const metaStartY = 11.8 + titleLines.length * 4.2 + 0.5;
  metaLines.forEach((line: string, i: number) => {
    doc.text(line, 10, metaStartY + i * 3.4);
  });

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.line(10, h - 10.5, w - 10, h - 10.5);
  doc.setTextColor(71, 85, 105);
  doc.setFontSize(6.8);
  const pageTxt = `Página ${pageNumber} • ${new Date().toLocaleDateString('pt-BR')}`;
  const rightW = doc.getTextWidth(pageTxt) + 6;
  const footerLines = doc.splitTextToSize(
    HAVOC_AUTHORSHIP_FOOTER,
    w - 20 - rightW,
  );
  doc.text(footerLines[0] ?? HAVOC_AUTHORSHIP_FOOTER, 10, h - 5.5);
  doc.text(pageTxt, w - 10, h - 5.5, { align: 'right' });

  return headerH + 5;
}

function drawRamaisSchematicDiagramPdf(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  entry: PoleRamaisEntry,
): void {
  const headerBandH = 10.5;
  const footerBandH = 8.0;
  const bodyTopY = y + headerBandH;
  const bodyBottomY = y + h - footerBandH;
  const bodyH = Math.max(24, bodyBottomY - bodyTopY);

  // Moldura externa do diagrama
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.rect(x, y, w, h, 'FD');

  // Geometria calibrada em 190mm:
  // Esquerda (A Favor): x..poleX (88mm) | Pista: roadLeftX..roadRightX (20mm) | Direita (Contra): roadRightX..x+w (75mm)
  const poleX = x + 88;
  const roadLeftX = poleX + 7;
  const roadRightX = roadLeftX + 20;
  const roadCenterX = (roadLeftX + roadRightX) / 2;
  const poleY = bodyTopY + bodyH * 0.5;

  // Faixa de cabeçalho dedicada
  doc.setFillColor(248, 250, 252);
  doc.rect(x + 0.5, y + 0.5, w - 1, headerBandH - 0.5, 'F');
  doc.setDrawColor(226, 232, 240);
  doc.line(x + 0.5, bodyTopY, x + w - 0.5, bodyTopY);

  // Faixa esquerda (Mesmo Lado / Passeio)
  doc.setFillColor(239, 246, 255);
  doc.rect(x + 0.5, bodyTopY, poleX - x - 0.5, bodyH, 'F');

  // Faixa direita (Lado Oposto / Travessia sobre pista)
  doc.setFillColor(255, 251, 235);
  doc.rect(roadRightX, bodyTopY, x + w - roadRightX - 0.5, bodyH, 'F');

  // Leito viário / Pista
  doc.setFillColor(241, 245, 249);
  doc.rect(roadLeftX, bodyTopY, roadRightX - roadLeftX, bodyH, 'F');

  // Bordas do meio-fio e eixo da rua
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.3);
  doc.line(roadLeftX, bodyTopY, roadLeftX, bodyBottomY);
  doc.line(roadRightX, bodyTopY, roadRightX, bodyBottomY);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([2.2, 1.8], 0);
  }
  doc.setDrawColor(148, 163, 184);
  doc.line(roadCenterX, bodyTopY + 0.5, roadCenterX, bodyBottomY - 0.5);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([], 0);
  }

  // Cabeçalhos das 3 zonas em 2 linhas, centralizados na respectiva zona (sem colisão)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5.7);
  doc.setTextColor(2, 132, 199);
  doc.text('A FAVOR DO POSTE', x + (poleX - x) / 2, y + 4.3, { align: 'center' });
  doc.text('(PONTALETE 4m)', x + (poleX - x) / 2, y + 8.0, { align: 'center' });

  doc.setTextColor(71, 85, 105);
  doc.setFontSize(5.4);
  doc.text('EIXO DA', roadCenterX, y + 4.3, { align: 'center' });
  doc.text('VIA / RUA', roadCenterX, y + 8.0, { align: 'center' });

  doc.setFontSize(5.7);
  doc.setTextColor(180, 83, 9);
  const rightZoneCenterX = roadRightX + (x + w - roadRightX) / 2;
  doc.text('CONTRA O POSTE / TRAVESSIA', rightZoneCenterX, y + 4.3, {
    align: 'center',
  });
  doc.text('(PONTALETE 7m)', rightZoneCenterX, y + 8.0, { align: 'center' });

  // Poste central
  doc.setFillColor(37, 99, 235);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.circle(poleX, poleY, 3.0, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(15, 23, 42);
  doc.text(entry.point.code, poleX, poleY - 4.6, { align: 'center' });

  if (entry.hasCaixaRamal) {
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.28);
    doc.roundedRect(poleX - 10, poleY + 4.3, 20, 4.2, 0.7, 0.7, 'FD');
    doc.setFontSize(5.0);
    doc.setTextColor(180, 83, 9);
    doc.text(
      `CX. RAMAL (${entry.caixaRamalQtd ?? 1})`,
      poleX,
      poleY + 7.1,
      { align: 'center' },
    );
  }

  const drawSideBranches = (
    items: PoleServiceDropItem[],
    dir: 'LEFT' | 'RIGHT',
  ) => {
    if (items.length === 0) return;
    const isLeft = dir === 'LEFT';
    const rgb: [number, number, number] = isLeft
      ? [2, 132, 199]
      : [217, 119, 6];
    const targetX = isLeft ? x + 8.5 : x + w - 8.5;
    const kneeX = isLeft ? poleX - 8.5 : roadRightX + 2.5;
    const pillZoneLeft = isLeft ? x + 11.5 : kneeX + 1.5;
    const pillZoneRight = isLeft ? kneeX - 1.5 : x + w - 11.5;
    const maxPillW = Math.max(36, pillZoneRight - pillZoneLeft - 2);
    const pillCenterX = (pillZoneLeft + pillZoneRight) / 2;

    const topPad = bodyTopY + 3.5;
    const usableH = Math.max(12, bodyH - 7);
    const stepY = usableH / items.length;
    const fontSizePt = items.length > 6 ? 4.8 : 5.2;

    items.forEach((it, idx) => {
      const targetY =
        items.length === 1 ? poleY : topPad + stepY * idx + stepY * 0.5;
      doc.setDrawColor(...rgb);
      doc.setLineWidth(0.4);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([1.8, 1.1], 0);
      }
      // Segmento ortogonal com joelho evitando empilhamento perto do poste
      doc.line(poleX + (isLeft ? -3.2 : 3.2), poleY, kneeX, targetY);
      doc.line(kneeX, targetY, targetX, targetY);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }

      // Ponta de seta + marcador padrão consumidor
      doc.setFillColor(...rgb);
      if (isLeft) {
        doc.triangle(
          targetX,
          targetY,
          targetX + 2.2,
          targetY - 1.1,
          targetX + 2.2,
          targetY + 1.1,
          'F',
        );
        doc.rect(targetX - 3.3, targetY - 1.4, 2.8, 2.8, 'F');
      } else {
        doc.triangle(
          targetX,
          targetY,
          targetX - 2.2,
          targetY - 1.1,
          targetX - 2.2,
          targetY + 1.1,
          'F',
        );
        doc.rect(targetX + 0.5, targetY - 1.4, 2.8, 2.8, 'F');
      }

      const distStr =
        typeof it.distanciaMeters === 'number' &&
        Number.isFinite(it.distanciaMeters)
          ? `${it.distanciaMeters.toFixed(1).replace('.', ',')}m`
          : 'N/I';
      const pontH = resolveEffectivePontaleteM(it.lado, it.pontaleteM);
      const subsTag =
        it.condicaoDeslocamento === 'REQUER_SUBSTITUICAO' ? ' [SUBS.]' : '';
      const lbl = `${formatSingleRamalItemTag(it)} • Pont.${pontH}m (${distStr})${subsTag}`;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontSizePt);
      const maxPillLines = stepY < 7.5 ? 1 : 2;
      const wrapped = doc
        .splitTextToSize(lbl, maxPillW - 3.2)
        .slice(0, maxPillLines) as string[];
      const maxLineW = Math.max(
        ...wrapped.map((ln) => doc.getTextWidth(ln)),
      );
      const pillW = Math.min(maxPillW, Math.max(24, maxLineW + 3.4));
      const linePitch = fontSizePt * 0.44;
      const pillH = Math.max(3.8, wrapped.length * linePitch + 1.8);
      const pillTopY = targetY - pillH / 2;

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...rgb);
      doc.setLineWidth(0.24);
      doc.roundedRect(
        pillCenterX - pillW / 2,
        pillTopY,
        pillW,
        pillH,
        0.6,
        0.6,
        'FD',
      );
      doc.setTextColor(...rgb);
      wrapped.forEach((ln, lineIdx) => {
        const textY = pillTopY + 1.2 + fontSizePt * 0.32 + lineIdx * linePitch;
        doc.text(ln, pillCenterX, textY, { align: 'center' });
      });
    });
  };

  drawSideBranches(entry.leftItems, 'LEFT');
  drawSideBranches(entry.rightItems, 'RIGHT');

  // Legenda inferior do esquema (faixa dedicada sem colisão)
  doc.setFillColor(248, 250, 252);
  doc.rect(x + 0.5, bodyBottomY, w - 1, footerBandH - 0.5, 'F');
  doc.setDrawColor(226, 232, 240);
  doc.line(x + 0.5, bodyBottomY, x + w - 0.5, bodyBottomY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.5);
  doc.setTextColor(71, 85, 105);
  const legendTxt = `A Favor (Pont. 4m): ${entry.leftItems.length} ramal(is)   |   Contra/Travessia (Pont. 7m): ${entry.rightItems.length} ramal(is)   |   Caixa de Ramal: ${entry.hasCaixaRamal ? `Sim (${entry.caixaRamalQtd ?? 1} saídas)` : 'Não'}`;
  const legendLines = doc
    .splitTextToSize(legendTxt, w - 6)
    .slice(0, 2) as string[];
  legendLines.forEach((ln, idx) => {
    doc.text(ln, x + w / 2, bodyBottomY + 3.2 + idx * 2.8, {
      align: 'center',
    });
  });
}

/**
 * Gera o Relatório Técnico e Croquis de Ramais (`09_Relatorio_e_Croquis_Ramais.pdf`)
 * seguindo o padrão executivo do Relatório de Afastamento Predial, com proteção total
 * contra sobreposição de textos em diagramas, cabeçalhos e tabelas.
 */
export function generateRamaisReportPdfBlob(bundle: ExportBundle): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const entries = collectPoleRamaisEntries(bundle);

  let page = 1;
  let lastHeaderPage = 1;
  let pageHeaderTopY = addRamaisHeaderAndFooter(
    doc,
    bundle,
    'Relatório Técnico e Croquis de Ramais de Ligação (ND-5.1 / ND-5.2)',
    page,
  );
  let y = pageHeaderTopY;

  const totalLeft = entries.reduce((acc, e) => acc + e.leftItems.length, 0);
  const totalRight = entries.reduce((acc, e) => acc + e.rightItems.length, 0);
  const totalRamais = totalLeft + totalRight;
  const totalCaixas = entries.filter((e) => e.hasCaixaRamal).length;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('1. QUADRO RESUMO DE RAMAIS E CAIXAS DE RAMAL', 10, y);
  y += 3.5;

  const docAny = doc as unknown as { lastAutoTable?: { finalY?: number } };

  autoTable(doc, {
    startY: y,
    margin: { left: 10, right: 10, top: Math.max(27, pageHeaderTopY), bottom: 16 },
    rowPageBreak: 'avoid',
    head: [
      [
        'Postes c/ Ramal',
        'A Favor (Pontalete 4m)',
        'Contra / Travessia (7m)',
        'Total Ramais / Cx. Ramal',
      ],
    ],
    body: [
      [
        `${entries.length}`,
        `${totalLeft}`,
        `${totalRight}`,
        `${totalRamais} ramais • ${totalCaixas} cx.`,
      ],
    ],
    theme: 'grid',
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [250, 204, 21],
      fontSize: 7.4,
      halign: 'center',
      overflow: 'linebreak',
    },
    styles: {
      fontSize: 8.2,
      fontStyle: 'bold',
      cellPadding: 2.2,
      halign: 'center',
      overflow: 'linebreak',
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 47.5 },
      1: { cellWidth: 47.5, textColor: [2, 132, 199] },
      2: { cellWidth: 47.5, textColor: [180, 83, 9] },
      3: { cellWidth: 47.5 },
    },
  });

  y = (docAny.lastAutoTable?.finalY ?? y + 14) + 6;

  if (entries.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Nenhum ramal de ligação ou caixa de ramal cadastrado neste serviço.',
      12,
      y,
    );
    return doc.output('blob');
  }

  entries.forEach((entry, idx) => {
    const structStr = formatCombinedPoleStructures(entry.point) || '-';
    const titleSuffix = entry.poleSpec ? ` • ${entry.poleSpec}` : '';
    const cardLine1 = `${entry.point.code}${titleSuffix} (${entry.point.status})  |  Estrutura: ${structStr}`;
    const caixaTxt = entry.hasCaixaRamal
      ? `Sim (${entry.caixaRamalQtd ?? 1} saídas${entry.caixaRamalObs ? ` - ${entry.caixaRamalObs}` : ''})`
      : 'Não';
    const cardLine2 = `UTM E:${entry.point.easting.toFixed(2)}  N:${entry.point.northing.toFixed(2)}  |  Cx. Ramal: ${caixaTxt}`;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    const wrappedL1 = doc.splitTextToSize(cardLine1, 184).slice(0, 2) as string[];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    const wrappedL2 = doc.splitTextToSize(cardLine2, 184).slice(0, 2) as string[];

    const cardH = Math.max(
      10,
      3.0 + wrappedL1.length * 3.8 + wrappedL2.length * 3.3 + 1.8,
    );
    const maxBranchesOnSide = Math.max(
      1,
      entry.leftItems.length,
      entry.rightItems.length,
    );
    const diagH = Math.min(132, Math.max(54, 24 + maxBranchesOnSide * 13));

    if (idx > 0 || y + cardH + diagH + 34 > 278) {
      doc.addPage();
      page += 1;
      lastHeaderPage = page;
      pageHeaderTopY = addRamaisHeaderAndFooter(
        doc,
        bundle,
        `Croqui & Planilha de Ramais — ${entry.point.code}`,
        page,
      );
      y = pageHeaderTopY;
    }

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.32);
    doc.rect(10, y, 190, cardH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    wrappedL1.forEach((ln, lIdx) => {
      doc.text(ln, 13, y + 4.3 + lIdx * 3.8);
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(71, 85, 105);
    const l2StartY = y + 4.3 + wrappedL1.length * 3.8 + 0.4;
    wrappedL2.forEach((ln, lIdx) => {
      doc.text(ln, 13, l2StartY + lIdx * 3.3);
    });
    y += cardH + 2.5;

    drawRamaisSchematicDiagramPdf(doc, 10, y, 190, diagH, entry);
    y += diagH + 3.5;

    autoTable(doc, {
      startY: y,
      margin: { left: 10, right: 10, top: Math.max(27, pageHeaderTopY), bottom: 16 },
      rowPageBreak: 'avoid',
      head: [
        [
          'ID Poste',
          'Lado / Pontalete',
          'Tipo / Padrão',
          'Cabo',
          'Medidores / Cx.',
          'Dist. (m)',
          'Condição / Observação',
        ],
      ],
      body: entry.rows.map((r) => [
        r.poleCode,
        r.sideLabel,
        r.patternLabel,
        r.cableLabel,
        r.metersLabel,
        r.distanceLabel,
        r.conditionAndNotes,
      ]),
      theme: 'grid',
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [250, 204, 21],
        fontSize: 6.8,
        cellPadding: 1.5,
        overflow: 'linebreak',
        valign: 'middle',
      },
      styles: {
        fontSize: 6.5,
        cellPadding: 1.5,
        overflow: 'linebreak',
        valign: 'middle',
      },
      columnStyles: {
        0: { cellWidth: 16, halign: 'center' },
        1: { cellWidth: 30 },
        2: { cellWidth: 27 },
        3: { cellWidth: 24 },
        4: { cellWidth: 22 },
        5: { cellWidth: 15, halign: 'right' },
        6: { cellWidth: 56 },
      },
      didDrawPage: (data) => {
        if (data.pageNumber > lastHeaderPage) {
          page += 1;
          lastHeaderPage = data.pageNumber;
          pageHeaderTopY = addRamaisHeaderAndFooter(
            doc,
            bundle,
            `Planilha de Ramais (cont.) — ${entry.point.code}`,
            page,
          );
        }
      },
    });

    y = (docAny.lastAutoTable?.finalY ?? y + 25) + 8;
  });

  // Carimbo Técnico Final no padrão Havoc/CEMIG
  const surv = bundle.project.surveyor;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.0);
  const stampLine1 = `Resp. Técnico: ${surv?.fullName || bundle.project.responsibleEngineer || '-'}   |   CREA/CFT: ${surv?.registryNumber || bundle.project.crea || '-'}   |   ART/TRT: ${surv?.artTrtNumber || '-'}`;
  const stampLine2 = `Serviço: ${bundle.project.name}   |   OS: ${bundle.project.serviceOrder || '-'}   |   Postes c/ Ramal: ${entries.length}   |   Total de Ramais: ${totalRamais}`;
  const wrappedStamp1 = doc.splitTextToSize(stampLine1, 184).slice(0, 2) as string[];
  const wrappedStamp2 = doc.splitTextToSize(stampLine2, 184).slice(0, 2) as string[];
  const stampH = Math.max(
    21,
    9.5 + wrappedStamp1.length * 4.0 + wrappedStamp2.length * 4.0 + 3.0,
  );

  if (y + stampH > 282) {
    doc.addPage();
    page += 1;
    lastHeaderPage = page;
    y = addRamaisHeaderAndFooter(
      doc,
      bundle,
      'Carimbo Técnico — Relatório de Ramais',
      page,
    );
  }
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.rect(10, y, 190, stampH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text('CARIMBO TÉCNICO — LEVANTAMENTO DE RAMAIS DE LIGAÇÃO CEMIG', 13, y + 5.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.0);
  let stampY = y + 10.2;
  wrappedStamp1.forEach((ln) => {
    doc.text(ln, 13, stampY);
    stampY += 4.0;
  });
  wrappedStamp2.forEach((ln) => {
    doc.text(ln, 13, stampY);
    stampY += 4.0;
  });

  return doc.output('blob');
}
