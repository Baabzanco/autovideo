import {formatTimecode} from '../../utils/timing';

export interface TimecodeDisplayProps {
  frames?: number;
  fps?: number;
  value?: string;
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function TimecodeDisplay({
  frames = 0,
  fps = 30,
  value,
  label,
  size = 'md',
  className = '',
}: TimecodeDisplayProps) {
  const formatted = value ?? formatTimecode(frames, fps);

  return (
    <div
      className={`inline-flex items-center gap-2 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-subtle)] px-2.5 ${
        size === 'sm' ? 'h-6' : 'h-7'
      } ${className}`}
    >
      {label ? (
        <span className="text-[10px] font-medium text-[var(--studio-text-muted)] whitespace-nowrap">
          {label}
        </span>
      ) : null}
      <span
        className={`font-mono tracking-wider text-[var(--studio-text-primary)] whitespace-nowrap ${
          size === 'sm' ? 'text-[11px]' : 'text-xs'
        }`}
      >
        {formatted}
      </span>
    </div>
  );
}
