import React, {useCallback, useEffect, useRef, useState} from 'react';
import type {MotionBrandConfig} from '../../presets/brand';
import {SampleSceneArtwork} from '../../presets/BeforeAfterRenderer';
import {PresetRenderer} from '../../presets/PresetRenderer';
import type {MotionPresetDefinition} from '../../presets/types';

/**
 * Global single-active-preview coordinator so only ONE preset card animates at a time.
 */
type PreviewListener = (activeId: string | null) => void;
let currentActivePreviewId: string | null = null;
const previewListeners = new Set<PreviewListener>();

export function setActivePresetPreviewId(id: string | null): void {
  if (currentActivePreviewId === id) return;
  currentActivePreviewId = id;
  for (const listener of previewListeners) {
    listener(currentActivePreviewId);
  }
}

export function getActivePresetPreviewId(): string | null {
  return currentActivePreviewId;
}

function subscribeActivePreview(listener: PreviewListener): () => void {
  previewListeners.add(listener);
  return () => {
    previewListeners.delete(listener);
  };
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface PresetPreviewCanvasProps {
  preset: MotionPresetDefinition;
  previewKey: string;
  fps?: number;
  hoverDelayMs?: number;
  aspectRatio?: '16:9' | '9:16' | '1:1';
  motionBrand?: MotionBrandConfig | null;
  className?: string;
}

export const PresetPreviewCanvas: React.FC<PresetPreviewCanvasProps> = ({
  preset,
  previewKey,
  fps = 30,
  hoverDelayMs = 170,
  aspectRatio = '16:9',
  motionBrand,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);

  const [isVisible, setIsVisible] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);

  const previewDurationSec =
    preset.previewConfig.durationSeconds ??
    Math.max(1.6, Math.min(4.0, preset.defaultDurationInFrames / Math.max(1, fps)));
  const totalPreviewFrames = Math.max(12, Math.round(previewDurationSec * fps));
  const posterFrame = Math.min(
    totalPreviewFrames - 1,
    Math.max(0, Math.round(totalPreviewFrames * (preset.previewConfig.posterFrameRatio ?? 0.5))),
  );

  const [displayFrame, setDisplayFrame] = useState(posterFrame);

  const stopPreview = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (getActivePresetPreviewId() === previewKey) {
      setActivePresetPreviewId(null);
    }
    setIsPlaying(false);
    setDisplayFrame(posterFrame);
  }, [previewKey, posterFrame]);

  // Stop rendering / reset when off-screen
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsVisible(entry.isIntersecting);
        if (!entry.isIntersecting) {
          stopPreview();
        }
      },
      {threshold: 0.08},
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [stopPreview]);

  // Pause active hover playback automatically if browser tab becomes hidden
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => {
      if (document.hidden) {
        stopPreview();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [stopPreview]);

  // Listen to global single-active-preview coordinator
  useEffect(() => {
    return subscribeActivePreview((activeId) => {
      if (activeId !== previewKey) {
        setIsPlaying(false);
        setDisplayFrame(posterFrame);
      }
    });
  }, [previewKey, posterFrame]);

  // Reset poster if preset changes
  useEffect(() => {
    if (!isPlaying) {
      setDisplayFrame(posterFrame);
    }
  }, [posterFrame, isPlaying]);

  // Smooth deterministic rAF playback loop (only when active AND visible)
  useEffect(() => {
    if (!isPlaying || !isVisible) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    startTimeRef.current = performance.now();
    const tick = (now: number) => {
      const elapsedSec = (now - startTimeRef.current) / 1000;
      const loopedSec = elapsedSec % previewDurationSec;
      const frame = Math.min(totalPreviewFrames - 1, Math.floor(loopedSec * fps));
      setDisplayFrame(frame);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isPlaying, isVisible, previewDurationSec, totalPreviewFrames, fps]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        clearTimeout(hoverTimerRef.current);
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      if (getActivePresetPreviewId() === previewKey) {
        setActivePresetPreviewId(null);
      }
    };
  }, [previewKey]);

  const startPreview = useCallback(() => {
    if (!isVisible) return;
    setActivePresetPreviewId(previewKey);
    setIsPlaying(true);
  }, [isVisible, previewKey]);

  const handlePointerEnter = useCallback(() => {
    // Respect OS prefers-reduced-motion for hover autoplay while still allowing explicit Play button clicks
    if (prefersReducedMotion()) return;
    if (hoverTimerRef.current !== null) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null;
      startPreview();
    }, hoverDelayMs);
  }, [hoverDelayMs, startPreview]);

  const handlePointerLeave = useCallback(() => {
    stopPreview();
  }, [stopPreview]);

  const handleTogglePreview = useCallback(
    (event: React.MouseEvent | React.KeyboardEvent) => {
      event.stopPropagation();
      if (isPlaying) {
        stopPreview();
      } else {
        startPreview();
      }
    },
    [isPlaying, startPreview, stopPreview],
  );

  const handleFocus = useCallback(
    (event: React.FocusEvent<HTMLDivElement>) => {
      if (prefersReducedMotion()) return;
      if (event.target.matches(':focus-visible')) {
        startPreview();
      }
    },
    [startPreview],
  );

  const dims =
    aspectRatio === '9:16'
      ? {width: 180, height: 320}
      : aspectRatio === '1:1'
        ? {width: 240, height: 240}
        : {width: 320, height: 180};

  const progressPct = isPlaying ? Math.min(100, (displayFrame / Math.max(1, totalPreviewFrames - 1)) * 100) : 0;
  const showCustomPoster = Boolean(!isPlaying && preset.thumbnailDataUrl);

  return (
    <div
      ref={containerRef}
      data-testid={`preset-preview-${preset.id}`}
      data-preview-playing={isPlaying ? 'true' : 'false'}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onFocus={handleFocus}
      onBlur={() => stopPreview()}
      className={`relative w-full aspect-video rounded-md overflow-hidden border border-[var(--studio-border-subtle)] bg-[#140e20] select-none ${className}`}
    >
      {isVisible ? (
        showCustomPoster ? (
          <img
            src={preset.thumbnailDataUrl}
            alt={`${preset.name} custom thumbnail`}
            className="w-full h-full object-cover"
          />
        ) : (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                preset.previewConfig.backgroundStyle === 'light'
                  ? 'linear-gradient(135deg, #e6e6fa 0%, #cfcbe8 100%)'
                  : 'radial-gradient(circle at 25% 20%, rgba(164,144,194,0.16), transparent 55%), linear-gradient(145deg, #1b1228 0%, #2b1e3e 100%)',
            }}
          >
            {preset.category === 'Animated Callouts' ||
            ((preset.category === 'Quote Animation' ||
              preset.category === 'Chapter Titles' ||
              preset.category === 'YouTube Motion Graphics') &&
              preset.previewConfig.backgroundStyle === 'media') ? (
              <div style={{position: 'absolute', inset: 0, opacity: preset.category === 'YouTube Motion Graphics' ? 0.72 : 0.9}}>
                <SampleSceneArtwork variant="after" />
              </div>
            ) : null}
            <PresetRenderer
              preset={preset}
              localFrame={displayFrame}
              totalFrames={totalPreviewFrames}
              fps={fps}
              width={dims.width}
              height={dims.height}
              mode="preview"
              motionBrand={motionBrand}
            />
          </div>
        )
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-[10px] text-[var(--studio-text-muted)]">
          {preset.name}
        </div>
      )}

      {/* Touch / Keyboard accessible preview toggle */}
      <button
        type="button"
        aria-label={isPlaying ? `Stop preview for ${preset.name}` : `Play preview for ${preset.name}`}
        onClick={handleTogglePreview}
        className={`absolute bottom-2 right-2 w-6 h-6 rounded-full flex items-center justify-center text-[10px] backdrop-blur-sm border transition-opacity ${
          isPlaying
            ? 'bg-[var(--studio-accent)] border-white/40 text-white opacity-100'
            : 'bg-black/55 border-white/25 text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:opacity-100'
        }`}
        title={isPlaying ? 'Pause preview' : 'Preview animation'}
      >
        {isPlaying ? '❚❚' : '▶'}
      </button>

      {/* Subtle muted indicator while playing */}
      {isPlaying ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/60 text-[8px] font-mono uppercase tracking-wider text-white/90"
        >
          Live
        </span>
      ) : null}

      {/* Bottom playback progress bar */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 inset-x-0 h-[3px] bg-black/40"
      >
        <div
          data-testid={`preset-progress-${preset.id}`}
          style={{width: `${progressPct}%`}}
          className="h-full bg-[var(--studio-accent)] transition-[width] duration-75 ease-linear"
        />
      </div>
    </div>
  );
};
