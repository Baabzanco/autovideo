import type {FC} from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';

export interface ProgressBarProps {
  fillColor?: string;
  trackColor?: string;
  heightPx?: number;
  position?: 'bottom' | 'top';
  showPercent?: boolean;
}

export const ProgressBar: FC<ProgressBarProps> = ({
  fillColor = '#3b82f6',
  trackColor = 'rgba(255,255,255,0.16)',
  heightPx = 10,
  position = 'bottom',
  showPercent = false,
}) => {
  const frame = useCurrentFrame();
  const {width, height, durationInFrames} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const progress = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: position === 'top' ? 'flex-start' : 'flex-end',
        pointerEvents: 'none',
      }}
    >
      {showPercent ? (
        <div
          style={{
            alignSelf: 'flex-end',
            padding: `${8 * unit}px ${18 * unit}px`,
            color: '#f8fafc',
            fontSize: 20 * unit,
            fontWeight: 600,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {Math.round(progress)}%
        </div>
      ) : null}
      <div
        style={{
          width: '100%',
          height: Math.max(2, heightPx) * unit,
          backgroundColor: trackColor,
        }}
      >
        <div
          style={{
            width: `${progress}%`,
            height: '100%',
            backgroundColor: fillColor,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};

export default ProgressBar;
