import {useEffect, useState} from 'react';
import {Button, NumberInput, Select, Toggle} from '../../components/ui';
import {DEFAULT_MOTION_BRAND} from '../../presets/brand';
import {
  DEFAULT_EASING_OPTIONS,
  DEFAULT_FONT_FAMILY_OPTIONS,
  type PresetEasing,
} from '../../presets/types';
import {useProjectStore} from '../../store/projectStore';
import {
  AUDIO_SAMPLE_RATES,
  DURATION_POLICIES,
  FPS_OPTIONS,
  OUTPUT_FORMATS,
  QUALITY_PRESETS,
  RESOLUTION_PRESETS,
  findResolutionPresetId,
  type AudioSampleRate,
  type DurationPolicy,
  type OutputFormat,
  type RenderQuality,
  type SupportedFps,
} from '../../types/project';
import {formatSecondsFixed} from '../../utils/timing';
import {computeCompositionDurationInFrames} from '../../utils/validation';

const RESOLUTION_SELECT_OPTIONS = [
  ...RESOLUTION_PRESETS.map((preset) => ({
    value: preset.id,
    label: preset.label,
  })),
  {value: 'custom', label: 'Custom Dimensions'},
];

const FPS_SELECT_OPTIONS = FPS_OPTIONS.map((fps) => ({
  value: String(fps),
  label: `${fps} fps`,
}));

const FORMAT_SELECT_OPTIONS = OUTPUT_FORMATS.map((fmt) => ({
  value: fmt,
  label: fmt.toUpperCase(),
}));

const QUALITY_SELECT_OPTIONS = QUALITY_PRESETS.map((q) => ({
  value: q,
  label: q.charAt(0).toUpperCase() + q.slice(1),
}));

const SAMPLE_RATE_SELECT_OPTIONS = AUDIO_SAMPLE_RATES.map((rate) => ({
  value: String(rate),
  label: `${(rate / 1000).toFixed(rate % 1000 === 0 ? 0 : 1)} kHz`,
}));

const DURATION_POLICY_OPTIONS = DURATION_POLICIES.map((policy) => ({
  value: policy,
  label: policy === 'fixed' ? 'Fixed Explicit Duration' : 'Fit Primary (Image + Video + Narration)',
}));

