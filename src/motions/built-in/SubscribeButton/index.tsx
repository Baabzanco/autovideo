import type {FC} from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';

export interface SubscribeButtonProps {
  label?: string;
  subscribedLabel?: string;
  accentColor?: string;
  textColor?: string;
  position?: 'bottom-center' | 'bottom-left' | 'bottom-right' | 'center';
}

export const SubscribeButton: FC<SubscribeButtonProps> = ({
  label = 'Subscribe',
  subscribedLabel = 'Subscribed',
  accentColor = '#ef4444',
  textColor = '#ffffff',
  position = 'bottom-center',
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height, durationInFrames} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const enter = spring({
    frame,
    fps,
    config: {damping: 14, stiffness: 180},
  });

  const clickFrame = Math.round(durationInFrames * 0.42);
  const exitEnd = Math.max(1, durationInFrames);
  const exitStart = Math.max(0, Math.min(exitEnd - 1, durationInFrames - Math.round(fps * 0.4)));

  const exitProgress = interpolate(frame, [exitStart, exitEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const isClicked = frame >= clickFrame;
  const clickPulse = spring({
    frame: Math.max(0, frame - clickFrame),
    fps,
    config: {damping: 12, stiffness: 260},
  });

  const scale =
    (isClicked ? interpolate(clickPulse, [0, 0.5, 1], [0.92, 1.06, 1]) : 1) *
    interpolate(enter, [0, 1], [0.7, 1]) *
    interpolate(exitProgress, [0, 1], [1, 0.85]);

  const opacity = Math.min(
    interpolate(enter, [0, 1], [0, 1]),
    interpolate(exitProgress, [0, 1], [1, 0]),
  );

  const alignStyles =
    position === 'center'
      ? {alignItems: 'center', justifyContent: 'center'}
      : position === 'bottom-left'
        ? {alignItems: 'flex-start', justifyContent: 'flex-end', padding: `${72 * unit}px`}
        : position === 'bottom-right'
          ? {alignItems: 'flex-end', justifyContent: 'flex-end', padding: `${72 * unit}px`}
          : {alignItems: 'center', justifyContent: 'flex-end', paddingBottom: `${84 * unit}px`};

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        flexDirection: 'column',
        ...alignStyles,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          opacity,
          transform: `translateY(${(1 - enter) * 40 * unit}px) scale(${scale})`,
          backgroundColor: isClicked ? '#27272a' : accentColor,
          color: textColor,
          border: `2px solid ${isClicked ? '#52525b' : 'transparent'}`,
          borderRadius: 12 * unit,
          padding: `${18 * unit}px ${38 * unit}px`,
          fontSize: 34 * unit,
          fontWeight: 700,
          letterSpacing: '0.02em',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 14 * unit,
          boxShadow: `0 ${16 * unit}px ${40 * unit}px rgba(0,0,0,0.45)`,
        }}
      >
        <span>{isClicked ? subscribedLabel : label}</span>
      </div>
    </AbsoluteFill>
  );
};

export default SubscribeButton;
