import {describe, expect, it} from 'vitest';
import {CALLOUT_TARGET_KEY_MAP} from '../../src/presets/calloutDefinitions';
import {evaluateTargetPosition} from '../../src/presets/calloutRenderer';
import {
  buildHighlightSegments,
  detectTextDirection,
  evaluateTypewriterProgress,
  parseHighlightPhrases,
  segmentGraphemes,
  splitGraphemesPreservingShaping,
} from '../../src/presets/quoteTextUtils';
import {
  computeOrderRanks,
  evaluateItemSchedule,
  formatCounterValue,
  parseJsonWordTimestamps,
} from '../../src/presets/kineticTiming';
import {TRANSITION_PRESET_IDS} from '../../src/presets/transitionDefinitions';
import {
  buildPaperTearClipPath,
  computeTransitionPreviewProgress,
  interpolateShapePolygon,
  validateTransitionHandles,
} from '../../src/presets/transitionUtils';
import {CHAPTER_PRESET_IDS} from '../../src/presets/chapterDefinitions';
import {
  computeChapterProgressStats,
  computeResponsiveChapterMetrics,
  formatChapterNumber,
} from '../../src/presets/chapterUtils';
import {
  DEFAULT_MOTION_BRAND,
  resolveBrandPresetParams,
} from '../../src/presets/brand';
import {
  applyPresetEasing,
  cubicBezier,
  evaluateStandardPresetAnimation,
} from '../../src/presets/easing';
import {
  createUserPresetFromInstance,
  duplicateSerializedUserPreset,
  exportUserPresetsJson,
  getAllPresets,
  getBuiltInPresets,
  getPresetById,
  mergePresetDefaults,
  parseImportedUserPresetsJson,
  resetAllPresetParams,
  resetPresetSectionParams,
} from '../../src/presets/registry';
import {PRESET_CATEGORIES, PRESET_SECTIONS} from '../../src/presets/types';
import {parseProjectFile, serializeProjectFile} from '../../src/types/projectFile';
import {DEFAULT_PROJECT_SETTINGS} from '../../src/types/project';
import {
  createDefaultTracks,
  createTrackByType,
  isLibraryPayloadCompatibleWithTrack,
} from '../../src/types/timeline';
import {YOUTUBE_PRESET_IDS} from '../../src/presets/youtubeDefinitions';
import {buildHandDrawnPath, formatAnimatedCount} from '../../src/presets/ytPrimitives';
import {buildStyleTokenPatch, resolveYouTubeStyleTokens} from '../../src/presets/ytStyles';
import {YOUTUBE_SUBCATEGORIES} from '../../src/presets/types';
import {useProjectStore} from '../../src/store/projectStore';
import {validateTimeline} from '../../src/utils/validation';

describe('Motion Preset Registry & Schema', () => {
  it('registers built-in presets across all 6 required categories', () => {
    const presets = getBuiltInPresets();
    expect(presets.length).toBeGreaterThanOrEqual(12);

    const presentCategories = new Set(presets.map((p) => p.category));
    for (const required of PRESET_CATEGORIES) {
      expect(presentCategories.has(required)).toBe(true);
    }
  });

  it('gives every preset a unique id, version, unique schema keys, and context-appropriate sections', () => {
    const presets = getBuiltInPresets();
    expect(presets.length).toBe(62);
    const ids = new Set<string>();
    for (const preset of presets) {
      expect(ids.has(preset.id), `duplicate preset id ${preset.id}`).toBe(false);
      ids.add(preset.id);
      expect(preset.schemaVersion).toBeGreaterThanOrEqual(1);
      expect(preset.defaultDurationInFrames).toBeGreaterThan(0);

      const keys = preset.parameterSchema.map((f) => f.key);
      expect(new Set(keys).size, `${preset.id} has duplicate parameter keys`).toBe(keys.length);

      const sections = new Set(preset.parameterSchema.map((f) => f.section));
      if (preset.compatibility.kind === 'transition') {
        expect(sections.has('content')).toBe(true);
        expect(sections.has('transform')).toBe(true);
        expect(sections.has('animation')).toBe(true);
        expect(sections.has('typography')).toBe(false);
      } else {
        for (const sec of PRESET_SECTIONS) {
          expect(sections.has(sec), `${preset.id} missing section ${sec}`).toBe(true);
        }
      }
    }
  });

  it('merges defaults, resets individual sections, and resets all params', () => {
    const preset = getPresetById('quote-editorial-card');
    expect(preset).not.toBeNull();
    if (!preset) return;

    const customized = mergePresetDefaults(preset, {
      quoteText: 'Custom Quote Body',
      accentColor: '#ff3366',
      easing: 'bounce',
    });
    expect(customized.quoteText).toBe('Custom Quote Body');
    expect(customized.accentColor).toBe('#ff3366');
    expect(customized.easing).toBe('bounce');

    const afterResetAppearance = resetPresetSectionParams(preset, customized, 'appearance');
    expect(afterResetAppearance.accentColor).toBe(preset.defaultValues.accentColor);
    expect(afterResetAppearance.quoteText).toBe('Custom Quote Body');
    expect(afterResetAppearance.easing).toBe('bounce');

    const afterResetAll = resetAllPresetParams(preset);
    expect(afterResetAll.quoteText).toBe(preset.defaultValues.quoteText);
    expect(afterResetAll.accentColor).toBe(preset.defaultValues.accentColor);
    expect(afterResetAll.easing).toBe(preset.defaultValues.easing);
  });

  it('creates and resolves user presets derived from built-in presets', () => {
    const base = getPresetById('kinetic-word-pop');
    expect(base).not.toBeNull();
    if (!base) return;

    const userPreset = createUserPresetFromInstance({
      sourcePreset: base,
      currentParams: {headline: 'SAVED PRESET', accentColor: '#22c55e'},
      name: 'My Green Pop',
      durationInFrames: 105,
    });

    const all = getAllPresets([userPreset]);
    const resolved = getPresetById(userPreset.id, [userPreset]);
    expect(all.some((p) => p.id === userPreset.id)).toBe(true);
    expect(resolved?.isUserPreset).toBe(true);
    expect(resolved?.defaultValues.headline).toBe('SAVED PRESET');
    expect(resolved?.defaultValues.accentColor).toBe('#22c55e');
    expect(resolved?.defaultDurationInFrames).toBe(105);
  });
});

describe('Deterministic Animation Evaluation & Curves', () => {
  it('evaluates identically across repeated seeks/scrubs at the same frame', () => {
    const params = {
      entranceDuration: 0.6,
      holdDuration: 1.5,
      exitDuration: 0.5,
      delay: 0.1,
      stagger: 0.08,
      easing: 'cubicBezier',
      bezierCurve: [0.22, 1, 0.36, 1],
      direction: 'up',
      loopMode: 'none',
      reverse: false,
    };

    const a = evaluateStandardPresetAnimation({localFrame: 27, totalFrames: 90, fps: 30, params});
    const b = evaluateStandardPresetAnimation({localFrame: 27, totalFrames: 90, fps: 30, params});
    expect(a.presence).toBe(b.presence);
    expect(a.offsetY).toBe(b.offsetY);
    expect(a.getStaggerProgress(1, 4)).toBe(b.getStaggerProgress(1, 4));
  });

  it('reverses progress cleanly when reverse flag is enabled', () => {
    const baseParams = {
      entranceDuration: 0.8,
      holdDuration: 0.8,
      exitDuration: 0.8,
      delay: 0,
      easing: 'linear',
      reverse: false,
    };
    const fwd = evaluateStandardPresetAnimation({localFrame: 12, totalFrames: 72, fps: 30, params: baseParams});
    const rev = evaluateStandardPresetAnimation({
      localFrame: 60,
      totalFrames: 72,
      fps: 30,
      params: {...baseParams, reverse: true},
    });
    expect(Math.abs(fwd.timelineProgress - rev.timelineProgress)).toBeLessThan(0.001);
  });

  it('supports cubic Bezier, bounce, overshoot, and spring curves', () => {
    expect(cubicBezier(0, [0.22, 1, 0.36, 1])).toBe(0);
    expect(cubicBezier(1, [0.22, 1, 0.36, 1])).toBe(1);
    expect(cubicBezier(0.5, [0.22, 1, 0.36, 1])).toBeGreaterThan(0.5);

    expect(applyPresetEasing(0.5, 'bounce')).toBeGreaterThan(0.4);
    expect(applyPresetEasing(0.7, 'overshoot', {overshoot: 0.6})).toBeGreaterThan(1);
    expect(applyPresetEasing(0.35, 'spring', {overshoot: 0.8})).toBeGreaterThan(0.7);
  });
});

