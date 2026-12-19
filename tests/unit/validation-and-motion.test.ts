import {describe, expect, it} from 'vitest';
import {
  applySmartMotion,
  buildImageTimelineJsonFromAssets,
  buildImageTimelineJsonFromClips,
  findAssetForTimelineRef,
  parseImageTimelineJson,
  pickRandomImageMotion,
} from '../../src/services/imageTimeline';
import {
  maxSafePanPercent,
  resolveImageMotionKeyframes,
} from '../../src/remotion/components/AnimatedImage';
import {listBuiltInMotions} from '../../src/services/motionRegistry';
import type {MediaAsset} from '../../src/types/media';
import {getDefaultMotionProps, motionConfigJsonSchema} from '../../src/types/motion';
import {DEFAULT_PROJECT_SETTINGS} from '../../src/types/project';
import {
  createDefaultTracks,
  MOTION_EASINGS,
  RANDOMIZABLE_IMAGE_MOTION_TYPES,
  type ImageClip,
} from '../../src/types/timeline';
import {validateTimeline} from '../../src/utils/validation';

describe('Clip validation & image timeline parsing', () => {
  const sampleAssets: MediaAsset[] = [
    {
      id: 'img-1',
      name: 'slide1.png',
      type: 'image',
      relativePath: 'assets/slide1.png',
      width: 1920,
      height: 1080,
      sizeBytes: 1024,
      importedAt: '2026-01-01T00:00:00.000Z',
      missing: false,
    },
    {
      id: 'img-2',
      name: 'slide2.png',
      type: 'image',
      relativePath: 'assets/slide2.png',
      width: 1920,
      height: 1080,
      sizeBytes: 1024,
      importedAt: '2026-01-01T00:00:00.000Z',
      missing: false,
    },
    {
      id: 'img-3',
      name: 'slide3.png',
      type: 'image',
      relativePath: 'assets/slide3.png',
      width: 1920,
      height: 1080,
      sizeBytes: 1024,
      importedAt: '2026-01-01T00:00:00.000Z',
      missing: false,
    },
    {
      id: 'aud-short',
      name: 'voice.wav',
      type: 'audio',
      relativePath: 'assets/voice.wav',
      durationSeconds: 2.0,
      sizeBytes: 4096,
      importedAt: '2026-01-01T00:00:00.000Z',
      missing: false,
    },
  ];

  it('detects missing assets, wrong asset types, missing motions, fade overflow, and out-of-range source trims', () => {
    const tracks = createDefaultTracks();
    const imgTrack = tracks.find((t) => t.type === 'image')!;
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    const narTrack = tracks.find((t) => t.type === 'narration')!;

    imgTrack.clips.push({
      id: 'bad-img',
      trackId: imgTrack.id,
      kind: 'image',
      assetId: 'aud-short', // wrong type
      startFrame: 0,
      endFrame: 60,
      fitMode: 'cover',
      motionType: 'static',
      motionParams: {},
      position: {x: 0, y: 0},
      scale: 1,
    });

    motionTrack.clips.push({
      id: 'bad-motion',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: 'NonExistentMotion',
      startFrame: 10,
      endFrame: 40,
      props: {},
    });

    narTrack.clips.push({
      id: 'trim-overflow',
      trackId: narTrack.id,
      kind: 'audio',
      assetId: 'aud-short',
      startFrame: 0,
      endFrame: 90,
      volume: 1,
      fadeInFrames: 60,
      fadeOutFrames: 60,
      offsetFrames: 10,
      muted: false,
    });

    const report = validateTimeline(
      {...DEFAULT_PROJECT_SETTINGS, fps: 30, durationInFrames: 150, durationSeconds: 5},
      tracks,
      sampleAssets,
      listBuiltInMotions(),
    );

    const codes = report.allIssues.map((issue) => issue.code);
    expect(report.valid).toBe(false);
    expect(codes).toContain('WRONG_ASSET_TYPE');
    expect(codes).toContain('MISSING_MOTION');
    expect(codes).toContain('FADE_OVERFLOW');
    expect(codes).toContain('SOURCE_TRIM_OUT_OF_RANGE');
  });

  it('parses image timeline JSON to integer frames and assigns non-repeating smart motions without altering clip durations', () => {
    const raw = {
      images: [
        {file: 'slide1.png', start: 0, end: 1.5},
        {file: 'slide2.png', start: 1.5, end: 3.0},
        {file: 'slide3.png', start: 3.0, end: 4.5},
      ],
    };

    const parsed = parseImageTimelineJson(raw, sampleAssets, 30, {smartMotion: true});
    expect(parsed.validation.valid).toBe(true);
    expect(parsed.clips).toHaveLength(3);
    expect(parsed.clips[0].startFrame).toBe(0);
    expect(parsed.clips[0].endFrame).toBe(45);
    expect(parsed.clips[1].startFrame).toBe(45);
    expect(parsed.clips[1].endFrame).toBe(90);
    expect(parsed.clips[2].startFrame).toBe(90);
    expect(parsed.clips[2].endFrame).toBe(135);

    const smart = applySmartMotion(parsed.clips);
    expect(smart[0].motionType).not.toBe(smart[1].motionType);
    expect(smart[1].motionType).not.toBe(smart[2].motionType);
    expect(smart.map((c) => c.endFrame - c.startFrame)).toEqual([45, 45, 45]);
  });

  it('randomly distributes all 6 zoom/pan presets with zero black-edge overflow and preserves explicit JSON motions', () => {
    expect(MOTION_EASINGS).toEqual(['linear', 'easeInOut']);
    expect(RANDOMIZABLE_IMAGE_MOTION_TYPES).toEqual([
      'zoomIn',
      'zoomOut',
      'zoomInRight',
      'zoomInLeft',
      'zoomInUp',
      'zoomInDown',
    ]);

    const clips: ImageClip[] = Array.from({length: 6}, (_, i) => ({
      id: `c-${i}`,
      trackId: 'track-image',
      kind: 'image',
      assetId: 'img-1',
      startFrame: i * 90,
      endFrame: (i + 1) * 90,
      fitMode: 'cover',
      motionType: 'static',
      motionParams: {intensity: 0.16, easing: 'easeInOut'},
      position: {x: 0, y: 0},
      scale: 1,
    }));

    const randomized = applySmartMotion(clips);
    expect(new Set(randomized.map((c) => c.motionType)).size).toBe(6);
    for (let i = 1; i < randomized.length; i += 1) {
      expect(randomized[i].motionType).not.toBe(randomized[i - 1].motionType);
    }
    for (const clip of randomized) {
      expect(['linear', 'easeInOut']).toContain(clip.motionParams.easing);
    }

    for (const type of RANDOMIZABLE_IMAGE_MOTION_TYPES) {
      const kf = resolveImageMotionKeyframes(type, {intensity: 0.2});
      const startLimit = maxSafePanPercent(kf.startScale) + 0.05;
      const endLimit = maxSafePanPercent(kf.endScale) + 0.05;
      expect(Math.abs(kf.startX)).toBeLessThanOrEqual(startLimit);
      expect(Math.abs(kf.startY)).toBeLessThanOrEqual(startLimit);
      expect(Math.abs(kf.endX)).toBeLessThanOrEqual(endLimit);
      expect(Math.abs(kf.endY)).toBeLessThanOrEqual(endLimit);
    }

    const picked = pickRandomImageMotion({exclude: ['zoomIn', 'zoomOut']});
    expect(['zoomIn', 'zoomOut']).not.toContain(picked.motionType);
    expect(['linear', 'easeInOut']).toContain(picked.easing);

    const parsedExplicit = parseImageTimelineJson(
      {
        images: [
          {
            file: 'slide1.png',
            start: 0,
            end: 2,
            motionType: 'zoomOut',
            motionParams: {easing: 'easeIn'},
          },
          {
            file: 'slide2.png',
            start: 2,
            end: 4,
            motionParams: {easing: 'easeOut'},
          },
        ],
      },
      sampleAssets,
      30,
      {smartMotion: true},
    );
    expect(parsedExplicit.clips[0].motionType).toBe('zoomOut');
    expect(parsedExplicit.clips[0].motionParams.easing).toBe('easeInOut');
    expect(parsedExplicit.clips[1].motionType).not.toBe('static');
    expect(parsedExplicit.clips[1].motionType).not.toBe('zoomOut');
    expect(['linear', 'easeInOut']).toContain(parsedExplicit.clips[1].motionParams.easing);
  });
});

