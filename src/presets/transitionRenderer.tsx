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
import {parseColorList, seededShuffleIndices} from './kineticTiming';
import {
  buildPaperTearClipPath,
  computeTransitionPreviewProgress,
  interpolateShapePolygon,
} from './transitionUtils';
import type {PresetEasing, PresetParams} from './types';

export interface TransitionRendererProps {
  presetId: string;
  params: PresetParams;
  localFrame: number;
  totalFrames: number;
  width: number;
  height: number;
  unitScale: number;
  mode: 'stage' | 'preview';
  accentColor: string;
  opacity: number;
  renderOutgoing?: () => React.ReactNode;
  renderIncoming?: () => React.ReactNode;
}

export const TransitionRenderer: React.FC<TransitionRendererProps> = ({
  presetId,
  params,
  localFrame,
  totalFrames,
  width,
  height,
  unitScale,
  mode,
  accentColor,
  opacity,
  renderOutgoing,
  renderIncoming,
}) => {
  const reactId = React.useId().replace(/:/g, '');
  const reverse = parseBoolean(params.reverseTransition, false);
  const easing = parseString(params.easing, 'easeInOutCubic') as PresetEasing;
  const bezier = parseBezier(params.bezierCurve, [0.22, 1, 0.36, 1]);
  const overshoot = clamp(parseNumber(params.overshoot, 0), 0, 1);

  const rawT =
    mode === 'preview'
      ? computeTransitionPreviewProgress(localFrame, totalFrames)
      : clamp01(localFrame / Math.max(1, totalFrames - 1));

  const pLinear = reverse ? 1 - rawT : rawT;
  const p = applyPresetEasing(pLinear, easing, {bezier, overshoot});
  const pClamped = clamp01(p);

  const outgoingNode =
    mode === 'stage' && renderOutgoing ? (
      renderOutgoing()
    ) : (
      <SampleSceneArtwork variant="clipA" />
    );

  const incomingNode =
    mode === 'stage' && renderIncoming ? (
      renderIncoming()
    ) : (
      <SampleSceneArtwork variant="clipB" />
    );

  const fillContainer: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    overflow: 'hidden',
    pointerEvents: 'none',
    opacity,
  };

  // ── PRESET 01 — Layered Panel Wipe ────────────────────────────────────────
  if (presetId === 'trans-layered-panels') {
    const count = Math.max(1, Math.min(5, Math.round(parseNumber(params.panelCount, 3))));
    const colors = parseColorList(
      parseString(params.panelColors, '#1e1b4b, #6366f1, #38bdf8'),
      ['#1e1b4b', '#6366f1', '#38bdf8'],
    );
    const direction = parseString(params.direction, 'left');
    const angle = parseNumber(params.panelAngle, 12);
    const panelWidthPct = clamp(parseNumber(params.panelWidthPct, 120), 40, 180);
    const stagger = clamp(parseNumber(params.panelStagger, 0.1), 0.02, 0.25);
    const panelGapPx = Math.max(0, parseNumber(params.panelGap, 0)) * unitScale;
    const radius = Math.max(0, parseNumber(params.panelRadius, 0)) * unitScale;

    const isVert = direction === 'up' || direction === 'down';
    const sign = direction === 'left' || direction === 'up' ? -1 : 1;

    // Outgoing switches to incoming cleanly at midpoint while covered by lead panel
    const showIncoming = pLinear >= 0.5;

    return (
      <div style={fillContainer}>
        <div style={{position: 'absolute', inset: 0}}>
          {showIncoming ? incomingNode : outgoingNode}
        </div>

        {/* Staggered geometric panels covering cut and revealing incoming */}
        {Array.from({length: count}, (_, i) => {
          const offset = i * stagger;
          const span = Math.max(0.2, 1 - (count - 1) * stagger);
          const localU = clamp01((pLinear - offset) / span);
          const eased = applyPresetEasing(localU, easing, {bezier, overshoot: 0});
          // Moves from -130% across 0% to +130%
          const travel = (eased * 260 - 130) * sign;
          const gapShiftPx = i * panelGapPx * sign;
          const transform = isVert
            ? `translateY(calc(${travel}% + ${gapShiftPx}px)) rotate(${angle * 0.25}deg)`
            : `translateX(calc(${travel}% + ${gapShiftPx}px)) skewX(${-angle}deg)`;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                top: isVert ? `${panelGapPx * 0.5}px` : '-20%',
                bottom: isVert ? `${panelGapPx * 0.5}px` : '-20%',
                left: isVert ? '-20%' : `${panelGapPx * 0.5}px`,
                right: isVert ? '-20%' : `${panelGapPx * 0.5}px`,
                width: isVert ? '140%' : `${panelWidthPct}%`,
                height: isVert ? `${panelWidthPct}%` : '140%',
                background: colors[i % colors.length],
                borderRadius: `${radius}px`,
                transform,
                boxShadow: '0 0 28px rgba(0,0,0,0.32)',
              }}
            />
          );
        })}
      </div>
    );
  }

  // ── PRESET 02 — Push Slide ────────────────────────────────────────────────
  if (presetId === 'trans-push-slide') {
    const slideMode = parseString(params.slideMode, 'push');
    const direction = parseString(params.direction, 'left');
    const parallax = clamp(parseNumber(params.parallax, 0.35), 0, 0.85);
    const blurMax = Math.max(0, parseNumber(params.motionBlur, 6)) * unitScale;
    const edgeShadow = clamp01(parseNumber(params.edgeShadow, 0.55));

    const isVert = direction === 'up' || direction === 'down';
    const sign = direction === 'left' || direction === 'up' ? -1 : 1;

    const outShift = slideMode === 'cover' ? p * sign * parallax * 100 : p * sign * 100;
    const inShift = (p - 1) * sign * 100;
    const blurPeak = Math.sin(pLinear * Math.PI) * blurMax;

    const axisTransform = (pct: number) =>
      isVert ? `translateY(${pct}%)` : `translateX(${pct}%)`;

    return (
      <div style={{...fillContainer, background: '#000'}}>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: axisTransform(outShift),
            filter: blurPeak > 0.3 ? `blur(${blurPeak * 0.7}px)` : undefined,
          }}
        >
          {outgoingNode}
        </div>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: axisTransform(inShift),
            filter: blurPeak > 0.3 ? `blur(${blurPeak}px)` : undefined,
            boxShadow:
              edgeShadow > 0
                ? `${sign * -18 * unitScale}px 0 ${48 * unitScale}px rgba(0,0,0,${edgeShadow * 0.75})`
                : undefined,
          }}
        >
          {incomingNode}
        </div>
      </div>
    );
  }

  // ── PRESET 03 — Geometric Shape Reveal ────────────────────────────────────
  if (presetId === 'trans-shape-reveal') {
    const maskShape = parseString(params.maskShape, 'diamond');
    const ox = clamp(parseNumber(params.originX, 50), 0, 100);
    const oy = clamp(parseNumber(params.originY, 50), 0, 100);
    const rot = parseNumber(params.shapeRotation, 0);
    const initScale = clamp(parseNumber(params.initialScale, 0), 0, 0.9);
    const finalScale = clamp(parseNumber(params.finalScale, 1.5), 1.0, 2.4);
    const showBorder = parseBoolean(params.showBorder, true);
    const borderW = Math.max(1, parseNumber(params.borderStrokeWidth, 4)) * unitScale;
    const borderC = parseString(params.borderStrokeColor, '#e0e7ff');
    const invertReveal = parseBoolean(params.invertReveal, false);
    const feather = Math.max(0, parseNumber(params.edgeFeather, 0)) * unitScale;

    // Aspect-ratio-safe farthest corner radius in px so the mask ALWAYS covers 100% of frame at completion
    const oxPx = (ox / 100) * width;
    const oyPx = (oy / 100) * height;
    const maxDist = Math.hypot(Math.max(oxPx, width - oxPx), Math.max(oyPx, height - oyPx));
    const tScale = initScale + (finalScale - initScale) * pClamped;
    const radiusPx = maxDist * tScale * 1.08;

    const effectiveP = invertReveal ? 1 - pClamped : pClamped;

    const buildMaskClip = (): string => {
      if (maskShape === 'circle') {
        return `circle(${radiusPx.toFixed(1)}px at ${ox}% ${oy}%)`;
      }
      if (maskShape === 'ellipse') {
        return `ellipse(${(radiusPx * 1.25).toFixed(1)}px ${(radiusPx * 0.85).toFixed(1)}px at ${ox}% ${oy}%)`;
      }
      if (maskShape === 'diamond') {
        const dPct = tScale * 155;
        return `polygon(${ox}% ${(oy - dPct).toFixed(1)}%, ${(ox + dPct).toFixed(1)}% ${oy}%, ${ox}% ${(oy + dPct).toFixed(1)}%, ${(ox - dPct).toFixed(1)}% ${oy}%)`;
      }
      const insetPct = Math.max(0, (1 - Math.min(1, tScale)) * 50);
      if (maskShape === 'roundedRect') {
        const rr = (1 - effectiveP) * Math.min(width, height) * 0.25;
        return `inset(${insetPct.toFixed(2)}% round ${rr.toFixed(1)}px)`;
      }
      return `inset(${insetPct.toFixed(2)}%)`;
    };

    const topClip = pLinear <= 0.002 ? 'inset(100%)' : pLinear >= 0.998 ? 'inset(0%)' : buildMaskClip();

    return (
      <div style={fillContainer}>
        <div style={{position: 'absolute', inset: 0}}>
          {invertReveal ? incomingNode : outgoingNode}
        </div>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            clipPath: topClip,
            filter: feather > 0 && pLinear > 0.02 && pLinear < 0.98 ? `drop-shadow(0 0 ${feather}px rgba(255,255,255,0.25))` : undefined,
          }}
        >
          {invertReveal ? outgoingNode : incomingNode}
        </div>

        {showBorder && pLinear > 0.03 && pLinear < 0.97 && (
          <div
            style={{
              position: 'absolute',
              left: `${ox}%`,
              top: `${oy}%`,
              width: `${radiusPx * 2}px`,
              height: maskShape === 'ellipse' ? `${radiusPx * 1.7}px` : `${radiusPx * 2}px`,
              borderRadius:
                maskShape === 'circle' || maskShape === 'ellipse'
                  ? '9999px'
                  : maskShape === 'roundedRect'
                    ? `${Math.max(8, (1 - pClamped) * 80) * unitScale}px`
                    : '0px',
              border: `${borderW}px solid ${borderC}`,
              transform: `translate(-50%, -50%) rotate(${maskShape === 'diamond' ? 45 + rot : rot}deg)`,
              opacity: Math.sin(pLinear * Math.PI),
              boxShadow: `0 0 ${18 * unitScale}px ${accentColor}`,
            }}
          />
        )}
      </div>
    );
  }

  // ── PRESET 04 — Zoom Blur ─────────────────────────────────────────────────
  if (presetId === 'trans-zoom-blur') {
    const zoomDir = parseString(params.zoomDirection, 'in');
    const zoomInt = clamp(parseNumber(params.zoomIntensity, 1.48), 1.08, 2.5);
    const inZoom = clamp(parseNumber(params.incomingZoom, 0.78), 0.5, 1.8);
    const focalX = clamp(parseNumber(params.focalX, 50), 0, 100);
    const focalY = clamp(parseNumber(params.focalY, 50), 0, 100);
    const blurMax = Math.max(0, parseNumber(params.blurIntensity, 16)) * unitScale;
    const midpoint = clamp(parseNumber(params.crossfadeMidpoint, 0.5), 0.2, 0.8);

    const outScale =
      zoomDir === 'in'
        ? 1 + p * (zoomInt - 1)
        : 1 - p * Math.min(0.45, zoomInt - 1) * 0.45;
    const inScale = inZoom + (1 - inZoom) * p;
    const blurPeak = Math.sin(pLinear * Math.PI) * blurMax;
    const blend = clamp01((pLinear - (midpoint - 0.18)) / 0.36);

    return (
      <div style={{...fillContainer, background: '#000'}}>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: `scale(${outScale})`,
            transformOrigin: `${focalX}% ${focalY}%`,
            filter: blurPeak > 0.3 ? `blur(${blurPeak}px)` : undefined,
            opacity: 1 - blend,
          }}
        >
          {outgoingNode}
        </div>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: `scale(${inScale})`,
            transformOrigin: `${focalX}% ${focalY}%`,
            filter: blurPeak > 0.3 ? `blur(${blurPeak}px)` : undefined,
            opacity: blend,
          }}
        >
          {incomingNode}
        </div>
      </div>
    );
  }

  // ── PRESET 05 — Whip Pan ──────────────────────────────────────────────────
  if (presetId === 'trans-whip-pan') {
    const direction = parseString(params.direction, 'left');
    const blurMax = Math.max(0, parseNumber(params.motionBlur, 18)) * unitScale;
    const roll = parseNumber(params.cameraRoll, 2.5);
    const midpoint = clamp(parseNumber(params.panMidpoint, 0.5), 0.3, 0.7);
    const isVert = direction === 'up' || direction === 'down';
    const sign = direction === 'left' || direction === 'up' ? -1 : 1;

    const warpedLinear =
      pLinear <= midpoint
        ? (pLinear / Math.max(0.01, midpoint)) * 0.5
        : 0.5 + ((pLinear - midpoint) / Math.max(0.01, 1 - midpoint)) * 0.5;
    const whipP = applyPresetEasing(clamp01(warpedLinear), easing, {bezier, overshoot});
    const peak = Math.sin(clamp01(warpedLinear) * Math.PI);
    const blurVal = peak * blurMax;
    // Slight overscale hides exposed corners during camera roll
    const safetyScale = 1 + Math.abs(roll) * 0.015 + peak * 0.06;

    const outMove = whipP * sign * 100;
    const inMove = (whipP - 1) * sign * 100;
    const axis = (pct: number) =>
      isVert ? `translateY(${pct}%)` : `translateX(${pct}%)`;

    return (
      <div style={{...fillContainer, background: '#000'}}>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: `scale(${safetyScale}) rotate(${peak * roll * sign}deg)`,
            filter: blurVal > 0.4 ? `blur(${blurVal}px)` : undefined,
          }}
        >
          <div style={{position: 'absolute', inset: 0, transform: axis(outMove)}}>
            {outgoingNode}
          </div>
          <div style={{position: 'absolute', inset: 0, transform: axis(inMove)}}>
            {incomingNode}
          </div>
        </div>
      </div>
    );
  }

  // ── PRESET 06 — Paper Tear ────────────────────────────────────────────────
  if (presetId === 'trans-paper-tear') {
    const direction = parseString(params.direction, 'left');
    const roughness = clamp01(parseNumber(params.edgeRoughness, 0.65));
    const amp = clamp(parseNumber(params.tearAmplitude, 5.5), 1, 16);
    const thickness = clamp(parseNumber(params.edgeThickness, 3.2), 0, 14);
    const paperColor = parseString(params.paperColor, '#f5f0e6');
    const showTexture = parseBoolean(params.showPaperTexture, true);
    const shadowStr = clamp01(parseNumber(params.shadowStrength, 0.65));
    const seed = parseNumber(params.randomSeed, 17);

    const backingClip =
      pLinear <= 0.001
        ? 'inset(100%)'
        : pLinear >= 0.999
          ? 'inset(0%)'
          : buildPaperTearClipPath({
              progress: pClamped,
              direction,
              roughness,
              amplitude: amp,
              seed,
              edgeOffsetPct: thickness,
            });
    const frontClip =
      pLinear <= 0.001
        ? 'inset(100%)'
        : pLinear >= 0.999
          ? 'inset(0%)'
          : buildPaperTearClipPath({
              progress: pClamped,
              direction,
              roughness,
              amplitude: amp,
              seed,
              edgeOffsetPct: 0,
            });

    return (
      <div style={fillContainer}>
        <div style={{position: 'absolute', inset: 0}}>{outgoingNode}</div>

        {/* Paper torn lip & deterministic fiber texture */}
        {thickness > 0 && pLinear > 0.005 && pLinear < 0.995 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              clipPath: backingClip,
              backgroundColor: paperColor,
              backgroundImage: showTexture
                ? 'repeating-linear-gradient(45deg, rgba(0,0,0,0.04) 0 2px, transparent 2px 5px), repeating-linear-gradient(-45deg, rgba(255,255,255,0.25) 0 1px, transparent 1px 4px)'
                : undefined,
              filter:
                shadowStr > 0
                  ? `drop-shadow(0 0 ${14 * unitScale}px rgba(0,0,0,${0.7 * shadowStr}))`
                  : undefined,
            }}
          />
        )}

        {/* Incoming clip masked cleanly inside the torn edge */}
        <div style={{position: 'absolute', inset: 0, clipPath: frontClip}}>
          {incomingNode}
        </div>
      </div>
    );
  }

  // ── PRESET 07 — Mosaic Tile Reveal ────────────────────────────────────────
  if (presetId === 'trans-mosaic-tiles') {
    const rows = Math.max(2, Math.min(8, Math.round(parseNumber(params.gridRows, 4))));
    const cols = Math.max(2, Math.min(10, Math.round(parseNumber(params.gridCols, 6))));
    const tileOrder = parseString(params.tileOrder, 'diagonal');
    const tileAnim = parseString(params.tileAnim, 'flip');
    const gap = Math.max(0, parseNumber(params.tileGap, 0)) * unitScale;
    const radius = Math.max(0, parseNumber(params.tileRadius, 0)) * unitScale;
    const seed = parseNumber(params.randomSeed, 29);

    const totalTiles = rows * cols;
    const randomRank = seededShuffleIndices(totalTiles, seed);
    const maxDiag = rows + cols - 2;
    const centerR = (rows - 1) / 2;
    const centerC = (cols - 1) / 2;
    const maxDist = Math.hypot(centerR, centerC) || 1;

    const tiles: React.ReactNode[] = [];
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const idx = r * cols + c;
        let orderNorm = 0;
        if (tileOrder === 'sequential') {
          orderNorm = idx / Math.max(1, totalTiles - 1);
        } else if (tileOrder === 'radial') {
          orderNorm = Math.hypot(r - centerR, c - centerC) / maxDist;
        } else if (tileOrder === 'random') {
          orderNorm = randomRank[idx] / Math.max(1, totalTiles - 1);
        } else {
          orderNorm = (r + c) / Math.max(1, maxDiag);
        }

        const startAt = orderNorm * 0.62;
        const tileU = clamp01((pLinear - startAt) / 0.38);
        const tileP = applyPresetEasing(tileU, easing, {bezier, overshoot: 0});

        const tileW = 100 / cols;
        const tileH = 100 / rows;
        const xPct = c * tileW;
        const yPct = r * tileH;

        const transformStyle =
          tileAnim === 'flip'
            ? `perspective(420px) rotateY(${(1 - tileP) * -90}deg)`
            : tileAnim === 'scale'
              ? `scale(${tileP})`
              : undefined;

        tiles.push(
          <div
            key={idx}
            style={{
              position: 'absolute',
              left: `calc(${xPct}% + ${gap / 2}px)`,
              top: `calc(${yPct}% + ${gap / 2}px)`,
              width: `calc(${tileW}% - ${gap}px)`,
              height: `calc(${tileH}% - ${gap}px)`,
              overflow: 'hidden',
              borderRadius: `${radius}px`,
              opacity: tileAnim === 'fade' ? tileP : tileU > 0.01 ? 1 : 0,
              transform: transformStyle,
              transformOrigin: 'center center',
            }}
          >
            <div
              style={{
                position: 'absolute',
                width: `${cols * 100}%`,
                height: `${rows * 100}%`,
                left: `${-c * 100}%`,
                top: `${-r * 100}%`,
              }}
            >
              {incomingNode}
            </div>
          </div>,
        );
      }
    }

    return (
      <div style={fillContainer}>
        <div style={{position: 'absolute', inset: 0}}>{outgoingNode}</div>
        <div style={{position: 'absolute', inset: 0}}>{tiles}</div>
      </div>
    );
  }

  // ── PRESET 08 — Shape Morph ───────────────────────────────────────────────
  const startShape = parseString(params.startShape, 'circle');
  const endShape = parseString(params.endShape, 'diamond');
  const shapeColor = parseString(params.shapeColor, '#4f46e5');
  const useGradient = parseBoolean(params.useGradient, true);
  const multiLayer = parseBoolean(params.multiLayer, true);
  const morphSpin = parseNumber(params.morphRotation, 65);
  const holdRatio = clamp(parseNumber(params.holdRatio, 0.14), 0.04, 0.4);

  const halfHold = holdRatio / 2;
  const enterEnd = 0.5 - halfHold;
  const exitStart = 0.5 + halfHold;

  let shapeScale = 0;
  if (pLinear <= enterEnd) {
    shapeScale = applyPresetEasing(clamp01(pLinear / enterEnd), easing, {bezier, overshoot: 0}) * 2.5;
  } else if (pLinear >= exitStart) {
    shapeScale =
      (1 - applyPresetEasing(clamp01((pLinear - exitStart) / (1 - exitStart)), easing, {bezier, overshoot: 0})) *
      2.5;
  } else {
    shapeScale = 2.5;
  }

  const morphPts = interpolateShapePolygon(startShape, endShape, pLinear);
  const showIncoming = pLinear >= 0.5;
  const maxDim = Math.hypot(width, height) * 1.15;
  const gradId = `morph-grad-${reactId}`;

  return (
    <div style={fillContainer}>
      <div style={{position: 'absolute', inset: 0}}>
        {showIncoming ? incomingNode : outgoingNode}
      </div>

      {shapeScale > 0.01 && (
        <svg
          width={maxDim}
          height={maxDim}
          viewBox="0 0 100 100"
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: `translate(-50%, -50%) scale(${shapeScale}) rotate(${pLinear * morphSpin}deg)`,
            pointerEvents: 'none',
          }}
        >
          {useGradient && (
            <defs>
              <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={shapeColor} />
                <stop offset="100%" stopColor={accentColor} />
              </linearGradient>
            </defs>
          )}
          {multiLayer && (
            <polygon
              points={morphPts}
              fill={accentColor}
              opacity={0.42}
              transform="scale(1.12) translate(-5.4, -5.4)"
            />
          )}
          <polygon
            points={morphPts}
            fill={useGradient ? `url(#${gradId})` : shapeColor}
          />
        </svg>
      )}
    </div>
  );
};
