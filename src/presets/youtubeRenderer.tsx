import React from 'react';
import type {MediaAsset} from '../types/media';
import {
  clamp,
  clamp01,
  easeOvershoot,
  easeSpring,
  evaluateStyleMotion,
  parseBoolean,
  parseNumber,
  parseString,
  seededNoise1D,
} from './easing';
import type {PresetAnimationEvaluation, PresetParams} from './types';
import {
  AvatarCircle,
  BellIcon,
  BoltIcon,
  buildHandDrawnPath,
  CheckmarkIcon,
  CommentIcon,
  CreatorHeart,
  formatAnimatedCount,
  GamepadIcon,
  getPlatformDefaultColor,
  PlatformIcon,
  resolvePresetAssetSrc,
  SeededParticles,
  ShareIcon,
  StarIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  ThumbnailBox,
  VerifiedBadge,
  YTCursor,
  YTPlayIcon,
} from './ytPrimitives';
import {resolveYouTubeStyleTokens} from './ytStyles';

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
    case 'bottom-center':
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
    case 'top-center':
      return {justifyContent: 'center', alignItems: 'flex-start'};
    case 'center':
    default:
      return {justifyContent: 'center', alignItems: 'center'};
  }
}

export interface YouTubeRendererProps {
  presetId: string;
  params: PresetParams;
  evalState: PresetAnimationEvaluation;
  localFrame: number;
  totalFrames: number;
  fps: number;
  width: number;
  height: number;
  unitScale: number;
  assets?: ReadonlyArray<MediaAsset>;
  resolveAssetUrl?: (asset: MediaAsset) => string;
  opacity: number;
}

function clickPulseStrength(progress: number, clickT: number, width = 0.08): number {
  const dist = Math.abs(progress - clickT);
  if (dist > width) return 0;
  return 1 - dist / width;
}

