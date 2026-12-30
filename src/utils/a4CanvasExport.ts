import { jsPDF } from 'jspdf';
import {
  A4_MARGIN_MM,
  computeInvoiceTotals,
  documentToPlainText,
  formatMoney,
  getFontCssFamily,
  syncInvoiceTableRows,
  type A4Align,
  type A4DocumentState,
  type A4ExportFormat,
} from './a4Maker';
import { canvasToBlob, loadImageElement } from './imageIo';

// Crisp 200 DPI A4 dimensions (210mm × 297mm)
export const A4_CANVAS_W = 1654;
export const A4_CANVAS_H = 2339;
const MM_TO_PX = A4_CANVAS_W / 210; // ~7.876 px per mm
const PT_TO_PX = (200 / 72); // ~2.778 px per pt

function wrapParagraphLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const result: string[] = [];
  const rawLines = text.split('\n');

  for (const rawLine of rawLines) {
    if (rawLine.trim() === '') {
      result.push('');
      continue;
    }
    const words = rawLine.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) result.push(current);
        // Break extra-long unspaced tokens cleanly if wider than column
        if (ctx.measureText(word).width > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (ctx.measureText(chunk + ch).width <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) result.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) result.push(current);
  }

  return result;
}

function drawAlignedLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  x: number,
  y: number,
  maxWidth: number,
  align: A4Align,
  isLastLine: boolean
) {
  if (!line) return;
  if (align === 'center') {
    ctx.textAlign = 'center';
    ctx.fillText(line, x + maxWidth / 2, y);
  } else if (align === 'right') {
    ctx.textAlign = 'right';
    ctx.fillText(line, x + maxWidth, y);
  } else if (align === 'justify' && !isLastLine) {
    const words = line.trim().split(/\s+/);
    if (words.length <= 1) {
      ctx.textAlign = 'left';
      ctx.fillText(line, x, y);
      return;
    }
    const wordsWidth = words.reduce((sum, w) => sum + ctx.measureText(w).width, 0);
    const gap = Math.max(0, (maxWidth - wordsWidth) / (words.length - 1));
    ctx.textAlign = 'left';
    let cursorX = x;
    for (const word of words) {
      ctx.fillText(word, cursorX, y);
      cursorX += ctx.measureText(word).width + gap;
    }
  } else {
    ctx.textAlign = 'left';
    ctx.fillText(line, x, y);
  }
}

function createFreshA4Page(doc: A4DocumentState): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  contentX: number;
  contentW: number;
  topY: number;
  bottomY: number;
} {
  const canvas = document.createElement('canvas');
  canvas.width = A4_CANVAS_W;
  canvas.height = A4_CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas rendering is unavailable in this browser.');
  }

  // Crisp pure white A4 paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, A4_CANVAS_W, A4_CANVAS_H);

  // Subtle top accent bar matching document theme
  ctx.fillStyle = doc.accentColor;
  ctx.fillRect(0, 0, A4_CANVAS_W, Math.round(14));

  const marginPx = Math.round(A4_MARGIN_MM[doc.margin] * MM_TO_PX);
  const borderPad = doc.showBorder ? 26 : 0;

  if (doc.showBorder) {
    const inset = Math.max(28, marginPx - 24);
    ctx.strokeStyle = doc.accentColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(inset, inset, A4_CANVAS_W - inset * 2, A4_CANVAS_H - inset * 2);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      inset + 10,
      inset + 10,
      A4_CANVAS_W - (inset + 10) * 2,
      A4_CANVAS_H - (inset + 10) * 2
    );
  }

  const contentX = marginPx + borderPad;
  const contentW = A4_CANVAS_W - (marginPx + borderPad) * 2;
  const topY = Math.max(62, marginPx + borderPad);
  const bottomY = A4_CANVAS_H - Math.max(76, marginPx + borderPad + 36);

  return { canvas, ctx, contentX, contentW, topY, bottomY };
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  doc: A4DocumentState,
  contentX: number,
  contentW: number,
  pageIndex: number,
  totalPages: number
) {
  const fontCss = getFontCssFamily(doc.fontFamily);
  const footerY = A4_CANVAS_H - Math.max(40, Math.round(A4_MARGIN_MM[doc.margin] * MM_TO_PX * 0.65));

  ctx.save();
  ctx.font = `400 ${Math.round(8.5 * PT_TO_PX)}px ${fontCss}`;
  ctx.fillStyle = '#64748b';
  ctx.textBaseline = 'bottom';

  if (doc.footerNote.trim()) {
    ctx.textAlign = 'left';
    const note = doc.footerNote.trim().slice(0, 120);
    ctx.fillText(note, contentX, footerY);
  }

  if (totalPages > 1) {
    ctx.textAlign = 'right';
    ctx.fillText(`Page ${pageIndex + 1} of ${totalPages}`, contentX + contentW, footerY);
  }
  ctx.restore();
}

