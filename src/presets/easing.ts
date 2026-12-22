import type {
  CubicBezierTuple,
  PresetAnimationEvaluation,
  PresetDirection,
  PresetEasing,
  PresetLoopMode,
  PresetParams,
} from './types';

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function parseNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

export function parseString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

export function parseBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function parseBezier(value: unknown, fallback: CubicBezierTuple = [0.22, 1, 0.36, 1]): CubicBezierTuple {
  if (Array.isArray(value) && value.length === 4) {
    const nums = value.map((v, i) => parseNumber(v, fallback[i]));
    return [
      clamp(nums[0], 0, 1),
      clamp(nums[1], -1, 2),
      clamp(nums[2], 0, 1),
      clamp(nums[3], -1, 2),
    ];
  }
  return fallback;
}

/**
 * Deterministic cubic Bézier evaluator for CSS-style timing curves P0=(0,0), P1=(x1,y1), P2=(x2,y2), P3=(1,1).
 */
export function cubicBezier(t: number, points: CubicBezierTuple): number {
  const x = clamp01(t);
  if (x === 0 || x === 1) return x;
  const [x1, y1, x2, y2] = points;

  const sampleCurveX = (u: number) =>
    ((1 - 3 * x2 + 3 * x1) * u + (3 * x2 - 6 * x1)) * u * u + 3 * x1 * u;
  const sampleCurveY = (u: number) =>
    ((1 - 3 * y2 + 3 * y1) * u + (3 * y2 - 6 * y1)) * u * u + 3 * y1 * u;
  const sampleCurveDerivativeX = (u: number) =>
    (3 * (1 - 3 * x2 + 3 * x1) * u + 2 * (3 * x2 - 6 * x1)) * u + 3 * x1;

  // Newton-Raphson with bisection fallback
  let u = x;
  for (let i = 0; i < 8; i += 1) {
    const err = sampleCurveX(u) - x;
    if (Math.abs(err) < 1e-6) {
      return sampleCurveY(u);
    }
    const deriv = sampleCurveDerivativeX(u);
    if (Math.abs(deriv) < 1e-6) break;
    u -= err / deriv;
  }

  let lo = 0;
  let hi = 1;
  u = x;
  for (let i = 0; i < 16; i += 1) {
    const val = sampleCurveX(u);
    if (Math.abs(val - x) < 1e-6) break;
    if (x > val) lo = u;
    else hi = u;
    u = (lo + hi) * 0.5;
  }

  return sampleCurveY(u);
}

export function easeBounceOut(t: number): number {
  const x = clamp01(t);
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) {
    return n1 * x * x;
  }
  if (x < 2 / d1) {
    const p = x - 1.5 / d1;
    return n1 * p * p + 0.75;
  }
  if (x < 2.5 / d1) {
    const p = x - 2.25 / d1;
    return n1 * p * p + 0.9375;
  }
  const p = x - 2.625 / d1;
  return n1 * p * p + 0.984375;
}

