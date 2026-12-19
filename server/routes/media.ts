import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Router, type NextFunction, type Request, type Response} from 'express';
import multer from 'multer';
import {
  getMediaAssetTypeFromFilename,
  type MediaAsset,
} from '../../src/types/media';
import {probeMediaFile} from '../services/mediaProbe';
import {
  allocateUniqueAssetPath,
  ensureMediaFolder,
  ensureProjectAssetDirs,
  listMediaFolders,
  readAssetsManifest,
  resolveContainedAssetPath,
  resolveContainedFolderPath,
  resolveProjectMediaPaths,
  sanitizeAssetFilename,
  sanitizeFolderPath,
  writeAssetsManifest,
} from '../services/mediaStore';

const uploadTempDir = path.resolve(os.tmpdir(), 'autovideogenerator-uploads');
fs.mkdirSync(uploadTempDir, {recursive: true});

const upload = multer({
  dest: uploadTempDir,
  limits: {
    fileSize: 250 * 1024 * 1024,
    files: 100,
  },
  fileFilter: (_req, file, cb) => {
    const assetType = getMediaAssetTypeFromFilename(file.originalname);
    if (!assetType) {
      cb(new Error(`Unsupported media file type: ${file.originalname}`));
      return;
    }
    cb(null, true);
  },
});

function handleMultipart(req: Request, res: Response, next: NextFunction): void {
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.includes('multipart/form-data')) {
    next();
    return;
  }

  upload.array('files', 100)(req, res, (err) => {
    if (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'File upload failed.'});
      return;
    }
    next();
  });
}

async function copyFileSafe(srcPath: string, destPath: string): Promise<void> {
  try {
    await fsp.rename(srcPath, destPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EXDEV') {
      await fsp.copyFile(srcPath, destPath);
      await fsp.unlink(srcPath);
    } else {
      throw err;
    }
  }
}

function isAssetInsideFolder(asset: MediaAsset, folder: string): boolean {
  const assetFolder = (asset.folder ?? '').replace(/\\/g, '/');
  return assetFolder === folder || assetFolder.startsWith(`${folder}/`);
}

export const mediaRouter = Router();

