import crypto from 'node:crypto';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {bundle} from '@remotion/bundler';
import {
  ensureBrowser,
  makeCancelSignal,
  renderMedia,
  renderStill,
  selectComposition,
} from '@remotion/renderer';
import cors from 'cors';
import express from 'express';
import {BUILT_IN_MOTION_CONFIGS} from '../../src/motions/built-in/configs';
import {getPresetById} from '../../src/presets/registry';
import type {SerializedUserPreset} from '../../src/presets/types';
import type {MediaAsset} from '../../src/types/media';
import {motionConfigJsonSchema, type MotionDefinition} from '../../src/types/motion';
import {
  projectSettingsSchema,
  type OutputFormat,
  type ProjectSettings,
  type RenderQuality,
} from '../../src/types/project';
import type {TimelineTrack} from '../../src/types/timeline';
import {
  computeCompositionDurationInFrames,
  validateTimeline,
  type TimelineValidationIssue,
} from '../../src/utils/validation';
import {
  readAssetsManifest,
  resolveContainedAssetPath,
  resolveProjectMediaPaths,
} from '../services/mediaStore';
import {
  compileCustomMotionBundle,
  CUSTOM_MOTIONS_DIR,
  MOTIONS_ROOT_DIR,
  scanCustomMotions,
} from '../services/motionStore';
import {readProject} from '../services/projectStore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const WORKSPACE_ROOT_DIR = path.resolve(__dirname, '..', '..');
export const DEFAULT_RENDER_OUTPUT_DIR = path.resolve(WORKSPACE_ROOT_DIR, 'out');
const REMOTION_ENTRY_POINT = path.resolve(WORKSPACE_ROOT_DIR, 'src', 'remotion', 'index.ts');
const STUDIO_COMPOSITION_ID = 'StudioComposition';

let activeServerPort: number | null = null;

export function setActiveServerPort(port: number): void {
  activeServerPort = port;
}

export function getActiveServerPort(): number | null {
  return activeServerPort;
}

export type RenderJobStatus =
  | 'queued'
  | 'validating'
  | 'bundling'
  | 'rendering'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface RenderRangeOption {
  startFrame: number;
  endFrame: number;
}

export interface RenderStartInput {
  projectId: string;
  settings: ProjectSettings;
  tracks: TimelineTrack[];
  assets?: MediaAsset[];
  motions?: MotionDefinition[];
  userPresets?: unknown[];
  outputDir?: string;
  outputFilename?: string;
  outputFormat?: OutputFormat;
  quality?: RenderQuality;
  frameRange?: RenderRangeOption | null;
}

export interface RenderJobPublicState {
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

interface RenderJobInternal {
  publicState: RenderJobPublicState;
  cancelRequested: boolean;
  cancelFn: (() => void) | null;
  emitter: EventEmitter;
}

export interface PreRenderValidationResult {
  valid: boolean;
  compositionDurationInFrames: number;
  totalFramesToRender: number;
  inclusiveFrameRange: [number, number] | null;
  resolvedAssets: MediaAsset[];
  resolvedMotions: MotionDefinition[];
  resolvedUserPresets: SerializedUserPreset[];
  issues: TimelineValidationIssue[];
  warnings: string[];
  errors: string[];
}

const renderJobs = new Map<string, RenderJobInternal>();
let cachedServeUrlPromise: Promise<string> | null = null;
let cachedBundleFingerprint: string | null = null;

const BUNDLE_WATCH_PATHS = [
  'src/remotion',
  'src/presets',
  'src/motions',
  'src/services/motionRegistry.ts',
  'src/utils/validation.ts',
  'src/types',
];

function computeBundleFingerprint(): string {
  const hash = crypto.createHash('sha1');
  const visit = (absPath: string) => {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(absPath);
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      const entries = fs.readdirSync(absPath).sort();
      for (const entry of entries) {
        visit(path.join(absPath, entry));
      }
      return;
    }
    hash.update(absPath);
    hash.update(':');
    hash.update(String(stat.size));
    hash.update(':');
    hash.update(String(Math.trunc(stat.mtimeMs)));
    hash.update('\n');
  };

