import type {MediaAsset} from '../types/media';
import type {MotionDefinition} from '../types/motion';
import {FPS_OPTIONS, type ProjectSettings} from '../types/project';
import {
  PRIMARY_DURATION_TRACK_TYPES,
  type TimelineClip,
  type TimelineTrack,
} from '../types/timeline';

export type ValidationSeverity = 'error' | 'warning';

export interface TimelineValidationIssue {
  id: string;
  severity: ValidationSeverity;
  code:
    | 'INVALID_FPS'
    | 'INVALID_COMPOSITION_DURATION'
    | 'INVALID_NUMBER'
    | 'NEGATIVE_FRAME'
    | 'INVALID_RANGE'
    | 'ZERO_LENGTH'
    | 'OUT_OF_BOUNDS'
    | 'MISSING_ASSET'
    | 'WRONG_ASSET_TYPE'
    | 'MISSING_MOTION'
    | 'FADE_OVERFLOW'
    | 'SOURCE_TRIM_OUT_OF_RANGE'
    | 'TRACK_OVERLAP';
  message: string;
  trackId?: string;
  clipId?: string;
}

export interface TimelineValidationReport {
  valid: boolean;
  compositionDurationInFrames: number;
  errors: TimelineValidationIssue[];
  warnings: TimelineValidationIssue[];
  allIssues: TimelineValidationIssue[];
  clipIssuesById: Record<string, TimelineValidationIssue[]>;
}

/**
 * Computes effective composition duration in integer frames based on ProjectSettings.durationPolicy.
 * - 'fixed': strictly uses settings.durationInFrames (clips never extend composition).
 * - 'fit-content': derives duration ONLY from primary tracks (image + video + narration).
 *   Overlays (motion), backgroundMusic, and sfx tracks MUST NEVER extend composition duration.
 */
export function computeCompositionDurationInFrames(
  settings: Pick<ProjectSettings, 'durationInFrames' | 'durationPolicy'>,
  tracks: ReadonlyArray<TimelineTrack>,
): number {
  const explicitDuration =
    Number.isFinite(settings.durationInFrames) && settings.durationInFrames >= 1
      ? Math.trunc(settings.durationInFrames)
      : 1;

  if (settings.durationPolicy !== 'fit-content') {
    return explicitDuration;
  }

  let maxPrimaryEnd = 0;
  for (const track of tracks) {
    if (!PRIMARY_DURATION_TRACK_TYPES.includes(track.type)) {
      continue;
    }
    for (const clip of track.clips) {
      if (
        Number.isInteger(clip.startFrame) &&
        Number.isInteger(clip.endFrame) &&
        clip.startFrame >= 0 &&
        clip.endFrame > clip.startFrame
      ) {
        maxPrimaryEnd = Math.max(maxPrimaryEnd, clip.endFrame);
      }
    }
  }

  return maxPrimaryEnd > 0 ? maxPrimaryEnd : explicitDuration;
}

function addClipIssue(
  clipIssuesById: Record<string, TimelineValidationIssue[]>,
  issue: TimelineValidationIssue,
): void {
  if (!issue.clipId) return;
  if (!clipIssuesById[issue.clipId]) {
    clipIssuesById[issue.clipId] = [];
  }
  clipIssuesById[issue.clipId].push(issue);
}

/**
 * Validates project FPS, composition bounds, clip intervals [startFrame, endFrame),
 * missing assets/motions, fade bounds, and track overlaps.
 * Out-of-range clips produce explicit warnings and never extend composition.
 */
