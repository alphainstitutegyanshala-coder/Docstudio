import { Columns, Plus, Rows, Trash2, X } from 'lucide-react';
import { useEffect, useRef, type TextareaHTMLAttributes } from 'react';
import {
  A4_CURRENCIES,
  A4_MARGIN_MM,
  addTableColumn,
  addTableRow,
  computeInvoiceTotals,
  formatMoney,
  getFontCssFamily,
  removeTableColumn,
  removeTableRow,
  syncInvoiceTableRows,
  type A4Block,
  type A4DocumentState,
} from '../../utils/a4Maker';

interface A4InlineSheetProps {
  doc: A4DocumentState;
  onUpdateBlock: (blockId: string, updater: (prev: A4Block) => A4Block) => void;
  onCurrencyChange: (currency: string) => void;
  onTaxChange: (taxPct: number) => void;
  onUpdateSignatureLabel: (label: string) => void;
  onUpdateFooterNote: (note: string) => void;
  onTapLogo: () => void;
  onTapSignature: () => void;
}

interface AutoTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  value: string;
  recalcKey?: unknown;
}

function AutoTextarea({ value, recalcKey, className = '', style, ...rest }: AutoTextareaProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let rafId: number | null = null;
    let lastWidth = -1;
    let cancelled = false;

    const resize = () => {
      if (cancelled || el.offsetParent === null) return;
      const prevHeight = el.style.height;
      el.style.height = 'auto';
      const target = el.scrollHeight > 0 ? `${el.scrollHeight + 2}px` : prevHeight;
      if (target && el.style.height !== target) {
        el.style.height = target;
      }
      lastWidth = el.clientWidth;
    };

    const scheduleResize = () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        resize();
      });
    };

    resize();

    if (document.fonts && typeof document.fonts.ready?.then === 'function') {
      document.fonts.ready.then(() => {
        if (!cancelled) scheduleResize();
      });
    }

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        cancelled = true;
        if (rafId !== null) window.cancelAnimationFrame(rafId);
      };
    }

    // Track width changes only and defer to rAF to prevent ResizeObserver loop warnings
    const ro = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect.width ?? el.clientWidth;
      if (nextWidth > 0 && Math.abs(nextWidth - lastWidth) > 0.5) {
        lastWidth = nextWidth;
        scheduleResize();
      }
    });
    ro.observe(el);

    return () => {
      cancelled = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [value, recalcKey]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      className={`block w-full resize-none overflow-hidden bg-transparent focus:outline-none ${className}`}
      style={style}
      {...rest}
    />
  );
}

/**
 * Full-width, distraction-free inline editable A4 paper canvas.
 * Tap directly on headings, paragraphs, bullets, tables, or sign-off to type.
 */
