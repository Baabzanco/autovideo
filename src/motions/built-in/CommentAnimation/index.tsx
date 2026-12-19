import type {FC} from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';

export interface CommentAnimationProps {
  author?: string;
  message?: string;
  accentColor?: string;
  cardColor?: string;
}

export const CommentAnimation: FC<CommentAnimationProps> = ({
  author = '@viewer',
  message = 'Great breakdown! Drop part 2 next.',
  accentColor = '#3b82f6',
  cardColor = '#111827',
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height, durationInFrames} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const enter = spring({frame, fps, config: {damping: 16, stiffness: 170}});
  const exitEnd = Math.max(1, durationInFrames);
  const exitStart = Math.max(0, Math.min(exitEnd - 1, durationInFrames - Math.round(fps * 0.4)));
  const exit = interpolate(frame, [exitStart, exitEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const typeStart = Math.min(6, Math.max(0, exitEnd - 2));
  const typeEnd = Math.max(typeStart + 1, Math.round(durationInFrames * 0.55));
  const typedChars = Math.floor(
    interpolate(frame, [typeStart, typeEnd], [0, message.length], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    }),
  );

  const opacity = Math.min(interpolate(enter, [0, 1], [0, 1]), interpolate(exit, [0, 1], [1, 0]));

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'flex-end',
        padding: 64 * unit,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          opacity,
          transform: `translateY(${(1 - enter) * 36 * unit}px)`,
          maxWidth: 680 * unit,
          backgroundColor: cardColor,
          border: `1.5px solid rgba(255,255,255,0.14)`,
          borderRadius: 16 * unit,
          padding: `${20 * unit}px ${26 * unit}px`,
          display: 'flex',
          flexDirection: 'column',
          gap: 8 * unit,
          boxShadow: `0 ${20 * unit}px ${48 * unit}px rgba(0,0,0,0.48)`,
        }}
      >
        <div style={{display: 'flex', alignItems: 'center', gap: 10 * unit}}>
          <span
            style={{
              width: 10 * unit,
              height: 10 * unit,
              borderRadius: '9999px',
              backgroundColor: accentColor,
            }}
          />
          <span style={{color: '#93c5fd', fontSize: 22 * unit, fontWeight: 600}}>
            {author}
          </span>
        </div>
        <div style={{color: '#f8fafc', fontSize: 28 * unit, fontWeight: 500, lineHeight: 1.35}}>
          {message.slice(0, typedChars)}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export default CommentAnimation;
