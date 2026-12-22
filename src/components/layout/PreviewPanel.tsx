import {Player, type CallbackListener, type ErrorFallback, type PlayerRef} from '@remotion/player';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {CALLOUT_PRESET_IDS} from '../../presets/calloutDefinitions';
import {parseBoolean, parseNumber} from '../../presets/easing';
import {getBuiltInPresets} from '../../presets/registry';
import {MainComposition} from '../../remotion/compositions/MainComposition';
import {useProjectStore} from '../../store/projectStore';
import type {MotionClip, TimelineTrack} from '../../types/timeline';
import {CalloutCanvasHandles} from './CalloutCanvasHandles';
import {clampFrame, formatSecondsFixed} from '../../utils/timing';
import {validateTimeline} from '../../utils/validation';
import {
  ErrorBoundary,
  IconAlert,
  IconButton,
  IconNextFrame,
  IconPause,
  IconPlay,
  IconPrevFrame,
  IconStop,
  Panel,
  Select,
  TimecodeDisplay,
} from '../ui';

const SPEED_OPTIONS = [
  {value: '0.25', label: '0.25x'},
  {value: '0.5', label: '0.5x'},
  {value: '1', label: '1.0x'},
  {value: '1.5', label: '1.5x'},
  {value: '2', label: '2.0x'},
];

const PLAYER_STYLE: CSSProperties = {width: '100%', height: '100%'};

interface StageMotionDragSession {
  mode: 'move' | 'scale' | 'rotate';
  clipId: string;
  motionName: string;
  startClientX: number;
  startClientY: number;
  initialX: number;
  initialY: number;
  initialScale: number;
  initialRotation: number;
  anchorClientX: number;
  anchorClientY: number;
  rectWidth: number;
  rectHeight: number;
}

