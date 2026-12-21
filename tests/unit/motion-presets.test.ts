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
  applyPresetEasing,
  cubicBezier,
  evaluateStandardPresetAnimation,
} from '../../src/presets/easing';
import {
  createUserPresetFromInstance,
  getAllPresets,
  getBuiltInPresets,
  getPresetById,
  mergePresetDefaults,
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

  it('gives every preset a unique id, version, and all 5 inspector sections', () => {
    const presets = getBuiltInPresets();
    const ids = new Set<string>();
    for (const preset of presets) {
      expect(ids.has(preset.id)).toBe(false);
      ids.add(preset.id);
      expect(preset.schemaVersion).toBeGreaterThanOrEqual(1);
      expect(preset.defaultDurationInFrames).toBeGreaterThan(0);

      const sections = new Set(preset.parameterSchema.map((f) => f.section));
      for (const sec of PRESET_SECTIONS) {
        expect(sections.has(sec)).toBe(true);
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
      presetId: 'trans-whip-slide',
      name: 'Directional Whip Slide',
      category: 'Custom Transitions',
      isTransition: true,
      defaultDurationInFrames: 24,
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
      motionId: 'trans-whip-slide',
      presetId: 'trans-whip-slide',
      presetSchemaVersion: 1,
      presetParams: {wipeLabel: 'WHOOSH'},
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



