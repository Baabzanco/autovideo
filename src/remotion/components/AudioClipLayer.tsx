import type {FC} from 'react';
import {Audio} from 'remotion';
import type {AudioClip} from '../../types/timeline';
import {computeEnvelopeVolume} from './VideoClipLayer';

export interface AudioClipLayerProps {
  src: string;
  clip: AudioClip;
  durationInFrames: number;
  trackMuted?: boolean;
}

export const AudioClipLayer: FC<AudioClipLayerProps> = ({
  src,
  clip,
  durationInFrames,
  trackMuted = false,
}) => {
  const isMuted = trackMuted || clip.muted;

  return (
    <Audio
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
    />
  );
};
