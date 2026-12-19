import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import {
  Button,
  IconAlert,
  IconArrowLeft,
  IconButton,
  IconFileCode,
  IconFolderOpen,
  IconFolderPlus,
  IconGrid,
  IconImage,
  IconList,
  IconMusic,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconUpload,
  IconVideo,
} from '../../components/ui';
import {useProjectStore} from '../../store/projectStore';
import {
  ALL_MEDIA_EXTENSIONS,
  buildProjectAssetUrl,
  formatFileSize,
  formatMediaDuration,
  type MediaAsset,
  type MediaAssetType,
} from '../../types/media';
import type {LibraryDragPayload} from '../../types/timeline';

type FilterType = 'all' | MediaAssetType;
type ViewMode = 'grid' | 'list';

const ACCEPT_ATTR = ALL_MEDIA_EXTENSIONS.map((ext) => `.${ext}`).join(',');

const FILTER_OPTIONS: ReadonlyArray<{id: FilterType; label: string}> = [
  {id: 'all', label: 'All'},
  {id: 'image', label: 'Images'},
  {id: 'video', label: 'Video'},
  {id: 'audio', label: 'Audio'},
];

async function collectFilesFromEntry(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    return new Promise((resolve) => {
      fileEntry.file(
        (file) => resolve([file]),
        () => resolve([]),
      );
    });
  }

  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    const collected: File[] = [];
    const readBatch = (): Promise<FileSystemEntry[]> =>
      new Promise((resolve) => {
        reader.readEntries(
          (entries) => resolve(entries),
          () => resolve([]),
        );
      });

    while (true) {
      const batch = await readBatch();
      if (batch.length === 0) break;
      for (const child of batch) {
        const nested = await collectFilesFromEntry(child);
        collected.push(...nested);
      }
    }
    return collected;
  }

  return [];
}

async function extractDroppedFiles(dataTransfer: DataTransfer): Promise<File[]> {
  const items = Array.from(dataTransfer.items ?? []);
  const entries = items
    .map((item) => item.webkitGetAsEntry?.() ?? null)
    .filter((entry): entry is FileSystemEntry => entry !== null);

  if (entries.length > 0) {
    const nested = await Promise.all(entries.map((entry) => collectFilesFromEntry(entry)));
    return nested.flat();
  }

  return Array.from(dataTransfer.files ?? []);
}

function getParentFolder(folder: string): string {
  const idx = folder.lastIndexOf('/');
  return idx === -1 ? '' : folder.slice(0, idx);
}

function AssetTypeIcon({type}: {type: MediaAssetType}) {
  if (type === 'image') {
    return <IconImage size={14} className="text-[var(--studio-track-image)]" />;
  }
  if (type === 'video') {
    return <IconVideo size={14} className="text-[var(--studio-track-video)]" />;
  }
  return <IconMusic size={14} className="text-[var(--studio-track-music)]" />;
}

interface AssetThumbnailProps {
  projectId: string;
  asset: MediaAsset;
  compact?: boolean;
}

function AssetThumbnail({projectId, asset, compact = false}: AssetThumbnailProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (asset.type === 'image' && !asset.missing && !imgFailed) {
    return (
      <img
        src={buildProjectAssetUrl(projectId, asset.relativePath)}
        alt={asset.name}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="w-full h-full object-cover"
      />
    );
  }

  return (
    <div className="w-full h-full flex items-center justify-center bg-[var(--studio-bg-app)]">
      {asset.missing ? (
        <IconAlert size={compact ? 14 : 18} className="text-amber-400" />
      ) : (
        <AssetTypeIcon type={asset.type} />
      )}
    </div>
  );
}

