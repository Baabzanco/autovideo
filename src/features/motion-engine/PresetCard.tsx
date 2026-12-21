import React from 'react';
import type {MotionPresetDefinition} from '../../presets/types';
import type {LibraryDragPayload} from '../../types/timeline';
import {IconPlus, IconTrash} from '../../components/ui';
import {PresetPreviewCanvas} from './PresetPreviewCanvas';

export interface PresetCardProps {
  preset: MotionPresetDefinition;
  fps: number;
  isFavorite: boolean;
  onToggleFavorite: (presetId: string) => void;
  onAddAtPlayhead: (preset: MotionPresetDefinition) => void;
  onDragStartPreset: (payload: LibraryDragPayload, event: React.DragEvent<HTMLDivElement>) => void;
  onDragEndPreset: () => void;
  onDeleteUserPreset?: (presetId: string) => void;
}

export const PresetCard: React.FC<PresetCardProps> = ({
  preset,
  fps,
  isFavorite,
  onToggleFavorite,
  onAddAtPlayhead,
  onDragStartPreset,
  onDragEndPreset,
  onDeleteUserPreset,
}) => {
  const isTransition = preset.compatibility.kind === 'transition';
  const durationSec = (preset.defaultDurationInFrames / Math.max(1, fps)).toFixed(1);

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
    onDragStartPreset(payload, event);
  };

  return (
    <div
      draggable
      data-testid={`preset-card-${preset.id}`}
      onDragStart={handleDragStart}
      onDragEnd={onDragEndPreset}
      className="group relative flex flex-col gap-1.5 p-2 rounded-[var(--studio-radius-md)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] hover:border-[var(--studio-accent)] transition-all cursor-grab active:cursor-grabbing"
    >
      <PresetPreviewCanvas
        preset={preset}
        previewKey={preset.id}
        fps={fps}
        hoverDelayMs={170}
      />

      <div className="flex items-start justify-between gap-1.5 min-w-0">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 min-w-0">
            <span className="text-[11px] font-semibold text-[var(--studio-text-primary)] truncate">
              {preset.name}
            </span>
            {preset.isUserPreset ? (
              <span className="px-1 py-0.2 rounded bg-[var(--studio-accent)]/20 text-[var(--studio-accent)] text-[8px] font-semibold uppercase shrink-0">
                Saved
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5 text-[9px] text-[var(--studio-text-muted)] mt-0.5">
            <span className="truncate">{preset.category}</span>
            <span>·</span>
            <span className="font-mono tabular-nums shrink-0">
              {preset.defaultDurationInFrames}f ({durationSec}s)
            </span>
          </div>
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

      <button
        type="button"
        data-testid={`preset-add-${preset.id}`}
        onClick={(e) => {
          e.stopPropagation();
          onAddAtPlayhead(preset);
        }}
        className="mt-0.5 w-full h-6 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-panel)] hover:bg-[var(--studio-accent)] hover:border-[var(--studio-accent)] hover:text-[var(--studio-accent-fg)] text-[10px] font-medium text-[var(--studio-text-secondary)] flex items-center justify-center gap-1 transition-colors"
      >
        <IconPlus size={11} />
        <span>{isTransition ? 'Add Transition' : 'Add at Playhead'}</span>
      </button>
    </div>
  );
};
