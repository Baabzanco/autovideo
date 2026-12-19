import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {
  renderCompositionStill,
  setActiveServerPort,
  validateBeforeRender,
} from '../../server/render/remotionRenderer';
import {mediaRouter} from '../../server/routes/media';
import {motionsRouter} from '../../server/routes/motions';
import {projectsRouter} from '../../server/routes/projects';
import {renderRouter} from '../../server/routes/render';
import {waveformRouter} from '../../server/routes/waveform';
import {
  CUSTOM_MOTIONS_DIR,
  MOTIONS_ROOT_DIR,
  compileCustomMotionBundle,
  scanCustomMotions,
} from '../../server/services/motionStore';
import {PROJECTS_ROOT_DIR} from '../../server/services/mediaStore';
import {listBuiltInMotions} from '../../src/services/motionRegistry';
import {DEFAULT_PROJECT_SETTINGS} from '../../src/types/project';
import {serializeProjectFile} from '../../src/types/projectFile';
import {createDefaultTracks} from '../../src/types/timeline';

const TEST_PROJECT_ID = '_test_integration_studio';
const TEST_DUP_PROJECT_ID = '_test_integration_studio_dup';
const TEST_CUSTOM_MOTION_ID = '_test_int_custom_title';
const LOOSE_FILE_PATH = path.resolve(CUSTOM_MOTIONS_DIR, '_loose_unvalidated.tsx');

let server: http.Server;
let baseUrl = '';
let tempWorkDir = '';

function generateTestPng(outputPath: string, color = '0x1e293b'): void {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `color=c=${color}:s=640x360:d=0.1`,
      '-frames:v',
      '1',
      outputPath,
    ],
    {stdio: 'pipe'},
  );
}

