import {z} from 'zod';
import type {MediaAsset} from '../types/media';
import {
  IMAGE_FIT_MODES,
  IMAGE_MOTION_TYPES,
  MOTION_EASINGS,
  RANDOMIZABLE_IMAGE_MOTION_TYPES,
  type ImageClip,
  type ImageFitMode,
  type ImageMotionParams,
  type ImageMotionType,
  type ImagePosition,
  type MotionEasing,
} from '../types/timeline';
import {secondsToFrames, validateFrameRange} from '../utils/timing';

const RANDOM_MOTION_EASINGS: ReadonlyArray<MotionEasing> = [
  'easeInOut',
  'linear',
];

export function normalizeMotionEasing(easing?: unknown): MotionEasing {
  return easing === 'linear' ? 'linear' : 'easeInOut';
}

const imageMotionParamsSchema = z
  .object({
    intensity: z.number().min(0).max(1).optional(),
    easing: z.preprocess(
      (val) => (val === 'easeIn' || val === 'easeOut' ? 'easeInOut' : val),
      z.enum(MOTION_EASINGS).optional(),
    ),
    startScale: z.number().positive().max(10).optional(),
    endScale: z.number().positive().max(10).optional(),
    startX: z.number().finite().optional(),
    endX: z.number().finite().optional(),
    startY: z.number().finite().optional(),
    endY: z.number().finite().optional(),
  })
  .optional();

const timelineJsonItemSchema = z.object({
  file: z.string().trim().min(1, 'Image file reference cannot be empty.'),
  start: z.number().finite().nonnegative('Start time cannot be negative.'),
  end: z.number().finite().positive('End time must be positive.'),
  fitMode: z.enum(IMAGE_FIT_MODES).optional(),
  motionType: z.enum(IMAGE_MOTION_TYPES).optional(),
  motionParams: imageMotionParamsSchema,
  position: z
    .object({
      x: z.number().finite(),
      y: z.number().finite(),
    })
    .optional(),
  scale: z.number().positive().max(10).optional(),
});

export const imageTimelineJsonSchema = z.object({
  images: z.array(timelineJsonItemSchema).min(1, 'Timeline JSON must contain at least one image entry.'),
});

export interface ImageTimelineValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  missingAssetRefs: string[];
  overlaps: Array<{clipAId: string; clipBId: string; overlapStart: number; overlapEnd: number}>;
}

export interface ParseImageTimelineResult {
  clips: ImageClip[];
  validation: ImageTimelineValidationResult;
}

