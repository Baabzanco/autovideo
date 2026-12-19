import type {SelectHTMLAttributes} from 'react';
import {IconChevronDown} from './Icons';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label?: string;
  options: ReadonlyArray<SelectOption>;
}

export function Select({
  label,
  options,
  id,
  className = '',
  ...props
}: SelectProps) {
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
      <div className="relative">
        <select
          id={id}
          className={`w-full h-7 pl-2.5 pr-7 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)] appearance-none transition-colors focus-visible:outline-none focus-visible:border-[var(--studio-accent)] disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
          {...props}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[var(--studio-text-muted)]">
          <IconChevronDown size={12} />
        </span>
      </div>
    </div>
  );
}
