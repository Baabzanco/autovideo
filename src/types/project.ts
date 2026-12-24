import {z} from 'zod';
import {
  DEFAULT_MOTION_BRAND,
  motionBrandSchema,
  type MotionBrandConfig,
} from '../presets/brand';
import {framesToSeconds} from '../utils/timing';

export const FPS_OPTIONS = [24, 25, 30, 50, 60] as const;
export type SupportedFps = (typeof FPS_OPTIONS)[number];

export const OUTPUT_FORMATS = ['mp4', 'webm', 'mov'] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export const QUALITY_PRESETS = ['draft', 'standard', 'high', 'lossless'] as const;
export type RenderQuality = (typeof QUALITY_PRESETS)[number];

export const AUDIO_SAMPLE_RATES = [44100, 48000] as const;
export type AudioSampleRate = (typeof AUDIO_SAMPLE_RATES)[number];

export const DURATION_POLICIES = ['fixed', 'fit-content'] as const;
export type DurationPolicy = (typeof DURATION_POLICIES)[number];

export interface ResolutionPreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

export const RESOLUTION_PRESETS: ReadonlyArray<ResolutionPreset> = [
  {id: '1920x1080', label: '1920 × 1080 (Full HD 16:9)', width: 1920, height: 1080},
  {id: '1280x720', label: '1280 × 720 (HD 16:9)', width: 1280, height: 720},
  {id: '1080x1920', label: '1080 × 1920 (Vertical 9:16)', width: 1080, height: 1920},
  {id: '1080x1080', label: '1080 × 1080 (Square 1:1)', width: 1080, height: 1080},
  {id: '3840x2160', label: '3840 × 2160 (4K UHD 16:9)', width: 3840, height: 2160},
];

export interface ProjectSettings {
  name: string;
  width: number;
  height: number;
  fps: SupportedFps;
  durationInFrames: number;
  durationSeconds: number;
  backgroundColor: string;
  backgroundImage: string;
  outputFormat: OutputFormat;
  quality: RenderQuality;
  audioSampleRate: AudioSampleRate;
  durationPolicy: DurationPolicy;
  motionBrand?: MotionBrandConfig;
}

export function isSafeMediaUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '') return true;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('blob:') ||
    lower.startsWith('data:image/')
  ) {
    return true;
  }
  return false;
}

const hexColorRegex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export const projectSettingsSchema = z.object({
  name: z.string().trim().min(1, 'Project name cannot be empty.').max(120, 'Project name is too long.'),
  width: z
    .number()
    .int('Width must be an integer.')
    .min(1, 'Width must be greater than 0.')
    .max(7680, 'Width cannot exceed 7680 px.'),
  height: z
    .number()
    .int('Height must be an integer.')
    .min(1, 'Height must be greater than 0.')
    .max(4320, 'Height cannot exceed 4320 px.'),
  fps: z.union(
    [z.literal(24), z.literal(25), z.literal(30), z.literal(50), z.literal(60)],
    {error: 'FPS must be one of 24, 25, 30, 50, or 60.'},
  ),
  durationInFrames: z
    .number()
    .int('Duration in frames must be an integer.')
    .min(1, 'Duration must be at least 1 frame.'),
  durationSeconds: z
    .number()
    .finite('Duration must be finite.')
    .positive('Duration must be greater than 0 seconds.'),
  backgroundColor: z
    .string()
    .regex(hexColorRegex, 'Background color must be a valid hex value (e.g. #0b0e14).'),
  backgroundImage: z
    .string()
    .refine(isSafeMediaUrl, 'Background image must be a valid http(s), relative, blob, or image data URL.'),
  outputFormat: z.enum(OUTPUT_FORMATS),
  quality: z.enum(QUALITY_PRESETS),
  audioSampleRate: z.union([z.literal(44100), z.literal(48000)]),
  durationPolicy: z.enum(DURATION_POLICIES),
  motionBrand: motionBrandSchema.optional(),
});

export const DEFAULT_PROJECT_SETTINGS: ProjectSettings = {
  name: 'Untitled Project',
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 900,
  durationSeconds: framesToSeconds(900, 30),
  backgroundColor: '#0b0e14',
  backgroundImage: '',
  outputFormat: 'mp4',
  quality: 'high',
  audioSampleRate: 48000,
  durationPolicy: 'fit-content',
  motionBrand: DEFAULT_MOTION_BRAND,
};

export function findResolutionPresetId(width: number, height: number): string {
  const match = RESOLUTION_PRESETS.find(
    (preset) => preset.width === width && preset.height === height,
  );
  return match ? match.id : 'custom';
}

export interface ProjectSettingsValidationResult {
  success: boolean;
  data?: ProjectSettings;
  error?: string;
}

export function validateProjectSettings(
  candidate: ProjectSettings,
): ProjectSettingsValidationResult {
  const parsed = projectSettingsSchema.safeParse(candidate);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      success: false,
      error: firstIssue ? firstIssue.message : 'Invalid project settings.',
    };
  }
  return {
    success: true,
    data: parsed.data,
  };
}
