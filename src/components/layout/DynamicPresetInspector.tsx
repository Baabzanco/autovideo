import React, {useMemo, useState} from 'react';
import {CALLOUT_TARGET_KEY_MAP} from '../../presets/calloutDefinitions';
import {parseTargetKeyframes} from '../../presets/calloutRenderer';
import {parseBezier, parseBoolean, parseNumber, parseString} from '../../presets/easing';
import {getPresetById, mergePresetDefaults} from '../../presets/registry';
import {
  PRESET_SECTION_LABELS,
  PRESET_SECTIONS,
  type CubicBezierTuple,
  type PresetParameterField,
  type PresetSection,
  type TargetKeyframe,
  type TransitionAlignment,
} from '../../presets/types';
import {useProjectStore} from '../../store/projectStore';
import type {MotionClip} from '../../types/timeline';
import {Button, IconTrash} from '../ui';
import {BezierCurveEditor} from './BezierCurveEditor';

export interface DynamicPresetInspectorProps {
  clip: MotionClip;
  trackLocked: boolean;
}

export const DynamicPresetInspector: React.FC<DynamicPresetInspectorProps> = ({
  clip,
  trackLocked,
}) => {
  const settings = useProjectStore((state) => state.settings);
  const assets = useProjectStore((state) => state.assets);
  const userPresets = useProjectStore((state) => state.userPresets);
  const currentFrame = useProjectStore((state) => state.currentFrame);
  const setCurrentFrame = useProjectStore((state) => state.setCurrentFrame);
  const updatePresetClipParam = useProjectStore((state) => state.updatePresetClipParam);
  const updatePresetTransition = useProjectStore((state) => state.updatePresetTransition);
  const resetPresetClipSection = useProjectStore((state) => state.resetPresetClipSection);
  const resetPresetClipAll = useProjectStore((state) => state.resetPresetClipAll);
  const savePresetFromClip = useProjectStore((state) => state.savePresetFromClip);
  const removeClips = useProjectStore((state) => state.removeClips);

  const [openSections, setOpenSections] = useState<Record<PresetSection, boolean>>({
    content: true,
    transform: true,
    appearance: false,
    typography: false,
    animation: true,
  });
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveStatus, setSaveStatus] = useState<string | null>(null);

  const presetDef = useMemo(
    () => getPresetById(clip.presetId, userPresets),
    [clip.presetId, userPresets],
  );

  const mergedParams = useMemo(() => {
    if (!presetDef) return {};
    return mergePresetDefaults(presetDef, clip.presetParams);
  }, [presetDef, clip.presetParams]);

  if (!presetDef) {
    return (
      <div className="p-3 rounded-[var(--studio-radius-sm)] border border-amber-500/40 bg-amber-950/25 text-xs text-amber-200">
        Preset definition "{clip.presetId}" could not be resolved.
      </div>
    );
  }

  const toggleSection = (section: PresetSection) => {
    setOpenSections((prev) => ({...prev, [section]: !prev[section]}));
  };

  const fieldsBySection = (section: PresetSection): PresetParameterField[] => {
    return presetDef.parameterSchema.filter((field) => {
      if (field.section !== section) return false;
      if (!field.showWhen) return true;
      const actual = mergedParams[field.showWhen.key];
      if (field.showWhen.equals !== undefined && actual !== field.showWhen.equals) return false;
      if (field.showWhen.notEquals !== undefined && actual === field.showWhen.notEquals) return false;
      return true;
    });
  };

  const handleSavePreset = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = saveName.trim();
    if (!cleaned) return;
    const saved = savePresetFromClip(clip.id, cleaned);
    if (saved) {
      setSaveStatus(`Saved "${saved.name}"`);
      setSaveName('');
      setShowSaveForm(false);
      setTimeout(() => setSaveStatus(null), 2500);
    }
  };

  const renderField = (field: PresetParameterField) => {
    const val = mergedParams[field.key];
    const onChange = (nextVal: unknown) => {
      updatePresetClipParam(clip.id, field.key, nextVal);
    };

    if (field.type === 'boolean') {
      const checked = parseBoolean(val, false);
      return (
        <label
          key={field.key}
          className="flex items-center justify-between gap-2 py-1 text-[11px] text-[var(--studio-text-primary)] cursor-pointer"
        >
          <span>{field.label}</span>
          <input
            type="checkbox"
            checked={checked}
            disabled={trackLocked}
            onChange={(e) => onChange(e.target.checked)}
            className="w-3.5 h-3.5 accent-[var(--studio-accent)] cursor-pointer"
          />
        </label>
      );
    }

    if (field.type === 'text') {
      return (
        <label key={field.key} className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
            {field.label}
          </span>
          <input
            type="text"
            disabled={trackLocked}
            value={parseString(val, '')}
            placeholder={field.placeholder}
            onChange={(e) => onChange(e.target.value)}
            className="w-full h-7 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-xs text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
          />
        </label>
      );
    }

    if (field.type === 'textarea') {
      return (
        <label key={field.key} className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
            {field.label}
          </span>
          <textarea
            rows={2}
            disabled={trackLocked}
            value={parseString(val, '')}
            placeholder={field.placeholder}
            onChange={(e) => onChange(e.target.value)}
            className="w-full px-2 py-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-xs text-[var(--studio-text-primary)] resize-y focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
          />
        </label>
      );
    }

    if (field.type === 'gradient') {
      return (
        <label key={field.key} className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
            {field.label}
          </span>
          <div className="flex items-center gap-1.5">
            <span
              className="w-6 h-6 rounded border border-[var(--studio-border-default)] shrink-0"
              style={{background: parseString(val, '')}}
            />
            <input
              type="text"
              disabled={trackLocked}
              value={parseString(val, '')}
              placeholder={field.placeholder}
              onChange={(e) => onChange(e.target.value)}
              className="flex-1 min-w-0 h-7 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[10px] text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
            />
          </div>
        </label>
      );
    }

    if (field.type === 'color') {
      const hex = parseString(val, '#4a4e8f');
      return (
        <label key={field.key} className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-medium text-[var(--studio-text-secondary)] truncate">
            {field.label}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="color"
              disabled={trackLocked}
              value={/^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#4a4e8f'}
              onChange={(e) => onChange(e.target.value)}
              className="w-6 h-6 rounded border border-[var(--studio-border-default)] bg-transparent cursor-pointer p-0"
            />
            <input
              type="text"
              disabled={trackLocked}
              value={hex}
              onChange={(e) => onChange(e.target.value)}
              className="w-20 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[10px] text-[var(--studio-text-primary)]"
            />
          </div>
        </label>
      );
    }

    if (field.type === 'slider') {
      const numVal = parseNumber(val, field.min ?? 0);
      return (
        <div key={field.key} className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-medium text-[var(--studio-text-secondary)]">{field.label}</span>
            <span className="font-mono tabular-nums text-[var(--studio-text-primary)]">
              {Number(numVal.toFixed(2))}
              {field.unit ?? ''}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="range"
              disabled={trackLocked}
              min={field.min ?? 0}
              max={field.max ?? 100}
              step={field.step ?? 1}
              value={numVal}
              onChange={(e) => onChange(Number(e.target.value))}
              className="flex-1 h-1.5 accent-[var(--studio-accent)] cursor-pointer"
            />
            <input
              type="number"
              disabled={trackLocked}
              min={field.min}
              max={field.max}
              step={field.step ?? 1}
              value={Number(numVal.toFixed(2))}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) onChange(n);
              }}
              className="w-14 h-6 px-1 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[10px] text-[var(--studio-text-primary)] text-right"
            />
          </div>
        </div>
      );
    }

    if (field.type === 'number') {
      const numVal = parseNumber(val, field.min ?? 0);
      return (
        <label key={field.key} className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
            {field.label}
            {field.unit ? ` (${field.unit})` : ''}
          </span>
          <input
            type="number"
            disabled={trackLocked}
            min={field.min}
            max={field.max}
            step={field.step ?? 0.1}
            value={numVal}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) onChange(n);
            }}
            className="w-20 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[10px] text-[var(--studio-text-primary)] text-right"
          />
        </label>
      );
    }

    if (field.type === 'select') {
      return (
        <label key={field.key} className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
            {field.label}
          </span>
          <select
            disabled={trackLocked}
            value={parseString(val, field.options?.[0]?.value ?? '')}
            onChange={(e) => onChange(e.target.value)}
            className="w-full h-7 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-xs text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
          >
            {(field.options ?? []).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      );
    }

    if (field.type === 'align') {
      const currentAlign = parseString(val, 'left');
      return (
        <div key={field.key} className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
            {field.label}
          </span>
          <div className="grid grid-cols-3 gap-1">
            {(['left', 'center', 'right'] as const).map((a) => (
              <button
                key={a}
                type="button"
                disabled={trackLocked}
                onClick={() => onChange(a)}
                className={`h-6 rounded-[var(--studio-radius-sm)] border text-[10px] font-medium capitalize transition-colors ${
                  currentAlign === a
                    ? 'bg-[var(--studio-accent)] border-[var(--studio-accent)] text-[var(--studio-accent-fg)]'
                    : 'bg-[var(--studio-bg-elevated)] border-[var(--studio-border-default)] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-primary)]'
                }`}
              >
                {a}
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (field.type === 'media') {
      const acceptedAssets = assets.filter((a) =>
        field.mediaAccept && field.mediaAccept !== 'any'
          ? a.type === field.mediaAccept
          : a.type === 'image' || a.type === 'video',
      );
      return (
        <label key={field.key} className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
            {field.label}
          </span>
          <select
            disabled={trackLocked}
            value={parseString(val, '')}
            onChange={(e) => onChange(e.target.value)}
            className="w-full h-7 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-xs text-[var(--studio-text-primary)]"
          >
            <option value="">Sample Placeholder</option>
            {acceptedAssets.map((asset) => (
              <option key={asset.id} value={asset.id}>
                [{asset.type === 'video' ? 'VID' : 'IMG'}] {asset.name}
              </option>
            ))}
          </select>
        </label>
      );
    }

    if (field.type === 'bezier') {
      const tuple: CubicBezierTuple = parseBezier(val, [0.22, 1, 0.36, 1]);
      return (
        <div key={field.key} className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
            {field.label}
          </span>
          <BezierCurveEditor value={tuple} onChange={onChange} disabled={trackLocked} />
        </div>
      );
    }

    return null;
  };

  const durationFrames = Math.max(1, clip.endFrame - clip.startFrame);
  const durationSeconds = (durationFrames / Math.max(1, settings.fps)).toFixed(2);

  return (
    <div className="flex flex-col gap-3" data-testid="dynamic-preset-inspector">
      {/* Header Summary */}
      <div className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] p-2.5 flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--studio-text-primary)] truncate">
              {presetDef.name}
            </div>
            <div className="text-[10px] text-[var(--studio-text-muted)]">
              {presetDef.category} · v{presetDef.schemaVersion} · {durationFrames}f ({durationSeconds}s)
            </div>
          </div>
          <button
            type="button"
            disabled={trackLocked}
            onClick={() => removeClips([clip.id])}
            className="text-[var(--studio-text-muted)] hover:text-red-400 p-1"
            title="Delete clip"
          >
            <IconTrash size={13} />
          </button>
        </div>

        {/* Transition-specific Duration & Alignment Controls */}
        {clip.isTransition ? (
          <div className="pt-2 border-t border-[var(--studio-border-subtle)] flex flex-col gap-2">
            <div className="text-[10px] font-semibold text-[var(--studio-accent)] uppercase tracking-wider">
              Transition Boundary
            </div>
            <label className="flex items-center justify-between gap-2 text-[10px]">
              <span className="text-[var(--studio-text-secondary)]">Duration (frames)</span>
              <input
                type="number"
                min={2}
                max={180}
                disabled={trackLocked}
                value={clip.transition?.durationInFrames ?? durationFrames}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n >= 2) {
                    updatePresetTransition(clip.id, {durationInFrames: Math.round(n)});
                  }
                }}
                className="w-16 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] font-mono text-[10px] text-[var(--studio-text-primary)] text-right"
              />
            </label>
            <div className="grid grid-cols-3 gap-1">
              {(['start', 'center', 'end'] as TransitionAlignment[]).map((align) => {
                const active = (clip.transition?.alignment ?? 'center') === align;
                return (
                  <button
                    key={align}
                    type="button"
                    disabled={trackLocked}
                    onClick={() => updatePresetTransition(clip.id, {alignment: align})}
                    className={`h-6 rounded-[var(--studio-radius-sm)] border text-[10px] font-medium capitalize transition-colors ${
                      active
                        ? 'bg-[var(--studio-accent)] border-[var(--studio-accent)] text-[var(--studio-accent-fg)]'
                        : 'bg-[var(--studio-bg-panel)] border-[var(--studio-border-default)] text-[var(--studio-text-secondary)]'
                    }`}
                  >
                    {align}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Actions: Save as User Preset + Reset All */}
        <div className="flex items-center gap-1.5 pt-1 border-t border-[var(--studio-border-subtle)]">
          <Button
            variant="primary"
            size="sm"
            className="flex-1 !h-6 !text-[10px]"
            onClick={() => setShowSaveForm((prev) => !prev)}
            data-testid="save-user-preset-toggle"
          >
            Save as Preset
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="!h-6 !text-[10px]"
            disabled={trackLocked}
            onClick={() => resetPresetClipAll(clip.id)}
            data-testid="reset-all-preset-btn"
          >
            Reset All
          </Button>
        </div>

        {showSaveForm ? (
          <form onSubmit={handleSavePreset} className="flex items-center gap-1 pt-1">
            <input
              type="text"
              placeholder="New preset name..."
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              data-testid="save-user-preset-input"
              className="flex-1 min-w-0 h-6 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] text-[11px] text-[var(--studio-text-primary)]"
              autoFocus
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              className="!h-6 !px-2 !text-[10px]"
              data-testid="save-user-preset-confirm"
            >
              Save
            </Button>
          </form>
        ) : null}

        {saveStatus ? (
          <div className="text-[10px] text-emerald-400 font-medium">{saveStatus}</div>
        ) : null}
      </div>

      {/* Manual Target Keyframes (for Animated Callout presets — explicit manual keyframing) */}
      {(() => {
        const effId =
          presetDef.isUserPreset && presetDef.sourcePresetId
            ? presetDef.sourcePresetId
            : presetDef.id;
        const targetMap = CALLOUT_TARGET_KEY_MAP[effId];
        if (!targetMap) return null;

        const keyframes = parseTargetKeyframes(mergedParams.targetKeyframes);
        const localFrame = Math.max(0, Math.min(durationFrames, currentFrame - clip.startFrame));
        const currentX = Math.round(parseNumber(mergedParams[targetMap.xKey], 50) * 2) / 2;
        const currentY = Math.round(parseNumber(mergedParams[targetMap.yKey], 50) * 2) / 2;

        const handleAddKeyframe = () => {
          const filtered = keyframes.filter((kf) => kf.frame !== localFrame);
          const next: TargetKeyframe[] = [...filtered, {frame: localFrame, x: currentX, y: currentY}].sort(
            (a, b) => a.frame - b.frame,
          );
          updatePresetClipParam(clip.id, 'targetKeyframes', next);
        };

        const handleRemoveKeyframe = (frame: number) => {
          const next = keyframes.filter((kf) => kf.frame !== frame);
          updatePresetClipParam(clip.id, 'targetKeyframes', next);
        };

        return (
          <div
            data-testid="manual-target-keyframes"
            className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] p-2.5 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold text-[var(--studio-text-primary)]">
                  Manual Target Keyframes
                </div>
                <div className="text-[9px] text-[var(--studio-text-muted)]">
                  {targetMap.label} · frame {localFrame}f ({currentX}%, {currentY}%)
                </div>
              </div>
              <Button
                variant="default"
                size="sm"
                className="!h-6 !px-2 !text-[10px] shrink-0"
                disabled={trackLocked}
                onClick={handleAddKeyframe}
                data-testid="add-target-keyframe-btn"
              >
                + Key
              </Button>
            </div>
            {keyframes.length > 0 ? (
              <div className="flex flex-col gap-1 max-h-28 overflow-y-auto">
                {keyframes.map((kf) => (
                  <div
                    key={kf.frame}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] text-[10px]"
                  >
                    <button
                      type="button"
                      onClick={() => setCurrentFrame(clip.startFrame + kf.frame, 'user')}
                      className="font-mono text-[var(--studio-accent)] hover:underline"
                      title="Jump playhead to keyframe"
                    >
                      {kf.frame}f
                    </button>
                    <span className="font-mono text-[var(--studio-text-secondary)]">
                      {kf.x}%, {kf.y}%
                    </span>
                    <button
                      type="button"
                      disabled={trackLocked}
                      onClick={() => handleRemoveKeyframe(kf.frame)}
                      className="text-[var(--studio-text-muted)] hover:text-red-400"
                      title="Remove keyframe"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[9px] text-[var(--studio-text-muted)]">
                Optional manual interpolation. Move target handle or sliders and click + Key.
              </div>
            )}
          </div>
        );
      })()}

      {/* Collapsible Schema-Driven Sections */}
      <div className="flex flex-col gap-1.5">
        {PRESET_SECTIONS.map((section) => {
          const fields = fieldsBySection(section);
          if (fields.length === 0) return null;
          const isOpen = openSections[section];

          return (
            <div
              key={section}
              data-testid={`preset-section-${section}`}
              className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] overflow-hidden"
            >
              <div className="flex items-center justify-between px-2.5 py-1.5 bg-[var(--studio-bg-elevated)] border-b border-[var(--studio-border-subtle)]">
                <button
                  type="button"
                  onClick={() => toggleSection(section)}
                  aria-expanded={isOpen}
                  className="flex-1 flex items-center gap-1.5 text-left text-[11px] font-semibold text-[var(--studio-text-primary)]"
                >
                  <span className="text-[9px] text-[var(--studio-text-muted)]">
                    {isOpen ? '▾' : '▸'}
                  </span>
                  <span>{PRESET_SECTION_LABELS[section]}</span>
                </button>
                <button
                  type="button"
                  disabled={trackLocked}
                  onClick={() => resetPresetClipSection(clip.id, section)}
                  className="text-[9px] font-medium text-[var(--studio-text-muted)] hover:text-[var(--studio-accent)] px-1"
                  title={`Reset ${PRESET_SECTION_LABELS[section]}`}
                  data-testid={`reset-section-${section}`}
                >
                  Reset
                </button>
              </div>

              {isOpen ? (
                <div className="p-2.5 flex flex-col gap-2.5">
                  {fields.map(renderField)}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
};
