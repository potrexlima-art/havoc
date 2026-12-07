import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import {
  HAVOC_AUTHORSHIP_FOOTER,
  HAVOC_CEMIG_HEADER_TITLE,
} from '../remoCemigFormatting';
import {
  PAVEMENT_CUT_LABELS,
  POLE_TYPE_LABELS,
  buildQuantitativeSummary,
  computeVertexDeflections,
  resolveEffectiveSpanLengthM,
} from '../deflectionAndSummary';
import { CROSSING_TYPES } from '../cemigNormsCatalog';
import { latLngToUtm } from '../coords';
import { generateDxfString } from './dxfExporter';
import { generateKmlString } from './kmlExporter';
import { generateCsvString } from './spreadsheetExporter';
import { collectAllProjectPhotos } from './photoGalleryExporter';
import { dataUrlToUint8Array, type ExportBundle } from './types';

function addCemigHeaderAndFooter(
  doc: jsPDF,
  bundle: ExportBundle,
  subtitle: string,
  pageNumber: number,
) {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  const surv = bundle.project.surveyor;
  const respName =
    surv?.fullName || bundle.project.responsibleEngineer || 'Topógrafo';

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, 20, 'F');
  doc.setTextColor(250, 204, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(HAVOC_CEMIG_HEADER_TITLE, 10, 7.5);
  doc.setTextColor(248, 250, 252);
  doc.setFontSize(10);
  doc.text(
    `${bundle.project.name}  |  ${subtitle}`,
    10,
    13.5,
  );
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

/**
 * Gera PDF vetorial de croqui A4 Paisagem (Satélite simulado escuro ou Fundo Branco)
 * como garantia offline sempre que não houver PNG pré-renderizado da tela.
 */
export function generateVectorFallbackCroquiPdfBlob(
  bundle: ExportBundle,
  options: { darkSatelliteStyle: boolean; includeKmlInPdf?: boolean },
): Blob {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const w = 297;
  const h = 210;
  const margin = 10;
  const stampH = 22;
  const drawX = margin;
  const drawY = margin;
  const drawW = w - margin * 2; // 277 mm
  const drawH = h - margin * 2 - stampH; // 168 mm

  if (options.darkSatelliteStyle) {
    doc.setFillColor(15, 23, 42);
  } else {
    doc.setFillColor(255, 255, 255);
  }
  doc.rect(0, 0, w, h, 'F');

  doc.setDrawColor(options.darkSatelliteStyle ? 100 : 15, options.darkSatelliteStyle ? 116 : 23, options.darkSatelliteStyle ? 139 : 42);
  doc.setLineWidth(0.5);
  doc.rect(drawX, drawY, drawW, drawH);

  // Compute UTM bounding box
  const es: number[] = [];
  const ns: number[] = [];
  for (const pt of bundle.points) {
    es.push(pt.easting);
    ns.push(pt.northing);
  }
  if (options.includeKmlInPdf && bundle.project.kmlOverlay?.visible) {
    for (const kp of bundle.project.kmlOverlay.points) {
      const u = latLngToUtm(kp.lat, kp.lng, bundle.project.utmZone);
      es.push(u.easting);
      ns.push(u.northing);
    }
    for (const kl of [
      ...bundle.project.kmlOverlay.lines,
      ...bundle.project.kmlOverlay.polygons,
    ]) {
      for (const [lat, lng] of kl.coords) {
        const u = latLngToUtm(lat, lng, bundle.project.utmZone);
        es.push(u.easting);
        ns.push(u.northing);
      }
    }
  }
  if (es.length === 0) {
    es.push(583800, 584000);
    ns.push(7791800, 7792000);
  }
  const minE = Math.min(...es) - 15;
  const maxE = Math.max(...es) + 15;
  const minN = Math.min(...ns) - 15;
  const maxN = Math.max(...ns) + 15;
  const spanE = Math.max(10, maxE - minE);
  const spanN = Math.max(10, maxN - minN);
  const scale = Math.min((drawW - 14) / spanE, (drawH - 14) / spanN);
  const offX = drawX + (drawW - spanE * scale) / 2;
  const offY = drawY + (drawH - spanN * scale) / 2;

  const toMm = (e: number, n: number) => ({
    x: offX + (e - minE) * scale,
    y: offY + (maxN - n) * scale,
  });

  // Optional KML Reference Layer
  if (options.includeKmlInPdf && bundle.project.kmlOverlay?.visible) {
    doc.setDrawColor(245, 158, 11);
    doc.setLineWidth(0.35);
    for (const g of [
      ...bundle.project.kmlOverlay.lines,
      ...bundle.project.kmlOverlay.polygons,
    ]) {
      for (let i = 0; i < g.coords.length - 1; i++) {
        const u1 = latLngToUtm(
          g.coords[i][0],
          g.coords[i][1],
          bundle.project.utmZone,
        );
        const u2 = latLngToUtm(
          g.coords[i + 1][0],
          g.coords[i + 1][1],
          bundle.project.utmZone,
        );
        const p1 = toMm(u1.easting, u1.northing);
        const p2 = toMm(u2.easting, u2.northing);
        doc.line(p1.x, p1.y, p2.x, p2.y);
      }
    }
  }

  // Spans
  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  for (const sp of bundle.spans) {
    const a = ptMap.get(sp.fromPointId);
    const b = ptMap.get(sp.toPointId);
    if (!a || !b) continue;
    const p1 = toMm(a.easting, a.northing);
    const p2 = toMm(b.easting, b.northing);
    if (sp.installationType === 'SUBTERRANEO') {
      doc.setDrawColor(245, 158, 11);
    } else if (sp.status === 'IMPLANTAR') {
      doc.setDrawColor(239, 68, 68);
    } else if (sp.status === 'RETIRAR') {
      doc.setDrawColor(34, 197, 94);
    } else {
      doc.setDrawColor(37, 99, 235);
    }
    doc.setLineWidth(0.55);
    doc.line(p1.x, p1.y, p2.x, p2.y);
    const effLen = resolveEffectiveSpanLengthM(sp);
    doc.setFontSize(6.5);
    doc.setTextColor(
      options.darkSatelliteStyle ? 248 : 15,
      options.darkSatelliteStyle ? 250 : 23,
      options.darkSatelliteStyle ? 252 : 42,
    );
    doc.text(
      `${effLen.toFixed(1)}m${sp.installationType === 'SUBTERRANEO' ? ' SUBT.' : ''}`,
      (p1.x + p2.x) / 2,
      (p1.y + p2.y) / 2 - 1,
      { align: 'center' },
    );
  }

  // Poles
  for (const pt of bundle.points) {
    const c = toMm(pt.easting, pt.northing);
    if (pt.status === 'IMPLANTAR') {
      doc.setFillColor(239, 68, 68);
      doc.setDrawColor(239, 68, 68);
      doc.circle(c.x, c.y, 1.5, 'FD');
    } else if (pt.status === 'RETIRAR') {
      doc.setDrawColor(34, 197, 94);
      doc.circle(c.x, c.y, 1.5, 'D');
    } else {
      doc.setDrawColor(37, 99, 235);
      doc.circle(c.x, c.y, 1.5, 'D');
    }
    doc.setFontSize(6.8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(
      options.darkSatelliteStyle ? 250 : 15,
      options.darkSatelliteStyle ? 204 : 23,
      options.darkSatelliteStyle ? 21 : 42,
    );
    doc.text(pt.code, c.x + 2, c.y - 1.2);
  }

  // Free Text Annotations
  for (const ann of bundle.annotations ?? []) {
    if (!ann.text) continue;
    const e =
      ann.utmE ??
      (Math.abs(ann.lat) > 90
        ? ann.lat
        : latLngToUtm(ann.lat, ann.lng, bundle.project.utmZone).easting);
    const n =
      ann.utmN ??
      (Math.abs(ann.lng) > 180
        ? ann.lng
        : latLngToUtm(ann.lat, ann.lng, bundle.project.utmZone).northing);
    const c = toMm(e, n);
    doc.setFontSize(6.5);
    doc.setTextColor(
      options.darkSatelliteStyle ? 248 : 15,
      options.darkSatelliteStyle ? 250 : 23,
      options.darkSatelliteStyle ? 252 : 42,
    );
    doc.text(ann.text, c.x, c.y);
  }

  // Compact Technical Stamp (22mm)
  const sy = drawY + drawH;
  doc.setFillColor(248, 250, 252);
  doc.rect(drawX, sy, drawW, stampH, 'F');
  doc.setDrawColor(15, 23, 42);
  doc.rect(drawX, sy, drawW, stampH);
  doc.setFillColor(15, 23, 42);
  doc.rect(drawX, sy, drawW, 6.5, 'F');
  doc.setTextColor(245, 158, 11);
  doc.setFontSize(7.5);
  doc.text(
    `${HAVOC_CEMIG_HEADER_TITLE} (A4 277x168mm • ${options.darkSatelliteStyle ? 'Modo Satélite' : 'Fundo Branco'})`,
    drawX + 3,
    sy + 4.4,
  );
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(7.5);
  doc.text(
    `SERVIÇO: ${bundle.project.name} | OS: ${bundle.project.serviceOrder || '-'} | MUNICÍPIO: ${bundle.project.municipality} | POSTES: ${bundle.points.length} | VÃOS: ${bundle.spans.length}`,
    drawX + 3,
    sy + 11.5,
  );
  doc.setFontSize(6.5);
  doc.setTextColor(71, 85, 105);
  doc.text(HAVOC_AUTHORSHIP_FOOTER, drawX + 3, sy + 18.5);

  return doc.output('blob');
}

/**
 * 03_Relatorio_Tecnico_Quantitativo.pdf
 */
export function generateTechnicalQuantitativePdfBlob(bundle: ExportBundle): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const summary = buildQuantitativeSummary(bundle);
  const deflections = computeVertexDeflections(bundle.points, bundle.spans);
  const trafosTotal = summary.transformersByKva.reduce((s, t) => s + t.count, 0);

  let page = 1;
  addCemigHeaderAndFooter(
    doc,
    bundle,
    'Relatório Técnico & Quantitativo Completo',
    page,
  );

  let y = 27;
  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > 280) {
      doc.addPage();
      page += 1;
      addCemigHeaderAndFooter(
        doc,
        bundle,
        'Relatório Técnico & Quantitativo Completo (cont.)',
        page,
      );
      y = 27;
    }
  };

  // Resumo Quantitativo
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('1. RESUMO QUANTITATIVO DO SERVIÇO', 10, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const kpiLines = [
    `• Total de Postes / Pontos: ${summary.totalPoles} un`,
    `• Rede Aérea Total: ${summary.totalAerialM.toFixed(2)} m | Rede Subterrânea Total: ${summary.totalSubterraneanM.toFixed(2)} m`,
    `• Luminárias IP: ${summary.ipLuminairesTotal} un | Transformadores: ${trafosTotal} un | Podas: ${summary.totalPruningsCount} un`,
  ];
  for (const ln of kpiLines) {
    doc.text(ln, 12, y);
    y += 4.5;
  }

  for (const item of summary.polesByTypeAndHeight) {
    ensureSpace(5);
    doc.text(`   - ${item.label} (${item.status}): ${item.count} un`, 12, y);
    y += 4;
  }

  for (const [cut, meters] of Object.entries(summary.subterraneanByCutM)) {
    if (meters <= 0) continue;
    ensureSpace(5);
    doc.text(
      `   - Corte Subterrâneo (${PAVEMENT_CUT_LABELS[cut as keyof typeof PAVEMENT_CUT_LABELS] ?? cut}): ${meters.toFixed(2)} m`,
      12,
      y,
    );
    y += 4;
  }

  y += 3;
  ensureSpace(12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('2. RELAÇÃO DE POSTES, ESTRUTURAS E DEFLEXÕES', 10, y);
  y += 5;

  doc.setFontSize(7.5);
  for (const pt of bundle.points) {
    ensureSpace(6);
    const defl = deflections.get(pt.id);
    const line = `${pt.code} | ${POLE_TYPE_LABELS[pt.poleType] ?? pt.poleType} (${pt.poleHeightM ?? '-'}/${pt.poleLoadDaN ?? '-'}) | ${pt.status} | Est: ${pt.structureMt ?? '-'}/${pt.structureBt ?? '-'} | E:${pt.easting.toFixed(1)} N:${pt.northing.toFixed(1)} Z:${pt.elevation.toFixed(1)}m${defl ? ` | Defl: ${defl.deflectionDeg.toFixed(1)}°` : ''}`;
    doc.setFont('helvetica', 'normal');
    doc.text(line.slice(0, 118), 10, y);
    y += 4.2;
  }

  y += 3;
  ensureSpace(12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('3. RELAÇÃO DE VÃOS (AÉREOS E SUBTERRÂNEOS) E TRAVESSIAS', 10, y);
  y += 5;

  const ptMap = new Map(bundle.points.map((p) => [p.id, p]));
  doc.setFontSize(7.5);
  for (const sp of bundle.spans) {
    ensureSpace(6);
    const a = ptMap.get(sp.fromPointId)?.code ?? sp.fromPointId;
    const b = ptMap.get(sp.toPointId)?.code ?? sp.toPointId;
    const effLen = resolveEffectiveSpanLengthM(sp);
    const inst = sp.installationType === 'SUBTERRANEO' ? 'SUBT.' : 'AÉREO';
    const cut = sp.pavementCutType
      ? ` Corte ${PAVEMENT_CUT_LABELS[sp.pavementCutType]}`
      : '';
    const crossObj = sp.crossingType
      ? CROSSING_TYPES.find((c) => c.id === sp.crossingType)
      : undefined;
    const crossStr = crossObj
      ? ` | Trav: ${crossObj.label}${sp.lowestCableHeightM ? ` (${sp.lowestCableHeightM}m)` : ''}`
      : '';
    doc.setFont('helvetica', 'normal');
    doc.text(
      `${a} -> ${b} | ${effLen.toFixed(2)}m${sp.manualLengthM ? ' (Campo)' : ''} | ${inst}${cut} | ${sp.networkType} | ${sp.cableType}${crossStr}`.slice(
        0,
        118,
      ),
      10,
      y,
    );
    y += 4.2;
  }

  return doc.output('blob');
}

function buildPhotoBookPdfBlob(
  bundle: ExportBundle,
  title: string,
  items: Array<{ code: string; caption: string; dataUrl: string }>,
): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let page = 1;
  addCemigHeaderAndFooter(doc, bundle, title, page);

  if (items.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Nenhuma fotografia registrada neste caderno para este serviço.',
      12,
      36,
    );
    return doc.output('blob');
  }

  items.forEach((item, idx) => {
    const slot = idx % 2;
    if (idx > 0 && slot === 0) {
      doc.addPage();
      page += 1;
      addCemigHeaderAndFooter(doc, bundle, `${title} (cont.)`, page);
    }
    const topY = slot === 0 ? 25 : 153;
    doc.setDrawColor(203, 213, 225);
    doc.rect(10, topY, 190, 122);
    if (item.dataUrl.startsWith('data:image/')) {
      try {
        const fmt = item.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        doc.addImage(item.dataUrl, fmt, 14, topY + 3, 182, 104);
      } catch {
        doc.setFontSize(8);
        doc.text('[Imagem indisponível]', 16, topY + 50);
      }
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${item.code} — ${item.caption}`.slice(0, 105), 14, topY + 114);
  });

  return doc.output('blob');
}

export function generatePolesPhotoBookPdfBlob(
  bundle: ExportBundle,
  _opts?: { includeWatermark?: boolean },
): Blob {
  const items = collectAllProjectPhotos(bundle)
    .filter((ph) => ph.category === 'POSTE')
    .map((ph) => ({
      code: ph.elementCode,
      caption: ph.caption,
      dataUrl: ph.dataUrl || ph.thumbnailDataUrl || '',
    }))
    .filter((x) => Boolean(x.dataUrl));

  return buildPhotoBookPdfBlob(bundle, 'Caderno Fotográfico de Postes', items);
}

export function generatePruningsPhotoBookPdfBlob(
  bundle: ExportBundle,
  _opts?: { includeWatermark?: boolean },
): Blob {
  const items = bundle.prunings
    .flatMap((pd) => {
      const list =
        pd.photos && pd.photos.length > 0
          ? pd.photos
          : pd.photoDataUrl
            ? [{ dataUrl: pd.photoDataUrl, thumbnailDataUrl: pd.photoThumbnailDataUrl }]
            : [];
      return list.map((ph, idx) => ({
        code: `${pd.code} (${idx + 1})`,
        caption: `Poda ${pd.pruningType} • ${pd.species} • MT ${pd.distanceMtM}m / BT ${pd.distanceBtM}m`,
        dataUrl: ph.dataUrl || ph.thumbnailDataUrl || '',
      }));
    })
    .filter((x) => Boolean(x.dataUrl));

  return buildPhotoBookPdfBlob(bundle, 'Caderno Fotográfico de Podas', items);
}

/**
 * Gera .ZIP exclusivo com pastas fotos/postes/ e fotos/podas/.
 */
export async function generatePhotosOnlyZipBlob(
  bundle: ExportBundle,
  _opts?: { includeWatermark?: boolean },
): Promise<Blob> {
  const zip = new JSZip();
  const polesFolder = zip.folder('fotos/postes');
  const pruningsFolder = zip.folder('fotos/podas');

  const allPhotos = collectAllProjectPhotos(bundle);
  for (const ph of allPhotos) {
    if (ph.category !== 'POSTE') continue;
    const src = ph.dataUrl || ph.thumbnailDataUrl;
    if (src && src.startsWith('data:image/')) {
      polesFolder?.file(ph.filename, dataUrlToUint8Array(src));
    }
  }

  for (const pd of bundle.prunings) {
    const list =
      pd.photos && pd.photos.length > 0
        ? pd.photos
        : pd.photoDataUrl
          ? [{ dataUrl: pd.photoDataUrl, thumbnailDataUrl: pd.photoThumbnailDataUrl }]
          : [];
    list.forEach((ph, idx) => {
      const src = ph.dataUrl || ph.thumbnailDataUrl;
      if (src && src.startsWith('data:image/')) {
        pruningsFolder?.file(`${pd.code}_poda_${idx + 1}.jpg`, dataUrlToUint8Array(src));
      }
    });
  }

  return zip.generateAsync({ type: 'blob' });
}

/**
 * Gera o Pacote Completo de Engenharia (.ZIP) contendo todos os 10 itens:
 * 01_Croqui_Satelite_A4.pdf
 * 02_Croqui_FundoBranco_A4.pdf
 * 03_Relatorio_Tecnico_Quantitativo.pdf
 * 04_Caderno_Fotografico_Postes.pdf
 * 05_Caderno_Fotografico_Podas.pdf
 * 06_Projeto_CAD_SIRGAS2000.dxf
 * 07_GoogleEarth_Georreferenciado.kml
 * 08_Planilha_Levantamento.csv
 * fotos/postes/
 * fotos/podas/
 */
export async function generateCompleteProjectZipBlob(
  bundle: ExportBundle,
  opts?: {
    includeWatermark?: boolean;
    includeKmlInPdf?: boolean;
    satCroquiPdfBlob?: Blob;
    whiteCroquiPdfBlob?: Blob;
  },
): Promise<Blob> {
  const zip = new JSZip();
  const includeKml = opts?.includeKmlInPdf ?? true;

  const satPdf =
    opts?.satCroquiPdfBlob ??
    generateVectorFallbackCroquiPdfBlob(bundle, {
      darkSatelliteStyle: true,
      includeKmlInPdf: includeKml,
    });
  const whitePdf =
    opts?.whiteCroquiPdfBlob ??
    generateVectorFallbackCroquiPdfBlob(bundle, {
      darkSatelliteStyle: false,
      includeKmlInPdf: includeKml,
    });
  const techPdf = generateTechnicalQuantitativePdfBlob(bundle);
  const polesPhotoPdf = generatePolesPhotoBookPdfBlob(bundle, opts);
  const pruningsPhotoPdf = generatePruningsPhotoBookPdfBlob(bundle, opts);
  const dxfStr = generateDxfString(bundle);
  const kmlStr = generateKmlString(bundle);
  const csvStr = generateCsvString(bundle);

  zip.file('01_Croqui_Satelite_A4.pdf', satPdf);
  zip.file('02_Croqui_FundoBranco_A4.pdf', whitePdf);
  zip.file('03_Relatorio_Tecnico_Quantitativo.pdf', techPdf);
  zip.file('04_Caderno_Fotografico_Postes.pdf', polesPhotoPdf);
  zip.file('05_Caderno_Fotografico_Podas.pdf', pruningsPhotoPdf);
  zip.file('06_Projeto_CAD_SIRGAS2000.dxf', dxfStr);
  zip.file('07_GoogleEarth_Georreferenciado.kml', kmlStr);
  zip.file('08_Planilha_Levantamento.csv', csvStr);

  const polesFolder = zip.folder('fotos/postes');
  const pruningsFolder = zip.folder('fotos/podas');
  for (const ph of collectAllProjectPhotos(bundle)) {
    if (ph.category !== 'POSTE') continue;
    const src = ph.dataUrl || ph.thumbnailDataUrl;
    if (src && src.startsWith('data:image/')) {
      polesFolder?.file(ph.filename, dataUrlToUint8Array(src));
    }
  }
  for (const pd of bundle.prunings) {
    const list =
      pd.photos && pd.photos.length > 0
        ? pd.photos
        : pd.photoDataUrl
          ? [{ dataUrl: pd.photoDataUrl, thumbnailDataUrl: pd.photoThumbnailDataUrl }]
          : [];
    list.forEach((ph, idx) => {
      const src = ph.dataUrl || ph.thumbnailDataUrl;
      if (src && src.startsWith('data:image/')) {
        pruningsFolder?.file(`${pd.code}_poda_${idx + 1}.jpg`, dataUrlToUint8Array(src));
      }
    });
  }

  return zip.generateAsync({ type: 'blob' });
}
