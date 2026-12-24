import {create} from 'zustand';
import {
  applySmartMotion,
  createImageClip,
  normalizeMotionEasing,
  parseImageTimelineJson,
  pickRandomImageMotion,
  sortMediaAssetsNaturally,
  validateImageClips,
  type CreateImageClipInput,
  type ParseImageTimelineResult,
} from '../services/imageTimeline';
import {
  createMediaFolderApi,
  deleteMediaAsset,
  deleteMediaFolderApi,
  fetchMediaAssets,
  importMediaFiles,
} from '../services/mediaApi';
import {
  deleteCustomMotionApi,
  importMotionFiles,
} from '../services/motionApi';
import {
  invalidateCustomMotionCache,
  listBuiltInMotions,
  resolveMotionComponent,
  scanAndListMotions,
} from '../services/motionRegistry';
import {
  deleteProjectOnServer,
  duplicateProjectOnServer,
  fetchProject,
  saveProjectAsOnServer,
  saveProjectToServer,
  slugifyProjectId,
} from '../services/projectApi';
import {
  createEmptyProjectFile,
  parseProjectFile,
  serializeProjectFile,
  type ProjectFile,
} from '../types/projectFile';
import {getMediaAssetTypeFromFilename, type MediaAsset} from '../types/media';
import {
  getDefaultMotionProps,
  type MotionConfigValue,
  type MotionDefinition,
} from '../types/motion';
import {
  DEFAULT_PROJECT_SETTINGS,
  RESOLUTION_PRESETS,
  validateProjectSettings,
  type ProjectSettings,
} from '../types/project';
import {
  DEFAULT_MOTION_BRAND,
  type MotionBrandConfig,
} from '../presets/brand';
import {
  createUserPresetFromInstance,
  duplicateSerializedUserPreset,
  exportUserPresetsJson,
  getPresetById,
  loadPresetPrefsFromStorage,
  loadUserPresetsFromStorage,
  mergePresetDefaults,
  parseImportedUserPresetsJson,
  resetAllPresetParams,
  resetPresetSectionParams,
  savePresetPrefsToStorage,
  saveUserPresetsToStorage,
} from '../presets/registry';
import type {
  PresetCategory,
  PresetSection,
  SerializedUserPreset,
  TransitionAlignment,
} from '../presets/types';
import {
  createDefaultTracks,
  createTrackByType,
  isLibraryPayloadCompatibleWithTrack,
  type AudioClip,
  type ImageClip,
  type ImagePosition,
  type LibraryDragPayload,
  type MotionClip,
  type TimelineClip,
  type TimelineTrack,
  type TrackType,
  type VideoClip,
} from '../types/timeline';
import {
  clampFrame,
  framesToSeconds,
  secondsToFrames,
  validateFrameRange,
} from '../utils/timing';
import {computeCompositionDurationInFrames} from '../utils/validation';

export interface UpdateSettingsResult {
  ok: boolean;
  error?: string;
}

function createRuntimeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getTrackClipsByType(
  tracks: ReadonlyArray<TimelineTrack>,
  type: TrackType,
): TimelineClip[] {
  return tracks.find((t) => t.type === type)?.clips ?? [];
}

function replaceTrackClipsByType(
  tracks: ReadonlyArray<TimelineTrack>,
  type: TrackType,
  clips: TimelineClip[],
): TimelineTrack[] {
  return tracks.map((track) => (track.type === type ? {...track, clips} : track));
}

function findClipInTracks(
  tracks: ReadonlyArray<TimelineTrack>,
  clipId: string,
): {track: TimelineTrack; clip: TimelineClip} | null {
  for (const track of tracks) {
    const found = track.clips.find((c) => c.id === clipId);
    if (found) {
      return {track, clip: found};
    }
  }
  return null;
}

export interface ProjectStoreState {
  projectId: string;
  settings: ProjectSettings;
  currentFrame: number;
  seekRequestVersion: number;
  isPlaying: boolean;
  playbackSpeed: number;
  validationError: string | null;

  // Media Library state
  assets: MediaAsset[];
  mediaFolders: string[];
  currentMediaFolder: string;
  selectedAssetId: string | null;
  isLoadingAssets: boolean;
  isImportingAssets: boolean;
  mediaError: string | null;

  // Unified Multi-Track Timeline state
  tracks: TimelineTrack[];
  selectedClipIds: string[];
  snapToFrames: boolean;
  draggingLibraryItem: LibraryDragPayload | null;
  smartMotionEnabled: boolean;
  imageTimelineWarnings: string[];
  imageTimelineError: string | null;
  imageTimelineModalOpen: boolean;
  imageTimelineJsonDraft: string;

  // Motion Engine state
  motions: MotionDefinition[];
  invalidMotionFolders: Array<{folder: string; reason: string}>;
  isLoadingMotions: boolean;
  motionError: string | null;
  motionEditorOpen: boolean;
  editorMotionId: string | null;

  // Motion Preset System state
  userPresets: SerializedUserPreset[];
  favoritePresetIds: string[];
  recentPresetIds: string[];
  copiedClipProperties: {
    presetId?: string;
    presetParams?: Record<string, unknown>;
    position?: ImagePosition;
    scale?: number;
  } | null;

  // Timeline Undo / Redo history
  historyPast: Array<{tracks: TimelineTrack[]; selectedClipIds: string[]}>;
  historyFuture: Array<{tracks: TimelineTrack[]; selectedClipIds: string[]}>;

  projectCreatedAt: string;
  projectUpdatedAt: string;
  isDirty: boolean;
  isProjectClosed: boolean;
  timelineZoomPercent: number;
  isSavingProject: boolean;
  isLoadingProject: boolean;
  isHydratingSession: boolean;
  missingMotionIds: string[];
  projectFeedback: {kind: 'info' | 'warning' | 'error'; message: string} | null;

  updateSettings: (patch: Partial<ProjectSettings>) => UpdateSettingsResult;
  applyResolutionPreset: (presetId: string) => void;
  setCurrentFrame: (frame: number, source?: 'user' | 'player') => void;
  setIsPlaying: (playing: boolean) => void;
  setPlaybackSpeed: (speed: number) => void;
  setTimelineZoomPercent: (zoomPercent: number) => void;
  clearValidationError: () => void;
  resetSettings: () => void;

  // Project Management & Local Auto-Save actions
  hydrateSession: () => Promise<void>;
  flushSessionToLocalStorage: () => void;
  newProject: (options?: {projectId?: string; name?: string}) => Promise<boolean>;
  openProject: (projectId: string) => Promise<boolean>;
  saveProject: () => Promise<boolean>;
  saveAsProject: (targetProjectId: string, newName: string) => Promise<boolean>;
  duplicateProject: (targetProjectId: string, newName?: string) => Promise<string | null>;
  closeProject: () => void;
  deleteProject: (projectId: string) => Promise<boolean>;
  clearProjectFeedback: () => void;

  // Media Library actions
  setProjectId: (projectId: string) => void;
  loadAssets: () => Promise<void>;
  importFiles: (
    files: File[],
    targetFolder?: string,
  ) => Promise<{imported: number; skipped: number}>;
  createMediaFolder: (name: string, parentFolder?: string) => Promise<string | null>;
  deleteMediaFolder: (folder: string, deleteFiles: boolean) => Promise<boolean>;
  setCurrentMediaFolder: (folder: string) => void;
  removeAsset: (assetId: string, deleteFile: boolean) => Promise<void>;
  selectAsset: (assetId: string | null) => void;
  clearMediaError: () => void;

  // Track & Selection actions
  addTrack: (type: TrackType, name?: string) => TimelineTrack;
  removeTrack: (trackId: string) => boolean;
  toggleTrackLocked: (trackId: string) => void;
  toggleTrackMuted: (trackId: string) => void;
  toggleTrackVisible: (trackId: string) => void;
  setSnapToFrames: (enabled: boolean) => void;
  setDraggingLibraryItem: (payload: LibraryDragPayload | null) => void;
  selectClip: (clipId: string | null, mode?: 'replace' | 'toggle' | 'add') => void;
  selectClips: (clipIds: string[]) => void;
  clearClipSelection: () => void;
  undo: () => boolean;
  redo: () => boolean;

  // Generic & Typed Clip CRUD actions
  addImageClip: (
    input: Omit<CreateImageClipInput, 'startFrame' | 'endFrame'> & {
      startFrame?: number;
      endFrame?: number;
    },
  ) => ImageClip | null;
  addVideoClip: (assetId: string, startFrame?: number, trackId?: string) => VideoClip | null;
  addAudioClip: (
    assetId: string,
    trackType: 'narration' | 'backgroundMusic' | 'sfx',
    startFrame?: number,
    trackId?: string,
  ) => AudioClip | null;
  addMotionClip: (motionId: string, startFrame?: number, trackId?: string) => MotionClip | null;
  dropLibraryItemOnTrack: (
    trackId: string,
    payload: LibraryDragPayload,
    startFrame: number,
  ) => TimelineClip | null;
  updateClip: (
    clipId: string,
    patch: Record<string, unknown>,
  ) => UpdateSettingsResult;
  moveClips: (
    updates: ReadonlyArray<{clipId: string; startFrame: number; endFrame: number}>,
  ) => UpdateSettingsResult;
  duplicateClips: (clipIds?: string[]) => TimelineClip[];
  removeClips: (clipIds?: string[]) => void;
  updateImageClip: (clipId: string, patch: Partial<ImageClip>) => UpdateSettingsResult;
  removeImageClip: (clipId: string) => void;
  importImageTimelineFromJson: (
    rawJson: unknown,
    options?: {mode?: 'replace' | 'append'},
  ) => ParseImageTimelineResult;
  addFolderImagesToTimeline: (
    folder: string,
    durationPerImageSeconds?: number,
  ) => ImageClip[];
  openImageTimelineModal: (initialJson?: string) => void;
  closeImageTimelineModal: () => void;
  setImageTimelineJsonDraft: (draft: string) => void;
  toggleSmartMotion: (enabled?: boolean) => void;
  applySmartMotionNow: () => void;
  randomizeImageClipMotion: (clipId: string) => void;
  clearImageTimelineFeedback: () => void;

  // Motion Engine actions
  loadMotions: () => Promise<void>;
  importMotionPackage: (
    files: File[],
    metadata?: {id?: string; name?: string; category?: string},
  ) => Promise<MotionDefinition | null>;
  deleteCustomMotion: (motionId: string) => Promise<void>;
  openMotionEditor: (motionId?: string) => void;
  closeMotionEditor: () => void;
  clearMotionError: () => void;
  updateMotionClip: (
    clipId: string,
    patch: Partial<Omit<MotionClip, 'props'>> & {props?: Record<string, MotionConfigValue>},
  ) => UpdateSettingsResult;
  removeMotionClip: (clipId: string) => void;

  // Motion Preset System actions
  toggleFavoritePreset: (presetId: string) => void;
  markPresetUsed: (presetId: string) => void;
  addPresetClip: (
    presetId: string,
    startFrame?: number,
    trackId?: string,
    options?: {alignment?: TransitionAlignment; durationInFrames?: number; boundaryFrame?: number},
  ) => MotionClip | null;
  pushHistorySnapshot: () => void;
  updatePresetClipParam: (clipId: string, key: string, value: unknown) => UpdateSettingsResult;
  updatePresetClipParams: (
    clipId: string,
    patch: Record<string, unknown>,
    options?: {recordHistory?: boolean},
  ) => UpdateSettingsResult;
  updatePresetTransition: (
    clipId: string,
    patch: {durationInFrames?: number; alignment?: TransitionAlignment},
  ) => UpdateSettingsResult;
  replacePresetTransition: (clipId: string, newPresetId: string) => UpdateSettingsResult;
  replacePresetClip: (clipId: string, newPresetId: string) => UpdateSettingsResult;
  copyClipProperties: (clipId: string) => boolean;
  pasteClipProperties: (clipId: string) => UpdateSettingsResult;
  resetPresetClipSection: (clipId: string, section: PresetSection) => void;
  resetPresetClipAll: (clipId: string) => void;
  resetClipToOriginalBuiltIn: (clipId: string) => void;
  savePresetFromClip: (
    clipId: string,
    nameOrOptions:
      | string
      | {
          name: string;
          description?: string;
          category?: PresetCategory;
          thumbnailDataUrl?: string;
        },
    description?: string,
  ) => SerializedUserPreset | null;
  duplicateUserPreset: (presetId: string) => SerializedUserPreset | null;
  renameUserPreset: (presetId: string, name: string) => boolean;
  updateUserPreset: (
    presetId: string,
    patch: Partial<Pick<SerializedUserPreset, 'name' | 'description' | 'category' | 'thumbnailDataUrl'>>,
  ) => boolean;
  importUserPresets: (rawJson: string) => {ok: boolean; importedCount: number; error?: string};
  exportUserPresets: (presetIds?: string[]) => string;
  deleteUserPreset: (presetId: string) => void;
  updateMotionBrand: (patch: Partial<MotionBrandConfig>) => UpdateSettingsResult;
}

