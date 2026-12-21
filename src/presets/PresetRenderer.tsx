import React from 'react';
import type {MediaAsset} from '../types/media';
import {
  BEFORE_AFTER_PRESET_IDS,
  BeforeAfterRenderer,
  SampleSceneArtwork,
  type RenderVideoFn,
} from './BeforeAfterRenderer';
import {clamp, clamp01, parseBoolean, parseNumber, parseString} from './easing';
import {mergePresetDefaults} from './registry';
import type {MotionPresetDefinition, PresetParams} from './types';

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

function getAlignmentFlex(alignment: string): {justifyContent: string; alignItems: string} {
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

export interface PresetRendererProps {
  preset: MotionPresetDefinition;
  params?: Record<string, unknown>;
  localFrame: number;
  totalFrames: number;
  fps: number;
  width: number;
  height: number;
  mode?: 'stage' | 'preview';
  assets?: ReadonlyArray<MediaAsset>;
  resolveAssetUrl?: (asset: MediaAsset) => string;
  renderVideo?: RenderVideoFn;
}

export const PresetRenderer: React.FC<PresetRendererProps> = ({
  preset,
  params: rawParams,
  localFrame,
  totalFrames,
  fps,
  width,
  height,
  mode = 'stage',
  assets = [],
  resolveAssetUrl,
  renderVideo,
}) => {
  const params: PresetParams = mergePresetDefaults(preset, rawParams);
  const effectiveId = preset.isUserPreset && preset.sourcePresetId ? preset.sourcePresetId : preset.id;

  const evalState = preset.evaluateAnimation({
    localFrame,
    totalFrames: Math.max(1, totalFrames),
    fps: Math.max(1, fps),
    params,
  });

  // Responsive unit scaling relative to the shorter canvas edge so 16:9, 9:16, 1:1 all look balanced
  const baseEdge = Math.max(120, Math.min(width, height));
  const unitScale = baseEdge / 720;

  const posX = parseNumber(params.posX, 0);
  const posY = parseNumber(params.posY, 0);
  const widthPct = clamp(parseNumber(params.widthPct, 84), 15, 100);
  const heightPct = clamp(parseNumber(params.heightPct, 60), 8, 100);
  const userScale = clamp(parseNumber(params.scale, 1), 0.25, 3);
  const rotation = parseNumber(params.rotation, 0);
  const anchorPoint = parseString(params.anchorPoint, 'center');
  const alignment = parseString(params.alignment, 'center');
  const opacity = clamp01(parseNumber(params.opacity, 1));

  const accentColor = parseString(params.accentColor, '#4a4e8f');
  const gradient = parseString(params.gradient, 'linear-gradient(135deg, #4a4e8f 0%, #a490c2 100%)');
  const bgColor = parseString(params.bgColor, '#1b1228');
  const bgOpacity = clamp01(parseNumber(params.bgOpacity, 0.88));
  const borderColor = parseString(params.borderColor, '#a490c2');
  const borderWidth = Math.max(0, parseNumber(params.borderWidth, 1)) * unitScale;
  const cornerRadius = Math.max(0, parseNumber(params.cornerRadius, 14)) * unitScale;
  const shadowStrength = clamp01(parseNumber(params.shadowStrength, 0.5));
  const backdropBlur = Math.max(0, parseNumber(params.backdropBlur, 8)) * unitScale;
  const blendMode = parseString(params.blendMode, 'normal') as React.CSSProperties['mixBlendMode'];

  const fontFamily = parseString(params.fontFamily, 'Inter, system-ui, sans-serif');
  const fontWeight = parseString(params.fontWeight, '700');
  const fontSize = Math.max(10, parseNumber(params.fontSize, 38) * unitScale);
  const lineHeight = clamp(parseNumber(params.lineHeight, 1.15), 0.8, 2.2);
  const letterSpacing = parseNumber(params.letterSpacing, 0) * unitScale;
  const textAlign = parseString(params.textAlign, 'left') as React.CSSProperties['textAlign'];
  const textTransform = parseString(params.textTransform, 'none') as React.CSSProperties['textTransform'];
  const textColor = parseString(params.textColor, '#ffffff');
  const textStrokeColor = parseString(params.textStrokeColor, '#1b1228');
  const textStrokeWidth = Math.max(0, parseNumber(params.textStrokeWidth, 0)) * unitScale;

  const travelDistance = parseNumber(params.travelDistance, 48) * unitScale;
  const direction = parseString(params.direction, 'up');

  const resolveMediaUrl = (slotValue: unknown): string | null => {
    const val = typeof slotValue === 'string' ? slotValue.trim() : '';
    if (!val) return null;
    if (val.startsWith('http://') || val.startsWith('https://') || val.startsWith('/') || val.startsWith('data:')) {
      return val;
    }
    const found = assets.find((a) => a.id === val);
    if (!found) return null;
    return resolveAssetUrl ? resolveAssetUrl(found) : null;
  };

  const textStyle: React.CSSProperties = {
    fontFamily,
    fontWeight,
    fontSize,
    lineHeight,
    letterSpacing,
    textAlign,
    textTransform,
    color: textColor,
    WebkitTextStroke: textStrokeWidth > 0 ? `${textStrokeWidth}px ${textStrokeColor}` : undefined,
  };

  const cardSurfaceStyle: React.CSSProperties = {
    background: hexToRgba(bgColor, bgOpacity),
    border: borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : 'none',
    borderRadius: cornerRadius,
    boxShadow:
      shadowStrength > 0
        ? `0 ${18 * unitScale}px ${48 * unitScale}px rgba(15, 10, 28, ${0.65 * shadowStrength})`
        : 'none',
    backdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
    WebkitBackdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
  };

  const tx = evalState.offsetX * travelDistance;
  const ty = evalState.offsetY * travelDistance;
  const scaleAnim = direction === 'scale' ? 0.72 + evalState.presence * 0.28 : 1;

  const wrapperAlign = getAlignmentFlex(alignment);
  const outerStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    justifyContent: wrapperAlign.justifyContent,
    alignItems: wrapperAlign.alignItems,
    padding: `${Math.round(baseEdge * 0.05)}px`,
    pointerEvents: 'none',
    overflow: 'hidden',
    mixBlendMode: blendMode,
  };

  const transformStyle: React.CSSProperties = {
    transform: `translate(${posX}%, ${posY}%) translate(${tx}px, ${ty}px) scale(${userScale * scaleAnim}) rotate(${rotation}deg)`,
    transformOrigin: anchorPoint,
    opacity: opacity * evalState.clampedPresence,
  };

  // ── TRANSITION PRESETS ────────────────────────────────────────────────────
  if (effectiveId === 'trans-whip-slide') {
    const p = evalState.transitionProgress;
    const isRight = direction === 'right';
    const isUp = direction === 'up';
    const isDown = direction === 'down';
    const sign = isRight || isDown ? 1 : -1;
    const vertical = isUp || isDown;
    const slideOffsetA = vertical ? `translateY(${p * 100 * sign}%)` : `translateX(${p * 100 * sign}%)`;
    const slideOffsetB = vertical
      ? `translateY(${(p - 1) * 100 * sign}%)`
      : `translateX(${(p - 1) * 100 * sign}%)`;
    const flashOpacity = parseBoolean(params.flashBar, true) ? Math.sin(p * Math.PI) * 0.85 : 0;
    const wipeLabel = parseString(params.wipeLabel, '');

    if (mode === 'stage') {
      // On stage, render a crisp sweeping directional wipe bar across the cut boundary
      const barPos = (p * 140 - 20) * (isRight || isDown ? -1 : 1) + (isRight || isDown ? 100 : 0);
      return (
        <div style={{position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', opacity}}>
          <div
            style={{
              position: 'absolute',
              ...(vertical
                ? {left: 0, right: 0, height: '42%', top: `${barPos}%`}
                : {top: 0, bottom: 0, width: '42%', left: `${barPos}%`}),
              background: gradient,
              opacity: Math.sin(p * Math.PI) * 0.92,
              filter: backdropBlur > 0 ? `blur(${Math.sin(p * Math.PI) * backdropBlur * 0.8}px)` : undefined,
              boxShadow: `0 0 ${40 * unitScale}px ${accentColor}`,
            }}
          />
          {wipeLabel && Math.sin(p * Math.PI) > 0.35 && (
            <div style={{position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: Math.sin(p * Math.PI)}}>
              <span style={{...textStyle, letterSpacing: '0.2em'}}>{wipeLabel}</span>
            </div>
          )}
        </div>
      );
    }

    return (
      <div style={{position: 'absolute', inset: 0, overflow: 'hidden', fontSize: `${Math.max(10, 22 * unitScale)}px`}}>
        <div style={{position: 'absolute', inset: 0, transform: slideOffsetA, filter: `blur(${Math.sin(p * Math.PI) * 3}px)`}}>
          <SampleSceneArtwork variant="clipA" />
        </div>
        <div style={{position: 'absolute', inset: 0, transform: slideOffsetB, filter: `blur(${Math.sin(p * Math.PI) * 3}px)`}}>
          <SampleSceneArtwork variant="clipB" />
        </div>
        {flashOpacity > 0.02 && (
          <div
            style={{
              position: 'absolute',
              ...(vertical ? {left: 0, right: 0, height: '16%', top: `${42}%`} : {top: 0, bottom: 0, width: '16%', left: `${42}%`}),
              background: gradient,
              opacity: flashOpacity,
              mixBlendMode: 'screen',
            }}
          />
        )}
      </div>
    );
  }

  if (effectiveId === 'trans-zoom-blur') {
    const p = evalState.transitionProgress;
    const peak = Math.sin(p * Math.PI);
    const zoomAmount = clamp(parseNumber(params.zoomAmount, 1.28), 1.02, 2);
    const blurPeak = Math.max(0, parseNumber(params.blurPeak, 14)) * unitScale;

    if (mode === 'stage') {
      return (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            background: `radial-gradient(circle, ${hexToRgba(accentColor, peak * 0.42)} 0%, ${hexToRgba(bgColor, peak * bgOpacity)} 100%)`,
            backdropFilter: `blur(${peak * blurPeak}px)`,
            WebkitBackdropFilter: `blur(${peak * blurPeak}px)`,
            opacity: peak * opacity,
          }}
        />
      );
    }

    return (
      <div style={{position: 'absolute', inset: 0, overflow: 'hidden', fontSize: `${Math.max(10, 22 * unitScale)}px`}}>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: `scale(${1 + p * (zoomAmount - 1)})`,
            opacity: 1 - p,
            filter: `blur(${peak * blurPeak}px)`,
          }}
        >
          <SampleSceneArtwork variant="clipA" />
        </div>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: `scale(${zoomAmount - p * (zoomAmount - 1)})`,
            opacity: p,
            filter: `blur(${peak * blurPeak}px)`,
          }}
        >
          <SampleSceneArtwork variant="clipB" />
        </div>
      </div>
    );
  }

  if (effectiveId === 'trans-iris-wipe') {
    const p = evalState.transitionProgress;
    const ox = clamp(parseNumber(params.originX, 50), 0, 100);
    const oy = clamp(parseNumber(params.originY, 50), 0, 100);
    const rimGlow = parseBoolean(params.rimGlow, true);
    const radiusPct = p * 125;

    if (mode === 'stage') {
      const ringAlpha = Math.sin(p * Math.PI);
      return (
        <div style={{position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden', opacity}}>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: `radial-gradient(circle at ${ox}% ${oy}%, transparent ${Math.max(0, radiusPct - 8)}%, ${hexToRgba(bgColor, bgOpacity * ringAlpha)} ${radiusPct}%, transparent ${radiusPct + 6}%)`,
            }}
          />
          {rimGlow && ringAlpha > 0.05 && (
            <div
              style={{
                position: 'absolute',
                left: `${ox}%`,
                top: `${oy}%`,
                width: `${radiusPct * 1.42}%`,
                aspectRatio: '1 / 1',
                transform: 'translate(-50%, -50%)',
                borderRadius: '999px',
                border: `${Math.max(2, borderWidth)}px solid ${borderColor}`,
                boxShadow: `0 0 ${24 * unitScale}px ${accentColor}`,
                opacity: ringAlpha,
              }}
            />
          )}
        </div>
      );
    }

    return (
      <div style={{position: 'absolute', inset: 0, overflow: 'hidden', fontSize: `${Math.max(10, 22 * unitScale)}px`}}>
        <div style={{position: 'absolute', inset: 0}}>
          <SampleSceneArtwork variant="clipA" />
        </div>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            clipPath: `circle(${radiusPct}% at ${ox}% ${oy}%)`,
          }}
        >
          <SampleSceneArtwork variant="clipB" />
        </div>
        {rimGlow && p > 0.03 && p < 0.97 && (
          <div
            style={{
              position: 'absolute',
              left: `${ox}%`,
              top: `${oy}%`,
              width: `${radiusPct * 1.55}%`,
              aspectRatio: '1 / 1',
              transform: 'translate(-50%, -50%)',
              borderRadius: '999px',
              border: `${Math.max(1.5, borderWidth)}px solid ${borderColor}`,
              boxShadow: `0 0 ${14 * unitScale}px ${accentColor}`,
              opacity: Math.sin(p * Math.PI),
            }}
          />
        )}
      </div>
    );
  }

  // ── BEFORE & AFTER PRESETS (6 Modular Presets) ────────────────────────────
  if (BEFORE_AFTER_PRESET_IDS.has(effectiveId)) {
    return (
      <BeforeAfterRenderer
        presetId={effectiveId}
        params={params}
        evalState={evalState}
        localFrame={localFrame}
        totalFrames={totalFrames}
        fps={fps}
        width={width}
        height={height}
        unitScale={unitScale}
        baseEdge={baseEdge}
        mode={mode}
        assets={assets}
        resolveAssetUrl={resolveAssetUrl}
        renderVideo={renderVideo}
        outerStyle={outerStyle}
        cardSurfaceStyle={cardSurfaceStyle}
        transformStyle={transformStyle}
        textStyle={textStyle}
        widthPct={widthPct}
        heightPct={heightPct}
        accentColor={accentColor}
        bgColor={bgColor}
        bgOpacity={bgOpacity}
        borderColor={borderColor}
        borderWidth={borderWidth}
        cornerRadius={cornerRadius}
        opacity={opacity}
      />
    );
  }

  // ── ANIMATED CALLOUTS ─────────────────────────────────────────────────────
  if (effectiveId === 'callout-pointer-card') {
    const badgeText = parseString(params.badgeText, '01');
    const title = parseString(params.title, 'Callout Title');
    const subtitle = parseString(params.subtitle, '');
    const targetX = clamp(parseNumber(params.targetX, 28), 5, 95);
    const targetY = clamp(parseNumber(params.targetY, 62), 5, 95);
    const badgeIconUrl = resolveMediaUrl(params.badgeIcon);
    const pulse = 1 + 0.25 * Math.sin(evalState.timelineProgress * Math.PI * 6);
    const lineDraw = clamp01(evalState.enterProgress * 1.25);

    return (
      <div style={outerStyle}>
        {/* Anchor Dot + Leader line */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: opacity * evalState.clampedPresence}}
        >
          <line
            x1={targetX}
            y1={targetY}
            x2={targetX + (50 + posX - targetX) * lineDraw}
            y2={targetY + (50 + posY - targetY) * lineDraw}
            stroke={accentColor}
            strokeWidth={0.45}
            strokeDasharray="1.5 1"
          />
          <circle cx={targetX} cy={targetY} r={1.8 * pulse} fill={hexToRgba(accentColor, 0.35)} />
          <circle cx={targetX} cy={targetY} r={1.05} fill={accentColor} />
        </svg>

        <div
          style={{
            ...cardSurfaceStyle,
            ...transformStyle,
            width: `${widthPct}%`,
            maxWidth: `${widthPct}%`,
            padding: `${20 * unitScale}px ${24 * unitScale}px`,
            display: 'flex',
            alignItems: 'center',
            gap: `${16 * unitScale}px`,
          }}
        >
          <div
            style={{
              width: `${46 * unitScale}px`,
              height: `${46 * unitScale}px`,
              borderRadius: `${12 * unitScale}px`,
              background: gradient,
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: `${18 * unitScale}px`,
              overflow: 'hidden',
            }}
          >
            {badgeIconUrl ? (
              <img src={badgeIconUrl} alt="" style={{width: '100%', height: '100%', objectFit: 'cover'}} />
            ) : (
              badgeText
            )}
          </div>
          <div style={{minWidth: 0, flex: 1}}>
            <div style={{...textStyle}}>{title}</div>
            {subtitle && (
              <div
                style={{
                  ...textStyle,
                  fontSize: `${Math.max(9, fontSize * 0.6)}px`,
                  fontWeight: '400',
                  opacity: 0.82,
                  marginTop: `${4 * unitScale}px`,
                }}
              >
                {subtitle}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (effectiveId === 'callout-highlight-ring') {
    const label = parseString(params.label, 'FOCUS');
    const title = parseString(params.title, 'Key Detail');
    const ringSize = parseNumber(params.ringSize, 108) * unitScale;
    const showPulse = parseBoolean(params.showPulse, true);
    const pulse = showPulse ? 1 + 0.14 * Math.sin(evalState.timelineProgress * Math.PI * 6) : 1;

    return (
      <div style={outerStyle}>
        <div
          style={{
            ...transformStyle,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: `${14 * unitScale}px`,
          }}
        >
          <div
            style={{
              position: 'relative',
              width: ringSize,
              height: ringSize,
              borderRadius: '999px',
              border: `${Math.max(2, borderWidth * 1.4)}px solid ${accentColor}`,
              boxShadow: `0 0 ${28 * unitScale}px ${hexToRgba(accentColor, 0.55)}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {showPulse && (
              <div
                style={{
                  position: 'absolute',
                  inset: `${-10 * unitScale}px`,
                  borderRadius: '999px',
                  border: `${Math.max(1.5, unitScale * 2)}px solid ${hexToRgba(accentColor, 0.45)}`,
                  transform: `scale(${pulse})`,
                }}
              />
            )}
            <span
              style={{
                ...textStyle,
                fontSize: `${Math.max(8, 13 * unitScale)}px`,
                letterSpacing: '0.16em',
                color: accentColor,
              }}
            >
              {label}
            </span>
          </div>
          <div
            style={{
              ...cardSurfaceStyle,
              padding: `${10 * unitScale}px ${20 * unitScale}px`,
            }}
          >
            <span style={{...textStyle}}>{title}</span>
          </div>
        </div>
      </div>
    );
  }

  // ── QUOTE ANIMATION ───────────────────────────────────────────────────────
  if (effectiveId === 'quote-editorial-card') {
    const quoteText = parseString(params.quoteText, '');
    const author = parseString(params.author, '');
    const authorRole = parseString(params.authorRole, '');
    const avatarUrl = resolveMediaUrl(params.avatarMedia);
    const showQuoteMark = parseBoolean(params.showQuoteMark, true);

    return (
      <div style={outerStyle}>
        <div
          style={{
            ...cardSurfaceStyle,
            ...transformStyle,
            width: `${widthPct}%`,
            padding: `${32 * unitScale}px ${38 * unitScale}px`,
            position: 'relative',
          }}
        >
          {showQuoteMark && (
            <div
              style={{
                fontFamily: 'Georgia, serif',
                fontSize: `${84 * unitScale}px`,
                lineHeight: 0.7,
                color: accentColor,
                opacity: 0.72,
                marginBottom: `${12 * unitScale}px`,
              }}
            >
              “
            </div>
          )}
          <div style={{...textStyle}}>{quoteText}</div>
          {(author || authorRole) && (
            <div
              style={{
                marginTop: `${22 * unitScale}px`,
                display: 'flex',
                alignItems: 'center',
                gap: `${12 * unitScale}px`,
                justifyContent:
                  textAlign === 'center' ? 'center' : textAlign === 'right' ? 'flex-end' : 'flex-start',
              }}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={author}
                  style={{
                    width: `${38 * unitScale}px`,
                    height: `${38 * unitScale}px`,
                    borderRadius: '999px',
                    objectFit: 'cover',
                    border: `2px solid ${accentColor}`,
                  }}
                />
              ) : (
                <div
                  style={{
                    width: `${28 * unitScale}px`,
                    height: `${3 * unitScale}px`,
                    background: accentColor,
                    borderRadius: '99px',
                  }}
                />
              )}
              <div>
                {author && (
                  <div style={{...textStyle, fontSize: `${Math.max(10, fontSize * 0.56)}px`, fontWeight: '700'}}>
                    {author}
                  </div>
                )}
                {authorRole && (
                  <div
                    style={{
                      ...textStyle,
                      fontSize: `${Math.max(8, fontSize * 0.42)}px`,
                      fontWeight: '400',
                      opacity: 0.7,
                    }}
                  >
                    {authorRole}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (effectiveId === 'quote-minimal-accent') {
    const quoteText = parseString(params.quoteText, '');
    const author = parseString(params.author, '');
    const barWidth = parseNumber(params.barWidth, 6) * unitScale;

    return (
      <div style={outerStyle}>
        <div
          style={{
            ...cardSurfaceStyle,
            ...transformStyle,
            width: `${widthPct}%`,
            display: 'flex',
            gap: `${22 * unitScale}px`,
            padding: `${20 * unitScale}px ${26 * unitScale}px`,
            alignItems: 'stretch',
          }}
        >
          <div
            style={{
              width: barWidth,
              borderRadius: '99px',
              background: accentColor,
              transform: `scaleY(${evalState.clampedPresence})`,
              transformOrigin: 'top center',
              flexShrink: 0,
            }}
          />
          <div style={{flex: 1}}>
            <div style={{...textStyle}}>{quoteText}</div>
            {author && (
              <div
                style={{
                  ...textStyle,
                  fontSize: `${Math.max(10, fontSize * 0.52)}px`,
                  fontWeight: '500',
                  color: accentColor,
                  marginTop: `${14 * unitScale}px`,
                }}
              >
                — {author}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── KINETIC TYPOGRAPHY ────────────────────────────────────────────────────
  if (effectiveId === 'kinetic-word-pop') {
    const headline = parseString(params.headline, 'MAKE EVERY FRAME COUNT');
    const kicker = parseString(params.kicker, '');
    const highlightLastWord = parseBoolean(params.highlightLastWord, true);
    const useGradientText = parseBoolean(params.useGradientText, false);
    const words = headline.trim().split(/\s+/).filter(Boolean);

    return (
      <div style={outerStyle}>
        <div
          style={{
            ...cardSurfaceStyle,
            transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            opacity,
            width: `${widthPct}%`,
            padding: `${20 * unitScale}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems:
              textAlign === 'left' ? 'flex-start' : textAlign === 'right' ? 'flex-end' : 'center',
            gap: `${12 * unitScale}px`,
          }}
        >
          {kicker && (
            <div
              style={{
                fontFamily,
                fontSize: `${Math.max(8, fontSize * 0.28)}px`,
                fontWeight: 700,
                letterSpacing: '0.24em',
                color: accentColor,
                opacity: evalState.clampedPresence,
                transform: `translateY(${(1 - evalState.clampedPresence) * 10 * unitScale}px)`,
              }}
            >
              {kicker}
            </div>
          )}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: `${fontSize * 0.22}px`,
              justifyContent:
                textAlign === 'left' ? 'flex-start' : textAlign === 'right' ? 'flex-end' : 'center',
            }}
          >
            {words.map((word, idx) => {
              const p = evalState.getStaggerProgress(idx, words.length);
              const isAccent = highlightLastWord && idx === words.length - 1;
              return (
                <span
                  key={`${word}-${idx}`}
                  style={{
                    ...textStyle,
                    display: 'inline-block',
                    opacity: clamp01(p),
                    transform: `translateY(${(1 - p) * travelDistance}px) scale(${0.82 + p * 0.18})`,
                    color: isAccent ? accentColor : textColor,
                    ...(useGradientText
                      ? {
                          backgroundImage: gradient,
                          WebkitBackgroundClip: 'text',
                          backgroundClip: 'text',
                          color: 'transparent',
                        }
                      : {}),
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

  if (effectiveId === 'kinetic-slide-mask') {
    const lines = [
      parseString(params.lineOne, ''),
      parseString(params.lineTwo, ''),
      parseString(params.lineThree, ''),
    ].filter((line) => line.trim().length > 0);
    const showUnderline = parseBoolean(params.showAccentUnderline, true);

    return (
      <div style={outerStyle}>
        <div
          style={{
            ...cardSurfaceStyle,
            transform: `translate(${posX}%, ${posY}%) scale(${userScale}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            opacity,
            width: `${widthPct}%`,
            padding: `${18 * unitScale}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems:
              textAlign === 'center' ? 'center' : textAlign === 'right' ? 'flex-end' : 'flex-start',
          }}
        >
          {lines.map((line, idx) => {
            const p = evalState.getStaggerProgress(idx, lines.length);
            return (
              <div key={`${line}-${idx}`} style={{overflow: 'hidden', paddingBottom: `${4 * unitScale}px`}}>
                <div
                  style={{
                    ...textStyle,
                    transform: `translateY(${(1 - p) * 110}%)`,
                    opacity: clamp01(p * 1.15),
                    color: idx === lines.length - 1 ? accentColor : textColor,
                  }}
                >
                  {line}
                </div>
              </div>
            );
          })}
          {showUnderline && (
            <div
              style={{
                marginTop: `${10 * unitScale}px`,
                height: `${5 * unitScale}px`,
                width: `${clamp01(evalState.enterProgress) * 42}%`,
                background: gradient,
                borderRadius: '99px',
                opacity: evalState.clampedPresence,
              }}
            />
          )}
        </div>
      </div>
    );
  }

  // ── CHAPTER TITLES ────────────────────────────────────────────────────────
  if (effectiveId === 'chapter-lower-band') {
    const chapterIndex = parseString(params.chapterIndex, 'CHAPTER 01');
    const title = parseString(params.title, 'Chapter Title');
    const subtitle = parseString(params.subtitle, '');
    const showRule = parseBoolean(params.showRule, true);

    return (
      <div style={outerStyle}>
        <div
          style={{
            ...cardSurfaceStyle,
            ...transformStyle,
            width: `${widthPct}%`,
            padding: `${22 * unitScale}px ${28 * unitScale}px`,
            display: 'flex',
            flexDirection: 'column',
            gap: `${8 * unitScale}px`,
          }}
        >
          <div style={{display: 'flex', alignItems: 'center', gap: `${12 * unitScale}px`}}>
            <span
              style={{
                padding: `${4 * unitScale}px ${10 * unitScale}px`,
                borderRadius: `${6 * unitScale}px`,
                background: gradient,
                color: '#ffffff',
                fontFamily,
                fontSize: `${Math.max(8, fontSize * 0.34)}px`,
                fontWeight: 700,
                letterSpacing: '0.16em',
              }}
            >
              {chapterIndex}
            </span>
            {showRule && (
              <div
                style={{
                  flex: 1,
                  height: `${2 * unitScale}px`,
                  background: `linear-gradient(90deg, ${accentColor} 0%, transparent 100%)`,
                  transform: `scaleX(${evalState.clampedPresence})`,
                  transformOrigin: 'left center',
                }}
              />
            )}
          </div>
          <div style={{...textStyle}}>{title}</div>
          {subtitle && (
            <div
              style={{
                ...textStyle,
                fontSize: `${Math.max(9, fontSize * 0.48)}px`,
                fontWeight: '400',
                opacity: 0.78,
              }}
            >
              {subtitle}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Default: chapter-fullscreen-card
  const chapterIndex = parseString(params.chapterIndex, 'PART 01');
  const title = parseString(params.title, 'THE FOUNDATION');
  const subtitle = parseString(params.subtitle, '');
  const bgMediaUrl = resolveMediaUrl(params.bgMedia);

  return (
    <div style={{position: 'absolute', inset: 0, overflow: 'hidden', opacity: opacity * evalState.clampedPresence}}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: bgMediaUrl ? undefined : gradient,
        }}
      >
        {bgMediaUrl && (
          <img
            src={bgMediaUrl}
            alt=""
            style={{width: '100%', height: '100%', objectFit: 'cover'}}
          />
        )}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: bgMediaUrl ? hexToRgba(bgColor, 0.55) : 'radial-gradient(circle at 50% 45%, rgba(255,255,255,0.08), rgba(15,10,28,0.45))',
          }}
        />
      </div>

      <div style={outerStyle}>
        <div
          style={{
            ...transformStyle,
            width: '86%',
            display: 'flex',
            flexDirection: 'column',
            alignItems:
              textAlign === 'left' ? 'flex-start' : textAlign === 'right' ? 'flex-end' : 'center',
            gap: `${16 * unitScale}px`,
          }}
        >
          <div
            style={{
              fontFamily,
              fontSize: `${Math.max(9, fontSize * 0.28)}px`,
              fontWeight: 700,
              letterSpacing: '0.32em',
              color: accentColor,
            }}
          >
            {chapterIndex}
          </div>
          <div style={{...textStyle}}>{title}</div>
          <div
            style={{
              height: `${3 * unitScale}px`,
              width: `${140 * unitScale * evalState.clampedPresence}px`,
              background: accentColor,
              borderRadius: '99px',
            }}
          />
          {subtitle && (
            <div
              style={{
                ...textStyle,
                fontSize: `${Math.max(10, fontSize * 0.36)}px`,
                fontWeight: '400',
                opacity: 0.85,
                maxWidth: '72%',
              }}
            >
              {subtitle}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
