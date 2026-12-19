import type {FC} from 'react';
import {AbsoluteFill, Img, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';

export interface LogoRevealProps {
  brandName?: string;
  tagline?: string;
  logoUrl?: string;
  accentColor?: string;
}

export const LogoReveal: FC<LogoRevealProps> = ({
  brandName = 'AutoVideo Studio',
  tagline = 'Motion Engine',
  logoUrl = '',
  accentColor = '#3b82f6',
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height, durationInFrames} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const badgeSpring = spring({frame, fps, config: {damping: 14, stiffness: 160}});
  const textSpring = spring({
    frame: Math.max(0, frame - Math.round(fps * 0.2)),
    fps,
    config: {damping: 16, stiffness: 150},
  });

  const exitEnd = Math.max(1, durationInFrames);
  const exitStart = Math.max(0, Math.min(exitEnd - 1, durationInFrames - Math.round(fps * 0.4)));
  const exit = interpolate(frame, [exitStart, exitEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const opacity = Math.min(
    interpolate(badgeSpring, [0, 1], [0, 1]),
    interpolate(exit, [0, 1], [1, 0]),
  );

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 18 * unit,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          opacity,
          transform: `scale(${interpolate(badgeSpring, [0, 1], [0.65, 1])})`,
          width: 112 * unit,
          height: 112 * unit,
          borderRadius: 24 * unit,
          backgroundColor: accentColor,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          boxShadow: `0 ${20 * unit}px ${56 * unit}px rgba(0,0,0,0.45)`,
        }}
      >
        {logoUrl.trim() ? (
          <Img
            src={logoUrl}
            style={{width: '100%', height: '100%', objectFit: 'cover'}}
          />
        ) : (
          <span
            style={{
              color: '#ffffff',
              fontSize: 44 * unit,
              fontWeight: 800,
              letterSpacing: '-0.02em',
            }}
          >
            {brandName.slice(0, 2).toUpperCase()}
          </span>
        )}
      </div>

      <div
        style={{
          opacity: Math.min(interpolate(textSpring, [0, 1], [0, 1]), interpolate(exit, [0, 1], [1, 0])),
          transform: `translateY(${(1 - textSpring) * 20 * unit}px)`,
          textAlign: 'center',
        }}
      >
        <div style={{color: '#f8fafc', fontSize: 48 * unit, fontWeight: 700}}>{brandName}</div>
        {tagline ? (
          <div style={{color: '#94a3b8', fontSize: 22 * unit, marginTop: 6 * unit}}>
            {tagline}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

export default LogoReveal;
