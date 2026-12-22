import {clamp} from './easing';
import type {WordTimingEntry} from './types';

/** Deterministic PRNG (Mulberry32) so randomized order never flickers across scrubs/exports. */
export function seededShuffleIndices(count: number, seed: number): number[] {
  const arr = Array.from({length: count}, (_, i) => i);
  let state = (Math.floor(seed) || 1) >>> 0;
  const nextRand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Returns a rank map: rank[itemIndex] = activation order slot [0 .. count-1].
 */
export function computeOrderRanks(
  count: number,
  orderMode: string,
  randomSeed = 42,
): number[] {
  if (count <= 0) return [];
  const ranks = new Array<number>(count).fill(0);

  if (orderMode === 'reverse') {
    for (let i = 0; i < count; i += 1) ranks[i] = count - 1 - i;
    return ranks;
  }

  if (orderMode === 'center-out') {
    const mid = (count - 1) / 2;
    const sorted = Array.from({length: count}, (_, i) => i).sort(
      (a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b,
    );
    sorted.forEach((itemIdx, orderSlot) => {
      ranks[itemIdx] = orderSlot;
    });
    return ranks;
  }

  if (orderMode === 'random') {
    const shuffled = seededShuffleIndices(count, randomSeed);
    shuffled.forEach((itemIdx, orderSlot) => {
      ranks[itemIdx] = orderSlot;
    });
    return ranks;
  }

  // sequential
  for (let i = 0; i < count; i += 1) ranks[i] = i;
  return ranks;
}

export function parseWordTimingEntries(raw: unknown): WordTimingEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: WordTimingEntry[] = [];
  for (const item of raw) {
    if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const index = Number(obj.index);
      const startSec = Number(obj.startSec);
      const durationSec = Number(obj.durationSec);
      if (Number.isFinite(index) && Number.isFinite(startSec) && Number.isFinite(durationSec)) {
        out.push({
          index: Math.max(0, Math.round(index)),
          startSec: Math.max(0, startSec),
          durationSec: Math.max(0.05, durationSec),
        });
      }
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/**
 * Parses optional subtitle/transcript JSON word timestamps:
 * Supports arrays of `{word?, text?, start | startSec, end? | duration | durationSec}`.
 */
export function parseJsonWordTimestamps(raw: string): WordTimingEntry[] | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).words)
        ? ((parsed as Record<string, unknown>).words as unknown[])
        : null;
    if (!list) return null;

    const entries: WordTimingEntry[] = [];
    list.forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const obj = item as Record<string, unknown>;
      const startVal = Number(obj.startSec ?? obj.start ?? obj.begin);
      const durVal =
        obj.durationSec !== undefined || obj.duration !== undefined
          ? Number(obj.durationSec ?? obj.duration)
          : obj.end !== undefined
            ? Number(obj.end) - startVal
            : 0.4;
      if (Number.isFinite(startVal) && Number.isFinite(durVal)) {
        entries.push({
          index: idx,
          startSec: Math.max(0, Math.round(startVal * 100) / 100),
          durationSec: Math.max(0.08, Math.round(durVal * 100) / 100),
        });
      }
    });
    return entries.length > 0 ? entries : null;
  } catch {
    return null;
  }
}

export interface ComputedWordTiming {
  index: number;
  startSec: number;
  durationSec: number;
}

/**
 * Computes deterministic start time & duration for each item across:
 * - 'auto': evenly distributed across the clip's active entrance window
 * - 'stagger': fixed stagger spacing between items
 * - 'manual': uses per-word user timings (falling back to stagger for unedited slots)
 */
export function evaluateItemSchedule(options: {
  count: number;
  timingMode: string;
  totalDurationSec: number;
  delaySec: number;
  staggerSec: number;
  itemDurationSec: number;
  orderMode: string;
  randomSeed: number;
  manualTimings: WordTimingEntry[];
}): ComputedWordTiming[] {
  const {
    count,
    timingMode,
    totalDurationSec,
    delaySec,
    staggerSec,
    itemDurationSec,
    orderMode,
    randomSeed,
    manualTimings,
  } = options;

  if (count <= 0) return [];
  const ranks = computeOrderRanks(count, orderMode, randomSeed);
  const manualMap = new Map(manualTimings.map((t) => [t.index, t]));

  const usableWindow = Math.max(0.4, totalDurationSec * 0.72 - delaySec);
  const autoStep = count > 1 ? Math.max(0.06, usableWindow / count) : 0;

  return Array.from({length: count}, (_, index) => {
    const rank = ranks[index];
    if (timingMode === 'manual') {
      const m = manualMap.get(index);
      if (m) {
        return {index, startSec: m.startSec, durationSec: m.durationSec};
      }
    }
    if (timingMode === 'auto') {
      return {
        index,
        startSec: delaySec + rank * autoStep,
        durationSec: Math.max(0.18, Math.min(itemDurationSec, autoStep * 1.6)),
      };
    }
    // default 'stagger'
    return {
      index,
      startSec: delaySec + rank * Math.max(0, staggerSec),
      durationSec: Math.max(0.12, itemDurationSec),
    };
  });
}

/** Parses comma-separated color list with fallback. */
export function parseColorList(raw: string, fallback: string[]): string[] {
  if (!raw || !raw.trim()) return fallback;
  const list = raw
    .split(/[,\n]+/)
    .map((c) => c.trim())
    .filter(Boolean);
  return list.length > 0 ? list : fallback;
}

/** Parses comma-separated numeric values (for Stacked Words row font sizes). */
export function parseNumberList(raw: string, fallback: number[]): number[] {
  if (!raw || !raw.trim()) return fallback;
  const list = raw
    .split(/[,\n]+/)
    .map((v) => Number(v.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  return list.length > 0 ? list : fallback;
}

/**
 * Formats animated numeric counters with tabular-friendly locale formatting,
 * currency/percentage modes, prefix, and suffix.
 */
export function formatCounterValue(
  value: number,
  options: {
    decimals: number;
    useThousands: boolean;
    formatMode: string;
    currencyCode: string;
    locale: string;
    prefix: string;
    suffix: string;
  },
): string {
  const {decimals, useThousands, formatMode, currencyCode, locale, prefix, suffix} = options;
  const digits = clamp(Math.round(decimals), 0, 6);
  const safeLocale = locale.trim() || 'en-US';

  let formatted: string;
  try {
    if (formatMode === 'currency') {
      formatted = new Intl.NumberFormat(safeLocale, {
        style: 'currency',
        currency: (currencyCode || 'USD').trim().toUpperCase(),
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
        useGrouping: useThousands,
      }).format(value);
    } else if (formatMode === 'percent') {
      formatted = new Intl.NumberFormat(safeLocale, {
        style: 'percent',
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
        useGrouping: useThousands,
      }).format(value / 100);
    } else {
      formatted = new Intl.NumberFormat(safeLocale, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
        useGrouping: useThousands,
      }).format(value);
    }
  } catch {
    formatted = value.toFixed(digits);
  }

  return `${prefix}${formatted}${suffix}`;
}
