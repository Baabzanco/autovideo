import React from 'react';
import type {MediaAsset} from '../types/media';
import {clamp, clamp01, seededNoise1D} from './easing';

export function resolvePresetAssetSrc(
  assetIdOrUrl: unknown,
  assets: ReadonlyArray<MediaAsset> | undefined,
  resolveAssetUrl: ((asset: MediaAsset) => string) | undefined,
): string | null {
  if (typeof assetIdOrUrl !== 'string' || !assetIdOrUrl.trim()) return null;
  const val = assetIdOrUrl.trim();
  if (/^(https?:|data:|blob:|\/)/i.test(val)) {
    return val;
  }
  const match = assets?.find((a) => a.id === val);
  if (match && !match.missing && resolveAssetUrl) {
    return resolveAssetUrl(match);
  }
  return null;
}

export function formatAnimatedCount(
  value: number,
  format: 'comma' | 'compact' | 'plain' | string = 'comma',
): string {
  const safe = Math.max(0, Math.round(value));
  if (format === 'plain') {
    return String(safe);
  }
  if (format === 'compact') {
    if (safe >= 1_000_000_000) {
      const v = safe / 1_000_000_000;
      return `${Number(v.toFixed(v >= 10 ? 0 : 1))}B`;
    }
    if (safe >= 1_000_000) {
      const v = safe / 1_000_000;
      return `${Number(v.toFixed(v >= 10 ? 0 : 1))}M`;
    }
    if (safe >= 1_000) {
      const v = safe / 1_000;
      return `${Number(v.toFixed(v >= 10 ? 0 : 1))}K`;
    }
  }
  return safe.toLocaleString('en-US');
}

export const YTPlayIcon: React.FC<{size: number; color?: string; playColor?: string}> = ({
  size,
  color = '#ff0033',
  playColor = '#ffffff',
}) => (
  <svg width={size} height={size * 0.72} viewBox="0 0 28 20" fill="none" aria-hidden="true">
    <rect x="0.5" y="0.5" width="27" height="19" rx="5.5" fill={color} />
    <path d="M11.2 6.1L18.4 10L11.2 13.9V6.1Z" fill={playColor} />
  </svg>
);

