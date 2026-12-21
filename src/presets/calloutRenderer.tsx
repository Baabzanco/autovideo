import React from 'react';
import {SampleSceneArtwork} from './BeforeAfterRenderer';
import {
  applyPresetEasing,
  clamp,
  clamp01,
  parseBezier,
  parseBoolean,
  parseNumber,
  parseString,
} from './easing';
import type {
  PresetAnimationEvaluation,
  PresetEasing,
  PresetParams,
  TargetKeyframe,
} from './types';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.trim().replace('#', '');
  const a = clamp01(alpha);
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  return hex;
}

/** Deterministic pseudo-random offset in [-1, 1] for organic hand-drawn SVG strokes. */
function seededNoise(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

export function parseTargetKeyframes(raw: unknown): TargetKeyframe[] {
  if (!Array.isArray(raw)) return [];
  const list: TargetKeyframe[] = [];
  for (const item of raw) {
    if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const frame = Number(obj.frame);
      const x = Number(obj.x);
      const y = Number(obj.y);
      if (Number.isFinite(frame) && Number.isFinite(x) && Number.isFinite(y)) {
        list.push({frame: Math.max(0, Math.round(frame)), x, y});
      }
    }
  }
  return list.sort((a, b) => a.frame - b.frame);
}

/**
 * Interpolates manual target keyframes deterministically at localFrame.
 * Falls back to static parameter coordinates when no keyframes are defined.
 */
export function evaluateTargetPosition(
  params: PresetParams,
  localFrame: number,
  fallbackX: number,
  fallbackY: number,
): {x: number; y: number} {
  const kfs = parseTargetKeyframes(params.targetKeyframes);
  if (kfs.length === 0) return {x: fallbackX, y: fallbackY};
  if (kfs.length === 1 || localFrame <= kfs[0].frame) return {x: kfs[0].x, y: kfs[0].y};
  const last = kfs[kfs.length - 1];
  if (localFrame >= last.frame) return {x: last.x, y: last.y};

  for (let i = 0; i < kfs.length - 1; i += 1) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (localFrame >= a.frame && localFrame <= b.frame) {
      const span = Math.max(1, b.frame - a.frame);
      const t = clamp01((localFrame - a.frame) / span);
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
  }
  return {x: fallbackX, y: fallbackY};
}

/** Builds a deterministic jittered polyline path between quadratic Bezier samples. */
function buildHandDrawnCurvePath(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  roughness: number,
  unitScale: number,
): string {
  if (roughness <= 0.01) {
    return `M ${x0} ${y0} Q ${cx} ${cy} ${x1} ${y1}`;
  }
  const steps = 18;
  const amp = roughness * 7 * unitScale;
  const pts: Array<{x: number; y: number}> = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const inv = 1 - t;
    const bx = inv * inv * x0 + 2 * inv * t * cx + t * t * x1;
    const by = inv * inv * y0 + 2 * inv * t * cy + t * t * y1;
    const edgeFade = Math.sin(t * Math.PI);
    const jx = seededNoise(i * 3.1 + 1) * amp * edgeFade;
    const jy = seededNoise(i * 5.7 + 9) * amp * edgeFade;
    pts.push({x: bx + jx, y: by + jy});
  }
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 1; i < pts.length; i += 1) {
    d += ` L ${pts[i].x.toFixed(2)} ${pts[i].y.toFixed(2)}`;
  }
  return d;
}

export interface CalloutRendererProps {
  presetId: string;
  params: PresetParams;
  evalState: PresetAnimationEvaluation;
  localFrame: number;
  totalFrames: number;
  fps: number;
  width: number;
  height: number;
  unitScale: number;
  mode: 'stage' | 'preview';
  textStyle: React.CSSProperties;
  accentColor: string;
  bgColor: string;
  bgOpacity: number;
  borderColor: string;
  borderWidth: number;
  cornerRadius: number;
  shadowStrength: number;
  backdropBlur: number;
  opacity: number;
  renderUnderlay?: () => React.ReactNode;
}

