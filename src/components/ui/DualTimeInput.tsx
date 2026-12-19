import {useEffect, useState} from 'react';
import {formatSecondsFixed, secondsToFrames} from '../../utils/timing';

export interface DualTimeInputProps {
  id: string;
  label: string;
  frames: number;
  fps: number;
  minFrames?: number;
  maxFrames?: number;
  disabled?: boolean;
  onChangeFrames: (nextFrames: number) => void;
}

/**
 * Displays and edits a canonical integer frame value simultaneously in frames and seconds
 * (e.g. 100 frames = 3.333s at 30fps). Canonical state always stores integer frames.
 */
export function DualTimeInput({
  id,
  label,
  frames,
  fps,
  minFrames = 0,
  maxFrames,
  disabled = false,
  onChangeFrames,
}: DualTimeInputProps) {
  const [framesDraft, setFramesDraft] = useState<string>(String(frames));
  const [secondsDraft, setSecondsDraft] = useState<string>(
    formatSecondsFixed(frames, fps, 3),
  );
  const [editingField, setEditingField] = useState<'frames' | 'seconds' | null>(null);

  useEffect(() => {
    if (editingField !== 'frames') {
      setFramesDraft(String(frames));
    }
    if (editingField !== 'seconds') {
      setSecondsDraft(formatSecondsFixed(frames, fps, 3));
    }
  }, [frames, fps, editingField]);

  const commitFrames = (candidate: number) => {
    if (!Number.isFinite(candidate)) return;
    let next = Math.trunc(candidate);
    if (next < minFrames) next = minFrames;
    if (maxFrames !== undefined && next > maxFrames) next = maxFrames;
    onChangeFrames(next);
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={`${id}-frames`}
          className="text-[11px] font-medium text-[var(--studio-text-secondary)]"
        >
          {label}
        </label>
        <span className="font-mono text-[10px] tabular-nums text-[var(--studio-text-muted)]">
          {frames}f = {formatSecondsFixed(frames, fps, 3)}s
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <div className="relative flex items-center">
          <input
            id={`${id}-frames`}
            type="number"
            aria-label={`${label} (frames)`}
            min={minFrames}
            max={maxFrames}
            step={1}
            disabled={disabled}
            value={framesDraft}
            onFocus={() => setEditingField('frames')}
            onBlur={() => {
              setEditingField(null);
              setFramesDraft(String(frames));
            }}
            onChange={(event) => {
              const raw = event.target.value;
              setFramesDraft(raw);
              if (raw.trim() === '') return;
              const parsed = Number(raw);
              if (Number.isFinite(parsed)) {
                commitFrames(parsed);
                setSecondsDraft(
                  formatSecondsFixed(
                    Math.max(
                      minFrames,
                      maxFrames !== undefined
                        ? Math.min(maxFrames, Math.trunc(parsed))
                        : Math.trunc(parsed),
                    ),
                    fps,
                    3,
                  ),
                );
              }
            }}
            className="w-full h-7 px-2 pr-7 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] font-mono text-xs tabular-nums text-[var(--studio-text-primary)] disabled:opacity-50 focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
          />
          <span className="pointer-events-none absolute right-2 font-mono text-[10px] text-[var(--studio-text-muted)]">
            fr
          </span>
        </div>

        <div className="relative flex items-center">
          <input
            id={`${id}-seconds`}
            type="number"
            aria-label={`${label} (seconds)`}
            min={minFrames / fps}
            max={maxFrames !== undefined ? maxFrames / fps : undefined}
            step={0.05}
            disabled={disabled}
            value={secondsDraft}
            onFocus={() => setEditingField('seconds')}
            onBlur={() => {
              setEditingField(null);
              setSecondsDraft(formatSecondsFixed(frames, fps, 3));
            }}
            onChange={(event) => {
              const raw = event.target.value;
              setSecondsDraft(raw);
              if (raw.trim() === '') return;
              const parsed = Number(raw);
              if (Number.isFinite(parsed) && parsed >= 0) {
                const converted = secondsToFrames(parsed, fps);
                commitFrames(converted);
                setFramesDraft(
                  String(
                    Math.max(
                      minFrames,
                      maxFrames !== undefined
                        ? Math.min(maxFrames, converted)
                        : converted,
                    ),
                  ),
                );
              }
            }}
            className="w-full h-7 px-2 pr-6 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] font-mono text-xs tabular-nums text-[var(--studio-text-primary)] disabled:opacity-50 focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
          />
          <span className="pointer-events-none absolute right-2 font-mono text-[10px] text-[var(--studio-text-muted)]">
            s
          </span>
        </div>
      </div>
    </div>
  );
}
