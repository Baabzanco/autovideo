import React, {useState} from 'react';
import type {MotionBrandConfig} from '../../presets/brand';
import type {MotionPresetDefinition} from '../../presets/types';
import type {LibraryDragPayload} from '../../types/timeline';
import {IconCopy, IconDownload, IconMaximize, IconPlus, IconTrash} from '../../components/ui';
import {PresetPreviewCanvas} from './PresetPreviewCanvas';

export type PresetThumbnailSize = 'compact' | 'medium' | 'large';

export interface PresetCardProps {
  preset: MotionPresetDefinition;
  fps: number;
  size?: PresetThumbnailSize;
  isFavorite: boolean;
  isSelected?: boolean;
  motionBrand?: MotionBrandConfig | null;
  onToggleFavorite: (presetId: string) => void;
  onAddAtPlayhead: (preset: MotionPresetDefinition) => void;
  onOpenExpandedPreview?: (preset: MotionPresetDefinition) => void;
  onDragStartPreset: (payload: LibraryDragPayload, event: React.DragEvent<HTMLDivElement>) => void;
  onDragEndPreset: () => void;
  onDeleteUserPreset?: (presetId: string) => void;
  onDuplicateUserPreset?: (presetId: string) => void;
  onRenameUserPreset?: (presetId: string, name: string) => void;
  onExportUserPreset?: (preset: MotionPresetDefinition) => void;
}

