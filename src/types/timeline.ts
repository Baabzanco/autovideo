import type {MotionConfigValue} from './motion';

export const TRACK_TYPES = [
  'image',
  'video',
  'motion',
  'narration',
  'backgroundMusic',
  'sfx',
] as const;

export type TrackType = (typeof TRACK_TYPES)[number];

export const PRIMARY_DURATION_TRACK_TYPES: ReadonlyArray<TrackType> = [
  'image',
  'video',
  'narration',
];

export const NON_EXTENDING_TRACK_TYPES: ReadonlyArray<TrackType> = [
  'motion',
  'backgroundMusic',
  'sfx',
];

export const IMAGE_MOTION_TYPES = [
  'static',
  'zoomIn',
  'zoomOut',
  'zoomInRight',
  'zoomInLeft',
  'zoomInUp',
  'zoomInDown',
  'panLeft',
  'panRight',
  'panUp',
  'panDown',
  'custom',
] as const;

export type ImageMotionType = (typeof IMAGE_MOTION_TYPES)[number];

/**
 * The 6 randomized Ken Burns effects:
 * - zoomIn: center zoom in
 * - zoomOut: center zoom out
 * - zoomInRight: zoom in starting from right side moving left
 * - zoomInLeft: zoom in starting from left side moving right
 * - zoomInUp: zoom in moving from bottom to top
 * - zoomInDown: zoom in moving from top to bottom
 */
export const RANDOMIZABLE_IMAGE_MOTION_TYPES: ReadonlyArray<ImageMotionType> = [
  'zoomIn',
  'zoomOut',
  'zoomInRight',
  'zoomInLeft',
  'zoomInUp',
  'zoomInDown',
];

export const IMAGE_MOTION_LABELS: Record<ImageMotionType, string> = {
  static: 'Static (None)',
  zoomIn: 'Zoom In',
  zoomOut: 'Zoom Out',
  zoomInRight: 'Zoom In (Right → Left)',
  zoomInLeft: 'Zoom In (Left → Right)',
  zoomInUp: 'Zoom In (Bottom → Top)',
  zoomInDown: 'Zoom In (Top → Bottom)',
  panLeft: 'Pan Left',
  panRight: 'Pan Right',
  panUp: 'Pan Up',
  panDown: 'Pan Down',
  custom: 'Custom',
};

export const IMAGE_MOTION_SHORT_LABELS: Record<ImageMotionType, string> = {
  static: 'Static',
  zoomIn: 'Zoom In',
  zoomOut: 'Zoom Out',
  zoomInRight: 'Zoom ←R',
  zoomInLeft: 'Zoom L→',
  zoomInUp: 'Zoom ↑',
  zoomInDown: 'Zoom ↓',
  panLeft: 'Pan ←',
  panRight: 'Pan →',
  panUp: 'Pan ↑',
  panDown: 'Pan ↓',
  custom: 'Custom',
};

export const IMAGE_FIT_MODES = ['cover', 'contain', 'stretch', 'custom'] as const;
export type ImageFitMode = (typeof IMAGE_FIT_MODES)[number];

export const MOTION_EASINGS = ['linear'] as const;
export type MotionEasing = (typeof MOTION_EASINGS)[number];

export interface ImageMotionParams {
  intensity?: number;
  easing?: MotionEasing;
  startScale?: number;
  endScale?: number;
  startX?: number;
  endX?: number;
  startY?: number;
  endY?: number;
}

export interface ImagePosition {
  x: number;
  y: number;
}

/**
 * Canonical clip interval uses half-open integer frames [startFrame, endFrame).
 */
export interface BaseClip {
  id: string;
  trackId: string;
  startFrame: number;
  endFrame: number;
}

export interface ImageClip extends BaseClip {
  kind: 'image';
  assetId: string;
  fitMode: ImageFitMode;
  motionType: ImageMotionType;
  motionParams: ImageMotionParams;
  position: ImagePosition;
  scale: number;
}

export interface VideoClip extends BaseClip {
  kind: 'video';
  assetId: string;
  fitMode: ImageFitMode;
  position: ImagePosition;
  scale: number;
  volume: number;
  muted: boolean;
  fadeInFrames: number;
  fadeOutFrames: number;
  offsetFrames: number;
}

