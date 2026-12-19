import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const requireFromRoot = createRequire(import.meta.url);

function isGlibcLinux() {
  if (process.platform !== 'linux') return false;
  try {
    const header = process.report?.getReport?.()?.header;
    return Boolean(header && header.glibcVersionRuntime);
  } catch {
    return true;
  }
}

function getPlatformTargets() {
  const {platform, arch} = process;

  if (platform === 'win32' && arch === 'x64') {
    return {
      label: 'win32-x64',
      checks: [
        {
          parent: 'rolldown',
          candidates: ['@rolldown/binding-win32-x64-msvc'],
          checkVersionMatch: true,
        },
        {
          parent: '@tailwindcss/oxide',
          candidates: ['@tailwindcss/oxide-win32-x64-msvc'],
          checkVersionMatch: false,
        },
        {
          parent: 'lightningcss',
          candidates: ['lightningcss-win32-x64-msvc'],
          checkVersionMatch: false,
        },
        {
          parent: 'esbuild',
          candidates: ['@esbuild/win32-x64'],
          binaryRelativePath: 'esbuild.exe',
          checkVersionMatch: true,
        },
        {
          parent: 'typescript',
          candidates: ['@typescript/typescript-win32-x64'],
          checkVersionMatch: true,
        },
        {
          parent: '@remotion/renderer',
          candidates: ['@remotion/compositor-win32-x64-msvc'],
          checkVersionMatch: false,
        },
      ],
    };
  }

  if (platform === 'win32' && arch === 'arm64') {
    return {
      label: 'win32-arm64',
      checks: [
        {
          parent: 'rolldown',
          candidates: ['@rolldown/binding-win32-arm64-msvc'],
          checkVersionMatch: true,
        },
        {
          parent: '@tailwindcss/oxide',
          candidates: ['@tailwindcss/oxide-win32-arm64-msvc'],
          checkVersionMatch: false,
        },
        {
          parent: 'lightningcss',
          candidates: ['lightningcss-win32-arm64-msvc'],
          checkVersionMatch: false,
        },
        {
          parent: 'esbuild',
          candidates: ['@esbuild/win32-arm64'],
          binaryRelativePath: 'esbuild.exe',
          checkVersionMatch: true,
        },
      ],
    };
  }

  if (platform === 'linux' && arch === 'x64') {
    const libc = isGlibcLinux() ? 'gnu' : 'musl';
    return {
      label: `linux-x64-${libc}`,
      checks: [
        {
          parent: 'rolldown',
          candidates: [
            `@rolldown/binding-linux-x64-${libc}`,
            '@rolldown/binding-linux-x64-gnu',
            '@rolldown/binding-linux-x64-musl',
          ],
          checkVersionMatch: true,
        },
        {
          parent: '@tailwindcss/oxide',
          candidates: [
            `@tailwindcss/oxide-linux-x64-${libc}`,
            '@tailwindcss/oxide-linux-x64-gnu',
            '@tailwindcss/oxide-linux-x64-musl',
          ],
          checkVersionMatch: false,
        },
        {
          parent: 'lightningcss',
          candidates: [
            `lightningcss-linux-x64-${libc}`,
            'lightningcss-linux-x64-gnu',
            'lightningcss-linux-x64-musl',
          ],
          checkVersionMatch: false,
        },
        {
          parent: 'esbuild',
          candidates: ['@esbuild/linux-x64'],
          binaryRelativePath: path.join('bin', 'esbuild'),
          checkVersionMatch: true,
        },
        {
          parent: 'typescript',
          candidates: ['@typescript/typescript-linux-x64'],
          checkVersionMatch: true,
        },
        {
          parent: '@remotion/renderer',
          candidates: [
            `@remotion/compositor-linux-x64-${libc}`,
            '@remotion/compositor-linux-x64-gnu',
            '@remotion/compositor-linux-x64-musl',
          ],
          checkVersionMatch: false,
        },
      ],
    };
  }

  if (platform === 'linux' && arch === 'arm64') {
    const libc = isGlibcLinux() ? 'gnu' : 'musl';
    return {
      label: `linux-arm64-${libc}`,
      checks: [
        {
          parent: 'rolldown',
          candidates: [
            `@rolldown/binding-linux-arm64-${libc}`,
            '@rolldown/binding-linux-arm64-gnu',
            '@rolldown/binding-linux-arm64-musl',
          ],
          checkVersionMatch: true,
        },
        {
          parent: '@tailwindcss/oxide',
          candidates: [
            `@tailwindcss/oxide-linux-arm64-${libc}`,
            '@tailwindcss/oxide-linux-arm64-gnu',
            '@tailwindcss/oxide-linux-arm64-musl',
          ],
          checkVersionMatch: false,
        },
        {
          parent: 'lightningcss',
          candidates: [
            `lightningcss-linux-arm64-${libc}`,
            'lightningcss-linux-arm64-gnu',
            'lightningcss-linux-arm64-musl',
          ],
          checkVersionMatch: false,
        },
        {
          parent: 'esbuild',
          candidates: ['@esbuild/linux-arm64'],
          binaryRelativePath: path.join('bin', 'esbuild'),
          checkVersionMatch: true,
        },
      ],
    };
  }

  if (platform === 'darwin' && (arch === 'arm64' || arch === 'x64')) {
    return {
      label: `darwin-${arch}`,
      checks: [
        {
          parent: 'rolldown',
          candidates: [`@rolldown/binding-darwin-${arch}`],
          checkVersionMatch: true,
        },
        {
          parent: '@tailwindcss/oxide',
          candidates: [`@tailwindcss/oxide-darwin-${arch}`],
          checkVersionMatch: false,
        },
        {
          parent: 'lightningcss',
          candidates: [`lightningcss-darwin-${arch}`],
          checkVersionMatch: false,
        },
        {
          parent: 'esbuild',
          candidates: [`@esbuild/darwin-${arch}`],
          binaryRelativePath: path.join('bin', 'esbuild'),
          checkVersionMatch: true,
        },
      ],
    };
  }

  return null;
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function resolvePackageDir(pkgName, parentPkgName) {
  const tryResolvers = [];

  if (parentPkgName) {
    try {
      const parentPkgPath = requireFromRoot.resolve(`${parentPkgName}/package.json`);
      tryResolvers.push(createRequire(parentPkgPath));
    } catch {
      try {
        const vitePkgPath = requireFromRoot.resolve('vite/package.json');
        const requireFromVite = createRequire(vitePkgPath);
        const nestedParent = requireFromVite.resolve(`${parentPkgName}/package.json`);
        tryResolvers.push(createRequire(nestedParent));
      } catch {
        // Ignore if not resolvable via vite
      }
      try {
        const twPkgPath = requireFromRoot.resolve('@tailwindcss/vite/package.json');
        const requireFromTw = createRequire(twPkgPath);
        const nestedParent = requireFromTw.resolve(`${parentPkgName}/package.json`);
        tryResolvers.push(createRequire(nestedParent));
      } catch {
        // Ignore if not resolvable via @tailwindcss/vite
      }
    }
  }

  tryResolvers.push(requireFromRoot);

  for (const resolver of tryResolvers) {
    try {
      const pkgJsonPath = resolver.resolve(`${pkgName}/package.json`);
      return {
        pkgDir: path.dirname(pkgJsonPath),
        pkgJsonPath,
        pkgJson: readJson(pkgJsonPath),
      };
    } catch {
      // Continue trying next resolver
    }
  }

  const directPkgJson = path.join(rootDir, 'node_modules', ...pkgName.split('/'), 'package.json');
  if (existsSync(directPkgJson)) {
    return {
      pkgDir: path.dirname(directPkgJson),
      pkgJsonPath: directPkgJson,
      pkgJson: readJson(directPkgJson),
    };
  }

  return null;
}

function getParentVersion(parentPkgName) {
  const resolved = resolvePackageDir(parentPkgName, null) || resolvePackageDir(parentPkgName, 'vite');
  return resolved?.pkgJson?.version ?? null;
}

const target = getPlatformTargets();
if (!target) {
  process.exit(0);
}

const issues = [];

for (const check of target.checks) {
  let matched = null;
  for (const candidate of check.candidates) {
    const resolved = resolvePackageDir(candidate, check.parent);
    if (resolved) {
      matched = {name: candidate, ...resolved};
      break;
    }
  }

  if (!matched) {
    issues.push(
      `Missing native binding for "${check.parent}": expected ${check.candidates[0]}.`,
    );
    continue;
  }

  const expectedRelBinary = check.binaryRelativePath ?? matched.pkgJson.main;
  if (expectedRelBinary) {
    const binaryPath = path.join(matched.pkgDir, expectedRelBinary);
    if (!existsSync(binaryPath)) {
      issues.push(
        `Native binary missing on disk for "${matched.name}": expected ${binaryPath} (possibly quarantined by antivirus / Windows Defender).`,
      );
      continue;
    }
  }

  if (check.checkVersionMatch) {
    const parentVersion = getParentVersion(check.parent);
    if (parentVersion && matched.pkgJson.version !== parentVersion) {
      issues.push(
        `Version mismatch for "${check.parent}" (${parentVersion}) vs "${matched.name}" (${matched.pkgJson.version}).`,
      );
    }
  }
}

if (issues.length > 0) {
  console.error('');
  console.error(`[verify-native-bindings] Failed for platform ${target.label}:`);
  for (const issue of issues) {
    console.error(`  - ${issue}`);
  }
  console.error('');
  console.error(
    'This is typically caused by npm optional-dependency bug (https://github.com/npm/cli/issues/4828),',
  );
  console.error(
    'a package-lock.json generated on another OS, or antivirus quarantining .node / .exe binaries.',
  );
  console.error('');
  if (process.platform === 'win32') {
    console.error('Fix on Windows (PowerShell):');
    console.error('  Remove-Item -Recurse -Force node_modules, package-lock.json -ErrorAction SilentlyContinue');
    console.error('  npm cache verify');
    console.error('  npm install');
    console.error('');
    console.error('If the issue persists, check Windows Security > Virus & threat protection > Protection history');
    console.error('to ensure no .node or esbuild.exe files under node_modules were quarantined by Windows Defender.');
  } else {
    console.error('Fix:');
    console.error('  rm -rf node_modules package-lock.json && npm cache verify && npm install');
  }
  console.error('');
  process.exit(1);
}

console.log(`[verify-native-bindings] OK (${target.label})`);