describe('Track Management, Transition Compatibility & Serialization', () => {
  it('supports adding extra motion tracks and checking preset drop compatibility', () => {
    const tracks = createDefaultTracks();
    const extraMotion = createTrackByType('motion', tracks);
    expect(extraMotion.type).toBe('motion');
    expect(extraMotion.name).toBe('Motion 2');
    expect(tracks.some((t) => t.id === extraMotion.id)).toBe(false);

    const overlayPayload = {
      kind: 'preset' as const,
      presetId: 'quote-editorial-card',
      name: 'Editorial Quote Card',
      category: 'Quote Animation',
      isTransition: false,
      defaultDurationInFrames: 120,
    };
    const transitionPayload = {
      kind: 'preset' as const,
      presetId: 'trans-whip-pan',
      name: 'Whip Pan',
      category: 'Custom Transitions',
      isTransition: true,
      defaultDurationInFrames: 12,
    };

    expect(isLibraryPayloadCompatibleWithTrack(overlayPayload, 'motion')).toBe(true);
    expect(isLibraryPayloadCompatibleWithTrack(overlayPayload, 'sfx')).toBe(false);
    expect(isLibraryPayloadCompatibleWithTrack(transitionPayload, 'image')).toBe(true);
    expect(isLibraryPayloadCompatibleWithTrack(transitionPayload, 'video')).toBe(true);
    expect(isLibraryPayloadCompatibleWithTrack(transitionPayload, 'motion')).toBe(true);
    expect(isLibraryPayloadCompatibleWithTrack(transitionPayload, 'narration')).toBe(false);
  });

  it('serializes, parses, and validates customized preset & transition clips round-trip', () => {
    const tracks = createDefaultTracks();
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    const base = getPresetById('kinetic-word-pop')!;
    const userPreset = createUserPresetFromInstance({
      sourcePreset: base,
      currentParams: {headline: 'ROUND TRIP TEST', easing: 'cubicBezier', bezierCurve: [0.16, 1, 0.3, 1]},
      name: 'Round Trip Pop',
    });

    motionTrack.clips.push({
      id: 'preset-clip-1',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: base.id,
      presetId: base.id,
      presetSchemaVersion: base.schemaVersion,
      presetParams: {
        headline: 'CUSTOM TITLE',
        accentColor: '#7c3aed',
        bezierCurve: [0.16, 1, 0.3, 1],
      },
      isTransition: false,
      startFrame: 0,
      endFrame: 90,
      props: {},
    });

    motionTrack.clips.push({
      id: 'trans-clip-1',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: 'trans-whip-pan',
      presetId: 'trans-whip-pan',
      presetSchemaVersion: 1,
      presetParams: {reverseTransition: true},
      isTransition: true,
      transition: {
        durationInFrames: 24,
        alignment: 'center',
        targetTrackId: motionTrack.id,
        boundaryFrame: 90,
      },
      startFrame: 78,
      endFrame: 102,
      props: {},
    });

    const serialized = serializeProjectFile({
      projectId: 'preset-roundtrip',
      settings: DEFAULT_PROJECT_SETTINGS,
      assets: [],
      tracks,
      motions: [],
      userPresets: [userPreset],
    });

    const parsed = parseProjectFile(serialized);
    expect(parsed.ok).toBe(true);
    expect(parsed.data?.userPresets?.[0]?.name).toBe('Round Trip Pop');

    const restoredMotion = parsed.data!.tracks.find((t) => t.type === 'motion')!.clips[0];
    expect(restoredMotion.kind === 'motion' && restoredMotion.presetParams?.headline).toBe('CUSTOM TITLE');

    const restoredTrans = parsed.data!.tracks.find((t) => t.type === 'motion')!.clips[1];
    expect(restoredTrans.kind === 'motion' && restoredTrans.transition?.alignment).toBe('center');

    const report = validateTimeline(DEFAULT_PROJECT_SETTINGS, parsed.data!.tracks, [], []);
    expect(report.valid).toBe(true);
    expect(report.errors).toHaveLength(0);
  });
});

describe('Before & After Preset Suite (6 Presets)', () => {
  const EXPECTED_BA_PRESETS: Array<{id: string; durationFrames: number; name: string}> = [
    {id: 'ba-split-reveal', durationFrames: 120, name: 'Split Reveal'},
    {id: 'ba-diagonal-reveal', durationFrames: 90, name: 'Diagonal Reveal'},
    {id: 'ba-circular-reveal', durationFrames: 105, name: 'Circular Reveal'},
    {id: 'ba-floating-cards', durationFrames: 150, name: 'Floating Comparison Cards'},
    {id: 'ba-scan-reveal', durationFrames: 90, name: 'Scan Reveal'},
    {id: 'ba-transformation', durationFrames: 120, name: 'Transformation'},
  ];

  it('registers all six Before & After presets with exact default durations', () => {
    const baPresets = getBuiltInPresets().filter((p) => p.category === 'Before & After');
    expect(baPresets).toHaveLength(6);

    for (const expected of EXPECTED_BA_PRESETS) {
      const found = baPresets.find((p) => p.id === expected.id);
      expect(found, `missing preset ${expected.id}`).toBeDefined();
      expect(found?.name).toBe(expected.name);
      expect(found?.defaultDurationInFrames).toBe(expected.durationFrames);
    }
  });

  it('gives every Before & After preset independent image/video media sources and transforms', () => {
    for (const expected of EXPECTED_BA_PRESETS) {
      const preset = getPresetById(expected.id);
      expect(preset).not.toBeNull();
      if (!preset) continue;

      const slotMap = new Map(preset.mediaSlots.map((s) => [s.key, s]));
      expect(slotMap.get('beforeMedia')?.accept).toBe('any');
      expect(slotMap.get('afterMedia')?.accept).toBe('any');

      const keys = new Set(preset.parameterSchema.map((f) => f.key));
      for (const prefix of ['before', 'after'] as const) {
        for (const suffix of [
          'Media',
          'FitMode',
          'PosX',
          'PosY',
          'Scale',
          'Rotation',
          'CropTop',
          'CropRight',
          'CropBottom',
          'CropLeft',
          'VideoOffset',
          'Muted',
        ]) {
          expect(keys.has(`${prefix}${suffix}`), `${expected.id} missing ${prefix}${suffix}`).toBe(true);
        }
      }
    }
  });

  it('preserves independent crop, fit, scale, rotation, and video offset across project round-trip', () => {
    const tracks = createDefaultTracks();
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    const preset = getPresetById('ba-circular-reveal')!;

    motionTrack.clips.push({
      id: 'ba-clip-roundtrip',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: preset.id,
      presetId: preset.id,
      presetSchemaVersion: preset.schemaVersion,
      presetParams: {
        beforeMedia: 'vid-asset-1',
        beforeVideoOffset: 2.5,
        beforeCropLeft: 10,
        beforeScale: 1.15,
        beforeFitMode: 'contain',
        afterMedia: 'img-asset-2',
        afterRotation: 4,
        afterCropTop: 8,
        magnification: 1.6,
        shape: 'ellipse',
        invertMask: true,
        transparentBg: true,
      },
      isTransition: false,
      startFrame: 0,
      endFrame: 105,
      props: {},
    });

    const serialized = serializeProjectFile({
      projectId: 'ba-roundtrip',
      settings: DEFAULT_PROJECT_SETTINGS,
      assets: [],
      tracks,
      motions: [],
    });

    const parsed = parseProjectFile(serialized);
    expect(parsed.ok).toBe(true);
    const clip = parsed.data!.tracks.find((t) => t.type === 'motion')!.clips[0];
    expect(clip.kind).toBe('motion');
    if (clip.kind !== 'motion') return;

    expect(clip.presetParams?.beforeMedia).toBe('vid-asset-1');
    expect(clip.presetParams?.beforeVideoOffset).toBe(2.5);
    expect(clip.presetParams?.beforeCropLeft).toBe(10);
    expect(clip.presetParams?.beforeFitMode).toBe('contain');
    expect(clip.presetParams?.afterMedia).toBe('img-asset-2');
    expect(clip.presetParams?.afterRotation).toBe(4);
    expect(clip.presetParams?.magnification).toBe(1.6);
    expect(clip.presetParams?.shape).toBe('ellipse');
    expect(clip.presetParams?.invertMask).toBe(true);
    expect(clip.presetParams?.transparentBg).toBe(true);
  });

  it('evaluates all six Before & After presets deterministically on repeated scrubs', () => {
    for (const expected of EXPECTED_BA_PRESETS) {
      const preset = getPresetById(expected.id)!;
      const midFrame = Math.floor(expected.durationFrames / 2);
      const a = preset.evaluateAnimation({
        localFrame: midFrame,
        totalFrames: expected.durationFrames,
        fps: 30,
        params: preset.defaultValues,
      });
      const b = preset.evaluateAnimation({
        localFrame: midFrame,
        totalFrames: expected.durationFrames,
        fps: 30,
        params: preset.defaultValues,
      });
      expect(a.presence).toBe(b.presence);
      expect(a.timelineProgress).toBe(b.timelineProgress);
    }
  });
});