/**
 * Renders the A4 document into 1 or more high-resolution 200 DPI A4 Canvas pages.
 * Ensures Google Fonts are loaded before drawing so Serif, Mono, and Hindi render sharply.
 */
export async function renderA4DocumentPages(
  doc: A4DocumentState
): Promise<HTMLCanvasElement[]> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed cleanly even if font ready check throws
    }
  }

  const fontCss = getFontCssFamily(doc.fontFamily);
  const bodyFontSize = Math.round(doc.fontSize * PT_TO_PX);
  const lineH = Math.round(bodyFontSize * 1.48);
  const pages: Array<ReturnType<typeof createFreshA4Page>> = [];

  let page = createFreshA4Page(doc);
  pages.push(page);
  let y = page.topY;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > page.bottomY && y > page.topY + 40) {
      page = createFreshA4Page(doc);
      pages.push(page);
      y = page.topY;
    }
  };

  // Optional Logo / Header Image
  if (doc.logoDataUrl) {
    try {
      const logoImg = await loadImageElement(doc.logoDataUrl);
      const maxLogoW = Math.min(340, page.contentW * 0.34);
      const maxLogoH = 155;
      const ratio = Math.min(maxLogoW / logoImg.naturalWidth, maxLogoH / logoImg.naturalHeight);
      const drawW = Math.round(logoImg.naturalWidth * ratio);
      const drawH = Math.round(logoImg.naturalHeight * ratio);

      let logoX = page.contentX;
      if (doc.textAlign === 'center') logoX = page.contentX + (page.contentW - drawW) / 2;
      if (doc.textAlign === 'right') logoX = page.contentX + page.contentW - drawW;

      page.ctx.drawImage(logoImg, logoX, y, drawW, drawH);
      y += drawH + 34;
    } catch {
      // Skip broken logo safely without aborting document export
    }
  }

  // Render document blocks
  for (const block of doc.blocks) {
    const ctx = page.ctx;
    ctx.textBaseline = 'top';

    if (block.type === 'heading') {
      const scale = block.size === 'xl' ? 1.68 : block.size === 'lg' ? 1.32 : 1.08;
      const sizePx = Math.round(bodyFontSize * scale);
      const weight = block.bold === false ? '600' : '700';
      const align = block.align ?? doc.textAlign;
      const hLineH = Math.round(sizePx * 1.3);

      ctx.font = `${weight} ${sizePx}px ${fontCss}`;
      const lines = wrapParagraphLines(ctx, block.text || ' ', page.contentW);
      ensureSpace(lines.length * hLineH + 22);

      page.ctx.font = `${weight} ${sizePx}px ${fontCss}`;
      page.ctx.fillStyle = block.size === 'xl' ? doc.accentColor : '#0f172a';
      page.ctx.textBaseline = 'top';

      lines.forEach((line, idx) => {
        drawAlignedLine(
          page.ctx,
          line,
          page.contentX,
          y,
          page.contentW,
          align,
          idx === lines.length - 1
        );
        y += hLineH;
      });
      y += block.size === 'xl' ? 18 : 14;
    } else if (block.type === 'paragraph') {
      const weight = block.bold ? '700' : '400';
      const align = block.align ?? doc.textAlign;
      ctx.font = `${weight} ${bodyFontSize}px ${fontCss}`;
      const lines = wrapParagraphLines(ctx, block.text || '', page.contentW);

      for (let i = 0; i < lines.length; i += 1) {
        ensureSpace(lineH);
        page.ctx.font = `${weight} ${bodyFontSize}px ${fontCss}`;
        page.ctx.fillStyle = '#1e293b';
        page.ctx.textBaseline = 'top';
        drawAlignedLine(
          page.ctx,
          lines[i],
          page.contentX,
          y,
          page.contentW,
          align,
          i === lines.length - 1 || lines[i + 1] === ''
        );
        y += lines[i] === '' ? Math.round(lineH * 0.55) : lineH;
      }
      y += 18;
    } else if (block.type === 'bullets') {
      const align = block.align ?? doc.textAlign;
      const bulletIndent = 34;
      for (const item of block.items) {
        if (!item.trim()) continue;
        page.ctx.font = `400 ${bodyFontSize}px ${fontCss}`;
        const lines = wrapParagraphLines(page.ctx, item, page.contentW - bulletIndent);
        ensureSpace(Math.min(lines.length, 2) * lineH + 4);

        // Colored bullet dot
        page.ctx.fillStyle = doc.accentColor;
        page.ctx.beginPath();
        page.ctx.arc(page.contentX + 12, y + Math.round(bodyFontSize * 0.72), 6, 0, Math.PI * 2);
        page.ctx.fill();

        page.ctx.font = `400 ${bodyFontSize}px ${fontCss}`;
        page.ctx.fillStyle = '#1e293b';
        page.ctx.textBaseline = 'top';
        for (let li = 0; li < lines.length; li += 1) {
          if (li > 0) ensureSpace(lineH);
          page.ctx.font = `400 ${bodyFontSize}px ${fontCss}`;
          page.ctx.fillStyle = '#1e293b';
          drawAlignedLine(
            page.ctx,
            lines[li],
            page.contentX + bulletIndent,
            y,
            page.contentW - bulletIndent,
            align === 'justify' ? 'left' : align,
            li === lines.length - 1
          );
          y += lineH;
        }
        y += 8;
      }
      y += 14;
    } else if (block.type === 'divider') {
      ensureSpace(34);
      y += 8;
      page.ctx.strokeStyle = doc.accentColor;
      page.ctx.globalAlpha = 0.4;
      page.ctx.lineWidth = 3;
      page.ctx.beginPath();
      page.ctx.moveTo(page.contentX, y);
      page.ctx.lineTo(page.contentX + page.contentW, y);
      page.ctx.stroke();
      page.ctx.globalAlpha = 1;
      y += 26;
    } else if (block.type === 'table') {
      const table = block.invoiceCalc
        ? syncInvoiceTableRows(block, doc.invoiceCurrency)
        : block;
      const colCount = Math.max(1, table.headers.length);

      // Compute balanced column widths (wider Item column for invoices)
      let colWidths: number[];
      if (table.invoiceCalc && colCount === 4) {
        colWidths = [
          page.contentW * 0.48,
          page.contentW * 0.12,
          page.contentW * 0.19,
          page.contentW * 0.21,
        ];
      } else if (table.invoiceCalc && colCount > 4) {
        const extra = colCount - 4;
        const extraW = (page.contentW * 0.22) / extra;
        colWidths = [
          page.contentW * 0.36,
          page.contentW * 0.1,
          page.contentW * 0.16,
          page.contentW * 0.16,
          ...Array.from({ length: extra }, () => extraW),
        ];
      } else {
        colWidths = Array.from({ length: colCount }, () => page.contentW / colCount);
      }

      const cellPadX = 16;
      const cellPadY = 13;
      const tableFontSize = Math.round(Math.max(bodyFontSize * 0.9, 24));
      const tLineH = Math.round(tableFontSize * 1.38);

      const drawHeaderRow = () => {
        page.ctx.font = `700 ${tableFontSize}px ${fontCss}`;
        const headerLines = table.headers.map((h, ci) =>
          wrapParagraphLines(page.ctx, h || '', Math.max(20, colWidths[ci] - cellPadX * 2))
        );
        const maxLines = Math.max(1, ...headerLines.map((l) => l.length));
        const rowH = maxLines * tLineH + cellPadY * 2;
        ensureSpace(rowH + tLineH + cellPadY * 2);

        page.ctx.fillStyle = doc.accentColor;
        page.ctx.fillRect(page.contentX, y, page.contentW, rowH);

        page.ctx.fillStyle = '#FFFFFF';
        page.ctx.font = `700 ${tableFontSize}px ${fontCss}`;
        page.ctx.textBaseline = 'top';
        let cx = page.contentX;
        headerLines.forEach((lines, ci) => {
          const isNumericCol = Boolean(table.invoiceCalc && ci >= 1 && ci <= 3);
          lines.forEach((line, li) => {
            drawAlignedLine(
              page.ctx,
              line,
              cx + cellPadX,
              y + cellPadY + li * tLineH,
              Math.max(10, colWidths[ci] - cellPadX * 2),
              isNumericCol ? 'right' : 'left',
              true
            );
          });
          cx += colWidths[ci];
        });
        y += rowH;
      };

      drawHeaderRow();

      table.rows.forEach((row, ri) => {
        page.ctx.font = `400 ${tableFontSize}px ${fontCss}`;
        const cellLines = colWidths.map((cw, ci) =>
          wrapParagraphLines(page.ctx, row[ci] ?? '', Math.max(20, cw - cellPadX * 2))
        );
        const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
        const rowH = maxLines * tLineH + cellPadY * 2;

        if (y + rowH > page.bottomY && y > page.topY + 40) {
          page = createFreshA4Page(doc);
          pages.push(page);
          y = page.topY;
          drawHeaderRow();
        }

        // Alternating row tint
        if (ri % 2 === 1) {
          page.ctx.fillStyle = '#f8fafc';
          page.ctx.fillRect(page.contentX, y, page.contentW, rowH);
        }

        page.ctx.strokeStyle = '#cbd5e1';
        page.ctx.lineWidth = 1.5;
        page.ctx.strokeRect(page.contentX, y, page.contentW, rowH);

        let cx = page.contentX;
        cellLines.forEach((lines, ci) => {
          if (ci > 0) {
            page.ctx.strokeStyle = '#e2e8f0';
            page.ctx.beginPath();
            page.ctx.moveTo(cx, y);
            page.ctx.lineTo(cx, y + rowH);
            page.ctx.stroke();
          }
          const isNumericCol = Boolean(table.invoiceCalc && ci >= 1 && ci <= 3);
          page.ctx.font = `${ci === 3 && table.invoiceCalc ? '700' : '400'} ${tableFontSize}px ${fontCss}`;
          page.ctx.fillStyle = '#0f172a';
          page.ctx.textBaseline = 'top';
          lines.forEach((line, li) => {
            drawAlignedLine(
              page.ctx,
              line,
              cx + cellPadX,
              y + cellPadY + li * tLineH,
              Math.max(10, colWidths[ci] - cellPadX * 2),
              isNumericCol ? 'right' : 'left',
              true
            );
          });
          cx += colWidths[ci];
        });
        y += rowH;
      });

      // Invoice auto-calculated totals summary card
      if (table.invoiceCalc) {
        const totals = computeInvoiceTotals(table, doc.invoiceTaxPct);
        const boxW = Math.min(540, page.contentW * 0.48);
        const boxX = page.contentX + page.contentW - boxW;
        const rowsCount = totals.taxPct > 0 ? 3 : 2;
        const boxH = rowsCount * 54 + 26;
        ensureSpace(boxH + 24);
        y += 18;

        page.ctx.fillStyle = '#f8fafc';
        page.ctx.strokeStyle = '#cbd5e1';
        page.ctx.lineWidth = 2;
        page.ctx.fillRect(boxX, y, boxW, boxH);
        page.ctx.strokeRect(boxX, y, boxW, boxH);

        let ty = y + 18;
        const writeTotalRow = (label: string, value: string, highlight = false) => {
          page.ctx.font = `${highlight ? '700' : '500'} ${Math.round(bodyFontSize * (highlight ? 1.08 : 0.94))}px ${fontCss}`;
          page.ctx.fillStyle = highlight ? doc.accentColor : '#334155';
          page.ctx.textBaseline = 'top';
          page.ctx.textAlign = 'left';
          page.ctx.fillText(label, boxX + 20, ty);
          page.ctx.textAlign = 'right';
          page.ctx.fillText(value, boxX + boxW - 20, ty);
          ty += highlight ? 54 : 46;
        };

        writeTotalRow('Subtotal', formatMoney(totals.subtotal, doc.invoiceCurrency));
        if (totals.taxPct > 0) {
          writeTotalRow(
            `Tax (${totals.taxPct}%)`,
            formatMoney(totals.taxAmount, doc.invoiceCurrency)
          );
        }
        page.ctx.strokeStyle = '#cbd5e1';
        page.ctx.lineWidth = 1.5;
        page.ctx.beginPath();
        page.ctx.moveTo(boxX + 16, ty - 8);
        page.ctx.lineTo(boxX + boxW - 16, ty - 8);
        page.ctx.stroke();
        ty += 6;
        writeTotalRow('Grand Total', formatMoney(totals.grandTotal, doc.invoiceCurrency), true);

        y += boxH;
      }

      y += 28;
    }
  }

  // Digital Signature Block (drawn or uploaded)
  if (doc.signatureDataUrl || doc.signatureLabel.trim()) {
    const labelLines = doc.signatureLabel.trim()
      ? doc.signatureLabel.trim().split('\n')
      : [];
    const sigBlockH = (doc.signatureDataUrl ? 128 : 42) + labelLines.length * Math.round(bodyFontSize * 1.25) + 34;
    ensureSpace(sigBlockH);
    y += 18;

    const sigBlockW = Math.min(440, page.contentW * 0.44);
    const sigX =
      doc.templateId === 'invoice' || doc.templateId === 'biodata'
        ? page.contentX + page.contentW - sigBlockW
        : page.contentX;

    if (doc.signatureDataUrl) {
      try {
        const sigImg = await loadImageElement(doc.signatureDataUrl);
        const ratio = Math.min(sigBlockW / sigImg.naturalWidth, 118 / sigImg.naturalHeight);
        const drawW = Math.round(sigImg.naturalWidth * ratio);
        const drawH = Math.round(sigImg.naturalHeight * ratio);
        page.ctx.drawImage(sigImg, sigX, y, drawW, drawH);
        y += 126;
      } catch {
        y += 42;
      }
    } else {
      y += 32;
    }

    page.ctx.strokeStyle = '#94a3b8';
    page.ctx.lineWidth = 2;
    page.ctx.beginPath();
    page.ctx.moveTo(sigX, y);
    page.ctx.lineTo(sigX + sigBlockW, y);
    page.ctx.stroke();
    y += 12;

    page.ctx.font = `600 ${Math.round(bodyFontSize * 0.9)}px ${fontCss}`;
    page.ctx.fillStyle = '#334155';
    page.ctx.textAlign = 'left';
    page.ctx.textBaseline = 'top';
    for (const line of labelLines) {
      page.ctx.fillText(line, sigX, y);
      y += Math.round(bodyFontSize * 1.28);
    }
  }

  // Footers & page numbers
  pages.forEach((p, idx) => {
    drawFooter(p.ctx, doc, p.contentX, p.contentW, idx, pages.length);
  });

  return pages.map((p) => p.canvas);
}

