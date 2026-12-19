import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import AdmZip from 'adm-zip';
import esbuild from 'esbuild';
import {
  motionConfigJsonSchema,
  type MotionConfigField,
  type MotionDefinition,
} from '../../src/types/motion';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

export const MOTIONS_ROOT_DIR = path.resolve(ROOT_DIR, 'motions');
export const CUSTOM_MOTIONS_DIR = path.resolve(MOTIONS_ROOT_DIR, 'custom');
export const BUILTIN_MOTIONS_DIR = path.resolve(ROOT_DIR, 'src', 'motions', 'built-in');

const MOTION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export function sanitizeMotionId(raw: unknown): string {
  if (typeof raw !== 'string' || !MOTION_ID_PATTERN.test(raw.trim())) {
    throw new Error('Invalid motion id. Use 1-64 alphanumeric, dash, or underscore characters.');
  }
  return raw.trim();
}

export function resolveCustomMotionDir(rawId: unknown): {id: string; motionDir: string} {
  const id = sanitizeMotionId(rawId);
  const motionDir = path.resolve(CUSTOM_MOTIONS_DIR, id);
  if (!motionDir.startsWith(CUSTOM_MOTIONS_DIR + path.sep)) {
    throw new Error('Resolved motion path escapes motions/custom directory.');
  }
  return {id, motionDir};
}

export interface TsxValidationResult {
  valid: boolean;
  error?: string;
  line?: number;
  column?: number;
  hasComponentExport: boolean;
}

function detectComponentExport(code: string): boolean {
  const hasDefaultExport = /export\s+default\b/.test(code);
  const hasNamedComponentExport =
    /export\s+(?:const|function|class)\s+[A-Z][A-Za-z0-9_]*\b/.test(code);
  return hasDefaultExport || hasNamedComponentExport;
}

export async function validateTsxMotionCode(code: string): Promise<TsxValidationResult> {
  if (typeof code !== 'string' || code.trim() === '') {
    return {
      valid: false,
      error: 'Motion TSX code cannot be empty.',
      hasComponentExport: false,
    };
  }

  try {
    await esbuild.transform(code, {
      loader: 'tsx',
      jsx: 'automatic',
      format: 'esm',
      target: 'es2022',
    });
  } catch (err) {
    const failure = err as {
      errors?: Array<{text?: string; location?: {line?: number; column?: number} | null}>;
      message?: string;
    };
    const first = failure.errors?.[0];
    return {
      valid: false,
      error: first?.text ?? failure.message ?? 'TSX syntax error.',
      line: first?.location?.line,
      column: first?.location?.column,
      hasComponentExport: false,
    };
  }

  const hasComponentExport = detectComponentExport(code);
  if (!hasComponentExport) {
    return {
      valid: false,
      error: 'Motion TSX must export a default or PascalCase React component.',
      hasComponentExport: false,
    };
  }

  return {
    valid: true,
    hasComponentExport: true,
  };
}

