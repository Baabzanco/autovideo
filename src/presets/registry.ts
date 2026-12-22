import {z} from 'zod';
import {BUILT_IN_MOTION_PRESETS} from './definitions';
import {
  PRESET_CATEGORIES,
  type MotionPresetDefinition,
  type PresetCategory,
  type PresetParams,
  type PresetSection,
  type SerializedUserPreset,
} from './types';

export const USER_PRESETS_STORAGE_KEY = 'autovideo.studio.userPresets.v1';
export const PRESET_PREFS_STORAGE_KEY = 'autovideo.studio.presetPrefs.v1';

export interface PresetLibraryPrefs {
  favoriteIds: string[];
  recentIds: string[];
}

function cloneParams(params: PresetParams): PresetParams {
  const out: PresetParams = {};
  for (const [k, v] of Object.entries(params)) {
    if (Array.isArray(v)) {
      out[k] = [...v] as [number, number, number, number];
    } else if (v && typeof v === 'object') {
      out[k] = {...(v as Record<string, boolean>)};
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function getBuiltInPresets(): MotionPresetDefinition[] {
  return BUILT_IN_MOTION_PRESETS;
}

export function instantiateUserPreset(
  serialized: SerializedUserPreset,
): MotionPresetDefinition | null {
  const base = BUILT_IN_MOTION_PRESETS.find((p) => p.id === serialized.sourcePresetId);
  if (!base) return null;

  return {
    ...base,
    id: serialized.id,
    name: serialized.name,
    category: (serialized.category as PresetCategory) || base.category,
    subcategory: serialized.subcategory ?? base.subcategory,
    tags: serialized.tags ?? base.tags,
    description: serialized.description || `Custom preset based on ${base.name}`,
    schemaVersion: serialized.schemaVersion || base.schemaVersion,
    defaultDurationInFrames: Math.max(1, serialized.defaultDurationInFrames || base.defaultDurationInFrames),
    defaultValues: mergePresetDefaults(base, serialized.defaultValues),
    isUserPreset: true,
    sourcePresetId: base.id,
    thumbnailDataUrl: serialized.thumbnailDataUrl,
    createdAt: serialized.createdAt,
  };
}

export function getAllPresets(
  userPresets: ReadonlyArray<SerializedUserPreset> = [],
): MotionPresetDefinition[] {
  const instantiated = userPresets
    .map(instantiateUserPreset)
    .filter((p): p is MotionPresetDefinition => p !== null);
  return [...instantiated, ...BUILT_IN_MOTION_PRESETS];
}

export function getPresetById(
  presetId: string | undefined,
  userPresets: ReadonlyArray<SerializedUserPreset> = [],
): MotionPresetDefinition | null {
  if (!presetId) return null;
  const builtIn = BUILT_IN_MOTION_PRESETS.find((p) => p.id === presetId);
  if (builtIn) return builtIn;
  const userMatch = userPresets.find((p) => p.id === presetId);
  return userMatch ? instantiateUserPreset(userMatch) : null;
}

export function mergePresetDefaults(
  definition: MotionPresetDefinition,
  customParams?: Record<string, unknown>,
): PresetParams {
  const merged = cloneParams(definition.defaultValues);
  if (!customParams) return merged;
  for (const [k, v] of Object.entries(customParams)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      merged[k] = [...v] as PresetParams[string];
    } else if (v && typeof v === 'object') {
      merged[k] = {...(v as Record<string, boolean>)};
    } else {
      merged[k] = v as PresetParams[string];
    }
  }
  return merged;
}

export function resetPresetSectionParams(
  definition: MotionPresetDefinition,
  currentParams: Record<string, unknown> | undefined,
  section: PresetSection,
): PresetParams {
  const next = mergePresetDefaults(definition, currentParams);
  for (const field of definition.parameterSchema) {
    if (field.section === section && field.key in definition.defaultValues) {
      const defVal = definition.defaultValues[field.key];
      next[field.key] = (Array.isArray(defVal) ? [...defVal] : defVal) as PresetParams[string];
    }
  }
  return next;
}

export function resetAllPresetParams(definition: MotionPresetDefinition): PresetParams {
  return cloneParams(definition.defaultValues);
}

export function createUserPresetFromInstance(input: {
  sourcePreset: MotionPresetDefinition;
  currentParams?: Record<string, unknown>;
  name: string;
  description?: string;
  category?: PresetCategory;
  thumbnailDataUrl?: string;
  durationInFrames?: number;
}): SerializedUserPreset {
  const cleanName = input.name.trim() || `${input.sourcePreset.name} Copy`;
  const id = `user-preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const sourceId =
    input.sourcePreset.isUserPreset && input.sourcePreset.sourcePresetId
      ? input.sourcePreset.sourcePresetId
      : input.sourcePreset.id;

  return {
    id,
    name: cleanName,
    category: input.category ?? input.sourcePreset.category,
    subcategory: input.sourcePreset.subcategory,
    tags: input.sourcePreset.tags ? [...input.sourcePreset.tags] : undefined,
    description: input.description?.trim() || `Saved from ${input.sourcePreset.name}`,
    sourcePresetId: sourceId,
    schemaVersion: input.sourcePreset.schemaVersion,
    defaultDurationInFrames: Math.max(
      1,
      Math.trunc(input.durationInFrames ?? input.sourcePreset.defaultDurationInFrames),
    ),
    defaultValues: mergePresetDefaults(input.sourcePreset, input.currentParams),
    ...(input.thumbnailDataUrl ? {thumbnailDataUrl: input.thumbnailDataUrl} : {}),
    createdAt: new Date().toISOString(),
  };
}

export function duplicateSerializedUserPreset(
  preset: SerializedUserPreset,
): SerializedUserPreset {
  const id = `user-preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    ...preset,
    id,
    name: `${preset.name} Copy`,
    defaultValues: cloneParams(preset.defaultValues),
    createdAt: new Date().toISOString(),
  };
}

const importedPresetItemSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(120),
  category: z.enum(PRESET_CATEGORIES).optional(),
  subcategory: z.string().optional(),
  tags: z.array(z.string()).optional(),
  description: z.string().max(400).optional(),
  sourcePresetId: z.string().min(1),
  schemaVersion: z.number().int().min(1).optional(),
  defaultDurationInFrames: z.number().int().min(1).max(18000).optional(),
  defaultValues: z.record(z.string(), z.unknown()).default({}),
  thumbnailDataUrl: z
    .string()
    .refine(
      (v) => v.startsWith('data:image/'),
      'Thumbnail must be a valid image data URL.',
    )
    .optional(),
  createdAt: z.string().optional(),
});

