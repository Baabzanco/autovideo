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
} from '../../server/render/remotionRenderer';
import {mediaRouter} from '../../server/routes/media';
import {motionsRouter} from '../../server/routes/motions';
import {projectsRouter} from '../../server/routes/projects';
import {renderRouter} from '../../server/routes/render';
import {waveformRouter} from '../../server/routes/waveform';
import {PROJECTS_ROOT_DIR} from '../../server/services/mediaStore';
import {CUSTOM_MOTIONS_DIR, MOTIONS_ROOT_DIR} from '../../server/services/motionStore';
import {parseImageTimelineJson} from '../../src/services/imageTimeline';
import {listBuiltInMotions} from '../../src/services/motionRegistry';
import type {MediaAsset} from '../../src/types/media';
import type {MotionDefinition} from '../../src/types/motion';
import {DEFAULT_PROJECT_SETTINGS} from '../../src/types/project';
import {serializeProjectFile} from '../../src/types/projectFile';
import {createDefaultTracks} from '../../src/types/timeline';
import {computeCompositionDurationInFrames} from '../../src/utils/validation';

const E2E_PROJECT_ID = '_test_e2e_studio_project';
const E2E_CUSTOM_MOTION_ID = '_test_e2e_custom_motion';

let server: http.Server;
let baseUrl = '';
let tempDir = '';
let outputDir = '';

function makePng(filePath: string, color: string): void {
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
      filePath,
    ],
    {stdio: 'pipe'},
  );
}

