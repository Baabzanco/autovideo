import React from 'react';
import type {MediaAsset} from '../types/media';
import {
  applyPresetEasing,
  clamp,
  clamp01,
  parseBezier,
  parseBoolean,
  parseNumber,
  parseString,
} from './easing';
import type {
  PresetAnimationEvaluation,
  PresetEasing,
  PresetParams,
} from './types';

export interface RenderVideoOptions {
  src: string;
  offsetFrames: number;
  muted: boolean;
  style: React.CSSProperties;
  className?: string;
}

export type RenderVideoFn = (options: RenderVideoOptions) => React.ReactNode;

export const BEFORE_AFTER_PRESET_IDS = new Set<string>([
  'ba-split-reveal',
  'ba-diagonal-reveal',
  'ba-circular-reveal',
  'ba-floating-cards',
  'ba-scan-reveal',
  'ba-transformation',
]);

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

/**
 * High-contrast, zero-network SVG/gradient sample artwork used when media slots are empty.
 * Gives hover previews and newly dropped presets an unmistakable Before vs After contrast.
 */
export const SampleSceneArtwork: React.FC<{
  variant: 'before' | 'after' | 'clipA' | 'clipB';
  label?: string;
}> = ({variant, label}) => {
  const uid = React.useId().replace(/:/g, '');
  const rawSkyId = `baRawSky-${uid}`;
  const gradedSkyId = `baGradedSky-${uid}`;
  const sunGlowId = `baSunGlow-${uid}`;
  const waterId = `baWater-${uid}`;

  if (variant === 'before') {
    return (
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          background: 'linear-gradient(160deg, #4b5563 0%, #6b7280 50%, #374151 100%)',
          overflow: 'hidden',
        }}
      >
        {/* Flat, overcast desaturated raw landscape */}
        <svg
          viewBox="0 0 800 450"
          preserveAspectRatio="xMidYMid slice"
          style={{position: 'absolute', inset: 0, width: '100%', height: '100%'}}
        >
          <defs>
            <linearGradient id={rawSkyId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#525b66" />
              <stop offset="65%" stopColor="#858e99" />
              <stop offset="100%" stopColor="#68707a" />
            </linearGradient>
          </defs>
          <rect width="800" height="450" fill={`url(#${rawSkyId})`} />
          <circle cx="585" cy="118" r="52" fill="#cbd5e1" opacity="0.48" />
          {/* Soft muted clouds */}
          <ellipse cx="220" cy="115" rx="95" ry="20" fill="#d1d5db" opacity="0.22" />
          <ellipse cx="470" cy="90" rx="110" ry="18" fill="#d1d5db" opacity="0.18" />
          {/* Mountains */}
          <path d="M0 325 L165 190 L315 290 L485 162 L660 285 L800 218 L800 450 L0 450 Z" fill="#4b5563" />
          <path d="M0 355 L210 250 L395 335 L580 228 L800 340 L800 450 L0 450 Z" fill="#374151" />
          {/* Architectural cabin silhouette */}
          <g opacity="0.88">
            <rect x="260" y="295" width="128" height="72" fill="#4b5563" stroke="#64748b" strokeWidth="2" />
            <polygon points="244,295 324,242 404,295" fill="#334155" />
            <rect x="282" y="314" width="28" height="24" fill="#64748b" />
            <rect x="330" y="314" width="38" height="24" fill="#64748b" />
            <rect x="296" y="342" width="18" height="25" fill="#27303f" />
          </g>
          {/* Water reflection */}
          <rect x="0" y="367" width="800" height="83" fill="#334155" opacity="0.92" />
          <line x1="0" y1="367" x2="800" y2="367" stroke="#94a3b8" strokeWidth="1" opacity="0.35" />
        </svg>
        {label && (
          <div
            style={{
              position: 'absolute',
              bottom: '8%',
              left: '5%',
              fontSize: '0.7em',
              fontWeight: 700,
              letterSpacing: '0.1em',
              color: 'rgba(241,245,249,0.85)',
            }}
          >
            {label}
          </div>
        )}
      </div>
    );
  }

  if (variant === 'after') {
    return (
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          background: 'linear-gradient(150deg, #1d1638 0%, #5b3a87 40%, #f59e0b 100%)',
          overflow: 'hidden',
        }}
      >
        {/* Graded golden-hour cinematic landscape matching exact geometry */}
        <svg
          viewBox="0 0 800 450"
          preserveAspectRatio="xMidYMid slice"
          style={{position: 'absolute', inset: 0, width: '100%', height: '100%'}}
        >
          <defs>
            <linearGradient id={gradedSkyId} x1="0" y1="0" x2="0.2" y2="1">
              <stop offset="0%" stopColor="#1e1b4b" />
              <stop offset="42%" stopColor="#6d28d9" />
              <stop offset="76%" stopColor="#ea580c" />
              <stop offset="100%" stopColor="#fbbf24" />
            </linearGradient>
            <radialGradient id={sunGlowId} cx="585" cy="118" r="185" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#fef3c7" stopOpacity="1" />
              <stop offset="30%" stopColor="#fbbf24" stopOpacity="0.82" />
              <stop offset="70%" stopColor="#f97316" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#7c3aed" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={waterId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7c2d12" />
              <stop offset="45%" stopColor="#312e81" />
              <stop offset="100%" stopColor="#0f172a" />
            </linearGradient>
          </defs>
          <rect width="800" height="450" fill={`url(#${gradedSkyId})`} />
          <circle cx="585" cy="118" r="185" fill={`url(#${sunGlowId})`} />
          <circle cx="585" cy="118" r="52" fill="#fef3c7" />
          {/* Warm lit clouds */}
          <ellipse cx="220" cy="115" rx="95" ry="20" fill="#fed7aa" opacity="0.45" />
          <ellipse cx="470" cy="90" rx="110" ry="18" fill="#fde68a" opacity="0.4" />
          {/* Rich purple-indigo mountains */}
          <path d="M0 325 L165 190 L315 290 L485 162 L660 285 L800 218 L800 450 L0 450 Z" fill="#3b0764" />
          <path d="M165 190 L225 228 L165 245 Z" fill="#c084fc" opacity="0.35" />
          <path d="M485 162 L555 212 L485 232 Z" fill="#fdba74" opacity="0.55" />
          <path d="M0 355 L210 250 L395 335 L580 228 L800 340 L800 450 L0 450 Z" fill="#1e1b4b" />
          {/* Warm glowing cabin */}
          <g>
            <rect x="260" y="295" width="128" height="72" fill="#431407" stroke="#f59e0b" strokeWidth="1.5" />
            <polygon points="244,295 324,242 404,295" fill="#1e1b4b" />
            <rect x="282" y="314" width="28" height="24" fill="#fde047" />
            <rect x="330" y="314" width="38" height="24" fill="#fbbf24" />
            <rect x="296" y="342" width="18" height="25" fill="#0f172a" />
          </g>
          {/* Shimmering water reflection */}
          <rect x="0" y="367" width="800" height="83" fill={`url(#${waterId})`} />
          <ellipse cx="585" cy="390" rx="85" ry="7" fill="#fbbf24" opacity="0.6" />
          <ellipse cx="585" cy="408" rx="64" ry="5" fill="#fde047" opacity="0.45" />
          <ellipse cx="320" cy="396" rx="45" ry="4" fill="#fbbf24" opacity="0.38" />
          <line x1="0" y1="367" x2="800" y2="367" stroke="#fde68a" strokeWidth="1.5" opacity="0.7" />
        </svg>
        {label && (
          <div
            style={{
              position: 'absolute',
              bottom: '8%',
              right: '5%',
              fontSize: '0.7em',
              fontWeight: 700,
              letterSpacing: '0.1em',
              color: '#fef3c7',
            }}
          >
            {label}
          </div>
        )}
      </div>
    );
  }

  if (variant === 'clipA') {
    return (
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          background: 'linear-gradient(135deg, #1e293b 0%, #3b4b80 55%, #0ea5e9 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: '-15%',
            background:
              'radial-gradient(circle at 75% 25%, rgba(224,242,254,0.35), transparent 45%)',
          }}
        />
        <div style={{textAlign: 'center', color: '#f8fafc', position: 'relative'}}>
          <div style={{fontSize: '0.62em', opacity: 0.72, letterSpacing: '0.18em', fontWeight: 700}}>
            CLIP A
          </div>
          <div style={{fontSize: '1.15em', fontWeight: 800, letterSpacing: '-0.02em'}}>
            OUTGOING
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        background: 'linear-gradient(135deg, #2b1e3e 0%, #7c3aed 52%, #ec4899 100%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: '-15%',
          background:
            'radial-gradient(circle at 25% 75%, rgba(254,240,138,0.35), transparent 48%)',
        }}
      />
      <div style={{textAlign: 'center', color: '#ffffff', position: 'relative'}}>
        <div style={{fontSize: '0.62em', opacity: 0.78, letterSpacing: '0.18em', fontWeight: 700}}>
          CLIP B
        </div>
        <div style={{fontSize: '1.15em', fontWeight: 800, letterSpacing: '-0.02em'}}>
          INCOMING
        </div>
      </div>
    </div>
  );
};