export function validateTimeline(
  settings: ProjectSettings,
  tracks: ReadonlyArray<TimelineTrack>,
  assets: ReadonlyArray<MediaAsset>,
  motions: ReadonlyArray<MotionDefinition>,
): TimelineValidationReport {
  const errors: TimelineValidationIssue[] = [];
  const warnings: TimelineValidationIssue[] = [];
  const clipIssuesById: Record<string, TimelineValidationIssue[]> = {};

  const pushIssue = (issue: TimelineValidationIssue) => {
    if (issue.severity === 'error') {
      errors.push(issue);
    } else {
      warnings.push(issue);
    }
    addClipIssue(clipIssuesById, issue);
  };

  if (
    typeof settings.fps !== 'number' ||
    !Number.isFinite(settings.fps) ||
    settings.fps <= 0 ||
    !FPS_OPTIONS.includes(settings.fps)
  ) {
    pushIssue({
      id: 'fps-invalid',
      severity: 'error',
      code: 'INVALID_FPS',
      message: `Invalid FPS (${String(settings.fps)}). Must be one of ${FPS_OPTIONS.join(', ')}.`,
    });
  }

  if (
    !Number.isFinite(settings.durationInFrames) ||
    !Number.isInteger(settings.durationInFrames) ||
    settings.durationInFrames < 1
  ) {
    pushIssue({
      id: 'comp-duration-invalid',
      severity: 'error',
      code: 'INVALID_COMPOSITION_DURATION',
      message: `Invalid composition duration (${String(settings.durationInFrames)} frames).`,
    });
  }

  const compositionDurationInFrames = computeCompositionDurationInFrames(settings, tracks);
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]));
  const motionMap = new Map(motions.map((motion) => [motion.id, motion]));

  for (const track of tracks) {
    const validClipsForOverlap: TimelineClip[] = [];

    for (const clip of track.clips) {
      if (
        !Number.isFinite(clip.startFrame) ||
        !Number.isFinite(clip.endFrame) ||
        !Number.isInteger(clip.startFrame) ||
        !Number.isInteger(clip.endFrame)
      ) {
        pushIssue({
          id: `${clip.id}-invalid-number`,
          severity: 'error',
          code: 'INVALID_NUMBER',
          message: `Clip "${clip.id}" on ${track.name} has non-integer or invalid frame numbers.`,
          trackId: track.id,
          clipId: clip.id,
        });
        continue;
      }

      if (clip.startFrame < 0 || clip.endFrame < 0) {
        pushIssue({
          id: `${clip.id}-negative-frame`,
          severity: 'error',
          code: 'NEGATIVE_FRAME',
          message: `Clip on ${track.name} has negative frame bounds [${clip.startFrame}, ${clip.endFrame}).`,
          trackId: track.id,
          clipId: clip.id,
        });
      }

      if (clip.endFrame === clip.startFrame) {
        pushIssue({
          id: `${clip.id}-zero-length`,
          severity: 'error',
          code: 'ZERO_LENGTH',
          message: `Clip on ${track.name} has zero length at frame ${clip.startFrame}.`,
          trackId: track.id,
          clipId: clip.id,
        });
      } else if (clip.endFrame < clip.startFrame) {
        pushIssue({
          id: `${clip.id}-end-before-start`,
          severity: 'error',
          code: 'INVALID_RANGE',
          message: `Clip on ${track.name} has endFrame (${clip.endFrame}) <= startFrame (${clip.startFrame}).`,
          trackId: track.id,
          clipId: clip.id,
        });
      }

      if (
        clip.startFrame >= compositionDurationInFrames ||
        clip.endFrame > compositionDurationInFrames
      ) {
        pushIssue({
          id: `${clip.id}-out-of-bounds`,
          severity: 'warning',
          code: 'OUT_OF_BOUNDS',
          message: `Clip on ${track.name} [${clip.startFrame}, ${clip.endFrame}) extends past composition end (${compositionDurationInFrames}f) and will be clipped without extending the composition.`,
          trackId: track.id,
          clipId: clip.id,
        });
      }

      if (clip.kind === 'motion') {
        if (clip.presetId) {
          // Schema-driven Motion Preset clip rendered deterministically via PresetRenderer
        } else {
          const motionDef = motionMap.get(clip.motionId);
          if (!motionDef) {
            pushIssue({
              id: `${clip.id}-missing-motion`,
              severity: 'error',
              code: 'MISSING_MOTION',
              message: `Motion "${clip.motionId}" is not registered in the Motion Library.`,
              trackId: track.id,
              clipId: clip.id,
            });
          } else if (motionDef.hasAudio && motionDef.assets && motionDef.assets.length === 0) {
            pushIssue({
              id: `${clip.id}-missing-motion-audio`,
              severity: 'warning',
              code: 'MISSING_ASSET',
              message: `Motion "${motionDef.name}" declares audio but lists no packaged sound assets.`,
              trackId: track.id,
              clipId: clip.id,
            });
          }
        }
      } else {
        const asset = assetMap.get(clip.assetId);
        if (!asset) {
          pushIssue({
            id: `${clip.id}-missing-asset`,
            severity: 'error',
            code: 'MISSING_ASSET',
            message: `Referenced asset "${clip.assetId}" on ${track.name} is missing from Media Library.`,
            trackId: track.id,
            clipId: clip.id,
          });
        } else {
          const expectedAssetType =
            clip.kind === 'image' ? 'image' : clip.kind === 'video' ? 'video' : 'audio';
          if (asset.type !== expectedAssetType) {
            pushIssue({
              id: `${clip.id}-wrong-type`,
              severity: 'error',
              code: 'WRONG_ASSET_TYPE',
              message: `Asset "${asset.name}" is ${asset.type}, expected ${expectedAssetType}.`,
              trackId: track.id,
              clipId: clip.id,
            });
          } else if (asset.missing) {
            pushIssue({
              id: `${clip.id}-missing-file`,
              severity: 'warning',
              code: 'MISSING_ASSET',
              message: `Asset file "${asset.name}" is missing on disk (${asset.relativePath}).`,
              trackId: track.id,
              clipId: clip.id,
            });
          }
        }
      }

      if (clip.kind === 'audio' || clip.kind === 'video') {
        if (
          !Number.isFinite(clip.offsetFrames) ||
          clip.offsetFrames < 0 ||
          !Number.isFinite(clip.fadeInFrames) ||
          clip.fadeInFrames < 0 ||
          !Number.isFinite(clip.fadeOutFrames) ||
          clip.fadeOutFrames < 0
        ) {
          pushIssue({
            id: `${clip.id}-negative-audio-frames`,
            severity: 'error',
            code: 'NEGATIVE_FRAME',
            message: `Clip on ${track.name} has negative trim/offset or fade frame counts.`,
            trackId: track.id,
            clipId: clip.id,
          });
        }

        const duration = clip.endFrame - clip.startFrame;
        if (duration > 0 && clip.fadeInFrames + clip.fadeOutFrames > duration) {
          pushIssue({
            id: `${clip.id}-fade-overflow`,
            severity: 'warning',
            code: 'FADE_OVERFLOW',
            message: `Fade In (${clip.fadeInFrames}f) + Fade Out (${clip.fadeOutFrames}f) exceeds clip duration (${duration}f) on ${track.name}.`,
            trackId: track.id,
            clipId: clip.id,
          });
        }

        const asset = assetMap.get(clip.assetId);
        if (
          asset &&
          !asset.missing &&
          typeof asset.durationSeconds === 'number' &&
          asset.durationSeconds > 0 &&
          Number.isFinite(settings.fps) &&
          settings.fps > 0
        ) {
          const sourceFrames = Math.round(asset.durationSeconds * settings.fps);
          if (clip.offsetFrames >= sourceFrames) {
            pushIssue({
              id: `${clip.id}-offset-exceeds-source`,
              severity: 'warning',
              code: 'SOURCE_TRIM_OUT_OF_RANGE',
              message: `Source trim offset (${clip.offsetFrames}f) meets or exceeds "${asset.name}" length (${sourceFrames}f).`,
              trackId: track.id,
              clipId: clip.id,
            });
          } else if (duration > 0 && clip.offsetFrames + duration > sourceFrames + 1) {
            pushIssue({
              id: `${clip.id}-duration-exceeds-source`,
              severity: 'warning',
              code: 'SOURCE_TRIM_OUT_OF_RANGE',
              message: `Offset + duration (${clip.offsetFrames + duration}f) exceeds "${asset.name}" length (${sourceFrames}f); audio ends early.`,
              trackId: track.id,
              clipId: clip.id,
            });
          }
        }
      }

      if (clip.startFrame >= 0 && clip.endFrame > clip.startFrame) {
        validClipsForOverlap.push(clip);
      }
    }

    if (track.type === 'image' || track.type === 'video' || track.type === 'narration') {
      const sorted = [...validClipsForOverlap].sort((a, b) => a.startFrame - b.startFrame);
      for (let i = 0; i < sorted.length; i += 1) {
        for (let j = i + 1; j < sorted.length; j += 1) {
          const a = sorted[i];
          const b = sorted[j];
          if (b.startFrame >= a.endFrame) break;
          const overlapStart = Math.max(a.startFrame, b.startFrame);
          const overlapEnd = Math.min(a.endFrame, b.endFrame);
          if (overlapEnd > overlapStart) {
            pushIssue({
              id: `${a.id}-${b.id}-overlap`,
              severity: 'warning',
              code: 'TRACK_OVERLAP',
              message: `${track.name} clips overlap across frames [${overlapStart}, ${overlapEnd}).`,
              trackId: track.id,
              clipId: b.id,
            });
          }
        }
      }
    }
  }

  const allIssues = [...errors, ...warnings];
  return {
    valid: errors.length === 0,
    compositionDurationInFrames,
    errors,
    warnings,
    allIssues,
    clipIssuesById,
  };
}