export async function validateMotionDirectory(
  folderDir: string,
  expectedId?: string,
): Promise<MotionDefinition> {
  const configPath = path.resolve(folderDir, 'config.json');
  if (!configPath.startsWith(folderDir + path.sep) || !fs.existsSync(configPath)) {
    throw new Error('Missing required config.json in motion package.');
  }

  const rawConfig = await fsp.readFile(configPath, 'utf-8');
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawConfig);
  } catch {
    throw new Error('config.json contains invalid JSON.');
  }

  const parsedConfig = motionConfigJsonSchema.safeParse(parsedJson);
  if (!parsedConfig.success) {
    const msg = parsedConfig.error.issues[0]?.message ?? 'Invalid config.json schema.';
    throw new Error(msg);
  }

  const cfg = parsedConfig.data;
  if (expectedId && cfg.id !== expectedId) {
    throw new Error(`Folder name "${expectedId}" must match config.json id "${cfg.id}".`);
  }

  const componentFile = path.resolve(folderDir, cfg.componentPath);
  if (!componentFile.startsWith(folderDir + path.sep) || !fs.existsSync(componentFile)) {
    throw new Error(`Missing main TSX component "${cfg.componentPath}".`);
  }

  const tsxSource = await fsp.readFile(componentFile, 'utf-8');
  const tsxValidation = await validateTsxMotionCode(tsxSource);
  if (!tsxValidation.valid) {
    throw new Error(tsxValidation.error ?? 'Invalid TSX component.');
  }

  const assets = cfg.assets ?? [];
  for (const relAsset of assets) {
    if (relAsset.includes('\0') || relAsset.includes('..') || path.isAbsolute(relAsset)) {
      throw new Error(`Invalid asset path "${relAsset}".`);
    }
    const resolvedAsset = path.resolve(folderDir, relAsset);
    if (!resolvedAsset.startsWith(folderDir + path.sep) || !fs.existsSync(resolvedAsset)) {
      throw new Error(`Declared asset "${relAsset}" does not exist.`);
    }
  }

  const stats = await fsp.stat(componentFile);
  const cleanRelComponent = cfg.componentPath.replace(/\\/g, '/').replace(/^\.\//, '');

  return {
    id: cfg.id,
    name: cfg.name,
    description: cfg.description,
    category: cfg.category,
    defaultDurationInFrames: cfg.defaultDurationInFrames,
    componentPath: `/motions/custom/${encodeURIComponent(cfg.id)}/${cleanRelComponent}`,
    configSchema: cfg.configSchema,
    assets,
    isBuiltIn: false,
    hasAudio: cfg.hasAudio ?? false,
    updatedAt: stats.mtime.toISOString(),
  };
}

export interface ScanCustomMotionsResult {
  motions: MotionDefinition[];
  invalidFolders: Array<{folder: string; reason: string}>;
}

export async function scanCustomMotions(): Promise<ScanCustomMotionsResult> {
  fs.mkdirSync(CUSTOM_MOTIONS_DIR, {recursive: true});
  const entries = await fsp.readdir(CUSTOM_MOTIONS_DIR, {withFileTypes: true});

  const motions: MotionDefinition[] = [];
  const invalidFolders: Array<{folder: string; reason: string}> = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      // Loose TSX files dropped in motions/custom/ are NOT auto-registered without structure + validation
      invalidFolders.push({
        folder: entry.name,
        reason: 'Ignored loose file: motion packages must be validated folders with config.json and index.tsx.',
      });
      continue;
    }

    const folderPath = path.resolve(CUSTOM_MOTIONS_DIR, entry.name);
    if (!folderPath.startsWith(CUSTOM_MOTIONS_DIR + path.sep)) continue;

    try {
      const def = await validateMotionDirectory(folderPath, entry.name);
      motions.push(def);
    } catch (err) {
      invalidFolders.push({
        folder: entry.name,
        reason: err instanceof Error ? err.message : 'Validation failed.',
      });
    }
  }

  return {motions, invalidFolders};
}

export interface SingleTsxImportOptions {
  id?: string;
  name?: string;
  description?: string;
  category?: string;
  defaultDurationInFrames?: number;
  configSchema?: MotionConfigField[];
  code: string;
  filename?: string;
}

