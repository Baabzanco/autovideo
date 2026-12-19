import {z} from 'zod';

export type MediaAssetType = 'image' | 'audio' | 'video';

export const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif'] as const;
export const AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac'] as const;
export const VIDEO_EXTENSIONS = ['mp4', 'mov', 'webm'] as const;

export const ALL_MEDIA_EXTENSIONS = [
  ...IMAGE_EXTENSIONS,
  ...AUDIO_EXTENSIONS,
  ...VIDEO_EXTENSIONS,
] as const;

export interface MediaAsset {
  id: string;
  name: string;
  type: MediaAssetType;
  relativePath: string;
  folder?: string;
  durationSeconds?: number;
  width?: number;
  height?: number;
  codec?: string;
  sizeBytes: number;
  importedAt: string;
  missing?: boolean;
}

export const mediaAssetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(['image', 'audio', 'video']),
  relativePath: z
    .string()
    .min(1)
    .refine(
      (value) => !value.startsWith('/') && !value.includes('..') && !/^[a-zA-Z]:/.test(value),
      'Asset path must be relative to the project directory.',
    ),
  folder: z
    .string()
    .refine(
      (value) =>
        !value.startsWith('/') &&
        !value.includes('..') &&
        !value.includes('\\') &&
        !/^[a-zA-Z]:/.test(value),
      'Folder path must be relative to the assets directory.',
    )
    .optional(),
  durationSeconds: z.number().nonnegative().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  codec: z.string().optional(),
  sizeBytes: z.number().int().nonnegative(),
  importedAt: z.string().min(1),
  missing: z.boolean().optional(),
});

/**
 * Extracts normalized folder path relative to project assets/ directory.
 * e.g. "assets/scenes/intro/img1.png" -> "scenes/intro", "assets/img1.png" -> "".
 */
export function deriveFolderFromRelativePath(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const withoutAssets = normalized.startsWith('assets/')
    ? normalized.slice('assets/'.length)
    : normalized;
  const lastSlash = withoutAssets.lastIndexOf('/');
  if (lastSlash === -1) return '';
  return withoutAssets.slice(0, lastSlash);
}

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function getMediaAssetTypeFromFilename(filename: string): MediaAssetType | null {
  const ext = getExtension(filename);
  if ((IMAGE_EXTENSIONS as readonly string[]).includes(ext)) return 'image';
  if ((AUDIO_EXTENSIONS as readonly string[]).includes(ext)) return 'audio';
  if ((VIDEO_EXTENSIONS as readonly string[]).includes(ext)) return 'video';
  return null;
}

export function buildProjectAssetUrl(
  projectId: string,
  relativePath: string,
  assetBaseUrl = '',
): string {
  const cleanRel = relativePath.replace(/^\/+/, '');
  const base = assetBaseUrl.replace(/\/+$/, '');
  return `${base}/projects/${encodeURIComponent(projectId)}/${cleanRel
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')}`;
}

export function resolveMediaUrl(url: string, assetBaseUrl = ''): string {
  const trimmed = url.trim();
  const base = assetBaseUrl.replace(/\/+$/, '');
  if (!base) return trimmed;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return `${base}${trimmed}`;
  }
  return trimmed;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatMediaDuration(seconds?: number): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  if (mins > 0) {
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
  }
  return `${secs}.${tenths}s`;
}
