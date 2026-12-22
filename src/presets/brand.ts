import {z} from 'zod';
import {PRESET_EASINGS, type MotionPresetDefinition, type PresetEasing, type PresetParams} from './types';

export interface MotionBrandConfig {
  enabled: boolean;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  headingFont: string;
  bodyFont: string;
  cornerRadius: number;
  defaultEasing: PresetEasing;
  motionIntensity: number; // 0.35 .. 2.0 multiplier
}

export const DEFAULT_MOTION_BRAND: MotionBrandConfig = {
  enabled: false,
  primaryColor: '#1b1228',
  secondaryColor: '#a490c2',
  accentColor: '#6366f1',
  headingFont: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
  bodyFont: 'Inter, system-ui, -apple-system, sans-serif',
  cornerRadius: 14,
  defaultEasing: 'smooth',
  motionIntensity: 1,
};

const hexColorRegex = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export const motionBrandSchema = z.object({
  enabled: z.boolean().default(false),
  primaryColor: z.string().regex(hexColorRegex, 'Invalid primary brand color.'),
  secondaryColor: z.string().regex(hexColorRegex, 'Invalid secondary brand color.'),
  accentColor: z.string().regex(hexColorRegex, 'Invalid accent brand color.'),
  headingFont: z.string().min(1).max(200),
  bodyFont: z.string().min(1).max(200),
  cornerRadius: z.number().finite().min(0).max(48),
  defaultEasing: z.enum(PRESET_EASINGS),
  motionIntensity: z.number().finite().min(0.25).max(2),
});

export type BrandOverrideMap = Record<string, boolean>;

export function getBrandOverridesMap(rawParams?: Record<string, unknown>): BrandOverrideMap {
  const raw = rawParams?.brandOverrides;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: BrandOverrideMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === true) out[k] = true;
  }
  return out;
}

export const BRAND_LINKED_PARAM_KEYS = new Set<string>([
  'accentColor',
  'bgColor',
  'borderColor',
  'fontFamily',
  'authorFontFamily',
  'subtitleFontFamily',
  'cornerRadius',
  'easing',
  'travelDistance',
]);

/**
 * Resolves shared Project Brand settings into a preset's effective parameters.
 * Only affects linked properties (inheritBrand !== false AND not present in brandOverrides),
 * preserving all manual per-instance overrides cleanly.
 */
export function resolveBrandPresetParams(
  definition: MotionPresetDefinition,
  mergedParams: PresetParams,
  brand?: MotionBrandConfig | null,
): PresetParams {
  if (!brand || !brand.enabled) {
    return mergedParams;
  }
  if (mergedParams.inheritBrand === false) {
    return mergedParams;
  }

  const overrides = getBrandOverridesMap(mergedParams);
  const next: PresetParams = {...mergedParams};
  const schemaKeys = new Set(definition.parameterSchema.map((f) => f.key));

  if (!overrides.accentColor && (schemaKeys.has('accentColor') || 'accentColor' in next)) {
    next.accentColor = brand.accentColor;
  }
  if (!overrides.bgColor && (schemaKeys.has('bgColor') || 'bgColor' in next)) {
    next.bgColor = brand.primaryColor;
  }
  if (!overrides.borderColor && (schemaKeys.has('borderColor') || 'borderColor' in next)) {
    next.borderColor = brand.secondaryColor;
  }
  if (!overrides.fontFamily && (schemaKeys.has('fontFamily') || 'fontFamily' in next)) {
    next.fontFamily = brand.headingFont;
  }
  if (!overrides.authorFontFamily && schemaKeys.has('authorFontFamily')) {
    next.authorFontFamily = brand.bodyFont;
  }
  if (!overrides.subtitleFontFamily && schemaKeys.has('subtitleFontFamily')) {
    next.subtitleFontFamily = brand.bodyFont;
  }
  if (!overrides.cornerRadius && (schemaKeys.has('cornerRadius') || 'cornerRadius' in next)) {
    next.cornerRadius = brand.cornerRadius;
  }
  if (!overrides.easing && (schemaKeys.has('easing') || 'easing' in next)) {
    next.easing = brand.defaultEasing;
  }
  if (!overrides.travelDistance && typeof next.travelDistance === 'number') {
    next.travelDistance = Math.round(
      Number(definition.defaultValues.travelDistance ?? next.travelDistance) * brand.motionIntensity,
    );
  }

  return next;
}
