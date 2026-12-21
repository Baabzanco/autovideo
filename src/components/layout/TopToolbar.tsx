import {
  Button,
  IconButton,
  IconCopy,
  IconFilePlus,
  IconFilm,
  IconFolderOpen,
  IconMoon,
  IconPanelLeft,
  IconPanelRight,
  IconSave,
  IconSun,
  IconX,
  TimecodeDisplay,
} from '../ui';

export interface TopToolbarProps {
  projectName?: string;
  isDirty?: boolean;
  isProjectClosed?: boolean;
  isSavingProject?: boolean;
  currentFrame?: number;
  fps?: number;
  isLeftOpen?: boolean;
  isInspectorOpen?: boolean;
  onToggleLeftPanel?: () => void;
  onToggleInspectorPanel?: () => void;
  onNewProject?: () => void;
  onOpenProject?: () => void;
  onSaveProject?: () => void;
  onSaveAsProject?: () => void;
  onDuplicateProject?: () => void;
  onCloseProject?: () => void;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onRenderVideo?: () => void;
}

export function TopToolbar({
  projectName = 'Untitled Project',
  isDirty = false,
  isProjectClosed = false,
  isSavingProject = false,
  currentFrame = 0,
  fps = 30,
  isLeftOpen = false,
  isInspectorOpen = false,
  onToggleLeftPanel,
  onToggleInspectorPanel,
  onNewProject,
  onOpenProject,
  onSaveProject,
  onSaveAsProject,
  onDuplicateProject,
  onCloseProject,
  theme = 'light',
  onToggleTheme,
  onRenderVideo,
}: TopToolbarProps) {
  return (
    <header className="h-[var(--studio-header-height)] shrink-0 border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-panel)] px-3 flex items-center justify-between gap-4 overflow-x-auto">
      <div className="flex items-center gap-3 min-w-0 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-semibold tracking-tight text-[var(--studio-text-primary)] whitespace-nowrap">
            AutoVideoGenerator Studio
          </span>
          <span className="text-[var(--studio-text-muted)] text-xs select-none" aria-hidden="true">
            /
          </span>
          <span className="text-xs font-medium text-[var(--studio-text-secondary)] truncate max-w-[180px] flex items-center gap-1.5">
            {isProjectClosed ? 'No Project Open' : projectName}
            {!isProjectClosed && isDirty ? (
              <span
                className="inline-block w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                title="Unsaved changes"
                aria-label="Unsaved changes"
              />
            ) : null}
          </span>
        </div>

        <div className="hidden sm:flex items-center gap-1 pl-2 border-l border-[var(--studio-border-subtle)]">
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<IconFilePlus size={13} />}
            disabled={!onNewProject}
            onClick={onNewProject}
            title="Create new project"
          >
            New
          </Button>
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<IconFolderOpen size={13} />}
            disabled={!onOpenProject}
            onClick={onOpenProject}
            title="Open saved project"
          >
            Open
          </Button>
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<IconSave size={13} />}
            disabled={!onSaveProject || isProjectClosed || isSavingProject}
            onClick={onSaveProject}
            title="Save project"
          >
            {isSavingProject ? 'Saving...' : 'Save'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={!onSaveAsProject || isProjectClosed}
            onClick={onSaveAsProject}
            title="Save project as a new copy"
          >
            Save As
          </Button>
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<IconCopy size={12} />}
            disabled={!onDuplicateProject || isProjectClosed}
            onClick={onDuplicateProject}
            title="Duplicate project"
          >
            Duplicate
          </Button>
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<IconX size={12} />}
            disabled={!onCloseProject || isProjectClosed}
            onClick={onCloseProject}
            title="Close active project"
          >
            Close
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <div className="flex lg:hidden items-center gap-1">
          <IconButton
            label="Toggle Left Panel"
            icon={<IconPanelLeft size={14} />}
            active={isLeftOpen}
            onClick={onToggleLeftPanel}
          />
          <IconButton
            label="Toggle Inspector Panel"
            icon={<IconPanelRight size={14} />}
            active={isInspectorOpen}
            onClick={onToggleInspectorPanel}
          />
        </div>

        <TimecodeDisplay frames={currentFrame} fps={fps} label="TC" />

        {onToggleTheme ? (
          <Button
            variant="default"
            size="sm"
            leadingIcon={theme === 'dark' ? <IconSun size={13} /> : <IconMoon size={13} />}
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={theme === 'dark'}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {theme === 'dark' ? 'Light' : 'Dark'}
          </Button>
        ) : null}

        <Button
          variant="primary"
          size="sm"
          leadingIcon={<IconFilm size={13} />}
          disabled={!onRenderVideo || isProjectClosed}
          onClick={onRenderVideo}
          title="Export and render MP4 video"
        >
          Render
        </Button>
      </div>
    </header>
  );
}