export function A4InlineSheet({
  doc,
  onUpdateBlock,
  onCurrencyChange,
  onTaxChange,
  onUpdateSignatureLabel,
  onUpdateFooterNote,
  onTapLogo,
  onTapSignature,
}: A4InlineSheetProps) {
  const fontCss = getFontCssFamily(doc.fontFamily);
  const marginPct = Math.max(4, Math.min(10, (A4_MARGIN_MM[doc.margin] / 210) * 100 * 0.85));
  const layoutKey = `${doc.templateId}-${doc.fontFamily}-${doc.fontSize}-${doc.textAlign}-${doc.margin}-${doc.showBorder}`;

  return (
    <article
      data-testid="a4-inline-sheet"
      aria-label="Editable A4 document canvas"
      className="relative mx-auto flex min-h-[calc(100dvh-130px)] w-full max-w-[780px] flex-col rounded-lg bg-white text-slate-900 shadow-[0_14px_40px_-14px_rgba(15,23,42,0.34)] ring-1 ring-slate-200/90 sm:min-h-[840px]"
      style={{ fontFamily: fontCss }}
    >
      <div
        aria-hidden="true"
        className="h-[5px] w-full shrink-0 rounded-t-lg"
        style={{ backgroundColor: doc.accentColor }}
      />

      {doc.showBorder ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-sm"
          style={{
            inset: `${Math.max(10, marginPct * 2.2)}px`,
            border: `2px solid ${doc.accentColor}`,
            boxShadow: 'inset 0 0 0 4px #ffffff, inset 0 0 0 5px #cbd5e1',
          }}
        />
      ) : null}

      <div
        className="flex flex-1 flex-col gap-3"
        style={{
          padding: `${marginPct + (doc.showBorder ? 2.5 : 0)}%`,
          fontSize: `${Math.max(13, Math.min(19, doc.fontSize * 1.12))}px`,
          lineHeight: 1.5,
          textAlign: doc.textAlign,
        }}
      >
        {doc.logoDataUrl ? (
          <div
            className="mb-1 flex shrink-0"
            style={{
              justifyContent:
                doc.textAlign === 'center'
                  ? 'center'
                  : doc.textAlign === 'right'
                    ? 'flex-end'
                    : 'flex-start',
            }}
          >
            <button
              type="button"
              onClick={onTapLogo}
              title="Tap to change logo"
              className="rounded-lg p-1 transition-colors hover:bg-slate-100/80 focus:outline-none focus:ring-2 focus:ring-indigo-400/50 cursor-pointer"
            >
              <img
                src={doc.logoDataUrl}
                alt="Document logo"
                className="max-h-14 max-w-[160px] object-contain"
              />
            </button>
          </div>
        ) : null}

        <div className="flex flex-1 flex-col gap-2.5">
          {doc.blocks.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-400">
              Tap <strong className="mx-1 text-slate-600">+ Insert</strong> below to add a heading, paragraph, list, or table.
            </div>
          ) : null}

          {doc.blocks.map((block) => {
            if (block.type === 'heading') {
              const sizeScale =
                block.size === 'xl' ? 1.52 : block.size === 'lg' ? 1.24 : 1.06;
              return (
                <AutoTextarea
                  key={block.id}
                  recalcKey={layoutKey}
                  data-testid={`inline-heading-${block.id}`}
                  value={block.text}
                  placeholder={block.size === 'xl' ? 'Document title…' : 'Section heading…'}
                  onChange={(e) =>
                    onUpdateBlock(block.id, (b) =>
                      b.type === 'heading' ? { ...b, text: e.target.value } : b
                    )
                  }
                  className="rounded-md px-1 py-0.5 leading-tight transition-colors placeholder:text-slate-300 focus:bg-indigo-50/45 focus:ring-1 focus:ring-indigo-300/80"
                  style={{
                    fontSize: `${sizeScale}em`,
                    fontWeight: block.bold === false ? 600 : 700,
                    textAlign: block.align ?? doc.textAlign,
                    color: block.size === 'xl' ? doc.accentColor : '#0f172a',
                  }}
                />
              );
            }

            if (block.type === 'paragraph') {
              return (
                <AutoTextarea
                  key={block.id}
                  recalcKey={layoutKey}
                  data-testid={`inline-paragraph-${block.id}`}
                  value={block.text}
                  placeholder="Tap here to start typing…"
                  onChange={(e) =>
                    onUpdateBlock(block.id, (b) =>
                      b.type === 'paragraph' ? { ...b, text: e.target.value } : b
                    )
                  }
                  className="rounded-md px-1 py-0.5 text-slate-800 transition-colors placeholder:text-slate-300 focus:bg-indigo-50/45 focus:ring-1 focus:ring-indigo-300/80"
                  style={{
                    fontWeight: block.bold ? 700 : 400,
                    textAlign: block.align ?? doc.textAlign,
                  }}
                />
              );
            }

            if (block.type === 'bullets') {
              return (
                <div key={block.id} className="space-y-1.5 pl-1">
                  {block.items.map((item, ii) => (
                    <div key={ii} className="group flex items-start gap-2">
                      <span
                        aria-hidden="true"
                        className="mt-[0.58em] h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: doc.accentColor }}
                      />
                      <AutoTextarea
                        value={item}
                        recalcKey={layoutKey}
                        placeholder="List item…"
                        onChange={(e) =>
                          onUpdateBlock(block.id, (b) =>
                            b.type === 'bullets'
                              ? {
                                  ...b,
                                  items: b.items.map((it, idx) =>
                                    idx === ii ? e.target.value : it
                                  ),
                                }
                              : b
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            onUpdateBlock(block.id, (b) => {
                              if (b.type !== 'bullets') return b;
                              const next = [...b.items];
                              next.splice(ii + 1, 0, '');
                              return { ...b, items: next };
                            });
                          }
                        }}
                        className="flex-1 rounded-md px-1 py-0.5 text-slate-800 transition-colors placeholder:text-slate-300 focus:bg-indigo-50/45 focus:ring-1 focus:ring-indigo-300/80"
                        style={{
                          textAlign:
                            (block.align ?? doc.textAlign) === 'justify'
                              ? 'left'
                              : (block.align ?? doc.textAlign),
                        }}
                      />
                      {block.items.length > 1 ? (
                        <button
                          type="button"
                          aria-label="Remove bullet item"
                          onClick={() =>
                            onUpdateBlock(block.id, (b) =>
                              b.type === 'bullets'
                                ? { ...b, items: b.items.filter((_, idx) => idx !== ii) }
                                : b
                            )
                          }
                          className="mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-300 hover:bg-rose-50 hover:text-rose-500 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateBlock(block.id, (b) =>
                        b.type === 'bullets' ? { ...b, items: [...b.items, ''] } : b
                      )
                    }
                    className="ml-3.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-slate-400 hover:bg-slate-100 hover:text-indigo-600 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    Add item
                  </button>
                </div>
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

            const table = block.invoiceCalc
              ? syncInvoiceTableRows(block, doc.invoiceCurrency)
              : block;
            const invoiceTotals = table.invoiceCalc
              ? computeInvoiceTotals(table, doc.invoiceTaxPct)
              : null;

            return (
              <div key={block.id} className="my-1 w-full space-y-2">
                <div className="w-full overflow-x-auto rounded-sm">
                  <table className="w-full table-fixed border-collapse text-[10px] sm:text-[0.88em]">
                    {table.invoiceCalc && table.headers.length === 4 ? (
                      <colgroup>
                        <col style={{ width: '36%' }} />
                        <col style={{ width: '12%' }} />
                        <col style={{ width: '19%' }} />
                        <col style={{ width: '26%' }} />
                        <col style={{ width: '7%' }} />
                      </colgroup>
                    ) : (
                      <colgroup>
                        {table.headers.map((_, ci) => (
                          <col
                            key={ci}
                            style={{ width: `${92 / Math.max(1, table.headers.length)}%` }}
                          />
                        ))}
                        <col style={{ width: '8%' }} />
                      </colgroup>
                    )}
                    <thead>
                      <tr style={{ backgroundColor: doc.accentColor }}>
                        {table.headers.map((header, ci) => (
                          <th
                            key={ci}
                            className="border border-transparent px-1 py-1.5 sm:px-1.5 font-bold text-white"
                          >
                            <div className="flex items-center gap-0.5">
                              <input
                                type="text"
                                value={header}
                                onChange={(e) =>
                                  onUpdateBlock(block.id, (b) =>
                                    b.type === 'table'
                                      ? {
                                          ...b,
                                          headers: b.headers.map((h, idx) =>
                                            idx === ci ? e.target.value : h
                                          ),
                                        }
                                      : b
                                  )
                                }
                                className={`w-full min-w-0 bg-transparent px-0.5 py-0.5 text-white placeholder:text-white/60 focus:rounded focus:bg-white/15 focus:outline-none ${
                                  table.invoiceCalc && ci >= 1 && ci <= 3
                                    ? 'text-right'
                                    : 'text-left'
                                }`}
                              />
                              {table.headers.length > (table.invoiceCalc ? 4 : 1) &&
                              !(table.invoiceCalc && ci < 4) ? (
                                <button
                                  type="button"
                                  aria-label="Remove column"
                                  onClick={() =>
                                    onUpdateBlock(block.id, (b) =>
                                      b.type === 'table' ? removeTableColumn(b, ci) : b
                                    )
                                  }
                                  className="shrink-0 text-white/75 hover:text-white cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              ) : null}
                            </div>
                          </th>
                        ))}
                        <th className="bg-white/15 px-0.5" aria-label="Row actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {table.rows.map((row, ri) => (
                        <tr
                          key={ri}
                          className={ri % 2 === 1 ? 'bg-slate-50/90' : 'bg-white'}
                        >
                          {table.headers.map((_, ci) => {
                            const isComputedTotal = Boolean(table.invoiceCalc && ci === 3);
                            return (
                              <td
                                key={ci}
                                className="border border-slate-300 p-0.5 align-top"
                              >
                                {isComputedTotal ? (
                                  <span className="block whitespace-nowrap px-1 py-1 text-right text-[9.5px] sm:text-[1em] font-bold tabular-nums text-slate-900">
                                    {row[ci]}
                                  </span>
                                ) : (
                                  <AutoTextarea
                                    value={row[ci] ?? ''}
                                    recalcKey={layoutKey}
                                    data-testid={
                                      table.invoiceCalc ? `inv-cell-${ri}-${ci}` : undefined
                                    }
                                    onChange={(e) =>
                                      onUpdateBlock(block.id, (b) => {
                                        if (b.type !== 'table') return b;
                                        const nextRows = b.rows.map((r, rIdx) =>
                                          rIdx === ri
                                            ? r.map((c, cIdx) =>
                                                cIdx === ci ? e.target.value : c
                                              )
                                            : r
                                        );
                                        const updated = { ...b, rows: nextRows };
                                        return updated.invoiceCalc
                                          ? syncInvoiceTableRows(updated, doc.invoiceCurrency)
                                          : updated;
                                      })
                                    }
                                    className={`w-full min-w-0 rounded px-1 py-1 leading-snug text-slate-900 focus:bg-indigo-50/60 focus:ring-1 focus:ring-indigo-400/70 ${
                                      table.invoiceCalc && (ci === 1 || ci === 2)
                                        ? 'text-right tabular-nums'
                                        : 'text-left'
                                    }`}
                                  />
                                )}
                              </td>
                            );
                          })}
                          <td className="border border-slate-200 p-0 text-center align-middle">
                            <button
                              type="button"
                              aria-label="Delete row"
                              disabled={table.rows.length <= 1}
                              onClick={() =>
                                onUpdateBlock(block.id, (b) =>
                                  b.type === 'table' ? removeTableRow(b, ri) : b
                                )
                              }
                              className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-rose-50 hover:text-rose-500 disabled:opacity-25 cursor-pointer"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={table.invoiceCalc ? 'inv-add-row-btn' : undefined}
                      onClick={() =>
                        onUpdateBlock(block.id, (b) =>
                          b.type === 'table' ? addTableRow(b, doc.invoiceCurrency) : b
                        )
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 font-semibold text-slate-600 hover:border-indigo-300 hover:text-indigo-700 cursor-pointer"
                    >
                      <Rows className="h-3 w-3" />
                      + Row
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateBlock(block.id, (b) =>
                          b.type === 'table' ? addTableColumn(b) : b
                        )
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 font-semibold text-slate-600 hover:border-indigo-300 hover:text-indigo-700 cursor-pointer"
                    >
                      <Columns className="h-3 w-3" />
                      + Col
                    </button>
                  </div>

                  {table.invoiceCalc ? (
                    <div className="flex items-center gap-1.5">
                      {A4_CURRENCIES.map((cur) => (
                        <button
                          key={cur}
                          type="button"
                          onClick={() => onCurrencyChange(cur)}
                          className={`h-6 w-6 rounded text-[11px] font-bold cursor-pointer ${
                            doc.invoiceCurrency === cur
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {cur}
                        </button>
                      ))}
                      <label className="ml-1 inline-flex items-center gap-1 font-semibold text-slate-600">
                        Tax%
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={doc.invoiceTaxPct}
                          onChange={(e) =>
                            onTaxChange(
                              Math.min(100, Math.max(0, Number(e.target.value) || 0))
                            )
                          }
                          className="h-6 w-11 rounded border border-slate-300 bg-white px-1 text-right font-mono text-[11px] text-slate-900 focus:border-indigo-500 focus:outline-none"
                        />
                      </label>
                    </div>
                  ) : null}
                </div>

                {invoiceTotals ? (
                  <div className="ml-auto w-full max-w-[235px] rounded border border-slate-300 bg-slate-50/90 px-3 py-2 text-[0.9em]">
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
                      <span className="tabular-nums" data-testid="editor-grand-total">
                        {formatMoney(invoiceTotals.grandTotal, doc.invoiceCurrency)}
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        <div
          className={`mt-6 flex shrink-0 flex-col ${
            doc.templateId === 'invoice' || doc.templateId === 'biodata'
              ? 'ml-auto items-start'
              : 'mr-auto items-start'
          }`}
          style={{ width: '52%', maxWidth: '240px' }}
        >
          {doc.signatureDataUrl ? (
            <button
              type="button"
              onClick={onTapSignature}
              title="Tap to redraw signature"
              className="mb-1 rounded-md p-0.5 hover:bg-slate-100 cursor-pointer"
            >
              <img
                src={doc.signatureDataUrl}
                alt="Digital signature"
                className="max-h-12 max-w-full object-contain"
              />
            </button>
          ) : null}
          <AutoTextarea
            value={doc.signatureLabel}
            recalcKey={layoutKey}
            onChange={(e) => onUpdateSignatureLabel(e.target.value)}
            placeholder="Sign-off / Name…"
            className={`w-full border-t pt-1 text-[0.86em] font-semibold text-slate-700 placeholder:text-slate-300 focus:bg-indigo-50/45 ${
              doc.signatureDataUrl || doc.signatureLabel.trim()
                ? 'border-slate-400'
                : 'border-dashed border-slate-200'
            }`}
          />
        </div>

        <input
          type="text"
          value={doc.footerNote}
          onChange={(e) => onUpdateFooterNote(e.target.value)}
          placeholder="Tap to add footer note…"
          className="mt-3 w-full shrink-0 rounded bg-transparent px-1 py-0.5 text-[0.76em] text-slate-500 placeholder:text-slate-300 focus:bg-indigo-50/45 focus:outline-none focus:ring-1 focus:ring-indigo-300/70"
        />
      </div>
    </article>
  );
}