function generateTestWav(outputPath: string, durationSec = 2, freq = 440): void {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${freq}:duration=${durationSec}`,
      '-ar',
      '48000',
      '-ac',
      '1',
      outputPath,
    ],
    {stdio: 'pipe'},
  );
}

describe('Studio Integration: Media, Motions, Projects, RenderStill, Audio Sync', () => {
  beforeAll(async () => {
    tempWorkDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'avg-int-'));
    await fsp.rm(path.resolve(PROJECTS_ROOT_DIR, TEST_PROJECT_ID), {recursive: true, force: true});
    await fsp.rm(path.resolve(PROJECTS_ROOT_DIR, TEST_DUP_PROJECT_ID), {recursive: true, force: true});
    await fsp.rm(path.resolve(CUSTOM_MOTIONS_DIR, TEST_CUSTOM_MOTION_ID), {
      recursive: true,
      force: true,
    });
    await fsp.rm(LOOSE_FILE_PATH, {force: true});

    const app = express();
    app.use(cors());
    app.use(express.json({limit: '10mb'}));
    app.use('/projects', express.static(PROJECTS_ROOT_DIR));
    app.use('/motions', express.static(MOTIONS_ROOT_DIR));
    app.use('/api/media', mediaRouter);
    app.use('/api/motions', motionsRouter);
    app.use('/api/projects', projectsRouter);
    app.use('/api/render', renderRouter);
    app.use('/api/waveform', waveformRouter);

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;
    baseUrl = `http://127.0.0.1:${port}`;
    setActiveServerPort(port);
  });

  afterAll(async () => {
    setActiveServerPort(0);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fsp.rm(path.resolve(PROJECTS_ROOT_DIR, TEST_PROJECT_ID), {recursive: true, force: true});
    await fsp.rm(path.resolve(PROJECTS_ROOT_DIR, TEST_DUP_PROJECT_ID), {recursive: true, force: true});
    await fsp.rm(path.resolve(CUSTOM_MOTIONS_DIR, TEST_CUSTOM_MOTION_ID), {
      recursive: true,
      force: true,
    });
    await fsp.rm(LOOSE_FILE_PATH, {force: true});
    if (tempWorkDir) {
      await fsp.rm(tempWorkDir, {recursive: true, force: true});
    }
  });

  it('imports media with ffprobe metadata and extracts real ffmpeg waveform peaks', async () => {
    const imgPath = path.join(tempWorkDir, 'frame.png');
    const wavPath = path.join(tempWorkDir, 'tone.wav');
    generateTestPng(imgPath, '0x0ea5e9');
    generateTestWav(wavPath, 2, 520);

    const form = new FormData();
    form.append('files', new Blob([await fsp.readFile(imgPath)], {type: 'image/png'}), 'frame.png');
    form.append('files', new Blob([await fsp.readFile(wavPath)], {type: 'audio/wav'}), 'tone.wav');

    const res = await fetch(`${baseUrl}/api/media/import?projectId=${TEST_PROJECT_ID}`, {
      method: 'POST',
      body: form,
    });
    expect(res.status).toBe(201);
    const json = (await res.json()) as {
      assets: Array<{id: string; name: string; type: string; width?: number; height?: number; durationSeconds?: number; relativePath: string}>;
    };
    expect(json.assets).toHaveLength(2);

    const imgAsset = json.assets.find((a) => a.type === 'image')!;
    const audAsset = json.assets.find((a) => a.type === 'audio')!;
    expect(imgAsset.width).toBe(640);
    expect(imgAsset.height).toBe(360);
    expect(imgAsset.relativePath).toMatch(/^assets\//);
    expect(audAsset.durationSeconds).toBeCloseTo(2, 1);

    const wfRes = await fetch(
      `${baseUrl}/api/waveform?projectId=${TEST_PROJECT_ID}&assetId=${audAsset.id}&samples=48`,
    );
    expect(wfRes.status).toBe(200);
    const wfJson = (await wfRes.json()) as {available: boolean; peaks: number[]};
    expect(wfJson.available).toBe(true);
    expect(wfJson.peaks).toHaveLength(48);
    expect(Math.max(...wfJson.peaks)).toBeGreaterThan(0.5);
  });

  it('rejects loose unvalidated TSX files and registers + bundles validated custom motions', async () => {
    await fsp.mkdir(CUSTOM_MOTIONS_DIR, {recursive: true});
    await fsp.writeFile(LOOSE_FILE_PATH, 'export default function Bad() { return null; }', 'utf-8');

    const scanWithLoose = await scanCustomMotions();
    expect(
      scanWithLoose.invalidFolders.some((f) => f.folder === '_loose_unvalidated.tsx'),
    ).toBe(true);
    expect(
      scanWithLoose.motions.some((m) => m.id === '_loose_unvalidated'),
    ).toBe(false);

    const customCode = `import type {FC} from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';

export const CustomIntegrationTitle: FC<{headline?: string}> = ({headline = 'Integration'}) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 10], [0, 1], {extrapolateRight: 'clamp'});
  return (
    <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center'}}>
      <div style={{opacity, color: '#ffffff', fontSize: 48, fontWeight: 700}}>{headline}</div>
    </AbsoluteFill>
  );
};
export default CustomIntegrationTitle;
`;

    const importRes = await fetch(`${baseUrl}/api/motions/import`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        id: TEST_CUSTOM_MOTION_ID,
        name: 'Custom Integration Title',
        description: 'Integration motion',
        category: 'Custom',
        defaultDurationInFrames: 60,
        code: customCode,
      }),
    });
    expect(importRes.status).toBe(201);

    const bundledJs = await compileCustomMotionBundle(TEST_CUSTOM_MOTION_ID);
    expect(bundledJs).toContain('__STUDIO_MOTION_RUNTIME__');
    expect(bundledJs).toContain('CustomIntegrationTitle');
  });

  it('renders a motion preview still via @remotion/renderer renderStill and validates audio sync', async () => {
    const mediaListRes = await fetch(`${baseUrl}/api/media/list?projectId=${TEST_PROJECT_ID}`);
    const mediaList = (await mediaListRes.json()) as {
      assets: Array<{id: string; name: string; type: 'image' | 'audio' | 'video'; relativePath: string; sizeBytes: number; importedAt: string; durationSeconds?: number}>;
    };
    const imgAsset = mediaList.assets.find((a) => a.type === 'image')!;
    const audAsset = mediaList.assets.find((a) => a.type === 'audio')!;

    const tracks = createDefaultTracks();
    const imgTrack = tracks.find((t) => t.type === 'image')!;
    const motTrack = tracks.find((t) => t.type === 'motion')!;
    const narTrack = tracks.find((t) => t.type === 'narration')!;

    imgTrack.clips.push({
      id: 'int-img-1',
      trackId: imgTrack.id,
      kind: 'image',
      assetId: imgAsset.id,
      startFrame: 0,
      endFrame: 60,
      fitMode: 'cover',
      motionType: 'zoomIn',
      motionParams: {intensity: 0.1},
      position: {x: 0, y: 0},
      scale: 1,
    });
    motTrack.clips.push({
      id: 'int-mot-1',
      trackId: motTrack.id,
      kind: 'motion',
      motionId: 'NotificationBell',
      startFrame: 10,
      endFrame: 50,
      props: {badgeText: 'Synced Bell', enableSound: true, soundVolume: 0.8},
    });
    motTrack.clips.push({
      id: 'int-mot-custom',
      trackId: motTrack.id,
      kind: 'motion',
      motionId: TEST_CUSTOM_MOTION_ID,
      startFrame: 0,
      endFrame: 60,
      props: {headline: 'Still Check'},
    });
    narTrack.clips.push({
      id: 'int-nar-1',
      trackId: narTrack.id,
      kind: 'audio',
      assetId: audAsset.id,
      startFrame: 0,
      endFrame: 60,
      volume: 0.8,
      fadeInFrames: 5,
      fadeOutFrames: 5,
      offsetFrames: 0,
      muted: false,
    });

    const settings = {
      ...DEFAULT_PROJECT_SETTINGS,
      name: 'Integration Still Project',
      width: 640,
      height: 360,
      fps: 30 as const,
      durationInFrames: 60,
      durationSeconds: 2,
      durationPolicy: 'fit-content' as const,
    };

    const preValidation = await validateBeforeRender({
      projectId: TEST_PROJECT_ID,
      settings,
      tracks,
      assets: mediaList.assets,
      motions: listBuiltInMotions(),
    });
    expect(preValidation.valid).toBe(true);
    expect(preValidation.compositionDurationInFrames).toBe(60);

    const stillPath = path.join(tempWorkDir, 'motion-preview.png');
    await renderCompositionStill({
      projectId: TEST_PROJECT_ID,
      settings,
      tracks,
      assets: mediaList.assets,
      motions: listBuiltInMotions(),
      frame: 20,
      outputPath: stillPath,
    });

    const stat = await fsp.stat(stillPath);
    expect(stat.size).toBeGreaterThan(1000);
  });

  it('saves, reopens, duplicates projects and emits clear warnings when an asset is missing on disk', async () => {
    const mediaListRes = await fetch(`${baseUrl}/api/media/list?projectId=${TEST_PROJECT_ID}`);
    const mediaList = (await mediaListRes.json()) as {
      assets: Array<{id: string; name: string; type: 'image' | 'audio' | 'video'; relativePath: string; sizeBytes: number; importedAt: string; durationSeconds?: number}>;
    };

    const tracks = createDefaultTracks();
    const imgTrack = tracks.find((t) => t.type === 'image')!;
    const imgAsset = mediaList.assets.find((a) => a.type === 'image')!;
    imgTrack.clips.push({
      id: 'proj-img-1',
      trackId: imgTrack.id,
      kind: 'image',
      assetId: imgAsset.id,
      startFrame: 0,
      endFrame: 60,
      fitMode: 'cover',
      motionType: 'static',
      motionParams: {},
      position: {x: 0, y: 0},
      scale: 1,
    });

    const payload = serializeProjectFile({
      projectId: TEST_PROJECT_ID,
      settings: {
        ...DEFAULT_PROJECT_SETTINGS,
        name: 'Saved Integration Project',
        width: 640,
        height: 360,
      },
      assets: mediaList.assets,
      tracks,
      motions: listBuiltInMotions(),
      timelineState: {
        currentFrame: 18,
        zoomPercent: 175,
        snapToFrames: true,
        smartMotionEnabled: true,
        selectedClipIds: ['proj-img-1'],
      },
    });

    const saveRes = await fetch(`${baseUrl}/api/projects/${TEST_PROJECT_ID}`, {
      method: 'PUT',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({project: payload}),
    });
    expect(saveRes.status).toBe(200);

    const reopenRes = await fetch(`${baseUrl}/api/projects/${TEST_PROJECT_ID}`);
    expect(reopenRes.status).toBe(200);
    const reopened = (await reopenRes.json()) as {
      project: typeof payload;
      missingAssets: unknown[];
      warnings: string[];
    };
    expect(reopened.missingAssets).toHaveLength(0);
    expect(reopened.project.timelineState.zoomPercent).toBe(175);
    expect(reopened.project.timelineState.currentFrame).toBe(18);
    expect(reopened.project.tracks.find((t) => t.type === 'image')?.clips).toHaveLength(1);

    // Duplicate project with assets intact before simulating missing file
    const dupRes = await fetch(`${baseUrl}/api/projects/${TEST_PROJECT_ID}/duplicate`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        targetProjectId: TEST_DUP_PROJECT_ID,
        name: 'Duplicated Project',
      }),
    });
    expect(dupRes.status).toBe(201);
    const dupJson = (await dupRes.json()) as {project: {projectId: string; settings: {name: string}}; missingAssets: unknown[]};
    expect(dupJson.project.projectId).toBe(TEST_DUP_PROJECT_ID);
    expect(dupJson.project.settings.name).toBe('Duplicated Project');
    expect(dupJson.missingAssets).toHaveLength(0);

    // Delete original image file on disk and verify reopen produces clear missing-asset warning
    const imgDiskPath = path.resolve(PROJECTS_ROOT_DIR, TEST_PROJECT_ID, imgAsset.relativePath);
    expect(fs.existsSync(imgDiskPath)).toBe(true);
    await fsp.unlink(imgDiskPath);

    const warnReopenRes = await fetch(`${baseUrl}/api/projects/${TEST_PROJECT_ID}`);
    const warnReopen = (await warnReopenRes.json()) as {
      project: {assets: Array<{id: string; missing?: boolean}>};
      missingAssets: Array<{id: string}>;
      warnings: string[];
    };
    expect(warnReopen.missingAssets.some((a) => a.id === imgAsset.id)).toBe(true);
    expect(warnReopen.warnings.some((w) => w.includes('Missing media asset'))).toBe(true);

    // Pre-render validation must clearly fail instead of silently ignoring missing asset
    const badRenderCheck = await validateBeforeRender({
      projectId: TEST_PROJECT_ID,
      settings: reopened.project.settings,
      tracks,
      assets: warnReopen.project.assets as never,
      motions: listBuiltInMotions(),
    });
    expect(badRenderCheck.valid).toBe(false);
    expect(badRenderCheck.errors.some((e) => e.toLowerCase().includes('missing'))).toBe(true);
  });
});
