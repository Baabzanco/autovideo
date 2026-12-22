import React from 'react';
import type {MediaAsset} from '../types/media';
import {
  BEFORE_AFTER_PRESET_IDS,
  BeforeAfterRenderer,
  type RenderVideoFn,
} from './BeforeAfterRenderer';
import {CALLOUT_PRESET_IDS} from './calloutDefinitions';
import {CalloutRenderer} from './calloutRenderer';
import {QUOTE_PRESET_IDS} from './quoteDefinitions';
import {QuoteRenderer} from './quoteRenderer';
import {KINETIC_PRESET_IDS} from './kineticDefinitions';
import {KineticRenderer} from './kineticRenderer';
import {TRANSITION_PRESET_IDS} from './transitionDefinitions';
import {TransitionRenderer} from './transitionRenderer';
import {CHAPTER_PRESET_IDS} from './chapterDefinitions';
import {ChapterRenderer} from './chapterRenderer';
import {YOUTUBE_PRESET_IDS} from './youtubeDefinitions';
import {YouTubeRenderer} from './youtubeRenderer';
import {DEFAULT_MOTION_BRAND, resolveBrandPresetParams, type MotionBrandConfig} from './brand';
import {clamp, clamp01, parseNumber, parseString} from './easing';
import {mergePresetDefaults} from './registry';
import type {MotionPresetDefinition, PresetParams} from './types';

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

function getAlignmentFlex(alignment: string): {justifyContent: string; alignItems: string} {
  switch (alignment) {
    case 'top':
      return {justifyContent: 'center', alignItems: 'flex-start'};
    case 'bottom':
      return {justifyContent: 'center', alignItems: 'flex-end'};
    case 'left':
      return {justifyContent: 'flex-start', alignItems: 'center'};
    case 'right':
      return {justifyContent: 'flex-end', alignItems: 'center'};
    case 'top-left':
      return {justifyContent: 'flex-start', alignItems: 'flex-start'};
    case 'top-right':
      return {justifyContent: 'flex-end', alignItems: 'flex-start'};
    case 'bottom-left':
      return {justifyContent: 'flex-start', alignItems: 'flex-end'};
    case 'bottom-right':
      return {justifyContent: 'flex-end', alignItems: 'flex-end'};
    case 'center':
    default:
      return {justifyContent: 'center', alignItems: 'center'};
  }
}

export interface PresetRendererProps {
  preset: MotionPresetDefinition;
  params?: Record<string, unknown>;
  localFrame: number;
  totalFrames: number;
  fps: number;
  width: number;
  height: number;
  mode?: 'stage' | 'preview';
  motionBrand?: MotionBrandConfig | null;
  assets?: ReadonlyArray<MediaAsset>;
  resolveAssetUrl?: (asset: MediaAsset) => string;
  renderVideo?: RenderVideoFn;
  renderUnderlay?: () => React.ReactNode;
  renderOutgoing?: () => React.ReactNode;
  renderIncoming?: () => React.ReactNode;
}

