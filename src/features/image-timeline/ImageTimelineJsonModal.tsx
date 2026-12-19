import {
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import {
  Button,
  IconAlert,
  IconFileCode,
  IconUpload,
  IconX,
} from '../../components/ui';
import {
  buildImageTimelineJsonFromAssets,
  buildImageTimelineJsonFromClips,
  parseImageTimelineJson,
} from '../../services/imageTimeline';
import {useProjectStore} from '../../store/projectStore';
import type {ImageClip} from '../../types/timeline';

type ApplyMode = 'replace' | 'append';

const SAMPLE_TIMELINE_JSON = JSON.stringify(
  {
    images: [
      {file: 'scene1.png', start: 0, end: 3, fitMode: 'cover'},
      {file: 'scene2.png', start: 3, end: 7, fitMode: 'cover'},
    ],
  },
  null,
  2,
);

export function ImageTimelineJsonModal() {
  const open = useProjectStore((state) => state.imageTimelineModalOpen);
  const draft = useProjectStore((state) => state.imageTimelineJsonDraft);
  const assets = useProjectStore((state) => state.assets);
  const tracks = useProjectStore((state) => state.tracks);
  const fps = useProjectStore((state) => state.settings.fps);
  const currentMediaFolder = useProjectStore((state) => state.currentMediaFolder);

  const closeModal = useProjectStore((state) => state.closeImageTimelineModal);
  const setDraft = useProjectStore((state) => state.setImageTimelineJsonDraft);
  const importImageTimelineFromJson = useProjectStore(
    (state) => state.importImageTimelineFromJson,
  );

  const [applyMode, setApplyMode] = useState<ApplyMode>('replace');
  const [defaultDurationSec, setDefaultDurationSec] = useState<number>(3);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const imageAssetsInCurrentScope = useMemo(() => {
    const allImages = assets.filter((a) => a.type === 'image' && !a.missing);
    if (!currentMediaFolder) return allImages;
    return allImages.filter((a) => {
      const folder = (a.folder ?? '').replace(/\\/g, '/');
      return folder === currentMediaFolder || folder.startsWith(`${currentMediaFolder}/`);
    });
  }, [assets, currentMediaFolder]);

  const currentImageClips = useMemo(() => {
    const imageTrack = tracks.find((t) => t.type === 'image');
    return (imageTrack?.clips ?? []).filter((c): c is ImageClip => c.kind === 'image');
  }, [tracks]);

  const imageTrackLocked = useMemo(() => {
    return Boolean(tracks.find((t) => t.type === 'image')?.locked);
  }, [tracks]);

  const validationPreview = useMemo(() => {
    if (!open || !draft.trim()) {
      return null;
    }
    return parseImageTimelineJson(draft, assets, fps);
  }, [open, draft, assets, fps]);

  if (!open) return null;

  const handleUploadFile = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    try {
      const text = await file.text();
      // Validate syntax gently, still load into editor so user can fix errors
      setDraft(text);
    } catch {
      setUploadError(`Could not read file "${file.name}".`);
    }
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      await handleUploadFile(file);
    }
  };

  const handleFillFromFolder = () => {
    setUploadError(null);
    const generated =
      imageAssetsInCurrentScope.length > 0
        ? buildImageTimelineJsonFromAssets(imageAssetsInCurrentScope, defaultDurationSec)
        : SAMPLE_TIMELINE_JSON;
    setDraft(generated);
  };

  const handleLoadFromTrack = () => {
    setUploadError(null);
    if (currentImageClips.length === 0) {
      setUploadError('Image track currently has no clips to export.');
      return;
    }
    setDraft(buildImageTimelineJsonFromClips(currentImageClips, assets, fps));
  };

  const handleFormatJson = () => {
    setUploadError(null);
    try {
      const parsed = JSON.parse(draft) as unknown;
      setDraft(JSON.stringify(parsed, null, 2));
    } catch (err) {
      setUploadError(
        `Cannot format invalid JSON: ${err instanceof Error ? err.message : 'Syntax error'}`,
      );
    }
  };

  const handleApply = () => {
    if (!draft.trim()) {
      setUploadError('Please upload or paste JSON timing before applying.');
      return;
    }
    const result = importImageTimelineFromJson(draft, {mode: applyMode});
    if (result.clips.length > 0 && !imageTrackLocked) {
      closeModal();
    }
  };

  const validClipCount = validationPreview?.clips.length ?? 0;
  const maxEndFrame =
    validationPreview && validationPreview.clips.length > 0
      ? Math.max(...validationPreview.clips.map((c) => c.endFrame))
      : 0;
  const totalSeconds = fps > 0 ? maxEndFrame / fps : 0;
  const canApply = validClipCount > 0 && !imageTrackLocked;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="json-timeline-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeModal();
      }}
    >
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragOver) setIsDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setIsDragOver(false);
        }}
        onDrop={(e) => void handleDrop(e)}
        className={`relative w-full max-w-3xl max-h-[88vh] flex flex-col rounded-[var(--studio-radius-md)] border bg-[var(--studio-bg-panel)] shadow-2xl overflow-hidden ${
          isDragOver ? 'border-[var(--studio-accent)]' : 'border-[var(--studio-border-default)]'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)]">
          <div className="flex items-center gap-2 min-w-0">
            <IconFileCode size={15} className="text-[var(--studio-accent)] shrink-0" />
            <div className="min-w-0">
              <h2
                id="json-timeline-modal-title"
                className="text-sm font-semibold text-[var(--studio-text-primary)] truncate"
              >
                JSON Image Timing Editor
              </h2>
              <p className="text-[11px] text-[var(--studio-text-muted)] truncate">
                Upload a .json file, edit start/end timings (seconds), and apply to the Image track.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close JSON timing editor"
            onClick={closeModal}
            className="text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)] p-1 rounded-[var(--studio-radius-sm)] hover:bg-[var(--studio-bg-control)]"
          >
            <IconX size={15} />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="flex items-center justify-between gap-2 flex-wrap px-4 py-2.5 border-b border-[var(--studio-border-subtle)] bg-[var(--studio-bg-app)]/60">
          <div className="flex items-center gap-1.5 flex-wrap">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                void handleUploadFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button
              variant="default"
              size="sm"
              leadingIcon={<IconUpload size={12} />}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload JSON
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={handleFillFromFolder}
              title={
                currentMediaFolder
                  ? `Generate JSON from images in "${currentMediaFolder}"`
                  : 'Generate JSON from images in Media Library'
              }
            >
              Fill from {currentMediaFolder ? `"${currentMediaFolder.split('/').pop()}"` : 'Library'}
            </Button>

            <Button
              variant="ghost"
              size="sm"
              disabled={currentImageClips.length === 0}
              onClick={handleLoadFromTrack}
              title="Export current Image track clips to editable JSON"
            >
              Load from Track
            </Button>

            <Button
              variant="ghost"
              size="sm"
              disabled={!draft.trim()}
              onClick={handleFormatJson}
            >
              Format
            </Button>
          </div>

          <label className="flex items-center gap-1.5 text-[11px] text-[var(--studio-text-muted)]">
            <span>Default sec:</span>
            <input
              type="number"
              min={0.1}
              step={0.5}
              value={defaultDurationSec}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                if (Number.isFinite(parsed) && parsed > 0) {
                  setDefaultDurationSec(parsed);
                }
              }}
              className="w-14 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[11px] text-[var(--studio-text-primary)] tabular-nums"
            />
          </label>
        </div>

        {/* Editor Body */}
        <div className="flex-1 min-h-0 flex flex-col gap-2.5 p-4 overflow-y-auto">
          {uploadError ? (
            <div
              role="alert"
              className="rounded-[var(--studio-radius-sm)] border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200 flex items-center gap-2"
            >
              <IconAlert size={13} className="shrink-0" />
              <span>{uploadError}</span>
            </div>
          ) : null}

          {imageTrackLocked ? (
            <div
              role="alert"
              className="rounded-[var(--studio-radius-sm)] border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200 flex items-center gap-2"
            >
              <IconAlert size={13} className="shrink-0" />
              <span>The Image track is currently locked. Unlock it to apply timing changes.</span>
            </div>
          ) : null}

          <textarea
            aria-label="JSON timing editor"
            spellCheck={false}
            value={draft}
            onChange={(e) => {
              setUploadError(null);
              setDraft(e.target.value);
            }}
            placeholder={SAMPLE_TIMELINE_JSON}
            className="w-full min-h-[260px] flex-1 resize-y rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-app)] p-3 font-mono text-xs leading-relaxed text-[var(--studio-text-primary)] placeholder:text-[var(--studio-text-disabled)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
          />

          {/* Live Validation Summary */}
          {validationPreview ? (
            <div className="flex flex-col gap-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-2 text-[var(--studio-text-secondary)]">
                <span>
                  Matched clips:{' '}
                  <strong className="font-mono text-[var(--studio-text-primary)]">
                    {validClipCount}
                  </strong>
                  {validClipCount > 0 ? (
                    <span className="font-mono text-[var(--studio-text-muted)]">
                      {' '}
                      · {maxEndFrame} fr ({totalSeconds.toFixed(2)}s @ {fps}fps)
                    </span>
                  ) : null}
                </span>
                {validationPreview.validation.valid && validClipCount > 0 ? (
                  <span className="text-emerald-400 font-medium">Ready to apply</span>
                ) : (
                  <span className="text-amber-300 font-medium">Check errors below</span>
                )}
              </div>

              {validationPreview.validation.errors.length > 0 ? (
                <div className="rounded-[var(--studio-radius-sm)] border border-red-500/40 bg-red-950/35 px-2.5 py-2 text-red-200 max-h-28 overflow-y-auto space-y-1">
                  {validationPreview.validation.errors.map((err, i) => (
                    <div key={`${err}-${i}`} className="flex items-start gap-1.5">
                      <IconAlert size={12} className="shrink-0 mt-0.5 text-red-400" />
                      <span>{err}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              {validationPreview.validation.warnings.length > 0 ? (
                <div className="rounded-[var(--studio-radius-sm)] border border-amber-500/40 bg-amber-950/35 px-2.5 py-2 text-amber-200 max-h-24 overflow-y-auto space-y-1">
                  {validationPreview.validation.warnings.map((warn, i) => (
                    <div key={`${warn}-${i}`} className="flex items-start gap-1.5">
                      <IconAlert size={12} className="shrink-0 mt-0.5 text-amber-400" />
                      <span>{warn}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="text-[11px] text-[var(--studio-text-muted)]">
              Tip: You can reference files by name (e.g.{' '}
              <span className="font-mono">"scene1.png"</span>) or folder path (e.g.{' '}
              <span className="font-mono">"scenes/scene1.png"</span>). Drag and drop a{' '}
              <span className="font-mono">.json</span> file anywhere inside this dialog.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-3 border-t border-[var(--studio-border-subtle)] bg-[var(--studio-bg-elevated)]">
          <div className="flex items-center gap-3 text-xs text-[var(--studio-text-secondary)]">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="json-apply-mode"
                value="replace"
                checked={applyMode === 'replace'}
                onChange={() => setApplyMode('replace')}
                className="accent-[var(--studio-accent)]"
              />
              <span>Replace Image track</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="json-apply-mode"
                value="append"
                checked={applyMode === 'append'}
                onChange={() => setApplyMode('append')}
                className="accent-[var(--studio-accent)]"
              />
              <span>Append to end</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={closeModal}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!canApply}
              onClick={handleApply}
            >
              Apply to Project
            </Button>
          </div>
        </div>

        {isDragOver ? (
          <div className="pointer-events-none absolute inset-0 border-2 border-dashed border-[var(--studio-accent)] bg-[var(--studio-bg-app)]/75 flex items-center justify-center">
            <span className="text-sm font-medium text-[var(--studio-text-primary)]">
              Drop .json timing file to load into editor
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
