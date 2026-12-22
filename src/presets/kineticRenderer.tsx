import React from 'react';
import {
  applyPresetEasing,
  clamp,
  clamp01,
  parseBezier,
  parseBoolean,
  parseNumber,
  parseString,
} from './easing';
import {
  evaluateItemSchedule,
  formatCounterValue,
  parseColorList,
  parseNumberList,
  parseWordTimingEntries,
} from './kineticTiming';
import {
  containsArabicScript,
  detectTextDirection,
  segmentGraphemes,
  splitQuoteLines,
} from './quoteTextUtils';
import type {PresetAnimationEvaluation, PresetEasing, PresetParams} from './types';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace('#', '');
  const a = clamp01(alpha);
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  return hex;
}

function getWordList(raw: string): string[] {
  return raw
    .replace(/\r\n/g, '\n')
    .split(/\s+/)
    .filter(Boolean);
}

export interface KineticRendererProps {
  presetId: string;
  params: PresetParams;
  evalState: PresetAnimationEvaluation;
  localFrame: number;
  totalFrames: number;
  fps: number;
  width: number;
  unitScale: number;
  outerStyle: React.CSSProperties;
  widthPct: number;
  accentColor: string;
  gradient: string;
  bgColor: string;
  bgOpacity: number;
  borderColor: string;
  borderWidth: number;
  cornerRadius: number;
  shadowStrength: number;
  backdropBlur: number;
  opacity: number;
}