interface ResolvedMediaSource {
  url: string;
  isVideo: boolean;
}

function resolveMediaSource(
  slotValue: unknown,
  assets: ReadonlyArray<MediaAsset>,
  resolveAssetUrl?: (asset: MediaAsset) => string,
): ResolvedMediaSource | null {
  const val = typeof slotValue === 'string' ? slotValue.trim() : '';
  if (!val) return null;
  if (
    val.startsWith('http://') ||
    val.startsWith('https://') ||
    val.startsWith('/') ||
    val.startsWith('data:')
  ) {
    const isVideo = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(val) || val.startsWith('data:video/');
    return {url: val, isVideo};
  }
  const found = assets.find((a) => a.id === val);
  if (!found || found.missing) return null;
  const url = resolveAssetUrl ? resolveAssetUrl(found) : null;
  if (!url) return null;
  return {url, isVideo: found.type === 'video'};
}

interface MediaLayerProps {
  prefix: 'before' | 'after';
  params: PresetParams;
  assets: ReadonlyArray<MediaAsset>;
  resolveAssetUrl?: (asset: MediaAsset) => string;
  renderVideo?: RenderVideoFn;
  mode: 'stage' | 'preview';
  fps: number;
  extraScale?: number;
  extraTransformOrigin?: string;
}

const BeforeAfterMediaLayer: React.FC<MediaLayerProps> = ({
  prefix,
  params,
  assets,
  resolveAssetUrl,
  renderVideo,
  mode,
  fps,
  extraScale = 1,
  extraTransformOrigin,
}) => {
  const mediaKey = prefix === 'before' ? 'beforeMedia' : 'afterMedia';
  const source = resolveMediaSource(params[mediaKey], assets, resolveAssetUrl);
  const posX = parseNumber(params[`${prefix}PosX`], 0);
  const posY = parseNumber(params[`${prefix}PosY`], 0);
  const scale = clamp(parseNumber(params[`${prefix}Scale`], 1), 0.2, 4);
  const rotation = parseNumber(params[`${prefix}Rotation`], 0);
  const fitMode = parseString(params[`${prefix}FitMode`], 'cover') as React.CSSProperties['objectFit'];
  const cropTop = clamp(parseNumber(params[`${prefix}CropTop`], 0), 0, 48);
  const cropRight = clamp(parseNumber(params[`${prefix}CropRight`], 0), 0, 48);
  const cropBottom = clamp(parseNumber(params[`${prefix}CropBottom`], 0), 0, 48);
  const cropLeft = clamp(parseNumber(params[`${prefix}CropLeft`], 0), 0, 48);
  const videoOffsetSec = Math.max(0, parseNumber(params[`${prefix}VideoOffset`], 0));
  const muted = parseBoolean(params[`${prefix}Muted`], true);

  const hasCrop = cropTop > 0 || cropRight > 0 || cropBottom > 0 || cropLeft > 0;
  const clipInset = hasCrop
    ? `inset(${cropTop}% ${cropRight}% ${cropBottom}% ${cropLeft}%)`
    : undefined;

  const totalScale = scale * extraScale;
  const mediaStyle: React.CSSProperties = {
    width: '100%',
    height: '100%',
    objectFit: fitMode === 'contain' || fitMode === 'fill' ? fitMode : 'cover',
    transform: `translate(${posX}%, ${posY}%) scale(${totalScale}) rotate(${rotation}deg)`,
    transformOrigin: extraTransformOrigin ?? 'center center',
    display: 'block',
  };

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        clipPath: clipInset,
      }}
    >
      {source ? (
        source.isVideo ? (
          mode === 'stage' && renderVideo ? (
            renderVideo({
              src: source.url,
              offsetFrames: Math.round(videoOffsetSec * Math.max(1, fps)),
              muted,
              style: mediaStyle,
            })
          ) : (
            <video
              src={source.url}
              muted
              playsInline
              loop
              autoPlay={mode === 'preview'}
              style={mediaStyle}
            />
          )
        ) : (
          <img
            src={source.url}
            alt={prefix === 'before' ? 'Before' : 'After'}
            style={mediaStyle}
          />
        )
      ) : (
        <div
          style={{
            width: '100%',
            height: '100%',
            transform: `translate(${posX}%, ${posY}%) scale(${totalScale}) rotate(${rotation}deg)`,
            transformOrigin: extraTransformOrigin ?? 'center center',
          }}
        >
          <SampleSceneArtwork variant={prefix} />
        </div>
      )}
    </div>
  );
};

