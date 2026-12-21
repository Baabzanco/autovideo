import {useEffect, useState} from 'react';
import {
  Button,
  ErrorBoundary,
  IconAlert,
  IconFilePlus,
  IconFolderOpen,
  IconX,
} from '../components/ui';
import {
  InspectorPanel,
  LeftPanel,
  PreviewPanel,
  ResizableSplit,
  TimelinePanel,
  TopToolbar,
  type LeftPanelTab,
} from '../components/layout';
import {ImageTimelineJsonModal} from '../features/image-timeline';
import {MotionCodeEditorModal} from '../features/motion-engine';
import {ProjectModals, type ProjectModalMode} from '../features/projects/ProjectModals';
import {RenderModal} from '../features/render/RenderModal';
import {useProjectStore} from '../store/projectStore';

const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)';
const THEME_STORAGE_KEY = 'autovideo.studio.theme.v1';

type StudioTheme = 'light' | 'dark';

function readInitialTheme(): StudioTheme {
  if (typeof window === 'undefined') return 'light';
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return true;
    }
    return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mediaQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const handleChange = (event: MediaQueryListEvent) => {
      setIsDesktop(event.matches);
    };
    setIsDesktop(mediaQuery.matches);
    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, []);

  return isDesktop;
}

export function App() {
  const isDesktop = useIsDesktop();
  const projectName = useProjectStore((state) => state.settings.name);
  const fps = useProjectStore((state) => state.settings.fps);
  const currentFrame = useProjectStore((state) => state.currentFrame);
  const isDirty = useProjectStore((state) => state.isDirty);
  const isProjectClosed = useProjectStore((state) => state.isProjectClosed);
  const isSavingProject = useProjectStore((state) => state.isSavingProject);
  const projectFeedback = useProjectStore((state) => state.projectFeedback);

  const hydrateSession = useProjectStore((state) => state.hydrateSession);
  const flushSessionToLocalStorage = useProjectStore(
    (state) => state.flushSessionToLocalStorage,
  );
  const saveProject = useProjectStore((state) => state.saveProject);
  const closeProject = useProjectStore((state) => state.closeProject);
  const clearProjectFeedback = useProjectStore((state) => state.clearProjectFeedback);

  useEffect(() => {
    void hydrateSession();
    const handleFlush = () => {
      flushSessionToLocalStorage();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushSessionToLocalStorage();
      }
    };
    window.addEventListener('beforeunload', handleFlush);
    window.addEventListener('pagehide', handleFlush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('beforeunload', handleFlush);
      window.removeEventListener('pagehide', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [hydrateSession, flushSessionToLocalStorage]);

  const [leftTab, setLeftTab] = useState<LeftPanelTab>('project');
  const [mobileDrawer, setMobileDrawer] = useState<'left' | 'inspector' | null>(null);
  const [projectModal, setProjectModal] = useState<ProjectModalMode>(null);
  const [renderModalOpen, setRenderModalOpen] = useState(false);
  const [theme, setTheme] = useState<StudioTheme>(readInitialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors (e.g., private mode quota)
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const toggleMobileDrawer = (target: 'left' | 'inspector') => {
    setMobileDrawer((prev) => (prev === target ? null : target));
  };

  const handleCloseProjectRequest = () => {
    if (isDirty) {
      setProjectModal('confirm-close');
    } else {
      closeProject();
    }
  };

  return (
    <div className="grid grid-rows-[auto_auto_1fr] h-screen w-screen overflow-hidden bg-[var(--studio-bg-app)] text-[var(--studio-text-primary)]">
      <TopToolbar
        projectName={projectName}
        isDirty={isDirty}
        isProjectClosed={isProjectClosed}
        isSavingProject={isSavingProject}
        currentFrame={currentFrame}
        fps={fps}
        isLeftOpen={mobileDrawer === 'left'}
        isInspectorOpen={mobileDrawer === 'inspector'}
        onToggleLeftPanel={() => toggleMobileDrawer('left')}
        onToggleInspectorPanel={() => toggleMobileDrawer('inspector')}
        onNewProject={() => setProjectModal('new')}
        onOpenProject={() => setProjectModal('open')}
        onSaveProject={() => void saveProject()}
        onSaveAsProject={() => setProjectModal('save-as')}
        onDuplicateProject={() => setProjectModal('duplicate')}
        onCloseProject={handleCloseProjectRequest}
        theme={theme}
        onToggleTheme={toggleTheme}
        onRenderVideo={() => setRenderModalOpen(true)}
      />

      {projectFeedback ? (
        <div
          role={projectFeedback.kind === 'error' ? 'alert' : 'status'}
          className={`px-3 py-1.5 border-b text-xs flex items-center justify-between gap-3 ${
            projectFeedback.kind === 'error'
              ? theme === 'dark'
                ? 'bg-red-950/50 border-red-500/40 text-red-200'
                : 'bg-red-100 border-red-300 text-red-900'
              : projectFeedback.kind === 'warning'
                ? theme === 'dark'
                  ? 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                  : 'bg-amber-100 border-amber-300 text-amber-900'
                : 'bg-[var(--studio-bg-elevated)] border-[var(--studio-border-subtle)] text-[var(--studio-text-secondary)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {projectFeedback.kind !== 'info' ? (
              <IconAlert size={13} className="shrink-0" />
            ) : null}
            <span className="truncate">{projectFeedback.message}</span>
          </div>
          <button
            type="button"
            onClick={clearProjectFeedback}
            aria-label="Dismiss notification"
            className="text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)] shrink-0"
          >
            <IconX size={13} />
          </button>
        </div>
      ) : (
        <div />
      )}

      {isProjectClosed ? (
        <main className="flex-1 min-h-0 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-[var(--studio-radius-md)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] p-6 flex flex-col gap-4 text-center">
            <h1 className="text-sm font-semibold text-[var(--studio-text-primary)]">
              No Active Project Open
            </h1>
            <p className="text-xs text-[var(--studio-text-muted)]">
              Create a new studio project or open an existing project saved under{' '}
              <span className="font-mono">projects/</span>.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <Button
                variant="primary"
                size="sm"
                leadingIcon={<IconFilePlus size={13} />}
                onClick={() => setProjectModal('new')}
              >
                New Project
              </Button>
              <Button
                variant="default"
                size="sm"
                leadingIcon={<IconFolderOpen size={13} />}
                onClick={() => setProjectModal('open')}
              >
                Open Project
              </Button>
            </div>
          </div>
        </main>
      ) : (
        <ErrorBoundary fallbackTitle="Studio Workbench Error">
          {isDesktop ? (
            /* Desktop NLE Workbench with Resizable CSS Grid Splits */
            <div className="flex flex-1 min-h-0 min-w-0">
              <ResizableSplit
                direction="vertical"
                primary="second"
                defaultSize={272}
                minSize={176}
                maxSize={460}
                minOppositeSize={240}
                ariaLabel="Resize timeline panel"
                first={
                  <ResizableSplit
                    direction="horizontal"
                    primary="first"
                    defaultSize={380}
                    minSize={330}
                    maxSize={560}
                    minOppositeSize={420}
                    ariaLabel="Resize left explorer panel"
                    first={<LeftPanel activeTab={leftTab} onTabChange={setLeftTab} />}
                    second={
                      <ResizableSplit
                        direction="horizontal"
                        primary="second"
                        defaultSize={296}
                        minSize={220}
                        maxSize={420}
                        minOppositeSize={340}
                        ariaLabel="Resize properties inspector panel"
                        first={<PreviewPanel />}
                        second={<InspectorPanel />}
                      />
                    }
                  />
                }
                second={<TimelinePanel />}
              />
            </div>
          ) : (
            /* Responsive Tablet / Mobile Layout: Preview & Timeline keep priority space */
            <div className="relative flex-1 min-h-0 grid grid-rows-[minmax(220px,1fr)_minmax(196px,44%)]">
              <div className="min-h-0 min-w-0 border-b border-[var(--studio-border-default)]">
                <PreviewPanel />
              </div>
              <div className="min-h-0 min-w-0">
                <TimelinePanel />
              </div>

              {mobileDrawer !== null ? (
                <div
                  aria-hidden="true"
                  onClick={() => setMobileDrawer(null)}
                  className="absolute inset-0 z-20 bg-black/55"
                />
              ) : null}

              {mobileDrawer === 'left' ? (
                <div className="absolute inset-y-0 left-0 z-30 w-80 max-w-[90vw] border-r border-[var(--studio-border-default)] shadow-2xl">
                  <LeftPanel
                    activeTab={leftTab}
                    onTabChange={setLeftTab}
                    onCloseMobile={() => setMobileDrawer(null)}
                  />
                </div>
              ) : null}

              {mobileDrawer === 'inspector' ? (
                <div className="absolute inset-y-0 right-0 z-30 w-80 max-w-[90vw] border-l border-[var(--studio-border-default)] shadow-2xl">
                  <InspectorPanel onCloseMobile={() => setMobileDrawer(null)} />
                </div>
              ) : null}
            </div>
          )}
        </ErrorBoundary>
      )}

      <ImageTimelineJsonModal />
      <MotionCodeEditorModal />
      <ProjectModals mode={projectModal} onCloseModal={() => setProjectModal(null)} />
      <RenderModal open={renderModalOpen} onClose={() => setRenderModalOpen(false)} />
    </div>
  );
}

export default App;
