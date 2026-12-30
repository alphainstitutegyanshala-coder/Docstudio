import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Download,
  Eye,
  Heading,
  ImagePlus,
  KeyboardOff,
  Layers,
  LayoutTemplate,
  List,
  Minus,
  PenTool,
  Plus,
  Table2,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useStudioChrome } from '../../context/StudioChromeContext';
import { exportA4Document } from '../../utils/a4CanvasExport';
import {
  A4_ACCENT_COLORS,
  A4_FONT_OPTIONS,
  A4_MARGIN_OPTIONS,
  A4_TEMPLATE_META,
  createNewBlock,
  createTemplateDocument,
  moveBlock,
  syncInvoiceTableRows,
  type A4Align,
  type A4Block,
  type A4DocumentState,
  type A4ExportFormat,
  type A4HeadingSize,
  type A4TemplateId,
} from '../../utils/a4Maker';
import { formatFileSize, sanitizeFileName } from '../../utils/docMath';
import { triggerBlobDownload } from '../../utils/imageIo';
import { A4InlineSheet } from './A4InlineSheet';
import { A4PreviewSheet } from './A4PreviewSheet';
import { BottomSheet } from './BottomSheet';
import { SignaturePadModal } from './SignaturePadModal';

type ActiveSheet = 'templates' | 'insert' | 'style' | 'blocks' | 'export' | null;

const EXPORT_FORMATS: readonly {
  id: A4ExportFormat;
  label: string;
  sublabel: string;
}[] = [
  { id: 'pdf', label: 'A4 PDF', sublabel: 'Crisp & compact' },
  { id: 'png', label: 'PNG', sublabel: 'High-res 200 DPI' },
  { id: 'jpg', label: 'JPG', sublabel: 'Small photo file' },
  { id: 'txt', label: 'TXT', sublabel: 'Plain text' },
];

const ALIGN_BUTTONS: readonly { id: A4Align; label: string; icon: typeof AlignLeft }[] = [
  { id: 'left', label: 'Align left', icon: AlignLeft },
  { id: 'center', label: 'Align center', icon: AlignCenter },
  { id: 'right', label: 'Align right', icon: AlignRight },
  { id: 'justify', label: 'Justify', icon: AlignJustify },
];

function summarizeBlock(block: A4Block): string {
  if (block.type === 'heading') return block.text.trim() || 'Empty heading';
  if (block.type === 'paragraph') return block.text.trim().slice(0, 48) || 'Empty paragraph';
  if (block.type === 'bullets') {
    const first = block.items.find((i) => i.trim())?.trim();
    return first ? `${block.items.length} items — ${first.slice(0, 32)}` : `${block.items.length} bullets`;
  }
  if (block.type === 'divider') return 'Horizontal divider line';
  return block.invoiceCalc
    ? `Invoice table (${block.rows.length} rows)`
    : `Table (${block.rows.length}×${block.headers.length})`;
}

