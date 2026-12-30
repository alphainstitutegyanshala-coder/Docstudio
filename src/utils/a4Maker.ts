export type A4TemplateId = 'blank' | 'letter' | 'invoice' | 'biodata';
export type A4FontId = 'sans' | 'serif' | 'mono' | 'devanagari';
export type A4Align = 'left' | 'center' | 'right' | 'justify';
export type A4MarginKey = 'compact' | 'normal' | 'wide';
export type A4ExportFormat = 'pdf' | 'png' | 'jpg' | 'txt';
export type A4HeadingSize = 'xl' | 'lg' | 'md';

export interface A4HeadingBlock {
  id: string;
  type: 'heading';
  text: string;
  size: A4HeadingSize;
  align?: A4Align;
  bold?: boolean;
}

export interface A4ParagraphBlock {
  id: string;
  type: 'paragraph';
  text: string;
  align?: A4Align;
  bold?: boolean;
}

export interface A4BulletsBlock {
  id: string;
  type: 'bullets';
  items: string[];
  align?: A4Align;
}

export interface A4TableBlock {
  id: string;
  type: 'table';
  headers: string[];
  rows: string[][];
  invoiceCalc?: boolean;
}

export interface A4DividerBlock {
  id: string;
  type: 'divider';
}

export type A4Block =
  | A4HeadingBlock
  | A4ParagraphBlock
  | A4BulletsBlock
  | A4TableBlock
  | A4DividerBlock;

export interface A4DocumentState {
  templateId: A4TemplateId;
  fileName: string;
  fontFamily: A4FontId;
  fontSize: number; // pt-like scale, 10–18
  textAlign: A4Align;
  margin: A4MarginKey;
  showBorder: boolean;
  accentColor: string;
  logoDataUrl: string | null;
  signatureDataUrl: string | null;
  signatureLabel: string;
  invoiceTaxPct: number;
  invoiceCurrency: string;
  footerNote: string;
  blocks: A4Block[];
}

export interface A4FontOption {
  id: A4FontId;
  label: string;
  shortLabel: string;
  cssFamily: string;
  sample: string;
}

export const A4_FONT_OPTIONS: readonly A4FontOption[] = [
  {
    id: 'sans',
    label: 'Clean Sans',
    shortLabel: 'Sans',
    cssFamily: '"Inter", system-ui, -apple-system, sans-serif',
    sample: 'Aa',
  },
  {
    id: 'serif',
    label: 'Classic Serif',
    shortLabel: 'Serif',
    cssFamily: '"Merriweather", Georgia, "Times New Roman", serif',
    sample: 'Aa',
  },
  {
    id: 'mono',
    label: 'Formal Mono',
    shortLabel: 'Mono',
    cssFamily: '"JetBrains Mono", ui-monospace, Menlo, monospace',
    sample: 'Aa',
  },
  {
    id: 'devanagari',
    label: 'Hindi / Devanagari',
    shortLabel: 'हिंदी / En',
    cssFamily: '"Noto Sans Devanagari", "Inter", system-ui, sans-serif',
    sample: 'अआ',
  },
];

export const A4_MARGIN_MM: Record<A4MarginKey, number> = {
  compact: 10,
  normal: 18,
  wide: 26,
};

export const A4_MARGIN_OPTIONS: readonly {
  id: A4MarginKey;
  label: string;
  mm: number;
}[] = [
  { id: 'compact', label: 'Compact', mm: 10 },
  { id: 'normal', label: 'Normal', mm: 18 },
  { id: 'wide', label: 'Wide', mm: 26 },
];

export const A4_TEMPLATE_META: readonly {
  id: A4TemplateId;
  label: string;
  subtitle: string;
}[] = [
  { id: 'blank', label: 'Blank A4', subtitle: 'Clean empty page' },
  { id: 'letter', label: 'Formal Letter', subtitle: 'Application & sign-off' },
  { id: 'invoice', label: 'Bill / Invoice', subtitle: 'Auto-calculating table' },
  { id: 'biodata', label: 'Biodata / Resume', subtitle: 'Details, skills & work' },
];