describe('Animated Callout Preset Suite (8 Presets)', () => {
  const EXPECTED_CALLOUTS: Array<{id: string; durationFrames: number; name: string}> = [
    {id: 'callout-connected-line', durationFrames: 120, name: 'Connected Line Callout'},
    {id: 'callout-hand-drawn-arrow', durationFrames: 75, name: 'Hand-Drawn Arrow'},
    {id: 'callout-pulse-marker', durationFrames: 120, name: 'Pulse Marker'},
    {id: 'callout-magnifying-lens', durationFrames: 120, name: 'Magnifying Lens'},
    {id: 'callout-spotlight-highlight', durationFrames: 120, name: 'Spotlight Highlight'},
    {id: 'callout-numbered-marker', durationFrames: 90, name: 'Numbered Feature Marker'},
    {id: 'callout-floating-tooltip', durationFrames: 120, name: 'Floating Tooltip'},
    {id: 'callout-focus-brackets', durationFrames: 90, name: 'Focus Brackets'},
  ];

  it('registers all eight Animated Callout presets with exact default durations and overlay mode', () => {
    const callouts = getBuiltInPresets().filter((p) => p.category === 'Animated Callouts');
    expect(callouts).toHaveLength(8);

    for (const expected of EXPECTED_CALLOUTS) {
      const found = callouts.find((p) => p.id === expected.id);
      expect(found, `missing callout ${expected.id}`).toBeDefined();
      expect(found?.name).toBe(expected.name);
      expect(found?.defaultDurationInFrames).toBe(expected.durationFrames);
      expect(found?.compatibility.kind).toBe('overlay');
      expect(CALLOUT_TARGET_KEY_MAP[expected.id]).toBeDefined();
    }
  });

  it('interpolates manual target keyframes deterministically across frames', () => {
    const params = {
      targetKeyframes: [
        {frame: 0, x: 20, y: 30},
        {frame: 60, x: 80, y: 70},
      ],
    };

    expect(evaluateTargetPosition(params, 0, 50, 50)).toEqual({x: 20, y: 30});
    expect(evaluateTargetPosition(params, 30, 50, 50)).toEqual({x: 50, y: 50});
    expect(evaluateTargetPosition(params, 60, 50, 50)).toEqual({x: 80, y: 70});
    expect(evaluateTargetPosition(params, 90, 50, 50)).toEqual({x: 80, y: 70});
    expect(evaluateTargetPosition({}, 15, 42, 61)).toEqual({x: 42, y: 61});
  });

  it('serializes and restores callout params including manual target keyframes', () => {
    const tracks = createDefaultTracks();
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    const preset = getPresetById('callout-magnifying-lens')!;

    motionTrack.clips.push({
      id: 'callout-lens-roundtrip',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: preset.id,
      presetId: preset.id,
      presetSchemaVersion: preset.schemaVersion,
      presetParams: {
        targetX: 40,
        targetY: 60,
        lensX: 70,
        lensY: 32,
        magnification: 2.8,
        lensShape: 'roundedRect',
        targetKeyframes: [
          {frame: 0, x: 35, y: 55},
          {frame: 60, x: 52, y: 48},
        ],
      },
      isTransition: false,
      startFrame: 0,
      endFrame: 120,
      props: {},
    });

    const serialized = serializeProjectFile({
      projectId: 'callout-roundtrip',
      settings: DEFAULT_PROJECT_SETTINGS,
      assets: [],
      tracks,
      motions: [],
    });

    const parsed = parseProjectFile(serialized);
    expect(parsed.ok).toBe(true);
    const clip = parsed.data!.tracks.find((t) => t.type === 'motion')!.clips[0];
    expect(clip.kind).toBe('motion');
    if (clip.kind !== 'motion') return;

    expect(clip.presetParams?.magnification).toBe(2.8);
    expect(clip.presetParams?.lensShape).toBe('roundedRect');
    expect(Array.isArray(clip.presetParams?.targetKeyframes)).toBe(true);
    expect((clip.presetParams?.targetKeyframes as Array<{frame: number}>).length).toBe(2);
  });
});

describe('Quote Animation Preset Suite (6 Presets)', () => {
  const EXPECTED_QUOTES: Array<{id: string; durationFrames: number; name: string}> = [
    {id: 'quote-editorial-card', durationFrames: 180, name: 'Editorial Quote'},
    {id: 'quote-typewriter', durationFrames: 180, name: 'Typewriter Quote'},
    {id: 'quote-highlight', durationFrames: 150, name: 'Highlight Quote'},
    {id: 'quote-floating-card', durationFrames: 180, name: 'Floating Quote Card'},
    {id: 'quote-cinematic', durationFrames: 210, name: 'Cinematic Quote'},
    {id: 'quote-pull-accent', durationFrames: 150, name: 'Animated Pull Quote'},
  ];

  it('registers all six Quote Animation presets with exact durations and separate typography controls', () => {
    const quotes = getBuiltInPresets().filter((p) => p.category === 'Quote Animation');
    expect(quotes).toHaveLength(6);

    for (const expected of EXPECTED_QUOTES) {
      const found = quotes.find((p) => p.id === expected.id);
      expect(found, `missing quote preset ${expected.id}`).toBeDefined();
      expect(found?.name).toBe(expected.name);
      expect(found?.defaultDurationInFrames).toBe(expected.durationFrames);

      const keys = new Set(found!.parameterSchema.map((f) => f.key));
      for (const req of [
        'quoteText',
        'author',
        'authorRole',
        'textDirection',
        'autoFontSize',
        'fontFamily',
        'fontSize',
        'authorFontFamily',
        'authorFontSize',
        'authorColor',
        'sourceFontFamily',
        'sourceFontSize',
        'sourceColor',
      ]) {
        expect(keys.has(req), `${expected.id} missing ${req}`).toBe(true);
      }
    }
  });

  it('handles grapheme segmentation, emoji safety, and Persian/Arabic RTL detection', () => {
    const emojiText = 'Hi 👋🏽 café 👨‍👩‍👧‍👦';
    const clusters = segmentGraphemes(emojiText);
    expect(clusters).toContain('👋🏽');
    expect(clusters).toContain('👨‍👩‍👧‍👦');
    expect(clusters).toContain('é');

    expect(detectTextDirection('سادگی یعنی حذف موارد بدیهی', 'auto')).toBe('rtl');
    expect(detectTextDirection('Hello world', 'auto')).toBe('ltr');
    expect(detectTextDirection('Hello world', 'rtl')).toBe('rtl');
    expect(detectTextDirection('سلام دنیا', 'ltr')).toBe('ltr');

    // Dual-joining Persian letter 'س' followed by 'ل' gets ZWJ at mid-word cut
    const fa = segmentGraphemes('سلام');
    const split = splitGraphemesPreservingShaping(fa, 1);
    expect(split.visible).toBe('س\u200D');
    expect(split.hidden).toBe('\u200Dلام');
  });

  it('matches highlight phrases accurately in Latin and Persian/Unicode text', () => {
    const phrases = parseHighlightPhrases('complex ideas, ایده‌های پیچیده');
    const latinSegs = buildHighlightSegments('Turn Complex Ideas into art.', phrases);
    expect(latinSegs.some((s) => s.highlightIndex === 0 && s.text.toLowerCase() === 'complex ideas')).toBe(true);

    const faSegs = buildHighlightSegments('داستان‌گویی ایده‌های پیچیده را ساده می‌کند.', phrases);
    expect(faSegs.some((s) => s.highlightIndex === 1 && s.text === 'ایده‌های پیچیده')).toBe(true);
  });

  it('evaluates typewriter progression deterministically with punctuation pauses', () => {
    const graphemes = segmentGraphemes('Hi. Bye');
    const noPause = evaluateTypewriterProgress({
      graphemes,
      currentSec: 0.4,
      typingSpeed: 10,
      delaySec: 0,
      punctuationPauses: false,
      pauseDurationSec: 0.3,
    });
    const withPause = evaluateTypewriterProgress({
      graphemes,
      currentSec: 0.4,
      typingSpeed: 10,
      delaySec: 0,
      punctuationPauses: true,
      pauseDurationSec: 0.3,
    });
    expect(withPause.totalTypingSec).toBeGreaterThan(noPause.totalTypingSec);
    expect(withPause.visibleCount).toBeLessThanOrEqual(noPause.visibleCount);
  });

  it('serializes and restores Persian multiline quotes and highlight settings', () => {
    const tracks = createDefaultTracks();
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    const preset = getPresetById('quote-highlight')!;

    motionTrack.clips.push({
      id: 'quote-fa-roundtrip',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: preset.id,
      presetId: preset.id,
      presetSchemaVersion: preset.schemaVersion,
      presetParams: {
        quoteText: 'سادگی یعنی حذف موارد بدیهی\nو افزودن معنادارها.',
        author: 'جان مائدا',
        authorRole: 'قوانین سادگی',
        textDirection: 'rtl',
        highlightPhrases: 'حذف موارد بدیهی, معنادارها',
        highlightStyle: 'marker',
      },
      isTransition: false,
      startFrame: 0,
      endFrame: 150,
      props: {},
    });

    const serialized = serializeProjectFile({
      projectId: 'quote-roundtrip',
      settings: DEFAULT_PROJECT_SETTINGS,
      assets: [],
      tracks,
      motions: [],
    });

    const parsed = parseProjectFile(serialized);
    expect(parsed.ok).toBe(true);
    const clip = parsed.data!.tracks.find((t) => t.type === 'motion')!.clips[0];
    expect(clip.kind).toBe('motion');
    if (clip.kind !== 'motion') return;

    expect(clip.presetParams?.textDirection).toBe('rtl');
    expect(clip.presetParams?.quoteText).toBe('سادگی یعنی حذف موارد بدیهی\nو افزودن معنادارها.');
    expect(clip.presetParams?.highlightPhrases).toBe('حذف موارد بدیهی, معنادارها');
  });
});

