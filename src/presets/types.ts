export const PRESET_CATEGORIES = [
  'Before & After',
  'Animated Callouts',
  'Quote Animation',
  'Kinetic Typography',
  'Custom Transitions',
  'Chapter Titles',
  'YouTube Motion Graphics',
] as const;

export type PresetCategory = (typeof PRESET_CATEGORIES)[number];

export const YOUTUBE_SUBCATEGORIES = [
  'Subscribe',
  'Likes & Reactions',
  'Notifications',
  'Engagement',
  'Comments',
  'Social Media',
  'Lower Thirds',
  'Milestones',
  'Video Recommendations',
  'End Screens',
  'Sponsorships',
] as const;

export type YouTubeSubcategory = (typeof YOUTUBE_SUBCATEGORIES)[number];

export const PRESET_SECTIONS = [
  'content',
  'transform',
  'appearance',
  'typography',
  'animation',
] as const;

export type PresetSection = (typeof PRESET_SECTIONS)[number];

export const PRESET_SECTION_LABELS: Record<PresetSection, string> = {
  content: 'Content & Media',
  transform: 'Transform & Layout',
  appearance: 'Appearance & Effects',
  typography: 'Typography',
  animation: 'Animation & Interaction',
};

export const INSPECTOR_DISPLAY_SECTIONS = [
  'content',
  'layout',
  'transform',
  'appearance',
  'typography',
  'animation',
  'advanced',
] as const;

export type InspectorDisplaySection = (typeof INSPECTOR_DISPLAY_SECTIONS)[number];

export const INSPECTOR_DISPLAY_SECTION_LABELS: Record<InspectorDisplaySection, string> = {
  content: 'Content',
  layout: 'Layout',
  transform: 'Transform',
  appearance: 'Appearance',
  typography: 'Typography',
  animation: 'Animation',
  advanced: 'Advanced',
};

export const PRESET_EASINGS = [
  'linear',
  'easeIn',
  'easeOut',
  'easeInOut',
  'smooth',
  'easeOutCubic',
  'easeInOutCubic',
  'bounce',
  'overshoot',
  'spring',
  'cubicBezier',
] as const;

export type PresetEasing = (typeof PRESET_EASINGS)[number];

export type PresetDirection = 'left' | 'right' | 'up' | 'down' | 'center' | 'scale';
export type PresetLoopMode = 'none' | 'loop' | 'pingpong';
export type TransitionAlignment = 'center' | 'start' | 'end';
export type DurationBehavior = 'preserve-phases' | 'stretch';

export type PresetControlType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'slider'
  | 'color'
  | 'gradient'
  | 'select'
  | 'boolean'
  | 'media'
  | 'bezier'
  | 'align';

export interface PresetSelectOption {
  label: string;
  value: string;
}

export interface PresetShowWhenCondition {
  key: string;
  equals?: string | number | boolean;
  notEquals?: string | number | boolean;
  greaterThan?: number;
}

export interface PresetParameterField {
  key: string;
  label: string;
  section: PresetSection;
  displaySection?: InspectorDisplaySection;
  groupLabel?: string;
  type: PresetControlType;
  description?: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: PresetSelectOption[];
  placeholder?: string;
  mediaAccept?: 'image' | 'video' | 'audio' | 'any';
  brandKey?:
    | 'accentColor'
    | 'primaryColor'
    | 'secondaryColor'
    | 'headingFont'
    | 'bodyFont'
    | 'defaultEasing'
    | 'motionIntensity'
    | 'bgColor'
    | 'borderColor'
    | 'fontFamily'
    | 'cornerRadius'
    | 'easing'
    | 'travelDistance';
  showWhen?: PresetShowWhenCondition | PresetShowWhenCondition[];
}

export interface PresetMediaSlot {
  key: string;
  label: string;
  accept: 'image' | 'video' | 'audio' | 'any';
  required?: boolean;
  description?: string;
}

