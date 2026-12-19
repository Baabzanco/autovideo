import type {CSSProperties, FC} from 'react';
import {AbsoluteFill, interpolate, Video} from 'remotion';
import type {VideoClip} from '../../types/timeline';

export interface VideoClipLayerProps {
  src: string;
  clip: VideoClip;
  durationInFrames: number;
  trackMuted?: boolean;
}

export function computeEnvelopeVolume(
  localFrame: number,
  durationInFrames: number,
  baseVolume: number,
  fadeInFrames: number,
  fadeOutFrames: number,
  muted: boolean,
): number {
  if (muted || baseVolume <= 0) return 0;

  let gain = 1;
  if (fadeInFrames > 0) {
    gain *= interpolate(localFrame, [0, fadeInFrames], [0, 1], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
  }
  if (fadeOutFrames > 0 && durationInFrames > fadeOutFrames) {
    gain *= interpolate(
      localFrame,
      [durationInFrames - fadeOutFrames, durationInFrames],
      [1, 0],
      {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      },
    );
  } else if (fadeOutFrames > 0 && durationInFrames > 0) {
    gain *= interpolate(localFrame, [0, durationInFrames], [1, 0], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    });
  }

  return Math.max(0, Math.min(2, baseVolume * gain));
}

export const VideoClipLayer: FC<VideoClipLayerProps> = ({
  src,
  clip,
  durationInFrames,
  trackMuted = false,
}) => {
  const isMuted = trackMuted || clip.muted;

  const style: CSSProperties =
    clip.fitMode === 'custom'
      ? {
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          transform: `translate(${clip.position.x}px, ${clip.position.y}px) scale(${clip.scale})`,
          transformOrigin: 'center center',
        }
      : {
          width: '100%',
          height: '100%',
          objectFit: clip.fitMode === 'stretch' ? 'fill' : clip.fitMode,
        };

  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <Video
        src={src}
        trimBefore={Math.max(0, clip.offsetFrames)}
        muted={isMuted}
        volume={(localFrame) =>
          computeEnvelopeVolume(
            localFrame,
            durationInFrames,
            clip.volume,
            clip.fadeInFrames,
            clip.fadeOutFrames,
            isMuted,
          )
        }
        style={style}
      />
    </AbsoluteFill>
  );
};
