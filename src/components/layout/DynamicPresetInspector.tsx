import React, {useMemo, useState} from 'react';
import {
  DEFAULT_MOTION_BRAND,
  getBrandOverridesMap,
  resolveBrandPresetParams,
} from '../../presets/brand';
import {CALLOUT_TARGET_KEY_MAP} from '../../presets/calloutDefinitions';
import {parseTargetKeyframes} from '../../presets/calloutRenderer';
import {parseBezier, parseBoolean, parseNumber, parseString} from '../../presets/easing';
import {KINETIC_TIMING_PRESET_MAP} from '../../presets/kineticDefinitions';
import {getBuiltInPresets, getPresetById, mergePresetDefaults} from '../../presets/registry';
import {validateTransitionHandles} from '../../presets/transitionUtils';
import {
  INSPECTOR_DISPLAY_SECTION_LABELS,
  INSPECTOR_DISPLAY_SECTIONS,
  PRESET_CATEGORIES,
  type CubicBezierTuple,
  type InspectorDisplaySection,
  type PresetCategory,
  type PresetParameterField,
  type PresetSection,
  type PresetShowWhenCondition,
  type TargetKeyframe,
  type TransitionAlignment,
} from '../../presets/types';
import {buildStyleTokenPatch} from '../../presets/ytStyles';
import {useProjectStore} from '../../store/projectStore';
import type {MotionClip} from '../../types/timeline';
import {Button, IconLink, IconSearch, IconTrash} from '../ui';
import {AnimationTimingEditor} from './AnimationTimingEditor';
import {BezierCurveEditor} from './BezierCurveEditor';
import {KineticWordTimingEditor} from './KineticWordTimingEditor';

export interface DynamicPresetInspectorProps {
  clip: MotionClip;
  trackLocked: boolean;
}

const TIMING_EDITOR_OWNED_KEYS = new Set([
  'delay',
  'entranceDuration',
  'holdDuration',
  'exitDuration',
  'easing',
  'bezierCurve',
]);

function matchesShowWhen(
  showWhen: PresetShowWhenCondition | PresetShowWhenCondition[] | undefined,
  params: Record<string, unknown>,
): boolean {
  if (!showWhen) return true;
  const list = Array.isArray(showWhen) ? showWhen : [showWhen];
  return list.every((cond) => {
    const actual = params[cond.key];
    if (cond.equals !== undefined && actual !== cond.equals) return false;
    if (cond.notEquals !== undefined && actual === cond.notEquals) return false;
    if (cond.greaterThan !== undefined) {
      if (typeof actual !== 'number' || actual <= cond.greaterThan) return false;
    }
    return true;
  });
}

