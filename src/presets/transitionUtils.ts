import {clamp01} from './easing';
import type {MediaAsset} from '../types/media';
import type {ImageClip, MotionClip, TimelineTrack, VideoClip} from '../types/timeline';

export type TransitionSourceClip = ImageClip | VideoClip;

/** Deterministic pseudo-random value in [-1, 1]. */
export function seededNoise1D(seed: number, index: number): number {
  const x = Math.sin((seed * 127.1 + index * 311.7) * 0.13) * 43758.5453123;
  return (x - Math.floor(x)) * 2 - 1;
}

/**
 * Maps hover preview progress into:
 *   [0 .. 0.20] -> outgoing hold (p = 0)
 *   [0.20 .. 0.80] -> full transition (p = 0 -> 1)
 *   [0.80 .. 1.00] -> incoming hold (p = 1)
 * Prevents the loop reset from looking like part of the transition.
 */
export function computeTransitionPreviewProgress(localFrame: number, totalFrames: number): number {
  const t = clamp01(localFrame / Math.max(1, totalFrames - 1));
  if (t <= 0.2) return 0;
  if (t >= 0.8) return 1;
  return (t - 0.2) / 0.6;
}

/**
 * Builds a deterministic torn-paper edge polygon (CSS clip-path polygon coords in %)
 * along the given direction so preview and export match identically.
 */
export function buildPaperTearClipPath(options: {
  progress: number;
  direction: string;
  roughness: number; // 0..1
  amplitude: number; // % wobble
  seed: number;
  edgeOffsetPct?: number; // positive offsets the tear line forward for the paper backing strip
}): string {
  const {progress, direction, roughness, amplitude, seed, edgeOffsetPct = 0} = options;
  const segments = Math.max(10, Math.round(12 + roughness * 24));
  const amp = Math.max(0.5, amplitude);
  const pPct = progress * (100 + amp * 2.4) - amp * 1.2 + edgeOffsetPct;

  const isHorizontal = direction === 'left' || direction === 'right';
  const points: string[] = [];

  if (!isHorizontal) {
    // Top-to-bottom or bottom-to-top tear
    const fromBottom = direction === 'up';
    for (let i = 0; i <= segments; i += 1) {
      const frac = i / segments;
      const x = frac * 100;
      const jitter =
        (seededNoise1D(seed, i) * 0.68 + seededNoise1D(seed + 19, i * 2) * 0.32) *
        amp *
        (0.35 + roughness * 0.65);
      const rawY = fromBottom ? 100 - pPct + jitter : pPct + jitter;
      points.push(`${x.toFixed(2)}% ${rawY.toFixed(2)}%`);
    }
    if (fromBottom) {
      return `polygon(${points.join(', ')}, 100% 100%, 0% 100%)`;
    }
    return `polygon(0% 0%, 100% 0%, ${points.reverse().join(', ')})`;
  }

  // Left-to-right or right-to-left tear
  const fromRight = direction === 'left';
  for (let i = 0; i <= segments; i += 1) {
    const frac = i / segments;
    const y = frac * 100;
    const jitter =
      (seededNoise1D(seed, i) * 0.68 + seededNoise1D(seed + 31, i * 2) * 0.32) *
      amp *
      (0.35 + roughness * 0.65);
    const rawX = fromRight ? 100 - pPct + jitter : pPct + jitter;
    points.push(`${rawX.toFixed(2)}% ${y.toFixed(2)}%`);
  }
  if (fromRight) {
    return `polygon(${points.join(', ')}, 100% 100%, 100% 0%)`;
  }
  return `polygon(0% 0%, ${points.join(', ')}, 0% 100%)`;
}

/**
 * Generates normalized N-point polar vertex rings in SVG 0..100 space so Shape Morph
 * smoothly interpolates between circle, rounded-square, diamond, hexagon, and triangle.
 */
