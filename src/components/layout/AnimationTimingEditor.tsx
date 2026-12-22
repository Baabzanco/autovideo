import React, {useRef} from 'react';
import {clamp, parseBezier, parseNumber, parseString} from '../../presets/easing';
import {
  DEFAULT_EASING_OPTIONS,
  type CubicBezierTuple,
  type DurationBehavior,
  type PresetEasing,
  type PresetParams,
} from '../../presets/types';
import {BezierCurveEditor} from './BezierCurveEditor';

export interface AnimationTimingEditorProps {
  clipTotalSeconds: number;
  mergedParams: PresetParams;
  schemaKeys: Set<string>;
  trackLocked: boolean;
  onUpdateParams: (patch: Record<string, unknown>, options?: {recordHistory?: boolean}) => void;
}

const QUICK_EASING_PILLS: Array<{id: PresetEasing; label: string}> = [
  {id: 'linear', label: 'Linear'},
  {id: 'smooth', label: 'Smooth'},
  {id: 'easeOutCubic', label: 'Ease Out'},
  {id: 'easeInOutCubic', label: 'In Out'},
  {id: 'spring', label: 'Spring'},
  {id: 'bounce', label: 'Bounce'},
  {id: 'overshoot', label: 'Overshoot'},
  {id: 'cubicBezier', label: 'Bézier'},
];

