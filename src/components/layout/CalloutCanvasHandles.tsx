import React, {useEffect, useRef, useState, type PointerEvent as ReactPointerEvent} from 'react';
import {CALLOUT_PRESET_IDS} from '../../presets/calloutDefinitions';
import {clamp, parseNumber} from '../../presets/easing';
import {getPresetById, mergePresetDefaults} from '../../presets/registry';
import {useProjectStore} from '../../store/projectStore';
import type {MotionClip} from '../../types/timeline';

export interface CalloutCanvasHandlesProps {
  clip: MotionClip;
  containerRef: React.RefObject<HTMLDivElement | null>;
  compositionWidth: number;
  compositionHeight: number;
  locked: boolean;
}

type HandleKind =
  | 'anchor'
  | 'label'
  | 'start'
  | 'ctrl'
  | 'end'
  | 'target'
  | 'lens'
  | 'lensSize'
  | 'focus'
  | 'focusResize'
  | 'tooltip'
  | 'rect'
  | 'rectResize';

interface DragState {
  kind: HandleKind;
  startClientX: number;
  startClientY: number;
  rectW: number;
  rectH: number;
  initialParams: Record<string, number>;
}

const round1 = (v: number) => Math.round(v * 2) / 2;

export const CalloutCanvasHandles: React.FC<CalloutCanvasHandlesProps> = ({
  clip,
  containerRef,
  compositionWidth,
  compositionHeight,
  locked,
}) => {
  const userPresets = useProjectStore((state) => state.userPresets);
  const pushHistorySnapshot = useProjectStore((state) => state.pushHistorySnapshot);
  const updatePresetClipParams = useProjectStore((state) => state.updatePresetClipParams);

  const presetDef = getPresetById(clip.presetId, userPresets);
  const effectiveId = presetDef?.isUserPreset && presetDef.sourcePresetId ? presetDef.sourcePresetId : presetDef?.id ?? '';

  const dragRef = useRef<DragState | null>(null);
  const [activeHud, setActiveHud] = useState<string | null>(null);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dxPct = ((event.clientX - drag.startClientX) / Math.max(1, drag.rectW)) * 100;
      const dyPct = ((event.clientY - drag.startClientY) / Math.max(1, drag.rectH)) * 100;
      const p = drag.initialParams;

      if (drag.kind === 'anchor') {
        const nextX = round1(clamp(p.anchorX + dxPct, 2, 98));
        const nextY = round1(clamp(p.anchorY + dyPct, 2, 98));
        updatePresetClipParams(clip.id, {anchorX: nextX, anchorY: nextY}, {recordHistory: false});
        setActiveHud(`Anchor: ${nextX}%, ${nextY}%`);
      } else if (drag.kind === 'label') {
        const nextX = round1(clamp(p.labelX + dxPct, 4, 96));
        const nextY = round1(clamp(p.labelY + dyPct, 4, 96));
        updatePresetClipParams(clip.id, {labelX: nextX, labelY: nextY}, {recordHistory: false});
        setActiveHud(`Label: ${nextX}%, ${nextY}%`);
      } else if (drag.kind === 'start') {
        const nextX = round1(clamp(p.startX + dxPct, 2, 98));
        const nextY = round1(clamp(p.startY + dyPct, 2, 98));
        updatePresetClipParams(clip.id, {startX: nextX, startY: nextY}, {recordHistory: false});
        setActiveHud(`Start: ${nextX}%, ${nextY}%`);
      } else if (drag.kind === 'ctrl') {
        const nextX = round1(clamp(p.ctrlX + dxPct, 2, 98));
        const nextY = round1(clamp(p.ctrlY + dyPct, 2, 98));
        updatePresetClipParams(clip.id, {ctrlX: nextX, ctrlY: nextY}, {recordHistory: false});
        setActiveHud(`Curve: ${nextX}%, ${nextY}%`);
      } else if (drag.kind === 'end') {
        const nextX = round1(clamp(p.endX + dxPct, 2, 98));
        const nextY = round1(clamp(p.endY + dyPct, 2, 98));
        updatePresetClipParams(clip.id, {endX: nextX, endY: nextY}, {recordHistory: false});
        setActiveHud(`Tip: ${nextX}%, ${nextY}%`);
      } else if (drag.kind === 'target') {
        const nextX = round1(clamp(p.targetX + dxPct, 4, 96));
        const nextY = round1(clamp(p.targetY + dyPct, 4, 96));
        updatePresetClipParams(clip.id, {targetX: nextX, targetY: nextY}, {recordHistory: false});
        setActiveHud(`Target: ${nextX}%, ${nextY}%`);
      } else if (drag.kind === 'lens') {
        const nextX = round1(clamp(p.lensX + dxPct, 6, 94));
        const nextY = round1(clamp(p.lensY + dyPct, 6, 94));
        updatePresetClipParams(clip.id, {lensX: nextX, lensY: nextY}, {recordHistory: false});
        setActiveHud(`Lens: ${nextX}%, ${nextY}%`);
      } else if (drag.kind === 'lensSize') {
        const unitScale = Math.max(120, Math.min(compositionWidth, compositionHeight)) / 720;
        const deltaStagePx = ((event.clientX - drag.startClientX) / Math.max(1, drag.rectW)) * compositionWidth;
        const nextSize = Math.round(clamp(p.lensSize + (deltaStagePx * 2) / Math.max(0.2, unitScale), 90, 360));
        updatePresetClipParams(clip.id, {lensSize: nextSize}, {recordHistory: false});
        setActiveHud(`Lens Size: ${nextSize}px`);
      } else if (drag.kind === 'focus') {
        const nextX = round1(clamp(p.focusX + dxPct, 5, 95));
        const nextY = round1(clamp(p.focusY + dyPct, 5, 95));
        updatePresetClipParams(clip.id, {focusX: nextX, focusY: nextY}, {recordHistory: false});
        setActiveHud(`Focus: ${nextX}%, ${nextY}%`);
      } else if (drag.kind === 'focusResize') {
        const nextW = Math.round(clamp(p.focusWidth + dxPct * 2, 8, 85));
        const nextH = Math.round(clamp(p.focusHeight + dyPct * 2, 8, 85));
        updatePresetClipParams(clip.id, {focusWidth: nextW, focusHeight: nextH}, {recordHistory: false});
        setActiveHud(`Focus Size: ${nextW}% × ${nextH}%`);
      } else if (drag.kind === 'tooltip') {
        const nextOX = Math.round(clamp(p.tooltipOffsetX + dxPct, -35, 35));
        const nextOY = Math.round(clamp(p.tooltipOffsetY + dyPct, -35, 35));
        updatePresetClipParams(
          clip.id,
          {tooltipOffsetX: nextOX, tooltipOffsetY: nextOY},
          {recordHistory: false},
        );
        setActiveHud(`Tooltip Offset: ${nextOX}%, ${nextOY}%`);
      } else if (drag.kind === 'rect') {
        const nextX = round1(clamp(p.rectX + dxPct, 5, 95));
        const nextY = round1(clamp(p.rectY + dyPct, 5, 95));
        updatePresetClipParams(clip.id, {rectX: nextX, rectY: nextY}, {recordHistory: false});
        setActiveHud(`Region: ${nextX}%, ${nextY}%`);
      } else if (drag.kind === 'rectResize') {
        const nextW = Math.round(clamp(p.rectWidth + dxPct * 2, 8, 88));
        const nextH = Math.round(clamp(p.rectHeight + dyPct * 2, 8, 88));
        updatePresetClipParams(clip.id, {rectWidth: nextW, rectHeight: nextH}, {recordHistory: false});
        setActiveHud(`Region Size: ${nextW}% × ${nextH}%`);
      }
    };

    const onUp = () => {
      if (dragRef.current) {
        dragRef.current = null;
        setActiveHud(null);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [clip.id, compositionHeight, compositionWidth, updatePresetClipParams]);

  if (!presetDef || !CALLOUT_PRESET_IDS.has(effectiveId)) return null;

  const params = mergePresetDefaults(presetDef, clip.presetParams);
  const startDrag = (kind: HandleKind, event: ReactPointerEvent) => {
    if (locked || event.button !== 0) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    event.preventDefault();
    event.stopPropagation();
    pushHistorySnapshot();

    dragRef.current = {
      kind,
      startClientX: event.clientX,
      startClientY: event.clientY,
      rectW: rect.width,
      rectH: rect.height,
      initialParams: {
        anchorX: parseNumber(params.anchorX, 50),
        anchorY: parseNumber(params.anchorY, 50),
        labelX: parseNumber(params.labelX, 60),
        labelY: parseNumber(params.labelY, 35),
        startX: parseNumber(params.startX, 20),
        startY: parseNumber(params.startY, 28),
        ctrlX: parseNumber(params.ctrlX, 38),
        ctrlY: parseNumber(params.ctrlY, 16),
        endX: parseNumber(params.endX, 58),
        endY: parseNumber(params.endY, 56),
        targetX: parseNumber(params.targetX, 50),
        targetY: parseNumber(params.targetY, 50),
        lensX: parseNumber(params.lensX, 66),
        lensY: parseNumber(params.lensY, 36),
        lensSize: parseNumber(params.lensSize, 196),
        focusX: parseNumber(params.focusX, 44),
        focusY: parseNumber(params.focusY, 56),
        focusWidth: parseNumber(params.focusWidth, 32),
        focusHeight: parseNumber(params.focusHeight, 34),
        tooltipOffsetX: parseNumber(params.tooltipOffsetX, 0),
        tooltipOffsetY: parseNumber(params.tooltipOffsetY, -18),
        rectX: parseNumber(params.rectX, 50),
        rectY: parseNumber(params.rectY, 52),
        rectWidth: parseNumber(params.rectWidth, 36),
        rectHeight: parseNumber(params.rectHeight, 38),
      },
    };
  };

  const renderDot = (
    kind: HandleKind,
    xPct: number,
    yPct: number,
    label: string,
    colorClass = 'bg-violet-500 border-white',
    isSquare = false,
  ) => (
    <button
      key={kind}
      type="button"
      data-testid={`canvas-handle-${kind}`}
      aria-label={`Drag ${label}`}
      title={`Drag ${label}`}
      onPointerDown={(e) => startDrag(kind, e)}
      style={{left: `${xPct}%`, top: `${yPct}%`}}
      className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center border-2 shadow-lg transition-transform hover:scale-125 cursor-grab active:cursor-grabbing ${colorClass} ${
        isSquare ? 'w-3.5 h-3.5 rounded-[3px]' : 'w-4 h-4 rounded-full'
      }`}
    >
      <span className="sr-only">{label}</span>
    </button>
  );

  const handles: React.ReactNode[] = [];

  if (effectiveId === 'callout-connected-line' || effectiveId === 'callout-numbered-marker') {
    handles.push(renderDot('anchor', parseNumber(params.anchorX, 30), parseNumber(params.anchorY, 54), 'Anchor'));
    handles.push(
      renderDot('label', parseNumber(params.labelX, 60), parseNumber(params.labelY, 32), 'Label', 'bg-sky-500 border-white', true),
    );
  } else if (effectiveId === 'callout-hand-drawn-arrow') {
    const sx = parseNumber(params.startX, 20);
    const sy = parseNumber(params.startY, 28);
    const cx = parseNumber(params.ctrlX, 38);
    const cy = parseNumber(params.ctrlY, 16);
    const ex = parseNumber(params.endX, 58);
    const ey = parseNumber(params.endY, 56);
    handles.push(
      <svg key="guide" className="pointer-events-none absolute inset-0 w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
        <line x1={sx} y1={sy} x2={cx} y2={cy} stroke="rgba(255,255,255,0.45)" strokeWidth="0.35" strokeDasharray="1.5 1.5" />
        <line x1={cx} y1={cy} x2={ex} y2={ey} stroke="rgba(255,255,255,0.45)" strokeWidth="0.35" strokeDasharray="1.5 1.5" />
      </svg>,
    );
    handles.push(renderDot('start', sx, sy, 'Arrow Start', 'bg-emerald-500 border-white'));
    handles.push(renderDot('ctrl', cx, cy, 'Curve Control', 'bg-amber-400 border-slate-900', true));
    handles.push(renderDot('end', ex, ey, 'Arrow Tip', 'bg-rose-500 border-white'));
  } else if (effectiveId === 'callout-pulse-marker') {
    handles.push(renderDot('target', parseNumber(params.targetX, 50), parseNumber(params.targetY, 50), 'Pulse Target'));
  } else if (effectiveId === 'callout-magnifying-lens') {
    const lx = parseNumber(params.lensX, 66);
    const ly = parseNumber(params.lensY, 36);
    const lensSize = parseNumber(params.lensSize, 196);
    const unitScale = Math.max(120, Math.min(compositionWidth, compositionHeight)) / 720;
    const halfWPct = ((lensSize * unitScale) / 2 / Math.max(1, compositionWidth)) * 100;
    handles.push(renderDot('target', parseNumber(params.targetX, 38), parseNumber(params.targetY, 66), 'Sample Target', 'bg-amber-400 border-slate-900'));
    handles.push(renderDot('lens', lx, ly, 'Lens Position', 'bg-violet-500 border-white'));
    handles.push(renderDot('lensSize', clamp(lx + halfWPct, 6, 98), ly, 'Resize Lens', 'bg-sky-400 border-white', true));
  } else if (effectiveId === 'callout-spotlight-highlight') {
    const fx = parseNumber(params.focusX, 44);
    const fy = parseNumber(params.focusY, 56);
    const fw = parseNumber(params.focusWidth, 32);
    const fh = parseNumber(params.focusHeight, 34);
    handles.push(renderDot('focus', fx, fy, 'Focus Center'));
    handles.push(
      renderDot('focusResize', clamp(fx + fw / 2, 4, 98), clamp(fy + fh / 2, 4, 98), 'Resize Focus Region', 'bg-sky-400 border-white', true),
    );
  } else if (effectiveId === 'callout-floating-tooltip') {
    const ax = parseNumber(params.anchorX, 50);
    const ay = parseNumber(params.anchorY, 64);
    const ox = parseNumber(params.tooltipOffsetX, 0);
    const oy = parseNumber(params.tooltipOffsetY, -18);
    handles.push(renderDot('anchor', ax, ay, 'Tooltip Anchor'));
    handles.push(renderDot('tooltip', clamp(ax + ox, 5, 95), clamp(ay + oy, 5, 95), 'Tooltip Card', 'bg-sky-500 border-white', true));
  } else if (effectiveId === 'callout-focus-brackets') {
    const rx = parseNumber(params.rectX, 50);
    const ry = parseNumber(params.rectY, 52);
    const rw = parseNumber(params.rectWidth, 36);
    const rh = parseNumber(params.rectHeight, 38);
    handles.push(renderDot('rect', rx, ry, 'Target Region'));
    handles.push(
      renderDot('rectResize', clamp(rx + rw / 2, 4, 98), clamp(ry + rh / 2, 4, 98), 'Resize Target Region', 'bg-sky-400 border-white', true),
    );
  }

  return (
    <div
      data-testid="callout-canvas-handles"
      className="pointer-events-none absolute inset-0 z-20"
    >
      {handles}
      {activeHud ? (
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-black/80 border border-violet-400/60 font-mono text-[10px] text-violet-200 shadow">
          {activeHud}
        </div>
      ) : null}
    </div>
  );
};