interface LabelBadgeProps {
  text: string;
  side: 'before' | 'after';
  position: string;
  style?: React.CSSProperties;
  textStyle: React.CSSProperties;
  unitScale: number;
  labelBg: string;
  labelBgOpacity: number;
  labelRadius: number;
  accentColor: string;
  labelTextColor?: string;
}

const LabelBadge: React.FC<LabelBadgeProps> = ({
  text,
  side,
  position,
  style,
  textStyle,
  unitScale,
  labelBg,
  labelBgOpacity,
  labelRadius,
  accentColor,
  labelTextColor,
}) => {
  if (!text.trim() || position === 'hidden') return null;

  const isTop = position.startsWith('top');
  const isCenter = position.endsWith('center');
  const posStyle: React.CSSProperties = {};
  if (isTop) posStyle.top = '5%';
  else posStyle.bottom = '5%';

  if (isCenter) {
    posStyle.left = side === 'before' ? '18%' : undefined;
    posStyle.right = side === 'after' ? '18%' : undefined;
  } else {
    if (side === 'before') posStyle.left = '4%';
    else posStyle.right = '4%';
  }

  const background =
    side === 'after' && labelBg === '#0f0a1c'
      ? hexToRgba(accentColor, Math.max(0.7, labelBgOpacity))
      : hexToRgba(labelBg, labelBgOpacity);

  return (
    <div
      style={{
        ...textStyle,
        color: labelTextColor ?? textStyle.color,
        fontSize: `${Math.max(8, Number(textStyle.fontSize ?? 20) * 0.68)}px`,
        position: 'absolute',
        padding: `${Math.max(3, 5 * unitScale)}px ${Math.max(7, 12 * unitScale)}px`,
        borderRadius: `${labelRadius * unitScale}px`,
        background,
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        zIndex: 8,
        ...posStyle,
        ...style,
      }}
    >
      {text}
    </div>
  );
};

/** Computes reveal progress [0..1] over a clip supporting hold duration, easing, and optional ping-pong. */
function computeRevealFactor(
  localFrame: number,
  totalFrames: number,
  fps: number,
  params: PresetParams,
  easingOverride?: PresetEasing,
  backAndForth = false,
): number {
  const safeFps = Math.max(1, fps);
  const totalSec = Math.max(0.1, totalFrames / safeFps);
  const delaySec = Math.max(0, parseNumber(params.delay, 0));
  const enterSec = Math.max(0, parseNumber(params.entranceDuration, 0.2));
  const holdSec = Math.max(0, parseNumber(params.holdDuration, 0.4));
  const exitSec = Math.max(0, parseNumber(params.exitDuration, 0.2));
  const reverse = parseBoolean(params.reverse, false);
  const easing = (easingOverride ?? parseString(params.revealEasing ?? params.easing, 'easeInOutCubic')) as PresetEasing;
  const bezier = parseBezier(params.bezierCurve, [0.22, 1, 0.36, 1]);
  const overshoot = clamp(parseNumber(params.overshoot, 0.2), 0, 1);

  let elapsed = clamp(localFrame / safeFps, 0, totalSec);
  if (reverse) {
    elapsed = Math.max(0, totalSec - elapsed);
  }

  const startOffset = Math.min(totalSec * 0.25, delaySec + enterSec * 0.2);
  const endHold = Math.min(totalSec * 0.35, holdSec * 0.4 + exitSec * 0.25);
  const activeSpan = Math.max(0.15, totalSec - startOffset - endHold);
  const raw = clamp01((elapsed - startOffset) / activeSpan);

  const cycleT = backAndForth ? (raw <= 0.5 ? raw * 2 : (1 - raw) * 2) : raw;
  return applyPresetEasing(cycleT, easing, {bezier, overshoot});
}

export interface BeforeAfterRendererProps {
  presetId: string;
  params: PresetParams;
  evalState: PresetAnimationEvaluation;
  localFrame: number;
  totalFrames: number;
  fps: number;
  width: number;
  height: number;
  unitScale: number;
  baseEdge: number;
  mode: 'stage' | 'preview';
  assets: ReadonlyArray<MediaAsset>;
  resolveAssetUrl?: (asset: MediaAsset) => string;
  renderVideo?: RenderVideoFn;
  outerStyle: React.CSSProperties;
  cardSurfaceStyle: React.CSSProperties;
  transformStyle: React.CSSProperties;
  textStyle: React.CSSProperties;
  widthPct: number;
  heightPct: number;
  accentColor: string;
  bgColor: string;
  bgOpacity: number;
  borderColor: string;
  borderWidth: number;
  cornerRadius: number;
  opacity: number;
}