export const ThumbsUpIcon: React.FC<{size: number; color: string; filled?: boolean}> = ({
  size,
  color,
  filled = false,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    {filled ? (
      <path
        d="M2 21H5V9H2V21ZM22 10C22 8.9 21.1 8 20 8H13.69L14.64 3.43L14.67 3.11C14.67 2.7 14.5 2.32 14.23 2.05L13.17 1L6.59 7.59C6.22 7.95 6 8.45 6 9V19C6 20.1 6.9 21 8 21H17C17.83 21 18.54 20.5 18.84 19.78L21.86 12.73C21.95 12.5 22 12.26 22 12V10Z"
        fill={color}
      />
    ) : (
      <path
        d="M1 21H5V9H1V21ZM23 10C23 8.9 22.1 8 21 8H14.69L15.64 3.43L15.67 3.11C15.67 2.7 15.5 2.32 15.23 2.05L14.17 1L7.59 7.59C7.22 7.95 7 8.45 7 9V19C7 20.1 7.9 21 9 21H18C18.83 21 19.54 20.5 19.84 19.78L22.86 12.73C22.95 12.5 23 12.26 23 12V10ZM21 12L18 19H9V9L13.34 4.66L12.23 10H21V12Z"
        fill={color}
      />
    )}
  </svg>
);

export const ThumbsDownIcon: React.FC<{size: number; color: string; filled?: boolean}> = ({
  size,
  color,
  filled = false,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    style={{transform: 'scaleY(-1)'}}
    aria-hidden="true"
  >
    <path
      d={
        filled
          ? 'M2 21H5V9H2V21ZM22 10C22 8.9 21.1 8 20 8H13.69L14.64 3.43L14.67 3.11C14.67 2.7 14.5 2.32 14.23 2.05L13.17 1L6.59 7.59C6.22 7.95 6 8.45 6 9V19C6 20.1 6.9 21 8 21H17C17.83 21 18.54 20.5 18.84 19.78L21.86 12.73C21.95 12.5 22 12.26 22 12V10Z'
          : 'M1 21H5V9H1V21ZM23 10C23 8.9 22.1 8 21 8H14.69L15.64 3.43L15.67 3.11C15.67 2.7 15.5 2.32 15.23 2.05L14.17 1L7.59 7.59C7.22 7.95 7 8.45 7 9V19C7 20.1 7.9 21 9 21H18C18.83 21 19.54 20.5 19.84 19.78L22.86 12.73C22.95 12.5 23 12.26 23 12V10ZM21 12L18 19H9V9L13.34 4.66L12.23 10H21V12Z'
      }
      fill={color}
    />
  </svg>
);

export const BellIcon: React.FC<{
  size: number;
  color: string;
  filled?: boolean;
  ringingProgress?: number;
  swingAngleDeg?: number;
  showRingLines?: boolean;
}> = ({
  size,
  color,
  filled = false,
  ringingProgress = 0,
  swingAngleDeg = 0,
  showRingLines = true,
}) => {
  const lineAlpha = showRingLines ? clamp01(Math.sin(ringingProgress * Math.PI) * 1.35) : 0;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      style={{
        transform: `rotate(${swingAngleDeg}deg)`,
        transformOrigin: '50% 14%',
        overflow: 'visible',
      }}
    >
      {lineAlpha > 0.02 ? (
        <g opacity={lineAlpha} stroke={color} strokeWidth="2" strokeLinecap="round">
          <path d="M4.2 8.2C2.9 10.2 2.6 12.9 3.6 15.1" />
          <path d="M23.8 8.2C25.1 10.2 25.4 12.9 24.4 15.1" />
          <path d="M1.6 6.4C-0.2 9.4 -0.4 13.4 1.1 16.5" opacity="0.6" />
          <path d="M26.4 6.4C28.2 9.4 28.4 13.4 26.9 16.5" opacity="0.6" />
        </g>
      ) : null}
      <path
        d="M14 4.2C10.5 4.2 7.8 6.9 7.8 10.4V15.4L5.8 18.2C5.5 18.7 5.8 19.3 6.4 19.3H21.6C22.2 19.3 22.5 18.7 22.2 18.2L20.2 15.4V10.4C20.2 6.9 17.5 4.2 14 4.2Z"
        fill={filled ? color : 'none'}
        stroke={color}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="3.2" r="1.3" fill={color} />
      <path
        d="M11.6 20.4C12 21.6 12.9 22.4 14 22.4C15.1 22.4 16 21.6 16.4 20.4"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
};

export const CommentIcon: React.FC<{size: number; color: string; filled?: boolean}> = ({
  size,
  color,
  filled = false,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M21 6C21 4.9 20.1 4 19 4H5C3.9 4 3 4.9 3 6V16C3 17.1 3.9 18 5 18H17L21 22V6Z"
      fill={filled ? color : 'none'}
      stroke={color}
      strokeWidth="2"
      strokeLinejoin="round"
    />
    {!filled ? (
      <>
        <line x1="7" y1="9" x2="17" y2="9" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
        <line x1="7" y1="13" x2="14" y2="13" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      </>
    ) : null}
  </svg>
);

export const ShareIcon: React.FC<{size: number; color: string}> = ({size, color}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M14 5V9C7 10 4 14.5 3 19C5.5 15.8 9 14.3 14 14.3V18.4L21 11.7L14 5Z"
      fill={color}
    />
  </svg>
);

export const CheckmarkIcon: React.FC<{size: number; color: string; progress?: number}> = ({
  size,
  color,
  progress = 1,
}) => {
  const dashLen = 28;
  const p = clamp01(progress);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 12.5L9.8 17.2L19 7.8"
        stroke={color}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={dashLen}
        strokeDashoffset={dashLen * (1 - p)}
      />
    </svg>
  );
};

export const VerifiedBadge: React.FC<{size: number; color?: string}> = ({
  size,
  color = '#a1a1aa',
}) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <circle cx="10" cy="10" r="8.5" fill={color} />
    <path
      d="M6.4 10.2L8.9 12.6L13.8 7.5"
      stroke="#0f0f0f"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const CreatorHeart: React.FC<{size: number; color?: string}> = ({
  size,
  color = '#ff0033',
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 20.6L10.6 19.3C5.4 14.6 2 11.5 2 7.7C2 4.6 4.4 2.2 7.5 2.2C9.2 2.2 10.9 3 12 4.3C13.1 3 14.8 2.2 16.5 2.2C19.6 2.2 22 4.6 22 7.7C22 11.5 18.6 14.6 13.4 19.3L12 20.6Z"
      fill={color}
    />
  </svg>
);

export const StarIcon: React.FC<{size: number; color: string}> = ({size, color}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 2L14.9 8.6L22 9.3L16.6 14L18.2 21L12 17.3L5.8 21L7.4 14L2 9.3L9.1 8.6L12 2Z"
      fill={color}
    />
  </svg>
);

export const GamepadIcon: React.FC<{size: number; color: string}> = ({size, color}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M6.5 7H17.5C20 7 21.8 9.2 21.4 11.8L20.6 16.7C20.3 18.4 18.4 19.2 17 18.2L14.4 16.2H9.6L7 18.2C5.6 19.2 3.7 18.4 3.4 16.7L2.6 11.8C2.2 9.2 4 7 6.5 7Z"
      stroke={color}
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path d="M7.5 10.5V13.5M6 12H9" stroke={color} strokeWidth="2" strokeLinecap="round" />
    <circle cx="15.5" cy="11" r="1" fill={color} />
    <circle cx="17.5" cy="13" r="1" fill={color} />
  </svg>
);

export const BoltIcon: React.FC<{size: number; color: string}> = ({size, color}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M13 2L4.5 13.5H11.5L10.5 22L19.5 10.5H12.5L13 2Z" fill={color} />
  </svg>
);

export type SocialPlatformId =
  | 'instagram'
  | 'tiktok'
  | 'x'
  | 'youtube'
  | 'twitch'
  | 'discord'
  | 'facebook'
  | 'custom';

export function getPlatformDefaultColor(platform: string): string {
  switch (platform) {
    case 'instagram':
      return '#E1306C';
    case 'tiktok':
      return '#00F2EA';
    case 'x':
      return '#111111';
    case 'youtube':
      return '#FF0033';
    case 'twitch':
      return '#9146FF';
    case 'discord':
      return '#5865F2';
    case 'facebook':
      return '#1877F2';
    default:
      return '#4a4e8f';
  }
}

export const PlatformIcon: React.FC<{
  platform: string;
  size: number;
  color?: string;
  customIconSrc?: string | null;
}> = ({platform, size, color = '#ffffff', customIconSrc}) => {
  if (platform === 'custom' && customIconSrc) {
    return (
      <img
        src={customIconSrc}
        alt="Social icon"
        style={{width: size, height: size, objectFit: 'contain', borderRadius: size * 0.2}}
      />
    );
  }
  switch (platform) {
    case 'instagram':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="5" stroke={color} strokeWidth="2.1" />
          <circle cx="12" cy="12" r="4" stroke={color} strokeWidth="2.1" />
          <circle cx="17.2" cy="6.8" r="1.2" fill={color} />
        </svg>
      );
    case 'tiktok':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M15.5 3V14.2C15.5 16.6 13.6 18.5 11.2 18.5C8.8 18.5 7 16.6 7 14.3C7 12.1 8.7 10.3 10.8 10.1"
            stroke={color}
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M15.5 4.2C16.5 6.3 18.3 7.6 20.5 7.8"
            stroke={color}
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'x':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M4.5 4L10.6 12.4L4.2 20H6.6L11.7 13.9L16.2 20H20L13.5 11.1L19.5 4H17.1L12.4 9.6L8.3 4H4.5Z"
            fill={color}
          />
        </svg>
      );
    case 'youtube':
      return <YTPlayIcon size={size} color={color} playColor="#0f0f0f" />;
    case 'twitch':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4.5 3H20.5V14L16.5 18H12.5L9.5 21V18H4.5V3Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
          <line x1="11" y1="8" x2="11" y2="13" stroke={color} strokeWidth="2" strokeLinecap="round" />
          <line x1="15.5" y1="8" x2="15.5" y2="13" stroke={color} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'discord':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M5.5 7.2C7.4 6 9.2 5.6 12 5.6C14.8 5.6 16.6 6 18.5 7.2C19.8 9.8 20.4 13.2 20 16.5C18.3 17.8 16.6 18.4 14.8 18.7L13.8 17C14.7 16.7 15.5 16.2 16.2 15.6C13.6 16.8 10.4 16.8 7.8 15.6C8.5 16.2 9.3 16.7 10.2 17L9.2 18.7C7.4 18.4 5.7 17.8 4 16.5C3.6 13.2 4.2 9.8 5.5 7.2Z"
            stroke={color}
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <circle cx="9.4" cy="12" r="1.3" fill={color} />
          <circle cx="14.6" cy="12" r="1.3" fill={color} />
        </svg>
      );
    case 'facebook':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M14.2 21V13.1H16.9L17.3 9.9H14.2V7.9C14.2 7 14.5 6.3 15.8 6.3H17.4V3.4C17.1 3.4 16 3.3 14.8 3.3C12.2 3.3 10.5 4.9 10.5 7.7V9.9H7.8V13.1H10.5V21H14.2Z"
            fill={color}
          />
        </svg>
      );
    default:
      return <StarIcon size={size} color={color} />;
  }
};