function createClipId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `img-clip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizePathRef(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '').trim().toLowerCase();
}

function extractBasename(value: string): string {
  const normalized = normalizePathRef(value);
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

export function findAssetForTimelineRef(
  fileRef: string,
  assets: ReadonlyArray<MediaAsset>,
): MediaAsset | undefined {
  const normalizedRef = normalizePathRef(fileRef);
  const baseRef = extractBasename(fileRef);
  const imageAssets = assets.filter((asset) => asset.type === 'image');

  // 1. Exact relativePath match (e.g. "assets/scenes/01.png" or "scenes/01.png")
  const exactPath = imageAssets.find((asset) => {
    const rel = normalizePathRef(asset.relativePath);
    const relWithoutAssets = rel.startsWith('assets/') ? rel.slice('assets/'.length) : rel;
    return rel === normalizedRef || relWithoutAssets === normalizedRef;
  });
  if (exactPath) return exactPath;

  // 2. Exact filename match
  const exactName = imageAssets.find(
    (asset) => normalizePathRef(asset.name) === normalizedRef,
  );
  if (exactName) return exactName;

  // 3. Fallback to basename match
  return imageAssets.find((asset) => normalizePathRef(asset.name) === baseRef);
}

export interface CreateImageClipInput {
  id?: string;
  trackId?: string;
  assetId: string;
  startFrame: number;
  endFrame: number;
  fitMode?: ImageFitMode;
  motionType?: ImageMotionType;
  motionParams?: ImageMotionParams;
  position?: ImagePosition;
  scale?: number;
}

export function createImageClip(input: CreateImageClipInput): ImageClip {
  const startFrame = Math.max(0, Math.trunc(input.startFrame));
  const endFrame = Math.max(startFrame + 1, Math.trunc(input.endFrame));

  return {
    id: input.id ?? createClipId(),
    trackId: input.trackId ?? 'track-image',
    kind: 'image',
    assetId: input.assetId,
    startFrame,
    endFrame,
    fitMode: input.fitMode ?? 'cover',
    motionType: input.motionType ?? 'static',
    motionParams: {
      intensity: 0.12,
      ...input.motionParams,
      easing: normalizeMotionEasing(input.motionParams?.easing),
    },
    position: input.position ?? {x: 0, y: 0},
    scale: input.scale ?? 1,
  };
}

/**
 * Validates ImageClips for integer [startFrame, endFrame) intervals, asset existence,
 * missing files on disk, and timeline overlaps.
 */
export function validateImageClips(
  clips: ReadonlyArray<ImageClip>,
  assets: ReadonlyArray<MediaAsset>,
  maxFrames?: number,
): ImageTimelineValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const missingAssetRefs: string[] = [];
  const overlaps: Array<{
    clipAId: string;
    clipBId: string;
    overlapStart: number;
    overlapEnd: number;
  }> = [];

  const assetMap = new Map(assets.map((asset) => [asset.id, asset]));

  for (const clip of clips) {
    const rangeCheck = validateFrameRange(clip.startFrame, clip.endFrame, maxFrames);
    if (!rangeCheck.valid) {
      errors.push(`Clip ${clip.id}: ${rangeCheck.error}`);
    }

    const asset = assetMap.get(clip.assetId);
    if (!asset) {
      const msg = `Referenced asset "${clip.assetId}" is not in the project media library.`;
      errors.push(msg);
      missingAssetRefs.push(clip.assetId);
    } else if (asset.type !== 'image') {
      errors.push(`Asset "${asset.name}" is of type "${asset.type}", expected "image".`);
    } else if (asset.missing) {
      warnings.push(`Asset file "${asset.name}" is missing on disk (${asset.relativePath}).`);
      missingAssetRefs.push(asset.relativePath);
    }
  }

  // Overlap check using half-open intervals [startFrame, endFrame)
  const sorted = [...clips].sort((a, b) => a.startFrame - b.startFrame);
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      const a = sorted[i];
      const b = sorted[j];
      if (b.startFrame >= a.endFrame) break;
      const overlapStart = Math.max(a.startFrame, b.startFrame);
      const overlapEnd = Math.min(a.endFrame, b.endFrame);
      if (overlapEnd > overlapStart) {
        overlaps.push({
          clipAId: a.id,
          clipBId: b.id,
          overlapStart,
          overlapEnd,
        });
        warnings.push(
          `Image clips overlap across frames [${overlapStart}, ${overlapEnd}).`,
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    missingAssetRefs,
    overlaps,
  };
}

export interface ParseImageTimelineOptions {
  smartMotion?: boolean;
  maxFrames?: number;
}

/**
 * Parses { images: [{ file, start, end }] } (seconds) into frame-accurate ImageClips.
 * Motion never alters clip duration.
 */
export function parseImageTimelineJson(
  rawJson: unknown,
  assets: ReadonlyArray<MediaAsset>,
  fps: number,
  options: ParseImageTimelineOptions = {},
): ParseImageTimelineResult {
  let parsedInput: unknown;
  if (typeof rawJson === 'string') {
    if (rawJson.trim() === '') {
      return {
        clips: [],
        validation: {
          valid: false,
          errors: ['Timeline JSON cannot be empty.'],
          warnings: [],
          missingAssetRefs: [],
          overlaps: [],
        },
      };
    }
    try {
      parsedInput = JSON.parse(rawJson) as unknown;
    } catch (err) {
      return {
        clips: [],
        validation: {
          valid: false,
          errors: [
            `Invalid JSON syntax: ${err instanceof Error ? err.message : 'Unable to parse JSON.'}`,
          ],
          warnings: [],
          missingAssetRefs: [],
          overlaps: [],
        },
      };
    }
  } else {
    parsedInput = rawJson;
  }

  const schemaResult = imageTimelineJsonSchema.safeParse(parsedInput);
  if (!schemaResult.success) {
    const msg = schemaResult.error.issues[0]?.message ?? 'Invalid timeline JSON format.';
    return {
      clips: [],
      validation: {
        valid: false,
        errors: [msg],
        warnings: [],
        missingAssetRefs: [],
        overlaps: [],
      },
    };
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  const missingAssetRefs: string[] = [];
  const clips: ImageClip[] = [];

  for (let index = 0; index < schemaResult.data.images.length; index += 1) {
    const item = schemaResult.data.images[index];

    if (item.end <= item.start) {
      errors.push(
        `Entry #${index + 1} (${item.file}): end time (${item.end}s) must be greater than start time (${item.start}s).`,
      );
      continue;
    }

    const startFrame = secondsToFrames(item.start, fps);
    const endFrame = secondsToFrames(item.end, fps);
    const rangeCheck = validateFrameRange(startFrame, endFrame, options.maxFrames);
    if (!rangeCheck.valid) {
      errors.push(`Entry #${index + 1} (${item.file}): ${rangeCheck.error}`);
      continue;
    }

    const matchedAsset = findAssetForTimelineRef(item.file, assets);
    if (!matchedAsset) {
      errors.push(`Missing image file in Media Library: "${item.file}".`);
      missingAssetRefs.push(item.file);
      continue;
    }

    if (matchedAsset.missing) {
      warnings.push(`Image file "${matchedAsset.name}" is missing on disk.`);
      missingAssetRefs.push(matchedAsset.relativePath);
    }

    clips.push(
      createImageClip({
        assetId: matchedAsset.id,
        startFrame,
        endFrame,
        fitMode: item.fitMode ?? 'cover',
        motionType: item.motionType ?? 'static',
        motionParams: item.motionParams,
        position: item.position,
        scale: item.scale,
      }),
    );
  }

  const finalClips = options.smartMotion
    ? applySmartMotion(clips, {preserveExisting: true, preserveCustom: true})
    : clips;
  const clipValidation = validateImageClips(finalClips, assets, options.maxFrames);

  return {
    clips: finalClips,
    validation: {
      valid: errors.length === 0 && clipValidation.valid,
      errors: [...errors, ...clipValidation.errors],
      warnings: [...warnings, ...clipValidation.warnings],
      missingAssetRefs: Array.from(
        new Set([...missingAssetRefs, ...clipValidation.missingAssetRefs]),
      ),
      overlaps: clipValidation.overlaps,
    },
  };
}

