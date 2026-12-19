import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type {MediaAsset} from '../../src/types/media';
import {
  CURRENT_PROJECT_SCHEMA_VERSION,
  parseProjectFile,
  projectFileSchema,
  type ProjectFile,
} from '../../src/types/projectFile';
import {DEFAULT_PROJECT_SETTINGS} from '../../src/types/project';
import {createDefaultTracks} from '../../src/types/timeline';
import {
  ensureProjectAssetDirs,
  PROJECTS_ROOT_DIR,
  readAssetsManifest,
  resolveContainedAssetPath,
  resolveProjectMediaPaths,
  sanitizeProjectId,
  writeAssetsManifest,
} from './mediaStore';

export interface ProjectSummary {
  projectId: string;
  name: string;
  updatedAt: string;
  createdAt: string;
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  assetCount: number;
  missingAssetCount: number;
  clipCount: number;
  hasProjectFile: boolean;
}

export interface LoadedProjectResult {
  project: ProjectFile;
  missingAssets: MediaAsset[];
  warnings: string[];
}

function resolveProjectFilePath(projectDir: string): string {
  const filePath = path.resolve(projectDir, 'project.json');
  if (!filePath.startsWith(projectDir + path.sep)) {
    throw new Error('Resolved project.json path escapes project directory.');
  }
  return filePath;
}

function hydrateAssetsWithDiskCheck(
  paths: ReturnType<typeof resolveProjectMediaPaths>,
  projectAssets: MediaAsset[],
  manifestAssets: MediaAsset[],
): {assets: MediaAsset[]; missingAssets: MediaAsset[]} {
  const manifestById = new Map(manifestAssets.map((a) => [a.id, a]));
  const seenIds = new Set<string>();
  const hydrated: MediaAsset[] = [];

  for (const asset of projectAssets) {
    seenIds.add(asset.id);
    const resolved = resolveContainedAssetPath(paths, asset.relativePath);
    const exists = resolved ? fs.existsSync(resolved) : false;
    hydrated.push({
      ...asset,
      missing: !exists,
    });
  }

  for (const extra of manifestAssets) {
    if (seenIds.has(extra.id)) continue;
    const resolved = resolveContainedAssetPath(paths, extra.relativePath);
    const exists = resolved ? fs.existsSync(resolved) : false;
    hydrated.push({
      ...extra,
      missing: !exists,
    });
  }

  // Keep any missing flag synchronized
  for (const item of hydrated) {
    const m = manifestById.get(item.id);
    if (m && m.missing && item.missing === undefined) {
      item.missing = m.missing;
    }
  }

  const missingAssets = hydrated.filter((a) => a.missing);
  return {assets: hydrated, missingAssets};
}

export async function listProjects(): Promise<ProjectSummary[]> {
  fs.mkdirSync(PROJECTS_ROOT_DIR, {recursive: true});
  const entries = await fsp.readdir(PROJECTS_ROOT_DIR, {withFileTypes: true});
  const summaries: ProjectSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    let projectId: string;
    try {
      projectId = sanitizeProjectId(entry.name);
    } catch {
      continue;
    }

    const paths = resolveProjectMediaPaths(projectId);
    const projectJsonPath = resolveProjectFilePath(paths.projectDir);
    const hasProjectFile = fs.existsSync(projectJsonPath);
    const manifestAssets = await readAssetsManifest(paths).catch(() => [] as MediaAsset[]);

    if (hasProjectFile) {
      try {
        const rawText = await fsp.readFile(projectJsonPath, 'utf-8');
        const parsed = parseProjectFile(JSON.parse(rawText));
        if (parsed.ok && parsed.data) {
          const {assets, missingAssets} = hydrateAssetsWithDiskCheck(
            paths,
            parsed.data.assets,
            manifestAssets,
          );
          const clipCount = parsed.data.tracks.reduce(
            (sum, track) => sum + track.clips.length,
            0,
          );
          summaries.push({
            projectId,
            name: parsed.data.settings.name,
            updatedAt: parsed.data.updatedAt,
            createdAt: parsed.data.createdAt,
            width: parsed.data.settings.width,
            height: parsed.data.settings.height,
            fps: parsed.data.settings.fps,
            durationInFrames: parsed.data.settings.durationInFrames,
            assetCount: assets.length,
            missingAssetCount: missingAssets.length,
            clipCount,
            hasProjectFile: true,
          });
          continue;
        }
      } catch {
        // Fall through to directory summary fallback
      }
    }

    const stats = await fsp.stat(paths.projectDir);
    summaries.push({
      projectId,
      name: projectId,
      updatedAt: stats.mtime.toISOString(),
      createdAt: stats.birthtime.toISOString(),
      width: DEFAULT_PROJECT_SETTINGS.width,
      height: DEFAULT_PROJECT_SETTINGS.height,
      fps: DEFAULT_PROJECT_SETTINGS.fps,
      durationInFrames: DEFAULT_PROJECT_SETTINGS.durationInFrames,
      assetCount: manifestAssets.length,
      missingAssetCount: manifestAssets.filter((a) => a.missing).length,
      clipCount: 0,
      hasProjectFile: false,
    });
  }

  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function readProject(rawProjectId: string): Promise<LoadedProjectResult> {
  const paths = resolveProjectMediaPaths(rawProjectId);
  if (!fs.existsSync(paths.projectDir)) {
    throw new Error(`Project "${paths.projectId}" does not exist.`);
  }

  const projectJsonPath = resolveProjectFilePath(paths.projectDir);
  const manifestAssets = await readAssetsManifest(paths);
  const warnings: string[] = [];

  let projectData: ProjectFile;
  if (fs.existsSync(projectJsonPath)) {
    const rawText = await fsp.readFile(projectJsonPath, 'utf-8');
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new Error(`Project file for "${paths.projectId}" contains invalid JSON.`);
    }
    const validated = parseProjectFile(parsedJson);
    if (!validated.ok || !validated.data) {
      throw new Error(validated.error ?? `Project "${paths.projectId}" failed schema validation.`);
    }
    projectData = validated.data;
  } else {
    // Allow opening an existing asset-only workspace directory cleanly
    const now = new Date().toISOString();
    projectData = {
      schemaVersion: CURRENT_PROJECT_SCHEMA_VERSION,
      projectId: paths.projectId,
      createdAt: now,
      updatedAt: now,
      settings: {
        ...DEFAULT_PROJECT_SETTINGS,
        name: paths.projectId,
      },
      assets: manifestAssets,
      tracks: createDefaultTracks(),
      motionsUsed: [],
      timelineState: {
        currentFrame: 0,
        zoomPercent: 100,
        snapToFrames: true,
        smartMotionEnabled: true,
        selectedClipIds: [],
      },
    };
    warnings.push(
      `Project "${paths.projectId}" had no project.json file yet; initialized from project assets.`,
    );
  }

  const {assets, missingAssets} = hydrateAssetsWithDiskCheck(
    paths,
    projectData.assets,
    manifestAssets,
  );

  for (const missing of missingAssets) {
    warnings.push(
      `Missing media asset "${missing.name}" (${missing.relativePath}).`,
    );
  }

  return {
    project: {
      ...projectData,
      projectId: paths.projectId,
      assets,
    },
    missingAssets,
    warnings,
  };
}