export async function importSingleTsxMotion(
  options: SingleTsxImportOptions,
): Promise<MotionDefinition> {
  const tsxCheck = await validateTsxMotionCode(options.code);
  if (!tsxCheck.valid) {
    throw new Error(tsxCheck.error ?? 'TSX validation failed.');
  }

  const rawStem = options.filename
    ? path.basename(options.filename, path.extname(options.filename))
    : 'CustomMotion';
  const normalizedId = sanitizeMotionId(
    (options.id ?? rawStem).replace(/[^a-zA-Z0-9_-]+/g, '_'),
  );

  const configCandidate = {
    id: normalizedId,
    name: options.name?.trim() || normalizedId,
    description: options.description?.trim() || 'Imported custom TSX motion.',
    category: options.category?.trim() || 'Custom',
    defaultDurationInFrames: options.defaultDurationInFrames ?? 90,
    componentPath: 'index.tsx',
    configSchema: options.configSchema ?? [],
  };

  const parsedConfig = motionConfigJsonSchema.safeParse(configCandidate);
  if (!parsedConfig.success) {
    throw new Error(parsedConfig.error.issues[0]?.message ?? 'Invalid motion config.');
  }

  const {motionDir} = resolveCustomMotionDir(normalizedId);
  fs.mkdirSync(motionDir, {recursive: true});

  await fsp.writeFile(path.resolve(motionDir, 'index.tsx'), options.code, 'utf-8');
  await fsp.writeFile(
    path.resolve(motionDir, 'config.json'),
    JSON.stringify(parsedConfig.data, null, 2),
    'utf-8',
  );

  return validateMotionDirectory(motionDir, normalizedId);
}

export interface UploadedRelativeFile {
  relativePath: string;
  tempPath: string;
}

function normalizeRelativeZipOrFolderPath(rawPath: string): string {
  const clean = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('\0') || clean.split('/').some((seg) => seg === '..')) {
    throw new Error(`Unsafe relative path in motion package: "${rawPath}"`);
  }
  return clean;
}

function stripSingleRootWrapper(paths: string[]): string[] {
  if (paths.length === 0) return paths;
  const firstSegments = paths.map((p) => p.split('/')[0]);
  const allHaveSlash = paths.every((p) => p.includes('/'));
  const singleRoot = allHaveSlash && firstSegments.every((seg) => seg === firstSegments[0]);
  if (!singleRoot) return paths;
  const prefixLen = firstSegments[0].length + 1;
  return paths.map((p) => p.slice(prefixLen));
}

export async function importFolderFilesMotion(
  files: UploadedRelativeFile[],
): Promise<MotionDefinition> {
  if (files.length === 0) {
    throw new Error('No files provided in motion folder.');
  }

  const normalized = files.map((f) => normalizeRelativeZipOrFolderPath(f.relativePath));
  const stripped = stripSingleRootWrapper(normalized);

  const stagingDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'avg-motion-stage-'));
  try {
    for (let i = 0; i < files.length; i += 1) {
      const rel = stripped[i];
      if (!rel) continue;
      const dest = path.resolve(stagingDir, rel);
      if (!dest.startsWith(stagingDir + path.sep)) {
        throw new Error(`Path escapes staging directory: "${rel}"`);
      }
      fs.mkdirSync(path.dirname(dest), {recursive: true});
      await fsp.copyFile(files[i].tempPath, dest);
    }

    const validated = await validateMotionDirectory(stagingDir);
    const {motionDir} = resolveCustomMotionDir(validated.id);
    await fsp.rm(motionDir, {recursive: true, force: true});
    fs.mkdirSync(CUSTOM_MOTIONS_DIR, {recursive: true});
    await fsp.cp(stagingDir, motionDir, {recursive: true});

    return validateMotionDirectory(motionDir, validated.id);
  } finally {
    await fsp.rm(stagingDir, {recursive: true, force: true}).catch(() => undefined);
  }
}