export function ProjectSettingsPanel() {
  const settings = useProjectStore((state) => state.settings);
  const tracks = useProjectStore((state) => state.tracks);
  const validationError = useProjectStore((state) => state.validationError);
  const updateSettings = useProjectStore((state) => state.updateSettings);
  const applyResolutionPreset = useProjectStore((state) => state.applyResolutionPreset);
  const updateMotionBrand = useProjectStore((state) => state.updateMotionBrand);
  const clearValidationError = useProjectStore((state) => state.clearValidationError);
  const resetSettings = useProjectStore((state) => state.resetSettings);
  const brand = settings.motionBrand ?? DEFAULT_MOTION_BRAND;

  const effectiveDurationInFrames = computeCompositionDurationInFrames(settings, tracks);

  const [lockAspectRatio, setLockAspectRatio] = useState<boolean>(true);
  const [lockedRatio, setLockedRatio] = useState<number>(settings.width / settings.height);

  // Local input drafts allow users to type freely and see inline validation feedback
  // without mutating canonical store state with invalid values.
  const [nameDraft, setNameDraft] = useState<string>(settings.name);
  const [widthDraft, setWidthDraft] = useState<string>(String(settings.width));
  const [heightDraft, setHeightDraft] = useState<string>(String(settings.height));
  const [framesDraft, setFramesDraft] = useState<string>(String(settings.durationInFrames));
  const [secondsDraft, setSecondsDraft] = useState<string>(String(settings.durationSeconds));
  const [bgColorDraft, setBgColorDraft] = useState<string>(settings.backgroundColor);
  const [bgImageDraft, setBgImageDraft] = useState<string>(settings.backgroundImage);

  useEffect(() => {
    setNameDraft(settings.name);
    setWidthDraft(String(settings.width));
    setHeightDraft(String(settings.height));
    setFramesDraft(String(settings.durationInFrames));
    setSecondsDraft(String(settings.durationSeconds));
    setBgColorDraft(settings.backgroundColor);
    setBgImageDraft(settings.backgroundImage);
  }, [settings]);

  const activePresetId = findResolutionPresetId(settings.width, settings.height);

  const handleToggleAspectLock = (checked: boolean) => {
    setLockAspectRatio(checked);
    if (checked && settings.height > 0) {
      setLockedRatio(settings.width / settings.height);
    }
  };

  const handlePresetChange = (presetId: string) => {
    if (presetId === 'custom') return;
    applyResolutionPreset(presetId);
    const preset = RESOLUTION_PRESETS.find((item) => item.id === presetId);
    if (preset) {
      setLockedRatio(preset.width / preset.height);
    }
  };

  const handleWidthChange = (raw: string) => {
    setWidthDraft(raw);
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      updateSettings({width: 0});
      return;
    }
    const nextWidth = Math.trunc(parsed);
    if (lockAspectRatio && lockedRatio > 0 && nextWidth > 0) {
      const nextHeight = Math.max(1, Math.round(nextWidth / lockedRatio));
      const result = updateSettings({width: nextWidth, height: nextHeight});
      if (result.ok) {
        setHeightDraft(String(nextHeight));
      }
      return;
    }
    updateSettings({width: nextWidth});
  };

  const handleHeightChange = (raw: string) => {
    setHeightDraft(raw);
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      updateSettings({height: 0});
      return;
    }
    const nextHeight = Math.trunc(parsed);
    if (lockAspectRatio && lockedRatio > 0 && nextHeight > 0) {
      const nextWidth = Math.max(1, Math.round(nextHeight * lockedRatio));
      const result = updateSettings({width: nextWidth, height: nextHeight});
      if (result.ok) {
        setWidthDraft(String(nextWidth));
      }
      return;
    }
    updateSettings({height: nextHeight});
  };

  const handleFramesChange = (raw: string) => {
    setFramesDraft(raw);
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      updateSettings({durationInFrames: 0});
      return;
    }
    updateSettings({durationInFrames: Math.trunc(parsed)});
  };

  const handleSecondsChange = (raw: string) => {
    setSecondsDraft(raw);
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(parsed)) {
      updateSettings({durationSeconds: -1});
      return;
    }
    updateSettings({durationSeconds: parsed});
  };

  const syncDraftsToValidSettings = () => {
    setNameDraft(settings.name);
    setWidthDraft(String(settings.width));
    setHeightDraft(String(settings.height));
    setFramesDraft(String(settings.durationInFrames));
    setSecondsDraft(String(settings.durationSeconds));
    setBgColorDraft(settings.backgroundColor);
    setBgImageDraft(settings.backgroundImage);
    clearValidationError();
  };

  return (
    <div className="flex flex-col gap-4">
      {validationError ? (
        <div
          role="alert"
          className="rounded-[var(--studio-radius-sm)] border border-red-500/40 bg-red-950/40 px-2.5 py-2 text-[11px] text-red-200 flex items-start justify-between gap-2"
        >
          <span>Error: {validationError}</span>
          <button
            type="button"
            onClick={syncDraftsToValidSettings}
            className="text-[10px] font-medium text-red-100 underline shrink-0"
          >
            Revert
          </button>
        </div>
      ) : null}

      {/* Project Identity */}
      <div className="flex flex-col gap-2">
        <label
          htmlFor="project-name-input"
          className="text-[11px] font-semibold text-[var(--studio-text-secondary)]"
        >
          Project Name
        </label>
        <input
          id="project-name-input"
          type="text"
          value={nameDraft}
          onChange={(event) => {
            const val = event.target.value;
            setNameDraft(val);
            updateSettings({name: val});
          }}
          onBlur={syncDraftsToValidSettings}
          className="w-full h-7 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
        />
      </div>

      {/* Resolution & Aspect Ratio */}
      <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5">
        <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
          Canvas &amp; Resolution
        </span>
        <Select
          id="project-resolution-preset"
          label="Resolution Preset"
          options={RESOLUTION_SELECT_OPTIONS}
          value={activePresetId}
          onChange={(event) => handlePresetChange(event.target.value)}
        />
        <div className="grid grid-cols-2 gap-2">
          <NumberInput
            id="project-width"
            label="Width"
            unit="px"
            min={1}
            max={7680}
            value={widthDraft}
            onChange={(event) => handleWidthChange(event.target.value)}
          />
          <NumberInput
            id="project-height"
            label="Height"
            unit="px"
            min={1}
            max={4320}
            value={heightDraft}
            onChange={(event) => handleHeightChange(event.target.value)}
          />
        </div>
        <Toggle
          id="project-aspect-lock"
          label="Lock aspect ratio"
          checked={lockAspectRatio}
          onChange={handleToggleAspectLock}
        />
      </div>

      {/* Timing & Frame Rate */}
      <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5">
        <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
          Timing &amp; Frame Rate
        </span>
        <div className="grid grid-cols-2 gap-2">
          <Select
            id="project-fps"
            label="Frame Rate"
            options={FPS_SELECT_OPTIONS}
            value={String(settings.fps)}
            onChange={(event) =>
              updateSettings({fps: Number(event.target.value) as SupportedFps})
            }
          />
          <Select
            id="project-duration-policy"
            label="Duration Policy"
            options={DURATION_POLICY_OPTIONS}
            value={settings.durationPolicy}
            onChange={(event) =>
              updateSettings({durationPolicy: event.target.value as DurationPolicy})
            }
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <NumberInput
            id="project-duration-frames"
            label="Duration (Frames)"
            unit="fr"
            min={1}
            step={1}
            value={framesDraft}
            onChange={(event) => handleFramesChange(event.target.value)}
          />
          <NumberInput
            id="project-duration-seconds"
            label="Duration (Seconds)"
            unit="s"
            min={0.1}
            step={0.5}
            value={secondsDraft}
            onChange={(event) => handleSecondsChange(event.target.value)}
          />
        </div>
        {settings.durationPolicy === 'fit-content' ? (
          <div className="text-[11px] font-mono tabular-nums text-[var(--studio-text-muted)]">
            Derived composition: {effectiveDurationInFrames}f (
            {formatSecondsFixed(effectiveDurationInFrames, settings.fps, 3)}s) · Overlays &amp; music never extend
          </div>
        ) : null}
      </div>

      {/* Background */}
      <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5">
        <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
          Stage Background
        </span>
        <div className="flex flex-col gap-1">
          <label
            htmlFor="project-bg-color"
            className="text-[11px] font-medium text-[var(--studio-text-secondary)]"
          >
            Background Color
          </label>
          <div className="flex items-center gap-2">
            <input
              id="project-bg-color-picker"
              aria-label="Pick background color"
              type="color"
              value={settings.backgroundColor}
              onChange={(event) => {
                setBgColorDraft(event.target.value);
                updateSettings({backgroundColor: event.target.value});
              }}
              className="h-7 w-9 shrink-0 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] p-0.5 cursor-pointer"
            />
            <input
              id="project-bg-color"
              type="text"
              value={bgColorDraft}
              onChange={(event) => {
                const val = event.target.value;
                setBgColorDraft(val);
                updateSettings({backgroundColor: val});
              }}
              onBlur={syncDraftsToValidSettings}
              className="flex-1 min-w-0 h-7 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] font-mono text-xs text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <label
              htmlFor="project-bg-image"
              className="text-[11px] font-medium text-[var(--studio-text-secondary)]"
            >
              Background Image URL
            </label>
            {settings.backgroundImage ? (
              <button
                type="button"
                onClick={() => {
                  setBgImageDraft('');
                  updateSettings({backgroundImage: ''});
                }}
                className="text-[10px] text-[var(--studio-text-muted)] hover:text-[var(--studio-text-primary)]"
              >
                Clear
              </button>
            ) : null}
          </div>
          <input
            id="project-bg-image"
            type="text"
            placeholder="https://... or /assets/bg.jpg"
            value={bgImageDraft}
            onChange={(event) => {
              const val = event.target.value;
              setBgImageDraft(val);
              updateSettings({backgroundImage: val});
            }}
            className="w-full h-7 px-2.5 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] border border-[var(--studio-border-default)] text-xs text-[var(--studio-text-primary)] placeholder:text-[var(--studio-text-disabled)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
          />
        </div>
      </div>

      {/* Render & Audio Defaults */}
      <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5">
        <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
          Output &amp; Audio
        </span>
        <div className="grid grid-cols-2 gap-2">
          <Select
            id="project-output-format"
            label="Output Format"
            options={FORMAT_SELECT_OPTIONS}
            value={settings.outputFormat}
            onChange={(event) =>
              updateSettings({outputFormat: event.target.value as OutputFormat})
            }
          />
          <Select
            id="project-quality"
            label="Quality"
            options={QUALITY_SELECT_OPTIONS}
            value={settings.quality}
            onChange={(event) =>
              updateSettings({quality: event.target.value as RenderQuality})
            }
          />
        </div>
        <Select
          id="project-sample-rate"
          label="Audio Sample Rate"
          options={SAMPLE_RATE_SELECT_OPTIONS}
          value={String(settings.audioSampleRate)}
          onChange={(event) =>
            updateSettings({audioSampleRate: Number(event.target.value) as AudioSampleRate})
          }
        />
      </div>

      {/* Motion Brand Kit */}
      <div
        data-testid="project-motion-brand-panel"
        className="border-t border-[var(--studio-border-subtle)] pt-3 flex flex-col gap-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[var(--studio-text-secondary)]">
            Motion Brand Kit
          </span>
          <Toggle
            id="project-brand-enabled"
            label="Sync Presets"
            checked={brand.enabled}
            onChange={(checked) => updateMotionBrand({enabled: checked})}
          />
        </div>

        <p className="text-[10px] text-[var(--studio-text-muted)] leading-snug">
          Applies shared colors, fonts, radius, easing, and motion intensity to linked presets while preserving local overrides.
        </p>

        <div className="grid grid-cols-3 gap-2">
          <label className="flex flex-col gap-1 text-[10px] text-[var(--studio-text-secondary)]">
            <span>Primary</span>
            <input
              type="color"
              aria-label="Brand primary color"
              value={brand.primaryColor}
              onChange={(e) => updateMotionBrand({primaryColor: e.target.value})}
              className="w-full h-7 rounded border border-[var(--studio-border-default)] bg-transparent cursor-pointer p-0.5"
            />
          </label>
          <label className="flex flex-col gap-1 text-[10px] text-[var(--studio-text-secondary)]">
            <span>Secondary</span>
            <input
              type="color"
              aria-label="Brand secondary color"
              value={brand.secondaryColor}
              onChange={(e) => updateMotionBrand({secondaryColor: e.target.value})}
              className="w-full h-7 rounded border border-[var(--studio-border-default)] bg-transparent cursor-pointer p-0.5"
            />
          </label>
          <label className="flex flex-col gap-1 text-[10px] text-[var(--studio-text-secondary)]">
            <span>Accent</span>
            <input
              type="color"
              aria-label="Brand accent color"
              value={brand.accentColor}
              onChange={(e) => updateMotionBrand({accentColor: e.target.value})}
              className="w-full h-7 rounded border border-[var(--studio-border-default)] bg-transparent cursor-pointer p-0.5"
            />
          </label>
        </div>

        <Select
          id="brand-heading-font"
          label="Heading Font"
          options={DEFAULT_FONT_FAMILY_OPTIONS.map((o) => ({value: o.value, label: o.label}))}
          value={brand.headingFont}
          onChange={(e) => updateMotionBrand({headingFont: e.target.value})}
        />

        <Select
          id="brand-body-font"
          label="Body / Subhead Font"
          options={DEFAULT_FONT_FAMILY_OPTIONS.map((o) => ({value: o.value, label: o.label}))}
          value={brand.bodyFont}
          onChange={(e) => updateMotionBrand({bodyFont: e.target.value})}
        />

        <div className="grid grid-cols-2 gap-2">
          <NumberInput
            id="brand-corner-radius"
            label="Corner Radius"
            unit="px"
            min={0}
            max={48}
            step={1}
            value={String(brand.cornerRadius)}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) updateMotionBrand({cornerRadius: Math.max(0, Math.min(48, n))});
            }}
          />
          <NumberInput
            id="brand-motion-intensity"
            label="Motion Scale"
            unit="×"
            min={0.25}
            max={2}
            step={0.05}
            value={String(brand.motionIntensity)}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) updateMotionBrand({motionIntensity: Math.max(0.25, Math.min(2, n))});
            }}
          />
        </div>

        <Select
          id="brand-default-easing"
          label="Default Easing"
          options={DEFAULT_EASING_OPTIONS.map((o) => ({value: o.value, label: o.label}))}
          value={brand.defaultEasing}
          onChange={(e) => updateMotionBrand({defaultEasing: e.target.value as PresetEasing})}
        />
      </div>

      <div className="border-t border-[var(--studio-border-subtle)] pt-3 flex justify-end">
        <Button variant="ghost" size="sm" onClick={resetSettings}>
          Reset Defaults
        </Button>
      </div>
    </div>
  );
}