export interface PresetPreviewConfig {
  posterFrameRatio: number; // 0..1 where static poster frame looks crispest
  durationSeconds?: number;
  backgroundStyle?: 'dark' | 'light' | 'grid' | 'media';
  isTransitionPreview?: boolean;
}

export interface PresetCompatibility {
  kind: 'overlay' | 'composition' | 'transition';
  allowedTrackTypes: ReadonlyArray<'motion' | 'image' | 'video'>;
  attachesToBoundary?: boolean;
}

export type CubicBezierTuple = [number, number, number, number];

export interface TargetKeyframe {
  frame: number;
  x: number;
  y: number;
}

export interface WordTimingEntry {
  index: number;
  startSec: number;
  durationSec: number;
}

export type PresetParamValue =
  | string
  | number
  | boolean
  | CubicBezierTuple
  | TargetKeyframe[]
  | WordTimingEntry[]
  | Record<string, boolean>
  | null
  | undefined;

export type PresetParams = Record<string, PresetParamValue>;

export interface PresetAnimationEvaluation {
  /** Normalized progress across the entire clip [0, 1] after delay, loop, reverse */
  timelineProgress: number;
  /** Entrance progress [0, 1] eased */
  enterProgress: number;
  /** Exit progress [0, 1] eased (0 before exit starts, 1 at end) */
  exitProgress: number;
  /** Combined active presence [0, 1] (can slightly exceed 1 on overshoot/bounce) */
  presence: number;
  /** Clamped presence [0, 1] safe for opacity/clipPath */
  clampedPresence: number;
  /** Normalized directional offset X in [-1, 1] multiplied by travel distance */
  offsetX: number;
  /** Normalized directional offset Y in [-1, 1] multiplied by travel distance */
  offsetY: number;
  /** Transition midpoint blend factor [0, 1] (0 = Clip A, 1 = Clip B) */
  transitionProgress: number;
  /** Active phase label */
  phase: 'delay' | 'entrance' | 'hold' | 'exit' | 'complete';
  /** Helper to compute deterministic per-item stagger progress [0, 1+] */
  getStaggerProgress: (index: number, totalItems: number) => number;
}

export interface MotionPresetDefinition {
  id: string;
  name: string;
  category: PresetCategory;
  subcategory?: YouTubeSubcategory | string;
  tags?: string[];
  description: string;
  schemaVersion: number;
  defaultDurationInFrames: number;
  compatibility: PresetCompatibility;
  mediaSlots: PresetMediaSlot[];
  previewConfig: PresetPreviewConfig;
  parameterSchema: PresetParameterField[];
  defaultValues: PresetParams;
  evaluateAnimation: (context: {
    localFrame: number;
    totalFrames: number;
    fps: number;
    params: PresetParams;
  }) => PresetAnimationEvaluation;
  isUserPreset?: boolean;
  sourcePresetId?: string;
  createdAt?: string;
  thumbnailDataUrl?: string;
}

export interface SerializedUserPreset {
  id: string;
  name: string;
  category: PresetCategory;
  subcategory?: string;
  tags?: string[];
  description: string;
  sourcePresetId: string;
  schemaVersion: number;
  defaultDurationInFrames: number;
  defaultValues: PresetParams;
  thumbnailDataUrl?: string;
  createdAt: string;
}

export interface TransitionClipMetadata {
  durationInFrames: number;
  alignment: TransitionAlignment;
  targetTrackId?: string;
  boundaryFrame?: number;
}

export const DEFAULT_FONT_FAMILY_OPTIONS: PresetSelectOption[] = [
  {label: 'Inter / System Sans', value: 'Inter, system-ui, -apple-system, sans-serif'},
  {label: 'Plus Jakarta Sans', value: '"Plus Jakarta Sans", Inter, system-ui, sans-serif'},
  {label: 'Space Grotesk', value: '"Space Grotesk", Inter, system-ui, sans-serif'},
  {label: 'Georgia Serif', value: 'Georgia, "Times New Roman", serif'},
  {label: 'Playfair Editorial', value: '"Playfair Display", Georgia, serif'},
  {label: 'Vazirmatn (Persian / Arabic)', value: '"Vazirmatn", "Noto Naskh Arabic", Tahoma, sans-serif'},
  {label: 'Noto Naskh Arabic', value: '"Noto Naskh Arabic", "Vazirmatn", serif'},
  {label: 'JetBrains Mono', value: '"JetBrains Mono", ui-monospace, monospace'},
  {label: 'Impact Display', value: 'Impact, "Arial Black", sans-serif'},
];

