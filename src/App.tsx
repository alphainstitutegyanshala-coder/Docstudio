import { useCallback, useMemo, useState } from 'react';
import { AppHeader } from './components/AppHeader';
import { HomeDashboard } from './components/HomeDashboard';
import { StudioChromeProvider } from './context/StudioChromeContext';
import { useTheme } from './hooks/useTheme';
import { TOOL_REGISTRY } from './tools/registry';
import type { ToolId } from './tools/types';

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [activeToolId, setActiveToolId] = useState<ToolId | null>(null);
  const [hideGlobalHeader, setHideGlobalHeader] = useState(false);

  const handleSelectTool = useCallback((id: ToolId) => {
    setActiveToolId(id);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const handleBackToStudio = useCallback(() => {
    setHideGlobalHeader(false);
    setActiveToolId(null);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const chromeValue = useMemo(
    () => ({
      theme,
      activeToolId,
      onToggleTheme: toggleTheme,
      onBackToStudio: handleBackToStudio,
      onSelectTool: handleSelectTool,
      setHideGlobalHeader,
    }),
    [theme, activeToolId, toggleTheme, handleBackToStudio, handleSelectTool]
  );

  const showGlobalHeader = !(
    hideGlobalHeader &&
    (activeToolId === 'photo-studio' ||
      activeToolId === 'background-studio' ||
      activeToolId === 'a4-maker')
  );

  return (
    <StudioChromeProvider value={chromeValue}>
      <div id="top" className="relative min-h-dvh flex flex-col text-[#111326] dark:text-[#F4F6FF]">
        {/* Ambient aurora mesh glow blobs behind the glass UI */}
        <div className="aurora-layer" aria-hidden="true">
          <div className="aurora-blob aurora-blob-1" />
          <div className="aurora-blob aurora-blob-2" />
          <div className="aurora-blob aurora-blob-3" />
        </div>

        {showGlobalHeader ? (
          <AppHeader
            theme={theme}
            onToggleTheme={toggleTheme}
            showBackButton={activeToolId !== null}
            onBackToStudio={handleBackToStudio}
          />
        ) : null}

        <main
          className={
            showGlobalHeader
              ? 'relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-12 sm:px-6 sm:pt-8 sm:pb-16'
              : 'relative z-10 w-full flex-1'
          }
        >
          <div hidden={activeToolId !== null} aria-hidden={activeToolId !== null}>
            <HomeDashboard tools={TOOL_REGISTRY} onSelectTool={handleSelectTool} />
          </div>

          {TOOL_REGISTRY.map((tool) => {
            const ToolComponent = tool.component;
            const isActive = tool.id === activeToolId;
            return (
              <div key={tool.id} hidden={!isActive} aria-hidden={!isActive}>
                <ToolComponent />
              </div>
            );
          })}
        </main>
      </div>
    </StudioChromeProvider>
  );
}