export async function importZipMotionPackage(zipFilePath: string): Promise<MotionDefinition> {
  const zip = new AdmZip(zipFilePath);
  const entries = zip.getEntries().filter((entry) => !entry.isDirectory);
  if (entries.length === 0) {
    throw new Error('Motion ZIP archive is empty.');
  }

  const normalizedNames = entries.map((entry) =>
    normalizeRelativeZipOrFolderPath(entry.entryName),
  );
  const strippedNames = stripSingleRootWrapper(normalizedNames);

  const stagingDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'avg-motion-zip-'));
  try {
    for (let i = 0; i < entries.length; i += 1) {
      const rel = strippedNames[i];
      if (!rel) continue;
      const dest = path.resolve(stagingDir, rel);
      if (!dest.startsWith(stagingDir + path.sep)) {
        throw new Error(`Blocked unsafe ZIP entry path: "${entries[i].entryName}"`);
      }
      fs.mkdirSync(path.dirname(dest), {recursive: true});
      await fsp.writeFile(dest, entries[i].getData());
    }

    const validated = await validateMotionDirectory(stagingDir);
    const {motionDir} = resolveCustomMotionDir(validated.id);
    await fsp.rm(motionDir, {recursive: true, force: true});
    fs.mkdirSync(CUSTOM_MOTIONS_DIR, {recursive: true});
    await fsp.cp(stagingDir, motionDir, {recursive: true});

    return validateMotionDirectory(motionDir, validated.id);
  } finally {
    await fsp.rm(stagingDir, {recursive: true, force: true}).catch(() => undefined);
  }
}

export async function readMotionSourceCode(
  rawId: string,
): Promise<{id: string; code: string; isBuiltIn: boolean; config: unknown}> {
  const id = sanitizeMotionId(rawId);

  const customDir = path.resolve(CUSTOM_MOTIONS_DIR, id);
  if (customDir.startsWith(CUSTOM_MOTIONS_DIR + path.sep) && fs.existsSync(customDir)) {
    await validateMotionDirectory(customDir, id);
    const configRaw = await fsp.readFile(path.resolve(customDir, 'config.json'), 'utf-8');
    const parsedConfig = motionConfigJsonSchema.parse(JSON.parse(configRaw));
    const tsxPath = path.resolve(customDir, parsedConfig.componentPath);
    if (!tsxPath.startsWith(customDir + path.sep)) {
      throw new Error('Resolved componentPath escapes custom motion directory.');
    }
    const code = await fsp.readFile(tsxPath, 'utf-8');
    return {id, code, isBuiltIn: false, config: parsedConfig};
  }

  const builtInDir = path.resolve(BUILTIN_MOTIONS_DIR, id);
  if (builtInDir.startsWith(BUILTIN_MOTIONS_DIR + path.sep) && fs.existsSync(builtInDir)) {
    const configRaw = await fsp.readFile(path.resolve(builtInDir, 'config.json'), 'utf-8');
    const parsedConfig = motionConfigJsonSchema.parse(JSON.parse(configRaw));
    const tsxPath = path.resolve(builtInDir, parsedConfig.componentPath);
    if (!tsxPath.startsWith(builtInDir + path.sep)) {
      throw new Error('Resolved componentPath escapes built-in motion directory.');
    }
    const code = await fsp.readFile(tsxPath, 'utf-8');
    return {id, code, isBuiltIn: true, config: parsedConfig};
  }

  throw new Error(`Motion "${id}" not found.`);
}

export async function saveCustomMotionSourceCode(
  rawId: string,
  code: string,
): Promise<MotionDefinition> {
  const {id, motionDir} = resolveCustomMotionDir(rawId);
  if (!fs.existsSync(motionDir)) {
    throw new Error(`Custom motion "${id}" not found.`);
  }

  const tsxCheck = await validateTsxMotionCode(code);
  if (!tsxCheck.valid) {
    throw new Error(tsxCheck.error ?? 'TSX syntax validation failed.');
  }

  const configRaw = await fsp.readFile(path.resolve(motionDir, 'config.json'), 'utf-8');
  const parsedConfig = motionConfigJsonSchema.parse(JSON.parse(configRaw));
  const tsxPath = path.resolve(motionDir, parsedConfig.componentPath);
  if (!tsxPath.startsWith(motionDir + path.sep)) {
    throw new Error('Resolved componentPath escapes custom motion directory.');
  }

  await fsp.writeFile(tsxPath, code, 'utf-8');
  return validateMotionDirectory(motionDir, id);
}

