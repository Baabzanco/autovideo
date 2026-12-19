import type {FC} from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import bellChimeAudio from './assets/bell-chime.wav';

export interface NotificationBellProps {
  badgeText?: string;
  bellColor?: string;
  accentColor?: string;
  enableSound?: boolean;
  soundVolume?: number;
}

export const NotificationBell: FC<NotificationBellProps> = ({
  badgeText = 'Notifications On',
  bellColor = '#facc15',
  accentColor = '#18181b',
  enableSound = true,
  soundVolume = 0.8,
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height, durationInFrames} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const enter = spring({frame, fps, config: {damping: 14, stiffness: 180}});
  const ringFrame = Math.min(
    Math.max(0, durationInFrames - 1),
    Math.max(1, Math.round(durationInFrames * 0.25)),
  );
  const exitEnd = Math.max(1, durationInFrames);
  const exitStart = Math.max(
    0,
    Math.min(exitEnd - 1, durationInFrames - Math.round(fps * 0.35)),
  );

  const exitProgress = interpolate(frame, [exitStart, exitEnd], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const ringElapsed = Math.max(0, frame - ringFrame);
  const ringSwing =
    frame >= ringFrame
      ? Math.sin(ringElapsed * 0.85) * Math.exp(-ringElapsed * 0.14) * 24
      : 0;

  const ringBurst = spring({
    frame: ringElapsed,
    fps,
    config: {damping: 12, stiffness: 200},
  });

  const opacity = Math.min(
    interpolate(enter, [0, 1], [0, 1]),
    interpolate(exitProgress, [0, 1], [1, 0]),
  );

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        paddingBottom: 92 * unit,
        pointerEvents: 'none',
      }}
    >
      {enableSound ? (
        <Sequence from={ringFrame}>
          <Audio src={bellChimeAudio} volume={Math.max(0, Math.min(1, soundVolume))} />
        </Sequence>
      ) : null}

      <div
        style={{
          opacity,
          transform: `translateY(${(1 - enter) * 32 * unit}px) scale(${interpolate(exitProgress, [0, 1], [1, 0.9])})`,
          backgroundColor: accentColor,
          border: `2px solid rgba(255,255,255,0.12)`,
          borderRadius: 14 * unit,
          padding: `${16 * unit}px ${28 * unit}px`,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 16 * unit,
          boxShadow: `0 ${16 * unit}px ${40 * unit}px rgba(0,0,0,0.45)`,
        }}
      >
        <div
          style={{
            position: 'relative',
            width: 48 * unit,
            height: 48 * unit,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transform: `rotate(${ringSwing}deg)`,
            transformOrigin: 'top center',
          }}
        >
          <svg
            width={40 * unit}
            height={40 * unit}
            viewBox="0 0 24 24"
            fill={bellColor}
            aria-hidden="true"
          >
            <path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z" />
          </svg>
          {frame >= ringFrame ? (
            <span
              style={{
                position: 'absolute',
                inset: -6 * unit,
                borderRadius: '9999px',
                border: `2px solid ${bellColor}`,
                opacity: interpolate(ringBurst, [0, 1], [0.85, 0]),
                transform: `scale(${interpolate(ringBurst, [0, 1], [0.75, 1.45])})`,
              }}
            />
          ) : null}
        </div>
        <span
          style={{
            color: '#f8fafc',
            fontSize: 28 * unit,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          {badgeText}
        </span>
      </div>
    </AbsoluteFill>
  );
};

export default NotificationBell;
