import {useEffect, useMemo, useRef, useState} from 'react';
import {
  Button,
  IconAlert,
  IconFilm,
  IconFolderOpen,
  IconX,
} from '../../components/ui';
import {
  RenderApiError,
  cancelRenderApi,
  fetchRenderStatusApi,
  fetchSuggestedOutputFolders,
  getRenderDownloadUrl,
  startRenderApi,
  validateBeforeRenderApi,
  type RenderJobDto,
  type RenderJobStatus,
  type RenderValidationDto,
} from '../../services/renderApi';
import {useProjectStore} from '../../store/projectStore';
import {
  OUTPUT_FORMATS,
  QUALITY_PRESETS,
  type OutputFormat,
  type RenderQuality,
} from '../../types/project';
import {formatFileSize} from '../../types/media';
import {formatSecondsFixed, formatTimecode} from '../../utils/timing';
import {computeCompositionDurationInFrames} from '../../utils/validation';

interface RenderModalProps {
  open: boolean;
  onClose: () => void;
}

function isTerminalJobStatus(status: RenderJobStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}

export function RenderModal({open, onClose}: RenderModalProps) {
  const projectId = useProjectStore((state) => state.projectId);
  const settings = useProjectStore((state) => state.settings);
  const tracks = useProjectStore((state) => state.tracks);
  const assets = useProjectStore((state) => state.assets);
  const userPresets = useProjectStore((state) => state.userPresets);

  const compositionDuration = useMemo(
    () => computeCompositionDurationInFrames(settings, tracks),
    [settings, tracks],
  );

  const [outputFormat, setOutputFormat] = useState<OutputFormat>(settings.outputFormat);
  const [quality, setQuality] = useState<RenderQuality>(settings.quality);
  const [outputDir, setOutputDir] = useState<string>('');
  const [outputFilename, setOutputFilename] = useState<string>(`${projectId}-export`);
  const [suggestedFolders, setSuggestedFolders] = useState<
    Array<{label: string; path: string}>
  >([]);
  const [rangeMode, setRangeMode] = useState<'full' | 'range'>('full');
  const [rangeStart, setRangeStart] = useState<number>(0);
  const [rangeEnd, setRangeEnd] = useState<number>(compositionDuration);

  const [validation, setValidation] = useState<RenderValidationDto | null>(null);
  const [validating, setValidating] = useState(false);
  const [validationNonce, setValidationNonce] = useState(0);
  const [job, setJob] = useState<RenderJobDto | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const lastProjectIdRef = useRef<string | null>(null);

  // Only reset modal form/job state when opening the modal or switching projects.
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }

    const justOpened = !wasOpenRef.current;
    const projectChanged = lastProjectIdRef.current !== projectId;
    wasOpenRef.current = true;
    lastProjectIdRef.current = projectId;

    if (justOpened || projectChanged) {
      setOutputFormat(settings.outputFormat);
      setQuality(settings.quality);
      setOutputFilename(`${projectId}-export`);
      setRangeStart(0);
      setRangeEnd(compositionDuration);
      setSubmitError(null);
      setIsStarting(false);
      setJob(null);
    } else if (rangeMode === 'full') {
      setRangeEnd(compositionDuration);
    }
  }, [open, projectId, settings.outputFormat, settings.quality, compositionDuration, rangeMode]);

  // Fetch suggested output folders on open or retry.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetchSuggestedOutputFolders(projectId).then((folders) => {
      if (cancelled) return;
      setSuggestedFolders(folders);
      if (folders[0]) {
        setOutputDir((prev) => prev || folders[0].path);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, projectId, validationNonce]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setValidating(true);

    const payload = {
      projectId,
      settings,
      tracks,
      assets,
      // Backend always re-scans motions from disk; omit bulky array to keep payload small.
      motions: [],
      userPresets,
      outputFormat,
      quality,
      frameRange:
        rangeMode === 'range'
          ? {startFrame: Math.trunc(rangeStart), endFrame: Math.trunc(rangeEnd)}
          : null,
    };

    void validateBeforeRenderApi(payload)
      .then((res) => {
        if (!cancelled) {
          setValidation(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setValidation({
            valid: false,
            compositionDurationInFrames: compositionDuration,
            totalFramesToRender: 0,
            warnings: [],
            errors: [err instanceof Error ? err.message : 'Validation check failed.'],
            issues: [],
          });
        }
      })
      .finally(() => {
        if (!cancelled) setValidating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    projectId,
    settings,
    tracks,
    assets,
    userPresets,
    outputFormat,
    quality,
    rangeMode,
    rangeStart,
    rangeEnd,
    compositionDuration,
    validationNonce,
  ]);

  const activeJobId = job?.jobId ?? null;
  const jobIsTerminal = job ? isTerminalJobStatus(job.status) : true;

  // Subscribe to SSE progress + resilient polling fallback while render job is active
  useEffect(() => {
    if (!open || !activeJobId || jobIsTerminal) return;

    let closed = false;
    let consecutivePollErrors = 0;

    const applyJobUpdate = (nextJob: RenderJobDto) => {
      if (closed) return;
      consecutivePollErrors = 0;
      setJob((prev) => {
        if (
          prev &&
          prev.jobId === nextJob.jobId &&
          isTerminalJobStatus(prev.status) &&
          !isTerminalJobStatus(nextJob.status)
        ) {
          return prev;
        }
        return nextJob;
      });
    };

    const es = new EventSource(`/api/render/${encodeURIComponent(activeJobId)}/events`);
    es.onmessage = (event) => {
      try {
        const nextJob = JSON.parse(event.data) as RenderJobDto;
        applyJobUpdate(nextJob);
      } catch {
        // Ignore malformed SSE payload
      }
    };
    es.onerror = () => {
      // Close failing SSE stream and let polling continue reporting progress or errors.
      es.close();
    };

    const pollId = window.setInterval(() => {
      void fetchRenderStatusApi(activeJobId)
        .then((nextJob) => {
          applyJobUpdate(nextJob);
          if (isTerminalJobStatus(nextJob.status)) {
            closed = true;
            es.close();
            window.clearInterval(pollId);
          }
        })
        .catch((err) => {
          if (closed) return;
          consecutivePollErrors += 1;
          const isMissingJob = err instanceof RenderApiError && err.status === 404;
          if (isMissingJob || consecutivePollErrors >= 3) {
            closed = true;
            es.close();
            window.clearInterval(pollId);
            const reason = isMissingJob
              ? 'Render job was lost (the API server may have restarted). Please start the render again.'
              : err instanceof Error
                ? `Lost connection to render status: ${err.message}`
                : 'Lost connection to render status.';
            setSubmitError(reason);
            setJob((prev) =>
              prev && prev.jobId === activeJobId && !isTerminalJobStatus(prev.status)
                ? {
                    ...prev,
                    status: 'failed',
                    stage: 'Failed',
                    error: reason,
                    finishedAt: new Date().toISOString(),
                  }
                : prev,
            );
          }
        });
    }, 1000);

    return () => {
      closed = true;
      es.close();
      window.clearInterval(pollId);
    };
  }, [open, activeJobId, jobIsTerminal]);

  if (!open) return null;

  const isRenderingActive =
    job !== null &&
    (job.status === 'queued' ||
      job.status === 'validating' ||
      job.status === 'bundling' ||
      job.status === 'rendering');

  const handleStartRender = async () => {
    if (isStarting || isRenderingActive) return;
    setSubmitError(null);
    setIsStarting(true);
    try {
      const started = await startRenderApi({
        projectId,
        settings,
        tracks,
        assets,
        // Backend always re-scans motions from disk; omit bulky array to keep payload small.
        motions: [],
        userPresets,
        outputDir: outputDir.trim() || undefined,
        outputFilename: outputFilename.trim() || undefined,
        outputFormat,
        quality,
        frameRange:
          rangeMode === 'range'
            ? {startFrame: Math.trunc(rangeStart), endFrame: Math.trunc(rangeEnd)}
            : null,
      });
      setJob(started);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to start render.');
    } finally {
      setIsStarting(false);
    }
  };

  const handleCancel = async () => {
    if (!job) return;
    try {
      const cancelled = await cancelRenderApi(job.jobId);
      setJob(cancelled);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to cancel render.');
    }
  };

  const percent = job ? Math.round(job.progress * 100) : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl rounded-[var(--studio-radius-md)] border border-[var(--studio-border-strong)] bg-[var(--studio-bg-panel)] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="h-10 px-4 border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <IconFilm size={14} className="text-[var(--studio-accent)]" />
            <span className="text-xs font-semibold text-[var(--studio-text-primary)]">
              Render Video Export
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close render dialog"
            className="text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)] p-1"
          >
            <IconX size={14} />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex flex-col gap-4">
          {/* Summary */}
          <div className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-[var(--studio-text-primary)]">
                {settings.name}
              </span>
              <span className="font-mono text-[11px] text-[var(--studio-text-muted)]">
                {settings.width}×{settings.height} · {settings.fps} fps · {compositionDuration}f (
                {formatSecondsFixed(compositionDuration, settings.fps)}s) · Auto (last frame)
              </span>
            </div>
            <span className="font-mono text-[11px] text-[var(--studio-text-secondary)]">
              TC {formatTimecode(compositionDuration, settings.fps)}
            </span>
          </div>

          {/* Pre-render validation status */}
          <div className="flex flex-col gap-1.5">
            <div className="text-[11px] font-medium text-[var(--studio-text-secondary)]">
              Pre-Render Validation
            </div>
            {validating ? (
              <div className="text-xs text-[var(--studio-text-muted)]">
                Validating settings, media assets, motions, and timeline ranges...
              </div>
            ) : validation?.errors.length ? (
              <div
                role="alert"
                className="rounded-[var(--studio-radius-sm)] border border-red-500/40 bg-red-950/35 px-3 py-2 flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-red-200">
                    <IconAlert size={13} className="text-red-400 shrink-0" />
                    <span>
                      {validation.errors.length} blocking validation error(s) — fix before rendering:
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setValidationNonce((n) => n + 1)}
                    className="shrink-0 px-2 py-0.5 rounded-[var(--studio-radius-sm)] border border-red-400/40 bg-red-900/40 hover:bg-red-800/50 text-[10px] font-medium text-red-100"
                  >
                    Retry
                  </button>
                </div>
                <ul className="list-disc pl-5 text-[11px] text-red-200/90 space-y-0.5">
                  {validation.errors.map((err, idx) => (
                    <li key={idx}>{err}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="rounded-[var(--studio-radius-sm)] border border-emerald-500/35 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-200">
                All settings, media references, motion packages, and audio tracks validated (
                {validation?.totalFramesToRender ?? compositionDuration} frames ready).
              </div>
            )}

            {validation?.warnings.length ? (
              <div className="rounded-[var(--studio-radius-sm)] border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-[11px] text-amber-200 space-y-0.5">
                {validation.warnings.map((warn, idx) => (
                  <div key={idx}>Warning: {warn}</div>
                ))}
              </div>
            ) : null}
          </div>

          {/* Format, Quality, Range */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--studio-text-secondary)]">
                Format & Codec
              </span>
              <select
                value={outputFormat}
                disabled={isRenderingActive}
                onChange={(e) => setOutputFormat(e.target.value as OutputFormat)}
                className="h-8 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)]"
              >
                {OUTPUT_FORMATS.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    {fmt.toUpperCase()} ({fmt === 'webm' ? 'VP8 + Opus' : 'H.264 + AAC'})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--studio-text-secondary)]">
                Encoding Quality
              </span>
              <select
                value={quality}
                disabled={isRenderingActive}
                onChange={(e) => setQuality(e.target.value as RenderQuality)}
                className="h-8 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)]"
              >
                {QUALITY_PRESETS.map((q) => (
                  <option key={q} value={q}>
                    {q.charAt(0).toUpperCase() + q.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Range selector */}
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-medium text-[var(--studio-text-secondary)]">
              Render Range
            </span>
            <div className="flex items-center gap-3 flex-wrap">
              <label className="flex items-center gap-1.5 text-xs text-[var(--studio-text-primary)] cursor-pointer">
                <input
                  type="radio"
                  name="renderRangeMode"
                  checked={rangeMode === 'full'}
                  disabled={isRenderingActive}
                  onChange={() => setRangeMode('full')}
                />
                Full Composition (0–{compositionDuration}f)
              </label>
              <label className="flex items-center gap-1.5 text-xs text-[var(--studio-text-primary)] cursor-pointer">
                <input
                  type="radio"
                  name="renderRangeMode"
                  checked={rangeMode === 'range'}
                  disabled={isRenderingActive}
                  onChange={() => setRangeMode('range')}
                />
                Selected Frame Range [start, end)
              </label>
            </div>

            {rangeMode === 'range' ? (
              <div className="grid grid-cols-2 gap-3 pl-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-[var(--studio-text-muted)]">Start Frame</span>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, compositionDuration - 1)}
                    value={rangeStart}
                    disabled={isRenderingActive}
                    onChange={(e) => setRangeStart(Number(e.target.value))}
                    className="h-7 px-2 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] font-mono text-xs text-[var(--studio-text-primary)]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] text-[var(--studio-text-muted)]">
                    End Frame (exclusive)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={compositionDuration}
                    value={rangeEnd}
                    disabled={isRenderingActive}
                    onChange={(e) => setRangeEnd(Number(e.target.value))}
                    className="h-7 px-2 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] font-mono text-xs text-[var(--studio-text-primary)]"
                  />
                </label>
              </div>
            ) : null}
          </div>

          {/* Output folder & filename */}
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--studio-text-secondary)]">
                Output Folder Path
              </span>
              <input
                type="text"
                value={outputDir}
                disabled={isRenderingActive}
                onChange={(e) => setOutputDir(e.target.value)}
                placeholder="out/"
                className="h-8 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] font-mono text-xs text-[var(--studio-text-primary)]"
              />
            </label>

            {suggestedFolders.length > 0 ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                {suggestedFolders.map((folder) => (
                  <button
                    key={folder.path}
                    type="button"
                    disabled={isRenderingActive}
                    onClick={() => setOutputDir(folder.path)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-subtle)] text-[10px] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-primary)]"
                  >
                    <IconFolderOpen size={11} />
                    <span>{folder.label}</span>
                  </button>
                ))}
              </div>
            ) : null}

            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--studio-text-secondary)]">
                Output Filename
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={outputFilename}
                  disabled={isRenderingActive}
                  onChange={(e) => setOutputFilename(e.target.value)}
                  className="flex-1 h-8 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] font-mono text-xs text-[var(--studio-text-primary)]"
                />
                <span className="font-mono text-xs text-[var(--studio-text-muted)]">
                  .{outputFormat}
                </span>
              </div>
            </label>
          </div>

          {submitError ? (
            <div className="rounded-[var(--studio-radius-sm)] border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">
              {submitError}
            </div>
          ) : null}

          {/* Progress & Result */}
          {job ? (
            <div className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--studio-text-primary)]">
                  {job.stage}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[var(--studio-text-secondary)]">
                  {percent}% · {job.encodedFrames}/{job.totalFrames} frames
                </span>
              </div>

              <div className="h-2 rounded-full bg-[var(--studio-bg-app)] overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    job.status === 'failed'
                      ? 'bg-red-500'
                      : job.status === 'cancelled'
                        ? 'bg-amber-500'
                        : job.status === 'completed'
                          ? 'bg-emerald-500'
                          : 'bg-[var(--studio-accent)]'
                  }`}
                  style={{width: `${percent}%`}}
                />
              </div>

              {job.status === 'completed' && job.outputPath ? (
                <div className="pt-1 flex items-center justify-between gap-2 flex-wrap text-[11px]">
                  <span className="font-mono text-emerald-300 truncate">
                    Saved to {job.outputPath}
                    {job.fileSizeBytes !== null ? ` (${formatFileSize(job.fileSizeBytes)})` : ''}
                  </span>
                  <a
                    href={getRenderDownloadUrl(job.jobId)}
                    download={job.outputFilename ?? undefined}
                    className="px-2.5 py-1 rounded-[var(--studio-radius-sm)] bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                  >
                    Download {outputFormat.toUpperCase()}
                  </a>
                </div>
              ) : null}

              {job.status === 'failed' && job.error ? (
                <div className="text-xs text-red-300">{job.error}</div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="h-12 px-4 border-t border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)] flex items-center justify-end gap-2 shrink-0">
          {isRenderingActive ? (
            <Button
              variant="default"
              size="sm"
              className="!border-red-500/50 !text-red-200"
              onClick={() => void handleCancel()}
            >
              Cancel Render
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          )}

          <Button
            variant="primary"
            size="sm"
            leadingIcon={<IconFilm size={13} />}
            disabled={isStarting || isRenderingActive || validating || !validation?.valid}
            onClick={() => void handleStartRender()}
          >
            {isStarting ? 'Starting...' : isRenderingActive ? 'Rendering...' : 'Start Render'}
          </Button>
        </div>
      </div>
    </div>
  );
}