export const YouTubeRenderer: React.FC<YouTubeRendererProps> = ({
  presetId,
  params,
  evalState,
  localFrame,
  totalFrames,
  fps,
  width,
  height,
  unitScale,
  assets,
  resolveAssetUrl,
  opacity,
}) => {
  const baseEdge = Math.max(120, Math.min(width, height));
  const styleResolution = resolveYouTubeStyleTokens(params.designStyle, params);
  const st = styleResolution.tokens;

  const accentColor = st.accentColor ?? parseString(params.accentColor, '#ff0033');
  const bgColor = st.bgColor ?? parseString(params.bgColor, '#121216');
  const bgOpacity = st.bgOpacity ?? clamp01(parseNumber(params.bgOpacity, 0.92));
  const textColor = st.textColor ?? parseString(params.textColor, '#ffffff');
  const borderColor = st.borderColor ?? parseString(params.borderColor, '#3f3f46');
  const borderWidth = Math.max(0, st.borderWidth ?? parseNumber(params.borderWidth, 1)) * unitScale;
  const cornerRadius = Math.max(0, st.cornerRadius ?? parseNumber(params.cornerRadius, 16)) * unitScale;
  const shadowStrength = clamp01(st.shadowStrength ?? parseNumber(params.shadowStrength, 0.55));
  const backdropBlur = Math.max(0, st.backdropBlur ?? parseNumber(params.backdropBlur, 0)) * unitScale;

  const fontFamily = st.fontFamily ?? parseString(params.fontFamily, 'Inter, system-ui, sans-serif');
  const fontWeight = st.fontWeight ?? parseString(params.fontWeight, '700');
  const fontSize = Math.max(11, parseNumber(params.fontSize, 20) * unitScale);
  const lineHeight = clamp(parseNumber(params.lineHeight, 1.2), 0.85, 2.1);
  const letterSpacing = parseNumber(params.letterSpacing, 0) * unitScale;
  const textTransform = parseString(params.textTransform, 'none') as React.CSSProperties['textTransform'];

  const posX = parseNumber(params.posX, 0);
  const posY = parseNumber(params.posY, 0);
  const userScale = clamp(parseNumber(params.scale, 1), 0.25, 3);
  const scaleX = clamp(parseNumber(params.scaleX, 1), 0.4, 2.2);
  const scaleY = clamp(parseNumber(params.scaleY, 1), 0.4, 2.2);
  const rotation = parseNumber(params.rotation, 0);
  const anchorPoint = parseString(params.anchorPoint, 'center');
  const alignment = parseString(params.alignment, 'bottom-center');
  const safeMarginPct = clamp(parseNumber(params.safeAreaMarginPct, 5), 1, 18);

  const entryStyle = parseString(params.entryStyle, 'spring');
  const exitStyle = parseString(params.exitStyle, 'fade');
  const direction = parseString(params.direction, 'up');
  const travelDistancePx = parseNumber(params.travelDistance, 44) * unitScale;

  const motion = evaluateStyleMotion(evalState, {
    entryStyle,
    exitStyle,
    direction,
    travelDistancePx,
    blurStrengthPx: 12 * unitScale,
  });

  const p = clamp01(evalState.timelineProgress);
  const elapsedSec = clamp(localFrame / Math.max(1, fps), 0, totalFrames / Math.max(1, fps));
  const blendMode = parseString(params.blendMode, 'normal') as React.CSSProperties['mixBlendMode'];
  const wrapperAlign = getAlignmentFlex(alignment);

  const baseShadow =
    shadowStrength > 0
      ? `0 ${14 * unitScale}px ${38 * unitScale}px rgba(0, 0, 0, ${0.55 * shadowStrength})`
      : 'none';

  const cardSurface: React.CSSProperties = {
    background: hexToRgba(bgColor, bgOpacity),
    border: borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : 'none',
    borderRadius: cornerRadius,
    boxShadow: baseShadow,
    backdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
    WebkitBackdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
    fontFamily,
    color: textColor,
  };

  const renderAnimatedWrapper = (node: React.ReactNode, fullStage = false) => {
    const paddingPx = fullStage ? 0 : Math.round((baseEdge * safeMarginPct) / 100);
    return (
      <div
        data-preset-id={presetId}
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          justifyContent: fullStage ? 'center' : wrapperAlign.justifyContent,
          alignItems: fullStage ? 'center' : wrapperAlign.alignItems,
          padding: paddingPx,
          pointerEvents: 'none',
          overflow: 'hidden',
          mixBlendMode: blendMode,
        }}
      >
        <div
          style={{
            position: fullStage ? 'absolute' : 'relative',
            inset: fullStage ? 0 : undefined,
            maxWidth: fullStage ? '100%' : '94%',
            transform: `translate(${posX}%, ${posY}%) translate(${motion.translateX}px, ${motion.translateY}px) scale(${userScale * motion.scale * scaleX}, ${userScale * motion.scale * scaleY}) rotate(${rotation}deg)`,
            transformOrigin: anchorPoint,
            opacity: clamp01(opacity * motion.opacity),
            filter: motion.blurPx > 0.2 ? `blur(${motion.blurPx}px)` : undefined,
            clipPath: motion.clipPath,
          }}
        >
          {node}
        </div>
      </div>
    );
  };

  // ── 01. CLASSIC SUBSCRIBE BUTTON ──────────────────────────────────────────
  if (presetId === 'yt-classic-subscribe') {
    const subText = parseString(params.subscribeText, 'Subscribe');
    const subbedText = parseString(params.subscribedText, 'Subscribed');
    const showYT = parseBoolean(params.showYouTubeIcon, true);
    const showBell = parseBoolean(params.showBell, true);
    const subscribedColor = parseString(params.subscribedColor, '#272727');
    const minBtnWidth = Math.max(120, parseNumber(params.buttonWidth, 210)) * unitScale;
    const btnHeight = Math.max(36, parseNumber(params.buttonHeight, 54)) * unitScale;
    const cursorStyle = parseString(params.cursorStyle, 'pointer');
    const clickT = clamp(parseNumber(params.clickTiming, 0.42), 0.15, 0.8);
    const bellT = clamp(parseNumber(params.bellTiming, 0.62), clickT + 0.05, 0.9);
    const showRipple = parseBoolean(params.showRipple, true);

    const isSubbed = p >= clickT;
    const clickDip = clickPulseStrength(p, clickT, 0.06);
    const postClickBounce =
      p >= clickT ? 1 + Math.sin(clamp01((p - clickT) / 0.12) * Math.PI) * 0.08 : 1;
    const bellActive = showBell && p >= bellT;
    const bellSwingT = bellActive ? clamp01((p - bellT) / 0.24) : 0;
    const bellSwingDeg =
      bellActive && bellSwingT < 1
        ? Math.sin(bellSwingT * Math.PI * 5) * Math.exp(-bellSwingT * 2.5) * 20
        : 0;

    const cursorTravel = clamp01((p - 0.14) / Math.max(0.1, clickT - 0.14));
    const cursorFade = p < 0.12 ? 0 : p > bellT + 0.18 ? clamp01(1 - (p - (bellT + 0.18)) / 0.12) : clamp01((p - 0.12) / 0.1);
    const curTargetX = minBtnWidth * (0.64 - (1 - cursorTravel) * 0.35);
    const curTargetY = btnHeight * (0.62 + (1 - cursorTravel) * 0.55);
    const rippleP = p >= clickT ? clamp01((p - clickT) / 0.2) : 0;

    return renderAnimatedWrapper(
      <div style={{position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 10 * unitScale}}>
        <div
          style={{
            minWidth: minBtnWidth,
            height: btnHeight,
            padding: `0 ${24 * unitScale}px`,
            borderRadius: cornerRadius,
            background: isSubbed ? subscribedColor : accentColor,
            color: textColor,
            border: borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : 'none',
            boxShadow: baseShadow,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10 * unitScale,
            fontFamily,
            fontWeight,
            fontSize,
            letterSpacing,
            textTransform,
            transform: `scale(${(1 - clickDip * 0.08) * postClickBounce})`,
            whiteSpace: 'nowrap',
            position: 'relative',
          }}
        >
          {showYT && !isSubbed ? <YTPlayIcon size={fontSize * 1.15} color="#ffffff" playColor={accentColor} /> : null}
          {isSubbed ? <CheckmarkIcon size={fontSize * 1.05} color={textColor} progress={clamp01((p - clickT) / 0.12)} /> : null}
          <span>{isSubbed ? subbedText : subText}</span>

          {showBell && isSubbed ? (
            <div style={{marginLeft: 4 * unitScale, display: 'inline-flex', alignItems: 'center'}}>
              <BellIcon
                size={fontSize * 1.2}
                color={bellActive ? '#facc15' : textColor}
                filled={bellActive}
                ringingProgress={bellSwingT}
                swingAngleDeg={bellSwingDeg}
                showRingLines={bellActive}
              />
            </div>
          ) : null}
        </div>

        <YTCursor
          styleType={cursorStyle}
          xPx={curTargetX}
          yPx={curTargetY}
          clickStrength={clickDip}
          opacity={cursorFade}
          size={28 * unitScale}
          showRipple={showRipple}
          rippleProgress={rippleP}
          rippleColor={accentColor}
        />
      </div>,
    );
  }

  // ── 02. MINIMAL SUBSCRIBE PILL ────────────────────────────────────────────
  if (presetId === 'yt-minimal-subscribe-pill') {
    const subText = parseString(params.subscribeText, 'Subscribe');
    const subbedText = parseString(params.subscribedText, 'Subscribed');
    const pillStyle = parseString(params.pillStyle, 'solid');
    const subscribedColor = parseString(params.subscribedColor, '#10b981');
    const showCheck = parseBoolean(params.showCheckmark, true);
    const cursorStyle = parseString(params.cursorStyle, 'hand');
    const clickT = clamp(parseNumber(params.clickTiming, 0.45), 0.15, 0.8);

    const isSubbed = p >= clickT;
    const expandP = easeSpring(clamp01(evalState.enterProgress), clamp(parseNumber(params.springIntensity, 0.55), 0.1, 1));
    const clickDip = clickPulseStrength(p, clickT, 0.06);
    const checkP = isSubbed ? clamp01((p - clickT) / 0.14) : 0;

    const fillBg =
      pillStyle === 'transparent'
        ? isSubbed
          ? hexToRgba(subscribedColor, 0.2)
          : 'rgba(15,15,20,0.28)'
        : pillStyle === 'outlined'
          ? isSubbed
            ? subscribedColor
            : 'transparent'
          : isSubbed
            ? subscribedColor
            : accentColor;
    const fgColor =
      pillStyle === 'outlined' && !isSubbed
        ? textColor === '#0f0f0f'
          ? '#ffffff'
          : textColor
        : isSubbed
          ? '#ffffff'
          : textColor;

    const curMove = clamp01((p - 0.14) / Math.max(0.1, clickT - 0.14));
    const curFade = p < 0.12 ? 0 : p > clickT + 0.22 ? clamp01(1 - (p - (clickT + 0.22)) / 0.12) : 1;

    return renderAnimatedWrapper(
      <div style={{position: 'relative', display: 'inline-flex'}}>
        <div
          style={{
            padding: `${12 * unitScale}px ${28 * expandP * unitScale}px`,
            borderRadius: cornerRadius,
            background: fillBg,
            color: fgColor,
            border:
              pillStyle === 'outlined' || borderWidth > 0
                ? `${Math.max(1.5 * unitScale, borderWidth)}px solid ${isSubbed ? subscribedColor : borderColor}`
                : 'none',
            boxShadow: pillStyle === 'transparent' ? 'none' : baseShadow,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8 * unitScale,
            fontFamily,
            fontWeight,
            fontSize,
            letterSpacing,
            transform: `scale(${1 - clickDip * 0.08})`,
            whiteSpace: 'nowrap',
          }}
        >
          {showCheck && isSubbed ? (
            <CheckmarkIcon size={fontSize * 1.1} color={fgColor} progress={checkP} />
          ) : null}
          <span>{isSubbed ? subbedText : subText}</span>
        </div>

        <YTCursor
          styleType={cursorStyle}
          xPx={(95 + (1 - curMove) * 45) * unitScale}
          yPx={(26 + (1 - curMove) * 28) * unitScale}
          clickStrength={clickDip}
          opacity={curFade}
          size={26 * unitScale}
          showRipple
          rippleProgress={isSubbed ? clamp01((p - clickT) / 0.22) : 0}
          rippleColor={subscribedColor}
        />
      </div>,
    );
  }

  // ── 03. CREATOR CHANNEL SUBSCRIBE CARD ────────────────────────────────────
  if (presetId === 'yt-creator-subscribe-card') {
    const avatarSrc = resolvePresetAssetSrc(params.avatarMedia, assets, resolveAssetUrl);
    const channelName = parseString(params.channelName, 'Creator Studio');
    const handleText = parseString(params.handleText, '@creatorstudio');
    const subCount = parseString(params.subscriberCount, '420K subscribers');
    const showSubCount = parseBoolean(params.showSubscriberCount, true);
    const verified = parseBoolean(params.verifiedBadge, true);
    const subText = parseString(params.subscribeText, 'Subscribe');
    const subbedText = parseString(params.subscribedText, 'Subscribed');
    const showBell = parseBoolean(params.showBell, true);
    const layoutDirection = parseString(params.layoutDirection, 'ltr') as 'ltr' | 'rtl';
    const cardMinWidth = Math.max(260, parseNumber(params.cardWidth, 440)) * unitScale;
    const subscribedColor = parseString(params.subscribedColor, '#272727');
    const cursorStyle = parseString(params.cursorStyle, 'pointer');
    const clickT = clamp(parseNumber(params.clickTiming, 0.48), 0.15, 0.8);

    const isSubbed = p >= clickT;
    const clickDip = clickPulseStrength(p, clickT, 0.06);
    const bellT = isSubbed ? clamp01((p - clickT - 0.08) / 0.25) : 0;
    const bellSwingDeg = bellT > 0 && bellT < 1 ? Math.sin(bellT * Math.PI * 4) * Math.exp(-bellT * 2.2) * 18 : 0;
    const avatarSize = 54 * unitScale;

    return renderAnimatedWrapper(
      <div
        dir={layoutDirection}
        style={{
          ...cardSurface,
          position: 'relative',
          minWidth: Math.min(width * 0.88, cardMinWidth),
          maxWidth: width * 0.9,
          padding: `${14 * unitScale}px ${18 * unitScale}px`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14 * unitScale,
        }}
      >
        <div style={{display: 'flex', alignItems: 'center', gap: 12 * unitScale, minWidth: 0, flex: 1}}>
          <AvatarCircle
            size={avatarSize}
            src={avatarSrc}
            label={channelName}
            accentColor={accentColor}
            borderColor={borderColor}
            borderWidth={Math.max(1.5, 2 * unitScale)}
          />
          <div style={{minWidth: 0, flex: 1}}>
            <div style={{display: 'flex', alignItems: 'center', gap: 5 * unitScale}}>
              <span
                style={{
                  fontWeight,
                  fontSize: fontSize * 0.98,
                  lineHeight: 1.2,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {channelName}
              </span>
              {verified ? <VerifiedBadge size={fontSize * 0.85} color="#a1a1aa" /> : null}
            </div>
            <div
              style={{
                fontSize: fontSize * 0.68,
                opacity: 0.78,
                marginTop: 2 * unitScale,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {handleText}
              {showSubCount && subCount ? ` · ${subCount}` : ''}
            </div>
          </div>
        </div>

        <div style={{position: 'relative', display: 'flex', alignItems: 'center', gap: 8 * unitScale, flexShrink: 0}}>
          <div
            style={{
              padding: `${9 * unitScale}px ${18 * unitScale}px`,
              borderRadius: Math.min(999, cornerRadius + 10 * unitScale),
              background: isSubbed ? subscribedColor : accentColor,
              color: '#ffffff',
              fontSize: fontSize * 0.8,
              fontWeight: '700',
              whiteSpace: 'nowrap',
              transform: `scale(${1 - clickDip * 0.08})`,
            }}
          >
            {isSubbed ? subbedText : subText}
          </div>
          {showBell && isSubbed ? (
            <BellIcon
              size={22 * unitScale}
              color="#facc15"
              filled
              ringingProgress={bellT}
              swingAngleDeg={bellSwingDeg}
            />
          ) : null}
          <YTCursor
            styleType={cursorStyle}
            xPx={42 * unitScale}
            yPx={24 * unitScale}
            clickStrength={clickDip}
            opacity={p > 0.16 && p < clickT + 0.25 ? 1 : 0}
            size={24 * unitScale}
          />
        </div>
      </div>,
    );
  }

  // ── 04. LIKE BUTTON POP ───────────────────────────────────────────────────
  if (presetId === 'yt-like-pop') {
    const labelText = parseString(params.labelText, 'Like');
    const showCounter = parseBoolean(params.showCounter, true);
    const startCount = Math.round(parseNumber(params.startCount, 1249));
    const endCount = Math.round(parseNumber(params.endCount, 1250));
    const bgShape = parseString(params.bgShape, 'pill');
    const activeColor = parseString(params.activeColor, '#3ea6ff');
    const showParticles = parseBoolean(params.showParticles, true);
    const particleCount = Math.round(parseNumber(params.particleCount, 14));
    const bounceScale = clamp(parseNumber(params.bounceScale, 0.35), 0.05, 0.9);
    const cursorStyle = parseString(params.cursorStyle, 'pointer');
    const clickT = clamp(parseNumber(params.clickTiming, 0.4), 0.15, 0.78);

    const active = p >= clickT;
    const clickDip = clickPulseStrength(p, clickT, 0.07);
    const popP = active ? clamp01((p - clickT) / 0.22) : 0;
    const popScale = active ? 1 + Math.sin(popP * Math.PI) * bounceScale : 1;
    const iconTilt = active ? -Math.sin(popP * Math.PI) * 18 : 0;
    const displayCount = Math.round(startCount + (endCount - startCount) * clamp01((p - clickT) / 0.18));

    const radius =
      bgShape === 'circle' || bgShape === 'pill'
        ? 999
        : bgShape === 'rounded'
          ? Math.max(8 * unitScale, cornerRadius)
          : 0;

    return renderAnimatedWrapper(
      <div style={{position: 'relative', display: 'inline-flex', alignItems: 'center'}}>
        <div
          style={{
            ...(bgShape === 'none'
              ? {background: 'transparent', border: 'none', boxShadow: 'none', color: textColor, fontFamily}
              : {...cardSurface, borderRadius: radius}),
            padding:
              bgShape === 'circle'
                ? `${16 * unitScale}px`
                : `${11 * unitScale}px ${22 * unitScale}px`,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10 * unitScale,
            fontSize,
            fontWeight,
            borderColor: active && bgShape !== 'none' ? activeColor : borderColor,
            transform: `scale(${1 - clickDip * 0.09})`,
          }}
        >
          <div style={{position: 'relative', transform: `scale(${popScale}) rotate(${iconTilt}deg)`}}>
            <ThumbsUpIcon size={fontSize * 1.35} color={active ? activeColor : textColor} filled={active} />
            {showParticles && active ? (
              <SeededParticles
                progress={clamp01((p - clickT) / 0.4)}
                count={particleCount}
                seed={42}
                mode="burst"
                colors={[activeColor, '#ffffff', '#facc15']}
                spreadPx={48 * unitScale}
                gravityPx={18 * unitScale}
                baseSize={5.5 * unitScale}
              />
            ) : null}
          </div>
          {bgShape !== 'circle' && labelText ? <span>{labelText}</span> : null}
          {bgShape !== 'circle' && showCounter ? (
            <span
              style={{
                fontVariantNumeric: 'tabular-nums',
                color: active ? activeColor : textColor,
                fontWeight: '800',
              }}
            >
              {formatAnimatedCount(displayCount, 'comma')}
            </span>
          ) : null}
        </div>
        <YTCursor
          styleType={cursorStyle}
          xPx={30 * unitScale}
          yPx={30 * unitScale}
          clickStrength={clickDip}
          opacity={p > 0.14 && p < clickT + 0.28 ? 1 : 0}
          size={24 * unitScale}
          showRipple
          rippleProgress={active ? clamp01((p - clickT) / 0.24) : 0}
          rippleColor={activeColor}
        />
      </div>,
    );
  }

  // ── 05. NOTIFICATION BELL RING ────────────────────────────────────────────
  if (presetId === 'yt-bell-ring') {
    const bellLabel = parseString(params.bellLabel, 'All Notifications');
    const showLabel = parseBoolean(params.showLabel, true);
    const inactiveColor = parseString(params.inactiveColor, '#a1a1aa');
    const activeColor = parseString(params.activeColor, '#facc15');
    const ringCount = clamp(parseNumber(params.ringCount, 3), 1, 8);
    const swingAngle = clamp(parseNumber(params.swingAngle, 22), 4, 42);
    const damping = clamp(parseNumber(params.ringDamping, 2.0), 0.3, 5);
    const showRingLines = parseBoolean(params.showRingLines, true);
    const showRipple = parseBoolean(params.showRipple, true);
    const showParticles = parseBoolean(params.showParticles, true);
    const cursorStyle = parseString(params.cursorStyle, 'pointer');
    const clickT = clamp(parseNumber(params.clickTiming, 0.34), 0.12, 0.72);

    const active = p >= clickT;
    const ringPhase = active ? clamp01((p - clickT) / 0.45) : 0;
    const swingDeg =
      active && ringPhase < 1
        ? Math.sin(ringPhase * ringCount * Math.PI * 2) * Math.exp(-damping * ringPhase) * swingAngle
        : 0;
    const clickDip = clickPulseStrength(p, clickT, 0.06);

    return renderAnimatedWrapper(
      <div style={{position: 'relative', display: 'inline-flex', alignItems: 'center'}}>
        <div
          style={{
            ...cardSurface,
            padding: `${11 * unitScale}px ${20 * unitScale}px`,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10 * unitScale,
            fontSize,
            fontWeight,
            borderColor: active ? activeColor : borderColor,
            transform: `scale(${1 - clickDip * 0.08})`,
          }}
        >
          <div style={{position: 'relative', display: 'inline-flex'}}>
            <BellIcon
              size={fontSize * 1.45}
              color={active ? activeColor : inactiveColor}
              filled={active}
              ringingProgress={ringPhase}
              swingAngleDeg={swingDeg}
              showRingLines={active && showRingLines}
            />
            {showParticles && active ? (
              <SeededParticles
                progress={clamp01((p - clickT) / 0.38)}
                count={10}
                seed={77}
                mode="burst"
                colors={[activeColor, '#ffffff']}
                spreadPx={42 * unitScale}
                gravityPx={10 * unitScale}
                baseSize={4.5 * unitScale}
              />
            ) : null}
          </div>
          {showLabel && bellLabel ? (
            <span style={{color: active ? activeColor : textColor, whiteSpace: 'nowrap'}}>{bellLabel}</span>
          ) : null}
        </div>
        <YTCursor
          styleType={cursorStyle}
          xPx={26 * unitScale}
          yPx={28 * unitScale}
          clickStrength={clickDip}
          opacity={p > 0.12 && p < clickT + 0.25 ? 1 : 0}
          size={24 * unitScale}
          showRipple={showRipple}
          rippleProgress={active ? clamp01((p - clickT) / 0.26) : 0}
          rippleColor={activeColor}
        />
      </div>,
    );
  }

  // ── 06. FULL ENGAGEMENT BAR ───────────────────────────────────────────────
  if (presetId === 'yt-engagement-bar') {
    const showLike = parseBoolean(params.showLike, true);
    const showDislike = parseBoolean(params.showDislike, false);
    const showSubscribe = parseBoolean(params.showSubscribe, true);
    const showBell = parseBoolean(params.showBell, true);
    const showComment = parseBoolean(params.showComment, true);
    const showShare = parseBoolean(params.showShare, true);
    const likeCountText = parseString(params.likeCountText, '24K');
    const subText = parseString(params.subscribeText, 'Subscribe');
    const subbedText = parseString(params.subscribedText, 'Subscribed');
    const commentText = parseString(params.commentCountText, 'Comment');
    const order = parseString(params.actionOrder, 'classic');
    const itemSpacing = clamp(parseNumber(params.itemSpacing, 10), 2, 32) * unitScale;
    const activeAccent = parseString(params.activeAccentColor, '#3ea6ff');
    const cursorStyle = parseString(params.cursorStyle, 'pointer');
    const actionDelay = clamp(parseNumber(params.actionDelay, 0.55), 0.15, 1.5);

    const actions: Array<{id: string}> = [];
    if (order === 'subscribe-first') {
      if (showSubscribe) actions.push({id: 'subscribe'});
      if (showBell) actions.push({id: 'bell'});
      if (showLike) actions.push({id: 'like'});
      if (showDislike) actions.push({id: 'dislike'});
      if (showComment) actions.push({id: 'comment'});
      if (showShare) actions.push({id: 'share'});
    } else {
      if (showLike) actions.push({id: 'like'});
      if (showDislike) actions.push({id: 'dislike'});
      if (showSubscribe) actions.push({id: 'subscribe'});
      if (showBell) actions.push({id: 'bell'});
      if (showComment) actions.push({id: 'comment'});
      if (showShare) actions.push({id: 'share'});
    }

    const totalSec = Math.max(0.5, totalFrames / Math.max(1, fps));
    const triggerSec = (idx: number) => 0.9 + idx * actionDelay;
    const isActionActive = (id: string) => {
      const idx = actions.findIndex((a) => a.id === id);
      if (idx === -1) return false;
      return elapsedSec >= triggerSec(idx);
    };

    const likeActive = isActionActive('like');
    const dislikeActive = isActionActive('dislike');
    const subActive = isActionActive('subscribe');
    const bellActive = isActionActive('bell');
    const commentActive = isActionActive('comment');
    const shareActive = isActionActive('share');

    // Cursor position glides smoothly across active item index
    const activeSeqProgress = actions.length > 0 ? clamp((elapsedSec - 0.85) / Math.max(0.2, actionDelay * Math.max(1, actions.length - 1)), 0, 1) : 0;
    const curBtnOpacity = actions.length > 0 && elapsedSec > 0.55 && elapsedSec < Math.min(totalSec - 0.4, 0.9 + actions.length * actionDelay + 0.4) ? 1 : 0;

    return renderAnimatedWrapper(
      <div
        style={{
          ...cardSurface,
          position: 'relative',
          padding: `${10 * unitScale}px ${14 * unitScale}px`,
          display: 'inline-flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: itemSpacing,
          fontSize: fontSize * 0.95,
          fontWeight,
        }}
      >
        {actions.map((act, idx) => {
          const itemStagger = evalState.getStaggerProgress(idx, Math.max(1, actions.length));
          const btnBase: React.CSSProperties = {
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6 * unitScale,
            padding: `${7 * unitScale}px ${14 * unitScale}px`,
            borderRadius: 999,
            whiteSpace: 'nowrap',
            transform: `scale(${0.86 + 0.14 * itemStagger})`,
            opacity: clamp01(itemStagger),
          };
          if (act.id === 'like') {
            return (
              <div
                key="like"
                style={{
                  ...btnBase,
                  background: likeActive ? hexToRgba(activeAccent, 0.22) : 'rgba(255,255,255,0.08)',
                  color: likeActive ? activeAccent : textColor,
                }}
              >
                <ThumbsUpIcon size={fontSize * 1.1} color={likeActive ? activeAccent : textColor} filled={likeActive} />
                <span>{likeCountText}</span>
              </div>
            );
          }
          if (act.id === 'dislike') {
            return (
              <div
                key="dislike"
                style={{
                  ...btnBase,
                  background: dislikeActive ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.08)',
                }}
              >
                <ThumbsDownIcon size={fontSize * 1.1} color={textColor} filled={dislikeActive} />
              </div>
            );
          }
          if (act.id === 'subscribe') {
            return (
              <div
                key="subscribe"
                style={{
                  ...btnBase,
                  background: subActive ? '#272727' : accentColor,
                  color: '#ffffff',
                }}
              >
                {subActive ? <CheckmarkIcon size={fontSize} color="#ffffff" progress={1} /> : null}
                <span>{subActive ? subbedText : subText}</span>
              </div>
            );
          }
          if (act.id === 'bell') {
            const bellAge = clamp01((elapsedSec - triggerSec(idx)) / 0.65);
            const swing = bellActive && bellAge < 1 ? Math.sin(bellAge * Math.PI * 4) * Math.exp(-bellAge * 2) * 18 : 0;
            return (
              <div
                key="bell"
                style={{
                  ...btnBase,
                  padding: `${7 * unitScale}px ${10 * unitScale}px`,
                  background: bellActive ? 'rgba(250,204,21,0.18)' : 'rgba(255,255,255,0.08)',
                }}
              >
                <BellIcon
                  size={fontSize * 1.15}
                  color={bellActive ? '#facc15' : textColor}
                  filled={bellActive}
                  ringingProgress={bellAge}
                  swingAngleDeg={swing}
                  showRingLines={bellActive}
                />
              </div>
            );
          }
          if (act.id === 'comment') {
            return (
              <div
                key="comment"
                style={{
                  ...btnBase,
                  background: commentActive ? hexToRgba(activeAccent, 0.22) : 'rgba(255,255,255,0.08)',
                  color: commentActive ? activeAccent : textColor,
                }}
              >
                <CommentIcon size={fontSize * 1.05} color={commentActive ? activeAccent : textColor} filled={commentActive} />
                <span>{commentText}</span>
              </div>
            );
          }
          return (
            <div
              key="share"
              style={{
                ...btnBase,
                background: shareActive ? hexToRgba(activeAccent, 0.22) : 'rgba(255,255,255,0.08)',
                color: shareActive ? activeAccent : textColor,
              }}
            >
              <ShareIcon size={fontSize * 1.05} color={shareActive ? activeAccent : textColor} />
              <span>Share</span>
            </div>
          );
        })}

        <YTCursor
          styleType={cursorStyle}
          xPx={(40 + activeSeqProgress * Math.max(80, actions.length * 74)) * unitScale}
          yPx={34 * unitScale}
          clickStrength={actions.some((_, idx) => Math.abs(elapsedSec - triggerSec(idx)) < 0.1) ? 0.8 : 0}
          opacity={curBtnOpacity}
          size={22 * unitScale}
        />
      </div>,
    );
  }

  // ── 07. COMMENT CALL TO ACTION ────────────────────────────────────────────
  if (presetId === 'yt-comment-cta') {
    const promptText = parseString(params.promptText, 'What do you think? Drop a comment below!');
    const secondaryText = parseString(params.secondaryText, 'I read and reply to every comment');
    const showSecondary = parseBoolean(params.showSecondaryText, true);
    const showIcon = parseBoolean(params.showCommentIcon, true);
    const bubbleTail = parseString(params.bubbleTail, 'bottom-left');
    const typingDots = parseBoolean(params.typingDots, true);
    const typewriter = parseBoolean(params.typewriterReveal, true);
    const typingSpeed = clamp(parseNumber(params.typingSpeed, 1.2), 0.3, 3);

    const graphemes = Array.from(promptText);
    const typeProgress = typewriter
      ? clamp01(((p - 0.12) / Math.max(0.18, 0.45 / typingSpeed)))
      : 1;
    const visiblePrompt = typewriter
      ? graphemes.slice(0, Math.max(1, Math.round(graphemes.length * typeProgress))).join('')
      : promptText;

    return renderAnimatedWrapper(
      <div
        style={{
          ...cardSurface,
          position: 'relative',
          maxWidth: Math.min(width * 0.86, 520 * unitScale),
          padding: `${16 * unitScale}px ${22 * unitScale}px`,
          display: 'flex',
          alignItems: 'flex-start',
          gap: 12 * unitScale,
        }}
      >
        {showIcon ? (
          <div
            style={{
              width: 36 * unitScale,
              height: 36 * unitScale,
              borderRadius: '9999px',
              background: hexToRgba(accentColor, 0.2),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <CommentIcon size={20 * unitScale} color={accentColor} />
          </div>
        ) : null}

        <div style={{minWidth: 0, flex: 1}}>
          <div style={{fontSize, fontWeight, lineHeight}}>
            {visiblePrompt}
            {typewriter && typeProgress < 0.99 ? (
              <span style={{opacity: Math.sin(elapsedSec * 12) > 0 ? 1 : 0, color: accentColor}}>|</span>
            ) : null}
          </div>

          <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 * unitScale, marginTop: 6 * unitScale}}>
            {showSecondary && secondaryText ? (
              <div style={{fontSize: fontSize * 0.72, opacity: 0.75}}>{secondaryText}</div>
            ) : null}

            {typingDots ? (
              <div style={{display: 'inline-flex', alignItems: 'center', gap: 4 * unitScale, marginLeft: 'auto'}}>
                {[0, 1, 2].map((dot) => {
                  const wave = Math.sin(elapsedSec * 6 - dot * 0.9) * 0.5 + 0.5;
                  return (
                    <span
                      key={dot}
                      style={{
                        width: 6 * unitScale,
                        height: 6 * unitScale,
                        borderRadius: '9999px',
                        background: accentColor,
                        opacity: 0.35 + wave * 0.65,
                        transform: `translateY(${-wave * 3 * unitScale}px)`,
                      }}
                    />
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>

        {bubbleTail !== 'none' ? (
          <div
            style={{
              position: 'absolute',
              width: 14 * unitScale,
              height: 14 * unitScale,
              background: hexToRgba(bgColor, bgOpacity),
              borderRight: borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : 'none',
              borderBottom: borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : 'none',
              transform: 'rotate(45deg)',
              ...(bubbleTail === 'bottom-left'
                ? {bottom: -7 * unitScale, left: 26 * unitScale}
                : bubbleTail === 'bottom-right'
                  ? {bottom: -7 * unitScale, right: 26 * unitScale}
                  : bubbleTail === 'left'
                    ? {left: -7 * unitScale, top: '42%', transform: 'rotate(135deg)'}
                    : {right: -7 * unitScale, top: '42%', transform: 'rotate(-45deg)'}),
            }}
          />
        ) : null}
      </div>,
    );
  }

  // ── 08. FEATURED COMMENT CARD ─────────────────────────────────────────────
  if (presetId === 'yt-featured-comment') {
    const avatarSrc = resolvePresetAssetSrc(params.avatarMedia, assets, resolveAssetUrl);
    const username = parseString(params.username, '@alex_creates');
    const commentText = parseString(
      params.commentText,
      'That transition breakdown at 02:14 completely leveled up my editing workflow. Best tutorial this year!',
    );
    const timestampText = parseString(params.timestampText, '2 hours ago');
    const likeCountText = parseString(params.likeCountText, '1.4K');
    const showPinned = parseBoolean(params.showPinnedBadge, true);
    const pinnedLabel = parseString(params.pinnedLabel, 'Pinned by Creator');
    const showVerified = parseBoolean(params.showVerifiedBadge, true);
    const showHeart = parseBoolean(params.showCreatorHeart, true);
    const showShimmer = parseBoolean(params.showHighlightShimmer, true);
    const maxCardWidth = Math.max(260, parseNumber(params.cardWidth, 520)) * unitScale;

    const heartPop = showHeart ? easeOvershoot(clamp01((p - 0.36) / 0.18), 2.0) : 0;
    const shimmerX = showShimmer ? -40 + p * 180 : -200;

    return renderAnimatedWrapper(
      <div
        style={{
          ...cardSurface,
          position: 'relative',
          overflow: 'hidden',
          width: Math.min(width * 0.9, maxCardWidth),
          padding: `${16 * unitScale}px ${20 * unitScale}px`,
        }}
      >
        {showShimmer ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(115deg, transparent 35%, rgba(255,255,255,0.12) 50%, transparent 65%)',
              transform: `translateX(${shimmerX}%)`,
              pointerEvents: 'none',
            }}
          />
        ) : null}

        {showPinned ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6 * unitScale,
              fontSize: fontSize * 0.72,
              opacity: 0.78,
              marginBottom: 8 * unitScale,
            }}
          >
            <span>📌</span>
            <span>{pinnedLabel}</span>
          </div>
        ) : null}

        <div style={{display: 'flex', alignItems: 'flex-start', gap: 12 * unitScale}}>
          <AvatarCircle
            size={42 * unitScale}
            src={avatarSrc}
            label={username.replace('@', '')}
            accentColor={accentColor}
            borderColor={borderColor}
            borderWidth={1.5 * unitScale}
          />
          <div style={{minWidth: 0, flex: 1}}>
            <div style={{display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 * unitScale}}>
              <span style={{fontWeight: '700', fontSize: fontSize * 0.88}}>{username}</span>
              {showVerified ? <VerifiedBadge size={fontSize * 0.82} color="#a1a1aa" /> : null}
              <span style={{fontSize: fontSize * 0.72, opacity: 0.6}}>{timestampText}</span>
            </div>

            <div
              style={{
                fontSize,
                fontWeight: '400',
                lineHeight: 1.4,
                marginTop: 5 * unitScale,
                wordBreak: 'break-word',
                overflowWrap: 'anywhere',
              }}
            >
              {commentText}
            </div>

            <div style={{display: 'flex', alignItems: 'center', gap: 14 * unitScale, marginTop: 10 * unitScale}}>
              <div style={{display: 'inline-flex', alignItems: 'center', gap: 5 * unitScale, fontSize: fontSize * 0.76, opacity: 0.85}}>
                <ThumbsUpIcon size={fontSize * 0.95} color={textColor} filled={p > 0.28} />
                <span>{likeCountText}</span>
              </div>

              {showHeart ? (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4 * unitScale,
                    transform: `scale(${0.4 + heartPop * 0.6})`,
                    opacity: clamp01(heartPop * 1.4),
                  }}
                >
                  <CreatorHeart size={fontSize * 1.0} color={accentColor} />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>,
    );
  }

  // ── 09. SHARE ANIMATION ───────────────────────────────────────────────────
  if (presetId === 'yt-share-animation') {
    const shareLabel = parseString(params.shareLabel, 'Share');
    const showLabel = parseBoolean(params.showLabel, true);
    const pattern = parseString(params.layoutPattern, 'horizontal');
    const spread = clamp(parseNumber(params.expansionDistance, 72), 36, 180) * unitScale;
    const iconSize = clamp(parseNumber(params.iconSize, 38), 24, 60) * unitScale;
    const spinDeg = parseNumber(params.iconRotation, 24);
    const showRipple = parseBoolean(params.showRipple, true);

    const platforms: Array<{key: string; color: string}> = [];
    if (parseBoolean(params.showCopyLink, true)) platforms.push({key: 'youtube', color: '#ff0033'});
    if (parseBoolean(params.showInstagram, true)) platforms.push({key: 'instagram', color: '#e1306c'});
    if (parseBoolean(params.showX, true)) platforms.push({key: 'x', color: '#18181b'});
    if (parseBoolean(params.showDiscord, true)) platforms.push({key: 'discord', color: '#5865f2'});

    const expandP = easeOvershoot(clamp01((p - 0.18) / 0.25), 1.4);

    return renderAnimatedWrapper(
      <div style={{position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: pattern === 'radial' ? spread * 0.9 : 16 * unitScale}}>
        {showRipple ? (
          <div
            style={{
              position: 'absolute',
              width: 54 * unitScale,
              height: 54 * unitScale,
              borderRadius: '9999px',
              border: `2px solid ${accentColor}`,
              transform: `scale(${0.6 + clamp01((p - 0.15) / 0.35) * 2.2})`,
              opacity: p > 0.15 ? clamp01(1 - (p - 0.15) / 0.35) : 0,
            }}
          />
        ) : null}

        <div
          style={{
            ...cardSurface,
            padding: `${10 * unitScale}px ${18 * unitScale}px`,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8 * unitScale,
            fontSize,
            fontWeight,
            zIndex: 2,
          }}
        >
          <ShareIcon size={fontSize * 1.15} color={accentColor} />
          {showLabel ? <span>{shareLabel}</span> : null}

          {pattern !== 'radial' ? (
            <div
              style={{
                display: 'inline-flex',
                flexDirection: pattern === 'vertical' ? 'column' : 'row',
                alignItems: 'center',
                gap: 8 * unitScale,
                marginLeft: pattern === 'horizontal' ? 6 * unitScale : 0,
              }}
            >
              {platforms.map((pl, idx) => {
                const stP = evalState.getStaggerProgress(idx, Math.max(1, platforms.length));
                const d = (1 - stP) * spread * 0.45;
                return (
                  <div
                    key={pl.key}
                    style={{
                      width: iconSize,
                      height: iconSize,
                      borderRadius: '9999px',
                      background: pl.color,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: clamp01(stP * 1.4),
                      transform: `translate(${pattern === 'horizontal' ? -d : 0}px, ${pattern === 'vertical' ? -d : 0}px) scale(${0.4 + 0.6 * stP}) rotate(${(1 - stP) * spinDeg}deg)`,
                    }}
                  >
                    <PlatformIcon platform={pl.key} size={iconSize * 0.56} color="#ffffff" />
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        {pattern === 'radial'
          ? platforms.map((pl, idx) => {
              const angle = (-Math.PI * 0.85) + (idx / Math.max(1, platforms.length - 1)) * (Math.PI * 0.7);
              const rx = Math.cos(angle) * spread * expandP;
              const ry = Math.sin(angle) * spread * expandP;
              return (
                <div
                  key={pl.key}
                  style={{
                    position: 'absolute',
                    width: iconSize,
                    height: iconSize,
                    borderRadius: '9999px',
                    background: pl.color,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: baseShadow,
                    opacity: clamp01(expandP * 1.3),
                    transform: `translate(${rx}px, ${ry}px) scale(${0.5 + 0.5 * expandP}) rotate(${(1 - expandP) * spinDeg}deg)`,
                    zIndex: 3,
                  }}
                >
                  <PlatformIcon platform={pl.key} size={iconSize * 0.56} color="#ffffff" />
                </div>
              );
            })
          : null}
      </div>,
    );
  }

  // ── 10. SOCIAL MEDIA LOWER THIRD ──────────────────────────────────────────
  if (presetId === 'yt-social-lower-third') {
    const platform = parseString(params.platform, 'instagram');
    const customIconSrc = resolvePresetAssetSrc(params.customPlatformIcon, assets, resolveAssetUrl);
    const handleText = parseString(params.handleText, '@studio.creator');
    const ctaText = parseString(params.ctaText, 'Follow on Instagram');
    const useBrand = parseBoolean(params.usePlatformColor, true);
    const bgShape = parseString(params.bgShape, 'pill');
    const showStrip = parseBoolean(params.showAccentLine, true);
    const iconSize = clamp(parseNumber(params.iconSize, 28), 18, 56) * unitScale;

    const effectiveBrand = useBrand ? getPlatformDefaultColor(platform) : accentColor;
    const radius = bgShape === 'pill' ? 999 : bgShape === 'banner' ? 4 * unitScale : Math.min(20 * unitScale, cornerRadius);

    return renderAnimatedWrapper(
      <div
        style={{
          ...cardSurface,
          borderRadius: radius,
          maxWidth: width * 0.85,
          padding: `${10 * unitScale}px ${18 * unitScale}px`,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 12 * unitScale,
          borderLeft: showStrip ? `${5 * unitScale}px solid ${effectiveBrand}` : cardSurface.border,
        }}
      >
        <div
          style={{
            width: iconSize * 1.55,
            height: iconSize * 1.55,
            borderRadius: bgShape === 'pill' ? '9999px' : 10 * unitScale,
            background: effectiveBrand,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <PlatformIcon platform={platform} size={iconSize} color="#ffffff" customIconSrc={customIconSrc} />
        </div>
        <div style={{minWidth: 0}}>
          <div
            style={{
              fontSize,
              fontWeight,
              lineHeight: 1.15,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {handleText}
          </div>
          {ctaText ? (
            <div style={{fontSize: fontSize * 0.68, opacity: 0.78, marginTop: 2 * unitScale, whiteSpace: 'nowrap'}}>
              {ctaText}
            </div>
          ) : null}
        </div>
      </div>,
    );
  }

  // ── 11. GLASSMORPHISM ENGAGEMENT CARD ─────────────────────────────────────
  if (presetId === 'yt-glass-engagement') {
    const titleText = parseString(params.titleText, 'Enjoying this video?');
    const subtitleText = parseString(params.subtitleText, 'Tap Like & Subscribe to support');
    const subText = parseString(params.subscribeText, 'Subscribe');
    const subbedText = parseString(params.subscribedText, 'Subscribed');
    const likeCountText = parseString(params.likeCountText, '18.2K');
    const borderHighlight = parseString(params.borderHighlightColor, '#ffffff');
    const borderOpacity = clamp01(parseNumber(params.borderOpacity, 0.35));
    const shimmerEnabled = parseBoolean(params.shimmerEnabled, true);
    const shimmerSpeed = clamp(parseNumber(params.shimmerSpeed, 1), 0.3, 3);
    const floatingAmp = clamp(parseNumber(params.floatingAmplitude, 5), 0, 18) * unitScale;
    const cursorStyle = parseString(params.cursorStyle, 'hand');
    const clickT = clamp(parseNumber(params.clickTiming, 0.46), 0.15, 0.8);

    const floatY = Math.sin(elapsedSec * 2.2) * floatingAmp;
    const isSubbed = p >= clickT;
    const clickDip = clickPulseStrength(p, clickT, 0.06);
    const shimmerX = ((elapsedSec * shimmerSpeed * 55) % 240) - 70;

    return renderAnimatedWrapper(
      <div
        style={{
          position: 'relative',
          overflow: 'hidden',
          borderRadius: cornerRadius,
          padding: `${16 * unitScale}px ${22 * unitScale}px`,
          // Dual-layer background: backdrop blur + explicit multi-stop translucent gradient fallback
          background: `linear-gradient(135deg, ${hexToRgba('#ffffff', 0.18)} 0%, ${hexToRgba(bgColor, bgOpacity)} 45%, ${hexToRgba(accentColor, 0.22)} 100%)`,
          backdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : 'blur(14px)',
          WebkitBackdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : 'blur(14px)',
          border: `${Math.max(1.2, borderWidth)}px solid ${hexToRgba(borderHighlight, borderOpacity)}`,
          boxShadow: `0 ${18 * unitScale}px ${44 * unitScale}px rgba(0,0,0,0.45), inset 0 1px 0 ${hexToRgba('#ffffff', 0.38)}`,
          color: textColor,
          fontFamily,
          transform: `translateY(${floatY}px)`,
          display: 'flex',
          alignItems: 'center',
          gap: 18 * unitScale,
          maxWidth: width * 0.9,
        }}
      >
        {shimmerEnabled ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(120deg, transparent 30%, rgba(255,255,255,0.22) 50%, transparent 70%)',
              transform: `translateX(${shimmerX}%)`,
              pointerEvents: 'none',
            }}
          />
        ) : null}

        <div style={{minWidth: 0}}>
          <div style={{fontSize, fontWeight, lineHeight: 1.2}}>{titleText}</div>
          <div style={{fontSize: fontSize * 0.72, opacity: 0.82, marginTop: 2 * unitScale}}>{subtitleText}</div>
        </div>

        <div style={{display: 'flex', alignItems: 'center', gap: 8 * unitScale, flexShrink: 0, position: 'relative'}}>
          <div
            style={{
              padding: `${7 * unitScale}px ${12 * unitScale}px`,
              borderRadius: 999,
              background: 'rgba(255,255,255,0.16)',
              border: '1px solid rgba(255,255,255,0.28)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6 * unitScale,
              fontSize: fontSize * 0.78,
              fontWeight: '700',
            }}
          >
            <ThumbsUpIcon size={fontSize * 0.95} color={p > clickT - 0.1 ? accentColor : textColor} filled={p > clickT - 0.1} />
            <span>{likeCountText}</span>
          </div>

          <div
            style={{
              padding: `${8 * unitScale}px ${16 * unitScale}px`,
              borderRadius: 999,
              background: isSubbed ? 'rgba(255,255,255,0.2)' : accentColor,
              color: '#ffffff',
              fontSize: fontSize * 0.8,
              fontWeight: '700',
              transform: `scale(${1 - clickDip * 0.08})`,
            }}
          >
            {isSubbed ? subbedText : subText}
          </div>

          <BellIcon size={20 * unitScale} color={isSubbed ? '#facc15' : textColor} filled={isSubbed} />
          <YTCursor
            styleType={cursorStyle}
            xPx={115 * unitScale}
            yPx={24 * unitScale}
            clickStrength={clickDip}
            opacity={p > 0.16 && p < clickT + 0.25 ? 1 : 0}
            size={24 * unitScale}
          />
        </div>
      </div>,
    );
  }

  // ── 12. RETRO PIXEL SUBSCRIBE ─────────────────────────────────────────────
  if (presetId === 'yt-retro-pixel-subscribe') {
    const subText = parseString(params.subscribeText, 'SUBSCRIBE');
    const subbedText = parseString(params.subscribedText, 'SUBSCRIBED!');
    const subscribedColor = parseString(params.subscribedColor, '#22c55e');
    const stepCount = Math.max(6, Math.round(parseNumber(params.stepCount, 16)));
    const pxBorder = Math.max(2, parseNumber(params.pixelBorderWidth, 4)) * unitScale;
    const showPixelCursor = parseBoolean(params.showPixelCursor, true);
    const showScanlines = parseBoolean(params.showScanlines, true);
    const showParticles = parseBoolean(params.showPixelParticles, true);
    const glitchOffset = parseNumber(params.glitchOffset, 4) * unitScale;
    const clickT = clamp(parseNumber(params.clickTiming, 0.44), 0.15, 0.8);

    const steppedP = Math.floor(p * stepCount) / stepCount;
    const isSubbed = steppedP >= clickT;
    const clickDip = Math.abs(steppedP - clickT) < 0.08 ? 1 : 0;
    const glitchBurst = Math.abs(steppedP - clickT) < 0.09 ? (seededNoise1D(Math.floor(p * 30)) - 0.5) * 2 * glitchOffset : 0;

    return renderAnimatedWrapper(
      <div
        style={{
          position: 'relative',
          display: 'inline-flex',
          imageRendering: 'pixelated',
          transform: `translateX(${glitchBurst}px)`,
        }}
      >
        <div
          style={{
            position: 'relative',
            padding: `${12 * unitScale}px ${24 * unitScale}px`,
            background: isSubbed ? subscribedColor : accentColor,
            color: textColor,
            fontFamily: '"JetBrains Mono", ui-monospace, monospace',
            fontWeight: '800',
            fontSize,
            letterSpacing: 1.5 * unitScale,
            border: `${pxBorder}px solid ${borderColor}`,
            boxShadow: `${pxBorder * 1.4}px ${pxBorder * 1.4}px 0px #000000`,
            borderRadius: 0,
            transform: `translate(${clickDip * pxBorder * 0.6}px, ${clickDip * pxBorder * 0.6}px)`,
            overflow: 'hidden',
          }}
        >
          {showScanlines ? (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'repeating-linear-gradient(0deg, rgba(0,0,0,0.16) 0px, rgba(0,0,0,0.16) 2px, transparent 2px, transparent 4px)',
                pointerEvents: 'none',
              }}
            />
          ) : null}
          <span style={{position: 'relative', zIndex: 1}}>{isSubbed ? subbedText : subText}</span>
        </div>

        {showParticles && isSubbed ? (
          <SeededParticles
            progress={clamp01((p - clickT) / 0.35)}
            count={16}
            seed={91}
            mode="pixel"
            colors={['#ffffff', '#facc15', subscribedColor]}
            spreadPx={62 * unitScale}
            gravityPx={22 * unitScale}
            baseSize={6 * unitScale}
          />
        ) : null}

        {showPixelCursor ? (
          <YTCursor
            styleType="pixel"
            xPx={110 * unitScale}
            yPx={32 * unitScale}
            clickStrength={clickDip}
            opacity={p > 0.14 && p < clickT + 0.25 ? 1 : 0}
            size={26 * unitScale}
          />
        ) : null}
      </div>,
    );
  }

  // ── 13. NEON GAMING CTA ───────────────────────────────────────────────────
  if (presetId === 'yt-neon-gaming-cta') {
    const ctaText = parseString(params.ctaText, 'SMASH SUBSCRIBE');
    const subText = parseString(params.subText, 'LIVE STREAMS EVERY FRIDAY');
    const ctaIcon = parseString(params.ctaIcon, 'gamepad');
    const primaryNeon = parseString(params.primaryNeonColor, '#00f5d4');
    const secondaryNeon = parseString(params.secondaryNeonColor, '#ff2a85');
    const glowRadius = clamp(parseNumber(params.glowRadius, 20), 2, 48) * unitScale;
    const pulseFreq = clamp(parseNumber(params.pulseFrequency, 2), 0.2, 6);
    const showStreak = parseBoolean(params.showLightStreak, true);
    const glitchEnabled = parseBoolean(params.glitchEnabled, true);
    const showParticles = parseBoolean(params.showParticles, true);

    const pulse = 0.72 + 0.28 * Math.sin(elapsedSec * pulseFreq * Math.PI);
    const glitchSeed = seededNoise1D(Math.floor(elapsedSec * 18));
    const glitchX = glitchEnabled && glitchSeed > 0.88 ? (glitchSeed - 0.9) * 28 * unitScale : 0;
    const streakX = ((elapsedSec * 70) % 240) - 60;

    return renderAnimatedWrapper(
      // Extra wrapper padding ensures neon glow shadows never clip
      <div style={{position: 'relative', padding: glowRadius * 1.4}}>
        <div
          style={{
            position: 'relative',
            overflow: 'hidden',
            padding: `${14 * unitScale}px ${26 * unitScale}px`,
            borderRadius: cornerRadius,
            background: hexToRgba(bgColor, bgOpacity),
            border: `${Math.max(2, borderWidth)}px solid ${primaryNeon}`,
            boxShadow: `0 0 ${glowRadius * pulse}px ${hexToRgba(primaryNeon, 0.7)}, 0 0 ${glowRadius * 1.8 * pulse}px ${hexToRgba(secondaryNeon, 0.45)}`,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 14 * unitScale,
            transform: `translateX(${glitchX}px)`,
          }}
        >
          {showStreak ? (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: `linear-gradient(115deg, transparent 35%, ${hexToRgba(primaryNeon, 0.28)} 50%, transparent 65%)`,
                transform: `translateX(${streakX}%)`,
                pointerEvents: 'none',
              }}
            />
          ) : null}

          <div
            style={{
              width: 40 * unitScale,
              height: 40 * unitScale,
              borderRadius: 10 * unitScale,
              background: hexToRgba(secondaryNeon, 0.22),
              border: `1.5px solid ${secondaryNeon}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {ctaIcon === 'bolt' ? (
              <BoltIcon size={24 * unitScale} color={primaryNeon} />
            ) : ctaIcon === 'youtube' ? (
              <YTPlayIcon size={24 * unitScale} color={secondaryNeon} playColor="#ffffff" />
            ) : ctaIcon === 'bell' ? (
              <BellIcon size={24 * unitScale} color={primaryNeon} filled />
            ) : ctaIcon === 'star' ? (
              <StarIcon size={24 * unitScale} color={primaryNeon} />
            ) : (
              <GamepadIcon size={24 * unitScale} color={primaryNeon} />
            )}
          </div>

          <div>
            <div
              style={{
                fontFamily,
                fontWeight,
                fontSize,
                color: textColor,
                textShadow: `0 0 ${glowRadius * 0.55}px ${primaryNeon}`,
                letterSpacing: 1 * unitScale,
              }}
            >
              {ctaText}
            </div>
            {subText ? (
              <div style={{fontSize: fontSize * 0.56, fontWeight: '700', color: secondaryNeon, letterSpacing: 1.5 * unitScale}}>
                {subText}
              </div>
            ) : null}
          </div>
        </div>

        {showParticles ? (
          <SeededParticles
            progress={((p * 1.4) % 1)}
            count={14}
            seed={108}
            mode="burst"
            colors={[primaryNeon, secondaryNeon, '#ffffff']}
            spreadPx={70 * unitScale}
            gravityPx={-10 * unitScale}
            baseSize={4.5 * unitScale}
          />
        ) : null}
      </div>,
    );
  }

  // ── 14. HAND-DRAWN DOODLE CTA ─────────────────────────────────────────────
  if (presetId === 'yt-hand-drawn-cta') {
    const ctaType = parseString(params.ctaType, 'subscribe');
    const ctaText = parseString(params.ctaText, 'Subscribe!');
    const doodleShape = parseString(params.doodleShape, 'circle') as 'circle' | 'underline' | 'arrow';
    const strokeColor = parseString(params.strokeColor, '#ef4444');
    const strokeWidth = clamp(parseNumber(params.strokeWidth, 4.5), 1.5, 14) * unitScale;
    const roughness = clamp(parseNumber(params.roughness, 1.0), 0, 2.5);
    const showFillFade = parseBoolean(params.showFillFade, true);
    const drawSpeed = clamp(parseNumber(params.drawSpeed, 1.1), 0.3, 3);
    const loopJitter = parseBoolean(params.loopJitter, true);

    const hasBadgeIcon = ctaType !== 'custom';
    const boxW = Math.max(220, ctaText.length * fontSize * 0.72 + (hasBadgeIcon ? 105 : 70)) * unitScale;
    const boxH = 74 * unitScale;
    const boilSeed = loopJitter ? 5 + (Math.floor(elapsedSec * 6) % 3) : 5;
    const pathData = buildHandDrawnPath(doodleShape, boxW, boxH, roughness, boilSeed);
    const drawP = clamp01((p - 0.08) / Math.max(0.15, 0.45 / drawSpeed));
    const iconColor = strokeColor;

    return renderAnimatedWrapper(
      <div
        style={{
          position: 'relative',
          width: boxW,
          height: boxH,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8 * unitScale,
          borderRadius: 16 * unitScale,
          background: showFillFade ? hexToRgba(bgColor, bgOpacity * clamp01(drawP * 1.4)) : 'transparent',
          padding: `0 ${24 * unitScale}px`,
        }}
      >
        <svg
          width={boxW}
          height={boxH}
          viewBox={`0 0 ${boxW} ${boxH}`}
          fill="none"
          style={{position: 'absolute', inset: 0, overflow: 'visible'}}
          aria-hidden="true"
        >
          <path
            d={pathData.d}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={pathData.length}
            strokeDashoffset={pathData.length * (1 - drawP)}
          />
        </svg>
        {hasBadgeIcon ? (
          <span
            style={{
              position: 'relative',
              zIndex: 1,
              display: 'inline-flex',
              alignItems: 'center',
              opacity: clamp01(evalState.enterProgress * 1.4),
            }}
          >
            {ctaType === 'like' ? (
              <ThumbsUpIcon size={fontSize * 0.9} color={iconColor} filled />
            ) : ctaType === 'comment' ? (
              <CommentIcon size={fontSize * 0.9} color={iconColor} />
            ) : ctaType === 'share' ? (
              <ShareIcon size={fontSize * 0.9} color={iconColor} />
            ) : (
              <YTPlayIcon size={fontSize * 1.05} color={iconColor} playColor="#ffffff" />
            )}
          </span>
        ) : null}
        <span
          style={{
            position: 'relative',
            zIndex: 1,
            fontFamily,
            fontWeight,
            fontSize,
            color: showFillFade ? textColor : '#ffffff',
            opacity: clamp01(evalState.enterProgress * 1.4),
          }}
        >
          {ctaText}
        </span>
      </div>,
    );
  }

  // ── 15. SUBSCRIBER MILESTONE CELEBRATION ──────────────────────────────────
  if (presetId === 'yt-milestone-celebration') {
    const startNumber = Math.max(0, parseNumber(params.startNumber, 94000));
    const targetNumber = Math.max(startNumber + 1, parseNumber(params.targetNumber, 100000));
    const numberFormat = parseString(params.numberFormat, 'comma');
    const milestoneLabel = parseString(params.milestoneLabel, 'SUBSCRIBERS');
    const secondaryMessage = parseString(params.secondaryMessage, 'Thank you for 100K!');
    const showTrophy = parseBoolean(params.showTrophyBadge, true);
    const showConfetti = parseBoolean(params.showConfetti, true);
    const confettiCount = Math.round(parseNumber(params.confettiCount, 36));
    const confettiSpread = parseNumber(params.confettiSpread, 210) * unitScale;
    const confettiGravity = parseNumber(params.confettiGravity, 90) * unitScale;
    const counterDurSec = clamp(parseNumber(params.counterDuration, 1.8), 0.2, 6);

    const countT = clamp01(elapsedSec / counterDurSec);
    const easedCountT = 1 - Math.pow(1 - countT, 3);
    const currentNumber = Math.round(startNumber + (targetNumber - startNumber) * easedCountT);
    const confettiProgress = clamp01((elapsedSec - Math.min(0.4, counterDurSec * 0.4)) / Math.max(0.8, totalFrames / Math.max(1, fps) - 0.5));

    return renderAnimatedWrapper(
      <div style={{position: 'relative', display: 'inline-flex', justifyContent: 'center', alignItems: 'center'}}>
        {showConfetti ? (
          <SeededParticles
            progress={confettiProgress}
            count={confettiCount}
            seed={2025}
            mode="confetti"
            colors={[accentColor, '#ff0033', '#38bdf8', '#a855f7', '#22c55e', '#ffffff']}
            spreadPx={confettiSpread}
            gravityPx={confettiGravity}
            baseSize={7.5 * unitScale}
          />
        ) : null}

        <div
          style={{
            ...cardSurface,
            position: 'relative',
            zIndex: 2,
            padding: `${20 * unitScale}px ${34 * unitScale}px`,
            textAlign: 'center',
            minWidth: 260 * unitScale,
          }}
        >
          {showTrophy ? (
            <div style={{display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 6 * unitScale}}>
              <StarIcon size={28 * unitScale} color={accentColor} />
            </div>
          ) : null}
          <div
            style={{
              fontFamily,
              fontWeight: '900',
              fontSize: fontSize * 1.15,
              color: accentColor,
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1.05,
            }}
          >
            {formatAnimatedCount(currentNumber, numberFormat)}
          </div>
          <div style={{fontSize: fontSize * 0.45, fontWeight: '800', letterSpacing: 3 * unitScale, marginTop: 4 * unitScale}}>
            {milestoneLabel}
          </div>
          {secondaryMessage ? (
            <div style={{fontSize: fontSize * 0.42, opacity: 0.85, marginTop: 6 * unitScale}}>{secondaryMessage}</div>
          ) : null}
        </div>
      </div>,
    );
  }

  // ── 16. WATCH NEXT RECOMMENDATION ─────────────────────────────────────────
  if (presetId === 'yt-watch-next') {
    const thumbSrc = resolvePresetAssetSrc(params.thumbnailMedia, assets, resolveAssetUrl);
    const eyebrowText = parseString(params.eyebrowText, 'WATCH NEXT');
    const videoTitle = parseString(params.videoTitle, '5 Editing Secrets That Double Watch Time');
    const metaText = parseString(params.channelOrMetaText, 'Recommended for you · 128K views');
    const durationBadge = parseString(params.durationBadge, '12:48');
    const showPlayBadge = parseBoolean(params.showPlayBadge, true);
    const cardLayout = parseString(params.cardLayout, 'horizontal');
    const maxZoom = clamp(parseNumber(params.thumbnailZoom, 1.08), 1, 1.3);
    const currentZoom = 1 + (maxZoom - 1) * p;

    const isVertical = cardLayout === 'vertical';
    const thumbW = (isVertical ? 230 : 168) * unitScale;
    const thumbH = thumbW * (9 / 16);

    return renderAnimatedWrapper(
      <div
        style={{
          ...cardSurface,
          padding: `${10 * unitScale}px`,
          display: 'flex',
          flexDirection: isVertical ? 'column' : 'row',
          alignItems: isVertical ? 'stretch' : 'center',
          gap: 12 * unitScale,
          maxWidth: (isVertical ? 254 : 450) * unitScale,
        }}
      >
        <ThumbnailBox
          width={thumbW}
          height={thumbH}
          src={thumbSrc}
          accentColor={accentColor}
          durationBadge={durationBadge}
          showPlayBadge={showPlayBadge}
          cornerRadius={Math.max(8 * unitScale, cornerRadius * 0.65)}
          zoomScale={currentZoom}
        />

        <div style={{minWidth: 0, flex: 1, paddingRight: 4 * unitScale}}>
          <div style={{fontSize: fontSize * 0.66, fontWeight: '800', color: accentColor, letterSpacing: 1.2 * unitScale}}>
            {eyebrowText}
          </div>
          <div
            style={{
              fontSize,
              fontWeight,
              lineHeight: 1.25,
              marginTop: 4 * unitScale,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {videoTitle}
          </div>
          {metaText ? (
            <div style={{fontSize: fontSize * 0.7, opacity: 0.72, marginTop: 4 * unitScale}}>{metaText}</div>
          ) : null}
        </div>
      </div>,
    );
  }

  // ── 17. ANIMATED YOUTUBE END SCREEN ───────────────────────────────────────
  if (presetId === 'yt-end-screen') {
    const layout = parseString(params.endScreenLayout, 'two-videos');
    const heading = parseString(params.headingText, 'Thanks for Watching!');
    const subheading = parseString(params.subheadingText, 'Keep exploring with these hand-picked videos');
    const channelName = parseString(params.channelName, 'Creator Studio');
    const subText = parseString(params.subscribeText, 'Subscribe');
    const socialHandle = parseString(params.socialHandle, '@creatorstudio');
    const v1Title = parseString(params.video1Title, 'Previous Episode: Lighting Setup');
    const v2Title = parseString(params.video2Title, 'Recommended: Full Gear Tour');

    const avatarSrc = resolvePresetAssetSrc(params.avatarMedia, assets, resolveAssetUrl);
    const v1Src = resolvePresetAssetSrc(params.video1Media, assets, resolveAssetUrl);
    const v2Src = resolvePresetAssetSrc(params.video2Media, assets, resolveAssetUrl);
    const bgImgSrc = resolvePresetAssetSrc(params.backgroundMedia, assets, resolveAssetUrl);

    const v1X = clamp(parseNumber(params.video1X, 28), 12, 88);
    const v1Y = clamp(parseNumber(params.video1Y, 56), 20, 86);
    const v2X = clamp(parseNumber(params.video2X, 72), 12, 88);
    const v2Y = clamp(parseNumber(params.video2Y, 56), 20, 86);
    const chX = clamp(parseNumber(params.channelX, 50), 12, 88);
    const chY = clamp(parseNumber(params.channelY, 78), 20, 88);

    const showVideo1 = layout === 'two-videos' || layout === 'single-video' || layout === 'video-subscribe';
    const showVideo2 = layout === 'two-videos';
    const showChannel = layout !== 'minimal-outro';

    const cardW = Math.min(width * 0.34, 300 * unitScale);
    const cardH = cardW * (9 / 16);

    const slotVideo1X = layout === 'single-video' ? 34 : layout === 'video-subscribe' ? 36 : v1X;
    const slotChannelX = layout === 'single-video' || layout === 'video-subscribe' ? 72 : chX;
    const slotChannelY = layout === 'single-video' || layout === 'video-subscribe' ? 54 : chY;

    return renderAnimatedWrapper(
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: hexToRgba(bgColor, bgOpacity),
          fontFamily,
          color: textColor,
          overflow: 'hidden',
        }}
      >
        {bgImgSrc ? (
          <img
            src={bgImgSrc}
            alt="End Screen Backdrop"
            style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.35}}
          />
        ) : null}

        {/* Top Header */}
        <div
          style={{
            position: 'absolute',
            top: '9%',
            left: '6%',
            right: '6%',
            textAlign: 'center',
          }}
        >
          <div style={{fontSize: fontSize * 1.45, fontWeight: '800', letterSpacing: -0.5 * unitScale}}>{heading}</div>
          {subheading ? (
            <div style={{fontSize: fontSize * 0.72, opacity: 0.78, marginTop: 4 * unitScale}}>{subheading}</div>
          ) : null}
        </div>

        {/* Video Slot 1 */}
        {showVideo1 ? (
          <div
            style={{
              position: 'absolute',
              left: `${slotVideo1X}%`,
              top: `${v1Y}%`,
              transform: `translate(-50%, -50%) scale(${0.88 + 0.12 * evalState.getStaggerProgress(0, 3)})`,
              width: cardW,
              background: 'rgba(18,18,24,0.88)',
              border: `1.5px solid ${borderColor}`,
              borderRadius: cornerRadius,
              padding: 8 * unitScale,
              boxShadow: baseShadow,
            }}
          >
            <ThumbnailBox
              width={cardW - 16 * unitScale}
              height={cardH - 10 * unitScale}
              src={v1Src}
              accentColor={accentColor}
              cornerRadius={Math.max(6 * unitScale, cornerRadius * 0.65)}
            />
            <div style={{fontSize: fontSize * 0.62, fontWeight: '600', marginTop: 6 * unitScale, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'}}>
              {v1Title}
            </div>
          </div>
        ) : null}

        {/* Video Slot 2 */}
        {showVideo2 ? (
          <div
            style={{
              position: 'absolute',
              left: `${v2X}%`,
              top: `${v2Y}%`,
              transform: `translate(-50%, -50%) scale(${0.88 + 0.12 * evalState.getStaggerProgress(1, 3)})`,
              width: cardW,
              background: 'rgba(18,18,24,0.88)',
              border: `1.5px solid ${borderColor}`,
              borderRadius: cornerRadius,
              padding: 8 * unitScale,
              boxShadow: baseShadow,
            }}
          >
            <ThumbnailBox
              width={cardW - 16 * unitScale}
              height={cardH - 10 * unitScale}
              src={v2Src}
              accentColor={accentColor}
              cornerRadius={Math.max(6 * unitScale, cornerRadius * 0.65)}
            />
            <div style={{fontSize: fontSize * 0.62, fontWeight: '600', marginTop: 6 * unitScale, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'}}>
              {v2Title}
            </div>
          </div>
        ) : null}

        {/* Channel Subscribe Slot */}
        {showChannel ? (
          <div
            style={{
              position: 'absolute',
              left: `${slotChannelX}%`,
              top: `${slotChannelY}%`,
              transform: `translate(-50%, -50%) scale(${0.88 + 0.12 * evalState.getStaggerProgress(2, 3)})`,
              display: 'flex',
              alignItems: 'center',
              gap: 12 * unitScale,
              background: 'rgba(20,20,28,0.92)',
              border: `1.5px solid ${accentColor}`,
              borderRadius: 999,
              padding: `${8 * unitScale}px ${18 * unitScale}px ${8 * unitScale}px ${10 * unitScale}px`,
              boxShadow: baseShadow,
            }}
          >
            <AvatarCircle size={44 * unitScale} src={avatarSrc} label={channelName} accentColor={accentColor} />
            <div>
              <div style={{fontSize: fontSize * 0.72, fontWeight: '700', whiteSpace: 'nowrap'}}>{channelName}</div>
              <div style={{fontSize: fontSize * 0.56, opacity: 0.75}}>{socialHandle}</div>
            </div>
            <div
              style={{
                padding: `${6 * unitScale}px ${14 * unitScale}px`,
                borderRadius: 999,
                background: accentColor,
                color: '#ffffff',
                fontSize: fontSize * 0.64,
                fontWeight: '700',
              }}
            >
              {subText}
            </div>
          </div>
        ) : null}
      </div>,
      true,
    );
  }

  // ── 18. CHAPTER TITLE AND SECTION INTRO ───────────────────────────────────
  if (presetId === 'yt-chapter-section-intro') {
    const introStyle = parseString(params.introStyle, 'editorial');
    const showChapter = parseBoolean(params.showChapterNumber, true);
    const chapterNum = parseString(params.chapterNumber, 'CHAPTER 02');
    const titleText = parseString(params.titleText, 'Designing High-Retention Hooks');
    const subtitleText = parseString(params.subtitleText, 'How the first 15 seconds shape viewer retention');
    const showLine = parseBoolean(params.showAccentLine, true);
    const lineWidthPct = clamp(parseNumber(params.lineLengthPct, 68), 15, 100);
    const maskDir = parseString(params.maskDirection, 'left');

    const lineP = clamp01(evalState.enterProgress * 1.25);
    const maskPct = lineP * 100;
    const titleClip =
      maskDir === 'right'
        ? `inset(0 0 0 ${100 - maskPct}%)`
        : maskDir === 'up'
          ? `inset(${100 - maskPct}% 0 0 0)`
          : maskDir === 'down'
            ? `inset(0 0 ${100 - maskPct}% 0)`
            : `inset(0 ${100 - maskPct}% 0 0)`;

    return renderAnimatedWrapper(
      <div
        style={{
          ...(introStyle === 'minimal'
            ? {background: 'transparent', border: 'none', boxShadow: 'none', color: textColor, fontFamily}
            : cardSurface),
          maxWidth: Math.min(width * 0.85, 600 * unitScale),
          padding: introStyle === 'minimal' ? `${8 * unitScale}px` : `${16 * unitScale}px ${22 * unitScale}px`,
        }}
      >
        {showChapter && chapterNum ? (
          <div
            style={{
              display: 'inline-block',
              padding: introStyle === 'bold' ? `${3 * unitScale}px ${10 * unitScale}px` : 0,
              borderRadius: 6 * unitScale,
              background: introStyle === 'bold' ? accentColor : 'transparent',
              color: introStyle === 'bold' ? '#ffffff' : accentColor,
              fontSize: fontSize * 0.46,
              fontWeight: '800',
              letterSpacing: 2.2 * unitScale,
              marginBottom: 6 * unitScale,
            }}
          >
            {chapterNum}
          </div>
        ) : null}

        <div
          style={{
            fontFamily:
              introStyle === 'editorial' || introStyle === 'cinematic'
                ? '"Playfair Display", Georgia, serif'
                : fontFamily,
            fontWeight: introStyle === 'bold' ? '900' : fontWeight,
            fontSize,
            lineHeight: 1.15,
            clipPath: titleClip,
          }}
        >
          {titleText}
        </div>

        {showLine ? (
          <div
            style={{
              width: `${lineWidthPct * lineP}%`,
              height: Math.max(2, 3 * unitScale),
              borderRadius: 99,
              background: accentColor,
              marginTop: 8 * unitScale,
            }}
          />
        ) : null}

        {subtitleText ? (
          <div style={{fontSize: fontSize * 0.56, opacity: 0.8 * evalState.enterProgress, marginTop: 8 * unitScale}}>
            {subtitleText}
          </div>
        ) : null}
      </div>,
    );
  }

  // ── 19. CREATOR NAME AND TITLE LOWER THIRD ────────────────────────────────
  if (presetId === 'yt-creator-lower-third') {
    const displayName = parseString(params.displayName, 'Jordan Vance');
    const jobTitle = parseString(params.jobTitle, 'Lead Filmmaker & Colorist');
    const descText = parseString(params.descriptionText, 'Host of Frame by Frame Weekly');
    const showDesc = parseBoolean(params.showDescription, true);
    const showAvatar = parseBoolean(params.showAvatar, true);
    const avatarSrc = resolvePresetAssetSrc(params.avatarMedia, assets, resolveAssetUrl);
    const showLogo = parseBoolean(params.showLogo, false);
    const logoSrc = resolvePresetAssetSrc(params.logoMedia, assets, resolveAssetUrl);
    const showBar = parseBoolean(params.showAccentBar, true);
    const barWidth = clamp(parseNumber(params.accentBarWidth, 6), 2, 16) * unitScale;

    return renderAnimatedWrapper(
      <div
        style={{
          ...cardSurface,
          maxWidth: Math.min(width * 0.88, 620 * unitScale),
          padding: `${12 * unitScale}px ${18 * unitScale}px`,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 14 * unitScale,
        }}
      >
        {showBar ? (
          <div
            style={{
              width: barWidth,
              alignSelf: 'stretch',
              borderRadius: 99,
              background: accentColor,
              transform: `scaleY(${evalState.enterProgress})`,
              transformOrigin: 'bottom center',
              flexShrink: 0,
            }}
          />
        ) : null}

        {showAvatar ? (
          <AvatarCircle
            size={48 * unitScale}
            src={avatarSrc}
            label={displayName}
            accentColor={accentColor}
            borderColor={borderColor}
            borderWidth={1.5 * unitScale}
          />
        ) : null}

        <div style={{minWidth: 0, flex: 1}}>
          <div
            style={{
              fontSize,
              fontWeight,
              lineHeight: 1.15,
              wordBreak: 'break-word',
            }}
          >
            {displayName}
          </div>
          <div style={{fontSize: fontSize * 0.7, fontWeight: '600', color: accentColor, marginTop: 2 * unitScale}}>
            {jobTitle}
          </div>
          {showDesc && descText ? (
            <div style={{fontSize: fontSize * 0.62, opacity: 0.75, marginTop: 2 * unitScale}}>{descText}</div>
          ) : null}
        </div>

        {showLogo && logoSrc ? (
          <img
            src={logoSrc}
            alt="Brand Logo"
            style={{
              height: 36 * unitScale,
              width: 'auto',
              maxWidth: 72 * unitScale,
              objectFit: 'contain',
              flexShrink: 0,
            }}
          />
        ) : null}
      </div>,
    );
  }

  // ── 20. ANIMATED SPONSOR CALLOUT ──────────────────────────────────────────
  if (presetId === 'yt-sponsor-callout') {
    const sponsorLayout = parseString(params.sponsorLayout, 'floating-card');
    const logoSrc = resolvePresetAssetSrc(params.sponsorLogo, assets, resolveAssetUrl);
    const sponsorName = parseString(params.sponsorName, 'NovaSound Studio');
    const promoMessage = parseString(params.promoMessage, 'Get 25% off your first year with code:');
    const discountCode = parseString(params.discountCode, 'CREATOR25');
    const websiteUrl = parseString(params.websiteUrl, 'novasound.example.com/creator');
    const ctaLabel = parseString(params.ctaLabel, 'Link in description');
    const codeStyle = parseString(params.codeStyle, 'dashed');
    const showShimmer = parseBoolean(params.showShimmer, true);
    const shimmerX = ((elapsedSec * 55) % 240) - 70;

    return renderAnimatedWrapper(
      <div
        style={{
          ...cardSurface,
          position: 'relative',
          overflow: 'hidden',
          maxWidth: sponsorLayout === 'banner' ? Math.min(width * 0.9, 680 * unitScale) : Math.min(width * 0.86, 520 * unitScale),
          padding: sponsorLayout === 'lower-third' ? `${10 * unitScale}px ${16 * unitScale}px` : `${14 * unitScale}px ${20 * unitScale}px`,
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 14 * unitScale,
        }}
      >
        <AvatarCircle
          size={44 * unitScale}
          src={logoSrc}
          label={sponsorName}
          accentColor={accentColor}
          borderColor={accentColor}
          borderWidth={2 * unitScale}
        />

        <div style={{minWidth: 0, flex: '1 1 200px'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: 8 * unitScale, flexWrap: 'wrap'}}>
            <span style={{fontSize: fontSize * 0.58, fontWeight: '800', color: accentColor, textTransform: 'uppercase', letterSpacing: 1 * unitScale}}>
              Sponsored · {sponsorName}
            </span>
          </div>
          <div style={{fontSize: fontSize * 0.86, fontWeight: '600', marginTop: 2 * unitScale}}>{promoMessage}</div>
          {websiteUrl || ctaLabel ? (
            <div style={{fontSize: fontSize * 0.66, opacity: 0.78, marginTop: 3 * unitScale}}>
              {websiteUrl}
              {websiteUrl && ctaLabel ? ' · ' : ''}
              {ctaLabel}
            </div>
          ) : null}
        </div>

        {discountCode ? (
          <div
            style={{
              position: 'relative',
              overflow: 'hidden',
              padding: `${7 * unitScale}px ${14 * unitScale}px`,
              borderRadius: 10 * unitScale,
              background:
                codeStyle === 'gradient'
                  ? `linear-gradient(135deg, ${accentColor} 0%, #6366f1 100%)`
                  : codeStyle === 'solid'
                    ? accentColor
                    : hexToRgba(accentColor, 0.16),
              border: codeStyle === 'dashed' ? `2px dashed ${accentColor}` : 'none',
              color: codeStyle === 'dashed' ? accentColor : '#ffffff',
              fontFamily: '"JetBrains Mono", ui-monospace, monospace',
              fontWeight: '800',
              fontSize: fontSize * 0.86,
              letterSpacing: 1.4 * unitScale,
              flexShrink: 0,
            }}
          >
            {showShimmer ? (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'linear-gradient(115deg, transparent 35%, rgba(255,255,255,0.28) 50%, transparent 65%)',
                  transform: `translateX(${shimmerX}%)`,
                  pointerEvents: 'none',
                }}
              />
            ) : null}
            <span style={{position: 'relative', zIndex: 1}}>{discountCode}</span>
          </div>
        ) : null}
      </div>,
    );
  }

  return null;
};
