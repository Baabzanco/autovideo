import type {FC} from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';

export interface TextRevealProps {
  headline?: string;
  subtitle?: string;
  textColor?: string;
  accentColor?: string;
  styleVariant?: 'slide-up' | 'wipe';
}

export const TextReveal: FC<TextRevealProps> = ({
  headline = 'Key Takeaway',
  subtitle = 'Synchronized motion graphics overlay',
  textColor = '#f8fafc',
  accentColor = '#3b82f6',
  styleVariant = 'slide-up',
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height, durationInFrames} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const enter = spring({frame, fps, config: {damping: 16, stiffness: 170}});
  const exitEnd = Math.max(1, durationInFrames);
  const exitStart = Math.max(0, Math.min(exitEnd - 1, durationInFrames - Math.round(fps * 0.35)));
  const exit = interpolate(frame, [exitStart, exitEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const opacity = Math.min(interpolate(enter, [0, 1], [0, 1]), interpolate(exit, [0, 1], [1, 0]));
  const clipRight = styleVariant === 'wipe' ? interpolate(enter, [0, 1], [100, 0]) : 0;

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 72 * unit,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          opacity,
          clipPath: styleVariant === 'wipe' ? `inset(0 ${clipRight}% 0 0)` : undefined,
          transform:
            styleVariant === 'slide-up'
              ? `translateY(${(1 - enter) * 44 * unit}px)`
              : undefined,
          textAlign: 'center',
        }}
      >
        <div
          style={{
            height: 4 * unit,
            width: `${interpolate(enter, [0, 1], [0, 120]) * unit}px`,
            backgroundColor: accentColor,
            margin: `0 auto ${18 * unit}px`,
            borderRadius: 2 * unit,
          }}
        />
        <div style={{color: textColor, fontSize: 64 * unit, fontWeight: 700, lineHeight: 1.1}}>
          {headline}
        </div>
        {subtitle ? (
          <div style={{color: '#cbd5e1', fontSize: 28 * unit, marginTop: 14 * unit}}>
            {subtitle}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

export default TextReveal;