function makeWav(filePath: string, durationSeconds: number, freq: number): void {
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${freq}:duration=${durationSeconds}`,
      '-ar',
      '48000',
      '-ac',
      '1',
      filePath,
    ],
    {stdio: 'pipe'},
  );
}

describe('End-to-End Studio Flow (3 images + narration + music + custom motion + motion SFX -> render MP4)', () => {
  beforeAll(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'avg-e2e-'));
    outputDir = path.join(tempDir, 'renders');
    await fsp.mkdir(outputDir, {recursive: true});

    await fsp.rm(path.resolve(PROJECTS_ROOT_DIR, E2E_PROJECT_ID), {recursive: true, force: true});
    await fsp.rm(path.resolve(CUSTOM_MOTIONS_DIR, E2E_CUSTOM_MOTION_ID), {
      recursive: true,
      force: true,
    });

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
    await fsp.rm(path.resolve(PROJECTS_ROOT_DIR, E2E_PROJECT_ID), {recursive: true, force: true});
    await fsp.rm(path.resolve(CUSTOM_MOTIONS_DIR, E2E_CUSTOM_MOTION_ID), {
      recursive: true,
      force: true,
    });
    if (tempDir) {
      await fsp.rm(tempDir, {recursive: true, force: true});
    }
  });

  it('executes full import -> image timeline -> custom motion + 3-frame motion SFX (100..103) -> save/reopen -> render -> ffprobe MP4', async () => {
    // 1. Generate and import 3 images + 1 narration (4s) + 1 background music (8s)
    const img1 = path.join(tempDir, 'slide1.png');
    const img2 = path.join(tempDir, 'slide2.png');
    const img3 = path.join(tempDir, 'slide3.png');
    const narWav = path.join(tempDir, 'narration.wav');
    const bgWav = path.join(tempDir, 'music.wav');

    makePng(img1, '0x1d4ed8');
    makePng(img2, '0x0f766e');
    makePng(img3, '0x7c3aed');
    makeWav(narWav, 4, 440);
    makeWav(bgWav, 8, 220);

    const form = new FormData();
    form.append('files', new Blob([await fsp.readFile(img1)], {type: 'image/png'}), 'slide1.png');
    form.append('files', new Blob([await fsp.readFile(img2)], {type: 'image/png'}), 'slide2.png');
    form.append('files', new Blob([await fsp.readFile(img3)], {type: 'image/png'}), 'slide3.png');
    form.append('files', new Blob([await fsp.readFile(narWav)], {type: 'audio/wav'}), 'narration.wav');
    form.append('files', new Blob([await fsp.readFile(bgWav)], {type: 'audio/wav'}), 'music.wav');

    const importRes = await fetch(`${baseUrl}/api/media/import?projectId=${E2E_PROJECT_ID}`, {
      method: 'POST',
      body: form,
    });
    expect(importRes.status).toBe(201);
    const {assets} = (await importRes.json()) as {assets: MediaAsset[]};
    expect(assets).toHaveLength(5);

    const narrationAsset = assets.find((a) => a.name === 'narration.wav')!;
    const musicAsset = assets.find((a) => a.name === 'music.wav')!;

    // 2. Import 1 custom motion
    const customMotionCode = `import type {FC} from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';

export const E2ECustomBanner: FC<{label?: string}> = ({label = 'E2E Custom Motion'}) => {
  const frame = useCurrentFrame();
  const y = interpolate(frame, [0, 12], [30, 0], {extrapolateRight: 'clamp'});
  return (
    <AbsoluteFill style={{justifyContent: 'flex-start', alignItems: 'center', paddingTop: 28}}>
      <div
        style={{
          transform: \`translateY(\${y}px)\`,
          backgroundColor: 'rgba(15, 23, 42, 0.85)',
          color: '#38bdf8',
          padding: '8px 18px',
          borderRadius: 6,
          fontSize: 24,
          fontWeight: 700,
        }}
      >
        {label}
      </div>
    </AbsoluteFill>
  );
};
export default E2ECustomBanner;
`;
    const motionImportRes = await fetch(`${baseUrl}/api/motions/import`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        id: E2E_CUSTOM_MOTION_ID,
        name: 'E2E Custom Banner',
        description: 'Custom banner for E2E test',
        category: 'Custom',
        defaultDurationInFrames: 60,
        code: customMotionCode,
      }),
    });
    expect(motionImportRes.status).toBe(201);
    const {motion: customMotionDef} = (await motionImportRes.json()) as {
      motion: MotionDefinition;
    };

    const allMotions = [...listBuiltInMotions(), customMotionDef];

    // 3. Schedule 3 images via Image Timeline JSON (total = 4.0s = 120 frames at 30 fps)
    const imageTimelineResult = parseImageTimelineJson(
      {
        images: [
          {file: 'slide1.png', start: 0, end: 40 / 30},
          {file: 'slide2.png', start: 40 / 30, end: 80 / 30},
          {file: 'slide3.png', start: 80 / 30, end: 4},
        ],
      },
      assets,
      30,
      {smartMotion: true},
    );
    expect(imageTimelineResult.validation.valid).toBe(true);
    expect(imageTimelineResult.clips).toHaveLength(3);

    const tracks = createDefaultTracks();
    const imageTrack = tracks.find((t) => t.type === 'image')!;
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    const narTrack = tracks.find((t) => t.type === 'narration')!;
    const musicTrack = tracks.find((t) => t.type === 'backgroundMusic')!;

    imageTrack.clips = imageTimelineResult.clips.map((c) => ({...c, trackId: imageTrack.id}));

    // 4. Add narration [0, 120), backgroundMusic [0, 240) (beyond primary end to verify non-extension!),
    // custom motion [10, 70), and NotificationBell (with bell-chime.wav motion SFX) at start=100, end=103!
    narTrack.clips.push({
      id: 'e2e-narration',
      trackId: narTrack.id,
      kind: 'audio',
      assetId: narrationAsset.id,
      startFrame: 0,
      endFrame: 120,
      volume: 0.9,
      fadeInFrames: 5,
      fadeOutFrames: 5,
      offsetFrames: 0,
      muted: false,
    });

    musicTrack.clips.push({
      id: 'e2e-music',
      trackId: musicTrack.id,
      kind: 'audio',
      assetId: musicAsset.id,
      startFrame: 0,
      endFrame: 240,
      volume: 0.35,
      fadeInFrames: 10,
      fadeOutFrames: 15,
      offsetFrames: 0,
      muted: false,
    });

    motionTrack.clips.push({
      id: 'e2e-custom-motion',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: E2E_CUSTOM_MOTION_ID,
      startFrame: 10,
      endFrame: 70,
      props: {label: 'E2E Verified Banner'},
    });

    motionTrack.clips.push({
      id: 'e2e-motion-sfx-3f',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: 'NotificationBell',
      startFrame: 100,
      endFrame: 103,
      props: {badgeText: 'Ping', enableSound: true, soundVolume: 0.75},
    });

    const settings = {
      ...DEFAULT_PROJECT_SETTINGS,
      name: 'E2E Master Project',
      width: 640,
      height: 360,
      fps: 30 as const,
      durationInFrames: 900,
      durationSeconds: 30,
      outputFormat: 'mp4' as const,
      quality: 'draft' as const,
      durationPolicy: 'fit-content' as const,
    };

    // Timing Acceptance Assertion:
    // NotificationBell clip has start=100, end=103 -> exact 3 frames duration, and
    // neither motions nor 8s backgroundMusic extend composition beyond 120 frames!
    const bellClip = motionTrack.clips.find((c) => c.id === 'e2e-motion-sfx-3f')!;
    expect(bellClip.endFrame - bellClip.startFrame).toBe(3);
    expect(computeCompositionDurationInFrames(settings, tracks)).toBe(120);

    // 5. Save & reopen project via Projects API
    const projectFile = serializeProjectFile({
      projectId: E2E_PROJECT_ID,
      settings,
      assets,
      tracks,
      motions: allMotions,
      timelineState: {
        currentFrame: 101,
        zoomPercent: 125,
        snapToFrames: true,
        smartMotionEnabled: true,
        selectedClipIds: ['e2e-motion-sfx-3f'],
      },
    });

    const saveRes = await fetch(`${baseUrl}/api/projects/${E2E_PROJECT_ID}`, {
      method: 'PUT',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({project: projectFile}),
    });
    expect(saveRes.status).toBe(200);

    const reopenRes = await fetch(`${baseUrl}/api/projects/${E2E_PROJECT_ID}`);
    expect(reopenRes.status).toBe(200);
    const reopened = (await reopenRes.json()) as {
      project: typeof projectFile;
      missingAssets: unknown[];
    };
    expect(reopened.missingAssets).toHaveLength(0);
    expect(reopened.project.tracks.find((t) => t.type === 'motion')?.clips).toHaveLength(2);
    expect(computeCompositionDurationInFrames(reopened.project.settings, reopened.project.tracks)).toBe(120);

    // 6. Preview still verification at frame 101 (during the 3-frame motion SFX clip)
    const previewStillPath = path.join(tempDir, 'preview-frame-101.png');
    await renderCompositionStill({
      projectId: E2E_PROJECT_ID,
      settings: reopened.project.settings,
      tracks: reopened.project.tracks,
      assets: reopened.project.assets,
      motions: allMotions,
      frame: 101,
      outputPath: previewStillPath,
    });
    expect(fs.existsSync(previewStillPath)).toBe(true);
    expect((await fsp.stat(previewStillPath)).size).toBeGreaterThan(1000);

    // 7. Start background MP4 render to user-selected output folder & poll status until completion
    const startRes = await fetch(`${baseUrl}/api/render/start`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        projectId: E2E_PROJECT_ID,
        settings: reopened.project.settings,
        tracks: reopened.project.tracks,
        assets: reopened.project.assets,
        motions: allMotions,
        outputDir,
        outputFilename: 'e2e-master',
        outputFormat: 'mp4',
        quality: 'draft',
      }),
    });
    expect(startRes.status).toBe(202);
    const startJson = (await startRes.json()) as {job: {jobId: string}};
    const jobId = startJson.job.jobId;

    let finalJob: {status: string; outputPath?: string; error?: string; totalFrames: number} | null = null;
    for (let attempt = 0; attempt < 180; attempt += 1) {
      const statusRes = await fetch(`${baseUrl}/api/render/${jobId}/status`);
      const statusJson = (await statusRes.json()) as {
        job: {status: string; outputPath?: string; error?: string; totalFrames: number};
      };
      finalJob = statusJson.job;
      if (
        finalJob.status === 'completed' ||
        finalJob.status === 'failed' ||
        finalJob.status === 'cancelled'
      ) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    expect(finalJob?.status).toBe('completed');
    expect(finalJob?.totalFrames).toBe(120);
    const renderedMp4 = finalJob?.outputPath ?? path.join(outputDir, 'e2e-master.mp4');
    expect(fs.existsSync(renderedMp4)).toBe(true);
    const mp4Stat = await fsp.stat(renderedMp4);
    expect(mp4Stat.size).toBeGreaterThan(5000);

    // 8. Verify rendered MP4 streams, codec, dimensions, frame count, and duration using ffprobe
    const ffprobeRaw = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-count_frames',
        '-show_entries',
        'stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames:format=duration',
        '-of',
        'json',
        renderedMp4,
      ],
      {encoding: 'utf-8'},
    );
    const probe = JSON.parse(ffprobeRaw) as {
      streams: Array<{
        codec_type: string;
        codec_name: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
        nb_read_frames?: string;
      }>;
      format: {duration: string};
    };

    const videoStream = probe.streams.find((s) => s.codec_type === 'video');
    const audioStream = probe.streams.find((s) => s.codec_type === 'audio');
    expect(videoStream).toBeDefined();
    expect(videoStream?.codec_name).toBe('h264');
    expect(videoStream?.width).toBe(640);
    expect(videoStream?.height).toBe(360);
    expect(videoStream?.r_frame_rate).toBe('30/1');
    expect(Number(videoStream?.nb_read_frames)).toBe(120);

    expect(audioStream).toBeDefined();
    expect(audioStream?.codec_name).toBe('aac');
    expect(Number(probe.format.duration)).toBeCloseTo(4.0, 1);
  });
});
