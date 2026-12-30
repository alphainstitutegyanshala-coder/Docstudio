import { type ChangeEvent, type DragEvent, useId, useRef, useState } from 'react';
import { Upload } from 'lucide-react';

interface DropzoneProps {
  title: string;
  subtitle: string;
  buttonLabel: string;
  accept: string;
  multiple?: boolean;
  onFilesSelected: (files: File[]) => void;
  compact?: boolean;
  inputAriaLabel?: string;
}

export function Dropzone({
  title,
  subtitle,
  buttonLabel,
  accept,
  multiple = false,
  onFilesSelected,
  compact = false,
  inputAriaLabel,
}: DropzoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (fileList && fileList.length > 0) {
      onFilesSelected(Array.from(fileList));
    }
    e.target.value = '';
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) {
      return;
    }
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      onFilesSelected(Array.from(files));
    }
  };

  const openPicker = () => {
    inputRef.current?.click();
  };

  if (compact) {
    return (
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`studio-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border-dashed p-3.5 sm:p-4 transition-all duration-150 ${
          isDragging
            ? '!border-blue-500 ring-2 ring-blue-500/20'
            : ''
        }`}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={accept}
          multiple={multiple}
          onChange={handleChange}
          aria-label={inputAriaLabel ?? buttonLabel}
          className="sr-only"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={openPicker}
          className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all duration-150 hover:bg-slate-800 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />
          <span>{buttonLabel}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`studio-card flex min-h-[280px] sm:min-h-[340px] flex-col items-center justify-center rounded-3xl !border-2 !border-dashed px-6 py-10 text-center transition-all duration-200 ${
        isDragging
          ? '!border-blue-500 ring-4 ring-blue-500/15 scale-[1.005]'
          : '!border-slate-300/90 hover:!border-blue-400/70 dark:!border-slate-700/90 dark:hover:!border-blue-500/50'
      }`}
    >
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={handleChange}
        aria-label={inputAriaLabel ?? buttonLabel}
        className="sr-only"
      />
      <div className="mb-5 flex h-15 w-15 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500/15 via-blue-500/10 to-indigo-500/20 text-blue-700 ring-1 ring-blue-500/20 dark:from-blue-500/25 dark:to-indigo-500/25 dark:text-blue-300 dark:ring-blue-400/25">
        <Upload className="h-6 w-6" strokeWidth={2.1} aria-hidden="true" />
      </div>
      <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
        {title}
      </h2>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-slate-600 dark:text-slate-400">
        {subtitle}
      </p>
      <button
        type="button"
        onClick={openPicker}
        className="studio-primary-btn mt-6 inline-flex min-h-[48px] min-w-[200px] items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0b1120] cursor-pointer whitespace-nowrap"
      >
        <Upload className="h-[18px] w-[18px]" aria-hidden="true" />
        <span>{buttonLabel}</span>
      </button>
    </div>
  );
}
