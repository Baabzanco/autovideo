import Editor, {type Monaco} from '@monaco-editor/react';
import {Player, type CallbackListener, type PlayerRef} from '@remotion/player';
import {useEffect, useMemo, useRef, useState, type CSSProperties} from 'react';
import {
  Button,
  IconAlert,
  IconButton,
  IconNextFrame,
  IconPause,
  IconPlay,
  IconPrevFrame,
  IconSave,
  IconStop,
  IconUpload,
  IconX,
  NumberInput,
  Select,
  Toggle,
} from '../../components/ui';
import {MotionRenderer} from '../../remotion/components/MotionRenderer';
import {
  fetchMotionSourceCode,
  importMotionFromCode,
  saveMotionSourceCode,
  validateMotionTsx,
} from '../../services/motionApi';
import {invalidateCustomMotionCache} from '../../services/motionRegistry';
import {useProjectStore} from '../../store/projectStore';
import {getDefaultMotionProps, type MotionConfigValue} from '../../types/motion';
import {formatSecondsFixed} from '../../utils/timing';

const NEW_MOTION_TEMPLATE = `import type {FC} from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';

export interface CustomMotionProps {
  title?: string;
  accentColor?: string;
}

export const CustomMotion: FC<CustomMotionProps> = ({
  title = 'Custom Motion',
  accentColor = '#3b82f6',
}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const unit = Math.min(width, height) / 1080;

  const enter = spring({frame, fps, config: {damping: 14, stiffness: 180}});
  const opacity = interpolate(enter, [0, 1], [0, 1]);

  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          opacity,
          transform: \`scale(\${interpolate(enter, [0, 1], [0.8, 1])})\`,
          backgroundColor: accentColor,
          color: '#ffffff',
          borderRadius: 14 * unit,
          padding: \`\${20 * unit}px \${40 * unit}px\`,
          fontSize: 40 * unit,
          fontWeight: 700,
        }}
      >
        {title}
      </div>
    </AbsoluteFill>
  );
};

export default CustomMotion;
`;

const MOTION_PREVIEW_SPEEDS = [
  {value: '0.5', label: '0.5x'},
  {value: '1', label: '1.0x'},
  {value: '1.5', label: '1.5x'},
  {value: '2', label: '2.0x'},
];

function configureMonacoTsx(monaco: Monaco): void {
  monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
    jsx: monaco.languages.typescript.JsxEmit.ReactJSX,
    target: monaco.languages.typescript.ScriptTarget.ES2022,
    module: monaco.languages.typescript.ModuleKind.ESNext,
    allowNonTsExtensions: true,
    allowSyntheticDefaultImports: true,
    esModuleInterop: true,
  });
  monaco.languages.typescript.typescriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: true,
    noSyntaxValidation: false,
  });
}

