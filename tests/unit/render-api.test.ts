import {afterEach, describe, expect, it, vi} from 'vitest';
import {readJsonSafe, validateBeforeRenderApi} from '../../src/services/renderApi';
import {DEFAULT_PROJECT_SETTINGS} from '../../src/types/project';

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
