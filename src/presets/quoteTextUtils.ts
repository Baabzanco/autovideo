import {clamp} from './easing';

const RTL_CHAR_RE = /[\u0591-\u07FF\u200F\u202B\u202E\uFB1D-\uFDFD\uFE70-\uFEFC]/;
const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// Arabic/Persian letters that ONLY join to the preceding letter (never to the following letter).
// All other standard Arabic/Persian letters in the range are dual-joining.
const ARABIC_RIGHT_ONLY_RE =
  /[\u0622\u0623\u0624\u0625\u0627\u0629\u062F\u0630\u0631\u0632\u0648\u0671\u0688\u0691\u0698\u06C0\u06C3\u06D2\u06D3]/;

const PUNCTUATION_PAUSE_RE = /[.!?؟،؛,;:—–]/;
const STRONG_PAUSE_RE = /[.!?؟\n]/;

/**
 * Splits text into user-perceived grapheme clusters so combining marks,
 * Persian/Arabic diacritics, surrogate pairs, and ZWJ emojis never split.
 */
export function segmentGraphemes(text: string): string[] {
  if (!text) return [];
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
    const out: string[] = [];
    for (const part of segmenter.segment(text)) {
      out.push(part.segment);
    }
    return out;
  }
  return Array.from(text);
}

/** Detects whether text is primarily right-to-left (Persian, Arabic, Hebrew, etc.). */
export function detectTextDirection(
  text: string,
  mode: string = 'auto',
): 'ltr' | 'rtl' {
  if (mode === 'rtl') return 'rtl';
  if (mode === 'ltr') return 'ltr';
  return RTL_CHAR_RE.test(text) ? 'rtl' : 'ltr';
}

/** Returns true if the text contains Arabic/Persian cursive script characters. */
export function containsArabicScript(text: string): boolean {
  return ARABIC_SCRIPT_RE.test(text);
}

/** Returns true if the first base char of a grapheme cluster can join to the next char. */
function isDualJoiningArabic(cluster: string): boolean {
  if (!cluster) return false;
  const ch = cluster[0];
  if (!ARABIC_SCRIPT_RE.test(ch)) return false;
  if (ch === '\u0621') return false; // Hamza
  if (ARABIC_RIGHT_ONLY_RE.test(ch)) return false;
  // Exclude Arabic punctuation marks
  if (ch === '\u060C' || ch === '\u061B' || ch === '\u061F' || /[\u0660-\u0669\u06F0-\u06F9]/.test(ch)) {
    return false;
  }
  return true;
}

/**
 * Splits a grapheme list into visible prefix + invisible suffix while inserting
 * Zero-Width Joiners (\u200D) at Arabic/Persian mid-word boundaries so cursive
 * glyph shaping stays connected during typewriter reveal.
 */
export function splitGraphemesPreservingShaping(
  graphemes: string[],
  visibleCount: number,
): {visible: string; hidden: string} {
  const count = clamp(Math.floor(visibleCount), 0, graphemes.length);
  if (count === 0) return {visible: '', hidden: graphemes.join('')};
  if (count >= graphemes.length) return {visible: graphemes.join(''), hidden: ''};

  const prev = graphemes[count - 1];
  const next = graphemes[count];
  const needsJoin =
    isDualJoiningArabic(prev) &&
    ARABIC_SCRIPT_RE.test(next[0] ?? '') &&
    next[0] !== '\u060C' &&
    next[0] !== '\u061B' &&
    next[0] !== '\u061F';

  const visible = graphemes.slice(0, count).join('') + (needsJoin ? '\u200D' : '');
  const hidden = (needsJoin ? '\u200D' : '') + graphemes.slice(count).join('');
  return {visible, hidden};
}

/** Normalizes CRLF and splits text preserving intentional manual line breaks. */
export function splitQuoteLines(text: string): string[] {
  return text.replace(/\r\n/g, '\n').split('\n');
}

/**
 * Computes an optional responsive font size so long quotes fit cleanly
 * inside the configured text block without clipping or overflowing.
 */