export interface YTCursorProps {
  styleType: 'pointer' | 'hand' | 'pixel' | 'none' | string;
  xPx: number;
  yPx: number;
  clickStrength: number; // 0..1 peak at click instant
  opacity: number;
  size: number;
  rippleColor?: string;
  showRipple?: boolean;
  rippleProgress?: number; // 0..1
}

export const YTCursor: React.FC<YTCursorProps> = ({
  styleType,
  xPx,
  yPx,
  clickStrength,
  opacity,
  size,
  rippleColor = '#ffffff',
  showRipple = false,
  rippleProgress = 0,
}) => {
  if (styleType === 'none' || opacity <= 0.01) return null;
  const pressScale = 1 - clamp01(clickStrength) * 0.22;

  return (
    <div
      style={{
        position: 'absolute',
        left: xPx,
        top: yPx,
        opacity: clamp01(opacity),
        pointerEvents: 'none',
        zIndex: 20,
      }}
    >
      {showRipple && rippleProgress > 0 && rippleProgress < 1 ? (
        <div
          style={{
            position: 'absolute',
            left: -size * 0.9,
            top: -size * 0.9,
            width: size * 1.8,
            height: size * 1.8,
            borderRadius: '9999px',
            border: `${Math.max(1.5, size * 0.09)}px solid ${rippleColor}`,
            transform: `scale(${0.2 + rippleProgress * 1.35})`,
            opacity: clamp01((1 - rippleProgress) * 0.85),
          }}
        />
      ) : null}

      <div
        style={{
          transform: `translate(-18%, -10%) scale(${pressScale})`,
          transformOrigin: 'top left',
          filter: 'drop-shadow(0 3px 6px rgba(0,0,0,0.45))',
        }}
      >
        {styleType === 'pixel' ? (
          <svg
            width={size}
            height={size}
            viewBox="0 0 16 16"
            shapeRendering="crispEdges"
            aria-hidden="true"
          >
            <path d="M2 1H4V2H5V3H6V4H7V5H8V6H9V7H10V8H11V9H12V11H9V14H7V11H5V12H2V1Z" fill="#000000" />
            <path d="M3 2H4V3H5V4H6V5H7V6H8V7H9V8H10V10H8V13H7V10H5V11H3V2Z" fill="#ffffff" />
          </svg>
        ) : styleType === 'hand' ? (
          <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <path
              d="M11 4.5C11 3.4 11.9 2.5 13 2.5C14.1 2.5 15 3.4 15 4.5V12.5H16.3C17.4 12.5 18.2 13.3 18.3 14.3H19.4C20.5 14.3 21.3 15.1 21.4 16.1H22.2C23.2 16.1 24 16.9 24 17.9V20.5C24 23.5 21.5 26 18.5 26H13.5C10.9 26 8.6 24.4 7.7 22L5.6 16.7C5.1 15.5 5.9 14.2 7.2 14.2C8.1 14.2 8.9 14.7 9.3 15.5L11 18.2V4.5Z"
              fill="#ffffff"
              stroke="#111111"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <path
              d="M5 3L22 14.2L14 15.8L18.2 23.5L15.4 25L11.2 17.2L5.8 22.2L5 3Z"
              fill="#ffffff"
              stroke="#111111"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
    </div>
  );
};

export interface SeededParticlesProps {
  progress: number; // 0..1 active particle timeline
  count: number;
  seed?: number;
  mode?: 'burst' | 'confetti' | 'pixel';
  colors: string[];
  spreadPx: number;
  gravityPx?: number;
  baseSize?: number;
  originX?: string;
  originY?: string;
}

export const SeededParticles: React.FC<SeededParticlesProps> = ({
  progress,
  count,
  seed = 17,
  mode = 'burst',
  colors,
  spreadPx,
  gravityPx = 40,
  baseSize = 7,
  originX = '50%',
  originY = '50%',
}) => {
  const p = clamp01(progress);
  if (p <= 0.005 || p >= 0.995 || count <= 0) return null;

  const safeCount = Math.min(80, Math.max(1, Math.round(count)));
  const items = [];
  for (let i = 0; i < safeCount; i += 1) {
    const r1 = seededNoise1D(seed + i * 3.17);
    const r2 = seededNoise1D(seed + i * 7.43 + 11);
    const r3 = seededNoise1D(seed + i * 13.91 + 29);
    const angle = r1 * Math.PI * 2;
    const dist = (0.38 + r2 * 0.68) * spreadPx;
    const easedP = 1 - Math.pow(1 - p, 2);
    const dx = Math.cos(angle) * dist * easedP;
    const dy =
      mode === 'confetti'
        ? (Math.sin(angle) * dist * 0.65 - spreadPx * 0.45) * easedP + gravityPx * p * p
        : Math.sin(angle) * dist * easedP + gravityPx * 0.25 * p * p;

    const fade = p < 0.15 ? p / 0.15 : clamp01(1 - (p - 0.35) / 0.65);
    const size = Math.max(3, baseSize * (0.65 + r3 * 0.7));
    const color = colors[i % Math.max(1, colors.length)] ?? '#ff0033';
    const rot = (r1 - 0.5) * 360 * p * 1.4;
    const shapeType = mode === 'confetti' ? i % 3 : mode === 'pixel' ? 0 : 1;

    items.push(
      <div
        key={i}
        style={{
          position: 'absolute',
          left: originX,
          top: originY,
          width: shapeType === 0 && mode === 'confetti' ? size * 1.45 : size,
          height: shapeType === 0 && mode === 'confetti' ? size * 0.7 : size,
          backgroundColor: shapeType === 2 ? 'transparent' : color,
          borderRadius: shapeType === 1 ? '9999px' : mode === 'pixel' ? '0px' : '2px',
          borderLeft: shapeType === 2 ? `${size * 0.55}px solid transparent` : undefined,
          borderRight: shapeType === 2 ? `${size * 0.55}px solid transparent` : undefined,
          borderBottom: shapeType === 2 ? `${size * 0.95}px solid ${color}` : undefined,
          transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(${0.6 + fade * 0.4})`,
          opacity: fade,
          pointerEvents: 'none',
        }}
      />,
    );
  }
  return <>{items}</>;
};

export function buildHandDrawnPath(
  kind: 'underline' | 'circle' | 'arrow',
  width: number,
  height: number,
  roughness: number,
  seed = 5,
): {d: string; length: number} {
  const jitter = (idx: number, amp: number) => (seededNoise1D(seed * 19 + idx * 5.7) - 0.5) * 2 * amp * roughness;

  if (kind === 'circle') {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const rx = width * 0.46;
    const ry = height * 0.44;
    const steps = 16;
    const pts: Array<{x: number; y: number}> = [];
    for (let i = 0; i <= steps; i += 1) {
      const a = (i / steps) * Math.PI * 2 - Math.PI * 0.4;
      const rScale = 1 + (jitter(i, 0.08));
      pts.push({
        x: cx + Math.cos(a) * rx * rScale,
        y: cy + Math.sin(a) * ry * rScale,
      });
    }
    const d = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
    return {d, length: Math.PI * (rx + ry) * 1.15};
  }

  if (kind === 'arrow') {
    const x1 = width * 0.08;
    const y1 = height * 0.72 + jitter(1, 8);
    const cx = width * 0.48;
    const cy = height * 0.14 + jitter(2, 8);
    const x2 = width * 0.88;
    const y2 = height * 0.54;
    const head1x = x2 - width * 0.15;
    const head1y = y2 - height * 0.24;
    const head2x = x2 - width * 0.16;
    const head2y = y2 + height * 0.18;
    const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)} M ${head1x.toFixed(1)} ${head1y.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${head2x.toFixed(1)} ${head2y.toFixed(1)}`;
    return {d, length: width * 1.45};
  }

  // underline
  const yBase = height * 0.65;
  const xStart = width * 0.04;
  const xEnd = width * 0.96;
  const m1x = width * 0.34;
  const m1y = yBase + jitter(3, 7) - 3;
  const m2x = width * 0.68;
  const m2y = yBase + jitter(4, 7) + 3;
  const d = `M ${xStart.toFixed(1)} ${yBase.toFixed(1)} C ${m1x.toFixed(1)} ${m1y.toFixed(1)} ${m2x.toFixed(1)} ${m2y.toFixed(1)} ${xEnd.toFixed(1)} ${(yBase + jitter(5, 5)).toFixed(1)}`;
  return {d, length: width * 1.1};
}

export const AvatarCircle: React.FC<{
  size: number;
  src?: string | null;
  label: string;
  accentColor: string;
  borderColor?: string;
  borderWidth?: number;
}> = ({size, src, label, accentColor, borderColor = '#ffffff', borderWidth = 2}) => {
  const initial = (label.trim().charAt(0) || 'Y').toUpperCase();
  return (
    <div
      style={{
        width: size,
        height: size,
        minWidth: size,
        minHeight: size,
        aspectRatio: '1 / 1',
        borderRadius: '9999px',
        overflow: 'hidden',
        flexShrink: 0,
        border: borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : undefined,
        background: src
          ? '#18181b'
          : `linear-gradient(135deg, ${accentColor} 0%, #6366f1 100%)`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#ffffff',
        fontWeight: 800,
        fontSize: Math.max(11, size * 0.44),
      }}
    >
      {src ? (
        <img
          src={src}
          alt={label}
          style={{width: '100%', height: '100%', objectFit: 'cover', display: 'block'}}
        />
      ) : (
        <span>{initial}</span>
      )}
    </div>
  );
};

export const ThumbnailBox: React.FC<{
  width: number;
  height: number;
  src?: string | null;
  accentColor: string;
  durationBadge?: string;
  showPlayBadge?: boolean;
  cornerRadius?: number;
  zoomScale?: number;
}> = ({
  width,
  height,
  src,
  accentColor,
  durationBadge,
  showPlayBadge = true,
  cornerRadius = 10,
  zoomScale = 1,
}) => (
  <div
    style={{
      position: 'relative',
      width,
      height,
      flexShrink: 0,
      borderRadius: cornerRadius,
      overflow: 'hidden',
      background: '#111827',
    }}
  >
    <div
      style={{
        position: 'absolute',
        inset: 0,
        transform: `scale(${clamp(zoomScale, 1, 1.4)})`,
      }}
    >
      {src ? (
        <img
          src={src}
          alt="Video thumbnail"
          style={{width: '100%', height: '100%', objectFit: 'cover', display: 'block'}}
        />
      ) : (
        <svg width="100%" height="100%" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="ytThumbSky" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1e1b4b" />
              <stop offset="55%" stopColor="#312e81" />
              <stop offset="100%" stopColor={accentColor} />
            </linearGradient>
          </defs>
          <rect width="320" height="180" fill="url(#ytThumbSky)" />
          <circle cx="250" cy="48" r="24" fill="#fef08a" opacity="0.85" />
          <path d="M0 140L72 86L146 132L224 72L320 138V180H0Z" fill="#0f172a" opacity="0.72" />
          <path d="M0 156L96 112L188 150L265 110L320 152V180H0Z" fill="#020617" opacity="0.88" />
        </svg>
      )}
    </div>

    {showPlayBadge ? (
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          transform: 'translate(-50%, -50%)',
          width: Math.max(24, Math.min(width, height) * 0.34),
          height: Math.max(24, Math.min(width, height) * 0.34),
          borderRadius: '9999px',
          background: 'rgba(15, 15, 15, 0.78)',
          border: '1.5px solid rgba(255,255,255,0.4)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg width="44%" height="44%" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M4.5 3L13 8L4.5 13V3Z" fill="#ffffff" />
        </svg>
      </div>
    ) : null}

    {durationBadge ? (
      <div
        style={{
          position: 'absolute',
          right: Math.max(6, width * 0.04),
          bottom: Math.max(6, height * 0.05),
          padding: '2px 6px',
          borderRadius: 4,
          background: 'rgba(10, 10, 10, 0.86)',
          color: '#ffffff',
          fontSize: Math.max(9, height * 0.11),
          fontWeight: 700,
          fontFamily: 'ui-monospace, monospace',
          lineHeight: 1.2,
        }}
      >
        {durationBadge}
      </div>
    ) : null}
  </div>
);
