import { jsPDF } from 'jspdf';
import type { Project } from '../../types/models';
import {
  HAVOC_AUTHORSHIP_FOOTER,
  HAVOC_CEMIG_HEADER_TITLE,
} from '../remoCemigFormatting';
import { resolveProjectMunicipality } from '../reverseGeocode';
import {
  CROQUI_AUTOFIT_MIN_PAD_PX,
  CROQUI_AUTOFIT_PADDING_RATIO,
  computeContainRect,
  mergeBoundingBoxesWithPadding,
  type BoundingBox2D,
} from './croquiAutoFit';

export type CroquiSheetFormat = 'A0' | 'A1' | 'A2' | 'A3' | 'A4';

export const SHEET_MM: Record<CroquiSheetFormat, { w: number; h: number }> = {
  A4: { w: 297, h: 210 },
  A3: { w: 420, h: 297 },
  A2: { w: 594, h: 420 },
  A1: { w: 841, h: 594 },
  A0: { w: 1189, h: 841 },
};

export interface CroquiMatchLineBadge {
  edge: 'LEFT' | 'RIGHT' | 'TOP' | 'BOTTOM';
  label: string;
}

export interface CroquiA4ExportOptions {
  project: Project;
  sheetFormat?: CroquiSheetFormat;
  orientation: 'LANDSCAPE' | 'PORTRAIT';
  marginMm: number; // e.g., 8, 10, 15
  includeCemigStamp: boolean;
  dpi?: number; // default 300
  drawingScalePct?: number; // 50..200 (default 100)
  scaleLabel?: string;
  sheetLabel?: string;
  matchLines?: CroquiMatchLineBadge[];
  pointsCount?: number;
  sheetPointsCount?: number;
  spansCount?: number;
  totalSpanM?: number;
  fencesCount?: number;
  pruningsCount?: number;
  autoFitContent?: boolean;
}

export interface CroquiA4DimensionsPx {
  format: CroquiSheetFormat;
  widthPx: number;
  heightPx: number;
  renderWidthPx: number;
  renderHeightPx: number;
  widthMm: number;
  heightMm: number;
  dpi: number;
}

/**
 * Calcula dimensões exatas da folha A1/A2/A3/A4 em mm e pixels nominais a >=300 DPI.
 * Para folhas grandes (A1/A2), ajusta renderWidthPx/renderHeightPx até 7600px para
 * evitar OOM no WebView mantendo o PDF final nas dimensões físicas exatas.
 */
export function computeSheetCanvasDimensions(
  format: CroquiSheetFormat = 'A4',
  orientation: 'LANDSCAPE' | 'PORTRAIT' = 'LANDSCAPE',
  dpi = 300,
): CroquiA4DimensionsPx {
  const safeDpi = Math.max(300, Math.round(dpi));
  const base = SHEET_MM[format] ?? SHEET_MM.A4;
  const widthMm = orientation === 'LANDSCAPE' ? base.w : base.h;
  const heightMm = orientation === 'LANDSCAPE' ? base.h : base.w;
  const widthPx = Math.round((widthMm / 25.4) * safeDpi);
  const heightPx = Math.round((heightMm / 25.4) * safeDpi);
  const maxCanvasPx = 7600;
  const capRatio = Math.min(1, maxCanvasPx / Math.max(widthPx, heightPx));
  return {
    format,
    widthPx,
    heightPx,
    renderWidthPx: Math.round(widthPx * capRatio),
    renderHeightPx: Math.round(heightPx * capRatio),
    widthMm,
    heightMm,
    dpi: safeDpi,
  };
}

/**
 * Wrapper retrocompatível para folha A4 a >=300 DPI.
 */
export function computeA4CanvasDimensions(
  orientation: 'LANDSCAPE' | 'PORTRAIT',
  dpi = 300,
): CroquiA4DimensionsPx {
  return computeSheetCanvasDimensions('A4', orientation, dpi);
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao renderizar imagem do croqui.'));
    img.src = src;
  });
}