export function computeAutoFontSize(options: {
  text: string;
  baseFontSize: number;
  autoScale: boolean;
  unitScale: number;
}): number {
  const {text, baseFontSize, autoScale, unitScale} = options;
  const scaledBase = Math.max(12, baseFontSize * unitScale);
  if (!autoScale) return scaledBase;

  const length = Math.max(1, segmentGraphemes(text.trim()).length);
  const lineCount = splitQuoteLines(text).length;

  let factor = 1;
  if (length > 180 || lineCount >= 5) factor = 0.64;
  else if (length > 130 || lineCount === 4) factor = 0.74;
  else if (length > 85 || lineCount === 3) factor = 0.86;
  else if (length < 28 && lineCount === 1) factor = 1.16;

  return Math.max(14 * unitScale, scaledBase * factor);
}

/** Parses comma- or newline-separated highlight phrases. */
export function parseHighlightPhrases(raw: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Parses comma-separated CSS hex/color values with sensible marker defaults. */
export function parseHighlightColors(raw: string): string[] {
  const fallback = ['#fde047', '#a78bfa', '#38bdf8', '#4ade80'];
  if (!raw) return fallback;
  const list = raw
    .split(/[,\n]+/)
    .map((c) => c.trim())
    .filter(Boolean);
  return list.length > 0 ? list : fallback;
}

export interface HighlightSegment {
  text: string;
  highlightIndex: number | null;
}

/**
 * Splits text into ordered plain and highlighted segments matching user-supplied
 * phrases case-insensitively (Unicode-safe for Persian, Arabic, and Latin).
 */
export function buildHighlightSegments(
  text: string,
  phrases: string[],
): HighlightSegment[] {
  if (!text) return [];
  if (phrases.length === 0) return [{text, highlightIndex: null}];

  const lowerText = text.toLocaleLowerCase();
  const matches: Array<{start: number; end: number; highlightIndex: number}> = [];

  phrases.forEach((phrase, phraseIdx) => {
    const clean = phrase.trim();
    if (!clean) return;
    const lowerPhrase = clean.toLocaleLowerCase();
    let searchFrom = 0;
    while (searchFrom < lowerText.length) {
      const idx = lowerText.indexOf(lowerPhrase, searchFrom);
      if (idx === -1) break;
      const end = idx + lowerPhrase.length;
      const overlaps = matches.some((m) => idx < m.end && end > m.start);
      if (!overlaps) {
        matches.push({start: idx, end, highlightIndex: phraseIdx});
      }
      searchFrom = idx + lowerPhrase.length;
    }
  });

  if (matches.length === 0) return [{text, highlightIndex: null}];

  matches.sort((a, b) => a.start - b.start);

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const m of matches) {
    if (m.start > cursor) {
      segments.push({text: text.slice(cursor, m.start), highlightIndex: null});
    }
    segments.push({text: text.slice(m.start, m.end), highlightIndex: m.highlightIndex});
    cursor = m.end;
  }
  if (cursor < text.length) {
    segments.push({text: text.slice(cursor), highlightIndex: null});
  }
  return segments;
}

/**
 * Deterministic typewriter timeline evaluator supporting typing speed,
 * initial delay, and optional pauses after punctuation marks.
 */
export function evaluateTypewriterProgress(options: {
  graphemes: string[];
  currentSec: number;
  typingSpeed: number; // chars per second
  delaySec: number;
  punctuationPauses: boolean;
  pauseDurationSec: number;
}): {visibleCount: number; complete: boolean; totalTypingSec: number} {
  const {
    graphemes,
    currentSec,
    typingSpeed,
    delaySec,
    punctuationPauses,
    pauseDurationSec,
  } = options;

  if (graphemes.length === 0) {
    return {visibleCount: 0, complete: true, totalTypingSec: delaySec};
  }

  const charStepSec = 1 / Math.max(2, typingSpeed);
  const pauseUnit = Math.max(0, pauseDurationSec);

  let cumulative = delaySec;
  let visibleCount = 0;

  for (let i = 0; i < graphemes.length; i += 1) {
    const g = graphemes[i];
    cumulative += charStepSec;
    if (punctuationPauses && i < graphemes.length - 1) {
      if (STRONG_PAUSE_RE.test(g)) {
        cumulative += pauseUnit * 1.4;
      } else if (PUNCTUATION_PAUSE_RE.test(g)) {
        cumulative += pauseUnit;
      }
    }
    if (currentSec >= cumulative - charStepSec * 0.5) {
      visibleCount = i + 1;
    }
  }

  return {
    visibleCount,
    complete: currentSec >= cumulative,
    totalTypingSec: cumulative,
  };
}
