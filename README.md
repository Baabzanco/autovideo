# AutoVideoGenerator Studio

Foundation workspace for **AutoVideoGenerator Studio** built with React, TypeScript, Vite, Express, and Remotion.

## Prerequisites (Windows)

- **Node.js `^20.19.0` or `>=22.12.0` LTS** (required by Vite 8 / Rolldown; includes `npm`) — download from [nodejs.org](https://nodejs.org/)
- **PowerShell** or **Command Prompt** (Windows Terminal recommended)

## Setup & Commands (Windows)

### 1. Install Dependencies

```powershell
npm install
```

### 2. Run Development Server (Frontend + Backend)

Starts Vite on `http://localhost:3000` and the Express API server on `http://localhost:3001` concurrently, with `/api`, `/projects`, and `/assets` proxied from Vite to Express:

```powershell
npm run dev
```

Verify the backend health endpoint:

```powershell
curl http://localhost:3001/api/health
```

Or via the Vite proxy:

```powershell
curl http://localhost:3000/api/health
```

### 3. Production Build & Start

Type-checks the project, bundles the Vite client (`dist/`), and compiles the Express server (`dist-server/index.js`):

```powershell
npm run build
npm start
```

### 4. Render Video via Remotion CLI

Renders the `StudioComposition` entry in `src/remotion/index.ts` to `out/video.mp4`:

```powershell
npm run render
```

> Note: On first run, Remotion may download a headless browser binary if Chrome/Chromium is not already present on your machine.

## Troubleshooting (Windows): Missing `@rolldown/binding-win32-x64-msvc` or `@esbuild/win32-x64`

If `npm run dev` crashes on the web server (`web`), or the Motion Library skips/fails to import motions with errors such as:

```text
Error: Cannot find native binding. npm has a bug related to optional dependencies
(https://github.com/npm/cli/issues/4828).
cause: Cannot find module '@rolldown/binding-win32-x64-msvc'
```

or:

```text
The package "@esbuild/win32-x64" could not be found, and is needed by esbuild.
```

### Why This Happens

- A `package-lock.json` generated on Linux or macOS omits Windows-specific optional native binaries (a known cross-platform npm bug, [npm/cli#4828](https://github.com/npm/cli/issues/4828)). Running `npm install` against that lockfile can report `up to date` without installing `@rolldown/binding-win32-x64-msvc`, `@esbuild/win32-x64` (used by Motion Library TSX validation/bundling), `@remotion/compositor-win32-x64-msvc`, or `@typescript/typescript-win32-x64`.
- **Do not reuse a `package-lock.json` generated on another OS** on Windows; delete it and regenerate it on Windows instead.
- This project pins Vite 8 / Rolldown / Tailwind / esbuild / TypeScript native binding versions via `optionalDependencies` + `overrides`, enforces `include=optional` in `.npmrc`, and runs `scripts/verify-native-bindings.mjs` automatically on `postinstall` to fail loudly with instructions if any binding is missing.

### Clean Reinstall Workaround (Windows PowerShell)

```powershell
Remove-Item -Recurse -Force node_modules, package-lock.json -ErrorAction SilentlyContinue
npm cache verify
npm install
npm run check:native
```

Or in **Command Prompt (`cmd`)**:

```cmd
if exist node_modules rmdir /s /q node_modules
if exist package-lock.json del /q package-lock.json
npm cache verify
npm install
npm run check:native
```

### Windows Defender / Antivirus Quarantine Check

Native bindings are shipped as compiled `.node` or `.exe` binaries (for example, `rolldown-binding.win32-x64-msvc.node`, `tailwindcss-oxide.win32-x64-msvc.node`, `lightningcss.win32-x64-msvc.node`, and `esbuild.exe`). If Windows Defender or third-party antivirus flags or quarantines one of these files, the package folder may still exist in `node_modules` while the binary itself is missing.

1. Open **Windows Security → Virus & threat protection → Protection history**.
2. Check for any quarantined or blocked `.node` or `.exe` files under this project's `node_modules/` folder and restore/allow them if legitimate.
3. Optionally add the project directory to **Virus & threat protection settings → Exclusions**, then repeat the clean reinstall above.

## Project Structure

- `src/app/` — Root application shell (`App.tsx`)
- `src/components/` — Shared UI components
- `src/features/` — Domain feature modules (`projects`, `editor`, `preview`, `inspector`, `timeline`, `render`)
- `src/motions/` — Reusable motion definitions and animation primitives
- `src/remotion/` — Remotion root (`Root.tsx`) and CLI entry (`index.ts`)
- `src/services/` — Frontend API clients
- `src/hooks/` — Custom React hooks
- `src/store/` — Client state management
- `src/types/` — Shared TypeScript interfaces and schemas
- `src/utils/` — Pure utility helpers
- `src/styles/` — Global Tailwind CSS stylesheet (`globals.css`)
- `server/` — Express backend (`index.ts`, `routes/`, `services/`, `render/`)
- `motions/custom/` — Validated custom motion graphic packages (served at `/motions/custom`)
- `projects/` — Local project workspace files (served statically at `/projects`)
- `public/assets/` — Shared media assets (served statically at `/public/assets` and `/assets`)

## Motion Graphics & Security Boundary

Built-in motion graphics live in `src/motions/built-in/<MotionId>/` (`index.tsx`, `config.json`, `README.md`, and optional `assets/`). Custom motion packages are stored in `motions/custom/<MotionId>/` and can be imported as:

1. **Package folder** containing `config.json`, `index.tsx` (or `componentPath`), optional `README.md`, and optional `assets/`
2. **ZIP archive (`.zip`)** containing the same package structure
3. **Single `.tsx` file** (wrapped into a validated package with generated `config.json`)

### Security Boundary (Trusted Local Developer Code)

Custom TSX motion components are executed directly inside the React/Remotion runtime so they have full frame-based animation capabilities. Accordingly:

- **Trust Model**: Imported `.tsx` motion graphics are treated as **trusted local developer code**. Do not import untrusted third-party `.tsx` files or `.zip` packages from unknown sources.
- **No `eval` / Dynamic Code Strings**: The studio never executes motion strings via `eval()` or `new Function()`. Custom motions are served as real ESM/TSX modules through Vite's module pipeline.
- **Strict Package Validation**: Copying a loose `.tsx` file directly into `motions/custom/` does **not** auto-register it. Every package must pass directory-structure validation, Zod `config.json` schema validation, `esbuild` TSX syntax + React export validation, and relative path confinement checks (blocking `..` traversal and Zip-Slip paths).