export function A4MakerTool() {
  const { activeToolId, onBackToStudio, setHideGlobalHeader } = useStudioChrome();

  const [doc, setDoc] = useState<A4DocumentState>(() => createTemplateDocument('invoice'));
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>(null);
  const [exportFormat, setExportFormat] = useState<A4ExportFormat>('pdf');
  const [isExporting, setIsExporting] = useState(false);
  const [isSignatureOpen, setIsSignatureOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeToolId === 'a4-maker') {
      setHideGlobalHeader(true);
    }
  }, [activeToolId, setHideGlobalHeader]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2600);
  };

  const handleBack = () => {
    setActiveSheet(null);
    setHideGlobalHeader(false);
    onBackToStudio();
  };

  const handleDoneDismiss = () => {
    setActiveSheet(null);
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      active.blur();
    }
  };

  const handleSelectTemplate = (templateId: A4TemplateId) => {
    setDoc(createTemplateDocument(templateId));
    setViewMode('edit');
    setActiveSheet(null);
    setErrorMessage(null);
    scrollAreaRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(`Loaded ${A4_TEMPLATE_META.find((t) => t.id === templateId)?.label ?? 'template'}`);
  };

  const updateBlock = (blockId: string, updater: (prev: A4Block) => A4Block) => {
    setDoc((prev) => ({
      ...prev,
      blocks: prev.blocks.map((b) => (b.id === blockId ? updater(b) : b)),
    }));
  };

  const handleDeleteBlock = (blockId: string) => {
    setDoc((prev) => ({
      ...prev,
      blocks: prev.blocks.filter((b) => b.id !== blockId),
    }));
    showToast('Block removed');
  };

  const handleMoveBlock = (index: number, direction: 'up' | 'down') => {
    setDoc((prev) => ({
      ...prev,
      blocks: moveBlock(prev.blocks, index, direction),
    }));
  };

  const handleAddBlock = (type: A4Block['type']) => {
    const created = createNewBlock(type);
    setDoc((prev) => ({
      ...prev,
      blocks: [...prev.blocks, created],
    }));
    setViewMode('edit');
    setActiveSheet(null);
    showToast(`Added ${type}`);
    window.setTimeout(() => {
      if (scrollAreaRef.current) {
        scrollAreaRef.current.scrollTo({
          top: scrollAreaRef.current.scrollHeight,
          behavior: 'smooth',
        });
      }
    }, 60);
  };

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        setDoc((prev) => ({ ...prev, logoDataUrl: dataUrl }));
        setActiveSheet(null);
        setViewMode('edit');
        showToast('Logo added');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCurrencyChange = (currency: string) => {
    setDoc((prev) => ({
      ...prev,
      invoiceCurrency: currency,
      blocks: prev.blocks.map((b) =>
        b.type === 'table' && b.invoiceCalc ? syncInvoiceTableRows(b, currency) : b
      ),
    }));
  };

  const handleDownload = async () => {
    if (isExporting) return;
    setIsExporting(true);
    setErrorMessage(null);
    try {
      const { blob, ext, pages } = await exportA4Document(doc, exportFormat);
      const outputName = sanitizeFileName(doc.fileName, 'a4-document', ext);
      triggerBlobDownload(blob, outputName);
      setActiveSheet(null);
      showToast(
        `${ext.toUpperCase()} saved (${formatFileSize(blob.size)}${
          pages > 1 && ext === 'pdf' ? `, ${pages} pages` : ''
        })`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Export failed. Please try again.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const toggleSheet = (sheet: Exclude<ActiveSheet, null>) => {
    setActiveSheet((prev) => (prev === sheet ? null : sheet));
  };

  return (
    <section
      aria-label="A4 Document & File Maker"
      data-testid="a4-editor-shell"
      className="flex h-dvh w-full flex-col overflow-hidden"
    >
      <input
        ref={logoInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleLogoUpload}
        className="sr-only"
      />

      {/* Compact Top Bar: 4 controls only */}
      <header
        data-testid="a4-topbar"
        className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-white/88 px-2.5 backdrop-blur-xl dark:border-white/12 dark:bg-[#0e1226]/90 sm:px-4"
      >
        <button
          type="button"
          onClick={handleBack}
          data-testid="a4-back-btn"
          aria-label="Back to Studio"
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-slate-200/90 bg-white/90 px-2.5 text-xs font-bold text-slate-800 transition-colors hover:bg-slate-100 dark:border-white/15 dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.14] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back</span>
        </button>

        <button
          type="button"
          data-testid="a4-open-templates"
          aria-expanded={activeSheet === 'templates'}
          onClick={() => toggleSheet('templates')}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition-colors cursor-pointer ${
            activeSheet === 'templates'
              ? 'border-amber-500 bg-amber-50 text-amber-900 dark:border-amber-400 dark:bg-amber-400/20 dark:text-amber-100'
              : 'border-slate-200/90 bg-white/90 text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-100 dark:hover:bg-white/[0.14]'
          }`}
        >
          <LayoutTemplate className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
          <span>Templates</span>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="a4-mode-toggle"
            aria-pressed={viewMode === 'preview'}
            aria-label={viewMode === 'preview' ? 'Switch to Edit Mode' : 'Print Preview'}
            title={viewMode === 'preview' ? 'Back to Editing' : 'Print Preview'}
            onClick={() => {
              setActiveSheet(null);
              setViewMode((m) => (m === 'edit' ? 'preview' : 'edit'));
            }}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
              viewMode === 'preview'
                ? 'border-indigo-500 bg-indigo-600 text-white shadow-sm'
                : 'border-slate-200/90 bg-white/90 text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-white/[0.08] dark:text-slate-100 dark:hover:bg-white/[0.14]'
            }`}
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="a4-open-export"
            onClick={() => toggleSheet('export')}
            className="studio-amber-indigo-btn inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-white cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export</span>
          </button>
        </div>
      </header>

      {/* Spacious A4 Paper Canvas */}
      <div
        ref={scrollAreaRef}
        data-testid="a4-canvas-viewport"
        className="relative flex-1 overflow-y-auto overscroll-contain bg-slate-200/60 px-2 py-2.5 dark:bg-[#070a18]/70 sm:px-6 sm:py-5"
      >
        {viewMode === 'preview' ? (
          <div className="mx-auto flex w-full max-w-[780px] flex-col items-center gap-2 pb-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Print Preview • A4 (210 × 297 mm)
            </span>
            <A4PreviewSheet doc={doc} />
          </div>
        ) : (
          <A4InlineSheet
            doc={doc}
            onUpdateBlock={updateBlock}
            onCurrencyChange={handleCurrencyChange}
            onTaxChange={(taxPct) =>
              setDoc((prev) => ({ ...prev, invoiceTaxPct: taxPct }))
            }
            onUpdateSignatureLabel={(label) =>
              setDoc((prev) => ({ ...prev, signatureLabel: label }))
            }
            onUpdateFooterNote={(note) =>
              setDoc((prev) => ({ ...prev, footerNote: note }))
            }
            onTapLogo={() => logoInputRef.current?.click()}
            onTapSignature={() => setIsSignatureOpen(true)}
          />
        )}
      </div>

      {/* Docked Bottom Editing Toolbar */}
      <nav
        aria-label="A4 editing toolbar"
        data-testid="a4-bottom-toolbar"
        className="shrink-0 border-t border-slate-200/85 bg-white/94 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-xl dark:border-white/12 dark:bg-[#0e1226]/95 sm:px-4"
      >
        <div className="mx-auto grid max-w-xl grid-cols-4 gap-1.5">
          <button
            type="button"
            data-testid="a4-toolbar-insert"
            aria-expanded={activeSheet === 'insert'}
            onClick={() => toggleSheet('insert')}
            className={`flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
              activeSheet === 'insert'
                ? 'bg-indigo-100 text-indigo-800 dark:bg-amber-400/20 dark:text-amber-200'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.08]'
            }`}
          >
            <Plus className="h-4.5 w-4.5" strokeWidth={2.4} aria-hidden="true" />
            <span>Insert</span>
          </button>

          <button
            type="button"
            data-testid="a4-toolbar-style"
            aria-expanded={activeSheet === 'style'}
            onClick={() => toggleSheet('style')}
            className={`flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
              activeSheet === 'style'
                ? 'bg-indigo-100 text-indigo-800 dark:bg-amber-400/20 dark:text-amber-200'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.08]'
            }`}
          >
            <span className="font-display text-[15px] font-extrabold leading-none">Aa</span>
            <span>Style</span>
          </button>

          <button
            type="button"
            data-testid="a4-toolbar-blocks"
            aria-expanded={activeSheet === 'blocks'}
            onClick={() => toggleSheet('blocks')}
            className={`flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
              activeSheet === 'blocks'
                ? 'bg-indigo-100 text-indigo-800 dark:bg-amber-400/20 dark:text-amber-200'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.08]'
            }`}
          >
            <Layers className="h-4.5 w-4.5" aria-hidden="true" />
            <span>Blocks</span>
          </button>

          <button
            type="button"
            data-testid="a4-toolbar-done"
            onClick={handleDoneDismiss}
            className="flex h-11 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-bold text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.08] cursor-pointer"
          >
            <KeyboardOff className="h-4.5 w-4.5" aria-hidden="true" />
            <span>Done</span>
          </button>
        </div>
      </nav>

      {toastMessage ? (
        <div
          role="status"
          data-testid="a4-toast"
          className="fixed bottom-[74px] left-1/2 z-40 inline-flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xl"
        >
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{toastMessage}</span>
        </div>
      ) : null}

      <BottomSheet
        isOpen={activeSheet === 'templates'}
        title="Quick Templates"
        subtitle="Switch document layout with one tap"
        testId="a4-sheet-templates"
        onClose={() => setActiveSheet(null)}
      >
        <div className="grid grid-cols-2 gap-2.5">
          {A4_TEMPLATE_META.map((tpl) => {
            const active = doc.templateId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                data-testid={`a4-template-${tpl.id}`}
                aria-pressed={active}
                onClick={() => handleSelectTemplate(tpl.id)}
                className={`flex flex-col items-start rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                  active
                    ? 'border-amber-500 bg-gradient-to-br from-amber-50 to-indigo-50 ring-1 ring-amber-400/60 dark:border-amber-400 dark:from-amber-500/15 dark:to-indigo-500/20'
                    : 'border-slate-200 bg-white hover:border-indigo-300 dark:border-white/12 dark:bg-white/[0.06] dark:hover:border-white/25'
                }`}
              >
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  {tpl.label}
                </span>
                <span className="mt-0.5 text-[11.5px] text-slate-500 dark:text-slate-300">
                  {tpl.subtitle}
                </span>
              </button>
            );
          })}
        </div>
      </BottomSheet>

      <BottomSheet
        isOpen={activeSheet === 'insert'}
        title="Insert into Document"
        subtitle="Add blocks, branding logo, or signature"
        testId="a4-sheet-insert"
        onClose={() => setActiveSheet(null)}
      >
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {[
            { type: 'heading' as const, label: 'Heading', icon: Heading },
            { type: 'paragraph' as const, label: 'Paragraph', icon: Type },
            { type: 'bullets' as const, label: 'Bullets', icon: List },
            { type: 'table' as const, label: 'Table', icon: Table2 },
            { type: 'divider' as const, label: 'Divider', icon: Minus },
          ].map(({ type, label, icon: Icon }) => (
            <button
              key={type}
              type="button"
              data-testid={`a4-add-${type}`}
              onClick={() => handleAddBlock(type)}
              className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 transition-colors hover:border-amber-400 hover:bg-amber-50 dark:border-white/12 dark:bg-white/[0.06] dark:text-white dark:hover:border-amber-400/50 dark:hover:bg-amber-400/10 cursor-pointer"
            >
              <Icon className="h-5 w-5 text-amber-500 dark:text-amber-300" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="mt-3.5 grid grid-cols-1 gap-2.5 border-t border-slate-200/80 pt-3.5 dark:border-white/10 sm:grid-cols-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="a4-insert-logo"
              onClick={() => logoInputRef.current?.click()}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 dark:border-white/15 dark:bg-white/[0.08] dark:text-white cursor-pointer"
            >
              <ImagePlus className="h-4 w-4 text-amber-500" />
              {doc.logoDataUrl ? 'Replace Logo' : 'Add Logo'}
            </button>
            {doc.logoDataUrl ? (
              <button
                type="button"
                aria-label="Remove logo"
                onClick={() => {
                  setDoc((prev) => ({ ...prev, logoDataUrl: null }));
                  showToast('Logo removed');
                }}
                className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-950/50 dark:text-rose-300 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="open-signature-btn"
              onClick={() => {
                setActiveSheet(null);
                setIsSignatureOpen(true);
              }}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-2xl border border-indigo-300 bg-indigo-50 px-3 text-xs font-bold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-400/35 dark:bg-indigo-500/15 dark:text-indigo-200 cursor-pointer"
            >
              <PenTool className="h-4 w-4" />
              {doc.signatureDataUrl ? 'Redraw Signature' : 'Digital Signature'}
            </button>
            {doc.signatureDataUrl ? (
              <button
                type="button"
                aria-label="Remove signature"
                onClick={() => {
                  setDoc((prev) => ({ ...prev, signatureDataUrl: null }));
                  showToast('Signature removed');
                }}
                className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-950/50 dark:text-rose-300 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        isOpen={activeSheet === 'style'}
        title="Page & Text Style"
        subtitle="Changes apply instantly to your A4 page"
        testId="a4-sheet-style"
        onClose={() => setActiveSheet(null)}
      >
        <div className="space-y-4">
          <div>
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Font Family
            </span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {A4_FONT_OPTIONS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  data-testid={`a4-font-${f.id}`}
                  aria-pressed={doc.fontFamily === f.id}
                  onClick={() => setDoc((prev) => ({ ...prev, fontFamily: f.id }))}
                  className={`rounded-xl border px-2.5 py-2.5 text-center transition-all cursor-pointer ${
                    doc.fontFamily === f.id
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-900 ring-1 ring-indigo-400/50 dark:border-amber-400 dark:bg-amber-400/15 dark:text-amber-100'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-200'
                  }`}
                >
                  <div
                    className="text-base font-bold leading-tight"
                    style={{ fontFamily: f.cssFamily }}
                  >
                    {f.sample}
                  </div>
                  <div className="mt-0.5 text-[10.5px] font-semibold">{f.shortLabel}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <span>Font Size</span>
              <span className="font-mono text-slate-900 dark:text-white">
                {doc.fontSize.toFixed(1)} pt
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                aria-label="Decrease font size"
                onClick={() =>
                  setDoc((prev) => ({
                    ...prev,
                    fontSize: Math.max(9.5, +(prev.fontSize - 0.5).toFixed(1)),
                  }))
                }
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-800 dark:border-white/15 dark:bg-white/[0.08] dark:text-white cursor-pointer"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                type="range"
                min={9.5}
                max={16}
                step={0.5}
                value={doc.fontSize}
                onChange={(e) =>
                  setDoc((prev) => ({ ...prev, fontSize: parseFloat(e.target.value) }))
                }
                className="studio-slider flex-1 bg-slate-200 dark:bg-white/15"
              />
              <button
                type="button"
                aria-label="Increase font size"
                onClick={() =>
                  setDoc((prev) => ({
                    ...prev,
                    fontSize: Math.min(16, +(prev.fontSize + 0.5).toFixed(1)),
                  }))
                }
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-800 dark:border-white/15 dark:bg-white/[0.08] dark:text-white cursor-pointer"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Text Alignment
            </span>
            <div className="grid grid-cols-4 gap-2">
              {ALIGN_BUTTONS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  aria-pressed={doc.textAlign === id}
                  onClick={() => setDoc((prev) => ({ ...prev, textAlign: id }))}
                  className={`inline-flex h-10 items-center justify-center rounded-xl border transition-all cursor-pointer ${
                    doc.textAlign === id
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-amber-400 dark:bg-amber-400/20 dark:text-amber-200'
                      : 'border-slate-200 bg-white text-slate-600 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-300'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Page Margins
            </span>
            <div className="grid grid-cols-3 gap-2">
              {A4_MARGIN_OPTIONS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={doc.margin === m.id}
                  onClick={() => setDoc((prev) => ({ ...prev, margin: m.id }))}
                  className={`h-10 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                    doc.margin === m.id
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-800 dark:border-amber-400 dark:bg-amber-400/20 dark:text-amber-100'
                      : 'border-slate-200 bg-white text-slate-700 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-200/80 dark:border-white/10">
            <label className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-800 dark:border-white/12 dark:bg-white/[0.06] dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={doc.showBorder}
                onChange={(e) =>
                  setDoc((prev) => ({ ...prev, showBorder: e.target.checked }))
                }
                className="h-4 w-4 accent-indigo-600"
              />
              Page Border
            </label>

            <div className="flex items-center gap-2">
              {A4_ACCENT_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-label={`Accent ${c.label}`}
                  onClick={() => setDoc((prev) => ({ ...prev, accentColor: c.hex }))}
                  className={`h-7 w-7 rounded-full border-2 transition-transform cursor-pointer ${
                    doc.accentColor === c.hex
                      ? 'scale-110 border-slate-900 dark:border-white'
                      : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>
          </div>
        </div>
      </BottomSheet>

      <BottomSheet
        isOpen={activeSheet === 'blocks'}
        title="Blocks & Reorder"
        subtitle={`${doc.blocks.length} section${doc.blocks.length === 1 ? '' : 's'} on this page`}
        testId="a4-sheet-blocks"
        onClose={() => setActiveSheet(null)}
      >
        {doc.blocks.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            No blocks yet. Open + Insert to add content.
          </p>
        ) : (
          <div className="space-y-2">
            {doc.blocks.map((block, index) => (
              <div
                key={block.id}
                className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-white/12 dark:bg-white/[0.06]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                      {block.type === 'table' && block.invoiceCalc ? 'Invoice Table' : block.type}
                    </span>
                    <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-100">
                      {summarizeBlock(block)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label="Move block up"
                      disabled={index === 0}
                      onClick={() => handleMoveBlock(index, 'up')}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 disabled:opacity-35 dark:border-white/12 dark:bg-white/[0.08] dark:text-slate-200 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Move block down"
                      disabled={index === doc.blocks.length - 1}
                      onClick={() => handleMoveBlock(index, 'down')}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 disabled:opacity-35 dark:border-white/12 dark:bg-white/[0.08] dark:text-slate-200 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Delete block"
                      onClick={() => handleDeleteBlock(block.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-950/50 dark:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {block.type === 'heading' ? (
                  <div className="flex items-center gap-1.5">
                    {(['xl', 'lg', 'md'] as A4HeadingSize[]).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() =>
                          updateBlock(block.id, (b) =>
                            b.type === 'heading' ? { ...b, size: sz } : b
                          )
                        }
                        className={`h-7 rounded-lg border px-2.5 text-[10.5px] font-bold uppercase cursor-pointer ${
                          block.size === sz
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-800 dark:border-amber-400 dark:bg-amber-400/20 dark:text-amber-100'
                            : 'border-slate-200 bg-white text-slate-600 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-300'
                        }`}
                      >
                        {sz === 'xl' ? 'Title' : sz === 'lg' ? 'H2' : 'H3'}
                      </button>
                    ))}
                  </div>
                ) : null}

                {block.type === 'paragraph' ? (
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        updateBlock(block.id, (b) =>
                          b.type === 'paragraph' ? { ...b, bold: !b.bold } : b
                        )
                      }
                      className={`h-7 rounded-lg border px-2.5 text-[10.5px] font-bold cursor-pointer ${
                        block.bold
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-800 dark:border-amber-400 dark:bg-amber-400/20 dark:text-amber-100'
                          : 'border-slate-200 bg-white text-slate-600 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-300'
                      }`}
                    >
                      B Bold
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </BottomSheet>

      <BottomSheet
        isOpen={activeSheet === 'export'}
        title="Export Document"
        subtitle="Choose a file name and output format"
        testId="a4-sheet-export"
        onClose={() => setActiveSheet(null)}
      >
        <div className="space-y-4">
          {errorMessage ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-200"
            >
              {errorMessage}
            </div>
          ) : null}

          <div>
            <label
              htmlFor="a4-export-filename"
              className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              File Name
            </label>
            <div className="flex items-center rounded-xl border border-slate-200 bg-white px-3 dark:border-white/15 dark:bg-white/[0.06]">
              <input
                id="a4-export-filename"
                type="text"
                value={doc.fileName}
                onChange={(e) => setDoc((prev) => ({ ...prev, fileName: e.target.value }))}
                className="h-11 flex-1 bg-transparent text-sm font-medium text-slate-900 focus:outline-none dark:text-white"
                placeholder="my-document"
              />
              <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                .{exportFormat}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {EXPORT_FORMATS.map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                data-testid={`a4-fmt-${fmt.id}`}
                aria-pressed={exportFormat === fmt.id}
                onClick={() => setExportFormat(fmt.id)}
                className={`rounded-xl border px-3 py-2.5 text-center transition-all cursor-pointer ${
                  exportFormat === fmt.id
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-900 ring-1 ring-indigo-400/50 dark:border-amber-400 dark:bg-amber-400/15 dark:text-amber-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-white/12 dark:bg-white/[0.06] dark:text-slate-200'
                }`}
              >
                <div className="text-xs font-bold">{fmt.label}</div>
                <div className="text-[10.5px] opacity-75">{fmt.sublabel}</div>
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={isExporting}
            data-testid="a4-download-btn"
            onClick={handleDownload}
            className="studio-amber-indigo-btn inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl px-5 text-sm font-bold text-white cursor-pointer disabled:opacity-60"
          >
            <Download className="h-4.5 w-4.5" aria-hidden="true" />
            {isExporting
              ? 'Creating file…'
              : `Download ${exportFormat === 'pdf' ? 'A4 PDF' : exportFormat.toUpperCase()}`}
          </button>
        </div>
      </BottomSheet>

      <SignaturePadModal
        isOpen={isSignatureOpen}
        onClose={() => setIsSignatureOpen(false)}
        onSaveSignature={(dataUrl) => {
          setDoc((prev) => ({ ...prev, signatureDataUrl: dataUrl }));
          showToast('Signature added');
        }}
      />
    </section>
  );
}
