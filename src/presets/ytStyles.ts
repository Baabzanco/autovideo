import type {PresetParams, PresetSelectOption} from './types';

export const YT_DESIGN_STYLE_IDS = [
  'custom',
  'classic-youtube',
  'modern-minimal',
  'rounded-soft',
  'glassmorphism',
  'bold-typography',
  'retro-pixel',
  'neon-gaming',
  'hand-drawn',
  'monochrome',
  'cinematic',
  'corporate',
] as const;

export type YouTubeDesignStyleId = (typeof YT_DESIGN_STYLE_IDS)[number];

export const YT_DESIGN_STYLE_OPTIONS: PresetSelectOption[] = [
  {label: 'Preset Default / Custom', value: 'custom'},
  {label: 'Classic YouTube', value: 'classic-youtube'},
  {label: 'Modern Minimal', value: 'modern-minimal'},
  {label: 'Rounded Soft UI', value: 'rounded-soft'},
  {label: 'Glassmorphism', value: 'glassmorphism'},
  {label: 'Bold Typography', value: 'bold-typography'},
  {label: 'Retro Pixel', value: 'retro-pixel'},
  {label: 'Neon Gaming', value: 'neon-gaming'},
  {label: 'Hand-Drawn', value: 'hand-drawn'},
  {label: 'Monochrome', value: 'monochrome'},
  {label: 'Cinematic', value: 'cinematic'},
  {label: 'Corporate', value: 'corporate'},
];

export interface YouTubeStyleTokenSet {
  id: YouTubeDesignStyleId;
  label: string;
  accentColor: string;
  secondaryColor: string;
  bgColor: string;
  bgOpacity: number;
  textColor: string;
  borderColor: string;
  borderWidth: number;
  cornerRadius: number;
  shadowStrength: number;
  backdropBlur: number;
  fontFamily: string;
  fontWeight: string;
}