const importedPresetEnvelopeSchema = z.union([
  z.object({
    type: z.literal('autovideo-motion-presets').optional(),
    version: z.number().optional(),
    presets: z.array(importedPresetItemSchema).min(1),
  }),
  z.array(importedPresetItemSchema).min(1),
  importedPresetItemSchema,
]);

export function exportUserPresetsJson(presets: ReadonlyArray<SerializedUserPreset>): string {
  return JSON.stringify(
    {
      type: 'autovideo-motion-presets',
      version: 1,
      exportedAt: new Date().toISOString(),
      presets,
    },
    null,
    2,
  );
}

export function parseImportedUserPresetsJson(rawText: string): {
  ok: boolean;
  presets: SerializedUserPreset[];
  error?: string;
} {
  try {
    const raw = JSON.parse(rawText);
    const parsed = importedPresetEnvelopeSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        presets: [],
        error: parsed.error.issues[0]?.message ?? 'Invalid preset JSON structure.',
      };
    }

    const items = Array.isArray(parsed.data)
      ? parsed.data
      : 'presets' in parsed.data
        ? parsed.data.presets
        : [parsed.data];

    const valid: SerializedUserPreset[] = [];
    for (const item of items) {
      const base = BUILT_IN_MOTION_PRESETS.find((p) => p.id === item.sourcePresetId);
      if (!base) continue;
      valid.push({
        id: `user-preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: item.name,
        category: item.category ?? base.category,
        subcategory: item.subcategory ?? base.subcategory,
        tags: item.tags ?? base.tags,
        description: item.description ?? `Imported from ${base.name}`,
        sourcePresetId: base.id,
        schemaVersion: item.schemaVersion ?? base.schemaVersion,
        defaultDurationInFrames: item.defaultDurationInFrames ?? base.defaultDurationInFrames,
        defaultValues: mergePresetDefaults(base, item.defaultValues),
        ...(item.thumbnailDataUrl ? {thumbnailDataUrl: item.thumbnailDataUrl} : {}),
        createdAt: item.createdAt ?? new Date().toISOString(),
      });
    }

    if (valid.length === 0) {
      return {
        ok: false,
        presets: [],
        error: 'No presets matched a known built-in base preset ID.',
      };
    }
    return {ok: true, presets: valid};
  } catch {
    return {ok: false, presets: [], error: 'Malformed JSON file.'};
  }
}

export function loadUserPresetsFromStorage(): SerializedUserPreset[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(USER_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SerializedUserPreset =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        typeof item.sourcePresetId === 'string' &&
        typeof item.defaultValues === 'object' &&
        item.defaultValues !== null,
    );
  } catch {
    return [];
  }
}

export function saveUserPresetsToStorage(presets: ReadonlyArray<SerializedUserPreset>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(USER_PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPresetPrefsFromStorage(): PresetLibraryPrefs {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return {favoriteIds: [], recentIds: []};
    }
    const raw = window.localStorage.getItem(PRESET_PREFS_STORAGE_KEY);
    if (!raw) return {favoriteIds: [], recentIds: []};
    const parsed = JSON.parse(raw) as Partial<PresetLibraryPrefs>;
    return {
      favoriteIds: Array.isArray(parsed.favoriteIds)
        ? parsed.favoriteIds.filter((x): x is string => typeof x === 'string')
        : [],
      recentIds: Array.isArray(parsed.recentIds)
        ? parsed.recentIds.filter((x): x is string => typeof x === 'string')
        : [],
    };
  } catch {
    return {favoriteIds: [], recentIds: []};
  }
}

export function savePresetPrefsToStorage(prefs: PresetLibraryPrefs): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(PRESET_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}
