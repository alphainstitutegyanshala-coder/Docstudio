import {
  A4_MARGIN_MM,
  computeInvoiceTotals,
  formatMoney,
  getFontCssFamily,
  syncInvoiceTableRows,
  type A4DocumentState,
} from '../../utils/a4Maker';

interface A4PreviewSheetProps {
  doc: A4DocumentState;
  compact?: boolean;
}

/**
 * Pure white live A4 preview sheet (210 × 297 aspect ratio) matching the
 * 200 DPI Canvas/PDF exporter faithfully across fonts (including Devanagari).
 */
export function A4PreviewSheet({ doc, compact = false }: A4PreviewSheetProps) {
  const fontCss = getFontCssFamily(doc.fontFamily);
  const marginPct = (A4_MARGIN_MM[doc.margin] / 210) * 100;
  // Scale body font proportionally to sheet width so mobile & desktop stay readable
  const baseFontSize = compact
    ? `${doc.fontSize * 0.056}rem`
    : `clamp(9px, ${doc.fontSize * 0.21}vw, ${doc.fontSize * 0.072}rem)`;

  return (
    <div
      data-testid="a4-live-sheet"
      className="relative mx-auto w-full max-w-[680px] min-h-[480px] sm:aspect-[210/297] rounded-lg bg-white text-slate-900 shadow-[0_20px_50px_-16px_rgba(15,23,42,0.42)] ring-1 ring-slate-200/90"
      style={{ fontFamily: fontCss }}
    >
      {/* Top accent strip */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[5px] rounded-t-lg"
        style={{ backgroundColor: doc.accentColor }}
      />

      {/* Optional classic double page border */}
      {doc.showBorder ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-sm"
          style={{
            inset: `${Math.max(2.2, marginPct * 0.62)}%`,
            border: `2px solid ${doc.accentColor}`,
            boxShadow: 'inset 0 0 0 4px #ffffff, inset 0 0 0 5px #cbd5e1',
          }}
        />
      ) : null}

      {/* Inner A4 content area */}
      <div
        className="flex h-full w-full flex-col sm:overflow-y-auto"
        style={{
          padding: `${marginPct + (doc.showBorder ? 3.6 : 0)}%`,
          fontSize: baseFontSize,
          lineHeight: 1.48,
          textAlign: doc.textAlign,
        }}
      >
        {/* Optional Logo / Header image */}
        {doc.logoDataUrl ? (
          <div
            className="mb-3 flex shrink-0"
            style={{
              justifyContent:
                doc.textAlign === 'center'
                  ? 'center'
                  : doc.textAlign === 'right'
                    ? 'flex-end'
                    : 'flex-start',
            }}
          >
            <img
              src={doc.logoDataUrl}
              alt="Document logo"
              className="max-h-14 max-w-[36%] object-contain"
            />
          </div>
        ) : null}

        {/* Blocks */}
        <div className="flex flex-col gap-2.5 flex-1">
          {doc.blocks.map((block) => {
            if (block.type === 'heading') {
              const sizeScale =
                block.size === 'xl' ? 1.62 : block.size === 'lg' ? 1.28 : 1.08;
              return (
                <h3
                  key={block.id}
                  style={{
                    fontSize: `${sizeScale}em`,
                    lineHeight: 1.28,
                    fontWeight: block.bold === false ? 600 : 700,
                    textAlign: block.align ?? doc.textAlign,
                    color: block.size === 'xl' ? doc.accentColor : '#0f172a',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {block.text || ' '}
                </h3>
              );
            }

            if (block.type === 'paragraph') {
              return (
                <p
                  key={block.id}
                  style={{
                    fontWeight: block.bold ? 700 : 400,
                    textAlign: block.align ?? doc.textAlign,
                    color: '#1e293b',
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {block.text}
                </p>
              );
            }

            if (block.type === 'bullets') {
              return (
                <ul
                  key={block.id}
                  className="space-y-1 pl-4"
                  style={{
                    textAlign: (block.align ?? doc.textAlign) === 'justify' ? 'left' : (block.align ?? doc.textAlign),
                  }}
                >
                  {block.items
                    .filter((item) => item.trim().length > 0)
                    .map((item, idx) => (
                      <li key={idx} className="relative pl-1 text-slate-800">
                        <span
                          aria-hidden="true"
                          className="absolute -left-3.5 top-[0.55em] h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: doc.accentColor }}
                        />
                        {item}
                      </li>
                    ))}
                </ul>
              );
            }

            if (block.type === 'divider') {
              return (
                <hr
                  key={block.id}
                  className="my-1 border-0 border-t-2"
                  style={{ borderColor: doc.accentColor, opacity: 0.35 }}
                />
              );
            }

            // Table block (with optional live auto-calculating invoice totals)
            const table = block.invoiceCalc
              ? syncInvoiceTableRows(block, doc.invoiceCurrency)
              : block;
            const invoiceTotals = table.invoiceCalc
              ? computeInvoiceTotals(table, doc.invoiceTaxPct)
              : null;

            return (
              <div key={block.id} className="my-1 w-full">
                <table className="w-full border-collapse text-[0.9em]">
                  <thead>
                    <tr style={{ backgroundColor: doc.accentColor }}>
                      {table.headers.map((header, ci) => (
                        <th
                          key={ci}
                          className={`border border-transparent px-2 py-1.5 font-bold text-white ${
                            table.invoiceCalc && ci >= 1 && ci <= 3 ? 'text-right' : 'text-left'
                          }`}
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row, ri) => (
                      <tr key={ri} className={ri % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                        {table.headers.map((_, ci) => (
                          <td
                            key={ci}
                            className={`border border-slate-300 px-2 py-1.5 align-top whitespace-pre-wrap text-slate-900 ${
                              table.invoiceCalc && ci >= 1 && ci <= 3 ? 'text-right tabular-nums' : 'text-left'
                            } ${table.invoiceCalc && ci === 3 ? 'font-bold' : ''}`}
                          >
                            {row[ci] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>

                {invoiceTotals ? (
                  <div className="mt-2.5 ml-auto w-full max-w-[230px] rounded border border-slate-300 bg-slate-50 px-3 py-2 text-[0.92em]">
                    <div className="flex items-center justify-between text-slate-700">
                      <span>Subtotal</span>
                      <span className="tabular-nums font-medium">
                        {formatMoney(invoiceTotals.subtotal, doc.invoiceCurrency)}
                      </span>
                    </div>
                    {invoiceTotals.taxPct > 0 ? (
                      <div className="mt-0.5 flex items-center justify-between text-slate-700">
                        <span>Tax ({invoiceTotals.taxPct}%)</span>
                        <span className="tabular-nums font-medium">
                          {formatMoney(invoiceTotals.taxAmount, doc.invoiceCurrency)}
                        </span>
                      </div>
                    ) : null}
                    <div
                      className="mt-1.5 flex items-center justify-between border-t border-slate-300 pt-1.5 font-bold"
                      style={{ color: doc.accentColor }}
                    >
                      <span>Grand Total</span>
                      <span className="tabular-nums" data-testid="preview-grand-total">
                        {formatMoney(invoiceTotals.grandTotal, doc.invoiceCurrency)}
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Digital signature area */}
        {doc.signatureDataUrl || doc.signatureLabel.trim() ? (
          <div
            className={`mt-5 flex shrink-0 flex-col ${
              doc.templateId === 'invoice' || doc.templateId === 'biodata'
                ? 'ml-auto items-start'
                : 'mr-auto items-start'
            }`}
            style={{ width: '44%' }}
          >
            {doc.signatureDataUrl ? (
              <img
                src={doc.signatureDataUrl}
                alt="Digital signature"
                className="mb-1 max-h-12 max-w-full object-contain"
              />
            ) : (
              <div className="h-6" />
            )}
            <div className="w-full border-t border-slate-400 pt-1 text-[0.88em] font-semibold text-slate-700 whitespace-pre-wrap">
              {doc.signatureLabel}
            </div>
          </div>
        ) : null}

        {/* Footer note */}
        {doc.footerNote.trim() ? (
          <div className="mt-4 shrink-0 pt-2 text-[0.78em] text-slate-500">
            {doc.footerNote}
          </div>
        ) : null}
      </div>
    </div>
  );
}