describe('Kinetic Typography Preset Suite (8 Presets)', () => {
  const EXPECTED_KINETIC: Array<{id: string; durationFrames: number; name: string}> = [
    {id: 'kinetic-word-pop', durationFrames: 90, name: 'Word Pop'},
    {id: 'kinetic-letter-cascade', durationFrames: 90, name: 'Letter Cascade'},
    {id: 'kinetic-mask-reveal', durationFrames: 90, name: 'Mask Reveal'},
    {id: 'kinetic-stacked-words', durationFrames: 120, name: 'Stacked Words'},
    {id: 'kinetic-word-roller', durationFrames: 150, name: 'Word Roller'},
    {id: 'kinetic-number-counter', durationFrames: 90, name: 'Animated Number Counter'},
    {id: 'kinetic-outline-fill', durationFrames: 90, name: 'Outline to Fill'},
    {id: 'kinetic-word-emphasis', durationFrames: 120, name: 'Dynamic Word Emphasis'},
  ];

  it('registers all eight Kinetic Typography presets with exact default durations', () => {
    const kinetic = getBuiltInPresets().filter((p) => p.category === 'Kinetic Typography');
    expect(kinetic).toHaveLength(8);

    for (const expected of EXPECTED_KINETIC) {
      const found = kinetic.find((p) => p.id === expected.id);
      expect(found, `missing kinetic preset ${expected.id}`).toBeDefined();
      expect(found?.name).toBe(expected.name);
      expect(found?.defaultDurationInFrames).toBe(expected.durationFrames);
    }
  });

  it('computes deterministic random, reverse, and center-out order ranks', () => {
    expect(computeOrderRanks(4, 'sequential', 1)).toEqual([0, 1, 2, 3]);
    expect(computeOrderRanks(4, 'reverse', 1)).toEqual([3, 2, 1, 0]);
    expect(computeOrderRanks(5, 'center-out', 1)[2]).toBe(0);

    const r1 = computeOrderRanks(6, 'random', 42);
    const r2 = computeOrderRanks(6, 'random', 42);
    const r3 = computeOrderRanks(6, 'random', 99);
    expect(r1).toEqual(r2);
    expect(r1).not.toEqual(r3);
  });

  it('supports auto, stagger, manual per-word schedules and JSON timestamp import', () => {
    const manual = evaluateItemSchedule({
      count: 3,
      timingMode: 'manual',
      totalDurationSec: 4,
      delaySec: 0,
      staggerSec: 0.1,
      itemDurationSec: 0.4,
      orderMode: 'sequential',
      randomSeed: 1,
      manualTimings: [{index: 1, startSec: 1.2, durationSec: 0.6}],
    });
    expect(manual[1]).toEqual({index: 1, startSec: 1.2, durationSec: 0.6});

    const auto = evaluateItemSchedule({
      count: 4,
      timingMode: 'auto',
      totalDurationSec: 4,
      delaySec: 0,
      staggerSec: 0.1,
      itemDurationSec: 0.5,
      orderMode: 'sequential',
      randomSeed: 1,
      manualTimings: [],
    });
    expect(auto[1].startSec).toBeGreaterThan(auto[0].startSec);
    expect(auto[3].startSec).toBeGreaterThan(auto[2].startSec);

    const parsed = parseJsonWordTimestamps('[{"word":"One","start":0.0,"end":0.4},{"word":"Two","start":0.5,"duration":0.35}]');
    expect(parsed).toEqual([
      {index: 0, startSec: 0, durationSec: 0.4},
      {index: 1, startSec: 0.5, durationSec: 0.35},
    ]);
    expect(parseJsonWordTimestamps('not-json')).toBeNull();
  });

  it('formats animated counters with locale, currency, and percentage options', () => {
    expect(
      formatCounterValue(12450, {
        decimals: 0,
        useThousands: true,
        formatMode: 'number',
        currencyCode: 'USD',
        locale: 'en-US',
        prefix: '',
        suffix: '+',
      }),
    ).toBe('12,450+');

    const pct = formatCounterValue(75.5, {
      decimals: 1,
      useThousands: true,
      formatMode: 'percent',
      currencyCode: 'USD',
      locale: 'en-US',
      prefix: '',
      suffix: '',
    });
    expect(pct).toContain('75.5');
    expect(pct).toContain('%');

    const usd = formatCounterValue(999, {
      decimals: 0,
      useThousands: true,
      formatMode: 'currency',
      currencyCode: 'USD',
      locale: 'en-US',
      prefix: '',
      suffix: '',
    });
    expect(usd).toContain('$');
    expect(usd).toContain('999');
  });

  it('serializes and restores manual word timings in project JSON', () => {
    const tracks = createDefaultTracks();
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    const preset = getPresetById('kinetic-word-pop')!;

    motionTrack.clips.push({
      id: 'kinetic-pop-roundtrip',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: preset.id,
      presetId: preset.id,
      presetSchemaVersion: preset.schemaVersion,
      presetParams: {
        headline: 'ONE TWO THREE',
        timingMode: 'manual',
        wordTimings: [
          {index: 0, startSec: 0.1, durationSec: 0.4},
          {index: 1, startSec: 0.6, durationSec: 0.5},
        ],
      },
      isTransition: false,
      startFrame: 0,
      endFrame: 90,
      props: {},
    });

    const serialized = serializeProjectFile({
      projectId: 'kinetic-roundtrip',
      settings: DEFAULT_PROJECT_SETTINGS,
      assets: [],
      tracks,
      motions: [],
    });

    const parsed = parseProjectFile(serialized);
    expect(parsed.ok).toBe(true);
    const clip = parsed.data!.tracks.find((t) => t.type === 'motion')!.clips[0];
    expect(clip.kind).toBe('motion');
    if (clip.kind !== 'motion') return;

    expect(clip.presetParams?.timingMode).toBe('manual');
    expect((clip.presetParams?.wordTimings as Array<{index: number}>).length).toBe(2);
  });
});