describe('Motion config schema & built-in registry', () => {
  it('validates motion config.json schema and computes default props', () => {
    const parsed = motionConfigJsonSchema.safeParse({
      id: 'CustomBanner',
      name: 'Custom Banner',
      description: 'Animated banner overlay',
      category: 'Titles',
      defaultDurationInFrames: 90,
      componentPath: 'index.tsx',
      configSchema: [
        {key: 'title', label: 'Title', type: 'text', default: 'Hello Studio'},
        {key: 'accent', label: 'Accent', type: 'color', default: '#38bdf8'},
        {key: 'showBadge', label: 'Show Badge', type: 'boolean', default: true},
      ],
      hasAudio: false,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(getDefaultMotionProps({configSchema: parsed.data.configSchema})).toEqual({
        title: 'Hello Studio',
        accent: '#38bdf8',
        showBadge: true,
      });
    }

    const invalidId = motionConfigJsonSchema.safeParse({
      id: '../EscapePath',
      name: 'Bad',
    });
    expect(invalidId.success).toBe(false);
  });

  it('registers all 11 built-in motions including NotificationBell and ChannelSubscribeBell audio motions', () => {
    const builtIns = listBuiltInMotions();
    expect(builtIns.length).toBe(11);
    const bell = builtIns.find((m) => m.id === 'NotificationBell');
    expect(bell).toBeDefined();
    expect(bell?.hasAudio).toBe(true);
    expect(bell?.assets).toContain('assets/bell-chime.wav');
    const subBell = builtIns.find((m) => m.id === 'ChannelSubscribeBell');
    expect(subBell).toBeDefined();
    expect(subBell?.hasAudio).toBe(true);
  });

  it('handles folder-aware JSON matching, natural sorting, round-trip generation, and malformed JSON safely', () => {
    const folderAssets: MediaAsset[] = [
      {
        id: 'a-10',
        name: 'scene10.png',
        type: 'image',
        relativePath: 'assets/intro/scene10.png',
        folder: 'intro',
        sizeBytes: 100,
        importedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'a-2',
        name: 'scene2.png',
        type: 'image',
        relativePath: 'assets/intro/scene2.png',
        folder: 'intro',
        sizeBytes: 100,
        importedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'b-2',
        name: 'scene2.png',
        type: 'image',
        relativePath: 'assets/outro/scene2.png',
        folder: 'outro',
        sizeBytes: 100,
        importedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    expect(findAssetForTimelineRef('outro/scene2.png', folderAssets)?.id).toBe('b-2');
    expect(findAssetForTimelineRef('intro/scene2.png', folderAssets)?.id).toBe('a-2');

    const bad = parseImageTimelineJson('{ invalid json', folderAssets, 30);
    expect(bad.clips).toEqual([]);
    expect(bad.validation.valid).toBe(false);
    expect(bad.validation.errors[0]).toMatch(/Invalid JSON syntax/i);

    const generated = buildImageTimelineJsonFromAssets(
      folderAssets.filter((a) => a.folder === 'intro'),
      2,
    );
    const parsedGen = parseImageTimelineJson(generated, folderAssets, 30);
    expect(parsedGen.validation.valid).toBe(true);
    expect(parsedGen.clips.map((c) => c.assetId)).toEqual(['a-2', 'a-10']);
    expect(parsedGen.clips.map((c) => [c.startFrame, c.endFrame])).toEqual([
      [0, 60],
      [60, 120],
    ]);

    const exported = buildImageTimelineJsonFromClips(parsedGen.clips, folderAssets, 30);
    expect(JSON.parse(exported).images[0]).toMatchObject({
      file: 'intro/scene2.png',
      start: 0,
      end: 2,
    });
  });
});
