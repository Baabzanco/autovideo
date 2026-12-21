import React, {useRef, useState} from 'react';
import {clamp} from '../../presets/easing';
import type {CubicBezierTuple} from '../../presets/types';

export interface BezierCurveEditorProps {
  value: CubicBezierTuple;
  onChange: (next: CubicBezierTuple) => void;
  disabled?: boolean;
}

const CURVE_PRESETS: Array<{label: string; points: CubicBezierTuple}> = [
  {label: 'Ease', points: [0.25, 0.1, 0.25, 1]},
  {label: 'Smooth', points: [0.22, 1, 0.36, 1]},
  {label: 'Snap', points: [0.16, 1, 0.3, 1]},
  {label: 'Overshoot', points: [0.34, 1.56, 0.64, 1]},
];

const BOX_SIZE = 156;
const PAD = 18;
const PLOT = BOX_SIZE - PAD * 2;

function toSvgX(x: number): number {
  return PAD + x * PLOT;
}

function toSvgY(y: number): number {
  return PAD + (1 - y) * PLOT;
}

export const BezierCurveEditor: React.FC<BezierCurveEditorProps> = ({
  value,
  onChange,
  disabled = false,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState<'p1' | 'p2' | null>(null);

  const [x1, y1, x2, y2] = value;

  const updatePointFromClient = (clientX: number, clientY: number, handle: 'p1' | 'p2') => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const relX = (clientX - rect.left) * (BOX_SIZE / Math.max(1, rect.width));
    const relY = (clientY - rect.top) * (BOX_SIZE / Math.max(1, rect.height));
    const nx = Number(clamp((relX - PAD) / PLOT, 0, 1).toFixed(2));
    const ny = Number(clamp(1 - (relY - PAD) / PLOT, -0.6, 1.6).toFixed(2));
    if (handle === 'p1') {
      onChange([nx, ny, x2, y2]);
    } else {
      onChange([x1, y1, nx, ny]);
    }
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging || disabled) return;
    updatePointFromClient(event.clientX, event.clientY, dragging);
  };

  const handlePointerUp = () => {
    setDragging(null);
  };

  const pathD = `M ${toSvgX(0)} ${toSvgY(0)} C ${toSvgX(x1)} ${toSvgY(y1)}, ${toSvgX(x2)} ${toSvgY(y2)}, ${toSvgX(1)} ${toSvgY(1)}`;

  return (
    <div className="flex flex-col gap-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-app)] p-2">
      <div className="flex items-center justify-center">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${BOX_SIZE} ${BOX_SIZE}`}
          className={`w-36 h-36 select-none touch-none ${disabled ? 'opacity-50' : ''}`}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          {/* Plot grid */}
          <rect
            x={PAD}
            y={PAD}
            width={PLOT}
            height={PLOT}
            fill="var(--studio-bg-elevated)"
            stroke="var(--studio-border-default)"
            strokeWidth={1}
          />
          <line
            x1={toSvgX(0)}
            y1={toSvgY(0)}
            x2={toSvgX(1)}
            y2={toSvgY(1)}
            stroke="var(--studio-border-default)"
            strokeDasharray="3 3"
            strokeWidth={1}
          />

          {/* Handle lines */}
          <line
            x1={toSvgX(0)}
            y1={toSvgY(0)}
            x2={toSvgX(x1)}
            y2={toSvgY(y1)}
            stroke="var(--studio-accent)"
            strokeOpacity={0.55}
            strokeWidth={1.2}
          />
          <line
            x1={toSvgX(1)}
            y1={toSvgY(1)}
            x2={toSvgX(x2)}
            y2={toSvgY(y2)}
            stroke="var(--studio-accent)"
            strokeOpacity={0.55}
            strokeWidth={1.2}
          />

          {/* Curve path */}
          <path
            d={pathD}
            fill="none"
            stroke="var(--studio-accent)"
            strokeWidth={2.5}
            strokeLinecap="round"
          />

          {/* Endpoints */}
          <circle cx={toSvgX(0)} cy={toSvgY(0)} r={3} fill="var(--studio-text-muted)" />
          <circle cx={toSvgX(1)} cy={toSvgY(1)} r={3} fill="var(--studio-text-muted)" />

          {/* Draggable P1 */}
          <circle
            cx={toSvgX(x1)}
            cy={toSvgY(y1)}
            r={6}
            fill="var(--studio-accent)"
            stroke="#ffffff"
            strokeWidth={1.5}
            className={disabled ? '' : 'cursor-grab active:cursor-grabbing'}
            onPointerDown={(e) => {
              if (disabled) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging('p1');
            }}
          />

          {/* Draggable P2 */}
          <circle
            cx={toSvgX(x2)}
            cy={toSvgY(y2)}
            r={6}
            fill="#a490c2"
            stroke="#ffffff"
            strokeWidth={1.5}
            className={disabled ? '' : 'cursor-grab active:cursor-grabbing'}
            onPointerDown={(e) => {
              if (disabled) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging('p2');
            }}
          />
        </svg>
      </div>

      {/* Numeric tuple inputs */}
      <div className="grid grid-cols-4 gap-1">
        {(['X1', 'Y1', 'X2', 'Y2'] as const).map((label, idx) => (
          <label key={label} className="flex flex-col gap-0.5 text-[9px] text-[var(--studio-text-muted)]">
            <span className="font-mono">{label}</span>
            <input
              type="number"
              step={0.05}
              min={idx % 2 === 0 ? 0 : -0.6}
              max={idx % 2 === 0 ? 1 : 1.6}
              disabled={disabled}
              value={value[idx]}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (!Number.isFinite(n)) return;
                const next: CubicBezierTuple = [...value];
                next[idx] = idx % 2 === 0 ? clamp(n, 0, 1) : clamp(n, -0.6, 1.6);
                onChange(next);
              }}
              className="w-full h-6 px-1 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] font-mono text-[10px] text-[var(--studio-text-primary)]"
            />
          </label>
        ))}
      </div>

      {/* Quick preset curves */}
      <div className="flex items-center gap-1 flex-wrap">
        {CURVE_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            disabled={disabled}
            onClick={() => onChange([...preset.points] as CubicBezierTuple)}
            className="px-1.5 py-0.5 rounded bg-[var(--studio-bg-elevated)] hover:bg-[var(--studio-accent)]/20 hover:text-[var(--studio-accent)] text-[9px] font-medium text-[var(--studio-text-secondary)] border border-[var(--studio-border-subtle)] transition-colors"
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
};