describe('Custom Transition Preset Suite (8 Presets)', () => {
  const EXPECTED_TRANSITIONS: Array<{id: string; duration: number}> = [
    {id: 'trans-layered-panels', duration: 24},
    {id: 'trans-push-slide', duration: 18},
    {id: 'trans-shape-reveal', duration: 24},
    {id: 'trans-zoom-blur', duration: 15},
    {id: 'trans-whip-pan', duration: 12},
    {id: 'trans-paper-tear', duration: 30},
    {id: 'trans-mosaic-tiles', duration: 27},
    {id: 'trans-shape-morph', duration: 30},
  ];

  it('registers all 8 Custom Transitions with exact durations, boundary flags, and all 5 sections', () => {
    const builtIns = getBuiltInPresets().filter((p) => p.category === 'Custom Transitions');
    expect(builtIns).toHaveLength(8);
    expect(TRANSITION_PRESET_IDS.size).toBe(8);

    for (const expected of EXPECTED_TRANSITIONS) {
      const preset = getPresetById(expected.id);
      expect(preset, `missing preset ${expected.id}`).toBeTruthy();
      expect(preset!.category).toBe('Custom Transitions');
      expect(preset!.defaultDurationInFrames).toBe(expected.duration);
      expect(preset!.compatibility.kind).toBe('transition');
      expect(preset!.compatibility.attachesToBoundary).toBe(true);
      expect(preset!.compatibility.allowedTrackTypes).toEqual(
        expect.arrayContaining(['motion', 'image', 'video']),
      );
      expect(preset!.previewConfig.isTransitionPreview).toBe(true);
      const presentSections = new Set(preset!.parameterSchema.map((f) => f.section));
      expect(presentSections.has('content'), `${expected.id} missing content`).toBe(true);
      expect(presentSections.has('transform'), `${expected.id} missing transform`).toBe(true);
      expect(presentSections.has('animation'), `${expected.id} missing animation`).toBe(true);
      expect(presentSections.has('typography'), `${expected.id} should not expose dead typography controls`).toBe(false);
      const keys = preset!.parameterSchema.map((f) => f.key);
      expect(new Set(keys).size, `${expected.id} has duplicate parameter keys`).toBe(keys.length);
    }
  });

  it('maps preview progress through outgoing hold (20%), transition (60%), and incoming hold (20%)', () => {
    const total = 101;
    expect(computeTransitionPreviewProgress(0, total)).toBe(0);
    expect(computeTransitionPreviewProgress(20, total)).toBe(0);
    expect(computeTransitionPreviewProgress(50, total)).toBeCloseTo(0.5, 4);
    expect(computeTransitionPreviewProgress(80, total)).toBe(1);
    expect(computeTransitionPreviewProgress(100, total)).toBe(1);
  });

  it('produces deterministic torn-paper clip paths across repeated evaluations', () => {
    const a = buildPaperTearClipPath({
      progress: 0.45,
      direction: 'left',
      roughness: 0.7,
      amplitude: 5,
      seed: 17,
    });
    const b = buildPaperTearClipPath({
      progress: 0.45,
      direction: 'left',
      roughness: 0.7,
      amplitude: 5,
      seed: 17,
    });
    const c = buildPaperTearClipPath({
      progress: 0.45,
      direction: 'left',
      roughness: 0.7,
      amplitude: 5,
      seed: 42,
    });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a.startsWith('polygon(')).toBe(true);
  });

  it('interpolates Shape Morph polygons with consistent vertex counts and endpoints', () => {
    const startPts = interpolateShapePolygon('circle', 'diamond', 0, 24);
    const midPts = interpolateShapePolygon('circle', 'diamond', 0.5, 24);
    const endPts = interpolateShapePolygon('circle', 'diamond', 1, 24);
    expect(startPts.split(' ')).toHaveLength(24);
    expect(midPts.split(' ')).toHaveLength(24);
    expect(endPts.split(' ')).toHaveLength(24);
    expect(startPts).not.toBe(endPts);
    expect(midPts).not.toBe(startPts);
    expect(midPts).not.toBe(endPts);
  });

  it('validates media handles accurately for missing neighbors, short video sources, and valid image clips', () => {
    const emptyTracks = createDefaultTracks();
    const motionTrack = emptyTracks.find((t) => t.type === 'motion')!;
    const transClip = {
      id: 't-1',
      trackId: motionTrack.id,
      kind: 'motion' as const,
      motionId: 'trans-layered-panels',
      presetId: 'trans-layered-panels',
      presetSchemaVersion: 1,
      presetParams: {},
      isTransition: true,
      transition: {
        durationInFrames: 24,
        alignment: 'center' as const,
        targetTrackId: motionTrack.id,
        boundaryFrame: 90,
      },
      startFrame: 78,
      endFrame: 102,
      props: {},
    };

    const missingReport = validateTransitionHandles(emptyTracks, [], transClip, 30);
    expect(missingReport.valid).toBe(false);
    expect(missingReport.warning).toBeTruthy();

    const videoTracks = createDefaultTracks();
    const videoTrack = videoTracks.find((t) => t.type === 'video')!;
    videoTrack.clips.push(
      {
        id: 'v-out',
        trackId: videoTrack.id,
        kind: 'video',
        assetId: 'asset-short-vid',
        startFrame: 0,
        endFrame: 90,
        offsetFrames: 0,
        volume: 1,
        muted: false,
        fadeInFrames: 0,
        fadeOutFrames: 0,
        fitMode: 'cover',
        position: {x: 0, y: 0},
        scale: 1,
      },
      {
        id: 'v-in',
        trackId: videoTrack.id,
        kind: 'video',
        assetId: 'asset-long-vid',
        startFrame: 90,
        endFrame: 180,
        offsetFrames: 0,
        volume: 1,
        muted: false,
        fadeInFrames: 0,
        fadeOutFrames: 0,
        fitMode: 'cover',
        position: {x: 0, y: 0},
        scale: 1,
      },
    );
    const shortAssets = [
      {
        id: 'asset-short-vid',
        name: 'short.mp4',
        type: 'video' as const,
        relativePath: 'media/short.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1000,
        durationSeconds: 3,
        addedAt: Date.now(),
      },
      {
        id: 'asset-long-vid',
        name: 'long.mp4',
        type: 'video' as const,
        relativePath: 'media/long.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 2000,
        durationSeconds: 6,
        addedAt: Date.now(),
      },
    ];
    const shortReport = validateTransitionHandles(videoTracks, shortAssets, transClip, 30);
    expect(shortReport.valid).toBe(false);
    expect(shortReport.missingBeforeFrames).toBe(12);
    expect(shortReport.warning).toContain('12f before cut');

    const imageTracks = createDefaultTracks();
    const imgTrack = imageTracks.find((t) => t.type === 'image')!;
    imgTrack.clips.push(
      {
        id: 'img-out',
        trackId: imgTrack.id,
        kind: 'image',
        assetId: 'img-a',
        startFrame: 0,
        endFrame: 90,
        fitMode: 'cover',
        position: {x: 0, y: 0},
        scale: 1,
        animation: {preset: 'none', intensity: 0},
      },
      {
        id: 'img-in',
        trackId: imgTrack.id,
        kind: 'image',
        assetId: 'img-b',
        startFrame: 90,
        endFrame: 180,
        fitMode: 'cover',
        position: {x: 0, y: 0},
        scale: 1,
        animation: {preset: 'none', intensity: 0},
      },
    );
    const validReport = validateTransitionHandles(imageTracks, [], transClip, 30);
    expect(validReport.valid).toBe(true);
    expect(validReport.warning).toBeNull();
  });

  it('round-trips reverseTransition and freezeFallback flags in serialized project JSON', () => {
    const tracks = createDefaultTracks();
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    const preset = getPresetById('trans-paper-tear')!;

    motionTrack.clips.push({
      id: 'paper-tear-roundtrip',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: preset.id,
      presetId: preset.id,
      presetSchemaVersion: preset.schemaVersion,
      presetParams: {
        reverseTransition: true,
        freezeFallback: true,
        randomSeed: 77,
      },
      isTransition: true,
      transition: {
        durationInFrames: 30,
        alignment: 'center',
        targetTrackId: motionTrack.id,
        boundaryFrame: 60,
      },
      startFrame: 45,
      endFrame: 75,
      props: {},
    });

    const serialized = serializeProjectFile({
      projectId: 'transition-roundtrip',
      settings: DEFAULT_PROJECT_SETTINGS,
      assets: [],
      tracks,
      motions: [],
    });

    const parsed = parseProjectFile(serialized);
    expect(parsed.ok).toBe(true);
    const clip = parsed.data!.tracks.find((t) => t.type === 'motion')!.clips[0];
    expect(clip.kind).toBe('motion');
    if (clip.kind !== 'motion') return;
    expect(clip.presetParams?.reverseTransition).toBe(true);
    expect(clip.presetParams?.freezeFallback).toBe(true);
    expect(clip.presetParams?.randomSeed).toBe(77);
  });
});

