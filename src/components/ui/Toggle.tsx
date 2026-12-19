export interface ToggleProps {
  id?: string;
  label: string;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  title?: string;
}

export function Toggle({
  id,
  label,
  checked,
  onChange,
  disabled = false,
  title,
}: ToggleProps) {
  return (
    <div className="flex items-center justify-between gap-3">
      <label
        htmlFor={id}
        className={`text-xs select-none ${
          disabled ? 'text-[var(--studio-text-disabled)] cursor-not-allowed' : 'text-[var(--studio-text-secondary)] cursor-pointer'
        }`}
      >
        {label}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        title={title ?? label}
        onClick={() => onChange?.(!checked)}
        className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--studio-accent)] disabled:opacity-45 disabled:cursor-not-allowed ${
          checked
            ? 'bg-[var(--studio-accent)] border-[var(--studio-accent)]'
            : 'bg-[var(--studio-bg-control)] border-[var(--studio-border-default)]'
        }`}
      >
        <span
          className={`inline-block h-2.5 w-2.5 rounded-full bg-white transition-transform duration-150 ${
            checked ? 'translate-x-3.5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}