export const CalloutRenderer: React.FC<CalloutRendererProps> = ({
  presetId,
  params,
  evalState,
  localFrame,
  totalFrames,
  fps,
  width,
  height,
  unitScale,
  mode,
  textStyle,
  accentColor,
  bgColor,
  bgOpacity,
  borderColor,
  borderWidth,
  cornerRadius,
  shadowStrength,
  backdropBlur,
  opacity,
  renderUnderlay,
}) => {
  const safeFps = Math.max(1, fps);
  const currentSec = localFrame / safeFps;
  const totalSec = Math.max(0.1, totalFrames / safeFps);
  const globalScale = clamp(parseNumber(params.scale, 1), 0.3, 2.5);
  const easing = parseString(params.easing, 'easeOutCubic') as PresetEasing;
  const bezier = parseBezier(params.bezierCurve, [0.22, 1, 0.36, 1]);
  const overshoot = clamp(parseNumber(params.overshoot, 0.28), 0, 1);
  const exitFade = 1 - evalState.exitProgress;

  const wrapperStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    pointerEvents: 'none',
    overflow: 'hidden',
    opacity: opacity * exitFade,
    transform: globalScale !== 1 ? `scale(${globalScale})` : undefined,
    transformOrigin: 'center center',
  };

  // ── PRESET 01 — Connected Line Callout ────────────────────────────────────
  if (presetId === 'callout-connected-line') {
    const title = parseString(params.title, 'Key Feature Detail');
    const description = parseString(params.description, '');
    const anchorPos = evaluateTargetPosition(
      params,
      localFrame,
      clamp(parseNumber(params.anchorX, 30), 2, 98),
      clamp(parseNumber(params.anchorY, 58), 2, 98),
    );
    const labelX = clamp(parseNumber(params.labelX, 62), 2, 98);
    const labelY = clamp(parseNumber(params.labelY, 28), 2, 98);
    const connectorStyle = parseString(params.connectorStyle, 'elbow');
    const lineThickness = Math.max(1, parseNumber(params.lineThickness, 2.5)) * unitScale;
    const lineColor = parseString(params.lineColor, '#ffffff');
    const dashPattern = parseString(params.dashPattern, 'solid');
    const anchorShape = parseString(params.anchorShape, 'ring');
    const anchorSize = Math.max(6, parseNumber(params.anchorSize, 14)) * unitScale;
    const showLabelBg = parseBoolean(params.showLabelBg, true);
    const textSpacing = Math.max(0, parseNumber(params.textSpacing, 4)) * unitScale;
    const drawDur = Math.max(0.1, parseNumber(params.drawDuration, 0.65));
    const seqMode = parseString(params.entranceSequence, 'sequential');

    const ax = (anchorPos.x / 100) * width;
    const ay = (anchorPos.y / 100) * height;
    const lx = (labelX / 100) * width;
    const ly = (labelY / 100) * height;

    const dotP = applyPresetEasing(clamp01(currentSec / 0.22), 'overshoot', {overshoot: 0.35});
    const lineStart = seqMode === 'sequential' ? 0.16 : 0.05;
    const lineP = applyPresetEasing(clamp01((currentSec - lineStart) / drawDur), easing, {bezier, overshoot: 0});
    const textStart = seqMode === 'sequential' ? lineStart + drawDur * 0.72 : 0.15;
    const textP = applyPresetEasing(clamp01((currentSec - textStart) / 0.45), 'easeOutCubic');

    const pathD = (() => {
      if (connectorStyle === 'straight') {
        return `M ${ax} ${ay} L ${lx} ${ly}`;
      }
      if (connectorStyle === 'curved') {
        const mx = (ax + lx) / 2;
        return `M ${ax} ${ay} C ${mx} ${ay}, ${mx} ${ly}, ${lx} ${ly}`;
      }
      // Clean elbow: travel diagonally/vertically first, then horizontal shelf
      const elbowX = ax + (lx - ax) * 0.55;
      return `M ${ax} ${ay} L ${elbowX} ${ly} L ${lx} ${ly}`;
    })();

    const strokeDasharray =
      dashPattern === 'dashed'
        ? `${10 * unitScale} ${7 * unitScale}`
        : dashPattern === 'dotted'
          ? `${2 * unitScale} ${6 * unitScale}`
          : undefined;

    const labelOnLeft = lx < ax;

    return (
      <div style={wrapperStyle}>
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          style={{position: 'absolute', inset: 0, overflow: 'visible'}}
        >
          {/* Connector Line drawn progressively via pathLength=100 */}
          <path
            d={pathD}
            fill="none"
            stroke={lineColor}
            strokeWidth={lineThickness}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={dashPattern === 'solid' ? 100 : strokeDasharray}
            strokeDashoffset={dashPattern === 'solid' ? (1 - lineP) * 100 : undefined}
            pathLength={dashPattern === 'solid' ? 100 : undefined}
            opacity={dashPattern === 'solid' ? clamp01(lineP * 2) : lineP}
            style={{filter: shadowStrength > 0 ? `drop-shadow(0 2px ${6 * unitScale}px rgba(0,0,0,${0.45 * shadowStrength}))` : undefined}}
          />

          {/* Anchor dot / ring / diamond / square */}
          <g transform={`translate(${ax}, ${ay}) scale(${dotP})`}>
            {anchorShape === 'ring' ? (
              <>
                <circle r={anchorSize * 0.55} fill={hexToRgba(accentColor, 0.25)} stroke={lineColor} strokeWidth={Math.max(1.5, lineThickness * 0.8)} />
                <circle r={anchorSize * 0.22} fill={lineColor} />
              </>
            ) : anchorShape === 'diamond' ? (
              <rect
                x={-anchorSize * 0.42}
                y={-anchorSize * 0.42}
                width={anchorSize * 0.84}
                height={anchorSize * 0.84}
                transform="rotate(45)"
                fill={accentColor}
                stroke={lineColor}
                strokeWidth={Math.max(1.5, lineThickness * 0.7)}
              />
            ) : anchorShape === 'square' ? (
              <rect
                x={-anchorSize * 0.45}
                y={-anchorSize * 0.45}
                width={anchorSize * 0.9}
                height={anchorSize * 0.9}
                rx={2 * unitScale}
                fill={accentColor}
                stroke={lineColor}
                strokeWidth={Math.max(1.5, lineThickness * 0.7)}
              />
            ) : (
              <circle r={anchorSize * 0.48} fill={accentColor} stroke={lineColor} strokeWidth={Math.max(1.5, lineThickness * 0.7)} />
            )}
          </g>
        </svg>

        {/* Title & Description Block */}
        <div
          style={{
            position: 'absolute',
            left: labelOnLeft ? undefined : `${lx + 10 * unitScale}px`,
            right: labelOnLeft ? `${width - lx + 10 * unitScale}px` : undefined,
            top: `${ly}px`,
            transform: `translateY(-50%) translateX(${(1 - textP) * (labelOnLeft ? 14 : -14) * unitScale}px)`,
            opacity: textP,
            maxWidth: `${width * 0.36}px`,
            padding: showLabelBg ? `${10 * unitScale}px ${14 * unitScale}px` : `${2 * unitScale}px`,
            borderRadius: showLabelBg ? `${cornerRadius}px` : undefined,
            background: showLabelBg ? hexToRgba(bgColor, bgOpacity) : undefined,
            border: showLabelBg && borderWidth > 0 ? `${borderWidth}px solid ${hexToRgba(borderColor, 0.3)}` : undefined,
            backdropFilter: showLabelBg && backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
            WebkitBackdropFilter: showLabelBg && backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
            boxShadow: showLabelBg && shadowStrength > 0 ? `0 ${10 * unitScale}px ${28 * unitScale}px rgba(0,0,0,${0.4 * shadowStrength})` : undefined,
            display: 'flex',
            flexDirection: 'column',
            gap: `${textSpacing}px`,
            textAlign: labelOnLeft ? 'right' : 'left',
          }}
        >
          <div style={{...textStyle}}>{title}</div>
          {description && (
            <div
              style={{
                ...textStyle,
                fontSize: `${Math.max(9, Number(textStyle.fontSize ?? 22) * 0.58)}px`,
                fontWeight: '400',
                opacity: 0.85,
              }}
            >
              {description}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── PRESET 02 — Hand-Drawn Arrow ──────────────────────────────────────────
  if (presetId === 'callout-hand-drawn-arrow') {
    const startX = (clamp(parseNumber(params.startX, 20), 2, 98) / 100) * width;
    const startY = (clamp(parseNumber(params.startY, 28), 2, 98) / 100) * height;
    const ctrlX = (clamp(parseNumber(params.ctrlX, 38), 2, 98) / 100) * width;
    const ctrlY = (clamp(parseNumber(params.ctrlY, 16), 2, 98) / 100) * height;
    const endPos = evaluateTargetPosition(
      params,
      localFrame,
      clamp(parseNumber(params.endX, 58), 2, 98),
      clamp(parseNumber(params.endY, 56), 2, 98),
    );
    const endX = (endPos.x / 100) * width;
    const endY = (endPos.y / 100) * height;
    const arrowStyle = parseString(params.arrowStyle, 'open');
    const arrowSize = Math.max(10, parseNumber(params.arrowSize, 22)) * unitScale;
    const strokeWidth = Math.max(1.5, parseNumber(params.strokeWidth, 4)) * unitScale;
    const strokeColor = parseString(params.strokeColor, '#fbbf24');
    const roughness = clamp01(parseNumber(params.roughness, 0.45));
    const enableBounce = parseBoolean(params.enableBounce, true);
    const drawDur = Math.max(0.15, parseNumber(params.drawDuration, 0.75));
    const loopBehavior = parseString(params.loopBehavior, 'none');
    const arrowLabel = parseString(params.labelText, '');

    let effectiveSec = currentSec;
    if (loopBehavior === 'repeat') {
      const cycle = Math.max(0.8, drawDur + 0.65);
      effectiveSec = currentSec % cycle;
    }

    const drawT = clamp01(effectiveSec / drawDur);
    const drawP = applyPresetEasing(drawT, easing, {bezier, overshoot: 0});
    const headP = clamp01((drawT - 0.72) / 0.28);

    const postDrawSec = Math.max(0, effectiveSec - drawDur);
    const bounceScale =
      enableBounce && drawT >= 1
        ? 1 + Math.sin(postDrawSec * 14) * Math.exp(-postDrawSec * 5.5) * 0.08
        : loopBehavior === 'pulse' && drawT >= 1
          ? 1 + Math.sin(postDrawSec * 5) * 0.045
          : 1;

    const pathD = buildHandDrawnCurvePath(startX, startY, ctrlX, ctrlY, endX, endY, roughness, unitScale);
    const tangentAngle = Math.atan2(endY - ctrlY, endX - ctrlX);
    const headAngleDeg = (tangentAngle * 180) / Math.PI;

    return (
      <div style={wrapperStyle}>
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          style={{
            position: 'absolute',
            inset: 0,
            overflow: 'visible',
            transform: `scale(${bounceScale})`,
            transformOrigin: `${endX}px ${endY}px`,
            filter: shadowStrength > 0 ? `drop-shadow(0 3px ${8 * unitScale}px rgba(0,0,0,${0.45 * shadowStrength}))` : undefined,
          }}
        >
          <path
            d={pathD}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={100}
            strokeDasharray={100}
            strokeDashoffset={(1 - drawP) * 100}
          />
          {headP > 0.02 && (
            <g transform={`translate(${endX}, ${endY}) rotate(${headAngleDeg}) scale(${headP})`}>
              {arrowStyle === 'triangle' ? (
                <polygon
                  points={`0,0 ${-arrowSize},${-arrowSize * 0.55} ${-arrowSize * 0.8},0 ${-arrowSize},${arrowSize * 0.55}`}
                  fill={strokeColor}
                />
              ) : arrowStyle === 'dot' ? (
                <circle r={arrowSize * 0.34} fill={strokeColor} />
              ) : arrowStyle === 'sketch' ? (
                <>
                  <path
                    d={`M ${-arrowSize} ${-arrowSize * 0.52} L 0 0 L ${-arrowSize * 0.92} ${arrowSize * 0.56}`}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={`M ${-arrowSize * 0.85} ${-arrowSize * 0.38} L ${-arrowSize * 0.12} ${1 * unitScale} L ${-arrowSize * 0.8} ${arrowSize * 0.4}`}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={Math.max(1, strokeWidth * 0.65)}
                    strokeLinecap="round"
                    opacity={0.75}
                  />
                </>
              ) : (
                <path
                  d={`M ${-arrowSize} ${-arrowSize * 0.52} L 0 0 L ${-arrowSize} ${arrowSize * 0.52}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </g>
          )}
        </svg>
        {arrowLabel && (
          <div
            style={{
              ...textStyle,
              position: 'absolute',
              left: `${startX}px`,
              top: `${startY - 12 * unitScale}px`,
              transform: 'translate(-50%, -100%)',
              padding: `${4 * unitScale}px ${10 * unitScale}px`,
              borderRadius: `${cornerRadius}px`,
              background: hexToRgba(bgColor, bgOpacity),
              border: `${Math.max(1, borderWidth)}px solid ${hexToRgba(strokeColor, 0.45)}`,
              whiteSpace: 'nowrap',
              opacity: clamp01(drawP * 1.4),
            }}
          >
            {arrowLabel}
          </div>
        )}
      </div>
    );
  }

  // ── PRESET 03 — Pulse Marker ──────────────────────────────────────────────
  if (presetId === 'callout-pulse-marker') {
    const pos = evaluateTargetPosition(
      params,
      localFrame,
      clamp(parseNumber(params.targetX, 50), 2, 98),
      clamp(parseNumber(params.targetY, 50), 2, 98),
    );
    const tx = (pos.x / 100) * width;
    const ty = (pos.y / 100) * height;
    const dotSize = Math.max(6, parseNumber(params.dotSize, 14)) * unitScale;
    const ringCount = Math.max(1, Math.min(5, Math.round(parseNumber(params.ringCount, 3))));
    const ringWidth = Math.max(1, parseNumber(params.ringWidth, 2.5)) * unitScale;
    const maxRadius = Math.max(20, parseNumber(params.expansionRadius, 68)) * unitScale;
    const dotColor = parseString(params.dotColor, '#ffffff');
    const ringColor = parseString(params.ringColor, '#38bdf8');
    const pulseOpacity = clamp01(parseNumber(params.pulseOpacity, 0.85));
    const freq = Math.max(0.2, parseNumber(params.pulseFrequency, 0.9));
    const pulseEasing = parseString(params.pulseEasing, 'easeOutCubic') as PresetEasing;
    const loopCount = Math.max(0, Math.round(parseNumber(params.loopCount, 0)));
    const showLabel = parseBoolean(params.showLabel, true);
    const labelText = parseString(params.labelText, 'TAP HERE');
    const labelSide = parseString(params.labelSide, 'right');

    const cyclePos = currentSec * freq;
    const rings = Array.from({length: ringCount}, (_, idx) => {
      const staggered = cyclePos + idx / ringCount;
      const doneCycles = Math.floor(staggered);
      if (loopCount > 0 && doneCycles >= loopCount) return null;
      const t = staggered % 1;
      const eased = applyPresetEasing(t, pulseEasing);
      const r = dotSize * 0.5 + eased * maxRadius;
      const alpha = (1 - t) * pulseOpacity;
      return {r, alpha, key: idx};
    });

    const labelP = applyPresetEasing(clamp01((currentSec - 0.15) / 0.4), 'easeOutCubic');
    const labelOffset = dotSize + 14 * unitScale;

    return (
      <div style={wrapperStyle}>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{position: 'absolute', inset: 0}}>
          {rings.map(
            (ring) =>
              ring && (
                <circle
                  key={ring.key}
                  cx={tx}
                  cy={ty}
                  r={ring.r}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth={ringWidth}
                  opacity={ring.alpha}
                />
              ),
          )}
          <circle
            cx={tx}
            cy={ty}
            r={dotSize * 0.65 * applyPresetEasing(clamp01(currentSec / 0.25), 'overshoot', {overshoot: 0.35})}
            fill={hexToRgba(ringColor, 0.35)}
          />
          <circle
            cx={tx}
            cy={ty}
            r={dotSize * 0.44 * applyPresetEasing(clamp01(currentSec / 0.25), 'overshoot', {overshoot: 0.35})}
            fill={dotColor}
            stroke={ringColor}
            strokeWidth={Math.max(1.5, ringWidth * 0.7)}
          />
        </svg>

        {showLabel && labelText && (
          <div
            style={{
              ...textStyle,
              position: 'absolute',
              left:
                labelSide === 'right'
                  ? `${tx + labelOffset}px`
                  : labelSide === 'left'
                    ? undefined
                    : `${tx}px`,
              right: labelSide === 'left' ? `${width - tx + labelOffset}px` : undefined,
              top:
                labelSide === 'bottom'
                  ? `${ty + labelOffset}px`
                  : labelSide === 'top'
                    ? undefined
                    : `${ty}px`,
              bottom: labelSide === 'top' ? `${height - ty + labelOffset}px` : undefined,
              transform:
                labelSide === 'top' || labelSide === 'bottom'
                  ? 'translateX(-50%)'
                  : 'translateY(-50%)',
              padding: `${5 * unitScale}px ${11 * unitScale}px`,
              borderRadius: `${cornerRadius}px`,
              background: hexToRgba(bgColor, bgOpacity),
              border: `${Math.max(1, borderWidth)}px solid ${hexToRgba(ringColor, 0.45)}`,
              backdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
              whiteSpace: 'nowrap',
              opacity: labelP,
            }}
          >
            {labelText}
          </div>
        )}
      </div>
    );
  }

  // ── PRESET 04 — Magnifying Lens (Real Underlying Pixels!) ─────────────────
  if (presetId === 'callout-magnifying-lens') {
    const samplePos = evaluateTargetPosition(
      params,
      localFrame,
      clamp(parseNumber(params.targetX, 38), 4, 96),
      clamp(parseNumber(params.targetY, 66), 4, 96),
    );
    const lensX = clamp(parseNumber(params.lensX, 66), 6, 94);
    const lensY = clamp(parseNumber(params.lensY, 36), 6, 94);
    const mag = clamp(parseNumber(params.magnification, 2.2), 1.1, 5.0);
    const lensSize = Math.max(60, parseNumber(params.lensSize, 196)) * unitScale;
    const lensShape = parseString(params.lensShape, 'circle');
    const lensBorderWidth = Math.max(0, parseNumber(params.lensBorderWidth, 3.5)) * unitScale;
    const lensBorderColor = parseString(params.lensBorderColor, '#ffffff');
    const showConnector = parseBoolean(params.showConnector, true);
    const bgDimOpacity = clamp01(parseNumber(params.bgDimOpacity, 0.28));
    const labelText = parseString(params.labelText, '');

    const targetPxX = (samplePos.x / 100) * width;
    const targetPxY = (samplePos.y / 100) * height;
    const lensCenterX = (lensX / 100) * width;
    const lensCenterY = (lensY / 100) * height;
    const half = lensSize / 2;

    const enterP = applyPresetEasing(evalState.enterProgress, easing, {bezier, overshoot});
    const lensScale = clamp(0.45 + enterP * 0.55, 0.2, 1.35);
    const radiusStyle = lensShape === 'circle' ? '9999px' : `${cornerRadius}px`;

    // Position the inner full-frame composition so (targetPxX, targetPxY) sits dead center in the lens
    const innerTx = half - targetPxX * mag;
    const innerTy = half - targetPxY * mag;

    return (
      <div style={wrapperStyle}>
        {/* Optional subtle background dimming outside the magnifying lens */}
        {bgDimOpacity > 0.01 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: `rgba(7, 9, 15, ${bgDimOpacity * evalState.clampedPresence})`,
            }}
          />
        )}

        {/* Connector line & target reticle */}
        {showConnector && (
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{position: 'absolute', inset: 0}}>
            <line
              x1={targetPxX}
              y1={targetPxY}
              x2={targetPxX + (lensCenterX - targetPxX) * clamp01(evalState.enterProgress * 1.1)}
              y2={targetPxY + (lensCenterY - targetPxY) * clamp01(evalState.enterProgress * 1.1)}
              stroke={lensBorderColor}
              strokeWidth={Math.max(1.5, 2 * unitScale)}
              strokeDasharray={`${6 * unitScale} ${5 * unitScale}`}
              opacity={0.85}
            />
            <circle
              cx={targetPxX}
              cy={targetPxY}
              r={Math.max(5, 9 * unitScale)}
              fill={hexToRgba(accentColor, 0.28)}
              stroke={lensBorderColor}
              strokeWidth={Math.max(1.5, 2 * unitScale)}
            />
            <circle cx={targetPxX} cy={targetPxY} r={Math.max(2, 3 * unitScale)} fill={lensBorderColor} />
          </svg>
        )}

        {/* Real Magnified Lens Viewport */}
        <div
          style={{
            position: 'absolute',
            left: `${lensCenterX - half}px`,
            top: `${lensCenterY - half}px`,
            width: `${lensSize}px`,
            height: `${lensSize}px`,
            borderRadius: radiusStyle,
            overflow: 'hidden',
            transform: `scale(${lensScale})`,
            transformOrigin: 'center center',
            border: lensBorderWidth > 0 ? `${lensBorderWidth}px solid ${lensBorderColor}` : 'none',
            boxShadow:
              shadowStrength > 0
                ? `0 ${18 * unitScale}px ${48 * unitScale}px rgba(0,0,0,${0.62 * shadowStrength}), inset 0 0 ${18 * unitScale}px rgba(255,255,255,0.12)`
                : undefined,
            background: '#090b12',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: `${width}px`,
              height: `${height}px`,
              transformOrigin: '0 0',
              transform: `translate(${innerTx}px, ${innerTy}px) scale(${mag})`,
            }}
          >
            {mode === 'stage' && renderUnderlay ? (
              renderUnderlay()
            ) : (
              <SampleSceneArtwork variant="after" />
            )}
          </div>
          {/* Subtle glass sheen */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: radiusStyle,
              background:
                'radial-gradient(circle at 28% 22%, rgba(255,255,255,0.16) 0%, transparent 48%)',
              pointerEvents: 'none',
            }}
          />
        </div>

        {/* Optional caption pill beneath lens */}
        {labelText && (
          <div
            style={{
              ...textStyle,
              position: 'absolute',
              left: `${lensCenterX}px`,
              top: `${lensCenterY + half + 12 * unitScale}px`,
              transform: 'translateX(-50%)',
              padding: `${4 * unitScale}px ${10 * unitScale}px`,
              borderRadius: `${6 * unitScale}px`,
              background: hexToRgba(bgColor, bgOpacity),
              border: `1px solid ${hexToRgba(lensBorderColor, 0.35)}`,
              whiteSpace: 'nowrap',
              opacity: evalState.clampedPresence,
            }}
          >
            {labelText}
          </div>
        )}
      </div>
    );
  }

  // ── PRESET 05 — Spotlight Highlight ───────────────────────────────────────
  if (presetId === 'callout-spotlight-highlight') {
    const pos = evaluateTargetPosition(
      params,
      localFrame,
      clamp(parseNumber(params.focusX, 44), 5, 95),
      clamp(parseNumber(params.focusY, 56), 5, 95),
    );
    const focusW = clamp(parseNumber(params.focusWidth, 32), 6, 94);
    const focusH = clamp(parseNumber(params.focusHeight, 34), 6, 94);
    const shape = parseString(params.shape, 'rect');
    const spotRadius = Math.max(0, parseNumber(params.spotCornerRadius, 16)) * unitScale;
    const overlayColor = parseString(params.overlayColor, '#07090f');
    const overlayOpacity = clamp01(parseNumber(params.overlayOpacity, 0.68));
    const feather = Math.max(0, parseNumber(params.feather, 0)) * unitScale;
    const bgBlur = Math.max(0, parseNumber(params.bgBlur, 0)) * unitScale;
    const spotBorderWidth = Math.max(0, parseNumber(params.spotBorderWidth, 2)) * unitScale;
    const spotBorderColor = parseString(params.spotBorderColor, '#ffffff');
    const labelText = parseString(params.labelText, 'Focus Area');
    const labelPlacement = parseString(params.labelPlacement, 'bottom');

    const enterP = evalState.clampedPresence;
    const wPx = ((focusW / 100) * width) * (0.86 + enterP * 0.14);
    const hPx = ((focusH / 100) * height) * (0.86 + enterP * 0.14);
    const cx = (pos.x / 100) * width;
    const cy = (pos.y / 100) * height;
    const borderR = shape === 'circle' || shape === 'ellipse' ? '9999px' : `${spotRadius}px`;
    const actualW = shape === 'circle' ? Math.min(wPx, hPx) : wPx;
    const actualH = shape === 'circle' ? Math.min(wPx, hPx) : hPx;
    const actualLeft = cx - actualW / 2;
    const actualTop = cy - actualH / 2;

    const rectMaskUri =
      bgBlur > 0 && shape === 'rect'
        ? (() => {
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><mask id="m"><rect width="100%" height="100%" fill="white"/><rect x="${actualLeft.toFixed(1)}" y="${actualTop.toFixed(1)}" width="${actualW.toFixed(1)}" height="${actualH.toFixed(1)}" rx="${spotRadius.toFixed(1)}" ry="${spotRadius.toFixed(1)}" fill="black"/></mask></defs><rect width="100%" height="100%" fill="white" mask="url(#m)"/></svg>`;
            return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
          })()
        : undefined;

    const blurMaskImage =
      shape === 'rect'
        ? rectMaskUri
        : `radial-gradient(ellipse ${actualW * 0.5}px ${actualH * 0.5}px at ${cx}px ${cy}px, transparent 96%, #000 100%)`;

    const blurBackdropStyle: React.CSSProperties | undefined =
      bgBlur > 0
        ? {
            position: 'absolute',
            inset: 0,
            backdropFilter: `blur(${bgBlur * enterP}px)`,
            WebkitBackdropFilter: `blur(${bgBlur * enterP}px)`,
            maskImage: blurMaskImage,
            WebkitMaskImage: blurMaskImage,
          }
        : undefined;

    return (
      <div style={wrapperStyle}>
        {blurBackdropStyle && <div style={blurBackdropStyle} />}

        {/* Cutout spotlight dim layer using gigantic box-shadow spread */}
        <div
          style={{
            position: 'absolute',
            left: `${actualLeft}px`,
            top: `${actualTop}px`,
            width: `${actualW}px`,
            height: `${actualH}px`,
            borderRadius: borderR,
            boxShadow: `0 0 ${feather * 2.2}px ${Math.max(width, height) * 1.5}px ${hexToRgba(overlayColor, overlayOpacity * enterP)}`,
            border: spotBorderWidth > 0 ? `${spotBorderWidth}px solid ${hexToRgba(spotBorderColor, enterP)}` : 'none',
          }}
        />

        {labelText && labelPlacement !== 'hidden' && (
          <div
            style={{
              ...textStyle,
              position: 'absolute',
              left: `${cx}px`,
              top: labelPlacement === 'top' ? `${actualTop - 12 * unitScale}px` : `${actualTop + actualH + 12 * unitScale}px`,
              transform: labelPlacement === 'top' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
              padding: `${5 * unitScale}px ${12 * unitScale}px`,
              borderRadius: `${cornerRadius}px`,
              background: hexToRgba(bgColor, bgOpacity),
              border: `1px solid ${hexToRgba(spotBorderColor, 0.35)}`,
              whiteSpace: 'nowrap',
              opacity: enterP,
            }}
          >
            {labelText}
          </div>
        )}
      </div>
    );
  }

  // ── PRESET 06 — Numbered Feature Marker ───────────────────────────────────
  if (presetId === 'callout-numbered-marker') {
    const badgeText = parseString(params.badgeText, '1');
    const title = parseString(params.title, 'Primary Control');
    const description = parseString(params.description, '');
    const anchorPos = evaluateTargetPosition(
      params,
      localFrame,
      clamp(parseNumber(params.anchorX, 30), 4, 96),
      clamp(parseNumber(params.anchorY, 50), 4, 96),
    );
    const labelX = clamp(parseNumber(params.labelX, 54), 4, 96);
    const labelY = clamp(parseNumber(params.labelY, 50), 4, 96);
    const badgeShape = parseString(params.badgeShape, 'circle');
    const badgeSize = Math.max(24, parseNumber(params.badgeSize, 48)) * unitScale;
    const badgeFill = parseString(params.badgeFill, '#4f46e5');
    const badgeBorderColor = parseString(params.badgeBorderColor, '#ffffff');
    const badgeBorderWidth = Math.max(0, parseNumber(params.badgeBorderWidth, 2.5)) * unitScale;
    const badgeTextColor = parseString(params.badgeTextColor, '#ffffff');
    const showConnector = parseBoolean(params.showConnector, true);
    const connectorColor = parseString(params.connectorColor, '#ffffff');
    const staggerDelay = Math.max(0, parseNumber(params.staggerDelay, 0.22));
    const bounceAmt = clamp01(parseNumber(params.bounceAmount, 0.45));

    const ax = (anchorPos.x / 100) * width;
    const ay = (anchorPos.y / 100) * height;
    const lx = (labelX / 100) * width;
    const ly = (labelY / 100) * height;

    const badgeP = applyPresetEasing(clamp01(currentSec / 0.42), 'overshoot', {overshoot: bounceAmt});
    const lineP = applyPresetEasing(clamp01((currentSec - staggerDelay * 0.8) / 0.38), 'easeOutCubic');
    const textP = applyPresetEasing(clamp01((currentSec - staggerDelay * 1.4) / 0.42), 'easeOutCubic');

    const badgeRadius =
      badgeShape === 'circle'
        ? '9999px'
        : badgeShape === 'rounded'
          ? `${badgeSize * 0.28}px`
          : badgeShape === 'square'
            ? `${2 * unitScale}px`
            : `${4 * unitScale}px`;
    const labelOnLeft = lx < ax;

    return (
      <div style={wrapperStyle}>
        {showConnector && (
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{position: 'absolute', inset: 0}}>
            <line
              x1={ax}
              y1={ay}
              x2={ax + (lx - ax) * lineP}
              y2={ay + (ly - ay) * lineP}
              stroke={connectorColor}
              strokeWidth={Math.max(1.5, 2.2 * unitScale)}
              strokeLinecap="round"
            />
          </svg>
        )}

        {/* Numbered Badge */}
        <div
          style={{
            position: 'absolute',
            left: `${ax - badgeSize / 2}px`,
            top: `${ay - badgeSize / 2}px`,
            width: `${badgeSize}px`,
            height: `${badgeSize}px`,
            borderRadius: badgeRadius,
            background: badgeFill,
            border: badgeBorderWidth > 0 ? `${badgeBorderWidth}px solid ${badgeBorderColor}` : 'none',
            boxShadow: `0 ${10 * unitScale}px ${26 * unitScale}px rgba(0,0,0,${0.48 * shadowStrength})`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: badgeTextColor,
            fontFamily: textStyle.fontFamily,
            fontWeight: 800,
            fontSize: `${badgeSize * 0.46}px`,
            transform: `scale(${Math.max(0, badgeP)})${badgeShape === 'diamond' ? ' rotate(45deg)' : ''}`,
          }}
        >
          <span style={badgeShape === 'diamond' ? {transform: 'rotate(-45deg)'} : undefined}>
            {badgeText}
          </span>
        </div>

        {/* Supporting Text Card */}
        {(title || description) && (
          <div
            style={{
              position: 'absolute',
              left: labelOnLeft ? undefined : `${lx + 8 * unitScale}px`,
              right: labelOnLeft ? `${width - lx + 8 * unitScale}px` : undefined,
              top: `${ly}px`,
              transform: `translateY(-50%) translateX(${(1 - textP) * (labelOnLeft ? 12 : -12) * unitScale}px)`,
              opacity: textP,
              padding: `${9 * unitScale}px ${14 * unitScale}px`,
              borderRadius: `${cornerRadius}px`,
              background: hexToRgba(bgColor, bgOpacity),
              border: `1px solid ${hexToRgba(borderColor, 0.28)}`,
              backdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
              maxWidth: `${width * 0.34}px`,
              textAlign: labelOnLeft ? 'right' : 'left',
            }}
          >
            {title && <div style={{...textStyle}}>{title}</div>}
            {description && (
              <div
                style={{
                  ...textStyle,
                  fontSize: `${Math.max(9, Number(textStyle.fontSize ?? 20) * 0.6)}px`,
                  fontWeight: '400',
                  opacity: 0.82,
                  marginTop: `${3 * unitScale}px`,
                }}
              >
                {description}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ── PRESET 07 — Floating Tooltip ──────────────────────────────────────────
  if (presetId === 'callout-floating-tooltip') {
    const heading = parseString(params.heading, 'Smart Tip');
    const description = parseString(params.description, '');
    const iconText = parseString(params.iconText, '✦');
    const iconSize = Math.max(12, parseNumber(params.iconSize, 22)) * unitScale;
    const anchorPos = evaluateTargetPosition(
      params,
      localFrame,
      clamp(parseNumber(params.anchorX, 50), 4, 96),
      clamp(parseNumber(params.anchorY, 64), 4, 96),
    );
    const offsetX = parseNumber(params.tooltipOffsetX, 0);
    const offsetY = parseNumber(params.tooltipOffsetY, -18);
    const pointerDir = parseString(params.pointerDirection, 'bottom');
    const cardW = Math.max(120, parseNumber(params.cardWidth, 280)) * unitScale;
    const pad = Math.max(8, parseNumber(params.cardPadding, 16)) * unitScale;

    const cardX = ((anchorPos.x + offsetX) / 100) * width;
    const cardY = ((anchorPos.y + offsetY) / 100) * height;
    const ax = (anchorPos.x / 100) * width;
    const ay = (anchorPos.y / 100) * height;

    const p = evalState.presence;
    const tx = (1 - clamp01(p)) * (pointerDir === 'left' ? 14 : pointerDir === 'right' ? -14 : 0) * unitScale;
    const ty = (1 - clamp01(p)) * (pointerDir === 'top' ? -14 : pointerDir === 'bottom' ? 14 : 10) * unitScale;
    const sc = 0.92 + clamp01(p) * 0.08;
    const pointerSize = Math.max(8, 12 * unitScale);

    const pointerStyle: React.CSSProperties = {
      position: 'absolute',
      width: `${pointerSize}px`,
      height: `${pointerSize}px`,
      background: hexToRgba(bgColor, bgOpacity),
      transform: 'rotate(45deg)',
      ...(pointerDir === 'bottom'
        ? {bottom: `-${pointerSize / 2}px`, left: '50%', marginLeft: `-${pointerSize / 2}px`, borderRight: `1px solid ${hexToRgba(borderColor, 0.25)}`, borderBottom: `1px solid ${hexToRgba(borderColor, 0.25)}`}
        : pointerDir === 'top'
          ? {top: `-${pointerSize / 2}px`, left: '50%', marginLeft: `-${pointerSize / 2}px`, borderLeft: `1px solid ${hexToRgba(borderColor, 0.25)}`, borderTop: `1px solid ${hexToRgba(borderColor, 0.25)}`}
          : pointerDir === 'left'
            ? {left: `-${pointerSize / 2}px`, top: '50%', marginTop: `-${pointerSize / 2}px`, borderLeft: `1px solid ${hexToRgba(borderColor, 0.25)}`, borderBottom: `1px solid ${hexToRgba(borderColor, 0.25)}`}
            : {right: `-${pointerSize / 2}px`, top: '50%', marginTop: `-${pointerSize / 2}px`, borderRight: `1px solid ${hexToRgba(borderColor, 0.25)}`, borderTop: `1px solid ${hexToRgba(borderColor, 0.25)}`}),
    };

    return (
      <div style={wrapperStyle}>
        {/* Subtle anchor marker */}
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{position: 'absolute', inset: 0}}>
          <circle cx={ax} cy={ay} r={Math.max(4, 6 * unitScale)} fill={accentColor} stroke="#ffffff" strokeWidth={Math.max(1, 1.5 * unitScale)} opacity={evalState.clampedPresence} />
        </svg>

        <div
          style={{
            position: 'absolute',
            left: `${cardX}px`,
            top: `${cardY}px`,
            width: `${cardW}px`,
            transform: `translate(-50%, -50%) translate(${tx}px, ${ty}px) scale(${sc})`,
            opacity: evalState.clampedPresence,
            padding: `${pad}px`,
            borderRadius: `${cornerRadius}px`,
            background: hexToRgba(bgColor, bgOpacity),
            border: borderWidth > 0 ? `${borderWidth}px solid ${hexToRgba(borderColor, 0.25)}` : 'none',
            boxShadow: shadowStrength > 0 ? `0 ${16 * unitScale}px ${42 * unitScale}px rgba(0,0,0,${0.55 * shadowStrength})` : 'none',
            backdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
            WebkitBackdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
            display: 'flex',
            alignItems: 'flex-start',
            gap: `${10 * unitScale}px`,
          }}
        >
          {iconText && (
            <div
              style={{
                width: `${iconSize * 1.45}px`,
                height: `${iconSize * 1.45}px`,
                borderRadius: `${8 * unitScale}px`,
                background: hexToRgba(accentColor, 0.22),
                color: accentColor,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: `${iconSize}px`,
                flexShrink: 0,
              }}
            >
              {iconText}
            </div>
          )}
          <div style={{minWidth: 0, flex: 1}}>
            <div style={{...textStyle}}>{heading}</div>
            {description && (
              <div
                style={{
                  ...textStyle,
                  fontSize: `${Math.max(9, Number(textStyle.fontSize ?? 19) * 0.62)}px`,
                  fontWeight: '400',
                  opacity: 0.8,
                  marginTop: `${4 * unitScale}px`,
                }}
              >
                {description}
              </div>
            )}
          </div>
          {pointerDir !== 'none' && <div style={pointerStyle} />}
        </div>
      </div>
    );
  }

  // ── PRESET 08 — Focus Brackets ────────────────────────────────────────────
  const labelText = parseString(params.labelText, 'TARGET LOCK');
  const labelPlacement = parseString(params.labelPlacement, 'top');
  const rectPos = evaluateTargetPosition(
    params,
    localFrame,
    clamp(parseNumber(params.rectX, 50), 5, 95),
    clamp(parseNumber(params.rectY, 52), 5, 95),
  );
  const rectW = clamp(parseNumber(params.rectWidth, 36), 6, 92);
  const rectH = clamp(parseNumber(params.rectHeight, 38), 6, 92);
  const bracketLen = Math.max(12, parseNumber(params.bracketLength, 32)) * unitScale;
  const bracketThick = Math.max(1.5, parseNumber(params.bracketThickness, 3.5)) * unitScale;
  const bracketRadius = Math.max(0, parseNumber(params.bracketRadius, 6)) * unitScale;
  const bracketColor = parseString(params.bracketColor, '#ffffff');
  const startOffset = Math.max(0, parseNumber(params.startOffset, 44)) * unitScale;
  const showScanLine = parseBoolean(params.showScanLine, false);
  const animSpeed = clamp(parseNumber(params.animSpeed, 1.0), 0.3, 3.0);

  const lockDur = Math.max(0.2, 0.55 / animSpeed);
  const lockP = applyPresetEasing(clamp01(currentSec / lockDur), easing, {bezier, overshoot});
  const offset = (1 - lockP) * startOffset;

  const boxW = (rectW / 100) * width;
  const boxH = (rectH / 100) * height;
  const left = (rectPos.x / 100) * width - boxW / 2;
  const top = (rectPos.y / 100) * height - boxH / 2;
  const scanPct = ((currentSec * animSpeed) / Math.max(0.8, totalSec * 0.65)) % 1;

  const cornerBase: React.CSSProperties = {
    position: 'absolute',
    width: `${bracketLen}px`,
    height: `${bracketLen}px`,
    borderColor: bracketColor,
    borderStyle: 'solid',
    filter: shadowStrength > 0 ? `drop-shadow(0 2px ${8 * unitScale}px rgba(0,0,0,${0.48 * shadowStrength}))` : undefined,
  };

  return (
    <div style={wrapperStyle}>
      <div
        style={{
          position: 'absolute',
          left: `${left}px`,
          top: `${top}px`,
          width: `${boxW}px`,
          height: `${boxH}px`,
          opacity: clamp01(lockP * 1.4),
        }}
      >
        {/* Top-Left */}
        <div
          style={{
            ...cornerBase,
            left: `${-offset}px`,
            top: `${-offset}px`,
            borderWidth: `${bracketThick}px 0 0 ${bracketThick}px`,
            borderTopLeftRadius: `${bracketRadius}px`,
          }}
        />
        {/* Top-Right */}
        <div
          style={{
            ...cornerBase,
            right: `${-offset}px`,
            top: `${-offset}px`,
            borderWidth: `${bracketThick}px ${bracketThick}px 0 0`,
            borderTopRightRadius: `${bracketRadius}px`,
          }}
        />
        {/* Bottom-Left */}
        <div
          style={{
            ...cornerBase,
            left: `${-offset}px`,
            bottom: `${-offset}px`,
            borderWidth: `0 0 ${bracketThick}px ${bracketThick}px`,
            borderBottomLeftRadius: `${bracketRadius}px`,
          }}
        />
        {/* Bottom-Right */}
        <div
          style={{
            ...cornerBase,
            right: `${-offset}px`,
            bottom: `${-offset}px`,
            borderWidth: `0 ${bracketThick}px ${bracketThick}px 0`,
            borderBottomRightRadius: `${bracketRadius}px`,
          }}
        />

        {showScanLine && lockP > 0.7 && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: `${scanPct * 100}%`,
              height: `${Math.max(1.5, 2 * unitScale)}px`,
              background: `linear-gradient(90deg, transparent, ${accentColor}, transparent)`,
              opacity: 0.78,
            }}
          />
        )}

        {labelText && labelPlacement !== 'hidden' && (
          <div
            style={{
              ...textStyle,
              position: 'absolute',
              left: '50%',
              top: labelPlacement === 'top' ? `${-10 * unitScale}px` : undefined,
              bottom: labelPlacement === 'bottom' ? `${-10 * unitScale}px` : undefined,
              transform: labelPlacement === 'top' ? 'translate(-50%, -100%)' : 'translate(-50%, 100%)',
              padding: `${3 * unitScale}px ${10 * unitScale}px`,
              borderRadius: `${cornerRadius}px`,
              background: hexToRgba(bgColor, bgOpacity),
              border: `1px solid ${hexToRgba(bracketColor, 0.35)}`,
              whiteSpace: 'nowrap',
              opacity: clamp01((lockP - 0.35) / 0.65),
            }}
          >
            {labelText}
          </div>
        )}
      </div>
    </div>
  );
};
