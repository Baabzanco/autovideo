import React from 'react';
import type {MediaAsset} from '../types/media';
import {SampleSceneArtwork, type RenderVideoFn} from './BeforeAfterRenderer';
import {
  computeChapterProgressStats,
  computeResponsiveChapterMetrics,
  formatChapterNumber,
} from './chapterUtils';
import {
  applyPresetEasing,
  clamp,
  clamp01,
  parseBezier,
  parseBoolean,
  parseNumber,
  parseString,
} from './easing';
import {containsArabicScript, detectTextDirection} from './quoteTextUtils';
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

function getDirectionalTranslate(dir: string, progress: number, dist: number): string {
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

function getOpposingDirection(dir: string): string {
  switch (dir) {
    case 'left':
      return 'right';
    case 'right':
      return 'left';
    case 'down':
      return 'up';
    case 'up':
    default:
      return 'down';
  }
}

function getFlexPosition(alignment: string): {justifyContent: string; alignItems: string} {
  switch (alignment) {
    case 'top':
      return {justifyContent: 'center', alignItems: 'flex-start'};
    case 'bottom':
      return {justifyContent: 'center', alignItems: 'flex-end'};
    case 'left':
      return {justifyContent: 'flex-start', alignItems: 'center'};
    case 'right':
      return {justifyContent: 'flex-end', alignItems: 'center'};
    case 'top-left':
      return {justifyContent: 'flex-start', alignItems: 'flex-start'};
    case 'top-right':
      return {justifyContent: 'flex-end', alignItems: 'flex-start'};
    case 'bottom-left':
      return {justifyContent: 'flex-start', alignItems: 'flex-end'};
    case 'bottom-right':
      return {justifyContent: 'flex-end', alignItems: 'flex-end'};
    case 'center':
    default:
      return {justifyContent: 'center', alignItems: 'center'};
  }
}

export interface ChapterRendererProps {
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

export const ChapterRenderer: React.FC<ChapterRendererProps> = ({
  presetId,
  params,
  evalState,
  localFrame,
  fps,
  width,
  height,
  unitScale,
  mode,
  assets,
  resolveAssetUrl,
  renderVideo,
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
  const exitFade = 1 - evalState.exitProgress;
  const easing = parseString(params.easing, 'easeOutCubic') as PresetEasing;
  const bezier = parseBezier(params.bezierCurve, [0.22, 1, 0.36, 1]);

  const presentationMode = parseString(params.presentationMode, 'card');
  const isCardMode = presentationMode === 'card';

  const chapterPrefix = parseString(params.chapterPrefix, '').trim();
  const chapterNumberRaw = parseString(params.chapterNumber, '').trim();
  const title = parseString(params.title, '');
  const subtitle = parseString(params.subtitle, '').trim();
  const textDirMode = parseString(params.textDirection, 'auto');

  const combinedText = `${chapterPrefix}${chapterNumberRaw}${title}${subtitle}`;
  const dir = detectTextDirection(combinedText, textDirMode);
  const isRtl = dir === 'rtl';
  const hasArabic = containsArabicScript(combinedText);

  const safeAreaPct = clamp(parseNumber(params.safeAreaPct, 8), 2, 18);
  const responsive = computeResponsiveChapterMetrics(width, height, safeAreaPct, title);

  const posX = parseNumber(params.posX, 0);
  const posY = parseNumber(params.posY, 0);
  const widthPct = clamp(parseNumber(params.widthPct, 86), 20, 100);
  const heightPct = clamp(parseNumber(params.heightPct, 74), 15, 100);
  const userScale = clamp(parseNumber(params.scale, 1), 0.3, 2.5);
  const rotation = parseNumber(params.rotation, 0);
  const anchorPoint = parseString(params.anchorPoint, 'center');
  const alignment = parseString(params.alignment, 'center');

  const requestedAlign = parseString(params.textAlign, 'left');
  const resolvedTextAlign: React.CSSProperties['textAlign'] =
    requestedAlign === 'center'
      ? 'center'
      : requestedAlign === 'justify'
        ? 'justify'
        : isRtl && requestedAlign === 'left'
          ? 'right'
          : (requestedAlign as React.CSSProperties['textAlign']);

  const blockAlignItems =
    resolvedTextAlign === 'center'
      ? 'center'
      : resolvedTextAlign === 'right'
        ? isRtl
          ? 'flex-start'
          : 'flex-end'
        : isRtl
          ? 'flex-end'
          : 'flex-start';

  // Title typography
  const titleFontFamily = parseString(
    params.fontFamily,
    isRtl
      ? '"Vazirmatn", "Noto Naskh Arabic", Tahoma, sans-serif'
      : 'Inter, system-ui, -apple-system, sans-serif',
  );
  const titleFontWeight = parseString(params.fontWeight, '700');
  const titleFontSize = Math.max(
    12,
    parseNumber(params.fontSize, 46) * unitScale * responsive.contentScale,
  );
  const titleLineHeight = clamp(parseNumber(params.lineHeight, isRtl ? 1.45 : 1.15), 0.9, 2.2);
  const titleLetterSpacing = hasArabic ? 0 : parseNumber(params.letterSpacing, 0) * unitScale;
  const titleTextTransform = (
    hasArabic ? 'none' : parseString(params.textTransform, 'none')
  ) as React.CSSProperties['textTransform'];
  const titleColor = parseString(params.textColor, '#f8fafc');
  const titleStrokeColor = parseString(params.textStrokeColor, '#0f172a');
  const titleStrokeWidth = Math.max(0, parseNumber(params.textStrokeWidth, 0)) * unitScale;

  const titleStyle: React.CSSProperties = {
    fontFamily: titleFontFamily,
    fontWeight: titleFontWeight,
    fontSize: `${titleFontSize}px`,
    lineHeight: titleLineHeight,
    letterSpacing: titleLetterSpacing !== 0 ? `${titleLetterSpacing}px` : undefined,
    textAlign: resolvedTextAlign,
    textTransform: titleTextTransform,
    color: titleColor,
    direction: dir,
    unicodeBidi: 'plaintext',
    whiteSpace: 'pre-wrap',
    wordBreak: 'normal',
    overflowWrap: 'break-word',
    WebkitTextStroke:
      titleStrokeWidth > 0 ? `${titleStrokeWidth}px ${titleStrokeColor}` : undefined,
  };

  // Independent Prefix Typography
  const prefixHasArabic = containsArabicScript(chapterPrefix);
  const prefixStyle: React.CSSProperties = {
    fontFamily: parseString(params.prefixFontFamily, titleFontFamily),
    fontWeight: parseString(params.prefixFontWeight, '700'),
    fontSize: `${Math.max(8, parseNumber(params.prefixFontSize, 15) * unitScale * (responsive.isPortrait ? 0.9 : 1))}px`,
    color: parseString(params.prefixColor, accentColor),
    letterSpacing: prefixHasArabic
      ? undefined
      : `${parseNumber(params.prefixLetterSpacing, 3) * unitScale}px`,
    lineHeight: 1.25,
    direction: detectTextDirection(chapterPrefix, textDirMode),
    unicodeBidi: 'plaintext',
  };

  // Independent Number Typography
  const numberStyle: React.CSSProperties = {
    fontFamily: parseString(params.numberFontFamily, titleFontFamily),
    fontWeight: parseString(params.numberFontWeight, '800'),
    fontSize: `${Math.max(9, parseNumber(params.numberFontSize, 18) * unitScale)}px`,
    color: parseString(params.numberColor, '#f8fafc'),
    lineHeight: 1.1,
    fontVariantNumeric: 'tabular-nums',
  };

  // Independent Subtitle Typography
  const subtitleStyle: React.CSSProperties = {
    fontFamily: parseString(params.subtitleFontFamily, titleFontFamily),
    fontWeight: parseString(params.subtitleFontWeight, '400'),
    fontSize: `${Math.max(9, parseNumber(params.subtitleFontSize, 20) * unitScale * (responsive.isPortrait ? 0.9 : 1))}px`,
    color: parseString(params.subtitleColor, '#cbd5e1'),
    lineHeight: clamp(parseNumber(params.subtitleLineHeight, isRtl ? 1.55 : 1.4), 1, 2.2),
    textAlign: resolvedTextAlign,
    direction: detectTextDirection(subtitle, textDirMode),
    unicodeBidi: 'plaintext',
    whiteSpace: 'pre-wrap',
    wordBreak: 'normal',
    overflowWrap: 'break-word',
    maxWidth: '100%',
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

  const bgMedia = resolveMedia(params.bgMedia);
  const logoMedia = resolveMedia(params.logoMedia);
  const logoSize = Math.max(14, parseNumber(params.logoSize, 32) * unitScale);

  const renderMediaNode = (
    media: {url: string; type: 'image' | 'video'},
    style: React.CSSProperties,
  ) => {
    if (media.type === 'video' && renderVideo && mode === 'stage') {
      return renderVideo({
        src: media.url,
        offsetFrames: 0,
        muted: true,
        style,
      });
    }
    if (media.type === 'video') {
      return <video src={media.url} muted playsInline style={style} />;
    }
    return <img src={media.url} alt="" style={style} />;
  };

  const renderBackdropLayer = (extraDim = 0, extraBlur = 0, showVignette = false) => {
    if (!isCardMode && !bgMedia && extraDim <= 0.01 && !showVignette) return null;
    const dimAlpha = clamp01(isCardMode ? Math.max(extraDim, bgMedia ? 0.52 : 0) : extraDim);
    const totalBlur = Math.max(backdropBlur, extraBlur);
    return (
      <div style={{position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden'}}>
        {isCardMode && !bgMedia && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: gradient || hexToRgba(bgColor, bgOpacity),
              opacity: clamp01(bgOpacity * evalState.clampedPresence),
            }}
          />
        )}
        {bgMedia && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              filter: totalBlur > 0.2 ? `blur(${totalBlur}px)` : undefined,
              transform: totalBlur > 0.2 ? 'scale(1.06)' : undefined,
              opacity: evalState.clampedPresence,
            }}
          >
            {renderMediaNode(bgMedia, {
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            })}
          </div>
        )}
        {dimAlpha > 0.01 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: hexToRgba(bgColor, dimAlpha * evalState.clampedPresence),
              backdropFilter: !bgMedia && totalBlur > 0.2 ? `blur(${totalBlur}px)` : undefined,
              WebkitBackdropFilter: !bgMedia && totalBlur > 0.2 ? `blur(${totalBlur}px)` : undefined,
            }}
          />
        )}
        {showVignette && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'radial-gradient(circle at 50% 50%, transparent 38%, rgba(4, 6, 14, 0.72) 100%)',
              opacity: evalState.clampedPresence,
            }}
          />
        )}
      </div>
    );
  };

  const renderLogo = (animProgress: number) => {
    if (!logoMedia) return null;
    return (
      <img
        src={logoMedia.url}
        alt=""
        style={{
          height: `${logoSize}px`,
          width: 'auto',
          maxWidth: `${logoSize * 3.5}px`,
          objectFit: 'contain',
          opacity: clamp01(animProgress),
          transform: `scale(${0.88 + clamp01(animProgress) * 0.12})`,
        }}
      />
    );
  };

  const renderLabelRow = (animProgress: number, numberOverride?: string) => {
    const numText = numberOverride ?? chapterNumberRaw;
    if (!chapterPrefix && !numText && !logoMedia) return null;
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: isRtl ? 'row-reverse' : 'row',
          alignItems: 'center',
          gap: `${10 * unitScale}px`,
          opacity: clamp01(animProgress),
          transform: getDirectionalTranslate('up', clamp01(animProgress), 10 * unitScale),
        }}
      >
        {renderLogo(animProgress)}
        {(chapterPrefix || numText) && (
          <div
            style={{
              display: 'flex',
              flexDirection: isRtl ? 'row-reverse' : 'row',
              alignItems: 'baseline',
              gap: `${7 * unitScale}px`,
            }}
          >
            {chapterPrefix && <span style={prefixStyle}>{chapterPrefix}</span>}
            {numText && <span style={numberStyle}>{numText}</span>}
          </div>
        )}
      </div>
    );
  };

  const flexPos = getFlexPosition(alignment);
  const safeFrameContainer: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    padding: `${responsive.safePadY}px ${responsive.safePadX}px`,
    display: 'flex',
    justifyContent: flexPos.justifyContent,
    alignItems: flexPos.alignItems,
    overflow: 'hidden',
    pointerEvents: 'none',
    opacity,
  };

  const blockTransform = `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`;

  // ── PRESET 01 — Minimal Editorial ─────────────────────────────────────────
  if (presetId === 'chapter-minimal-editorial') {
    const vSpace = Math.max(2, parseNumber(params.verticalSpacing, 14)) * unitScale;
    const lineW = Math.max(16, parseNumber(params.accentLineWidth, 96)) * unitScale;
    const lineT = Math.max(1, parseNumber(params.accentLineThickness, 3)) * unitScale;
    const revealDir = parseString(params.revealDirection, 'up');
    const travel = parseNumber(params.travelDistance, 44) * unitScale;

    const pLabel = evalState.getStaggerProgress(0, 4);
    const pLine = evalState.getStaggerProgress(1, 4);
    const pTitle = evalState.getStaggerProgress(2, 4);
    const pSub = evalState.getStaggerProgress(3, 4);

    return (
      <div style={safeFrameContainer}>
        {renderBackdropLayer()}
        <div
          style={{
            position: 'relative',
            width: `${widthPct}%`,
            maxWidth: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: blockAlignItems,
            gap: `${vSpace}px`,
            transform: blockTransform,
            transformOrigin: anchorPoint,
            opacity: exitFade,
          }}
        >
          {renderLabelRow(pLabel)}

          <div
            style={{
              width: `${lineW}px`,
              height: `${lineT}px`,
              background: accentColor,
              borderRadius: '999px',
              transform: `scaleX(${clamp01(pLine)})`,
              transformOrigin:
                resolvedTextAlign === 'center'
                  ? 'center'
                  : blockAlignItems === 'flex-end'
                    ? 'right center'
                    : 'left center',
              opacity: clamp01(pLine),
            }}
          />

          <div style={{overflow: 'hidden', maxWidth: '100%'}}>
            <div
              style={{
                ...titleStyle,
                transform: getDirectionalTranslate(revealDir, pTitle, travel),
                opacity: clamp01(pTitle * 1.15),
              }}
            >
              {title}
            </div>
          </div>

          {subtitle && (
            <div
              style={{
                ...subtitleStyle,
                opacity: clamp01(pSub) * 0.88,
                transform: getDirectionalTranslate('up', clamp01(pSub), 12 * unitScale),
              }}
            >
              {subtitle}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── PRESET 02 — Oversized Chapter Number ──────────────────────────────────
  if (presetId === 'chapter-oversized-number') {
    const paddingMode = parseString(params.numberPadding, '2digit');
    const formattedNum = formatChapterNumber(chapterNumberRaw || '1', paddingMode);
    const layering = parseString(params.numberLayering, 'behind');
    const numOffsetX = parseNumber(params.numberOffsetX, -12);
    const numOffsetY = parseNumber(params.numberOffsetY, -6);
    const numStyle = parseString(params.numberStyle, 'outlined');
    const numOpacity = clamp01(parseNumber(params.numberOpacity, 0.34));
    const numStrokeW = Math.max(0.5, parseNumber(params.numberStrokeWidth, 2.5)) * unitScale;
    const enterDir = parseString(params.direction, 'right');
    const oppDir = getOpposingDirection(enterDir);
    const travel = parseNumber(params.travelDistance, 52) * unitScale;

    const pNum = evalState.getStaggerProgress(0, 3);
    const pTitle = evalState.getStaggerProgress(1, 3);
    const pSub = evalState.getStaggerProgress(2, 3);

    const numSizePx = Math.max(
      36,
      parseNumber(params.numberFontSize, 210) * unitScale * (responsive.isPortrait ? 0.68 : 1),
    );
    const numColor = parseString(params.numberColor, accentColor);

    const giantNumberCss: React.CSSProperties = {
      fontFamily: parseString(params.numberFontFamily, titleFontFamily),
      fontWeight: parseString(params.numberFontWeight, '800'),
      fontSize: `${numSizePx}px`,
      lineHeight: 0.88,
      fontVariantNumeric: 'tabular-nums',
      color: numStyle === 'outlined' ? 'transparent' : numColor,
      WebkitTextStroke:
        numStyle === 'solid' ? undefined : `${numStrokeW}px ${numColor}`,
      opacity: numOpacity * clamp01(pNum),
      userSelect: 'none',
    };

    const headlineBlock = (
      <div
        style={{
          position: 'relative',
          zIndex: 2,
          display: 'flex',
          flexDirection: 'column',
          alignItems: blockAlignItems,
          gap: `${12 * unitScale}px`,
          maxWidth: '100%',
        }}
      >
        {(chapterPrefix || logoMedia) && (
          <div
            style={{
              display: 'flex',
              flexDirection: isRtl ? 'row-reverse' : 'row',
              alignItems: 'center',
              gap: `${10 * unitScale}px`,
              opacity: clamp01(pTitle),
            }}
          >
            {renderLogo(pTitle)}
            {chapterPrefix && <span style={prefixStyle}>{chapterPrefix}</span>}
          </div>
        )}
        <div
          style={{
            ...titleStyle,
            transform: getDirectionalTranslate(oppDir, pTitle, travel),
            opacity: clamp01(pTitle),
          }}
        >
          {title}
        </div>
        {subtitle && (
          <div
            style={{
              ...subtitleStyle,
              opacity: clamp01(pSub) * 0.88,
              transform: getDirectionalTranslate('up', clamp01(pSub), 14 * unitScale),
            }}
          >
            {subtitle}
          </div>
        )}
      </div>
    );

    if (layering === 'beside') {
      const sideDir = isRtl ? 'row-reverse' : 'row';
      return (
        <div style={safeFrameContainer}>
          {renderBackdropLayer()}
          <div
            style={{
              position: 'relative',
              width: `${widthPct}%`,
              display: 'flex',
              flexDirection: responsive.isPortrait ? 'column' : sideDir,
              alignItems: 'center',
              justifyContent: blockAlignItems === 'center' ? 'center' : 'flex-start',
              gap: `${28 * unitScale}px`,
              transform: blockTransform,
              transformOrigin: anchorPoint,
              opacity: exitFade,
            }}
          >
            {formattedNum && (
              <div
                style={{
                  ...giantNumberCss,
                  transform: `${getDirectionalTranslate(enterDir, pNum, travel)} scale(${0.82 + pNum * 0.18})`,
                  flexShrink: 0,
                }}
              >
                {formattedNum}
              </div>
            )}
            <div style={{flex: 1, minWidth: 0}}>{headlineBlock}</div>
          </div>
        </div>
      );
    }

    return (
      <div style={safeFrameContainer}>
        {renderBackdropLayer()}
        <div
          style={{
            position: 'relative',
            width: `${widthPct}%`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: blockAlignItems,
            justifyContent: 'center',
            transform: blockTransform,
            transformOrigin: anchorPoint,
            opacity: exitFade,
          }}
        >
          {formattedNum && (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                zIndex: 1,
                pointerEvents: 'none',
                transform: `translate(calc(-50% + ${numOffsetX}%), calc(-50% + ${numOffsetY}%)) ${getDirectionalTranslate(enterDir, pNum, travel)} scale(${0.82 + pNum * 0.18})`,
                ...giantNumberCss,
              }}
            >
              {formattedNum}
            </div>
          )}
          {headlineBlock}
        </div>
      </div>
    );
  }

  // ── PRESET 03 — Cinematic Chapter ─────────────────────────────────────────
  if (presetId === 'chapter-cinematic') {
    const bgDimming = clamp01(parseNumber(params.bgDimming, 0.52));
    const showVignette = parseBoolean(params.showVignette, true);
    const showSeparator = parseBoolean(params.showSeparatorLine, true);
    const letterboxBars = parseBoolean(params.letterboxBars, true);
    const letterboxH = clamp(parseNumber(params.letterboxHeightPct, 9), 3, 18);
    const trackingDelta = hasArabic
      ? 0
      : Math.max(0, parseNumber(params.letterSpacingDelta, 5)) * unitScale;
    const travel = parseNumber(params.travelDistance, 22) * unitScale;

    const pMain = evalState.enterProgress;
    const fadeOpacity = clamp01(pMain) * exitFade;
    const extraTracking = (1 - clamp01(pMain)) * trackingDelta * -0.5 + clamp01(pMain) * trackingDelta;
    const activeTracking = titleLetterSpacing + extraTracking;

    return (
      <div style={safeFrameContainer}>
        {renderBackdropLayer(bgDimming, backdropBlur, showVignette)}

        {letterboxBars && (
          <>
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: `${letterboxH * evalState.clampedPresence}%`,
                backgroundColor: '#04060c',
                zIndex: 3,
              }}
            />
            <div
              style={{
                position: 'absolute',
                bottom: 0,
                left: 0,
                right: 0,
                height: `${letterboxH * evalState.clampedPresence}%`,
                backgroundColor: '#04060c',
                zIndex: 3,
              }}
            />
          </>
        )}

        <div
          style={{
            position: 'relative',
            zIndex: 2,
            width: `${widthPct}%`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: blockAlignItems,
            gap: `${14 * unitScale}px`,
            transform: `${blockTransform} ${getDirectionalTranslate('up', pMain, travel)}`,
            transformOrigin: anchorPoint,
            opacity: fadeOpacity,
          }}
        >
          {renderLabelRow(pMain)}

          <div
            style={{
              ...titleStyle,
              letterSpacing: hasArabic ? undefined : `${activeTracking}px`,
            }}
          >
            {title}
          </div>

          {showSeparator && (
            <div
              style={{
                width: `${clamp(180 * clamp01(pMain), 0, 320) * unitScale}px`,
                height: `${Math.max(1.2, 1.5 * unitScale)}px`,
                background: `linear-gradient(90deg, transparent 0%, ${accentColor} 50%, transparent 100%)`,
                opacity: clamp01(pMain) * 0.85,
              }}
            />
          )}

          {subtitle && (
            <div style={{...subtitleStyle, opacity: clamp01(pMain) * 0.84}}>{subtitle}</div>
          )}
        </div>
      </div>
    );
  }

  // ── PRESET 04 — Floating Chapter Panel ────────────────────────────────────
  if (presetId === 'chapter-floating-panel') {
    const panelPad = Math.max(8, parseNumber(params.panelPadding, 24)) * unitScale;
    const panelStartScale = clamp(parseNumber(params.panelStartScale, 0.88), 0.5, 1.2);
    const useGradientBg = parseBoolean(params.useGradientBg, true);
    const enterDir = parseString(params.direction, 'up');
    const travel = parseNumber(params.travelDistance, 36) * unitScale;

    const pPanel = evalState.enterProgress;
    const panelScaleAnim = panelStartScale + (1 - panelStartScale) * pPanel;
    const pLabel = evalState.getStaggerProgress(0, 3);
    const pTitle = evalState.getStaggerProgress(1, 3);
    const pSub = evalState.getStaggerProgress(2, 3);

    const cardWidthPct = responsive.isPortrait ? Math.max(widthPct, 88) : widthPct;

    return (
      <div style={safeFrameContainer}>
        {isCardMode && renderBackdropLayer()}
        <div
          style={{
            position: 'relative',
            width: `${cardWidthPct}%`,
            minHeight: `${heightPct}%`,
            maxWidth: '100%',
            padding: `${panelPad}px`,
            background: useGradientBg ? gradient : hexToRgba(bgColor, bgOpacity),
            border: borderWidth > 0 ? `${borderWidth}px solid ${hexToRgba(borderColor, 0.65)}` : 'none',
            borderRadius: `${cornerRadius}px`,
            boxShadow:
              shadowStrength > 0
                ? `0 ${20 * unitScale}px ${48 * unitScale}px rgba(6, 10, 24, ${0.65 * shadowStrength})`
                : 'none',
            backdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
            WebkitBackdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            alignItems: blockAlignItems,
            gap: `${10 * unitScale}px`,
            transform: `${blockTransform} ${getDirectionalTranslate(enterDir, pPanel, travel)} scale(${panelScaleAnim})`,
            transformOrigin: anchorPoint,
            opacity: clamp01(pPanel) * exitFade,
          }}
        >
          {renderLabelRow(pLabel)}
          <div
            style={{
              ...titleStyle,
              opacity: clamp01(pTitle),
              transform: getDirectionalTranslate('up', clamp01(pTitle), 14 * unitScale),
            }}
          >
            {title}
          </div>
          {subtitle && (
            <div
              style={{
                ...subtitleStyle,
                opacity: clamp01(pSub) * 0.86,
                transform: getDirectionalTranslate('up', clamp01(pSub), 10 * unitScale),
              }}
            >
              {subtitle}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── PRESET 05 — Split Layout Chapter ──────────────────────────────────────
  if (presetId === 'chapter-split-layout') {
    const orientation = parseString(params.layoutOrientation, 'horizontal');
    const isVert = orientation === 'vertical' || responsive.isPortrait;
    const splitRatio = clamp(parseNumber(params.splitRatio, 50), 25, 75);
    const swapRegions = parseBoolean(params.swapRegions, false);
    const textPadding = Math.max(12, parseNumber(params.textPadding, 38)) * unitScale;
    const mediaFit = parseString(params.mediaFit, 'cover') as React.CSSProperties['objectFit'];
    const mediaScale = clamp(parseNumber(params.mediaScale, 1.04), 0.8, 2.5);
    const textPanelBg = parseString(params.textPanelBg, bgColor);
    const mediaPanelBg = parseString(params.mediaPanelBg, '#1e293b');
    const dividerWidth = Math.max(0, parseNumber(params.dividerWidth, 3)) * unitScale;
    const dividerColor = parseString(params.dividerColor, accentColor);

    const pTextPanel = evalState.getStaggerProgress(0, 3);
    const pMediaPanel = evalState.getStaggerProgress(1, 3);
    const pCopy = evalState.getStaggerProgress(2, 3);

    const textSlideClip = isVert
      ? `inset(${(1 - clamp01(pTextPanel)) * 100}% 0 0 0)`
      : `inset(0 ${(1 - clamp01(pTextPanel)) * 100}% 0 0)`;
    const mediaSlideClip = isVert
      ? `inset(0 0 ${(1 - clamp01(pMediaPanel)) * 100}% 0)`
      : `inset(0 0 0 ${(1 - clamp01(pMediaPanel)) * 100}%)`;

    const textRegion = (
      <div
        style={{
          flex: `0 0 ${splitRatio}%`,
          position: 'relative',
          background: isCardMode ? textPanelBg : hexToRgba(textPanelBg, Math.min(0.9, bgOpacity)),
          padding: `${textPadding}px`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: blockAlignItems,
          gap: `${12 * unitScale}px`,
          clipPath: textSlideClip,
          overflow: 'hidden',
        }}
      >
        {renderLabelRow(pCopy)}
        <div
          style={{
            ...titleStyle,
            opacity: clamp01(pCopy),
            transform: getDirectionalTranslate('up', clamp01(pCopy), 16 * unitScale),
          }}
        >
          {title}
        </div>
        {subtitle && (
          <div
            style={{
              ...subtitleStyle,
              opacity: clamp01(pCopy) * 0.85,
              transform: getDirectionalTranslate('up', clamp01(pCopy), 12 * unitScale),
            }}
          >
            {subtitle}
          </div>
        )}
      </div>
    );

    const mediaRegion = (
      <div
        style={{
          flex: 1,
          position: 'relative',
          background: mediaPanelBg,
          clipPath: mediaSlideClip,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: `scale(${mediaScale * (1.06 - clamp01(pMediaPanel) * 0.06)})`,
            transformOrigin: 'center center',
          }}
        >
          {bgMedia ? (
            renderMediaNode(bgMedia, {
              width: '100%',
              height: '100%',
              objectFit: mediaFit,
            })
          ) : (
            <SampleSceneArtwork variant="after" />
          )}
        </div>
      </div>
    );

    const dividerNode =
      dividerWidth > 0 ? (
        <div
          style={{
            flexShrink: 0,
            ...(isVert
              ? {width: '100%', height: `${dividerWidth}px`}
              : {height: '100%', width: `${dividerWidth}px`}),
            backgroundColor: dividerColor,
            opacity: clamp01(pMediaPanel),
          }}
        />
      ) : null;

    return (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: isVert ? 'column' : isRtl ? 'row-reverse' : 'row',
          overflow: 'hidden',
          pointerEvents: 'none',
          opacity: opacity * exitFade,
          transform: blockTransform,
        }}
      >
        {swapRegions ? (
          <>
            {mediaRegion}
            {dividerNode}
            {textRegion}
          </>
        ) : (
          <>
            {textRegion}
            {dividerNode}
            {mediaRegion}
          </>
        )}
      </div>
    );
  }

  // ── PRESET 06 — Chapter Progress ──────────────────────────────────────────
  const totalChapters = Math.max(2, Math.round(parseNumber(params.totalChapters, 6)));
  const currentChapter = Math.max(1, Math.round(parseNumber(params.currentChapter, 3)));
  const progressMode = parseString(params.progressMode, 'segmented');
  const showNumeric = parseBoolean(params.showNumericProgress, true);
  const numericFormat = parseString(params.numericFormat, 'fraction') as 'fraction' | 'percent';
  const progressPlacement = parseString(params.progressPlacement, 'bottom');
  const completedColor = parseString(params.completedColor, '#4f46e5');
  const activeColor = parseString(params.activeColor, accentColor);
  const remainingColor = parseString(params.remainingColor, '#334155');
  const segmentGap = Math.max(2, parseNumber(params.segmentGap, 8)) * unitScale;
  const barThickness = Math.max(3, parseNumber(params.barThickness, 8)) * unitScale;
  const barRadius = Math.max(0, parseNumber(params.barRadius, 6)) * unitScale;
  const progressDuration = Math.max(0.15, parseNumber(params.progressDuration, 0.9));

  const stats = computeChapterProgressStats(currentChapter, totalChapters, numericFormat);
  const rawProgressAnim = clamp01(currentSec / progressDuration);
  const progressAnim =
    applyPresetEasing(rawProgressAnim, easing, {bezier, overshoot: 0}) * exitFade;

  const pTitle = evalState.getStaggerProgress(1, 3);
  const pSub = evalState.getStaggerProgress(2, 3);

  const progressBarNode = (
    <div
      style={{
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: blockAlignItems,
        gap: `${8 * unitScale}px`,
      }}
    >
      <div
        style={{
          width: '100%',
          display: 'flex',
          flexDirection: isRtl ? 'row-reverse' : 'row',
          alignItems: 'center',
          gap: `${12 * unitScale}px`,
        }}
      >
        {progressMode === 'continuous' ? (
          <div
            style={{
              flex: 1,
              height: `${barThickness}px`,
              backgroundColor: remainingColor,
              borderRadius: `${barRadius}px`,
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                ...(isRtl ? {right: 0} : {left: 0}),
                width: `${stats.ratio * 100 * progressAnim}%`,
                background: `linear-gradient(${isRtl ? '270deg' : '90deg'}, ${completedColor} 0%, ${activeColor} 100%)`,
                borderRadius: `${barRadius}px`,
              }}
            />
          </div>
        ) : (
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: isRtl ? 'row-reverse' : 'row',
              gap: `${segmentGap}px`,
            }}
          >
            {Array.from({length: stats.total}).map((_, idx) => {
              const chapterIdx = idx + 1;
              const isCompleted = chapterIdx < stats.current;
              const isActive = chapterIdx === stats.current;
              const segStart = idx / Math.max(1, stats.current);
              const segSpan = 1 / Math.max(1, stats.current);
              const segFill =
                chapterIdx <= stats.current
                  ? clamp01((progressAnim - segStart * 0.72) / Math.max(0.18, segSpan))
                  : 0;
              const fillColor = isActive ? activeColor : completedColor;

              return (
                <div
                  key={idx}
                  style={{
                    flex: 1,
                    height: `${barThickness}px`,
                    backgroundColor: remainingColor,
                    borderRadius: `${barRadius}px`,
                    overflow: 'hidden',
                    position: 'relative',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      ...(isRtl ? {right: 0} : {left: 0}),
                      width: `${(isCompleted || isActive ? segFill : 0) * 100}%`,
                      backgroundColor: fillColor,
                      boxShadow: isActive ? `0 0 ${12 * unitScale}px ${activeColor}` : undefined,
                      borderRadius: `${barRadius}px`,
                    }}
                  />
                </div>
              );
            })}
          </div>
        )}

        {showNumeric && (
          <span
            style={{
              ...numberStyle,
              fontSize: `${Math.max(10, 14 * unitScale)}px`,
              color: activeColor,
              flexShrink: 0,
              opacity: clamp01(progressAnim * 1.2),
            }}
          >
            {stats.label}
          </span>
        )}
      </div>
    </div>
  );

  const titleCopyNode = (
    <div
      style={{
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: blockAlignItems,
        gap: `${8 * unitScale}px`,
      }}
    >
      {renderLabelRow(pTitle)}
      <div
        style={{
          ...titleStyle,
          opacity: clamp01(pTitle),
          transform: getDirectionalTranslate('up', clamp01(pTitle), 18 * unitScale),
        }}
      >
        {title}
      </div>
      {subtitle && (
        <div
          style={{
            ...subtitleStyle,
            opacity: clamp01(pSub) * 0.86,
            transform: getDirectionalTranslate('up', clamp01(pSub), 12 * unitScale),
          }}
        >
          {subtitle}
        </div>
      )}
    </div>
  );

  return (
    <div style={safeFrameContainer}>
      {renderBackdropLayer()}
      <div
        style={{
          position: 'relative',
          width: `${widthPct}%`,
          padding: isCardMode ? `${18 * unitScale}px ${22 * unitScale}px` : undefined,
          borderRadius: cornerRadius > 0 ? `${cornerRadius}px` : undefined,
          display: 'flex',
          flexDirection: 'column',
          alignItems: blockAlignItems,
          gap: `${18 * unitScale}px`,
          transform: blockTransform,
          transformOrigin: anchorPoint,
          opacity: exitFade,
        }}
      >
        {progressPlacement === 'top' ? (
          <>
            {progressBarNode}
            {titleCopyNode}
          </>
        ) : (
          <>
            {titleCopyNode}
            {progressBarNode}
          </>
        )}
      </div>
    </div>
  );
};
