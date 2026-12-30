import { ArrowLeftRight, Droplets, FileImage, FileText, Layers, Minimize2, PenTool, ScanText, UserSquare2, Wand2 } from 'lucide-react';
import { A4MakerTool } from './a4-maker/A4MakerTool';
import { BackgroundStudioTool } from './background-studio/BackgroundStudioTool';
import { CompressorTool } from './compressor/CompressorTool';
import { ConverterTool } from './converter/ConverterTool';
import { EsignStudioTool } from './esign-studio/EsignStudioTool';
import { MergeSplitPdfTool } from './merge-split-pdf/MergeSplitPdfTool';
import { OcrStudioTool } from './ocr-studio/OcrStudioTool';
import { PdfTool } from './pdf/PdfTool';
import { PhotoStudioTool } from './photo-studio/PhotoStudioTool';
import { WatermarkPdfTool } from './watermark-pdf/WatermarkPdfTool';
import type { ToolDefinition } from './types';

/**
 * Central tool registry driving the compact vibrant 2-column Home Dashboard.
 * Every tool carries its own richly tinted glass gradient, colored border, glow, and icon badge.
 */
export const TOOL_REGISTRY: readonly ToolDefinition[] = [
  {
    id: 'pdf',
    label: 'JPG to A4 PDF',
    description: 'Combine full-resolution images into crisp, compact A4 PDF pages.',
    icon: FileImage,
    gradientClass: 'from-blue-600 via-sky-500 to-cyan-400',
    iconShadowClass: 'shadow-blue-500/45',
    cardSurfaceClass: 'tool-surface-blue',
    cardHoverClass:
      'hover:border-sky-500/80 hover:shadow-[0_18px_38px_-12px_rgba(14,165,233,0.42)] dark:hover:border-cyan-400/70',
    component: PdfTool,
  },
  {
    id: 'converter',
    label: 'Converter',
    description: 'Convert between JPG, PNG, WEBP, and crisp A4 PDF.',
    icon: ArrowLeftRight,
    gradientClass: 'from-violet-600 via-purple-500 to-fuchsia-500',
    iconShadowClass: 'shadow-fuchsia-500/45',
    cardSurfaceClass: 'tool-surface-violet',
    cardHoverClass:
      'hover:border-fuchsia-500/80 hover:shadow-[0_18px_38px_-12px_rgba(192,38,211,0.42)] dark:hover:border-fuchsia-400/70',
    component: ConverterTool,
  },
  {
    id: 'compressor',
    label: 'Compressor',
    description: 'Shrink JPG, PNG, WEBP, and PDF files by quality or target KB.',
    icon: Minimize2,
    gradientClass: 'from-emerald-500 via-teal-500 to-cyan-500',
    iconShadowClass: 'shadow-emerald-500/45',
    cardSurfaceClass: 'tool-surface-emerald',
    cardHoverClass:
      'hover:border-emerald-500/80 hover:shadow-[0_18px_38px_-12px_rgba(16,185,129,0.42)] dark:hover:border-teal-400/70',
    component: CompressorTool,
  },
  {
    id: 'photo-studio',
    label: 'Photo Studio',
    description: 'Color grade, crop, draw, blur & export with Hold to Compare.',
    icon: Wand2,
    gradientClass: 'from-orange-500 via-rose-500 to-pink-500',
    iconShadowClass: 'shadow-rose-500/48',
    cardSurfaceClass: 'tool-surface-sunset',
    cardHoverClass:
      'hover:border-rose-500/80 hover:shadow-[0_18px_38px_-12px_rgba(244,63,94,0.44)] dark:hover:border-pink-400/70',
    component: PhotoStudioTool,
  },
  {
    id: 'background-studio',
    label: 'Background & Passport',
    description: 'AI BG remover with 3D lighting & 35×45 mm passport sheets.',
    icon: UserSquare2,
    gradientClass: 'from-teal-500 via-cyan-500 to-sky-500',
    iconShadowClass: 'shadow-sky-500/45',
    cardSurfaceClass: 'tool-surface-teal',
    cardHoverClass:
      'hover:border-teal-500/80 hover:shadow-[0_18px_38px_-12px_rgba(20,184,166,0.42)] dark:hover:border-sky-400/70',
    component: BackgroundStudioTool,
  },
  {
    id: 'a4-maker',
    label: 'A4 Document Maker',
    description: 'Letters, invoices, biodata & signed A4 files with live editing.',
    icon: FileText,
    gradientClass: 'from-amber-400 via-orange-500 to-indigo-600',
    iconShadowClass: 'shadow-indigo-500/48',
    cardSurfaceClass: 'tool-surface-amber',
    cardHoverClass:
      'hover:border-amber-500/80 hover:shadow-[0_18px_38px_-12px_rgba(245,158,11,0.42)] dark:hover:border-indigo-400/75',
    component: A4MakerTool,
  },
  {
    id: 'ocr-studio',
    label: 'Handwriting Scanner',
    description: 'Multi-page camera scan, clean math OCR & Font Studio for Hindi/English.',
    icon: ScanText,
    gradientClass: 'from-purple-600 via-fuchsia-500 to-pink-500',
    iconShadowClass: 'shadow-pink-500/48',
    cardSurfaceClass: 'tool-surface-purple',
    cardHoverClass:
      'hover:border-purple-500/80 hover:shadow-[0_18px_38px_-12px_rgba(192,38,211,0.44)] dark:hover:border-pink-400/70',
    component: OcrStudioTool,
  },
  {
    id: 'merge-split-pdf',
    label: 'Merge & Split PDF',
    description: 'Reorder, rotate, delete, combine or extract PDF pages right on device.',
    icon: Layers,
    gradientClass: 'from-indigo-600 via-indigo-500 to-violet-600',
    iconShadowClass: 'shadow-indigo-500/45',
    cardSurfaceClass: 'tool-surface-indigo',
    cardHoverClass:
      'hover:border-indigo-500/80 hover:shadow-[0_18px_38px_-12px_rgba(79,70,229,0.44)] dark:hover:border-indigo-400/75',
    component: MergeSplitPdfTool,
  },
  {
    id: 'esign-studio',
    label: 'E-Sign & Stamp',
    description: 'Draw, upload, or type signatures with date stamps & initials on PDFs or photos.',
    icon: PenTool,
    gradientClass: 'from-emerald-500 via-emerald-600 to-teal-600',
    iconShadowClass: 'shadow-emerald-500/45',
    cardSurfaceClass: 'tool-surface-esign',
    cardHoverClass:
      'hover:border-emerald-500/80 hover:shadow-[0_18px_38px_-12px_rgba(16,185,129,0.44)] dark:hover:border-teal-400/75',
    component: EsignStudioTool,
  },
  {
    id: 'watermark-pdf',
    label: 'Watermark & Numbers',
    description: 'Add text watermarks, diagonal grids & custom page numbers with live preview.',
    icon: Droplets,
    gradientClass: 'from-rose-500 via-orange-500 to-amber-500',
    iconShadowClass: 'shadow-orange-500/45',
    cardSurfaceClass: 'tool-surface-coral',
    cardHoverClass:
      'hover:border-orange-500/80 hover:shadow-[0_18px_38px_-12px_rgba(249,115,22,0.44)] dark:hover:border-amber-400/75',
    component: WatermarkPdfTool,
  },
];