describe('Chapter Title Preset Suite (6 Presets)', () => {
  const EXPECTED_CHAPTERS: Array<{id: string; name: string; duration: number}> = [
    {id: 'chapter-minimal-editorial', name: 'Minimal Editorial', duration: 120},
    {id: 'chapter-oversized-number', name: 'Oversized Chapter Number', duration: 120},
    {id: 'chapter-cinematic', name: 'Cinematic Chapter', duration: 150},
    {id: 'chapter-floating-panel', name: 'Floating Chapter Panel', duration: 120},
    {id: 'chapter-split-layout', name: 'Split Layout Chapter', duration: 120},
    {id: 'chapter-progress', name: 'Chapter Progress', duration: 120},
  ];

  it('registers all 6 Chapter Title presets with exact durations, shared content, independent typography, and all 5 sections', () => {
    const chapters = getBuiltInPresets().filter((p) => p.category === 'Chapter Titles');
    expect(chapters).toHaveLength(6);
    expect(CHAPTER_PRESET_IDS.size).toBe(6);

    const requiredSharedKeys = [
      'presentationMode',
      'chapterPrefix',
      'chapterNumber',
      'title',
      'subtitle',
      'bgMedia',
      'logoMedia',
      'safeAreaPct',
      'prefixFontFamily',
      'prefixFontSize',
      'numberFontFamily',
      'numberFontSize',
      'fontFamily',
      'fontSize',
      'subtitleFontFamily',
      'subtitleFontSize',
      'entranceDuration',
      'holdDuration',
      'exitDuration',
    ];

    for (const expected of EXPECTED_CHAPTERS) {
      const preset = getPresetById(expected.id);
      expect(preset, `missing preset ${expected.id}`).toBeTruthy();
      expect(preset!.name).toBe(expected.name);
      expect(preset!.category).toBe('Chapter Titles');
      expect(preset!.defaultDurationInFrames).toBe(expected.duration);

      const keys = preset!.parameterSchema.map((f) => f.key);
      const keySet = new Set(keys);
      expect(keySet.size, `${expected.id} has duplicate keys`).toBe(keys.length);
      for (const reqKey of requiredSharedKeys) {
        expect(keySet.has(reqKey), `${expected.id} missing ${reqKey}`).toBe(true);
      }

      const presentSections = new Set(preset!.parameterSchema.map((f) => f.section));
      for (const sec of PRESET_SECTIONS) {
        expect(presentSections.has(sec), `${expected.id} missing section ${sec}`).toBe(true);
      }
    }
  });

  it('formats chapter numbers cleanly with leading zeros or raw text', () => {
    expect(formatChapterNumber('2', '2digit')).toBe('02');
    expect(formatChapterNumber('7', '3digit')).toBe('007');
    expect(formatChapterNumber('12', 'none')).toBe('12');
    expect(formatChapterNumber('III', '2digit')).toBe('III');
    expect(formatChapterNumber('۰۳', '2digit')).toBe('۰۳');
  });

  it('computes segmented/continuous chapter progress ratios and formatted numeric indicators', () => {
    const frac = computeChapterProgressStats(3, 6, 'fraction');
    expect(frac.current).toBe(3);
    expect(frac.total).toBe(6);
    expect(frac.ratio).toBeCloseTo(0.5, 4);
    expect(frac.label).toBe('03 / 06');

    const pct = computeChapterProgressStats(10, 4, 'percent');
    expect(pct.current).toBe(4);
    expect(pct.ratio).toBe(1);
    expect(pct.label).toBe('100%');
  });

  it('adapts safe-area margins and layout scaling across 16:9, 9:16, and 1:1 viewports', () => {
    const landscape = computeResponsiveChapterMetrics(1920, 1080, 8, 'Short Title');
    const portrait = computeResponsiveChapterMetrics(1080, 1920, 8, 'Short Title');
    const squareLong = computeResponsiveChapterMetrics(
      1080,
      1080,
      10,
      'A Very Long Multiline Editorial Chapter Headline That Needs Responsive Scaling',
    );

    expect(landscape.isPortrait).toBe(false);
    expect(landscape.isSquare).toBe(false);
    expect(landscape.safePadX).toBe(Math.round(1920 * 0.08));

    expect(portrait.isPortrait).toBe(true);
    expect(portrait.contentScale).toBeLessThan(landscape.contentScale);

    expect(squareLong.isSquare).toBe(true);
    expect(squareLong.contentScale).toBeLessThan(portrait.contentScale);
  });

  it('supports Persian/RTL chapter content and deterministic entrance, hold, and exit phases', () => {
    const preset = getPresetById('chapter-minimal-editorial')!;
    expect(detectTextDirection('فصل اول: معماری حرکت', 'auto')).toBe('rtl');

    const enterEval = preset.evaluateAnimation({
      localFrame: 12,
      totalFrames: 120,
      fps: 30,
      params: preset.defaultValues,
    });
    const holdEval = preset.evaluateAnimation({
      localFrame: 60,
      totalFrames: 120,
      fps: 30,
      params: preset.defaultValues,
    });
    const exitEval = preset.evaluateAnimation({
      localFrame: 112,
      totalFrames: 120,
      fps: 30,
      params: preset.defaultValues,
    });

    expect(enterEval.phase).toBe('entrance');
    expect(holdEval.phase).toBe('hold');
    expect(holdEval.clampedPresence).toBe(1);
    expect(exitEval.phase).toBe('exit');
    expect(exitEval.exitProgress).toBeGreaterThan(0);
  });

  it('serializes and restores Chapter Title customizations including overlay mode and independent typography', () => {
    const tracks = createDefaultTracks();
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    const preset = getPresetById('chapter-floating-panel')!;

    motionTrack.clips.push({
      id: 'chapter-clip-rt',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: preset.id,
      presetId: preset.id,
      presetSchemaVersion: preset.schemaVersion,
      presetParams: {
        presentationMode: 'overlay',
        chapterPrefix: 'فصل',
        chapterNumber: '۰۴',
        title: 'نورپردازی و کادربندی',
        prefixFontFamily: '"Vazirmatn", "Noto Naskh Arabic", Tahoma, sans-serif',
        safeAreaPct: 10,
      },
      isTransition: false,
      startFrame: 0,
      endFrame: 120,
      props: {},
    });

    const serialized = serializeProjectFile({
      projectId: 'chapter-roundtrip',
      settings: DEFAULT_PROJECT_SETTINGS,
      assets: [],
      tracks,
      motions: [],
    });

    const parsed = parseProjectFile(serialized);
    expect(parsed.ok).toBe(true);
    const clip = parsed.data!.tracks.find((t) => t.type === 'motion')!.clips[0];
    expect(clip.kind).toBe('motion');
    if (clip.kind !== 'motion') return;
    expect(clip.presetId).toBe('chapter-floating-panel');
    expect(clip.presetParams?.presentationMode).toBe('overlay');
    expect(clip.presetParams?.chapterPrefix).toBe('فصل');
    expect(clip.presetParams?.safeAreaPct).toBe(10);
  });
});