export const PresetRenderer: React.FC<PresetRendererProps> = ({
  preset,
  params: rawParams,
  localFrame,
  totalFrames,
  fps,
  width,
  height,
  mode = 'stage',
  motionBrand = DEFAULT_MOTION_BRAND,
  assets = [],
  resolveAssetUrl,
  renderVideo,
  renderUnderlay,
  renderOutgoing,
  renderIncoming,
}) => {
  const mergedParams = mergePresetDefaults(preset, rawParams);
  const params: PresetParams = resolveBrandPresetParams(preset, mergedParams, motionBrand);
  const effectiveId = preset.isUserPreset && preset.sourcePresetId ? preset.sourcePresetId : preset.id;

  const evalState = preset.evaluateAnimation({
    localFrame,
    totalFrames: Math.max(1, totalFrames),
    fps: Math.max(1, fps),
    params,
  });

  // Responsive unit scaling relative to the shorter canvas edge so 16:9, 9:16, 1:1 all look balanced
  const baseEdge = Math.max(120, Math.min(width, height));
  const unitScale = baseEdge / 720;

  const posX = parseNumber(params.posX, 0);
  const posY = parseNumber(params.posY, 0);
  const widthPct = clamp(parseNumber(params.widthPct, 84), 15, 100);
  const heightPct = clamp(parseNumber(params.heightPct, 60), 8, 100);
  const userScale = clamp(parseNumber(params.scale, 1), 0.25, 3);
  const rotation = parseNumber(params.rotation, 0);
  const anchorPoint = parseString(params.anchorPoint, 'center');
  const alignment = parseString(params.alignment, 'center');
  const opacity = clamp01(parseNumber(params.opacity, 1));

  const accentColor = parseString(params.accentColor, '#4a4e8f');
  const gradient = parseString(params.gradient, 'linear-gradient(135deg, #4a4e8f 0%, #a490c2 100%)');
  const bgColor = parseString(params.bgColor, '#1b1228');
  const bgOpacity = clamp01(parseNumber(params.bgOpacity, 0.88));
  const borderColor = parseString(params.borderColor, '#a490c2');
  const borderWidth = Math.max(0, parseNumber(params.borderWidth, 1)) * unitScale;
  const cornerRadius = Math.max(0, parseNumber(params.cornerRadius, 14)) * unitScale;
  const shadowStrength = clamp01(parseNumber(params.shadowStrength, 0.5));
  const backdropBlur = Math.max(0, parseNumber(params.backdropBlur, 8)) * unitScale;
  const blendMode = parseString(params.blendMode, 'normal') as React.CSSProperties['mixBlendMode'];

  const fontFamily = parseString(params.fontFamily, 'Inter, system-ui, sans-serif');
  const fontWeight = parseString(params.fontWeight, '700');
  const fontSize = Math.max(10, parseNumber(params.fontSize, 38) * unitScale);
  const lineHeight = clamp(parseNumber(params.lineHeight, 1.15), 0.8, 2.2);
  const letterSpacing = parseNumber(params.letterSpacing, 0) * unitScale;
  const textAlign = parseString(params.textAlign, 'left') as React.CSSProperties['textAlign'];
  const textTransform = parseString(params.textTransform, 'none') as React.CSSProperties['textTransform'];
  const textColor = parseString(params.textColor, '#ffffff');
  const textStrokeColor = parseString(params.textStrokeColor, '#1b1228');
  const textStrokeWidth = Math.max(0, parseNumber(params.textStrokeWidth, 0)) * unitScale;

  const travelDistance = parseNumber(params.travelDistance, 48) * unitScale;
  const direction = parseString(params.direction, 'up');

  const textStyle: React.CSSProperties = {
    fontFamily,
    fontWeight,
    fontSize,
    lineHeight,
    letterSpacing,
    textAlign,
    textTransform,
    color: textColor,
    WebkitTextStroke: textStrokeWidth > 0 ? `${textStrokeWidth}px ${textStrokeColor}` : undefined,
  };

  const cardSurfaceStyle: React.CSSProperties = {
    background: hexToRgba(bgColor, bgOpacity),
    border: borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : 'none',
    borderRadius: cornerRadius,
    boxShadow:
      shadowStrength > 0
        ? `0 ${18 * unitScale}px ${48 * unitScale}px rgba(15, 10, 28, ${0.65 * shadowStrength})`
        : 'none',
    backdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
    WebkitBackdropFilter: backdropBlur > 0 ? `blur(${backdropBlur}px)` : undefined,
  };

  const tx = evalState.offsetX * travelDistance;
  const ty = evalState.offsetY * travelDistance;
  const scaleAnim = direction === 'scale' ? 0.72 + evalState.presence * 0.28 : 1;

  const wrapperAlign = getAlignmentFlex(alignment);
  const outerStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    justifyContent: wrapperAlign.justifyContent,
    alignItems: wrapperAlign.alignItems,
    padding: `${Math.round(baseEdge * 0.05)}px`,
    pointerEvents: 'none',
    overflow: 'hidden',
    mixBlendMode: blendMode,
  };

  const transformStyle: React.CSSProperties = {
    transform: `translate(${posX}%, ${posY}%) translate(${tx}px, ${ty}px) scale(${userScale * scaleAnim}) rotate(${rotation}deg)`,
    transformOrigin: anchorPoint,
    opacity: opacity * evalState.clampedPresence,
  };

  // ── CUSTOM TRANSITIONS (8 Modular Presets) ────────────────────────────────
  if (TRANSITION_PRESET_IDS.has(effectiveId)) {
    return (
      <TransitionRenderer
        presetId={effectiveId}
        params={params}
        localFrame={localFrame}
        totalFrames={totalFrames}
        width={width}
        height={height}
        unitScale={unitScale}
        mode={mode}
        accentColor={accentColor}
        opacity={opacity}
        renderOutgoing={renderOutgoing}
        renderIncoming={renderIncoming}
      />
    );
  }

  // ── BEFORE & AFTER PRESETS (6 Modular Presets) ────────────────────────────
  if (BEFORE_AFTER_PRESET_IDS.has(effectiveId)) {
    return (
      <BeforeAfterRenderer
        presetId={effectiveId}
        params={params}
        evalState={evalState}
        localFrame={localFrame}
        totalFrames={totalFrames}
        fps={fps}
        width={width}
        height={height}
        unitScale={unitScale}
        baseEdge={baseEdge}
        mode={mode}
        assets={assets}
        resolveAssetUrl={resolveAssetUrl}
        renderVideo={renderVideo}
        outerStyle={outerStyle}
        cardSurfaceStyle={cardSurfaceStyle}
        transformStyle={transformStyle}
        textStyle={textStyle}
        widthPct={widthPct}
        heightPct={heightPct}
        accentColor={accentColor}
        bgColor={bgColor}
        bgOpacity={bgOpacity}
        borderColor={borderColor}
        borderWidth={borderWidth}
        cornerRadius={cornerRadius}
        opacity={opacity}
      />
    );
  }

  // ── ANIMATED CALLOUTS (8 Modular Presets) ─────────────────────────────────
  if (CALLOUT_PRESET_IDS.has(effectiveId)) {
    return (
      <CalloutRenderer
        presetId={effectiveId}
        params={params}
        evalState={evalState}
        localFrame={localFrame}
        totalFrames={totalFrames}
        fps={fps}
        width={width}
        height={height}
        unitScale={unitScale}
        mode={mode}
        textStyle={textStyle}
        accentColor={accentColor}
        bgColor={bgColor}
        bgOpacity={bgOpacity}
        borderColor={borderColor}
        borderWidth={borderWidth}
        cornerRadius={cornerRadius}
        shadowStrength={shadowStrength}
        backdropBlur={backdropBlur}
        opacity={opacity}
        renderUnderlay={renderUnderlay}
      />
    );
  }

  // ── QUOTE ANIMATION (6 Modular Presets) ───────────────────────────────────
  if (QUOTE_PRESET_IDS.has(effectiveId)) {
    return (
      <QuoteRenderer
        presetId={effectiveId}
        params={params}
        evalState={evalState}
        localFrame={localFrame}
        totalFrames={totalFrames}
        fps={fps}
        width={width}
        height={height}
        unitScale={unitScale}
        mode={mode}
        assets={assets}
        resolveAssetUrl={resolveAssetUrl}
        renderVideo={renderVideo}
        outerStyle={outerStyle}
        widthPct={widthPct}
        heightPct={heightPct}
        accentColor={accentColor}
        gradient={gradient}
        bgColor={bgColor}
        bgOpacity={bgOpacity}
        borderColor={borderColor}
        borderWidth={borderWidth}
        cornerRadius={cornerRadius}
        shadowStrength={shadowStrength}
        backdropBlur={backdropBlur}
        opacity={opacity}
      />
    );
  }

  // ── KINETIC TYPOGRAPHY (8 Modular Presets) ────────────────────────────────
  if (KINETIC_PRESET_IDS.has(effectiveId)) {
    return (
      <KineticRenderer
        presetId={effectiveId}
        params={params}
        evalState={evalState}
        localFrame={localFrame}
        totalFrames={totalFrames}
        fps={fps}
        width={width}
        unitScale={unitScale}
        outerStyle={outerStyle}
        widthPct={widthPct}
        accentColor={accentColor}
        gradient={gradient}
        bgColor={bgColor}
        bgOpacity={bgOpacity}
        borderColor={borderColor}
        borderWidth={borderWidth}
        cornerRadius={cornerRadius}
        shadowStrength={shadowStrength}
        backdropBlur={backdropBlur}
        opacity={opacity}
      />
    );
  }

  // ── CHAPTER TITLES (6 Modular Presets) ────────────────────────────────────
  if (CHAPTER_PRESET_IDS.has(effectiveId) || preset.category === 'Chapter Titles') {
    return (
      <ChapterRenderer
        presetId={effectiveId}
        params={params}
        evalState={evalState}
        localFrame={localFrame}
        totalFrames={totalFrames}
        fps={fps}
        width={width}
        height={height}
        unitScale={unitScale}
        mode={mode}
        assets={assets}
        resolveAssetUrl={resolveAssetUrl}
        renderVideo={renderVideo}
        accentColor={accentColor}
        gradient={gradient}
        bgColor={bgColor}
        bgOpacity={bgOpacity}
        borderColor={borderColor}
        borderWidth={borderWidth}
        cornerRadius={cornerRadius}
        shadowStrength={shadowStrength}
        backdropBlur={backdropBlur}
        opacity={opacity}
      />
    );
  }

  // ── YOUTUBE MOTION GRAPHICS (20 Modular Presets) ──────────────────────────
  if (YOUTUBE_PRESET_IDS.has(effectiveId) || preset.category === 'YouTube Motion Graphics') {
    return (
      <YouTubeRenderer
        presetId={effectiveId}
        params={params}
        evalState={evalState}
        localFrame={localFrame}
        totalFrames={totalFrames}
        fps={fps}
        width={width}
        height={height}
        unitScale={unitScale}
        assets={assets}
        resolveAssetUrl={resolveAssetUrl}
        opacity={opacity}
      />
    );
  }

  return null;
};
