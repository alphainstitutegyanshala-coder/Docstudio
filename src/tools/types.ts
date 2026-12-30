import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';

export type ToolId =
  | 'pdf'
  | 'converter'
  | 'compressor'
  | 'photo-studio'
  | 'background-studio'
  | 'a4-maker'
  | 'ocr-studio'
  | 'merge-split-pdf'
  | 'esign-studio'
  | 'watermark-pdf';

export interface ToolDefinition {
  id: ToolId;
  label: string;
  description: string;
  icon: LucideIcon;
  gradientClass: string;
  iconShadowClass: string;
  cardSurfaceClass: string;
  cardHoverClass: string;
  component: ComponentType;
}