export async function deleteCustomMotion(rawId: string): Promise<void> {
  const {id, motionDir} = resolveCustomMotionDir(rawId);
  if (!fs.existsSync(motionDir)) {
    throw new Error(`Custom motion "${id}" not found.`);
  }
  await fsp.rm(motionDir, {recursive: true, force: true});
}

let cachedRuntimeShims: Record<'react' | 'jsxRuntime' | 'remotion', string> | null = null;

async function getRuntimeShims(): Promise<Record<'react' | 'jsxRuntime' | 'remotion', string>> {
  if (cachedRuntimeShims) return cachedRuntimeShims;

  const buildShim = (key: 'react' | 'jsxRuntime' | 'remotion', mod: Record<string, unknown>) => {
    const names = Object.keys(mod).filter(
      (name) =>
        /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) &&
        name !== 'default' &&
        name !== 'module.exports',
    );
    const exportStatements =
      names.length > 0 ? `export const { ${names.join(', ')} } = rt;` : '';
    return `const rt = globalThis.__STUDIO_MOTION_RUNTIME__?.${key};
if (!rt) { throw new Error('Studio motion runtime is not initialized.'); }
export default rt;
${exportStatements}
`;
  };

  const [reactMod, jsxMod, remotionMod] = await Promise.all([
    import('react') as Promise<Record<string, unknown>>,
    import('react/jsx-runtime') as Promise<Record<string, unknown>>,
    import('remotion') as Promise<Record<string, unknown>>,
  ]);

  cachedRuntimeShims = {
    react: buildShim('react', reactMod),
    jsxRuntime: buildShim('jsxRuntime', {
      jsx: jsxMod.jsx,
      jsxs: jsxMod.jsxs,
      jsxDEV: jsxMod.jsx ?? jsxMod.jsxs,
      Fragment: jsxMod.Fragment,
    }),
    remotion: buildShim('remotion', remotionMod),
  };

  return cachedRuntimeShims;
}

export async function compileCustomMotionBundle(rawId: string): Promise<string> {
  const {id, motionDir} = resolveCustomMotionDir(rawId);
  if (!fs.existsSync(motionDir)) {
    throw new Error(`Custom motion "${id}" not found.`);
  }

  const def = await validateMotionDirectory(motionDir, id);
  const relEntry = def.componentPath.replace(`/motions/custom/${encodeURIComponent(id)}/`, '');
  const entryFile = path.resolve(motionDir, relEntry);
  if (!entryFile.startsWith(motionDir + path.sep) || !fs.existsSync(entryFile)) {
    throw new Error(`Motion entrypoint not found for "${id}".`);
  }

  const shims = await getRuntimeShims();

  const runtimePlugin: esbuild.Plugin = {
    name: 'studio-motion-runtime-shim',
    setup(build) {
      build.onResolve(
        {filter: /^(react|react\/jsx-runtime|react\/jsx-dev-runtime|remotion)$/},
        (args) => ({
          path: args.path,
          namespace: 'studio-runtime-shim',
        }),
      );
      build.onLoad({filter: /.*/, namespace: 'studio-runtime-shim'}, (args) => {
        const contents =
          args.path === 'remotion'
            ? shims.remotion
            : args.path.startsWith('react/jsx')
              ? shims.jsxRuntime
              : shims.react;
        return {
          contents,
          loader: 'js',
        };
      });
    },
  };

  const result = await esbuild.build({
    entryPoints: [entryFile],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    plugins: [runtimePlugin],
    loader: {
      '.wav': 'dataurl',
      '.mp3': 'dataurl',
      '.m4a': 'dataurl',
      '.aac': 'dataurl',
      '.png': 'dataurl',
      '.jpg': 'dataurl',
      '.jpeg': 'dataurl',
      '.webp': 'dataurl',
      '.gif': 'dataurl',
      '.svg': 'dataurl',
    },
  });

  const outFile = result.outputFiles?.[0];
  if (!outFile) {
    throw new Error(`Failed to bundle custom motion "${id}".`);
  }
  return outFile.text;
}
