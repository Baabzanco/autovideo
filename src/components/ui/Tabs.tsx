export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  disabled?: boolean;
}

export interface TabsProps<T extends string = string> {
  items: ReadonlyArray<TabItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
}

export function Tabs<T extends string>({
  items,
  activeId,
  onChange,
  ariaLabel = 'Panel sections',
}: TabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex items-stretch border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-panel)] px-1 gap-0.5 overflow-hidden"
    >
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            disabled={item.disabled}
            title={item.label}
            onClick={() => onChange(item.id)}
            className={`relative flex-1 min-w-0 h-9 px-1.5 text-[11px] font-medium whitespace-nowrap truncate flex items-center justify-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--studio-accent)] disabled:opacity-45 disabled:cursor-not-allowed ${
              isActive
                ? 'text-[var(--studio-text-primary)]'
                : 'text-[var(--studio-text-muted)] hover:text-[var(--studio-text-secondary)]'
            }`}
          >
            {item.label}
            {isActive ? (
              <span
                aria-hidden="true"
                className="absolute inset-x-1 bottom-0 h-[2px] bg-[var(--studio-accent)] rounded-t"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
