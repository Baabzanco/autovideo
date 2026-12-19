import {useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode} from 'react';

export interface ResizableSplitProps {
  direction: 'horizontal' | 'vertical';
  primary?: 'first' | 'second';
  defaultSize: number;
  minSize?: number;
  maxSize?: number;
  minOppositeSize?: number;
  first: ReactNode;
  second: ReactNode;
  className?: string;
  ariaLabel?: string;
}

export function ResizableSplit({
  direction,
  primary = 'first',
  defaultSize,
  minSize = 180,
  maxSize = 560,
  minOppositeSize = 200,
  first,
  second,
  className = '',
  ariaLabel = 'Resize panels',
}: ResizableSplitProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<number>(defaultSize);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const clampSize = useCallback(
    (next: number): number => {
      const container = containerRef.current;
      if (!container) {
        return Math.min(maxSize, Math.max(minSize, next));
      }
      const rect = container.getBoundingClientRect();
      const total = direction === 'horizontal' ? rect.width : rect.height;
      const availableMax = Math.max(minSize, Math.min(maxSize, total - minOppositeSize - 4));
      return Math.min(availableMax, Math.max(minSize, Math.round(next)));
    },
    [direction, maxSize, minOppositeSize, minSize],
  );

  useEffect(() => {
    if (!isDragging) return;

    const handlePointerMove = (event: PointerEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();

      let rawSize: number;
      if (direction === 'horizontal') {
        rawSize =
          primary === 'first'
            ? event.clientX - rect.left
            : rect.right - event.clientX;
      } else {
        rawSize =
          primary === 'first'
            ? event.clientY - rect.top
            : rect.bottom - event.clientY;
      }

      setSize(clampSize(rawSize));
    };

    const handlePointerUp = () => {
      setIsDragging(false);
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = direction === 'horizontal' ? 'col-resize' : 'row-resize';
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    return () => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [clampSize, direction, isDragging, primary]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 32 : 12;
    const growKey =
      direction === 'horizontal'
        ? primary === 'first'
          ? 'ArrowRight'
          : 'ArrowLeft'
        : primary === 'first'
          ? 'ArrowDown'
          : 'ArrowUp';
    const shrinkKey =
      direction === 'horizontal'
        ? primary === 'first'
          ? 'ArrowLeft'
          : 'ArrowRight'
        : primary === 'first'
          ? 'ArrowUp'
          : 'ArrowDown';

    if (event.key === growKey) {
      event.preventDefault();
      setSize((prev) => clampSize(prev + step));
    } else if (event.key === shrinkKey) {
      event.preventDefault();
      setSize((prev) => clampSize(prev - step));
    } else if (event.key === 'Home') {
      event.preventDefault();
      setSize(defaultSize);
    }
  };

  const gridTemplate =
    primary === 'first'
      ? `${size}px 4px minmax(0, 1fr)`
      : `minmax(0, 1fr) 4px ${size}px`;

  return (
    <div
      ref={containerRef}
      style={
        direction === 'horizontal'
          ? {gridTemplateColumns: gridTemplate}
          : {gridTemplateRows: gridTemplate}
      }
      className={`grid min-h-0 min-w-0 w-full h-full ${className}`}
    >
      <div className="min-h-0 min-w-0 overflow-hidden flex flex-col">{first}</div>

      <div
        role="separator"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-orientation={direction === 'horizontal' ? 'vertical' : 'horizontal'}
        aria-valuenow={size}
        aria-valuemin={minSize}
        aria-valuemax={maxSize}
        title="Drag to resize · Double-click to reset"
        onPointerDown={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDoubleClick={() => setSize(clampSize(defaultSize))}
        onKeyDown={handleKeyDown}
        className={`relative flex items-center justify-center bg-[var(--studio-border-subtle)] transition-colors focus-visible:outline-none focus-visible:bg-[var(--studio-accent)] ${
          direction === 'horizontal'
            ? 'cursor-col-resize hover:bg-[var(--studio-accent)]/70'
            : 'cursor-row-resize hover:bg-[var(--studio-accent)]/70'
        } ${isDragging ? 'bg-[var(--studio-accent)]' : ''}`}
      >
        <span
          aria-hidden="true"
          className={`rounded-full bg-[var(--studio-border-strong)] ${
            direction === 'horizontal' ? 'w-[2px] h-6' : 'h-[2px] w-6'
          }`}
        />
      </div>

      <div className="min-h-0 min-w-0 overflow-hidden flex flex-col">{second}</div>
    </div>
  );
}
