import {BUILT_IN_MOTION_PRESETS} from './definitions';
import type {
  MotionPresetDefinition,
  PresetCategory,
  PresetParams,
  PresetSection,
  SerializedUserPreset,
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
    description: serialized.description || `Custom preset based on ${base.name}`,
    schemaVersion: serialized.schemaVersion || base.schemaVersion,
    defaultDurationInFrames: Math.max(1, serialized.defaultDurationInFrames || base.defaultDurationInFrames),
    defaultValues: mergePresetDefaults(base, serialized.defaultValues),
    isUserPreset: true,
    sourcePresetId: base.id,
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
    merged[k] = (Array.isArray(v) ? [...v] : v) as PresetParams[string];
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
  durationInFrames?: number;
}): SerializedUserPreset {
  const cleanName = input.name.trim() || `${input.sourcePreset.name} Copy`;
  const id = `user-preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const sourceId = input.sourcePreset.isUserPreset && input.sourcePreset.sourcePresetId
    ? input.sourcePreset.sourcePresetId
    : input.sourcePreset.id;

  return {
    id,
    name: cleanName,
    category: input.sourcePreset.category,
    description: input.description?.trim() || `Saved from ${input.sourcePreset.name}`,
    sourcePresetId: sourceId,
    schemaVersion: input.sourcePreset.schemaVersion,
    defaultDurationInFrames: Math.max(
      1,
      Math.trunc(input.durationInFrames ?? input.sourcePreset.defaultDurationInFrames),
    ),
    defaultValues: mergePresetDefaults(input.sourcePreset, input.currentParams),
    createdAt: new Date().toISOString(),
  };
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
