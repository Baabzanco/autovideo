# AutoVideoGenerator Studio

A full-stack timeline video composition and motion graphics studio powered by React, TypeScript, Vite, Express, and Remotion (`@remotion/player` + `@remotion/renderer`).

## Architecture & Key Directories

- `src/app/` — Application shell, panel orchestration, and modal workflows
- `src/components/layout/` — Top toolbar, resizable workspace panels, preview player, inspector, and multi-track timeline
- `src/features/` — Feature modules (`project-settings`, `media-library`, `image-animation`, `motion-library`, `projects`, `render`)
- `src/motions/built-in/` — 10 built-in frame-driven Remotion motion graphics + JSON schemas
- `src/remotion/` — Shared `StudioComposition` (`MainComposition`), `AnimatedImage`, `MotionRenderer`, and `AudioLayer` used identically by preview and server rendering
- `src/services/` — Frontend API clients, timeline JSON parser, Smart Motion distributor, and Motion Registry
- `src/store/` — Canonical frame-based project, track, clip, playback, and dirty-state store
- `server/routes/` & `server/services/` — Express REST APIs for media import/ffprobe/waveforms, custom motion import/esbuild bundling, project CRUD, and rendering
- `server/render/` — `@remotion/renderer` bundle & background job pipeline with SSE progress and pre-render validation
- `tests/` — Vitest unit, integration, and end-to-end test suites

## Features Implemented

1. **Project Settings Engine**: Resolution presets (1080p, 720p, 9:16 Vertical, 1:1 Square, 4K UHD, Custom with aspect-ratio lock), FPS options (`24`, `25`, `30`, `50`, `60`), duration policy (`fixed` vs `fit-content`), background color/image, output format (`mp4`, `mov`, `webm`), quality presets (`draft`, `standard`, `high`, `lossless`), and audio sample rate.
2. **Media Library Engine**: File/folder import and drag-and-drop into `projects/<id>/assets/`, `ffprobe` dimension/duration/codec extraction, `ffmpeg` PCM waveform peak extraction, search/type filtering, and deletion with timeline reference safety.
3. **Image Animation Engine**: Frame-interpolated (`interpolate`) animations (`static`, `zoomIn`, `zoomOut`, `panLeft`, `panRight`, `panUp`, `panDown`, `custom`), fit modes (`cover`, `contain`, `stretch`, `custom`), JSON timeline import (`seconds` converted to canonical integer frames), and Smart Motion distribution.
4. **Motion Graphics Engine**: Built-in library (10 components including `AnimatedCounter`, `CommentAnimation`, `FollowAnimation`, `ImageCarousel`, `LikeAnimation`, `LogoReveal`, `LowerThird`, `NotificationBell` with synced SFX, `SubscribeButton`, `TextReveal`), custom TSX/folder/ZIP package import compiled via `esbuild`, dynamic schema-driven inspector forms, Monaco-backed code editor, and standalone motion preview.
5. **Multi-Track Timeline & Audio Engine**: Independent `image`, `video`, `motion`, `narration`, `backgroundMusic`, and `sfx` tracks; half-open integer frame clips `[startFrame, endFrame)`; pixel-exact zoom math; snap-to-frames; drag/move/edge-resize/duplicate/delete; real waveform rendering; per-clip volume, mute, trim offset, and frame-based fade-in/fade-out interpolation.
6. **Preview & Rendering Engine**: Unified `StudioComposition` rendered in `@remotion/player` and `@remotion/renderer` (`renderMedia`/`renderStill`); full or range render; pre-render validation checking disk assets, custom motions, clip timing, and audio trim/fades; background job queue with SSE progress events, cancellation, custom output folder selection, and download endpoint.
7. **Project Management Engine**: Versioned `project.json` schema (`schemaVersion: 1`) validated with Zod; New, Open, Save, Save As, Duplicate, Close, and Delete operations; missing asset and missing custom motion detection with non-silent warnings on reopen.

## Features Tested & Verification Results

All automated checks were executed after the final code changes:

- **Test Suite (`npm test` -> `vitest run`)**: **5 test files passed (5), 18 tests passed (18)** in 24.75s:
  - `tests/unit/timing-and-duration.test.ts` (**7 tests passed**): seconds/frames conversion, timecode formatting, half-open frame range validation, `fixed` vs `fit-content` duration policies, and exact 3-frame `[100, 103)` boundary check.
  - `tests/unit/validation-and-motion.test.ts` (**4 tests passed**): pre-render validation errors (missing files, invalid ranges, missing custom motions, zero-duration projects), JSON timeline import + Smart Motion distribution, custom motion config normalization, and 10 built-in motion configs.
  - `tests/unit/project-serialization.test.ts` (**2 tests passed**): Zod round-trip serialization (`v1`) and rejection of unsupported schemas or invalid clip intervals.
  - `tests/integration/studio-integration.test.ts` (**4 tests passed**): media import with `ffprobe` + real `ffmpeg` waveform peaks, custom motion registration & rejection of invalid motion packages, `@remotion/renderer` `renderStill` motion preview verification with synced SFX props, and project save/open/duplicate + missing asset/motion warnings.
  - `tests/e2e/studio-e2e.test.ts` (**1 test passed**): end-to-end flow with 3 images + 1 narration + 1 background music + 1 custom compiled TSX motion + 1 `NotificationBell` motion SFX clip (`[100, 103)` at 30fps = exact 3 frames, 120-frame / 4.000s total duration), save/reopen verification, full `@remotion/renderer` MP4 encode, and `ffprobe` verification (`h264` + `aac` streams, `120` frames, `4.000000s`).
- **CLI Render (`npm run render`)**: Rendered `StudioComposition` (900/900 frames, 1920x1080 @ 30fps, 30.000s) to `out/video.mp4` (`77,504` bytes), verified via `ffprobe` (`h264`).
- **Build & Typecheck**: `tsc --noEmit`, `vite build`, and server `esbuild` bundle all pass cleanly.

## Known Limitations & Remaining Issues

- **Custom TSX Motion Trust Boundary**: Imported custom TSX motions are intended for trusted local developer code; bundles execute inside the Remotion browser/headless composition runtime and are validated structurally and path-confined on the server, not sandboxed in an untrusted VM.
- **System Binaries Required for Full Media & Render Capabilities**: Metadata inspection (`ffprobe`), audio waveform generation (`ffmpeg`), and MP4/MOV/WebM encoding (`@remotion/renderer` + Chromium headless shell) rely on local binaries being available on the host. When `ffmpeg`/`ffprobe` are unavailable, media import falls back gracefully without waveform peaks.
- **In-Memory Render Queue**: Active and completed render job history is kept in server memory and resets when the Express server restarts (rendered output files remain on disk in the chosen output directory).
- **Container / Memory Sensitivity for Concurrent Renders**: Running multiple headless Chromium render processes in parallel can exceed tight container memory limits; Vitest executes integration/E2E files sequentially (`fileParallelism: false`) and the studio UI tracks one active render job per request flow.
