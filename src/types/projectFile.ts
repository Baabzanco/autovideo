import {z} from 'zod';
import {mediaAssetSchema, type MediaAsset} from './media';
import type {MotionDefinition} from './motion';
import {
  DEFAULT_PROJECT_SETTINGS,
  projectSettingsSchema,
  type ProjectSettings,
} from './project';
import {
  IMAGE_FIT_MODES,
  IMAGE_MOTION_TYPES,
  MOTION_EASINGS,
  TRACK_TYPES,
  type TimelineClip,
  type TimelineTrack,
} from './timeline';

export const CURRENT_PROJECT_SCHEMA_VERSION = 1 as const;

export const imageMotionParamsSchema = z.object({
  intensity: z.number().finite().optional(),
  easing: z.preprocess(() => 'linear', z.enum(MOTION_EASINGS).optional()),
  startScale: z.number().finite().optional(),
  endScale: z.number().finite().optional(),
  startX: z.number().finite().optional(),
  endX: z.number().finite().optional(),
  startY: z.number().finite().optional(),
  endY: z.number().finite().optional(),
});

export const point2DSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

const baseClipSchema = z.object({
  id: z.string().min(1),
  trackId: z.string().min(1),
  startFrame: z.number().int().min(0),
  endFrame: z.number().int().min(1),
});

export const imageClipSchema = baseClipSchema.extend({
  kind: z.literal('image'),
  assetId: z.string().min(1),
  fitMode: z.enum(IMAGE_FIT_MODES),
  motionType: z.enum(IMAGE_MOTION_TYPES),
  motionParams: imageMotionParamsSchema,
  position: point2DSchema,
  scale: z.number().finite().positive(),
});

export const videoClipSchema = baseClipSchema.extend({
  kind: z.literal('video'),
  assetId: z.string().min(1),
  fitMode: z.enum(IMAGE_FIT_MODES),
  position: point2DSchema,
  scale: z.number().finite().positive(),
  volume: z.number().finite().min(0).max(2),
  muted: z.boolean(),
  fadeInFrames: z.number().int().min(0),
  fadeOutFrames: z.number().int().min(0),
  offsetFrames: z.number().int().min(0),
});

export const motionPropValueSchema = z.union([z.string(), z.number().finite(), z.boolean()]);

export const transitionMetadataSchema = z.object({
  durationInFrames: z.number().int().min(1),
  alignment: z.enum(['center', 'start', 'end']),
  targetTrackId: z.string().min(1).optional(),
  boundaryFrame: z.number().int().min(0).optional(),
});

export const motionClipSchema = baseClipSchema.extend({
  kind: z.literal('motion'),
  motionId: z.string().min(1),
  props: z.record(z.string(), motionPropValueSchema),
  position: point2DSchema.optional(),
  scale: z.number().finite().positive().optional(),
  presetId: z.string().min(1).optional(),
  presetSchemaVersion: z.number().int().min(1).optional(),
  presetParams: z.record(z.string(), z.unknown()).optional(),
  isTransition: z.boolean().optional(),
  transition: transitionMetadataSchema.optional(),
});

export const serializedUserPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().min(1),
  subcategory: z.string().optional(),
  tags: z.array(z.string()).optional(),
  description: z.string().default(''),
  sourcePresetId: z.string().min(1),
  schemaVersion: z.number().int().min(1).default(1),
  defaultDurationInFrames: z.number().int().min(1),
  defaultValues: z.record(z.string(), z.unknown()),
  thumbnailDataUrl: z.string().optional(),
  createdAt: z.string().min(1),
});

export const audioClipSchema = baseClipSchema.extend({
  kind: z.literal('audio'),
  assetId: z.string().min(1),
  volume: z.number().finite().min(0).max(2),
  fadeInFrames: z.number().int().min(0),
  fadeOutFrames: z.number().int().min(0),
  offsetFrames: z.number().int().min(0),
  muted: z.boolean(),
});

export const timelineClipSchema = z
  .discriminatedUnion('kind', [
    imageClipSchema,
    videoClipSchema,
    motionClipSchema,
    audioClipSchema,
  ])
  .refine((clip) => clip.endFrame > clip.startFrame, {
    message: 'Clip endFrame must be strictly greater than startFrame.',
  });

export const timelineTrackSchema = z.object({
  id: z.string().min(1),
  type: z.enum(TRACK_TYPES),
  name: z.string().min(1),
  locked: z.boolean(),
  muted: z.boolean(),
  visible: z.boolean(),
  clips: z.array(timelineClipSchema),
});

export const timelineStateSchema = z.object({
  currentFrame: z.number().int().min(0).default(0),
  zoomPercent: z.number().finite().min(25).max(400).default(100),
  snapToFrames: z.boolean().default(true),
  smartMotionEnabled: z.boolean().default(true),
  selectedClipIds: z.array(z.string()).default([]),
});

