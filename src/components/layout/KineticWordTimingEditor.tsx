import React, {useState} from 'react';
import {Button} from '../ui/Button';
import {
  evaluateItemSchedule,
  parseJsonWordTimestamps,
  parseWordTimingEntries,
} from '../../presets/kineticTiming';
import type {PresetParams, WordTimingEntry} from '../../presets/types';

export interface KineticWordTimingEditorProps {
  clipId: string;
  label: string;
  text: string;
  revealUnit?: string;
  durationSec: number;
  mergedParams: PresetParams;
  trackLocked: boolean;
  onUpdateParam: (key: string, value: PresetParams[string]) => void;
}

function splitUnits(text: string, revealUnit?: string): string[] {
  if (revealUnit === 'block') return text.trim() ? [text.trim()] : [];
  if (revealUnit === 'line') {
    return text
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  }
  return text
    .replace(/\r\n/g, '\n')
    .split(/\s+/)
    .filter(Boolean);
}

export const KineticWordTimingEditor: React.FC<KineticWordTimingEditorProps> = ({
  label,
  text,
  revealUnit,
  durationSec,
  mergedParams,
  trackLocked,
  onUpdateParam,
}) => {
  const [showJsonImport, setShowJsonImport] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const timingMode = typeof mergedParams.timingMode === 'string' ? mergedParams.timingMode : 'stagger';
  const units = splitUnits(text, revealUnit);
  const manualEntries = parseWordTimingEntries(mergedParams.wordTimings);

  const computed = evaluateItemSchedule({
    count: units.length,
    timingMode,
    totalDurationSec: Math.max(0.5, durationSec),
    delaySec: Number(mergedParams.delay ?? 0) || 0,
    staggerSec: Number(mergedParams.wordStagger ?? mergedParams.lineStagger ?? mergedParams.stagger ?? 0.12) || 0.12,
    itemDurationSec: Number(mergedParams.entranceDuration ?? mergedParams.fillDuration ?? 0.55) || 0.55,
    orderMode: String(mergedParams.revealOrder ?? mergedParams.emphasisOrder ?? 'sequential'),
    randomSeed: Number(mergedParams.randomSeed ?? 42) || 42,
    manualTimings: manualEntries,
  });

  const handleSetMode = (mode: 'auto' | 'stagger' | 'manual') => {
    onUpdateParam('timingMode', mode);
    if (mode === 'manual' && manualEntries.length === 0 && units.length > 0) {
      const seeded: WordTimingEntry[] = computed.map((s) => ({
        index: s.index,
        startSec: Math.round(s.startSec * 100) / 100,
        durationSec: Math.round(s.durationSec * 100) / 100,
      }));
      onUpdateParam('wordTimings', seeded);
    }
  };

  const handleEditEntry = (index: number, field: 'startSec' | 'durationSec', rawValue: string) => {
    const val = Number(rawValue);
    if (!Number.isFinite(val)) return;
    const clamped = field === 'startSec' ? Math.max(0, val) : Math.max(0.05, val);
    const byIdx = new Map(
      computed.map((c) => [
        c.index,
        {
          index: c.index,
          startSec: Math.round(c.startSec * 100) / 100,
          durationSec: Math.round(c.durationSec * 100) / 100,
        },
      ]),
    );
    const current = byIdx.get(index) ?? {index, startSec: 0, durationSec: 0.45};
    byIdx.set(index, {...current, [field]: Math.round(clamped * 100) / 100});
    onUpdateParam(
      'wordTimings',
      Array.from(byIdx.values()).sort((a, b) => a.index - b.index),
    );
  };

  const handleSeedAuto = () => {
    const autoSched = evaluateItemSchedule({
      count: units.length,
      timingMode: 'auto',
      totalDurationSec: Math.max(0.5, durationSec),
      delaySec: Number(mergedParams.delay ?? 0) || 0,
      staggerSec: 0.12,
      itemDurationSec: 0.55,
      orderMode: 'sequential',
      randomSeed: 1,
      manualTimings: [],
    });
    onUpdateParam(
      'wordTimings',
      autoSched.map((s) => ({
        index: s.index,
        startSec: Math.round(s.startSec * 100) / 100,
        durationSec: Math.round(s.durationSec * 100) / 100,
      })),
    );
  };

  const handleImportJson = () => {
    const parsed = parseJsonWordTimestamps(jsonInput);
    if (!parsed) {
      setImportError('Expected JSON array with start/end or startSec/durationSec values.');
      return;
    }
    setImportError(null);
    onUpdateParam('timingMode', 'manual');
    onUpdateParam('wordTimings', parsed);
    setShowJsonImport(false);
    setJsonInput('');
  };

  return (
    <div
      data-testid="kinetic-word-timing-editor"
      className="rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] p-2.5 flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-semibold text-[var(--studio-text-primary)]">{label}</div>
        <div className="flex items-center gap-1">
          {(['auto', 'stagger', 'manual'] as const).map((m) => (
            <button
              key={m}
              type="button"
              disabled={trackLocked}
              onClick={() => handleSetMode(m)}
              data-testid={`timing-mode-${m}`}
              className={`px-1.5 py-0.5 rounded-[var(--studio-radius-sm)] text-[9px] font-medium capitalize border transition-colors ${
                timingMode === m
                  ? 'bg-[var(--studio-accent)] text-white border-[var(--studio-accent)]'
                  : 'bg-[var(--studio-bg-elevated)] text-[var(--studio-text-secondary)] border-[var(--studio-border-default)] hover:text-[var(--studio-text-primary)]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {timingMode === 'manual' ? (
        <>
          <div className="flex flex-col gap-1 max-h-40 overflow-y-auto pr-0.5">
            {units.length === 0 ? (
              <div className="text-[9px] text-[var(--studio-text-muted)]">Add text to edit per-word timing.</div>
            ) : (
              units.map((unit, idx) => {
                const entry = computed[idx] ?? {index: idx, startSec: 0, durationSec: 0.45};
                return (
                  <div
                    key={`${idx}-${unit}`}
                    className="grid grid-cols-[minmax(0,1fr)_56px_56px] items-center gap-1.5 px-1.5 py-1 rounded-[var(--studio-radius-sm)] bg-[var(--studio-bg-elevated)] text-[10px]"
                  >
                    <span className="truncate text-[var(--studio-text-primary)]" title={unit}>
                      {unit}
                    </span>
                    <input
                      type="number"
                      step={0.05}
                      min={0}
                      disabled={trackLocked}
                      aria-label={`Start time in seconds for ${unit}`}
                      value={Math.round(entry.startSec * 100) / 100}
                      onChange={(e) => handleEditEntry(idx, 'startSec', e.target.value)}
                      className="h-5 px-1 rounded border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] font-mono text-[9px] text-[var(--studio-text-primary)]"
                    />
                    <input
                      type="number"
                      step={0.05}
                      min={0.05}
                      disabled={trackLocked}
                      aria-label={`Duration in seconds for ${unit}`}
                      value={Math.round(entry.durationSec * 100) / 100}
                      onChange={(e) => handleEditEntry(idx, 'durationSec', e.target.value)}
                      className="h-5 px-1 rounded border border-[var(--studio-border-default)] bg-[var(--studio-bg-panel)] font-mono text-[9px] text-[var(--studio-text-primary)]"
                    />
                  </div>
                );
              })
            )}
          </div>
          <div className="flex items-center justify-between text-[8px] text-[var(--studio-text-muted)] px-1">
            <span>Word / Line</span>
            <span className="font-mono">Start (s) / Dur (s)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="default"
              size="sm"
              className="!h-6 !px-2 !text-[9px]"
              disabled={trackLocked}
              onClick={handleSeedAuto}
            >
              Distribute Evenly
            </Button>
            <Button
              variant="default"
              size="sm"
              className="!h-6 !px-2 !text-[9px]"
              disabled={trackLocked}
              onClick={() => {
                setShowJsonImport((v) => !v);
                setImportError(null);
              }}
            >
              Import Timestamps
            </Button>
          </div>
          {showJsonImport && (
            <div className="flex flex-col gap-1.5 pt-1">
              <textarea
                rows={3}
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                placeholder='[{"word":"Hello","start":0.0,"end":0.45}]'
                className="w-full p-1.5 rounded-[var(--studio-radius-sm)] border border-[var(--studio-border-default)] bg-[var(--studio-bg-elevated)] font-mono text-[9px] text-[var(--studio-text-primary)]"
              />
              {importError && <div className="text-[9px] text-red-400">{importError}</div>}
              <Button
                variant="primary"
                size="sm"
                className="!h-6 !px-2 !text-[9px] self-end"
                onClick={handleImportJson}
              >
                Apply JSON
              </Button>
            </div>
          )}
        </>
      ) : (
        <div className="text-[9px] text-[var(--studio-text-muted)]">
          {timingMode === 'auto'
            ? 'Words animate evenly across the clip window.'
            : 'Fixed stagger spacing between words. Switch to Manual to fine-tune each word or import subtitle timestamps.'}
        </div>
      )}
    </div>
  );
};