/**
 * Serializa o SVG do Croqui e renderiza uma prancha A4 dedicada em 300 DPI
 * com margens técnicas configuráveis e Carimbo Técnico CEMIG atualizado.
 */
export async function renderCroquiSvgToA4CanvasPng(
  svgEl: SVGSVGElement,
  options: CroquiA4ExportOptions,
): Promise<{ pngDataUrl: string; dims: CroquiA4DimensionsPx }> {
  const sheetFormat = options.sheetFormat ?? 'A4';
  const dims = computeSheetCanvasDimensions(
    sheetFormat,
    options.orientation,
    options.dpi ?? 300,
  );
  const cw = dims.renderWidthPx;
  const ch = dims.renderHeightPx;
  const pxPerMm = cw / dims.widthMm;
  const marginPx = Math.round(Math.max(4, options.marginMm) * pxPerMm);
  // Carimbo inferior estruturado de y=177mm a 205mm -> janela útil A4 Paisagem exata 277mm x 165mm
  const stampH = options.includeCemigStamp ? Math.round(25 * pxPerMm) : 0;

  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone
    .querySelectorAll('[data-havoc-ui-only="true"]')
    .forEach((el) => el.remove());

  const useAutoFit = options.autoFitContent !== false;
  if (useAutoFit) {
    clone.querySelectorAll('[clip-path]').forEach((el) => {
      if (el.getAttribute('clip-path') === 'url(#croqui-draw-area)') {
        el.removeAttribute('clip-path');
      }
    });
  }

  // Remove screen sidebar legend during dedicated sheet export so the map/croqui fills 100% of the useful page area
  const hasScreenLegend = Boolean(
    clone.querySelector('[data-havoc-screen-legend="true"]'),
  );
  if (hasScreenLegend) {
    clone
      .querySelectorAll('[data-havoc-screen-legend="true"]')
      .forEach((el) => el.remove());
    clone.setAttribute('viewBox', '0 0 910 760');
  }

  if (useAutoFit) {
    const boxes: BoundingBox2D[] = [];
    try {
      const nodes = svgEl.querySelectorAll('circle, rect, path, line, polygon, polyline, text');
      nodes.forEach((node) => {
        if (
          node.closest(
            '[data-havoc-basemap="true"], [data-havoc-ui-only="true"], [data-havoc-screen-legend="true"]',
          )
        ) {
          return;
        }
        if (typeof (node as SVGGraphicsElement).getBBox === 'function') {
          const bb = (node as SVGGraphicsElement).getBBox();
          if (bb && bb.width >= 0 && bb.height >= 0 && (bb.width > 0 || bb.height > 0)) {
            boxes.push({
              minX: bb.x - 4,
              minY: bb.y - 4,
              maxX: bb.x + bb.width + 4,
              maxY: bb.y + bb.height + 4,
            });
          }
        }
      });
    } catch {
      // Fallback para ambientes sem layout SVG (jsdom)
    }
    const fitted = mergeBoundingBoxesWithPadding(boxes, {
      paddingRatio: CROQUI_AUTOFIT_PADDING_RATIO,
      minPad: CROQUI_AUTOFIT_MIN_PAD_PX,
      minSpan: 120,
    });
    if (fitted) {
      clone.setAttribute(
        'viewBox',
        `${fitted.x} ${fitted.y} ${fitted.width} ${fitted.height}`,
      );
      clone.setAttribute('width', String(Math.round(fitted.width)));
      clone.setAttribute('height', String(Math.round(fitted.height)));
    }
  }

  const xml = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await loadImg(svgUrl);
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto Canvas 2D indisponível.');

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Fundo branco técnico
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, cw, ch);

    // Moldura dupla técnica
    const innerX = marginPx;
    const innerY = marginPx;
    const innerW = cw - marginPx * 2;
    const innerH = ch - marginPx * 2;

    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = Math.max(4, Math.round(0.6 * pxPerMm));
    ctx.strokeRect(innerX, innerY, innerW, innerH);

    const frameGap = Math.round(2 * pxPerMm);
    ctx.lineWidth = Math.max(2, Math.round(0.25 * pxPerMm));
    ctx.strokeRect(
      innerX + frameGap,
      innerY + frameGap,
      innerW - frameGap * 2,
      innerH - frameGap * 2,
    );

    // Área útil do croqui (enquadramento proporcional contain sem cortar bordas nem invadir o carimbo)
    const drawX = innerX + frameGap;
    const drawY = innerY + frameGap;
    const drawW = Math.max(40, innerW - frameGap * 2);
    const drawH = Math.max(40, innerH - frameGap * 2 - stampH - (stampH > 0 ? frameGap : 0));

    const contain = computeContainRect(
      Math.max(1, img.width),
      Math.max(1, img.height),
      drawX,
      drawY,
      drawW,
      drawH,
    );

    const userScale = Math.max(
      0.5,
      Math.min(2.0, (options.drawingScalePct ?? 100) / 100),
    );
    const swScaled = contain.w * userScale;
    const shScaled = contain.h * userScale;
    const rx = drawX + (drawW - swScaled) / 2;
    const ry = drawY + (drawH - shScaled) / 2;

    ctx.save();
    ctx.beginPath();
    ctx.rect(drawX, drawY, drawW, drawH);
    ctx.clip();
    ctx.drawImage(img, rx, ry, swScaled, shScaled);
    ctx.restore();

    // Linhas de corte técnico (Match Line — traço-ponto vermelho #EF4444 / âmbar #F59E0B, espessura 0.6mm)
    if (options.matchLines && options.matchLines.length > 0) {
      ctx.save();
      const dashLen = Math.round(4.5 * pxPerMm);
      const dotLen = Math.round(1.2 * pxPerMm);
      const pillH = Math.round(6.2 * pxPerMm);
      const fontPx = Math.round(2.7 * pxPerMm);
      ctx.font = `bold ${fontPx}px sans-serif`;

      for (const ml of options.matchLines) {
        const isBranch = ml.label.includes('DERIVAÇÃO');
        const lineCol = isBranch ? '#F59E0B' : '#EF4444';
        ctx.strokeStyle = lineCol;
        ctx.lineWidth = Math.max(3, Math.round(0.6 * pxPerMm));
        ctx.setLineDash([dashLen, Math.round(1.8 * pxPerMm), dotLen, Math.round(1.8 * pxPerMm)]);

        ctx.beginPath();
        let pillX = drawX + drawW / 2;
        let pillY = drawY + drawH / 2;
        if (ml.edge === 'RIGHT') {
          const x = drawX + drawW - Math.round(1.5 * pxPerMm);
          ctx.moveTo(x, drawY + Math.round(3 * pxPerMm));
          ctx.lineTo(x, drawY + drawH - Math.round(3 * pxPerMm));
          pillX = x - Math.round(24 * pxPerMm);
          pillY = drawY + drawH / 2;
        } else if (ml.edge === 'LEFT') {
          const x = drawX + Math.round(1.5 * pxPerMm);
          ctx.moveTo(x, drawY + Math.round(3 * pxPerMm));
          ctx.lineTo(x, drawY + drawH - Math.round(3 * pxPerMm));
          pillX = x + Math.round(24 * pxPerMm);
          pillY = drawY + drawH / 2;
        } else if (ml.edge === 'TOP') {
          const y = drawY + Math.round(1.5 * pxPerMm);
          ctx.moveTo(drawX + Math.round(3 * pxPerMm), y);
          ctx.lineTo(drawX + drawW - Math.round(3 * pxPerMm), y);
          pillX = drawX + drawW / 2;
          pillY = y + Math.round(5.5 * pxPerMm);
        } else {
          const y = drawY + drawH - Math.round(1.5 * pxPerMm);
          ctx.moveTo(drawX + Math.round(3 * pxPerMm), y);
          ctx.lineTo(drawX + drawW - Math.round(3 * pxPerMm), y);
          pillX = drawX + drawW / 2;
          pillY = y - Math.round(5.5 * pxPerMm);
        }
        ctx.stroke();

        ctx.setLineDash([]);
        const textW = ctx.measureText(ml.label).width + Math.round(5 * pxPerMm);
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(pillX - textW / 2, pillY - pillH / 2, textW, pillH);
        ctx.strokeStyle = lineCol;
        ctx.lineWidth = Math.max(2, Math.round(0.35 * pxPerMm));
        ctx.strokeRect(pillX - textW / 2, pillY - pillH / 2, textW, pillH);
        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ml.label, pillX, pillY);
      }
      ctx.restore();
    }

    // Rosa dos Ventos Norte Geográfico limpa no canto superior direito interno (x=278mm, y=18mm)
    ctx.save();
    const northX = drawX + drawW - Math.round(9 * pxPerMm);
    const northY = drawY + Math.round(8 * pxPerMm);
    const nr = Math.round(4.2 * pxPerMm);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = Math.max(1.5, Math.round(0.3 * pxPerMm));
    ctx.beginPath();
    ctx.arc(northX, northY, nr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.moveTo(northX, northY - nr + Math.round(0.8 * pxPerMm));
    ctx.lineTo(northX + Math.round(1.4 * pxPerMm), northY + Math.round(1.2 * pxPerMm));
    ctx.lineTo(northX, northY + Math.round(0.2 * pxPerMm));
    ctx.lineTo(northX - Math.round(1.4 * pxPerMm), northY + Math.round(1.2 * pxPerMm));
    ctx.closePath();
    ctx.fill();
    ctx.font = `bold ${Math.round(2.8 * pxPerMm)}px sans-serif`;
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('N', northX, northY - nr - Math.round(0.4 * pxPerMm));
    ctx.restore();

    // Carimbo Técnico CEMIG estruturado em 5 linhas limpas sem sobreposição (y=177mm a 205mm)
    if (options.includeCemigStamp) {
      const sy = innerY + innerH - frameGap - stampH;
      const sx = innerX + frameGap;
      const sw = innerW - frameGap * 2;

      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(sx, sy, sw, stampH);
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = Math.max(2, Math.round(0.3 * pxPerMm));
      ctx.strokeRect(sx, sy, sw, stampH);

      // Linha 1: Faixa de título
      const headerH = Math.round(5.6 * pxPerMm);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(sx, sy, sw, headerH);
      ctx.fillStyle = '#F59E0B';
      ctx.font = `bold ${Math.round(2.45 * pxPerMm)}px sans-serif`;
      ctx.fillText(
        `${HAVOC_CEMIG_HEADER_TITLE} (${dims.format} • ${dims.dpi} DPI)`,
        sx + Math.round(3 * pxPerMm),
        sy + Math.round(4.0 * pxPerMm),
        Math.max(40, sw - Math.round(6 * pxPerMm)),
      );

      const surv = options.project.surveyor;
      const respName =
        surv?.fullName || options.project.responsibleEngineer || 'Topógrafo Responsável';
      const respReg = surv?.registryNumber || options.project.crea || '-';
      const sheetPts = options.sheetPointsCount ?? options.pointsCount ?? 0;
      const hasSignature = Boolean(
        surv?.signatureDataUrl && surv.signatureDataUrl.startsWith('data:image/'),
      );
      const padPx = Math.round(3 * pxPerMm);
      const maxFullW = Math.max(40, sw - padPx * 2);
      const maxTextW = Math.max(
        40,
        sw - padPx * 2 - (hasSignature ? Math.round(44 * pxPerMm) : 0),
      );
      const osDisplay = (options.project.serviceOrder || '').trim() || '-';
      const totalSpanVal = options.totalSpanM ?? 0;
      const totalSpanDisplay =
        totalSpanVal > 0 && totalSpanVal < 1
          ? `${totalSpanVal.toFixed(1)} m`
          : `${Math.round(totalSpanVal)} m`;

      // Linha 2: Serviço / Obra | OS | Município
      ctx.fillStyle = '#0F172A';
      ctx.font = `bold ${Math.round(2.7 * pxPerMm)}px sans-serif`;
      ctx.fillText(
        `SERVIÇO / OBRA: ${options.project.name}  |  OS: ${osDisplay}  |  MUNICÍPIO: ${resolveProjectMunicipality(options.project) || '-'}`,
        sx + padPx,
        sy + headerH + Math.round(4.2 * pxPerMm),
        maxTextW,
      );

      // Linha 3: Datum | Escala | Postes Trecho/Total | Extensão
      ctx.font = `${Math.round(2.45 * pxPerMm)}px monospace`;
      ctx.fillText(
        `DATUM: ${options.project.datum} UTM ${options.project.utmZone}${options.project.utmHemisphere}  |  ESCALA: ${options.scaleLabel || '1:1.000'} (Escala Real)  |  POSTES TRECHO: ${sheetPts} / TOTAL: ${options.pointsCount ?? 0}  |  EXTENSÃO TOTAL: ${totalSpanDisplay}`,
        sx + padPx,
        sy + headerH + Math.round(9.0 * pxPerMm),
        maxTextW,
      );

      // Linha 4: Responsável Técnico | CREA/CFT | ART/TRT | Data | Folha
      ctx.fillText(
        `RESP. TÉCNICO: ${respName}  |  CREA/CFT: ${respReg}  |  ART/TRT: ${surv?.artTrtNumber || '-'}  |  DATA: ${new Date().toLocaleDateString('pt-BR')}  |  FOLHA: ${options.sheetLabel || '01/01'}`,
        sx + padPx,
        sy + headerH + Math.round(13.8 * pxPerMm),
        maxTextW,
      );

      // Linha 5: Rodapé discreto de autoria exclusiva
      ctx.fillStyle = '#475569';
      ctx.font = `${Math.round(2.1 * pxPerMm)}px sans-serif`;
      ctx.fillText(
        HAVOC_AUTHORSHIP_FOOTER,
        sx + padPx,
        sy + stampH - Math.round(1.5 * pxPerMm),
        maxFullW,
      );

      if (surv?.signatureDataUrl && surv.signatureDataUrl.startsWith('data:image/')) {
        try {
          const sigImg = await loadImg(surv.signatureDataUrl);
          const sigW = Math.round(40 * pxPerMm);
          const sigH = Math.round(15 * pxPerMm);
          ctx.drawImage(
            sigImg,
            sx + sw - sigW - Math.round(3 * pxPerMm),
            sy + headerH + Math.round(2 * pxPerMm),
            sigW,
            sigH,
          );
        } catch {
          // ignore invalid signature image
        }
      }
    }

    const pngDataUrl = canvas.toDataURL('image/png');
    // Liberação explícita da memória RAM do canvas temporário (essencial para multipágina no Android WebView)
    canvas.width = 0;
    canvas.height = 0;
    return { pngDataUrl, dims };
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

/**
 * Gera um PDF A4 dedicado exclusivamente ao Croqui em alta resolução (300 DPI),
 * pronto para impressão em escala com margens técnicas e carimbo CEMIG.
 */
export function generateCroquiA4PdfBlob(
  croquiImageDataUrl: string,
  options: CroquiA4ExportOptions,
): Blob {
  const dims = computeSheetCanvasDimensions(
    options.sheetFormat ?? 'A4',
    options.orientation,
    options.dpi ?? 300,
  );
  const isLandscape = options.orientation === 'LANDSCAPE';
  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [dims.widthMm, dims.heightMm],
    compress: true,
  });

  if (croquiImageDataUrl && croquiImageDataUrl.startsWith('data:image/')) {
    const imgFormat = croquiImageDataUrl.includes('image/jpeg') ? 'JPEG' : 'PNG';
    try {
      doc.addImage(
        croquiImageDataUrl,
        imgFormat,
        0,
        0,
        dims.widthMm,
        dims.heightMm,
        undefined,
        'FAST',
      );
    } catch {
      // fallback minimal stamp if image failed
    }
  } else {
    // Fallback vector border + stamp if no raster snapshot was provided
    const m = Math.max(6, options.marginMm);
    const maxW = dims.widthMm - m * 2 - 12;
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.6);
    doc.rect(m, m, dims.widthMm - m * 2, dims.heightMm - m * 2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    const titleLines = doc.splitTextToSize(
      `${HAVOC_CEMIG_HEADER_TITLE} — ${dims.format} (${dims.dpi} DPI) — ${options.project.name}`,
      maxW,
    ) as string[];
    titleLines.forEach((ln, lIdx) => {
      doc.text(ln, m + 6, m + 12 + lIdx * 5.2);
    });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const infoY = m + 12 + titleLines.length * 5.2 + 2;
    const infoLines = doc.splitTextToSize(
      `Município: ${resolveProjectMunicipality(options.project) || '-'} | Concessionária: ${options.project.concessionaire} | Datum: ${options.project.datum} UTM ${options.project.utmZone}${options.project.utmHemisphere}`,
      maxW,
    ) as string[];
    infoLines.forEach((ln, lIdx) => {
      doc.text(ln, m + 6, infoY + lIdx * 4.2);
    });
    doc.text(
      HAVOC_AUTHORSHIP_FOOTER,
      dims.widthMm / 2,
      dims.heightMm - m - 3,
      { align: 'center' },
    );
  }

  return doc.output('blob');
}

