import {useEffect, useMemo, useRef, useState, type DragEvent} from 'react';
import {
  Button,
  IconAlert,
  IconButton,
  IconDownload,
  IconFolderOpen,
  IconMotion,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconUpload,
} from '../../components/ui';
import {getAllPresets} from '../../presets/registry';
import {
  PRESET_CATEGORIES,
  YOUTUBE_SUBCATEGORIES,
  type MotionPresetDefinition,
} from '../../presets/types';
import {useProjectStore} from '../../store/projectStore';
import type {LibraryDragPayload} from '../../types/timeline';
import {PresetCard, type PresetThumbnailSize} from './PresetCard';
import {PresetExpandedPreviewModal} from './PresetExpandedPreviewModal';

type LibraryTab = 'presets' | 'favorites' | 'recent' | 'saved' | 'plugins';

const THUMB_SIZE_STORAGE_KEY = 'autovideo.studio.presetThumbSize.v1';

function loadThumbSize(): PresetThumbnailSize {
  try {
    const raw = window.localStorage.getItem(THUMB_SIZE_STORAGE_KEY);
    if (raw === 'compact' || raw === 'medium' || raw === 'large') return raw;
  } catch {
    // ignore
  }
  return 'medium';
}

export function MotionLibraryPanel() {
  const settings = useProjectStore((state) => state.settings);
  const tracks = useProjectStore((state) => state.tracks);
  const selectedClipIds = useProjectStore((state) => state.selectedClipIds);
  const currentFrame = useProjectStore((state) => state.currentFrame);
  const motions = useProjectStore((state) => state.motions);
  const invalidMotionFolders = useProjectStore((state) => state.invalidMotionFolders);
  const isLoadingMotions = useProjectStore((state) => state.isLoadingMotions);
  const motionError = useProjectStore((state) => state.motionError);
  const userPresets = useProjectStore((state) => state.userPresets);
  const favoritePresetIds = useProjectStore((state) => state.favoritePresetIds);
  const recentPresetIds = useProjectStore((state) => state.recentPresetIds);

  const loadMotions = useProjectStore((state) => state.loadMotions);
  const importMotionPackage = useProjectStore((state) => state.importMotionPackage);
  const deleteCustomMotion = useProjectStore((state) => state.deleteCustomMotion);
  const openMotionEditor = useProjectStore((state) => state.openMotionEditor);
  const addMotionClip = useProjectStore((state) => state.addMotionClip);
  const addPresetClip = useProjectStore((state) => state.addPresetClip);
  const toggleFavoritePreset = useProjectStore((state) => state.toggleFavoritePreset);
  const deleteUserPreset = useProjectStore((state) => state.deleteUserPreset);
  const duplicateUserPreset = useProjectStore((state) => state.duplicateUserPreset);
  const renameUserPreset = useProjectStore((state) => state.renameUserPreset);
  const importUserPresets = useProjectStore((state) => state.importUserPresets);
  const exportUserPresets = useProjectStore((state) => state.exportUserPresets);
  const setDraggingLibraryItem = useProjectStore((state) => state.setDraggingLibraryItem);
  const clearMotionError = useProjectStore((state) => state.clearMotionError);

  const [activeTab, setActiveTab] = useState<LibraryTab>('presets');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('All');
  const [thumbSize, setThumbSize] = useState<PresetThumbnailSize>(loadThumbSize);
  const [expandedPreset, setExpandedPreset] = useState<MotionPresetDefinition | null>(null);
  const [presetImportFeedback, setPresetImportFeedback] = useState<{
    kind: 'info' | 'error';
    message: string;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const jsonPresetInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void loadMotions();
  }, [loadMotions]);

  const handleThumbSizeChange = (nextSize: PresetThumbnailSize) => {
    setThumbSize(nextSize);
    try {
      window.localStorage.setItem(THUMB_SIZE_STORAGE_KEY, nextSize);
    } catch {
      // ignore
    }
  };

  const selectedClipPresetId = useMemo(() => {
    if (selectedClipIds.length !== 1) return null;
    const id = selectedClipIds[0];
    for (const track of tracks) {
      const found = track.clips.find((c) => c.id === id);
      if (found && found.kind === 'motion' && found.presetId) {
        return found.presetId;
      }
    }
    return null;
  }, [tracks, selectedClipIds]);

  const allPresets = useMemo(() => getAllPresets(userPresets), [userPresets]);
  const presetCategories = useMemo(() => ['All', ...PRESET_CATEGORIES], []);

  const filteredPresets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    let base: MotionPresetDefinition[] = allPresets;

    if (activeTab === 'favorites') {
      const favSet = new Set(favoritePresetIds);
      base = base.filter((p) => favSet.has(p.id));
    } else if (activeTab === 'recent') {
      const byId = new Map(base.map((p) => [p.id, p]));
      base = recentPresetIds
        .map((id) => byId.get(id))
        .filter((p): p is MotionPresetDefinition => Boolean(p));
    } else if (activeTab === 'saved') {
      base = base.filter((p) => Boolean(p.isUserPreset));
    }

    return base.filter((preset) => {
      if (selectedCategory !== 'All' && preset.category !== selectedCategory) return false;
      if (
        selectedCategory === 'YouTube Motion Graphics' &&
        selectedSubcategory !== 'All' &&
        preset.subcategory !== selectedSubcategory
      ) {
        return false;
      }
      if (query) {
        const haystacks = [
          preset.name,
          preset.description,
          preset.category,
          preset.subcategory ?? '',
          ...(preset.tags ?? []),
        ];
        if (!haystacks.some((h) => h.toLowerCase().includes(query))) {
          return false;
        }
      }
      return true;
    });
  }, [
    allPresets,
    activeTab,
    favoritePresetIds,
    recentPresetIds,
    selectedCategory,
    selectedSubcategory,
    searchQuery,
  ]);

  const pluginCategories = useMemo(() => {
    const unique = Array.from(new Set(motions.map((m) => m.category)));
    return ['All', ...unique];
  }, [motions]);

  const filteredMotions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return motions.filter((m) => {
      if (selectedCategory !== 'All' && m.category !== selectedCategory) return false;
      if (
        query &&
        !m.name.toLowerCase().includes(query) &&
        !m.description.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [motions, searchQuery, selectedCategory]);

  const handleImportFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setIsImporting(true);
    try {
      await importMotionPackage(Array.from(fileList));
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportPresetJsonFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    try {
      const text = await fileList[0].text();
      const res = importUserPresets(text);
      if (res.ok) {
        setPresetImportFeedback({
          kind: 'info',
          message: `Imported ${res.importedCount} custom preset${res.importedCount === 1 ? '' : 's'}.`,
        });
        setActiveTab('saved');
      } else {
        setPresetImportFeedback({
          kind: 'error',
          message: res.error ?? 'Failed to import preset JSON.',
        });
      }
    } catch {
      setPresetImportFeedback({kind: 'error', message: 'Unable to read preset JSON file.'});
    }
  };

  const downloadJson = (jsonText: string, filename: string) => {
    const blob = new Blob([jsonText], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleAddPresetAtPlayhead = (preset: MotionPresetDefinition) => {
    addPresetClip(preset.id, currentFrame);
  };

  const hasActiveFilter =
    searchQuery.trim().length > 0 ||
    selectedCategory !== 'All' ||
    selectedSubcategory !== 'All';

  const tabItems: Array<{id: LibraryTab; label: string; count?: number}> = [
    {id: 'presets', label: 'Presets', count: allPresets.length},
    {id: 'favorites', label: 'Favorites', count: favoritePresetIds.length},
    {id: 'recent', label: 'Recent', count: recentPresetIds.length},
    {id: 'saved', label: 'Saved', count: userPresets.length},
    {id: 'plugins', label: 'TSX', count: motions.length},
  ];

  return (
    <div className="flex flex-col gap-2.5 min-h-full">
      <input
        ref={fileInputRef}
        type="file"
        accept=".tsx,.zip"
        className="hidden"
        onChange={(event) => {
          void handleImportFiles(event.target.files);
          event.target.value = '';
        }}
      />
      <input
        ref={(el) => {
          folderInputRef.current = el;
          if (el) {
            (el as HTMLInputElement & {webkitdirectory: boolean}).webkitdirectory = true;
          }
        }}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => {
          void handleImportFiles(event.target.files);
          event.target.value = '';
        }}
      />
      <input
        ref={jsonPresetInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(event) => {
          void handleImportPresetJsonFiles(event.target.files);
          event.target.value = '';
        }}
      />

      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        <div className="flex items-center gap-1.5">
          <Button
            variant="primary"
            size="sm"
            leadingIcon={<IconUpload size={12} />}
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
            title="Import .tsx motion or .zip package"
          >
            {isImporting ? 'Importing...' : 'Import'}
          </Button>
          <Button
            variant="default"
            size="sm"
            leadingIcon={<IconFolderOpen size={12} />}
            disabled={isImporting}
            onClick={() => folderInputRef.current?.click()}
            title="Import motion package folder"
          >
            Folder
          </Button>
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<IconMotion size={12} />}
            onClick={() => openMotionEditor()}
            title="Open Motion TSX Code Editor"
          >
            Code
          </Button>
          <IconButton
            label="Refresh motions"
            icon={<IconRefresh size={13} />}
            disabled={isLoadingMotions}
            onClick={() => void loadMotions()}
          />
        </div>
      </div>

      {/* Library View Tabs */}
      <div
        role="tablist"
        aria-label="Motion Library sections"
        className="flex flex-wrap items-center gap-1 border-b border-[var(--studio-border-subtle)] pb-1.5 overflow-hidden"
      >
        {tabItems.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={active}
              data-testid={`motions-tab-${tab.id}`}
              onClick={() => {
                setActiveTab(tab.id);
                setSelectedCategory('All');
                setSelectedSubcategory('All');
              }}
              className={`px-2 py-1 rounded-[var(--studio-radius-sm)] text-[10px] font-semibold whitespace-nowrap transition-colors flex items-center gap-1 ${
                active
                  ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-fg)]'
                  : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)] hover:bg-[var(--studio-bg-elevated)]'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 ? (
                <span className="font-mono text-[9px] opacity-80 tabular-nums">{tab.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>

      {activeTab === 'saved' ? (
        <div className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)]">
          <span className="text-[10px] text-[var(--studio-text-muted)]">User Preset JSON</span>
          <div className="flex items-center gap-1">
            <Button
              variant="default"
              size="sm"
              className="!h-6 !px-2 !text-[10px]"
              leadingIcon={<IconUpload size={11} />}
              onClick={() => jsonPresetInputRef.current?.click()}
            >
              Import JSON
            </Button>
            <Button
              variant="default"
              size="sm"
              className="!h-6 !px-2 !text-[10px]"
              leadingIcon={<IconDownload size={11} />}
              disabled={userPresets.length === 0}
              onClick={() =>
                downloadJson(
                  exportUserPresets(),
                  `motion-presets-${new Date().toISOString().slice(0, 10)}.json`,
                )
              }
            >
              Export All
            </Button>
          </div>
        </div>
      ) : null}

      {presetImportFeedback ? (
        <div
          role="status"
          className={`rounded-[var(--studio-radius-sm)] border px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2 ${
            presetImportFeedback.kind === 'error'
              ? 'border-red-500/40 bg-red-950/35 text-red-200'
              : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
          }`}
        >
          <span>{presetImportFeedback.message}</span>
          <button
            type="button"
            onClick={() => setPresetImportFeedback(null)}
            className="text-[10px] underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {motionError ? (
        <div
          role="alert"
          className="rounded-[var(--studio-radius-sm)] border border-red-500/40 bg-red-950/40 px-2.5 py-2 text-[11px] text-red-200 flex items-start justify-between gap-2"
        >
          <span>{motionError}</span>
          <button
            type="button"
            onClick={clearMotionError}
            className="text-[10px] underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {invalidMotionFolders.length > 0 ? (
        <div
          role="alert"
          className="rounded-[var(--studio-radius-sm)] border border-amber-500/40 bg-amber-950/35 px-2.5 py-2 text-[11px] text-amber-200 flex items-start gap-2"
        >
          <IconAlert size={13} className="text-amber-400 shrink-0 mt-0.5" />
          <span>
            {invalidMotionFolders.length} invalid custom motion folder(s) skipped:{' '}
            {invalidMotionFolders[0].folder} ({invalidMotionFolders[0].reason})
          </span>
        </div>
      ) : null}

      {/* Search, Thumbnail Density & Category Filter */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--studio-text-muted)]">
              <IconSearch size={12} />
            </span>
            <input
              type="search"
              aria-label="Search motion presets"
              placeholder={activeTab === 'plugins' ? 'Search TSX motions...' : 'Search motion presets...'}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="w-full h-7 pl-7 pr-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)] placeholder:text-[var(--studio-text-disabled)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
            />
          </div>

          {activeTab !== 'plugins' ? (
            <div
              role="group"
              aria-label="Thumbnail size"
              data-testid="preset-thumb-size-group"
              className="flex items-center rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] overflow-hidden shrink-0"
            >
              {(
                [
                  {id: 'compact', label: 'S'},
                  {id: 'medium', label: 'M'},
                  {id: 'large', label: 'L'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`thumb-size-${opt.id}`}
                  aria-pressed={thumbSize === opt.id}
                  title={`Thumbnail size: ${opt.id}`}
                  onClick={() => handleThumbSizeChange(opt.id)}
                  className={`h-7 px-1.5 text-[10px] font-mono font-semibold transition-colors ${
                    thumbSize === opt.id
                      ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-fg)]'
                      : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          {(activeTab === 'plugins' ? pluginCategories : presetCategories).map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                data-testid={`preset-cat-${cat.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                onClick={() => {
                  setSelectedCategory(cat);
                  setSelectedSubcategory('All');
                }}
                className={`px-2 py-0.5 rounded-[var(--studio-radius-sm)] text-[10px] font-medium whitespace-nowrap transition-colors border ${
                  active
                    ? 'bg-[var(--studio-accent)]/15 border-[var(--studio-accent)] text-[var(--studio-accent)]'
                    : 'bg-[var(--studio-bg-elevated)] border-transparent text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {activeTab !== 'plugins' && selectedCategory === 'YouTube Motion Graphics' ? (
          <div
            className="flex items-center gap-1 flex-wrap pt-1 border-t border-[var(--studio-border-subtle)]"
            data-testid="yt-subcategory-filters"
          >
            {['All', ...YOUTUBE_SUBCATEGORIES].map((sub) => {
              const active = selectedSubcategory === sub;
              return (
                <button
                  key={sub}
                  type="button"
                  data-testid={`yt-subcat-${sub.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                  onClick={() => setSelectedSubcategory(sub)}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-medium whitespace-nowrap transition-colors border ${
                    active
                      ? 'bg-red-500/15 border-red-400/60 text-red-400'
                      : 'bg-[var(--studio-bg-panel)] border-transparent text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)]'
                  }`}
                >
                  {sub}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Preset Library Cards */}
      {activeTab !== 'plugins' ? (
        filteredPresets.length === 0 ? (
          <div className="rounded-[var(--studio-radius-sm)] border border-dashed border-[var(--studio-border-default)] px-3 py-6 text-center text-[11px] text-[var(--studio-text-muted)] flex flex-col items-center gap-2">
            <span>
              {activeTab === 'favorites' && !hasActiveFilter
                ? 'No favorite presets yet. Click ★ on any preset card.'
                : activeTab === 'recent' && !hasActiveFilter
                  ? 'No recently used presets yet. Add a preset to the timeline to track it here.'
                  : activeTab === 'saved' && !hasActiveFilter
                    ? 'No saved user presets yet. Customize a preset in the Inspector and click "Save as Preset", or import a JSON preset pack.'
                    : 'No presets match the current search or category filters.'}
            </span>
            {hasActiveFilter ? (
              <Button
                variant="default"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('All');
                  setSelectedSubcategory('All');
                }}
              >
                Clear Filters
              </Button>
            ) : null}
          </div>
        ) : (
          <div
            data-testid="preset-library-list"
            className={
              thumbSize === 'compact'
                ? 'grid grid-cols-2 gap-1.5'
                : thumbSize === 'large'
                  ? 'flex flex-col gap-2.5'
                  : 'flex flex-col gap-2'
            }
          >
            {filteredPresets.map((preset) => (
              <PresetCard
                key={preset.id}
                preset={preset}
                fps={settings.fps}
                size={thumbSize}
                isFavorite={favoritePresetIds.includes(preset.id)}
                isSelected={selectedClipPresetId === preset.id}
                motionBrand={settings.motionBrand}
                onToggleFavorite={toggleFavoritePreset}
                onAddAtPlayhead={handleAddPresetAtPlayhead}
                onOpenExpandedPreview={(p) => setExpandedPreset(p)}
                onDragStartPreset={(payload) => setDraggingLibraryItem(payload)}
                onDragEndPreset={() => setDraggingLibraryItem(null)}
                onDeleteUserPreset={preset.isUserPreset ? deleteUserPreset : undefined}
                onDuplicateUserPreset={preset.isUserPreset ? duplicateUserPreset : undefined}
                onRenameUserPreset={preset.isUserPreset ? renameUserPreset : undefined}
                onExportUserPreset={
                  preset.isUserPreset
                    ? (p) =>
                        downloadJson(
                          exportUserPresets([p.id]),
                          `${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`,
                        )
                    : undefined
                }
              />
            ))}
          </div>
        )
      ) : (
        /* Existing Built-In & Custom TSX Motion Plugins */
        <div className="flex flex-col gap-2">
          {filteredMotions.map((motion) => {
            const isConfirming = confirmDeleteId === motion.id;
            return (
              <div
                key={motion.id}
                draggable
                onDragStart={(event: DragEvent<HTMLDivElement>) => {
                  const payload: LibraryDragPayload = {
                    kind: 'motion',
                    motionId: motion.id,
                    name: motion.name,
                  };
                  event.dataTransfer.setData(
                    'application/x-autovideo-drag',
                    JSON.stringify(payload),
                  );
                  event.dataTransfer.setData('text/plain', motion.name);
                  event.dataTransfer.effectAllowed = 'copy';
                  setDraggingLibraryItem(payload);
                }}
                onDragEnd={() => setDraggingLibraryItem(null)}
                title="Drag onto the Motion track or click + Track"
                className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] p-2.5 flex flex-col gap-2 hover:border-[var(--studio-border-strong)] transition-colors cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-medium text-[var(--studio-text-primary)] truncate">
                        {motion.name}
                      </span>
                      <span className="font-mono text-[9px] text-[var(--studio-text-muted)] shrink-0">
                        {motion.isBuiltIn ? 'BUILT-IN' : 'CUSTOM'}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--studio-text-muted)] line-clamp-2 mt-0.5">
                      {motion.description}
                    </div>
                  </div>

                  {!motion.isBuiltIn ? (
                    <button
                      type="button"
                      aria-label={`Delete ${motion.name}`}
                      onClick={() => setConfirmDeleteId(isConfirming ? null : motion.id)}
                      className="text-[var(--studio-text-muted)] hover:text-red-400 p-0.5 shrink-0"
                    >
                      <IconTrash size={12} />
                    </button>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--studio-border-subtle)]">
                  <span className="font-mono text-[10px] text-[var(--studio-text-muted)]">
                    {motion.category} · {motion.defaultDurationInFrames}f
                    {motion.hasAudio ? ' · Audio' : ''}
                  </span>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openMotionEditor(motion.id)}
                      className="text-[11px] font-medium text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-primary)]"
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => addMotionClip(motion.id)}
                      className="text-[11px] font-medium text-[var(--studio-accent)] hover:opacity-80"
                    >
                      + Track
                    </button>
                  </div>
                </div>

                {isConfirming ? (
                  <div className="pt-1.5 border-t border-[var(--studio-border-subtle)] flex items-center justify-between gap-2">
                    <span className="text-[10px] text-red-200">Delete custom motion?</span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="primary"
                        size="sm"
                        className="!h-5 !px-2 !text-[10px] !bg-red-600 hover:!bg-red-500"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void deleteCustomMotion(motion.id);
                        }}
                      >
                        Delete
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="!h-5 !px-2 !text-[10px]"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {expandedPreset ? (
        <PresetExpandedPreviewModal
          preset={expandedPreset}
          fps={settings.fps}
          motionBrand={settings.motionBrand}
          onClose={() => setExpandedPreset(null)}
          onAddAtPlayhead={handleAddPresetAtPlayhead}
        />
      ) : null}
    </div>
  );
}
