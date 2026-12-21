import type {ButtonHTMLAttributes, ReactNode} from 'react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'ghost';
  size?: 'sm' | 'md';
  leadingIcon?: ReactNode;
}

export function Button({
  variant = 'default',
  size = 'sm',
  leadingIcon,
  className = '',
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-1.5 rounded-[var(--studio-radius-md)] font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--studio-accent)] disabled:opacity-45 disabled:cursor-not-allowed';

  const sizeClass =
    size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3.5 text-xs';

  const variantClass =
    variant === 'primary'
      ? 'bg-[var(--studio-accent)] text-[var(--studio-accent-fg)] hover:enabled:bg-[var(--studio-accent-hover)] border border-transparent'
      : variant === 'ghost'
        ? 'bg-transparent text-[var(--studio-text-secondary)] hover:enabled:bg-[var(--studio-bg-control)] hover:enabled:text-[var(--studio-text-primary)] border border-transparent'
        : 'bg-[var(--studio-bg-control)] text-[var(--studio-text-primary)] border border-[var(--studio-border-default)] hover:enabled:bg-[var(--studio-bg-control-hover)] hover:enabled:border-[var(--studio-border-strong)]';

  return (
    <button
      type={type}
      className={`${base} ${sizeClass} ${variantClass} ${className}`}
      {...props}
    >
      {leadingIcon ? <span className="shrink-0 flex items-center">{leadingIcon}</span> : null}
      <span>{children}</span>
    </button>
  );
}
