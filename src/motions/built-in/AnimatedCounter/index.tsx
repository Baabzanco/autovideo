import type {FC} from 'react';
import {AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';

export interface AnimatedCounterProps {
  label?: string;
  startValue?: number;
  endValue?: number;
  prefix?: string;
  suffix?: string;
  accentColor?: string;
}

export const AnimatedCounter: FC<AnimatedCounterProps> = ({
  label = 'Active Subscribers',
  startValue = 0,
  endValue = 10000,
  prefix = '',
  suffix = '+',
  accentColor = '#38bdf8',
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height, durationInFrames} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const countEndFrame = Math.max(1, Math.min(durationInFrames, Math.round(durationInFrames * 0.7)));
  const exitEnd = Math.max(1, durationInFrames);
  const exitStart = Math.max(0, Math.min(exitEnd - 1, durationInFrames - Math.round(fps * 0.3)));

  const value = Math.round(
    interpolate(frame, [0, countEndFrame], [startValue, endValue], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
      easing: Easing.out(Easing.cubic),
    }),
  );

  const fadeIn = interpolate(frame, [0, Math.max(1, Math.round(fps * 0.25))], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const fadeOut = interpolate(frame, [exitStart, exitEnd], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          opacity: Math.min(fadeIn, fadeOut),
          backgroundColor: 'rgba(15, 23, 42, 0.88)',
          border: '1.5px solid rgba(255,255,255,0.12)',
          borderRadius: 18 * unit,
          padding: `${28 * unit}px ${48 * unit}px`,
          textAlign: 'center',
          boxShadow: `0 ${20 * unit}px ${50 * unit}px rgba(0,0,0,0.45)`,
        }}
      >
        <div
          style={{
            color: accentColor,
            fontSize: 78 * unit,
            fontWeight: 800,
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 1.05,
          }}
        >
          {prefix}
          {value.toLocaleString('en-US')}
          {suffix}
        </div>
        {label ? (
          <div style={{color: '#cbd5e1', fontSize: 24 * unit, fontWeight: 500, marginTop: 10 * unit}}>
            {label}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

export default AnimatedCounter;
