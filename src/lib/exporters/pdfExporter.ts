import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getFencePhotos, getPruningPhotos } from '../photoAttachments';
import {
  buildRoadClearanceRows,
  formatRemoPoleSpec,
} from '../remoCemigFormatting';
import { resolveSpanCables } from '../spanCables';
import { formatWeatherReportSummary } from '../weather';
import { buildMaterialSummary, type ExportBundle } from './types';

function getLastTableY(doc: jsPDF, fallbackY: number): number {
  const docAny = doc as unknown as { lastAutoTable?: { finalY?: number } };
  return docAny.lastAutoTable?.finalY ?? fallbackY;
}

function drawFullExtentOverviewPdf(
  doc: jsPDF,
  bundle: ExportBundle,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  const allE: number[] = [];
  const allN: number[] = [];
  for (const p of bundle.points) {
    allE.push(p.easting);
    allN.push(p.northing);
  }
  for (const pd of bundle.prunings ?? []) {
    allE.push(pd.easting);
    allN.push(pd.northing);
  }

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.35);
  doc.rect(x, y, w, h, 'FD');

  if (allE.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Sem pontos georreferenciados para croqui geral.', x + w / 2, y + h / 2, {
      align: 'center',
    });
    return;
  }

  const rawMinE = Math.min(...allE);
  const rawMaxE = Math.max(...allE);
  const rawMinN = Math.min(...allN);
  const rawMaxN = Math.max(...allN);
  const spanE = Math.max(20, rawMaxE - rawMinE);
  const spanN = Math.max(20, rawMaxN - rawMinN);
  // FitBounds com 15% de margem de respiro
  const padE = spanE * 0.15;
  const padN = spanN * 0.15;
  const minE = rawMinE - padE;
  const maxE = rawMaxE + padE;
  const minN = rawMinN - padN;
  const maxN = rawMaxN + padN;

  const effW = maxE - minE;
  const effN = maxN - minN;
  const scale = Math.min((w - 8) / effW, (h - 10) / effN);
  const offX = x + (w - effW * scale) / 2;
  const offY = y + 4 + (h - 8 - effN * scale) / 2;

  const toPt = (e: number, n: number) => ({
    px: offX + (e - minE) * scale,
    py: offY + (maxN - n) * scale,
  });

  const statusColor = (status: string): [number, number, number] => {
    if (status === 'IMPLANTAR') return [239, 68, 68];
    if (status === 'RETIRAR') return [22, 163, 74];
    if (status === 'DESLOCAR') return [245, 158, 11];
    return [37, 99, 235];
  };

  for (const sp of bundle.spans) {
    const a = ptMap.get(sp.fromPointId);
    const b = ptMap.get(sp.toPointId);
    if (!a || !b) continue;
    const pa = toPt(a.easting, a.northing);
    const pb = toPt(b.easting, b.northing);
    const col = statusColor(sp.status);
    doc.setDrawColor(...col);
    doc.setLineWidth(sp.networkType === 'MT' ? 0.55 : 0.35);
    doc.line(pa.px, pa.py, pb.px, pb.py);
  }

  for (const pd of bundle.prunings ?? []) {
    const c = toPt(pd.easting, pd.northing);
    doc.setFillColor(34, 197, 94);
    doc.circle(c.px, c.py, 1.1, 'F');
  }

  for (const pt of bundle.points) {
    const c = toPt(pt.easting, pt.northing);
    const col = statusColor(pt.status);
    doc.setDrawColor(...col);
    doc.setFillColor(...col);
    doc.circle(c.px, c.py, 1.35, pt.status === 'IMPLANTAR' ? 'FD' : 'D');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor(15, 23, 42);
    doc.text(pt.code, c.px + 1.8, c.py - 1.0);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Enquadramento Total (fitBounds +15%): ${bundle.points.length} poste(s) • ${bundle.spans.length} vão(s) • SIRGAS 2000 UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`,
    x + 3,
    y + h - 2,
  );
}

export function generatePdfBlob(
  bundle: ExportBundle,
  croquiDataUrl?: string,
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pointMap = new Map(bundle.points.map((p) => [p.id, p]));

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFontSize(13.5);
  doc.setFont('helvetica', 'bold');
  doc.text('CROQUI GEORREFERENCIADO — PADRÃO TÉCNICO CEMIG', 14, 10);
  doc.setFontSize(8);
  doc.text(
    '(ND-2.1 / ND-2.2 / ND-2.7 / ND-2.9 / ND-3.1 / ND-3.2 / ND-5.1 / ND-5.2)',
    14,
    14.5,
  );

  doc.setTextColor(226, 232, 240);
  doc.setFontSize(8.8);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Projeto: ${bundle.project.name} | ${formatWeatherReportSummary(bundle.project, bundle.weather)}`.slice(0, 110),
    14,
    19,
  );
  doc.text(
    `Concessionária: ${bundle.project.concessionaire} | Datum: ${bundle.project.datum} UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere} | Emissão: ${new Date().toLocaleDateString('pt-BR')}`,
    14,
    24,
  );

  let y = 34;

  // Responsible Surveyor Header Block (Topógrafo Responsável)
  const surv = bundle.project.surveyor;
  const respName = surv?.fullName || bundle.project.responsibleEngineer || '';
  const respCre = surv?.registryNumber || bundle.project.crea || '';
  if (respName || respCre || surv?.equipment || surv?.signatureDataUrl) {
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(14, y - 2, 182, 20, 2, 2, 'FD');
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.2);
    doc.setFont('helvetica', 'bold');
    doc.text(
      `Responsável Técnico: ${respName || '-'} (${surv?.title || 'Topógrafo'})`,
      17,
      y + 3,
    );
    doc.setFont('helvetica', 'normal');
    doc.text(
      `CREA/CFT: ${respCre || '-'}  |  ART/TRT: ${surv?.artTrtNumber || '-'}  |  OS: ${bundle.project.serviceOrder || '-'}`,
      17,
      y + 8.5,
    );
    doc.text(
      `Empresa: ${surv?.company || '-'}  |  Equipe: ${surv?.fieldTeam || '-'}  |  Equip.: ${surv?.equipment || '-'}`,
      17,
      y + 14,
    );
    if (surv?.signatureDataUrl && surv.signatureDataUrl.startsWith('data:image/')) {
      try {
        doc.addImage(surv.signatureDataUrl, 'PNG', 158, y, 34, 15);
      } catch {
        // ignore invalid signature
      }
    }
    y += 23;
  }

  // Executive KPIs
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Resumo Executivo do Levantamento', 14, y);
  y += 3;

  const impCount = bundle.points.filter((p) => p.status === 'IMPLANTAR').length;
  const exCount = bundle.points.filter((p) => p.status === 'EXISTENTE').length;
  const retCount = bundle.points.filter((p) => p.status === 'RETIRAR').length;

  autoTable(doc, {
    startY: y,
    head: [['Indicador', 'Quantidade', 'Detalhe Normativo CEMIG']],
    body: [
      ['Pontos / Postes Levantados', String(bundle.points.length), `Vermelho (Implantar): ${impCount} | Azul (Existente): ${exCount} | Verde (Retirar): ${retCount}`],
      ['Vãos de Rede Projetados/Cadastrados', String(bundle.spans.length), `Extensão total: ${bundle.spans.reduce((acc, s) => acc + s.lengthM, 0).toFixed(1)} m`],
      ['Interferências Arbóreas (Podas)', String(bundle.prunings.length), `Leve/Pesada/Supressão geolocalizadas`],
      ['Ramais de Clientes (ND 5.1/5.2)', String(bundle.serviceDrops.length), `Total de ligações levantadas: ${bundle.serviceDrops.reduce((a, r) => a + r.quantity, 0)}`],
      ['Registros Fotográficos Carimbados', String(bundle.photos.length), 'Padrão técnico Conota (UTM + Z + Azimute)'],
    ],
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], fontSize: 8.5 },
    styles: { fontSize: 8 },
  });

  y = getLastTableY(doc, y + 35) + 8;

  // Croqui geral da rede (captura se disponível ou enquadramento total fitBounds vetorial)
  if (y > 168) {
    doc.addPage();
    y = 16;
  }
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('2. Croqui Esquemático da Rede (Cores CEMIG — Enquadramento Total)', 14, y);
  y += 4;
  if (croquiDataUrl && croquiDataUrl.startsWith('data:image/')) {
    try {
      doc.addImage(croquiDataUrl, 'PNG', 14, y, 182, 95);
      y += 102;
    } catch {
      drawFullExtentOverviewPdf(doc, bundle, 14, y, 182, 95);
      y += 102;
    }
  } else {
    drawFullExtentOverviewPdf(doc, bundle, 14, y, 182, 95);
    y += 102;
  }

  // Coordinates Table
  if (y > 220) {
    doc.addPage();
    y = 16;
  }
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('3. Tabela de Coordenadas (SIRGAS 2000) e Estruturas', 14, y);

  autoTable(doc, {
    startY: y + 3,
    head: [
      [
        'ID',
        'Situação',
        'Poste',
        'MT / BT',
        'IP / Trafo',
        'Este (E)',
        'Norte (N)',
        'Cota Z',
        'Observações / Deslocamento',
      ],
    ],
    body: bundle.points.map((pt) => {
      const obsParts: string[] = [];
      if (pt.status === 'DESLOCAR') {
        obsParts.push(
          `DESLOCAR${pt.displacementTargetCode ? ` -> ${pt.displacementTargetCode}` : ''}${pt.displacementDistanceM ? ` (${pt.displacementDistanceM.toFixed(1)}m)` : ''}${pt.displacementReason ? ` — ${pt.displacementReason}` : ''}`,
        );
      }
      if (pt.serviceDrop) {
        const ladoLbl =
          pt.serviceDrop.ladoRamal === 'LADO_OPOSTO_TRAVESSIA'
            ? 'Travessia'
            : 'Mesmo lado';
        const condLbl =
          pt.serviceDrop.condicaoDeslocamento === 'REQUER_SUBSTITUICAO'
            ? 'Substituir ramal'
            : 'Alcançável';
        obsParts.push(
          `Ramal: ${ladoLbl}${pt.serviceDrop.distanciaMeters ? ` ${pt.serviceDrop.distanciaMeters}m` : ''} (${condLbl})`,
        );
      }
      if (pt.notes?.trim()) {
        obsParts.push(pt.notes.trim());
      }
      return [
        pt.code,
        pt.status,
        `${pt.poleType === 'DUPLO_T' ? 'DT' : 'CIRC'} ${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'}`,
        `${pt.structureMt ?? '-'} / ${pt.structureBt ?? '-'}`,
        `${pt.luminaireType ?? '-'}${pt.transformerKva ? ` | ${pt.transformerKva}kVA` : ''}`,
        pt.easting.toFixed(2),
        pt.northing.toFixed(2),
        `${pt.elevation.toFixed(2)}m`,
        obsParts.join(' | ') || '-',
      ];
    }),
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], fontSize: 7.0 },
    styles: { fontSize: 6.8, cellPadding: 1.4 },
  });

  y = getLastTableY(doc, y + 30) + 8;

  // 3.0.1 Structural Integrity, Pathologies & Curb Alignment Memorial
  const inspectedPoints = bundle.points.filter(
    (pt) =>
      (pt.physicalCondition && pt.physicalCondition !== 'BOM_ESTADO') ||
      pt.crossarmCondition === 'DETERIORADA' ||
      pt.curbAlignment === 'FORA_ALINHAMENTO' ||
      (pt.pathologies && pt.pathologies.length > 0) ||
      (pt.specialEquipment && pt.specialEquipment.length > 0) ||
      pt.hasBtSectioning ||
      pt.heightLoadLegible === false,
  );
  if (inspectedPoints.length > 0) {
    if (y > 225) {
      doc.addPage();
      y = 16;
    }
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(
      '3.0. Memorial de Integridade Estrutural, Patologias e Alinhamento Viário',
      14,
      y,
    );
    autoTable(doc, {
      startY: y + 3,
      head: [
        [
          'Poste',
          'Porte / Config',
          'Condição Física',
          'Cruzeta',
          'Alinhamento Meio-Fio',
          'Equip. Especiais / Secc. BT',
        ],
      ],
      body: inspectedPoints.map((pt) => [
        pt.code,
        `${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'} (${pt.heightLoadLegible === false ? 'Ilegível' : 'Legível'})${pt.structureConfig ? ` • ${pt.structureConfig}` : ''}`,
        `${pt.physicalCondition ?? 'BOM_ESTADO'}${pt.pathologies?.length ? ` [${pt.pathologies.join(', ')}]` : ''}`,
        pt.crossarmCondition ?? 'BOA',
        pt.curbAlignment === 'FORA_ALINHAMENTO'
          ? `FORA (${pt.curbOffsetM ? `${pt.curbOffsetM}m` : 'corrigir'}${pt.curbCorrectionDirection ? ` — ${pt.curbCorrectionDirection}` : ''})`
          : 'Alinhado',
        [
          pt.transformerKva
            ? `Trafo ${pt.transformerKva}kVA (${pt.transformerCategory ?? 'NORMAL'})`
            : '',
          ...(pt.specialEquipment ?? []),
          pt.hasSurgeArresterBt ? 'PR-BT' : '',
          pt.hasBtSectioning ? 'Secc. BT' : '',
        ]
          .filter(Boolean)
          .join(', ') || '-',
      ]),
      theme: 'grid',
      headStyles: { fillColor: [185, 28, 28], fontSize: 7.4 },
      styles: { fontSize: 7.1, cellPadding: 1.5 },
    });
    y = getLastTableY(doc, y + 25) + 8;
  }

  // Spans & MT/BT Cables Table
  if (bundle.spans.length > 0) {
    if (y > 230) {
      doc.addPage();
      y = 16;
    }
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('3.1. Vãos de Rede e Condutores BT / MT', 14, y);
    autoTable(doc, {
      startY: y + 3,
      head: [['Trecho', 'Situação', 'Cat.', 'Ext. (m)', 'Cabo MT', 'Cabo BT']],
      body: bundle.spans.map((sp) => {
        const { mt, bt } = resolveSpanCables(sp);
        return [
          `${pointMap.get(sp.fromPointId)?.code ?? sp.fromPointId} → ${pointMap.get(sp.toPointId)?.code ?? sp.toPointId}`,
          sp.status,
          sp.networkType,
          sp.lengthM.toFixed(2),
          mt || 'Sem MT',
          bt || 'Sem BT',
        ];
      }),
      theme: 'grid',
      headStyles: { fillColor: [30, 41, 59], fontSize: 7.8 },
      styles: { fontSize: 7.5 },
    });
    y = getLastTableY(doc, y + 25) + 8;
  }

  // 3.2 Dedicated Road Clearance & Curb Characterization Section (Replicating every collected pole)
  if (bundle.points.length > 0) {
    if (y > 195) {
      doc.addPage();
      y = 16;
    }
    const rp = bundle.project.roadProfile;
    const curbLabel =
      rp?.curbCondition === 'SEM_MEIO_FIO'
        ? 'Local SEM meio-fio definido'
        : rp?.curbCondition === 'MISTO'
          ? 'Trecho misto (com/sem meio-fio)'
          : 'Local COM meio-fio definido';
    const telecomLabel = rp?.telecomImplication
      ? `Sim${rp.telecomNotes ? ` (${rp.telecomNotes})` : ' — Uso mútuo / Remanejamento'}`
      : 'Não / Sem compartilhamento crítico';

    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(
      '3.2. Afastamento e Caracterização Viária (Padrão Técnico CEMIG ND-3.1 / ND-3.2)',
      14,
      y,
    );
    y += 3;

    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(14, y, 182, 13, 2, 2, 'FD');
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text(`Enquadramento Viário: ${curbLabel}`, 17, y + 5);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Implicação Telecomunicações: ${telecomLabel}   |   Datum: ${bundle.project.datum} • Fuso UTM ${bundle.project.utmZone}${bundle.project.utmHemisphere}`,
      17,
      y + 10.5,
    );
    y += 16;

    const roadRows = buildRoadClearanceRows(
      bundle.project,
      bundle.points,
      bundle.spans,
    );
    autoTable(doc, {
      startY: y,
      head: [
        [
          'ID / Status',
          'UTM (X / Y)',
          'Porte / Estrut.',
          'Afast. / Alinhamento',
          'Rede e Vão (m)',
          'Equip., IP e Obs.',
        ],
      ],
      body: roadRows.map((r) => [
        r.idAndStatus,
        r.utmCoords,
        r.poleAndStructure,
        r.curbOffsetAndAlignment,
        r.networkAndSpans,
        r.equipmentIpAndNotes,
      ]),
      theme: 'grid',
      headStyles: { fillColor: [180, 83, 9], fontSize: 7.2 },
      styles: { fontSize: 6.7, cellPadding: 1.4 },
    });
    y = getLastTableY(doc, y + 28) + 6;

    // Schematic vector cross-section clearance profile diagram
    if (y > 238) {
      doc.addPage();
      y = 16;
    }
    const refPt = bundle.points[0];
    const refOffset = refPt.roadAxisOffsetM ?? refPt.curbOffsetM ?? 0.45;
    doc.setDrawColor(100, 116, 139);
    doc.setFillColor(248, 250, 252);
    doc.rect(14, y, 182, 38, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `Diagrama Esquemático de Perfil / Seção Viária — Ref.: ${refPt.code} (${formatRemoPoleSpec(refPt)})`,
      17,
      y + 5,
    );
    // Roadway, Curb, Sidewalk, Pole
    doc.setFillColor(203, 213, 225);
    doc.rect(20, y + 28, 75, 4, 'F'); // Pista
    doc.setFillColor(226, 232, 240);
    doc.rect(95, y + 26, 95, 6, 'F'); // Passeio
    doc.setDrawColor(37, 99, 235);
    doc.setLineWidth(1.2);
    doc.line(112, y + 8, 112, y + 26); // Poste
    doc.line(106, y + 10, 118, y + 10); // Cruzeta
    doc.setLineWidth(0.3);
    doc.setDrawColor(239, 68, 68);
    doc.line(95, y + 22, 112, y + 22); // Cota afastamento meio-fio
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.text('LEITO CARROÇÁVEL', 42, y + 31);
    doc.text('MEIO-FIO', 90, y + 24);
    doc.text('PASSEIO', 142, y + 31);
    doc.text(`Afast.: ${refOffset.toFixed(2)}m`, 96, y + 20.5);
    y += 44;
  }

  // Materials Summary
  const materials = buildMaterialSummary(bundle);
  if (materials.length > 0) {
    if (y > 230) {
      doc.addPage();
      y = 16;
    }
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('4. Resumo Quantitativo de Materiais e Estruturas', 14, y);
    autoTable(doc, {
      startY: y + 3,
      head: [['Categoria', 'Item / Especificação', 'Situação CEMIG', 'Qtd', 'Unid.']],
      body: materials.map((m) => [
        m.category,
        m.item,
        m.status,
        String(m.quantity),
        m.unit,
      ]),
      theme: 'grid',
      headStyles: { fillColor: [30, 41, 59], fontSize: 8 },
      styles: { fontSize: 7.8 },
    });
    y = getLastTableY(doc, y + 30) + 8;
  }

  // Prunings & Service Drops
  if (bundle.prunings.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 16;
    }
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('5. Cadastro de Podas e Interferência Arbórea', 14, y);
    autoTable(doc, {
      startY: y + 3,
      head: [['Cód', 'Espécie', 'Porte / H', 'Poda', 'Dist. MT/BT', 'Observações']],
      body: bundle.prunings.map((pd) => [
        pd.code,
        pd.species,
        `${pd.treeSize}${pd.estimatedHeightM ? ` (${pd.estimatedHeightM}m)` : ''}`,
        pd.pruningType,
        `${pd.distanceMtM}m / ${pd.distanceBtM}m`,
        pd.notes,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [22, 163, 74], fontSize: 8 },
      styles: { fontSize: 7.5 },
    });
    y = getLastTableY(doc, y + 25) + 8;
  }

  if (bundle.serviceDrops.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 16;
    }
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('6. Levantamento de Ramais de Clientes (ND 5.1 / 5.2)', 14, y);
    autoTable(doc, {
      startY: y + 3,
      head: [['Poste', 'Qtd', 'Ligação', 'Bitola', 'Medidor / Inst.', 'Conforme?']],
      body: bundle.serviceDrops.map((sd) => [
        pointMap.get(sd.pointId)?.code ?? sd.pointId,
        String(sd.quantity),
        `${sd.phase} (${sd.patternType})`,
        sd.cableGauge,
        `${sd.meterNumber} / ${sd.installationNumber}`,
        sd.compliant ? 'SIM' : `NÃO: ${sd.nonConformityReason ?? ''}`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [37, 99, 235], fontSize: 8 },
      styles: { fontSize: 7.5 },
    });
  }

  // Photographic Sheets — 2 photos per row grid with captions & georeferenced stamps
  interface PdfPhotoCard {
    src: string;
    title: string;
    caption: string;
    metaLine: string;
  }

  const photoCards: PdfPhotoCard[] = [];

  // Group point photos by pointId to show "PT-001 - Foto 1/3"
  const photosByPoint = new Map<string, typeof bundle.photos>();
  for (const ph of bundle.photos) {
    const arr = photosByPoint.get(ph.pointId) ?? [];
    arr.push(ph);
    photosByPoint.set(ph.pointId, arr);
  }
  for (const [pointId, ptPhotos] of photosByPoint.entries()) {
    const pt = pointMap.get(pointId);
    ptPhotos.forEach((ph, idx) => {
      const src = ph.dataUrl || ph.thumbnailDataUrl;
      if (!src || !src.startsWith('data:image/')) return;
      const code = ph.watermark.pointCode || pt?.code || pointId;
      photoCards.push({
        src,
        title: `${code} - Foto ${idx + 1}/${ptPhotos.length} (${ph.watermark.status})`,
        caption: ph.caption || ph.watermark.caption || ph.watermark.notes || pt?.notes || 'Registro fotográfico de campo',
        metaLine: `UTM E:${ph.watermark.easting.toFixed(1)} N:${ph.watermark.northing.toFixed(1)} Z:${ph.watermark.elevation.toFixed(1)}m | ${new Date(ph.watermark.capturedAt).toLocaleString('pt-BR')}`,
      });
    });
  }

  for (const pd of bundle.prunings) {
    const pdPhotos = getPruningPhotos(pd);
    pdPhotos.forEach((ph, idx) => {
      const src = ph.dataUrl || ph.thumbnailDataUrl || '';
      if (!src.startsWith('data:image/')) return;
      photoCards.push({
        src,
        title: `${pd.code} - Foto ${idx + 1}/${pdPhotos.length} (Poda ${pd.pruningType})`,
        caption: ph.caption || `${pd.species} (${pd.treeSize}) — ${pd.notes || 'Interferência arbórea'}`,
        metaLine: `UTM E:${pd.easting.toFixed(1)} N:${pd.northing.toFixed(1)} Z:${pd.elevation.toFixed(1)}m | MT:${pd.distanceMtM}m BT:${pd.distanceBtM}m`,
      });
    });
  }

  for (const fn of bundle.fences ?? []) {
    const fnPhotos = getFencePhotos(fn);
    const a = pointMap.get(fn.fromPointId);
    const b = pointMap.get(fn.toPointId);
    const label = `${fn.wireCount}${fn.fenceType} (${a?.code ?? ''} ↔ ${b?.code ?? ''})`;
    fnPhotos.forEach((ph, idx) => {
      const src = ph.dataUrl || ph.thumbnailDataUrl || '';
      if (!src.startsWith('data:image/')) return;
      photoCards.push({
        src,
        title: `Cerca ${label} - Foto ${idx + 1}/${fnPhotos.length}`,
        caption: ph.caption || fn.notes || 'Registro de cerca em campo',
        metaLine: `${fn.lengthM.toFixed(1)}m | ${new Date(ph.timestamp).toLocaleString('pt-BR')}`,
      });
    });
  }

  for (const sk of bundle.manualSketches ?? []) {
    const src = sk.dataUrl || sk.thumbnailDataUrl || '';
    if (!src.startsWith('data:image/')) continue;
    const ptCode = sk.linkedPointId ? pointMap.get(sk.linkedPointId)?.code : '';
    photoCards.push({
      src,
      title: `Croqui Manual — ${sk.title}${ptCode ? ` (${ptCode})` : ''}`,
      caption: sk.notes || 'Esboço manual de campo vinculado ao croqui digital',
      metaLine: `UTM E:${sk.anchorEasting.toFixed(1)} N:${sk.anchorNorthing.toFixed(1)} | ${new Date(sk.createdAt).toLocaleString('pt-BR')}`,
    });
  }

  if (photoCards.length > 0) {
    doc.addPage();
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(
      `7. Relatório Fotográfico Georreferenciado (${photoCards.length} fotos)`,
      14,
      16,
    );

    const colW = 88;
    const imgH = 56;
    const cardH = 76;
    const gapX = 6;
    const startX = 14;
    let fy = 22;

    photoCards.forEach((card, idx) => {
      const col = idx % 2;
      if (col === 0 && fy + cardH > 282) {
        doc.addPage();
        fy = 16;
      }
      const x = startX + col * (colW + gapX);

      // Card border
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(x, fy, colW, cardH, 2, 2, 'FD');

      try {
        doc.addImage(card.src, 'JPEG', x + 2, fy + 2, colW - 4, imgH);
      } catch {
        // ignore invalid image
      }

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.text(card.title.slice(0, 48), x + 2.5, fy + imgH + 6);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      const capLines = doc.splitTextToSize(card.caption, colW - 5).slice(0, 2);
      doc.text(capLines, x + 2.5, fy + imgH + 10);

      doc.setTextColor(100, 116, 139);
      doc.setFontSize(6.3);
      doc.text(card.metaLine.slice(0, 56), x + 2.5, fy + cardH - 2);

      if (col === 1 || idx === photoCards.length - 1) {
        fy += cardH + 5;
      }
    });
  }

  // Subtle Institutional Credit Footer on Every Page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Havoc — Engenharia & Topografia de Redes | Desenvolvido por Brayan Silva e Neudson Miranda | Página ${p}/${totalPages}`,
      105,
      291,
      { align: 'center' },
    );
  }

  return doc.output('blob');
}