export function MotionCodeEditorModal() {
  const isOpen = useProjectStore((state) => state.motionEditorOpen);
  const editorMotionId = useProjectStore((state) => state.editorMotionId);
  const motions = useProjectStore((state) => state.motions);
  const settings = useProjectStore((state) => state.settings);

  const closeMotionEditor = useProjectStore((state) => state.closeMotionEditor);
  const openMotionEditor = useProjectStore((state) => state.openMotionEditor);
  const loadMotions = useProjectStore((state) => state.loadMotions);
  const addMotionClip = useProjectStore((state) => state.addMotionClip);

  const [code, setCode] = useState<string>(NEW_MOTION_TEMPLATE);
  const [isCreatingNew, setIsCreatingNew] = useState<boolean>(false);
  const [newMotionId, setNewMotionId] = useState<string>('CustomBanner');
  const [newMotionName, setNewMotionName] = useState<string>('Custom Banner');
  const [validationMsg, setValidationMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [previewProps, setPreviewProps] = useState<Record<string, MotionConfigValue>>({});
  const [previewFrame, setPreviewFrame] = useState<number>(0);
  const [previewPlaying, setPreviewPlaying] = useState<boolean>(false);
  const [previewSpeed, setPreviewSpeed] = useState<number>(1);

  const playerRef = useRef<PlayerRef>(null);
  const importTsxRef = useRef<HTMLInputElement>(null);

  const selectedMotion = useMemo(
    () => motions.find((m) => m.id === editorMotionId) ?? motions[0] ?? null,
    [editorMotionId, motions],
  );

  const previewDuration = selectedMotion?.defaultDurationInFrames ?? 90;

  useEffect(() => {
    if (!isOpen || isCreatingNew || !selectedMotion) return;

    setPreviewProps(getDefaultMotionProps(selectedMotion));
    setPreviewFrame(0);
    setPreviewPlaying(false);
    setValidationMsg(null);

    let cancelled = false;
    fetchMotionSourceCode(selectedMotion.id)
      .then((res) => {
        if (!cancelled) {
          setCode(res.code);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setValidationMsg({
            ok: false,
            text: err instanceof Error ? err.message : 'Failed to load TSX source.',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isCreatingNew, isOpen, selectedMotion]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !isOpen) return;

    const onFrame: CallbackListener<'frameupdate'> = (event) => {
      setPreviewFrame(event.detail.frame);
    };
    const onPlay: CallbackListener<'play'> = () => setPreviewPlaying(true);
    const onPause: CallbackListener<'pause'> = () => setPreviewPlaying(false);
    const onEnded: CallbackListener<'ended'> = () => setPreviewPlaying(false);

    player.addEventListener('frameupdate', onFrame);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);
    player.addEventListener('ended', onEnded);

    return () => {
      player.removeEventListener('frameupdate', onFrame);
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onPause);
      player.removeEventListener('ended', onEnded);
    };
  }, [isOpen, selectedMotion?.id, previewDuration]);

  if (!isOpen) return null;

  const motionSelectOptions = motions.map((m) => ({
    value: m.id,
    label: `${m.name} (${m.isBuiltIn ? 'Built-in' : 'Custom'})`,
  }));

  const handleValidate = async () => {
    setIsBusy(true);
    try {
      const result = await validateMotionTsx(code);
      if (result.valid) {
        setValidationMsg({ok: true, text: 'TSX syntax and component export validated.'});
      } else {
        const loc = result.line ? ` (line ${result.line}:${result.column ?? 0})` : '';
        setValidationMsg({ok: false, text: `${result.error ?? 'Syntax error'}${loc}`});
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleSave = async () => {
    setIsBusy(true);
    setValidationMsg(null);
    try {
      if (isCreatingNew || selectedMotion?.isBuiltIn) {
        const baseId = isCreatingNew
          ? newMotionId.trim() || 'CustomMotion'
          : `${selectedMotion?.id ?? 'Custom'}_Custom`;
        const cleanId = baseId.replace(/[^a-zA-Z0-9_-]+/g, '_');
        const created = await importMotionFromCode({
          id: cleanId,
          name: isCreatingNew ? newMotionName.trim() || cleanId : `${selectedMotion?.name} (Custom)`,
          description: selectedMotion?.description || 'Custom TSX motion',
          category: 'Custom',
          defaultDurationInFrames: selectedMotion?.defaultDurationInFrames ?? 90,
          code,
        });
        invalidateCustomMotionCache(created.id);
        await loadMotions();
        setIsCreatingNew(false);
        openMotionEditor(created.id);
        setValidationMsg({ok: true, text: `Saved as custom motion "${created.id}".`});
      } else if (selectedMotion) {
        const updated = await saveMotionSourceCode(selectedMotion.id, code);
        invalidateCustomMotionCache(updated.id);
        await loadMotions();
        setValidationMsg({ok: true, text: `Saved "${updated.id}/index.tsx" and reloaded preview.`});
      }
    } catch (err) {
      setValidationMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Save failed.',
      });
    } finally {
      setIsBusy(false);
    }
  };

  const handleExportTsx = () => {
    const filename = `${isCreatingNew ? newMotionId : selectedMotion?.id ?? 'motion'}.tsx`;
    const blob = new Blob([code], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportTsxIntoEditor = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const stem = file.name.replace(/\.tsx?$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
    setIsCreatingNew(true);
    setNewMotionId(stem || 'ImportedMotion');
    setNewMotionName(stem || 'Imported Motion');
    setCode(text);
    setValidationMsg({ok: true, text: `Loaded "${file.name}" into editor. Click Save Custom to register.`});
  };

  const stepPreviewFrame = (delta: number) => {
    playerRef.current?.pause();
    const next = Math.max(0, Math.min(previewDuration - 1, previewFrame + delta));
    playerRef.current?.seekTo(next);
    setPreviewFrame(next);
  };

  const frameStyle = {
    '--preview-width': settings.width,
    '--preview-height': settings.height,
  } as CSSProperties;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Motion Code Editor"
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-6"
    >
      <div className="w-full max-w-6xl h-[90vh] rounded-[var(--studio-radius-lg)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] flex flex-col overflow-hidden shadow-2xl">
        {/* Modal Header */}
        <div className="shrink-0 px-4 py-2.5 border-b border-[var(--studio-border-subtle)] flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-xs font-semibold text-[var(--studio-text-primary)] whitespace-nowrap">
              Motion Studio &amp; Code Editor
            </span>
            {!isCreatingNew && selectedMotion ? (
              <div className="w-56">
                <Select
                  aria-label="Select motion to edit"
                  options={motionSelectOptions}
                  value={selectedMotion.id}
                  onChange={(event) => openMotionEditor(event.target.value)}
                />
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label="New motion ID"
                  value={newMotionId}
                  onChange={(event) => setNewMotionId(event.target.value)}
                  placeholder="MotionId"
                  className="h-7 w-36 px-2 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] font-mono text-xs text-[var(--studio-text-primary)]"
                />
                <input
                  type="text"
                  aria-label="New motion name"
                  value={newMotionName}
                  onChange={(event) => setNewMotionName(event.target.value)}
                  placeholder="Display Name"
                  className="h-7 w-40 px-2 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)]"
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <input
              ref={importTsxRef}
              type="file"
              accept=".tsx"
              className="hidden"
              onChange={(event) => {
                void handleImportTsxIntoEditor(event.target.files?.[0]);
                event.target.value = '';
              }}
            />

            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setIsCreatingNew(true);
                setCode(NEW_MOTION_TEMPLATE);
                setValidationMsg(null);
              }}
            >
              New TSX
            </Button>
            <Button
              variant="ghost"
              size="sm"
              leadingIcon={<IconUpload size={12} />}
              onClick={() => importTsxRef.current?.click()}
            >
              Import TSX
            </Button>
            <Button variant="ghost" size="sm" onClick={handleExportTsx}>
              Export TSX
            </Button>
            <Button variant="default" size="sm" disabled={isBusy} onClick={() => void handleValidate()}>
              Validate
            </Button>
            <Button
              variant="primary"
              size="sm"
              leadingIcon={<IconSave size={12} />}
              disabled={isBusy}
              onClick={() => void handleSave()}
            >
              {isCreatingNew || selectedMotion?.isBuiltIn ? 'Save as Custom' : 'Save'}
            </Button>
            <IconButton label="Close code editor" icon={<IconX size={14} />} onClick={closeMotionEditor} />
          </div>
        </div>

        {/* Validation Status Banner */}
        {validationMsg ? (
          <div
            role="alert"
            className={`shrink-0 px-4 py-1.5 border-b text-[11px] flex items-center gap-2 ${
              validationMsg.ok
                ? 'border-emerald-500/30 bg-emerald-950/35 text-emerald-200'
                : 'border-red-500/40 bg-red-950/40 text-red-200'
            }`}
          >
            {!validationMsg.ok ? <IconAlert size={13} className="shrink-0" /> : null}
            <span>{validationMsg.text}</span>
          </div>
        ) : null}

        {/* Split Editor + Live Remotion Player Preview */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_420px]">
          <div className="min-h-0 min-w-0 border-b lg:border-b-0 lg:border-r border-[var(--studio-border-subtle)]">
            <Editor
              height="100%"
              language="typescript"
              theme="vs-dark"
              path={`file:///${isCreatingNew ? newMotionId : selectedMotion?.id ?? 'Motion'}.tsx`}
              value={code}
              beforeMount={configureMonacoTsx}
              onChange={(val) => setCode(val ?? '')}
              options={{
                minimap: {enabled: false},
                fontSize: 12,
                fontFamily: 'JetBrains Mono, monospace',
                tabSize: 2,
                scrollBeyondLastLine: false,
                automaticLayout: true,
              }}
            />
          </div>

          <div className="min-h-0 flex flex-col bg-[var(--studio-bg-app)]">
            <div className="h-9 px-3 border-b border-[var(--studio-border-subtle)] flex items-center justify-between text-xs font-medium text-[var(--studio-text-secondary)]">
              <span>Live Motion Preview</span>
              <span className="font-mono text-[10px] tabular-nums text-[var(--studio-text-muted)]">
                {settings.width}×{settings.height} · {settings.fps} fps
              </span>
            </div>

            <div className="p-3 flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto">
              {/* Aspect-ratio preserved letterboxed stage */}
              <div className="studio-preview-stage w-full h-56 shrink-0 border border-[var(--studio-border-default)] rounded-[var(--studio-radius-sm)] bg-[#07080b] p-2 flex items-center justify-center overflow-hidden">
                {selectedMotion && !isCreatingNew ? (
                  <div
                    style={{
                      ...frameStyle,
                      backgroundImage:
                        'linear-gradient(45deg, #11141a 25%, transparent 25%), linear-gradient(-45deg, #11141a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #11141a 75%), linear-gradient(-45deg, transparent 75%, #11141a 75%)',
                      backgroundSize: '16px 16px',
                      backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0',
                    }}
                    className="studio-preview-frame border border-[var(--studio-border-subtle)] overflow-hidden"
                  >
                    <Player
                      ref={playerRef}
                      component={MotionRenderer}
                      inputProps={{motion: selectedMotion, motionProps: previewProps}}
                      durationInFrames={previewDuration}
                      compositionWidth={settings.width}
                      compositionHeight={settings.height}
                      fps={settings.fps}
                      playbackRate={previewSpeed}
                      style={{width: '100%', height: '100%', backgroundColor: 'transparent'}}
                      controls={false}
                      loop
                    />
                  </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-center px-4 text-xs text-[var(--studio-text-muted)]">
                    Save as Custom to register and preview the new motion component.
                  </div>
                )}
              </div>

              {/* Scrubber & Transport Controls */}
              {selectedMotion && !isCreatingNew ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      aria-label="Motion preview scrubber"
                      min={0}
                      max={Math.max(0, previewDuration - 1)}
                      value={Math.min(Math.max(0, previewDuration - 1), previewFrame)}
                      onChange={(event) => {
                        const f = Number(event.target.value);
                        playerRef.current?.pause();
                        playerRef.current?.seekTo(f);
                        setPreviewFrame(f);
                      }}
                      className="flex-1 h-1.5 accent-[var(--studio-accent)] cursor-pointer"
                    />
                    <span className="font-mono text-[10px] tabular-nums text-[var(--studio-text-muted)] shrink-0">
                      {previewFrame}/{previewDuration}f ({formatSecondsFixed(previewFrame, settings.fps, 2)}s)
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1">
                      <IconButton
                        label="Stop motion preview"
                        icon={<IconStop size={13} />}
                        onClick={() => {
                          playerRef.current?.pause();
                          playerRef.current?.seekTo(0);
                          setPreviewFrame(0);
                        }}
                      />
                      <IconButton
                        label="Previous motion frame"
                        icon={<IconPrevFrame size={13} />}
                        onClick={() => stepPreviewFrame(-1)}
                      />
                      <IconButton
                        label="Play motion preview"
                        icon={<IconPlay size={13} />}
                        active={previewPlaying}
                        onClick={() => playerRef.current?.play()}
                      />
                      <IconButton
                        label="Pause motion preview"
                        icon={<IconPause size={13} />}
                        onClick={() => playerRef.current?.pause()}
                      />
                      <IconButton
                        label="Next motion frame"
                        icon={<IconNextFrame size={13} />}
                        onClick={() => stepPreviewFrame(1)}
                      />
                    </div>

                    <div className="flex items-center gap-1.5">
                      <div className="w-16">
                        <Select
                          aria-label="Motion preview speed"
                          options={MOTION_PREVIEW_SPEEDS}
                          value={String(previewSpeed)}
                          onChange={(e) => setPreviewSpeed(Number(e.target.value))}
                        />
                      </div>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          addMotionClip(selectedMotion.id);
                          closeMotionEditor();
                        }}
                      >
                        Insert
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Live Motion Props Preview Controls */}
              {selectedMotion && !isCreatingNew && selectedMotion.configSchema.length > 0 ? (
                <div className="border-t border-[var(--studio-border-subtle)] pt-2.5 flex flex-col gap-2">
                  <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
                    Preview Props
                  </span>
                  {selectedMotion.configSchema.map((field) => {
                    const val = previewProps[field.key] ?? field.default;
                    const updateProp = (nextVal: MotionConfigValue) =>
                      setPreviewProps((prev) => ({...prev, [field.key]: nextVal}));

                    if (field.type === 'boolean') {
                      return (
                        <Toggle
                          key={field.key}
                          id={`preview-prop-${field.key}`}
                          label={field.label}
                          checked={Boolean(val)}
                          onChange={updateProp}
                        />
                      );
                    }
                    if (field.type === 'number') {
                      return (
                        <NumberInput
                          key={field.key}
                          id={`preview-prop-${field.key}`}
                          label={field.label}
                          min={field.min}
                          max={field.max}
                          step={field.step ?? 1}
                          value={Number(val)}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            if (Number.isFinite(n)) updateProp(n);
                          }}
                        />
                      );
                    }
                    if (field.type === 'select') {
                      const opts = (field.options ?? []).map((opt) =>
                        typeof opt === 'string' ? {value: opt, label: opt} : opt,
                      );
                      return (
                        <Select
                          key={field.key}
                          id={`preview-prop-${field.key}`}
                          label={field.label}
                          options={opts}
                          value={String(val)}
                          onChange={(e) => updateProp(e.target.value)}
                        />
                      );
                    }
                    if (field.type === 'color') {
                      return (
                        <div key={field.key} className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`preview-prop-${field.key}`}
                            className="text-[11px] text-[var(--studio-text-secondary)]"
                          >
                            {field.label}
                          </label>
                          <input
                            id={`preview-prop-${field.key}`}
                            type="color"
                            value={String(val)}
                            onChange={(e) => updateProp(e.target.value)}
                            className="h-6 w-10 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] p-0.5 cursor-pointer"
                          />
                        </div>
                      );
                    }
                    return (
                      <div key={field.key} className="flex flex-col gap-1">
                        <label
                          htmlFor={`preview-prop-${field.key}`}
                          className="text-[11px] text-[var(--studio-text-secondary)]"
                        >
                          {field.label}
                        </label>
                        <input
                          id={`preview-prop-${field.key}`}
                          type="text"
                          value={String(val)}
                          onChange={(e) => updateProp(e.target.value)}
                          className="w-full h-7 px-2 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)]"
                        />
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {selectedMotion?.isBuiltIn && !isCreatingNew ? (
                <p className="text-[11px] text-[var(--studio-text-muted)] leading-relaxed border-t border-[var(--studio-border-subtle)] pt-2.5">
                  Built-in motions are read-only templates. Editing and clicking{' '}
                  <span className="text-[var(--studio-text-primary)]">Save as Custom</span> forks a
                  new custom motion under <span className="font-mono">motions/custom/</span>.
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
