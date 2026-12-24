import type {FC} from 'react';
import {Composition, type CalculateMetadataFunction} from 'remotion';
import {DEFAULT_PROJECT_SETTINGS} from '../types/project';
import {createDefaultTracks} from '../types/timeline';
import {computeCompositionDurationInFrames} from '../utils/validation';
import {
  MainComposition,
  type MainCompositionProps,
} from './compositions/MainComposition';

const calculateStudioMetadata: CalculateMetadataFunction<MainCompositionProps> = ({
  props,
}) => {
  const resolved = props.settings ?? DEFAULT_PROJECT_SETTINGS;
  const durationInFrames = computeCompositionDurationInFrames(
    resolved,
    props.tracks ?? [],
  );
  return {
    width: resolved.width,
    height: resolved.height,
    fps: resolved.fps,
    durationInFrames,
  };
};

export const RemotionRoot: FC = () => {
  return (
    <Composition
      id="StudioComposition"
      component={MainComposition}
      calculateMetadata={calculateStudioMetadata}
      defaultProps={{
        settings: DEFAULT_PROJECT_SETTINGS,
        tracks: createDefaultTracks(),
        motions: [],
        userPresets: [],
        assets: [],
        projectId: 'default-project',
      }}
    />
  );
};