  for (const rel of BUNDLE_WATCH_PATHS) {
    visit(path.resolve(WORKSPACE_ROOT_DIR, rel));
  }
  return hash.digest('hex');
}

function isValidSerializedUserPreset(item: unknown): item is SerializedUserPreset {
  if (!item || typeof item !== 'object') return false;
  const candidate = item as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.name === 'string' &&
    typeof candidate.sourcePresetId === 'string' &&
    candidate.sourcePresetId.length > 0 &&
    typeof candidate.defaultValues === 'object' &&
    candidate.defaultValues !== null
  );
}

function mergeUserPresets(
  primary: ReadonlyArray<unknown> | undefined,
  fallback: ReadonlyArray<unknown> | undefined,
): SerializedUserPreset[] {
  const merged: SerializedUserPreset[] = [];
  const seen = new Set<string>();
  for (const list of [primary, fallback]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!isValidSerializedUserPreset(item)) continue;
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export function resetBundleCache(): void {
  cachedServeUrlPromise = null;
  cachedBundleFingerprint = null;
}

async function getBundleLocation(): Promise<string> {
  const nextFingerprint = computeBundleFingerprint();
  if (!cachedServeUrlPromise || cachedBundleFingerprint !== nextFingerprint) {
    cachedBundleFingerprint = nextFingerprint;
    cachedServeUrlPromise = bundle({
      entryPoint: REMOTION_ENTRY_POINT,
      onProgress: () => undefined,
    }).catch((err) => {
      cachedServeUrlPromise = null;
      cachedBundleFingerprint = null;
      throw err;
    });
  }
  return cachedServeUrlPromise;
}

function listBuiltInMotionDefinitionsForServer(): MotionDefinition[] {
  const defs: MotionDefinition[] = [];
  for (const entry of BUILT_IN_MOTION_CONFIGS) {
    const parsed = motionConfigJsonSchema.safeParse(entry.config);
    if (!parsed.success) continue;
    const cfg = parsed.data;
    defs.push({
      id: cfg.id,
      name: cfg.name,
      description: cfg.description,
      category: cfg.category,
      defaultDurationInFrames: cfg.defaultDurationInFrames,
      componentPath: `src/motions/built-in/${entry.folder}/${cfg.componentPath.replace(/^\.\//, '')}`,
      configSchema: cfg.configSchema,
      assets: cfg.assets,
      isBuiltIn: true,
      hasAudio: cfg.hasAudio ?? false,
    });
  }
  return defs;
}

export function resolveSafeOutputTarget(options: {
  projectId: string;
  outputDir?: string;
  outputFilename?: string;
  outputFormat: OutputFormat;
}): {outputDir: string; outputFilename: string; outputPath: string} {
  const rawDir = options.outputDir?.trim()
    ? options.outputDir.trim()
    : DEFAULT_RENDER_OUTPUT_DIR;

  if (rawDir.includes('\0')) {
    throw new Error('Output folder path contains invalid null byte.');
  }

  const resolvedDir = path.isAbsolute(rawDir)
    ? path.resolve(rawDir)
    : path.resolve(WORKSPACE_ROOT_DIR, rawDir);

  if (fs.existsSync(resolvedDir) && !fs.statSync(resolvedDir).isDirectory()) {
    throw new Error(`Output path "${resolvedDir}" exists and is not a folder.`);
  }

  fs.mkdirSync(resolvedDir, {recursive: true});
  fs.accessSync(resolvedDir, fs.constants.W_OK);

  const ext = `.${options.outputFormat}`;
  const rawBaseName = path.basename(options.outputFilename?.trim() || `${options.projectId}-render`);
  const stem = path
    .basename(rawBaseName, path.extname(rawBaseName))
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  const outputFilename = `${stem || 'render'}${ext}`;
  const outputPath = path.resolve(resolvedDir, outputFilename);
  if (!outputPath.startsWith(resolvedDir + path.sep)) {
    throw new Error('Resolved output file escapes the selected output folder.');
  }

  return {
    outputDir: resolvedDir,
    outputFilename,
    outputPath,
  };
}

export function listSuggestedOutputFolders(projectId: string): Array<{label: string; path: string}> {
  const folders: Array<{label: string; path: string}> = [
    {label: 'Workspace Output (out/)', path: DEFAULT_RENDER_OUTPUT_DIR},
    {
      label: `Project Renders (projects/${projectId}/renders)`,
      path: path.resolve(WORKSPACE_ROOT_DIR, 'projects', projectId, 'renders'),
    },
  ];
  const homeVideos = path.resolve(os.homedir(), 'Videos');
  if (fs.existsSync(homeVideos)) {
    folders.push({label: 'User Videos (~/Videos)', path: homeVideos});
  }
  return folders;
}

export async function validateBeforeRender(
  input: RenderStartInput,
): Promise<PreRenderValidationResult> {
  const settingsCheck = projectSettingsSchema.safeParse(input.settings);
  if (!settingsCheck.success) {
    const msg = settingsCheck.error.issues[0]?.message ?? 'Invalid project settings.';
    return {
      valid: false,
      compositionDurationInFrames: 0,
      totalFramesToRender: 0,
      inclusiveFrameRange: null,
      resolvedAssets: [],
      resolvedMotions: [],
      resolvedUserPresets: [],
      issues: [
        {
          id: 'render-invalid-settings',
          severity: 'error',
          code: 'INVALID_COMPOSITION_DURATION',
          message: msg,
        },
      ],
      warnings: [],
      errors: [msg],
    };
  }

  const settings = settingsCheck.data;
  const projectPaths = resolveProjectMediaPaths(input.projectId);
  const diskAssets = await readAssetsManifest(projectPaths).catch(() => [] as MediaAsset[]);
  const diskAssetById = new Map(diskAssets.map((a) => [a.id, a]));

  // Merge client-supplied assets with disk existence verification
  const inputAssets = input.assets ?? diskAssets;
  const mergedAssets: MediaAsset[] = inputAssets.map((asset) => {
    const diskEntry = diskAssetById.get(asset.id);
    const resolvedFile = resolveContainedAssetPath(projectPaths, asset.relativePath);
    const existsOnDisk = resolvedFile ? fs.existsSync(resolvedFile) : false;
    return {
      ...(diskEntry ?? asset),
      ...asset,
      missing: !existsOnDisk,
    };
  });
  for (const extra of diskAssets) {
    if (!mergedAssets.some((a) => a.id === extra.id)) {
      mergedAssets.push(extra);
    }
  }

  const builtInMotions = listBuiltInMotionDefinitionsForServer();
  const customScan = await scanCustomMotions();
  const resolvedMotions = [...builtInMotions, ...customScan.motions];

  const report = validateTimeline(settings, input.tracks, mergedAssets, resolvedMotions);
  const errors: string[] = report.errors.map((e) => e.message);
  const warnings: string[] = [];

  for (const issue of report.warnings) {
    // Missing asset files or out-of-range source trims MUST block rendering with explicit explanation
    if (
      issue.code === 'MISSING_ASSET' ||
      issue.code === 'SOURCE_TRIM_OUT_OF_RANGE' ||
      issue.code === 'MISSING_MOTION'
    ) {
      errors.push(issue.message);
    } else {
      warnings.push(issue.message);
    }
  }

  // Validate background image on disk if it points to /projects/<id>/...
  const bgImage = settings.backgroundImage.trim();
  if (bgImage.startsWith(`/projects/${encodeURIComponent(projectPaths.projectId)}/`)) {
    const relBg = decodeURIComponent(
      bgImage.slice(`/projects/${encodeURIComponent(projectPaths.projectId)}/`.length),
    );
    const resolvedBg = resolveContainedAssetPath(projectPaths, relBg);
    if (!resolvedBg || !fs.existsSync(resolvedBg)) {
      errors.push(`Background image file is missing on disk: ${bgImage}`);
    }
  }

  // Resolve user presets from request payload and merge with saved project.json fallback
  const diskProject = await readProject(input.projectId).catch(() => null);
  const resolvedUserPresets = mergeUserPresets(
    input.userPresets,
    diskProject?.project.userPresets,
  );

  // Validate custom motion invalid folders and ensure every referenced presetId resolves
  const invalidCustomMap = new Map(
    customScan.invalidFolders.map((item) => [item.folder, item.reason]),
  );
  const issues: TimelineValidationIssue[] = [...report.allIssues];
  for (const track of input.tracks) {
    for (const clip of track.clips) {
      if (clip.kind !== 'motion') continue;
      if (clip.presetId) {
        const presetDef = getPresetById(clip.presetId, resolvedUserPresets);
        if (!presetDef) {
          const message = `Motion preset "${clip.presetId}" on ${track.name} could not be resolved (missing built-in or saved user preset).`;
          errors.push(message);
          issues.push({
            id: `${clip.id}-missing-preset`,
            severity: 'error',
            code: 'MISSING_MOTION',
            message,
            trackId: track.id,
            clipId: clip.id,
          });
        }
      } else if (invalidCustomMap.has(clip.motionId)) {
        errors.push(
          `Custom motion "${clip.motionId}" failed validation: ${invalidCustomMap.get(clip.motionId)}`,
        );
      }
    }
  }

  let inclusiveFrameRange: [number, number] | null = null;
  let totalFramesToRender = report.compositionDurationInFrames;

  if (input.frameRange) {
    const {startFrame, endFrame} = input.frameRange;
    if (
      !Number.isInteger(startFrame) ||
      !Number.isInteger(endFrame) ||
      startFrame < 0 ||
      endFrame <= startFrame ||
      endFrame > report.compositionDurationInFrames
    ) {
      errors.push(
        `Invalid selected render range [${startFrame}, ${endFrame}). Must satisfy 0 <= startFrame < endFrame <= ${report.compositionDurationInFrames}.`,
      );
    } else {
      inclusiveFrameRange = [startFrame, endFrame - 1];
      totalFramesToRender = endFrame - startFrame;
    }
  }

  return {
    valid: errors.length === 0,
    compositionDurationInFrames: report.compositionDurationInFrames,
    totalFramesToRender,
    inclusiveFrameRange,
    resolvedAssets: mergedAssets,
    resolvedMotions,
    resolvedUserPresets,
    issues,
    warnings,
    errors,
  };
}

function getCodecOptions(format: OutputFormat, quality: RenderQuality) {
  const crfMap: Record<RenderQuality, number> = {
    draft: 28,
    standard: 22,
    high: 18,
    lossless: 12,
  };

  if (format === 'webm') {
    return {
      codec: 'vp8' as const,
      crf: crfMap[quality],
      audioCodec: 'opus' as const,
    };
  }

  return {
    codec: 'h264' as const,
    crf: crfMap[quality],
    audioCodec: 'aac' as const,
    pixelFormat: 'yuv420p' as const,
  };
}

async function withLocalAssetServer<T>(fn: (baseUrl: string) => Promise<T>): Promise<T> {
  if (activeServerPort) {
    return fn(`http://127.0.0.1:${activeServerPort}`);
  }

  const app = express();
  app.use(cors());
  app.use('/projects', express.static(path.resolve(WORKSPACE_ROOT_DIR, 'projects')));
  app.use('/public/assets', express.static(path.resolve(WORKSPACE_ROOT_DIR, 'public', 'assets')));
  app.use('/assets', express.static(path.resolve(WORKSPACE_ROOT_DIR, 'public', 'assets')));
  app.use('/motions', express.static(MOTIONS_ROOT_DIR));
  app.get('/api/motions/:id/bundle.mjs', async (req, res) => {
    try {
      const code = await compileCustomMotionBundle(req.params.id);
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.send(code);
    } catch (err) {
      res.status(404).json({error: err instanceof Error ? err.message : 'Motion not found.'});
    }
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 3001;

  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function emitJobUpdate(job: RenderJobInternal): void {
  job.publicState.updatedAt = new Date().toISOString();
  job.emitter.emit('update', {...job.publicState});
}

export async function startRenderJob(
  input: RenderStartInput,
): Promise<RenderJobPublicState> {
  const outputFormat: OutputFormat = input.outputFormat ?? input.settings.outputFormat ?? 'mp4';
  const quality: RenderQuality = input.quality ?? input.settings.quality ?? 'high';

  const validation = await validateBeforeRender(input);
  if (!validation.valid) {
    const err = new Error(validation.errors[0] ?? 'Pre-render validation failed.') as Error & {
      issues?: TimelineValidationIssue[];
      errors?: string[];
    };
    err.issues = validation.issues;
    err.errors = validation.errors;
    throw err;
  }

  const target = resolveSafeOutputTarget({
    projectId: input.projectId,
    outputDir: input.outputDir,
    outputFilename: input.outputFilename,
    outputFormat,
  });

  const jobId = crypto.randomUUID();
  const now = new Date().toISOString();
  const {cancelSignal, cancel} = makeCancelSignal();

  const job: RenderJobInternal = {
    publicState: {
      jobId,
      projectId: input.projectId,
      status: 'queued',
      stage: 'Queued',
      progress: 0,
      renderedFrames: 0,
      encodedFrames: 0,
      totalFrames: validation.totalFramesToRender,
      outputPath: target.outputPath,
      outputFilename: target.outputFilename,
      outputFormat,
      quality,
      fileSizeBytes: null,
      warnings: validation.warnings,
      issues: validation.issues,
      error: null,
      createdAt: now,
      updatedAt: now,
      finishedAt: null,
    },
    cancelRequested: false,
    cancelFn: cancel,
    emitter: new EventEmitter(),
  };

  renderJobs.set(jobId, job);

  // Run rendering asynchronously in background so HTTP / UI stays responsive
  void (async () => {
    try {
      job.publicState.status = 'bundling';
      job.publicState.stage = 'Bundling studio composition';
      emitJobUpdate(job);

      await ensureBrowser();
      const serveUrl = await getBundleLocation();

      if (job.cancelRequested) return;

      await withLocalAssetServer(async (assetBaseUrl) => {
        const inputProps = {
          settings: input.settings,
          tracks: input.tracks,
          motions: validation.resolvedMotions,
          userPresets: validation.resolvedUserPresets,
          assets: validation.resolvedAssets,
          projectId: input.projectId,
          assetBaseUrl,
        };

        const composition = await selectComposition({
          serveUrl,
          id: STUDIO_COMPOSITION_ID,
          inputProps,
        });

        job.publicState.status = 'rendering';
        job.publicState.stage = 'Rendering frames & encoding MP4';
        emitJobUpdate(job);

        const codecOpts = getCodecOptions(outputFormat, quality);
        let lastEmitAt = 0;
        let lastStitchStage: string | null = null;

        await renderMedia({
          composition,
          serveUrl,
          codec: codecOpts.codec,
          crf: codecOpts.crf,
          audioCodec: codecOpts.audioCodec,
          pixelFormat: codecOpts.pixelFormat,
          outputLocation: target.outputPath,
          inputProps,
          frameRange: validation.inclusiveFrameRange ?? undefined,
          cancelSignal,
          onBrowserLog: (log) => {
            if (log.type === 'error' || log.type === 'warning') {
              console.warn(`[Remotion render:${log.type}] ${log.text}`);
            }
          },
          onProgress: ({progress, renderedFrames, encodedFrames, stitchStage}) => {
            if (job.cancelRequested) return;
            job.publicState.progress = Math.max(0, Math.min(1, progress));
            job.publicState.renderedFrames = renderedFrames;
            job.publicState.encodedFrames = encodedFrames;
            job.publicState.stage =
              stitchStage === 'muxing'
                ? 'Muxing audio and video'
                : `Rendering frame ${Math.min(validation.totalFramesToRender, renderedFrames)}/${validation.totalFramesToRender}`;

            const nowMs = Date.now();
            const stageChanged = stitchStage !== lastStitchStage;
            if (
              stageChanged ||
              stitchStage === 'muxing' ||
              job.publicState.progress >= 1 ||
              nowMs - lastEmitAt >= 150
            ) {
              lastEmitAt = nowMs;
              lastStitchStage = stitchStage ?? null;
              emitJobUpdate(job);
            }
          },
        });
      });

      if (job.cancelRequested) {
        await fsp.unlink(target.outputPath).catch(() => undefined);
        return;
      }

      const stats = await fsp.stat(target.outputPath);
      job.publicState.status = 'completed';
      job.publicState.stage = 'Completed';
      job.publicState.progress = 1;
      job.publicState.fileSizeBytes = stats.size;
      job.publicState.finishedAt = new Date().toISOString();
      emitJobUpdate(job);
    } catch (err) {
      if (job.cancelRequested) {
        await fsp.unlink(target.outputPath).catch(() => undefined);
        return;
      }
      const message = err instanceof Error ? err.message : 'Render failed.';
      const isCancelled = message.toLowerCase().includes('cancel');
      job.publicState.status = isCancelled ? 'cancelled' : 'failed';
      job.publicState.stage = isCancelled ? 'Cancelled' : 'Failed';
      job.publicState.error = isCancelled ? 'Render cancelled by user.' : message;
      job.publicState.finishedAt = new Date().toISOString();
      await fsp.unlink(target.outputPath).catch(() => undefined);
      emitJobUpdate(job);
    } finally {
      job.cancelFn = null;
    }
  })();

  return {...job.publicState};
}

export function getRenderJobStatus(jobId: string): RenderJobPublicState | null {
  const job = renderJobs.get(jobId);
  return job ? {...job.publicState} : null;
}

export function listRenderJobs(): RenderJobPublicState[] {
  return Array.from(renderJobs.values())
    .map((j) => ({...j.publicState}))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function cancelRenderJob(jobId: string): RenderJobPublicState | null {
  const job = renderJobs.get(jobId);
  if (!job) return null;

  if (
    job.publicState.status === 'completed' ||
    job.publicState.status === 'failed' ||
    job.publicState.status === 'cancelled'
  ) {
    return {...job.publicState};
  }

  job.cancelRequested = true;
  job.publicState.status = 'cancelled';
  job.publicState.stage = 'Cancelling...';
  job.publicState.finishedAt = new Date().toISOString();
  job.cancelFn?.();
  emitJobUpdate(job);
  return {...job.publicState};
}

export function subscribeRenderJob(
  jobId: string,
  listener: (state: RenderJobPublicState) => void,
): (() => void) | null {
  const job = renderJobs.get(jobId);
  if (!job) return null;
  job.emitter.on('update', listener);
  return () => {
    job.emitter.off('update', listener);
  };
}

/**
 * Renders a single preview frame via @remotion/renderer renderStill using the exact same StudioComposition.
 */
export async function renderCompositionStill(options: {
  projectId: string;
  settings: ProjectSettings;
  tracks: TimelineTrack[];
  assets?: MediaAsset[];
  motions?: MotionDefinition[];
  userPresets?: unknown[];
  frame: number;
  outputPath: string;
}): Promise<string> {
  await ensureBrowser();
  const serveUrl = await getBundleLocation();
  const validation = await validateBeforeRender({
    projectId: options.projectId,
    settings: options.settings,
    tracks: options.tracks,
    assets: options.assets,
    motions: options.motions,
    userPresets: options.userPresets,
  });

  if (!validation.valid) {
    throw new Error(validation.errors[0] ?? 'Pre-render validation failed.');
  }

  fs.mkdirSync(path.dirname(options.outputPath), {recursive: true});

  await withLocalAssetServer(async (assetBaseUrl) => {
    const inputProps = {
      settings: options.settings,
      tracks: options.tracks,
      motions: validation.resolvedMotions,
      userPresets: validation.resolvedUserPresets,
      assets: validation.resolvedAssets,
      projectId: options.projectId,
      assetBaseUrl,
    };

    const composition = await selectComposition({
      serveUrl,
      id: STUDIO_COMPOSITION_ID,
      inputProps,
    });

    await renderStill({
      composition,
      serveUrl,
      frame: options.frame,
      output: options.outputPath,
      inputProps,
    });
  });

  return options.outputPath;
}

export {CUSTOM_MOTIONS_DIR, computeCompositionDurationInFrames};
