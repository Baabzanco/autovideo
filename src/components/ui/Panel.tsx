import type {ReactNode} from 'react';

export interface PanelProps {
  title?: string;
  headerRight?: ReactNode;
  headerSlot?: ReactNode;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
}

export function Panel({
  title,
  headerRight,
  headerSlot,
  children,
  className = '',
  ariaLabel,
}: PanelProps) {
  return (
    <section
      aria-label={ariaLabel ?? title}
      className={`flex flex-col min-h-0 min-w-0 bg-[var(--studio-bg-panel)] ${className}`}
    >
      {headerSlot ? (
        headerSlot
      ) : title || headerRight ? (
        <div className="h-[var(--studio-panel-header-height)] shrink-0 px-3 border-b border-[var(--studio-border-subtle)] flex items-center justify-between gap-2 bg-[var(--studio-bg-panel)]">
          {title ? (
            <h2 className="text-xs font-semibold tracking-tight text-[var(--studio-text-secondary)] whitespace-nowrap truncate">
              {title}
            </h2>
          ) : (
            <span />
          )}
          {headerRight ? <div className="flex items-center gap-1.5 shrink-0">{headerRight}</div> : null}
        </div>
      ) : null}
      <div className="flex-1 min-h-0 flex flex-col">{children}</div>
    </section>
  );
}