const LOCAL_SESSION_STORAGE_KEY = 'autovideo.studio.activeSession.v1';

interface LocalSessionSnapshot {
  version: 1;
  isProjectClosed: boolean;
  isDirty: boolean;
  savedAt: number;
  project: ProjectFile | null;
}

function canUseLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

function buildSnapshotFromState(state: ProjectStoreState): LocalSessionSnapshot {
  if (state.isProjectClosed) {
    return {
      version: 1,
      isProjectClosed: true,
      isDirty: false,
      savedAt: Date.now(),
      project: null,
    };
  }
  const project = serializeProjectFile({
    projectId: state.projectId,
    createdAt: state.projectCreatedAt,
    updatedAt: state.projectUpdatedAt,
    settings: state.settings,
    assets: state.assets,
    tracks: state.tracks,
    motions: state.motions,
    userPresets: state.userPresets,
    timelineState: {
      currentFrame: state.currentFrame,
      zoomPercent: state.timelineZoomPercent,
      snapToFrames: state.snapToFrames,
      smartMotionEnabled: state.smartMotionEnabled,
      selectedClipIds: state.selectedClipIds,
    },
  });
  return {
    version: 1,
    isProjectClosed: false,
    isDirty: state.isDirty,
    savedAt: Date.now(),
    project,
  };
}

function writeSnapshotToLocalStorage(state: ProjectStoreState): void {
  if (!canUseLocalStorage()) return;
  try {
    const snapshot = buildSnapshotFromState(state);
    window.localStorage.setItem(LOCAL_SESSION_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota / serialization issues gracefully
  }
}

function readSnapshotFromLocalStorage(): LocalSessionSnapshot | null {
  if (!canUseLocalStorage()) return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalSessionSnapshot>;
    if (parsed.version !== 1) return null;
    if (parsed.isProjectClosed) {
      return {
        version: 1,
        isProjectClosed: true,
        isDirty: false,
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
        project: null,
      };
    }
    const validated = parseProjectFile(parsed.project);
    if (!validated.ok || !validated.data) return null;
    return {
      version: 1,
      isProjectClosed: false,
      isDirty: Boolean(parsed.isDirty),
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      project: validated.data,
    };
  } catch {
    return null;
  }
}

let suppressDirtyTracking = false;
let suppressLocalPersistence = false;
let localPersistTimer: ReturnType<typeof setTimeout> | null = null;
let serverAutoSaveTimer: ReturnType<typeof setTimeout> | null = null;