export const A4_ACCENT_COLORS: readonly { id: string; label: string; hex: string }[] = [
  { id: 'indigo', label: 'Indigo', hex: '#4338ca' },
  { id: 'amber', label: 'Amber Gold', hex: '#d97706' },
  { id: 'slate', label: 'Charcoal', hex: '#1e293b' },
  { id: 'emerald', label: 'Emerald', hex: '#059669' },
  { id: 'rose', label: 'Crimson', hex: '#be123c' },
];

export const A4_CURRENCIES: readonly string[] = ['₹', '$', '€', '£'];

let idCounter = 0;

export function makeBlockId(prefix = 'blk'): string {
  idCounter += 1;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

export function getFontCssFamily(fontId: A4FontId): string {
  return A4_FONT_OPTIONS.find((f) => f.id === fontId)?.cssFamily ?? A4_FONT_OPTIONS[0].cssFamily;
}

export function parseNumericValue(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[,₹$€£\s]/g, '');
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatMoney(value: number, currency = '₹'): string {
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency}${formatted}`;
}

export interface InvoiceTotals {
  rowTotals: number[];
  subtotal: number;
  taxPct: number;
  taxAmount: number;
  grandTotal: number;
}

/**
 * Calculates Qty (col 1) × Rate (col 2) for every row of an invoice table block.
 * Safely ignores invalid/blank inputs.
 */
export function computeInvoiceTotals(
  table: A4TableBlock,
  taxPct = 0
): InvoiceTotals {
  const clampedTax = Number.isFinite(taxPct) ? Math.min(100, Math.max(0, taxPct)) : 0;
  const rowTotals = table.rows.map((row) => {
    const qty = parseNumericValue(row[1]);
    const rate = parseNumericValue(row[2]);
    return Math.round(qty * rate * 100) / 100;
  });
  const subtotal = Math.round(rowTotals.reduce((acc, v) => acc + v, 0) * 100) / 100;
  const taxAmount = Math.round(subtotal * (clampedTax / 100) * 100) / 100;
  const grandTotal = Math.round((subtotal + taxAmount) * 100) / 100;
  return {
    rowTotals,
    subtotal,
    taxPct: clampedTax,
    taxAmount,
    grandTotal,
  };
}

/**
 * Keeps invoice row total column (col 3) synced whenever Qty or Rate changes.
 */
export function syncInvoiceTableRows(
  table: A4TableBlock,
  currency = '₹'
): A4TableBlock {
  if (!table.invoiceCalc) return table;
  const headers = [...table.headers];
  while (headers.length < 4) {
    headers.push(headers.length === 3 ? 'Total' : `Col ${headers.length + 1}`);
  }
  const rows = table.rows.map((row) => {
    const next = [...row];
    while (next.length < headers.length) next.push('');
    const qty = parseNumericValue(next[1]);
    const rate = parseNumericValue(next[2]);
    const total = Math.round(qty * rate * 100) / 100;
    next[3] = formatMoney(total, currency);
    return next;
  });
  return { ...table, headers, rows };
}

export function addTableRow(table: A4TableBlock, currency = '₹'): A4TableBlock {
  const colCount = Math.max(1, table.headers.length);
  const newRow = Array.from({ length: colCount }, (_, idx) => {
    if (table.invoiceCalc) {
      if (idx === 0) return 'New item';
      if (idx === 1) return '1';
      if (idx === 2) return '0';
      if (idx === 3) return formatMoney(0, currency);
    }
    return '';
  });
  const updated: A4TableBlock = { ...table, rows: [...table.rows, newRow] };
  return updated.invoiceCalc ? syncInvoiceTableRows(updated, currency) : updated;
}

export function removeTableRow(table: A4TableBlock, rowIndex: number): A4TableBlock {
  if (table.rows.length <= 1) return table;
  return {
    ...table,
    rows: table.rows.filter((_, idx) => idx !== rowIndex),
  };
}

export function addTableColumn(table: A4TableBlock): A4TableBlock {
  const newColName = `Col ${table.headers.length + 1}`;
  return {
    ...table,
    headers: [...table.headers, newColName],
    rows: table.rows.map((row) => [...row, '']),
  };
}

export function removeTableColumn(table: A4TableBlock, colIndex: number): A4TableBlock {
  const minCols = table.invoiceCalc ? 4 : 1;
  if (table.headers.length <= minCols) return table;
  if (table.invoiceCalc && colIndex < 4) return table;
  return {
    ...table,
    headers: table.headers.filter((_, idx) => idx !== colIndex),
    rows: table.rows.map((row) => row.filter((_, idx) => idx !== colIndex)),
  };
}

export function moveBlock(
  blocks: readonly A4Block[],
  index: number,
  direction: 'up' | 'down'
): A4Block[] {
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= blocks.length) return [...blocks];
  const next = [...blocks];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

export function createNewBlock(type: A4Block['type']): A4Block {
  switch (type) {
    case 'heading':
      return {
        id: makeBlockId('hd'),
        type: 'heading',
        text: 'Section Heading',
        size: 'lg',
        bold: true,
      };
    case 'paragraph':
      return {
        id: makeBlockId('pg'),
        type: 'paragraph',
        text: 'Write your paragraph text here.',
      };
    case 'bullets':
      return {
        id: makeBlockId('bl'),
        type: 'bullets',
        items: ['First point', 'Second point'],
      };
    case 'table':
      return {
        id: makeBlockId('tb'),
        type: 'table',
        headers: ['Column 1', 'Column 2', 'Column 3'],
        rows: [
          ['', '', ''],
          ['', '', ''],
        ],
      };
    case 'divider':
      return {
        id: makeBlockId('dv'),
        type: 'divider',
      };
  }
}

export function getTodayFormatted(): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function createTemplateDocument(templateId: A4TemplateId): A4DocumentState {
  const today = getTodayFormatted();

  switch (templateId) {
    case 'blank':
      return {
        templateId: 'blank',
        fileName: 'untitled-a4-document',
        fontFamily: 'sans',
        fontSize: 12,
        textAlign: 'left',
        margin: 'normal',
        showBorder: false,
        accentColor: '#4338ca',
        logoDataUrl: null,
        signatureDataUrl: null,
        signatureLabel: '',
        invoiceTaxPct: 0,
        invoiceCurrency: '₹',
        footerNote: '',
        blocks: [
          {
            id: makeBlockId('hd'),
            type: 'heading',
            text: 'Document Title',
            size: 'xl',
            bold: true,
          },
          {
            id: makeBlockId('pg'),
            type: 'paragraph',
            text: 'Start typing your content here. Use the toolbar below to add headings, paragraphs, bullet points, custom tables, a logo, or your digital signature.',
          },
        ],
      };

    case 'letter':
      return {
        templateId: 'letter',
        fileName: 'formal-application-letter',
        fontFamily: 'serif',
        fontSize: 11.5,
        textAlign: 'left',
        margin: 'normal',
        showBorder: false,
        accentColor: '#4338ca',
        logoDataUrl: null,
        signatureDataUrl: null,
        signatureLabel: 'Applicant Name\n+91 98765 43210',
        invoiceTaxPct: 0,
        invoiceCurrency: '₹',
        footerNote: 'Generated with DocStudio A4 Maker',
        blocks: [
          {
            id: makeBlockId('pg'),
            type: 'paragraph',
            text: `Date: ${today}`,
            align: 'right',
            bold: true,
          },
          {
            id: makeBlockId('pg'),
            type: 'paragraph',
            text: 'To,\nThe Principal / Branch Manager,\nOrganization Name,\nCity, State - PIN Code',
          },
          {
            id: makeBlockId('hd'),
            type: 'heading',
            text: 'Subject: Application for Leave / Official Request',
            size: 'md',
            bold: true,
          },
          {
            id: makeBlockId('dv'),
            type: 'divider',
          },
          {
            id: makeBlockId('pg'),
            type: 'paragraph',
            text: 'Respected Sir / Madam,',
          },
          {
            id: makeBlockId('pg'),
            type: 'paragraph',
            text: 'I am writing to respectfully submit this application requesting your kind approval regarding the matter mentioned above. I kindly request you to grant me permission from [Start Date] to [End Date] due to personal circumstances.',
            align: 'justify',
          },
          {
            id: makeBlockId('pg'),
            type: 'paragraph',
            text: 'I assure you that all pending responsibilities will be completed promptly upon my return. I would be truly grateful for your favorable consideration.',
            align: 'justify',
          },
          {
            id: makeBlockId('pg'),
            type: 'paragraph',
            text: 'Thanking you,\nYours sincerely,',
          },
        ],
      };

    case 'invoice': {
      const currency = '₹';
      const rawTable: A4TableBlock = {
        id: makeBlockId('tb'),
        type: 'table',
        invoiceCalc: true,
        headers: ['Item / Description', 'Qty', 'Rate', 'Total'],
        rows: [
          ['Website Design Package', '1', '12000', ''],
          ['Domain & Hosting (1 Year)', '1', '2500', ''],
          ['Logo & Brand Assets', '2', '1500', ''],
        ],
      };
      return {
        templateId: 'invoice',
        fileName: 'tax-invoice',
        fontFamily: 'sans',
        fontSize: 11.5,
        textAlign: 'left',
        margin: 'normal',
        showBorder: true,
        accentColor: '#d97706',
        logoDataUrl: null,
        signatureDataUrl: null,
        signatureLabel: 'Authorized Signatory',
        invoiceTaxPct: 18,
        invoiceCurrency: currency,
        footerNote: 'Thank you for your business! Please retain this invoice for your records.',
        blocks: [
          {
            id: makeBlockId('hd'),
            type: 'heading',
            text: 'SUNRISE DIGITAL STUDIO',
            size: 'xl',
            bold: true,
          },
          {
            id: makeBlockId('pg'),
            type: 'paragraph',
            text: '14 Market Road, Civil Lines, Jaipur • Phone: +91 98765 43210 • GSTIN: 08ABCDE1234F1Z5',
          },
          {
            id: makeBlockId('dv'),
            type: 'divider',
          },
          {
            id: makeBlockId('table-meta'),
            type: 'table',
            headers: ['Bill To (Customer)', 'Invoice Details'],
            rows: [
              ['Rohan Sharma\n42 Park Avenue, Delhi\n+91 91234 56789', `Invoice No: INV-2026-042\nDate: ${today}\nPayment: UPI / Bank`],
            ],
          },
          syncInvoiceTableRows(rawTable, currency),
          {
            id: makeBlockId('pg'),
            type: 'paragraph',
            text: 'Terms: Payment due within 7 days of invoice date. Goods/services once delivered are non-refundable.',
          },
        ],
      };
    }

    case 'biodata':
      return {
        templateId: 'biodata',
        fileName: 'biodata-resume',
        fontFamily: 'sans',
        fontSize: 11,
        textAlign: 'left',
        margin: 'normal',
        showBorder: true,
        accentColor: '#4338ca',
        logoDataUrl: null,
        signatureDataUrl: null,
        signatureLabel: 'Place: Jaipur   |   Signature',
        invoiceTaxPct: 0,
        invoiceCurrency: '₹',
        footerNote: 'I hereby declare that the information provided above is true to the best of my knowledge.',
        blocks: [
          {
            id: makeBlockId('hd'),
            type: 'heading',
            text: 'PRIYA VERMA',
            size: 'xl',
            align: 'center',
            bold: true,
          },
          {
            id: makeBlockId('pg'),
            type: 'paragraph',
            text: 'priya.verma@email.com  •  +91 98765 43210  •  Jaipur, Rajasthan',
            align: 'center',
          },
          {
            id: makeBlockId('dv'),
            type: 'divider',
          },
          {
            id: makeBlockId('hd'),
            type: 'heading',
            text: 'Personal Details',
            size: 'md',
            bold: true,
          },
          {
            id: makeBlockId('tb'),
            type: 'table',
            headers: ['Field', 'Details'],
            rows: [
              ['Date of Birth', '14 August 1998'],
              ['Nationality', 'Indian'],
              ['Languages Known', 'English, Hindi'],
              ['Address', '128 Shanti Nagar, Jaipur, Rajasthan'],
            ],
          },
          {
            id: makeBlockId('hd'),
            type: 'heading',
            text: 'Education',
            size: 'md',
            bold: true,
          },
          {
            id: makeBlockId('tb-edu'),
            type: 'table',
            headers: ['Qualification', 'Institution', 'Year', 'Score'],
            rows: [
              ['B.Tech (Computer Science)', 'Rajasthan Technical University', '2020', '8.6 CGPA'],
              ['Senior Secondary (XII)', 'CBSE Board', '2016', '91%'],
            ],
          },
          {
            id: makeBlockId('hd'),
            type: 'heading',
            text: 'Key Skills',
            size: 'md',
            bold: true,
          },
          {
            id: makeBlockId('bl'),
            type: 'bullets',
            items: [
              'Office Productivity: Microsoft Word, Excel, PowerPoint, Google Workspace',
              'Web & Design: HTML, CSS, JavaScript, React, Canva, Adobe Photoshop',
              'Strong communication, documentation, and team coordination skills',
            ],
          },
          {
            id: makeBlockId('hd'),
            type: 'heading',
            text: 'Work Experience',
            size: 'md',
            bold: true,
          },
          {
            id: makeBlockId('pg-exp'),
            type: 'paragraph',
            text: 'Executive Assistant — Zenith Solutions Pvt. Ltd. (2021 – Present)\nManaged client correspondence, prepared monthly billing reports, coordinated scheduling, and streamlined office documentation.',
          },
        ],
      };
  }
}

/**
 * Converts an A4DocumentState cleanly to UTF-8 plain text for .txt export.
 */
export function documentToPlainText(doc: A4DocumentState): string {
  const lines: string[] = [];

  for (const block of doc.blocks) {
    if (block.type === 'heading') {
      lines.push(block.text.trim());
      lines.push('='.repeat(Math.min(48, Math.max(8, block.text.trim().length))));
      lines.push('');
    } else if (block.type === 'paragraph') {
      lines.push(block.text.trim());
      lines.push('');
    } else if (block.type === 'bullets') {
      for (const item of block.items) {
        if (item.trim()) lines.push(`• ${item.trim()}`);
      }
      lines.push('');
    } else if (block.type === 'divider') {
      lines.push('------------------------------------------------');
      lines.push('');
    } else if (block.type === 'table') {
      const synced = block.invoiceCalc ? syncInvoiceTableRows(block, doc.invoiceCurrency) : block;
      lines.push(synced.headers.join(' | '));
      lines.push('-'.repeat(Math.min(60, synced.headers.join(' | ').length)));
      for (const row of synced.rows) {
        lines.push(row.map((c) => c.replace(/\n/g, ' ')).join(' | '));
      }
      if (synced.invoiceCalc) {
        const totals = computeInvoiceTotals(synced, doc.invoiceTaxPct);
        lines.push('');
        lines.push(`Subtotal: ${formatMoney(totals.subtotal, doc.invoiceCurrency)}`);
        if (totals.taxPct > 0) {
          lines.push(`Tax (${totals.taxPct}%): ${formatMoney(totals.taxAmount, doc.invoiceCurrency)}`);
        }
        lines.push(`Grand Total: ${formatMoney(totals.grandTotal, doc.invoiceCurrency)}`);
      }
      lines.push('');
    }
  }

  if (doc.signatureLabel.trim()) {
    lines.push('');
    lines.push(doc.signatureLabel.trim());
  }

  if (doc.footerNote.trim()) {
    lines.push('');
    lines.push(doc.footerNote.trim());
  }

  return lines.join('\n').trim() + '\n';
}