export function MediaLibraryPanel() {
  const projectId = useProjectStore((state) => state.projectId);
  const assets = useProjectStore((state) => state.assets);
  const mediaFolders = useProjectStore((state) => state.mediaFolders);
  const currentMediaFolder = useProjectStore((state) => state.currentMediaFolder);
  const selectedAssetId = useProjectStore((state) => state.selectedAssetId);
  const isLoadingAssets = useProjectStore((state) => state.isLoadingAssets);
  const isImportingAssets = useProjectStore((state) => state.isImportingAssets);
  const mediaError = useProjectStore((state) => state.mediaError);

  const loadAssets = useProjectStore((state) => state.loadAssets);
  const importFiles = useProjectStore((state) => state.importFiles);
  const createMediaFolder = useProjectStore((state) => state.createMediaFolder);
  const deleteMediaFolder = useProjectStore((state) => state.deleteMediaFolder);
  const setCurrentMediaFolder = useProjectStore((state) => state.setCurrentMediaFolder);
  const removeAsset = useProjectStore((state) => state.removeAsset);
  const selectAsset = useProjectStore((state) => state.selectAsset);
  const addImageClip = useProjectStore((state) => state.addImageClip);
  const addVideoClip = useProjectStore((state) => state.addVideoClip);
  const addAudioClip = useProjectStore((state) => state.addAudioClip);
  const addFolderImagesToTimeline = useProjectStore((state) => state.addFolderImagesToTimeline);
  const openImageTimelineModal = useProjectStore((state) => state.openImageTimelineModal);
  const setDraggingLibraryItem = useProjectStore((state) => state.setDraggingLibraryItem);
  const clearMediaError = useProjectStore((state) => state.clearMediaError);

  const [filterType, setFilterType] = useState<FilterType>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [deleteFileOnRemove, setDeleteFileOnRemove] = useState<boolean>(true);

  const [creatingFolder, setCreatingFolder] = useState<boolean>(false);
  const [newFolderName, setNewFolderName] = useState<string>('');
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState<string | null>(null);
  const [deleteFolderFiles, setDeleteFolderFiles] = useState<boolean>(true);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const newFolderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets, projectId]);

  useEffect(() => {
    if (creatingFolder) {
      newFolderInputRef.current?.focus();
    }
  }, [creatingFolder]);

  const missingAssets = useMemo(
    () => assets.filter((asset) => asset.missing),
    [assets],
  );

  // Direct subfolders of currentMediaFolder
  const visibleFolders = useMemo(() => {
    if (searchQuery.trim() !== '') return [];
    const prefix = currentMediaFolder ? `${currentMediaFolder}/` : '';
    const directChildren = new Set<string>();

    for (const folder of mediaFolders) {
      if (prefix && !folder.startsWith(prefix)) continue;
      const remainder = prefix ? folder.slice(prefix.length) : folder;
      if (!remainder) continue;
      const firstSegment = remainder.split('/')[0];
      if (!firstSegment) continue;
      directChildren.add(prefix ? `${prefix}${firstSegment}` : firstSegment);
    }

    return Array.from(directChildren)
      .sort((a, b) => a.localeCompare(b, undefined, {numeric: true, sensitivity: 'base'}))
      .map((folderPath) => {
        const name = folderPath.split('/').pop() ?? folderPath;
        const folderAssets = assets.filter((asset) => {
          const af = (asset.folder ?? '').replace(/\\/g, '/');
          return af === folderPath || af.startsWith(`${folderPath}/`);
        });
        const imageCount = folderAssets.filter(
          (asset) => asset.type === 'image' && !asset.missing,
        ).length;
        return {
          path: folderPath,
          name,
          totalCount: folderAssets.length,
          imageCount,
        };
      });
  }, [mediaFolders, currentMediaFolder, assets, searchQuery]);

  const filteredAssets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return assets.filter((asset) => {
      if (filterType !== 'all' && asset.type !== filterType) return false;
      if (query) {
        return (
          asset.name.toLowerCase().includes(query) ||
          (asset.folder ?? '').toLowerCase().includes(query)
        );
      }
      const assetFolder = (asset.folder ?? '').replace(/\\/g, '/');
      return assetFolder === currentMediaFolder;
    });
  }, [assets, filterType, searchQuery, currentMediaFolder]);

  // Count valid images in currentMediaFolder (including nested subfolders)
  const currentFolderImageCount = useMemo(() => {
    return assets.filter((asset) => {
      if (asset.type !== 'image' || asset.missing) return false;
      const af = (asset.folder ?? '').replace(/\\/g, '/');
      if (!currentMediaFolder) return af === '';
      return af === currentMediaFolder || af.startsWith(`${currentMediaFolder}/`);
    }).length;
  }, [assets, currentMediaFolder]);

  const breadcrumbSegments = useMemo(() => {
    if (!currentMediaFolder) return [];
    const parts = currentMediaFolder.split('/').filter(Boolean);
    return parts.map((name, idx) => ({
      name,
      path: parts.slice(0, idx + 1).join('/'),
    }));
  }, [currentMediaFolder]);

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes('application/x-autovideo-drag')) return;
    event.preventDefault();
    event.stopPropagation();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes('application/x-autovideo-drag')) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes('application/x-autovideo-drag')) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
    const dropped = await extractDroppedFiles(event.dataTransfer);
    if (dropped.length > 0) {
      await importFiles(dropped, currentMediaFolder);
    }
  };

  const startMediaDrag = (event: DragEvent<HTMLDivElement>, asset: MediaAsset) => {
    if (asset.missing) {
      event.preventDefault();
      return;
    }
    const payload: LibraryDragPayload = {
      kind: 'media',
      assetId: asset.id,
      mediaType: asset.type,
      name: asset.name,
    };
    event.dataTransfer.setData('application/x-autovideo-drag', JSON.stringify(payload));
    event.dataTransfer.setData('text/plain', asset.name);
    event.dataTransfer.effectAllowed = 'copy';
    setDraggingLibraryItem(payload);
  };

  const endMediaDrag = () => {
    setDraggingLibraryItem(null);
  };

  const handleQuickAddAsset = (asset: MediaAsset) => {
    if (asset.missing) return;
    if (asset.type === 'image') {
      addImageClip({assetId: asset.id});
    } else if (asset.type === 'video') {
      addVideoClip(asset.id);
    } else {
      addAudioClip(asset.id, 'narration');
    }
  };

  const handleFilePick = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    await importFiles(Array.from(fileList), currentMediaFolder);
  };

  const handleCreateFolderSubmit = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    const created = await createMediaFolder(trimmed, currentMediaFolder);
    if (created) {
      setNewFolderName('');
      setCreatingFolder(false);
    }
  };

  const isEmptyView = visibleFolders.length === 0 && filteredAssets.length === 0;

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
      className={`relative flex flex-col gap-2.5 min-h-full transition-colors ${
        isDragOver ? 'ring-1 ring-[var(--studio-accent)] bg-[var(--studio-accent-subtle)]/40 rounded-[var(--studio-radius-sm)]' : ''
      }`}
    >
      {/* Hidden File & Folder Pickers */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTR}
        className="hidden"
        onChange={(event) => {
          void handleFilePick(event.target.files);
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
          void handleFilePick(event.target.files);
          event.target.value = '';
        }}
      />

      {/* Import, Folder, JSON & View Controls */}
      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        <div className="flex items-center gap-1 flex-wrap">
          <Button
            variant="primary"
            size="sm"
            leadingIcon={<IconUpload size={12} />}
            disabled={isImportingAssets}
            onClick={() => fileInputRef.current?.click()}
            title={
              currentMediaFolder
                ? `Import files into "${currentMediaFolder}"`
                : 'Import media files'
            }
          >
            {isImportingAssets ? 'Importing...' : 'Import'}
          </Button>
          <Button
            variant="default"
            size="sm"
            leadingIcon={<IconFolderOpen size={12} />}
            disabled={isImportingAssets}
            onClick={() => folderInputRef.current?.click()}
            title="Import files from a folder on disk"
          >
            Disk
          </Button>
          <IconButton
            label="New folder"
            icon={<IconFolderPlus size={13} />}
            active={creatingFolder}
            onClick={() => {
              setCreatingFolder((prev) => !prev);
              setNewFolderName('');
            }}
            title="Create a new folder"
          />
          <Button
            variant="default"
            size="sm"
            leadingIcon={<IconFileCode size={12} />}
            onClick={() => openImageTimelineModal()}
            title="Upload, edit, and apply JSON image timing"
          >
            JSON
          </Button>
        </div>

        <div className="flex items-center gap-0.5">
          <IconButton
            label="Refresh media assets"
            icon={<IconRefresh size={13} />}
            disabled={isLoadingAssets}
            onClick={() => void loadAssets()}
          />
          <IconButton
            label="Grid view"
            icon={<IconGrid size={13} />}
            active={viewMode === 'grid'}
            onClick={() => setViewMode('grid')}
          />
          <IconButton
            label="List view"
            icon={<IconList size={13} />}
            active={viewMode === 'list'}
            onClick={() => setViewMode('list')}
          />
        </div>
      </div>

      {/* Inline New Folder Creation Form */}
      {creatingFolder ? (
        <div className="flex items-center gap-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] p-1.5">
          <input
            ref={newFolderInputRef}
            type="text"
            aria-label="New folder name"
            placeholder="Folder name (e.g. scenes)"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleCreateFolderSubmit();
              } else if (e.key === 'Escape') {
                setCreatingFolder(false);
                setNewFolderName('');
              }
            }}
            className="flex-1 min-w-0 h-6 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-app)] text-xs text-[var(--studio-text-primary)] placeholder:text-[var(--studio-text-disabled)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
          />
          <Button
            variant="primary"
            size="sm"
            className="!h-6 !px-2 !text-[11px]"
            disabled={!newFolderName.trim()}
            onClick={() => void handleCreateFolderSubmit()}
          >
            Add
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="!h-6 !px-1.5 !text-[11px]"
            onClick={() => {
              setCreatingFolder(false);
              setNewFolderName('');
            }}
          >
            Cancel
          </Button>
        </div>
      ) : null}

      {/* Breadcrumb Navigation & Back Button */}
      {currentMediaFolder !== '' ? (
        <div className="flex items-center justify-between gap-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] px-2 py-1.5">
          <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
            <button
              type="button"
              aria-label="Go to parent folder"
              onClick={() => setCurrentMediaFolder(getParentFolder(currentMediaFolder))}
              className="p-0.5 rounded-[2px] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-primary)] hover:bg-[var(--studio-bg-control)] shrink-0"
              title="Back"
            >
              <IconArrowLeft size={12} />
            </button>
            <button
              type="button"
              onClick={() => setCurrentMediaFolder('')}
              className="text-[11px] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)] shrink-0"
            >
              All Media
            </button>
            {breadcrumbSegments.map((seg, idx) => {
              const isLast = idx === breadcrumbSegments.length - 1;
              return (
                <div key={seg.path} className="flex items-center gap-1 min-w-0 shrink-0">
                  <span className="text-[11px] text-[var(--studio-text-disabled)]">/</span>
                  <button
                    type="button"
                    onClick={() => setCurrentMediaFolder(seg.path)}
                    className={`text-[11px] truncate max-w-[110px] ${
                      isLast
                        ? 'font-semibold text-[var(--studio-text-primary)]'
                        : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)]'
                    }`}
                  >
                    {seg.name}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* One-Click Add All Images in Current Folder */}
      {currentFolderImageCount > 0 && currentMediaFolder !== '' ? (
        <Button
          variant="default"
          size="sm"
          leadingIcon={<IconPlus size={12} />}
          onClick={() => addFolderImagesToTimeline(currentMediaFolder)}
          className="w-full justify-center"
          title="Add every image in this folder sequentially to the Image track"
        >
          Add All Images ({currentFolderImageCount}) to Timeline
        </Button>
      ) : null}

      {/* Missing File Warning Banner */}
      {missingAssets.length > 0 ? (
        <div
          role="alert"
          className="rounded-[var(--studio-radius-sm)] border border-amber-500/40 bg-amber-950/35 px-2.5 py-2 text-[11px] text-amber-200 flex items-start gap-2"
        >
          <IconAlert size={13} className="text-amber-400 shrink-0 mt-0.5" />
          <span>
            {missingAssets.length} referenced media file{missingAssets.length === 1 ? '' : 's'} missing from{' '}
            <span className="font-mono">projects/{projectId}/assets/</span>.
          </span>
        </div>
      ) : null}

      {/* API / Validation Error */}
      {mediaError ? (
        <div
          role="alert"
          className="rounded-[var(--studio-radius-sm)] border border-red-500/40 bg-red-950/40 px-2.5 py-2 text-[11px] text-red-200 flex items-start justify-between gap-2"
        >
          <span>{mediaError}</span>
          <button
            type="button"
            onClick={clearMediaError}
            className="text-[10px] underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Search & Filter Bar */}
      <div className="flex flex-col gap-2">
        <div className="relative">
          <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--studio-text-muted)]">
            <IconSearch size={12} />
          </span>
          <input
            type="search"
            aria-label="Search media assets"
            placeholder="Search all folders..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="w-full h-7 pl-7 pr-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)] placeholder:text-[var(--studio-text-disabled)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
          />
        </div>

        <div className="grid grid-cols-4 gap-1 p-0.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-subtle)]">
          {FILTER_OPTIONS.map((option) => {
            const active = filterType === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setFilterType(option.id)}
                className={`h-6 rounded-[2px] text-[11px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--studio-bg-control-hover)] text-[var(--studio-text-primary)]'
                    : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-secondary)]'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Folders Section */}
      {visibleFolders.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          {visibleFolders.map((folder) => {
            const isConfirmingDelete = confirmDeleteFolder === folder.path;
            return (
              <div
                key={folder.path}
                className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] hover:border-[var(--studio-border-strong)] transition-colors"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setCurrentMediaFolder(folder.path)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setCurrentMediaFolder(folder.path);
                    }
                  }}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <IconFolderOpen size={15} className="text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--studio-text-primary)] truncate">
                        {folder.name}
                      </div>
                      <div className="font-mono text-[10px] text-[var(--studio-text-muted)]">
                        {folder.imageCount} img · {folder.totalCount} total
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {folder.imageCount > 0 ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          addFolderImagesToTimeline(folder.path);
                        }}
                        className="px-1.5 py-0.5 rounded-[2px] text-[10px] font-medium bg-[var(--studio-accent-subtle)] text-sky-300 hover:bg-[var(--studio-accent)] hover:text-white transition-colors"
                        title={`Add all ${folder.imageCount} image(s) from "${folder.name}" sequentially to timeline`}
                      >
                        + All
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`Delete folder ${folder.name}`}
                      title="Delete folder"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteFolder(isConfirmingDelete ? null : folder.path);
                      }}
                      className="text-[var(--studio-text-muted)] hover:text-red-400 p-1 rounded-[2px]"
                    >
                      <IconTrash size={11} />
                    </button>
                  </div>
                </div>

                {isConfirmingDelete ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="px-2.5 pb-2 pt-1.5 border-t border-[var(--studio-border-subtle)] flex flex-col gap-1.5"
                  >
                    {folder.totalCount > 0 ? (
                      <label className="flex items-center gap-1.5 text-[10px] text-[var(--studio-text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={deleteFolderFiles}
                          onChange={(e) => setDeleteFolderFiles(e.target.checked)}
                          className="accent-[var(--studio-accent)]"
                        />
                        <span>Delete {folder.totalCount} file(s) inside</span>
                      </label>
                    ) : null}
                    <div className="flex items-center gap-1">
                      <Button
                        variant="primary"
                        size="sm"
                        className="!h-5 !px-2 !text-[10px] !bg-red-600 hover:!bg-red-500"
                        onClick={() => {
                          const target = folder.path;
                          setConfirmDeleteFolder(null);
                          void deleteMediaFolder(target, folder.totalCount > 0 ? deleteFolderFiles : true);
                        }}
                      >
                        Delete
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="!h-5 !px-2 !text-[10px]"
                        onClick={() => setConfirmDeleteFolder(null)}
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
      ) : null}

      {/* Assets Grid / List */}
      {isLoadingAssets && assets.length === 0 ? (
        <div className="py-10 text-center text-xs text-[var(--studio-text-muted)]">
          Loading media assets...
        </div>
      ) : isEmptyView ? (
        <div className="flex-1 min-h-[140px] border border-dashed border-[var(--studio-border-default)] rounded-[var(--studio-radius-md)] p-4 flex flex-col items-center justify-center text-center gap-2">
          <IconUpload size={18} className="text-[var(--studio-text-muted)]" />
          <div className="text-xs font-medium text-[var(--studio-text-secondary)]">
            {currentMediaFolder
              ? `Folder "${currentMediaFolder.split('/').pop()}" is empty`
              : assets.length === 0
                ? 'Drop media files or folders here'
                : 'No matching assets'}
          </div>
          <div className="text-[11px] text-[var(--studio-text-muted)]">
            {currentMediaFolder
              ? 'Click Import or drop images/audio/video here to add them inside this folder.'
              : assets.length === 0
                ? 'Supports JPG, PNG, WEBP, GIF, MP3, WAV, M4A, AAC, MP4, MOV, WEBM'
                : 'Adjust your search query or type filter.'}
          </div>
        </div>
      ) : filteredAssets.length === 0 ? null : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 gap-2">
          {filteredAssets.map((asset) => {
            const isSelected = asset.id === selectedAssetId;
            const isConfirming = confirmRemoveId === asset.id;
            const dimensions =
              asset.width && asset.height ? `${asset.width}×${asset.height}` : null;
            const duration =
              asset.type !== 'image' && asset.durationSeconds !== undefined
                ? formatMediaDuration(asset.durationSeconds)
                : null;

            return (
              <div
                key={asset.id}
                draggable={!asset.missing}
                onDragStart={(event) => startMediaDrag(event, asset)}
                onDragEnd={endMediaDrag}
                onClick={() => selectAsset(asset.id)}
                className={`group rounded-[var(--studio-radius-sm)] border overflow-hidden cursor-pointer transition-colors bg-[var(--studio-bg-elevated)] ${
                  isSelected
                    ? 'border-[var(--studio-accent)]'
                    : asset.missing
                      ? 'border-amber-500/50'
                      : 'border-[var(--studio-border-subtle)] hover:border-[var(--studio-border-strong)]'
                }`}
              >
                <div className="relative aspect-video bg-[var(--studio-bg-app)] overflow-hidden">
                  <AssetThumbnail projectId={projectId} asset={asset} />
                  <span className="absolute top-1 left-1 px-1 py-0.5 rounded-[2px] bg-black/75 font-mono text-[9px] uppercase text-[var(--studio-text-primary)]">
                    {asset.type}
                  </span>
                  {asset.missing ? (
                    <span className="absolute top-1 right-1 px-1 py-0.5 rounded-[2px] bg-amber-950/90 border border-amber-500/50 font-mono text-[9px] text-amber-300">
                      MISSING
                    </span>
                  ) : null}
                  {searchQuery.trim() && asset.folder ? (
                    <span className="absolute bottom-1 left-1 max-w-[90%] truncate px-1 py-0.5 rounded-[2px] bg-black/75 font-mono text-[9px] text-amber-300">
                      /{asset.folder}
                    </span>
                  ) : null}
                </div>

                <div className="p-2 flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      title={asset.name}
                      className="text-[11px] font-medium text-[var(--studio-text-primary)] truncate"
                    >
                      {asset.name}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${asset.name}`}
                      title="Remove asset"
                      onClick={(event) => {
                        event.stopPropagation();
                        setConfirmRemoveId(isConfirming ? null : asset.id);
                      }}
                      className="text-[var(--studio-text-muted)] hover:text-red-400 p-0.5 shrink-0"
                    >
                      <IconTrash size={11} />
                    </button>
                  </div>

                  <div className="font-mono text-[10px] text-[var(--studio-text-muted)] flex items-center justify-between gap-1.5">
                    <span className="truncate">
                      {dimensions ?? (!duration ? formatFileSize(asset.sizeBytes) : '')}
                      {duration ?? ''}
                    </span>
                    {!asset.missing ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleQuickAddAsset(asset);
                        }}
                        className="font-sans text-[10px] font-medium text-sky-400 hover:text-sky-300 shrink-0"
                        title={`Add ${asset.type} clip to timeline`}
                      >
                        + Track
                      </button>
                    ) : null}
                  </div>

                  {isConfirming ? (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="mt-1 pt-1.5 border-t border-[var(--studio-border-subtle)] flex flex-col gap-1.5"
                    >
                      <label className="flex items-center gap-1.5 text-[10px] text-[var(--studio-text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={deleteFileOnRemove}
                          onChange={(e) => setDeleteFileOnRemove(e.target.checked)}
                          className="accent-[var(--studio-accent)]"
                        />
                        <span>Delete file from disk</span>
                      </label>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="primary"
                          size="sm"
                          className="!h-5 !px-2 !text-[10px] !bg-red-600 hover:!bg-red-500"
                          onClick={() => {
                            setConfirmRemoveId(null);
                            void removeAsset(asset.id, deleteFileOnRemove);
                          }}
                        >
                          Remove
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="!h-5 !px-2 !text-[10px]"
                          onClick={() => setConfirmRemoveId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-[var(--studio-border-subtle)] border border-[var(--studio-border-subtle)] rounded-[var(--studio-radius-sm)] overflow-hidden">
          {filteredAssets.map((asset) => {
            const isSelected = asset.id === selectedAssetId;
            const isConfirming = confirmRemoveId === asset.id;
            const metaParts: string[] = [asset.type.toUpperCase()];
            if (asset.width && asset.height) metaParts.push(`${asset.width}×${asset.height}`);
            if (asset.type !== 'image' && asset.durationSeconds !== undefined) {
              metaParts.push(formatMediaDuration(asset.durationSeconds));
            }
            metaParts.push(formatFileSize(asset.sizeBytes));
            if (searchQuery.trim() && asset.folder) {
              metaParts.push(`/${asset.folder}`);
            }

            return (
              <div
                key={asset.id}
                draggable={!asset.missing}
                onDragStart={(event) => startMediaDrag(event, asset)}
                onDragEnd={endMediaDrag}
                onClick={() => selectAsset(asset.id)}
                className={`p-2 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[var(--studio-accent-subtle)]'
                    : 'bg-[var(--studio-bg-elevated)] hover:bg-[var(--studio-bg-control)]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-12 shrink-0 rounded-[2px] overflow-hidden border border-[var(--studio-border-subtle)]">
                    <AssetThumbnail projectId={projectId} asset={asset} compact />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        title={asset.name}
                        className="text-xs font-medium text-[var(--studio-text-primary)] truncate"
                      >
                        {asset.name}
                      </span>
                      {asset.missing ? (
                        <span className="font-mono text-[9px] text-amber-300 shrink-0">
                          MISSING
                        </span>
                      ) : null}
                    </div>
                    <div className="font-mono text-[10px] text-[var(--studio-text-muted)] truncate">
                      {metaParts.join(' · ')}
                    </div>
                  </div>
                  <IconButton
                    label={`Remove ${asset.name}`}
                    icon={<IconTrash size={12} />}
                    size="sm"
                    onClick={(event) => {
                      event.stopPropagation();
                      setConfirmRemoveId(isConfirming ? null : asset.id);
                    }}
                  />
                </div>

                {isConfirming ? (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="mt-2 pt-2 border-t border-[var(--studio-border-subtle)] flex items-center justify-between gap-2 flex-wrap"
                  >
                    <label className="flex items-center gap-1.5 text-[10px] text-[var(--studio-text-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={deleteFileOnRemove}
                        onChange={(e) => setDeleteFileOnRemove(e.target.checked)}
                        className="accent-[var(--studio-accent)]"
                      />
                      <span>Delete file</span>
                    </label>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="primary"
                        size="sm"
                        className="!h-6 !px-2 !text-[10px] !bg-red-600 hover:!bg-red-500"
                        onClick={() => {
                          setConfirmRemoveId(null);
                          void removeAsset(asset.id, deleteFileOnRemove);
                        }}
                      >
                        Confirm
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="!h-6 !px-2 !text-[10px]"
                        onClick={() => setConfirmRemoveId(null)}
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

      {isDragOver ? (
        <div className="pointer-events-none absolute inset-0 rounded-[var(--studio-radius-sm)] border-2 border-dashed border-[var(--studio-accent)] bg-[var(--studio-bg-app)]/70 flex items-center justify-center">
          <span className="text-xs font-medium text-[var(--studio-text-primary)]">
            {currentMediaFolder
              ? `Drop files into "${currentMediaFolder}"`
              : 'Drop media files to import'}
          </span>
        </div>
      ) : null}
    </div>
  );
}