/**
 * Exports an A4 document cleanly to compact crisp A4 PDF, High-Res PNG, JPG, or TXT.
 */
export async function exportA4Document(
  doc: A4DocumentState,
  format: A4ExportFormat
): Promise<{ blob: Blob; ext: string; pages: number }> {
  if (format === 'txt') {
    const txt = documentToPlainText(doc);
    return {
      blob: new Blob([txt], { type: 'text/plain;charset=utf-8' }),
      ext: 'txt',
      pages: 1,
    };
  }

  const canvases = await renderA4DocumentPages(doc);

  if (format === 'png') {
    return {
      blob: await canvasToBlob(canvases[0], 'png'),
      ext: 'png',
      pages: canvases.length,
    };
  }

  if (format === 'jpg') {
    return {
      blob: await canvasToBlob(canvases[0], 'jpeg', 0.92),
      ext: 'jpg',
      pages: canvases.length,
    };
  }

  // Compact crisp A4 PDF (multi-page supported, JPEG 0.91 + FAST compression prevents bloat)
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  canvases.forEach((canvas, idx) => {
    if (idx > 0) pdf.addPage('a4', 'portrait');
    const dataUrl = canvas.toDataURL('image/jpeg', 0.91);
    pdf.addImage(dataUrl, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
  });

  return {
    blob: pdf.output('blob'),
    ext: 'pdf',
    pages: canvases.length,
  };
}
