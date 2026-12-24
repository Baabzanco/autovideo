import type {MediaAsset} from '../types/media';
import type {MotionDefinition} from '../types/motion';
import type {OutputFormat, ProjectSettings, RenderQuality} from '../types/project';
import type {TimelineTrack} from '../types/timeline';
import type {TimelineValidationIssue} from '../utils/validation';

export type RenderJobStatus =
  | 'queued'
  | 'validating'
  | 'bundling'
  | 'rendering'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface RenderJobDto {
  jobId: string;
  projectId: string;
  status: RenderJobStatus;
  stage: string;
  progress: number;
  renderedFrames: number;
  encodedFrames: number;
  totalFrames: number;
  outputPath: string | null;
  outputFilename: string | null;
  outputFormat: OutputFormat;
  quality: RenderQuality;
  fileSizeBytes: number | null;
  warnings: string[];
  issues: TimelineValidationIssue[];
  error: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export interface RenderValidationDto {
  valid: boolean;
  compositionDurationInFrames: number;
  totalFramesToRender: number;
  warnings: string[];
  errors: string[];
  issues: TimelineValidationIssue[];
}

export interface RenderStartPayload {
  projectId: string;
  settings: ProjectSettings;
  tracks: TimelineTrack[];
  assets: MediaAsset[];
  motions: MotionDefinition[];
  userPresets?: unknown[];
  outputDir?: string;
  outputFilename?: string;
  outputFormat?: OutputFormat;
  quality?: RenderQuality;
  frameRange?: {startFrame: number; endFrame: number} | null;
}

export class RenderApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'RenderApiError';
    this.status = status;
  }
}

export async function readJsonSafe<T>(res: Response, fallbackMessage: string): Promise<T> {
  const raw = await res.text();
  if (!raw.trim()) {
    throw new RenderApiError(
      `${fallbackMessage} (server returned an empty response, HTTP ${res.status}). Make sure the API server is running on port 3001.`,
      res.status,
    );
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    const contentType = res.headers.get('content-type') ?? 'unknown';
    const isHtml = contentType.includes('text/html') || raw.trimStart().startsWith('<');
    const detail = isHtml
      ? `API server returned HTML instead of JSON (HTTP ${res.status}). It may be restarting or unreachable on port 3001.`
      : `Invalid JSON response from server (HTTP ${res.status}).`;
    throw new RenderApiError(`${fallbackMessage}: ${detail}`, res.status);
  }
}

export async function fetchSuggestedOutputFolders(
  projectId: string,
): Promise<Array<{label: string; path: string}>> {
  try {
    const res = await fetch(
      `/api/render/folders?projectId=${encodeURIComponent(projectId)}`,
    );
    if (!res.ok) return [];
    const data = await readJsonSafe<{folders?: Array<{label: string; path: string}>}>(
      res,
      'Failed to load output folders',
    );
    return Array.isArray(data.folders) ? data.folders : [];
  } catch {
    return [];
  }
}

export async function validateBeforeRenderApi(
  payload: RenderStartPayload,
): Promise<RenderValidationDto> {
  try {
    const res = await fetch('/api/render/validate', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
    });
    const data = await readJsonSafe<Partial<RenderValidationDto> & {error?: string}>(
      res,
      'Pre-render validation failed',
    );
    if (!res.ok || typeof data.valid !== 'boolean') {
      const errorMsg =
        data.errors?.[0] ??
        data.error ??
        `Pre-render validation failed (HTTP ${res.status}).`;
      return {
        valid: false,
        compositionDurationInFrames: data.compositionDurationInFrames ?? 0,
        totalFramesToRender: 0,
        warnings: Array.isArray(data.warnings) ? data.warnings : [],
        errors: Array.isArray(data.errors) && data.errors.length > 0 ? data.errors : [errorMsg],
        issues: Array.isArray(data.issues) ? data.issues : [],
      };
    }
    return {
      valid: data.valid,
      compositionDurationInFrames: data.compositionDurationInFrames ?? 0,
      totalFramesToRender: data.totalFramesToRender ?? 0,
      warnings: Array.isArray(data.warnings) ? data.warnings : [],
      errors: Array.isArray(data.errors) ? data.errors : [],
      issues: Array.isArray(data.issues) ? data.issues : [],
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to reach the render API server.';
    return {
      valid: false,
      compositionDurationInFrames: 0,
      totalFramesToRender: 0,
      warnings: [],
      errors: [message],
      issues: [],
    };
  }
}

export async function startRenderApi(payload: RenderStartPayload): Promise<RenderJobDto> {
  const res = await fetch('/api/render/start', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });
  const data = await readJsonSafe<{job?: RenderJobDto; error?: string; errors?: string[]}>(
    res,
    'Failed to start render',
  );
  if (!res.ok || !data.job) {
    throw new RenderApiError(
      data.errors?.[0] ?? data.error ?? `Failed to start render (HTTP ${res.status}).`,
      res.status,
    );
  }
  return data.job;
}

export async function fetchRenderStatusApi(jobId: string): Promise<RenderJobDto> {
  const res = await fetch(`/api/render/${encodeURIComponent(jobId)}/status`);
  const data = await readJsonSafe<{job?: RenderJobDto; error?: string}>(
    res,
    'Failed to read render status',
  );
  if (!res.ok || !data.job) {
    throw new RenderApiError(
      data.error ?? `Failed to read render status (HTTP ${res.status}).`,
      res.status,
    );
  }
  return data.job;
}

export async function cancelRenderApi(jobId: string): Promise<RenderJobDto> {
  const res = await fetch(`/api/render/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
  });
  const data = await readJsonSafe<{job?: RenderJobDto; error?: string}>(
    res,
    'Failed to cancel render',
  );
  if (!res.ok || !data.job) {
    throw new RenderApiError(
      data.error ?? `Failed to cancel render (HTTP ${res.status}).`,
      res.status,
    );
  }
  return data.job;
}

export function getRenderDownloadUrl(jobId: string): string {
  return `/api/render/${encodeURIComponent(jobId)}/download`;
}