export const YT_DESIGN_STYLES: Record<Exclude<YouTubeDesignStyleId, 'custom'>, YouTubeStyleTokenSet> = {
  'classic-youtube': {
    id: 'classic-youtube',
    label: 'Classic YouTube',
    accentColor: '#ff0033',
    secondaryColor: '#272727',
    bgColor: '#0f0f0f',
    bgOpacity: 0.94,
    textColor: '#ffffff',
    borderColor: '#3f3f3f',
    borderWidth: 1,
    cornerRadius: 20,
    shadowStrength: 0.6,
    backdropBlur: 0,
    fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
    fontWeight: '700',
  },
  'modern-minimal': {
    id: 'modern-minimal',
    label: 'Modern Minimal',
    accentColor: '#18181b',
    secondaryColor: '#e4e4e7',
    bgColor: '#ffffff',
    bgOpacity: 0.96,
    textColor: '#09090b',
    borderColor: '#e4e4e7',
    borderWidth: 1,
    cornerRadius: 12,
    shadowStrength: 0.35,
    backdropBlur: 6,
    fontFamily: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
    fontWeight: '600',
  },
  'rounded-soft': {
    id: 'rounded-soft',
    label: 'Rounded Soft UI',
    accentColor: '#f43f5e',
    secondaryColor: '#fdf2f8',
    bgColor: '#fff1f2',
    bgOpacity: 0.96,
    textColor: '#1f2937',
    borderColor: '#fecdd3',
    borderWidth: 2,
    cornerRadius: 28,
    shadowStrength: 0.3,
    backdropBlur: 4,
    fontFamily: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
    fontWeight: '700',
  },
  glassmorphism: {
    id: 'glassmorphism',
    label: 'Glassmorphism',
    accentColor: '#60a5fa',
    secondaryColor: '#e0f2fe',
    bgColor: '#0f172a',
    bgOpacity: 0.48,
    textColor: '#f8fafc',
    borderColor: '#ffffff',
    borderWidth: 1.5,
    cornerRadius: 22,
    shadowStrength: 0.55,
    backdropBlur: 18,
    fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
    fontWeight: '600',
  },
  'bold-typography': {
    id: 'bold-typography',
    label: 'Bold Typography',
    accentColor: '#facc15',
    secondaryColor: '#111827',
    bgColor: '#09090b',
    bgOpacity: 0.94,
    textColor: '#fafafa',
    borderColor: '#facc15',
    borderWidth: 2,
    cornerRadius: 6,
    shadowStrength: 0.75,
    backdropBlur: 0,
    fontFamily: 'Impact, "Arial Black", sans-serif',
    fontWeight: '900',
  },
  'retro-pixel': {
    id: 'retro-pixel',
    label: 'Retro Pixel',
    accentColor: '#ff3355',
    secondaryColor: '#22c55e',
    bgColor: '#16162a',
    bgOpacity: 0.98,
    textColor: '#f8fafc',
    borderColor: '#f8fafc',
    borderWidth: 3,
    cornerRadius: 0,
    shadowStrength: 0.9,
    backdropBlur: 0,
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontWeight: '800',
  },
  'neon-gaming': {
    id: 'neon-gaming',
    label: 'Neon Gaming',
    accentColor: '#00f5d4',
    secondaryColor: '#ff2a85',
    bgColor: '#090616',
    bgOpacity: 0.92,
    textColor: '#ffffff',
    borderColor: '#00f5d4',
    borderWidth: 2,
    cornerRadius: 14,
    shadowStrength: 0.85,
    backdropBlur: 8,
    fontFamily: '"Space Grotesk", Inter, system-ui, sans-serif',
    fontWeight: '800',
  },
  'hand-drawn': {
    id: 'hand-drawn',
    label: 'Hand-Drawn',
    accentColor: '#ef4444',
    secondaryColor: '#fef3c7',
    bgColor: '#fffbeb',
    bgOpacity: 0.96,
    textColor: '#1c1917',
    borderColor: '#1c1917',
    borderWidth: 2.5,
    cornerRadius: 14,
    shadowStrength: 0.25,
    backdropBlur: 0,
    fontFamily: '"Playfair Display", Georgia, serif',
    fontWeight: '700',
  },
  monochrome: {
    id: 'monochrome',
    label: 'Monochrome',
    accentColor: '#f4f4f5',
    secondaryColor: '#27272a',
    bgColor: '#09090b',
    bgOpacity: 0.95,
    textColor: '#fafafa',
    borderColor: '#52525b',
    borderWidth: 1,
    cornerRadius: 10,
    shadowStrength: 0.5,
    backdropBlur: 4,
    fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
    fontWeight: '700',
  },
  cinematic: {
    id: 'cinematic',
    label: 'Cinematic',
    accentColor: '#d4af37',
    secondaryColor: '#1c1917',
    bgColor: '#0c0a09',
    bgOpacity: 0.9,
    textColor: '#fafaf9',
    borderColor: '#d4af37',
    borderWidth: 1,
    cornerRadius: 4,
    shadowStrength: 0.7,
    backdropBlur: 8,
    fontFamily: '"Playfair Display", Georgia, serif',
    fontWeight: '600',
  },
  corporate: {
    id: 'corporate',
    label: 'Corporate',
    accentColor: '#2563eb',
    secondaryColor: '#1e293b',
    bgColor: '#0f172a',
    bgOpacity: 0.94,
    textColor: '#f8fafc',
    borderColor: '#3b82f6',
    borderWidth: 1,
    cornerRadius: 8,
    shadowStrength: 0.45,
    backdropBlur: 4,
    fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
    fontWeight: '600',
  },
};

export function resolveYouTubeStyleTokens(
  styleKey: unknown,
  params: PresetParams,
): {
  styleId: YouTubeDesignStyleId;
  isStyleOverridden: boolean;
  tokens: Partial<YouTubeStyleTokenSet>;
} {
  const normalized =
    typeof styleKey === 'string' && styleKey in YT_DESIGN_STYLES
      ? (styleKey as Exclude<YouTubeDesignStyleId, 'custom'>)
      : 'custom';
  if (normalized === 'custom') {
    return {styleId: 'custom', isStyleOverridden: false, tokens: {}};
  }
  const presetTokens = YT_DESIGN_STYLES[normalized];
  // Allow user-edited individual parameters only when style is 'custom', or honor preset tokens seamlessly
  void params;
  return {
    styleId: normalized,
    isStyleOverridden: true,
    tokens: presetTokens,
  };
}

export function buildStyleTokenPatch(styleId: string): Partial<PresetParams> | null {
  if (!(styleId in YT_DESIGN_STYLES)) return null;
  const t = YT_DESIGN_STYLES[styleId as Exclude<YouTubeDesignStyleId, 'custom'>];
  return {
    designStyle: styleId,
    accentColor: t.accentColor,
    bgColor: t.bgColor,
    bgOpacity: t.bgOpacity,
    textColor: t.textColor,
    borderColor: t.borderColor,
    borderWidth: t.borderWidth,
    cornerRadius: t.cornerRadius,
    shadowStrength: t.shadowStrength,
    backdropBlur: t.backdropBlur,
    fontFamily: t.fontFamily,
    fontWeight: t.fontWeight,
  };
}
