import React from 'react';
import type {MediaAsset} from '../types/media';
import type {RenderVideoFn} from './BeforeAfterRenderer';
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
  buildHighlightSegments,
  computeAutoFontSize,
  containsArabicScript,
  detectTextDirection,
  evaluateTypewriterProgress,
  parseHighlightColors,
  parseHighlightPhrases,
  segmentGraphemes,
  splitGraphemesPreservingShaping,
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

function getRevealOffsetTransform(dir: string, progress: number, dist: number): string {
  const inv = 1 - progress;
  switch (dir) {
    case 'down':
      return `translateY(${-inv * dist}px)`;
    case 'left':
      return `translateX(${-inv * dist}px)`;
    case 'right':
      return `translateX(${inv * dist}px)`;
    case 'up':
    default:
      return `translateY(${inv * dist}px)`;
  }
}

export interface QuoteRendererProps {
  presetId: string;
  params: PresetParams;
  evalState: PresetAnimationEvaluation;
  localFrame: number;
  totalFrames: number;
  fps: number;
  width: number;
  height: number;
  unitScale: number;
  mode: 'stage' | 'preview';
  assets: ReadonlyArray<MediaAsset>;
  resolveAssetUrl?: (asset: MediaAsset) => string;
  renderVideo?: RenderVideoFn;
  outerStyle: React.CSSProperties;
  widthPct: number;
  heightPct: number;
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

export const QuoteRenderer: React.FC<QuoteRendererProps> = ({
  presetId,
  params,
  evalState,
  localFrame,
  totalFrames,
  fps,
  width,
  unitScale,
  mode,
  assets,
  resolveAssetUrl,
  renderVideo,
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
  const easing = parseString(params.easing, 'easeOutCubic') as PresetEasing;
  const bezier = parseBezier(params.bezierCurve, [0.22, 1, 0.36, 1]);
  const overshoot = clamp(parseNumber(params.overshoot, 0.28), 0, 1);

  const posX = parseNumber(params.posX, 0);
  const posY = parseNumber(params.posY, 0);
  const userScale = clamp(parseNumber(params.scale, 1), 0.3, 2.5);
  const rotation = parseNumber(params.rotation, 0);
  const anchorPoint = parseString(params.anchorPoint, 'center');

  const quoteText = parseString(params.quoteText, '');
  const author = parseString(params.author, '');
  const authorRole = parseString(params.authorRole, '');
  const textDirMode = parseString(params.textDirection, 'auto');
  const dir = detectTextDirection(quoteText || author || authorRole, textDirMode);
  const isRtl = dir === 'rtl';
  const hasArabic = containsArabicScript(`${quoteText}${author}${authorRole}`);

  const autoFontSize = parseBoolean(params.autoFontSize, true);
  const baseFontSize = parseNumber(params.fontSize, 38);
  const computedQuoteFontSize = computeAutoFontSize({
    text: quoteText,
    baseFontSize,
    autoScale: autoFontSize,
    unitScale,
  });

  const requestedAlign = parseString(params.textAlign, 'left');
  const resolvedTextAlign: React.CSSProperties['textAlign'] =
    requestedAlign === 'center'
      ? 'center'
      : requestedAlign === 'justify'
        ? 'justify'
        : isRtl && requestedAlign === 'left'
          ? 'right'
          : (requestedAlign as React.CSSProperties['textAlign']);

  const fontFamily = parseString(
    params.fontFamily,
    isRtl
      ? '"Vazirmatn", "Noto Naskh Arabic", Tahoma, sans-serif'
      : 'Inter, system-ui, -apple-system, sans-serif',
  );
  const fontWeight = parseString(params.fontWeight, '600');
  const lineHeight = clamp(parseNumber(params.lineHeight, isRtl ? 1.55 : 1.3), 1.0, 2.4);
  const rawLetterSpacing = parseNumber(params.letterSpacing, 0) * unitScale;
  // Never apply letter-spacing to connected Arabic/Persian scripts — breaks glyph joining!
  const effectiveLetterSpacing = hasArabic ? 0 : rawLetterSpacing;
  const textTransform = (
    hasArabic ? 'none' : parseString(params.textTransform, 'none')
  ) as React.CSSProperties['textTransform'];
  const textColor = parseString(params.textColor, '#f8fafc');
  const textStrokeColor = parseString(params.textStrokeColor, '#0f172a');
  const textStrokeWidth = Math.max(0, parseNumber(params.textStrokeWidth, 0)) * unitScale;

  const quoteStyle: React.CSSProperties = {
    fontFamily,
    fontWeight,
    fontSize: `${computedQuoteFontSize}px`,
    lineHeight,
    letterSpacing: effectiveLetterSpacing !== 0 ? `${effectiveLetterSpacing}px` : undefined,
    textAlign: resolvedTextAlign,
    textTransform,
    color: textColor,
    direction: dir,
    unicodeBidi: 'plaintext',
    whiteSpace: 'pre-wrap',
    wordBreak: 'normal',
    overflowWrap: 'break-word',
    WebkitTextStroke: textStrokeWidth > 0 ? `${textStrokeWidth}px ${textStrokeColor}` : undefined,
  };

  // Separate Author Typography
  const authorHasArabic = containsArabicScript(author);
  const authorStyle: React.CSSProperties = {
    fontFamily: parseString(params.authorFontFamily, fontFamily),
    fontWeight: parseString(params.authorFontWeight, '700'),
    fontSize: `${Math.max(9, parseNumber(params.authorFontSize, 20) * unitScale)}px`,
    color: parseString(params.authorColor, '#f4f2ff'),
    letterSpacing: authorHasArabic
      ? undefined
      : `${parseNumber(params.authorLetterSpacing, 0.2) * unitScale}px`,
    lineHeight: 1.35,
    direction: detectTextDirection(author, textDirMode),
    unicodeBidi: 'plaintext',
  };

  // Separate Source / Role Typography
  const sourceHasArabic = containsArabicScript(authorRole);
  const sourceStyle: React.CSSProperties = {
    fontFamily: parseString(params.sourceFontFamily, fontFamily),
    fontWeight: parseString(params.sourceFontWeight, '400'),
    fontSize: `${Math.max(8, parseNumber(params.sourceFontSize, 14) * unitScale)}px`,
    color: parseString(params.sourceColor, '#cbd5e1'),
    letterSpacing: sourceHasArabic
      ? undefined
      : `${parseNumber(params.sourceLetterSpacing, 0.1) * unitScale}px`,
    lineHeight: 1.35,
    direction: detectTextDirection(authorRole, textDirMode),
    unicodeBidi: 'plaintext',
  };

  const resolveMedia = (slotValue: unknown): {url: string; type: 'image' | 'video'} | null => {
    const val = typeof slotValue === 'string' ? slotValue.trim() : '';
    if (!val) return null;
    if (
      val.startsWith('http://') ||
      val.startsWith('https://') ||
      val.startsWith('/') ||
      val.startsWith('data:')
    ) {
      const isVid = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(val) || val.startsWith('data:video/');
      return {url: val, type: isVid ? 'video' : 'image'};
    }
    const found = assets.find((a) => a.id === val);
    if (!found) return null;
    const url = resolveAssetUrl ? resolveAssetUrl(found) : null;
    if (!url) return null;
    return {url, type: found.type === 'video' ? 'video' : 'image'};
  };

  const baseCardStyle: React.CSSProperties = {
    background: bgOpacity > 0.005 ? hexToRgba(bgColor, bgOpacity) : 'transparent',
    border: borderWidth > 0 ? `${borderWidth}px solid ${hexToRgba(borderColor, 0.45)}` : 'none',
    borderRadius: `${cornerRadius}px`,
    boxShadow:
      bgOpacity > 0.02 && shadowStrength > 0
        ? `0 ${18 * unitScale}px ${48 * unitScale}px rgba(6, 8, 18, ${0.58 * shadowStrength})`
        : 'none',
    backdropFilter: bgOpacity > 0.02 && backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
    WebkitBackdropFilter:
      bgOpacity > 0.02 && backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
  };

  const justifyFromAlign =
    resolvedTextAlign === 'center'
      ? 'center'
      : resolvedTextAlign === 'right'
        ? isRtl
          ? 'flex-start'
          : 'flex-end'
        : isRtl
          ? 'flex-end'
          : 'flex-start';

  // Descender-safe mask box prevents clipping Persian/Arabic dots & Latin descenders (g, j, p, q, y)
  const maskPaddingStyle: React.CSSProperties = {
    overflow: 'hidden',
    paddingTop: '0.16em',
    paddingBottom: '0.28em',
    marginTop: '-0.16em',
    marginBottom: '-0.28em',
  };

  // ── PRESET 01 — Editorial Quote ───────────────────────────────────────────
  if (presetId === 'quote-editorial-card') {
    const showMark = parseBoolean(params.showQuoteMark, true);
    const markSize = Math.max(40, parseNumber(params.quoteMarkSize, 132)) * unitScale;
    const markColor = parseString(params.quoteMarkColor, accentColor);
    const markPos = parseString(params.quoteMarkPosition, 'top-start');
    const revealDir = parseString(params.revealDirection, 'up');
    const stagger = Math.max(0.03, parseNumber(params.revealStagger, 0.16));

    const lines = splitQuoteLines(quoteText);
    const markP = applyPresetEasing(clamp01(currentSec / 0.5), easing, {bezier, overshoot});
    const authorStart = 0.35 + lines.length * stagger + 0.18;
    const authorP = applyPresetEasing(clamp01((currentSec - authorStart) / 0.55), 'easeOutCubic');

    const glyph = isRtl ? '«' : '“';
    const isHorizontalReveal = revealDir === 'left' || revealDir === 'right';

    return (
      <div style={{...outerStyle, opacity: opacity * exitFade}}>
        <div
          dir={dir}
          style={{
            ...baseCardStyle,
            width: `${widthPct}%`,
            maxWidth: `${width * 0.94}px`,
            padding: `${40 * unitScale}px ${44 * unitScale}px`,
            position: 'relative',
            transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            display: 'flex',
            flexDirection: markPos === 'side' ? 'row' : 'column',
            alignItems:
              markPos === 'side'
                ? 'flex-start'
                : markPos === 'top-center' || resolvedTextAlign === 'center'
                  ? 'center'
                  : 'stretch',
            gap: markPos === 'side' ? `${24 * unitScale}px` : `${12 * unitScale}px`,
          }}
        >
          {showMark && (
            <div
              aria-hidden="true"
              style={{
                fontFamily: '"Playfair Display", Georgia, serif',
                fontSize: `${markSize}px`,
                lineHeight: 0.72,
                color: markColor,
                opacity: clamp01(markP) * (markPos === 'overlap' ? 0.24 : 0.85),
                transform: `scale(${0.75 + markP * 0.25}) translateY(${(1 - markP) * 18 * unitScale}px)`,
                position: markPos === 'overlap' ? 'absolute' : 'relative',
                top: markPos === 'overlap' ? `${10 * unitScale}px` : undefined,
                insetInlineStart: markPos === 'overlap' ? `${22 * unitScale}px` : undefined,
                alignSelf: markPos === 'top-center' ? 'center' : undefined,
                pointerEvents: 'none',
                userSelect: 'none',
                flexShrink: 0,
              }}
            >
              {glyph}
            </div>
          )}

          <div style={{flex: 1, minWidth: 0, position: 'relative', zIndex: 1}}>
            <div style={{display: 'flex', flexDirection: 'column', gap: `${4 * unitScale}px`}}>
              {lines.map((line, idx) => {
                const start = 0.22 + idx * stagger;
                const p = applyPresetEasing(clamp01((currentSec - start) / 0.58), easing, {
                  bezier,
                  overshoot: 0,
                });
                const shift = isHorizontalReveal
                  ? `translateX(${(1 - p) * (revealDir === 'left' ? -44 : 44) * unitScale}px)`
                  : `translateY(${(1 - p) * (revealDir === 'down' ? -105 : 105)}%)`;
                return (
                  <div
                    key={idx}
                    style={{
                      ...maskPaddingStyle,
                      minHeight: line.trim() === '' ? `${computedQuoteFontSize * 0.6}px` : undefined,
                    }}
                  >
                    <div
                      style={{
                        ...quoteStyle,
                        transform: shift,
                        opacity: clamp01(p * 1.35),
                      }}
                    >
                      {line || '\u00A0'}
                    </div>
                  </div>
                );
              })}
            </div>

            {(author || authorRole) && (
              <div
                style={{
                  marginTop: `${26 * unitScale}px`,
                  display: 'flex',
                  alignItems: 'center',
                  gap: `${14 * unitScale}px`,
                  justifyContent: justifyFromAlign,
                  opacity: authorP,
                  transform: `translateY(${(1 - authorP) * 14 * unitScale}px)`,
                }}
              >
                <div
                  style={{
                    width: `${34 * unitScale}px`,
                    height: `${2.5 * unitScale}px`,
                    background: markColor,
                    borderRadius: '99px',
                    flexShrink: 0,
                  }}
                />
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    textAlign: resolvedTextAlign === 'center' ? 'center' : undefined,
                  }}
                >
                  {author && <div style={authorStyle}>{author}</div>}
                  {authorRole && <div style={{...sourceStyle, marginTop: `${2 * unitScale}px`}}>{authorRole}</div>}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── PRESET 02 — Typewriter Quote ──────────────────────────────────────────
  if (presetId === 'quote-typewriter') {
    const typingSpeed = Math.max(4, parseNumber(params.typingSpeed, 20));
    const typingDelay = Math.max(0, parseNumber(params.typingDelay, 0.25));
    const punctuationPauses = parseBoolean(params.punctuationPauses, true);
    const pauseDurationSec = Math.max(0, parseNumber(params.pauseDurationSec, 0.22));
    const showCursor = parseBoolean(params.showCursor, true);
    const cursorStyle = parseString(params.cursorStyle, 'bar');
    const cursorSize = Math.max(2, parseNumber(params.cursorSize, 3)) * unitScale;
    const cursorColor = parseString(params.cursorColor, accentColor);
    const cursorBlinkHz = Math.max(0.4, parseNumber(params.cursorBlinkHz, 1.5));
    const cursorAfterComplete = parseString(params.cursorAfterComplete, 'blink');
    const authorRevealAnim = parseString(params.authorRevealAnim, 'slide');

    const graphemes = segmentGraphemes(quoteText);
    const tw = evaluateTypewriterProgress({
      graphemes,
      currentSec,
      typingSpeed,
      delaySec: typingDelay,
      punctuationPauses,
      pauseDurationSec,
    });

    const {visible, hidden} = splitGraphemesPreservingShaping(graphemes, tw.visibleCount);

    const blinkOn = Math.floor(currentSec * cursorBlinkHz * 2) % 2 === 0;
    const isTypingNow = currentSec >= typingDelay && !tw.complete;
    const cursorVisible =
      showCursor &&
      (isTypingNow
        ? true
        : cursorAfterComplete === 'solid'
          ? true
          : cursorAfterComplete === 'hide'
            ? false
            : blinkOn);

    const authorStart = Math.min(totalSec - 0.6, tw.totalTypingSec + 0.12);
    const authorP = applyPresetEasing(
      clamp01((currentSec - authorStart) / 0.55),
      'easeOutCubic',
    );
    const cardEnter = applyPresetEasing(clamp01(currentSec / 0.4), 'easeOutCubic');

    const cursorEl = (
      <span
        aria-hidden="true"
        style={{
          display: 'inline-block',
          verticalAlign: cursorStyle === 'underscore' ? 'baseline' : 'text-bottom',
          width:
            cursorStyle === 'bar'
              ? `${cursorSize}px`
              : cursorStyle === 'underscore'
                ? `${Math.max(10 * unitScale, computedQuoteFontSize * 0.52)}px`
                : `${Math.max(8 * unitScale, computedQuoteFontSize * 0.5)}px`,
          height:
            cursorStyle === 'underscore'
              ? `${Math.max(2, cursorSize * 0.9)}px`
              : `${computedQuoteFontSize * 1.02}px`,
          backgroundColor: cursorColor,
          marginInlineStart: `${2 * unitScale}px`,
          borderRadius: `${1.5 * unitScale}px`,
          opacity: cursorVisible ? 1 : 0,
        }}
      />
    );

    return (
      <div style={{...outerStyle, opacity: opacity * exitFade}}>
        <div
          dir={dir}
          style={{
            ...baseCardStyle,
            width: `${widthPct}%`,
            maxWidth: `${width * 0.94}px`,
            padding: `${34 * unitScale}px ${40 * unitScale}px`,
            transform: `translate(${posX}%, ${posY}%) scale(${userScale * (0.96 + cardEnter * 0.04)}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            opacity: cardEnter,
          }}
        >
          {/* Stable wrapping: hidden tail occupies exact layout space so lines never jump */}
          <div style={{...quoteStyle, position: 'relative'}}>
            <span>{visible}</span>
            {showCursor && (
              <span style={{display: 'inline-block', width: 0, overflow: 'visible', position: 'relative'}}>
                {cursorEl}
              </span>
            )}
            {hidden && <span style={{visibility: 'hidden'}}>{hidden}</span>}
          </div>

          {(author || authorRole) && (
            <div style={authorRevealAnim === 'mask' ? {...maskPaddingStyle, marginTop: `${22 * unitScale}px`} : {marginTop: `${22 * unitScale}px`}}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: `${10 * unitScale}px`,
                  justifyContent: justifyFromAlign,
                  opacity: authorP,
                  transform:
                    authorRevealAnim === 'slide'
                      ? `translateY(${(1 - authorP) * 16 * unitScale}px)`
                      : authorRevealAnim === 'mask'
                        ? `translateY(${(1 - authorP) * 105}%)`
                        : undefined,
                }}
              >
                <span style={{...authorStyle, opacity: 0.6}}>—</span>
                <div style={{display: 'flex', flexDirection: 'column'}}>
                  {author && <div style={authorStyle}>{author}</div>}
                  {authorRole && <div style={sourceStyle}>{authorRole}</div>}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── PRESET 03 — Highlight Quote ─────────────────────────────────────────
  if (presetId === 'quote-highlight') {
    const phrases = parseHighlightPhrases(parseString(params.highlightPhrases, ''));
    const colors = parseHighlightColors(parseString(params.highlightColors, ''));
    const hStyle = parseString(params.highlightStyle, 'marker');
    const hHeight = clamp(parseNumber(params.highlightHeight, 72), 10, 100);
    const hPad = Math.max(0, parseNumber(params.highlightPadding, 6)) * unitScale;
    const hRadius = Math.max(0, parseNumber(params.highlightRadius, 6)) * unitScale;
    const hTextColor = parseString(params.highlightTextColor, '#0f172a');
    const drawDur = Math.max(0.18, parseNumber(params.highlightDrawSpeed, 0.6));
    const sequence = parseString(params.highlightSequence, 'sequential');
    const revealAnim = parseString(params.textRevealAnim, 'slideUp');

    const segments = buildHighlightSegments(quoteText, phrases);
    const uniqueMatchedIndices = Array.from(
      new Set(segments.map((s) => s.highlightIndex).filter((i): i is number => i !== null)),
    ).sort((a, b) => a - b);

    const textRevealDur = 0.65;
    const textP = applyPresetEasing(clamp01(currentSec / textRevealDur), easing, {bezier, overshoot: 0});
    const highlightBaseStart = textRevealDur + 0.15;

    const totalHighlightFinish =
      sequence === 'simultaneous'
        ? highlightBaseStart + drawDur
        : highlightBaseStart + Math.max(1, uniqueMatchedIndices.length) * drawDur * 0.85;
    const authorP = applyPresetEasing(
      clamp01((currentSec - (totalHighlightFinish - 0.1)) / 0.45),
      'easeOutCubic',
    );

    const quoteTransform =
      revealAnim === 'slideUp'
        ? `translateY(${(1 - textP) * 26 * unitScale}px)`
        : revealAnim === 'mask'
          ? `translateY(${(1 - textP) * 100}%)`
          : undefined;

    return (
      <div style={{...outerStyle, opacity: opacity * exitFade}}>
        <div
          dir={dir}
          style={{
            ...baseCardStyle,
            width: `${widthPct}%`,
            maxWidth: `${width * 0.94}px`,
            padding: `${36 * unitScale}px ${42 * unitScale}px`,
            transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
          }}
        >
          <div style={revealAnim === 'mask' ? maskPaddingStyle : undefined}>
            <div style={{...quoteStyle, opacity: clamp01(textP * 1.2), transform: quoteTransform}}>
              {segments.map((seg, idx) => {
                if (seg.highlightIndex === null) {
                  return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
                }

                const orderPos = Math.max(0, uniqueMatchedIndices.indexOf(seg.highlightIndex));
                const start =
                  sequence === 'simultaneous'
                    ? highlightBaseStart
                    : highlightBaseStart + orderPos * drawDur * 0.82;
                const p = applyPresetEasing(clamp01((currentSec - start) / drawDur), 'easeOutCubic');
                const color = colors[seg.highlightIndex % colors.length];

                const isUnderline = hStyle === 'underline';
                const bandHeight = isUnderline ? Math.min(24, hHeight * 0.35) : hHeight;
                const bgY = isUnderline ? '96%' : hStyle === 'marker' ? '72%' : '50%';
                const fillAlpha = hStyle === 'marker' ? 0.92 : 1;
                const strokeColor = hexToRgba(color, fillAlpha);

                return (
                  <span
                    key={idx}
                    style={{
                      display: 'inline',
                      backgroundImage: `linear-gradient(${strokeColor}, ${strokeColor})`,
                      backgroundRepeat: 'no-repeat',
                      backgroundSize: `${(p * 100).toFixed(2)}% ${bandHeight}%`,
                      backgroundPosition: `${isRtl ? 'right' : 'left'} ${bgY}`,
                      paddingInline: hPad > 0 ? `${hPad}px` : undefined,
                      paddingBlock: isUnderline ? undefined : `${Math.max(1, hPad * 0.25)}px`,
                      borderRadius: `${hRadius}px`,
                      boxDecorationBreak: 'clone',
                      WebkitBoxDecorationBreak: 'clone',
                      color: !isUnderline && p > 0.35 ? hTextColor : textColor,
                      transition: 'none',
                    }}
                  >
                    {seg.text}
                  </span>
                );
              })}
            </div>
          </div>

          {(author || authorRole) && (
            <div
              style={{
                marginTop: `${26 * unitScale}px`,
                display: 'flex',
                flexDirection: 'column',
                alignItems:
                  resolvedTextAlign === 'center'
                    ? 'center'
                    : resolvedTextAlign === 'right'
                      ? isRtl
                        ? 'flex-start'
                        : 'flex-end'
                      : isRtl
                        ? 'flex-end'
                        : 'flex-start',
                opacity: authorP,
                transform: `translateY(${(1 - authorP) * 12 * unitScale}px)`,
              }}
            >
              {author && <div style={authorStyle}>{author}</div>}
              {authorRole && <div style={{...sourceStyle, marginTop: `${2 * unitScale}px`}}>{authorRole}</div>}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── PRESET 04 — Floating Quote Card ───────────────────────────────────────
  if (presetId === 'quote-floating-card') {
    const avatarMedia = resolveMedia(params.avatarMedia);
    const avatarSize = Math.max(28, parseNumber(params.avatarSize, 52)) * unitScale;
    const avatarShape = parseString(params.avatarShape, 'circle');
    const authorLayout = parseString(params.authorLayout, 'inline');
    const cardPadding = Math.max(14, parseNumber(params.cardPadding, 38)) * unitScale;
    const useGradientBg = parseBoolean(params.useGradientBg, true);
    const entranceScale = clamp(parseNumber(params.entranceScale, 0.92), 0.7, 1.15);
    const entranceMoveY = parseNumber(params.entranceMoveY, 36) * unitScale;

    const cardP = applyPresetEasing(clamp01(currentSec / 0.68), easing, {bezier, overshoot});
    const quoteP = applyPresetEasing(clamp01((currentSec - 0.18) / 0.58), 'easeOutCubic');
    const metaP = applyPresetEasing(clamp01((currentSec - 0.36) / 0.52), 'easeOutCubic');

    const avatarRadius =
      avatarShape === 'circle' ? '9999px' : avatarShape === 'rounded' ? `${12 * unitScale}px` : '2px';

    const initials = (author || 'Q')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0] || '')
      .join('')
      .toUpperCase();

    const isCentered = authorLayout === 'centered' || resolvedTextAlign === 'center';

    return (
      <div style={{...outerStyle, opacity: opacity * exitFade}}>
        <div
          dir={dir}
          style={{
            width: `${widthPct}%`,
            maxWidth: `${width * 0.92}px`,
            padding: `${cardPadding}px`,
            borderRadius: `${cornerRadius}px`,
            border:
              borderWidth > 0 ? `${borderWidth}px solid ${hexToRgba(borderColor, 0.28)}` : 'none',
            background: useGradientBg ? gradient : hexToRgba(bgColor, bgOpacity),
            boxShadow:
              shadowStrength > 0
                ? `0 ${26 * unitScale}px ${64 * unitScale}px rgba(0, 0, 0, ${0.58 * shadowStrength})`
                : 'none',
            backdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
            WebkitBackdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
            transform: `translate(${posX}%, ${posY}%) translateY(${(1 - cardP) * entranceMoveY}px) scale(${userScale * (entranceScale + cardP * (1 - entranceScale))}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            opacity: clamp01(cardP * 1.25),
          }}
        >
          <div
            style={{
              ...quoteStyle,
              textAlign: isCentered ? 'center' : resolvedTextAlign,
              opacity: quoteP,
              transform: `translateY(${(1 - quoteP) * 14 * unitScale}px)`,
            }}
          >
            {quoteText}
          </div>

          {(author || authorRole || avatarMedia) && (
            <div
              style={{
                marginTop: `${26 * unitScale}px`,
                paddingTop: `${18 * unitScale}px`,
                borderTop: `1px solid ${hexToRgba(borderColor, 0.16)}`,
                display: 'flex',
                flexDirection: authorLayout === 'inline' ? 'row' : 'column',
                alignItems: isCentered ? 'center' : authorLayout === 'inline' ? 'center' : 'flex-start',
                justifyContent: isCentered ? 'center' : 'flex-start',
                gap: `${14 * unitScale}px`,
                opacity: metaP,
                transform: `translateY(${(1 - metaP) * 12 * unitScale}px)`,
              }}
            >
              {avatarMedia ? (
                <img
                  src={avatarMedia.url}
                  alt={author || 'Author'}
                  style={{
                    width: `${avatarSize}px`,
                    height: `${avatarSize}px`,
                    borderRadius: avatarRadius,
                    objectFit: 'cover',
                    border: `2px solid ${hexToRgba(accentColor, 0.7)}`,
                    flexShrink: 0,
                  }}
                />
              ) : (
                <div
                  style={{
                    width: `${avatarSize}px`,
                    height: `${avatarSize}px`,
                    borderRadius: avatarRadius,
                    background: hexToRgba(accentColor, 0.28),
                    border: `1.5px solid ${hexToRgba(accentColor, 0.65)}`,
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: authorStyle.fontFamily,
                    fontWeight: 700,
                    fontSize: `${avatarSize * 0.36}px`,
                    flexShrink: 0,
                  }}
                >
                  {initials}
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: isCentered ? 'center' : 'flex-start',
                  textAlign: isCentered ? 'center' : undefined,
                }}
              >
                {author && <div style={authorStyle}>{author}</div>}
                {authorRole && <div style={{...sourceStyle, marginTop: `${2 * unitScale}px`}}>{authorRole}</div>}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── PRESET 05 — Cinematic Quote ───────────────────────────────────────────
  if (presetId === 'quote-cinematic') {
    const bgMedia = resolveMedia(params.bgMedia);
    const dimOpacity = clamp01(parseNumber(params.bgDimOpacity, 0.62));
    const blurPx = Math.max(0, parseNumber(params.bgBlur, 4)) * unitScale;
    const showVignette = parseBoolean(params.showVignette, true);
    const vignetteStrength = clamp01(parseNumber(params.vignetteIntensity, 0.72));
    const showAuthorRule = parseBoolean(params.showAuthorRule, true);
    const ruleW = Math.max(20, parseNumber(params.authorRuleWidth, 96)) * unitScale;
    const ruleColor = parseString(params.authorRuleColor, '#e2e8f0');
    const fadeDur = Math.max(0.25, parseNumber(params.fadeDuration, 1.35));
    const moveDist = Math.max(0, parseNumber(params.moveDistance, 28)) * unitScale;
    const lsStart = parseNumber(params.letterSpacingAnimStart, 4) * unitScale;
    const lsEnd = parseNumber(params.letterSpacingAnimEnd, 0.5) * unitScale;

    const textP = applyPresetEasing(clamp01(currentSec / fadeDur), 'easeOutCubic');
    const ruleP = applyPresetEasing(clamp01((currentSec - fadeDur * 0.62) / 0.65), 'easeOutCubic');
    const authorP = applyPresetEasing(clamp01((currentSec - fadeDur * 0.85) / 0.7), 'easeOutCubic');

    const animatedLs = hasArabic ? 0 : lsStart + (lsEnd - lsStart) * textP;

    return (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          overflow: 'hidden',
          pointerEvents: 'none',
          opacity: opacity * exitFade,
        }}
      >
        {/* Optional Background Media */}
        {bgMedia && (
          <div style={{position: 'absolute', inset: 0, overflow: 'hidden'}}>
            {bgMedia.type === 'video' && mode === 'stage' && renderVideo ? (
              renderVideo({
                src: bgMedia.url,
                offsetFrames: 0,
                muted: true,
                style: {
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
                  transform: blurPx > 0 ? 'scale(1.06)' : undefined,
                },
              })
            ) : (
              <img
                src={bgMedia.url}
                alt=""
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
                  transform: blurPx > 0 ? 'scale(1.06)' : undefined,
                }}
              />
            )}
          </div>
        )}

        {/* Dimming + Backdrop Blur Layer */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: hexToRgba(bgColor, dimOpacity * clamp01(textP * 1.4)),
            backdropFilter: !bgMedia && blurPx > 0 ? `blur(${blurPx * textP}px)` : undefined,
            WebkitBackdropFilter: !bgMedia && blurPx > 0 ? `blur(${blurPx * textP}px)` : undefined,
          }}
        />

        {/* Optional Vignette */}
        {showVignette && vignetteStrength > 0 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: `radial-gradient(ellipse at center, transparent 36%, rgba(0,0,0,${vignetteStrength * 0.85}) 100%)`,
            }}
          />
        )}

        {/* Centered Cinematic Typography */}
        <div style={outerStyle}>
          <div
            dir={dir}
            style={{
              width: `${widthPct}%`,
              maxWidth: `${width * 0.88}px`,
              transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
              transformOrigin: anchorPoint,
              display: 'flex',
              flexDirection: 'column',
              alignItems:
                resolvedTextAlign === 'left'
                  ? isRtl
                    ? 'flex-end'
                    : 'flex-start'
                  : resolvedTextAlign === 'right'
                    ? isRtl
                      ? 'flex-start'
                      : 'flex-end'
                    : 'center',
              gap: `${22 * unitScale}px`,
            }}
          >
            <div
              style={{
                ...quoteStyle,
                letterSpacing: animatedLs !== 0 ? `${animatedLs}px` : undefined,
                opacity: textP,
                transform: `translateY(${(1 - textP) * moveDist}px)`,
                textShadow: `0 ${6 * unitScale}px ${28 * unitScale}px rgba(0,0,0,0.65)`,
              }}
            >
              {quoteText}
            </div>

            {showAuthorRule && (author || authorRole) && (
              <div
                style={{
                  width: `${ruleW}px`,
                  height: `${1.5 * unitScale}px`,
                  background: ruleColor,
                  opacity: ruleP * 0.82,
                  transform: `scaleX(${ruleP})`,
                  transformOrigin: 'center center',
                }}
              />
            )}

            {(author || authorRole) && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: resolvedTextAlign === 'center' ? 'center' : undefined,
                  textAlign: resolvedTextAlign === 'center' ? 'center' : undefined,
                  opacity: authorP,
                  transform: `translateY(${(1 - authorP) * 10 * unitScale}px)`,
                }}
              >
                {author && (
                  <div
                    style={{
                      ...authorStyle,
                      textTransform: authorHasArabic ? 'none' : 'uppercase',
                    }}
                  >
                    {author}
                  </div>
                )}
                {authorRole && <div style={{...sourceStyle, marginTop: `${4 * unitScale}px`}}>{authorRole}</div>}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── PRESET 06 — Animated Pull Quote ───────────────────────────────────────
  const linePosSetting = parseString(params.linePosition, 'auto');
  const lineOnRight = linePosSetting === 'right' || (linePosSetting === 'auto' && isRtl);
  const lineW = Math.max(2, parseNumber(params.lineWidth, 6)) * unitScale;
  const lineHPct = clamp(parseNumber(params.lineHeightPct, 100), 25, 100);
  const lineColor = parseString(params.lineColor, accentColor);
  const showBgPanel = parseBoolean(params.showBgPanel, true);
  const blockPad = Math.max(8, parseNumber(params.blockPadding, 28)) * unitScale;
  const authorPlacement = parseString(params.authorPlacement, 'below');
  const rawRevealDir = parseString(params.revealDirection, 'auto');
  const resolvedRevealDir =
    rawRevealDir === 'auto' ? (lineOnRight ? 'right' : 'left') : rawRevealDir;
  const stagger = Math.max(0.04, parseNumber(params.revealStagger, 0.18));

  const lineP = applyPresetEasing(clamp01(currentSec / 0.48), easing, {bezier, overshoot: 0});
  const quoteP = applyPresetEasing(
    clamp01((currentSec - stagger) / 0.62),
    easing,
    {bezier, overshoot: 0},
  );
  const authorP = applyPresetEasing(
    clamp01((currentSec - stagger * 2.1) / 0.55),
    'easeOutCubic',
  );

  const authorBlock = (author || authorRole) && (
    <div style={maskPaddingStyle}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          textAlign: resolvedTextAlign,
          opacity: clamp01(authorP * 1.2),
          transform: getRevealOffsetTransform(resolvedRevealDir, authorP, 34 * unitScale),
        }}
      >
        {author && <div style={authorStyle}>{author}</div>}
        {authorRole && <div style={{...sourceStyle, marginTop: `${2 * unitScale}px`}}>{authorRole}</div>}
      </div>
    </div>
  );

