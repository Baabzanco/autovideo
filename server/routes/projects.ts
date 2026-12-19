import {Router, type Request, type Response} from 'express';
import {
  deleteProject,
  duplicateOrSaveAsProject,
  listProjects,
  readProject,
  saveProject,
} from '../services/projectStore';

export const projectsRouter = Router();

projectsRouter.get('/', async (_req: Request, res: Response) => {
  try {
    const projects = await listProjects();
    res.json({projects});
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to list projects.',
    });
  }
});

projectsRouter.get('/:id', async (req: Request, res: Response) => {
  try {
    const loaded = await readProject(req.params.id);
    res.json(loaded);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to read project.';
    const status = message.includes('does not exist') ? 404 : 400;
    res.status(status).json({error: message});
  }
});

projectsRouter.post('/', async (req: Request, res: Response) => {
  try {
    const body = req.body as {projectId?: unknown; project?: unknown} | undefined;
    const rawId =
      typeof body?.projectId === 'string'
        ? body.projectId
        : (body?.project as {projectId?: unknown} | undefined)?.projectId;
    if (typeof rawId !== 'string' || !rawId.trim()) {
      res.status(400).json({error: 'projectId is required.'});
      return;
    }
    const payload = body?.project ?? req.body;
    const saved = await saveProject(rawId, payload);
    res.status(201).json({project: saved});
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to save project.',
    });
  }
});

projectsRouter.put('/:id', async (req: Request, res: Response) => {
  try {
    const body = req.body as {project?: unknown} | undefined;
    const payload = body?.project ?? req.body;
    const saved = await saveProject(req.params.id, payload);
    res.json({project: saved});
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to save project.',
    });
  }
});

projectsRouter.post('/:id/save-as', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      targetProjectId?: unknown;
      name?: unknown;
      project?: unknown;
    };
    if (typeof body.targetProjectId !== 'string' || !body.targetProjectId.trim()) {
      res.status(400).json({error: 'targetProjectId is required.'});
      return;
    }
    const result = await duplicateOrSaveAsProject({
      sourceProjectId: req.params.id,
      targetProjectId: body.targetProjectId,
      newName: typeof body.name === 'string' ? body.name : undefined,
      overrideProject: body.project,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to save project as new copy.',
    });
  }
});

projectsRouter.post('/:id/duplicate', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {targetProjectId?: unknown; name?: unknown};
    if (typeof body.targetProjectId !== 'string' || !body.targetProjectId.trim()) {
      res.status(400).json({error: 'targetProjectId is required.'});
      return;
    }
    const result = await duplicateOrSaveAsProject({
      sourceProjectId: req.params.id,
      targetProjectId: body.targetProjectId,
      newName: typeof body.name === 'string' ? body.name : undefined,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to duplicate project.',
    });
  }
});

projectsRouter.delete('/:id', async (req: Request, res: Response) => {
  try {
    await deleteProject(req.params.id);
    res.json({deleted: true, projectId: req.params.id});
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete project.';
    const status = message.includes('does not exist') ? 404 : 400;
    res.status(status).json({error: message});
  }
});