export async function saveProject(
  rawProjectId: string,
  candidate: unknown,
): Promise<ProjectFile> {
  const paths = resolveProjectMediaPaths(rawProjectId);
  ensureProjectAssetDirs(paths);

  const parsed = projectFileSchema.safeParse(candidate);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const pathLabel = first?.path?.length ? `${first.path.join('.')}: ` : '';
    throw new Error(first ? `${pathLabel}${first.message}` : 'Invalid project payload.');
  }

  const now = new Date().toISOString();
  const normalized: ProjectFile = {
    ...parsed.data,
    projectId: paths.projectId,
    updatedAt: now,
    assets: parsed.data.assets.map(({missing: _missing, ...rest}) => rest),
  };

  const projectJsonPath = resolveProjectFilePath(paths.projectDir);
  const tempPath = path.resolve(paths.projectDir, `.project-${Date.now()}.tmp.json`);
  if (!tempPath.startsWith(paths.projectDir + path.sep)) {
    throw new Error('Temporary project write path escaped project directory.');
  }

  await fsp.writeFile(tempPath, JSON.stringify(normalized, null, 2), 'utf-8');
  await fsp.rename(tempPath, projectJsonPath);
  await writeAssetsManifest(paths, normalized.assets);

  return normalized;
}

export async function duplicateOrSaveAsProject(options: {
  sourceProjectId: string;
  targetProjectId: string;
  newName?: string;
  overrideProject?: unknown;
}): Promise<LoadedProjectResult> {
  const sourcePaths = resolveProjectMediaPaths(options.sourceProjectId);
  const targetPaths = resolveProjectMediaPaths(options.targetProjectId);

  if (sourcePaths.projectId === targetPaths.projectId) {
    throw new Error('Target projectId must differ from the source projectId.');
  }
  if (fs.existsSync(targetPaths.projectDir)) {
    throw new Error(`Project "${targetPaths.projectId}" already exists.`);
  }

  ensureProjectAssetDirs(targetPaths);

  try {
    // Copy existing asset files from source project if any exist
    if (fs.existsSync(sourcePaths.assetsDir)) {
      const assetFiles = await fsp.readdir(sourcePaths.assetsDir, {withFileTypes: true});
      for (const entry of assetFiles) {
        if (!entry.isFile()) continue;
        const srcFile = path.resolve(sourcePaths.assetsDir, entry.name);
        const destFile = path.resolve(targetPaths.assetsDir, entry.name);
        if (
          srcFile.startsWith(sourcePaths.assetsDir + path.sep) &&
          destFile.startsWith(targetPaths.assetsDir + path.sep)
        ) {
          await fsp.copyFile(srcFile, destFile);
        }
      }
    }

    let baseProject: ProjectFile;
    if (options.overrideProject !== undefined) {
      const parsed = parseProjectFile(options.overrideProject);
      if (!parsed.ok || !parsed.data) {
        throw new Error(parsed.error ?? 'Invalid project payload for Save As.');
      }
      baseProject = parsed.data;
    } else {
      const loadedSource = await readProject(sourcePaths.projectId);
      baseProject = loadedSource.project;
    }

    const now = new Date().toISOString();
    const trimmedName = options.newName?.trim();
    const saved = await saveProject(targetPaths.projectId, {
      ...baseProject,
      projectId: targetPaths.projectId,
      createdAt: now,
      updatedAt: now,
      settings: {
        ...baseProject.settings,
        name: trimmedName || baseProject.settings.name,
      },
    });

    return readProject(saved.projectId);
  } catch (err) {
    await fsp.rm(targetPaths.projectDir, {recursive: true, force: true}).catch(() => undefined);
    throw err;
  }
}

export async function deleteProject(rawProjectId: string): Promise<void> {
  const paths = resolveProjectMediaPaths(rawProjectId);
  if (!fs.existsSync(paths.projectDir)) {
    throw new Error(`Project "${paths.projectId}" does not exist.`);
  }
  await fsp.rm(paths.projectDir, {recursive: true, force: true});
}