mediaRouter.get('/list', async (req: Request, res: Response) => {
  try {
    const paths = resolveProjectMediaPaths(req.query.projectId);
    const [assets, folders] = await Promise.all([
      readAssetsManifest(paths),
      listMediaFolders(paths),
    ]);
    const missingCount = assets.filter((asset) => asset.missing).length;
    res.json({
      projectId: paths.projectId,
      assets,
      folders,
      missingCount,
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to list assets.'});
  }
});

mediaRouter.post('/folders', async (req: Request, res: Response) => {
  try {
    const body = req.body as {projectId?: unknown; folder?: unknown} | undefined;
    const rawProjectId = req.query.projectId ?? body?.projectId;
    const rawFolder = body?.folder;
    const paths = resolveProjectMediaPaths(rawProjectId);
    const folder = sanitizeFolderPath(rawFolder);
    if (!folder) {
      res.status(400).json({error: 'Folder name cannot be empty.'});
      return;
    }
    await ensureMediaFolder(paths, folder);
    const folders = await listMediaFolders(paths);
    res.status(201).json({
      projectId: paths.projectId,
      folder,
      folders,
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to create folder.'});
  }
});

mediaRouter.delete('/folders', async (req: Request, res: Response) => {
  try {
    const body = req.body as {projectId?: unknown; folder?: unknown; deleteFiles?: unknown} | undefined;
    const rawProjectId = req.query.projectId ?? body?.projectId;
    const rawFolder = req.query.folder ?? body?.folder;
    const deleteFiles =
      req.query.deleteFiles === 'true' || body?.deleteFiles === true;

    const paths = resolveProjectMediaPaths(rawProjectId);
    const folder = sanitizeFolderPath(rawFolder);
    if (!folder) {
      res.status(400).json({error: 'Cannot delete the root assets folder.'});
      return;
    }

    const folderAbsPath = resolveContainedFolderPath(paths, folder);
    const existingAssets = await readAssetsManifest(paths);
    const assetsInFolder = existingAssets.filter((asset) => isAssetInsideFolder(asset, folder));

    if (assetsInFolder.length > 0 && !deleteFiles) {
      res.status(409).json({
        error: `Folder "${folder}" contains ${assetsInFolder.length} file(s). Enable delete files to remove it.`,
      });
      return;
    }

    if (assetsInFolder.length > 0) {
      const remaining = existingAssets.filter((asset) => !isAssetInsideFolder(asset, folder));
      await writeAssetsManifest(paths, remaining);
    }

    if (fs.existsSync(folderAbsPath)) {
      await fsp.rm(folderAbsPath, {recursive: true, force: true});
    }

    const folders = await listMediaFolders(paths);
    res.json({
      deleted: true,
      folder,
      removedAssetIds: assetsInFolder.map((a) => a.id),
      folders,
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete folder.'});
  }
});

mediaRouter.post('/import', handleMultipart, async (req: Request, res: Response) => {
  const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];

  try {
    const body = req.body as
      | {projectId?: unknown; folder?: unknown; paths?: unknown; sourcePaths?: unknown}
      | undefined;
    const rawProjectId = req.query.projectId ?? body?.projectId;
    const rawFolder = req.query.folder ?? body?.folder;
    const paths = resolveProjectMediaPaths(rawProjectId);
    ensureProjectAssetDirs(paths);

    const targetFolder = await ensureMediaFolder(paths, sanitizeFolderPath(rawFolder));
    const targetDir = resolveContainedFolderPath(paths, targetFolder);
    const relPrefix = targetFolder ? `assets/${targetFolder}` : 'assets';

    const existingAssets = await readAssetsManifest(paths);
    const importedAssets: MediaAsset[] = [];

    // 1. Handle uploaded multipart files
    for (const file of uploadedFiles) {
      const assetType = getMediaAssetTypeFromFilename(file.originalname);
      if (!assetType) {
        await fsp.unlink(file.path).catch(() => undefined);
        continue;
      }

      const sanitized = sanitizeAssetFilename(file.originalname);
      const {filename, absolutePath} = allocateUniqueAssetPath(targetDir, sanitized);
      await copyFileSafe(file.path, absolutePath);

      const stats = await fsp.stat(absolutePath);
      const probe = await probeMediaFile(absolutePath, assetType);

      const asset: MediaAsset = {
        id: crypto.randomUUID(),
        name: path.basename(file.originalname),
        type: assetType,
        relativePath: `${relPrefix}/${filename}`,
        folder: targetFolder,
        durationSeconds: probe.durationSeconds,
        width: probe.width,
        height: probe.height,
        codec: probe.codec,
        sizeBytes: stats.size,
        importedAt: new Date().toISOString(),
        missing: false,
      };

      importedAssets.push(asset);
    }

    // 2. Handle JSON server-side source paths if provided
    const rawPaths = Array.isArray(body?.paths)
      ? body.paths
      : Array.isArray(body?.sourcePaths)
        ? body.sourcePaths
        : [];

    for (const rawSource of rawPaths) {
      if (typeof rawSource !== 'string' || rawSource.trim() === '' || rawSource.includes('\0')) {
        throw new Error('Invalid source file path.');
      }
      const resolvedSource = path.resolve(rawSource.trim());
      const assetType = getMediaAssetTypeFromFilename(resolvedSource);
      if (!assetType) {
        throw new Error(`Unsupported media file type: ${path.basename(resolvedSource)}`);
      }

      const sourceStats = await fsp.stat(resolvedSource).catch(() => null);
      if (!sourceStats || !sourceStats.isFile()) {
        throw new Error(`Source file not found: ${resolvedSource}`);
      }

      const sanitized = sanitizeAssetFilename(path.basename(resolvedSource));
      const {filename, absolutePath} = allocateUniqueAssetPath(targetDir, sanitized);
      await fsp.copyFile(resolvedSource, absolutePath);

      const probe = await probeMediaFile(absolutePath, assetType);
      const asset: MediaAsset = {
        id: crypto.randomUUID(),
        name: path.basename(resolvedSource),
        type: assetType,
        relativePath: `${relPrefix}/${filename}`,
        folder: targetFolder,
        durationSeconds: probe.durationSeconds,
        width: probe.width,
        height: probe.height,
        codec: probe.codec,
        sizeBytes: sourceStats.size,
        importedAt: new Date().toISOString(),
        missing: false,
      };

      importedAssets.push(asset);
    }

    if (importedAssets.length === 0) {
      res.status(400).json({error: 'No valid media files or source paths provided.'});
      return;
    }

    const updated = [...existingAssets, ...importedAssets];
    await writeAssetsManifest(paths, updated);
    const folders = await listMediaFolders(paths);

    res.status(201).json({
      projectId: paths.projectId,
      assets: importedAssets,
      folders,
    });
  } catch (err) {
    // Cleanup any remaining temp files on failure
    for (const file of uploadedFiles) {
      await fsp.unlink(file.path).catch(() => undefined);
    }
    res.status(400).json({error: err instanceof Error ? err.message : 'Media import failed.'});
  }
});

mediaRouter.delete('/:id', async (req: Request, res: Response) => {
  try {
    const rawProjectId = req.query.projectId ?? (req.body as Record<string, unknown> | undefined)?.projectId;
    const paths = resolveProjectMediaPaths(rawProjectId);
    const assetId = req.params.id;
    const deleteFile =
      req.query.deleteFile === 'true' ||
      (req.body as Record<string, unknown> | undefined)?.deleteFile === true;

    const existingAssets = await readAssetsManifest(paths);
    const target = existingAssets.find((item) => item.id === assetId);
    if (!target) {
      res.status(404).json({error: `Media asset "${assetId}" not found.`});
      return;
    }

    const remaining = existingAssets.filter((item) => item.id !== assetId);
    await writeAssetsManifest(paths, remaining);

    let fileDeleted = false;
    if (deleteFile) {
      const resolvedFile = resolveContainedAssetPath(paths, target.relativePath);
      if (resolvedFile && fs.existsSync(resolvedFile)) {
        await fsp.unlink(resolvedFile);
        fileDeleted = true;
      }
    }

    res.json({
      deleted: true,
      id: assetId,
      fileDeleted,
    });
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete asset.'});
  }
});
