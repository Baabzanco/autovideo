import fs from 'node:fs';
import path from 'node:path';
import {Router, type Request, type Response} from 'express';
import {
  cancelRenderJob,
  getRenderJobStatus,
  listRenderJobs,
  listSuggestedOutputFolders,
  startRenderJob,
  subscribeRenderJob,
  validateBeforeRender,
  type RenderStartInput,
} from '../render/remotionRenderer';
import {sanitizeProjectId} from '../services/mediaStore';

export const renderRouter = Router();

renderRouter.get('/folders', (req: Request, res: Response) => {
  try {
    const projectId = sanitizeProjectId(req.query.projectId);
    res.json({folders: listSuggestedOutputFolders(projectId)});
  } catch (err) {
    res.status(400).json({error: err instanceof Error ? err.message : 'Invalid projectId.'});
  }
});

renderRouter.get('/jobs', (_req: Request, res: Response) => {
  res.json({jobs: listRenderJobs()});
});

renderRouter.post('/validate', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as RenderStartInput;
    const result = await validateBeforeRender(body);
    res.json(result);
  } catch (err) {
    res.status(400).json({
      valid: false,
      errors: [err instanceof Error ? err.message : 'Validation failed.'],
      warnings: [],
      issues: [],
    });
  }
});

renderRouter.post('/start', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as RenderStartInput;
    const job = await startRenderJob(body);
    res.status(202).json({job});
  } catch (err) {
    const typed = err as Error & {issues?: unknown; errors?: string[]};
    res.status(400).json({
      error: typed.message || 'Unable to start render.',
      errors: typed.errors ?? [typed.message || 'Unable to start render.'],
      issues: typed.issues ?? [],
    });
  }
});

renderRouter.get('/:jobId/status', (req: Request, res: Response) => {
  const status = getRenderJobStatus(req.params.jobId);
  if (!status) {
    res.status(404).json({error: 'Render job not found.'});
    return;
  }
  res.json({job: status});
});

renderRouter.get('/:jobId/events', (req: Request, res: Response) => {
  const initial = getRenderJobStatus(req.params.jobId);
  if (!initial) {
    res.status(404).json({error: 'Render job not found.'});
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendState = (state: unknown) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`data: ${JSON.stringify(state)}\n\n`);
  };

  sendState(initial);

  if (
    initial.status === 'completed' ||
    initial.status === 'failed' ||
    initial.status === 'cancelled'
  ) {
    res.end();
    return;
  }

  const unsubscribe = subscribeRenderJob(req.params.jobId, (nextState) => {
    sendState(nextState);
    if (
      nextState.status === 'completed' ||
      nextState.status === 'failed' ||
      nextState.status === 'cancelled'
    ) {
      unsubscribe?.();
      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
    }
  });

  req.on('close', () => {
    unsubscribe?.();
  });
});

renderRouter.post('/:jobId/cancel', (req: Request, res: Response) => {
  const job = cancelRenderJob(req.params.jobId);
  if (!job) {
    res.status(404).json({error: 'Render job not found.'});
    return;
  }
  res.json({job});
});

renderRouter.get('/:jobId/download', (req: Request, res: Response) => {
  const job = getRenderJobStatus(req.params.jobId);
  if (!job) {
    res.status(404).json({error: 'Render job not found.'});
    return;
  }
  if (job.status !== 'completed' || !job.outputPath || !fs.existsSync(job.outputPath)) {
    res.status(400).json({error: 'Rendered output file is not ready.'});
    return;
  }
  const filename = path.basename(job.outputPath);
  res.download(job.outputPath, filename);
});