export const KineticRenderer: React.FC<KineticRendererProps> = ({
  presetId,
  params,
  evalState,
  localFrame,
  totalFrames,
  fps,
  width,
  unitScale,
  outerStyle,
  widthPct,
  accentColor,
  gradient,
  bgColor,
  bgOpacity,
  borderColor,
  borderWidth,
  cornerRadius,
  shadowStrength,
  backdropBlur,
  opacity,
}) => {
  const safeFps = Math.max(1, fps);
  const currentSec = localFrame / safeFps;
  const totalSec = Math.max(0.1, totalFrames / safeFps);
  const exitFade = 1 - evalState.exitProgress;

  const posX = parseNumber(params.posX, 0);
  const posY = parseNumber(params.posY, 0);
  const userScale = clamp(parseNumber(params.scale, 1), 0.3, 2.5);
  const rotation = parseNumber(params.rotation, 0);
  const anchorPoint = parseString(params.anchorPoint, 'center');
  const easing = parseString(params.easing, 'easeOutCubic') as PresetEasing;
  const bezier = parseBezier(params.bezierCurve, [0.22, 1, 0.36, 1]);
  const overshoot = clamp(parseNumber(params.overshoot, 0.35), 0, 1);

  const fontFamily = parseString(params.fontFamily, '"Plus Jakarta Sans", "Vazirmatn", Inter, sans-serif');
  const fontWeight = parseString(params.fontWeight, '800');
  const baseFontSize = Math.max(12, parseNumber(params.fontSize, 58) * unitScale);
  const lineHeight = clamp(parseNumber(params.lineHeight, 1.15), 0.9, 2.2);
  const rawLetterSpacing = parseNumber(params.letterSpacing, 0) * unitScale;
  const textAlign = parseString(params.textAlign, 'center') as React.CSSProperties['textAlign'];
  const textTransform = parseString(params.textTransform, 'none') as React.CSSProperties['textTransform'];
  const textColor = parseString(params.textColor, '#f8fafc');
  const textStrokeColor = parseString(params.textStrokeColor, '#0f172a');
  const textStrokeWidth = Math.max(0, parseNumber(params.textStrokeWidth, 0)) * unitScale;
  const textDirMode = parseString(params.textDirection, 'auto');
  const timingMode = parseString(params.timingMode, 'stagger');
  const manualTimings = parseWordTimingEntries(params.wordTimings);
  const delaySec = Math.max(0, parseNumber(params.delay, 0));

  const cardBgStyle: React.CSSProperties =
    bgOpacity > 0.005
      ? {
          background: hexToRgba(bgColor, bgOpacity),
          border: borderWidth > 0 ? `${borderWidth}px solid ${hexToRgba(borderColor, 0.35)}` : 'none',
          borderRadius: `${cornerRadius}px`,
          padding: `${24 * unitScale}px ${32 * unitScale}px`,
          boxShadow:
            shadowStrength > 0
              ? `0 ${14 * unitScale}px ${40 * unitScale}px rgba(0,0,0,${0.48 * shadowStrength})`
              : 'none',
          backdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
          WebkitBackdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
        }
      : {};

  const getJustify = (isRtl: boolean): React.CSSProperties['justifyContent'] => {
    if (textAlign === 'center') return 'center';
    if (textAlign === 'right') return isRtl ? 'flex-start' : 'flex-end';
    return isRtl ? 'flex-end' : 'flex-start';
  };

  // ── PRESET 01 — Word Pop ──────────────────────────────────────────────────
  if (presetId === 'kinetic-word-pop') {
    const headline = parseString(params.headline, 'MAKE EVERY FRAME COUNT');
    const kicker = parseString(params.kicker, '');
    const dir = detectTextDirection(headline, textDirMode);
    const isRtl = dir === 'rtl';
    const hasArabic = containsArabicScript(headline);
    const wordSpacing = Math.max(2, parseNumber(params.wordSpacing, 14)) * unitScale;
    const perWordColors = parseColorList(parseString(params.perWordColors, ''), [textColor]);
    const wordStagger = Math.max(0.02, parseNumber(params.wordStagger, 0.12));
    const startScale = clamp(parseNumber(params.startScale, 0.8), 0.2, 1.0);
    const overshootScale = clamp(parseNumber(params.overshootScale, 1.06), 1.0, 1.4);
    const bounceIntensity = clamp01(parseNumber(params.bounceIntensity, 0.55));
    const verticalOffset = parseNumber(params.verticalOffset, 24) * unitScale;
    const revealOrder = parseString(params.revealOrder, 'sequential');
    const randomSeed = parseNumber(params.randomSeed, 42);

    const words = getWordList(headline);
    const schedule = evaluateItemSchedule({
      count: words.length,
      timingMode,
      totalDurationSec: totalSec,
      delaySec,
      staggerSec: wordStagger,
      itemDurationSec: Math.max(0.32, parseNumber(params.entranceDuration, 0.55)),
      orderMode: revealOrder,
      randomSeed,
      manualTimings,
    });

    const popScaleAt = (t: number): number => {
      if (t <= 0) return startScale;
      if (t >= 1) return 1;
      const peakRatio = 0.56;
      if (t < peakRatio) {
        const u = applyPresetEasing(t / peakRatio, 'easeOutCubic');
        return startScale + (overshootScale - startScale) * u;
      }
      const u = (t - peakRatio) / (1 - peakRatio);
      const damped = Math.sin(u * Math.PI) * (1 - u) * bounceIntensity * 0.06;
      return overshootScale + (1 - overshootScale) * applyPresetEasing(u, 'easeInOutCubic') - damped;
    };

    return (
      <div style={{...outerStyle, opacity: opacity * exitFade}}>
        <div
          dir={dir}
          style={{
            ...cardBgStyle,
            width: `${widthPct}%`,
            maxWidth: `${width * 0.94}px`,
            transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            display: 'flex',
            flexDirection: 'column',
            alignItems: textAlign === 'center' ? 'center' : textAlign === 'right' ? (isRtl ? 'flex-start' : 'flex-end') : isRtl ? 'flex-end' : 'flex-start',
            gap: `${10 * unitScale}px`,
          }}
        >
          {kicker && (
            <div
              style={{
                fontFamily,
                fontSize: `${Math.max(10, baseFontSize * 0.28)}px`,
                fontWeight: 700,
                letterSpacing: containsArabicScript(kicker) ? undefined : '0.24em',
                color: accentColor,
                opacity: clamp01(evalState.clampedPresence),
              }}
            >
              {kicker}
            </div>
          )}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: getJustify(isRtl),
              columnGap: `${wordSpacing}px`,
              rowGap: `${Math.max(4, baseFontSize * 0.14)}px`,
            }}
          >
            {words.map((word, idx) => {
              const s = schedule[idx];
              const rawT = clamp01((currentSec - s.startSec) / s.durationSec);
              const wordScale = popScaleAt(rawT);
              const wordOpacity = clamp01(rawT * 1.9);
              const yShift = (1 - applyPresetEasing(rawT, 'easeOutCubic')) * verticalOffset;
              const color = perWordColors[idx % perWordColors.length] || textColor;

              return (
                <span
                  key={`${idx}-${word}`}
                  style={{
                    display: 'inline-block',
                    fontFamily,
                    fontWeight,
                    fontSize: `${baseFontSize}px`,
                    lineHeight,
                    letterSpacing: hasArabic ? undefined : `${rawLetterSpacing}px`,
                    textTransform: hasArabic ? 'none' : textTransform,
                    color,
                    opacity: wordOpacity,
                    transform: `translateY(${yShift}px) scale(${wordScale})`,
                    transformOrigin: 'center center',
                    WebkitTextStroke: textStrokeWidth > 0 ? `${textStrokeWidth}px ${textStrokeColor}` : undefined,
                    textShadow:
                      shadowStrength > 0
                        ? `0 ${6 * unitScale}px ${22 * unitScale}px rgba(0,0,0,${0.48 * shadowStrength})`
                        : undefined,
                  }}
                >
                  {word}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ── PRESET 02 — Letter Cascade ────────────────────────────────────────────
  if (presetId === 'kinetic-letter-cascade') {
    const text = parseString(params.text, 'TYPE IN MOTION');
    const dir = detectTextDirection(text, textDirMode);
    const isRtl = dir === 'rtl';
    const hasArabic = containsArabicScript(text);
    const charStagger = Math.max(0.01, parseNumber(params.charStagger, 0.035));
    const charDuration = Math.max(0.12, parseNumber(params.charDuration, 0.45));
    const cascadeDir = parseString(params.cascadeDirection, 'up');
    const travel = parseNumber(params.travelDistance, 44) * unitScale;
    const startRotation = parseNumber(params.startRotation, -12);
    const startOpacity = clamp01(parseNumber(params.startOpacity, 0));
    const revealOrder = parseString(params.revealOrder, 'sequential');
    const randomSeed = parseNumber(params.randomSeed, 7);

    // Crucial shaping safety: NEVER split connected Arabic/Persian scripts by character.
    const units = hasArabic ? getWordList(text) : segmentGraphemes(text);
    const schedule = evaluateItemSchedule({
      count: units.length,
      timingMode: 'stagger',
      totalDurationSec: totalSec,
      delaySec,
      staggerSec: hasArabic ? Math.max(0.08, charStagger * 3) : charStagger,
      itemDurationSec: charDuration,
      orderMode: revealOrder,
      randomSeed,
      manualTimings: [],
    });

    const getOffset = (inv: number): string => {
      switch (cascadeDir) {
        case 'down':
          return `translateY(${-inv * travel}px)`;
        case 'left':
          return `translateX(${-inv * travel}px)`;
        case 'right':
          return `translateX(${inv * travel}px)`;
        case 'up':
        default:
          return `translateY(${inv * travel}px)`;
      }
    };

    return (
      <div style={{...outerStyle, opacity: opacity * exitFade}}>
        <div
          dir={dir}
          style={{
            ...cardBgStyle,
            width: `${widthPct}%`,
            maxWidth: `${width * 0.94}px`,
            transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: getJustify(isRtl),
            columnGap: hasArabic ? `${baseFontSize * 0.28}px` : undefined,
            rowGap: `${baseFontSize * 0.12}px`,
          }}
        >
          {units.map((unit, idx) => {
            if (!hasArabic && unit === '\n') {
              return <span key={idx} style={{flexBasis: '100%', height: 0}} />;
            }
            const s = schedule[idx];
            const rawT = clamp01((currentSec - s.startSec) / s.durationSec);
            const p = applyPresetEasing(rawT, easing, {bezier, overshoot});
            const inv = 1 - p;
            const unitOpacity = startOpacity + (1 - startOpacity) * clamp01(rawT * 1.4);

            return (
              <span
                key={`${idx}-${unit}`}
                style={{
                  display: 'inline-block',
                  whiteSpace: unit === ' ' ? 'pre' : undefined,
                  fontFamily,
                  fontWeight,
                  fontSize: `${baseFontSize}px`,
                  lineHeight,
                  letterSpacing: hasArabic ? undefined : `${rawLetterSpacing}px`,
                  textTransform: hasArabic ? 'none' : textTransform,
                  color: textColor,
                  opacity: unitOpacity,
                  transform: `${getOffset(inv)} rotate(${inv * startRotation}deg)`,
                  transformOrigin: 'center bottom',
                  WebkitTextStroke: textStrokeWidth > 0 ? `${textStrokeWidth}px ${textStrokeColor}` : undefined,
                }}
              >
                {unit === ' ' ? '\u00A0' : unit}
              </span>
            );
          })}
        </div>
      </div>
    );
  }

  // ── PRESET 03 — Mask Reveal ───────────────────────────────────────────────
  if (presetId === 'kinetic-mask-reveal') {
    const text = parseString(params.text, 'DESIGN WITH\nMOTION &\nPRECISION');
    const dir = detectTextDirection(text, textDirMode);
    const isRtl = dir === 'rtl';
    const hasArabic = containsArabicScript(text);
    const revealUnit = parseString(params.revealUnit, 'line');
    const revealDir = parseString(params.revealDirection, 'up');
    const travelPct = parseNumber(params.travelDistance, 105);
    const maskPad = Math.max(4, parseNumber(params.maskPadding, 8)) * unitScale;
    const lineStagger = Math.max(0.03, parseNumber(params.lineStagger, 0.14));
    const optionalBlur = Math.max(0, parseNumber(params.optionalBlur, 0)) * unitScale;
    const opacityAnim = parseBoolean(params.opacityAnim, true);
    const entEase = parseString(params.entranceEasing, 'easeOutCubic') as PresetEasing;
    const exitEase = parseString(params.exitEasing, 'easeInOutCubic') as PresetEasing;

    const lines = splitQuoteLines(text);
    const items =
      revealUnit === 'block'
        ? [text]
        : revealUnit === 'word'
          ? getWordList(text)
          : lines;

    const schedule = evaluateItemSchedule({
      count: items.length,
      timingMode,
      totalDurationSec: totalSec,
      delaySec,
      staggerSec: lineStagger,
      itemDurationSec: Math.max(0.28, parseNumber(params.entranceDuration, 0.65)),
      orderMode: 'sequential',
      randomSeed: 1,
      manualTimings,
    });

    const exitDur = Math.max(0.05, parseNumber(params.exitDuration, 0.5));
    const exitStart = Math.max(0.1, totalSec - exitDur);
    const exitP =
      currentSec >= exitStart
        ? applyPresetEasing(clamp01((currentSec - exitStart) / exitDur), exitEase)
        : 0;

    const getMaskShift = (p: number): string => {
      const inv = 1 - p + exitP;
      switch (revealDir) {
        case 'down':
          return `translateY(${-inv * travelPct}%)`;
        case 'left':
          return `translateX(${-inv * travelPct}%)`;
        case 'right':
          return `translateX(${inv * travelPct}%)`;
        case 'up':
        default:
          return `translateY(${inv * travelPct}%)`;
      }
    };

    const safeMaskStyle: React.CSSProperties = {
      overflow: 'hidden',
      paddingTop: `${Math.max(maskPad, baseFontSize * 0.16)}px`,
      paddingBottom: `${Math.max(maskPad, baseFontSize * 0.28)}px`,
      marginTop: `-${Math.max(maskPad, baseFontSize * 0.16)}px`,
      marginBottom: `-${Math.max(maskPad, baseFontSize * 0.28)}px`,
      paddingInline: `${maskPad}px`,
      marginInline: `-${maskPad}px`,
    };

    return (
      <div style={{...outerStyle, opacity}}>
        <div
          dir={dir}
          style={{
            ...cardBgStyle,
            width: `${widthPct}%`,
            maxWidth: `${width * 0.94}px`,
            transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            display: 'flex',
            flexDirection: revealUnit === 'word' ? 'row' : 'column',
            flexWrap: revealUnit === 'word' ? 'wrap' : undefined,
            justifyContent: revealUnit === 'word' ? getJustify(isRtl) : undefined,
            gap: revealUnit === 'word' ? `${baseFontSize * 0.26}px` : `${6 * unitScale}px`,
            textAlign: isRtl && textAlign === 'left' ? 'right' : textAlign,
          }}
        >
          {items.map((item, idx) => {
            const s = schedule[idx];
            const p = applyPresetEasing(
              clamp01((currentSec - s.startSec) / s.durationSec),
              entEase,
              {bezier, overshoot: 0},
            );
            const blurVal = optionalBlur > 0 ? optionalBlur * (1 - p) : 0;

            return (
              <div key={`${idx}-${item}`} style={safeMaskStyle}>
                <div
                  style={{
                    fontFamily,
                    fontWeight,
                    fontSize: `${baseFontSize}px`,
                    lineHeight,
                    letterSpacing: hasArabic ? undefined : `${rawLetterSpacing}px`,
                    textTransform: hasArabic ? 'none' : textTransform,
                    color: idx === items.length - 1 && items.length > 1 ? accentColor : textColor,
                    whiteSpace: revealUnit === 'block' ? 'pre-wrap' : undefined,
                    opacity: opacityAnim ? clamp01(p * 1.2) * (1 - exitP) : 1,
                    transform: getMaskShift(p),
                    filter: blurVal > 0.2 ? `blur(${blurVal}px)` : undefined,
                    WebkitTextStroke: textStrokeWidth > 0 ? `${textStrokeWidth}px ${textStrokeColor}` : undefined,
                  }}
                >
                  {item || '\u00A0'}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── PRESET 04 — Stacked Words ─────────────────────────────────────────────
  if (presetId === 'kinetic-stacked-words') {
    const rowsText = parseString(params.rowsText, 'CREATE\nBOLD\nVISUAL\nSTORIES');
    const dir = detectTextDirection(rowsText, textDirMode);
    const hasArabic = containsArabicScript(rowsText);
    const rows = splitQuoteLines(rowsText).filter((r) => r.trim().length > 0);
    const rowSizes = parseNumberList(parseString(params.rowFontSizes, '52, 84, 52, 72'), [60]);
    const rowColors = parseColorList(parseString(params.rowColors, '#f8fafc, #c4b5fd, #38bdf8, #f8fafc'), [textColor]);
    const rowSpacing = Math.max(0, parseNumber(params.rowSpacing, 6)) * unitScale;
    const altDir = parseString(params.alternatingDir, 'horizontal');
    const rowStagger = Math.max(0.03, parseNumber(params.rowStagger, 0.14));
    const outlineStyle = parseString(params.outlineStyle, 'alternate');
    const outlineW = Math.max(1, parseNumber(params.outlineWidth, 2)) * unitScale;
    const autoFitWidth = parseBoolean(params.autoFitWidth, true);

    return (
      <div style={{...outerStyle, opacity: opacity * exitFade}}>
        <div
          dir={dir}
          style={{
            ...cardBgStyle,
            width: `${widthPct}%`,
            maxWidth: `${width * 0.94}px`,
            transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            display: 'flex',
            flexDirection: 'column',
            alignItems: textAlign === 'left' ? 'flex-start' : textAlign === 'right' ? 'flex-end' : 'center',
            gap: `${rowSpacing}px`,
          }}
        >
          {rows.map((row, idx) => {
            const rawSize = rowSizes[idx % rowSizes.length] * unitScale;
            const lenFactor =
              autoFitWidth && row.length > 10 ? clamp(10 / row.length, 0.45, 1) : 1;
            const rowFontSize = Math.max(14 * unitScale, rawSize * lenFactor);
            const color = rowColors[idx % rowColors.length];
            const isOutlined =
              outlineStyle === 'all' || (outlineStyle === 'alternate' && idx % 2 === 1);

            const p = applyPresetEasing(
              clamp01((currentSec - delaySec - idx * rowStagger) / 0.58),
              easing,
              {bezier, overshoot},
            );
            const inv = 1 - p;
            const dist = 76 * unitScale;
            const shift =
              altDir === 'vertical'
                ? `translateY(${(idx % 2 === 0 ? -1 : 1) * inv * dist * 0.65}px)`
                : altDir === 'left'
                  ? `translateX(${-inv * dist}px)`
                  : altDir === 'right'
                    ? `translateX(${inv * dist}px)`
                    : `translateX(${(idx % 2 === 0 ? -1 : 1) * inv * dist}px)`;

            return (
              <div
                key={`${idx}-${row}`}
                style={{
                  fontFamily,
                  fontWeight,
                  fontSize: `${rowFontSize}px`,
                  lineHeight: 1.04,
                  letterSpacing: hasArabic ? undefined : `${rawLetterSpacing}px`,
                  textTransform: hasArabic ? 'none' : textTransform,
                  color: isOutlined ? 'transparent' : color,
                  WebkitTextStroke: isOutlined ? `${outlineW}px ${color}` : undefined,
                  opacity: clamp01(p * 1.4),
                  transform: shift,
                  whiteSpace: 'nowrap',
                }}
              >
                {row}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── PRESET 05 — Word Roller ───────────────────────────────────────────────
  if (presetId === 'kinetic-word-roller') {
    const prefixText = parseString(params.prefixText, '');
    const wordsRaw = parseString(params.wordsList, 'CREATORS, EDITORS, DESIGNERS, STORYTELLERS');
    const words = wordsRaw
      .split(/[,\n]+/)
      .map((w) => w.trim())
      .filter(Boolean);
    const safeWords = words.length > 0 ? words : ['MOTION'];
    const dir = detectTextDirection(`${prefixText} ${safeWords[0]}`, textDirMode);
    const hasArabic = containsArabicScript(`${prefixText} ${safeWords.join(' ')}`);

    const holdDur = Math.max(0.25, parseNumber(params.wordHoldDuration, 0.85));
    const transDur = Math.max(0.12, parseNumber(params.transitionDuration, 0.38));
    const rollDir = parseString(params.rollDirection, 'up');
    const vpWidthPct = clamp(parseNumber(params.viewportWidthPct, 86), 20, 100);
    const vpHeight = Math.max(44, parseNumber(params.viewportHeightPx, 92)) * unitScale;
    const enable3D = parseBoolean(params.enable3D, true);
    const blurMax = Math.max(0, parseNumber(params.blurIntensity, 6)) * unitScale;
    const loopCount = Math.max(0, Math.round(parseNumber(params.loopCount, 0)));
    const holdFinalWord = parseBoolean(params.holdFinalWord, false);

    const stepDur = holdDur + transDur;
    const rawStep = Math.max(0, currentSec - delaySec) / stepDur;
    const maxAllowedSteps =
      holdFinalWord
        ? safeWords.length - 1
        : loopCount > 0
          ? loopCount * safeWords.length - 1
          : Infinity;
    const clampedStep = Math.min(rawStep, maxAllowedSteps);
    const currentIdx = Math.floor(clampedStep) % safeWords.length;
    const nextIdx = (currentIdx + 1) % safeWords.length;
    const localInStep = (clampedStep - Math.floor(clampedStep)) * stepDur;
    const isTransitioning = clampedStep < maxAllowedSteps && localInStep > holdDur;
    const transT = isTransitioning
      ? applyPresetEasing(clamp01((localInStep - holdDur) / transDur), easing, {bezier, overshoot: 0})
      : 0;

    const isVert = rollDir === 'up' || rollDir === 'down';
    const sign = rollDir === 'up' || rollDir === 'left' ? -1 : 1;
    const blurPeak = Math.sin(transT * Math.PI) * blurMax;

    const makeTransform = (offsetNorm: number): string => {
      const slide = isVert
        ? `translateY(${offsetNorm * 100}%)`
        : `translateX(${offsetNorm * 100}%)`;
      if (!enable3D) return slide;
      return isVert
        ? `perspective(600px) ${slide} rotateX(${-offsetNorm * 58}deg)`
        : `perspective(600px) ${slide} rotateY(${offsetNorm * 58}deg)`;
    };

    return (
      <div style={{...outerStyle, opacity: opacity * exitFade}}>
        <div
          dir={dir}
          style={{
            ...cardBgStyle,
            width: `${vpWidthPct}%`,
            maxWidth: `${width * 0.94}px`,
            transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            display: 'flex',
            flexDirection: 'column',
            alignItems: textAlign === 'left' ? 'flex-start' : textAlign === 'right' ? 'flex-end' : 'center',
            gap: `${6 * unitScale}px`,
          }}
        >
          {prefixText && (
            <div
              style={{
                fontFamily,
                fontWeight: '700',
                fontSize: `${Math.max(11, baseFontSize * 0.36)}px`,
                letterSpacing: containsArabicScript(prefixText) ? undefined : '0.24em',
                color: '#cbd5e1',
                opacity: 0.9,
              }}
            >
              {prefixText}
            </div>
          )}

          <div
            style={{
              position: 'relative',
              width: '100%',
              height: `${vpHeight}px`,
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              justifyContent: getJustify(dir === 'rtl'),
            }}
          >
            {/* Current Word */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: getJustify(dir === 'rtl'),
                fontFamily,
                fontWeight,
                fontSize: `${baseFontSize}px`,
                letterSpacing: hasArabic ? undefined : `${rawLetterSpacing}px`,
                textTransform: hasArabic ? 'none' : textTransform,
                color: textColor,
                transform: makeTransform(transT * sign),
                opacity: 1 - transT,
                filter: blurPeak > 0.3 ? `blur(${blurPeak}px)` : undefined,
                whiteSpace: 'nowrap',
              }}
            >
              {safeWords[currentIdx]}
            </div>

            {/* Incoming Word */}
            {isTransitioning && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: getJustify(dir === 'rtl'),
                  fontFamily,
                  fontWeight,
                  fontSize: `${baseFontSize}px`,
                  letterSpacing: hasArabic ? undefined : `${rawLetterSpacing}px`,
                  textTransform: hasArabic ? 'none' : textTransform,
                  color: textColor,
                  transform: makeTransform((transT - 1) * sign),
                  opacity: transT,
                  filter: blurPeak > 0.3 ? `blur(${blurPeak}px)` : undefined,
                  whiteSpace: 'nowrap',
                }}
              >
                {safeWords[nextIdx]}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── PRESET 06 — Animated Number Counter ───────────────────────────────────
  if (presetId === 'kinetic-number-counter') {
    const startVal = parseNumber(params.startValue, 0);
    const endVal = parseNumber(params.endValue, 12450);
    const decimals = parseNumber(params.decimalPlaces, 0);
    const useThousands = parseBoolean(params.useThousands, true);
    const formatMode = parseString(params.formatMode, 'number');
    const currencyCode = parseString(params.currencyCode, 'USD');
    const locale = parseString(params.numberLocale, 'en-US');
    const prefix = parseString(params.prefix, '');
    const suffix = parseString(params.suffix, '');
    const countEasing = parseString(params.countEasing, 'easeOutCubic') as PresetEasing;
    const supportLabel = parseString(params.supportLabel, '');
    const showProgressBar = parseBoolean(params.showProgressBar, true);
    const progressBarColor = parseString(params.progressBarColor, accentColor);

    const countDur = Math.max(0.25, parseNumber(params.entranceDuration, 2.0));
    const rawT = clamp01((currentSec - delaySec) / countDur);
    const easedT = applyPresetEasing(rawT, countEasing, {bezier, overshoot: 0});
    const currentVal = startVal + (endVal - startVal) * easedT;
    const displayText = formatCounterValue(currentVal, {
      decimals,
      useThousands,
      formatMode,
      currencyCode,
      locale,
      prefix,
      suffix,
    });

    const alignFlex =
      textAlign === 'left' ? 'flex-start' : textAlign === 'right' ? 'flex-end' : 'center';

    return (
      <div style={{...outerStyle, opacity: opacity * exitFade}}>
        <div
          style={{
            ...cardBgStyle,
            width: `${widthPct}%`,
            maxWidth: `${width * 0.92}px`,
            transform: `translate(${posX}%, ${posY}%) scale(${userScale * (0.94 + clamp01(rawT * 3) * 0.06)}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            display: 'flex',
            flexDirection: 'column',
            alignItems: alignFlex,
            gap: `${12 * unitScale}px`,
          }}
        >
          {supportLabel && (
            <div
              style={{
                fontFamily,
                fontWeight: '700',
                fontSize: `${Math.max(10, baseFontSize * 0.22)}px`,
                letterSpacing: containsArabicScript(supportLabel) ? undefined : '0.2em',
                color: accentColor,
                textAlign,
              }}
            >
              {supportLabel}
            </div>
          )}

          <div
            style={{
              fontFamily,
              fontWeight,
              fontSize: `${baseFontSize}px`,
              lineHeight: 1.05,
              letterSpacing: `${rawLetterSpacing}px`,
              color: textColor,
              fontVariantNumeric: 'tabular-nums',
              fontFeatureSettings: '"tnum" 1',
              textAlign,
            }}
          >
            {displayText}
          </div>

          {showProgressBar && (
            <div
              style={{
                width: '100%',
                height: `${6 * unitScale}px`,
                borderRadius: '999px',
                background: 'rgba(255,255,255,0.14)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${clamp01(easedT) * 100}%`,
                  height: '100%',
                  borderRadius: '999px',
                  background: progressBarColor,
                }}
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── PRESET 07 — Outline to Fill ───────────────────────────────────────────
  if (presetId === 'kinetic-outline-fill') {
    const headline = parseString(params.headline, 'BOLD VISUAL IMPACT');
    const dir = detectTextDirection(headline, textDirMode);
    const isRtl = dir === 'rtl';
    const hasArabic = containsArabicScript(headline);
    const outlineColor = parseString(params.outlineColor, '#c4b5fd');
    const outlineW = Math.max(1, parseNumber(params.outlineWidth, 2)) * unitScale;
    const fillColor = parseString(params.fillColor, '#f8fafc');
    const useGradientFill = parseBoolean(params.useGradientFill, true);
    const alternatingWords = parseBoolean(params.alternatingWords, false);
    const fillDir = parseString(params.fillDirection, 'left');
    const fillDur = Math.max(0.2, parseNumber(params.fillDuration, 0.85));
    const wordStagger = Math.max(0, parseNumber(params.wordStagger, 0.16));
    const enableScaleAnim = parseBoolean(params.enableScaleAnim, true);

    const words = getWordList(headline);
    const schedule = evaluateItemSchedule({
      count: words.length,
      timingMode,
      totalDurationSec: totalSec,
      delaySec,
      staggerSec: wordStagger,
      itemDurationSec: fillDur,
      orderMode: 'sequential',
      randomSeed: 1,
      manualTimings,
    });

    const getClipPath = (p: number): string => {
      const inv = (1 - clamp01(p)) * 100;
      switch (fillDir) {
        case 'right':
          return `inset(0 0 0 ${inv}%)`;
        case 'up':
          return `inset(${inv}% 0 0 0)`;
        case 'down':
          return `inset(0 0 ${inv}% 0)`;
        case 'left':
        default:
          return `inset(0 ${inv}% 0 0)`;
      }
    };

    return (
      <div style={{...outerStyle, opacity: opacity * exitFade}}>
        <div
          dir={dir}
          style={{
            ...cardBgStyle,
            width: `${widthPct}%`,
            maxWidth: `${width * 0.94}px`,
            transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: getJustify(isRtl),
            columnGap: `${baseFontSize * 0.28}px`,
            rowGap: `${baseFontSize * 0.12}px`,
          }}
        >
          {words.map((word, idx) => {
            const s = schedule[idx];
            const p = applyPresetEasing(clamp01((currentSec - s.startSec) / s.durationSec), easing, {
              bezier,
              overshoot: 0,
            });
            const stayOutlined = alternatingWords && idx % 2 === 1;
            const scaleBoost = enableScaleAnim ? 0.94 + p * 0.06 : 1;

            return (
              <span
                key={`${idx}-${word}`}
                style={{
                  position: 'relative',
                  display: 'inline-block',
                  fontFamily,
                  fontWeight,
                  fontSize: `${baseFontSize}px`,
                  lineHeight,
                  letterSpacing: hasArabic ? undefined : `${rawLetterSpacing}px`,
                  textTransform: hasArabic ? 'none' : textTransform,
                  transform: `scale(${scaleBoost})`,
                }}
              >
                {/* Base outline layer */}
                <span
                  style={{
                    color: 'transparent',
                    WebkitTextStroke: `${outlineW}px ${outlineColor}`,
                  }}
                >
                  {word}
                </span>

                {/* Animated filled overlay clipped directionally */}
                {!stayOutlined && (
                  <span
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      clipPath: getClipPath(p),
                      ...(useGradientFill
                        ? {
                            backgroundImage: gradient,
                            WebkitBackgroundClip: 'text',
                            backgroundClip: 'text',
                            color: 'transparent',
                          }
                        : {color: fillColor}),
                    }}
                  >
                    {word}
                  </span>
                )}
              </span>
            );
          })}
        </div>
      </div>
    );
  }

  // ── PRESET 08 — Dynamic Word Emphasis ─────────────────────────────────────
  const text = parseString(params.text, 'Turn ordinary footage into unforgettable stories.');
  const dir = detectTextDirection(text, textDirMode);
  const isRtl = dir === 'rtl';
  const hasArabic = containsArabicScript(text);
  const rawEmphasis = parseString(params.emphasisWords, 'ordinary, unforgettable');
  const emphasisStyle = parseString(params.emphasisStyle, 'combo');
  const emphasisColor = parseString(params.emphasisColor, '#fbbf24');
  const emphasisScale = clamp(parseNumber(params.emphasisScale, 1.14), 1.0, 1.5);
  const underlineThick = Math.max(2, parseNumber(params.underlineThickness, 4)) * unitScale;
  const highlightPad = Math.max(0, parseNumber(params.highlightPadding, 6)) * unitScale;
  const emphasisDur = Math.max(0.2, parseNumber(params.emphasisDuration, 0.55));
  const emphasisOrder = parseString(params.emphasisOrder, 'sequential');

  const words = getWordList(text);
  const tokens = rawEmphasis
    .split(/[,\n]+/)
    .map((t) => t.trim().toLocaleLowerCase())
    .filter(Boolean);

  const emphasizedIndices: number[] = [];
  words.forEach((word, idx) => {
    const clean = word.replace(/[.,!?;:،؛؟"'()]/g, '').toLocaleLowerCase();
    const isMatch = tokens.some(
      (tok) => tok === clean || (/^\d+$/.test(tok) && Number(tok) === idx + 1),
    );
    if (isMatch) emphasizedIndices.push(idx);
  });

  const schedule = evaluateItemSchedule({
    count: emphasizedIndices.length,
    timingMode,
    totalDurationSec: totalSec,
    delaySec: Math.max(0.25, delaySec + 0.25),
    staggerSec: parseNumber(params.stagger, 0.45),
    itemDurationSec: emphasisDur,
    orderMode: emphasisOrder,
    randomSeed: 3,
    manualTimings,
  });
  const emphScheduleMap = new Map(emphasizedIndices.map((wIdx, listIdx) => [wIdx, schedule[listIdx]]));

  return (
    <div style={{...outerStyle, opacity: opacity * exitFade}}>
      <div
        dir={dir}
        style={{
          ...cardBgStyle,
          width: `${widthPct}%`,
          maxWidth: `${width * 0.92}px`,
          transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
          transformOrigin: anchorPoint,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: getJustify(isRtl),
          columnGap: `${baseFontSize * 0.28}px`,
          rowGap: `${baseFontSize * 0.2}px`,
        }}
      >
        {words.map((word, idx) => {
          const s = emphScheduleMap.get(idx);
          const p = s
            ? applyPresetEasing(clamp01((currentSec - s.startSec) / s.durationSec), easing, {
                bezier,
                overshoot,
              })
            : 0;
          const pClamped = clamp01(p);

          const useScale = emphasisStyle === 'scale' || emphasisStyle === 'combo';
          const useColor = emphasisStyle === 'color' || emphasisStyle === 'combo';
          const useUnderline = emphasisStyle === 'underline';
          const useHighlight = emphasisStyle === 'highlight';
          const useWeight = emphasisStyle === 'weight';

          return (
            <span
              key={`${idx}-${word}`}
              style={{
                position: 'relative',
                display: 'inline-block',
                fontFamily,
                fontWeight,
                fontSize: `${baseFontSize}px`,
                lineHeight,
                letterSpacing: hasArabic ? undefined : `${rawLetterSpacing}px`,
                textTransform: hasArabic ? 'none' : textTransform,
                color: useColor && pClamped > 0.25 ? emphasisColor : useHighlight && pClamped > 0.35 ? '#0f172a' : textColor,
                transform: useScale && p > 0 ? `scale(${1 + (emphasisScale - 1) * p})` : undefined,
                transformOrigin: 'center center',
                // Non-reflow weight boost using subtle stroke so neighboring words never shift
                WebkitTextStroke: useWeight && pClamped > 0.2 ? `${1.2 * pClamped * unitScale}px ${emphasisColor}` : undefined,
                backgroundImage: useHighlight
                  ? `linear-gradient(${hexToRgba(emphasisColor, 0.92)}, ${hexToRgba(emphasisColor, 0.92)})`
                  : undefined,
                backgroundRepeat: useHighlight ? 'no-repeat' : undefined,
                backgroundSize: useHighlight ? `${pClamped * 100}% 86%` : undefined,
                backgroundPosition: useHighlight ? `${isRtl ? 'right' : 'left'} 60%` : undefined,
                paddingInline: useHighlight ? `${highlightPad}px` : undefined,
                marginInline: useHighlight ? `-${highlightPad}px` : undefined,
                borderRadius: useHighlight ? `${6 * unitScale}px` : undefined,
              }}
            >
              {word}
              {useUnderline && (
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: `-${2 * unitScale}px`,
                    height: `${underlineThick}px`,
                    borderRadius: '999px',
                    background: emphasisColor,
                    transform: `scaleX(${pClamped})`,
                    transformOrigin: isRtl ? 'right center' : 'left center',
                  }}
                />
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
};
