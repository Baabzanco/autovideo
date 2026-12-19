import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Router, type NextFunction, type Request, type Response} from 'express';
import multer from 'multer';
import {
  compileCustomMotionBundle,
  deleteCustomMotion,
  importFolderFilesMotion,
  importSingleTsxMotion,
  importZipMotionPackage,
  readMotionSourceCode,
  saveCustomMotionSourceCode,
  scanCustomMotions,
  validateTsxMotionCode,
} from '../services/motionStore';

const motionUploadTempDir = path.resolve(os.tmpdir(), 'autovideogenerator-motion-uploads');
fs.mkdirSync(motionUploadTempDir, {recursive: true});

const upload = multer({
  dest: motionUploadTempDir,
  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 100,
  },
});

function handleMotionMultipart(req: Request, res: Response, next: NextFunction): void {
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.includes('multipart/form-data')) {
    next();
    return;
  }

  upload.array('files', 100)(req, res, (err) => {
    if (err) {
      res.status(400).json({error: err instanceof Error ? err.message : 'Upload failed.'});
      return;
    }
    next();
  });
}

export const motionsRouter = Router();

motionsRouter.get('/', async (_req: Request, res: Response) => {
  try {
    const result = await scanCustomMotions();
    res.json(result);
  } catch (err) {
    res.status(500).json({error: err instanceof Error ? err.message : 'Failed to scan motions.'});
  }
});

motionsRouter.post('/validate', async (req: Request, res: Response) => {
  try {
    const code = (req.body as {code?: unknown} | undefined)?.code;
    if (typeof code !== 'string') {
      res.status(400).json({valid: false, error: 'Code must be a string.'});
      return;
    }
    const result = await validateTsxMotionCode(code);
    res.json(result);
  } catch (err) {
    res.status(400).json({
      valid: false,
      error: err instanceof Error ? err.message : 'Validation failed.',
    });
  }
});

motionsRouter.get('/:id/code', async (req: Request, res: Response) => {
  try {
    const result = await readMotionSourceCode(req.params.id);
    res.json(result);
  } catch (err) {
    res.status(404).json({error: err instanceof Error ? err.message : 'Motion not found.'});
  }
});

motionsRouter.put('/:id/code', async (req: Request, res: Response) => {
  try {
    const code = (req.body as {code?: unknown} | undefined)?.code;
    if (typeof code !== 'string') {
      res.status(400).json({error: 'Code must be a string.'});
      return;
    }
    const definition = await saveCustomMotionSourceCode(req.params.id, code);
    res.json({motion: definition});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to save motion code.'});
  }
});

motionsRouter.get('/:id/bundle.mjs', async (req: Request, res: Response) => {
  try {
    const jsCode = await compileCustomMotionBundle(req.params.id);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(jsCode);
  } catch (err) {
    res.status(404).json({error: err instanceof Error ? err.message : 'Failed to bundle motion.'});
  }
});

motionsRouter.post('/import', handleMotionMultipart, async (req: Request, res: Response) => {
  const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];

  try {
    // Case 1: JSON body import (single TSX code + optional metadata)
    if (uploadedFiles.length === 0) {
      const body = req.body as Record<string, unknown> | undefined;
      if (body && typeof body.code === 'string') {
        const motion = await importSingleTsxMotion({
          id: typeof body.id === 'string' ? body.id : undefined,
          name: typeof body.name === 'string' ? body.name : undefined,
          description: typeof body.description === 'string' ? body.description : undefined,
          category: typeof body.category === 'string' ? body.category : undefined,
          defaultDurationInFrames:
            typeof body.defaultDurationInFrames === 'number'
              ? body.defaultDurationInFrames
              : undefined,
          configSchema: Array.isArray(body.configSchema) ? body.configSchema : undefined,
          code: body.code,
        });
        res.status(201).json({motion});
        return;
      }

      res.status(400).json({error: 'Provide a .tsx file, motion folder, .zip package, or TSX code payload.'});
      return;
    }

    // Case 2: Single ZIP archive
    if (
      uploadedFiles.length === 1 &&
      path.extname(uploadedFiles[0].originalname).toLowerCase() === '.zip'
    ) {
      const motion = await importZipMotionPackage(uploadedFiles[0].path);
      res.status(201).json({motion});
      return;
    }

    // Case 3: Single TSX file
    if (
      uploadedFiles.length === 1 &&
      path.extname(uploadedFiles[0].originalname).toLowerCase() === '.tsx'
    ) {
      const code = await fsp.readFile(uploadedFiles[0].path, 'utf-8');
      const body = (req.body ?? {}) as Record<string, unknown>;
      const motion = await importSingleTsxMotion({
        id: typeof body.id === 'string' ? body.id : undefined,
        name: typeof body.name === 'string' ? body.name : undefined,
        description: typeof body.description === 'string' ? body.description : undefined,
        category: typeof body.category === 'string' ? body.category : undefined,
        code,
        filename: uploadedFiles[0].originalname,
      });
      res.status(201).json({motion});
      return;
    }

    // Case 4: Folder package (multiple uploaded files with relativePaths)
    const rawRelativePaths = (req.body as {relativePaths?: unknown} | undefined)?.relativePaths;
    let parsedRelPaths: string[] = [];
    if (typeof rawRelativePaths === 'string') {
      const parsed = JSON.parse(rawRelativePaths);
      if (Array.isArray(parsed)) parsedRelPaths = parsed.map(String);
    } else if (Array.isArray(rawRelativePaths)) {
      parsedRelPaths = rawRelativePaths.map(String);
    }

    const folderFiles = uploadedFiles.map((file, index) => ({
      relativePath: parsedRelPaths[index] || file.originalname,
      tempPath: file.path,
    }));

    const motion = await importFolderFilesMotion(folderFiles);
    res.status(201).json({motion});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Motion import failed.'});
  } finally {
    for (const file of uploadedFiles) {
      await fsp.unlink(file.path).catch(() => undefined);
    }
  }
});

motionsRouter.delete('/:id', async (req: Request, res: Response) => {
  try {
    await deleteCustomMotion(req.params.id);
    res.json({deleted: true, id: req.params.id});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Failed to delete motion.'});
  }
});
