import {afterEach, describe, expect, it, vi} from 'vitest';
import {validateBeforeRender} from '../../server/render/remotionRenderer';
import {readJsonSafe, validateBeforeRenderApi} from '../../src/services/renderApi';
import {DEFAULT_PROJECT_SETTINGS} from '../../src/types/project';
import {createDefaultTracks} from '../../src/types/timeline';

describe('renderApi safe JSON handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws a clear RenderApiError on empty response body instead of Unexpected end of JSON input', async () => {
    const res = new Response('', {status: 502, headers: {'Content-Type': 'application/json'}});
    await expect(readJsonSafe(res, 'Pre-render validation failed')).rejects.toThrow(
      /empty response.*HTTP 502/i,
    );
  });

  it('throws a clear RenderApiError when proxy returns HTML instead of JSON', async () => {
    const res = new Response('<html><body>503 Service Unavailable</body></html>', {
      status: 503,
      headers: {'Content-Type': 'text/html'},
    });
    await expect(readJsonSafe(res, 'Failed to start render')).rejects.toThrow(
      /HTML instead of JSON.*HTTP 503/i,
    );
  });

  it('returns structured validation error when fetch returns an empty body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('', {status: 500, headers: {'Content-Type': 'application/json'}}),
      ),
    );

    const result = await validateBeforeRenderApi({
      projectId: 'default-project',
      settings: DEFAULT_PROJECT_SETTINGS,
      tracks: [],
      assets: [],
      motions: [],
    });

    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatch(/empty response.*HTTP 500/i);
  });

  it('parses valid JSON responses cleanly', async () => {
    const res = new Response(JSON.stringify({ok: true, value: 42}), {
      status: 200,
      headers: {'Content-Type': 'application/json'},
    });
    await expect(readJsonSafe<{ok: boolean; value: number}>(res, 'Test')).resolves.toEqual({
      ok: true,
      value: 42,
    });
  });
});

describe('validateBeforeRender motion preset resolution', () => {
  it('resolves saved user presets and derives composition duration from motion endFrame', async () => {
    const tracks = createDefaultTracks();
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    motionTrack.clips.push({
      id: 'user-preset-clip',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: 'user-preset-test-1',
      presetId: 'user-preset-test-1',
      startFrame: 15,
      endFrame: 135,
      props: {},
    });

    const userPreset = {
      id: 'user-preset-test-1',
      name: 'My Subscribe Variant',
      category: 'YouTube Motion Graphics',
      description: 'Custom subscribe button preset',
      sourcePresetId: 'yt-classic-subscribe',
      schemaVersion: 1,
      defaultDurationInFrames: 120,
      defaultValues: {subscribeText: 'Join Now'},
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    const result = await validateBeforeRender({
      projectId: 'non-existent-test-proj',
      settings: DEFAULT_PROJECT_SETTINGS,
      tracks,
      assets: [],
      motions: [],
      userPresets: [userPreset],
    });

    expect(result.valid).toBe(true);
    expect(result.compositionDurationInFrames).toBe(135);
    expect(result.resolvedUserPresets.map((p) => p.id)).toContain('user-preset-test-1');
  });

  it('blocks render when a motion clip references an unresolvable presetId', async () => {
    const tracks = createDefaultTracks();
    const motionTrack = tracks.find((t) => t.type === 'motion')!;
    motionTrack.clips.push({
      id: 'missing-preset-clip',
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: 'user-preset-missing',
      presetId: 'user-preset-missing',
      startFrame: 0,
      endFrame: 90,
      props: {},
    });

    const result = await validateBeforeRender({
      projectId: 'non-existent-test-proj',
      settings: DEFAULT_PROJECT_SETTINGS,
      tracks,
      assets: [],
      motions: [],
      userPresets: [],
    });

    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('user-preset-missing'))).toBe(true);
  });
});
