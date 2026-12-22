import type {FC, ReactNode} from 'react';
import {AbsoluteFill, Audio, Freeze, Img, Sequence, Video, useCurrentFrame, useVideoConfig} from 'remotion';
import {clamp01, parseBoolean, parseNumber} from '../../presets/easing';
import {PresetRenderer} from '../../presets/PresetRenderer';
import {getPresetById} from '../../presets/registry';
import {
  resolveTransitionNeighbors,
  type TransitionSourceClip,
} from '../../presets/transitionUtils';
import type {MotionPresetDefinition, SerializedUserPreset} from '../../presets/types';
import type {MotionBrandConfig} from '../../presets/brand';
import {buildProjectAssetUrl, resolveMediaUrl, type MediaAsset} from '../../types/media';
import type {MotionDefinition} from '../../types/motion';
import {
  DEFAULT_PROJECT_SETTINGS,
  isSafeMediaUrl,
  type ProjectSettings,
} from '../../types/project';
import {
  createDefaultTracks,
  type ImageClip,
  type MotionClip,
  type TimelineTrack,
} from '../../types/timeline';
import {computeCompositionDurationInFrames} from '../../utils/validation';
import {AnimatedImage} from '../components/AnimatedImage';
import {AudioClipLayer} from '../components/AudioClipLayer';
import {MotionRenderer} from '../components/MotionRenderer';
import {VideoClipLayer} from '../components/VideoClipLayer';

export type MainCompositionProps = {
  settings?: ProjectSettings;
  tracks?: TimelineTrack[];
  imageClips?: ImageClip[];
  motionClips?: MotionClip[];
  motions?: MotionDefinition[];
  userPresets?: SerializedUserPreset[];
  assets?: MediaAsset[];
  projectId?: string;
  assetBaseUrl?: string;
};

const PresetSequenceLayer: FC<{
  preset: MotionPresetDefinition;
  clip: MotionClip;
  totalFrames: number;
  motionBrand?: MotionBrandConfig | null;
  assets: MediaAsset[];
  projectId: string;
  assetBaseUrl: string;
  trackMuted?: boolean;
  renderUnderlay?: () => ReactNode;
  renderOutgoing?: (localFrame: number) => ReactNode;
  renderIncoming?: (localFrame: number) => ReactNode;
}> = ({
  preset,
  clip,
  totalFrames,
  motionBrand,
  assets,
  projectId,
  assetBaseUrl,
  trackMuted = false,
  renderUnderlay,
  renderOutgoing,
  renderIncoming,
}) => {
  const localFrame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();

  const resolveAssetUrl = (asset: MediaAsset) =>
    buildProjectAssetUrl(projectId, asset.relativePath, assetBaseUrl);

  const tx = clip.position?.x ?? 0;
  const ty = clip.position?.y ?? 0;
  const sc = clip.scale ?? 1;
  const hasTransform = tx !== 0 || ty !== 0 || sc !== 1;

  const content = (
    <PresetRenderer
      preset={preset}
      params={clip.presetParams}
      localFrame={localFrame}
      totalFrames={totalFrames}
      fps={fps}
      width={width}
      height={height}
      mode="stage"
      motionBrand={motionBrand}
      assets={assets}
      resolveAssetUrl={resolveAssetUrl}
      renderUnderlay={renderUnderlay}
      renderOutgoing={renderOutgoing ? () => renderOutgoing(localFrame) : undefined}
      renderIncoming={renderIncoming ? () => renderIncoming(localFrame) : undefined}
      renderVideo={({src, offsetFrames, muted, style, className}) => (
        <Video
          src={src}
          trimBefore={Math.max(0, Math.round(offsetFrames))}
          muted={trackMuted || muted}
          style={style}
          className={className}
        />
      )}
    />
  );

  if (hasTransform) {
    return (
      <AbsoluteFill
        style={{
          transform: `translate3d(${tx}px, ${ty}px, 0) scale(${sc})`,
          transformOrigin: 'center center',
          pointerEvents: 'none',
        }}
      >
        {content}
      </AbsoluteFill>
    );
  }

  return <AbsoluteFill style={{pointerEvents: 'none'}}>{content}</AbsoluteFill>;
};

