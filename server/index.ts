import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import cors from 'cors';
import dotenv from 'dotenv';
import express, {type NextFunction, type Request, type Response} from 'express';
import {mediaRouter} from './routes/media';
import {motionsRouter} from './routes/motions';
import {projectsRouter} from './routes/projects';
import {renderRouter} from './routes/render';
import {waveformRouter} from './routes/waveform';
import {setActiveServerPort} from './render/remotionRenderer';
import {CUSTOM_MOTIONS_DIR, MOTIONS_ROOT_DIR} from './services/motionStore';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function resolvePort(): number {
  const portArg = process.argv.find((arg) => arg.startsWith('--port='));
  if (portArg) {
    const parsed = Number(portArg.slice('--port='.length));
    if (Number.isInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }

  const envPort = Number(process.env.API_PORT || process.env.PORT || 3001);
  return Number.isInteger(envPort) && envPort > 0 ? envPort : 3001;
}

const app = express();
const port = resolvePort();

const projectsDir = path.resolve(rootDir, 'projects');
const publicAssetsDir = path.resolve(rootDir, 'public', 'assets');
const distDir = path.resolve(rootDir, 'dist');
const distIndexPath = path.resolve(distDir, 'index.html');

fs.mkdirSync(projectsDir, {recursive: true});
fs.mkdirSync(publicAssetsDir, {recursive: true});
fs.mkdirSync(CUSTOM_MOTIONS_DIR, {recursive: true});

app.use(cors());
app.use(express.json({limit: '25mb'}));

app.use('/projects', express.static(projectsDir));
app.use('/public/assets', express.static(publicAssetsDir));
app.use('/assets', express.static(publicAssetsDir));
app.use('/motions', express.static(MOTIONS_ROOT_DIR));

function handleHealth(_req: Request, res: Response): void {
  res.json({
    status: 'ok',
    service: 'autovideogenerator-studio',
    timestamp: new Date().toISOString(),
  });
}

app.get('/api/health', handleHealth);
app.get('/health', handleHealth);
app.use('/api/media', mediaRouter);
app.use('/api/motions', motionsRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/render', renderRouter);
app.use('/api/waveform', waveformRouter);

const isDevPortFlag = process.argv.some((arg) => arg.startsWith('--port='));
if (!isDevPortFlag && fs.existsSync(distIndexPath)) {
  app.use(express.static(distDir));
  app.get('*', (req: Request, res: Response, next) => {
    if (
      req.path.startsWith('/api/') ||
      req.path.startsWith('/projects/') ||
      req.path.startsWith('/public/assets/') ||
      req.path.startsWith('/assets/')
    ) {
      next();
      return;
    }
    res.sendFile(distIndexPath);
  });
}

app.all('/api/*', (req: Request, res: Response) => {
  res.status(404).json({error: `API endpoint not found: ${req.method} ${req.path}`});
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const typed = err as {status?: number; statusCode?: number; type?: string; message?: string};
  const status =
    typeof typed?.status === 'number'
      ? typed.status
      : typeof typed?.statusCode === 'number'
        ? typed.statusCode
        : 500;
  let message = typed?.message || 'Unexpected server error.';
  if (typed?.type === 'entity.too.large') {
    message = 'Request payload is too large.';
  } else if (err instanceof SyntaxError && status === 400) {
    message = 'Invalid JSON request body.';
  }

  if (res.headersSent) {
    res.end();
    return;
  }

  if (req.path.startsWith('/api')) {
    res.status(status).json({error: message});
    return;
  }

  res.status(status).type('text/plain').send(message);
});

app.listen(port, '0.0.0.0', () => {
  setActiveServerPort(port);
  console.log(`AutoVideoGenerator Studio server listening on http://localhost:${port}`);
});
