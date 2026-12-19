import type {FC} from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';

export interface LikeAnimationProps {
  label?: string;
  heartColor?: string;
  backgroundColor?: string;
  showCount?: boolean;
  countValue?: number;
}

export const LikeAnimation: FC<LikeAnimationProps> = ({
  label = 'Liked',
  heartColor = '#f43f5e',
  backgroundColor = '#18181b',
  showCount = true,
  countValue = 1,
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height, durationInFrames} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const enter = spring({frame, fps, config: {damping: 12, stiffness: 210}});
  const popFrame = Math.round(durationInFrames * 0.28);
  const pop = spring({
    frame: Math.max(0, frame - popFrame),
    fps,
    config: {damping: 10, stiffness: 260},
  });
  const exitEnd = Math.max(1, durationInFrames);
  const exitStart = Math.max(0, Math.min(exitEnd - 1, durationInFrames - Math.round(fps * 0.35)));
  const exit = interpolate(frame, [exitStart, exitEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const heartScale = frame >= popFrame ? interpolate(pop, [0, 0.4, 1], [0.8, 1.35, 1]) : 1;
  const opacity = Math.min(interpolate(enter, [0, 1], [0, 1]), interpolate(exit, [0, 1], [1, 0]));

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          opacity,
          transform: `scale(${interpolate(enter, [0, 1], [0.7, 1]) * interpolate(exit, [0, 1], [1, 0.85])})`,
          backgroundColor,
          border: '2px solid rgba(255,255,255,0.12)',
          borderRadius: 16 * unit,
          padding: `${18 * unit}px ${32 * unit}px`,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 16 * unit,
          boxShadow: `0 ${18 * unit}px ${44 * unit}px rgba(0,0,0,0.45)`,
        }}
      >
        <svg
          width={44 * unit}
          height={44 * unit}
          viewBox="0 0 24 24"
          fill={frame >= popFrame ? heartColor : 'none'}
          stroke={heartColor}
          strokeWidth="2"
          style={{transform: `scale(${heartScale})`}}
          aria-hidden="true"
        >
          <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
        </svg>
        <span style={{color: '#f8fafc', fontSize: 30 * unit, fontWeight: 700}}>
          {label}
          {showCount && frame >= popFrame ? ` +${countValue}` : ''}
        </span>
      </div>
    </AbsoluteFill>
  );
};

export default LikeAnimation;
