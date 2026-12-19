export interface WaveformResponse {
  available: boolean;
  assetId: string;
  samples: number;
  peaks: number[];
  reason?: string;
}

const clientWaveformCache = new Map<string, Promise<WaveformResponse>>();

export function fetchWaveformPeaks(
  projectId: string,
  assetId: string,
  samples = 160,
): Promise<WaveformResponse> {
  const key = `${projectId}:${assetId}:${samples}`;
  const existing = clientWaveformCache.get(key);
  if (existing) {
    return existing;
  }

  const params = new URLSearchParams({
    projectId,
    assetId,
    samples: String(samples),
  });

  const request = fetch(`/api/waveform?${params.toString()}`)
    .then(async (res) => {
      const data = (await res.json()) as Partial<WaveformResponse>;
      if (!res.ok) {
        return {
          available: false,
          assetId,
          samples,
          peaks: [],
          reason: data.reason || 'Failed to load waveform.',
        };
      }
      return {
        available: Boolean(data.available),
        assetId: data.assetId ?? assetId,
        samples: data.samples ?? samples,
        peaks: Array.isArray(data.peaks) ? data.peaks : [],
        reason: data.reason,
      };
    })
    .catch((err) => ({
      available: false,
      assetId,
      samples,
      peaks: [],
      reason: err instanceof Error ? err.message : 'Network error loading waveform.',
    }));

  clientWaveformCache.set(key, request);
  return request;
}

export function clearWaveformCache(): void {
  clientWaveformCache.clear();
}
