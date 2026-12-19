import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {deriveFolderFromRelativePath, type MediaAsset} from '../../src/types/media';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');
export const PROJECTS_ROOT_DIR = path.resolve(ROOT_DIR, 'projects');

const PROJECT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export function sanitizeProjectId(raw: unknown): string {
  if (raw === undefined || raw === null || raw === '') {
    return 'default-project';
  }
  if (typeof raw !== 'string' || !PROJECT_ID_PATTERN.test(raw)) {
    throw new Error('Invalid projectId. Use 1-64 alphanumeric, dash, or underscore characters.');
  }
  return raw;
}

export function sanitizeFolderSegment(segment: string): string {
  const cleaned = segment
    .trim()
    .replace(/[\0<>:"|?*]/g, '')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .replace(/\s+/g, ' ');
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new Error(`Invalid folder name segment: "${segment}".`);
  }
  return cleaned;
}

/**
 * Normalizes a relative folder path inside projects/<id>/assets/.
 * Returns "" for root. Rejects traversal segments, absolute paths, and null bytes.
 */
export function sanitizeFolderPath(raw: unknown): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') {
    throw new Error('Invalid folder path.');
  }
  const trimmed = raw.trim().replace(/\\/g, '/');
  if (trimmed === '' || trimmed === '/') return '';
  if (trimmed.includes('\0') || /^[a-zA-Z]:/.test(trimmed)) {
    throw new Error('Invalid folder path.');
  }

  const rawSegments = trimmed.split('/').filter((seg) => seg.trim() !== '');
  if (rawSegments.length === 0) return '';

  const safeSegments: string[] = [];
  for (const seg of rawSegments) {
    if (seg === '.' || seg === '..') {
      throw new Error('Folder path cannot contain traversal segments.');
    }
    safeSegments.push(sanitizeFolderSegment(seg));
  }

  return safeSegments.join('/');
}

export function resolveContainedFolderPath(
  paths: ProjectMediaPaths,
  folder: string,
): string {
  const normalized = sanitizeFolderPath(folder);
  if (!normalized) {
    return paths.assetsDir;
  }
  const resolved = path.resolve(paths.assetsDir, normalized);
  if (!resolved.startsWith(paths.assetsDir + path.sep)) {
    throw new Error('Resolved folder path escapes project assets directory.');
  }
  return resolved;
}

export interface ProjectMediaPaths {
  projectId: string;
  projectDir: string;
  assetsDir: string;
  manifestPath: string;
}

export function resolveProjectMediaPaths(rawProjectId: unknown): ProjectMediaPaths {
  const projectId = sanitizeProjectId(rawProjectId);
  const projectDir = path.resolve(PROJECTS_ROOT_DIR, projectId);
  if (!projectDir.startsWith(PROJECTS_ROOT_DIR + path.sep)) {
    throw new Error('Project path escapes workspace projects directory.');
  }

  const assetsDir = path.resolve(projectDir, 'assets');
  const manifestPath = path.resolve(projectDir, 'assets.json');
  if (!assetsDir.startsWith(projectDir + path.sep) || !manifestPath.startsWith(projectDir + path.sep)) {
    throw new Error('Resolved asset path escapes project directory.');
  }

  return {projectId, projectDir, assetsDir, manifestPath};
}

export function ensureProjectAssetDirs(paths: ProjectMediaPaths): void {
  fs.mkdirSync(paths.assetsDir, {recursive: true});
}

export function resolveContainedAssetPath(
  paths: ProjectMediaPaths,
  relativePath: string,
): string | null {
  if (typeof relativePath !== 'string' || relativePath.trim() === '') return null;
  const resolved = path.resolve(paths.projectDir, relativePath);
  if (!resolved.startsWith(paths.assetsDir + path.sep)) {
    return null;
  }
  return resolved;
}

export async function listMediaFolders(paths: ProjectMediaPaths): Promise<string[]> {
  ensureProjectAssetDirs(paths);
  const folders: string[] = [];

  async function walk(dir: string, prefix: string): Promise<void> {
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(dir, {withFileTypes: true});
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.')) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      folders.push(rel);
      await walk(path.resolve(dir, entry.name), rel);
    }
  }

  await walk(paths.assetsDir, '');
  return folders.sort((a, b) => a.localeCompare(b, undefined, {numeric: true, sensitivity: 'base'}));
}

export async function ensureMediaFolder(
  paths: ProjectMediaPaths,
  rawFolder: string,
): Promise<string> {
  const folder = sanitizeFolderPath(rawFolder);
  ensureProjectAssetDirs(paths);
  if (!folder) return '';
  const targetDir = resolveContainedFolderPath(paths, folder);
  await fsp.mkdir(targetDir, {recursive: true});
  return folder;
}

export async function readAssetsManifest(paths: ProjectMediaPaths): Promise<MediaAsset[]> {
  try {
    const raw = await fsp.readFile(paths.manifestPath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const assets: MediaAsset[] = [];

    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const asset = item as MediaAsset;
      const resolvedFile = resolveContainedAssetPath(paths, asset.relativePath);
      const exists = resolvedFile ? fs.existsSync(resolvedFile) : false;
      const derivedFolder =
        typeof asset.folder === 'string'
          ? asset.folder
          : deriveFolderFromRelativePath(asset.relativePath);
      assets.push({
        ...asset,
        folder: derivedFolder,
        missing: !exists,
      });
    }
    return assets;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

export async function writeAssetsManifest(
  paths: ProjectMediaPaths,
  assets: MediaAsset[],
): Promise<void> {
  ensureProjectAssetDirs(paths);
  const serializable = assets.map(({missing: _missing, ...rest}) => rest);
  await fsp.writeFile(paths.manifestPath, JSON.stringify(serializable, null, 2), 'utf-8');
}

export function sanitizeAssetFilename(originalName: string): string {
  const base = path.basename(originalName || 'asset');
  const ext = path.extname(base).toLowerCase();
  const stem = path
    .basename(base, path.extname(base))
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${stem || 'asset'}${ext}`;
}

export function allocateUniqueAssetPath(
  targetDir: string,
  sanitizedFilename: string,
): {filename: string; absolutePath: string} {
  const ext = path.extname(sanitizedFilename);
  const stem = path.basename(sanitizedFilename, ext);
  let candidate = sanitizedFilename;
  let counter = 1;

  while (fs.existsSync(path.resolve(targetDir, candidate))) {
    candidate = `${stem}-${counter}${ext}`;
    counter += 1;
  }

  return {
    filename: candidate,
    absolutePath: path.resolve(targetDir, candidate),
  };
}