function buildGeneratedPresetPosterDataUrl(
  name: string,
  category: string,
  accentHex: string,
  bgHex: string,
  textHex: string,
): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${esc(bgHex)}"/>
        <stop offset="100%" stop-color="${esc(accentHex)}" stop-opacity="0.7"/>
      </linearGradient>
    </defs>
    <rect width="320" height="180" fill="url(#g)"/>
    <rect x="18" y="18" width="284" height="144" rx="12" fill="none" stroke="${esc(accentHex)}" stroke-width="2" stroke-opacity="0.65"/>
    <text x="160" y="76" text-anchor="middle" fill="${esc(accentHex)}" font-family="system-ui,sans-serif" font-size="11" font-weight="700" letter-spacing="1.5">${esc(category.toUpperCase())}</text>
    <text x="160" y="104" text-anchor="middle" fill="${esc(textHex)}" font-family="system-ui,sans-serif" font-size="17" font-weight="700">${esc(name.slice(0, 26))}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const DynamicPresetInspector: React.FC<DynamicPresetInspectorProps> = ({
  clip,
  trackLocked,
}) => {
  const settings = useProjectStore((state) => state.settings);
  const tracks = useProjectStore((state) => state.tracks);
  const assets = useProjectStore((state) => state.assets);
  const userPresets = useProjectStore((state) => state.userPresets);
  const currentFrame = useProjectStore((state) => state.currentFrame);
  const setCurrentFrame = useProjectStore((state) => state.setCurrentFrame);
  const updatePresetClipParam = useProjectStore((state) => state.updatePresetClipParam);
  const updatePresetClipParams = useProjectStore((state) => state.updatePresetClipParams);
  const updatePresetTransition = useProjectStore((state) => state.updatePresetTransition);
  const replacePresetTransition = useProjectStore((state) => state.replacePresetTransition);
  const replacePresetClip = useProjectStore((state) => state.replacePresetClip);
  const copyClipProperties = useProjectStore((state) => state.copyClipProperties);
  const pasteClipProperties = useProjectStore((state) => state.pasteClipProperties);
  const copiedClipProperties = useProjectStore((state) => state.copiedClipProperties);
  const duplicateClips = useProjectStore((state) => state.duplicateClips);
  const importFiles = useProjectStore((state) => state.importFiles);
  const resetPresetClipSection = useProjectStore((state) => state.resetPresetClipSection);
  const resetPresetClipAll = useProjectStore((state) => state.resetPresetClipAll);
  const resetClipToOriginalBuiltIn = useProjectStore((state) => state.resetClipToOriginalBuiltIn);
  const savePresetFromClip = useProjectStore((state) => state.savePresetFromClip);
  const removeClips = useProjectStore((state) => state.removeClips);

  const [openSections, setOpenSections] = useState<Record<InspectorDisplaySection, boolean>>({
    content: true,
    layout: true,
    transform: true,
    appearance: false,
    typography: false,
    animation: true,
    advanced: false,
  });
  const [propertySearch, setPropertySearch] = useState('');
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveDescription, setSaveDescription] = useState('');
  const [saveCategory, setSaveCategory] = useState<PresetCategory>('Animated Callouts');
  const [saveThumbDataUrl, setSaveThumbDataUrl] = useState<string>('');
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [pasteStatus, setPasteStatus] = useState<string | null>(null);

  const presetDef = useMemo(
    () => getPresetById(clip.presetId, userPresets),
    [clip.presetId, userPresets],
  );

  const rawMergedParams = useMemo(() => {
    if (!presetDef) return {};
    return mergePresetDefaults(presetDef, clip.presetParams);
  }, [presetDef, clip.presetParams]);

  const motionBrand = settings.motionBrand ?? DEFAULT_MOTION_BRAND;
  const effectiveParams = useMemo(() => {
    if (!presetDef) return {};
    return resolveBrandPresetParams(presetDef, rawMergedParams, motionBrand);
  }, [presetDef, rawMergedParams, motionBrand]);

  const brandOverrides = useMemo(
    () => getBrandOverridesMap(rawMergedParams),
    [rawMergedParams],
  );
  const isClipInheritingBrand =
    Boolean(motionBrand.enabled) && rawMergedParams.inheritBrand !== false;

  const transitionOptions = useMemo(
    () => getBuiltInPresets().filter((p) => p.category === 'Custom Transitions'),
    [],
  );

  const overlayPresetOptions = useMemo(
    () => getBuiltInPresets().filter((p) => p.compatibility.kind !== 'transition'),
    [],
  );

  const handleReport = useMemo(() => {
    if (!clip.isTransition) return null;
    return validateTransitionHandles(tracks, assets, clip, settings.fps);
  }, [clip, tracks, assets, settings.fps]);

  const schemaKeys = useMemo(
    () => new Set((presetDef?.parameterSchema ?? []).map((f) => f.key)),
    [presetDef],
  );
  const hasAnyBrandLinkableField = useMemo(
    () => (presetDef?.parameterSchema ?? []).some((f) => Boolean(f.brandKey)),
    [presetDef],
  );

  if (!presetDef) {
    return (
      <div className="p-3 rounded-[var(--studio-radius-sm)] border border-amber-500/40 bg-amber-950/25 text-xs text-amber-200">
        Preset definition "{clip.presetId}" could not be resolved.
      </div>
    );
  }

  const toggleSection = (section: InspectorDisplaySection) => {
    setOpenSections((prev) => ({...prev, [section]: !prev[section]}));
  };

  const normalizedQuery = propertySearch.trim().toLowerCase();

  const fieldsByDisplaySection = (section: InspectorDisplaySection): PresetParameterField[] => {
    return presetDef.parameterSchema.filter((field) => {
      const targetDisplaySection: InspectorDisplaySection = field.displaySection ?? field.section;
      if (targetDisplaySection !== section) return false;
      if (!matchesShowWhen(field.showWhen, effectiveParams)) return false;
      if (normalizedQuery) {
        const matchLabel = field.label.toLowerCase().includes(normalizedQuery);
        const matchKey = field.key.toLowerCase().includes(normalizedQuery);
        const matchGroup = (field.groupLabel ?? '').toLowerCase().includes(normalizedQuery);
        if (!matchLabel && !matchKey && !matchGroup) return false;
      }
      return true;
    });
  };

  const updateFieldParam = (field: PresetParameterField, nextVal: unknown) => {
    if (field.brandKey && isClipInheritingBrand && !brandOverrides[field.key]) {
      updatePresetClipParams(clip.id, {
        [field.key]: nextVal,
        brandOverrides: {...brandOverrides, [field.key]: true},
      });
      return;
    }
    updatePresetClipParam(clip.id, field.key, nextVal);
  };

  const toggleFieldBrandLink = (fieldKey: string) => {
    const currentlyOverridden = Boolean(brandOverrides[fieldKey]);
    const nextOverrides = {...brandOverrides};
    if (currentlyOverridden) {
      delete nextOverrides[fieldKey];
    } else {
      nextOverrides[fieldKey] = true;
    }
    updatePresetClipParam(clip.id, 'brandOverrides', nextOverrides);
  };

  const handleOpenSaveForm = () => {
    if (!showSaveForm) {
      setSaveName(`${presetDef.name} Custom`);
      setSaveDescription(presetDef.description);
      setSaveCategory(presetDef.category);
      setSaveThumbDataUrl('');
    }
    setShowSaveForm((prev) => !prev);
  };

  const handleSavePreset = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = saveName.trim();
    if (!cleaned) return;
    const saved = savePresetFromClip(clip.id, {
      name: cleaned,
      description: saveDescription.trim() || undefined,
      category: saveCategory,
      thumbnailDataUrl: saveThumbDataUrl || undefined,
    });
    if (saved) {
      setSaveStatus(`Saved "${saved.name}"`);
      setSaveName('');
      setSaveDescription('');
      setSaveThumbDataUrl('');
      setShowSaveForm(false);
      setTimeout(() => setSaveStatus(null), 2500);
    }
  };

  const renderBrandBadge = (field: PresetParameterField) => {
    if (!field.brandKey || !isClipInheritingBrand) return null;
    const isOverridden = Boolean(brandOverrides[field.key]);
    return (
      <button
        type="button"
        disabled={trackLocked}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleFieldBrandLink(field.key);
        }}
        title={
          isOverridden
            ? 'Overriding project brand — click to re-link to shared brand'
            : 'Linked to project brand — click to override locally'
        }
        data-testid={`brand-link-toggle-${field.key}`}
        className={`inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[8px] font-mono uppercase border transition-colors ${
          isOverridden
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
            : 'border-[var(--studio-accent)]/40 bg-[var(--studio-accent)]/12 text-[var(--studio-accent)] hover:bg-[var(--studio-accent)]/25'
        }`}
      >
        <IconLink size={8} />
        <span>{isOverridden ? 'Override' : 'Brand'}</span>
      </button>
    );
  };

  const renderField = (field: PresetParameterField) => {
    const val = effectiveParams[field.key];
    const onChange = (nextVal: unknown) => updateFieldParam(field, nextVal);

    if (field.type === 'boolean') {
      const checked = parseBoolean(val, false);
      return (
        <label
          key={field.key}
          className="flex items-center justify-between gap-2 py-1 text-[11px] text-[var(--studio-text-primary)] cursor-pointer"
        >
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="truncate">{field.label}</span>
            {renderBrandBadge(field)}
          </span>
          <input
            type="checkbox"
            checked={checked}
            disabled={trackLocked}
            onChange={(e) => onChange(e.target.checked)}
            className="w-3.5 h-3.5 accent-[var(--studio-accent)] cursor-pointer shrink-0"
          />
        </label>
      );
    }

    if (field.type === 'text') {
      return (
        <label key={field.key} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
              {field.label}
            </span>
            {renderBrandBadge(field)}
          </div>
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
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
              {field.label}
            </span>
            {renderBrandBadge(field)}
          </div>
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
          <span className="flex items-center gap-1 min-w-0">
            <span className="text-[10px] font-medium text-[var(--studio-text-secondary)] truncate">
              {field.label}
            </span>
            {renderBrandBadge(field)}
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
          <div className="flex items-center justify-between text-[10px] gap-1">
            <span className="flex items-center gap-1 min-w-0 font-medium text-[var(--studio-text-secondary)]">
              <span className="truncate">{field.label}</span>
              {renderBrandBadge(field)}
            </span>
            <span className="font-mono tabular-nums text-[var(--studio-text-primary)] shrink-0">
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
              className="w-14 h-6 px-1 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[10px] tabular-nums text-[var(--studio-text-primary)] text-right"
            />
          </div>
        </div>
      );
    }

    if (field.type === 'number') {
      const numVal = parseNumber(val, field.min ?? 0);
      return (
        <label key={field.key} className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 min-w-0 text-[10px] font-medium text-[var(--studio-text-secondary)]">
            <span className="truncate">
              {field.label}
              {field.unit ? ` (${field.unit})` : ''}
            </span>
            {renderBrandBadge(field)}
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
            className="w-20 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[10px] tabular-nums text-[var(--studio-text-primary)] text-right shrink-0"
          />
        </label>
      );
    }

    if (field.type === 'select') {
      const currentSelectVal = parseString(val, field.options?.[0]?.value ?? '');
      const isStyleSelector = field.key === 'designStyle';
      return (
        <div key={field.key} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
              {field.label}
            </span>
            {renderBrandBadge(field)}
          </div>
          <div className="flex items-center gap-1.5">
            <select
              disabled={trackLocked}
              value={currentSelectVal}
              onChange={(e) => onChange(e.target.value)}
              className="flex-1 min-w-0 h-7 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-xs text-[var(--studio-text-primary)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
            >
              {(field.options ?? []).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            {isStyleSelector && currentSelectVal !== 'custom' ? (
              <button
                type="button"
                disabled={trackLocked}
                onClick={() => {
                  const patch = buildStyleTokenPatch(currentSelectVal);
                  if (patch) {
                    updatePresetClipParams(clip.id, {...patch, designStyle: 'custom'});
                  }
                }}
                title="Copy style colors & fonts into individual controls so you can tweak them"
                className="h-7 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-[10px] font-medium text-[var(--studio-text-secondary)] hover:text-[var(--studio-accent)] shrink-0"
              >
                Bake
              </button>
            ) : null}
          </div>
        </div>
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
      const fileAcceptAttr =
        field.mediaAccept === 'audio'
          ? 'audio/*'
          : field.mediaAccept === 'image'
            ? 'image/*'
            : field.mediaAccept === 'video'
              ? 'video/*'
              : 'image/*,video/*';
      return (
        <div key={field.key} className="flex flex-col gap-1">
          <span className="text-[10px] font-medium text-[var(--studio-text-secondary)]">
            {field.label}
          </span>
          <div className="flex items-center gap-1.5">
            <select
              disabled={trackLocked}
              value={parseString(val, '')}
              onChange={(e) => onChange(e.target.value)}
              className="flex-1 min-w-0 h-7 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-xs text-[var(--studio-text-primary)]"
            >
              <option value="">
                {field.mediaAccept === 'audio' ? 'None (Muted)' : 'Sample Placeholder'}
              </option>
              {acceptedAssets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  [{asset.type === 'video' ? 'VID' : asset.type === 'audio' ? 'AUD' : 'IMG'}] {asset.name}
                </option>
              ))}
            </select>
            <label
              title={`Upload ${field.mediaAccept ?? 'media'} file`}
              className={`h-7 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-[10px] font-medium text-[var(--studio-text-secondary)] hover:text-[var(--studio-accent)] flex items-center justify-center shrink-0 cursor-pointer ${
                trackLocked ? 'opacity-40 pointer-events-none' : ''
              }`}
            >
              <span>Upload</span>
              <input
                type="file"
                accept={fileAcceptAttr}
                disabled={trackLocked}
                className="hidden"
                onChange={async (e) => {
                  const files = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = '';
                  if (files.length === 0) return;
                  const result = await importFiles(files);
                  if (result.imported > 0) {
                    const updatedAssets = useProjectStore.getState().assets;
                    const match = updatedAssets.find((a) => a.name === files[0].name);
                    if (match) {
                      onChange(match.id);
                    }
                  }
                }}
              />
            </label>
          </div>
        </div>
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
  const clipDurationSec = durationFrames / Math.max(1, settings.fps);
  const durationSeconds = clipDurationSec.toFixed(2);

  const visibleSectionCounts = INSPECTOR_DISPLAY_SECTIONS.map((sec) => ({
    sec,
    fields: fieldsByDisplaySection(sec),
  })).filter((item) => item.fields.length > 0);

  return (
    <div className="flex flex-col gap-3" data-testid="dynamic-preset-inspector">
      {/* Header Summary */}
      <div className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] p-2.5 flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-[var(--studio-text-primary)] truncate">
                {presetDef.name}
              </span>
              <span className="text-[8px] font-mono uppercase px-1 py-0.2 rounded bg-[var(--studio-bg-panel)] border border-[var(--studio-border-subtle)] text-[var(--studio-text-muted)] shrink-0">
                {presetDef.isUserPreset ? 'Custom' : 'Built-In'}
              </span>
            </div>
            <div className="text-[10px] text-[var(--studio-text-muted)] font-mono tabular-nums">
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

        {/* Project Brand Kit Inheritance Control */}
        {motionBrand.enabled && hasAnyBrandLinkableField ? (
          <div
            data-testid="clip-brand-inheritance-bar"
            className="px-2 py-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-accent)]/30 bg-[var(--studio-accent)]/8 flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <div className="text-[10px] font-semibold text-[var(--studio-text-primary)]">
                Project Brand Kit Active
              </div>
              <div className="text-[9px] text-[var(--studio-text-muted)] truncate">
                {Object.keys(brandOverrides).length > 0
                  ? `${Object.keys(brandOverrides).length} local override(s)`
                  : isClipInheritingBrand
                    ? 'Synced with shared brand colors, fonts & radius'
                    : 'Detached from shared brand'}
              </div>
            </div>
            <label className="flex items-center gap-1 text-[10px] font-medium text-[var(--studio-text-secondary)] cursor-pointer shrink-0">
              <input
                type="checkbox"
                disabled={trackLocked}
                checked={rawMergedParams.inheritBrand !== false}
                onChange={(e) =>
                  updatePresetClipParam(clip.id, 'inheritBrand', e.target.checked)
                }
                className="accent-[var(--studio-accent)]"
                data-testid="clip-inherit-brand-toggle"
              />
              <span>Inherit</span>
            </label>
          </div>
        ) : null}

        {/* Transition-specific Duration, Alignment, Replace, Reverse & Handle Validation Controls */}
        {clip.isTransition ? (
          <div
            className="pt-2 border-t border-[var(--studio-border-subtle)] flex flex-col gap-2"
            data-testid="transition-boundary-panel"
          >
            <div className="flex items-center justify-between">
              <div className="text-[10px] font-semibold text-[var(--studio-accent)] uppercase tracking-wider">
                Transition Boundary
              </div>
              <button
                type="button"
                disabled={trackLocked}
                onClick={() => removeClips([clip.id])}
                className="text-[10px] text-[var(--studio-text-muted)] hover:text-red-400 transition-colors disabled:opacity-40"
                data-testid="remove-transition-btn"
              >
                Remove
              </button>
            </div>

            <label className="flex items-center justify-between gap-2 text-[10px]">
              <span className="text-[var(--studio-text-secondary)] shrink-0">Replace</span>
              <select
                disabled={trackLocked}
                value={clip.presetId ?? ''}
                onChange={(e) => replacePresetTransition(clip.id, e.target.value)}
                className="flex-1 min-w-0 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] text-[10px] text-[var(--studio-text-primary)]"
                data-testid="replace-transition-select"
              >
                {transitionOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name}
                  </option>
                ))}
              </select>
            </label>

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

            <label className="flex items-center justify-between gap-2 text-[10px] cursor-pointer">
              <span className="text-[var(--studio-text-secondary)]">Reverse Transition</span>
              <input
                type="checkbox"
                disabled={trackLocked}
                checked={parseBoolean(effectiveParams.reverseTransition, false)}
                onChange={(e) =>
                  updatePresetClipParam(clip.id, 'reverseTransition', e.target.checked)
                }
                className="accent-[var(--studio-accent)]"
                data-testid="reverse-transition-toggle"
              />
            </label>

            {handleReport?.warning ? (
              <div
                className="rounded-[var(--studio-radius-sm)] border border-amber-500/45 bg-amber-500/10 p-2 flex flex-col gap-1.5 text-[10px]"
                data-testid="transition-handle-warning"
              >
                <div className="text-amber-600 dark:text-amber-300 leading-snug">
                  {handleReport.warning}
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    disabled={trackLocked}
                    onClick={() =>
                      updatePresetTransition(clip.id, {
                        durationInFrames: handleReport.maxSafeDurationFrames,
                      })
                    }
                    className="h-5 px-2 rounded-[var(--studio-radius-sm)] border border-amber-500/50 bg-amber-500/20 text-amber-700 dark:text-amber-200 font-medium hover:bg-amber-500/30 disabled:opacity-40"
                    data-testid="clamp-transition-duration-btn"
                  >
                    Clamp to {handleReport.maxSafeDurationFrames}f
                  </button>
                  <label className="flex items-center gap-1 text-[10px] text-[var(--studio-text-secondary)] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={trackLocked}
                      checked={parseBoolean(effectiveParams.freezeFallback, false)}
                      onChange={(e) =>
                        updatePresetClipParam(clip.id, 'freezeFallback', e.target.checked)
                      }
                      className="accent-amber-500"
                    />
                    Freeze fallback
                  </label>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Overlay Quick Swap Preset */}
        {!clip.isTransition ? (
          <label className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--studio-border-subtle)] text-[10px]">
            <span className="text-[var(--studio-text-secondary)] shrink-0">Replace</span>
            <select
              disabled={trackLocked}
              value={presetDef.isUserPreset ? presetDef.sourcePresetId ?? clip.presetId ?? '' : clip.presetId ?? ''}
              onChange={(e) => replacePresetClip(clip.id, e.target.value)}
              className="flex-1 min-w-0 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] text-[10px] text-[var(--studio-text-primary)]"
              data-testid="replace-overlay-preset-select"
            >
              {overlayPresetOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {/* Quick Clipboard & Clip Actions */}
        <div className="grid grid-cols-3 gap-1 pt-1 border-t border-[var(--studio-border-subtle)]">
          <Button
            variant="ghost"
            size="sm"
            className="!h-6 !text-[10px] !px-1"
            disabled={trackLocked}
            onClick={() => duplicateClips([clip.id])}
            data-testid="duplicate-preset-clip-btn"
          >
            Duplicate
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="!h-6 !text-[10px] !px-1"
            onClick={() => {
              if (copyClipProperties(clip.id)) {
                setPasteStatus('Properties copied');
                setTimeout(() => setPasteStatus(null), 1800);
              }
            }}
            data-testid="copy-preset-props-btn"
          >
            Copy Props
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="!h-6 !text-[10px] !px-1"
            disabled={trackLocked || !copiedClipProperties}
            onClick={() => {
              const res = pasteClipProperties(clip.id);
              if (res.ok) {
                setPasteStatus('Properties pasted');
                setTimeout(() => setPasteStatus(null), 1800);
              }
            }}
            data-testid="paste-preset-props-btn"
          >
            Paste Props
          </Button>
        </div>

        {/* Actions: Save as User Preset + Reset All + Reset to Original */}
        <div className="flex items-center gap-1.5 pt-1 border-t border-[var(--studio-border-subtle)] flex-wrap">
          <Button
            variant="primary"
            size="sm"
            className="flex-1 !h-6 !text-[10px]"
            onClick={handleOpenSaveForm}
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
          {presetDef.isUserPreset ? (
            <Button
              variant="ghost"
              size="sm"
              className="!h-6 !text-[10px]"
              disabled={trackLocked}
              onClick={() => resetClipToOriginalBuiltIn(clip.id)}
              title="Revert clip back to its original built-in preset defaults"
              data-testid="reset-to-builtin-btn"
            >
              Original
            </Button>
          ) : null}
        </div>

        {showSaveForm ? (
          <form
            onSubmit={handleSavePreset}
            className="flex flex-col gap-1.5 pt-2 border-t border-[var(--studio-border-subtle)]"
          >
            <input
              type="text"
              placeholder="New preset name..."
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              data-testid="save-user-preset-input"
              className="w-full h-6 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] text-[11px] text-[var(--studio-text-primary)]"
              autoFocus
            />
            <input
              type="text"
              placeholder="Short description (optional)..."
              value={saveDescription}
              onChange={(e) => setSaveDescription(e.target.value)}
              className="w-full h-6 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] text-[11px] text-[var(--studio-text-primary)]"
            />
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Custom preset category"
                value={saveCategory}
                onChange={(e) => setSaveCategory(e.target.value as PresetCategory)}
                className="flex-1 min-w-0 h-6 px-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] text-[10px] text-[var(--studio-text-primary)]"
              >
                {PRESET_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  setSaveThumbDataUrl(
                    buildGeneratedPresetPosterDataUrl(
                      saveName || presetDef.name,
                      saveCategory,
                      parseString(effectiveParams.accentColor, '#6366f1'),
                      parseString(effectiveParams.bgColor, '#1b1228'),
                      parseString(effectiveParams.textColor, '#ffffff'),
                    ),
                  )
                }
                className="h-6 px-2 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] text-[10px] text-[var(--studio-text-secondary)] hover:text-[var(--studio-text-primary)] shrink-0"
                title="Capture color/style poster thumbnail"
              >
                {saveThumbDataUrl ? 'Poster ✓' : 'Poster'}
              </button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                className="!h-6 !px-2.5 !text-[10px]"
                data-testid="save-user-preset-confirm"
              >
                Save
              </Button>
            </div>
          </form>
        ) : null}

        {saveStatus || pasteStatus ? (
          <div className="text-[10px] text-emerald-400 font-medium">
            {saveStatus ?? pasteStatus}
          </div>
        ) : null}
      </div>

      {/* Property Search Bar */}
      <div className="relative">
        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--studio-text-muted)]">
          <IconSearch size={12} />
        </span>
        <input
          type="search"
          aria-label="Search preset properties"
          data-testid="inspector-property-search"
          placeholder="Search properties..."
          value={propertySearch}
          onChange={(e) => setPropertySearch(e.target.value)}
          className="w-full h-7 pl-7 pr-2.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] text-xs text-[var(--studio-text-primary)] placeholder:text-[var(--studio-text-disabled)] focus-visible:outline-none focus-visible:border-[var(--studio-accent)]"
        />
      </div>

      {/* Manual Target Keyframes (for Animated Callout presets — explicit manual keyframing) */}
      {(() => {
        const effId =
          presetDef.isUserPreset && presetDef.sourcePresetId
            ? presetDef.sourcePresetId
            : presetDef.id;
        const targetMap = CALLOUT_TARGET_KEY_MAP[effId];
        if (!targetMap) return null;

        const keyframes = parseTargetKeyframes(effectiveParams.targetKeyframes);
        const localFrame = Math.max(0, Math.min(durationFrames, currentFrame - clip.startFrame));
        const currentX = Math.round(parseNumber(effectiveParams[targetMap.xKey], 50) * 2) / 2;
        const currentY = Math.round(parseNumber(effectiveParams[targetMap.yKey], 50) * 2) / 2;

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

      {/* Advanced Word Timing Editor (for applicable Kinetic Typography presets) */}
      {(() => {
        const effId =
          presetDef.isUserPreset && presetDef.sourcePresetId
            ? presetDef.sourcePresetId
            : presetDef.id;
        const timingMeta = KINETIC_TIMING_PRESET_MAP[effId];
        if (!timingMeta) return null;

        const textVal =
          typeof effectiveParams[timingMeta.textKey] === 'string'
            ? (effectiveParams[timingMeta.textKey] as string)
            : '';
        const revealUnit =
          typeof effectiveParams.revealUnit === 'string' ? effectiveParams.revealUnit : undefined;

        return (
          <KineticWordTimingEditor
            clipId={clip.id}
            label={timingMeta.label}
            text={textVal}
            revealUnit={revealUnit}
            durationSec={clipDurationSec}
            mergedParams={effectiveParams}
            trackLocked={trackLocked}
            onUpdateParam={(key, val) => updatePresetClipParam(clip.id, key, val)}
          />
        );
      })()}

      {/* Context-Aware Collapsible Schema-Driven Sections */}
      {visibleSectionCounts.length === 0 ? (
        <div className="rounded-[var(--studio-radius-sm)] border border-dashed border-[var(--studio-border-default)] p-4 text-center text-[11px] text-[var(--studio-text-muted)] flex flex-col items-center gap-1.5">
          <span>No properties matching "{propertySearch}"</span>
          <button
            type="button"
            onClick={() => setPropertySearch('')}
            className="text-[10px] text-[var(--studio-accent)] underline"
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {visibleSectionCounts.map(({sec, fields}) => {
            const isOpen = normalizedQuery ? true : openSections[sec];
            const resettableSection: PresetSection =
              sec === 'layout' ? 'transform' : sec === 'advanced' ? 'animation' : sec;

            const fieldsToRender =
              sec === 'animation'
                ? fields.filter((f) => !TIMING_EDITOR_OWNED_KEYS.has(f.key))
                : fields;

            return (
              <div
                key={sec}
                data-testid={`preset-section-${sec}`}
                className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] overflow-hidden"
              >
                <div className="flex items-center justify-between px-2.5 py-1.5 bg-[var(--studio-bg-elevated)] border-b border-[var(--studio-border-subtle)]">
                  <button
                    type="button"
                    onClick={() => toggleSection(sec)}
                    aria-expanded={isOpen}
                    className="flex-1 flex items-center gap-1.5 text-left text-[11px] font-semibold text-[var(--studio-text-primary)]"
                  >
                    <span className="text-[9px] text-[var(--studio-text-muted)]">
                      {isOpen ? '▾' : '▸'}
                    </span>
                    <span>{INSPECTOR_DISPLAY_SECTION_LABELS[sec]}</span>
                    <span className="text-[9px] font-mono text-[var(--studio-text-muted)] tabular-nums">
                      ({fields.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={trackLocked}
                    onClick={() => resetPresetClipSection(clip.id, resettableSection)}
                    className="text-[9px] font-medium text-[var(--studio-text-muted)] hover:text-[var(--studio-accent)] px-1"
                    title={`Reset ${INSPECTOR_DISPLAY_SECTION_LABELS[sec]}`}
                    data-testid={`reset-section-${sec}`}
                  >
                    Reset
                  </button>
                </div>

                {isOpen ? (
                  <div className="p-2.5 flex flex-col gap-2.5">
                    {sec === 'animation' ? (
                      <AnimationTimingEditor
                        clipTotalSeconds={clipDurationSec}
                        mergedParams={effectiveParams}
                        schemaKeys={schemaKeys}
                        trackLocked={trackLocked}
                        onUpdateParams={(patch, options) => {
                          if (patch.easing !== undefined && isClipInheritingBrand && !brandOverrides.easing) {
                            updatePresetClipParams(
                              clip.id,
                              {...patch, brandOverrides: {...brandOverrides, easing: true}},
                              options,
                            );
                          } else {
                            updatePresetClipParams(clip.id, patch, options);
                          }
                        }}
                      />
                    ) : null}

                    {fieldsToRender.map((field, idx) => {
                      const prevGroup = idx > 0 ? fieldsToRender[idx - 1]?.groupLabel : undefined;
                      const showGroupHeader =
                        field.groupLabel && field.groupLabel !== prevGroup;
                      return (
                        <React.Fragment key={field.key}>
                          {showGroupHeader ? (
                            <div className="pt-1.5 first:pt-0 border-t first:border-t-0 border-[var(--studio-border-subtle)] text-[9px] font-bold uppercase tracking-wider text-[var(--studio-accent)]">
                              {field.groupLabel}
                            </div>
                          ) : null}
                          {renderField(field)}
                        </React.Fragment>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
