import {describe, expect, it} from 'vitest';
import {computeEnvelopeVolume} from '../../src/remotion/components/VideoClipLayer';
import {DEFAULT_PROJECT_SETTINGS} from '../../src/types/project';
import {createDefaultTracks, type TimelineTrack} from '../../src/types/timeline';
import {
  clampFrame,
  formatTimecode,
  framesToPixels,
  framesToSeconds,
  pixelsToFrames,
  secondsToFrames,
  validateFrameRange,
} from '../../src/utils/timing';
import {computeCompositionDurationInFrames} from '../../src/utils/validation';

describe('Timing utilities & frame math', () => {
  it('converts seconds <-> integer frames accurately at supported FPS rates', () => {
    expect(secondsToFrames(3.3333, 30)).toBe(100);
    expect(secondsToFrames(103 / 30, 30)).toBe(103);
    expect(framesToSeconds(100, 30)).toBeCloseTo(100 / 30, 4);
    expect(secondsToFrames(2.5, 24)).toBe(60);
    expect(secondsToFrames(1.5, 60)).toBe(90);
  });

  it('validates half-open [startFrame, endFrame) intervals and exact frame duration', () => {
    const check = validateFrameRange(100, 103, 300);
    expect(check.valid).toBe(true);
    expect(103 - 100).toBe(3);

    expect(validateFrameRange(100, 100).valid).toBe(false);
    expect(validateFrameRange(105, 100).valid).toBe(false);
    expect(validateFrameRange(-1, 10).valid).toBe(false);
    expect(validateFrameRange(0, 301, 300).valid).toBe(false);
  });

  it('formats SMPTE-style timecodes and clamps frames inside composition bounds', () => {
    expect(formatTimecode(0, 30)).toBe('00:00:00:00');
    expect(formatTimecode(100, 30)).toBe('00:00:03:10');
    expect(formatTimecode(1800, 30)).toBe('00:01:00:00');
    expect(clampFrame(-5, 120)).toBe(0);
    expect(clampFrame(999, 120)).toBe(119);
  });

  it('computes timeline pixel positions strictly from time * fps * zoomScale', () => {
    const fps = 30;
    const zoomScale = 2; // 2 px per frame -> 60 px/sec
    expect(framesToPixels(100, fps, zoomScale)).toBe(200);
    expect(pixelsToFrames(200, fps, zoomScale)).toBe(100);
    expect(framesToPixels(secondsToFrames(2.5, fps), fps, zoomScale)).toBe(150);
  });

  it('computes frame-based audio fade envelopes and muting accurately', () => {
    expect(computeEnvelopeVolume(0, 90, 0.8, 15, 15, false)).toBe(0);
    expect(computeEnvelopeVolume(15, 90, 0.8, 15, 15, false)).toBeCloseTo(0.8, 6);
    expect(computeEnvelopeVolume(45, 90, 0.8, 15, 15, false)).toBeCloseTo(0.8, 6);
    expect(computeEnvelopeVolume(90, 90, 0.8, 15, 15, false)).toBe(0);
    expect(computeEnvelopeVolume(45, 90, 0.8, 15, 15, true)).toBe(0);
  });
});

describe('Project duration policy & sequence duration rules', () => {
  it('enforces fixed duration policy regardless of clip end frames', () => {
    const tracks = createDefaultTracks();
    const imgTrack = tracks.find((t) => t.type === 'image')!;
    imgTrack.clips.push({
      id: 'img-1',
      trackId: imgTrack.id,
      kind: 'image',
      assetId: 'asset-1',
      startFrame: 0,
      endFrame: 1200,
      fitMode: 'cover',
      motionType: 'static',
      motionParams: {},
      position: {x: 0, y: 0},
      scale: 1,
    });

    const settings = {
      ...DEFAULT_PROJECT_SETTINGS,
      durationPolicy: 'fixed' as const,
      durationInFrames: 300,
      durationSeconds: 10,
    };

    expect(computeCompositionDurationInFrames(settings, tracks)).toBe(300);
  });

  it('fit-content derives duration from the last frame across ALL tracks including motion, music, and sfx', () => {
    const tracks: TimelineTrack[] = createDefaultTracks();
    const imageTrack = tracks.find((t) => t.type === 'image')!;
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    const musicTrack = tracks.find((t) => t.type === 'backgroundMusic')!;
    const sfxTrack = tracks.find((t) => t.type === 'sfx')!;

    imageTrack.clips.push({
      id: 'img-primary',
      trackId: imageTrack.id,
      kind: 'image',
      assetId: 'a1',
      startFrame: 0,
      endFrame: 120,
      fitMode: 'cover',
      motionType: 'zoomIn',
      motionParams: {},
      position: {x: 0, y: 0},
      scale: 1,
    });

    motionTrack.clips.push({
      id: 'mot-3f',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: 'NotificationBell',
      startFrame: 100,
      endFrame: 103,
      props: {},
    });
    motionTrack.clips.push({
      id: 'mot-beyond',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: 'LowerThird',
      startFrame: 150,
      endFrame: 240,
      props: {},
    });
    musicTrack.clips.push({
      id: 'mus-beyond',
      trackId: musicTrack.id,
      kind: 'audio',
      assetId: 'a2',
      startFrame: 0,
      endFrame: 500,
      volume: 0.4,
      fadeInFrames: 15,
      fadeOutFrames: 15,
      offsetFrames: 0,
      muted: false,
    });
    sfxTrack.clips.push({
      id: 'sfx-beyond',
      trackId: sfxTrack.id,
      kind: 'audio',
      assetId: 'a3',
      startFrame: 200,
      endFrame: 260,
      volume: 1,
      fadeInFrames: 0,
      fadeOutFrames: 0,
      offsetFrames: 0,
      muted: false,
    });

    const settings = {
      ...DEFAULT_PROJECT_SETTINGS,
      fps: 30 as const,
      durationPolicy: 'fit-content' as const,
      durationInFrames: 900,
      durationSeconds: 30,
    };

    const computed = computeCompositionDurationInFrames(settings, tracks);
    expect(computed).toBe(500);
    expect(motionTrack.clips[0].endFrame - motionTrack.clips[0].startFrame).toBe(3);
  });

  it('fit-content derives duration from motion-only timelines and defaults new projects to fit-content', () => {
    expect(DEFAULT_PROJECT_SETTINGS.durationPolicy).toBe('fit-content');
    const tracks: TimelineTrack[] = createDefaultTracks();
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    motionTrack.clips.push({
      id: 'mot-only',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: 'yt-classic-subscribe',
      presetId: 'yt-classic-subscribe',
      startFrame: 93,
      endFrame: 333,
      props: {},
    });

    const computed = computeCompositionDurationInFrames(DEFAULT_PROJECT_SETTINGS, tracks);
    expect(computed).toBe(333);
  });
});
