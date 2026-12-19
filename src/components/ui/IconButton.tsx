import type {ButtonHTMLAttributes, ReactNode} from 'react';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: ReactNode;
  variant?: 'default' | 'ghost' | 'primary';
  size?: 'sm' | 'md';
  active?: boolean;
}

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'sm',
  active = false,
  className = '',
  type = 'button',
  title,
  ...props
}: IconButtonProps) {
  const sizeClass = size === 'sm' ? 'h-7 w-7' : 'h-8 w-8';

  const variantClass = active
    ? 'bg-[var(--studio-accent-subtle)] text-[var(--studio-accent)] border border-[var(--studio-accent)]/40'
    : variant === 'primary'
      ? 'bg-[var(--studio-accent)] text-white hover:enabled:bg-[var(--studio-accent-hover)] border border-transparent'
      : variant === 'default'
        ? 'bg-[var(--studio-bg-control)] text-[var(--studio-text-primary)] border border-[var(--studio-border-default)] hover:enabled:bg-[var(--studio-bg-control-hover)]'
        : 'bg-transparent text-[var(--studio-text-secondary)] hover:enabled:bg-[var(--studio-bg-control)] hover:enabled:text-[var(--studio-text-primary)] border border-transparent';

  return (
    <button
      type={type}
      aria-label={label}
      title={title ?? label}
      className={`inline-flex items-center justify-center shrink-0 rounded-[var(--studio-radius-md)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--studio-accent)] disabled:opacity-40 disabled:cursor-not-allowed ${sizeClass} ${variantClass} ${className}`}
      {...props}
    >
      {icon}
    </button>
  );
}