export const AnimationTimingEditor: React.FC<AnimationTimingEditorProps> = ({
  clipTotalSeconds,
  mergedParams,
  schemaKeys,
  trackLocked,
  onUpdateParams,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);

  const hasDelay = schemaKeys.has('delay');
  const hasEntrance = schemaKeys.has('entranceDuration');
  const hasHold = schemaKeys.has('holdDuration');
  const hasExit = schemaKeys.has('exitDuration');
  const hasDurationBehavior = schemaKeys.has('durationBehavior');
  const hasEasing = schemaKeys.has('easing');
  const hasBezier = schemaKeys.has('bezierCurve');

  const staggerKey = schemaKeys.has('stagger')
    ? 'stagger'
    : schemaKeys.has('wordStagger')
      ? 'wordStagger'
      : schemaKeys.has('lineStagger')
        ? 'lineStagger'
        : schemaKeys.has('rowStagger')
          ? 'rowStagger'
          : schemaKeys.has('charStagger')
            ? 'charStagger'
            : null;

  const totalSec = Math.max(0.3, clipTotalSeconds);
  const rawDelay = hasDelay ? Math.max(0, parseNumber(mergedParams.delay, 0)) : 0;
  const rawEnter = hasEntrance ? Math.max(0.05, parseNumber(mergedParams.entranceDuration, 0.5)) : 0;
  const rawExit = hasExit ? Math.max(0, parseNumber(mergedParams.exitDuration, 0.45)) : 0;

  const delaySec = clamp(rawDelay, 0, totalSec * 0.6);
  const availAfterDelay = Math.max(0.1, totalSec - delaySec);
  const enterSec = hasEntrance
    ? clamp(rawEnter, 0.05, Math.max(0.05, availAfterDelay - Math.min(rawExit, availAfterDelay * 0.4)))
    : 0;
  const exitSec = hasExit ? clamp(rawExit, 0, Math.max(0, availAfterDelay - enterSec)) : 0;
  const holdSec = Math.max(0, availAfterDelay - enterSec - exitSec);

  const delayPct = (delaySec / totalSec) * 100;
  const enterPct = (enterSec / totalSec) * 100;
  const holdPct = (holdSec / totalSec) * 100;
  const exitPct = (exitSec / totalSec) * 100;

  const durationBehavior = parseString(
    mergedParams.durationBehavior,
    'preserve-phases',
  ) as DurationBehavior;
  const currentEasing = parseString(mergedParams.easing, 'easeOutCubic') as PresetEasing;
  const staggerSec = staggerKey ? Math.max(0, parseNumber(mergedParams[staggerKey], 0.08)) : 0;

  const startHandleDrag =
    (boundary: 'delay' | 'entrance' | 'exit') => (event: React.PointerEvent<HTMLDivElement>) => {
      if (trackLocked) return;
      event.preventDefault();
      event.stopPropagation();
      const bar = trackRef.current;
      if (!bar) return;

      const updateFromClientX = (clientX: number) => {
        const rect = bar.getBoundingClientRect();
        if (rect.width <= 0) return;
        const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
        const targetSec = Number((ratio * totalSec).toFixed(2));

        if (boundary === 'delay') {
          const nextDelay = clamp(targetSec, 0, Math.max(0, totalSec - enterSec - exitSec - 0.05));
          const nextHold = Math.max(0, Number((totalSec - nextDelay - enterSec - exitSec).toFixed(2)));
          onUpdateParams({delay: nextDelay, holdDuration: nextHold}, {recordHistory: false});
        } else if (boundary === 'entrance') {
          const nextEnter = clamp(
            Number((targetSec - delaySec).toFixed(2)),
            0.08,
            Math.max(0.08, totalSec - delaySec - exitSec),
          );
          const nextHold = Math.max(0, Number((totalSec - delaySec - nextEnter - exitSec).toFixed(2)));
          onUpdateParams(
            {entranceDuration: nextEnter, holdDuration: nextHold},
            {recordHistory: false},
          );
        } else {
          const nextExit = clamp(
            Number((totalSec - targetSec).toFixed(2)),
            0,
            Math.max(0, totalSec - delaySec - enterSec),
          );
          const nextHold = Math.max(0, Number((totalSec - delaySec - enterSec - nextExit).toFixed(2)));
          onUpdateParams({exitDuration: nextExit, holdDuration: nextHold}, {recordHistory: false});
        }
      };

      const onMove = (moveEvent: PointerEvent) => updateFromClientX(moveEvent.clientX);
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    };

  const applyPhaseNumericChange = (
    phase: 'delay' | 'entranceDuration' | 'holdDuration' | 'exitDuration',
    val: number,
  ) => {
    const clean = Math.max(0, Number(val.toFixed(2)));
    if (phase === 'delay') {
      const nextDelay = clamp(clean, 0, Math.max(0, totalSec - 0.1));
      const nextHold = Math.max(0, Number((totalSec - nextDelay - enterSec - exitSec).toFixed(2)));
      onUpdateParams({delay: nextDelay, holdDuration: nextHold});
      return;
    }
    if (phase === 'entranceDuration') {
      const nextEnter = clamp(clean, 0.05, Math.max(0.05, totalSec - delaySec));
      const nextHold = Math.max(0, Number((totalSec - delaySec - nextEnter - exitSec).toFixed(2)));
      onUpdateParams({entranceDuration: nextEnter, holdDuration: nextHold});
      return;
    }
    if (phase === 'exitDuration') {
      const nextExit = clamp(clean, 0, Math.max(0, totalSec - delaySec - enterSec));
      const nextHold = Math.max(0, Number((totalSec - delaySec - enterSec - nextExit).toFixed(2)));
      onUpdateParams({exitDuration: nextExit, holdDuration: nextHold});
      return;
    }
    const nextHold = clamp(clean, 0, 20);
    const nextTotal = Number((delaySec + enterSec + nextHold + exitSec).toFixed(2));
    onUpdateParams({holdDuration: nextHold, totalDuration: Math.max(0.3, nextTotal)});
  };

  return (
    <div
      data-testid="animation-timing-editor"
      className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-surface)] p-2.5 flex flex-col gap-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--studio-accent)]">
          Visual Timing &amp; Easing
        </span>
        <span className="font-mono text-[10px] tabular-nums text-[var(--studio-text-muted)]">
          {totalSec.toFixed(2)}s
        </span>
      </div>

      {/* Phase Bar (Delay / Entrance / Hold / Exit) */}
      {(hasEntrance || hasExit || hasDelay || hasHold) ? (
        <>
          <div
            ref={trackRef}
            className="relative h-7 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] overflow-hidden flex select-none"
          >
            {delayPct > 0.5 ? (
              <div
                style={{width: `${delayPct}%`}}
                className="h-full bg-slate-500/35 border-r border-white/15 flex items-center justify-center text-[9px] font-mono text-[var(--studio-text-secondary)] truncate px-1"
                title={`Delay: ${delaySec.toFixed(2)}s`}
              >
                {delayPct > 12 ? `Delay ${delaySec.toFixed(1)}s` : ''}
              </div>
            ) : null}

            {enterPct > 0.5 ? (
              <div
                style={{width: `${enterPct}%`}}
                className="h-full bg-indigo-500/45 border-r border-indigo-300/40 flex items-center justify-center text-[9px] font-mono text-indigo-100 truncate px-1"
                title={`Entrance: ${enterSec.toFixed(2)}s`}
              >
                {enterPct > 14 ? `In ${enterSec.toFixed(2)}s` : 'In'}
              </div>
            ) : null}

            <div
              style={{width: `${Math.max(0, holdPct)}%`}}
              className="h-full bg-emerald-500/20 flex items-center justify-center text-[9px] font-mono text-emerald-200 truncate px-1"
              title={`Hold: ${holdSec.toFixed(2)}s`}
            >
              {holdPct > 14 ? `Hold ${holdSec.toFixed(2)}s` : ''}
            </div>

            {exitPct > 0.5 ? (
              <div
                style={{width: `${exitPct}%`}}
                className="h-full bg-amber-500/40 border-l border-amber-300/40 flex items-center justify-center text-[9px] font-mono text-amber-100 truncate px-1"
                title={`Exit: ${exitSec.toFixed(2)}s`}
              >
                {exitPct > 14 ? `Out ${exitSec.toFixed(2)}s` : 'Out'}
              </div>
            ) : null}

            {/* Interactive drag handles */}
            {hasDelay ? (
              <div
                role="slider"
                aria-label="Drag delay duration"
                aria-valuenow={delaySec}
                onPointerDown={startHandleDrag('delay')}
                style={{left: `calc(${delayPct}% - 4px)`}}
                className="absolute top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 z-10"
                title="Drag to adjust delay"
              />
            ) : null}
            {hasEntrance ? (
              <div
                role="slider"
                aria-label="Drag entrance duration"
                aria-valuenow={enterSec}
                onPointerDown={startHandleDrag('entrance')}
                style={{left: `calc(${delayPct + enterPct}% - 4px)`}}
                className="absolute top-0 bottom-0 w-2 cursor-ew-resize hover:bg-indigo-300/60 z-10"
                title="Drag to adjust entrance duration"
              />
            ) : null}
            {hasExit ? (
              <div
                role="slider"
                aria-label="Drag exit duration"
                aria-valuenow={exitSec}
                onPointerDown={startHandleDrag('exit')}
                style={{left: `calc(${100 - exitPct}% - 4px)`}}
                className="absolute top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-300/60 z-10"
                title="Drag to adjust exit duration"
              />
            ) : null}
          </div>

          {/* Stagger Visualizer (when applicable) */}
          {staggerKey && staggerSec > 0 ? (
            <div className="flex flex-col gap-1" title={`Stagger offset: ${staggerSec.toFixed(2)}s per child`}>
              <div className="flex items-center justify-between text-[9px] text-[var(--studio-text-muted)]">
                <span>Internal Stagger Lanes</span>
                <span className="font-mono tabular-nums">+{staggerSec.toFixed(2)}s / step</span>
              </div>
              <div className="flex flex-col gap-0.5 px-1 py-1 rounded bg-[var(--studio-bg-panel)] border border-[var(--studio-border-subtle)]">
                {[0, 1, 2, 3].map((idx) => {
                  const leftPct = Math.min(72, ((delaySec + idx * staggerSec) / totalSec) * 100);
                  const barWidthPct = Math.max(8, Math.min(100 - leftPct, (enterSec / totalSec) * 100));
                  return (
                    <div key={idx} className="relative h-1.5 w-full rounded-full bg-white/5 overflow-hidden">
                      <div
                        style={{left: `${leftPct}%`, width: `${barWidthPct}%`}}
                        className="absolute top-0 bottom-0 rounded-full bg-[var(--studio-accent)]/75"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Synchronized Numeric Phase Inputs */}
          <div className="grid grid-cols-2 gap-1.5">
            {hasDelay ? (
              <label className="flex items-center justify-between gap-1 text-[10px]">
                <span className="text-[var(--studio-text-secondary)]">Delay (s)</span>
                <input
                  type="number"
                  min={0}
                  max={3}
                  step={0.05}
                  disabled={trackLocked}
                  value={Number(delaySec.toFixed(2))}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) applyPhaseNumericChange('delay', n);
                  }}
                  className="w-16 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[10px] text-right tabular-nums text-[var(--studio-text-primary)]"
                />
              </label>
            ) : null}
            {hasEntrance ? (
              <label className="flex items-center justify-between gap-1 text-[10px]">
                <span className="text-indigo-400 font-medium">Intro (s)</span>
                <input
                  type="number"
                  min={0.05}
                  max={5}
                  step={0.05}
                  disabled={trackLocked}
                  value={Number(enterSec.toFixed(2))}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) applyPhaseNumericChange('entranceDuration', n);
                  }}
                  className="w-16 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[10px] text-right tabular-nums text-[var(--studio-text-primary)]"
                />
              </label>
            ) : null}
            {hasHold ? (
              <label className="flex items-center justify-between gap-1 text-[10px]">
                <span className="text-emerald-400 font-medium">Hold (s)</span>
                <input
                  type="number"
                  min={0}
                  max={20}
                  step={0.1}
                  disabled={trackLocked}
                  value={Number(holdSec.toFixed(2))}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) applyPhaseNumericChange('holdDuration', n);
                  }}
                  className="w-16 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[10px] text-right tabular-nums text-[var(--studio-text-primary)]"
                />
              </label>
            ) : null}
            {hasExit ? (
              <label className="flex items-center justify-between gap-1 text-[10px]">
                <span className="text-amber-400 font-medium">Exit (s)</span>
                <input
                  type="number"
                  min={0}
                  max={5}
                  step={0.05}
                  disabled={trackLocked}
                  value={Number(exitSec.toFixed(2))}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) applyPhaseNumericChange('exitDuration', n);
                  }}
                  className="w-16 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[10px] text-right tabular-nums text-[var(--studio-text-primary)]"
                />
              </label>
            ) : null}
          </div>
        </>
      ) : null}

      {/* Duration Scaling Policy */}
      {hasDurationBehavior ? (
        <label className="flex items-center justify-between gap-2 text-[10px] pt-1 border-t border-[var(--studio-border-subtle)]">
          <span className="text-[var(--studio-text-secondary)] shrink-0">Duration Behavior</span>
          <select
            disabled={trackLocked}
            value={durationBehavior}
            onChange={(e) => onUpdateParams({durationBehavior: e.target.value})}
            data-testid="duration-behavior-select"
            className="flex-1 min-w-0 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-[10px] text-[var(--studio-text-primary)]"
          >
            <option value="preserve-phases">Preserve Intro &amp; Exit</option>
            <option value="stretch">Stretch Proportionally</option>
          </select>
        </label>
      ) : null}

      {/* Quick Easing Selector + Full Dropdown + Cubic Bézier */}
      {hasEasing ? (
        <div className="flex flex-col gap-1.5 pt-1 border-t border-[var(--studio-border-subtle)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">Easing</span>
            <select
              disabled={trackLocked}
              value={currentEasing}
              onChange={(e) => onUpdateParams({easing: e.target.value})}
              data-testid="timing-easing-select"
              className="h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-[10px] text-[var(--studio-text-primary)]"
            >
              {DEFAULT_EASING_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-1">
            {QUICK_EASING_PILLS.map((pill) => {
              const active = currentEasing === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  disabled={trackLocked}
                  onClick={() => onUpdateParams({easing: pill.id})}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-medium border transition-colors ${
                    active
                      ? 'bg-[var(--studio-accent)] border-[var(--studio-accent)] text-[var(--studio-accent-fg)]'
                      : 'bg-[var(--studio-bg-panel)] border-[var(--studio-border-subtle)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)]'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>
          {(hasBezier || currentEasing === 'cubicBezier') && currentEasing === 'cubicBezier' ? (
            <div className="pt-1">
              <BezierCurveEditor
                value={parseBezier(mergedParams.bezierCurve, [0.22, 1, 0.36, 1]) as CubicBezierTuple}
                onChange={(tuple) => onUpdateParams({bezierCurve: tuple})}
                disabled={trackLocked}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
