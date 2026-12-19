export const DEFAULT_FPS = 30;

export function assertValidFps(fps: number): number {
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new Error(`Invalid FPS: ${fps}. Expected a positive finite number.`);
  }
  return Math.round(fps);
}

/**
 * Converts seconds to canonical integer frames.
 */
export function secondsToFrames(seconds: number, fps: number): number {
  const safeFps = assertValidFps(fps);
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new Error(`Invalid duration in seconds: ${seconds}. Expected a non-negative finite number.`);
  }
  return Math.round(seconds * safeFps);
}

/**
 * Converts canonical integer frames to seconds.
 */
export function framesToSeconds(frames: number, fps: number): number {
  const safeFps = assertValidFps(fps);
  if (!Number.isFinite(frames) || frames < 0) {
    throw new Error(`Invalid frame count: ${frames}. Expected a non-negative finite number.`);
  }
  const integerFrames = Math.trunc(frames);
  return Number((integerFrames / safeFps).toFixed(4));
}

/**
 * Formats integer frames to seconds with fixed 3-decimal precision (e.g. 100f @ 30fps -> "3.333").
 */
export function formatSecondsFixed(frames: number, fps: number, decimals = 3): string {
  const safeFps = Number.isFinite(fps) && fps > 0 ? Math.round(fps) : DEFAULT_FPS;
  const safeFrames = Number.isFinite(frames) ? Math.max(0, Math.trunc(frames)) : 0;
  return (safeFrames / safeFps).toFixed(decimals);
}

/**
 * Converts time in seconds to timeline pixel offset using canonical formula:
 * pixels = time * fps * zoomScale (where zoomScale is pixels per frame).
 */
export function timeToPixels(timeSeconds: number, fps: number, zoomScale: number): number {
  return timeSeconds * fps * zoomScale;
}

/**
 * Converts canonical integer frames to timeline pixel offset using time * fps * zoomScale.
 */
export function framesToPixels(frames: number, fps: number, zoomScale: number): number {
  const timeSeconds = frames / fps;
  return timeToPixels(timeSeconds, fps, zoomScale);
}

/**
 * Converts a timeline pixel offset back to integer frames using zoomScale (px/frame).
 */
export function pixelsToFrames(pixels: number, fps: number, zoomScale: number): number {
  if (!Number.isFinite(pixels) || !Number.isFinite(zoomScale) || zoomScale <= 0) {
    return 0;
  }
  const timeSeconds = pixels / (fps * zoomScale);
  return Math.round(timeSeconds * fps);
}

/**
 * Formats integer frames into SMPTE-style HH:MM:SS:FF timecode.
 */
export function formatTimecode(frames: number, fps: number): string {
  const safeFps = Number.isFinite(fps) && fps > 0 ? Math.round(fps) : DEFAULT_FPS;
  const clampedFrames = Number.isFinite(frames) ? Math.max(0, Math.floor(frames)) : 0;

  const framePart = clampedFrames % safeFps;
  const totalSeconds = Math.floor(clampedFrames / safeFps);
  const secondsPart = totalSeconds % 60;
  const minutesPart = Math.floor(totalSeconds / 60) % 60;
  const hoursPart = Math.floor(totalSeconds / 3600);

  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hoursPart)}:${pad(minutesPart)}:${pad(secondsPart)}:${pad(framePart)}`;
}

export interface FrameRangeValidation {
  valid: boolean;
  startFrame: number;
  endFrame: number;
  error?: string;
}

/**
 * Validates an integer frame range [startFrame, endFrame).
 */
export function validateFrameRange(
  startFrame: number,
  endFrame: number,
  maxFrames?: number,
): FrameRangeValidation {
  if (!Number.isInteger(startFrame) || !Number.isInteger(endFrame)) {
    return {
      valid: false,
      startFrame,
      endFrame,
      error: 'Frame bounds must be integers.',
    };
  }
  if (startFrame < 0) {
    return {
      valid: false,
      startFrame,
      endFrame,
      error: 'Start frame cannot be negative.',
    };
  }
  if (endFrame <= startFrame) {
    return {
      valid: false,
      startFrame,
      endFrame,
      error: 'End frame must be greater than start frame.',
    };
  }
  if (maxFrames !== undefined && endFrame > maxFrames) {
    return {
      valid: false,
      startFrame,
      endFrame,
      error: `End frame (${endFrame}) exceeds composition duration (${maxFrames} frames).`,
    };
  }

  return {
    valid: true,
    startFrame,
    endFrame,
  };
}

/**
 * Clamps a frame index to valid integer composition bounds [0, Math.max(0, totalFrames - 1)].
 */
export function clampFrame(frame: number, totalFrames: number): number {
  const safeTotal = Number.isFinite(totalFrames) ? Math.max(1, Math.floor(totalFrames)) : 1;
  const safeFrame = Number.isFinite(frame) ? Math.floor(frame) : 0;
  return Math.min(safeTotal - 1, Math.max(0, safeFrame));
}
