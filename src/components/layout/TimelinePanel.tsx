import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {useProjectStore} from '../../store/projectStore';
import {fetchWaveformPeaks} from '../../services/waveformApi';
import type {MediaAsset} from '../../types/media';
import {getAllPresets} from '../../presets/registry';
import {
  IMAGE_MOTION_SHORT_LABELS,
  isLibraryPayloadCompatibleWithTrack,
  TRACK_TYPE_LABELS,
  TRACK_TYPES,
  type LibraryDragPayload,
  type TimelineClip,
  type TrackType,
} from '../../types/timeline';
import {
  clampFrame,
  formatSecondsFixed,
  formatTimecode,
  framesToPixels,
  pixelsToFrames,
} from '../../utils/timing';
import {validateTimeline} from '../../utils/validation';
import {
  Button,
  IconAlert,
  IconButton,
  IconCopy,
  IconEye,
  IconEyeOff,
  IconFileCode,
  IconImage,
  IconLock,
  IconMagnet,
  IconMic,
  IconMotion,
  IconMusic,
  IconPlus,
  IconShuffle,
  IconTrash,
  IconVideo,
  IconVolume,
  IconVolumeMute,
  IconWaveform,
  IconZoomIn,
  IconZoomOut,
  Panel,
} from '../ui';

const TRACK_VISUAL_META: Record<
  TrackType,
  {accentVar: string; icon: ReactNode; clipStyle: string; selectedClipStyle: string}
> = {
  image: {
    accentVar: 'var(--studio-track-image)',
    icon: <IconImage size={13} />,
    clipStyle: 'bg-sky-950/75 border-sky-700/75 text-sky-100 hover:bg-sky-900/75',
    selectedClipStyle: 'bg-sky-600/45 border-sky-300 text-white',
  },
  video: {
    accentVar: 'var(--studio-track-video)',
    icon: <IconVideo size={13} />,
    clipStyle: 'bg-indigo-950/75 border-indigo-700/75 text-indigo-100 hover:bg-indigo-900/75',
    selectedClipStyle: 'bg-indigo-600/45 border-indigo-300 text-white',
  },
  motion: {
    accentVar: 'var(--studio-track-motion)',
    icon: <IconMotion size={13} />,
    clipStyle: 'bg-violet-950/75 border-violet-700/75 text-violet-100 hover:bg-violet-900/75',
    selectedClipStyle: 'bg-violet-600/45 border-violet-300 text-white',
  },
  narration: {
    accentVar: 'var(--studio-track-narration)',
    icon: <IconMic size={13} />,
    clipStyle: 'bg-emerald-950/75 border-emerald-700/75 text-emerald-100 hover:bg-emerald-900/75',
    selectedClipStyle: 'bg-emerald-600/45 border-emerald-300 text-white',
  },
  backgroundMusic: {
    accentVar: 'var(--studio-track-music)',
    icon: <IconMusic size={13} />,
    clipStyle: 'bg-amber-950/75 border-amber-700/75 text-amber-100 hover:bg-amber-900/75',
    selectedClipStyle: 'bg-amber-600/45 border-amber-300 text-white',
  },
  sfx: {
    accentVar: 'var(--studio-track-sfx)',
    icon: <IconWaveform size={13} />,
    clipStyle: 'bg-teal-950/75 border-teal-700/75 text-teal-100 hover:bg-teal-900/75',
    selectedClipStyle: 'bg-teal-600/45 border-teal-300 text-white',
  },
};

const BASE_PX_PER_SECOND = 60;
const SNAP_THRESHOLD_PX = 6;

interface ClipWaveformProps {
  projectId: string;
  asset: MediaAsset | undefined;
  fps: number;
  startFrame: number;
  endFrame: number;
  offsetFrames: number;
  volume: number;
  muted: boolean;
  fadeInFrames: number;
  fadeOutFrames: number;
}

