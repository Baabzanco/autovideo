import {useMemo, useRef} from 'react';
import {useProjectStore} from '../../store/projectStore';
import {
  buildProjectAssetUrl,
  formatFileSize,
  formatMediaDuration,
} from '../../types/media';
import type {MotionConfigField, MotionConfigValue} from '../../types/motion';
import {resolveImageMotionKeyframes} from '../../remotion/components/AnimatedImage';
import {
  IMAGE_FIT_MODES,
  IMAGE_MOTION_LABELS,
  IMAGE_MOTION_TYPES,
  MOTION_EASINGS,
  type AudioClip,
  type ImageClip,
  type ImageFitMode,
  type ImageMotionType,
  type MotionClip,
  type MotionEasing,
  type TimelineClip,
  type TimelineTrack,
  type VideoClip,
} from '../../types/timeline';
import {formatSecondsFixed} from '../../utils/timing';
import {validateTimeline} from '../../utils/validation';
import {
  Button,
  DualTimeInput,
  IconAlert,
  IconButton,
  IconShuffle,
  IconSliders,
  IconX,
  NumberInput,
  Panel,
  Select,
  Toggle,
} from '../ui';
import {DynamicPresetInspector} from './DynamicPresetInspector';

const FIT_MODE_OPTIONS = IMAGE_FIT_MODES.map((mode) => ({
  value: mode,
  label: mode.charAt(0).toUpperCase() + mode.slice(1),
}));

const MOTION_TYPE_OPTIONS = IMAGE_MOTION_TYPES.map((motion) => ({
  value: motion,
  label: IMAGE_MOTION_LABELS[motion],
}));

const EASING_OPTIONS = MOTION_EASINGS.map((easing) => ({
  value: easing,
  label: 'Linear',
}));

export interface InspectorPanelProps {
  selectedLabel?: string | null;
  onCloseMobile?: () => void;
}

