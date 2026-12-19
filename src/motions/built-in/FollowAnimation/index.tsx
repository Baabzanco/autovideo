import type {FC} from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';

export interface FollowAnimationProps {
  handle?: string;
  actionText?: string;
  followedText?: string;
  accentColor?: string;
}

export const FollowAnimation: FC<FollowAnimationProps> = ({
  handle = '@studio_creator',
  actionText = 'Follow',
  followedText = 'Following',
  accentColor = '#8b5cf6',
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height, durationInFrames} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const enter = spring({frame, fps, config: {damping: 15, stiffness: 185}});
  const switchFrame = Math.round(durationInFrames * 0.45);
  const exitEnd = Math.max(1, durationInFrames);
  const exitStart = Math.max(0, Math.min(exitEnd - 1, durationInFrames - Math.round(fps * 0.35)));
  const exit = interpolate(frame, [exitStart, exitEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const isFollowed = frame >= switchFrame;
  const opacity = Math.min(interpolate(enter, [0, 1], [0, 1]), interpolate(exit, [0, 1], [1, 0]));

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        paddingBottom: 78 * unit,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          opacity,
          transform: `translateY(${(1 - enter) * 34 * unit}px)`,
          backgroundColor: '#111318',
          border: '1.5px solid rgba(255,255,255,0.14)',
          borderRadius: 9999,
          padding: `${12 * unit}px ${16 * unit}px ${12 * unit}px ${26 * unit}px`,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 20 * unit,
          boxShadow: `0 ${18 * unit}px ${44 * unit}px rgba(0,0,0,0.45)`,
        }}
      >
        <span style={{color: '#f8fafc', fontSize: 26 * unit, fontWeight: 600}}>
          {handle}
        </span>
        <span
          style={{
            backgroundColor: isFollowed ? '#27272a' : accentColor,
            color: '#ffffff',
            borderRadius: 9999,
            padding: `${10 * unit}px ${24 * unit}px`,
            fontSize: 24 * unit,
            fontWeight: 700,
          }}
        >
          {isFollowed ? followedText : actionText}
        </span>
      </div>
    </AbsoluteFill>
  );
};

export default FollowAnimation;
