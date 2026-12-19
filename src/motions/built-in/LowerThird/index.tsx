import type {FC} from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';

export interface LowerThirdProps {
  title?: string;
  role?: string;
  accentColor?: string;
  panelColor?: string;
}

export const LowerThird: FC<LowerThirdProps> = ({
  title = 'Alex Rivera',
  role = 'Creative Director',
  accentColor = '#3b82f6',
  panelColor = '#0f172a',
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height, durationInFrames} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const enter = spring({frame, fps, config: {damping: 16, stiffness: 175}});
  const exitEnd = Math.max(1, durationInFrames);
  const exitStart = Math.max(0, Math.min(exitEnd - 1, durationInFrames - Math.round(fps * 0.4)));
  const exit = interpolate(frame, [exitStart, exitEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const translateX = interpolate(enter, [0, 1], [-80 * unit, 0]) - exit * 80 * unit;
  const opacity = Math.min(interpolate(enter, [0, 1], [0, 1]), interpolate(exit, [0, 1], [1, 0]));

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'flex-end',
        padding: 72 * unit,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          opacity,
          transform: `translateX(${translateX}px)`,
          backgroundColor: panelColor,
          borderRadius: 10 * unit,
          padding: `${16 * unit}px ${28 * unit}px`,
          border: '1px solid rgba(255,255,255,0.14)',
          display: 'flex',
          alignItems: 'center',
          gap: 18 * unit,
          boxShadow: `0 ${16 * unit}px ${40 * unit}px rgba(0,0,0,0.45)`,
        }}
      >
        <div
          style={{
            width: 6 * unit,
            height: 54 * unit,
            borderRadius: 3 * unit,
            backgroundColor: accentColor,
          }}
        />
        <div style={{display: 'flex', flexDirection: 'column', gap: 4 * unit}}>
          <span style={{color: '#f8fafc', fontSize: 32 * unit, fontWeight: 700, lineHeight: 1.15}}>
            {title}
          </span>
          <span style={{color: '#94a3b8', fontSize: 20 * unit, fontWeight: 500}}>
            {role}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

export default LowerThird;