/**
 * Combina múltiplas pranchas articuladas (FOLHA 01/NN .. NN/NN) em um único PDF
 * técnico pronto para plotagem em escala real (ex.: 1:1.000).
 */
export function generateMultiSheetCroquiPdfBlob(
  pages: Array<{ imageDataUrl: string; options: CroquiA4ExportOptions }>,
): Blob {
  if (pages.length === 0) {
    throw new Error('Nenhuma folha fornecida para exportação multipágina.');
  }

  const first = pages[0];
  const firstDims = computeSheetCanvasDimensions(
    first.options.sheetFormat ?? 'A4',
    first.options.orientation,
    first.options.dpi ?? 300,
  );
  const doc = new jsPDF({
    orientation: first.options.orientation === 'LANDSCAPE' ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [firstDims.widthMm, firstDims.heightMm],
    compress: true,
  });

  pages.forEach((pg, idx) => {
    const dims = computeSheetCanvasDimensions(
      pg.options.sheetFormat ?? 'A4',
      pg.options.orientation,
      pg.options.dpi ?? 300,
    );
    const ori = pg.options.orientation === 'LANDSCAPE' ? 'landscape' : 'portrait';
    if (idx > 0) {
      doc.addPage([dims.widthMm, dims.heightMm], ori);
    }

    if (pg.imageDataUrl && pg.imageDataUrl.startsWith('data:image/')) {
      const imgFormat = pg.imageDataUrl.includes('image/jpeg') ? 'JPEG' : 'PNG';
      try {
        doc.addImage(
          pg.imageDataUrl,
          imgFormat,
          0,
          0,
          dims.widthMm,
          dims.heightMm,
          undefined,
          'FAST',
        );
      } catch {
        // ignore raster failure on page
      }
    } else {
      const m = Math.max(6, pg.options.marginMm);
      const maxW = dims.widthMm - m * 2 - 12;
      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.6);
      doc.rect(m, m, dims.widthMm - m * 2, dims.heightMm - m * 2);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      const titleLines = doc.splitTextToSize(
        `CROQUI ${dims.format} — ${pg.options.project.name} | ESCALA ${pg.options.scaleLabel || '1:1.000'} | FOLHA ${pg.options.sheetLabel || `${idx + 1}/${pages.length}`}`,
        maxW,
      ) as string[];
      titleLines.forEach((ln, lIdx) => {
        doc.text(ln, m + 6, m + 12 + lIdx * 4.8);
      });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      const infoY = m + 12 + titleLines.length * 4.8 + 2;
      const infoLines = doc.splitTextToSize(
        `Município: ${resolveProjectMunicipality(pg.options.project) || '-'} | Concessionária: ${pg.options.project.concessionaire} | Datum: ${pg.options.project.datum} UTM ${pg.options.project.utmZone}${pg.options.project.utmHemisphere}`,
        maxW,
      ) as string[];
      infoLines.forEach((ln, lIdx) => {
        doc.text(ln, m + 6, infoY + lIdx * 4.0);
      });
    }
  });

  return doc.output('blob');
}
