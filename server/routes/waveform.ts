import {spawn} from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import {Router, type Request, type Response} from 'express';
import {
  readAssetsManifest,
  resolveContainedAssetPath,
  resolveProjectMediaPaths,
} from '../services/mediaStore';

export interface WaveformResult {
  available: boolean;
  assetId: string;
  samples: number;
  peaks: number[];
  reason?: string;
}

const waveformCache = new Map<string, WaveformResult>();
const MAX_PCM_BYTES = 24 * 1024 * 1024; // ~12.5 minutes at 8kHz mono f32le

function extractFfmpegPeaks(
  filePath: string,
  sampleCount: number,
): Promise<{available: boolean; peaks: number[]; reason?: string}> {
  return new Promise((resolve) => {
    const args = [
      '-v',
      'error',
      '-i',
      filePath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '8000',
      '-f',
      'f32le',
      'pipe:1',
    ];

    const proc = spawn('ffmpeg', args, {stdio: ['ignore', 'pipe', 'pipe']});
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let stderrText = '';
    let settled = false;

    const finish = (result: {available: boolean; peaks: number[]; reason?: string}) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      finish({available: false, peaks: [], reason: 'Waveform extraction timed out.'});
    }, 15000);

    proc.stdout.on('data', (chunk: Buffer) => {
      if (totalBytes >= MAX_PCM_BYTES) return;
      const remaining = MAX_PCM_BYTES - totalBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      chunks.push(slice);
      totalBytes += slice.length;
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      if (stderrText.length < 2000) {
        stderrText += chunk.toString('utf-8');
      }
    });

    proc.on('error', (err) => {
      const code = (err as NodeJS.ErrnoException).code;
      finish({
        available: false,
        peaks: [],
        reason:
          code === 'ENOENT'
            ? 'ffmpeg is not installed on this server.'
            : err.message || 'Failed to invoke ffmpeg.',
      });
    });

    proc.on('close', (code) => {
      const pcmBuffer = Buffer.concat(chunks);
      const floatCount = Math.floor(pcmBuffer.length / 4);

      if (code !== 0 || floatCount === 0) {
        finish({
          available: false,
          peaks: [],
          reason:
            stderrText.trim() || 'No decodable audio stream found for waveform extraction.',
        });
        return;
      }

      const rawBuckets = new Array<number>(sampleCount).fill(0);
      let globalMax = 0;

      for (let i = 0; i < floatCount; i += 1) {
        const sample = Math.abs(pcmBuffer.readFloatLE(i * 4));
        if (!Number.isFinite(sample)) continue;
        const bucket = Math.min(
          sampleCount - 1,
          Math.floor((i / floatCount) * sampleCount),
        );
        if (sample > rawBuckets[bucket]) {
          rawBuckets[bucket] = sample;
        }
        if (sample > globalMax) {
          globalMax = sample;
        }
      }

      const divisor = globalMax > 0.0001 ? globalMax : 1;
      const peaks = rawBuckets.map((val) =>
        Number(Math.min(1, Math.max(0, val / divisor)).toFixed(4)),
      );

      finish({available: true, peaks});
    });
  });
}

export const waveformRouter = Router();

waveformRouter.get('/', async (req: Request, res: Response) => {
  try {
    const projectId =
      typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
    const assetId = typeof req.query.assetId === 'string' ? req.query.assetId.trim() : '';
    const requestedSamples = Number(req.query.samples ?? 120);
    const samples = Number.isFinite(requestedSamples)
      ? Math.max(24, Math.min(360, Math.round(requestedSamples)))
      : 120;

    if (!assetId) {
      res.status(400).json({error: 'assetId query parameter is required.'});
      return;
    }

    const paths = resolveProjectMediaPaths(projectId);
    const assets = await readAssetsManifest(paths);
    const asset = assets.find((item) => item.id === assetId);
    if (!asset) {
      res.status(404).json({error: `Asset "${assetId}" not found.`});
      return;
    }

    if (asset.type !== 'audio' && asset.type !== 'video') {
      res.status(400).json({error: `Asset "${asset.name}" is not an audio or video file.`});
      return;
    }

    const resolvedFile = resolveContainedAssetPath(paths, asset.relativePath);
    if (!resolvedFile || !fs.existsSync(resolvedFile)) {
      res.status(404).json({
        available: false,
        assetId: asset.id,
        samples,
        peaks: [],
        reason: `Audio file missing on disk: ${asset.relativePath}`,
      });
      return;
    }

    const stat = await fsp.stat(resolvedFile);
    const cacheKey = `${paths.projectId}:${asset.id}:${samples}:${stat.mtimeMs}`;
    const cached = waveformCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const extracted = await extractFfmpegPeaks(resolvedFile, samples);
    const payload: WaveformResult = {
      available: extracted.available,
      assetId: asset.id,
      samples,
      peaks: extracted.peaks,
      ...(extracted.reason ? {reason: extracted.reason} : {}),
    };

    if (extracted.available) {
      waveformCache.set(cacheKey, payload);
    }

    res.json(payload);
  } catch (err) {
    res.status(400).json({
      available: false,
      peaks: [],
      error: err instanceof Error ? err.message : 'Failed to extract waveform.',
    });
  }
});