export interface MotionClip extends BaseClip {
  kind: 'motion';
  motionId: string;
  props: Record<string, MotionConfigValue>;
  position?: ImagePosition;
  scale?: number;
  presetId?: string;
  presetSchemaVersion?: number;
  presetParams?: Record<string, unknown>;
  isTransition?: boolean;
  transition?: {
    durationInFrames: number;
    alignment: 'center' | 'start' | 'end';
    targetTrackId?: string;
    boundaryFrame?: number;
  };
}

export interface AudioClip extends BaseClip {
  kind: 'audio';
  assetId: string;
  volume: number;
  fadeInFrames: number;
  fadeOutFrames: number;
  offsetFrames: number;
  muted: boolean;
}

export type TimelineClip = ImageClip | VideoClip | MotionClip | AudioClip;

export interface TimelineTrack {
  id: string;
  type: TrackType;
  name: string;
  locked: boolean;
  muted: boolean;
  visible: boolean;
  clips: TimelineClip[];
}

export const TRACK_TYPE_LABELS: Record<TrackType, string> = {
  image: 'Image',
  video: 'Video',
  motion: 'Motion',
  narration: 'Narration',
  backgroundMusic: 'Music',
  sfx: 'SFX',
};

export function createTrackByType(
  type: TrackType,
  existingTracks: ReadonlyArray<TimelineTrack>,
  customName?: string,
): TimelineTrack {
  const sameTypeCount = existingTracks.filter((t) => t.type === type).length;
  const baseLabel = TRACK_TYPE_LABELS[type];
  const resolvedName =
    customName?.trim() || (sameTypeCount === 0 ? baseLabel : `${baseLabel} ${sameTypeCount + 1}`);
  const uniqueSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: `track-${type}-${uniqueSuffix}`,
    type,
    name: resolvedName,
    locked: false,
    muted: false,
    visible: true,
    clips: [],
  };
}

export type LibraryDragPayload =
  | {
      kind: 'media';
      assetId: string;
      mediaType: 'image' | 'video' | 'audio';
      name: string;
    }
  | {
      kind: 'motion';
      motionId: string;
      name: string;
    }
  | {
      kind: 'preset';
      presetId: string;
      name: string;
      category: string;
      isTransition: boolean;
      defaultDurationInFrames: number;
    };

export function createDefaultTracks(): TimelineTrack[] {
  return [
    {
      id: 'track-image',
      type: 'image',
      name: 'Image',
      locked: false,
      muted: false,
      visible: true,
      clips: [],
    },
    {
      id: 'track-video',
      type: 'video',
      name: 'Video',
      locked: false,
      muted: false,
      visible: true,
      clips: [],
    },
    {
      id: 'track-motion',
      type: 'motion',
      name: 'Motion',
      locked: false,
      muted: false,
      visible: true,
      clips: [],
    },
    {
      id: 'track-narration',
      type: 'narration',
      name: 'Narration',
      locked: false,
      muted: false,
      visible: true,
      clips: [],
    },
    {
      id: 'track-backgroundMusic',
      type: 'backgroundMusic',
      name: 'Music',
      locked: false,
      muted: false,
      visible: true,
      clips: [],
    },
    {
      id: 'track-sfx',
      type: 'sfx',
      name: 'SFX',
      locked: false,
      muted: false,
      visible: true,
      clips: [],
    },
  ];
}

export function isLibraryPayloadCompatibleWithTrack(
  payload: LibraryDragPayload,
  trackType: TrackType,
): boolean {
  if (payload.kind === 'motion') {
    return trackType === 'motion';
  }
  if (payload.kind === 'preset') {
    if (payload.isTransition) {
      return trackType === 'motion' || trackType === 'image' || trackType === 'video';
    }
    return trackType === 'motion';
  }
  if (payload.mediaType === 'image') {
    return trackType === 'image';
  }
  if (payload.mediaType === 'video') {
    return trackType === 'video';
  }
  if (payload.mediaType === 'audio') {
    return trackType === 'narration' || trackType === 'backgroundMusic' || trackType === 'sfx';
  }
  return false;
}
