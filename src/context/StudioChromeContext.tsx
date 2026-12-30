import { createContext, useContext } from 'react';
import type { ThemeMode } from '../hooks/useTheme';
import type { ToolId } from '../tools/types';

export interface StudioChromeContextValue {
  theme: ThemeMode;
  activeToolId: ToolId | null;
  onToggleTheme: () => void;
  onBackToStudio: () => void;
  onSelectTool?: (id: ToolId) => void;
  setHideGlobalHeader: (hide: boolean) => void;
}

const StudioChromeContext = createContext<StudioChromeContextValue | null>(null);

export const StudioChromeProvider = StudioChromeContext.Provider;

export function useStudioChrome(): StudioChromeContextValue {
  const ctx = useContext(StudioChromeContext);
  if (!ctx) {
    throw new Error('useStudioChrome must be used within StudioChromeProvider');
  }
  return ctx;
}