  return (
    <div style={{...outerStyle, opacity: opacity * exitFade}}>
      <div
        dir={dir}
        style={{
          ...(showBgPanel ? baseCardStyle : {}),
          width: `${widthPct}%`,
          maxWidth: `${width * 0.94}px`,
          padding: `${blockPad}px ${blockPad * 1.15}px`,
          transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
          transformOrigin: anchorPoint,
          display: 'flex',
          flexDirection: lineOnRight ? 'row-reverse' : 'row',
          alignItems: 'center',
          gap: `${26 * unitScale}px`,
        }}
      >
        {/* Vertical Accent Line drawing from top to bottom */}
        <div
          style={{
            width: `${lineW}px`,
            alignSelf: 'stretch',
            display: 'flex',
            alignItems: 'center',
            flexShrink: 0,
          }}
        >
          <div
            style={{
              width: '100%',
              height: `${lineHPct}%`,
              borderRadius: '999px',
              background: lineColor,
              transform: `scaleY(${clamp01(lineP)})`,
              transformOrigin: 'top center',
            }}
          />
        </div>

        {/* Masked Text Column */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: `${16 * unitScale}px`,
          }}
        >
          {authorPlacement === 'above' && authorBlock}

          <div style={maskPaddingStyle}>
            <div
              style={{
                ...quoteStyle,
                opacity: clamp01(quoteP * 1.3),
                transform: getRevealOffsetTransform(resolvedRevealDir, quoteP, 44 * unitScale),
              }}
            >
              {quoteText}
            </div>
          </div>

          {authorPlacement !== 'above' && authorBlock}
        </div>
      </div>
    </div>
  );
};
