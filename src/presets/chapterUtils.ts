import {clamp, clamp01} from './easing';

export type ChapterNumberFormat = 'none' | '2digit' | '3digit';

/**
 * Formats a chapter number string with optional leading-zero padding.
 * Non-numeric labels (e.g. "I", "A", "۰۲") are returned cleanly as-is.
 */
export function formatChapterNumber(rawNumber: string, padding: string = '2digit'): string {
  const trimmed = rawNumber.trim();
  if (!trimmed) return '';
  if (padding === 'none') return trimmed;
  if (!/^\d+$/.test(trimmed)) return trimmed;

  const minLen = padding === '3digit' ? 3 : 2;
  return trimmed.padStart(minLen, '0');
}

export interface ChapterProgressStats {
  current: number;
  total: number;
  ratio: number;
  label: string;
}

/**
 * Computes deterministic chapter progress stats for segmented & continuous progress bars.
 */
export function computeChapterProgressStats(
  currentChapter: number,
  totalChapters: number,
  numericMode: 'fraction' | 'percent' = 'fraction',
): ChapterProgressStats {
  const total = Math.max(1, Math.min(24, Math.round(totalChapters || 1)));
  const current = Math.max(1, Math.min(total, Math.round(currentChapter || 1)));
  const ratio = clamp01(current / total);
  const label =
    numericMode === 'percent'
      ? `${Math.round(ratio * 100)}%`
      : `${String(current).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
  return {current, total, ratio, label};
}

export interface ResponsiveChapterMetrics {
  isPortrait: boolean;
  isSquare: boolean;
  safePadX: number;
  safePadY: number;
  contentScale: number;
}

/**
 * Computes safe-area pixel margins and responsive scaling factor across
 * landscape (16:9), portrait (9:16), and square (1:1) frame dimensions.
 */
export function computeResponsiveChapterMetrics(
  width: number,
  height: number,
  safeAreaPct: number,
  titleText: string,
): ResponsiveChapterMetrics {
  const w = Math.max(100, width);
  const h = Math.max(100, height);
  const aspect = w / h;
  const isPortrait = aspect < 0.85;
  const isSquare = aspect >= 0.85 && aspect <= 1.18;

  const safeRatio = clamp(safeAreaPct, 2, 20) / 100;
  const safePadX = Math.round(w * safeRatio);
  const safePadY = Math.round(h * safeRatio);

  // Scale down overly large headlines cleanly on portrait/square or very long titles
  const charCount = Array.from(titleText.trim()).length;
  const lengthFactor =
    charCount > 48 ? 0.72 : charCount > 32 ? 0.82 : charCount > 20 ? 0.92 : 1;
  const aspectFactor = isPortrait ? 0.86 : isSquare ? 0.92 : 1;

  return {
    isPortrait,
    isSquare,
    safePadX,
    safePadY,
    contentScale: clamp(lengthFactor * aspectFactor, 0.55, 1),
  };
}