export function PreviewPanel() {
  const projectId = useProjectStore((state) => state.projectId);
  const settings = useProjectStore((state) => state.settings);
  const assets = useProjectStore((state) => state.assets);
  const tracks = useProjectStore((state) => state.tracks);
  const motions = useProjectStore((state) => state.motions);
  const userPresets = useProjectStore((state) => state.userPresets);
  const currentFrame = useProjectStore((state) => state.currentFrame);
  const seekRequestVersion = useProjectStore((state) => state.seekRequestVersion);
  const isPlaying = useProjectStore((state) => state.isPlaying);
  const playbackSpeed = useProjectStore((state) => state.playbackSpeed);
  const selectedClipIds = useProjectStore((state) => state.selectedClipIds);

  const setCurrentFrame = useProjectStore((state) => state.setCurrentFrame);
  const setIsPlaying = useProjectStore((state) => state.setIsPlaying);
  const setPlaybackSpeed = useProjectStore((state) => state.setPlaybackSpeed);
  const selectClip = useProjectStore((state) => state.selectClip);
  const updateClip = useProjectStore((state) => state.updateClip);

  const playerRef = useRef<PlayerRef>(null);
  const previewFrameRef = useRef<HTMLDivElement>(null);

  // Refs prevent circular event <-> effect update loops with @remotion/player
  const lastHandledSeekVersionRef = useRef<number>(seekRequestVersion);
  const latestPlayerFrameRef = useRef<number>(currentFrame);
  const lastPlayerPlayingRef = useRef<boolean>(false);
  const pendingFrameSyncRafRef = useRef<number | null>(null);
  const motionDragRef = useRef<StageMotionDragSession | null>(null);

  const cancelPendingFrameSync = useCallback(() => {
    if (pendingFrameSyncRafRef.current !== null) {
      cancelAnimationFrame(pendingFrameSyncRafRef.current);
      pendingFrameSyncRafRef.current = null;
    }
  }, []);

  const renderPlayerErrorFallback = useCallback<ErrorFallback>(
    ({error}) => (
      <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-[#0b0d12] text-red-300 text-xs gap-1">
        <span className="font-semibold">Playback Frame Error</span>
        <span className="text-[11px] text-red-200/80 max-w-sm">
          {error.message}
        </span>
      </div>
    ),
    [],
  );

  const updatePresetClipParam = useProjectStore((state) => state.updatePresetClipParam);
  const [showSafeAreaGuides, setShowSafeAreaGuides] = useState(false);

  const [draggingMotionHud, setDraggingMotionHud] = useState<{
    clipId: string;
    motionName: string;
    x: number;
    y: number;
    scale: number;
    rotation: number;
    snappedX: boolean;
    snappedY: boolean;
  } | null>(null);

  const validationReport = useMemo(
    () => validateTimeline(settings, tracks, assets, motions),
    [settings, tracks, assets, motions],
  );
  const effectiveDurationInFrames = validationReport.compositionDurationInFrames;
  const criticalMediaIssues = useMemo(
    () =>
      validationReport.allIssues.filter(
        (issue) =>
          issue.code === 'MISSING_ASSET' ||
          issue.code === 'MISSING_MOTION' ||
          issue.code === 'SOURCE_TRIM_OUT_OF_RANGE',
      ),
    [validationReport.allIssues],
  );

  const inputProps = useMemo(
    () => ({settings, tracks, motions, userPresets, assets, projectId}),
    [settings, tracks, motions, userPresets, assets, projectId],
  );

  const motionNameMap = useMemo(
    () => new Map(motions.map((m) => [m.id, m.name])),
    [motions],
  );

  const presetNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of userPresets) map.set(p.id, p.name);
    for (const p of getBuiltInPresets()) map.set(p.id, p.name);
    return map;
  }, [userPresets]);

  const activeMotionEntries = useMemo(() => {
    const list: Array<{track: TimelineTrack; clip: MotionClip; name: string}> = [];
    for (const track of tracks) {
      if (!track.visible) continue;
      for (const clip of track.clips) {
        if (
          clip.kind === 'motion' &&
          clip.startFrame <= currentFrame &&
          currentFrame < clip.endFrame
        ) {
          list.push({
            track,
            clip,
            name: clip.presetId
              ? (presetNameMap.get(clip.presetId) ?? clip.presetId)
              : (motionNameMap.get(clip.motionId) ?? clip.motionId),
          });
        }
      }
    }
    return list;
  }, [tracks, currentFrame, motionNameMap, presetNameMap]);

  const targetMotionEntry = useMemo(() => {
    if (activeMotionEntries.length === 0) return null;
    for (let i = selectedClipIds.length - 1; i >= 0; i -= 1) {
      const selectedId = selectedClipIds[i];
      const match = activeMotionEntries.find((entry) => entry.clip.id === selectedId);
      if (match) return match;
    }
    return activeMotionEntries[activeMotionEntries.length - 1];
  }, [activeMotionEntries, selectedClipIds]);

  // Listen to Remotion Player events without bouncing back into seekTo/play/pause
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;

    const handleFrameUpdate: CallbackListener<'frameupdate'> = (event) => {
      const nextFrame = clampFrame(Math.round(event.detail.frame), effectiveDurationInFrames);
      latestPlayerFrameRef.current = nextFrame;
      // Coalesce into a single rAF so fast playback never starves or causes passive-effect loops
      if (pendingFrameSyncRafRef.current === null) {
        pendingFrameSyncRafRef.current = requestAnimationFrame(() => {
          pendingFrameSyncRafRef.current = null;
          const target = latestPlayerFrameRef.current;
          if (useProjectStore.getState().currentFrame !== target) {
            setCurrentFrame(target, 'player');
          }
        });
      }
    };
    const handlePlay: CallbackListener<'play'> = () => {
      lastPlayerPlayingRef.current = true;
      queueMicrotask(() => {
        if (lastPlayerPlayingRef.current && !useProjectStore.getState().isPlaying) {
          setIsPlaying(true);
        }
      });
    };
    const handlePause: CallbackListener<'pause'> = () => {
      lastPlayerPlayingRef.current = false;
      queueMicrotask(() => {
        if (!lastPlayerPlayingRef.current && useProjectStore.getState().isPlaying) {
          setIsPlaying(false);
        }
      });
    };
    const handleEnded: CallbackListener<'ended'> = () => {
      lastPlayerPlayingRef.current = false;
      queueMicrotask(() => {
        if (!lastPlayerPlayingRef.current && useProjectStore.getState().isPlaying) {
          setIsPlaying(false);
        }
      });
    };

    player.addEventListener('frameupdate', handleFrameUpdate);
    player.addEventListener('play', handlePlay);
    player.addEventListener('pause', handlePause);
    player.addEventListener('ended', handleEnded);

    return () => {
      cancelPendingFrameSync();
      player.removeEventListener('frameupdate', handleFrameUpdate);
      player.removeEventListener('play', handlePlay);
      player.removeEventListener('pause', handlePause);
      player.removeEventListener('ended', handleEnded);
    };
  }, [
    cancelPendingFrameSync,
    effectiveDurationInFrames,
    setCurrentFrame,
    setIsPlaying,
    settings.fps,
    settings.height,
    settings.width,
  ]);

  // Sync ONLY explicit user/external frame seeks (timeline scrub, arrows, jump-to-clip, stop) to Player
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    if (seekRequestVersion === lastHandledSeekVersionRef.current) {
      return;
    }
    lastHandledSeekVersionRef.current = seekRequestVersion;
    cancelPendingFrameSync();
    const targetFrame = useProjectStore.getState().currentFrame;
    latestPlayerFrameRef.current = targetFrame;
    if (player.isPlaying()) {
      lastPlayerPlayingRef.current = false;
      player.pause();
    }
    if (player.getCurrentFrame() !== targetFrame) {
      player.seekTo(targetFrame);
    }
  }, [seekRequestVersion, cancelPendingFrameSync]);

  // Sync external store isPlaying changes (e.g. Spacebar shortcut) to Player
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    if (isPlaying === lastPlayerPlayingRef.current) {
      return;
    }
    lastPlayerPlayingRef.current = isPlaying;
    if (isPlaying) {
      player.play();
    } else {
      player.pause();
    }
  }, [isPlaying]);

  // Window pointer listeners for moving, scaling, or rotating active motion directly on the preview canvas
  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const session = motionDragRef.current;
      if (!session) return;

      if (session.mode === 'scale') {
        const dx = event.clientX - session.anchorClientX;
        const dy = event.clientY - session.anchorClientY;
        const dist = Math.hypot(dx, dy);
        const startDist = Math.max(24, Math.hypot(session.startClientX - session.anchorClientX, session.startClientY - session.anchorClientY));
        const rawScale = Math.max(0.25, Math.min(3, session.initialScale * (dist / startDist)));
        const nextScale = event.shiftKey
          ? Math.round(rawScale * 10) / 10
          : Math.round(rawScale * 100) / 100;
        updateClip(session.clipId, {scale: nextScale});
        setDraggingMotionHud({
          clipId: session.clipId,
          motionName: session.motionName,
          x: session.initialX,
          y: session.initialY,
          scale: nextScale,
          rotation: session.initialRotation,
          snappedX: false,
          snappedY: false,
        });
        return;
      }

      if (session.mode === 'rotate') {
        const startAngle = Math.atan2(
          session.startClientY - session.anchorClientY,
          session.startClientX - session.anchorClientX,
        );
        const curAngle = Math.atan2(
          event.clientY - session.anchorClientY,
          event.clientX - session.anchorClientX,
        );
        const deltaDeg = ((curAngle - startAngle) * 180) / Math.PI;
        let nextRot = Math.round(session.initialRotation + deltaDeg);
        if (event.shiftKey) {
          nextRot = Math.round(nextRot / 15) * 15;
        }
        nextRot = Math.max(-180, Math.min(180, nextRot));
        updatePresetClipParam(session.clipId, 'rotation', nextRot);
        setDraggingMotionHud({
          clipId: session.clipId,
          motionName: session.motionName,
          x: session.initialX,
          y: session.initialY,
          scale: session.initialScale,
          rotation: nextRot,
          snappedX: false,
          snappedY: false,
        });
        return;
      }

      const scaleX = settings.width / Math.max(1, session.rectWidth);
      const scaleY = settings.height / Math.max(1, session.rectHeight);
      const rawX = Math.round(session.initialX + (event.clientX - session.startClientX) * scaleX);
      const rawY = Math.round(session.initialY + (event.clientY - session.startClientY) * scaleY);

      const snapThreshold = 14;
      const snappedX = !event.altKey && Math.abs(rawX) <= snapThreshold;
      const snappedY = !event.altKey && Math.abs(rawY) <= snapThreshold;

      const nextX = Math.max(-settings.width, Math.min(settings.width, snappedX ? 0 : rawX));
      const nextY = Math.max(-settings.height, Math.min(settings.height, snappedY ? 0 : rawY));

      updateClip(session.clipId, {
        position: {x: nextX, y: nextY},
      });
      setDraggingMotionHud({
        clipId: session.clipId,
        motionName: session.motionName,
        x: nextX,
        y: nextY,
        scale: session.initialScale,
        rotation: session.initialRotation,
        snappedX,
        snappedY,
      });
    };

    const handlePointerUp = () => {
      if (motionDragRef.current) {
        motionDragRef.current = null;
        setDraggingMotionHud(null);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [settings.height, settings.width, updateClip, updatePresetClipParam]);

  const startStageTransformDrag = (
    event: ReactPointerEvent<HTMLElement>,
    mode: 'move' | 'scale' | 'rotate',
  ) => {
    if (event.button !== 0) return;
    if (!targetMotionEntry || targetMotionEntry.track.locked) return;
    const rect = previewFrameRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    event.preventDefault();
    event.stopPropagation();

    if (!selectedClipIds.includes(targetMotionEntry.clip.id)) {
      selectClip(targetMotionEntry.clip.id, 'replace');
    }

    const initialX = targetMotionEntry.clip.position?.x ?? 0;
    const initialY = targetMotionEntry.clip.position?.y ?? 0;
    const initialScale = targetMotionEntry.clip.scale ?? 1;
    const initialRotation = parseNumber(targetMotionEntry.clip.presetParams?.rotation, 0);
    const anchorClientX = rect.left + rect.width * (0.5 + initialX / Math.max(1, settings.width));
    const anchorClientY = rect.top + rect.height * (0.5 + initialY / Math.max(1, settings.height));

    motionDragRef.current = {
      mode,
      clipId: targetMotionEntry.clip.id,
      motionName: targetMotionEntry.name,
      startClientX: event.clientX,
      startClientY: event.clientY,
      initialX,
      initialY,
      initialScale,
      initialRotation,
      anchorClientX,
      anchorClientY,
      rectWidth: rect.width,
      rectHeight: rect.height,
    };

    setDraggingMotionHud({
      clipId: targetMotionEntry.clip.id,
      motionName: targetMotionEntry.name,
      x: initialX,
      y: initialY,
      scale: initialScale,
      rotation: initialRotation,
      snappedX: initialX === 0,
      snappedY: initialY === 0,
    });
  };

  const handleStagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    startStageTransformDrag(event, 'move');
  };

  const handlePlay = () => {
    const player = playerRef.current;
    if (!player) return;
    lastPlayerPlayingRef.current = true;
    setIsPlaying(true);
    player.play();
  };

  const handlePause = () => {
    const player = playerRef.current;
    if (!player) return;
    cancelPendingFrameSync();
    lastPlayerPlayingRef.current = false;
    setIsPlaying(false);
    player.pause();
  };

  const handleStop = () => {
    const player = playerRef.current;
    cancelPendingFrameSync();
    lastPlayerPlayingRef.current = false;
    latestPlayerFrameRef.current = 0;
    setIsPlaying(false);
    setCurrentFrame(0, 'player');
    if (player) {
      player.pause();
      player.seekTo(0);
    }
  };

  const handlePrevFrame = () => {
    const player = playerRef.current;
    const next = Math.max(0, currentFrame - 1);
    cancelPendingFrameSync();
    lastPlayerPlayingRef.current = false;
    latestPlayerFrameRef.current = next;
    setIsPlaying(false);
    setCurrentFrame(next, 'player');
    if (player) {
      if (player.isPlaying()) player.pause();
      player.seekTo(next);
    }
  };

  const handleNextFrame = () => {
    const player = playerRef.current;
    const next = Math.min(Math.max(0, effectiveDurationInFrames - 1), currentFrame + 1);
    cancelPendingFrameSync();
    lastPlayerPlayingRef.current = false;
    latestPlayerFrameRef.current = next;
    setIsPlaying(false);
    setCurrentFrame(next, 'player');
    if (player) {
      if (player.isPlaying()) player.pause();
      player.seekTo(next);
    }
  };

  const handleScrub = (frame: number) => {
    const player = playerRef.current;
    const safeFrame = clampFrame(frame, effectiveDurationInFrames);
    cancelPendingFrameSync();
    lastPlayerPlayingRef.current = false;
    latestPlayerFrameRef.current = safeFrame;
    setIsPlaying(false);
    setCurrentFrame(safeFrame, 'player');
    if (player) {
      if (player.isPlaying()) player.pause();
      player.seekTo(safeFrame);
    }
  };

  const maxFrameIndex = Math.max(0, effectiveDurationInFrames - 1);
  const paddedFrame = String(Math.max(0, Math.floor(currentFrame))).padStart(4, '0');
  const currentTimeSec = formatSecondsFixed(currentFrame, settings.fps, 3);
  const frameDimensionsStyle = {
    '--preview-width': settings.width,
    '--preview-height': settings.height,
  } as CSSProperties;

  const targetTx = targetMotionEntry?.clip.position?.x ?? 0;
  const targetTy = targetMotionEntry?.clip.position?.y ?? 0;
  const anchorLeftPct = Math.max(4, Math.min(96, 50 + (targetTx / Math.max(1, settings.width)) * 100));
  const anchorTopPct = Math.max(4, Math.min(96, 50 + (targetTy / Math.max(1, settings.height)) * 100));

  return (
    <Panel
      title="Program Monitor"
      headerRight={
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="toggle-safe-guides-btn"
            aria-pressed={showSafeAreaGuides}
            onClick={() => setShowSafeAreaGuides((prev) => !prev)}
            className={`px-1.5 py-0.5 rounded-[var(--studio-radius-sm)] border text-[10px] font-medium transition-colors ${
              showSafeAreaGuides
                ? 'bg-[var(--studio-accent)]/20 border-[var(--studio-accent)] text-[var(--studio-accent)]'
                : 'bg-[var(--studio-bg-elevated)] border-[var(--studio-border-default)] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)]'
            }`}
            title="Toggle Action & Title Safe Area Guides (non-exporting)"
          >
            Safe Guides
          </button>
          <span className="font-mono text-[11px] tabular-nums text-[var(--studio-text-muted)]">
            {settings.width}×{settings.height} · {settings.fps} fps · {effectiveDurationInFrames}f
          </span>
        </div>
      }
      className="h-full"
    >
      {/* Dynamic aspect-ratio letterboxed stage */}
      <div className="studio-preview-stage flex-1 min-h-0 min-w-0 bg-[var(--studio-bg-canvas)] p-3 sm:p-4 flex items-center justify-center overflow-hidden">
        <div
          ref={previewFrameRef}
          style={frameDimensionsStyle}
          className="studio-preview-frame relative border border-[var(--studio-border-default)] bg-[#07080b] overflow-hidden shadow-sm select-none"
        >
          <ErrorBoundary
            fallbackTitle="Preview Player Error"
            onReset={() => {
              lastPlayerPlayingRef.current = false;
              setIsPlaying(false);
            }}
          >
            <Player
              ref={playerRef}
              component={MainComposition}
              inputProps={inputProps}
              durationInFrames={effectiveDurationInFrames}
              compositionWidth={settings.width}
              compositionHeight={settings.height}
              fps={settings.fps}
              playbackRate={playbackSpeed}
              style={PLAYER_STYLE}
              controls={false}
              showVolumeControls={false}
              clickToPlay={false}
              loop={false}
              acknowledgeRemotionLicense
              errorFallback={renderPlayerErrorFallback}
            />
          </ErrorBoundary>

          {/* Non-exporting Action & Title Safe Area Guides */}
          {showSafeAreaGuides ? (
            <div
              data-testid="safe-area-guides"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10"
            >
              <div className="absolute inset-[5%] border border-dashed border-cyan-400/55" />
              <div className="absolute inset-[10%] border border-dashed border-amber-400/55" />
              <div className="absolute inset-y-0 left-1/2 w-px bg-cyan-400/25" />
              <div className="absolute inset-x-0 top-1/2 h-px bg-cyan-400/25" />
            </div>
          ) : null}

          {/* Interactive Motion Canvas Drag-and-Drop, Bounding Box Scale & Rotation Overlay */}
          {activeMotionEntries.length > 0 && !isPlaying ? (
            <div
              data-testid="motion-stage-overlay"
              onPointerDown={handleStagePointerDown}
              title={
                targetMotionEntry && !targetMotionEntry.track.locked
                  ? `Drag anywhere on stage to reposition "${targetMotionEntry.name}"`
                  : 'Motion track is locked'
              }
              className={`group absolute inset-0 z-10 ${
                targetMotionEntry?.track.locked
                  ? 'cursor-not-allowed'
                  : draggingMotionHud
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
              }`}
            >
              {/* Center & Edge alignment guides while dragging */}
              {draggingMotionHud ? (
                <>
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-y-0 left-1/2 w-px ${
                      draggingMotionHud.snappedX ? 'bg-violet-400' : 'bg-white/20'
                    }`}
                  />
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 top-1/2 h-px ${
                      draggingMotionHud.snappedY ? 'bg-violet-400' : 'bg-white/20'
                    }`}
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-[5%] border border-dashed border-violet-300/30"
                  />
                </>
              ) : null}

              {/* Non-exporting YouTube End Screen Layout Alignment Guides */}
              {targetMotionEntry?.clip.presetId === 'yt-end-screen' &&
              parseBoolean(targetMotionEntry.clip.presetParams?.showEndScreenGuides, false) ? (
                <div
                  data-testid="end-screen-guides"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                >
                  <div
                    style={{
                      left: `${parseNumber(targetMotionEntry.clip.presetParams?.video1X, 28)}%`,
                      top: `${parseNumber(targetMotionEntry.clip.presetParams?.video1Y, 56)}%`,
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-[32%] aspect-video border-2 border-dashed border-sky-400/80 rounded-md"
                  />
                  <div
                    style={{
                      left: `${parseNumber(targetMotionEntry.clip.presetParams?.video2X, 72)}%`,
                      top: `${parseNumber(targetMotionEntry.clip.presetParams?.video2Y, 56)}%`,
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-[32%] aspect-video border-2 border-dashed border-sky-400/80 rounded-md"
                  />
                  <div
                    style={{
                      left: `${parseNumber(targetMotionEntry.clip.presetParams?.channelX, 50)}%`,
                      top: `${parseNumber(targetMotionEntry.clip.presetParams?.channelY, 78)}%`,
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 px-4 py-2 border-2 border-dashed border-rose-400/80 rounded-full text-[9px] font-mono text-rose-200 bg-black/40"
                  >
                    CHANNEL SLOT (EDITOR GUIDE)
                  </div>
                </div>
              ) : null}

              {/* Bounding box + corner scale & top rotation handles for active non-callout, non-transition motion */}
              {targetMotionEntry &&
              !targetMotionEntry.clip.isTransition &&
              !CALLOUT_PRESET_IDS.has(targetMotionEntry.clip.presetId ?? '') ? (
                <div
                  data-testid="motion-bounding-box"
                  style={{
                    left: `${anchorLeftPct}%`,
                    top: `${anchorTopPct}%`,
                    transform: `translate(-50%, -50%) scale(${Math.max(0.45, Math.min(2.2, targetMotionEntry.clip.scale ?? 1))})`,
                  }}
                  className={`pointer-events-none absolute w-36 h-20 rounded border border-dashed transition-opacity ${
                    draggingMotionHud
                      ? 'border-violet-400 opacity-100'
                      : 'border-violet-400/60 opacity-0 group-hover:opacity-100'
                  }`}
                >
                  <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full border border-violet-300 bg-violet-500/30" />

                  {!targetMotionEntry.track.locked ? (
                    <>
                      {/* Top rotation handle */}
                      <button
                        type="button"
                        aria-label="Rotate overlay"
                        data-testid="stage-rotate-handle"
                        onPointerDown={(e) => startStageTransformDrag(e, 'rotate')}
                        title="Drag to rotate (Shift snaps 15°)"
                        className="pointer-events-auto absolute -top-5 left-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-amber-400 border border-white shadow cursor-grab active:cursor-grabbing"
                      />
                      {/* Bottom-right scale handle */}
                      <button
                        type="button"
                        aria-label="Resize overlay scale"
                        data-testid="stage-scale-handle"
                        onPointerDown={(e) => startStageTransformDrag(e, 'scale')}
                        title="Drag to resize (Shift snaps 0.1x)"
                        className="pointer-events-auto absolute -bottom-1.5 -right-1.5 w-3 h-3 rounded-sm bg-violet-400 border border-white shadow cursor-nwse-resize"
                      />
                    </>
                  ) : null}
                </div>
              ) : null}

              {/* Interactive Direct-Manipulation Callout Handles */}
              {targetMotionEntry &&
              targetMotionEntry.clip.presetId &&
              CALLOUT_PRESET_IDS.has(targetMotionEntry.clip.presetId) ? (
                <CalloutCanvasHandles
                  clip={targetMotionEntry.clip}
                  containerRef={previewFrameRef}
                  compositionWidth={settings.width}
                  compositionHeight={settings.height}
                  locked={targetMotionEntry.track.locked}
                />
              ) : null}

              {/* Active motion selector bar + coordinates */}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none z-30"
              >
                <div className="flex items-center gap-1 flex-wrap pointer-events-auto">
                  {activeMotionEntries.map((entry) => {
                    const isActiveTarget = targetMotionEntry?.clip.id === entry.clip.id;
                    const x = entry.clip.position?.x ?? 0;
                    const y = entry.clip.position?.y ?? 0;
                    return (
                      <button
                        key={entry.clip.id}
                        type="button"
                        onClick={() => selectClip(entry.clip.id, 'replace')}
                        className={`px-2 py-0.5 rounded-[var(--studio-radius-sm)] border text-[10px] font-medium backdrop-blur-sm transition-colors ${
                          isActiveTarget
                            ? 'bg-violet-600/80 border-violet-300/80 text-white'
                            : 'bg-black/60 border-white/15 text-slate-200 hover:bg-black/80'
                        }`}
                      >
                        {entry.name}
                        {x !== 0 || y !== 0 ? ` (${x}, ${y})` : ''}
                      </button>
                    );
                  })}
                </div>

                {draggingMotionHud ? (
                  <div className="px-2 py-0.5 rounded-[var(--studio-radius-sm)] bg-black/80 border border-violet-400/60 font-mono text-[10px] text-violet-200 shrink-0">
                    X: {draggingMotionHud.x}px · Y: {draggingMotionHud.y}px · {draggingMotionHud.scale.toFixed(2)}× · {draggingMotionHud.rotation}°
                  </div>
                ) : targetMotionEntry && !targetMotionEntry.track.locked ? (
                  <div className="hidden sm:flex items-center gap-1.5 pointer-events-auto">
                    {(targetTx !== 0 || targetTy !== 0 || (targetMotionEntry.clip.scale ?? 1) !== 1) ? (
                      <button
                        type="button"
                        onClick={() =>
                          updateClip(targetMotionEntry.clip.id, {
                            position: {x: 0, y: 0},
                            scale: 1,
                          })
                        }
                        className="px-1.5 py-0.5 rounded-[var(--studio-radius-sm)] bg-black/65 border border-white/15 text-[10px] text-slate-200 hover:bg-black/85"
                      >
                        Reset Transform
                      </button>
                    ) : null}
                    <span className="px-2 py-0.5 rounded-[var(--studio-radius-sm)] bg-black/55 border border-white/10 text-[10px] text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                      {CALLOUT_PRESET_IDS.has(targetMotionEntry.clip.presetId ?? '')
                        ? 'Drag handles to adjust'
                        : 'Drag stage to move · corner to scale'}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {criticalMediaIssues.length > 0 ? (
        <div
          role="status"
          className="shrink-0 border-t border-amber-500/35 bg-amber-950/30 px-3 py-1 text-[11px] text-amber-200 flex items-center gap-2"
        >
          <IconAlert size={12} className="shrink-0 text-amber-400" />
          <span className="truncate">{criticalMediaIssues[0].message}</span>
        </div>
      ) : null}

      {/* Transport & Scrubbing Bar */}
      <div className="shrink-0 border-t border-[var(--studio-border-subtle)] bg-[var(--studio-bg-panel)] px-3 py-2 flex flex-col gap-2">
        <div className="flex items-center gap-2.5">
          <TimecodeDisplay frames={currentFrame} fps={settings.fps} label="Time" size="sm" />
          <span className="font-mono text-[11px] tabular-nums text-[var(--studio-text-secondary)] shrink-0">
            {currentTimeSec}s
          </span>
          <div className="flex-1 flex items-center">
            <input
              type="range"
              aria-label="Timeline scrubber"
              min={0}
              max={maxFrameIndex}
              value={Math.min(maxFrameIndex, currentFrame)}
              onChange={(event) => handleScrub(Number(event.target.value))}
              className="w-full h-1.5 accent-[var(--studio-accent)] bg-[var(--studio-bg-elevated)] rounded cursor-pointer"
            />
          </div>
          <div className="inline-flex items-center gap-1.5 h-6 px-2 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-subtle)] shrink-0">
            <span className="text-[10px] font-medium text-[var(--studio-text-muted)]">Frame</span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--studio-text-primary)]">
              {paddedFrame}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1">
            <IconButton
              label="Stop"
              icon={<IconStop size={13} />}
              onClick={handleStop}
              title="Stop playback"
            />
            <IconButton
              label="Previous Frame"
              icon={<IconPrevFrame size={13} />}
              onClick={handlePrevFrame}
              title="Previous frame (Left Arrow)"
            />
            <IconButton
              label="Play"
              icon={<IconPlay size={14} />}
              variant="default"
              active={isPlaying}
              onClick={handlePlay}
              title="Play (Space)"
            />
            <IconButton
              label="Pause"
              icon={<IconPause size={13} />}
              onClick={handlePause}
              title="Pause (Space)"
            />
            <IconButton
              label="Next Frame"
              icon={<IconNextFrame size={13} />}
              onClick={handleNextFrame}
              title="Next frame (Right Arrow)"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] text-[var(--studio-text-muted)] whitespace-nowrap">
              Speed
            </span>
            <div className="w-20">
              <Select
                aria-label="Playback speed"
                options={SPEED_OPTIONS}
                value={String(playbackSpeed)}
                onChange={(event) => setPlaybackSpeed(Number(event.target.value))}
              />
            </div>
          </div>
        </div>
      </div>
    </Panel>
  );
}
