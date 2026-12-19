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
      className="flex items-stretch border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-panel)] px-2 gap-1 overflow-x-auto"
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
            onClick={() => onChange(item.id)}
            className={`relative h-9 px-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--studio-accent)] disabled:opacity-45 disabled:cursor-not-allowed ${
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