function resolveEffectiveTracks(
  tracks?: TimelineTrack[],
  legacyImageClips?: ImageClip[],
  legacyMotionClips?: MotionClip[],
): TimelineTrack[] {
  if (tracks && tracks.length > 0) {
    return tracks;
  }
  const fallback = createDefaultTracks();
  if (legacyImageClips && legacyImageClips.length > 0) {
    const imgTrack = fallback.find((t) => t.type === 'image');
    if (imgTrack) imgTrack.clips = legacyImageClips;
  }
  if (legacyMotionClips && legacyMotionClips.length > 0) {
    const motionTrack = fallback.find((t) => t.type === 'motion');
    if (motionTrack) motionTrack.clips = legacyMotionClips;
  }
  return fallback;
}

export const MainComposition: FC<MainCompositionProps> = ({
  settings,
  tracks,
  imageClips,
  motionClips,
  motions = [],
  userPresets = [],
  assets = [],
  projectId = 'default-project',
  assetBaseUrl = '',
}) => {
  const resolvedSettings = settings ?? DEFAULT_PROJECT_SETTINGS;
  const resolvedTracks = resolveEffectiveTracks(tracks, imageClips, motionClips);
  const compositionDurationInFrames = computeCompositionDurationInFrames(
    resolvedSettings,
    resolvedTracks,
  );

  const rawBackgroundImage = resolvedSettings.backgroundImage.trim();
  const hasValidBackgroundImage = rawBackgroundImage.length > 0 && isSafeMediaUrl(rawBackgroundImage);
  const imageSrc = hasValidBackgroundImage ? resolveMediaUrl(rawBackgroundImage, assetBaseUrl) : '';
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]));
  const motionMap = new Map(motions.map((motion) => [motion.id, motion]));

  const imageTracks = resolvedTracks.filter((t) => t.type === 'image' && t.visible);
  const videoTracks = resolvedTracks.filter((t) => t.type === 'video' && t.visible);
  const motionTracks = resolvedTracks.filter((t) => t.type === 'motion' && t.visible);
  const visibleVisualTracks = resolvedTracks.filter(
    (t) => (t.type === 'image' || t.type === 'video' || t.type === 'motion') && t.visible,
  );
  const audioTracks = resolvedTracks.filter(
    (t) =>
      t.type === 'narration' || t.type === 'backgroundMusic' || t.type === 'sfx',
  );

  const clipToBounds = (startFrame: number, endFrame: number): number | null => {
    if (!Number.isInteger(startFrame) || !Number.isInteger(endFrame)) return null;
    if (startFrame < 0 || endFrame <= startFrame) return null;
    if (startFrame >= compositionDurationInFrames) return null;
    const clampedEnd = Math.min(endFrame, compositionDurationInFrames);
    const dur = clampedEnd - startFrame;
    return dur > 0 ? dur : null;
  };

  /**
   * Renders underlying media layers (background, images, videos, non-preset motions).
   * Used both for the main stage and (muted, non-recursively) inside Magnifying Lens callouts.
   */
  const renderBaseMediaLayers = (forceMuteAll: boolean, clipStartOffset = 0) => (
    <AbsoluteFill style={{backgroundColor: resolvedSettings.backgroundColor}}>
      {hasValidBackgroundImage ? (
        <AbsoluteFill>
          <Img
            src={imageSrc}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            }}
          />
        </AbsoluteFill>
      ) : null}

      {imageTracks.flatMap((track) =>
        track.clips.map((clip) => {
          if (clip.kind !== 'image') return null;
          const asset = assetMap.get(clip.assetId);
          if (!asset || asset.type !== 'image' || asset.missing) {
            return null;
          }
          const durationInFrames = clipToBounds(clip.startFrame, clip.endFrame);
          if (!durationInFrames) return null;
          const src = buildProjectAssetUrl(projectId, asset.relativePath, assetBaseUrl);
          return (
            <Sequence
              key={clip.id}
              from={clip.startFrame - clipStartOffset}
              durationInFrames={durationInFrames}
            >
              <AnimatedImage
                src={src}
                clip={clip}
                durationInFrames={clip.endFrame - clip.startFrame}
              />
            </Sequence>
          );
        }),
      )}

      {videoTracks.flatMap((track) =>
        track.clips.map((clip) => {
          if (clip.kind !== 'video') return null;
          const asset = assetMap.get(clip.assetId);
          if (!asset || asset.type !== 'video' || asset.missing) {
            return null;
          }
          const durationInFrames = clipToBounds(clip.startFrame, clip.endFrame);
          if (!durationInFrames) return null;
          const src = buildProjectAssetUrl(projectId, asset.relativePath, assetBaseUrl);
          return (
            <Sequence
              key={clip.id}
              from={clip.startFrame - clipStartOffset}
              durationInFrames={durationInFrames}
            >
              <VideoClipLayer
                src={src}
                clip={clip}
                durationInFrames={clip.endFrame - clip.startFrame}
                trackMuted={forceMuteAll || track.muted}
              />
            </Sequence>
          );
        }),
      )}

      {motionTracks.flatMap((track) =>
        track.clips.map((clip) => {
          if (clip.kind !== 'motion' || clip.presetId) return null;
          const motionDef = motionMap.get(clip.motionId);
          if (!motionDef) {
            return null;
          }
          const durationInFrames = clipToBounds(clip.startFrame, clip.endFrame);
          if (!durationInFrames) return null;
          const motionProps =
            forceMuteAll || track.muted
              ? {...clip.props, enableSound: false, soundVolume: 0}
              : clip.props;
          const tx = clip.position?.x ?? 0;
          const ty = clip.position?.y ?? 0;
          const sc = clip.scale ?? 1;
          const hasTransform = tx !== 0 || ty !== 0 || sc !== 1;
          return (
            <Sequence
              key={clip.id}
              from={clip.startFrame - clipStartOffset}
              durationInFrames={durationInFrames}
            >
              {hasTransform ? (
                <AbsoluteFill
                  style={{
                    transform: `translate3d(${tx}px, ${ty}px, 0) scale(${sc})`,
                    transformOrigin: 'center center',
                    pointerEvents: 'none',
                  }}
                >
                  <MotionRenderer
                    motion={motionDef}
                    motionProps={motionProps}
                    assetBaseUrl={assetBaseUrl}
                  />
                </AbsoluteFill>
              ) : (
                <MotionRenderer
                  motion={motionDef}
                  motionProps={motionProps}
                  assetBaseUrl={assetBaseUrl}
                />
              )}
            </Sequence>
          );
        }),
      )}
    </AbsoluteFill>
  );

  return (
    <AbsoluteFill
      style={{
        backgroundColor: resolvedSettings.backgroundColor,
      }}
    >
      {renderBaseMediaLayers(false, 0)}

      {/* Schema-driven Motion Presets & Transitions across all visible visual tracks */}
      {visibleVisualTracks.flatMap((track) =>
        track.clips.map((clip) => {
          if (clip.kind !== 'motion' || !clip.presetId) return null;
          const presetDef = getPresetById(clip.presetId, userPresets);
          if (!presetDef) return null;
          const durationInFrames = clipToBounds(clip.startFrame, clip.endFrame);
          if (!durationInFrames) return null;
          const needsUnderlay =
            presetDef.id === 'callout-magnifying-lens' ||
            presetDef.sourcePresetId === 'callout-magnifying-lens';

          const isTransition = Boolean(clip.isTransition || presetDef.compatibility.kind === 'transition');
          const freezeFallback = Boolean(clip.presetParams?.freezeFallback);

          const renderNeighborClip = (
            neighbor: TransitionSourceClip | null,
            transitionLocalFrame: number,
          ): ReactNode => {
            if (!neighbor) {
              return (
                <AbsoluteFill style={{backgroundColor: resolvedSettings.backgroundColor}} />
              );
            }
            const asset = assetMap.get(neighbor.assetId);
            if (!asset || asset.missing) {
              return (
                <AbsoluteFill style={{backgroundColor: resolvedSettings.backgroundColor}} />
              );
            }
            const src = buildProjectAssetUrl(projectId, asset.relativePath, assetBaseUrl);
            const timelineDur = Math.max(1, neighbor.endFrame - neighbor.startFrame);
            const absFrame = clip.startFrame + transitionLocalFrame;
            const relFrame = absFrame - neighbor.startFrame;

            if (neighbor.kind === 'image' && asset.type === 'image') {
              const clampedFrame = Math.max(0, Math.min(timelineDur - 1, relFrame));
              const isOut = relFrame < 0 || relFrame >= timelineDur;
              return isOut ? (
                <Freeze frame={clampedFrame}>
                  <AnimatedImage src={src} clip={neighbor} durationInFrames={timelineDur} />
                </Freeze>
              ) : (
                <Sequence from={neighbor.startFrame - clip.startFrame} layout="none">
                  <AnimatedImage src={src} clip={neighbor} durationInFrames={timelineDur} />
                </Sequence>
              );
            }

            if (neighbor.kind === 'video' && asset.type === 'video') {
              const safeFps = Math.max(1, resolvedSettings.fps);
              const maxAssetFrames =
                typeof asset.durationSeconds === 'number' && asset.durationSeconds > 0
                  ? Math.max(1, Math.round(asset.durationSeconds * safeFps) - neighbor.offsetFrames)
                  : timelineDur;
              const isOut = relFrame < 0 || relFrame >= maxAssetFrames;
              if (isOut) {
                if (!freezeFallback) {
                  return (
                    <AbsoluteFill style={{backgroundColor: resolvedSettings.backgroundColor}} />
                  );
                }
                const clampedFrame = Math.max(0, Math.min(maxAssetFrames - 1, relFrame));
                return (
                  <Freeze frame={clampedFrame}>
                    <VideoClipLayer
                      src={src}
                      clip={neighbor}
                      durationInFrames={timelineDur}
                      trackMuted
                    />
                  </Freeze>
                );
              }
              return (
                <Sequence from={neighbor.startFrame - clip.startFrame} layout="none">
                  <VideoClipLayer
                    src={src}
                    clip={neighbor}
                    durationInFrames={timelineDur}
                    trackMuted
                  />
                </Sequence>
              );
            }

            return (
              <AbsoluteFill style={{backgroundColor: resolvedSettings.backgroundColor}} />
            );
          };

          const neighbors = isTransition ? resolveTransitionNeighbors(resolvedTracks, clip) : null;

          const sfxEnabled = parseBoolean(clip.presetParams?.sfxEnabled, false);
          const sfxMuted = parseBoolean(clip.presetParams?.sfxMuted, false);
          const sfxAssetId =
            typeof clip.presetParams?.sfxAssetId === 'string' ? clip.presetParams.sfxAssetId : '';
          const sfxAsset = sfxAssetId ? assetMap.get(sfxAssetId) : undefined;
          const sfxDelayFrames = Math.max(
            0,
            Math.round(parseNumber(clip.presetParams?.sfxDelaySec, 0.4) * Math.max(1, resolvedSettings.fps)),
          );
          const sfxVolume = clamp01(parseNumber(clip.presetParams?.sfxVolume, 0.8));
          const canPlaySfx =
            sfxEnabled &&
            !sfxMuted &&
            !track.muted &&
            Boolean(sfxAsset && sfxAsset.type === 'audio' && !sfxAsset.missing) &&
            sfxDelayFrames < durationInFrames;

          return (
            <Sequence
              key={clip.id}
              from={clip.startFrame}
              durationInFrames={durationInFrames}
            >
              <PresetSequenceLayer
                preset={presetDef}
                clip={clip}
                totalFrames={clip.endFrame - clip.startFrame}
                motionBrand={resolvedSettings.motionBrand}
                assets={assets}
                projectId={projectId}
                assetBaseUrl={assetBaseUrl}
                trackMuted={track.muted}
                renderUnderlay={
                  needsUnderlay ? () => renderBaseMediaLayers(true, clip.startFrame) : undefined
                }
                renderOutgoing={
                  neighbors
                    ? (lf) => renderNeighborClip(neighbors.outgoingClip, lf)
                    : undefined
                }
                renderIncoming={
                  neighbors
                    ? (lf) => renderNeighborClip(neighbors.incomingClip, lf)
                    : undefined
                }
              />
              {canPlaySfx && sfxAsset ? (
                <Sequence
                  from={sfxDelayFrames}
                  durationInFrames={Math.max(1, durationInFrames - sfxDelayFrames)}
                >
                  <Audio
                    src={buildProjectAssetUrl(projectId, sfxAsset.relativePath, assetBaseUrl)}
                    volume={sfxVolume}
                  />
                </Sequence>
              ) : null}
            </Sequence>
          );
        }),
      )}

      {audioTracks.flatMap((track) =>
        track.clips.map((clip) => {
          if (clip.kind !== 'audio') return null;
          const asset = assetMap.get(clip.assetId);
          if (!asset || asset.type !== 'audio' || asset.missing) {
            return null;
          }
          const durationInFrames = clipToBounds(clip.startFrame, clip.endFrame);
          if (!durationInFrames) return null;
          const src = buildProjectAssetUrl(projectId, asset.relativePath, assetBaseUrl);
          return (
            <Sequence
              key={clip.id}
              from={clip.startFrame}
              durationInFrames={durationInFrames}
            >
              <AudioClipLayer
                src={src}
                clip={clip}
                durationInFrames={clip.endFrame - clip.startFrame}
                trackMuted={track.muted}
              />
            </Sequence>
          );
        }),
      )}
    </AbsoluteFill>
  );
};