export const motionReferenceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  isBuiltIn: z.boolean().default(false),
  componentPath: z.string().min(1),
  hasAudio: z.boolean().optional(),
  assets: z.array(z.string()).optional(),
});

export const projectIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/, 'Project ID must use 1-64 alphanumeric, dash, or underscore characters.');

export const projectFileSchema = z.object({
  schemaVersion: z.literal(CURRENT_PROJECT_SCHEMA_VERSION),
  projectId: projectIdSchema,
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  settings: projectSettingsSchema,
  assets: z.array(mediaAssetSchema),
  tracks: z.array(timelineTrackSchema),
  motionsUsed: z.array(motionReferenceSchema).default([]),
  userPresets: z.array(serializedUserPresetSchema).optional(),
  timelineState: timelineStateSchema,
});

export type TimelineStateSnapshot = z.infer<typeof timelineStateSchema>;
export type MotionReference = z.infer<typeof motionReferenceSchema>;
export type ProjectFile = z.infer<typeof projectFileSchema>;

export interface SerializeProjectInput {
  projectId: string;
  createdAt?: string;
  updatedAt?: string;
  settings: ProjectSettings;
  assets: ReadonlyArray<MediaAsset>;
  tracks: ReadonlyArray<TimelineTrack>;
  motions?: ReadonlyArray<MotionDefinition>;
  userPresets?: ReadonlyArray<z.infer<typeof serializedUserPresetSchema>>;
  timelineState?: Partial<TimelineStateSnapshot>;
}

export function serializeProjectFile(input: SerializeProjectInput): ProjectFile {
  const now = new Date().toISOString();
  const createdAt = input.createdAt && input.createdAt.trim() ? input.createdAt : now;
  const updatedAt = input.updatedAt && input.updatedAt.trim() ? input.updatedAt : now;

  // Strip transient `missing` flags before persisting so reopening re-checks disk state cleanly.
  const serializableAssets = input.assets.map(({missing: _missing, ...rest}) => rest);

  const referencedMotionIds = new Set<string>();
  for (const track of input.tracks) {
    for (const clip of track.clips) {
      if (clip.kind === 'motion' && !clip.presetId) {
        referencedMotionIds.add(clip.motionId);
      }
    }
  }

  const motionMap = new Map((input.motions ?? []).map((m) => [m.id, m]));
  const motionsUsed: MotionReference[] = Array.from(referencedMotionIds).map((motionId) => {
    const def = motionMap.get(motionId);
    if (def) {
      return {
        id: def.id,
        name: def.name,
        isBuiltIn: Boolean(def.isBuiltIn),
        componentPath: def.componentPath,
        hasAudio: def.hasAudio,
        assets: def.assets,
      };
    }
    return {
      id: motionId,
      name: motionId,
      isBuiltIn: false,
      componentPath: `/motions/custom/${encodeURIComponent(motionId)}/index.tsx`,
    };
  });

  const candidate: ProjectFile = {
    schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    projectId: input.projectId,
    createdAt,
    updatedAt,
    settings: input.settings,
    assets: serializableAssets,
    tracks: input.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => ({...clip})) as TimelineClip[],
    })),
    motionsUsed,
    ...(input.userPresets && input.userPresets.length > 0
      ? {userPresets: input.userPresets.map((p) => ({...p, defaultValues: {...p.defaultValues}}))}
      : {}),
    timelineState: {
      currentFrame: Math.max(0, Math.trunc(input.timelineState?.currentFrame ?? 0)),
      zoomPercent: input.timelineState?.zoomPercent ?? 100,
      snapToFrames: input.timelineState?.snapToFrames ?? true,
      smartMotionEnabled: input.timelineState?.smartMotionEnabled ?? true,
      selectedClipIds: input.timelineState?.selectedClipIds ?? [],
    },
  };

  return projectFileSchema.parse(candidate);
}

export interface ParseProjectFileResult {
  ok: boolean;
  data?: ProjectFile;
  error?: string;
}

export function parseProjectFile(raw: unknown): ParseProjectFileResult {
  const parsed = projectFileSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const pathLabel = first?.path?.length ? `${first.path.join('.')}: ` : '';
    return {
      ok: false,
      error: first ? `${pathLabel}${first.message}` : 'Invalid project file schema.',
    };
  }
  return {
    ok: true,
    data: parsed.data,
  };
}

export function createEmptyProjectFile(
  projectId: string,
  name = 'Untitled Project',
  defaultTracks: TimelineTrack[],
): ProjectFile {
  const now = new Date().toISOString();
  return serializeProjectFile({
    projectId,
    createdAt: now,
    updatedAt: now,
    settings: {
      ...DEFAULT_PROJECT_SETTINGS,
      name: name.trim() || 'Untitled Project',
    },
    assets: [],
    tracks: defaultTracks,
    motions: [],
    timelineState: {
      currentFrame: 0,
      zoomPercent: 100,
      snapToFrames: true,
      smartMotionEnabled: true,
      selectedClipIds: [],
    },
  });
}
