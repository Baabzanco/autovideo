import type {CSSProperties, FC} from 'react';
import {AbsoluteFill, Easing, Img, interpolate, useCurrentFrame} from 'remotion';
import type {
  ImageClip,
  ImageMotionParams,
  ImageMotionType,
  MotionEasing,
} from '../../types/timeline';

export interface AnimatedImageProps {
  src: string;
  clip: ImageClip;
  durationInFrames: number;
}

export interface ResolvedImageMotionKeyframes {
  startScale: number;
  endScale: number;
  startX: number;
  endX: number;
  startY: number;
  endY: number;
}

/**
 * Maximum safe CSS translate percentage for a centered image at the given scale
 * so that viewport edges never show empty/black borders.
 */
export function maxSafePanPercent(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 1) return 0;
  return ((scale - 1) / (2 * scale)) * 100 * 0.92;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Shared keyframe resolver used by BOTH the Remotion renderer and the Inspector UI
 * so displayed Start/End Scale and Pan values always match rendered frames exactly.
 */
export function resolveImageMotionKeyframes(
  motionType: ImageMotionType,
  motionParams: ImageMotionParams = {},
): ResolvedImageMotionKeyframes {
  const intensity = clamp(motionParams.intensity ?? 0.16, 0, 0.6);
  const fullScale = 1 + intensity;
  const fullPan = maxSafePanPercent(fullScale);

  // Directional zoom-in starts slightly zoomed so panning starts immediately with zero black borders.
  const dirStartScale = 1 + intensity * 0.6;
  const dirEndScale = 1 + intensity * 1.45;
  const dirStartPan = maxSafePanPercent(dirStartScale);
  const dirEndPan = maxSafePanPercent(dirEndScale) * 0.35;

  switch (motionType) {
    case 'zoomIn':
      return {
        startScale: 1,
        endScale: round2(fullScale),
        startX: 0,
        endX: 0,
        startY: 0,
        endY: 0,
      };
    case 'zoomOut':
      return {
        startScale: round2(fullScale),
        endScale: 1,
        startX: 0,
        endX: 0,
        startY: 0,
        endY: 0,
      };
    case 'zoomInRight':
      // Negative X shifts image left so viewport starts framing the RIGHT side, then sweeps left while zooming in.
      return {
        startScale: round2(dirStartScale),
        endScale: round2(dirEndScale),
        startX: round2(-dirStartPan),
        endX: round2(dirEndPan),
        startY: 0,
        endY: 0,
      };
    case 'zoomInLeft':
      // Positive X shifts image right so viewport starts framing the LEFT side, then sweeps right while zooming in.
      return {
        startScale: round2(dirStartScale),
        endScale: round2(dirEndScale),
        startX: round2(dirStartPan),
        endX: round2(-dirEndPan),
        startY: 0,
        endY: 0,
      };
    case 'zoomInUp':
      // Negative Y shifts image up so viewport starts framing the BOTTOM side, then moves upward while zooming in.
      return {
        startScale: round2(dirStartScale),
        endScale: round2(dirEndScale),
        startX: 0,
        endX: 0,
        startY: round2(-dirStartPan),
        endY: round2(dirEndPan),
      };
    case 'zoomInDown':
      // Positive Y shifts image down so viewport starts framing the TOP side, then moves downward while zooming in.
      return {
        startScale: round2(dirStartScale),
        endScale: round2(dirEndScale),
        startX: 0,
        endX: 0,
        startY: round2(dirStartPan),
        endY: round2(-dirEndPan),
      };
    case 'panLeft':
      return {
        startScale: round2(fullScale),
        endScale: round2(fullScale),
        startX: round2(fullPan),
        endX: round2(-fullPan),
        startY: 0,
        endY: 0,
      };
    case 'panRight':
      return {
        startScale: round2(fullScale),
        endScale: round2(fullScale),
        startX: round2(-fullPan),
        endX: round2(fullPan),
        startY: 0,
        endY: 0,
      };
    case 'panUp':
      return {
        startScale: round2(fullScale),
        endScale: round2(fullScale),
        startX: 0,
        endX: 0,
        startY: round2(-fullPan),
        endY: round2(fullPan),
      };
    case 'panDown':
      return {
        startScale: round2(fullScale),
        endScale: round2(fullScale),
        startX: 0,
        endX: 0,
        startY: round2(fullPan),
        endY: round2(-fullPan),
      };
    case 'custom':
      return {
        startScale: motionParams.startScale ?? 1,
        endScale: motionParams.endScale ?? round2(fullScale),
        startX: motionParams.startX ?? 0,
        endX: motionParams.endX ?? 0,
        startY: motionParams.startY ?? 0,
        endY: motionParams.endY ?? 0,
      };
    case 'static':
    default:
      return {
        startScale: 1,
        endScale: 1,
        startX: 0,
        endX: 0,
        startY: 0,
        endY: 0,
      };
  }
}

function resolveEasing(easing?: MotionEasing): (t: number) => number {
  return easing === 'linear' ? Easing.linear : Easing.inOut(Easing.cubic);
}

export const AnimatedImage: FC<AnimatedImageProps> = ({
  src,
  clip,
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const safeDuration = Math.max(1, durationInFrames);
  const lastFrame = Math.max(1, safeDuration - 1);

  const progress =
    safeDuration <= 1
      ? 0
      : interpolate(frame, [0, lastFrame], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: resolveEasing(clip.motionParams.easing),
        });

  const keyframes = resolveImageMotionKeyframes(clip.motionType, clip.motionParams);
  const motionScale = interpolate(progress, [0, 1], [keyframes.startScale, keyframes.endScale]);
  let translateXPercent = interpolate(progress, [0, 1], [keyframes.startX, keyframes.endX]);
  let translateYPercent = interpolate(progress, [0, 1], [keyframes.startY, keyframes.endY]);

  // Clamp presets inside scaled bounds on every frame so black edges never appear.
  if (clip.motionType !== 'custom' && clip.motionType !== 'static') {
    const safeLimit = maxSafePanPercent(motionScale);
    translateXPercent = clamp(translateXPercent, -safeLimit, safeLimit);
    translateYPercent = clamp(translateYPercent, -safeLimit, safeLimit);
  }

  const baseScale = clip.scale ?? 1;
  const combinedScale = baseScale * motionScale;
  const offsetX = clip.position?.x ?? 0;
  const offsetY = clip.position?.y ?? 0;

  const objectFit: CSSProperties['objectFit'] =
    clip.fitMode === 'contain'
      ? 'contain'
      : clip.fitMode === 'stretch'
        ? 'fill'
        : clip.fitMode === 'custom'
          ? 'contain'
          : 'cover';

  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <Img
        src={src}
        style={{
          width: '100%',
          height: '100%',
          objectFit,
          transformOrigin: 'center center',
          transform: `translate3d(${offsetX}px, ${offsetY}px, 0) translate(${translateXPercent}%, ${translateYPercent}%) scale(${combinedScale})`,
        }}
      />
    </AbsoluteFill>
  );
};
