import type {InputHTMLAttributes} from 'react';

export interface NumberInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
  unit?: string;
}

export function NumberInput({
  label,
  unit,
  id,
  className = '',
  ...props
}: NumberInputProps) {
  return (
    <div className="flex flex-col gap-1 min-w-0">
      {label ? (
        <label
          htmlFor={id}
          className="text-[11px] font-medium text-[var(--studio-text-secondary)] truncate"
        >
          {label}
        </label>
      ) : null}
      <div className="relative flex items-center">
        <input
          id={id}
          type="number"
          className={`w-full h-7 px-2.5 ${unit ? 'pr-8' : ''} rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] font-mono text-xs text-[var(--studio-text-primary)] transition-colors focus-visible:outline-none focus-visible:border-[var(--studio-accent)] disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
          {...props}
        />
        {unit ? (
          <span className="pointer-events-none absolute right-2 font-mono text-[10px] text-[var(--studio-text-muted)]">
            {unit}
          </span>
        ) : null}
      </div>
    </div>
  );
}
