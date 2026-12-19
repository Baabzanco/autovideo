import {useState} from 'react';
import {MediaLibraryPanel} from '../../features/media-library';
import {MotionLibraryPanel} from '../../features/motion-engine';
import {ProjectSettingsPanel} from '../../features/project-settings';
import {
  IconButton,
  IconX,
  Panel,
  Tabs,
  type TabItem,
} from '../ui';

export type LeftPanelTab = 'project' | 'media' | 'motions';

const LEFT_TABS: ReadonlyArray<TabItem<LeftPanelTab>> = [
  {id: 'project', label: 'Project Settings'},
  {id: 'media', label: 'Media Library'},
  {id: 'motions', label: 'Motion Library'},
];

export interface LeftPanelProps {
  activeTab?: LeftPanelTab;
  onTabChange?: (tab: LeftPanelTab) => void;
  onCloseMobile?: () => void;
}

export function LeftPanel({
  activeTab: controlledTab,
  onTabChange,
  onCloseMobile,
}: LeftPanelProps) {
  const [internalTab, setInternalTab] = useState<LeftPanelTab>('project');
  const activeTab = controlledTab ?? internalTab;

  const handleTabChange = (tab: LeftPanelTab) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  return (
    <Panel
      ariaLabel="Project and Asset Explorer"
      headerSlot={
        <div className="flex items-center justify-between border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-panel)]">
          <div className="flex-1 min-w-0">
            <Tabs
              items={LEFT_TABS}
              activeId={activeTab}
              onChange={handleTabChange}
              ariaLabel="Left panel tabs"
            />
          </div>
          {onCloseMobile ? (
            <div className="pr-2 lg:hidden">
              <IconButton label="Close panel" icon={<IconX size={13} />} onClick={onCloseMobile} />
            </div>
          ) : null}
        </div>
      }
      className="h-full"
    >
      <div className="flex-1 min-h-0 overflow-y-auto p-3">
        {activeTab === 'project' ? <ProjectSettingsPanel /> : null}

        {activeTab === 'media' ? <MediaLibraryPanel /> : null}

        {activeTab === 'motions' ? <MotionLibraryPanel /> : null}
      </div>
    </Panel>
  );
}
