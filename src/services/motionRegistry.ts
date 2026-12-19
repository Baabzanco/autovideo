import type {ComponentType} from 'react';
import {BUILT_IN_MOTION_ENTRIES} from '../motions/built-in';
import {
  motionConfigJsonSchema,
  type MotionDefinition,
} from '../types/motion';
import {fetchCustomMotions, type CustomMotionsListResponse} from './motionApi';

export type MotionComponent = ComponentType<Record<string, unknown>>;

function extractComponentFromModule(
  mod: Record<string, unknown>,
  preferredId: string,
): MotionComponent | null {
  if (typeof mod.default === 'function') {
    return mod.default as MotionComponent;
  }
  if (typeof mod[preferredId] === 'function') {
    return mod[preferredId] as MotionComponent;
  }
  for (const [key, value] of Object.entries(mod)) {
    if (/^[A-Z]/.test(key) && typeof value === 'function') {
      return value as MotionComponent;
    }
  }
  return null;
}

const builtInRegistry = new Map<string, {definition: MotionDefinition; component: MotionComponent}>();
const customComponentCache = new Map<string, MotionComponent>();

function initializeBuiltInRegistry(): void {
  if (builtInRegistry.size > 0) return;

  for (const entry of BUILT_IN_MOTION_ENTRIES) {
    const parsed = motionConfigJsonSchema.safeParse(entry.config);
    if (!parsed.success) {
      continue;
    }

    const cfg = parsed.data;
    const cleanComponentRel = cfg.componentPath.replace(/^\.\//, '');
    const component =
      entry.component ?? extractComponentFromModule(entry.moduleExports, cfg.id);
    if (!component) {
      continue;
    }

    builtInRegistry.set(cfg.id, {
      definition: {
        id: cfg.id,
        name: cfg.name,
        description: cfg.description,
        category: cfg.category,
        defaultDurationInFrames: cfg.defaultDurationInFrames,
        componentPath: `src/motions/built-in/${entry.folder}/${cleanComponentRel}`,
        configSchema: cfg.configSchema,
        assets: cfg.assets,
        isBuiltIn: true,
        hasAudio: cfg.hasAudio ?? false,
      },
      component,
    });
  }
}

initializeBuiltInRegistry();

export function listBuiltInMotions(): MotionDefinition[] {
  return Array.from(builtInRegistry.values()).map((entry) => entry.definition);
}

export function getBuiltInMotion(id: string): MotionDefinition | undefined {
  return builtInRegistry.get(id)?.definition;
}

export function getMotionComponentSync(id: string): MotionComponent | null {
  const builtIn = builtInRegistry.get(id);
  if (builtIn) return builtIn.component;
  return customComponentCache.get(id) ?? null;
}

export async function resolveMotionComponent(
  definition: MotionDefinition,
  forceReload = false,
  assetBaseUrl = '',
): Promise<MotionComponent> {
  const builtIn = builtInRegistry.get(definition.id);
  if (builtIn) {
    return builtIn.component;
  }

  if (!forceReload) {
    const cached = customComponentCache.get(definition.id);
    if (cached) return cached;
  }

  // Load compiled custom TSX ESM module via server bundler without eval/new Function
  const cacheBust = encodeURIComponent(definition.updatedAt ?? String(Date.now()));
  const base = assetBaseUrl.replace(/\/+$/, '');
  const importUrl = `${base}/api/motions/${encodeURIComponent(definition.id)}/bundle.mjs?t=${cacheBust}`;
  const mod = (await import(
    /* @vite-ignore */ /* webpackIgnore: true */ importUrl
  )) as Record<string, unknown>;
  const component = extractComponentFromModule(mod, definition.id);

  if (!component) {
    throw new Error(`Motion "${definition.id}" does not export a valid React component.`);
  }

  customComponentCache.set(definition.id, component);
  return component;
}

export function invalidateCustomMotionCache(id: string): void {
  customComponentCache.delete(id);
}

export async function scanAndListMotions(): Promise<{
  motions: MotionDefinition[];
  invalidFolders: CustomMotionsListResponse['invalidFolders'];
}> {
  const builtIns = listBuiltInMotions();
  try {
    const custom = await fetchCustomMotions();
    return {
      motions: [...builtIns, ...custom.motions],
      invalidFolders: custom.invalidFolders,
    };
  } catch {
    return {
      motions: builtIns,
      invalidFolders: [],
    };
  }
}

export function getMotionById(
  id: string,
  motions: ReadonlyArray<MotionDefinition>,
): MotionDefinition | undefined {
  return motions.find((m) => m.id === id) ?? getBuiltInMotion(id);
}

export function validateMotionConfig(candidate: unknown) {
  return motionConfigJsonSchema.safeParse(candidate);
}
