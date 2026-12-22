import React, {useEffect, useRef, useState} from 'react';
import type {MotionBrandConfig} from '../../presets/brand';
import {SampleSceneArtwork} from '../../presets/BeforeAfterRenderer';
import {PresetRenderer} from '../../presets/PresetRenderer';
import type {MotionPresetDefinition} from '../../presets/types';
import {Button, IconClose, IconPlus} from '../../components/ui';

export interface PresetExpandedPreviewModalProps {
  preset: MotionPresetDefinition;
  fps: number;
  motionBrand?: MotionBrandConfig | null;
  onClose: () => void;
  onAddAtPlayhead: (preset: MotionPresetDefinition) => void;
}

type StageAspect = '16:9' | '9:16' | '1:1';

export const PresetExpandedPreviewModal: React.FC<PresetExpandedPreviewModalProps> = ({
  preset,
  fps,
  motionBrand,
  onClose,
  onAddAtPlayhead,
}) => {
  const safeFps = Math.max(1, fps);
  const totalFrames = Math.max(12, preset.defaultDurationInFrames);
  const durationSec = totalFrames / safeFps;

  const [aspect, setAspect] = useState<StageAspect>('16:9');
  const [frame, setFrame] = useState<number>(() =>
    Math.min(
      totalFrames - 1,
      Math.max(0, Math.round(totalFrames * (preset.previewConfig.posterFrameRatio ?? 0.5))),
    ),
  );
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const lastTickRef = useRef<number | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      } else if (event.key === ' ') {
        const tag = (event.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'BUTTON') {
          event.preventDefault();
          setIsPlaying((prev) => !prev);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!isPlaying) {
      lastTickRef.current = null;
      return;
    }
    let rafId = 0;
    const step = (now: number) => {
      if (lastTickRef.current === null) {
        lastTickRef.current = now;
      }
      const dtSec = (now - lastTickRef.current) / 1000;
      if (dtSec >= 1 / safeFps) {
        lastTickRef.current = now;
        setFrame((prev) => (prev + Math.max(1, Math.round(dtSec * safeFps))) % totalFrames);
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, safeFps, totalFrames]);

  const dims =
    aspect === '9:16'
      ? {width: 360, height: 640}
      : aspect === '1:1'
        ? {width: 480, height: 480}
        : {width: 640, height: 360};

  const isTransition = preset.compatibility.kind === 'transition';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${preset.name} preview`}
      data-testid="preset-expanded-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-[var(--studio-radius-lg)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-surface)]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[var(--studio-text-primary)] truncate">
                {preset.name}
              </h2>
              <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-subtle)] text-[var(--studio-text-secondary)]">
                {preset.isUserPreset ? 'Custom Preset' : 'Built-In'}
              </span>
            </div>
            <div className="text-[11px] text-[var(--studio-text-muted)] mt-0.5">
              {preset.category}
              {preset.subcategory ? ` · ${preset.subcategory}` : ''} ·{' '}
              <span className="font-mono tabular-nums">
                {totalFrames}f ({durationSec.toFixed(2)}s @ {safeFps}fps)
              </span>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close preview modal"
            onClick={onClose}
            className="w-7 h-7 rounded-[var(--studio-radius-sm)] flex items-center justify-center text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)] hover:bg-[var(--studio-bg-elevated)]"
          >
            <IconClose size={14} />
          </button>
        </div>

        {/* Aspect Switcher + Stage */}
        <div className="p-4 flex flex-col items-center gap-3 bg-[#0f0a19]">
          <div className="w-full flex items-center justify-between gap-2">
            <div className="flex items-center gap-1" role="group" aria-label="Preview aspect ratio">
              {(['16:9', '9:16', '1:1'] as StageAspect[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setAspect(ratio)}
                  className={`px-2 py-1 rounded text-[10px] font-mono font-semibold border transition-colors ${
                    aspect === ratio
                      ? 'bg-[var(--studio-accent)] border-[var(--studio-accent)] text-[var(--studio-accent-fg)]'
                      : 'bg-[var(--studio-bg-elevated)] border-[var(--studio-border-subtle)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)]'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
            <span className="text-[10px] font-mono tabular-nums text-[var(--studio-text-muted)]">
              Frame {frame} / {totalFrames - 1} ({(frame / safeFps).toFixed(2)}s)
            </span>
          </div>

          <div
            className="relative rounded-md overflow-hidden border border-[var(--studio-border-default)] shadow-lg flex items-center justify-center"
            style={{
              width: aspect === '9:16' ? 210 : aspect === '1:1' ? 300 : '100%',
              maxWidth: aspect === '16:9' ? 560 : undefined,
              aspectRatio: aspect === '9:16' ? '9 / 16' : aspect === '1:1' ? '1 / 1' : '16 / 9',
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
              localFrame={frame}
              totalFrames={totalFrames}
              fps={safeFps}
              width={dims.width}
              height={dims.height}
              mode="preview"
              motionBrand={motionBrand}
            />
          </div>

          {/* Interactive Timeline Scrubber */}
          <div className="w-full flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsPlaying((prev) => !prev)}
              className="px-2.5 h-7 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-[11px] font-medium text-[var(--studio-text-primary)] hover:border-[var(--studio-accent)] shrink-0"
            >
              {isPlaying ? '❚❚ Pause' : '▶ Play'}
            </button>
            <input
              type="range"
              aria-label="Scrub preview timeline"
              min={0}
              max={totalFrames - 1}
              value={frame}
              onChange={(e) => {
                setIsPlaying(false);
                setFrame(Number(e.target.value));
              }}
              className="flex-1 accent-[var(--studio-accent)] cursor-pointer"
            />
          </div>
        </div>

        {/* Footer Info & CTA */}
        <div className="p-4 border-t border-[var(--studio-border-subtle)] flex flex-col gap-3 bg-[var(--studio-bg-surface)]">
          <p className="text-xs text-[var(--studio-text-secondary)] leading-relaxed">
            {preset.description}
          </p>

          {preset.tags && preset.tags.length > 0 ? (
            <div className="text-[10px] text-[var(--studio-text-muted)] font-mono">
              Tags: {preset.tags.join(', ')}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              leadingIcon={<IconPlus size={12} />}
              onClick={() => {
                onAddAtPlayhead(preset);
                onClose();
              }}
            >
              {isTransition ? 'Add Transition at Playhead' : 'Add Preset at Playhead'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
