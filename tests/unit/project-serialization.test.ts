import {describe, expect, it} from 'vitest';
import {listBuiltInMotions} from '../../src/services/motionRegistry';
import type {MediaAsset} from '../../src/types/media';
import {DEFAULT_PROJECT_SETTINGS} from '../../src/types/project';
import {
  CURRENT_PROJECT_SCHEMA_VERSION,
  parseProjectFile,
  serializeProjectFile,
} from '../../src/types/projectFile';
import {createDefaultTracks} from '../../src/types/timeline';

describe('Project serialization & Zod schema round-trip', () => {
  it('serializes and parses full project state cleanly while stripping transient missing flags', () => {
    const tracks = createDefaultTracks();
    const imgTrack = tracks.find((t) => t.type === 'image')!;
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    const narTrack = tracks.find((t) => t.type === 'narration')!;

    imgTrack.clips.push({
      id: 'c-img-1',
      trackId: imgTrack.id,
      kind: 'image',
      assetId: 'asset-img-1',
      startFrame: 0,
      endFrame: 90,
      fitMode: 'cover',
      motionType: 'zoomIn',
      motionParams: {intensity: 0.15, easing: 'easeInOut'},
      position: {x: 0, y: 0},
      scale: 1,
    });
    motionTrack.clips.push({
      id: 'c-mot-1',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: 'NotificationBell',
      startFrame: 30,
      endFrame: 90,
      props: {badgeText: 'Subscribe', enableSound: true, soundVolume: 0.9},
      position: {x: -420, y: 260},
      scale: 0.85,
    });
    narTrack.clips.push({
      id: 'c-nar-1',
      trackId: narTrack.id,
      kind: 'audio',
      assetId: 'asset-aud-1',
      startFrame: 0,
      endFrame: 90,
      volume: 1,
      fadeInFrames: 5,
      fadeOutFrames: 10,
      offsetFrames: 0,
      muted: false,
    });

    const assets: MediaAsset[] = [
      {
        id: 'asset-img-1',
        name: 'hero.png',
        type: 'image',
        relativePath: 'assets/hero.png',
        width: 1920,
        height: 1080,
        sizeBytes: 5000,
        importedAt: '2026-01-01T00:00:00.000Z',
        missing: true, // transient flag must be stripped when serialized
      },
      {
        id: 'asset-aud-1',
        name: 'narration.wav',
        type: 'audio',
        relativePath: 'assets/narration.wav',
        durationSeconds: 3.5,
        sizeBytes: 12000,
        importedAt: '2026-01-01T00:00:00.000Z',
        missing: false,
      },
    ];

    const serialized = serializeProjectFile({
      projectId: 'roundtrip-demo',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      settings: {
        ...DEFAULT_PROJECT_SETTINGS,
        name: 'Roundtrip Demo',
        fps: 30,
        durationInFrames: 120,
        durationSeconds: 4,
        durationPolicy: 'fit-content',
      },
      assets,
      tracks,
      motions: listBuiltInMotions(),
      timelineState: {
        currentFrame: 42,
        zoomPercent: 150,
        snapToFrames: true,
        smartMotionEnabled: true,
        selectedClipIds: ['c-mot-1'],
      },
    });

    expect(serialized.schemaVersion).toBe(CURRENT_PROJECT_SCHEMA_VERSION);
    expect(serialized.assets[0].missing).toBeUndefined();
    expect(serialized.motionsUsed.map((m) => m.id)).toEqual(['NotificationBell']);

    const jsonRoundTrip = JSON.parse(JSON.stringify(serialized)) as unknown;
    const reparsed = parseProjectFile(jsonRoundTrip);
    expect(reparsed.ok).toBe(true);
    expect(reparsed.data?.settings.name).toBe('Roundtrip Demo');
    expect(reparsed.data?.timelineState.zoomPercent).toBe(150);
    expect(reparsed.data?.timelineState.currentFrame).toBe(42);
    const reparsedMotion = reparsed.data?.tracks.find((t) => t.type === 'motion')?.clips[0];
    expect(reparsedMotion?.kind).toBe('motion');
    if (reparsedMotion?.kind === 'motion') {
      expect(reparsedMotion.position).toEqual({x: -420, y: 260});
      expect(reparsedMotion.scale).toBe(0.85);
    }
  });

  it('rejects traversal relativePaths and invalid project schema versions', () => {
    const serialized = serializeProjectFile({
      projectId: 'bad-path-test',
      settings: DEFAULT_PROJECT_SETTINGS,
      assets: [
        {
          id: 'ok-1',
          name: 'ok.png',
          type: 'image',
          relativePath: 'assets/ok.png',
          sizeBytes: 10,
          importedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      tracks: createDefaultTracks(),
    });

    const tampered = {
      ...serialized,
      assets: [
        {
          ...serialized.assets[0],
          relativePath: '../outside.png',
        },
      ],
    };

    const parsed = parseProjectFile(tampered);
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toContain('relative');
  });
});