export function getShapeVertices(shape: string, count = 24): Array<{x: number; y: number}> {
  const verts: Array<{x: number; y: number}> = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let r = 50;

    if (shape === 'diamond') {
      r = 50 / (Math.abs(cos) + Math.abs(sin));
    } else if (shape === 'rect' || shape === 'square') {
      const m = Math.max(Math.abs(cos), Math.abs(sin));
      r = 46 / Math.max(0.001, m);
    } else if (shape === 'roundedRect') {
      // Superellipse exponent n = 4 gives a crisp rounded square
      const denom = Math.pow(Math.pow(Math.abs(cos), 4) + Math.pow(Math.abs(sin), 4), 0.25);
      r = 47 / Math.max(0.001, denom);
    } else if (shape === 'hexagon') {
      const sector = ((angle + Math.PI / 2) % (Math.PI / 3) + Math.PI / 3) % (Math.PI / 3);
      r = 48 * Math.cos(Math.PI / 6) / Math.max(0.001, Math.cos(sector - Math.PI / 6));
    } else if (shape === 'star') {
      r = i % 2 === 0 ? 50 : 24;
    } else {
      // circle
      r = 48;
    }

    verts.push({x: 50 + cos * r, y: 50 + sin * r});
  }
  return verts;
}

export function interpolateShapePolygon(
  fromShape: string,
  toShape: string,
  t: number,
  count = 24,
): string {
  const u = clamp01(t);
  const a = getShapeVertices(fromShape, count);
  const b = getShapeVertices(toShape, count);
  const pts = a.map((pa, i) => {
    const pb = b[i];
    const x = pa.x + (pb.x - pa.x) * u;
    const y = pa.y + (pb.y - pa.y) * u;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  return pts.join(' ');
}

export interface TransitionHandleReport {
  valid: boolean;
  boundaryFrame: number;
  outgoingClip: TransitionSourceClip | null;
  incomingClip: TransitionSourceClip | null;
  requiredBeforeFrames: number;
  requiredAfterFrames: number;
  availableBeforeFrames: number;
  availableAfterFrames: number;
  missingBeforeFrames: number;
  missingAfterFrames: number;
  maxSafeDurationFrames: number;
  warning: string | null;
}

/**
 * Finds the outgoing and incoming visual clips meeting at a transition boundary.
 */
export function resolveTransitionNeighbors(
  tracks: ReadonlyArray<TimelineTrack>,
  transitionClip: MotionClip,
): {
  boundaryFrame: number;
  outgoingClip: TransitionSourceClip | null;
  incomingClip: TransitionSourceClip | null;
} {
  const dur = Math.max(1, transitionClip.endFrame - transitionClip.startFrame);
  const boundaryFrame =
    transitionClip.transition?.boundaryFrame ??
    transitionClip.startFrame + Math.floor(dur / 2);
  const targetTrackId = transitionClip.transition?.targetTrackId;

  const candidateTracks: TimelineTrack[] = [];
  if (targetTrackId) {
    const t = tracks.find((tr) => tr.id === targetTrackId);
    if (t && (t.type === 'video' || t.type === 'image')) candidateTracks.push(t);
  }
  // Fallback to any visible video/image track with clips near the boundary
  for (const t of tracks) {
    if ((t.type === 'video' || t.type === 'image') && t.visible && !candidateTracks.includes(t)) {
      candidateTracks.push(t);
    }
  }

  for (const track of candidateTracks) {
    const visualClips = track.clips.filter(
      (c): c is TransitionSourceClip => c.kind === 'image' || c.kind === 'video',
    );
    const outgoing =
      visualClips.find((c) => Math.abs(c.endFrame - boundaryFrame) <= 2) ??
      visualClips.find((c) => c.startFrame < boundaryFrame && c.endFrame > boundaryFrame) ??
      null;
    const incoming =
      visualClips.find((c) => Math.abs(c.startFrame - boundaryFrame) <= 2) ??
      visualClips.find(
        (c) => c.id !== outgoing?.id && c.startFrame < boundaryFrame && c.endFrame > boundaryFrame,
      ) ??
      null;

    if (outgoing || incoming) {
      return {boundaryFrame, outgoingClip: outgoing, incomingClip: incoming};
    }
  }

  return {boundaryFrame, outgoingClip: null, incomingClip: null};
}

/**
 * Validates whether outgoing and incoming timeline clips (and source video durations)
 * have enough media handles to cover the transition without silent black frames.
 */
export function validateTransitionHandles(
  tracks: ReadonlyArray<TimelineTrack>,
  assets: ReadonlyArray<MediaAsset>,
  transitionClip: MotionClip,
  fps: number,
): TransitionHandleReport {
  const safeFps = Math.max(1, fps);
  const dur = Math.max(2, transitionClip.transition?.durationInFrames ?? transitionClip.endFrame - transitionClip.startFrame);
  const alignment = transitionClip.transition?.alignment ?? 'center';
  const {boundaryFrame, outgoingClip, incomingClip} = resolveTransitionNeighbors(tracks, transitionClip);

  const requiredBeforeFrames =
    alignment === 'start' ? 0 : alignment === 'end' ? dur : Math.floor(dur / 2);
  const requiredAfterFrames = dur - requiredBeforeFrames;

  const assetMap = new Map(assets.map((a) => [a.id, a]));

  const computeAvailableTail = (clip: TransitionSourceClip | null): number => {
    if (!clip) return 0;
    const timelineSpan = Math.max(0, clip.endFrame - clip.startFrame);
    if (clip.kind === 'image') return timelineSpan;
    const asset = assetMap.get(clip.assetId);
    if (asset && typeof asset.durationSeconds === 'number' && asset.durationSeconds > 0) {
      const totalSourceFrames = Math.round(asset.durationSeconds * safeFps);
      const consumedBefore = clip.offsetFrames + Math.max(0, boundaryFrame - clip.startFrame);
      return Math.max(0, Math.min(timelineSpan, totalSourceFrames - consumedBefore));
    }
    return timelineSpan;
  };

  const computeAvailableHead = (clip: TransitionSourceClip | null): number => {
    if (!clip) return 0;
    const timelineSpan = Math.max(0, clip.endFrame - clip.startFrame);
    if (clip.kind === 'image') return timelineSpan;
    return Math.max(0, Math.min(timelineSpan, Math.max(0, clip.endFrame - boundaryFrame)));
  };

  const availableBeforeFrames = computeAvailableTail(outgoingClip);
  const availableAfterFrames = computeAvailableHead(incomingClip);

  if (!outgoingClip && !incomingClip) {
    return {
      valid: false,
      boundaryFrame,
      outgoingClip: null,
      incomingClip: null,
      requiredBeforeFrames,
      requiredAfterFrames,
      availableBeforeFrames: 0,
      availableAfterFrames: 0,
      missingBeforeFrames: requiredBeforeFrames,
      missingAfterFrames: requiredAfterFrames,
      maxSafeDurationFrames: 2,
      warning: 'No adjacent Image or Video clips found at this cut boundary.',
    };
  }

  const missingBeforeFrames = Math.max(0, requiredBeforeFrames - availableBeforeFrames);
  const missingAfterFrames = Math.max(0, requiredAfterFrames - availableAfterFrames);

  const maxSafeBefore = alignment === 'start' ? Infinity : availableBeforeFrames;
  const maxSafeAfter = alignment === 'end' ? Infinity : availableAfterFrames;
  const rawMax =
    alignment === 'center'
      ? Math.min(maxSafeBefore, maxSafeAfter) * 2
      : alignment === 'start'
        ? maxSafeAfter
        : maxSafeBefore;
  const maxSafeDurationFrames = Math.max(2, Number.isFinite(rawMax) ? Math.floor(rawMax) : dur);

  const valid = missingBeforeFrames === 0 && missingAfterFrames === 0 && Boolean(outgoingClip && incomingClip);
  let warning: string | null = null;
  if (!outgoingClip) {
    warning = 'Missing outgoing clip before the cut point. Enable freeze fallback or move transition.';
  } else if (!incomingClip) {
    warning = 'Missing incoming clip after the cut point. Enable freeze fallback or move transition.';
  } else if (missingBeforeFrames > 0 || missingAfterFrames > 0) {
    const parts: string[] = [];
    if (missingBeforeFrames > 0) parts.push(`${missingBeforeFrames}f before cut`);
    if (missingAfterFrames > 0) parts.push(`${missingAfterFrames}f after cut`);
    warning = `Insufficient media handles (${parts.join(', ')}). Clamp duration or enable freeze-frame fallback.`;
  }

  return {
    valid,
    boundaryFrame,
    outgoingClip,
    incomingClip,
    requiredBeforeFrames,
    requiredAfterFrames,
    availableBeforeFrames,
    availableAfterFrames,
    missingBeforeFrames,
    missingAfterFrames,
    maxSafeDurationFrames,
    warning,
  };
}