export interface SmartMotionOptions {
  intensity?: number;
  preserveCustom?: boolean;
  /** Keep clips that already have a non-static motionType untouched (only randomize static clips). */
  preserveExisting?: boolean;
  /** Randomize subtle per-clip intensity (0.12 - 0.22) and easing. Defaults to true when intensity is not fixed. */
  randomizeParams?: boolean;
  /** Optional custom RNG in [0, 1) for deterministic testing. */
  rng?: () => number;
}

function shuffleArray<T>(items: ReadonlyArray<T>, rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function randomIntensity(rng: () => number): number {
  return Math.round((0.12 + rng() * 0.1) * 100) / 100;
}

/**
 * Picks a single random image motion effect excluding the provided types (when alternatives exist).
 */
export function pickRandomImageMotion(options: {
  exclude?: ReadonlyArray<ImageMotionType>;
  intensity?: number;
  randomizeParams?: boolean;
  rng?: () => number;
} = {}): {motionType: ImageMotionType; intensity: number; easing: MotionEasing} {
  const rng = options.rng ?? Math.random;
  const excludeSet = new Set(options.exclude ?? []);
  const candidates = RANDOMIZABLE_IMAGE_MOTION_TYPES.filter((type) => !excludeSet.has(type));
  const pool = candidates.length > 0 ? candidates : RANDOMIZABLE_IMAGE_MOTION_TYPES;
  const motionType = pool[Math.floor(rng() * pool.length)] ?? 'zoomIn';
  const useRandomParams = options.randomizeParams ?? options.intensity === undefined;
  const intensity =
    options.intensity !== undefined
      ? options.intensity
      : useRandomParams
        ? randomIntensity(rng)
        : 0.16;
  const easing = useRandomParams
    ? (RANDOM_MOTION_EASINGS[Math.floor(rng() * RANDOM_MOTION_EASINGS.length)] ?? 'easeInOut')
    : 'easeInOut';

  return {motionType, intensity, easing};
}

/**
 * Randomly assigns varied Ken Burns effects (zoomIn, zoomOut, zoomInRight, zoomInLeft, zoomInUp, zoomInDown)
 * across a sequence of ImageClips using bag-shuffling without consecutive duplicates and without altering durations.
 */
export function applySmartMotion(
  clips: ReadonlyArray<ImageClip>,
  options: SmartMotionOptions = {},
): ImageClip[] {
  if (clips.length === 0) return [];

  const rng = options.rng ?? Math.random;
  const useRandomParams = options.randomizeParams ?? options.intensity === undefined;
  const sortedIndices = clips
    .map((clip, index) => ({clip, index}))
    .sort((a, b) => a.clip.startFrame - b.clip.startFrame);

  const result = [...clips];
  let previousMotion: ImageMotionType | null = null;
  let bag: ImageMotionType[] = [];

  const drawNext = (exclude: ReadonlySet<ImageMotionType>): ImageMotionType => {
    if (bag.length === 0) {
      bag = shuffleArray(RANDOMIZABLE_IMAGE_MOTION_TYPES, rng);
    }
    const idx = bag.findIndex((item) => !exclude.has(item));
    if (idx !== -1) {
      return bag.splice(idx, 1)[0];
    }
    // Refill bag if remaining items are excluded
    bag = shuffleArray(RANDOMIZABLE_IMAGE_MOTION_TYPES, rng);
    const freshIdx = bag.findIndex((item) => !exclude.has(item));
    if (freshIdx !== -1) {
      return bag.splice(freshIdx, 1)[0];
    }
    return bag.pop() ?? 'zoomIn';
  };

  for (let pos = 0; pos < sortedIndices.length; pos += 1) {
    const {clip, index} = sortedIndices[pos];
    if (options.preserveCustom && clip.motionType === 'custom') {
      previousMotion = clip.motionType;
      continue;
    }
    if (options.preserveExisting && clip.motionType !== 'static') {
      previousMotion = clip.motionType;
      continue;
    }

    const nextClip = sortedIndices[pos + 1]?.clip;
    const exclude = new Set<ImageMotionType>();
    if (previousMotion) exclude.add(previousMotion);
    if (
      options.preserveExisting &&
      nextClip &&
      nextClip.motionType !== 'static' &&
      nextClip.motionType !== 'custom'
    ) {
      exclude.add(nextClip.motionType);
    }

    const nextMotion = drawNext(exclude);
    previousMotion = nextMotion;

    const nextIntensity =
      options.intensity !== undefined
        ? options.intensity
        : useRandomParams
          ? randomIntensity(rng)
          : (clip.motionParams.intensity ?? 0.16);
    const nextEasing = useRandomParams
      ? (RANDOM_MOTION_EASINGS[Math.floor(rng() * RANDOM_MOTION_EASINGS.length)] ?? 'easeInOut')
      : normalizeMotionEasing(clip.motionParams.easing);

    result[index] = {
      ...clip,
      motionType: nextMotion,
      motionParams: {
        ...clip.motionParams,
        intensity: nextIntensity,
        easing: nextEasing,
        // Clear stale custom start/end overrides when assigning a preset
        startScale: undefined,
        endScale: undefined,
        startX: undefined,
        endX: undefined,
        startY: undefined,
        endY: undefined,
      },
    };
  }

  return result;
}

export function sortMediaAssetsNaturally<T extends {name: string; relativePath: string}>(
  items: ReadonlyArray<T>,
): T[] {
  return [...items].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: 'base'}) ||
    a.relativePath.localeCompare(b.relativePath, undefined, {numeric: true, sensitivity: 'base'}),
  );
}

