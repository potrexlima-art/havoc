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
  formatRemoPoleSpec,
} from '../remoCemigFormatting';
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
): void {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  const surv = bundle.project.surveyor;
  const respName =
    surv?.fullName || bundle.project.responsibleEngineer || 'Topógrafo';

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, 20, 'F');
  doc.setTextColor(250, 204, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.text(
    'Havoc — Engenharia & Topografia de Redes | Padrão CEMIG (ND-5.1 / ND-5.2)',
    10,
    7.5,
  );
  doc.setTextColor(248, 250, 252);
  doc.setFontSize(10);
  doc.text(`${bundle.project.name}  |  ${subtitle}`, 10, 13.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Município: ${bundle.project.municipality} | OS: ${bundle.project.serviceOrder || '-'} | Resp.: ${respName} | SIRGAS 2000 UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`,
    10,
    18,
  );

  doc.setDrawColor(203, 213, 225);
  doc.line(10, h - 10, w - 10, h - 10);
  doc.setTextColor(71, 85, 105);
  doc.setFontSize(7);
  doc.text(HAVOC_AUTHORSHIP_FOOTER, 10, h - 5.5);
  doc.text(
    `Página ${pageNumber} • ${new Date().toLocaleDateString('pt-BR')}`,
    w - 10,
    h - 5.5,
    { align: 'right' },
  );
}

function drawRamaisSchematicDiagramPdf(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  entry: PoleRamaisEntry,
): void {
  // Moldura externa do diagrama
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.rect(x, y, w, h, 'FD');

  const poleX = x + w * 0.44;
  const roadLeftX = poleX + 8;
  const roadRightX = x + w - 26;
  const roadCenterX = (roadLeftX + roadRightX) / 2;
  const poleY = y + h * 0.52;

  // Faixa esquerda (Mesmo Lado / Passeio)
  doc.setFillColor(239, 246, 255);
  doc.rect(x + 0.5, y + 6.5, poleX - x - 0.5, h - 13, 'F');

  // Faixa direita (Lado Oposto / Travessia sobre pista)
  doc.setFillColor(255, 251, 235);
  doc.rect(roadRightX, y + 6.5, x + w - roadRightX - 0.5, h - 13, 'F');

  // Leito viário / Pista
  doc.setFillColor(241, 245, 249);
  doc.rect(roadLeftX, y + 6.5, roadRightX - roadLeftX, h - 13, 'F');

  // Bordas do meio-fio e eixo da rua
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.3);
  doc.line(roadLeftX, y + 6.5, roadLeftX, y + h - 6.5);
  doc.line(roadRightX, y + 6.5, roadRightX, y + h - 6.5);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([2.2, 1.8], 0);
  }
  doc.setDrawColor(148, 163, 184);
  doc.line(roadCenterX, y + 7, roadCenterX, y + h - 7);
  if (typeof doc.setLineDashPattern === 'function') {
    doc.setLineDashPattern([], 0);
  }

  // Cabeçalhos das zonas
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(2, 132, 199);
  doc.text('A FAVOR DO POSTE (PONTALETE 4m)', x + 4, y + 4.8);
  doc.setTextColor(71, 85, 105);
  doc.text('EIXO DA VIA / RUA', roadCenterX, y + 4.8, { align: 'center' });
  doc.setTextColor(180, 83, 9);
  doc.text('CONTRA O POSTE / TRAVESSIA (PONTALETE 7m)', x + w - 4, y + 4.8, {
    align: 'right',
  });

  // Poste central
  doc.setFillColor(37, 99, 235);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.circle(poleX, poleY, 3.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.6);
  doc.setTextColor(15, 23, 42);
  doc.text(entry.point.code, poleX, poleY - 5.2, { align: 'center' });

  if (entry.hasCaixaRamal) {
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(217, 119, 6);
    doc.setLineWidth(0.28);
    doc.roundedRect(poleX - 11, poleY + 4.8, 22, 4.4, 0.7, 0.7, 'FD');
    doc.setFontSize(5.5);
    doc.setTextColor(180, 83, 9);
    doc.text(
      `CX. RAMAL (${entry.caixaRamalQtd ?? 1})`,
      poleX,
      poleY + 7.7,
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
    const targetX = isLeft ? x + 22 : x + w - 22;
    const usableH = h - 22;
    const stepY = usableH / Math.max(1, items.length);

    items.forEach((it, idx) => {
      const targetY =
        items.length === 1
          ? poleY
          : y + 12 + stepY * idx + stepY * 0.5;
      doc.setDrawColor(...rgb);
      doc.setLineWidth(0.42);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([1.8, 1.1], 0);
      }
      doc.line(poleX + (isLeft ? -3.4 : 3.4), poleY, targetX, targetY);
      if (typeof doc.setLineDashPattern === 'function') {
        doc.setLineDashPattern([], 0);
      }

      // Ponta de seta + marcador padrão consumidor
      doc.setFillColor(...rgb);
      if (isLeft) {
        doc.triangle(
          targetX,
          targetY,
          targetX + 2.4,
          targetY - 1.2,
          targetX + 2.4,
          targetY + 1.2,
          'F',
        );
        doc.rect(targetX - 3.6, targetY - 1.5, 3.0, 3.0, 'F');
      } else {
        doc.triangle(
          targetX,
          targetY,
          targetX - 2.4,
          targetY - 1.2,
          targetX - 2.4,
          targetY + 1.2,
          'F',
        );
        doc.rect(targetX + 0.6, targetY - 1.5, 3.0, 3.0, 'F');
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
      const midX = (poleX + targetX) / 2;
      const midY = (poleY + targetY) / 2 - 1.4;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.4);
      const pillW = Math.min(54, doc.getTextWidth(lbl) + 3.0);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...rgb);
      doc.setLineWidth(0.24);
      doc.roundedRect(midX - pillW / 2, midY - 2.7, pillW, 3.8, 0.5, 0.5, 'FD');
      doc.setTextColor(...rgb);
      doc.text(lbl, midX, midY, { align: 'center' });
    });
  };

  drawSideBranches(entry.leftItems, 'LEFT');
  drawSideBranches(entry.rightItems, 'RIGHT');

  // Legenda inferior do esquema
  doc.setFillColor(248, 250, 252);
  doc.rect(x + 0.5, y + h - 5.8, w - 1, 5.3, 'F');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.7);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `A Favor (Pont. 4m): ${entry.leftItems.length} ramal(is)   |   Contra/Travessia (Pont. 7m): ${entry.rightItems.length} ramal(is)   |   Caixa de Ramal: ${entry.hasCaixaRamal ? `Sim (${entry.caixaRamalQtd ?? 1} saídas)` : 'Não'}`,
    x + w / 2,
    y + h - 2.2,
    { align: 'center' },
  );
}

/**
 * Gera o Relatório Técnico e Croquis de Ramais (`09_Relatorio_e_Croquis_Ramais.pdf`)
 * seguindo o padrão executivo do Relatório de Afastamento Predial.
 */
export function generateRamaisReportPdfBlob(bundle: ExportBundle): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const entries = collectPoleRamaisEntries(bundle);

  let page = 1;
  addRamaisHeaderAndFooter(
    doc,
    bundle,
    'Relatório Técnico e Croquis de Ramais de Ligação (ND-5.1 / ND-5.2)',
    page,
  );

  const totalLeft = entries.reduce((acc, e) => acc + e.leftItems.length, 0);
  const totalRight = entries.reduce((acc, e) => acc + e.rightItems.length, 0);
  const totalRamais = totalLeft + totalRight;
  const totalCaixas = entries.filter((e) => e.hasCaixaRamal).length;

  let y = 27;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('1. QUADRO RESUMO DE RAMAIS E CAIXAS DE RAMAL', 10, y);
  y += 5.5;

  doc.setFillColor(241, 245, 249);
  doc.rect(10, y, 190, 12, 'F');
  doc.setFontSize(8.0);
  doc.text(`Postes c/ Ramal: ${entries.length}`, 13, y + 7.5);
  doc.setTextColor(2, 132, 199);
  doc.text(`A Favor (4m): ${totalLeft}`, 54, y + 7.5);
  doc.setTextColor(180, 83, 9);
  doc.text(`Contra/Travessia (7m): ${totalRight}`, 95, y + 7.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Total: ${totalRamais} • Cx. Ramal: ${totalCaixas}`, 148, y + 7.5);
  y += 17;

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

  const docAny = doc as unknown as { lastAutoTable?: { finalY?: number } };

  entries.forEach((entry, idx) => {
    if (idx > 0 || y + 118 > 276) {
      doc.addPage();
      page += 1;
      addRamaisHeaderAndFooter(
        doc,
        bundle,
        `Croqui & Planilha de Ramais — ${entry.point.code}`,
        page,
      );
      y = 27;
    }

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.32);
    doc.rect(10, y, 190, 9.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    const titleSuffix = entry.poleSpec ? ` • ${entry.poleSpec}` : '';
    doc.text(
      `${entry.point.code}${titleSuffix} (${entry.point.status})  |  Estrutura: ${entry.point.structureMt ?? '-'} ${entry.point.structureBt ?? ''}`.trim(),
      13,
      y + 4.3,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `UTM E:${entry.point.easting.toFixed(2)}  N:${entry.point.northing.toFixed(2)}  |  Cx. Ramal: ${entry.hasCaixaRamal ? `Sim (${entry.caixaRamalQtd ?? 1} saídas${entry.caixaRamalObs ? ` - ${entry.caixaRamalObs.slice(0, 28)}` : ''})` : 'Não'}`,
      13,
      y + 8.1,
    );
    y += 11.5;

    const diagH = Math.min(72, Math.max(54, 42 + Math.max(entry.leftItems.length, entry.rightItems.length) * 9));
    drawRamaisSchematicDiagramPdf(doc, 10, y, 190, diagH, entry);
    y += diagH + 3.5;

    autoTable(doc, {
      startY: y,
      margin: { left: 10, right: 10, bottom: 16 },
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
      headStyles: { fillColor: [15, 23, 42], textColor: [250, 204, 21], fontSize: 6.9 },
      styles: { fontSize: 6.7, cellPadding: 1.5 },
    });

    y = (docAny.lastAutoTable?.finalY ?? y + 25) + 8;
  });

  // Carimbo Técnico Final no padrão Havoc/CEMIG
  if (y + 24 > 282) {
    doc.addPage();
    page += 1;
    addRamaisHeaderAndFooter(
      doc,
      bundle,
      'Carimbo Técnico — Relatório de Ramais',
      page,
    );
    y = 28;
  }
  const surv = bundle.project.surveyor;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.rect(10, y, 190, 21, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 23, 42);
  doc.text('CARIMBO TÉCNICO — LEVANTAMENTO DE RAMAIS DE LIGAÇÃO CEMIG', 13, y + 5.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.0);
  doc.text(
    `Resp. Técnico: ${surv?.fullName || bundle.project.responsibleEngineer || '-'}   |   CREA/CFT: ${surv?.registryNumber || bundle.project.crea || '-'}   |   ART/TRT: ${surv?.artTrtNumber || '-'}`,
    13,
    y + 11.2,
  );
  doc.text(
    `Serviço: ${bundle.project.name}   |   OS: ${bundle.project.serviceOrder || '-'}   |   Postes c/ Ramal: ${entries.length}   |   Total de Ramais: ${totalRamais}`,
    13,
    y + 16.5,
  );

  return doc.output('blob');
}