export const PresetCard: React.FC<PresetCardProps> = ({
  preset,
  fps,
  size = 'medium',
  isFavorite,
  isSelected = false,
  motionBrand,
  onToggleFavorite,
  onAddAtPlayhead,
  onOpenExpandedPreview,
  onDragStartPreset,
  onDragEndPreset,
  onDeleteUserPreset,
  onDuplicateUserPreset,
  onRenameUserPreset,
  onExportUserPreset,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState(preset.name);

  const isTransition = preset.compatibility.kind === 'transition';
  const durationSec = (preset.defaultDurationInFrames / Math.max(1, fps)).toFixed(1);
  const isCompact = size === 'compact';

  const handleDragStart = (event: React.DragEvent<HTMLDivElement>) => {
    const payload: LibraryDragPayload = {
      kind: 'preset',
      presetId: preset.id,
      name: preset.name,
      category: preset.category,
      isTransition,
      defaultDurationInFrames: preset.defaultDurationInFrames,
    };
    event.dataTransfer.setData('application/x-autovideo-drag', JSON.stringify(payload));
    event.dataTransfer.setData('application/x-studio-library-item', JSON.stringify(payload));
    event.dataTransfer.setData('text/plain', preset.name);
    event.dataTransfer.effectAllowed = 'copy';
    setIsDragging(true);
    onDragStartPreset(payload, event);
  };

  const handleDragEnd = () => {
    setIsDragging(false);
    onDragEndPreset();
  };

  const submitRename = () => {
    const clean = renameDraft.trim();
    if (clean && clean !== preset.name && onRenameUserPreset) {
      onRenameUserPreset(preset.id, clean);
    }
    setIsRenaming(false);
  };

  return (
    <div
      draggable={!isRenaming}
      data-testid={`preset-card-${preset.id}`}
      data-selected={isSelected ? 'true' : 'false'}
      data-dragging={isDragging ? 'true' : 'false'}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      className={`group relative flex flex-col gap-1.5 ${
        isCompact ? 'p-1.5' : size === 'large' ? 'p-2.5' : 'p-2'
      } rounded-[var(--studio-radius-md)] border transition-all cursor-grab active:cursor-grabbing ${
        isDragging
          ? 'opacity-65 border-[var(--studio-accent)] ring-2 ring-[var(--studio-accent)]/50 scale-[0.98]'
          : isSelected
            ? 'border-[var(--studio-accent)] bg-[var(--studio-accent)]/8 ring-1 ring-[var(--studio-accent)]/45'
            : 'border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] hover:border-[var(--studio-accent)]'
      }`}
    >
      <div className="relative">
        <PresetPreviewCanvas
          preset={preset}
          previewKey={preset.id}
          fps={fps}
          hoverDelayMs={170}
          motionBrand={motionBrand}
        />

        {/* Expand Modal Preview Button */}
        {onOpenExpandedPreview ? (
          <button
            type="button"
            data-testid={`preset-expand-${preset.id}`}
            aria-label={`Inspect expanded preview for ${preset.name}`}
            title="Expanded Preview & Details"
            onClick={(e) => {
              e.stopPropagation();
              onOpenExpandedPreview(preset);
            }}
            className="absolute top-1.5 left-1.5 w-6 h-6 rounded flex items-center justify-center bg-black/55 border border-white/25 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--studio-accent)] hover:border-white/50 transition-opacity"
          >
            <IconMaximize size={11} />
          </button>
        ) : null}
      </div>

      <div className="flex items-start justify-between gap-1 min-w-0">
        <div className="min-w-0 flex-1">
          {isRenaming ? (
            <input
              type="text"
              autoFocus
              value={renameDraft}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={submitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitRename();
                if (e.key === 'Escape') {
                  setRenameDraft(preset.name);
                  setIsRenaming(false);
                }
              }}
              className="w-full h-5 px-1.5 rounded bg-[var(--studio-bg-panel)] border border-[var(--studio-accent)] text-[11px] text-[var(--studio-text-primary)] focus:outline-none"
            />
          ) : (
            <div className="flex items-center gap-1 min-w-0">
              <span
                className="text-[11px] font-semibold text-[var(--studio-text-primary)] truncate"
                title={preset.name}
                onDoubleClick={(e) => {
                  if (preset.isUserPreset && onRenameUserPreset) {
                    e.stopPropagation();
                    setRenameDraft(preset.name);
                    setIsRenaming(true);
                  }
                }}
              >
                {preset.name}
              </span>
              {preset.isUserPreset ? (
                <span className="px-1 py-0.2 rounded bg-[var(--studio-accent)]/20 text-[var(--studio-accent)] text-[8px] font-mono uppercase shrink-0">
                  Custom
                </span>
              ) : null}
            </div>
          )}

          <div className="flex items-center gap-1 text-[9px] text-[var(--studio-text-muted)] mt-0.5 min-w-0">
            <span className="truncate">{preset.subcategory ?? preset.category}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums shrink-0">
              {preset.defaultDurationInFrames}f ({durationSec}s)
            </span>
          </div>

          {size === 'large' && preset.description ? (
            <p className="text-[10px] text-[var(--studio-text-secondary)] line-clamp-2 mt-1 leading-snug">
              {preset.description}
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            aria-label={isFavorite ? `Remove ${preset.name} from favorites` : `Add ${preset.name} to favorites`}
            aria-pressed={isFavorite}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(preset.id);
            }}
            title={isFavorite ? 'Unfavorite' : 'Favorite'}
            className={`w-6 h-6 rounded flex items-center justify-center text-xs transition-colors ${
              isFavorite
                ? 'text-amber-400 bg-amber-400/10'
                : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)] hover:bg-[var(--studio-bg-panel)]'
            }`}
          >
            {isFavorite ? '★' : '☆'}
          </button>

          {preset.isUserPreset && onDuplicateUserPreset ? (
            <button
              type="button"
              aria-label={`Duplicate custom preset ${preset.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onDuplicateUserPreset(preset.id);
              }}
              title="Duplicate preset"
              className="w-6 h-6 rounded flex items-center justify-center text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)] hover:bg-[var(--studio-bg-panel)] transition-colors"
            >
              <IconCopy size={11} />
            </button>
          ) : null}

          {preset.isUserPreset && onExportUserPreset ? (
            <button
              type="button"
              aria-label={`Export custom preset ${preset.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onExportUserPreset(preset);
              }}
              title="Export JSON"
              className="w-6 h-6 rounded flex items-center justify-center text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)] hover:bg-[var(--studio-bg-panel)] transition-colors"
            >
              <IconDownload size={11} />
            </button>
          ) : null}

          {preset.isUserPreset && onDeleteUserPreset ? (
            <button
              type="button"
              aria-label={`Delete saved preset ${preset.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onDeleteUserPreset(preset.id);
              }}
              title="Delete saved preset"
              className="w-6 h-6 rounded flex items-center justify-center text-[var(--studio-text-muted)] hover:text-red-400 hover:bg-red-500/10 transition-colors"
            >
              <IconTrash size={11} />
            </button>
          ) : null}
        </div>
      </div>

      {preset.isUserPreset && onRenameUserPreset && !isRenaming && !isCompact ? (
        <div className="flex items-center justify-between text-[9px] text-[var(--studio-text-muted)]">
          <span>User Preset</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setRenameDraft(preset.name);
              setIsRenaming(true);
            }}
            className="hover:text-[var(--studio-text-primary)] underline"
          >
            Rename
          </button>
        </div>
      ) : null}

      <button
        type="button"
        data-testid={`preset-add-${preset.id}`}
        onClick={(e) => {
          e.stopPropagation();
          onAddAtPlayhead(preset);
        }}
        className="mt-0.5 w-full h-6 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-panel)] hover:bg-[var(--studio-accent)] hover:border-[var(--studio-accent)] hover:text-[var(--studio-accent-fg)] text-[10px] font-medium text-[var(--studio-text-secondary)] flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
      >
        <IconPlus size={11} />
        <span>{isCompact ? 'Add' : isTransition ? 'Add Transition' : 'Add at Playhead'}</span>
      </button>
    </div>
  );
};
