import type { jsPDF } from 'jspdf';

export interface PdfMargins {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export const A4_PORTRAIT_MARGINS: PdfMargins = {
  top: 27,
  bottom: 18,
  left: 12,
  right: 12,
};

export const A4_LANDSCAPE_MARGINS: PdfMargins = {
  top: 27,
  bottom: 16,
  left: 10,
  right: 10,
};

export const A3_LANDSCAPE_MARGINS: PdfMargins = {
  top: 29,
  bottom: 16,
  left: 10,
  right: 10,
};

export function getLastAutoTableY(doc: jsPDF, fallbackY: number): number {
  const docAny = doc as unknown as { lastAutoTable?: { finalY?: number } };
  return docAny.lastAutoTable?.finalY ?? fallbackY;
}

export interface PdfFlowController {
  readonly contentWidth: number;
  readonly maxY: number;
  getY: () => number;
  setY: (nextY: number) => void;
  advance: (dy: number) => void;
  getPageNumber: () => number;
  setPageNumber: (n: number) => void;
  setTopMargin: (newTop: number) => void;
  ensureSpace: (neededMm: number) => boolean;
}

export function createPdfFlow(
  doc: jsPDF,
  margins: PdfMargins,
  onNewPage?: (pageNumber: number) => number,
): PdfFlowController {
  let currentTop = margins.top;
  let cursorY = margins.top;
  let pageNumber = 1;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = Math.max(20, pageWidth - margins.left - margins.right);
  const maxY = Math.max(margins.top + 10, pageHeight - margins.bottom);

  return {
    contentWidth,
    maxY,
    getY: () => cursorY,
    setY: (nextY: number) => {
      cursorY = nextY;
    },
    advance: (dy: number) => {
      cursorY += dy;
    },
    getPageNumber: () => pageNumber,
    setPageNumber: (n: number) => {
      pageNumber = n;
    },
    setTopMargin: (newTop: number) => {
      currentTop = newTop;
    },
    ensureSpace: (neededMm: number): boolean => {
      if (cursorY + neededMm <= maxY) {
        return false;
      }
      doc.addPage();
      pageNumber += 1;
      const returnedY = onNewPage?.(pageNumber);
      cursorY =
        typeof returnedY === 'number' && Number.isFinite(returnedY)
          ? returnedY
          : currentTop;
      return true;
    },
  };
}

export function drawWrappedTextBlock(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeightMm: number,
  options?: { maxLines?: number; align?: 'left' | 'center' | 'right' },
): { lines: string[]; heightMm: number; nextY: number } {
  const safeWidth = Math.max(5, maxWidth);
  const rawLines = doc.splitTextToSize(text || '', safeWidth) as string[];
  let lines = rawLines.length > 0 ? rawLines : [''];

  if (options?.maxLines && lines.length > options.maxLines) {
    lines = lines.slice(0, options.maxLines);
    const lastIdx = lines.length - 1;
    let last = lines[lastIdx] ?? '';
    while (last.length > 3 && doc.getTextWidth(`${last}...`) > safeWidth) {
      last = last.slice(0, -1);
    }
    lines[lastIdx] = last.length > 0 ? `${last}...` : '...';
  }

  const alignOpt =
    options?.align && options.align !== 'left'
      ? { align: options.align }
      : undefined;

  lines.forEach((ln, idx) => {
    doc.text(ln, x, y + idx * lineHeightMm, alignOpt);
  });

  const heightMm = lines.length * lineHeightMm;
  return {
    lines,
    heightMm,
    nextY: y + heightMm,
  };
}

export function drawFittedSingleLineText(
  doc: jsPDF,
  rawText: string,
  x: number,
  baselineY: number,
  maxWidth: number,
  initialPt: number,
  minPt = 4.5,
  align: 'left' | 'right' | 'center' = 'left',
): number {
  const safeMaxW = Math.max(2, maxWidth);
  let pt = initialPt;
  doc.setFontSize(pt);
  while (doc.getTextWidth(rawText) > safeMaxW && pt > minPt) {
    pt = Number(Math.max(minPt, pt - 0.3).toFixed(1));
    doc.setFontSize(pt);
  }
  let text = rawText;
  if (doc.getTextWidth(text) > safeMaxW) {
    while (text.length > 3 && doc.getTextWidth(`${text}...`) > safeMaxW) {
      text = text.slice(0, -1);
    }
    text = text.length > 3 ? `${text}...` : text;
  }
  doc.text(text, x, baselineY, align === 'left' ? undefined : { align });
  return pt;
}

export function drawPageFooterLine(
  doc: jsPDF,
  leftText: string,
  rightText: string,
  margins: Pick<PdfMargins, 'left' | 'right'>,
  footerLineOffsetFromBottom = 11,
  fontSizePt = 7.0,
): void {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  const lineY = h - footerLineOffsetFromBottom;
  const textY = lineY + 4.8;

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.line(margins.left, lineY, w - margins.right, lineY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(fontSizePt);
  doc.setTextColor(71, 85, 105);

  const rightW = doc.getTextWidth(rightText);
  doc.text(rightText, w - margins.right, textY, { align: 'right' });

  if (leftText.trim().length > 0) {
    const maxLeftW = Math.max(20, w - margins.left - margins.right - rightW - 4);
    drawFittedSingleLineText(
      doc,
      leftText,
      margins.left,
      textY,
      maxLeftW,
      fontSizePt,
      5.0,
      'left',
    );
  }
}