export function easeOvershoot(t: number, amount = 1.70158): number {
  const x = clamp01(t);
  const c1 = Math.max(0.1, amount);
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function easeSpring(t: number, overshoot = 0.35): number {
  const x = clamp01(t);
  if (x === 0 || x === 1) return x;
  const damping = clamp(7.5 - overshoot * 4.5, 2.2, 10);
  const freq = clamp(9 + overshoot * 8, 6, 18);
  return 1 - Math.exp(-damping * x) * Math.cos(freq * x);
}

export function applyPresetEasing(
  t: number,
  easing: PresetEasing,
  options?: {
    bezier?: CubicBezierTuple;
    overshoot?: number;
  },
): number {
  const x = clamp01(t);
  const overshootAmt = clamp(options?.overshoot ?? 0.25, 0, 1);

  switch (easing) {
    case 'linear':
      return x;
    case 'easeIn':
      return x * x;
    case 'easeOut':
      return 1 - (1 - x) * (1 - x);
    case 'easeInOut':
      return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
    case 'smooth':
      return cubicBezier(x, [0.22, 1, 0.36, 1]);
    case 'easeOutCubic':
      return 1 - Math.pow(1 - x, 3);
    case 'easeInOutCubic':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'bounce':
      return easeBounceOut(x);
    case 'overshoot':
      return easeOvershoot(x, 0.9 + overshootAmt * 2.4);
    case 'spring':
      return easeSpring(x, overshootAmt);
    case 'cubicBezier':
      return cubicBezier(x, options?.bezier ?? [0.22, 1, 0.36, 1]);
    default:
      return x;
  }
}

export function getDirectionVector(direction: PresetDirection): {x: number; y: number} {
  switch (direction) {
    case 'left':
      return {x: 1, y: 0};
    case 'right':
      return {x: -1, y: 0};
    case 'up':
      return {x: 0, y: 1};
    case 'down':
      return {x: 0, y: -1};
    case 'center':
    case 'scale':
    default:
      return {x: 0, y: 0};
  }
}

export function seededNoise1D(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export type AnimationLifecycleMode = 'complete' | 'intro-only' | 'hold-only' | 'outro-only';

/**
 * Pure deterministic phase evaluation driven exclusively by integer/float timeline frame and fps.
 * Produces identical values during forward playback, reverse playback, scrubbing, seeking, and export.
 */
export function evaluateStandardPresetAnimation(context: {
  localFrame: number;
  totalFrames: number;
  fps: number;
  params: PresetParams;
}): PresetAnimationEvaluation {
  const fps = Math.max(1, context.fps || 30);
  const safeTotalFrames = Math.max(1, context.totalFrames || 1);
  const rawFrame = clamp(context.localFrame, 0, safeTotalFrames);

  const speed = clamp(parseNumber(context.params.animationSpeed, 1), 0.25, 4);
  const delaySec = Math.max(0, parseNumber(context.params.delay, 0));
  const enterSecRaw = Math.max(0.05, parseNumber(context.params.entranceDuration, 0.6) / speed);
  const holdSecRaw = Math.max(0, parseNumber(context.params.holdDuration, 1.4));
  const exitSecRaw = Math.max(0, parseNumber(context.params.exitDuration, 0.5) / speed);
  const staggerSec = Math.max(0, parseNumber(context.params.stagger, 0.08) / speed);
  const loopMode = parseString(context.params.loopMode, 'none') as PresetLoopMode;
  const reverse = parseBoolean(context.params.reverse, false);
  const direction = parseString(context.params.direction, 'up') as PresetDirection;
  const easing = parseString(context.params.easing, 'easeOutCubic') as PresetEasing;
  const bezier = parseBezier(context.params.bezierCurve, [0.22, 1, 0.36, 1]);
  const overshoot = clamp(parseNumber(context.params.overshoot, 0.25), 0, 1);
  const durationBehavior = parseString(context.params.durationBehavior, 'preserve-phases');
  const lifecycleMode = parseString(
    context.params.lifecycleMode,
    'complete',
  ) as AnimationLifecycleMode;

  const enterSec = lifecycleMode === 'hold-only' || lifecycleMode === 'outro-only' ? 0 : enterSecRaw;
  const exitSec = lifecycleMode === 'intro-only' || lifecycleMode === 'hold-only' ? 0 : exitSecRaw;

  const totalSec = safeTotalFrames / fps;
  let elapsedSec = rawFrame / fps;

  if (reverse) {
    elapsedSec = Math.max(0, totalSec - elapsedSec);
  }

  const delayAdjusted = elapsedSec - delaySec;
  const activeSpan = Math.max(0.05, totalSec - delaySec);

  let effectiveSec = delayAdjusted;
  let timelineProgress = delayAdjusted <= 0 ? 0 : clamp01(delayAdjusted / activeSpan);

  if (delayAdjusted > 0) {
    const cycleSec = Math.max(0.25, enterSec + holdSecRaw + exitSec);
    if (loopMode === 'loop') {
      effectiveSec = delayAdjusted % cycleSec;
      timelineProgress = clamp01(effectiveSec / cycleSec);
    } else if (loopMode === 'pingpong') {
      const doubleCycle = cycleSec * 2;
      const mod = delayAdjusted % doubleCycle;
      effectiveSec = mod <= cycleSec ? mod : doubleCycle - mod;
      timelineProgress = clamp01(effectiveSec / cycleSec);
    }
  }

  // Duration scaling policy:
  // - 'preserve-phases': keep entrance/exit intact and expand hold (scale down only if clip is shorter)
  // - 'stretch': stretch entrance/hold/exit proportionally to fill activeSpan
  const desiredPhaseSum = enterSec + exitSec;
  const referenceSum = Math.max(0.25, enterSec + holdSecRaw + exitSec);
  const availableDuration = loopMode === 'none' ? activeSpan : referenceSum;

  const scaleFactor =
    durationBehavior === 'stretch' && loopMode === 'none'
      ? availableDuration / referenceSum
      : desiredPhaseSum > availableDuration && desiredPhaseSum > 0
        ? availableDuration / desiredPhaseSum
        : 1;

  const effEnter = enterSec * scaleFactor;
  const effExit = exitSec * scaleFactor;
  const exitStart = Math.max(effEnter, availableDuration - effExit);

  let phase: PresetAnimationEvaluation['phase'] = 'hold';
  let enterRaw = 0;
  let exitRaw = 0;

  if (delayAdjusted < 0) {
    phase = 'delay';
    enterRaw = 0;
    exitRaw = 0;
  } else if (lifecycleMode === 'hold-only') {
    phase = 'hold';
    enterRaw = 1;
    exitRaw = 0;
  } else if (effEnter > 0 && effectiveSec < effEnter) {
    phase = 'entrance';
    enterRaw = clamp01(effectiveSec / effEnter);
    exitRaw = 0;
  } else if (effExit > 0 && effectiveSec >= exitStart) {
    phase = effectiveSec >= availableDuration ? 'complete' : 'exit';
    enterRaw = 1;
    exitRaw = clamp01((effectiveSec - exitStart) / effExit);
  } else {
    phase = 'hold';
    enterRaw = 1;
    exitRaw = 0;
  }

  const enterProgress =
    effEnter === 0
      ? delayAdjusted < 0
        ? 0
        : 1
      : applyPresetEasing(enterRaw, easing, {bezier, overshoot});
  const exitProgress =
    effExit > 0 ? applyPresetEasing(exitRaw, 'easeInOutCubic', {bezier, overshoot: 0}) : 0;

  const presence = enterProgress * (1 - exitProgress);
  const clampedPresence = clamp01(presence);
  const transitionProgress = applyPresetEasing(timelineProgress, easing, {bezier, overshoot});

  const dirVec = getDirectionVector(direction);
  const motionDelta = (1 - enterProgress) + exitProgress * -0.6;
  const offsetX = dirVec.x * motionDelta;
  const offsetY = dirVec.y * motionDelta;

  const getStaggerProgress = (index: number, totalItems: number): number => {
    if (delayAdjusted < 0) return 0;
    if (effEnter === 0) return 1 - exitProgress;
    const count = Math.max(1, totalItems);
    const maxStaggerWindow = Math.min(effEnter * 0.65, staggerSec * Math.max(0, count - 1));
    const perItemDelay = count > 1 ? (maxStaggerWindow * index) / (count - 1) : 0;
    const itemDuration = Math.max(0.12, effEnter - maxStaggerWindow * 0.45);
    const itemRaw = clamp01((effectiveSec - perItemDelay) / itemDuration);
    const itemEnter = applyPresetEasing(itemRaw, easing, {bezier, overshoot});
    return itemEnter * (1 - exitProgress);
  };

  return {
    timelineProgress,
    enterProgress,
    exitProgress,
    presence,
    clampedPresence,
    offsetX,
    offsetY,
    transitionProgress,
    phase,
    getStaggerProgress,
  };
}

export function evaluateStyleMotion(
  evalState: PresetAnimationEvaluation,
  options: {
    entryStyle: string;
    exitStyle: string;
    direction: string;
    travelDistancePx: number;
    blurStrengthPx?: number;
  },
): {
  opacity: number;
  translateX: number;
  translateY: number;
  scale: number;
  blurPx: number;
  clipPath?: string;
} {
  const enter = clamp01(evalState.enterProgress);
  const exit = clamp01(evalState.exitProgress);
  const dirVec = getDirectionVector(options.direction as PresetDirection);
  const fallbackVec = dirVec.x === 0 && dirVec.y === 0 ? {x: 0, y: 1} : dirVec;

  let tx = 0;
  let ty = 0;
  let scale = 1;
  let opacity = 1;
  let blurPx = 0;
  let clipPath: string | undefined;

  if (evalState.phase === 'delay') {
    return {opacity: 0, translateX: 0, translateY: 0, scale: 0.9, blurPx: 0};
  }

  // Entry contribution
  switch (options.entryStyle) {
    case 'fade':
      opacity *= enter;
      break;
    case 'slide':
      opacity *= clamp01(enter * 1.6);
      tx += fallbackVec.x * (1 - enter) * options.travelDistancePx;
      ty += fallbackVec.y * (1 - enter) * options.travelDistancePx;
      break;
    case 'scale':
      opacity *= clamp01(enter * 1.5);
      scale *= 0.65 + 0.35 * enter;
      break;
    case 'spring':
    case 'elastic': {
      const springVal = easeSpring(enter, options.entryStyle === 'elastic' ? 0.55 : 0.35);
      opacity *= clamp01(enter * 2);
      scale *= 0.68 + 0.32 * springVal;
      tx += fallbackVec.x * (1 - springVal) * options.travelDistancePx * 0.45;
      ty += fallbackVec.y * (1 - springVal) * options.travelDistancePx * 0.45;
      break;
    }
    case 'bounce': {
      const bVal = easeBounceOut(enter);
      opacity *= clamp01(enter * 2.2);
      scale *= 0.62 + 0.38 * bVal;
      break;
    }
    case 'pop':
    case 'overshoot': {
      const oVal = easeOvershoot(enter, options.entryStyle === 'pop' ? 2.1 : 1.7);
      opacity *= clamp01(enter * 2);
      scale *= 0.72 + 0.28 * oVal;
      break;
    }
    case 'blur':
      opacity *= enter;
      blurPx += (1 - enter) * (options.blurStrengthPx ?? 12);
      scale *= 0.94 + 0.06 * enter;
      break;
    case 'mask': {
      const p = enter * 100;
      clipPath =
        options.direction === 'left'
          ? `inset(0 ${100 - p}% 0 0)`
          : options.direction === 'right'
            ? `inset(0 0 0 ${100 - p}%)`
            : options.direction === 'down'
              ? `inset(0 0 ${100 - p}% 0)`
              : `inset(${100 - p}% 0 0 0)`;
      break;
    }
    case 'stagger':
    default:
      opacity *= clamp01(enter * 1.4);
      tx += evalState.offsetX * options.travelDistancePx;
      ty += evalState.offsetY * options.travelDistancePx;
      break;
  }

  // Exit contribution
  if (exit > 0) {
    switch (options.exitStyle) {
      case 'fade':
        opacity *= 1 - exit;
        break;
      case 'slide':
        opacity *= clamp01(1 - exit * 1.3);
        tx -= fallbackVec.x * exit * options.travelDistancePx * 0.9;
        ty -= fallbackVec.y * exit * options.travelDistancePx * 0.9;
        break;
      case 'scale':
      case 'pop':
        opacity *= clamp01(1 - exit * 1.25);
        scale *= 1 - 0.32 * exit;
        break;
      case 'blur':
        opacity *= 1 - exit;
        blurPx += exit * (options.blurStrengthPx ?? 12);
        scale *= 1 + 0.05 * exit;
        break;
      case 'mask': {
        const cut = exit * 100;
        clipPath = `inset(0 ${cut}% 0 0)`;
        opacity *= 1 - exit * 0.25;
        break;
      }
      case 'none':
        break;
      default:
        opacity *= 1 - exit;
        tx += fallbackVec.x * exit * options.travelDistancePx * -0.5;
        ty += fallbackVec.y * exit * options.travelDistancePx * -0.5;
        break;
    }
  }

  return {
    opacity: clamp01(opacity),
    translateX: tx,
    translateY: ty,
    scale: Math.max(0.05, scale),
    blurPx: Math.max(0, blurPx),
    clipPath,
  };
}