export const DEFAULT_FONT_WEIGHT_OPTIONS: PresetSelectOption[] = [
  {label: 'Regular (400)', value: '400'},
  {label: 'Medium (500)', value: '500'},
  {label: 'SemiBold (600)', value: '600'},
  {label: 'Bold (700)', value: '700'},
  {label: 'ExtraBold (800)', value: '800'},
  {label: 'Black (900)', value: '900'},
];

export const DEFAULT_BLEND_MODE_OPTIONS: PresetSelectOption[] = [
  {label: 'Normal', value: 'normal'},
  {label: 'Screen', value: 'screen'},
  {label: 'Overlay', value: 'overlay'},
  {label: 'Multiply', value: 'multiply'},
  {label: 'Soft Light', value: 'soft-light'},
  {label: 'Lighten', value: 'lighten'},
  {label: 'Darken', value: 'darken'},
];

export const DEFAULT_EASING_OPTIONS: PresetSelectOption[] = [
  {label: 'Linear', value: 'linear'},
  {label: 'Ease In', value: 'easeIn'},
  {label: 'Ease Out', value: 'easeOut'},
  {label: 'Ease In Out', value: 'easeInOut'},
  {label: 'Smooth', value: 'smooth'},
  {label: 'Ease Out Cubic', value: 'easeOutCubic'},
  {label: 'Ease In Out Cubic', value: 'easeInOutCubic'},
  {label: 'Spring', value: 'spring'},
  {label: 'Bounce', value: 'bounce'},
  {label: 'Overshoot', value: 'overshoot'},
  {label: 'Custom Cubic Bézier', value: 'cubicBezier'},
];

export const DEFAULT_DIRECTION_OPTIONS: PresetSelectOption[] = [
  {label: 'Slide Up', value: 'up'},
  {label: 'Slide Down', value: 'down'},
  {label: 'Slide Left', value: 'left'},
  {label: 'Slide Right', value: 'right'},
  {label: 'Center Fade', value: 'center'},
  {label: 'Scale Pop', value: 'scale'},
];

export const DEFAULT_LOOP_OPTIONS: PresetSelectOption[] = [
  {label: 'None (Play Once)', value: 'none'},
  {label: 'Loop', value: 'loop'},
  {label: 'Ping-Pong', value: 'pingpong'},
];

export const DEFAULT_ANCHOR_OPTIONS: PresetSelectOption[] = [
  {label: 'Center', value: 'center'},
  {label: 'Top Left', value: 'top left'},
  {label: 'Top Center', value: 'top center'},
  {label: 'Top Right', value: 'top right'},
  {label: 'Center Left', value: 'center left'},
  {label: 'Center Right', value: 'center right'},
  {label: 'Bottom Left', value: 'bottom left'},
  {label: 'Bottom Center', value: 'bottom center'},
  {label: 'Bottom Right', value: 'bottom right'},
];

export const DEFAULT_ALIGN_PRESET_OPTIONS: PresetSelectOption[] = [
  {label: 'Center', value: 'center'},
  {label: 'Top', value: 'top'},
  {label: 'Bottom', value: 'bottom'},
  {label: 'Left', value: 'left'},
  {label: 'Right', value: 'right'},
  {label: 'Bottom Left', value: 'bottom-left'},
  {label: 'Bottom Right', value: 'bottom-right'},
  {label: 'Top Left', value: 'top-left'},
  {label: 'Top Right', value: 'top-right'},
];