/**
 * Generates editable { images: [...] } JSON from a list of image assets using sequential durations.
 */
export function buildImageTimelineJsonFromAssets(
  assets: ReadonlyArray<MediaAsset>,
  durationPerImageSeconds = 3,
): string {
  const safeDuration =
    Number.isFinite(durationPerImageSeconds) && durationPerImageSeconds > 0
      ? durationPerImageSeconds
      : 3;
  const sorted = sortMediaAssetsNaturally(
    assets.filter((asset) => asset.type === 'image' && !asset.missing),
  );
  let cursor = 0;
  const images = sorted.map((asset) => {
    const start = Number(cursor.toFixed(3));
    const end = Number((cursor + safeDuration).toFixed(3));
    cursor += safeDuration;
    const rel = asset.relativePath.startsWith('assets/')
      ? asset.relativePath.slice('assets/'.length)
      : asset.relativePath;
    return {
      file: rel,
      start,
      end,
      fitMode: 'cover' as const,
    };
  });
  return JSON.stringify({images}, null, 2);
}

/**
 * Exports existing ImageClips back to editable { images: [...] } JSON.
 */
export function buildImageTimelineJsonFromClips(
  clips: ReadonlyArray<ImageClip>,
  assets: ReadonlyArray<MediaAsset>,
  fps: number,
): string {
  const assetMap = new Map(assets.map((asset) => [asset.id, asset]));
  const sorted = [...clips].sort((a, b) => a.startFrame - b.startFrame);
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const images = sorted.map((clip) => {
    const asset = assetMap.get(clip.assetId);
    const rel = asset
      ? asset.relativePath.startsWith('assets/')
        ? asset.relativePath.slice('assets/'.length)
        : asset.relativePath
      : clip.assetId;
    const entry: Record<string, unknown> = {
      file: rel,
      start: Number((clip.startFrame / safeFps).toFixed(3)),
      end: Number((clip.endFrame / safeFps).toFixed(3)),
      fitMode: clip.fitMode,
    };
    if (clip.motionType && clip.motionType !== 'static') {
      entry.motionType = clip.motionType;
    }
    return entry;
  });
  return JSON.stringify({images}, null, 2);
}