describe('YouTube Motion Graphics Suite (20 Presets)', () => {
  const EXPECTED_DURATIONS: Array<[string, number]> = [
    ['yt-classic-subscribe', 120],
    ['yt-minimal-subscribe-pill', 105],
    ['yt-creator-subscribe-card', 150],
    ['yt-like-pop', 75],
    ['yt-bell-ring', 90],
    ['yt-engagement-bar', 180],
    ['yt-comment-cta', 120],
    ['yt-featured-comment', 150],
    ['yt-share-animation', 90],
    ['yt-social-lower-third', 120],
    ['yt-glass-engagement', 150],
    ['yt-retro-pixel-subscribe', 105],
    ['yt-neon-gaming-cta', 120],
    ['yt-hand-drawn-cta', 120],
    ['yt-milestone-celebration', 150],
    ['yt-watch-next', 150],
    ['yt-end-screen', 300],
    ['yt-chapter-section-intro', 90],
    ['yt-creator-lower-third', 150],
    ['yt-sponsor-callout', 180],
  ];

  it('registers all 20 YouTube Motion Graphics overlay presets with exact durations, subcategories, tags, and unique keys', () => {
    const ytPresets = getBuiltInPresets().filter((p) => p.category === 'YouTube Motion Graphics');
    expect(ytPresets.length).toBe(20);
    expect(YOUTUBE_PRESET_IDS.size).toBe(20);

    const allowedSubcats = new Set<string>(YOUTUBE_SUBCATEGORIES);
    for (const [id, frames] of EXPECTED_DURATIONS) {
      const preset = getPresetById(id);
      expect(preset).not.toBeNull();
      if (!preset) continue;
      expect(preset.category).toBe('YouTube Motion Graphics');
      expect(preset.defaultDurationInFrames).toBe(frames);
      expect(preset.compatibility.kind).toBe('overlay');
      expect(preset.compatibility.allowedTrackTypes).toEqual(['motion']);
      expect(preset.defaultValues.sfxEnabled).toBe(false);
      expect(allowedSubcats.has(preset.subcategory ?? '')).toBe(true);
      expect((preset.tags ?? []).length).toBeGreaterThanOrEqual(3);

      // Unique schema keys check
      const keys = preset.parameterSchema.map((f) => f.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it('evaluates lifecycleMode (complete, intro-only, hold-only, outro-only) and preserves intro/outro on duration growth', () => {
    const params = {
      entranceDuration: 0.6,
      holdDuration: 1.5,
      exitDuration: 0.5,
      delay: 0,
      easing: 'linear',
    };

    const introOnly = evaluateStandardPresetAnimation({
      localFrame: 118,
      totalFrames: 120,
      fps: 30,
      params: {...params, lifecycleMode: 'intro-only'},
    });
    expect(introOnly.exitProgress).toBe(0);
    expect(introOnly.clampedPresence).toBe(1);

    const holdOnly = evaluateStandardPresetAnimation({
      localFrame: 2,
      totalFrames: 120,
      fps: 30,
      params: {...params, lifecycleMode: 'hold-only'},
    });
    expect(holdOnly.enterProgress).toBe(1);
    expect(holdOnly.exitProgress).toBe(0);

    // Growing duration from 4s to 10s preserves 0.6s entrance & 0.5s exit while expanding hold
    const grownHold = evaluateStandardPresetAnimation({
      localFrame: 150, // 5.0s
      totalFrames: 300, // 10.0s
      fps: 30,
      params: {...params, lifecycleMode: 'complete'},
    });
    expect(grownHold.phase).toBe('hold');
    expect(grownHold.clampedPresence).toBe(1);
  });

  it('formats milestone numbers deterministically and builds deterministic hand-drawn SVG paths', () => {
    expect(formatAnimatedCount(100000, 'comma')).toBe('100,000');
    expect(formatAnimatedCount(10000, 'compact')).toBe('10K');
    expect(formatAnimatedCount(100000, 'compact')).toBe('100K');
    expect(formatAnimatedCount(1200000, 'compact')).toBe('1.2M');
    expect(formatAnimatedCount(12345, 'plain')).toBe('12345');

    const pathA = buildHandDrawnPath('circle', 240, 80, 1.0, 5);
    const pathB = buildHandDrawnPath('circle', 240, 80, 1.0, 5);
    expect(pathA.d).toBe(pathB.d);
    expect(pathA.length).toBe(pathB.length);
  });

  it('resolves style variation tokens cleanly and generates bake patches', () => {
    const resolved = resolveYouTubeStyleTokens('neon-gaming', {});
    expect(resolved.isStyleOverridden).toBe(true);
    expect(resolved.tokens.accentColor).toBe('#00f5d4');

    const patch = buildStyleTokenPatch('retro-pixel');
    expect(patch).not.toBeNull();
    expect(patch?.cornerRadius).toBe(0);
    expect(patch?.accentColor).toBe('#ff3355');
  });

  it('supports store copy/paste properties, replacePresetClip, and project JSON round-trip', () => {
    const store = useProjectStore.getState();
    const firstClip = store.addPresetClip('yt-classic-subscribe', 0);
    const secondClip = store.addPresetClip('yt-minimal-subscribe-pill', 150);
    expect(firstClip).not.toBeNull();
    expect(secondClip).not.toBeNull();
    if (!firstClip || !secondClip) return;

    store.updateClip(firstClip.id, {position: {x: 45, y: -30}, scale: 1.25});
    store.updatePresetClipParam(firstClip.id, 'accentColor', '#22c55e');

    expect(store.copyClipProperties(firstClip.id)).toBe(true);
    const pasteRes = store.pasteClipProperties(secondClip.id);
    expect(pasteRes.ok).toBe(true);

    let updatedTracks = useProjectStore.getState().tracks;
    const motionTrack = updatedTracks.find((t) => t.id === secondClip.trackId)!;
    const pastedClip = motionTrack.clips.find((c) => c.id === secondClip.id)!;
    expect(pastedClip.kind).toBe('motion');
    if (pastedClip.kind === 'motion') {
      expect(pastedClip.position).toEqual({x: 45, y: -30});
      expect(pastedClip.scale).toBe(1.25);
      expect(pastedClip.presetParams?.accentColor).toBe('#22c55e');
    }

    const replaceRes = store.replacePresetClip(secondClip.id, 'yt-creator-subscribe-card');
    expect(replaceRes.ok).toBe(true);
    updatedTracks = useProjectStore.getState().tracks;
    const replaced = updatedTracks
      .find((t) => t.id === secondClip.trackId)!
      .clips.find((c) => c.id === secondClip.id)!;
    if (replaced.kind === 'motion') {
      expect(replaced.presetId).toBe('yt-creator-subscribe-card');
      expect(replaced.endFrame - replaced.startFrame).toBe(105); // timing preserved
      expect(replaced.presetParams?.accentColor).toBe('#22c55e'); // shared style preserved
    }

    const serialized = serializeProjectFile({
      projectId: 'yt-motion-roundtrip',
      settings: DEFAULT_PROJECT_SETTINGS,
      assets: [],
      tracks: updatedTracks,
      motions: [],
    });
    const parsed = parseProjectFile(serialized);
    expect(parsed.ok).toBe(true);

    // Clean up test clips from shared store state
    store.removeClips([firstClip.id, secondClip.id]);
  });
});

describe('Complete Preset Verification Matrix (Audit & Refinements)', () => {
  it('registers exact expected counts across all 7 categories (62 total built-in presets)', () => {
    const presets = getBuiltInPresets();
    expect(presets.length).toBe(62);

    const counts = new Map<string, number>();
    for (const p of presets) {
      counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    }

    expect(counts.get('Before & After')).toBe(6);
    expect(counts.get('Animated Callouts')).toBe(8);
    expect(counts.get('Quote Animation')).toBe(6);
    expect(counts.get('Kinetic Typography')).toBe(8);
    expect(counts.get('Custom Transitions')).toBe(8);
    expect(counts.get('Chapter Titles')).toBe(6);
    expect(counts.get('YouTube Motion Graphics')).toBe(20);
  });

  it('evaluates smooth easing monotonically and supports preserve-phases vs stretch durationBehavior across FPS values', () => {
    const s0 = applyPresetEasing(0, 'smooth');
    const s25 = applyPresetEasing(0.25, 'smooth');
    const s50 = applyPresetEasing(0.5, 'smooth');
    const s75 = applyPresetEasing(0.75, 'smooth');
    const s1 = applyPresetEasing(1, 'smooth');
    expect(s0).toBeCloseTo(0, 6);
    expect(s25).toBeGreaterThan(s0);
    expect(s50).toBeGreaterThan(s25);
    expect(s75).toBeGreaterThan(s50);
    expect(s1).toBeCloseTo(1, 6);

    const sampleParams = {
      entranceDuration: 0.6,
      holdDuration: 1.8,
      exitDuration: 0.6,
      delay: 0.2,
      easing: 'smooth',
    };

    for (const fps of [24, 25, 30, 60]) {
      const totalFrames = fps * 6; // stretched to 6s
      const preservedMid = evaluateStandardPresetAnimation({
        localFrame: fps * 3,
        totalFrames,
        fps,
        params: {...sampleParams, durationBehavior: 'preserve-phases'},
      });
      expect(preservedMid.phase).toBe('hold');
      expect(preservedMid.enterProgress).toBe(1);
      expect(preservedMid.exitProgress).toBe(0);

      // In 'stretch' mode, 0.2 + 0.6 = 0.8s scaled by (6 / 3.2) = 1.5s entrance boundary
      const stretchedEarly = evaluateStandardPresetAnimation({
        localFrame: Math.round(fps * 1.0),
        totalFrames,
        fps,
        params: {...sampleParams, durationBehavior: 'stretch'},
      });
      expect(stretchedEarly.phase).toBe('entrance');
      expect(stretchedEarly.enterProgress).toBeGreaterThan(0);
      expect(stretchedEarly.enterProgress).toBeLessThan(1);
    }

    // Deterministic repeatability across all 62 presets
    for (const preset of getBuiltInPresets()) {
      const {getStaggerProgress: staggerA, ...fieldsA} = evaluateStandardPresetAnimation({
        localFrame: Math.floor(preset.defaultDurationInFrames / 2),
        totalFrames: preset.defaultDurationInFrames,
        fps: 30,
        params: preset.defaultValues,
      });
      const {getStaggerProgress: staggerB, ...fieldsB} = evaluateStandardPresetAnimation({
        localFrame: Math.floor(preset.defaultDurationInFrames / 2),
        totalFrames: preset.defaultDurationInFrames,
        fps: 30,
        params: preset.defaultValues,
      });
      expect(fieldsA).toEqual(fieldsB);
      expect(staggerA(1, 4)).toBe(staggerB(1, 4));
    }
  });

  it('resolves Project Brand colors, fonts, radius, and easing while preserving manual per-instance overrides', () => {
    const preset = getPresetById('quote-editorial-card')!;
    expect(preset).toBeTruthy();

    const enabledBrand = {
      ...DEFAULT_MOTION_BRAND,
      enabled: true,
      primaryColor: '#102a43',
      secondaryColor: '#627d98',
      accentColor: '#f59e0b',
      headingFont: 'Georgia, serif',
      bodyFont: 'Verdana, sans-serif',
      cornerRadius: 20,
      defaultEasing: 'smooth' as const,
      motionIntensity: 1.5,
    };

    // Inherits brand defaults when not overridden
    const inherited = resolveBrandPresetParams(preset, mergePresetDefaults(preset), enabledBrand);
    expect(inherited.accentColor).toBe('#f59e0b');
    expect(inherited.bgColor).toBe('#102a43');
    expect(inherited.fontFamily).toBe('Georgia, serif');
    expect(inherited.cornerRadius).toBe(20);
    expect(inherited.easing).toBe('smooth');

    // Preserves manual overrides marked in brandOverrides
    const withOverride = resolveBrandPresetParams(
      preset,
      mergePresetDefaults(preset, {
        accentColor: '#ec4899',
        brandOverrides: {accentColor: true},
      }),
      enabledBrand,
    );
    expect(withOverride.accentColor).toBe('#ec4899');
    expect(withOverride.bgColor).toBe('#102a43');

    // Disabling inheritBrand decouples the clip completely
    const decoupled = resolveBrandPresetParams(
      preset,
      mergePresetDefaults(preset, {inheritBrand: false, accentColor: '#22c55e'}),
      enabledBrand,
    );
    expect(decoupled.accentColor).toBe('#22c55e');
    expect(decoupled.fontFamily).toBe(preset.defaultValues.fontFamily);
  });

  it('supports user preset duplication, JSON export/import round-trip, and rejects malformed JSON', () => {
    const base = getPresetById('yt-classic-subscribe')!;
    const saved = createUserPresetFromInstance({
      sourcePreset: base,
      currentParams: {accentColor: '#10b981', subscribeText: 'JOIN NOW'},
      name: 'Emerald Subscribe CTA',
      description: 'Branded CTA',
      thumbnailDataUrl: 'data:image/svg+xml;utf8,%3Csvg%3E%3C/svg%3E',
    });
    const copy = duplicateSerializedUserPreset(saved);
    expect(copy.id).not.toBe(saved.id);
    expect(copy.name).toBe('Emerald Subscribe CTA Copy');
    expect(copy.defaultValues.accentColor).toBe('#10b981');

    const json = exportUserPresetsJson([saved, copy]);
    const imported = parseImportedUserPresetsJson(json);
    expect(imported.ok).toBe(true);
    expect(imported.presets.length).toBe(2);
    expect(imported.presets[0].name).toBe('Emerald Subscribe CTA');
    expect(imported.presets[0].defaultValues.subscribeText).toBe('JOIN NOW');
    expect(imported.presets[0].thumbnailDataUrl).toBe('data:image/svg+xml;utf8,%3Csvg%3E%3C/svg%3E');

    expect(parseImportedUserPresetsJson('{not valid').ok).toBe(false);
    expect(
      parseImportedUserPresetsJson(JSON.stringify({presets: [{name: 'Bad', sourcePresetId: 'unknown-id'}]})).ok,
    ).toBe(false);
  });

  it('detects LTR, RTL (Persian/Arabic), and mixed bidirectional text safely', () => {
    expect(detectTextDirection('سلام دنیا! این یک متن تست است')).toBe('rtl');
    expect(detectTextDirection('Build Better Motion Systems')).toBe('ltr');
    const graphemes = segmentGraphemes('سلام world');
    const split = splitGraphemesPreservingShaping(graphemes, 2);
    expect(split.visible).toContain('\u200D');
    expect(split.hidden.length).toBeGreaterThan(0);
    expect(segmentGraphemes('سلام').length).toBe(4);
  });

  it('supports saving, renaming, duplicating, importing, exporting, and resetting to original built-in in store', () => {
    const store = useProjectStore.getState();
    const clip = store.addPresetClip('callout-connected-line', 0);
    expect(clip).not.toBeNull();
    if (!clip) return;

    store.updatePresetClipParam(clip.id, 'titleText', 'Edited Callout');
    const saved = store.savePresetFromClip(clip.id, {
      name: 'My Callout Preset',
      description: 'Store audit test',
    });
    expect(saved).not.toBeNull();
    if (!saved) return;

    const dup = store.duplicateUserPreset(saved.id);
    expect(dup).not.toBeNull();
    if (dup) {
      store.renameUserPreset(dup.id, 'Renamed Callout');
      const renamed = useProjectStore.getState().userPresets.find((p) => p.id === dup.id);
      expect(renamed?.name).toBe('Renamed Callout');
    }

    // Apply user preset onto clip, customize, then reset back to original built-in
    expect(store.replacePresetClip(clip.id, saved.id).ok).toBe(true);
    store.resetClipToOriginalBuiltIn(clip.id);

    const updatedClip = useProjectStore
      .getState()
      .tracks.find((t) => t.id === clip.trackId)
      ?.clips.find((c) => c.id === clip.id);
    expect(updatedClip?.kind).toBe('motion');
    if (updatedClip?.kind === 'motion') {
      expect(updatedClip.presetId).toBe('callout-connected-line');
    }

    // Cleanup shared store state
    store.removeClips([clip.id]);
    store.deleteUserPreset(saved.id);
    if (dup) store.deleteUserPreset(dup.id);
  });
});