export function InspectorPanel({
  selectedLabel = null,
  onCloseMobile,
}: InspectorPanelProps) {
  const projectId = useProjectStore((state) => state.projectId);
  const settings = useProjectStore((state) => state.settings);
  const assets = useProjectStore((state) => state.assets);
  const selectedAssetId = useProjectStore((state) => state.selectedAssetId);
  const tracks = useProjectStore((state) => state.tracks);
  const selectedClipIds = useProjectStore((state) => state.selectedClipIds);
  const motions = useProjectStore((state) => state.motions);

  const updateSettings = useProjectStore((state) => state.updateSettings);
  const addImageClip = useProjectStore((state) => state.addImageClip);
  const addVideoClip = useProjectStore((state) => state.addVideoClip);
  const addAudioClip = useProjectStore((state) => state.addAudioClip);
  const updateClip = useProjectStore((state) => state.updateClip);
  const duplicateClips = useProjectStore((state) => state.duplicateClips);
  const removeClips = useProjectStore((state) => state.removeClips);
  const openMotionEditor = useProjectStore((state) => state.openMotionEditor);
  const randomizeImageClipMotion = useProjectStore((state) => state.randomizeImageClipMotion);
  const importFiles = useProjectStore((state) => state.importFiles);
  const fileUploadRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const {fps} = settings;

  const validationReport = useMemo(
    () => validateTimeline(settings, tracks, assets, motions),
    [settings, tracks, assets, motions],
  );

  const primarySelectedClipId =
    selectedClipIds.length > 0 ? selectedClipIds[selectedClipIds.length - 1] : null;

  const selectedEntry = useMemo<{track: TimelineTrack; clip: TimelineClip} | null>(() => {
    if (!primarySelectedClipId) return null;
    for (const track of tracks) {
      const clip = track.clips.find((c) => c.id === primarySelectedClipId);
      if (clip) return {track, clip};
    }
    return null;
  }, [tracks, primarySelectedClipId]);

  const selectedClip = selectedEntry?.clip ?? null;
  const selectedTrack = selectedEntry?.track ?? null;
  const isTrackLocked = selectedTrack?.locked ?? false;
  const clipIssues = selectedClip
    ? validationReport.clipIssuesById[selectedClip.id] ?? []
    : [];

  const selectedMotionClip: MotionClip | null =
    selectedClip && selectedClip.kind === 'motion' ? selectedClip : null;
  const selectedMotionDef = selectedMotionClip
    ? motions.find((m) => m.id === selectedMotionClip.motionId) ?? null
    : null;

  const selectedImageClip: ImageClip | null =
    selectedClip && selectedClip.kind === 'image' ? selectedClip : null;
  const selectedVideoClip: VideoClip | null =
    selectedClip && selectedClip.kind === 'video' ? selectedClip : null;
  const selectedAudioClip: AudioClip | null =
    selectedClip && selectedClip.kind === 'audio' ? selectedClip : null;

  const selectedClipAsset =
    selectedClip && selectedClip.kind !== 'motion'
      ? assets.find((asset) => asset.id === selectedClip.assetId) ?? null
      : null;

  const selectedAsset = !selectedClip
    ? assets.find((asset) => asset.id === selectedAssetId) ?? null
    : null;

  const renderSchemaField = (
    field: MotionConfigField,
    currentVal: MotionConfigValue,
    onChange: (nextValue: MotionConfigValue) => void,
  ) => {
    const fieldId = `motion-prop-${field.key}`;

    switch (field.type) {
      case 'boolean':
        return (
          <Toggle
            key={field.key}
            id={fieldId}
            label={field.label}
            checked={Boolean(currentVal)}
            disabled={isTrackLocked}
            onChange={(checked) => onChange(checked)}
          />
        );

      case 'number':
        return (
          <NumberInput
            key={field.key}
            id={fieldId}
            label={field.label}
            min={field.min}
            max={field.max}
            step={field.step ?? 1}
            disabled={isTrackLocked}
            value={Number(currentVal)}
            onChange={(event) => {
              const parsed = Number(event.target.value);
              if (Number.isFinite(parsed)) {
                onChange(parsed);
              }
            }}
          />
        );

      case 'color':
        return (
          <div key={field.key} className="flex flex-col gap-1">
            <label
              htmlFor={fieldId}
              className="text-[11px] font-medium text-[var(--studio-text-secondary)]"
            >
              {field.label}
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label={`${field.label} picker`}
                disabled={isTrackLocked}
                value={String(currentVal)}
                onChange={(event) => onChange(event.target.value)}
                className="h-7 w-9 shrink-0 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] p-0.5 cursor-pointer disabled:opacity-50"
              />
              <input
                id={fieldId}
                type="text"
                disabled={isTrackLocked}
                value={String(currentVal)}
                onChange={(event) => onChange(event.target.value)}
                className="flex-1 min-w-0 h-7 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] font-mono text-xs text-[var(--studio-text-primary)] disabled:opacity-50"
              />
            </div>
          </div>
        );

      case 'select': {
        const opts = (field.options ?? []).map((opt) =>
          typeof opt === 'string' ? {value: opt, label: opt} : opt,
        );
        return (
          <Select
            key={field.key}
            id={fieldId}
            label={field.label}
            options={opts}
            disabled={isTrackLocked}
            value={String(currentVal)}
            onChange={(event) => onChange(event.target.value)}
          />
        );
      }

      case 'file': {
        const fileOptions = [
          {value: '', label: 'None / Default'},
          ...assets
            .filter((a) => !a.missing)
            .map((a) => ({
              value: buildProjectAssetUrl(projectId, a.relativePath),
              label: `${a.name} (${a.type})`,
            })),
        ];
        return (
          <div key={field.key} className="flex flex-col gap-1.5">
            <div className="flex items-end gap-1.5">
              <div className="flex-1 min-w-0">
                <Select
                  id={`${fieldId}-select`}
                  label={field.label}
                  options={fileOptions}
                  disabled={isTrackLocked}
                  value={String(currentVal)}
                  onChange={(event) => onChange(event.target.value)}
                />
              </div>
              <input
                ref={(el) => {
                  fileUploadRefs.current[field.key] = el;
                }}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  const beforeIds = new Set(useProjectStore.getState().assets.map((a) => a.id));
                  await importFiles([file]);
                  const latestAssets = useProjectStore.getState().assets;
                  const added =
                    latestAssets.find((a) => !beforeIds.has(a.id) && a.type === 'image') ??
                    latestAssets.find((a) => a.name === file.name && a.type === 'image');
                  if (added) {
                    onChange(buildProjectAssetUrl(projectId, added.relativePath));
                  }
                }}
              />
              <Button
                variant="default"
                size="sm"
                disabled={isTrackLocked}
                onClick={() => fileUploadRefs.current[field.key]?.click()}
                title="Upload an image into the Media Library and assign it here"
                className="shrink-0 h-7"
              >
                Upload
              </Button>
            </div>
            <input
              id={fieldId}
              type="text"
              disabled={isTrackLocked}
              placeholder="Or enter asset URL..."
              value={String(currentVal)}
              onChange={(event) => onChange(event.target.value)}
              className="w-full h-7 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)] disabled:opacity-50"
            />
          </div>
        );
      }

      case 'text':
      default:
        return (
          <div key={field.key} className="flex flex-col gap-1">
            <label
              htmlFor={fieldId}
              className="text-[11px] font-medium text-[var(--studio-text-secondary)]"
            >
              {field.label}
            </label>
            <input
              id={fieldId}
              type="text"
              disabled={isTrackLocked}
              value={String(currentVal)}
              onChange={(event) => onChange(event.target.value)}
              className="w-full h-7 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)] disabled:opacity-50 focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
            />
          </div>
        );
    }
  };

  const renderDualTimingSection = (clip: TimelineClip) => {
    const durationFrames = Math.max(1, clip.endFrame - clip.startFrame);
    return (
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
            Timing (Canonical Frames / Seconds)
          </span>
          <span className="font-mono text-[10px] tabular-nums text-[var(--studio-text-muted)]">
            [{clip.startFrame}, {clip.endFrame})
          </span>
        </div>

        <DualTimeInput
          id={`clip-${clip.id}-start`}
          label="Start"
          frames={clip.startFrame}
          fps={fps}
          minFrames={0}
          maxFrames={clip.endFrame - 1}
          disabled={isTrackLocked}
          onChangeFrames={(nextStart) => {
            if (nextStart < clip.endFrame) {
              updateClip(clip.id, {startFrame: nextStart});
            }
          }}
        />

        <DualTimeInput
          id={`clip-${clip.id}-end`}
          label="End"
          frames={clip.endFrame}
          fps={fps}
          minFrames={clip.startFrame + 1}
          disabled={isTrackLocked}
          onChangeFrames={(nextEnd) => {
            if (nextEnd > clip.startFrame) {
              updateClip(clip.id, {endFrame: nextEnd});
            }
          }}
        />

        <DualTimeInput
          id={`clip-${clip.id}-duration`}
          label="Duration"
          frames={durationFrames}
          fps={fps}
          minFrames={1}
          disabled={isTrackLocked}
          onChangeFrames={(nextDuration) => {
            const safeDur = Math.max(1, nextDuration);
            updateClip(clip.id, {endFrame: clip.startFrame + safeDur});
          }}
        />
      </div>
    );
  };

  const renderClipFooterActions = (clip: TimelineClip) => (
    <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex items-center justify-between gap-2">
      <Button
        variant="default"
        size="sm"
        disabled={isTrackLocked}
        onClick={() => duplicateClips([clip.id])}
      >
        Duplicate
      </Button>
      <Button
        variant="ghost"
        size="sm"
        disabled={isTrackLocked}
        onClick={() => removeClips([clip.id])}
        className="text-red-300 hover:enabled:text-red-200"
      >
        Remove Clip
      </Button>
    </div>
  );

  const headerTitle = selectedMotionDef
    ? selectedMotionDef.name
    : selectedClipAsset
      ? selectedClipAsset.name
      : selectedClip
        ? `${selectedTrack?.name ?? 'Timeline'} Clip`
        : selectedAsset
          ? selectedAsset.name
          : selectedLabel ?? 'No Selection';

  const headerSubtitle = selectedClip
    ? `${selectedTrack?.name ?? 'Track'} · [${selectedClip.startFrame}, ${selectedClip.endFrame}) · ${
        selectedClip.endFrame - selectedClip.startFrame
      }f (${formatSecondsFixed(selectedClip.endFrame - selectedClip.startFrame, fps, 3)}s)`
    : selectedAsset
      ? `${selectedAsset.type.toUpperCase()} asset`
      : 'Select a clip on the timeline or an asset to inspect';

  return (
    <Panel
      title="Properties Inspector"
      headerRight={
        onCloseMobile ? (
          <div className="lg:hidden">
            <IconButton label="Close inspector" icon={<IconX size={13} />} onClick={onCloseMobile} />
          </div>
        ) : undefined
      }
      className="h-full"
    >
      <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-4">
        <div className="border-b border-[var(--studio-border-subtle)] pb-3 flex items-center gap-2.5">
          <div className="h-7 w-7 shrink-0 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] flex items-center justify-center text-[var(--studio-text-muted)]">
            <IconSliders size={13} />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-medium text-[var(--studio-text-primary)] truncate">
              {headerTitle}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-[var(--studio-text-muted)] truncate">
              {headerSubtitle}
            </div>
          </div>
        </div>

        {selectedClipIds.length > 1 ? (
          <div className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] p-2.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--studio-text-primary)]">
              {selectedClipIds.length} clips selected
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="default"
                size="sm"
                onClick={() => duplicateClips(selectedClipIds)}
              >
                Duplicate All
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => removeClips(selectedClipIds)}
                className="text-red-300 hover:enabled:text-red-200"
              >
                Delete
              </Button>
            </div>
          </div>
        ) : null}

        {isTrackLocked && selectedTrack ? (
          <div
            role="status"
            className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] px-2.5 py-1.5 text-[11px] text-[var(--studio-text-secondary)]"
          >
            Track "{selectedTrack.name}" is locked. Unlock to edit clip properties.
          </div>
        ) : null}

        {clipIssues.length > 0 ? (
          <div
            role="alert"
            className={`rounded-[var(--studio-radius-sm)] border px-2.5 py-2 text-[11px] flex flex-col gap-1 ${
              clipIssues.some((i) => i.severity === 'error')
                ? 'border-red-500/40 bg-red-950/40 text-red-200'
                : 'border-amber-500/40 bg-amber-950/35 text-amber-200'
            }`}
          >
            {clipIssues.map((issue) => (
              <div key={issue.id} className="flex items-start gap-1.5">
                <IconAlert size={13} className="shrink-0 mt-0.5" />
                <span>{issue.message}</span>
              </div>
            ))}
          </div>
        ) : null}

        {/* MOTION PRESET INSPECTOR (Schema-Driven) */}
        {selectedMotionClip && selectedMotionClip.presetId ? (
          <DynamicPresetInspector
            clip={selectedMotionClip}
            trackLocked={isTrackLocked}
          />
        ) : selectedMotionClip && selectedMotionDef ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-[var(--studio-text-muted)]">Motion Preset</span>
                <span className="font-medium text-[var(--studio-text-primary)] truncate">
                  {selectedMotionDef.name} · {selectedMotionDef.category}
                </span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  useProjectStore.getState().setCurrentFrame(selectedMotionClip.startFrame)
                }
                title="Move playhead to this motion clip so you can drag it on the monitor"
              >
                Jump to Clip
              </Button>
            </div>

            {renderDualTimingSection(selectedMotionClip)}

            <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
                  Position &amp; Scale (Drag on Monitor)
                </span>
                <button
                  type="button"
                  disabled={isTrackLocked}
                  onClick={() =>
                    updateClip(selectedMotionClip.id, {
                      position: {x: 0, y: 0},
                      scale: 1,
                    })
                  }
                  className="text-[10px] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)] disabled:opacity-50"
                >
                  Reset
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <NumberInput
                  id="motion-pos-x"
                  label="Pos X"
                  unit="px"
                  disabled={isTrackLocked}
                  value={selectedMotionClip.position?.x ?? 0}
                  onChange={(event) =>
                    updateClip(selectedMotionClip.id, {
                      position: {
                        x: Number(event.target.value) || 0,
                        y: selectedMotionClip.position?.y ?? 0,
                      },
                    })
                  }
                />
                <NumberInput
                  id="motion-pos-y"
                  label="Pos Y"
                  unit="px"
                  disabled={isTrackLocked}
                  value={selectedMotionClip.position?.y ?? 0}
                  onChange={(event) =>
                    updateClip(selectedMotionClip.id, {
                      position: {
                        x: selectedMotionClip.position?.x ?? 0,
                        y: Number(event.target.value) || 0,
                      },
                    })
                  }
                />
                <NumberInput
                  id="motion-scale"
                  label="Scale"
                  step={0.05}
                  min={0.1}
                  max={5}
                  disabled={isTrackLocked}
                  value={selectedMotionClip.scale ?? 1}
                  onChange={(event) => {
                    const val = Number(event.target.value);
                    if (Number.isFinite(val) && val > 0) {
                      updateClip(selectedMotionClip.id, {scale: val});
                    }
                  }}
                />
              </div>

              <div className="grid grid-cols-3 gap-1">
                {[
                  {label: 'Top Left', x: -Math.round(settings.width * 0.28), y: -Math.round(settings.height * 0.28)},
                  {label: 'Center', x: 0, y: 0},
                  {label: 'Top Right', x: Math.round(settings.width * 0.28), y: -Math.round(settings.height * 0.28)},
                  {label: 'Bottom Left', x: -Math.round(settings.width * 0.28), y: Math.round(settings.height * 0.28)},
                  {label: 'Bottom', x: 0, y: Math.round(settings.height * 0.28)},
                  {label: 'Bottom Right', x: Math.round(settings.width * 0.28), y: Math.round(settings.height * 0.28)},
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={isTrackLocked}
                    onClick={() =>
                      updateClip(selectedMotionClip.id, {
                        position: {x: preset.x, y: preset.y},
                      })
                    }
                    className="h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] hover:bg-[var(--studio-bg-control-hover)] text-[10px] text-[var(--studio-text-secondary)] disabled:opacity-50 truncate"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <span className="text-[10px] text-[var(--studio-text-muted)]">
                Drag directly on the Program Monitor when paused at this clip&apos;s frames to move it freely.
              </span>
            </div>

            <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5">
              <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
                Motion Parameters
              </span>
              {selectedMotionDef.configSchema.length === 0 ? (
                <span className="text-[11px] text-[var(--studio-text-muted)]">
                  This motion exposes no configurable parameters.
                </span>
              ) : (
                selectedMotionDef.configSchema.map((field) => {
                  const val = selectedMotionClip.props[field.key] ?? field.default;
                  return renderSchemaField(field, val, (nextVal) =>
                    updateClip(selectedMotionClip.id, {
                      props: {[field.key]: nextVal},
                    }),
                  );
                })
              )}
            </div>

            <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex items-center justify-between gap-2 flex-wrap">
              <Button
                variant="default"
                size="sm"
                onClick={() => openMotionEditor(selectedMotionDef.id)}
              >
                Edit TSX
              </Button>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="default"
                  size="sm"
                  disabled={isTrackLocked}
                  onClick={() => duplicateClips([selectedMotionClip.id])}
                >
                  Duplicate
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={isTrackLocked}
                  onClick={() => removeClips([selectedMotionClip.id])}
                  className="text-red-300 hover:enabled:text-red-200"
                >
                  Remove
                </Button>
              </div>
            </div>
          </div>
        ) : selectedImageClip ? (
          /* IMAGE CLIP INSPECTOR */
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 text-[11px]">
              <span className="text-[var(--studio-text-muted)]">Source Asset</span>
              <span className="font-mono text-[var(--studio-text-primary)] truncate">
                {selectedClipAsset?.relativePath ?? selectedImageClip.assetId}
              </span>
            </div>

            {renderDualTimingSection(selectedImageClip)}

            <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5">
              <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
                Transform &amp; Fit
              </span>
              <Select
                id="clip-fit-mode"
                label="Fit Mode"
                disabled={isTrackLocked}
                options={FIT_MODE_OPTIONS}
                value={selectedImageClip.fitMode}
                onChange={(event) =>
                  updateClip(selectedImageClip.id, {
                    fitMode: event.target.value as ImageFitMode,
                  })
                }
              />

              <div className="grid grid-cols-3 gap-2">
                <NumberInput
                  id="clip-pos-x"
                  label="Pos X"
                  unit="px"
                  disabled={isTrackLocked}
                  value={selectedImageClip.position.x}
                  onChange={(event) =>
                    updateClip(selectedImageClip.id, {
                      position: {
                        x: Number(event.target.value) || 0,
                        y: selectedImageClip.position.y,
                      },
                    })
                  }
                />
                <NumberInput
                  id="clip-pos-y"
                  label="Pos Y"
                  unit="px"
                  disabled={isTrackLocked}
                  value={selectedImageClip.position.y}
                  onChange={(event) =>
                    updateClip(selectedImageClip.id, {
                      position: {
                        x: selectedImageClip.position.x,
                        y: Number(event.target.value) || 0,
                      },
                    })
                  }
                />
                <NumberInput
                  id="clip-scale"
                  label="Scale"
                  step={0.05}
                  min={0.1}
                  max={10}
                  disabled={isTrackLocked}
                  value={selectedImageClip.scale}
                  onChange={(event) => {
                    const val = Number(event.target.value);
                    if (Number.isFinite(val) && val > 0) {
                      updateClip(selectedImageClip.id, {scale: val});
                    }
                  }}
                />
              </div>
            </div>

            {(() => {
              const resolvedKf = resolveImageMotionKeyframes(
                selectedImageClip.motionType,
                selectedImageClip.motionParams,
              );
              const updateKeyframeOverride = (
                key: 'startScale' | 'endScale' | 'startX' | 'endX' | 'startY' | 'endY',
                nextVal: number,
              ) => {
                if (!Number.isFinite(nextVal)) return;
                updateClip(selectedImageClip.id, {
                  motionType: 'custom',
                  motionParams: {
                    ...selectedImageClip.motionParams,
                    ...resolvedKf,
                    [key]: nextVal,
                  },
                });
              };
              const intensityVal = selectedImageClip.motionParams.intensity ?? 0.16;

              return (
                <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
                      Zoom &amp; Pan Motion
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isTrackLocked}
                        leadingIcon={<IconShuffle size={11} />}
                        className="!h-6 !px-1.5 !text-[10px]"
                        onClick={() => randomizeImageClipMotion(selectedImageClip.id)}
                        title="Pick a new random zoom/pan effect for this image"
                      >
                        Randomize
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isTrackLocked}
                        className="!h-6 !px-1.5 !text-[10px]"
                        onClick={() =>
                          updateClip(selectedImageClip.id, {
                            motionType: 'static',
                            position: {x: 0, y: 0},
                            scale: 1,
                            motionParams: {
                              intensity: 0.16,
                              easing: 'easeInOut',
                              startScale: undefined,
                              endScale: undefined,
                              startX: undefined,
                              endX: undefined,
                              startY: undefined,
                              endY: undefined,
                            },
                          })
                        }
                        title="Reset motion, scale, and position"
                      >
                        Reset
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    <Select
                      id="clip-motion-type"
                      label="Motion Type"
                      disabled={isTrackLocked}
                      options={MOTION_TYPE_OPTIONS}
                      value={selectedImageClip.motionType}
                      onChange={(event) => {
                        const nextType = event.target.value as ImageMotionType;
                        if (nextType === 'custom') {
                          updateClip(selectedImageClip.id, {
                            motionType: 'custom',
                            motionParams: {
                              ...selectedImageClip.motionParams,
                              ...resolvedKf,
                            },
                          });
                        } else {
                          updateClip(selectedImageClip.id, {
                            motionType: nextType,
                            motionParams: {
                              ...selectedImageClip.motionParams,
                              startScale: undefined,
                              endScale: undefined,
                              startX: undefined,
                              endX: undefined,
                              startY: undefined,
                              endY: undefined,
                            },
                          });
                        }
                      }}
                    />
                    <Select
                      id="clip-motion-easing"
                      label="Easing"
                      disabled={isTrackLocked}
                      options={EASING_OPTIONS}
                      value="linear"
                      onChange={(event) =>
                        updateClip(selectedImageClip.id, {
                          motionParams: {easing: event.target.value as MotionEasing},
                        })
                      }
                    />
                  </div>

                  {selectedImageClip.motionType !== 'static' &&
                  selectedImageClip.motionType !== 'custom' ? (
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <label
                          htmlFor="clip-intensity-slider"
                          className="font-medium text-[var(--studio-text-secondary)]"
                        >
                          Motion Intensity
                        </label>
                        <span className="font-mono text-[10px] tabular-nums text-[var(--studio-text-muted)]">
                          {Math.round(intensityVal * 100)}%
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          id="clip-intensity-slider"
                          type="range"
                          min={0}
                          max={0.5}
                          step={0.01}
                          disabled={isTrackLocked}
                          value={Math.min(0.5, Math.max(0, intensityVal))}
                          onChange={(event) => {
                            const val = Number(event.target.value);
                            if (Number.isFinite(val)) {
                              updateClip(selectedImageClip.id, {
                                motionParams: {intensity: val},
                              });
                            }
                          }}
                          className="flex-1 accent-[var(--studio-accent)] cursor-pointer disabled:opacity-50"
                        />
                        <input
                          id="clip-intensity"
                          aria-label="Motion Intensity value"
                          type="number"
                          step={0.02}
                          min={0}
                          max={0.6}
                          disabled={isTrackLocked}
                          value={intensityVal}
                          onChange={(event) => {
                            const val = Number(event.target.value);
                            if (Number.isFinite(val) && val >= 0 && val <= 0.6) {
                              updateClip(selectedImageClip.id, {
                                motionParams: {intensity: val},
                              });
                            }
                          }}
                          className="w-14 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[11px] tabular-nums text-[var(--studio-text-primary)] disabled:opacity-50"
                        />
                      </div>
                    </div>
                  ) : null}

                  <div className="flex flex-col gap-1.5 pt-1">
                    <span className="text-[10px] text-[var(--studio-text-muted)]">
                      Keyframes (editing switches to Custom)
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <NumberInput
                        id="clip-start-scale"
                        label="Start Scale"
                        step={0.02}
                        min={0.1}
                        max={5}
                        disabled={isTrackLocked}
                        value={resolvedKf.startScale}
                        onChange={(event) =>
                          updateKeyframeOverride('startScale', Number(event.target.value))
                        }
                      />
                      <NumberInput
                        id="clip-end-scale"
                        label="End Scale"
                        step={0.02}
                        min={0.1}
                        max={5}
                        disabled={isTrackLocked}
                        value={resolvedKf.endScale}
                        onChange={(event) =>
                          updateKeyframeOverride('endScale', Number(event.target.value))
                        }
                      />
                      <NumberInput
                        id="clip-start-x"
                        label="Start Pan X"
                        unit="%"
                        step={0.5}
                        disabled={isTrackLocked}
                        value={resolvedKf.startX}
                        onChange={(event) =>
                          updateKeyframeOverride('startX', Number(event.target.value))
                        }
                      />
                      <NumberInput
                        id="clip-end-x"
                        label="End Pan X"
                        unit="%"
                        step={0.5}
                        disabled={isTrackLocked}
                        value={resolvedKf.endX}
                        onChange={(event) =>
                          updateKeyframeOverride('endX', Number(event.target.value))
                        }
                      />
                      <NumberInput
                        id="clip-start-y"
                        label="Start Pan Y"
                        unit="%"
                        step={0.5}
                        disabled={isTrackLocked}
                        value={resolvedKf.startY}
                        onChange={(event) =>
                          updateKeyframeOverride('startY', Number(event.target.value))
                        }
                      />
                      <NumberInput
                        id="clip-end-y"
                        label="End Pan Y"
                        unit="%"
                        step={0.5}
                        disabled={isTrackLocked}
                        value={resolvedKf.endY}
                        onChange={(event) =>
                          updateKeyframeOverride('endY', Number(event.target.value))
                        }
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {renderClipFooterActions(selectedImageClip)}
          </div>
        ) : selectedVideoClip ? (
          /* VIDEO CLIP INSPECTOR */
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 text-[11px]">
              <span className="text-[var(--studio-text-muted)]">Source Video</span>
              <span className="font-mono text-[var(--studio-text-primary)] truncate">
                {selectedClipAsset?.relativePath ?? selectedVideoClip.assetId}
              </span>
            </div>

            {renderDualTimingSection(selectedVideoClip)}

            <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5">
              <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
                Transform &amp; Trim
              </span>
              <Select
                id="video-fit-mode"
                label="Fit Mode"
                disabled={isTrackLocked}
                options={FIT_MODE_OPTIONS}
                value={selectedVideoClip.fitMode}
                onChange={(event) =>
                  updateClip(selectedVideoClip.id, {
                    fitMode: event.target.value as ImageFitMode,
                  })
                }
              />

              <div className="grid grid-cols-3 gap-2">
                <NumberInput
                  id="video-pos-x"
                  label="Pos X"
                  unit="px"
                  disabled={isTrackLocked}
                  value={selectedVideoClip.position.x}
                  onChange={(event) =>
                    updateClip(selectedVideoClip.id, {
                      position: {
                        x: Number(event.target.value) || 0,
                        y: selectedVideoClip.position.y,
                      },
                    })
                  }
                />
                <NumberInput
                  id="video-pos-y"
                  label="Pos Y"
                  unit="px"
                  disabled={isTrackLocked}
                  value={selectedVideoClip.position.y}
                  onChange={(event) =>
                    updateClip(selectedVideoClip.id, {
                      position: {
                        x: selectedVideoClip.position.x,
                        y: Number(event.target.value) || 0,
                      },
                    })
                  }
                />
                <NumberInput
                  id="video-scale"
                  label="Scale"
                  step={0.05}
                  min={0.1}
                  max={10}
                  disabled={isTrackLocked}
                  value={selectedVideoClip.scale}
                  onChange={(event) => {
                    const val = Number(event.target.value);
                    if (Number.isFinite(val) && val > 0) {
                      updateClip(selectedVideoClip.id, {scale: val});
                    }
                  }}
                />
              </div>

              <DualTimeInput
                id={`video-${selectedVideoClip.id}-offset`}
                label="Source Trim / Offset"
                frames={selectedVideoClip.offsetFrames}
                fps={fps}
                minFrames={0}
                disabled={isTrackLocked}
                onChangeFrames={(nextOffset) =>
                  updateClip(selectedVideoClip.id, {offsetFrames: nextOffset})
                }
              />
            </div>

            <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5">
              <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
                Audio &amp; Fades
              </span>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--studio-text-secondary)]">
                  Volume
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[var(--studio-text-primary)]">
                  {Math.round(selectedVideoClip.volume * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Video clip volume"
                min={0}
                max={2}
                step={0.05}
                disabled={isTrackLocked}
                value={selectedVideoClip.volume}
                onChange={(event) =>
                  updateClip(selectedVideoClip.id, {volume: Number(event.target.value)})
                }
                className="w-full h-1.5 accent-[var(--studio-accent)] cursor-pointer"
              />
              <Toggle
                id={`video-${selectedVideoClip.id}-mute`}
                label="Mute video audio"
                checked={selectedVideoClip.muted}
                disabled={isTrackLocked}
                onChange={(muted) => updateClip(selectedVideoClip.id, {muted})}
              />
              <DualTimeInput
                id={`video-${selectedVideoClip.id}-fadein`}
                label="Fade In"
                frames={selectedVideoClip.fadeInFrames}
                fps={fps}
                minFrames={0}
                disabled={isTrackLocked}
                onChangeFrames={(fadeInFrames) =>
                  updateClip(selectedVideoClip.id, {fadeInFrames})
                }
              />
              <DualTimeInput
                id={`video-${selectedVideoClip.id}-fadeout`}
                label="Fade Out"
                frames={selectedVideoClip.fadeOutFrames}
                fps={fps}
                minFrames={0}
                disabled={isTrackLocked}
                onChangeFrames={(fadeOutFrames) =>
                  updateClip(selectedVideoClip.id, {fadeOutFrames})
                }
              />
            </div>

            {renderClipFooterActions(selectedVideoClip)}
          </div>
        ) : selectedAudioClip ? (
          /* AUDIO CLIP INSPECTOR (Narration / Background Music / SFX) */
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 text-[11px]">
              <span className="text-[var(--studio-text-muted)]">Source Audio</span>
              <span className="font-mono text-[var(--studio-text-primary)] truncate">
                {selectedClipAsset?.relativePath ?? selectedAudioClip.assetId}
              </span>
            </div>

            {renderDualTimingSection(selectedAudioClip)}

            <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5">
              <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
                Gain, Fades &amp; Trim
              </span>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--studio-text-secondary)]">
                  Volume
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[var(--studio-text-primary)]">
                  {Math.round(selectedAudioClip.volume * 100)}%
                </span>
              </div>
              <input
                type="range"
                aria-label="Audio clip volume"
                min={0}
                max={2}
                step={0.05}
                disabled={isTrackLocked}
                value={selectedAudioClip.volume}
                onChange={(event) =>
                  updateClip(selectedAudioClip.id, {volume: Number(event.target.value)})
                }
                className="w-full h-1.5 accent-[var(--studio-accent)] cursor-pointer"
              />

              <Toggle
                id={`audio-${selectedAudioClip.id}-mute`}
                label="Mute clip"
                checked={selectedAudioClip.muted}
                disabled={isTrackLocked}
                onChange={(muted) => updateClip(selectedAudioClip.id, {muted})}
              />

              <DualTimeInput
                id={`audio-${selectedAudioClip.id}-offset`}
                label="Trim / Source Offset"
                frames={selectedAudioClip.offsetFrames}
                fps={fps}
                minFrames={0}
                disabled={isTrackLocked}
                onChangeFrames={(offsetFrames) =>
                  updateClip(selectedAudioClip.id, {offsetFrames})
                }
              />

              <DualTimeInput
                id={`audio-${selectedAudioClip.id}-fadein`}
                label="Fade In"
                frames={selectedAudioClip.fadeInFrames}
                fps={fps}
                minFrames={0}
                disabled={isTrackLocked}
                onChangeFrames={(fadeInFrames) =>
                  updateClip(selectedAudioClip.id, {fadeInFrames})
                }
              />

              <DualTimeInput
                id={`audio-${selectedAudioClip.id}-fadeout`}
                label="Fade Out"
                frames={selectedAudioClip.fadeOutFrames}
                fps={fps}
                minFrames={0}
                disabled={isTrackLocked}
                onChangeFrames={(fadeOutFrames) =>
                  updateClip(selectedAudioClip.id, {fadeOutFrames})
                }
              />
            </div>

            {renderClipFooterActions(selectedAudioClip)}
          </div>
        ) : selectedAsset ? (
          /* ASSET INSPECTOR */
          <div className="flex flex-col gap-3">
            {selectedAsset.missing ? (
              <div
                role="alert"
                className="rounded-[var(--studio-radius-sm)] border border-amber-500/40 bg-amber-950/35 px-2.5 py-2 text-[11px] text-amber-200 flex items-start gap-2"
              >
                <IconAlert size={13} className="text-amber-400 shrink-0 mt-0.5" />
                <span>Referenced file is missing on disk.</span>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5 text-xs">
              <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
                Asset Metadata
              </span>
              <div className="grid grid-cols-[88px_1fr] gap-y-1.5 text-[11px]">
                <span className="text-[var(--studio-text-muted)]">Relative Path</span>
                <span className="font-mono text-[var(--studio-text-primary)] break-all">
                  {selectedAsset.relativePath}
                </span>
                <span className="text-[var(--studio-text-muted)]">File Size</span>
                <span className="font-mono tabular-nums text-[var(--studio-text-primary)]">
                  {formatFileSize(selectedAsset.sizeBytes)}
                </span>
                {selectedAsset.width && selectedAsset.height ? (
                  <>
                    <span className="text-[var(--studio-text-muted)]">Dimensions</span>
                    <span className="font-mono tabular-nums text-[var(--studio-text-primary)]">
                      {selectedAsset.width} × {selectedAsset.height}
                    </span>
                  </>
                ) : null}
                {selectedAsset.durationSeconds !== undefined ? (
                  <>
                    <span className="text-[var(--studio-text-muted)]">Duration</span>
                    <span className="font-mono tabular-nums text-[var(--studio-text-primary)]">
                      {formatMediaDuration(selectedAsset.durationSeconds)}
                    </span>
                  </>
                ) : null}
                {selectedAsset.codec ? (
                  <>
                    <span className="text-[var(--studio-text-muted)]">Codec</span>
                    <span className="font-mono text-[var(--studio-text-primary)]">
                      {selectedAsset.codec}
                    </span>
                  </>
                ) : null}
              </div>
            </div>

            {selectedAsset.type === 'image' && !selectedAsset.missing ? (
              <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => addImageClip({assetId: selectedAsset.id})}
                >
                  Add to Image Track
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() =>
                    updateSettings({
                      backgroundImage: buildProjectAssetUrl(projectId, selectedAsset.relativePath),
                    })
                  }
                >
                  Use as Stage Background
                </Button>
              </div>
            ) : null}

            {selectedAsset.type === 'video' && !selectedAsset.missing ? (
              <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => addVideoClip(selectedAsset.id)}
                >
                  Add to Video Track
                </Button>
              </div>
            ) : null}

            {selectedAsset.type === 'audio' && !selectedAsset.missing ? (
              <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => addAudioClip(selectedAsset.id, 'narration')}
                >
                  Add to Narration Track
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => addAudioClip(selectedAsset.id, 'backgroundMusic')}
                >
                  Add to Music Track
                </Button>
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => addAudioClip(selectedAsset.id, 'sfx')}
                >
                  Add to SFX Track
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-2 text-xs text-[var(--studio-text-muted)]">
            <span>
              Click any clip on the timeline to inspect and edit its canonical frames, transform, audio envelope, or motion parameters.
            </span>
            <span className="text-[11px] text-[var(--studio-text-disabled)]">
              Tip: Drag assets from Media Library or motions from Motion Library directly onto compatible tracks. Hold Shift or Ctrl/Cmd to multi-select clips.
            </span>
          </div>
        )}
      </div>
    </Panel>
  );
}