export const BeforeAfterRenderer: React.FC<BeforeAfterRendererProps> = ({
  presetId,
  params,
  evalState,
  localFrame,
  totalFrames,
  fps,
  width,
  height,
  unitScale,
  baseEdge,
  mode,
  assets,
  resolveAssetUrl,
  renderVideo,
  outerStyle,
  cardSurfaceStyle,
  transformStyle,
  textStyle,
  widthPct,
  heightPct,
  accentColor,
  bgColor,
  bgOpacity,
  borderColor,
  borderWidth,
  cornerRadius,
  opacity,
}) => {
  const transparentBg = parseBoolean(params.transparentBg, false);
  const showLabels = parseBoolean(params.showLabels, true);
  const beforeLabel = showLabels ? parseString(params.beforeLabel, 'BEFORE') : '';
  const afterLabel = showLabels ? parseString(params.afterLabel, 'AFTER') : '';
  const labelPosition = parseString(params.labelPosition, 'top-corners');
  const labelBg = parseString(params.labelBg, '#0f0a1c');
  const labelBgOpacity = clamp01(parseNumber(params.labelBgOpacity, 0.72));
  const labelRadius = Math.max(0, parseNumber(params.labelRadius, 6));
  const labelTextColor = parseString(params.labelTextColor, '') || undefined;
  const title = parseString(params.title, '');

  const stageBgStyle: React.CSSProperties = transparentBg
    ? {background: 'transparent', boxShadow: 'none', border: 'none'}
    : {};

  // ── PRESET 01 — Split Reveal ──────────────────────────────────────────────
  if (presetId === 'ba-split-reveal') {
    const orientation = parseString(params.orientation, 'vertical');
    const isHorizontal = orientation === 'horizontal';
    const startPct = clamp(parseNumber(params.startPct, 12), 0, 100);
    const endPct = clamp(parseNumber(params.endPct, 88), 0, 100);
    const dividerOffset = parseNumber(params.dividerPosition, 0);
    const backAndForth = parseBoolean(params.backAndForth, true);
    const dividerThickness = Math.max(0, parseNumber(params.dividerThickness, 3)) * unitScale;
    const dividerColor = parseString(params.dividerColor, '#ffffff');
    const dividerOpacity = clamp01(parseNumber(params.dividerOpacity, 0.95));
    const showHandle = parseBoolean(params.showHandle, true);
    const handleSize = Math.max(18, parseNumber(params.handleSize, 42)) * unitScale;
    const handleColor = parseString(params.handleColor, '#ffffff');
    const handleIconColor = parseString(params.handleIconColor, '#1b1228');
    const handleShape = parseString(params.handleShape, 'circle');

    const revealT = computeRevealFactor(localFrame, totalFrames, fps, params, undefined, backAndForth);
    const pct = clamp(startPct + (endPct - startPct) * revealT + dividerOffset, 0, 100);

    const clipPathAfter = isHorizontal
      ? `inset(${pct}% 0 0 0)`
      : `inset(0 0 0 ${pct}%)`;

    const handleRadius =
      handleShape === 'square'
        ? `${Math.max(3, 6 * unitScale)}px`
        : handleShape === 'pill'
          ? '999px'
          : '999px';
    const handleW = handleShape === 'pill' && !isHorizontal ? handleSize * 1.35 : handleSize;
    const handleH = handleShape === 'pill' && isHorizontal ? handleSize * 1.35 : handleSize;

    return (
      <div style={outerStyle}>
        <div
          style={{
            ...cardSurfaceStyle,
            ...stageBgStyle,
            ...transformStyle,
            position: 'relative',
            width: `${widthPct}%`,
            height: `${heightPct}%`,
            overflow: 'hidden',
          }}
        >
          <BeforeAfterMediaLayer
            prefix="before"
            params={params}
            assets={assets}
            resolveAssetUrl={resolveAssetUrl}
            renderVideo={renderVideo}
            mode={mode}
            fps={fps}
          />
          <div style={{position: 'absolute', inset: 0, clipPath: clipPathAfter}}>
            <BeforeAfterMediaLayer
              prefix="after"
              params={params}
              assets={assets}
              resolveAssetUrl={resolveAssetUrl}
              renderVideo={renderVideo}
              mode={mode}
              fps={fps}
            />
          </div>

          {dividerThickness > 0 && dividerOpacity > 0 && (
            <div
              style={{
                position: 'absolute',
                ...(isHorizontal
                  ? {
                      left: 0,
                      right: 0,
                      top: `${pct}%`,
                      height: `${Math.max(1, dividerThickness)}px`,
                      transform: 'translateY(-50%)',
                    }
                  : {
                      top: 0,
                      bottom: 0,
                      left: `${pct}%`,
                      width: `${Math.max(1, dividerThickness)}px`,
                      transform: 'translateX(-50%)',
                    }),
                background: hexToRgba(dividerColor, dividerOpacity),
                boxShadow: `0 0 ${14 * unitScale}px rgba(0,0,0,0.45)`,
                zIndex: 6,
              }}
            >
              {showHandle && (
                <div
                  style={{
                    position: 'absolute',
                    top: '50%',
                    left: '50%',
                    width: `${handleW}px`,
                    height: `${handleH}px`,
                    transform: 'translate(-50%, -50%)',
                    borderRadius: handleRadius,
                    background: handleColor,
                    color: handleIconColor,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: `0 ${6 * unitScale}px ${20 * unitScale}px rgba(0,0,0,0.38)`,
                    border: `${Math.max(1, 1.5 * unitScale)}px solid rgba(255,255,255,0.6)`,
                  }}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{
                      width: '56%',
                      height: '56%',
                      transform: isHorizontal ? 'rotate(90deg)' : undefined,
                    }}
                  >
                    <polyline points="8 7 3 12 8 17" />
                    <polyline points="16 7 21 12 16 17" />
                  </svg>
                </div>
              )}
            </div>
          )}

          <LabelBadge
            text={beforeLabel}
            side="before"
            position={labelPosition}
            textStyle={textStyle}
            unitScale={unitScale}
            labelBg={labelBg}
            labelBgOpacity={labelBgOpacity}
            labelRadius={labelRadius}
            accentColor={accentColor}
            labelTextColor={labelTextColor}
          />
          <LabelBadge
            text={afterLabel}
            side="after"
            position={labelPosition}
            textStyle={textStyle}
            unitScale={unitScale}
            labelBg={labelBg}
            labelBgOpacity={labelBgOpacity}
            labelRadius={labelRadius}
            accentColor={accentColor}
            labelTextColor={labelTextColor}
          />

          {title && (
            <div
              style={{
                ...textStyle,
                fontSize: `${Math.max(9, Number(textStyle.fontSize ?? 22) * 0.78)}px`,
                position: 'absolute',
                bottom: '5%',
                left: '50%',
                transform: 'translateX(-50%)',
                whiteSpace: 'nowrap',
                padding: `${Math.max(3, 5 * unitScale)}px ${Math.max(8, 14 * unitScale)}px`,
                borderRadius: `${labelRadius * unitScale}px`,
                background: hexToRgba(labelBg, Math.min(0.92, labelBgOpacity)),
                zIndex: 8,
              }}
            >
              {title}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── PRESET 02 — Diagonal Reveal ───────────────────────────────────────────
  if (presetId === 'ba-diagonal-reveal') {
    const angleDeg = clamp(parseNumber(params.diagonalAngle, 18), -65, 65);
    const revealDir = parseString(params.revealDirection, 'ltr');
    const startPct = clamp(parseNumber(params.startPct, 0), -20, 120);
    const endPct = clamp(parseNumber(params.endPct, 100), -20, 120);
    const dividerWidth = Math.max(0, parseNumber(params.dividerWidth, 3)) * unitScale;
    const dividerColor = parseString(params.dividerColor, '#ffffff');
    const dividerOpacity = clamp01(parseNumber(params.dividerOpacity, 0.92));
    const edgeFeather = Math.max(0, parseNumber(params.edgeFeather, 0));
    const motionBlur = Math.max(0, parseNumber(params.motionBlur, 0)) * unitScale;

    const revealT = computeRevealFactor(localFrame, totalFrames, fps, params, undefined, false);
    const rawPos = startPct + (endPct - startPct) * revealT;
    const centerPct = revealDir === 'rtl' ? 100 - rawPos : rawPos;

    // Velocity estimate for subtle directional motion blur
    const prevT = computeRevealFactor(Math.max(0, localFrame - 1), totalFrames, fps, params, undefined, false);
    const speed = Math.abs(revealT - prevT) * fps;
    const blurPx = motionBlur > 0 ? Math.min(motionBlur, speed * motionBlur * 0.45) : 0;

    // Offset in % at top & bottom edges due to diagonal angle
    const halfSkew = Math.tan((angleDeg * Math.PI) / 180) * 50 * (height / Math.max(1, width));
    const topX = centerPct + halfSkew;
    const botX = centerPct - halfSkew;

    const maskGradient = (() => {
      const feather = Math.max(0.5, edgeFeather);
      // Angle matching the polygon diagonal: CSS linear-gradient angle is measured clockwise from up (0deg)
      const gradAngle = 90 + angleDeg;
      if (revealDir === 'rtl') {
        return `linear-gradient(${gradAngle}deg, transparent ${clamp(centerPct - feather, -20, 120)}%, #000 ${clamp(centerPct + feather, -20, 120)}%)`;
      }
      return `linear-gradient(${gradAngle}deg, #000 ${clamp(centerPct - feather, -20, 120)}%, transparent ${clamp(centerPct + feather, -20, 120)}%)`;
    })();

    const afterPolygon =
      revealDir === 'rtl'
        ? `polygon(${topX}% 0%, 100% 0%, 100% 100%, ${botX}% 100%)`
        : `polygon(0% 0%, ${topX}% 0%, ${botX}% 100%, 0% 100%)`;

    return (
      <div style={outerStyle}>
        <div
          style={{
            ...cardSurfaceStyle,
            ...stageBgStyle,
            ...transformStyle,
            position: 'relative',
            width: `${widthPct}%`,
            height: `${heightPct}%`,
            overflow: 'hidden',
          }}
        >
          <BeforeAfterMediaLayer
            prefix="before"
            params={params}
            assets={assets}
            resolveAssetUrl={resolveAssetUrl}
            renderVideo={renderVideo}
            mode={mode}
            fps={fps}
          />

          <div
            style={{
              position: 'absolute',
              inset: 0,
              ...(edgeFeather > 0
                ? {maskImage: maskGradient, WebkitMaskImage: maskGradient}
                : {clipPath: afterPolygon}),
              filter: blurPx > 0.1 ? `blur(${blurPx}px)` : undefined,
            }}
          >
            <BeforeAfterMediaLayer
              prefix="after"
              params={params}
              assets={assets}
              resolveAssetUrl={resolveAssetUrl}
              renderVideo={renderVideo}
              mode={mode}
              fps={fps}
            />
          </div>

          {/* Editorial Diagonal Accent Line */}
          {dividerWidth > 0 && dividerOpacity > 0 && (
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              style={{position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 6}}
            >
              <line
                x1={topX}
                y1={0}
                x2={botX}
                y2={100}
                stroke={hexToRgba(dividerColor, dividerOpacity)}
                strokeWidth={Math.max(0.25, dividerWidth * 0.14)}
                vectorEffect="non-scaling-stroke"
                style={{
                  filter: `drop-shadow(0 0 ${Math.max(3, 8 * unitScale)}px ${hexToRgba(accentColor, 0.7)})`,
                }}
              />
            </svg>
          )}

          <LabelBadge
            text={revealDir === 'rtl' ? beforeLabel : afterLabel}
            side="before"
            position={labelPosition}
            textStyle={textStyle}
            unitScale={unitScale}
            labelBg={labelBg}
            labelBgOpacity={labelBgOpacity}
            labelRadius={labelRadius}
            accentColor={accentColor}
            labelTextColor={labelTextColor}
          />
          <LabelBadge
            text={revealDir === 'rtl' ? afterLabel : beforeLabel}
            side="after"
            position={labelPosition}
            textStyle={textStyle}
            unitScale={unitScale}
            labelBg={labelBg}
            labelBgOpacity={labelBgOpacity}
            labelRadius={labelRadius}
            accentColor={accentColor}
            labelTextColor={labelTextColor}
          />

          {title && (
            <div
              style={{
                ...textStyle,
                fontSize: `${Math.max(9, Number(textStyle.fontSize ?? 22) * 0.75)}px`,
                position: 'absolute',
                bottom: '5%',
                left: '50%',
                transform: 'translateX(-50%)',
                whiteSpace: 'nowrap',
                padding: `${Math.max(3, 5 * unitScale)}px ${Math.max(8, 14 * unitScale)}px`,
                borderRadius: `${labelRadius * unitScale}px`,
                background: hexToRgba(labelBg, labelBgOpacity),
                zIndex: 8,
              }}
            >
              {title}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── PRESET 03 — Circular Reveal ───────────────────────────────────────────
  if (presetId === 'ba-circular-reveal') {
    const originX = clamp(parseNumber(params.originX, 50), 0, 100);
    const originY = clamp(parseNumber(params.originY, 50), 0, 100);
    const initialRadius = clamp(parseNumber(params.initialRadius, 12), 0, 140);
    const finalRadius = clamp(parseNumber(params.finalRadius, 115), 0, 150);
    const shape = parseString(params.shape, 'circle');
    const circleBorderWidth = Math.max(0, parseNumber(params.circleBorderWidth, 3)) * unitScale;
    const circleBorderColor = parseString(params.circleBorderColor, '#ffffff');
    const edgeSoftness = clamp(parseNumber(params.edgeSoftness, 0), 0, 40);
    const invertMask = parseBoolean(params.invertMask, false);
    const magnification = clamp(parseNumber(params.magnification, 1.0), 1.0, 2.5);

    const revealT = computeRevealFactor(localFrame, totalFrames, fps, params, undefined, false);
    const radiusPct = initialRadius + (finalRadius - initialRadius) * revealT;

    const baseLayer: 'before' | 'after' = invertMask ? 'after' : 'before';
    const revealLayer: 'before' | 'after' = invertMask ? 'before' : 'after';

    const clipPathStr =
      shape === 'ellipse'
        ? `ellipse(${radiusPct}% ${radiusPct * 0.68}% at ${originX}% ${originY}%)`
        : shape === 'roundedRect'
          ? `inset(${clamp(originY - radiusPct * 0.55, 0, 50)}% ${clamp(100 - originX - radiusPct * 0.65, 0, 50)}% ${clamp(100 - originY - radiusPct * 0.55, 0, 50)}% ${clamp(originX - radiusPct * 0.65, 0, 50)}% round ${Math.max(8, cornerRadius)}px)`
          : `circle(${radiusPct}% at ${originX}% ${originY}%)`;

    const maskGradient =
      edgeSoftness > 0 && shape !== 'roundedRect'
        ? shape === 'ellipse'
          ? `radial-gradient(ellipse ${radiusPct}% ${radiusPct * 0.68}% at ${originX}% ${originY}%, #000 ${Math.max(0, 100 - edgeSoftness * 2.2)}%, transparent 100%)`
          : `radial-gradient(circle at ${originX}% ${originY}%, #000 ${Math.max(0, radiusPct - edgeSoftness)}%, transparent ${radiusPct + edgeSoftness}%)`
        : undefined;

    // Shape border ring overlay (rendered cleanly in stage pixels)
    const refDim = Math.hypot(width * (widthPct / 100), height * (heightPct / 100)) * 0.7071;
    const ringDiameter = (radiusPct / 100) * refDim * 2;
    const ringW = shape === 'roundedRect' ? Math.max(20, (radiusPct * 1.3 * width * widthPct) / 10000) : ringDiameter;
    const ringH =
      shape === 'ellipse'
        ? ringDiameter * 0.68
        : shape === 'roundedRect'
          ? Math.max(20, (radiusPct * 1.1 * height * heightPct) / 10000)
          : ringDiameter;

    return (
      <div style={outerStyle}>
        <div
          style={{
            ...cardSurfaceStyle,
            ...stageBgStyle,
            ...transformStyle,
            position: 'relative',
            width: `${widthPct}%`,
            height: `${heightPct}%`,
            overflow: 'hidden',
          }}
        >
          <BeforeAfterMediaLayer
            prefix={baseLayer}
            params={params}
            assets={assets}
            resolveAssetUrl={resolveAssetUrl}
            renderVideo={renderVideo}
            mode={mode}
            fps={fps}
          />

          <div
            style={{
              position: 'absolute',
              inset: 0,
              ...(maskGradient
                ? {maskImage: maskGradient, WebkitMaskImage: maskGradient}
                : {clipPath: clipPathStr}),
            }}
          >
            <BeforeAfterMediaLayer
              prefix={revealLayer}
              params={params}
              assets={assets}
              resolveAssetUrl={resolveAssetUrl}
              renderVideo={renderVideo}
              mode={mode}
              fps={fps}
              extraScale={magnification}
              extraTransformOrigin={`${originX}% ${originY}%`}
            />
          </div>

          {circleBorderWidth > 0 && radiusPct > 1 && radiusPct < 148 && (
            <div
              style={{
                position: 'absolute',
                left: `${originX}%`,
                top: `${originY}%`,
                width: `${ringW}px`,
                height: `${ringH}px`,
                transform: 'translate(-50%, -50%)',
                borderRadius: shape === 'roundedRect' ? `${Math.max(8, cornerRadius)}px` : '9999px',
                border: `${circleBorderWidth}px solid ${circleBorderColor}`,
                boxShadow: `0 0 ${18 * unitScale}px ${hexToRgba(accentColor, 0.55)}, inset 0 0 ${12 * unitScale}px rgba(255,255,255,0.22)`,
                pointerEvents: 'none',
                zIndex: 6,
              }}
            />
          )}

          <LabelBadge
            text={beforeLabel}
            side="before"
            position={labelPosition}
            textStyle={textStyle}
            unitScale={unitScale}
            labelBg={labelBg}
            labelBgOpacity={labelBgOpacity}
            labelRadius={labelRadius}
            accentColor={accentColor}
            labelTextColor={labelTextColor}
          />
          <LabelBadge
            text={afterLabel}
            side="after"
            position={labelPosition}
            textStyle={textStyle}
            unitScale={unitScale}
            labelBg={labelBg}
            labelBgOpacity={labelBgOpacity}
            labelRadius={labelRadius}
            accentColor={accentColor}
            labelTextColor={labelTextColor}
          />
        </div>
      </div>
    );
  }

  // ── PRESET 04 — Floating Comparison Cards ─────────────────────────────────
  if (presetId === 'ba-floating-cards') {
    const arrangement = parseString(params.arrangement, 'horizontal');
    const isVertical = arrangement === 'vertical';
    const cardWidthPct = clamp(parseNumber(params.cardWidthPct, isVertical ? 82 : 44), 20, 96);
    const cardHeightPct = clamp(parseNumber(params.cardHeightPct, isVertical ? 41 : 74), 20, 96);
    const cardGap = Math.max(0, parseNumber(params.cardGap, 24)) * unitScale;
    const cardRotation = parseNumber(params.cardRotation, 0);
    const entranceDir = parseString(params.entranceDirection, 'up');
    const cardLabelPos = parseString(params.labelPosition, 'bottom');

    const pBefore = clamp(evalState.getStaggerProgress(0, 2), -0.2, 1.35);
    const pAfter = clamp(evalState.getStaggerProgress(1, 2), -0.2, 1.35);

    const getEntranceOffset = (p: number) => {
      const dist = (1 - p) * 64 * unitScale;
      switch (entranceDir) {
        case 'down':
          return `translateY(${-dist}px)`;
        case 'left':
          return `translateX(${dist}px)`;
        case 'right':
          return `translateX(${-dist}px)`;
        case 'scale':
          return `scale(${clamp(0.75 + p * 0.25, 0.5, 1.35)})`;
        case 'up':
        default:
          return `translateY(${dist}px)`;
      }
    };

    const cardBoxStyle: React.CSSProperties = {
      position: 'relative',
      width: `${cardWidthPct}%`,
      height: `${cardHeightPct}%`,
      borderRadius: `${cornerRadius}px`,
      border: borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : 'none',
      overflow: 'hidden',
      flexShrink: 0,
      boxShadow:
        parseNumber(params.shadowStrength, 0.55) > 0
          ? `0 ${20 * unitScale}px ${48 * unitScale}px rgba(10, 6, 22, ${0.52 * clamp01(parseNumber(params.shadowStrength, 0.55))})`
          : 'none',
    };

    const renderCard = (side: 'before' | 'after', p: number, rotSign: number) => {
      const lbl = side === 'before' ? beforeLabel : afterLabel;
      const isTop = cardLabelPos === 'top';
      const isHidden = cardLabelPos === 'hidden' || !lbl.trim();
      return (
        <div
          style={{
            ...cardBoxStyle,
            opacity: clamp01(p) * opacity,
            transform: `${getEntranceOffset(p)} rotate(${cardRotation * rotSign}deg)`,
          }}
        >
          <BeforeAfterMediaLayer
            prefix={side}
            params={params}
            assets={assets}
            resolveAssetUrl={resolveAssetUrl}
            renderVideo={renderVideo}
            mode={mode}
            fps={fps}
          />
          {!isHidden && (
            <div
              style={{
                ...textStyle,
                fontSize: `${Math.max(8, Number(textStyle.fontSize ?? 22) * 0.65)}px`,
                position: 'absolute',
                left: '50%',
                transform: 'translateX(-50%)',
                ...(isTop ? {top: '6%'} : {bottom: '6%'}),
                padding: `${Math.max(3, 5 * unitScale)}px ${Math.max(8, 14 * unitScale)}px`,
                borderRadius: `${labelRadius * unitScale}px`,
                background:
                  side === 'after'
                    ? hexToRgba(accentColor, Math.max(0.75, labelBgOpacity))
                    : hexToRgba(labelBg, labelBgOpacity),
                color: labelTextColor ?? textStyle.color,
                whiteSpace: 'nowrap',
                zIndex: 6,
              }}
            >
              {lbl}
            </div>
          )}
        </div>
      );
    };

    return (
      <div
        style={{
          ...outerStyle,
          background: transparentBg ? 'transparent' : hexToRgba(bgColor, bgOpacity),
          padding: `${Math.round(baseEdge * 0.04)}px`,
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: isVertical ? 'column' : 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: `${cardGap}px`,
            transform: `translate(${parseNumber(params.posX, 0)}%, ${parseNumber(params.posY, 0)}%) scale(${parseNumber(params.scale, 1)}) rotate(${parseNumber(params.rotation, 0)}deg)`,
          }}
        >
          {renderCard('before', pBefore, -1)}
          {renderCard('after', pAfter, 1)}
        </div>
        {title && (
          <div
            style={{
              ...textStyle,
              fontSize: `${Math.max(10, Number(textStyle.fontSize ?? 24) * 0.78)}px`,
              position: 'absolute',
              top: '4%',
              left: '50%',
              transform: 'translateX(-50%)',
              opacity: evalState.clampedPresence * opacity,
              whiteSpace: 'nowrap',
              zIndex: 10,
            }}
          >
            {title}
          </div>
        )}
      </div>
    );
  }

  // ── PRESET 05 — Scan Reveal ───────────────────────────────────────────────
  if (presetId === 'ba-scan-reveal') {
    const scanDir = parseString(params.scanDirection, 'left-right');
    const isVert = scanDir === 'top-bottom' || scanDir === 'bottom-top';
    const isReverseDir = scanDir === 'right-left' || scanDir === 'bottom-top';
    const scanLineWidth = Math.max(1, parseNumber(params.scanLineWidth, 3)) * unitScale;
    const scanLineColor = parseString(params.scanLineColor, '#ffffff');
    const glowIntensity = clamp01(parseNumber(params.glowIntensity, 0.45));
    const glowColor = parseString(params.glowColor, accentColor);
    const edgeSoftness = clamp(parseNumber(params.edgeSoftness, 6), 0, 30);
    const scanSpeed = clamp(parseNumber(params.scanSpeed, 1), 0.25, 3);
    const scanPasses = Math.max(1, Math.min(4, Math.round(parseNumber(params.scanPasses, 1))));
    const showGridOverlay = parseBoolean(params.showGridOverlay, false);
    const gridOpacity = clamp01(parseNumber(params.gridOpacity, 0.16));

    const totalSec = Math.max(0.1, totalFrames / Math.max(1, fps));
    const rawElapsed = clamp01((localFrame / Math.max(1, fps) / totalSec) * scanSpeed);
    const passFloat = rawElapsed * scanPasses;
    const passIdx = Math.min(scanPasses - 1, Math.floor(passFloat));
    const localPass = passFloat >= scanPasses ? 1 : passFloat - passIdx;
    const easedPass = applyPresetEasing(localPass, 'easeInOutCubic');

    // Alternating sweeps when multiple passes requested
    const sweepT = passIdx % 2 === 1 ? 1 - easedPass : easedPass;
    const pct = isReverseDir ? (1 - sweepT) * 100 : sweepT * 100;

    const soft = edgeSoftness;
    const maskImage = isVert
      ? isReverseDir
        ? `linear-gradient(to top, #000 ${clamp(100 - pct - soft, 0, 100)}%, transparent ${clamp(100 - pct + soft, 0, 100)}%)`
        : `linear-gradient(to bottom, #000 ${clamp(pct - soft, 0, 100)}%, transparent ${clamp(pct + soft, 0, 100)}%)`
      : isReverseDir
        ? `linear-gradient(to left, #000 ${clamp(100 - pct - soft, 0, 100)}%, transparent ${clamp(100 - pct + soft, 0, 100)}%)`
        : `linear-gradient(to right, #000 ${clamp(pct - soft, 0, 100)}%, transparent ${clamp(pct + soft, 0, 100)}%)`;

    const glowSpan = Math.max(8, (18 + glowIntensity * 42) * unitScale);

    return (
      <div style={outerStyle}>
        <div
          style={{
            ...cardSurfaceStyle,
            ...stageBgStyle,
            ...transformStyle,
            position: 'relative',
            width: `${widthPct}%`,
            height: `${heightPct}%`,
            overflow: 'hidden',
          }}
        >
          <BeforeAfterMediaLayer
            prefix="before"
            params={params}
            assets={assets}
            resolveAssetUrl={resolveAssetUrl}
            renderVideo={renderVideo}
            mode={mode}
            fps={fps}
          />

          <div
            style={{
              position: 'absolute',
              inset: 0,
              maskImage,
              WebkitMaskImage: maskImage,
            }}
          >
            <BeforeAfterMediaLayer
              prefix="after"
              params={params}
              assets={assets}
              resolveAssetUrl={resolveAssetUrl}
              renderVideo={renderVideo}
              mode={mode}
              fps={fps}
            />
          </div>

          {showGridOverlay && gridOpacity > 0 && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                backgroundImage: `linear-gradient(to right, ${hexToRgba('#ffffff', gridOpacity)} 1px, transparent 1px), linear-gradient(to bottom, ${hexToRgba('#ffffff', gridOpacity)} 1px, transparent 1px)`,
                backgroundSize: `${Math.max(16, 40 * unitScale)}px ${Math.max(16, 40 * unitScale)}px`,
                pointerEvents: 'none',
                zIndex: 4,
              }}
            />
          )}

          {/* Soft Scanning Highlight */}
          {glowIntensity > 0 && (
            <div
              style={{
                position: 'absolute',
                ...(isVert
                  ? {
                      left: 0,
                      right: 0,
                      top: `${pct}%`,
                      height: `${glowSpan}px`,
                      transform: 'translateY(-50%)',
                      background: `linear-gradient(to bottom, transparent, ${hexToRgba(glowColor, glowIntensity * 0.65)}, transparent)`,
                    }
                  : {
                      top: 0,
                      bottom: 0,
                      left: `${pct}%`,
                      width: `${glowSpan}px`,
                      transform: 'translateX(-50%)',
                      background: `linear-gradient(to right, transparent, ${hexToRgba(glowColor, glowIntensity * 0.65)}, transparent)`,
                    }),
                pointerEvents: 'none',
                zIndex: 5,
              }}
            />
          )}

          {/* Crisp Scan Line */}
          <div
            style={{
              position: 'absolute',
              ...(isVert
                ? {left: 0, right: 0, top: `${pct}%`, height: `${scanLineWidth}px`, transform: 'translateY(-50%)'}
                : {top: 0, bottom: 0, left: `${pct}%`, width: `${scanLineWidth}px`, transform: 'translateX(-50%)'}),
              background: scanLineColor,
              boxShadow: glowIntensity > 0 ? `0 0 ${14 * unitScale * glowIntensity}px ${glowColor}` : undefined,
              pointerEvents: 'none',
              zIndex: 6,
            }}
          />

          <LabelBadge
            text={beforeLabel}
            side="before"
            position={labelPosition}
            textStyle={textStyle}
            unitScale={unitScale}
            labelBg={labelBg}
            labelBgOpacity={labelBgOpacity}
            labelRadius={labelRadius}
            accentColor={accentColor}
            labelTextColor={labelTextColor}
          />
          <LabelBadge
            text={afterLabel}
            side="after"
            position={labelPosition}
            textStyle={textStyle}
            unitScale={unitScale}
            labelBg={labelBg}
            labelBgOpacity={labelBgOpacity}
            labelRadius={labelRadius}
            accentColor={accentColor}
            labelTextColor={labelTextColor}
          />
        </div>
      </div>
    );
  }

  // ── PRESET 06 — Transformation ────────────────────────────────────────────
  const crossfadeDuration = Math.max(0.15, parseNumber(params.crossfadeDuration, 1.1));
  const blurIntensity = Math.max(0, parseNumber(params.blurIntensity, 10)) * unitScale;
  const zoomAmount = clamp(parseNumber(params.zoomAmount, 1.08), 1.0, 1.6);
  const transitionMidpoint = clamp(parseNumber(params.transitionMidpoint, 0.5), 0.15, 0.85);
  const labelAnimation = parseString(params.labelAnimation, 'slide');
  const flashEnabled = parseBoolean(params.flashEnabled, false);
  const flashColor = parseString(params.flashColor, '#ffffff');
  const flashIntensity = clamp01(parseNumber(params.flashIntensity, 0.5));

  const totalSec = Math.max(0.1, totalFrames / Math.max(1, fps));
  const currentSec = clamp(localFrame / Math.max(1, fps), 0, totalSec);
  const midSec = totalSec * transitionMidpoint;
  const halfFade = Math.min(totalSec * 0.45, crossfadeDuration * 0.5);
  const blendRaw = clamp01((currentSec - (midSec - halfFade)) / Math.max(0.1, halfFade * 2));
  const blendT = applyPresetEasing(blendRaw, 'easeInOutCubic');
  const peak = Math.sin(blendT * Math.PI);

  const beforeBlur = peak * blurIntensity;
  const afterBlur = peak * blurIntensity;
  const beforeScale = 1 + blendT * (zoomAmount - 1);
  const afterScale = zoomAmount - blendT * (zoomAmount - 1);

  const beforeLabelOpacity = clamp01(1 - blendT * 1.45);
  const afterLabelOpacity = clamp01((blendT - 0.3) * 1.45);
  const beforeLabelTx =
    labelAnimation === 'slide' ? `translateY(${-blendT * 14 * unitScale}px)` : labelAnimation === 'scale' ? `scale(${1 - blendT * 0.2})` : undefined;
  const afterLabelTx =
    labelAnimation === 'slide' ? `translateY(${(1 - blendT) * 14 * unitScale}px)` : labelAnimation === 'scale' ? `scale(${0.8 + blendT * 0.2})` : undefined;

  return (
    <div style={outerStyle}>
      <div
        style={{
          ...cardSurfaceStyle,
          ...stageBgStyle,
          ...transformStyle,
          position: 'relative',
          width: `${widthPct}%`,
          height: `${heightPct}%`,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            opacity: 1 - blendT,
            filter: beforeBlur > 0.1 ? `blur(${beforeBlur}px)` : undefined,
          }}
        >
          <BeforeAfterMediaLayer
            prefix="before"
            params={params}
            assets={assets}
            resolveAssetUrl={resolveAssetUrl}
            renderVideo={renderVideo}
            mode={mode}
            fps={fps}
            extraScale={beforeScale}
          />
        </div>

        <div
          style={{
            position: 'absolute',
            inset: 0,
            opacity: blendT,
            filter: afterBlur > 0.1 ? `blur(${afterBlur}px)` : undefined,
          }}
        >
          <BeforeAfterMediaLayer
            prefix="after"
            params={params}
            assets={assets}
            resolveAssetUrl={resolveAssetUrl}
            renderVideo={renderVideo}
            mode={mode}
            fps={fps}
            extraScale={afterScale}
          />
        </div>

        {flashEnabled && flashIntensity > 0 && peak > 0.01 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: hexToRgba(flashColor, peak * flashIntensity),
              mixBlendMode: 'screen',
              pointerEvents: 'none',
              zIndex: 5,
            }}
          />
        )}

        <LabelBadge
          text={beforeLabel}
          side="before"
          position={labelPosition}
          style={{
            opacity: beforeLabelOpacity,
            transform: beforeLabelTx,
          }}
          textStyle={textStyle}
          unitScale={unitScale}
          labelBg={labelBg}
          labelBgOpacity={labelBgOpacity}
          labelRadius={labelRadius}
          accentColor={accentColor}
          labelTextColor={labelTextColor}
        />
        <LabelBadge
          text={afterLabel}
          side="after"
          position={labelPosition}
          style={{
            opacity: afterLabelOpacity,
            transform: afterLabelTx,
          }}
          textStyle={textStyle}
          unitScale={unitScale}
          labelBg={labelBg}
          labelBgOpacity={labelBgOpacity}
          labelRadius={labelRadius}
          accentColor={accentColor}
          labelTextColor={labelTextColor}
        />
      </div>
    </div>
  );
};