export const useProjectStore = create<ProjectStoreState>((rawSet, get) => {
  const schedulePersistence = () => {
    if (suppressLocalPersistence || !canUseLocalStorage()) return;
    if (localPersistTimer !== null) {
      clearTimeout(localPersistTimer);
    }
    localPersistTimer = setTimeout(() => {
      localPersistTimer = null;
      writeSnapshotToLocalStorage(get());
    }, 120);

    const current = get();
    if (!current.isProjectClosed && current.isDirty) {
      if (serverAutoSaveTimer !== null) {
        clearTimeout(serverAutoSaveTimer);
      }
      serverAutoSaveTimer = setTimeout(() => {
        serverAutoSaveTimer = null;
        const latest = get();
        if (
          latest.isProjectClosed ||
          !latest.isDirty ||
          latest.isSavingProject ||
          latest.isLoadingProject ||
          latest.isHydratingSession
        ) {
          return;
        }
        try {
          const payload = serializeProjectFile({
            projectId: latest.projectId,
            createdAt: latest.projectCreatedAt,
            settings: latest.settings,
            assets: latest.assets,
            tracks: latest.tracks,
            motions: latest.motions,
            userPresets: latest.userPresets,
            timelineState: {
              currentFrame: latest.currentFrame,
              zoomPercent: latest.timelineZoomPercent,
              snapToFrames: latest.snapToFrames,
              smartMotionEnabled: latest.smartMotionEnabled,
              selectedClipIds: latest.selectedClipIds,
            },
          });
          void saveProjectToServer(latest.projectId, payload)
            .then((saved) => {
              const nowState = get();
              if (nowState.projectId === saved.projectId) {
                suppressDirtyTracking = true;
                rawSet({
                  projectCreatedAt: saved.createdAt,
                  projectUpdatedAt: saved.updatedAt,
                  isDirty: false,
                });
                suppressDirtyTracking = false;
                writeSnapshotToLocalStorage(get());
              }
            })
            .catch(() => undefined);
        } catch {
          // Keep local snapshot intact even if server auto-save fails
        }
      }, 1200);
    }
  };

  const set: typeof rawSet = (partial, replace) => {
    const prev = get();
    rawSet(partial as never, replace as never);
    const next = get();

    const contentChanged =
      next.tracks !== prev.tracks ||
      next.settings !== prev.settings ||
      next.assets !== prev.assets;

    if (!suppressDirtyTracking && contentChanged) {
      rawSet({isDirty: true} as Partial<ProjectStoreState>);
    }

    const sessionChanged =
      contentChanged ||
      next.projectId !== prev.projectId ||
      next.isProjectClosed !== prev.isProjectClosed ||
      next.currentFrame !== prev.currentFrame ||
      next.timelineZoomPercent !== prev.timelineZoomPercent ||
      next.snapToFrames !== prev.snapToFrames ||
      next.smartMotionEnabled !== prev.smartMotionEnabled ||
      next.selectedClipIds !== prev.selectedClipIds;

    if (sessionChanged) {
      schedulePersistence();
    }
  };

  function applyAutoMotionToTracks(tracks: TimelineTrack[]): {
    tracks: TimelineTrack[];
    changed: boolean;
  } {
    let changed = false;
    const nextTracks = tracks.map((track) => {
      if (track.type !== 'image' || track.locked) return track;
      const imgClips = track.clips.filter((c): c is ImageClip => c.kind === 'image');
      if (imgClips.length === 0) return track;

      const hasStatic = imgClips.some((c) => c.motionType === 'static');
      const hasInvalidEasing = imgClips.some((c) => c.motionParams.easing !== 'linear');
      if (!hasStatic && !hasInvalidEasing) return track;

      changed = true;
      const normalized = imgClips.map((c) => ({
        ...c,
        motionParams: {
          ...c.motionParams,
          easing: normalizeMotionEasing(c.motionParams.easing),
        },
      }));
      const animated = hasStatic
        ? applySmartMotion(normalized, {preserveExisting: true, preserveCustom: true})
        : normalized;
      return {...track, clips: animated};
    });
    return {tracks: nextTracks, changed};
  }

  const nowIso = new Date().toISOString();

  return {
  projectId: 'default-project',
  settings: DEFAULT_PROJECT_SETTINGS,
  currentFrame: 0,
  seekRequestVersion: 0,
  isPlaying: false,
  playbackSpeed: 1,
  validationError: null,
  projectCreatedAt: nowIso,
  projectUpdatedAt: nowIso,
  isDirty: false,
  isProjectClosed: false,
  timelineZoomPercent: 100,
  isSavingProject: false,
  isLoadingProject: false,
  isHydratingSession: false,
  missingMotionIds: [],
  projectFeedback: null,

  assets: [],
  mediaFolders: [],
  currentMediaFolder: '',
  selectedAssetId: null,
  isLoadingAssets: false,
  isImportingAssets: false,
  mediaError: null,

  tracks: createDefaultTracks(),
  selectedClipIds: [],
  snapToFrames: true,
  draggingLibraryItem: null,
  smartMotionEnabled: true,
  imageTimelineWarnings: [],
  imageTimelineError: null,
  imageTimelineModalOpen: false,
  imageTimelineJsonDraft: '',

  motions: listBuiltInMotions(),
  invalidMotionFolders: [],
  isLoadingMotions: false,
  motionError: null,
  motionEditorOpen: false,
  editorMotionId: null,

  userPresets: loadUserPresetsFromStorage(),
  favoritePresetIds: loadPresetPrefsFromStorage().favoriteIds,
  recentPresetIds: loadPresetPrefsFromStorage().recentIds,
  copiedClipProperties: null,

  historyPast: [],
  historyFuture: [],

  updateSettings: (patch) => {
    const prev = get().settings;
    const nextFps = patch.fps ?? prev.fps;

    if (typeof nextFps !== 'number' || !Number.isFinite(nextFps) || nextFps <= 0) {
      const error = 'FPS must be one of 24, 25, 30, 50, or 60.';
      set({validationError: error});
      return {ok: false, error};
    }

    let nextDurationInFrames = patch.durationInFrames ?? prev.durationInFrames;
    let nextDurationSeconds = patch.durationSeconds ?? prev.durationSeconds;

    if (patch.durationInFrames !== undefined && patch.durationSeconds === undefined) {
      if (!Number.isInteger(patch.durationInFrames) || patch.durationInFrames < 1) {
        const error = 'Duration in frames must be a positive integer.';
        set({validationError: error});
        return {ok: false, error};
      }
      nextDurationSeconds = framesToSeconds(patch.durationInFrames, nextFps);
    } else if (patch.durationSeconds !== undefined && patch.durationInFrames === undefined) {
      if (!Number.isFinite(patch.durationSeconds) || patch.durationSeconds <= 0) {
        const error = 'Duration must be greater than 0 seconds.';
        set({validationError: error});
        return {ok: false, error};
      }
      nextDurationInFrames = Math.max(1, secondsToFrames(patch.durationSeconds, nextFps));
      nextDurationSeconds = framesToSeconds(nextDurationInFrames, nextFps);
    } else if (patch.fps !== undefined) {
      nextDurationSeconds = framesToSeconds(nextDurationInFrames, nextFps);
    }

    const candidate: ProjectSettings = {
      ...prev,
      ...patch,
      fps: nextFps,
      durationInFrames: nextDurationInFrames,
      durationSeconds: nextDurationSeconds,
    };

    const validation = validateProjectSettings(candidate);
    if (!validation.success || !validation.data) {
      const error = validation.error ?? 'Invalid project settings.';
      set({validationError: error});
      return {ok: false, error};
    }

    const validated = validation.data;
    set((state) => {
      const effectiveDuration = computeCompositionDurationInFrames(validated, state.tracks);
      return {
        settings: validated,
        validationError: null,
        currentFrame: clampFrame(state.currentFrame, effectiveDuration),
      };
    });

    return {ok: true};
  },

  applyResolutionPreset: (presetId) => {
    const preset = RESOLUTION_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    get().updateSettings({width: preset.width, height: preset.height});
  },

  setCurrentFrame: (frame, source = 'user') => {
    const {settings, tracks, seekRequestVersion, currentFrame} = get();
    const effectiveDuration = computeCompositionDurationInFrames(settings, tracks);
    const clamped = clampFrame(frame, effectiveDuration);
    if (source === 'player') {
      if (clamped !== currentFrame) {
        set({currentFrame: clamped});
      }
      return;
    }
    set({
      currentFrame: clamped,
      seekRequestVersion: seekRequestVersion + 1,
    });
  },

  setIsPlaying: (playing) => {
    set({isPlaying: playing});
  },

  setPlaybackSpeed: (speed) => {
    if (Number.isFinite(speed) && speed > 0) {
      set({playbackSpeed: speed});
    }
  },

  setTimelineZoomPercent: (zoomPercent) => {
    if (!Number.isFinite(zoomPercent)) return;
    set({timelineZoomPercent: Math.max(25, Math.min(400, Math.round(zoomPercent)))});
  },

  clearValidationError: () => {
    set({validationError: null});
  },

  clearProjectFeedback: () => {
    set({projectFeedback: null});
  },

  flushSessionToLocalStorage: () => {
    if (localPersistTimer !== null) {
      clearTimeout(localPersistTimer);
      localPersistTimer = null;
    }
    writeSnapshotToLocalStorage(get());
  },

  hydrateSession: async () => {
    suppressDirtyTracking = true;
    suppressLocalPersistence = true;
    rawSet({isHydratingSession: true});
    try {
      await get().loadMotions();
      const snapshot = readSnapshotFromLocalStorage();

      if (snapshot?.isProjectClosed) {
        rawSet({
          isProjectClosed: true,
          isHydratingSession: false,
        });
        return;
      }

      if (snapshot?.project) {
        const proj = snapshot.project;
        const registeredMotionIds = new Set(get().motions.map((m) => m.id));
        const missingMotions: string[] = [];
        for (const track of proj.tracks) {
          for (const clip of track.clips) {
            if (clip.kind === 'motion' && !clip.presetId && !registeredMotionIds.has(clip.motionId)) {
              if (!missingMotions.includes(clip.motionId)) {
                missingMotions.push(clip.motionId);
              }
            }
          }
        }

        // Reconcile disk assets without overwriting timeline tracks/clips
        let mergedAssets: MediaAsset[] = proj.assets;
        try {
          const liveMedia = await fetchMediaAssets(proj.projectId);
          const liveById = new Map(liveMedia.assets.map((a) => [a.id, a]));
          const seenIds = new Set<string>();
          mergedAssets = proj.assets.map((asset) => {
            seenIds.add(asset.id);
            const live = liveById.get(asset.id);
            if (!live) {
              return {...asset, missing: true};
            }
            return live;
          });
          for (const extra of liveMedia.assets) {
            if (!seenIds.has(extra.id)) {
              mergedAssets.push(extra);
            }
          }
        } catch {
          // Keep snapshot assets if backend media endpoint is temporarily unreachable
        }

        const normalizedSettings = {
          ...proj.settings,
          durationPolicy: 'fit-content' as const,
        };
        const autoMotion = applyAutoMotionToTracks(proj.tracks);
        const effectiveDuration = computeCompositionDurationInFrames(
          normalizedSettings,
          autoMotion.tracks,
        );

        const existingUserPresets = get().userPresets;
        const incomingUserPresets = (proj.userPresets ?? []) as SerializedUserPreset[];
        const mergedUserPresets = [
          ...incomingUserPresets,
          ...existingUserPresets.filter(
            (existing) => !incomingUserPresets.some((inc) => inc.id === existing.id),
          ),
        ];

        rawSet({
          projectId: proj.projectId,
          settings: normalizedSettings,
          tracks: autoMotion.tracks,
          assets: mergedAssets,
          userPresets: mergedUserPresets,
          currentFrame: clampFrame(proj.timelineState.currentFrame, effectiveDuration),
          seekRequestVersion: get().seekRequestVersion + 1,
          timelineZoomPercent: proj.timelineState.zoomPercent,
          snapToFrames: proj.timelineState.snapToFrames,
          smartMotionEnabled: proj.timelineState.smartMotionEnabled || autoMotion.changed,
          selectedClipIds: proj.timelineState.selectedClipIds,
          selectedAssetId: null,
          isPlaying: false,
          projectCreatedAt: proj.createdAt,
          projectUpdatedAt: proj.updatedAt,
          isDirty: snapshot.isDirty || autoMotion.changed,
          isProjectClosed: false,
          isHydratingSession: false,
          missingMotionIds: missingMotions,
          projectFeedback:
            missingMotions.length > 0
              ? {
                  kind: 'warning',
                  message: `Restored "${proj.settings.name}" with missing motion plugin(s): ${missingMotions.join(', ')}.`,
                }
              : null,
        });

        // Persist reconciled snapshot and sync disk project.json if dirty
        writeSnapshotToLocalStorage(get());
        if (snapshot.isDirty || autoMotion.changed) {
          schedulePersistence();
        }
        return;
      }

      // No localStorage session yet: restore default-project from server if present
      try {
        const diskLoaded = await fetchProject('default-project');
        const {project} = diskLoaded;
        const normalizedSettings = {
          ...project.settings,
          durationPolicy: 'fit-content' as const,
        };
        const autoMotion = applyAutoMotionToTracks(project.tracks);
        const effectiveDuration = computeCompositionDurationInFrames(
          normalizedSettings,
          autoMotion.tracks,
        );
        const existingUserPresets = get().userPresets;
        const incomingUserPresets = (project.userPresets ?? []) as SerializedUserPreset[];
        const mergedUserPresets = [
          ...incomingUserPresets,
          ...existingUserPresets.filter(
            (existing) => !incomingUserPresets.some((inc) => inc.id === existing.id),
          ),
        ];
        rawSet({
          projectId: project.projectId,
          settings: normalizedSettings,
          tracks: autoMotion.tracks,
          assets: project.assets,
          userPresets: mergedUserPresets,
          currentFrame: clampFrame(project.timelineState.currentFrame, effectiveDuration),
          seekRequestVersion: get().seekRequestVersion + 1,
          timelineZoomPercent: project.timelineState.zoomPercent,
          snapToFrames: project.timelineState.snapToFrames,
          smartMotionEnabled: project.timelineState.smartMotionEnabled || autoMotion.changed,
          selectedClipIds: project.timelineState.selectedClipIds,
          projectCreatedAt: project.createdAt,
          projectUpdatedAt: project.updatedAt,
          isDirty: autoMotion.changed,
          isProjectClosed: false,
          isHydratingSession: false,
        });
        writeSnapshotToLocalStorage(get());
        if (autoMotion.changed) {
          schedulePersistence();
        }
      } catch {
        rawSet({isHydratingSession: false});
        await get().loadAssets();
      }
    } finally {
      suppressDirtyTracking = false;
      suppressLocalPersistence = false;
    }
  },

  newProject: async (options) => {
    const rawName = options?.name?.trim() || 'Untitled Project';
    const nextProjectId = options?.projectId?.trim() || slugifyProjectId(rawName);
    const defaultTracks = createDefaultTracks();
    const initialFile = createEmptyProjectFile(nextProjectId, rawName, defaultTracks);

    suppressDirtyTracking = true;
    rawSet({isSavingProject: true, projectFeedback: null});
    try {
      const saved = await saveProjectToServer(nextProjectId, initialFile);
      rawSet({
        projectId: saved.projectId,
        settings: saved.settings,
        tracks: saved.tracks,
        assets: [],
        currentFrame: 0,
        seekRequestVersion: get().seekRequestVersion + 1,
        isPlaying: false,
        playbackSpeed: 1,
        timelineZoomPercent: 100,
        snapToFrames: true,
        smartMotionEnabled: true,
        selectedClipIds: [],
        selectedAssetId: null,
        projectCreatedAt: saved.createdAt,
        projectUpdatedAt: saved.updatedAt,
        isDirty: false,
        isProjectClosed: false,
        isSavingProject: false,
        missingMotionIds: [],
        validationError: null,
        mediaError: null,
        imageTimelineError: null,
        imageTimelineWarnings: [],
        projectFeedback: {
          kind: 'info',
          message: `Created project "${saved.settings.name}" (${saved.projectId}).`,
        },
      });
      writeSnapshotToLocalStorage(get());
      return true;
    } catch (err) {
      rawSet({
        isSavingProject: false,
        projectFeedback: {
          kind: 'error',
          message: err instanceof Error ? err.message : 'Failed to create project.',
        },
      });
      return false;
    } finally {
      suppressDirtyTracking = false;
    }
  },

  openProject: async (projectId) => {
    suppressDirtyTracking = true;
    rawSet({isLoadingProject: true, projectFeedback: null});
    try {
      await get().loadMotions();
      const loaded = await fetchProject(projectId);
      const {project, missingAssets, warnings} = loaded;
      const registeredMotionIds = new Set(get().motions.map((m) => m.id));
      const missingMotions: string[] = [];

      for (const track of project.tracks) {
        for (const clip of track.clips) {
          if (clip.kind === 'motion' && !clip.presetId && !registeredMotionIds.has(clip.motionId)) {
            if (!missingMotions.includes(clip.motionId)) {
              missingMotions.push(clip.motionId);
            }
          }
        }
      }

      const allWarnings = [...warnings];
      if (missingMotions.length > 0) {
        allWarnings.push(`Missing motion plugin(s): ${missingMotions.join(', ')}.`);
      }

      const normalizedSettings = {
        ...project.settings,
        durationPolicy: 'fit-content' as const,
      };
      const autoMotion = applyAutoMotionToTracks(project.tracks);
      const effectiveDuration = computeCompositionDurationInFrames(
        normalizedSettings,
        autoMotion.tracks,
      );

      const existingUserPresets = get().userPresets;
      const incomingUserPresets = (project.userPresets ?? []) as SerializedUserPreset[];
      const mergedUserPresets = [...existingUserPresets];
      for (const up of incomingUserPresets) {
        if (!mergedUserPresets.some((p) => p.id === up.id)) {
          mergedUserPresets.push(up);
        }
      }

      rawSet({
        projectId: project.projectId,
        settings: normalizedSettings,
        tracks: autoMotion.tracks,
        assets: project.assets,
        userPresets: mergedUserPresets,
        currentFrame: clampFrame(project.timelineState.currentFrame, effectiveDuration),
        seekRequestVersion: get().seekRequestVersion + 1,
        timelineZoomPercent: project.timelineState.zoomPercent,
        snapToFrames: project.timelineState.snapToFrames,
        smartMotionEnabled: project.timelineState.smartMotionEnabled || autoMotion.changed,
        selectedClipIds: project.timelineState.selectedClipIds,
        selectedAssetId: null,
        isPlaying: false,
        projectCreatedAt: project.createdAt,
        projectUpdatedAt: project.updatedAt,
        isDirty: autoMotion.changed,
        isProjectClosed: false,
        isLoadingProject: false,
        missingMotionIds: missingMotions,
        validationError: null,
        mediaError:
          missingAssets.length > 0
            ? `${missingAssets.length} media file(s) missing on disk.`
            : null,
        projectFeedback:
          allWarnings.length > 0
            ? {
                kind: 'warning',
                message: `Opened "${project.settings.name}" with warnings: ${allWarnings.join(' ')}`,
              }
            : {
                kind: 'info',
                message: `Opened "${project.settings.name}".`,
              },
      });
      writeSnapshotToLocalStorage(get());
      return true;
    } catch (err) {
      rawSet({
        isLoadingProject: false,
        projectFeedback: {
          kind: 'error',
          message: err instanceof Error ? err.message : 'Failed to open project.',
        },
      });
      return false;
    } finally {
      suppressDirtyTracking = false;
    }
  },

  saveProject: async () => {
    const state = get();
    suppressDirtyTracking = true;
    rawSet({isSavingProject: true, projectFeedback: null});
    try {
      const payload = serializeProjectFile({
        projectId: state.projectId,
        createdAt: state.projectCreatedAt,
        settings: state.settings,
        assets: state.assets,
        tracks: state.tracks,
        motions: state.motions,
        userPresets: state.userPresets,
        timelineState: {
          currentFrame: state.currentFrame,
          zoomPercent: state.timelineZoomPercent,
          snapToFrames: state.snapToFrames,
          smartMotionEnabled: state.smartMotionEnabled,
          selectedClipIds: state.selectedClipIds,
        },
      });
      const saved = await saveProjectToServer(state.projectId, payload);
      rawSet({
        projectCreatedAt: saved.createdAt,
        projectUpdatedAt: saved.updatedAt,
        isDirty: false,
        isProjectClosed: false,
        isSavingProject: false,
        projectFeedback: {
          kind: 'info',
          message: `Saved "${saved.settings.name}".`,
        },
      });
      writeSnapshotToLocalStorage(get());
      return true;
    } catch (err) {
      rawSet({
        isSavingProject: false,
        projectFeedback: {
          kind: 'error',
          message: err instanceof Error ? err.message : 'Failed to save project.',
        },
      });
      return false;
    } finally {
      suppressDirtyTracking = false;
    }
  },

  saveAsProject: async (targetProjectId, newName) => {
    const state = get();
    const cleanTargetId = targetProjectId.trim();
    const cleanName = newName.trim() || state.settings.name;
    suppressDirtyTracking = true;
    rawSet({isSavingProject: true, projectFeedback: null});
    try {
      const payload = serializeProjectFile({
        projectId: cleanTargetId,
        createdAt: state.projectCreatedAt,
        settings: {
          ...state.settings,
          name: cleanName,
        },
        assets: state.assets,
        tracks: state.tracks,
        motions: state.motions,
        userPresets: state.userPresets,
        timelineState: {
          currentFrame: state.currentFrame,
          zoomPercent: state.timelineZoomPercent,
          snapToFrames: state.snapToFrames,
          smartMotionEnabled: state.smartMotionEnabled,
          selectedClipIds: state.selectedClipIds,
        },
      });

      const res = await saveProjectAsOnServer({
        sourceProjectId: state.projectId,
        targetProjectId: cleanTargetId,
        name: cleanName,
        project: payload,
      });

      rawSet({
        projectId: res.project.projectId,
        settings: res.project.settings,
        tracks: res.project.tracks,
        assets: res.project.assets,
        projectCreatedAt: res.project.createdAt,
        projectUpdatedAt: res.project.updatedAt,
        isDirty: false,
        isProjectClosed: false,
        isSavingProject: false,
        projectFeedback: {
          kind: 'info',
          message: `Saved copy as "${res.project.settings.name}" (${res.project.projectId}).`,
        },
      });
      writeSnapshotToLocalStorage(get());
      return true;
    } catch (err) {
      rawSet({
        isSavingProject: false,
        projectFeedback: {
          kind: 'error',
          message: err instanceof Error ? err.message : 'Failed to Save As.',
        },
      });
      return false;
    } finally {
      suppressDirtyTracking = false;
    }
  },

  duplicateProject: async (targetProjectId, newName) => {
    const state = get();
    rawSet({isSavingProject: true, projectFeedback: null});
    try {
      if (state.isDirty) {
        const savedOk = await get().saveProject();
        if (!savedOk) {
          rawSet({isSavingProject: false});
          return null;
        }
      }
      const res = await duplicateProjectOnServer({
        sourceProjectId: state.projectId,
        targetProjectId: targetProjectId.trim(),
        name: newName?.trim() || `${state.settings.name} Copy`,
      });
      rawSet({
        isSavingProject: false,
        projectFeedback: {
          kind: 'info',
          message: `Duplicated to "${res.project.settings.name}" (${res.project.projectId}).`,
        },
      });
      return res.project.projectId;
    } catch (err) {
      rawSet({
        isSavingProject: false,
        projectFeedback: {
          kind: 'error',
          message: err instanceof Error ? err.message : 'Failed to duplicate project.',
        },
      });
      return null;
    }
  },

  closeProject: () => {
    suppressDirtyTracking = true;
    try {
      const now = new Date().toISOString();
      rawSet({
        projectId: 'default-project',
        settings: DEFAULT_PROJECT_SETTINGS,
        tracks: createDefaultTracks(),
        assets: [],
        currentFrame: 0,
        isPlaying: false,
        playbackSpeed: 1,
        timelineZoomPercent: 100,
        snapToFrames: true,
        smartMotionEnabled: true,
        selectedClipIds: [],
        selectedAssetId: null,
        projectCreatedAt: now,
        projectUpdatedAt: now,
        isDirty: false,
        isProjectClosed: true,
        missingMotionIds: [],
        validationError: null,
        mediaError: null,
        imageTimelineError: null,
        imageTimelineWarnings: [],
        projectFeedback: {
          kind: 'info',
          message: 'Project closed.',
        },
      });
      writeSnapshotToLocalStorage(get());
    } finally {
      suppressDirtyTracking = false;
    }
  },

  deleteProject: async (targetProjectId) => {
    try {
      await deleteProjectOnServer(targetProjectId);
      if (targetProjectId === get().projectId) {
        get().closeProject();
      } else {
        rawSet({
          projectFeedback: {
            kind: 'info',
            message: `Deleted project "${targetProjectId}".`,
          },
        });
      }
      return true;
    } catch (err) {
      rawSet({
        projectFeedback: {
          kind: 'error',
          message: err instanceof Error ? err.message : 'Failed to delete project.',
        },
      });
      return false;
    }
  },

  resetSettings: () => {
    set((state) => {
      const effectiveDuration = computeCompositionDurationInFrames(
        DEFAULT_PROJECT_SETTINGS,
        state.tracks,
      );
      return {
        settings: DEFAULT_PROJECT_SETTINGS,
        currentFrame: clampFrame(0, effectiveDuration),
        isPlaying: false,
        playbackSpeed: 1,
        validationError: null,
      };
    });
  },

  setProjectId: (projectId) => {
    suppressDirtyTracking = true;
    rawSet({
      projectId,
      selectedAssetId: null,
      currentMediaFolder: '',
      mediaFolders: [],
      mediaError: null,
      isProjectClosed: false,
    });
    suppressDirtyTracking = false;
    void get().loadAssets();
  },

  loadAssets: async () => {
    const {projectId} = get();
    rawSet({isLoadingAssets: true, mediaError: null});
    try {
      const response = await fetchMediaAssets(projectId);
      suppressDirtyTracking = true;
      rawSet((state) => {
        const nextFolders = response.folders ?? [];
        const currentFolderStillValid =
          state.currentMediaFolder === '' || nextFolders.includes(state.currentMediaFolder);
        return {
          assets: response.assets,
          mediaFolders: nextFolders,
          currentMediaFolder: currentFolderStillValid ? state.currentMediaFolder : '',
          isLoadingAssets: false,
          selectedAssetId: response.assets.some((a) => a.id === state.selectedAssetId)
            ? state.selectedAssetId
            : null,
        };
      });
    } catch (err) {
      rawSet({
        isLoadingAssets: false,
        mediaError: err instanceof Error ? err.message : 'Failed to load project media assets.',
      });
    } finally {
      suppressDirtyTracking = false;
    }
  },

  importFiles: async (files, targetFolder) => {
    const {projectId, currentMediaFolder} = get();
    const resolvedFolder = targetFolder !== undefined ? targetFolder : currentMediaFolder;
    const supported = files.filter((file) => getMediaAssetTypeFromFilename(file.name) !== null);
    const skipped = files.length - supported.length;

    if (supported.length === 0) {
      if (files.length > 0) {
        set({
          mediaError:
            'No supported media files found. Allowed: jpg, jpeg, png, webp, gif, mp3, wav, m4a, aac, mp4, mov, webm.',
        });
      }
      return {imported: 0, skipped};
    }

    set({isImportingAssets: true, mediaError: null});
    try {
      const response = await importMediaFiles(projectId, supported, resolvedFolder);
      set((state) => ({
        assets: [...state.assets, ...response.assets],
        mediaFolders: response.folders ?? state.mediaFolders,
        isImportingAssets: false,
        mediaError:
          skipped > 0
            ? `Imported ${response.assets.length} file(s); skipped ${skipped} unsupported file(s).`
            : null,
      }));
      return {imported: response.assets.length, skipped};
    } catch (err) {
      set({
        isImportingAssets: false,
        mediaError: err instanceof Error ? err.message : 'Media import failed.',
      });
      return {imported: 0, skipped};
    }
  },

  createMediaFolder: async (name, parentFolder) => {
    const {projectId, currentMediaFolder} = get();
    const cleaned = name.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!cleaned) {
      set({mediaError: 'Folder name cannot be empty.'});
      return null;
    }
    const base = parentFolder !== undefined ? parentFolder : currentMediaFolder;
    const targetFolder = base ? `${base}/${cleaned}` : cleaned;
    set({mediaError: null});
    try {
      const response = await createMediaFolderApi(projectId, targetFolder);
      suppressDirtyTracking = true;
      rawSet({mediaFolders: response.folders});
      suppressDirtyTracking = false;
      return response.folder;
    } catch (err) {
      set({
        mediaError: err instanceof Error ? err.message : 'Failed to create folder.',
      });
      return null;
    }
  },

  deleteMediaFolder: async (folder, deleteFiles) => {
    const {projectId, currentMediaFolder} = get();
    set({mediaError: null});
    try {
      const response = await deleteMediaFolderApi(projectId, folder, deleteFiles);
      const removedIds = new Set(response.removedAssetIds);
      const shouldResetCurrent =
        currentMediaFolder === folder || currentMediaFolder.startsWith(`${folder}/`);
      set((state) => ({
        mediaFolders: response.folders,
        assets:
          removedIds.size > 0
            ? state.assets.filter((item) => !removedIds.has(item.id))
            : state.assets,
        selectedAssetId:
          state.selectedAssetId && removedIds.has(state.selectedAssetId)
            ? null
            : state.selectedAssetId,
        currentMediaFolder: shouldResetCurrent ? '' : state.currentMediaFolder,
      }));
      return true;
    } catch (err) {
      set({
        mediaError: err instanceof Error ? err.message : 'Failed to delete folder.',
      });
      return false;
    }
  },

  setCurrentMediaFolder: (folder) => {
    suppressDirtyTracking = true;
    rawSet({currentMediaFolder: folder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')});
    suppressDirtyTracking = false;
  },

  removeAsset: async (assetId, deleteFile) => {
    const {projectId} = get();
    set({mediaError: null});
    try {
      await deleteMediaAsset(projectId, assetId, deleteFile);
      set((state) => ({
        assets: state.assets.filter((item) => item.id !== assetId),
        selectedAssetId: state.selectedAssetId === assetId ? null : state.selectedAssetId,
      }));
    } catch (err) {
      set({
        mediaError: err instanceof Error ? err.message : 'Failed to remove asset.',
      });
    }
  },

  selectAsset: (assetId) => {
    set({
      selectedAssetId: assetId,
      selectedClipIds: assetId ? [] : get().selectedClipIds,
    });
  },

  clearMediaError: () => {
    set({mediaError: null});
  },

  addTrack: (type, name) => {
    const state = get();
    const newTrack = createTrackByType(type, state.tracks, name);
    const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    // Insert tracks of the same type adjacent to existing ones for clean grouping
    let insertIndex = state.tracks.length;
    for (let i = state.tracks.length - 1; i >= 0; i -= 1) {
      if (state.tracks[i].type === type) {
        insertIndex = i + 1;
        break;
      }
    }
    const nextTracks = [
      ...state.tracks.slice(0, insertIndex),
      newTrack,
      ...state.tracks.slice(insertIndex),
    ];
    set({
      tracks: nextTracks,
      historyPast: [...state.historyPast.slice(-49), snapshot],
      historyFuture: [],
      projectFeedback: {kind: 'info', message: `Added track "${newTrack.name}".`},
    });
    return newTrack;
  },

  removeTrack: (trackId) => {
    const state = get();
    if (state.tracks.length <= 1) {
      set({
        projectFeedback: {
          kind: 'warning',
          message: 'Timeline must keep at least one track.',
        },
      });
      return false;
    }
    const target = state.tracks.find((t) => t.id === trackId);
    if (!target) return false;
    const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    const nextTracks = state.tracks.filter((t) => t.id !== trackId);
    const removedClipIds = new Set(target.clips.map((c) => c.id));
    const effectiveDuration = computeCompositionDurationInFrames(state.settings, nextTracks);
    set({
      tracks: nextTracks,
      selectedClipIds: state.selectedClipIds.filter((id) => !removedClipIds.has(id)),
      currentFrame: clampFrame(state.currentFrame, effectiveDuration),
      historyPast: [...state.historyPast.slice(-49), snapshot],
      historyFuture: [],
      projectFeedback: {kind: 'info', message: `Removed track "${target.name}".`},
    });
    return true;
  },

  undo: () => {
    const state = get();
    if (state.historyPast.length === 0) return false;
    const previous = state.historyPast[state.historyPast.length - 1];
    const currentSnapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    const effectiveDuration = computeCompositionDurationInFrames(state.settings, previous.tracks);
    set({
      tracks: previous.tracks,
      selectedClipIds: previous.selectedClipIds,
      currentFrame: clampFrame(state.currentFrame, effectiveDuration),
      historyPast: state.historyPast.slice(0, -1),
      historyFuture: [currentSnapshot, ...state.historyFuture.slice(0, 49)],
    });
    return true;
  },

  redo: () => {
    const state = get();
    if (state.historyFuture.length === 0) return false;
    const next = state.historyFuture[0];
    const currentSnapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    const effectiveDuration = computeCompositionDurationInFrames(state.settings, next.tracks);
    set({
      tracks: next.tracks,
      selectedClipIds: next.selectedClipIds,
      currentFrame: clampFrame(state.currentFrame, effectiveDuration),
      historyPast: [...state.historyPast.slice(-49), currentSnapshot],
      historyFuture: state.historyFuture.slice(1),
    });
    return true;
  },

  toggleTrackLocked: (trackId) => {
    set((state) => ({
      tracks: state.tracks.map((track) =>
        track.id === trackId ? {...track, locked: !track.locked} : track,
      ),
    }));
  },

  toggleTrackMuted: (trackId) => {
    set((state) => ({
      tracks: state.tracks.map((track) =>
        track.id === trackId ? {...track, muted: !track.muted} : track,
      ),
    }));
  },

  toggleTrackVisible: (trackId) => {
    set((state) => ({
      tracks: state.tracks.map((track) =>
        track.id === trackId ? {...track, visible: !track.visible} : track,
      ),
    }));
  },

  setSnapToFrames: (enabled) => {
    set({snapToFrames: enabled});
  },

  setDraggingLibraryItem: (payload) => {
    set({draggingLibraryItem: payload});
  },

  selectClip: (clipId, mode = 'replace') => {
    if (!clipId) {
      set({selectedClipIds: []});
      return;
    }

    set((state) => {
      let next: string[];
      if (mode === 'toggle') {
        next = state.selectedClipIds.includes(clipId)
          ? state.selectedClipIds.filter((id) => id !== clipId)
          : [...state.selectedClipIds, clipId];
      } else if (mode === 'add') {
        next = state.selectedClipIds.includes(clipId)
          ? state.selectedClipIds
          : [...state.selectedClipIds, clipId];
      } else {
        next = [clipId];
      }
      return {
        selectedClipIds: next,
        selectedAssetId: next.length > 0 ? null : state.selectedAssetId,
      };
    });
  },

  selectClips: (clipIds) => {
    set({
      selectedClipIds: Array.from(new Set(clipIds)),
      selectedAssetId: clipIds.length > 0 ? null : get().selectedAssetId,
    });
  },

  clearClipSelection: () => {
    set({selectedClipIds: []});
  },

  addImageClip: (input) => {
    const {tracks, settings, smartMotionEnabled, assets} = get();
    const imageTrack = tracks.find((t) =>
      input.trackId ? t.id === input.trackId : t.type === 'image',
    );
    if (!imageTrack || imageTrack.locked) {
      set({imageTimelineError: 'Image track is locked.'});
      return null;
    }

    const existingImageClips = imageTrack.clips.filter(
      (c): c is ImageClip => c.kind === 'image',
    );
    const lastEnd = existingImageClips.reduce((max, clip) => Math.max(max, clip.endFrame), 0);
    const defaultDurationFrames = Math.max(1, secondsToFrames(3, settings.fps));
    const startFrame = Math.max(0, Math.trunc(input.startFrame ?? lastEnd));
    const endFrame = Math.max(
      startFrame + 1,
      Math.trunc(input.endFrame ?? startFrame + defaultDurationFrames),
    );

    const clip = createImageClip({
      ...input,
      trackId: imageTrack.id,
      startFrame,
      endFrame,
    });

    const nextImageClips = smartMotionEnabled
      ? applySmartMotion([...existingImageClips, clip], {
          preserveExisting: true,
          preserveCustom: true,
        })
      : [...existingImageClips, clip];
    const validation = validateImageClips(nextImageClips, assets);

    set((state) => ({
      tracks: state.tracks.map((track) =>
        track.id === imageTrack.id ? {...track, clips: nextImageClips} : track,
      ),
      selectedClipIds: [clip.id],
      selectedAssetId: null,
      imageTimelineWarnings: validation.warnings,
      imageTimelineError: validation.errors[0] ?? null,
    }));

    return nextImageClips.find((c) => c.id === clip.id) ?? clip;
  },

  addVideoClip: (assetId, startFrame, trackId) => {
    const {tracks, assets, settings} = get();
    const videoTrack = tracks.find((t) => (trackId ? t.id === trackId : t.type === 'video'));
    if (!videoTrack || videoTrack.locked) return null;

    const asset = assets.find((a) => a.id === assetId && a.type === 'video');
    if (!asset) return null;

    const lastEnd = videoTrack.clips.reduce((max, c) => Math.max(max, c.endFrame), 0);
    const resolvedStart = Math.max(0, Math.trunc(startFrame ?? lastEnd));
    const durationFrames =
      asset.durationSeconds && asset.durationSeconds > 0
        ? Math.max(1, secondsToFrames(asset.durationSeconds, settings.fps))
        : Math.max(1, secondsToFrames(5, settings.fps));

    const clip: VideoClip = {
      id: createRuntimeId('video-clip'),
      trackId: videoTrack.id,
      kind: 'video',
      assetId: asset.id,
      startFrame: resolvedStart,
      endFrame: resolvedStart + durationFrames,
      fitMode: 'cover',
      position: {x: 0, y: 0},
      scale: 1,
      volume: 1,
      muted: false,
      fadeInFrames: 0,
      fadeOutFrames: 0,
      offsetFrames: 0,
    };

    set((state) => ({
      tracks: state.tracks.map((track) =>
        track.id === videoTrack.id ? {...track, clips: [...track.clips, clip]} : track,
      ),
      selectedClipIds: [clip.id],
      selectedAssetId: null,
    }));

    return clip;
  },

  addAudioClip: (assetId, trackType, startFrame, trackId) => {
    const {tracks, assets, settings} = get();
    const targetTrack = tracks.find((t) =>
      trackId ? t.id === trackId : t.type === trackType,
    );
    if (!targetTrack || targetTrack.locked) return null;

    const asset = assets.find((a) => a.id === assetId && a.type === 'audio');
    if (!asset) return null;

    const lastEnd = targetTrack.clips.reduce((max, c) => Math.max(max, c.endFrame), 0);
    const resolvedStart = Math.max(0, Math.trunc(startFrame ?? lastEnd));
    const durationFrames =
      asset.durationSeconds && asset.durationSeconds > 0
        ? Math.max(1, secondsToFrames(asset.durationSeconds, settings.fps))
        : Math.max(1, secondsToFrames(5, settings.fps));

    const clip: AudioClip = {
      id: createRuntimeId('audio-clip'),
      trackId: targetTrack.id,
      kind: 'audio',
      assetId: asset.id,
      startFrame: resolvedStart,
      endFrame: resolvedStart + durationFrames,
      volume: trackType === 'backgroundMusic' ? 0.35 : 1,
      fadeInFrames: 0,
      fadeOutFrames: 0,
      offsetFrames: 0,
      muted: false,
    };

    set((state) => ({
      tracks: state.tracks.map((track) =>
        track.id === targetTrack.id ? {...track, clips: [...track.clips, clip]} : track,
      ),
      selectedClipIds: [clip.id],
      selectedAssetId: null,
    }));

    return clip;
  },

  addMotionClip: (motionId, startFrame, trackId) => {
    const {motions, tracks} = get();
    const motionTrack = tracks.find((t) =>
      trackId ? t.id === trackId : t.type === 'motion',
    );
    if (!motionTrack || motionTrack.locked) return null;

    const def = motions.find((m) => m.id === motionId);
    if (!def) {
      set({motionError: `Motion "${motionId}" is not registered.`});
      return null;
    }

    if (!def.isBuiltIn) {
      void resolveMotionComponent(def).catch(() => undefined);
    }

    const lastEnd = motionTrack.clips.reduce((max, clip) => Math.max(max, clip.endFrame), 0);
    const resolvedStart = Math.max(0, Math.trunc(startFrame ?? lastEnd));
    const resolvedEnd = resolvedStart + Math.max(1, def.defaultDurationInFrames);

    const clip: MotionClip = {
      id: createRuntimeId('motion-clip'),
      trackId: motionTrack.id,
      kind: 'motion',
      motionId: def.id,
      startFrame: resolvedStart,
      endFrame: resolvedEnd,
      props: getDefaultMotionProps(def),
      position: {x: 0, y: 0},
      scale: 1,
    };

    set((state) => ({
      tracks: state.tracks.map((track) =>
        track.id === motionTrack.id ? {...track, clips: [...track.clips, clip]} : track,
      ),
      selectedClipIds: [clip.id],
      selectedAssetId: null,
    }));

    return clip;
  },

  dropLibraryItemOnTrack: (trackId, payload, startFrame) => {
    const track = get().tracks.find((t) => t.id === trackId);
    if (!track || track.locked) return null;
    if (!isLibraryPayloadCompatibleWithTrack(payload, track.type)) return null;

    const safeStart = Math.max(0, Math.trunc(startFrame));
    if (payload.kind === 'motion') {
      return get().addMotionClip(payload.motionId, safeStart, track.id);
    }
    if (payload.kind === 'preset') {
      if (payload.isTransition && (track.type === 'image' || track.type === 'video')) {
        // Snap transition onto the nearest clip boundary on the target track
        let nearestBoundary = safeStart;
        let bestDist = Infinity;
        for (const clip of track.clips) {
          for (const edge of [clip.startFrame, clip.endFrame]) {
            const dist = Math.abs(edge - safeStart);
            if (dist < bestDist) {
              bestDist = dist;
              nearestBoundary = edge;
            }
          }
        }
        const half = Math.floor(Math.max(2, payload.defaultDurationInFrames) / 2);
        const alignedStart = Math.max(0, nearestBoundary - half);
        return get().addPresetClip(payload.presetId, alignedStart, track.id, {
          alignment: 'center',
          durationInFrames: payload.defaultDurationInFrames,
          boundaryFrame: nearestBoundary,
        });
      }
      return get().addPresetClip(payload.presetId, safeStart, track.id);
    }
    if (payload.mediaType === 'image' && track.type === 'image') {
      return get().addImageClip({
        trackId: track.id,
        assetId: payload.assetId,
        startFrame: safeStart,
        endFrame: safeStart + Math.max(1, secondsToFrames(3, get().settings.fps)),
      });
    }
    if (payload.mediaType === 'video' && track.type === 'video') {
      return get().addVideoClip(payload.assetId, safeStart, track.id);
    }
    if (
      payload.mediaType === 'audio' &&
      (track.type === 'narration' ||
        track.type === 'backgroundMusic' ||
        track.type === 'sfx')
    ) {
      return get().addAudioClip(payload.assetId, track.type, safeStart, track.id);
    }
    return null;
  },

  updateClip: (clipId, patch) => {
    const {tracks, assets} = get();
    const located = findClipInTracks(tracks, clipId);
    if (!located) {
      return {ok: false, error: 'Clip not found.'};
    }
    if (located.track.locked) {
      return {ok: false, error: `Track "${located.track.name}" is locked.`};
    }

    const target = located.clip;
    const rawStart =
      typeof patch.startFrame === 'number' ? patch.startFrame : target.startFrame;
    const rawEnd =
      typeof patch.endFrame === 'number' ? patch.endFrame : target.endFrame;

    const rangeCheck = validateFrameRange(rawStart, rawEnd);
    if (!rangeCheck.valid) {
      const error = rangeCheck.error ?? 'Invalid frame range.';
      set({imageTimelineError: error});
      return {ok: false, error};
    }

    let updatedClip: TimelineClip;
    if (target.kind === 'image') {
      updatedClip = {
        ...target,
        ...(patch as Partial<ImageClip>),
        kind: 'image',
        trackId: located.track.id,
        startFrame: rawStart,
        endFrame: rawEnd,
        motionParams:
          patch.motionParams && typeof patch.motionParams === 'object'
            ? {...target.motionParams, ...(patch.motionParams as ImageClip['motionParams'])}
            : target.motionParams,
        position:
          patch.position && typeof patch.position === 'object'
            ? {...target.position, ...(patch.position as ImageClip['position'])}
            : target.position,
      };
    } else if (target.kind === 'motion') {
      const nextPos =
        patch.position && typeof patch.position === 'object'
          ? {
              x: (patch.position as Partial<ImagePosition>).x ?? target.position?.x ?? 0,
              y: (patch.position as Partial<ImagePosition>).y ?? target.position?.y ?? 0,
            }
          : target.position;
      const nextScale =
        typeof patch.scale === 'number' && Number.isFinite(patch.scale) && patch.scale > 0
          ? patch.scale
          : target.scale;
      updatedClip = {
        ...target,
        ...(patch as Partial<MotionClip>),
        kind: 'motion',
        trackId: located.track.id,
        startFrame: rawStart,
        endFrame: rawEnd,
        position: nextPos,
        scale: nextScale,
        props:
          patch.props && typeof patch.props === 'object'
            ? {...target.props, ...(patch.props as MotionClip['props'])}
            : target.props,
      };
    } else if (target.kind === 'video') {
      updatedClip = {
        ...target,
        ...(patch as Partial<VideoClip>),
        kind: 'video',
        trackId: located.track.id,
        startFrame: rawStart,
        endFrame: rawEnd,
        position:
          patch.position && typeof patch.position === 'object'
            ? {...target.position, ...(patch.position as VideoClip['position'])}
            : target.position,
        offsetFrames:
          typeof patch.offsetFrames === 'number'
            ? Math.max(0, Math.trunc(patch.offsetFrames))
            : target.offsetFrames,
        fadeInFrames:
          typeof patch.fadeInFrames === 'number'
            ? Math.max(0, Math.trunc(patch.fadeInFrames))
            : target.fadeInFrames,
        fadeOutFrames:
          typeof patch.fadeOutFrames === 'number'
            ? Math.max(0, Math.trunc(patch.fadeOutFrames))
            : target.fadeOutFrames,
      };
    } else {
      updatedClip = {
        ...target,
        ...(patch as Partial<AudioClip>),
        kind: 'audio',
        trackId: located.track.id,
        startFrame: rawStart,
        endFrame: rawEnd,
        offsetFrames:
          typeof patch.offsetFrames === 'number'
            ? Math.max(0, Math.trunc(patch.offsetFrames))
            : target.offsetFrames,
        fadeInFrames:
          typeof patch.fadeInFrames === 'number'
            ? Math.max(0, Math.trunc(patch.fadeInFrames))
            : target.fadeInFrames,
        fadeOutFrames:
          typeof patch.fadeOutFrames === 'number'
            ? Math.max(0, Math.trunc(patch.fadeOutFrames))
            : target.fadeOutFrames,
      };
    }

    const nextTracks = tracks.map((track) =>
      track.id === located.track.id
        ? {
            ...track,
            clips: track.clips.map((c) => (c.id === clipId ? updatedClip : c)),
          }
        : track,
    );

    const imageClips = getTrackClipsByType(nextTracks, 'image').filter(
      (c): c is ImageClip => c.kind === 'image',
    );
    const imageVal = validateImageClips(imageClips, assets);

    set((state) => {
      const effectiveDuration = computeCompositionDurationInFrames(state.settings, nextTracks);
      return {
        tracks: nextTracks,
        currentFrame: clampFrame(state.currentFrame, effectiveDuration),
        imageTimelineWarnings: imageVal.warnings,
        imageTimelineError: null,
      };
    });

    return {ok: true};
  },

  moveClips: (updates) => {
    if (updates.length === 0) return {ok: true};
    const updateMap = new Map(updates.map((u) => [u.clipId, u]));

    for (const u of updates) {
      const check = validateFrameRange(u.startFrame, u.endFrame);
      if (!check.valid) {
        return {ok: false, error: check.error};
      }
    }

    set((state) => {
      const nextTracks = state.tracks.map((track) => {
        if (track.locked) return track;
        let changed = false;
        const nextClips = track.clips.map((clip) => {
          const next = updateMap.get(clip.id);
          if (!next) return clip;
          changed = true;
          return {
            ...clip,
            startFrame: next.startFrame,
            endFrame: next.endFrame,
          };
        });
        return changed ? {...track, clips: nextClips} : track;
      });
      const effectiveDuration = computeCompositionDurationInFrames(state.settings, nextTracks);
      return {
        tracks: nextTracks,
        currentFrame: clampFrame(state.currentFrame, effectiveDuration),
      };
    });

    return {ok: true};
  },

  duplicateClips: (clipIds) => {
    const {tracks, selectedClipIds} = get();
    const targetIds = new Set(clipIds ?? selectedClipIds);
    if (targetIds.size === 0) return [];

    const created: TimelineClip[] = [];
    const nextTracks = tracks.map((track) => {
      if (track.locked) return track;
      const additions: TimelineClip[] = [];
      for (const clip of track.clips) {
        if (!targetIds.has(clip.id)) continue;
        const dur = Math.max(1, clip.endFrame - clip.startFrame);
        const cloned: TimelineClip = {
          ...clip,
          id: createRuntimeId(`${clip.kind}-clip`),
          startFrame: clip.endFrame,
          endFrame: clip.endFrame + dur,
          ...(clip.kind === 'image'
            ? {
                motionParams: {...clip.motionParams},
                position: {...clip.position},
              }
            : clip.kind === 'video'
              ? {position: {...clip.position}}
              : clip.kind === 'motion'
                ? {
                    props: {...clip.props},
                    position: clip.position ? {...clip.position} : {x: 0, y: 0},
                    ...(clip.presetParams ? {presetParams: {...clip.presetParams}} : {}),
                    ...(clip.transition ? {transition: {...clip.transition}} : {}),
                  }
                : {}),
        } as TimelineClip;
        additions.push(cloned);
        created.push(cloned);
      }
      return additions.length > 0 ? {...track, clips: [...track.clips, ...additions]} : track;
    });

    if (created.length > 0) {
      const current = get();
      set({
        tracks: nextTracks,
        selectedClipIds: created.map((c) => c.id),
        historyPast: [
          ...current.historyPast.slice(-49),
          {tracks: current.tracks, selectedClipIds: current.selectedClipIds},
        ],
        historyFuture: [],
      });
    }

    return created;
  },

  removeClips: (clipIds) => {
    const ids = new Set(clipIds ?? get().selectedClipIds);
    if (ids.size === 0) return;

    set((state) => {
      const nextTracks = state.tracks.map((track) => {
        if (track.locked) return track;
        return {
          ...track,
          clips: track.clips.filter((c) => !ids.has(c.id)),
        };
      });

      const remainingIds = new Set(
        nextTracks.flatMap((t) => t.clips.map((c) => c.id)),
      );
      const effectiveDuration = computeCompositionDurationInFrames(state.settings, nextTracks);
      return {
        tracks: nextTracks,
        selectedClipIds: state.selectedClipIds.filter((id) => remainingIds.has(id)),
        currentFrame: clampFrame(state.currentFrame, effectiveDuration),
        historyPast: [
          ...state.historyPast.slice(-49),
          {tracks: state.tracks, selectedClipIds: state.selectedClipIds},
        ],
        historyFuture: [],
      };
    });
  },

  updateImageClip: (clipId, patch) => get().updateClip(clipId, patch as Record<string, unknown>),

  removeImageClip: (clipId) => get().removeClips([clipId]),

  importImageTimelineFromJson: (rawJson, options) => {
    const mode = options?.mode ?? 'replace';
    const {assets, settings, smartMotionEnabled, tracks} = get();
    const imageTrack = tracks.find((t) => t.type === 'image');
    const result = parseImageTimelineJson(rawJson, assets, settings.fps, {
      smartMotion: smartMotionEnabled,
    });

    if (result.clips.length > 0 && imageTrack && !imageTrack.locked) {
      const mappedNewClips = result.clips.map((c) => ({...c, trackId: imageTrack.id}));
      set((state) => {
        const existingClips =
          mode === 'append'
            ? (state.tracks.find((t) => t.id === imageTrack.id)?.clips.filter(
                (c): c is ImageClip => c.kind === 'image',
              ) ?? [])
            : [];
        const offset =
          mode === 'append'
            ? existingClips.reduce((max, c) => Math.max(max, c.endFrame), 0)
            : 0;
        const shiftedClips =
          offset > 0
            ? mappedNewClips.map((c) => ({
                ...c,
                startFrame: c.startFrame + offset,
                endFrame: c.endFrame + offset,
              }))
            : mappedNewClips;
        const combined = mode === 'append' ? [...existingClips, ...shiftedClips] : shiftedClips;
        const nextClips =
          mode === 'append' && smartMotionEnabled
            ? applySmartMotion(combined, {preserveExisting: true, preserveCustom: true})
            : combined;
        const nextTracks = replaceTrackClipsByType(state.tracks, 'image', nextClips);
        const effectiveDuration = computeCompositionDurationInFrames(state.settings, nextTracks);
        return {
          tracks: nextTracks,
          selectedClipIds: shiftedClips[0] ? [shiftedClips[0].id] : state.selectedClipIds,
          selectedAssetId: null,
          currentFrame: clampFrame(state.currentFrame, effectiveDuration),
          imageTimelineWarnings: result.validation.warnings,
          imageTimelineError: result.validation.errors[0] ?? null,
          projectFeedback: {
            kind: result.validation.errors.length > 0 ? 'warning' : 'info',
            message:
              mode === 'append'
                ? `Appended ${shiftedClips.length} image clip(s) from JSON timing.`
                : `Applied ${shiftedClips.length} image clip(s) from JSON timing.`,
          },
        };
      });
    } else {
      set({
        imageTimelineWarnings: result.validation.warnings,
        imageTimelineError:
          imageTrack?.locked
            ? 'Image track is locked.'
            : (result.validation.errors[0] ?? null),
      });
    }

    return result;
  },

  addFolderImagesToTimeline: (folder, durationPerImageSeconds = 3) => {
    const {assets, tracks, settings, smartMotionEnabled} = get();
    const imageTrack = tracks.find((t) => t.type === 'image');
    if (!imageTrack || imageTrack.locked) {
      set({imageTimelineError: 'Image track is locked.'});
      return [];
    }

    const normalizedFolder = folder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const matchingImages = sortMediaAssetsNaturally(
      assets.filter((asset) => {
        if (asset.type !== 'image' || asset.missing) return false;
        const assetFolder = (asset.folder ?? '').replace(/\\/g, '/');
        if (!normalizedFolder) {
          return assetFolder === '';
        }
        return assetFolder === normalizedFolder || assetFolder.startsWith(`${normalizedFolder}/`);
      }),
    );

    if (matchingImages.length === 0) {
      set({
        projectFeedback: {
          kind: 'warning',
          message: normalizedFolder
            ? `No valid images found in folder "${normalizedFolder}".`
            : 'No valid images found in root folder.',
        },
      });
      return [];
    }

    const existingImageClips = imageTrack.clips.filter((c): c is ImageClip => c.kind === 'image');
    let cursorFrame = existingImageClips.reduce((max, clip) => Math.max(max, clip.endFrame), 0);
    const clipDurationFrames = Math.max(1, secondsToFrames(durationPerImageSeconds, settings.fps));

    const addedClips: ImageClip[] = matchingImages.map((asset) => {
      const startFrame = cursorFrame;
      const endFrame = startFrame + clipDurationFrames;
      cursorFrame = endFrame;
      return createImageClip({
        trackId: imageTrack.id,
        assetId: asset.id,
        startFrame,
        endFrame,
      });
    });

    const combined = smartMotionEnabled
      ? applySmartMotion([...existingImageClips, ...addedClips], {
          preserveExisting: true,
          preserveCustom: true,
        })
      : [...existingImageClips, ...addedClips];
    const validation = validateImageClips(combined, assets);

    set((state) => {
      const nextTracks = state.tracks.map((track) =>
        track.id === imageTrack.id ? {...track, clips: combined} : track,
      );
      const effectiveDuration = computeCompositionDurationInFrames(state.settings, nextTracks);
      return {
        tracks: nextTracks,
        selectedClipIds: [addedClips[0].id],
        selectedAssetId: null,
        currentFrame: clampFrame(state.currentFrame, effectiveDuration),
        imageTimelineWarnings: validation.warnings,
        imageTimelineError: validation.errors[0] ?? null,
        projectFeedback: {
          kind: 'info',
          message: `Added ${addedClips.length} image(s) from "${normalizedFolder || 'All Media'}" sequentially to timeline.`,
        },
      };
    });

    return addedClips;
  },

  openImageTimelineModal: (initialJson) => {
    suppressDirtyTracking = true;
    rawSet((state) => ({
      imageTimelineModalOpen: true,
      imageTimelineJsonDraft:
        initialJson !== undefined ? initialJson : state.imageTimelineJsonDraft,
    }));
    suppressDirtyTracking = false;
  },

  closeImageTimelineModal: () => {
    suppressDirtyTracking = true;
    rawSet({imageTimelineModalOpen: false});
    suppressDirtyTracking = false;
  },

  setImageTimelineJsonDraft: (draft) => {
    suppressDirtyTracking = true;
    rawSet({imageTimelineJsonDraft: draft});
    suppressDirtyTracking = false;
  },

  toggleSmartMotion: (enabled) => {
    const nextEnabled = enabled ?? !get().smartMotionEnabled;
    set((state) => {
      if (!nextEnabled) {
        return {smartMotionEnabled: false};
      }
      const nextTracks = state.tracks.map((track) => {
        if (track.type !== 'image' || track.locked) return track;
        const imgClips = track.clips.filter((c): c is ImageClip => c.kind === 'image');
        return {...track, clips: applySmartMotion(imgClips)};
      });
      return {
        smartMotionEnabled: true,
        tracks: nextTracks,
      };
    });
  },

  applySmartMotionNow: () => {
    set((state) => {
      let updatedCount = 0;
      const nextTracks = state.tracks.map((track) => {
        if (track.type !== 'image' || track.locked) return track;
        const imgClips = track.clips.filter((c): c is ImageClip => c.kind === 'image');
        updatedCount += imgClips.length;
        return {...track, clips: applySmartMotion(imgClips)};
      });
      return {
        tracks: nextTracks,
        projectFeedback:
          updatedCount > 0
            ? {
                kind: 'info',
                message: `Assigned fresh random zoom/pan effects to ${updatedCount} image(s).`,
              }
            : state.projectFeedback,
      };
    });
  },

  randomizeImageClipMotion: (clipId) => {
    set((state) => {
      const nextTracks = state.tracks.map((track) => {
        if (track.type !== 'image' || track.locked) return track;
        const imgClips = [...track.clips]
          .filter((c): c is ImageClip => c.kind === 'image')
          .sort((a, b) => a.startFrame - b.startFrame);
        const idx = imgClips.findIndex((c) => c.id === clipId);
        if (idx === -1) return track;

        const target = imgClips[idx];
        const prev = imgClips[idx - 1];
        const next = imgClips[idx + 1];
        const exclude: ImageClip['motionType'][] = [target.motionType];
        if (prev) exclude.push(prev.motionType);
        if (next) exclude.push(next.motionType);

        const picked = pickRandomImageMotion({exclude});
        return {
          ...track,
          clips: track.clips.map((clip) =>
            clip.id === clipId && clip.kind === 'image'
              ? {
                  ...clip,
                  motionType: picked.motionType,
                  motionParams: {
                    intensity: picked.intensity,
                    easing: picked.easing,
                  },
                }
              : clip,
          ),
        };
      });
      return {tracks: nextTracks};
    });
  },

  clearImageTimelineFeedback: () => {
    set({imageTimelineWarnings: [], imageTimelineError: null});
  },

  loadMotions: async () => {
    set({isLoadingMotions: true, motionError: null});
    try {
      const {motions, invalidFolders} = await scanAndListMotions();
      set({
        motions,
        invalidMotionFolders: invalidFolders,
        isLoadingMotions: false,
      });
    } catch (err) {
      set({
        isLoadingMotions: false,
        motionError: err instanceof Error ? err.message : 'Failed to load motions.',
      });
    }
  },

  importMotionPackage: async (files, metadata) => {
    set({motionError: null});
    try {
      const imported = await importMotionFiles(files, metadata);
      invalidateCustomMotionCache(imported.id);
      await resolveMotionComponent(imported, true).catch(() => undefined);
      await get().loadMotions();
      return imported;
    } catch (err) {
      set({
        motionError: err instanceof Error ? err.message : 'Failed to import motion package.',
      });
      return null;
    }
  },

  deleteCustomMotion: async (motionId) => {
    set({motionError: null});
    try {
      await deleteCustomMotionApi(motionId);
      invalidateCustomMotionCache(motionId);
      set((state) => ({
        motions: state.motions.filter((m) => m.id !== motionId),
        tracks: state.tracks.map((track) =>
          track.type === 'motion'
            ? {
                ...track,
                clips: track.clips.filter(
                  (c) => !(c.kind === 'motion' && c.motionId === motionId),
                ),
              }
            : track,
        ),
      }));
    } catch (err) {
      set({
        motionError: err instanceof Error ? err.message : 'Failed to delete motion.',
      });
    }
  },

  openMotionEditor: (motionId) => {
    const firstId = motionId ?? get().motions[0]?.id ?? null;
    set({
      motionEditorOpen: true,
      editorMotionId: firstId,
    });
  },

  closeMotionEditor: () => {
    set({motionEditorOpen: false});
  },

  clearMotionError: () => {
    set({motionError: null});
  },

  updateMotionClip: (clipId, patch) => get().updateClip(clipId, patch as Record<string, unknown>),

  removeMotionClip: (clipId) => get().removeClips([clipId]),

  toggleFavoritePreset: (presetId) => {
    const state = get();
    const exists = state.favoritePresetIds.includes(presetId);
    const nextFavorites = exists
      ? state.favoritePresetIds.filter((id) => id !== presetId)
      : [presetId, ...state.favoritePresetIds];
    savePresetPrefsToStorage({
      favoriteIds: nextFavorites,
      recentIds: state.recentPresetIds,
    });
    suppressDirtyTracking = true;
    rawSet({favoritePresetIds: nextFavorites});
    suppressDirtyTracking = false;
  },

  markPresetUsed: (presetId) => {
    const state = get();
    const nextRecents = [
      presetId,
      ...state.recentPresetIds.filter((id) => id !== presetId),
    ].slice(0, 12);
    savePresetPrefsToStorage({
      favoriteIds: state.favoritePresetIds,
      recentIds: nextRecents,
    });
    suppressDirtyTracking = true;
    rawSet({recentPresetIds: nextRecents});
    suppressDirtyTracking = false;
  },

  addPresetClip: (presetId, startFrame, trackId, options) => {
    const state = get();
    const presetDef = getPresetById(presetId, state.userPresets);
    if (!presetDef) {
      set({motionError: `Motion preset "${presetId}" was not found.`});
      return null;
    }

    const isTransition = presetDef.compatibility.kind === 'transition';
    const targetTrack = trackId
      ? state.tracks.find((t) => t.id === trackId)
      : state.tracks.find((t) => t.type === 'motion' && !t.locked);

    if (!targetTrack || targetTrack.locked) {
      set({
        projectFeedback: {
          kind: 'warning',
          message: 'No unlocked compatible track available. Add a Motion track first.',
        },
      });
      return null;
    }

    const durationFrames = Math.max(
      1,
      Math.trunc(options?.durationInFrames ?? presetDef.defaultDurationInFrames),
    );
    const resolvedStart = Math.max(0, Math.trunc(startFrame ?? state.currentFrame));
    const mergedParams = mergePresetDefaults(presetDef);
    mergedParams.totalDuration = Number((durationFrames / Math.max(1, state.settings.fps)).toFixed(2));

    const clip: MotionClip = {
      id: createRuntimeId('preset-clip'),
      trackId: targetTrack.id,
      kind: 'motion',
      motionId: presetDef.id,
      presetId: presetDef.id,
      presetSchemaVersion: presetDef.schemaVersion,
      presetParams: mergedParams,
      isTransition,
      ...(isTransition
        ? {
            transition: {
              durationInFrames: durationFrames,
              alignment: options?.alignment ?? 'center',
              targetTrackId: targetTrack.id,
              boundaryFrame: options?.boundaryFrame ?? resolvedStart + Math.floor(durationFrames / 2),
            },
          }
        : {}),
      startFrame: resolvedStart,
      endFrame: resolvedStart + durationFrames,
      props: {},
      position: {x: 0, y: 0},
      scale: 1,
    };

    const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    const nextRecents = [
      presetDef.id,
      ...state.recentPresetIds.filter((id) => id !== presetDef.id),
    ].slice(0, 12);
    savePresetPrefsToStorage({
      favoriteIds: state.favoritePresetIds,
      recentIds: nextRecents,
    });

    set({
      tracks: state.tracks.map((track) =>
        track.id === targetTrack.id ? {...track, clips: [...track.clips, clip]} : track,
      ),
      selectedClipIds: [clip.id],
      selectedAssetId: null,
      recentPresetIds: nextRecents,
      historyPast: [...state.historyPast.slice(-49), snapshot],
      historyFuture: [],
    });

    return clip;
  },

  pushHistorySnapshot: () => {
    const state = get();
    const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    rawSet({
      historyPast: [...state.historyPast.slice(-49), snapshot],
      historyFuture: [],
    });
  },

  updatePresetClipParam: (clipId, key, value) => {
    return get().updatePresetClipParams(clipId, {[key]: value}, {recordHistory: true});
  },

  updatePresetClipParams: (clipId, patch, options) => {
    const state = get();
    const located = findClipInTracks(state.tracks, clipId);
    if (!located || located.clip.kind !== 'motion') {
      return {ok: false, error: 'Preset clip not found.'};
    }
    if (located.track.locked) {
      return {ok: false, error: `Track "${located.track.name}" is locked.`};
    }
    const target = located.clip;
    const nextParams = {...(target.presetParams ?? {}), ...patch};

    let nextEndFrame = target.endFrame;
    let nextTransition = target.transition;
    const durVal = patch.totalDuration;
    if (typeof durVal === 'number' && Number.isFinite(durVal) && durVal >= 0.2) {
      const nextDurFrames = Math.max(1, Math.round(durVal * Math.max(1, state.settings.fps)));
      nextEndFrame = target.startFrame + nextDurFrames;
      if (target.isTransition && target.transition) {
        nextTransition = {...target.transition, durationInFrames: nextDurFrames};
      }
    }

    const updatedClip: MotionClip = {
      ...target,
      endFrame: nextEndFrame,
      presetParams: nextParams,
      ...(nextTransition ? {transition: nextTransition} : {}),
    };

    const nextTracks = state.tracks.map((track) =>
      track.id === located.track.id
        ? {...track, clips: track.clips.map((c) => (c.id === clipId ? updatedClip : c))}
        : track,
    );

    if (options?.recordHistory !== false) {
      const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
      set({
        tracks: nextTracks,
        historyPast: [...state.historyPast.slice(-49), snapshot],
        historyFuture: [],
      });
    } else {
      set({tracks: nextTracks});
    }
    return {ok: true};
  },

  updatePresetTransition: (clipId, patch) => {
    const state = get();
    const located = findClipInTracks(state.tracks, clipId);
    if (!located || located.clip.kind !== 'motion' || !located.clip.isTransition) {
      return {ok: false, error: 'Transition clip not found.'};
    }
    if (located.track.locked) {
      return {ok: false, error: `Track "${located.track.name}" is locked.`};
    }
    const target = located.clip;
    const prevDur = Math.max(1, target.endFrame - target.startFrame);
    const nextDur = Math.max(2, Math.trunc(patch.durationInFrames ?? target.transition?.durationInFrames ?? prevDur));
    const nextAlign = patch.alignment ?? target.transition?.alignment ?? 'center';
    const boundary =
      target.transition?.boundaryFrame ?? target.startFrame + Math.floor(prevDur / 2);

    const nextStart =
      nextAlign === 'start'
        ? boundary
        : nextAlign === 'end'
          ? Math.max(0, boundary - nextDur)
          : Math.max(0, boundary - Math.floor(nextDur / 2));
    const nextEnd = nextStart + nextDur;

    const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    const updatedClip: MotionClip = {
      ...target,
      startFrame: nextStart,
      endFrame: nextEnd,
      presetParams: {
        ...(target.presetParams ?? {}),
        totalDuration: Number((nextDur / Math.max(1, state.settings.fps)).toFixed(2)),
      },
      transition: {
        durationInFrames: nextDur,
        alignment: nextAlign,
        targetTrackId: target.transition?.targetTrackId ?? located.track.id,
        boundaryFrame: boundary,
      },
    };
    set({
      tracks: state.tracks.map((t) =>
        t.id === located.track.id
          ? {...t, clips: t.clips.map((c) => (c.id === clipId ? updatedClip : c))}
          : t,
      ),
      historyPast: [...state.historyPast.slice(-49), snapshot],
      historyFuture: [],
    });
    return {ok: true};
  },

  replacePresetTransition: (clipId, newPresetId) => {
    const state = get();
    const located = findClipInTracks(state.tracks, clipId);
    if (!located || located.clip.kind !== 'motion' || !located.clip.isTransition) {
      return {ok: false, error: 'Transition clip not found.'};
    }
    if (located.track.locked) {
      return {ok: false, error: `Track "${located.track.name}" is locked.`};
    }
    const newPreset = getPresetById(newPresetId, state.userPresets);
    if (!newPreset || newPreset.compatibility.kind !== 'transition') {
      return {ok: false, error: 'Target transition preset not found.'};
    }
    const target = located.clip;
    const durFrames = Math.max(1, target.endFrame - target.startFrame);
    const preservedParams: Record<string, unknown> = {
      ...newPreset.defaultValues,
      totalDuration: Number((durFrames / Math.max(1, state.settings.fps)).toFixed(2)),
      reverseTransition: Boolean(target.presetParams?.reverseTransition),
      freezeFallback: Boolean(target.presetParams?.freezeFallback),
    };
    const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    const updatedClip: MotionClip = {
      ...target,
      motionId: newPreset.id,
      presetId: newPreset.id,
      presetSchemaVersion: newPreset.schemaVersion,
      presetParams: preservedParams,
    };
    set({
      tracks: state.tracks.map((t) =>
        t.id === located.track.id
          ? {...t, clips: t.clips.map((c) => (c.id === clipId ? updatedClip : c))}
          : t,
      ),
      historyPast: [...state.historyPast.slice(-49), snapshot],
      historyFuture: [],
    });
    return {ok: true};
  },

  replacePresetClip: (clipId, newPresetId) => {
    const state = get();
    const located = findClipInTracks(state.tracks, clipId);
    if (!located || located.clip.kind !== 'motion' || !located.clip.presetId) {
      return {ok: false, error: 'Preset clip not found.'};
    }
    if (located.clip.isTransition) {
      return get().replacePresetTransition(clipId, newPresetId);
    }
    if (located.track.locked) {
      return {ok: false, error: `Track "${located.track.name}" is locked.`};
    }
    const newPreset = getPresetById(newPresetId, state.userPresets);
    if (!newPreset || newPreset.compatibility.kind === 'transition') {
      return {ok: false, error: 'Target overlay preset not found.'};
    }

    const target = located.clip;
    const durFrames = Math.max(1, target.endFrame - target.startFrame);
    const oldParams = target.presetParams ?? {};
    const nextParams: Record<string, unknown> = {...newPreset.defaultValues};

    // Preserve compatible shared transform/style/animation fields when present in target schema
    const sharedPreserveKeys = new Set([
      'posX',
      'posY',
      'scale',
      'scaleX',
      'scaleY',
      'rotation',
      'alignment',
      'opacity',
      'accentColor',
      'bgColor',
      'bgOpacity',
      'textColor',
      'fontFamily',
      'cornerRadius',
      'designStyle',
      'entryStyle',
      'exitStyle',
      'lifecycleMode',
    ]);
    for (const field of newPreset.parameterSchema) {
      if (sharedPreserveKeys.has(field.key) && oldParams[field.key] !== undefined) {
        nextParams[field.key] = oldParams[field.key];
      }
    }
    nextParams.totalDuration = Number((durFrames / Math.max(1, state.settings.fps)).toFixed(2));

    const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    const updatedClip: MotionClip = {
      ...target,
      motionId: newPreset.id,
      presetId: newPreset.id,
      presetSchemaVersion: newPreset.schemaVersion,
      presetParams: nextParams,
    };

    set({
      tracks: state.tracks.map((t) =>
        t.id === located.track.id
          ? {...t, clips: t.clips.map((c) => (c.id === clipId ? updatedClip : c))}
          : t,
      ),
      historyPast: [...state.historyPast.slice(-49), snapshot],
      historyFuture: [],
    });
    return {ok: true};
  },

  copyClipProperties: (clipId) => {
    const state = get();
    const located = findClipInTracks(state.tracks, clipId);
    if (!located || located.clip.kind !== 'motion') return false;
    const clip = located.clip;
    suppressDirtyTracking = true;
    rawSet({
      copiedClipProperties: {
        presetId: clip.presetId,
        presetParams: clip.presetParams ? {...clip.presetParams} : undefined,
        position: clip.position ? {...clip.position} : {x: 0, y: 0},
        scale: clip.scale ?? 1,
      },
    });
    suppressDirtyTracking = false;
    return true;
  },

  pasteClipProperties: (clipId) => {
    const state = get();
    if (!state.copiedClipProperties) {
      return {ok: false, error: 'No copied clip properties available.'};
    }
    const located = findClipInTracks(state.tracks, clipId);
    if (!located || located.clip.kind !== 'motion') {
      return {ok: false, error: 'Target motion clip not found.'};
    }
    if (located.track.locked) {
      return {ok: false, error: `Track "${located.track.name}" is locked.`};
    }

    const target = located.clip;
    const copied = state.copiedClipProperties;
    const targetPreset = target.presetId
      ? getPresetById(target.presetId, state.userPresets)
      : null;

    const nextParams: Record<string, unknown> = {...(target.presetParams ?? {})};
    if (copied.presetParams) {
      const allowedKeys = targetPreset
        ? new Set(targetPreset.parameterSchema.map((f) => f.key))
        : null;
      for (const [k, v] of Object.entries(copied.presetParams)) {
        if (k === 'totalDuration') continue;
        if (!allowedKeys || allowedKeys.has(k)) {
          nextParams[k] = v;
        }
      }
    }

    const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    const updatedClip: MotionClip = {
      ...target,
      position: copied.position ? {...copied.position} : target.position,
      scale: copied.scale ?? target.scale,
      presetParams: nextParams,
    };

    set({
      tracks: state.tracks.map((t) =>
        t.id === located.track.id
          ? {...t, clips: t.clips.map((c) => (c.id === clipId ? updatedClip : c))}
          : t,
      ),
      historyPast: [...state.historyPast.slice(-49), snapshot],
      historyFuture: [],
    });
    return {ok: true};
  },

  resetPresetClipSection: (clipId, section) => {
    const state = get();
    const located = findClipInTracks(state.tracks, clipId);
    if (!located || located.clip.kind !== 'motion' || !located.clip.presetId) return;
    if (located.track.locked) return;
    const presetDef = getPresetById(located.clip.presetId, state.userPresets);
    if (!presetDef) return;
    const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    const nextParams = resetPresetSectionParams(presetDef, located.clip.presetParams, section);
    const nextEnd =
      section === 'animation'
        ? located.clip.startFrame + Math.max(1, presetDef.defaultDurationInFrames)
        : located.clip.endFrame;
    set({
      tracks: state.tracks.map((t) =>
        t.id === located.track.id
          ? {
              ...t,
              clips: t.clips.map((c) =>
                c.id === clipId ? {...located.clip, endFrame: nextEnd, presetParams: nextParams} : c,
              ),
            }
          : t,
      ),
      historyPast: [...state.historyPast.slice(-49), snapshot],
      historyFuture: [],
    });
  },

  resetPresetClipAll: (clipId) => {
    const state = get();
    const located = findClipInTracks(state.tracks, clipId);
    if (!located || located.clip.kind !== 'motion' || !located.clip.presetId) return;
    if (located.track.locked) return;
    const presetDef = getPresetById(located.clip.presetId, state.userPresets);
    if (!presetDef) return;
    const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    const nextParams = resetAllPresetParams(presetDef);
    set({
      tracks: state.tracks.map((t) =>
        t.id === located.track.id
          ? {
              ...t,
              clips: t.clips.map((c) =>
                c.id === clipId
                  ? {
                      ...located.clip,
                      endFrame: located.clip.startFrame + Math.max(1, presetDef.defaultDurationInFrames),
                      presetParams: nextParams,
                      position: {x: 0, y: 0},
                      scale: 1,
                    }
                  : c,
              ),
            }
          : t,
      ),
      historyPast: [...state.historyPast.slice(-49), snapshot],
      historyFuture: [],
    });
  },

  resetClipToOriginalBuiltIn: (clipId) => {
    const state = get();
    const located = findClipInTracks(state.tracks, clipId);
    if (!located || located.clip.kind !== 'motion' || !located.clip.presetId) return;
    if (located.track.locked) return;
    const currentDef = getPresetById(located.clip.presetId, state.userPresets);
    if (!currentDef) return;
    const baseId = currentDef.isUserPreset && currentDef.sourcePresetId ? currentDef.sourcePresetId : currentDef.id;
    const builtInDef = getPresetById(baseId);
    if (!builtInDef) return;
    const snapshot = {tracks: state.tracks, selectedClipIds: state.selectedClipIds};
    const nextParams = resetAllPresetParams(builtInDef);
    set({
      tracks: state.tracks.map((t) =>
        t.id === located.track.id
          ? {
              ...t,
              clips: t.clips.map((c) =>
                c.id === clipId
                  ? {
                      ...located.clip,
                      motionId: builtInDef.id,
                      presetId: builtInDef.id,
                      presetSchemaVersion: builtInDef.schemaVersion,
                      endFrame:
                        located.clip.startFrame + Math.max(1, builtInDef.defaultDurationInFrames),
                      presetParams: nextParams,
                      position: {x: 0, y: 0},
                      scale: 1,
                    }
                  : c,
              ),
            }
          : t,
      ),
      historyPast: [...state.historyPast.slice(-49), snapshot],
      historyFuture: [],
    });
  },

  savePresetFromClip: (clipId, nameOrOptions, description) => {
    const state = get();
    const located = findClipInTracks(state.tracks, clipId);
    if (!located || located.clip.kind !== 'motion' || !located.clip.presetId) return null;
    const sourceDef = getPresetById(located.clip.presetId, state.userPresets);
    if (!sourceDef) return null;
    const opts =
      typeof nameOrOptions === 'string'
        ? {name: nameOrOptions, description}
        : nameOrOptions;
    const saved = createUserPresetFromInstance({
      sourcePreset: sourceDef,
      currentParams: located.clip.presetParams,
      name: opts.name,
      description: opts.description,
      category: opts.category,
      thumbnailDataUrl: opts.thumbnailDataUrl,
      durationInFrames: located.clip.endFrame - located.clip.startFrame,
    });
    const nextUserPresets = [saved, ...state.userPresets];
    saveUserPresetsToStorage(nextUserPresets);
    set({
      userPresets: nextUserPresets,
      projectFeedback: {
        kind: 'info',
        message: `Saved custom preset "${saved.name}".`,
      },
    });
    return saved;
  },

  duplicateUserPreset: (presetId) => {
    const state = get();
    const target = state.userPresets.find((p) => p.id === presetId);
    if (!target) return null;
    const copy = duplicateSerializedUserPreset(target);
    const nextUserPresets = [copy, ...state.userPresets];
    saveUserPresetsToStorage(nextUserPresets);
    set({
      userPresets: nextUserPresets,
      projectFeedback: {
        kind: 'info',
        message: `Duplicated preset "${copy.name}".`,
      },
    });
    return copy;
  },

  renameUserPreset: (presetId, name) => {
    const clean = name.trim();
    if (!clean) return false;
    return get().updateUserPreset(presetId, {name: clean});
  },

  updateUserPreset: (presetId, patch) => {
    const state = get();
    const existing = state.userPresets.find((p) => p.id === presetId);
    if (!existing) return false;
    const nextUserPresets = state.userPresets.map((p) =>
      p.id === presetId
        ? {
            ...p,
            ...(patch.name !== undefined && patch.name.trim() ? {name: patch.name.trim()} : {}),
            ...(patch.description !== undefined ? {description: patch.description.trim()} : {}),
            ...(patch.category !== undefined ? {category: patch.category} : {}),
            ...(patch.thumbnailDataUrl !== undefined
              ? {thumbnailDataUrl: patch.thumbnailDataUrl || undefined}
              : {}),
          }
        : p,
    );
    saveUserPresetsToStorage(nextUserPresets);
    set({userPresets: nextUserPresets});
    return true;
  },

  importUserPresets: (rawJson) => {
    const result = parseImportedUserPresetsJson(rawJson);
    if (!result.ok || result.presets.length === 0) {
      return {ok: false, importedCount: 0, error: result.error ?? 'Failed to import presets.'};
    }
    const state = get();
    const nextUserPresets = [...result.presets, ...state.userPresets];
    saveUserPresetsToStorage(nextUserPresets);
    set({
      userPresets: nextUserPresets,
      projectFeedback: {
        kind: 'info',
        message: `Imported ${result.presets.length} custom preset${result.presets.length === 1 ? '' : 's'}.`,
      },
    });
    return {ok: true, importedCount: result.presets.length};
  },

  exportUserPresets: (presetIds) => {
    const state = get();
    const targetList =
      presetIds && presetIds.length > 0
        ? state.userPresets.filter((p) => presetIds.includes(p.id))
        : state.userPresets;
    return exportUserPresetsJson(targetList);
  },

  deleteUserPreset: (presetId) => {
    const state = get();
    const nextUserPresets = state.userPresets.filter((p) => p.id !== presetId);
    saveUserPresetsToStorage(nextUserPresets);
    set({
      userPresets: nextUserPresets,
      favoritePresetIds: state.favoritePresetIds.filter((id) => id !== presetId),
      recentPresetIds: state.recentPresetIds.filter((id) => id !== presetId),
    });
  },

  updateMotionBrand: (patch) => {
    const prevBrand = get().settings.motionBrand ?? DEFAULT_MOTION_BRAND;
    return get().updateSettings({
      motionBrand: {
        ...prevBrand,
        ...patch,
      },
    });
  },
  };
});