function ClipWaveform({
  projectId,
  asset,
  fps,
  startFrame,
  endFrame,
  offsetFrames,
  volume,
  muted,
  fadeInFrames,
  fadeOutFrames,
}: ClipWaveformProps) {
  const [peaks, setPeaks] = useState<number[]>([]);

  useEffect(() => {
    if (!asset || asset.missing || (asset.type !== 'audio' && asset.type !== 'video')) {
      setPeaks([]);
      return;
    }
    let cancelled = false;
    void fetchWaveformPeaks(projectId, asset.id, 160).then((res) => {
      if (!cancelled && res.available && res.peaks.length > 0) {
        setPeaks(res.peaks);
      } else if (!cancelled) {
        setPeaks([]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, asset]);

  const clipFrames = Math.max(1, endFrame - startFrame);
  const slicedPeaks = useMemo(() => {
    if (peaks.length === 0) return [];
    const totalSourceFrames =
      asset?.durationSeconds && asset.durationSeconds > 0
        ? Math.max(1, asset.durationSeconds * fps)
        : clipFrames;
    const startRatio = Math.max(0, Math.min(1, offsetFrames / totalSourceFrames));
    const endRatio = Math.max(
      startRatio + 0.02,
      Math.min(1, (offsetFrames + clipFrames) / totalSourceFrames),
    );
    const startIdx = Math.floor(startRatio * peaks.length);
    const endIdx = Math.max(startIdx + 1, Math.ceil(endRatio * peaks.length));
    return peaks.slice(startIdx, endIdx);
  }, [peaks, asset?.durationSeconds, fps, offsetFrames, clipFrames]);

  if (slicedPeaks.length === 0) return null;

  const gainScale = muted ? 0.15 : Math.min(1.4, Math.max(0.1, volume));
  const fadeInPct = Math.min(100, (fadeInFrames / clipFrames) * 100);
  const fadeOutPct = Math.min(100, (fadeOutFrames / clipFrames) * 100);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden opacity-45"
    >
      <svg
        viewBox={`0 0 ${slicedPeaks.length} 24`}
        preserveAspectRatio="none"
        className="w-full h-full"
      >
        {slicedPeaks.map((peak, idx) => {
          const h = Math.max(1.2, Math.min(22, peak * 20 * gainScale));
          const y = 12 - h / 2;
          return (
            <rect
              key={idx}
              x={idx}
              y={y}
              width={0.72}
              height={h}
              fill="currentColor"
              opacity={muted ? 0.35 : 0.85}
            />
          );
        })}
      </svg>

      {fadeInFrames > 0 ? (
        <div
          style={{
            width: `${fadeInPct}%`,
            clipPath: 'polygon(0 0, 100% 0, 0 100%)',
          }}
          className="absolute inset-y-0 left-0 bg-black/45"
        />
      ) : null}
      {fadeOutFrames > 0 ? (
        <div
          style={{
            width: `${fadeOutPct}%`,
            clipPath: 'polygon(0 0, 100% 0, 100% 100%)',
          }}
          className="absolute inset-y-0 right-0 bg-black/45"
        />
      ) : null}
    </div>
  );
}

interface DragSession {
  mode: 'move' | 'resize-left' | 'resize-right';
  anchorClipId: string;
  startClientX: number;
  initialClips: Array<{
    clipId: string;
    trackId: string;
    startFrame: number;
    endFrame: number;
  }>;
  snapCandidates: number[];
}

export function TimelinePanel() {
  const projectId = useProjectStore((state) => state.projectId);
  const settings = useProjectStore((state) => state.settings);
  const assets = useProjectStore((state) => state.assets);
  const motions = useProjectStore((state) => state.motions);
  const tracks = useProjectStore((state) => state.tracks);
  const selectedClipIds = useProjectStore((state) => state.selectedClipIds);
  const snapToFrames = useProjectStore((state) => state.snapToFrames);
  const draggingLibraryItem = useProjectStore((state) => state.draggingLibraryItem);
  const smartMotionEnabled = useProjectStore((state) => state.smartMotionEnabled);
  const imageTimelineWarnings = useProjectStore((state) => state.imageTimelineWarnings);
  const imageTimelineError = useProjectStore((state) => state.imageTimelineError);
  const currentFrame = useProjectStore((state) => state.currentFrame);
  const isPlaying = useProjectStore((state) => state.isPlaying);

  const setCurrentFrame = useProjectStore((state) => state.setCurrentFrame);
  const setIsPlaying = useProjectStore((state) => state.setIsPlaying);
  const selectClip = useProjectStore((state) => state.selectClip);
  const clearClipSelection = useProjectStore((state) => state.clearClipSelection);
  const toggleTrackLocked = useProjectStore((state) => state.toggleTrackLocked);
  const toggleTrackMuted = useProjectStore((state) => state.toggleTrackMuted);
  const toggleTrackVisible = useProjectStore((state) => state.toggleTrackVisible);
  const addTrack = useProjectStore((state) => state.addTrack);
  const removeTrack = useProjectStore((state) => state.removeTrack);
  const undo = useProjectStore((state) => state.undo);
  const redo = useProjectStore((state) => state.redo);
  const historyPastCount = useProjectStore((state) => state.historyPast.length);
  const historyFutureCount = useProjectStore((state) => state.historyFuture.length);
  const userPresets = useProjectStore((state) => state.userPresets);
  const setSnapToFrames = useProjectStore((state) => state.setSnapToFrames);
  const setDraggingLibraryItem = useProjectStore((state) => state.setDraggingLibraryItem);
  const dropLibraryItemOnTrack = useProjectStore((state) => state.dropLibraryItemOnTrack);
  const moveClips = useProjectStore((state) => state.moveClips);
  const updateClip = useProjectStore((state) => state.updateClip);
  const duplicateClips = useProjectStore((state) => state.duplicateClips);
  const removeClips = useProjectStore((state) => state.removeClips);
  const toggleSmartMotion = useProjectStore((state) => state.toggleSmartMotion);
  const applySmartMotionNow = useProjectStore((state) => state.applySmartMotionNow);
  const openImageTimelineModal = useProjectStore((state) => state.openImageTimelineModal);
  const clearImageTimelineFeedback = useProjectStore((state) => state.clearImageTimelineFeedback);
  const zoomPercent = useProjectStore((state) => state.timelineZoomPercent);
  const setZoomPercent = useProjectStore((state) => state.setTimelineZoomPercent);
  const [showIssuesList, setShowIssuesList] = useState<boolean>(false);
  const [showAddTrackMenu, setShowAddTrackMenu] = useState<boolean>(false);
  const [confirmDeleteTrackId, setConfirmDeleteTrackId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    trackId: string;
    compatible: boolean;
    frame: number;
  } | null>(null);
  const [activeInteractionInfo, setActiveInteractionInfo] = useState<string | null>(null);

  const canvasScrollRef = useRef<HTMLDivElement>(null);
  const addTrackMenuRef = useRef<HTMLDivElement>(null);
  const dragSessionRef = useRef<DragSession | null>(null);
  const scrubbingRulerRef = useRef<boolean>(false);

  // Close "+ Track" dropdown on outside click
  useEffect(() => {
    if (!showAddTrackMenu) return;
    const handleOutside = (event: MouseEvent) => {
      if (addTrackMenuRef.current && !addTrackMenuRef.current.contains(event.target as Node)) {
        setShowAddTrackMenu(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [showAddTrackMenu]);

  // Global Undo / Redo keyboard shortcuts (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      if (event.key.toLowerCase() === 'z' && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if (
        (event.key.toLowerCase() === 'z' && event.shiftKey) ||
        event.key.toLowerCase() === 'y'
      ) {
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo]);

  const validationReport = useMemo(
    () => validateTimeline(settings, tracks, assets, motions),
    [settings, tracks, assets, motions],
  );

  const {fps} = settings;
  const compositionDuration = validationReport.compositionDurationInFrames;
  const maxClipEndFrame = useMemo(
    () =>
      tracks.reduce(
        (maxTrackEnd, track) =>
          Math.max(
            maxTrackEnd,
            track.clips.reduce((maxClip, clip) => Math.max(maxClip, clip.endFrame), 0),
          ),
        0,
      ),
    [tracks],
  );

  // Visual timeline span accommodates clips beyond composition without extending composition duration.
  const spanFrames = Math.max(compositionDuration, maxClipEndFrame, fps * 2);
  const pxPerSecond = (BASE_PX_PER_SECOND * zoomPercent) / 100;
  // zoomScale = pixels per frame, so timeSeconds * fps * zoomScale === canonical pixel position
  const zoomScale = pxPerSecond / fps;
  const totalWidth = Math.max(320, framesToPixels(spanFrames, fps, zoomScale));
  const compEndPx = framesToPixels(compositionDuration, fps, zoomScale);
  const playheadLeftPx = framesToPixels(currentFrame, fps, zoomScale);

  const majorStepSeconds =
    zoomPercent <= 50 ? 5 : zoomPercent < 100 ? 2 : zoomPercent >= 220 ? 1 : 1;
  const showFrameTicks = zoomPercent >= 200;

  const assetMap = useMemo(
    () => new Map(assets.map((asset) => [asset.id, asset])),
    [assets],
  );
  const assetNameMap = useMemo(
    () => new Map(assets.map((asset) => [asset.id, asset.name])),
    [assets],
  );
  const motionNameMap = useMemo(
    () => new Map(motions.map((motion) => [motion.id, motion.name])),
    [motions],
  );
  const presetNameMap = useMemo(
    () => new Map(getAllPresets(userPresets).map((preset) => [preset.id, preset.name])),
    [userPresets],
  );

  const ticks = useMemo(() => {
    const totalSeconds = Math.ceil(spanFrames / fps);
    const items: Array<{
      key: string;
      frame: number;
      leftPx: number;
      isMajor: boolean;
      label?: string;
    }> = [];

    for (let s = 0; s <= totalSeconds; s += 1) {
      const frame = s * fps;
      const isMajor = s % majorStepSeconds === 0;
      items.push({
        key: `sec-${s}`,
        frame,
        leftPx: framesToPixels(frame, fps, zoomScale),
        isMajor,
        label: isMajor ? `${formatTimecode(frame, fps)} · ${frame}f` : undefined,
      });

      if (showFrameTicks && s < totalSeconds) {
        const frameStep = fps >= 50 ? 10 : 5;
        for (let f = frameStep; f < fps; f += frameStep) {
          const subFrame = frame + f;
          items.push({
            key: `sub-${subFrame}`,
            frame: subFrame,
            leftPx: framesToPixels(subFrame, fps, zoomScale),
            isMajor: false,
          });
        }
      }
    }
    return items;
  }, [fps, majorStepSeconds, showFrameTicks, spanFrames, zoomScale]);

  const snapFrame = (candidateFrame: number, extraCandidates: number[]): number => {
    const rounded = Math.max(0, Math.round(candidateFrame));
    if (!snapToFrames) return rounded;

    const thresholdFrames = Math.max(1, Math.round(pixelsToFrames(SNAP_THRESHOLD_PX, fps, zoomScale)));
    let best = rounded;
    let bestDist = thresholdFrames + 1;

    for (const target of extraCandidates) {
      const dist = Math.abs(target - rounded);
      if (dist <= thresholdFrames && dist < bestDist) {
        best = target;
        bestDist = dist;
      }
    }

    return Math.max(0, best);
  };

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      if (scrubbingRulerRef.current && canvasScrollRef.current) {
        const rect = canvasScrollRef.current.getBoundingClientRect();
        const x = Math.max(0, event.clientX - rect.left + canvasScrollRef.current.scrollLeft);
        const frame = clampFrame(pixelsToFrames(x, fps, zoomScale), compositionDuration);
        setCurrentFrame(frame);
        return;
      }

      const session = dragSessionRef.current;
      if (!session) return;

      const deltaPx = event.clientX - session.startClientX;
      const rawDeltaFrames = pixelsToFrames(deltaPx, fps, zoomScale);

      if (session.mode === 'move') {
        const anchorInitial = session.initialClips.find(
          (c) => c.clipId === session.anchorClipId,
        );
        if (!anchorInitial) return;

        const minStartAcrossSelection = session.initialClips.reduce(
          (min, c) => Math.min(min, c.startFrame),
          Infinity,
        );

        let snappedDelta = rawDeltaFrames;
        if (snapToFrames) {
          const anchorDuration = anchorInitial.endFrame - anchorInitial.startFrame;
          const candidateStart = anchorInitial.startFrame + rawDeltaFrames;
          const candidateEnd = candidateStart + anchorDuration;

          const snappedStart = snapFrame(candidateStart, session.snapCandidates);
          const snappedEnd = snapFrame(candidateEnd, session.snapCandidates);
          const diffStart = Math.abs(snappedStart - candidateStart);
          const diffEnd = Math.abs(snappedEnd - candidateEnd);

          if (diffStart > 0 && diffStart <= diffEnd) {
            snappedDelta = snappedStart - anchorInitial.startFrame;
          } else if (diffEnd > 0) {
            snappedDelta = snappedEnd - anchorInitial.endFrame;
          }
        }

        const clampedDelta = Math.max(-minStartAcrossSelection, snappedDelta);
        const updates = session.initialClips.map((item) => ({
          clipId: item.clipId,
          startFrame: item.startFrame + clampedDelta,
          endFrame: item.endFrame + clampedDelta,
        }));

        moveClips(updates);
        const updatedAnchor = updates.find((u) => u.clipId === session.anchorClipId);
        if (updatedAnchor) {
          const dur = updatedAnchor.endFrame - updatedAnchor.startFrame;
          setActiveInteractionInfo(
            `[${updatedAnchor.startFrame}, ${updatedAnchor.endFrame}) · ${dur}f (${formatSecondsFixed(dur, fps, 3)}s)`,
          );
        }
      } else if (session.mode === 'resize-left') {
        const target = session.initialClips[0];
        if (!target) return;
        const candidate = Math.min(
          target.endFrame - 1,
          Math.max(0, target.startFrame + rawDeltaFrames),
        );
        const nextStart = Math.min(
          target.endFrame - 1,
          snapFrame(candidate, session.snapCandidates),
        );
        updateClip(target.clipId, {startFrame: nextStart});
        const dur = target.endFrame - nextStart;
        setActiveInteractionInfo(
          `In ${nextStart}f · ${dur}f (${formatSecondsFixed(dur, fps, 3)}s)`,
        );
      } else if (session.mode === 'resize-right') {
        const target = session.initialClips[0];
        if (!target) return;
        const candidate = Math.max(
          target.startFrame + 1,
          target.endFrame + rawDeltaFrames,
        );
        const nextEnd = Math.max(
          target.startFrame + 1,
          snapFrame(candidate, session.snapCandidates),
        );
        updateClip(target.clipId, {endFrame: nextEnd});
        const dur = nextEnd - target.startFrame;
        setActiveInteractionInfo(
          `Out ${nextEnd}f · ${dur}f (${formatSecondsFixed(dur, fps, 3)}s)`,
        );
      }
    };

    const handlePointerUp = () => {
      if (scrubbingRulerRef.current) {
        scrubbingRulerRef.current = false;
      }
      if (dragSessionRef.current) {
        dragSessionRef.current = null;
        setActiveInteractionInfo(null);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [compositionDuration, fps, moveClips, setCurrentFrame, snapToFrames, updateClip, zoomScale]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable ||
        target?.closest?.('.monaco-editor') ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }

      if (event.code === 'Space') {
        if (tag === 'BUTTON') {
          return;
        }
        event.preventDefault();
        setIsPlaying(!useProjectStore.getState().isPlaying);
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setCurrentFrame(Math.max(0, currentFrame - (event.shiftKey ? 5 : 1)));
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setCurrentFrame(
          Math.min(Math.max(0, compositionDuration - 1), currentFrame + (event.shiftKey ? 5 : 1)),
        );
        return;
      }

      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedClipIds.length > 0) {
        event.preventDefault();
        removeClips(selectedClipIds);
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd' && selectedClipIds.length > 0) {
        event.preventDefault();
        duplicateClips(selectedClipIds);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    compositionDuration,
    currentFrame,
    duplicateClips,
    isPlaying,
    removeClips,
    selectedClipIds,
    setCurrentFrame,
    setIsPlaying,
  ]);

  const handleRulerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!canvasScrollRef.current) return;
    scrubbingRulerRef.current = true;
    const rect = canvasScrollRef.current.getBoundingClientRect();
    const x = Math.max(0, event.clientX - rect.left + canvasScrollRef.current.scrollLeft);
    const nextFrame = clampFrame(pixelsToFrames(x, fps, zoomScale), compositionDuration);
    setCurrentFrame(nextFrame);
  };

  const startClipDrag = (
    event: ReactPointerEvent,
    clip: TimelineClip,
    trackLocked: boolean,
    mode: DragSession['mode'],
  ) => {
    event.stopPropagation();
    const additive = event.shiftKey || event.metaKey || event.ctrlKey;

    if (mode === 'move') {
      if (additive) {
        selectClip(clip.id, 'toggle');
      } else if (!selectedClipIds.includes(clip.id)) {
        selectClip(clip.id, 'replace');
      }
    } else {
      selectClip(clip.id, 'replace');
    }

    if (trackLocked) return;

    const movingIds =
      mode === 'move'
        ? selectedClipIds.includes(clip.id) && !additive
          ? selectedClipIds
          : [clip.id]
        : [clip.id];

    const movingSet = new Set(movingIds);
    const initialClips: DragSession['initialClips'] = [];
    const snapCandidates = new Set<number>([0, currentFrame, compositionDuration]);

    for (const track of tracks) {
      for (const item of track.clips) {
        if (movingSet.has(item.id)) {
          if (!track.locked) {
            initialClips.push({
              clipId: item.id,
              trackId: track.id,
              startFrame: item.startFrame,
              endFrame: item.endFrame,
            });
          }
        } else {
          snapCandidates.add(item.startFrame);
          snapCandidates.add(item.endFrame);
        }
      }
    }

    if (initialClips.length === 0) return;

    dragSessionRef.current = {
      mode,
      anchorClipId: clip.id,
      startClientX: event.clientX,
      initialClips,
      snapCandidates: Array.from(snapCandidates),
    };
  };

  const parsePayloadFromDragEvent = (
    event: ReactDragEvent<HTMLDivElement>,
  ): LibraryDragPayload | null => {
    if (draggingLibraryItem) return draggingLibraryItem;
    const raw = event.dataTransfer.getData('application/x-autovideo-drag');
    if (!raw) return null;
    try {
      return JSON.parse(raw) as LibraryDragPayload;
    } catch {
      return null;
    }
  };

  const handleTrackDragOver = (
    event: ReactDragEvent<HTMLDivElement>,
    trackId: string,
    trackType: TrackType,
    trackLocked: boolean,
  ) => {
    const payload = parsePayloadFromDragEvent(event);
    if (!payload) return;

    const compatible = !trackLocked && isLibraryPayloadCompatibleWithTrack(payload, trackType);
    event.preventDefault();
    event.dataTransfer.dropEffect = compatible ? 'copy' : 'none';

    const rect = event.currentTarget.getBoundingClientRect();
    const offsetX = Math.max(0, event.clientX - rect.left);
    const rawFrame = Math.max(0, pixelsToFrames(offsetX, fps, zoomScale));
    const frame = snapToFrames ? rawFrame : rawFrame;

    setDropTarget({trackId, compatible, frame});
  };

  const handleTrackDrop = (
    event: ReactDragEvent<HTMLDivElement>,
    trackId: string,
    trackType: TrackType,
    trackLocked: boolean,
  ) => {
    event.preventDefault();
    const payload = parsePayloadFromDragEvent(event);
    const rect = event.currentTarget.getBoundingClientRect();
    const offsetX = Math.max(0, event.clientX - rect.left);
    const dropFrame = Math.max(0, pixelsToFrames(offsetX, fps, zoomScale));

    setDropTarget(null);
    setDraggingLibraryItem(null);

    if (!payload || trackLocked || !isLibraryPayloadCompatibleWithTrack(payload, trackType)) {
      return;
    }

    dropLibraryItemOnTrack(trackId, payload, dropFrame);
  };

  const handleCanvasWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const delta = event.deltaY < 0 ? 20 : -20;
      setZoomPercent(Math.min(400, Math.max(25, zoomPercent + delta)));
    }
  };

  const getClipLabel = (clip: TimelineClip): string => {
    if (clip.kind === 'motion') {
      if (clip.presetId) {
        return presetNameMap.get(clip.presetId) ?? clip.presetId;
      }
      return motionNameMap.get(clip.motionId) ?? clip.motionId;
    }
    return assetNameMap.get(clip.assetId) ?? `${clip.kind} clip`;
  };

  const combinedIssues = validationReport.allIssues;

  return (
    <Panel
      title="Timeline"
      headerRight={
        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<IconFileCode size={12} />}
            onClick={() => openImageTimelineModal()}
            title="Upload, edit, and apply JSON image timing"
          >
            JSON Timing
          </Button>

          <Button
            variant={smartMotionEnabled ? 'primary' : 'ghost'}
            size="sm"
            leadingIcon={<IconMotion size={12} />}
            onClick={() => toggleSmartMotion()}
            title="Automatically assign random zoom/pan effects when adding images"
          >
            Auto Motion
          </Button>

          <Button
            variant="ghost"
            size="sm"
            leadingIcon={<IconShuffle size={12} />}
            onClick={() => applySmartMotionNow()}
            title="Randomize zoom/pan effects for all images on the timeline"
          >
            Randomize
          </Button>

          <Button
            variant={snapToFrames ? 'default' : 'ghost'}
            size="sm"
            leadingIcon={<IconMagnet size={12} />}
            onClick={() => setSnapToFrames(!snapToFrames)}
            title="Toggle frame & clip-edge snapping"
          >
            Snap
          </Button>

          <Button
            variant="ghost"
            size="sm"
            disabled={historyPastCount === 0}
            onClick={() => undo()}
            title="Undo (Ctrl/Cmd+Z)"
            data-testid="timeline-undo-btn"
          >
            Undo
          </Button>

          <Button
            variant="ghost"
            size="sm"
            disabled={historyFutureCount === 0}
            onClick={() => redo()}
            title="Redo (Ctrl/Cmd+Shift+Z)"
            data-testid="timeline-redo-btn"
          >
            Redo
          </Button>

          <IconButton
            label="Duplicate selected clip(s)"
            icon={<IconCopy size={13} />}
            disabled={selectedClipIds.length === 0}
            onClick={() => duplicateClips(selectedClipIds)}
            title="Duplicate selected clip(s) (Ctrl/Cmd+D)"
          />

          <IconButton
            label="Delete selected clip(s)"
            icon={<IconTrash size={13} />}
            disabled={selectedClipIds.length === 0}
            onClick={() => removeClips(selectedClipIds)}
            title="Delete selected clip(s) (Del)"
          />

          {activeInteractionInfo ? (
            <span className="font-mono text-[10px] tabular-nums text-[var(--studio-accent)] px-1.5">
              {activeInteractionInfo}
            </span>
          ) : (
            <span className="hidden xl:inline font-mono text-[11px] tabular-nums text-[var(--studio-text-muted)] pl-1">
              {compositionDuration} fr · {formatSecondsFixed(compositionDuration, fps, 2)}s
            </span>
          )}

          <div className="flex items-center gap-1 pl-2 border-l border-[var(--studio-border-subtle)]">
            <IconButton
              label="Zoom Out"
              icon={<IconZoomOut size={13} />}
              disabled={zoomPercent <= 25}
              onClick={() => setZoomPercent(Math.max(25, zoomPercent - 25))}
            />
            <input
              type="range"
              aria-label="Timeline zoom"
              min={25}
              max={400}
              step={5}
              value={zoomPercent}
              onChange={(event) => setZoomPercent(Number(event.target.value))}
              className="w-20 h-1.5 accent-[var(--studio-accent)] cursor-pointer"
            />
            <IconButton
              label="Zoom In"
              icon={<IconZoomIn size={13} />}
              disabled={zoomPercent >= 400}
              onClick={() => setZoomPercent(Math.min(400, zoomPercent + 25))}
            />
            <span className="font-mono text-[11px] tabular-nums text-[var(--studio-text-secondary)] w-11 text-right">
              {zoomPercent}%
            </span>
          </div>
        </div>
      }
      className="h-full"
    >
      {imageTimelineError || imageTimelineWarnings.length > 0 || combinedIssues.length > 0 ? (
        <div
          role="alert"
          className={`shrink-0 px-3 py-1.5 border-b text-[11px] flex flex-col gap-1 ${
            imageTimelineError || validationReport.errors.length > 0
              ? 'border-red-500/40 bg-red-950/40 text-red-200'
              : 'border-amber-500/40 bg-amber-950/35 text-amber-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <IconAlert size={13} className="shrink-0" />
              <span className="truncate">
                {imageTimelineError ??
                  imageTimelineWarnings[0] ??
                  combinedIssues[0]?.message}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {combinedIssues.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setShowIssuesList((prev) => !prev)}
                  className="text-[10px] underline"
                >
                  {showIssuesList ? 'Hide all' : `View all (${combinedIssues.length})`}
                </button>
              ) : null}
              {imageTimelineError || imageTimelineWarnings.length > 0 ? (
                <button
                  type="button"
                  onClick={clearImageTimelineFeedback}
                  className="text-[10px] underline"
                >
                  Dismiss
                </button>
              ) : null}
            </div>
          </div>

          {showIssuesList && combinedIssues.length > 0 ? (
            <ul className="max-h-20 overflow-y-auto pl-5 list-disc text-[10px] space-y-0.5">
              {combinedIssues.map((issue) => (
                <li key={issue.id}>{issue.message}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="flex-1 min-h-0 flex overflow-hidden bg-[var(--studio-bg-app)]">
        {/* Fixed Left Track Headers */}
        <div className="w-48 sm:w-56 shrink-0 border-r border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] flex flex-col overflow-y-auto">
          <div className="h-7 shrink-0 px-2.5 border-b border-[var(--studio-border-subtle)] flex items-center justify-between text-[10px] font-medium text-[var(--studio-text-muted)]">
            <span>Tracks ({tracks.length})</span>
            <div ref={addTrackMenuRef} className="relative">
              <button
                type="button"
                data-testid="add-track-btn"
                onClick={() => setShowAddTrackMenu((prev) => !prev)}
                className="h-5 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] hover:border-[var(--studio-accent)] hover:text-[var(--studio-accent)] text-[10px] font-semibold flex items-center gap-0.5 transition-colors"
                title="Add a new timeline track"
              >
                <IconPlus size={10} />
                <span>Track</span>
              </button>
              {showAddTrackMenu ? (
                <div
                  role="menu"
                  data-testid="add-track-menu"
                  className="absolute right-0 top-6 z-50 w-36 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] shadow-lg py-1"
                >
                  {TRACK_TYPES.map((tType) => (
                    <button
                      key={tType}
                      type="button"
                      role="menuitem"
                      data-testid={`add-track-${tType}`}
                      onClick={() => {
                        addTrack(tType);
                        setShowAddTrackMenu(false);
                      }}
                      className="w-full px-2.5 py-1.5 text-left text-[11px] text-[var(--studio-text-primary)] hover:bg-[var(--studio-accent)]/15 hover:text-[var(--studio-accent)] flex items-center gap-2 transition-colors"
                    >
                      <span style={{color: TRACK_VISUAL_META[tType].accentVar}} className="flex items-center">
                        {TRACK_VISUAL_META[tType].icon}
                      </span>
                      <span>+ {TRACK_TYPE_LABELS[tType]}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex-1 flex flex-col">
            {tracks.map((track) => {
              const meta = TRACK_VISUAL_META[track.type];
              const isVisualTrack =
                track.type === 'image' || track.type === 'video' || track.type === 'motion';
              const hasAudio = track.type !== 'image';
              const isConfirmingDelete = confirmDeleteTrackId === track.id;

              return (
                <div
                  key={track.id}
                  data-testid={`track-header-${track.id}`}
                  data-track-header-type={track.type}
                  className="h-[var(--studio-track-height)] shrink-0 px-2 border-b border-[var(--studio-border-subtle)] flex items-center justify-between gap-1 hover:bg-[var(--studio-bg-elevated)]/60 transition-colors"
                >
                  {isConfirmingDelete ? (
                    <div className="w-full flex items-center justify-between gap-1 text-[10px]">
                      <span className="text-red-400 font-medium truncate">
                        Delete {track.name}?
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteTrackId(null);
                            removeTrack(track.id);
                          }}
                          className="px-1.5 py-0.5 rounded bg-red-600 text-white font-semibold hover:bg-red-500"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTrackId(null)}
                          className="px-1.5 py-0.5 rounded bg-[var(--studio-bg-elevated)] text-[var(--studio-text-secondary)]"
                        >
                          No
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span style={{color: meta.accentVar}} className="shrink-0 flex items-center">
                          {meta.icon}
                        </span>
                        <span className="text-xs font-medium text-[var(--studio-text-primary)] truncate">
                          {track.name}
                        </span>
                        <span className="font-mono text-[9px] tabular-nums text-[var(--studio-text-disabled)] shrink-0">
                          {track.clips.length}
                        </span>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {isVisualTrack ? (
                          <IconButton
                            label={track.visible ? `Hide ${track.name}` : `Show ${track.name}`}
                            icon={track.visible ? <IconEye size={11} /> : <IconEyeOff size={11} />}
                            size="sm"
                            active={!track.visible}
                            onClick={() => toggleTrackVisible(track.id)}
                            title={track.visible ? 'Visible' : 'Hidden'}
                            className="!h-6 !w-5"
                          />
                        ) : null}
                        {hasAudio ? (
                          <IconButton
                            label={track.muted ? `Unmute ${track.name}` : `Mute ${track.name}`}
                            icon={track.muted ? <IconVolumeMute size={11} /> : <IconVolume size={11} />}
                            size="sm"
                            active={track.muted}
                            onClick={() => toggleTrackMuted(track.id)}
                            title={track.muted ? 'Muted' : 'Audio enabled'}
                            className="!h-6 !w-5"
                          />
                        ) : null}
                        <IconButton
                          label={track.locked ? `Unlock ${track.name}` : `Lock ${track.name}`}
                          icon={<IconLock size={11} />}
                          size="sm"
                          active={track.locked}
                          onClick={() => toggleTrackLocked(track.id)}
                          title={track.locked ? 'Track locked' : 'Lock track'}
                          className="!h-6 !w-5"
                        />
                        <IconButton
                          label={`Delete ${track.name} track`}
                          icon={<IconTrash size={11} />}
                          size="sm"
                          disabled={tracks.length <= 1}
                          onClick={() => {
                            if (track.clips.length > 0) {
                              setConfirmDeleteTrackId(track.id);
                            } else {
                              removeTrack(track.id);
                            }
                          }}
                          title={tracks.length <= 1 ? 'At least one track required' : `Remove ${track.name} track`}
                          data-testid={`delete-track-${track.id}`}
                          className="!h-6 !w-5 hover:!text-red-400"
                        />
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Scrollable Ruler + Clip Canvas */}
        <div
          ref={canvasScrollRef}
          onWheel={handleCanvasWheel}
          className="flex-1 min-w-0 overflow-auto relative"
        >
          <div style={{width: `${totalWidth + 60}px`}} className="min-w-full flex flex-col relative">
            {/* Time Ruler */}
            <div
              onPointerDown={handleRulerPointerDown}
              title="Click or drag ruler to scrub playhead"
              className="sticky top-0 z-10 h-7 shrink-0 border-b border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] relative select-none cursor-ew-resize"
            >
              {ticks.map((tick) => (
                <div
                  key={tick.key}
                  style={{left: `${tick.leftPx}px`}}
                  className="absolute bottom-0 flex flex-col items-start pointer-events-none"
                >
                  {tick.label ? (
                    <span className="font-mono text-[9px] tabular-nums text-[var(--studio-text-muted)] pl-1 leading-none mb-1 whitespace-nowrap">
                      {tick.label}
                    </span>
                  ) : null}
                  <div
                    className={`w-px bg-[var(--studio-border-strong)] ${
                      tick.isMajor ? 'h-2.5' : 'h-1.5 opacity-55'
                    }`}
                  />
                </div>
              ))}

              {/* Composition End Marker */}
              <div
                aria-hidden="true"
                style={{left: `${compEndPx}px`}}
                title={`Composition End (${compositionDuration}f)`}
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-[var(--studio-accent)]/75"
              />

              {/* Playhead Cap */}
              <div
                aria-hidden="true"
                style={{left: `${playheadLeftPx}px`}}
                className="pointer-events-none absolute top-0 w-2.5 h-3 -translate-x-1/2 bg-[var(--studio-playhead)] rounded-b-[2px]"
              />
            </div>

            {/* Track Lanes Canvas */}
            <div
              onClick={() => clearClipSelection()}
              className="relative flex flex-col"
            >
              {/* Vertical second guide lines */}
              <div className="pointer-events-none absolute inset-0">
                {ticks
                  .filter((tick) => tick.isMajor && tick.frame > 0)
                  .map((tick) => (
                    <div
                      key={tick.key}
                      style={{left: `${tick.leftPx}px`}}
                      className="absolute top-0 bottom-0 w-px bg-[var(--studio-border-subtle)] opacity-60"
                    />
                  ))}
              </div>

              {/* Composition boundary line & out-of-bounds shade */}
              <div
                aria-hidden="true"
                style={{left: `${compEndPx}px`}}
                className="pointer-events-none absolute top-0 bottom-0 right-0 bg-black/25 border-l border-dashed border-[var(--studio-accent)]/60"
              />

              {tracks.map((track, index) => {
                const meta = TRACK_VISUAL_META[track.type];
                const isDropHere = dropTarget?.trackId === track.id;

                return (
                  <div
                    key={track.id}
                    data-track-type={track.type}
                    onDragOver={(event) =>
                      handleTrackDragOver(event, track.id, track.type, track.locked)
                    }
                    onDragLeave={() => {
                      if (dropTarget?.trackId === track.id) {
                        setDropTarget(null);
                      }
                    }}
                    onDrop={(event) =>
                      handleTrackDrop(event, track.id, track.type, track.locked)
                    }
                    style={{width: `${totalWidth}px`}}
                    className={`relative h-[var(--studio-track-height)] shrink-0 border-b border-r border-[var(--studio-border-subtle)] flex items-center transition-colors ${
                      isDropHere
                        ? dropTarget.compatible
                          ? 'bg-[var(--studio-accent)]/15 ring-1 ring-inset ring-[var(--studio-accent)]'
                          : 'bg-red-950/35 ring-1 ring-inset ring-red-500/50'
                        : index % 2 === 0
                          ? 'bg-[var(--studio-bg-track-odd)]'
                          : 'bg-[var(--studio-bg-track-even)]'
                    } ${track.locked ? 'opacity-75' : ''}`}
                  >
                    {isDropHere && dropTarget.compatible ? (
                      <div
                        aria-hidden="true"
                        style={{left: `${framesToPixels(dropTarget.frame, fps, zoomScale)}px`}}
                        className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[var(--studio-accent)] z-20"
                      />
                    ) : null}

                    {track.clips.map((clip) => {
                      // Absolute pixel math: time * fps * zoomScale
                      const leftPx = framesToPixels(clip.startFrame, fps, zoomScale);
                      const rawWidthPx = framesToPixels(
                        clip.endFrame - clip.startFrame,
                        fps,
                        zoomScale,
                      );
                      const widthPx = Math.max(6, rawWidthPx);
                      const isSelected = selectedClipIds.includes(clip.id);
                      const clipIssues = validationReport.clipIssuesById[clip.id] ?? [];
                      const hasError = clipIssues.some((i) => i.severity === 'error');
                      const hasWarning = clipIssues.some((i) => i.severity === 'warning');
                      const durationFrames = clip.endFrame - clip.startFrame;
                      const label = getClipLabel(clip);

                      return (
                        <div
                          key={clip.id}
                          role="button"
                          tabIndex={0}
                          onClick={(event) => event.stopPropagation()}
                          onPointerDown={(event) =>
                            startClipDrag(event, clip, track.locked, 'move')
                          }
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.stopPropagation();
                              selectClip(clip.id, 'replace');
                            }
                          }}
                          style={{left: `${leftPx}px`, width: `${widthPx}px`}}
                          title={`${label} · [${clip.startFrame}, ${clip.endFrame}) (${durationFrames}f = ${formatSecondsFixed(durationFrames, fps, 3)}s)${
                            clipIssues.length > 0 ? ` · ${clipIssues[0].message}` : ''
                          }`}
                          className={`group absolute top-1 bottom-1 rounded-[var(--studio-radius-sm)] border select-none flex items-center justify-between gap-1 overflow-hidden transition-colors ${
                            track.locked ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
                          } ${
                            isSelected ? meta.selectedClipStyle : meta.clipStyle
                          } ${
                            hasError
                              ? '!border-red-400 ring-1 ring-red-400/60'
                              : hasWarning
                                ? 'ring-1 ring-amber-400/50'
                                : ''
                          } ${!track.visible ? 'opacity-45' : ''}`}
                        >
                          {/* Left Resize Edge */}
                          {!track.locked ? (
                            <div
                              aria-label={`Resize start of ${label}`}
                              onPointerDown={(event) =>
                                startClipDrag(event, clip, track.locked, 'resize-left')
                              }
                              className="relative z-10 w-1.5 h-full shrink-0 cursor-ew-resize hover:bg-white/30"
                            />
                          ) : null}

                          {clip.kind === 'audio' || clip.kind === 'video' ? (
                            <ClipWaveform
                              projectId={projectId}
                              asset={assetMap.get(clip.assetId)}
                              fps={fps}
                              startFrame={clip.startFrame}
                              endFrame={clip.endFrame}
                              offsetFrames={clip.offsetFrames}
                              volume={clip.volume}
                              muted={track.muted || clip.muted}
                              fadeInFrames={clip.fadeInFrames}
                              fadeOutFrames={clip.fadeOutFrames}
                            />
                          ) : null}

                          <div className="relative z-10 flex-1 min-w-0 px-1 flex items-center justify-between gap-1 overflow-hidden">
                            <span className="text-[11px] font-medium truncate flex items-center gap-1">
                              {clip.kind === 'motion' && clip.isTransition ? (
                                <span
                                  aria-hidden="true"
                                  className="text-[9px] text-amber-300 shrink-0"
                                  title="Transition clip"
                                >
                                  ◆
                                </span>
                              ) : null}
                              <span className="truncate">{label}</span>
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {clip.kind === 'image' && clip.motionType !== 'static' && widthPx > 90 ? (
                                <span className="px-1 py-px rounded-[2px] bg-black/30 font-mono text-[9px] text-white/90">
                                  {IMAGE_MOTION_SHORT_LABELS[clip.motionType]}
                                </span>
                              ) : null}
                              {clip.kind === 'motion' && clip.isTransition && widthPx > 72 ? (
                                <span className="px-1 py-px rounded-[2px] bg-amber-500/30 font-mono text-[8px] text-amber-100 uppercase">
                                  {clip.transition?.alignment ?? 'center'}
                                </span>
                              ) : null}
                              <span className="font-mono text-[9px] tabular-nums opacity-85">
                                {durationFrames}f
                              </span>
                            </div>
                          </div>

                          {/* Right Resize Edge */}
                          {!track.locked ? (
                            <div
                              aria-label={`Resize end of ${label}`}
                              onPointerDown={(event) =>
                                startClipDrag(event, clip, track.locked, 'resize-right')
                              }
                              className="relative z-10 w-1.5 h-full shrink-0 cursor-ew-resize hover:bg-white/30"
                            />
                          ) : null}
                        </div>
                      );
                    })}

                    {track.clips.length === 0 ? (
                      <span className="px-3 text-[11px] text-[var(--studio-text-disabled)] select-none pointer-events-none">
                        Drop {track.type === 'motion' ? 'motions' : track.type === 'image' ? 'images' : track.type === 'video' ? 'videos' : 'audio'} onto {track.name.toLowerCase()} track
                      </span>
                    ) : null}
                  </div>
                );
              })}

              {/* Playhead Vertical Line */}
              <div
                aria-hidden="true"
                style={{left: `${playheadLeftPx}px`}}
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-[var(--studio-playhead)] z-20"
              />
            </div>
          </div>
        </div>
      </div>
    </Panel>
  );
}
